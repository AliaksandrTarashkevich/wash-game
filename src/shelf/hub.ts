/**
 * The shelf is the title screen and the hub: the game opens on it, a click flies a diorama down to the table to wash,
 * and the end card sends it back. Hub keeps which of the two the game is at, or between them.
 */
export type HubMode = 'shelf' | 'toPlay' | 'play' | 'toShelf';

/** Seconds a diorama takes to fly between the shelf and the table, its landing included. */
export const FLIGHT = 1.6;
/** How high it hops on the way, in meters, at the top of its arc. */
export const HOP = 0.24;
/** The share of the flight it spends in the air; the rest it settles where it lands. */
export const LAND = 0.84;
/** How much it squashes as it lands: a share of its height, and how much of that it spreads sideways. */
export const SQUASH = { down: 0.035, out: 0.5 };

export class Hub {
  mode: HubMode;
  /** 0 on the shelf … 1 at the table, linear in time. */
  private at: number;

  constructor(start: 'shelf' | 'play') {
    this.mode = start;
    this.at = start === 'play' ? 1 : 0;
  }

  /** Off the shelf to the table; false unless the game is at the shelf. */
  play(): boolean {
    if (this.mode !== 'shelf') return false;
    this.mode = 'toPlay';
    return true;
  }

  /** Back to the shelf; false unless the game is at the table. */
  shelf(): boolean {
    if (this.mode !== 'play') return false;
    this.mode = 'toShelf';
    return true;
  }

  /** Moves a flight on; returns where it arrived this step, if it did. */
  update(dt: number): 'play' | 'shelf' | null {
    if (this.mode === 'toPlay') {
      this.at = Math.min(1, this.at + dt / FLIGHT);
      if (this.at < 1) return null;
      this.mode = 'play';
      return 'play';
    }
    if (this.mode === 'toShelf') {
      this.at = Math.max(0, this.at - dt / FLIGHT);
      if (this.at > 0) return null;
      this.mode = 'shelf';
      return 'shelf';
    }
    return null;
  }

  /** 0 on the shelf … 1 at the table. */
  get t(): number {
    return this.at;
  }

  get flying(): boolean {
    return this.mode === 'toPlay' || this.mode === 'toShelf';
  }

  /** How far along the flight under way it is: 0 where it took off … 1 where it ends; 1 when nothing flies. */
  get progress(): number {
    if (this.mode === 'toPlay') return this.at;
    if (this.mode === 'toShelf') return 1 - this.at;
    return 1;
  }
}

/**
 * Where a diorama stands, in world space: the middle of its base's underside (x, z) on the surface under it (y), its
 * size, its turn, and how squashed it is (0 none; a share of its height).
 */
export interface Pose {
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
  squash: number;
}

/** Eases in and out with no jolt at either end. */
export const smootherstep = (t: number) => t * t * t * (t * (6 * t - 15) + 10);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const mix = (a: number, b: number, k: number) => a * (1 - k) + b * k;

/**
 * The arc on top of the line, 0 at both ends and 1 at the top: it lifts off at once and comes down softer, so the top
 * comes early, 42% of the way along.
 */
export const hopArc = (u: number) => (u <= 0 || u >= 1 ? 0 : Math.sin(Math.PI * Math.pow(u, 0.8)));

/** The squash after landing, `v` of the way through the settle (0–1): down at once, back up softly. */
export const settle = (v: number) => (v <= 0 || v >= 1 ? 0 : Math.sin(Math.PI * Math.pow(v, 0.6)) * (1 - v));

/**
 * The diorama `p` of the way (0–1) through a flight from one pose to the other: it lifts off, hops along an eased line
 * and lands at LAND, then settles with a little squash. It grows (or shrinks) at an even rate by ratio, so it seems
 * to come closer rather than swell.
 */
export function flightPose(from: Pose, to: Pose, p: number): Pose {
  if (p <= 0) return { ...from };
  if (p >= 1) return { ...to };
  const u = clamp01(p / LAND);
  const k = smootherstep(u);
  return {
    x: mix(from.x, to.x, k),
    y: mix(from.y, to.y, k) + HOP * hopArc(u),
    z: mix(from.z, to.z, k),
    scale: from.scale * Math.pow(to.scale / from.scale, k),
    yaw: mix(from.yaw, to.yaw, k),
    squash: p > LAND ? SQUASH.down * settle((p - LAND) / (1 - LAND)) : 0,
  };
}

/**
 * How solid the shelf is `p` of the way through a flight: going to the table it fades out at once, gone by halfway,
 * so the diorama never grows through it; coming back it fades in from a third of the way, whole before the diorama
 * lands on it.
 */
export function shelfOpacity(mode: HubMode, p: number): number {
  if (mode === 'shelf') return 1;
  if (mode === 'play') return 0;
  const k = mode === 'toPlay' ? 1 - clamp01((p - 0.04) / 0.42) : clamp01((p - 0.32) / 0.44);
  return k * k * (3 - 2 * k);
}

/**
 * How far the camera has come `p` of the way through a flight: it leaves a beat after the diorama and keeps easing
 * after the diorama has landed, so it settles on it rather than stops.
 */
export function cameraProgress(p: number): number {
  return smootherstep(clamp01((p - 0.05) / 0.95));
}

/**
 * The same turn as `yaw`, whole turns taken off, within half a turn of `rest`: a table spun round many times goes home
 * the short way.
 */
export function nearTurn(yaw: number, rest: number): number {
  const full = 2 * Math.PI;
  return yaw - Math.round((yaw - rest) / full) * full;
}
