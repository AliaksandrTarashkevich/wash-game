import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DropCloud, sneezeDrops, spinDrops } from './drops';
import { REACTION, type Drop, SNEEZE, spinHop, spinTurn } from './reaction';

describe('DropCloud', () => {
  const early: Drop = { from: [0, 1, 0], velocity: [1, 1, 0], delay: 0 };
  const late: Drop = { from: [0, 1, 0], velocity: [-1, 1, 0], delay: 0.5 };

  it('draws only the drops in the air, as little lit balls of water', () => {
    const c = new DropCloud(4, 0.6).set([early, late]);
    expect(c.mesh.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(c.show(0.1)).toBe(true);
    expect(c.mesh.count).toBe(1);
    const m = new THREE.Matrix4();
    c.mesh.getMatrixAt(0, m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).x).toBeGreaterThan(0);
    expect(c.show(0.5 + 0.6 + 0.1)).toBe(false);
    expect(c.mesh.visible).toBe(false);
  });

  it('takes no more drops than it has room for, and hides them all for "Wash again"', () => {
    const c = new DropCloud(1, 0.6).set([early, early, early]);
    c.show(0.1);
    expect(c.mesh.count).toBe(1);
    c.hide();
    expect(c.mesh.visible).toBe(false);
    expect(c.mesh.count).toBe(0);
  });
});

describe('sneezeDrops', () => {
  const nose = new THREE.Vector3(0, 0.8, 0.6);
  const ears = [new THREE.Vector3(0.22, 0.68, 0.3), new THREE.Vector3(-0.22, 0.68, 0.3)] as const;
  const back = new THREE.Vector3(0, 0, 1);
  const left = new THREE.Vector3(1, 0, 0);
  const drops = sneezeDrops(nose, ears, back, left);

  it('sprays out of its nose at the "choo", back towards the camera', () => {
    const fromNose = drops.slice(0, SNEEZE.drops.nose);
    for (const d of fromNose) {
      expect(d.from).toEqual([nose.x, nose.y, nose.z]);
      expect(d.delay).toBeGreaterThanOrEqual(SNEEZE.choo.at);
      expect(d.velocity[2]).toBeGreaterThan(1);
    }
  });

  it('flings drops off each ear to its own side as it shakes its head', () => {
    const fromEars = drops.slice(SNEEZE.drops.nose);
    expect(fromEars).toHaveLength(SNEEZE.drops.ears);
    for (const d of fromEars) {
      expect(Math.sign(d.velocity[0])).toBe(Math.sign(d.from[0]));
      expect(d.delay).toBeGreaterThanOrEqual(SNEEZE.shake.start);
    }
  });
});

describe('spinDrops', () => {
  // One patch of coat on its left flank, 0.3 m from the axis, looking out.
  const g = new THREE.BufferGeometry();
  g.setAttribute('dirtPos', new THREE.Float32BufferAttribute([0.3, 0.6, 0], 3));
  g.setAttribute('dirtNormal', new THREE.Float32BufferAttribute([1, 0, 0], 3));
  const axis = new THREE.Vector3(0, 0.1, 0);
  const drops = spinDrops([new THREE.Mesh(g)], axis, 0.3);

  it('flies off during the spin, from where the coat has turned and hopped to by then', () => {
    expect(drops).toHaveLength(REACTION.drops.count);
    for (const d of drops) {
      expect(d.delay).toBeGreaterThan(REACTION.spin.start);
      expect(d.delay).toBeLessThan(REACTION.spin.start + REACTION.spin.length);
      const turn = spinTurn(d.delay);
      const at = new THREE.Vector3(0.3, 0.5, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn).add(axis);
      expect(d.from[0]).toBeCloseTo(at.x + 0.01 * Math.cos(turn), 6);
      expect(d.from[1]).toBeCloseTo(0.6 + spinHop(d.delay), 6);
    }
  });

  it('flings each drop round the way it spins, and up', () => {
    for (const d of drops) {
      const r = new THREE.Vector3(d.from[0] - axis.x, 0, d.from[2] - axis.z);
      const v = new THREE.Vector3(...d.velocity);
      // Turning about +y, the coat moves along y × r.
      expect(v.dot(new THREE.Vector3(0, 1, 0).cross(r))).toBeGreaterThan(0);
      expect(v.y).toBeGreaterThan(0);
    }
  });

  it('leaves out the coat below the line it is given', () => {
    expect(spinDrops([new THREE.Mesh(g)], axis, 0.7)).toEqual([]);
  });
});
