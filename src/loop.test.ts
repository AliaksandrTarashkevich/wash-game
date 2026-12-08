import { describe, expect, it } from 'vitest';
import { FrameLoop, restless } from './loop';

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
