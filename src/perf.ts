/** Ambient occlusion: N8AO's 'High' mode, its cheaper 'Medium' mode, or none. */
export type AoQuality = 'high' | 'medium' | 'off';

/** One rung of the quality ladder: how sharp the picture is and which effects run. */
export interface Quality {
  /** The canvas's pixel ratio. */
  ratio: number;
  ao: AoQuality;
  /** Tilt-shift blur on the near edge of the table. */
  edgeBlur: boolean;
  /** Glow on wet highlights. */
  bloom: boolean;
}

export interface Ladder {
  /** Best first. */
  levels: Quality[];
  /** The lowest rung while frames keep 30 fps; the rungs below it are for emergencies. */
  floor: number;
}

const NOTCH = 0.25;

/**
 * The quality ladder for a screen of density `dpr`, starting at pixel ratio `max`. Sharpness comes first: the effects
 * go before the resolution does (cheaper ambient occlusion, no ambient occlusion, no edge blur, no bloom), then the
 * ratio drops a notch at a time to 0.75 of the screen's density (1.5 on a 2× screen, never below 1). Two more notches,
 * down to half the density (not below 0.75), are kept for frames that fall under 30 fps.
 */
export function qualityLadder(max: number, dpr: number): Ladder {
  const floorRatio = Math.min(max, Math.max(1, 0.75 * dpr));
  const lastRatio = Math.min(floorRatio, Math.max(0.75, 0.5 * dpr));
  const levels: Quality[] = [
    { ratio: max, ao: 'high', edgeBlur: true, bloom: true },
    { ratio: max, ao: 'medium', edgeBlur: true, bloom: true },
    { ratio: max, ao: 'off', edgeBlur: true, bloom: true },
    { ratio: max, ao: 'off', edgeBlur: false, bloom: true },
    { ratio: max, ao: 'off', edgeBlur: false, bloom: false },
  ];
  const down = (from: number, to: number): void => {
    for (let r = from - NOTCH; r > to + 1e-6; r -= NOTCH) levels.push({ ratio: r, ao: 'off', edgeBlur: false, bloom: false });
    if (to < from - 1e-6) levels.push({ ratio: to, ao: 'off', edgeBlur: false, bloom: false });
  };
  down(max, floorRatio);
  const floor = levels.length - 1;
  down(floorRatio, lastRatio);
  return { levels, floor };
}

/** Frames slower than this (under 50 fps) call for a cut. */
const SLOW_MS = 20;
/** Steady 60 fps: a 60 Hz display never shows frames faster than 16.7 ms. */
const STEADY_MS = 17.5;
/** Frames this fast leave headroom on a fast display. */
const QUICK_MS = 12;
/** Under 30 fps: the only case for going below the floor. */
const COLLAPSE_MS = 1000 / 30;
/** What the first cut aims for. */
const TARGET_MS = 14;

/**
 * Rough per-pixel cost of each effect, relative to the scene with tone mapping and anti-aliasing, measured with
 * `?size` benchmarks of 2.6–5.4 million pixels on an Apple M4 (2026-12-08). Only the first cut uses it, to guess
 * how far down to go.
 */
const AO_COST: Record<AoQuality, number> = { high: 1.1, medium: 0.75, off: 0 };
const EDGE_BLUR_COST = 0.2;
const BLOOM_COST = 0.2;

/** Relative frame cost of a quality: the pixel count times what each pixel runs through. */
export function estimateCost(q: Quality): number {
  return q.ratio ** 2 * (1 + AO_COST[q.ao] + (q.edgeBlur ? EDGE_BLUR_COST : 0) + (q.bloom ? BLOOM_COST : 0));
}

/**
 * Keeps the frame rate up by walking a quality ladder (see `qualityLadder`). Feed it the time between frames; once a
 * second it may ask for another rung:
 * - Frames slower than 50 fps: down. The first cut aims straight for ~14 ms a frame, guessing each rung's cost; while
 *   it stays slow, one rung a second. It stops at the ladder's floor unless frames fall under 30 fps.
 * - A cut that doesn't make frames faster is undone: something else holds them back (a throttled tab, a busy CPU),
 *   so a blurrier picture would buy nothing. No more cuts until frames get slower than that.
 * - Frames at full speed: up a rung. A fast display shows its headroom as frames under 12 ms (three seconds of them).
 *   A 60 Hz display never gets past 16.7 ms, so after a few steady seconds it simply tries the next rung, goes back
 *   if that was too much, and then waits twice as long before trying again. Once a try holds, back to five seconds.
 * - While the stream is on, it only goes down: no tries, no climbing, and a cut that didn't help waits to be undone.
 *   The player is watching the wall then, and any change of rung changes the light (the effects fade, see
 *   qualityFade.ts, but they still fade). The seconds keep counting, so the climb comes once the stream is off.
 * The first two seconds (shaders compiling) and any second with a sudden long pause or frames under 2 fps (a hidden
 * or throttled tab) don't count.
 */
