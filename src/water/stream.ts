import * as THREE from 'three';
import type { Nozzle } from '../spray/nozzles';
import { mulberry32 } from '../rand';
import { STREAM_DROPS_CAP, WATER_LOOKS, type WaterLook } from './look';

const SEG = 128;
/**
 * How far the part of the fan that meets nothing flies on past where the rest lands, in parts of the stream's length.
 * It fades out on the way.
 */
const EXT = 0.5;
const SEG_EXT = 32;
/** The sheet's far edge is set slice by slice, bottom to top: this many across it. */
const ENDS = 21;
/** A slice of the sheet's far edge that flies on past where the rest lands. */
export const FLIES_ON = 1000;

const VERT = /* glsl */ `
attribute float aT;
attribute float aSide;
uniform vec3 uP0;
uniform vec3 uP1;
uniform vec3 uP2;
uniform float uW0;
uniform float uW1;
uniform float uFan;
uniform float uTurn;
varying float vT;
varying float vSide;
varying vec3 vPos;
varying vec3 vAcross;
varying vec3 vTang;
void main() {
  float t = aT;
  vec3 p;
  vec3 tang;
  if (t <= 1.0) {
    float it = 1.0 - t;
    p = it * it * uP0 + 2.0 * it * t * uP1 + t * t * uP2;
    tang = normalize(2.0 * it * (uP1 - uP0) + 2.0 * t * (uP2 - uP1));
  } else {
    // Past where it lands, what flies on keeps the way the stream arrives.
    vec3 d = 2.0 * (uP2 - uP1);
    p = uP2 + (t - 1.0) * d;
    tang = normalize(d);
  }
  vec3 side = normalize(cross(tang, normalize(cameraPosition - p)));
  // The fan's sheet spreads square to the stream, turned uTurn from upright as the hand turns the lance (fanFrame in
  // spray/hand.ts): upright, as near to vertical as it can; a quarter turn, level.
  vec3 level = cross(tang, vec3(0.0, 1.0, 0.0));
  if (uFan > 0.5 && dot(level, level) > 1e-6) {
    level = normalize(level);
    side = cos(uTurn) * normalize(cross(level, tang)) + sin(uTurn) * level;
  }
  p += side * aSide * mix(uW0, uW1, t);
  vT = t;
  vSide = aSide;
  vPos = p;
  vAcross = side;
  vTang = tang;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

/** Value noise for the water's patterns, shared by its shaders. */
const NOISE = /* glsl */ `
float wHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float wNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
`;

// Linear colors. STYLE 0: the water as it was, a soft core with a bright centre line; streaks race toward the target
// (TEAR: with ragged edges). STYLE 1: water lit by the scene's sun, after look.ts.
const FRAG = /* glsl */ `
#define ENDS ${ENDS}
uniform float uHead;
uniform float uTail;
uniform float uTime;
uniform float uOpen;
uniform float uBright;
uniform float uFan;
uniform float uEnds[ENDS];
varying float vT;
varying float vSide;

// Where the fan's sheet ends at this height across it, in parts of the stream's length: between two slices that both
// land, or both fly on, it runs smoothly from one to the other; where one lands and the next flies on, it steps.
float sheetEnd(float side) {
  float x = clamp(side * 0.5 + 0.5, 0.0, 1.0) * float(ENDS - 1);
  int i = min(int(x), ENDS - 2);
  float f = x - float(i);
  float a = uEnds[i];
  float b = uEnds[i + 1];
  if ((a > 500.0) != (b > 500.0)) return f < 0.5 ? a : b;
  return mix(a, b, f);
}

