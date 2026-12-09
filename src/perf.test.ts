import { describe, expect, it } from 'vitest';
import { qualityLadder, QualityGovernor, type Quality } from './perf';

/**
 * A fake GPU shaped like the one measured on 2026-12-08 (Apple M4 in Claude's browser): milliseconds per frame for a
 * canvas of cssW×cssH at a quality. Each effect costs so much per million pixels; `slower` scales the whole GPU.
 */
function gpu(cssW: number, cssH: number, slower = 1): (q: Quality) => number {
  const perMp = { base: 1.6, ao: { high: 2.2, medium: 1.5, off: 0 }, edgeBlur: 0.4, bloom: 0.4 };
  return (q) => {
    const mp = (cssW * cssH * q.ratio ** 2) / 1e6;
    return 1.0 + slower * mp * (perMp.base + perMp.ao[q.ao] + (q.edgeBlur ? perMp.edgeBlur : 0) + (q.bloom ? perMp.bloom : 0));
  };
}

/**
 * Plays `secs` seconds on a display refreshing at `hz`, each frame taking `frameMs` of the current quality.
 * Returns every switch the governor made: when (seconds) and to which rung of the ladder.
 */
function play(
  g: QualityGovernor,
  frameMs: (q: Quality) => number,
  secs: number,
  hz = 60,
  /** Whether the stream is on at `t` seconds into this play. */
  spraying: (t: number) => boolean = () => false,
): { t: number; level: number }[] {
  const switches: { t: number; level: number }[] = [];
  for (let t = 0; t < secs * 1000; ) {
    const interval = Math.max(1000 / hz, frameMs(g.quality));
    t += interval;
    if (g.frame(interval, spraying(t / 1000))) switches.push({ t: t / 1000, level: g.level });
  }
  return switches;
}

const ladder = qualityLadder(2, 2);
const L = ladder.levels;
const fresh = () => new QualityGovernor(qualityLadder(2, 2));

describe('qualityLadder', () => {
  it('cuts the effects first, ambient occlusion before the edge blur and the bloom, all at full resolution', () => {
    expect(L.slice(0, 5)).toEqual([
      { ratio: 2, ao: 'high', edgeBlur: true, bloom: true },
      { ratio: 2, ao: 'medium', edgeBlur: true, bloom: true },
      { ratio: 2, ao: 'off', edgeBlur: true, bloom: true },
      { ratio: 2, ao: 'off', edgeBlur: false, bloom: true },
      { ratio: 2, ao: 'off', edgeBlur: false, bloom: false },
    ]);
  });

  it('lowers the resolution last: on a 2× screen to 1.5, and to 1 only in an emergency', () => {
    expect(L.slice(4).map((q) => q.ratio)).toEqual([2, 1.75, 1.5, 1.25, 1]);
    expect(L[ladder.floor].ratio).toBe(1.5);
    expect(L.slice(5).every((q) => q.ao === 'off' && !q.edgeBlur && !q.bloom)).toBe(true);
  });

  it('keeps a 1× screen at full resolution unless frames collapse', () => {
    const one = qualityLadder(1, 1);
    expect(one.levels[one.floor].ratio).toBe(1);
    expect(one.levels.at(-1)?.ratio).toBe(0.75);
  });
});

