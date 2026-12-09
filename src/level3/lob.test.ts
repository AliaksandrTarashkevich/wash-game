import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MeshHit } from '../spray/meshHit';
import { LOB, arcTo, lobTo, traceArc } from './lob';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function mesh(g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0): THREE.Mesh {
  const m = new THREE.Mesh(g);
  m.position.set(x, y, z);
  m.rotation.x = rx;
  m.updateMatrixWorld(true);
  return m;
}

/** A wall facing +z at z = 0, 1 m wide and 0.5 m tall, standing on y = 0. */
const wall = () => mesh(new THREE.BoxGeometry(1, 0.5, 0.04), 0, 0.25, -0.02);

/** Where a ray from `from` toward `to` lands: what the cursor would point at. */
function aimed(hits: MeshHit, from: THREE.Vector3, to: THREE.Vector3) {
  return hits.raycast(new THREE.Ray(from, to.clone().sub(from).normalize()))!;
}

describe('lobTo', () => {
  it('sprays almost straight at a wall in plain view', () => {
    const hits = new MeshHit([{ mesh: wall(), key: 'wall' }]);
    const target = aimed(hits, v(0, 0.4, 1), v(0, 0.2, 0));
    const lob = lobTo(hits, v(0.05, 0.07, 0.4), target);
    expect(lob.lift).toBe(LOB.lifts[0]);
    expect(lob.hit?.key).toBe('wall');
    expect(lob.hit!.point.distanceTo(target.point)).toBeLessThan(0.01);
    expect(lob.p2.distanceTo(target.point)).toBeLessThan(0.01);
  });

  it('lobs the water up and over onto a roof slope that faces away from the nozzle', () => {
    // A roof slope rising away from the cleaner at 50°, its top surface facing up and toward +z... seen from above
    // (the camera), but from the nozzle low at its foot only its edge shows.
    const slope = new THREE.PlaneGeometry(0.6, 0.5);
    const roof = mesh(slope, 0, 0.6, -0.2, -THREE.MathUtils.degToRad(40));
    const eave = mesh(new THREE.BoxGeometry(0.6, 0.02, 0.1), 0, 0.42, 0.0);
    const hits = new MeshHit([{ mesh: roof, key: 'roof' }, { mesh: eave, key: null }]);
    const target = aimed(hits, v(0, 1.4, 0.9), v(0, 0.62, -0.22));
    expect(target.key).toBe('roof');
    const nozzle = v(0, 0.07, 0.25);
    // A straight stream from down there is stopped by the eave.
    const flat = traceArc(hits, nozzle, nozzle.clone().lerp(target.point, 0.5), target.point);
    expect(flat.hit?.key ?? null).toBeNull();
    const lob = lobTo(hits, nozzle, target);
    expect(lob.lift).toBeGreaterThan(LOB.lifts[0]);
    expect(lob.hit?.key).toBe('roof');
    expect(lob.hit!.point.distanceTo(target.point)).toBeLessThan(LOB.near);
    // It comes down on the roof rather than skimming it.
    const incoming = lob.p2.clone().sub(lob.p1).normalize();
    expect(-incoming.dot(target.normal)).toBeGreaterThan(LOB.square);
  });

  it('lands on whatever is in the way when no lob can reach the aim', () => {
    // The aim is inside a closed box: every arc meets the box first.
    const box = mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), 0, 0.2, -0.5);
    const inner = mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), 0, 0.2, -0.5);
    const hits = new MeshHit([{ mesh: box, key: 'box' }, { mesh: inner, key: 'inner' }]);
    const target = aimed(hits, v(0, 0.2, -0.5), v(0, 0.2, -0.6));
    expect(target.key).toBe('inner');
    const lob = lobTo(hits, v(0, 0.07, 0.4), target);
    expect(lob.lift).toBe(LOB.lifts[0]);
    expect(lob.hit?.key).toBe('box');
    expect(lob.p2.distanceTo(lob.hit!.point)).toBeLessThan(1e-6);
  });
});

describe('traceArc', () => {
  it('follows the curve, not the straight line between its ends', () => {
    // A post right between the ends: a straight stream hits it, a high arc goes over it.
    const post = mesh(new THREE.BoxGeometry(0.05, 0.2, 0.05), 0, 0.1, 0);
    const hits = new MeshHit([{ mesh: post, key: 'post' }]);
    const a = v(0, 0.05, 0.5);
    const b = v(0, 0.05, -0.5);
    expect(traceArc(hits, a, a.clone().lerp(b, 0.5), b).hit?.key).toBe('post');
    expect(traceArc(hits, a, v(0, 0.6, 0), b).hit).toBeNull();
  });
});

describe('arcTo', () => {
  it('flies on past a spot in the air to what lies behind it', () => {
    const hits = new MeshHit([{ mesh: wall(), key: 'wall' }]);
    // Halfway to the wall, in the air: the aim's depth still easing over from something nearer.
    const lob = arcTo(hits, v(0.05, 0.07, 0.4), v(0, 0.2, 0.2), LOB.lifts[0]);
    expect(lob.hit?.key).toBe('wall');
    expect(lob.p2.z).toBeCloseTo(0, 2);
  });

  it('with the lift the spot needs, lands where lobTo does', () => {
    const roof = mesh(new THREE.PlaneGeometry(0.6, 0.5), 0, 0.6, -0.2, -THREE.MathUtils.degToRad(40));
    const eave = mesh(new THREE.BoxGeometry(0.6, 0.02, 0.1), 0, 0.42, 0.0);
    const hits = new MeshHit([{ mesh: roof, key: 'roof' }, { mesh: eave, key: null }]);
    const target = aimed(hits, v(0, 1.4, 0.9), v(0, 0.62, -0.22));
    const nozzle = v(0, 0.07, 0.25);
    const need = lobTo(hits, nozzle, target);
    const lob = arcTo(hits, nozzle, target.point, need.lift);
    expect(lob.hit?.key).toBe('roof');
    expect(lob.p2.distanceTo(need.p2)).toBeLessThan(0.005);
    expect(lob.p1.distanceTo(need.p1)).toBeLessThan(0.02);
    // Lifted less than it needs, the same arc stops on the eave.
    expect(arcTo(hits, nozzle, target.point, LOB.lifts[0]).hit?.key ?? null).toBeNull();
  });

  it('meeting nothing, flies off toward the spot aimed at', () => {
    const hits = new MeshHit([{ mesh: wall(), key: 'wall' }]);
    const lob = arcTo(hits, v(0, 0.07, 0.4), v(2, 1.5, 0.4), LOB.lifts[0]);
    expect(lob.hit).toBeNull();
    expect(lob.p2.distanceTo(v(2, 1.5, 0.4))).toBeLessThan(1e-9);
  });
});
