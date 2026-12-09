import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { aim, wallProxies, type Hit } from './aim';
import { aimDistance, waterLanding } from './landing';
import { TABLE } from '../props';
import { WALL } from '../wall';
import { FRAME } from '../level1/frames';

// Level 1's wall, in turntable space: front face z = -0.055, back face z = -0.185, the header's top at y = 1.0103
// and its front face (7 mm proud of the wall) at z = -0.048. The left pillar's outer end is the plane x = -0.81.
const WALL_Z = -0.12;
const FRONT_Z = WALL_Z + WALL.T / 2;
const HEADER_TOP = 1.0103;
const HEADER_FRONT = -0.048;
const FAN = 0.15;
const JET = 0.01;
// The base is 0.3 m thick: the desk it stands on is 0.18 below the turntable's origin.
const DESK = { bottom: -0.18, floorR: 20 };

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const toward = (from: THREE.Vector3, to: THREE.Vector3) => new THREE.Ray(from.clone(), to.clone().sub(from).normalize());

// The camera and the nozzle as the game places them (turntable space, measured in the browser on 2026-12-08).
// Front view, tilted to 26°: the nozzle sits 0.7 m below the eye, just off the lower right corner of the screen.
const FRONT = { eye: v(0.2884, 2.3965, 4.1044), nozzle: v(0.423, 1.7161, 3.2506) };
// The table turned 100° and tilted to 32°: the wall is seen almost edge-on, its left pillar nearest.
const EDGE = { eye: v(-3.86, 2.818, -0.405), nozzle: v(-3.118, 2.053, -0.131) };

