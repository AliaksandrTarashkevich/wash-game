/** Loudest the spray gets (linear gain on the master); keeps peaks under −6 dBFS. */
const MAX_GAIN = 0.6;

/** Two channels of looped pink noise (Paul Kellet's filter): mostly shared, so the jet sits in the middle, a little apart for width. */
function pinkNoise(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    let peak = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      out[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
      b6 = w * 0.115926;
      peak = Math.max(peak, Math.abs(out[i]));
    }
    // Normalize, and fade the loop's ends into each other so it never clicks.
    const fade = Math.floor(ctx.sampleRate * 0.05);
    for (let i = 0; i < len; i++) out[i] /= peak;
    if (ch === 1) {
      const left = buf.getChannelData(0);
      for (let i = 0; i < len; i++) out[i] = 0.75 * left[i] + 0.25 * out[i];
    }
    for (let i = 0; i < fade; i++) {
      const k = i / fade;
      out[len - fade + i] = out[len - fade + i] * (1 - k) + out[i] * k;
    }
  }
  return buf;
}

function biquad(ctx: BaseAudioContext, type: BiquadFilterType, freq: number, q: number, gain = 0): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  f.gain.value = gain;
  return f;
}

/**
 * The spray's sound graph: a hiss (the jet) and a wobbling body (water hitting the wall), into one master gain.
 * Built on any audio context, so the same graph can be rendered offline to check its levels.
 */
export function buildSprayGraph(ctx: BaseAudioContext) {
  const src = ctx.createBufferSource();
  src.buffer = pinkNoise(ctx, 3);
  src.loop = true;

  const hissLow = biquad(ctx, 'lowpass', 6500, 0.5);
  const hissGain = ctx.createGain();
  hissGain.gain.value = 0.55;
  src.connect(biquad(ctx, 'highpass', 900, 0.7)).connect(biquad(ctx, 'peaking', 3200, 0.9, 3)).connect(hissLow).connect(hissGain);

  // Water hitting the wall: a band of noise whose level wobbles at two unrelated rates, so it splashes rather than drones.
  const bodyGain = ctx.createGain();
  bodyGain.gain.value = 0.5;
  src.connect(biquad(ctx, 'bandpass', 520, 0.8)).connect(bodyGain);
  const lfos = [
    [5.3, 0.18],
    [8.9, 0.12],
  ].map(([freq, depth]) => {
    const osc = ctx.createOscillator();
    osc.frequency.value = freq;
    const amount = ctx.createGain();
    amount.gain.value = depth;
    osc.connect(amount).connect(bodyGain.gain);
    return osc;
  });

  const master = ctx.createGain();
  master.gain.value = 0;
  hissGain.connect(master);
  bodyGain.connect(master);
  master.connect(ctx.destination);

  return {
    src,
    master,
    hissLow,
    start(when = 0): void {
      src.start(when);
      for (const o of lfos) o.start(when);
    },
  };
}

/**
 * The pressure washer's sound, synthesized: no recordings. It starts on the first click or key
 * (browsers only allow sound after a gesture), swells in 60 ms when the spray starts and fades in
 * 180 ms when it stops. Farther hits sound duller and quieter.
 */
export class WaterSound {
  private ctx: AudioContext | null = null;
  private graph: ReturnType<typeof buildSprayGraph> | null = null;
  private target = -1;
  private cutoff = -1;
  private rate = -1;

