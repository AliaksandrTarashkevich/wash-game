/**
 * The shelf is the title screen and the hub: the game opens on it, a click flies a diorama down to the table to wash,
 * and the end card sends it back. Hub keeps which of the two the game is at, or between them.
 */
export type HubMode = 'shelf' | 'toPlay' | 'play' | 'toShelf';

/** Seconds a diorama takes to fly between the shelf and the table. */
export const FLIGHT = 1.4;
/** How far it hops up on the way, in meters, halfway. */
export const HOP = 0.3;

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
}

/** Where a diorama stands, in world space: its base's center on the surface under it, its size, its turn. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
}

/** Eases in and out with no jolt at either end. */
export const smootherstep = (t: number) => t * t * t * (t * (6 * t - 15) + 10);
const mix = (a: number, b: number, k: number) => a * (1 - k) + b * k;

/**
 * The diorama `t` of the way (0–1) from the shelf to the table: it glides along an eased line with a hop on top,
 * and grows at an even rate (by ratio), so it seems to come closer rather than swell.
 */
export function flightPose(shelf: Pose, table: Pose, t: number): Pose {
  if (t <= 0) return { ...shelf };
  if (t >= 1) return { ...table };
  const k = smootherstep(t);
  return {
    x: mix(shelf.x, table.x, k),
    y: mix(shelf.y, table.y, k) + HOP * 4 * t * (1 - t),
    z: mix(shelf.z, table.z, k),
    scale: shelf.scale * Math.pow(table.scale / shelf.scale, k),
    yaw: mix(shelf.yaw, table.yaw, k),
  };
}

/** How solid the shelf is `t` of the way to the table: it fades out on the way, gone by halfway, so the diorama never grows through it. */
export function shelfOpacity(t: number): number {
  const k = Math.min(1, Math.max(0, (t - 0.05) / 0.45));
  return 1 - k * k * (3 - 2 * k);
}
