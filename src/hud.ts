import { shownPercent } from './progress';
import { NOZZLE_BAR, type Nozzle } from './spray/nozzles';
import { isGesture, keyLine, TURNTABLE_KEYS } from './keyLine';

const FONT = 'ui-rounded, "Arial Rounded MT Bold", "SF Pro Rounded", system-ui, sans-serif';
const RING_R = 19;
const RING_LEN = 2 * Math.PI * RING_R;
/** The icon sheet (tools/icons.py): cells of 128 px, five across, two down. Shown at 48 px. */
export const ICONS = { url: `${import.meta.env.BASE_URL}ui/icons.png`, cell: 128, cols: 5, rows: 2, shown: 48 };
/** Icons of the sheet by name. */
export const ICON = { star: 0, starOutline: 1, coin: 2, drop: 3, soap: 4, sparkle: 5, jet: 6, fan: 7, turbo: 8, pig: 9 } as const;

/** An icon's cell of the sheet in texture uv (v up): left, bottom, width, height. */
export function iconUv(icon: number): [number, number, number, number] {
  const col = icon % ICONS.cols;
  const row = Math.floor(icon / ICONS.cols);
  return [col / ICONS.cols, 1 - (row + 1) / ICONS.rows, 1 / ICONS.cols, 1 / ICONS.rows];
}
/**
 * How far the score card sits from the right edge, in CSS px: the pause button has the corner, until the level ends
 * and the points take it. Keep in step with index.html.
 */
const SCORE_RIGHT = { play: 96, ending: 18 };
/**
 * The line of keys at the bottom left, in CSS px, for drawInto: a small panel that stops short of the nozzle bar
 * (`clear` from the middle), its chips in rows. Keep in step with index.html.
 */
const KEYS = {
  left: 18,
  bottom: 16,
  clear: 122,
  padX: 12,
  padY: 8,
  rowGap: 6,
  colGap: 14,
  row: 20,
  radius: 16,
  label: 12.5,
  labelGap: 6,
  cap: { min: 20, padX: 6, gap: 3, radius: 6, font: 11, lip: 2 },
};
/** The nozzle bar's buttons, in CSS px: size and gap, for drawInto. Keep in step with index.html. */
const BAR = { button: 76, gap: 8, pad: 8, bottom: 16 };
/** The part list under the card, in CSS px, for drawInto. Keep in step with index.html. */
const LIST = { top: 96, row: 20, tick: 14, gap: 8, padX: [12, 18], padY: 9, font: 13 };

/** CSS background for an icon of the sheet at a size (the shown size by default). */
export function iconStyle(icon: number, s: number = ICONS.shown): string {
  const x = -(icon % ICONS.cols) * s;
  const y = -Math.floor(icon / ICONS.cols) * s;
  return `background-image: url(${ICONS.url}); background-size: ${ICONS.cols * s}px auto; background-position: ${x}px ${y}px`;
}

/** How long a hint stays up, in ms; it fades in and out over 0.4 s (index.html). */
const HINT_MS = 6000;

/** The end card and the before/after handle, in CSS px, for drawInto. Keep in step with index.html. */
const END = { w: 460, h: 188, bottom: 16, star: 52, starGap: 6, labelTop: 112, button: { w: 136, h: 44, gap: 10, icon: 18, iconGap: 6, lip: 3 } };
/**
 * Small line icons drawn in the button's text color, as SVG paths on a 24 px square: one stroke for all three, so they
 * read as one set. The same path draws the button on the page and in a screenshot (Path2D).
 */
