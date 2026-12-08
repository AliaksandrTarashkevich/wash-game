import * as THREE from 'three';
import type { Frame, MossGrowth } from '../dirt/atlas';
import { CAP, HEADER, WALL, WALL_FRAMES, pillarHeight, wallHeight } from '../wall';
import { TABLE } from '../props';

/** The washable objects of level 1. The wall and its pillars live in the wall group's space; the bench and the lamp in their own. */
export const FRAME = { ...WALL_FRAMES, bench: 3, lamp: 4 } as const;

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * The wall and its two pillars. The wall's front patch spans the face exactly (x from −W/2, y from its foot), so
 * front-patch coordinates are face coordinates; its ends are inside the pillars and get no patch. The mural face
 * is the finest; the back and the top of the wall, and the pillars, are seen less closely.
 */
export function wallFrames(): Frame[] {
  const { W, T, pillar } = WALL;
  const H = wallHeight();
  const PH = pillarHeight();
  const zt = T / 2 + HEADER.overhang + 0.002;
  const wall: Frame = {
    id: FRAME.wall,
    name: 'wall',
    min: v(-W / 2, 0, -zt),
    max: v(W / 2, H + HEADER.y + HEADER.h / 2 + 0.004, zt),
    texel: 0.00125,
    texels: { 5: 0.0025, 2: 0.0025 },
    axes: [4, 5, 2],
    topMin: H + HEADER.y,
    moss: { top: 1, droop: 1, foot: 1, corners: 1 },
  };
  const c = pillar / 2 + CAP.overhang + 0.002;
  const pillarFrame = (id: number, name: string, cx: number): Frame => ({
    id,
    name,
    min: v(cx - c, 0, -c),
    max: v(cx + c, PH + CAP.h + 0.004, c),
    texel: 0.0025,
    axes: [4, 0, 1, 5, 2],
    topMin: PH + CAP.h / 2,
    moss: { top: 1, droop: 1, foot: 0.9, corners: 0 },
  });
  return [wall, pillarFrame(FRAME.pillarL, 'left pillar', -(W / 2 + pillar / 2)), pillarFrame(FRAME.pillarR, 'right pillar', W / 2 + pillar / 2)];
}

/** A frame around a baked object: its meshes sit at identity, so their geometry is already in the object's space. */
export function objectFrame(id: number, name: string, root: THREE.Object3D, texel: number, topMin: number, moss?: MossGrowth): Frame {
  const box = new THREE.Box3();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.computeBoundingBox();
    box.union(m.geometry.boundingBox!);
  });
  box.expandByScalar(0.002);
  return { id, name, min: box.min, max: box.max, texel, axes: [4, 0, 1, 5, 2], topMin, moss };
}

/**
 * Every washable frame of level 1, in FRAME order. The lamp's top patch is its roof; lower up-facing rims use the sides.
 * Moss keeps to the stone and the iron's feet; the bench's wood only gets a little at its feet.
 */
export function levelFrames(bench: THREE.Object3D, lamp: THREE.Object3D): Frame[] {
  return [
    ...wallFrames(),
    objectFrame(FRAME.bench, 'bench', bench, 0.0015, -1, { top: 0, droop: 0, foot: 0.4, corners: 0 }),
    objectFrame(FRAME.lamp, 'lamp', lamp, 0.0015, 0.54, { top: 0.8, droop: 0, foot: 0.6, corners: 0 }),
  ];
}

/** How far inside a solid a surface point must sit to count as hidden; surfaces touching it count too. */
const HIDE_MARGIN = 0.003;

/**
 * Solids that hide parts of each frame, in turntable space: where a pillar meets the wall, the pillar's inner side
 * is inside the wall. Grown by HIDE_MARGIN, so faces that touch them count as hidden.
 */
export function frameOccluders(wallZ: number): THREE.Box3[][] {
  const { W, T } = WALL;
  const H = wallHeight();
  const y0 = TABLE.H;
  const body = new THREE.Box3(v(-W / 2, y0, wallZ - T / 2), v(W / 2, y0 + H, wallZ + T / 2));
  const header = new THREE.Box3(
    v(-W / 2, y0 + H, wallZ - T / 2 - HEADER.overhang),
    v(W / 2, y0 + H + HEADER.y + HEADER.h / 2, wallZ + T / 2 + HEADER.overhang),
  );
  const wallSolids = [body, header].map((b) => b.clone().expandByScalar(HIDE_MARGIN));
  return [[], wallSolids, wallSolids, [], []];
}

/** Whether a point is inside any of the boxes. GLSL twin in surfaces.ts. */
export function hidden(p: THREE.Vector3, boxes: THREE.Box3[]): boolean {
  return boxes.some((b) => b.containsPoint(p));
}
