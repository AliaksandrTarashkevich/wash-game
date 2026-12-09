/**
 * Things washed one at a time, in order (the dishes of level 5): each waits in a pile, comes in to be washed, is
 * washed in play, rests a moment once clean (it squeaks and sparkles), goes out to where it is put away, and stays
 * there. The next one comes in as the last one goes out. "Wash again" brings everything back to the pile, a little
 * apart, and the first comes in again.
 *
 * Only the timing lives here; the level moves the things by `stage` and `progress` and answers the events (a clink
 * when one lands). Any level with a queue of things to wash can use it.
 */

/** Where a thing is: in the pile, flying in, in play, resting clean, flying out, put away, or flying back to the pile. */
export type Stage = 'waiting' | 'in' | 'play' | 'clean' | 'out' | 'away' | 'back';

export interface SequenceTiming {
  /** Seconds a thing takes to come in, to go out, and to fly back to the pile. */
  inFor: number;
  outFor: number;
  backFor: number;
  /** Seconds a thing rests once clean before it goes out. */
  rest: number;
  /** How far through the last one's flight out (0–1) the next one starts coming in. */
  overlap: number;
  /** Seconds between one thing and the next starting back to the pile. */
  stagger: number;
}

export const SEQUENCE_TIMING: SequenceTiming = { inFor: 1.1, outFor: 1.2, backFor: 0.8, rest: 0.9, overlap: 0.45, stagger: 0.12 };

/** A thing passing from one stage to the next. */
export interface StageEvent {
  item: number;
  from: Stage;
  to: Stage;
}

export class Sequence {
  readonly stage: Stage[];
  /** Seconds each thing has spent in its stage (negative while a flight back waits its turn). */
  readonly time: number[];
  /** Things washed clean before they reached the stand. */
  private readonly early = new Set<number>();

  constructor(
    readonly count: number,
    readonly timing: SequenceTiming = SEQUENCE_TIMING,
  ) {
    this.stage = new Array<Stage>(count).fill('waiting');
    this.time = new Array<number>(count).fill(0);
    if (count > 0) this.stage[0] = 'play';
  }

  /** The thing coming in, in play or resting clean: what stands where things are washed. Null if none. */
  get current(): number | null {
    const i = this.stage.findIndex((s) => s === 'in' || s === 'play' || s === 'clean');
    return i < 0 ? null : i;
  }

  /** The thing that can be washed now: in play. Null while one flies. */
  get playing(): number | null {
    const i = this.stage.indexOf('play');
    return i < 0 ? null : i;
  }

  /** How far through its stage a thing is, 0–1 (flights), or 1 for the stages that don't end on their own. */
  progress(item: number): number {
    const t = this.time[item];
    const span = { in: this.timing.inFor, out: this.timing.outFor, back: this.timing.backFor, clean: this.timing.rest }[
      this.stage[item] as 'in' | 'out' | 'back' | 'clean'
    ];
    return span === undefined ? 1 : Math.min(1, Math.max(0, t / span));
  }

  /** Every thing put away and nothing moving: the set is done. */
  get finished(): boolean {
    return this.stage.every((s) => s === 'away');
  }

  /** Whether anything flies or rests on a timer. */
  get moving(): boolean {
    return this.stage.some((s) => s === 'in' || s === 'out' || s === 'clean' || s === 'back');
  }

  /** A thing came clean while in play: it rests, then goes out, and the next one follows. */
  done(item: number): void {
    const s = this.stage[item];
    if (s === 'play') this.set(item, 'clean');
    // Clean before it got here (nothing to wash on it): it comes in, lands and goes straight on.
    else if (s === 'waiting' || s === 'in' || s === 'back') this.early.add(item);
  }

  /**
   * Puts things straight where a saved game left them: the done ones away, the first one not done in play, the rest
   * in the pile. No flights.
   */
  restore(done: Iterable<number>): void {
    const isDone = new Set(done);
    this.early.clear();
    let next = true;
    for (let i = 0; i < this.count; i++) {
      if (isDone.has(i)) this.set(i, 'away');
      else if (next) {
        this.set(i, 'play');
        next = false;
      } else this.set(i, 'waiting');
    }
  }

  /** Everything put away at once (a level shown done). */
  finish(): void {
    for (let i = 0; i < this.count; i++) this.set(i, 'away');
  }

  /** "Wash again": what was put away flies back to the pile one after another, then the first comes in. */
  reset(): StageEvent[] {
    const events: StageEvent[] = [];
    this.early.clear();
    let k = 0;
    for (let i = 0; i < this.count; i++) {
      const from = this.stage[i];
      if (from === 'waiting') continue;
      if (from === 'away' || from === 'out' || from === 'back') {
        this.set(i, 'back');
        this.time[i] = -this.timing.stagger * k++ || 0;
      } else this.set(i, 'waiting');
      if (from !== this.stage[i]) events.push({ item: i, from, to: this.stage[i] });
    }
    if (k === 0) events.push(...this.comeIn(0));
    return events;
  }

  /** Moves the clocks on; returns what passed from one stage to the next. */
  update(dt: number): StageEvent[] {
    const events: StageEvent[] = [];
    const T = this.timing;
    for (let i = 0; i < this.count; i++) {
      const s = this.stage[i];
      if (s === 'waiting' || s === 'play' || s === 'away') continue;
      this.time[i] += dt;
      const t = this.time[i];
      if (s === 'in' && t >= T.inFor) {
        events.push(this.step(i, 'play'));
        if (this.early.delete(i)) events.push(this.step(i, 'clean'));
      }
      else if (s === 'clean' && t >= T.rest) events.push(this.step(i, 'out'));
      else if (s === 'out' && t >= T.outFor) events.push(this.step(i, 'away'));
      else if (s === 'back' && t >= T.backFor) events.push(this.step(i, 'waiting'));
    }
    // The next comes in once the last one is well on its way out; after a flight back, once all are home.
    if (this.current === null && !this.finished) {
      const leaving = this.stage.findIndex((s) => s === 'out');
      const backing = this.stage.includes('back');
      const ready = leaving < 0 ? !backing : this.progress(leaving) >= T.overlap;
      const next = this.stage.indexOf('waiting');
      if (ready && next >= 0) events.push(...this.comeIn(next));
    }
    return events;
  }

  private comeIn(item: number): StageEvent[] {
    if (this.stage[item] !== 'waiting') return [];
    return [this.step(item, 'in')];
  }

  private step(item: number, to: Stage): StageEvent {
    const from = this.stage[item];
    this.set(item, to);
    return { item, from, to };
  }

  private set(item: number, to: Stage): void {
    this.stage[item] = to;
    this.time[item] = 0;
  }
}
