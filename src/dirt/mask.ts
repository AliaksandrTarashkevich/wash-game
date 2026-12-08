import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { WALL, wallHeight } from '../wall';
import { TABLE } from '../props';
import { ATLAS } from './atlas';
import { NOISE_GLSL, SPREAD_GLSL, START_GLSL } from './glsl';
import type { SurfaceAtlas } from './surfaces';

/** The wall's front face in meters: the front patch of the wall frame spans it. */
export const FACE = { W: WALL.W, H: wallHeight() };

/** One frame of spraying: the segment the spot swept, on the table, and the way the water flew. */
export interface SprayStamp {
  /** Ends of the swept segment, in turntable space. */
  a: THREE.Vector3;
  b: THREE.Vector3;
  /** Direction the water travels, turntable space, unit length. */
  dir: THREE.Vector3;
  /** The frame the spot is on. */
  frame: number;
  dose: number;
  /** The nozzle's spot: radius in meters, `stretch` times wider across the stream; and how much harder than the fan it hits. */
  radius: number;
  stretch: number;
  power: number;
  wet: boolean;
}

/**
 * The three kinds of dirt, in the mask's R, G and B. tough: how hard a layer holds on (each frame the spray takes
 * dose × nozzle power / tough off it); rinse: whether running water takes it off too. Mud comes off at a touch,
 * grime takes some work, moss holds on.
 */
export const LAYERS = {
  mud: { tough: 0.35, rinse: 1 },
  grime: { tough: 1, rinse: 1 },
  moss: { tough: 4, rinse: 0 },
};
const ORDER = [LAYERS.mud, LAYERS.grime, LAYERS.moss];
/** Per channel R, G, B: how readily the spray takes each layer off, and running water. */
export const GIVE = ORDER.map((l) => 1 / l.tough);
export const RINSE = ORDER.map((l) => l.rinse / l.tough);
const vec3 = (v: number[]) => `vec3(${v.map((x) => x.toFixed(6)).join(', ')})`;

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Atlas texel of the fragment, its surface, and its patch. Needs uPos, uNormal, uBlocks. */
const TEXEL_GLSL = /* glsl */ `
uniform sampler2D uPos;
uniform sampler2D uNormal;
uniform sampler2D uBlocks;
int w_blockPatch(ivec2 t) {
  return int(texelFetch(uBlocks, t / ${ATLAS.block}, 0).r + 0.5);
}
`;

