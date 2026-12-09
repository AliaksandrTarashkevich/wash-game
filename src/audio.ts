import { mulberry32 } from './rand';

/**
 * The water's sound. The spray itself is a real recording of a garden hose, looped (`public/sounds/spray.mp3`, CC0,
 * see CREDITS.md). Before it the wash was synthesized: m1's bright hiss grated after a while, and the soft, low wash
 * that replaced it was still a noise. That wash stays as the fallback if the recording can't load, and the recording
 * plays exactly as loud as it did. A dry crackle joins the spray only while dirt is actually coming off, so clean
 * brick sounds calm, and a few drops fall after a longer spray; both are made in code. It swells and fades slowly
 * enough that a click doesn't pop. `?water=patter` adds soft drops drumming in the wash. Linear gains at their
 * loudest; time constants in seconds (setTargetAtTime gets about 95% of the way in three).
 */
export const WATER = {
  /** The wash up close. */
  wash: 0.2,
  /**
   * How loud the synthesized wash is heard at full scale, in dB (its channels' mean power after K-weighting, as
   * loudness meters measure): a recording is evened to it, so the water plays as loud as it always did.
   */
  level: -12.9,
  /** Its slow surges: [Hz, depth]. */
  surge: [
    [0.37, 0.1],
    [0.61, 0.06],
  ] as [number, number][],
  /** Swell when the spray starts (about 0.3 s) and fade when it stops (about 0.55 s). */
  attack: 0.1,
  release: 0.18,
  /** The synthesized wash's band, Hz: nothing under `low`, gently rolled off from `top`. */
  low: 140,
  top: 900,
  /**
   * A low-pass after the wash: open up close, so the recording keeps its hiss, dulling to `far` at a distance; the 0°
   * jet opens it `jet` times wider.
   */
  near: 18000,
  far: 3000,
  jet: 1.4,
  /**
   * The crackle at its loudest, when the spot cuts into thick dirt, and how quickly it follows the dirt. Well under the
   * wash: at 0.18 it sounded like radio static over the water.
   */
  grit: 0.05,
  gritFollow: 0.06,
  /** The soft drops of `?water=patter`: so many a second, this loud. */
  patter: { rate: 40, gain: 0.06 },
  /** Drops after a spray of at least `after` seconds: how many, spread over how long, from `delay` after it stops. */
  drips: { after: 0.6, count: 6, seconds: 4, delay: 0.45, gain: 0.15 },
  /** Under a chime or the final chord the water dips to this share for about half a second. */
  duck: 0.12,
};

/**
 * The recorded spray: where it is; the seconds left off each end, because an MP3 encoder pads both with a few dozen ms
 * of silence; the seconds over which its end fades into its start; and its loudest peak, against the synthesized
 * wash's 1 (if evening its loudness would take it past that, it plays quieter instead).
 */
export const SPRAY = {
  url: `${import.meta.env.BASE_URL}sounds/spray.mp3`,
  edge: 0.1,
  fade: 0.25,
  peak: 1.6,
};

export type WaterKind = 'low' | 'patter';

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** The largest absolute sample. */
export function peak(x: Float32Array): number {
  let p = 0;
  for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i]));
  return p;
}

/**
 * A second-order filter (the RBJ cookbook's), run over `x` in place: a low- or high-pass (Butterworth by default), or
 * a high shelf `db` louder from about `freq` up.
 */
function filter(
  x: Float32Array,
  sampleRate: number,
  type: 'lowpass' | 'highpass' | 'highshelf',
  freq: number,
  q = Math.SQRT1_2,
  db = 0,
): void {
  const w = (2 * Math.PI * freq) / sampleRate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  if (type === 'highshelf') {
    const A = Math.pow(10, db / 40);
    const s = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 + (A - 1) * cos + s);
    b1 = -2 * A * (A - 1 + (A + 1) * cos);
    b2 = A * (A + 1 + (A - 1) * cos - s);
    a0 = A + 1 - (A - 1) * cos + s;
    a1 = 2 * (A - 1 - (A + 1) * cos);
    a2 = A + 1 - (A - 1) * cos - s;
  } else {
    b1 = type === 'lowpass' ? 1 - cos : -(1 + cos);
    b0 = b2 = type === 'lowpass' ? b1 / 2 : -b1 / 2;
    a0 = 1 + alpha;
    a1 = -2 * cos;
    a2 = 1 - alpha;
  }
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i];
    const y0 = (b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    x[i] = y0;
  }
}

