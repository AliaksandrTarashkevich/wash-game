/**
 * How the water looks: the stream from the nozzle, the droplets flying off it, and the splash where it lands. Only the
 * look: where the water lands, how the fan turns and what it washes stay exactly as they are.
 *
 * Every player picks one with V (Shift+V back), and the pick is kept for the next visit; ?water=<id> names one in the
 * address. `now` is the water as it was on 2026-12-09, and stays what the game opens with (the player sees it as Classic).
 */
export type WaterLookId = 'now' | 'real' | 'diorama' | 'ribbon' | 'impact' | 'glass';

type RGB = [number, number, number];

export interface StreamLook {
  /** 0: the ribbon of fine lines the game had (its own shader); 1: water lit by the scene's sun (the shader's style 1). */
  style: 0 | 1;
  /** Style 0: ragged, flickering edges on the fan's sheet, 0 none … 1 deep. */
  tear: number;
  /** The 0° jet is drawn this many times thicker (the fan's sheet keeps the strip's width). */
  jetWidth: number;
  // The rest is style 1 only.
  /** Clear water's own color, linear. */
  tint: RGB;
  /** Aerated water's color: where it breaks up or lands, it turns white. */
  foam: RGB;
  /** How fast the pattern flows from the nozzle, m/s. */
  speed: number;
  /** How much the clear water covers what lies behind it, 0–1. */
  body: number;
  /** The dense, glassy part at the nozzle: [how far, in parts of the stream's length; how opaque]. */
  core: [number, number];
  /** Ligaments streaking along the flow: [how many across the sheet; contrast 0–1; opacity]. */
  streaks: [number, number, number];
  /** How white the streaks are: 0 clear water, 1 painted white bands of foam. */
  bands: number;
  /** Where the sheet breaks into drops: [starts, all drops], in parts of the stream's length. */
  breakup: [number, number];
  /** Opacity of the drops the sheet breaks into. */
  dots: number;
  /** The sheet's thicker, beaded edges: [width, in parts of its half-width; opacity]. */
  rims: [number, number];
  /** Ragged edges, 0–1. */
  ragged: number;
  /** White water just before it lands: [how far back, in parts of the stream's length; how white]. */
  aerate: [number, number];
  /** The sun's glints on it: [strength; sharpness]. */
  spec: [number, number];
  /** The room reflected at grazing angles, 0–1. */
  fresnel: number;
  /** 0 smooth … 1 flat painted tones. */
  toon: number;
  /** A darker line along the edges, 0–1. */
  outline: number;
}

/** Droplets that fly along with the stream, off its sheet (drawn on the GPU; none when count is 0). */
export interface DropsLook {
  count: number;
  /** Where along the stream they appear, in parts of its length. */
  from: number;
  /** How far off the sheet they drift by the time it lands, m. */
  spread: number;
  /** Their size, m. */
  size: number;
  /** 0 anywhere across the sheet … 1 mostly at its edges. */
  edge: number;
  alpha: number;
  /** How fast they fly, m/s. */
  speed: number;
}

/** The splash where the water lands. Multipliers act on the splash's own numbers (splash.ts). */
export interface SplashLook {
  /** Drops a second, × 650. */
  drops: number;
  dropSize: number;
  dropSpeed: number;
  dropLife: number;
  /** The share of drops on a wall that run down it instead of bouncing off. */
  runoff: number;
  dropGlow: number;
  dropOpacity: number;
  /** How many drops can be in the air at once. */
  maxDrops: number;
  /** Mist puffs a second, × 60. */
  mist: number;
  mistSize: number;
  /** The mist's peak opacity. */
  mistAlpha: number;
  /** How long a puff lasts, s. */
  mistLife: number;
  mistSpeed: number;
  mistMax: number;
  /** 'add': glowing spray; 'normal': white foam puffs that hide what is behind them. */
  mistBlend: 'add' | 'normal';
  /** The foam where the water lands, as it spreads over the surface: opacity, 0 none. */
  foam: number;
  /** How far the foam spreads past the strip, m. */
  foamSize: number;
}

export interface WaterLook {
  id: WaterLookId;
  /** What the player sees it called when V picks it: one word. */
  name: string;
  stream: StreamLook;
  drops: DropsLook;
  splash: SplashLook;
}

/** What the stream and the splash allocate once, for any look. */
export const STREAM_DROPS_CAP = 1200;
export const DROPS_CAP = 2000;
export const MIST_CAP = 480;

