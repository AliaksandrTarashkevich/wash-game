import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { WALL, wallHeight } from '../wall';
import { TABLE } from '../props';
import { ATLAS } from './atlas';
import { NOISE_GLSL, SPREAD, SPREAD_GLSL, START_GLSL } from './glsl';
import { FEEL } from '../feel';
import { NOZZLES } from '../spray/nozzles';

/**
 * What the mask passes need from a dirt atlas: its size, where every texel sits (position, normal + whether it counts,
 * the layer patterns), the patch or part of each block, and the tables its GLSL reads. SurfaceAtlas (boxes, level 1)
 * and MeshAtlas (a mesh's own unwrap) both are one.
 */
export interface DirtSurfaces {
  readonly width: number;
  readonly height: number;
  readonly position: THREE.Texture;
  readonly normal: THREE.Texture;
  readonly pattern: THREE.Texture;
  /** The patch or part of each 16×16 block, R32F, one texel per block. */
  readonly blocks: THREE.Texture;
  readonly uniforms: Record<string, THREE.IUniform>;
  glsl(): string;
  /** Water runs down the side patches: only box atlases know which way is down. */
  readonly drips: boolean;
}

/** Options for a DirtMask. start: GLSL defining `vec3 startDirt(ivec2 t, vec4 pos, vec4 nrm)`, the dirt a texel starts with (mud, grime, moss); without it, level 1's rules for box patches. */
export interface DirtMaskOptions {
  start?: string;
}

/** The wall's front face in meters: the front patch of the wall frame spans it. */
export const FACE = { W: WALL.W, H: wallHeight() };

/** One frame of spraying: the segment the spot slid along, on the table, and the way the water flew. */
export interface SprayStamp {
  /** Ends of the slide, in turntable space. */
  a: THREE.Vector3;
  b: THREE.Vector3;
  /** Direction the water travels, turntable space, unit length. */
  dir: THREE.Vector3;
  /** The frame the spot is on. */
  frame: number;
  /**
   * The nozzle's spot in the plane square to the stream, in meters: half its width across the stream and half its
   * height along the fan, which stands upright. Round: a round spot of radius half[0].
   */
  half: [number, number];
  round: boolean;
  /** How many passes each of its passes is worth. */
  power: number;
  wet: boolean;
}

/**
 * How the spray works dirt off, counted in passes. Each time the spot sweeps right across a texel is one pass, however
 * fast, unless the spot crosses it in under fast[1] seconds: then the pass counts for less, and under fast[0] for
 * nothing. For the fan's strip that is a sweep faster than FEEL.swipe m/s (4 unless the address says otherwise, about
 * 2000 px a second on screen), and twice that. Holding the spot on a texel is worth `hold` passes a second. The
 * nozzle's power multiplies both. A texel more than `depth` meters in front of or behind the spot, along the stream,
 * is out of its reach.
 */
const FAN_W = NOZZLES.fan25.spot.w;
export const PASS = { hold: 3, fast: [FAN_W / (2 * FEEL.swipe), FAN_W / FEEL.swipe] as const, depth: 0.06 };

/**
 * The three kinds of dirt, in the mask's R, G and B. They lie moss on top, then mud, then grime, and come off in that
 * order, a layer at a time. passes: passes of the fan it takes to clear a full layer (FEEL); rinse: whether running
 * water takes it off too. Unless the address says otherwise, mud and grime each come off in one pass, moss in two.
 */
export const LAYERS = {
  mud: { passes: FEEL.mud, rinse: 1 },
  grime: { passes: FEEL.grime, rinse: 1 },
  moss: { passes: FEEL.moss, rinse: 0 },
};
const ORDER = [LAYERS.mud, LAYERS.grime, LAYERS.moss];
const SPREADS = [SPREAD.mud, SPREAD.grime, SPREAD.moss];
/** Per channel R, G, B: the amount under which a layer shows nowhere, whatever its pattern. */
export const LOW = SPREADS.map((s) => 0.5 - s / 2);
/** Per channel: passes per unit of a layer above LOW, so that a full layer takes `passes`. */
export const COST = ORDER.map((l, i) => l.passes / (1 - LOW[i]));
/** Per channel: how readily running water takes a layer off. */
export const RINSE = ORDER.map((l) => l.rinse / l.passes);
const vec3 = (v: number[]) => `vec3(${v.map((x) => x.toFixed(6)).join(', ')})`;
const float = (x: number) => x.toFixed(6);

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * The mask's second attachment, for the end of the level: R the wash time (DirtMask.washTime) at which the texel came
 * clean, −1 while any dirt shows; GBA the dirt it started with (mud, grime, moss). Every pass that writes the mask
 * writes it too.
 */
