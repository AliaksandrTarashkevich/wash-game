import { ICON, ICONS, iconStyle } from '../hud';
import { CALL_TO_ACTION, GAME_TITLE } from './menu';

const FONT = 'ui-rounded, "Arial Rounded MT Bold", "SF Pro Rounded", system-ui, sans-serif';
const INK = '#6b4630';
const CREAM = '#fff8ee';
/** The water blue of the menu: the name, and what a click does. */
const BLUE = { title: '#2f7fc4', action: '#2678b8' };

/** Sizes in CSS px, for drawInto. Keep in step with index.html. */
const TITLE = { top: 22, size: 64, stroke: 10 };
const COUNTER = { top: 18, right: 18, h: 56, padL: 12, padR: 20, icon: 34, gap: 8, font: 24 };
const CTA = { bottom: 22, h: 52, padL: 14, padR: 26, icon: 30, gap: 10, font: 20 };
/** The arrow: its box, how far its box's top sits above the point it shows (CSS margin-top), and its bob at rest. */
const ARROW = { w: 46, h: 58, lift: 64, bob: 5 };
const CARD = { min: 152, padX: 16, padTop: 11, padBottom: 13, gap: 6, title: 22, titleFont: 17, star: 22, starGap: 3, action: 26, actionFont: 13, actionPad: 12, radius: 18, tail: 9, above: 14 };

/** A fat arrow pointing down, in a 46×58 box: gold, outlined in ink, a glint down its shaft. */
const ARROW_PATH = 'M15 4H31Q34 4 34 7V30H41L23 54L5 30H12V7Q12 4 15 4Z';
const ARROW_GLINT = 'M16.5 9V26';
const ARROW_LOOK = { fill: '#ffc83d', stroke: INK, width: 3, glint: '#fff1c2' };

/** A point of the game view: 0–1 across from the left, 0–1 down from the top. */
export interface ViewPoint {
  x: number;
  y: number;
}

/** What the card over a diorama says. */
export interface MenuCard {
  title: string;
  stars: number;
  action: string;
}

/**
 * The title screen's HTML layer over the shelf: the game's name, the stars earned in the corner, the call to action at
 * the bottom, a bouncing arrow over the playable diorama on the first visit, and a card over the diorama under the
 * pointer. Shown only on the shelf (setOn); the arrow and the card are placed at points of the game view, which may
 * be letterboxed in fixed-size shots. drawInto paints the same into screenshots. Styles live in index.html.
 */
export class ShelfMenu {
  private readonly root: HTMLDivElement;
  private readonly counter: HTMLDivElement;
  private readonly count: HTMLSpanElement;
  private readonly arrow: HTMLDivElement;
  private readonly card: HTMLDivElement;
  private readonly icons = new Image();
  private on = false;
  private counted: string | null = null;
  private arrowAt: ViewPoint | null = null;
  private cardText: MenuCard | null = null;
  private cardAt: ViewPoint | null = null;
  /** The last place written to the page, so a still frame writes nothing. */
  private readonly placed = new Map<HTMLElement, string>();

  constructor(private readonly gameRect: () => DOMRect) {
    this.root = document.createElement('div');
    this.root.className = 'menu';
    this.root.inert = true;
    this.root.innerHTML = `
      <h1 class="menu-title"></h1>
      <div class="menu-stars" role="img"><span class="icon" style="${iconStyle(ICON.star, COUNTER.icon)}"></span><span class="count"></span></div>
      <div class="menu-cta"><span class="icon" style="${iconStyle(ICON.drop, CTA.icon)}"></span><span class="text"></span></div>
      <div class="menu-arrow" aria-hidden="true"><svg viewBox="0 0 ${ARROW.w} ${ARROW.h}">
        <path d="${ARROW_PATH}" fill="${ARROW_LOOK.fill}" stroke="${ARROW_LOOK.stroke}" stroke-width="${ARROW_LOOK.width}" stroke-linejoin="round"/>
        <path d="${ARROW_GLINT}" stroke="${ARROW_LOOK.glint}" stroke-width="3" stroke-linecap="round"/></svg></div>
      <div class="menu-card" aria-hidden="true"><div class="title"></div><div class="stars"><span class="star"></span><span class="star"></span><span class="star"></span></div><div class="action"></div></div>`;
    (this.root.querySelector('.menu-title') as HTMLHeadingElement).textContent = GAME_TITLE;
    (this.root.querySelector('.menu-cta .text') as HTMLSpanElement).textContent = CALL_TO_ACTION;
    this.counter = this.root.querySelector('.menu-stars') as HTMLDivElement;
    this.count = this.counter.querySelector('.count') as HTMLSpanElement;
    this.arrow = this.root.querySelector('.menu-arrow') as HTMLDivElement;
    this.card = this.root.querySelector('.menu-card') as HTMLDivElement;
    this.icons.src = ICONS.url;
    document.body.append(this.root);
  }

