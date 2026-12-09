import * as THREE from 'three';
import { mulberry32 } from '../rand';
import type { SparkleSpot } from '../fx/sparkles';

/**
 * Soap's particles: sizes in meters, speeds in m/s, gravity in m/s² (toy-sized: things fall slower than real), rates
 * a second at the spot.
 * - bubble: a soap bubble, clear with a thin rainbow rim and a glint. It floats up off the foam, wobbling, and pops.
 * - fleck: a speck of foam the foam gun throws off where it lands. It falls.
 * - suds: a clump of foam the water knocks off while rinsing. It flies off and falls, or (`slide` of them) slides down
 *   the surface.
 */
export const BUBBLES = {
  max: 700,
  bubble: { rate: 12, size: [0.006, 0.016], rise: [0.05, 0.12], life: [1.2, 2.2] },
  fleck: { rate: 34, size: [0.003, 0.008], speed: [0.35, 0.8], life: [0.35, 0.7], gravity: 3 },
  suds: {
    rate: 30, size: [0.01, 0.024], speed: [0.2, 0.5], life: [0.6, 1.1], gravity: 2.4,
    slide: 0.35, slideSpeed: [0.05, 0.12], slideLife: [0.8, 1.4],
  },
  /** A part soaped all over: its bubbles start over this long, and each lives this long. */
  burst: { spread: 0.6, life: [0.9, 1.6] },
};

const KIND = { bubble: 0, fleck: 1, suds: 2 } as const;
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Downhill along a surface with normal `n` (unit), as a unit vector; on a flat top, where nothing runs, a direction
 * picked by `r` (0–1).
 */
export function downhill(n: THREE.Vector3, r: number, out = new THREE.Vector3()): THREE.Vector3 {
  out.set(0, -1, 0).addScaledVector(n, n.y);
  if (out.lengthSq() > 0.04) return out.normalize();
  // Flat: any way along the surface.
  const a = r * Math.PI * 2;
  out.set(Math.cos(a), 0, Math.sin(a)).addScaledVector(n, -(Math.cos(a) * n.x + Math.sin(a) * n.z));
  return out.lengthSq() > 1e-6 ? out.normalize() : out.set(1, 0, 0);
}

const VERT = /* glsl */ `
attribute vec4 aStart; // where it starts, and when it is born (seconds)
attribute vec4 aVel; // its velocity, m/s, and its size, m
attribute vec4 aKind; // bubble 0, fleck 1, suds 2; how long it lives; its own number 0–1; its gravity
uniform float uTime;
uniform float uScale;
varying float vKind;
varying float vSeed;
varying float vFade;
varying float vAge;
void main() {
  float age = uTime - aStart.w;
  float life = aKind.y;
  float t = clamp(age / life, 0.0, 1.0);
  float a = max(age, 0.0);
  vec3 p = aStart.xyz + aVel.xyz * a;
  p.y -= 0.5 * aKind.w * a * a;
  bool bubble = aKind.x < 0.5;
  if (bubble) {
    // A bubble wobbles side to side as it rises.
    p.x += aVel.w * 0.5 * sin(a * 5.0 + aKind.z * 40.0);
    p.z += aVel.w * 0.5 * cos(a * 4.3 + aKind.z * 31.0);
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  // A bubble swells a touch just before it pops; foam shrinks away.
  float grow = bubble
    ? smoothstep(0.0, 0.1, t) * (1.0 + 0.3 * smoothstep(0.85, 1.0, t))
    : smoothstep(0.0, 0.06, t) * (1.0 - 0.7 * smoothstep(0.35, 1.0, t));
  gl_PointSize = (age >= 0.0 && age < life) ? aVel.w * grow * uScale / -mv.z : 0.0;
  vFade = bubble ? 1.0 - smoothstep(0.9, 1.0, t) : 1.0 - smoothstep(0.55, 1.0, t);
  vKind = aKind.x;
  vSeed = aKind.z;
  vAge = a;
}
`;

