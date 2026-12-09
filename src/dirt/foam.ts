import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { ATLAS } from './atlas';
import { SPREAD_GLSL } from './glsl';
import { LEDGE, PASS, sprayInputs, type DirtMask, type DirtSurfaces, type SprayStamp } from './mask';

/**
 * The foam of a two-stage wash (src/soap/): first the player covers everything in foam, then rinses it off together
 * with the dirt. Per texel the foam is one number, 0 to `max`:
 * - lay: what a whole pass of the foam gun lays (× the nozzle's power); held still it piles up to `max`, puffier.
 * - full: what a part that snaps soaped is left with.
 * - spread: like a layer of dirt, foam shows where its amount and its pattern put it above 0.5. Its pattern is the moss
 *   clumps' (the atlas's pattern B), so foam comes and goes in soft clumps, and the measurement counts it the same way.
 * - rinse: what a whole pass of water takes off; runoff: what running water (wetness above 1) carries off a second, per
 *   unit of runoff, so trails run down under a held spot.
 * - boost: soap loosens the dirt. While rinsing, a pass of water is worth 1 + boost passes on it: moss, mud and grime
 *   all come off in one pass, with the foam over them.
 */
export const FOAM = { lay: 1, max: 1.5, full: 1, spread: 0.6, rinse: 2, runoff: 1.5, boost: 3 };

/** The two stages of the wash: soap it all, then rinse it all. */
export type FoamStage = 'soap' | 'rinse';

/** Under this amount foam shows nowhere, whatever its pattern. */
export const FOAM_LOW = 0.5 - FOAM.spread / 2;

/** A stamp of the rinse for the dirt mask: soap has loosened the dirt, so each pass is worth 1 + boost on it. */
export function rinseStamp(stamp: SprayStamp): SprayStamp {
  return { ...stamp, power: stamp.power * (1 + FOAM.boost) };
}

/** Whether foam shows (and counts as soaped) at a texel with this much foam and this moss pattern. GLSL: foamed. */
export const foamShows = (foam: number, pattern: number): boolean => foam + (pattern - 0.5) * FOAM.spread >= 0.5;

/**
 * The stage as the surface shaders read it (FoamLook.stage): 1 soaping (bare spots glow near the end), 2 rinsing
 * (what is left glows, foam or dirt), 0 done.
 */
export const STAGE_ID = { done: 0, soap: 1, rinse: 2 } as const;

