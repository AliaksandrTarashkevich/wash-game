import { describe, expect, it } from 'vitest';
import { qualityLadder } from './perf';
import { aoFader, FADE_S, QualityFade } from './qualityFade';

const L = qualityLadder(2, 2).levels;
const faders = () => ({ ao: { strength: 1 }, edgeBlur: { strength: 1 }, bloom: { strength: 1 } });

/** Steps the fade at 30 fps for `secs` seconds; the strengths of `key` after each frame. */
function run(fade: QualityFade, fx: ReturnType<typeof faders>, key: keyof ReturnType<typeof faders>, secs: number): number[] {
  const seen: number[] = [];
  for (let i = 0; i < Math.round(secs * 30); i++) {
    fade.update(1 / 30);
    seen.push(fx[key].strength);
  }
  return seen;
}

const biggestStep = (xs: number[], from: number) =>
  xs.reduce((m, x, i) => Math.max(m, Math.abs(x - (i === 0 ? from : xs[i - 1]))), 0);

describe('QualityFade', () => {
  it('fades an effect out over about a second instead of switching it off', () => {
    const fx = faders();
    const fade = new QualityFade(fx);
    fade.set(L[2]);
    // Nothing changes until frames are drawn.
    expect(fx.ao.strength).toBe(1);
    const seen = run(fade, fx, 'ao', 1.5);
    // No frame moves it by more than a few percent: the light eases, it never jumps.
    expect(biggestStep(seen, 1)).toBeLessThan(0.07);
    const gone = seen.indexOf(0);
    expect((gone + 1) / 30).toBeCloseTo(FADE_S, 1);
    expect(FADE_S).toBeGreaterThanOrEqual(0.6);
    expect(FADE_S).toBeLessThanOrEqual(1);
    // The other effects of the rung stay as they were.
    expect(fx.edgeBlur.strength).toBe(1);
    expect(fx.bloom.strength).toBe(1);
  });

  it('fades every effect a deep cut turns off at once, together', () => {
    const fx = faders();
    const fade = new QualityFade(fx);
    fade.set(L[4]);
    run(fade, fx, 'ao', 0.4);
    expect(fx.ao.strength).toBeGreaterThan(0.2);
    expect(fx.ao.strength).toBeLessThan(0.8);
    expect(fx.bloom.strength).toBeCloseTo(fx.ao.strength);
    expect(fx.edgeBlur.strength).toBeCloseTo(fx.ao.strength);
    run(fade, fx, 'ao', 1);
    expect([fx.ao.strength, fx.edgeBlur.strength, fx.bloom.strength]).toEqual([0, 0, 0]);
  });

  it('turns back from wherever it is when the rung changes mid-fade, without a jump', () => {
    const fx = faders();
    const fade = new QualityFade(fx);
    fade.set(L[2]);
    const out = run(fade, fx, 'ao', 0.3);
    const mid = out.at(-1)!;
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    fade.set(L[0]);
    const back = run(fade, fx, 'ao', 1.5);
    expect(biggestStep(back, mid)).toBeLessThan(0.07);
    expect(back.at(-1)).toBe(1);
  });

  it('is busy while anything fades, so the frame loop draws until the light has settled', () => {
    const fx = faders();
    const fade = new QualityFade(fx);
    expect(fade.busy).toBe(false);
    fade.set(L[3]);
    expect(fade.busy).toBe(true);
    run(fade, fx, 'edgeBlur', FADE_S + 0.1);
    expect(fade.busy).toBe(false);
    // A rung that keeps the same effects (only the resolution differs) starts no fade.
    fade.set(L[3]);
    expect(fade.busy).toBe(false);
  });

  it('switches at once when asked (benchmarks and rungs held from the console)', () => {
    const fx = faders();
    const fade = new QualityFade(fx);
    fade.set(L[4], true);
    expect([fx.ao.strength, fx.edgeBlur.strength, fx.bloom.strength]).toEqual([0, 0, 0]);
    expect(fade.busy).toBe(false);
    fade.set(L[0], true);
    expect([fx.ao.strength, fx.edgeBlur.strength, fx.bloom.strength]).toEqual([1, 1, 1]);
  });

  it('starts and ends gently: the first and last frames of a fade move least', () => {
    const fx = faders();
    const fade = new QualityFade(fx);
    fade.set(L[2]);
    const seen = run(fade, fx, 'ao', FADE_S);
    const steps = seen.map((x, i) => (i === 0 ? 1 : seen[i - 1]) - x);
    const middle = steps[Math.floor(steps.length / 2)];
    expect(steps[0]).toBeLessThan(middle / 3);
    expect(steps.at(-1)!).toBeLessThan(middle / 3);
  });
});

describe('aoFader', () => {
  it('scales the ambient occlusion with the strength, and turns its pass off at zero', () => {
    const ao = { enabled: true, configuration: { intensity: 2.6 } };
    const f = aoFader(ao);
    f.strength = 0.5;
    expect(ao.configuration.intensity).toBeCloseTo(1.3);
    expect(ao.enabled).toBe(true);
    f.strength = 0;
    expect(ao.enabled).toBe(false);
    f.strength = 1;
    expect(ao.configuration.intensity).toBeCloseTo(2.6);
    expect(ao.enabled).toBe(true);
    expect(f.strength).toBe(1);
  });
});
