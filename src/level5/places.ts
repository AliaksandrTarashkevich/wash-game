import * as THREE from 'three';
import { BASIN, PILE, RACK } from '../look/backdrop-kitchen';
import { TABLE } from '../props';
import { UPRIGHT } from './dirt';
import type { DishId, Profile } from './shapes';

/**
 * Where the dishes are: in the dirty pile on a tea towel on the counter (left), standing on the stand in the middle of
 * the turntable, and in the drying rack (right). The pile and the rack are in world space, on the kitchen counter
 * (its top is y = 0, the turntable stands on it at the origin); the stand is in turntable space.
 */

/** A pose: where a dish's own frame stands and how it is turned. */
export interface Pose {
  p: THREE.Vector3;
  q: THREE.Quaternion;
}

export const pose = (p: THREE.Vector3, q = new THREE.Quaternion()): Pose => ({ p, q });

/** The stand on the turntable: a turned plinth with two wooden lips that slide to hold each dish upright. */
export const STAND = {
  /** The plinth's radius and its top over the base's top. */
  r: 0.25,
  top: 0.05,
  /** The lips: round bars along x, this thick and long, held this far off the dish. */
  lipR: 0.024,
  lipLen: 0.34,
  lipGap: 0.006,
  /** How far a dish sits down into the plinth's groove. */
  sink: 0.006,
};

/** Where along its run a face is at radius r (meters up its axis): the height of the front (or back) surface there. */
export function faceHeightAt(p: Profile, side: 'front' | 'back', r: number): number {
  const pts = p.points;
  const from = side === 'front' ? 0 : pts.length - 1;
  const step = side === 'front' ? 1 : -1;
  for (let i = from; i !== p.split; i += step) {
    const [r0, y0] = pts[i];
    const [r1, y1] = pts[i + step];
    if ((r - r0) * (r - r1) <= 0 && r0 !== r1) return y0 + ((y1 - y0) * (r - r0)) / (r1 - r0);
  }
  return pts[p.split][1];
}

/** The radius of the ring a dish stands on (its foot), from its outline. */
const footR = (p: Profile) => p.points[Math.max(1, p.points.findIndex((q) => q[1] <= -p.height / 2 + 1e-4))][0];

/** The two heights (along its axis) where a dish's outermost ring is: what the stand's lips hold. */
export function rimSpan(p: Profile): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const [r, y] of p.points) {
    if (r >= p.radius - 0.004) {
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
  }
  return [lo, hi];
}

/**
 * A dish on the stand, in turntable space: upright, its front to +z, its lowest point down in the plinth's groove,
 * the middle of its rim over the plinth's middle. Also where the two lips go (their z), to hold it.
 */
export function standPose(p: Profile): Pose & { lips: [number, number] } {
  const [lo, hi] = rimSpan(p);
  // Upright, a height y along the axis lies at z = y in turntable space.
  const mid = (lo + hi) / 2;
  const half = (hi - lo) / 2 + STAND.lipGap + STAND.lipR;
  return {
    p: new THREE.Vector3(0, TABLE.H + STAND.top - STAND.sink + p.radius, -mid),
    q: UPRIGHT.clone(),
    lips: [-half, half],
  };
}

const yawQ = (a: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a);
const flipQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);

/**
 * The pile, bottom to top as they come last to first: the big plate, the saucer, the plate stacked on the towel; the
 * bowl, the mug and the pan beside them. World space.
 */
export function pilePoses(profiles: Record<DishId, Profile>): Record<DishId, Pose> {
  const towel = 0.006;
  const base = PILE.at;
  const big = profiles.bigPlate;
  const saucer = profiles.saucer;
  const plate = profiles.plate;
  const yBig = towel + big.height / 2;
  // Each rests on the one under it where its foot meets that one's front.
  const ySaucer = yBig + faceHeightAt(big, 'front', footR(saucer)) + saucer.height / 2 + 0.003;
  const yPlate = ySaucer + faceHeightAt(saucer, 'front', footR(plate)) + plate.height / 2 + 0.003;
  const stack = new THREE.Vector3(base.x - 0.05, 0, base.z + 0.05);
  const at = (dx: number, dz: number, y: number) => new THREE.Vector3(stack.x + dx, y, stack.z + dz);
  return {
    bigPlate: pose(at(0, 0, yBig), yawQ(0.3)),
    saucer: pose(at(0.03, 0.02, ySaucer), yawQ(1.1)),
    plate: pose(at(-0.02, 0.01, yPlate), yawQ(-0.4)),
    // The mug soaking in the basin, its handle to the front; the bowl upside down behind the stack; the pan at the back
    // with its handle out to the right.
    mug: pose(new THREE.Vector3(BASIN.at.x + 0.08, 0.02 + profiles.mug.height / 2, BASIN.at.z + 0.06), yawQ(-1.2)),
    bowl: pose(new THREE.Vector3(base.x + 0.6, profiles.bowl.height / 2, base.z - 0.65), flipQ.clone()),
    pan: pose(new THREE.Vector3(base.x + 0.05, profiles.pan.height / 2, base.z - 1.15), new THREE.Quaternion()),
  };
}

