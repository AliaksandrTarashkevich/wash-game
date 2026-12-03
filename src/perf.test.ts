import { describe, expect, it } from 'vitest';
import { ResolutionGovernor } from './perf';

/** Feeds `ms` of frames at `interval` ms each; returns the last pixel ratio the governor asked for, or null. */
function run(g: ResolutionGovernor, interval: number, ms: number): number | null {
  let last: number | null = null;
  for (let t = 0; t < ms; t += interval) {
    const r = g.frame(interval);
    if (r !== null) last = r;
  }
  return last;
}

/** Feeds `n` one-second windows of frames at `interval` ms; returns every ratio the governor asked for. */
function seconds(g: ResolutionGovernor, interval: number, n: number): number[] {
  const asked: number[] = [];
  for (let w = 0; w < n; w++) {
    for (let f = 0; f < Math.ceil(1000 / interval); f++) {
      const r = g.frame(interval);
      if (r !== null) asked.push(r);
    }
  }
  return asked;
}

describe('ResolutionGovernor', () => {
  it('holds steady at 60 fps', () => {
    const g = new ResolutionGovernor(2);
    expect(run(g, 16.7, 10000)).toBeNull();
    expect(g.ratio).toBe(2);
  });

  it('takes the first step down in proportion to how slow frames are, after the warm-up', () => {
    // Frame time follows the pixel count, so the ratio scales with sqrt(14 ms / frame time).
    for (const [interval, ratio] of [
      [33, 1.3027],
      [50, 1.0583],
      [100, 0.75],
    ]) {
      const g = new ResolutionGovernor(2);
      expect(seconds(g, 16.7, 2)).toEqual([]);
      expect(seconds(g, interval, 1)[0]).toBeCloseTo(ratio, 3);
    }
  });

  it('keeps stepping down while it stays slow, never below the floor', () => {
    const g = new ResolutionGovernor(2, 1);
    run(g, 16.7, 2000);
    run(g, 40, 20000);
    expect(g.ratio).toBe(1);
  });

  it('ignores a second with a long pause, like a hidden tab', () => {
    const g = new ResolutionGovernor(2);
    run(g, 16.7, 2000);
    g.frame(900);
    expect(run(g, 16.7, 300)).toBeNull();
    expect(g.ratio).toBe(2);
  });

  it('climbs back a notch at a time on a fast display', () => {
    const g = new ResolutionGovernor(2);
    seconds(g, 16.7, 2);
    seconds(g, 33, 1);
    expect(seconds(g, 8.3, 13)).toEqual([1.5527, 1.8027, 2].map((r) => expect.closeTo(r, 3)));
  });

  it('on a 60 Hz display, tries a sharper picture after five steady seconds', () => {
    const g = new ResolutionGovernor(2);
    seconds(g, 16.7, 2);
    seconds(g, 33, 1);
    expect(seconds(g, 16.7, 5)).toEqual([]);
    expect(seconds(g, 16.7, 1)[0]).toBeCloseTo(1.5527, 3);
  });

  it('goes back after a try that was too much, and waits twice as long before the next', () => {
    const g = new ResolutionGovernor(2);
    seconds(g, 16.7, 2);
    seconds(g, 33, 1);
    seconds(g, 16.7, 6);
    expect(g.ratio).toBeCloseTo(1.5527, 3);
    seconds(g, 33, 1);
    expect(seconds(g, 33, 1)[0]).toBeCloseTo(1.3027, 3);
    expect(seconds(g, 16.7, 10)).toEqual([]);
    expect(seconds(g, 16.7, 1)[0]).toBeCloseTo(1.5527, 3);
  });
});