const f = (x: number) => x.toFixed(6);

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// One frame of foam: the foam gun lays it where its spot slides, a layer per pass; the water takes it off, and running
// water carries it down. The spot's geometry is the dirt's (SPRAY_FRAG in mask.ts, spotWork there): keep them in step.
const FOAM_FRAG = /* glsl */ `
uniform sampler2D uPrev;
uniform sampler2D uMask;
uniform sampler2D uPos;
uniform sampler2D uNormal;
uniform vec3 uA;
uniform vec3 uB;
uniform vec3 uDir;
uniform vec3 uAcross;
uniform vec3 uSpread;
uniform vec2 uHalf;
uniform float uRound;
uniform float uPower;
uniform float uDt;
uniform float uStage;
const float W_HOLD = ${f(PASS.hold)};
const vec2 W_FAST = vec2(${f(PASS.fast[0])}, ${f(PASS.fast[1])});
const float W_DEPTH = ${f(PASS.depth)};
const float F_LAY = ${f(FOAM.lay)};
const float F_MAX = ${f(FOAM.max)};
const float F_RINSE = ${f(FOAM.rinse)};
const float F_RUNOFF = ${f(FOAM.runoff)};
// spotWork in mask.ts and SPRAY_FRAG: the share of a whole pass the spot made over the texel this frame.
float spotWork(vec2 q, vec2 mv, out float inside) {
  inside = 0.0;
  float len = length(mv);
  if (len < 1e-6) {
    bool under = uRound > 0.5 ? dot(q, q) <= uHalf.x * uHalf.x : (abs(q.x) <= uHalf.x && abs(q.y) <= uHalf.y);
    if (under) inside = uDt;
    return 0.0;
  }
  vec2 u = mv / len;
  float s0 = -1e9;
  float s1 = 1e9;
  if (uRound > 0.5) {
    float tq = dot(q, u);
    float d2 = dot(q, q) - tq * tq;
    float r2 = uHalf.x * uHalf.x;
    if (d2 >= r2) return 0.0;
    float w = sqrt(r2 - d2);
    s0 = tq - w;
    s1 = tq + w;
  } else {
    if (abs(u.x) < 1e-6) {
      if (abs(q.x) > uHalf.x) return 0.0;
    } else {
      float lo = (q.x - uHalf.x) / u.x;
      float hi = (q.x + uHalf.x) / u.x;
      s0 = max(s0, min(lo, hi));
      s1 = min(s1, max(lo, hi));
    }
    if (abs(u.y) < 1e-6) {
      if (abs(q.y) > uHalf.y) return 0.0;
    } else {
      float lo = (q.y - uHalf.y) / u.y;
      float hi = (q.y + uHalf.y) / u.y;
      s0 = max(s0, min(lo, hi));
      s1 = min(s1, max(lo, hi));
    }
    if (s1 <= s0) return 0.0;
  }
  float e = max(min(s1, len) - max(s0, 0.0), 0.0);
  if (e <= 0.0) return 0.0;
  float c = s1 - s0;
  inside = uDt * e / len;
  return e / c * smoothstep(W_FAST.x, W_FAST.y, c * uDt / len);
}
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec4 nrm = texelFetch(uNormal, t, 0);
  if (nrm.w == 0.0) { gl_FragColor = vec4(0.0); return; }
  float foam = texelFetch(uPrev, t, 0).r;
  vec3 P = texelFetch(uPos, t, 0).xyz;
  vec3 w_n = nrm.xyz;
  if (w_n.y < 0.0) w_n.y *= ${f(LEDGE)};
  float cosIn = dot(normalize(w_n), -uDir);
  vec3 o = P - uA;
  vec3 slide = uB - uA;
  vec2 q = vec2(dot(o, uAcross), dot(o, uSpread));
  vec2 mv = vec2(dot(slide, uAcross), dot(slide, uSpread));
  float depth = abs(dot(P - 0.5 * (uA + uB), uDir)) - 0.5 * abs(dot(slide, uDir));
  float reach = 1.0 - smoothstep(W_DEPTH, W_DEPTH + 0.02, depth);
  float inside;
  float pass = spotWork(q, mv, inside);
  float work = uPower * reach * smoothstep(0.0, 0.35, cosIn) * (pass + W_HOLD * inside);
  if (uStage < 1.5) {
    foam = min(foam + work * F_LAY, F_MAX);
  } else {
    float running = max(texelFetch(uMask, t, 0).a - 1.0, 0.0);
    foam = max(foam - work * F_RINSE - running * F_RUNOFF * uDt, 0.0);
  }
  gl_FragColor = vec4(foam, 0.0, 0.0, 0.0);
}
`;

/** Foam's own GLSL rule for whether it shows: foamShows in TypeScript. */
const FOAMED_GLSL = /* glsl */ `
bool foamed(float foam, float pattern) {
  return foam + (pattern - 0.5) * ${f(FOAM.spread)} >= 0.5;
}
`;

