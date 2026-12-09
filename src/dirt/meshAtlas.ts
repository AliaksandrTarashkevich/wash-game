import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { ATLAS } from './atlas';
import { MESH_PATTERNS_GLSL, NOISE3_GLSL } from './glsl3';
import type { DirtSurfaces } from './mask';
import { BLOCK_MEAN_FRAG, DILATE_FRAG, DILATE_PASSES, QUAD_VERT } from './surfaces';

/**
 * The dirt atlas for real meshes: the pig, the cottage. Level 1's atlas projects boxes onto their faces; a round body
 * can't be boxed, so here every washable part brings its own unwrap, a second UV set (`uv1`) without overlaps, and gets
 * a square rect of the atlas for it. The rects are block-aligned like the box patches, so every 16×16 block belongs to
 * one part and progress is counted per block by the same passes.
 */
export const MESH_GUTTER = 2;
const BLOCK = ATLAS.block;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const roundUp = (n: number, k: number) => Math.ceil(n / k) * k;

/**
 * Packs square masks (sides in texels, times `scale`) into a W × H atlas, tallest first, each at the lowest free spot
 * (a skyline over block columns), with a gutter of MESH_GUTTER texels inside each rect. Rects come back in the order
 * the sizes were given. Throws if they don't fit.
 */
export function layoutParts(sizes: number[], W: number, H: number, scale = 1): Rect[] {
  const sides = sizes.map((s) => roundUp(s * scale + 2 * MESH_GUTTER, BLOCK));
  const cols = W / BLOCK;
  const sky = new Array<number>(cols).fill(0);
  const order = sides.map((_, i) => i).sort((i, j) => sides[j] - sides[i] || i - j);
  const rects: Rect[] = new Array(sides.length);
  for (const i of order) {
    const nb = sides[i] / BLOCK;
    let bestX = -1;
    let bestY = Infinity;
    for (let x = 0; x + nb <= cols; x++) {
      let y = 0;
      for (let k = x; k < x + nb; k++) y = Math.max(y, sky[k]);
      if (y < bestY) {
        bestY = y;
        bestX = x;
      }
    }
    if (bestX < 0 || (bestY + nb) * BLOCK > H) throw new Error(`dirt atlas is full at part ${i} (${sides[i]} texels)`);
    for (let k = bestX; k < bestX + nb; k++) sky[k] = bestY + nb;
    rects[i] = { x: bestX * BLOCK, y: bestY * BLOCK, w: sides[i], h: sides[i] };
  }
  return rects;
}

/** The largest scale (at most 1) at which the masks still fit the atlas. */
export function fitScale(sizes: number[], W: number, H: number): number {
  const fits = (s: number) => {
    try {
      layoutParts(sizes, W, H, s);
      return true;
    } catch {
      return false;
    }
  };
  if (fits(1)) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** The mask side, in texels, that gives a part `texel` meters per texel: from its area and the share of its UV square it covers. */
export function maskSide(area: number, cover: number, texel: number): number {
  return Math.ceil(Math.sqrt(area / cover) / texel);
}

/** Where a part's UV square lands in atlas uv: offset (x, y) and scale (z, w), inside the rect's gutter. */
export function partUvTransform(r: Rect, W: number, H: number): THREE.Vector4 {
  const g = MESH_GUTTER;
  return new THREE.Vector4((r.x + g) / W, (r.y + g) / H, (r.w - 2 * g) / W, (r.h - 2 * g) / H);
}

/** The part of each atlas block (−1 where none), row-major from the atlas's bottom row. */
export function blockPartsOf(rects: Rect[], W: number, H: number): Int16Array {
  const bw = W / BLOCK;
  const out = new Int16Array(bw * (H / BLOCK)).fill(-1);
  rects.forEach((r, i) => {
    for (let by = r.y / BLOCK; by < (r.y + r.h) / BLOCK; by++) {
      for (let bx = r.x / BLOCK; bx < (r.x + r.w) / BLOCK; bx++) out[by * bw + bx] = i;
    }
  });
  return out;
}

/** Calls fn with the corner indices of every triangle. */
function eachTriangle(g: THREE.BufferGeometry, fn: (a: number, b: number, c: number) => void): void {
  const index = g.index;
  const n = index ? index.count : g.getAttribute('position').count;
  for (let i = 0; i + 2 < n; i += 3) {
    if (index) fn(index.getX(i), index.getX(i + 1), index.getX(i + 2));
    else fn(i, i + 1, i + 2);
  }
}

/** The surface area of a geometry in square meters, placed by `matrix`. */
export function geometryArea(g: THREE.BufferGeometry, matrix?: THREE.Matrix4): number {
  const pos = g.getAttribute('position');
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  let sum = 0;
  eachTriangle(g, (i, j, k) => {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, j);
    c.fromBufferAttribute(pos, k);
    if (matrix) {
      a.applyMatrix4(matrix);
      b.applyMatrix4(matrix);
      c.applyMatrix4(matrix);
    }
    sum += b.sub(a).cross(c.sub(a)).length() / 2;
  });
  return sum;
}

