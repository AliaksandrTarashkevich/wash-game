import { FACE } from './look';

/**
 * How the puppy moves, as functions of time, so a replay or a scripted check sees the same motion at the same moment.
 * The model has no rig: the whole puppy can rock about its hind paws, hop and turn on its spot, and its head and its
 * tail turn about their own origins, where they meet the body (the collar hides the head's seam). While it is washed
 * its head moves only a little: the water lands on the model as it stands at rest (spray/meshHit.ts), so a head
 * turned far would leave the splash in the air beside its nose.
 *
 * While it is washed: water in its face makes it turn its face away and lean back, and if the water stays there it
 * sneezes, shakes its head, and the drops fly back at the camera.
 *
 * Once it is clean: it drops into a play bow and barks, spins round once with two hops (water flying off its coat),
 * barks twice more, its tail wagging all through. The pig shakes like a wet dog; the dog has moves of its own.
 */
export const REACTION = {
  /** The play bow: when its chest is lowest, how long it lasts, how far it dips (radians, about the hind paws). */
  bow: { peak: 0.24, length: 0.56, dip: 0.15 },
  /** The spin: when it starts, how long it takes, how high each of its two hops goes (meters). */
  spin: { start: 0.6, length: 1.0, hop: 0.045, hops: 2 },
  /** The tail: when it starts, how long it wags, how fast, how far each way (radians). */
  tail: { start: 0.1, length: 3.0, hz: 7.5, swing: 0.5 },
  /** The barks, seconds from the start, how high each sings, and how its head lifts with each (radians). */
  barks: [0.3, 1.78, 2.02],
  barkPitch: [1, 1.08, 1.18],
  barkLift: 0.1,
  /** Water flying off its coat as it spins: how many drops, over how long they set off, how long each flies. */
  drops: { count: 160, over: 0.7, life: 0.65 },
  /** When it is all over. */
  end: 3.3,
};

/** The face's answer to the water: how it turns away, and the sneeze. */
export const SNEEZE = {
  /** How long (seconds) the water stays on the face before the sneeze, and how long until it can sneeze again. */
  after: 0.45,
  cooldown: 2.2,
  /** Turning away while the water is on its face: how far its head turns aside and up, how far it leans back (radians). */
  away: { yaw: 0.09, lift: 0.05, lean: 0.025, ease: 9 },
  /** Breathing in, nose up: until when, and how far up. */
  inhale: { end: 0.32, lift: 0.12 },
  /** The "choo": when it comes, how fast the head snaps down, how far, and how the body jolts back (radians). */
  choo: { at: 0.34, snap: 0.06, dip: 0.14, jolt: 0.04 },
  /** Shaking its head after: from when, how long, how fast, how far it rolls each way (radians). */
  shake: { start: 0.4, length: 0.75, hz: 9, roll: 0.16 },
  /** When the head is back at rest. */
  end: 1.3,
  /** The drops: out of its nose at the camera, and off its ears as it shakes; how long each flies. */
  drops: { nose: 36, ears: 44, life: 0.7 },
};

export const G = 9.8;

/**
 * What counts as water in its face: landing within `reach` of its nose, or of its eyes (taken wide across, to have
 * both), on fur that looks ahead (the normal's forward part over `facing`).
 */
export const FACE_HIT = { reach: 0.13, facing: 0.2 };

type V3 = readonly [number, number, number];

