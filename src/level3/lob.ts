import * as THREE from 'three';
import type { MeshHit, RayHit, SourceFilter } from '../spray/meshHit';
import type { Stream } from '../water/stream';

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

/** Follows the curve p0 → p2 (control point p1) in straight pieces; the first thing on it, if any. */
export function traceArc(hits: MeshHit, p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, accept?: SourceFilter): { hit: RayHit | null } {
  const a = p0.clone();
  const b = new THREE.Vector3();
  const ray = new THREE.Ray();
  for (let i = 1; i <= LOB.segments; i++) {
    bezier(p0, p1, p2, i / LOB.segments, b);
    const len = a.distanceTo(b);
    if (len > 1e-9) {
      ray.origin.copy(a);
      ray.direction.subVectors(b, a).divideScalar(len);
      // The last piece runs a hair past the end, so the surface it ends on is found.
      const hit = hits.raycast(ray, len + (i === LOB.segments ? 0.004 : 0), accept);
      if (hit) return { hit };
    }
    a.copy(b);
  }
  return { hit: null };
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

/**
 * Bends the stream along a lob. Stream.update() draws a gentle arc of its own; call this right after it with the lob's
 * control point. Its incoming() then follows the lob too, so splashes and dirt see the water come down.
 */
export function bendStream(stream: Stream, p1: THREE.Vector3): void {
  (stream.mesh.material as THREE.ShaderMaterial).uniforms.uP1.value.copy(p1);
}
