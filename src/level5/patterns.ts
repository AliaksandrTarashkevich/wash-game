import * as THREE from 'three';
import { mulberry32 } from '../rand';
import { UNWRAP, type DishShape, type Profile } from './shapes';

/**
 * The patterns painted on the dishes, under the dirt: what washing uncovers. Painted on a canvas laid out as the dish's
 * unwrap (shapes.ts UNWRAP: the front and back discs, a handle's strip), so the dish's `uv` reads it. All drawn here,
 * in code: blue flowers round the plate's rim, stripes on the bowl, dots on the mug, a red enamel pan with a wooden
 * handle, and on the big plate a little picture to find under the gravy.
 *
 * Motifs are drawn in meters on the dish: `onDish` sets the canvas up so a unit is a meter on the dish's surface at a
 * point (across: round the axis; up: out toward the rim), so a flower stays round wherever the unwrap stretches.
 */

type Face = 'front' | 'back';
type Ctx = CanvasRenderingContext2D;

/** A point of a face's run of the profile at `rho` (0 middle, 1 rim): its radius and height. */
export function runPoint(p: Profile, face: Face, rho: number): [number, number] {
  const target = face === 'front' ? rho * p.front : p.s[p.s.length - 1] - rho * p.back;
  const s = p.s;
  let i = 1;
  while (i < s.length - 1 && s[i] < target) i++;
  const t = (target - s[i - 1]) / (s[i] - s[i - 1] || 1);
  const a = p.points[i - 1];
  const b = p.points[i];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** The rho at which a face's run first reaches radius `r` going out from the middle. */
export function rhoAt(p: Profile, face: Face, r: number): number {
  let lo = 0;
  let hi = 1;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (runPoint(p, face, mid)[0] < r) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Sets the canvas (laid out in unwrap units, v up) to a face's disc: a unit is the disc's radius, angles as on the dish seen from that side. */
function onDisc(ctx: Ctx, face: Face): void {
  const d = UNWRAP[face];
  ctx.translate(d.c[0], d.c[1]);
  ctx.scale(face === 'front' ? d.r : -d.r, d.r);
}

/** Runs `draw` with the canvas set to meters on the dish at (rho, theta) of a face: x round the axis, y out to the rim. */
function onDish(ctx: Ctx, p: Profile, face: Face, rho: number, theta: number, draw: () => void): void {
  const run = face === 'front' ? p.front : p.back;
  const r = Math.max(runPoint(p, face, rho)[0], 1e-4);
  ctx.save();
  onDisc(ctx, face);
  ctx.translate(rho * Math.cos(theta), rho * Math.sin(theta));
  ctx.rotate(theta - Math.PI / 2);
  // Across: theta's step is 1/r per meter, and a unit of rho there spans rho·dθ; out: 1/run per meter.
  ctx.scale(rho > 1e-3 ? rho / r : 1 / run, 1 / run);
  draw();
  ctx.restore();
}

/** Fills a face's disc from rho a to rho b with a color (a ring, or a disc if a is 0). */
function ring(ctx: Ctx, face: Face, a: number, b: number, color: string): void {
  ctx.save();
  onDisc(ctx, face);
  ctx.beginPath();
  ctx.arc(0, 0, b, 0, Math.PI * 2);
  if (a > 0) ctx.arc(0, 0, a, 0, Math.PI * 2, true);
  ctx.fillStyle = color;
  ctx.fill('evenodd');
  ctx.restore();
}

/** A flower of `petals` round petals, `size` m across, with a dot in the middle. */
function flower(ctx: Ctx, size: number, petals: number, petal: string, middle: string, turn = 0): void {
  const pr = size * 0.24;
  ctx.fillStyle = petal;
  for (let i = 0; i < petals; i++) {
    const a = turn + (i * Math.PI * 2) / petals;
    ctx.beginPath();
    ctx.ellipse(Math.cos(a) * size * 0.27, Math.sin(a) * size * 0.27, pr * 1.15, pr * 0.8, a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = middle;
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.13, 0, Math.PI * 2);
  ctx.fill();
}

/** A leaf `len` m long pointing along +y from the origin. */
function leaf(ctx: Ctx, len: number, color: string, turn: number): void {
  ctx.save();
  ctx.rotate(turn);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.38, len * 0.5, 0, len);
  ctx.quadraticCurveTo(-len * 0.38, len * 0.5, 0, 0);
  ctx.fill();
  ctx.restore();
}

/** The unglazed foot ring under a dish: a band of bare clay where it stood in the kiln. */
function foot(ctx: Ctx, p: Profile, footR: number, width: number): void {
  const a = rhoAt(p, 'back', footR - width / 2);
  const b = rhoAt(p, 'back', footR + width / 2);
  ring(ctx, 'back', a, b, '#e2d6c0');
}

/** A small potter's mark in the middle of a dish's back: a blue sprig. */
function mark(ctx: Ctx, p: Profile): void {
  onDish(ctx, p, 'back', 0.001, Math.PI / 2, () => {
    ctx.strokeStyle = '#3f63a8';
    ctx.lineWidth = 0.004;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -0.03);
    ctx.quadraticCurveTo(0.008, 0, 0, 0.03);
    ctx.stroke();
    for (const [y, s] of [[-0.012, 1], [0.0, -1], [0.012, 1]] as const) {
      ctx.save();
      ctx.translate(0, y);
      leaf(ctx, 0.014, '#3f63a8', s * 1.0);
      ctx.restore();
    }
  });
}

const PORCELAIN = '#f5f2ea';
const COBALT = '#2b4f9e';

function paintPlate(ctx: Ctx, p: Profile): void {
  ring(ctx, 'front', 0, 1.04, PORCELAIN);
  ring(ctx, 'back', 0, 1.04, PORCELAIN);
  // A cobalt line round the rim, a fine one where the well ends, and a ring of flowers and leaves between.
  ring(ctx, 'front', 0.965, 1.04, COBALT);
  ring(ctx, 'back', 0.975, 1.04, COBALT);
  const well = rhoAt(p, 'front', 0.24);
  ring(ctx, 'front', well - 0.006, well + 0.002, '#4c6fb5');
  const mid = rhoAt(p, 'front', 0.33);
  const n = 14;
  for (let i = 0; i < n; i++) {
    const th = (i * Math.PI * 2) / n;
    onDish(ctx, p, 'front', mid, th, () => {
      leaf(ctx, 0.04, '#6c8fc8', 1.9);
      leaf(ctx, 0.034, '#6c8fc8', -1.7);
      flower(ctx, i % 2 ? 0.052 : 0.064, 5, COBALT, '#e9d27a', th);
    });
    onDish(ctx, p, 'front', mid, th + Math.PI / n, () => {
      ctx.fillStyle = '#4c6fb5';
      for (const x of [-0.012, 0, 0.012]) {
        ctx.beginPath();
        ctx.arc(x, (x === 0 ? 0.008 : 0) - 0.004, 0.0045, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }
  foot(ctx, p, 0.229, 0.03);
  mark(ctx, p);
}

function paintBowl(ctx: Ctx, p: Profile): void {
  const cream = '#f2e8d4';
  ring(ctx, 'front', 0, 1.04, cream);
  ring(ctx, 'back', 0, 1.04, cream);
  // Inside: a blue line under the rim. Outside: two stripes under the rim and a soft wide band lower down.
  ring(ctx, 'front', 0.9, 0.925, '#3d64ad');
  ring(ctx, 'front', 0.975, 1.04, '#3d64ad');
  ring(ctx, 'back', 0.975, 1.04, '#3d64ad');
  ring(ctx, 'back', 0.88, 0.915, '#3d64ad');
  ring(ctx, 'back', 0.84, 0.855, '#3d64ad');
  ring(ctx, 'back', 0.5, 0.74, '#9db7de');
  ring(ctx, 'back', 0.5, 0.515, '#3d64ad');
  ring(ctx, 'back', 0.725, 0.74, '#3d64ad');
  foot(ctx, p, 0.117, 0.025);
  mark(ctx, p);
}

function paintMug(ctx: Ctx, p: Profile, strip: THREE.Box2 | null): void {
  const glaze = '#5f87b8';
  ring(ctx, 'front', 0, 1.04, '#f7f4ee');
  ring(ctx, 'back', 0, 1.04, glaze);
  // The outside's bottom and the rim stay white; white dots all over the blue between.
  const bottom = rhoAt(p, 'back', 0.15);
  ring(ctx, 'back', 0, bottom, '#f7f4ee');
  ring(ctx, 'back', 0.985, 1.04, '#f7f4ee');
  ring(ctx, 'front', 0.985, 1.04, '#f7f4ee');
  const rows = 9;
  for (let j = 0; j < rows; j++) {
    const rho = bottom + ((j + 0.7) / (rows + 0.4)) * (0.97 - bottom);
    const n = 16;
    for (let i = 0; i < n; i++) {
      const th = ((i + (j % 2) * 0.5) * Math.PI * 2) / n;
      onDish(ctx, p, 'back', rho, th, () => {
        ctx.fillStyle = '#f7f4ee';
        ctx.beginPath();
        ctx.arc(0, 0, 0.011, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }
  if (strip) {
    ctx.fillStyle = glaze;
    ctx.fillRect(strip.min.x - 0.01, strip.min.y - 0.01, strip.max.x - strip.min.x + 0.02, strip.max.y - strip.min.y + 0.02);
  }
  foot(ctx, p, 0.137, 0.022);
}

function paintSaucer(ctx: Ctx, p: Profile): void {
  ring(ctx, 'front', 0, 1.04, PORCELAIN);
  ring(ctx, 'back', 0, 1.04, PORCELAIN);
  ring(ctx, 'front', 0.96, 1.04, COBALT);
  ring(ctx, 'back', 0.975, 1.04, COBALT);
  // The ring the cup stands in, and a ring of dots on the rim.
  const cup = rhoAt(p, 'front', 0.14);
  ring(ctx, 'front', cup - 0.008, cup + 0.008, '#4c6fb5');
  const dots = rhoAt(p, 'front', 0.24);
  for (let i = 0; i < 24; i++) {
    onDish(ctx, p, 'front', dots, (i * Math.PI * 2) / 24, () => {
      ctx.fillStyle = i % 2 ? '#4c6fb5' : COBALT;
      ctx.beginPath();
      ctx.arc(0, 0, i % 2 ? 0.007 : 0.011, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  foot(ctx, p, 0.12, 0.024);
  mark(ctx, p);
}

function paintPan(ctx: Ctx, p: Profile, strip: THREE.Box2 | null, rand: () => number): void {
  const inside = '#efe4cc';
  ring(ctx, 'front', 0, 1.04, inside);
  ring(ctx, 'back', 0, 1.04, '#b3412e');
  // Enamel: the inside cream with dark specks, the outside red, a black rim; the bottom outside bare dark steel.
  ctx.save();
  onDisc(ctx, 'front');
  for (let i = 0; i < 900; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 0.97;
    ctx.fillStyle = rand() < 0.5 ? '#5c5247' : '#8a7d6c';
    ctx.beginPath();
    ctx.arc(r * Math.cos(a), r * Math.sin(a), 0.007 + rand() * 0.008, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ring(ctx, 'front', 0.955, 1.04, '#262421');
  ring(ctx, 'back', 0.94, 1.04, '#262421');
  ring(ctx, 'back', 0, rhoAt(p, 'back', 0.19), '#4a4744');
  ring(ctx, 'back', rhoAt(p, 'back', 0.19), rhoAt(p, 'back', 0.2), '#2f2c2a');
  if (strip) {
    // The handle: oiled wood, its grain along it.
    const { min, max } = strip;
    const w = max.x - min.x;
    const h = max.y - min.y;
    ctx.fillStyle = '#9a6a3a';
    ctx.fillRect(min.x - 0.01, min.y - 0.01, w + 0.02, h + 0.02);
    for (let i = 0; i < 70; i++) {
      const y = min.y + rand() * h;
      ctx.strokeStyle = rand() < 0.5 ? 'rgba(92,56,26,0.55)' : 'rgba(190,140,90,0.35)';
      ctx.lineWidth = 0.002 + rand() * 0.003;
      ctx.beginPath();
      ctx.moveTo(min.x - 0.01, y);
      const wave = (rand() - 0.5) * 0.006;
      ctx.bezierCurveTo(min.x + w * 0.3, y + wave, min.x + w * 0.7, y - wave, max.x + 0.01, y + wave * 0.5);
      ctx.stroke();
    }
  }
}

/** The surprise on the big plate: a little pink pig in a meadow under the sun, ringed in gold. Drawn in meters on its flat well. */
function pigPicture(ctx: Ctx): void {
  const R = 0.25;
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.clip();
  // Sky, sun, hills.
  const sky = ctx.createLinearGradient(0, -R, 0, R);
  sky.addColorStop(0, '#cfe3f2');
  sky.addColorStop(1, '#eef5fa');
  ctx.fillStyle = sky;
  ctx.fillRect(-R, -R, 2 * R, 2 * R);
  ctx.fillStyle = '#f4cf5a';
  ctx.beginPath();
  ctx.arc(0.12, 0.13, 0.045, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#f4cf5a';
  ctx.lineWidth = 0.008;
  ctx.lineCap = 'round';
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI * 2) / 10;
    ctx.beginPath();
    ctx.moveTo(0.12 + Math.cos(a) * 0.058, 0.13 + Math.sin(a) * 0.058);
    ctx.lineTo(0.12 + Math.cos(a) * 0.075, 0.13 + Math.sin(a) * 0.075);
    ctx.stroke();
  }
  ctx.fillStyle = '#9cc77a';
  ctx.beginPath();
  ctx.ellipse(-0.12, -0.06, 0.26, 0.11, 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#7fb35e';
  ctx.beginPath();
  ctx.ellipse(0.1, -0.13, 0.3, 0.13, -0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(-R, -R, 2 * R, 0.1);
  // Meadow flowers.
  const dots: [number, number, string][] = [
    [-0.17, -0.12, '#f3f0e8'], [-0.08, -0.17, '#f2b6c6'], [0.15, -0.16, '#f3f0e8'], [0.19, -0.08, '#f2b6c6'],
    [-0.2, -0.02, '#f2b6c6'], [0.03, -0.2, '#f3f0e8'], [-0.12, -0.2, '#f3f0e8'],
  ];
  for (const [x, y, c] of dots) {
    ctx.save();
    ctx.translate(x, y);
    flower(ctx, 0.026, 5, c, '#f0c94d');
    ctx.restore();
  }
  // The pig: a round pink body, a head with ears and a snout, four short legs and a curly tail.
  const pink = '#f0a7b6';
  const dark = '#d27f93';
  ctx.fillStyle = dark;
  for (const x of [-0.065, -0.03, 0.03, 0.06]) {
    ctx.beginPath();
    ctx.ellipse(x, -0.085, 0.013, 0.03, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = pink;
  ctx.beginPath();
  ctx.ellipse(0, -0.04, 0.1, 0.068, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = dark;
  ctx.lineWidth = 0.005;
  ctx.beginPath();
  ctx.moveTo(-0.1, -0.03);
  ctx.bezierCurveTo(-0.13, -0.01, -0.14, -0.05, -0.12, -0.055);
  ctx.bezierCurveTo(-0.105, -0.06, -0.11, -0.035, -0.125, -0.035);
  ctx.stroke();
  ctx.fillStyle = pink;
  ctx.beginPath();
  ctx.arc(0.085, 0.0, 0.055, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = dark;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0.085 + s * 0.022, 0.04);
    ctx.lineTo(0.085 + s * 0.045, 0.075);
    ctx.lineTo(0.085 + s * 0.008, 0.052);
    ctx.fill();
  }
  ctx.fillStyle = '#f6c0cb';
  ctx.beginPath();
  ctx.ellipse(0.122, -0.008, 0.024, 0.019, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = dark;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(0.122 + s * 0.008, -0.008, 0.0045, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#3a2a2e';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(0.085 + s * 0.02, 0.018, 0.006, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = '#3a2a2e';
  ctx.lineWidth = 0.003;
  ctx.beginPath();
  ctx.arc(0.098, -0.02, 0.016, Math.PI * 1.15, Math.PI * 1.75);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = '#c9a54c';
  ctx.lineWidth = 0.008;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.stroke();
}

function paintBigPlate(ctx: Ctx, p: Profile): void {
  ring(ctx, 'front', 0, 1.04, PORCELAIN);
  ring(ctx, 'back', 0, 1.04, PORCELAIN);
  ring(ctx, 'front', 0.97, 1.04, '#c9a54c');
  ring(ctx, 'back', 0.98, 1.04, '#c9a54c');
  // A garland round the rim: pink and blue flowers among leaves.
  const mid = rhoAt(p, 'front', 0.4);
  const n = 18;
  for (let i = 0; i < n; i++) {
    const th = (i * Math.PI * 2) / n;
    onDish(ctx, p, 'front', mid, th, () => {
      leaf(ctx, 0.045, '#7ba363', 1.75);
      leaf(ctx, 0.04, '#7ba363', -1.6);
      leaf(ctx, 0.03, '#94b97a', 0.4);
      flower(ctx, 0.058, 5, i % 2 ? '#e99ab0' : '#6f93cf', '#f0d470', th * 2);
    });
  }
  // The picture in the well.
  ctx.save();
  onDisc(ctx, 'front');
  ctx.scale(1 / p.front, 1 / p.front);
  pigPicture(ctx);
  ctx.restore();
  foot(ctx, p, 0.281, 0.032);
  mark(ctx, p);
}

/** A handle's strip in unwrap units, from its UVs (null: no handle). */
function stripOf(shape: DishShape): THREE.Box2 | null {
  if (!shape.handle) return null;
  const uv = shape.handle.getAttribute('uv');
  const box = new THREE.Box2();
  for (let i = 0; i < uv.count; i++) box.expandByPoint(new THREE.Vector2(uv.getX(i), uv.getY(i)));
  return box;
}

/** Paints a dish's pattern into a canvas `size` pixels square, laid out as its unwrap. */
export function paintDish(shape: DishShape, size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  // Unwrap units, v up (the texture's flipY puts the canvas's top at v = 1).
  ctx.setTransform(size, 0, 0, -size, 0, size);
  const p = shape.profile;
  ctx.fillStyle = PORCELAIN;
  ctx.fillRect(0, 0, 1, 1);
  const strip = stripOf(shape);
  const rand = mulberry32(17);
  switch (shape.spec.id) {
    case 'plate':
      paintPlate(ctx, p);
      break;
    case 'bowl':
      paintBowl(ctx, p);
      break;
    case 'mug':
      paintMug(ctx, p, strip);
      break;
    case 'saucer':
      paintSaucer(ctx, p);
      break;
    case 'pan':
      paintPan(ctx, p, strip, rand);
      break;
    case 'bigPlate':
      paintBigPlate(ctx, p);
      break;
  }
  return canvas;
}

/** A dish's pattern as a texture for its material's map. */
export function dishTexture(shape: DishShape, size: number, anisotropy: number): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(paintDish(shape, size));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}
