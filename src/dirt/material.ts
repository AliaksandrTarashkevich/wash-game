import * as THREE from 'three';
import { FLAKE_GLSL, NOISE_GLSL } from './glsl';
import type { SurfaceAtlas } from './surfaces';

/** What every washable material shares: the live dirt mask, the atlas it lives in, and the clock. */
export interface DirtLook {
  /** The live mask; its value swaps every frame. */
  mask: { value: THREE.Texture | null };
  atlas: SurfaceAtlas;
  /** Seconds, for anything that moves on a surface. */
  time: { value: number };
}

export interface DirtOptions {
  /**
   * The frame this material's meshes belong to; or, for the wall group, three frames split by position: the wall
   * where |x| ≤ split.x and y < split.y, otherwise the pillar on that side.
   */
  frame: number | { split: THREE.Vector2; wall: number; left: number; right: number };
  /** The wall's front: the mural under the dirt, moss growing on the face. */
  mural?: { map: THREE.Texture; moss: THREE.Texture; frame: number; frontRect: THREE.Vector4; muralMap: THREE.Vector4 };
  /** Mortar: the mural shows a touch darker in the joints. */
  mortar?: boolean;
  /** Up-facing surfaces grow moss. */
  moss?: boolean;
}

const VERT_PARS = /* glsl */ `
varying vec3 vLocalPos;
varying vec3 vLocalNormal;
`;

const FRAG_PARS = (atlasGlsl: string) => /* glsl */ `
uniform sampler2D uMask;
uniform float uTime;
uniform int uFrame;
uniform vec2 uSplit;
uniform vec3 uSplitFrames;
#ifdef W_MURAL
uniform sampler2D uMural;
uniform sampler2D uMoss;
uniform vec4 uFrontRect;
uniform vec4 uMuralMap;
uniform int uFrontPatch;
#endif
varying vec3 vLocalPos;
varying vec3 vLocalNormal;
${atlasGlsl}
${NOISE_GLSL}
${FLAKE_GLSL}
`;

// Fresh-washed surfaces glisten: thin streaks of water slide down and a few beads twinkle in the low sun.
// Both fade as the surface dries. Stylized on purpose: a real wet wall seen head-on reflects only ~4%.
const FRAG_GLINTS = /* glsl */ `
{
  // A soft highlight from a light behind the camera; each brick's slight tilt catches it differently.
  vec3 w_V = normalize(vViewPosition);
  vec3 w_H = normalize(normalize(vec3(0.35, 0.55, 1.0)) + w_V);
  float w_spec = pow(max(dot(normal, w_H), 0.0), 120.0);
  totalEmissiveRadiance += vec3(1.0, 0.93, 0.85) * w_spec * wWet * 1.2;
  float s_n = w_noise(vec2(w_fp.x * 260.0, w_fp.y * 14.0 + uTime * 3.0));
  totalEmissiveRadiance += vec3(0.95, 0.97, 1.0) * smoothstep(0.8, 0.95, s_n) * wWet * wWet * 0.22;
  vec2 g_c = w_fp * 160.0;
  vec2 g_id = floor(g_c);
  vec2 g_f = fract(g_c) - 0.5;
  float g_h = w_hash(g_id + 7.13);
  float g_on = step(0.965, g_h);
  float g_tw = pow(0.5 + 0.5 * sin(uTime * (2.0 + 4.0 * fract(g_h * 31.7)) + g_h * 60.0), 6.0);
  float g_dot = smoothstep(0.4, 0.0, length(g_f));
  totalEmissiveRadiance += vec3(1.0, 0.92, 0.78) * (g_on * g_tw * g_dot * wWet * 6.0);
}
`;

