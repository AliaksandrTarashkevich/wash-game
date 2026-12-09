import * as THREE from 'three';
import { aim, type Footing, type Hit, type Proxy } from './aim';
import { PASS } from '../dirt/mask';
import { fanFrame } from './hand';
import { TABLE } from '../props';

/** Where the water lands this frame, in turntable space. `point` is the middle of the spot, where the stream ends. */
export interface Landing extends Hit {
  /** The way the water flies, from the nozzle, unit length. */
  dir: THREE.Vector3;
  /** Where the water first meets the surface: `point` itself, unless only the edge of the fan's strip meets it. */
  contact: THREE.Vector3;
  /** The part of the strip that meets the surface, where the water splashes: its middle and half its length. */
  splash: { point: THREE.Vector3; reach: number };
  /**
   * How far each slice of the strip flies, from one end of it to the other (bottom to top while the fan stands
   * upright), in parts of the stream's length (from the nozzle to `point`). Infinity: the slice meets nothing near and
   * flies on, over the top of the wall or into the sky. Without it (a landing found some other way, such as a lob), the
   * whole stream ends where it lands.
   */
  sheet?: number[];
}

/** A level's own shapes: where a ray, in turntable space, meets them first, or null. */
export type ShapeHit = (ray: THREE.Ray) => Hit | null;

/** What the camera sees farther than this from the table's axis is background: the desk beyond the base. */
const NEAR = TABLE.R + 0.3;
/** A stream that meets nothing reaches this far past the point it was aimed through, fading out. */
const OPEN_PAST = 2.5;
/**
 * Water that meets nothing within this distance past where it was aimed, or past where the rest of the strip lands,
 * flies on and fades out: beyond lies only the desk far behind the diorama.
 */
const PAST = NEAR;
/** The strip is tested as rays across it, at most this far apart, in meters. */
const STRIP_STEP = 0.015;

/** How the player holds the lance this frame (spray/hand.ts). */
export interface Hold {
  /** How far along the view the player aims, eased across edges (AimDepth). Without it, to what the view meets now. */
  at?: number;
  /** The frame's length in seconds: over it a lobbed arc rises or flattens toward the one the spot needs (a walk). */
  dt?: number;
  /** How far the fan's strip is turned from upright around the stream, in radians (FanTurn); upright without it. */
  turn?: number;
}

/** A slice of the strip: how far above the stream's middle it flies, what it meets, and how far away. */
interface Slice {
  at: number;
  hit: Hit;
  /** Infinity when it meets nothing. */
  far: number;
}

/**
 * Where the water lands. The player aims through the camera, but the water comes from the nozzle, lower and to the
 * right: it flies straight from there toward the point aimed at and stops at the first surface in its way. So it
 * never passes through the wall to reach what only the camera can see. Aimed past the diorama, it flies through the
 * point where the player's line of sight passes the diorama, and on: it fades out rather than landing on the desk far
 * behind.
 * The strip reaches `reach` above and below the stream (the fan's sheet), and each slice of it flies on until it
 * meets something. When the stream's centre washes nothing, the first washable surface the strip meets catches the
 * water: aimed just over the top of the wall, the fan's lower edge washes the top while the middle of the spot is in
 * the air, and the slices above the top fly on over the wall.
 * `shapes`: the level's own hit test for what boxes can't describe (the pig's round body), tried along with the boxes.
 * `hold.at`: how far along the view the point aimed at lies, the depth the hand eases to (AimDepth), so the stream
 * sweeps across an edge rather than jumping. Without it, the aim is what the view meets now.
 */
