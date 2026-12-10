import { describe, expect, it } from 'vitest';
import { SQUEAK, squeakPitch } from './sounds';

describe('the squeak of clean china', () => {
  it('rises to its top and falls back a little', () => {
    const [a, top, end] = SQUEAK.pitch;
    expect(squeakPitch(0)).toBeCloseTo(a);
    expect(squeakPitch(SQUEAK.peak)).toBeCloseTo(top);
    expect(squeakPitch(1)).toBeCloseTo(end);
    expect(squeakPitch(0.2)).toBeGreaterThan(a);
    expect(squeakPitch(0.7)).toBeLessThan(top);
  });

  it('raises the whole chirp by its scale', () => {
    expect(squeakPitch(0.5, 1.12)).toBeCloseTo(squeakPitch(0.5) * 1.12);
  });
});
