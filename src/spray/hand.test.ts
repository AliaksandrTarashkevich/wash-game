import { describe, expect, it } from 'vitest';
import { AimDepth } from './hand';

const dt = 1 / 60;

describe('AimDepth', () => {
  it('takes the first depth as it comes', () => {
    expect(new AimDepth().next(dt, 3)).toBe(3);
  });

  it('crossing an edge, follows the new depth over a moment, not at once', () => {
    const depth = new AimDepth();
    depth.next(dt, 3);
    // The view passes from the fence to the house behind it, 2 m farther.
    const first = depth.next(dt, 5);
    expect(first).toBeGreaterThan(3.2);
    expect(first).toBeLessThan(4.5);
    // A tenth of a second in, most of the way there; in under a third of a second, there.
    let d = first;
    for (let i = 1; i < 6; i++) d = depth.next(dt, 5);
    expect(d).toBeGreaterThan(4.6);
    for (let i = 6; i < 18; i++) d = depth.next(dt, 5);
    expect(Math.abs(d - 5)).toBeLessThan(0.02);
  });

  it('after a reset, takes the next depth at once', () => {
    const depth = new AimDepth();
    depth.next(dt, 3);
    depth.reset();
    expect(depth.next(dt, 5)).toBe(5);
  });
});
