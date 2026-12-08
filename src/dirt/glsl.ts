// GLSL shared by the wall shader and the dirt-mask passes. Any color written here is linear.

/** Hashes, value noise and fbm. Positions are in meters of diorama space. */
export const NOISE_GLSL = /* glsl */ `
float w_hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 w_hash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float w_noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(w_hash(i), w_hash(i + vec2(1.0, 0.0)), u.x),
             mix(w_hash(i + vec2(0.0, 1.0)), w_hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float w_fbm(vec2 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * w_noise(p); p *= 2.03; a *= 0.5; }
  return s;
}
`;

/** How far each layer's pattern spreads its threshold: mud, grime, moss. Above 0.5 a layer shows. */
export const SPREAD = { mud: 0.6, grime: 0.55, moss: 0.6 };

export const SPREAD_GLSL = /* glsl */ `
const vec3 W_SPREAD = vec3(${SPREAD.mud}, ${SPREAD.grime}, ${SPREAD.moss});
// Above 0.5 a layer shows.
vec3 layerLevels(vec3 amounts, vec3 patterns) {
  return amounts + (patterns - 0.5) * W_SPREAD;
}
`;

/**
 * How each kind of dirt breaks up, from a point in patch meters: mud in soft washes, grime in flakes that pop off
 * whole along vertical streaks, moss in torn clumps. Every flake or clump is a jittered-grid cell with its own
 * threshold; fbm roughens their edges. The surface atlas stores these per texel for the measurement, and the
 * surface shader computes them per pixel, so "looks clean" and "counts as clean" agree.
 * Needs NOISE_GLSL. The CPU twin in cpuMask.ts mirrors it.
 */
export const LAYER_GLSL = /* glsl */ `
${SPREAD_GLSL}
// The id of the jittered-grid cell nearest to q.
vec2 w_cell(vec2 q) {
  vec2 i = floor(q);
  vec2 f = fract(q);
  float best = 8.0;
  vec2 bestId = i;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 r = g + w_hash2(i + g) - f;
      float d = dot(r, r);
      if (d < best) { best = d; bestId = i + g; }
    }
  }
  return bestId;
}
float flakeField(vec2 p) {
  return clamp(mix(w_hash(w_cell(p * 60.0) * 1.37 + 11.0), w_fbm(p * 90.0), 0.4), 0.0, 1.0);
}
float mudPattern(vec2 p) {
  return clamp((w_fbm(p * 7.0) - 0.25) * 2.0, 0.0, 1.0);
}
float grimePattern(vec2 p) {
  return mix(flakeField(p), w_noise(vec2(p.x * 110.0, p.y * 6.0)), 0.35);
}
float mossPattern(vec2 p) {
  return clamp(mix(w_hash(w_cell(p * 28.0) * 2.31 + 5.0), w_fbm(p * 120.0), 0.5), 0.0, 1.0);
}
vec3 layerPatterns(vec2 p) {
  return vec3(mudPattern(p), grimePattern(p), mossPattern(p));
}
`;

/**
 * Where the dirt starts, per surface point. Mud splashed up from the table: a band along the foot of everything
 * standing on it, its top wandering 15–20 cm up, and splashes up to 45 cm; none on surfaces that face up. Grime
 * everywhere, heavier along the foot and in rain streaks running down from the top. Moss, by the frame's growth
 * weights (top, droop, foot, corners): on what faces up, drooping 5–10 cm past a ledge over the top edge of the sides,
 * in clumps along the foot, and in the corners at both ends of a side.
 * h: height above the table; up: the normal's y (for moss: 0 on side patches, so brick bevels don't grow it); below:
 * distance under the frame's top on a side face (1 elsewhere); corner: distance to the nearer end of the face.
 * Needs NOISE_GLSL. The CPU twin in cpuMask.ts mirrors it.
 */
export const START_GLSL = /* glsl */ `
float startMud(float h, float up, vec2 p) {
  float line = 0.15 + 0.05 * w_noise(vec2(p.x * 6.0, 1.7));
  float band = (1.0 - smoothstep(line - 0.06, line, h)) * (0.85 + 0.15 * w_fbm(p * 5.0));
  float splash = smoothstep(0.58, 0.72, w_fbm(p * 26.0 + 3.1)) * (1.0 - smoothstep(0.12, 0.45, h));
  return max(band, splash) * (1.0 - smoothstep(0.3, 0.7, up));
}
float startGrime(float h, float below, vec2 p) {
  float g = 0.86 + 0.08 * w_fbm(p * 9.0);
  g += 0.06 * (1.0 - smoothstep(0.04, 0.12, h));
  g += 0.06 * smoothstep(0.55, 0.8, w_noise(vec2(p.x * 70.0, p.y * 2.0))) * (1.0 - smoothstep(0.05, 0.35, below));
  return clamp(g, 0.82, 1.0);
}
float startMoss(float h, float up, float below, float corner, vec2 p, vec4 grow) {
  float m = grow.x * smoothstep(0.5, 0.9, up) * (0.55 + 0.45 * w_fbm(p * 6.0));
  float strand = 0.105 + 0.07 * w_noise(vec2(p.x * 30.0, 0.3));
  m = max(m, grow.y * 0.95 * (1.0 - smoothstep(0.055, strand, below)));
  float foot = 1.0 - smoothstep(0.02, 0.06 + 0.06 * w_noise(vec2(p.x * 12.0, 4.2)), h);
  m = max(m, grow.z * foot * smoothstep(0.35, 0.6, w_fbm(p * 8.0 + 9.3)));
  // Corners: ragged clumps, thicker near the foot and the top.
  float nook = 1.0 - smoothstep(0.02, 0.05 + 0.05 * w_noise(vec2(p.y * 14.0, 2.6)), corner);
  float ends = max(1.0 - smoothstep(0.1, 0.35, h), 1.0 - smoothstep(0.1, 0.35, below));
  m = max(m, grow.w * nook * (0.35 + 0.65 * ends) * smoothstep(0.42, 0.68, w_fbm(p * 5.0 + 1.9)));
  return m;
}
`;
