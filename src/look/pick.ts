import type * as THREE from 'three';
import type { Level } from '../levels/level';
import type { Footing } from '../spray/aim';
import { BACKDROPS, floorFor, HOME, isBackdrop, type BackdropId, type LevelLook } from './looks';
import type { World } from './world';

// The player picks the world round the table: B goes to the next one (Shift+B: the one before), for the level at the
// table, and the pick is kept per level for the next visit, as V keeps the water. A level opens in its own world (its
// row in the look table) until the player picks another. The base stays the level's own: it is built with the level.

/** The worlds B goes through, after the level's own. A new world joins the round by a row here. */
export const WORLD_ORDER: BackdropId[] = ['window', 'garden', 'sky'];

/** Where the browser keeps the worlds the player picked: { [level id]: world id }. */
export const WORLD_KEY = 'wash-game.world';

/** The world the player picked for each level, kept for the next visit where the browser allows it. */
export class WorldPicks {
  private readonly picks = new Map<string, BackdropId>();

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null) {
    try {
      const kept: unknown = JSON.parse(storage?.getItem(WORLD_KEY) ?? '{}');
      if (kept && typeof kept === 'object' && !Array.isArray(kept)) {
        for (const [level, id] of Object.entries(kept)) if (isBackdrop(id)) this.picks.set(level, id);
      }
    } catch {
      // Nothing readable kept, or storage turned off: every level opens in its own world.
    }
  }

  get(levelId: string): BackdropId | null {
    return this.picks.get(levelId) ?? null;
  }

  set(levelId: string, id: BackdropId): void {
    this.picks.set(levelId, id);
    try {
      this.storage?.setItem(WORLD_KEY, JSON.stringify(Object.fromEntries(this.picks)));
    } catch {
      // Private browsing or storage turned off: the pick lasts this visit only.
    }
  }
}

/** The worlds B goes through for a level: its own first, then the others its look names, else those in WORLD_ORDER. */
export function worldsFor(level: Pick<Level, 'look'>): BackdropId[] {
  const look: LevelLook = level.look ?? HOME;
  return [look.backdrop, ...(look.worlds ?? WORLD_ORDER).filter((id) => id !== look.backdrop)];
}

/** The next world round a level (step -1: the one before), wrapping round; from a world not in the round, its first. */
export function nextWorld(level: Pick<Level, 'look'>, current: BackdropId | null, step = 1): BackdropId {
  const round = worldsFor(level);
  const i = current === null ? -1 : round.indexOf(current);
  if (i < 0) return round[0];
  const n = round.length;
  return round[(((i + step) % n) + n) % n];
}

/** The address with ?bg=<id> for the world, everything else kept as it was (bare flags such as &shelf too). */
export function withWorld(search: string, id: BackdropId): string {
  const p = new URLSearchParams(search);
  p.set('bg', id);
  return '?' + p.toString().replace(/=(?=&|$)/g, '');
}

export interface WorldKey {
  world: World;
  picks: WorldPicks;
  /** The level at the table now. */
  level: () => Pick<Level, 'id' | 'look'>;
  /** Where the stream lands: the desk's reach follows the world that stands (none over the clouds). */
  footing: Footing;
  /** Whether B may switch now: at the table, not over the end card. */
  allowed: () => boolean;
  /** Shows a one-line hint: which world stands now. */
  hint: (text: string) => void;
  /** Compiles a world before it is first put up, so the next press doesn't stutter. */
  warm?: (group: THREE.Object3D) => void;
}

/** How long after a switch the next world round is built and compiled: after the swap has been drawn. */
const WARM_NEXT_MS = 400;

/** Listens for B at the table, and keeps the footing's desk with the world that stands. */
export function bindWorldKey(k: WorldKey): void {
  const follow = (): void => {
    if (k.world.current) k.footing.floorR = floorFor(k.world.current);
  };
  k.world.listen(follow);
  follow();
  window.addEventListener('keydown', (e) => {
    // By the key's place, so it works on any keyboard layout; Cmd+B stays the browser's.
    if (e.code !== 'KeyB' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!k.allowed()) return;
    const level = k.level();
    const round = worldsFor(level);
    if (round.length < 2) {
      k.hint(`One world here: ${BACKDROPS[round[0]].label}`);
      return;
    }
    const id = nextWorld(level, k.world.current, e.shiftKey ? -1 : 1);
    k.picks.set(level.id, id);
    // An address that names a world follows the pick, or a reload would bring the old one back.
    const at = window.location;
    if (new URLSearchParams(at.search).has('bg')) {
      const search = withWorld(at.search, id);
      window.history.replaceState(window.history.state, '', search + at.hash);
      k.world.search = search;
    }
    k.world.apply(level);
    k.hint(`World ${round.indexOf(id) + 1}/${round.length}: ${BACKDROPS[id].label} · B: next`);
    const ahead = nextWorld(level, id, e.shiftKey ? -1 : 1);
    if (k.warm) setTimeout(() => k.warm?.(k.world.build(ahead).group), WARM_NEXT_MS);
  });
}
