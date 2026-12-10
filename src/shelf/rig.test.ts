import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Fader, sharedMaterials, type LevelRig } from './rig';

function figurine(material = new THREE.MeshStandardMaterial({ opacity: 0.9 })) {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  const light = new THREE.PointLight('#ffb35c', 0.06, 0.6, 2);
  root.add(mesh, light);
  return { root, mesh, light, material };
}

describe('a figurine fading with the shelf', () => {
  it('draws as it always does while whole: no dithering', () => {
    const f = figurine();
    const fade = new Fader(f.root);
    fade.set(1);
    expect(f.material.alphaHash).toBe(false);
    expect(f.material.opacity).toBe(0.9);
    expect(f.mesh.layers.test(new THREE.Layers())).toBe(true);
  });

  it('dithers away by alpha hash while it fades', () => {
    const f = figurine();
    const fade = new Fader(f.root);
    fade.set(0.5);
    expect(f.material.alphaHash).toBe(true);
    expect(f.material.opacity).toBeCloseTo(0.45, 9);
  });

  it('leaves the camera when gone, but keeps its light, so no shader has to change', () => {
    const f = figurine();
    const fade = new Fader(f.root);
    fade.set(0);
    expect(f.mesh.layers.test(new THREE.Layers())).toBe(false);
    expect(f.light.layers.test(new THREE.Layers())).toBe(true);
    expect(f.light.visible).toBe(true);
  });

  it('comes back exactly as it was', () => {
    const f = figurine();
    f.material.alphaHash = true;
    const fade = new Fader(f.root);
    fade.set(0);
    fade.set(0.3);
    fade.set(1);
    expect(f.material.alphaHash).toBe(true);
    expect(f.material.opacity).toBe(0.9);
    expect(f.mesh.layers.test(new THREE.Layers())).toBe(true);
  });
});

describe('materials two figurines share', () => {
  const rig = (id: string, root: THREE.Object3D) => ({ level: { id }, fade: new Fader(root) }) as unknown as LevelRig;

  it('finds none when each has its own', () => {
    expect(sharedMaterials([rig('wall', figurine().root), rig('pig', figurine().root)])).toEqual([]);
  });

  it('names one they share', () => {
    const shared = new THREE.MeshStandardMaterial({ name: 'oak' });
    expect(sharedMaterials([rig('wall', figurine(shared).root), rig('pig', figurine(shared).root)])).toEqual(['oak (wall, pig)']);
  });
});
