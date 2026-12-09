import { describe, expect, it } from 'vitest';
import { OINK, oinkPitch } from './oink';

describe('oinkPitch', () => {
  it('goes up into the "oi" and down through the "nk"', () => {
    const top = oinkPitch(OINK.peak);
    expect(top).toBeGreaterThan(oinkPitch(0));
    expect(top).toBeGreaterThan(oinkPitch(1));
    expect(oinkPitch(1)).toBeLessThan(oinkPitch(0));
  });

  it("stays in a pig's low voice", () => {
    for (let u = 0; u <= 1; u += 0.05) {
      expect(oinkPitch(u)).toBeGreaterThanOrEqual(100);
      expect(oinkPitch(u)).toBeLessThanOrEqual(320);
    }
  });

  it('sings a little higher when asked, as the second, happier oink does', () => {
    expect(oinkPitch(OINK.peak, 1.12)).toBeCloseTo(oinkPitch(OINK.peak) * 1.12, 9);
  });
});
