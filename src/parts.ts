import { ATLAS, type Frame, type Patch } from './dirt/atlas';

/** A part snaps clean once this share of its starting dirt is gone: nobody scrubs at specks they can't see. */
export const SNAP = 0.97;

/** A part just came clean; `order` counts the parts finished before it, so the chimes climb as the level goes on. */
export type PartEvent = { kind: 'done'; part: number; order: number };

/**
 * Progress per part, from the per-block readings of the dirt mask ([dirty, counted, …] per block). The first good
 * reading is the dirt each part started with; a part is done once SNAP of it is gone. Sums are weighted by the area
 * of each block's texels, so the percent follows the surface washed, not the texture's detail.
 */
export class PartTracker {
  private readonly start: Float64Array;
  private readonly area: Float64Array;
  private readonly now: Float64Array;
  private readonly amount: Float64Array;
  private startTotal = 0;
  private lastRemoved = 0;
  private readonly finished: boolean[];
  private started = false;
  private chimed = 0;

  /** `blockPart`: the part of each block (−1: none); `blockArea`: square meters per texel of each block (default 1). */
  constructor(
    private readonly blockPart: Int16Array,
    readonly partCount: number,
    private readonly blockArea?: Float32Array,
  ) {
    this.start = new Float64Array(partCount);
    this.area = new Float64Array(partCount);
    this.now = new Float64Array(partCount);
    this.amount = new Float64Array(partCount);
    this.finished = new Array<boolean>(partCount).fill(false);
  }

  /**
   * Takes a reading and returns the parts that came clean with it, in part order. A reading where nothing counts is a
   * failed readback (Firefox can't read half floats back and returns zeros), not a clean level: it is skipped.
   */
  read(stats: Float32Array): PartEvent[] {
    this.lastRemoved = 0;
    const dirty = new Float64Array(this.partCount);
    const used = new Float64Array(this.partCount);
    const amount = new Float64Array(this.partCount);
    let counted = 0;
    for (let b = 0; b < this.blockPart.length; b++) {
      const p = this.blockPart[b];
      if (p < 0) continue;
      const w = this.blockArea ? this.blockArea[b] : 1;
      dirty[p] += stats[b * 4] * w;
      used[p] += stats[b * 4 + 1] * w;
      amount[p] += stats[b * 4 + 2] * w;
      counted += stats[b * 4 + 1];
    }
    if (!(counted > 0)) return [];
    if (!this.started) {
      this.started = true;
      this.start.set(dirty);
      this.area.set(used);
      this.startTotal = amount.reduce((a, x) => a + x, 0);
      this.amount.set(amount);
      // A part with no dirt to begin with is done from the start, and doesn't chime.
      for (let p = 0; p < this.partCount; p++) if (!(dirty[p] > 0)) this.finished[p] = true;
    }
    // Dirt washed off since the last reading, on parts still being washed: what a snap takes doesn't count.
    for (let p = 0; p < this.partCount; p++) {
      if (!this.finished[p]) this.lastRemoved += Math.max(0, this.amount[p] - amount[p]);
    }
    this.amount.set(amount);
    const events: PartEvent[] = [];
    for (let p = 0; p < this.partCount; p++) {
      if (this.finished[p]) continue;
      const progress = Math.min(1, Math.max(0, 1 - dirty[p] / this.start[p]));
      this.now[p] = progress;
      if (progress >= SNAP - 1e-9) {
        this.finished[p] = true;
        events.push({ kind: 'done', part: p, order: this.chimed++ });
      }
    }
    return events;
  }

  /** Dirt washed off between the last two readings: layers × area (square meters at full thickness). */
  get removed(): number {
    return this.lastRemoved;
  }

  /** All the dirt there was at the start, the same way. */
  get startAmount(): number {
    return this.startTotal;
  }

  /**
   * Picks up a saved game after the first reading (the dirt as it started): the parts already done stay done, without
   * a chime, and the chimes go on up the scale from there.
   */
  restore(done: readonly number[]): void {
    for (const p of done) if (p >= 0 && p < this.partCount) this.finished[p] = true;
    this.chimed = done.filter((p) => this.start[p] > 0).length;
  }

  /** The parts done so far, in part order. */
  get doneParts(): number[] {
    return this.finished.flatMap((f, p) => (f ? [p] : []));
  }

  /** 0–1 of the part's starting dirt gone; 1 once it's done. */
  progress(part: number): number {
    return this.finished[part] ? 1 : this.now[part];
  }

  done(part: number): boolean {
    return this.finished[part];
  }

  get allDone(): boolean {
    return this.started && this.finished.every(Boolean);
  }

  /** How clean everything is, 0–100: each part's progress, weighted by its area. */
  get percent(): number {
    let sum = 0;
    let total = 0;
    for (let p = 0; p < this.partCount; p++) {
      sum += this.area[p] * this.progress(p);
      total += this.area[p];
    }
    return total > 0 ? (100 * sum) / total : 0;
  }
}

/** Which part a point of a patch belongs to: u runs 0–1 across the patch, v 0–1 up it. Each level has its own. */
export type PartAt = (frame: Frame, patch: Patch, u: number, v: number) => number;

/** Calls fn for every block of every patch, with the block's index and its centre as u, v across the patch. */
function eachBlock(patches: Patch[], fn: (p: Patch, block: number, u: number, v: number) => void): void {
  const bw = ATLAS.W / ATLAS.block;
  const g = ATLAS.gutter;
  for (const p of patches) {
    for (let by = p.rect.y / ATLAS.block; by < (p.rect.y + p.rect.h) / ATLAS.block; by++) {
      for (let bx = p.rect.x / ATLAS.block; bx < (p.rect.x + p.rect.w) / ATLAS.block; bx++) {
        const u = ((bx + 0.5) * ATLAS.block - p.rect.x - g) / (p.rect.w - 2 * g);
        const v = ((by + 0.5) * ATLAS.block - p.rect.y - g) / (p.rect.h - 2 * g);
        fn(p, by * bw + bx, u, v);
      }
    }
  }
}

/** The part of each atlas block, from the block's centre (−1 where no patch is), row-major from the atlas's bottom. */
export function blockParts(frames: Frame[], patches: Patch[], partAt: PartAt): Int16Array {
  const out = new Int16Array((ATLAS.W / ATLAS.block) * (ATLAS.H / ATLAS.block)).fill(-1);
  eachBlock(patches, (p, b, u, v) => {
    out[b] = partAt(frames[p.frame], p, u, v);
  });
  return out;
}

/** Square meters per texel of each block (0 where no patch is): the mural's texels are finer than the back's. */
export function blockArea(patches: Patch[]): Float32Array {
  const out = new Float32Array((ATLAS.W / ATLAS.block) * (ATLAS.H / ATLAS.block));
  const g = ATLAS.gutter;
  eachBlock(patches, (p, b) => {
    out[b] = (p.size.x / (p.rect.w - 2 * g)) * (p.size.y / (p.rect.h - 2 * g));
  });
  return out;
}
