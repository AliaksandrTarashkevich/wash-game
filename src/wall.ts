import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mulberry32 } from './rand';
import { FLAKE_GLSL, NOISE_GLSL } from './dirt/glsl';

/** Wall dimensions in meters of diorama space (the turntable is 2 m across). */
export const WALL = {
  W: 1.28, // length between the pillars
  rows: 11,
  brickL: 0.118,
  brickH: 0.044,
  gap: 0.0075,
  T: 0.13, // thickness
  pillar: 0.17,
  pillarExtraRows: 3,
};

export const wallHeight = () => WALL.rows * (WALL.brickH + WALL.gap);
export const pillarHeight = () => (WALL.rows + WALL.pillarExtraRows) * (WALL.brickH + WALL.gap);

export interface WallTextures {
  mural: THREE.Texture;
  moss: THREE.Texture;
  /** The live dirt mask; shared by all wall materials, its value swaps every frame. */
  mask: { value: THREE.Texture };
  /** Seconds, for anything that moves on the wall. */
  time: { value: number };
}

const FRAG_PARS = /* glsl */ `
uniform sampler2D uMural;
uniform sampler2D uMask;
uniform sampler2D uMoss;
uniform vec4 uFrontRect;
uniform vec4 uMuralRect;
uniform float uFrontZ;
uniform float uTime;
varying vec3 vLocalPos;
varying vec3 vLocalNormal;
${NOISE_GLSL}
${FLAKE_GLSL}
`;

// Fresh-washed brick glistens: thin streaks of water slide down it and a few beads twinkle in the low sun.
// Both fade as the wall dries. Stylized on purpose: a real wet wall seen head-on reflects only ~4%.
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

// Textures and derivatives are taken outside any branch: they are undefined in non-uniform control flow.
const FRAG_COLOR = /* glsl */ `
vec3 w_lp = vLocalPos;
vec3 w_ln = normalize(vLocalNormal);
vec3 w_clean = diffuseColor.rgb;
vec3 w_brick = diffuseColor.rgb;
vec2 w_fp = w_lp.xy - uFrontRect.xy;
vec2 w_fuv = w_fp / (uFrontRect.zw - uFrontRect.xy);
float w_front = step(0.6, w_ln.z) * step(uFrontZ - 0.03, w_lp.z)
  * step(0.0, w_fuv.x) * step(w_fuv.x, 1.0) * step(0.0, w_fuv.y) * step(w_fuv.y, 1.0);
vec4 w_mask = texture2D(uMask, clamp(w_fuv, 0.0, 1.0));
float w_t = dirtLevel(w_mask.g, w_fp);
// Edge width from the pixel's footprint, not fwidth(w_t): the flake field jumps at cell borders,
// and a derivative of a jump would soften every border into a faint line across solid dirt.
float w_aa = clamp(length(fwidth(w_fp)) * 40.0, 0.004, 0.08);
float w_frontMoss = texture2D(uMoss, clamp(w_fuv, 0.0, 1.0)).r;
vec2 w_muv = (w_lp.xy - uMuralRect.xy) / (uMuralRect.zw - uMuralRect.xy);
vec4 w_m = texture2D(uMural, clamp(w_muv, 0.0, 1.0));
float w_d = 1.0;
float w_moss = 0.0;
float w_wet = 0.0;
if (w_front > 0.5) {
  w_d = smoothstep(0.5 - w_aa, 0.5 + w_aa, w_t);
  w_wet = min(w_mask.a, 1.0); // above 1 is runoff (mask.ts): the wall can't look wetter than soaked
  w_moss = w_frontMoss;
  if (w_muv.x >= 0.0 && w_muv.x <= 1.0 && w_muv.y >= 0.0 && w_muv.y <= 1.0) {
    w_clean = mix(w_clean, pow(w_m.rgb, vec3(1.15)) * (0.95 + 0.12 * w_noise(w_lp.xy * 260.0)), w_m.a * 0.96);
  }
} else {
  // Tops of bricks and caps grow moss; every other face stays grimy.
  w_moss = smoothstep(0.6, 0.95, w_ln.y) * smoothstep(0.4, 0.75, w_fbm(w_lp.xz * 16.0)) * 0.7;
}
vec3 w_grime = mix(vec3(0.018, 0.012, 0.007), vec3(0.06, 0.042, 0.022), w_fbm(w_lp.xy * 7.0));
// Only the brick shows faintly through the grime, never the mural: the sun stays a surprise.
vec3 w_dirty = mix(w_grime, w_brick * 0.35, 0.3);
w_dirty *= 0.82 + 0.34 * w_noise(vec2(w_lp.x * 120.0, w_lp.y * 3.0));
// Flake edges: the dirt is a little darker right at its border, so chips read crisply.
w_dirty *= 1.0 - 0.35 * (1.0 - smoothstep(0.5, 0.58, w_t)) * w_front;
vec3 w_col = mix(w_clean, w_dirty, w_d);
float w_mm = smoothstep(0.5, 0.8, w_moss + (w_fbm(w_lp.xy * 55.0 + 3.1) - 0.5) * 0.55) * w_d;
vec3 w_mossCol = mix(vec3(0.022, 0.034, 0.005), vec3(0.075, 0.095, 0.016), w_fbm(w_lp.xy * 70.0 + w_lp.z * 30.0));
w_col = mix(w_col, w_mossCol, w_mm);
float wWet = w_wet * w_front;
// Wet paint and brick look deeper and richer, then lighten again as they dry.
w_col = mix(w_col, pow(max(w_col, 0.0), vec3(1.1)) * 0.95, wWet);
diffuseColor.rgb = w_col;
`;

