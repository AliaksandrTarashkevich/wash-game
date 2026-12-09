// The foam on the washable surfaces: what the dirt materials add to draw it (material.ts, meshMaterial.ts).
import type * as THREE from 'three';
import { FOAM, STAGE_ID } from './foamRules';

const f = (x: number) => x.toFixed(6);

/** What a washable material needs to draw the foam (DirtLook.foam): set on every look of a level with soap. */
export interface FoamLook {
  /** The live foam (FoamMask.uniform); its value swaps every frame. */
  map: { value: THREE.Texture | null };
  /** STAGE_ID: what glows near the end of each stage. */
  stage: { value: number };
  /** The atlas's normals (w: whether a texel counts): soaping, only bare texels that count glow. */
  counts: { value: THREE.Texture | null };
}

/** A fresh foam look, all off until the foam mask and the atlas exist. */
export function foamLook(): FoamLook {
  return { map: { value: null }, stage: { value: STAGE_ID.soap }, counts: { value: null } };
}

/**
 * How the foam looks: soft white with a cool tint, packed bubbles in space (cells `bubble` meters apart) that each
 * catch the light, a touch of film's rainbow where they shine. `see`: how much dirt shows through foam that has only
 * just begun to show; `rough`: the bubbles' roughness; `height`: how far a bubble stands out, in meters.
 */
export const FOAM_LOOK = {
  color: [0.94, 0.955, 1.0] as const,
  film: [0.74, 0.79, 0.86] as const,
  bubble: 0.0065,
  see: 0.3,
  rough: 0.32,
  height: 0.0018,
};

// Uniforms and helpers of the foam on a surface. Names start f_ / uFoam, clear of the materials' own.
const FOAM_PARS = /* glsl */ `
uniform sampler2D uFoam;
uniform sampler2D uFoamCounts;
uniform float uFoamStage;
uniform float uFoamTime;
float f_hash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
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
 * (how much foam shows) and wFoamH (the bubbles' height, for the light). What glows near the end (w_glowAt): soaping,
 * the bare spots; rinsing, whatever is left, foam or dirt. Foam covers the surface as dirt does (w_left), so a lit
 * window's light doesn't show through it.
 */
export const FOAM_COLOR = /* glsl */ `
float w_foam = texture2D(uFoam, w_auv).r;
float w_flv = w_foam + (texture2D(uPattern, w_auv).b - 0.5) * ${f(FOAM.spread)};
float w_fcounts = step(0.75, texture2D(uFoamCounts, w_auv).a);
// The pixel's footprint in meters: bubbles smaller than a pixel melt into a soft white.
float w_fpx = length(dFdx(w_foamP)) + length(dFdy(w_foamP));
vec2 w_bub = f_bubbles(w_foamP / ${f(FOAM_LOOK.bubble)});
float w_fdetail = 1.0 - smoothstep(0.25, 0.9, w_fpx / ${f(FOAM_LOOK.bubble)});
// A bubble at the edge of the foam stays or goes whole: the edge is made of bubbles.
float w_fedge = w_flv + (w_bub.y - 0.5) * 0.12 * w_fdetail;
float wFoam = smoothstep(0.5 - w_aa, 0.5 + w_aa, w_fedge);
// Thin foam, just begun, lets a little of what is under it show; piled up it is thick and white.
float w_fthick = smoothstep(0.5, 1.3, w_flv);
float w_dome = smoothstep(0.0, 0.32, w_bub.x);
vec3 w_fcol = mix(vec3(${FOAM_LOOK.film.join(', ')}), vec3(${FOAM_LOOK.color.join(', ')}), mix(0.75, w_dome, w_fdetail));
w_fcol *= 0.94 + 0.1 * w_bub.y * w_fdetail;
w_col = mix(w_col, w_fcol, wFoam * mix(1.0 - ${f(FOAM_LOOK.see)}, 1.0, w_fthick));
w_glowAt = uFoamStage < 0.5 ? w_glowAt : uFoamStage < 1.5 ? w_fcounts * (1.0 - wFoam) : max(w_left, wFoam);
w_left = max(w_left, wFoam);
// Foam isn't a wet sheen: each bubble shines on its own (FOAM_NORMAL, FOAM_GLINTS).
wWet *= 1.0 - wFoam;
float wFoamH = wFoam * w_fdetail * (0.55 + 0.45 * w_fthick) * (0.35 + 0.65 * w_dome);
`;

// Each bubble a little dome: the sun lights its top and its foot sits in the film's shade (bump from wFoamH, in
// meters, as three's perturbNormalArb with unnormalized derivatives, so the slope is true at any distance).
const FOAM_NORMAL = /* glsl */ `
{
  vec3 f_sx = dFdx(-vViewPosition);
  vec3 f_sy = dFdy(-vViewPosition);
  float f_h = wFoamH * ${f(FOAM_LOOK.height)};
  vec2 f_dh = vec2(dFdx(f_h), dFdy(f_h));
  vec3 f_r1 = cross(f_sy, normal);
  vec3 f_r2 = cross(normal, f_sx);
  float f_det = dot(f_sx, f_r1);
  vec3 f_grad = sign(f_det) * (f_dh.x * f_r1 + f_dh.y * f_r2);
  vec3 f_n = normalize(abs(f_det) * normal - f_grad);
  normal = normalize(mix(normal, f_n, step(1e-14, abs(f_det)) * step(1e-6, wFoam)));
}
`;

// A few bubbles twinkle, slowly, each at its own pace, with a touch of film's rainbow.
const FOAM_GLINTS = /* glsl */ `
{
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
  shader.uniforms.uFoamStage = foam.stage;
  shader.uniforms.uFoamTime = time;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\n' + FOAM_PARS)
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FOAM_NORMAL)
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + FOAM_GLINTS)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, ${f(FOAM_LOOK.rough)}, wFoam);`);
}
