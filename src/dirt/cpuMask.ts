import { FACE, PASS, RINSE, RUNOFF, SETTLE, WET, facing, peel, reaching, soaking, sprayInputs, spotWork, wetFilm, type SprayStamp } from './mask';
import { FOAM, STAGE_ID, foamShows, rinseStamp, type FoamStage } from './foam';
import { SPREAD } from './glsl';
import { FRAME, wallFrames } from '../level1/frames';

/*
 * CPU twin of the dirt mask's GPU passes, for tests: shaders can't run under Vitest.
 * Same math as INIT_FRAG, SPRAY_FRAG and MEASURE_FRAG in mask.ts and LAYER_GLSL / START_GLSL in glsl.ts,
 * on a strip of the wall's front face that runs its full height, with half-float storage like the RGBA16F targets.
 * The face is the plane z = 0 of its own space, x and y in face meters, facing +z: stamps must use that space.
 * Keep it in step with the shaders.
 */

/** The three kinds of dirt, in the order of the mask's R, G, B. */
export type Layer = 'mud' | 'grime' | 'moss';
const INDEX: Record<Layer, number> = { mud: 0, grime: 1, moss: 2 };
const SPREADS = [SPREAD.mud, SPREAD.grime, SPREAD.moss];

// Values stored in a Float16Array round to half floats, like the RGBA16F render targets.
const Half = (globalThis as unknown as { Float16Array: Float32ArrayConstructor }).Float16Array;
const fract = (x: number) => x - Math.floor(x);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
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
let cellX = 0;
let cellY = 0;
/** The id of the jittered-grid cell nearest to q, into cellX and cellY. GLSL: w_cell. */
function cell(qx: number, qy: number): void {
  const ix = Math.floor(qx);
  const iy = Math.floor(qy);
  const fx = qx - ix;
  const fy = qy - iy;
  let best = 8;
  cellX = ix;
  cellY = iy;
  for (let y = -1; y <= 1; y++) {
    for (let x = -1; x <= 1; x++) {
      hash2(ix + x, iy + y, h2);
      const rx = x + h2[0] - fx;
      const ry = y + h2[1] - fy;
      const d = rx * rx + ry * ry;
      if (d < best) {
        best = d;
        cellX = ix + x;
        cellY = iy + y;
      }
    }
  }
}

function flakeField(px: number, py: number): number {
  cell(px * 60, py * 60);
  return clamp01(mix(hash(cellX * 1.37 + 11, cellY * 1.37 + 11), fbm(px * 90, py * 90), 0.4));
}

/** The layers' patterns at a point in patch meters: mud, grime, moss, into out[k..k+2]. GLSL: layerPatterns. */
function layerPatterns(px: number, py: number, out: Float32Array, k: number): void {
  out[k] = clamp01((fbm(px * 7, py * 7) - 0.25) * 2);
  out[k + 1] = mix(flakeField(px, py), noise(px * 110, py * 6), 0.35);
  cell(px * 28, py * 28);
  out[k + 2] = clamp01(mix(hash(cellX * 2.31 + 5, cellY * 2.31 + 5), fbm(px * 120, py * 120), 0.5));
}

function startMud(h: number, up: number, px: number, py: number): number {
  const line = 0.15 + 0.05 * noise(px * 6, 1.7);
  const band = (1 - smoothstep(line - 0.06, line, h)) * (0.85 + 0.15 * fbm(px * 5, py * 5));
  const splash = smoothstep(0.58, 0.72, fbm(px * 26 + 3.1, py * 26 + 3.1)) * (1 - smoothstep(0.12, 0.45, h));
  return Math.max(band, splash) * (1 - smoothstep(0.3, 0.7, up));
}

function startGrime(h: number, below: number, px: number, py: number): number {
  let g = 0.86 + 0.08 * fbm(px * 9, py * 9);
  g += 0.06 * (1 - smoothstep(0.04, 0.12, h));
  g += 0.06 * smoothstep(0.55, 0.8, noise(px * 70, py * 2)) * (1 - smoothstep(0.05, 0.35, below));
  return Math.min(1, Math.max(0.82, g));
}

type Growth = { top: number; droop: number; foot: number; corners: number };

function startMoss(h: number, up: number, below: number, corner: number, px: number, py: number, grow: Growth): number {
  let m = grow.top * smoothstep(0.5, 0.9, up) * (0.55 + 0.45 * fbm(px * 6, py * 6));
  const strand = 0.105 + 0.07 * noise(px * 30, 0.3);
  m = Math.max(m, grow.droop * 0.95 * (1 - smoothstep(0.055, strand, below)));
  const foot = 1 - smoothstep(0.02, 0.06 + 0.06 * noise(px * 12, 4.2), h);
  m = Math.max(m, grow.foot * foot * smoothstep(0.35, 0.6, fbm(px * 8 + 9.3, py * 8 + 9.3)));
  const nook = 1 - smoothstep(0.02, 0.05 + 0.05 * noise(py * 14, 2.6), corner);
  const ends = Math.max(1 - smoothstep(0.1, 0.35, h), 1 - smoothstep(0.1, 0.35, below));
  m = Math.max(m, grow.corners * nook * (0.35 + 0.65 * ends) * smoothstep(0.42, 0.68, fbm(px * 5 + 1.9, py * 5 + 1.9)));
  return m;
}