const REPLAY_OUT = /* glsl */ `
layout(location = 1) out highp vec4 oReplay;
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

// Starting dirt (START_GLSL): mud along the foot, grime everywhere, moss where each frame grows it. The replay
// attachment keeps a copy of it, and no clean time yet.
const INIT_FRAG = (glsl: string) => /* glsl */ `
uniform float uTableH;
${REPLAY_OUT}
${glsl}
${TEXEL_GLSL}
${NOISE_GLSL}
${START_GLSL}
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec4 nrm = texelFetch(uNormal, t, 0);
  if (nrm.w == 0.0) { gl_FragColor = vec4(0.0); oReplay = vec4(-1.0, 0.0, 0.0, 0.0); return; }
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
  oReplay = vec4(-1.0, gl_FragColor.rgb);
}
`;

// Starting dirt by a level's own rules (DirtMaskOptions.start), for atlases that aren't boxes. startDirt gets the
// texel, its position (w: whatever the atlas keeps there) and its normal (w: whether it counts).
const INIT_CUSTOM_FRAG = (glsl: string, start: string) => /* glsl */ `
uniform float uTableH;
uniform sampler2D uPattern;
${REPLAY_OUT}
${glsl}
${TEXEL_GLSL}
${NOISE_GLSL}
${start}
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec4 nrm = texelFetch(uNormal, t, 0);
  if (nrm.w == 0.0) { gl_FragColor = vec4(0.0); oReplay = vec4(-1.0, 0.0, 0.0, 0.0); return; }
  gl_FragColor = vec4(startDirt(t, texelFetch(uPos, t, 0), nrm), 0.0);
  oReplay = vec4(-1.0, gl_FragColor.rgb);
}
`;

/** Wetness: how far past the spot's edge the spray soaks the wall at once, and how long the wall takes to dry. */
export const WET = { margin: 0.02, dryTime: 9 };
/** Water running down from wet spots: speed in m/s and how fast a rivulet thins out per meter. */
export const DRIP = { speed: 0.08, fade: 5.8 };
/**
 * Runoff: where the spray pours more water than the wall holds, wetness climbs above 1 (up to 1 + max) and runs
 * down the lanes. Only that running water rinses grime off, so clean drip trails grow under slowly washed spots
 * and never under a quick wave. pour: runoff per second under the spot; drain: runoff per second that stops once the
 * spray moves on; rinse: grime per second that running water takes off, per unit of runoff.
 */
export const RUNOFF = { pour: 16, max: 2, drain: 2, rinse: 2 };
/** Seconds the spray pass keeps running after the last spray: the runoff drains, then the wall dries. */
export const SETTLE = WET.dryTime + RUNOFF.max / RUNOFF.drain + 1;

const OFF = new THREE.Vector3(100, 100, 100);
const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);

/** Level and square to the stream: the width of the fan's strip. */
function acrossStream(dir: THREE.Vector3): THREE.Vector3 {
  const a = new THREE.Vector3().crossVectors(dir, UP);
  return a.lengthSq() < 1e-6 ? X.clone() : a.normalize();
}

/** The spray pass's inputs for one frame. Shared with the CPU twin of the pass that the tests run. */
export function sprayInputs(dt: number, stamp: SprayStamp | null) {
  const drip = DRIP.speed * dt;
  const dir = stamp ? stamp.dir : DOWN;
  const across = acrossStream(dir);
  return {
    a: stamp ? stamp.a : OFF,
    b: stamp ? stamp.b : OFF,
    dir,
    across,
    /** Square to the stream and as upright as it can be: the fan's strip stands along it. */
    spread: new THREE.Vector3().crossVectors(across, dir).normalize(),
    half: stamp ? stamp.half : ([0, 0] as [number, number]),
    round: stamp?.round ?? false,
    power: stamp ? stamp.power : 0,
    dt,
    wetOn: stamp?.wet ? 1 : 0,
    dry: dt / WET.dryTime,
    /** Meters the running water travels this frame. */
    drip,
    dripKeep: Math.exp(-DRIP.fade * drip),
    drain: RUNOFF.drain * dt,
    rinse: RUNOFF.rinse * dt,
    wetMax: 1 + RUNOFF.max,
  };
}

/** How squarely the water meets a surface, from the cosine between the surface normal and the incoming water. */
export const facing = (cos: number) => smoothstep(0, 0.35, cos);
/** How much of a texel's downward lean the stream heeds (sprayNormal). */
export const LEDGE = 0.15;
/**
 * The normal the stream judges a texel by. A brick's rounded lower edge faces down, away from a stream that always
 * comes from above: taken literally, it would never wash and would stay a thin dirty line under every course. Water
 * splashes onto it, so only LEDGE of its downward lean counts and it washes with its face; a surface facing straight
 * down stays out of reach. GLSL twin in SPRAY_FRAG.
 */
export function sprayNormal(n: THREE.Vector3): THREE.Vector3 {
  return new THREE.Vector3(n.x, n.y < 0 ? n.y * LEDGE : n.y, n.z).normalize();
}
/** Water soaks only surfaces that face the spray at all. */
export const soaking = (cos: number) => smoothstep(-0.05, 0.15, cos);
/** Whether a texel is within the spot's reach along the stream, from its distance in front of or behind the slide. */
export const reaching = (depth: number) => 1 - smoothstep(PASS.depth, PASS.depth + 0.02, depth);

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * The spot's work on one texel this frame: spotWork in SPRAY_FRAG. The spot slides by (mx, my) in the plane square to
 * the stream; (qx, qy) is the texel from where the slide starts, in that plane. Returns the share of a whole pass the
 * spot made over the texel, counted down when it crossed too quickly (PASS.fast); inside[0] gets the seconds the
 * texel spent under the spot. Summed over a stroke, a texel the spot sweeps right across gets exactly one pass.
 */
export function spotWork(qx: number, qy: number, mx: number, my: number, half: readonly [number, number], round: boolean, dt: number, inside: number[]): number {
  inside[0] = 0;
  const len = Math.hypot(mx, my);
  if (len < 1e-6) {
    const under = round ? qx * qx + qy * qy <= half[0] * half[0] : Math.abs(qx) <= half[0] && Math.abs(qy) <= half[1];
    if (under) inside[0] = dt;
    return 0;
  }
  const ux = mx / len;
  const uy = my / len;
  // The stretch of the slide, s0..s1 (meters from its start, along it), over which the texel is under the spot.
  let s0 = -1e9;
  let s1 = 1e9;
  if (round) {
    const t = qx * ux + qy * uy;
    const d2 = qx * qx + qy * qy - t * t;
    const r2 = half[0] * half[0];
    if (d2 >= r2) return 0;
    const w = Math.sqrt(r2 - d2);
    s0 = t - w;
    s1 = t + w;
  } else {
    if (Math.abs(ux) < 1e-6) {
      if (Math.abs(qx) > half[0]) return 0;
    } else {
      const lo = (qx - half[0]) / ux;
      const hi = (qx + half[0]) / ux;
      s0 = Math.max(s0, Math.min(lo, hi));
      s1 = Math.min(s1, Math.max(lo, hi));
    }
    if (Math.abs(uy) < 1e-6) {
      if (Math.abs(qy) > half[1]) return 0;
    } else {
      const lo = (qy - half[1]) / uy;
      const hi = (qy + half[1]) / uy;
      s0 = Math.max(s0, Math.min(lo, hi));
      s1 = Math.min(s1, Math.max(lo, hi));
    }
    if (s1 <= s0) return 0;
  }
  const e = Math.max(Math.min(s1, len) - Math.max(s0, 0), 0);
  if (e <= 0) return 0;
  const c = s1 - s0;
  inside[0] = (dt * e) / len;
  return (e / c) * smoothstep(PASS.fast[0], PASS.fast[1], (c * dt) / len);
}

/** The wet film: 1 under the spot slid along (mx, my), fading out WET.margin past its edge. GLSL: in SPRAY_FRAG. */
export function wetFilm(qx: number, qy: number, mx: number, my: number, half: readonly [number, number], round: boolean): number {
  const mm = mx * mx + my * my;
  const t = mm > 1e-12 ? Math.min(1, Math.max(0, (qx * mx + qy * my) / mm)) : 0;
  const ox = Math.abs(qx - mx * t);
  const oy = Math.abs(qy - my * t);
  if (round) return 1 - smoothstep(half[0], half[0] + WET.margin, Math.hypot(ox, oy));
  return (1 - smoothstep(half[0], half[0] + WET.margin, ox)) * (1 - smoothstep(half[1], half[1] + WET.margin, oy));
}

const PEEL = [2, 0, 1];
/**
 * Takes `work` passes' worth off a texel's layers, d[k] mud, d[k + 1] grime, d[k + 2] moss: from the top, moss, then
 * mud, then grime. The last of a layer, too little to show, goes with it. GLSL: peel in SPRAY_FRAG.
 */
export function peel(d: { [i: number]: number }, k: number, work: number): void {
  if (work <= 0) return;
  for (const l of PEEL) {
    const amount = d[k + l];
    if (amount <= 0) continue;
    const need = Math.max(amount - LOW[l], 0) * COST[l];
    if (work < need) {
      d[k + l] = amount - work / COST[l];
      return;
    }
    d[k + l] = 0;
    work -= need;
  }
}

// One frame: the spot slides over the surfaces and takes dirt off a layer at a time, a layer per pass, on whatever
// faces the water; the spray soaks the spot and a narrow margin at once, water runs down the side faces in a few thin
// rivulets and rinses off what isn't moss, everything dries.
const SPRAY_FRAG = (glsl: string) => /* glsl */ `
uniform sampler2D uPrev;
uniform sampler2D uPrevReplay;
uniform sampler2D uPattern;
uniform float uWashTime;
${REPLAY_OUT}
uniform vec3 uA;
uniform vec3 uB;
uniform vec3 uDir;
uniform vec3 uAcross;
uniform vec3 uSpread;
uniform vec2 uHalf;
uniform float uRound;
uniform float uPower;
uniform float uDt;
const float W_HOLD = ${float(PASS.hold)};
const vec2 W_FAST = vec2(${float(PASS.fast[0])}, ${float(PASS.fast[1])});
const float W_DEPTH = ${float(PASS.depth)};
const vec3 W_LOW = ${vec3(LOW)};
const vec3 W_COST = ${vec3(COST)};
const vec3 W_RINSE = ${vec3(RINSE)};
const float W_MARGIN = ${float(WET.margin)};
const float W_POUR = ${float(RUNOFF.pour)};
uniform float uWetOn;
uniform float uDry;
uniform float uDrip;
uniform float uDripKeep;
uniform float uDrain;
uniform float uRinse;
uniform float uWetMax;
${glsl}
${TEXEL_GLSL}
${NOISE_GLSL}
${SPREAD_GLSL}
// The spot's work on this texel this frame (spotWork in mask.ts): q is the texel from where the slide starts and mv the
// slide, both in the plane square to the stream. Returns the share of a whole pass the spot made over the texel,
// counted down when it crossed too quickly; inside gets the seconds the texel spent under the spot.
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
// One layer gives up to work passes' worth; the last of it, too little to show, goes with it. Returns what's left.
float peelLayer(inout float amount, float work, float cost, float low) {
  if (amount <= 0.0 || work <= 0.0) return work;
  float need = max(amount - low, 0.0) * cost;
  if (work < need) {
    amount -= work / cost;
    return 0.0;
  }
  amount = 0.0;
  return work - need;
}
// From the top: moss, then mud, then grime (peel in mask.ts).
vec3 peel(vec3 d, float work) {
  float mud = d.r;
  float grime = d.g;
  float moss = d.b;
  work = peelLayer(moss, work, W_COST.b, W_LOW.b);
  work = peelLayer(mud, work, W_COST.r, W_LOW.r);
  peelLayer(grime, work, W_COST.g, W_LOW.g);
  return vec3(mud, grime, moss);
}
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec4 nrm = texelFetch(uNormal, t, 0);
  if (nrm.w == 0.0) { gl_FragColor = vec4(0.0); oReplay = vec4(-1.0, 0.0, 0.0, 0.0); return; }
  vec4 m = texelFetch(uPrev, t, 0);
  vec3 P = texelFetch(uPos, t, 0).xyz;
  // sprayNormal: a rounded lower edge washes with its face.
  vec3 w_n = nrm.xyz;
  if (w_n.y < 0.0) w_n.y *= ${float(LEDGE)};
  float cosIn = dot(normalize(w_n), -uDir);
  // The texel from the spot: in the plane square to the stream, and in front of or behind it along the stream.
  vec3 o = P - uA;
  vec3 slide = uB - uA;
  vec2 q = vec2(dot(o, uAcross), dot(o, uSpread));
  vec2 mv = vec2(dot(slide, uAcross), dot(slide, uSpread));
  float depth = abs(dot(P - 0.5 * (uA + uB), uDir)) - 0.5 * abs(dot(slide, uDir));
  float reach = 1.0 - smoothstep(W_DEPTH, W_DEPTH + 0.02, depth);
  float inside;
  float pass = spotWork(q, mv, inside);
  m.rgb = peel(m.rgb, uPower * reach * smoothstep(0.0, 0.35, cosIn) * (pass + W_HOLD * inside));
  float carried = 0.0;
