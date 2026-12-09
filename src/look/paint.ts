import * as THREE from 'three';

// Painting soft, out-of-focus pictures on a 2D canvas for the backdrops. No canvas `filter`:
// the blur is done here, so it looks the same in every browser.

export function canvas2d(w: number, h: number): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas is not available');
  return { c, ctx };
}

export function toTexture(c: HTMLCanvasElement, wrap = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Gaussian-like blur (three box passes) of the whole canvas, with premultiplied alpha so edges don't go dark. */
export function blur(c: HTMLCanvasElement, radius: number): void {
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  blurPixels(img.data, c.width, c.height, radius);
  ctx.putImageData(img, 0, 0);
}

/** The blur of RGBA bytes, in place. */
export function blurPixels(d: Uint8ClampedArray, w: number, h: number, radius: number): void {
  const r = Math.max(1, Math.round(radius));
  const a = new Float32Array(w * h * 4);
  // A picture with no see-through pixel (most backdrops: they are painted over a full gradient) skips the alpha: times
  // and divided by an alpha of one, every color comes out as it went in.
  let opaque = true;
  for (let i = 3; i < d.length; i += 4) {
    if (d[i] !== 255) {
      opaque = false;
      break;
    }
  }
  if (opaque) {
    a.set(d);
    blurPremultiplied(a, w, h, r);
    d.set(a);
    return;
  }
  for (let i = 0; i < w * h; i++) {
    const al = d[i * 4 + 3] / 255;
    a[i * 4] = d[i * 4] * al;
    a[i * 4 + 1] = d[i * 4 + 1] * al;
    a[i * 4 + 2] = d[i * 4 + 2] * al;
    a[i * 4 + 3] = d[i * 4 + 3];
  }
  blurPremultiplied(a, w, h, r);
  for (let i = 0; i < w * h; i++) {
    const al = a[i * 4 + 3];
    const k = al > 0.5 ? 255 / al : 0;
    d[i * 4] = a[i * 4] * k;
    d[i * 4 + 1] = a[i * 4 + 1] * k;
    d[i * 4 + 2] = a[i * 4 + 2] * k;
    d[i * 4 + 3] = al;
  }
}

/**
 * Three box passes, each down the columns and then along the rows, of an RGBA picture in floats, in place. Both passes
 * walk the memory in order, and all four channels go together: the sums are the same, in the same order, as one channel
 * of one line at a time would make them, so the picture comes out the same to the bit, several times faster.
 */
export function blurPremultiplied(a: Float32Array, w: number, h: number, r: number): void {
  const b = new Float32Array(a.length);
  const acc = new Float64Array(w * 4);
  for (let pass = 0; pass < 3; pass++) {
    columnPass(a, b, w, h, r, acc);
    rowPass(b, a, w, h, r);
  }
}

/** One box pass down every column at once: a running sum per column and channel, moved a row at a time. */
function columnPass(src: Float32Array, dst: Float32Array, w: number, h: number, r: number, acc: Float64Array): void {
  const inv = 1 / (2 * r + 1);
  const n = w * 4;
  acc.fill(0);
  for (let k = -r; k <= r; k++) {
    const row = Math.min(h - 1, Math.max(0, k)) * n;
    for (let j = 0; j < n; j++) acc[j] += src[row + j];
  }
  for (let i = 0; i < h; i++) {
    const at = i * n;
    const add = Math.min(h - 1, i + r + 1) * n;
    const sub = Math.max(0, i - r) * n;
    for (let j = 0; j < n; j++) {
      dst[at + j] = acc[j] * inv;
      acc[j] += src[add + j] - src[sub + j];
    }
  }
}

/** One box pass along every row, the four channels of a pixel together. */
function rowPass(src: Float32Array, dst: Float32Array, w: number, h: number, r: number): void {
  const inv = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const base = y * w;
    let r0 = 0;
    let g0 = 0;
    let b0 = 0;
    let a0 = 0;
    for (let k = -r; k <= r; k++) {
      const p = (base + Math.min(w - 1, Math.max(0, k))) * 4;
      r0 += src[p];
      g0 += src[p + 1];
      b0 += src[p + 2];
      a0 += src[p + 3];
    }
    for (let i = 0; i < w; i++) {
      const p = (base + i) * 4;
      dst[p] = r0 * inv;
      dst[p + 1] = g0 * inv;
      dst[p + 2] = b0 * inv;
      dst[p + 3] = a0 * inv;
      const add = (base + Math.min(w - 1, i + r + 1)) * 4;
      const sub = (base + Math.max(0, i - r)) * 4;
      r0 += src[add] - src[sub];
      g0 += src[add + 1] - src[sub + 1];
      b0 += src[add + 2] - src[sub + 2];
      a0 += src[add + 3] - src[sub + 3];
    }
  }
}

/** A soft round blob: full color at the center, fading out at radius r. */
export function blob(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha = 1, core = 0.35): void {
  const g = ctx.createRadialGradient(x, y, r * core, x, y, r);
  g.addColorStop(0, withAlpha(color, alpha));
  g.addColorStop(1, withAlpha(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** A bokeh disc, as an out-of-focus highlight looks through a lens: flat, a slightly brighter rim, a soft edge. */
export function bokeh(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha: number): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, withAlpha(color, alpha * 0.78));
  g.addColorStop(0.72, withAlpha(color, alpha * 0.88));
  g.addColorStop(0.88, withAlpha(color, alpha));
  g.addColorStop(1, withAlpha(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** '#rrggbb' as an rgba() string with alpha a. Canvas colors are sRGB, so no color management here. */
export function withAlpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

export function mixHex(a: string, b: string, t: number): string {
  return `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
}

/** Vertical gradient over the whole canvas from a list of [position 0..1, color] stops. */
export function vgradient(ctx: CanvasRenderingContext2D, stops: Array<[number, string]>): void {
  const g = ctx.createLinearGradient(0, 0, 0, ctx.canvas.height);
  for (const [t, col] of stops) g.addColorStop(t, col);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
}
