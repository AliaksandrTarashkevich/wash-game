import { FACE, SETTLE, facing, soaking, sprayInputs, type SprayStamp } from './mask';
import { SPRAY } from './stamp';

/*
 * CPU twin of the dirt mask's GPU passes, for tests: shaders can't run under Vitest.
 * Same math as INIT_FRAG, SPRAY_FRAG and the MEASURE_FRAG threshold in mask.ts and glsl.ts,
 * on a strip of the wall's front face that runs its full height, with half-float storage like the RGBA16F targets.
 * The face is the plane z = 0 of its own space, x and y in face meters, facing +z: stamps must use that space.
 * Keep it in step with the shaders.
 */

// Values stored in a Float16Array round to half floats, like the RGBA16F render targets.
const Half = (globalThis as unknown as { Float16Array: Float32ArrayConstructor }).Float16Array;
const fract = (x: number) => x - Math.floor(x);
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function hash(px: number, py: number): number {
  let x = fract(px * 0.1031);
  let y = fract(py * 0.1031);
  let z = fract(px * 0.1031);
  const d = x * (y + 33.33) + y * (z + 33.33) + z * (x + 33.33);
  x += d;
  y += d;
  z += d;
  return fract((x + y) * z);
}

function hash2(px: number, py: number, out: number[]): void {
  let x = fract(px * 0.1031);
  let y = fract(py * 0.103);
  let z = fract(px * 0.0973);
  const d = x * (y + 33.33) + y * (z + 33.33) + z * (x + 33.33);
  x += d;
  y += d;
  z += d;
  out[0] = fract((x + y) * z);
  out[1] = fract((x + z) * y);
}

function noise(px: number, py: number): number {
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = px - ix;
  const fy = py - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const ab = hash(ix, iy) + (hash(ix + 1, iy) - hash(ix, iy)) * ux;
  const cd = hash(ix, iy + 1) + (hash(ix + 1, iy + 1) - hash(ix, iy + 1)) * ux;
  return ab + (cd - ab) * uy;
}

function fbm(px: number, py: number): number {
  let a = 0.5;
  let s = 0;
  for (let i = 0; i < 4; i++) {
    s += a * noise(px, py);
    px *= 2.03;
    py *= 2.03;
    a *= 0.5;
  }
  return s;
}

const h2 = [0, 0];
function flakeField(px: number, py: number): number {
  const qx = px * 60;
  const qy = py * 60;
  const ix = Math.floor(qx);
  const iy = Math.floor(qy);
  let best = 8;
  let bx = ix;
  let by = iy;
  for (let y = -1; y <= 1; y++) {
    for (let x = -1; x <= 1; x++) {
      hash2(ix + x, iy + y, h2);
      const rx = x + h2[0] - (qx - ix);
      const ry = y + h2[1] - (qy - iy);
      const d = rx * rx + ry * ry;
      if (d < best) {
        best = d;
        bx = ix + x;
        by = iy + y;
      }
    }
  }
  return Math.min(1, Math.max(0, hash(bx * 1.37 + 11, by * 1.37 + 11) * 0.6 + fbm(px * 90, py * 90) * 0.4));
}

/** Distance from a point of the face plane (z = 0) to a 3D segment. */
function segDist(px: number, py: number, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const t = Math.min(1, Math.max(0, ((px - a.x) * abx + (py - a.y) * aby + -a.z * abz) / Math.max(abx * abx + aby * aby + abz * abz, 1e-10)));
  return Math.hypot(px - a.x - abx * t, py - a.y - aby * t, -a.z - abz * t);
}

/**
 * The dirt on a vertical strip of the wall's face, x0..x1 meters, full height, `texel` meters per texel.
 * `seed` is the front patch's noise offset (patchSeed of its index), so the twin draws the same flakes and lanes.
 */
export class CpuMask {
  readonly cols: number;
  readonly rows: number;
  private readonly sx: number;
  private readonly sy: number;
  private readonly x0: number;
  private readonly tx: number;
  private readonly ty: number;
  private grime: Float32Array;
  private wet: Float32Array;
  private nextGrime: Float32Array;
  private nextWet: Float32Array;
  private readonly lane: Float32Array;
  private readonly xs: Float64Array;
  private flakes: Float32Array | null = null;
  private wetLeft = 0;

