import * as THREE from 'three';
import { mulberry32 } from '../rand';
import { TABLE } from '../props';
import { fanFrame } from '../spray/hand';

/** Where the water lands this frame, in world space. */
export interface SplashEmitter {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  incoming: THREE.Vector3;
  /** Half the length of the line the water lands along, square to the stream: the fan's strip. */
  reach: number;
  /** How far the fan's strip is turned from upright around the stream, in radians (FanTurn); upright without it. */
  turn?: number;
}

/** How much of each layer [mud, grime, moss] shows where the spot is cutting in, 0..1. */
export type DirtLevels = [number, number, number];

interface Drop {
  p: THREE.Vector3;
  v: THREE.Vector3;
  age: number;
  life: number;
  size: number;
  runoff: boolean;
  alive: boolean;
}

interface Bit {
  p: THREE.Vector3;
  v: THREE.Vector3;
  spin: THREE.Quaternion;
  turn: THREE.Vector3;
  age: number;
  life: number;
  size: number;
  alive: boolean;
}

const DROPS = 420;
const MIST = 100;
const DROP_RATE = 650;
const MIST_RATE = 60;
const MIST_LIFE = 1.6;
const GRAVITY = -2.4;
/**
 * Muddy drops and flakes knocked off: how many at most, how many a second off a full layer, and their colors per layer
 * (mud, grime, moss), lighter than the dirt on the wall so they show against it.
 */
const BITS = 260;
const BIT_RATE = 300;
const BIT_COLORS = ['#9a6a40', '#86705a', '#8f9a34'].map((c) => new THREE.Color(c));

