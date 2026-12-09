/**
 * A half-washed level survives closing the tab: the dirt, the points, the parts done and how the wash went are kept in
 * IndexedDB, one record per level, and put back before the first frame.
 */

import { decodeSoap, encodeSoap, type SoapSave } from './soap/save';

/** version: bump when the record changes; after: seconds after the spray stops before saving. */
export const SAVE = { version: 1, after: 2 };

/** What a half-washed level keeps. */
export interface LevelState {
  /** The atlas layout the mask belongs to (layoutKey); a save from another layout is dropped. */
  layout: string;
  /** Per atlas texel, RGBA8: mud, grime, moss, and when it came clean (0: not yet; 1–255: that share of washTime). */
  mask: Uint8Array;
  washTime: number;
  score: { total: number; level: number };
  /** The parts done. */
  done: number[];
  /** [wash time, percent] per reading kept (WashHistory.samples). */
  history: [number, number][];
  /** A two-stage wash (src/soap/): its stage and foam. None on a level that doesn't soap first. */
  soap?: SoapSave;
}

/** Where saves go: IndexedDB in the browser (idbStore), a map in tests. */
export interface KeyValue {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

/** A short name for a layout: FNV-1a of its contents and the save version. */
export function layoutKey(...parts: unknown[]): string {
  const text = JSON.stringify([SAVE.version, ...parts]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Whether a packed mask still holds any mud, grime or moss. A level washed clean ends in the finale, which clears its
 * save, so a save with none comes from a mask the GPU lost (the browser dropped the WebGL context, and the dirt lives
 * only in GPU memory). It would bring back a clean wall and a finale nobody washed for, so it is never written or loaded.
 */
export function hasDirt(mask: Uint8Array): boolean {
  for (let i = 0; i < mask.length; i += 4) if (mask[i] | mask[i + 1] | mask[i + 2]) return true;
  return false;
}

/** The record stored for a level: plain data with its own copy of the mask. */
export function encode(s: LevelState): Record<string, unknown> {
  return {
    v: SAVE.version,
    layout: s.layout,
    mask: s.mask.slice().buffer,
    washTime: s.washTime,
    score: { total: s.score.total, level: s.score.level },
    done: [...s.done],
    history: s.history.map(([t, p]) => [t, p]),
    ...(s.soap ? { soap: encodeSoap(s.soap) } : {}),
  };
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/**
 * A stored record back as a level state; null unless it is a whole save of this version, layout and mask size, with
 * dirt left on it.
 */
export function decode(rec: unknown, layout: string, maskBytes: number): LevelState | null {
  if (!rec || typeof rec !== 'object') return null;
  const r = rec as Record<string, unknown>;
  if (r.v !== SAVE.version || r.layout !== layout || !isNum(r.washTime)) return null;
  const mask = r.mask instanceof ArrayBuffer ? new Uint8Array(r.mask) : r.mask instanceof Uint8Array ? r.mask : null;
  if (!mask || mask.length !== maskBytes || !hasDirt(mask)) return null;
  const score = r.score as Record<string, unknown> | null;
  if (!score || !isNum(score.total) || !isNum(score.level)) return null;
  if (!Array.isArray(r.done) || !r.done.every((p) => Number.isInteger(p))) return null;
  if (!Array.isArray(r.history) || !r.history.every((h) => Array.isArray(h) && h.length === 2 && h.every(isNum))) return null;
  const soap = decodeSoap(r.soap, maskBytes / 4);
  return {
    layout,
    mask: new Uint8Array(mask),
    washTime: r.washTime,
    score: { total: score.total, level: score.level },
    done: [...(r.done as number[])],
    history: (r.history as [number, number][]).map(([t, p]) => [t, p]),
    ...(soap ? { soap } : {}),
  };
}

/** IndexedDB as a KeyValue; null where there is none. */
export function idbStore(name = 'wash-game', store = 'levels'): KeyValue | null {
  if (typeof indexedDB === 'undefined') return null;
  let db: Promise<IDBDatabase> | null = null;
  const open = () =>
    (db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('IndexedDB is blocked'));
    }));
  const run = <T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>) =>
    open().then(
      (d) =>
        new Promise<T>((resolve, reject) => {
          const tx = d.transaction(store, mode);
          const req = op(tx.objectStore(store));
          tx.oncomplete = () => resolve(req.result);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error ?? new Error('aborted'));
        }),
    );
  return {
    get: (key) => run('readonly', (s) => s.get(key)),
    put: (key, value) => run('readwrite', (s) => s.put(value, key)).then(() => undefined),
    delete: (key) => run('readwrite', (s) => s.delete(key)).then(() => undefined),
  };
}

/** One record per level, written in one put: if a save fails, the one before it stays as it was. */
export class SaveStore {
  constructor(
    private readonly kv: KeyValue | null,
    private readonly maskBytes: number,
  ) {}

  /** The level's save, or null; a save that doesn't fit this layout is dropped. */
  async load(key: string, layout: string): Promise<LevelState | null> {
    if (!this.kv) return null;
    try {
      const rec = await this.kv.get(key);
      const state = decode(rec, layout, this.maskBytes);
      if (!state && rec !== undefined) await this.kv.delete(key);
      return state;
    } catch {
      return null;
    }
  }

  /** Writes the level; a mask with no dirt left (hasDirt) is not written, and the save before it stays. */
  save(key: string, state: LevelState): Promise<void> {
    return this.kv && hasDirt(state.mask) ? this.kv.put(key, encode(state)) : Promise.resolve();
  }

  clear(key: string): Promise<void> {
    return this.kv ? this.kv.delete(key).catch(() => undefined) : Promise.resolve();
  }
}

/**
 * When to save: SAVE.after seconds after the spray stops, and when the page is hidden, if anything was washed since
 * the last save. Never two saves at once: a request while one runs becomes one more save after it.
 */
export class SaveScheduler {
  private dirty = false;
  private armed = false;
  private idle = 0;
  private running: Promise<void> | null = null;
  private again = false;
  private stopped = false;

  constructor(
    private readonly save: () => Promise<void>,
    private readonly after = SAVE.after,
  ) {}

  /** Each frame: whether the spray is washing right now. */
  update(dt: number, spraying: boolean): void {
    if (this.stopped) return;
    if (spraying) {
      this.dirty = true;
      this.armed = true;
      this.idle = 0;
      return;
    }
    if (!this.armed) return;
    this.idle += dt;
    if (this.idle >= this.after) {
      this.armed = false;
      this.flush();
    }
  }

  /** A save is due once the spray has rested long enough: until then the frames must keep coming. */
  get waiting(): boolean {
    return this.armed && !this.stopped;
  }

  /** The page is being hidden: save now, if anything changed. */
  hidden(): void {
    this.armed = false;
    this.flush();
  }

  /** No more saves (the level is done); resolves once the save in flight, if any, has finished. */
  stop(): Promise<void> {
    this.stopped = true;
    this.dirty = false;
    this.again = false;
    return this.running ?? Promise.resolve();
  }

  /** Saves again from now on ("Wash again"). */
  resume(): void {
    this.stopped = false;
  }

  private flush(): void {
    if (this.stopped || !this.dirty) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.dirty = false;
    this.running = this.save()
      .catch(() => {
        this.dirty = true;
      })
      .finally(() => {
        this.running = null;
        if (this.again) {
          this.again = false;
          this.flush();
        }
      });
  }
}
