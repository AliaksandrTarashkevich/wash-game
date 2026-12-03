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

describe('ResolutionGovernor', () => {
  it('holds steady at 60 fps', () => {
    const g = new ResolutionGovernor(2);
    expect(run(g, 16.7, 10000)).toBeNull();
    expect(g.ratio).toBe(2);
  });

  it('steps down when frames run slow, after the warm-up', () => {
    const g = new ResolutionGovernor(2);
    expect(run(g, 16.7, 2000)).toBeNull();
    expect(run(g, 33, 1100)).toBe(1.75);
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

  it('steps back up on a fast display after three quick seconds', () => {
    const g = new ResolutionGovernor(2);
    run(g, 16.7, 2000);
    run(g, 33, 1100);
    expect(g.ratio).toBe(1.75);
    expect(run(g, 8.3, 5000)).toBe(2);
  });
});
