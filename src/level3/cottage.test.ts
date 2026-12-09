import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COTTAGE, modelName, SCREENS, SOFT } from './cottage';

describe('the cottage garden', () => {
  it('has room past the lawn: he walks to the table, never off it', () => {
    expect(COTTAGE.edge).toBeGreaterThan(1.05);
    expect(COTTAGE.edge + 0.02).toBeLessThan(COTTAGE.tableR);
  });

  it('lets him, the water and the camera through what is soft; curtains hide what is behind them', () => {
    for (const n of ['grass', 'flowers', 'leaves', 'tree_leaves', 'curtains']) expect(SOFT.has(n)).toBe(true);
    expect(SOFT.has('wash:door')).toBe(false);
    for (const n of SCREENS) expect(SOFT.has(n)).toBe(true);
  });
});

describe('modelName', () => {
  it('reads the name the model gave a mesh, through what GLTFLoader does to it', () => {
    const plain = new THREE.Mesh();
    plain.name = 'flowers';
    expect(modelName(plain)).toBe('flowers');

    // ':' is dropped from the object's name; the original is kept in userData.
    const part = new THREE.Mesh();
    part.name = 'washdoor';
    part.userData.name = 'wash:door';
    expect(modelName(part)).toBe('wash:door');

    // A many-material mesh: a group with the name, numbered pieces under it.
    const group = new THREE.Group();
    group.name = 'leaves';
    const piece = new THREE.Mesh();
    piece.name = 'leaves_1';
    group.add(piece);
    expect(modelName(piece)).toBe('leaves');

    // Blender's duplicates.
    const dup = new THREE.Mesh();
    dup.name = 'tree_leaves.001';
    expect(modelName(dup)).toBe('tree_leaves');
  });

  it('falls back to a parent when a mesh has no name', () => {
    const group = new THREE.Group();
    group.name = 'grass';
    const m = new THREE.Mesh();
    group.add(m);
    expect(modelName(m)).toBe('grass');
  });
});
