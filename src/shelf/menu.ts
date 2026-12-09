import * as THREE from 'three';
import { UPCOMING, type Spot } from './spots';

/** The game's name, big on the title screen: the working title for now (Alex, 2026-12-09: «Пока «wash-game»»). */
export const GAME_TITLE = 'wash-game';
/** What the shelf asks the player to do, at the bottom of the screen. */
export const CALL_TO_ACTION = 'Pick a diorama to wash';
/** The ribbon across the cloth over a level not built yet. */
export const RIBBON = 'Coming soon';

/** A level's best stars as the shelf counts them: whole, from none to three. */
const counted = (stars: number) => Math.min(3, Math.max(0, Math.floor(stars)));

/** The counter in the shelf's corner: every star earned, out of three for each spot on the shelf. */
export function starCounter(spots: readonly Spot[], best: (id: string) => number): { got: number; max: number; text: string; label: string } {
  const got = spots.reduce((sum, s) => sum + counted(best(s.id)), 0);
  const max = 3 * spots.length;
  return { got, max, text: `${got} / ${max}`, label: `${got} of ${max} stars` };
}

/**
 * The card over a diorama under the pointer: its name, its best stars, and what a click does ("Wash again" once it
 * stands clean). Null over a cloth whose level is not built yet: its ribbon and plaque say it all.
 */
export function hoverCard(spot: Spot, stars: number, clean: boolean): { title: string; stars: number; action: string } | null {
  if (spot.kind === 'soon' || spot.title === null) return null;
  return { title: spot.title, stars: counted(stars), action: clean ? 'Wash again' : 'Click to wash' };
}

/** The hint when a covered spot is clicked: what waits under the cloth. */
export function soonHint(spot: Spot): string {
  const coming = UPCOMING[spot.id];
  return coming ? `${coming} is coming soon` : RIBBON;
}

/** Where the first pick is remembered in the browser. */
const PICKED = 'wash-game.picked';

/**
 * The arrow over the playable diorama on the first visit: it shows until the player first picks a diorama, then never
 * again (kept in localStorage). Without storage it still goes for the visit.
 */
export class FirstPick {
  private picked: boolean;

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null) {
    try {
      this.picked = storage?.getItem(PICKED) === '1';
    } catch {
      this.picked = false;
    }
  }

  /** No diorama picked yet: the arrow shows. */
  get pending(): boolean {
    return !this.picked;
  }

  /** A diorama was picked: the arrow goes, for good. */
  done(): void {
    if (this.picked) return;
    this.picked = true;
    try {
      this.storage?.setItem(PICKED, '1');
    } catch {
      // Full or blocked: it is gone for this visit at least.
    }
  }
}

const ndc = new THREE.Vector3();
const eye = new THREE.Vector3();
const forward = new THREE.Vector3();

/**
 * Where a point of the world shows on the game view: 0–1 across from the left, 0–1 down from the top; and whether it
 * is in front of the camera at all.
 */
export function onScreen(p: THREE.Vector3, camera: THREE.Camera): { x: number; y: number; ahead: boolean } {
  ndc.copy(p).project(camera);
  camera.getWorldPosition(eye);
  camera.getWorldDirection(forward);
  const ahead = eye.sub(p).negate().dot(forward) > 0;
  return { x: (ndc.x + 1) / 2, y: (1 - ndc.y) / 2, ahead };
}
