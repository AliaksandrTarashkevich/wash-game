import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Splash } from './splash';
import { WATER_LOOKS, type SplashLook } from './look';

const DT = 1 / 60;
const wall = () => ({
  point: new THREE.Vector3(0.1, 0.9, 0.05),
  normal: new THREE.Vector3(0, 0, 1),
  incoming: new THREE.Vector3(0.3, -0.1, -1).normalize(),
  reach: 0.125,
  turn: 0.4,
});
const parts = (s: Splash) => {
  const drops = s.group.children[0] as THREE.InstancedMesh;
  const mist = s.group.children.find((o) => (o as THREE.Points).isPoints) as THREE.Points;
  return { drops, mist };
};
/** Water lands for `on` frames, then not for `off` frames. */
function run(s: Splash, on: number, off: number): void {
  for (let i = 0; i < on; i++) s.update(DT, wall());
  for (let i = 0; i < off; i++) s.update(DT, null);
}
/** A sum over every drop's matrix and every mist dot's place and opacity: equal sums, the same splash. */
function fingerprint(s: Splash): number {
  const { drops, mist } = parts(s);
  let sum = 0;
  const m = drops.instanceMatrix.array as Float32Array;
  for (let i = 0; i < 420 * 16; i++) sum += m[i] * ((i % 97) + 1);
  const pos = mist.geometry.attributes.position.array as Float32Array;
  const alpha = mist.geometry.attributes.aAlpha.array as Float32Array;
  for (let i = 0; i < 100 * 3; i++) sum += pos[i] * ((i % 89) + 1);
  for (let i = 0; i < 100; i++) sum += alpha[i] * ((i % 83) + 1);
  return sum;
}
const alive = (s: Splash) => {
  const { drops } = parts(s);
  const m = new THREE.Matrix4();
  const x = new THREE.Vector3();
  let n = 0;
  for (let i = 0; i < drops.count; i++) {
    drops.getMatrixAt(i, m);
    if (x.setFromMatrixColumn(m, 0).lengthSq() > 0) n++;
  }
  return n;
};

describe('Splash looks', () => {
  // Measured on the splash as it was (main 7beecbb) before looks existed: the same scripted landing gives the same sum.
  const BEFORE = 30584.6195903387;

  it('splashes exactly as before when given no look', () => {
    const s = new Splash(new THREE.Texture());
    run(s, 90, 20);
    expect(fingerprint(s)).toBeCloseTo(BEFORE, 6);
  });

  it('splashes exactly as before with `now`', () => {
    const s = new Splash(new THREE.Texture());
    if ('setLook' in s) (s as unknown as { setLook(l: SplashLook): void }).setLook(WATER_LOOKS.now.splash);
    run(s, 90, 20);
    expect(fingerprint(s)).toBeCloseTo(BEFORE, 6);
  });
});

describe('Splash looks: more water', () => {
  const now = WATER_LOOKS.now.splash;
  const withLook = (l: SplashLook) => {
    const s = new Splash(new THREE.Texture());
    s.setLook(l);
    return s;
  };

  it('throws as many more drops as the look asks', () => {
    const a = withLook(now);
    const b = withLook({ ...now, drops: 2, maxDrops: 1400 });
    run(a, 6, 0);
    run(b, 6, 0);
    expect(alive(b)).toBeGreaterThan(1.8 * alive(a));
    expect(alive(b)).toBeLessThan(2.2 * alive(a));
  });

  it("never has more drops in the air than the look's ring holds", () => {
    const s = withLook({ ...now, drops: 4, dropLife: 3, maxDrops: 500 });
    run(s, 120, 0);
    expect(alive(s)).toBeLessThanOrEqual(500);
    expect(alive(s)).toBeGreaterThan(400);
  });

  it('lays foam where the water lands, along the strip, and lets it fade once the water stops', () => {
    const s = withLook({ ...now, foam: 0.8, foamSize: 0.06 });
    const foam = s.group.getObjectByName('foam') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    expect(foam.visible).toBe(false);
    run(s, 20, 0);
    expect(foam.visible).toBe(true);
    expect(foam.material.uniforms.uAlpha.value).toBeGreaterThan(0.6);
    // On the surface, a hair in front of it, and as long as the strip plus room for the foam on both ends.
    const e = wall();
    expect(foam.position.clone().sub(e.point).dot(e.normal)).toBeGreaterThan(0);
    expect(foam.position.distanceTo(e.point)).toBeLessThan(0.01);
    expect(foam.scale.x).toBeCloseTo(2 * (e.reach + 2 * 0.06), 6);
    run(s, 0, 90);
    expect(foam.material.uniforms.uAlpha.value).toBeLessThan(0.02);
    expect(foam.visible).toBe(false);
  });

  it('lays no foam with `now`', () => {
    const s = withLook(now);
    run(s, 30, 0);
    expect((s.group.getObjectByName('foam') as THREE.Mesh).visible).toBe(false);
  });

  it('draws the mist as glowing spray or as white puffs, as the look asks', () => {
    const add = withLook(now);
    const puffs = withLook({ ...now, mistBlend: 'normal' });
    expect((parts(add).mist.material as THREE.Material).blending).toBe(THREE.AdditiveBlending);
    expect((parts(puffs).mist.material as THREE.Material).blending).toBe(THREE.NormalBlending);
  });

  it('sizes the mist by the look', () => {
    const s = withLook({ ...now, mistSize: 2 });
    s.setPointScale(500);
    expect((parts(s).mist.material as THREE.ShaderMaterial).uniforms.uScale.value).toBeCloseTo(1000, 6);
  });
});