  /** Shown on the shelf only: it fades in and out, and at the table nothing of it can be reached. */
  setOn(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.root.classList.toggle('on', on);
    this.root.inert = !on;
  }

  /** The stars earned, out of all there are ("2 / 9"); a new count bumps while the menu shows. */
  setCounter(c: { text: string; label: string }): void {
    if (c.text === this.counted) return;
    const bump = this.counted !== null && this.on;
    this.counted = c.text;
    this.count.textContent = c.text;
    this.counter.setAttribute('aria-label', c.label);
    if (!bump) return;
    this.counter.classList.remove('up');
    void this.counter.offsetWidth;
    this.counter.classList.add('up');
  }

  /** The arrow over the playable diorama on the first visit, pointing down at `at`; null hides it. */
  pointAt(at: ViewPoint | null): void {
    this.arrowAt = at;
    this.arrow.classList.toggle('on', at !== null);
    if (at) this.place(this.arrow, at);
  }

  /** The card over a diorama, its tail at `at`; null fades it out where it was. */
  showCard(card: MenuCard | null, at: ViewPoint | null): void {
    const was = this.cardText;
    this.cardText = card;
    this.cardAt = card ? at : null;
    this.card.classList.toggle('on', card !== null && at !== null);
    if (!card || !at) return;
    if (!was || was.title !== card.title || was.stars !== card.stars || was.action !== card.action) {
      (this.card.querySelector('.title') as HTMLDivElement).textContent = card.title;
      (this.card.querySelector('.action') as HTMLDivElement).textContent = card.action;
      this.card.querySelectorAll('.star').forEach((el, i) => el.setAttribute('style', iconStyle(i < card.stars ? ICON.star : ICON.starOutline, CARD.star)));
    }
    this.place(this.card, at);
  }

  /** Puts an element's anchor at a point of the game view, in page px. */
  private place(el: HTMLElement, at: ViewPoint): void {
    const r = this.gameRect();
    const left = `${(r.left + at.x * r.width).toFixed(1)}px`;
    const top = `${(r.top + at.y * r.height).toFixed(1)}px`;
    const key = `${left} ${top}`;
    if (this.placed.get(el) === key) return;
    this.placed.set(el, key);
    el.style.left = left;
    el.style.top = top;
  }

  /** Paints what shows of the menu into a 2D canvas over the game view, `s` canvas px per CSS px (for screenshots). */
  drawInto(ctx: CanvasRenderingContext2D, s: number): void {
    if (!this.on) return;
    this.drawTitle(ctx, s);
    this.drawCounter(ctx, s);
    this.drawCta(ctx, s);
    if (this.arrowAt) this.drawArrow(ctx, s, this.arrowAt);
    if (this.cardText && this.cardAt) this.drawCard(ctx, s, this.cardText, this.cardAt);
  }

  /** An icon of the sheet, `size` px square, its top left at (x, y). */
  private icon(ctx: CanvasRenderingContext2D, icon: number, x: number, y: number, size: number): void {
    if (!this.icons.complete || this.icons.naturalWidth === 0) return;
    ctx.drawImage(this.icons, (icon % ICONS.cols) * ICONS.cell, Math.floor(icon / ICONS.cols) * ICONS.cell, ICONS.cell, ICONS.cell, x, y, size, size);
  }

  /** A rounded box with the HUD's soft shadow. */
  private box(ctx: CanvasRenderingContext2D, s: number, x: number, y: number, w: number, h: number, r: number, fill: string, shadow: [number, number, number]): void {
    ctx.save();
    ctx.shadowColor = `rgba(120, 60, 30, ${shadow[2]})`;
    ctx.shadowBlur = shadow[1] * s;
    ctx.shadowOffsetY = shadow[0] * s;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
    ctx.restore();
  }