const FRAG = /* glsl */ `
varying float vKind;
varying float vSeed;
varying float vFade;
varying float vAge;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  c.y = -c.y;
  float r = length(c);
  if (r > 1.0) discard;
  if (vKind < 0.5) {
    // A soap bubble: clear, a thin rim where the film is seen edge-on, its rainbow swirling, a glint up on the left.
    float rim = smoothstep(0.55, 0.97, r) * (1.0 - smoothstep(0.97, 1.0, r));
    vec3 film = 0.62 + 0.38 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + vSeed * 3.0 + r * 0.8 + vAge * 0.35));
    float glint = 1.0 - smoothstep(0.0, 0.26, length(c - vec2(-0.36, 0.42)));
    vec3 col = film * rim * 0.95 + vec3(glint * 0.9);
    gl_FragColor = vec4(col, max(rim * 0.7 + 0.05, glint * 0.9)) * vFade;
  } else {
    // A clump of foam: soft-edged white, lit from above, with a few bubbles' bumps.
    float edge = 1.0 - smoothstep(0.72, 1.0, r);
    float lit = 0.8 + 0.1 * (1.0 + c.y) + 0.08 * sin(c.x * 9.0 + vSeed * 20.0) * sin(c.y * 8.0 + vSeed * 13.0);
    float alpha = edge * 0.95 * vFade;
    gl_FragColor = vec4(vec3(0.95, 0.965, 1.0) * lit * alpha, alpha);
  }
}
`;

/**
 * Soap bubbles, flecks of foam and suds, in the turntable's space (add `points` to the turntable), in one draw. `k`
 * scales them all: a walked level draws them at the cleaner's size (Walk.splash).
 */
export class Bubbles {
  readonly points: THREE.Points;
  private readonly start: THREE.BufferAttribute;
  private readonly vel: THREE.BufferAttribute;
  private readonly kind: THREE.BufferAttribute;
  private readonly mat: THREE.ShaderMaterial;
  private next = 0;
  private time = 0;
  private lastEnd = -Infinity;
  private readonly rand = mulberry32(23);
  private readonly owe = { bubble: 0, fleck: 0, suds: 0 };
  private readonly p = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly down = new THREE.Vector3();

  constructor(private readonly k = 1) {
    const n = BUBBLES.max;
    const geo = new THREE.BufferGeometry();
    this.start = new THREE.BufferAttribute(new Float32Array(n * 4).fill(-1e3), 4);
    this.vel = new THREE.BufferAttribute(new Float32Array(n * 4), 4);
    this.kind = new THREE.BufferAttribute(new Float32Array(n * 4), 4);
    for (const a of [this.start, this.vel, this.kind]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('aStart', this.start);
    geo.setAttribute('aVel', this.vel);
    geo.setAttribute('aKind', this.kind);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uTime: { value: 0 }, uScale: { value: 512 } },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 11;
    this.points.visible = false;
  }

  /** Pixels per meter at one meter from the camera. */
  setScale(scale: number): void {
    this.mat.uniforms.uScale.value = scale;
  }

  /** The foam gun lands at `point` (surface normal `n`, coming along `dir`) for dt seconds: bubbles rise, flecks fly. */
  soap(dt: number, point: THREE.Vector3, n: THREE.Vector3, dir: THREE.Vector3): void {
    this.owe.bubble += BUBBLES.bubble.rate * dt;
    this.owe.fleck += BUBBLES.fleck.rate * dt;
    for (; this.owe.bubble >= 1; this.owe.bubble--) this.bubble(point, n, 0.02);
    const f = BUBBLES.fleck;
    for (; this.owe.fleck >= 1; this.owe.fleck--) {
      const r = this.rand;
      const speed = this.pick(f.speed);
      // Off the surface, partly along the bounce of the stream, and a little to any side.
      this.v.copy(dir).addScaledVector(n, -2 * dir.dot(n)).multiplyScalar(0.4 * speed).addScaledVector(n, speed);
      this.v.add(this.randomSide(n).multiplyScalar(0.35 * speed * r()));
      this.p.copy(point).addScaledVector(n, 0.004 * this.k);
      this.add(KIND.fleck, this.p, this.v, this.pick(f.size), this.pick(f.life), f.gravity, this.time);
    }
    this.end();
  }

