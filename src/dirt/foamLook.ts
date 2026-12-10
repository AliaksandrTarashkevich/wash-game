// The foam on the washable surfaces: what the dirt materials add to draw it (material.ts, meshMaterial.ts).
import type * as THREE from 'three';
import { FOAM } from './foamRules';

const f = (x: number) => x.toFixed(6);

/** What a washable material needs to draw the foam (DirtLook.foam): set on every look of a level with soap. */
export interface FoamLook {
  /** The live foam (FoamMask.uniform); its value swaps every frame. */
  map: { value: THREE.Texture | null };
  /** The atlas's normals (w: whether a texel counts): soaping, only bare texels that count glow. */
  counts: { value: THREE.Texture | null };
  /** The bubbles' size against the wall's: smaller on a level walked as the tiny cleaner (Walk.splash). */
  scale: { value: number };
}

/** A fresh foam look, all off until the foam mask and the atlas exist. */
export function foamLook(): FoamLook {
  return { map: { value: null }, counts: { value: null }, scale: { value: 1 } };
}

/**
 * How the foam looks: soft white with a cool tint, heaped in soft puffs a few bubbles across, packed bubbles in space
 * (cells `bubble` meters apart) that each catch the light, a touch of film's rainbow where they shine. Sizes are at the
 * wall's scale (FoamLook.scale shrinks them).
 * - shade: the cool color down between the puffs; puff: a puff's size, in bubbles.
 * - see: how much dirt shows through foam that has only just begun to show; thin: how much more shows down between
 *   the puffs and along the runs, where a fresh layer is thinner (heaped-up foam covers evenly).
 * - run: the runs' width in bubbles; they slide down the surface, `stretch` times longer than wide.
 * - rough: the bubbles' roughness; height, puffHeight: how far a bubble and a puff stand out, in meters.
 * - glow: the light foam scatters inside itself; it lifts the shade under the bubbles, so foam reads bright and soft
 *   rather than as paint over the bricks.
 */
export const FOAM_LOOK = {
  color: [0.94, 0.955, 1.0] as const,
  film: [0.74, 0.79, 0.86] as const,
  shade: [0.76, 0.8, 0.88] as const,
  bubble: 0.0065,
  puff: 12,
  see: 0.3,
  thin: 0.4,
  run: 2.2,
  stretch: 9,
  rough: 0.32,
  height: 0.0018,
  puffHeight: 0.012,
  glow: 0.14,
};

// Uniforms and helpers of the foam on a surface. Names start f_ / uFoam, clear of the materials' own.
const FOAM_PARS = /* glsl */ `
uniform sampler2D uFoam;
uniform sampler2D uFoamCounts;
uniform float uFoamTime;
uniform float uFoamScale;
float f_hash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
// Smooth value noise, 0–1: the foam's soft puffs.
float f_noise(vec3 p) {
  vec3 i = floor(p);
  vec3 u = fract(p);
  u = u * u * (3.0 - 2.0 * u);
  return mix(
    mix(mix(f_hash(i), f_hash(i + vec3(1.0, 0.0, 0.0)), u.x), mix(f_hash(i + vec3(0.0, 1.0, 0.0)), f_hash(i + vec3(1.0, 1.0, 0.0)), u.x), u.y),
    mix(mix(f_hash(i + vec3(0.0, 0.0, 1.0)), f_hash(i + vec3(1.0, 0.0, 1.0)), u.x), mix(f_hash(i + vec3(0.0, 1.0, 1.0)), f_hash(i + 1.0), u.x), u.y),
    u.z);
}
vec3 f_hash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
// Packed bubbles: cells of a jittered grid in space, cut by the surface into rounds of many sizes. x: how far into its
// bubble the point is (0 on the film between two, about 0.5 in the middle of a big one); y: the bubble's own number.
vec2 f_bubbles(vec3 p) {
  vec3 i = floor(p);
  vec3 fr = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  vec3 id = i;
  for (int z = -1; z <= 1; z++) {
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec3 g = vec3(float(x), float(y), float(z));
        vec3 r = g + f_hash3(i + g) - fr;
        float d = dot(r, r);
        if (d < d1) { d2 = d1; d1 = d; id = i + g; }
        else if (d < d2) { d2 = d; }
      }
    }
  }
  return vec2(sqrt(d2) - sqrt(d1), f_hash(id + 3.7));
}
`;