/** Adds grime from the live mask, moss, the hidden mural and wetness to a standard material. */
export function patchWallMaterial(mat: THREE.MeshStandardMaterial, tex: WallTextures): void {
  const W = WALL.W;
  const H = wallHeight();
  const frontRect = new THREE.Vector4(-W / 2, 0, W / 2, H);
  // The mural covers the middle of the wall, hidden under the grime.
  const muralRect = new THREE.Vector4(-W / 2 + W * 0.13, H * 0.27, -W / 2 + W * 0.97, H * 0.76);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uMural = { value: tex.mural };
    shader.uniforms.uMask = tex.mask;
    shader.uniforms.uMoss = { value: tex.moss };
    shader.uniforms.uTime = tex.time;
    shader.uniforms.uFrontRect = { value: frontRect };
    shader.uniforms.uMuralRect = { value: muralRect };
    shader.uniforms.uFrontZ = { value: WALL.T / 2 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocalPos;\nvarying vec3 vLocalNormal;')
      .replace(
        '#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\n{ vec3 w_n3 = objectNormal;\n#ifdef USE_INSTANCING\n w_n3 = mat3(instanceMatrix) * w_n3;\n#endif\n vLocalNormal = w_n3; }',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n{ vec4 w_p4 = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n w_p4 = instanceMatrix * w_p4;\n#endif\n vLocalPos = w_p4.xyz; }',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + FRAG_GLINTS)
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.14, wWet);',
      );
  };
  mat.customProgramCacheKey = () => 'wall-grime-v7';
}

interface Brick {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  ry: number;
  rz: number;
  c: THREE.Color;
}

