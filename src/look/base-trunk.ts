import * as THREE from 'three';
import { TABLE } from '../props';
import { Noise3, smoothstep } from './noise';
import { patchProcedural, WET_GLSL, wetUniforms } from './procedural';
import type { Base, Ground } from './types';

// The base "tree slice" (looks.ts): a thick slice of a log, sanded and oiled on top, with its growth rings,
// a couple of drying cracks, and the bark left on around the side.

const TOP = TABLE.H;
const BOTTOM = -0.1;

// The log is not quite round. Outer bark radius and bark thickness by angle around the center (atan2(z, x)).
const outerR = (a: number) =>
  1.0 + 0.017 * Math.sin(2 * a + 0.5) + 0.011 * Math.sin(3 * a + 2.1) + 0.006 * Math.sin(5 * a + 4.0) + 0.003 * Math.sin(9 * a + 1.0);
const barkT = (a: number) => 0.05 + 0.01 * Math.sin(4 * a + 1.0) + 0.006 * Math.sin(7 * a + 3.0);
const woodR = (a: number) => outerR(a) - barkT(a);

const SHAPE_GLSL = /* glsl */ `
float t_outer(float a) { return 1.0 + 0.017 * sin(2.0 * a + 0.5) + 0.011 * sin(3.0 * a + 2.1) + 0.006 * sin(5.0 * a + 4.0) + 0.003 * sin(9.0 * a + 1.0); }
float t_bark(float a) { return 0.05 + 0.01 * sin(4.0 * a + 1.0) + 0.006 * sin(7.0 * a + 3.0); }
`;

/** The sanded end grain: rings around an off-center pith, heartwood and sapwood, rays, two drying cracks. */
const END_GRAIN = /* glsl */ `
vec2 d = lp.xz - uPith;
float a = atan(lp.z, lp.x);
vec2 dir = vec2(cos(a), sin(a));
float edge = t_outer(a) - t_bark(a) - dot(uPith, dir);
float s = length(d) / edge;
float phi = atan(d.y, d.x);
vec3 cphi = vec3(cos(phi), sin(phi), 0.0);
// Rings get narrower toward the bark; each year a little uneven, and the whole pattern a little wavy.
float rc = 34.0 * pow(s, 1.18);
rc += 1.1 * l_noise(vec3(cphi.xy * 1.4, s * 2.5)) + 0.35 * l_noise(vec3(cphi.xy * 5.0, s * 9.0) + 3.0);
float yr = floor(rc);
float t = fract(rc);
float fw = fwidth(rc);
float lw = smoothstep(0.62, 0.96, t) * smoothstep(1.0, 1.0 - max(fw * 1.5, 0.03), t);
lw *= 0.75 + 0.5 * l_hash31(vec3(yr, 3.0, 1.0));
lw *= 1.0 - smoothstep(0.3, 0.7, fw);
// Oiled: honey sapwood round a warm brown heart, which fades into it over a few rings.
float heart = smoothstep(0.74, 0.5, s + 0.05 * l_noise(vec3(cphi.xy * 2.0, 1.0)));
vec3 sapE = l_srgb(vec3(0.82, 0.66, 0.46));
vec3 sapL = l_srgb(vec3(0.6, 0.43, 0.27));
vec3 hrtE = l_srgb(vec3(0.66, 0.45, 0.29));
vec3 hrtL = l_srgb(vec3(0.42, 0.26, 0.15));
vec3 col = mix(mix(sapE, sapL, lw), mix(hrtE, hrtL, lw), heart);
col *= 0.9 + 0.2 * (0.5 + 0.5 * l_fbm3(lp * 3.0 + 2.0));
// A faint darker band where the heartwood ends, and the pith.
col *= 1.0 - 0.1 * smoothstep(0.1, 0.0, abs(s - 0.62));
col = mix(col, l_srgb(vec3(0.35, 0.2, 0.11)), smoothstep(0.035, 0.012, s));
// Rays: faint light lines from the pith outward.
float ray = smoothstep(0.86, 1.0, l_noise(vec3(phi * 70.0, s * 3.0, 0.0)) + 0.6) * l_aa(70.0 / max(length(d), 0.05), lpx);
col *= 1.0 + 0.08 * ray;
// Pores show as tiny specks on end grain.
float pore = smoothstep(0.42, 0.62, l_noise(lp * 700.0)) * l_aa(700.0, lpx);
col *= 1.0 - 0.15 * pore;
// Cambium: a thin dark line where the wood meets the bark.
col = mix(col, l_srgb(vec3(0.42, 0.28, 0.16)), smoothstep(0.975, 0.995, s));
// Drying cracks: wedges from the edge inward, wider at the edge.
float crack = 0.0;
for (int i = 0; i < 3; i++) {
  float ca = i == 0 ? 0.55 : (i == 1 ? 2.75 : 4.4);
  float len = i == 2 ? 0.55 : 0.32;
  float dphi = abs(mod(phi - ca + 3.14159265 + 0.05 * l_noise(vec3(s * 7.0, float(i) * 3.1, 0.0)), 6.2831853) - 3.14159265);
  float w = 0.011 * pow(smoothstep(len, 1.0, s), 1.6);
  crack = max(crack, smoothstep(w, w * 0.35, dphi * length(d)) * step(0.0005, w));
}
float crackEdge = crack;
col *= 1.0 - 0.9 * crack;
float wet = l_wet(lp);
col *= mix(1.0, 0.8, wet);
l_col = col;
l_rough = mix(0.52, 0.1, wet);
l_cc = 1.0 - crack;
l_ccr = mix(0.3, 0.05, wet);
l_h = -0.0035 * crackEdge - 0.0001 * lw - 0.00015 * pore;
`;

