import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CameraBlend, MARGIN, mixViews, orbitPosition, shelfView, type OrbitView } from './view';
import { shelfBounds, shelfLayout } from './spots';

/** Where the shelf's corners show on a screen of this shape, seen from its view: NDC, -1 to 1 up and across. */
function corners(aspect: number): THREE.Vector3[] {
  const bounds = shelfBounds(shelfLayout(10));
  const v = shelfView(bounds, 24, aspect);
  const camera = new THREE.PerspectiveCamera(24, aspect, 0.05, 50);
  orbitPosition(v, camera.position);
  camera.lookAt(v.look);
  camera.updateMatrixWorld();
  const out: THREE.Vector3[] = [];
  for (const x of [bounds.min.x, bounds.max.x])
    for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) out.push(new THREE.Vector3(x, y, z).project(camera));
  return out;
}

describe('the view of the shelf', () => {
  for (const [name, aspect] of [
    ['a wide screen', 16 / 9],
    ['a laptop', 16 / 10],
    ['a 4:3 pane', 4 / 3],
    ['a square one', 1],
  ] as const) {
    it(`fits the whole shelf between the title and the call to action on ${name}`, () => {
      for (const c of corners(aspect)) {
        expect(c.y).toBeLessThanOrEqual(1 - 2 * MARGIN.top + 0.02);
        expect(c.y).toBeGreaterThanOrEqual(-1 + 2 * MARGIN.bottom - 0.02);
        expect(Math.abs(c.x)).toBeLessThanOrEqual(1 - 2 * MARGIN.side + 0.02);
      }
    });

    it(`fills that room on ${name}, high or wide`, () => {
      const cs = corners(aspect);
      const tall = Math.max(...cs.map((c) => c.y)) - Math.min(...cs.map((c) => c.y));
      const wide = Math.max(...cs.map((c) => c.x)) - Math.min(...cs.map((c) => c.x));
      const room = { tall: 2 * (1 - MARGIN.top - MARGIN.bottom), wide: 2 * (1 - 2 * MARGIN.side) };
      expect(Math.max(tall / room.tall, wide / room.wide)).toBeGreaterThan(0.85);
    });
  }
});

describe('a view on the way between two', () => {
  const a: OrbitView = { look: new THREE.Vector3(0, 0.6, -0.3), dist: 4, elev: 0.2, azim: 0.05 };
  const b: OrbitView = { look: new THREE.Vector3(0, 0.3, 0), dist: 2.6, elev: 0.4, azim: 0.3 };

  it('is the one at the start and the other at the end', () => {
    const out: OrbitView = { look: new THREE.Vector3(), dist: 0, elev: 0, azim: 0 };
    expect(mixViews(a, b, 0, out)).toEqual(a);
    expect(mixViews(a, b, 1, out)).toEqual(b);
  });

  it('stands its camera dist away from the point it looks at', () => {
    const at = orbitPosition(a, new THREE.Vector3());
    expect(at.distanceTo(a.look)).toBeCloseTo(a.dist, 9);
    expect(at.y).toBeGreaterThan(a.look.y);
  });
});

describe('a camera handed over without a cut', () => {
  const placed = new THREE.Vector3(0, 1, 3);
  const place = (camera: THREE.PerspectiveCamera) => {
    camera.position.copy(placed);
    camera.lookAt(0, 0, 0);
  };

  it('starts where the camera was, and ends where it is placed, its lens too', () => {
    const camera = new THREE.PerspectiveCamera(24, 1.5, 0.05, 50);
    camera.position.set(2, 2, 2);
    camera.lookAt(0, 0, 0);
    const blend = new CameraBlend();
    blend.start(camera, 1);
    place(camera);
    blend.apply(camera, 50, 0);
    expect(camera.position.distanceTo(new THREE.Vector3(2, 2, 2))).toBeLessThan(1e-9);
    expect(camera.fov).toBeCloseTo(24, 9);
    for (let i = 0; i < 60; i++) {
      place(camera);
      blend.apply(camera, 50, 1 / 60);
    }
    expect(camera.position.distanceTo(placed)).toBeLessThan(1e-6);
    expect(camera.fov).toBeCloseTo(50, 6);
    expect(blend.active).toBe(false);
  });

  it('only sets the lens once it is over', () => {
    const camera = new THREE.PerspectiveCamera(24, 1.5, 0.05, 50);
    place(camera);
    new CameraBlend().apply(camera, 50, 1 / 60);
    expect(camera.position.distanceTo(placed)).toBe(0);
    expect(camera.fov).toBe(50);
  });
});
