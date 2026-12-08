import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ATLAS, layoutAtlas, type Frame } from './dirt/atlas';
import { PartTracker, SNAP, blockArea, blockParts } from './parts';

describe('blocks of the atlas', () => {
  // One frame with only its front face (axis 4): 0.2 × 0.1 m at 1 cm texels. With the gutter that is 24 × 14 texels,
  // rounded up to 32 × 16: two blocks side by side in the atlas's bottom-left corner.
  const box: Frame = { id: 0, name: 'box', min: new THREE.Vector3(0, 0, 0), max: new THREE.Vector3(0.2, 0.1, 0.05), texel: 0.01, axes: [4], topMin: 1 };
  const patches = layoutAtlas([box]);
  const blocks = (ATLAS.W / ATLAS.block) * (ATLAS.H / ATLAS.block);

  it('gives each block of a patch the part the level puts at its centre, and blocks outside every patch none', () => {
    const seen: Frame[] = [];
    const parts = blockParts([box], patches, (frame, patch, u) => {
      seen.push(frame);
      expect(patch).toBe(patches[0]);
      return u < 0.5 ? 3 : 7;
    });
    expect(parts.length).toBe(blocks);
    expect([parts[0], parts[1]]).toEqual([3, 7]);
    expect(parts.filter((p) => p === -1).length).toBe(blocks - 2);
    expect(seen).toEqual([box, box]);
  });

  it('weighs each block by the square meters of one of its texels, outside the patches by nothing', () => {
    const area = blockArea(patches);
    // The patch's 32 × 16 texels hold the face's 0.2 × 0.1 m inside a 2-texel gutter.
    expect(area[0] / ((0.2 / 28) * (0.1 / 12))).toBeCloseTo(1, 6);
    expect(area[1]).toBe(area[0]);
    expect(area.filter((a) => a === 0).length).toBe(blocks - 2);
  });
});

// Four blocks: part 0 owns blocks 0 and 1, part 1 owns block 2, block 3 belongs to no part.
const BLOCKS = Int16Array.from([0, 0, 1, -1]);
/** A reading: [dirty, counted] per block. */
const reading = (...rows: [number, number][]) => Float32Array.from(rows.flatMap(([d, u]) => [d, u, d * 1.7, 0]));
/** A reading with the dirt's amount too: [dirty, counted, amount] per block. */
const reading3 = (...rows: [number, number, number][]) => Float32Array.from(rows.flatMap(([d, u, a]) => [d, u, a, 0]));