/** How much of its UV square a geometry's triangles cover (0–1), on the named UV set. */
export function uvCover(g: THREE.BufferGeometry, attr = 'uv1'): number {
  const uv = g.getAttribute(attr);
  let sum = 0;
  eachTriangle(g, (i, j, k) => {
    const ax = uv.getX(i);
    const ay = uv.getY(i);
    sum += Math.abs((uv.getX(j) - ax) * (uv.getY(k) - ay) - (uv.getX(k) - ax) * (uv.getY(j) - ay)) / 2;
  });
  return sum;
}

/**
 * Eyes all around a look point: `azimuths` evenly around, at each distance and each elevation (radians above level).
 * For a turntable, the table turns and the camera doesn't; in the table's space that is the camera going round.
 */
export function orbitEyes(look: THREE.Vector3, dists: number[], elevs: number[], azimuths: number): THREE.Vector3[] {
  const eyes: THREE.Vector3[] = [];
  for (const d of dists) {
    for (const e of elevs) {
      for (let k = 0; k < azimuths; k++) {
        const t = (2 * Math.PI * k) / azimuths;
        eyes.push(new THREE.Vector3(Math.cos(e) * Math.sin(t), Math.sin(e), Math.cos(e) * Math.cos(t)).multiplyScalar(d).add(look));
      }
    }
  }
  return eyes;
}

/** One washable part of a mesh model: its key and label, the meshes that carry it, and its mask side in texels. */
export interface MeshPart {
  key: string;
  label: string;
  meshes: THREE.Mesh[];
  mask: number;
}

/**
 * The washable parts under a root: meshes whose `userData.washPart` names their part (as the Blender scripts export
 * them), grouped by it, labelled by `userData.washLabel`, in the order first met. `mask` sizes each part's mask.
 */
export function washParts(root: THREE.Object3D, mask: (meshes: THREE.Mesh[]) => number): MeshPart[] {
  const byKey = new Map<string, { key: string; label: string; meshes: THREE.Mesh[] }>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    const key = m.userData?.washPart;
    if (!m.isMesh || typeof key !== 'string') return;
    let p = byKey.get(key);
    if (!p) byKey.set(key, (p = { key, label: String(m.userData.washLabel ?? key), meshes: [] }));
    p.meshes.push(m);
  });
  return [...byKey.values()].map((p) => ({ ...p, mask: mask(p.meshes) }));
}

/** Square meters per texel of each atlas block (0 where no part is): a part's area over the texels its unwrap covers. */
export function blockAreasOf(rects: Rect[], parts: { area: number; cover: number }[], W: number, H: number): Float32Array {
  const bw = W / BLOCK;
  const out = new Float32Array(bw * (H / BLOCK));
  rects.forEach((r, i) => {
    const texel = parts[i].area / (parts[i].cover * (r.w - 2 * MESH_GUTTER) * (r.h - 2 * MESH_GUTTER));
    for (let by = r.y / BLOCK; by < (r.y + r.h) / BLOCK; by++) {
      for (let bx = r.x / BLOCK; bx < (r.x + r.w) / BLOCK; bx++) out[by * bw + bx] = texel;
    }
  });
  return out;
}

