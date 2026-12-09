import * as THREE from 'three';
import { mulberry32 } from '../rand';
import { contactShadow } from './contact';
import { blob, blur, bokeh, canvas2d, mixHex, toTexture, vgradient } from './paint';
import { patchProcedural } from './procedural';
import type { Backdrop } from './types';

// The world "garden table" (looks.ts): the diorama stands on an old slatted garden table; behind it, a sunny garden
// far out of focus, as in a macro photo: soft greens, flower beds, the sun's bokeh through the leaves.

const TABLE_BACK = -2.3;
const CARD_Z = -8;
const CARD = { x0: -8, x1: 8, y0: -2.5, y1: 3.5 };

const TEAK = /* glsl */ `
float pitch = 0.5;
float sx = (lp.x + 0.25) / pitch;
float id = floor(sx);
float fx = fract(sx);
float fw = fwidth(sx);
float gapW = 0.07;
// Slats with slightly rounded edges and a dark gap between them.
float inSlat = smoothstep(gapW - fw, gapW + fw, fx) * smoothstep(1.0, 1.0 - fw * 1.5, fx);
float edge = 1.0 - smoothstep(0.0, 0.08, min(fx - gapW, 1.0 - fx));
float h0 = l_hash31(vec3(id, 1.0, 2.0));
float grain = l_noise(vec3(lp.x * 70.0, lp.z * 2.2, id * 7.0)) + 0.5 * l_noise(vec3(lp.x * 190.0, lp.z * 5.0, id * 3.0)) * l_aa(190.0, lpx);
float fib = l_noise(vec3(lp.x * 520.0, lp.z * 14.0, id)) * l_aa(520.0, lpx);
float stain = l_fbm3(vec3(lp.xz * 0.9, id * 0.37));
vec3 silver = l_srgb(vec3(0.66, 0.61, 0.54));
vec3 warm = l_srgb(vec3(0.62, 0.5, 0.39));
vec3 col = mix(silver, warm, 0.35 + 0.3 * h0 + 0.25 * stain);
col *= 0.86 + 0.18 * grain + 0.06 * fib;
col *= 1.0 - 0.18 * smoothstep(0.1, 0.5, -stain);
col *= 1.0 - 0.25 * edge;
// Specks of lichen, as on old garden wood.
float lich = smoothstep(0.55, 0.7, l_noise(vec3(lp.xz * 34.0, id))) * l_aa(34.0, lpx);
col = mix(col, l_srgb(vec3(0.72, 0.74, 0.58)), lich * 0.5);
col = mix(l_srgb(vec3(0.07, 0.065, 0.05)), col, inSlat);
// Far away the table melts into the out-of-focus garden: no fine detail, a little greener.
float far = smoothstep(-0.8, -2.3, lp.z);
col = mix(col, l_srgb(vec3(0.6, 0.58, 0.5)), far * 0.35);
l_col = col;
l_rough = 0.82;
l_h = (0.0012 * grain + 0.0004 * fib) * (1.0 - far) - 0.004 * (1.0 - inSlat) - 0.0015 * edge;
`;

function buildTable(): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(18, 11.3, 1, 1).rotateX(-Math.PI / 2).translate(0, 0, TABLE_BACK + 11.3 / 2);
  const mat = patchProcedural(new THREE.MeshStandardMaterial({ roughness: 0.82 }), { key: 'look-teak-v1', surface: TEAK });
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true;
  return m;
}

