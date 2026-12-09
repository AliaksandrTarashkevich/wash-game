import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MeshHit, type HitSource } from '../spray/meshHit';
import { WALK, Walker, type WalkWorld } from './walker';

function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d));
  m.position.set(x, y + h / 2, z);
  m.updateMatrixWorld(true);
  return m;
}

/** A flat floor at y = 0 out to the table's edge, plus the given blocks. Sources marked `soft` don't block or carry. */
function world(blocks: THREE.Mesh[] = [], soft: THREE.Mesh[] = []): WalkWorld {
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.02, 48));
  floor.position.y = -0.01;
  floor.updateMatrixWorld(true);
  const sources: HitSource[] = [floor, ...blocks, ...soft].map((mesh) => ({ mesh, key: null }));
  const solid = (s: number) => s <= blocks.length;
  return { hits: new MeshHit(sources), solid, edge: 0.9 };
}

/** Walks for `seconds` at 60 steps a second with the stick held at (x, z). */
function walk(w: Walker, seconds: number, x: number, z: number): void {
  for (let i = 0; i < Math.round(seconds * 60); i++) w.update(1 / 60, x, z);
}

describe('Walker', () => {
  it('stands still with no input and walks at its speed with the stick held', () => {
    const w = new Walker(world(), new THREE.Vector3(0, 0, 0));
    walk(w, 0.5, 0, 0);
    expect(w.pos.length()).toBeLessThan(1e-9);
    expect(w.moving).toBe(false);
    walk(w, 1, 0, -1);
    expect(w.moving).toBe(true);
    // Up to speed within a fraction of a second, then a steady walk.
    const z0 = w.pos.z;
    walk(w, 1, 0, -1);
    expect(z0 - w.pos.z).toBeCloseTo(WALK.speed, 2);
    expect(w.pos.y).toBeCloseTo(0, 5);
  });

  it('slows to a stop when the stick is let go', () => {
    const w = new Walker(world(), new THREE.Vector3(0, 0, 0));
    walk(w, 1, 1, 0);
    walk(w, 1, 0, 0);
    expect(w.vel.length()).toBe(0);
    expect(w.moving).toBe(false);
  });

  it('stops at a wall, the body never inside it', () => {
    // Wall face at z = -0.3.
    const w = new Walker(world([box(1, 0.5, 0.1, 0, 0, -0.35)]), new THREE.Vector3(0, 0, 0));
    walk(w, 3, 0, -1);
    expect(w.pos.z).toBeGreaterThan(-0.3 + WALK.radius - 1e-3);
    expect(w.pos.z).toBeLessThan(-0.3 + WALK.radius + 0.01);
  });

  it('slides along a wall when walking into it at an angle', () => {
    const w = new Walker(world([box(1.6, 0.5, 0.1, 0, 0, -0.35)]), new THREE.Vector3(0, 0, 0));
    walk(w, 3, Math.SQRT1_2, -Math.SQRT1_2);
    expect(w.pos.z).toBeGreaterThan(-0.3 + WALK.radius - 1e-3);
    expect(w.pos.x).toBeGreaterThan(0.3);
  });

  it('does not tunnel through a thin fence board on a long frame', () => {
    const w = new Walker(world([box(1, 0.12, 0.008, 0, 0, -0.2)]), new THREE.Vector3(0, 0, 0));
    for (let i = 0; i < 40; i++) w.update(0.25, 0, -1);
    expect(w.pos.z).toBeGreaterThan(-0.2);
  });

  it('steps up a flagstone but not onto a pot', () => {
    const stone = box(0.2, 0.012, 0.2, 0, 0, -0.3);
    const w = new Walker(world([stone]), new THREE.Vector3(0, 0, 0));
    // The stone spans z -0.4..-0.2: stop in its middle.
    walk(w, 1.05, 0, -1);
    walk(w, 0.3, 0, 0);
    expect(w.pos.z).toBeLessThan(-0.25);
    expect(w.pos.z).toBeGreaterThan(-0.35);
    expect(w.pos.y).toBeCloseTo(0.012, 3);

    const pot = box(0.2, 0.06, 0.2, 0, 0, -0.3);
    const v = new Walker(world([pot]), new THREE.Vector3(0, 0, 0));
    walk(v, 2, 0, -1);
    expect(v.pos.z).toBeGreaterThan(-0.2);
    expect(v.pos.y).toBeCloseTo(0, 5);
  });

  it('steps back down off a stone', () => {
    const w = new Walker(world([box(0.2, 0.015, 0.2, 0, 0, 0)]), new THREE.Vector3(0, 0.015, 0));
    walk(w, 2, 1, 0);
    walk(w, 0.5, 0, 0);
    expect(w.pos.x).toBeGreaterThan(0.2);
    expect(w.pos.y).toBeCloseTo(0, 3);
  });

  it('walks through soft things (grass, flowers)', () => {
    const tuft = box(0.1, 0.05, 0.1, 0, 0, -0.3);
    const w = new Walker(world([], [tuft]), new THREE.Vector3(0, 0, 0));
    walk(w, 2.5, 0, -1);
    expect(w.pos.z).toBeLessThan(-0.45);
    expect(w.pos.y).toBeCloseTo(0, 5);
  });

  it('cannot walk off the table', () => {
    const w = new Walker(world(), new THREE.Vector3(0, 0, 0));
    walk(w, 8, 1, 0);
    expect(Math.hypot(w.pos.x, w.pos.z)).toBeLessThanOrEqual(0.9 + 1e-9);
    walk(w, 3, 0, 1);
    expect(Math.hypot(w.pos.x, w.pos.z)).toBeLessThanOrEqual(0.9 + 1e-9);
  });

  it('gets pushed out of a corner instead of through it', () => {
    const blocks = [box(1, 0.5, 0.1, 0, 0, -0.35), box(0.1, 0.5, 1, -0.35, 0, 0)];
    const w = new Walker(world(blocks), new THREE.Vector3(0, 0, 0));
    walk(w, 4, -Math.SQRT1_2, -Math.SQRT1_2);
    expect(w.pos.z).toBeGreaterThan(-0.3 + WALK.radius - 1e-3);
    expect(w.pos.x).toBeGreaterThan(-0.3 + WALK.radius - 1e-3);
  });

  it('turns to face where it walks', () => {
    const w = new Walker(world(), new THREE.Vector3(0, 0, 0));
    walk(w, 1, 1, 0);
    // Yaw 0 faces +z (the models' front); +x is a quarter turn.
    expect(w.heading).toBeCloseTo(Math.PI / 2, 2);
    walk(w, 1, 0, -1);
    expect(Math.abs(w.heading)).toBeCloseTo(Math.PI, 2);
  });
});