/** Whether water landing at `q` on fur facing `n` (both in the puppy's own frame: x to its left, y up, z ahead) is in its face. */
export function faceHit(q: V3, n: V3): boolean {
  const near = Math.min(
    Math.hypot(q[0] - FACE.nose[0], q[1] - FACE.nose[1], q[2] - FACE.nose[2]),
    Math.hypot((q[0] - FACE.eyes[0]) * 0.6, q[1] - FACE.eyes[1], q[2] - FACE.eyes[2]),
  );
  return near < FACE_HIT.reach && n[2] > FACE_HIT.facing;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The play bow: how far the front dips about the hind paws, radians (positive: chest down). */
export function bowDip(t: number): number {
  const { peak, length, dip } = REACTION.bow;
  if (t <= 0 || t >= length) return 0;
  return t <= peak ? dip * smooth(0, peak, t) : dip * (1 - smooth(peak, length, t));
}

/** The spin: how far round it has turned, radians, 0 to a full turn. */
export function spinTurn(t: number): number {
  const { start, length } = REACTION.spin;
  return 2 * Math.PI * smooth(start, start + length, t);
}

/** How high it is off the lawn during the spin, meters: two hops. */
export function spinHop(t: number): number {
  const { start, length, hop, hops } = REACTION.spin;
  const u = (t - start) / length;
  if (u <= 0 || u >= 1) return 0;
  return hop * Math.abs(Math.sin(Math.PI * hops * u));
}

/** The tail's swing about its root, radians. */
export function tailWag(t: number): number {
  const { start, length, hz, swing } = REACTION.tail;
  const v = (t - start) / length;
  if (v <= 0 || v >= 1) return 0;
  const envelope = smooth(0, 0.08, v) * (1 - smooth(0.75, 1, v));
  return swing * envelope * Math.sin(2 * Math.PI * hz * (t - start));
}

/** How far the head lifts with the barks, radians (positive: nose up): up quickly on each bark, down again. */
export function barkLift(t: number): number {
  let lift = 0;
  for (const at of REACTION.barks) {
    const u = t - at + 0.05;
    if (u > 0 && u < 0.32) lift = Math.max(lift, REACTION.barkLift * smooth(0, 0.06, u) * (1 - smooth(0.12, 0.32, u)));
  }
  return lift;
}

/**
 * The barks still ahead `t` seconds into the finale: how long until each, and how high it sings. One already due is
 * skipped, not played late, so a puppy posed at its end (the shelf's react(60)) stays quiet.
 */
export function barksAhead(t: number): { delay: number; pitch: number }[] {
  return REACTION.barks.flatMap((at, i) => (at >= t ? [{ delay: at - t, pitch: REACTION.barkPitch[i] }] : []));
}

/** Whether the finale still moves, so the game doesn't fall asleep on it. */
export function stillMoving(t: number): boolean {
  return t < REACTION.end;
}

/** The head during a sneeze, `s` seconds after it began: pitch (positive: nose down) and roll, radians. */
export function sneezeHead(s: number): { pitch: number; roll: number } {
  const { inhale, choo, shake, end } = SNEEZE;
  if (s <= 0 || s >= end) return { pitch: 0, roll: 0 };
  let pitch: number;
  if (s <= inhale.end) pitch = -inhale.lift * smooth(0, inhale.end, s);
  else if (s <= choo.at + choo.snap) pitch = -inhale.lift + (inhale.lift + choo.dip) * smooth(inhale.end, choo.at + choo.snap, s);
  else pitch = choo.dip * (1 - smooth(choo.at + choo.snap, shake.start + shake.length, s));
  const v = (s - shake.start) / shake.length;
  const roll = v > 0 && v < 1 ? shake.roll * Math.sin(2 * Math.PI * shake.hz * (s - shake.start)) * smooth(0, 0.08, v) * (1 - v) * (1 - v) : 0;
  return { pitch, roll };
}

/** The body's jolt back at the "choo", radians about the hind paws (negative: chest up). */
export function sneezeJolt(s: number): number {
  const { at, jolt } = SNEEZE.choo;
  const u = s - at;
  if (u <= 0 || u >= 0.3) return 0;
  return -jolt * smooth(0, 0.04, u) * (1 - smooth(0.06, 0.3, u));
}

/**
 * The puppy's face and the water: whether the water is on its face, eased into how far it has turned away (0–1),
 * and the sneeze it builds up to. Step it every frame; it keeps no clock of its own but the seconds it is given.
 */
export class FaceWatch {
  /** How far it has turned its face away, 0–1, and which way: +1 turns its nose to its left, −1 to its right. */
  away = 0;
  side = -1;
  /** Seconds since the sneeze began, or −1 with none under way. */
  sneeze = -1;
  private onFace = 0;
  private cooldown = 0;

  /**
   * One frame: `hit` is whether the water is on its face, `from` which side of it the water comes from (its own x:
   * positive from its left). Returns true on the frame a sneeze begins.
   */
  step(dt: number, hit: boolean, from = 0): boolean {
    if (hit && Math.abs(from) > 0.05) this.side = from > 0 ? -1 : 1;
    const target = hit ? 1 : 0;
    this.away += (target - this.away) * (1 - Math.exp(-SNEEZE.away.ease * dt));
    if (Math.abs(this.away - target) < 1e-4) this.away = target;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.sneeze >= 0) {
      this.sneeze += dt;
      if (this.sneeze >= SNEEZE.end) this.sneeze = -1;
    }
    this.onFace = hit ? this.onFace + dt : Math.max(0, this.onFace - 2 * dt);
    if (this.sneeze < 0 && this.cooldown <= 0 && this.onFace >= SNEEZE.after) {
      this.sneeze = 0;
      this.onFace = 0;
      this.cooldown = SNEEZE.cooldown;
      return true;
    }
    return false;
  }

  /** Starts a sneeze now, as if the water had stayed on its face long enough (dev checks). */
  begin(): void {
    this.sneeze = 0;
    this.onFace = 0;
    this.cooldown = SNEEZE.cooldown;
  }

  /** Whether it still moves: turning, or sneezing. */
  get moving(): boolean {
    return this.sneeze >= 0 || this.away > 0;
  }

  reset(): void {
    this.away = 0;
    this.side = -1;
    this.sneeze = -1;
    this.onFace = 0;
    this.cooldown = 0;
  }
}

/** One drop of water: where it sets off, how it flies, and when (seconds on its burst's own clock). */
export interface Drop {
  from: readonly [number, number, number];
  velocity: readonly [number, number, number];
  delay: number;
}

/** Where a drop is `t` seconds into its burst, and how much of it still shows; null before it sets off and after it is gone. */
export function dropAt(d: Drop, t: number, life: number): { position: [number, number, number]; alpha: number } | null {
  // A hair under zero is the moment it sets off: seconds added up in floating point land a little either side.
  const raw = t - d.delay;
  if (raw < -1e-9 || raw > life) return null;
  const age = Math.max(0, raw);
  return {
    position: [d.from[0] + d.velocity[0] * age, d.from[1] + d.velocity[1] * age - 0.5 * G * age * age, d.from[2] + d.velocity[2] * age],
    alpha: 1 - smooth(0.45, 1, age / life),
  };
}
