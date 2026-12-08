import * as THREE from 'three';

/**
 * Where the stream lands on real meshes, and what the tiny cleaner bumps into.
 *
 * Level 1's wall got by with boxes; the pig's round sides and the cottage's roofs, chimney and fence posts need their
 * real shape. This is a static bounding-volume tree over the triangles of a few meshes, built once when a level loads
 * (binned surface-area splits, a handful of triangles per leaf), so a ray or a closest-point query only looks at the
 * triangles near it.
 *
 * Everything lives in the space of one object, the turntable or the world: the triangles are moved there when the
 * tree is built, so rays and points are given, and results come back, in that space. The meshes must not move after.
 */

/** A mesh the stream can land on. `key` is its washable part (`userData.washPart`), null for scenery that only stops water. */
export interface HitSource {
  mesh: THREE.Mesh;
  key: string | null;
}

/** A point on a surface, in the tree's space. */
export interface SurfaceHit {
  key: string | null;
  /** Index of the source mesh. */
  source: number;
  /** Triangle index within the source's geometry. */
  face: number;
  point: THREE.Vector3;
  /** The shading normal: interpolated from the vertex normals (the flat one if the mesh has none). */
  normal: THREE.Vector3;
  /** The flat triangle's normal, on the side three.js draws as its front. */
  faceNormal: THREE.Vector3;
  distance: number;
  /** Weights of the triangle's three corners at the point. */
  bary: THREE.Vector3;
}

export interface RayHit extends SurfaceHit {
  /** The ray met the triangle's front side. */
  front: boolean;
}

/** Keeps or skips a source by its index (skip the cleaner's own lance, say). */
export type SourceFilter = (source: number) => boolean;

const LEAF = 4;
const BINS = 16;
const MAX_DEPTH = 64;

function faceCount(g: THREE.BufferGeometry): number {
  return Math.floor((g.index ? g.index.count : g.getAttribute('position').count) / 3);
}

export class MeshHit {
  readonly sources: readonly HitSource[];
  readonly triangles: number;
  /** Bounds of every triangle, in the tree's space. */
  readonly bounds = new THREE.Box3();

  /** Corners of each triangle, 9 floats, in tree order. */
  private readonly pos: Float32Array;
  private readonly src: Uint32Array;
  private readonly face: Uint32Array;
  /** Vertex indices of each triangle in its source geometry, to read its normals. */
  private readonly verts: Uint32Array;
  private readonly normalMats: THREE.Matrix3[] = [];
  /** Mirrored meshes: three.js swaps their front side, so the flat normals swap too. */
  private readonly flips: boolean[] = [];

  private readonly nodeBox: Float32Array;
  /** Inner node: index of its right child (the left one follows it). Leaf: its first triangle. */
  private readonly nodeRight: Uint32Array;
  /** Leaf: how many triangles. Inner node: 0. */
  private readonly nodeCount: Uint32Array;
  private nodes = 0;

  private readonly stack = new Uint32Array(MAX_DEPTH * 2 + 8);
  private readonly stackDist = new Float64Array(MAX_DEPTH * 2 + 8);
  private readonly binBox = new Float64Array(BINS * 6);
  private readonly binCount = new Uint32Array(BINS);
  private readonly costs = new Float64Array(BINS);
  private readonly closest = new Float64Array(5);

