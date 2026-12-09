import { describe, expect, it } from 'vitest';
import { BestStars } from './stars';

/** A browser's localStorage, kept in a map. */
function memoryStorage(seed: Record<string, string> = {}): Pick<Storage, 'getItem' | 'setItem'> {
  const m = new Map(Object.entries(seed));
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
  };
}

describe('best stars', () => {
  it('has none for a level never finished', () => {
    expect(new BestStars(memoryStorage()).get('wall')).toBe(0);
  });

  it('keeps the best a level has earned: a worse wash never takes stars away', () => {
    const best = new BestStars(memoryStorage());
    expect(best.record('wall', 2)).toBe(true);
    expect(best.record('wall', 1)).toBe(false);
    expect(best.get('wall')).toBe(2);
    expect(best.record('wall', 3)).toBe(true);
    expect(best.get('wall')).toBe(3);
  });

  it('remembers them on the next visit', () => {
    const storage = memoryStorage();
    new BestStars(storage).record('wall', 2);
    expect(new BestStars(storage).get('wall')).toBe(2);
  });

  it('keeps each level apart', () => {
    const best = new BestStars(memoryStorage());
    best.record('wall', 3);
    best.record('pig', 1);
    expect(best.get('wall')).toBe(3);
    expect(best.get('pig')).toBe(1);
    expect(best.get('cottage')).toBe(0);
  });

  it('starts afresh from a damaged record', () => {
    const best = new BestStars(memoryStorage({ 'wash-game.stars': 'not json' }));
    expect(best.get('wall')).toBe(0);
    best.record('wall', 1);
    expect(best.get('wall')).toBe(1);
  });

  it('still works for the visit when the browser keeps nothing (private mode)', () => {
    const best = new BestStars(null);
    best.record('wall', 2);
    expect(best.get('wall')).toBe(2);
  });
});
