/** Leftover dirt glows from 90% clean, so the last bits are easy to find; it fades in and out over `ease` seconds. */
export const GLOW = { from: 90, ease: 0.4 } as const;

/**
 * Whether the leftover dirt glows. It comes on by itself from 90%; G turns it on or off at any time, and from then on
 * the player's choice holds. The first time it comes on by itself, the game shows a one-line hint about it.
 */
export class GlowSwitch {
  /** The glow's strength now, 0–1, eased toward on or off. */
  value = 0;
  /** The player's choice once they press G; until then the percent decides. */
  private choice: boolean | null = null;
  /** The hint has shown, or the player already knows the key. */
  private hinted = false;

  /** Whether the glow is (or is fading) on at this percent clean (0–100). */
  on(percent: number): boolean {
    return this.choice ?? percent >= GLOW.from;
  }

  /** G: the other way from now, for good. */
  toggle(percent: number): void {
    this.choice = !this.on(percent);
    this.hinted = true;
  }

  /** Each frame: eases the glow; returns true once, the first time it comes on by itself, to show the hint. */
  update(percent: number, dt: number): boolean {
    const on = this.on(percent);
    this.value += ((on ? 1 : 0) - this.value) * (1 - Math.exp(-dt / GLOW.ease));
    if (!on || this.hinted) return false;
    this.hinted = true;
    return true;
  }
}
