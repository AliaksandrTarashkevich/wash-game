import type * as THREE from 'three';
import { FOAM, rinseStamp, STAGE_ID, type FoamStage } from '../dirt/foam';
import type { SprayStamp } from '../dirt/mask';
import type { SoapSave } from './save';

/**
 * A two-stage wash, for a level that soaps first (Level.soap; ?soap on any level, to try it): the nozzle starts as a
 * foam gun, and every part is covered in foam to 100%. Then a short pause (the spray stops, a chime, a hint, the
 * badge flips to Rinse) and the water comes on: it rinses the foam off together with the dirt, to 100%, and the
 * usual finale follows. The foam is a layer of its own beside the dirt mask (dirt/foam.ts), so a level without soap
 * pays nothing for it.
 *
 * Or each part in turn (Level.soap 'each'; ?soap=each), for things washed one at a time, the dishes: a part is soaped,
 * pauses and is rinsed on its own, and only then counts as clean (EachParts in each.ts counts it). The nozzle is what
 * the part it lands on needs, and that part's step is the one that shows (the badge, the hint card).
 *
 * The steps: soap → switch (SOAP.pause seconds) → rinse → done (the finale, or a level done on an earlier visit).
 */
export type SoapStep = 'soap' | 'switch' | 'rinse' | 'done';

/** How a level soaps: everything, then everything rinsed ('all'); or each part soaped and rinsed in turn ('each'). */
export type SoapMode = 'all' | 'each';

/** pause: seconds from the last part soaped (each part in turn: from that part soaped) to the water coming on. */
export const SOAP = { pause: 1.4 };

/**
 * What the player reads as a one-line toast (SoapWash.hint). The card that says what to do at the start, "Soap first,
 * then rinse", is the hints' own (hints.ts), shown once: main.ts passes them the step.
 */
export const SOAP_HINTS = {
  /** Everything is soaped: the water comes on. */
  rinse: 'All soaped! Now rinse it off, foam and dirt together',
  /** Each part in turn: the first part soaped (once; the chime and the badge say it after that). */
  rinseEach: 'Soaped! Now rinse it off, foam and dirt together',
  /** Near the end of the soap stage the bare spots glow (the rinse keeps the game's own glow hint). */
  glow: 'The last bare spots glow now · G turns the glow off',
  /** Added to V's hint while the foam gun is on: the water picked shows in the rinse. */
  water: 'after the soap',
};

/** What SoapWash needs of the foam: FoamMask (dirt/foam.ts), or a fake in tests. */
export interface FoamLayer {
  fill(value: number): void;
  /** No foam where a part soaps, all of it where it rinses or is done (by the stages set). */
  fillStaged(): void;
  /** Each part's stage, STAGE_ID by part: what the measurement counts there, and what glows. */
  setStages(byPart: readonly number[]): void;
  update(dt: number, stamp: SprayStamp | null, stage: FoamStage): boolean;
  measure(): Promise<Float32Array>;
  snap(part: number, stage: FoamStage): void;
  exportState(): Promise<Uint8Array>;
  importState(data: Uint8Array): void;
  peek(uv: THREE.Vector2): Promise<number> | null;
  /** Read back at once, stalling the GPU: dev checks only. */
  sample(uv: THREE.Vector2): number;
  /** The part at an atlas uv (−1: none). */
  partAt(uv: THREE.Vector2): number;
}

/** What the surfaces show of a step: soaping (and in the pause after it) the bare spots, rinsing what is left. */
const stageOf = (step: SoapStep): number => (step === 'done' ? STAGE_ID.done : step === 'rinse' ? STAGE_ID.rinse : STAGE_ID.soap);

/** The two-stage wash's steps, over the foam layer and the dirt mask. main.ts calls it at its hook points. */
export class SoapWash {
  /** Shows a hint; main.ts gives the HUD's toast. */
  hint: (text: string) => void = () => {};
  /** The step that shows changed: the spray's look, the badge, the sounds follow it. */
  onStep: (step: SoapStep) => void = () => {};
  /** Everything is soaped (null), or each part in turn, that part: the chime, and bubbles rise off the part. */
  onSoaped: (part: number | null) => void = () => {};
  /** Everything soaped, the pause is over and the rinse begins: main.ts starts the parts afresh and takes a reading. */
  onRinse: () => void = () => {};
  /** Each part soaped and rinsed in turn. */
  readonly each: boolean;
  /** Soaping everything first: the step of all the parts. */
  private now: SoapStep = 'soap';
  private left = 0;
  /** Each part in turn: each part's step, the seconds left of its pause, and the part the spray last landed on. */
  private readonly steps: SoapStep[];
  private readonly lefts: Float64Array;
  private aimed = -1;
  /** The step onStep last told (each part in turn: the step that shows moves with the aim). */
  private shown: SoapStep = 'soap';
  private told = false;
  /** Bumps on every step: a reading taken before it is stale. */
  private epoch = 0;
  private soapAmount = 0;