  private drawTitle(ctx: CanvasRenderingContext2D, s: number): void {
    ctx.save();
    ctx.font = `800 ${TITLE.size * s}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const x = ctx.canvas.width / 2;
    const y = (TITLE.top + TITLE.size / 2) * s;
    ctx.lineJoin = 'round';
    ctx.lineWidth = TITLE.stroke * s;
    ctx.strokeStyle = CREAM;
    ctx.shadowColor = 'rgba(120, 60, 30, 0.24)';
    ctx.shadowBlur = 16 * s;
    ctx.shadowOffsetY = 6 * s;
    ctx.strokeText(GAME_TITLE, x, y);
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = BLUE.title;
    ctx.fillText(GAME_TITLE, x, y);
    ctx.restore();
  }

  private drawCounter(ctx: CanvasRenderingContext2D, s: number): void {
    const text = this.counted ?? '';
    ctx.save();
    ctx.font = `700 ${COUNTER.font * s}px ${FONT}`;
    const w = (COUNTER.padL + COUNTER.icon + COUNTER.gap + COUNTER.padR) * s + ctx.measureText(text).width;
    const h = COUNTER.h * s;
    const x = ctx.canvas.width - COUNTER.right * s - w;
    const y = COUNTER.top * s;
    this.box(ctx, s, x, y, w, h, h / 2, 'rgba(255, 248, 238, 0.92)', [6, 18, 0.18]);
    this.icon(ctx, ICON.star, x + COUNTER.padL * s, y + (h - COUNTER.icon * s) / 2, COUNTER.icon * s);
    ctx.fillStyle = INK;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + (COUNTER.padL + COUNTER.icon + COUNTER.gap) * s, y + h / 2 + 1 * s);
    ctx.restore();
  }

  private drawCta(ctx: CanvasRenderingContext2D, s: number): void {
    ctx.save();
    ctx.font = `700 ${CTA.font * s}px ${FONT}`;
    const w = (CTA.padL + CTA.icon + CTA.gap + CTA.padR) * s + ctx.measureText(CALL_TO_ACTION).width;
    const h = CTA.h * s;
    const x = ctx.canvas.width / 2 - w / 2;
    const y = ctx.canvas.height - CTA.bottom * s - h;
    this.box(ctx, s, x, y, w, h, h / 2, 'rgba(255, 248, 238, 0.95)', [6, 18, 0.2]);
    this.icon(ctx, ICON.drop, x + CTA.padL * s, y + (h - CTA.icon * s) / 2, CTA.icon * s);
    ctx.fillStyle = INK;
    ctx.textBaseline = 'middle';
    ctx.fillText(CALL_TO_ACTION, x + (CTA.padL + CTA.icon + CTA.gap) * s, y + h / 2 + 1 * s);
    ctx.restore();
  }

  private drawArrow(ctx: CanvasRenderingContext2D, s: number, at: ViewPoint): void {
    ctx.save();
    ctx.translate(at.x * ctx.canvas.width - (ARROW.w / 2) * s, at.y * ctx.canvas.height - (ARROW.lift + ARROW.bob) * s);
    ctx.scale(s, s);
    const body = new Path2D(ARROW_PATH);
    ctx.save();
    ctx.shadowColor = 'rgba(120, 60, 30, 0.3)';
    ctx.shadowBlur = 5 * s;
    ctx.shadowOffsetY = 4 * s;
    ctx.fillStyle = ARROW_LOOK.fill;
    ctx.fill(body);
    ctx.restore();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = ARROW_LOOK.width;
    ctx.strokeStyle = ARROW_LOOK.stroke;
    ctx.stroke(body);
    ctx.strokeStyle = ARROW_LOOK.glint;
    ctx.stroke(new Path2D(ARROW_GLINT));
    ctx.restore();
  }

  private drawCard(ctx: CanvasRenderingContext2D, s: number, card: MenuCard, at: ViewPoint): void {
    const C = CARD;
    ctx.save();
    ctx.font = `700 ${C.titleFont * s}px ${FONT}`;
    const titleW = ctx.measureText(card.title).width;
    ctx.font = `700 ${C.actionFont * s}px ${FONT}`;
    const actionW = ctx.measureText(card.action).width + 2 * C.actionPad * s;
    const starsW = (3 * C.star + 2 * C.starGap) * s;
    const w = Math.max(C.min * s, Math.max(titleW, actionW, starsW) + 2 * C.padX * s);
    const h = (C.padTop + C.title + C.gap + C.star + C.gap + C.action + C.padBottom) * s;
    const cx = at.x * ctx.canvas.width;
    const x = cx - w / 2;
    const y = at.y * ctx.canvas.height - C.above * s - h;
    // The card and its tail, pointing down at the diorama.
    ctx.save();
    ctx.shadowColor = 'rgba(120, 60, 30, 0.22)';
    ctx.shadowBlur = 22 * s;
    ctx.shadowOffsetY = 8 * s;
    ctx.fillStyle = CREAM;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, C.radius * s);
    ctx.moveTo(cx - C.tail * s, y + h - 1 * s);
    ctx.lineTo(cx + C.tail * s, y + h - 1 * s);
    ctx.lineTo(cx, y + h + (C.tail - 1) * s);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK;
    ctx.font = `700 ${C.titleFont * s}px ${FONT}`;
    let row = y + C.padTop * s;
    ctx.fillText(card.title, cx, row + (C.title / 2) * s);
    row += (C.title + C.gap) * s;
    for (let i = 0; i < 3; i++) {
      this.icon(ctx, i < card.stars ? ICON.star : ICON.starOutline, cx - starsW / 2 + i * (C.star + C.starGap) * s, row, C.star * s);
    }
    row += (C.star + C.gap) * s;
    ctx.fillStyle = BLUE.action;
    ctx.beginPath();
    ctx.roundRect(cx - actionW / 2, row, actionW, C.action * s, (C.action / 2) * s);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${C.actionFont * s}px ${FONT}`;
    ctx.fillText(card.action, cx, row + (C.action / 2) * s + 0.5 * s);
    ctx.restore();
  }
}