// The progress readout while the level has foam (STATS in mask.ts, the same layout): one texel per 16×16 block, R the
// texels still to do, G the texels that count, B the amount still to take off. Soaping, a texel is to do until foam
// shows on it, and its amount is the foam it still lacks; rinsing, until neither foam nor dirt shows, and its amount is
// its dirt and its foam.
const MEASURE_FRAG = /* glsl */ `
uniform sampler2D uFoam;
uniform sampler2D uMask;
uniform sampler2D uNormal;
uniform sampler2D uPattern;
uniform float uStage;
${SPREAD_GLSL}
${FOAMED_GLSL}
void main() {
  ivec2 origin = ivec2(gl_FragCoord.xy) * ${ATLAS.block};
  float todo = 0.0;
  float used = 0.0;
  float amount = 0.0;
  for (int y = 0; y < ${ATLAS.block}; y++) {
    for (int x = 0; x < ${ATLAS.block}; x++) {
      ivec2 tc = origin + ivec2(x, y);
      if (texelFetch(uNormal, tc, 0).w < 0.75) continue;
      vec3 pat = texelFetch(uPattern, tc, 0).rgb;
      float foam = texelFetch(uFoam, tc, 0).r;
      bool on = foamed(foam, pat.b);
      used += 1.0;
      if (uStage < 1.5) {
        todo += on ? 0.0 : 1.0;
        amount += 1.0 - min(foam, 1.0);
      } else {
        vec3 m = texelFetch(uMask, tc, 0).rgb;
        vec3 lv = layerLevels(m, pat);
        todo += (on || max(lv.r, max(lv.g, lv.b)) >= 0.5) ? 1.0 : 0.0;
        amount += m.r + m.g + m.b + min(foam, 1.0);
      }
    }
  }
  gl_FragColor = vec4(todo, used, amount, 0.0);
}
`;

// A part snaps: soaping, it is covered in foam at once (uFill); rinsing, its foam goes (uFill < 0).
const SNAP_FRAG = /* glsl */ `
uniform sampler2D uPrev;
uniform sampler2D uParts;
uniform sampler2D uNormal;
uniform float uPart;
uniform float uFill;
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec4 m = texelFetch(uPrev, t, 0);
  if (abs(texelFetch(uParts, t / ${ATLAS.block}, 0).r - uPart) < 0.5 && texelFetch(uNormal, t, 0).w > 0.0) {
    m.r = uFill < 0.0 ? 0.0 : max(m.r, uFill);
  }
  gl_FragColor = m;
}
`;

// The same foam everywhere: none for a fresh level, all of it for one that rinses from its start.
const FILL_FRAG = /* glsl */ `
uniform sampler2D uNormal;
uniform float uValue;
void main() {
  gl_FragColor = vec4(texelFetch(uNormal, ivec2(gl_FragCoord.xy), 0).w > 0.0 ? uValue : 0.0, 0.0, 0.0, 0.0);
}
`;

// A save packs the foam into a byte per texel (R of RGBA8), 0–max; and puts it back from an R8 texture.
const PACK_FRAG = /* glsl */ `
uniform sampler2D uFoam;
void main() {
  gl_FragColor = vec4(clamp(texelFetch(uFoam, ivec2(gl_FragCoord.xy), 0).r / ${f(FOAM.max)}, 0.0, 1.0), 0.0, 0.0, 1.0);
}
`;
const UNPACK_FRAG = /* glsl */ `
uniform sampler2D uData;
void main() {
  gl_FragColor = vec4(texelFetch(uData, ivec2(gl_FragCoord.xy), 0).r * ${f(FOAM.max)}, 0.0, 0.0, 0.0);
}
`;

const material = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });

/**
 * The foam on everything washable, in the dirt atlas next to the dirt mask: RGBA16F, R the foam (GBA unused). Two
 * targets take turns, as the dirt mask's do. The foam pass reads the dirt mask's wetness, so update it after the mask.
 */
export class FoamMask {
  /** What the surface materials read the foam from (FoamLook.map); its value swaps every update. */
  readonly uniform: { value: THREE.Texture };
  readonly width: number;
  readonly height: number;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly dirt: DirtMask;
  private readonly targets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private current = 0;
  private readonly quad = new FullScreenQuad();
  private readonly foamMat: THREE.ShaderMaterial;
  private readonly measureMat: THREE.ShaderMaterial;
  private readonly snapMat: THREE.ShaderMaterial;
  private readonly fillMat: THREE.ShaderMaterial;
  private readonly packMat: THREE.ShaderMaterial;
  private readonly unpackMat: THREE.ShaderMaterial;
  private readonly statsSize: { w: number; h: number };
  private readonly stats: THREE.WebGLRenderTarget;
  private readonly statsBuf: Float32Array;
  private measuring: Promise<Float32Array> | null = null;
  private partsTex: THREE.DataTexture | null = null;
  private packTarget: THREE.WebGLRenderTarget | null = null;
  private peeking = false;
  private readonly peekBuf = new Uint16Array(4);

