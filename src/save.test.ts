import { describe, expect, it } from 'vitest';
import { SAVE, SaveScheduler, SaveStore, decode, encode, hasDirt, layoutKey, type KeyValue, type LevelState } from './save';

const BYTES = 64;

function state(layout = 'L1', seed = 7): LevelState {
  return {
    layout,
    mask: Uint8Array.from({ length: BYTES }, (_, i) => (i * seed) % 256),
    washTime: 42.5,
    score: { total: 1234.5, level: 2.4 },
    done: [0, 3, 5],
    history: [
      [0, 0],
      [10, 40],
      [42.5, 61],
    ],
  };
}

/**
 * A wall with no dirt left on it: only the clean times. A mask read back after the GPU dropped the WebGL context is
 * like this, or all zeros.
 */
function noDirtLeft(): LevelState {
  return { ...state(), mask: Uint8Array.from({ length: BYTES }, (_, i) => (i % 4 === 3 ? 200 : 0)) };
}

/** IndexedDB stand-in: one value per key, cloned like IndexedDB clones it; puts can be made to fail. */
class MemoryKV implements KeyValue {
  readonly data = new Map<string, unknown>();
  failPuts = false;
  async get(key: string): Promise<unknown> {
    return this.data.get(key);
  }
  async put(key: string, value: unknown): Promise<void> {
    if (this.failPuts) throw new Error('quota exceeded');
    this.data.set(key, structuredClone(value));
  }
  async delete(key: string): Promise<void> {
    this.data.delete(key);
  }
}

describe('a saved level', () => {
  it('round trip keeps every byte', () => {
    const s = state();
    const back = decode(structuredClone(encode(s)), 'L1', BYTES);
    expect(back).toEqual(s);
    expect(Array.from(back!.mask)).toEqual(Array.from(s.mask));
  });

  it('is not shared with the state it was made from', () => {
    const s = state();
    const rec = encode(s);
    s.mask[0] = 99;
    expect(decode(rec, 'L1', BYTES)!.mask[0]).toBe(0);
  });

  it('rejects anything that is not a whole save', () => {
    expect(decode(undefined, 'L1', BYTES)).toBeNull();
    expect(decode({}, 'L1', BYTES)).toBeNull();
    expect(decode(encode(state()), 'L1', BYTES + 4)).toBeNull();
    expect(decode({ ...encode(state()), v: SAVE.version + 1 }, 'L1', BYTES)).toBeNull();
    expect(decode({ ...encode(state()), done: ['x'] }, 'L1', BYTES)).toBeNull();
  });

  it('names a layout by its contents', () => {
    expect(layoutKey([{ a: 1 }], 2048)).toBe(layoutKey([{ a: 1 }], 2048));
    expect(layoutKey([{ a: 1 }], 2048)).not.toBe(layoutKey([{ a: 2 }], 2048));
  });

  it('knows whether any mud, grime or moss is left in a mask', () => {
    expect(hasDirt(new Uint8Array(BYTES))).toBe(false);
    expect(hasDirt(noDirtLeft().mask)).toBe(false);
    for (const layer of [0, 1, 2]) {
      const m = new Uint8Array(BYTES);
      m[BYTES - 4 + layer] = 1;
      expect(hasDirt(m)).toBe(true);
    }
  });
});