/** The garden behind, painted soft: foliage at quarter size, flowers at half, bokeh at full size. */
function paintGarden(): HTMLCanvasElement {
  const W = 2048;
  const H = 768;
  const rnd = mulberry32(808);
  const u = (x: number) => (x - CARD.x0) / (CARD.x1 - CARD.x0);
  const v = (y: number) => (CARD.y1 - y) / (CARD.y1 - CARD.y0);

  // Foliage: big soft masses, sunlit yellow-green up high, deep green low down, sky showing through at the top.
  const lo = canvas2d(W / 4, H / 4);
  vgradient(lo.ctx, [
    [0, '#fff4da'],
    [v(2.4), '#f4ebc0'],
    [v(1.5), '#c7d47c'],
    [v(0.7), '#86b052'],
    [v(0.0), '#5b8a38'],
    [v(-1.0), '#3f6a2a'],
    [1, '#355a24'],
  ]);
  const greens = ['#4f7d32', '#6a9a3c', '#86ad48', '#a8c35a', '#3d6828', '#c2cf6e', '#5c8a44'];
  for (let i = 0; i < 420; i++) {
    const x = CARD.x0 + rnd() * (CARD.x1 - CARD.x0);
    const y = CARD.y0 + rnd() * (CARD.y1 - CARD.y0 - 0.6);
    const lit = Math.min(1, Math.max(0, (y + 0.6) / 2.6));
    const base = greens[Math.floor(rnd() * greens.length)];
    const col = mixHex(base, '#d9dc84', lit * lit * 0.7 * rnd());
    blob(lo.ctx, u(x) * lo.c.width, v(y) * lo.c.height, (0.15 + rnd() * 0.5) * (lo.c.height / 6), col, 0.55 + rnd() * 0.4, 0.2);
  }
  // Gaps of bright sky between the leaves, up high.
  for (let i = 0; i < 70; i++) {
    const x = CARD.x0 + rnd() * (CARD.x1 - CARD.x0);
    const y = 1.2 + rnd() * 2.2;
    blob(lo.ctx, u(x) * lo.c.width, v(y) * lo.c.height, (0.08 + rnd() * 0.2) * (lo.c.height / 6), '#fff6dc', 0.5 + rnd() * 0.4, 0.3);
  }
  blur(lo.c, 5);

  // Flower beds: roses, hydrangeas, foxgloves; clustered, less blurred.
  const mid = canvas2d(W / 2, H / 2);
  mid.ctx.imageSmoothingQuality = 'high';
  mid.ctx.drawImage(lo.c, 0, 0, mid.c.width, mid.c.height);
  const beds = [
    { x: -6.2, y: -0.4, w: 1.6, cols: ['#f3a2b6', '#e97b9f', '#fbd0da'] },
    { x: -3.0, y: -0.1, w: 1.2, cols: ['#fff4e6', '#f6eedf', '#e8e1f2'] },
    { x: 0.6, y: 0.25, w: 1.5, cols: ['#c3aee6', '#a890d8', '#e4d8f5'] },
    { x: 3.6, y: -0.3, w: 1.6, cols: ['#f8a77e', '#f6c36a', '#fbd99a'] },
    { x: 6.4, y: 0.1, w: 1.3, cols: ['#f19ab0', '#fff2e8', '#f5c2cf'] },
    { x: -1.2, y: 0.9, w: 0.9, cols: ['#fbe7a0', '#f6d36a'] },
    { x: 4.8, y: 1.0, w: 0.8, cols: ['#f7b8c8', '#fbe3ea'] },
  ];
  for (const b of beds) {
    for (let i = 0; i < 70; i++) {
      const x = b.x + (rnd() - 0.5) * b.w * 2;
      const y = b.y + (rnd() - 0.5) * 0.7 - Math.abs(x - b.x) * 0.15;
      const r = (0.04 + rnd() * 0.08) * (mid.c.height / 6);
      blob(mid.ctx, u(x) * mid.c.width, v(y) * mid.c.height, r, b.cols[Math.floor(rnd() * b.cols.length)], 0.55 + rnd() * 0.4, 0.45);
    }
  }
  blur(mid.c, 3);

  // Sunlight: a warm glow up left and bokeh discs where light comes through the leaves.
  const full = canvas2d(W, H);
  full.ctx.imageSmoothingQuality = 'high';
  full.ctx.drawImage(mid.c, 0, 0, W, H);
  full.ctx.globalCompositeOperation = 'lighter';
  blob(full.ctx, u(-5.5) * W, v(2.6) * H, H * 0.9, '#ffe3a6', 0.35, 0.0);
  for (let i = 0; i < 150; i++) {
    const x = CARD.x0 + rnd() * (CARD.x1 - CARD.x0);
    const y = -0.4 + Math.pow(rnd(), 0.7) * 3.4;
    const sunward = Math.max(0, 1 - Math.abs(x + 4) / 9);
    if (rnd() > 0.35 + 0.65 * sunward) continue;
    const r = (0.04 + rnd() * rnd() * 0.14) * (H / 6);
    bokeh(full.ctx, u(x) * W, v(y) * H, r, rnd() < 0.7 ? '#fff1cf' : '#f4f7c8', 0.1 + rnd() * 0.22);
  }
  full.ctx.globalCompositeOperation = 'source-over';
  blur(full.c, 1);
  return full.c;
}

function buildCard(): THREE.Mesh {
  const tex = toTexture(paintGarden());
  const geo = new THREE.PlaneGeometry(CARD.x1 - CARD.x0, CARD.y1 - CARD.y0).translate(0, (CARD.y0 + CARD.y1) / 2, CARD_Z);
  const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.15, 1.15, 1.15), fog: false });
  return new THREE.Mesh(geo, mat);
}

export function buildGardenBackdrop(): Backdrop {
  const g = new THREE.Group();
  g.add(buildTable(), buildCard(), contactShadow('#8a8478', 0.9));
  return {
    group: g,
    background: new THREE.Color('#e9e3b8'),
    hemi: { sky: '#fff2da', ground: '#93a060', intensity: 0.62 },
    env: 0.34,
  };
}