#if STYLE == 0
#ifdef TEAR
uniform float uTear;
uniform float uLen;
${NOISE}
#endif
void main() {
  if (vT > uHead || vT < uTail) discard;
  float e = uFan > 0.5 ? sheetEnd(vSide) : uEnds[ENDS / 2];
  bool flies = e > 500.0;
  if (!flies && vT > e) discard;
  float s = abs(vSide);
  float ends = smoothstep(0.0, 0.015, min(uHead, e) - vT) * smoothstep(0.0, 0.03, vT - uTail);
  float open = mix(1.0, 1.0 - smoothstep(0.45, 1.0, vT), uOpen);
  // Past where the stream lands, the water flies on and fades out on its way.
  open *= 1.0 - smoothstep(1.0, ${(1 + EXT).toFixed(2)}, vT);
  if (uFan > 0.5) {
    // A thin sheet of water fanning out from the nozzle: nearly clear, with fine uneven streaks that break up as they
    // fly, fuller edges, and brighter where it lands.
    float w = vSide * 0.5 + 0.5;
    float rays = pow(0.5 + 0.5 * sin(w * 173.0 + 6.0 * sin(w * 29.0)), 10.0);
    rays += 0.6 * pow(0.5 + 0.5 * sin(w * 311.0 + 4.0 * sin(w * 47.0 + 1.3)), 14.0);
    float brk = smoothstep(0.25, 0.9, 0.5 + 0.5 * sin(vT * 95.0 - uTime * 70.0 + w * 61.0));
    float edge = smoothstep(0.8, 0.97, s) * (1.0 - smoothstep(0.97, 1.0, s));
    float land = flies ? 0.0 : smoothstep(e - 0.15, e, vT);
    float near = 1.0 - smoothstep(0.0, 0.25, vT);
    float a = 0.035 + 0.3 * rays * brk + 0.28 * edge + 0.2 * land + 0.2 * near;
    a *= ends * open * (1.0 - smoothstep(0.985, 1.0, s));
#ifdef TEAR
    {
      // The edges fray in chunks that race with the water, more the farther it flies, and holes open near the end.
      float f = vT * uLen - uTime * 8.0;
      float grow = 0.15 + 0.85 * smoothstep(0.05, 0.8, vT);
      float edgeAt = 1.0 - 0.3 * uTear * grow * wNoise(vec2(f * 5.0 + (vSide > 0.0 ? 0.0 : 41.0), 0.5));
      a *= 1.0 - smoothstep(edgeAt - 0.06, edgeAt, s);
      float h = wNoise(vec2(w * 26.0, f * 6.0));
      a *= 1.0 - uTear * smoothstep(0.55, 0.9, vT) * smoothstep(0.62, 0.8, h);
    }
#endif
    gl_FragColor = vec4(vec3(0.85, 0.93, 1.0) * 1.7 * uBright, clamp(a, 0.0, 1.0));
    return;
  }
  float core = exp(-s * s * 9.0);
  float line = exp(-s * s * 60.0);
  float streak = 0.78 + 0.22 * sin(vT * 170.0 - uTime * 85.0 + sin(vT * 37.0 + uTime * 3.0) * 2.0);
  float a = clamp(core * 0.6 + line * 0.4, 0.0, 1.0) * ends * open;
  vec3 col = mix(vec3(0.72, 0.86, 1.0), vec3(1.0), line) * streak * (1.0 + 0.6 * line);
  gl_FragColor = vec4(col * 1.6 * uBright, a);
}
#else
uniform float uLen;
uniform vec3 uTint;
uniform vec3 uFoamCol;
uniform float uSpeed;
uniform float uBody;
uniform vec2 uCore;
uniform vec3 uStreaks;
uniform float uBands;
uniform vec2 uBreakup;
uniform float uDots;
uniform vec2 uRims;
uniform float uRagged;
uniform vec2 uAerate;
uniform vec2 uSpec;
uniform float uFresnel;
uniform float uToon;
uniform float uOutline;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uSky;
varying vec3 vPos;
varying vec3 vAcross;
varying vec3 vTang;
${NOISE}

