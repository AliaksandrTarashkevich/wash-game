import * as THREE from 'three';
import { TABLE } from '../props';
import { patchProcedural, WET_GLSL, wetUniforms } from './procedural';
import type { Base, Ground } from './types';

// The base "walnut & maple" (looks.ts): a walnut top inlaid in a turned maple ring, as in concept wall-A.png.
// The grain is solid wood computed in 3D, not a picture on the surface: the ring shows long grain
// on two sides and darker end grain on the other two, as a ring turned from one board would.

/** A frame for a log: x runs along the grain; the growth rings are circles in y-z around `center`. */
function logFrame(axis: THREE.Vector3): THREE.Matrix3 {
  const x = axis.clone().normalize();
  const y = new THREE.Vector3(0, 1, 0).sub(x.clone().multiplyScalar(x.y)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  return new THREE.Matrix3().set(x.x, x.y, x.z, y.x, y.y, y.z, z.x, z.y, z.z);
}

export const WOOD_GLSL = /* glsl */ `
// Ring coordinate (years) of a point q given in its log's frame; warp bends the rings.
float l_rings(vec3 q, float perM, float warp) {
  float r = length(q.yz);
  r += warp * (l_noise(vec3(q.x * 0.8, q.y * 2.4, q.z * 2.4)) + 0.4 * l_noise(vec3(q.x * 2.6, q.y * 8.0, q.z * 8.0) + 5.0));
  return r * perM;
}
// Latewood share of a ring position: slow darkening through the year, then a crisp start of the next one.
float l_latewood(float rc, float sharp) {
  float t = fract(rc);
  float fw = fwidth(rc);
  float lw = smoothstep(0.3, 0.97, t);
  lw = pow(lw, sharp);
  lw *= smoothstep(1.0, 1.0 - max(fw * 1.5, 0.03), t);
  return lw * (1.0 - smoothstep(0.25, 0.6, fw));
}
`;

const WALNUT = /* glsl */ `
vec3 q = uLog * (lp - uLogC);
float rc = l_rings(q, 52.0, 0.045);
float lw = l_latewood(rc, 1.4);
float fig = l_fbm3(lp * vec3(0.9, 0.9, 1.6) + 3.0);
float streak = l_noise(vec3(q.x * 0.3, q.y * 14.0, q.z * 14.0) + 11.0);
float fib = l_noise(vec3(q.x * 2.5, q.y * 190.0, q.z * 190.0)) * l_aa(190.0, lpx);
float poreN = l_noise(vec3(q.x * 26.0, q.y * 520.0, q.z * 520.0));
float pore = smoothstep(0.22, 0.48, poreN) * l_aa(520.0, lpx);
vec3 early = l_srgb(vec3(0.43, 0.3, 0.21));
vec3 late = l_srgb(vec3(0.17, 0.105, 0.07));
vec3 col = mix(early, late, lw);
// Broad figure: darker chocolate bands, some lighter golden ones, a hint of purple-grey, as walnut has.
col *= 0.78 + 0.44 * (0.5 + 0.5 * fig);
col = mix(col, col * vec3(1.22, 1.06, 0.86), smoothstep(0.05, 0.45, streak) * 0.55);
col = mix(col, col * vec3(0.55, 0.5, 0.5), smoothstep(-0.1, -0.45, streak) * 0.5);
col = mix(col, col * vec3(0.9, 0.88, 1.0), smoothstep(0.0, -0.4, fig) * 0.4);
col *= 1.0 + 0.1 * fib;
col *= 1.0 - 0.42 * pore;
float wet = l_wet(lp);
col *= mix(1.0, 0.6, wet);
l_col = col;
l_rough = mix(0.46, 0.08, wet);
l_ccr = mix(0.13, 0.04, wet);
l_h = -0.00045 * pore - 0.00012 * lw + 0.00008 * fib;
`;

const MAPLE = /* glsl */ `
vec3 q = uLog * (lp - uLogC);
float rc = l_rings(q, 46.0, 0.03);
float lw = l_latewood(rc, 2.2);
float endg = smoothstep(0.45, 0.95, abs(dot(ln, uAxis)));
float fig = l_fbm3(lp * 2.0 + 7.0);
float fib = l_noise(vec3(q.x * 3.0, q.y * 240.0, q.z * 240.0)) * l_aa(240.0, lpx);
// Curly figure: faint ripples across the grain that catch the light, as in fiddleback maple.
float curl = sin(q.x * 150.0 + 7.0 * l_noise(q * vec3(1.5, 5.0, 5.0))) * l_aa(25.0, lpx);
float flecks = smoothstep(0.35, 0.6, l_noise(vec3(q.x * 40.0, q.y * 700.0, q.z * 700.0))) * l_aa(700.0, lpx);
// Oiled maple ages to honey: warm, not the pale yellow of fresh wood.
vec3 early = l_srgb(vec3(0.78, 0.58, 0.37));
vec3 late = l_srgb(vec3(0.6, 0.4, 0.22));
vec3 col = mix(early, late, lw * 0.8);
col *= 0.9 + 0.2 * (0.5 + 0.5 * fig);
col *= 1.0 + 0.06 * fib + 0.015 * curl * (1.0 - endg);
col *= 1.0 - 0.18 * flecks;
// End grain soaks up more oil and shows the pores: darker and warmer.
col = mix(col, col * vec3(0.74, 0.62, 0.5), endg * (0.55 + 0.45 * smoothstep(0.2, 0.8, fract(rc))));
l_col = col;
l_rough = mix(0.4, 0.55, endg);
l_cc = mix(1.0, 0.6, endg);
l_h = 0.00008 * fib - 0.0002 * flecks - 0.00012 * lw + 0.00001 * curl;
`;

const WOOD_PARS = /* glsl */ `
uniform mat3 uLog;
uniform vec3 uLogC;
uniform vec3 uAxis;
${WET_GLSL}
${WOOD_GLSL}
`;

/** Outline of the maple ring (radius, height), bottom inside to top inside; rounded everywhere, so it shades smoothly. */
function ringProfile(): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [new THREE.Vector2(0.9, 0), new THREE.Vector2(0.97, 0)];
  const arc = (cx: number, cy: number, r: number, a0: number, a1: number, n: number) => {
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      pts.push(new THREE.Vector2(cx + r * Math.cos(a), cy + r * Math.sin(a)));
    }
  };
  arc(0.982, 0.018, 0.018, -Math.PI / 2, 0, 8);
  pts.push(new THREE.Vector2(1.0, 0.06));
  arc(0.976, 0.106, 0.024, 0, Math.PI / 2, 12);
  pts.push(new THREE.Vector2(0.962, 0.1302));
  arc(0.958, 0.12, 0.01, Math.PI / 2, Math.PI, 8);
  pts.push(new THREE.Vector2(0.948, 0.112));
  return pts;
}