#ifdef W_DRIPS
  // Water arriving from the texel above (side faces only), along a few lanes. Only box patches know which way is
  // down in the atlas; a mesh's unwrap doesn't, so meshes get no rivulets.
  int pi = w_blockPatch(t);
  vec4 S = uPS[pi];
  vec2 up = (vec2(t) + 0.5 + vec2(0.0, uDrip / S.z)) / W_ATLAS;
  up.y = min(up.y, uPR[pi].w - 0.5 / W_ATLAS.y);
  float above = texture2D(uPrev, up).a * S.w;
  vec2 p = w_texelCoords(pi, vec2(t)) * S.xy + w_seed(pi);
  float lane = smoothstep(0.62, 0.82, w_noise(vec2(p.x * 160.0, 0.5)));
  carried = above * uDripKeep * lane;
#endif
  // Only running water (wetness above 1) rinses dirt off: clean drip trails grow under thoroughly washed spots,
  // never under a quick wave. Moss stays put.
  m.rgb = max(m.rgb - max(carried - 1.0, 0.0) * uRinse * W_RINSE, 0.0);
  // Runoff drains away where it was poured; water arriving from above keeps running. Below 1 the surface dries.
  float own = m.a > 1.0 ? max(m.a - uDrain, 1.0) : m.a;
  float wet = max(own, carried);
  if (wet <= 1.0) wet = max(wet - uDry, 0.0);
  // The spray wets the spot and a narrow margin around it at once (wetFilm in mask.ts); where the surface is already
  // soaked, the water it pours under the spot becomes runoff.
  float soak = reach * smoothstep(-0.05, 0.15, cosIn);
  float tm = clamp(dot(q, mv) / max(dot(mv, mv), 1e-12), 0.0, 1.0);
  vec2 off = abs(q - mv * tm);
  float film = uRound > 0.5
    ? 1.0 - smoothstep(uHalf.x, uHalf.x + W_MARGIN, length(off))
    : (1.0 - smoothstep(uHalf.x, uHalf.x + W_MARGIN, off.x)) * (1.0 - smoothstep(uHalf.y, uHalf.y + W_MARGIN, off.y));
  film *= uWetOn * soak;
  wet = max(wet, film);
  if (wet >= 1.0) wet = min(wet + W_POUR * inside * soak, uWetMax);
  m.a = wet;
  gl_FragColor = m;
  // The moment the last of its dirt stops showing, as the surface shader and the measurement see it.
  vec4 r = texelFetch(uPrevReplay, t, 0);
  if (r.x < 0.0) {
    vec3 lv = layerLevels(m.rgb, texelFetch(uPattern, t, 0).rgb);
    if (max(lv.r, max(lv.g, lv.b)) < 0.5) r.x = uWashTime;
  }
  oReplay = r;
}
`;

/**
 * The progress readout: one texel per 16×16 block of the atlas, each block inside one patch.
 * R: texels that show dirt, G: texels that count, B: all three layers summed over them.
 * The target is 32-bit float: Firefox can't read half floats back and returns zeros.
 * STATS is level 1's (the box atlas); a DirtMask's own is `statsSize`.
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
uniform sampler2D uPrevReplay;
uniform sampler2D uParts;
uniform float uPart;
uniform float uSheen;
uniform float uWashTime;
${REPLAY_OUT}
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec4 m = texelFetch(uPrev, t, 0);
  vec4 r = texelFetch(uPrevReplay, t, 0);
  if (abs(texelFetch(uParts, t / ${ATLAS.block}, 0).r - uPart) < 0.5) {
    m = vec4(0.0, 0.0, 0.0, max(m.a, uSheen));
    if (r.x < 0.0) r.x = uWashTime;
  }
  gl_FragColor = m;
  oReplay = r;
}
`;

