import { NOISE3_GLSL } from '../dirt/glsl3';

/**
 * How the pig is dirty, after the concept (media/007-wash-game/concepts/pig-A.png): lumps of thick wet mud over its
 * back that drip down its flanks, its hooves dipped in mud, splashes and round specks up its legs and belly, and a pale
 * dried film over the rest. Its face stays clean, so its eyes and its smile show. In the mask's three layers:
 * - R (mud: one pass): the wet mud of the hooves, splashes and specks;
 * - G (grime: one pass): the dried film;
 * - B (moss: two passes, and running water doesn't take it): the thick lumps.
 * Where the stream can barely reach (a pig's underside, seen from a turntable's camera), no dirt starts at all.
 */

/** The pig's parts in the order the HUD lists them: its face first, its tail last. */
export const PART_ORDER = ['snout', 'head', 'back', 'belly', 'front_legs', 'hind_legs', 'tail'];

/** Where the pig stands on the turntable: its origin (under the hooves) and its turn about the vertical, radians. */
export interface PigPlace {
  origin: readonly [number, number, number];
  turn: number;
}

type V3 = readonly [number, number, number];

/** A point of turntable space in the pig's own frame (x to its left, y up, z ahead). GLSL twin: pigLocal in pigStart. */
export function toPigLocal(p: V3, place: PigPlace): [number, number, number] {
  const c = Math.cos(place.turn);
  const s = Math.sin(place.turn);
  const d = [p[0] - place.origin[0], p[1] - place.origin[1], p[2] - place.origin[2]];
  return [c * d[0] - s * d[2], d[1], s * d[0] + c * d[2]];
}

/**
 * The pig's face, in its own frame: the middle of its snout (measured on the model's dirt blocks) and the way the face
 * looks (the model's head is turned about 35° to its left). Skin within `inner` of the snout is all face, and it fades
 * out by `outer`; heights count a little more, so the face reaches its eyes but not the top of its head.
 */
export const FACE = { snout: [0.25, 0.63, 0.49] as V3, turn: (35 * Math.PI) / 180, inner: 0.15, outer: 0.3 };

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * How much a point of the skin is face (0–1): near the snout and looking ahead. It reads where the point is, never
 * which part it is on, so the clean face fades out with no seam where the head meets the body. GLSL twin: pigFace.
 */
export function faceWeight(q: V3, n: V3): number {
  const d = Math.hypot(q[0] - FACE.snout[0], (q[1] - FACE.snout[1]) * 1.2, q[2] - FACE.snout[2]);
  const looks = n[0] * Math.sin(FACE.turn) + n[2] * Math.cos(FACE.turn);
  return (1 - smoothstep(FACE.inner, FACE.outer, d)) * smoothstep(-0.1, 0.35, looks);
}

const f = (x: number) => x.toFixed(6);

/**
 * The start-dirt GLSL for the pig's DirtMask (DirtMaskOptions.start), for its parts in `order` (atlas order) and where
 * it stands. Points come in turntable space; the rules read them in the pig's own frame, in meters above its hooves.
 */
