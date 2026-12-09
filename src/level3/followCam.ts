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
  /**
   * How far ahead it looks for what is about to come between him and the camera, at the pace he walks and the view
   * turns (s): it glides in front of a corner before the corner is there, so it never has to jump in.
   */
  ahead: 0.3,
  /**
   * Its look ahead reaches no further than this (m, rad); a bigger move or turn in one frame is a jump cut, such as a
   * check standing him somewhere, not a pace.
   */
  aheadMove: 0.12,
  aheadTurn: 0.6,
  /** How fast its sense of that pace follows the real one (1/s). */
  pace: 20,
  /** About how long the glide in front of something takes (s). */
  glideIn: 0.13,
  /** It waits this long after something was in its way before easing back out (s): past a row of posts it does not pump in and out. */
  hold: 0.4,
  /** About how long it takes to ease back out once the way is clear (s). */
  easeOut: 0.45,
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
 * One step of a critically damped spring from `x` toward `to`, with velocity `v` (as Unity's SmoothDamp): it gets there
 * in about `time` seconds, starting and arriving gently, never overshooting from rest. Returns the new [x, v].
 */
function glide(x: number, v: number, to: number, time: number, dt: number): [number, number] {
  const w = 2 / time;
  const k = w * dt;
  const e = 1 / (1 + k + 0.48 * k * k + 0.235 * k * k * k);
  const off = x - to;
  const pull = (v + w * off) * dt;
  return [to + (off + pull) * e, (v - w * pull) * e];
}

/** Where along the look ahead it checks, as parts of CAM.ahead. */
const AHEAD = [1 / 3, 2 / 3, 1];

/**
 * A third-person camera on an arm behind the cleaner, above him or below his chest looking up: a spring arm. It never
 * looks through a wall: what is between him and the camera, it is in front of at once. What is about to come between
 * them, by the pace he walks and the view turns, it glides in front of before it gets there, so it does not jump in;
 * and once the way is clear it waits a moment, then eases back out.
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
  /** The arm's speed in its glide (m/s, + outward). */
  private armSpeed = 0;
  /** How long nothing has been in its way, now or in a moment (s). */
  private clearFor = Infinity;
  /** Its sense of the pace: how fast he walks (m/s, level) and the view turns and tilts (rad/s). */
  private readonly pace = new THREE.Vector3();
  private turn = 0;
  private tilt = 0;
  private readonly lastFeet = new THREE.Vector3();
  private lastYaw = 0;
  private lastPitch = 0;
  private readonly probe = new THREE.Ray();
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
    dt = Math.max(dt, 0);
    if (!this.started) {
      this.target.set(wx, wy, wz);
      this.started = true;
    } else if (dt > 0) {
      const k = 1 - Math.exp(-CAM.follow * dt);
      const ky = 1 - Math.exp(-CAM.followY * dt);
      this.target.x += (wx - this.target.x) * k;
      this.target.y += (wy - this.target.y) * ky;
      this.target.z += (wz - this.target.z) * k;
      // The pace from his feet, not from the look point, which lags them: it knows he walks from his first steps.
      const mx = feet.x - this.lastFeet.x, mz = feet.z - this.lastFeet.z;
      const turned = this.yaw - this.lastYaw, tilted = this.pitch - this.lastPitch;
      if (Math.hypot(mx, mz) > CAM.aheadMove || Math.abs(turned) > CAM.aheadTurn || Math.abs(tilted) > CAM.aheadTurn) {
        this.pace.set(0, 0, 0);
        this.turn = this.tilt = 0;
      } else {
        const kp = 1 - Math.exp(-CAM.pace * dt);
        this.pace.x += (mx / dt - this.pace.x) * kp;
        this.pace.z += (mz / dt - this.pace.z) * kp;
        this.turn += (turned / dt - this.turn) * kp;
        this.tilt += (tilted / dt - this.tilt) * kp;
      }
    }
    this.lastFeet.copy(feet);
    this.lastYaw = this.yaw;
    this.lastPitch = this.pitch;

    this.ray.origin.copy(this.target);
    this.back(this.ray.direction);
    const room = armRoom(hits, solid, this.ray, this.dist, this.floor);
    // Where he and the view will be in a moment at this pace: what will be in the way there, it glides in front of now.
    let want = room;
    const speed = this.pace.length();
    for (const part of AHEAD) {
      const t = CAM.ahead * part;
      this.probe.origin.copy(this.target).addScaledVector(this.pace, Math.min(t, CAM.aheadMove / Math.max(speed, 1e-9)));
      const turn = THREE.MathUtils.clamp(this.turn * t, -CAM.aheadTurn, CAM.aheadTurn);
      const tilt = THREE.MathUtils.clamp(this.tilt * t, -CAM.aheadTurn, CAM.aheadTurn);
      camBack(this.yaw + turn, THREE.MathUtils.clamp(this.pitch + tilt, CAM.pitchMin, CAM.pitchMax), this.probe.direction);
      want = Math.min(want, armRoom(hits, solid, this.probe, this.dist, this.floor));
    }
    // Something holds it in (not just a shorter zoom): it waits for the way to stay clear before easing out.
    if (want < this.arm + 1e-4 && want < this.dist - 1e-4) this.clearFor = 0;
    else this.clearFor += dt;
    if (want < this.arm) {
      [this.arm, this.armSpeed] = glide(this.arm, Math.min(this.armSpeed, 0), want, CAM.glideIn, dt);
    } else if (this.clearFor >= CAM.hold) {
      [this.arm, this.armSpeed] = glide(this.arm, Math.max(this.armSpeed, 0), want, CAM.easeOut, dt);
    } else {
      this.armSpeed = 0;
    }
    // Never through a wall: what is between them now, it is in front of at once.
    if (this.arm > room) {
      this.arm = room;
      this.armSpeed = 0;
    }
    this.position.copy(this.target).addScaledVector(this.ray.direction, this.arm);
  }
}
