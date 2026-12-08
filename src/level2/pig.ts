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

/** The drops as points: they show only while they fly. */
export class Droplets {
  readonly points: THREE.Points;
  private readonly position: THREE.BufferAttribute;
  private readonly color: THREE.BufferAttribute;

  constructor(
    private readonly drops: Drop[],
    texture: THREE.Texture,
  ) {
    const g = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(drops.length * 3), 3);
    this.color = new THREE.BufferAttribute(new Float32Array(drops.length * 4), 4);
    g.setAttribute('position', this.position);
    g.setAttribute('color', this.color);
    const mat = new THREE.PointsMaterial({
      size: 0.018,
      map: texture,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      color: new THREE.Color(0.92, 0.97, 1.0),
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  /** Places the drops as they fly `t` seconds into the finale; returns whether any is still in the air. */
  show(t: number): boolean {
    let flying = false;
    this.drops.forEach((d, i) => {
      const at = droplet(d, t);
      if (at) {
        flying = true;
        this.position.setXYZ(i, at.position[0], at.position[1], at.position[2]);
      }
      this.color.setXYZW(i, 1, 1, 1, at ? at.alpha : 0);
    });
    this.position.needsUpdate = true;
    this.color.needsUpdate = true;
    this.points.visible = flying;
    return flying;
  }

  hide(): void {
    this.points.visible = false;
  }
}
