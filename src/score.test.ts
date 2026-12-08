import { describe, expect, it } from 'vitest';
import { POINTS, Score, levelBase } from './score';

const DT = 1 / 60;
/** Feeds `seconds` of readings, removing `cm2` of dirt in each. */
function run(s: Score, seconds: number, cm2: number): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) s.add(cm2, DT);
}

describe('Score', () => {
  it('steady cleaning reaches ×2 after 5 s and ×5 after 20 s', () => {
    const s = new Score();
    expect(s.combo).toBe(1);
    run(s, 4.9, 1);
    expect(s.combo).toBe(1);
    run(s, 0.1, 1);
    expect(s.combo).toBe(2);
    run(s, 15, 1);
    expect(s.combo).toBe(5);
    run(s, 30, 1);
    expect(s.combo).toBe(5);
    expect(s.comboFill).toBe(1);
  });

  it('keeps the frames going while the combo drifts down, and lets them stop once it is back at ×1', () => {
    const s = new Score();
    expect(s.draining).toBe(false);
    run(s, 20, 1);
    expect(s.draining).toBe(true);
    run(s, 1.5 + 4 * POINTS.decayEvery - 0.1, 0);
    expect(s.draining).toBe(true);
    run(s, 0.2, 0);
    expect(s.combo).toBe(1);
    expect(s.draining).toBe(false);
  });

  it('with nothing removed for 1.5 s the combo starts drifting down one step per 3 s', () => {
    const s = new Score();
    run(s, 20, 1);
    run(s, 1.4, 0);
    expect(s.combo).toBe(5);
    run(s, 0.2, 0);
    expect(s.combo).toBe(4);
    run(s, 2.8, 0);
    expect(s.combo).toBe(4);
    run(s, 0.3, 0);
    expect(s.combo).toBe(3);
    run(s, 60, 0);
    expect(s.combo).toBe(1);
    // Cleaning again starts it climbing from where it is.
    run(s, 5, 1);
    expect(s.combo).toBe(2);
  });

  it('pays for dirt removed, times the combo', () => {
    const s = new Score();
    s.add(10, DT);
    expect(s.points).toBe(10 * POINTS.perCm2);
    run(s, 20, 1);
    const before = s.points;
    s.add(10, DT);
    expect(s.points - before).toBe(10 * POINTS.perCm2 * 5);
  });

  it('no points for zero removal; the score never decreases', () => {
    const s = new Score();
    run(s, 3, 2);
    let last = s.points;
    for (const cm2 of [0, -4, 0, 1e-9, -100, 0]) {
      s.add(cm2, DT);
      expect(s.points).toBeGreaterThanOrEqual(last);
      last = s.points;
    }
    const t = new Score();
    run(t, 10, 0);
    expect(t.points).toBe(0);
    run(t, 10, -1);
    expect(t.points).toBe(0);
  });

  it('a part bonus is added once per part', () => {
    const s = new Score();
    s.partDone();
    expect(s.points).toBe(POINTS.partBonus);
    s.partDone();
    expect(s.points).toBe(2 * POINTS.partBonus);
  });

  it('gives a star for finishing, two and three for smooth washing', () => {
    const base = 1000;
    const s = new Score();
    expect(s.stars(base)).toBe(1);
    s.add(2.2 * base / POINTS.perCm2, DT);
    expect(s.stars(base)).toBe(2);
    s.add(1.2 * base / POINTS.perCm2, DT);
    expect(s.stars(base)).toBe(3);
  });

  it('picks up a saved score and combo', () => {
    const s = new Score();
    run(s, 12, 1);
    s.partDone();
    const t = new Score();
    t.restore(s.state);
    expect(t.points).toBe(s.points);
    expect(t.combo).toBe(s.combo);
    expect(t.comboFill).toBeCloseTo(s.comboFill, 9);
  });

  it("measures stars against all of the level's dirt at ×1 and every part's bonus", () => {
    expect(levelBase(1000, 13)).toBe(1000 * POINTS.perCm2 + 13 * POINTS.partBonus);
  });

  it('fills the ring toward the next step', () => {
    const s = new Score();
    run(s, 2.5, 1);
    expect(s.comboFill).toBeCloseTo(0.5, 2);
  });
});