export class QualityGovernor {
  /** The current rung of the ladder. */
  level = 0;
  private readonly ladder: Ladder;
  private windowMs = 0;
  private frames = 0;
  private lastMs = 0;
  private paused = false;
  private windows = 0;
  private settle = 0;
  /** Slow seconds in a row, quick ones (under 12 ms) and steady ones (60 fps or better). */
  private slow = 0;
  private quick = 0;
  private steady = 0;
  /** Steady seconds before trying a better rung on a 60 Hz display. */
  private wait = 5;
  /** The last try at a better rung: the rung it left and when. */
  private tried: { from: number; at: number } | null = null;
  /** The last cut, until the next second shows whether it made frames faster. */
  private cut: { from: number; before: number } | null = null;
  /** Frame time at which a cut made no difference; no cuts while frames stay there. */
  private stuckAt: number | null = null;
  /** A cut that made no difference while the stream was on: the rung to go back to once it is off. */
  private restore: number | null = null;

  constructor(ladder: Ladder) {
    this.ladder = ladder;
  }

  get quality(): Quality {
    return this.ladder.levels[this.level];
  }

  /**
   * Milliseconds since the previous frame, and whether the stream is on. Returns the new quality when it should
   * change, else null.
   */
  frame(intervalMs: number, spraying = false): Quality | null {
    // A pause is one sudden long frame, or frames under 2 fps (a page throttled in the background). A GPU that
    // runs 2–5 fps on every frame still needs cuts.
    if (intervalMs > 500 || (intervalMs > 200 && intervalMs > 4 * this.lastMs)) this.paused = true;
    this.lastMs = intervalMs;
    this.windowMs += intervalMs;
    this.frames++;
    if (this.windowMs < 1000) return null;
    const avg = this.windowMs / this.frames;
    const paused = this.paused;
    this.windowMs = 0;
    this.frames = 0;
    this.paused = false;
    this.windows++;
    if (this.windows <= 2 || paused) {
      this.quick = 0;
      this.steady = 0;
      return null;
    }
    if (this.settle > 0) {
      this.settle--;
      return null;
    }
    const cut = this.cut;
    this.cut = null;
    if (cut && avg > cut.before * 0.9) {
      this.stuckAt = cut.before;
      this.slow = 0;
      if (spraying) {
        this.restore = cut.from;
        return null;
      }
      return this.set(cut.from);
    }
    // A useless cut kept while the stream was on is undone once it is off.
    if (this.restore !== null && !spraying) {
      const to = this.restore;
      this.restore = null;
      if (to < this.level) {
        this.slow = 0;
        return this.set(to);
      }
    }
    if (avg > SLOW_MS) {
      this.quick = 0;
      this.steady = 0;
      const tried = this.tried;
      this.tried = null;
      if (tried && this.windows - tried.at <= 3) {
        this.wait = Math.min(80, this.wait * 2);
        this.slow = 0;
        return this.set(tried.from);
      }
      if (this.stuckAt !== null && avg <= this.stuckAt * 1.1) return null;
      const next = this.cutTo(avg);
      if (next === null) return null;
      this.restore = null;
      this.cut = { from: this.level, before: avg };
      return this.set(next);
    }
    this.slow = 0;
    if (avg <= STEADY_MS) this.stuckAt = null;
    // A try that held: the GPU has room again, so the next try comes at the normal pace.
    if (this.tried && this.windows - this.tried.at > 3) {
      this.tried = null;
      this.wait = 5;
    }
    this.quick = avg < QUICK_MS ? this.quick + 1 : 0;
    this.steady = avg <= STEADY_MS ? this.steady + 1 : 0;
    if (this.level === 0 || spraying) return null;
    if (this.quick >= 3) return this.set(this.level - 1);
    if (this.steady >= this.wait) {
      this.tried = { from: this.level, at: this.windows };
      return this.set(this.level - 1);
    }
    return null;
  }

  /** The rung to cut to from frames of `avg` ms, or null to hold. */
  private cutTo(avg: number): number | null {
    const { levels, floor } = this.ladder;
    if (this.level < floor) {
      if (this.slow++ > 0) return this.level + 1;
      const now = estimateCost(levels[this.level]);
      let next = this.level + 1;
      while (next < floor && (avg * estimateCost(levels[next])) / now > TARGET_MS) next++;
      return next;
    }
    if (avg > COLLAPSE_MS && this.level < levels.length - 1) return this.level + 1;
    return null;
  }

  private set(level: number): Quality {
    this.level = level;
    this.settle = 1;
    this.quick = 0;
    this.steady = 0;
    return this.quality;
  }
}
