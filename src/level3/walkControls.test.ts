import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { LOOK, WalkControls } from './walkControls';

function key(type: 'keydown' | 'keyup', code: string, k = code): Event {
  return Object.assign(new Event(type), { code, key: k });
}

function wheel(init: { deltaX?: number; deltaY?: number; deltaMode?: number; ctrlKey?: boolean; timeStamp: number }): Event {
  const { timeStamp, ...rest } = init;
  const e = Object.assign(new Event('wheel'), { deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, ...rest });
  Object.defineProperty(e, 'timeStamp', { value: timeStamp });
  return e;
}

function pointer(type: string, init: { button?: number; buttons: number; clientX: number; clientY: number }): Event {
  return Object.assign(new Event(type), { button: -1, pointerId: 1, ...init });
}

describe('WalkControls', () => {
  beforeAll(() => {
    vi.stubGlobal('window', Object.assign(new EventTarget(), { innerHeight: 800 }));
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  function setup() {
    const el = Object.assign(new EventTarget(), { setPointerCapture() {} });
    return { el, controls: new WalkControls(el as unknown as HTMLElement) };
  }

  it('WASD and the arrows walk; opposite keys cancel', () => {
    const { controls } = setup();
    window.dispatchEvent(key('keydown', 'KeyW'));
    expect([controls.fwd, controls.side]).toEqual([1, 0]);
    window.dispatchEvent(key('keydown', 'KeyD'));
    expect([controls.fwd, controls.side]).toEqual([1, 1]);
    window.dispatchEvent(key('keydown', 'KeyS'));
    window.dispatchEvent(key('keyup', 'KeyD'));
    expect([controls.fwd, controls.side]).toEqual([0, 0]);
    window.dispatchEvent(key('keyup', 'KeyW'));
    window.dispatchEvent(key('keyup', 'KeyS'));
    window.dispatchEvent(key('keydown', 'ArrowLeft'));
    expect([controls.fwd, controls.side]).toEqual([0, -1]);
    window.dispatchEvent(key('keyup', 'ArrowLeft'));
  });

  it('hears nothing once disposed, and lets go of what was held: the level went back to the shelf', () => {
    const { el, controls } = setup();
    window.dispatchEvent(key('keydown', 'KeyW'));
    expect(controls.held).toBe(true);
    controls.dispose();
    expect(controls.held).toBe(false);
    window.dispatchEvent(key('keydown', 'KeyD'));
    el.dispatchEvent(wheel({ deltaX: 20, timeStamp: 1000 }));
    el.dispatchEvent(pointer('pointerdown', { button: 2, buttons: 2, clientX: 0, clientY: 0 }));
    el.dispatchEvent(pointer('pointermove', { buttons: 2, clientX: 40, clientY: 30 }));
    expect([controls.fwd, controls.side, controls.held]).toEqual([0, 0, false]);
    expect(controls.take(1 / 60)).toEqual({ yaw: 0, pitch: 0, zoom: 1 });
  });

  it('lets go of every key when Cmd comes up: macOS drops their keyup while Cmd is held', () => {
    const { controls } = setup();
    window.dispatchEvent(key('keydown', 'KeyW'));
    window.dispatchEvent(key('keyup', 'MetaLeft', 'Meta'));
    expect(controls.fwd).toBe(0);
  });

  it('a two-finger swipe turns the view the way the fingers go, as a mouse looks; a swipe down raises the camera; neither zooms', () => {
    const { el, controls } = setup();
    // Fingers going left on a Mac trackpad (natural scrolling) scroll right: deltaX > 0. The view turns left, as Q does.
    el.dispatchEvent(wheel({ deltaX: 12.5, timeStamp: 1000 }));
    el.dispatchEvent(wheel({ deltaX: 20.25, timeStamp: 1016 }));
    let look = controls.take(1 / 60);
    expect(look.yaw).toBeCloseTo(32.75 * LOOK.swipeYaw, 9);
    expect(look.pitch).toBe(0);
    expect(look.zoom).toBe(1);
    el.dispatchEvent(wheel({ deltaY: -10.5, timeStamp: 2000 }));
    look = controls.take(1 / 60);
    expect(look.pitch).toBeCloseTo(10.5 * LOOK.swipeTilt, 9);
    expect(look.yaw).toBe(0);
    expect(look.zoom).toBe(1);
  });

  it('a pinch zooms, and a mouse wheel zooms, without turning', () => {
    const { el, controls } = setup();
    el.dispatchEvent(wheel({ deltaY: 5, ctrlKey: true, timeStamp: 1000 }));
    let look = controls.take(1 / 60);
    expect(look.zoom).toBeCloseTo(Math.exp(5 * LOOK.pinch), 9);
    expect(look.yaw).toBe(0);
    expect(look.pitch).toBe(0);
    // A Mac mouse wheel steps by exactly 4.000244140625 px.
    el.dispatchEvent(wheel({ deltaY: 4.000244140625, timeStamp: 3000 }));
    look = controls.take(1 / 60);
    expect(look.zoom).toBeCloseTo(Math.exp(4.000244140625 * LOOK.wheel), 9);
    expect(look.pitch).toBe(0);
  });

  it('Q and E turn the view while held', () => {
    const { controls } = setup();
    window.dispatchEvent(key('keydown', 'KeyE'));
    expect(controls.take(0.5).yaw).toBeCloseTo(-0.5 * LOOK.keyYaw, 9);
    window.dispatchEvent(key('keyup', 'KeyE'));
    window.dispatchEvent(key('keydown', 'KeyQ'));
    expect(controls.take(0.5).yaw).toBeCloseTo(0.5 * LOOK.keyYaw, 9);
    window.dispatchEvent(key('keyup', 'KeyQ'));
    expect(controls.take(0.5).yaw).toBe(0);
  });

  it('a right-button drag turns the view the way the mouse goes and tilts as the swipe does', () => {
    const { el, controls } = setup();
    el.dispatchEvent(pointer('pointerdown', { button: 2, buttons: 2, clientX: 100, clientY: 100 }));
    // Dragging left turns the view left, as Q does. Dragging down raises the camera.
    el.dispatchEvent(pointer('pointermove', { buttons: 2, clientX: 60, clientY: 130 }));
    const look = controls.take(1 / 60);
    expect(look.yaw).toBeCloseTo(40 * LOOK.dragYaw, 9);
    expect(look.pitch).toBeCloseTo(30 * LOOK.dragTilt, 9);
    el.dispatchEvent(pointer('pointerup', { button: 2, buttons: 0, clientX: 60, clientY: 130 }));
    el.dispatchEvent(pointer('pointermove', { buttons: 0, clientX: 0, clientY: 0 }));
    expect(controls.take(1 / 60).yaw).toBe(0);
  });
});