describe('QualityGovernor', () => {
  it('keeps everything when the GPU keeps up, like a 1024×768 window on a 2× screen', () => {
    const g = fresh();
    expect(play(g, gpu(1024, 768), 30)).toEqual([]);
    expect(g.quality).toEqual(L[0]);
  });

  it('ignores the first two seconds, while shaders compile', () => {
    expect(play(fresh(), () => 40, 2)).toEqual([]);
  });

  it('still cuts on a GPU too slow for 5 fps: only a sudden long frame counts as a pause', () => {
    const g = fresh();
    expect(play(g, gpu(1512, 900, 10), 30).length).toBeGreaterThan(0);
    expect(g.quality.ratio).toBeLessThan(1.5);
  });

  it('ignores a page throttled in the background: frames under 2 fps are not a slow GPU', () => {
    const g = fresh();
    play(g, gpu(1024, 768), 3);
    expect(play(g, () => 590, 20)).toEqual([]);
    expect(g.level).toBe(0);
  });

  it('ignores a second with a long pause, like a hidden tab', () => {
    const g = fresh();
    play(g, gpu(1024, 768), 3);
    expect(g.frame(900)).toBeNull();
    expect(play(g, () => 40, 0.2)).toEqual([]);
    expect(g.level).toBe(0);
  });

  it('on a full-screen 2× MacBook window, drops the ambient occlusion and keeps the full resolution', () => {
    const g = fresh();
    play(g, gpu(1512, 900), 60);
    expect(g.quality).toEqual({ ratio: 2, ao: 'off', edgeBlur: true, bloom: true });
  });

  it('on a slower GPU, turns every effect off before the resolution drops, and stays at 1.5 or above', () => {
    const g = fresh();
    const switches = play(g, gpu(1512, 900, 3), 60);
    expect(switches.length).toBeGreaterThan(0);
    for (const { level } of switches) {
      expect(L[level].ratio).toBeGreaterThanOrEqual(1.5);
      if (L[level].ratio < 2) expect(L[level]).toMatchObject({ ao: 'off', edgeBlur: false, bloom: false });
    }
    expect(g.quality.ratio).toBeLessThan(2);
  });

  it('goes below 1.5 only while frames stay under 30 fps, a notch at a time', () => {
    const g = fresh();
    const switches = play(g, gpu(1512, 900, 8), 60);
    expect(switches.map(({ level }) => L[level].ratio).filter((r) => r < 1.5)).toEqual([1.25]);
    expect(g.quality.ratio).toBe(1.25);
  });

  it('leaves the picture alone when a cut does not speed frames up, like a browser holding the page at 30 fps', () => {
    const g = fresh();
    const switches = play(g, () => 33.3, 30);
    expect(switches.map(({ level }) => level)).toEqual([expect.any(Number), 0]);
    expect(g.level).toBe(0);
  });

  it('climbs back when the GPU frees up: the resolution first, then the effects', () => {
    const g = fresh();
    play(g, gpu(1512, 900, 3), 30);
    expect(g.quality.ratio).toBeLessThan(2);
    const switches = play(g, gpu(788, 840), 120);
    for (const { level } of switches) {
      const q = L[level];
      if (q.ao !== 'off' || q.edgeBlur || q.bloom) expect(q.ratio).toBe(2);
    }
    expect(g.level).toBe(0);
  });

  it('once a try holds, tries the next rung at the normal pace again, however long it had been waiting', () => {
    const g = fresh();
    // A minute at the floor, where every try above it fails, teaches it to wait long between tries.
    play(g, gpu(1512, 900, 3), 60);
    // Then the GPU frees up: every rung fits, so it climbs a rung per try.
    const switches = play(g, gpu(788, 840), 150);
    expect(switches.length).toBeGreaterThanOrEqual(4);
    for (let i = 2; i < switches.length; i++) expect(switches[i].t - switches[i - 1].t).toBeLessThan(8);
    expect(g.level).toBe(0);
  });

  it('on a 60 Hz display, tries a better rung after five steady seconds, goes back if it was too much, then waits twice as long', () => {
    // Full quality takes 21 ms a frame; everything else fits in 60 fps.
    const g = fresh();
    const switches = play(g, (q) => (q.ao === 'high' ? 21 : 15), 45);
    const levels = switches.map(({ level }) => level);
    expect(levels.slice(0, 4)).toEqual([2, 1, 0, 1]);
    const [, , firstTry, back, secondTry] = switches;
    expect(firstTry.level).toBe(0);
    expect(back.t - firstTry.t).toBeLessThan(3);
    expect(secondTry.level).toBe(0);
    expect(secondTry.t - back.t).toBeGreaterThan(10);
  });
});

describe('QualityGovernor while the stream is on', () => {
  // Full quality takes 21 ms a frame on a 60 Hz display; everything else fits in 60 fps.
  const edge = (q: Quality) => (q.ao === 'high' ? 21 : 15);

  it('still cuts while the stream is on, but tries no better rung until it is off', () => {
    const g = fresh();
    const during = play(g, edge, 45, 60, () => true);
    expect(during.map(({ level }) => level)).toEqual([2]);
    // The steady seconds while spraying count: the first try comes right after the stream stops.
    const after = play(g, edge, 3);
    expect(after.map(({ level }) => level)).toEqual([1]);
  });

  it('climbs on a fast display only once the stream is off', () => {
    const g = fresh();
    play(g, gpu(1512, 900, 3), 30);
    expect(g.level).toBeGreaterThan(0);
    const from = g.level;
    expect(play(g, gpu(788, 840), 20, 120, () => true)).toEqual([]);
    expect(g.level).toBe(from);
    expect(play(g, gpu(788, 840), 5, 120).length).toBeGreaterThan(0);
    expect(g.level).toBeLessThan(from);
  });

  it('keeps a cut that did not speed frames up while the stream is on, and undoes it once the stream is off', () => {
    const g = fresh();
    const during = play(g, () => 33.3, 30, 60, () => true);
    expect(during).toHaveLength(1);
    expect(g.level).toBeGreaterThan(0);
    expect(play(g, () => 33.3, 5).map(({ level }) => level)).toEqual([0]);
    // And it stays there: frames that slow for another reason buy no cuts.
    expect(play(g, () => 33.3, 30)).toEqual([]);
  });

  it('goes back from a try that turns out too slow even while the stream is on', () => {
    const g = fresh();
    play(g, edge, 4);
    expect(g.level).toBe(2);
    // Tries climb back to full quality, which is too slow; the stream comes on right then.
    for (let t = 0; g.level !== 0 && t < 60; t += 0.5) play(g, edge, 0.5);
    expect(g.level).toBe(0);
    expect(play(g, edge, 20, 60, () => true).map(({ level }) => level)).toEqual([1]);
  });
});