function instanced(base: THREE.Vector3, list: Brick[], mat: THREE.Material, radius: number): THREE.InstancedMesh {
  const geo = new RoundedBoxGeometry(base.x, base.y, base.z, 2, radius);
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  list.forEach((b, i) => {
    e.set(0, b.ry, b.rz);
    q.setFromEuler(e);
    p.set(b.x, b.y, b.z);
    s.set(b.sx / base.x, b.sy / base.y, b.sz / base.z);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, b.c);
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** A brick garden wall between two brick pillars, built brick by brick. */
export function buildWall(tex: WallTextures): THREE.Group {
  const group = new THREE.Group();
  const { W, rows, brickL, brickH, gap, T, pillar } = WALL;
  const H = wallHeight();
  const PH = pillarHeight();
  const rnd = mulberry32(42);
  const palette = ['#a8452a', '#b54f2c', '#983d24', '#c2643f', '#8c3a22', '#b0502f', '#c8703f'].map((c) => new THREE.Color(c));
  const pick = () => palette[Math.floor(rnd() * palette.length)].clone().multiplyScalar(0.9 + rnd() * 0.2);
  const D = T / 2 - 0.004;

  const faceBricks: Brick[] = [];
  for (const face of [1, -1]) {
    for (let r = 0; r < rows; r++) {
      const y = gap + r * (brickH + gap) + brickH / 2;
      const off = ((r + (face < 0 ? 1 : 0)) % 2) * ((brickL + gap) / 2);
      for (let x0 = -W / 2 - off; x0 < W / 2; x0 += brickL + gap) {
        const a = Math.max(x0, -W / 2);
        const b = Math.min(x0 + brickL, W / 2);
        const len = b - a;
        if (len < 0.025) continue;
        faceBricks.push({
          x: (a + b) / 2 + (rnd() - 0.5) * 0.002,
          y: y + (rnd() - 0.5) * 0.002,
          z: face * (T / 2 - D / 2) + face * (rnd() - 0.3) * 0.003,
          sx: len - 0.001,
          sy: brickH * (0.97 + rnd() * 0.05),
          sz: D,
          ry: (rnd() - 0.5) * 0.02,
          rz: (rnd() - 0.5) * 0.014,
          c: pick(),
        });
      }
    }
  }

  const headers: Brick[] = [];
  for (let x = -W / 2; x < W / 2 - 0.03; x += 0.058) {
    headers.push({
      x: x + 0.029,
      y: H + 0.027,
      z: (rnd() - 0.5) * 0.004,
      sx: 0.052,
      sy: 0.05,
      sz: T + 0.014,
      ry: (rnd() - 0.5) * 0.03,
      rz: (rnd() - 0.5) * 0.03,
      c: pick().multiplyScalar(0.95),
    });
  }

  const pillarBricks: Brick[] = [];
  const d = 0.056;
  for (const side of [-1, 1]) {
    const cx = side * (W / 2 + pillar / 2);
    for (let r = 0; r < rows + WALL.pillarExtraRows; r++) {
      const y = gap + r * (brickH + gap) + brickH / 2;
      const even = r % 2 === 0;
      const spanX = even ? pillar : pillar - 2 * d;
      const spanZ = even ? pillar - 2 * d : pillar;
      const jitter = () => (rnd() - 0.5) * 0.0025;
      for (const sz of [1, -1]) {
        pillarBricks.push({ x: cx + jitter(), y, z: sz * (pillar / 2 - d / 2), sx: spanX - 0.002, sy: brickH, sz: d, ry: jitter() * 4, rz: jitter() * 4, c: pick() });
      }
      for (const sx of [1, -1]) {
        pillarBricks.push({ x: cx + sx * (pillar / 2 - d / 2), y, z: jitter(), sx: d, sy: brickH, sz: spanZ - 0.002, ry: jitter() * 4, rz: jitter() * 4, c: pick() });
      }
    }
  }

  const brickMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0 });
  patchWallMaterial(brickMat, tex);
  group.add(instanced(new THREE.Vector3(brickL, brickH, D), faceBricks, brickMat, 0.006));
  group.add(instanced(new THREE.Vector3(0.052, 0.05, T + 0.014), headers, brickMat, 0.007));
  group.add(instanced(new THREE.Vector3(pillar, brickH, d), pillarBricks, brickMat, 0.006));

  // Mortar cores, visible in the gaps between bricks.
  const mortarMat = new THREE.MeshStandardMaterial({ color: '#cbb89c', roughness: 0.95 });
  patchWallMaterial(mortarMat, tex);
  const core = new THREE.BoxGeometry(W + 0.004, H + 0.004, T - 0.016).translate(0, H / 2, 0);
  const coreMesh = new THREE.Mesh(core, mortarMat);
  coreMesh.receiveShadow = true;
  group.add(coreMesh);
  for (const side of [-1, 1]) {
    const g = new THREE.BoxGeometry(pillar - 0.014, PH, pillar - 0.014).translate(side * (W / 2 + pillar / 2), PH / 2, 0);
    const m = new THREE.Mesh(g, mortarMat);
    m.receiveShadow = true;
    group.add(m);
  }

  // Pillar caps.
  const capMat = new THREE.MeshStandardMaterial({ color: '#a8583a', roughness: 0.85 });
  patchWallMaterial(capMat, tex);
  for (const side of [-1, 1]) {
    // Geometry is moved, not the mesh, so the shader sees wall-space positions.
    const capGeo = new RoundedBoxGeometry(pillar + 0.036, 0.046, pillar + 0.036, 2, 0.008).translate(side * (W / 2 + pillar / 2), PH + 0.023, 0);
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.castShadow = true;
    cap.receiveShadow = true;
    group.add(cap);
  }
  return group;
}
