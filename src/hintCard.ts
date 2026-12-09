import * as THREE from 'three';
import { ICON, ICONS } from './hud';
import { Hints, ICON_LOOP, hintSegments, hintsMode, iconPose, type HintChange, type HintIcon, type HintId, type HintInput, type HintText, type HintView, type IconPose } from './hints';

const FONT = 'ui-rounded, "Arial Rounded MT Bold", "SF Pro Rounded", system-ui, sans-serif';
const INK = '#6b4630';
/** The water blue of the fingertips, the pressed button and the ripple. */
const BLUE = '#2f7fc4';
const GREEN = '#39b36b';
/** Key caps as in the line of keys: white, with a darker lip along the bottom. */
const CAP = { fill: '#ffffff', lip: '#ead6c0', pressed: '#d9ecf8' };
/** The drop of the V key takes one of these with each press: another water each time. */
const TINTS = ['#3d9ad6', '#2bb3a3', '#5b7fe0', '#7cc9ee', '#1f6fb2', '#45c4d9'];

/**
 * The card, in CSS px: where it sits above the nozzle bar (on the shelf, above the call to action), its padding, the
 * picture's box, the gap to the words, and their lines. Keep in step with CSS below.
 */
const CARD = {
  bottom: { play: 124, shelf: 90 },
  pad: { left: 10, right: 22, y: 10 },
  icon: { w: 76, h: 60, radius: 16, fill: '#e8f2f9' },
  gap: 14,
  radius: 22,
  title: { font: 17, line: 22 },
  detail: { font: 14, line: 24, alpha: 0.85 },
  key: { min: 22, h: 22, padX: 6, margin: 1, radius: 6, font: 12, lip: 2 },
};
/** Seconds the card takes to fade in or out (CSS transition). */
const FADE = 0.35;
/** With reduced motion the picture holds still at this share of its loop: the key down, the fingers on their way. */
const STILL: Record<HintIcon, number> = { click: 0.3, swipe: 0.3, tilt: 0.2, keyV: 0.3, key2: 0.3, wasd: 0.12, point: 0.5, foam: 0.66 };

// The card's own styles, kept here rather than in index.html so this file is the whole of it. Colors and fonts follow
// the rest of the HUD (index.html's --ink and --round).
const CSS = `
.hint-card {
  position: fixed; left: 50%; bottom: ${CARD.bottom.play}px; display: flex; align-items: center; gap: ${CARD.gap}px;
  padding: ${CARD.pad.y}px ${CARD.pad.right}px ${CARD.pad.y}px ${CARD.pad.left}px; border-radius: ${CARD.radius}px;
  background: rgba(255, 248, 238, 0.95); box-shadow: 0 6px 18px rgba(120, 60, 30, 0.18); color: var(--ink);
  font-family: var(--round); white-space: nowrap; pointer-events: none; user-select: none;
  opacity: 0; visibility: hidden; transform: translate(-50%, 10px);
  transition: opacity ${FADE}s ease-out, transform ${FADE}s ease-out, visibility ${FADE}s;
}
.hint-card.on { opacity: 1; visibility: visible; transform: translate(-50%, 0); }
body.shelf .hint-card { bottom: ${CARD.bottom.shelf}px; }
/* While a hint shows, the line of keys at the bottom left steps aside: one hint at a time, and the card never covers it. */
body.hint-on #keys { opacity: 0; visibility: hidden; }
.hint-card canvas {
  display: block; flex: none; width: ${CARD.icon.w}px; height: ${CARD.icon.h}px; border-radius: ${CARD.icon.radius}px;
  background: ${CARD.icon.fill};
}
.hint-card .title { font: 700 ${CARD.title.font}px/${CARD.title.line}px var(--round); }
.hint-card .detail { font: 600 ${CARD.detail.font}px/${CARD.detail.line}px var(--round); opacity: ${CARD.detail.alpha}; }
.hint-card kbd {
  display: inline-grid; place-items: center; min-width: ${CARD.key.min}px; height: ${CARD.key.h}px; box-sizing: border-box;
  padding: 0 ${CARD.key.padX}px; margin: 0 ${CARD.key.margin}px; border-radius: ${CARD.key.radius}px; background: ${CAP.fill};
  box-shadow: inset 0 -${CARD.key.lip}px 0 ${CAP.lip}, 0 1px 2px rgba(120, 60, 30, 0.2); font: 700 ${CARD.key.font}px/1 var(--round);
  vertical-align: 1px;
}
@media (prefers-reduced-motion: reduce) { .hint-card { transition: opacity 0.2s, visibility 0.2s; transform: translate(-50%, 0); } }
`;

