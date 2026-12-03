import { shownPercent } from './progress';

const FONT = 'ui-rounded, "Arial Rounded MT Bold", "SF Pro Rounded", system-ui, sans-serif';
const RING_R = 19;
const RING_LEN = 2 * Math.PI * RING_R;

/**
 * The HTML layer over the game: the wall's name with how clean it is, and a ring reticle in place of the cursor.
 * Styles live in index.html.
 */
export class Hud {
  private readonly card: HTMLDivElement;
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
    document.body.append(this.card, this.reticle);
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

  /** Paints the card into a 2D canvas, for screenshots of the WebGL canvas (which can't see the HTML layer). */
  drawInto(ctx: CanvasRenderingContext2D, scale: number): void {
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
