import type * as THREE from 'three';
import { FOAM_LOW } from '../dirt/foamRules';
import type { SparkleSpot } from '../fx/sparkles';
import { SoapBadge } from './badge';
import { Bubbles } from './bubbles';
import type { SoapStep } from './soap';
import { FoamSound } from './sound';

/**
 * What a two-stage wash adds to the picture and the sound: bubbles, flecks and suds (bubbles.ts, add `bubbles.points`
 * to the turntable), the foam gun's hiss in place of the water's (sound.ts), and the stage badge (badge.ts). It
 * follows the wash's step (setStep) and main.ts's spray each frame.
 */
export class SoapFx {
  readonly bubbles: Bubbles;
  readonly badge = new SoapBadge();
  private readonly sound: FoamSound;
  private step: SoapStep = 'soap';
  private on = false;
  private distance = 0;
  private landing = false;
  /** How much foam shows just ahead of the water, 0–1 (read back a few times a second while rinsing). */
  private foamAhead = 0;

  /** `audio`: the game's audio context, if heard; `muted`: M has the water off; `scale`: a walked level's size. */
  constructor(o: { audio: () => BaseAudioContext | null; muted: () => boolean; scale?: number }) {
    this.bubbles = new Bubbles(o.scale ?? 1);
    this.sound = new FoamSound(o.audio, o.muted);
  }

  setStep(step: SoapStep): void {
    this.step = step;
    this.badge.set(step);
  }

  /** Everything is soaped, or (each part in turn) one part: the notes, and bubbles rise off its spots, if given. */
  soaped(spots: SparkleSpot[], count: number): void {
    this.sound.stageDone();
    if (spots.length) this.bubbles.burst(spots, count);
  }

  /** Each frame: whether the spray runs, how far off it lands (m) and whether it lands on anything. */
  spray(on: boolean, distance: number, landing: boolean): void {
    this.on = on;
    this.distance = distance;
    this.landing = landing;
    if (!on) this.foamAhead = 0;
  }

  /** The spray lands on something washable this frame, at `point` (normal `n`, coming along `dir`), turntable space. */
  land(dt: number, point: THREE.Vector3, n: THREE.Vector3, dir: THREE.Vector3): void {
    if (this.step === 'soap') this.bubbles.soap(dt, point, n, dir);
    else if (this.step === 'rinse' && this.foamAhead > 0) this.bubbles.rinse(dt, point, n, this.foamAhead);
  }

  /** The foam just ahead of the water, as read back (FoamMask units): how much of it shows. */
  seeFoam(foam: number): void {
    this.foamAhead = this.on ? Math.min(1, Math.max(0, (foam - FOAM_LOW) / (1 - FOAM_LOW))) : 0;
  }

  /** A part is soaped all over: bubbles rise off it, as sparkles rise off a part washed clean. */
  burst(spots: SparkleSpot[], count: number, delay = 0): void {
    this.bubbles.burst(spots, count, delay);
  }

  /** `scale`: pixels per meter at one meter from the camera. */
  update(dt: number, scale: number): void {
    this.bubbles.setScale(scale);
    this.bubbles.update(dt);
    const foaming = this.on && (this.step === 'soap' || this.step === 'switch');
    const rinsing = this.on && this.step === 'rinse' && this.landing ? this.foamAhead : 0;
    this.sound.update(dt, { foaming, landing: this.landing, distance: this.distance, rinsing });
  }

  /** Whether bubbles still float or suds still slide. */
  get busy(): boolean {
    return this.bubbles.busy;
  }
}
