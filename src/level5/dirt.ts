import * as THREE from 'three';
import { NOISE3_GLSL } from '../dirt/glsl3';
import { DISHES, UNWRAP } from './shapes';

/**
 * How the dishes are dirty, and where their dirt is made.
 *
 * The dishes move (they fly in to the stand and out to the rack), but a dirt atlas is made once, in one place. So each
 * dish's dirt is made at a rest pose of its own, standing as it stands on the stand (its front toward +z), the six of
 * them stacked up the y axis far enough apart that no spray reaches two. The engine moves the stamps, the dirt reads
 * and the sparkles from where a dish stands now to its rest pose (Diorama.moved).
 *
 * In the mask's three layers:
 * - R (one pass): food — sauce, soup, coffee, egg, gravy;
 * - G (one pass): a dull greasy film;
 * - B (two passes, running water doesn't take it): dried-on bits — crumbs, the coffee ring, burnt crust.
 * The front of each dish (where food sits) gets most of it; the back gets drips and a lighter film. Where the stream
 * can't reach (the bit of rim held by the stand), no dirt starts.
 */

/** Meters between two dishes' rest poses, up the y axis (more than the widest dish and the fan's reach). */
export const REST_GAP = 1.4;

/** A dish standing up as on the stand: its axis (local +y, the front) turned to +z, local z down. */
export const UPRIGHT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);

/** The middle of dish k's rest pose. */
export function restCentre(k: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(0, (k - (DISHES.length - 1) / 2) * REST_GAP, 0);
}

/** Dish k's rest pose: from its own frame into the dirt atlas's space. */
export function restMatrix(k: number): THREE.Matrix4 {
  return new THREE.Matrix4().compose(restCentre(k), UPRIGHT, new THREE.Vector3(1, 1, 1));
}

const f = (x: number) => x.toFixed(6);
const N = DISHES.length;

/** The GLSL that finds a dish and its own frame from a point of the rest poses (shared by the dirt rules and the paint). */
const DISH_FRAME_GLSL = /* glsl */ `
const float D_GAP = ${f(REST_GAP)};
// Which dish a point of the rest poses belongs to.
int dishOf(vec3 p) {
  return int(clamp(floor(p.y / D_GAP + ${f((N - 1) / 2 + 0.5)}), 0.0, ${f(N - 1)}));
}
// A point of dish k's rest pose in the dish's own frame: y along its axis (the front +y), x and z across it.
vec3 dishLocal(vec3 p, int k) {
  float cy = (float(k) - ${f((N - 1) / 2)}) * D_GAP;
  return vec3(p.x, p.z, cy - p.y);
}
`;

/**
 * The start-dirt GLSL for the dishes' DirtMask (DirtMaskOptions.start). It reads three uniforms the level adds to the
 * atlas's own (MeshAtlas.uniforms) once the atlas is made: where each dish's square lies in the atlas (uDishRect, the
 * atlas's uv per part), the atlas's size (uDishAtlas), and a seed for each wash (uDishSeed), so "Wash again" brings
 * new dirt in new places.
 */
