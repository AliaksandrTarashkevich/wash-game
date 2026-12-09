import * as THREE from 'three';

/**
 * The shelf's layout, in world units on the desk (the play table's axis is the origin): oak planks between two side
 * boards (or one plank on two legs), up to `perRow` places on each, a plaque in front of each place.
 */
export const SHELF = {
  /** A plank: its length (x), depth (z) and thickness. */
  length: 2.7,
  depth: 0.78,
  thick: 0.07,
  /** The top of a lone plank above the desk (one row); the bottom plank's when there are more rows. */
  top: 0.36,
  bottom: 0.2,
  /** From one plank's top to the next one's above it: room for a figurine and a hand over it. */
  rise: 0.8,
  /** The side boards' thickness, and how far they stand above the top plank. */
  side: 0.06,
  sideOver: 0.05,
  /** Where the middle of the shelf stands. */
  x: 0,
  z: -0.3,
  /** From one place to the next along a plank, and how many places a plank holds. */
  spacing: 0.86,
  perRow: 3,
  /** The widest (x or z) and the tallest a figurine may be. */
  fit: 0.74,
  tall: 0.62,
};

/** The plaque on the plank's front edge under each place: its top flush with the plank's. */
export const PLAQUE = { w: 0.46, h: 0.13, thick: 0.018 };

/**
 * The places on the shelf, in reading order (top row left to right, then the next row): the levels as they come in
 * the game, then the ones still to come. A level not built yet stands there as a dark silhouette, coming soon; adding
 * it to LEVELS (levels/index.ts) puts its figurine in its place.
 */
export const SHELF_ORDER = ['wall', 'pig', 'cottage', 'dog', 'dishes'];

/** What a place for a level not built yet shows: the shape of its silhouette, and what a click on it says. */
export type SilhouetteShape = 'dog' | 'dishes' | 'lump';
export const COMING: Record<string, { shape: SilhouetteShape; hint: string }> = {
  dog: { shape: 'dog', hint: 'A muddy dog is coming soon' },
  dishes: { shape: 'dishes', hint: 'A pile of dirty dishes is coming soon' },
};
/** The plaque under a level not built yet. */
export const COMING_SOON = 'Coming soon';

/** level: a level of the game, its figurine standing there; a click flies it to the table. soon: not built yet. */
export type SpotKind = 'level' | 'soon';

export interface Spot {
  id: string;
  kind: SpotKind;
  /** The level's name; null for a level not built yet. */
  title: string | null;
  /** Where the place's middle is: along the shelf (x), the top of its plank (y), and its depth (z). */
  x: number;
  y: number;
  z: number;
  /** Its row, 0 at the top. */
  row: number;
}

/** How many rows the shelf needs for n places. */
export function shelfRows(n: number): number {
  return Math.max(1, Math.ceil(n / SHELF.perRow));
}

/** The tops of the planks, top row first. */
export function plankTops(rows: number): number[] {
  if (rows <= 1) return [SHELF.top];
  return Array.from({ length: rows }, (_, r) => SHELF.bottom + (rows - 1 - r) * SHELF.rise);
}

/**
 * The places: the shelf's own in order, then any level it has no place for, in rows of `perRow` from the top; a row
 * not full keeps its places in the middle.
 */
export function shelfSpots(levels: readonly { id: string; title: string }[], order: readonly string[] = SHELF_ORDER): Spot[] {
  const ids = [...order, ...levels.map((l) => l.id).filter((id) => !order.includes(id))];
  const rows = shelfRows(ids.length);
  const tops = plankTops(rows);
  return ids.map((id, i) => {
    const level = levels.find((l) => l.id === id);
    const row = Math.floor(i / SHELF.perRow);
    const inRow = Math.min(SHELF.perRow, ids.length - row * SHELF.perRow);
    const j = i - row * SHELF.perRow;
    return {
      id,
      kind: level ? 'level' : 'soon',
      title: level?.title ?? null,
      x: SHELF.x + (j - (inRow - 1) / 2) * SHELF.spacing,
      y: tops[row],
      z: SHELF.z,
      row,
    };
  });
}

/** The space the shelf takes with its figurines, for framing it: from the desk to over the top row, end to end. */
export function shelfBounds(rows: number): THREE.Box3 {
  const top = plankTops(rows)[0];
  const half = SHELF.length / 2 + (rows > 1 ? SHELF.side : 0);
  return new THREE.Box3(
    new THREE.Vector3(SHELF.x - half, 0, SHELF.z - SHELF.depth / 2),
    new THREE.Vector3(SHELF.x + half, top + SHELF.tall, SHELF.z + SHELF.depth / 2 + PLAQUE.thick),
  );
}

/** How much a diorama of this size (its bounding box, in meters) shrinks to stand in a place. */
export function figurineScale(size: { x: number; y: number; z: number }): number {
  return Math.min(SHELF.fit / Math.max(size.x, size.z), SHELF.tall / size.y);
}

/** What the plaque in front of a place says: the level's name and its best stars; for a level not built yet, "Coming soon". */
export function plaqueFor(spot: Spot, best: number): { title: string | null; stars: number | null; note: string | null } {
  if (spot.kind === 'soon') return { title: null, stars: null, note: COMING_SOON };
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

/** The space a place takes, for clicks: its figurine above the plank, and its plaque on the front edge. */
export function spotBox(spot: Spot): THREE.Box3 {
  return new THREE.Box3(
    new THREE.Vector3(spot.x - SHELF.spacing / 2, spot.y - PLAQUE.h, spot.z - SHELF.depth / 2),
    new THREE.Vector3(spot.x + SHELF.spacing / 2, spot.y + SHELF.tall, spot.z + SHELF.depth / 2 + PLAQUE.thick),
  );
}

/** The place a ray (world space) meets first, or null. */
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
