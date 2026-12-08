import { describe, expect, it } from 'vitest';
import { PART_ORDER, pigStart, toPigLocal } from './look';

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

describe('PART_ORDER', () => {
  it('lists the face first and the tail last, as the HUD shows them', () => {
    expect(PART_ORDER).toEqual(['snout', 'head', 'back', 'belly', 'front_legs', 'hind_legs', 'tail']);
  });
});