export function waterLanding(
  view: THREE.Ray,
  nozzle: THREE.Vector3,
  reach: number,
  proxies: Proxy[],
  tableR: number,
  footing?: Footing,
  shapes?: ShapeHit,
  hold: Hold = {},
): Landing {
  // The boxes, and the level's own shapes if it has any: whichever the ray meets first.
  const cast = (ray: THREE.Ray) => nearer(ray, aim(ray, proxies, tableR, footing), shapes?.(ray) ?? null);
  const aimed = view.at(hold.at ?? aimDistance(view, proxies, tableR, footing, shapes), new THREE.Vector3());
  const dir = aimed.clone().sub(nozzle).normalize();

  // The strip: square to the stream and turned as the lance is, like the spot that washes it (sprayInputs in
  // dirt/mask.ts).
  const { spread } = fanFrame(dir, hold.turn ?? 0);
  const n = Math.max(1, Math.ceil(reach / STRIP_STEP));
  const step = reach / n;
  const slices: Slice[] = [];
  for (let i = -n; i <= n; i++) {
    const from = nozzle.clone().addScaledVector(spread, i * step);
    const hit = cast(new THREE.Ray(from, dir));
    slices.push({ at: i * step, hit, far: hit.kind === 'none' ? Infinity : hit.point.distanceTo(from) });
  }
  const centre = slices[n];
  const around = (point: THREE.Vector3, sheet: number[]) => splashAround(point, spread, sheet, n, step, reach);

  if (centre.hit.kind === 'wash') {
    const sheet = sheetOf(slices, centre.far);
    return { ...centre.hit, dir, contact: centre.hit.point.clone(), splash: around(centre.hit.point, sheet), sheet };
  }

  // The spot sits where the strip first meets a washable surface nearer than the centre's own landing; what it meets
  // there, as deep as the spot washes, splashes.
  const caught = slices.filter((s, i) => i !== n && s.hit.kind === 'wash' && s.far < centre.far);
  if (caught.length > 0) {
    const first = caught.reduce((a, b) => (b.far < a.far ? b : a));
    const wet = caught.filter((c) => c.far <= first.far + PASS.depth);
    const lo = Math.max(-reach, Math.min(...wet.map((c) => c.at)) - step / 2);
    const hi = Math.min(reach, Math.max(...wet.map((c) => c.at)) + step / 2);
    const point = nozzle.clone().addScaledVector(dir, first.far);
    return {
      kind: 'wash',
      frame: first.hit.frame,
      point,
      normal: first.hit.normal,
      dir,
      contact: first.hit.point,
      splash: { point: point.clone().addScaledVector(spread, (lo + hi) / 2), reach: (hi - lo) / 2 },
      sheet: sheetOf(slices, first.far),
    };
  }

  // Nothing near in its way: the stream flies on past the point aimed through and fades out.
  const toAimed = aimed.distanceTo(nozzle);
  if (centre.hit.kind === 'none' || (!onDiorama(centre.hit) && centre.far > toAimed + PAST)) {
    const point = nozzle.clone().addScaledVector(dir, toAimed + OPEN_PAST);
    return {
      kind: 'none',
      frame: null,
      point,
      normal: new THREE.Vector3(),
      dir,
      contact: point.clone(),
      splash: { point: point.clone(), reach },
      sheet: slices.map(() => Infinity),
    };
  }
  const point = centre.hit.point;
  const sheet = sheetOf(slices, centre.far);
  return { ...centre.hit, point, dir, contact: point.clone(), splash: around(point, sheet), sheet };
}

/** How far each slice flies, in parts of the stream's length; Infinity for those meeting nothing within PAST of its end. */
function sheetOf(slices: Slice[], length: number): number[] {
  return slices.map((s) => (s.far > length + PAST ? Infinity : s.far / length));
}

/** The splash: along the run of slices around the stream's middle that land, rather than fly on. */
function splashAround(point: THREE.Vector3, spread: THREE.Vector3, sheet: number[], n: number, step: number, reach: number) {
  let lo = n;
  let hi = n;
  while (lo > 0 && Number.isFinite(sheet[lo - 1])) lo--;
  while (hi < sheet.length - 1 && Number.isFinite(sheet[hi + 1])) hi++;
  const a = Math.max(-reach, (lo - n) * step - step / 2);
  const b = Math.min(reach, (hi - n) * step + step / 2);
  return { point: point.clone().addScaledVector(spread, (a + b) / 2), reach: (b - a) / 2 };
}

/**
 * How far along the view the player aims: to what the view meets on the diorama; aimed past it, to where the view
 * passes it.
 */
export function aimDistance(view: THREE.Ray, proxies: Proxy[], tableR: number, footing?: Footing, shapes?: ShapeHit): number {
  const seen = nearer(view, aim(view, proxies, tableR, footing), shapes?.(view) ?? null);
  return onDiorama(seen) ? seen.point.distanceTo(view.origin) : passing(view, seen);
}

/** Whether the camera's ray meets the diorama itself (or the desk right around its base). */
function onDiorama(seen: Hit): boolean {
  return seen.kind !== 'none' && seen.point.x * seen.point.x + seen.point.z * seen.point.z <= NEAR * NEAR;
}

/** How far along the ray it passes closest to the table's axis: there it passes the diorama. Never past what it hits. */
function passing(view: THREE.Ray, seen: Hit): number {
  const o = view.origin;
  const d = view.direction;
  const a = d.x * d.x + d.z * d.z;
  const t = a > 1e-9 ? Math.max(0, -(o.x * d.x + o.z * d.z) / a) : 0;
  return seen.kind === 'none' ? t : Math.min(t, seen.point.distanceTo(o));
}

/** The nearer of what the boxes and the shapes put in the ray's way. */
function nearer(ray: THREE.Ray, box: Hit, shape: Hit | null): Hit {
  if (!shape || shape.kind === 'none') return box;
  if (box.kind === 'none') return shape;
  return shape.point.distanceToSquared(ray.origin) < box.point.distanceToSquared(ray.origin) ? shape : box;
}
