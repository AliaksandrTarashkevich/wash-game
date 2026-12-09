import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ICON, ICONS } from '../hud';
import { woodTexture } from '../textures';
import { clothGeometry, type ClothShape } from './cloth';
import type { Pose } from './hub';
import { RIBBON } from './menu';
import { PLAQUE, POP, SHELF, plaqueFor, plaqueStars, starsShown, type Spot } from './spots';

const FONT = 'ui-rounded, "Arial Rounded MT Bold", "SF Pro Rounded", system-ui, sans-serif';
const INK = '#6b4630';
/** The plaque's canvas, in px: twice its size on a 1536-wide screen, so the text stays crisp. */
const PX = { w: 1024, h: Math.round((1024 * PLAQUE.h) / PLAQUE.w) };
/** How far a figurine (or its cloth) rises under the pointer, in meters, and how fast it eases there. */
const HOVER = { lift: 0.035, ease: 0.08 };
/** A covered spot shivers when clicked, for this long. */
const WIGGLE = 0.6;
/** The glow round a diorama under the pointer fades in, and out, over this long, in seconds. */
const GLOW_FADE = 0.12;
/**
 * The "Coming soon" ribbon across the cloth of a level not built yet, in meters: its length and width, how high its
 * middle runs above the plank, how far it stands off the cloth, how deep its swallowtail ends are cut, and its tilt
 * (radians, every other one the other way). It is cast onto the cloth in `cols` columns.
 */
const RIBBON_LOOK = { w: 0.46, h: 0.082, y: 0.1, gap: 0.008, notch: 0.034, tilt: 0.07, cols: 40, color: ['#2f86d0', '#1f64a6'] };

/** The cloth's color and shape over each level not on the table. */
const COVER: Record<string, { shape: ClothShape; color: string; yaw: number }> = {
  pig: { shape: 'pig', color: '#9a5d57', yaw: -0.55 },
  cottage: { shape: 'cottage', color: '#6c7c5d', yaw: 0.3 },
  wall: { shape: 'wall', color: '#9e8a6e', yaw: 0.25 },
};
const COVER_ANY = { shape: 'lump' as ClothShape, color: '#9e8a6e', yaw: 0 };

/** A plain weave, as a bump map: threads over and under, a few hundred across a cloth. */
function weave(): THREE.CanvasTexture {
  const n = 64;
  const c = document.createElement('canvas');
  c.width = n;
  c.height = n;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, n, n);
  const cell = n / 8;
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      // Each crossing: the thread on top runs one way, and bulges in its middle.
      const across = (i + j) % 2 === 0;
      const g = across ? ctx.createLinearGradient(0, j * cell, 0, (j + 1) * cell) : ctx.createLinearGradient(i * cell, 0, (i + 1) * cell, 0);
      g.addColorStop(0, '#5a5a5a');
      g.addColorStop(0.5, '#d0d0d0');
      g.addColorStop(1, '#5a5a5a');
      ctx.fillStyle = g;
      ctx.fillRect(i * cell, j * cell, cell, cell);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(40, 40);
  t.anisotropy = 8;
  return t;
}