describe('waterLanding', () => {
  const proxies = wallProxies(WALL_Z);

  it('lands right where the player points when the nozzle can see that spot', () => {
    const spot = v(0.1, 0.5, FRONT_Z);
    const hit = waterLanding(toward(FRONT.eye, spot), FRONT.nozzle, FAN, proxies, TABLE.topR, DESK);
    expect(hit.kind).toBe('wash');
    expect(hit.frame).toBe(FRAME.wall);
    expect(hit.point.distanceTo(spot)).toBeLessThan(1e-4);
    expect(hit.normal.z).toBeCloseTo(1, 5);
    // The water flies straight from the nozzle, and the whole strip lands.
    expect(hit.dir.dot(spot.clone().sub(FRONT.nozzle).normalize())).toBeCloseTo(1, 6);
    expect(hit.splash.point.distanceTo(spot)).toBeLessThan(1e-4);
    expect(hit.splash.reach).toBeCloseTo(FAN, 6);
    // Every slice of the fan, bottom to top, ends on the wall, about as far away as the middle.
    expect(hit.sheet).toHaveLength(21);
    for (const e of hit.sheet!) expect(Math.abs(e - 1)).toBeLessThan(0.05);
  });

  it('aimed just under the top, the part of the fan above the wall flies on over it', () => {
    // 4 cm under the top, on the header's front face: the middle of the fan washes there, its upper part clears the top.
    const spot = v(0.1, HEADER_TOP - 0.04, HEADER_FRONT);
    const hit = waterLanding(toward(FRONT.eye, spot), FRONT.nozzle, FAN, proxies, TABLE.topR, DESK);
    expect(hit.kind).toBe('wash');
    expect(hit.point.distanceTo(spot)).toBeLessThan(1e-4);
    // Bottom up: the slices that meet the wall end on it; above the top they meet nothing near and fly on.
    const flies = hit.sheet!.map((e) => !Number.isFinite(e));
    const k = flies.indexOf(true);
    expect(k).toBeGreaterThan(10);
    expect(flies.slice(k).every(Boolean)).toBe(true);
    for (const e of hit.sheet!.slice(0, k)) expect(Math.abs(e - 1)).toBeLessThan(0.05);
    // Only the part that meets the wall splashes, not the part flying on above it. (The slices landing on the top
    // surface cross the front face's plane up to 3 cm over the edge.)
    expect(hit.splash.point.y + hit.splash.reach).toBeLessThan(HEADER_TOP + 0.05);
    expect(hit.splash.point.y - hit.splash.reach).toBeLessThan(spot.y - 0.1);
  });

  it('stops at the first thing in the way: the camera sees past the near pillar, the nozzle does not', () => {
    // The table turned, the wall nearly edge-on (Alex's screenshot alex-99-stream-through-wall): the camera, a little
    // behind the wall's line, sees its back; the nozzle, lower and to the right, looks at the near pillar's end.
    const back = v(0.485, 0.474, WALL_Z - WALL.T / 2);
    const view = toward(EDGE.eye, back);
    const seen = aim(view, proxies, TABLE.topR, DESK);
    expect(seen.frame).toBe(FRAME.wall);
    expect(seen.normal.z).toBeCloseTo(-1, 5);
    expect(seen.point.distanceTo(back)).toBeLessThan(1e-4);

    const hit = waterLanding(view, EDGE.nozzle, FAN, proxies, TABLE.topR, DESK);
    expect(hit.kind).toBe('wash');
    expect(hit.frame).toBe(FRAME.pillarL);
    expect(hit.normal.x).toBeCloseTo(-1, 5);
    // On the line from the nozzle to the back of the wall, where it crosses the pillar's end (by hand: 1.4 m short).
    expect(hit.point.x).toBeCloseTo(-0.81, 4);
    expect(hit.point.y).toBeCloseTo(1.0415, 3);
    expect(hit.point.z).toBeCloseTo(-0.1656, 3);
  });

  it("aiming just over the top of the wall, the fan's lower edge washes the top", () => {
    // Alex's screenshot alex-99-stream-past-top: the camera's ray clears the wall and meets the desk 4 m behind.
    // The point aimed through stands on the table's axis, 8 cm above the top.
    const over = v(0, 1.09, 0);
    const view = toward(FRONT.eye, over);
    const seen = aim(view, proxies, TABLE.topR, DESK);
    expect(seen.frame).toBeNull();
    expect(seen.point.z).toBeLessThan(-3);

    const hit = waterLanding(view, FRONT.nozzle, FAN, proxies, TABLE.topR, DESK);
    expect(hit.kind).toBe('wash');
    expect(hit.frame).toBe(FRAME.wall);
    // The water first meets the header's front face, just under its top edge...
    expect(hit.contact.z).toBeCloseTo(HEADER_FRONT, 3);
    expect(hit.contact.y).toBeGreaterThan(HEADER_TOP - 0.02);
    expect(hit.contact.y).toBeLessThanOrEqual(HEADER_TOP + 1e-4);
    expect(hit.normal.z).toBeCloseTo(1, 5);
    // ...while the strip's centre flies on, where the player aims: over the top, on the line through that point.
    expect(hit.point.y).toBeGreaterThan(HEADER_TOP + 0.04);
    const line = new THREE.Ray(FRONT.nozzle.clone(), over.clone().sub(FRONT.nozzle).normalize());
    expect(line.distanceToPoint(hit.point)).toBeLessThan(1e-6);
    // Only the part of the strip that meets the wall splashes: none of it in the air above the top.
    const splashTop = hit.splash.point.y + hit.splash.reach;
    expect(splashTop).toBeLessThan(HEADER_TOP + 0.03);
    expect(hit.splash.point.y - hit.splash.reach).toBeGreaterThan(0.9);
    expect(hit.splash.reach).toBeLessThan(FAN);
    // The slices that meet the wall end on it, no nearer than where the water first meets it; those above fly on.
    const flies = hit.sheet!.map((e) => !Number.isFinite(e));
    const k = flies.indexOf(true);
    expect(k).toBeGreaterThan(0);
    expect(flies.slice(k).every(Boolean)).toBe(true);
    for (const e of hit.sheet!.slice(0, k)) {
      expect(e).toBeGreaterThan(1 - 1e-6);
      expect(e).toBeLessThan(1.05);
    }
  });

  it('the thin jet aimed just over the top misses the wall and flies on, fading out as when aimed at the sky', () => {
    const over = v(0, 1.09, 0);
    const hit = waterLanding(toward(FRONT.eye, over), FRONT.nozzle, JET, proxies, TABLE.topR, DESK);
    // Not a landing on the desk far behind the diorama: it meets nothing near.
    expect(hit.kind).toBe('none');
    expect(hit.frame).toBeNull();
    const line = new THREE.Ray(FRONT.nozzle.clone(), over.clone().sub(FRONT.nozzle).normalize());
    expect(line.distanceToPoint(hit.point)).toBeLessThan(1e-6);
    expect(hit.point.distanceTo(FRONT.nozzle)).toBeGreaterThan(over.distanceTo(FRONT.nozzle) + 1);
  });

  it('the fan aimed well over the wall flies on whole and fades out, rather than landing on the desk far behind', () => {
    const high = v(0, 1.4, 0);
    const view = toward(FRONT.eye, high);
    expect(aim(view, proxies, TABLE.topR, DESK).point.z).toBeLessThan(-3);
    const hit = waterLanding(view, FRONT.nozzle, FAN, proxies, TABLE.topR, DESK);
    expect(hit.kind).toBe('none');
    expect(hit.frame).toBeNull();
    expect(hit.point.distanceTo(FRONT.nozzle)).toBeGreaterThan(high.distanceTo(FRONT.nozzle) + 1);
  });

  it('aimed at the desk beside the table, the water still lands on the desk', () => {
    // The camera's ray passes 1.5 m from the table's axis, clear of the base.
    const desk = v(-1.6, DESK.bottom, 0.2);
    const hit = waterLanding(toward(FRONT.eye, desk), FRONT.nozzle, FAN, proxies, TABLE.topR, DESK);
    expect(hit.kind).toBe('solid');
    expect(hit.point.y).toBeCloseTo(DESK.bottom, 5);
    expect(hit.point.distanceTo(desk)).toBeLessThan(1);
  });

  it('aimed at the sky, the stream flies over the diorama along the line the player looks through', () => {
    // A point on the table's axis, 0.6 m above the top: nothing there and nothing behind it, no desk to land on.
    const sky = v(0, 1.6, 0);
    const hit = waterLanding(toward(FRONT.eye, sky), FRONT.nozzle, FAN, proxies, TABLE.topR, { bottom: DESK.bottom, floorR: 0 });
    expect(hit.kind).toBe('none');
    expect(hit.frame).toBeNull();
    expect(hit.dir.dot(sky.clone().sub(FRONT.nozzle).normalize())).toBeCloseTo(1, 6);
    // The open stream reaches on past that point.
    expect(hit.point.distanceTo(FRONT.nozzle)).toBeGreaterThan(sky.distanceTo(FRONT.nozzle) + 1);
  });

  it('aimed at the lawn in front of the wall, the water stays on the lawn', () => {
    // The fan's top edge would meet the wall only farther on, after the centre has landed.
    const lawn = v(0.3, TABLE.H, 0.25);
    const hit = waterLanding(toward(FRONT.eye, lawn), FRONT.nozzle, FAN, proxies, TABLE.topR, DESK);
    expect(hit.kind).toBe('solid');
    expect(hit.frame).toBeNull();
    expect(hit.point.distanceTo(lawn)).toBeLessThan(1e-4);
  });
});