/**
 * The last `len` samples of `x`, with its end faded into its start over the `fade` samples that follow, so it loops
 * without a seam (equal power: the two ends are unrelated noise).
 */
function seamless(x: Float32Array, len: number, fade: number): Float32Array<ArrayBuffer> {
  const start = x.length - len - fade;
  const out = x.slice(start, start + len);
  // The start fades in over what followed the end, so playing on from the end into the start joins seamlessly.
  for (let i = 0; i < fade; i++) {
    const k = (i + 0.5) / fade;
    out[i] = out[i] * Math.sin((k * Math.PI) / 2) + x[start + len + i] * Math.cos((k * Math.PI) / 2);
  }
  return out;
}

/** The last `len` samples of `x` (after the filters have settled), looping over a 50 ms fade, normalized to peak 1. */
function loopable(x: Float32Array<ArrayBuffer>, len: number, sampleRate: number): Float32Array<ArrayBuffer> {
  const out = seamless(x, len, Math.floor(sampleRate * 0.05));
  const p = peak(out);
  for (let i = 0; i < len; i++) out[i] /= p;
  return out;
}

/**
 * How loud a sound is heard, in dB: its channels' mean power after the K-weighting loudness meters use (ITU-R
 * BS.1770): a high-pass at 38 Hz and 4 dB more from about 1.5 kHz up, where the ear is keener.
 */
function loudness(channels: Float32Array[], sampleRate: number): number {
  let sum = 0;
  for (const c of channels) {
    const k = c.slice();
    filter(k, sampleRate, 'highshelf', 1500, Math.SQRT1_2, 4);
    filter(k, sampleRate, 'highpass', 38, 0.5);
    for (let i = 0; i < k.length; i++) sum += k[i] * k[i];
  }
  return 10 * Math.log10(sum / (channels.length * channels[0].length));
}

/**
 * A decoded recording made ready to loop as the wash: cut from inside it, clear of the silence an MP3 encoder pads
 * both ends with, its end faded into its start, and evened to the synthesized wash's loudness (quieter, if its peaks
 * would otherwise pass SPRAY.peak). Any recording works, so a new one can simply replace the file.
 */
export function sprayLoop(channels: Float32Array[], sampleRate: number): Float32Array<ArrayBuffer>[] {
  const edge = Math.floor(sampleRate * SPRAY.edge);
  const fade = Math.floor(sampleRate * SPRAY.fade);
  const len = channels[0].length - 2 * edge - fade;
  if (len < sampleRate) throw new Error('The recording is too short to loop.');
  const loop = channels.map((c) => seamless(c.subarray(edge, c.length - edge), len, fade));
  const even = Math.pow(10, (WATER.level - loudness(loop, sampleRate)) / 20);
  const g = Math.min(even, SPRAY.peak / Math.max(...loop.map(peak)));
  for (const c of loop) for (let i = 0; i < c.length; i++) c[i] *= g;
  return loop;
}

/** Pink noise (Paul Kellet's filter). */
function pink(n: number, rand: () => number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(n);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < n; i++) {
    const w = rand() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    out[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
    b6 = w * 0.115926;
  }
  return out;
}

const SETTLE = 0.3;

/** The wash: pink noise between WATER.low and WATER.top, rolled off steeply above, `len` samples that loop. */
export function washBuffer(len: number, sampleRate: number, seed: number): Float32Array<ArrayBuffer> {
  const fade = Math.floor(sampleRate * 0.05);
  const x = pink(len + fade + Math.floor(sampleRate * SETTLE), mulberry32(seed));
  filter(x, sampleRate, 'highpass', WATER.low);
  filter(x, sampleRate, 'lowpass', WATER.top);
  filter(x, sampleRate, 'lowpass', WATER.top);
  return loopable(x, len, sampleRate);
}

