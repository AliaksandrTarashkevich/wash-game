import { describe, expect, it } from 'vitest';
import { BARK, barkPitch, DogVoice } from './bark';

describe('barkPitch', () => {
  it('jumps up into the "a" and falls back on the "rf"', () => {
    const top = barkPitch(BARK.peak);
    expect(top).toBeGreaterThan(barkPitch(0));
    expect(top).toBeGreaterThan(barkPitch(1));
    expect(barkPitch(1)).toBeLessThan(barkPitch(0));
  });

  it("stays in a puppy's high voice, well above the pig's oink", () => {
    for (let u = 0; u <= 1; u += 0.05) {
      expect(barkPitch(u)).toBeGreaterThanOrEqual(400);
      expect(barkPitch(u)).toBeLessThanOrEqual(900);
    }
  });

  it('sings higher when asked, as the later, happier barks do', () => {
    expect(barkPitch(BARK.peak, 1.18)).toBeCloseTo(barkPitch(BARK.peak) * 1.18, 9);
  });
});

describe('DogVoice', () => {
  it('is silent while the sound is locked or muted', () => {
    const voice = new DogVoice(() => null);
    expect(() => {
      voice.bark(0.2, 1.1);
      voice.sneeze();
    }).not.toThrow();
  });
});
