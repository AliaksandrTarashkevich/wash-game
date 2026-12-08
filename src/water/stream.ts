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
varying float vT;
varying float vSide;
void main() {
  float t = aT;
  float it = 1.0 - t;
  vec3 p = it * it * uP0 + 2.0 * it * t * uP1 + t * t * uP2;
  vec3 tang = normalize(2.0 * it * (uP1 - uP0) + 2.0 * t * (uP2 - uP1));
  vec3 side = normalize(cross(tang, normalize(cameraPosition - p)));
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
varying float vT;
varying float vSide;
void main() {
  if (vT > uHead || vT < uTail) discard;
  float s = abs(vSide);
  float core = exp(-s * s * 9.0);
  float line = exp(-s * s * 60.0);
  float streak = 0.78 + 0.22 * sin(vT * 170.0 - uTime * 85.0 + sin(vT * 37.0 + uTime * 3.0) * 2.0);
  float ends = smoothstep(0.0, 0.015, uHead - vT) * smoothstep(0.0, 0.03, vT - uTail);
  float open = mix(1.0, 1.0 - smoothstep(0.45, 1.0, vT), uOpen);
  float a = clamp(core * 0.6 + line * 0.4, 0.0, 1.0) * ends * open;
  vec3 col = mix(vec3(0.72, 0.86, 1.0), vec3(1.0), line) * streak * (1.0 + 0.6 * line);
  gl_FragColor = vec4(col * 1.6 * uBright, a);
}
`;

/**
 * The pressure-washer stream: a ribbon from the nozzle to where it lands, always facing the camera.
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
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** The nozzle shapes the stream: the 0° jet is a thin, bright line; the fan a wider ribbon. */
  setNozzle(n: Nozzle): void {
    const u = this.mat.uniforms;
    u.uW0.value = n.width[0];
    u.uW1.value = n.width[1];
    u.uBright.value = n.stretch > 1 ? 1 : 1.25;
  }

  /** `open`: the stream hits nothing and fades out toward its far end. */
  update(dt: number, nozzle: THREE.Vector3, target: THREE.Vector3, on: boolean, open: boolean): void {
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
    u.uP1.value.copy(nozzle).add(target).multiplyScalar(0.5);
    u.uP1.value.y += 0.05 * len;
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
