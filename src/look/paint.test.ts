import { describe, expect, it } from 'vitest';
import { blurPixels, blurPremultiplied } from './paint';

/** The blur as it was first written: one channel of one line at a time, the columns walked a whole row apart. */
function reference(a: Float32Array, w: number, h: number, r: number): void {
  const boxPass = (src: Float32Array, dst: Float32Array, lines: number, len: number, lineStep: number, step: number) => {
    const inv = 1 / (2 * r + 1);
    for (let l = 0; l < lines; l++) {
      const base = l * lineStep;
      for (let ch = 0; ch < 4; ch++) {
        let acc = 0;
        for (let k = -r; k <= r; k++) acc += src[(base + Math.min(len - 1, Math.max(0, k)) * step) * 4 + ch];
        for (let i = 0; i < len; i++) {
          dst[(base + i * step) * 4 + ch] = acc * inv;
          const add = Math.min(len - 1, i + r + 1);
          const sub = Math.max(0, i - r);
          acc += src[(base + add * step) * 4 + ch] - src[(base + sub * step) * 4 + ch];
        }
      }
    }
  };
  const b = new Float32Array(a.length);
  for (let pass = 0; pass < 3; pass++) {
    boxPass(a, b, w, h, 1, w);
    boxPass(b, a, h, w, w, 1);
  }
}

/** A picture of random premultiplied colors, the same each run. */
function picture(w: number, h: number, seed: number): Float32Array {
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const a = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const al = rnd() < 0.2 ? 0 : rnd();
    for (let ch = 0; ch < 3; ch++) a[i * 4 + ch] = Math.round(rnd() * 255) * al;
    a[i * 4 + 3] = Math.round(al * 255);
  }
  return a;
}

describe('the soft blur of the painted backdrops', () => {
  it('comes out the same to the bit as the first version, at every size and radius it meets', () => {
    for (const [w, h, r] of [
      [7, 5, 1],
      [5, 3, 4],
      [1, 9, 2],
      [64, 33, 3],
      [128, 40, 9],
      [96, 24, 5],
    ]) {
      const fast = picture(w, h, w * 31 + h + r);
      const slow = fast.slice();
      blurPremultiplied(fast, w, h, r);
      reference(slow, w, h, r);
      let differ = 0;
      for (let i = 0; i < fast.length; i++) if (!Object.is(fast[i], slow[i])) differ++;
      expect(differ, `${w}×${h}, radius ${r}`).toBe(0);
    }
  });

  it('blurs bytes as the first version did, opaque or see-through', () => {
    // The first version's whole way: premultiply, the passes, divide by the alpha again.
    const slowBytes = (d: Uint8ClampedArray, w: number, h: number, r: number) => {
      const a = new Float32Array(w * h * 4);
      for (let i = 0; i < w * h; i++) {
        const al = d[i * 4 + 3] / 255;
        for (let ch = 0; ch < 3; ch++) a[i * 4 + ch] = d[i * 4 + ch] * al;
        a[i * 4 + 3] = d[i * 4 + 3];
      }
      reference(a, w, h, r);
      for (let i = 0; i < w * h; i++) {
        const al = a[i * 4 + 3];
        const k = al > 0.5 ? 255 / al : 0;
        for (let ch = 0; ch < 3; ch++) d[i * 4 + ch] = a[i * 4 + ch] * k;
        d[i * 4 + 3] = al;
      }
    };
    for (const opaque of [true, false]) {
      for (const [w, h, r] of [
        [64, 33, 1],
        [96, 24, 5],
        [40, 70, 9],
      ]) {
        const src = picture(w, h, w + h * 7 + r);
        const fast = new Uint8ClampedArray(src.length);
        for (let i = 0; i < src.length; i++) fast[i] = i % 4 === 3 ? (opaque ? 255 : src[i]) : src[i];
        const slow = fast.slice();
        blurPixels(fast, w, h, r);
        slowBytes(slow, w, h, r);
        let differ = 0;
        for (let i = 0; i < fast.length; i++) if (fast[i] !== slow[i]) differ++;
        expect(differ, `${opaque ? 'opaque' : 'see-through'} ${w}×${h}, radius ${r}`).toBe(0);
      }
    }
  });
});
