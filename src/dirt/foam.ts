import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { ATLAS } from './atlas';
import { SPREAD_GLSL } from './glsl';
import { LEDGE, PASS, sprayInputs, type DirtMask, type DirtSurfaces, type SprayStamp } from './mask';
import { FOAM, STAGE_ID, type FoamStage } from './foamRules';

// The foam's GPU passes (FoamMask): laid and rinsed beside the dirt mask, measured, snapped, saved. Its rules are in
// foamRules.ts and its look on the surfaces in foamLook.ts; both are exported from here too.

export { FOAM, FOAM_LOW, foamShows, STAGE_ID, type FoamStage } from './foamRules';
export { FOAM_COLOR, FOAM_LOOK, foamLook, patchFoamShader, type FoamLook } from './foamLook';

/** A stamp of the rinse for the dirt mask: soap has loosened the dirt, so each pass is worth 1 + boost on it. */
export function rinseStamp(stamp: SprayStamp): SprayStamp {
  return { ...stamp, power: stamp.power * (1 + FOAM.boost) };
}

const f = (x: number) => x.toFixed(6);

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// One frame of foam: the foam gun lays it where its spot slides, a layer per pass; the water takes it off, and running
// water carries it down. Each texel takes only what its part's stage needs (uStages): foam where the part is soaping,
// water where it rinses or is done, so a spot over two parts at different stages leaves each where it is. G carries
// the texel's stage on to the surfaces (FOAM_COLOR). The spot's geometry is the dirt's (SPRAY_FRAG in mask.ts,
// spotWork there): keep them in step.
const FOAM_FRAG = /* glsl */ `
uniform sampler2D uPrev;
uniform sampler2D uMask;
uniform sampler2D uStages;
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
  float stage = texelFetch(uStages, t / ${ATLAS.block}, 0).r;
  bool soaping = stage > 0.5 && stage < 1.5;
  if (uStage < 1.5) {
    if (soaping) foam = min(foam + work * F_LAY, F_MAX);
  } else if (!soaping) {
    float running = max(texelFetch(uMask, t, 0).a - 1.0, 0.0);
    foam = max(foam - work * F_RINSE - running * F_RUNOFF * uDt, 0.0);
  }
  gl_FragColor = vec4(foam, stage, 0.0, 0.0);
}
`;

/** Foam's own GLSL rule for whether it shows: foamShows in TypeScript. */
const FOAMED_GLSL = /* glsl */ `
bool foamed(float foam, float pattern) {
  return foam + (pattern - 0.5) * ${f(FOAM.spread)} >= 0.5;
}
`;