const MIST_VERT = /* glsl */ `
attribute float aAlpha;
attribute float aSize;
uniform float uScale;
varying float vAlpha;
void main() {
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const MIST_FRAG = /* glsl */ `
uniform sampler2D uDot;
varying float vAlpha;
void main() {
  float a = texture2D(uDot, gl_PointCoord).a * vAlpha;
  // Additive blending already multiplies the color by alpha (SRC_ALPHA, ONE), as in the look test's mist.
  gl_FragColor = vec4(1.0, 1.0, 1.0, a);
}
`;

/**
 * Droplets, mist and knocked-off bits of dirt where the stream lands, along the fan's strip. World space; emits only
 * while water is landing, and dirt only while there is dirt where the spot cuts in.
 */
export class Splash {
  readonly group = new THREE.Group();
  /** World height of the top of the base, where drops landing on it vanish. A thick base lifts it above TABLE.H. */
  tableTop = TABLE.H;
  private readonly drops: Drop[] = [];
  private readonly dropMesh: THREE.InstancedMesh;
  private readonly bits: Bit[] = [];
  private readonly bitMesh: THREE.InstancedMesh;
  private bitAcc = 0;
  private nextBit = 0;
  private readonly dirt: DirtLevels = [0, 0, 0];
  private readonly along = new THREE.Vector3();
  private readonly turnQ = new THREE.Quaternion();
  private readonly tint = new THREE.Color();
  private readonly mist: THREE.Points;
  private readonly mistMat: THREE.ShaderMaterial;
  private readonly mistVel: THREE.Vector3[] = [];
  private readonly mistAge: number[] = [];
  private readonly rnd = mulberry32(13);
  private dropAcc = 0;
  private mistAcc = 0;
  private nextDrop = 0;
  private nextMist = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private static readonly UP = new THREE.Vector3(0, 1, 0);

  constructor(dot: THREE.Texture) {
    const dropMat = new THREE.MeshStandardMaterial({
      color: '#ffffff', emissive: '#cfe8ff', emissiveIntensity: 0.45, roughness: 0.04, transparent: true, opacity: 0.88,
    });
    this.dropMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), dropMat, DROPS);
    this.dropMesh.frustumCulled = false;
    this.dropMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < DROPS; i++) {
      this.drops.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), age: 0, life: 1, size: 0, runoff: false, alive: false });
      this.dropMesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
    }
    this.group.add(this.dropMesh);

    this.bitMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.35 }), BITS);
    this.bitMesh.frustumCulled = false;
    this.bitMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < BITS; i++) {
      this.bits.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), spin: new THREE.Quaternion(), turn: new THREE.Vector3(), age: 0, life: 1, size: 0, alive: false });
      this.bitMesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
      this.bitMesh.setColorAt(i, BIT_COLORS[1]);
    }
    this.group.add(this.bitMesh);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MIST * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(MIST), 1).setUsage(THREE.DynamicDrawUsage));
    const sizes = new Float32Array(MIST);
    for (let i = 0; i < MIST; i++) {
      sizes[i] = 0.06 + this.rnd() * 0.06;
      this.mistVel.push(new THREE.Vector3());
      this.mistAge.push(MIST_LIFE);
    }
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    this.mistMat = new THREE.ShaderMaterial({
      vertexShader: MIST_VERT,
      fragmentShader: MIST_FRAG,
      uniforms: { uDot: { value: dot }, uScale: { value: 512 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.mist = new THREE.Points(geo, this.mistMat);
    this.mist.frustumCulled = false;
    this.group.add(this.mist);
  }

  /** Pixels per world unit at distance 1, for sizing the mist: the drawing buffer's height over 2·tan(fov/2). */
  setPointScale(scale: number): void {
    this.mistMat.uniforms.uScale.value = scale;
  }

  /** What shows where the spot cuts in, or null: bits of it fly off with the water. */
  setDirt(levels: DirtLevels | null): void {
    for (let l = 0; l < 3; l++) this.dirt[l] = levels ? levels[l] : 0;
  }

  /** The dirt showing where the spot cuts in, as last set, and how many bits are in the air. */
  get dirtState(): { levels: number[]; flying: number } {
    return { levels: [...this.dirt], flying: this.bits.filter((b) => b.alive).length };
  }

  /** Whether any drop, bit of dirt or wisp of mist is still in the air. */
  get busy(): boolean {
    return this.drops.some((d) => d.alive) || this.bits.some((b) => b.alive) || this.mistAge.some((a) => a < MIST_LIFE);
  }

  /** A point on the line the water lands along. */
  private landing(e: SplashEmitter, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(e.point).addScaledVector(this.along, (this.rnd() - 0.5) * 2 * e.reach);
  }

  private spawnDrop(e: SplashEmitter): void {
    const d = this.drops[this.nextDrop];
    this.nextDrop = (this.nextDrop + 1) % DROPS;
    const r = this.rnd;
    const vertical = Math.abs(e.normal.y) < 0.5;
    d.alive = true;
    d.age = 0;
    d.runoff = vertical && r() < 0.18;
    this.landing(e, d.p).addScaledVector(e.normal, 0.004);
    d.p.x += (r() - 0.5) * 0.03;
    d.p.y += (r() - 0.5) * 0.03;
    d.p.z += (r() - 0.5) * 0.03 * Math.abs(e.normal.x);
    if (d.runoff) {
      d.p.y -= r() * 0.02;
      d.v.set((r() - 0.5) * 0.02, -0.15 - r() * 0.25, 0).addScaledVector(e.normal, 0.01);
      d.life = 0.6 + r() * 0.9;
      d.size = 0.0018 + r() * 0.0025;
    } else {
      // Bounce back off the surface, mostly toward where the water came from, and up.
      d.v.copy(e.normal).multiplyScalar(0.35 + r() * 0.9);
      d.v.addScaledVector(e.incoming, -(0.2 + r() * 0.9));
      d.v.x += (r() - 0.5) * 1.4;
      d.v.y += (r() - 0.25) * 1.3;
      d.v.z += (r() - 0.5) * 0.4;
      d.v.multiplyScalar(0.3 + r() * 0.6);
      d.life = 0.18 + r() * 0.36;
      d.size = 0.0011 + r() * 0.0028;
    }
  }

  /** A bit of dirt of layer l knocked off where the water lands: it flies back with the spray and tumbles down. */
  private spawnBit(e: SplashEmitter, l: number): void {
    const i = this.nextBit;
    const b = this.bits[i];
    this.nextBit = (this.nextBit + 1) % BITS;
    const r = this.rnd;
    b.alive = true;
    b.age = 0;
    this.landing(e, b.p).addScaledVector(e.normal, 0.003);
    b.v.copy(e.normal).multiplyScalar(0.4 + r() * 0.8);
    b.v.addScaledVector(e.incoming, -(0.1 + r() * 0.5));
    b.v.x += (r() - 0.5) * 0.9;
    b.v.y += (r() - 0.2) * 0.9;
    b.v.z += (r() - 0.5) * 0.3;
    b.v.multiplyScalar(0.35 + r() * 0.5);
    b.life = 0.3 + r() * 0.45;
    b.size = 0.0022 + r() * 0.003;
    b.spin.random();
    b.turn.set(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(30);
    this.bitMesh.setColorAt(i, this.tint.copy(BIT_COLORS[l]).multiplyScalar(0.75 + r() * 0.5));
  }

  private spawnMist(e: SplashEmitter, pos: Float32Array): void {
    const i = this.nextMist;
    this.nextMist = (this.nextMist + 1) % MIST;
    const r = this.rnd;
    const at = this.landing(e, this.dir);
    pos[i * 3] = at.x + (r() - 0.5) * 0.08 + e.normal.x * 0.02;
    pos[i * 3 + 1] = at.y + (r() - 0.4) * 0.08;
    pos[i * 3 + 2] = at.z + (r() - 0.5) * 0.08 * Math.abs(e.normal.x) + e.normal.z * (0.015 + r() * 0.04);
    this.mistVel[i].copy(e.normal).multiplyScalar(0.02 + r() * 0.05);
    this.mistVel[i].x += (r() - 0.5) * 0.06;
    this.mistVel[i].y += 0.01 + r() * 0.03;
    this.mistAge[i] = 0;
  }

  update(dt: number, emit: SplashEmitter | null): void {
    const posAttr = this.mist.geometry.attributes.position as THREE.BufferAttribute;
    const alphaAttr = this.mist.geometry.attributes.aAlpha as THREE.BufferAttribute;
    const pos = posAttr.array as Float32Array;
    const alpha = alphaAttr.array as Float32Array;

    if (emit) {
      // The line the fan's strip lands along: square to the stream, turned as the lance is.
      this.along.copy(fanFrame(emit.incoming, emit.turn ?? 0).spread);
      this.dropAcc += dt * DROP_RATE;
      for (; this.dropAcc >= 1; this.dropAcc--) this.spawnDrop(emit);
      this.mistAcc += dt * MIST_RATE;
      for (; this.mistAcc >= 1; this.mistAcc--) this.spawnMist(emit, pos);
      // From the top: moss covers mud, mud covers grime.
      const [mud, grime, moss] = this.dirt;
      const w = [mud * (1 - moss), grime * (1 - moss) * (1 - mud), moss];
      const all = w[0] + w[1] + w[2];
      this.bitAcc += dt * BIT_RATE * Math.min(1, all);
      for (; this.bitAcc >= 1; this.bitAcc--) {
        const pick = this.rnd() * all;
        this.spawnBit(emit, pick < w[0] ? 0 : pick < w[0] + w[1] ? 1 : 2);
      }
    } else {
      this.bitAcc = 0;
    }

    const tableR2 = TABLE.R * TABLE.R;
    this.drops.forEach((d, i) => {
      if (!d.alive) return;
      d.age += dt;
      if (!d.runoff) d.v.y += GRAVITY * dt;
      d.p.addScaledVector(d.v, dt);
      const onTable = d.p.x * d.p.x + d.p.z * d.p.z < tableR2;
      if (d.age > d.life || d.p.y < 0 || (onTable && d.p.y < this.tableTop)) {
        d.alive = false;
        this.dropMesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
        return;
      }
      const k = 1 - Math.pow(d.age / d.life, 3);
      const speed = d.v.length();
      const stretch = d.runoff ? 2.2 : 1 + Math.min(1.5, speed * 0.6);
      this.q.setFromUnitVectors(Splash.UP, speed > 1e-5 ? this.dir.copy(d.v).divideScalar(speed) : Splash.UP);
      this.s.set(d.size * k, d.size * k * stretch, d.size * k);
      this.dropMesh.setMatrixAt(i, this.m.compose(d.p, this.q, this.s));
    });
    this.dropMesh.instanceMatrix.needsUpdate = true;

    this.bits.forEach((b, i) => {
      if (!b.alive) return;
      b.age += dt;
      b.v.y += GRAVITY * 1.4 * dt;
      b.p.addScaledVector(b.v, dt);
      const onTable = b.p.x * b.p.x + b.p.z * b.p.z < tableR2;
      if (b.age > b.life || b.p.y < 0 || (onTable && b.p.y < this.tableTop)) {
        b.alive = false;
        this.bitMesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
        return;
      }
      // Muddy drops stretch along their flight like the water's; the smaller ones tumble as flakes.
      const k = 1 - Math.pow(b.age / b.life, 4);
      const speed = b.v.length();
      if (b.size > 0.0035 && speed > 1e-5) {
        this.q.setFromUnitVectors(Splash.UP, this.dir.copy(b.v).divideScalar(speed));
        this.s.set(b.size * k, b.size * k * (1 + Math.min(1.2, speed * 0.5)), b.size * k);
        this.bitMesh.setMatrixAt(i, this.m.compose(b.p, this.q, this.s));
      } else {
        this.turnQ.setFromAxisAngle(this.dir.copy(b.turn).normalize(), b.turn.length() * dt);
        b.spin.premultiply(this.turnQ);
        this.s.set(b.size * k, b.size * k * 0.55, b.size * k * 0.85);
        this.bitMesh.setMatrixAt(i, this.m.compose(b.p, b.spin, this.s));
      }
    });
    this.bitMesh.instanceMatrix.needsUpdate = true;
    if (this.bitMesh.instanceColor) this.bitMesh.instanceColor.needsUpdate = true;

    for (let i = 0; i < MIST; i++) {
      const age = (this.mistAge[i] += dt);
      if (age >= MIST_LIFE) {
        alpha[i] = 0;
        continue;
      }
      pos[i * 3] += this.mistVel[i].x * dt;
      pos[i * 3 + 1] += this.mistVel[i].y * dt;
      pos[i * 3 + 2] += this.mistVel[i].z * dt;
      const t = age / MIST_LIFE;
      alpha[i] = 0.3 * Math.min(1, t * 6) * (1 - t);
    }
    posAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
  }
}