export const GLYPH = {
  /** A circle with an arrow at the top: round again. */
  again: 'M19.05 10.43A7.5 7.5 0 1 1 13.3 5.61M11.2 2.4L14.4 5.6L11.2 8.8',
  /** A camera: its body with the viewfinder hump, and the lens. */
  photo: 'M3.5 10a2.5 2.5 0 0 1 2.5-2.5h2.5l1.5-2.5h4l1.5 2.5h2.5a2.5 2.5 0 0 1 2.5 2.5v6.5a2.5 2.5 0 0 1-2.5 2.5h-12a2.5 2.5 0 0 1-2.5-2.5zM15.2 13a3.2 3.2 0 1 1-6.4 0a3.2 3.2 0 1 1 6.4 0',
  /** A shelf on two legs with a little diorama standing on it. */
  shelf: 'M3 15h18M5.5 15v4.5M18.5 15v4.5M8 15V9.5A1.5 1.5 0 0 1 9.5 8h5A1.5 1.5 0 0 1 16 9.5V15',
  /** A soft triangle: go on. */
  play: 'M8 5.5v13l10.5-6.5z',
  /** A speaker with two waves: the sound on. */
  sound: 'M4 9.5h3.5l4.5-4v13l-4.5-4H4zM15.5 9.2a4 4 0 0 1 0 5.6M18.4 6.5a7.8 7.8 0 0 1 0 11',
  /** The speaker crossed out: the sound off. */
  soundOff: 'M4 9.5h3.5l4.5-4v13l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5',
} as const;
export const GLYPH_STROKE = 2.4;
/** An icon of GLYPH as inline SVG, colored by the text around it. */
export const glyphSvg = (d: string) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="${GLYPH_STROKE}" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
/** Strokes an icon of GLYPH into a 2D canvas: `size` px square, its top left at (x, y). */
export function drawGlyph(ctx: CanvasRenderingContext2D, d: string, x: number, y: number, size: number, color: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color;
  ctx.lineWidth = GLYPH_STROKE;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D(d));
  ctx.restore();
}
/** The end card's buttons, left to right: class, label, fill, text and icon color, icon. Keep in step with index.html. */
const END_BUTTONS = [
  { cls: 'again', label: 'Wash again', fill: '#2678b8', ink: '#ffffff', glyph: GLYPH.again },
  { cls: 'photo', label: 'Save photo', fill: '#f6c453', ink: '#5a3622', glyph: GLYPH.photo },
  { cls: 'shelf', label: 'Put on shelf', fill: '#2a8452', ink: '#ffffff', glyph: GLYPH.shelf },
] as const;
/** How far below the top the hint shows, in CSS px; on the shelf, under the game's name. Keep in step with index.html. */
const HINT_TOP = { play: 18, shelf: 104 };

/** Points as the score card shows them. */
const formatPoints = (p: number) => Math.round(p).toLocaleString('en-US');

/**
 * The HTML layer over the game: the wall's name with how clean it is, its parts with a tick for each one done, the
 * score with the combo, a ring reticle in place of the cursor, the nozzle bar, and a one-line hint now and then. Styles
 * live in index.html.
 * Everything the player can click carries the class `ui`.
 */
export class Hud {
  /** Called when the player picks a nozzle on the bar. */
  onNozzle: ((n: Nozzle) => void) | null = null;
  /** Called while the player drags the before/after handle: 0–1 across the game view. */
  onCompare: ((x: number) => void) | null = null;
  /** The end card's buttons. */
  onAgain: (() => void) | null = null;
  onPhoto: (() => void) | null = null;
  /** The end card's third button: the clean diorama goes back to the shelf. */
  onShelf: (() => void) | null = null;
  private readonly card: HTMLDivElement;
  private readonly bar: HTMLDivElement;
  private readonly list: HTMLUListElement;
  private parts: { id: number; name: string; done: boolean }[] = [];
  private readonly icons = new Image();
  private nozzle: Nozzle['id'] | null = null;
  private readonly fill: SVGCircleElement;
  private readonly pct: HTMLDivElement;
  private readonly reticle: HTMLDivElement;
  private percent = 0;
  private name: string;
  private readonly score: HTMLDivElement;
  private readonly scoreFill: SVGCircleElement;
  private readonly mult: HTMLDivElement;
  private readonly pts: HTMLDivElement;
  private readonly hint: HTMLDivElement;
  private hintTimer = 0;
  private readonly compare: HTMLDivElement;
  private compareX: number | null = null;
  private readonly end: HTMLDivElement;
  private endCard: { stars: number; points: number } | null = null;
  /** The line of keys: how you turn and look (a walk level brings its own), and the frame rate F switches. */
  private readonly keys: HTMLElement | null;
  private viewKeys = TURNTABLE_KEYS;
  private fps = 30;
  /** The points as shown, counting up toward the score; the combo and its ring as shown. */
  private shownPoints = 0;
  private points = 0;
  private shownText = '0';
  private combo = 1;
  private comboFill = 0;

