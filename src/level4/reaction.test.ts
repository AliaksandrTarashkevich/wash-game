import { describe, expect, it } from 'vitest';
import { FACE } from './look';
import {
  barkLift,
  barksAhead,
  bowDip,
  dropAt,
  FaceWatch,
  faceHit,
  G,
  REACTION,
  SNEEZE,
  sneezeHead,
  sneezeJolt,
  spinHop,
  spinTurn,
  stillMoving,
  tailWag,
} from './reaction';

const R = REACTION;
const samples = (from: number, to: number, f: (t: number) => number, step = 0.002) => {
  const out: number[] = [];
  for (let t = from; t <= to; t += step) out.push(f(t));
  return out;
};
const signChanges = (xs: number[]) => xs.slice(1).filter((x, i) => Math.sign(x) !== 0 && Math.sign(xs[i]) !== 0 && Math.sign(x) !== Math.sign(xs[i])).length;

describe('the play bow', () => {
  it('drops its chest, lowest at the peak, and is up again before it spins', () => {
    expect(bowDip(0)).toBe(0);
    expect(bowDip(R.bow.peak)).toBeCloseTo(R.bow.dip, 9);
    expect(bowDip(R.bow.length)).toBe(0);
    expect(R.bow.length).toBeLessThanOrEqual(R.spin.start);
    expect(Math.max(...samples(0, R.end, bowDip))).toBeLessThanOrEqual(R.bow.dip + 1e-9);
  });
});

describe('the spin', () => {
  it('turns it once round, always the same way, and leaves it as it stood', () => {
    expect(spinTurn(R.spin.start)).toBe(0);
    expect(spinTurn(R.spin.start + R.spin.length)).toBeCloseTo(2 * Math.PI, 9);
    const turn = samples(0, R.end, spinTurn);
    expect(turn.slice(1).every((a, i) => a >= turn[i] - 1e-12)).toBe(true);
  });

  it('hops twice on the way round, never higher than a hop, and lands', () => {
    const hop = samples(R.spin.start, R.spin.start + R.spin.length, spinHop, 0.001);
    expect(Math.max(...hop)).toBeCloseTo(R.spin.hop, 4);
    // Two hops: two rises off the lawn, a landing between them.
    const lows = hop.slice(1, -1).filter((h, i) => h < hop[i] && h < hop[i + 2]).length;
    expect(lows).toBe(R.spin.hops - 1);
    expect(spinHop(R.spin.start)).toBe(0);
    expect(spinHop(R.spin.start + R.spin.length)).toBe(0);
  });
});

describe('the tail', () => {
  it('wags both ways, quickly, all through the finale, then comes to rest', () => {
    const wag = samples(R.tail.start, R.tail.start + R.tail.length, tailWag);
    expect(Math.max(...wag)).toBeGreaterThan(0.8 * R.tail.swing);
    expect(Math.min(...wag)).toBeLessThan(-0.8 * R.tail.swing);
    expect(signChanges(wag)).toBeGreaterThan(2 * R.tail.hz * R.tail.length * 0.8);
    expect(tailWag(R.tail.start + R.tail.length)).toBe(0);
    expect(tailWag(R.end + 1)).toBe(0);
  });
});

describe('the barks', () => {
  it('are all still ahead when the finale starts, each a little higher', () => {
    const t = 1 / 60;
    const due = barksAhead(t);
    expect(due.map((b) => b.delay)).toEqual(R.barks.map((at) => at - t));
    expect(due[1].pitch).toBeGreaterThan(due[0].pitch);
    expect(due[2].pitch).toBeGreaterThan(due[1].pitch);
  });

  it('skips a bark whose moment has passed, and stays quiet for a puppy posed at its end (the shelf)', () => {
    const t = (R.barks[0] + R.barks[1]) / 2;
    expect(barksAhead(t).map((b) => b.pitch)).toEqual([R.barkPitch[1], R.barkPitch[2]]);
    expect(barksAhead(60)).toEqual([]);
  });

  it('lift its head with each bark, and let it down between', () => {
    for (const at of R.barks) expect(barkLift(at + 0.04)).toBeGreaterThan(0.5 * R.barkLift);
    expect(barkLift((R.barks[0] + R.barks[1]) / 2)).toBe(0);
  });
});

describe('stillMoving', () => {
  it('keeps the game awake until the finale is over', () => {
    expect(stillMoving(0)).toBe(true);
    expect(stillMoving(R.end - 0.01)).toBe(true);
    expect(stillMoving(R.end)).toBe(false);
  });
});

