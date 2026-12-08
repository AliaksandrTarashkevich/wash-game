import { shownPercent } from './progress';
import { NOZZLE_BAR, type Nozzle } from './spray/nozzles';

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
/** The nozzle bar's buttons, in CSS px: size and gap, for drawInto. Keep in step with index.html. */
const BAR = { button: 76, gap: 8, pad: 8, bottom: 16 };
/** The part list under the card, in CSS px, for drawInto. Keep in step with index.html. */
const LIST = { top: 96, row: 20, tick: 14, gap: 8, padX: [12, 18], padY: 9, font: 13 };

/** CSS background for an icon of the sheet at the shown size. */
function iconStyle(icon: number): string {
  const s = ICONS.shown;
  const x = -(icon % ICONS.cols) * s;
  const y = -Math.floor(icon / ICONS.cols) * s;
  return `background-image: url(${ICONS.url}); background-size: ${ICONS.cols * s}px auto; background-position: ${x}px ${y}px`;
}

/** How long a hint stays up, in ms; it fades in and out over 0.4 s (index.html). */
const HINT_MS = 6000;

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
  private readonly name: string;
  private readonly score: HTMLDivElement;
  private readonly scoreFill: SVGCircleElement;
  private readonly mult: HTMLDivElement;
  private readonly pts: HTMLDivElement;
  private readonly hint: HTMLDivElement;
  private hintTimer = 0;
  /** The points as shown, counting up toward the score; the combo and its ring as shown. */
  private shownPoints = 0;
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
    this.icons.src = ICONS.url;
    document.body.append(this.card, this.list, this.score, this.bar, this.hint, this.reticle);
  }

  /**
   * Each frame: the points count up to `points` over about a quarter of a second; the combo shows as ×N, its ring
   * filling toward the next step (`fill`, 0–1).
   */
  setScore(points: number, combo: number, fill: number, dt: number): void {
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

  /** Shows a one-line hint at the top for a few seconds. */
  showHint(text: string): void {
    this.hint.textContent = text;
    this.hint.classList.add('on');
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => this.hint.classList.remove('on'), HINT_MS);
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
    this.drawCard(ctx, scale);
    this.drawScore(ctx, scale);
    this.drawParts(ctx, scale);
    this.drawBar(ctx, scale);
    this.drawHint(ctx, scale);
  }

  private drawHint(ctx: CanvasRenderingContext2D, s: number): void {
    if (!this.hint.classList.contains('on')) return;
    const text = this.hint.textContent ?? '';
    ctx.save();
    ctx.font = `600 ${15 * s}px ${FONT}`;
    const w = ctx.measureText(text).width + 36 * s;
    const h = 40 * s;
    const x = ctx.canvas.width / 2 - w / 2;
    const y = 18 * s;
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
    const x = ctx.canvas.width - 18 * s - w;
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
