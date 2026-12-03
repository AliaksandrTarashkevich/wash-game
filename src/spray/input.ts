/** A press shorter than this is a click (a trackpad tap included) and toggles the spray. */
export const CLICK_MS = 280;

/**
 * When the spray is on. A click toggles it; a longer press sprays only while held;
 * holding Space sprays too and leaves the toggle alone. Times are in milliseconds.
 */
export class SprayInput {
  private latched = false;
  private latchedAtDown = false;
  private held = false;
  private downAt = 0;
  private space = false;

  pointerDown(ms: number): void {
    this.latchedAtDown = this.latched;
    this.held = true;
    this.downAt = ms;
  }

  pointerUp(ms: number): void {
    if (!this.held) return;
    this.held = false;
    this.latched = ms - this.downAt < CLICK_MS ? !this.latchedAtDown : false;
  }

  /**
   * Follows the left button through `e.buttons` (bit 1). With another mouse button held, a left press or
   * release arrives as a pointermove, and the last release as the other button's pointerup, so the bit is the truth.
   */
  syncButtons(buttons: number, ms: number): void {
    const left = (buttons & 1) !== 0;
    if (left && !this.held) this.pointerDown(ms);
    else if (!left) this.pointerUp(ms);
  }

  keyDown(): void {
    this.space = true;
  }

  keyUp(): void {
    this.space = false;
  }

  /** The window lost focus or the pointer was taken away: stop everything. */
  cancel(): void {
    this.held = false;
    this.space = false;
    this.latched = false;
  }

  get active(): boolean {
    return this.latched || this.held || this.space;
  }
}
