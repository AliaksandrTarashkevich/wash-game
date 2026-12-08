import * as THREE from 'three';

/**
 * A cloth thrown over a figurine that isn't ready yet: you can tell a pig or a cottage by its shape, not more. In
 * meters, the figurine's base centered at the origin on the plank (y = 0).
 */
export const CLOTH = {
  /** The figurine's base: under the cloth it would only show as a step, so the cloth hangs straight past it. */
  base: { r: 0, h: 0 },
  /** How steeply the cloth falls from what holds it up: rise per run. */
  slope: 1.7,
  /** How far out the hem lies on the plank, and how much its edge waves. */
  hem: 0.38,
  hemWave: 0.02,
  /** The cloth's thickness over what it covers. */
  over: 0.006,
  /** Just above the plank, so the hem never flickers into it. */
  lift: 0.002,
};

/** What a cloth can hide: the two levels to come, the wall (when another level is on the table), or any lump. */
export type ClothShape = 'pig' | 'cottage' | 'wall' | 'lump';

type Top = (x: number, z: number) => number;

/** The top of a half-ellipsoid standing on its middle. */
const dome =
  (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): Top =>
  (x, z) => {
    const q = 1 - ((x - cx) / rx) ** 2 - ((z - cz) / rz) ** 2;
    return q < 0 ? 0 : cy + ry * Math.sqrt(q);
  };
/** A box's flat top. */
const block =
  (x0: number, x1: number, z0: number, z1: number, top: number): Top =>
  (x, z) =>
    x >= x0 && x <= x1 && z >= z0 && z <= z1 ? top : 0;
/** A gable roof, its ridge along x: `eave` high at z = ±half, `ridge` high at z = 0. */
const gable =
  (x0: number, x1: number, half: number, eave: number, ridge: number): Top =>
  (x, z) =>
    x >= x0 && x <= x1 && Math.abs(z) <= half ? eave + (ridge - eave) * (1 - Math.abs(z) / half) : 0;

const b = CLOTH.base.h;
const SHAPES: Record<ClothShape, Top[]> = {
  // A pig side on, facing +x: its back, its head with a snout, two ears.
  pig: [
    dome(-0.02, b + 0.12, 0, 0.19, 0.12, 0.115),
    dome(0.19, b + 0.15, 0, 0.085, 0.08, 0.08),
    dome(0.27, b + 0.13, 0, 0.035, 0.035, 0.04),
    dome(0.17, b + 0.2, 0.055, 0.03, 0.065, 0.026),
    dome(0.17, b + 0.2, -0.055, 0.03, 0.065, 0.026),
  ],
  // A little house: walls, a roof with its ridge along x, a chimney.
  cottage: [block(-0.15, 0.15, -0.11, 0.11, b + 0.17), gable(-0.17, 0.17, 0.13, b + 0.16, b + 0.29), block(0.06, 0.12, -0.09, -0.03, b + 0.33)],
  // A garden wall between two pillars.
  wall: [block(-0.24, 0.24, -0.05, 0.05, b + 0.3), block(-0.31, -0.24, -0.06, 0.06, b + 0.34), block(0.24, 0.31, -0.06, 0.06, b + 0.34)],
  lump: [dome(0, b + 0.08, 0, 0.22, 0.2, 0.2)],
};

/** How high the hidden figurine stands at (x, z): its base, and what stands on it. */
export function hiddenTop(shape: ClothShape, x: number, z: number): number {
  let top = Math.hypot(x, z) <= CLOTH.base.r ? CLOTH.base.h : 0;
  for (const f of SHAPES[shape]) top = Math.max(top, f(x, z));
  return top;
}

/** The grid the drape is worked out on: N×N samples over the square the hem fits in. */
const N = 112;
const HALF = CLOTH.hem + CLOTH.hemWave;
const CELL = (2 * HALF) / (N - 1);

/**
 * How high the cloth hangs over each sample of the grid: from everything it rests on it falls at most CLOTH.slope
 * (a cone dilation, in two chamfer passes), softened, and never lower than what it covers.
 */
