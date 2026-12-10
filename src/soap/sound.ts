import { crackleBuffer } from '../audio';
import { mulberry32 } from '../rand';

/**
 * The foam gun's sound, in place of the water's while soaping, and the suds under the water while rinsing. Gains on
 * the water's scale (WATER.wash is 0.2 up close).
 * - hiss: the foam gun up close, a soft airy noise around `band` Hz; fizz: the bubbles' crackle in it.
 * - pops: bubbles popping where the foam lands, so many a second, each up to popGain.
 * - rinse: the suds' fizz under the water, at most (all foam under the spot).
 * - attack/release: seconds to swell in and to fade out (time constants).
 * - done: everything soaped, three bright notes (Hz), `gap` s apart, over a few pops.
 */
export const FOAM_SOUND = {
  hiss: 0.07,
  band: 2400,
  fizz: 0.035,
  pops: 7,
  popGain: 0.04,
  rinse: 0.05,
  attack: 0.08,
  release: 0.2,
  done: { notes: [784, 988, 1319], gap: 0.09, gain: 0.12 },
};

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** One frame of the foam's sound: the foam gun on, landing `distance` m from the camera; `rinsing`: foam under the water, 0–1. */
export interface FoamSoundFrame {
  foaming: boolean;
  landing: boolean;
  distance: number;
  rinsing: number;
}

/**
 * The foam's sounds, on the game's audio context once the player has unlocked it (`heard`: none while the sound is
 * switched off, and never under ?mute). The hiss and the fizz follow M with the water (`muted`); the "all soaped"
 * notes ring through it, as the chimes do.
 */
export class FoamSound {
  private ctx: BaseAudioContext | null = null;
  private graph: { hiss: GainNode; fizz: GainNode; dull: BiquadFilterNode; pops: GainNode } | null = null;
  private owe = 0;
  private readonly rand = mulberry32(57);
  private hissTo = -1;
  private fizzTo = -1;
  private topTo = -1;

  constructor(
    private readonly heard: () => BaseAudioContext | null,
    private readonly muted: () => boolean,
  ) {}

  update(dt: number, s: FoamSoundFrame): void {
    const ctx = this.heard();
    if (!ctx) {
      this.fade();
      return;
    }
    const g = this.ensure(ctx);
    const t = ctx.currentTime;
    const far = clamp01((s.distance - 2.5) / 4.5);
    const loud = this.muted() ? 0 : 1 - 0.45 * far;
    const hiss = s.foaming ? FOAM_SOUND.hiss * loud : 0;
    const fizz = (s.foaming ? (s.landing ? FOAM_SOUND.fizz : 0) : FOAM_SOUND.rinse * clamp01(s.rinsing)) * loud;
    this.hissTo = this.follow(g.hiss.gain, this.hissTo, hiss, t);
    this.fizzTo = this.follow(g.fizz.gain, this.fizzTo, fizz, t);
    const top = 9000 + (3500 - 9000) * far;
    if (Math.abs(top - this.topTo) > 20) {
      g.dull.frequency.setTargetAtTime(top, t, 0.08);
      this.topTo = top;
    }
    if (!(s.foaming && s.landing && loud > 0)) {
      this.owe = 0;
      return;
    }
    this.owe += FOAM_SOUND.pops * dt;
    for (; this.owe >= 1; this.owe--) this.pop(t + this.rand() * Math.min(dt, 0.1), loud);
  }

