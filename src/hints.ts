import { WATER_ORDER } from './water/look';

/**
 * Hints that show up once each, at the moment they help: a few seconds at the table without spraying; a while spraying
 * without turning the model, then without tilting or zooming it; the first part clean (or a minute in) without trying
 * another water; a big patch washed with the narrow jet; the first steps of a level you walk; the shelf with nobody
 * clicking; a level that soaps first (soap, then rinse). One at a time, with a quiet gap between, and never over the finale, the pause menu or a one-line toast.
 * A hint the player has seen, or whose trick the player found alone, never comes back: the browser remembers
 * (localStorage), and `?hints=reset` forgets.
 *
 * This file holds the rules and the words; hintCard.ts draws the card and wires it to the game.
 */
export type HintId = 'walk' | 'soap' | 'spray' | 'pick' | 'turn' | 'fan' | 'tilt' | 'water';

/**
 * Where the game is, as the hints see it: washing at the table (turning a turntable, or walking a level as the tiny
 * cleaner), on the shelf, or neither (flying between them).
 */
export type HintPlace = 'table' | 'walk' | 'shelf' | 'away';

/** How the player looks at the model: turned and tilted (radians), and how far back the camera is (any unit). */
export interface HintView {
  turn: number;
  tilt: number;
  zoom: number;
}

/**
 * The step of a level that soaps first: soap → switch (the short pause) → rinse → done. The same steps as SoapStep in
 * the soap lane's soap/soap.ts (branch `soap-stage`), which main.ts passes on once that lands.
 */
export type HintStage = 'soap' | 'switch' | 'rinse' | 'done';

/** What the game looks like to the hints, read a few times a second. */
export interface HintInput {
  at: HintPlace;
  /** Something else has the screen: the finale, the pause menu, a one-line toast. */
  busy: boolean;
  spraying: boolean;
  /** The nozzle in use (spray/nozzles.ts): 'jet0' is the narrow jet. */
  nozzle: string;
  /** How clean the level is, 0–100. */
  percent: number;
  partsDone: number;
  view: HintView;
  /** The water's look (water/look.ts): a new one means the player found V. */
  water: string;
  /** A model was picked from the shelf before, on this visit or an earlier one. */
  picked: boolean;
  /** On a level that soaps first, its step; left out on a level without soap. */
  stage?: HintStage;
}

/** The little animated picture on a hint's card (hintCard.ts draws it). */
export type HintIcon = 'click' | 'swipe' | 'tilt' | 'keyV' | 'key2' | 'wasd' | 'point' | 'foam';

/** A hint's words: a short title, and a line under it where keys in square brackets show as key caps ("[Q] [E]"). */
export interface HintText {
  title: string;
  detail: string;
  icon: HintIcon;
}

interface HintSpec {
  /** Where it may show; anywhere else it waits, or goes. */
  at: HintPlace[];
  text: HintText;
  /** Its words on a level walked as the cleaner, where they differ. */
  walk?: Partial<HintText>;
}

export const HINTS: Record<HintId, HintSpec> = {
  walk: {
    at: ['walk'],
    text: { title: 'Go for a walk', detail: 'Walk with [W] [A] [S] [D] or the arrow keys', icon: 'wasd' },
  },
  soap: {
    at: ['table', 'walk'],
    text: { title: 'Soap first, then rinse', detail: 'Cover it all in foam, then the water rinses it off', icon: 'foam' },
  },
  spray: {
    at: ['table', 'walk'],
    text: { title: 'Click to spray', detail: 'Click again to stop, or hold [Space]', icon: 'click' },
  },
  pick: {
    at: ['shelf'],
    text: { title: 'Click a model to wash it', detail: 'It comes down to the table, nice and dirty', icon: 'point' },
  },
  turn: {
    at: ['table', 'walk'],
    text: { title: 'Give it a spin', detail: 'Swipe sideways with two fingers, or hold [Q] [E]', icon: 'swipe' },
    walk: { title: 'Look around' },
  },
  fan: {
    at: ['table', 'walk'],
    text: { title: 'The fan is quicker here', detail: 'Press [2] for the wide fan, made for big patches', icon: 'key2' },
  },
  tilt: {
    at: ['table', 'walk'],
    text: { title: 'Tilt and zoom', detail: 'Swipe up or down to tilt, pinch to zoom, or hold [W] [S]', icon: 'tilt' },
    walk: { detail: 'Swipe up or down to tilt, pinch to zoom' },
  },
  water: {
    at: ['table', 'walk'],
    text: { title: 'Try another water', detail: `Press [V] to switch between ${WATER_ORDER.length} styles`, icon: 'keyV' },
  },
};

