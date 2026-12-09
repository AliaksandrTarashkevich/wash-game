import * as THREE from 'three';
import { follow } from '../spray/hand';
import type { Hold, Landing } from '../spray/landing';
import type { MeshHit, SourceFilter } from '../spray/meshHit';
import type { Nozzle } from '../spray/nozzles';
import { FollowCam, walkDir } from './followCam';
import { Gait } from './gait';
import { buildLance, WALK_NOZZLES } from './lance';
import { arcTo, LOB, lobTo, type Lob } from './lob';
import { Walker } from './walker';
import { WALK_HINT, WalkControls } from './walkControls';

const deg = THREE.MathUtils.degToRad;

/** The lens and the first view for a world a hand tall, and how much smaller the splash is drawn there. */
export const WALK_VIEW = { fov: 50, near: 0.005, pitch: deg(20), dist: 0.42, splash: 0.3 };
/** How fast he turns to face his water, or the way he walks, per second. */
const FACE = 12;
/** Where the lance sits on him: his right hand (he faces +z, so his right is -x), at the height of his hands. */
const HAND = new THREE.Vector3(-0.024, 0.047, 0.012);
const UP = new THREE.Vector3(0, 1, 0);
/** Aimed at nothing, the water flies toward the point this far along the view. */
const OPEN_AT = 2;

/** Where the water lands from the lance, in the diorama's space, and the point its arc bends through. */
export interface WalkLanding extends Landing {
  /** The control point of the arc the water flies, in the diorama's space; null leaves the stream its own bulge. */
  bend: THREE.Vector3 | null;
}

export interface WalkSetup {
  /** The diorama: the walk works in its space and stands the cleaner in it. */
  root: THREE.Object3D;
  /** What the water lands on and what he walks on, in the root's space. */
  hits: MeshHit;
  /** What blocks and carries him. */
  solid: SourceFilter;
  /** What stops the camera: by default what is solid. */
  camera?: SourceFilter;
  /** How far from the table's axis he may walk. */
  edge: number;
  /** The cleaner figure, feet at its origin, facing +z. */
  cleaner: THREE.Object3D;
  start: THREE.Vector3;
  /** The way he and the camera face at the start: 0 looks toward +z. */
  yaw: number;
  /** The garden's ground height: the camera never dips below it, even past the garden's edge. */
  ground?: number;
}

/**
 * Walking a diorama as the tiny cleaner: his legs, the camera that follows him, his lance and the water's arc from it.
 * Everything is in the diorama's own space, so the engine may lift and turn the table under it.
 */
export class CottageWalk {
  readonly figure = new THREE.Group();
  readonly walker: Walker;
  readonly cam: FollowCam;
  readonly gait = new Gait();
  readonly lance = buildLance();
  /** The point the tilt-shift keeps sharp, in world space: him. */
  readonly focus = new THREE.Vector3();
  readonly nozzles: Record<Nozzle['id'], Nozzle> = WALK_NOZZLES;
  readonly splash = WALK_VIEW.splash;
  readonly keys = WALK_HINT;
  /** Scripted walking for checks: the stick held at [fwd, side] instead of the keys. */
  stick: [number, number] | null = null;
  private controls: WalkControls | null = null;
  /** The lens the camera had before setup took it, to give back on release. */
  private lens: { fov: number; near: number } | null = null;
  private hits: MeshHit;
  private face: number;
  private lob: Lob | null = null;
  private sprayed = false;
  /** Whether he sprayed the frame before: a new spray takes its arc as it comes. */
  private wasSpraying = false;
  /** The lift of the arc the water flies now, easing toward the one the spot under the cursor needs. */
  private lift: number | null = null;
  private changed = true;
  private readonly lastCam = new THREE.Vector3();
  private readonly lastFigure = new THREE.Vector3();
  private lastFace = 0;
  private readonly v = new THREE.Vector3();

