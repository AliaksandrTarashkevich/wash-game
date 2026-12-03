import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SPRAY, StrokeTracker } from './stamp';

const dt = 1 / 60;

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

  it('spreads the dose over the swept length', () => {
    const t = new StrokeTracker();
    const still = t.next(new THREE.Vector2(0.3, 0.3), dt)!.dose;
    const swept = t.next(new THREE.Vector2(0.3 + 4 * SPRAY.radius, 0.3), dt)!.dose;
    expect(swept).toBeCloseTo(still / 3, 6);
  });

  it('starts fresh after reset', () => {
    const t = new StrokeTracker();
    t.next(new THREE.Vector2(0.3, 0.3), dt);
    t.reset();
    const s = t.next(new THREE.Vector2(0.32, 0.3), dt)!;
    expect(s.a.equals(s.b)).toBe(true);
  });
});
