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
