import { describe, expect, it } from 'vitest';
import { WALK_HINT } from './level3/walkControls';
import { TURNTABLE_KEYS, isGesture, keyLine, parseKeys } from './keyLine';

describe('the line of keys, read from its text', () => {
  it('splits it into chips: the keys, then what they do', () => {
    expect(parseKeys('Q / E: turn · W / S: tilt')).toEqual([
      { keys: ['Q', 'E'], label: 'turn' },
      { keys: ['W', 'S'], label: 'tilt' },
    ]);
  });

  it('keeps a slash inside what the keys do', () => {
    expect(parseKeys('Click: spray on / off')).toEqual([{ keys: ['Click'], label: 'spray on / off' }]);
  });

  it("reads a walk level's own keys", () => {
    expect(parseKeys(WALK_HINT).slice(0, 2)).toEqual([
      { keys: ['WASD', 'arrows'], label: 'walk' },
      { keys: ['Q', 'E'], label: 'turn' },
    ]);
  });

  it('shows words without keys as they are', () => {
    expect(parseKeys('more soon')).toEqual([{ keys: [], label: 'more soon' }]);
  });
});

describe('the line of keys at the table', () => {
  const line = keyLine(TURNTABLE_KEYS, 30);

  it('starts with the spray and the nozzles', () => {
    expect(line.slice(0, 3)).toEqual([
      { keys: ['Click'], label: 'spray on / off' },
      { keys: ['Space'], label: 'hold to spray' },
      { keys: ['1', '2'], label: 'nozzle' },
    ]);
  });

  it("then how you turn and look: the turntable's, or a walk level's", () => {
    expect(line.map((c) => c.label)).toContain('tilt');
    expect(keyLine(WALK_HINT, 30).map((c) => c.label)).toContain('walk');
    expect(keyLine(WALK_HINT, 30).map((c) => c.label)).not.toContain('tilt');
  });

  it('shows the frame rate, which F switches', () => {
    expect(line).toContainEqual({ keys: ['F'], label: '30 fps' });
    expect(keyLine(TURNTABLE_KEYS, 60)).toContainEqual({ keys: ['F'], label: '60 fps' });
  });

  it('ends its keys with Esc, which pauses now', () => {
    expect(line.at(-2)).toEqual({ keys: ['Esc'], label: 'pause' });
    expect(line.map((c) => c.label)).not.toContain('shelf');
  });

  it('puts the gestures after the keys', () => {
    expect(line.at(-1)).toEqual({ keys: ['two fingers'], label: 'swipe to turn and tilt, pinch to zoom' });
    expect(keyLine(WALK_HINT, 30).at(-1)?.keys).toEqual(['two fingers']);
  });
});

describe('a key cap or a gesture', () => {
  it('draws a key as a cap and "two fingers" as words', () => {
    expect(isGesture('Q')).toBe(false);
    expect(isGesture('Space')).toBe(false);
    expect(isGesture('two fingers')).toBe(true);
  });
});