void main() {
  // What takes derivatives comes first, outside any branch.
  float w = vSide * 0.5 + 0.5;
  // Meters from the nozzle, flowing with the water.
  float f = vT * uLen - uTime * uSpeed;
  vec2 lc = vec2(w * uStreaks.x, f * 2.2);
  vec2 dc = vec2(w * uStreaks.x * 0.55, f * 26.0);
  // Patterns finer than a pixel fade to their mean: no shimmer near the nozzle.
  float lAA = smoothstep(0.3, 0.9, max(fwidth(lc.x), fwidth(lc.y)));
  float dAA = smoothstep(0.25, 0.7, max(fwidth(dc.x), fwidth(dc.y)));

  if (vT > uHead || vT < uTail) discard;
  float e = uFan > 0.5 ? sheetEnd(vSide) : uEnds[ENDS / 2];
  bool flies = e > 500.0;
  if (!flies && vT > e) discard;
  float s = abs(vSide);
  float ends = smoothstep(0.0, 0.015, min(uHead, e) - vT) * smoothstep(0.0, 0.03, vT - uTail);
  float open = mix(1.0, 1.0 - smoothstep(0.45, 1.0, vT), uOpen);
  open *= 1.0 - smoothstep(1.0, ${(1 + EXT).toFixed(2)}, vT);

  // Dense at the nozzle, breaking up on the way, white just before it lands.
  float core = 1.0 - smoothstep(uCore.x * 0.5, uCore.x, vT);
  float brk = smoothstep(uBreakup.x, uBreakup.y, vT);
  float aer = flies ? 0.0 : (1.0 - smoothstep(0.0, max(uAerate.x, 1e-3), e - vT)) * (1.0 - uOpen);

  // Ragged edges that race with the water, more the farther it flies.
  float rag = uRagged * (0.15 + 0.85 * smoothstep(0.0, 0.7, vT)) * wNoise(vec2(f * 7.0 + (vSide > 0.0 ? 0.0 : 37.0), 3.1));
  float edgeAt = 1.0 - 0.45 * rag;
  float inside = 1.0 - smoothstep(edgeAt - 0.05, edgeAt, s);
  // Ligaments streaking along the flow.
  float lig = mix(wNoise(lc), 0.5, lAA);
  lig = mix(1.0, smoothstep(0.3, 0.75, lig), uStreaks.y);
  // The drops it breaks into: one in some cells, more of them the farther it flies.
  vec2 di = floor(dc);
  vec2 dq = fract(dc) - 0.5;
  float dh = wHash(di);
  float dOn = step(1.0 - 0.75 * brk, dh);
  float dShape = smoothstep(0.45, 0.15, length(dq * vec2(1.0, 0.5) + vec2((dh - 0.5) * 0.3, 0.0)));
  float drops = mix(dOn * dShape, 0.2 * brk, dAA);
  // The beaded edges.
  float rim = smoothstep(edgeAt - uRims.x, edgeAt - uRims.x * 0.3, s) * inside;
  rim *= 0.6 + 0.4 * wNoise(vec2(f * 18.0, vSide > 0.0 ? 5.0 : 11.0));

  vec3 V = normalize(cameraPosition - vPos);
  float a;
  float white;
  vec3 N;
  if (uFan > 0.5) {
    float sheet = 1.0 - brk;
    a = uBody * sheet + uCore.y * core + uStreaks.z * lig * sheet * (1.0 - 0.5 * core) + uDots * drops * brk + uRims.y * rim;
    white = max(max(aer * uAerate.y, 0.25 * core), 0.35 * brk + 0.4 * rim);
    white = max(white, uBands * smoothstep(0.55, 0.9, lig) * sheet);
    N = normalize(cross(vTang, vAcross));
  } else {
    // A rod: thicker, so denser, in its middle; its surface faces the camera there and turns away at its edges.
    float thick = sqrt(max(1.0 - s * s, 0.0));
    a = (uBody + uCore.y * core) * thick + uStreaks.z * lig * thick * (1.0 - brk) + uDots * drops * brk + uRims.y * rim;
    white = max(max(aer * uAerate.y, 0.4 * core * thick), 0.4 * brk);
    white = max(white, uBands * smoothstep(0.55, 0.9, lig) * (1.0 - brk));
    N = normalize(normalize(vAcross) * vSide + V * sqrt(max(1.0 - vSide * vSide, 0.0)));
  }
  float shown = inside * ends * open;
  a = clamp(a * shown, 0.0, 1.0);
  if (dot(N, V) < 0.0) N = -N;
  // Glints: the surface ripples as it flows, and catches the sun.
  vec3 T = normalize(vTang);
  vec3 B = normalize(cross(N, T));
  float r1 = wNoise(vec2(w * uStreaks.x * 0.35 + 3.0, f * 3.0));
  float r2 = wNoise(vec2(w * 9.0 + 11.0, f * 5.5));
  vec3 Np = normalize(N + B * (r1 - 0.5) * 0.9 + T * (r2 - 0.5) * 0.5);
  vec3 H = normalize(uSunDir + V);
  float spec = pow(max(dot(Np, H), 0.0), uSpec.y) * uSpec.x;
  float fres = uFresnel * pow(1.0 - abs(dot(Np, V)), 4.0);
  float diff = 0.55 + 0.45 * max(dot(Np, uSunDir), 0.0);
  if (uToon > 0.0) {
    // Flat painted tones: white or not, lit or not, a hard highlight.
    white = mix(white, smoothstep(0.4, 0.5, white), uToon);
    diff = mix(diff, diff > 0.78 ? 1.0 : 0.74, uToon);
    spec = mix(spec, step(0.45, spec) * uSpec.x, uToon);
  }
  // Lit like the diorama: the room's light all round, the low sun on the side facing it. Foam in sun is the brightest
  // thing on the table.
  vec3 body = mix(uTint, uFoamCol, white) * (uSky * 0.9 + uSunCol * diff * 0.75);
  // A darker line along the edges, where the painted water turns away.
  float ol = uOutline * smoothstep(edgeAt - 0.16, edgeAt - 0.05, s) * (1.0 - 0.6 * white);
  body *= 1.0 - 0.5 * ol;
  vec3 glint = (uSunCol * spec + uSky * fres) * shown * (1.0 - 0.6 * brk);
  // Premultiplied: what it hides, lit, plus what it reflects, which hides nothing.
  gl_FragColor = vec4(body * a * uBright + glint, a);
}
#endif
`;

// Droplets flying with the stream: points along the same curve, racing from where it starts to break up, drifting off
// its sheet and sagging a little; each is drawn as a short streak along the way it flies.
const DROP_VERT = /* glsl */ `
#define ENDS ${ENDS}
attribute vec4 aSeed;
uniform vec3 uP0;
uniform vec3 uP1;
uniform vec3 uP2;
uniform float uW0;
uniform float uW1;
uniform float uFan;
uniform float uTurn;
uniform float uHead;
uniform float uTail;
uniform float uTime;
uniform float uOpen;
uniform float uLen;
uniform float uEnds[ENDS];
uniform float uFrom;
uniform float uSpread;
uniform float uSize;
uniform float uEdge;
uniform float uAlpha;
uniform float uSpeed;
uniform float uScale;
// Walking, the cleaner's size: drops, drift and streaks this many times smaller.
uniform float uUnit;
varying float vA;
varying vec2 vDir;
varying float vHalf;
varying float vRad;