/**
 * The foam over a surface's color, in color_fragment after the dirt (needs w_auv, w_col, w_left, w_glowAt, wWet, w_aa
 * and uPattern of the dirt materials, and `vec3 w_foamP`, the point in meters the bubbles are laid in). It sets wFoam
 * (how much foam shows), wFoamH (how far it stands out here, in meters, for the light) and w_fcol (its color). What
 * glows near the end (w_glowAt): soaping, the bare spots; rinsing, whatever is left, foam or dirt. Foam covers the
 * surface as dirt does (w_left), so a lit window's light doesn't show through it.
 */
export const FOAM_COLOR = /* glsl */ `
float w_foam = texture2D(uFoam, w_auv).r;
float w_flv = w_foam + (texture2D(uPattern, w_auv).b - 0.5) * ${f(FOAM.spread)};
float w_fcounts = step(0.75, texture2D(uFoamCounts, w_auv).a);
float w_fsize = ${f(FOAM_LOOK.bubble)} * uFoamScale;
// The pixel's footprint in meters: bubbles smaller than a pixel melt into a soft white, and so do puffs, further off.
float w_fpx = length(dFdx(w_foamP)) + length(dFdy(w_foamP));
float w_fdetail = 1.0 - smoothstep(0.25, 0.9, w_fpx / w_fsize);
float w_fpdetail = 1.0 - smoothstep(0.3, 1.2, w_fpx / (w_fsize * ${f(FOAM_LOOK.puff)}));
vec2 w_bub = vec2(0.25, 0.5);
float w_puff = 0.5;
float w_frun = 0.0;
// The bubbles, puffs and runs only where foam may show: bare surfaces skip them.
if (w_flv > 0.3) {
  w_bub = f_bubbles(w_foamP / w_fsize);
  vec3 w_fq = w_foamP / (w_fsize * ${f(FOAM_LOOK.puff)});
  w_puff = 0.6 * f_noise(w_fq) + 0.4 * f_noise(w_fq * 3.1 + 5.1);
  vec3 w_frq = w_foamP / (w_fsize * ${f(FOAM_LOOK.run)}) * vec3(1.0, ${f(1 / FOAM_LOOK.stretch)}, 1.0);
  w_frun = smoothstep(0.58, 0.82, f_noise(w_frq + 11.7)) * w_fpdetail;
}
// A bubble at the edge of the foam stays or goes whole: the edge is made of bubbles. The edge is where the dirt's
// measurement puts it (foamShows), give or take a bubble, so what looks soaped counts as soaped.
float w_fedge = w_flv + (w_bub.y - 0.5) * 0.12 * w_fdetail;
float wFoam = smoothstep(0.5 - w_aa, 0.5 + w_aa, w_fedge);
// Thin foam, just begun, lets a little of what is under it show; piled up it is thick and white.
float w_fthick = smoothstep(0.5, 1.3, w_flv);
float w_dome = smoothstep(0.0, 0.32, w_bub.x);
vec3 w_fcol = mix(vec3(${FOAM_LOOK.film.join(', ')}), vec3(${FOAM_LOOK.color.join(', ')}), mix(0.75, w_dome, w_fdetail));
w_fcol *= 0.94 + 0.1 * w_bub.y * w_fdetail;
// Down between the puffs the foam is in its own shade, cool and soft; deeper where it is heaped up.
float w_fvalley = (1.0 - smoothstep(0.22, 0.68, w_puff)) * w_fpdetail;
w_fcol *= mix(vec3(1.0), vec3(${FOAM_LOOK.shade.join(', ')}), w_fvalley * (0.45 + 0.55 * w_fthick));
// A fresh layer is thinner between the puffs and along the runs, and lets what is under it show a little.
float w_fthin = max(w_fvalley, w_frun) * ${f(FOAM_LOOK.thin)} * (1.0 - 0.7 * w_fthick);
w_col = mix(w_col, w_fcol, wFoam * mix(1.0 - ${f(FOAM_LOOK.see)}, 1.0, w_fthick) * (1.0 - w_fthin));
// Each texel's stage (STAGE_ID) rides in the foam's G, unfiltered: a level that soaps each part in turn has parts at
// different stages at once, and each glows for what its own stage still needs.
ivec2 w_fsz = textureSize(uFoam, 0);
float w_fstage = texelFetch(uFoam, clamp(ivec2(w_auv * vec2(w_fsz)), ivec2(0), w_fsz - 1), 0).g;
w_glowAt = w_fstage < 0.5 ? w_glowAt : w_fstage < 1.5 ? w_fcounts * (1.0 - wFoam) : max(w_left, wFoam);
w_left = max(w_left, wFoam);
// Foam isn't a wet sheen: each bubble shines on its own (FOAM_NORMAL, FOAM_GLINTS).
wWet *= 1.0 - wFoam;
float wFoamH = wFoam * (0.55 + 0.45 * w_fthick) * uFoamScale
  * (${f(FOAM_LOOK.puffHeight)} * (w_puff - 0.4 * w_frun) * w_fpdetail + ${f(FOAM_LOOK.height)} * w_fdetail * (0.35 + 0.65 * w_dome));
`;