// The progress readout while the level has foam (STATS in mask.ts, the same layout): one texel per 16×16 block, R the
// texels still to do, G the texels that count, B the amount still to take off. Each block counts by its part's stage
// (uStages): soaping, a texel is to do until foam shows on it, and its amount is the foam it still lacks; rinsing (or
// done), until neither foam nor dirt shows, and its amount is its dirt and its foam.
const MEASURE_FRAG = /* glsl */ `
uniform sampler2D uFoam;
uniform sampler2D uMask;
uniform sampler2D uNormal;
uniform sampler2D uPattern;
uniform sampler2D uStages;
${SPREAD_GLSL}
${FOAMED_GLSL}
void main() {
  float stage = texelFetch(uStages, ivec2(gl_FragCoord.xy), 0).r;
  bool soaping = stage > 0.5 && stage < 1.5;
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
      if (soaping) {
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

// The same foam everywhere: none for a fresh level, all of it for one that rinses from its start. Or (uStaged) by each
// block's stage: none where its part is soaping, all of it where its part rinses (or is done).
const FILL_FRAG = /* glsl */ `
uniform sampler2D uNormal;
uniform sampler2D uStages;
uniform float uValue;
uniform float uStaged;
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  float v = uValue;
  if (uStaged > 0.5) {
    float stage = texelFetch(uStages, t / ${ATLAS.block}, 0).r;
    v = stage > 0.5 && stage < 1.5 ? 0.0 : ${f(FOAM.full)};
  }
  gl_FragColor = vec4(texelFetch(uNormal, t, 0).w > 0.0 ? v : 0.0, texelFetch(uStages, t / ${ATLAS.block}, 0).r, 0.0, 0.0);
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
uniform sampler2D uStages;
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  gl_FragColor = vec4(texelFetch(uData, t, 0).r * ${f(FOAM.max)}, texelFetch(uStages, t / ${ATLAS.block}, 0).r, 0.0, 0.0);
}
`;
// The stages changed: the foam as it is, with each texel's new stage in G.
const RESTAGE_FRAG = /* glsl */ `
uniform sampler2D uPrev;
uniform sampler2D uStages;
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  gl_FragColor = vec4(texelFetch(uPrev, t, 0).r, texelFetch(uStages, t / ${ATLAS.block}, 0).r, 0.0, 0.0);
}
`;

const material = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });

/**
 * The foam on everything washable, in the dirt atlas next to the dirt mask: RGBA16F, R the foam, G the texel's stage
 * (STAGE_ID, for the surfaces; BA unused). Two targets take turns, as the dirt mask's do. The foam pass reads the dirt
 * mask's wetness, so update it after the mask.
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
  private readonly restageMat: THREE.ShaderMaterial;
  private readonly statsSize: { w: number; h: number };
  private readonly stats: THREE.WebGLRenderTarget;
  private readonly statsBuf: Float32Array;
  /**
   * Each atlas block's stage, STAGE_ID by its part (setStages): what the foam pass and the measurement do there. The
   * surfaces read it from the foam's G.
   */
  private readonly stages: THREE.DataTexture;
  private readonly stageData: Float32Array;
  /** Bumps whenever the stages change. */
  private stagesVersion = 0;
  /** The reading on its way, with the stages and the foam it saw (generation), so a stale one isn't reused. */
  private measuring: { stages: number; generation: number; reading: Promise<Float32Array> } | null = null;
  /** Bumps whenever the foam is replaced all at once (fill, importState). */
  private generation = 0;
  private blockPart: Int16Array | null = null;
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
    this.stageData = new Float32Array(this.statsSize.w * this.statsSize.h).fill(STAGE_ID.soap);
    this.stages = new THREE.DataTexture(this.stageData, this.statsSize.w, this.statsSize.h, THREE.RedFormat, THREE.FloatType);
    this.stages.minFilter = THREE.NearestFilter;
    this.stages.magFilter = THREE.NearestFilter;
    this.stages.needsUpdate = true;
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
      uStages: { value: this.stages },
    });
    this.measureMat = material(MEASURE_FRAG, {
      uFoam: { value: null },
      uMask: { value: null },
      uNormal: { value: surfaces.normal },
      uPattern: { value: surfaces.pattern },
      uStages: { value: this.stages },
    });
    this.snapMat = material(SNAP_FRAG, { uPrev: { value: null }, uParts: { value: null }, uNormal: { value: surfaces.normal }, uPart: { value: -1 }, uFill: { value: -1 } });
    this.fillMat = material(FILL_FRAG, { uNormal: { value: surfaces.normal }, uStages: { value: this.stages }, uValue: { value: 0 }, uStaged: { value: 0 } });
    this.packMat = material(PACK_FRAG, { uFoam: { value: null } });
    this.unpackMat = material(UNPACK_FRAG, { uData: { value: null }, uStages: { value: this.stages } });
    this.restageMat = material(RESTAGE_FRAG, { uPrev: { value: null }, uStages: { value: this.stages } });
  }

  /** The same foam on every texel of every surface: 0 for a fresh level. */
  fill(value: number): void {
    this.generation++;
    this.fillMat.uniforms.uValue.value = value;
    this.draw(this.fillMat, this.targets[1 - this.current]);
    this.swap();
  }

  /** The foam each part's stage starts from: none where its part is soaping, all of it where it rinses or is done. */
  fillStaged(): void {
    this.generation++;
    this.fillMat.uniforms.uStaged.value = 1;
    this.draw(this.fillMat, this.targets[1 - this.current]);
    this.fillMat.uniforms.uStaged.value = 0;
    this.swap();
  }

  /** Each part's stage, STAGE_ID by part (a block with no part counts as done). */
  setStages(byPart: readonly number[]): void {
    if (!this.blockPart) throw new Error('setParts() first');
    for (let b = 0; b < this.blockPart.length; b++) {
      const p = this.blockPart[b];
      this.stageData[b] = p >= 0 ? (byPart[p] ?? STAGE_ID.soap) : STAGE_ID.done;
    }
    this.stages.needsUpdate = true;
    this.stagesVersion++;
    this.restageMat.uniforms.uPrev.value = this.targets[this.current].texture;
    this.draw(this.restageMat, this.targets[1 - this.current]);
    this.swap();
  }

  /** The part at an atlas uv (−1: none). */
  partAt(uv: THREE.Vector2): number {
    if (!this.blockPart) return -1;
    const bx = Math.min(this.statsSize.w - 1, Math.max(0, Math.floor(uv.x * this.statsSize.w)));
    const by = Math.min(this.statsSize.h - 1, Math.max(0, Math.floor(uv.y * this.statsSize.h)));
    return this.blockPart[by * this.statsSize.w + bx];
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
   * The progress per atlas block, each by its part's stage, read back from the GPU (MEASURE_FRAG): [to do, counted,
   * amount, 0] per block, the layout of DirtMask.measure, so PartTracker reads it. While a reading is on its way, asking
   * again returns that reading; once the stages changed, or the foam was filled or put back, a new one follows it.
   */
  measure(): Promise<Float32Array> {
    const m = this.measuring;
    if (m) {
      if (m.stages === this.stagesVersion && m.generation === this.generation) return m.reading;
      return m.reading.catch(() => undefined).then(() => this.measure());
    }
    const u = this.measureMat.uniforms;
    u.uFoam.value = this.targets[this.current].texture;
    u.uMask.value = this.dirt.uniform.value;
    this.draw(this.measureMat, this.stats);
    const reading = this.renderer
      .readRenderTargetPixelsAsync(this.stats, 0, 0, this.statsSize.w, this.statsSize.h, this.statsBuf)
      .then((buf) => buf as Float32Array)
      .finally(() => {
        this.measuring = null;
      });
    this.measuring = { stages: this.stagesVersion, generation: this.generation, reading };
    return reading;
  }

  /** The part of each atlas block (−1: none), as for DirtMask.setParts: what snap() covers or clears. */
  setParts(blockPart: Int16Array): void {
    this.blockPart = blockPart;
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
    this.generation++;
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
