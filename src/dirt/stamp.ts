import * as THREE from 'three';
import type { SprayStamp } from './mask';
import { NOZZLES, type Nozzle } from '../spray/nozzles';

/** The spray: dose per second at the spot's centre (the nozzle's power and each layer's toughness scale what it takes off), longest join between frames. */
export const SPRAY = { rate: 1.6, maxJump: 0.25 };

/** Where the stream lands this frame: a point on a washable frame, in turntable space, and the way the water flies. */
export interface Landing {
  point: THREE.Vector3;
  frame: number;
  dir: THREE.Vector3;
}

/**
 * Turns the spot's position, frame by frame, into stamps.
 * Consecutive hits are joined into a segment so fast strokes leave no gaps, and the frame's
 * dose is spread over the swept length, so sweeping fast never cleans more per second than holding still:
 * with the spot's profile, a segment of length len covers (1 + 0.97·len/radius) times the dirt a dot does.
 * The nozzle sets the spot's radius and power.
 * A stroke breaks on a jump and when the spot moves onto another object: the segment would cut through the air.
 */
export class StrokeTracker {
  private last: THREE.Vector3 | null = null;
  private lastFrame = -1;

  next(landing: Landing | null, dt: number, nozzle: Nozzle = NOZZLES.fan25): SprayStamp | null {
    if (!landing) {
      this.last = null;
      return null;
    }
    const b = landing.point.clone();
    const joined = this.last && this.lastFrame === landing.frame && this.last.distanceTo(b) <= SPRAY.maxJump;
    const a = joined ? this.last!.clone() : b.clone();
    const len = a.distanceTo(b);
    this.last = b.clone();
    this.lastFrame = landing.frame;
    const dose = (SPRAY.rate * dt) / (1 + len / nozzle.radius);
    return { a, b, dir: landing.dir.clone(), frame: landing.frame, dose, radius: nozzle.radius, stretch: nozzle.stretch, power: nozzle.power, wet: true };
  }

  reset(): void {
    this.last = null;
  }
}
