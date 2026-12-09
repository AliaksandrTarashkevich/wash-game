import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CALL_TO_ACTION, FirstPick, GAME_TITLE, hoverCard, onScreen, soonHint, starCounter } from './menu';
import { shelfSpots } from './spots';

const wall = { id: 'wall', title: 'Garden wall' };
const pig = { id: 'pig', title: 'Muddy pig' };
const cottage = { id: 'cottage', title: 'Cottage' };
const built = [wall, pig, cottage];

/** A browser's localStorage, kept in a map. */
function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
  };
}

describe('the title screen', () => {
  it('shows the working title and asks the player to pick a diorama', () => {
    expect(GAME_TITLE).toBe('wash-game');
    expect(CALL_TO_ACTION).toBe('Pick a diorama to wash');
  });
});

describe('the star counter in the corner', () => {
  const spots = shelfSpots(built);

  it('counts every star earned on the shelf, out of three for each level', () => {
    const best = (id: string) => (id === 'wall' ? 2 : 0);
    expect(starCounter(spots, best)).toEqual({ got: 2, max: 9, text: '2 / 9', label: '2 of 9 stars' });
  });

  it('starts at none', () => {
    expect(starCounter(spots, () => 0)).toMatchObject({ got: 0, max: 9, text: '0 / 9' });
  });

  it('counts the stars of every level, and none for those still to come', () => {
    const best: Record<string, number> = { wall: 1, pig: 3, cottage: 2, dog: 3 };
    expect(starCounter(spots, (id) => best[id] ?? 0)).toMatchObject({ got: 6, max: 9 });
  });

  it('counts a level once it is built', () => {
    expect(starCounter(shelfSpots([...built, { id: 'dog', title: 'Muddy dog' }]), () => 1)).toMatchObject({ got: 4, max: 12 });
  });

  it('never counts more than three for a level, nor half a star', () => {
    expect(starCounter(spots, (id) => (id === 'wall' ? 7 : 0.5)).got).toBe(3);
  });
});

describe('the card over a diorama under the pointer', () => {
  const [w, p, , dog] = shelfSpots(built);

  it('names the diorama, shows its best stars and says what a click does', () => {
    expect(hoverCard(w, 2, false)).toEqual({ title: 'Garden wall', stars: 2, action: 'Click to wash' });
  });

  it('offers to wash it again once it stands clean on the shelf', () => {
    expect(hoverCard(w, 3, true)).toEqual({ title: 'Garden wall', stars: 3, action: 'Wash again' });
  });

  it('invites a wash of every level, not only the first', () => {
    expect(hoverCard(p, 1, false)).toEqual({ title: 'Muddy pig', stars: 1, action: 'Click to wash' });
  });

  it('shows no card over the silhouette of a level not built yet', () => {
    expect(hoverCard(dog, 0, false)).toBe(null);
  });
});

describe('a click on a silhouette', () => {
  it('says what is coming', () => {
    const [, , , dog, dishes] = shelfSpots(built);
    expect(soonHint(dog)).toBe('A muddy dog is coming soon');
    expect(soonHint(dishes)).toBe('A pile of dirty dishes is coming soon');
    expect(soonHint(shelfSpots(built)[9])).toBe('A grimy robot is coming soon');
  });

  it('says only "Coming soon" when it knows nothing of what is coming', () => {
    const [, boat] = shelfSpots([wall], ['wall', 'boat']);
    expect(soonHint(boat)).toBe('Coming soon');
  });
});

describe('the arrow on the first visit', () => {
  it('points at a diorama until the player first picks one', () => {
    expect(new FirstPick(memoryStorage()).pending).toBe(true);
  });

  it('goes for good once a diorama is picked: on this visit and the next', () => {
    const storage = memoryStorage();
    const first = new FirstPick(storage);
    first.done();
    expect(first.pending).toBe(false);
    expect(new FirstPick(storage).pending).toBe(false);
  });

  it('still goes for the visit when the browser keeps nothing (private mode)', () => {
    const first = new FirstPick(null);
    expect(first.pending).toBe(true);
    first.done();
    expect(first.pending).toBe(false);
  });

  it('still goes for the visit when the browser refuses to write', () => {
    const full = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
    const first = new FirstPick(full);
    first.done();
    expect(first.pending).toBe(false);
  });
});

describe('where a point of the shelf shows on the screen', () => {
  const camera = new THREE.PerspectiveCamera(30, 1.5, 0.1, 100);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();

  it('puts what the camera looks at in the middle', () => {
    const at = onScreen(new THREE.Vector3(0, 0, 0), camera);
    expect(at.x).toBeCloseTo(0.5, 9);
    expect(at.y).toBeCloseTo(0.5, 9);
    expect(at.ahead).toBe(true);
  });

  it('counts across from the left and down from the top', () => {
    const upRight = onScreen(new THREE.Vector3(0.5, 0.5, 0), camera);
    expect(upRight.x).toBeGreaterThan(0.5);
    expect(upRight.y).toBeLessThan(0.5);
  });

  it('knows a point behind the camera does not show', () => {
    expect(onScreen(new THREE.Vector3(0, 0, 9), camera).ahead).toBe(false);
  });
});
