import { describe, expect, it } from 'vitest';
import { muteWhenAway } from './audio';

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