const WHITE: RGB = [1, 1, 1];

/** The stream as it was: style 0 ignores everything after jetWidth. */
const OLD_STREAM: StreamLook = {
  style: 0, tear: 0, jetWidth: 1,
  tint: WHITE, foam: WHITE, speed: 0, body: 0, core: [0, 0], streaks: [0, 0, 0], bands: 0, breakup: [1, 1], dots: 0, rims: [0, 0],
  ragged: 0, aerate: [0, 0], spec: [0, 1], fresnel: 0, toon: 0, outline: 0,
};
const NO_DROPS: DropsLook = { count: 0, from: 1, spread: 0, size: 0, edge: 0, alpha: 0, speed: 1 };
const OLD_SPLASH: SplashLook = {
  drops: 1, dropSize: 1, dropSpeed: 1, dropLife: 1, runoff: 0.18, dropGlow: 0.45, dropOpacity: 0.88, maxDrops: 420,
  mist: 1, mistSize: 1, mistAlpha: 0.3, mistLife: 1.6, mistSpeed: 1, mistMax: 100, mistBlend: 'add', foam: 0, foamSize: 0,
};

export const WATER_LOOKS: Record<WaterLookId, WaterLook> = {
  now: { id: 'now', name: 'Classic', stream: OLD_STREAM, drops: NO_DROPS, splash: OLD_SPLASH },

  // A real pressure washer: a dense glassy sheet at the nozzle that frays into streaks, then drops and mist; a dense
  // spray and a cloud of mist where it lands.
  real: {
    id: 'real',
    name: 'Real',
    stream: {
      ...OLD_STREAM, style: 1, jetWidth: 1.25,
      tint: [0.8, 0.9, 1], foam: WHITE, speed: 9, body: 0.1, core: [0.2, 0.3], streaks: [60, 0.9, 0.7], bands: 0.25,
      breakup: [0.3, 0.8], dots: 0.9, rims: [0.15, 0.7], ragged: 0.5, aerate: [0.25, 0.9], spec: [2, 40],
      fresnel: 0.7, toon: 0, outline: 0,
    },
    drops: { count: 800, from: 0.22, spread: 0.06, size: 0.0042, edge: 0.55, alpha: 0.9, speed: 9 },
    splash: {
      ...OLD_SPLASH, drops: 2.4, dropSize: 1.8, dropSpeed: 1.5, dropLife: 1.1, dropGlow: 0.6, dropOpacity: 0.92, maxDrops: 1400,
      mist: 1, mistSize: 0.8, mistAlpha: 0.2, mistLife: 0.8, mistSpeed: 1.8, mistMax: 120, foam: 0.9, foamSize: 0.05,
    },
  },

  // Painted toy water, like the rest of the diorama: thicker, brighter, white over cyan, a pattern that flows, foam
  // where it lands.
  diorama: {
    id: 'diorama',
    name: 'Diorama',
    stream: {
      ...OLD_STREAM, style: 1, jetWidth: 1.9,
      tint: [0.25, 0.71, 0.95], foam: WHITE, speed: 5, body: 0.85, core: [0.12, 1], streaks: [8, 1, 0], bands: 0.85,
      breakup: [0.95, 1.3], dots: 0.2, rims: [0.16, 0.95], ragged: 0.1, aerate: [0.1, 0.9], spec: [1, 20],
      fresnel: 0.1, toon: 1, outline: 0.3,
    },
    drops: { count: 260, from: 0.5, spread: 0.05, size: 0.009, edge: 0.85, alpha: 1, speed: 5 },
    splash: {
      ...OLD_SPLASH, drops: 0.8, dropSize: 2.6, dropSpeed: 1, dropLife: 1.1, dropGlow: 0.25, dropOpacity: 1, maxDrops: 600,
      mist: 0.8, mistSize: 0.9, mistAlpha: 0.9, mistLife: 0.55, mistSpeed: 1.2, mistMax: 80, mistBlend: 'normal', foam: 1,
      foamSize: 0.06,
    },
  },

  // The ribbon the game has, with ragged edges and droplets flying off them.
  ribbon: {
    id: 'ribbon',
    name: 'Ribbon',
    stream: { ...OLD_STREAM, tear: 0.6 },
    drops: { count: 450, from: 0.3, spread: 0.035, size: 0.0036, edge: 0.9, alpha: 0.85, speed: 8 },
    splash: { ...OLD_SPLASH, drops: 1.3, maxDrops: 700 },
  },

  // The impact is the show: a light stream, a big spray cloud, foam spreading over the surface, drops running down.
  impact: {
    id: 'impact',
    name: 'Impact',
    stream: {
      ...OLD_STREAM, style: 1, jetWidth: 1,
      tint: [0.62, 0.78, 0.9], foam: WHITE, speed: 9, body: 0.05, core: [0.14, 0.5], streaks: [60, 0.6, 0.28],
      breakup: [0.6, 1.1], dots: 0.3, rims: [0.1, 0.35], ragged: 0.3, aerate: [0.12, 0.5], spec: [1, 60], fresnel: 0.4,
      toon: 0, outline: 0,
    },
    drops: { count: 200, from: 0.55, spread: 0.04, size: 0.0036, edge: 0.6, alpha: 0.8, speed: 9 },
    splash: {
      ...OLD_SPLASH, drops: 2.8, dropSize: 2, dropSpeed: 1.6, dropLife: 1.3, runoff: 0.35, dropGlow: 0.7, maxDrops: 1900,
      mist: 2, mistSize: 1.1, mistAlpha: 0.2, mistLife: 1, mistSpeed: 2, mistMax: 240, foam: 1, foamSize: 0.08,
    },
  },

  // Clear glassy water catching the warm sun: glints and bright edges, little white.
  glass: {
    id: 'glass',
    name: 'Glass',
    stream: {
      ...OLD_STREAM, style: 1, jetWidth: 1.2,
      tint: [0.72, 0.86, 0.95], foam: WHITE, speed: 10, body: 0.04, core: [0.25, 0.25], streaks: [40, 0.6, 0.2],
      breakup: [0.7, 1.2], dots: 0.22, rims: [0.1, 0.65], ragged: 0.2, aerate: [0.1, 0.35], spec: [3.2, 90],
      fresnel: 1, toon: 0, outline: 0,
    },
    drops: { count: 320, from: 0.35, spread: 0.04, size: 0.0032, edge: 0.7, alpha: 0.9, speed: 10 },
    splash: { ...OLD_SPLASH, drops: 1.2, dropGlow: 0.9, dropOpacity: 0.9, maxDrops: 600, mist: 1.3, foam: 0.35, foamSize: 0.04 },
  },
};

