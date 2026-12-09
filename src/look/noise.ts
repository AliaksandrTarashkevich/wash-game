import { mulberry32 } from '../rand';

/** Seeded 3D gradient noise on the CPU, about -1..1, for shaping geometry (bark, soil, clouds). */
export class Noise3 {
  private readonly perm = new Uint8Array(512);
  private static readonly G = [
    [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1],
    [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
  ];

  constructor(seed: number) {
    const rnd = mulberry32(seed);
    const p = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }

  noise(x: number, y: number, z: number): number {
    const X = Math.floor(x);
    const Y = Math.floor(y);
    const Z = Math.floor(z);
    const fx = x - X;
    const fy = y - Y;
    const fz = z - Z;
    const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
    const u = fade(fx);
    const v = fade(fy);
    const w = fade(fz);
    const P = this.perm;
    const g = (i: number, j: number, k: number, dx: number, dy: number, dz: number) => {
      const h = Noise3.G[P[P[P[(X + i) & 255] + ((Y + j) & 255)] + ((Z + k) & 255)] % 12];
      return h[0] * dx + h[1] * dy + h[2] * dz;
    };
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    return lerp(
      lerp(lerp(g(0, 0, 0, fx, fy, fz), g(1, 0, 0, fx - 1, fy, fz), u), lerp(g(0, 1, 0, fx, fy - 1, fz), g(1, 1, 0, fx - 1, fy - 1, fz), u), v),
      lerp(lerp(g(0, 0, 1, fx, fy, fz - 1), g(1, 0, 1, fx - 1, fy, fz - 1), u), lerp(g(0, 1, 1, fx, fy - 1, fz - 1), g(1, 1, 1, fx - 1, fy - 1, fz - 1), u), v),
      w,
    );
  }

  fbm(x: number, y: number, z: number, octaves = 4): number {
    let s = 0;
    let a = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      s += a * this.noise(x, y, z);
      norm += a;
      x = x * 2.03 + 17.1;
      y = y * 2.03 + 3.7;
      z = z * 2.03 + 9.3;
      a *= 0.5;
    }
    return s / norm;
  }
}

/** Smooth 0..1 step, as in GLSL. */
export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
