import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CpuMask } from '../dirt/cpuMask';
import { StrokeTracker } from '../dirt/stamp';
import { layoutAtlas, patchSeed } from '../dirt/atlas';
import { FRAME, wallFrames } from '../level1/frames';
import { NOZZLES, nozzleForKey, type Nozzle } from './nozzles';

const dt = 1 / 60;
const front = layoutAtlas(wallFrames()).find((p) => p.frame === FRAME.wall && p.axis === 4)!;
const STRIP = { x0: 0.35, x1: 0.95, texel: 0.0025, seed: patchSeed(front.index) };
const INTO = new THREE.Vector3(0, 0, -1);

/** A strip covered in grime only. */
function grimy(): CpuMask {
  const mask = new CpuMask(STRIP);
  mask.fill({ mud: 0, grime: 0.95, moss: 0 });
  return mask;
}

function spray(mask: CpuMask, nozzle: Nozzle, path: [number, number][]): void {
  const tracker = new StrokeTracker();
  for (const [x, y] of path) mask.update(dt, tracker.next({ point: new THREE.Vector3(x, y, 0), frame: FRAME.wall, dir: INTO }, dt, nozzle));
}

describe('nozzles', () => {
  it('keys 1 and 2 pick the 0° jet and the 25° fan', () => {
    expect(nozzleForKey('1')).toBe(NOZZLES.jet0);
    expect(nozzleForKey('2')).toBe(NOZZLES.fan25);
    expect(nozzleForKey('3')).toBeNull();
  });

  it('the 25° fan clears more grime per second than the 0° jet', () => {
    // Back and forth at 12 cm/s for 4 s, rows 4 cm apart.
    const path: [number, number][] = [];
    let x = 0.45;
    let y = 0.6;
    let dir = 1;
    for (let t = 0; t < 4; t += dt) {
      path.push([x, y]);
      x += dir * 0.12 * dt;
      if (x > 0.85 || x < 0.45) {
        dir = -dir;
        y -= 0.04;
      }
    }
    const fan = grimy();
    const jet = grimy();
    spray(fan, NOZZLES.fan25, path);
    spray(jet, NOZZLES.jet0, path);
    expect(fan.cleanCount()).toBeGreaterThan(jet.cleanCount() * 1.5);
  });

  it("the fan's spot reaches 1.5 times as far across the stream as up and down", () => {
    // One frame, before any water runs: what came off is the spot's own shape.
    const mask = grimy();
    spray(mask, NOZZLES.fan25, [[0.65, 0.45]]);
    const i0 = Math.round((0.65 - STRIP.x0) / ((STRIP.x1 - STRIP.x0) / mask.cols) - 0.5);
    const j0 = Math.round(0.45 / (mask.y(1) - mask.y(0)) - 0.5);
    const removed = (i: number, j: number) => 0.95 - mask.amount('grime', i, j);
    const half = removed(i0, j0) / 2;
    expect(half).toBeGreaterThan(0);
    let across = 0;
    for (let i = 0; i < mask.cols; i++) if (removed(i, j0) > half) across++;
    let upDown = 0;
    for (let j = 0; j < mask.rows; j++) if (removed(i0, j) > half) upDown++;
    expect(across / upDown).toBeGreaterThan(1.35);
    expect(across / upDown).toBeLessThan(1.65);
  });
});
