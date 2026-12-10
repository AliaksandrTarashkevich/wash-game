import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { dirtHit, movedSpots } from './moved';

const lifted = { moved: (part: number) => (part === 1 ? new THREE.Matrix4().makeTranslation(0, 2, 0) : null) };
const hit = () => ({
  point: new THREE.Vector3(0, 2.5, 0),
  contact: new THREE.Vector3(0, 2.4, 0),
  normal: new THREE.Vector3(0, 1, 0),
  dir: new THREE.Vector3(0, -1, 0),
  kind: 'wash' as const,
});

describe('parts that move about', () => {
  it('takes a hit on a moved part back to where its dirt was made', () => {
    const h = dirtHit(lifted, 1, hit());
    expect(h.point.y).toBeCloseTo(0.5);
    expect(h.contact.y).toBeCloseTo(0.4);
    expect(h.normal.y).toBeCloseTo(1);
    expect(h.dir.y).toBeCloseTo(-1);
    expect(h.kind).toBe('wash');
  });

  it('leaves hits on parts that stand as made, and levels without moving parts, alone', () => {
    const h = hit();
    expect(dirtHit(lifted, 0, h)).toBe(h);
    expect(dirtHit({}, 1, h)).toBe(h);
    expect(dirtHit(lifted, null, h)).toBe(h);
  });

  it('bursts sparkles where the part stands now', () => {
    const spots = [{ point: new THREE.Vector3(1, 0, 0), normal: new THREE.Vector3(0, 0, 1) }];
    expect(movedSpots(lifted, 1, spots)[0].point.toArray()).toEqual([1, 2, 0]);
    expect(movedSpots(lifted, 0, spots)).toBe(spots);
  });
});