/**
 * The dirt on a vertical strip of the wall's face, x0..x1 meters, full height, `texel` meters per texel.
 * `seed` is the front patch's noise offset (patchSeed of its index), so the twin draws the same patterns.
 */
export class CpuMask {
  readonly cols: number;
  readonly rows: number;
  private readonly sx: number;
  private readonly sy: number;
  private readonly x0: number;
  private readonly tx: number;
  private readonly ty: number;
  /** Mud, grime, moss per texel, interleaved; and the wetness. */
  private dirt: Float32Array;
  private wet: Float32Array;
  private nextDirt: Float32Array;
  private nextWet: Float32Array;
  private readonly lane: Float32Array;
  private readonly xs: Float64Array;
  private patterns: Float32Array | null = null;
  private wetLeft = 0;
  /** The foam of a two-stage wash (foam.ts) per texel, and the next frame's. */
  private foam: Float32Array;
  private nextFoam: Float32Array;
  /** Each texel's stage (STAGE_ID), as FoamMask.setStages gives its part's; null: every texel follows the pass's. */
  private stages: Float32Array | null = null;

  constructor(strip: { x0: number; x1: number; texel: number; seed?: { x: number; y: number } }) {
    this.x0 = strip.x0;
    this.sx = strip.seed?.x ?? 0;
    this.sy = strip.seed?.y ?? 0;
    this.cols = Math.round((strip.x1 - strip.x0) / strip.texel);
    this.rows = Math.round(FACE.H / strip.texel);
    this.tx = (strip.x1 - strip.x0) / this.cols;
    this.ty = FACE.H / this.rows;
    const n = this.cols * this.rows;
    this.dirt = new Half(n * 3);
    this.wet = new Half(n);
    this.nextDirt = new Half(n * 3);
    this.nextWet = new Half(n);
    this.foam = new Half(n);
    this.nextFoam = new Half(n);
    this.xs = new Float64Array(this.cols);
    this.lane = new Float32Array(this.cols);
    for (let i = 0; i < this.cols; i++) {
      this.xs[i] = this.x(i);
      this.lane[i] = smoothstep(0.62, 0.82, noise((this.xs[i] + this.sx) * 160, 0.5));
    }
    // INIT_FRAG on the front patch of the wall frame: up = 0, below the frame's top, corners at the face's ends.
    const wall = wallFrames()[FRAME.wall];
    const top = wall.max.y - wall.min.y;
    const width = wall.max.x - wall.min.x;
    const grow = wall.moss!;
    for (let j = 0; j < this.rows; j++) {
      const y = this.y(j);
      for (let i = 0; i < this.cols; i++) {
        const x = this.x(i);
        const px = x + this.sx;
        const py = y + this.sy;
        const k = (j * this.cols + i) * 3;
        this.dirt[k] = startMud(y, 0, px, py);
        this.dirt[k + 1] = startGrime(y, top - y, px, py);
        this.dirt[k + 2] = startMoss(y, 0, top - y, Math.min(x, width - x), px, py, grow);
      }
    }
  }

  x(i: number): number {
    return this.x0 + (i + 0.5) * this.tx;
  }

  y(j: number): number {
    return (j + 0.5) * this.ty;
  }

  /** Covers the whole strip with the same amount of each layer. */
  fill(amounts: Record<Layer, number>): void {
    for (let k = 0; k < this.dirt.length; k += 3) {
      this.dirt[k] = amounts.mud;
      this.dirt[k + 1] = amounts.grime;
      this.dirt[k + 2] = amounts.moss;
    }
  }

