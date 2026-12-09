import { describe, expect, it } from 'vitest';
import { GAIT, Gait } from './gait';
import { WALK } from './walker';

function run(g: Gait, seconds: number, speed: number): void {
  for (let i = 0; i < Math.round(seconds * 60); i++) g.update(1 / 60, speed);
}

describe('Gait', () => {
  it('stands still at rest', () => {
    const g = new Gait();
    run(g, 1, 0);
    expect(g.pose()).toEqual({ lift: 0, roll: 0, lean: 0 });
  });

  it('waddles while walking: hops on every step and rocks side to side', () => {
    const g = new Gait();
    run(g, 1, WALK.speed);
    let minRoll = 0;
    let maxRoll = 0;
    let maxLift = 0;
    for (let i = 0; i < 60; i++) {
      g.update(1 / 60, WALK.speed);
      const p = g.pose();
      expect(p.lift).toBeGreaterThanOrEqual(0);
      expect(p.lift).toBeLessThanOrEqual(GAIT.hop + 1e-12);
      expect(p.lean).toBeCloseTo(GAIT.lean, 3);
      minRoll = Math.min(minRoll, p.roll);
      maxRoll = Math.max(maxRoll, p.roll);
      maxLift = Math.max(maxLift, p.lift);
    }
    expect(maxRoll).toBeGreaterThan(GAIT.sway * 0.9);
    expect(minRoll).toBeLessThan(-GAIT.sway * 0.9);
    expect(maxLift).toBeGreaterThan(GAIT.hop * 0.9);
  });

  it('steps in time with the ground it covers', () => {
    const fast = new Gait();
    const slow = new Gait();
    run(fast, 1, WALK.speed);
    run(slow, 1, WALK.speed / 2);
    // One step (half a cycle) per stride of ground.
    expect(fast.phase / Math.PI).toBeCloseTo(WALK.speed / GAIT.stride, 6);
    expect(slow.phase / fast.phase).toBeCloseTo(0.5, 6);
  });

  it('settles back to standing when he stops', () => {
    const g = new Gait();
    run(g, 1, WALK.speed);
    run(g, 1.5, 0);
    const p = g.pose();
    expect(Math.abs(p.roll)).toBeLessThan(1e-3);
    expect(p.lift).toBeLessThan(1e-4);
    expect(p.lean).toBeLessThan(1e-3);
  });
});
