import * as THREE from 'three';
import { NOISE_GLSL, SPREAD_GLSL } from './glsl';
import { FOAM_COLOR, patchFoamShader, type FoamLook } from './foamLook';
import type { SurfaceAtlas } from './surfaces';

/** What every washable material shares: the live dirt mask, the atlas it lives in, and the clock. */
export interface DirtLook {
  /** The live mask; its value swaps every frame. */
  mask: { value: THREE.Texture | null };
  atlas: SurfaceAtlas;
  /** Seconds, for anything that moves on a surface. */
  time: { value: number };
  /** Each kind of dirt's own texture, tiling, sampled in patch meters. */
  layers: { mud: THREE.Texture; grime: THREE.Texture; moss: THREE.Texture };
  /** How strongly the leftover dirt glows, 0–1 (glow.ts). */
  glow: { value: number };
  /** The glow's breathing now, -1…1: a slow pulse in play, 0 (its middle) once the picture rests (Breath in glow.ts). */
  breath: { value: number };
  /** The mask's replay attachment (REPLAY_OUT in mask.ts): when each texel came clean, and the dirt it started with. */
  replay: { value: THREE.Texture | null };
  /**
   * The end of the level. replay: the wash time the timelapse shows, −1 off; compare: before and after side by side,
   * split this many pixels from the left, −1 off; wetFor: how long, in wash seconds, a texel looks wet in the replay
   * after it came clean.
   */
  finale: { replay: { value: number }; compare: { value: number }; wetFor: { value: number } };
  /** The foam of a two-stage wash (dirt/foam.ts, src/soap/): only on a level that soaps first. */
  foam?: FoamLook;
}

/** The finale uniforms, all off. */
export function finaleOff(): DirtLook['finale'] {
  return { replay: { value: -1 }, compare: { value: -1 }, wetFor: { value: 1 } };
}

export interface DirtOptions {
  /**
   * The frame this material's meshes belong to; or, for the wall group, three frames split by position: the wall
   * where |x| ≤ split.x and y < split.y, otherwise the pillar on that side.
   */
  frame: number | { split: THREE.Vector2; wall: number; left: number; right: number };
  /** The wall's front: the mural under the dirt. */
  mural?: { map: THREE.Texture; frame: number; frontRect: THREE.Vector4; muralMap: THREE.Vector4 };
  /** Mortar: the mural shows a touch darker in the joints. */
  mortar?: boolean;
}

/**
 * How the leftover dirt glows near the end: it darkens and lights up pink, a color found nowhere else on the table, so
 * it stands out on the mural, the brick and the wood alike (a warm orange vanished on the brick pillars). It breathes
 * slowly, about every 2.6 s; it never flashes. x: strength at full glow, y: how deep the breath goes (0–1), z: how much
 * the dirt darkens under it.
 */
export const GLOW_LOOK = { color: new THREE.Color(1.0, 0.12, 0.4), params: new THREE.Vector3(0.5, 0.45, 0.6) };

const VERT_PARS = /* glsl */ `
varying vec3 vLocalPos;
varying vec3 vLocalNormal;
`;

const FRAG_PARS = (atlasGlsl: string) => /* glsl */ `
uniform sampler2D uMask;
uniform sampler2D uPattern;
uniform sampler2D uMudMap;
uniform sampler2D uGrimeMap;
uniform sampler2D uMossMap;
uniform float uTime;
uniform float uGlow;
uniform float uBreath;
uniform sampler2D uReplayMap;
uniform float uReplay;
uniform float uCompare;
uniform float uReplayWet;
uniform vec3 uGlowColor;
uniform vec3 uGlowLook;
uniform int uFrame;
uniform vec2 uSplit;
uniform vec3 uSplitFrames;
#ifdef W_MURAL
uniform sampler2D uMural;
uniform vec4 uFrontRect;
uniform vec4 uMuralMap;
uniform int uFrontPatch;
#endif
varying vec3 vLocalPos;
varying vec3 vLocalNormal;
${atlasGlsl}
${NOISE_GLSL}
${SPREAD_GLSL}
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
  // Near the end the leftover dirt glows, so the last bits are easy to find (GLOW_LOOK).
  float w_breath = 1.0 - uGlowLook.y * (0.5 - 0.5 * uBreath);
  totalEmissiveRadiance += uGlowColor * (uGlow * w_glowAt * w_breath * uGlowLook.x);
}
`;

