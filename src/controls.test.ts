import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TurntableControls } from './controls';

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

