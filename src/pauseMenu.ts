import { GLYPH, drawGlyph, glyphSvg } from './hud';

const FONT = 'ui-rounded, "Arial Rounded MT Bold", "SF Pro Rounded", system-ui, sans-serif';
const INK = '#6b4630';

/** Sizes in CSS px, for drawInto. Keep in step with index.html. */
const CORNER = { top: 18, right: 18, size: 68, radius: 22, icon: 32 };
/** The pause sign's two bars, on a 24 grid. */
const BARS = { x: [6, 13.8], y: 5, w: 4.2, h: 14 };
const CARD = {
  w: 300,
  padTop: 24,
  padX: 24,
  padBottom: 20,
  radius: 28,
  title: { font: 32, h: 36 },
  where: { font: 14, h: 18, gap: 2 },
  rows: { gap: 18, h: 52, between: 10, radius: 16, pad: 18, icon: 20, iconGap: 10, font: 16, lip: 3 },
  key: { font: 11, h: 20, padX: 7, radius: 6 },
  note: { font: 13, h: 16, gap: 14 },
};
/** What lies over the game while it stands still: a warm dim, and a blur. */
const VEIL = { color: 'rgba(70, 40, 22, 0.32)', blur: 4 };
const TEXT = { title: 'Paused', note: 'Your wash is saved.' };

/** The menu's buttons, top to bottom: class, fill, text and icon color. Keep in step with index.html. */
const ROWS = [
  { cls: 'resume', fill: '#2678b8', ink: '#ffffff' },
  { cls: 'shelf', fill: '#2a8452', ink: '#ffffff' },
  { cls: 'sound', fill: '#f3e3cf', ink: '#5a3622' },
] as const;

const soundLabel = (on: boolean) => `Sound: ${on ? 'on' : 'off'}`;

/**
 * Pause, at the table: a button in the corner, and a menu over the game standing still — resume, back to the shelf,
 * and the sound on or off. Esc opens and closes it too (main.ts). drawInto paints the same into screenshots. Styles
 * live in index.html.
 */
export class PauseMenu {
  /** The corner button. */
  onPause: (() => void) | null = null;
  /** The menu's buttons. */
  onResume: (() => void) | null = null;
  onShelf: (() => void) | null = null;
  onSound: (() => void) | null = null;
  private readonly button: HTMLButtonElement;
  private readonly root: HTMLDivElement;
  private readonly whereEl: HTMLParagraphElement;
  private readonly resume: HTMLButtonElement;
  private readonly sound: HTMLButtonElement;
  private where = '';
  private soundOn = true;
  private shown = false;

  constructor() {
    this.button = document.createElement('button');
    this.button.type = 'button';
    this.button.className = 'pause-button ui';
    this.button.title = 'Pause (Esc)';
    this.button.setAttribute('aria-label', 'Pause');
    const bars = BARS.x.map((x) => `<rect x="${x}" y="${BARS.y}" width="${BARS.w}" height="${BARS.h}" rx="${BARS.w / 2}"/>`).join('');
    this.button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">${bars}</svg><kbd>Esc</kbd>`;
    this.button.addEventListener('click', () => this.onPause?.());
    this.root = document.createElement('div');
    this.root.className = 'pause ui';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-labelledby', 'pause-title');
    this.root.innerHTML = `
      <div class="pause-card">
        <h2 id="pause-title">${TEXT.title}</h2>
        <p class="where"></p>
        <div class="rows">
          <button type="button" class="resume">${glyphSvg(GLYPH.play)}<span>Resume</span><kbd>Esc</kbd></button>
          <button type="button" class="shelf">${glyphSvg(GLYPH.shelf)}<span>Back to shelf</span></button>
          <button type="button" class="sound"></button>
        </div>
        <p class="note">${TEXT.note}</p>
      </div>`;
    this.whereEl = this.root.querySelector('.where') as HTMLParagraphElement;
    this.resume = this.root.querySelector('.resume') as HTMLButtonElement;
    this.sound = this.root.querySelector('.sound') as HTMLButtonElement;
    this.resume.addEventListener('click', () => this.onResume?.());
    (this.root.querySelector('.shelf') as HTMLButtonElement).addEventListener('click', () => this.onShelf?.());
    this.sound.addEventListener('click', () => this.onSound?.());
    this.setSound(true);
    document.body.append(this.button, this.root);
  }

  get isOpen(): boolean {
    return this.shown;
  }

  /** Opens the menu over the game; `where` names the level and how clean it is. Resume has the focus. */
  open(where: string): void {
    this.where = where;
    this.whereEl.textContent = where;
    this.shown = true;
    this.root.classList.add('on');
    // Behind the menu, the corner button is out of reach.
    this.button.inert = true;
    this.resume.focus({ preventScroll: true });
  }

  close(): void {
    this.shown = false;
    this.root.classList.remove('on');
    this.button.inert = false;
  }

  /** The sound switch as the menu shows it. */
  setSound(on: boolean): void {
    this.soundOn = on;
    this.sound.innerHTML = `${glyphSvg(on ? GLYPH.sound : GLYPH.soundOff)}<span>${soundLabel(on)}</span>`;
    this.sound.setAttribute('aria-pressed', String(on));
  }

  /** Paints the corner button and, when open, the menu over everything painted before (screenshots). */
  drawInto(ctx: CanvasRenderingContext2D, s: number): void {
    const body = document.body.classList;
    if (!body.contains('shelf') && !body.contains('ending')) this.drawCorner(ctx, s);
    if (this.shown) this.drawMenu(ctx, s);
  }