  /** DirtMask.update with SPRAY_FRAG run on every texel. */
  update(dt: number, stamp: SprayStamp | null): void {
    if (stamp?.wet) this.wetLeft = SETTLE;
    if (!stamp && this.wetLeft <= 0) return;
    this.wetLeft -= dt;
    const s = sprayInputs(dt, stamp);
    const cosIn = -s.dir.z;
    const face = facing(cosIn);
    const soak = soaking(cosIn);
    const drip = s.drip / this.ty;
    const d0 = Math.floor(drip);
    const df = drip - d0;
    const { cols, rows, dirt, wet, nextDirt, nextWet } = this;
    const { a, b, dir, across, spread, half, round } = s;
    // The slide and the texels' offsets in the plane square to the stream (texels sit at z = 0).
    const mx = (b.x - a.x) * across.x + (b.y - a.y) * across.y + (b.z - a.z) * across.z;
    const my = (b.x - a.x) * spread.x + (b.y - a.y) * spread.y + (b.z - a.z) * spread.z;
    const slideDepth = Math.abs((b.x - a.x) * dir.x + (b.y - a.y) * dir.y + (b.z - a.z) * dir.z) / 2;
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    const reachY = Math.abs(a.y - b.y) / 2 + (Math.max(half[0], half[1]) + WET.margin) / Math.max(Math.abs(spread.y), 0.2);
    const inside = [0];
    // A texel's layers between the spray and the running water, unrounded, as in the shader.
    const d = [0, 0, 0];
    for (let j = 0; j < rows; j++) {
      const y = this.y(j);
      const r0 = Math.min(rows - 1, j + d0) * cols;
      const r1 = Math.min(rows - 1, j + d0 + 1) * cols;
      const near = stamp !== null && Math.abs(y - midY) < reachY;
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i;
        const x = this.xs[i];
        for (let l = 0; l < 3; l++) d[l] = dirt[k * 3 + l];
        let film = 0;
        let poured = 0;
        if (near) {
          const ox = x - a.x;
          const oy = y - a.y;
          const oz = -a.z;
          const qx = ox * across.x + oy * across.y + oz * across.z;
          const qy = ox * spread.x + oy * spread.y + oz * spread.z;
          const depth = Math.abs((x - midX) * dir.x + (y - midY) * dir.y + (0 - (a.z + b.z) / 2) * dir.z) - slideDepth;
          const reach = reaching(depth);
          const pass = spotWork(qx, qy, mx, my, half, round, dt, inside);
          peel(d, 0, s.power * reach * face * (pass + PASS.hold * inside[0]));
          film = s.wetOn * reach * soak * wetFilm(qx, qy, mx, my, half, round);
          poured = RUNOFF.pour * inside[0] * reach * soak;
        }
        const above = wet[r0 + i] * (1 - df) + wet[r1 + i] * df;
        const carried = above * s.dripKeep * this.lane[i];
        const running = Math.max(carried - 1, 0) * s.rinse;
        for (let l = 0; l < 3; l++) nextDirt[k * 3 + l] = Math.max(d[l] - running * RINSE[l], 0);
        const own = wet[k] > 1 ? Math.max(wet[k] - s.drain, 1) : wet[k];
        let w = Math.max(own, carried);
        if (w <= 1) w = Math.max(w - s.dry, 0);
        w = Math.max(w, film);
        if (w >= 1) w = Math.min(w + poured, s.wetMax);
        nextWet[k] = w;
      }
    }
    [this.dirt, this.nextDirt] = [this.nextDirt, this.dirt];
    [this.wet, this.nextWet] = [this.nextWet, this.wet];
  }

  /**
   * One frame of a two-stage wash, as the engine runs it (src/soap/): soaping, only the foam pass runs and the dirt stays
   * as it is; rinsing, the dirt pass runs with soap's boost (rinseStamp), then the foam pass takes foam off.
   */
  wash(dt: number, stamp: SprayStamp | null, stage: FoamStage): void {
    if (stage === 'rinse') this.update(dt, stamp && rinseStamp(stamp));
    this.foamPass(dt, stamp, stage);
  }

  /** FoamMask.update with FOAM_FRAG run on every texel: after the dirt pass, which sets the wetness it reads. */
  private foamPass(dt: number, stamp: SprayStamp | null, stage: FoamStage): void {
    if (!stamp && !(stage === 'rinse' && this.wetLeft > 0)) return;
    const s = sprayInputs(dt, stamp);
    const face = facing(-s.dir.z);
    const { cols, rows, foam, nextFoam, wet } = this;
    const { a, b, dir, across, spread, half, round } = s;
    const mx = (b.x - a.x) * across.x + (b.y - a.y) * across.y + (b.z - a.z) * across.z;
    const my = (b.x - a.x) * spread.x + (b.y - a.y) * spread.y + (b.z - a.z) * spread.z;
    const slideDepth = Math.abs((b.x - a.x) * dir.x + (b.y - a.y) * dir.y + (b.z - a.z) * dir.z) / 2;
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    const reachY = Math.abs(a.y - b.y) / 2 + (Math.max(half[0], half[1]) + WET.margin) / Math.max(Math.abs(spread.y), 0.2);
    const inside = [0];
    for (let j = 0; j < rows; j++) {
      const y = this.y(j);
      const near = stamp !== null && Math.abs(y - midY) < reachY;
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i;
        let work = 0;
        if (near) {
          const x = this.xs[i];
          const ox = x - a.x;
          const oy = y - a.y;
          const oz = -a.z;
          const qx = ox * across.x + oy * across.y + oz * across.z;
          const qy = ox * spread.x + oy * spread.y + oz * spread.z;
          const depth = Math.abs((x - midX) * dir.x + (y - midY) * dir.y + (0 - (a.z + b.z) / 2) * dir.z) - slideDepth;
          const pass = spotWork(qx, qy, mx, my, half, round, dt, inside);
          work = s.power * reaching(depth) * face * (pass + PASS.hold * inside[0]);
        }
        const own = this.stages ? this.stages[k] : STAGE_ID[stage];
        const soaping = own > 0.5 && own < 1.5;
        nextFoam[k] =
          stage === 'soap'
            ? soaping
              ? Math.min(foam[k] + work * FOAM.lay, FOAM.max)
              : foam[k]
            : soaping
              ? foam[k]
              : Math.max(foam[k] - work * FOAM.rinse - Math.max(wet[k] - 1, 0) * FOAM.runoff * dt, 0);
      }
    }
    [this.foam, this.nextFoam] = [this.nextFoam, this.foam];
  }

  /** Each texel's stage by where it is on the face (meters), as each part soaped and rinsed in turn has its own. */
  setStages(at: (x: number, y: number) => number): this {
    const stages = new Float32Array(this.cols * this.rows);
    for (let j = 0; j < this.rows; j++) for (let i = 0; i < this.cols; i++) stages[j * this.cols + i] = at(this.xs[i], this.y(j));
    this.stages = stages;
    return this;
  }

  /** Covers the whole strip with the same foam. */
  fillFoam(amount: number): void {
    this.foam.fill(amount);
  }

  /** The foam on the texel. */
  foamAt(i: number, j: number): number {
    return this.foam[j * this.cols + i];
  }

  /** Whether the texel shows foam, by the threshold the surface shader and the measurement use (foamShows). */
  foamed(i: number, j: number): boolean {
    const k = j * this.cols + i;
    return foamShows(this.foam[k], this.pattern()[k * 3 + 2]);
  }

  /** Texels done in a stage, as MEASURE_FRAG in foam.ts counts them: soaping, foam shows; rinsing, neither foam nor dirt. */
  doneCount(stage: FoamStage): number {
    let n = 0;
    for (let j = 0; j < this.rows; j++) {
      for (let i = 0; i < this.cols; i++) {
        const done = stage === 'soap' ? this.foamed(i, j) : !this.foamed(i, j) && !this.dirty(i, j);
        if (done) n++;
      }
    }
    return n;
  }

  /** The wetness of the texel at face point (x, y). */
  wetAt(x: number, y: number): number {
    const i = Math.min(this.cols - 1, Math.max(0, Math.floor((x - this.x0) / this.tx)));
    const j = Math.min(this.rows - 1, Math.max(0, Math.floor(y / this.ty)));
    return this.wet[j * this.cols + i];
  }

  /** How much of a layer is on the texel. */
  amount(layer: Layer, i: number, j: number): number {
    return this.dirt[(j * this.cols + i) * 3 + INDEX[layer]];
  }

  /** Whether the texel shows a layer, by the threshold the surface shader and the measurement use. */
  shows(layer: Layer, i: number, j: number): boolean {
    const l = INDEX[layer];
    const k = (j * this.cols + i) * 3 + l;
    return this.dirt[k] + (this.pattern()[k] - 0.5) * SPREADS[l] >= 0.5;
  }

  /** Whether any texel within r meters of face point (x, y) shows a layer. */
  showsNear(layer: Layer, x: number, y: number, r: number): boolean {
    const i0 = Math.max(0, Math.floor((x - r - this.x0) / this.tx));
    const i1 = Math.min(this.cols - 1, Math.ceil((x + r - this.x0) / this.tx));
    const j0 = Math.max(0, Math.floor((y - r) / this.ty));
    const j1 = Math.min(this.rows - 1, Math.ceil((y + r) / this.ty));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        if (Math.hypot(this.x(i) - x, this.y(j) - y) <= r && this.shows(layer, i, j)) return true;
      }
    }
    return false;
  }

  /** Whether the texel shows any dirt. */
  dirty(i: number, j: number): boolean {
    return this.shows('mud', i, j) || this.shows('grime', i, j) || this.shows('moss', i, j);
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

  /** Each texel's patterns, computed once: they depend only on where the texel is. */
  private pattern(): Float32Array {
    if (!this.patterns) {
      this.patterns = new Float32Array(this.cols * this.rows * 3);
      for (let j = 0; j < this.rows; j++) {
        for (let i = 0; i < this.cols; i++) layerPatterns(this.x(i) + this.sx, this.y(j) + this.sy, this.patterns, (j * this.cols + i) * 3);
      }
    }
    return this.patterns;
  }
}
