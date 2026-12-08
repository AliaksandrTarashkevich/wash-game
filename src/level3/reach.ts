import * as THREE from 'three';
import type { ReachEye } from '../dirt/meshAtlas';
import type { MeshHit, SourceFilter } from '../spray/meshHit';

export interface WalkEyesOptions {
  /** Where he starts: the ground he can walk to is found from here. */
  start: THREE.Vector3;
  /** The height of the garden's ground: a spot higher than this (a roof, a pot) is no place to stand. */
  ground: number;
  /** How far from the table's axis he may walk. */
  edge: number;
  /** The walking grid's spacing: fine enough to find the gaps he fits through. */
  step: number;
  /** Every how many grid steps an eye stands, both ways. */
  every: number;
  /** The lance's height over the ground. */
  lance: number;
  /** How high over the ground a lobbed arc comes down from, for what only a lob reaches (the roofs). */
  lob: number;
  /** His radius: how much room he needs around him. */
  room: number;
}

const DOWN = new THREE.Vector3(0, -1, 0);
/** How much higher than `ground` the ground may be and still be ground: the path's stones, a step. */
const LEDGE = 0.03;
/** The heights over the ground at which a way between two spots must be clear: his knees and his chest. */
const BODY = [0.03, 0.08];

/**
 * Where the water can come from, for the reach bake: the lance's height over the ground he can walk to from the start
 * (a flood over a grid of the garden that stops at whatever is solid), and the same spots raised to where a lobbed arc
 * comes down from. Points are in the hit test's space.
 */
export function walkEyes(hits: MeshHit, solid: SourceFilter, o: WalkEyesOptions): ReachEye[] {
  const n = Math.floor(o.edge / o.step);
  const side = 2 * n + 1;
  const at = (i: number, k: number) => (i + n) * side + (k + n);
  // The ground's height at each spot he can stand on, else NaN.
  const ground = new Float64Array(side * side).fill(NaN);
  const from = new THREE.Vector3();
  for (let i = -n; i <= n; i++) {
    for (let k = -n; k <= n; k++) {
      const x = i * o.step;
      const z = k * o.step;
      if (Math.hypot(x, z) > o.edge) continue;
      const down = hits.raycast(new THREE.Ray(from.set(x, 10, z), DOWN), Infinity, solid);
      if (!down || down.point.y > o.ground + LEDGE) continue;
      // Room to stand: nothing solid within his reach at his middle.
      if (hits.nearest(new THREE.Vector3(x, down.point.y + o.room + 0.03, z), o.room + 0.01, solid)) continue;
      ground[at(i, k)] = down.point.y;
    }
  }
  const across = new THREE.Vector3();
  const dir = new THREE.Vector3();
  /** Whether he can walk straight from one spot to the next: nothing solid across his width at knee or chest. */
  const clear = (i: number, k: number, i2: number, k2: number): boolean => {
    const y = Math.max(ground[at(i, k)], ground[at(i2, k2)]);
    dir.set(i2 - i, 0, k2 - k).normalize();
    across.set(-dir.z, 0, dir.x);
    for (const h of BODY) {
      for (const s of [-o.room, 0, o.room]) {
        from.set(i * o.step, y + h, k * o.step).addScaledVector(across, s);
        if (hits.raycast(new THREE.Ray(from, dir), o.step, solid)) return false;
      }
    }
    return true;
  };
  // Flood from the spot nearest the start.
  const si = Math.round(o.start.x / o.step);
  const sk = Math.round(o.start.z / o.step);
  const seen = new Uint8Array(side * side);
  const queue: [number, number][] = [];
  if (!Number.isNaN(ground[at(si, sk)])) {
    seen[at(si, sk)] = 1;
    queue.push([si, sk]);
  }
  for (let q = 0; q < queue.length; q++) {
    const [i, k] = queue[q];
    for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const i2 = i + di;
      const k2 = k + dk;
      if (Math.abs(i2) > n || Math.abs(k2) > n) continue;
      const j = at(i2, k2);
      if (seen[j] || Number.isNaN(ground[j]) || !clear(i, k, i2, k2)) continue;
      seen[j] = 1;
      queue.push([i2, k2]);
    }
  }
  const low: ReachEye[] = [];
  const high: ReachEye[] = [];
  for (const [i, k] of queue) {
    if (i % o.every !== 0 || k % o.every !== 0) continue;
    const y = ground[at(i, k)];
    low.push({ point: new THREE.Vector3(i * o.step, y + o.lance, k * o.step) });
    high.push({ point: new THREE.Vector3(i * o.step, y + o.lob, k * o.step) });
  }
  return [...low, ...high];
}