  constructor(renderer: THREE.WebGLRenderer, surfaces: DirtSurfaces, dirt: DirtMask, uniform: { value: THREE.Texture | null } = { value: null }) {
    this.renderer = renderer;
    this.dirt = dirt;
    this.width = surfaces.width;
    this.height = surfaces.height;
    const make = () =>
      new THREE.WebGLRenderTarget(this.width, this.height, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        depthBuffer: false,
        stencilBuffer: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.ClampToEdgeWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
        generateMipmaps: false,
      });
    this.targets = [make(), make()];
    uniform.value = this.targets[0].texture;
    this.uniform = uniform as { value: THREE.Texture };
    this.statsSize = { w: this.width / ATLAS.block, h: this.height / ATLAS.block };
    this.statsBuf = new Float32Array(this.statsSize.w * this.statsSize.h * 4);
    this.stats = new THREE.WebGLRenderTarget(this.statsSize.w, this.statsSize.h, {
      type: THREE.FloatType,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
    });
    this.foamMat = material(FOAM_FRAG, {
      uPrev: { value: null },
      uMask: { value: null },
      uPos: { value: surfaces.position },
      uNormal: { value: surfaces.normal },
      uA: { value: new THREE.Vector3() },
      uB: { value: new THREE.Vector3() },
      uDir: { value: new THREE.Vector3(0, -1, 0) },
      uAcross: { value: new THREE.Vector3(1, 0, 0) },
      uSpread: { value: new THREE.Vector3(0, 0, -1) },
      uHalf: { value: new THREE.Vector2() },
      uRound: { value: 0 },
      uPower: { value: 0 },
      uDt: { value: 0 },
      uStage: { value: STAGE_ID.soap },
    });
    this.measureMat = material(MEASURE_FRAG, {
      uFoam: { value: null },
      uMask: { value: null },
      uNormal: { value: surfaces.normal },
      uPattern: { value: surfaces.pattern },
      uStage: { value: STAGE_ID.soap },
    });
    this.snapMat = material(SNAP_FRAG, { uPrev: { value: null }, uParts: { value: null }, uNormal: { value: surfaces.normal }, uPart: { value: -1 }, uFill: { value: -1 } });
    this.fillMat = material(FILL_FRAG, { uNormal: { value: surfaces.normal }, uValue: { value: 0 } });
    this.packMat = material(PACK_FRAG, { uFoam: { value: null } });
    this.unpackMat = material(UNPACK_FRAG, { uData: { value: null } });
  }

  /** The same foam on every texel of every surface: 0 for a fresh level. */
  fill(value: number): void {
    this.fillMat.uniforms.uValue.value = value;
    this.draw(this.fillMat, this.targets[1 - this.current]);
    this.swap();
  }

  /**
   * One frame of the stage: soaping, the stamp lays foam; rinsing, it takes foam off, and running water carries more
   * off (so this keeps running while the dirt mask settles). Returns whether the pass ran.
   */
  update(dt: number, stamp: SprayStamp | null, stage: FoamStage): boolean {
    if (!stamp && !(stage === 'rinse' && this.dirt.settling)) return false;
    const u = this.foamMat.uniforms;
    const s = sprayInputs(dt, stamp);
    u.uPrev.value = this.targets[this.current].texture;
    u.uMask.value = this.dirt.uniform.value;
    u.uA.value.copy(s.a);
    u.uB.value.copy(s.b);
    u.uDir.value.copy(s.dir);
    u.uAcross.value.copy(s.across);
    u.uSpread.value.copy(s.spread);
    u.uHalf.value.set(s.half[0], s.half[1]);
    u.uRound.value = s.round ? 1 : 0;
    u.uPower.value = s.power;
    u.uDt.value = s.dt;
    u.uStage.value = STAGE_ID[stage];
    this.draw(this.foamMat, this.targets[1 - this.current]);
    this.swap();
    return true;
  }

  /**
   * The stage's progress per atlas block, read back from the GPU (MEASURE_FRAG): [to do, counted, amount, 0] per block,
   * the layout of DirtMask.measure, so PartTracker reads it. While a reading is on its way, asking again for the same
   * stage returns that reading.
   */
  measure(stage: FoamStage): Promise<Float32Array> {
    if (this.measuring) return this.measuring;
    const u = this.measureMat.uniforms;
    u.uFoam.value = this.targets[this.current].texture;
    u.uMask.value = this.dirt.uniform.value;
    u.uStage.value = STAGE_ID[stage];
    this.draw(this.measureMat, this.stats);
    this.measuring = this.renderer
      .readRenderTargetPixelsAsync(this.stats, 0, 0, this.statsSize.w, this.statsSize.h, this.statsBuf)
      .then((buf) => buf as Float32Array)
      .finally(() => {
        this.measuring = null;
      });
    return this.measuring;
  }

  /** The part of each atlas block (−1: none), as for DirtMask.setParts: what snap() covers or clears. */
  setParts(blockPart: Int16Array): void {
    this.partsTex?.dispose();
    const t = new THREE.DataTexture(Float32Array.from(blockPart), this.statsSize.w, this.statsSize.h, THREE.RedFormat, THREE.FloatType);
    t.minFilter = THREE.NearestFilter;
    t.magFilter = THREE.NearestFilter;
    t.needsUpdate = true;
    this.partsTex = t;
    this.snapMat.uniforms.uParts.value = t;
  }

  /** Soaping, covers a part in foam at once; rinsing, takes its foam off at once (the dirt mask snaps its dirt). */
  snap(part: number, stage: FoamStage): void {
    if (!this.partsTex) throw new Error('setParts() first');
    const u = this.snapMat.uniforms;
    u.uPrev.value = this.targets[this.current].texture;
    u.uPart.value = part;
    u.uFill.value = stage === 'soap' ? FOAM.full : -1;
    this.draw(this.snapMat, this.targets[1 - this.current]);
    this.swap();
  }

  /** The foam packed for a save: a byte per texel (0–max), row by row from the bottom. */
  async exportState(): Promise<Uint8Array> {
    this.packTarget ??= new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
    });
    this.packMat.uniforms.uFoam.value = this.targets[this.current].texture;
    this.draw(this.packMat, this.packTarget);
    const rgba = new Uint8Array(this.width * this.height * 4);
    await this.renderer.readRenderTargetPixelsAsync(this.packTarget, 0, 0, this.width, this.height, rgba);
    const out = new Uint8Array(this.width * this.height);
    for (let i = 0; i < out.length; i++) out[i] = rgba[i * 4];
    return out;
  }

  /** Puts saved foam back (exportState's bytes). */
  importState(data: Uint8Array): void {
    if (data.length !== this.width * this.height) throw new Error('foam from another atlas');
    const tex = new THREE.DataTexture(data, this.width, this.height, THREE.RedFormat, THREE.UnsignedByteType);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    this.unpackMat.uniforms.uData.value = tex;
    this.draw(this.unpackMat, this.targets[1 - this.current]);
    this.swap();
    tex.dispose();
  }

  /** The foam at an atlas uv, read back without stalling the GPU; null while the last reading is on its way. */
  peek(uv: THREE.Vector2): Promise<number> | null {
    if (this.peeking) return null;
    const t = this.targets[this.current];
    const px = Math.min(t.width - 1, Math.max(0, Math.floor(uv.x * t.width)));
    const py = Math.min(t.height - 1, Math.max(0, Math.floor(uv.y * t.height)));
    this.peeking = true;
    return this.renderer
      .readRenderTargetPixelsAsync(t, px, py, 1, 1, this.peekBuf)
      .then((buf) => THREE.DataUtils.fromHalfFloat((buf as Uint16Array)[0]))
      .finally(() => {
        this.peeking = false;
      });
  }

  /** The foam at an atlas uv, read back at once. Dev checks only: it stalls the GPU. */
  sample(uv: THREE.Vector2): number {
    const t = this.targets[this.current];
    const px = Math.min(t.width - 1, Math.max(0, Math.floor(uv.x * t.width)));
    const py = Math.min(t.height - 1, Math.max(0, Math.floor(uv.y * t.height)));
    const buf = new Uint16Array(4);
    this.renderer.readRenderTargetPixels(t, px, py, 1, 1, buf);
    return THREE.DataUtils.fromHalfFloat(buf[0]);
  }

  private swap(): void {
    this.current = 1 - this.current;
    this.uniform.value = this.targets[this.current].texture;
  }

  private draw(mat: THREE.Material, target: THREE.WebGLRenderTarget): void {
    const prev = this.renderer.getRenderTarget();
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
    this.renderer.setRenderTarget(prev);
  }
}

