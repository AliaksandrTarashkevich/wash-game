import { NOISE3_GLSL } from '../dirt/glsl3';

/**
 * How the puppy is dirty, after the concept (media/007-wash-game/concepts/dog-A.png): it has rolled in mud. Thick wet
 * lumps cake its back, its fluffy chest and the tip of its tail, its paws are dipped in mud and the ends of its ears
 * dragged through it, splashes and round specks run up its legs and belly, and a pale dried film covers the rest. Its
 * eyes and its nose stay clean, so its face reads, but its muzzle is smeared: the face has mud to come off, and the
 * water in its face makes it sneeze (reaction.ts). The collar and the name tag are one thick cake of mud: nobody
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
 * The clean bits of the face, in the puppy's own frame: round its eyes and round its nose (measured on the model).
 * Fur within `inner` of them is clean and the clean fades out by `outer`, only where it looks ahead.
 */
export const FACE = {
  eyes: [0, 0.715, 0.5] as V3,
  nose: [0, 0.67, 0.565] as V3,
  inner: 0.055,
  outer: 0.1,
  /** The muzzle and the chin, smeared with mud, and how far the smear reaches. */
  muzzle: [0, 0.585, 0.53] as V3,
  smear: 0.085,
};

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const dist = (a: V3, b: V3, ky = 1) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * ky, a[2] - b[2]);

/**
 * How much a point of the fur is clean face (0–1): near the eyes (wide across, to take both) or the nose, and looking
 * ahead. It reads where the point is, never which part it is on: no seam. GLSL twin: dogFace.
 */
export function faceWeight(q: V3, n: V3): number {
  const eyes = dist([q[0] * 0.55, q[1], q[2]], FACE.eyes);
  const nose = dist(q, FACE.nose) * 1.3;
  const d = Math.min(eyes, nose);
  return (1 - smoothstep(FACE.inner, FACE.outer, d)) * smoothstep(-0.1, 0.35, n[2]);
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
const vec3 DOG_EYES = ${v3(FACE.eyes)};
const vec3 DOG_NOSE = ${v3(FACE.nose)};
const vec3 DOG_MUZZLE = ${v3(FACE.muzzle)};
${PART_ORDER.map((k) => `const int P_${k.toUpperCase()} = ${part(k)};`).join('\n')}
vec3 dogLocal(vec3 d) {
  return vec3(DOG_CS.x * d.x - DOG_CS.y * d.z, d.y, DOG_CS.y * d.x + DOG_CS.x * d.z);
}
// How much a point is clean face: round the eyes and the nose, looking ahead (twin of faceWeight in look.ts).
float dogFace(vec3 q, vec3 n) {
  float eyes = length(vec3(q.x * 0.55, q.y, q.z) - DOG_EYES);
  float nose = length(q - DOG_NOSE) * 1.3;
  return (1.0 - smoothstep(${f(FACE.inner)}, ${f(FACE.outer)}, min(eyes, nose))) * smoothstep(-0.1, 0.35, n.z);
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
float dogLumps(vec3 q, float face) {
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
  return max(cake * mix(0.42, 0.95, lumps), dripping * 0.9) * (1.0 - face);
}
// The wet mud (R): paws dipped in it, splashes up the legs and the belly, specks on the flanks, the ends of the ears,
// and a smear over the muzzle and the chin.
float dogMud(vec3 q, float face) {
  float h = q.y;
  float sock = 1.0 - smoothstep(0.08, 0.13 + 0.07 * w_noise3(q * 14.0), h);
  float splash = smoothstep(0.55, 0.7, w_fbm3(q * 14.0 + 3.1)) * (1.0 - smoothstep(0.22, 0.5, h));
  float low = 1.0 - smoothstep(0.2, 0.7, h);
  float speck = max(dogSpeck(q, 0.03, 0.35, 0.009) * low, dogSpeck(q + 1.3, 0.045, 0.2, 0.006)) * (1.0 - face);
  float ears = smoothstep(0.16, 0.2, abs(q.x)) * (1.0 - smoothstep(0.58, 0.64 + 0.04 * w_noise3(q * 12.0), h)) * smoothstep(0.48, 0.52, h) * smoothstep(0.2, 0.3, q.z);
  float muzzle = (1.0 - smoothstep(0.05, ${f(FACE.smear)}, length(q - DOG_MUZZLE) + 0.025 * w_noise3(q * 20.0))) * (1.0 - face * 0.85);
  return max(max(sock * 0.92, splash * 0.85), max(speck * 0.85, max(ears * 0.9, muzzle * 0.88)));
}
// The dried film (G): dust over the whole puppy, heavier low down and in the folds, none round its eyes and nose.
float dogFilm(vec3 q, float face, float ao) {
  float h = q.y;
  float crust = 0.62 + 0.16 * w_fbm3(q * 6.0) + 0.1 * (1.0 - smoothstep(0.1, 0.45, h)) + 0.1 * (1.0 - ao);
  return clamp(crust, 0.0, 1.0) * (1.0 - face);
}
vec3 startDirt(ivec2 t, vec4 pos, vec4 nrm) {
  vec3 q = dogLocal(pos.xyz - DOG_O);
  vec3 n = dogLocal(nrm.xyz);
  int part = w_blockPatch(t);
  // No dirt where the stream can barely reach: it could never come off.
  float reach = smoothstep(0.25, 0.5, texelFetch(uPattern, t, 0).a);
  // The collar and the tag: one thick cake, so nobody sees what is under it until it comes off.
  if (part == P_COLLAR || part == P_TAG) return vec3(0.0, 1.0, 0.97) * reach;
  float face = dogFace(q, n);
  return vec3(dogMud(q, face), dogFilm(q, face, pos.w), dogLumps(q, face)) * reach;
}
`;
}

/**
 * The puppy's dirt colors (MeshDirtOptions.paint), linear: wet mud dark and glossy, the dried film a pale grey-tan
 * dust with the gold of the fur showing through where it's thin, the thick lumps a warm mid brown, lighter where they
 * bulge.
 */
export const DOG_PAINT = /* glsl */ `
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