// Every washable surface finds its texel of the dirt atlas: its frame, then the patch its normal points to, then
// its place on that patch. Over the clean surface lie grime, then mud, then moss, each where its amount and its
// pattern put it above 0.5, as the measurement counts them. Textures and derivatives are taken outside any
// branch: they are undefined in non-uniform control flow.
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
// Meters on the patch: the patterns and the streaks live here, as they do in the mask passes.
vec2 w_fp = w_c * uPS[w_pi].xy + w_seed(w_pi);
// The pixel's footprint in patch meters, from the local position: unlike w_fp it doesn't jump at patch seams.
vec3 w_dx = dFdx(w_lp);
vec3 w_dy = dFdy(w_lp);
vec2 w_gx = vec2(dot(w_dx, uPU[w_pi].xyz), dot(w_dx, uPV[w_pi].xyz)) * uPS[w_pi].xy;
vec2 w_gy = vec2(dot(w_dy, uPU[w_pi].xyz), dot(w_dy, uPV[w_pi].xyz)) * uPS[w_pi].xy;
vec2 w_auv = w_patchUv(w_pi, w_c);
vec4 w_mask = texture2D(uMask, w_auv);
// The end of the level (DirtLook.finale): the wash replayed, each texel as dirty as it started until the moment it came
// clean, then wet for a moment; or before and after side by side. uReplay and uCompare are uniforms, so the branch is
// uniform and may sample.
if (uReplay >= 0.0 || uCompare >= 0.0) {
  vec4 w_r = texture2D(uReplayMap, w_auv);
  bool w_before = uCompare >= 0.0 ? gl_FragCoord.x < uCompare : !(w_r.x >= 0.0 && w_r.x <= uReplay);
  if (w_before) w_mask = vec4(w_r.yzw, 0.0);
  else if (uReplay >= 0.0) w_mask.a = max(w_mask.a, 1.0 - clamp((uReplay - w_r.x) / uReplayWet, 0.0, 1.0));
}
// Mud, grime, moss: above 0.5 a layer shows. The patterns are the ones stored with the surfaces, which the
// measurement counts with, filtered between texels so their edges stay crisp but smooth.
vec3 w_lv = layerLevels(w_mask.rgb, texture2D(uPattern, w_auv).rgb);
// Edge width from the pixel's footprint, not fwidth(w_lv): the patterns jump at cell borders, and a derivative of a
// jump would soften every border into a faint line. Mud dries in soft-edged washes.
float w_aa = clamp((length(w_gx) + length(w_gy)) * 40.0, 0.004, 0.08);
vec3 w_aas = vec3(max(w_aa, 0.1), w_aa, w_aa);
vec3 w_vis = smoothstep(0.5 - w_aas, 0.5 + w_aas, w_lv);
// Each layer is a little darker right at its border, so flakes and clumps read crisply.
vec3 w_rim = 1.0 - vec3(0.25, 0.35, 0.3) * (1.0 - smoothstep(vec3(0.5), vec3(0.62, 0.58, 0.6), w_lv));
float w_wet = min(w_mask.a, 1.0); // above 1 is runoff (mask.ts): nothing looks wetter than soaked
vec3 w_brick = diffuseColor.rgb;
vec3 w_clean = diffuseColor.rgb;
#ifdef W_MURAL
// The mural is painted over the whole face below the header row: face meters to mural uv (uMuralMap: x scale, y scale, y offset, face top).
vec2 w_muv = vec2((w_lp.x - uFrontRect.x) * uMuralMap.x, w_lp.y * uMuralMap.y + uMuralMap.z);
vec4 w_m = texture2D(uMural, clamp(w_muv, 0.0, 1.0));
if (w_pi == uFrontPatch && w_lp.y <= uMuralMap.w) {
  // Paint over brick: each brick keeps a little of its own brightness, the recessed mortar is a touch darker.
#ifdef W_MORTAR
  float w_shade = 0.8;
#else
  float w_shade = clamp(dot(w_brick, vec3(0.2126, 0.7152, 0.0722)) / 0.16, 0.82, 1.12);
#endif
  w_clean = w_m.rgb * w_shade * (0.96 + 0.08 * w_noise(w_lp.xy * 260.0));
}
#endif
// The layers' own textures, tiling in patch meters.
vec3 w_grimeTex = textureGrad(uGrimeMap, w_fp * 2.0, w_gx * 2.0, w_gy * 2.0).rgb;
vec3 w_mudTex = textureGrad(uMudMap, w_fp * 2.8, w_gx * 2.8, w_gy * 2.8).rgb;
vec3 w_mossTex = textureGrad(uMossMap, w_fp * 4.0, w_gx * 4.0, w_gy * 4.0).rgb;
// Grime: a dusty grey-brown film, darker where it's thick and in vertical streaks, with lighter patches of dust. Where
// the film is thin, in broad patches, the brick's own color shows through it, as on the concept (wall-A); the recessed
// mortar holds more dirt and stays dark. Never the mural: the sun stays a surprise.
const vec3 W_LUMA = vec3(0.2126, 0.7152, 0.0722);
#ifdef W_MORTAR
float w_through = 0.04;
#else
float w_through = 0.06 + 0.32 * smoothstep(0.45, 0.8, w_noise(w_fp * 3.0 + 7.3));
#endif
vec3 w_grime = mix(w_grimeTex * 0.8, w_brick * 0.55, w_through);
float w_dust = smoothstep(0.4, 0.85, w_noise(w_fp * 7.0));
w_grime = mix(w_grime, vec3(dot(w_grime, W_LUMA)) * vec3(1.12, 1.04, 0.95) * 1.2, 0.35 * w_dust);
w_grime *= (0.84 + 0.3 * w_noise(vec2(w_fp.x * 120.0, w_fp.y * 3.0))) * mix(1.1, 0.82, smoothstep(0.82, 1.0, w_mask.g)) * w_rim.g;
// Mud: dried earth splashed up from the table, browner and lighter than the grime and nothing like the brick.
vec3 w_mud = mix(w_mudTex, vec3(dot(w_mudTex, W_LUMA)) * vec3(1.15, 0.95, 0.7), 0.6) * 0.9 * w_rim.r;
// Moss a little yellower and brighter, like the concept's.
vec3 w_moss = w_mossTex * vec3(0.82, 0.86, 0.62) * w_rim.b;
vec3 w_col = mix(w_clean, w_grime, w_vis.g);
w_col = mix(w_col, w_mud, w_vis.r);
w_col = mix(w_col, w_moss, w_vis.b);
float wWet = w_wet;
float w_left = max(w_vis.r, max(w_vis.g, w_vis.b));
// What glows near the end: the dirt left, or on a level that soaps first, what its stage still needs (FOAM_COLOR).
float w_glowAt = w_left;
#ifdef W_SOAP
vec3 w_foamP = w_lp;
${FOAM_COLOR}
#endif
// The dirt darkens under its glow, so the glow's own color reads (see FRAG_GLINTS).
w_col *= 1.0 - uGlowLook.z * uGlow * w_glowAt;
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
    shader.uniforms.uPattern = { value: atlas.pattern };
    shader.uniforms.uMudMap = { value: look.layers.mud };
    shader.uniforms.uGrimeMap = { value: look.layers.grime };
    shader.uniforms.uMossMap = { value: look.layers.moss };
    shader.uniforms.uTime = look.time;
    shader.uniforms.uGlow = look.glow;
    shader.uniforms.uBreath = look.breath;
    shader.uniforms.uReplayMap = look.replay;
    shader.uniforms.uReplay = look.finale.replay;
    shader.uniforms.uCompare = look.finale.compare;
    shader.uniforms.uReplayWet = look.finale.wetFor;
    shader.uniforms.uGlowColor = { value: GLOW_LOOK.color };
    shader.uniforms.uGlowLook = { value: GLOW_LOOK.params };
    shader.uniforms.uFrame = { value: typeof opts.frame === 'number' ? opts.frame : 0 };
    shader.uniforms.uSplit = { value: split ? split.split : new THREE.Vector2() };
    shader.uniforms.uSplitFrames = { value: split ? new THREE.Vector3(split.wall, split.left, split.right) : new THREE.Vector3() };
    if (opts.mural) {
      shader.uniforms.uMural = { value: opts.mural.map };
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
    if (look.foam) patchFoamShader(shader, look.foam, look.time);
  };
  const defines: Record<string, string> = {};
  if (split) defines.W_SPLIT = '';
  if (opts.mural) defines.W_MURAL = '';
  if (opts.mortar) defines.W_MORTAR = '';
  if (look.foam) defines.W_SOAP = '';
  mat.defines = { ...mat.defines, ...defines };
  mat.customProgramCacheKey = () => `dirt-v5:${Object.keys(defines).sort().join(',')}`;
}