/** Dry crackle: grains a millisecond or two long at random moments, 500 a second of uneven strength, between 0.8 and 2.5 kHz. */
export function crackleBuffer(len: number, sampleRate: number, seed: number): Float32Array<ArrayBuffer> {
  const rand = mulberry32(seed);
  const fade = Math.floor(sampleRate * 0.05);
  const x = new Float32Array(len + fade + Math.floor(sampleRate * SETTLE));
  const rate = 500;
  for (let t = 0; ; ) {
    t += -Math.log(1 - rand()) / rate;
    const i0 = Math.floor(t * sampleRate);
    if (i0 >= x.length) break;
    // Not too uneven: a few loud grains over a faint rest would set the peak and leave the crackle hard to hear.
    const amp = 0.15 + 0.85 * Math.pow(rand(), 1.2);
    const decay = sampleRate * (0.0004 + 0.0012 * rand());
    for (let k = 0; k < decay * 5 && i0 + k < x.length; k++) x[i0 + k] += amp * (rand() * 2 - 1) * Math.exp(-k / decay);
  }
  filter(x, sampleRate, 'highpass', 800);
  filter(x, sampleRate, 'lowpass', 2500);
  filter(x, sampleRate, 'lowpass', 2500);
  return loopable(x, len, sampleRate);
}

/** One drop: a sine rising about half again in pitch as it fades, the "plip" of a drop landing in water. */
function addDrop(x: Float32Array, at: number, sampleRate: number, freq: number, amp: number): void {
  const n = Math.floor(sampleRate * 0.08);
  let phase = 0;
  for (let k = 0; k < n && at + k < x.length; k++) {
    const t = k / sampleRate;
    phase += (2 * Math.PI * freq * (1 + 0.5 * (1 - Math.exp(-t / 0.012)))) / sampleRate;
    x[at + k] += amp * Math.sin(phase) * Math.exp(-t / 0.018) * Math.min(1, t / 0.002);
  }
}

/** Soft drops drumming, WATER.patter.rate a second, low (300–800 Hz) and rolled off above 1.4 kHz. */
export function patterBuffer(len: number, sampleRate: number, seed: number): Float32Array<ArrayBuffer> {
  const rand = mulberry32(seed);
  const fade = Math.floor(sampleRate * 0.05);
  const x = new Float32Array(len + fade + Math.floor(sampleRate * SETTLE));
  for (let t = 0; ; ) {
    t += -Math.log(1 - rand()) / WATER.patter.rate;
    const at = Math.floor(t * sampleRate);
    if (at >= x.length) break;
    addDrop(x, at, sampleRate, 300 + 500 * rand(), 0.3 + 0.7 * rand());
  }
  filter(x, sampleRate, 'lowpass', 1400);
  return loopable(x, len, sampleRate);
}

/** When the drops after a spray fall, in seconds: `count` of them within `seconds`, thinning out. */
export function dripTimes(count: number, seconds: number, rand: () => number): number[] {
  const times: number[] = [];
  for (let i = 0; i < count; i++) {
    // Evenly spread on a square-root clock, so they come quick at first and then slow down, jittered.
    const u = (i + 0.3 + 0.4 * rand()) / count;
    times.push(seconds * u * u);
  }
  return times;
}

function bufferOf(ctx: BaseAudioContext, channels: Float32Array<ArrayBuffer>[]): AudioBuffer {
  const buf = ctx.createBuffer(channels.length, channels[0].length, ctx.sampleRate);
  channels.forEach((c, i) => buf.copyToChannel(c, i));
  return buf;
}

let sprayBytes: Promise<ArrayBuffer> | null = null;

