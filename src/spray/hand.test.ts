import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AimDepth, FanTurn, fanFrame } from './hand';

const dt = 1 / 60;
const LEVEL = Math.PI / 2;
/** How far an angle is from lying level, either way round. */
const offLevel = (angle: number) => Math.abs(Math.abs(angle) - LEVEL);

describe('AimDepth', () => {
  it('takes the first depth as it comes', () => {
    expect(new AimDepth().next(dt, 3)).toBe(3);
  });

  it('crossing an edge, follows the new depth over a moment, not at once', () => {
    const depth = new AimDepth();
    depth.next(dt, 3);
    // The view passes from the fence to the house behind it, 2 m farther.
    const first = depth.next(dt, 5);
    expect(first).toBeGreaterThan(3.2);
    expect(first).toBeLessThan(4.5);
    // A tenth of a second in, most of the way there; in under a third of a second, there.
    let d = first;
    for (let i = 1; i < 6; i++) d = depth.next(dt, 5);
    expect(d).toBeGreaterThan(4.6);
    for (let i = 6; i < 18; i++) d = depth.next(dt, 5);
    expect(Math.abs(d - 5)).toBeLessThan(0.02);
  });

  it('after a reset, takes the next depth at once', () => {
    const depth = new AimDepth();
    depth.next(dt, 3);
    depth.reset();
    expect(depth.next(dt, 5)).toBe(5);
  });
});

describe('fanFrame', () => {
  const INTO = new THREE.Vector3(0, 0, -1);

  it('upright, the fan stands along up and its width lies level', () => {
    const { across, spread } = fanFrame(INTO, 0);
    expect(spread.y).toBeCloseTo(1, 6);
    expect(across.x).toBeCloseTo(1, 6);
  });

  it('turned a quarter, the fan lies level', () => {
    const { across, spread } = fanFrame(INTO, LEVEL);
    expect(spread.x).toBeCloseTo(1, 6);
    expect(across.y).toBeCloseTo(-1, 6);
  });

  it('stays square to the stream at any turn', () => {
    const dir = new THREE.Vector3(-0.2, -0.3, -0.9).normalize();
    const { across, spread } = fanFrame(dir, 0.7);
    expect(spread.dot(dir)).toBeCloseTo(0, 6);
    expect(across.dot(dir)).toBeCloseTo(0, 6);
    expect(across.dot(spread)).toBeCloseTo(0, 6);
    expect(spread.length()).toBeCloseTo(1, 6);
  });
});

describe('FanTurn', () => {
  // Spraying square into the wall: x is right, y is up.
  const INTO = new THREE.Vector3(0, 0, -1);
  /** Sweeps the spot `frames` frames by `step` (meters a frame), from `from`; returns where it ends. */
  const sweep = (turn: FanTurn, step: [number, number], frames: number, from = new THREE.Vector3(0, 0.5, 0)) => {
    const p = from.clone();
    for (let i = 0; i < frames; i++) {
      turn.next(dt, p, INTO);
      p.x += step[0];
      p.y += step[1];
    }
    turn.next(dt, p, INTO);
    return p;
  };

  it('stands upright to begin with', () => {
    expect(new FanTurn().angle).toBe(0);
  });

  it('swept side to side, stays upright', () => {
    const turn = new FanTurn();
    const p = sweep(turn, [0.02, 0], 30);
    sweep(turn, [-0.02, 0], 30, p);
    expect(Math.abs(turn.angle)).toBeLessThan(1e-9);
  });

  it('swept up and down, turns level: smoothly, not at once', () => {
    const turn = new FanTurn();
    sweep(turn, [0, 0.02], 1);
    expect(Math.abs(turn.angle)).toBeGreaterThan(0.05);
    expect(Math.abs(turn.angle)).toBeLessThan(Math.PI / 4);
    const p = sweep(turn, [0, 0.02], 29);
    expect(offLevel(turn.angle)).toBeLessThan(0.02);
    // Back down: a line has no front and back, so it stays level.
    sweep(turn, [0, -0.02], 30, p);
    expect(offLevel(turn.angle)).toBeLessThan(0.02);
  });

  it('swept on a slant, lies square to it', () => {
    const turn = new FanTurn();
    // Up and to the right: the strip runs from upper left to lower right.
    sweep(turn, [0.015, 0.015], 60);
    expect(turn.angle).toBeCloseTo(-Math.PI / 4, 2);
  });

  it('held still, keeps its angle', () => {
    const turn = new FanTurn();
    const p = sweep(turn, [0, 0.02], 60);
    const level = turn.angle;
    // A hand holding still shakes by a fraction of a millimeter.
    for (let i = 0; i < 60; i++) turn.next(dt, p.clone().setX(p.x + (i % 2 ? 3e-4 : -3e-4)), INTO);
    expect(turn.angle).toBe(level);
  });

  it('a jump is not a sweep: it keeps its angle', () => {
    const turn = new FanTurn();
    turn.next(dt, new THREE.Vector3(0, 0.5, 0), INTO);
    turn.next(dt, new THREE.Vector3(0, 1.0, 0), INTO);
    expect(turn.angle).toBe(0);
  });

  it('after a reset, does not turn toward where the last spray ended', () => {
    const turn = new FanTurn();
    turn.next(dt, new THREE.Vector3(0, 0.5, 0), INTO);
    turn.reset();
    turn.next(dt, new THREE.Vector3(0, 0.55, 0), INTO);
    expect(turn.angle).toBe(0);
  });
});
