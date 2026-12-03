/**
 * Keeps the frame rate up by choosing the render resolution (the canvas's pixel ratio).
 * Feed it the time between frames; once a second it may ask for a different ratio:
 * - Frames slower than 50 fps: down. The first step aims straight for ~14 ms a frame (frame time follows the
 *   pixel count, so the ratio scales with the square root); while it stays slow, further steps are a notch each.
 * - Frames at full speed: up a notch. A fast display shows its headroom as frames under 12 ms (three seconds
 *   of them). A 60 Hz display never gets past 16.7 ms, so after a few steady seconds it simply tries the next
 *   ratio, goes back if that was too much, and then waits twice as long before trying again.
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
  private settle = 0;
  /** Slow seconds in a row, quick ones (under 12 ms) and steady ones (60 fps or better). */
  private slow = 0;
  private quick = 0;
  private steady = 0;
  /** Steady seconds before trying a higher ratio on a 60 Hz display. */
  private wait = 5;
  /** The last such try: the ratio it left and when. */
  private tried: { from: number; at: number } | null = null;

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
      this.quick = 0;
      this.steady = 0;
      return null;
    }
    if (this.settle > 0) {
      this.settle--;
      return null;
    }
    if (avg > 20) {
      this.quick = 0;
      this.steady = 0;
      const tried = this.tried;
      this.tried = null;
      if (tried && this.windows - tried.at <= 3) {
        this.wait = Math.min(80, this.wait * 2);
        this.slow = 0;
        return this.set(tried.from);
      }
      if (this.ratio <= this.min) return null;
      const notch = this.ratio - this.step;
      const next = this.slow++ === 0 ? Math.min(notch, this.ratio * Math.sqrt(14 / avg)) : notch;
      return this.set(Math.max(this.min, next));
    }
    this.slow = 0;
    this.quick = avg < 12 ? this.quick + 1 : 0;
    this.steady = avg <= 17.5 ? this.steady + 1 : 0;
    if (this.ratio >= this.max) return null;
    if (this.quick >= 3) return this.set(Math.min(this.max, this.ratio + this.step));
    if (this.steady >= this.wait) {
      this.tried = { from: this.ratio, at: this.windows };
      return this.set(Math.min(this.max, this.ratio + this.step));
    }
    return null;
  }

  private set(r: number): number {
    this.ratio = r;
    this.settle = 1;
    this.quick = 0;
    this.steady = 0;
    return r;
  }
}
