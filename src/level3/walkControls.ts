import { capture } from '../controls';

/** How far the view moves per input, in radians (zoom: per pixel, as an exponent on the arm length). */
export const LOOK = {
  /** Per pixel of two-finger swipe, sideways and up or down. */
  swipeYaw: 0.004,
  swipeTilt: 0.003,
  /** Per pixel of right-button drag. */
  dragYaw: 0.006,
  dragTilt: 0.005,
  /** Q/E turn speed (rad/s). */
  keyYaw: 1.6,
  pinch: 0.01,
  wheel: 0.0015,
};

/** Chrome and Safari on a Mac report a mouse wheel in whole steps of this many pixels; a trackpad never does. */
const MAC_WHEEL_STEP = 4.000244140625;
/** A pause (ms) that ends a scroll: the next one may come from the other device. */
const SCROLL_PAUSE = 300;

/** What the keys and the trackpad do here, for the line of keys under the game (in place of the turntable's). */
export const WALK_HINT = 'WASD / arrows: walk · Q / E: turn · two fingers: swipe to turn and tilt, pinch to zoom';

const WALK_KEYS: Record<string, [number, number]> = {
  KeyW: [1, 0],
  ArrowUp: [1, 0],
  KeyS: [-1, 0],
  ArrowDown: [-1, 0],
  KeyD: [0, 1],
  ArrowRight: [0, 1],
  KeyA: [0, -1],
  ArrowLeft: [0, -1],
};

interface SafariGestureEvent extends Event {
  scale: number;
}

/**
 * Walking the cleaner, built for the MacBook trackpad first: WASD walks; a two-finger swipe sideways turns the view
 * the way the fingers go, up or down tilts it as on the turntable; pinch zooms. With a mouse: right-button drag turns
 * and tilts the same way, the wheel zooms. Q/E turn.
 */
export class WalkControls {
  private readonly keys = new Set<string>();
  private yaw = 0;
  private pitch = 0;
  private zoom = 1;
  private drag: { x: number; y: number } | null = null;
  private gestureScale: number | null = null;
  private wheelScroll = false;
  private scrollAt = -Infinity;
  /** Ends every listener at once (dispose). */
  private readonly off = new AbortController();

  constructor(el: HTMLElement) {
    const signal = this.off.signal;
    const listen = (t: EventTarget, type: string, fn: (e: Event) => void, opts: AddEventListenerOptions = {}) =>
      t.addEventListener(type, fn, { ...opts, signal });
    listen(el, 'wheel', (e) => this.onWheel(e as WheelEvent), { passive: false });
    listen(el, 'gesturestart', (e) => {
      e.preventDefault();
      this.gestureScale = 1;
    });
    listen(el, 'gesturechange', (e) => {
      e.preventDefault();
      const s = Math.max(0.05, (e as SafariGestureEvent).scale);
      if (this.gestureScale !== null) this.zoom *= this.gestureScale / s;
      this.gestureScale = s;
    });
    listen(el, 'gestureend', (e) => {
      e.preventDefault();
      this.gestureScale = null;
    });
    listen(el, 'contextmenu', (e) => e.preventDefault());
    listen(el, 'pointerdown', (e) => {
      const p = e as PointerEvent;
      if (p.button !== 2) return;
      this.drag = { x: p.clientX, y: p.clientY };
      capture(el, p.pointerId);
    });
    listen(el, 'pointermove', (e) => {
      const p = e as PointerEvent;
      // With another button held, the right button's press or release arrives as a move: follow `buttons`.
      if ((p.buttons & 2) === 0) {
        this.drag = null;
        return;
      }
      if (this.drag) {
        // Turns the way the mouse goes, as the swipe does.
        this.yaw -= (p.clientX - this.drag.x) * LOOK.dragYaw;
        this.pitch += (p.clientY - this.drag.y) * LOOK.dragTilt;
      }
      this.drag = { x: p.clientX, y: p.clientY };
    });
    const endDrag = (e: Event) => {
      if (((e as PointerEvent).buttons & 2) === 0 || e.type === 'pointercancel') this.drag = null;
    };
    listen(el, 'pointerup', endDrag);
    listen(el, 'pointercancel', endDrag);

    listen(window, 'keydown', (e) => {
      const k = e as KeyboardEvent;
      if (k.metaKey || k.ctrlKey || k.altKey) return;
      if (k.code in WALK_KEYS || k.code === 'KeyQ' || k.code === 'KeyE') this.keys.add(k.code);
    });
    // macOS sends no keyup for keys let go while Cmd is down, so Cmd coming up releases them all.
    listen(window, 'keyup', (e) => {
      const k = e as KeyboardEvent;
      if (k.key === 'Meta') this.keys.clear();
      else this.keys.delete(k.code);
    });
    listen(window, 'blur', () => {
      this.keys.clear();
      this.drag = null;
    });
  }