describe("waterLanding with a level's own shapes", () => {
  const proxies = wallProxies(WALL_Z);
  // A round shape the boxes can't describe (the pig's body), as a level's hit test: its part is 7.
  const shape = (ball: THREE.Sphere) => (ray: THREE.Ray): Hit | null => {
    const p = ray.intersectSphere(ball, new THREE.Vector3());
    return p ? { kind: 'wash', point: p, normal: p.clone().sub(ball.center).normalize(), frame: 7 } : null;
  };
  const spot = v(0.1, 0.5, FRONT_Z);

  it('lands on the shape when it stands in front of the boxes', () => {
    const ball = new THREE.Sphere(v(0.1, 0.5, 0.4), 0.3);
    const hit = waterLanding(toward(FRONT.eye, spot), FRONT.nozzle, FAN, proxies, TABLE.topR, DESK, shape(ball));
    expect(hit.kind).toBe('wash');
    expect(hit.frame).toBe(7);
    expect(hit.point.distanceTo(ball.center)).toBeCloseTo(0.3, 5);
    // It meets the side that faces the water.
    expect(hit.normal.dot(hit.dir)).toBeLessThan(0);
  });

  it('stops at the boxes when they stand in front of the shape', () => {
    const behind = new THREE.Sphere(v(0.1, 0.5, -0.6), 0.3);
    const hit = waterLanding(toward(FRONT.eye, spot), FRONT.nozzle, FAN, proxies, TABLE.topR, DESK, shape(behind));
    expect(hit.frame).toBe(FRAME.wall);
    expect(hit.point.distanceTo(spot)).toBeLessThan(1e-4);
  });
});

describe('waterLanding, as the lance holds it', () => {
  const proxies = wallProxies(WALL_Z);

  it('measures how far along the view the player aims: to what it meets on the diorama', () => {
    const spot = v(0.1, 0.5, FRONT_Z);
    expect(aimDistance(toward(FRONT.eye, spot), proxies, TABLE.topR, DESK)).toBeCloseTo(spot.distanceTo(FRONT.eye), 4);
  });

  it('aims through the depth it is given: the water flies toward the point that far along the view', () => {
    const spot = v(0.1, 0.5, FRONT_Z);
    const view = toward(FRONT.eye, spot);
    // Half a meter short of the wall, in the air: the aim's depth still catching up after crossing an edge.
    const at = spot.distanceTo(FRONT.eye) - 0.5;
    const hit = waterLanding(view, FRONT.nozzle, FAN, proxies, TABLE.topR, DESK, undefined, { at });
    expect(hit.kind).toBe('wash');
    expect(hit.dir.dot(view.at(at, new THREE.Vector3()).sub(FRONT.nozzle).normalize())).toBeCloseTo(1, 6);
  });

  it('turned level, the whole strip lands just under the top: none of it flies over', () => {
    const spot = v(0.1, HEADER_TOP - 0.04, HEADER_FRONT);
    const hit = waterLanding(toward(FRONT.eye, spot), FRONT.nozzle, FAN, proxies, TABLE.topR, DESK, undefined, { turn: Math.PI / 2 });
    expect(hit.kind).toBe('wash');
    for (const e of hit.sheet!) expect(Math.abs(e - 1)).toBeLessThan(0.05);
    // The splash runs level along the wall, the whole strip long.
    expect(hit.splash.reach).toBeCloseTo(FAN, 6);
    expect(Math.abs(hit.splash.point.y - spot.y)).toBeLessThan(0.01);
  });
});
