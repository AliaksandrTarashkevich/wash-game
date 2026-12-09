import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CpuMask, type Layer } from './cpuMask';
import { FOAM, FOAM_LOW, STAGE_ID, foamShows, rinseStamp, type FoamStage } from './foam';
import { FACE } from './mask';
import { StrokeTracker } from './stamp';
import { layoutAtlas, patchSeed } from './atlas';
import { FRAME, wallFrames } from '../level1/frames';
import { NOZZLES, type Nozzle } from '../spray/nozzles';

const dt = 1 / 60;
const front = layoutAtlas(wallFrames()).find((p) => p.frame === FRAME.wall && p.axis === 4)!;
/** A strip of the wall's face, its full height, at 2.5 mm per texel (as in mask.test.ts). */
const STRIP = { x0: 0.35, x1: 0.95, texel: 0.0025, seed: patchSeed(front.index) };
/** Half as wide, for the checks that wash it all over several times (they run on the CPU). */
const NARROW = { ...STRIP, x0: 0.5, x1: 0.8 };
const INTO = new THREE.Vector3(0, 0, -1);
const FAN = NOZZLES.fan25;
const JET = NOZZLES.jet0;
const H = FAN.spot.h / 2;

type Path = [number, number][];

/** Washes along `path` in a stage, one face point per frame. */
function wash(mask: CpuMask, stage: FoamStage, path: Path, nozzle: Nozzle = FAN): CpuMask {
  const tracker = new StrokeTracker();
  for (const [x, y] of path) mask.wash(dt, tracker.next({ point: new THREE.Vector3(x, y, 0), frame: FRAME.wall, dir: INTO }, nozzle), stage);
  return mask;
}

/** Lets the wall rest in a stage: running water drains, the wall dries. */
function rest(mask: CpuMask, stage: FoamStage, seconds: number): CpuMask {
  for (let t = 0; t < seconds; t += dt) mask.wash(dt, null, stage);
  return mask;
}

/** One sweep along y from x0 to x1 at `speed` m/s, a point per frame. */
function sweep(y: number, x0: number, x1: number, speed: number): Path {
  const path: Path = [];
  const n = Math.ceil(Math.abs(x1 - x0) / (speed * dt));
  for (let k = 0; k <= n; k++) path.push([x0 + ((x1 - x0) * k) / n, y]);
  return path;
}

/**
 * Back and forth over a strip (STRIP, or NARROW with `narrow`), rows 20 cm apart (the fan's strip is 25 cm) from the
 * top down to the foot, starting and ending a little past its sides.
 */
function cover(speed: number, narrow = false): Path {
  const [x0, x1] = narrow ? [NARROW.x0 - 0.02, NARROW.x1 + 0.02] : [0.33, 0.97];
  const rows: number[] = [];
  for (let y = FACE.H - 0.1; y > 0.1; y -= 0.2) rows.push(y);
  rows.push(0.05);
  return rows.flatMap((y, k) => (k % 2 ? sweep(y, x1, x0, speed) : sweep(y, x0, x1, speed)));
}

/** The share of texels in a box of the face for which `test` holds. */
function share(mask: CpuMask, test: (i: number, j: number) => boolean, y0: number, y1: number, x0 = 0.45, x1 = 0.85): number {
  let n = 0;
  let yes = 0;
  for (let j = 0; j < mask.rows; j++) {
    if (mask.y(j) < y0 || mask.y(j) > y1) continue;
    for (let i = 0; i < mask.cols; i++) {
      if (mask.x(i) < x0 || mask.x(i) > x1) continue;
      n++;
      if (test(i, j)) yes++;
    }
  }
  return yes / n;
}

const shows = (mask: CpuMask, layer: Layer) => (i: number, j: number) => mask.shows(layer, i, j);
const foamed = (mask: CpuMask) => (i: number, j: number) => mask.foamed(i, j);

/** The strip with its starting dirt, soaped all over. */
function soaped(): CpuMask {
  const mask = new CpuMask(STRIP);
  mask.fillFoam(FOAM.full);
  return mask;
}

