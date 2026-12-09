import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CpuMask, type Layer } from './cpuMask';
import { FACE, PASS, SETTLE, facing, sprayInputs, sprayNormal, spotWork } from './mask';
import { StrokeTracker } from './stamp';
import { layoutAtlas, patchSeed } from './atlas';
import { FRAME, wallFrames } from '../level1/frames';
import { NOZZLES, type Nozzle } from '../spray/nozzles';
import { HEADER, wallHeight } from '../wall';

const dt = 1 / 60;
const front = layoutAtlas(wallFrames()).find((p) => p.frame === FRAME.wall && p.axis === 4)!;
/** A strip of the face, its full height, at 2.5 mm per texel. */
const STRIP = { x0: 0.35, x1: 0.95, texel: 0.0025, seed: patchSeed(front.index) };
/** Square into the face. */
const INTO = new THREE.Vector3(0, 0, -1);
const FAN = NOZZLES.fan25;
const JET = NOZZLES.jet0;
/** Half the fan's strip: 12.5 cm. */
const H = FAN.spot.h / 2;
/** A normal pass: 1 m/s, about 500 px a second on screen at the starting view. */
const NORMAL = 1;

type Path = [number, number][];

/** Sprays along `path`, one face point per frame. */
function spray(mask: CpuMask, path: Path, nozzle: Nozzle = FAN, step = dt, dir = INTO, turn = 0): CpuMask {
  const tracker = new StrokeTracker();
  for (const [x, y] of path) mask.update(step, tracker.next({ point: new THREE.Vector3(x, y, 0), frame: FRAME.wall, dir }, nozzle, turn));
  return mask;
}

/** Lets the wall rest: the water runs off and it dries. */
function rest(mask: CpuMask, seconds: number): CpuMask {
  for (let t = 0; t < seconds; t += dt) mask.update(dt, null);
  return mask;
}

/** The strip covered in only the given layers. */
function covered(amounts: Partial<Record<Layer, number>>): CpuMask {
  const mask = new CpuMask(STRIP);
  mask.fill({ mud: 0, grime: 0, moss: 0, ...amounts });
  return mask;
}

/** One sweep along y from x0 to x1 (either way) at `speed` m/s, a point per frame. */
function sweep(y: number, x0: number, x1: number, speed: number): Path {
  const path: Path = [];
  const n = Math.ceil(Math.abs(x1 - x0) / (speed * dt));
  for (let k = 0; k <= n; k++) path.push([x0 + ((x1 - x0) * k) / n, y]);
  return path;
}

/** n passes back and forth along y over x 0.45..0.85. */
function passes(n: number, y: number, speed: number): Path {
  const path: Path = [];
  for (let k = 0; k < n; k++) path.push(...(k % 2 ? sweep(y, 0.85, 0.45, speed) : sweep(y, 0.45, 0.85, speed)));
  return path;
}

