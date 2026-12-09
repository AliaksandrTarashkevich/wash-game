import { describe, expect, it } from 'vitest';
import {
  CHIME,
  CHORD,
  chimeFrequency,
  crackleBuffer,
  dripTimes,
  muteWhenAway,
  patterBuffer,
  peak,
  washBuffer,
  WATER,
  WaterSound,
} from './audio';
import { mulberry32 } from './rand';

type Update = { on: boolean; distance: number };

function setup() {
  const calls: Update[] = [];
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
  muteWhenAway({ update: (s: Update) => calls.push(s) }, win, doc);
  return { calls, win, doc };
}

describe('?mute', () => {
  it('keeps the game silent: a click or a key makes no audio context at all', () => {
    const sound = new WaterSound('low', true);
    // Node has no AudioContext, so making one here would throw.
    expect(() => sound.unlock()).not.toThrow();
    expect(sound.context).toBeNull();
    expect(sound.state.context).toBe('none');
  });
});

describe('muteWhenAway', () => {
  it('silences the spray as soon as the window loses focus', () => {
    const { calls, win } = setup();
    win.dispatchEvent(new Event('blur'));
    expect(calls).toEqual([{ on: false, distance: 0 }]);
  });

  it('silences the spray when the tab is hidden, and leaves it alone when the tab comes back', () => {
    const { calls, doc } = setup();
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(calls).toEqual([{ on: false, distance: 0 }]);
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(calls).toHaveLength(1);
  });
});

describe('chimes', () => {
  it('climb a pentatonic scale from C5, an octave every five parts', () => {
    const hz = [0, 1, 2, 3, 4, 5, 12].map(chimeFrequency);
    const expected = [523.25, 587.33, 659.26, 783.99, 880.0, 1046.5, 2637.02];
    hz.forEach((f, i) => expect(f).toBeCloseTo(expected[i], 1));
  });

  it('stay under −6 dBFS even if every partial peaks together', () => {
    const sum = CHIME.partials.reduce((a, [, level]) => a + level, 0);
    expect(sum * CHIME.gain).toBeLessThan(0.5);
  });
});

const SR = 48000;

/** How much a signal changes from one sample to the next, against its size: low for low sounds, high for hiss. */
function roughness(x: Float32Array): number {
  let step = 0;
  let size = 0;
  for (let i = 1; i < x.length; i++) {
    step += Math.abs(x[i] - x[i - 1]);
    size += Math.abs(x[i]);
  }
  return step / size;
}

/** The jump where the loop comes round, against the largest step inside it. */
function seam(x: Float32Array): number {
  let most = 0;
  for (let i = 1; i < x.length; i++) most = Math.max(most, Math.abs(x[i] - x[i - 1]));
  return Math.abs(x[0] - x[x.length - 1]) / most;
}

/** A biquad run over a copy of `x`, with the RBJ cookbook's coefficients `b` and `a` (a0 included). */
function biquad(x: Float32Array, [b0, b1, b2]: number[], [a0, a1, a2]: number[]): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const y0 = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = y0;
    y[i] = y0;
  }
  return y;
}

function highpass(freq: number, q: number): [number[], number[]] {
  const w = (2 * Math.PI * freq) / SR;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  return [
    [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2],
    [1 + alpha, -2 * cos, 1 - alpha],
  ];
}

/** A high shelf: `db` louder from about `freq` up. */
function highShelf(freq: number, db: number, q: number): [number[], number[]] {
  const A = Math.pow(10, db / 40);
  const w = (2 * Math.PI * freq) / SR;
  const cos = Math.cos(w);
  const s = (Math.sqrt(A) * Math.sin(w)) / q;
  return [
    [A * (A + 1 + (A - 1) * cos + s), -2 * A * (A - 1 + (A + 1) * cos), A * (A + 1 + (A - 1) * cos - s)],
    [A + 1 - (A - 1) * cos + s, 2 * (A - 1 - (A + 1) * cos), A + 1 - (A - 1) * cos - s],
  ];
}

function rms(x: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += x[i] * x[i];
  return Math.sqrt(sum / x.length);
}