const BARK = /* glsl */ `
float dsp = vBark.x;
float n1 = l_fbm3(lp * vec3(14.0, 5.0, 14.0));
vec3 col;
if (vBark.y > 0.5) {
  // The bark's cut edge on top: thin orange inner bark against the wood, dark cork outside.
  float k = dsp;
  col = mix(l_srgb(vec3(0.5, 0.33, 0.2)), l_srgb(vec3(0.22, 0.16, 0.11)), smoothstep(0.15, 0.4, k));
  col *= 0.85 + 0.3 * (0.5 + 0.5 * l_noise(lp * 90.0));
  l_rough = 0.85;
  l_h = 0.0006 * l_noise(lp * 200.0) * l_aa(200.0, lpx);
} else {
  // Grey-brown plates, worn paler on their ridges, split by deep dark fissures.
  vec3 plate = l_srgb(vec3(0.28, 0.23, 0.19)) * (0.85 + 0.3 * n1);
  vec3 plateHi = l_srgb(vec3(0.42, 0.37, 0.32));
  vec3 fiss = l_srgb(vec3(0.09, 0.06, 0.04));
  vec3 inner = l_srgb(vec3(0.27, 0.16, 0.09));
  col = mix(mix(fiss, inner, smoothstep(0.08, 0.35, dsp) * 0.7), plate, smoothstep(0.3, 0.65, dsp));
  col = mix(col, plateHi, smoothstep(0.78, 1.0, dsp) * (0.25 + 0.3 * (0.5 + 0.5 * n1)));
  // Long fibres down the plates, as bark has.
  float fibre = l_noise(lp * vec3(260.0, 12.0, 260.0)) * l_aa(260.0, lpx);
  col *= 1.0 + 0.22 * fibre * smoothstep(0.3, 0.7, dsp);
  // Lichen: pale grey-green blotches on the plates; moss low down on the shady side.
  float lich = smoothstep(0.32, 0.55, l_fbm3(lp * 8.0 + 4.0)) * smoothstep(0.5, 0.85, dsp);
  col = mix(col, l_srgb(vec3(0.56, 0.6, 0.47)), lich * 0.4);
  float moss = smoothstep(0.0, -0.08, lp.y + 0.05 * l_noise(lp * 6.0)) * smoothstep(-0.1, 0.35, l_noise(lp * 2.5 + 9.0));
  col = mix(col, l_srgb(vec3(0.28, 0.4, 0.11)) * (0.8 + 0.4 * n1), moss * 0.85 * smoothstep(0.2, 0.6, dsp));
  l_rough = 0.93;
  l_h = 0.0025 * l_noise(lp * vec3(150.0, 16.0, 150.0)) * l_aa(150.0, lpx) + 0.0008 * fibre;
}
l_col = col;
`;

