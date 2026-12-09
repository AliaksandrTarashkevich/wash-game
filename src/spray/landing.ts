import * as THREE from 'three';
import { aim, type Footing, type Hit, type Proxy } from './aim';
import { PASS } from '../dirt/mask';
import { TABLE } from '../props';

/** Where the water lands this frame, in turntable space. `point` is the middle of the spot, where the stream ends. */
export interface Landing extends Hit {
  /** The way the water flies, from the nozzle, unit length. */
  dir: THREE.Vector3;
  /** Where the water first meets the surface: `point` itself, unless only the edge of the fan's strip meets it. */
  contact: THREE.Vector3;
  /** The part of the strip that meets the surface, where the water splashes: its middle and half its length. */
  splash: { point: THREE.Vector3; reach: number };
}

/** A level's own shapes: where a ray, in turntable space, meets them first, or null. */
export type ShapeHit = (ray: THREE.Ray) => Hit | null;

/** What the camera sees farther than this from the table's axis is background: the desk beyond the base. */
const NEAR = TABLE.R + 0.3;
/** A stream that meets nothing reaches this far past the point it was aimed through, fading out. */
const OPEN_PAST = 2.5;
/** The strip is tested as rays across it, at most this far apart, in meters. */
const STRIP_STEP = 0.015;
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Where the water lands. The player aims through the camera, but the water comes from the nozzle, lower and to the
 * right: it flies straight from there toward the point aimed at and stops at the first surface in its way. So it
 * never passes through the wall to reach what only the camera can see. Aimed past the diorama, it flies through the
 * point where the player's line of sight passes the diorama, not toward the desk far behind it.
 * The strip reaches `reach` above and below the stream (the fan's sheet). When the stream's centre washes nothing,
 * the first washable surface the strip meets catches the water: aimed just over the top of the wall, the fan's lower
 * edge washes the top while the middle of the spot is in the air.
 * `shapes`: the level's own hit test for what boxes can't describe (the pig's round body), tried along with the boxes.
 */
export function waterLanding(
  view: THREE.Ray,
  nozzle: THREE.Vector3,
  reach: number,
  proxies: Proxy[],
  tableR: number,
  footing?: Footing,
  shapes?: ShapeHit,
): Landing {
  // The boxes, and the level's own shapes if it has any: whichever the ray meets first.
  const cast = (ray: THREE.Ray) => nearer(ray, aim(ray, proxies, tableR, footing), shapes?.(ray) ?? null);
  const seen = cast(view);
  const aimed = onDiorama(seen) ? seen.point.clone() : view.at(passing(view, seen), new THREE.Vector3());
  const dir = aimed.clone().sub(nozzle).normalize();
  const centre = cast(new THREE.Ray(nozzle.clone(), dir));
  if (centre.kind === 'wash') return { ...centre, dir, contact: centre.point.clone(), splash: { point: centre.point.clone(), reach } };

  // The strip: upright and square to the stream, as the spot that washes it (sprayInputs in dirt/mask.ts).
  const across = new THREE.Vector3().crossVectors(dir, UP);
  if (across.lengthSq() < 1e-6) across.set(1, 0, 0);
  else across.normalize();
  const spread = new THREE.Vector3().crossVectors(across, dir).normalize();
  const reachCentre = centre.kind === 'none' ? Infinity : centre.point.distanceTo(nozzle);
  const n = Math.max(1, Math.ceil(reach / STRIP_STEP));
  const step = reach / n;
  const caught: { at: number; far: number; hit: Hit }[] = [];
  for (let i = -n; i <= n; i++) {
    if (i === 0) continue;
    const from = nozzle.clone().addScaledVector(spread, i * step);
    const hit = cast(new THREE.Ray(from, dir));
    if (hit.kind !== 'wash') continue;
    const far = hit.point.distanceTo(from);
    if (far < reachCentre) caught.push({ at: i * step, far, hit });
  }
  if (caught.length === 0) {
    const point = centre.kind === 'none' ? nozzle.clone().addScaledVector(dir, aimed.distanceTo(nozzle) + OPEN_PAST) : centre.point;
    return { ...centre, point, dir, contact: point.clone(), splash: { point: point.clone(), reach } };
  }

  // The spot sits where the strip first meets a washable surface; what it meets there, as deep as the spot washes,
  // splashes.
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
  };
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
