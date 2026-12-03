import * as THREE from 'three';
import { WALL, pillarHeight, wallHeight } from '../wall';
import { TABLE } from '../props';

export type HitKind = 'wall' | 'solid' | 'none';

/** Where the stream lands, in turntable space. `face` is set only on the washable front face, in meters from its lower-left corner. */
export interface Hit {
  kind: HitKind;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  face: THREE.Vector2 | null;
}

/** A box the stream can hit. For a 'wall' box only its front (+z) face is washable; its other faces are solid. */
export interface Proxy {
  box: THREE.Box3;
  kind: 'wall' | 'solid';
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** The wall, its header bricks, pillars and caps as boxes in turntable space (the wall stands at y = TABLE.H, z = wallZ). */
export function wallProxies(wallZ: number): Proxy[] {
  const { W, T, pillar } = WALL;
  const H = wallHeight();
  const PH = pillarHeight();
  const y0 = TABLE.H;
  const list: Proxy[] = [
    { kind: 'wall', box: new THREE.Box3(v(-W / 2, y0, wallZ - T / 2), v(W / 2, y0 + H, wallZ + T / 2)) },
    { kind: 'solid', box: new THREE.Box3(v(-W / 2, y0 + H, wallZ - T / 2 - 0.007), v(W / 2, y0 + H + 0.052, wallZ + T / 2 + 0.007)) },
  ];
  for (const side of [-1, 1]) {
    const cx = side * (W / 2 + pillar / 2);
    list.push({ kind: 'solid', box: new THREE.Box3(v(cx - pillar / 2, y0, wallZ - pillar / 2), v(cx + pillar / 2, y0 + PH, wallZ + pillar / 2)) });
    const c = (pillar + 0.036) / 2;
    list.push({ kind: 'solid', box: new THREE.Box3(v(cx - c, y0 + PH, wallZ - c), v(cx + c, y0 + PH + 0.046, wallZ + c)) });
  }
  return list;
}

/** One solid box per mesh of the given props, read from their current world matrices (build them with the table unturned). */
export function propProxies(objects: THREE.Object3D[]): Proxy[] {
  const list: Proxy[] = [];
  for (const o of objects) {
    o.updateMatrixWorld(true);
    o.traverse((m) => {
      if ((m as THREE.Mesh).isMesh) list.push({ kind: 'solid', box: new THREE.Box3().setFromObject(m) });
    });
  }
  return list;
}

function boxNormal(box: THREE.Box3, p: THREE.Vector3): THREE.Vector3 {
  const faces: Array<[number, THREE.Vector3]> = [
    [Math.abs(p.x - box.min.x), v(-1, 0, 0)],
    [Math.abs(p.x - box.max.x), v(1, 0, 0)],
    [Math.abs(p.y - box.min.y), v(0, -1, 0)],
    [Math.abs(p.y - box.max.y), v(0, 1, 0)],
    [Math.abs(p.z - box.min.z), v(0, 0, -1)],
    [Math.abs(p.z - box.max.z), v(0, 0, 1)],
  ];
  faces.sort((a, b) => a[0] - b[0]);
  return faces[0][1];
}

const GROUND_R = 20;
const tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -TABLE.H);
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

/**
 * The first thing a ray meets: a proxy box, the table top, the table's rim, or the studio floor.
 * The ray and the result are in turntable space.
 */
export function aim(ray: THREE.Ray, proxies: Proxy[], tableR: number): Hit {
  let best = Infinity;
  let hit: Hit = { kind: 'none', point: new THREE.Vector3(), normal: new THREE.Vector3(), face: null };
  const p = new THREE.Vector3();
  const consider = (d: number, point: THREE.Vector3, normal: THREE.Vector3, kind: HitKind, face: THREE.Vector2 | null) => {
    if (d >= best) return;
    best = d;
    hit = { kind, point: point.clone(), normal: normal.clone(), face };
  };

  for (const px of proxies) {
    if (!ray.intersectBox(px.box, p)) continue;
    const n = boxNormal(px.box, p);
    const washable = px.kind === 'wall' && n.z > 0.5;
    const face = washable ? new THREE.Vector2(p.x + WALL.W / 2, p.y - TABLE.H) : null;
    consider(p.distanceTo(ray.origin), p, n, washable ? 'wall' : 'solid', face);
  }

  if (ray.intersectPlane(tablePlane, p) && p.x * p.x + p.z * p.z <= tableR * tableR) {
    consider(p.distanceTo(ray.origin), p, v(0, 1, 0), 'solid', null);
  }

  // The table's round side: |o.xz + t·d.xz| = R for 0 <= y <= TABLE.H.
  const o = ray.origin;
  const d = ray.direction;
  const a = d.x * d.x + d.z * d.z;
  if (a > 1e-9) {
    const b = 2 * (o.x * d.x + o.z * d.z);
    const c = o.x * o.x + o.z * o.z - TABLE.R * TABLE.R;
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      if (t > 0) {
        ray.at(t, p);
        if (p.y >= 0 && p.y <= TABLE.H) consider(t, p, v(p.x, 0, p.z).normalize(), 'solid', null);
      }
    }
  }

  if (ray.intersectPlane(groundPlane, p) && p.x * p.x + p.z * p.z <= GROUND_R * GROUND_R) {
    consider(p.distanceTo(ray.origin), p, v(0, 1, 0), 'solid', null);
  }
  return hit;
}