/**
 * Moss tufts shrink away as the spray takes the moss they grow on: each instance reads the dirt mask's moss at its
 * anchor's atlas uv (instanced attribute aMossUv). Their shadows shrink with them. At the end of the level they grow
 * back for the replay until their moss comes clean, and stand on the before side of the comparison.
 */
export function patchMossTufts(mesh: THREE.InstancedMesh, look: DirtLook): void {
  // The shadow pass keeps them whole: its fragments are in shadow-map pixels, not the screen's.
  const patch = (shader: THREE.WebGLProgramParametersWithUniforms, split: boolean) => {
    shader.uniforms.uMask = look.mask;
    shader.uniforms.uReplayMap = look.replay;
    shader.uniforms.uReplay = look.finale.replay;
    shader.uniforms.uCompare = look.finale.compare;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 aMossUv;\nuniform sampler2D uMask;\nuniform sampler2D uReplayMap;\nuniform float uReplay;\nuniform float uCompare;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  float w_moss = texture2D(uMask, aMossUv).b;
  vec4 w_r = texture2D(uReplayMap, aMossUv);
  if (uCompare >= 0.0 || (uReplay >= 0.0 && !(w_r.x >= 0.0 && w_r.x <= uReplay))) w_moss = w_r.w;
  transformed *= smoothstep(0.15, 0.55, w_moss);
}`,
      );
    if (!split) return;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uCompare;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (uCompare >= 0.0 && gl_FragCoord.x >= uCompare) discard;');
  };
  const mat = mesh.material as THREE.MeshStandardMaterial;
  mat.onBeforeCompile = (shader) => patch(shader, true);
  mat.customProgramCacheKey = () => 'moss-tufts-v2';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (shader) => patch(shader, false);
  depth.customProgramCacheKey = () => 'moss-tufts-depth-v2';
  mesh.customDepthMaterial = depth;
}