/** The recorded spray, fetched once per page, decoded on `ctx` and made ready to loop. */
async function loadSpray(ctx: BaseAudioContext): Promise<AudioBuffer> {
  sprayBytes ??= fetch(SPRAY.url).then((r) => {
    if (!r.ok) throw new Error(`${SPRAY.url}: ${r.status}`);
    return r.arrayBuffer();
  });
  // decodeAudioData takes the bytes over, so every context decodes its own copy.
  const decoded = await ctx.decodeAudioData((await sprayBytes).slice(0));
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i));
  return bufferOf(ctx, sprayLoop(channels, decoded.sampleRate));
}

/** The synthesized wash, 4 s that loop: mostly the same noise in both ears, a little apart for width. */
function synthWash(ctx: BaseAudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 4);
  const left = washBuffer(len, ctx.sampleRate, 11);
  const other = washBuffer(len, ctx.sampleRate, 12);
  return bufferOf(ctx, [left, left.map((v, i) => 0.75 * v + 0.25 * other[i])]);
}

function looping(ctx: BaseAudioContext, buffer: AudioBuffer): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  return src;
}

function gain(ctx: BaseAudioContext, value: number): GainNode {
  const g = ctx.createGain();
  g.gain.value = value;
  return g;
}

/**
 * The water's sound graph: the wash (and the patter) and the crackle under one swell-and-fade gain, then the drops,
 * then a dip for chimes and the M switch. Built on any audio context, so it can be rendered offline to check its peaks.
 * The wash itself joins once its recording is decoded (`wash`).
 */
export function buildWater(ctx: BaseAudioContext, kind: WaterKind, out: AudioNode) {
  const len = (s: number) => Math.floor(ctx.sampleRate * s);
  const dull = ctx.createBiquadFilter();
  dull.type = 'lowpass';
  dull.frequency.value = WATER.near;
  dull.Q.value = -3; // dB: no resonant bump
  const surge = gain(ctx, 1);
  dull.connect(surge);
  const lfos = WATER.surge.map(([freq, depth]) => {
    const osc = ctx.createOscillator();
    osc.frequency.value = freq;
    osc.connect(gain(ctx, depth)).connect(surge.gain);
    return osc;
  });
  const stream = gain(ctx, 0);
  surge.connect(stream);

  const sources: AudioBufferSourceNode[] = [];
  if (kind === 'patter') {
    const patter = looping(ctx, bufferOf(ctx, [patterBuffer(len(3), ctx.sampleRate, 21)]));
    patter.connect(gain(ctx, WATER.patter.gain / WATER.wash)).connect(stream);
    sources.push(patter);
  }
  const crackle = looping(ctx, bufferOf(ctx, [crackleBuffer(len(2.5), ctx.sampleRate, 31)]));
  const grit = gain(ctx, 0);
  crackle.connect(grit).connect(stream);
  sources.push(crackle);

  const drops = gain(ctx, 1);
  const duck = gain(ctx, 1);
  const mute = gain(ctx, 1);
  stream.connect(duck);
  drops.connect(duck);
  duck.connect(mute).connect(out);

  return {
    stream,
    dull,
    grit,
    drops,
    duck,
    mute,
    start(when = 0): void {
      sources.forEach((s) => s.start(when));
      lfos.forEach((o) => o.start(when));
    },
    /** Loops `buffer` as the wash from now, fading it in over a few ms so it doesn't click in mid-spray. */
    wash(buffer: AudioBuffer): void {
      const src = looping(ctx, buffer);
      const fadeIn = gain(ctx, 0);
      fadeIn.gain.setTargetAtTime(1, ctx.currentTime, 0.02);
      src.connect(fadeIn).connect(dull);
      src.start();
    },
  };
}

/** The water is heard with the sound switched on, unless M turned the water itself off. */
export const waterHeard = (soundOn: boolean, waterOff: boolean): boolean => soundOn && !waterOff;

/**
 * The pressure washer's sound. It starts on the first click or key (browsers only allow sound after a gesture).
 * Farther hits sound duller and quieter.
 */
