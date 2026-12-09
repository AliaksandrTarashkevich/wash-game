import { describe, expect, it } from 'vitest';
import { dogStart, FACE, faceWeight, PART_ORDER, toDogLocal } from './look';

describe('dogStart', () => {
  it('knows each part by its place in the list', () => {
    const glsl = dogStart({ order: ['tail', 'head', 'collar'], origin: [0, 0.12, 0.04], turn: 0 });
    expect(glsl).toContain('const int P_TAIL = 0;');
    expect(glsl).toContain('const int P_HEAD = 1;');
    expect(glsl).toContain('const int P_COLLAR = 2;');
    // A part the puppy doesn't have can't match any texel.
    expect(glsl).toContain('const int P_TAG = -2;');
    expect(glsl).toContain('vec3 startDirt(ivec2 t, vec4 pos, vec4 nrm)');
  });

  it('cakes the collar and the tag in one thick layer, so nobody sees them until the water finds them', () => {
    const glsl = dogStart({ order: PART_ORDER, origin: [0, 0.12, 0.04], turn: 0 });
    expect(glsl).toMatch(/part == P_COLLAR \|\| part == P_TAG/);
  });

  it("turns points back into the puppy's own frame, as the GLSL does", () => {
    // Turned 90° (its nose toward +x): a point 0.5 m ahead of it is 0.5 m along its own z.
    const q = toDogLocal([0.5, 0.42, 0.04], { origin: [0, 0.12, 0.04], turn: Math.PI / 2 });
    expect(q[0]).toBeCloseTo(0, 9);
    expect(q[1]).toBeCloseTo(0.3, 9);
    expect(q[2]).toBeCloseTo(0.5, 9);
    const glsl = dogStart({ order: PART_ORDER, origin: [0, 0.12, 0.04], turn: Math.PI / 2 });
    expect(glsl).toContain('const vec2 DOG_CS = vec2(0.000000, 1.000000);');
  });
});

describe('faceWeight', () => {
  const ahead: [number, number, number] = [0, 0, 1];

  it('is face round its eyes and its nose, where it looks ahead: they stay clean, so its face reads', () => {
    expect(faceWeight(FACE.nose, ahead)).toBe(1);
    expect(faceWeight(FACE.eyes, ahead)).toBe(1);
    // An eye, 6 cm to the side of the middle between them: still face.
    expect(faceWeight([0.06, FACE.eyes[1], FACE.eyes[2]], ahead)).toBe(1);
  });

  it('is no face on the back of its head, nor on fur that looks away', () => {
    expect(faceWeight([0, 0.75, 0.2], [0, 0.6, -0.8])).toBe(0);
    expect(faceWeight(FACE.nose, [0, 0, -1])).toBe(0);
  });

  it('fades out across the cheeks: no seam where the clean face meets the muddy one', () => {
    const near = faceWeight([FACE.nose[0], FACE.nose[1] - (FACE.inner + FACE.outer) / 2 / 1.3, FACE.nose[2]], ahead);
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(1);
  });
});

describe('PART_ORDER', () => {
  it('lists the head first and the collar and the tag last, as the HUD shows them: the surprise comes at the end', () => {
    expect(PART_ORDER[0]).toBe('head');
    expect(PART_ORDER.slice(-2)).toEqual(['collar', 'tag']);
    expect(new Set(PART_ORDER).size).toBe(9);
  });
});
