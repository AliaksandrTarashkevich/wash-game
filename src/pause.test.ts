import { describe, expect, it } from 'vitest';
import { SoundSwitch, escapeAction } from './pause';

/** A browser's localStorage, kept in a map. */
function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
  };
}

describe('what Esc does', () => {
  it('pauses a wash at the table, and resumes it', () => {
    expect(escapeAction({ mode: 'play', paused: false, finale: false })).toBe('pause');
    expect(escapeAction({ mode: 'play', paused: true, finale: false })).toBe('resume');
  });

  it('puts the diorama on the shelf from the end card, as before', () => {
    expect(escapeAction({ mode: 'play', paused: false, finale: true })).toBe('shelf');
  });

  it('does nothing on the shelf or while a diorama flies', () => {
    for (const mode of ['shelf', 'toPlay', 'toShelf'] as const) expect(escapeAction({ mode, paused: false, finale: false })).toBeNull();
  });
});

describe('the sound switch in the pause menu', () => {
  it('starts on', () => {
    expect(new SoundSwitch(memoryStorage()).on).toBe(true);
  });

  it('stays off on the next visit once turned off', () => {
    const storage = memoryStorage();
    new SoundSwitch(storage).set(false);
    expect(new SoundSwitch(storage).on).toBe(false);
    const again = new SoundSwitch(storage);
    again.set(true);
    expect(new SoundSwitch(storage).on).toBe(true);
  });

  it('still switches for the visit when the browser keeps nothing', () => {
    const s = new SoundSwitch(null);
    s.set(false);
    expect(s.on).toBe(false);
  });

  it('still switches when the browser refuses to write', () => {
    const s = new SoundSwitch({
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    });
    s.set(false);
    expect(s.on).toBe(false);
  });
});
