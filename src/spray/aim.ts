import * as THREE from 'three';
import { CAP, HEADER, WALL, WALL_FRAMES, pillarHeight, wallHeight } from '../wall';
import { TABLE } from '../props';

export type HitKind = 'wash' | 'solid' | 'none';

/** Where the stream lands, in turntable space. `frame` is the washable object it lands on, if any. */
export interface Hit {
  kind: HitKind;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  frame: number | null;
}

/** A box the stream can hit: part of a washable frame (every face of it washes), or solid (frame null). */
export interface Proxy {
  box: THREE.Box3;
  frame: number | null;
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** The wall, its header bricks, pillars and caps as boxes in turntable space (the wall stands at y = TABLE.H, z = wallZ). All wash. */
export function wallProxies(wallZ: number): Proxy[] {
  const { W, T, pillar } = WALL;
  const H = wallHeight();
  const PH = pillarHeight();
  const y0 = TABLE.H;
  const list: Proxy[] = [
    { frame: WALL_FRAMES.wall, box: new THREE.Box3(v(-W / 2, y0, wallZ - T / 2), v(W / 2, y0 + H, wallZ + T / 2)) },
    { frame: WALL_FRAMES.wall, box: new THREE.Box3(v(-W / 2, y0 + H, wallZ - T / 2 - HEADER.overhang), v(W / 2, y0 + H + HEADER.y + HEADER.h / 2, wallZ + T / 2 + HEADER.overhang)) },
  ];
  for (const side of [-1, 1]) {
    const cx = side * (W / 2 + pillar / 2);
    const frame = side < 0 ? WALL_FRAMES.pillarL : WALL_FRAMES.pillarR;
    list.push({ frame, box: new THREE.Box3(v(cx - pillar / 2, y0, wallZ - pillar / 2), v(cx + pillar / 2, y0 + PH, wallZ + pillar / 2)) });
    const c = pillar / 2 + CAP.overhang;
    list.push({ frame, box: new THREE.Box3(v(cx - c, y0 + PH, wallZ - c), v(cx + c, y0 + PH + CAP.h, wallZ + c)) });
  }
  return list;
}

/**
 * One box per mesh of the given props, read from their current world matrices (build them with the table unturned)
 * and put into the space of `space` (the turntable, which a thick base lifts). They wash as `frame`, or are solid when
 * frame is null.
 */
export function propProxies(objects: THREE.Object3D[], frame: number | null = null, space?: THREE.Object3D): Proxy[] {
  const list: Proxy[] = [];
  space?.updateMatrixWorld(true);
  const toSpace = space ? space.matrixWorld.clone().invert() : null;
  for (const o of objects) {
    o.updateMatrixWorld(true);
    o.traverse((m) => {
      if (!(m as THREE.Mesh).isMesh) return;
      const box = new THREE.Box3().setFromObject(m);
      list.push({ frame, box: toSpace ? box.applyMatrix4(toSpace) : box });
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

const tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -TABLE.H);
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

/**
 * The base under the diorama, in turntable space: how far down its side goes, and how far the desk it stands on
 * reaches from its axis (0: no desk).
 */
export interface Footing {
  bottom: number;
  floorR: number;
}

/**
 * The first thing a ray meets: a proxy box, the table top, the base's round side, or the desk under it.
 * The ray and the result are in turntable space.
 */
export function aim(ray: THREE.Ray, proxies: Proxy[], tableR: number, footing: Footing = { bottom: 0, floorR: 20 }): Hit {
  let best = Infinity;
  let hit: Hit = { kind: 'none', point: new THREE.Vector3(), normal: new THREE.Vector3(), frame: null };
  const p = new THREE.Vector3();
  const consider = (d: number, point: THREE.Vector3, normal: THREE.Vector3, frame: number | null) => {
    if (d >= best) return;
    best = d;
    hit = { kind: frame === null ? 'solid' : 'wash', point: point.clone(), normal: normal.clone(), frame };
  };

  for (const px of proxies) {
    if (!ray.intersectBox(px.box, p)) continue;
    consider(p.distanceTo(ray.origin), p, boxNormal(px.box, p), px.frame);
  }

  if (ray.intersectPlane(tablePlane, p) && p.x * p.x + p.z * p.z <= tableR * tableR) {
    consider(p.distanceTo(ray.origin), p, v(0, 1, 0), null);
  }

  // The base's round side: |o.xz + t·d.xz| = R for bottom <= y <= TABLE.H.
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
        if (p.y >= footing.bottom && p.y <= TABLE.H) consider(t, p, v(p.x, 0, p.z).normalize(), null);
      }
    }
  }

  groundPlane.constant = -footing.bottom;
  if (ray.intersectPlane(groundPlane, p) && p.x * p.x + p.z * p.z <= footing.floorR * footing.floorR) {
    consider(p.distanceTo(ray.origin), p, v(0, 1, 0), null);
  }
  return hit;
}
