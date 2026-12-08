import { describe, expect, it } from 'vitest';
import { CHIME, chimeFrequency, muteWhenAway } from './audio';

type Update = { on: boolean; distance: number };

function setup() {
  const calls: Update[] = [];
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
  muteWhenAway({ update: (s: Update) => calls.push(s) }, win, doc);
  return { calls, win, doc };
}

describe('muteWhenAway', () => {
  it('silences the spray as soon as the window loses focus', () => {
    const { calls, win } = setup();
    win.dispatchEvent(new Event('blur'));
    expect(calls).toEqual([{ on: false, distance: 0 }]);
  });

  it('silences the spray when the tab is hidden, and leaves it alone when the tab comes back', () => {
    const { calls, doc } = setup();
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(calls).toEqual([{ on: false, distance: 0 }]);
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(calls).toHaveLength(1);
  });
});

describe('chimes', () => {
  it('climb a pentatonic scale from C5, an octave every five parts', () => {
    const hz = [0, 1, 2, 3, 4, 5, 12].map(chimeFrequency);
    const expected = [523.25, 587.33, 659.26, 783.99, 880.0, 1046.5, 2637.02];
    hz.forEach((f, i) => expect(f).toBeCloseTo(expected[i], 1));
  });

  it('stay under −6 dBFS even if every partial peaks together', () => {
    const sum = CHIME.partials.reduce((a, [, level]) => a + level, 0);
    expect(sum * CHIME.gain).toBeLessThan(0.5);
  });
});
