// GLSL for the base and the backdrop. Positions are in meters of object space; colors are linear.

/** Hashes, 3D gradient noise and fbm. */
export const LOOK_NOISE = /* glsl */ `
vec3 l_hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx) * 2.0 - 1.0;
}
float l_hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
// Gradient noise, about -0.75..0.75, smooth.
float l_noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(l_hash33(i), f);
  float b = dot(l_hash33(i + vec3(1.0, 0.0, 0.0)), f - vec3(1.0, 0.0, 0.0));
  float c = dot(l_hash33(i + vec3(0.0, 1.0, 0.0)), f - vec3(0.0, 1.0, 0.0));
  float d = dot(l_hash33(i + vec3(1.0, 1.0, 0.0)), f - vec3(1.0, 1.0, 0.0));
  float e = dot(l_hash33(i + vec3(0.0, 0.0, 1.0)), f - vec3(0.0, 0.0, 1.0));
  float g = dot(l_hash33(i + vec3(1.0, 0.0, 1.0)), f - vec3(1.0, 0.0, 1.0));
  float h = dot(l_hash33(i + vec3(0.0, 1.0, 1.0)), f - vec3(0.0, 1.0, 1.0));
  float k = dot(l_hash33(i + vec3(1.0, 1.0, 1.0)), f - vec3(1.0, 1.0, 1.0));
  return mix(mix(mix(a, b, u.x), mix(c, d, u.x), u.y), mix(mix(e, g, u.x), mix(h, k, u.x), u.y), u.z);
}
float l_fbm3(vec3 p) {
  return l_noise(p) + 0.5 * l_noise(p * 2.03 + 17.1) + 0.25 * l_noise(p * 4.11 + 31.7);
}
float l_fbm5(vec3 p) {
  float s = 0.0;
  float a = 1.0;
  for (int i = 0; i < 5; i++) { s += a * l_noise(p); p = p * 2.02 + 11.3; a *= 0.5; }
  return s;
}
// Worley distance to the nearest jittered cell point (F1), and the cell's random id.
vec2 l_cells(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float best = 8.0;
  float id = 0.0;
  for (int z = -1; z <= 1; z++)
  for (int y = -1; y <= 1; y++)
  for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 o = 0.5 + 0.5 * l_hash33(i + g);
    vec3 r = g + o - f;
    float d = dot(r, r);
    if (d < best) { best = d; id = l_hash31(i + g + 7.7); }
  }
  return vec2(sqrt(best), id);
}
// 1 where a detail of the given frequency (cycles per meter) is resolvable at this pixel, fading to 0 past Nyquist.
float l_aa(float freq, float px) {
  return 1.0 - smoothstep(0.25, 0.6, freq * px);
}
// Tilts a normal by the screen-space slope of a height field (meters), as in bump mapping without UVs.
vec3 l_bump(vec3 surfPos, vec3 surfNorm, float h, float faceDir) {
  vec3 sx = dFdx(surfPos);
  vec3 sy = dFdy(surfPos);
  vec3 r1 = cross(sy, surfNorm);
  vec3 r2 = cross(surfNorm, sx);
  float det = dot(sx, r1) * faceDir;
  vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * surfNorm - grad);
}
vec3 l_srgb(vec3 c) { return pow(c, vec3(2.2)); }
`;
