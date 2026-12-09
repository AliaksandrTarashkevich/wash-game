import * as THREE from 'three';
import type { MeshHit, SourceFilter } from '../spray/meshHit';

/** The tiny cleaner's body and gait, in metres and seconds. The model is 10 cm tall and 5.8 cm across the arms. */
export const WALK = {
  /** Body radius: boots and belly, not the arms, so he fits between fence posts. */
  radius: 0.02,
  height: 0.1,
  /** Steps he takes without noticing: flagstones, the door step. */
  stepUp: 0.02,
  /** Drops he follows straight down; deeper ones he falls. */
  stepDown: 0.04,
  speed: 0.3,
  /** How quickly he gets up to speed and stops (1/s). */
  accel: 12,
  /** How quickly he turns to where he walks (1/s). */
  turn: 10,
  /** Longest frame he simulates in one go (s); a slower frame just walks less. */
  maxDt: 0.25,
};

const GRAVITY = 9.8;

/** What he walks on and bumps into. */
export interface WalkWorld {
  hits: MeshHit;
  /** Sources that block and carry him: walls, fence, path, lawn. Grass and flowers are walked through. */
  solid: SourceFilter;
  /** How far from the table's axis his centre may go, so he never walks off the turntable. */
  edge: number;
}

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * A kinematic body: two stacked spheres pushed out of whatever they touch, feet that follow the ground over small
 * steps, and a smoothed walk toward the stick. `pos` is his feet, on the ground.
 */
export class Walker {
  readonly pos: THREE.Vector3;
  /** Horizontal velocity, as he actually moved (a wall takes away the part that walks into it). */
  readonly vel = new THREE.Vector3();
  /** Yaw he faces, 0 toward +z (the models' front), a quarter turn toward +x. */
  heading = 0;
  private fall = 0;
  private readonly centre = new THREE.Vector3();
  private readonly down = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));

  constructor(private readonly world: WalkWorld, start: THREE.Vector3) {
    this.pos = start.clone();
    this.land(0.05, 0.1);
  }

  /** The stick (wishX, wishZ) is a world-space direction, length up to 1. */
  update(dt: number, wishX: number, wishZ: number): void {
    if (!(dt > 0)) return;
    dt = Math.min(dt, WALK.maxDt);
    const len = Math.hypot(wishX, wishZ);
    if (len > 1) {
      wishX /= len;
      wishZ /= len;
    }
    const k = 1 - Math.exp(-WALK.accel * dt);
    let vx = this.vel.x + (wishX * WALK.speed - this.vel.x) * k;
    let vz = this.vel.z + (wishZ * WALK.speed - this.vel.z) * k;
    if (len === 0 && Math.hypot(vx, vz) < 0.002) vx = vz = 0;

    const x0 = this.pos.x;
    const z0 = this.pos.z;
    const steps = Math.max(1, Math.ceil((Math.hypot(vx, vz) * dt) / (WALK.radius * 0.5)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.pos.x += vx * h;
      this.pos.z += vz * h;
      this.collide();
      this.keepOnTable();
      this.followGround(h);
    }
    this.vel.set((this.pos.x - x0) / dt, 0, (this.pos.z - z0) / dt);
    if (len > 0 && this.vel.lengthSq() > 1e-8) {
      const want = Math.atan2(this.vel.x, this.vel.z);
      this.heading = wrapAngle(this.heading + wrapAngle(want - this.heading) * (1 - Math.exp(-WALK.turn * dt)));
    }
  }

  get moving(): boolean {
    return this.vel.lengthSq() > 0 || this.fall > 0;
  }

  /** Pushes the two body spheres out of solid surfaces, sideways only: the ground is the feet's business. */
  private collide(): void {
    const { hits, solid } = this.world;
    const r = WALK.radius;
    for (const lift of [WALK.stepUp + r, WALK.height - r]) {
      for (let it = 0; it < 4; it++) {
        this.centre.set(this.pos.x, this.pos.y + lift, this.pos.z);
        const near = hits.nearest(this.centre, r, solid);
        if (!near) break;
        let dx = this.centre.x - near.point.x;
        const dy = this.centre.y - near.point.y;
        let dz = this.centre.z - near.point.z;
        let d = Math.hypot(dx, dy, dz);
        if (d < 1e-7) {
          // Right on the surface: go by its normal.
          [dx, dz, d] = [near.faceNormal.x, near.faceNormal.z, 1];
        }
        const side = Math.hypot(dx, dz);
        // Something under or over him (a floor, a ledge), not beside him.
        if (side < 0.3 * d) break;
        const push = Math.min(r, ((r - Math.min(d, r)) * d) / side + 1e-5);
        this.pos.x += (dx / side) * push;
        this.pos.z += (dz / side) * push;
      }
    }
  }

  private keepOnTable(): void {
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > this.world.edge) {
      this.pos.x *= this.world.edge / r;
      this.pos.z *= this.world.edge / r;
    }
  }

  /** Feet onto the ground below: up a small step, down a small drop, or falling. */
  private followGround(dt: number): void {
    if (this.fall === 0 && this.land(WALK.stepUp + 0.001, WALK.stepUp + 0.001 + WALK.stepDown)) return;
    this.fall += GRAVITY * dt;
    const drop = this.fall * dt;
    if (!this.land(0.001, 0.001 + drop)) this.pos.y -= drop;
  }

  /** Looks for ground from `above` the feet down to `reach` below that; stands on it if found. */
  private land(above: number, reach: number): boolean {
    this.down.origin.set(this.pos.x, this.pos.y + above, this.pos.z);
    const hit = this.world.hits.raycast(this.down, reach, this.world.solid);
    if (!hit) return false;
    this.pos.y = hit.point.y;
    this.fall = 0;
    return true;
  }
}
