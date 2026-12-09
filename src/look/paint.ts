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
  const r = Math.max(1, Math.round(radius));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  const w = c.width;
  const h = c.height;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const a = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const al = d[i * 4 + 3] / 255;
    a[i * 4] = d[i * 4] * al;
    a[i * 4 + 1] = d[i * 4 + 1] * al;
    a[i * 4 + 2] = d[i * 4 + 2] * al;
    a[i * 4 + 3] = d[i * 4 + 3];
  }
  const b = new Float32Array(a.length);
  for (let pass = 0; pass < 3; pass++) {
    boxPass(a, b, w, h, r, 1, w); // rows
    boxPass(b, a, h, w, r, w, 1); // columns
  }
  for (let i = 0; i < w * h; i++) {
    const al = a[i * 4 + 3];
    const k = al > 0.5 ? 255 / al : 0;
    d[i * 4] = a[i * 4] * k;
    d[i * 4 + 1] = a[i * 4 + 1] * k;
    d[i * 4 + 2] = a[i * 4 + 2] * k;
    d[i * 4 + 3] = al;
  }
  ctx.putImageData(img, 0, 0);
}

/** One box-blur pass along lines of length `len`; `step` walks along a line, `lineStep` from line to line (in pixels). */
function boxPass(src: Float32Array, dst: Float32Array, lines: number, len: number, r: number, lineStep: number, step: number): void {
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
