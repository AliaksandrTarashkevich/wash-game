import type * as THREE from 'three';
import { FOAM, rinseStamp, STAGE_ID, type FoamLook, type FoamStage } from '../dirt/foam';
import type { SprayStamp } from '../dirt/mask';
import type { SoapSave } from './save';

/**
 * A two-stage wash, for a level that soaps first (Level.soap; ?soap on any level, to try it): the nozzle starts as a
 * foam gun, and every part is covered in foam to 100%. Then a short pause (the spray stops, a chime, a hint, the
 * badge flips to Rinse) and the water comes on: it rinses the foam off together with the dirt, to 100%, and the
 * usual finale follows. The foam is a layer of its own beside the dirt mask (dirt/foam.ts), so a level without soap
 * pays nothing for it.
 *
 * The steps: soap → switch (SOAP.pause seconds) → rinse → done (the finale, or a level done on an earlier visit).
 */
export type SoapStep = 'soap' | 'switch' | 'rinse' | 'done';

/** pause: seconds from the last part soaped to the water coming on. */
export const SOAP = { pause: 1.4 };

/** What the player reads. The hints lane may reword them, or show them its own way (SoapWash.hint). */
export const SOAP_HINTS = {
  /** At the table, before the first foam. */
  start: 'Soap first: cover everything in foam, then rinse it off',
  /** Everything is soaped: the water comes on. */
  rinse: 'All soaped! Now rinse it off, foam and dirt together',
  /** Near the end of the soap stage the bare spots glow (the rinse keeps the game's own glow hint). */
  glow: 'The last bare spots glow now · G turns the glow off',
  /** Added to V's hint while the foam gun is on: the water picked shows in the rinse. */
  water: 'after the soap',
};

/** What SoapWash needs of the foam: FoamMask (dirt/foam.ts), or a fake in tests. */
export interface FoamLayer {
  fill(value: number): void;
  update(dt: number, stamp: SprayStamp | null, stage: FoamStage): boolean;
  measure(stage: FoamStage): Promise<Float32Array>;
  snap(part: number, stage: FoamStage): void;
  exportState(): Promise<Uint8Array>;
  importState(data: Uint8Array): void;
  peek(uv: THREE.Vector2): Promise<number> | null;
  /** Read back at once, stalling the GPU: dev checks only. */
  sample(uv: THREE.Vector2): number;
}

/** The two-stage wash's steps, over the foam layer and the dirt mask. main.ts calls it at its hook points. */
export class SoapWash {
  /** Shows a hint; main.ts gives the HUD's toast. */
  hint: (text: string) => void = () => {};
  /** The step changed: the spray's look, the badge, the sounds follow it. */
  onStep: (step: SoapStep) => void = () => {};
  /** The pause is over and the rinse begins: main.ts starts the parts afresh and takes a reading. */
  onRinse: () => void = () => {};
  private now: SoapStep = 'soap';
  private left = 0;
  /** Bumps on every step: a reading taken before it is stale. */
  private epoch = 0;
  private soapAmount = 0;

  constructor(
    readonly foam: FoamLayer,
    private readonly dirt: { snap(part: number): void },
    private readonly look: FoamLook,
  ) {
    foam.fill(0);
    look.stage.value = STAGE_ID.soap;
  }

  get step(): SoapStep {
    return this.now;
  }

  /** The nozzle is a foam gun: while soaping, and through the pause after it. */
  get foamGun(): boolean {
    return this.now === 'soap' || this.now === 'switch';
  }

  get soaping(): boolean {
    return this.now === 'soap';
  }

  /** The pause between the stages: nothing sprays. */
  get switching(): boolean {
    return this.now === 'switch';
  }

  /** All the foam the soap stage laid (the stars count it); 0 until everything is soaped. */
  get soapStart(): number {
    return this.soapAmount;
  }