  constructor(name: string) {
    this.name = name;
    this.card = document.createElement('div');
    this.card.className = 'hud';
    this.card.innerHTML = `
      <svg viewBox="0 0 46 46" aria-hidden="true">
        <circle class="track" cx="23" cy="23" r="${RING_R}" fill="none" stroke-width="6"></circle>
        <circle class="fill" cx="23" cy="23" r="${RING_R}" fill="none" stroke-width="6"
          stroke-dasharray="${RING_LEN}" stroke-dashoffset="${RING_LEN}"></circle>
      </svg>
      <div class="text"><div class="name"></div><div class="pct">0%</div></div>`;
    (this.card.querySelector('.name') as HTMLDivElement).textContent = name;
    this.fill = this.card.querySelector('.fill') as SVGCircleElement;
    this.pct = this.card.querySelector('.pct') as HTMLDivElement;
    this.reticle = document.createElement('div');
    this.reticle.className = 'reticle';
    this.bar = document.createElement('div');
    this.bar.className = 'nozzles ui';
    for (const n of NOZZLE_BAR) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.id = n.id;
      b.title = `${n.label} nozzle (key ${n.key})`;
      b.innerHTML = `<span class="icon" style="${iconStyle(n.icon)}"></span><span class="label">${n.label}</span><kbd>${n.key}</kbd>`;
      b.addEventListener('click', () => this.onNozzle?.(n));
      this.bar.append(b);
    }
    this.list = document.createElement('ul');
    this.list.className = 'parts';
    this.score = document.createElement('div');
    this.score.className = 'score idle';
    this.score.innerHTML = `
      <div class="combo">
        <svg viewBox="0 0 46 46" aria-hidden="true">
          <circle class="track" cx="23" cy="23" r="${RING_R}" fill="none" stroke-width="6"></circle>
          <circle class="fill" cx="23" cy="23" r="${RING_R}" fill="none" stroke-width="6"
            stroke-dasharray="${RING_LEN}" stroke-dashoffset="${RING_LEN}"></circle>
        </svg>
        <div class="mult">×1</div>
      </div>
      <div class="text"><div class="name">Points</div><div class="pts">0</div></div>`;
    this.scoreFill = this.score.querySelector('.fill') as SVGCircleElement;
    this.mult = this.score.querySelector('.mult') as HTMLDivElement;
    this.pts = this.score.querySelector('.pts') as HTMLDivElement;
    this.hint = document.createElement('div');
    this.hint.className = 'toast';
    this.hint.setAttribute('role', 'status');
    // Before and after: a line with a knob to drag across the game, and a label on each side.
    this.compare = document.createElement('div');
    this.compare.className = 'compare ui';
    this.compare.innerHTML = '<div class="label before">Before</div><div class="label after">After</div><div class="knob"></div>';
    this.compare.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.compare.setPointerCapture(e.pointerId);
      this.dragCompare(e);
    });
    this.compare.addEventListener('pointermove', (e) => {
      if (this.compare.hasPointerCapture(e.pointerId)) this.dragCompare(e);
    });
    this.end = document.createElement('div');
    this.end.className = 'end ui';
    this.end.innerHTML = `
      <div class="stars"><span class="star"></span><span class="star"></span><span class="star"></span></div>
      <div class="pts"></div>
      <div class="buttons">${END_BUTTONS.map((b) => `<button type="button" class="${b.cls}">${glyphSvg(b.glyph)}<span>${b.label}</span></button>`).join('')}</div>`;
    (this.end.querySelector('.again') as HTMLButtonElement).addEventListener('click', () => this.onAgain?.());
    (this.end.querySelector('.photo') as HTMLButtonElement).addEventListener('click', () => this.onPhoto?.());
    (this.end.querySelector('.shelf') as HTMLButtonElement).addEventListener('click', () => this.onShelf?.());
    this.icons.src = ICONS.url;
    this.keys = document.getElementById('keys');
    this.renderKeys();
    document.body.append(this.card, this.list, this.score, this.bar, this.hint, this.compare, this.end, this.reticle);
  }

  /**
   * Each frame: the points count up to `points` over about a quarter of a second; the combo shows as ×N, its ring
   * filling toward the next step (`fill`, 0–1).
   */
  setScore(points: number, combo: number, fill: number, dt: number): void {
    this.points = points;
    const gap = points - this.shownPoints;
    this.shownPoints = gap < 1 ? points : this.shownPoints + gap * (1 - Math.exp(-dt / 0.25));
    const text = formatPoints(this.shownPoints);
    if (text !== this.shownText) {
      this.shownText = text;
      this.pts.textContent = text;
    }
    if (combo !== this.combo) {
      const up = combo > this.combo;
      this.combo = combo;
      this.mult.textContent = `×${combo}`;
      this.score.classList.toggle('idle', combo === 1);
      if (up) {
        // Restart the pop.
        this.mult.classList.remove('up');
        void this.mult.offsetWidth;
        this.mult.classList.add('up');
      }
    }
    if (Math.abs(fill - this.comboFill) > 0.004 || (fill === 0) !== (this.comboFill === 0)) {
      this.comboFill = fill;
      this.scoreFill.style.strokeDashoffset = String(RING_LEN * (1 - fill));
    }
  }

  /** The points shown are still counting up. */
  get counting(): boolean {
    return this.shownPoints !== this.points;
  }

  /** The frame rate, in the line of keys at the bottom (F switches it). */
  setFps(fps: number): void {
    this.fps = fps;
    this.renderKeys();
  }

  /** The level at the table: another one flew down from the shelf. */
  setName(name: string): void {
    this.name = name;
  }

  /** How you move and look, in the line of keys at the bottom: the turntable's by default, a walk level's own. */
  setViewKeys(text: string): void {
    this.viewKeys = text;
    this.renderKeys();
  }

  /** The line of keys as chips: key caps (a gesture in words) and what they do. */
  private renderKeys(): void {
    if (!this.keys) return;
    const chips = keyLine(this.viewKeys, this.fps).map((c) => {
      const chip = document.createElement('span');
      chip.className = 'chip';
      for (const k of c.keys) {
        const cap = document.createElement(isGesture(k) ? 'b' : 'kbd');
        cap.textContent = k;
        chip.append(cap);
      }
      const label = document.createElement('span');
      label.textContent = c.label;
      chip.append(label);
      return chip;
    });
    this.keys.replaceChildren(...chips);
  }

  /** A one-line hint shows at the top now (the hint card, hintCard.ts, waits for it to go). */
  get toastOn(): boolean {
    return this.hint.classList.contains('on');
  }

  /** Shows a one-line hint at the top for a few seconds. */
  showHint(text: string): void {
    this.hint.textContent = text;
    this.hint.classList.add('on');
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => this.hint.classList.remove('on'), HINT_MS);
  }

  /** Takes the one-line hint `text` away now, if it still shows (another may have taken its place). */
  hideHint(text: string): void {
    if (this.hint.textContent !== text) return;
    clearTimeout(this.hintTimer);
    this.hint.classList.remove('on');
  }

  /**
   * On the shelf (the title screen and hub) the washing HUD steps aside: it fades out of sight (index.html) and is out
   * of reach at once, so Tab and screen readers skip the parts list and the nozzle buttons. `pick` shows a pointer
   * over something to click.
   */
  setShelf(on: boolean, pick = false): void {
    document.body.classList.toggle('shelf', on);
    document.body.classList.toggle('pick', on && pick);
    for (const el of [this.card, this.list, this.score, this.bar, this.compare, this.end, this.reticle]) el.inert = on;
  }

  /** Paused, the game stands still under the pause menu: the washing HUD is out of reach and the reticle hides. */
  setPaused(on: boolean): void {
    document.body.classList.toggle('paused', on);
    for (const el of [this.card, this.list, this.score, this.bar, this.compare, this.end, this.reticle]) el.inert = on;
  }

  /** While the level ends, the nozzle bar and the reticle step aside and the cursor comes back. */
  setPlaying(on: boolean): void {
    document.body.classList.toggle('ending', !on);
  }

  /** The before/after handle at `x` (0–1 across the game view), or null to hide it. */
  showCompare(x: number | null): void {
    this.compareX = x;
    this.compare.classList.toggle('on', x !== null);
    if (x === null) return;
    const r = this.gameRect();
    this.compare.style.left = `${r.left + x * r.width}px`;
    this.compare.style.top = `${r.top}px`;
    this.compare.style.height = `${r.height}px`;
  }

  /** The end card: 1–3 stars and the points; null hides it. */
  showCard(card: { stars: number; points: number } | null): void {
    this.endCard = card;
    this.end.classList.toggle('on', card !== null);
    if (!card) return;
    this.end.querySelectorAll('.star').forEach((el, i) => {
      const got = i < card.stars;
      el.setAttribute('style', `${iconStyle(got ? ICON.star : ICON.starOutline, END.star)}; animation-delay: ${0.25 + i * 0.18}s`);
      el.classList.toggle('got', got);
    });
    (this.end.querySelector('.pts') as HTMLDivElement).textContent = `${formatPoints(card.points)} points`;
  }

  /** The game canvas on the page (letterboxed in fixed-size shots). */
  private gameRect(): DOMRect {
    return (document.querySelector('canvas') as HTMLCanvasElement).getBoundingClientRect();
  }

  private dragCompare(e: PointerEvent): void {
    const r = this.gameRect();
    const x = Math.min(0.98, Math.max(0.02, (e.clientX - r.left) / r.width));
    this.showCompare(x);
    this.onCompare?.(x);
  }

  /** The parts to wash, in the order listed. */
  setParts(parts: { id: number; name: string }[]): void {
    this.parts = parts.map((p) => ({ ...p, done: false }));
    this.list.replaceChildren(
      ...this.parts.map((p) => {
        const li = document.createElement('li');
        li.dataset.id = String(p.id);
        li.innerHTML = '<span class="tick"></span><span class="label"></span>';
        (li.querySelector('.label') as HTMLSpanElement).textContent = p.name;
        return li;
      }),
    );
  }

  /** Ticks a part off. */
  tickPart(id: number): void {
    const p = this.parts.find((q) => q.id === id);
    if (!p || p.done) return;
    p.done = true;
    this.list.querySelector(`li[data-id="${id}"]`)?.classList.add('done');
  }

  /** Marks the nozzle in use on the bar. */
  setNozzle(id: Nozzle['id']): void {
    this.nozzle = id;
    for (const b of this.bar.querySelectorAll('button')) b.classList.toggle('on', b.dataset.id === id);
  }

  /** 0–100. */
  setPercent(p: number): void {
    const shown = shownPercent(p);
    if (shown === this.percent) return;
    this.percent = shown;
    this.pct.textContent = `${shown}%`;
    this.fill.style.strokeDashoffset = String(RING_LEN * (1 - shown / 100));
    this.card.classList.toggle('done', shown === 100);
  }

  setSpraying(on: boolean): void {
    this.reticle.classList.toggle('spraying', on);
  }

  /** Client coordinates; pass null to hide the reticle (the pointer left the game). */
  moveReticle(x: number | null, y = 0): void {
    this.reticle.classList.toggle('on', x !== null);
    if (x === null) return;
    this.reticle.style.transform = `translate(${x}px, ${y}px)`;
  }

  /** Paints the card and the nozzle bar into a 2D canvas, for screenshots of the WebGL canvas (which can't see the HTML layer). */
  drawInto(ctx: CanvasRenderingContext2D, scale: number): void {
    // On the shelf only a hint may show: the plaques are part of the 3D picture.
    if (document.body.classList.contains('shelf')) {
      this.drawHint(ctx, scale);
      return;
    }
    this.drawCard(ctx, scale);
    this.drawScore(ctx, scale);
    this.drawParts(ctx, scale);
    if (!document.body.classList.contains('ending')) {
      this.drawBar(ctx, scale);
      // While a hint card shows (hintCard.ts), the line of keys steps aside.
      if (!document.body.classList.contains('hint-on')) this.drawKeys(ctx, scale);
    }
    this.drawHint(ctx, scale);
    this.drawCompare(ctx, scale);
    this.drawEnd(ctx, scale);
  }

  /** Paints the before/after line, its knob and labels into a 2D canvas (for photos). */
  drawCompareInto(ctx: CanvasRenderingContext2D, s: number): void {
    this.drawCompare(ctx, s);
  }

  private drawCompare(ctx: CanvasRenderingContext2D, s: number): void {
    if (this.compareX === null) return;
    const x = this.compareX * ctx.canvas.width;
    ctx.save();
    ctx.shadowColor = 'rgba(80, 40, 20, 0.35)';
    ctx.shadowBlur = 6 * s;
    ctx.fillStyle = '#fff8ee';
    ctx.fillRect(x - 1.5 * s, 0, 3 * s, ctx.canvas.height);
    const ky = ctx.canvas.height / 2;
    ctx.beginPath();
    ctx.arc(x, ky, 20 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#6b4630';
    for (const d of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x + d * 4 * s, ky - 6 * s);
      ctx.lineTo(x + d * 11 * s, ky);
      ctx.lineTo(x + d * 4 * s, ky + 6 * s);
      ctx.fill();
    }
    ctx.font = `600 ${14 * s}px ${FONT}`;
    ctx.textBaseline = 'middle';
    for (const [text, d] of [['Before', -1], ['After', 1]] as const) {
      const w = ctx.measureText(text).width + 24 * s;
      const lx = d < 0 ? x - 14 * s - w : x + 14 * s;
      const ly = END.labelTop * s;
      ctx.fillStyle = 'rgba(255, 248, 238, 0.92)';
      ctx.beginPath();
      ctx.roundRect(lx, ly, w, 30 * s, 15 * s);
      ctx.fill();
      ctx.fillStyle = '#6b4630';
      ctx.fillText(text, lx + 12 * s, ly + 15.5 * s);
    }
    ctx.restore();
  }

  private drawEnd(ctx: CanvasRenderingContext2D, s: number): void {
    if (!this.endCard) return;
    const w = END.w * s;
    const h = END.h * s;
    const x = ctx.canvas.width / 2 - w / 2;
    const y = ctx.canvas.height - END.bottom * s - h;
    ctx.save();
    ctx.shadowColor = 'rgba(120, 60, 30, 0.18)';
    ctx.shadowBlur = 18 * s;
    ctx.shadowOffsetY = 6 * s;
    ctx.fillStyle = 'rgba(255, 248, 238, 0.95)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 24 * s);
    ctx.fill();
    ctx.restore();
    const st = END.star * s;
    const row = 3 * st + 2 * END.starGap * s;
    for (let i = 0; i < 3; i++) {
      const icon = i < this.endCard.stars ? ICON.star : ICON.starOutline;
      const sx = (icon % ICONS.cols) * ICONS.cell;
      const sy = Math.floor(icon / ICONS.cols) * ICONS.cell;
      if (this.icons.complete) ctx.drawImage(this.icons, sx, sy, ICONS.cell, ICONS.cell, x + (w - row) / 2 + i * (st + END.starGap * s), y + 14 * s, st, st);
    }
    ctx.save();
    ctx.fillStyle = '#6b4630';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${22 * s}px ${FONT}`;
    ctx.fillText(`${formatPoints(this.endCard.points)} points`, x + w / 2, y + 92 * s);
    // The buttons: a bright fill with a darker lip along the bottom, an icon and the label centered together.
    const b = END.button;
    const bw = b.w * s;
    const gap = b.gap * s;
    const bh = b.h * s;
    const by = y + h - 18 * s - bh;
    ctx.font = `bold ${15 * s}px ${FONT}`;
    ctx.textAlign = 'start';
    END_BUTTONS.forEach((button, i) => {
      const bx = x + w / 2 - (END_BUTTONS.length * bw + (END_BUTTONS.length - 1) * gap) / 2 + i * (bw + gap);
      ctx.save();
      ctx.shadowColor = 'rgba(120, 60, 30, 0.16)';
      ctx.shadowBlur = 8 * s;
      ctx.shadowOffsetY = 3 * s;
      ctx.fillStyle = button.fill;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 16 * s);
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
      ctx.fillRect(bx, by + bh - b.lip * s, bw, b.lip * s);
      ctx.restore();
      const tw = ctx.measureText(button.label).width;
      const left = bx + (bw - (b.icon * s + b.iconGap * s + tw)) / 2;
      drawGlyph(ctx, button.glyph, left, by + (bh - b.icon * s) / 2 - 1 * s, b.icon * s, button.ink);
      ctx.fillStyle = button.ink;
      ctx.fillText(button.label, left + (b.icon + b.iconGap) * s, by + bh / 2);
    });
    ctx.restore();
  }

  private drawHint(ctx: CanvasRenderingContext2D, s: number): void {
    if (!this.hint.classList.contains('on')) return;
    const text = this.hint.textContent ?? '';
    ctx.save();
    ctx.font = `600 ${15 * s}px ${FONT}`;
    const w = ctx.measureText(text).width + 36 * s;
    const h = 40 * s;
    const x = ctx.canvas.width / 2 - w / 2;
    const y = (document.body.classList.contains('shelf') ? HINT_TOP.shelf : HINT_TOP.play) * s;
    ctx.save();
    ctx.shadowColor = 'rgba(120, 60, 30, 0.18)';
    ctx.shadowBlur = 18 * s;
    ctx.shadowOffsetY = 6 * s;
    ctx.fillStyle = 'rgba(255, 248, 238, 0.92)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 20 * s);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#6b4630';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + w / 2, y + h / 2 + 1 * s);
    ctx.restore();
  }

  private drawParts(ctx: CanvasRenderingContext2D, s: number): void {
    if (this.parts.length === 0) return;
    ctx.save();
    ctx.font = `${LIST.font * s}px ${FONT}`;
    const text = Math.max(...this.parts.map((p) => ctx.measureText(p.name).width));
    const w = (LIST.padX[0] + LIST.tick + LIST.gap + LIST.padX[1]) * s + text;
    const h = (2 * LIST.padY + this.parts.length * LIST.row) * s;
    const x = 18 * s;
    const y = LIST.top * s;
    ctx.save();
    ctx.shadowColor = 'rgba(120, 60, 30, 0.14)';
    ctx.shadowBlur = 18 * s;
    ctx.shadowOffsetY = 6 * s;
    ctx.fillStyle = 'rgba(255, 248, 238, 0.86)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 18 * s);
    ctx.fill();
    ctx.restore();
    ctx.textBaseline = 'middle';
    this.parts.forEach((p, i) => {
      const cy = y + (LIST.padY + (i + 0.5) * LIST.row) * s;
      const cx = x + (LIST.padX[0] + LIST.tick / 2) * s;
      ctx.globalAlpha = p.done ? 0.6 : 1;
      ctx.beginPath();
      ctx.arc(cx, cy, (LIST.tick / 2 - 1) * s, 0, Math.PI * 2);
      ctx.lineWidth = 2 * s;
      ctx.strokeStyle = p.done ? '#39b36b' : '#e6cfb6';
      ctx.stroke();
      if (p.done) {
        ctx.fillStyle = '#39b36b';
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - 3 * s, cy + 0.2 * s);
        ctx.lineTo(cx - 0.8 * s, cy + 2.4 * s);
        ctx.lineTo(cx + 3.2 * s, cy - 2.4 * s);
        ctx.stroke();
      }
      ctx.fillStyle = '#6b4630';
      ctx.fillText(p.name, x + (LIST.padX[0] + LIST.tick + LIST.gap) * s, cy + 0.5 * s);
    });
    ctx.restore();
  }

  /** The line of keys: chips laid out in rows the way the panel's flex wrap does. */
  private drawKeys(ctx: CanvasRenderingContext2D, s: number): void {
    const k = KEYS;
    const capFont = `700 ${k.cap.font * s}px ${FONT}`;
    const labelFont = `600 ${k.label * s}px ${FONT}`;
    const boldFont = `700 ${k.label * s}px ${FONT}`;
    ctx.save();
    // Each chip's parts and their widths.
    const chips = keyLine(this.viewKeys, this.fps).map((c) => {
      const parts = c.keys.map((key) => {
        const gesture = isGesture(key);
        ctx.font = gesture ? boldFont : capFont;
        const tw = ctx.measureText(key).width;
        return { key, gesture, w: gesture ? tw : Math.max(k.cap.min * s, tw + 2 * k.cap.padX * s) };
      });
      ctx.font = labelFont;
      const lw = ctx.measureText(c.label).width;
      const w = parts.reduce((sum, p) => sum + p.w, 0) + Math.max(0, parts.length - 1) * k.cap.gap * s + (parts.length ? k.labelGap * s : 0) + lw;
      return { parts, label: c.label, w };
    });
    const inner = Math.max(0, ctx.canvas.width / 2 - (k.clear + k.left) * s) - 2 * k.padX * s;
    const rows: (typeof chips)[] = [[]];
    let x = 0;
    for (const chip of chips) {
      const row = rows[rows.length - 1];
      const at = row.length ? x + k.colGap * s : 0;
      if (row.length && at + chip.w > inner) {
        rows.push([chip]);
        x = chip.w;
      } else {
        row.push(chip);
        x = at + chip.w;
      }
    }
    const widths = rows.map((row) => row.reduce((sum, c) => sum + c.w, 0) + (row.length - 1) * k.colGap * s);
    const w = Math.max(...widths) + 2 * k.padX * s;
    const h = (rows.length * k.row + (rows.length - 1) * k.rowGap + 2 * k.padY) * s;
    const px = k.left * s;
    const py = ctx.canvas.height - k.bottom * s - h;
    ctx.save();
    ctx.shadowColor = 'rgba(120, 60, 30, 0.14)';
    ctx.shadowBlur = 12 * s;
    ctx.shadowOffsetY = 4 * s;
    ctx.fillStyle = 'rgba(255, 248, 238, 0.82)';
    ctx.beginPath();
    ctx.roundRect(px, py, w, h, k.radius * s);
    ctx.fill();
    ctx.restore();
    ctx.textBaseline = 'middle';
    rows.forEach((row, r) => {
      const mid = py + (k.padY + r * (k.row + k.rowGap) + k.row / 2) * s;
      let cx = px + k.padX * s;
      for (const chip of row) {
        chip.parts.forEach((p, i) => {
          if (i) cx += k.cap.gap * s;
          if (p.gesture) {
            ctx.font = boldFont;
            ctx.fillStyle = '#6b4630';
            ctx.textAlign = 'start';
            ctx.fillText(p.key, cx, mid);
          } else {
            const top = mid - (k.row / 2) * s;
            ctx.save();
            ctx.shadowColor = 'rgba(120, 60, 30, 0.2)';
            ctx.shadowBlur = 2 * s;
            ctx.shadowOffsetY = 1 * s;
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.roundRect(cx, top, p.w, k.row * s, k.cap.radius * s);
            ctx.fill();
            ctx.restore();
            ctx.save();
            ctx.clip();
            ctx.fillStyle = '#ead6c0';
            ctx.fillRect(cx, top + (k.row - k.cap.lip) * s, p.w, k.cap.lip * s);
            ctx.restore();
            ctx.font = capFont;
            ctx.fillStyle = '#6b4630';
            ctx.textAlign = 'center';
            ctx.fillText(p.key, cx + p.w / 2, mid - 0.5 * s);
          }
          cx += p.w;
        });
        if (chip.parts.length) cx += k.labelGap * s;
        ctx.font = labelFont;
        ctx.textAlign = 'start';
        ctx.fillStyle = 'rgba(107, 70, 48, 0.85)';
        ctx.fillText(chip.label, cx, mid);
        cx += ctx.measureText(chip.label).width + k.colGap * s;
      }
    });
    ctx.restore();
  }

  private drawBar(ctx: CanvasRenderingContext2D, s: number): void {
    const n = NOZZLE_BAR.length;
    const w = (n * BAR.button + (n - 1) * BAR.gap + 2 * BAR.pad) * s;
    const h = (BAR.button + 2 * BAR.pad) * s;
    const x = ctx.canvas.width / 2 - w / 2;
    const y = ctx.canvas.height - BAR.bottom * s - h;
    ctx.save();
    ctx.shadowColor = 'rgba(120, 60, 30, 0.18)';
    ctx.shadowBlur = 18 * s;
    ctx.shadowOffsetY = 6 * s;
    ctx.fillStyle = 'rgba(255, 248, 238, 0.92)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 24 * s);
    ctx.fill();
    ctx.restore();
    NOZZLE_BAR.forEach((nz, i) => {
      const bx = x + (BAR.pad + i * (BAR.button + BAR.gap)) * s;
      const by = y + BAR.pad * s;
      if (nz.id === this.nozzle) {
        ctx.fillStyle = '#d9ecf8';
        ctx.beginPath();
        ctx.roundRect(bx, by, BAR.button * s, BAR.button * s, 18 * s);
        ctx.fill();
      }
      const is = ICONS.shown * s;
      const sx = (nz.icon % ICONS.cols) * ICONS.cell;
      const sy = Math.floor(nz.icon / ICONS.cols) * ICONS.cell;
      if (this.icons.complete) ctx.drawImage(this.icons, sx, sy, ICONS.cell, ICONS.cell, bx + (BAR.button * s - is) / 2, by + 6 * s, is, is);
      ctx.fillStyle = '#6b4630';
      ctx.font = `bold ${13 * s}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(nz.label, bx + (BAR.button * s) / 2, by + (BAR.button - 9) * s);
      ctx.textAlign = 'start';
    });
  }

  private drawCard(ctx: CanvasRenderingContext2D, scale: number): void {
    const s = scale;
    const x = 18 * s;
    const y = 18 * s;
    const w = 196 * s;
    const h = 68 * s;
    ctx.save();
    ctx.shadowColor = 'rgba(120, 60, 30, 0.18)';
    ctx.shadowBlur = 18 * s;
    ctx.shadowOffsetY = 6 * s;
    ctx.fillStyle = 'rgba(255, 248, 238, 0.92)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 22 * s);
    ctx.fill();
    ctx.restore();
    const cx = x + 10 * s + 23 * s;
    const cy = y + h / 2;
    ctx.lineWidth = 6 * s;
    ctx.strokeStyle = '#f0dcc6';
    ctx.beginPath();
    ctx.arc(cx, cy, RING_R * s, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = this.percent === 100 ? '#39b36b' : '#3d9ad6';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, RING_R * s, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * this.percent) / 100);
    if (this.percent > 0) ctx.stroke();
    ctx.fillStyle = '#6b4630';
    ctx.textBaseline = 'alphabetic';
    ctx.globalAlpha = 0.78;
    ctx.font = `${15 * s}px ${FONT}`;
    ctx.fillText(this.name, cx + 34 * s, cy - 5 * s);
    ctx.globalAlpha = 1;
    ctx.font = `bold ${28 * s}px ${FONT}`;
    ctx.fillText(`${this.percent}%`, cx + 34 * s, cy + 24 * s);
  }

  private drawScore(ctx: CanvasRenderingContext2D, s: number): void {
    ctx.save();
    ctx.font = `bold ${28 * s}px ${FONT}`;
    const textW = Math.max(ctx.measureText(this.shownText).width, ctx.measureText('Points').width * 0.6);
    const h = 68 * s;
    const w = 10 * s + 48 * s + 12 * s + textW + 22 * s;
    const right = document.body.classList.contains('ending') ? SCORE_RIGHT.ending : SCORE_RIGHT.play;
    const x = ctx.canvas.width - right * s - w;
    const y = 18 * s;
    ctx.shadowColor = 'rgba(120, 60, 30, 0.18)';
    ctx.shadowBlur = 18 * s;
    ctx.shadowOffsetY = 6 * s;
    ctx.fillStyle = 'rgba(255, 248, 238, 0.92)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 22 * s);
    ctx.fill();
    ctx.restore();
    const cx = x + 10 * s + 24 * s;
    const cy = y + h / 2;
    ctx.lineWidth = 6 * s;
    ctx.strokeStyle = '#f0dcc6';
    ctx.beginPath();
    ctx.arc(cx, cy, RING_R * s, 0, Math.PI * 2);
    ctx.stroke();
    if (this.comboFill > 0) {
      ctx.strokeStyle = '#f2a93b';
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy, RING_R * s, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * this.comboFill);
      ctx.stroke();
    }
    ctx.fillStyle = '#6b4630';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = this.combo === 1 ? 0.55 : 1;
    ctx.font = `bold ${15 * s}px ${FONT}`;
    ctx.fillText(`×${this.combo}`, cx, cy + 1 * s);
    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';
    const tx = cx + 24 * s + 12 * s;
    ctx.globalAlpha = 0.78;
    ctx.font = `${15 * s}px ${FONT}`;
    ctx.fillText('Points', tx, cy - 5 * s);
    ctx.globalAlpha = 1;
    ctx.font = `bold ${28 * s}px ${FONT}`;
    ctx.fillText(this.shownText, tx, cy + 24 * s);
  }
}