export function buildWoodBase(ground: Ground): Base {
  const g = new THREE.Group();

  const maple = patchProcedural(new THREE.MeshPhysicalMaterial({ roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.32 }), {
    key: 'look-maple-v5',
    uniforms: {
      uLog: { value: logFrame(new THREE.Vector3(1, 0, 0.04)) },
      uLogC: { value: new THREE.Vector3(0.2, -4.0, -0.4) },
      uAxis: { value: new THREE.Vector3(1, 0, 0.04).normalize() },
      ...wetUniforms([]),
    },
    pars: WOOD_PARS,
    surface: MAPLE,
  });
  maple.envMapIntensity = 1.0;
  const ring = new THREE.Mesh(new THREE.LatheGeometry(ringProfile(), 256), maple);
  ring.castShadow = true;
  ring.receiveShadow = true;
  g.add(ring);

  const walnut = patchProcedural(new THREE.MeshPhysicalMaterial({ roughness: 0.46, clearcoat: 1, clearcoatRoughness: 0.13 }), {
    key: 'look-walnut-v3',
    uniforms: {
      uLog: { value: logFrame(new THREE.Vector3(1, 0.025, 0.09)) },
      uLogC: { value: new THREE.Vector3(-0.3, -0.42, 0.34) },
      uAxis: { value: new THREE.Vector3(1, 0.025, 0.09).normalize() },
      ...wetUniforms(ground.wet),
    },
    pars: WOOD_PARS,
    surface: WALNUT,
  });
  walnut.envMapIntensity = 2.4;
  const top = new THREE.Mesh(new THREE.CircleGeometry(0.9485, 256).rotateX(-Math.PI / 2).translate(0, TABLE.H + 0.0009, 0), walnut);
  top.receiveShadow = true;
  g.add(top);
  return { group: g, bottom: 0 };
}