/** A rounded box. */
function box(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** A key cap `p` of the way pressed (0–1): its top sinks and its lip thins. Icon px, top left at (x, y). */
function keyCap(ctx: CanvasRenderingContext2D, label: string, x: number, y: number, w: number, h: number, p: number, font: number): void {
  const sink = 2.5 * p;
  const lip = 4 - 2.8 * p;
  ctx.save();
  ctx.shadowColor = 'rgba(120, 60, 30, 0.25)';
  ctx.shadowBlur = 3;
  ctx.shadowOffsetY = 2 * (1 - p);
  ctx.fillStyle = p > 0.5 ? CAP.pressed : CAP.fill;
  box(ctx, x, y + sink, w, h, h * 0.24);
  ctx.fill();
  ctx.restore();
  ctx.save();
  box(ctx, x, y + sink, w, h, h * 0.24);
  ctx.clip();
  ctx.fillStyle = CAP.lip;
  ctx.fillRect(x, y + sink + h - lip, w, lip);
  ctx.restore();
  ctx.fillStyle = INK;
  ctx.font = `800 ${font}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + sink + (h - lip) / 2 + 1);
}

/** A trackpad with two fingertips on it, and a soft trail behind each where it moves. */
function trackpad(ctx: CanvasRenderingContext2D, f: NonNullable<IconPose['fingers']>): void {
  const cx = 38;
  const cy = 30;
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  box(ctx, cx - 23, cy - 16, 46, 32, 7);
  ctx.fill();
  ctx.stroke();
  // Which way the fingers go: chevrons outside the pad, toward the way they move.
  const sideways = Math.abs(f.va[0]) + Math.abs(f.vb[0]) >= Math.abs(f.va[1]) + Math.abs(f.vb[1]);
  ctx.strokeStyle = INK;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (sideways) {
    for (const d of [-1, 1]) {
      const x = cx + d * 31;
      ctx.moveTo(x - d * 2.5, cy - 4.5);
      ctx.lineTo(x + d * 1.5, cy);
      ctx.lineTo(x - d * 2.5, cy + 4.5);
    }
  } else {
    for (const d of [-1, 1]) {
      const y = cy + d * 21.5;
      ctx.moveTo(cx - 4.5, y - d * 2.5);
      ctx.lineTo(cx, y + d * 1.5);
      ctx.lineTo(cx + 4.5, y - d * 2.5);
    }
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  for (const [p, v] of [
    [f.a, f.va],
    [f.b, f.vb],
  ] as const) {
    const x = cx + p[0];
    const y = cy + p[1];
    const speed = Math.hypot(v[0], v[1]);
    if (speed > 0.05) {
      ctx.strokeStyle = BLUE;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - v[0] * 9, y - v[1] * 9);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = BLUE;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/** A mouse whose left button presses, with little rays off it as it clicks. */
function mouse(ctx: CanvasRenderingContext2D, press: number): void {
  ctx.save();
  ctx.translate(0, press);
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = INK;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.fillStyle = '#ffffff';
  box(ctx, 25, 8, 26, 44, 13);
  ctx.fill();
  if (press > 0) {
    ctx.save();
    box(ctx, 25, 8, 26, 44, 13);
    ctx.clip();
    ctx.globalAlpha = press;
    ctx.fillStyle = BLUE;
    ctx.fillRect(25, 8, 13, 17);
    ctx.restore();
  }
  box(ctx, 25, 8, 26, 44, 13);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(38, 8);
  ctx.lineTo(38, 25);
  ctx.moveTo(25, 25);
  ctx.lineTo(51, 25);
  ctx.stroke();
  ctx.restore();
  if (press <= 0.2) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, (press - 0.2) / 0.5);
  ctx.strokeStyle = BLUE;
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const [x0, y0, x1, y1] of [
    [20, 13, 13, 9],
    [24, 7, 21, 1.5],
    [19, 20, 12, 20],
  ]) {
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  }
  ctx.stroke();
  ctx.restore();
}

/** A water drop in one of the tints, bouncing a little as the key goes down. */
function drop(ctx: CanvasRenderingContext2D, tint: number, press: number): void {
  ctx.save();
  ctx.translate(59, 44);
  ctx.scale(1 - 0.06 * press, 1 + 0.1 * press);
  ctx.translate(-59, -44);
  ctx.beginPath();
  ctx.moveTo(59, 13);
  ctx.bezierCurveTo(62, 20, 68, 26, 68, 34);
  ctx.arc(59, 34, 9, 0, Math.PI);
  ctx.bezierCurveTo(50, 26, 56, 20, 59, 13);
  ctx.closePath();
  ctx.fillStyle = TINTS[((tint % TINTS.length) + TINTS.length) % TINTS.length];
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.beginPath();
  ctx.ellipse(55.2, 33.5, 2, 3.6, -0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** A little model on its round base, and the pointer coming in to click it, with a ripple where it clicks. */
function pointer(ctx: CanvasRenderingContext2D, p: NonNullable<IconPose['pointer']>): void {
  ctx.save();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = INK;
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#e8d4bc';
  ctx.beginPath();
  ctx.ellipse(30, 43, 18, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff8ee';
  ctx.fillRect(21, 28, 18, 14);
  ctx.strokeRect(21, 28, 18, 14);
  ctx.fillStyle = '#e07a5f';
  ctx.beginPath();
  ctx.moveTo(18.5, 29);
  ctx.lineTo(30, 18);
  ctx.lineTo(41.5, 29);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#8a5a3c';
  ctx.fillRect(27.5, 34, 5, 8);
  const tip = { x: THREE.MathUtils.lerp(64, 35, p.in), y: THREE.MathUtils.lerp(58, 32, p.in) };
  if (p.ripple !== null) {
    ctx.strokeStyle = BLUE;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.9 * (1 - p.ripple);
    ctx.beginPath();
    ctx.arc(35, 32, 3 + 12 * p.ripple, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.translate(tip.x, tip.y);
  ctx.scale(1 - 0.12 * p.press, 1 - 0.12 * p.press);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 16);
  ctx.lineTo(4.2, 12.2);
  ctx.lineTo(7.2, 18.6);
  ctx.lineTo(10, 17.4);
  ctx.lineTo(7, 11.2);
  ctx.lineTo(12.4, 11);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** The soap hint's patch (icon px), its colours, and its foam: bubbles across and down it (0–1) and how big (icon px). */
const PATCH = { x: 9, y: 14, w: 58, h: 32, r: 8, dirty: '#8a6a4a', speck: '#6f5139', clean: '#f4c7a1', bubble: '#bcd7ea' };
const BUBBLES: [number, number, number][] = [
  [0.08, 0.3, 5],
  [0.12, 0.75, 6],
  [0.22, 0.45, 5.5],
  [0.3, 0.15, 4.5],
  [0.34, 0.8, 5],
  [0.42, 0.42, 6.5],
  [0.5, 0.12, 4],
  [0.55, 0.72, 5.5],
  [0.64, 0.35, 5],
  [0.7, 0.85, 4.5],
  [0.76, 0.18, 5.5],
  [0.84, 0.55, 6],
  [0.92, 0.25, 4.5],
  [0.94, 0.8, 5],
];

/** A dirty patch: foam spreads over it from the left, then the water rinses foam and dirt off together. */
function foam(ctx: CanvasRenderingContext2D, f: NonNullable<IconPose['foam']>): void {
  const P = PATCH;
  const rx = P.x + P.w * f.rinse;
  ctx.save();
  ctx.globalAlpha = f.show;
  ctx.save();
  box(ctx, P.x, P.y, P.w, P.h, P.r);
  ctx.clip();
  ctx.fillStyle = P.dirty;
  ctx.fillRect(P.x, P.y, P.w, P.h);
  ctx.fillStyle = P.speck;
  for (const [bx, by, br] of BUBBLES) {
    ctx.beginPath();
    ctx.arc(P.x + (1 - bx) * P.w, P.y + (1 - by) * P.h, br * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = P.clean;
  ctx.fillRect(P.x, P.y, rx - P.x, P.h);
  // Each bubble pops in as the foam passes it, and is gone where the water has been.
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = P.bubble;
  ctx.lineWidth = 1.2;
  for (const [bx, by, br] of BUBBLES) {
    const x = P.x + bx * P.w;
    const grow = Math.min(1, Math.max(0, (f.soap * 1.1 - bx) / 0.1));
    if (grow <= 0 || x < rx) continue;
    ctx.beginPath();
    ctx.arc(x, P.y + by * P.h, br * grow, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  // The water at the rinse's front: a wavy band, and a few drops thrown ahead of it.
  if (f.rinse > 0 && f.rinse < 1) {
    ctx.fillStyle = BLUE;
    ctx.globalAlpha = 0.85 * f.show;
    ctx.beginPath();
    ctx.moveTo(rx - 5, P.y);
    for (let y = 0; y <= P.h; y += 4) ctx.lineTo(rx + 1.5 * Math.sin(y * 0.5 + f.rinse * 20), P.y + y);
    ctx.lineTo(rx - 5, P.y + P.h);
    ctx.closePath();
    ctx.fill();
    for (const [dx, dy] of [
      [5, 8],
      [8, 19],
      [4.5, 27],
    ]) {
      ctx.beginPath();
      ctx.arc(rx + dx, P.y + dy, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = f.show;
  }
  ctx.restore();
  box(ctx, P.x, P.y, P.w, P.h, P.r);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  // Clean: a little glint.
  if (f.rinse >= 1) {
    ctx.translate(P.x + P.w - 11, P.y + 9);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const r = i % 2 === 0 ? 5 : 1.4;
      ctx.lineTo(r * Math.sin(a), -r * Math.cos(a));
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** A green tick in a circle, popping in: the player did what the hint said. `age` in seconds. */
function tick(ctx: CanvasRenderingContext2D, age: number): void {
  const k = Math.min(1, age / 0.3);
  const scale = k < 0.6 ? 0.6 + (0.5 * k) / 0.6 : 1.1 - (0.1 * (k - 0.6)) / 0.4;
  ctx.save();
  ctx.translate(38, 30);
  ctx.scale(scale, scale);
  ctx.fillStyle = GREEN;
  ctx.beginPath();
  ctx.arc(0, 0, 17, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-8, 0.5);
  ctx.lineTo(-2, 6.5);
  ctx.lineTo(9, -6);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws a hint's picture into a box of CARD.icon's size (icon px) with its top left at (x, y), `s` canvas px per icon
 * px: the icon `t` seconds into its animation, or the tick `got` seconds after the player followed it.
 */
export function drawIcon(ctx: CanvasRenderingContext2D, icon: HintIcon, t: number, got: number | null, x: number, y: number, s: number, sheet: HTMLImageElement | null): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  box(ctx, 0, 0, CARD.icon.w, CARD.icon.h, CARD.icon.radius);
  ctx.clip();
  if (got !== null) {
    tick(ctx, got);
    ctx.restore();
    return;
  }
  const pose = iconPose(icon, t);
  switch (icon) {
    case 'swipe':
    case 'tilt':
      trackpad(ctx, pose.fingers!);
      break;
    case 'click':
      mouse(ctx, pose.press ?? 0);
      break;
    case 'keyV':
      keyCap(ctx, 'V', 7, 13, 34, 34, pose.keys![0], 18);
      drop(ctx, pose.tint ?? 0, pose.keys![0]);
      break;
    case 'key2':
      keyCap(ctx, '2', 7, 13, 34, 34, pose.keys![0], 18);
      // The fan's own icon, as on the nozzle bar.
      if (sheet?.complete && sheet.naturalWidth > 0) {
        const c = ICONS.cell;
        ctx.drawImage(sheet, (ICON.fan % ICONS.cols) * c, Math.floor(ICON.fan / ICONS.cols) * c, c, c, 41, 12, 34, 34);
      }
      break;
    case 'wasd': {
      const keys = pose.keys!;
      const at: [string, number, number][] = [
        ['W', 28, 8],
        ['A', 5, 32],
        ['S', 28, 32],
        ['D', 51, 32],
      ];
      at.forEach(([label, kx, ky], i) => keyCap(ctx, label, kx, ky, 20, 20, keys[i], 11));
      break;
    }
    case 'point':
      pointer(ctx, pose.pointer!);
      break;
    case 'foam':
      foam(ctx, pose.foam!);
      break;
  }
  ctx.restore();
}

/** The width of a hint's line, key caps and all, in CSS px. */
function detailWidth(ctx: CanvasRenderingContext2D, detail: string): number {
  return hintSegments(detail).reduce((w, seg) => w + segmentWidth(ctx, seg), 0);
}
function segmentWidth(ctx: CanvasRenderingContext2D, seg: { text: string; key: boolean }): number {
  const k = CARD.key;
  if (!seg.key) {
    ctx.font = `600 ${CARD.detail.font}px ${FONT}`;
    return ctx.measureText(seg.text).width;
  }
  ctx.font = `700 ${k.font}px ${FONT}`;
  return Math.max(k.min, ctx.measureText(seg.text).width + 2 * k.padX) + 2 * k.margin;
}

/**
 * The hint card over the game: a small animated picture and two lines of words, low in the middle, above the nozzle
 * bar (on the shelf, above the call to action). It never takes a click. The picture is drawn on a little canvas while
 * the card shows; drawInto paints the same card into screenshots.
 */
export class HintCard {
  private readonly root: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly titleEl: HTMLDivElement;
  private readonly detailEl: HTMLDivElement;
  private readonly sheet = new Image();
  private text: HintText | null = null;
  private on = false;
  /** When the picture's animation started (ms), and when the player followed the hint (ms), if they did. */
  private start = 0;
  private gotAt: number | null = null;
  /** A moment held still, for frames (seconds into the animation); null runs it. */
  private held: number | null = null;
  private raf = 0;
  /** Until when the picture moves after the card starts to fade out (ms). */
  private fadeEnd = 0;
  private readonly still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor() {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.append(style);
    this.root = document.createElement('div');
    this.root.className = 'hint-card';
    this.root.setAttribute('role', 'status');
    this.root.setAttribute('aria-live', 'polite');
    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    const words = document.createElement('div');
    this.titleEl = document.createElement('div');
    this.titleEl.className = 'title';
    this.detailEl = document.createElement('div');
    this.detailEl.className = 'detail';
    words.append(this.titleEl, this.detailEl);
    this.root.append(this.canvas, words);
    this.sheet.src = ICONS.url;
    document.body.append(this.root);
  }

  /** The hint on the card, if it shows. */
  get shown(): HintText | null {
    return this.on ? this.text : null;
  }

  /** Puts a hint on the card and fades it in. */
  show(text: HintText): void {
    this.text = text;
    this.titleEl.textContent = text.title;
    this.detailEl.replaceChildren(
      ...hintSegments(text.detail).map((seg) => {
        if (!seg.key) return document.createTextNode(seg.text);
        const kbd = document.createElement('kbd');
        kbd.textContent = seg.text;
        return kbd;
      }),
    );
    this.on = true;
    this.gotAt = null;
    this.start = performance.now();
    this.root.classList.add('on');
    document.body.classList.add('hint-on');
    this.animate();
  }

  /** The player did what it says: a tick takes the picture's place. */
  got(): void {
    if (!this.on) return;
    this.gotAt = performance.now();
    if (this.still) this.paint(this.gotAt);
  }

  /** Fades the card out; the picture moves on until it has. */
  hide(): void {
    if (!this.on) return;
    this.on = false;
    this.fadeEnd = performance.now() + FADE * 1000;
    this.root.classList.remove('on');
    document.body.classList.remove('hint-on');
  }

  /** Holds the picture at `t` seconds into its animation (null: lets it run), for frames. */
  hold(t: number | null): void {
    this.held = t;
    this.paint(performance.now());
  }

  /** Seconds since the player followed the hint (null: not yet); with reduced motion the tick shows full size at once. */
  private gotAge(now: number): number | null {
    if (this.gotAt === null) return null;
    return this.still ? 1 : (now - this.gotAt) / 1000;
  }

  /** Seconds into the picture's animation. */
  private get time(): number {
    if (this.held !== null) return this.held;
    if (this.still && this.text) return STILL[this.text.icon] * ICON_LOOP[this.text.icon];
    return (performance.now() - this.start) / 1000;
  }

  /** Draws the picture every frame while the card shows or fades; with reduced motion, once. */
  private animate(): void {
    cancelAnimationFrame(this.raf);
    this.paint(performance.now());
    if (this.still) return;
    const frame = (now: number) => {
      this.paint(now);
      if (this.on || now < this.fadeEnd) this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  /** Draws the picture on the card's own canvas, sharp at the screen's pixel ratio. */
  private paint(now: number): void {
    if (!this.text) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const w = Math.round(CARD.icon.w * dpr);
    const h = Math.round(CARD.icon.h * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    drawIcon(ctx, this.text.icon, this.time, this.gotAge(now), 0, 0, dpr, this.sheet);
  }

  /** Paints the card, if it shows, into a 2D canvas over the game view, `s` canvas px per CSS px (for screenshots). */
  drawInto(ctx: CanvasRenderingContext2D, s: number): void {
    if (!this.on || !this.text) return;
    const { w, h } = this.size(ctx, this.text);
    const bottom = document.body.classList.contains('shelf') ? CARD.bottom.shelf : CARD.bottom.play;
    this.drawAt(ctx, s, this.text, ctx.canvas.width / 2 - (w * s) / 2, ctx.canvas.height - (bottom + h) * s);
  }

  /**
   * The card on its own, `t` seconds into its picture's animation, `s` px per CSS px, with room round it for its shadow:
   * a PNG data URL (dev helper, for frames of the animation). Null when no hint is on the card.
   */
  alone(t: number, s = 2): string | null {
    if (!this.text) return null;
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    const { w, h } = this.size(ctx, this.text);
    const m = 24;
    c.width = Math.ceil((w + 2 * m) * s);
    c.height = Math.ceil((h + 2 * m) * s);
    const held = this.held;
    this.held = t;
    this.drawAt(ctx, s, this.text, m * s, (m - 4) * s);
    this.held = held;
    return c.toDataURL('image/png');
  }

  /** The card's size for a hint, in CSS px. */
  private size(ctx: CanvasRenderingContext2D, text: HintText): { w: number; h: number } {
    ctx.save();
    ctx.font = `700 ${CARD.title.font}px ${FONT}`;
    const titleW = ctx.measureText(text.title).width;
    const wordsW = Math.max(titleW, detailWidth(ctx, text.detail));
    ctx.restore();
    return { w: CARD.pad.left + CARD.icon.w + CARD.gap + CARD.pad.right + wordsW, h: CARD.icon.h + 2 * CARD.pad.y };
  }

  /** Paints the card with its top left at (x, y) canvas px. */
  private drawAt(ctx: CanvasRenderingContext2D, s: number, text: HintText, x: number, y: number): void {
    const size = this.size(ctx, text);
    const w = size.w * s;
    const h = size.h * s;
    ctx.save();
    ctx.save();
    ctx.shadowColor = 'rgba(120, 60, 30, 0.18)';
    ctx.shadowBlur = 18 * s;
    ctx.shadowOffsetY = 6 * s;
    ctx.fillStyle = 'rgba(255, 248, 238, 0.95)';
    box(ctx, x, y, w, h, CARD.radius * s);
    ctx.fill();
    ctx.restore();
    const ix = x + CARD.pad.left * s;
    const iy = y + CARD.pad.y * s;
    ctx.fillStyle = CARD.icon.fill;
    box(ctx, ix, iy, CARD.icon.w * s, CARD.icon.h * s, CARD.icon.radius * s);
    ctx.fill();
    drawIcon(ctx, text.icon, this.time, this.gotAge(performance.now()), ix, iy, s, this.sheet);
    // The words, centered on the picture: the title, then the line with its key caps.
    const tx = ix + (CARD.icon.w + CARD.gap) * s;
    const top = iy + ((CARD.icon.h - CARD.title.line - CARD.detail.line) / 2) * s;
    ctx.fillStyle = INK;
    ctx.textAlign = 'start';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${CARD.title.font * s}px ${FONT}`;
    ctx.fillText(text.title, tx, top + (CARD.title.line / 2) * s);
    const mid = top + (CARD.title.line + CARD.detail.line / 2) * s;
    ctx.globalAlpha = CARD.detail.alpha;
    let cx = tx;
    const k = CARD.key;
    for (const seg of hintSegments(text.detail)) {
      const sw = segmentWidth(ctx, seg) * s;
      if (!seg.key) {
        ctx.font = `600 ${CARD.detail.font * s}px ${FONT}`;
        ctx.fillStyle = INK;
        ctx.textAlign = 'start';
        ctx.fillText(seg.text, cx, mid);
      } else {
        const kx = cx + k.margin * s;
        const kw = sw - 2 * k.margin * s;
        const ky = mid - (k.h / 2 + 1) * s;
        ctx.save();
        ctx.shadowColor = 'rgba(120, 60, 30, 0.2)';
        ctx.shadowBlur = 2 * s;
        ctx.shadowOffsetY = 1 * s;
        ctx.fillStyle = CAP.fill;
        box(ctx, kx, ky, kw, k.h * s, k.radius * s);
        ctx.fill();
        ctx.restore();
        ctx.save();
        box(ctx, kx, ky, kw, k.h * s, k.radius * s);
        ctx.clip();
        ctx.fillStyle = CAP.lip;
        ctx.fillRect(kx, ky + (k.h - k.lip) * s, kw, k.lip * s);
        ctx.restore();
        ctx.font = `700 ${k.font * s}px ${FONT}`;
        ctx.fillStyle = INK;
        ctx.textAlign = 'center';
        ctx.fillText(seg.text, kx + kw / 2, ky + ((k.h - k.lip) / 2 + 0.5) * s);
      }
      cx += sw;
    }
    ctx.restore();
  }
}