// A save packs the dirt into RGBA8: mud, grime, moss, and when the texel came clean (0: not yet; 1–255: that share
// of the wash time). Wetness isn't kept: a level comes back dry.
const PACK_FRAG = /* glsl */ `
uniform sampler2D uMask;
uniform sampler2D uReplay;
uniform float uWashTime;
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  float ct = texelFetch(uReplay, t, 0).r;
  float when = ct < 0.0 ? 0.0 : 1.0 + floor(clamp(ct / max(uWashTime, 1e-3), 0.0, 1.0) * 254.0 + 0.5);
  gl_FragColor = vec4(clamp(texelFetch(uMask, t, 0).rgb, 0.0, 1.0), when / 255.0);
}
`;

// And puts it back, over a fresh reset whose replay attachment already holds the dirt each texel started with.
const UNPACK_FRAG = /* glsl */ `
uniform sampler2D uData;
uniform sampler2D uPrevReplay;
uniform float uWashTime;
${REPLAY_OUT}
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec4 d = texelFetch(uData, t, 0);
  vec4 r = texelFetch(uPrevReplay, t, 0);
  float when = floor(d.a * 255.0 + 0.5);
  r.x = when < 0.5 ? -1.0 : (when - 1.0) / 254.0 * uWashTime;
  gl_FragColor = vec4(d.rgb, 0.0);
  oReplay = r;
}
`;

