import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decalPlace, decalReach, decalsUnder, type Decal } from './decal';

/** A 0.2 × 0.1 m picture facing +z, its middle at (1, 0.5, 0). */
const decal = (o: Partial<Decal> = {}): Decal => ({
  map: new THREE.Texture(),
  center: new THREE.Vector3(1, 0.5, 0),
  normal: new THREE.Vector3(0, 0, 1),
  up: new THREE.Vector3(0, 1, 0),
  size: [0.2, 0.1],
  depth: 0.01,
  ...o,
});

describe('decalPlace', () => {
  it('puts the middle at the middle of the picture, and its right on the right as seen from the front', () => {
    const d = decal();
    expect(decalPlace(d, new THREE.Vector3(1, 0.5, 0))).toMatchObject({ u: 0.5, v: 0.5, out: 0 });
    // Seen from +z (in front), +x is on the right.
    const right = decalPlace(d, new THREE.Vector3(1.1, 0.5, 0));
    expect(right.u).toBeCloseTo(1);
    const top = decalPlace(d, new THREE.Vector3(1, 0.55, 0.004));
    expect(top.v).toBeCloseTo(1);
    expect(top.out).toBeCloseTo(0.004);
  });

  it('turns with its normal: on a wall facing +x, the picture runs along -z', () => {
    const d = decal({ normal: new THREE.Vector3(1, 0, 0) });
    // Seen from +x, looking toward -x, the right is -z.
    expect(decalPlace(d, new THREE.Vector3(1, 0.5, -0.1)).u).toBeCloseTo(1);
  });
});

describe('decalReach', () => {
  const up = new THREE.Vector3(0, 0, 1);
  it('paints what lies in its box and faces it', () => {
    expect(decalReach(decal(), new THREE.Vector3(1.05, 0.52, 0.005), up)).toBe(1);
  });

  it('leaves alone what lies outside its picture, or deeper than its depth', () => {
    expect(decalReach(decal(), new THREE.Vector3(1.11, 0.5, 0), up)).toBe(0);
    expect(decalReach(decal(), new THREE.Vector3(1, 0.5, -0.02), up)).toBe(0);
  });

  it('never paints a side turned away, so it does not show on the back of what it lies on', () => {
    expect(decalReach(decal(), new THREE.Vector3(1, 0.5, 0), new THREE.Vector3(0, 0, -1))).toBe(0);
    expect(decalReach(decal(), new THREE.Vector3(1, 0.5, 0), new THREE.Vector3(1, 0, 0))).toBe(0);
  });

  it('leaves bare the side of a gap, though its smooth normal leans out toward the face', () => {
    // A plank's side in the gap between two planks: smooth normal half out, the triangle itself square to the face.
    const leaning = new THREE.Vector3(1, 0, 1).normalize();
    expect(decalReach(decal(), new THREE.Vector3(1, 0.5, -0.003), leaning, new THREE.Vector3(1, 0, 0))).toBe(0);
    // The same point on a face that really faces it.
    expect(decalReach(decal(), new THREE.Vector3(1, 0.5, -0.003), leaning, up)).toBe(1);
  });
});

describe('decalsUnder', () => {
  it('gives each decal uniforms of its own and paints them in order', () => {
    const u = decalsUnder([decal(), decal({ glow: 0 })]);
    expect(u.uniforms.uDecal0Map.value).toBeInstanceOf(THREE.Texture);
    expect(u.uniforms.uDecal1Glow.value).toBe(0);
    expect(u.uniforms.uDecal0Glow.value).toBe(1);
    // The right and up come scaled by the size, so a dot product is the place on the picture.
    expect((u.uniforms.uDecal0Right.value as THREE.Vector3).length()).toBeCloseTo(1 / 0.2);
    expect(u.main.indexOf('uDecal0Map')).toBeLessThan(u.main.indexOf('uDecal1Map'));
    expect(u.pars).toContain('void w_decal(');
  });
});
