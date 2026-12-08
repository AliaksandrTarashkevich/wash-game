import * as THREE from 'three';

const deg = THREE.MathUtils.degToRad;

/** Camera limits around the turntable. */
export const VIEW = { distMin: 2.4, distMax: 6.2, elevMin: deg(4), elevMax: deg(32) };

/** Spin (rad/s) per pixel of horizontal swipe, and per pixel of right-button drag (rad). */
const SWIPE_SPIN = 0.025;
const DRAG_SPIN = 0.006;
/** Zoom per pixel of vertical swipe or wheel, and per pixel of pinch. */
const SWIPE_ZOOM = 0.0015;
const PINCH_ZOOM = 0.01;
/** Q/E turn speed (rad/s) and W/S tilt speed (rad/s). */
const KEY_SPIN = 1.0;
const KEY_TILT = 0.6;

/** Keeps a drag alive outside the element; a pointer that is already gone is fine to ignore. */
export function capture(el: HTMLElement, pointerId: number): void {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // The pointer was released before we could capture it.
  }
}

interface SafariGestureEvent extends Event {
  scale: number;
}

/**
 * Turning the table and moving the camera, built for the MacBook trackpad first:
 * two-finger swipe left/right turns, pinch or two-finger swipe up/down zooms.
 * With a mouse: right-button drag turns, the wheel zooms. Q/E turn, W/S tilt.
 * The table keeps spinning a little after a swipe and slows down, like a real one.
 */
export class TurntableControls {
  spin = 0;
  spinVel = 0;
  dist: number;
  elev: number;
  private readonly keys = new Set<string>();
  private dragX: number | null = null;
  private dragged = 0;
  private gesture: number | null = null;

  constructor(el: HTMLElement, init: { dist: number; elev: number }) {
    this.dist = init.dist;
    this.elev = init.elev;

    el.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    // Safari reports a pinch as gesture events with a scale, not as Ctrl+wheel.
    el.addEventListener('gesturestart', (e) => {
      e.preventDefault();
      this.gesture = this.dist;
    });
    el.addEventListener('gesturechange', (e) => {
      e.preventDefault();
      if (this.gesture !== null) this.dist = this.clampDist(this.gesture / Math.max(0.05, (e as SafariGestureEvent).scale));
    });
    el.addEventListener('gestureend', (e) => {
      e.preventDefault();
      this.gesture = null;
    });

    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 2) return;
      this.dragX = e.clientX;
      capture(el, e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      // With another mouse button held, the right button's press or release arrives as a move: follow e.buttons.
      if ((e.buttons & 2) === 0) {
        this.dragX = null;
        return;
      }
      if (this.dragX !== null) this.dragged += (e.clientX - this.dragX) * DRAG_SPIN;
      this.dragX = e.clientX;
    });
    const endDrag = (e: PointerEvent) => {
      if ((e.buttons & 2) === 0 || e.type === 'pointercancel') this.dragX = null;
    };
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);

    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (['KeyQ', 'KeyE', 'KeyW', 'KeyS'].includes(e.code)) this.keys.add(e.code);
    });
    // macOS sends no keyup for keys let go while Cmd is down, so Cmd coming up releases them all.
    window.addEventListener('keyup', (e) => {
      if (e.key === 'Meta') this.keys.clear();
      else this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.dragX = null;
    });
  }

  private clampDist(d: number): number {
    return THREE.MathUtils.clamp(d, VIEW.distMin, VIEW.distMax);
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
    const dx = e.deltaX * unit;
    const dy = e.deltaY * unit;
    if (e.ctrlKey) {
      // A pinch in Chrome, Edge and Firefox. Safari pinches arrive as gesture events instead.
      if (this.gesture === null) this.dist = this.clampDist(this.dist * Math.exp(dy * PINCH_ZOOM));
      return;
    }
    // Content follows the fingers: swiping left turns the front of the diorama to the left.
    this.spinVel -= dx * SWIPE_SPIN;
    this.dist = this.clampDist(this.dist * Math.exp(dy * SWIPE_ZOOM));
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const turn = (this.keys.has('KeyE') ? 1 : 0) - (this.keys.has('KeyQ') ? 1 : 0);
    if (turn !== 0) this.spinVel += (turn * KEY_SPIN - this.spinVel) * (1 - Math.exp(-dt * 6));
    const tilt = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    if (tilt !== 0) this.elev = THREE.MathUtils.clamp(this.elev + tilt * KEY_TILT * dt, VIEW.elevMin, VIEW.elevMax);
    if (this.dragX !== null || this.dragged !== 0) {
      // A right-button drag moves the table directly; letting go leaves it spinning at the drag's speed.
      this.spin += this.dragged;
      this.spinVel = this.dragged / dt;
      this.dragged = 0;
    } else {
      this.spin += this.spinVel * dt;
    }
    this.spinVel *= Math.pow(0.04, dt);
    // Below a crawl the table stops dead, so the picture comes to rest (0.06°/s is invisible).
    if (Math.abs(this.spinVel) < 1e-3) this.spinVel = 0;
  }

  /** Whether the view is moving: the table still turns, or a turn or tilt key is held. */
  get moving(): boolean {
    return this.spinVel !== 0 || this.dragged !== 0 || this.keys.size > 0;
  }
}
