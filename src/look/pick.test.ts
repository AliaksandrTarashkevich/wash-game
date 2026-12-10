import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BACKDROPS, HOME, lookFor } from './looks';
import { bindWorldKey, nextWorld, withWorld, WORLD_KEY, WORLD_ORDER, WorldPicks, worldsFor } from './pick';
import { World } from './world';

/** A browser's storage, kept in a map. */
const memory = (kept: Record<string, string> = {}) => {
  const m = new Map(Object.entries(kept));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

const pig = { id: 'pig', look: { base: 'soil', backdrop: 'window' } } as const;

describe('the world the player picked for a level', () => {
  it('opens every level in its own world until the player picks', () => {
    expect(new WorldPicks(memory()).get('pig')).toBeNull();
    expect(new WorldPicks(null).get('pig')).toBeNull();
  });

  it('keeps a pick per level for the next visit', () => {
    const store = memory();
    new WorldPicks(store).set('pig', 'sky');
    const next = new WorldPicks(store);
    expect(next.get('pig')).toBe('sky');
    expect(next.get('wall')).toBeNull();
    expect(JSON.parse(store.m.get(WORLD_KEY) ?? '')).toEqual({ pig: 'sky' });
  });

  it('forgets what it cannot read: a world the tables no longer have, a broken note', () => {
    const kept = new WorldPicks(memory({ [WORLD_KEY]: '{"pig":"moon","wall":"garden","cottage":"toString"}' }));
    expect(kept.get('pig')).toBeNull();
    expect(kept.get('wall')).toBe('garden');
    expect(kept.get('cottage')).toBeNull();
    expect(new WorldPicks(memory({ [WORLD_KEY]: 'not json' })).get('pig')).toBeNull();
    expect(new WorldPicks(memory({ [WORLD_KEY]: '["sky"]' })).get('0')).toBeNull();
  });

  it('lasts the visit when the browser keeps nothing', () => {
    const off = {
      getItem: (): string | null => {
        throw new Error('storage off');
      },
      setItem: (): void => {
        throw new Error('storage off');
      },
    };
    const picks = new WorldPicks(off);
    picks.set('pig', 'garden');
    expect(picks.get('pig')).toBe('garden');
  });

  it('comes between the address and the level’s own world; the shelf keeps its own', () => {
    expect(lookFor(pig, '', 'sky')).toEqual({ base: 'soil', backdrop: 'sky' });
    expect(lookFor(pig, '?bg=garden', 'sky').backdrop).toBe('garden');
    expect(lookFor(pig, '', null).backdrop).toBe('window');
    expect(lookFor(null, '', 'sky')).toEqual(HOME);
  });
});

describe('the round of worlds B goes through', () => {
  it('names only worlds from the table', () => {
    for (const id of WORLD_ORDER) expect(Object.hasOwn(BACKDROPS, id)).toBe(true);
  });

  it('starts with the level’s own world, then the others in order', () => {
    expect(worldsFor(pig)).toEqual(['window', 'garden', 'sky']);
    expect(worldsFor({ look: { backdrop: 'sky' } })).toEqual(['sky', 'window', 'garden']);
    expect(worldsFor({})).toEqual(['window', 'garden', 'sky']);
  });

  it('keeps to the worlds a level names, or to its own when it names none', () => {
    expect(worldsFor({ look: { backdrop: 'garden', worlds: ['sky'] } })).toEqual(['garden', 'sky']);
    expect(worldsFor({ look: { backdrop: 'garden', worlds: [] } })).toEqual(['garden']);
  });

  it('goes round, and back with a step of -1', () => {
    expect(nextWorld(pig, 'window')).toBe('garden');
    expect(nextWorld(pig, 'garden')).toBe('sky');
    expect(nextWorld(pig, 'sky')).toBe('window');
    expect(nextWorld(pig, 'window', -1)).toBe('sky');
    expect(nextWorld(pig, null)).toBe('window');
  });

  it('names the pick in an address that names a world, keeping everything else', () => {
    expect(withWorld('?level=pig&bg=sky&shelf', 'garden')).toBe('?level=pig&bg=garden&shelf');
    expect(withWorld('?level=pig', 'sky')).toBe('?level=pig&bg=sky');
  });
});

describe('B at the table', () => {
  let restoreBuilds: () => void;
  beforeEach(() => {
    // Worlds that are never painted: the tests only swap names.
    const saved = Object.fromEntries(Object.entries(BACKDROPS).map(([id, row]) => [id, row.build]));
    for (const row of Object.values(BACKDROPS)) {
      (row as { build: () => unknown }).build = () => ({
        group: new THREE.Group(),
        background: new THREE.Color('#eeddcc'),
        hemi: { sky: '#ffffff', ground: '#808080', intensity: 0.3 },
        env: 0.3,
      });
    }
    restoreBuilds = () => {
      for (const [id, row] of Object.entries(BACKDROPS)) (row as { build: unknown }).build = saved[id];
    };
  });
  afterEach(() => {
    restoreBuilds();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  /** A window with an address and a history, as the browser gives them. */
  const browser = (search: string) => {
    const win = Object.assign(new EventTarget(), {
      location: { search, hash: '' },
      history: {
        state: null,
        replaceState: (_state: unknown, _title: string, url: string) => {
          win.location.search = url;
        },
      },
    });
    vi.stubGlobal('window', win);
    return win;
  };
  const press = (win: EventTarget, init: Record<string, unknown> = {}) =>
    win.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyB', repeat: false, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...init }));

  /** The pig at the table, with B bound. */
  const atTable = (search: string, warm?: (group: THREE.Object3D) => void) => {
    const win = browser(search);
    const store = memory();
    const picks = new WorldPicks(store);
    const world = new World(new THREE.Scene(), search, picks);
    const footing = { bottom: -0.3, floorR: 20 };
    const hints: string[] = [];
    const state = { allowed: true };
    bindWorldKey({ world, picks, level: () => pig, footing, allowed: () => state.allowed, hint: (t) => hints.push(t), warm });
    world.apply(pig);
    return { win, store, picks, world, footing, hints, state };
  };

  it('goes to the next world, keeps it for the level, and says which it is', () => {
    const { win, store, picks, world, hints } = atTable('?level=pig');
    expect(world.current).toBe('window');
    press(win);
    expect(world.current).toBe('garden');
    expect(picks.get('pig')).toBe('garden');
    expect(JSON.parse(store.m.get(WORLD_KEY) ?? '')).toEqual({ pig: 'garden' });
    expect(hints.at(-1)).toBe('World 2/3: Garden table · B: next');
    press(win, { shiftKey: true });
    expect(world.current).toBe('window');
    expect(hints.at(-1)).toBe('World 1/3: Desk by a window · B: next');
  });

  it('moves the desk the stream lands on with the world: none over the clouds', () => {
    const { win, world, footing } = atTable('?level=pig');
    press(win, { shiftKey: true });
    expect(world.current).toBe('sky');
    expect(footing.floorR).toBe(0);
    press(win);
    expect(footing.floorR).toBeGreaterThan(5);
  });

  it('does nothing away from the table, held down, with a modifier, or for another key', () => {
    const { win, world, state } = atTable('?level=pig');
    state.allowed = false;
    press(win);
    state.allowed = true;
    press(win, { repeat: true });
    press(win, { metaKey: true });
    press(win, { ctrlKey: true });
    press(win, { code: 'KeyV' });
    expect(world.current).toBe('window');
  });

  it('leaves an address alone that names no world, and rewrites one that does, so a reload keeps the pick', () => {
    const plain = atTable('?level=pig');
    press(plain.win);
    expect(plain.win.location.search).toBe('?level=pig');
    const named = atTable('?level=pig&bg=sky&shelf');
    expect(named.world.current).toBe('sky');
    press(named.win);
    expect(named.world.current).toBe('window');
    expect(named.win.location.search).toBe('?level=pig&bg=window&shelf');
  });

  it('leaves a level that keeps its own world in it, and says so', () => {
    const win = browser('?level=kitchen');
    const store = memory({ [WORLD_KEY]: '{"kitchen":"sky"}' });
    const picks = new WorldPicks(store);
    const world = new World(new THREE.Scene(), '?level=kitchen', picks);
    const hints: string[] = [];
    const kitchen = { id: 'kitchen', look: { base: 'wood', backdrop: 'garden', worlds: [] } } as const;
    bindWorldKey({ world, picks, level: () => kitchen, footing: { bottom: 0, floorR: 20 }, allowed: () => true, hint: (t) => hints.push(t) });
    // A pick kept from before the level kept its world counts for nothing.
    world.apply(kitchen);
    expect(world.current).toBe('garden');
    press(win);
    expect(world.current).toBe('garden');
    expect(hints).toEqual(['One world here: Garden table']);
    expect(picks.get('kitchen')).toBe('sky');
  });

  it('builds and compiles the world after the next one while the player looks', () => {
    vi.useFakeTimers();
    const warmed: THREE.Object3D[] = [];
    const { win, world } = atTable('?level=pig', (g) => warmed.push(g));
    press(win);
    expect(warmed).toHaveLength(0);
    vi.advanceTimersByTime(1000);
    expect(warmed).toEqual([world.build('sky').group]);
  });
});
