import * as THREE from 'three';
import type { MeshHit, RayHit, SourceFilter } from '../spray/meshHit';

/**
 * The tiny cleaner stands 10 cm tall below a roof he can't see from the ground: its slopes face up and away. So his
 * water flies in an arc when it has to, the way real water does over a distance: the stream finds the flattest arc that
 * reaches the spot under the cursor and comes down on it, lobbing over the eaves onto the tiles.
 */
export const LOB = {
  /** Heights tried for the arc's control point, as a share of the distance: a near-straight stream first, then higher lobs. */
  lifts: [0.05, 0.2, 0.4, 0.7, 1.1, 1.6],
  /** Straight pieces the arc is followed in. */
  segments: 20,
  /** An arc reaches the aim when it lands this close to it (m). */
  near: 0.02,
  /** It should land at least this square on (cosine of the angle to the surface's normal), or a higher arc is tried. */
  square: 0.35,
  /**
   * How far on past the point it is aimed through the water is followed, in parts of its arc: the aim may be in the
   * air, its depth still easing over an edge from something near to something far behind it (arcTo).
   */
  past: 2,
};

export interface Lob {
  /** The stream as a curve (a parabola, like thrown water): nozzle, control point, landing. */
  p0: THREE.Vector3;
  p1: THREE.Vector3;
  p2: THREE.Vector3;
  /** What it lands on; null when it flies off into the air. */
  hit: RayHit | null;
  /** The lift it took, from LOB.lifts. */
  lift: number;
}

const bezier = (p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, s: number, out: THREE.Vector3) => {
  const a = (1 - s) * (1 - s);
  const b = 2 * s * (1 - s);
  const c = s * s;
  return out.set(a * p0.x + b * p1.x + c * p2.x, a * p0.y + b * p1.y + c * p2.y, a * p0.z + b * p1.z + c * p2.z);
};

/**
 * Follows the curve p0 → p2 (control point p1) in straight pieces, on past p2 up to `until` (in parts of the curve: 1 is
 * p2); the first thing on it, if any, and how far along the curve that is.
 */
export function traceArc(
  hits: MeshHit,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  accept?: SourceFilter,
  until = 1,
): { hit: RayHit | null; s: number } {
  const n = Math.ceil(LOB.segments * until - 1e-9);
  const a = p0.clone();
  const b = new THREE.Vector3();
  const ray = new THREE.Ray();
  let s0 = 0;
  for (let i = 1; i <= n; i++) {
    const s1 = Math.min(until, i / LOB.segments);
    bezier(p0, p1, p2, s1, b);
    const len = a.distanceTo(b);
    if (len > 1e-9) {
      ray.origin.copy(a);
      ray.direction.subVectors(b, a).divideScalar(len);
      // The piece ending at p2, and the last one, run a hair past their ends, so the surface they end on is found.
      const hit = hits.raycast(ray, len + (i === n || i === LOB.segments ? 0.004 : 0), accept);
      if (hit) return { hit, s: s0 + (s1 - s0) * Math.min(1, a.distanceTo(hit.point) / len) };
    }
    a.copy(b);
    s0 = s1;
  }
  return { hit: null, s: until };
}

/**
 * The water's arc from the nozzle toward `to`, raised by `lift` (a share of the distance, as in LOB.lifts), and what
 * it first meets: on the way there, or flying on past `to`, which may be in the air while the aim's depth eases over
 * an edge. The control point is that of the part the water flies, so a stream drawn through it ends where it lands.
 */
export function arcTo(hits: MeshHit, nozzle: THREE.Vector3, to: THREE.Vector3, lift: number, accept?: SourceFilter): Lob {
  const p1 = nozzle.clone().lerp(to, 0.5);
  p1.y += lift * nozzle.distanceTo(to);
  const { hit, s } = traceArc(hits, nozzle, p1, to, accept, 1 + LOB.past);
  if (!hit) return { p0: nozzle.clone(), p1, p2: to.clone(), hit: null, lift };
  // The stretch it flies, 0..s of the curve, is a curve of its own with this control point.
  return { p0: nozzle.clone(), p1: nozzle.clone().lerp(p1, s), p2: hit.point.clone(), hit, lift };
}

/**
 * The stream from the nozzle to the spot the cursor points at: as flat as it can be, lobbed higher when something is in
 * the way or the spot faces away from the nozzle. If no arc reaches it, the flat one lands on whatever is in the way.
 */
export function lobTo(hits: MeshHit, nozzle: THREE.Vector3, aim: RayHit, accept?: SourceFilter): Lob {
  const mid = nozzle.clone().lerp(aim.point, 0.5);
  const len = nozzle.distanceTo(aim.point);
  const facing = aim.front ? aim.normal : aim.normal.clone().negate();
  let best: Lob | null = null;
  let bestSquare = -Infinity;
  let flat: Lob | null = null;
  for (const lift of LOB.lifts) {
    const p1 = mid.clone();
    p1.y += lift * len;
    const { hit } = traceArc(hits, nozzle, p1, aim.point, accept);
    const lob: Lob = { p0: nozzle.clone(), p1, p2: hit ? hit.point.clone() : aim.point.clone(), hit, lift };
    flat ??= lob;
    if (!hit || hit.point.distanceTo(aim.point) > LOB.near) continue;
    const square = -aim.point.clone().sub(p1).normalize().dot(facing);
    if (square >= LOB.square) return lob;
    if (square > bestSquare) [best, bestSquare] = [lob, square];
  }
  return best ?? flat!;
}
