import * as THREE from 'three';
import { mulberry32 } from '../rand';
import { contactShadowTexture } from '../textures';
import { blob, blur, canvas2d, mixHex, toTexture, vgradient, withAlpha } from './paint';
import { patchProcedural } from './procedural';
import type { Backdrop } from './types';

// The world around the diorama, "a table by a window": it stands on a light oak desk pushed against a wall with a big
// window. A sheer curtain on the left glows with daylight, a plant stands in the corner on the right, and outside is a
// bright garden. Only the desk is geometry; the wall and the view are paintings, already soft, the way a lens focused
// on the model would see them. Alex's pick from the look spike.

const WALL_Z = -3.0;
/** The painted wall, in world units on the plane z = WALL_Z. */
const WALL = { x0: -4.5, x1: 4.5, y0: -0.05, y1: 3.4 };
/** The window opening in that wall. */
const WIN = { x0: -1.85, x1: 1.85, y0: 0.36, y1: 3.1 };
/** The world outside, far behind the window. */
const VIEW_Z = -12;
const VIEW = { x0: -12, x1: 12, y0: -4, y1: 8 };

const OAK = /* glsl */ `
// A glued solid-oak desk top: long strips about 0.19 wide running left to right, no end joints,
// hairline glue lines. Each strip is a slightly different board: its own tone and figure.
float sz = (lp.z - 0.05) / 0.19;
float row = floor(sz);
float fz = fract(sz);
float glue = 1.0 - smoothstep(0.0, fwidth(sz) * 1.2 + 0.0035, min(fz, 1.0 - fz));
float h0 = l_hash31(vec3(row, 5.0, 9.0));
float h1 = l_hash31(vec3(row, 2.0, 4.0));
// Flat-sawn strips show long wavy bands, quarter-sawn ones straight stripes with ray flecks.
float quarter = step(0.62, h1);
float warp = l_fbm3(vec3(lp.x * 0.35, lp.z * 2.5, row * 0.7)) * (1.0 - 0.8 * quarter);
float bands = l_noise(vec3(lp.x * (0.5 + 0.6 * h0) + warp * 1.6, lp.z * 34.0 + warp * 6.0, row * 1.7));
float late = smoothstep(-0.05, 0.4, bands) * l_aa(34.0, lpx);
float g1 = l_noise(vec3(lp.x * 2.4, lp.z * 80.0, row * 7.0)) * l_aa(80.0, lpx);
float g2 = l_noise(vec3(lp.x * 6.0, lp.z * 220.0, row * 3.0)) * l_aa(220.0, lpx);
float pores = smoothstep(0.2, 0.55, l_noise(vec3(lp.x * 36.0, lp.z * 460.0, row))) * l_aa(460.0, lpx);
float fleck = quarter * smoothstep(0.55, 0.75, l_noise(vec3(lp.x * 26.0, lp.z * 90.0, row * 3.3))) * l_aa(90.0, lpx);
vec3 early = l_srgb(vec3(0.75, 0.56, 0.37));
vec3 lateC = l_srgb(vec3(0.59, 0.4, 0.24));
vec3 col = mix(early, lateC, 0.5 * late + 0.22 * h0);
col *= 0.9 + 0.16 * h1;
col *= 0.93 + 0.09 * g1 + 0.05 * g2;
col *= 1.0 - 0.13 * pores * (0.4 + late);
col = mix(col, l_srgb(vec3(0.86, 0.7, 0.5)), fleck * 0.35);
col *= 1.0 - 0.35 * glue;
// Near the wall the desk is far out of focus: no fine detail there.
float far = smoothstep(-1.0, -3.0, lp.z);
col = mix(col, l_srgb(vec3(0.68, 0.5, 0.33)), far * 0.3);
l_col = col;
l_rough = 0.48 + 0.08 * g2 - 0.06 * late - 0.08 * fleck;
l_h = (0.0007 * g1 + 0.0003 * g2 - 0.0005 * pores) * (1.0 - far) - 0.0012 * glue;
`;

