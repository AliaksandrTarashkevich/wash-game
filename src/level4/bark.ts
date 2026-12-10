import { SNEEZE } from './reaction';

/**
 * The puppy's voice, synthesized like the pig's oink (no recordings).
 *
 * The bark is a puppy's high, short "arf": a bright sawtooth voice jumps up and falls back within a few hundredths of
 * a second, through two mouth formants that open with it, roughened by a fast flutter, with a puff of breath at its
 * start. The sneeze is a breath in (soft rising hiss), then the "choo": a burst of noise falling from a hiss to a
 * huff over a little thump.
 */
export const BARK = {
  /** Seconds one bark lasts, its loudness, and where (0–1 of its length) its pitch peaks. */
  length: 0.15,
  gain: 0.45,
  peak: 0.22,
  /** The voice's pitch at the start, the peak and the end, Hz. */
  pitch: [520, 830, 430] as const,
  /** How fast its loudness flutters (the rasp of a bark), and how deep. */
  flutter: 72,
  depth: 0.28,
  /** The puff of breath at its start: how loud, how long (seconds). */
  breath: 0.22,
  breathLength: 0.035,
};

/** The sneeze: the breath in, the "choo" (when it comes is SNEEZE.choo.at), and its thump. */
export const SNEEZE_SOUND = {
  inhale: { length: 0.3, gain: 0.07 },
  choo: { length: 0.16, gain: 0.5, from: 3200, to: 1100 },
  thump: { length: 0.07, gain: 0.35, from: 190, to: 85 },
};

const smooth = (t: number) => t * t * (3 - 2 * t);

/** The voice's pitch over one bark, u from 0 to 1, in Hz; `scale` raises the whole bark (the later, happier ones). */
export function barkPitch(u: number, scale = 1): number {
  const [a, top, end] = BARK.pitch;
  const t = Math.min(1, Math.max(0, u));
  const hz = t <= BARK.peak ? a + (top - a) * smooth(t / BARK.peak) : top + (end - top) * smooth((t - BARK.peak) / (1 - BARK.peak));
  return hz * scale;
}

/** A second of white noise for this context, made once (seeded, so it sounds the same every time). */
const noiseFor = new WeakMap<BaseAudioContext, AudioBuffer>();
function noise(ctx: BaseAudioContext): AudioBuffer {
  let buf = noiseFor.get(ctx);
  if (buf) return buf;
  buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let s = 0x9e3779b9;
  for (let i = 0; i < data.length; i++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    data[i] = ((s >>> 0) / 4294967296) * 2 - 1;
  }
  noiseFor.set(ctx, buf);
  return buf;
}

/** A burst of noise through a band-pass whose middle slides from `from` to `to` Hz, with its own loudness curve. */
function hiss(ctx: BaseAudioContext, out: AudioNode, when: number, length: number, gain: number, from: number, to: number, q: number, attack: number) {
  const src = ctx.createBufferSource();
  src.buffer = noise(ctx);
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = q;
  band.frequency.setValueAtTime(from, when);
  band.frequency.exponentialRampToValueAtTime(to, when + length);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, when);
  env.gain.linearRampToValueAtTime(gain, when + attack);
  env.gain.exponentialRampToValueAtTime(0.001, when + length);
  src.connect(band).connect(env).connect(out);
  src.start(when, (when * 7.31) % 0.5);   // a different stretch of the noise each time, the same on a replay
  src.stop(when + length + 0.02);
}

/** One bark at audio time `when` into `out`. */
export function bark(ctx: BaseAudioContext, out: AudioNode, when: number, scale = 1): void {
  const L = BARK.length;
  const stop = when + L + 0.03;
  const voice = ctx.createOscillator();
  voice.type = 'sawtooth';
  const curve = new Float32Array(24);
  for (let i = 0; i < curve.length; i++) curve[i] = barkPitch(i / (curve.length - 1), scale);
  voice.frequency.setValueCurveAtTime(curve, when, L);

  // The rasp: the voice's loudness flutters.
  const rough = ctx.createGain();
  rough.gain.value = 1 - BARK.depth;
  const flutter = ctx.createOscillator();
  flutter.type = 'triangle';
  flutter.frequency.value = BARK.flutter;
  const depth = ctx.createGain();
  depth.gain.value = BARK.depth;
  flutter.connect(depth).connect(rough.gain);

  // The mouth: two formants open on the "a" and close a little on the "rf".
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, when);
  env.gain.linearRampToValueAtTime(BARK.gain, when + 0.006);
  env.gain.setValueAtTime(BARK.gain, when + L * 0.45);
  env.gain.exponentialRampToValueAtTime(0.001, when + L);
  const formant = (from: number, open: number, close: number, q: number, level: number) => {
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(from, when);
    f.frequency.linearRampToValueAtTime(open, when + L * 0.3);
    f.frequency.linearRampToValueAtTime(close, when + L);
    const g = ctx.createGain();
    g.gain.value = level;
    rough.connect(f).connect(g).connect(env);
  };
  formant(900 * scale, 1350 * scale, 850 * scale, 3, 1);
  formant(2100 * scale, 2700 * scale, 1900 * scale, 5, 0.5);
  voice.connect(rough);
  env.connect(out);
  hiss(ctx, out, when, BARK.breathLength, BARK.breath, 2600, 1800, 0.8, 0.004);
  voice.start(when);
  flutter.start(when);
  voice.stop(stop);
  flutter.stop(stop);
}

/** One sneeze starting at audio time `when` (its breath in), the "choo" SNEEZE.choo.at later, as the head snaps. */
export function sneeze(ctx: BaseAudioContext, out: AudioNode, when: number): void {
  const { inhale, choo, thump } = SNEEZE_SOUND;
  hiss(ctx, out, when, inhale.length, inhale.gain, 1800, 3400, 0.7, inhale.length * 0.8);
  const at = when + SNEEZE.choo.at;
  hiss(ctx, out, at, choo.length, choo.gain, choo.from, choo.to, 1.2, 0.005);
  const low = ctx.createOscillator();
  low.type = 'sine';
  low.frequency.setValueAtTime(thump.from, at);
  low.frequency.exponentialRampToValueAtTime(thump.to, at + thump.length);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(thump.gain, at + 0.004);
  env.gain.exponentialRampToValueAtTime(0.001, at + thump.length);
  low.connect(env).connect(out);
  low.start(at);
  low.stop(at + thump.length + 0.02);
}

/** Barks and sneezes when the sound is on: silent until the player has unlocked it, and under ?mute. */
export class DogVoice {
  private out: GainNode | null = null;
  private outCtx: BaseAudioContext | null = null;

  constructor(private readonly context: () => BaseAudioContext | null) {}

  private output(): { ctx: BaseAudioContext; out: GainNode } | null {
    const ctx = this.context();
    if (!ctx) return null;
    if (!this.out || this.outCtx !== ctx) {
      this.out = ctx.createGain();
      this.out.connect(ctx.destination);
      this.outCtx = ctx;
    }
    return { ctx, out: this.out };
  }

  /** A bark `delay` seconds from now; `scale` raises it. */
  bark(delay: number, scale = 1): void {
    const o = this.output();
    if (o) bark(o.ctx, o.out, o.ctx.currentTime + 0.01 + Math.max(0, delay), scale);
  }

  /** A sneeze starting now: its breath in, then the "choo". */
  sneeze(): void {
    const o = this.output();
    if (o) sneeze(o.ctx, o.out, o.ctx.currentTime + 0.01);
  }
}
