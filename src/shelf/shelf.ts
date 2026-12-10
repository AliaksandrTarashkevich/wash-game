import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ICON, ICONS } from '../hud';
import { woodTexture } from '../textures';
import type { Pose } from './hub';
import { SILHOUETTE_YAW, buildSilhouette } from './silhouette';
import { COMING, PLAQUE, POP, SHELF, plankTops, plaqueFor, plaqueStars, shelfBounds, shelfLayout, starsShown, type Spot } from './spots';

const FONT = 'ui-rounded, "Arial Rounded MT Bold", "SF Pro Rounded", system-ui, sans-serif';
const INK = '#6b4630';
/** The plaque's canvas, in px: twice its size on a 1536-wide screen, so the text stays crisp. */
const PX = { w: 1024, h: Math.round((1024 * PLAQUE.h) / PLAQUE.w) };
/** How far a figurine rises under the pointer, in meters, and how fast it eases there. */
const HOVER = { lift: 0.035, ease: 0.08 };
/** A silhouette shivers when clicked, for this long. */
const WIGGLE = 0.6;
/** The glow round a diorama under the pointer fades in, and out, over this long, in seconds. */
const GLOW_FADE = 0.12;
/**
 * A silhouette's color: dark, warm, a shadow of what is coming. Lit only a little by the room, so its shape shows
 * against the oak and nothing more.
 */
const SHADOW = { color: '#231a15', roughness: 0.9, env: 0.25 };


/**
 * The shelf on the desk: the title screen and the hub. Oak planks between two side boards (one plank on two legs for
 * a short shelf); on them the levels as figurines (the real dioramas, scaled down: each level's turntable is moved
 * here, main.ts) and a dark silhouette in the place of each level not built yet; on each plank's front edge, a plaque
 * per place with its name and best stars, or "Coming soon". It fades out (alpha hash: no sorting, shadows stay right)
 * while a diorama flies to the table.
 */
