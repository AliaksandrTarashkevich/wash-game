import type * as THREE from 'three';
import type { WetSpot } from './procedural';

/** The thing the diorama stands on. Built in turntable space: its top is at TABLE.H, its lowest point at `bottom`. */
export interface Base {
  group: THREE.Group;
  /** y of the lowest point, at most 0; the turntable is lifted by -bottom so the base rests on the desk. */
  bottom: number;
}

/**
 * What a level tells its base about the ground on it, in turntable space. Each base uses what it can: a lawn wears
 * bare where people stand, wood only darkens where it is wet.
 */
export interface Ground {
  /** Where the spray pools: puddles on a lawn, darker wet patches on wood. */
  wet: WetSpot[];
  /** A wall stands along this z: the lawn's blades and flowers keep clear of it. */
  wallZ?: number;
  /** Where people would stand: the lawn is worn bare there. */
  worn?: THREE.Vector2;
  /** The level lays its own ground over the middle of the top out to this radius (the cottage's lawn): blades and flowers keep outside it. */
  under?: number;
}

/** Everything around the diorama: the desk, the background and the fill light that goes with them. World space. */
export interface Backdrop {
  group: THREE.Group;
  background: THREE.Color | THREE.Texture | null;
  hemi: { sky: string; ground: string; intensity: number };
  /** The environment map's strength. */
  env: number;
  /** Moves what drifts (the clouds) by the seconds since the last drawn frame. It never keeps the game awake. */
  update?(dt: number): void;
}
