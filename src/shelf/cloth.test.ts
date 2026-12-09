import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CLOTH, clothGeometry, hiddenTop } from './cloth';

/** The highest the cloth stands near (x, z): its vertices within 2 cm. */
function clothTopNear(g: THREE.BufferGeometry, x: number, z: number): number {
  const p = g.getAttribute('position');
  let top = -Infinity;
  for (let i = 0; i < p.count; i++) {
    if (Math.hypot(p.getX(i) - x, p.getZ(i) - z) < 0.02) top = Math.max(top, p.getY(i));
  }
  return top;
}

describe('what hides under a cloth', () => {
  it('a pig: a round back, a head in front, two ears', () => {
    expect(hiddenTop('pig', 0, 0)).toBeGreaterThan(0.2);
    expect(hiddenTop('pig', 0.19, 0)).toBeGreaterThan(0.2);
    expect(hiddenTop('pig', 0.17, 0.055)).toBeGreaterThan(hiddenTop('pig', 0.17, 0));
    expect(hiddenTop('pig', 0.5, 0)).toBe(0);
  });

  it('a cottage: a roof with a ridge, and a chimney above it', () => {
    const ridge = hiddenTop('cottage', 0, 0);
    expect(ridge).toBeGreaterThan(hiddenTop('cottage', 0, 0.1));
    const chimney = hiddenTop('cottage', 0.09, -0.05);
    expect(chimney).toBeGreaterThan(hiddenTop('cottage', 0.0, -0.05));
  });
});

describe('the cloth', () => {
  const g = clothGeometry('pig');

  it('never dips into what it covers', () => {
    for (const [x, z] of [
      [0, 0],
      [0.19, 0],
      [-0.1, 0.05],
      [0, 0.28],
    ]) {
      expect(clothTopNear(g, x, z)).toBeGreaterThanOrEqual(hiddenTop('pig', x, z));
    }
  });

  it('falls to the shelf at its hem and lies there', () => {
    const p = g.getAttribute('position');
    let lowest = Infinity;
    let widest = 0;
    for (let i = 0; i < p.count; i++) {
      lowest = Math.min(lowest, p.getY(i));
      widest = Math.max(widest, Math.hypot(p.getX(i), p.getZ(i)));
    }
    expect(lowest).toBeGreaterThan(0);
    expect(lowest).toBeLessThan(0.005);
    // Positions are stored as 32-bit floats.
    expect(widest).toBeLessThanOrEqual(CLOTH.hem + CLOTH.hemWave + 1e-6);
  });

  it('is lit smoothly: it has normals', () => {
    expect(g.getAttribute('normal')).toBeDefined();
  });
});
