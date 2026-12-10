import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ease, flightPose, FLY_IN, settle } from './flight';
import { pose } from './places';

const a = pose(new THREE.Vector3(-1.7, 0.05, -0.6), new THREE.Quaternion());
const b = pose(new THREE.Vector3(0, 0.6, 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));

describe("a dish's flight", () => {
  it('starts and ends exactly on its poses', () => {
    const out = pose(new THREE.Vector3(), new THREE.Quaternion());
    flightPose(a, b, 0, FLY_IN, out);
    expect(out.p.distanceTo(a.p)).toBeLessThan(1e-9);
    expect(Math.abs(out.q.dot(a.q))).toBeCloseTo(1, 9);
    flightPose(a, b, 1, FLY_IN, out);
    expect(out.p.distanceTo(b.p)).toBeLessThan(1e-9);
    expect(Math.abs(out.q.dot(b.q))).toBeCloseTo(1, 9);
  });

  it('rises over both ends on the way', () => {
    const out = pose(new THREE.Vector3(), new THREE.Quaternion());
    flightPose(a, b, 0.5, FLY_IN, out);
    expect(out.p.y).toBeGreaterThan(b.p.y + 0.2);
  });

  it('eases in and out', () => {
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    expect(ease(0.1)).toBeLessThan(0.1);
    expect(ease(0.9)).toBeGreaterThan(0.9);
  });

  it('settles on the stand and is still after a moment', () => {
    expect(settle(0)).toBe(0);
    expect(Math.abs(settle(0.05))).toBeGreaterThan(0.005);
    expect(settle(0.7)).toBe(0);
  });
});