// Draws a part's surface into its rect by its unwrap: each texel gets the point and normal there, in the atlas's space,
// the occlusion baked into the unwrap (pos.w), and the three layer patterns made in space (pattern.a: reach, 1 until
// bakeReach). Every texel a triangle covers counts (normal.w 1) until bakeReach says otherwise.
const RASTER_VERT = /* glsl */ `
uniform mat4 uToSpace;
uniform mat3 uNormalToSpace;
varying vec3 vP;
varying vec3 vN;
varying vec2 vUv1;
void main() {
  vP = (uToSpace * vec4(position, 1.0)).xyz;
  vN = uNormalToSpace * normal;
  vUv1 = uv1;
  gl_Position = vec4(uv1 * 2.0 - 1.0, 0.0, 1.0);
}
`;

const RASTER_FRAG = (patterns: string) => /* glsl */ `
layout(location = 0) out highp vec4 oPos;
layout(location = 1) out highp vec4 oNormal;
layout(location = 2) out highp vec4 oPattern;
uniform sampler2D uAo;
uniform float uHasAo;
varying vec3 vP;
varying vec3 vN;
varying vec2 vUv1;
${NOISE3_GLSL}
${patterns}
void main() {
  vec3 n = normalize(vN);
  float ao = uHasAo > 0.5 ? texture(uAo, vUv1).r : 1.0;
  oPos = vec4(vP, ao);
  oNormal = vec4(n, 1.0);
  oPattern = vec4(layerPatterns3(vP, n), 1.0);
}
`;

// Distance from the eye to the nearest surface, for the reach bake.
const DIST_VERT = /* glsl */ `
varying vec3 vSpace;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vSpace = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const DIST_FRAG = /* glsl */ `
uniform vec3 uEye;
varying vec3 vSpace;
void main() {
  gl_FragColor = vec4(length(vSpace - uEye));
}
`;

// One eye's reach per texel: how squarely the texel faces the eye, if the eye sees it. Blended with MAX over all eyes.
const REACH_FRAG = /* glsl */ `
uniform sampler2D uPos;
uniform sampler2D uNormal;
uniform sampler2D uDist;
uniform samplerCube uDistCube;
uniform int uCube;
uniform int uClip;
uniform vec3 uEye;
uniform mat4 uViewProj;
uniform float uBias;
uniform float uTexel;
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec4 nrm = texelFetch(uNormal, t, 0);
  if (nrm.w == 0.0) { gl_FragColor = vec4(0.0); return; }
  vec3 P = texelFetch(uPos, t, 0).xyz;
  vec3 toEye = uEye - P;
  float d = length(toEye);
  float cosE = dot(normalize(nrm.xyz), toEye / d);
  float facing = smoothstep(0.0, 0.35, cosE);
  if (facing <= 0.0) { gl_FragColor = vec4(0.0); return; }
  float stored = 0.0;
  if (uCube == 1) {
    stored = textureCube(uDistCube, -toEye).r;
  } else {
    vec4 c = uViewProj * vec4(P, 1.0);
    vec2 uv = c.xy / c.w * 0.5 + 0.5;
    if (c.w > 0.0 && all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0)))) stored = texture2D(uDist, uv).r;
    // A camera's view: what it doesn't frame, it doesn't see.
    else if (uClip == 1) { gl_FragColor = vec4(0.0); return; }
  }
  // A depth-map pixel spans more depth on a surface seen at a slant: allow for it.
  float slack = uBias + 2.0 * d * uTexel / max(cosE, 0.15);
  bool seen = stored <= 0.0 || d <= stored + slack;
  gl_FragColor = vec4(seen ? facing : 0.0);
}
`;

// Writes the reach into pattern.a, and stops texels the stream can't reach from counting.
const REACH_APPLY_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oPos;
layout(location = 1) out highp vec4 oNormal;
layout(location = 2) out highp vec4 oPattern;
uniform sampler2D uPos;
uniform sampler2D uNormal;
uniform sampler2D uPattern;
uniform sampler2D uReach;
uniform float uCounts;
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec4 n = texelFetch(uNormal, t, 0);
  float r = texelFetch(uReach, t, 0).r;
  if (n.w > 0.75 && r < uCounts) n.w = 0.5;
  oPos = texelFetch(uPos, t, 0);
  oNormal = n;
  oPattern = vec4(texelFetch(uPattern, t, 0).rgb, r);
}
`;

