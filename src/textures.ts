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

/** The painting hidden under the grime: a smiling sun over green hills. */
export function muralTexture(): THREE.Texture {
  const W = 1024;
  const H = 560;
  const { c, ctx } = makeCanvas(W, H);
  const rnd = mulberry32(7);

  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#79bfee');
  sky.addColorStop(0.6, '#b6dff6');
  sky.addColorStop(1, '#d9effa');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  const cloud = (x: number, y: number, s: number) => {
    ctx.fillStyle = '#ffffff';
    const puffs: Array<[number, number, number]> = [[0, 0, 1], [0.9, -0.3, 0.85], [1.75, 0, 0.9], [0.85, 0.25, 0.75]];
    for (const [dx, dy, r] of puffs) {
      ctx.beginPath();
      ctx.arc(x + dx * s, y + dy * s, r * s, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  cloud(110, 165, 34);
  cloud(790, 130, 30);
  cloud(905, 270, 22);

  const sx = W * 0.5;
  const sy = H * 0.38;
  const R = 92;
  ctx.fillStyle = '#ffc534';
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const len = i % 2 ? 58 : 96;
    const w = 0.085;
    ctx.beginPath();
    ctx.moveTo(sx + Math.cos(a - w) * (R + 10), sy + Math.sin(a - w) * (R + 10));
    ctx.lineTo(sx + Math.cos(a) * (R + len), sy + Math.sin(a) * (R + len));
    ctx.lineTo(sx + Math.cos(a + w) * (R + 10), sy + Math.sin(a + w) * (R + 10));
    ctx.closePath();
    ctx.fill();
  }
  const disc = ctx.createRadialGradient(sx - 22, sy - 26, 8, sx, sy, R);
  disc.addColorStop(0, '#ffe98a');
  disc.addColorStop(1, '#ffc22a');
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.arc(sx, sy, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ee9d1e';
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.strokeStyle = '#6e4319';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(sx - 32, sy - 6, 14, Math.PI * 1.1, Math.PI * 1.9);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(sx + 32, sy - 6, 14, Math.PI * 1.1, Math.PI * 1.9);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(sx, sy + 12, 34, Math.PI * 0.15, Math.PI * 0.85);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 118, 104, 0.55)';
  for (const dx of [-56, 56]) {
    ctx.beginPath();
    ctx.arc(sx + dx, sy + 22, 15, 0, Math.PI * 2);
    ctx.fill();
  }

  const hill = (color: string, y0: number, amp: number, phase: number) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 8) ctx.lineTo(x, y0 - amp * Math.sin((x / W) * Math.PI * 1.6 + phase));
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
  };
  hill('#a2d466', H * 0.7, 46, 0.3);
  hill('#7cc04a', H * 0.79, 38, 2.2);
  hill('#5ea53a', H * 0.89, 26, 4.0);

  // Brush grain: thousands of short translucent strokes.
  for (let i = 0; i < 9000; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const l = 4 + rnd() * 14;
    const a = (rnd() - 0.5) * 0.6;
    ctx.strokeStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.045)';
    ctx.lineWidth = 1 + rnd() * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  return colorTexture(c);
}

/**
 * Dirt mask for the wall's front face. White = dirty, black = clean.
 * The canvas reads like the wall seen from the front: top row = top of the wall.
 */
export function dirtMaskTexture(): THREE.Texture {
  const W = 1024;
  const H = 512;
  const { c, ctx } = makeCanvas(W, H);
  const rnd = mulberry32(11);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);

  // The clean stripe the water has just cut, with ragged edges.
  ctx.filter = 'blur(2px)';
  ctx.fillStyle = '#000';
  ctx.beginPath();
  const x0 = W * 0.17;
  const x1 = W * 0.93;
  const top = (x: number) => H * 0.31 + Math.sin(x * 0.013) * 9 + (rnd() - 0.5) * 14;
  const bot = (x: number) => H * 0.63 + Math.sin(x * 0.011 + 1.3) * 10 + (rnd() - 0.5) * 14;
  ctx.moveTo(x0 + (rnd() - 0.5) * 20, top(x0));
  for (let x = x0; x <= x1; x += 10) ctx.lineTo(x, top(x));
  for (let y = H * 0.33; y <= H * 0.62; y += 10) ctx.lineTo(x1 + Math.sin(y * 0.08) * 10 + (rnd() - 0.5) * 10, y);
  for (let x = x1; x >= x0; x -= 10) ctx.lineTo(x, bot(x));
  for (let y = H * 0.62; y >= H * 0.33; y -= 10) ctx.lineTo(x0 + (rnd() - 0.5) * 26, y);
  ctx.closePath();
  ctx.fill();

  // Clean trails where water ran down from the stripe.
  ctx.filter = 'blur(1.5px)';
  ctx.strokeStyle = '#000';
  ctx.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const x = W * (0.6 + rnd() * 0.32);
    const y0 = H * 0.6;
    const len = 40 + rnd() * 190;
    ctx.lineWidth = 3 + rnd() * 8;
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.lineTo(x + (rnd() - 0.5) * 6, y0 + len);
    ctx.stroke();
  }

  // Half-washed speckles around the stripe edges.
  ctx.filter = 'blur(3px)';
  for (let i = 0; i < 140; i++) {
    const x = x0 + rnd() * (x1 - x0);
    const y = rnd() < 0.5 ? H * (0.27 + rnd() * 0.06) : H * (0.62 + rnd() * 0.07);
    const r = 3 + rnd() * 10;
    ctx.fillStyle = `rgba(0,0,0,${0.25 + rnd() * 0.5})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.filter = 'none';
  return dataTexture(c);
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
