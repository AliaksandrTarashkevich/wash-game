/**
 * The dishes' own sounds, synthesized like the chimes (no recordings), all soft: the squeak of clean wet china under a
 * thumb, the knock of a dish settling in its stand, the clink of one landing in the rack, and the air of one flying.
 */
export const SQUEAK = {
  /** Two chirps, each this long, this far apart; the second a little higher. */
  length: 0.15,
  gap: 0.13,
  gain: 0.16,
  /** The pitch at the start, the top and the end of a chirp, Hz. */
  pitch: [1500, 2350, 1750] as const,
  /** Where (0–1 of the chirp) the pitch tops out. */
  peak: 0.35,
  /** The stick and slip of the thumb: how many times a second the tone catches, and how deep. */
  catch: 74,
  depth: 0.55,
};

const smooth = (t: number) => t * t * (3 - 2 * t);

/** The squeak's pitch over one chirp, u from 0 to 1, in Hz; `scale` raises it. */
export function squeakPitch(u: number, scale = 1): number {
  const [a, top, end] = SQUEAK.pitch;
  const t = Math.min(1, Math.max(0, u));
  const hz = t <= SQUEAK.peak ? a + (top - a) * smooth(t / SQUEAK.peak) : top + (end - top) * smooth((t - SQUEAK.peak) / (1 - SQUEAK.peak));
  return hz * scale;
}

function chirp(ctx: BaseAudioContext, out: AudioNode, when: number, scale: number): void {
  const L = SQUEAK.length;
  const voice = ctx.createOscillator();
  voice.type = 'triangle';
  const curve = new Float32Array(24);
  for (let i = 0; i < curve.length; i++) curve[i] = squeakPitch(i / (curve.length - 1), scale);
  voice.frequency.setValueCurveAtTime(curve, when, L);
  const rough = ctx.createGain();
  rough.gain.value = 1 - SQUEAK.depth;
  const stick = ctx.createOscillator();
  stick.type = 'sawtooth';
  stick.frequency.setValueAtTime(SQUEAK.catch, when);
  stick.frequency.linearRampToValueAtTime(SQUEAK.catch * 1.3, when + L);
  const depth = ctx.createGain();
  depth.gain.value = SQUEAK.depth;
  stick.connect(depth).connect(rough.gain);
  const body = ctx.createBiquadFilter();
  body.type = 'bandpass';
  body.frequency.value = 2100 * scale;
  body.Q.value = 2.2;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, when);
  env.gain.linearRampToValueAtTime(SQUEAK.gain, when + 0.02);
  env.gain.setValueAtTime(SQUEAK.gain, when + L * 0.6);
  env.gain.exponentialRampToValueAtTime(0.001, when + L);
  voice.connect(rough).connect(body).connect(env).connect(out);
  voice.start(when);
  stick.start(when);
  voice.stop(when + L + 0.03);
  stick.stop(when + L + 0.03);
}

/** A struck partial: a sine at `hz` that dies away over `decay` seconds. */
function ring(ctx: BaseAudioContext, out: AudioNode, when: number, hz: number, gain: number, decay: number): void {
  const o = ctx.createOscillator();
  o.frequency.value = hz;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(gain, when + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0005, when + decay);
  o.connect(g).connect(out);
  o.start(when);
  o.stop(when + decay + 0.02);
}

/** Air: soft noise through a band that sweeps up and back as a dish flies past. */
function whoosh(ctx: BaseAudioContext, out: AudioNode, when: number, length: number, gain: number): void {
  const n = Math.ceil(ctx.sampleRate * length);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let seed = 7;
  for (let i = 0; i < n; i++) {
    seed = (seed * 16807) % 2147483647;
    data[i] = seed / 1073741823.5 - 1;
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 1.4;
  band.frequency.setValueAtTime(350, when);
  band.frequency.exponentialRampToValueAtTime(1300, when + length * 0.45);
  band.frequency.exponentialRampToValueAtTime(500, when + length);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(gain, when + length * 0.45);
  g.gain.exponentialRampToValueAtTime(0.0005, when + length);
  src.connect(band).connect(g).connect(out);
  src.start(when);
  src.stop(when + length + 0.02);
}

/** Plays the dishes' sounds when the sound is on: silent until the player has unlocked it, and under ?mute. */
export class DishVoice {
  private out: GainNode | null = null;
  private outCtx: BaseAudioContext | null = null;

  constructor(private readonly context: () => BaseAudioContext | null) {}

  private at(delay: number): { ctx: BaseAudioContext; out: AudioNode; when: number } | null {
    const ctx = this.context();
    if (!ctx) return null;
    if (!this.out || this.outCtx !== ctx) {
      this.out = ctx.createGain();
      this.out.connect(ctx.destination);
      this.outCtx = ctx;
    }
    return { ctx, out: this.out, when: ctx.currentTime + 0.01 + Math.max(0, delay) };
  }

  /** Squeaky clean: two chirps. */
  squeak(delay = 0): void {
    const a = this.at(delay);
    if (!a) return;
    chirp(a.ctx, a.out, a.when, 1);
    chirp(a.ctx, a.out, a.when + SQUEAK.gap, 1.12);
  }

  /** A dish settling in the stand: a soft wooden knock and a short ring of china. `size` 0–1: small to big. */
  tock(size = 0.5, delay = 0): void {
    const a = this.at(delay);
    if (!a) return;
    ring(a.ctx, a.out, a.when, 190, 0.16, 0.09);
    ring(a.ctx, a.out, a.when, 560, 0.06, 0.05);
    ring(a.ctx, a.out, a.when + 0.004, 2300 - 700 * size, 0.035, 0.22);
  }

  /** A dish landing in the rack: the clink of china on china and wood. */
  clink(size = 0.5, delay = 0): void {
    const a = this.at(delay);
    if (!a) return;
    const f = 1 - 0.3 * size;
    ring(a.ctx, a.out, a.when, 2650 * f, 0.07, 0.32);
    ring(a.ctx, a.out, a.when, 4120 * f, 0.045, 0.2);
    ring(a.ctx, a.out, a.when, 6010 * f, 0.03, 0.1);
    ring(a.ctx, a.out, a.when + 0.07, 2650 * f * 1.06, 0.035, 0.25);
    ring(a.ctx, a.out, a.when, 240, 0.06, 0.05);
  }

  /** A dish flying `length` seconds. */
  fly(length: number, delay = 0): void {
    const a = this.at(delay);
    if (!a) return;
    whoosh(a.ctx, a.out, a.when, length, 0.035);
  }
}
