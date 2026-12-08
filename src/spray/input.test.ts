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

  it('a hold ends when the left button comes up while the right one is still down', () => {
    const s = new SprayInput();
    s.pointerDown(0);
    s.syncButtons(2, 900);
    expect(s.active).toBe(false);
  });

  it('a left press while the right button is held sprays until the left comes up', () => {
    const s = new SprayInput();
    s.syncButtons(3, 0);
    expect(s.active).toBe(true);
    s.syncButtons(2, 900);
    expect(s.active).toBe(false);
  });

  it('moving with no button down leaves a toggled spray on', () => {
    const s = new SprayInput();
    s.pointerDown(0);
    s.pointerUp(100);
    s.syncButtons(0, 500);
    expect(s.active).toBe(true);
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

  it('presses that start on the UI do not spray', () => {
    const s = new SprayInput();
    s.uiPress();
    // Dragged off the nozzle bar onto the game with the button still down.
    s.syncButtons(1, 100);
    expect(s.active).toBe(false);
    s.syncButtons(0, 300);
    expect(s.active).toBe(false);
    // The next press on the game works as usual.
    s.pointerDown(400);
    s.pointerUp(480);
    expect(s.active).toBe(true);
  });

  it('a lost UI release does not leave the next hold stuck on', () => {
    const s = new SprayInput();
    s.uiPress(); // released outside the window: no event reached us
    s.pointerDown(100);
    s.syncButtons(1, 200);
    expect(s.active).toBe(true);
    s.syncButtons(0, 900);
    expect(s.active).toBe(false);
  });
});