  constructor(sources: HitSource[], space?: THREE.Object3D) {
    this.sources = sources;
    const toSpace = new THREE.Matrix4();
    if (space) {
      space.updateWorldMatrix(true, false);
      toSpace.copy(space.matrixWorld).invert();
    }

    let n = 0;
    for (const s of sources) n += faceCount(s.mesh.geometry);
    this.triangles = n;
    const pos = new Float32Array(n * 9);
    const src = new Uint32Array(n);
    const face = new Uint32Array(n);
    const verts = new Uint32Array(n * 3);

    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    let t = 0;
    sources.forEach((s, si) => {
      s.mesh.updateWorldMatrix(true, false);
      m.multiplyMatrices(toSpace, s.mesh.matrixWorld);
      this.normalMats.push(new THREE.Matrix3().getNormalMatrix(m));
      this.flips.push(m.determinant() < 0);
      const g = s.mesh.geometry;
      const position = g.getAttribute('position');
      const moved = new Float32Array(position.count * 3);
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i).applyMatrix4(m);
        moved[i * 3] = p.x;
        moved[i * 3 + 1] = p.y;
        moved[i * 3 + 2] = p.z;
      }
      const faces = faceCount(g);
      for (let f = 0; f < faces; f++, t++) {
        for (let k = 0; k < 3; k++) {
          const vi = g.index ? g.index.getX(f * 3 + k) : f * 3 + k;
          verts[t * 3 + k] = vi;
          pos[t * 9 + k * 3] = moved[vi * 3];
          pos[t * 9 + k * 3 + 1] = moved[vi * 3 + 1];
          pos[t * 9 + k * 3 + 2] = moved[vi * 3 + 2];
        }
        src[t] = si;
        face[t] = f;
      }
    });

    const maxNodes = Math.max(1, 2 * n);
    this.nodeBox = new Float32Array(maxNodes * 6);
    this.nodeRight = new Uint32Array(maxNodes);
    this.nodeCount = new Uint32Array(maxNodes);

    const order = new Uint32Array(n);
    const cen = new Float64Array(n * 3);
    const box = new Float64Array(n * 6);
    for (let i = 0; i < n; i++) {
      order[i] = i;
      for (let a = 0; a < 3; a++) {
        const x0 = pos[i * 9 + a];
        const x1 = pos[i * 9 + 3 + a];
        const x2 = pos[i * 9 + 6 + a];
        const lo = Math.min(x0, x1, x2);
        const hi = Math.max(x0, x1, x2);
        box[i * 6 + a] = lo;
        box[i * 6 + 3 + a] = hi;
        cen[i * 3 + a] = (lo + hi) / 2;
      }
    }
    if (n > 0) this.build(order, cen, box, 0, n, 0);

    // Store the triangles in leaf order, so a leaf's triangles sit next to each other.
    this.pos = new Float32Array(n * 9);
    this.src = new Uint32Array(n);
    this.face = new Uint32Array(n);
    this.verts = new Uint32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const o = order[i];
      this.pos.set(pos.subarray(o * 9, o * 9 + 9), i * 9);
      this.verts.set(verts.subarray(o * 3, o * 3 + 3), i * 3);
      this.src[i] = src[o];
      this.face[i] = face[o];
    }
    if (n > 0) {
      const b = this.nodeBox;
      this.bounds.min.set(b[0], b[1], b[2]);
      this.bounds.max.set(b[3], b[4], b[5]);
    }
  }

  /** Builds the node for triangles order[start, end) and its subtree; returns the node's index. */
  private build(order: Uint32Array, cen: Float64Array, box: Float64Array, start: number, end: number, depth: number): number {
    const node = this.nodes++;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    const cmin = [Infinity, Infinity, Infinity];
    const cmax = [-Infinity, -Infinity, -Infinity];
    for (let i = start; i < end; i++) {
      const t = order[i];
      x0 = Math.min(x0, box[t * 6]);
      y0 = Math.min(y0, box[t * 6 + 1]);
      z0 = Math.min(z0, box[t * 6 + 2]);
      x1 = Math.max(x1, box[t * 6 + 3]);
      y1 = Math.max(y1, box[t * 6 + 4]);
      z1 = Math.max(z1, box[t * 6 + 5]);
      for (let a = 0; a < 3; a++) {
        cmin[a] = Math.min(cmin[a], cen[t * 3 + a]);
        cmax[a] = Math.max(cmax[a], cen[t * 3 + a]);
      }
    }
    const nb = this.nodeBox;
    nb[node * 6] = x0;
    nb[node * 6 + 1] = y0;
    nb[node * 6 + 2] = z0;
    nb[node * 6 + 3] = x1;
    nb[node * 6 + 4] = y1;
    nb[node * 6 + 5] = z1;

    const count = end - start;
    const leaf = () => {
      this.nodeRight[node] = start;
      this.nodeCount[node] = count;
      return node;
    };
    if (count <= LEAF || depth >= MAX_DEPTH) return leaf();

    const ext = [cmax[0] - cmin[0], cmax[1] - cmin[1], cmax[2] - cmin[2]];
    const axis = ext[0] >= ext[1] && ext[0] >= ext[2] ? 0 : ext[1] >= ext[2] ? 1 : 2;
    let mid = (start + end) >> 1;
    if (ext[axis] > 1e-12) {
      // Sort the centres into bins along the longest axis and cut where the two halves' area × count is least.
      const scale = BINS / ext[axis];
      const lo = cmin[axis];
      const bin = (t: number) => Math.min(BINS - 1, Math.floor((cen[t * 3 + axis] - lo) * scale));
      const bb = this.binBox;
      const bc = this.binCount;
      bc.fill(0);
      for (let b = 0; b < BINS; b++) {
        bb.fill(Infinity, b * 6, b * 6 + 3);
        bb.fill(-Infinity, b * 6 + 3, b * 6 + 6);
      }
      for (let i = start; i < end; i++) {
        const t = order[i];
        const b = bin(t);
        bc[b]++;
        for (let a = 0; a < 3; a++) {
          bb[b * 6 + a] = Math.min(bb[b * 6 + a], box[t * 6 + a]);
          bb[b * 6 + 3 + a] = Math.max(bb[b * 6 + 3 + a], box[t * 6 + 3 + a]);
        }
      }
      const area = (ax0: number, ay0: number, az0: number, ax1: number, ay1: number, az1: number) => {
        const dx = ax1 - ax0, dy = ay1 - ay0, dz = az1 - az0;
        return dx * dy + dy * dz + dz * dx;
      };
      // costs[b]: the cost of cutting after bin b, the left side's part first.
      const c = this.costs;
      let lx0 = Infinity, ly0 = Infinity, lz0 = Infinity, lx1 = -Infinity, ly1 = -Infinity, lz1 = -Infinity;
      let ln = 0;
      for (let b = 0; b < BINS - 1; b++) {
        if (bc[b] > 0) {
          lx0 = Math.min(lx0, bb[b * 6]); ly0 = Math.min(ly0, bb[b * 6 + 1]); lz0 = Math.min(lz0, bb[b * 6 + 2]);
          lx1 = Math.max(lx1, bb[b * 6 + 3]); ly1 = Math.max(ly1, bb[b * 6 + 4]); lz1 = Math.max(lz1, bb[b * 6 + 5]);
          ln += bc[b];
        }
        c[b] = ln > 0 ? ln * area(lx0, ly0, lz0, lx1, ly1, lz1) : Infinity;
      }
      let rx0 = Infinity, ry0 = Infinity, rz0 = Infinity, rx1 = -Infinity, ry1 = -Infinity, rz1 = -Infinity;
      let rn = 0;
      let best = -1;
      let bestCost = Infinity;
      for (let b = BINS - 1; b > 0; b--) {
        if (bc[b] > 0) {
          rx0 = Math.min(rx0, bb[b * 6]); ry0 = Math.min(ry0, bb[b * 6 + 1]); rz0 = Math.min(rz0, bb[b * 6 + 2]);
          rx1 = Math.max(rx1, bb[b * 6 + 3]); ry1 = Math.max(ry1, bb[b * 6 + 4]); rz1 = Math.max(rz1, bb[b * 6 + 5]);
          rn += bc[b];
        }
        if (rn === 0 || rn === count) continue;
        const cost = c[b - 1] + rn * area(rx0, ry0, rz0, rx1, ry1, rz1);
        if (cost < bestCost) [bestCost, best] = [cost, b - 1];
      }
      if (best >= 0) {
        // Partition in place: bins up to `best` go left.
        let i = start;
        let j = end - 1;
        while (i <= j) {
          if (bin(order[i]) <= best) i++;
          else {
            const tmp = order[i];
            order[i] = order[j];
            order[j--] = tmp;
          }
        }
        if (i > start && i < end) mid = i;
      }
    }
    this.build(order, cen, box, start, mid, depth + 1);
    this.nodeRight[node] = this.build(order, cen, box, mid, end, depth + 1);
    this.nodeCount[node] = 0;
    return node;
  }

  /**
   * The first triangle along the ray, both sides count, nearer than `far` (metres along the ray); null if none.
   * `accept` can skip sources.
   */
  raycast(ray: THREE.Ray, far = Infinity, accept?: SourceFilter): RayHit | null {
    const found = this.trace(ray, far, accept, false);
    if (!found) return null;
    const [t, dist, u, v, det] = found;
    const point = ray.direction.clone().normalize().multiplyScalar(dist).add(ray.origin);
    const s = this.src[t];
    const hit = this.surface(t, point, dist, u, v) as RayHit;
    hit.front = (det > 0) !== this.flips[s];
    return hit;
  }

  /** Whether anything lies on the ray nearer than `far`: for line-of-sight checks, cheaper than raycast. */
  occluded(ray: THREE.Ray, far = Infinity, accept?: SourceFilter): boolean {
    return this.trace(ray, far, accept, true) !== null;
  }

  /** The closest surface point within `maxDist` of `point`; null if none. */
  nearest(point: THREE.Vector3, maxDist: number, accept?: SourceFilter): SurfaceHit | null {
    if (this.nodes === 0) return null;
    const px = point.x, py = point.y, pz = point.z;
    const nb = this.nodeBox;
    const boxDist2 = (node: number) => {
      const b = node * 6;
      const dx = Math.max(nb[b] - px, 0, px - nb[b + 3]);
      const dy = Math.max(nb[b + 1] - py, 0, py - nb[b + 4]);
      const dz = Math.max(nb[b + 2] - pz, 0, pz - nb[b + 5]);
      return dx * dx + dy * dy + dz * dz;
    };
    let best = maxDist * maxDist;
    let bestTri = -1;
    let bu = 0, bv = 0, bx = 0, by = 0, bz = 0;
    const out = this.closest;
    const stack = this.stack;
    const sd = this.stackDist;
    let sp = 0;
    const d0 = boxDist2(0);
    if (d0 > best) return null;
    stack[sp] = 0;
    sd[sp++] = d0;
    while (sp > 0) {
      const node = stack[--sp];
      if (sd[sp] > best) continue;
      const count = this.nodeCount[node];
      if (count > 0) {
        const first = this.nodeRight[node];
        for (let t = first; t < first + count; t++) {
          if (accept && !accept(this.src[t])) continue;
          const d2 = closestOnTriangle(px, py, pz, this.pos, t * 9, out);
          if (d2 <= best) {
            best = d2;
            bestTri = t;
            [bx, by, bz, bu, bv] = out;
          }
        }
      } else {
        const l = node + 1;
        const r = this.nodeRight[node];
        const dl = boxDist2(l);
        const dr = boxDist2(r);
        // Push the further child first, so the nearer one is looked at first and shrinks `best` sooner.
        const [n1, d1, n2, d2] = dl <= dr ? [r, dr, l, dl] : [l, dl, r, dr];
        if (d1 <= best) {
          stack[sp] = n1;
          sd[sp++] = d1;
        }
        if (d2 <= best) {
          stack[sp] = n2;
          sd[sp++] = d2;
        }
      }
    }
    if (bestTri < 0) return null;
    return this.surface(bestTri, new THREE.Vector3(bx, by, bz), Math.sqrt(best), bu, bv);
  }

  /** Walks the tree along the ray: [triangle, distance, u, v, det] of the nearest hit (any hit if `any`), or null. */
  private trace(ray: THREE.Ray, far: number, accept: SourceFilter | undefined, any: boolean): [number, number, number, number, number] | null {
    if (this.nodes === 0) return null;
    const len = ray.direction.length();
    if (!(len > 0)) return null;
    const ox = ray.origin.x, oy = ray.origin.y, oz = ray.origin.z;
    const dx = ray.direction.x / len, dy = ray.direction.y / len, dz = ray.direction.z / len;
    // A zero component gets a tiny one instead, so the slab test never multiplies 0 by infinity.
    const ix = 1 / (dx !== 0 ? dx : 1e-30), iy = 1 / (dy !== 0 ? dy : 1e-30), iz = 1 / (dz !== 0 ? dz : 1e-30);
    const nb = this.nodeBox;
    const enter = (node: number) => {
      const b = node * 6;
      let t1 = (nb[b] - ox) * ix, t2 = (nb[b + 3] - ox) * ix;
      let lo = Math.min(t1, t2), hi = Math.max(t1, t2);
      t1 = (nb[b + 1] - oy) * iy;
      t2 = (nb[b + 4] - oy) * iy;
      lo = Math.max(lo, Math.min(t1, t2));
      hi = Math.min(hi, Math.max(t1, t2));
      t1 = (nb[b + 2] - oz) * iz;
      t2 = (nb[b + 5] - oz) * iz;
      lo = Math.max(lo, Math.min(t1, t2), 0);
      hi = Math.min(hi, Math.max(t1, t2));
      return hi >= lo ? lo : Infinity;
    };

    const pos = this.pos;
    const stack = this.stack;
    const sd = this.stackDist;
    let best = far;
    let hitTri = -1, hitU = 0, hitV = 0, hitDet = 0;
    let sp = 0;
    const e0 = enter(0);
    if (!(e0 < best)) return null;
    stack[sp] = 0;
    sd[sp++] = e0;
    while (sp > 0) {
      const node = stack[--sp];
      if (sd[sp] >= best) continue;
      const count = this.nodeCount[node];
      if (count > 0) {
        const first = this.nodeRight[node];
        for (let t = first; t < first + count; t++) {
          if (accept && !accept(this.src[t])) continue;
          // Möller–Trumbore, both sides.
          const o = t * 9;
          const ax = pos[o], ay = pos[o + 1], az = pos[o + 2];
          const e1x = pos[o + 3] - ax, e1y = pos[o + 4] - ay, e1z = pos[o + 5] - az;
          const e2x = pos[o + 6] - ax, e2y = pos[o + 7] - ay, e2z = pos[o + 8] - az;
          const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (det === 0) continue;
          const inv = 1 / det;
          const sx = ox - ax, sy = oy - ay, sz = oz - az;
          const u = (sx * px + sy * py + sz * pz) * inv;
          if (u < 0 || u > 1) continue;
          const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * inv;
          if (v < 0 || u + v > 1) continue;
          const d = (e2x * qx + e2y * qy + e2z * qz) * inv;
          if (!(d > 0) || d >= best) continue;
          best = d;
          hitTri = t;
          hitU = u;
          hitV = v;
          hitDet = det;
          if (any) return [hitTri, best, hitU, hitV, hitDet];
        }
      } else {
        const l = node + 1;
        const r = this.nodeRight[node];
        const tl = enter(l);
        const tr = enter(r);
        const [n1, t1, n2, t2] = tl <= tr ? [r, tr, l, tl] : [l, tl, r, tr];
        if (t1 < best) {
          stack[sp] = n1;
          sd[sp++] = t1;
        }
        if (t2 < best) {
          stack[sp] = n2;
          sd[sp++] = t2;
        }
      }
    }
    return hitTri < 0 ? null : [hitTri, best, hitU, hitV, hitDet];
  }

  /** The hit record for triangle t at the given corner weights (u for the second corner, v for the third). */
  private surface(t: number, point: THREE.Vector3, distance: number, u: number, v: number): SurfaceHit {
    const s = this.src[t];
    const o = t * 9;
    const p = this.pos;
    const e1 = new THREE.Vector3(p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2]);
    const e2 = new THREE.Vector3(p[o + 6] - p[o], p[o + 7] - p[o + 1], p[o + 8] - p[o + 2]);
    const faceNormal = e1.cross(e2).normalize();
    if (this.flips[s]) faceNormal.negate();
    const w = 1 - u - v;
    const normals = this.sources[s].mesh.geometry.getAttribute('normal');
    const normal = new THREE.Vector3();
    if (normals) {
      const n = new THREE.Vector3();
      const vi = this.verts;
      normal.addScaledVector(n.fromBufferAttribute(normals, vi[t * 3]), w);
      normal.addScaledVector(n.fromBufferAttribute(normals, vi[t * 3 + 1]), u);
      normal.addScaledVector(n.fromBufferAttribute(normals, vi[t * 3 + 2]), v);
      normal.applyMatrix3(this.normalMats[s]).normalize();
    }
    if (!(normal.lengthSq() > 0.5)) normal.copy(faceNormal);
    return {
      key: this.sources[s].key,
      source: s,
      face: this.face[t],
      point,
      normal,
      faceNormal,
      distance,
      bary: new THREE.Vector3(w, u, v),
    };
  }
}

