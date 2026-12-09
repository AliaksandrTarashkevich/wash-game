import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildDish, discAt, discUv, DISHES, profileOf, roundCorners, UNWRAP, wallAt } from './shapes';

/** Calls fn with each triangle's three corners as indices. */
function triangles(g: THREE.BufferGeometry, fn: (a: number, b: number, c: number) => void): void {
  const idx = g.index!;
  for (let i = 0; i < idx.count; i += 3) fn(idx.getX(i), idx.getX(i + 1), idx.getX(i + 2));
}

/** How many triangles face the other way from their vertex normals, and how many have no area at all. */
function badFaces(g: THREE.BufferGeometry): { flipped: number; flat: number } {
  const pos = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const n = new THREE.Vector3();
  let flipped = 0;
  let flat = 0;
  triangles(g, (i, j, k) => {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, j);
    c.fromBufferAttribute(pos, k);
    const face = b.sub(a).cross(c.sub(a));
    if (face.length() < 1e-12) {
      flat++;
      return;
    }
    n.fromBufferAttribute(nrm, i).add(c.fromBufferAttribute(nrm, j)).add(a.fromBufferAttribute(nrm, k));
    if (face.dot(n) <= 0) flipped++;
  });
  return { flipped, flat };
}

/** Cells of a grid over the unwrap square covered by more than one triangle's inside (edges shared don't count). */
function overlaps(geos: THREE.BufferGeometry[], cells = 256): number {
  const count = new Uint8Array(cells * cells);
  let twice = 0;
  for (const g of geos) {
    const uv = g.getAttribute('uv1');
    triangles(g, (i, j, k) => {
      const ax = uv.getX(i) * cells;
      const ay = uv.getY(i) * cells;
      const bx = uv.getX(j) * cells;
      const by = uv.getY(j) * cells;
      const cx = uv.getX(k) * cells;
      const cy = uv.getY(k) * cells;
      const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(area) < 1e-9) return;
      for (let y = Math.floor(Math.min(ay, by, cy)); y <= Math.ceil(Math.max(ay, by, cy)); y++) {
        for (let x = Math.floor(Math.min(ax, bx, cx)); x <= Math.ceil(Math.max(ax, bx, cx)); x++) {
          if (x < 0 || y < 0 || x >= cells || y >= cells) continue;
          const px = x + 0.5;
          const py = y + 0.5;
          const w0 = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / area;
          const w1 = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / area;
          const w2 = 1 - w0 - w1;
          const e = 1e-6;
          if (w0 > e && w1 > e && w2 > e) {
            if (count[y * cells + x]++ === 1) twice++;
          }
        }
      }
    });
  }
  return twice;
}

