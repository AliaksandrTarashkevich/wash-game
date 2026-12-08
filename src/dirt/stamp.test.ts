import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { SprayStamp } from './mask';
import { SPRAY, StrokeTracker, type Landing } from './stamp';
import { NOZZLES } from '../spray/nozzles';

const dt = 1 / 60;
const INTO_WALL = new THREE.Vector3(0, 0, -1);

/** A landing on the front of the wall (frame 0), at face-plane point (x, y). */
const on = (x: number, y: number, frame = 0): Landing => ({ point: new THREE.Vector3(x, y, 0), frame, dir: INTO_WALL });

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Dirt one stamp takes off a flat face it hits square on: dose × the spot's profile, summed (CPU copy of SPRAY_FRAG's spot). */
function removedBy(s: SprayStamp): number {
  const r = s.radius;
  const h = r / 30;
  const ab = s.b.clone().sub(s.a);
  const p = new THREE.Vector3();
  let sum = 0;
  for (let x = Math.min(s.a.x, s.b.x) - r; x <= Math.max(s.a.x, s.b.x) + r; x += h) {
    for (let y = Math.min(s.a.y, s.b.y) - r; y <= Math.max(s.a.y, s.b.y) + r; y += h) {
      p.set(x, y, 0).sub(s.a);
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
    const s = t.next(on(0.5, 0.2), dt)!;
    expect(s.a.equals(s.b)).toBe(true);
    expect(s.b.x).toBeCloseTo(0.5);
    expect(s.dose).toBeCloseTo(SPRAY.rate * dt);
    expect(s.wet).toBe(true);
    expect(s.dir.z).toBeCloseTo(-1);
  });

  it('joins consecutive hits into a segment', () => {
    const t = new StrokeTracker();
    t.next(on(0.5, 0.2), dt);
    const s = t.next(on(0.52, 0.2), dt)!;
    expect(s.a.x).toBeCloseTo(0.5);
    expect(s.b.x).toBeCloseTo(0.52);
  });

  it('breaks the stroke on a jump', () => {
    const t = new StrokeTracker();
    t.next(on(0.1, 0.2), dt);
    const s = t.next(on(0.1 + SPRAY.maxJump + 0.05, 0.2), dt)!;
    expect(s.a.equals(s.b)).toBe(true);
    expect(s.dose).toBeCloseTo(SPRAY.rate * dt);
  });

  it('breaks the stroke when the aim leaves the washable things', () => {
    const t = new StrokeTracker();
    t.next(on(0.4, 0.2), dt);
    expect(t.next(null, dt)).toBeNull();
    const s = t.next(on(0.42, 0.2), dt)!;
    expect(s.a.equals(s.b)).toBe(true);
  });

  it('breaks the stroke when the frame changes', () => {
    const t = new StrokeTracker();
    t.next(on(0.4, 0.2, 0), dt);
    const s = t.next(on(0.42, 0.2, 3), dt)!;
    expect(s.a.equals(s.b)).toBe(true);
    expect(s.frame).toBe(3);
  });

  it('removes as much dirt per frame when sweeping as when holding still', () => {
    const t = new StrokeTracker();
    const still = removedBy(t.next(on(0.3, 0.3), dt)!);
    for (const len of [NOZZLES.fan25.radius, 2 * NOZZLES.fan25.radius, 4 * NOZZLES.fan25.radius]) {
      t.reset();
      t.next(on(0.3, 0.3), dt);
      const swept = removedBy(t.next(on(0.3 + len, 0.3), dt)!);
      expect(Math.abs(swept / still - 1)).toBeLessThan(0.03);
    }
  });

  it('starts fresh after reset', () => {
    const t = new StrokeTracker();
    t.next(on(0.3, 0.3), dt);
    t.reset();
    const s = t.next(on(0.32, 0.3), dt)!;
    expect(s.a.equals(s.b)).toBe(true);
  });
});
