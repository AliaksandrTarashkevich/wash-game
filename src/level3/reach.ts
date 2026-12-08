import * as THREE from 'three';
import type { ReachEye } from '../dirt/meshAtlas';
import type { MeshHit, SourceFilter } from '../spray/meshHit';
import { armRoom, CAM, camBack } from './followCam';

export interface WalkSpotsOptions {
  /** Where he starts: the ground he can walk to is found from here. */
  start: THREE.Vector3;
  /** The height of the garden's ground: a spot higher than this (a roof, a pot) is no place to stand. */
  ground: number;
  /** How far from the table's axis he may walk. */
  edge: number;
  /** The walking grid's spacing: fine enough to find the gaps he fits through. */
  step: number;
  /** Every how many grid steps a spot is kept, both ways. */
  every: number;
  /** His radius: how much room he needs around him. */
  room: number;
}

const DOWN = new THREE.Vector3(0, -1, 0);
/** How much higher than `ground` the ground may be and still be ground: the path's stones, a step. */
const LEDGE = 0.03;
/** The heights over the ground at which a way between two spots must be clear: his knees and his chest. */
const BODY = [0.03, 0.08];

/**
 * The ground he can walk to from the start: a flood over a grid of the garden that stops at whatever is solid. Points
 * at his feet, in the hit test's space, every `every` steps of the grid.
 */
export function walkSpots(hits: MeshHit, solid: SourceFilter, o: WalkSpotsOptions): THREE.Vector3[] {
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
  return queue
    .filter(([i, k]) => i % o.every === 0 && k % o.every === 0)
    .map(([i, k]) => new THREE.Vector3(i * o.step, ground[at(i, k)], k * o.step));
}

/**
 * Where the water can come from, for the reach bake: each spot raised to every height it leaves from (the lance; where a
 * lobbed arc comes down from), looking all round.
 */
export function waterEyes(spots: THREE.Vector3[], heights: number[]): ReachEye[] {
  return heights.flatMap((h) => spots.map((p) => ({ point: new THREE.Vector3(p.x, p.y + h, p.z) })));
}

export interface CameraEyesOptions {
  /** Turns of the camera around him on each spot, evenly. */
  yaws: number;
  /** The camera's [pitch, distance] behind him, within what the player can set (radians, meters). */
  views: [number, number][];
  /** Its field of view, in degrees. */
  fov: number;
  /** The garden's ground height, which the camera never dips below. */
  floor?: number;
}

/**
 * Where the player can look from, for the reach bake: on each spot, the follow camera turned every way at each view,
 * pulled in by what is solid as the real one is, framing what it frames. Dirt counts only where some camera shows it:
 * what no view of his can show starts clean, so the end never waits on it.
 */
export function cameraEyes(hits: MeshHit, solid: SourceFilter, spots: THREE.Vector3[], o: CameraEyesOptions): ReachEye[] {
  const eyes: ReachEye[] = [];
  const ray = new THREE.Ray();
  for (const feet of spots) {
    const at = new THREE.Vector3(feet.x, feet.y + CAM.lift, feet.z);
    for (let k = 0; k < o.yaws; k++) {
      const yaw = (2 * Math.PI * k) / o.yaws;
      for (const [pitch, dist] of o.views) {
        ray.origin.copy(at);
        camBack(yaw, pitch, ray.direction);
        const arm = armRoom(hits, solid, ray, dist, o.floor);
        eyes.push({ point: at.clone().addScaledVector(ray.direction, arm), view: { at: at.clone(), fov: o.fov } });
      }
    }
  }
  return eyes;
}