export function pigStart(opts: PigPlace & { order: readonly string[] }): string {
  const part = (key: string) => {
    const i = opts.order.indexOf(key);
    return i < 0 ? -2 : i;
  };
  const [ox, oy, oz] = opts.origin;
  return /* glsl */ `
${NOISE3_GLSL}
const vec3 PIG_O = vec3(${f(ox)}, ${f(oy)}, ${f(oz)});
const vec2 PIG_CS = vec2(${f(Math.cos(opts.turn))}, ${f(Math.sin(opts.turn))});
const vec3 PIG_SNOUT = vec3(${FACE.snout.map(f).join(', ')});
const vec3 PIG_FACE = vec3(${f(Math.sin(FACE.turn))}, 0.0, ${f(Math.cos(FACE.turn))});
${PART_ORDER.map((k) => `const int P_${k.toUpperCase()} = ${part(k)};`).join('\n')}
vec3 pigLocal(vec3 d) {
  return vec3(PIG_CS.x * d.x - PIG_CS.y * d.z, d.y, PIG_CS.y * d.x + PIG_CS.x * d.z);
}
// How much a point is face: near the snout and looking ahead, whatever part it is on (twin of faceWeight in look.ts).
float pigFace(vec3 q, vec3 n) {
  float d = length((q - PIG_SNOUT) * vec3(1.0, 1.2, 1.0));
  return (1.0 - smoothstep(${f(FACE.inner)}, ${f(FACE.outer)}, d)) * smoothstep(-0.1, 0.35, dot(n, PIG_FACE));
}
// Round specks of thrown mud: a ball about a jittered point in some cells of a grid \`cell\` m wide, so each meets the
// skin as a round dot of up to about \`radius\`, never a square.
float pigSpeck(vec3 q, float cell, float share, float radius) {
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
vec3 startDirt(ivec2 t, vec4 pos, vec4 nrm) {
  vec3 q = pigLocal(pos.xyz - PIG_O);
  vec3 n = pigLocal(nrm.xyz);
  float ao = pos.w;
  int part = w_blockPatch(t);
  float h = q.y;
  // No dirt where the stream can barely reach: it could never come off.
  float reach = smoothstep(0.25, 0.5, texelFetch(uPattern, t, 0).a);
  float face = pigFace(q, n);

  // The thick mud: lumps over the back from behind the head to the rump. Its lower edge wanders, and drips hang from
  // it, long and short.
  float line = 0.5 + 0.07 * w_fbm3(q * 3.0 + 1.7);
  float drip = 0.3 * pow(w_noise3(vec3(q.x * 7.0, 0.5, q.z * 34.0)), 2.0);
  float saddle = smoothstep(line - drip - 0.025, line - drip + 0.015, h);
  saddle *= smoothstep(0.3, 0.12, q.z + 0.06 * w_noise3(q * 5.0)) * smoothstep(-0.62, -0.4, q.z);
  float lumps = smoothstep(0.3, 0.62, w_fbm3(q * 4.5 + 4.0));
  // The drips run thick all the way down, whatever lump they hang from.
  float dripping = saddle * smoothstep(line + 0.005, line - 0.03, h);
  float clumps = max(saddle * mix(0.42, 0.95, lumps), dripping * 0.9) * (1.0 - face);

  // Wet mud: the hooves dipped in it, splashes up the legs and the belly, round specks thrown up the flanks.
  float sock = 1.0 - smoothstep(0.07, 0.12 + 0.07 * w_noise3(q * 14.0), h);
  float splash = smoothstep(0.56, 0.7, w_fbm3(q * 14.0 + 3.1)) * (1.0 - smoothstep(0.25, 0.55, h));
  float low = 1.0 - smoothstep(0.2, 0.75, h);
  float speck = max(pigSpeck(q, 0.03, 0.35, 0.009) * low, pigSpeck(q + 1.3, 0.045, 0.2, 0.006)) * (1.0 - face);
  float mud = max(max(sock * 0.92, splash * 0.85), speck * 0.85);

  // The dried film: dust over the whole pig, heavier low down and in the folds, none on its face.
  float crust = 0.64 + 0.16 * w_fbm3(q * 6.0) + 0.1 * (1.0 - smoothstep(0.1, 0.45, h)) + 0.1 * (1.0 - ao);
  crust *= 1.0 - face;

  // A dab of mud on the snout, so the face has something to come off.
  if (part == P_SNOUT) mud = max(mud, 0.8 * smoothstep(0.42, 0.58, w_fbm3(q * 26.0)));
  return vec3(mud, clamp(crust, 0.0, 1.0), clumps) * reach;
}
`;
}

/**
 * The pig's dirt colors (MeshDirtOptions.paint), linear: wet mud dark and glossy, the dried film a pale tan dust with
 * the pink showing through where it's thin, the thick lumps a warm mid brown, lighter where they bulge.
 */
export const PIG_PAINT = /* glsl */ `
w_mud = vec3(0.105, 0.063, 0.036) * (0.8 + 0.4 * w_noise3(w_sp * 30.0)) * w_rim.r;
float pig_thin = smoothstep(0.35, 0.85, w_noise3(w_sp * 5.0 + 2.0));
vec3 pig_dust = vec3(0.36, 0.25, 0.16) * (0.86 + 0.28 * w_noise3(w_sp * 55.0));
w_grime = mix(pig_dust, w_clean, 0.1 + 0.3 * pig_thin) * w_rim.g;
// The lumps' own bumps, lit from above: lighter on their tops, darker underneath.
float pig_bump = w_fbm3(w_sp * 6.0);
float pig_lit = clamp(0.85 + 5.0 * (w_fbm3(w_sp * 6.0 + vec3(0.0, 0.15, 0.0)) - pig_bump), 0.55, 1.25);
w_moss = vec3(0.2, 0.105, 0.05) * (0.75 + 0.5 * pig_bump) * pig_lit * w_rim.b;
w_gloss = max(w_vis.r * 0.75, w_vis.b * 0.85);
`;
