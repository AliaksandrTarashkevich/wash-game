/** Small seeded random generator, so every run builds the same diorama. */
export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Cheap smooth 1D noise in [0, 1]. */
export function wave1(x: number): number {
  return 0.5 + 0.25 * Math.sin(x * 1.7) + 0.15 * Math.sin(x * 4.3 + 1.0) + 0.1 * Math.sin(x * 9.1 + 2.0);
}
