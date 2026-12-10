import { describe, expect, it } from 'vitest';
import { dirtShows, dogPaint, dogStart, FACE, furTint, PART_ORDER, toDogLocal } from './look';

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

  it('leaves no crust under the wet mud, so washing the mud off shows the clean fur', () => {
    const glsl = dogStart({ order: PART_ORDER, origin: [0, 0.12, 0.04], turn: 0 });
    expect(glsl).toContain('const float MUD_FULL = 0.800000;');
    expect(glsl).toMatch(/dogFilm\(q, pos\.w\) \* \(1\.0 - smoothstep\(MUD_FULL, MUD_FULL \+ 0\.05, mud\)\)/);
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

const lin = (c: number) => ((c / 255 + 0.055) / 1.055) ** 2.4;
const srgb = (c: number) => Math.round((1.055 * c ** (1 / 2.4) - 0.055) * 255);
const fromSrgb = (r: number, g: number, b: number) => [lin(r), lin(g), lin(b)] as const;
const toSrgb = (c: readonly number[]) => c.map(srgb);

describe('dirtShows', () => {
  const eyeDark = fromSrgb(45, 30, 22);
  const nose = fromSrgb(38, 34, 34);
  const fur = fromSrgb(224, 185, 74);

  it('shows no dirt on its eyes and its nose, so its face reads', () => {
    expect(dirtShows(FACE.eye, eyeDark)).toBe(0);
    expect(dirtShows([-FACE.eye[0], FACE.eye[1], FACE.eye[2]], eyeDark)).toBe(0);
    expect(dirtShows(FACE.nose, nose)).toBe(0);
  });

  it('shows it all on the fur round its eyes, between them too: no clean rings', () => {
    expect(dirtShows(FACE.eye, fur)).toBe(1);
    expect(dirtShows([0, FACE.eye[1], FACE.eye[2]], fur)).toBe(1);
  });

  it('shows it all on what is dark anywhere else', () => {
    expect(dirtShows([0.14, 0.05, 0.3], eyeDark)).toBe(1);
    expect(dirtShows([FACE.eye[0], FACE.eye[1] + FACE.far + 0.01, FACE.eye[2]], eyeDark)).toBe(1);
  });
});

describe('furTint', () => {
  it("moves the texture's lemon fur close to the concept's amber", () => {
    const [r, g, b] = toSrgb(furTint(fromSrgb(224, 185, 74)));
    // The concept's fur: sRGB 229, 159, 61.
    expect(Math.abs(r - 229)).toBeLessThan(8);
    expect(Math.abs(g - 159)).toBeLessThan(8);
    expect(Math.abs(b - 61)).toBeLessThan(8);
  });

  it('keeps the colors that are not the fur: tongue, eyes, collar, tag, white, black', () => {
    for (const c of [
      [222, 120, 122],
      [90, 50, 30],
      [200, 40, 40],
      [160, 160, 166],
      [255, 255, 255],
      [0, 0, 0],
    ]) {
      expect(toSrgb(furTint(fromSrgb(c[0], c[1], c[2])))).toEqual(c);
    }
  });

  it('barely touches the palest cream', () => {
    const [, g] = toSrgb(furTint(fromSrgb(250, 236, 205)));
    expect(g).toBeGreaterThan(228);
  });
});

describe('dogPaint', () => {
  it('reads points in the puppy\'s own frame, for where it stands', () => {
    const glsl = dogPaint({ origin: [0.1, 0.2, 0.3], turn: Math.PI / 2 });
    expect(glsl).toContain('vec3 dog_d = w_sp - vec3(0.100000, 0.200000, 0.300000);');
    expect(glsl).toContain('vec3 dog_q = vec3(0.000000 * dog_d.x - 1.000000 * dog_d.z');
    expect(glsl).toContain('w_vis *= 1.0 - dog_near');
    expect(glsl).toContain('w_clean *= mix(vec3(1.0), vec3(1.000000, 0.760000, 0.850000), dog_fur);');
  });
});

describe('PART_ORDER', () => {
  it('lists the head first and the collar and the tag last, as the HUD shows them: the surprise comes at the end', () => {
    expect(PART_ORDER[0]).toBe('head');
    expect(PART_ORDER.slice(-2)).toEqual(['collar', 'tag']);
    expect(new Set(PART_ORDER).size).toBe(9);
  });
});
