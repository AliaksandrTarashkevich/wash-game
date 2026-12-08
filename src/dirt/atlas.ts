import * as THREE from 'three';

/**
 * The dirt atlas: one mask texture holding every washable surface of the level.
 *
 * Each washable object is a *frame*: a box in its root object's local space (the wall group, the bench, the lamp).
 * A frame projects onto up to five of its box's faces (never the bottom); each projection is a *patch*, a rectangle
 * of the atlas. A surface point picks its patch by its normal and finds its texel by projecting onto that face, so
 * the shader and the spray pass only need these tables. Patches are aligned to 16-texel blocks, so every block of
 * the atlas belongs to one patch, and progress can be counted per block.
 */
export const ATLAS = { W: 2048, H: 1024, block: 16, gutter: 2 };

/** Axis ids: 0 +x, 1 −x, 2 +y (top), 3 −y (never used), 4 +z (front), 5 −z (back). */
export type Axis = 0 | 1 | 2 | 3 | 4 | 5;

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Outward normal and the in-patch u (left to right as seen from outside) and v (up, or away on the top patch). */
export const AXES: { n: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3 }[] = [
  { n: v3(1, 0, 0), u: v3(0, 0, -1), v: v3(0, 1, 0) },
  { n: v3(-1, 0, 0), u: v3(0, 0, 1), v: v3(0, 1, 0) },
  { n: v3(0, 1, 0), u: v3(1, 0, 0), v: v3(0, 0, -1) },
  { n: v3(0, -1, 0), u: v3(1, 0, 0), v: v3(0, 0, 1) },
  { n: v3(0, 0, 1), u: v3(1, 0, 0), v: v3(0, 1, 0) },
  { n: v3(0, 0, -1), u: v3(-1, 0, 0), v: v3(0, 1, 0) },
];

export interface Frame {
  id: number;
  name: string;
  /** Box in the root's local space. */
  min: THREE.Vector3;
  max: THREE.Vector3;
  /** Meters per texel. */
  texel: number;
  /** Coarser or finer texels for some faces (the back of the wall needs less detail than the mural). */
  texels?: Partial<Record<Axis, number>>;
  /** Which faces get a patch. */
  axes: Axis[];
  /** The top patch only serves points above this height (local y); lower up-facing points use the nearest side. */
  topMin: number;
  /**
   * Where moss starts on the frame, weights 0–1: on surfaces facing up, drooping over the top edge of its sides,
   * along its foot, and in the corners at both ends of its sides. None if absent.
   */
  moss?: MossGrowth;
}

export interface MossGrowth {
  top: number;
  droop: number;
  foot: number;
  corners: number;
}

export interface Patch {
  index: number;
  frame: number;
  axis: Axis;
  /** Rectangle in atlas texels, gutter included. */
  rect: { x: number; y: number; w: number; h: number };
  /** Patch size in meters along u and v. */
  size: THREE.Vector2;
}

/** Side patches get running water; the top patch doesn't. */
export const isSide = (axis: Axis) => axis !== 2 && axis !== 3;

/** Per-patch offset of the noise and flake fields, so no two patches share a pattern. GLSL twin: w_seed. */
export const patchSeed = (index: number) => new THREE.Vector2(index * 5.37, index * 2.91);

function axisSize(f: Frame, dir: THREE.Vector3): number {
  const s = new THREE.Vector3().subVectors(f.max, f.min);
  return Math.abs(dir.x) * s.x + Math.abs(dir.y) * s.y + Math.abs(dir.z) * s.z;
}

const roundUp = (n: number, k: number) => Math.ceil(n / k) * k;

/**
 * Packs every frame's patches into the atlas, tallest first, each at the lowest free spot (a skyline over block
 * columns); block-aligned, with a gutter of ATLAS.gutter texels inside each rectangle. Patch i is the i-th face in
 * frame order, axes in the order each frame lists them. Throws if they don't fit.
 */
