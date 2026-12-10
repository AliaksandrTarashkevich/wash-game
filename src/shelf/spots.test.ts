import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { POP, SHELF, figurineScale, plaqueFor, plaqueStars, shelfSpots, spotAt, starsShown, startsOnShelf } from './spots';

const wall = { id: 'wall', title: 'Garden wall' };
const pig = { id: 'pig', title: 'Muddy pig' };

describe('the spots on the shelf', () => {
  it('holds the wall, the pig, the cottage and the puppy, left to right', () => {
    expect(shelfSpots([wall], 'wall').map((s) => s.id)).toEqual(['wall', 'pig', 'cottage', 'dog']);
  });

  it('shows the level on the table live; levels not built yet are covered, coming soon', () => {
    const [w, p, c] = shelfSpots([wall], 'wall');
    expect(w).toMatchObject({ kind: 'live', title: 'Garden wall' });
    expect(p).toMatchObject({ kind: 'soon', title: null });
    expect(c).toMatchObject({ kind: 'soon', title: null });
  });

  it('keeps a level that exists but is not loaded a click away', () => {
    const [w, p] = shelfSpots([wall, pig], 'pig');
    expect(w).toMatchObject({ kind: 'elsewhere', title: 'Garden wall' });
    expect(p).toMatchObject({ kind: 'live', title: 'Muddy pig' });
  });

  it('finds a place at the end for a level the shelf does not know', () => {
    const spots = shelfSpots([wall, { id: 'boat', title: 'Old boat' }], 'wall');
    expect(spots.map((s) => s.id)).toEqual(['wall', 'pig', 'cottage', 'dog', 'boat']);
    expect(spots[4]).toMatchObject({ kind: 'elsewhere', title: 'Old boat' });
  });

  it('spaces the spots evenly around the middle of the shelf', () => {
    const xs = shelfSpots([wall], 'wall').map((s) => s.x);
    expect((xs[0] + xs[xs.length - 1]) / 2).toBeCloseTo(SHELF.x, 9);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeCloseTo(SHELF.spacing, 9);
  });
});

describe('a figurine on the shelf', () => {
  it('shrinks a diorama to fit its spot', () => {
    const s = figurineScale({ x: 2.1, y: 1.6, z: 2.0 });
    expect(2.1 * s).toBeCloseTo(SHELF.fit, 9);
    expect(1.6 * s).toBeLessThanOrEqual(SHELF.tall);
  });

  it('keeps a tall one under the top', () => {
    const s = figurineScale({ x: 1, y: 3, z: 1 });
    expect(3 * s).toBeCloseTo(SHELF.tall, 9);
  });
});

describe('the plaque under a spot', () => {
  it('names the level and shows the stars earned, out of three', () => {
    const [w] = shelfSpots([wall], 'wall');
    expect(plaqueFor(w, 2)).toEqual({ title: 'Garden wall', stars: 2, note: null });
    expect(plaqueFor(w, 0)).toEqual({ title: 'Garden wall', stars: 0, note: null });
  });

  it('names what waits under the cloth of a level not built yet, with no stars', () => {
    const [, p, c] = shelfSpots([wall], 'wall');
    expect(plaqueFor(p, 0)).toEqual({ title: 'Muddy pig', stars: null, note: null });
    expect(plaqueFor(c, 0)).toEqual({ title: 'Cottage', stars: null, note: null });
  });

  it('says only "Soon" for a level it knows nothing of', () => {
    const [, boat] = shelfSpots([wall], 'wall', ['wall', 'boat']);
    expect(plaqueFor(boat, 0)).toEqual({ title: null, stars: null, note: 'Soon' });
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
  const spots = shelfSpots([wall], 'wall');
  const eye = new THREE.Vector3(0.3, 1.6, 4.4);
  const rayTo = (x: number, y: number, z: number) => new THREE.Ray(eye, new THREE.Vector3(x, y, z).sub(eye).normalize());

  it('finds the spot under the pointer: a figurine or its plaque', () => {
    expect(spotAt(rayTo(spots[0].x, SHELF.top + 0.2, SHELF.z), spots)).toBe(0);
    expect(spotAt(rayTo(spots[1].x, SHELF.top + 0.2, SHELF.z), spots)).toBe(1);
    expect(spotAt(rayTo(spots[2].x, SHELF.top - 0.03, SHELF.z + SHELF.depth / 2), spots)).toBe(2);
  });

  it('finds nothing above the shelf or beside it', () => {
    expect(spotAt(rayTo(0, SHELF.top + SHELF.tall + 0.5, SHELF.z), spots)).toBe(null);
    expect(spotAt(rayTo(SHELF.x + SHELF.length, SHELF.top + 0.2, SHELF.z), spots)).toBe(null);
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
