import { describe, expect, it } from 'vitest';
import { FLIGHT, HOP, Hub, flightPose, shelfOpacity, type Pose } from './hub';

describe('the hub: the shelf and the table', () => {
  it('starts on the shelf or straight at the table, as asked', () => {
    const shelf = new Hub('shelf');
    expect(shelf.mode).toBe('shelf');
    expect(shelf.t).toBe(0);
    const play = new Hub('play');
    expect(play.mode).toBe('play');
    expect(play.t).toBe(1);
  });

  it('flies a diorama from the shelf to the table, then plays', () => {
    const hub = new Hub('shelf');
    expect(hub.play()).toBe(true);
    expect(hub.mode).toBe('toPlay');
    expect(hub.update(FLIGHT / 2)).toBe(null);
    expect(hub.t).toBeCloseTo(0.5, 9);
    expect(hub.flying).toBe(true);
    expect(hub.update(FLIGHT / 2)).toBe('play');
    expect(hub.mode).toBe('play');
    expect(hub.t).toBe(1);
    expect(hub.flying).toBe(false);
  });

  it('flies it back to the shelf', () => {
    const hub = new Hub('play');
    expect(hub.shelf()).toBe(true);
    expect(hub.mode).toBe('toShelf');
    hub.update(FLIGHT / 4);
    expect(hub.t).toBeCloseTo(0.75, 9);
    expect(hub.update(FLIGHT)).toBe('shelf');
    expect(hub.mode).toBe('shelf');
    expect(hub.t).toBe(0);
  });

  it('takes no new orders mid-flight, and none that make no sense', () => {
    const hub = new Hub('shelf');
    expect(hub.shelf()).toBe(false);
    hub.play();
    expect(hub.play()).toBe(false);
    expect(hub.shelf()).toBe(false);
    hub.update(FLIGHT);
    expect(hub.play()).toBe(false);
  });

  it('stands still when nothing flies', () => {
    const hub = new Hub('shelf');
    expect(hub.update(1)).toBe(null);
    expect(hub.t).toBe(0);
  });
});

describe('the flight', () => {
  const shelf: Pose = { x: -0.8, y: 0.5, z: -0.3, scale: 0.35, yaw: 0.3 };
  const table: Pose = { x: 0, y: 0.18, z: 0, scale: 1, yaw: 0 };

  it('starts exactly on the shelf and ends exactly at the table', () => {
    expect(flightPose(shelf, table, 0)).toEqual(shelf);
    expect(flightPose(shelf, table, 1)).toEqual(table);
  });

  it('hops: halfway, it is HOP above the straight line', () => {
    const mid = flightPose(shelf, table, 0.5);
    expect(mid.y).toBeCloseTo((shelf.y + table.y) / 2 + HOP, 9);
    expect(mid.x).toBeCloseTo((shelf.x + table.x) / 2, 9);
  });

  it('grows at an even rate: halfway, its scale is the geometric mean', () => {
    expect(flightPose(shelf, table, 0.5).scale).toBeCloseTo(Math.sqrt(shelf.scale * table.scale), 9);
    let last = 0;
    for (let t = 0; t <= 1; t += 0.05) {
      const s = flightPose(shelf, table, t).scale;
      expect(s).toBeGreaterThanOrEqual(last);
      last = s;
    }
  });
});

describe('the shelf fading away', () => {
  it('is all there on the shelf and gone by halfway to the table', () => {
    expect(shelfOpacity(0)).toBe(1);
    expect(shelfOpacity(0.5)).toBe(0);
    expect(shelfOpacity(1)).toBe(0);
    expect(shelfOpacity(0.25)).toBeGreaterThan(0);
    expect(shelfOpacity(0.25)).toBeLessThan(1);
  });
});
