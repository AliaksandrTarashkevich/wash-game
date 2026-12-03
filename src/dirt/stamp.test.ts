import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { SprayStamp } from './mask';
import { SPRAY, StrokeTracker } from './stamp';

const dt = 1 / 60;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Dirt one stamp takes off the wall: dose × the spot's profile, summed over the face (CPU copy of SPRAY_FRAG's spot). */
function removedBy(s: SprayStamp): number {
  const r = SPRAY.radius;
  const h = r / 30;
  const ab = s.b.clone().sub(s.a);
  const p = new THREE.Vector2();
  let sum = 0;
  for (let x = Math.min(s.a.x, s.b.x) - r; x <= Math.max(s.a.x, s.b.x) + r; x += h) {
    for (let y = Math.min(s.a.y, s.b.y) - r; y <= Math.max(s.a.y, s.b.y) + r; y += h) {
      p.set(x, y).sub(s.a);
      const t = Math.min(1, Math.max(0, p.dot(ab) / Math.max(ab.lengthSq(), 1e-10)));
      const d = p.sub(ab.clone().multiplyScalar(t)).length();
      sum += 1 - smoothstep(0.2, 1, d / r);
    }
  }
  return s.dose * sum * h * h;
}

describe('StrokeTracker', () => {
  it('starts a stroke as a dot', () => {
    const t = new StrokeTracker();
    const s = t.next(new THREE.Vector2(0.5, 0.2), dt)!;
    expect(s.a.equals(s.b)).toBe(true);
    expect(s.b.x).toBeCloseTo(0.5);
    expect(s.dose).toBeCloseTo(SPRAY.rate * dt);
    expect(s.wet).toBe(true);
  });

  it('joins consecutive hits into a segment', () => {
    const t = new StrokeTracker();
    t.next(new THREE.Vector2(0.5, 0.2), dt);
    const s = t.next(new THREE.Vector2(0.52, 0.2), dt)!;
    expect(s.a.x).toBeCloseTo(0.5);
    expect(s.b.x).toBeCloseTo(0.52);
  });

  it('breaks the stroke on a jump', () => {
    const t = new StrokeTracker();
    t.next(new THREE.Vector2(0.1, 0.2), dt);
    const s = t.next(new THREE.Vector2(0.1 + SPRAY.maxJump + 0.05, 0.2), dt)!;
    expect(s.a.equals(s.b)).toBe(true);
    expect(s.dose).toBeCloseTo(SPRAY.rate * dt);
  });

  it('breaks the stroke when the aim leaves the wall', () => {
    const t = new StrokeTracker();
    t.next(new THREE.Vector2(0.4, 0.2), dt);
    expect(t.next(null, dt)).toBeNull();
    const s = t.next(new THREE.Vector2(0.42, 0.2), dt)!;
    expect(s.a.equals(s.b)).toBe(true);
  });

  it('removes as much dirt per frame when sweeping as when holding still', () => {
    const t = new StrokeTracker();
    const still = removedBy(t.next(new THREE.Vector2(0.3, 0.3), dt)!);
    for (const len of [SPRAY.radius, 2 * SPRAY.radius, 4 * SPRAY.radius]) {
      t.reset();
      t.next(new THREE.Vector2(0.3, 0.3), dt);
      const swept = removedBy(t.next(new THREE.Vector2(0.3 + len, 0.3), dt)!);
      expect(Math.abs(swept / still - 1)).toBeLessThan(0.03);
    }
  });

  it('starts fresh after reset', () => {
    const t = new StrokeTracker();
    t.next(new THREE.Vector2(0.3, 0.3), dt);
    t.reset();
    const s = t.next(new THREE.Vector2(0.32, 0.3), dt)!;
    expect(s.a.equals(s.b)).toBe(true);
  });
});