// Every washable surface finds its texel of the dirt atlas: its frame, then the patch its normal points to, then
// its place on that patch. Textures and derivatives are taken outside any branch: they are undefined in
// non-uniform control flow.
const FRAG_COLOR = /* glsl */ `
vec3 w_lp = vLocalPos;
vec3 w_ln = normalize(vLocalNormal);
#ifdef W_SPLIT
int w_f = int((abs(w_lp.x) <= uSplit.x && w_lp.y < uSplit.y) ? uSplitFrames.x : (w_lp.x < 0.0 ? uSplitFrames.y : uSplitFrames.z));
#else
int w_f = uFrame;
#endif
int w_pi = w_patchFor(w_f, w_lp, w_ln);
vec2 w_c = w_patchCoords(w_f, w_pi, w_lp);
// Meters on the patch: the flake field and the streaks live here, as they do in the mask passes.
vec2 w_fp = w_c * uPS[w_pi].xy + w_seed(w_pi);
vec4 w_mask = texture2D(uMask, w_patchUv(w_pi, w_c));
float w_t = dirtLevel(w_mask.g, w_fp);
// Edge width from the pixel's footprint, not fwidth(w_t): the flake field jumps at cell borders,
// and a derivative of a jump would soften every border into a faint line across solid dirt.
float w_aa = clamp(length(fwidth(w_fp)) * 40.0, 0.004, 0.08);
float w_d = smoothstep(0.5 - w_aa, 0.5 + w_aa, w_t);
float w_wet = min(w_mask.a, 1.0); // above 1 is runoff (mask.ts): nothing looks wetter than soaked
vec3 w_brick = diffuseColor.rgb;
vec3 w_clean = diffuseColor.rgb;
float w_moss = 0.0;
#ifdef W_MURAL
vec2 w_fuv = (w_lp.xy - uFrontRect.xy) / (uFrontRect.zw - uFrontRect.xy);
float w_frontMoss = texture2D(uMoss, clamp(w_fuv, 0.0, 1.0)).r;
// The mural is painted over the whole face below the header row: face meters to mural uv (uMuralMap: x scale, y scale, y offset, face top).
vec2 w_muv = vec2((w_lp.x - uFrontRect.x) * uMuralMap.x, w_lp.y * uMuralMap.y + uMuralMap.z);
vec4 w_m = texture2D(uMural, clamp(w_muv, 0.0, 1.0));
if (w_pi == uFrontPatch) {
  w_moss = w_frontMoss;
  if (w_lp.y <= uMuralMap.w) {
    // Paint over brick: each brick keeps a little of its own brightness, the recessed mortar is a touch darker.
#ifdef W_MORTAR
    float w_shade = 0.8;
#else
    float w_shade = clamp(dot(w_brick, vec3(0.2126, 0.7152, 0.0722)) / 0.16, 0.82, 1.12);
#endif
    w_clean = w_m.rgb * w_shade * (0.96 + 0.08 * w_noise(w_lp.xy * 260.0));
  }
}
#endif
#ifdef W_MOSS
// Tops of bricks and caps grow moss.
w_moss = max(w_moss, smoothstep(0.6, 0.95, w_ln.y) * smoothstep(0.4, 0.75, w_fbm(w_lp.xz * 16.0)) * 0.7);
#endif
vec3 w_grime = mix(vec3(0.018, 0.012, 0.007), vec3(0.06, 0.042, 0.022), w_fbm(w_fp * 7.0));
// Only the surface's own color shows faintly through the grime, never the mural: the sun stays a surprise.
vec3 w_dirty = mix(w_grime, w_brick * 0.35, 0.3);
w_dirty *= 0.82 + 0.34 * w_noise(vec2(w_fp.x * 120.0, w_fp.y * 3.0));
// Flake edges: the dirt is a little darker right at its border, so chips read crisply.
w_dirty *= 1.0 - 0.35 * (1.0 - smoothstep(0.5, 0.58, w_t));
vec3 w_col = mix(w_clean, w_dirty, w_d);
float w_mm = smoothstep(0.5, 0.8, w_moss + (w_fbm(w_fp * 55.0 + 3.1) - 0.5) * 0.55) * w_d;
vec3 w_mossCol = mix(vec3(0.022, 0.034, 0.005), vec3(0.075, 0.095, 0.016), w_fbm(w_fp * 70.0 + w_lp.z * 30.0));
w_col = mix(w_col, w_mossCol, w_mm);
float wWet = w_wet;
// Wet paint, brick and wood look deeper and richer, then lighten again as they dry.
w_col = mix(w_col, pow(max(w_col, 0.0), vec3(1.1)) * 0.95, wWet);
diffuseColor.rgb = w_col;
`;

/** Adds the live dirt, wetness and glints to a standard material whose meshes belong to the given frame(s). */
export function patchDirtMaterial(mat: THREE.MeshStandardMaterial, look: DirtLook, opts: DirtOptions): void {
  const atlas = look.atlas;
  const split = typeof opts.frame === 'number' ? null : opts.frame;
  const frontPatch = opts.mural ? atlas.patches.find((p) => p.frame === opts.mural!.frame && p.axis === 4) : undefined;
  if (opts.mural && !frontPatch) throw new Error('the mural frame has no front patch');
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, atlas.uniforms);
    shader.uniforms.uMask = look.mask;
    shader.uniforms.uTime = look.time;
    shader.uniforms.uFrame = { value: typeof opts.frame === 'number' ? opts.frame : 0 };
    shader.uniforms.uSplit = { value: split ? split.split : new THREE.Vector2() };
    shader.uniforms.uSplitFrames = { value: split ? new THREE.Vector3(split.wall, split.left, split.right) : new THREE.Vector3() };
    if (opts.mural) {
      shader.uniforms.uMural = { value: opts.mural.map };
      shader.uniforms.uMoss = { value: opts.mural.moss };
      shader.uniforms.uFrontRect = { value: opts.mural.frontRect };
      shader.uniforms.uMuralMap = { value: opts.mural.muralMap };
      shader.uniforms.uFrontPatch = { value: frontPatch!.index };
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace(
        '#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\n{ vec3 w_n3 = objectNormal;\n#ifdef USE_INSTANCING\n w_n3 = mat3(instanceMatrix) * w_n3;\n#endif\n vLocalNormal = w_n3; }',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n{ vec4 w_p4 = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n w_p4 = instanceMatrix * w_p4;\n#endif\n vLocalPos = w_p4.xyz; }',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS(atlas.glsl()))
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + FRAG_GLINTS)
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.14, wWet);',
      );
  };
  const defines: Record<string, string> = {};
  if (split) defines.W_SPLIT = '';
  if (opts.mural) defines.W_MURAL = '';
  if (opts.mortar) defines.W_MORTAR = '';
  if (opts.moss) defines.W_MOSS = '';
  mat.defines = { ...mat.defines, ...defines };
  mat.customProgramCacheKey = () => `dirt-v1:${Object.keys(defines).sort().join(',')}`;
}
