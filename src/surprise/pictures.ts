import * as THREE from 'three';

/**
 * The surprises' pictures, drawn in code on a canvas when a level builds (no image files): a cat sitting in a lit
 * window, a house number on an enamel plate, a painted heart. Each is RGBA with a clear background, its top the
 * decal's up.
 */

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) throw new Error('no 2D canvas for a surprise picture');
  return [c, g];
}

function texture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * A cat sitting on the sill, looking out: a dark silhouette against the warm light behind it, its eyes the light
 * itself. 256 × 320, the cat standing on the bottom edge.
 */
export function catPicture(): THREE.CanvasTexture {
  const W = 256;
  const H = 320;
  const [c, g] = canvas(W, H);
  g.fillStyle = '#1d1613';
  // Body: a pear, wide haunches on the sill, the chest narrowing up to the neck.
  g.beginPath();
  g.moveTo(128, 318);
  g.bezierCurveTo(60, 318, 34, 292, 40, 246);
  g.bezierCurveTo(46, 196, 74, 170, 92, 138);
  g.lineTo(164, 138);
  g.bezierCurveTo(182, 170, 210, 196, 216, 246);
  g.bezierCurveTo(222, 292, 196, 318, 128, 318);
  g.fill();
  // Head, a little wider than tall, and its ears.
  g.beginPath();
  g.ellipse(128, 112, 58, 50, 0, 0, Math.PI * 2);
  g.fill();
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(128 + s * 18, 70);
    g.quadraticCurveTo(128 + s * 52, 28, 128 + s * 62, 14);
    g.quadraticCurveTo(128 + s * 66, 60, 128 + s * 56, 96);
    g.closePath();
    g.fill();
  }
  // The tail curls round the front paws, to one side.
  g.strokeStyle = '#1d1613';
  g.lineCap = 'round';
  g.lineWidth = 20;
  g.beginPath();
  g.moveTo(196, 300);
  g.bezierCurveTo(250, 290, 248, 236, 226, 214);
  g.stroke();
  // The eyes let the window's light through: almonds, a little slanted.
  g.globalCompositeOperation = 'destination-out';
  for (const s of [-1, 1]) {
    g.beginPath();
    g.ellipse(128 + s * 24, 110, 13, 8, s * 0.25, 0, Math.PI * 2);
    g.fill();
  }
  // Slit pupils back in.
  g.globalCompositeOperation = 'source-over';
  for (const s of [-1, 1]) {
    g.beginPath();
    g.ellipse(128 + s * 24, 110, 2.6, 7.5, 0, 0, Math.PI * 2);
    g.fill();
  }
  return texture(c);
}

/** A house number on a blue enamel plate with a white rim, as on old houses. 256 × 200. */
export function numberPlatePicture(n: number): THREE.CanvasTexture {
  const W = 256;
  const H = 200;
  const [c, g] = canvas(W, H);
  const plate = (inset: number, fill: string | CanvasGradient) => {
    g.beginPath();
    g.ellipse(W / 2, H / 2, W / 2 - inset, H / 2 - inset, 0, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
  };
  plate(2, '#f3efe4');
  plate(14, '#1f4f9a');
  // A soft shine on the enamel, top left.
  const shine = g.createRadialGradient(W * 0.36, H * 0.3, 4, W * 0.36, H * 0.3, W * 0.42);
  shine.addColorStop(0, 'rgba(255,255,255,0.22)');
  shine.addColorStop(1, 'rgba(255,255,255,0)');
  plate(14, shine);
  // The number, white.
  g.fillStyle = '#f7f4ec';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 132px Georgia, "Times New Roman", serif';
  g.fillText(String(n), W / 2, H / 2 + 6);
  return texture(c);
}

/** A heart painted on in a few brush strokes: warm red, a lighter stroke along its top. 256 × 240. */
export function heartPicture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 240);
  const heart = () => {
    g.beginPath();
    g.moveTo(128, 62);
    g.bezierCurveTo(108, 18, 10, 20, 16, 92);
    g.bezierCurveTo(22, 150, 98, 190, 128, 226);
    g.bezierCurveTo(158, 190, 234, 150, 240, 92);
    g.bezierCurveTo(246, 20, 148, 18, 128, 62);
    g.closePath();
  };
  heart();
  g.fillStyle = '#d8324a';
  g.fill();
  // Brush texture: a few darker and lighter strokes inside, clipped to the heart.
  g.save();
  heart();
  g.clip();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 26; i++) {
    g.strokeStyle = rnd() < 0.5 ? 'rgba(150,20,40,0.18)' : 'rgba(255,120,130,0.16)';
    g.lineWidth = 6 + rnd() * 10;
    g.lineCap = 'round';
    g.beginPath();
    const y = 30 + rnd() * 190;
    g.moveTo(10 + rnd() * 60, y);
    g.quadraticCurveTo(128, y + (rnd() - 0.5) * 30, 190 + rnd() * 60, y + (rnd() - 0.5) * 20);
    g.stroke();
  }
  g.restore();
  // A highlight stroke along the upper left lobe.
  g.strokeStyle = 'rgba(255,214,214,0.85)';
  g.lineWidth = 9;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(56, 92);
  g.quadraticCurveTo(58, 50, 96, 48);
  g.stroke();
  return texture(c);
}
