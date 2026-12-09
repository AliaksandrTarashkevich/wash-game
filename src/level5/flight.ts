import * as THREE from 'three';
import type { Pose } from './places';

/**
 * A dish's flight from one pose to another: up in an arc and down, turned on the way, and a full twirl about its own
 * axis for joy. Ends exactly on its target, so it lands without a jump. The flight's `lift` is how far over the higher
 * end the arc's middle rises (meters).
 */
export interface Flight {
  lift: number;
  /** Whole turns about the dish's own axis on the way. */
  twirl: number;
}

export const FLY_IN: Flight = { lift: 0.75, twirl: 1 };
export const FLY_OUT: Flight = { lift: 0.9, twirl: 1 };
export const FLY_BACK: Flight = { lift: 0.45, twirl: 0 };
/** From the rack to the show round the stand, at the end: a calm arc, no twirl. */
export const FLY_SHOW: Flight = { lift: 0.55, twirl: 0 };

const AXIS = new THREE.Vector3(0, 1, 0);
const twirlQ = new THREE.Quaternion();
const mid = new THREE.Vector3();

/** Sine in and out: slow off, fast between, slow landing. */
export const ease = (t: number): number => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t)));

/** Where a dish is `t` (0–1) of the way through a flight from `a` to `b`. */
export function flightPose(a: Pose, b: Pose, t: number, f: Flight, out: Pose): Pose {
  const e = ease(t);
  mid.addVectors(a.p, b.p).multiplyScalar(0.5);
  mid.y = Math.max(a.p.y, b.p.y) + f.lift;
  // A quadratic arc through the raised middle's control point.
  const u = 1 - e;
  out.p.set(0, 0, 0).addScaledVector(a.p, u * u).addScaledVector(mid, 2 * u * e).addScaledVector(b.p, e * e);
  out.q.slerpQuaternions(a.q, b.q, e).multiply(twirlQ.setFromAxisAngle(AXIS, 2 * Math.PI * f.twirl * e));
  return out;
}

/** How far a dish bobs down (meters) `t` seconds after it lands on the stand: a soft settle that dies away. */
export function settle(t: number, depth = 0.02): number {
  if (t < 0 || t > 0.6) return 0;
  return depth * Math.exp(-t / 0.11) * Math.sin(t * 30);
}