/** The share of texels between heights y0 and y1, away from where the passes turn, that show a layer. */
function share(mask: CpuMask, layer: Layer, y0: number, y1: number, x0 = 0.5, x1 = 0.8): number {
  let n = 0;
  let shows = 0;
  for (let j = 0; j < mask.rows; j++) {
    if (mask.y(j) < y0 || mask.y(j) > y1) continue;
    for (let i = 0; i < mask.cols; i++) {
      if (mask.x(i) < x0 || mask.x(i) > x1) continue;
      n++;
      if (mask.shows(layer, i, j)) shows++;
    }
  }
  return shows / n;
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

describe('the spot sweeping over a texel', () => {
  const half = (n: Nozzle) => [n.spot.w / 2, n.spot.h / 2] as const;

  /** Sums spotWork for a texel at (qx, qy) while the spot slides along x from −0.3 to 0.3 at `speed`, in frames of `step` s. */
  function across(qx: number, qy: number, speed: number, step: number, nozzle: Nozzle = FAN): { pass: number; inside: number } {
    const inside = [0];
    let pass = 0;
    let time = 0;
    for (let x = -0.3; x < 0.3; x += speed * step) {
      pass += spotWork(qx - x, qy, speed * step, 0, half(nozzle), nozzle.spot.round, step, inside);
      time += inside[0];
    }
    return { pass, inside: time };
  }

  it('counts one whole pass for every texel it crosses, at any speed it counts at and any frame rate', () => {
    for (const step of [1 / 30, 1 / 60, 1 / 144]) {
      for (const speed of [0.05, 0.4, 1.5, 3.5]) {
        expect(across(0.001, 0, speed, step).pass).toBeCloseTo(1, 6);
        // Right by the strip's end it is still a whole pass, so the track's edge is crisp; just past it, nothing.
        expect(across(0.001, H - 0.0005, speed, step).pass).toBeCloseTo(1, 6);
        expect(across(0.001, H + 0.0005, speed, step).pass).toBe(0);
      }
    }
  });

  it('counts a pass too quick to clean for nothing, and a quick one for part of a pass', () => {
    const tooQuick = FAN.spot.w / PASS.fast[0];
    expect(across(0, 0, tooQuick * 1.05, dt).pass).toBe(0);
    const quick = across(0, 0, FAN.spot.w / ((PASS.fast[0] + PASS.fast[1]) / 2), dt).pass;
    expect(quick).toBeGreaterThan(0.2);
    expect(quick).toBeLessThan(0.8);
  });

  it('times how long the texel was under the spot', () => {
    expect(across(0, 0, 0.5, dt).inside).toBeCloseTo(FAN.spot.w / 0.5, 6);
    // Holding still: every frame under the spot counts.
    const inside = [0];
    expect(spotWork(0, 0.05, 0, 0, half(FAN), false, dt, inside)).toBe(0);
    expect(inside[0]).toBe(dt);
    spotWork(0, H + 0.005, 0, 0, half(FAN), false, dt, inside);
    expect(inside[0]).toBe(0);
  });

  it('the round jet counts one pass across its whole width when slow, and across most of it at a normal pace', () => {
    const r = JET.spot.w / 2;
    expect(across(0, 0, NORMAL, dt, JET).pass).toBeCloseTo(1, 6);
    expect(across(0, r * 0.98, 0.1, dt, JET).pass).toBeCloseTo(1, 6);
    expect(across(0, r * 1.02, 0.1, dt, JET).pass).toBe(0);
    // At its very edge the jet crosses a texel quickly, so a normal pass softens the track's edges a little.
    expect(across(0, r * 0.9, NORMAL, dt, JET).pass).toBeCloseTo(1, 6);
  });
});

describe("the stream on a brick's rounded edges", () => {
  // Water from the default view: into the wall and down, 13° from above. `back` points back up the stream.
  const back = new THREE.Vector3(0, Math.sin(0.2269), Math.cos(0.2269));
  const meets = (n: THREE.Vector3) => facing(sprayNormal(n).dot(back));

  it('washes a rounded lower edge with its face, though it leans away from the stream', () => {
    const edge = new THREE.Vector3(0, -0.995, 0.1).normalize();
    expect(facing(edge.dot(back))).toBe(0);
    expect(meets(edge)).toBeGreaterThan(0.95);
  });

  it('leaves faces, tops and what faces straight down as they were', () => {
    expect(meets(new THREE.Vector3(0, 0, 1))).toBe(facing(back.z));
    expect(sprayNormal(new THREE.Vector3(0, 0.6, 0.8)).toArray()).toEqual([0, 0.6, 0.8]);
    expect(meets(new THREE.Vector3(0, -1, 0))).toBe(0);
  });
});

describe('a layer per pass (CPU twin)', () => {
  it('one pass of the fan takes the mud off along an even track as tall as its strip, with crisp edges', () => {
    const mask = spray(covered({ mud: 0.95 }), passes(1, 0.45, NORMAL));
    expect(share(mask, 'mud', 0.45 - H + 0.01, 0.45 + H - 0.01)).toBe(0);
    expect(share(mask, 'mud', 0.45 + H + 0.01, 0.45 + H + 0.03)).toBe(1);
    expect(share(mask, 'mud', 0.45 - H - 0.03, 0.45 - H - 0.01)).toBe(1);
  });

  it('one pass takes the grime off, a brisk one too', () => {
    expect(share(spray(covered({ grime: 0.95 }), passes(1, 0.45, NORMAL)), 'grime', 0.38, 0.52)).toBe(0);
    // About 1500 px a second on screen: m2 at first counted that as a sixth of a pass.
    expect(share(spray(covered({ grime: 0.95 }), passes(1, 0.45, 3)), 'grime', 0.38, 0.52)).toBe(0);
  });

  it('moss takes two passes', () => {
    expect(share(spray(covered({ moss: 0.95 }), passes(1, 0.45, NORMAL)), 'moss', 0.38, 0.52)).toBeGreaterThan(0.3);
    expect(share(spray(covered({ moss: 0.95 }), passes(2, 0.45, NORMAL)), 'moss', 0.38, 0.52)).toBe(0);
  });

  /** Holds a nozzle still on a strip covered in one layer: seconds until the middle of its spot shows none of it. */
  function clearTime(nozzle: Nozzle, layer: Layer): number {
    const mask = covered({ [layer]: 0.95 });
    const tracker = new StrokeTracker();
    const at = { point: new THREE.Vector3(0.65, 0.45, 0), frame: FRAME.wall, dir: INTO };
    const w = nozzle.spot.w / 4;
    const h = nozzle.spot.h / 4;
    for (let t = dt; t < 4; t += dt) {
      mask.update(dt, tracker.next(at, nozzle));
      if (share(mask, layer, 0.45 - h, 0.45 + h, 0.65 - w, 0.65 + w) === 0) return t;
    }
    return Infinity;
  }

  it('moss comes off in about half a second held still, and the 0° jet takes it off at least twice as fast', () => {
    const fan = clearTime(FAN, 'moss');
    expect(fan).toBeGreaterThan(0.35);
    expect(fan).toBeLessThan(0.75);
    expect(clearTime(JET, 'moss')).toBeLessThan(fan / 2);
  });

  it('one pass of the 0° jet takes the moss off its narrow track', () => {
    const mask = spray(covered({ moss: 0.95 }), passes(1, 0.45, NORMAL), JET);
    expect(share(mask, 'moss', 0.445, 0.455)).toBeLessThan(0.05);
    expect(share(mask, 'moss', 0.47, 0.5)).toBe(1);
  });

  it('takes the layers off from the top: the mud first, then the grime under it', () => {
    const one = spray(covered({ mud: 0.95, grime: 0.95 }), passes(1, 0.45, NORMAL));
    expect(share(one, 'mud', 0.38, 0.52)).toBe(0);
    expect(share(one, 'grime', 0.38, 0.52)).toBeGreaterThan(0.8);
    expect(share(spray(covered({ mud: 0.95, grime: 0.95 }), passes(3, 0.45, NORMAL)), 'grime', 0.38, 0.52)).toBe(0);
  });

  it('a flick too quick to count leaves the dirt on, and a very quick swipe takes only some', () => {
    // At exactly `speed`, a point per frame (passes() rounds the speed to fit its points).
    const rightAt = (speed: number): Path => Array.from({ length: 8 }, (_, k) => [0.42 + k * speed * dt, 0.45]);
    // Twice FEEL.swipe and faster counts for nothing; halfway between that and FEEL.swipe, for half a pass.
    expect(share(spray(covered({ mud: 0.95 }), rightAt((FAN.spot.w / PASS.fast[0]) * 1.1)), 'mud', 0.38, 0.52)).toBe(1);
    const quick = share(spray(covered({ mud: 0.95 }), rightAt(FAN.spot.w / ((PASS.fast[0] + PASS.fast[1]) / 2))), 'mud', 0.38, 0.52);
    expect(quick).toBeGreaterThan(0.05);
    expect(quick).toBeLessThan(0.9);
  });

  it('wets the whole strip from the very first frame, and only a narrow band around it', () => {
    const mask = spray(new CpuMask(STRIP), [[0.65, 0.45]]);
    expect(mask.wetAt(0.65, 0.45)).toBeGreaterThanOrEqual(1);
    expect(mask.wetAt(0.65, 0.45 + H - 0.005)).toBeGreaterThanOrEqual(1);
    expect(mask.wetAt(0.65, 0.45 - H + 0.005)).toBeGreaterThanOrEqual(1);
    expect(mask.wetAt(0.65 + 0.05, 0.45)).toBe(0);
  });

  it('shows clean wall within the first frames of a pass', () => {
    const mask = spray(covered({ mud: 0.95 }), sweep(0.45, 0.6, 0.7, NORMAL).slice(0, 2));
    expect(share(mask, 'mud', 0.4, 0.5, 0.59, 0.63)).toBeLessThan(0.9);
  });
});

// These run seconds of spraying on a CPU mask; on a busy machine they need more than the default 5 s.
describe('dirt mask (CPU twin of the GPU passes)', { timeout: 30_000 }, () => {
  it('a frantic wave over the wall cleans less than steady passes in the same time', () => {
    const steady = rest(spray(new CpuMask(STRIP), serpentine(0.5, 4)), 10).cleanCount();
    const quick = rest(spray(new CpuMask(STRIP), serpentine(9, 4)), 10).cleanCount();
    expect(steady).toBeGreaterThan(0);
    // The spot itself takes nothing at that speed; what comes clean is the runoff's trails down the wet wall.
    expect(quick).toBeLessThan(steady * 0.5);
  });

  it('running water cuts thin clean trails below a slowly washed stripe', () => {
    const mask = rest(spray(new CpuMask(STRIP), sweep(0.45, 0.45, 0.85, 0.1)), 10);
    const below = Math.floor((0.3 / FACE.H) * mask.rows);
    let under = 0;
    let trails = 0;
    for (let i = 0; i < mask.cols; i++) {
      if (mask.x(i) < 0.5 || mask.x(i) > 0.8) continue;
      under++;
      if (!mask.dirty(i, below)) trails++;
    }
    expect(trails).toBeGreaterThanOrEqual(3);
    expect(trails).toBeLessThan(under * 0.4);
  });

  it('is dry again by the time the pass stops', () => {
    expect(rest(spray(new CpuMask(STRIP), sweep(0.5, 0.45, 0.85, 0.1)), SETTLE + 1).maxWet()).toBe(0);
  });

  it('water that only grazes a surface barely cleans it', () => {
    const skim = new THREE.Vector3(1, 0, -0.08).normalize();
    const square = spray(new CpuMask(STRIP), passes(1, 0.5, 0.3)).cleanCount();
    const grazing = spray(new CpuMask(STRIP), passes(1, 0.5, 0.3), FAN, dt, skim).cleanCount();
    expect(square).toBeGreaterThan(0);
    expect(grazing).toBeLessThan(square * 0.25);
  });
});

describe('the starting dirt (CPU twin)', () => {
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

describe('the fan turned across the sweep', () => {
  it('turned a quarter, its strip lies level', () => {
    const stamp = { a: new THREE.Vector3(), b: new THREE.Vector3(), dir: INTO.clone(), frame: FRAME.wall, half: [0.0075, H] as [number, number], round: false, power: 1, wet: true };
    expect(sprayInputs(dt, stamp).spread.y).toBeCloseTo(1, 6);
    const level = sprayInputs(dt, { ...stamp, turn: Math.PI / 2 });
    expect(Math.abs(level.spread.x)).toBeCloseTo(1, 6);
    expect(Math.abs(level.across.y)).toBeCloseTo(1, 6);
  });

  it('turned level, one pass swept down the wall takes the mud off along a track as wide as the strip', () => {
    const down: Path = [];
    const n = Math.ceil(0.75 / (NORMAL * dt));
    for (let k = 0; k <= n; k++) down.push([0.65, 0.95 - (0.75 * k) / n]);
    const mask = spray(covered({ mud: 0.95 }), down, FAN, dt, INTO, Math.PI / 2);
    expect(share(mask, 'mud', 0.45, 0.7, 0.65 - H + 0.01, 0.65 + H - 0.01)).toBe(0);
    expect(share(mask, 'mud', 0.45, 0.7, 0.65 + H + 0.01, 0.65 + H + 0.03)).toBe(1);
    expect(share(mask, 'mud', 0.45, 0.7, 0.65 - H - 0.03, 0.65 - H - 0.01)).toBe(1);
  });
});