/** Which hint goes first when several are due. */
export const HINT_ORDER: HintId[] = ['walk', 'soap', 'spray', 'pick', 'turn', 'fan', 'tilt', 'water'];

/** A hint's words where the player is: a walked level says "Look around" rather than "Give it a spin". */
export function hintText(id: HintId, at: HintPlace): HintText {
  const spec = HINTS[id];
  return at === 'walk' && spec.walk ? { ...spec.text, ...spec.walk } : spec.text;
}

/** A hint's line split into words and key caps: "hold [Q] [E]" → "hold ", Q, " ", E. */
export function hintSegments(detail: string): { text: string; key: boolean }[] {
  return detail
    .split(/(\[[^\]]+\])/)
    .filter((s) => s !== '')
    .map((s) => (s.startsWith('[') && s.endsWith(']') ? { text: s.slice(1, -1), key: true } : { text: s, key: false }));
}

/** When the hints come, in seconds unless said otherwise. */
export const HINT_TIME = {
  /** At the table without spraying. */
  spray: 5,
  /** Spraying, all told, without turning the model. */
  turn: 15,
  /** Spraying, all told, without tilting or zooming. */
  tilt: 40,
  /** At the table, all told, with no part clean yet; and at least this long into a visit before it shows. */
  water: 60,
  settle: 4,
  /** Percent of the level washed with the narrow jet. */
  fan: 4,
  /** After a walked level lands at the table. */
  walk: 1.5,
  /** At the table of a level that soaps first, before the foam is all on. */
  soap: 1,
  /** On the shelf with nobody picking a model. */
  pick: 8,
  /** Up on screen; it counts as seen after `seen`. */
  show: 8,
  seen: 2.5,
  /** The tick after the player does what it says, before it goes. */
  got: 1.2,
  /** Quiet between two hints. */
  gap: 6,
} as const;

/** What counts as having turned (rad), tilted (rad) or zoomed (share of the distance) the view. */
export const LEARN = { turn: 0.17, tilt: 0.05, zoom: 0.05 } as const;
/** A jump in the percent bigger than this in one look is a reading catching up (a restored save, a snap), not washing. */
const JUMP = 3;

/** What changed on the card. */
export type HintChange = { kind: 'show'; id: HintId; text: HintText } | { kind: 'got'; id: HintId } | { kind: 'hide'; id: HintId };

/** Where the hints already seen (or not needed) are remembered. */
export const HINTS_KEY = 'wash-game.hints';

/**
 * `?hints=reset` forgets the hints seen (and shows them again); `?hints=off` shows none. Fixed-size frames (`?shot`,
 * `?size`) show none unless the address asks for them, so other checks' frames stay as they were.
 */
