/**
 * How quickly the dirt comes off, tunable from the page's address so the feel can be compared by hand, e.g.
 * `?strip=0.25&moss=2&swipe=4`. strip: the 25° fan's upright strip, meters tall. mud, grime, moss: passes of the fan it
 * takes to clear a full layer. swipe: meters a second up to which a sweep still counts as a whole pass; at twice that
 * it counts for nothing. A value out of range is clamped; one that isn't a number keeps the default.
 */
export interface Feel {
  strip: number;
  mud: number;
  grime: number;
  moss: number;
  swipe: number;
}

export const FEEL_DEFAULT: Feel = { strip: 0.25, mud: 0.8, grime: 1, moss: 2, swipe: 4 };

const RANGE: Record<keyof Feel, [number, number]> = {
  strip: [0.05, 0.6],
  mud: [0.25, 6],
  grime: [0.25, 6],
  moss: [0.25, 8],
  swipe: [0.5, 20],
};

export function feelFrom(search: string): Feel {
  const params = new URLSearchParams(search);
  const feel = { ...FEEL_DEFAULT };
  for (const key of Object.keys(RANGE) as (keyof Feel)[]) {
    const raw = params.get(key);
    if (raw === null || raw.trim() === '') continue;
    const v = Number(raw);
    if (!Number.isFinite(v)) continue;
    const [lo, hi] = RANGE[key];
    feel[key] = Math.min(hi, Math.max(lo, v));
  }
  return feel;
}

/** This page's feel: the defaults, or what its address asks for. */
export const FEEL: Feel = feelFrom(typeof location === 'undefined' ? '' : location.search);