export class WaterSound {
  private ctx: BaseAudioContext | null = null;
  private graph: ReturnType<typeof buildWater> | null = null;
  private target = -1;
  private top = -1;
  private dirt = -1;
  private wasOn = false;
  private sprayed = 0;
  private clock = -1;
  private rand = mulberry32(41);
  private washing: 'none' | 'loading' | 'recording' | 'synthesized' = 'none';
  muted = false;
  /** The pause menu's sound switch is off: no sound starts, and what plays goes quiet. */
  private off = false;

  /**
   * `silent` (?mute): no sound at all, for scripted checks that nobody is listening to. `load` gives the recorded
   * spray (checks pass their own).
   */
  constructor(
    readonly kind: WaterKind = 'low',
    readonly silent = false,
    private readonly load: (ctx: BaseAudioContext) => Promise<AudioBuffer> = loadSpray,
  ) {}

  /** Call from a user gesture: creates the audio context the first time, resumes it after that. */
  unlock(): void {
    if (this.silent || this.off) return;
    if (this.ctx) {
      if (this.ctx instanceof AudioContext && this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    void this.attach(new AudioContext());
  }

  /**
   * Builds the sound on `ctx` (an offline context for checks) and starts it. The wash joins once the recording is
   * decoded, or the synthesized one if it can't be; the promise resolves then.
   */
  attach(ctx: BaseAudioContext): Promise<void> {
    this.ctx = ctx;
    const graph = buildWater(ctx, this.kind, ctx.destination);
    this.graph = graph;
    graph.mute.gain.value = waterHeard(!this.off, this.muted) ? 1 : 0;
    graph.start();
    this.washing = 'loading';
    return this.load(ctx).then(
      (buffer) => {
        graph.wash(buffer);
        this.washing = 'recording';
      },
      () => {
        graph.wash(synthWash(ctx));
        this.washing = 'synthesized';
      },
    );
  }

  /**
   * `distance`: meters from the camera to where the water lands; `narrow`: the 0° jet, which sounds a little higher;
   * `landing`: the water hits the diorama (only a spray that landed leaves drops).
   */
  update(s: { on: boolean; distance: number; narrow?: boolean; landing?: boolean }): void {
    if (!this.ctx || !this.graph) return;
    const t = this.ctx.currentTime;
    const dt = this.clock < 0 ? 0 : Math.min(0.1, t - this.clock);
    this.clock = t;
    const far = clamp01((s.distance - 2.5) / 4.5);
    const target = s.on ? WATER.wash * (1 - 0.45 * far) : 0;
    if (Math.abs(target - this.target) > 0.002) {
      this.graph.stream.gain.setTargetAtTime(target, t, s.on ? WATER.attack : WATER.release);
      this.target = target;
    }
    const top = (WATER.near + (WATER.far - WATER.near) * far) * (s.narrow ? WATER.jet : 1);
    if (Math.abs(top - this.top) > 20) {
      this.graph.dull.frequency.setTargetAtTime(top, t, 0.08);
      this.top = top;
    }
    if (s.on && s.landing) this.sprayed += dt;
    if (this.wasOn && !s.on) {
      if (this.sprayed >= WATER.drips.after) this.drops(t + WATER.drips.delay);
      this.sprayed = 0;
    }
    if (!s.on) this.setDirt(0);
    this.wasOn = s.on;
  }

  /** How much dirt shows where the spot cuts in, 0–1: the crackle follows it. */
  setDirt(level: number): void {
    if (!this.ctx || !this.graph) return;
    // A reading that comes back after the spray stopped is stale.
    const d = this.wasOn ? clamp01(level) : 0;
    if (Math.abs(d - this.dirt) < 0.02) return;
    this.graph.grit.gain.setTargetAtTime((WATER.grit / WATER.wash) * d, this.ctx.currentTime, WATER.gritFollow);
    this.dirt = d;
  }

  /** M: the water on or off (chimes keep playing). Returns whether it is now muted. */
  toggleMute(): boolean {
    this.muted = !this.muted;
    this.follow();
    return this.muted;
  }

  /**
   * The pause menu's switch: all of the game's sound on or off. Off, the water goes quiet and `heard` gives the chimes
   * and voices no context to play on. Back on, the next click or key starts the sound.
   */
  setSound(on: boolean): void {
    this.off = !on;
    this.follow();
  }

  /** The water's own mute follows M and the sound switch. */
  private follow(): void {
    if (this.ctx && this.graph) this.graph.mute.gain.setTargetAtTime(waterHeard(!this.off, this.muted) ? 1 : 0, this.ctx.currentTime, 0.05);
  }

  /** Dips the water at `when` (audio time) for about half a second, so a chime rings out over it. */
  duck(when: number): void {
    if (!this.graph) return;
    const g = this.graph.duck.gain;
    g.setTargetAtTime(WATER.duck, when, 0.006);
    g.setTargetAtTime(1, when + 0.35, 0.2);
  }

  /** The drops after a spray, from `when` (audio time). */
  drops(when: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.graph) return;
    for (const dt of dripTimes(WATER.drips.count, WATER.drips.seconds, this.rand)) {
      const t0 = when + dt;
      const f = 700 + 800 * this.rand();
      const osc = ctx.createOscillator();
      osc.frequency.setValueAtTime(f, t0);
      osc.frequency.setTargetAtTime(f * 1.5, t0, 0.012);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, t0);
      env.gain.linearRampToValueAtTime(WATER.drips.gain * (0.5 + 0.5 * this.rand()), t0 + 0.002);
      env.gain.setTargetAtTime(0, t0 + 0.002, 0.018);
      const pan = ctx.createStereoPanner();
      pan.pan.value = this.rand() - 0.5;
      osc.connect(env).connect(pan).connect(this.graph.drops);
      osc.start(t0);
      osc.stop(t0 + 0.15);
    }
  }