// Each puff a soft heap and each bubble a little dome: the sun lights their tops and their feet sit in shade (bump from
// wFoamH, in meters, as three's perturbNormalArb with unnormalized derivatives, so the slope is true at any distance).
const FOAM_NORMAL = /* glsl */ `
{
  vec3 f_sx = dFdx(-vViewPosition);
  vec3 f_sy = dFdy(-vViewPosition);
  float f_h = wFoamH;
  vec2 f_dh = vec2(dFdx(f_h), dFdy(f_h));
  vec3 f_r1 = cross(f_sy, normal);
  vec3 f_r2 = cross(normal, f_sx);
  float f_det = dot(f_sx, f_r1);
  vec3 f_grad = sign(f_det) * (f_dh.x * f_r1 + f_dh.y * f_r2);
  vec3 f_n = normalize(abs(f_det) * normal - f_grad);
  normal = normalize(mix(normal, f_n, step(1e-14, abs(f_det)) * step(1e-6, wFoam)));
}
`;

// The light foam scatters inside itself, and a few bubbles twinkle, slowly, each at its own pace, with a touch of
// film's rainbow. After the surface's own emissive light, which foam covers (a lit window under it stays dark).
const FOAM_GLINTS = /* glsl */ `
{
  totalEmissiveRadiance += w_fcol * (wFoam * (0.5 + 0.5 * w_fthick) * ${f(FOAM_LOOK.glow)});
  float f_tw = pow(0.5 + 0.5 * sin(uFoamTime * (1.3 + 2.4 * fract(w_bub.y * 17.3)) + w_bub.y * 50.0), 10.0);
  float f_on = step(0.86, fract(w_bub.y * 7.31)) * smoothstep(0.16, 0.3, w_bub.x);
  vec3 f_iri = 0.75 + 0.25 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + w_bub.y * 3.0 + uFoamTime * 0.05));
  totalEmissiveRadiance += f_iri * (wFoam * f_on * f_tw * w_fdetail * 0.45);
}
`;

/**
 * Adds the foam to a dirt material's shader in onBeforeCompile: its uniforms, the bubbles' light and their glints, and
 * glossy bubbles. The color chunk (FOAM_COLOR) the material puts in its own color_fragment, under W_SOAP.
 */
export function patchFoamShader(shader: THREE.WebGLProgramParametersWithUniforms, foam: FoamLook, time: { value: number }): void {
  shader.uniforms.uFoam = foam.map;
  shader.uniforms.uFoamCounts = foam.counts;
  shader.uniforms.uFoamTime = time;
  shader.uniforms.uFoamScale = foam.scale;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\n' + FOAM_PARS)
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FOAM_NORMAL)
    .replace('#include <lights_physical_fragment>', FOAM_GLINTS + '\n#include <lights_physical_fragment>')
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, ${f(FOAM_LOOK.rough)}, wFoam);`);
}