export function layoutAtlas(frames: Frame[]): Patch[] {
  const items: { frame: Frame; axis: Axis; w: number; h: number; size: THREE.Vector2 }[] = [];
  for (const f of frames) {
    for (const axis of f.axes) {
      const a = AXES[axis];
      const texel = f.texels?.[axis] ?? f.texel;
      const size = new THREE.Vector2(axisSize(f, a.u), axisSize(f, a.v));
      const w = roundUp(size.x / texel + 2 * ATLAS.gutter, ATLAS.block);
      const h = roundUp(size.y / texel + 2 * ATLAS.gutter, ATLAS.block);
      items.push({ frame: f, axis, w, h, size });
    }
  }
  const cols = ATLAS.W / ATLAS.block;
  const sky = new Array<number>(cols).fill(0);
  const order = items.map((_, i) => i).sort((i, j) => items[j].h - items[i].h || items[j].w - items[i].w || i - j);
  const patches: Patch[] = new Array(items.length);
  for (const i of order) {
    const it = items[i];
    const wb = it.w / ATLAS.block;
    const hb = it.h / ATLAS.block;
    let bestX = -1;
    let bestY = Infinity;
    for (let x = 0; x + wb <= cols; x++) {
      let y = 0;
      for (let k = x; k < x + wb; k++) y = Math.max(y, sky[k]);
      if (y < bestY) {
        bestY = y;
        bestX = x;
      }
    }
    if (bestX < 0 || (bestY + hb) * ATLAS.block > ATLAS.H) throw new Error(`dirt atlas is full at ${it.frame.name} axis ${it.axis}`);
    for (let k = bestX; k < bestX + wb; k++) sky[k] = bestY + hb;
    patches[i] = {
      index: i,
      frame: it.frame.id,
      axis: it.axis,
      rect: { x: bestX * ATLAS.block, y: bestY * ATLAS.block, w: it.w, h: it.h },
      size: it.size,
    };
  }
  return patches;
}

/** The patch a surface point uses: by its normal; never the bottom; the top only above topMin; else the nearest side. */
export function patchAxis(f: Frame, local: THREE.Vector3, normal: THREE.Vector3): Axis {
  const a = new THREE.Vector3(Math.abs(normal.x), Math.abs(normal.y), Math.abs(normal.z));
  let axis: Axis =
    a.x > a.y && a.x > a.z ? (normal.x > 0 ? 0 : 1) : a.y > a.z ? (normal.y > 0 ? 2 : 3) : normal.z > 0 ? 4 : 5;
  if (axis === 3 || (axis === 2 && local.y < f.topMin) || !f.axes.includes(axis)) axis = nearestSide(f, local);
  return axis;
}

function nearestSide(f: Frame, p: THREE.Vector3): Axis {
  const d: [Axis, number][] = [
    [0, f.max.x - p.x],
    [1, p.x - f.min.x],
    [4, f.max.z - p.z],
    [5, p.z - f.min.z],
  ];
  let best: Axis = 4;
  let bestD = Infinity;
  for (const [axis, dist] of d) {
    if (f.axes.includes(axis) && dist < bestD) {
      bestD = dist;
      best = axis;
    }
  }
  return best;
}

/** Normalized (0–1) position of a local point inside its patch, u left to right, v up. */
export function patchCoords(f: Frame, p: Patch, local: THREE.Vector3): THREE.Vector2 {
  const a = AXES[p.axis];
  const q = new THREE.Vector3().subVectors(local, f.min);
  const s = new THREE.Vector3().subVectors(f.max, f.min);
  const off = (dir: THREE.Vector3) => (dir.x < 0 ? s.x : 0) + (dir.y < 0 ? s.y : 0) + (dir.z < 0 ? s.z : 0);
  return new THREE.Vector2((q.dot(a.u) + off(a.u)) / p.size.x, (q.dot(a.v) + off(a.v)) / p.size.y);
}

