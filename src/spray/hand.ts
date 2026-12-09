import * as THREE from 'three';

/**
 * The lance in the player's hand: the water follows the hand smoothly.
 *
 * The player aims along the view, but the water leaves the nozzle, off to the side of it. Where the view crosses an
 * edge (from the fence to the house behind it, from the eaves to the wall below), what it meets jumps nearer or
 * farther, and water aimed straight at it would jump sideways with it. AimDepth lets the depth follow over a moment
 * instead: the stream sweeps across the gap while the point aimed at stays under the cursor.
 *
 * And as a hand turns the lance, the fan's strip turns across the way it is swept (FanTurn).
 */

/** Seconds the water takes to follow about two thirds of a change of the hand's aim: nearly all of it within 0.15 s. */
export const FOLLOW = 0.05;

/** `from` moved toward `to` over `dt` seconds, as the water follows the hand. */
export function follow(from: number, to: number, dt: number, lag = FOLLOW): number {
  return from + (to - from) * (1 - Math.exp(-dt / lag));
}

/** How far along the view the player aims, eased across jumps. */
export class AimDepth {
  private depth: number | null = null;

  /** This frame's depth along the view, from the depth of what the view meets now (`raw`). */
  next(dt: number, raw: number): number {
    this.depth = this.depth === null || !Number.isFinite(this.depth) ? raw : follow(this.depth, raw, dt);
    return this.depth;
  }

  /** The spray stopped: the next one takes its depth as it comes. */
  reset(): void {
    this.depth = null;
  }
}

/** Slower than this, in meters a second across the view, the hand is holding still: the fan keeps its turn. */
const STILL = 0.15;
/** Seconds the fan takes to turn about two thirds of the way to lying across the sweep. */
const TURN_LAG = 0.08;
/** A move across the view longer than this in one frame, in meters, is a jump to another spot, not a sweep. */
const JUMP = 0.15;
const UP = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);

/**
 * The fan's strip turned `turn` radians from upright around the way the water flies (`dir`, unit length): `spread` runs
 * along the strip and `across` across it, both unit length and square to the stream. Upright (0), `spread` points as
 * near to straight up as it can and `across` lies level; a quarter turn either way lays the strip level.
 */
export function fanFrame(dir: THREE.Vector3, turn: number): { across: THREE.Vector3; spread: THREE.Vector3 } {
  const level = new THREE.Vector3().crossVectors(dir, UP);
  if (level.lengthSq() < 1e-6) level.copy(X);
  else level.normalize();
  const up = new THREE.Vector3().crossVectors(level, dir).normalize();
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  return {
    across: level.clone().multiplyScalar(c).addScaledVector(up, -s),
    spread: up.multiplyScalar(c).addScaledVector(level, s),
  };
}

/**
 * Turns the fan's strip across the way the player sweeps it, as a hand turns the lance: swept up and down, the strip
 * lies level; side to side, it stands upright; on a slant, square to it. It turns smoothly, the short way round, and
 * keeps its turn while the hand holds still.
 */
export class FanTurn {
  /** Radians from upright, around the stream: 0 upright, ±π/2 level. */
  angle = 0;
  private last: THREE.Vector3 | null = null;

  /**
   * Follows the point aimed at to `point`, the player looking along `look` (unit length); returns the turn. A move
   * along the view is the aim's depth catching up, not the hand: only the move across it counts.
   */
  next(dt: number, point: THREE.Vector3, look: THREE.Vector3): number {
    const last = this.last;
    this.last = point.clone();
    if (!last || dt <= 0) return this.angle;
    const move = point.clone().sub(last);
    move.addScaledVector(look, -move.dot(look));
    const moved = move.length();
    if (moved > JUMP || moved < STILL * dt) return this.angle;
    const { across, spread } = fanFrame(look, 0);
    // Square to the sweep: the strip's turn from upright is the sweep's angle from level.
    const want = Math.atan2(-move.dot(spread), move.dot(across));
    // A line has no front and back: turn the short way round, never more than a quarter turn.
    const d = want - this.angle;
    this.angle += (d - Math.PI * Math.round(d / Math.PI)) * (1 - Math.exp(-dt / TURN_LAG));
    this.angle -= Math.PI * Math.round(this.angle / Math.PI);
    return this.angle;
  }

  /** The spray stopped: the next one starts from where it lands, without turning toward it. */
  reset(): void {
    this.last = null;
  }
}
