import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MeshHit } from '../spray/meshHit';
import { walkEyes } from './reach';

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

describe('walkEyes', () => {
  const opts = { start: new THREE.Vector3(0, 0.12, 0.5), ground: 0.12, edge: 0.9, step: 0.05, every: 4, lance: 0.05, lob: 0.5, room: 0.02 };
  const outside = (e: { point: THREE.Vector3 }) => Math.hypot(e.point.x, e.point.z) > 0.76;

  it('stands an eye at lance height on the ground he can walk to, and one raised for a lob', () => {
    const { hits, solid } = garden();
    const eyes = walkEyes(hits, solid, opts);
    const low = eyes.filter((e) => Math.abs(e.point.y - 0.17) < 1e-6);
    const high = eyes.filter((e) => Math.abs(e.point.y - 0.62) < 1e-6);
    expect(low.length).toBeGreaterThan(40);
    expect(high.length).toBe(low.length);
    expect(low.length + high.length).toBe(eyes.length);
    // None inside the house or off the table.
    for (const e of eyes) {
      expect(Math.max(Math.abs(e.point.x), Math.abs(e.point.z))).toBeGreaterThan(0.2);
      expect(Math.hypot(e.point.x, e.point.z)).toBeLessThanOrEqual(0.9);
    }
  });

  it('stands him in soft things', () => {
    const { hits, solid } = garden();
    const eyes = walkEyes(hits, solid, opts);
    expect(eyes.some((e) => Math.abs(e.point.x - 0.6) < 1e-6 && Math.abs(e.point.z) < 1e-6 && Math.abs(e.point.y - 0.17) < 1e-6)).toBe(true);
  });

  it('stays inside a closed fence', () => {
    const { hits, solid } = garden({ gate: 0 });
    const eyes = walkEyes(hits, solid, opts);
    expect(eyes.length).toBeGreaterThan(20);
    expect(eyes.some(outside)).toBe(false);
  });

  it('goes out through the gate', () => {
    const { hits, solid } = garden({ gate: 0.4 });
    expect(walkEyes(hits, solid, opts).some(outside)).toBe(true);
  });
});
