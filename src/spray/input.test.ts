import { describe, expect, it } from 'vitest';
import { SprayInput } from './input';

describe('SprayInput', () => {
  it('a tap toggles the spray on, the next tap turns it off', () => {
    const s = new SprayInput();
    s.pointerDown(0);
    s.pointerUp(120);
    expect(s.active).toBe(true);
    s.pointerDown(500);
    expect(s.active).toBe(true);
    s.pointerUp(600);
    expect(s.active).toBe(false);
  });

  it('a long press sprays only while held', () => {
    const s = new SprayInput();
    s.pointerDown(0);
    expect(s.active).toBe(true);
    s.pointerUp(900);
    expect(s.active).toBe(false);
  });

  it('Space sprays while held and leaves a toggle alone', () => {
    const s = new SprayInput();
    s.keyDown();
    expect(s.active).toBe(true);
    s.keyUp();
    expect(s.active).toBe(false);
    s.pointerDown(0);
    s.pointerUp(100);
    s.keyDown();
    s.keyUp();
    expect(s.active).toBe(true);
  });

  it('a long press while toggled on stops on release', () => {
    const s = new SprayInput();
    s.pointerDown(0);
    s.pointerUp(100);
    s.pointerDown(1000);
    s.pointerUp(2000);
    expect(s.active).toBe(false);
  });

  it('releases holds on blur', () => {
    const s = new SprayInput();
    s.pointerDown(0);
    s.cancel();
    expect(s.active).toBe(false);
    s.pointerUp(50);
    expect(s.active).toBe(false);
    s.pointerDown(100);
    s.pointerUp(150);
    s.keyDown();
    s.cancel();
    expect(s.active).toBe(false);
  });
});
