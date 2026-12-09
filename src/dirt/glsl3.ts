/**
 * Noise in three dimensions, for dirt on real meshes. A mesh's unwrap cuts its surface into islands, so a pattern made
 * in UV space would jump at every seam; made from the point in space, it runs on across them. Positions are in meters.
 */
export const NOISE3_GLSL = /* glsl */ `
float w_hash3(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 w_hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float w_noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(w_hash3(i), w_hash3(i + vec3(1.0, 0.0, 0.0)), u.x), mix(w_hash3(i + vec3(0.0, 1.0, 0.0)), w_hash3(i + vec3(1.0, 1.0, 0.0)), u.x), u.y),
    mix(mix(w_hash3(i + vec3(0.0, 0.0, 1.0)), w_hash3(i + vec3(1.0, 0.0, 1.0)), u.x), mix(w_hash3(i + vec3(0.0, 1.0, 1.0)), w_hash3(i + vec3(1.0, 1.0, 1.0)), u.x), u.y),
    u.z);
}
float w_fbm3(vec3 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * w_noise3(p); p *= 2.03; a *= 0.5; }
  return s;
}
// The id of the jittered-grid cell nearest to q: flakes and clumps in space.
vec3 w_cell3(vec3 q) {
  vec3 i = floor(q);
  vec3 f = fract(q);
  float best = 8.0;
  vec3 bestId = i;
  for (int z = -1; z <= 1; z++) {
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec3 g = vec3(float(x), float(y), float(z));
        vec3 r = g + w_hash33(i + g) - f;
        float d = dot(r, r);
        if (d < best) { best = d; bestId = i + g; }
      }
    }
  }
  return bestId;
}
`;

/**
 * Level 1's three patterns (LAYER_GLSL in glsl.ts) made in space: mud in soft washes, grime in flakes along vertical
 * streaks, moss in torn clumps. Defines `vec3 layerPatterns3(vec3 p, vec3 n)`; a level can bring its own instead.
 * Needs NOISE3_GLSL.
 */
export const MESH_PATTERNS_GLSL = /* glsl */ `
vec3 layerPatterns3(vec3 p, vec3 n) {
  float mud = clamp((w_fbm3(p * 7.0) - 0.25) * 2.0, 0.0, 1.0);
  float flakes = clamp(mix(w_hash3(w_cell3(p * 60.0) * 1.37 + 11.0), w_fbm3(p * 90.0), 0.4), 0.0, 1.0);
  float grime = mix(flakes, w_noise3(vec3(p.x * 110.0, p.y * 6.0, p.z * 110.0)), 0.35);
  float moss = clamp(mix(w_hash3(w_cell3(p * 28.0) * 2.31 + 5.0), w_fbm3(p * 120.0), 0.5), 0.0, 1.0);
  return vec3(mud, grime, moss);
}
`;
