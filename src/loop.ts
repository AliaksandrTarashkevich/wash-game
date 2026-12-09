/**
 * The frame loop sleeps: it asks the browser for frames only while something on screen moves. When a frame says
 * nothing moves any more, no further frame is asked for, so a still picture costs nothing at all. wake() (any input or
 * event that may change the picture) asks for a frame again; the first frame after a sleep is told it woke, because
 * the time since the last frame is not a frame's length.
 */
export class FrameLoop {
  /** A frame is asked for or running. */
  private running = false;
  private inFrame = false;
  /** Woken during a frame: ask for the next one whatever the frame says. */
  private again = false;
  /** The next frame is the first after a sleep. */
  private woken = false;

  constructor(
    private readonly request: (cb: (now: number) => void) => void,
    /** One frame at `now` (ms); returns whether anything still moves. `woke`: the first frame after a sleep. */
    private readonly onFrame: (now: number, woke: boolean) => boolean,
  ) {}

  start(): void {
    this.wake();
  }

  /** Something may have changed the picture: draw a frame soon, and keep going while anything moves. */
  wake(): void {
    if (this.inFrame) {
      this.again = true;
      return;
    }
    if (this.running) return;
    this.running = true;
    this.woken = true;
    this.request(this.run);
  }

  /** No frame is asked for: the picture is still. */
  get asleep(): boolean {
    return !this.running;
  }

  private readonly run = (now: number): void => {
    const woke = this.woken;
    this.woken = false;
    this.again = false;
    this.inFrame = true;
    let more = false;
    try {
      more = this.onFrame(now, woke);
    } finally {
      // A frame that throws leaves the loop asleep, so the next wake() starts it again.
      this.inFrame = false;
      if (more || this.again) this.request(this.run);
      else this.running = false;
    }
  };
}

/** The names of the things that still move, from a list of what could. */
export function restless(reasons: Record<string, boolean>): string[] {
  return Object.keys(reasons).filter((k) => reasons[k]);
}

/** The frame rates F switches between. */
export type Fps = 30 | 60;
/** 30 at first: half the frames to draw, so a fanless laptop stays cool. The player's choice is kept under `key`. */
export const FPS = { initial: 30 as Fps, key: 'wash-game.fps' } as const;

/** The frame rate F chose last time, or 30; a browser that keeps nothing (or refuses) gets 30. */
export function storedFps(storage: Pick<Storage, 'getItem'> | null): Fps {
  try {
    return storage?.getItem(FPS.key) === '60' ? 60 : FPS.initial;
  } catch {
    return FPS.initial;
  }
}

/** Keeps the frame rate for the next visit, where the browser allows it. */
export function storeFps(storage: Pick<Storage, 'setItem'> | null, fps: Fps): void {
  try {
    storage?.setItem(FPS.key, String(fps));
  } catch {
    // Private browsing or storage turned off: the choice lasts this visit only.
  }
}

/** A tick draws once a frame's time has passed, less this much for the clock's jitter (ms). */
const SLACK_MS = 4;

/**
 * Paces drawing to 30 or 60 frames a second on any display (60 Hz, 120 Hz) by skipping ticks of its frame clock. A
 * drawn frame steps the time since the one before. The quality governor hears only the time from a drawn tick to the
 * next tick: how long a frame takes, as at 60 fps. So at 30 it still keeps frames fit for 60, and never reads the
 * skipped ticks as slow frames.
 */
export class FramePacer {
  private lastDraw = 0;
  private lastTick = 0;
  private drewLast = false;

  constructor(public fps: Fps) {}

  /**
   * A tick of the frame clock at `now` (ms); `woke`: the first after a sleep, which draws at once. Returns whether
   * to draw, the seconds to step if so, and the interval for the governor (or null).
   */
  tick(now: number, woke: boolean): { draw: boolean; dt: number; sample: number | null } {
    const sample = this.drewLast && !woke ? now - this.lastTick : null;
    this.lastTick = now;
    const since = now - this.lastDraw;
    const draw = woke || since >= 1000 / this.fps - SLACK_MS;
    this.drewLast = draw;
    if (!draw) return { draw, dt: 0, sample };
    this.lastDraw = now;
    return { draw, dt: woke ? 1 / this.fps : Math.min(0.05, since / 1000), sample };
  }
}
