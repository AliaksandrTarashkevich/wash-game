import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  COMING,
  COMING_SOON,
  POP,
  SHELF,
  SHELF_ORDER,
  figurineScale,
  plankTops,
  plaqueFor,
  plaqueStars,
  shelfBounds,
  shelfLayout,
  shelfSpots,
  spotAt,
  starsShown,
  startsOnShelf,
} from './spots';

const wall = { id: 'wall', title: 'Garden wall' };
const pig = { id: 'pig', title: 'Muddy pig' };
const cottage = { id: 'cottage', title: 'Cottage' };
const built = [wall, pig, cottage];

describe('the places on the shelf', () => {
  it('holds the levels in the order of the game, then the ones still to come: ten places', () => {
    expect(shelfSpots(built).map((s) => s.id)).toEqual(['wall', 'pig', 'cottage', 'dog', 'dishes', 'car', 'gnome', 'fountain', 'chest', 'robot']);
  });

  it('stands every built level there as itself; one not built yet is coming soon', () => {
    const [w, p, c, ...rest] = shelfSpots(built);
    expect(w).toMatchObject({ kind: 'level', title: 'Garden wall' });
    expect(p).toMatchObject({ kind: 'level', title: 'Muddy pig' });
    expect(c).toMatchObject({ kind: 'level', title: 'Cottage' });
    expect(rest).toHaveLength(7);
    for (const s of rest) expect(s).toMatchObject({ kind: 'soon', title: null });
  });

  it('puts a new level in its own place once it is one of the levels', () => {
    const dog = { id: 'dog', title: 'Muddy dog' };
    expect(shelfSpots([...built, dog])[3]).toMatchObject({ id: 'dog', kind: 'level', title: 'Muddy dog' });
  });

  it('finds a place at the end for a level the shelf does not know', () => {
    const spots = shelfSpots([...built, { id: 'boat', title: 'Old boat' }]);
    expect(spots.map((s) => s.id)).toEqual([...SHELF_ORDER, 'boat']);
    expect(spots[SHELF_ORDER.length]).toMatchObject({ kind: 'level', title: 'Old boat' });
  });

  it('knows the shape and the hint of every level still to come', () => {
    for (const id of SHELF_ORDER) if (!built.some((l) => l.id === id)) expect(COMING[id]).toBeDefined();
  });
});

describe('the rows of the shelf', () => {
  it('takes up to five places on a plank, shared out evenly between the planks', () => {
    expect(shelfLayout(3)).toMatchObject({ rows: 1, perRow: 3 });
    expect(shelfLayout(5)).toMatchObject({ rows: 1, perRow: 5 });
    expect(shelfLayout(6)).toMatchObject({ rows: 2, perRow: 3 });
    expect(shelfLayout(7)).toMatchObject({ rows: 2, perRow: 4 });
    expect(shelfLayout(10)).toMatchObject({ rows: 2, perRow: 5 });
    expect(shelfLayout(11)).toMatchObject({ rows: 3, perRow: 4 });
  });

  it('makes a plank just long enough for its row', () => {
    expect(shelfLayout(10).length).toBeCloseTo(5 * SHELF.spacing + 2 * SHELF.end, 9);
    expect(shelfLayout(6).length).toBeCloseTo(3 * SHELF.spacing + 2 * SHELF.end, 9);
  });

  it('stands a lone plank on legs, and more planks one over another, the top one first', () => {
    expect(plankTops(1)).toEqual([SHELF.top]);
    const [top, bottom] = plankTops(2);
    expect(bottom).toBeCloseTo(SHELF.bottom, 9);
    expect(top - bottom).toBeCloseTo(SHELF.rise, 9);
  });

  it('leaves a figurine room under the plank above it', () => {
    const [top, bottom] = plankTops(2);
    expect(bottom + SHELF.tall).toBeLessThan(top - SHELF.thick);
  });

  it('fills the rows in reading order: the top row left to right, then the next', () => {
    const spots = shelfSpots(built);
    expect(spots.map((s) => s.row)).toEqual([0, 0, 0, 0, 0, 1, 1, 1, 1, 1]);
    expect(spots[0].y).toBeGreaterThan(spots[5].y);
    expect(spots[0].x).toBeLessThan(spots[1].x);
  });

  it('spaces the places evenly, and keeps a row that is not full in the middle', () => {
    const spots = shelfSpots(built);
    expect(spots[2].x).toBeCloseTo(SHELF.x, 9);
    expect(spots[1].x - spots[0].x).toBeCloseTo(SHELF.spacing, 9);
    expect(spots[7].x).toBeCloseTo(SHELF.x, 9);
    const seven = shelfSpots(built, SHELF_ORDER.slice(0, 7));
    expect((seven[1].x + seven[2].x) / 2).toBeCloseTo(SHELF.x, 9);
    expect(seven[5].x).toBeCloseTo(SHELF.x, 9);
    expect(seven[6].x - seven[5].x).toBeCloseTo(SHELF.spacing, 9);
  });

  it('keeps every figurine on its plank, inside the side boards', () => {
    for (const levels of [built, [...built, { id: 'boat', title: 'Old boat' }]]) {
      const spots = shelfSpots(levels);
      const { length } = shelfLayout(spots.length);
      for (const s of spots) expect(Math.abs(s.x - SHELF.x) + SHELF.fit / 2).toBeLessThanOrEqual(length / 2);
    }
  });

  it('frames the whole shelf, with room over the top row for its figurines', () => {
    const layout = shelfLayout(10);
    const box = shelfBounds(layout);
    expect(box.min.y).toBe(0);
    expect(box.max.y).toBeCloseTo(plankTops(2)[0] + SHELF.tall, 9);
    expect(box.max.x - box.min.x).toBeGreaterThan(layout.length);
  });
});