export const WATER_ORDER: WaterLookId[] = ['now', 'real', 'diorama', 'ribbon', 'impact', 'glass'];
const DEFAULT: WaterLookId = 'now';

function isLook(s: string): s is WaterLookId {
  return (WATER_ORDER as string[]).includes(s);
}

/** The look an address names with ?water=<id>, or null; ?water=patter belongs to the sound and names none. */
export function waterLookIn(search: string): WaterLookId | null {
  return new URLSearchParams(search).getAll('water').find(isLook) ?? null;
}

/** Where the browser keeps the look the player picked. */
export const WATER_KEY = 'wash-game.water';

/** The look to open with: the one the address names, else the one V picked last time, else the water as it was. */
export function startingWaterLook(search: string, storage: Pick<Storage, 'getItem'> | null): WaterLookId {
  const named = waterLookIn(search);
  if (named) return named;
  try {
    const kept = storage?.getItem(WATER_KEY);
    return kept && isLook(kept) ? kept : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

/** Keeps the player's pick for the next visit, where the browser allows it. */
export function storeWaterLook(storage: Pick<Storage, 'setItem'> | null, id: WaterLookId): void {
  try {
    storage?.setItem(WATER_KEY, id);
  } catch {
    // Private browsing or storage turned off: the pick lasts this visit only.
  }
}

/** The next look in the order (step -1: the one before), wrapping round. */
export function cycleWaterLook(id: WaterLookId, step = 1): WaterLookId {
  const n = WATER_ORDER.length;
  return WATER_ORDER[(((WATER_ORDER.indexOf(id) + step) % n) + n) % n];
}

/** The address with ?water=<id> for the look, everything else kept as it was (the sound's ?water=patter too). */
export function withWaterLook(search: string, id: WaterLookId): string {
  const p = new URLSearchParams(search);
  const others = p.getAll('water').filter((v) => !isLook(v));
  p.delete('water');
  for (const v of others) p.append('water', v);
  p.append('water', id);
  return '?' + p.toString().replace(/=(?=&|$)/g, '');
}
