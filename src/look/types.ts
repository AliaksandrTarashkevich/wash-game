import type * as THREE from 'three';

/** The thing the diorama stands on. Built in turntable space: its top is at TABLE.H, its lowest point at `bottom`. */
export interface Base {
  group: THREE.Group;
  /** y of the lowest point, at most 0; the turntable is lifted by -bottom so the base rests on the desk. */
  bottom: number;
}

/** Everything around the diorama: the desk, the background and the fill light that goes with them. World space. */
export interface Backdrop {
  group: THREE.Group;
  background: THREE.Color | THREE.Texture | null;
  hemi: { sky: string; ground: string; intensity: number };
  /** The environment map's strength. */
  env: number;
}