export const DISH_START = /* glsl */ `
${NOISE3_GLSL}
${DISH_FRAME_GLSL}
uniform float uDishSeed;
uniform vec4 uDishRect[${N}];
uniform vec2 uDishAtlas;
// Where a texel sits in its dish's unwrap (shapes.ts UNWRAP): x 0 on the front, 1 on the back, 2 on a handle's strip;
// y how far from the middle (0) to the rim (1); z the angle round the axis.
vec3 dishUnwrap(ivec2 t, int k) {
  vec4 r = uDishRect[k];
  vec2 uv = ((vec2(t) + 0.5) / uDishAtlas - r.xy) / r.zw;
  vec2 a = uv - vec2(${f(UNWRAP.front.c[0])}, ${f(UNWRAP.front.c[1])});
  float ra = length(a) / ${f(UNWRAP.front.r)};
  if (ra <= 1.03) return vec3(0.0, min(ra, 1.0), atan(a.y, a.x));
  vec2 b = uv - vec2(${f(UNWRAP.back.c[0])}, ${f(UNWRAP.back.c[1])});
  b.x = -b.x;
  float rb = length(b) / ${f(UNWRAP.back.r)};
  if (rb <= 1.03) return vec3(1.0, min(rb, 1.0), atan(b.y, b.x));
  return vec3(2.0, (uv.x - ${f(UNWRAP.strip.x0)}) / ${f(UNWRAP.strip.x1 - UNWRAP.strip.x0)}, 0.0);
}
// A point round the axis for noise, \`n\` units round: no seam where the angle wraps.
vec2 dRound(float th, float n) {
  return vec2(cos(th), sin(th)) * (n / 6.2832);
}
// A seeded random number for this wash: 0–1.
float dSeed(float salt) {
  return fract(sin(uDishSeed * 12.9898 + salt * 78.233) * 43758.5453);
}
// Round dots in some cells of a grid \`cell\` m wide, up to about \`radius\` across: crumbs, splashes.
float dSpeck(vec3 q, float cell, float share, float radius) {
  vec3 p = q / cell;
  vec3 i = floor(p);
  vec3 fr = fract(p);
  float best = 0.0;
  for (int z = -1; z <= 1; z++) {
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec3 g = vec3(float(x), float(y), float(z));
        vec3 id = i + g;
        if (w_hash3(id + 0.37) > share) continue;
        float r = radius / cell * (0.55 + 0.9 * w_hash3(id + 5.1));
        float d = length(g + w_hash33(id) - fr);
        best = max(best, smoothstep(r, r * 0.5, d));
      }
    }
  }
  return best;
}
// A soft-edged blob on a face: within about \`r\` m of c (in the face's x–z), its edge wandering.
float dBlob(vec2 xz, vec2 c, float r, vec3 s, float wobble) {
  float d = length(xz - c) / r + wobble * (w_fbm3(s * 5.0) - 0.5);
  return smoothstep(1.0, 0.82, d);
}
// Drips running down from the rim (where y is how far below it, meters), thin and of every length.
float dDrips(float th, float below, float count, float longest, float salt) {
  float lane = w_noise3(vec3(dRound(th, count), salt));
  float len = longest * pow(smoothstep(0.35, 0.9, lane), 1.5);
  float thin = smoothstep(0.55, 0.7, w_noise3(vec3(dRound(th, count * 3.0), salt + 4.0)));
  return step(below, len) * thin * smoothstep(-0.005, 0.01, len - below);
}
vec3 startDirt(ivec2 t, vec4 pos, vec4 nrm) {
  int k = w_blockPatch(t);
  if (k < 0) return vec3(0.0);
  vec3 un = dishUnwrap(t, k);
  bool front = un.x < 0.5;
  bool handle = un.x > 1.5;
  float rho = un.y;
  float th = un.z;
  vec3 q = dishLocal(pos.xyz, k);
  float r = length(q.xz);
  // A new wash moves everything somewhere else.
  vec3 s = q + vec3(dSeed(1.0), dSeed(2.0), dSeed(3.0)) * 9.0;
  float spin = dSeed(4.0) * 6.2832;
  vec2 at = vec2(cos(spin), sin(spin));
  float reach = smoothstep(0.25, 0.5, texelFetch(uPattern, t, 0).a);
  float food = 0.0;
  float film = 0.0;
  float crust = 0.0;
  float filmNoise = w_fbm3(s * 3.0);

  if (k == 0) {
    // The plate: a smear of tomato sauce dragged across the middle, crumbs, a greasy film; drips and a thumb on the back.
    if (front) {
      vec2 c = at * 0.1;
      vec2 along = vec2(-at.y, at.x);
      vec2 e = q.xz - c;
      float blob = dBlob(vec2(dot(e, at) / 1.55, dot(e, along)), vec2(0.0), 0.15, s * 1.8, 1.1);
      float drag = smoothstep(0.32, 0.0, abs(dot(q.xz - c, at))) * smoothstep(0.36, 0.1, abs(dot(q.xz - c, along)));
      float tines = smoothstep(0.35, 0.8, sin(dot(q.xz, at) * 140.0 + 3.0 * w_noise3(s * 8.0)));
      food = max(blob * 0.92, drag * tines * 0.8);
      film = 0.6 + 0.22 * filmNoise;
      crust = dSpeck(s, 0.05, 0.3, 0.012) * (1.0 - smoothstep(0.12, 0.3, length(q.xz - c)));
    } else {
      film = 0.42 + 0.22 * filmNoise;
      food = dBlob(q.xz, -at * 0.3, 0.07, s, 1.2) * 0.85;
    }
  } else if (k == 1) {
    // The bowl: soup dried in a tide line and a film under it, bits at the bottom; drips down the outside.
    if (front) {
      float tide = 0.62 + 0.04 * w_noise3(vec3(dRound(th, 2.0), dSeed(5.0) * 9.0));
      food = max(0.9 * (1.0 - smoothstep(tide - 0.02, tide, rho)), smoothstep(0.045, 0.0, abs(rho - tide)));
      film = 0.5 + 0.25 * filmNoise * smoothstep(0.2, 0.7, rho);
      crust = dSpeck(s, 0.04, 0.4, 0.011) * (1.0 - smoothstep(0.25, 0.45, rho));
    } else {
      food = dDrips(th, (1.0 - rho) * 0.33, 7.0, 0.16, dSeed(6.0) * 9.0) * 0.9;
      film = 0.4 + 0.25 * filmNoise;
    }
  } else if (k == 2) {
    // The mug: coffee dried in a ring where it stood, an older fainter ring, a dark pool at the bottom; outside, drips
    // from the rim, a lip mark, a greasy thumb by the handle.
    if (front) {
      float level = 0.72 + 0.015 * w_noise3(vec3(dRound(th, 3.0), 1.0));
      food = 0.78 * (1.0 - smoothstep(level - 0.01, level, rho)) * (0.8 + 0.35 * w_fbm3(s * 7.0));
      float ring = smoothstep(0.012, 0.003, abs(rho - level));
      float old = smoothstep(0.012, 0.004, abs(rho - 0.5 - 0.01 * w_noise3(vec3(dRound(th, 4.0), 2.0)))) * 0.8;
      crust = max(max(ring, old), 0.9 * (1.0 - smoothstep(0.12, 0.2, rho)));
      film = 0.5 + 0.2 * filmNoise;
    } else if (!handle) {
      food = dDrips(th, (1.0 - rho) * 0.5, 9.0, 0.22, dSeed(7.0) * 9.0) * 0.9;
      float lip = smoothstep(0.9, 0.97, rho) * smoothstep(0.55, 0.2, abs(mod(th - spin + 3.1416, 6.2832) - 3.1416));
      film = max(0.45 + 0.2 * filmNoise, lip * 0.85);
    } else {
      film = 0.7 + 0.15 * filmNoise;
      food = dSpeck(s, 0.03, 0.25, 0.008) * 0.85;
    }
  } else if (k == 3) {
    // The saucer: the ring where the cup stood, spilt coffee run out from it, a light film.
    if (front) {
      float ring = smoothstep(0.012, 0.004, abs(r - 0.138 - 0.004 * w_noise3(vec3(dRound(th, 5.0), 1.0))));
      crust = ring;
      vec2 c = at * 0.17;
      food = max(dBlob(q.xz, c, 0.1, s, 1.0) * 0.9, dSpeck(s, 0.035, 0.3, 0.01) * 0.85 * (1.0 - smoothstep(0.1, 0.25, length(q.xz - c))));
      film = 0.5 + 0.2 * filmNoise;
    } else {
      film = 0.4 + 0.2 * filmNoise;
      food = dDrips(th, (1.0 - rho) * 0.32, 6.0, 0.1, dSeed(8.0) * 9.0) * 0.85;
    }
  } else if (k == 4) {
    // The small pan: burnt crust stuck to the bottom, egg and fat splashed up the sides, an oily film; soot under it,
    // and a greasy handle.
    if (front) {
      float bottom = 1.0 - smoothstep(0.55, 0.72, rho);
      crust = smoothstep(0.42, 0.56, w_fbm3(s * 4.5)) * bottom;
      crust = max(crust, smoothstep(0.03, 0.0, abs(rho - 0.6 - 0.03 * w_noise3(vec3(dRound(th, 3.0), 3.0)))) * 0.9);
      food = max(smoothstep(0.6, 0.7, w_fbm3(s * 7.0 + 2.0)) * 0.9, dSpeck(s, 0.03, 0.35, 0.009) * 0.9 * smoothstep(0.45, 0.75, rho));
      film = 0.7 + 0.15 * filmNoise;
    } else if (!handle) {
      film = 0.62 + 0.2 * filmNoise;
      crust = smoothstep(0.5, 0.62, w_fbm3(s * 3.5)) * (1.0 - smoothstep(0.6, 0.8, rho)) * 0.9;
      food = dDrips(th, (1.0 - rho) * 0.36, 8.0, 0.12, dSeed(9.0) * 9.0) * 0.85;
    } else {
      film = 0.66 + 0.2 * filmNoise * (1.0 - un.y);
      food = dSpeck(s, 0.035, 0.25, 0.01) * 0.8;
    }
  } else {
    // The big plate: thick gravy over the middle (the picture under it doesn't show at all), smears out to the rim,
    // crumbs, a film; a thumb and a drip on the back.
    if (front) {
      float edge = 0.56 + 0.3 * (w_fbm3(vec3(dRound(th, 3.0), dSeed(10.0) * 9.0)) - 0.45);
      food = 1.0 - smoothstep(edge - 0.02, edge + 0.02, rho);
      // Bread wiped a swathe through it, leaving a thin stain and the gravy pushed up at its sides.
      float across = dot(q.xz, vec2(-at.y, at.x)) + 0.05 * (w_fbm3(s * 6.0) - 0.5);
      float swathe = smoothstep(0.075, 0.045, abs(across - 0.08)) * smoothstep(0.42, 0.3, length(q.xz));
      food = food * (1.0 - 0.1 * swathe);
      vec2 c = at * 0.3;
      food = max(food, dBlob(q.xz, c, 0.12, s, 1.0) * 0.88);
      crust = dSpeck(s, 0.055, 0.28, 0.013) * (1.0 - smoothstep(0.55, 0.8, rho));
      film = 0.62 + 0.2 * filmNoise;
    } else {
      film = 0.42 + 0.22 * filmNoise;
      food = dBlob(q.xz, at * 0.32, 0.08, s, 1.2) * 0.85;
    }
  }
  return clamp(vec3(food, film, crust), 0.0, 1.0) * reach;
}
`;

