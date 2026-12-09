import { ICON, ICONS, iconStyle } from '../hud';
import type { SoapStep } from './soap';

/** The badge's own styles, in the HUD's colors and type (index.html): a small pill under the parts list. */
const CSS = `
.soap-badge {
  position: fixed; left: 18px; top: 160px; display: flex; align-items: center; gap: 6px; padding: 4px 12px 4px 6px;
  border-radius: 16px; background: rgba(255, 248, 238, 0.86); box-shadow: 0 6px 18px rgba(120, 60, 30, 0.14);
  color: var(--ink); font: 700 13px/20px var(--round); user-select: none; pointer-events: none;
  transition: opacity 0.4s, visibility 0.4s;
}
.soap-badge .step { display: flex; align-items: center; gap: 4px; opacity: 0.4; transition: opacity 0.35s; }
.soap-badge .step.on { opacity: 1; }
.soap-badge .step.done { opacity: 0.62; }
.soap-badge .icon { flex: none; width: 22px; height: 22px; }
.soap-badge .arrow { opacity: 0.35; }
.soap-badge .check {
  position: relative; flex: none; width: 14px; height: 14px; border-radius: 50%; box-sizing: border-box;
  background: #39b36b; transform: scale(0); transition: transform 0.25s;
}
.soap-badge .check::after {
  content: ''; position: absolute; left: 4.5px; top: 2px; width: 3px; height: 6px; border: solid #fff;
  border-width: 0 2px 2px 0; transform: rotate(45deg);
}
.soap-badge .step.done .check { transform: scale(1); animation: tick-pop 0.35s ease-out; }
body.shelf .soap-badge { opacity: 0; visibility: hidden; }
`;

/** Icon size and the gap under the parts list, CSS px. */
const BADGE = { icon: 22, below: 8 };

/** Which of the two steps shows lit (on), ticked (done) or waiting, at each step of the wash. */
export function badgeState(step: SoapStep): { soap: 'on' | 'done'; rinse: 'on' | 'done' | 'off' } {
  if (step === 'soap') return { soap: 'on', rinse: 'off' };
  if (step === 'done') return { soap: 'done', rinse: 'done' };
  // In the pause the soap is ticked and the rinse lights up as the water comes on.
  return { soap: 'done', rinse: 'on' };
}

/**
 * The two stages at a glance, under the parts list: Soap › Rinse, the one under way lit, a finished one ticked. The
 * HUD itself is left as it is; the badge follows the list's height.
 */
export class SoapBadge {
  readonly el: HTMLDivElement;
  private step: SoapStep = 'soap';
  private readonly icons = new Image();
  private readonly list: Element | null;

  constructor() {
    if (!document.getElementById('soap-badge-css')) {
      const style = document.createElement('style');
      style.id = 'soap-badge-css';
      style.textContent = CSS;
      document.head.append(style);
    }
    this.el = document.createElement('div');
    this.el.className = 'soap-badge';
    this.el.setAttribute('role', 'status');
    const step = (id: string, icon: number, label: string) =>
      `<span class="step ${id}"><span class="icon" style="${iconStyle(icon, BADGE.icon)}"></span><span class="label">${label}</span><span class="check"></span></span>`;
    this.el.innerHTML = `${step('soap', ICON.soap, 'Soap')}<span class="arrow">›</span>${step('rinse', ICON.drop, 'Rinse')}`;
    document.body.append(this.el);
    this.icons.src = ICONS.url;
    this.list = document.querySelector('.parts');
    if (this.list) new ResizeObserver(() => this.place()).observe(this.list);
    this.place();
    this.set('soap');
  }

  set(step: SoapStep): void {
    this.step = step;
    const s = badgeState(step);
    for (const id of ['soap', 'rinse'] as const) {
      const el = this.el.querySelector(`.step.${id}`);
      el?.classList.toggle('on', s[id] === 'on');
      el?.classList.toggle('done', s[id] === 'done');
    }
    this.el.setAttribute('aria-label', step === 'soap' ? 'Soap first, then rinse' : step === 'done' ? 'Soaped and rinsed' : 'Soaped; now rinse');
  }

  /** Paints the badge into a 2D canvas, as the HUD paints itself for screenshots (Hud.drawInto). */
  drawInto(ctx: CanvasRenderingContext2D, s: number): void {
    if (document.body.classList.contains('shelf')) return;
    const r = this.el.getBoundingClientRect();
    ctx.save();
    ctx.shadowColor = 'rgba(120, 60, 30, 0.14)';
    ctx.shadowBlur = 18 * s;
    ctx.shadowOffsetY = 6 * s;
    ctx.fillStyle = 'rgba(255, 248, 238, 0.86)';
    ctx.beginPath();
    ctx.roundRect(r.left * s, r.top * s, r.width * s, r.height * s, 16 * s);
    ctx.fill();
    ctx.restore();
    const state = badgeState(this.step);
    const box = (sel: string) => this.el.querySelector(sel)?.getBoundingClientRect() ?? null;
    ctx.save();
    ctx.fillStyle = '#6b4630';
    ctx.font = `bold ${13 * s}px ui-rounded, "Arial Rounded MT Bold", "SF Pro Rounded", system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    for (const [id, icon] of [
      ['soap', ICON.soap],
      ['rinse', ICON.drop],
    ] as const) {
      const st = state[id];
      ctx.globalAlpha = st === 'on' ? 1 : st === 'done' ? 0.62 : 0.4;
      const ib = box(`.step.${id} .icon`);
      if (ib && this.icons.complete) {
        const sx = (icon % ICONS.cols) * ICONS.cell;
        const sy = Math.floor(icon / ICONS.cols) * ICONS.cell;
        ctx.drawImage(this.icons, sx, sy, ICONS.cell, ICONS.cell, ib.left * s, ib.top * s, ib.width * s, ib.height * s);
      }
      const lb = box(`.step.${id} .label`);
      if (lb) ctx.fillText(id === 'soap' ? 'Soap' : 'Rinse', lb.left * s, (lb.top + lb.height / 2) * s);
      const cb = box(`.step.${id} .check`);
      if (cb && st === 'done') {
        const cx = (cb.left + cb.width / 2) * s;
        const cy = (cb.top + cb.height / 2) * s;
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#39b36b';
        ctx.beginPath();
        ctx.arc(cx, cy, 7 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2 * s;
        ctx.beginPath();
        ctx.moveTo(cx - 3 * s, cy);
        ctx.lineTo(cx - 0.8 * s, cy + 2.4 * s);
        ctx.lineTo(cx + 3.2 * s, cy - 2.6 * s);
        ctx.stroke();
        ctx.fillStyle = '#6b4630';
      }
    }
    const ab = box('.arrow');
    if (ab) {
      ctx.globalAlpha = 0.35;
      ctx.fillText('›', ab.left * s, (ab.top + ab.height / 2) * s);
    }
    ctx.restore();
  }

  /** Under the parts list, which grows with the level's parts. */
  private place(): void {
    const top = this.list ? this.list.getBoundingClientRect().bottom + BADGE.below : 160;
    this.el.style.top = `${Math.round(top)}px`;
  }
}