function mrtTarget(W: number, H: number): THREE.WebGLRenderTarget {
  const t = new THREE.WebGLRenderTarget(W, H, {
    count: 3,
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    depthBuffer: false,
    stencilBuffer: false,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
  });
  // The surface shader reads the patterns between texels: their thresholded edges stay crisp but follow a smooth line.
  t.textures[2].minFilter = THREE.LinearFilter;
  t.textures[2].magFilter = THREE.LinearFilter;
  return t;
}

/**
 * An eye for the reach bake. `toward`: what an eye outside the scene looks at, covered by one depth map. `view`: a
 * camera's own view (a follow camera's): the point it looks at and its field of view in degrees; what it doesn't frame
 * isn't seen. With neither, a cube around the eye.
 */
export interface ReachEye {
  point: THREE.Vector3;
  toward?: THREE.Sphere;
  view?: { at: THREE.Vector3; fov: number };
}

export interface MeshAtlasOptions {
  width: number;
  height: number;
  /** The space every point is given in (the turntable). The parts must not move in it afterwards. */
  space: THREE.Object3D;
  /** Mask scale; by default as large as fits, at most 1. */
  scale?: number;
}

export interface ReachOptions {
  /** Depth-map size in pixels. */
  size?: number;
  /** Meters a texel may lie behind the nearest surface the eye sees and still count as seen. */
  bias?: number;
  /** Reach under which a texel doesn't count. */
  counts?: number;
}

/**
 * The dirt atlas of a mesh model: every washable part's unwrap in a rect of its own (see layoutParts). After render()
 * it knows where every texel sits; after bakeReach() which ones the stream can reach. Both before a DirtMask is made
 * from it: the mask keeps the textures it was given.
 */
export class MeshAtlas implements DirtSurfaces {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly parts: MeshPart[];
  readonly rects: Rect[];
  /** Per part: atlas uv = uv1 × (z, w) + (x, y). */
  readonly uv: THREE.Vector4[];
  /** Each part's area in m² and the share of its UV square its unwrap covers. */
  readonly measures: { area: number; cover: number }[];
  /** The part of each block (−1: none), and square meters per texel there: for PartTracker. */
  readonly blockPart: Int16Array;
  readonly blockArea: Float32Array;
  /** blockPart as a texture, R32F, one texel per block. */
  readonly blocks: THREE.DataTexture;
  readonly uniforms: Record<string, THREE.IUniform> = {};
  readonly drips = false;
  private readonly space: THREE.Object3D;
  private readonly toSpace: THREE.Matrix4[][];
  private target: THREE.WebGLRenderTarget | null = null;

