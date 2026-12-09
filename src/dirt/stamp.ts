import * as THREE from 'three';
import type { SprayStamp } from './mask';
import { NOZZLES, type Nozzle } from '../spray/nozzles';

/** The longest join between two frames' spots, in meters: a farther jump starts a new stroke. */
export const SPRAY = { maxJump: 0.25 };

/** Where the stream lands this frame: a point on a washable frame, in turntable space, and the way the water flies. */
export interface Landing {
  point: THREE.Vector3;
  frame: number;
  dir: THREE.Vector3;
}

/**
 * Turns the spot's position, frame by frame, into stamps.
 * Consecutive hits are joined into a segment the spot slides along, so the mask counts every texel it sweeps over,
 * however fast. The nozzle sets the spot's shape and power.
 * A stroke breaks on a jump and when the spot moves onto another object: the segment would cut through the air.
 */
export class StrokeTracker {
  private last: THREE.Vector3 | null = null;
  private lastFrame = -1;

  /** `turn`: how far the fan's strip is turned from upright around the stream, in radians (FanTurn). */
  next(landing: Landing | null, nozzle: Nozzle = NOZZLES.fan25, turn = 0): SprayStamp | null {
    if (!landing) {
      this.last = null;
      return null;
    }
    const b = landing.point.clone();
    const joined = this.last && this.lastFrame === landing.frame && this.last.distanceTo(b) <= SPRAY.maxJump;
    const a = joined ? this.last!.clone() : b.clone();
    this.last = b.clone();
    this.lastFrame = landing.frame;
    return {
      a,
      b,
      dir: landing.dir.clone(),
      frame: landing.frame,
      half: [nozzle.spot.w / 2, nozzle.spot.h / 2],
      round: nozzle.spot.round,
      power: nozzle.power,
      wet: true,
      turn,
    };
  }

  reset(): void {
    this.last = null;
  }
}
