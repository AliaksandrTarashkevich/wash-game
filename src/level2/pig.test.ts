import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Droplets } from './pig';
import { REACTION, type Drop } from './reaction';

describe('Droplets', () => {
  const early: Drop = { from: [0, 1, 0], velocity: [1, 1, 0], delay: 0 };
  const late: Drop = { from: [0, 1, 0], velocity: [-1, 1, 0], delay: 0.5 };

  it('draws only the drops in the air, as little lit balls of water', () => {
    const d = new Droplets([early, late]);
    expect(d.mesh).toBeInstanceOf(THREE.InstancedMesh);
    expect(d.mesh.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    // The first drop has just left the pig; the second hasn't yet.
    expect(d.show(REACTION.brace + 0.1)).toBe(true);
    expect(d.mesh.count).toBe(1);
    expect(d.mesh.visible).toBe(true);
    const m = new THREE.Matrix4();
    d.mesh.getMatrixAt(0, m);
    const at = new THREE.Vector3().setFromMatrixPosition(m);
    expect(at.x).toBeGreaterThan(0);
  });

  it('shows nothing before the shake and after the last drop has fallen', () => {
    const d = new Droplets([early, late]);
    expect(d.show(0)).toBe(false);
    expect(d.mesh.visible).toBe(false);
    expect(d.show(REACTION.brace + 0.5 + REACTION.drops.life + 0.1)).toBe(false);
    expect(d.mesh.count).toBe(0);
  });

  it('hides them all for "Wash again"', () => {
    const d = new Droplets([early]);
    d.show(REACTION.brace + 0.1);
    d.hide();
    expect(d.mesh.visible).toBe(false);
    expect(d.mesh.count).toBe(0);
  });
});
