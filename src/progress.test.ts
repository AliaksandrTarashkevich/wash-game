import { describe, expect, it } from 'vitest';
import { CleanMeter, cleanPercent, dirtShare, shownPercent } from './progress';

describe('dirtShare', () => {
  it('weighs each block by the texels that count in it', () => {
    // Two blocks: 10 of 40 counted texels dirty, and 30 of 60.
    const stats = new Float32Array([10, 40, 9, 0, 30, 60, 50, 0]);
    expect(dirtShare(stats)).toBeCloseTo(40 / 100, 6);
  });

  it('ignores blocks where nothing counts', () => {
    expect(dirtShare(new Float32Array([0, 0, 0, 0, 5, 10, 0, 0]))).toBeCloseTo(0.5, 6);
  });

  it('is NaN for a failed readback of zeros, so the meter skips it', () => {
    expect(dirtShare(new Float32Array(8))).toBeNaN();
  });
});

describe('CleanMeter', () => {
  it('waits for a real reading of the starting dirt: zero or NaN means the readback failed', () => {
    const m = new CleanMeter();
    expect(m.read(0)).toBeNull();
    expect(m.read(Number.NaN)).toBeNull();
    expect(m.read(0.8)).toBe(0);
    expect(m.read(0.2)).toBe(75);
  });

  it('skips a failed reading once it has started', () => {
    const m = new CleanMeter();
    m.read(0.8);
    expect(m.read(Number.NaN)).toBeNull();
    expect(m.read(0.4)).toBe(50);
  });
});

describe('cleanPercent', () => {
  it('is the share of the starting dirt that is gone', () => {
    expect(cleanPercent(0.25, 1)).toBe(75);
    expect(cleanPercent(0, 0.9)).toBe(100);
  });

  it('never goes below 0 or above 100', () => {
    expect(cleanPercent(1.2, 1)).toBe(0);
    expect(cleanPercent(-0.1, 1)).toBe(100);
  });

  it('counts a wall that started clean as clean', () => {
    expect(cleanPercent(0, 0)).toBe(100);
  });
});

describe('shownPercent', () => {
  it('shows whole percent, rounded down', () => {
    expect(shownPercent(42.4)).toBe(42);
    expect(shownPercent(42.9)).toBe(42);
    expect(shownPercent(0.3)).toBe(0);
  });

  it('shows 100 once less than half a percent is left', () => {
    expect(shownPercent(99.6)).toBe(100);
    expect(shownPercent(99.4)).toBe(99);
  });
});