function drape(shape: ClothShape): Float32Array {
  const raw = new Float32Array(N * N);
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const top = hiddenTop(shape, -HALF + j * CELL, -HALF + i * CELL);
      raw[i * N + j] = top > 0 ? top + CLOTH.over : 0;
    }
  }
  const h = Float32Array.from(raw);
  const straight = CLOTH.slope * CELL;
  const diagonal = straight * Math.SQRT2;
  const pull = (i: number, j: number, di: number, dj: number, drop: number) => {
    const ii = i + di;
    const jj = j + dj;
    if (ii < 0 || jj < 0 || ii >= N || jj >= N) return;
    h[i * N + j] = Math.max(h[i * N + j], h[ii * N + jj] - drop);
  };
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      pull(i, j, -1, -1, diagonal);
      pull(i, j, -1, 0, straight);
      pull(i, j, -1, 1, diagonal);
      pull(i, j, 0, -1, straight);
    }
  }
  for (let i = N - 1; i >= 0; i--) {
    for (let j = N - 1; j >= 0; j--) {
      pull(i, j, 1, 1, diagonal);
      pull(i, j, 1, 0, straight);
      pull(i, j, 1, -1, diagonal);
      pull(i, j, 0, 1, straight);
    }
  }
  // Soften the creases where a fall meets what it hangs from, but never below what the cloth covers.
  const tmp = new Float32Array(N * N);
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        let sum = 0;
        let n = 0;
        for (let di = -1; di <= 1; di++) {
          for (let dj = -1; dj <= 1; dj++) {
            const ii = i + di;
            const jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= N || jj >= N) continue;
            sum += h[ii * N + jj];
            n++;
          }
        }
        tmp[i * N + j] = Math.max(sum / n, raw[i * N + j]);
      }
    }
    h.set(tmp);
  }
  return h;
}

/** The drape's height at (x, z), between its samples. */
function heightAt(h: Float32Array, x: number, z: number): number {
  const fx = THREE.MathUtils.clamp((x + HALF) / CELL, 0, N - 1.0001);
  const fz = THREE.MathUtils.clamp((z + HALF) / CELL, 0, N - 1.0001);
  const j = Math.floor(fx);
  const i = Math.floor(fz);
  const u = fx - j;
  const v = fz - i;
  const at = (ii: number, jj: number) => h[ii * N + jj];
  return (at(i, j) * (1 - u) + at(i, j + 1) * u) * (1 - v) + (at(i + 1, j) * (1 - u) + at(i + 1, j + 1) * u) * v;
}

/** Rings from the middle out to the hem, and points round each. */
const RINGS = 64;
const AROUND = 160;

/**
 * The cloth over a figurine: a disc of rings out to a wavy hem, raised to the drape, with soft folds running down
 * wherever it falls steeply.
 */
export function clothGeometry(shape: ClothShape): THREE.BufferGeometry {
  const h = drape(shape);
  const pos: number[] = [0, Math.max(heightAt(h, 0, 0), CLOTH.lift), 0];
  for (let r = 1; r <= RINGS; r++) {
    const u = r / RINGS;
    for (let a = 0; a < AROUND; a++) {
      const th = (a / AROUND) * 2 * Math.PI;
      const hem = CLOTH.hem + CLOTH.hemWave * (0.5 + 0.5 * Math.sin(5 * th + 1.7 * Math.sin(2 * th)));
      const rad = u * hem;
      const x = rad * Math.cos(th);
      const z = rad * Math.sin(th);
      // Folds: how steep the fall is here, from the drape's slope, sets how deep they run.
      const e = 0.01;
      const steep = Math.hypot(heightAt(h, x + e, z) - heightAt(h, x - e, z), heightAt(h, x, z + e) - heightAt(h, x, z - e)) / (2 * e);
      const k = THREE.MathUtils.smoothstep(steep, 0.3, 1.4) + 0.5 * THREE.MathUtils.smoothstep(u, 0.75, 1) * (1 - THREE.MathUtils.smoothstep(steep, 0, 0.3));
      const wave = Math.sin(13 * th + 2.6 * Math.sin(3 * th + 1.1) + rad * 9) + 0.5 * Math.sin(29 * th - 1.7 * Math.sin(5 * th) - rad * 12);
      const fold = 0.016 * Math.min(1, k) * (0.5 + 0.5 * wave / 1.5);
      pos.push(x, Math.max(heightAt(h, x, z) + fold, CLOTH.lift), z);
    }
  }
  const ring = (r: number, a: number) => 1 + (r - 1) * AROUND + (a % AROUND);
  const index: number[] = [];
  for (let a = 0; a < AROUND; a++) index.push(0, ring(1, a + 1), ring(1, a));
  for (let r = 1; r < RINGS; r++) {
    for (let a = 0; a < AROUND; a++) {
      index.push(ring(r, a), ring(r, a + 1), ring(r + 1, a));
      index.push(ring(r, a + 1), ring(r + 1, a + 1), ring(r + 1, a));
    }
  }
  const uv: number[] = [];
  for (let i = 0; i < pos.length; i += 3) uv.push(pos[i] / (2 * HALF) + 0.5, pos[i + 2] / (2 * HALF) + 0.5);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
