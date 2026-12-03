/** Mean of the red channel of RGBA float texels (as read back from the GPU). */
export function averageR(buf: Float32Array): number {
  const n = buf.length / 4;
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += buf[i * 4];
  return sum / n;
}

/** How clean, 0–100: the share of the starting dirt that is gone. */
export function cleanPercent(dirty: number, dirtyAtStart: number): number {
  if (dirtyAtStart <= 0) return 100;
  return Math.min(100, Math.max(0, (1 - dirty / dirtyAtStart) * 100));
}

/**
 * Turns readings of how much dirt shows into percent clean. The first good reading is the dirt the wall started with.
 * A reading of zero or NaN means the GPU readback failed (Firefox can't read half floats back), not a clean wall,
 * so it is skipped and the next reading tries again.
 */
export class CleanMeter {
  private start: number | null = null;

  /** Percent clean, or null when the reading is unusable or there is no starting reading yet. */
  read(dirty: number): number | null {
    if (!Number.isFinite(dirty)) return null;
    if (this.start === null) {
      if (dirty <= 0) return null;
      this.start = dirty;
    }
    return cleanPercent(dirty, this.start);
  }
}

/** The number on screen: whole percent, rounded down, except that the last half percent shows as 100. */
export function shownPercent(p: number): number {
  return p >= 99.5 ? 100 : Math.max(0, Math.floor(p));
}
