import * as THREE from 'three';
import type { Level } from '../levels/level';
import type { Footing } from '../spray/aim';
import { buildGardenBackdrop } from './backdrop-garden';
import { buildKitchenBackdrop } from './backdrop-kitchen';
import { buildSkyBackdrop } from './backdrop-sky';
import { buildWindowBackdrop } from './backdrop-window';
import { buildSoilBase } from './base-soil';
import { buildTrunkBase } from './base-trunk';
import { buildWoodBase } from './base-wood';
import type { Backdrop, Base, Ground } from './types';

// The bases and the worlds around them, as tables: a level's look names one of each (Level.look), and a new one is a
// row here. Labels are for people: frames, and one day the shelf, where stars may unlock them for any level.

/** What the diorama can stand on. */
export const BASES = {
  soil: { label: 'Garden chunk', build: buildSoilBase },
  trunk: { label: 'Tree slice', build: buildTrunkBase },
  wood: { label: 'Walnut & maple', build: buildWoodBase },
} satisfies Record<string, { label: string; build(ground: Ground): Base }>;

/** The worlds around the table. `desk`: something stands under the base, so the stream can land on it; without one the base floats. */
export const BACKDROPS = {
  window: { label: 'Desk by a window', desk: true, build: buildWindowBackdrop },
  garden: { label: 'Garden table', desk: true, build: buildGardenBackdrop },
  sky: { label: 'Over the clouds', desk: false, build: buildSkyBackdrop },
  kitchen: { label: 'Kitchen counter', desk: true, build: buildKitchenBackdrop },
} satisfies Record<string, { label: string; desk: boolean; build(): Backdrop }>;

export type BaseId = keyof typeof BASES;
export type BackdropId = keyof typeof BACKDROPS;

/** A level's base and the world around it. */
export interface LevelLook {
  /** None: the level stands on a base of its own, as the cottage on the turntable in its model. */
  base?: BaseId;
  backdrop: BackdropId;
  /**
   * The worlds B goes through at the table, after the level's own. None: the shared round (WORLD_ORDER, look/pick.ts).
   * Empty: the level keeps its own world, as a kitchen whose props the level needs.
   */
  worlds?: readonly BackdropId[];
}

/** The shelf's own world, and the look of a level that names none: the garden chunk on a desk by the window. */
export const HOME: Required<Omit<LevelLook, 'worlds'>> = { base: 'soil', backdrop: 'window' };

/** How far the desk reaches from the table's axis: past anything the camera sees. */
const DESK_R = 20;

/** How far a world's desk reaches from the table's axis, for the stream to land on: none over the clouds. */
export function floorFor(id: BackdropId): number {
  return BACKDROPS[id].desk ? DESK_R : 0;
}

const isBase = (id: string | null): id is BaseId => id !== null && Object.hasOwn(BASES, id);
/** Whether a name is a row of BACKDROPS (never a key of the object prototype). */
export const isBackdrop = (id: unknown): id is BackdropId => typeof id === 'string' && Object.hasOwn(BACKDROPS, id);

/**
 * The look a level plays in: the level's own, unless the address asks for another base or world to try
 * (?base=trunk&bg=sky). The world the player picked with B (`picked`, pick.ts) comes between the address and the
 * level's own; a base the player picks, or unlocks with stars, would slot in the same way. The shelf (no level) always
 * stands in its own world.
 */
export function lookFor(level: Pick<Level, 'look'> | null, search = '', picked: BackdropId | null = null): LevelLook {
  if (!level) return HOME;
  const own = level.look ?? HOME;
  const p = new URLSearchParams(search);
  const base = p.get('base');
  const bg = p.get('bg');
  return { base: isBase(base) ? base : own.base, backdrop: isBackdrop(bg) ? bg : (picked ?? own.backdrop) };
}

/** A base built for a level, and the footing it gives the stream: down its side, and onto the desk if there is one. */
export interface LevelBase extends Base {
  /** Its row in BASES; none when the look names no base and the level stands on its own (the group is empty). */
  id?: BaseId;
  footing: Footing;
}

/**
 * Builds the base of a level's look, with what the level says about the ground on it. A look that names no base gets
 * an empty one at the table top, with the footing the world gives a base of the level's own.
 */
export function buildBase(look: LevelLook, ground: Ground): LevelBase {
  const base = look.base ? BASES[look.base].build(ground) : { group: new THREE.Group(), bottom: 0 };
  return { ...base, id: look.base, footing: { bottom: base.bottom, floorR: floorFor(look.backdrop) } };
}
