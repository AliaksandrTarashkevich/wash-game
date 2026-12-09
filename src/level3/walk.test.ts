import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { MeshHit, type HitSource } from '../spray/meshHit';
import { CottageWalk } from './walk';

/** Where the low fence of `garden({ fence: true })` stands: 12 cm south (+z) of his start, behind him. */
const FENCE_Z = 0.12;

/**
 * A garden on a lifted, turned table, like the engine's turntable: a round floor and one washable wall 0.3 m north
 * (-z) of where the cleaner starts; with `fence`, a low fence behind him that the camera looks over.
 */
function garden(o: { fence?: boolean } = {}) {
  const table = new THREE.Group();
  table.position.y = 0.25;
  table.rotation.y = 0.7;
  const root = new THREE.Group();
  table.add(root);
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.02, 48));
  floor.position.y = 0.11;
  const wall = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.4, 0.02));
  wall.position.set(0, 0.32, -0.3);
  root.add(floor, wall);
  const sources: HitSource[] = [{ mesh: floor, key: null }, { mesh: wall, key: 'wall' }];
  if (o.fence) {
    // A fence across the garden 12 cm behind him, a little taller than his chest: it stops him, not the camera.
    const fence = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.14, 0.02));
    fence.position.set(0, 0.12 + 0.07, FENCE_Z);
    root.add(fence);
    sources.push({ mesh: fence, key: 'fence' });
  }
  table.updateMatrixWorld(true);
  const hits = new MeshHit(sources, root);
  const walk = new CottageWalk({
    root,
    hits,
    solid: () => true,
    camera: (s) => s !== 2,
    edge: 0.9,
    cleaner: new THREE.Group(),
    start: new THREE.Vector3(0, 0.2, 0),
    yaw: Math.PI,
  });
  const camera = new THREE.PerspectiveCamera(24, 1.5, 0.05, 50);
  const el = Object.assign(new EventTarget(), { setPointerCapture() {} }) as unknown as HTMLElement;
  walk.setup(camera, el);
  return { table, root, walk, camera };
}

/** Lets him settle onto the floor. */
function settle(g: ReturnType<typeof garden>, frames = 60): void {
  for (let i = 0; i < frames; i++) g.walk.update(1 / 60, g.camera);
}

