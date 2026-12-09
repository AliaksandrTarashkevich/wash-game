import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildSilhouette } from './silhouette';
import { SHELF, type SilhouetteShape } from './spots';

describe('the silhouette of a level not built yet', () => {
  const dark = new THREE.MeshStandardMaterial({ color: '#231a15' });
  for (const shape of ['dog', 'dishes', 'lump'] as SilhouetteShape[]) {
    it(`stands the ${shape} on the plank, inside its place`, () => {
      const group = buildSilhouette(shape, dark);
      const box = new THREE.Box3().setFromObject(group);
      const size = box.getSize(new THREE.Vector3());
      expect(box.min.y).toBeCloseTo(0, 3);
      expect(size.y).toBeGreaterThan(0.15);
      expect(size.y).toBeLessThanOrEqual(SHELF.tall);
      expect(Math.max(size.x, size.z)).toBeLessThanOrEqual(SHELF.fit);
    });
  }

  it('is one dark material all over, so it reads as a shadow of what is coming', () => {
    const group = buildSilhouette('dog', dark);
    const used = new Set<THREE.Material>();
    group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) used.add((o as THREE.Mesh).material as THREE.Material);
    });
    expect([...used]).toEqual([dark]);
  });
});
