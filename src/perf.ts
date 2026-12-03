/**
 * Keeps the frame rate up by choosing the render resolution (the canvas's pixel ratio).
 * Feed it the time between frames; once a second it may ask for a lower ratio (frames slower than
 * 50 fps) or, on fast displays, a higher one again (three seconds faster than ~83 fps).
 * The first two seconds (shaders compiling) and any second with a long pause (hidden tab) don't count.
 */
export class ResolutionGovernor {
  ratio: number;
  private readonly max: number;
  private readonly min: number;
  private readonly step: number;
  private windowMs = 0;
  private frames = 0;
  private paused = false;
  private windows = 0;
  private fastStreak = 0;
  private settle = 0;

  constructor(max: number, min = 0.75, step = 0.25) {
    this.max = max;
    this.min = Math.min(min, max);
    this.step = step;
    this.ratio = max;
  }

  /** Milliseconds since the previous frame. Returns a new pixel ratio when it should change, else null. */
  frame(intervalMs: number): number | null {
    if (intervalMs > 200) this.paused = true;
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
      this.fastStreak = 0;
      return null;
    }
    if (this.settle > 0) {
      this.settle--;
      return null;
    }
    if (avg > 20 && this.ratio > this.min) return this.set(Math.max(this.min, this.ratio - this.step));
    if (avg < 12) {
      if (++this.fastStreak >= 3 && this.ratio < this.max) return this.set(Math.min(this.max, this.ratio + this.step));
    } else {
      this.fastStreak = 0;
    }
    return null;
  }

  private set(r: number): number {
    this.ratio = r;
    this.settle = 1;
    this.fastStreak = 0;
    return r;
  }
}
