import { describe, expect, it } from 'vitest';
import { FACE, faceWeight, PART_ORDER, pigStart, toPigLocal } from './look';

describe('pigStart', () => {
  it('knows each part by its place in the list', () => {
    const glsl = pigStart({ order: ['tail', 'head', 'snout'], origin: [0, 0.12, 0.05], turn: 0 });
    expect(glsl).toContain('const int P_TAIL = 0;');
    expect(glsl).toContain('const int P_HEAD = 1;');
    expect(glsl).toContain('const int P_SNOUT = 2;');
    // A part the pig doesn't have can't match any texel.
    expect(glsl).toContain('const int P_BACK = -2;');
    expect(glsl).toContain('vec3 startDirt(ivec2 t, vec4 pos, vec4 nrm)');
  });

  it('dirties the fence and the bucket by rules of their own', () => {
    const glsl = pigStart({ order: PART_ORDER, origin: [0, 0.12, 0.05], turn: 0 });
    expect(glsl).toContain('const int P_FENCE = 7;');
    expect(glsl).toContain('const int P_BUCKET = 8;');
    expect(glsl).toMatch(/part == P_FENCE/);
    expect(glsl).toMatch(/part == P_BUCKET/);
  });

  it("turns points back into the pig's own frame, as the GLSL does", () => {
    // The pig stands turned 90° (its snout toward +x): a point 0.5 m ahead of it is 0.5 m along its own z.
    const q = toPigLocal([0.5, 0.42, 0.05], { origin: [0, 0.12, 0.05], turn: Math.PI / 2 });
    expect(q[0]).toBeCloseTo(0, 9);
    expect(q[1]).toBeCloseTo(0.3, 9);
    expect(q[2]).toBeCloseTo(0.5, 9);
    const glsl = pigStart({ order: PART_ORDER, origin: [0, 0.12, 0.05], turn: Math.PI / 2 });
    expect(glsl).toContain('const vec2 PIG_CS = vec2(0.000000, 1.000000);');
  });
});

describe('faceWeight', () => {
  const ahead: [number, number, number] = [Math.sin(FACE.turn), 0, Math.cos(FACE.turn)];

  it('is face round the snout, where it looks ahead: the eyes and the smile stay clean', () => {
    expect(faceWeight(FACE.snout, ahead)).toBe(1);
    // An eye: 9 cm up and back from the snout, looking ahead.
    expect(faceWeight([FACE.snout[0] - 0.03, FACE.snout[1] + 0.06, FACE.snout[2] - 0.06], ahead)).toBe(1);
  });

  it('is no face on the back of the neck, nor on skin that looks away', () => {
    expect(faceWeight([-0.1, 0.6, 0.05], [-0.5, 0, -0.85])).toBe(0);
    expect(faceWeight(FACE.snout, [-ahead[0], 0, -ahead[2]])).toBe(0);
  });

  it('fades out across the cheeks, whichever part they are on: no seam where the head meets the body', () => {
    const near = faceWeight([FACE.snout[0] - (FACE.inner + FACE.outer) / 2, FACE.snout[1], FACE.snout[2]], ahead);
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(1);
    const glsl = pigStart({ order: PART_ORDER, origin: [0, 0.12, 0.05], turn: 0 });
    expect(glsl).toContain(`const vec3 PIG_SNOUT = vec3(${FACE.snout.map((v) => v.toFixed(6)).join(', ')});`);
    expect(glsl).not.toMatch(/part == P_HEAD/);
  });
});

describe('PART_ORDER', () => {
  it("lists the pig's face first and its tail last, then the fence and the bucket by it, as the HUD shows them", () => {
    expect(PART_ORDER).toEqual(['snout', 'head', 'back', 'belly', 'front_legs', 'hind_legs', 'tail', 'fence', 'bucket']);
  });
});