  constructor(private readonly s: WalkSetup) {
    this.hits = s.hits;
    this.walker = new Walker({ hits: s.hits, solid: s.solid, edge: s.edge }, s.start);
    this.walker.heading = s.yaw;
    this.face = s.yaw;
    this.cam = new FollowCam({ yaw: s.yaw, pitch: WALK_VIEW.pitch, dist: WALK_VIEW.dist, floor: s.ground });
    this.figure.rotation.order = 'YXZ';
    this.figure.add(s.cleaner);
    this.lance.group.position.copy(HAND);
    this.figure.add(this.lance.group);
    s.root.add(this.figure);
  }

  /** Stands him at (x, z), dropped onto whatever is under him, facing `yaw` with the camera behind him. */
  place(x: number, z: number, yaw: number): void {
    const w = this.walker;
    w.pos.set(x, w.pos.y + 0.1, z);
    w.vel.set(0, 0, 0);
    w.heading = yaw;
    this.face = yaw;
    this.cam.yaw = yaw;
  }

  /** The way he faces now: toward his water while he sprays, else the way he walks. */
  get facing(): number {
    return this.face;
  }

  /** Takes over the camera's lens and listens to the keys and the trackpad on the canvas; again after a release. */
  setup(camera: THREE.PerspectiveCamera, el: HTMLElement): void {
    this.lens ??= { fov: camera.fov, near: camera.near };
    camera.fov = WALK_VIEW.fov;
    camera.near = WALK_VIEW.near;
    camera.updateProjectionMatrix();
    this.controls?.dispose();
    this.controls = new WalkControls(el);
    this.changed = true;
  }

  /** Gives the lens back as setup found it and stops listening: the level goes back to the shelf. */
  release(camera: THREE.PerspectiveCamera): void {
    this.controls?.dispose();
    this.controls = null;
    if (!this.lens) return;
    camera.fov = this.lens.fov;
    camera.near = this.lens.near;
    camera.updateProjectionMatrix();
    this.lens = null;
  }

  /** Moves him by the keys (or the scripted stick) and puts the camera behind him. Call once a frame, before land(). */
  update(dt: number, camera: THREE.PerspectiveCamera): void {
    const c = this.controls;
    if (c) {
      const look = c.take(dt);
      this.cam.yaw += look.yaw;
      this.cam.pitch += look.pitch;
      this.cam.dist *= look.zoom;
    }
    const [fwd, side] = this.stick ?? (c ? [c.fwd, c.side] : [0, 0]);
    const [wx, wz] = walkDir(this.cam.yaw, fwd, side);
    this.walker.update(dt, wx, wz);
    this.gait.update(dt, this.walker.vel.length());
    this.cam.update(dt, this.walker.pos, this.hits, this.s.camera ?? this.s.solid);
    this.s.root.updateWorldMatrix(true, false);
    const toWorld = this.s.root.matrixWorld;
    camera.position.copy(this.cam.position).applyMatrix4(toWorld);
    camera.lookAt(this.v.copy(this.cam.target).applyMatrix4(toWorld));
    camera.updateMatrixWorld();
    // The water's arc from the frame before: he keeps facing it while it flies.
    this.pose(dt, this.sprayed ? this.lob : null, toWorld);
    this.wasSpraying = this.sprayed;
    this.sprayed = false;
    this.focus.copy(this.walker.pos).applyMatrix4(toWorld);
    this.changed =
      camera.position.distanceToSquared(this.lastCam) > 1e-12 ||
      this.figure.position.distanceToSquared(this.lastFigure) > 1e-12 ||
      Math.abs(this.face - this.lastFace) > 1e-6;
    this.lastCam.copy(camera.position);
    this.lastFigure.copy(this.figure.position);
    this.lastFace = this.face;
  }

  /** Whether he, his camera or a held key still moves anything: the game doesn't sleep until all are still. */
  get moving(): boolean {
    return this.changed || Boolean(this.controls?.held) || this.stick !== null;
  }

  /** The lance's tip in world space, where the stream starts. */
  nozzle(out: THREE.Vector3): THREE.Vector3 {
    return this.lance.tip.getWorldPosition(out);
  }

