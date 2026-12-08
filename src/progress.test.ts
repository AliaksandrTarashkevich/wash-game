import { describe, expect, it } from 'vitest';
import { dirtShare, shownPercent } from './progress';

describe('dirtShare', () => {
  it('weighs each block by the texels that count in it', () => {
    // Two blocks: 10 of 40 counted texels dirty, and 30 of 60.
    const stats = new Float32Array([10, 40, 9, 0, 30, 60, 50, 0]);
    expect(dirtShare(stats)).toBeCloseTo(40 / 100, 6);
  });

  it('ignores blocks where nothing counts', () => {
    expect(dirtShare(new Float32Array([0, 0, 0, 0, 5, 10, 0, 0]))).toBeCloseTo(0.5, 6);
  });

  it('is NaN for a failed readback of zeros', () => {
    expect(dirtShare(new Float32Array(8))).toBeNaN();
  });
});

describe('shownPercent', () => {
  it('shows whole percent, rounded down', () => {
    expect(shownPercent(42.4)).toBe(42);
    expect(shownPercent(42.9)).toBe(42);
    expect(shownPercent(0.3)).toBe(0);
  });

  it('shows 100 only for 100', () => {
    expect(shownPercent(99.9)).toBe(99);
    expect(shownPercent(100)).toBe(100);
  });
});