/** The keys that walk a walked level (level3/walkControls.ts). */
const WALK_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

const forward = new THREE.Vector3();
/** How a walked level's camera looks: turned, tilted (radians). Its arm length isn't known here, so zoom stays 1. */
export function cameraView(camera: THREE.Camera): HintView {
  camera.getWorldDirection(forward);
  return { turn: Math.atan2(forward.x, forward.z), tilt: Math.asin(THREE.MathUtils.clamp(forward.y, -1, 1)), zoom: 1 };
}

/**
 * The hints in the game: the rules (hints.ts) fed what the game looks like a few times a second, and the card that
 * shows them. It runs on its own clock, so a hint can come while the game sleeps (a player looking at the shelf).
 * main.ts gives it `read` and calls picked() when a model is picked from the shelf.
 */
export class GameHints {
  readonly rules: Hints;
  readonly card = new HintCard();
  private last = performance.now();
  private place: HintInput['at'] = 'away';

  constructor(
    storage: Storage | null,
    search: string,
    fixedSize: boolean,
    private readonly read: () => HintInput,
  ) {
    const mode = hintsMode(search, fixedSize);
    this.rules = new Hints(storage, mode);
    if (!mode.on) return;
    window.setInterval(() => this.poll(), 250);
    // Walking is learned from the keys themselves (the walk has no reading for it).
    window.addEventListener('keydown', (e) => {
      if (!e.repeat && WALK_CODES.has(e.code) && this.place === 'walk') this.apply(this.rules.learn('walk'));
    });
  }

