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

/** Dark soft blob for the contact shadow under the base. */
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
