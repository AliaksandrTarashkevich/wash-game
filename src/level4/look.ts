import { NOISE3_GLSL } from '../dirt/glsl3';

/**
 * How the puppy is dirty, after the concept (media/007-wash-game/concepts/dog-A.png): it has rolled in mud. Thick wet
 * lumps cake its back, its fluffy chest and the tip of its tail, its paws are dipped in mud and the ends of its ears
 * dragged through it, splashes and round specks run up its legs and belly, and a pale dried film covers the rest, its
 * face too: only its eyes and its nose show through (dogPaint), so its face reads, and its muzzle is smeared. The face
 * has mud to come off, and the water in its face makes it sneeze (reaction.ts). The collar and the name tag are one thick cake of mud: nobody
 * knows they are there until the water finds them. In the mask's three layers:
 * - R (mud: one pass): the wet mud of the paws, the ears, the muzzle, splashes and specks;
 * - G (grime: one pass): the dried film;
 * - B (moss: two passes, and running water doesn't take it): the thick lumps, and the cake over the collar and tag.
 * Where the stream can barely reach (the underside, the fur under the collar), no dirt starts at all.
 *
 * The layers are worked out one by one (dogLumps, dogMud, dogFilm), so a later stage of washing (soap before the
 * rinse) can take them as they are.
 */

/** The puppy's parts in the order the HUD lists them: its face first, the collar and the tag last, as the surprise. */
export const PART_ORDER = ['head', 'chest', 'back', 'belly', 'front_legs', 'hind_legs', 'tail', 'collar', 'tag'];

/** Where the puppy stands on the turntable: its origin (under its paws) and its turn about the vertical, radians. */
export interface DogPlace {
  origin: readonly [number, number, number];
  turn: number;
}

type V3 = readonly [number, number, number];

/** A point of turntable space in the puppy's own frame (x to its left, y up, z ahead). GLSL twin: dogLocal in dogStart. */
export function toDogLocal(p: V3, place: DogPlace): [number, number, number] {
  const c = Math.cos(place.turn);
  const s = Math.sin(place.turn);
  const d = [p[0] - place.origin[0], p[1] - place.origin[1], p[2] - place.origin[2]];
  return [c * d[0] - s * d[2], d[1], s * d[0] + c * d[2]];
}

/**
 * Its face, in the puppy's own frame, measured on the model: its two eyes (the left one here, x > 0; the right one
 * mirrors it) and its nose. The dust and the mud start on its face as on the rest, but round the eyes and the nose (out
 * to `near`, gone by `far`) the paint shows no dirt on what is dark: the eyes and the nose themselves. So its face reads
 * from the start, and the fur round its eyes is as dusty as the rest (a clean patch round them read as yellow rings in
 * the first frames).
 */
export const FACE = {
  eye: [0.062, 0.715, 0.5] as V3,
  nose: [0, 0.67, 0.565] as V3,
  near: 0.04,
  far: 0.06,
  /** Dark, as the clean color's linear luminance: under `dark[0]` no dirt shows there, over `dark[1]` all of it. */
  dark: [0.05, 0.12] as const,
  /** The muzzle and the chin, smeared with mud, and how far the smear reaches. */
  muzzle: [0, 0.585, 0.53] as V3,
  smear: 0.085,
};

/**
 * The fur's gold. The model's texture came out lemon (its fur's median sRGB 224, 185, 74) where the concept is amber
 * (229, 159, 61; media/007-wash-game/models/dog.png), and the game draws the texture's colors near enough as they are.
 * So the paint scales the green and the blue down (linear, `tint`) where the clean color is the fur's own: saturated
 * (from `saturation[0]`, all of it by `[1]`), its hue between orange and yellow (`hue`, as (g − b) / (r − b): 0 red,
 * 1 yellow). The pink tongue, the brown eyes, the red collar, the grey tag and the palest cream keep theirs.
 */
export const FUR = {
  tint: [1, 0.76, 0.85] as V3,
  saturation: [0.35, 0.55] as const,
  hue: [0.3, 0.45] as const,
};

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const LUMA: V3 = [0.2126, 0.7152, 0.0722];

/** A clean color (linear) with the fur's gold moved from the texture's lemon to the concept's amber. GLSL twin: dogPaint. */
export function furTint(c: V3): [number, number, number] {
  const hi = Math.max(c[0], c[1], c[2]);
  const lo = Math.min(c[0], c[1], c[2]);
  const hue = (c[1] - c[2]) / Math.max(c[0] - c[2], 1e-4);
  const w =
    smoothstep(FUR.saturation[0], FUR.saturation[1], (hi - lo) / Math.max(hi, 1e-4)) *
    smoothstep(FUR.hue[0], FUR.hue[1], hue) *
    (1 - smoothstep(1, 1.15, hue));
  return [0, 1, 2].map((i) => c[i] * (1 + (FUR.tint[i] - 1) * w)) as [number, number, number];
}

/**
 * How much of the dirt shows (0–1) at a point of the puppy (its own frame) whose clean color (linear) is `clean`: all of
 * it, but on what is dark round its eyes and its nose. GLSL twin: dogPaint.
 */
