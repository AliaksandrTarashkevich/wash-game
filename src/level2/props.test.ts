import { describe, expect, it } from 'vitest';
import { toPigLocal } from './look';
import { PIG } from './pig';
import { outline, PROPS } from './props';

const pigPlace = { origin: [PIG.spot.x, 0, PIG.spot.z] as const, turn: PIG.turn };

/** Where a ground point (turntable x, z) is against the pig's footprint, an ellipse round it grown by `margin`: under 1 is inside. */
function againstPig([x, z]: readonly [number, number], margin: number): number {
  const [qx, , qz] = toPigLocal([x, 0, z], pigPlace);
  return Math.hypot(qx / (PIG.size.width / 2 + margin), qz / (PIG.size.length / 2 + margin));
}

const BOTH = ['fence', 'bucket'] as const;

describe('the fence and the bucket by the pig', () => {
  it("stand on the lawn, clear of the turntable's rim", () => {
    for (const k of BOTH) for (const [x, z] of outline(k)) expect(Math.hypot(x, z)).toBeLessThan(0.9);
  });

  it('stand clear of the pig, so the stream gets in between', () => {
    for (const k of BOTH) for (const p of outline(k)) expect(againstPig(p, 0.08)).toBeGreaterThan(1);
  });

  it('stand clear of each other', () => {
    const [fx, fz] = PROPS.fence.at;
    const [bx, bz] = PROPS.bucket.at;
    expect(Math.hypot(fx - bx, fz - bz)).toBeGreaterThan(PROPS.fence.half[0] + PROPS.bucket.r + 0.1);
  });

  it("stand where the concept has them: the fence on the pig's far side by its head, the bucket on its near side by its tail", () => {
    // The camera starts on the pig's left (its +x), three quarters on, its head to the camera's left.
    const [fx, , fz] = toPigLocal([PROPS.fence.at[0], 0, PROPS.fence.at[1]], pigPlace);
    const [bx, , bz] = toPigLocal([PROPS.bucket.at[0], 0, PROPS.bucket.at[1]], pigPlace);
    expect(fx).toBeLessThan(0);
    expect(fz).toBeGreaterThan(0);
    expect(bx).toBeGreaterThan(0);
    expect(bz).toBeLessThan(0);
  });

  it('runs the fence along the pig, its long side to the pig and the camera', () => {
    // A node turned by `turn` about y carries its own +x to (cos, 0, -sin).
    const along = [Math.cos(PROPS.fence.turn), -Math.sin(PROPS.fence.turn)];
    const ahead = [Math.sin(PIG.turn), Math.cos(PIG.turn)];
    expect(Math.abs(along[0] * ahead[0] + along[1] * ahead[1])).toBeGreaterThan(0.95);
  });

  it("outlines the fence as its rails' length and its posts' depth, and the bucket as its rim", () => {
    const f = outline('fence');
    const [fx, fz] = PROPS.fence.at;
    const far = Math.max(...f.map(([x, z]) => Math.hypot(x - fx, z - fz)));
    expect(far).toBeCloseTo(Math.hypot(PROPS.fence.half[0], PROPS.fence.half[1]), 6);
    const [bx, bz] = PROPS.bucket.at;
    for (const [x, z] of outline('bucket')) expect(Math.hypot(x - bx, z - bz)).toBeCloseTo(PROPS.bucket.r, 9);
  });
});