  constructor(strip: { x0: number; x1: number; texel: number; seed?: { x: number; y: number } }) {
    this.x0 = strip.x0;
    this.sx = strip.seed?.x ?? 0;
    this.sy = strip.seed?.y ?? 0;
    this.cols = Math.round((strip.x1 - strip.x0) / strip.texel);
    this.rows = Math.round(FACE.H / strip.texel);
    this.tx = (strip.x1 - strip.x0) / this.cols;
    this.ty = FACE.H / this.rows;
    const n = this.cols * this.rows;
    this.grime = new Half(n);
    this.wet = new Half(n);
    this.nextGrime = new Half(n);
    this.nextWet = new Half(n);
    this.xs = new Float64Array(this.cols);
    this.lane = new Float32Array(this.cols);
    for (let i = 0; i < this.cols; i++) {
      this.xs[i] = this.x(i);
      this.lane[i] = smoothstep(0.62, 0.82, noise((this.xs[i] + this.sx) * 160, 0.5));
    }
    // INIT_FRAG: dirty everywhere, heavier along the foot.
    for (let j = 0; j < this.rows; j++) {
      const y = this.y(j);
      for (let i = 0; i < this.cols; i++) {
        let g = 0.86 + 0.08 * fbm((this.x(i) + this.sx) * 9, (y + this.sy) * 9);
        g += 0.06 * (1 - smoothstep(0.04, 0.12, y));
        this.grime[j * this.cols + i] = Math.min(1, Math.max(0.82, g));
      }
    }
  }

  x(i: number): number {
    return this.x0 + (i + 0.5) * this.tx;
  }

  y(j: number): number {
    return (j + 0.5) * this.ty;
  }

  /** DirtMask.update with SPRAY_FRAG run on every texel. */
  update(dt: number, stamp: SprayStamp | null): void {
    if (stamp?.wet) this.wetLeft = SETTLE;
    if (!stamp && this.wetLeft <= 0) return;
    this.wetLeft -= dt;
    const s = sprayInputs(dt, stamp);
    const radius = SPRAY.radius;
    const wetRadius = 0.075;
    const cosIn = -s.dir.z;
    const face = facing(cosIn);
    const soak = soaking(cosIn);
    const drip = s.drip / this.ty;
    const d0 = Math.floor(drip);
    const df = drip - d0;
    const { cols, rows, grime, wet } = this;
    for (let j = 0; j < rows; j++) {
      const y = this.y(j);
      const r0 = Math.min(rows - 1, j + d0) * cols;
      const r1 = Math.min(rows - 1, j + d0 + 1) * cols;
      const near = stamp !== null && Math.abs(y - (s.a.y + s.b.y) / 2) < Math.abs(s.a.y - s.b.y) / 2 + wetRadius;
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i;
        let g = grime[k];
        const d = near ? segDist(this.xs[i], y, s.a, s.b) : 1e9;
        g = Math.max(g - s.dose * (1 - smoothstep(0.2, 1, d / radius)) * face, 0);
        const above = wet[r0 + i] * (1 - df) + wet[r1 + i] * df;
        const carried = above * s.dripKeep * this.lane[i];
        g = Math.max(g - Math.max(carried - 1, 0) * s.rinse, 0);
        const own = wet[k] > 1 ? Math.max(wet[k] - s.drain, 1) : wet[k];
        let w = Math.max(own, carried);
        if (w <= 1) w = Math.max(w - s.dry, 0);
        const film = s.wetOn * (1 - smoothstep(0.5, 1, d / wetRadius)) * soak;
        w = Math.max(w, film);
        if (w >= 1) w = Math.min(w + film * s.water, s.wetMax);
        this.nextGrime[k] = g;
        this.nextWet[k] = w;
      }
    }
    [this.grime, this.nextGrime] = [this.nextGrime, this.grime];
    [this.wet, this.nextWet] = [this.nextWet, this.wet];
  }

  /** Whether the texel shows dirt, by the same flake threshold the wall shader and the measurement use. */
  dirty(i: number, j: number): boolean {
    if (!this.flakes) {
      this.flakes = new Float32Array(this.cols * this.rows);
      for (let jj = 0; jj < this.rows; jj++) {
        for (let ii = 0; ii < this.cols; ii++) this.flakes[jj * this.cols + ii] = flakeField(this.x(ii) + this.sx, this.y(jj) + this.sy);
      }
    }
    const k = j * this.cols + i;
    return this.grime[k] + (this.flakes[k] - 0.5) * 0.55 >= 0.5;
  }

  /** Texels that look clean. */
  cleanCount(): number {
    let n = 0;
    for (let j = 0; j < this.rows; j++) for (let i = 0; i < this.cols; i++) if (!this.dirty(i, j)) n++;
    return n;
  }

  /** The wettest texel. */
  maxWet(): number {
    return this.wet.reduce((m, w) => Math.max(m, w), 0);
  }
}
