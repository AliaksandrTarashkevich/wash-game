import { describe, expect, it } from 'vitest';
import { FLIGHT, HOP, Hub, LAND, SQUASH, cameraProgress, flightPose, nearTurn, shelfOpacity, smootherstep, type Pose } from './hub';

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

  it('counts each flight from where it took off, either way', () => {
    const hub = new Hub('shelf');
    expect(hub.progress).toBe(1);
    hub.play();
    hub.update(FLIGHT / 4);
    expect(hub.progress).toBeCloseTo(0.25, 9);
    hub.update(FLIGHT);
    hub.shelf();
    hub.update(FLIGHT / 4);
    expect(hub.progress).toBeCloseTo(0.25, 9);
  });
});

describe('the flight', () => {
  const shelf: Pose = { x: -0.8, y: 0.5, z: -0.3, scale: 0.35, yaw: 0.3, squash: 0 };
  const table: Pose = { x: 0, y: 0, z: 0, scale: 1, yaw: 0, squash: 0 };
  const line = (p: number) => {
    const k = smootherstep(Math.min(1, p / LAND));
    return shelf.y + (table.y - shelf.y) * k;
  };

  it('starts exactly on the shelf and ends exactly at the table', () => {
    expect(flightPose(shelf, table, 0)).toEqual(shelf);
    expect(flightPose(shelf, table, 1)).toEqual(table);
  });

  it('lifts off at once, with no wait on the plank', () => {
    expect(flightPose(shelf, table, 0.02).y).toBeGreaterThan(shelf.y + 0.01);
  });

  it('hops HOP over the straight line, its top early in the flight, and touches down at LAND', () => {
    let top = 0;
    let topAt = 0;
    for (let p = 0; p <= LAND; p += 0.005) {
      const over = flightPose(shelf, table, p).y - line(p);
      if (over > top) [top, topAt] = [over, p];
    }
    expect(top).toBeCloseTo(HOP, 3);
    expect(topAt).toBeLessThan(LAND / 2);
    const down = flightPose(shelf, table, LAND);
    expect(down.x).toBeCloseTo(table.x, 9);
    expect(down.y).toBeCloseTo(table.y, 9);
    expect(down.scale).toBeCloseTo(table.scale, 9);
  });

  it('squashes a little as it lands, then settles back to its shape', () => {
    let most = 0;
    for (let p = 0; p <= 1; p += 0.01) {
      const q = flightPose(shelf, table, p).squash;
      if (p <= LAND) expect(q).toBe(0);
      most = Math.max(most, q);
    }
    expect(most).toBeGreaterThan(SQUASH.down / 2);
    expect(most).toBeLessThanOrEqual(SQUASH.down);
    expect(flightPose(shelf, table, 0.999).squash).toBeLessThan(SQUASH.down / 10);
  });

  it('grows at an even rate by ratio: halfway through the air, its scale is the geometric mean', () => {
    expect(flightPose(shelf, table, LAND / 2).scale).toBeCloseTo(Math.sqrt(shelf.scale * table.scale), 9);
    let last = 0;
    for (let p = 0; p <= 1; p += 0.05) {
      const s = flightPose(shelf, table, p).scale;
      expect(s).toBeGreaterThanOrEqual(last);
      last = s;
    }
  });

  it('flies back the same way, the other way round', () => {
    const there = flightPose(table, shelf, 0.3);
    expect(there.y).toBeGreaterThan(Math.max(shelf.y, table.y) - 0.3);
    expect(flightPose(table, shelf, 1)).toEqual(shelf);
  });
});

describe('the shelf fading as a diorama flies', () => {
  it('is all there on the shelf and gone at the table', () => {
    expect(shelfOpacity('shelf', 1)).toBe(1);
    expect(shelfOpacity('play', 1)).toBe(0);
  });

  it('fades out at once on the way to the table, gone before halfway', () => {
    expect(shelfOpacity('toPlay', 0)).toBe(1);
    expect(shelfOpacity('toPlay', 0.25)).toBeGreaterThan(0);
    expect(shelfOpacity('toPlay', 0.25)).toBeLessThan(1);
    expect(shelfOpacity('toPlay', 0.5)).toBe(0);
  });

  it('fades back in on the way home, whole before the diorama lands', () => {
    expect(shelfOpacity('toShelf', 0.2)).toBe(0);
    expect(shelfOpacity('toShelf', 0.5)).toBeGreaterThan(0);
    expect(shelfOpacity('toShelf', LAND - 0.05)).toBe(1);
  });
});

describe('the camera on a flight', () => {
  it('leaves a beat after the diorama, and arrives with it', () => {
    expect(cameraProgress(0)).toBe(0);
    expect(cameraProgress(0.05)).toBe(0);
    expect(cameraProgress(1)).toBe(1);
  });

  it('is still settling when the diorama touches down', () => {
    expect(cameraProgress(LAND)).toBeGreaterThan(0.9);
    expect(cameraProgress(LAND)).toBeLessThan(1);
  });

  it('never goes back', () => {
    let last = 0;
    for (let p = 0; p <= 1; p += 0.02) {
      expect(cameraProgress(p)).toBeGreaterThanOrEqual(last);
      last = cameraProgress(p);
    }
  });
});

describe('a table spun round many times', () => {
  it('goes home the short way: the same turn, within half a turn of its rest', () => {
    for (const yaw of [7, -3.5, 0.2, 40.1, -25]) {
      const near = nearTurn(yaw, 0.3);
      expect(Math.abs(near - 0.3)).toBeLessThanOrEqual(Math.PI + 1e-9);
      const turns = (yaw - near) / (2 * Math.PI);
      expect(turns).toBeCloseTo(Math.round(turns), 9);
    }
  });
});