export function dirtShows(q: V3, clean: V3): number {
  const eye = Math.hypot(Math.abs(q[0]) - FACE.eye[0], q[1] - FACE.eye[1], q[2] - FACE.eye[2]);
  const nose = Math.hypot(q[0] - FACE.nose[0], q[1] - FACE.nose[1], q[2] - FACE.nose[2]);
  const near = 1 - smoothstep(FACE.near, FACE.far, Math.min(eye, nose));
  const luma = clean[0] * LUMA[0] + clean[1] * LUMA[1] + clean[2] * LUMA[2];
  return 1 - near * (1 - smoothstep(FACE.dark[0], FACE.dark[1], luma));
}

const f = (x: number) => x.toFixed(6);
const v3 = (p: V3) => `vec3(${p.map(f).join(', ')})`;

/**
 * The start-dirt GLSL for the puppy's DirtMask (DirtMaskOptions.start), for its parts in `order` (atlas order) and
 * where it stands. Points come in turntable space; the rules read them in the puppy's own frame, in meters above its
 * paws.
 */
export function dogStart(opts: DogPlace & { order: readonly string[] }): string {
  const part = (key: string) => {
    const i = opts.order.indexOf(key);
    return i < 0 ? -2 : i;
  };
  const [ox, oy, oz] = opts.origin;
  return /* glsl */ `
${NOISE3_GLSL}
const vec3 DOG_O = vec3(${f(ox)}, ${f(oy)}, ${f(oz)});
const vec2 DOG_CS = vec2(${f(Math.cos(opts.turn))}, ${f(Math.sin(opts.turn))});
const vec3 DOG_MUZZLE = ${v3(FACE.muzzle)};
${PART_ORDER.map((k) => `const int P_${k.toUpperCase()} = ${part(k)};`).join('\n')}
vec3 dogLocal(vec3 d) {
  return vec3(DOG_CS.x * d.x - DOG_CS.y * d.z, d.y, DOG_CS.y * d.x + DOG_CS.x * d.z);
}
// Round specks of thrown mud: a ball about a jittered point in some cells of a grid \`cell\` m wide (as the pig's).
float dogSpeck(vec3 q, float cell, float share, float radius) {
  vec3 p = q / cell;
  vec3 i = floor(p);
  vec3 fr = fract(p);
  float best = 0.0;
  for (int z = -1; z <= 1; z++) {
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec3 g = vec3(float(x), float(y), float(z));
        vec3 id = i + g;
        if (w_hash3(id + 0.37) > share) continue;
        float r = radius / cell * (0.55 + 0.9 * w_hash3(id + 5.1));
        float d = length(g + w_hash33(id) - fr);
        best = max(best, smoothstep(r, r * 0.5, d));
      }
    }
  }
  return best;
}
// The thick lumps (B): a saddle over the back from the shoulders to the rump, its lower edge wandering and dripping
// down the flanks; the fluffy chest under the chin; the tip of the tail.
float dogLumps(vec3 q) {
  float h = q.y;
  float line = 0.47 + 0.06 * w_fbm3(q * 3.0 + 1.7);
  float drip = 0.22 * pow(w_noise3(vec3(q.x * 7.0, 0.5, q.z * 30.0)), 2.0);
  float saddle = smoothstep(line - drip - 0.025, line - drip + 0.015, h);
  saddle *= smoothstep(0.34, 0.12, q.z + 0.05 * w_noise3(q * 5.0)) * smoothstep(-0.42, -0.25, q.z);
  saddle *= 1.0 - smoothstep(0.66, 0.7, h);
  float chest = smoothstep(0.3, 0.4, q.z + 0.04 * w_noise3(q * 6.0)) * smoothstep(0.24, 0.3, h) * (1.0 - smoothstep(0.47, 0.53, h));
  float tail = smoothstep(0.7, 0.8, h + 0.05 * w_noise3(q * 8.0)) * smoothstep(-0.12, -0.2, q.z);
  float lumps = smoothstep(0.3, 0.62, w_fbm3(q * 4.5 + 4.0));
  float dripping = saddle * smoothstep(line + 0.005, line - 0.03, h);
  float cake = max(max(saddle, chest * 0.9), tail * 0.85);
  return max(cake * mix(0.42, 0.95, lumps), dripping * 0.9);
}
// The wet mud (R): paws dipped in it, splashes up the legs and the belly, specks on the flanks, the ends of the ears,
// and a smear over the muzzle and the chin.
float dogMud(vec3 q) {
  float h = q.y;
  float sock = 1.0 - smoothstep(0.08, 0.13 + 0.07 * w_noise3(q * 14.0), h);
  float splash = smoothstep(0.55, 0.7, w_fbm3(q * 14.0 + 3.1)) * (1.0 - smoothstep(0.22, 0.5, h));
  float low = 1.0 - smoothstep(0.2, 0.7, h);
  float speck = max(dogSpeck(q, 0.03, 0.35, 0.009) * low, dogSpeck(q + 1.3, 0.045, 0.2, 0.006));
  float ears = smoothstep(0.16, 0.2, abs(q.x)) * (1.0 - smoothstep(0.58, 0.64 + 0.04 * w_noise3(q * 12.0), h)) * smoothstep(0.48, 0.52, h) * smoothstep(0.2, 0.3, q.z);
  float muzzle = (1.0 - smoothstep(0.05, ${f(FACE.smear)}, length(q - DOG_MUZZLE) + 0.025 * w_noise3(q * 20.0)));
  return max(max(sock * 0.92, splash * 0.85), max(speck * 0.85, max(ears * 0.9, muzzle * 0.88)));
}
// The dried film (G): dust over the whole puppy, its face too, heavier low down and in the folds.
float dogFilm(vec3 q, float ao) {
  float h = q.y;
  float crust = 0.62 + 0.16 * w_fbm3(q * 6.0) + 0.1 * (1.0 - smoothstep(0.1, 0.45, h)) + 0.1 * (1.0 - ao);
  return clamp(crust, 0.0, 1.0);
}
vec3 startDirt(ivec2 t, vec4 pos, vec4 nrm) {
  vec3 q = dogLocal(pos.xyz - DOG_O);
  int part = w_blockPatch(t);
  // No dirt where the stream can barely reach: it could never come off.
  float reach = smoothstep(0.25, 0.5, texelFetch(uPattern, t, 0).a);
  // The collar and the tag: one thick cake, so nobody sees what is under it until it comes off.
  if (part == P_COLLAR || part == P_TAG) return vec3(0.0, 1.0, 0.97) * reach;
  return vec3(dogMud(q), dogFilm(q, pos.w), dogLumps(q)) * reach;
}
`;
}

