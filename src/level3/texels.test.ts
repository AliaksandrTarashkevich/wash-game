import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { partTexels } from './texels';

describe('partTexels', () => {
  // A 1 m square facing +z, half a meter out, its unwrap (uv1) the whole of its rect: 8 × 4 texels of a 16 × 16 atlas.
  const plane = new THREE.PlaneGeometry(1, 1);
  plane.setAttribute('uv1', plane.getAttribute('uv').clone());
  const mesh = new THREE.Mesh(plane);
  mesh.position.z = 0.5;
  const space = new THREE.Group();
  space.add(mesh);
  const rect = new THREE.Vector4(0.25, 0.5, 0.5, 0.25);

  it('finds every texel of the rect once, where the surface lies', () => {
    const t = partTexels([mesh], space, rect, 16, 16);
    expect(t.index.length).toBe(32);
    expect(new Set(t.index).size).toBe(32);
    for (let k = 0; k < 32; k++) {
      expect(t.points[3 * k + 2]).toBeCloseTo(0.5, 6);
      expect([t.normals[3 * k], t.normals[3 * k + 1], t.normals[3 * k + 2]]).toEqual([0, 0, 1].map((v) => expect.closeTo(v, 6)));
    }
    // The rect's bottom-left texel (x 4, y 8): its center is an eighth of the way across, a quarter up.
    const k = [...t.index].indexOf(8 * 16 + 4);
    expect(t.points[3 * k]).toBeCloseTo(-0.4375, 6);
    expect(t.points[3 * k + 1]).toBeCloseTo(-0.375, 6);
  });

  it('gives points in the space, wherever the space stands', () => {
    space.position.set(1, 2, 3);
    space.updateMatrixWorld(true);
    const t = partTexels([mesh], space, rect, 16, 16);
    expect(t.points[2]).toBeCloseTo(0.5, 6);
    space.position.set(0, 0, 0);
    space.updateMatrixWorld(true);
  });
});
