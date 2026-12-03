import * as THREE from 'three';
import type { SprayStamp } from './mask';

/** The spray spot on the wall: radius in meters, dirt removed per second at its centre, longest join between frames. */
export const SPRAY = { radius: 0.045, rate: 1.6, maxJump: 0.25 };

/**
 * Turns the spot's position on the face, frame by frame, into stamps.
 * Consecutive hits are joined into a segment so fast strokes leave no gaps, and the frame's
 * dose is spread over the swept length, so sweeping fast never cleans more per second than holding still:
 * with the spot's profile, a segment of length len covers (1 + 0.97·len/radius) times the dirt a dot does.
 */
export class StrokeTracker {
  private last: THREE.Vector2 | null = null;

  next(face: THREE.Vector2 | null, dt: number): SprayStamp | null {
    if (!face) {
      this.last = null;
      return null;
    }
    const b = face.clone();
    const a = this.last && this.last.distanceTo(b) <= SPRAY.maxJump ? this.last.clone() : b.clone();
    const len = a.distanceTo(b);
    this.last = b.clone();
    return { a, b, dose: (SPRAY.rate * dt) / (1 + len / SPRAY.radius), wet: true };
  }

  reset(): void {
    this.last = null;
  }
}
