import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { WALL, wallHeight } from '../wall';
import { FLAKE_GLSL, NOISE_GLSL } from './glsl';
import { averageR } from '../progress';
import { SPRAY } from './stamp';

/** The wall's front face in meters. The mask covers exactly this rectangle. */
export const FACE = { W: WALL.W, H: wallHeight() };

/** One frame of spraying: the segment the spot swept, in face meters from the lower-left corner. */
export interface SprayStamp {
  a: THREE.Vector2;
  b: THREE.Vector2;
  dose: number;
  wet: boolean;
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Starting dirt: everywhere, heavier along the bottom (splash-back) and under the top (runoff).
const INIT_FRAG = /* glsl */ `
uniform vec2 uFace;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec2 p = vUv * uFace;
  float g = 0.86 + 0.08 * w_fbm(p * 9.0);
  g += 0.06 * (1.0 - smoothstep(0.04, 0.12, p.y));
  g += 0.04 * smoothstep(uFace.y - 0.06, uFace.y - 0.01, p.y);
  gl_FragColor = vec4(0.0, clamp(g, 0.82, 1.0), 0.0, 0.0);
}
`;

/** Wetness: how far around the spot the spray soaks the wall, and how long the wall takes to dry. */
export const WET = { radius: 0.075, dryTime: 9 };
/** Water running down from wet spots: speed in m/s and how fast a rivulet thins out per meter. */
export const DRIP = { speed: 0.08, fade: 5.8 };
/**
 * Runoff: where the spray pours more water than the wall holds, wetness climbs above 1 (up to 1 + max) and runs
 * down the lanes. Only that running water rinses grime off, so clean drip trails grow under carefully washed spots
 * and never under a quick wave. soak: runoff per unit of dose; drain: runoff per second that stops once the spray
 * moves on; rinse: grime per second that running water takes off, per unit of runoff.
 */
export const RUNOFF = { soak: 4, max: 2, drain: 2, rinse: 2 };
/** Seconds the spray pass keeps running after the last spray: the runoff drains, then the wall dries. */
export const SETTLE = WET.dryTime + RUNOFF.max / RUNOFF.drain + 1;

const OFF = new THREE.Vector2(-10, -10);

/** The spray pass's inputs for one frame. Shared with the CPU twin of the pass that the tests run. */
export function sprayInputs(dt: number, stamp: SprayStamp | null) {
  const drip = DRIP.speed * dt;
  return {
    a: stamp ? stamp.a : OFF,
    b: stamp ? stamp.b : OFF,
    dose: stamp ? stamp.dose : 0,
    wetOn: stamp?.wet ? 1 : 0,
    dry: dt / WET.dryTime,
    dripUv: drip / FACE.H,
    dripKeep: Math.exp(-DRIP.fade * drip),
    water: (stamp ? stamp.dose : 0) * RUNOFF.soak,
    drain: RUNOFF.drain * dt,
    rinse: RUNOFF.rinse * dt,
    wetMax: 1 + RUNOFF.max,
  };
}

// One frame: dirt comes off along the swept segment, strongest in the middle of the spot;
// the spray soaks a wider spot, water runs down in a few thin rivulets, and everything slowly dries.
const SPRAY_FRAG = /* glsl */ `
uniform sampler2D uPrev;
uniform vec2 uFace;
uniform vec2 uA;
uniform vec2 uB;
uniform float uRadius;
uniform float uDose;
uniform float uWetRadius;
uniform float uWetOn;
uniform float uDry;
uniform float uDripUv;
uniform float uDripKeep;
uniform float uWater;
uniform float uDrain;
uniform float uRinse;
uniform float uWetMax;
varying vec2 vUv;
${NOISE_GLSL}
float segDist(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-10), 0.0, 1.0);
  return length(p - a - ab * t);
}
void main() {
  vec4 m = texture2D(uPrev, vUv);
  vec2 p = vUv * uFace;
  float d = segDist(p, uA, uB);
  float k = 1.0 - smoothstep(0.2, 1.0, d / uRadius);
  m.rgb = max(m.rgb - uDose * k, 0.0);
  float above = texture2D(uPrev, vUv + vec2(0.0, uDripUv)).a;
  float lane = smoothstep(0.62, 0.82, w_noise(vec2(p.x * 160.0, 0.5)));
  float carried = above * uDripKeep * lane;
  // Only running water (wetness above 1) rinses grime off: clean drip trails grow under thoroughly washed spots,
  // never under a quick wave.
  m.rgb = max(m.rgb - max(carried - 1.0, 0.0) * uRinse, 0.0);
  // Runoff drains away where it was poured; water arriving from above keeps running. Below 1 the wall dries as before.
  float own = m.a > 1.0 ? max(m.a - uDrain, 1.0) : m.a;
  float wet = max(own, carried);
  if (wet <= 1.0) wet = max(wet - uDry, 0.0);
  // The spray wets its spot at once; where the wall is already soaked, the water it pours becomes runoff.
  float film = uWetOn * (1.0 - smoothstep(0.5, 1.0, d / uWetRadius));
  wet = max(wet, film);
  if (wet >= 1.0) wet = min(wet + film * uWater, uWetMax);
  m.a = wet;
  gl_FragColor = m;
}
`;

/**
 * The progress readout: each texel of a small target averages how much dirt shows in its block of the mask.
 * The target is 32-bit float: Firefox can't read half floats back and returns zeros.
 */
const STATS = { w: 64, h: 32 };

// Counts dirt exactly as the wall shader draws it (same flake threshold, hard edge), so "looks clean" means "counts as clean".
const MEASURE_FRAG = /* glsl */ `
uniform sampler2D uMask;
uniform vec2 uFace;
uniform ivec2 uBlock;
${NOISE_GLSL}
${FLAKE_GLSL}
void main() {
  ivec2 size = textureSize(uMask, 0);
  ivec2 origin = ivec2(gl_FragCoord.xy) * uBlock;
  float sum = 0.0;
  for (int y = 0; y < uBlock.y; y++) {
    for (int x = 0; x < uBlock.x; x++) {
      ivec2 tc = origin + ivec2(x, y);
      vec2 p = (vec2(tc) + 0.5) / vec2(size) * uFace;
      sum += dirtVisibility(texelFetch(uMask, tc, 0).g, p, 0.0);
    }
  }
  gl_FragColor = vec4(sum / float(uBlock.x * uBlock.y), 0.0, 0.0, 1.0);
}
`;

/**
 * The dirt on the wall's front face, living on the GPU.
 * RGBA16F: R mud, G grime, B moss, A wetness (m1 uses G and, later, A).
 * Two render targets take turns: each update reads one and writes the other.
 * One texture holds the whole state, so saving a half-washed wall later is a single readback.
 */
export class DirtMask {
  readonly uniform: { value: THREE.Texture };
  private readonly renderer: THREE.WebGLRenderer;
  private readonly targets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private current = 0;
  private readonly quad = new FullScreenQuad();
  private readonly initMat: THREE.ShaderMaterial;
  private readonly sprayMat: THREE.ShaderMaterial;
  /** Seconds until the last spray has dried and run off; the pass can rest after that. */
  private wetLeft = 0;
  private readonly stats: THREE.WebGLRenderTarget;
  private readonly statsBuf = new Float32Array(STATS.w * STATS.h * 4);
  private readonly measureMat: THREE.ShaderMaterial;
  private measuring: Promise<number> | null = null;

