import * as THREE from 'three';

/**
 * The shelf's layout, in world units on the desk (the play table's axis is the origin): an oak plank on two legs,
 * one spot per level, a plaque in front of each.
 */
export const SHELF = {
  /** The plank: its length (x), depth (z) and thickness, and the height of its top above the desk. */
  length: 2.7,
  depth: 0.78,
  thick: 0.07,
  top: 0.36,
  /** Where the middle of the plank stands. */
  x: 0,
  z: -0.3,
  /** From one spot to the next. */
  spacing: 0.86,
  /** The widest (x or z) and the tallest a figurine may be. */
  fit: 0.74,
  tall: 0.62,
};

/** The plaque on the plank's front edge under each spot: its top flush with the plank's. */
export const PLAQUE = { w: 0.46, h: 0.13, thick: 0.018 };

/** The places on the shelf, left to right: the levels as they come in the game. */
export const SHELF_ORDER = ['wall', 'pig', 'cottage', 'dog'];

/** What waits under the cloth of a level not built yet: its name, as the level itself will call it. */
export const UPCOMING: Record<string, string> = { pig: 'Muddy pig', cottage: 'Cottage' };

/**
 * live: the level loaded on this page, its own diorama standing there. elsewhere: a level of the game not loaded on
 * this page; a click opens it. soon: a place for a level not built yet, under a cloth.
 */
export type SpotKind = 'live' | 'elsewhere' | 'soon';

export interface Spot {
  id: string;
  kind: SpotKind;
  /** The level's name; null for a level not built yet. */
  title: string | null;
  /** Where the spot's middle is along the shelf (world x). */
  x: number;
}

/** The spots: the shelf's own places in order, then any level it has no place for. `current` is the level on this page. */
export function shelfSpots(levels: readonly { id: string; title: string }[], current: string, order: readonly string[] = SHELF_ORDER): Spot[] {
  const ids = [...order, ...levels.map((l) => l.id).filter((id) => !order.includes(id))];
  return ids.map((id, i) => {
    const level = levels.find((l) => l.id === id);
    const kind: SpotKind = !level ? 'soon' : id === current ? 'live' : 'elsewhere';
    return { id, kind, title: level?.title ?? null, x: SHELF.x + (i - (ids.length - 1) / 2) * SHELF.spacing };
  });
}

/** How much a diorama of this size (its bounding box, in meters) shrinks to stand in a spot. */
export function figurineScale(size: { x: number; y: number; z: number }): number {
  return Math.min(SHELF.fit / Math.max(size.x, size.z), SHELF.tall / size.y);
}

/**
 * What the plaque in front of a spot says: the level's name and its best stars; under a cloth, the name of what is
 * coming, with no stars, or only "Soon" when the shelf doesn't know.
 */
export function plaqueFor(spot: Spot, best: number): { title: string | null; stars: number | null; note: string | null } {
  if (spot.kind === 'soon') {
    const coming = UPCOMING[spot.id] ?? null;
    return { title: coming, stars: null, note: coming ? null : 'Soon' };
  }
  return { title: spot.title, stars: best, note: null };
}

/** A star new on a plaque pops in over this long, in seconds, one after another. */
export const POP = { time: 0.4, gap: 0.18 };

/** One icon in a star's place on a plaque: gold or an outline, and its size against the place. */
export interface StarLayer {
  gold: boolean;
  scale: number;
}

/**
 * What to draw in each of a plaque's three star places, bottom first. A place not won shows an outline. A star new
 * on the plaque (from `popFrom` on, `pop` seconds into the pop) waits its turn as an outline, then grows in over it,
 * overshooting a little before it settles; the outline stays under it until the star covers it.
 */
export function plaqueStars(stars: number, popFrom: number, pop: number): StarLayer[][] {
  const outline = { gold: false, scale: 1 };
  return [0, 1, 2].map((s) => {
    if (s >= stars) return [outline];
    const t = s < popFrom ? 1 : THREE.MathUtils.clamp((pop - (s - popFrom) * POP.gap) / POP.time, 0, 1);
    if (t <= 0) return [outline];
    const scale = t < 0.7 ? (t / 0.7) * 1.15 : 1 + (0.15 * (1 - t)) / 0.3;
    return scale < 1 ? [outline, { gold: true, scale }] : [{ gold: true, scale }];
  });
}

/** How many stars a plaque shows so far: those it had, then each new one once it has grown halfway in. */
export function starsShown(stars: number, popFrom: number, pop: number): number {
  let shown = Math.min(popFrom, stars);
  for (let s = popFrom; s < stars; s++) if (pop >= (s - popFrom) * POP.gap + POP.time / 2) shown++;
  return shown;
}

/**
 * The game opens on the shelf, unless the address names a level (?level=) or asks for a fixed-size frame (?shot,
 * ?size: the scripted checks and benchmarks, which look at a level). ?shelf opens the shelf anyway.
 */
export function startsOnShelf(search: string): boolean {
  const p = new URLSearchParams(search);
  if (p.has('shelf')) return true;
  return !(p.has('level') || p.has('shot') || p.has('size'));
}

/** The space a spot takes, for clicks: its figurine above the plank, and its plaque on the front edge. */
export function spotBox(spot: Spot): THREE.Box3 {
  return new THREE.Box3(
    new THREE.Vector3(spot.x - SHELF.spacing / 2, SHELF.top - PLAQUE.h, SHELF.z - SHELF.depth / 2),
    new THREE.Vector3(spot.x + SHELF.spacing / 2, SHELF.top + SHELF.tall, SHELF.z + SHELF.depth / 2 + PLAQUE.thick),
  );
}

/** The spot a ray (world space) meets first, or null. */
export function spotAt(ray: THREE.Ray, spots: readonly Spot[]): number | null {
  let best: number | null = null;
  let bestDist = Infinity;
  const hit = new THREE.Vector3();
  spots.forEach((spot, i) => {
    if (!ray.intersectBox(spotBox(spot), hit)) return;
    const d = hit.distanceTo(ray.origin);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  });
  return best;
}
