import { describe, expect, it } from 'vitest';
import { COURSES, WALL, frontBricks, wallHeight } from './wall';

describe('the wall laid on the mural', () => {
  it('has 17 courses rising from the foot of the wall', () => {
    expect(WALL.rows).toBe(17);
    expect(COURSES).toHaveLength(18);
    expect(COURSES[0]).toBe(0);
    for (let r = 0; r < 17; r++) {
      const h = COURSES[r + 1] - COURSES[r];
      expect(h).toBeGreaterThan(0.04);
      expect(h).toBeLessThan(0.06);
    }
    expect(COURSES[17]).toBeCloseTo(wallHeight(), 6);
  });

  it('keeps every front brick inside the face, at a brick-like length', () => {
    const bricks = frontBricks();
    for (const b of bricks) {
      expect(b.x0).toBeGreaterThanOrEqual(0);
      expect(b.x1).toBeLessThanOrEqual(WALL.W + 1e-9);
      const len = b.x1 - b.x0;
      const cut = b.x0 === 0 || Math.abs(b.x1 - WALL.W) < 1e-9;
      expect(len).toBeGreaterThanOrEqual(cut ? 0.02 : 0.07);
      expect(len).toBeLessThanOrEqual(0.19);
    }
    // The courses tile the face without gaps.
    for (let r = 0; r < WALL.rows; r++) {
      const row = bricks.filter((b) => b.row === r);
      expect(row[0].x0).toBe(0);
      expect(row[row.length - 1].x1).toBeCloseTo(WALL.W, 9);
      for (let i = 1; i < row.length; i++) expect(row[i].x0).toBe(row[i - 1].x1);
    }
  });

  it('staggers the joints of neighbouring courses', () => {
    const joints = (r: number) => frontBricks().filter((b) => b.row === r && b.x0 > 0).map((b) => b.x0);
    for (let r = 0; r < WALL.rows - 1; r++) {
      const above = joints(r + 1);
      for (const j of joints(r)) for (const a of above) expect(Math.abs(j - a)).toBeGreaterThan(0.01);
    }
  });
});
