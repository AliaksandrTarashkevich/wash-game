import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { modelName, stopsCamera } from './cottage';

describe('stopsCamera', () => {
  it('stops the camera at the house, but not at the low fence it looks over, nor at what is soft', () => {
    expect(stopsCamera('wash:door')).toBe(true);
    expect(stopsCamera('wash:back_wall')).toBe(true);
    expect(stopsCamera('wash:fence_left')).toBe(false);
    expect(stopsCamera('wash:fence_right')).toBe(false);
    expect(stopsCamera('grass')).toBe(false);
    expect(stopsCamera('tree_leaves')).toBe(false);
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