  private drawCorner(ctx: CanvasRenderingContext2D, s: number): void {
    const size = CORNER.size * s;
    const x = ctx.canvas.width - (CORNER.right + CORNER.size) * s;
    const y = CORNER.top * s;
    ctx.save();
    ctx.shadowColor = 'rgba(120, 60, 30, 0.18)';
    ctx.shadowBlur = 18 * s;
    ctx.shadowOffsetY = 6 * s;
    ctx.fillStyle = 'rgba(255, 248, 238, 0.92)';
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, CORNER.radius * s);
    ctx.fill();
    ctx.restore();
    ctx.save();
    const k = (CORNER.icon * s) / 24;
    const ix = x + (size - CORNER.icon * s) / 2;
    const iy = y + (size - CORNER.icon * s) / 2;
    ctx.fillStyle = INK;
    for (const bx of BARS.x) {
      ctx.beginPath();
      ctx.roundRect(ix + bx * k, iy + BARS.y * k, BARS.w * k, BARS.h * k, (BARS.w / 2) * k);
      ctx.fill();
    }
    ctx.globalAlpha = 0.5;
    ctx.font = `600 ${10 * s}px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText('Esc', x + size - 8 * s, y + 6 * s);
    ctx.restore();
  }

  private drawMenu(ctx: CanvasRenderingContext2D, s: number): void {
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    ctx.save();
    ctx.filter = `blur(${VEIL.blur * s}px)`;
    ctx.drawImage(ctx.canvas, 0, 0);
    ctx.restore();
    ctx.fillStyle = VEIL.color;
    ctx.fillRect(0, 0, W, H);
    const r = CARD.rows;
    const w = CARD.w * s;
    const h =
      (CARD.padTop + CARD.title.h + CARD.where.gap + CARD.where.h + r.gap + ROWS.length * r.h + (ROWS.length - 1) * r.between + CARD.note.gap + CARD.note.h + CARD.padBottom) * s;
    const x = Math.round((W - w) / 2);
    const y = Math.round((H - h) / 2);
    ctx.save();
    ctx.shadowColor = 'rgba(70, 35, 15, 0.32)';
    ctx.shadowBlur = 50 * s;
    ctx.shadowOffsetY = 18 * s;
    ctx.fillStyle = 'rgba(255, 248, 238, 0.97)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, CARD.radius * s);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let cy = y + CARD.padTop * s;
    ctx.font = `800 ${CARD.title.font * s}px ${FONT}`;
    ctx.fillText(TEXT.title, W / 2, cy + (CARD.title.h * s) / 2);
    cy += (CARD.title.h + CARD.where.gap) * s;
    ctx.globalAlpha = 0.7;
    ctx.font = `600 ${CARD.where.font * s}px ${FONT}`;
    ctx.fillText(this.where, W / 2, cy + (CARD.where.h * s) / 2);
    ctx.globalAlpha = 1;
    cy += (CARD.where.h + r.gap) * s;
    const labels = ['Resume', 'Back to shelf', soundLabel(this.soundOn)];
    const glyphs = [GLYPH.play, GLYPH.shelf, this.soundOn ? GLYPH.sound : GLYPH.soundOff];
    const rx = x + CARD.padX * s;
    const rw = w - 2 * CARD.padX * s;
    const rh = r.h * s;
    ROWS.forEach((row, i) => {
      const ry = cy + i * (r.h + r.between) * s;
      ctx.save();
      ctx.shadowColor = 'rgba(120, 60, 30, 0.16)';
      ctx.shadowBlur = 8 * s;
      ctx.shadowOffsetY = 3 * s;
      ctx.fillStyle = row.fill;
      ctx.beginPath();
      ctx.roundRect(rx, ry, rw, rh, r.radius * s);
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = row.cls === 'sound' ? 'rgba(120, 60, 30, 0.14)' : 'rgba(0, 0, 0, 0.16)';
      ctx.fillRect(rx, ry + rh - r.lip * s, rw, r.lip * s);
      ctx.restore();
      drawGlyph(ctx, glyphs[i], rx + r.pad * s, ry + (rh - r.icon * s) / 2 - 1 * s, r.icon * s, row.ink);
      ctx.fillStyle = row.ink;
      ctx.textAlign = 'start';
      ctx.font = `700 ${r.font * s}px ${FONT}`;
      ctx.fillText(labels[i], rx + (r.pad + r.icon + r.iconGap) * s, ry + rh / 2);
      if (row.cls === 'resume') this.drawKey(ctx, s, 'Esc', rx + rw - r.pad * s, ry + rh / 2);
    });
    cy += (ROWS.length * r.h + (ROWS.length - 1) * r.between + CARD.note.gap) * s;
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.font = `600 ${CARD.note.font * s}px ${FONT}`;
    ctx.fillText(TEXT.note, W / 2, cy + (CARD.note.h * s) / 2);
    ctx.restore();
  }

  /** A small key cap on a bright button, its right edge at `right`. */
  private drawKey(ctx: CanvasRenderingContext2D, s: number, key: string, right: number, midY: number): void {
    const k = CARD.key;
    ctx.save();
    ctx.font = `700 ${k.font * s}px ${FONT}`;
    const w = ctx.measureText(key).width + 2 * k.padX * s;
    const h = k.h * s;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.beginPath();
    ctx.roundRect(right - w, midY - h / 2, w, h, k.radius * s);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(key, right - w / 2, midY + 0.5 * s);
    ctx.restore();
  }
}
