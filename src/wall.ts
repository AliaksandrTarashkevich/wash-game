import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mulberry32 } from './rand';
import { patchDirtMaterial, type DirtLook } from './dirt/material';
import muralBricks from './level1/muralBricks.json';

/** The mural's painted brick courses and joints, found by tools/mural/bricks.py (mural px, courses listed top down). */
const PAINTED = muralBricks as { W: number; H: number; bounds: number[]; rows: { joints: number[] }[] };

/** The mural covers the wall's face exactly: its width is the face's width, its painted courses are the wall's courses. */
export const MURAL = {
  /** Meters per mural pixel. */
  px: 1.28 / PAINTED.W,
  W: PAINTED.W,
  H: PAINTED.H,
  /** Pixel rows of the top of the top course and the bottom of the bottom course. */
  top: PAINTED.bounds[0],
  bottom: PAINTED.bounds[PAINTED.bounds.length - 1],
};

/** Wall dimensions in meters of diorama space (the turntable is 2 m across). */
export const WALL = {
  W: 1.28, // length between the pillars
  rows: PAINTED.rows.length,
  gap: 0.006,
  /** Brick length on the back face, the painted bricks' typical length. */
  brickL: 0.12,
  T: 0.13, // thickness
  pillar: 0.17,
  pillarExtraRows: 2,
};

/** Dirt-atlas frames of the wall group: the wall between the pillars, and each pillar with its cap. */
export const WALL_FRAMES = { wall: 0, pillarL: 1, pillarR: 2 } as const;

/** The header row along the top of the wall: centre above the top course, height, overhang past each face. */
export const HEADER = { y: 0.027, h: 0.05, overhang: 0.007 };
/** The pillar caps: overhang past the pillar on every side, and height. */
export const CAP = { overhang: 0.018, h: 0.046 };

/** Course bounds in meters from the foot of the wall, bottom up: COURSES[r] to COURSES[r + 1] is course r. */
export const COURSES: number[] = PAINTED.bounds.map((b) => (MURAL.bottom - b) * MURAL.px).reverse();

export const wallHeight = () => COURSES[COURSES.length - 1];
/** The mean course height, for the pillar courses above the wall. */
export const courseHeight = () => wallHeight() / WALL.rows;
export const pillarHeight = () => wallHeight() + WALL.pillarExtraRows * courseHeight();

/** Bottom and top of any pillar course r, continuing above the wall at the mean height. */
function course(r: number): [number, number] {
  if (r < WALL.rows) return [COURSES[r], COURSES[r + 1]];
  const c = courseHeight();
  return [wallHeight() + (r - WALL.rows) * c, wallHeight() + (r - WALL.rows + 1) * c];
}

/** The front face's bricks, laid on the painted joints: x from the face's left edge, course r from the bottom. */
export function frontBricks(): { x0: number; x1: number; row: number }[] {
  const out: { x0: number; x1: number; row: number }[] = [];
  for (let r = 0; r < WALL.rows; r++) {
    const joints = PAINTED.rows[WALL.rows - 1 - r].joints.map((j) => j * MURAL.px);
    const edges = [0, ...joints, WALL.W];
    for (let i = 0; i < edges.length - 1; i++) out.push({ x0: edges[i], x1: edges[i + 1], row: r });
  }
  return out;
}

export interface WallTextures {
  mural: THREE.Texture;
  /** The live dirt and the atlas it lives in, shared by every washable material. */
  dirt: DirtLook;
}

/** Where the wall group's frames meet: the wall is |x| ≤ x below y; everything else belongs to the nearer pillar. */
export function wallSplit(): THREE.Vector2 {
  return new THREE.Vector2(WALL.W / 2, wallHeight() + HEADER.y + HEADER.h / 2 + 0.02);
}

/** The frame a point of the wall group belongs to: the split rule the wall's shader uses (W_SPLIT). */
export function wallFrameAt(p: THREE.Vector3): number {
  const s = wallSplit();
  return Math.abs(p.x) <= s.x && p.y < s.y ? WALL_FRAMES.wall : p.x < 0 ? WALL_FRAMES.pillarL : WALL_FRAMES.pillarR;
}

/** Adds the live dirt, the hidden mural and wetness to a material of the wall group. */
function patchWallMaterial(mat: THREE.MeshStandardMaterial, tex: WallTextures, opts: { mortar?: boolean } = {}): void {
  const W = WALL.W;
  const H = wallHeight();
  // Mural uv: u across the face's width; v from the image's bottom row (flipY) up through the painted courses.
  const muralMap = new THREE.Vector4(1 / W, 1 / (MURAL.px * MURAL.H), (MURAL.H - MURAL.bottom) / MURAL.H, H);
  patchDirtMaterial(mat, tex.dirt, {
    frame: { split: wallSplit(), wall: WALL_FRAMES.wall, left: WALL_FRAMES.pillarL, right: WALL_FRAMES.pillarR },
    mural: { map: tex.mural, frame: WALL_FRAMES.wall, frontRect: new THREE.Vector4(-W / 2, 0, W / 2, H), muralMap },
    mortar: opts.mortar,
  });
}

interface Brick {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  ry: number;
  rz: number;
  c: THREE.Color;
}

