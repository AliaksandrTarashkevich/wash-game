/**
 * The pig's oink, synthesized like the chimes (no recordings): a rough, nasal grunt. A sawtooth voice rises into the
 * "oi" and falls through the "nk", rattling some 30 times a second as a pig's grunt does, through two mouth formants
 * that open and close with it.
 */
export const OINK = {
  /** Seconds one oink lasts, its loudness, and where (0–1 of its length) its pitch peaks. */
  length: 0.24,
  gain: 0.55,
  peak: 0.28,
  /** The voice's pitch at the start, the peak and the end, Hz. */
  pitch: [165, 255, 130] as const,
  /** How many times a second the grunt rattles, and how deep. */
  rattle: 31,
  depth: 0.4,
};

const smooth = (t: number) => t * t * (3 - 2 * t);

/** The voice's pitch over one oink, u from 0 to 1, in Hz; `scale` raises the whole oink (the second, happier one). */
export function oinkPitch(u: number, scale = 1): number {
  const [a, top, end] = OINK.pitch;
  const t = Math.min(1, Math.max(0, u));
  const hz = t <= OINK.peak ? a + (top - a) * smooth(t / OINK.peak) : top + (end - top) * smooth((t - OINK.peak) / (1 - OINK.peak));
  return hz * scale;
}

/** One oink at audio time `when` into `out`. */
export function oink(ctx: BaseAudioContext, out: AudioNode, when: number, scale = 1): void {
  const L = OINK.length;
  const stop = when + L + 0.03;
  const voice = ctx.createOscillator();
  voice.type = 'sawtooth';
  const curve = new Float32Array(24);
  for (let i = 0; i < curve.length; i++) curve[i] = oinkPitch(i / (curve.length - 1), scale);
  voice.frequency.setValueCurveAtTime(curve, when, L);

  // The rattle: the voice's loudness pulses.
  const rough = ctx.createGain();
  rough.gain.value = 1 - OINK.depth;
  const rattle = ctx.createOscillator();
  rattle.type = 'square';
  rattle.frequency.value = OINK.rattle;
  const depth = ctx.createGain();
  depth.gain.value = OINK.depth;
  rattle.connect(depth).connect(rough.gain);

  // The mouth: two formants open into the "oi" and close on the "nk".
  const formant = (from: number, open: number, close: number, q: number, level: number) => {
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(from, when);
    f.frequency.linearRampToValueAtTime(open, when + L * 0.4);
    f.frequency.linearRampToValueAtTime(close, when + L);
    const g = ctx.createGain();
    g.gain.value = level;
    rough.connect(f).connect(g);
    return g;
  };
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, when);
  env.gain.linearRampToValueAtTime(OINK.gain, when + 0.012);
  env.gain.setValueAtTime(OINK.gain, when + L * 0.7);
  env.gain.exponentialRampToValueAtTime(0.001, when + L);
  formant(430, 730, 380, 4, 1).connect(env);
  formant(1100, 1850, 950, 6, 0.6).connect(env);
  voice.connect(rough);
  env.connect(out);
  voice.start(when);
  rattle.start(when);
  voice.stop(stop);
  rattle.stop(stop);
}

/** Plays oinks when the sound is on: silent until the player has unlocked it, and under ?mute. */
export class OinkVoice {
  private out: GainNode | null = null;
  private outCtx: BaseAudioContext | null = null;

  constructor(private readonly context: () => BaseAudioContext | null) {}

  /** An oink `delay` seconds from now; `scale` raises it. */
  play(delay: number, scale = 1): void {
    const ctx = this.context();
    if (!ctx) return;
    if (!this.out || this.outCtx !== ctx) {
      this.out = ctx.createGain();
      this.out.connect(ctx.destination);
      this.outCtx = ctx;
    }
    oink(ctx, this.out, ctx.currentTime + 0.01 + Math.max(0, delay), scale);
  }
}