  /** A model was picked from the shelf: the shelf's hint is no longer needed (and ticks, if it shows). */
  picked(): void {
    this.apply(this.rules.learn('pick'));
  }

  /** Paints the card into a screenshot, `s` canvas px per CSS px. */
  drawInto(ctx: CanvasRenderingContext2D, s: number): void {
    this.card.drawInto(ctx, s);
  }

  /** Reads the game and moves the rules' clocks on by the time since the last look. */
  private poll(): void {
    const now = performance.now();
    const dt = (now - this.last) / 1000;
    this.last = now;
    if (document.visibilityState === 'hidden') return;
    this.step(dt);
  }

  private step(dt: number): void {
    const s = this.read();
    this.place = s.at;
    this.apply(this.rules.update(dt, s));
  }

  private apply(changes: HintChange[]): void {
    for (const c of changes) {
      if (c.kind === 'show') this.card.show(c.text);
      else if (c.kind === 'got') this.card.got();
      else this.card.hide();
    }
  }

  /** Dev helpers for scripted checks (window.__game.hints). */
  get dev(): Record<string, unknown> {
    const self = this;
    return {
      /** Shows a hint now, seen or not, where the game is. */
      show: (id: HintId) => self.apply(self.rules.force(id, self.read().at)),
      hide: () => self.card.hide(),
      /** Forgets every hint seen (as ?hints=reset does) and takes the card down. */
      reset: () => {
        self.rules.forget();
        self.card.hide();
      },
      /** Runs the rules for `seconds` of game state as it is now, in steps of 0.25 s (timers crawl in a hidden tab). */
      advance: (seconds: number) => {
        for (let t = 0; t < seconds - 1e-9; t += 0.25) self.step(0.25);
      },
      /** Holds the picture still at `t` seconds into its animation (null: runs again). */
      hold: (t: number | null) => self.card.hold(t),
      /** The card on its own at `t` seconds into its animation, as a PNG data URL (for frames of the animation). */
      alone: (t: number, s?: number) => self.card.alone(t, s),
      get state() {
        return { showing: self.rules.showing, card: self.card.shown?.title ?? null, seen: self.rules.seen, clocks: self.rules.clocks, at: self.place };
      },
    };
  }
}