describe('SaveStore', () => {
  it('loads what it saved', async () => {
    const store = new SaveStore(new MemoryKV(), BYTES);
    await store.save('level1', state());
    expect(await store.load('level1', 'L1')).toEqual(state());
  });

  it('drops a save from another layout', async () => {
    const kv = new MemoryKV();
    const store = new SaveStore(kv, BYTES);
    await store.save('level1', state('old-layout'));
    expect(await store.load('level1', 'L1')).toBeNull();
    expect(kv.data.has('level1')).toBe(false);
  });

  it('never writes a wall with no dirt left over a save: the one before it stays', async () => {
    const store = new SaveStore(new MemoryKV(), BYTES);
    await store.save('level1', state());
    await store.save('level1', noDirtLeft());
    await store.save('level1', { ...state(), mask: new Uint8Array(BYTES) });
    expect(await store.load('level1', 'L1')).toEqual(state());
  });

  it('drops a save with no dirt left: it would bring back a clean wall and a finale nobody washed for', async () => {
    const kv = new MemoryKV();
    await kv.put('level1', encode(noDirtLeft()));
    const store = new SaveStore(kv, BYTES);
    expect(await store.load('level1', 'L1')).toBeNull();
    expect(kv.data.has('level1')).toBe(false);
  });

  it('a failed save keeps the previous one', async () => {
    const kv = new MemoryKV();
    const store = new SaveStore(kv, BYTES);
    await store.save('level1', state('L1', 7));
    kv.failPuts = true;
    await expect(store.save('level1', state('L1', 11))).rejects.toThrow();
    expect(await store.load('level1', 'L1')).toEqual(state('L1', 7));
  });

  it('clears a level', async () => {
    const store = new SaveStore(new MemoryKV(), BYTES);
    await store.save('level1', state());
    await store.clear('level1');
    expect(await store.load('level1', 'L1')).toBeNull();
  });

  it('without IndexedDB, saves nothing and finds nothing', async () => {
    const store = new SaveStore(null, BYTES);
    await store.save('level1', state());
    expect(await store.load('level1', 'L1')).toBeNull();
  });
});

describe('SaveScheduler', () => {
  /** A save that finishes when told to. */
  function slowSave() {
    const calls: (() => void)[] = [];
    let running = 0;
    let most = 0;
    const save = () =>
      new Promise<void>((resolve) => {
        running++;
        most = Math.max(most, running);
        calls.push(() => {
          running--;
          resolve();
        });
      });
    return { save, calls, most: () => most };
  }
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const run = (s: SaveScheduler, seconds: number, spraying: boolean) => {
    for (let t = 0; t < seconds - 1e-9; t += 0.1) s.update(0.1, spraying);
  };

  it('waits for the frames until it has saved, then frames may stop', () => {
    const s = new SaveScheduler(async () => {});
    expect(s.waiting).toBe(false);
    run(s, 0.5, true);
    expect(s.waiting).toBe(true);
    run(s, 2.1, false);
    expect(s.waiting).toBe(false);
  });

  it('saves 2 s after the spray stops, once', () => {
    let saves = 0;
    const s = new SaveScheduler(async () => {
      saves++;
    });
    expect(SAVE.after).toBe(2);
    run(s, 1, true);
    run(s, 1.9, false);
    expect(saves).toBe(0);
    run(s, 0.2, false);
    expect(saves).toBe(1);
    run(s, 10, false);
    expect(saves).toBe(1);
  });

  it('saves when the page is hidden, if anything changed', () => {
    let saves = 0;
    const s = new SaveScheduler(async () => {
      saves++;
    });
    s.hidden();
    expect(saves).toBe(0);
    run(s, 0.5, true);
    s.hidden();
    expect(saves).toBe(1);
    run(s, 5, false);
    expect(saves).toBe(1);
  });

  it('never saves twice at once, and follows up once with what came after', async () => {
    const slow = slowSave();
    const s = new SaveScheduler(slow.save);
    run(s, 1, true);
    run(s, 2.1, false);
    expect(slow.calls.length).toBe(1);
    run(s, 1, true);
    run(s, 2.1, false);
    s.hidden();
    expect(slow.calls.length).toBe(1);
    slow.calls[0]();
    await settle();
    expect(slow.calls.length).toBe(2);
    slow.calls[1]();
    await settle();
    expect(slow.calls.length).toBe(2);
    expect(slow.most()).toBe(1);
  });

  it('tries again after a failed save', async () => {
    let saves = 0;
    const s = new SaveScheduler(async () => {
      saves++;
      if (saves === 1) throw new Error('quota exceeded');
    });
    run(s, 1, true);
    s.hidden();
    await settle();
    s.hidden();
    await settle();
    expect(saves).toBe(2);
  });

  it('stops for good when the level is done, after the save in flight', async () => {
    const slow = slowSave();
    const s = new SaveScheduler(slow.save);
    run(s, 1, true);
    s.hidden();
    let stopped = false;
    void s.stop().then(() => {
      stopped = true;
    });
    await settle();
    expect(stopped).toBe(false);
    slow.calls[0]();
    await settle();
    await settle();
    expect(stopped).toBe(true);
    run(s, 1, true);
    s.hidden();
    expect(slow.calls.length).toBe(1);
  });
});