  constructor(
    readonly foam: FoamLayer,
    private readonly dirt: { snap(part: number): void },
    partCount: number,
    mode: SoapMode = 'all',
  ) {
    this.each = mode === 'each';
    this.steps = new Array<SoapStep>(partCount).fill('soap');
    this.lefts = new Float64Array(partCount);
    foam.fill(0);
    foam.setStages(this.steps.map(stageOf));
  }

  /** The step that shows: of everything; each part in turn, of the part the spray last landed on, unless clean. */
  get step(): SoapStep {
    if (!this.each) return this.now;
    // The part the spray lands on, unless it is clean: then the first part still to wash (on the dishes, the next one
    // in, before the spray has even reached it).
    const aimed = this.aimed >= 0 ? this.steps[this.aimed] : 'done';
    return aimed !== 'done' ? aimed : (this.steps.find((s) => s !== 'done') ?? 'done');
  }

  /** Each part's step (each part in turn), for checks. */
  /** Each part in turn: the part the spray last landed on (−1 before it lands anywhere). */
  get aimedPart(): number {
    return this.aimed;
  }

  get partSteps(): readonly SoapStep[] {
    return this.each ? this.steps : this.steps.map(() => this.now);
  }

  /** The nozzle is a foam gun: while soaping, and through the pause after it. */
  get foamGun(): boolean {
    const step = this.step;
    return step === 'soap' || step === 'switch';
  }

  /** Soaping everything first, before the rinse: the parts count the foam (never true each part in turn). */
  get soaping(): boolean {
    return !this.each && this.now === 'soap';
  }

  /** The pause between the stages: nothing sprays. */
  get switching(): boolean {
    return this.step === 'switch';
  }

  /** All the foam the soap stage laid (the stars count it): each part's, once it is soaped. */
  get soapStart(): number {
    return this.soapAmount;
  }

  /** A part's step (EachParts reads it). */
  stepOf(part: number): SoapStep {
    return this.each ? (this.steps[part] ?? 'done') : this.now;
  }

  /** The stamp the dirt mask gets this frame: none while the foam gun is on, loosened by the soap while rinsing. */
  forDirt(stamp: SprayStamp | null): SprayStamp | null {
    if (!stamp || this.foamGun) return null;
    return this.step === 'rinse' ? rinseStamp(stamp) : stamp;
  }

  /** Each part in turn: the spray lands at this atlas uv, and the nozzle becomes what that part needs. */
  aimAt(uv: THREE.Vector2): void {
    if (!this.each) return;
    const p = this.foam.partAt(uv);
    if (p < 0 || p === this.aimed) return;
    this.aimed = p;
    this.tell();
  }

