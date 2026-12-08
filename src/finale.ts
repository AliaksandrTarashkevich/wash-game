/**
 * The end of a level, in seconds: a beat while the last part gleams and the lamp comes on; the dirt rewinds back on;
 * the wash replays in five seconds while the table turns once; then before and after side by side, with the card a
 * moment later.
 */
export const FINALE = { gleam: 1.2, rewind: 0.8, timelapse: 5, cardAfter: 0.8 };

export type FinalePhase = 'idle' | 'gleam' | 'rewind' | 'timelapse' | 'compare';

const ease = (t: number) => t * t * (3 - 2 * t);

/** The timelapse at t (0–1 of its five seconds): the share of the cleaning shown done, and how far the table has turned. */
export function timelapseAt(t: number): { cleanBefore: number; spin: number } {
  const k = ease(Math.min(1, Math.max(0, t)));
  return { cleanBefore: k, spin: k * 2 * Math.PI };
}

/**
 * How the wash went: the wash time at each reading and how clean everything was then. The timelapse replays it by
 * share of the cleaning, not by time, so it moves at an even pace however long the last bits took.
 */
export class WashHistory {
  private readonly times: number[] = [];
  private readonly shares: number[] = [];

  /** One reading: `percent` (0–100) clean after `washTime` seconds of washing. */
  record(washTime: number, percent: number): void {
    const share = percent / 100;
    const last = this.shares.length - 1;
    if (last >= 0 && share <= this.shares[last]) return;
    this.times.push(washTime);
    this.shares.push(share);
  }

  /** What a save keeps: [wash time, percent] per reading kept. */
  get samples(): [number, number][] {
    return this.times.map((t, i) => [t, this.shares[i] * 100]);
  }

  /** A history picked up from a save. */
  static from(samples: readonly (readonly [number, number])[]): WashHistory {
    const h = new WashHistory();
    for (const [t, p] of samples) h.record(t, p);
    return h;
  }

  /** The wash time by which `share` (0–1) of the cleaning was done. */
  timeAt(share: number): number {
    const n = this.shares.length;
    if (n === 0) return 0;
    if (share <= this.shares[0]) return this.times[0];
    for (let i = 1; i < n; i++) {
      if (share <= this.shares[i]) {
        const k = (share - this.shares[i - 1]) / (this.shares[i] - this.shares[i - 1]);
        return this.times[i - 1] + k * (this.times[i] - this.times[i - 1]);
      }
    }
    return this.times[n - 1];
  }
}

/** The end of the level: starts once when everything is clean, runs its phases, and resets for "Wash again". */
export class Finale {
  phase: FinalePhase = 'idle';
  /** Seconds into the current phase. */
  private time = 0;

  /** Starts the finale; false (and nothing changes) if it is already running. */
  start(): boolean {
    if (this.phase !== 'idle') return false;
    this.phase = 'gleam';
    this.time = 0;
    return true;
  }

  /** Moves the finale on by dt. While `hold` (the level still reacts: the pig shaking itself dry), the gleam waits. */
  update(dt: number, hold = false): void {
    if (this.phase === 'idle') return;
    this.time += dt;
    if (this.phase === 'gleam' && hold) this.time = Math.min(this.time, FINALE.gleam);
    if (this.phase === 'gleam' && this.time >= FINALE.gleam && !hold) {
      this.phase = 'rewind';
      this.time -= FINALE.gleam;
    }
    if (this.phase === 'rewind' && this.time >= FINALE.rewind) {
      this.phase = 'timelapse';
      this.time -= FINALE.rewind;
    }
    if (this.phase === 'timelapse' && this.time >= FINALE.timelapse) {
      this.phase = 'compare';
      this.time -= FINALE.timelapse;
    }
  }

  get active(): boolean {
    return this.phase !== 'idle';
  }

  /** 0–1 through the timelapse: 0 before it, 1 after it. */
  get timelapse(): number {
    if (this.phase === 'timelapse') return this.time / FINALE.timelapse;
    return this.phase === 'compare' ? 1 : 0;
  }

  /** The share of the cleaning the surfaces show done (0–1), or null when they show the dirt as it is. */
  get replay(): number | null {
    if (this.phase === 'rewind') return 1 - ease(Math.min(1, this.time / FINALE.rewind));
    return this.phase === 'timelapse' ? timelapseAt(this.timelapse).cleanBefore : null;
  }

  /** How far the table has turned on its own, in radians. */
  get spin(): number {
    return this.phase === 'timelapse' ? timelapseAt(this.timelapse).spin : 0;
  }

  get showCard(): boolean {
    return this.phase === 'compare' && this.time >= FINALE.cardAfter - 1e-9;
  }

  reset(): void {
    this.phase = 'idle';
    this.time = 0;
  }
}
