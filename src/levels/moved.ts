import * as THREE from 'three';
import type { SparkleSpot } from '../fx/sparkles';
import type { Diorama } from './level';

// Parts that move about (Diorama.moved): their dirt was made where they stood when the level was built, so a hit on
// one is taken back there before it washes, and its sparkles burst where it stands now.

const back = new THREE.Matrix4();

/** A hit on part `frame` where its dirt was made: the landing, the contact, the surface's normal and the water's way. */
export function dirtHit<T extends { point: THREE.Vector3; contact: THREE.Vector3; normal: THREE.Vector3; dir: THREE.Vector3 }>(
  diorama: Pick<Diorama, 'moved'>,
  frame: number | null,
  hit: T,
): T {
  const m = frame === null ? null : (diorama.moved?.(frame) ?? null);
  if (!m) return hit;
  back.copy(m).invert();
  return {
    ...hit,
    point: hit.point.clone().applyMatrix4(back),
    contact: hit.contact.clone().applyMatrix4(back),
    normal: hit.normal.clone().transformDirection(back),
    dir: hit.dir.clone().transformDirection(back),
  };
}

/** A part's sparkle spots where it stands now. */
export function movedSpots(diorama: Pick<Diorama, 'moved'>, part: number, spots: SparkleSpot[]): SparkleSpot[] {
  const m = diorama.moved?.(part) ?? null;
  if (!m) return spots;
  return spots.map(({ point, normal }) => ({ point: point.clone().applyMatrix4(m), normal: normal.clone().transformDirection(m) }));
}