describe('a figurine on the shelf', () => {
  it('shrinks a diorama to fit its place', () => {
    const s = figurineScale({ x: 2.1, y: 1.6, z: 2.0 });
    expect(2.1 * s).toBeCloseTo(SHELF.fit, 9);
    expect(1.6 * s).toBeLessThanOrEqual(SHELF.tall);
  });

  it('keeps a tall one under the plank above', () => {
    const s = figurineScale({ x: 1, y: 3, z: 1 });
    expect(3 * s).toBeCloseTo(SHELF.tall, 9);
  });
});

describe('the plaque under a place', () => {
  it('names the level and shows the stars earned, out of three', () => {
    const [w] = shelfSpots(built);
    expect(plaqueFor(w, 2)).toEqual({ title: 'Garden wall', stars: 2, note: null });
    expect(plaqueFor(w, 0)).toEqual({ title: 'Garden wall', stars: 0, note: null });
  });

  it('says "Coming soon" under a level not built yet, with no stars', () => {
    expect(plaqueFor(shelfSpots(built)[3], 0)).toEqual({ title: null, stars: null, note: COMING_SOON });
  });
});

describe('where the game opens', () => {
  it('opens on the shelf', () => {
    expect(startsOnShelf('')).toBe(true);
    expect(startsOnShelf('?mute')).toBe(true);
  });

  it('opens straight on a level the address names, and in fixed-size shots and benchmarks', () => {
    expect(startsOnShelf('?level=wall')).toBe(false);
    expect(startsOnShelf('?shot&mute')).toBe(false);
    expect(startsOnShelf('?size=800x600')).toBe(false);
  });

  it('opens on the shelf whenever ?shelf asks', () => {
    expect(startsOnShelf('?shot&shelf&mute')).toBe(true);
    expect(startsOnShelf('?level=wall&shelf')).toBe(true);
  });
});

describe('clicking the shelf', () => {
  const spots = shelfSpots(built);
  const eye = new THREE.Vector3(0.3, 1.6, 4.4);
  const rayTo = (x: number, y: number, z: number) => new THREE.Ray(eye, new THREE.Vector3(x, y, z).sub(eye).normalize());

  it('finds the place under the pointer: a figurine or its plaque, on either plank', () => {
    expect(spotAt(rayTo(spots[0].x, spots[0].y + 0.2, SHELF.z), spots)).toBe(0);
    expect(spotAt(rayTo(spots[1].x, spots[1].y + 0.2, SHELF.z), spots)).toBe(1);
    expect(spotAt(rayTo(spots[3].x, spots[3].y + 0.2, SHELF.z), spots)).toBe(3);
    expect(spotAt(rayTo(spots[4].x, spots[4].y - 0.03, SHELF.z + SHELF.depth / 2), spots)).toBe(4);
    expect(spotAt(rayTo(spots[8].x, spots[8].y + 0.2, SHELF.z), spots)).toBe(8);
  });

  it('finds nothing above the shelf or beside it', () => {
    expect(spotAt(rayTo(0, plankTops(2)[0] + SHELF.tall + 0.5, SHELF.z), spots)).toBe(null);
    expect(spotAt(rayTo(SHELF.x + shelfLayout(spots.length).length, 0.5, SHELF.z), spots)).toBe(null);
  });
});

describe('the stars on a plaque', () => {
  const outline = { gold: false, scale: 1 };
  const gold = { gold: true, scale: 1 };

  it('shows three outlines before a level is won', () => {
    expect(plaqueStars(0, 0, Infinity)).toEqual([[outline], [outline], [outline]]);
  });

  it('shows the stars already won in gold, the rest as outlines', () => {
    expect(plaqueStars(2, 2, Infinity)).toEqual([[gold], [gold], [outline]]);
  });

  it('keeps a new star an outline until its turn comes', () => {
    // The second new star starts POP.gap after the first.
    expect(plaqueStars(2, 0, POP.gap / 2)[1]).toEqual([outline]);
  });

  it('grows a new star over its outline, so the place is never empty', () => {
    const [first] = plaqueStars(1, 0, POP.time * 0.2);
    expect(first).toHaveLength(2);
    expect(first[0]).toEqual(outline);
    expect(first[1].gold).toBe(true);
    expect(first[1].scale).toBeGreaterThan(0);
    expect(first[1].scale).toBeLessThan(1);
  });

  it('overshoots a little, then settles at full size', () => {
    expect(plaqueStars(1, 0, POP.time * 0.7)[0]).toEqual([{ gold: true, scale: expect.closeTo(1.15, 6) }]);
    expect(plaqueStars(3, 0, 10)).toEqual([[gold], [gold], [gold]]);
  });

  it('pops only the stars new on this visit', () => {
    const [kept, fresh] = plaqueStars(2, 1, 0);
    expect(kept).toEqual([gold]);
    expect(fresh).toEqual([outline]);
  });
});

describe('the stars a plaque shows so far (for the counter in the corner)', () => {
  it('shows all its stars when none is popping', () => {
    expect(starsShown(2, 2, Infinity)).toBe(2);
    expect(starsShown(0, 0, Infinity)).toBe(0);
  });

  it('counts a new star once it has grown halfway, one after another', () => {
    expect(starsShown(3, 1, 0)).toBe(1);
    expect(starsShown(3, 1, POP.time / 2)).toBe(2);
    expect(starsShown(3, 1, POP.gap + POP.time / 2)).toBe(3);
  });

  it('ends at every star once the pop is over', () => {
    expect(starsShown(3, 0, 10)).toBe(3);
  });
});
