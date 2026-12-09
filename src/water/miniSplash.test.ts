import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MiniSplash, atCleanerSize } from './miniSplash';
import { WATER_LOOKS } from './look';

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

  it("adds half of what a look adds to the old splash: the cottage's strip is smaller than its splash", () => {
    const real = WATER_LOOKS.real.splash;
    const l = atCleanerSize(real, 0.3);
    expect(l.drops).toBeCloseTo(1 + (real.drops - 1) / 2, 9);
    expect(l.dropSize).toBeCloseTo(1 + (real.dropSize - 1) / 2, 9);
    expect(l.dropSpeed).toBeCloseTo(1 + (real.dropSpeed - 1) / 2, 9);
    expect(l.mist).toBeCloseTo(1 + (real.mist - 1) / 2, 9);
    // The foam spreads past the strip in step with it: the strip is a fifth of the wall's, the splash a third.
    expect(l.foamSize).toBeCloseTo((real.foamSize * 0.2) / 0.3, 9);
    expect(l.mistBlend).toBe(real.mistBlend);
    expect(l.maxDrops).toBe(real.maxDrops);
    // The water as it was stays exactly as it was.
    expect(atCleanerSize(WATER_LOOKS.now.splash, 0.3)).toEqual(WATER_LOOKS.now.splash);
  });

  it('draws a look at that size', () => {
    const real = WATER_LOOKS.real.splash;
    const a = new MiniSplash(new THREE.Texture(), 0.3);
    a.setLook(real);
    const b = new MiniSplash(new THREE.Texture(), 0.3);
    b.splash.setLook(real);
    for (let i = 0; i < 30; i++) {
      a.update(1 / 60, emit());
      b.update(1 / 60, emit());
    }
    expect(drops(a).length).toBeLessThan(drops(b).length * 0.85);
  });

  it('stops splashing when the water stops', () => {
    const ms = new MiniSplash(new THREE.Texture(), 0.3);
    ms.update(1 / 60, emit());
    for (let i = 0; i < 300; i++) ms.update(1 / 60, null);
    expect(ms.busy).toBe(false);
  });
});