  constructor(renderer: THREE.WebGLRenderer, size = { w: 1024, h: 672 }) {
    this.renderer = renderer;
    const make = () =>
      new THREE.WebGLRenderTarget(size.w, size.h, {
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
    this.uniform = { value: this.targets[0].texture };
    this.initMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: INIT_FRAG,
      uniforms: { uFace: { value: new THREE.Vector2(FACE.W, FACE.H) } },
      depthTest: false,
      depthWrite: false,
    });
    this.sprayMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: SPRAY_FRAG,
      uniforms: {
        uPrev: { value: null },
        uFace: { value: new THREE.Vector2(FACE.W, FACE.H) },
        uA: { value: new THREE.Vector2() },
        uB: { value: new THREE.Vector2() },
        uRadius: { value: SPRAY.radius },
        uDose: { value: 0 },
        uWetRadius: { value: WET.radius },
        uWetOn: { value: 0 },
        uDry: { value: 0 },
        uDripUv: { value: 0 },
        uDripKeep: { value: 1 },
        uWater: { value: 0 },
        uDrain: { value: 0 },
        uRinse: { value: 0 },
        uWetMax: { value: 1 + RUNOFF.max },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.stats = new THREE.WebGLRenderTarget(STATS.w, STATS.h, {
      type: THREE.FloatType,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
    });
    this.measureMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: MEASURE_FRAG,
      uniforms: {
        uMask: { value: null },
        uFace: { value: new THREE.Vector2(FACE.W, FACE.H) },
        uBlock: { value: new THREE.Vector2(size.w / STATS.w, size.h / STATS.h) },
      },
      depthTest: false,
      depthWrite: false,
    });
  }

