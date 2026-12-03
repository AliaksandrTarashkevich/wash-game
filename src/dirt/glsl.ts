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

/**
 * How dirt breaks up. p is a point on the wall's front face in meters.
 * Every flake is a jittered-grid cell with its own threshold, so whole flakes pop off;
 * fbm roughens their edges. The mask pass that measures progress uses the same functions,
 * so "looks clean" and "counts as clean" agree.
 */
export const FLAKE_GLSL = /* glsl */ `
float flakeField(vec2 p) {
  vec2 q = p * 60.0;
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
  return clamp(mix(w_hash(bestId * 1.37 + 11.0), w_fbm(p * 90.0), 0.4), 0.0, 1.0);
}
// Above 0.5 the texel shows dirt.
float dirtLevel(float grime, vec2 p) {
  return grime + (flakeField(p) - 0.5) * 0.55;
}
// 0 = clean, 1 = dirty. aa is the half-width of the edge; aa <= 0 gives a hard step.
float dirtVisibility(float grime, vec2 p, float aa) {
  float t = dirtLevel(grime, p);
  if (aa <= 0.0) return step(0.5, t);
  return smoothstep(0.5 - aa, 0.5 + aa, t);
}
`;