describe('foam shows like a layer of dirt', () => {
  it('shows nowhere under FOAM_LOW, everywhere from 1 − FOAM_LOW, in clumps between', () => {
    for (const p of [0, 0.25, 0.5, 0.75, 1]) {
      expect(foamShows(FOAM_LOW - 0.01, p)).toBe(false);
      expect(foamShows(1 - FOAM_LOW, p)).toBe(true);
    }
    expect(foamShows(0.5, 0.4)).toBe(false);
    expect(foamShows(0.5, 0.6)).toBe(true);
  });

  it('a snap leaves a part covered whatever its pattern', () => {
    expect(foamShows(FOAM.full, 0)).toBe(true);
  });

  it('half the foam shows on about half the texels: it thins out in clumps, not evenly', () => {
    const mask = new CpuMask(STRIP);
    mask.fillFoam(0.5);
    const s = share(mask, foamed(mask), 0.1, 0.6);
    expect(s).toBeGreaterThan(0.25);
    expect(s).toBeLessThan(0.75);
  });
});

describe('soaping (CPU twin of the foam pass)', { timeout: 30_000 }, () => {
  it('one pass of the foam gun covers its track in foam as tall as the fan, and leaves the dirt as it was', () => {
    const mask = wash(new CpuMask(STRIP), 'soap', sweep(0.4, 0.4, 0.9, 1));
    expect(share(mask, foamed(mask), 0.4 - H + 0.02, 0.4 + H - 0.02)).toBe(1);
    expect(share(mask, foamed(mask), 0.4 + H + 0.03, 0.6)).toBe(0);
    expect(share(mask, foamed(mask), 0.02, 0.4 - H - 0.03)).toBe(0);
    // Under the foam the grime is still all there, and nothing got wet.
    expect(share(mask, shows(mask, 'grime'), 0.3, 0.5)).toBe(1);
    expect(mask.maxWet()).toBe(0);
  });

  it('a flick too quick to count lays no foam, as it would wash nothing', () => {
    const mask = wash(new CpuMask(STRIP), 'soap', sweep(0.4, 0.4, 0.9, 12));
    expect(share(mask, foamed(mask), 0.35, 0.45)).toBe(0);
  });

  it('held still, the foam piles up to its most and no further', () => {
    const mask = wash(new CpuMask(STRIP), 'soap', Array.from({ length: 120 }, () => [0.65, 0.4] as [number, number]));
    const i = Math.round((0.65 - STRIP.x0) / STRIP.texel - 0.5);
    const j = Math.round(0.4 / STRIP.texel - 0.5);
    expect(mask.foamAt(i, j)).toBeCloseTo(FOAM.max, 2);
  });

  it('the 0° jet soaps a narrow track', () => {
    const mask = wash(new CpuMask(STRIP), 'soap', sweep(0.4, 0.4, 0.9, 0.5), JET);
    expect(share(mask, foamed(mask), 0.397, 0.403)).toBe(1);
    expect(share(mask, foamed(mask), 0.43, 0.6)).toBe(0);
  });

  it('back and forth over the strip soaps every texel of it', () => {
    const mask = wash(new CpuMask(STRIP), 'soap', cover(1));
    expect(mask.doneCount('soap')).toBe(mask.cols * mask.rows);
  });
});