/** Atlas uv (0–1, v up as in the texture) of a normalized patch position; the content sits inside the gutter. */
export function patchUv(p: Patch, c: THREE.Vector2): THREE.Vector2 {
  const g = ATLAS.gutter;
  const cx = Math.min(1, Math.max(0, c.x));
  const cy = Math.min(1, Math.max(0, c.y));
  return new THREE.Vector2(
    (p.rect.x + g + cx * (p.rect.w - 2 * g)) / ATLAS.W,
    (p.rect.y + g + cy * (p.rect.h - 2 * g)) / ATLAS.H,
  );
}

/** The atlas uv of a surface point of a frame (for the moss tufts and the tests). */
export function atlasUv(frames: Frame[], patches: Patch[], frame: number, local: THREE.Vector3, normal: THREE.Vector3): THREE.Vector2 {
  const f = frames[frame];
  const axis = patchAxis(f, local, normal);
  const p = patches.find((q) => q.frame === frame && q.axis === axis);
  if (!p) throw new Error(`no patch for ${f.name} axis ${axis}`);
  return patchUv(p, patchCoords(f, p, local));
}

/** The patch of each atlas block (−1 where none), row-major from the atlas's bottom row. */
export function blockPatches(patches: Patch[]): Int16Array {
  const bw = ATLAS.W / ATLAS.block;
  const out = new Int16Array(bw * (ATLAS.H / ATLAS.block)).fill(-1);
  for (const p of patches) {
    for (let by = p.rect.y / ATLAS.block; by < (p.rect.y + p.rect.h) / ATLAS.block; by++) {
      for (let bx = p.rect.x / ATLAS.block; bx < (p.rect.x + p.rect.w) / ATLAS.block; bx++) out[by * bw + bx] = p.index;
    }
  }
  return out;
}

/**
 * Uniform tables for the shaders. Per patch: u and v as (axis / size, offset / size), so that
 * dot(local − frameMin, U.xyz) + U.w is the normalized coordinate; the content rectangle in atlas uv; the size in meters,
 * the meters per texel along v and whether water runs down it; its frame. Per frame: min (w: topMin), max, the patch
 * index per axis (−1 = none), and where moss starts (top, droop, foot, corners).
 */
export function atlasUniforms(frames: Frame[], patches: Patch[]) {
  const PU: THREE.Vector4[] = [];
  const PV: THREE.Vector4[] = [];
  const PR: THREE.Vector4[] = [];
  const PS: THREE.Vector4[] = [];
  for (const p of patches) {
    const f = frames[p.frame];
    const a = AXES[p.axis];
    const s = new THREE.Vector3().subVectors(f.max, f.min);
    const off = (dir: THREE.Vector3) => (dir.x < 0 ? s.x : 0) + (dir.y < 0 ? s.y : 0) + (dir.z < 0 ? s.z : 0);
    PU.push(new THREE.Vector4(a.u.x / p.size.x, a.u.y / p.size.x, a.u.z / p.size.x, off(a.u) / p.size.x));
    PV.push(new THREE.Vector4(a.v.x / p.size.y, a.v.y / p.size.y, a.v.z / p.size.y, off(a.v) / p.size.y));
    const g = ATLAS.gutter;
    PR.push(
      new THREE.Vector4(
        (p.rect.x + g) / ATLAS.W,
        (p.rect.y + g) / ATLAS.H,
        (p.rect.x + p.rect.w - g) / ATLAS.W,
        (p.rect.y + p.rect.h - g) / ATLAS.H,
      ),
    );
    PS.push(new THREE.Vector4(p.size.x, p.size.y, p.size.y / (p.rect.h - 2 * g), isSide(p.axis) ? 1 : 0));
  }
  // The frame of each patch.
  const PF = patches.map((p) => p.frame);
  const FMin = frames.map((f) => new THREE.Vector4(f.min.x, f.min.y, f.min.z, f.topMin));
  const FMoss = frames.map((f) => (f.moss ? new THREE.Vector4(f.moss.top, f.moss.droop, f.moss.foot, f.moss.corners) : new THREE.Vector4()));
  const FMax = frames.map((f) => new THREE.Vector4(f.max.x, f.max.y, f.max.z, 0));
  // The patch of each frame face, six per frame packed into two vec4s (−1: no patch).
  const FPatch: THREE.Vector4[] = [];
  for (const f of frames) {
    const ids = [0, 1, 2, 3, 4, 5, -1, -1].map((axis) => patches.find((q) => q.frame === f.id && q.axis === axis)?.index ?? -1);
    FPatch.push(new THREE.Vector4(ids[0], ids[1], ids[2], ids[3]), new THREE.Vector4(ids[4], ids[5], -1, -1));
  }
  return {
    uPU: { value: PU },
    uPV: { value: PV },
    uPR: { value: PR },
    uPS: { value: PS },
    uPF: { value: PF },
    uFMin: { value: FMin },
    uFMoss: { value: FMoss },
    uFMax: { value: FMax },
    uFPatch: { value: FPatch },
  };
}

