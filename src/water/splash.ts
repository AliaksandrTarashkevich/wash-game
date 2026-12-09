import * as THREE from 'three';
import { mulberry32 } from '../rand';
import { TABLE } from '../props';
import { fanFrame } from '../spray/hand';
import { DROPS_CAP, MIST_CAP, WATER_LOOKS, type SplashLook } from './look';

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

/** The drops and mist dots of the water as it was (`now`); a look may ask for more, up to DROPS_CAP and MIST_CAP. */
const MIST = 100;
const DROP_RATE = 650;
const MIST_RATE = 60;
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

const FOAM_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// Foam spreading over the surface from the strip where the water lands: streaks race outward, the edge is ragged and
// reaches farther downhill, where the water runs. Meters on the patch; the strip runs along x.
const FOAM_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAlpha;
uniform float uReach;
uniform float uFoam;
uniform vec2 uSize;
uniform vec2 uDown;
varying vec2 vUv;
float fHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float fNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(fHash(i), fHash(i + vec2(1.0, 0.0)), u.x), mix(fHash(i + vec2(0.0, 1.0)), fHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec2 p = (vUv - 0.5) * uSize;
  vec2 q = vec2(max(abs(p.x) - uReach, 0.0), p.y);
  float d = length(q);
  // Downhill the water runs on: the foam reaches up to twice as far.
  float down = max(dot(q / max(d, 1e-5), uDown), 0.0);
  float r = d / (uFoam * (1.0 + down));
  float n = fNoise(vec2(p.x * 38.0 + sign(p.y) * 17.0, d * 30.0 - uTime * 2.6));
  float m = fNoise(vec2(p.x * 90.0, p.y * 90.0 - uTime * 1.5));
  float edge = 1.0 - smoothstep(0.45, 1.0, r + (n - 0.5) * 0.55);
  float bubbles = 1.0 - 0.6 * smoothstep(0.6, 0.85, m) * smoothstep(0.15, 0.5, r);
  float a = uAlpha * edge * bubbles * (0.55 + 0.45 * n) * (1.0 - 0.35 * smoothstep(0.0, 0.25, r) * (1.0 - n));
  if (a < 0.004) discard;
  gl_FragColor = vec4(vec3(0.93, 0.96, 1.0) * (0.85 + 0.3 * n), a);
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
  private readonly dropMat: THREE.MeshStandardMaterial;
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
  /** For what the water as it was never had, so its own random sequence stays as it was. */
  private readonly rnd2 = mulberry32(29);
  private look: SplashLook = WATER_LOOKS.now.splash;
  private pointScale = 512;
  private readonly foam: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly foamX = new THREE.Vector3();
  private readonly foamY = new THREE.Vector3();
  private readonly foamZ = new THREE.Vector3();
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
    this.dropMat = new THREE.MeshStandardMaterial({
      color: '#ffffff', emissive: '#cfe8ff', emissiveIntensity: 0.45, roughness: 0.04, transparent: true, opacity: 0.88,
    });
    this.dropMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), this.dropMat, DROPS_CAP);
    this.dropMesh.frustumCulled = false;
    this.dropMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < DROPS_CAP; i++) {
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
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MIST_CAP * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(MIST_CAP), 1).setUsage(THREE.DynamicDrawUsage));
    const sizes = new Float32Array(MIST_CAP);
    for (let i = 0; i < MIST_CAP; i++) {
      sizes[i] = 0.06 + (i < MIST ? this.rnd() : this.rnd2()) * 0.06;
      this.mistVel.push(new THREE.Vector3());
      this.mistAge.push(Infinity);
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

    this.foam = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.ShaderMaterial({
        vertexShader: FOAM_VERT,
        fragmentShader: FOAM_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uAlpha: { value: 0 },
          uReach: { value: 0 },
          uFoam: { value: 0.05 },
          uSize: { value: new THREE.Vector2(1, 1) },
          uDown: { value: new THREE.Vector2(0, -1) },
        },
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    this.foam.name = 'foam';
    this.foam.visible = false;
    this.foam.frustumCulled = false;
    this.group.add(this.foam);
    this.setLook(this.look);
  }

  /** How the splash looks (look.ts): how many drops, how big and bright, the mist, the foam. */
  setLook(look: SplashLook): void {
    this.look = look;
    this.dropMesh.count = look.maxDrops;
    this.nextDrop %= look.maxDrops;
    this.dropMat.emissiveIntensity = look.dropGlow;
    this.dropMat.opacity = look.dropOpacity;
    this.mist.geometry.setDrawRange(0, look.mistMax);
    this.nextMist %= look.mistMax;
    const blending = look.mistBlend === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending;
    if (this.mistMat.blending !== blending) {
      this.mistMat.blending = blending;
      this.mistMat.needsUpdate = true;
    }
    this.mistMat.uniforms.uScale.value = this.pointScale * look.mistSize;
  }

  /** Pixels per world unit at distance 1, for sizing the mist: the drawing buffer's height over 2·tan(fov/2). */
  setPointScale(scale: number): void {
    this.pointScale = scale;
    this.mistMat.uniforms.uScale.value = scale * this.look.mistSize;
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
    const life = this.look.mistLife;
    return (
      this.drops.some((d) => d.alive) ||
      this.bits.some((b) => b.alive) ||
      this.mistAge.some((a) => a < life) ||
      this.foam.material.uniforms.uAlpha.value > 0.01
    );
  }

  /** A point on the line the water lands along. */
  private landing(e: SplashEmitter, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(e.point).addScaledVector(this.along, (this.rnd() - 0.5) * 2 * e.reach);
  }

  private spawnDrop(e: SplashEmitter): void {
    const d = this.drops[this.nextDrop];
    this.nextDrop = (this.nextDrop + 1) % this.look.maxDrops;
    const r = this.rnd;
    const look = this.look;
    const vertical = Math.abs(e.normal.y) < 0.5;
    d.alive = true;
    d.age = 0;
    d.runoff = vertical && r() < look.runoff;
    this.landing(e, d.p).addScaledVector(e.normal, 0.004);
    d.p.x += (r() - 0.5) * 0.03;
    d.p.y += (r() - 0.5) * 0.03;
    d.p.z += (r() - 0.5) * 0.03 * Math.abs(e.normal.x);
    if (d.runoff) {
      d.p.y -= r() * 0.02;
      d.v.set((r() - 0.5) * 0.02, -0.15 - r() * 0.25, 0).addScaledVector(e.normal, 0.01);
      d.life = (0.6 + r() * 0.9) * look.dropLife;
      d.size = (0.0018 + r() * 0.0025) * look.dropSize;
    } else {
      // Bounce back off the surface, mostly toward where the water came from, and up.
      d.v.copy(e.normal).multiplyScalar(0.35 + r() * 0.9);
      d.v.addScaledVector(e.incoming, -(0.2 + r() * 0.9));
      d.v.x += (r() - 0.5) * 1.4;
      d.v.y += (r() - 0.25) * 1.3;
      d.v.z += (r() - 0.5) * 0.4;
      d.v.multiplyScalar(0.3 + r() * 0.6).multiplyScalar(look.dropSpeed);
      d.life = (0.18 + r() * 0.36) * look.dropLife;
      d.size = (0.0011 + r() * 0.0028) * look.dropSize;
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
    this.nextMist = (this.nextMist + 1) % this.look.mistMax;
    const r = this.rnd;
    const at = this.landing(e, this.dir);
    pos[i * 3] = at.x + (r() - 0.5) * 0.08 + e.normal.x * 0.02;
    pos[i * 3 + 1] = at.y + (r() - 0.4) * 0.08;
    pos[i * 3 + 2] = at.z + (r() - 0.5) * 0.08 * Math.abs(e.normal.x) + e.normal.z * (0.015 + r() * 0.04);
    this.mistVel[i].copy(e.normal).multiplyScalar(0.02 + r() * 0.05);
    this.mistVel[i].x += (r() - 0.5) * 0.06;
    this.mistVel[i].y += 0.01 + r() * 0.03;
    this.mistVel[i].multiplyScalar(this.look.mistSpeed);
    this.mistAge[i] = 0;
  }

  /** The foam follows the strip while the water lands, then fades where it was. */
  private updateFoam(dt: number, emit: SplashEmitter | null): void {
    const u = this.foam.material.uniforms;
    const target = emit ? this.look.foam : 0;
    u.uAlpha.value += (target - u.uAlpha.value) * (1 - Math.exp(-dt / (emit ? 0.06 : 0.22)));
    if (target === 0 && u.uAlpha.value < 0.01) u.uAlpha.value = 0;
    u.uTime.value += dt;
    this.foam.visible = u.uAlpha.value > 0.01;
    if (!emit || this.look.foam === 0) return;
    // The patch lies on the surface: x along the strip as it lands, z out of the surface.
    const z = this.foamZ.copy(emit.normal).normalize();
    const x = this.foamX.copy(this.along).addScaledVector(z, -this.along.dot(z));
    if (x.lengthSq() < 1e-8) x.set(1, 0, 0).addScaledVector(z, -z.x);
    x.normalize();
    const y = this.foamY.crossVectors(z, x);
    this.m.makeBasis(x, y, z);
    this.foam.quaternion.setFromRotationMatrix(this.m);
    this.foam.position.copy(emit.point).addScaledVector(z, 0.003);
    const size = this.look.foamSize;
    // Room for the foam running twice as far downhill, whichever way the strip lies.
    this.foam.scale.set(2 * (emit.reach + 2 * size), 4 * size, 1);
    u.uReach.value = emit.reach;
    u.uFoam.value = size;
    u.uSize.value.set(this.foam.scale.x, this.foam.scale.y);
    // Down the surface, in the patch's own axes.
    u.uDown.value.set(-x.y, -y.y);
    if (u.uDown.value.lengthSq() > 1e-6) u.uDown.value.normalize();
  }

  update(dt: number, emit: SplashEmitter | null): void {
    const posAttr = this.mist.geometry.attributes.position as THREE.BufferAttribute;
    const alphaAttr = this.mist.geometry.attributes.aAlpha as THREE.BufferAttribute;
    const pos = posAttr.array as Float32Array;
    const alpha = alphaAttr.array as Float32Array;

    if (emit) {
      // The line the fan's strip lands along: square to the stream, turned as the lance is.
      this.along.copy(fanFrame(emit.incoming, emit.turn ?? 0).spread);
      this.dropAcc += dt * DROP_RATE * this.look.drops;
      for (; this.dropAcc >= 1; this.dropAcc--) this.spawnDrop(emit);
      this.mistAcc += dt * MIST_RATE * this.look.mist;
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
    this.updateFoam(dt, emit);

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

    const mistLife = this.look.mistLife;
    for (let i = 0; i < MIST_CAP; i++) {
      const age = (this.mistAge[i] += dt);
      if (age >= mistLife) {
        alpha[i] = 0;
        continue;
      }
      pos[i * 3] += this.mistVel[i].x * dt;
      pos[i * 3 + 1] += this.mistVel[i].y * dt;
      pos[i * 3 + 2] += this.mistVel[i].z * dt;
      const t = age / mistLife;
      alpha[i] = this.look.mistAlpha * Math.min(1, t * 6) * (1 - t);
    }
    posAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
  }
}
