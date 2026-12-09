/**
 * The lance in the player's hand: the water follows the hand smoothly.
 *
 * The player aims along the view, but the water leaves the nozzle, off to the side of it. Where the view crosses an
 * edge (from the fence to the house behind it, from the eaves to the wall below), what it meets jumps nearer or
 * farther, and water aimed straight at it would jump sideways with it. AimDepth lets the depth follow over a moment
 * instead: the stream sweeps across the gap while the point aimed at stays under the cursor.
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
