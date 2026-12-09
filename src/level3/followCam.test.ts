import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MeshHit } from '../spray/meshHit';
import { CAM, FollowCam, walkDir } from './followCam';

function wallAt(z: number): MeshHit {
  const m = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 0.05));
  m.position.set(0, 0.5, z);
  m.updateMatrixWorld(true);
  return new MeshHit([{ mesh: m, key: null }]);
}

const empty = new MeshHit([]);
const all = () => true;

function settle(cam: FollowCam, feet: THREE.Vector3, hits: MeshHit, seconds = 3): void {
  for (let i = 0; i < seconds * 60; i++) cam.update(1 / 60, feet, hits, all);
}

describe('walkDir', () => {
  it('W walks away from the camera and D to the right of the screen', () => {
    // Yaw 0 looks toward +z; the screen's right is then -x.
    const [fx, fz] = walkDir(0, 1, 0);
    expect(fx).toBeCloseTo(0, 9);
    expect(fz).toBeCloseTo(1, 9);
    const [rx, rz] = walkDir(0, 0, 1);
    expect(rx).toBeCloseTo(-1, 9);
    expect(rz).toBeCloseTo(0, 9);
    // Looking toward +x, W walks +x.
    const [ax, az] = walkDir(Math.PI / 2, 1, 0);
    expect(ax).toBeCloseTo(1, 9);
    expect(az).toBeCloseTo(0, 9);
    // Diagonals are no faster.
    expect(Math.hypot(...walkDir(0.3, 1, 1))).toBeCloseTo(1, 9);
  });
});