  constructor(parts: MeshPart[], opts: MeshAtlasOptions) {
    const W = opts.width;
    const H = opts.height;
    this.width = W;
    this.height = H;
    this.parts = parts;
    this.space = opts.space;
    const sizes = parts.map((p) => p.mask);
    this.scale = opts.scale ?? fitScale(sizes, W, H);
    this.rects = layoutParts(sizes, W, H, this.scale);
    this.uv = this.rects.map((r) => partUvTransform(r, W, H));
    opts.space.updateWorldMatrix(true, true);
    const fromSpace = opts.space.matrixWorld.clone().invert();
    this.toSpace = parts.map((p) =>
      p.meshes.map((m) => {
        if (!m.geometry.getAttribute('uv1')) throw new Error(`${p.key}: a washable mesh needs a second UV set (uv1)`);
        m.updateWorldMatrix(true, false);
        return new THREE.Matrix4().multiplyMatrices(fromSpace, m.matrixWorld);
      }),
    );
    this.measures = parts.map((p, i) => ({
      area: p.meshes.reduce((s, m, j) => s + geometryArea(m.geometry, this.toSpace[i][j]), 0),
      cover: p.meshes.reduce((s, m) => s + uvCover(m.geometry), 0),
    }));
    this.blockPart = blockPartsOf(this.rects, W, H);
    this.blockArea = blockAreasOf(this.rects, this.measures, W, H);
    this.blocks = new THREE.DataTexture(Float32Array.from(this.blockPart), W / BLOCK, H / BLOCK, THREE.RedFormat, THREE.FloatType);
    this.blocks.minFilter = THREE.NearestFilter;
    this.blocks.magFilter = THREE.NearestFilter;
    this.blocks.needsUpdate = true;
  }

  /** The index of a part by its key; −1 if none. */
  partIndex(key: string): number {
    return this.parts.findIndex((p) => p.key === key);
  }

  /** No tables: a texel's part is in `blocks`, its place in the position texture. */
  glsl(): string {
    return '';
  }

  /** Point (w: baked occlusion), normal (w: counts 1, holds a surface that doesn't count 0.5, empty 0), patterns (a: reach). */
  get position(): THREE.Texture {
    return this.live().textures[0];
  }

  get normal(): THREE.Texture {
    return this.live().textures[1];
  }

  get pattern(): THREE.Texture {
    return this.live().textures[2];
  }

  private live(): THREE.WebGLRenderTarget {
    if (!this.target) throw new Error('MeshAtlas: render() first');
    return this.target;
  }