/** What a washable material needs to draw the foam (DirtLook.foam): set on every look of a level with soap. */
export interface FoamLook {
  /** The live foam (FoamMask.uniform); its value swaps every frame. */
  map: { value: THREE.Texture | null };
  /** STAGE_ID: what glows near the end of each stage. */
  stage: { value: number };
  /** The atlas's normals (w: whether a texel counts): soaping, only bare texels that count glow. */
  counts: { value: THREE.Texture | null };
}

/** A fresh foam look, all off until the foam mask and the atlas exist. */
export function foamLook(): FoamLook {
  return { map: { value: null }, stage: { value: STAGE_ID.soap }, counts: { value: null } };
}

/**
 * How the foam looks: soft white with a cool tint, packed bubbles in space (cells `bubble` meters apart) that each
 * catch the light, a touch of film's rainbow where they shine. `see`: how much dirt shows through foam that has only
 * just begun to show; `rough`: the bubbles' roughness; `height`: how far a bubble stands out, in meters.
 */
export const FOAM_LOOK = {
  color: [0.94, 0.955, 1.0] as const,
  film: [0.74, 0.79, 0.86] as const,
  bubble: 0.0065,
  see: 0.3,
  rough: 0.32,
  height: 0.0018,
};

// Uniforms and helpers of the foam on a surface. Names start f_ / uFoam, clear of the materials' own.
const FOAM_PARS = /* glsl */ `
uniform sampler2D uFoam;
uniform sampler2D uFoamCounts;
uniform float uFoamStage;
uniform float uFoamTime;
float f_hash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 f_hash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
// Packed bubbles: cells of a jittered grid in space, cut by the surface into rounds of many sizes. x: how far into its
// bubble the point is (0 on the film between two, about 0.5 in the middle of a big one); y: the bubble's own number.
vec2 f_bubbles(vec3 p) {
  vec3 i = floor(p);
  vec3 fr = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  vec3 id = i;
  for (int z = -1; z <= 1; z++) {
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec3 g = vec3(float(x), float(y), float(z));
        vec3 r = g + f_hash3(i + g) - fr;
        float d = dot(r, r);
        if (d < d1) { d2 = d1; d1 = d; id = i + g; }
        else if (d < d2) { d2 = d; }
      }
    }
  }
  return vec2(sqrt(d2) - sqrt(d1), f_hash(id + 3.7));
}
`;

