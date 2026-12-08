import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BEHIND, WALL_GAP, behindProp, facesWall, frameOccluders, hidden } from './frames';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

describe('the face behind the bench', () => {
  // A bench 0.3 m long and 0.225 m tall on the table (0.12), its back 5 cm in front of the face.
  const frontZ = -0.055;
  const bench = new THREE.Box3(v(-0.48, 0.12, -0.005), v(-0.18, 0.345, 0.13));
  const behind = behindProp(bench, frontZ);

  it('hides the face right behind it, down to the table', () => {
    expect(hidden(v(-0.33, 0.2, frontZ), [behind])).toBe(true);
    expect(hidden(v(-0.33, 0.121, frontZ), [behind])).toBe(true);
  });

  it('keeps counting what the stream reaches past its ends and over its top', () => {
    expect(hidden(v(-0.48 + BEHIND.side / 2, 0.2, frontZ), [behind])).toBe(false);
    expect(hidden(v(-0.18 - BEHIND.side / 2, 0.2, frontZ), [behind])).toBe(false);
    expect(hidden(v(-0.33, 0.345 - BEHIND.top / 2, frontZ), [behind])).toBe(false);
    expect(hidden(v(-0.33, 0.5, frontZ), [behind])).toBe(false);
  });

  it('hides only the face, not the bench or the back of the wall', () => {
    expect(hidden(v(-0.33, 0.2, -0.005), [behind])).toBe(false);
    expect(hidden(v(-0.33, 0.2, -0.185), [behind])).toBe(false);
  });

  it('applies to the wall frame only', () => {
    const occ = frameOccluders(-0.12, [behind]);
    expect(occ[0]).toEqual([behind]);
    expect(occ[3]).toEqual([]);
    expect(frameOccluders(-0.12)[0]).toEqual([]);
  });
});

describe("the bench's and the lamp's backs", () => {
  const wall = { z: -0.055, gap: WALL_GAP };

  it("don't count where they face the wall from a few centimeters", () => {
    expect(facesWall(v(-0.33, 0.25, -0.005), v(-0.04, 0, -1).normalize(), wall)).toBe(true);
    expect(facesWall(v(-0.6, 0.5, -0.01), v(0, 0, -1), wall)).toBe(true);
  });

  it('count everywhere else: the fronts, the ends, the tops, and backs far from the wall', () => {
    expect(facesWall(v(-0.33, 0.25, 0.13), v(0, 0, 1), wall)).toBe(false);
    expect(facesWall(v(-0.48, 0.25, 0.0), v(-1, 0, 0), wall)).toBe(false);
    expect(facesWall(v(-0.33, 0.34, 0.0), v(0, 1, 0), wall)).toBe(false);
    expect(facesWall(v(-0.33, 0.25, wall.z + WALL_GAP + 0.01), v(0, 0, -1), wall)).toBe(false);
  });
});
