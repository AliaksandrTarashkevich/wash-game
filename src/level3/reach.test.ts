import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MeshHit } from '../spray/meshHit';
import { CAM } from './followCam';
import { cameraEyes, walkSpots, waterEyes } from './reach';

/**
 * A round garden 0.12 m up with a house (a box 0.4 m wide and tall) in the middle, a bush (soft) to the east and,
 * if asked, a fence round it at 0.75 m, with a gate `gate` radians wide (0: closed).
 */
function garden(fence?: { gate: number }) {
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.02, 48));
  floor.position.y = 0.11;
  const house = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4));
  house.position.set(0, 0.32, 0);
  const bush = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.2));
  bush.position.set(0.6, 0.17, 0);
  const meshes = [floor, house, bush];
  if (fence) {
    // The gate faces south (+z), where he starts.
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.12, 96, 1, true, fence.gate / 2, Math.PI * 2 - fence.gate));
    ring.position.y = 0.18;
    meshes.push(ring);
  }
  for (const m of meshes) m.updateMatrixWorld(true);
  const hits = new MeshHit(meshes.map((mesh, i) => ({ mesh, key: i === 1 ? 'house' : null })));
  return { hits, solid: (s: number) => s !== 2 };
}

describe('walkSpots', () => {
  const opts = { start: new THREE.Vector3(0, 0.12, 0.5), ground: 0.12, edge: 0.9, step: 0.05, every: 4, room: 0.02 };
  const outside = (p: THREE.Vector3) => Math.hypot(p.x, p.z) > 0.76;

  it('finds the ground he can walk to, at his feet, never in the house or off the table', () => {
    const { hits, solid } = garden();
    const spots = walkSpots(hits, solid, opts);
    expect(spots.length).toBeGreaterThan(40);
    for (const p of spots) {
      expect(p.y).toBeCloseTo(0.12, 6);
      expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeGreaterThan(0.2);
      expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(0.9);
    }
  });

  it('stands him in soft things', () => {
    const { hits, solid } = garden();
    expect(walkSpots(hits, solid, opts).some((p) => Math.abs(p.x - 0.6) < 1e-6 && Math.abs(p.z) < 1e-6)).toBe(true);
  });

  it('stays inside a closed fence', () => {
    const { hits, solid } = garden({ gate: 0 });
    const spots = walkSpots(hits, solid, opts);
    expect(spots.length).toBeGreaterThan(20);
    expect(spots.some(outside)).toBe(false);
  });

  it('goes out through the gate', () => {
    const { hits, solid } = garden({ gate: 0.4 });
    expect(walkSpots(hits, solid, opts).some(outside)).toBe(true);
  });
});

describe('waterEyes', () => {
  it('raises each spot to every height the water leaves from, seeing all round', () => {
    const spots = [new THREE.Vector3(0, 0.12, 0.5), new THREE.Vector3(0.4, 0.12, 0.5)];
    const eyes = waterEyes(spots, [0.05, 0.5]);
    expect(eyes.map((e) => e.point.toArray())).toEqual([
      [0, 0.17, 0.5],
      [0.4, 0.17, 0.5],
      [0, 0.62, 0.5],
      [0.4, 0.62, 0.5],
    ].map((p) => p.map((v) => expect.closeTo(v, 9))));
    expect(eyes.every((e) => !e.view && !e.toward)).toBe(true);
  });
});

describe('cameraEyes', () => {
  const feet = new THREE.Vector3(0, 0.12, 0.5);
  const chest = feet.clone().add(new THREE.Vector3(0, CAM.lift, 0));

  it('puts the follow camera behind him at every turn and view, framing his chest', () => {
    const { hits, solid } = garden();
    const eyes = cameraEyes(hits, solid, [feet], { yaws: 4, views: [[0.3, 0.5], [0.6, 0.3]], fov: 50 });
    expect(eyes.length).toBe(8);
    for (const e of eyes) {
      expect(e.view!.at.distanceTo(chest)).toBeLessThan(1e-9);
      expect(e.view!.fov).toBe(50);
      expect(e.point.y).toBeGreaterThan(chest.y);
    }
    // Turn 1 of 4 looks toward +x (yaw a quarter turn): the camera is on the -x side, its full arm away.
    const quarter = eyes[2];
    expect(quarter.point.x).toBeLessThan(-0.4);
    expect(quarter.point.distanceTo(chest)).toBeCloseTo(0.5, 9);
  });

  it('pulls in in front of the house when it would be behind its wall', () => {
    const { hits, solid } = garden();
    // Facing away from the house (+z): the camera swings back toward it and stops short of the wall at z = 0.2.
    const [eye] = cameraEyes(hits, solid, [new THREE.Vector3(0, 0.12, 0.3)], { yaws: 1, views: [[0.1, 1]], fov: 50 });
    expect(eye.point.z).toBeGreaterThan(0.2);
    expect(eye.point.z).toBeLessThan(0.3);
  });

  it('stays above the floor past the edge of the garden, as the camera does', () => {
    const { hits, solid } = garden();
    // On the garden's edge facing the house (yaw 0, toward +z): the camera swings out past the floor's rim, where
    // only the floor height holds it up.
    const edge = new THREE.Vector3(0, 0.12, -0.95);
    const [eye] = cameraEyes(hits, solid, [edge], { yaws: 1, views: [[-0.2, 0.9]], fov: 50, floor: 0.12 });
    expect(eye.point.z).toBeLessThan(-1);
    expect(eye.point.y).toBeGreaterThan(0.12);
  });

  it('looks up from below his chest, held above the ground', () => {
    const { hits, solid } = garden();
    const [eye] = cameraEyes(hits, solid, [feet], { yaws: 1, views: [[-0.4, 0.6]], fov: 50 });
    expect(eye.point.y).toBeLessThan(chest.y - 0.03);
    expect(eye.point.y).toBeGreaterThan(0.12);
  });
});
