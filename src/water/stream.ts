import * as THREE from 'three';
import type { Nozzle } from '../spray/nozzles';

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
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

// Linear colors. A soft core with a bright centre line; streaks race toward the target.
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
`;

/**
 * The pressure-washer stream from the nozzle to where it lands: for the jet a ribbon always facing the camera, for the
 * fan an upright sheet. Each slice of the fan's sheet ends where it lands; what meets nothing flies on and fades out.
 * The curve lives in the vertex shader, so moving it every frame costs nothing.
 * It shoots out when switched on and its tail flies after it when switched off.
 */
export class Stream {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  private head = 0;
  private tail = 0;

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
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** The fan's sheet turned `turn` radians from upright around the stream, as the hand turns the lance (FanTurn). */
  setTurn(turn: number): void {
    this.mat.uniforms.uTurn.value = turn;
  }

  /** The nozzle shapes the stream: the 0° jet is a thin, bright line; the fan a sheet as long as its strip. */
  setNozzle(n: Nozzle): void {
    const u = this.mat.uniforms;
    u.uW0.value = n.width[0];
    u.uW1.value = n.width[1];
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