float sheetEnd(float side) {
  float x = clamp(side * 0.5 + 0.5, 0.0, 1.0) * float(ENDS - 1);
  int i = min(int(x), ENDS - 2);
  float f = x - float(i);
  float a = uEnds[i];
  float b = uEnds[i + 1];
  if ((a > 500.0) != (b > 500.0)) return f < 0.5 ? a : b;
  return mix(a, b, f);
}

void main() {
  float far = ${(1 + EXT).toFixed(2)};
  float travel = far - uFrom;
  float k = fract(aSeed.x + uTime * uSpeed / (max(uLen, 0.1) * travel));
  float t = uFrom + k * travel;
  float across = sign(aSeed.y) * pow(abs(aSeed.y), 1.0 - 0.85 * uEdge);
  float e = uFan > 0.5 ? sheetEnd(across) : uEnds[ENDS / 2];
  float alive = step(t, uHead) * step(uTail, t) * ((e > 500.0 || t <= e) ? 1.0 : 0.0);
  vec3 p;
  vec3 tang;
  if (t <= 1.0) {
    float it = 1.0 - t;
    p = it * it * uP0 + 2.0 * it * t * uP1 + t * t * uP2;
    tang = normalize(2.0 * it * (uP1 - uP0) + 2.0 * t * (uP2 - uP1));
  } else {
    vec3 d = 2.0 * (uP2 - uP1);
    p = uP2 + (t - 1.0) * d;
    tang = normalize(d);
  }
  vec3 side = normalize(cross(tang, normalize(cameraPosition - p)));
  vec3 level = cross(tang, vec3(0.0, 1.0, 0.0));
  if (uFan > 0.5 && dot(level, level) > 1e-6) {
    level = normalize(level);
    side = cos(uTurn) * normalize(cross(level, tang)) + sin(uTurn) * level;
  }
  vec3 nrm = normalize(cross(tang, side));
  float grow = smoothstep(uFrom, 1.0, t);
  // Off the fan's sheet they drift to either side of it; round the jet they spray out all round.
  float round = uFan > 0.5 ? 1.0 : 3.0;
  p += side * across * mix(uW0, uW1, t) * (1.0 + 0.15 * grow * round);
  p += nrm * aSeed.z * uSpread * uUnit * grow * grow * (uFan > 0.5 ? 1.0 : 0.5);
  float tau = (t - uFrom) * max(uLen, 0.1) / max(uSpeed, 0.1);
  p.y -= 0.6 * tau * tau * uUnit;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  // The streak: where it will be 2 cm on, on screen, in pixels.
  vec4 c2 = projectionMatrix * viewMatrix * vec4(p + tang * 0.02 * uUnit, 1.0);
  vec2 dpx = (c2.xy / c2.w - gl_Position.xy / gl_Position.w) * vec2(uScale / projectionMatrix[0][0], uScale / projectionMatrix[1][1]);
  float len = length(dpx);
  float rad = max(0.5 * uSize * uUnit * (0.5 + aSeed.w) * uScale / -mv.z, 0.75);
  float size = min(2.0 * rad + len + 2.0, 48.0);
  gl_PointSize = size;
  vDir = len > 1e-3 ? dpx / len : vec2(1.0, 0.0);
  vHalf = 0.5 * min(len, size - 2.0 * rad - 2.0) / size;
  vRad = rad / size;
  float fade = smoothstep(uFrom, uFrom + 0.08, t) * mix(1.0, 1.0 - smoothstep(0.45, 1.0, t), uOpen) * (1.0 - smoothstep(1.0, far, t));
  vA = alive * fade * uAlpha;
  if (vA < 0.004) gl_PointSize = 0.0;
}
`;

const DROP_FRAG = /* glsl */ `
uniform vec3 uDropCol;
varying float vA;
varying vec2 vDir;
varying float vHalf;
varying float vRad;
void main() {
  vec2 pc = gl_PointCoord - 0.5;
  pc.y = -pc.y;
  float along = clamp(dot(pc, vDir), -vHalf, vHalf);
  float d = length(pc - vDir * along);
  float a = smoothstep(vRad, vRad * 0.3, d) * vA;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uDropCol * (0.85 + 0.5 * (1.0 - d / vRad)), a);
}
`;

/**
 * The pressure-washer stream from the nozzle to where it lands: for the jet a ribbon always facing the camera, for the
 * fan an upright sheet. Each slice of the fan's sheet ends where it lands; what meets nothing flies on and fades out.
 * The curve lives in the vertex shader, so moving it every frame costs nothing.
 * It shoots out when switched on and its tail flies after it when switched off.
 */
export class Stream {
  readonly mesh: THREE.Mesh;
  /** Droplets flying with it (look.ts), drawn on the GPU along the same curve; a child of the mesh, hidden with it. */
  readonly drops: THREE.Points;
  private readonly mat: THREE.ShaderMaterial;
  private readonly dropMat: THREE.ShaderMaterial;
  private head = 0;
  private tail = 0;
  private nozzle: Nozzle | null = null;
  private look: WaterLook = WATER_LOOKS.now;
  /** World metres per metre of the wall's water: 1 on the table, the cleaner's size walking (setScale). */
  private unit = 1;

  constructor() {
    const t: number[] = [];
    const side: number[] = [];
    const index: number[] = [];
    // Along the curve to where it lands, then on past it for what flies on.
    const along: number[] = [];
    for (let i = 0; i <= SEG; i++) along.push(i / SEG);
    for (let i = 1; i <= SEG_EXT; i++) along.push(1 + (EXT * i) / SEG_EXT);
    along.forEach((at, i) => {
      for (const s of [-1, 1]) {
        t.push(at);
        side.push(s);
      }
      if (i < along.length - 1) {
        const a = i * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    });
    const geo = new THREE.BufferGeometry();
    // Positions are computed in the shader; the attribute only sets the vertex count.
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(t.length * 3), 3));
    geo.setAttribute('aT', new THREE.Float32BufferAttribute(t, 1));
    geo.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
    geo.setIndex(index);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      defines: { STYLE: 0 },
      uniforms: {
        uP0: { value: new THREE.Vector3() },
        uP1: { value: new THREE.Vector3() },
        uP2: { value: new THREE.Vector3() },
        uW0: { value: 0.007 },
        uW1: { value: 0.012 },
        uHead: { value: 0 },
        uTail: { value: 0 },
        uTime: { value: 0 },
        uOpen: { value: 0 },
        uBright: { value: 1 },
        uFan: { value: 0 },
        uTurn: { value: 0 },
        uEnds: { value: new Float32Array(ENDS).fill(1) },
        uLen: { value: 1 },
        uTear: { value: 0 },
        uTint: { value: new THREE.Color(1, 1, 1) },
        uFoamCol: { value: new THREE.Color(1, 1, 1) },
        uSpeed: { value: 1 },
        uBody: { value: 0 },
        uCore: { value: new THREE.Vector2() },
        uStreaks: { value: new THREE.Vector3() },
        uBands: { value: 0 },
        uBreakup: { value: new THREE.Vector2(1, 1) },
        uDots: { value: 0 },
        uRims: { value: new THREE.Vector2() },
        uRagged: { value: 0 },
        uAerate: { value: new THREE.Vector2() },
        uSpec: { value: new THREE.Vector2(0, 1) },
        uFresnel: { value: 0 },
        uToon: { value: 0 },
        uOutline: { value: 0 },
        // The scene's sun and the room's light (setLight); these defaults are the garden wall's.
        uSunDir: { value: new THREE.Vector3(-2.6, 2.75, 2.3).normalize() },
        uSunCol: { value: new THREE.Color(1, 0.77, 0.54).multiplyScalar(1.4) },
        uSky: { value: new THREE.Color(0.9, 0.95, 1) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;

    // The droplets: each a seed (where in its cycle it flies, where across the sheet, how far off it, its size).
    const rnd = mulberry32(71);
    const seeds = new Float32Array(STREAM_DROPS_CAP * 4);
    for (let i = 0; i < STREAM_DROPS_CAP; i++) seeds.set([rnd(), rnd() * 2 - 1, rnd() * 2 - 1, rnd()], i * 4);
    const dropGeo = new THREE.BufferGeometry();
    dropGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(STREAM_DROPS_CAP * 3), 3));
    dropGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 4));
    const u = this.mat.uniforms;
    this.dropMat = new THREE.ShaderMaterial({
      vertexShader: DROP_VERT,
      fragmentShader: DROP_FRAG,
      uniforms: {
        // The stream's own: the drops fly along its curve as it moves.
        ...Object.fromEntries(['uP0', 'uP1', 'uP2', 'uW0', 'uW1', 'uHead', 'uTail', 'uTime', 'uFan', 'uTurn', 'uEnds', 'uLen', 'uOpen'].map((k) => [k, u[k]])),
        uFrom: { value: 1 },
        uSpread: { value: 0 },
        uSize: { value: 0 },
        uEdge: { value: 0 },
        uAlpha: { value: 0 },
        uSpeed: { value: 1 },
        uScale: { value: 512 },
        uUnit: { value: 1 },
        uDropCol: { value: new THREE.Color(1, 1, 1) },
      },
      transparent: true,
      depthWrite: false,
    });
    this.drops = new THREE.Points(dropGeo, this.dropMat);
    this.drops.frustumCulled = false;
    this.mesh.add(this.drops);
    this.setLook(this.look);
  }

  /**
   * How the water looks (look.ts). `now` keeps the shader the game had; the rest use the lit one and its droplets.
   * Switching style recompiles the shader once.
   */
  setLook(look: WaterLook): void {
    this.look = look;
    const s = look.stream;
    const defines: Record<string, number> = { STYLE: s.style };
    if (s.style === 0 && s.tear > 0) defines.TEAR = 1;
    const same = JSON.stringify(defines) === JSON.stringify(this.mat.defines);
    this.mat.defines = defines;
    this.mat.premultipliedAlpha = s.style === 1;
    if (!same) this.mat.needsUpdate = true;
    const u = this.mat.uniforms;
    u.uTear.value = s.tear;
    (u.uTint.value as THREE.Color).setRGB(...s.tint);
    (u.uFoamCol.value as THREE.Color).setRGB(...s.foam);
    u.uSpeed.value = s.speed;
    u.uBody.value = s.body;
    (u.uCore.value as THREE.Vector2).set(...s.core);
    (u.uStreaks.value as THREE.Vector3).set(...s.streaks);
    u.uBands.value = s.bands;
    (u.uBreakup.value as THREE.Vector2).set(...s.breakup);
    u.uDots.value = s.dots;
    (u.uRims.value as THREE.Vector2).set(...s.rims);
    u.uRagged.value = s.ragged;
    (u.uAerate.value as THREE.Vector2).set(...s.aerate);
    (u.uSpec.value as THREE.Vector2).set(...s.spec);
    u.uFresnel.value = s.fresnel;
    u.uToon.value = s.toon;
    u.uOutline.value = s.outline;
    const d = look.drops;
    this.drops.geometry.setDrawRange(0, d.count);
    this.drops.visible = d.count > 0;
    const du = this.dropMat.uniforms;
    du.uFrom.value = d.from;
    du.uSpread.value = d.spread;
    du.uSize.value = d.size;
    du.uEdge.value = d.edge;
    du.uAlpha.value = d.alpha;
    du.uSpeed.value = d.speed;
    // The drops are the water's own color, whiter, as bright as the sheet.
    (du.uDropCol.value as THREE.Color).setRGB(...s.tint).lerp(new THREE.Color(...s.foam), 0.6).multiplyScalar(1.3);
    if (this.nozzle) this.setNozzle(this.nozzle);
  }

  /** The sun the water is lit by (its direction toward the sun, and its color times its strength) and the room's light. */
  setLight(toSun: THREE.Vector3, sun: THREE.Color, sky: THREE.Color): void {
    const u = this.mat.uniforms;
    (u.uSunDir.value as THREE.Vector3).copy(toSun).normalize();
    (u.uSunCol.value as THREE.Color).copy(sun);
    (u.uSky.value as THREE.Color).copy(sky);
  }

  /** Pixels per world unit at distance 1, for sizing the droplets (as for the splash's mist). */
  setPointScale(scale: number): void {
    this.dropMat.uniforms.uScale.value = scale;
  }

  /**
   * Walking, the water is drawn at the cleaner's size, as the splash is (MiniSplash): the looks' droplets, their drift
   * and streaks k times smaller, and their pattern as dense along the stream as on the wall.
   */
  setScale(k: number): void {
    this.unit = k;
    this.dropMat.uniforms.uUnit.value = k;
  }

  /** The fan's sheet turned `turn` radians from upright around the stream, as the hand turns the lance (FanTurn). */
  setTurn(turn: number): void {
    this.mat.uniforms.uTurn.value = turn;
  }

  /** The nozzle shapes the stream: the 0° jet is a thin, bright line; the fan a sheet as long as its strip. */
  setNozzle(n: Nozzle): void {
    this.nozzle = n;
    const u = this.mat.uniforms;
    // The look may draw the jet thicker; the fan's sheet always spans its strip.
    const k = n.spot.round ? this.look.stream.jetWidth : 1;
    u.uW0.value = k === 1 ? n.width[0] : n.width[0] * k;
    u.uW1.value = k === 1 ? n.width[1] : n.width[1] * k;
    u.uBright.value = n.spot.round ? 1.25 : 1;
    u.uFan.value = n.spot.round ? 0 : 1;
  }

  /**
   * `open`: the stream hits nothing and fades out toward its far end. `control`: the point its curve bends through (a
   * lobbed arc); without it the stream bulges a little above the straight line. `sheet`: how far each slice of the fan
   * flies, bottom to top, in parts of the stream's length; Infinity for one that meets nothing and flies on (see
   * `Landing.sheet`). Without it, the whole stream ends where it lands.
   */
  update(
    dt: number,
    nozzle: THREE.Vector3,
    target: THREE.Vector3,
    on: boolean,
    open: boolean,
    control?: THREE.Vector3,
    sheet?: number[],
  ): void {
    // The head reaches where the water lands as soon as ever (0.07 s), then goes on for what flies past it; the tail
    // follows it all the way out.
    const far = 1 + EXT;
    if (on) {
      if (this.tail > 0) {
        this.head = 0;
        this.tail = 0;
      }
      this.head = Math.min(far, this.head + dt / 0.07);
    } else if (this.head > 0) {
      this.tail = Math.min(far, this.tail + dt / 0.1);
      if (this.tail >= far) {
        this.head = 0;
        this.tail = 0;
      }
    }
    const u = this.mat.uniforms;
    const len = nozzle.distanceTo(target);
    u.uP0.value.copy(nozzle);
    u.uP2.value.copy(target);
    // In the wall's metres (setScale): the looks' patterns flow along it as they do there.
    u.uLen.value = len / this.unit;
    if (control) u.uP1.value.copy(control);
    else {
      u.uP1.value.copy(nozzle).add(target).multiplyScalar(0.5);
      u.uP1.value.y += 0.05 * len;
    }
    u.uHead.value = this.head;
    u.uTail.value = this.tail;
    u.uTime.value += dt;
    u.uOpen.value = open ? 1 : 0;
    this.setEnds(open ? undefined : sheet);
    this.mesh.visible = this.head > 0;
  }

  /** Spreads the landing's sheet over the slices across the fan; Infinity, or past the stream's reach, becomes FLIES_ON. */
  private setEnds(sheet?: number[]): void {
    const ends = this.mat.uniforms.uEnds.value as Float32Array;
    if (!sheet || sheet.length === 0) {
      ends.fill(1);
      return;
    }
    const last = sheet.length - 1;
    for (let k = 0; k < ENDS; k++) {
      const x = (k / (ENDS - 1)) * last;
      const i = Math.min(Math.floor(x), Math.max(0, last - 1));
      const f = x - i;
      const a = sheet[i];
      const b = sheet[Math.min(i + 1, last)];
      let e: number;
      if (Number.isFinite(a) !== Number.isFinite(b)) e = f < 0.5 ? a : b;
      else e = Number.isFinite(a) ? a + (b - a) * f : Infinity;
      // One that lands farther than the stream reaches flies on and fades out on its way, as if it met nothing.
      ends[k] = Number.isFinite(e) && e <= 1 + EXT ? e : FLIES_ON;
    }
  }

  /** Water is reaching the target: from when the head arrives until the tail has nearly caught up. */
  get connected(): boolean {
    return this.head >= 1 && this.tail < 0.98;
  }

  get visible(): boolean {
    return this.head > 0;
  }

  /** The direction the water travels as it lands. */
  incoming(out: THREE.Vector3): THREE.Vector3 {
    const u = this.mat.uniforms;
    return out.copy(u.uP2.value).sub(u.uP1.value).normalize();
  }
}
