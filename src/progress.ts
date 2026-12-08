/**
 * The share of counted texels that show dirt, from the per-block readout of the dirt mask ([dirty, counted, …] per
 * block). NaN when nothing counts: a failed readback returns zeros. For dev checks; the game counts per part.
 */
export function dirtShare(stats: Float32Array): number {
  let dirty = 0;
  let counted = 0;
  for (let i = 0; i < stats.length; i += 4) {
    dirty += stats[i];
    counted += stats[i + 1];
  }
  return counted > 0 ? dirty / counted : NaN;
}

/** The number on screen: whole percent, rounded down. 100 only for 100: the parts snap clean, so it gets there. */
export function shownPercent(p: number): number {
  return Math.min(100, Math.max(0, Math.floor(p)));
}