/**
 * The rack, in world space, from its front end (by the turntable) back: the pan upside down, its handle out to the
 * side; the bowl upside down with the mug upside down on its foot; then the three plates upright between the pegs,
 * the smallest first, their fronts to the front end (and so to the camera).
 */
export function rackPoses(profiles: Record<DishId, Profile>): Record<DishId, Pose> {
  const turn = yawQ(RACK.yaw);
  const place = (x: number, y: number, z: number, q: THREE.Quaternion): Pose =>
    pose(new THREE.Vector3(x, y, z).applyQuaternion(turn).add(RACK.at), q.clone().premultiply(turn));
  // Upright and turned to face the rack's front end (its −x).
  const facing = UPRIGHT.clone().premultiply(yawQ(-Math.PI / 2));
  const upright = (id: DishId, x: number) => place(x, RACK.base + profiles[id].radius, 0, facing);
  // Each plate in the slot between two pegs.
  const slot = (i: number) => (RACK.pegs[i] + RACK.pegs[i + 1]) / 2;
  const { bowl, mug, pan } = profiles;
  return {
    pan: place(-0.5, RACK.base + pan.height / 2, 0, flipQ.clone().premultiply(yawQ(Math.PI / 2))),
    bowl: place(0.12, RACK.base + bowl.height / 2, 0, flipQ.clone()),
    mug: place(0.12, RACK.base + bowl.height + mug.height / 2 + 0.002, 0, flipQ.clone().premultiply(yawQ(0.9))),
    saucer: upright('saucer', slot(0)),
    plate: upright('plate', slot(1)),
    bigPlate: upright('bigPlate', slot(2)),
  };
}

/**
 * Where each dish shows at the end, gathered round the stand on the turntable, so the replay and the before/after line
 * cross the whole set: the big plate back on the stand, the plate and the bowl to its left, the mug on its saucer and
 * the pan to its right, floating over the board and turned to the camera. `at`: the dish's middle in turntable space
 * (the board's top is y = TABLE.H); `tilt`: how far its front leans back from facing the camera (0) to facing up (π/2,
 * as a bowl stands on a table); `yaw`: its turn about y; `spin`: its turn about its own axis first, which sets where a
 * handle points.
 */
export interface ShowSpot {
  at: [number, number, number];
  tilt: number;
  yaw: number;
  spin?: number;
}

/** The dishes that show round the stand (the big plate shows on it). */
export type ShowId = Exclude<DishId, 'bigPlate'>;

export const SHOW: Record<Exclude<ShowId, 'mug'>, ShowSpot> = {
  plate: { at: [-0.84, TABLE.H + 0.55, -0.2], tilt: 0.2, yaw: 0.3 },
  bowl: { at: [-0.72, TABLE.H + 0.23, 0.45], tilt: 0.95, yaw: 0.3 },
  saucer: { at: [0.74, TABLE.H + 0.3, -0.25], tilt: 1.25, yaw: -0.25 },
  pan: { at: [0.5, TABLE.H + 0.2, 0.52], tilt: 0.85, yaw: 0.25 },
};

/** A dish's pose at a show spot, in turntable space. */
export function showPose(spot: ShowSpot): Pose {
  const q = yawQ(spot.spin ?? 0)
    .premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2 - spot.tilt))
    .premultiply(yawQ(spot.yaw));
  return pose(new THREE.Vector3(...spot.at), q);
}

/** Where each dish shows at the end, in turntable space: the mug stands on its saucer, its handle to the right. */
export function showPoses(profiles: Record<DishId, Profile>): Record<ShowId, Pose> {
  const saucer = showPose(SHOW.saucer);
  const up = faceHeightAt(profiles.saucer, 'front', footR(profiles.mug)) + profiles.mug.height / 2 + 0.002;
  const mug = pose(new THREE.Vector3(0, up, 0).applyQuaternion(saucer.q).add(saucer.p), saucer.q.clone());
  return { plate: showPose(SHOW.plate), bowl: showPose(SHOW.bowl), saucer, mug, pan: showPose(SHOW.pan) };
}
