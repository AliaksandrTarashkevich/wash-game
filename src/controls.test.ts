import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TurntableControls, VIEW } from './controls';

/** A pointer event as the browser sends it: `button` is the button that changed (-1 for a plain move). */
function pointer(type: string, init: { button?: number; buttons: number; clientX: number }): Event {
  return Object.assign(new Event(type), { button: -1, pointerId: 1, ...init });
}

describe('TurntableControls right-drag with mouse-button chords', () => {
  beforeAll(() => {
    vi.stubGlobal('window', Object.assign(new EventTarget(), { innerHeight: 800 }));
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  function setup() {
    const el = new EventTarget();
    const controls = new TurntableControls(el as HTMLElement, { dist: 3.6, elev: 0.2 });
    return { el, controls };
  }

  it('stops turning when the right button comes up while the left one is still down', () => {
    const { el, controls } = setup();
    el.dispatchEvent(pointer('pointerdown', { button: 2, buttons: 2, clientX: 100 }));
    el.dispatchEvent(pointer('pointermove', { button: 0, buttons: 3, clientX: 100 }));
    el.dispatchEvent(pointer('pointermove', { button: 2, buttons: 1, clientX: 100 }));
    el.dispatchEvent(pointer('pointermove', { buttons: 1, clientX: 300 }));
    el.dispatchEvent(pointer('pointerup', { button: 0, buttons: 0, clientX: 300 }));
    el.dispatchEvent(pointer('pointermove', { buttons: 0, clientX: 500 }));
    controls.update(1 / 60);
    expect(controls.spin).toBe(0);
  });

  it('lets go of Q/E/W/S when Cmd comes up: macOS drops their keyup while Cmd is held', () => {
    const { controls } = setup();
    window.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyE', key: 'e' }));
    window.dispatchEvent(Object.assign(new Event('keyup'), { code: 'MetaLeft', key: 'Meta' }));
    controls.update(1);
    expect(controls.spin).toBe(0);
  });

  it('turns with a right press that joins a held left button', () => {
    const { el, controls } = setup();
    el.dispatchEvent(pointer('pointerdown', { button: 0, buttons: 1, clientX: 100 }));
    el.dispatchEvent(pointer('pointermove', { button: 2, buttons: 3, clientX: 100 }));
    el.dispatchEvent(pointer('pointermove', { buttons: 3, clientX: 200 }));
    controls.update(1 / 60);
    expect(controls.spin).toBeCloseTo(0.6, 6);
  });

  it('comes to rest: a coasting turn stops dead below a crawl, and then nothing moves', () => {
    const { controls } = setup();
    expect(controls.moving).toBe(false);
    controls.spinVel = 1.5;
    expect(controls.moving).toBe(true);
    let t = 0;
    while (controls.moving && t < 10) {
      controls.update(1 / 60);
      t += 1 / 60;
    }
    expect(t).toBeLessThan(3);
    expect(controls.spinVel).toBe(0);
    const spin = controls.spin;
    controls.update(1);
    expect(controls.spin).toBe(spin);
  });

  it('moves while a turn or tilt key is held', () => {
    const { controls } = setup();
    window.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyW', key: 'w' }));
    expect(controls.moving).toBe(true);
    window.dispatchEvent(Object.assign(new Event('keyup'), { code: 'KeyW', key: 'w' }));
    expect(controls.moving).toBe(false);
  });
});


/** A wheel event as the browser sends it, `at` ms into the page's life. A trackpad swipe or pinch is one too. */
function wheel(at: number, init: { deltaX?: number; deltaY?: number; deltaMode?: number; ctrlKey?: boolean }): Event {
  const e = Object.assign(new Event('wheel', { cancelable: true }), { deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, ...init });
  Object.defineProperty(e, 'timeStamp', { value: at });
  return e;
}

/** Chrome and Safari on a Mac report a mouse wheel in whole steps of this many pixels. */
const MAC_WHEEL_STEP = 4.000244140625;

describe('TurntableControls two-finger swipes, pinches and the mouse wheel', () => {
  beforeAll(() => {
    vi.stubGlobal('window', Object.assign(new EventTarget(), { innerHeight: 800 }));
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  function setup() {
    const el = new EventTarget();
    const controls = new TurntableControls(el as HTMLElement, { dist: 3.6, elev: 0.2 });
    return { el, controls };
  }

  /** A trackpad swipe: small, uneven steps every 16 ms. With natural scrolling, fingers moving down scroll up (deltaY < 0). */
  function swipe(el: EventTarget, from: number, deltaY: number, n = 10): void {
    for (let i = 0; i < n; i++) el.dispatchEvent(wheel(from + i * 16, { deltaY }));
  }

  it('tilts the camera up to look from above when two fingers swipe down, without zooming', () => {
    const { el, controls } = setup();
    swipe(el, 1000, -6.5);
    expect(controls.elev).toBeGreaterThan(0.25);
    expect(controls.dist).toBe(3.6);
  });

  it('tilts the camera back down when two fingers swipe up', () => {
    const { el, controls } = setup();
    swipe(el, 1000, 6.5);
    expect(controls.elev).toBeLessThan(0.15);
    expect(controls.dist).toBe(3.6);
  });

  it('keeps the tilt within the view limits', () => {
    const { el, controls } = setup();
    swipe(el, 1000, -40.5, 30);
    expect(controls.elev).toBe(VIEW.elevMax);
    swipe(el, 3000, 40.5, 30);
    expect(controls.elev).toBe(VIEW.elevMin);
  });

  it('keeps tilting through a fast swipe whose steps grow big and whole', () => {
    const { el, controls } = setup();
    el.dispatchEvent(wheel(1000, { deltaY: -2.5 }));
    el.dispatchEvent(wheel(1016, { deltaY: -100 }));
    el.dispatchEvent(wheel(1032, { deltaY: -3 * MAC_WHEEL_STEP }));
    expect(controls.elev).toBeGreaterThan(0.3);
    expect(controls.dist).toBe(3.6);
  });

  it('turns the table when two fingers swipe sideways, without tilting', () => {
    const { el, controls } = setup();
    el.dispatchEvent(wheel(1000, { deltaX: 10 }));
    expect(controls.spinVel).toBeLessThan(0);
    expect(controls.elev).toBe(0.2);
    expect(controls.dist).toBe(3.6);
  });

  it('zooms with a pinch, which arrives as a wheel with Ctrl held, without tilting', () => {
    const { el, controls } = setup();
    el.dispatchEvent(wheel(1000, { deltaY: -5, ctrlKey: true }));
    expect(controls.dist).toBeLessThan(3.6);
    expect(controls.elev).toBe(0.2);
  });

  it('zooms with a mouse wheel on a Mac, which steps by 4.000244140625 px, without tilting', () => {
    const { el, controls } = setup();
    el.dispatchEvent(wheel(1000, { deltaY: 3 * MAC_WHEEL_STEP }));
    el.dispatchEvent(wheel(1050, { deltaY: MAC_WHEEL_STEP }));
    expect(controls.dist).toBeGreaterThan(3.6);
    expect(controls.elev).toBe(0.2);
  });

  it('zooms with a mouse wheel that counts lines, as in Firefox', () => {
    const { el, controls } = setup();
    el.dispatchEvent(wheel(1000, { deltaY: 3, deltaMode: 1 }));
    expect(controls.dist).toBeGreaterThan(3.6);
    expect(controls.elev).toBe(0.2);
  });

  it('zooms with a mouse wheel that clicks by a whole 100 px, as in Chrome on Windows', () => {
    const { el, controls } = setup();
    el.dispatchEvent(wheel(1000, { deltaY: -100 }));
    expect(controls.dist).toBeLessThan(3.6);
    expect(controls.elev).toBe(0.2);
  });

  it('tells the devices apart again after a pause: a trackpad swipe, then a mouse wheel', () => {
    const { el, controls } = setup();
    swipe(el, 1000, -3.5, 3);
    const elev = controls.elev;
    expect(elev).toBeGreaterThan(0.2);
    el.dispatchEvent(wheel(1600, { deltaY: MAC_WHEEL_STEP }));
    expect(controls.elev).toBe(elev);
    expect(controls.dist).toBeGreaterThan(3.6);
  });
});
