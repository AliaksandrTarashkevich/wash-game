import { describe, expect, it } from 'vitest';
import { FINALE, Finale, WashHistory, timelapseAt } from './finale';

describe('the timelapse', () => {
  it('starts dirty and unturned, ends clean after one full turn', () => {
    expect(timelapseAt(0)).toEqual({ cleanBefore: 0, spin: 0 });
    const end = timelapseAt(1);
    expect(end.cleanBefore).toBe(1);
    expect(end.spin).toBeCloseTo(2 * Math.PI, 9);
  });

  it('eases in and out, and only ever moves forward', () => {
    expect(timelapseAt(0.5).cleanBefore).toBeCloseTo(0.5, 9);
    expect(timelapseAt(0.05).cleanBefore).toBeLessThan(0.05);
    expect(timelapseAt(0.95).cleanBefore).toBeGreaterThan(0.95);
    let last = -1;
    for (let t = 0; t <= 1; t += 0.01) {
      const c = timelapseAt(t).cleanBefore;
      expect(c).toBeGreaterThanOrEqual(last);
      last = c;
    }
    expect(timelapseAt(-1).cleanBefore).toBe(0);
    expect(timelapseAt(2).cleanBefore).toBe(1);
  });
});

describe('the wash history', () => {
  it('finds the wash time by which a share of the cleaning was done', () => {
    const h = new WashHistory();
    h.record(0, 0);
    h.record(10, 50);
    h.record(40, 90);
    h.record(100, 100);
    expect(h.timeAt(0)).toBe(0);
    expect(h.timeAt(0.25)).toBeCloseTo(5, 9);
    expect(h.timeAt(0.5)).toBeCloseTo(10, 9);
    expect(h.timeAt(0.95)).toBeCloseTo(70, 9);
    expect(h.timeAt(1)).toBe(100);
  });

  it('keeps only readings that moved forward', () => {
    const h = new WashHistory();
    h.record(0, 0);
    h.record(5, 20);
    h.record(8, 20);
    h.record(9, 18);
    h.record(12, 60);
    expect(h.timeAt(0.2)).toBe(5);
    expect(h.timeAt(0.4)).toBeCloseTo(8.5, 9);
  });

  it('comes back the same from a save', () => {
    const h = new WashHistory();
    h.record(0, 0);
    h.record(10, 50);
    h.record(40, 90);
    const back = WashHistory.from(h.samples);
    expect(back.samples).toEqual(h.samples);
    expect(back.timeAt(0.7)).toBeCloseTo(h.timeAt(0.7), 9);
  });

  it('with no readings, the replay is all at once', () => {
    expect(new WashHistory().timeAt(0.5)).toBe(0);
  });
});

describe('the finale', () => {
  it('gleams, rewinds the dirt back on, replays the wash, then shows before and after with the card', () => {
    const f = new Finale();
    expect(f.active).toBe(false);
    expect(f.start()).toBe(true);
    expect(f.phase).toBe('gleam');
    expect(f.replay).toBeNull();
    f.update(FINALE.gleam);
    expect(f.phase).toBe('rewind');
    expect(f.replay).toBe(1);
    f.update(FINALE.rewind / 2);
    expect(f.replay).toBeCloseTo(0.5, 9);
    expect(f.spin).toBe(0);
    f.update(FINALE.rewind / 2);
    expect(f.phase).toBe('timelapse');
    expect(f.timelapse).toBe(0);
    expect(f.replay).toBe(0);
    f.update(FINALE.timelapse / 2);
    expect(f.timelapse).toBeCloseTo(0.5, 9);
    expect(f.replay).toBeCloseTo(0.5, 9);
    expect(f.spin).toBeCloseTo(Math.PI, 9);
    f.update(FINALE.timelapse / 2);
    expect(f.phase).toBe('compare');
    expect(f.timelapse).toBe(1);
    expect(f.replay).toBeNull();
    expect(f.spin).toBe(0);
    expect(f.showCard).toBe(false);
    f.update(FINALE.cardAfter);
    expect(f.showCard).toBe(true);
  });

  it('holds the gleam while the level still reacts, then rewinds the whole way', () => {
    const f = new Finale();
    f.start();
    // The pig still shakes the water off at 2.6 s: the dirt mustn't come back onto it yet.
    for (let i = 0; i < 26; i++) f.update(0.1, true);
    expect(f.phase).toBe('gleam');
    expect(f.replay).toBeNull();
    // Once it stops, the rewind runs from its start, not from the time spent waiting.
    f.update(0.1, false);
    expect(f.phase).toBe('rewind');
    expect(f.replay).toBeGreaterThan(0.9);
  });

  it('starts once, even when the last two parts finish together', () => {
    const f = new Finale();
    // Both parts' events arrive in one reading, and every later reading still finds the level done.
    expect(f.start()).toBe(true);
    expect(f.start()).toBe(false);
    f.update(FINALE.gleam + FINALE.rewind + 1);
    expect(f.start()).toBe(false);
    expect(f.phase).toBe('timelapse');
    expect(f.timelapse).toBeCloseTo(1 / FINALE.timelapse, 9);
  });

  it('can run again after a reset', () => {
    const f = new Finale();
    f.start();
    f.update(20);
    f.reset();
    expect(f.active).toBe(false);
    expect(f.start()).toBe(true);
    expect(f.phase).toBe('gleam');
  });
});
