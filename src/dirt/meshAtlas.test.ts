import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { blockAreasOf, blockPartsOf, fitScale, geometryArea, layoutParts, maskSide, orbitEyes, partUvTransform, uvCover, washParts } from './meshAtlas';

const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('layoutParts', () => {
  it('gives a part its mask and a 2-texel gutter on each side, rounded up to whole 16-texel blocks', () => {
    // 100 + 2 × 2 = 104 → 112.
    expect(layoutParts([100], 2048, 1024)).toEqual([{ x: 0, y: 0, w: 112, h: 112 }]);
  });

  it('scales every mask before adding the gutter', () => {
    // 1000 × 0.5 + 4 = 504 → 512.
    expect(layoutParts([1000], 2048, 1024, 0.5)[0].w).toBe(512);
  });

  it("packs the pig's seven masks at 2 mm texels into 2048 × 1024, on blocks, apart and inside", () => {
    const rects = layoutParts([704, 640, 560, 272, 240, 192, 128], 2048, 1024);
    expect(rects).toHaveLength(7);
    rects.forEach((r, i) => {
      for (const v of [r.x, r.y, r.w, r.h]) expect(v % 16).toBe(0);
      expect(r.x + r.w).toBeLessThanOrEqual(2048);
      expect(r.y + r.h).toBeLessThanOrEqual(1024);
      rects.slice(i + 1).forEach((s) => expect(overlap(r, s)).toBe(false));
    });
    // Each rect keeps its own part's size, in the order the parts were given.
    expect(rects.map((r) => r.w)).toEqual([720, 656, 576, 288, 256, 208, 144]);
  });

  it('refuses masks that do not fit', () => {
    expect(() => layoutParts([1100], 2048, 1024)).toThrow(/full/);
  });
});

describe('fitScale', () => {
  it('keeps full size when everything fits', () => {
    expect(fitScale([704, 640, 560], 2048, 1024)).toBe(1);
  });

  it('shrinks the masks just enough to fit', () => {
    // Three 1024 masks in 2048 × 1024 fit as one row of three rects of at most 672 texels (688 × 3 > 2048, and two
    // rows of 688 are taller than 1024): 1024 s + 4 <= 672.
    const s = fitScale([1024, 1024, 1024], 2048, 1024);
    expect(s).toBeLessThanOrEqual((672 - 4) / 1024);
    expect(s).toBeGreaterThan((656 - 4) / 1024);
    expect(() => layoutParts([1024, 1024, 1024], 2048, 1024, s)).not.toThrow();
  });
});

describe('maskSide', () => {
  it('sizes a mask so the surface gets the asked texel, from its area and how much of its UV square it covers', () => {
    // 1 m² over half the square: the square spans √2 m a side; at 2 mm a texel that is 707.1 → 708 texels.
    expect(maskSide(1, 0.5, 0.002)).toBe(708);
  });
});

describe('partUvTransform', () => {
  it('maps a part’s UV square onto its rect inside the gutter, in atlas uv', () => {
    const t = partUvTransform({ x: 16, y: 32, w: 112, h: 112 }, 2048, 1024);
    expect(t.x).toBeCloseTo(18 / 2048, 9);
    expect(t.y).toBeCloseTo(34 / 1024, 9);
    expect(t.z).toBeCloseTo(108 / 2048, 9);
    expect(t.w).toBeCloseTo(108 / 1024, 9);
  });
});

describe('blockPartsOf', () => {
  it('marks every 16-texel block of a rect with its part, and the rest with −1', () => {
    const b = blockPartsOf([{ x: 16, y: 32, w: 112, h: 112 }, { x: 128, y: 0, w: 32, h: 16 }], 2048, 1024);
    const at = (bx: number, by: number) => b[by * 128 + bx];
    expect(b.length).toBe(128 * 64);
    expect(at(1, 2)).toBe(0);
    expect(at(7, 8)).toBe(0);
    expect(at(8, 8)).toBe(-1);
    expect(at(0, 0)).toBe(-1);
    expect(at(8, 0)).toBe(1);
    expect(at(9, 0)).toBe(1);
    expect(at(10, 0)).toBe(-1);
  });
});

/** A 2 m × 1 m rectangle in the XY plane, two triangles, its uv1 covering [0, 0.5] × [0, 0.25]. */
function rectangle(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 2, 0, 0, 2, 1, 0, 0, 1, 0], 3));
  g.setAttribute('uv1', new THREE.Float32BufferAttribute([0, 0, 0.5, 0, 0.5, 0.25, 0, 0.25], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

describe('geometryArea and uvCover', () => {
  it('measures the surface in square meters, after the given placement', () => {
    expect(geometryArea(rectangle())).toBeCloseTo(2, 9);
    expect(geometryArea(rectangle(), new THREE.Matrix4().makeScale(3, 1, 1))).toBeCloseTo(6, 9);
  });

  it('measures how much of the UV square the triangles cover', () => {
    expect(uvCover(rectangle())).toBeCloseTo(0.125, 9);
  });
});

describe('washParts', () => {
  it('groups the meshes under a root by their washable part, with its label, in the order first met', () => {
    const mk = (part: string, label: string) => {
      const m = new THREE.Mesh(rectangle());
      m.userData = { washPart: part, washLabel: label };
      return m;
    };
    const back1 = mk('back', 'Back');
    const tail = mk('tail', 'Tail');
    const back2 = mk('back', 'Back');
    const root = new THREE.Group();
    root.add(back1, new THREE.Mesh(rectangle()), back2);
    back1.add(tail);
    const parts = washParts(root, (meshes) => meshes.length * 100);
    expect(parts.map((p) => [p.key, p.label, p.meshes.length, p.mask])).toEqual([
      ['back', 'Back', 2, 200],
      ['tail', 'Tail', 1, 100],
    ]);
    expect(parts[0].meshes).toEqual([back1, back2]);
  });
});

describe('blockAreasOf', () => {
  it('gives every block of a part the area one of its texels covers, and 0 elsewhere', () => {
    // 2 m² over an eighth of a 108-texel square: 2 / (0.125 × 108²) = 2 / 1458 m² a texel.
    const a = blockAreasOf([{ x: 0, y: 0, w: 112, h: 112 }], [{ area: 2, cover: 0.125 }], 2048, 1024);
    expect(a[0]).toBeCloseTo(2 / 1458, 9);
    expect(a[6 * 128 + 6]).toBeCloseTo(2 / 1458, 9);
    expect(a[7]).toBe(0);
  });
});

describe('orbitEyes', () => {
  it('puts eyes all around the look point, at each distance and height above it', () => {
    const eyes = orbitEyes(new THREE.Vector3(0, 0.5, 0), [2], [0, Math.PI / 6], 4);
    expect(eyes).toHaveLength(8);
    const level = eyes.filter((e) => Math.abs(e.y - 0.5) < 1e-9);
    const r = (x: number) => Math.round(x * 1e6) / 1e6 + 0; // + 0 turns −0 into 0
    expect(level.map((e) => [r(e.x), r(e.z)]).sort()).toEqual(
      [[-2, 0], [0, -2], [0, 2], [2, 0]].sort(),
    );
    // 30° up: 1 m above the look point, √3 m out.
    const raised = eyes.filter((e) => Math.abs(e.y - 1.5) < 1e-9);
    expect(raised).toHaveLength(4);
    raised.forEach((e) => expect(Math.hypot(e.x, e.z)).toBeCloseTo(Math.sqrt(3), 9));
  });
});