  /** Draws every part into its rect by its unwrap, then grows the surfaces a few texels into the empty ones around. */
  render(renderer: THREE.WebGLRenderer, patterns: string = MESH_PATTERNS_GLSL): void {
    const W = this.width;
    const H = this.height;
    const a = mrtTarget(W, H);
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      defines: { USE_UV1: '' },
      vertexShader: RASTER_VERT,
      fragmentShader: RASTER_FRAG(patterns),
      uniforms: {
        uToSpace: { value: new THREE.Matrix4() },
        uNormalToSpace: { value: new THREE.Matrix3() },
        uAo: { value: null },
        uHasAo: { value: 0 },
      },
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });
    const restore = saveState(renderer);
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = false;
    renderer.setRenderTarget(a);
    renderer.clear(true, false, false);
    const camera = new THREE.Camera();
    const scene = new THREE.Scene();
    const proxy = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    proxy.frustumCulled = false;
    scene.add(proxy);
    const g = MESH_GUTTER;
    this.parts.forEach((p, i) => {
      const r = this.rects[i];
      a.viewport.set(r.x + g, r.y + g, r.w - 2 * g, r.h - 2 * g);
      a.scissor.set(r.x + g, r.y + g, r.w - 2 * g, r.h - 2 * g);
      a.scissorTest = true;
      p.meshes.forEach((m, j) => {
        proxy.geometry = m.geometry;
        const material = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
        const u = mat.uniforms;
        u.uToSpace.value.copy(this.toSpace[i][j]);
        u.uNormalToSpace.value.getNormalMatrix(this.toSpace[i][j]);
        u.uAo.value = material?.aoMap ?? null;
        u.uHasAo.value = material?.aoMap ? 1 : 0;
        mat.uniformsNeedUpdate = true;
        renderer.setRenderTarget(a);
        renderer.render(scene, camera);
      });
    });
    a.viewport.set(0, 0, W, H);
    a.scissor.set(0, 0, W, H);
    a.scissorTest = false;
    mat.dispose();

    // Grow into the empty texels, within each part's blocks: ping-pong between two targets.
    const b = mrtTarget(W, H);
    const dilate = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: QUAD_VERT,
      fragmentShader: DILATE_FRAG,
      uniforms: { uPos: { value: null }, uNormal: { value: null }, uPattern: { value: null }, uBlocks: { value: this.blocks } },
      depthTest: false,
      depthWrite: false,
    });
    const quad = new FullScreenQuad(dilate);
    let src = a;
    let dst = b;
    for (let i = 0; i < DILATE_PASSES; i++) {
      dilate.uniforms.uPos.value = src.textures[0];
      dilate.uniforms.uNormal.value = src.textures[1];
      dilate.uniforms.uPattern.value = src.textures[2];
      renderer.setRenderTarget(dst);
      quad.render(renderer);
      [src, dst] = [dst, src];
    }
    quad.dispose();
    dilate.dispose();
    dst.dispose();
    this.target?.dispose();
    this.target = src;
    restore();
  }

  /**
   * Which texels the stream can reach: for each eye, a depth map of the occluders (meshes anywhere in the scene, moved
   * into the atlas's space), then every texel the eye sees gets how squarely it faces it; the best over all eyes is
   * its reach (pattern.a). Texels under `counts` stop counting, so a level never asks for dirt nobody can wash. One that
   * doesn't count stays so: a second bake (other eyes) only takes more away.
   */
  bakeReach(renderer: THREE.WebGLRenderer, eyes: ReachEye[], occluders: THREE.Mesh[], opts: ReachOptions = {}): void {
    const size = opts.size ?? 512;
    const W = this.width;
    const H = this.height;
    const src = this.live();
    // By now the space may stand somewhere else (lifted onto the base): only where things are inside it counts.
    this.space.updateWorldMatrix(true, false);
    const fromSpace = this.space.matrixWorld.clone().invert();
    const distMat = new THREE.ShaderMaterial({
      vertexShader: DIST_VERT,
      fragmentShader: DIST_FRAG,
      uniforms: { uEye: { value: new THREE.Vector3() } },
      side: THREE.DoubleSide,
    });
    const scene = new THREE.Scene();
    for (const o of occluders) {
      o.updateWorldMatrix(true, false);
      const c = new THREE.Mesh(o.geometry, distMat);
      c.matrixAutoUpdate = false;
      c.matrix.multiplyMatrices(fromSpace, o.matrixWorld);
      c.frustumCulled = false;
      scene.add(c);
    }
    scene.updateMatrixWorld(true);
    const mapOpts = {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      depthBuffer: true,
      stencilBuffer: false,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
    } as const;
    const flat = new THREE.WebGLRenderTarget(size, size, mapOpts);
    const cubeTarget = eyes.some((e) => !e.toward && !e.view) ? new THREE.WebGLCubeRenderTarget(size, mapOpts) : null;
    const cubeCam = cubeTarget ? new THREE.CubeCamera(0.005, 50, cubeTarget) : null;
    const reach = new THREE.WebGLRenderTarget(W, H, { ...mapOpts, depthBuffer: false });
    const acc = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: REACH_FRAG,
      uniforms: {
        uPos: { value: src.textures[0] },
        uNormal: { value: src.textures[1] },
        uDist: { value: flat.texture },
        uDistCube: { value: cubeTarget?.texture ?? null },
        uCube: { value: 0 },
        uClip: { value: 0 },
        uEye: { value: new THREE.Vector3() },
        uViewProj: { value: new THREE.Matrix4() },
        uBias: { value: opts.bias ?? 0.012 },
        uTexel: { value: 0 },
      },
      blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new FullScreenQuad(acc);
    const restore = saveState(renderer);
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(reach);
    renderer.clear(true, false, false);
    const cam = new THREE.PerspectiveCamera();
    for (const eye of eyes) {
      const u = acc.uniforms;
      distMat.uniforms.uEye.value.copy(eye.point);
      distMat.uniformsNeedUpdate = true;
      renderer.autoClear = true;
      if (eye.toward || eye.view) {
        const at = eye.view?.at ?? eye.toward!.center;
        const d = eye.point.distanceTo(at);
        const dir = new THREE.Vector3().subVectors(at, eye.point).normalize();
        cam.position.copy(eye.point);
        cam.up.set(0, 1, 0);
        if (Math.abs(dir.y) > 0.99) cam.up.set(0, 0, 1);
        cam.lookAt(at);
        cam.aspect = 1;
        if (eye.view) {
          cam.fov = eye.view.fov;
          cam.near = 0.005;
          cam.far = 50;
        } else {
          const r = eye.toward!.radius;
          cam.fov = THREE.MathUtils.radToDeg(2 * Math.asin(Math.min(0.99, (r * 1.05) / d)));
          cam.near = Math.max(0.005, d - 1.5 * r);
          cam.far = d + 1.5 * r;
        }
        u.uClip.value = eye.view ? 1 : 0;
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld();
        renderer.setRenderTarget(flat);
        renderer.render(scene, cam);
        u.uViewProj.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
        u.uCube.value = 0;
        u.uTexel.value = THREE.MathUtils.degToRad(cam.fov) / size;
      } else {
        cubeCam!.position.copy(eye.point);
        cubeCam!.updateMatrixWorld();
        cubeCam!.update(renderer, scene);
        u.uCube.value = 1;
        u.uTexel.value = Math.PI / 2 / size;
      }
      u.uEye.value.copy(eye.point);
      acc.uniformsNeedUpdate = true;
      renderer.autoClear = false;
      renderer.setRenderTarget(reach);
      quad.render(renderer);
    }
    quad.dispose();
    acc.dispose();
    distMat.dispose();
    flat.dispose();
    cubeTarget?.dispose();

    const out = mrtTarget(W, H);
    const apply = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: QUAD_VERT,
      fragmentShader: REACH_APPLY_FRAG,
      uniforms: {
        uPos: { value: src.textures[0] },
        uNormal: { value: src.textures[1] },
        uPattern: { value: src.textures[2] },
        uReach: { value: reach.texture },
        uCounts: { value: opts.counts ?? 0.1 },
      },
      depthTest: false,
      depthWrite: false,
    });
    const applyQuad = new FullScreenQuad(apply);
    renderer.setRenderTarget(out);
    applyQuad.render(renderer);
    applyQuad.dispose();
    apply.dispose();
    reach.dispose();
    src.dispose();
    this.target = out;
    restore();
  }

  /**
   * Where each 16×16 block sits: the mean point and normal of its texels that count, with their number in w. Read
   * back from the GPU; for placing sparkles on a part.
   */
  async blockMeans(renderer: THREE.WebGLRenderer): Promise<{ points: Float32Array; normals: Float32Array }> {
    const bw = this.width / BLOCK;
    const bh = this.height / BLOCK;
    const t = new THREE.WebGLRenderTarget(bw, bh, {
      type: THREE.FloatType,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
    });
    const mat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: BLOCK_MEAN_FRAG,
      uniforms: { uPos: { value: this.position }, uNormal: { value: this.normal }, uWhich: { value: 0 } },
      depthTest: false,
      depthWrite: false,
    });
    const quad = new FullScreenQuad(mat);
    const read = (which: number) => {
      mat.uniforms.uWhich.value = which;
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(t);
      quad.render(renderer);
      renderer.setRenderTarget(prev);
      return renderer.readRenderTargetPixelsAsync(t, 0, 0, bw, bh, new Float32Array(bw * bh * 4)) as Promise<Float32Array>;
    };
    try {
      const points = await read(0);
      const normals = await read(1);
      return { points, normals };
    } finally {
      quad.dispose();
      mat.dispose();
      t.dispose();
    }
  }
}

/** Saves the renderer's target, clear color and autoClear; returns what puts them back. */
function saveState(renderer: THREE.WebGLRenderer): () => void {
  const target = renderer.getRenderTarget();
  const color = renderer.getClearColor(new THREE.Color());
  const alpha = renderer.getClearAlpha();
  const autoClear = renderer.autoClear;
  return () => {
    renderer.setRenderTarget(target);
    renderer.setClearColor(color, alpha);
    renderer.autoClear = autoClear;
  };
}
