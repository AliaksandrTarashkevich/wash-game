import * as THREE from 'three';
import { NOISE_GLSL, SPREAD_GLSL } from './glsl';
import { NOISE3_GLSL } from './glsl3';
import { FOAM_COLOR, patchFoamShader } from './foamLook';
import { GLOW_LOOK, type DirtLook } from './material';

/**
 * The dirt on a real mesh, read from a MeshAtlas: each part's unwrap (uv1) has a square of its own in the atlas, so a
 * fragment finds its texel from its own uv1. The detail textures and the glints can't use patch meters as the box
 * dirt does (an unwrap's islands meet at seams in every direction): they are laid in space instead, triplanar.
 */
export interface MeshDirtLook extends Omit<DirtLook, 'atlas'> {
  /** Where each part sits in the atlas (MeshAtlas.uv), and the layer patterns it stored with the surfaces. */
  atlas: { readonly uv: THREE.Vector4[]; readonly pattern: THREE.Texture };
}

export interface MeshDirtOptions {
  /** The part's index in the atlas. */
  part: number;
  /**
   * The level's own colors for the three layers: GLSL that sets `w_mud`, `w_grime` and `w_moss` (linear colors), and
   * may set `w_gloss` (0–1: how glossy the dirt that shows is, as wet mud). It can read the layers' textures
   * (w_mudTex, w_grimeTex, w_mossTex, triplanar in space), the clean color (w_clean), the mask (w_mask), each layer's
   * level and edge darkening (w_lv, w_rim), the point and normal in space (w_sp, w_sn), and the noises.
   */
  paint?: string;
  /** What the surface shows once clean, under its dirt: a surprise such as a painted picture (surprise/decal.ts). */
  under?: Under;
}

/**
 * What a washable surface shows once clean, under its dirt: GLSL that runs after the layers' colors are set, so no film
 * of dirt lets it show through, and may change `w_clean` (the clean color, linear) and `w_glow` (0–1, how much of the
 * material's own light shows, as a lit window's). It reads the point and normal in space (w_sp, w_sn) and `w_was`:
 * how much dirt showed here when the level began (0–1). A surprise shows only where some did, so it is found only by
 * washing: never on a spot that starts clean, such as a narrow gap the water cannot reach, or the seam along the edge
 * of an unwrap's island, where the dirt thins out.
 */
export interface Under {
  /** Declarations: its uniforms and functions. */
  pars: string;
  /** Statements in main(). */
  main: string;
  uniforms: Record<string, THREE.IUniform>;
}

/**
 * Readies a washable mesh for its dirt: `dirtUv` is its uv1 under a name of its own (a material with an aoMap on uv1
 * declares that one already), and `dirtPos` / `dirtNormal` keep where each vertex stands in the atlas's space, so the
 * detail textures stay put when the mesh moves (a wiggling tail). Call it once the mesh stands in its place.
 */
export function attachDirt(mesh: THREE.Mesh, space: THREE.Object3D): void {
  const g = mesh.geometry;
  const uv1 = g.getAttribute('uv1');
  if (!uv1) throw new Error(`${mesh.name || 'a washable mesh'}: no second unwrap (uv1) to keep its dirt on`);
  space.updateWorldMatrix(true, false);
  mesh.updateWorldMatrix(true, false);
  const toSpace = new THREE.Matrix4().copy(space.matrixWorld).invert().multiply(mesh.matrixWorld);
  const normalToSpace = new THREE.Matrix3().getNormalMatrix(toSpace);
  const pos = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  const p = new Float32Array(pos.count * 3);
  const n = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(toSpace).toArray(p, i * 3);
    if (nrm) v.fromBufferAttribute(nrm, i).applyMatrix3(normalToSpace).normalize().toArray(n, i * 3);
  }
  g.setAttribute('dirtUv', uv1);
  g.setAttribute('dirtPos', new THREE.BufferAttribute(p, 3));
  g.setAttribute('dirtNormal', new THREE.BufferAttribute(n, 3));
}

const VERT_PARS = /* glsl */ `
attribute vec2 dirtUv;
attribute vec3 dirtPos;
attribute vec3 dirtNormal;
uniform vec4 uPartUv;
varying vec2 vDirtUv;
varying vec3 vDirtPos;
varying vec3 vDirtNormal;
`;

const VERT_MAIN = /* glsl */ `
vDirtUv = dirtUv * uPartUv.zw + uPartUv.xy;
vDirtPos = dirtPos;
vDirtNormal = dirtNormal;
`;

