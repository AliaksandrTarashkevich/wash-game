import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { MeshHit } from '../spray/meshHit';
import { CottageWalk } from './walk';

/**
 * A garden on a lifted, turned table, as in walk.test.ts: a round floor and one washable wall 0.4 m tall, 0.3 m north
 * (-z) of where the cleaner starts. The floor behind the wall is seen from above, but from his lance only a lob
 * reaches it.
 */
function garden() {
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
  table.updateMatrixWorld(true);
  const hits = new MeshHit([{ mesh: floor, key: null }, { mesh: wall, key: 'wall' }], root);
  const walk = new CottageWalk({
    root,
    hits,
    solid: () => true,
    edge: 0.9,
    cleaner: new THREE.Group(),
    start: new THREE.Vector3(0, 0.2, 0),
    yaw: Math.PI,
  });
  const camera = new THREE.PerspectiveCamera(24, 1.5, 0.05, 50);
  const el = Object.assign(new EventTarget(), { setPointerCapture() {} }) as unknown as HTMLElement;
  walk.setup(camera, el);
  for (let i = 0; i < 60; i++) walk.update(1 / 60, camera);
  return { walk, camera };
}

const dt = 1 / 60;
// The player's eye, high behind him: over the wall's top it sees the floor beyond.
const EYE = new THREE.Vector3(0, 1.6, 0.3);
const view = (to: THREE.Vector3) => new THREE.Ray(EYE.clone(), to.clone().sub(EYE).normalize());
const WALL_SPOT = new THREE.Vector3(0.05, 0.3, -0.29);
const BEYOND = new THREE.Vector3(0.05, 0.12, -0.6);

describe('CottageWalk, his water following his hand', () => {
  beforeAll(() => {
    vi.stubGlobal('window', Object.assign(new EventTarget(), { innerHeight: 800 }));
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  /** One frame of spraying along `ray`, as the engine runs it: he moves, then the water lands. */
  const frame = (g: ReturnType<typeof garden>, ray: THREE.Ray, at?: number) => {
    g.walk.update(dt, g.camera);
    return g.walk.land(ray, 0.01, { at, dt });
  };

  it('measures how far along the view he aims: to what the view meets', () => {
    const g = garden();
    expect(g.walk.aimDistance(view(WALL_SPOT))).toBeCloseTo(WALL_SPOT.distanceTo(EYE), 3);
  });

  it('aimed past the wall, the arc rises over it over a moment instead of jumping', () => {
    // Where the arc bends once it has fully risen: the lob the floor beyond needs.
    const ref = garden();
    for (let i = 0; i < 30; i++) frame(ref, view(WALL_SPOT));
    let lob = frame(ref, view(BEYOND));
    for (let i = 0; i < 30; i++) lob = frame(ref, view(BEYOND));
    expect(lob.bend).not.toBeNull();
    const g = garden();
    let flat = frame(g, view(WALL_SPOT));
    for (let i = 0; i < 29; i++) flat = frame(g, view(WALL_SPOT));
    expect(flat.kind).toBe('wash');
    // The first frame aimed beyond: the arc has risen only part of the way.
    const first = frame(g, view(BEYOND));
    const rise = lob.bend!.y - flat.bend!.y;
    expect(rise).toBeGreaterThan(0.05);
    expect(first.bend!.y - flat.bend!.y).toBeLessThan(0.5 * rise);
    // A third of a second later it has.
    let last = first;
    for (let i = 0; i < 20; i++) last = frame(g, view(BEYOND));
    expect(last.bend!.distanceTo(lob.bend!)).toBeLessThan(0.01);
    expect(last.point.distanceTo(BEYOND)).toBeLessThan(0.03);
  });

  it('aims the arc through the depth it is given: short of the wall, the water flies on onto it', () => {
    const g = garden();
    const ray = view(WALL_SPOT);
    // 10 cm short of the wall, in the air: his lance is lower than the eye, so the water flying on through that point
    // meets the wall higher up than the spot the view meets.
    const land = frame(g, ray, WALL_SPOT.distanceTo(EYE) - 0.1);
    expect(land.kind).toBe('wash');
    expect(land.point.z).toBeCloseTo(-0.29, 2);
    expect(land.point.y).toBeGreaterThan(WALL_SPOT.y + 0.05);
  });
});