/**
 * The foam over a surface's color, in color_fragment after the dirt (needs w_auv, w_col, w_left, wWet, w_aa and
 * uPattern of the dirt materials, and `vec3 w_foamP`, the point in meters the bubbles are laid in). It sets wFoam (how
 * much foam shows) and wFoamH (the bubbles' height, for the light). Soaping, the bare spots glow near the end; rinsing,
 * whatever is left, foam or dirt.
 */
export const FOAM_COLOR = /* glsl */ `
float w_foam = texture2D(uFoam, w_auv).r;
float w_flv = w_foam + (texture2D(uPattern, w_auv).b - 0.5) * ${f(FOAM.spread)};
float w_fcounts = step(0.75, texture2D(uFoamCounts, w_auv).a);
// The pixel's footprint in meters: bubbles smaller than a pixel melt into a soft white.
float w_fpx = length(dFdx(w_foamP)) + length(dFdy(w_foamP));
vec2 w_bub = f_bubbles(w_foamP / ${f(FOAM_LOOK.bubble)});
float w_fdetail = 1.0 - smoothstep(0.25, 0.9, w_fpx / ${f(FOAM_LOOK.bubble)});
// A bubble at the edge of the foam stays or goes whole: the edge is made of bubbles.
float w_fedge = w_flv + (w_bub.y - 0.5) * 0.12 * w_fdetail;
float wFoam = smoothstep(0.5 - w_aa, 0.5 + w_aa, w_fedge);
// Thin foam, just begun, lets a little of what is under it show; piled up it is thick and white.
float w_fthick = smoothstep(0.5, 1.3, w_flv);
float w_dome = smoothstep(0.0, 0.32, w_bub.x);
vec3 w_fcol = mix(vec3(${FOAM_LOOK.film.join(', ')}), vec3(${FOAM_LOOK.color.join(', ')}), mix(0.75, w_dome, w_fdetail));
w_fcol *= 0.94 + 0.1 * w_bub.y * w_fdetail;
w_col = mix(w_col, w_fcol, wFoam * mix(1.0 - ${f(FOAM_LOOK.see)}, 1.0, w_fthick));
w_left = uFoamStage < 0.5 ? w_left : uFoamStage < 1.5 ? w_fcounts * (1.0 - wFoam) : max(w_left, wFoam);
// Foam isn't a wet sheen: each bubble shines on its own (FOAM_NORMAL, FOAM_GLINTS).
wWet *= 1.0 - wFoam;
float wFoamH = wFoam * w_fdetail * (0.55 + 0.45 * w_fthick) * (0.35 + 0.65 * w_dome);
`;

