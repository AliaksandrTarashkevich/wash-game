import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SPRAY, StrokeTracker, type Landing } from './stamp';
import { NOZZLES } from '../spray/nozzles';

const dt = 1 / 60;
const INTO_WALL = new THREE.Vector3(0, 0, -1);

/** A landing on the front of the wall (frame 0), at face-plane point (x, y). */
const on = (x: number, y: number, frame = 0): Landing => ({ point: new THREE.Vector3(x, y, 0), frame, dir: INTO_WALL });

describe('StrokeTracker', () => {
  it('starts a stroke as a dot', () => {
    const t = new StrokeTracker();
    const s = t.next(on(0.5, 0.2))!;
    expect(s.a.equals(s.b)).toBe(true);
    expect(s.b.x).toBeCloseTo(0.5);
    expect(s.wet).toBe(true);
    expect(s.dir.z).toBeCloseTo(-1);
  });

  it("carries the nozzle's spot and power", () => {
    const t = new StrokeTracker();
    const fan = t.next(on(0.5, 0.2), NOZZLES.fan25)!;
    expect(fan.half).toEqual([NOZZLES.fan25.spot.w / 2, NOZZLES.fan25.spot.h / 2]);
    expect(fan.round).toBe(false);
    expect(fan.power).toBe(NOZZLES.fan25.power);
    const jet = t.next(on(0.5, 0.2), NOZZLES.jet0)!;
    expect(jet.round).toBe(true);
    expect(jet.power).toBe(NOZZLES.jet0.power);
  });

  it('joins consecutive hits into a segment', () => {
    const t = new StrokeTracker();
    t.next(on(0.5, 0.2));
    const s = t.next(on(0.52, 0.2))!;
    expect(s.a.x).toBeCloseTo(0.5);
    expect(s.b.x).toBeCloseTo(0.52);
  });

  it('breaks the stroke on a jump', () => {
    const t = new StrokeTracker();
    t.next(on(0.1, 0.2));
    const s = t.next(on(0.1 + SPRAY.maxJump + 0.05, 0.2))!;
    expect(s.a.equals(s.b)).toBe(true);
  });

  it('breaks the stroke when the aim leaves the washable things', () => {
    const t = new StrokeTracker();
    t.next(on(0.4, 0.2));
    expect(t.next(null)).toBeNull();
    const s = t.next(on(0.42, 0.2))!;
    expect(s.a.equals(s.b)).toBe(true);
  });

  it('breaks the stroke when the frame changes', () => {
    const t = new StrokeTracker();
    t.next(on(0.4, 0.2, 0));
    const s = t.next(on(0.42, 0.2, 3))!;
    expect(s.a.equals(s.b)).toBe(true);
    expect(s.frame).toBe(3);
  });

  it('starts fresh after reset', () => {
    const t = new StrokeTracker();
    t.next(on(0.3, 0.3));
    t.reset();
    const s = t.next(on(0.32, 0.3))!;
    expect(s.a.equals(s.b)).toBe(true);
  });
});

describe('StrokeTracker and the lance', () => {
  it('carries how far the fan is turned from upright', () => {
    const t = new StrokeTracker();
    expect(t.next(on(0.5, 0.2), NOZZLES.fan25, 0.7)!.turn).toBe(0.7);
    expect(t.next(on(0.5, 0.25), NOZZLES.fan25)!.turn).toBe(0);
  });
});
