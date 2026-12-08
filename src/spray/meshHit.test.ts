import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MeshHit } from './meshHit';
import { mulberry32 } from '../rand';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const rayFromTo = (from: THREE.Vector3, to: THREE.Vector3) => new THREE.Ray(from.clone(), to.clone().sub(from).normalize());

function placed(geometry: THREE.BufferGeometry, x = 0, y = 0, z = 0, parent?: THREE.Object3D): THREE.Mesh {
  const m = new THREE.Mesh(geometry);
  m.position.set(x, y, z);
  parent?.add(m);
  (parent ?? m).updateMatrixWorld(true);
  return m;
}

/** A soup of random small triangles in a 2 m cube, the way a diorama is many small pieces. */
function soup(seed: number, count: number, indexed: boolean): THREE.BufferGeometry {
  const rnd = mulberry32(seed);
  const pos: number[] = [];
  for (let i = 0; i < count; i++) {
    const c = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1];
    for (let k = 0; k < 3; k++) pos.push(c[0] + (rnd() - 0.5) * 0.2, c[1] + (rnd() - 0.5) * 0.2, c[2] + (rnd() - 0.5) * 0.2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (indexed) g.setIndex([...Array(count * 3).keys()]);
  return g;
}

function triangleOf(g: THREE.BufferGeometry, face: number, m: THREE.Matrix4): THREE.Triangle {
  const p = g.getAttribute('position');
  const idx = (k: number) => (g.index ? g.index.getX(face * 3 + k) : face * 3 + k);
  const corner = (k: number) => new THREE.Vector3().fromBufferAttribute(p, idx(k)).applyMatrix4(m);
  return new THREE.Triangle(corner(0), corner(1), corner(2));
}

function faceCount(g: THREE.BufferGeometry): number {
  return (g.index ? g.index.count : g.getAttribute('position').count) / 3;
}

describe('MeshHit.raycast', () => {
  it('lands on the near face of a box, with its part, point, distance and normal', () => {
    const wall = placed(new THREE.BoxGeometry(1, 1, 0.2), 0, 0.5, 0);
    const hits = new MeshHit([{ mesh: wall, key: 'wall_front' }]);
    const hit = hits.raycast(rayFromTo(v(0.1, 0.4, 3), v(0.1, 0.4, 0)))!;
    expect(hit).not.toBeNull();
    expect(hit.key).toBe('wall_front');
    expect(hit.source).toBe(0);
    expect(hit.point.x).toBeCloseTo(0.1, 5);
    expect(hit.point.y).toBeCloseTo(0.4, 5);
    expect(hit.point.z).toBeCloseTo(0.1, 5);
    expect(hit.distance).toBeCloseTo(2.9, 5);
    expect(hit.normal.z).toBeCloseTo(1, 5);
    expect(hit.faceNormal.z).toBeCloseTo(1, 5);
    expect(hit.front).toBe(true);
  });

  it('returns the nearest of several meshes; scenery has no part key', () => {
    const wall = placed(new THREE.BoxGeometry(1, 1, 0.2), 0, 0.5, 0);
    const pot = placed(new THREE.BoxGeometry(0.2, 0.2, 0.2), 0, 0.5, 0.6);
    const hits = new MeshHit([{ mesh: wall, key: 'wall_front' }, { mesh: pot, key: null }]);
    const hit = hits.raycast(rayFromTo(v(0, 0.5, 3), v(0, 0.5, 0)))!;
    expect(hit.key).toBeNull();
    expect(hit.source).toBe(1);
    expect(hit.point.z).toBeCloseTo(0.7, 5);
    // Beside the pot, the wall.
    expect(hits.raycast(rayFromTo(v(0.3, 0.5, 3), v(0.3, 0.5, 0)))!.key).toBe('wall_front');
  });

  it('misses: nothing in the way, or the hit is further than far', () => {
    const wall = placed(new THREE.BoxGeometry(1, 1, 0.2), 0, 0.5, 0);
    const hits = new MeshHit([{ mesh: wall, key: 'wall_front' }]);
    expect(hits.raycast(rayFromTo(v(2, 0.5, 3), v(2, 0.5, 0)))).toBeNull();
    expect(hits.raycast(rayFromTo(v(0, 0.5, 3), v(0, 0.5, 0)), 2.5)).toBeNull();
    expect(hits.raycast(rayFromTo(v(0, 0.5, 3), v(0, 0.5, 0)), 3)).not.toBeNull();
    // Pointing away from it.
    expect(hits.raycast(rayFromTo(v(0, 0.5, 3), v(0, 0.5, 6)))).toBeNull();
  });

  it('works in the space of a turned turntable', () => {
    const table = new THREE.Group();
    table.rotation.y = Math.PI / 2;
    const wall = placed(new THREE.BoxGeometry(1, 1, 0.2), 0, 0.5, 0, table);
    table.updateMatrixWorld(true);
    const hits = new MeshHit([{ mesh: wall, key: 'wall_front' }], table);
    // In table space the wall still faces +z, whatever the table's turn.
    const hit = hits.raycast(rayFromTo(v(0.2, 0.5, 3), v(0.2, 0.5, 0)))!;
    expect(hit.point.z).toBeCloseTo(0.1, 5);
    expect(hit.normal.z).toBeCloseTo(1, 5);
    // In world space the turned wall faces +x.
    const world = new MeshHit([{ mesh: wall, key: 'wall_front' }]);
    const w = world.raycast(rayFromTo(v(3, 0.5, 0.2), v(0, 0.5, 0.2)))!;
    expect(w.point.x).toBeCloseTo(0.1, 5);
    expect(w.normal.x).toBeCloseTo(1, 5);
  });

  it('gives the smooth normal, interpolated across the triangle', () => {
    const ball = placed(new THREE.SphereGeometry(0.5, 8, 6), 0, 1, 0);
    const hits = new MeshHit([{ mesh: ball, key: 'pig' }]);
    const rnd = mulberry32(7);
    for (let i = 0; i < 40; i++) {
      const target = v(rnd() - 0.5, 1 + rnd() - 0.5, 0).multiplyScalar(0.6);
      target.y += 0.4;
      const hit = hits.raycast(rayFromTo(v(target.x, target.y, 3), target))!;
      const round = hit.point.clone().sub(v(0, 1, 0)).normalize();
      // The interpolated normal follows the round surface closer than the flat face does.
      expect(hit.normal.angleTo(round)).toBeLessThanOrEqual(hit.faceNormal.angleTo(round) + 1e-6);
      expect(hit.normal.length()).toBeCloseTo(1, 5);
    }
  });

  it('hits the inside of a box from within, marked as its back side', () => {
    const room = placed(new THREE.BoxGeometry(2, 2, 2), 0, 0, 0);
    const hits = new MeshHit([{ mesh: room, key: null }]);
    const hit = hits.raycast(rayFromTo(v(0, 0, 0), v(0, 0, 5)))!;
    expect(hit.point.z).toBeCloseTo(1, 5);
    expect(hit.front).toBe(false);
  });

  it('skips the meshes the filter rejects', () => {
    const wall = placed(new THREE.BoxGeometry(1, 1, 0.2), 0, 0.5, 0);
    const pot = placed(new THREE.BoxGeometry(0.2, 0.2, 0.2), 0, 0.5, 0.6);
    const hits = new MeshHit([{ mesh: wall, key: 'wall_front' }, { mesh: pot, key: null }]);
    const hit = hits.raycast(rayFromTo(v(0, 0.5, 3), v(0, 0.5, 0)), Infinity, (s) => s !== 1)!;
    expect(hit.key).toBe('wall_front');
  });

  it('occluded says whether anything lies on the ray before far', () => {
    const wall = placed(new THREE.BoxGeometry(1, 1, 0.2), 0, 0.5, 0);
    const hits = new MeshHit([{ mesh: wall, key: 'wall_front' }]);
    const r = rayFromTo(v(0, 0.5, 3), v(0, 0.5, 0));
    expect(hits.occluded(r, 3)).toBe(true);
    expect(hits.occluded(r, 2)).toBe(false);
  });

  for (const indexed of [true, false]) {
    it(`agrees with a brute-force search over 3000 random triangles (${indexed ? 'indexed' : 'not indexed'})`, () => {
      const g = soup(11, 3000, indexed);
      const mesh = placed(g, 0.3, -0.2, 0.1);
      mesh.rotation.set(0.3, 0.8, -0.2);
      mesh.scale.set(1.2, 0.9, 1.1);
      mesh.updateMatrixWorld(true);
      const hits = new MeshHit([{ mesh, key: 'soup' }]);
      expect(hits.triangles).toBe(3000);
      const rnd = mulberry32(5);
      const tris = Array.from({ length: faceCount(g) }, (_, f) => triangleOf(g, f, mesh.matrixWorld));
      const p = new THREE.Vector3();
      let hitCount = 0;
      for (let i = 0; i < 400; i++) {
        const from = v(rnd() * 6 - 3, rnd() * 6 - 3, rnd() * 6 - 3);
        const ray = rayFromTo(from, v(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1));
        let best = Infinity;
        let bestFace = -1;
        tris.forEach((t, f) => {
          if (ray.intersectTriangle(t.a, t.b, t.c, false, p)) {
            const d = p.distanceTo(ray.origin);
            if (d < best) [best, bestFace] = [d, f];
          }
        });
        const hit = hits.raycast(ray);
        if (bestFace < 0) {
          expect(hit).toBeNull();
          continue;
        }
        hitCount++;
        expect(hit).not.toBeNull();
        expect(hit!.distance).toBeCloseTo(best, 4);
        expect(hit!.point.distanceTo(ray.at(best, p))).toBeLessThan(1e-4);
      }
      expect(hitCount).toBeGreaterThan(100);
    });
  }
});

describe('MeshHit.nearest', () => {
  it('finds the closest point of a wall to a point beside it', () => {
    const wall = placed(new THREE.BoxGeometry(1, 1, 0.2), 0, 0.5, 0);
    const hits = new MeshHit([{ mesh: wall, key: 'wall_front' }]);
    const near = hits.nearest(v(0.2, 0.3, 0.15), 0.1)!;
    expect(near.key).toBe('wall_front');
    expect(near.point.z).toBeCloseTo(0.1, 5);
    expect(near.point.x).toBeCloseTo(0.2, 5);
    expect(near.distance).toBeCloseTo(0.05, 5);
    expect(near.normal.z).toBeCloseTo(1, 5);
    // A corner: the closest point is the box's edge.
    const corner = hits.nearest(v(0.55, 0.3, 0.15), 0.2)!;
    expect(corner.point.x).toBeCloseTo(0.5, 5);
    expect(corner.point.z).toBeCloseTo(0.1, 5);
  });

  it('returns null when nothing is within reach', () => {
    const wall = placed(new THREE.BoxGeometry(1, 1, 0.2), 0, 0.5, 0);
    const hits = new MeshHit([{ mesh: wall, key: 'wall_front' }]);
    expect(hits.nearest(v(0, 0.5, 0.5), 0.3)).toBeNull();
    expect(hits.nearest(v(0, 0.5, 0.5), 0.41)).not.toBeNull();
  });

  it('agrees with a brute-force search over random triangles', () => {
    const g = soup(3, 2000, true);
    const mesh = placed(g);
    const hits = new MeshHit([{ mesh, key: null }]);
    const tris = Array.from({ length: faceCount(g) }, (_, f) => triangleOf(g, f, mesh.matrixWorld));
    const rnd = mulberry32(9);
    const q = new THREE.Vector3();
    for (let i = 0; i < 200; i++) {
      const at = v(rnd() * 2.4 - 1.2, rnd() * 2.4 - 1.2, rnd() * 2.4 - 1.2);
      let best = Infinity;
      for (const t of tris) best = Math.min(best, t.closestPointToPoint(at, q).distanceTo(at));
      const near = hits.nearest(at, 0.25);
      if (best > 0.25) {
        expect(near).toBeNull();
        continue;
      }
      expect(near).not.toBeNull();
      expect(near!.distance).toBeCloseTo(best, 5);
    }
  });
});