// Each bubble a little dome: the sun lights its top and its foot sits in the film's shade (bump from wFoamH, in
// meters, as three's perturbNormalArb with unnormalized derivatives, so the slope is true at any distance).
const FOAM_NORMAL = /* glsl */ `
{
  vec3 f_sx = dFdx(-vViewPosition);
  vec3 f_sy = dFdy(-vViewPosition);
  float f_h = wFoamH * ${f(FOAM_LOOK.height)};
  vec2 f_dh = vec2(dFdx(f_h), dFdy(f_h));
  vec3 f_r1 = cross(f_sy, normal);
  vec3 f_r2 = cross(normal, f_sx);
  float f_det = dot(f_sx, f_r1);
  vec3 f_grad = sign(f_det) * (f_dh.x * f_r1 + f_dh.y * f_r2);
  vec3 f_n = normalize(abs(f_det) * normal - f_grad);
  normal = normalize(mix(normal, f_n, step(1e-14, abs(f_det)) * step(1e-6, wFoam)));
}
`;

// A few bubbles twinkle, slowly, each at its own pace, with a touch of film's rainbow.
const FOAM_GLINTS = /* glsl */ `
{
  float f_tw = pow(0.5 + 0.5 * sin(uFoamTime * (1.3 + 2.4 * fract(w_bub.y * 17.3)) + w_bub.y * 50.0), 10.0);
  float f_on = step(0.86, fract(w_bub.y * 7.31)) * smoothstep(0.16, 0.3, w_bub.x);
  vec3 f_iri = 0.75 + 0.25 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + w_bub.y * 3.0 + uFoamTime * 0.05));
  totalEmissiveRadiance += f_iri * (wFoam * f_on * f_tw * w_fdetail * 0.45);
}
`;

/**
 * Adds the foam to a dirt material's shader in onBeforeCompile: its uniforms, the bubbles' light and their glints, and
 * glossy bubbles. The color chunk (FOAM_COLOR) the material puts in its own color_fragment, under W_SOAP.
 */
export function patchFoamShader(shader: THREE.WebGLProgramParametersWithUniforms, foam: FoamLook, time: { value: number }): void {
  shader.uniforms.uFoam = foam.map;
  shader.uniforms.uFoamCounts = foam.counts;
  shader.uniforms.uFoamStage = foam.stage;
  shader.uniforms.uFoamTime = time;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\n' + FOAM_PARS)
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FOAM_NORMAL)
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + FOAM_GLINTS)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, ${f(FOAM_LOOK.rough)}, wFoam);`);
}
