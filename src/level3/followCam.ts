import * as THREE from 'three';
import type { MeshHit, SourceFilter } from '../spray/meshHit';

const deg = THREE.MathUtils.degToRad;

/** The camera behind the tiny cleaner, in metres and radians. */
export const CAM = {
  /** It looks at this point above his feet: his chest, on a 10 cm figure. */
  lift: 0.08,
  distMin: 0.15,
  /** Far enough back to see the whole roof over the house from the garden. */
  distMax: 1.6,
  /** Below his chest it looks up, at the eaves and the ridge over him; the ground holds it up. */
  pitchMin: deg(-30),
  pitchMax: deg(70),
  /** Stays this far in front of a surface it pulled in against. */
  pad: 0.012,
  /** Stays this far above the floor it is given: a lens skimming the ground sees a blur of grass or the base's rim. */
  floorClear: 0.025,
  /** Shortest arm. Never through a wall comes first, so this is tiny. */
  armMin: 0.01,
  /** Below this arm the camera is inside his silhouette: the level fades him out. */
  fadeArm: 0.07,
  /** How fast it eases back out once the way is clear (1/s); pulling in is instant. */
  easeOut: 3,
  /** How fast it follows him (1/s): sideways, and up and down over steps. */
  follow: 10,
  followY: 6,
};

/**
 * The walking direction for keys, in the world: `fwd` +1 for W, -1 for S; `side` +1 for D, -1 for A; for a camera
 * looking at `yaw` (0 toward +z). W walks away from the camera. Diagonals are no faster.
 */
export function walkDir(yaw: number, fwd: number, side: number): [number, number] {
  let x = Math.sin(yaw) * fwd - Math.cos(yaw) * side;
  let z = Math.cos(yaw) * fwd + Math.sin(yaw) * side;
  const len = Math.hypot(x, z);
  if (len > 1) {
    x /= len;
    z /= len;
  }
  return [x, z];
}

/** Unit vector from the camera's look point back to the camera, for a yaw (0 looks toward +z) and a pitch. */
export function camBack(yaw: number, pitch: number, out = new THREE.Vector3()): THREE.Vector3 {
  const c = Math.cos(pitch);
  return out.set(-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c);
}

/**
 * How long the arm can be along `ray` (from the look point back toward the camera) when it wants `dist`: up to what is
 * solid, and never down to `floor`, the garden's ground height, which goes on past the garden's edge where no mesh is.
 */
export function armRoom(hits: MeshHit, solid: SourceFilter, ray: THREE.Ray, dist: number, floor = -Infinity): number {
  const hit = hits.raycast(ray, dist + CAM.pad, solid);
  let d = hit ? hit.distance : Infinity;
  if (ray.direction.y < 0) d = Math.min(d, Math.max(0, (floor + CAM.floorClear - ray.origin.y) / ray.direction.y));
  // Right against a wall, halfway to it beats the minimum arm: never through the wall comes first.
  return d <= dist + CAM.pad ? Math.max(Math.min(CAM.armMin, d / 2), d - CAM.pad) : dist;
}

/**
 * A third-person camera on an arm behind the cleaner, above him or below his chest looking up. The arm pulls in at once
 * when something comes between him and the camera, so it never looks through a wall, and eases back out when the way
 * is clear.
 */
export class FollowCam {
  /** Where the camera looks, 0 toward +z, a quarter turn toward +x. */
  yaw: number;
  /** Actual arm length, after pulling in. */
  arm: number;
  /** The point it looks at, following his chest. */
  readonly target = new THREE.Vector3();
  readonly position = new THREE.Vector3();
  private pitchValue = 0;
  private distValue = 0;
  private started = false;
  private readonly ray = new THREE.Ray();
  /** The garden's ground height: the camera never dips below it, even past the garden's edge. */
  private readonly floor: number;

  constructor(init: { yaw: number; pitch: number; dist: number; floor?: number }) {
    this.yaw = init.yaw;
    this.pitch = init.pitch;
    this.dist = init.dist;
    this.arm = this.dist;
    this.floor = init.floor ?? -Infinity;
  }

  /** How far it looks down on him (below 0: up past him). */
  get pitch(): number {
    return this.pitchValue;
  }
  set pitch(p: number) {
    this.pitchValue = THREE.MathUtils.clamp(p, CAM.pitchMin, CAM.pitchMax);
  }

  /** The arm length it wants when nothing is in the way. */
  get dist(): number {
    return this.distValue;
  }
  set dist(d: number) {
    this.distValue = THREE.MathUtils.clamp(d, CAM.distMin, CAM.distMax);
  }

  get tooClose(): boolean {
    return this.arm < CAM.fadeArm;
  }

  /** Unit vector from the target back to the camera. */
  back(out = new THREE.Vector3()): THREE.Vector3 {
    return camBack(this.yaw, this.pitch, out);
  }

  update(dt: number, feet: THREE.Vector3, hits: MeshHit, solid: SourceFilter): void {
    const wx = feet.x, wy = feet.y + CAM.lift, wz = feet.z;
    if (!this.started) {
      this.target.set(wx, wy, wz);
      this.started = true;
    } else if (dt > 0) {
      const k = 1 - Math.exp(-CAM.follow * dt);
      const ky = 1 - Math.exp(-CAM.followY * dt);
      this.target.x += (wx - this.target.x) * k;
      this.target.y += (wy - this.target.y) * ky;
      this.target.z += (wz - this.target.z) * k;
    }
    this.ray.origin.copy(this.target);
    this.back(this.ray.direction);
    const room = armRoom(hits, solid, this.ray, this.dist, this.floor);
    if (room < this.arm) this.arm = room;
    else this.arm += (room - this.arm) * (1 - Math.exp(-CAM.easeOut * Math.max(dt, 0)));
    this.position.copy(this.target).addScaledVector(this.ray.direction, this.arm);
  }
}