/**
 * The dirt on everything washable, living on the GPU in the dirt atlas.
 * RGBA16F: R mud, G grime, B moss, A wetness; a second attachment keeps what the end of the level replays (REPLAY_OUT).
 * Two render targets take turns: each update reads one and writes the other.
 */
export class DirtMask {
  readonly uniform: { value: THREE.Texture };
  /** The replay attachment of the live target (REPLAY_OUT); its value swaps with the mask's. */
  readonly replay: { value: THREE.Texture };
  /** Seconds spent washing (frames with a stamp) since the last reset: the clock the replay attachment records. */
  washTime = 0;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly targets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private current = 0;
  private readonly quad = new FullScreenQuad();
  private readonly initMat: THREE.ShaderMaterial;
  private readonly sprayMat: THREE.ShaderMaterial;
  /** Seconds until the last spray has dried and run off; the pass can rest after that. */
  private wetLeft = 0;
  /** The atlas's size in texels, and its readout's (one texel per 16×16 block). */
  readonly width: number;
  readonly height: number;
  readonly statsSize: { w: number; h: number };
  private readonly stats: THREE.WebGLRenderTarget;
  private readonly statsBuf: Float32Array;
  private readonly measureMat: THREE.ShaderMaterial;
  private measuring: Promise<Float32Array> | null = null;
  private readonly snapMat: THREE.ShaderMaterial;
  private partsTex: THREE.DataTexture | null = null;
  private peeking = false;
  private readonly peekBuf = new Uint16Array(4);
  private readonly packMat: THREE.ShaderMaterial;
  private readonly unpackMat: THREE.ShaderMaterial;
  private packTarget: THREE.WebGLRenderTarget | null = null;