describe('PartTracker', () => {
  it('snaps at 97%', () => {
    expect(SNAP).toBe(0.97);
  });

  it('a part with 97% of its starting dirt gone emits done once', () => {
    const t = new PartTracker(BLOCKS, 2);
    expect(t.read(reading([100, 100], [100, 100], [50, 50], [9, 9]))).toEqual([]);
    expect(t.read(reading([4, 100], [3, 100], [50, 50], [9, 9]))).toEqual([]);
    expect(t.progress(0)).toBeCloseTo(0.965, 6);
    expect(t.done(0)).toBe(false);
    expect(t.read(reading([3, 100], [3, 100], [50, 50], [9, 9]))).toEqual([{ kind: 'done', part: 0, order: 0 }]);
    expect(t.done(0)).toBe(true);
    expect(t.progress(0)).toBe(1);
    expect(t.read(reading([0, 100], [0, 100], [50, 50], [9, 9]))).toEqual([]);
    expect(t.read(reading([2, 100], [0, 100], [40, 50], [9, 9]))).toEqual([]);
  });

  it('two parts done in one reading chime in order', () => {
    const t = new PartTracker(BLOCKS, 2);
    t.read(reading([100, 100], [100, 100], [50, 50], [9, 9]));
    expect(t.read(reading([1, 100], [0, 100], [1, 50], [9, 9]))).toEqual([
      { kind: 'done', part: 0, order: 0 },
      { kind: 'done', part: 1, order: 1 },
    ]);
    expect(t.allDone).toBe(true);
  });

  it('counts the order on across readings', () => {
    const t = new PartTracker(BLOCKS, 2);
    t.read(reading([100, 100], [100, 100], [50, 50], [9, 9]));
    expect(t.read(reading([100, 100], [100, 100], [0, 50], [9, 9]))).toEqual([{ kind: 'done', part: 1, order: 0 }]);
    expect(t.allDone).toBe(false);
    expect(t.read(reading([0, 100], [0, 100], [0, 50], [9, 9]))).toEqual([{ kind: 'done', part: 0, order: 1 }]);
  });

  it('overall percent weights parts by area', () => {
    // Part 0 has 200 texels, part 1 only 50, but part 1's texels are four times larger: the same area.
    const t = new PartTracker(BLOCKS, 2, Float32Array.from([1, 1, 4, 1]));
    t.read(reading([100, 100], [100, 100], [50, 50], [9, 9]));
    expect(t.percent).toBe(0);
    t.read(reading([50, 100], [50, 100], [50, 50], [9, 9]));
    expect(t.percent).toBeCloseTo(25, 6);
    t.read(reading([50, 100], [50, 100], [25, 50], [9, 9]));
    expect(t.percent).toBeCloseTo(50, 6);
  });

  it('unused blocks never count', () => {
    const t = new PartTracker(BLOCKS, 2);
    t.read(reading([100, 100], [100, 100], [50, 50], [9, 9]));
    t.read(reading([100, 100], [100, 100], [50, 50], [0, 9]));
    expect(t.percent).toBe(0);
    // Blocks of a part where nothing counts add nothing either.
    const u = new PartTracker(Int16Array.from([0, 0]), 1);
    u.read(reading([10, 10], [0, 0]));
    u.read(reading([5, 10], [0, 0]));
    expect(u.progress(0)).toBeCloseTo(0.5, 6);
  });

  it('skips a failed readback: zeros are not a clean wall', () => {
    const t = new PartTracker(BLOCKS, 2);
    expect(t.read(reading([0, 0], [0, 0], [0, 0], [0, 0]))).toEqual([]);
    expect(t.percent).toBe(0);
    t.read(reading([100, 100], [100, 100], [50, 50], [9, 9]));
    expect(t.read(reading([0, 0], [0, 0], [0, 0], [0, 0]))).toEqual([]);
    expect(t.done(0)).toBe(false);
    expect(t.percent).toBe(0);
  });

  it('counts the dirt washed off between readings, by area, but not what a snap takes', () => {
    const t = new PartTracker(BLOCKS, 2, Float32Array.from([1, 1, 2, 1]));
    t.read(reading3([100, 100, 170], [100, 100, 170], [50, 50, 85], [9, 9, 15]));
    expect(t.startAmount).toBeCloseTo(170 + 170 + 85 * 2, 6);
    expect(t.removed).toBe(0);
    t.read(reading3([50, 100, 80], [100, 100, 170], [50, 50, 60], [0, 9, 0]));
    expect(t.removed).toBeCloseTo(90 + 25 * 2, 6);
    // Part 0 comes clean with this reading: what was washed off it counts.
    expect(t.read(reading3([0, 100, 5], [0, 100, 5], [50, 50, 60], [0, 9, 0]))).toEqual([{ kind: 'done', part: 0, order: 0 }]);
    expect(t.removed).toBeCloseTo(75 + 165, 6);
    // Then the snap takes its last specks: that doesn't count.
    t.read(reading3([0, 100, 0], [0, 100, 0], [50, 50, 60], [0, 9, 0]));
    expect(t.removed).toBe(0);
    // Nor does a failed readback.
    t.read(reading3([0, 100, 0], [0, 100, 0], [50, 50, 40], [0, 9, 0]));
    expect(t.removed).toBeCloseTo(40, 6);
    t.read(reading3([0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]));
    expect(t.removed).toBe(0);
  });

  it('picks up a saved game: done parts stay done, silently, and the chimes go on up the scale', () => {
    const t = new PartTracker(BLOCKS, 2);
    t.read(reading([100, 100], [100, 100], [50, 50], [9, 9]));
    t.restore([1]);
    expect(t.done(1)).toBe(true);
    expect(t.doneParts).toEqual([1]);
    expect(t.read(reading([100, 100], [100, 100], [0, 50], [9, 9]))).toEqual([]);
    expect(t.read(reading([0, 100], [0, 100], [0, 50], [9, 9]))).toEqual([{ kind: 'done', part: 0, order: 1 }]);
    expect(t.allDone).toBe(true);
  });

  it('a part that starts clean is done from the start, without a chime', () => {
    const t = new PartTracker(BLOCKS, 2);
    expect(t.read(reading([100, 100], [100, 100], [0, 50], [9, 9]))).toEqual([]);
    expect(t.done(1)).toBe(true);
    expect(t.read(reading([0, 100], [0, 100], [0, 50], [9, 9]))).toEqual([{ kind: 'done', part: 0, order: 0 }]);
  });
});
