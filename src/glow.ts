/** Leftover dirt glows from 90% clean, so the last bits are easy to find; it fades in and out over `ease` seconds. */
export const GLOW = { from: 90, ease: 0.4 } as const;

/** The glow breathes about every 2.6 s (`rate`, rad/s) in play; at rest it settles to a steady glow over `fade` seconds. */
export const BREATH = { rate: 2.4, fade: 1.5 } as const;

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
    const to = on ? 1 : 0;
    this.value += (to - this.value) * (1 - Math.exp(-dt / GLOW.ease));
    // The last thousandth is invisible: land on it, so the picture comes to rest.
    if (Math.abs(to - this.value) < 1e-3) this.value = to;
    if (!on || this.hinted) return false;
    this.hinted = true;
    return true;
  }

  /** Whether the glow is still fading in or out at this percent clean. */
  easing(percent: number): boolean {
    return this.value !== (this.on(percent) ? 1 : 0);
  }
}

/**
 * The glow's slow breathing. In play it pulses; once nothing else moves it settles to the middle of its pulse over
 * BREATH.fade seconds, so the picture comes to rest and the game can stop drawing. It breathes again in play.
 */
export class Breath {
  /** How deep the pulse is now, 0–1. */
  amp = 1;

  /** The pulse at `t` seconds of game time, -amp…amp. */
  at(t: number): number {
    return this.amp === 0 ? 0 : Math.sin(t * BREATH.rate) * this.amp;
  }

  /** Each frame: deeper in play, shallower once everything else rests. */
  update(dt: number, resting: boolean): void {
    const step = dt / BREATH.fade;
    this.amp = resting ? Math.max(0, this.amp - step) : Math.min(1, this.amp + step);
  }

  get moving(): boolean {
    return this.amp > 0;
  }
}