  /** The audio context, once a gesture has unlocked the sound. */
  get context(): BaseAudioContext | null {
    return this.ctx;
  }

  /** The context for the chimes and voices to play on: none while the sound is switched off. */
  get heard(): BaseAudioContext | null {
    return this.off ? null : this.ctx;
  }

  /** For dev checks. */
  get state(): {
    context: string; kind: WaterKind; wash: string; target: number; dirt: number; muted: boolean; off: boolean;
  } {
    const context = this.ctx ? (this.ctx instanceof AudioContext ? this.ctx.state : 'offline') : 'none';
    const target = Math.max(0, this.target);
    return { context, kind: this.kind, wash: this.washing, target, dirt: Math.max(0, this.dirt), muted: this.muted, off: this.off };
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
  // Two chimes in a row peaked at −5.8 dBFS with 0.24.
  gain: 0.22,
  top: 9000,
  /** Seconds between chimes when parts finish together. */
  gap: 0.22,
};

/**
 * The end of the level: a warm C major chord on the chimes' bells (semitones from C5), rolled upward, with softer
 * partials and long tails, over a low C that swells in.
 */
export const CHORD = {
  notes: [0, 4, 7, 12],
  roll: 0.07,
  gain: 0.08,
  partials: [
    [1, 1, 1.8],
    [2, 0.25, 1.0],
    [3, 0.08, 0.6],
  ] as [number, number, number][],
  low: { gain: 0.06, attack: 0.25, fade: 1.6 },
};

/** The note of the `order`-th part finished, in Hz. */
export function chimeFrequency(order: number): number {
  const steps = CHIME.scale.length;
  const semis = CHIME.scale[order % steps] + 12 * Math.floor(order / steps);
  return CHIME.root * Math.pow(2, semis / 12);
}

/** A bell: its partials, each rising in 4 ms and fading to 1/e in its own time, from `t0`. */
function bell(ctx: BaseAudioContext, out: AudioNode, f: number, t0: number, level: number, partials: [number, number, number][]): void {
  for (const [ratio, g, fade] of partials) {
    if (f * ratio > CHIME.top) continue;
    const osc = ctx.createOscillator();
    osc.frequency.value = f * ratio;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t0);
    env.gain.linearRampToValueAtTime(g * level, t0 + 0.004);
    env.gain.setTargetAtTime(0, t0 + 0.004, fade);
    osc.connect(env).connect(out);
    osc.start(t0);
    osc.stop(t0 + 0.004 + fade * 7);
  }
}