/**
 * The point of a triangle closest to p (Ericson, Real-Time Collision Detection, 5.1.5). The triangle's corners are
 * tri[o..o+9]. Writes x, y, z and the weights of the second and third corners to out; returns the squared distance.
 */
function closestOnTriangle(px: number, py: number, pz: number, tri: Float32Array, o: number, out: Float64Array): number {
  const ax = tri[o], ay = tri[o + 1], az = tri[o + 2];
  const bx = tri[o + 3], by = tri[o + 4], bz = tri[o + 5];
  const cx = tri[o + 6], cy = tri[o + 7], cz = tri[o + 8];
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  let u = 0;
  let v = 0;
  const set = (x: number, y: number, z: number) => {
    out[0] = x;
    out[1] = y;
    out[2] = z;
    out[3] = u;
    out[4] = v;
    const dx = px - x, dy = py - y, dz = pz - z;
    return dx * dx + dy * dy + dz * dz;
  };
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return set(ax, ay, az);
  const bpx = px - bx, bpy = py - by, bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) {
    u = 1;
    return set(bx, by, bz);
  }
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    u = d1 / (d1 - d3);
    return set(ax + u * abx, ay + u * aby, az + u * abz);
  }
  const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) {
    v = 1;
    return set(cx, cy, cz);
  }
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    v = d2 / (d2 - d6);
    return set(ax + v * acx, ay + v * acy, az + v * acz);
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    v = (d4 - d3) / (d4 - d3 + (d5 - d6));
    u = 1 - v;
    return set(bx + v * (cx - bx), by + v * (cy - by), bz + v * (cz - bz));
  }
  const denom = va + vb + vc;
  if (!(Math.abs(denom) > 0)) return set(ax, ay, az);
  u = vb / denom;
  v = vc / denom;
  return set(ax + abx * u + acx * v, ay + aby * u + acy * v, az + abz * u + acz * v);
}