/** A soft dark blob under the base, so it sits on the desk even where the sun's shadow misses. `tint` multiplies its brown. */
function contactShadow(tint: THREE.ColorRepresentation, opacity: number, size = 2.9): THREE.Mesh {
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: contactShadowTexture(), color: tint, transparent: true, opacity, depthWrite: false }),
  );
  blob.position.y = 0.002;
  blob.renderOrder = 1;
  return blob;
}

function buildDesk(): THREE.Mesh {
  const depth = 9;
  const geo = new THREE.PlaneGeometry(18, depth, 1, 1).rotateX(-Math.PI / 2).translate(0, 0, WALL_Z + depth / 2);
  const mat = patchProcedural(new THREE.MeshPhysicalMaterial({ roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.32 }), {
    key: 'look-oak-desk-v3',
    surface: OAK,
  });
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true;
  return m;
}

/** The wall with the window cut out (transparent), its white frame, the curtain and the plant. */
function paintWall(): HTMLCanvasElement {
  const W = 2048;
  const H = Math.round((W * (WALL.y1 - WALL.y0)) / (WALL.x1 - WALL.x0));
  const { c, ctx } = canvas2d(W, H);
  const s = W / (WALL.x1 - WALL.x0);
  const px = (x: number) => (x - WALL.x0) * s;
  const py = (y: number) => (WALL.y1 - y) * s;
  const rect = (x0: number, y0: number, x1: number, y1: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.fillRect(px(x0), py(y1), (x1 - x0) * s, (y1 - y0) * s);
  };
  const rnd = mulberry32(4242);

  // Warm plaster, lit from the left; a little darker down behind the desk.
  const gx = ctx.createLinearGradient(0, 0, W, 0);
  gx.addColorStop(0, '#f3e1c6');
  gx.addColorStop(0.5, '#e8d3b5');
  gx.addColorStop(1, '#d8bf9e');
  ctx.fillStyle = gx;
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 400; i++) {
    blob(ctx, rnd() * W, rnd() * H, (0.08 + rnd() * 0.35) * s, rnd() < 0.5 ? '#fff4e2' : '#c8a985', 0.07, 0);
  }
  const gv = ctx.createLinearGradient(0, py(0.5), 0, py(0));
  gv.addColorStop(0, 'rgba(110, 72, 40, 0)');
  gv.addColorStop(0.85, 'rgba(110, 72, 40, 0.16)');
  gv.addColorStop(1, 'rgba(70, 44, 24, 0.55)');
  ctx.fillStyle = gv;
  ctx.fillRect(0, py(0.5), W, py(0) - py(0.5) + 2);

  // Window: casing around the opening, then the opening itself cut out, then sashes and glazing bars.
  const trim = 0.13;
  rect(WIN.x0 - trim, WIN.y0 - 0.02, WIN.x1 + trim, WIN.y1 + trim, '#f4efe6');
  // The casing's inner edge in shade, its outer edge with a thin shadow line on the wall.
  ctx.strokeStyle = withAlpha('#7a6248', 0.35);
  ctx.lineWidth = 0.025 * s;
  ctx.strokeRect(px(WIN.x0 - trim), py(WIN.y1 + trim), (WIN.x1 - WIN.x0 + 2 * trim) * s, (WIN.y1 - WIN.y0 + trim + 0.02) * s);
  ctx.globalCompositeOperation = 'destination-out';
  rect(WIN.x0, WIN.y0, WIN.x1, WIN.y1, '#000');
  ctx.globalCompositeOperation = 'source-over';
  // Three sashes, each with a frame, and one glazing bar across the upper third.
  const sash = (WIN.x1 - WIN.x0) / 3;
  const bar = 0.1;
  for (let k = 0; k < 3; k++) {
    const x0 = WIN.x0 + k * sash;
    const x1 = x0 + sash;
    ctx.strokeStyle = '#c8b9a4';
    ctx.lineWidth = bar * s;
    ctx.strokeRect(px(x0 + bar / 2), py(WIN.y1 - bar / 2), (sash - bar) * s, (WIN.y1 - WIN.y0 - bar) * s);
    rect(x0, 1.02, x1, 1.02 + bar * 0.8, '#c8b9a4');
    rect((x0 + x1) / 2 - bar * 0.4, 1.02, (x0 + x1) / 2 + bar * 0.4, WIN.y1, '#c8b9a4');
  }
  // The side of each frame bar facing away from the light is a touch darker.
  ctx.fillStyle = withAlpha('#7d6448', 0.3);
  for (let k = 1; k < 3; k++) ctx.fillRect(px(WIN.x0 + k * sash + bar * 0.15), py(WIN.y1), bar * 0.45 * s, (WIN.y1 - WIN.y0) * s);
  // Sill: a deep white board with a bright top and a shadow under its nose.
  rect(WIN.x0 - trim - 0.06, WIN.y0 - 0.07, WIN.x1 + trim + 0.06, WIN.y0, '#fbf7f0');
  rect(WIN.x0 - trim - 0.06, WIN.y0 - 0.075, WIN.x1 + trim + 0.06, WIN.y0 - 0.06, '#d9ccba');
  const gs = ctx.createLinearGradient(0, py(WIN.y0 - 0.075), 0, py(WIN.y0 - 0.2));
  gs.addColorStop(0, 'rgba(90, 60, 30, 0.35)');
  gs.addColorStop(1, 'rgba(90, 60, 30, 0)');
  ctx.fillStyle = gs;
  ctx.fillRect(px(WIN.x0 - trim - 0.06), py(WIN.y0 - 0.075), (WIN.x1 - WIN.x0 + 2 * trim + 0.12) * s, 0.13 * s);

  // Sheer curtain on the left, gathered into soft, uneven folds; daylight shows through it.
  const cx0 = -2.4;
  const cx1 = -1.38;
  const strips = 160;
  for (let i = 0; i < strips; i++) {
    const t = i / (strips - 1);
    const x = cx0 + t * (cx1 - cx0);
    const ph = t * 19 + 1.3 * Math.sin(t * 7.1 + 0.4) + 0.6 * Math.sin(t * 13.7);
    const fold = 0.5 + 0.5 * Math.cos(ph);
    const edge = Math.min(1, (1 - t) * 5); // the inner edge thins out
    ctx.fillStyle = withAlpha(mixHex('#dccbb4', '#fffaf2', Math.pow(fold, 0.7)), (0.58 + 0.3 * fold) * (0.35 + 0.65 * edge));
    ctx.fillRect(px(x), 0, ((cx1 - cx0) / strips) * s + 1, H);
  }

  // A plant in a terracotta pot on the desk, right of the window.
  const potX = 1.6;
  ctx.fillStyle = '#b5704b';
  ctx.beginPath();
  ctx.moveTo(px(potX - 0.22), py(0.33));
  ctx.lineTo(px(potX + 0.22), py(0.33));
  ctx.lineTo(px(potX + 0.17), py(0.0));
  ctx.lineTo(px(potX - 0.17), py(0.0));
  ctx.closePath();
  ctx.fill();
  rect(potX - 0.24, 0.29, potX + 0.24, 0.36, '#c47d55');
  ctx.fillStyle = withAlpha('#5b331d', 0.35);
  ctx.fillRect(px(potX + 0.05), py(0.33), 0.16 * s, 0.33 * s);
  for (let i = 0; i < 46; i++) {
    const a = -Math.PI / 2 + (rnd() - 0.5) * 2.4;
    const len = 0.25 + rnd() * 0.6;
    const lx = potX + Math.cos(a) * len * 0.75;
    const ly = 0.36 + Math.max(0.02, -Math.sin(a)) * len;
    const r = (0.07 + rnd() * 0.07) * s;
    const backlit = lx < WIN.x1 + 0.05 && ly > WIN.y0;
    const leaf = backlit ? mixHex('#7fa04a', '#c6d777', rnd() * 0.6) : mixHex('#3f6a2c', '#6b9440', rnd());
    ctx.fillStyle = leaf;
    ctx.beginPath();
    ctx.ellipse(px(lx), py(ly), r, r * 0.62, a + Math.PI / 2 + (rnd() - 0.5) * 0.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Where the desk meets the wall: a soft dark line.
  const gd = ctx.createLinearGradient(0, py(0.06), 0, py(0));
  gd.addColorStop(0, 'rgba(60, 38, 20, 0)');
  gd.addColorStop(1, 'rgba(60, 38, 20, 0.55)');
  ctx.fillStyle = gd;
  ctx.fillRect(0, py(0.06), W, H - py(0.06));

  blur(c, 4);
  return c;
}

/** Outside: a bright sky and soft, sunlit trees, overexposed the way a window is in a photo of a room. */
function paintView(): HTMLCanvasElement {
  const W = 1024;
  const H = 512;
  const { c, ctx } = canvas2d(W, H);
  const rnd = mulberry32(99);
  const u = (x: number) => ((x - VIEW.x0) / (VIEW.x1 - VIEW.x0)) * W;
  const v = (y: number) => ((VIEW.y1 - y) / (VIEW.y1 - VIEW.y0)) * H;
  vgradient(ctx, [
    [0, '#d3e4f0'],
    [v(2.2) / H, '#eef0e2'],
    [v(1.2) / H, '#dfe8bd'],
    [v(-0.2) / H, '#9fbf70'],
    [1, '#7ea258'],
  ]);
  const greens = ['#8db35e', '#76a04c', '#a3c26f', '#6b9445', '#bcd28a', '#dfe3a8'];
  for (let i = 0; i < 260; i++) {
    const x = VIEW.x0 + rnd() * (VIEW.x1 - VIEW.x0);
    const top = 0.9 + 0.8 * Math.sin(x * 0.6 + 1.3) + 0.4 * Math.sin(x * 1.7);
    const y = VIEW.y0 + rnd() * (top - VIEW.y0);
    blob(ctx, u(x), v(y), (0.3 + rnd() * 0.8) * (H / (VIEW.y1 - VIEW.y0)), greens[Math.floor(rnd() * greens.length)], 0.5 + rnd() * 0.4, 0.2);
  }
  // Sun glare in the upper left of the view.
  blob(ctx, u(-6.5), v(4.2), H * 0.42, '#fffaf0', 0.45, 0.1);
  blur(c, 9);
  return c;
}

export function buildWindowBackdrop(): Backdrop {
  const g = new THREE.Group();

  const wallTex = toTexture(paintWall());
  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(WALL.x1 - WALL.x0, WALL.y1 - WALL.y0).translate((WALL.x0 + WALL.x1) / 2, (WALL.y0 + WALL.y1) / 2, WALL_Z),
    new THREE.MeshBasicMaterial({ map: wallTex, color: new THREE.Color(1.08, 1.08, 1.08), transparent: true, fog: false }),
  );
  // The view is drawn brighter than white, so the window glows (bloom) like real daylight does.
  const view = new THREE.Mesh(
    new THREE.PlaneGeometry(VIEW.x1 - VIEW.x0, VIEW.y1 - VIEW.y0).translate((VIEW.x0 + VIEW.x1) / 2, (VIEW.y0 + VIEW.y1) / 2, VIEW_Z),
    new THREE.MeshBasicMaterial({ map: toTexture(paintView()), color: new THREE.Color(1.07, 1.08, 1.04), fog: false }),
  );
  g.add(buildDesk(), view, wall, contactShadow('#6e4a2c', 0.9));
  return {
    group: g,
    background: new THREE.Color('#efe2cc'),
    hemi: { sky: '#fff4e6', ground: '#c8a27a', intensity: 0.62 },
    env: 0.4,
  };
}
