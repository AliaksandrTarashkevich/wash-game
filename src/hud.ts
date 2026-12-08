import { shownPercent } from './progress';
import { NOZZLE_BAR, type Nozzle } from './spray/nozzles';

const FONT = 'ui-rounded, "Arial Rounded MT Bold", "SF Pro Rounded", system-ui, sans-serif';
const RING_R = 19;
const RING_LEN = 2 * Math.PI * RING_R;
/** The icon sheet (tools/icons.py): cells of 128 px, five across. Shown at half size. */
const ICONS = { url: `${import.meta.env.BASE_URL}ui/icons.png`, cell: 128, cols: 5, shown: 48 };
/** The nozzle bar's buttons, in CSS px: size and gap, for drawInto. Keep in step with index.html. */
const BAR = { button: 76, gap: 8, pad: 8, bottom: 16 };

/** CSS background for an icon of the sheet at the shown size. */
function iconStyle(icon: number): string {
  const s = ICONS.shown;
  const x = -(icon % ICONS.cols) * s;
  const y = -Math.floor(icon / ICONS.cols) * s;
  return `background-image: url(${ICONS.url}); background-size: ${ICONS.cols * s}px auto; background-position: ${x}px ${y}px`;
}

/**
 * The HTML layer over the game: the wall's name with how clean it is, a ring reticle in place of the cursor, and the
 * nozzle bar. Styles live in index.html. Everything the player can click carries the class `ui`.
 */
export class Hud {
  /** Called when the player picks a nozzle on the bar. */
  onNozzle: ((n: Nozzle) => void) | null = null;
  private readonly card: HTMLDivElement;
  private readonly bar: HTMLDivElement;
  private readonly icons = new Image();
  private nozzle: Nozzle['id'] | null = null;
  private readonly fill: SVGCircleElement;
  private readonly pct: HTMLDivElement;
  private readonly reticle: HTMLDivElement;
  private percent = 0;
  private readonly name: string;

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
    this.icons.src = ICONS.url;
    document.body.append(this.card, this.bar, this.reticle);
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
    this.drawBar(ctx, scale);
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
}
