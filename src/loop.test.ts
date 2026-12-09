import { describe, expect, it } from 'vitest';
import { FrameLoop, FramePacer, restless, storedFps, storeFps, type Fps } from './loop';

/** A fake frame clock: the frames asked for run only when the test calls next(). */
function frameClock() {
  const queue: ((now: number) => void)[] = [];
  let now = 0;
  return {
    request: (cb: (now: number) => void) => {
      queue.push(cb);
    },
    get pending(): number {
      return queue.length;
    },
    /** Runs the frames asked for so far, `ms` later. */
    next(ms = 1000 / 60): void {
      now += ms;
      for (const cb of queue.splice(0)) cb(now);
    },
  };
}

describe('the frame loop', () => {
  it('runs frame after frame while something moves, then sleeps and asks for no more frames', () => {
    const clock = frameClock();
    let left = 3;
    const woke: boolean[] = [];
    const loop = new FrameLoop(clock.request, (_now, w) => {
      woke.push(w);
      return --left > 0;
    });
    loop.start();
    expect(clock.pending).toBe(1);
    for (let i = 0; i < 5; i++) clock.next();
    expect(woke).toEqual([true, false, false]);
    expect(loop.asleep).toBe(true);
    expect(clock.pending).toBe(0);
  });

  it('wakes on the next frame, once however many times it is woken', () => {
    const clock = frameClock();
    const woke: boolean[] = [];
    const loop = new FrameLoop(clock.request, (_now, w) => {
      woke.push(w);
      return false;
    });
    loop.start();
    clock.next();
    expect(loop.asleep).toBe(true);
    loop.wake();
    loop.wake();
    loop.wake();
    expect(loop.asleep).toBe(false);
    expect(clock.pending).toBe(1);
    clock.next();
    expect(woke).toEqual([true, true]);
    expect(loop.asleep).toBe(true);
  });

  it('keeps going when woken during a frame that would have slept', () => {
    const clock = frameClock();
    let frames = 0;
    const loop = new FrameLoop(clock.request, () => {
      frames++;
      if (frames === 1) loop.wake();
      return false;
    });
    loop.start();
    clock.next();
    expect(loop.asleep).toBe(false);
    clock.next();
    expect(frames).toBe(2);
    expect(loop.asleep).toBe(true);
  });

  it('waking a loop that runs asks for no extra frame', () => {
    const clock = frameClock();
    const loop = new FrameLoop(clock.request, () => true);
    loop.start();
    clock.next();
    loop.wake();
    expect(clock.pending).toBe(1);
  });

  it('names what still moves', () => {
    expect(restless({ spray: false, wet: true, turn: false, finale: true })).toEqual(['wet', 'finale']);
    expect(restless({ spray: false, wet: false })).toEqual([]);
  });
});

/** Ticks of a display's frame clock at `hz` for `ms`: what the pacer drew, the steps it took and what it told the governor. */
function pace(pacer: FramePacer, hz: number, ms: number, from = 0, jitter = 0) {
  const draws: number[] = [];
  const dts: number[] = [];
  const samples: number[] = [];
  for (let i = 1, n = Math.round((ms * hz) / 1000); i <= n; i++) {
    const now = from + i * (1000 / hz) + (i % 2 ? jitter : -jitter);
    const t = pacer.tick(now, false);
    if (t.draw) {
      draws.push(now);
      dts.push(t.dt);
    }
    if (t.sample !== null) samples.push(t.sample);
  }
  return { draws, dts, samples };
}

describe('the frame pacer', () => {
  it('at 60 draws every tick of a 60 Hz display, each a frame long', () => {
    const pacer = new FramePacer(60);
    pacer.tick(0, true);
    const { draws, dts, samples } = pace(pacer, 60, 1000);
    expect(draws.length).toBe(60);
    for (const dt of dts) expect(dt).toBeCloseTo(1 / 60, 6);
    expect(samples.length).toBe(60);
    for (const s of samples) expect(s).toBeCloseTo(1000 / 60, 6);
  });

  it('at 30 draws every other tick and steps twice as far, steady through a jittery clock', () => {
    const pacer = new FramePacer(30);
    pacer.tick(0, true);
    const { draws, dts } = pace(pacer, 60, 1000, 0, 1.5);
    expect(draws.length).toBe(30);
    for (const dt of dts) expect(dt).toBeGreaterThan(0.03);
    for (const dt of dts) expect(dt).toBeLessThan(0.037);
  });

  it('at 30 the governor sees how long a frame takes, as at 60: not the skipped tick', () => {
    const pacer = new FramePacer(30);
    pacer.tick(0, true);
    const { samples } = pace(pacer, 60, 1000);
    expect(samples.length).toBe(30);
    for (const s of samples) expect(s).toBeCloseTo(1000 / 60, 6);
  });

  it('keeps 30 and 60 on a 120 Hz display', () => {
    for (const fps of [30, 60] as Fps[]) {
      const pacer = new FramePacer(fps);
      pacer.tick(0, true);
      expect(pace(pacer, 120, 1000).draws.length).toBe(fps);
    }
  });

  it('draws at once when woken, a frame long, and tells the governor nothing of the sleep', () => {
    const pacer = new FramePacer(30);
    pacer.tick(0, true);
    pacer.tick(1000 / 60, false);
    const t = pacer.tick(5000, true);
    expect(t.draw).toBe(true);
    expect(t.dt).toBeCloseTo(1 / 30, 6);
    expect(t.sample).toBeNull();
    // The tick right after: a frame's time, and the governor hears of it.
    expect(pacer.tick(5000 + 1000 / 60, false).sample).toBeCloseTo(1000 / 60, 6);
  });

  it('switches from 30 to 60 on the next tick', () => {
    const pacer = new FramePacer(30);
    pacer.tick(0, true);
    expect(pacer.tick(1000 / 60, false).draw).toBe(false);
    pacer.fps = 60;
    expect(pacer.tick(2000 / 60 - 15, false).draw).toBe(true);
  });
});

describe('the frame rate kept between visits', () => {
  const memory = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };

  it('is 30 at first, and whatever F chose after that', () => {
    const storage = memory();
    expect(storedFps(storage)).toBe(30);
    storeFps(storage, 60);
    expect(storedFps(storage)).toBe(60);
    storeFps(storage, 30);
    expect(storedFps(storage)).toBe(30);
  });

  it('is 30 where the browser keeps nothing', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(storedFps(null)).toBe(30);
    expect(storedFps(broken)).toBe(30);
    expect(() => storeFps(broken, 60)).not.toThrow();
  });
});