describe('FollowCam', () => {
  it('sits behind and above the cleaner at its distance, looking at him', () => {
    const cam = new FollowCam({ yaw: 0, pitch: 0.4, dist: 0.5 });
    const feet = new THREE.Vector3(0.1, 0.13, 0.2);
    settle(cam, feet, empty);
    const target = feet.clone().add(new THREE.Vector3(0, CAM.lift, 0));
    expect(cam.position.distanceTo(target)).toBeCloseTo(0.5, 3);
    // Behind: looking toward +z, the camera is on the -z side, and above.
    expect(cam.position.z).toBeLessThan(target.z);
    expect(cam.position.y).toBeGreaterThan(target.y);
    expect(cam.position.y - target.y).toBeCloseTo(0.5 * Math.sin(0.4), 3);
    expect(cam.target.distanceTo(target)).toBeLessThan(1e-3);
  });

  it('pulls in in front of a wall behind the cleaner, and eases back out when it is gone', () => {
    const cam = new FollowCam({ yaw: 0, pitch: 0.2, dist: 0.6 });
    const feet = new THREE.Vector3(0, 0.13, 0);
    settle(cam, feet, empty);
    // A wall 0.25 m behind him: the camera must stay on his side of it, at once.
    const wall = wallAt(-0.25);
    cam.update(1 / 60, feet, wall, all);
    expect(cam.position.z).toBeGreaterThan(-0.25 + 0.025);
    settle(cam, feet, wall);
    expect(cam.position.z).toBeGreaterThan(-0.25 + 0.025);
    expect(cam.arm).toBeLessThan(0.3);
    // Wall gone: it does not jump back, it eases out.
    cam.update(1 / 60, feet, empty, all);
    expect(cam.arm).toBeLessThan(0.35);
    settle(cam, feet, empty);
    expect(cam.arm).toBeCloseTo(0.6, 3);
  });

  it('stays on his side of a wall right behind him, and says it is too close to see him', () => {
    const cam = new FollowCam({ yaw: 0, pitch: 0.2, dist: 0.6 });
    const feet = new THREE.Vector3(0, 0.13, 0);
    // The wall's face is 5 mm behind his middle.
    settle(cam, feet, wallAt(-0.03));
    expect(cam.position.z).toBeGreaterThan(-0.005);
    expect(cam.arm).toBeGreaterThan(0);
    expect(cam.tooClose).toBe(true);
    settle(cam, feet, empty);
    expect(cam.tooClose).toBe(false);
  });

  it('dips below his chest to look up at the roof over him, held above the ground', () => {
    const ground = new THREE.Mesh(new THREE.BoxGeometry(4, 0.1, 4));
    ground.position.set(0, 0.08, 0);
    ground.updateMatrixWorld(true);
    const hits = new MeshHit([{ mesh: ground, key: null }]);
    const cam = new FollowCam({ yaw: 0, pitch: -0.4, dist: 0.6 });
    expect(cam.pitch).toBeCloseTo(-0.4, 9);
    const feet = new THREE.Vector3(0, 0.13, 0);
    settle(cam, feet, hits);
    // Lower than his chest, so it looks up past him...
    expect(cam.position.y).toBeLessThan(feet.y + CAM.lift - 0.03);
    // ...but the ground holds it up.
    expect(cam.position.y).toBeGreaterThan(0.13);
  });

  it('never dips below the floor past the garden, where no mesh holds it up', () => {
    // At the edge of the garden, looking up at the house: behind him is only the base's rim, not in the hit test.
    const cam = new FollowCam({ yaw: 0, pitch: -0.2, dist: 0.9, floor: 0.13 });
    const feet = new THREE.Vector3(0, 0.13, 0);
    settle(cam, feet, empty);
    // A little above it, not skimming it: a lens on the ground sees a blur of grass or rim.
    expect(cam.position.y).toBeGreaterThanOrEqual(0.13 + CAM.floorClear);
    expect(cam.position.y).toBeLessThan(feet.y + CAM.lift - 0.03);
    expect(cam.arm).toBeLessThan(0.5);
  });

  it('keeps its pitch and distance within limits', () => {
    const cam = new FollowCam({ yaw: 0, pitch: 3, dist: 9 });
    expect(cam.pitch).toBeLessThanOrEqual(CAM.pitchMax);
    expect(cam.dist).toBeLessThanOrEqual(CAM.distMax);
    cam.pitch = -2;
    cam.dist = 0;
    settle(cam, new THREE.Vector3(), empty, 0.1);
    expect(cam.pitch).toBeGreaterThanOrEqual(CAM.pitchMin);
    expect(cam.dist).toBeGreaterThanOrEqual(CAM.distMin);
  });

  it('glides in front of a house corner coming between them as he walks, never through it, instead of jumping in', () => {
    // A block behind him to his right (+x is the screen's left at yaw 0): he walks toward +x until it is behind him.
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1, 0.3));
    box.position.set(0.5, 0.5, -0.4);
    box.updateMatrixWorld(true);
    const house = new MeshHit([{ mesh: box, key: null }]);
    const cam = new FollowCam({ yaw: 0, pitch: 0.2, dist: 0.6 });
    const feet = new THREE.Vector3(-0.3, 0.13, 0);
    settle(cam, feet, house);
    expect(cam.arm).toBeCloseTo(0.6, 3);
    const ray = new THREE.Ray();
    let maxDrop = 0;
    for (let i = 0; i < 120; i++) {
      feet.x += 0.3 / 60;
      const before = cam.arm;
      cam.update(1 / 60, feet, house, all);
      maxDrop = Math.max(maxDrop, before - cam.arm);
      // Never through it: nothing between him and the camera.
      ray.origin.copy(cam.target);
      cam.back(ray.direction);
      expect(house.raycast(ray, cam.arm, all)).toBeNull();
    }
    // The block's face is 0.25 m behind him: it came in all the way, over many frames, not in one.
    expect(cam.arm).toBeLessThan(0.26);
    expect(maxDrop).toBeLessThan(0.05);
  });

  it('stays in past a row of posts behind him, instead of pumping in and out at each', () => {
    const posts: THREE.Mesh[] = [];
    for (let x = -0.6; x <= 0.6; x += 0.13) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.4, 0.02));
      post.position.set(x, 0.2, -0.3);
      post.updateMatrixWorld(true);
      posts.push(post);
    }
    const row = new MeshHit(posts.map((mesh) => ({ mesh, key: null })));
    const cam = new FollowCam({ yaw: 0, pitch: 0.2, dist: 0.6 });
    const feet = new THREE.Vector3(-0.45, 0.13, 0);
    settle(cam, feet, empty);
    const arms: number[] = [];
    for (let i = 0; i < 180; i++) {
      feet.x += 0.3 / 60;
      cam.update(1 / 60, feet, row, all);
      arms.push(cam.arm);
    }
    // Once in front of the posts, it stays there: no easing out between them only to come back in at the next.
    const first = arms.findIndex((a) => a < 0.3);
    expect(first).toBeGreaterThan(-1);
    expect(Math.max(...arms.slice(first))).toBeLessThan(0.32);
  });

  it('zooms back out at once when nothing was in the way', () => {
    const cam = new FollowCam({ yaw: 0, pitch: 0.2, dist: 0.4 });
    const feet = new THREE.Vector3(0, 0.13, 0);
    settle(cam, feet, empty);
    cam.dist = 0.8;
    cam.update(1 / 60, feet, empty, all);
    expect(cam.arm).toBeGreaterThan(0.401);
  });

  it('follows the cleaner smoothly rather than jumping with him', () => {
    const cam = new FollowCam({ yaw: 0, pitch: 0.3, dist: 0.4 });
    const feet = new THREE.Vector3(0, 0.13, 0);
    settle(cam, feet, empty);
    feet.x += 0.1;
    cam.update(1 / 60, feet, empty, all);
    expect(cam.target.x).toBeGreaterThan(0);
    expect(cam.target.x).toBeLessThan(0.05);
    settle(cam, feet, empty, 2);
    expect(cam.target.x).toBeCloseTo(0.1, 3);
  });
});