  /**
   * How much dirt still shows, 0–1, averaged over the whole face. Asynchronous: the GPU is never stalled,
   * and while a reading is on its way, asking again returns that same reading.
   */
  measure(): Promise<number> {
    if (this.measuring) return this.measuring;
    this.measureMat.uniforms.uMask.value = this.targets[this.current].texture;
    this.draw(this.measureMat, this.stats);
    this.measuring = this.renderer
      .readRenderTargetPixelsAsync(this.stats, 0, 0, STATS.w, STATS.h, this.statsBuf)
      .then((buf) => averageR(buf as Float32Array))
      .finally(() => {
        this.measuring = null;
      });
    return this.measuring;
  }

  /** Covers the whole face with fresh dirt. Also compiles the spray pass, so the first stroke doesn't stall. */
  reset(): void {
    this.draw(this.initMat, this.targets[this.current]);
    this.wetLeft = 0;
    this.update(0, { a: new THREE.Vector2(), b: new THREE.Vector2(), dose: 0, wet: false });
  }

  /** One frame: spraying (if there is a stamp), running water and drying. */
  update(dt: number, stamp: SprayStamp | null): void {
    if (stamp?.wet) this.wetLeft = SETTLE;
    if (!stamp && this.wetLeft <= 0) return;
    this.wetLeft -= dt;
    const src = this.targets[this.current];
    const dst = this.targets[1 - this.current];
    const u = this.sprayMat.uniforms;
    const s = sprayInputs(dt, stamp);
    u.uPrev.value = src.texture;
    u.uA.value.copy(s.a);
    u.uB.value.copy(s.b);
    u.uDose.value = s.dose;
    u.uWetOn.value = s.wetOn;
    u.uDry.value = s.dry;
    u.uDripUv.value = s.dripUv;
    u.uDripKeep.value = s.dripKeep;
    u.uWater.value = s.water;
    u.uDrain.value = s.drain;
    u.uRinse.value = s.rinse;
    u.uWetMax.value = s.wetMax;
    this.draw(this.sprayMat, dst);
    this.current = 1 - this.current;
    this.uniform.value = dst.texture;
  }

  /** The mask texel [mud, grime, moss, wet] at a point of the face, read back synchronously. Dev checks only: it stalls the GPU. */
  sample(x: number, y: number): number[] {
    const t = this.targets[this.current];
    const px = Math.min(t.width - 1, Math.max(0, Math.floor((x / FACE.W) * t.width)));
    const py = Math.min(t.height - 1, Math.max(0, Math.floor((y / FACE.H) * t.height)));
    const buf = new Uint16Array(4);
    this.renderer.readRenderTargetPixels(t, px, py, 1, 1, buf);
    return Array.from(buf, (h) => THREE.DataUtils.fromHalfFloat(h));
  }

  private draw(mat: THREE.Material, target: THREE.WebGLRenderTarget): void {
    const prev = this.renderer.getRenderTarget();
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
    this.renderer.setRenderTarget(prev);
  }
}
