import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { aim, propProxies, wallProxies } from './aim';
import { FACE } from '../dirt/mask';
import { TABLE } from '../props';
import { WALL } from '../wall';

const WALL_Z = -0.12;
const FRONT_Z = WALL_Z + WALL.T / 2;

function rayAt(target: THREE.Vector3, from = new THREE.Vector3(0.05, 0.9, 3.5)): THREE.Ray {
  return new THREE.Ray(from.clone(), target.clone().sub(from).normalize());
}

describe('aim', () => {
  const proxies = wallProxies(WALL_Z);

  it('maps a ray at the wall centre to the middle of the face', () => {
    const hit = aim(rayAt(new THREE.Vector3(0, TABLE.H + FACE.H / 2, FRONT_Z)), proxies, TABLE.topR);
    expect(hit.kind).toBe('wall');
    expect(hit.face).not.toBeNull();
    expect(hit.face!.x).toBeCloseTo(FACE.W / 2, 3);
    expect(hit.face!.y).toBeCloseTo(FACE.H / 2, 3);
    expect(hit.normal.z).toBeCloseTo(1, 5);
  });

  it('maps the lower-left corner of the face to (0, 0)', () => {
    const hit = aim(rayAt(new THREE.Vector3(-FACE.W / 2 + 0.01, TABLE.H + 0.01, FRONT_Z), new THREE.Vector3(0, 0.6, 2)), proxies, TABLE.topR);
    expect(hit.kind).toBe('wall');
    expect(hit.face!.x).toBeCloseTo(0.01, 3);
    expect(hit.face!.y).toBeCloseTo(0.01, 3);
  });

  it('the bench blocks the wall behind it', () => {
    // A stand-in for the bench's backrest, 6 cm in front of the wall.
    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.012));
    backrest.position.set(-0.33, TABLE.H + 0.17, FRONT_Z + 0.06);
    backrest.updateMatrixWorld(true);
    const all = [...proxies, ...propProxies([backrest])];
    const hit = aim(rayAt(new THREE.Vector3(-0.33, TABLE.H + 0.17, FRONT_Z)), all, TABLE.topR);
    expect(hit.kind).toBe('solid');
    expect(hit.point.z).toBeGreaterThan(FRONT_Z + 0.05);
  });

  it('the back of the wall is solid, not washable', () => {
    const from = new THREE.Vector3(0.1, 0.5, -3);
    const hit = aim(rayAt(new THREE.Vector3(0, TABLE.H + 0.3, WALL_Z - WALL.T / 2), from), proxies, TABLE.topR);
    expect(hit.kind).toBe('solid');
    expect(hit.face).toBeNull();
    expect(hit.normal.z).toBeCloseTo(-1, 5);
  });

  it('the table top catches a ray aimed in front of the wall', () => {
    const hit = aim(rayAt(new THREE.Vector3(0.2, TABLE.H, 0.4)), proxies, TABLE.topR);
    expect(hit.kind).toBe('solid');
    expect(hit.normal.y).toBeCloseTo(1, 5);
  });

  it('a ray past the diorama hits nothing', () => {
    const from = new THREE.Vector3(0, 0.9, 3.5);
    const hit = aim(new THREE.Ray(from, new THREE.Vector3(0, 0.3, -1).normalize()), proxies, TABLE.topR);
    expect(hit.kind).toBe('none');
    expect(hit.face).toBeNull();
  });
});
