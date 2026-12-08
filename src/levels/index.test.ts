import { describe, expect, it } from 'vitest';
import { LEVELS, levelFor } from './index';
import type { Level } from './level';

/** A level that is never built: these tests only pick levels. */
const stub = (id: string): Level => ({
  id,
  title: id,
  saveKey: id,
  photo: `${id}.png`,
  build: () => {
    throw new Error('not built in tests');
  },
});

describe('levels', () => {
  it('starts with the garden wall, which keeps the save it had before there were levels', () => {
    expect(LEVELS[0]).toMatchObject({ id: 'wall', title: 'Garden wall', saveKey: 'level1', photo: 'garden-wall.png' });
  });

  it('gives every level its own id and its own save', () => {
    expect(new Set(LEVELS.map((l) => l.id)).size).toBe(LEVELS.length);
    expect(new Set(LEVELS.map((l) => l.saveKey)).size).toBe(LEVELS.length);
  });

  it('plays the level the address names: ?level=<id>', () => {
    const a = stub('a');
    const b = stub('b');
    expect(levelFor('?level=b', [a, b])).toBe(b);
    expect(levelFor('?shot&level=b&mute', [a, b])).toBe(b);
  });

  it('plays the first level when the address names none, or one it does not know', () => {
    const a = stub('a');
    const b = stub('b');
    expect(levelFor('', [a, b])).toBe(a);
    expect(levelFor('?shot&mute', [a, b])).toBe(a);
    expect(levelFor('?level=nope', [a, b])).toBe(a);
  });
});
