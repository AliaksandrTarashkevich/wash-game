import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MiniSplash } from './miniSplash';

/** World positions of the drops in the air. */
function drops(ms: MiniSplash): THREE.Vector3[] {
  ms.group.updateMatrixWorld(true);
  const mesh = ms.group.children.find((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh;
  const m = new THREE.Matrix4();
  const axis = new THREE.Vector3();
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    // A drop that is gone is scaled to nothing (decompose would call that scale 1).
    if (axis.setFromMatrixColumn(m, 0).lengthSq() > 0) out.push(new THREE.Vector3().setFromMatrixPosition(m).applyMatrix4(ms.group.matrixWorld));
  }
  return out;
}

describe('MiniSplash', () => {
  const at = new THREE.Vector3(0.1, 0.2, 0.3);
  const emit = () => ({ point: at.clone(), normal: new THREE.Vector3(0, 0, 1), incoming: new THREE.Vector3(0, 0, -1), reach: 0.006 });

  it('splashes where the water lands, in a spray k times smaller than the wall', () => {
    const ms = new MiniSplash(new THREE.Texture(), 0.3);
    ms.update(1 / 60, emit());
    const live = drops(ms);
    expect(live.length).toBeGreaterThan(5);
    // The wall's drops start up to ~6 cm from the spot; here up to a third of that.
    for (const d of live) expect(d.distanceTo(at)).toBeLessThan(0.025);
  });

  it('keeps the mist dots in step with the drops', () => {
    const ms = new MiniSplash(new THREE.Texture(), 0.3);
    ms.setPointScale(1000);
    const mist = ms.group.children.find((o) => (o as THREE.Points).isPoints) as THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
    expect(mist.material.uniforms.uScale.value).toBeCloseTo(300);
  });

  it('knows the table top in world height', () => {
    const ms = new MiniSplash(new THREE.Texture(), 0.3);
    ms.tableTop = 0.12;
    expect(ms.splash.tableTop).toBeCloseTo(0.4);
    expect(ms.tableTop).toBeCloseTo(0.12);
  });

  it('stops splashing when the water stops', () => {
    const ms = new MiniSplash(new THREE.Texture(), 0.3);
    ms.update(1 / 60, emit());
    for (let i = 0; i < 300; i++) ms.update(1 / 60, null);
    expect(ms.busy).toBe(false);
  });
});
