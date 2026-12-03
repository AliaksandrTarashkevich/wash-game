import { DataUtils } from 'three';
import { describe, expect, it } from 'vitest';
import { averageHalfR, cleanPercent, shownPercent } from './progress';

function halfTexels(reds: number[]): Uint16Array {
  const buf = new Uint16Array(reds.length * 4);
  reds.forEach((r, i) => {
    buf[i * 4] = DataUtils.toHalfFloat(r);
    buf[i * 4 + 1] = DataUtils.toHalfFloat(0.7);
    buf[i * 4 + 3] = DataUtils.toHalfFloat(1);
  });
  return buf;
}

describe('averageHalfR', () => {
  it('averages the red channel of half-float RGBA texels', () => {
    expect(averageHalfR(halfTexels([1, 0, 0.5, 0.5]))).toBeCloseTo(0.5, 5);
  });

  it('is 0 for an empty buffer', () => {
    expect(averageHalfR(new Uint16Array(0))).toBe(0);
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
