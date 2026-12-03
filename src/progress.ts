import { DataUtils } from 'three';

/** Mean of the red channel of half-float RGBA texels (as read back from the GPU). */
export function averageHalfR(buf: Uint16Array): number {
  const n = buf.length / 4;
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += DataUtils.fromHalfFloat(buf[i * 4]);
  return sum / n;
}

/** How clean, 0–100: the share of the starting dirt that is gone. */
export function cleanPercent(dirty: number, dirtyAtStart: number): number {
  if (dirtyAtStart <= 0) return 100;
  return Math.min(100, Math.max(0, (1 - dirty / dirtyAtStart) * 100));
}

/** The number on screen: whole percent, rounded down, except that the last half percent shows as 100. */
export function shownPercent(p: number): number {
  return p >= 99.5 ? 100 : Math.max(0, Math.floor(p));
}