export function hintsMode(search: string, fixedSize: boolean): { on: boolean; reset: boolean } {
  const p = new URLSearchParams(search);
  const v = p.get('hints');
  if (v === 'off') return { on: false, reset: false };
  return { on: v !== null || !fixedSize, reset: v === 'reset' };
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const at = (s: HintInput) => s.at === 'table' || s.at === 'walk';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;

/** The hints' rules: fed what the game looks like, it says when a hint shows, gets its tick, or goes. */
export class Hints {
  private readonly done = new Set<HintId>();
  private shown: { id: HintId; up: number; got: number | null } | null = null;
  /** Seconds since the last hint went (Infinity: none yet). */
  private quiet = Infinity;
  /** Seconds where the player is now; at the table all told; spraying all told. Percent washed with the jet. */
  private here = 0;
  private table = 0;
  private sprayed = 0;
  private jet = 0;
  /** How far the view has turned, tilted and zoomed since the page opened. */
  private moved = { turn: 0, tilt: 0, zoom: 0 };
  private last: HintInput | null = null;

  constructor(
    private readonly storage: Store,
    private readonly opts: { on?: boolean; reset?: boolean } = {},
  ) {
    if (opts.reset) this.forget();
    try {
      const saved: unknown = JSON.parse(storage?.getItem(HINTS_KEY) ?? '[]');
      if (Array.isArray(saved)) for (const id of saved) if (id in HINTS) this.done.add(id as HintId);
    } catch {
      // Nothing saved, or not readable: every hint may come.
    }
  }

  /** The hint on screen now, if any. */
  get showing(): HintId | null {
    return this.shown?.id ?? null;
  }

  /** The hints seen or not needed, in the order they go. */
  get seen(): HintId[] {
    return HINT_ORDER.filter((id) => this.done.has(id));
  }

  /** The clocks, for checks. */
  get clocks(): { here: number; table: number; sprayed: number; jet: number } {
    return { here: this.here, table: this.table, sprayed: this.sprayed, jet: this.jet };
  }

  isDone(id: HintId): boolean {
    return this.done.has(id);
  }

  /** Forgets every hint seen: they may all come again. */
  forget(): void {
    this.done.clear();
    this.quiet = Infinity;
    this.here = this.table = this.sprayed = this.jet = 0;
    this.moved = { turn: 0, tilt: 0, zoom: 0 };
    try {
      this.storage?.removeItem(HINTS_KEY);
    } catch {
      // Blocked storage: forgotten for this visit.
    }
  }

  /**
   * The player did what a hint teaches (walked, picked a model…): that hint is no longer needed. If it is on screen,
   * it gets its tick and goes.
   */
  learn(id: HintId): HintChange[] {
    if (this.opts.on === false) return [];
    this.keep(id);
    if (this.shown?.id !== id || this.shown.got !== null) return [];
    this.shown.got = 0;
    return [{ kind: 'got', id }];
  }

  /** Shows a hint now, whatever was seen, where the player is (for checks and frames). */
  force(id: HintId, at: HintPlace): HintChange[] {
    const out: HintChange[] = [];
    if (this.shown) this.hide(out);
    this.shown = { id, up: 0, got: null };
    out.push({ kind: 'show', id, text: hintText(id, at) });
    return out;
  }

  /** Moves the clocks on by dt seconds, given what the game looks like now; returns what changed on the card. */
  update(dt: number, s: HintInput): HintChange[] {
    const out: HintChange[] = [];
    if (this.opts.on === false) return out;
    dt = Math.min(Math.max(dt, 0), 1);
    this.watch(s, out);
    if (!s.busy) {
      this.here += dt;
      if (at(s)) {
        this.table += dt;
        if (s.spraying) this.sprayed += dt;
      }
    }
    const shown = this.shown;
    if (shown) {
      const fits = HINTS[shown.id].at.includes(s.at) && !s.busy;
      if (shown.got !== null) {
        shown.got += dt;
        if (shown.got >= HINT_TIME.got || !fits) this.hide(out);
      } else if (!fits) {
        // Cut short before it could be read: it may come again.
        if (shown.up >= HINT_TIME.seen) this.keep(shown.id);
        this.hide(out);
      } else {
        shown.up += dt;
        if (shown.up >= HINT_TIME.seen) this.keep(shown.id);
        if (shown.up >= HINT_TIME.show) this.hide(out);
      }
    } else {
      this.quiet += dt;
      const next = s.busy || this.quiet < HINT_TIME.gap ? null : this.due(s);
      if (next) {
        this.shown = { id: next, up: 0, got: null };
        out.push({ kind: 'show', id: next, text: hintText(next, s.at) });
      }
    }
    this.last = { ...s, view: { ...s.view } };
    return out;
  }

  /** What the player did since the last look: sprayed, turned, tilted, zoomed, switched the water or the nozzle. */
  private watch(s: HintInput, out: HintChange[]): void {
    const prev = this.last;
    const same = prev !== null && prev.at === s.at;
    if (!same) this.here = 0;
    if (s.picked) out.push(...this.learn('pick'));
    if (!at(s)) return;
    if (s.spraying) out.push(...this.learn('spray'));
    // The water came on after the soap: the player has seen both steps.
    if (s.stage === 'rinse' || s.stage === 'done') out.push(...this.learn('soap'));
    // A new place (landing at the table) moves the view by itself: only changes within one visit count.
    if (!same || !prev) return;
    this.moved.turn += Math.abs(wrap(s.view.turn - prev.view.turn));
    this.moved.tilt += Math.abs(s.view.tilt - prev.view.tilt);
    if (s.view.zoom > 0 && prev.view.zoom > 0) this.moved.zoom += Math.abs(Math.log(s.view.zoom / prev.view.zoom));
    if (this.moved.turn > LEARN.turn) out.push(...this.learn('turn'));
    if (this.moved.tilt > LEARN.tilt || this.moved.zoom > LEARN.zoom) out.push(...this.learn('tilt'));
    if (s.water !== prev.water) out.push(...this.learn('water'));
    if (prev.nozzle === 'jet0' && s.nozzle !== 'jet0') out.push(...this.learn('fan'));
    const washed = s.percent - prev.percent;
    if (s.nozzle === 'jet0' && prev.nozzle === 'jet0' && washed > 0 && washed < JUMP) this.jet += washed;
  }

  /** The first hint that is due where the player is, if any. */
  private due(s: HintInput): HintId | null {
    for (const id of HINT_ORDER) {
      if (this.done.has(id) || !HINTS[id].at.includes(s.at)) continue;
      if (this.ready(id, s)) return id;
    }
    return null;
  }

  private ready(id: HintId, s: HintInput): boolean {
    const T = HINT_TIME;
    switch (id) {
      case 'walk':
        return this.here >= T.walk;
      case 'soap':
        return s.stage === 'soap' && this.here >= T.soap;
      case 'spray':
        return this.here >= T.spray;
      case 'pick':
        return this.here >= T.pick;
      case 'turn':
        return this.sprayed >= T.turn;
      case 'fan':
        return s.nozzle === 'jet0' && this.jet >= T.fan;
      case 'tilt':
        return this.sprayed >= T.tilt && this.done.has('turn');
      case 'water':
        // While the foam gun is on, V's water would only show later, in the rinse.
        if (s.stage === 'soap' || s.stage === 'switch') return false;
        return this.here >= T.settle && (s.partsDone > 0 || this.table >= T.water);
    }
  }

  private hide(out: HintChange[]): void {
    if (!this.shown) return;
    out.push({ kind: 'hide', id: this.shown.id });
    this.shown = null;
    this.quiet = 0;
  }

  /** Remembers a hint as seen (or not needed), for this visit and the next. */
  private keep(id: HintId): void {
    if (this.done.has(id)) return;
    this.done.add(id);
    try {
      this.storage?.setItem(HINTS_KEY, JSON.stringify(this.seen));
    } catch {
      // Full or blocked: remembered for this visit at least.
    }
  }
}

/** 0–1 eased in and out. */
const ease = (x: number) => {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
};
/** Up 0 → 1 over [a, b], back down over [c, d], else 0. */
const pulse = (t: number, a: number, b: number, c: number, d: number) => (t < a || t > d ? 0 : t < b ? ease((t - a) / (b - a)) : t <= c ? 1 : 1 - ease((t - c) / (d - c)));

/** Seconds one loop of each icon's animation takes. */
export const ICON_LOOP: Record<HintIcon, number> = { click: 1.4, swipe: 2, tilt: 4, keyV: 1.5, key2: 1.5, wasd: 2.4, point: 2, foam: 3.2 };

/** How far apart the two fingertips rest on the pad, from its middle, in icon px; and how far they travel. */
export const FINGERS = { gap: 7, swipe: 11, tilt: 7, pinch: 8 } as const;

/** One moment of an icon's animation, for hintCard.ts to draw. */
export interface IconPose {
  /** Two fingertips on a trackpad, from its middle (icon px), and how fast each moves which way, −1 … 1 (its trail). */
  fingers?: { a: [number, number]; b: [number, number]; va: [number, number]; vb: [number, number] };
  /** Each key cap, how far it is pressed: 0 up … 1 down. */
  keys?: number[];
  /** Which water tint the drop shows (keyV), counting the presses. */
  tint?: number;
  /** The mouse's left button, 0 up … 1 pressed. */
  press?: number;
  /** The pointer: how far it has come in (0 away … 1 on the model), its press, and its ripple's age 0–1 (null: none). */
  pointer?: { in: number; press: number; ripple: number | null };
  /**
   * A dirty patch: how far the foam has spread over it, and how far the water has rinsed it, 0 … 1 from the left; and
   * how much of it shows (it fades out and back in where the loop starts again).
   */
  foam?: { soap: number; rinse: number; show: number };
}

/**
 * A stroke there and back over one loop (u 0–1): where it is, −1 … 1, resting a beat at each end, and how fast it goes
 * that way, −1 … 1 (for the fingers' trail).
 */
function sweep(u: number): { at: number; v: number } {
  const there = u < 0.5;
  const c = Math.min(1, Math.max(0, ((there ? 2 * u : 2 - 2 * u) - 0.1) / 0.8));
  return { at: 2 * ease(c) - 1, v: (there ? 1 : -1) * 4 * c * (1 - c) };
}

/** The icon `t` seconds into its animation; it loops every ICON_LOOP seconds. */
export function iconPose(icon: HintIcon, t: number): IconPose {
  const loop = ICON_LOOP[icon];
  const u = (((t % loop) + loop) % loop) / loop;
  const g = FINGERS.gap;
  switch (icon) {
    case 'swipe': {
      // Two fingers sideways, there and back.
      const s = sweep(u);
      const x = FINGERS.swipe * s.at;
      return { fingers: { a: [x - g, 0], b: [x + g, 0], va: [s.v, 0], vb: [s.v, 0] } };
    }
    case 'tilt': {
      // First half: two fingers up and down (tilt); second half: apart and back together (a pinch, zoom).
      if (u < 0.5) {
        const s = sweep(2 * u);
        const y = FINGERS.tilt * s.at;
        return { fingers: { a: [-g, y], b: [g, y], va: [0, s.v], vb: [0, s.v] } };
      }
      const s = sweep(2 * u - 1);
      const open = (FINGERS.pinch * (s.at + 1)) / 2;
      return { fingers: { a: [-g - open, 0], b: [g + open, 0], va: [-s.v, 0], vb: [s.v, 0] } };
    }
    case 'keyV':
    case 'key2': {
      const press = pulse(u, 0.1, 0.22, 0.42, 0.56);
      return { keys: [press], tint: Math.floor(t / loop + (u >= 0.22 ? 1 : 0)) };
    }
    case 'wasd':
      // W, A, S, D down one after another.
      return { keys: [0, 1, 2, 3].map((k) => pulse(u, 0.04 + k * 0.22, 0.09 + k * 0.22, 0.17 + k * 0.22, 0.22 + k * 0.22)) };
    case 'click':
      return { press: pulse(u, 0.15, 0.22, 0.42, 0.52) };
    case 'point': {
      const come = ease(u / 0.35);
      const press = pulse(u, 0.4, 0.46, 0.54, 0.6);
      const ripple = u >= 0.46 && u < 0.86 ? (u - 0.46) / 0.4 : null;
      return { pointer: { in: u < 0.86 ? come : 1 - ease((u - 0.86) / 0.14), press, ripple } };
    }
    case 'foam':
      // Foam spreads over the dirty patch, rests a beat, then the water rinses foam and dirt off; the clean patch rests.
      return { foam: { soap: ease((u - 0.06) / 0.34), rinse: ease((u - 0.48) / 0.32), show: u < 0.04 ? ease(u / 0.04) : 1 - ease((u - 0.94) / 0.06) } };
  }
}