describe('CottageWalk', () => {
  beforeAll(() => {
    vi.stubGlobal('window', Object.assign(new EventTarget(), { innerHeight: 800 }));
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it('sets a lens for a world a hand tall', () => {
    const { camera } = garden();
    expect(camera.near).toBeLessThanOrEqual(0.005);
    expect(camera.fov).toBeGreaterThan(30);
  });

  it('gives the lens and the keys back for the shelf, and takes them again at the table', () => {
    const g = garden();
    const press = (type: 'keydown' | 'keyup') => window.dispatchEvent(Object.assign(new Event(type), { code: 'KeyW', key: 'w' }));
    settle(g);
    // A second setup (the page opened at the table, then arrived there again) still gives back the lens it first found.
    g.walk.setup(g.camera, Object.assign(new EventTarget(), { setPointerCapture() {} }) as unknown as HTMLElement);
    g.walk.release(g.camera);
    expect([g.camera.fov, g.camera.near]).toEqual([24, 0.05]);
    // On the shelf the keys do nothing.
    const at = g.walk.walker.pos.clone();
    press('keydown');
    settle(g, 30);
    expect(g.walk.walker.pos.distanceTo(at)).toBeLessThan(1e-6);
    press('keyup');
    // Back at the table: his lens, and the keys walk him again.
    g.walk.setup(g.camera, Object.assign(new EventTarget(), { setPointerCapture() {} }) as unknown as HTMLElement);
    expect(g.camera.fov).toBeGreaterThan(30);
    press('keydown');
    settle(g, 30);
    press('keyup');
    expect(g.walk.walker.pos.distanceTo(at)).toBeGreaterThan(0.02);
  });

  it('tells the player in the line of keys that WASD walks him, not tilts the view', () => {
    const { walk, camera } = garden();
    expect(walk.keys).toContain('WASD / arrows: walk');
    expect(walk.keys).toContain('Q / E: turn');
    expect(walk.keys).not.toContain('W / S: tilt');
    walk.release(camera);
  });

  it('looks over the low fence instead of pulling in at it, while the fence still stops him', () => {
    const g = garden({ fence: true });
    // Off the floor's middle line, where a ray straight down runs along the seam of its triangles.
    g.walk.place(0.031, 0, Math.PI);
    settle(g);
    const dist = g.walk.cam.dist;
    const arms: number[] = [];
    const walkFor = (stick: [number, number], frames: number) => {
      g.walk.stick = stick;
      for (let i = 0; i < frames; i++) {
        g.walk.update(1 / 60, g.camera);
        arms.push(g.walk.cam.arm);
      }
    };
    // Backing into the fence: it stops him, and the camera stays out beyond it.
    walkFor([-1, 0], 90);
    expect(g.walk.walker.pos.z).toBeLessThan(FENCE_Z);
    expect(g.walk.walker.pos.z).toBeGreaterThan(FENCE_Z - 0.06);
    // Along it, where the camera used to jump in at every post: it keeps its length.
    walkFor([0, 1], 90);
    walkFor([0, -1], 90);
    g.walk.stick = null;
    expect(Math.min(...arms)).toBeGreaterThan(dist - 0.01);
  });

  it('puts the camera behind him in world space, wherever the table stands', () => {
    const g = garden();
    settle(g);
    const local = g.root.worldToLocal(g.camera.position.clone());
    expect(local.distanceTo(g.walk.cam.position)).toBeLessThan(1e-9);
    // He faces the wall (-z), so the camera is behind him, at +z, and above.
    expect(local.z).toBeGreaterThan(g.walk.walker.pos.z + 0.1);
    expect(local.y).toBeGreaterThan(g.walk.walker.pos.y);
    // The tilt-shift keeps him sharp.
    expect(g.root.worldToLocal(g.walk.focus.clone()).distanceTo(g.walk.walker.pos)).toBeLessThan(0.1);
  });

  it('walks with a scripted stick as with the keys', () => {
    const g = garden();
    settle(g);
    const z0 = g.walk.walker.pos.z;
    g.walk.stick = [1, 0];
    settle(g, 30);
    expect(g.walk.walker.pos.z).toBeLessThan(z0 - 0.05);
    expect(g.walk.moving).toBe(true);
    g.walk.stick = null;
    settle(g, 120);
    expect(g.walk.moving).toBe(false);
  });

  it('lands the water on the wall from his lance, with the arc it flies along', () => {
    const g = garden();
    settle(g);
    const aim = new THREE.Vector3(0.05, 0.3, -0.29);
    const nozzle = g.root.worldToLocal(g.walk.nozzle(new THREE.Vector3()));
    const land = g.walk.land(new THREE.Ray(nozzle.clone().setY(0.4), aim.clone().sub(nozzle.clone().setY(0.4)).normalize()), 0.01);
    expect(land.kind).toBe('wash');
    expect(land.frame).toBe(0);
    expect(land.point.distanceTo(aim)).toBeLessThan(0.02);
    // The normal faces the water, and the water flies on into the wall.
    expect(land.normal.dot(land.dir)).toBeLessThan(0);
    expect(land.dir.z).toBeLessThan(0);
    expect(land.bend).not.toBeNull();
    expect(land.splash.reach).toBe(0.01);
  });

  it('sends the water through soft things, as he walks through them', () => {
    const g = garden();
    settle(g);
    const bush = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.02));
    bush.position.set(0, 0.25, -0.15);
    g.root.add(bush);
    g.table.updateMatrixWorld(true);
    const floor = g.root.children[0] as THREE.Mesh;
    const wall = g.root.children[1] as THREE.Mesh;
    const hits = new MeshHit([{ mesh: floor, key: null }, { mesh: wall, key: 'wall' }, { mesh: bush, key: null }], g.root);
    Object.assign(g.walk, { hits, s: { ...(g.walk as unknown as { s: object }).s, hits, solid: (i: number) => i !== 2 } });
    const land = g.walk.land(new THREE.Ray(new THREE.Vector3(0, 0.25, 0.1), new THREE.Vector3(0, 0, -1)), 0.01);
    expect(land.kind).toBe('wash');
    expect(land.point.z).toBeCloseTo(-0.29, 2);
  });

  it('lets the water fly off when the aim meets nothing', () => {
    const g = garden();
    settle(g);
    const land = g.walk.land(new THREE.Ray(new THREE.Vector3(0, 0.3, 0.2), new THREE.Vector3(0, 1, 0)), 0.01);
    expect(land.kind).toBe('none');
    expect(land.frame).toBeNull();
  });

  it('turns him to face his water while he sprays, and back the way he walks after', () => {
    const g = garden();
    settle(g);
    const side = new THREE.Vector3(0.6, 0.3, 0);
    // A box to the east to spray at.
    const east = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.4, 0.6));
    east.position.copy(side);
    g.root.add(east);
    g.table.updateMatrixWorld(true);
    const hits = new MeshHit([{ mesh: east, key: 'east' }], g.root);
    Object.assign(g.walk, { hits });
    for (let i = 0; i < 60; i++) {
      g.walk.land(new THREE.Ray(new THREE.Vector3(0, 0.3, 0), new THREE.Vector3(1, 0, 0)), 0.01);
      g.walk.update(1 / 60, g.camera);
    }
    expect(Math.abs(g.walk.facing - Math.PI / 2)).toBeLessThan(0.1);
    // He stops spraying and stands: he keeps facing where he sprayed.
    settle(g, 30);
    expect(Math.abs(g.walk.facing - Math.PI / 2)).toBeLessThan(0.1);
    // He walks on: he turns the way he walks.
    g.walk.stick = [1, 0];
    settle(g, 30);
    expect(Math.abs(Math.cos(g.walk.facing) - Math.cos(Math.PI))).toBeLessThan(0.05);
  });

  it('stands him wherever a check asks, on the ground, the camera behind him', () => {
    const g = garden();
    settle(g);
    g.walk.place(0.3, 0.1, Math.PI / 2);
    settle(g, 30);
    expect(g.walk.walker.pos.x).toBeCloseTo(0.3, 3);
    expect(g.walk.walker.pos.z).toBeCloseTo(0.1, 3);
    expect(g.walk.walker.pos.y).toBeCloseTo(0.12, 2);
    expect(g.walk.facing).toBeCloseTo(Math.PI / 2, 3);
    // Facing +x, the camera stands to his -x.
    expect(g.walk.cam.position.x).toBeLessThan(0.3);
  });

  it('starts the water at the lance tip, by his hand', () => {
    const g = garden();
    settle(g);
    const tip = g.root.worldToLocal(g.walk.nozzle(new THREE.Vector3()));
    expect(tip.distanceTo(g.walk.walker.pos)).toBeLessThan(0.12);
    expect(tip.y).toBeGreaterThan(g.walk.walker.pos.y + 0.02);
  });
});