const FRAG_PARS = /* glsl */ `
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
varying vec2 vDirtUv;
varying vec3 vDirtPos;
varying vec3 vDirtNormal;
const vec3 W_LUMA = vec3(0.2126, 0.7152, 0.0722);
${NOISE_GLSL}
${NOISE3_GLSL}
${SPREAD_GLSL}
// A texture laid on a surface from three sides, blended by which way the surface faces: no unwrap, no seams.
vec3 w_tri(sampler2D tex, vec3 p, vec3 w) {
  return texture2D(tex, p.zy).rgb * w.x + texture2D(tex, p.xz).rgb * w.y + texture2D(tex, p.xy).rgb * w.z;
}
`;

/** Level 1's colors for the three layers (FRAG_COLOR in material.ts), without its brick and mural. */
const DEFAULT_PAINT = /* glsl */ `
w_grime = mix(w_grimeTex * 0.8, w_clean * 0.55, 0.06 + 0.32 * smoothstep(0.45, 0.8, w_noise3(w_sp * 3.0 + 7.3)));
w_grime *= (0.84 + 0.3 * w_noise3(vec3(w_sp.x * 120.0, w_sp.y * 3.0, w_sp.z * 120.0))) * mix(1.1, 0.82, smoothstep(0.82, 1.0, w_mask.g)) * w_rim.g;
w_mud = mix(w_mudTex, vec3(dot(w_mudTex, W_LUMA)) * vec3(1.15, 0.95, 0.7), 0.6) * 0.9 * w_rim.r;
w_moss = w_mossTex * vec3(0.82, 0.86, 0.62) * w_rim.b;
`;

// For what lies under the dirt: how much of it showed here at the start, from the dirt each texel started with (the
// replay keeps it), read as the surface reads the dirt now.
const UNDER_WAS = /* glsl */ `
vec4 w_r0 = texture2D(uReplayMap, w_auv);
vec3 w_vis0 = smoothstep(0.5 - w_aas, 0.5 + w_aas, layerLevels(w_r0.yzw, texture2D(uPattern, w_auv).rgb));
float w_was = max(w_vis0.r, max(w_vis0.g, w_vis0.b));
`;

// The texel of the atlas this fragment reads, the end of the level's replay, and the layers over the clean surface:
// grime, then mud, then moss, each where its level is above 0.5, as the measurement counts them. Textures and
// derivatives are taken outside any branch.
const FRAG_COLOR = (paint: string, under: string) => /* glsl */ `
vec3 w_sp = vDirtPos;
vec3 w_sn = normalize(vDirtNormal);
vec3 w_tw = pow(abs(w_sn), vec3(4.0));
w_tw /= w_tw.x + w_tw.y + w_tw.z;
vec2 w_auv = vDirtUv;
vec4 w_mask = texture2D(uMask, w_auv);
if (uReplay >= 0.0 || uCompare >= 0.0) {
  vec4 w_r = texture2D(uReplayMap, w_auv);
  bool w_before = uCompare >= 0.0 ? gl_FragCoord.x < uCompare : !(w_r.x >= 0.0 && w_r.x <= uReplay);
  if (w_before) w_mask = vec4(w_r.yzw, 0.0);
  else if (uReplay >= 0.0) w_mask.a = max(w_mask.a, 1.0 - clamp((uReplay - w_r.x) / uReplayWet, 0.0, 1.0));
}
vec3 w_lv = layerLevels(w_mask.rgb, texture2D(uPattern, w_auv).rgb);
// Edge width from the pixel's footprint in meters: soft-edged mud, crisp flakes.
float w_foot = length(dFdx(w_sp)) + length(dFdy(w_sp));
float w_aa = clamp(w_foot * 40.0, 0.004, 0.08);
vec3 w_aas = vec3(max(w_aa, 0.1), w_aa, w_aa);
vec3 w_vis = smoothstep(0.5 - w_aas, 0.5 + w_aas, w_lv);
vec3 w_rim = 1.0 - vec3(0.25, 0.35, 0.3) * (1.0 - smoothstep(vec3(0.5), vec3(0.62, 0.58, 0.6), w_lv));
float w_wet = min(w_mask.a, 1.0);
vec3 w_clean = diffuseColor.rgb;
vec3 w_grimeTex = w_tri(uGrimeMap, w_sp * 2.0, w_tw);
vec3 w_mudTex = w_tri(uMudMap, w_sp * 2.8, w_tw);
vec3 w_mossTex = w_tri(uMossMap, w_sp * 4.0, w_tw);
vec3 w_grime = w_grimeTex;
vec3 w_mud = w_mudTex;
vec3 w_moss = w_mossTex;
float w_gloss = 0.0;
${paint}
// What the surface shows once clean, if more than its own color (a surprise under the dirt), and how much of its own
// light shows.
float w_glow = 1.0;
${under && UNDER_WAS}${under}
vec3 w_col = mix(w_clean, w_grime, w_vis.g);
w_col = mix(w_col, w_mud, w_vis.r);
w_col = mix(w_col, w_moss, w_vis.b);
float wWet = w_wet;
float w_left = max(w_vis.r, max(w_vis.g, w_vis.b));
// What glows near the end: the dirt left, or on a level that soaps first, what its stage still needs (FOAM_COLOR).
float w_glowAt = w_left;
#ifdef W_SOAP
vec3 w_foamP = w_sp;
${FOAM_COLOR}
w_gloss *= 1.0 - wFoam;
#endif
// The dirt darkens under its glow, so the glow's own color reads.
w_col *= 1.0 - uGlowLook.z * uGlow * w_glowAt;
// Wet things look deeper and richer, then lighten again as they dry.
w_col = mix(w_col, pow(max(w_col, 0.0), vec3(1.1)) * 0.95, wWet);
diffuseColor.rgb = w_col;
// Only where some dirt shows can it be glossy.
float wGloss = w_gloss * w_left;
`;

