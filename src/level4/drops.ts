import * as THREE from 'three';
import { dropAt, type Drop, REACTION, SNEEZE, spinHop, spinTurn } from './reaction';

/** A small seeded random generator (mulberry32), so the drops fly the same way every time. */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const UP = new THREE.Vector3(0, 1, 0);

/**
 * The water flying off the puppy's coat as it spins round in the finale (on the finale's clock). Drops leave random
 * points of its coat (the meshes' dirtPos and dirtNormal, in the atlas's space, as it stands at rest), each from where
 * that point has turned to and hopped up to by the moment it sets off, flung out along the coat, round the way it
 * spins, and up. `axis`: a point on the vertical it turns about, in the same space; `minY`: no drops from below this.
 */
export function spinDrops(meshes: THREE.Mesh[], axis: THREE.Vector3, minY: number, seed = 5): Drop[] {
  const rnd = random(seed);
  const sources = meshes.map((m) => ({ pos: m.geometry.getAttribute('dirtPos'), nrm: m.geometry.getAttribute('dirtNormal') })).filter((s) => s.pos && s.nrm);
  const total = sources.reduce((n, s) => n + s.pos.count, 0);
  const drops: Drop[] = [];
  if (!total) return drops;
  const { start } = REACTION.spin;
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const round = new THREE.Vector3();
  for (let tries = 0; drops.length < REACTION.drops.count && tries < REACTION.drops.count * 40; tries++) {
    let k = Math.floor(rnd() * total);
    const s = sources.find((src) => (k < src.pos.count ? true : ((k -= src.pos.count), false)))!;
    p.fromBufferAttribute(s.pos, k);
    n.fromBufferAttribute(s.nrm, k);
    if (p.y < minY || n.y < -0.2) continue;
    // Through the fastest part of the spin.
    const delay = start + 0.1 + REACTION.drops.over * Math.pow(rnd(), 1.3);
    const turn = spinTurn(delay);
    p.sub(axis).applyAxisAngle(UP, turn).add(axis);
    p.y += spinHop(delay);
    n.applyAxisAngle(UP, turn);
    // The coat's own speed round the axis (ω × r), a little less: the drop slips as it leaves.
    const omega = (spinTurn(delay + 0.01) - spinTurn(delay - 0.01)) / 0.02;
    round.set(p.z - axis.z, 0, -(p.x - axis.x)).multiplyScalar(omega * 0.55);
    const out = 0.4 + 0.8 * rnd();
    const lift = 0.5 + 0.9 * rnd();
    drops.push({
      from: [p.x + n.x * 0.01, p.y + n.y * 0.01, p.z + n.z * 0.01],
      velocity: [n.x * out + round.x, n.y * out + lift, n.z * out + round.z],
      delay,
    });
  }
  return drops;
}

/**
 * The spray of a sneeze, on the sneeze's own clock (0 as it breathes in): out of its nose at the "choo", back along
 * the water towards the camera (`back`, unit), fanned out; then flung off its two ears as it shakes its head. `left`:
 * the puppy's own left, unit. Points and directions in the drops' space.
 */
export function sneezeDrops(nose: THREE.Vector3, ears: readonly [THREE.Vector3, THREE.Vector3], back: THREE.Vector3, left: THREE.Vector3, seed = 3): Drop[] {
  const rnd = random(seed);
  const drops: Drop[] = [];
  const side = new THREE.Vector3().crossVectors(UP, back).normalize();
  const v = new THREE.Vector3();
  for (let i = 0; i < SNEEZE.drops.nose; i++) {
    v.copy(back)
      .multiplyScalar(1.4 + 1.6 * rnd())
      .addScaledVector(side, (rnd() - 0.5) * 1.3)
      .addScaledVector(UP, 0.2 + 0.9 * rnd());
    drops.push({ from: [nose.x, nose.y, nose.z], velocity: [v.x, v.y, v.z], delay: SNEEZE.choo.at + 0.06 * rnd() });
  }
  for (let i = 0; i < SNEEZE.drops.ears; i++) {
    const which = i % 2;
    const ear = ears[which];
    v.copy(left)
      .multiplyScalar((which === 0 ? 1 : -1) * (0.9 + 1.2 * rnd()))
      .addScaledVector(UP, 0.4 + 0.8 * rnd())
      .addScaledVector(back, 0.2 + 0.5 * rnd());
    const delay = SNEEZE.shake.start + SNEEZE.shake.length * 0.6 * rnd();
    drops.push({ from: [ear.x, ear.y, ear.z], velocity: [v.x, v.y, v.z], delay });
  }
  return drops;
}

/** How big the drops are: a radius in meters, each between these, shrinking as it fades. */
const DROP_R = [0.005, 0.011] as const;

/**
 * Drops as little balls of water, lit like the rest of the scene (as the pig's), drawn only while in the air. One
 * cloud is given its drops once (the finale's) or anew each time (a sneeze's), and placed by its own clock.
 */
export class DropCloud {
  readonly mesh: THREE.InstancedMesh;
  private drops: Drop[] = [];
  private radius: number[] = [];
  private readonly m = new THREE.Matrix4();

  constructor(
    private readonly capacity: number,
    private readonly life: number,
    private readonly seed = 11,
  ) {
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.8, 0.9, 1.0),
      roughness: 0.05,
      metalness: 0,
      transparent: true,
      opacity: 0.8,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), mat, Math.max(1, capacity));
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  /** Gives it its drops (at most its capacity). */
  set(drops: Drop[]): this {
    const rnd = random(this.seed);
    this.drops = drops.slice(0, this.capacity);
    this.radius = this.drops.map(() => DROP_R[0] + (DROP_R[1] - DROP_R[0]) * rnd());
    return this;
  }

  /** Places the drops as they fly `t` seconds into their clock; returns whether any is still in the air. */
  show(t: number): boolean {
    let n = 0;
    this.drops.forEach((d, i) => {
      const at = dropAt(d, t, this.life);
      if (!at) return;
      const r = this.radius[i] * (0.4 + 0.6 * at.alpha);
      this.m.makeScale(r, r, r).setPosition(at.position[0], at.position[1], at.position[2]);
      this.mesh.setMatrixAt(n++, this.m);
    });
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = n > 0;
    return n > 0;
  }

  hide(): void {
    this.mesh.count = 0;
    this.mesh.visible = false;
  }
}
