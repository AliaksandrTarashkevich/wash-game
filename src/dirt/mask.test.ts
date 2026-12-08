import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CpuMask } from './cpuMask';
import { FACE, SETTLE } from './mask';
import { StrokeTracker } from './stamp';
import { layoutAtlas, patchSeed } from './atlas';
import { FRAME, wallFrames } from '../level1/frames';

const dt = 1 / 30;
const front = layoutAtlas(wallFrames()).find((p) => p.frame === FRAME.wall && p.axis === 4)!;
/** A strip of the face, its full height, at 2.5 mm per texel. */
const STRIP = { x0: 0.35, x1: 0.95, texel: 0.0025, seed: patchSeed(front.index) };
/** Square into the face. */
const INTO = new THREE.Vector3(0, 0, -1);

type Path = [number, number][];

/** Sprays along `path` (one face point per frame), then lets the wall rest for `rest` seconds. */
function wash(path: Path, rest: number): CpuMask {
  const mask = new CpuMask(STRIP);
  const tracker = new StrokeTracker();
  for (const [x, y] of path) mask.update(dt, tracker.next({ point: new THREE.Vector3(x, y, 0), frame: FRAME.wall, dir: INTO }, dt));
  for (let t = 0; t < rest; t += dt) mask.update(dt, tracker.next(null, dt));
  return mask;
}

/** Back and forth across the strip at `speed` m/s, rows 6 cm apart from the top down, for `seconds`. */
function serpentine(speed: number, seconds: number): Path {
  const x0 = STRIP.x0 + 0.03;
  const x1 = STRIP.x1 - 0.03;
  const path: Path = [];
  let x = x0;
  let y = 0.5;
  let dir = 1;
  for (let t = 0; t < seconds; t += dt) {
    path.push([x, y]);
    x += dir * speed * dt;
    if (x > x1 || x < x0) {
      x = Math.min(x1, Math.max(x0, x));
      dir = -dir;
      y = y - 0.06 < 0.2 ? 0.5 : y - 0.06;
    }
  }
  return path;
}

/** One careful stroke along y from x0 to x1 at 12 cm/s. */
function stroke(y: number, x0: number, x1: number): Path {
  const path: Path = [];
  for (let x = x0; x <= x1; x += 0.12 * dt) path.push([x, y]);
  return path;
}

describe('dirt mask (CPU twin of the GPU passes)', () => {
  it('a quick wave over the wall cleans less than a careful pass in the same time', () => {
    const careful = wash(serpentine(0.12, 4), 10).cleanCount();
    const quick = wash(serpentine(3, 4), 10).cleanCount();
    expect(careful).toBeGreaterThan(0);
    expect(quick).toBeLessThan(careful);
  });

  it('running water cuts thin clean trails below a washed stripe', () => {
    const mask = wash(stroke(0.4, 0.45, 0.85), 10);
    const tenBelow = Math.floor(((0.4 - 0.1) / FACE.H) * mask.rows);
    let under = 0;
    let trails = 0;
    for (let i = 0; i < mask.cols; i++) {
      if (mask.x(i) < 0.45 || mask.x(i) > 0.85) continue;
      under++;
      if (!mask.dirty(i, tenBelow)) trails++;
    }
    expect(trails).toBeGreaterThanOrEqual(3);
    expect(trails).toBeLessThan(under * 0.4);
  });

  it('is dry again by the time the pass stops', () => {
    const mask = wash(stroke(0.5, 0.45, 0.85), SETTLE + 1);
    expect(mask.maxWet()).toBe(0);
  });

  it('water that only grazes a surface barely cleans it', () => {
    const square = new CpuMask(STRIP);
    const grazing = new CpuMask(STRIP);
    const t1 = new StrokeTracker();
    const t2 = new StrokeTracker();
    const skim = new THREE.Vector3(1, 0, -0.08).normalize();
    for (const [x, y] of stroke(0.5, 0.45, 0.85)) {
      square.update(dt, t1.next({ point: new THREE.Vector3(x, y, 0), frame: FRAME.wall, dir: INTO }, dt));
      grazing.update(dt, t2.next({ point: new THREE.Vector3(x, y, 0), frame: FRAME.wall, dir: skim }, dt));
    }
    expect(square.cleanCount()).toBeGreaterThan(0);
    expect(grazing.cleanCount()).toBeLessThan(square.cleanCount() * 0.25);
  });
});