describe('the sneeze', () => {
  it('breathes in nose up, snaps down on the "choo", shakes its head both ways, and settles', () => {
    expect(sneezeHead(SNEEZE.inhale.end).pitch).toBeLessThan(-0.8 * SNEEZE.inhale.lift);
    expect(sneezeHead(SNEEZE.choo.at + SNEEZE.choo.snap).pitch).toBeCloseTo(SNEEZE.choo.dip, 9);
    const roll = samples(SNEEZE.shake.start, SNEEZE.shake.start + SNEEZE.shake.length, (s) => sneezeHead(s).roll, 0.001);
    expect(signChanges(roll)).toBeGreaterThanOrEqual(2 * SNEEZE.shake.hz * SNEEZE.shake.length - 3);
    expect(Math.max(...roll.map(Math.abs))).toBeLessThanOrEqual(SNEEZE.shake.roll);
    expect(sneezeHead(SNEEZE.end)).toEqual({ pitch: 0, roll: 0 });
  });

  it('jolts the body back for a moment at the "choo" only', () => {
    expect(sneezeJolt(SNEEZE.choo.at - 0.01)).toBe(0);
    expect(sneezeJolt(SNEEZE.choo.at + 0.05)).toBeLessThan(-0.5 * SNEEZE.choo.jolt);
    expect(sneezeJolt(SNEEZE.choo.at + 0.3)).toBe(0);
  });
});

describe('FaceWatch', () => {
  const run = (w: FaceWatch, seconds: number, hit: boolean, from = 0) => {
    let sneezes = 0;
    for (let t = 0; t < seconds; t += 1 / 60) if (w.step(1 / 60, hit, from)) sneezes++;
    return sneezes;
  };

  it('turns its face away from the water, the way away from where it comes, and back when it stops', () => {
    const w = new FaceWatch();
    run(w, 0.3, true, 1);
    expect(w.away).toBeGreaterThan(0.9);
    // Water from its left: it turns its nose to its right.
    expect(w.side).toBe(-1);
    run(w, 1.5, false);
    expect(w.away).toBe(0);
  });

  it('sneezes once the water has stayed on its face a moment, and not again until it has its breath back', () => {
    const w = new FaceWatch();
    expect(run(w, SNEEZE.after - 0.05, true)).toBe(0);
    expect(run(w, 0.1, true)).toBe(1);
    expect(w.sneeze).toBeGreaterThanOrEqual(0);
    expect(run(w, SNEEZE.cooldown - 0.2, true)).toBe(0);
    expect(run(w, SNEEZE.after + 0.4, true)).toBe(1);
  });

  it("doesn't sneeze at a quick pass over its face", () => {
    const w = new FaceWatch();
    let sneezes = 0;
    for (let i = 0; i < 10; i++) sneezes += run(w, 0.2, true) + run(w, 0.3, false);
    expect(sneezes).toBe(0);
  });

  it('is still for "Wash again"', () => {
    const w = new FaceWatch();
    run(w, 1, true);
    w.reset();
    expect(w.moving).toBe(false);
  });
});

describe('faceHit', () => {
  it('is its nose and its eyes, from the front', () => {
    expect(faceHit(FACE.nose, [0, 0, 1])).toBe(true);
    expect(faceHit(FACE.eye, [0.3, 0.2, 0.9])).toBe(true);
    expect(faceHit([0, FACE.eye[1], FACE.eye[2]], [0, 0.2, 0.95])).toBe(true);
  });

  it('is not the back of its head, its chest, or fur that looks away', () => {
    expect(faceHit([0, 0.8, 0.2], [0, 0.7, -0.7])).toBe(false);
    expect(faceHit([0, 0.4, 0.45], [0, 0, 1])).toBe(false);
    expect(faceHit(FACE.nose, [1, 0, 0])).toBe(false);
  });
});

describe('dropAt', () => {
  const d = { from: [0, 0.6, 0] as const, velocity: [1, 2, 0] as const, delay: 0.1 };

  it('sets off at its moment, and falls', () => {
    expect(dropAt(d, 0.05, 0.6)).toBeNull();
    expect(dropAt(d, 0.1, 0.6)!.position).toEqual([0, 0.6, 0]);
    const b = dropAt(d, 0.3, 0.6)!;
    expect(b.position[0]).toBeCloseTo(0.2, 6);
    expect(b.position[1]).toBeCloseTo(0.6 + 0.4 - 0.5 * G * 0.04, 6);
  });

  it('fades out over its short life', () => {
    expect(dropAt(d, 0.1, 0.6)!.alpha).toBeCloseTo(1, 6);
    expect(dropAt(d, 0.1 + 0.6 * 0.9, 0.6)!.alpha).toBeLessThan(0.3);
    expect(dropAt(d, 0.1 + 0.6 + 0.01, 0.6)).toBeNull();
  });
});