export type AtlasUniforms = ReturnType<typeof atlasUniforms>;

/** GLSL twin of patchAxis / patchCoords / patchUv / patchSeed. Needs the uniforms of atlasUniforms (with these counts). */
export function atlasGlsl(frameCount: number, patchCount: number): string {
  return /* glsl */ `
#define W_ATLAS vec2(${ATLAS.W}.0, ${ATLAS.H}.0)
uniform vec4 uPU[${patchCount}];
uniform vec4 uPV[${patchCount}];
uniform vec4 uPR[${patchCount}];
uniform vec4 uPS[${patchCount}];
uniform float uPF[${patchCount}];
uniform vec4 uFMin[${frameCount}];
uniform vec4 uFMoss[${frameCount}];
uniform vec4 uFMax[${frameCount}];
uniform vec4 uFPatch[${frameCount * 2}];
float w_facePatch(int f, int axis) {
  return uFPatch[f * 2 + axis / 4][axis % 4];
}
int w_nearestSide(int f, vec3 p) {
  float d[4];
  d[0] = uFMax[f].x - p.x;
  d[1] = p.x - uFMin[f].x;
  d[2] = uFMax[f].z - p.z;
  d[3] = p.z - uFMin[f].z;
  int ids[4];
  ids[0] = 0; ids[1] = 1; ids[2] = 4; ids[3] = 5;
  float best = 1e9;
  int axis = 4;
  for (int i = 0; i < 4; i++) {
    if (w_facePatch(f, ids[i]) >= 0.0 && d[i] < best) { best = d[i]; axis = ids[i]; }
  }
  return axis;
}
// Which patch a surface point of frame f uses (local point, local normal). Mirrors patchAxis in atlas.ts.
int w_patchFor(int f, vec3 p, vec3 n) {
  vec3 a = abs(n);
  int axis = a.x > a.y && a.x > a.z ? (n.x > 0.0 ? 0 : 1) : (a.y > a.z ? (n.y > 0.0 ? 2 : 3) : (n.z > 0.0 ? 4 : 5));
  if (axis == 3 || (axis == 2 && p.y < uFMin[f].w) || w_facePatch(f, axis) < 0.0) axis = w_nearestSide(f, p);
  return int(w_facePatch(f, axis) + 0.5);
}
// Normalized position inside patch pi.
vec2 w_patchCoords(int f, int pi, vec3 p) {
  vec3 q = p - uFMin[f].xyz;
  return vec2(dot(q, uPU[pi].xyz) + uPU[pi].w, dot(q, uPV[pi].xyz) + uPV[pi].w);
}
vec2 w_patchUv(int pi, vec2 c) {
  return mix(uPR[pi].xy, uPR[pi].zw, clamp(c, 0.0, 1.0));
}
// Normalized position of an atlas texel inside patch pi (outside 0–1 in the gutter).
vec2 w_texelCoords(int pi, vec2 texel) {
  return ((texel + 0.5) / W_ATLAS - uPR[pi].xy) / (uPR[pi].zw - uPR[pi].xy);
}
vec2 w_seed(int pi) {
  return vec2(float(pi) * 5.37, float(pi) * 2.91);
}
`;
}
