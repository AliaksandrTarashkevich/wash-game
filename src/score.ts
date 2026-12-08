/**
 * Points: perCm2 for every square centimeter of dirt washed off (each layer counts), times the combo; partBonus for
 * every part that comes clean. The combo climbs one step every comboEvery seconds of washing without a break, up to
 * maxCombo; after decayAfter seconds with nothing coming off it drifts down a step every decayEvery seconds. Nothing
 * is ever taken away from the points.
 */
export const POINTS = { perCm2: 3, partBonus: 250, comboEvery: 5, decayAfter: 1.5, decayEvery: 3, maxCombo: 5 };
/** Stars: one for finishing; two and three for scores this many times the level's base (all its dirt at ×1). */
export const STARS = { two: 2.2, three: 3.4 };

/** A level's base: the points for washing off all its dirt (`startCm2`) at ×1, and every part's bonus. */
export function levelBase(startCm2: number, parts: number): number {
  return startCm2 * POINTS.perCm2 + parts * POINTS.partBonus;
}

export class Score {
  private total = 0;
  /** The combo as a smooth level, 1 to maxCombo: its whole part is the multiplier, the rest fills the ring. */
  private level = 1;
  private idle = 0;

  /** One reading: `removedCm2` of dirt came off over the last `dt` seconds. */
  add(removedCm2: number, dt: number): void {
    if (removedCm2 > 0) {
      this.total += removedCm2 * POINTS.perCm2 * this.combo;
      this.idle = 0;
      this.level = Math.min(POINTS.maxCombo, this.level + dt / POINTS.comboEvery);
      return;
    }
    const before = this.idle;
    this.idle += dt;
    const drift = this.idle - Math.max(before, POINTS.decayAfter);
    if (drift > 0) this.level = Math.max(1, this.level - drift / POINTS.decayEvery);
  }

  partDone(): void {
    this.total += POINTS.partBonus;
  }

  get points(): number {
    return Math.floor(this.total);
  }

  get combo(): number {
    return Math.min(POINTS.maxCombo, Math.floor(this.level + 1e-6));
  }

  /** The combo is above ×1, so it still drifts down with every reading. */
  get draining(): boolean {
    return this.level > 1;
  }

  /** 0–1 of the way to the next step; full at the top. */
  get comboFill(): number {
    return this.combo >= POINTS.maxCombo ? 1 : Math.max(0, this.level - this.combo);
  }

  /** What a save keeps: the points as counted, and the combo's level. */
  get state(): { total: number; level: number } {
    return { total: this.total, level: this.level };
  }

  /** Picks up a saved score; the combo starts its rest from now. */
  restore(state: { total: number; level: number }): void {
    this.total = Math.max(0, state.total);
    this.level = Math.min(POINTS.maxCombo, Math.max(1, state.level));
    this.idle = 0;
  }

  /** `base`: the level's points with every bit of dirt washed off at ×1. */
  stars(base: number): 1 | 2 | 3 {
    return this.total >= STARS.three * base ? 3 : this.total >= STARS.two * base ? 2 : 1;
  }
}