describe('rinsing (CPU twin of the soap-boosted dirt pass and the foam pass)', { timeout: 30_000 }, () => {
  it('one pass of water over soaped dirt takes the foam and every layer off together, moss too', () => {
    const mask = soaped();
    mask.fill({ mud: 1, grime: 1, moss: 1 });
    wash(mask, 'rinse', sweep(0.4, 0.4, 0.9, 1));
    const track = [0.4 - H + 0.02, 0.4 + H - 0.02] as const;
    expect(share(mask, foamed(mask), ...track)).toBe(0);
    for (const l of ['mud', 'grime', 'moss'] as const) expect(share(mask, shows(mask, l), ...track)).toBe(0);
    // Above the track the foam and the dirt are still on.
    expect(share(mask, foamed(mask), 0.6, 0.7)).toBe(1);
    expect(share(mask, shows(mask, 'moss'), 0.6, 0.7)).toBe(1);
  });

  it('without soap the same pass leaves the moss on: soap is what loosens it', () => {
    const mask = new CpuMask(STRIP);
    mask.fill({ mud: 1, grime: 1, moss: 1 });
    const tracker = new StrokeTracker();
    for (const [x, y] of sweep(0.4, 0.4, 0.9, 1)) mask.update(dt, tracker.next({ point: new THREE.Vector3(x, y, 0), frame: FRAME.wall, dir: INTO }, FAN));
    expect(share(mask, shows(mask, 'moss'), 0.4 - H + 0.02, 0.4 + H - 0.02)).toBeGreaterThan(0.4);
    expect(share(mask, shows(mask, 'grime'), 0.4 - H + 0.02, 0.4 + H - 0.02)).toBe(1);
  });

  it('the rinse stamp is the same stamp, worth 1 + boost passes on the dirt', () => {
    const stamp = new StrokeTracker().next({ point: new THREE.Vector3(0.5, 0.4, 0), frame: FRAME.wall, dir: INTO }, FAN)!;
    expect(rinseStamp(stamp)).toEqual({ ...stamp, power: FAN.power * (1 + FOAM.boost) });
  });

  it('the water running off a held spot carries foam down in trails below it', () => {
    const mask = soaped();
    const held = Array.from({ length: 150 }, () => [0.65, 0.45] as [number, number]);
    wash(mask, 'rinse', held, JET);
    rest(mask, 'rinse', 3);
    // Below the spot some texels lost their foam to the running water, most kept it.
    const trail = share(mask, (i, j) => !mask.foamed(i, j), 0.2, 0.42, 0.55, 0.75);
    expect(trail).toBeGreaterThan(0.03);
    expect(trail).toBeLessThan(0.6);
    // Far to the side, where nothing ran, all of it stays.
    expect(share(mask, foamed(mask), 0.2, 0.42, 0.85, 0.94)).toBe(1);
  });

  // The two checks below wash the whole strip over and over on the CPU: slow when the machine is busy.
  it('back and forth over the soaped strip leaves it clean: no foam, no dirt', { timeout: 120_000 }, () => {
    const mask = new CpuMask(NARROW);
    mask.fillFoam(FOAM.full);
    wash(mask, 'rinse', cover(1, true));
    rest(mask, 'rinse', 2);
    expect(mask.doneCount('rinse')).toBe(mask.cols * mask.rows);
  });

  it('soaping the dirt and then rinsing it once cleans what two passes of water alone would not', { timeout: 120_000 }, () => {
    const twoStage = new CpuMask(NARROW);
    wash(twoStage, 'soap', cover(1, true));
    wash(twoStage, 'rinse', cover(1, true));
    const water = new CpuMask(NARROW);
    const tracker = new StrokeTracker();
    for (let k = 0; k < 2; k++) {
      for (const [x, y] of cover(1, true)) water.update(dt, tracker.next({ point: new THREE.Vector3(x, y, 0), frame: FRAME.wall, dir: INTO }, FAN));
    }
    expect(twoStage.cleanCount()).toBe(twoStage.cols * twoStage.rows);
    expect(water.cleanCount()).toBeLessThan(water.cols * water.rows);
  });
});

describe('each part in turn (CPU twin: each texel follows its own part\'s stage)', { timeout: 30_000 }, () => {
  // Left of x = 0.65 a part still soaping, right of it one that rinses.
  const MID = 0.65;
  const split = (mask: CpuMask) => mask.setStages((x) => (x < MID ? STAGE_ID.soap : STAGE_ID.rinse));
  const y0 = 0.4 - H + 0.02;
  const y1 = 0.4 + H - 0.02;

  it('the foam gun foams only the part that soaps', () => {
    const mask = wash(split(new CpuMask(STRIP)), 'soap', sweep(0.4, 0.4, 0.9, 1));
    expect(share(mask, foamed(mask), y0, y1, 0.45, MID - 0.01)).toBe(1);
    expect(share(mask, foamed(mask), y0, y1, MID + 0.01, 0.85)).toBe(0);
  });

  it('the water takes the foam off only the part that rinses', () => {
    const mask = split(new CpuMask(STRIP));
    mask.fillFoam(FOAM.full);
    wash(mask, 'rinse', sweep(0.4, 0.4, 0.9, 1));
    expect(share(mask, foamed(mask), y0, y1, 0.45, MID - 0.01)).toBe(1);
    expect(share(mask, foamed(mask), y0, y1, MID + 0.01, 0.85)).toBe(0);
  });
});