/**
 * How loud a sound is heard when it plays at `gain`, in dB: its RMS after the K-weighting loudness meters use
 * (ITU-R BS.1770): a high-pass at 38 Hz and 4 dB more from about 1.5 kHz up, where the ear is keener.
 */
function heard(x: Float32Array, gain: number): number {
  const k = biquad(biquad(x, ...highShelf(1500, 4, Math.SQRT1_2)), ...highpass(38, 0.5));
  return 20 * Math.log10(gain * rms(k));
}

/** The share of a sound's energy above `freq` (two Butterworth high-passes, 24 dB an octave). */
function shareAbove(x: Float32Array, freq: number): number {
  const hp = highpass(freq, Math.SQRT1_2);
  return (rms(biquad(biquad(x, ...hp), ...hp)) / rms(x)) ** 2;
}

describe('the water', () => {
  const wash = washBuffer(SR * 2, SR, 1);
  const crackle = crackleBuffer(SR * 2, SR, 2);
  const patter = patterBuffer(SR * 2, SR, 3);

  it('is a low wash with no hiss in it', () => {
    expect(peak(wash)).toBeCloseTo(1, 6);
    // A 1 kHz tone scores about 0.13 here, plain pink noise several times that.
    expect(roughness(wash)).toBeLessThan(0.12);
    expect(roughness(patter)).toBeLessThan(0.2);
  });

  it('crackles brighter than the wash, while dirt comes off', () => {
    expect(peak(crackle)).toBeCloseTo(1, 6);
    expect(roughness(crackle)).toBeGreaterThan(roughness(wash) * 2);
  });

  // At 0.18, up to 3.5 kHz, the crackle measured 7 dB under the wash, yet to Alex it was loud, like radio static over
  // the water (2026-12-09): the ear is keener to crackles than a loudness meter. So it is three to four times quieter.
  it('crackles well under the wash, even where dirt is thickest', () => {
    expect(heard(crackle, WATER.grit)).toBeLessThan(heard(wash, WATER.wash) - 16);
  });

  it('crackles a little duller than radio static, mostly under 3 kHz', () => {
    expect(shareAbove(crackle, 3000)).toBeLessThan(0.1);
  });

  it('loops without a seam', () => {
    for (const x of [wash, crackle, patter]) expect(seam(x)).toBeLessThanOrEqual(1);
  });

  it('stays under −6 dBFS even if the wash, its surges and the crackle all peak together', () => {
    const surge = WATER.surge.reduce((a, [, depth]) => a + depth, 0);
    const water = WATER.wash * (1 + surge) + WATER.grit + WATER.patter.gain;
    expect(water).toBeLessThan(0.5);
    // A chime over it: the water dips out of the way.
    const chime = CHIME.partials.reduce((a, [, level]) => a + level, 0) * CHIME.gain;
    expect(water * WATER.duck + chime).toBeLessThan(0.5);
    expect(WATER.drips.gain * 2).toBeLessThan(0.5);
  });

  it('is quieter than the hiss of m1, which went to 0.6', () => {
    expect(WATER.wash).toBeLessThan(0.6 / 2);
  });

  it('lets a few drops fall after a spray, quick at first, then slower', () => {
    const t = dripTimes(WATER.drips.count, WATER.drips.seconds, mulberry32(7));
    expect(t).toHaveLength(WATER.drips.count);
    for (let i = 1; i < t.length; i++) expect(t[i]).toBeGreaterThan(t[i - 1]);
    expect(t[0]).toBeGreaterThanOrEqual(0);
    expect(t[t.length - 1]).toBeLessThanOrEqual(WATER.drips.seconds);
    expect(t[t.length - 1] - t[t.length - 2]).toBeGreaterThan(t[1] - t[0]);
  });
});

describe('the final chord', () => {
  it('is C major rolled upward from C5, over a low C', () => {
    expect(CHORD.notes).toEqual([0, 4, 7, 12]);
    expect(CHORD.roll).toBeGreaterThan(0);
  });

  it('stays under −6 dBFS even if every partial of every note peaks together', () => {
    const note = CHORD.partials.reduce((a, [, level]) => a + level, 0) * CHORD.gain;
    expect(note * CHORD.notes.length + CHORD.low.gain).toBeLessThan(0.5);
  });
});
