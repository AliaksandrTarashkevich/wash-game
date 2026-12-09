import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FLIES_ON, Stream } from './stream';
import { NOZZLES } from '../spray/nozzles';

const DT = 1 / 60;
const nozzle = new THREE.Vector3(0.4, 1.7, 3.2);
const target = new THREE.Vector3(0, 1, -0.05);
const uniforms = (s: Stream) => (s.mesh.material as THREE.ShaderMaterial).uniforms;
const ends = (s: Stream) => uniforms(s).uEnds.value as Float32Array;
const run = (s: Stream, frames: number, on: boolean, open = false, sheet?: number[]) => {
  for (let i = 0; i < frames; i++) s.update(DT, nozzle, target, on, open, undefined, sheet);
};

describe('Stream', () => {
  it('reaches where it lands as soon as before, then draws on past it', () => {
    const s = new Stream();
    s.setNozzle(NOZZLES.fan25);
    run(s, 4, true);
    // The water takes 0.07 s to get there: not yet after 4 frames, by the 5th.
    expect(s.connected).toBe(false);
    run(s, 1, true);
    expect(s.connected).toBe(true);
    run(s, 30, true);
    expect(uniforms(s).uHead.value).toBeGreaterThan(1);
  });

  it('stops landing as soon as before when switched off; its tail flies on after it, then it is gone', () => {
    const s = new Stream();
    run(s, 10, true);
    run(s, 5, false);
    expect(s.connected).toBe(true);
    run(s, 1, false);
    expect(s.connected).toBe(false);
    expect(s.visible).toBe(true);
    run(s, 30, false);
    expect(s.visible).toBe(false);
  });

  it('ends each slice of the fan where it lands and lets the rest fly on', () => {
    const s = new Stream();
    s.setNozzle(NOZZLES.fan25);
    // Bottom up: 14 slices land on the wall, the 7 above it meet nothing.
    const sheet = Array.from({ length: 21 }, (_, i) => (i < 14 ? 1 + i * 0.001 : Infinity));
    run(s, 1, true, false, sheet);
    expect(ends(s)).toHaveLength(21);
    expect(ends(s)[0]).toBeCloseTo(1, 6);
    expect(ends(s)[13]).toBeCloseTo(1.013, 6);
    expect(ends(s)[14]).toBe(FLIES_ON);
    expect(ends(s)[20]).toBe(FLIES_ON);
  });

  it('spreads a sheet of another size across the fan, without blending a landing slice into one that flies on', () => {
    const s = new Stream();
    run(s, 1, true, false, [1, 1.02, Infinity]);
    expect(ends(s)[0]).toBeCloseTo(1, 6);
    expect(ends(s)[5]).toBeCloseTo(1.01, 6);
    expect(ends(s)[10]).toBeCloseTo(1.02, 6);
    expect(ends(s)[14]).toBeCloseTo(1.02, 6);
    expect(ends(s)[16]).toBe(FLIES_ON);
  });

  it('a slice landing farther than the stream reaches flies on and fades out like one that meets nothing', () => {
    const s = new Stream();
    run(s, 1, true, false, [1, 1.4, 1.8]);
    expect(ends(s)[0]).toBeCloseTo(1, 6);
    expect(ends(s)[10]).toBeCloseTo(1.4, 6);
    expect(ends(s)[12]).toBeCloseTo(1.48, 6);
    expect(ends(s)[15]).toBe(FLIES_ON);
    expect(ends(s)[20]).toBe(FLIES_ON);
  });

  it('a stream that meets nothing fades out along its length as before, whatever the sheet', () => {
    const s = new Stream();
    run(s, 1, true, true, [1, Infinity, 1.2]);
    expect(uniforms(s).uOpen.value).toBe(1);
    for (const e of ends(s)) expect(e).toBe(1);
  });

  it("turns the fan's sheet with the lance", () => {
    const s = new Stream();
    s.setTurn(0.7);
    expect(uniforms(s).uTurn.value).toBe(0.7);
  });

  it('without a sheet, the whole stream ends where it lands', () => {
    const s = new Stream();
    run(s, 1, true);
    for (const e of ends(s)) expect(e).toBe(1);
  });
});

const middle = (s: Stream) => (s.mesh.material as THREE.ShaderMaterial).uniforms.uP1.value as THREE.Vector3;

describe('Stream curve', () => {
  const from = new THREE.Vector3(0, 1, 2);
  const to = new THREE.Vector3(0, 1, 0);

  it('bulges a little above the straight line by itself', () => {
    const s = new Stream();
    s.update(1 / 60, from, to, true, false);
    expect(middle(s).toArray()).toEqual([0, 1 + 0.05 * 2, 1]);
  });

  it('bends through a control point when given one: the arc of a lob', () => {
    const s = new Stream();
    const control = new THREE.Vector3(0, 1.6, 1);
    s.update(1 / 60, from, to, true, false, control);
    expect(middle(s).toArray()).toEqual([0, 1.6, 1]);
    // The water comes down onto the target along the arc, not along the straight line.
    expect(s.incoming(new THREE.Vector3()).y).toBeLessThan(-0.5);
  });
});