  /** Everything is soaped: three bright notes going up, over a few bubbles popping. */
  stageDone(): void {
    const ctx = this.heard();
    if (!ctx) return;
    const g = this.ensure(ctx);
    const d = FOAM_SOUND.done;
    const t = ctx.currentTime + 0.05;
    d.notes.forEach((f, i) => {
      const t0 = t + i * d.gap;
      // A small bell: the note and two quieter partials that die away sooner.
      for (const [ratio, level, decay] of [
        [1, 1, 0.45],
        [2.76, 0.25, 0.18],
        [5.4, 0.08, 0.08],
      ]) {
        const osc = ctx.createOscillator();
        osc.frequency.value = f * ratio;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0, t0);
        env.gain.linearRampToValueAtTime(d.gain * level, t0 + 0.004);
        env.gain.setTargetAtTime(0, t0 + 0.004, decay);
        osc.connect(env).connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + decay * 7);
      }
    });
    for (let i = 0; i < 6; i++) this.pop(t + 0.1 + this.rand() * 0.5, 1.2, g.pops);
  }

  /** Sets a gain's target if it moved: quickly up, softly down. */
  private follow(param: AudioParam, was: number, to: number, t: number): number {
    if (Math.abs(to - was) <= 0.002) return was;
    param.setTargetAtTime(to, t, to > was ? FOAM_SOUND.attack : FOAM_SOUND.release);
    return to;
  }

  /** The sound was switched off: what plays fades out. */
  private fade(): void {
    if (!this.ctx || !this.graph) return;
    const t = this.ctx.currentTime;
    this.hissTo = this.follow(this.graph.hiss.gain, this.hissTo, 0, t);
    this.fizzTo = this.follow(this.graph.fizz.gain, this.fizzTo, 0, t);
    this.owe = 0;
  }

  /** A bubble popping at `t0`: a sine that rises half again in pitch as it fades, the "blip" of a burst bubble. */
  private pop(t0: number, level: number, out = this.graph?.pops): void {
    const ctx = this.ctx;
    if (!ctx || !out) return;
    const f = 900 + 1500 * this.rand();
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(f, t0);
    osc.frequency.exponentialRampToValueAtTime(f * 1.6, t0 + 0.03);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t0);
    env.gain.linearRampToValueAtTime(FOAM_SOUND.popGain * level * (0.4 + 0.6 * this.rand()), t0 + 0.003);
    env.gain.setTargetAtTime(0, t0 + 0.003, 0.012);
    const pan = ctx.createStereoPanner();
    pan.pan.value = (this.rand() - 0.5) * 0.8;
    osc.connect(env).connect(pan).connect(out);
    osc.start(t0);
    osc.stop(t0 + 0.12);
  }

  /** Builds the sound on `ctx` the first time it is heard: the hiss and the fizz loop, silent until sprayed. */
  private ensure(ctx: BaseAudioContext): NonNullable<FoamSound['graph']> {
    if (this.ctx === ctx && this.graph) return this.graph;
    this.ctx = ctx;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 2);
    const r = mulberry32(5);
    const noise = new Float32Array(len);
    for (let i = 0; i < len; i++) noise[i] = r() * 2 - 1;
    const loop = (data: Float32Array<ArrayBuffer>) => {
      const buf = ctx.createBuffer(1, data.length, sr);
      buf.copyToChannel(data, 0);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      return src;
    };
    const filter = (type: BiquadFilterType, f: number, q = 0.7) => {
      const b = ctx.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      return b;
    };
    const gain = (v: number) => {
      const n = ctx.createGain();
      n.gain.value = v;
      return n;
    };
    const dull = filter('lowpass', 9000);
    dull.connect(ctx.destination);
    const hiss = gain(0);
    const fizz = gain(0);
    const pops = gain(1);
    const hissSrc = loop(noise);
    hissSrc.connect(filter('bandpass', FOAM_SOUND.band, 0.5)).connect(filter('highpass', 700)).connect(hiss).connect(dull);
    const fizzSrc = loop(crackleBuffer(len, sr, 77));
    fizzSrc.connect(filter('highpass', 1500)).connect(fizz).connect(dull);
    pops.connect(dull);
    hissSrc.start();
    fizzSrc.start();
    this.graph = { hiss, fizz, dull, pops };
    this.hissTo = this.fizzTo = this.topTo = -1;
    return this.graph;
  }
}