  /** `uniform` is the object the surface materials read the mask from; its value swaps every update. */
  constructor(
    renderer: THREE.WebGLRenderer,
    surfaces: DirtSurfaces,
    uniform: { value: THREE.Texture | null } = { value: null },
    replay: { value: THREE.Texture | null } = { value: null },
    opts: DirtMaskOptions = {},
  ) {
    this.renderer = renderer;
    this.width = surfaces.width;
    this.height = surfaces.height;
    this.statsSize = { w: this.width / ATLAS.block, h: this.height / ATLAS.block };
    this.statsBuf = new Float32Array(this.statsSize.w * this.statsSize.h * 4);
    const make = () =>
      new THREE.WebGLRenderTarget(this.width, this.height, {
        count: 2,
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
    replay.value = this.targets[0].textures[1];
    this.replay = replay as { value: THREE.Texture };
    const glsl = surfaces.glsl();
    const surfaceUniforms = () => ({
      ...surfaces.uniforms,
      uPos: { value: surfaces.position },
      uNormal: { value: surfaces.normal },
      uBlocks: { value: surfaces.blocks },
    });
    this.initMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: opts.start ? INIT_CUSTOM_FRAG(glsl, opts.start) : INIT_FRAG(glsl),
      uniforms: { ...surfaceUniforms(), uTableH: { value: TABLE.H }, uPattern: { value: surfaces.pattern } },
      depthTest: false,
      depthWrite: false,
    });
    this.sprayMat = new THREE.ShaderMaterial({
      defines: surfaces.drips ? { W_DRIPS: '' } : {},
      vertexShader: VERT,
      fragmentShader: SPRAY_FRAG(glsl),
      uniforms: {
        ...surfaceUniforms(),
        uPrev: { value: null },
        uPrevReplay: { value: null },
        uPattern: { value: surfaces.pattern },
        uWashTime: { value: 0 },
        uA: { value: new THREE.Vector3() },
        uB: { value: new THREE.Vector3() },
        uDir: { value: new THREE.Vector3(0, -1, 0) },
        uAcross: { value: new THREE.Vector3(1, 0, 0) },
        uSpread: { value: new THREE.Vector3(0, 0, -1) },
        uHalf: { value: new THREE.Vector2() },
        uRound: { value: 0 },
        uPower: { value: 0 },
        uDt: { value: 0 },
        uWetOn: { value: 0 },
        uDry: { value: 0 },
        uDrip: { value: 0 },
        uDripKeep: { value: 1 },
        uDrain: { value: 0 },
        uRinse: { value: 0 },
        uWetMax: { value: 1 + RUNOFF.max },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.stats = new THREE.WebGLRenderTarget(this.statsSize.w, this.statsSize.h, {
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
    this.packMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: PACK_FRAG,
      uniforms: { uMask: { value: null }, uReplay: { value: null }, uWashTime: { value: 0 } },
      depthTest: false,
      depthWrite: false,
    });
    this.unpackMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: UNPACK_FRAG,
      uniforms: { uData: { value: null }, uPrevReplay: { value: null }, uWashTime: { value: 0 } },
      depthTest: false,
      depthWrite: false,
    });
    this.snapMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: SNAP_FRAG,
      uniforms: {
        uPrev: { value: null },
        uPrevReplay: { value: null },
        uParts: { value: null },
        uPart: { value: -1 },
        uSheen: { value: SNAP_SHEEN },
        uWashTime: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });
  }

