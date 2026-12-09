import * as THREE from 'three';
import { WALK } from './walker';

const deg = THREE.MathUtils.degToRad;

/**
 * The cleaner is a figurine without a skeleton, so he walks the way a toy is walked across a table: he rocks from
 * foot to foot with a little hop on each step and leans into the walk.
 */
export const GAIT = {
  /** Ground covered by one step (m). */
  stride: 0.03,
  /** Hop on each step (m). */
  hop: 0.005,
  /** Rock from side to side (rad). */
  sway: deg(8),
  /** Lean forward at full speed (rad). */
  lean: deg(5),
  /** How quickly the waddle starts and settles (1/s). */
  settle: 8,
};

export interface Pose {
  /** Up from the feet (m). */
  lift: number;
  /** Rock about his walking direction (rad), positive to his right. */
  roll: number;
  /** Lean forward (rad). */
  lean: number;
}

export class Gait {
  /** Half a turn per step. */
  phase = 0;
  private amount = 0;

  update(dt: number, speed: number): void {
    if (!(dt > 0)) return;
    const want = Math.min(1, speed / WALK.speed);
    this.amount += (want - this.amount) * (1 - Math.exp(-GAIT.settle * dt));
    if (want === 0 && this.amount < 1e-4) this.amount = 0;
    this.phase += ((speed * dt) / GAIT.stride) * Math.PI;
  }

  pose(): Pose {
    if (this.amount === 0) return { lift: 0, roll: 0, lean: 0 };
    const s = Math.sin(this.phase);
    return { lift: Math.abs(s) * GAIT.hop * this.amount, roll: s * GAIT.sway * this.amount, lean: GAIT.lean * this.amount };
  }
}
