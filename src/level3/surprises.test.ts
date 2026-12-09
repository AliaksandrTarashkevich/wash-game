import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cottageSurprises, surpriseDecals, type SurpriseLook } from './surprises';

/** A root as GLTFLoader gives it: the model's empties carry their extras in userData. */
function model(): THREE.Group {
  const root = new THREE.Group();
  root.position.set(0, 0.3, 0);
  const cat = new THREE.Object3D();
  cat.name = 'surprise_cat';
  cat.position.set(0.4786, 0.2958, -0.2729);
  cat.userData = { surprisePart: 'glass', surpriseNormal: [1, 0, 0], surpriseUp: [0, 1, 0], surpriseSize: [0.036, 0.045] };
  const plate = new THREE.Object3D();
  plate.name = 'surprise_number';
  plate.position.set(-0.12, 0.2069, 0.1214);
  plate.userData = { surprisePart: 'door', surpriseNormal: [0, 0, 1], surpriseUp: [0, 1, 0], surpriseSize: [0.034, 0.0266] };
  const stray = new THREE.Object3D();
  stray.name = 'surprise_unknown';
  stray.userData = { surprisePart: 'door', surpriseNormal: [0, 0, 1], surpriseUp: [0, 1, 0], surpriseSize: [0.1, 0.1] };
  root.add(cat, plate, stray);
  return root;
}

const looks: Record<string, SurpriseLook> = {
  cat: { picture: () => new THREE.Texture(), depth: 0.003, glow: 0 },
  number: { picture: () => new THREE.Texture(), depth: 0.0035, glow: 1 },
};

describe('the cottage surprises', () => {
  it('finds each one where the model marks it, in the root space, on its part', () => {
    const decals = surpriseDecals(model(), looks);
    expect([...decals.keys()].sort()).toEqual(['door', 'glass']);
    const cat = decals.get('glass')![0];
    // In the root's own space, whatever the root's place in the world.
    expect(cat.center.toArray().map((x) => +x.toFixed(4))).toEqual([0.4786, 0.2958, -0.2729]);
    expect(cat.normal.toArray()).toEqual([1, 0, 0]);
    expect(cat.size).toEqual([0.036, 0.045]);
    // The cat hides the window's light behind it; the plate lets the door be.
    expect(cat.glow).toBe(0);
    expect(decals.get('door')![0].glow).toBe(1);
  });

  it('paints only the surprises it knows a look for', () => {
    expect(surpriseDecals(model(), looks).get('door')).toHaveLength(1);
  });

  it('gives a part without surprises nothing under its dirt', () => {
    const under = cottageSurprises(model(), looks);
    expect(under.get('wall_front')).toBeUndefined();
    expect(under.get('glass')?.main).toContain('w_decal(');
  });
});
