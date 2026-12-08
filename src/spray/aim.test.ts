import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { aim, propProxies, wallProxies } from './aim';
import { FACE } from '../dirt/mask';
import { TABLE } from '../props';
import { WALL, pillarHeight } from '../wall';
import { FRAME } from '../level1/frames';

const WALL_Z = -0.12;
const FRONT_Z = WALL_Z + WALL.T / 2;

function rayAt(target: THREE.Vector3, from = new THREE.Vector3(0.05, 0.9, 3.5)): THREE.Ray {
  return new THREE.Ray(from.clone(), target.clone().sub(from).normalize());
}

describe('aim', () => {
  const proxies = wallProxies(WALL_Z);

  it('lands a ray at the wall centre on the middle of the front face', () => {
    const hit = aim(rayAt(new THREE.Vector3(0, TABLE.H + FACE.H / 2, FRONT_Z)), proxies, TABLE.topR);
    expect(hit.kind).toBe('wash');
    expect(hit.frame).toBe(FRAME.wall);
    expect(hit.point.x).toBeCloseTo(0, 3);
    expect(hit.point.y).toBeCloseTo(TABLE.H + FACE.H / 2, 3);
    expect(hit.point.z).toBeCloseTo(FRONT_Z, 5);
    expect(hit.normal.z).toBeCloseTo(1, 5);
  });

  it('washes the pillars as their own objects', () => {
    const cx = -(WALL.W / 2 + WALL.pillar / 2);
    const hit = aim(rayAt(new THREE.Vector3(cx, TABLE.H + pillarHeight() / 2, WALL_Z + WALL.pillar / 2)), proxies, TABLE.topR);
    expect(hit.kind).toBe('wash');
    expect(hit.frame).toBe(FRAME.pillarL);
  });

  it('the bench blocks the wall behind it, and washes', () => {
    // A stand-in for the bench's backrest, 6 cm in front of the wall.
    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.012));
    backrest.position.set(-0.33, TABLE.H + 0.17, FRONT_Z + 0.06);
    backrest.updateMatrixWorld(true);
    const all = [...proxies, ...propProxies([backrest], FRAME.bench)];
    const hit = aim(rayAt(new THREE.Vector3(-0.33, TABLE.H + 0.17, FRONT_Z)), all, TABLE.topR);
    expect(hit.kind).toBe('wash');
    expect(hit.frame).toBe(FRAME.bench);
    expect(hit.point.z).toBeGreaterThan(FRONT_Z + 0.05);
  });

  it('the back of the wall washes too', () => {
    const from = new THREE.Vector3(0.1, 0.5, -3);
    const hit = aim(rayAt(new THREE.Vector3(0, TABLE.H + 0.3, WALL_Z - WALL.T / 2), from), proxies, TABLE.topR);
    expect(hit.kind).toBe('wash');
    expect(hit.frame).toBe(FRAME.wall);
    expect(hit.normal.z).toBeCloseTo(-1, 5);
  });

  it('the table top catches a ray aimed in front of the wall, and is not washable', () => {
    const hit = aim(rayAt(new THREE.Vector3(0.2, TABLE.H, 0.4)), proxies, TABLE.topR);
    expect(hit.kind).toBe('solid');
    expect(hit.frame).toBeNull();
    expect(hit.normal.y).toBeCloseTo(1, 5);
  });

  it('a ray past the diorama hits nothing', () => {
    const from = new THREE.Vector3(0, 0.9, 3.5);
    const hit = aim(new THREE.Ray(from, new THREE.Vector3(0, 0.3, -1).normalize()), proxies, TABLE.topR);
    expect(hit.kind).toBe('none');
    expect(hit.frame).toBeNull();
  });
});
