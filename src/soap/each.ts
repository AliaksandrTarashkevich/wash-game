import { SNAP, type PartEvent, type PartTracker } from '../parts';
import type { SoapStep } from './soap';

/** What main.ts reads of the level's progress: PartTracker, or EachParts on a level that soaps each part in turn. */
export type PartProgress = Pick<
  PartTracker,
  'read' | 'removed' | 'startAmount' | 'restore' | 'doneParts' | 'progress' | 'done' | 'allDone' | 'percent'
>;

/** The steps EachParts follows and moves on: SoapWash, each part in turn. */
export interface PartSteps {
  stepOf(part: number): SoapStep;
  /** The part's foam is laid (`amount`: what it took, for the stars): its pause, then its rinse. */
  soaped(part: number, amount: number): void;
  rinsed(part: number): void;
}

/**
 * The progress of a level that soaps each part and rinses it before it counts (SoapWash, mode 'each'), from the foam's
 * readings ([to do, counted, amount, 0] per block, each block counted by its part's stage). A part's soap counts the
 * foam laid; once SNAP of it is soaped, the steps pause it, and its rinse counts the foam and dirt taken off, from what
 * it had when the rinse began. Only a part rinsed clean is done (a PartEvent: its chime, its sparkles). The percent
 * counts both, half for the soap and half for the rinse, so it only ever climbs. Sums are weighted by area, as in
 * PartTracker.
 */
export class EachParts implements PartProgress {
  private readonly area: Float64Array;
  /** At the start of a part's present stage: the texels to do, and the amount. */
  private readonly start: Float64Array;
  private readonly stageAmount: Float64Array;
  /** At the last reading: the amount, and how far through its stage the part is. */
  private readonly amount: Float64Array;
  private readonly now: Float64Array;
  /** The stage each part's start was taken in; null until then, and through its pause. */
  private readonly base: (SoapStep | null)[];
  private rinseTotal = 0;
  private lastRemoved = 0;
  private started = false;
  private chimed = 0;

  /** `blockPart`: the part of each block (−1: none); `blockArea`: square meters per texel of each block (default 1). */
  constructor(
    private readonly blockPart: Int16Array,
    readonly partCount: number,
    private readonly steps: PartSteps,
    private readonly blockArea?: Float32Array,
  ) {
    this.area = new Float64Array(partCount);
    this.start = new Float64Array(partCount);
    this.stageAmount = new Float64Array(partCount);
    this.amount = new Float64Array(partCount);
    this.now = new Float64Array(partCount);
    this.base = new Array<SoapStep | null>(partCount).fill(null);
  }

  /**
   * Takes a reading: moves the parts it finds soaped on to their pause (PartSteps.soaped), and returns the parts it
   * finds rinsed clean, in part order. A reading where nothing counts is a failed readback: it is skipped.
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
    const first = !this.started;
    if (first) {
      this.started = true;
      this.area.set(used);
    }
    const events: PartEvent[] = [];
    for (let p = 0; p < this.partCount; p++) {
      const step = this.steps.stepOf(p);
      if (step === 'done') {
        // Clean on an earlier visit: the dirt it had counts in the stars all the same.
        if (first) this.rinseTotal += amount[p];
        continue;
      }
      if (step === 'switch') {
        this.base[p] = null;
        continue;
      }
      if (this.base[p] !== step) {
        // The stage begins: this reading is what it starts from.
        this.base[p] = step;
        this.start[p] = dirty[p];
        this.stageAmount[p] = amount[p];
        if (step === 'rinse') this.rinseTotal += amount[p];
      } else this.lastRemoved += Math.max(0, this.amount[p] - amount[p]);
      this.amount[p] = amount[p];
      const progress = this.start[p] > 0 ? Math.min(1, Math.max(0, 1 - dirty[p] / this.start[p])) : 1;
      this.now[p] = progress;
      if (progress < SNAP - 1e-9) continue;
      this.base[p] = null;
      if (step === 'soap') this.steps.soaped(p, this.stageAmount[p]);
      else {
        this.steps.rinsed(p);
        // A part with nothing to rinse from the start is clean without a chime.
        if (this.start[p] > 0) events.push({ kind: 'done', part: p, order: this.chimed++ });
      }
    }
    return events;
  }

  /** Foam laid and dirt (with foam) washed off between the last two readings, on parts still in their stage. */
  get removed(): number {
    return this.lastRemoved;
  }

  /** All the rinses had to take off (the foam's own amount is SoapWash.soapStart), as in PartTracker. */
  get startAmount(): number {
    return this.rinseTotal;
  }

  /** Picks up a saved game after the first reading: the parts done (their steps are back already) chime on from there. */
  restore(done: readonly number[]): void {
    this.chimed = done.filter((p) => p >= 0 && p < this.partCount).length;
  }

  get doneParts(): number[] {
    const out: number[] = [];
    for (let p = 0; p < this.partCount; p++) if (this.done(p)) out.push(p);
    return out;
  }

  /** 0–1 of the part's wash: up to ½ soaping, ½ in its pause, ½ to 1 rinsing, 1 once rinsed clean. */
  progress(part: number): number {
    const step = this.steps.stepOf(part);
    if (step === 'done') return 1;
    if (step === 'switch') return 0.5;
    const now = this.base[part] === step ? this.now[part] : 0;
    return step === 'soap' ? 0.5 * now : 0.5 + 0.5 * now;
  }

  done(part: number): boolean {
    return this.steps.stepOf(part) === 'done';
  }

  get allDone(): boolean {
    if (!this.started) return false;
    for (let p = 0; p < this.partCount; p++) if (!this.done(p)) return false;
    return true;
  }

  /** How far the whole wash is, 0–100: each part's progress, weighted by its area. */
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
