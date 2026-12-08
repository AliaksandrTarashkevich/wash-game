import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CpuMask } from './cpuMask';
import { FACE, SETTLE } from './mask';
import { StrokeTracker } from './stamp';
import { layoutAtlas, patchSeed } from './atlas';
import { FRAME, wallFrames } from '../level1/frames';
import { NOZZLES, type Nozzle } from '../spray/nozzles';
import { HEADER, wallHeight } from '../wall';
import type { Layer } from './cpuMask';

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

describe('three kinds of dirt (CPU twin)', () => {
  const fine = 1 / 60;
  const LAYER_NAMES: Layer[] = ['mud', 'grime', 'moss'];

  /** Holds a nozzle still on a strip covered in all three layers: seconds until the spot's centre shows none of each. */
  function clearTimes(nozzle: Nozzle): Record<Layer, number> {
    const mask = new CpuMask({ x0: 0.55, x1: 0.75, texel: 0.0025, seed: STRIP.seed });
    mask.fill({ mud: 0.95, grime: 0.95, moss: 0.95 });
    const tracker = new StrokeTracker();
    const at = { point: new THREE.Vector3(0.65, 0.4, 0), frame: FRAME.wall, dir: INTO };
    const times: Record<Layer, number> = { mud: NaN, grime: NaN, moss: NaN };
    for (let t = fine; t < 6; t += fine) {
      mask.update(fine, tracker.next(at, fine, nozzle));
      for (const layer of LAYER_NAMES) if (Number.isNaN(times[layer]) && !mask.showsNear(layer, 0.65, 0.4, 0.005)) times[layer] = t;
    }
    return times;
  }

  it('the 25° fan held still takes the mud off in under 0.2 s, the grime in 0.2–0.45 s, the moss in 1–2 s', () => {
    const t = clearTimes(NOZZLES.fan25);
    expect(t.mud).toBeLessThan(0.2);
    expect(t.grime).toBeGreaterThanOrEqual(0.2);
    expect(t.grime).toBeLessThanOrEqual(0.45);
    expect(t.moss).toBeGreaterThanOrEqual(1);
    expect(t.moss).toBeLessThanOrEqual(2);
  });

  /** One careful stroke at y = 0.45 over a strip covered in one layer: the share of the stroke's centre line that still shows it. */
  function leftAfterStroke(layer: Layer): number {
    const mask = new CpuMask(STRIP);
    mask.fill({ mud: 0, grime: 0, moss: 0, [layer]: 0.95 });
    const tracker = new StrokeTracker();
    for (const [x, y] of stroke(0.45, 0.45, 0.85)) mask.update(dt, tracker.next({ point: new THREE.Vector3(x, y, 0), frame: FRAME.wall, dir: INTO }, dt));
    const j = Math.floor((0.45 / FACE.H) * mask.rows);
    let line = 0;
    let shows = 0;
    for (let i = 0; i < mask.cols; i++) {
      if (mask.x(i) < 0.5 || mask.x(i) > 0.8) continue;
      line++;
      if (mask.shows(layer, i, j)) shows++;
    }
    return shows / line;
  }

  it('one careful pass with the fan clears grime and mud along its line, but only thins moss', () => {
    expect(leftAfterStroke('mud')).toBe(0);
    expect(leftAfterStroke('grime')).toBeLessThan(0.1);
    expect(leftAfterStroke('moss')).toBeGreaterThan(0.6);
  });

  it('the 0° jet takes moss off at least twice as fast', () => {
    expect(clearTimes(NOZZLES.jet0).moss).toBeLessThanOrEqual(clearTimes(NOZZLES.fan25).moss / 2);
  });

  it('starts with mud along the foot of the wall and none up high', () => {
    const mask = new CpuMask(STRIP);
    let low = 0;
    let lowShows = 0;
    let high = 0;
    for (let i = 0; i < mask.cols; i++) {
      for (let j = 0; j < mask.rows; j++) {
        const y = mask.y(j);
        if (y < 0.08) {
          low++;
          if (mask.shows('mud', i, j)) lowShows++;
        }
        if (y > 0.45 && mask.amount('mud', i, j) > 0) high++;
      }
    }
    expect(lowShows / low).toBeGreaterThan(0.6);
    expect(high).toBe(0);
  });

  it('starts with moss hanging under the header row that shows through the grime', () => {
    const mask = new CpuMask(STRIP);
    const j = Math.floor(((wallHeight() - 0.03) / FACE.H) * mask.rows);
    let shows = 0;
    for (let i = 0; i < mask.cols; i++) if (mask.shows('moss', i, j)) shows++;
    expect(shows / mask.cols).toBeGreaterThan(0.4);
    // And none in the middle of the face.
    const mid = Math.floor((0.45 / FACE.H) * mask.rows);
    for (let i = 0; i < mask.cols; i++) expect(mask.shows('moss', i, mid)).toBe(false);
    expect(HEADER.h).toBeGreaterThan(0);
  });

  it('starts with every texel showing dirt, so the meter starts at 0%', () => {
    expect(new CpuMask(STRIP).cleanCount()).toBe(0);
  });
});
