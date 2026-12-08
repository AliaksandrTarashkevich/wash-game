import * as THREE from 'three';
import { mulberry32 } from './rand';

function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  return { c, ctx };
}

function colorTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function dataTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** Cream-to-peach backdrop, like a photo studio sweep. */
export function backdropTexture(): THREE.Texture {
  const { c, ctx } = makeCanvas(8, 512);
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#f8d6b8');
  g.addColorStop(0.55, '#f3ba92');
  g.addColorStop(1, '#ea9f74');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 8, 512);
  return colorTexture(c);
}

const loader = new THREE.TextureLoader();

/**
 * One of the game's image files from public/textures/. Color art is sRGB; tiles repeat.
 * The texture is returned at once and fills in when the file arrives.
 */
export function loadTexture(name: string, opts: { tile?: boolean; color?: boolean } = {}): THREE.Texture {
  const t = loader.load(`${import.meta.env.BASE_URL}textures/${name}`);
  t.colorSpace = opts.color === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opts.tile) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  return t;
}

/** Moss mask for the wall's front face: thick along the top and the base, patches elsewhere. */
export function mossMaskTexture(): THREE.Texture {
  const W = 1024;
  const H = 512;
  const { c, ctx } = makeCanvas(W, H);
  const rnd = mulberry32(23);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const blob = (x: number, y: number, r: number, a: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  for (let i = 0; i < 160; i++) blob(rnd() * W, rnd() * H * 0.16, 20 + rnd() * 50, 0.5 + rnd() * 0.5);
  for (let i = 0; i < 40; i++) blob(rnd() * W, H * (0.16 + rnd() * 0.25), 8 + rnd() * 26, 0.25 + rnd() * 0.35);
  for (let i = 0; i < 120; i++) blob(rnd() * W, H * (0.84 + rnd() * 0.16), 18 + rnd() * 45, 0.5 + rnd() * 0.5);
  for (let i = 0; i < 25; i++) blob(rnd() * W * 0.22, rnd() * H, 12 + rnd() * 30, 0.3 + rnd() * 0.35);
  return dataTexture(c);
}

/** Wet patch on the turntable top: white = wet. UVs follow THREE.CircleGeometry. */
export function wetMaskTexture(radius: number, spots: Array<{ x: number; z: number; r: number }>): THREE.Texture {
  const S = 512;
  const { c, ctx } = makeCanvas(S, S);
  const rnd = mulberry32(5);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, S, S);
  ctx.filter = 'blur(6px)';
  for (const s of spots) {
    // Circle UV: u = (x/r + 1)/2, v = (-z/r + 1)/2 after rotating the disc flat. Canvas y is flipped.
    const u = (s.x / radius + 1) / 2;
    const v = (-s.z / radius + 1) / 2;
    const cx = u * S;
    const cy = (1 - v) * S;
    const rr = (s.r / (2 * radius)) * S;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const k = 0.75 + rnd() * 0.45;
      const px = cx + Math.cos(a) * rr * k * 1.5;
      const py = cy + Math.sin(a) * rr * k;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.filter = 'none';
  return dataTexture(c);
}

/** Wood with long grain lines running along the canvas width. */
export function woodTexture(base: string, dark: string, light: string, seed: number, lines = 220): THREE.Texture {
  const W = 1024;
  const H = 1024;
  const { c, ctx } = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < lines; i++) {
    const y0 = rnd() * H;
    const amp = 2 + rnd() * 6;
    const freq = 0.002 + rnd() * 0.006;
    const ph = rnd() * 10;
    ctx.strokeStyle = rnd() < 0.6 ? dark : light;
    ctx.globalAlpha = 0.08 + rnd() * 0.22;
    ctx.lineWidth = 0.6 + rnd() * 3.2;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 16) {
      const y = y0 + Math.sin(x * freq + ph) * amp;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const t = colorTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Soft round dot for mist and spray sprites. */
export function softDotTexture(): THREE.Texture {
  const S = 64;
  const { c, ctx } = makeCanvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return colorTexture(c);
}

/** Dark soft blob for the contact shadow under the turntable. */
export function contactShadowTexture(): THREE.Texture {
  const S = 256;
  const { c, ctx } = makeCanvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.18, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(90,40,20,0.55)');
  g.addColorStop(0.6, 'rgba(90,40,20,0.22)');
  g.addColorStop(1, 'rgba(90,40,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return colorTexture(c);
}
