import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { droplet, type Drop, REACTION } from './reaction';

/**
 * Level 2's pig, `public/models/pig.glb` (made by tools/blender/models.py, see docs/art/models.md): 0.72 × 1.20 ×
 * 0.92 m, facing +z with its head turned 35° to its left, its origin under the hooves. Seven washable parts, each a
 * mesh with its own material, a second unwrap (uv1) and its occlusion baked into it.
 */
export const PIG = {
  url: `${import.meta.env.BASE_URL}models/pig.glb`,
  draco: `${import.meta.env.BASE_URL}draco/`,
  /** Meters per texel of the dirt masks, before the atlas scales them to fit. */
  texel: 0.002,
  /**
   * Its turn on the table: its body points toward the camera's left and its turned head looks at the camera, three
   * quarters on, as in the concept.
   */
  turn: THREE.MathUtils.degToRad(-60),
  /** Where it stands on the turntable (x, z): a little toward the camera, so the fence fits behind it. */
  spot: { x: 0, z: 0.05 },
  /** Its size in its own frame, meters: across (x), nose to tail (z), and its height. */
  size: { width: 0.72, length: 1.2, height: 0.92 },
};

/** Loads the pig: its root node, `pig`, with the seven washable meshes under it. */
export async function loadPig(): Promise<THREE.Object3D> {
  const draco = new DRACOLoader().setDecoderPath(PIG.draco);
  const loader = new GLTFLoader().setDRACOLoader(draco);
  try {
    const gltf = await loader.loadAsync(PIG.url);
    const pig = gltf.scene.getObjectByName('pig') ?? gltf.scene;
    pig.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
    });
    return pig;
  } finally {
    draco.dispose();
  }
}

/** A small seeded random generator (mulberry32), so the drops fly the same way every time. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The water the pig shakes off: drops leave random points of its back and flanks (from the meshes' dirtPos and
 * dirtNormal, in the atlas's space), flung outward, up, and round the way the body rolls about its long axis.
 */
export function flingDrops(meshes: THREE.Mesh[], axis: { point: THREE.Vector3; dir: THREE.Vector3 }, minY: number, seed = 7): Drop[] {
  const rnd = random(seed);
  const sources = meshes.map((m) => ({ pos: m.geometry.getAttribute('dirtPos'), nrm: m.geometry.getAttribute('dirtNormal') })).filter((s) => s.pos && s.nrm);
  const total = sources.reduce((n, s) => n + s.pos.count, 0);
  const drops: Drop[] = [];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const round = new THREE.Vector3();
  for (let tries = 0; drops.length < REACTION.drops.count && tries < REACTION.drops.count * 40; tries++) {
    let k = Math.floor(rnd() * total);
    const s = sources.find((src) => (k < src.pos.count ? true : ((k -= src.pos.count), false)))!;
    p.fromBufferAttribute(s.pos, k);
    n.fromBufferAttribute(s.nrm, k);
    if (p.y < minY || n.y < -0.2) continue;
    // Round the long axis, one way or the other: the shake rolls both ways.
    round.subVectors(p, axis.point).cross(axis.dir).normalize().multiplyScalar((rnd() < 0.5 ? -1 : 1) * (0.5 + 0.6 * rnd()));
    const out = 0.7 + 0.9 * rnd();
    const up = 0.6 + 0.8 * rnd();
    drops.push({
      from: [p.x + n.x * 0.01, p.y + n.y * 0.01, p.z + n.z * 0.01],
      velocity: [n.x * out + round.x, n.y * out + up + round.y, n.z * out + round.z],
      delay: REACTION.drops.over * Math.pow(rnd(), 1.6),
    });
  }
  return drops;
}

/** How big the drops are: a radius in meters, each between these, shrinking as it fades. */
const DROP_R = [0.006, 0.012] as const;

/**
 * The drops as little balls of water, lit like the rest of the scene, so they catch the light against the bright pink
 * and the lawn (soft white dots were lost there). Only the drops in the air are drawn.
 */
export class Droplets {
  readonly mesh: THREE.InstancedMesh;
  private readonly radius: number[];
  private readonly m = new THREE.Matrix4();

  constructor(
    private readonly drops: Drop[],
    seed = 11,
  ) {
    const rnd = random(seed);
    this.radius = drops.map(() => DROP_R[0] + (DROP_R[1] - DROP_R[0]) * rnd());
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.8, 0.9, 1.0),
      roughness: 0.05,
      metalness: 0,
      transparent: true,
      opacity: 0.8,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), mat, Math.max(1, drops.length));
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  /** Places the drops as they fly `t` seconds into the finale; returns whether any is still in the air. */
  show(t: number): boolean {
    let n = 0;
    this.drops.forEach((d, i) => {
      const at = droplet(d, t);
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