  /** Stops listening and lets go of everything held: the level went back to the shelf. */
  dispose(): void {
    this.off.abort();
    this.keys.clear();
    this.drag = null;
    this.gestureScale = null;
    this.yaw = 0;
    this.pitch = 0;
    this.zoom = 1;
  }

  /** +1 walking away from the camera (W), -1 toward it (S). */
  get fwd(): number {
    return this.sum(0);
  }

  /** +1 to the right of the screen (D), -1 to the left (A). */
  get side(): number {
    return this.sum(1);
  }

  /** Whether a walking or turning key is held. */
  get held(): boolean {
    return this.keys.size > 0;
  }

  /** The view's change since the last call: yaw and pitch to add (rad), and a factor for the arm length. */
  take(dt: number): { yaw: number; pitch: number; zoom: number } {
    const turn = (this.keys.has('KeyQ') ? 1 : 0) - (this.keys.has('KeyE') ? 1 : 0);
    const out = { yaw: this.yaw + turn * LOOK.keyYaw * Math.max(dt, 0), pitch: this.pitch, zoom: this.zoom };
    this.yaw = 0;
    this.pitch = 0;
    this.zoom = 1;
    return out;
  }

  private sum(axis: 0 | 1): number {
    let s = 0;
    for (const k of this.keys) s += WALK_KEYS[k]?.[axis] ?? 0;
    return Math.max(-1, Math.min(1, s));
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
    const dx = e.deltaX * unit;
    const dy = e.deltaY * unit;
    if (e.ctrlKey) {
      // A pinch in Chrome, Edge and Firefox. Safari pinches arrive as gesture events instead.
      if (this.gestureScale === null) this.zoom *= Math.exp(dy * LOOK.pinch);
      return;
    }
    if (this.fromWheel(e)) {
      this.zoom *= Math.exp(dy * LOOK.wheel);
      return;
    }
    // Sideways the view turns the way the fingers go, as a mouse looks around: fingers going left (deltaX > 0 with
    // natural scrolling) turn it left, as Q does. The turntable's way, the garden following the fingers, felt
    // backwards when walking. Up and down the two agree: swiping down raises the camera to look from above.
    this.yaw += dx * LOOK.swipeYaw;
    this.pitch -= dy * LOOK.swipeTilt;
  }

  /**
   * Browsers don't say whether a scroll comes from a mouse wheel or a trackpad, so guess from the first event of
   * each scroll and keep the guess until it pauses (the same guess as the turntable's, src/controls.ts).
   */
  private fromWheel(e: WheelEvent): boolean {
    if (e.deltaX === 0 && e.deltaY === 0) return this.wheelScroll;
    if (e.timeStamp - this.scrollAt > SCROLL_PAUSE) {
      const dy = Math.abs(e.deltaY);
      this.wheelScroll = e.deltaMode !== 0 || (e.deltaX === 0 && (dy % MAC_WHEEL_STEP === 0 || (Number.isInteger(dy) && dy >= 50)));
    }
    this.scrollAt = e.timeStamp;
    return this.wheelScroll;
  }
}
