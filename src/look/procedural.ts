import * as THREE from 'three';
import { LOOK_NOISE } from './glsl';

/** A surface computed per pixel from the object-space position, painted onto a standard or physical material. */
export interface ProcSpec {
  /** Unique per shader source, for three's program cache. */
  key: string;
  uniforms?: Record<string, THREE.IUniform>;
  /** Uniform declarations and functions for the fragment shader. */
  pars?: string;
  /** Attributes, varyings and functions for the vertex shader. */
  vertPars?: string;
  /** GLSL run per vertex after `transformed` is set (object space, before instancing); may move it. */
  vert?: string;
  /**
   * GLSL run once per pixel in uniform control flow, so derivatives work.
   * In: vec3 lp (object-space position), vec3 ln (object-space normal), float lpx (meters per pixel).
   * Out (already declared with defaults): vec3 l_col (linear albedo), float l_rough, float l_h (bump height, meters),
   * float l_cc (clearcoat scale), float l_ccr (clearcoat roughness), vec3 l_emis (linear emission).
   */
  surface: string;
}

const VERT_PARS = 'varying vec3 vLObj;\nvarying vec3 vLNrm;';

export function patchProcedural<T extends THREE.MeshStandardMaterial>(mat: T, spec: ProcSpec): T {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, spec.uniforms ?? {});
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}\n${spec.vertPars ?? ''}`)
      .replace(
        '#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\n{ vec3 l_n3 = objectNormal;\n#ifdef USE_INSTANCING\n l_n3 = mat3(instanceMatrix) * l_n3;\n#endif\n vLNrm = l_n3; }',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\n${spec.vert ?? ''}\n{ vec4 l_p4 = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n l_p4 = instanceMatrix * l_p4;\n#endif\n vLObj = l_p4.xyz; }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}\n${LOOK_NOISE}\n${spec.pars ?? ''}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 lp = vLObj;
vec3 ln = normalize(vLNrm);
float lpx = length(fwidth(vLObj));
vec3 l_col = diffuseColor.rgb;
float l_rough = roughness;
float l_h = 0.0;
float l_cc = 1.0;
float l_ccr = 0.1;
vec3 l_emis = vec3(0.0);
#ifdef USE_CLEARCOAT
l_ccr = clearcoatRoughness;
#endif
{
${spec.surface}
}
diffuseColor.rgb = l_col;`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(l_rough, 0.03, 1.0);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = l_bump(-vViewPosition, normal, l_h, faceDirection);')
      .replace(
        '#include <lights_physical_fragment>',
        '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= l_cc;\nmaterial.clearcoatRoughness = clamp(l_ccr, 0.0525, 1.0);\n#endif',
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += l_emis;');
  };
  mat.customProgramCacheKey = () => spec.key;
  return mat;
}

/** Wet spots on a base's top: up to 8 blobs (x, z, radius) in turntable space. */
export const WET_GLSL = /* glsl */ `
uniform vec3 uWet[8];
uniform int uWetCount;
float l_wet(vec3 p) {
  float w = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= uWetCount) break;
    vec3 s = uWet[i];
    vec2 d = (p.xz - s.xy) * vec2(0.68, 1.0);
    float edge = s.z * (0.78 + 0.32 * l_noise(vec3(p.xz * 9.0, s.x * 3.0)));
    w = max(w, smoothstep(edge, edge * 0.62, length(d)));
  }
  return w;
}
`;

export interface WetSpot {
  x: number;
  z: number;
  r: number;
}

export function wetUniforms(spots: WetSpot[]): Record<string, THREE.IUniform> {
  const arr = Array.from({ length: 8 }, (_, i) => (spots[i] ? new THREE.Vector3(spots[i].x, spots[i].z, spots[i].r) : new THREE.Vector3()));
  return { uWet: { value: arr }, uWetCount: { value: Math.min(8, spots.length) } };
}

/** Frees the geometries, materials and textures under a group. */
export function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh && !(o as THREE.Points).isPoints && !(o as THREE.Sprite).isSprite) return;
    m.geometry?.dispose();
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      if (!mat) continue;
      for (const v of Object.values(mat)) if ((v as THREE.Texture)?.isTexture) (v as THREE.Texture).dispose();
      mat.dispose();
    }
  });
}
