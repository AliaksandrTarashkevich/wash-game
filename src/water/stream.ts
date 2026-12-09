import * as THREE from 'three';
import type { Nozzle } from '../spray/nozzles';

const SEG = 128;

const VERT = /* glsl */ `
attribute float aT;
attribute float aSide;
uniform vec3 uP0;
uniform vec3 uP1;
uniform vec3 uP2;
uniform float uW0;
uniform float uW1;
uniform float uFan;
varying float vT;
varying float vSide;
void main() {
  float t = aT;
  float it = 1.0 - t;
  vec3 p = it * it * uP0 + 2.0 * it * t * uP1 + t * t * uP2;
  vec3 tang = normalize(2.0 * it * (uP1 - uP0) + 2.0 * t * (uP2 - uP1));
  vec3 side = normalize(cross(tang, normalize(cameraPosition - p)));
  // The fan's sheet stands upright: it spreads square to the stream, as near to vertical as it can.
  vec3 up = vec3(0.0, 1.0, 0.0) - tang * tang.y;
  if (uFan > 0.5 && dot(up, up) > 1e-6) side = normalize(up);
  p += side * aSide * mix(uW0, uW1, t);
  vT = t;
  vSide = aSide;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

// Linear colors. A soft core with a bright centre line; streaks race toward the target.
const FRAG = /* glsl */ `
uniform float uHead;
uniform float uTail;
uniform float uTime;
uniform float uOpen;
uniform float uBright;
uniform float uFan;
varying float vT;
varying float vSide;
void main() {
  if (vT > uHead || vT < uTail) discard;
  float s = abs(vSide);
  float ends = smoothstep(0.0, 0.015, uHead - vT) * smoothstep(0.0, 0.03, vT - uTail);
  float open = mix(1.0, 1.0 - smoothstep(0.45, 1.0, vT), uOpen);
  if (uFan > 0.5) {
    // A thin sheet of water fanning out from the nozzle: nearly clear, with fine uneven streaks that break up as they
    // fly, fuller edges, and brighter where it lands.
    float w = vSide * 0.5 + 0.5;
    float rays = pow(0.5 + 0.5 * sin(w * 173.0 + 6.0 * sin(w * 29.0)), 10.0);
    rays += 0.6 * pow(0.5 + 0.5 * sin(w * 311.0 + 4.0 * sin(w * 47.0 + 1.3)), 14.0);
    float brk = smoothstep(0.25, 0.9, 0.5 + 0.5 * sin(vT * 95.0 - uTime * 70.0 + w * 61.0));
    float edge = smoothstep(0.8, 0.97, s) * (1.0 - smoothstep(0.97, 1.0, s));
    float land = smoothstep(0.85, 1.0, vT);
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
 * fan an upright sheet.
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
    for (let i = 0; i <= SEG; i++) {
      for (const s of [-1, 1]) {
        t.push(i / SEG);
        side.push(s);
      }
      if (i < SEG) {
        const a = i * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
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
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** The nozzle shapes the stream: the 0° jet is a thin, bright line; the fan an upright sheet as tall as its strip. */
  setNozzle(n: Nozzle): void {
    const u = this.mat.uniforms;
    u.uW0.value = n.width[0];
    u.uW1.value = n.width[1];
    u.uBright.value = n.spot.round ? 1.25 : 1;
    u.uFan.value = n.spot.round ? 0 : 1;
  }

  /**
   * `open`: the stream hits nothing and fades out toward its far end. `control`: the point its curve bends through (a
   * lobbed arc); without it the stream bulges a little above the straight line.
   */
  update(dt: number, nozzle: THREE.Vector3, target: THREE.Vector3, on: boolean, open: boolean, control?: THREE.Vector3): void {
    if (on) {
      if (this.tail > 0) {
        this.head = 0;
        this.tail = 0;
      }
      this.head = Math.min(1, this.head + dt / 0.07);
    } else if (this.head > 0) {
      this.tail = Math.min(1, this.tail + dt / 0.1);
      if (this.tail >= 1) {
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
    this.mesh.visible = this.head > 0;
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
