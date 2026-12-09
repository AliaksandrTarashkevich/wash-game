import { describe, expect, it } from 'vitest';
import { Sequence, type SequenceTiming, type StageEvent } from './sequence';

const T: SequenceTiming = { inFor: 1, outFor: 1, backFor: 0.5, rest: 0.5, overlap: 0.5, stagger: 0.1 };

/** Runs the clock in small steps and collects what happened. */
function run(s: Sequence, seconds: number, dt = 0.01): StageEvent[] {
  const out: StageEvent[] = [];
  for (let t = 0; t < seconds - 1e-9; t += dt) out.push(...s.update(dt));
  return out;
}

describe('a sequence of things washed one at a time', () => {
  it('starts with the first in play and the rest waiting', () => {
    const s = new Sequence(3, T);
    expect(s.stage).toEqual(['play', 'waiting', 'waiting']);
    expect(s.current).toBe(0);
    expect(s.playing).toBe(0);
    expect(s.moving).toBe(false);
  });

  it('rests a clean thing, sends it out, and brings the next in halfway through', () => {
    const s = new Sequence(3, T);
    s.done(0);
    expect(s.stage[0]).toBe('clean');
    expect(s.playing).toBeNull();
    const events = run(s, 0.5 + 0.5 + 0.02);
    expect(events).toContainEqual({ item: 0, from: 'clean', to: 'out' });
    expect(events).toContainEqual({ item: 1, from: 'waiting', to: 'in' });
    expect(s.stage[0]).toBe('out');
    expect(s.stage[1]).toBe('in');
    run(s, 1.0);
    expect(s.stage).toEqual(['away', 'play', 'waiting']);
    expect(s.playing).toBe(1);
  });

  it('ignores a thing done that is not in play', () => {
    const s = new Sequence(2, T);
    s.done(1);
    expect(s.stage).toEqual(['play', 'waiting']);
  });

  it('is finished once the last is put away, and stops moving', () => {
    const s = new Sequence(2, T);
    s.done(0);
    run(s, 2.5);
    s.done(1);
    expect(s.finished).toBe(false);
    run(s, 2);
    expect(s.finished).toBe(true);
    expect(s.moving).toBe(false);
    expect(s.current).toBeNull();
  });

  it('puts a saved game back with no flights', () => {
    const s = new Sequence(4, T);
    s.restore([0, 1]);
    expect(s.stage).toEqual(['away', 'away', 'play', 'waiting']);
    expect(s.moving).toBe(false);
    s.restore([0, 1, 2, 3]);
    expect(s.finished).toBe(true);
  });

  it('flies everything back to the pile one after another, then brings the first in', () => {
    const s = new Sequence(3, T);
    s.finish();
    const events = s.reset();
    expect(events.map((e) => e.to)).toEqual(['back', 'back', 'back']);
    expect(s.time).toEqual([0, -0.1, -0.2]);
    expect(s.progress(2)).toBe(0);
    run(s, 0.5 + 0.2 + 0.02);
    expect(s.stage[0]).toBe('in');
    expect(s.stage.slice(1)).toEqual(['waiting', 'waiting']);
    run(s, 1);
    expect(s.stage).toEqual(['play', 'waiting', 'waiting']);
  });

  it('measures each flight from 0 to 1', () => {
    const s = new Sequence(2, T);
    s.done(0);
    run(s, 0.5 + 0.25);
    expect(s.progress(0)).toBeCloseTo(0.25, 1);
    expect(s.progress(1)).toBe(1);
  });
});