export class Shelf {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly plaques: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; stars: number; popFrom: number; pop: number }[] = [];
  private readonly shadows: (THREE.Group | null)[] = [];
  /** How tall what stands in each place is, above the plank: its figurine (set once it is known) or its silhouette. */
  private readonly heights: number[];
  /** How far each place's figurine stands turned (its level's Figurine.yaw). */
  private readonly yaws: number[];
  private readonly lift: number[];
  private readonly wiggles: number[];
  private hovered: number | null = null;
  /** The place that glows, and how much (0 to 1): a glow fades out before the next one fades in. */
  private glowAt: number | null = null;
  private glowK = 0;
  private readonly icons = new Image();
  /** The space the shelf takes with its figurines, for framing it. */
  readonly bounds: THREE.Box3;

  constructor(
    readonly spots: readonly Spot[],
    best: (id: string) => number,
  ) {
    this.lift = spots.map(() => 0);
    this.wiggles = spots.map(() => 0);
    this.heights = spots.map(() => 0);
    this.yaws = spots.map(() => 0);
    const layout = shelfLayout(spots.length);
    const { rows, length } = layout;
    this.bounds = shelfBounds(layout);
    const wood = woodTexture('#c09064', '#8d6340', '#dcb488', 29, 180);
    wood.repeat.set(1, 0.35);
    const oak = this.material(new THREE.MeshStandardMaterial({ map: wood, color: new THREE.Color(0.95, 0.9, 0.84), roughness: 0.58 }));
    const tops = plankTops(rows);
    for (const top of tops) {
      const plank = new THREE.Mesh(new RoundedBoxGeometry(length, SHELF.thick, SHELF.depth, 3, 0.018), oak);
      plank.position.set(SHELF.x, top - SHELF.thick / 2, SHELF.z);
      this.group.add(plank);
    }
    if (rows === 1) {
      // A lone plank stands on two legs.
      const legH = SHELF.top - SHELF.thick;
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new RoundedBoxGeometry(0.1, legH, SHELF.depth * 0.9, 3, 0.018), oak);
        leg.position.set(SHELF.x + side * (length / 2 - 0.16), legH / 2, SHELF.z);
        this.group.add(leg);
      }
    } else {
      // More planks stand between two side boards, from the desk to a little over the top plank.
      const sideH = tops[0] + SHELF.sideOver;
      const sideWood = wood.clone();
      sideWood.repeat.set(0.35, 1);
      sideWood.rotation = Math.PI / 2;
      sideWood.needsUpdate = true;
      const sideOak = this.material(new THREE.MeshStandardMaterial({ map: sideWood, color: new THREE.Color(0.9, 0.84, 0.77), roughness: 0.6 }));
      for (const side of [-1, 1]) {
        const board = new THREE.Mesh(new RoundedBoxGeometry(SHELF.side, sideH, SHELF.depth, 3, 0.016), sideOak);
        board.position.set(SHELF.x + side * (length / 2 + SHELF.side / 2), sideH / 2, SHELF.z);
        this.group.add(board);
      }
    }

    const backing = this.material(new THREE.MeshStandardMaterial({ map: wood, color: new THREE.Color(0.7, 0.62, 0.54), roughness: 0.6 }));
    const shadow = this.material(new THREE.MeshStandardMaterial({ color: SHADOW.color, roughness: SHADOW.roughness, envMapIntensity: SHADOW.env }));
    const front = SHELF.z + SHELF.depth / 2;
    spots.forEach((spot, i) => {
      // The plaque: a wooden backing on the plank's front edge, a cream label on it.
      const board = new THREE.Mesh(new RoundedBoxGeometry(PLAQUE.w, PLAQUE.h, PLAQUE.thick, 2, 0.006), backing);
      board.position.set(spot.x, spot.y - PLAQUE.h / 2 + 0.004, front + PLAQUE.thick / 2);
      const c = document.createElement('canvas');
      c.width = PX.w;
      c.height = PX.h;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('2D canvas is not available');
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(PLAQUE.w - 0.022, PLAQUE.h - 0.022),
        this.material(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 })),
      );
      label.position.set(spot.x, board.position.y, front + PLAQUE.thick + 0.0015);
      this.group.add(board, label);
      this.plaques.push({ ctx, tex, stars: best(spot.id), popFrom: 0, pop: Infinity });

      // A level not built yet stands as a dark silhouette of what is coming.
      if (spot.kind !== 'soon') {
        this.shadows.push(null);
        return;
      }
      const shape = COMING[spot.id]?.shape ?? 'lump';
      const figure = buildSilhouette(shape, shadow);
      figure.position.set(spot.x, spot.y, spot.z - 0.02);
      figure.rotation.y = SILHOUETTE_YAW[shape] ?? 0;
      this.heights[i] = new THREE.Box3().setFromObject(figure).max.y - spot.y;
      this.group.add(figure);
      this.shadows.push(figure);
    });
    this.group.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    this.icons.onload = () => this.plaques.forEach((_, i) => this.paint(i));
    this.icons.src = ICONS.url;
    this.plaques.forEach((_, i) => this.paint(i));
  }

  /** Fading materials use alpha hash: opacity dithers them away without sorting, and they never change program. */
  private material<T extends THREE.Material>(m: T): T {
    m.alphaHash = true;
    this.materials.push(m);
    return m;
  }

  /** Where a figurine stands in place i: its base on the plank (risen under the pointer), `scale` of its size. */
  pose(i: number, scale: number): Pose {
    const spot = this.spots[i];
    return { x: spot.x, y: spot.y + this.lift[i], z: spot.z - 0.02, scale, yaw: this.yaws[i], squash: 0 };
  }

  /** What stands in place i once its level is built: how tall above the plank, and how far it is turned. */
  setFigurine(i: number, height: number, yaw: number): void {
    this.heights[i] = height;
    this.yaws[i] = yaw;
  }

  /** The point just over what stands in place i (its figurine or silhouette, risen as it is now): where a hint points. */
  anchor(i: number, out: THREE.Vector3): THREE.Vector3 {
    const spot = this.spots[i];
    return out.set(spot.x, spot.y + this.heights[i] + this.lift[i] + 0.02, spot.z - 0.02);
  }

  /** The silhouette in place i (null: a level's figurine stands there). */
  silhouette(i: number): THREE.Group | null {
    return this.shadows[i];
  }

  /** How many stars plaque i shows right now: while new ones pop in, those that have. */
  shownStars(i: number): number {
    const p = this.plaques[i];
    return starsShown(p.stars, p.popFrom, p.pop);
  }

  /** Which place glows under the pointer, and how much (0 to 1). */
  get glow(): { spot: number | null; amount: number } {
    return { spot: this.glowAt, amount: this.glowK * this.glowK * (3 - 2 * this.glowK) };
  }

  /** 0 hides the shelf, 1 shows it all. */
  setOpacity(o: number): void {
    this.group.visible = o > 0;
    for (const m of this.materials) m.opacity = o;
  }

  /** The place under the pointer (null: none). Only places that do something on a click rise. */
  hover(i: number | null): void {
    this.hovered = i;
  }

  /** A silhouette shivers: not yet. */
  wiggle(i: number): void {
    this.wiggles[i] = WIGGLE;
  }

  /** New best stars on a plaque; with `pop`, the new ones pop in one by one. */
  setStars(i: number, stars: number, pop: boolean): void {
    const p = this.plaques[i];
    p.popFrom = pop ? p.stars : stars;
    p.pop = pop ? 0 : Infinity;
    p.stars = stars;
    this.paint(i);
  }

  /** Whether anything on the shelf still moves (a rise, a shiver, a star popping). */
  get busy(): boolean {
    return (
      this.lift.some((l, i) => Math.abs(l - this.liftTarget(i)) > 1e-4) ||
      this.wiggles.some((w) => w > 0) ||
      this.plaques.some((p) => p.pop < this.popEnd(p)) ||
      this.glowAt !== this.glowWanted() ||
      (this.glowAt !== null && this.glowK < 1)
    );
  }

  private liftTarget(i: number): number {
    return this.hovered === i && this.spots[i].kind !== 'soon' ? HOVER.lift : 0;
  }

  /** Only a place that does something on a click glows under the pointer. */
  private glowWanted(): number | null {
    return this.hovered !== null && this.spots[this.hovered].kind !== 'soon' ? this.hovered : null;
  }

  private popEnd(p: { stars: number; popFrom: number }): number {
    return (p.stars - p.popFrom) * POP.gap + POP.time;
  }

  update(dt: number): void {
    const want = this.glowWanted();
    if (this.glowAt !== want) {
      this.glowK = Math.max(0, this.glowK - dt / GLOW_FADE);
      if (this.glowK === 0) this.glowAt = want;
    } else if (want !== null) {
      this.glowK = Math.min(1, this.glowK + dt / GLOW_FADE);
    }
    this.spots.forEach((spot, i) => {
      const target = this.liftTarget(i);
      const k = 1 - Math.exp(-dt / HOVER.ease);
      this.lift[i] = Math.abs(target - this.lift[i]) < 1e-4 ? target : this.lift[i] + (target - this.lift[i]) * k;
      const figure = this.shadows[i];
      if (figure) {
        this.wiggles[i] = Math.max(0, this.wiggles[i] - dt);
        const w = this.wiggles[i] / WIGGLE;
        const shiver = w * w * Math.sin((1 - w) * WIGGLE * 40);
        figure.position.y = spot.y + this.lift[i];
        figure.scale.set(1 - 0.04 * shiver, 1 + 0.07 * shiver, 1 - 0.04 * shiver);
      }
      const p = this.plaques[i];
      if (p.pop < this.popEnd(p)) {
        p.pop += dt;
        this.paint(i);
      }
    });
  }

  /** Paints plaque i: the level's name over three stars; for a level not built yet, "Coming soon". */
  private paint(i: number): void {
    const { ctx, tex, stars, popFrom, pop } = this.plaques[i];
    const text = plaqueFor(this.spots[i], stars);
    const { w, h } = PX;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#fbf2e4';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#e4cfb0';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.roundRect(14, 14, w - 28, h - 28, 22);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (text.note) {
      ctx.fillStyle = '#9a7a60';
      ctx.font = `700 ${Math.round(h * 0.36)}px ${FONT}`;
      ctx.fillText(text.note, w / 2, h * 0.53);
    } else {
      ctx.fillStyle = INK;
      ctx.font = `700 ${Math.round(h * 0.33)}px ${FONT}`;
      ctx.fillText(text.title ?? '', w / 2, h * 0.31);
      if (!this.icons.complete || this.icons.naturalWidth === 0) {
        tex.needsUpdate = true;
        return;
      }
      const size = Math.round(h * 0.4);
      const gap = Math.round(size * 0.18);
      const x0 = w / 2 - (3 * size + 2 * gap) / 2;
      plaqueStars(text.stars ?? 0, popFrom, pop).forEach((layers, s) => {
        const cx = x0 + s * (size + gap) + size / 2;
        const cy = h * 0.7;
        for (const { gold, scale } of layers) {
          const icon = gold ? ICON.star : ICON.starOutline;
          const sz = size * scale;
          ctx.drawImage(this.icons, (icon % ICONS.cols) * ICONS.cell, Math.floor(icon / ICONS.cols) * ICONS.cell, ICONS.cell, ICONS.cell, cx - sz / 2, cy - sz / 2, sz, sz);
        }
      });
    }
    tex.needsUpdate = true;
  }
}
