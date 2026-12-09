import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshHit, type SourceFilter } from '../spray/meshHit';

/**
 * Level 3's diorama, `public/models/cottage.glb` (made by tools/blender/cottage.py, see docs/art/cottage.md): the
 * cottage and its garden on a 2 m turntable, 25 washable parts, and the tiny cleaner who walks it.
 */
export const COTTAGE = {
  url: '/models/cottage.glb',
  cleanerUrl: '/models/cleaner.glb',
  dracoPath: '/draco/',
  /** The turntable's walnut top: radius and height (the same numbers as buildTurntable). */
  tableR: 0.945,
  tableY: 0.1209,
  /** How far from the axis the cleaner's centre may go: his body stays on the table. */
  edge: 0.92,
  /** Where he starts: at the front of the garden, on the path, looking at the house. */
  start: new THREE.Vector3(0.12, 0.2, 0.62),
  startYaw: Math.PI,
};

/** Scenery he walks through and the camera passes: grass, flowers, bushes, the tree's crown, curtains behind glass. */
export const SOFT = new Set(['grass', 'flowers', 'leaves', 'tree_leaves', 'curtains']);

/**
 * What stops him but not the camera: the garden's low fence, all posts and gaps. The camera looks over it, rather than
 * jumping in and out at every post as he walks along it.
 */
export const SEE_OVER = new Set(['wash:fence_left', 'wash:fence_right']);

/** Whether a mesh of the model, by its name (modelName), stops the camera. */
export function stopsCamera(name: string): boolean {
  return !SOFT.has(name) && !SEE_OVER.has(name);
}

/**
 * A mesh's own name as the model names it. GLTFLoader drops ':' (`wash:door` arrives as `washdoor`, with the original in
 * userData.name) and names the pieces of a many-material mesh `name_1`, `name_2` under a group called `name`.
 */
export function modelName(o: THREE.Object3D): string {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) {
    const n = (p.userData.name as string | undefined) ?? p.name;
    if (n) return n.replace(/(?:[._]\d+)+$/, '');
  }
  return '';
}

export interface Cottage {
  /** The whole diorama, turntable included, standing on y = 0. */
  root: THREE.Object3D;
  /** Every mesh of the diorama; a mesh's index is its source index in `hits`. */
  meshes: THREE.Mesh[];
  /** The washable parts by key (`userData.washPart`), with their labels for the list. */
  parts: Map<string, { mesh: THREE.Mesh; label: string; maskSize: number }>;
  /** Everything the stream can land on, in world space. */
  hits: MeshHit;
  /** What blocks and carries the cleaner: everything but SOFT scenery. */
  solid: SourceFilter;
  /** What stops the camera: what is solid but the low fence, which it looks over. */
  camera: SourceFilter;
  /** The cleaner figure, feet at its origin, facing +z. */
  cleaner: THREE.Object3D;
}

export async function loadCottage(): Promise<Cottage> {
  const draco = new DRACOLoader().setDecoderPath(COTTAGE.dracoPath);
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const [scene, figure] = await Promise.all([loader.loadAsync(COTTAGE.url), loader.loadAsync(COTTAGE.cleanerUrl)]);
  draco.dispose();

  const root = scene.scene;
  root.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  const parts: Cottage['parts'] = new Map();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    meshes.push(m);
    m.castShadow = true;
    m.receiveShadow = true;
    const key = m.userData.washPart as string | undefined;
    if (key) parts.set(key, { mesh: m, label: String(m.userData.washLabel ?? key), maskSize: Number(m.userData.washMask ?? 256) });
  });
  const names = meshes.map(modelName);
  const soft = names.map((n) => SOFT.has(n));
  const stops = names.map(stopsCamera);
  const hits = new MeshHit(meshes.map((mesh) => ({ mesh, key: (mesh.userData.washPart as string | undefined) ?? null })));

  const cleaner = figure.scene;
  cleaner.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return { root, meshes, parts, hits, solid: (s) => !soft[s], camera: (s) => stops[s], cleaner };
}