describe('the dishes', () => {
  it('come in order, the big plate last', () => {
    expect(DISHES.map((d) => d.id)).toEqual(['plate', 'bowl', 'mug', 'saucer', 'pan', 'bigPlate']);
  });

  it('round their corners and keep the ends on the axis', () => {
    const p = roundCorners([[0, 0], [1, 0], [1, 1], [0, 1]]);
    expect(p[0]).toEqual([0, 0]);
    expect(p[p.length - 1]).toEqual([0, 1]);
    // A corner is cut: no point reaches it any more.
    expect(p.some(([x, y]) => x === 1 && y === 0)).toBe(false);
  });

  it('split their profile at the rim, front then back', () => {
    for (const spec of DISHES) {
      const p = profileOf(spec);
      expect(p.points[0][0]).toBe(0);
      expect(p.points[p.points.length - 1][0]).toBe(0);
      expect(p.radius).toBe(Math.max(...p.points.map((q) => q[0])));
      expect(p.front).toBeGreaterThan(0);
      expect(p.back).toBeGreaterThan(0);
      // The origin is the middle of the dish's height.
      const ys = p.points.map((q) => q[1]);
      expect(Math.max(...ys) + Math.min(...ys)).toBeCloseTo(0, 9);
    }
  });

  it('are about the sizes the level is laid out for', () => {
    const r = (id: string) => profileOf(DISHES.find((d) => d.id === id)!).radius;
    expect(r('plate')).toBeGreaterThan(0.39);
    expect(r('plate')).toBeLessThan(0.41);
    expect(r('bigPlate')).toBeGreaterThan(r('plate'));
    expect(r('saucer')).toBeLessThan(r('bowl'));
    expect(profileOf(DISHES.find((d) => d.id === 'mug')!).height).toBeGreaterThan(0.4);
  });

  it('find a point of the unwrap again from its face, rho and theta', () => {
    for (const face of ['front', 'back'] as const) {
      const uv = discUv(face, 0.6, 1.1);
      const back = discAt(uv.x, uv.y)!;
      expect(back.face).toBe(face);
      expect(back.rho).toBeCloseTo(0.6, 9);
      expect(back.theta).toBeCloseTo(1.1, 9);
    }
    expect(discAt(0.95, 0.05)).toBeNull();
  });

  for (const spec of DISHES) {
    describe(spec.label, () => {
      const dish = buildDish(spec);
      const geos = [dish.body, ...(dish.handle ? [dish.handle] : [])];

      it('faces outward everywhere and has no flat triangles', () => {
        for (const g of geos) expect(badFaces(g)).toEqual({ flipped: 0, flat: 0 });
      });

      it('keeps both UV sets the same and inside the square', () => {
        for (const g of geos) {
          const uv = g.getAttribute('uv');
          const uv1 = g.getAttribute('uv1');
          for (let i = 0; i < uv1.count; i++) {
            expect(uv1.getX(i)).toBe(uv.getX(i));
            expect(uv1.getY(i)).toBe(uv.getY(i));
            expect(uv1.getX(i)).toBeGreaterThanOrEqual(0);
            expect(uv1.getX(i)).toBeLessThanOrEqual(1);
            expect(uv1.getY(i)).toBeGreaterThanOrEqual(0);
            expect(uv1.getY(i)).toBeLessThanOrEqual(1);
          }
        }
      });

      it('unwraps without overlaps', () => {
        expect(overlaps(geos)).toBe(0);
      });

      it('puts its body in the two discs and a handle in the corner strip', () => {
        const uv = dish.body.getAttribute('uv1');
        for (let i = 0; i < uv.count; i++) expect(discAt(uv.getX(i), uv.getY(i), 1e-5)).not.toBeNull();
        if (dish.handle) {
          const h = dish.handle.getAttribute('uv1');
          const s = UNWRAP.strip;
          for (let i = 0; i < h.count; i++) {
            expect(h.getX(i)).toBeGreaterThanOrEqual(s.x0 - 1e-9);
            expect(h.getX(i)).toBeLessThanOrEqual(s.x1 + 1e-9);
            expect(h.getY(i)).toBeGreaterThanOrEqual(s.y0 - 1e-9);
            expect(h.getY(i)).toBeLessThanOrEqual(s.y1 + 1e-9);
            expect(discAt(h.getX(i), h.getY(i), 0.01)).toBeNull();
          }
        }
      });
    });
  }

  it("sinks the mug's handle into its wall, never through to the inside", () => {
    const mug = buildDish(DISHES.find((d) => d.id === 'mug')!);
    const pos = mug.handle!.getAttribute('position');
    let inner = Infinity;
    for (let i = 0; i < pos.count; i++) inner = Math.min(inner, Math.hypot(pos.getX(i), pos.getZ(i)));
    // The inside wall stands at 0.155 m.
    expect(inner).toBeGreaterThan(0.155);
    expect(inner).toBeLessThan(0.172);
  });
});

describe("the pan's handle", () => {
  const pan = buildDish(DISHES.find((d) => d.id === 'pan')!);
  const pos = pan.handle!.getAttribute('position');
  const nrm = pan.handle!.getAttribute('normal');

  it('meets the slanted wall and never pokes into the pan', () => {
    let touching = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const r = Math.hypot(pos.getX(i), pos.getZ(i));
      const inner = wallAt(pan.profile, 'front', y);
      if (inner !== null) expect(r).toBeGreaterThan(inner + 0.004);
      const outer = wallAt(pan.profile, 'back', y)!;
      if (Math.abs(r - (outer - 0.002)) < 1e-4) touching++;
    }
    expect(touching).toBeGreaterThan(20);
  });

  it('caps its root toward the pan and rounds its tip away from it', () => {
    let back = 0;
    let out = 0;
    for (let i = 0; i < nrm.count; i++) {
      if (nrm.getX(i) < -0.95) back++;
      if (nrm.getX(i) > 0.95) out++;
    }
    expect(back).toBeGreaterThan(20);
    expect(out).toBeGreaterThan(20);
  });
});
