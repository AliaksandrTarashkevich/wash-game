/**
 * The pig's delight once it is clean: it braces, shakes the water off from head to tail as a wet dog does, wiggles its
 * curly tail and oinks twice. Everything is a function of the seconds since the finale began, so a replay or a
 * scripted check sees the same motion at the same moment. The model has no rig: the shake rolls the whole pig about
 * its long axis, and the tail turns about its own origin, where it meets the rump.
 */
export const REACTION = {
  /** Seconds of bracing before the shake: the pig sinks a little. */
  brace: 0.25,
  /** How long the shake lasts, how many times a second the body rolls each way, and the first roll (radians). */
  shake: 1.3,
  hz: 5.5,
  roll: 0.16,
  /** Where the body rolls about, meters above the hooves: low, so the hooves hardly slide. */
  pivot: 0.3,
  /** How far it sinks while bracing, meters. */
  sink: 0.012,
  /** The tail: when it starts, how long it wiggles, how fast, how far each way (radians). */
  tail: { start: 0.35, length: 2.2, hz: 6, swing: 0.5 },
  /** Water flying off: how many drops, over how long they set off, and how long each one flies. */
  drops: { count: 220, over: 0.9, life: 0.7 },
  /** The two oinks, seconds from the start, after the shake. */
  oinks: [1.7, 1.98],
  /** How high each oink sings: the second, happier one a little higher. */
  oinkPitch: [1, 1.12],
  /** When it is all over. */
  end: 2.6,
};

const G = 9.8;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The body's roll about its long axis, radians: quick hard turns that die away. */
export function shakeRoll(t: number): number {
  const u = (t - REACTION.brace) / REACTION.shake;
  if (u <= 0 || u >= 1) return 0;
  const envelope = smooth(0, 0.08, u) * (1 - u) * (1 - u);
  return REACTION.roll * envelope * Math.sin(2 * Math.PI * REACTION.hz * (t - REACTION.brace));
}

/** How far the body sits below its rest, meters: it sinks while bracing and springs back as the shake starts. */
export function shakeSink(t: number): number {
  if (t <= 0 || t >= REACTION.brace + 0.15) return 0;
  if (t <= REACTION.brace) return REACTION.sink * smooth(0, REACTION.brace, t);
  return REACTION.sink * (1 - smooth(REACTION.brace, REACTION.brace + 0.15, t));
}

/** The tail's swing about its root, radians. */
export function tailSwing(t: number): number {
  const { start, length, hz, swing } = REACTION.tail;
  const v = (t - start) / length;
  if (v <= 0 || v >= 1) return 0;
  const envelope = smooth(0, 0.1, v) * (1 - smooth(0.65, 1, v));
  return swing * envelope * Math.sin(2 * Math.PI * hz * (t - start));
}

/** One drop of water: where it leaves the pig, how it flies off, and when (seconds after the shake starts). */
export interface Drop {
  from: readonly [number, number, number];
  velocity: readonly [number, number, number];
  delay: number;
}

/** Where a drop is at a moment, and how much of it still shows; null before it sets off and after it is gone. */
export function droplet(d: Drop, t: number): { position: [number, number, number]; alpha: number } | null {
  // A hair under zero is the moment it sets off: seconds added up in floating point land a little either side.
  const raw = t - REACTION.brace - d.delay;
  if (raw < -1e-9 || raw > REACTION.drops.life) return null;
  const age = Math.max(0, raw);
  return {
    position: [d.from[0] + d.velocity[0] * age, d.from[1] + d.velocity[1] * age - 0.5 * G * age * age, d.from[2] + d.velocity[2] * age],
    alpha: 1 - smooth(0.45, 1, age / REACTION.drops.life),
  };
}

/** Whether the reaction still moves, so the game doesn't fall asleep on it. */
export function stillMoving(t: number): boolean {
  return t < REACTION.end;
}

/**
 * The oinks still ahead `t` seconds into the reaction: how long until each, and how high it sings. One already due is
 * skipped, not played late, so a pig posed at its end (the shelf's react(60) for a level finished before) stays quiet.
 */
export function oinksAhead(t: number): { delay: number; pitch: number }[] {
  return REACTION.oinks.flatMap((at, i) => (at >= t ? [{ delay: at - t, pitch: REACTION.oinkPitch[i] }] : []));
}
