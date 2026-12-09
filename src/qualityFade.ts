import type { Quality } from './perf';

/**
 * Seconds an effect takes to fade in or out when the quality governor changes rungs. Under the governor's settle
 * second, so a cut has faded out before the governor judges whether it made frames faster.
 */
export const FADE_S = 0.8;

/** An effect whose strength goes smoothly from 0 (off, costs nothing) to 1 (full). */
export interface Fader {
  strength: number;
}

type Effect = 'ao' | 'edgeBlur' | 'bloom';
const EFFECTS: Effect[] = ['ao', 'edgeBlur', 'bloom'];

/** How strong each effect is on a rung: 1 on, 0 off. AO's high and medium modes both count as on. */
function goals(q: Quality): Record<Effect, number> {
  return { ao: q.ao === 'off' ? 0 : 1, edgeBlur: q.edgeBlur ? 1 : 0, bloom: q.bloom ? 1 : 0 };
}

const ease = (x: number): number => x * x * (3 - 2 * x);

/**
 * Fades the post effects in and out when the quality changes, so the light never jumps. Ambient occlusion darkens
 * the creases and the bloom lifts the highlights: switched at once, either one flashes the whole picture brighter or
 * darker. Each effect's strength walks toward its rung's in FADE_S, eased at both ends; at 0 the effect is off.
 */
export class QualityFade {
  /** How far along each effect is, 0…1, linear in time; the effects get it eased. */
  private readonly at: Record<Effect, number> = { ao: 1, edgeBlur: 1, bloom: 1 };
  private readonly goal: Record<Effect, number> = { ao: 1, edgeBlur: 1, bloom: 1 };

  constructor(private readonly effects: Record<Effect, Fader>) {}

  /** Heads for a rung's effects; `instant` puts them there at once (benchmarks, rungs held from the console). */
  set(q: Quality, instant = false): void {
    Object.assign(this.goal, goals(q));
    if (!instant) return;
    Object.assign(this.at, this.goal);
    this.apply();
  }

  /** Moves every fading effect on by `dt` seconds. */
  update(dt: number): void {
    if (!this.busy) return;
    const step = dt / FADE_S;
    for (const k of EFFECTS) {
      const d = this.goal[k] - this.at[k];
      this.at[k] = Math.abs(d) <= step ? this.goal[k] : this.at[k] + Math.sign(d) * step;
    }
    this.apply();
  }

  /** Some effect is still fading: the frame loop keeps drawing until the light has settled. */
  get busy(): boolean {
    return EFFECTS.some((k) => this.at[k] !== this.goal[k]);
  }

  private apply(): void {
    for (const k of EFFECTS) this.effects[k].strength = ease(this.at[k]);
  }
}

/** The parts of N8AO's post pass that fading needs. */
interface AoPass {
  enabled: boolean;
  configuration: { intensity: number };
}

/**
 * N8AO's pass as a Fader. It darkens by pow(occlusion, intensity), so scaling the intensity down to 0 eases the
 * occlusion away to nothing; at 0 the pass is switched off, which leaves the very same picture and costs nothing.
 * The full intensity is the one configured when this is made.
 */
export function aoFader(ao: AoPass): Fader {
  const full = ao.configuration.intensity;
  let strength = 1;
  return {
    get strength() {
      return strength;
    },
    set strength(s: number) {
      strength = s;
      ao.enabled = s > 0;
      ao.configuration.intensity = full * s;
    },
  };
}
