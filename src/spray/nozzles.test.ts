import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CpuMask } from '../dirt/cpuMask';
import { StrokeTracker } from '../dirt/stamp';
import { layoutAtlas, patchSeed } from '../dirt/atlas';
import { FRAME, wallFrames } from '../level1/frames';
import { courseHeight } from '../wall';
import { NOZZLES, nozzleForKey, type Nozzle } from './nozzles';

const dt = 1 / 60;
const front = layoutAtlas(wallFrames()).find((p) => p.frame === FRAME.wall && p.axis === 4)!;
const STRIP = { x0: 0.35, x1: 0.95, texel: 0.0025, seed: patchSeed(front.index) };
/**
 * The same strip on 5 mm texels, for measuring the area long strokes clean: the same area as on 2.5 mm, within 0.3%,
 * in a quarter of the time. The footprints need the finer texels.
 */
const COARSE = { ...STRIP, texel: 0.005 };
const INTO = new THREE.Vector3(0, 0, -1);

/** A strip covered in grime only. */
function grimy(strip = STRIP): CpuMask {
  const mask = new CpuMask(strip);
  mask.fill({ mud: 0, grime: 0.95, moss: 0 });
  return mask;
}

function spray(mask: CpuMask, nozzle: Nozzle, path: [number, number][]): void {
  const tracker = new StrokeTracker();
  for (const [x, y] of path) mask.update(dt, tracker.next({ point: new THREE.Vector3(x, y, 0), frame: FRAME.wall, dir: INTO }, nozzle));
}

/** Where one frame of holding the nozzle still at (0.65, 0.45) took grime off: its width and height in meters. */
function footprint(nozzle: Nozzle): { w: number; h: number } {
  const mask = grimy();
  spray(mask, nozzle, [[0.65, 0.45]]);
  const i0 = Math.floor((0.65 - STRIP.x0) / STRIP.texel);
  const j0 = Math.floor(0.45 / STRIP.texel);
  const touched = (i: number, j: number) => mask.amount('grime', i, j) < 0.95 - 1e-3;
  let across = 0;
  for (let i = 0; i < mask.cols; i++) if (touched(i, j0)) across++;
  let upDown = 0;
  for (let j = 0; j < mask.rows; j++) if (touched(i0, j)) upDown++;
  return { w: across * STRIP.texel, h: upDown * STRIP.texel };
}

describe('nozzles', () => {
  it('keys 1 and 2 pick the 0° jet and the 25° fan', () => {
    expect(nozzleForKey('1')).toBe(NOZZLES.jet0);
    expect(nozzleForKey('2')).toBe(NOZZLES.fan25);
    expect(nozzleForKey('3')).toBeNull();
  });

  it('the 25° fan sprays an upright strip about five brick courses tall and 1.5 cm wide', () => {
    const { w, h } = footprint(NOZZLES.fan25);
    expect(w).toBeGreaterThanOrEqual(0.0125);
    expect(w).toBeLessThanOrEqual(0.0175);
    expect(h / courseHeight()).toBeGreaterThan(4.5);
    expect(h / courseHeight()).toBeLessThan(5.5);
  });

  it('the 0° jet sprays a round spot about 2 cm across', () => {
    const { w, h } = footprint(NOZZLES.jet0);
    expect(w).toBeGreaterThanOrEqual(0.015);
    expect(w).toBeLessThanOrEqual(0.025);
    expect(h).toBeCloseTo(w, 2);
  });

  it('the 25° fan clears more grime in the same strokes than the 0° jet', () => {
    // Back and forth at 60 cm/s for 4 s, rows 10 cm apart.
    const path: [number, number][] = [];
    let x = 0.45;
    let y = 0.7;
    let dir = 1;
    for (let t = 0; t < 4; t += dt) {
      path.push([x, y]);
      x += dir * 0.6 * dt;
      if (x > 0.85 || x < 0.45) {
        dir = -dir;
        y = y - 0.1 < 0.15 ? 0.7 : y - 0.1;
      }
    }
    const fan = grimy(COARSE);
    const jet = grimy(COARSE);
    spray(fan, NOZZLES.fan25, path);
    spray(jet, NOZZLES.jet0, path);
    expect(fan.cleanCount()).toBeGreaterThan(jet.cleanCount() * 2);
  });
});
