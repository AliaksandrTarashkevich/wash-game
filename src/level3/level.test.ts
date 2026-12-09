import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { facing, sprayNormal } from '../dirt/mask';
import { DOWN } from './level';

/** How squarely a stream flying along `dir` washes a surface with normal `n`, by the wash pass's own rule. */
const washes = (n: THREE.Vector3, dir: THREE.Vector3) => facing(sprayNormal(n).dot(dir.clone().normalize().negate()));

describe('the cottage dirt that starts clean', () => {
  it('keeps dirt only where a level or falling stream from the side washes at full strength', () => {
    const lean = new THREE.Vector3(Math.sqrt(1 - DOWN * DOWN), DOWN, 0);
    for (const fall of [0, 15, 30]) {
      const a = THREE.MathUtils.degToRad(fall);
      expect(washes(lean, new THREE.Vector3(-Math.cos(a), -Math.sin(a), 0))).toBeGreaterThan(0.99);
    }
  });

  it('drops what faces straight down: only a rising stream would wash it', () => {
    const down = new THREE.Vector3(0, -1, 0);
    expect(washes(down, new THREE.Vector3(-1, 0, 0))).toBe(0);
    expect(washes(down, new THREE.Vector3(-1, -0.5, 0))).toBe(0);
    expect(down.y).toBeLessThan(DOWN);
  });
});