  /** The stamp the dirt mask gets this frame: none while the foam gun is on, loosened by the soap while rinsing. */
  forDirt(stamp: SprayStamp | null): SprayStamp | null {
    if (!stamp || this.foamGun) return null;
    return this.now === 'rinse' ? rinseStamp(stamp) : stamp;
  }

  /**
   * Each frame, after the dirt mask (the foam reads its wetness): lays or rinses the foam, or counts the pause down.
   * Returns whether the foam changed.
   */
  update(dt: number, stamp: SprayStamp | null): boolean {
    if (this.now === 'switch') {
      this.left -= dt;
      if (this.left <= 0) {
        this.go('rinse');
        this.onRinse();
      }
      return false;
    }
    if (this.now === 'soap' || this.now === 'rinse') return this.foam.update(dt, stamp, this.now);
    return false;
  }

  /**
   * A reading of the stage for the PartTracker ([to do, counted, amount, 0] per block). None in the pause or once
   * done, and a reading that comes back after the step changed is stale: both reject.
   */
  measure(): Promise<Float32Array> {
    const step = this.now;
    if (step !== 'soap' && step !== 'rinse') return Promise.reject(new Error(`no reading while ${step}`));
    const epoch = this.epoch;
    return this.foam.measure(step).then((stats) => {
      if (this.epoch !== epoch) throw new Error('stale reading');
      return stats;
    });
  }

  /** A part is done: soaping, foam covers it at once; rinsing, its dirt and foam come off at once. */
  snap(part: number): void {
    if (this.now === 'soap') this.foam.snap(part, 'soap');
    else if (this.now === 'rinse') {
      this.dirt.snap(part);
      this.foam.snap(part, 'rinse');
    } else this.dirt.snap(part);
  }

  /** Everything is soaped (`start`: all the foam laid, the soap tracker's startAmount): the pause, then the rinse. */
  allSoaped(start: number): void {
    if (this.now !== 'soap') return;
    this.soapAmount = start;
    this.left = SOAP.pause;
    this.go('switch');
    this.hint(SOAP_HINTS.rinse);
  }

  /** The player reaches the table: before any foam, says what to do. */
  greet(): void {
    if (this.now === 'soap') this.hint(SOAP_HINTS.start);
  }

  /** The level is clean (the finale), or was on an earlier visit: no foam left. */
  finish(): void {
    this.foam.fill(0);
    this.go('done');
  }

  /** "Wash again": back to soaping, with no foam. */
  reset(): void {
    this.foam.fill(0);
    this.soapAmount = 0;
    this.go('soap');
  }

  /** The stage and the foam for a save; null once done. In the pause everything is soaped: it saves as rinsing. */
  save(): Promise<SoapSave> | null {
    if (this.now === 'done') return null;
    const stage: SoapSave['stage'] = this.now === 'soap' ? 'soap' : 'rinse';
    const soapStart = this.soapAmount;
    return this.foam.exportState().then((foam) => ({ stage, foam, soapStart }));
  }

  /**
   * Putting a save back, before the tracker's first reading: the saved stage, with the foam that stage started with
   * (none to soap; everything soaped to rinse), so progress counts from there. Then restoreFoam() after the reading.
   */
  begin(save: SoapSave): void {
    this.soapAmount = save.soapStart;
    this.foam.fill(save.stage === 'soap' ? 0 : FOAM.full);
    this.go(save.stage);
  }

  /** The saved foam, after the tracker's first reading. */
  restoreFoam(save: SoapSave): void {
    this.foam.importState(save.foam);
  }

  /** The foam at an atlas uv while rinsing (the suds that fly off), read back without stalling; else null. */
  peek(uv: THREE.Vector2): Promise<number> | null {
    return this.now === 'rinse' ? this.foam.peek(uv) : null;
  }

  private go(step: SoapStep): void {
    this.now = step;
    this.epoch++;
    this.look.stage.value = step === 'done' ? STAGE_ID.done : step === 'rinse' ? STAGE_ID.rinse : STAGE_ID.soap;
    this.onStep(step);
  }
}