function instanced(base: THREE.Vector3, list: Brick[], mat: THREE.Material, radius: number): THREE.InstancedMesh {
  const geo = new RoundedBoxGeometry(base.x, base.y, base.z, 2, radius);
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  list.forEach((b, i) => {
    e.set(0, b.ry, b.rz);
    q.setFromEuler(e);
    p.set(b.x, b.y, b.z);
    s.set(b.sx / base.x, b.sy / base.y, b.sz / base.z);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, b.c);
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.washable = true;
  return mesh;
}

/** A brick garden wall between two brick pillars, built brick by brick: the front on the mural's painted joints. */
export function buildWall(tex: WallTextures): THREE.Group {
  const group = new THREE.Group();
  const { W, brickL, gap, T, pillar } = WALL;
  const H = wallHeight();
  const PH = pillarHeight();
  const rnd = mulberry32(42);
  const palette = ['#a8452a', '#b54f2c', '#983d24', '#c2643f', '#8c3a22', '#b0502f', '#c8703f'].map((c) => new THREE.Color(c));
  const pick = () => palette[Math.floor(rnd() * palette.length)].clone().multiplyScalar(0.9 + rnd() * 0.2);
  const D = T / 2 - 0.004;
  const brick = (x0: number, x1: number, r: number, face: number): Brick => {
    const [y0, y1] = course(r);
    return {
      x: (x0 + x1) / 2 + (rnd() - 0.5) * 0.0015,
      y: (y0 + y1) / 2 + (rnd() - 0.5) * 0.0015,
      z: face * (T / 2 - D / 2) + face * (rnd() - 0.3) * 0.003,
      sx: x1 - x0 - gap,
      sy: (y1 - y0 - gap) * (0.98 + rnd() * 0.03),
      sz: D,
      ry: (rnd() - 0.5) * 0.016,
      rz: (rnd() - 0.5) * 0.01,
      c: pick(),
    };
  };

  // The front follows the painted joints; the back is a plain running bond on the same courses.
  const faceBricks: Brick[] = frontBricks().map((b) => brick(b.x0 - W / 2, b.x1 - W / 2, b.row, 1));
  for (let r = 0; r < WALL.rows; r++) {
    const off = (r % 2) * (brickL / 2) + 0.031;
    for (let x0 = -W / 2 - off; x0 < W / 2; x0 += brickL) {
      const a = Math.max(x0, -W / 2);
      const b = Math.min(x0 + brickL, W / 2);
      if (b - a < 0.025) continue;
      faceBricks.push(brick(a, b, r, -1));
    }
  }

  const headers: Brick[] = [];
  for (let x = -W / 2; x < W / 2 - 0.03; x += 0.058) {
    headers.push({
      x: x + 0.029,
      y: H + HEADER.y,
      z: (rnd() - 0.5) * 0.004,
      sx: 0.052,
      sy: HEADER.h,
      sz: T + 2 * HEADER.overhang,
      ry: (rnd() - 0.5) * 0.03,
      rz: (rnd() - 0.5) * 0.03,
      c: pick().multiplyScalar(0.95),
    });
  }

  const pillarBricks: Brick[] = [];
  const d = 0.056;
  for (const side of [-1, 1]) {
    const cx = side * (W / 2 + pillar / 2);
    for (let r = 0; r < WALL.rows + WALL.pillarExtraRows; r++) {
      const [y0, y1] = course(r);
      const y = (y0 + y1) / 2;
      const brickH = y1 - y0 - gap;
      const even = r % 2 === 0;
      const spanX = even ? pillar : pillar - 2 * d;
      const spanZ = even ? pillar - 2 * d : pillar;
      const jitter = () => (rnd() - 0.5) * 0.0025;
      for (const sz of [1, -1]) {
        pillarBricks.push({ x: cx + jitter(), y, z: sz * (pillar / 2 - d / 2), sx: spanX - 0.002, sy: brickH, sz: d, ry: jitter() * 4, rz: jitter() * 4, c: pick() });
      }
      for (const sx of [1, -1]) {
        pillarBricks.push({ x: cx + sx * (pillar / 2 - d / 2), y, z: jitter(), sx: d, sy: brickH, sz: spanZ - 0.002, ry: jitter() * 4, rz: jitter() * 4, c: pick() });
      }
    }
  }

  const brickMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0 });
  patchWallMaterial(brickMat, tex);
  group.add(instanced(new THREE.Vector3(brickL, courseHeight() - gap, D), faceBricks, brickMat, 0.006));
  group.add(instanced(new THREE.Vector3(0.052, HEADER.h, T + 2 * HEADER.overhang), headers, brickMat, 0.007));
  group.add(instanced(new THREE.Vector3(pillar, courseHeight() - gap, d), pillarBricks, brickMat, 0.006));

  // Mortar cores, visible in the gaps between bricks.
  const mortarMat = new THREE.MeshStandardMaterial({ color: '#cbb89c', roughness: 0.95 });
  patchWallMaterial(mortarMat, tex, { mortar: true });
  const core = new THREE.BoxGeometry(W + 0.004, H + 0.004, T - 0.016).translate(0, H / 2, 0);
  const coreMesh = new THREE.Mesh(core, mortarMat);
  coreMesh.receiveShadow = true;
  coreMesh.userData.washable = true;
  group.add(coreMesh);
  for (const side of [-1, 1]) {
    const g = new THREE.BoxGeometry(pillar - 0.014, PH, pillar - 0.014).translate(side * (W / 2 + pillar / 2), PH / 2, 0);
    const m = new THREE.Mesh(g, mortarMat);
    m.receiveShadow = true;
    m.userData.washable = true;
    group.add(m);
  }

  // Pillar caps.
  const capMat = new THREE.MeshStandardMaterial({ color: '#a8583a', roughness: 0.85 });
  patchWallMaterial(capMat, tex);
  for (const side of [-1, 1]) {
    // Geometry is moved, not the mesh, so the shader sees wall-space positions.
    const capW = pillar + 2 * CAP.overhang;
    const capGeo = new RoundedBoxGeometry(capW, CAP.h, capW, 2, 0.008).translate(side * (W / 2 + pillar / 2), PH + CAP.h / 2, 0);
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.castShadow = true;
    cap.receiveShadow = true;
    cap.userData.washable = true;
    group.add(cap);
  }
  return group;
}
