import * as THREE from 'three';
import { smootherstep } from './hub';

const deg = THREE.MathUtils.degToRad;

/** A view round a point: the point the camera looks at, how far back it stands, how high it looks down, how far round. */
export interface OrbitView {
  look: THREE.Vector3;
  dist: number;
  elev: number;
  azim: number;
}

/**
 * The room the title screen keeps round the shelf, as shares of the view: the game's name and the stars over it, the
 * call to action under it, a little at the sides.
 */
export const MARGIN = { top: 0.17, bottom: 0.12, side: 0.035 };
/** The shelf is seen from a little above and to the right. */
const ELEV = deg(10);
const AZIM = deg(3);

/**
 * The view of the shelf that fits it whole on a screen of this aspect, between the title and the call to action:
 * as near as it may stand, so the figurines show as big as they can.
 */
export function shelfView(bounds: THREE.Box3, fov: number, aspect: number): OrbitView {
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const tanV = Math.tan(deg(fov) / 2);
  const tanH = tanV * aspect;
  const band = 1 - MARGIN.top - MARGIN.bottom;
  const wide = 1 - 2 * MARGIN.side;
  // The front of the shelf is half its depth nearer than its middle; seen from above, its depth shows too.
  const tall = size.y * Math.cos(ELEV) + size.z * Math.sin(ELEV);
  let dist = Math.max(tall / 2 / (tanV * band), size.x / 2 / (tanH * wide)) + size.z / 2;
  // The middle of the band between the title and the call to action is a little under the screen's: look a little over
  // the shelf's middle, so it sits there.
  const view = (d: number): OrbitView => {
    const look = center.clone();
    look.y += (MARGIN.top - MARGIN.bottom) * d * tanV;
    return { look, dist: d, elev: ELEV, azim: AZIM };
  };
  // That leaves out how the slight turn brings one end of a long shelf nearer: look at its corners from there and move
  // to where the one furthest out just fits.
  const camera = new THREE.PerspectiveCamera(fov, aspect, 0.05, 1000);
  const corner = new THREE.Vector3();
  const overshoot = (d: number): number => {
    const v = view(d);
    orbitPosition(v, camera.position);
    camera.lookAt(v.look);
    camera.updateMatrixWorld();
    let over = 0;
    for (let c = 0; c < 8; c++) {
      corner.set(c & 1 ? bounds.max.x : bounds.min.x, c & 2 ? bounds.max.y : bounds.min.y, c & 4 ? bounds.max.z : bounds.min.z).project(camera);
      over = Math.max(over, Math.abs(corner.x) / wide, Math.abs(corner.y - (MARGIN.bottom - MARGIN.top)) / band);
    }
    return over;
  };
  for (let i = 0; i < 6; i++) dist *= overshoot(dist);
  const left = overshoot(dist);
  if (left > 1) dist *= left;
  return view(dist);
}

/** Where a camera on this view stands. */
export function orbitPosition(v: OrbitView, out: THREE.Vector3): THREE.Vector3 {
  return out.set(
    v.look.x + v.dist * Math.cos(v.elev) * Math.sin(v.azim),
    v.look.y + v.dist * Math.sin(v.elev),
    v.look.z + v.dist * Math.cos(v.elev) * Math.cos(v.azim),
  );
}

/** The view `k` of the way from one to the other: the point looked at slides, the distance and the angles ease. */
export function mixViews(a: OrbitView, b: OrbitView, k: number, out: OrbitView): OrbitView {
  out.look.lerpVectors(a.look, b.look, k);
  out.dist = THREE.MathUtils.lerp(a.dist, b.dist, k);
  out.elev = THREE.MathUtils.lerp(a.elev, b.elev, k);
  out.azim = THREE.MathUtils.lerp(a.azim, b.azim, k);
  return out;
}

/**
 * A camera handed over without a cut: from the pose it had when the blend began, it eases over `seconds` to wherever
 * it is placed now each frame (the follow camera behind the cleaner, or the flight's path), its lens too.
 */
export class CameraBlend {
  private readonly from = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 24 };
  private time = 0;
  private seconds = 0;

  /** Starts from the camera as it is now. */
  start(camera: THREE.PerspectiveCamera, seconds: number): void {
    this.from.pos.copy(camera.position);
    this.from.quat.copy(camera.quaternion);
    this.from.fov = camera.fov;
    this.time = 0;
    this.seconds = seconds;
  }

  stop(): void {
    this.seconds = 0;
  }

  get active(): boolean {
    return this.time < this.seconds;
  }

  /**
   * The camera has just been placed where it should be, with the lens `fov`: pulls it back toward where the blend
   * began, less each frame, and steps the blend's clock by dt.
   */
  apply(camera: THREE.PerspectiveCamera, fov: number, dt: number): void {
    if (!this.active) {
      if (camera.fov !== fov) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      return;
    }
    this.time = Math.min(this.seconds, this.time + dt);
    const k = smootherstep(this.time / this.seconds);
    camera.position.lerpVectors(this.from.pos, camera.position, k);
    camera.quaternion.slerpQuaternions(this.from.quat, camera.quaternion, k);
    camera.fov = THREE.MathUtils.lerp(this.from.fov, fov, k);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
}