  /**
   * Each frame, after the dirt mask (the foam reads its wetness): lays or rinses the foam, or counts the pause down.
   * Returns whether the foam changed.
   */
  update(dt: number, stamp: SprayStamp | null): boolean {
    if (this.each) {
      let moved = false;
      for (let p = 0; p < this.steps.length; p++) {
        if (this.steps[p] !== 'switch') continue;
        this.lefts[p] -= dt;
        if (this.lefts[p] <= 0) {
          this.steps[p] = 'rinse';
          moved = true;
        }
      }
      if (moved) this.stepsMoved();
      return this.foam.update(dt, stamp, this.step === 'soap' ? 'soap' : 'rinse');
    }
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
   * A reading for the parts ([to do, counted, amount, 0] per block, each block by its part's stage). Soaping everything
   * first, none in the pause or once done. A reading that comes back after a step changed is stale: both reject.
   */
  measure(): Promise<Float32Array> {
    const step = this.now;
    if (!this.each && step !== 'soap' && step !== 'rinse') return Promise.reject(new Error(`no reading while ${step}`));
    const epoch = this.epoch;
    return this.foam.measure().then((stats) => {
      if (this.epoch !== epoch) throw new Error('stale reading');
      return stats;
    });
  }

  /**
   * A part is done with its step, at once: soaping, foam covers it; rinsing, its dirt and foam come off, and each part in
   * turn, so do a clean part's (the one EachParts just found rinsed). Level-wide, in the pause or once done, only the
   * dirt snaps; each part in turn, a part in its pause stays as it is.
   */
  snap(part: number): void {
    const step = this.stepOf(part);
    if (step === 'soap') this.foam.snap(part, 'soap');
    else if (step === 'rinse' || (this.each && step === 'done')) {
      this.dirt.snap(part);
      this.foam.snap(part, 'rinse');
    } else if (!this.each) this.dirt.snap(part);
  }

  /** Dev checks: every part's step done at once (soaped, or rinsed clean); the next reading moves them on. */
  snapAll(): void {
    for (let p = 0; p < this.steps.length; p++) if (this.stepOf(p) !== 'switch') this.snap(p);
  }

  /** Everything is soaped (`start`: all the foam laid, the soap tracker's startAmount): the pause, then the rinse. */
  allSoaped(start: number): void {
    if (this.each || this.now !== 'soap') return;
    this.soapAmount = start;
    this.left = SOAP.pause;
    this.go('switch');
    this.onSoaped(null);
    this.hint(SOAP_HINTS.rinse);
  }

  /** Each part in turn: a part is soaped (`amount`: the foam it took, for the stars). Its pause, then its rinse. */
  soaped(part: number, amount: number): void {
    if (!this.each || this.steps[part] !== 'soap') return;
    this.soapAmount += amount;
    this.foam.snap(part, 'soap');
    this.steps[part] = 'switch';
    this.lefts[part] = SOAP.pause;
    this.stepsMoved();
    this.onSoaped(part);
    if (!this.told) {
      this.told = true;
      this.hint(SOAP_HINTS.rinseEach);
    }
  }

  /** Each part in turn: a part is rinsed clean. */
  rinsed(part: number): void {
    if (!this.each || this.steps[part] !== 'rinse') return;
    this.steps[part] = 'done';
    this.stepsMoved();
  }

  /** The level is clean (the finale), or was on an earlier visit: no foam left. */
  finish(): void {
    this.foam.fill(0);
    if (!this.each) return this.go('done');
    this.steps.fill('done');
    this.stepsMoved();
  }

  /** "Wash again": back to soaping, with no foam. */
  reset(): void {
    this.foam.fill(0);
    this.soapAmount = 0;
    if (!this.each) return this.go('soap');
    this.steps.fill('soap');
    this.lefts.fill(0);
    this.aimed = -1;
    this.told = false;
    this.stepsMoved();
  }

  /**
   * The stage and the foam for a save; null once done. In the pause the part is soaped: it saves as rinsing. Each part
   * in turn, each part's step too.
   */
  save(): Promise<SoapSave> | null {
    const soapStart = this.soapAmount;
    if (this.each) {
      if (this.steps.every((s) => s === 'done')) return null;
      const steps = this.steps.map((s) => (s === 'switch' ? 'rinse' : s));
      const stage: SoapSave['stage'] = steps.includes('soap') ? 'soap' : 'rinse';
      return this.foam.exportState().then((foam) => ({ stage, foam, soapStart, steps }));
    }
    if (this.now === 'done') return null;
    const stage: SoapSave['stage'] = this.now === 'soap' ? 'soap' : 'rinse';
    return this.foam.exportState().then((foam) => ({ stage, foam, soapStart }));
  }

  /**
   * Putting a save back, before the tracker's first reading: the saved stage, with the foam that stage started with
   * (none to soap; everything soaped to rinse), so progress counts from there. Then restoreFoam() after the reading.
   * Each part in turn, the same for each part, by its own step.
   */
  begin(save: SoapSave): void {
    this.soapAmount = save.soapStart;
    if (!this.each) {
      this.foam.fill(save.stage === 'soap' ? 0 : FOAM.full);
      return this.go(save.stage);
    }
    for (let p = 0; p < this.steps.length; p++) this.steps[p] = save.steps?.[p] ?? save.stage;
    this.lefts.fill(0);
    this.aimed = -1;
    this.stepsMoved();
    this.foam.fillStaged();
  }

  /** The saved foam, after the tracker's first reading. */
  restoreFoam(save: SoapSave): void {
    this.foam.importState(save.foam);
  }

  /** The foam at an atlas uv while rinsing (the suds that fly off), read back without stalling; else null. */
  peek(uv: THREE.Vector2): Promise<number> | null {
    return this.step === 'rinse' ? this.foam.peek(uv) : null;
  }

  private go(step: SoapStep): void {
    this.now = step;
    this.epoch++;
    this.foam.setStages(this.steps.map(() => stageOf(step)));
    this.shown = step;
    this.onStep(step);
  }

  /** Each part in turn: a part's step moved: older readings are stale, the surfaces follow, and the step that shows. */
  private stepsMoved(): void {
    this.epoch++;
    this.foam.setStages(this.steps.map(stageOf));
    this.tell();
  }

  private tell(): void {
    const step = this.step;
    if (step === this.shown) return;
    this.shown = step;
    this.onStep(step);
  }
}