function topGeometry(NR = 60, NS = 320): THREE.BufferGeometry {
  const pos: number[] = [0, TOP, 0];
  for (let i = 1; i <= NR; i++) {
    const f = i / NR;
    for (let j = 0; j < NS; j++) {
      const a = (j / NS) * Math.PI * 2;
      const r = woodR(a) * f;
      pos.push(Math.cos(a) * r, TOP, Math.sin(a) * r);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < NS; j++) idx.push(0, 1 + ((j + 1) % NS), 1 + j);
  for (let i = 1; i < NR; i++) {
    for (let j = 0; j < NS; j++) {
      const a = 1 + (i - 1) * NS + j;
      const b = 1 + (i - 1) * NS + ((j + 1) % NS);
      const c = 1 + i * NS + j;
      const d = 1 + i * NS + ((j + 1) % NS);
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  return g;
}

/**
 * The bark around the side: a ring of vertical plates split by deep fissures, plus its cut edge on top.
 * Each vertex carries aBark = (0 in a fissure .. 1 on a plate, 1 on the top edge) for the shader.
 */
function barkGeometry(NS = 1200, NY = 30): THREE.BufferGeometry {
  const n = new Noise3(5);
  const pos: number[] = [];
  const bark: number[] = [];
  const idx: number[] = [];
  const disp = (a: number, y: number) => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    const k = 19;
    const f = Math.abs(n.noise(c * k, y * 2.2, s * k) + 0.3 * n.noise(c * k * 2.3, y * 6, s * k * 2.3));
    const plate = smoothstep(0.02, 0.22, f);
    const lump = 0.5 + 0.5 * n.fbm(c * 3, y * 4, s * 3, 3);
    // Now and then a plate breaks across: a few short horizontal cracks, not a wall of blocks.
    const hcrack = smoothstep(0.07, 0.0, Math.abs(n.noise(c * 9 + 4, y * 11, s * 9))) * 0.35 * smoothstep(0.0, 0.3, n.noise(c * 4 + 8, y * 3, s * 4));
    const p = plate * (1 - hcrack);
    return { d: -0.016 + 0.016 * p + 0.008 * lump, p };
  };
  const topY = (a: number) => TOP - 0.003 - 0.007 * Math.max(0, n.noise(Math.cos(a) * 6, 2.5, Math.sin(a) * 6));
  const cols = NS + 1;
  // Side: rows from the bottom up to the bark's top edge.
  for (let k = 0; k <= NY; k++) {
    for (let j = 0; j <= NS; j++) {
      const a = (j / NS) * Math.PI * 2;
      const y = BOTTOM + (topY(a) - BOTTOM) * (k / NY);
      const { d, p } = disp(a, y);
      const r = outerR(a) + d;
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
      bark.push(p, 0);
    }
  }
  for (let k = 0; k < NY; k++) {
    for (let j = 0; j < NS; j++) {
      const a = k * cols + j;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  // Top edge: from the side's last row inward to the wood, in three steps so the cut can show its layers.
  const base = pos.length / 3;
  const steps = [0.0, 0.25, 0.55, 1.0];
  steps.forEach((f) => {
    for (let j = 0; j <= NS; j++) {
      const a = (j / NS) * Math.PI * 2;
      const y = topY(a);
      const { d } = disp(a, y);
      const rOut = outerR(a) + d;
      const rIn = woodR(a) - 0.002;
      const r = rOut + (rIn - rOut) * f;
      pos.push(Math.cos(a) * r, y + (f === 0 ? 0 : 0.0005), Math.sin(a) * r);
      bark.push(1 - f, 1);
    }
  });
  for (let s = 0; s < steps.length - 1; s++) {
    for (let j = 0; j < NS; j++) {
      const a = base + s * cols + j;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aBark', new THREE.Float32BufferAttribute(bark, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function buildTrunkBase(ground: Ground): Base {
  const g = new THREE.Group();
  const wood = patchProcedural(new THREE.MeshPhysicalMaterial({ roughness: 0.5, clearcoat: 0.45, clearcoatRoughness: 0.3 }), {
    key: 'look-trunk-top-v3',
    uniforms: { uPith: { value: new THREE.Vector2(0.07, -0.05) }, ...wetUniforms(ground.wet) },
    pars: `uniform vec2 uPith;\n${WET_GLSL}\n${SHAPE_GLSL}`,
    surface: END_GRAIN,
  });
  const top = new THREE.Mesh(topGeometry(), wood);
  top.receiveShadow = true;
  g.add(top);

  const barkMat = patchProcedural(new THREE.MeshStandardMaterial({ roughness: 0.92 }), {
    key: 'look-trunk-bark-v3',
    vertPars: 'attribute vec2 aBark;\nvarying vec2 vBark;',
    vert: 'vBark = aBark;',
    pars: 'varying vec2 vBark;',
    surface: BARK,
  });
  const barkMesh = new THREE.Mesh(barkGeometry(), barkMat);
  barkMesh.castShadow = true;
  barkMesh.receiveShadow = true;
  g.add(barkMesh);
  return { group: g, bottom: BOTTOM };
}