  /** The water rinses at `point` where `foam` (0–1) shows: suds fly off and slide down, and a few bubbles go up. */
  rinse(dt: number, point: THREE.Vector3, n: THREE.Vector3, foam: number): void {
    const s = BUBBLES.suds;
    const amount = Math.min(1, Math.max(0, foam));
    this.owe.suds += s.rate * amount * dt;
    this.owe.bubble += BUBBLES.bubble.rate * 0.5 * amount * dt;
    for (; this.owe.bubble >= 1; this.owe.bubble--) this.bubble(point, n, 0.03);
    for (; this.owe.suds >= 1; this.owe.suds--) {
      const r = this.rand;
      if (r() < s.slide) {
        // Slides down the surface from somewhere in the spot, slowly, and fades.
        this.p.copy(point).add(this.randomSide(n).multiplyScalar(0.035 * this.k * r())).addScaledVector(n, 0.003 * this.k);
        this.v.copy(downhill(n, r(), this.down)).multiplyScalar(this.pick(s.slideSpeed));
        this.add(KIND.suds, this.p, this.v, this.pick(s.size) * 0.8, this.pick(s.slideLife), 0, this.time);
      } else {
        const speed = this.pick(s.speed);
        this.v.copy(n).multiplyScalar(speed).addScaledVector(UP, 0.15).add(this.randomSide(n).multiplyScalar(0.25 * r()));
        this.p.copy(point).addScaledVector(n, 0.006 * this.k);
        this.add(KIND.suds, this.p, this.v, this.pick(s.size), this.pick(s.life), s.gravity, this.time);
      }
    }
    this.end();
  }

  /** A part is soaped all over: `count` bubbles rise off its spots, starting `delay` seconds from now. */
  burst(spots: SparkleSpot[], count: number, delay = 0): void {
    if (spots.length === 0) return;
    const r = this.rand;
    const b = BUBBLES.bubble;
    for (let i = 0; i < count; i++) {
      const spot = spots[Math.floor(r() * spots.length)];
      const born = this.time + delay + r() * BUBBLES.burst.spread;
      this.p.copy(spot.point).addScaledVector(spot.normal, (0.005 + 0.015 * r()) * this.k);
      this.p.add(this.randomSide(spot.normal).multiplyScalar(0.03 * this.k * r()));
      this.v.copy(spot.normal).multiplyScalar(0.02).addScaledVector(UP, this.pick(b.rise));
      this.add(KIND.bubble, this.p, this.v, this.pick(b.size), this.pick(BUBBLES.burst.life), 0, born);
    }
    this.end();
  }

  update(dt: number): void {
    this.time += dt;
    this.mat.uniforms.uTime.value = this.time;
    this.points.visible = this.time < this.lastEnd;
  }

  /** Whether anything still floats, flies or slides (or is yet to start). */
  get busy(): boolean {
    return this.points.visible;
  }

  /** One bubble off the foam at `point`, from within `reach` m of it. */
  private bubble(point: THREE.Vector3, n: THREE.Vector3, reach: number): void {
    const b = BUBBLES.bubble;
    const r = this.rand;
    this.p.copy(point).addScaledVector(n, (0.004 + 0.008 * r()) * this.k);
    this.p.add(this.randomSide(n).multiplyScalar(reach * this.k * r()));
    this.v.copy(n).multiplyScalar(0.03).addScaledVector(UP, this.pick(b.rise)).add(this.randomSide(n).multiplyScalar(0.02 * r()));
    this.add(KIND.bubble, this.p, this.v, this.pick(b.size), this.pick(b.life), 0, this.time);
  }

  /** A unit vector along the surface with normal `n`, any way round. */
  private randomSide(n: THREE.Vector3): THREE.Vector3 {
    const a = this.rand() * Math.PI * 2;
    this.side.set(Math.cos(a), Math.sin(a) * 0.7, Math.sin(a + 1.3));
    this.side.addScaledVector(n, -this.side.dot(n));
    return this.side.lengthSq() > 1e-6 ? this.side.normalize() : this.side.set(1, 0, 0);
  }

  private pick(range: number[]): number {
    return range[0] + this.rand() * (range[1] - range[0]);
  }

  private add(kind: number, p: THREE.Vector3, v: THREE.Vector3, size: number, life: number, gravity: number, born: number): void {
    const i = this.next;
    this.next = (this.next + 1) % BUBBLES.max;
    const k = this.k;
    this.start.setXYZW(i, p.x, p.y, p.z, born);
    this.vel.setXYZW(i, v.x * k, v.y * k, v.z * k, size * k);
    this.kind.setXYZW(i, kind, life, this.rand(), gravity * k);
    this.lastEnd = Math.max(this.lastEnd, born + life);
  }

  /** New particles go to the GPU. */
  private end(): void {
    this.start.needsUpdate = true;
    this.vel.needsUpdate = true;
    this.kind.needsUpdate = true;
    this.points.visible = true;
  }
}