/** The ribbon's cloth: a blue band, a stitched seam along each edge, and the words in cream. */
function ribbonTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = Math.round((w * RIBBON_LOOK.h) / RIBBON_LOOK.w);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  const band = ctx.createLinearGradient(0, 0, 0, h);
  band.addColorStop(0, RIBBON_LOOK.color[0]);
  band.addColorStop(1, RIBBON_LOOK.color[1]);
  ctx.fillStyle = band;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(255, 248, 238, 0.55)';
  ctx.lineWidth = 5;
  ctx.setLineDash([22, 14]);
  for (const f of [0.14, 0.86]) {
    ctx.beginPath();
    ctx.moveTo(0, h * f);
    ctx.lineTo(w, h * f);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.font = `800 ${Math.round(h * 0.42)}px ${FONT}`;
  ctx.letterSpacing = `${Math.round(h * 0.05)}px`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const words = RIBBON.toUpperCase();
  ctx.fillStyle = 'rgba(16, 52, 92, 0.4)';
  ctx.fillText(words, w / 2, h * 0.54 + 4);
  ctx.fillStyle = '#fff8ee';
  ctx.fillText(words, w / 2, h * 0.54);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * A ribbon across the front of a cloth, as if tied round it: a strip in three rows, each column cast onto the cloth
 * from the front and set a little off it, so it follows the drape; its ends cut in a swallowtail. Made in the cloth's
 * own space (the cloth placed, its parent not moved yet), to ride along when the cloth lifts or shivers.
 */
function ribbonOn(cloth: THREE.Mesh, x: number, tilt: number, material: THREE.Material): THREE.Mesh {
  const { w, h, y, gap, notch, cols } = RIBBON_LOOK;
  cloth.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  const toward = new THREE.Vector3(0, 0, -1);
  const from = new THREE.Vector3();
  const rows = [0, 0.5, 1];
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  const at: { x: number; y: number }[][] = [];
  const depth: (number | null)[][] = [];
  const uv: number[] = [];
  for (const v of rows) {
    const row: { x: number; y: number }[] = [];
    const zs: (number | null)[] = [];
    for (let k = 0; k <= cols; k++) {
      // The swallowtail: the middle of each end sits back along the strip.
      const end = v === 0.5 && (k === 0 || k === cols);
      const u = end ? (k === 0 ? notch / w : 1 - notch / w) : k / cols;
      const along = (u - 0.5) * w;
      const across = (v - 0.5) * h;
      const p = { x: x + along * cos - across * sin, y: SHELF.top + y + along * sin + across * cos };
      ray.set(from.set(p.x, p.y, SHELF.z + 2), toward);
      zs.push(ray.intersectObject(cloth, false)[0]?.point.z ?? null);
      row.push(p);
      uv.push(u, v);
    }
    at.push(row);
    depth.push(zs);
  }
  // Where a ray misses (past the cloth's side), the strip keeps the depth of the nearest hit; then it is eased along
  // its length, never into the cloth.
  const position: number[] = [];
  const local = new THREE.Vector3();
  at.forEach((row, j) => {
    const zs = depth[j];
    const hits = zs.flatMap((z, k) => (z === null ? [] : [k]));
    const filled = zs.map((z, k) => {
      if (z !== null) return z;
      if (hits.length === 0) return cloth.position.z + 0.2;
      const near = hits.reduce((a, b) => (Math.abs(b - k) < Math.abs(a - k) ? b : a));
      return zs[near] as number;
    });
    row.forEach((p, k) => {
      const window = filled.slice(Math.max(0, k - 2), k + 3);
      const eased = window.reduce((a, b) => a + b, 0) / window.length;
      local.set(p.x, p.y, Math.max(eased, filled[k]) + gap);
      cloth.worldToLocal(local);
      position.push(local.x, local.y, local.z);
    });
  });
  const index: number[] = [];
  const n = cols + 1;
  for (let j = 0; j < rows.length - 1; j++) {
    for (let k = 0; k < cols; k++) {
      const a = j * n + k;
      const c = a + n;
      index.push(a, a + 1, c + 1, a, c + 1, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, material);
}

/** The figurine of the level on the table stands turned a little toward the middle. */
const LIVE_YAW: Record<string, number> = { wall: 0.32 };

/**
 * The shelf on the desk: the title screen and the hub. An oak plank on two legs; on it, the level on the table as a
 * figurine (the real diorama, scaled down: the turntable is moved here, not built twice) and a cloth over every other
 * spot; on the plank's front edge, a plaque per spot with its name and best stars, or "Soon". It fades out (alpha
 * hash: no sorting, shadows stay right) while a diorama flies to the table.
 */
export class Shelf {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly plaques: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; stars: number; popFrom: number; pop: number }[] = [];
  private readonly covers: (THREE.Mesh | null)[] = [];
  /** How tall what stands in each spot is, above the plank: the figurine (set once it is known), or the cloth. */
  private readonly heights: number[];
  private readonly lift: number[];
  private readonly wiggles: number[];
  private hovered: number | null = null;
  /** The spot that glows, and how much (0 to 1): a glow fades out before the next one fades in. */
  private glowAt: number | null = null;
  private glowK = 0;
  private readonly icons = new Image();

  constructor(
    readonly spots: readonly Spot[],
    best: (id: string) => number,
  ) {
    this.lift = spots.map(() => 0);
    this.wiggles = spots.map(() => 0);
    this.heights = spots.map(() => 0);
    const wood = woodTexture('#c09064', '#8d6340', '#dcb488', 29, 180);
    wood.repeat.set(1, 0.35);
    const oak = this.material(new THREE.MeshStandardMaterial({ map: wood, color: new THREE.Color(0.95, 0.9, 0.84), roughness: 0.58 }));
    const plank = new THREE.Mesh(new RoundedBoxGeometry(SHELF.length, SHELF.thick, SHELF.depth, 3, 0.018), oak);
    plank.position.set(SHELF.x, SHELF.top - SHELF.thick / 2, SHELF.z);
    const legH = SHELF.top - SHELF.thick;
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new RoundedBoxGeometry(0.1, legH, SHELF.depth * 0.9, 3, 0.018), oak);
      leg.position.set(SHELF.x + side * (SHELF.length / 2 - 0.16), legH / 2, SHELF.z);
      this.group.add(leg);
    }
    this.group.add(plank);

    const threads = weave();
    const ribbon = spots.some((s) => s.kind === 'soon') ? ribbonTexture() : null;
    const backing = this.material(new THREE.MeshStandardMaterial({ map: wood, color: new THREE.Color(0.7, 0.62, 0.54), roughness: 0.6 }));
    const front = SHELF.z + SHELF.depth / 2;
    spots.forEach((spot, i) => {
      // The plaque: a wooden backing on the plank's front edge, a cream label on it.
      const board = new THREE.Mesh(new RoundedBoxGeometry(PLAQUE.w, PLAQUE.h, PLAQUE.thick, 2, 0.006), backing);
      board.position.set(spot.x, SHELF.top - PLAQUE.h / 2 + 0.004, front + PLAQUE.thick / 2);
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

      // Every spot but the live one is under a cloth.
      if (spot.kind === 'live') {
        this.covers.push(null);
        return;
      }
      const cover = COVER[spot.id] ?? COVER_ANY;
      const color = new THREE.Color(cover.color);
      const cloth = new THREE.Mesh(
        clothGeometry(cover.shape),
        this.material(
          new THREE.MeshPhysicalMaterial({
            color,
            roughness: 1,
            sheen: 0.55,
            sheenRoughness: 0.55,
            sheenColor: color.clone().lerp(new THREE.Color('#fff2e2'), 0.3),
            bumpMap: threads,
            bumpScale: 0.35,
          }),
        ),
      );
      cloth.position.set(spot.x, SHELF.top, SHELF.z - 0.02);
      cloth.rotation.y = cover.yaw;
      cloth.geometry.computeBoundingBox();
      this.heights[i] = cloth.geometry.boundingBox?.max.y ?? 0;
      // A level not built yet wears a ribbon: coming soon.
      if (spot.kind === 'soon' && ribbon) {
        const look = this.material(new THREE.MeshStandardMaterial({ map: ribbon, roughness: 0.55, emissive: '#ffffff', emissiveMap: ribbon, emissiveIntensity: 0.2 }));
        cloth.add(ribbonOn(cloth, spot.x, (i % 2 === 0 ? 1 : -1) * RIBBON_LOOK.tilt, look));
      }
      this.group.add(cloth);
      this.covers.push(cloth);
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

  /** Where the live level's diorama stands in spot i: its base on the plank, `scale` of its size, raised `lift` (its own LIFT, scaled). */
  pose(i: number, scale: number, lift: number): Pose {
    const spot = this.spots[i];
    return { x: spot.x, y: SHELF.top + scale * lift + this.lift[i], z: SHELF.z - 0.02, scale, yaw: LIVE_YAW[spot.id] ?? 0 };
  }

  /** How tall the live level's figurine stands above the plank, once it is known. */
  setLiveHeight(h: number): void {
    const i = this.spots.findIndex((s) => s.kind === 'live');
    if (i >= 0) this.heights[i] = h;
  }

  /** The point just over what stands in spot i (its figurine or its cloth, risen as it is now): where a hint points. */
  anchor(i: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.spots[i].x, SHELF.top + this.heights[i] + this.lift[i] + 0.02, SHELF.z - 0.02);
  }

  /** The cloth over spot i (null: the live level's figurine stands there). */
  cover(i: number): THREE.Mesh | null {
    return this.covers[i];
  }

  /** How many stars plaque i shows right now: while new ones pop in, those that have. */
  shownStars(i: number): number {
    const p = this.plaques[i];
    return starsShown(p.stars, p.popFrom, p.pop);
  }

  /** Which spot glows under the pointer, and how much (0 to 1). */
  get glow(): { spot: number | null; amount: number } {
    return { spot: this.glowAt, amount: this.glowK * this.glowK * (3 - 2 * this.glowK) };
  }

  /** 0 hides the shelf, 1 shows it all. */
  setOpacity(o: number): void {
    this.group.visible = o > 0;
    for (const m of this.materials) m.opacity = o;
  }

  /** The spot under the pointer (null: none). Only spots that do something on a click rise. */
  hover(i: number | null): void {
    this.hovered = i;
  }

  /** A covered spot shivers: not yet. */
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

  /** Only a spot that does something on a click glows under the pointer. */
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
    this.spots.forEach((_, i) => {
      const target = this.liftTarget(i);
      const k = 1 - Math.exp(-dt / HOVER.ease);
      this.lift[i] = Math.abs(target - this.lift[i]) < 1e-4 ? target : this.lift[i] + (target - this.lift[i]) * k;
      const cover = this.covers[i];
      if (cover) {
        this.wiggles[i] = Math.max(0, this.wiggles[i] - dt);
        const w = this.wiggles[i] / WIGGLE;
        const shiver = w * w * Math.sin((1 - w) * WIGGLE * 40);
        cover.position.y = SHELF.top + this.lift[i];
        cover.scale.set(1 - 0.04 * shiver, 1 + 0.07 * shiver, 1 - 0.04 * shiver);
      }
      const p = this.plaques[i];
      if (p.pop < this.popEnd(p)) {
        p.pop += dt;
        this.paint(i);
      }
    });
  }

  /** Paints plaque i: the level's name over three stars; for a level not built yet, its name alone, or "Soon". */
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
      ctx.font = `700 ${Math.round(h * 0.44)}px ${FONT}`;
      ctx.fillText(text.note, w / 2, h * 0.53);
    } else if (text.stars === null) {
      ctx.fillStyle = '#9a7a60';
      ctx.font = `700 ${Math.round(h * 0.36)}px ${FONT}`;
      ctx.fillText(text.title ?? '', w / 2, h * 0.53);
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
