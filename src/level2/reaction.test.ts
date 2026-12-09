import { describe, expect, it } from 'vitest';
import { droplet, oinksAhead, REACTION, shakeRoll, stillMoving, tailSwing } from './reaction';

const R = REACTION;
const samples = (from: number, to: number, f: (t: number) => number, step = 0.002) => {
  const out: number[] = [];
  for (let t = from; t <= to; t += step) out.push(f(t));
  return out;
};
const signChanges = (xs: number[]) => xs.slice(1).filter((x, i) => Math.sign(x) !== 0 && Math.sign(xs[i]) !== 0 && Math.sign(x) !== Math.sign(xs[i])).length;
const peak = (xs: number[]) => Math.max(...xs.map(Math.abs));

describe('the shake', () => {
  it('waits for the brace, and is over when it ends', () => {
    expect(shakeRoll(0)).toBe(0);
    expect(shakeRoll(R.brace)).toBe(0);
    expect(shakeRoll(R.brace + R.shake)).toBeCloseTo(0, 9);
    expect(shakeRoll(R.brace + R.shake + 0.5)).toBe(0);
  });

  it('rolls the body back and forth about as often as it shakes per second', () => {
    const turns = signChanges(samples(R.brace, R.brace + R.shake, shakeRoll));
    expect(turns).toBeGreaterThanOrEqual(Math.floor(2 * R.hz * R.shake) - 2);
    expect(turns).toBeLessThanOrEqual(Math.ceil(2 * R.hz * R.shake) + 1);
  });

  it('starts hard and dies down, never past its roll', () => {
    const third = R.shake / 3;
    const first = peak(samples(R.brace, R.brace + third, shakeRoll));
    const last = peak(samples(R.brace + 2 * third, R.brace + R.shake, shakeRoll));
    expect(first).toBeGreaterThan(3 * last);
    expect(peak(samples(0, R.end, shakeRoll))).toBeLessThanOrEqual(R.roll);
  });
});

describe('the tail', () => {
  it('wiggles both ways once the shake is under way, then comes to rest', () => {
    expect(tailSwing(R.tail.start)).toBe(0);
    const swing = samples(R.tail.start, R.tail.start + R.tail.length, tailSwing);
    expect(Math.max(...swing)).toBeGreaterThan(0.5 * R.tail.swing);
    expect(Math.min(...swing)).toBeLessThan(-0.5 * R.tail.swing);
    expect(tailSwing(R.tail.start + R.tail.length)).toBeCloseTo(0, 9);
    expect(tailSwing(R.end + 1)).toBe(0);
  });
});

describe('the droplets', () => {
  const d = { from: [0, 0.6, 0] as const, velocity: [1, 2, 0] as const, delay: 0.1 };

  it('fly off once their moment comes, and fall', () => {
    expect(droplet(d, R.brace + 0.05)).toBeNull();
    const a = droplet(d, R.brace + 0.1)!;
    expect(a.position).toEqual([0, 0.6, 0]);
    const b = droplet(d, R.brace + 0.3)!;
    // 0.2 s out: 0.2 m across, up 0.4 m less what gravity takes back.
    expect(b.position[0]).toBeCloseTo(0.2, 6);
    expect(b.position[1]).toBeCloseTo(0.6 + 0.4 - 0.5 * 9.8 * 0.04, 6);
  });

  it('fade out over their short life', () => {
    expect(droplet(d, R.brace + 0.1)!.alpha).toBeCloseTo(1, 6);
    expect(droplet(d, R.brace + 0.1 + R.drops.life * 0.9)!.alpha).toBeLessThan(0.3);
    expect(droplet(d, R.brace + 0.1 + R.drops.life + 0.01)).toBeNull();
  });
});

describe('stillMoving', () => {
  it('keeps the game awake until the reaction is over', () => {
    expect(stillMoving(0)).toBe(true);
    expect(stillMoving(R.end - 0.01)).toBe(true);
    expect(stillMoving(R.end)).toBe(false);
  });
});

describe('the oinks', () => {
  it('are both still ahead when the reaction starts, the second a little higher', () => {
    const t = 1 / 60;
    const due = oinksAhead(t);
    expect(due.map((o) => o.delay)).toEqual([R.oinks[0] - t, R.oinks[1] - t]);
    expect(due[1].pitch).toBeGreaterThan(due[0].pitch);
  });

  it('skips an oink whose moment has passed', () => {
    const t = (R.oinks[0] + R.oinks[1]) / 2;
    expect(oinksAhead(t)).toEqual([{ delay: R.oinks[1] - t, pitch: R.oinkPitch[1] }]);
  });

  it('stays quiet for a pig posed at its end, as the shelf poses a level finished on an earlier visit', () => {
    expect(oinksAhead(60)).toEqual([]);
  });
});