/**
 * The puppy's colors (MeshDirtOptions.paint), linear, for where it stands. Clean: its fur's gold moved toward the
 * concept's amber (FUR). Dirty: wet mud dark and glossy, the dried film a pale grey-tan dust with the gold of the fur
 * showing through where it's thin, the thick lumps a warm mid brown, lighter where they bulge; and none of it on what is
 * dark round its eyes and its nose (FACE).
 */
export function dogPaint(place: DogPlace): string {
  const [ox, oy, oz] = place.origin;
  const c = Math.cos(place.turn);
  const s = Math.sin(place.turn);
  return /* glsl */ `
// The fur's gold (twin of furTint in look.ts).
float dog_hi = max(w_clean.r, max(w_clean.g, w_clean.b));
float dog_lo = min(w_clean.r, min(w_clean.g, w_clean.b));
float dog_hue = (w_clean.g - w_clean.b) / max(w_clean.r - w_clean.b, 1e-4);
float dog_fur = smoothstep(${f(FUR.saturation[0])}, ${f(FUR.saturation[1])}, (dog_hi - dog_lo) / max(dog_hi, 1e-4))
  * smoothstep(${f(FUR.hue[0])}, ${f(FUR.hue[1])}, dog_hue) * (1.0 - smoothstep(1.0, 1.15, dog_hue));
w_clean *= mix(vec3(1.0), ${v3(FUR.tint)}, dog_fur);
// Its eyes and its nose show through the dirt (twin of dirtShows in look.ts).
vec3 dog_d = w_sp - vec3(${f(ox)}, ${f(oy)}, ${f(oz)});
vec3 dog_q = vec3(${f(c)} * dog_d.x - ${f(s)} * dog_d.z, dog_d.y, ${f(s)} * dog_d.x + ${f(c)} * dog_d.z);
float dog_near = 1.0 - smoothstep(${f(FACE.near)}, ${f(FACE.far)}, min(length(vec3(abs(dog_q.x), dog_q.yz) - ${v3(FACE.eye)}), length(dog_q - ${v3(FACE.nose)})));
w_vis *= 1.0 - dog_near * (1.0 - smoothstep(${f(FACE.dark[0])}, ${f(FACE.dark[1])}, dot(w_clean, ${v3(LUMA)})));
w_mud = vec3(0.1, 0.062, 0.036) * (0.8 + 0.4 * w_noise3(w_sp * 30.0)) * w_rim.r;
float dog_thin = smoothstep(0.35, 0.85, w_noise3(w_sp * 5.0 + 2.0));
vec3 dog_dust = vec3(0.34, 0.26, 0.17) * (0.86 + 0.28 * w_noise3(w_sp * 55.0));
w_grime = mix(dog_dust, w_clean, 0.1 + 0.3 * dog_thin) * w_rim.g;
// The lumps' own bumps, lit from above: lighter on their tops, darker underneath.
float dog_bump = w_fbm3(w_sp * 6.0);
float dog_lit = clamp(0.85 + 5.0 * (w_fbm3(w_sp * 6.0 + vec3(0.0, 0.15, 0.0)) - dog_bump), 0.55, 1.25);
w_moss = vec3(0.19, 0.105, 0.05) * (0.75 + 0.5 * dog_bump) * dog_lit * w_rim.b;
w_gloss = max(w_vis.r * 0.75, w_vis.b * 0.85);
`;
}
