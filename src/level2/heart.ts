import * as THREE from 'three';
import type { Under } from '../dirt/meshMaterial';
import type { MeshHit } from '../spray/meshHit';
import { decalsUnder, type Decal } from '../surprise/decal';
import { heartPicture } from '../surprise/pictures';
import type { PigPlace } from './look';

/**
 * The pig's surprise under its mud: a heart painted on its left flank, the side the camera sees first. Its middle is
 * given in the pig's own frame (x to its left, y up from its hooves, z ahead), just under the thick mud of its back
 * and behind its shoulder, where the flank is broad and flat; the paint reaches `depth` either way of the skin there,
 * so it follows the flank's curve and never comes through to the other side.
 */
export const PIG_HEART = { at: [0, 0.41, -0.14] as const, size: [0.2, 0.1875] as const, depth: 0.08 };

/** A point of the pig's own frame in the diorama's space, for a pig standing at `place`. */
export function fromPigFrame(place: PigPlace, x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), place.turn).add(new THREE.Vector3(...place.origin));
}

/**
 * Where the heart lies on the skin: straight in from the pig's left at its height, onto the first washable surface
 * there, facing the way the skin does. Null if the ray misses the pig.
 */
export function pigHeart(hits: MeshHit, place: PigPlace, map: THREE.Texture): Decal | null {
  const [, y, z] = PIG_HEART.at;
  const from = fromPigFrame(place, 2, y, z);
  const dir = fromPigFrame(place, 0, y, z).sub(from).normalize();
  const hit = hits.raycast(new THREE.Ray(from, dir), Infinity, (s) => hits.sources[s].key !== null);
  if (!hit) return null;
  const normal = hit.normal.clone().normalize();
  if (normal.dot(dir) > 0) normal.negate();
  // The picture's up: as near straight up as the skin allows.
  const up = new THREE.Vector3(0, 1, 0).addScaledVector(normal, -normal.y).normalize();
  return { map, center: hit.point.clone(), normal, up, size: PIG_HEART.size, depth: PIG_HEART.depth };
}

/** What the pig's skin shows under its dirt: the heart, if it found the flank. */
export function pigSurprises(hits: MeshHit, place: PigPlace, picture: () => THREE.Texture = heartPicture): Under | undefined {
  const heart = pigHeart(hits, place, picture());
  return heart ? decalsUnder([heart]) : undefined;
}