  /** The part of each atlas block (−1: none), as blockParts gives it: what snap() clears. */
  setParts(blockPart: Int16Array): void {
    this.partsTex?.dispose();
    const t = new THREE.DataTexture(Float32Array.from(blockPart), this.statsSize.w, this.statsSize.h, THREE.RedFormat, THREE.FloatType);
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
    this.snapMat.uniforms.uPrevReplay.value = src.textures[1];
    this.snapMat.uniforms.uPart.value = part;
    this.snapMat.uniforms.uWashTime.value = this.washTime;
    this.draw(this.snapMat, dst);
    this.swap();
    this.wetLeft = Math.max(this.wetLeft, SETTLE);
  }

  /**
   * Dirt per atlas block, read back from the GPU: statsSize.w × statsSize.h texels of [dirty, counted, amount, 0], row by
   * row from the atlas's bottom. Asynchronous: the GPU is never stalled, and while a reading is on its way, asking
   * again returns that same reading. The buffer is reused by the next reading.
   */
  measure(): Promise<Float32Array> {
    if (this.measuring) return this.measuring;
    this.measureMat.uniforms.uMask.value = this.targets[this.current].texture;
    this.draw(this.measureMat, this.stats);
    this.measuring = this.renderer
      .readRenderTargetPixelsAsync(this.stats, 0, 0, this.statsSize.w, this.statsSize.h, this.statsBuf)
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
    this.washTime = 0;
    this.update(0, { a: OFF.clone(), b: OFF.clone(), dir: DOWN.clone(), frame: 0, half: [0, 0], round: false, power: 0, wet: false });
  }

  /** Water still runs or dries somewhere, so the mask changes every frame. */
  get settling(): boolean {
    return this.wetLeft > 0;
  }