  /**
   * Where the water lands when he aims along `view` (in the diorama's space): from the lance toward what the view
   * meets, lobbed over whatever is in the way. Like him, the water goes through what is soft (grass, flowers, leaves).
   * The water follows his hand: it flies through the point `hold.at` along the view (the depth the aim eases to, so it
   * sweeps across an edge rather than jumping), and over `hold.dt` seconds its arc rises or flattens toward the one the
   * spot under the cursor needs. Without them, it takes the arc the spot needs at once.
   */
  land(view: THREE.Ray, reach: number, hold: Hold = {}): WalkLanding {
    const easing = this.wasSpraying && hold.dt !== undefined && this.lift !== null;
    this.sprayed = true;
    const nozzle = this.s.root.worldToLocal(this.nozzle(new THREE.Vector3()));
    const aim = this.hits.raycast(view, Infinity, this.s.solid);
    // The lift the spot needs: lobbed over the eaves onto a roof, nearly straight at a wall in plain view.
    const need = aim ? lobTo(this.hits, nozzle, aim, this.s.solid).lift : LOB.lifts[0];
    this.lift = easing ? follow(this.lift!, need, hold.dt!) : need;
    const to = view.at(hold.at ?? (aim ? aim.point.distanceTo(view.origin) : OPEN_AT), new THREE.Vector3());
    const lob = arcTo(this.hits, nozzle, to, this.lift, this.s.solid);
    this.lob = lob;
    const dir = lob.p2.clone().sub(lob.p1).normalize();
    if (!lob.hit) return this.open(lob.p2.clone(), dir, reach, lob.p1.clone());
    const normal = lob.hit.normal.clone();
    if (normal.dot(dir) > 0) normal.negate();
    // The cottage is one model: every washable hit shares frame 0, so a stroke runs on from a wall over a beam.
    const frame = lob.hit.key === null ? null : 0;
    return {
      kind: frame === null ? 'solid' : 'wash',
      point: lob.p2.clone(),
      normal,
      frame,
      dir,
      contact: lob.p2.clone(),
      splash: { point: lob.p2.clone(), reach },
      bend: lob.p1.clone(),
    };
  }

  /** How far along `view` he aims: to what it meets (not what is soft), or OPEN_AT into the air. */
  aimDistance(view: THREE.Ray): number {
    const aim = this.hits.raycast(view, Infinity, this.s.solid);
    return aim ? aim.point.distanceTo(view.origin) : OPEN_AT;
  }

  private open(point: THREE.Vector3, dir: THREE.Vector3, reach: number, bend: THREE.Vector3 | null): WalkLanding {
    return { kind: 'none', point, normal: UP.clone(), frame: null, dir, contact: point.clone(), splash: { point: point.clone(), reach }, bend };
  }

  private pose(dt: number, lob: Lob | null, toWorld: THREE.Matrix4): void {
    const p = this.gait.pose();
    const w = this.walker;
    // While he sprays he faces his water, so he can walk sideways along a wall washing it.
    let want = this.face;
    if (lob) want = Math.atan2(lob.p1.x - w.pos.x, lob.p1.z - w.pos.z);
    else if (w.vel.lengthSq() > 1e-4) want = w.heading;
    this.face += Math.atan2(Math.sin(want - this.face), Math.cos(want - this.face)) * (1 - Math.exp(-FACE * dt));
    this.figure.position.set(w.pos.x, w.pos.y + p.lift, w.pos.z);
    this.figure.rotation.set(p.lean, this.face, p.roll);
    this.figure.updateMatrixWorld(true);
    // The lance points along the water's first stretch.
    if (lob) this.lance.group.lookAt(this.v.copy(lob.p1).applyMatrix4(toWorld));
    else this.lance.group.rotation.set(0.5, 0, 0);
    // With the camera pressed into his back he would fill the screen from inside: hide him instead.
    this.figure.visible = !this.cam.tooClose;
  }
}