/**
 * The dishes' dirt colors (MeshDirtOptions.paint), linear: the same GLSL for every dish (one program), each picking
 * its own colors by the rest pose it reads its dirt from. Food a little glossy; the film dull, dimming the glaze's
 * shine; dried bits lit from above like the pig's lumps. `uDishShow` (the level declares it, 0–1): how much of the
 * dish's dirt shows, so fresh dirt can wait until the dish is back in the pile.
 */
export const DISH_PAINT = /* glsl */ `
w_vis *= uDishShow;
int d_k = int(clamp(floor(w_sp.y / ${f(REST_GAP)} + ${f((N - 1) / 2 + 0.5)}), 0.0, ${f(N - 1)}));
// Each dish's food where it lies thick, where it has thinned to a stain, and its dried bits.
vec3 d_food = vec3[${N}](
  vec3(0.3, 0.045, 0.015),
  vec3(0.5, 0.25, 0.05),
  vec3(0.085, 0.04, 0.016),
  vec3(0.12, 0.06, 0.025),
  vec3(0.62, 0.4, 0.05),
  vec3(0.15, 0.065, 0.022)
)[d_k];
vec3 d_thin = vec3[${N}](
  vec3(0.66, 0.2, 0.07),
  vec3(0.82, 0.5, 0.14),
  vec3(0.48, 0.28, 0.13),
  vec3(0.5, 0.3, 0.15),
  vec3(0.9, 0.74, 0.36),
  vec3(0.52, 0.3, 0.14)
)[d_k];
vec3 d_crust = vec3[${N}](
  vec3(0.5, 0.36, 0.2),
  vec3(0.55, 0.46, 0.25),
  vec3(0.06, 0.03, 0.012),
  vec3(0.13, 0.065, 0.026),
  vec3(0.045, 0.028, 0.016),
  vec3(0.42, 0.3, 0.16)
)[d_k];
// Mottling with no grid in it: noise pushed about by slower noise.
vec3 d_warp = vec3(w_fbm3(w_sp * 6.0), w_fbm3(w_sp * 6.0 + 3.7), w_fbm3(w_sp * 6.0 + 8.1));
float d_m = w_fbm3(w_sp * 14.0 + d_warp * 1.6);
// Food lies thick where the mask is full and thins to a stain the glaze shows through as it washes away.
float d_th = smoothstep(0.8, 0.97, w_mask.r);
vec3 d_body = mix(d_thin, d_food, d_th) * (0.78 + 0.45 * d_m);
vec3 d_stain = w_clean * mix(vec3(1.0), d_thin * 1.3, 0.7);
w_mud = mix(d_stain, d_body, smoothstep(0.15, 0.6, d_th)) * w_rim.r;
// The film: a dull yellowish haze over the glaze, in wiped streaks.
float d_wipe = w_fbm3(vec3(w_sp.x * 7.0, w_sp.y * 40.0, w_sp.z * 7.0) + d_warp);
w_grime = mix(w_clean, vec3(0.42, 0.36, 0.2), 0.22 + 0.2 * d_wipe) * w_rim.g;
float d_bump = w_fbm3(w_sp * 30.0);
float d_lit = clamp(0.85 + 6.0 * (w_fbm3(w_sp * 30.0 + vec3(0.0, 0.03, 0.0)) - d_bump), 0.6, 1.25);
w_moss = d_crust * (0.75 + 0.5 * d_bump) * d_lit * w_rim.b;
w_gloss = w_vis.r * (0.45 + 0.4 * d_th);
`;

/**
 * A glossy glaze over a dish's material: a clear coat that the dirt dulls where it shows (the clear coat is what makes
 * clean china gleam). Chains onto the dirt's own shader patch, so call it after patchMeshDirtMaterial.
 */
export function glaze(mat: THREE.MeshPhysicalMaterial): void {
  const dirt = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    dirt.call(mat, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_physical_fragment>',
      '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - w_left;\n#endif',
    );
  };
  mat.customProgramCacheKey = () => `dish-glaze-v1:${key}`;
  mat.needsUpdate = true;
}
