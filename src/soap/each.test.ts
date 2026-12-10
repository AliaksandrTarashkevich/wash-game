import { describe, expect, it, vi } from 'vitest';
import { SNAP } from '../parts';
import { EachParts, type PartSteps } from './each';
import type { SoapStep } from './soap';

/** Steps as SoapWash moves them each part in turn: soaped → its pause (moved on by hand here), rinsed → done. */
class Steps implements PartSteps {
  steps: SoapStep[];
  soapedWith: [number, number][] = [];
  constructor(n: number) {
    this.steps = new Array<SoapStep>(n).fill('soap');
  }
  stepOf(p: number) {
    return this.steps[p];
  }
  soaped(p: number, amount: number) {
    this.soapedWith.push([p, amount]);
    this.steps[p] = 'switch';
  }
  rinsed(p: number) {
    this.steps[p] = 'done';
  }
}

// Two parts of two blocks each, one block of 10 texels... per part: [to do, counted, amount, 0] per block.
const blockPart = Int16Array.from([0, 0, 1, 1]);
/** A reading: per part, the texels still to do (of 20) and the amount; spread evenly over its two blocks. */
function reading(...parts: [todo: number, amount: number][]): Float32Array {
  const out = new Float32Array(16);
  parts.forEach(([todo, amount], p) => {
    for (const b of [p * 2, p * 2 + 1]) out.set([todo / 2, 10, amount / 2, 0], b * 4);
  });
  return out;
}

function setup() {
  const steps = new Steps(2);
  const parts = new EachParts(blockPart, 2, steps);
  return { steps, parts };
}

describe('EachParts: each part soaped, then rinsed, before it counts', () => {
  it('a part soaped moves on to its pause, with the foam it took; it is not done, and nothing chimes', () => {
    const { steps, parts } = setup();
    expect(parts.read(reading([20, 20], [20, 20]))).toEqual([]);
    expect(parts.percent).toBe(0);
    expect(parts.read(reading([10, 10], [20, 20]))).toEqual([]);
    expect(parts.progress(0)).toBeCloseTo(0.25);
    // SNAP of it soaped.
    expect(parts.read(reading([20 * (1 - SNAP) - 0.1, 1], [20, 20]))).toEqual([]);
    expect(steps.soapedWith).toEqual([[0, 20]]);
    expect(steps.steps).toEqual(['switch', 'soap']);
    expect(parts.done(0)).toBe(false);
    expect(parts.progress(0)).toBe(0.5);
    expect(parts.percent).toBeCloseTo(25);
  });

  it('its rinse counts from what it had when the rinse began; rinsed clean it is done, with its chime', () => {
    const { steps, parts } = setup();
    parts.read(reading([20, 20], [20, 20]));
    parts.read(reading([0, 0], [20, 20]));
    steps.steps[0] = 'rinse';
    // The rinse's first reading: foam and dirt all over, the rinse's start.
    expect(parts.read(reading([20, 50], [20, 20]))).toEqual([]);
    expect(parts.progress(0)).toBe(0.5);
    expect(parts.startAmount).toBe(50);
    parts.read(reading([10, 25], [20, 20]));
    expect(parts.progress(0)).toBeCloseTo(0.75);
    expect(parts.read(reading([0, 0], [20, 20]))).toEqual([{ kind: 'done', part: 0, order: 0 }]);
    expect(steps.steps).toEqual(['done', 'soap']);
    expect(parts.doneParts).toEqual([0]);
    expect(parts.percent).toBeCloseTo(50);
    expect(parts.allDone).toBe(false);
  });

  it('only climbs: the percent never drops when a part moves from its soap to its rinse', () => {
    const { steps, parts } = setup();
    const seen: number[] = [];
    const read = (r: Float32Array) => {
      parts.read(r);
      seen.push(parts.percent);
    };
    read(reading([20, 20], [20, 20]));
    read(reading([0, 0], [20, 20]));
    steps.steps[0] = 'rinse';
    read(reading([20, 60], [20, 20]));
    read(reading([5, 15], [20, 20]));
    expect(seen.every((p, i) => i === 0 || p >= seen[i - 1])).toBe(true);
  });

  it('points for foam laid and dirt washed in a stage, none for the jump when a stage begins', () => {
    const { steps, parts } = setup();
    parts.read(reading([20, 20], [20, 20]));
    parts.read(reading([10, 12], [20, 20]));
    expect(parts.removed).toBe(8);
    parts.read(reading([0, 0], [20, 20]));
    steps.steps[0] = 'rinse';
    parts.read(reading([20, 60], [20, 20]));
    expect(parts.removed).toBe(0);
    parts.read(reading([10, 40], [20, 18]));
    expect(parts.removed).toBe(22);
  });

  it('all done once every part is rinsed; a failed readback is skipped', () => {
    const { steps, parts } = setup();
    expect(parts.read(new Float32Array(16))).toEqual([]);
    expect(parts.allDone).toBe(false);
    parts.read(reading([20, 20], [20, 20]));
    steps.steps = ['done', 'rinse'];
    parts.read(reading([0, 0], [20, 30]));
    const events = parts.read(reading([0, 0], [0, 0]));
    expect(events.map((e) => e.part)).toEqual([1]);
    expect(parts.allDone).toBe(true);
    expect(parts.percent).toBe(100);
  });

  it('back from a save: the steps as saved, parts done chime on from there, and their dirt counts in the stars', () => {
    const steps = new Steps(2);
    steps.steps = ['done', 'rinse'];
    const parts = new EachParts(blockPart, 2, steps);
    parts.read(reading([20, 40], [20, 30]));
    parts.restore([0]);
    expect(parts.startAmount).toBe(70);
    expect(parts.doneParts).toEqual([0]);
    const events = parts.read(reading([0, 0], [0, 0]));
    expect(events).toEqual([{ kind: 'done', part: 1, order: 1 }]);
  });

  it('a part with nothing to do in its stage passes it without a chime', () => {
    const steps = new Steps(2);
    const soaped = vi.spyOn(steps, 'soaped');
    const parts = new EachParts(blockPart, 2, steps);
    parts.read(reading([0, 0], [20, 20]));
    expect(soaped).toHaveBeenCalledWith(0, 0);
    steps.steps[0] = 'rinse';
    expect(parts.read(reading([0, 0], [20, 20]))).toEqual([]);
    expect(steps.steps[0]).toBe('done');
  });
});