// Fresh-washed surfaces glisten (FRAG_GLINTS in material.ts), laid in space: streaks of water slide down and a few
// beads twinkle. Near the end the leftover dirt glows.
const FRAG_GLINTS = /* glsl */ `
// A surface's own light (a lit window) shows only where it is clean.
totalEmissiveRadiance *= w_glow * (1.0 - w_left);
{
  vec3 w_V = normalize(vViewPosition);
  vec3 w_H = normalize(normalize(vec3(0.35, 0.55, 1.0)) + w_V);
  float w_spec = pow(max(dot(normal, w_H), 0.0), 120.0);
  totalEmissiveRadiance += vec3(1.0, 0.93, 0.85) * w_spec * wWet * 1.2;
  float s_n = w_noise3(vec3(w_sp.x * 260.0, w_sp.y * 14.0 + uTime * 3.0, w_sp.z * 260.0));
  totalEmissiveRadiance += vec3(0.95, 0.97, 1.0) * smoothstep(0.8, 0.95, s_n) * wWet * wWet * 0.22;
  vec3 g_c = w_sp * 160.0;
  vec3 g_f = fract(g_c) - 0.5;
  float g_h = w_hash3(floor(g_c) + 7.13);
  float g_on = step(0.965, g_h);
  float g_tw = pow(0.5 + 0.5 * sin(uTime * (2.0 + 4.0 * fract(g_h * 31.7)) + g_h * 60.0), 6.0);
  float g_dot = smoothstep(0.4, 0.0, length(g_f));
  totalEmissiveRadiance += vec3(1.0, 0.92, 0.78) * (g_on * g_tw * g_dot * wWet * 6.0);
  float w_breath = 1.0 - uGlowLook.y * (0.5 - 0.5 * uBreath);
  totalEmissiveRadiance += uGlowColor * (uGlow * w_glowAt * w_breath * uGlowLook.x);
}
`;

/** A short stable hash, so each paint gets programs of its own. */
function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/**
 * Adds the live dirt, wetness, glints and glow to a standard material of one washable part. Its meshes need
 * attachDirt() first.
 */
export function patchMeshDirtMaterial(mat: THREE.MeshStandardMaterial, look: MeshDirtLook, opts: MeshDirtOptions): void {
  const paint = opts.paint ?? DEFAULT_PAINT;
  const under = opts.under ?? { pars: '', main: '', uniforms: {} };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uPartUv = { value: look.atlas.uv[opts.part] };
    shader.uniforms.uMask = look.mask;
    shader.uniforms.uPattern = { value: look.atlas.pattern };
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
    Object.assign(shader.uniforms, under.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS + under.pars)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR(paint, under.main))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + FRAG_GLINTS)
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.3, wGloss), 0.14, wWet);',
      );
    if (look.foam) patchFoamShader(shader, look.foam, look.time);
  };
  if (look.foam) mat.defines = { ...mat.defines, W_SOAP: '' };
  const key = `mesh-dirt-v1:${hash(paint + under.pars + under.main)}${look.foam ? ':soap' : ''}`;
  mat.customProgramCacheKey = () => key;
  mat.needsUpdate = true;
}