  /** Call from a user gesture: creates the audio context the first time, resumes it after that. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    this.ctx = new AudioContext();
    this.graph = buildSprayGraph(this.ctx);
    this.graph.start();
  }

  /** `distance`: meters from the camera to where the water lands; `narrow`: the 0° jet, which sings higher. */
  update(s: { on: boolean; distance: number; narrow?: boolean }): void {
    if (!this.ctx || !this.graph) return;
    const t = this.ctx.currentTime;
    const far = Math.min(1, Math.max(0, (s.distance - 2.5) / 4.5));
    const target = s.on ? MAX_GAIN * (1 - 0.4 * far) : 0;
    if (Math.abs(target - this.target) > 0.005) {
      // setTargetAtTime reaches ~95% after three time constants: 60 ms up, 180 ms down.
      this.graph.master.gain.setTargetAtTime(target, t, s.on ? 0.02 : 0.06);
      this.target = target;
    }
    const rate = s.narrow ? 1.35 : 1;
    if (rate !== this.rate) {
      this.graph.src.playbackRate.setTargetAtTime(rate, t, 0.04);
      this.rate = rate;
    }
    const cutoff = 6500 - 3000 * far;
    if (Math.abs(cutoff - this.cutoff) > 50) {
      this.graph.hissLow.frequency.setTargetAtTime(cutoff, t, 0.05);
      this.cutoff = cutoff;
    }
  }

  /** The audio context, once a gesture has unlocked the sound. */
  get context(): AudioContext | null {
    return this.ctx;
  }

  /** For dev checks. */
  get state(): { context: string; target: number } {
    return { context: this.ctx ? this.ctx.state : 'none', target: Math.max(0, this.target) };
  }
}

/**
 * A clean part's chime: a small bell (partials: ratio to the note, level, seconds to fade to 1/e), on the pentatonic
 * scale from C5, one step higher for every part finished, so a level plays a little tune. Partials above `top` Hz are
 * left out, so the high notes stay sweet.
 */
export const CHIME = {
  root: 523.25,
  scale: [0, 2, 4, 7, 9],
  partials: [
    [1, 1, 0.9],
    [2, 0.38, 0.55],
    [3, 0.16, 0.35],
    [4.16, 0.08, 0.25],
    [5.43, 0.04, 0.18],
  ] as [number, number, number][],
  gain: 0.24,
  top: 9000,
  /** Seconds between chimes when parts finish together. */
  gap: 0.22,
};

/** The note of the `order`-th part finished, in Hz. */
export function chimeFrequency(order: number): number {
  const steps = CHIME.scale.length;
  const semis = CHIME.scale[order % steps] + 12 * Math.floor(order / steps);
  return CHIME.root * Math.pow(2, semis / 12);
}

/** Plays the chimes, synthesized: no recordings. Silent until the sound has been unlocked by a gesture. */
export class ChimeBank {
  private out: GainNode | null = null;

  constructor(private readonly context: () => AudioContext | null) {}

  /** The chime of the `order`-th part finished, `delay` seconds from now. */
  play(order: number, delay = 0): void {
    const ctx = this.context();
    if (!ctx) return;
    if (!this.out) {
      this.out = ctx.createGain();
      this.out.gain.value = CHIME.gain;
      this.out.connect(ctx.destination);
    }
    const f = chimeFrequency(order);
    const t0 = ctx.currentTime + 0.01 + delay;
    // Higher notes a little softer, so the tune doesn't turn shrill as it climbs.
    const level = 1 / (1 + 0.05 * order);
    for (const [ratio, gain, fade] of CHIME.partials) {
      if (f * ratio > CHIME.top) continue;
      const osc = ctx.createOscillator();
      osc.frequency.value = f * ratio;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(gain * level, t0 + 0.004);
      g.gain.setTargetAtTime(0, t0 + 0.004, fade);
      osc.connect(g).connect(this.out);
      osc.start(t0);
      osc.stop(t0 + 0.004 + fade * 7);
    }
  }
}

/**
 * Fades the spray out the moment the window loses focus or the tab is hidden. The frame loop that normally
 * stops the sound doesn't run in a background tab, so without this the hiss would go on there.
 */
export function muteWhenAway(
  sound: { update(s: { on: boolean; distance: number }): void },
  win: EventTarget,
  doc: EventTarget & { visibilityState: DocumentVisibilityState },
): void {
  const mute = () => sound.update({ on: false, distance: 0 });
  win.addEventListener('blur', mute);
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'hidden') mute();
  });
}