  /** One frame: spraying (if there is a stamp), running water and drying. */
  update(dt: number, stamp: SprayStamp | null): void {
    if (stamp?.wet) this.wetLeft = SETTLE;
    if (!stamp && this.wetLeft <= 0) return;
    this.wetLeft -= dt;
    if (stamp) this.washTime += dt;
    const src = this.targets[this.current];
    const dst = this.targets[1 - this.current];
    const u = this.sprayMat.uniforms;
    const s = sprayInputs(dt, stamp);
    u.uPrev.value = src.texture;
    u.uPrevReplay.value = src.textures[1];
    u.uWashTime.value = this.washTime;
    u.uA.value.copy(s.a);
    u.uB.value.copy(s.b);
    u.uDir.value.copy(s.dir);
    u.uAcross.value.copy(s.across);
    u.uSpread.value.copy(s.spread);
    u.uHalf.value.set(s.half[0], s.half[1]);
    u.uRound.value = s.round ? 1 : 0;
    u.uPower.value = s.power;
    u.uDt.value = s.dt;
    u.uWetOn.value = s.wetOn;
    u.uDry.value = s.dry;
    u.uDrip.value = s.drip;
    u.uDripKeep.value = s.dripKeep;
    u.uDrain.value = s.drain;
    u.uRinse.value = s.rinse;
    u.uWetMax.value = s.wetMax;
    this.draw(this.sprayMat, dst);
    this.swap();
  }

  /**
   * The dirt packed for a save (PACK_FRAG), width × height RGBA8 texels row by row from the bottom, with the wash
   * time it was packed at. Read back without stalling the GPU.
   */
  async exportState(): Promise<{ data: Uint8Array; washTime: number }> {
    this.packTarget ??= new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
    });
    const src = this.targets[this.current];
    const washTime = this.washTime;
    this.packMat.uniforms.uMask.value = src.texture;
    this.packMat.uniforms.uReplay.value = src.textures[1];
    this.packMat.uniforms.uWashTime.value = washTime;
    this.draw(this.packMat, this.packTarget);
    const data = new Uint8Array(this.width * this.height * 4);
    await this.renderer.readRenderTargetPixelsAsync(this.packTarget, 0, 0, this.width, this.height, data);
    return { data, washTime };
  }

  /** Puts saved dirt back (exportState's data): call it right after reset(), which lays down the dirt it started from. */
  importState(data: Uint8Array, washTime: number): void {
    if (data.length !== this.width * this.height * 4) throw new Error('a save from another atlas');
    const tex = new THREE.DataTexture(data, this.width, this.height, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    const src = this.targets[this.current];
    this.unpackMat.uniforms.uData.value = tex;
    this.unpackMat.uniforms.uPrevReplay.value = src.textures[1];
    this.unpackMat.uniforms.uWashTime.value = washTime;
    this.draw(this.unpackMat, this.targets[1 - this.current]);
    this.swap();
    tex.dispose();
    this.washTime = washTime;
    this.wetLeft = 0;
  }

  /** The target just written becomes the live one. */
  private swap(): void {
    this.current = 1 - this.current;
    const t = this.targets[this.current];
    this.uniform.value = t.texture;
    this.replay.value = t.textures[1];
  }

  /** The replay texel [clean time, start mud, grime, moss] at an atlas uv. Dev checks only: it stalls the GPU. */
  sampleReplay(uv: THREE.Vector2): number[] {
    const t = this.targets[this.current];
    const px = Math.min(t.width - 1, Math.max(0, Math.floor(uv.x * t.width)));
    const py = Math.min(t.height - 1, Math.max(0, Math.floor(uv.y * t.height)));
    const buf = new Uint16Array(4);
    this.renderer.readRenderTargetPixels(t, px, py, 1, 1, buf, undefined, 1);
    return Array.from(buf, (h) => THREE.DataUtils.fromHalfFloat(h));
  }

  /**
   * The mask texel [mud, grime, moss, wet] at an atlas uv, read back without stalling the GPU; null while the last
   * reading is still on its way.
   */
  peek(uv: THREE.Vector2): Promise<number[]> | null {
    if (this.peeking) return null;
    const t = this.targets[this.current];
    const px = Math.min(t.width - 1, Math.max(0, Math.floor(uv.x * t.width)));
    const py = Math.min(t.height - 1, Math.max(0, Math.floor(uv.y * t.height)));
    this.peeking = true;
    return this.renderer
      .readRenderTargetPixelsAsync(t, px, py, 1, 1, this.peekBuf)
      .then((buf) => Array.from(buf as Uint16Array, (h) => THREE.DataUtils.fromHalfFloat(h)))
      .finally(() => {
        this.peeking = false;
      });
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
