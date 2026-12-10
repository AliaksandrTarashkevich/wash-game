import * as THREE from 'three';
import { ATLAS, atlasUv, type Frame, type Patch } from '../dirt/atlas';
import type { DirtSurfaces } from '../dirt/mask';
import type { MeshAtlas, MeshPart, ReachEye } from '../dirt/meshAtlas';
import type { FrameSource, SurfaceAtlas } from '../dirt/surfaces';
import { blockArea, blockParts, type PartAt } from '../parts';
import { layoutKey } from '../save';
import type { MeshHit } from '../spray/meshHit';

/**
 * What a mesh level gives kit.meshDirt(): its washable parts, the dirt they start with, and where the water can come
 * from. Dirt on the models' own unwraps (uv1), for shapes boxes can't describe (the pig).
 */
export interface MeshDirtSpec {
  parts: MeshPart[];
  /** The diorama's root: the atlas's points are in its space (turntable space). The parts must not move in it after. */
  space: THREE.Object3D;
  /** GLSL defining `vec3 startDirt(ivec2 t, vec4 pos, vec4 nrm)`: the mud, grime and moss a texel starts with (DirtMaskOptions). */
  start: string;
  /**
   * For the reach bake: where the water can come from, what stands in its way, and the reach under which a texel
   * doesn't count. Several bakes run in turn, and each only stops texels counting: a texel counts if every one reaches
   * it (where the water can come from, and what the player can see to aim at).
   */
  reach: ReachSpec | ReachSpec[];
  /** The level's hit test over its washable meshes, keyed by part: it finds the texel under a point. */
  hits: MeshHit;
  /** GLSL defining `vec3 layerPatterns3(vec3 p, vec3 n)`, if not the default (MESH_PATTERNS_GLSL). */
  patterns?: string;
}

/** One reach bake: its eyes, what stands in their way, and the reach under which a texel doesn't count. */
export interface ReachSpec {
  eyes: ReachEye[];
  occluders: THREE.Mesh[];
  counts?: number;
}

/** What the engine needs from a level's dirt atlas once it is drawn, whichever kind it is. */
export interface ReadyDirt {
  surfaces: DirtSurfaces & { blockMeans(renderer: THREE.WebGLRenderer): Promise<{ points: Float32Array; normals: Float32Array }> };
  /** The start-dirt GLSL for the DirtMask; level 1's rules when none. */
  start?: string;
  /** The part of each atlas block (−1: none), and square meters per texel there. */
  blockPart: Int16Array;
  blockArea: Float32Array;
  /** The layout's name: a save made with another one is dropped. */
  layout: string;
  /** The atlas uv at a point of a frame (box levels) or part (mesh levels), in turntable space. Throws if there is none. */
  uvAt(frame: number, p: THREE.Vector3, n: THREE.Vector3): THREE.Vector2;
}

/** Draws a box level's atlas (kit.dirt): its frames' patches. */
export function readyBoxDirt(renderer: THREE.WebGLRenderer, atlas: SurfaceAtlas, sources: FrameSource[], partAt: PartAt): ReadyDirt {
  atlas.render(renderer, sources);
  const frames = atlas.frames;
  return {
    surfaces: atlas,
    blockPart: blockParts(frames, atlas.patches, partAt),
    blockArea: blockArea(atlas.patches),
    layout: layoutKey(atlas.patches.map((p) => [p.frame, p.axis, p.rect]), ATLAS.W, ATLAS.H),
    uvAt: boxUvAt(frames, atlas.patches, sources),
  };
}

/**
 * A box level's atlas uv at a point on the table (turntable space). The atlas holds each frame's points as its root
 * carries them onto the table (SurfaceAtlas.render), so a point goes back through its frame's root, as it was when the
 * atlas was drawn, before it finds its patch.
 */
export function boxUvAt(frames: Frame[], patches: Patch[], sources: Pick<FrameSource, 'frame' | 'root'>[]): ReadyDirt['uvAt'] {
  const toFrame = new Map(sources.map((s) => [s.frame.id, s.root.matrix.clone().invert()]));
  return (frame, p, n) => {
    const m = toFrame.get(frame);
    return m
      ? atlasUv(frames, patches, frame, p.clone().applyMatrix4(m), n.clone().transformDirection(m))
      : atlasUv(frames, patches, frame, p, n);
  };
}

/** Draws a mesh level's atlas (kit.meshDirt), then finds which of its texels the water can reach. */
export function readyMeshDirt(renderer: THREE.WebGLRenderer, atlas: MeshAtlas, spec: MeshDirtSpec): ReadyDirt {
  atlas.render(renderer, spec.patterns);
  for (const r of [spec.reach].flat()) atlas.bakeReach(renderer, r.eyes, r.occluders, { counts: r.counts });
  const uv = meshUvAt(atlas, spec.hits);
  return {
    surfaces: atlas,
    start: spec.start,
    blockPart: atlas.blockPart,
    blockArea: atlas.blockArea,
    layout: meshLayoutKey(atlas),
    // A mesh level's stroke runs on across its parts' seams (its hits share one frame): the texel is on whichever
    // part is nearest.
    uvAt: (_frame, p) => uv(null, p),
  };
}

/** A mesh atlas's layout: its parts and their places. */
export function meshLayoutKey(atlas: MeshAtlas): string {
  return layoutKey('mesh', atlas.parts.map((p, i) => [p.key, atlas.rects[i]]), atlas.width, atlas.height);
}

/** Points farther than this from a part's surface have no texel of it. */
const NEAR = 0.05;

/**
 * The atlas uv at a point, in the hit test's space: the nearest surface of the part (of any washable part if null),
 * through its own unwrap.
 */
export function meshUvAt(atlas: MeshAtlas, hits: MeshHit): (part: number | null, p: THREE.Vector3) => THREE.Vector2 {
  const partOf = hits.sources.map((s) => (s.key === null ? -1 : atlas.partIndex(s.key)));
  return (part, p) => {
    const h = hits.nearest(p, NEAR, (source) => (part === null ? partOf[source] >= 0 : partOf[source] === part));
    const name = part === null ? 'any part' : `part ${atlas.parts[part]?.key ?? part}`;
    if (!h) throw new Error(`no surface of ${name} near (${p.toArray().map((x) => x.toFixed(3))})`);
    const g = hits.sources[h.source].mesh.geometry;
    const uv1 = g.getAttribute('uv1');
    const index = g.index;
    let u = 0;
    let v = 0;
    for (let k = 0; k < 3; k++) {
      const i = index ? index.getX(h.face * 3 + k) : h.face * 3 + k;
      const w = h.bary.getComponent(k);
      u += uv1.getX(i) * w;
      v += uv1.getY(i) * w;
    }
    const t = atlas.uv[partOf[h.source]];
    return new THREE.Vector2(u * t.z + t.x, v * t.w + t.y);
  };
}