// Starting dirt (START_GLSL): mud along the foot, grime everywhere, moss where each frame grows it.
const INIT_FRAG = (glsl: string) => /* glsl */ `
uniform float uTableH;
${glsl}
${TEXEL_GLSL}
${NOISE_GLSL}
${START_GLSL}
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec4 nrm = texelFetch(uNormal, t, 0);
  if (nrm.w == 0.0) { gl_FragColor = vec4(0.0); return; }
  vec3 P = texelFetch(uPos, t, 0).xyz;
  int pi = w_blockPatch(t);
  vec4 S = uPS[pi];
  vec2 c = w_texelCoords(pi, vec2(t));
  vec2 p = c * S.xy + w_seed(pi);
  float h = P.y - uTableH;
  // On a side: meters under the frame's top, and to the nearer end of the face.
  float below = S.w > 0.5 ? (1.0 - c.y) * S.y : 1.0;
  float corner = min(c.x, 1.0 - c.x) * S.x;
  vec4 grow = uFMoss[int(uPF[pi] + 0.5)];
  // Moss grows on tops (the top patches), not on every brick's rounded upper edge.
  float mossUp = S.w > 0.5 ? 0.0 : nrm.y;
  gl_FragColor = vec4(startMud(h, nrm.y, p), startGrime(h, below, p), startMoss(h, mossUp, below, corner, p, grow), 0.0);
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

const OFF = new THREE.Vector3(100, 100, 100);
const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);

/** Level and square to the stream: the direction a fan nozzle spreads its spot along. */
function acrossStream(dir: THREE.Vector3): THREE.Vector3 {
  const a = new THREE.Vector3().crossVectors(dir, UP);
  return a.lengthSq() < 1e-6 ? X.clone() : a.normalize();
}

/** The spray pass's inputs for one frame. Shared with the CPU twin of the pass that the tests run. */
export function sprayInputs(dt: number, stamp: SprayStamp | null) {
  const drip = DRIP.speed * dt;
  return {
    a: stamp ? stamp.a : OFF,
    b: stamp ? stamp.b : OFF,
    dir: stamp ? stamp.dir : DOWN,
    dose: stamp ? stamp.dose : 0,
    radius: stamp ? stamp.radius : 1,
    stretch: stamp ? stamp.stretch : 1,
    across: acrossStream(stamp ? stamp.dir : DOWN),
    power: stamp ? stamp.power : 0,
    wetOn: stamp?.wet ? 1 : 0,
    dry: dt / WET.dryTime,
    /** Meters the running water travels this frame. */
    drip,
    dripKeep: Math.exp(-DRIP.fade * drip),
    water: (stamp ? stamp.dose : 0) * RUNOFF.soak,
    drain: RUNOFF.drain * dt,
    rinse: RUNOFF.rinse * dt,
    wetMax: 1 + RUNOFF.max,
  };
}

/** How squarely the water meets a surface, from the cosine between the surface normal and the incoming water. */
export const facing = (cos: number) => smoothstep(0, 0.35, cos);
/** Water soaks only surfaces that face the spray at all. */
export const soaking = (cos: number) => smoothstep(-0.05, 0.15, cos);

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// One frame: dirt comes off along the swept segment, strongest in the middle of the spot and on surfaces that face
// the water, each layer as readily as its toughness allows; the spray soaks a wider spot, water runs down the side
// faces in a few thin rivulets and rinses off what isn't moss, everything dries.
const SPRAY_FRAG = (glsl: string) => /* glsl */ `
uniform sampler2D uPrev;
uniform vec3 uA;
uniform vec3 uB;
uniform vec3 uDir;
uniform float uRadius;
uniform float uDose;
uniform float uPower;
uniform vec3 uAcross;
uniform float uStretch;
const vec3 W_GIVE = ${vec3(GIVE)};
const vec3 W_RINSE = ${vec3(RINSE)};
uniform float uWetRadius;
uniform float uWetOn;
uniform float uDry;
uniform float uDrip;
uniform float uDripKeep;
uniform float uWater;
uniform float uDrain;
uniform float uRinse;
uniform float uWetMax;
${glsl}
${TEXEL_GLSL}
${NOISE_GLSL}
// From p to the swept segment: d is the offset, round; spot is the same distance with the part across the stream
// shrunk by the nozzle's stretch, so a fan's spot reaches stretch times farther sideways.
void segOffset(vec3 p, vec3 a, vec3 b, out float d, out float spot) {
  vec3 ab = b - a;
  float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-10), 0.0, 1.0);
  vec3 o = p - a - ab * t;
  float side = dot(o, uAcross);
  d = length(o);
  spot = sqrt(max(d * d - side * side * (1.0 - 1.0 / (uStretch * uStretch)), 0.0));
}
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec4 nrm = texelFetch(uNormal, t, 0);
  if (nrm.w == 0.0) { gl_FragColor = vec4(0.0); return; }
  vec4 m = texelFetch(uPrev, t, 0);
  vec3 P = texelFetch(uPos, t, 0).xyz;
  int pi = w_blockPatch(t);
  vec4 S = uPS[pi];
  float cosIn = dot(nrm.xyz, -uDir);
  float d;
  float spot;
  segOffset(P, uA, uB, d, spot);
  float k = (1.0 - smoothstep(0.2, 1.0, spot / uRadius)) * smoothstep(0.0, 0.35, cosIn);
  m.rgb = max(m.rgb - uDose * uPower * k * W_GIVE, 0.0);
  // Water arriving from the texel above (side faces only), along a few lanes.
  vec2 up = (vec2(t) + 0.5 + vec2(0.0, uDrip / S.z)) / W_ATLAS;
  up.y = min(up.y, uPR[pi].w - 0.5 / W_ATLAS.y);
  float above = texture2D(uPrev, up).a * S.w;
  vec2 p = w_texelCoords(pi, vec2(t)) * S.xy + w_seed(pi);
  float lane = smoothstep(0.62, 0.82, w_noise(vec2(p.x * 160.0, 0.5)));
  float carried = above * uDripKeep * lane;
  // Only running water (wetness above 1) rinses dirt off: clean drip trails grow under thoroughly washed spots,
  // never under a quick wave. Moss stays put.
  m.rgb = max(m.rgb - max(carried - 1.0, 0.0) * uRinse * W_RINSE, 0.0);
  // Runoff drains away where it was poured; water arriving from above keeps running. Below 1 the surface dries.
  float own = m.a > 1.0 ? max(m.a - uDrain, 1.0) : m.a;
  float wet = max(own, carried);
  if (wet <= 1.0) wet = max(wet - uDry, 0.0);
  // The spray wets its spot at once; where the surface is already soaked, the water it pours becomes runoff.
  float film = uWetOn * (1.0 - smoothstep(0.5, 1.0, d / uWetRadius)) * smoothstep(-0.05, 0.15, cosIn);
  wet = max(wet, film);
  if (wet >= 1.0) wet = min(wet + film * uWater, uWetMax);
  m.a = wet;
  gl_FragColor = m;
}
`;

/**
 * The progress readout: one texel per 16×16 block of the atlas, each block inside one patch.
 * R: texels that show dirt, G: texels that count, B: all three layers summed over them.
 * The target is 32-bit float: Firefox can't read half floats back and returns zeros.
 */
export const STATS = { w: ATLAS.W / ATLAS.block, h: ATLAS.H / ATLAS.block };

// Counts dirt exactly as the surface shader draws it (each layer's pattern threshold, hard edge), so "looks clean"
// means "counts as clean": a texel is dirty while any layer shows. The patterns were stored with the surfaces.
const MEASURE_FRAG = /* glsl */ `
uniform sampler2D uMask;
uniform sampler2D uNormal;
uniform sampler2D uPattern;
${SPREAD_GLSL}
void main() {
  ivec2 origin = ivec2(gl_FragCoord.xy) * ${ATLAS.block};
  float dirty = 0.0;
  float used = 0.0;
  float amount = 0.0;
  for (int y = 0; y < ${ATLAS.block}; y++) {
    for (int x = 0; x < ${ATLAS.block}; x++) {
      ivec2 tc = origin + ivec2(x, y);
      if (texelFetch(uNormal, tc, 0).w < 0.75) continue;
      vec3 m = texelFetch(uMask, tc, 0).rgb;
      vec3 lv = layerLevels(m, texelFetch(uPattern, tc, 0).rgb);
      used += 1.0;
      amount += m.r + m.g + m.b;
      dirty += step(0.5, max(lv.r, max(lv.g, lv.b)));
    }
  }
  gl_FragColor = vec4(dirty, used, amount, 0.0);
}
`;

/** How wet a part looks the moment it snaps clean: a light sheen that dries off like a fresh wash. */
export const SNAP_SHEEN = 0.35;

// A part comes clean all at once: every layer goes from its blocks, and the surface glistens a little.
const SNAP_FRAG = /* glsl */ `
uniform sampler2D uPrev;
uniform sampler2D uParts;
uniform float uPart;
uniform float uSheen;
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec4 m = texelFetch(uPrev, t, 0);
  if (abs(texelFetch(uParts, t / ${ATLAS.block}, 0).r - uPart) < 0.5) m = vec4(0.0, 0.0, 0.0, max(m.a, uSheen));
  gl_FragColor = m;
}
`;

/**
 * The dirt on everything washable, living on the GPU in the dirt atlas.
 * RGBA16F: R mud, G grime, B moss, A wetness.
 * Two render targets take turns: each update reads one and writes the other.
 * One texture holds the whole state, so saving a half-washed level is a single readback.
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
  private measuring: Promise<Float32Array> | null = null;
  private readonly snapMat: THREE.ShaderMaterial;
  private partsTex: THREE.DataTexture | null = null;

  /** `uniform` is the object the surface materials read the mask from; its value swaps every update. */
  constructor(renderer: THREE.WebGLRenderer, surfaces: SurfaceAtlas, uniform: { value: THREE.Texture | null } = { value: null }) {
    this.renderer = renderer;
    const make = () =>
      new THREE.WebGLRenderTarget(ATLAS.W, ATLAS.H, {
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
    const glsl = surfaces.glsl();
    const surfaceUniforms = () => ({
      ...surfaces.uniforms,
      uPos: { value: surfaces.position },
      uNormal: { value: surfaces.normal },
      uBlocks: { value: surfaces.blocks },
    });
    this.initMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: INIT_FRAG(glsl),
      uniforms: { ...surfaceUniforms(), uTableH: { value: TABLE.H } },
      depthTest: false,
      depthWrite: false,
    });
    this.sprayMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: SPRAY_FRAG(glsl),
      uniforms: {
        ...surfaceUniforms(),
        uPrev: { value: null },
        uA: { value: new THREE.Vector3() },
        uB: { value: new THREE.Vector3() },
        uDir: { value: new THREE.Vector3(0, -1, 0) },
        uRadius: { value: 1 },
        uDose: { value: 0 },
        uPower: { value: 0 },
        uAcross: { value: new THREE.Vector3(1, 0, 0) },
        uStretch: { value: 1 },
        uWetRadius: { value: WET.radius },
        uWetOn: { value: 0 },
        uDry: { value: 0 },
        uDrip: { value: 0 },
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
      uniforms: { uMask: { value: null }, uNormal: { value: surfaces.normal }, uPattern: { value: surfaces.pattern } },
      depthTest: false,
      depthWrite: false,
    });
    this.snapMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: SNAP_FRAG,
      uniforms: { uPrev: { value: null }, uParts: { value: null }, uPart: { value: -1 }, uSheen: { value: SNAP_SHEEN } },
      depthTest: false,
      depthWrite: false,
    });
  }

  /** The part of each atlas block (−1: none), as blockParts gives it: what snap() clears. */
  setParts(blockPart: Int16Array): void {
    this.partsTex?.dispose();
    const t = new THREE.DataTexture(Float32Array.from(blockPart), STATS.w, STATS.h, THREE.RedFormat, THREE.FloatType);
    t.minFilter = THREE.NearestFilter;
    t.magFilter = THREE.NearestFilter;
    t.needsUpdate = true;
    this.partsTex = t;
    this.snapMat.uniforms.uParts.value = t;
  }

  /** Takes the last of the dirt off a part at once (it is almost clean by then); the spray pass dries its sheen after. */
  snap(part: number): void {
    if (!this.partsTex) throw new Error('setParts() first');
    const src = this.targets[this.current];
    const dst = this.targets[1 - this.current];
    this.snapMat.uniforms.uPrev.value = src.texture;
    this.snapMat.uniforms.uPart.value = part;
    this.draw(this.snapMat, dst);
    this.current = 1 - this.current;
    this.uniform.value = dst.texture;
    this.wetLeft = Math.max(this.wetLeft, SETTLE);
  }

  /**
   * Dirt per atlas block, read back from the GPU: STATS.w × STATS.h texels of [dirty, counted, amount, 0], row by
   * row from the atlas's bottom. Asynchronous: the GPU is never stalled, and while a reading is on its way, asking
   * again returns that same reading. The buffer is reused by the next reading.
   */
  measure(): Promise<Float32Array> {
    if (this.measuring) return this.measuring;
    this.measureMat.uniforms.uMask.value = this.targets[this.current].texture;
    this.draw(this.measureMat, this.stats);
    this.measuring = this.renderer
      .readRenderTargetPixelsAsync(this.stats, 0, 0, STATS.w, STATS.h, this.statsBuf)
      .then((buf) => buf as Float32Array)
      .finally(() => {
        this.measuring = null;
      });
    return this.measuring;
  }

  /** Covers everything with fresh dirt. Also compiles the spray pass, so the first stroke doesn't stall. */
  reset(): void {
    this.draw(this.initMat, this.targets[this.current]);
    this.wetLeft = 0;
    this.update(0, { a: OFF.clone(), b: OFF.clone(), dir: DOWN.clone(), frame: 0, dose: 0, radius: 1, stretch: 1, power: 0, wet: false });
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
    u.uDir.value.copy(s.dir);
    u.uDose.value = s.dose;
    u.uRadius.value = s.radius;
    u.uPower.value = s.power;
    u.uAcross.value.copy(s.across);
    u.uStretch.value = s.stretch;
    u.uWetOn.value = s.wetOn;
    u.uDry.value = s.dry;
    u.uDrip.value = s.drip;
    u.uDripKeep.value = s.dripKeep;
    u.uWater.value = s.water;
    u.uDrain.value = s.drain;
    u.uRinse.value = s.rinse;
    u.uWetMax.value = s.wetMax;
    this.draw(this.sprayMat, dst);
    this.current = 1 - this.current;
    this.uniform.value = dst.texture;
  }

  /** The mask texel [mud, grime, moss, wet] at an atlas uv, read back synchronously. Dev checks only: it stalls the GPU. */
  sample(uv: THREE.Vector2): number[] {
    const t = this.targets[this.current];
    const px = Math.min(t.width - 1, Math.max(0, Math.floor(uv.x * t.width)));
    const py = Math.min(t.height - 1, Math.max(0, Math.floor(uv.y * t.height)));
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
