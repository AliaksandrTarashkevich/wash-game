import { NOISE3_GLSL } from '../dirt/glsl3';

/**
 * How the pig is dirty, after the concept (media/007-wash-game/concepts/pig-A.png): a thick saddle of wet mud over its
 * back that drips down its flanks, mud socks up its legs, splashes and specks up its belly and cheeks, and a dusty
 * crust over the rest. Its face stays mostly clean, so its smile shows. In the mask's three layers:
 * - R (mud: one pass): the wet mud of the socks, splashes and specks;
 * - G (grime: one pass): the dried crust;
 * - B (moss: two passes, and running water doesn't take it): the thick saddle.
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

const f = (x: number) => x.toFixed(6);

/** The way the pig's face looks, in its own frame: the model's head is turned about 35° to its left. */
const FACE_TURN = (35 * Math.PI) / 180;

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
const vec3 PIG_FACE = vec3(${f(Math.sin(FACE_TURN))}, 0.0, ${f(Math.cos(FACE_TURN))});
${PART_ORDER.map((k) => `const int P_${k.toUpperCase()} = ${part(k)};`).join('\n')}
vec3 pigLocal(vec3 d) {
  return vec3(PIG_CS.x * d.x - PIG_CS.y * d.z, d.y, PIG_CS.y * d.x + PIG_CS.x * d.z);
}
vec3 startDirt(ivec2 t, vec4 pos, vec4 nrm) {
  vec3 q = pigLocal(pos.xyz - PIG_O);
  vec3 n = pigLocal(nrm.xyz);
  float ao = pos.w;
  int part = w_blockPatch(t);
  float h = q.y;
  // No dirt where the stream can barely reach: it could never come off.
  float reach = smoothstep(0.25, 0.5, texelFetch(uPattern, t, 0).a);

  // The saddle: thick mud over the back and the top of the flanks, from behind the head to the rump. Its lower edge
  // wanders, and drips hang from it, long and short.
  float line = 0.5 + 0.07 * w_fbm3(q * 3.0 + 1.7);
  float drip = 0.26 * pow(w_noise3(vec3(q.x * 7.0, 0.5, q.z * 26.0)), 3.0);
  float saddle = smoothstep(line - drip - 0.025, line - drip + 0.015, h);
  saddle *= smoothstep(0.3, 0.12, q.z + 0.06 * w_noise3(q * 5.0)) * smoothstep(-0.62, -0.4, q.z);
  float clumps = saddle * (0.72 + 0.2 * w_fbm3(q * 9.0 + 4.0));

  // Wet mud: socks up the legs, splashes up the belly, specks thrown higher.
  float sock = 1.0 - smoothstep(0.13, 0.2 + 0.05 * w_noise3(q * 12.0), h);
  float splash = smoothstep(0.58, 0.72, w_fbm3(q * 16.0 + 3.1)) * (1.0 - smoothstep(0.3, 0.62, h));
  float speck = step(0.955, w_hash3(floor(q * 70.0))) * (1.0 - smoothstep(0.55, 0.85, h));
  float mud = max(max(sock * 0.9, splash * 0.85), speck * 0.8);

  // The crust: a dusty film everywhere, heavier low down and in the folds.
  float crust = 0.62 + 0.16 * w_fbm3(q * 6.0) + 0.12 * (1.0 - smoothstep(0.1, 0.45, h)) + 0.1 * (1.0 - ao);

  // The face keeps only a few specks, so the eyes and the smile show.
  float face = (part == P_HEAD || part == P_SNOUT) ? smoothstep(0.35, 0.75, dot(n, PIG_FACE)) : 0.0;
  crust *= 1.0 - 0.75 * face;
  clumps *= 1.0 - face;
  // A dab of mud on the snout, so it has something to come off.
  if (part == P_SNOUT) {
    mud = max(mud, 0.78 * smoothstep(0.45, 0.6, w_fbm3(q * 30.0)));
    crust = max(crust, 0.55);
  }
  return vec3(mud, clamp(crust, 0.0, 1.0), clumps) * reach;
}
`;
}

/**
 * The pig's dirt colors (MeshDirtOptions.paint): wet mud dark and glossy, the crust pale and dusty with the pink
 * showing through where it is thin, the saddle's clumps a deep brown, lighter where they bulge. Linear colors.
 */
export const PIG_PAINT = /* glsl */ `
w_mud = mix(w_mudTex, vec3(dot(w_mudTex, W_LUMA)), 0.4) * vec3(0.62, 0.42, 0.27) * w_rim.r;
float pig_thin = 0.22 + 0.3 * smoothstep(0.45, 0.85, w_noise3(w_sp * 4.0 + 2.0));
w_grime = mix(w_grimeTex * vec3(1.0, 0.9, 0.76) * 0.9, w_clean * 0.8, pig_thin) * w_rim.g;
w_moss = mix(vec3(0.13, 0.08, 0.045), w_mudTex * vec3(0.5, 0.36, 0.24), 0.45) * w_rim.b;
w_gloss = max(w_vis.r * 0.75, w_vis.b * 0.85);
`;