/**
 * Plays the chimes and the final chord, synthesized: no recordings. Silent until the sound has been unlocked by a
 * gesture. `onPlay` hears when each one sounds (audio time), so the water can make room for it.
 */
export class ChimeBank {
  private out: GainNode | null = null;

  constructor(
    private readonly context: () => BaseAudioContext | null,
    private readonly onPlay?: (when: number) => void,
  ) {}

  private output(ctx: BaseAudioContext): GainNode {
    if (!this.out) {
      this.out = ctx.createGain();
      this.out.connect(ctx.destination);
    }
    return this.out;
  }

  /** The chime of the `order`-th part finished, `delay` seconds from now. */
  play(order: number, delay = 0): void {
    const ctx = this.context();
    if (!ctx) return;
    const t0 = ctx.currentTime + 0.01 + delay;
    this.onPlay?.(t0);
    // Higher notes a little softer, so the tune doesn't turn shrill as it climbs.
    bell(ctx, this.output(ctx), chimeFrequency(order), t0, CHIME.gain / (1 + 0.05 * order), CHIME.partials);
  }

  /** The final chord, `delay` seconds from now. */
  chord(delay = 0): void {
    const ctx = this.context();
    if (!ctx) return;
    const out = this.output(ctx);
    const t0 = ctx.currentTime + 0.01 + delay;
    this.onPlay?.(t0);
    CHORD.notes.forEach((semis, i) => bell(ctx, out, CHIME.root * Math.pow(2, semis / 12), t0 + i * CHORD.roll, CHORD.gain, CHORD.partials));
    const low = ctx.createOscillator();
    low.frequency.value = CHIME.root / 2;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t0);
    env.gain.linearRampToValueAtTime(CHORD.low.gain, t0 + CHORD.low.attack);
    env.gain.setTargetAtTime(0, t0 + CHORD.low.attack, CHORD.low.fade);
    low.connect(env).connect(out);
    low.start(t0);
    low.stop(t0 + CHORD.low.attack + CHORD.low.fade * 7);
  }
}

/**
 * Renders the sound offline and measures its peaks in dBFS: the water up close with the crackle at full, the same
 * with two chimes over it, a spray's drops, and the final chord. Browser only (dev checks).
 */
export async function offlinePeaks(kind: WaterKind): Promise<Record<string, number>> {
  const db = (x: number) => Math.round(200 * Math.log10(Math.max(x, 1e-9))) / 10;
  const render = async (seconds: number, play: (sound: WaterSound, chimes: ChimeBank) => void) => {
    const ctx = new OfflineAudioContext(2, Math.floor(48000 * seconds), 48000);
    const sound = new WaterSound(kind);
    await sound.attach(ctx);
    const chimes = new ChimeBank(() => ctx, (at) => sound.duck(at));
    play(sound, chimes);
    const buf = await ctx.startRendering();
    return db(Math.max(peak(buf.getChannelData(0)), peak(buf.getChannelData(1))));
  };
  return {
    water: await render(4, (s) => {
      s.update({ on: true, distance: 1, landing: true });
      s.setDirt(1);
    }),
    waterWithChimes: await render(4, (s, c) => {
      s.update({ on: true, distance: 1, landing: true });
      s.setDirt(1);
      c.play(0, 1.5);
      c.play(1, 1.5 + CHIME.gap);
    }),
    drops: await render(5, (s) => s.drops(0.2)),
    chord: await render(5, (_, c) => c.chord(0.2)),
  };
}

/**
 * Fades the spray out the moment the window loses focus or the tab is hidden. The frame loop that normally
 * stops the sound doesn't run in a background tab, so without this the water would go on there.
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
