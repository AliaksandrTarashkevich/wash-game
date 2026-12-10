import type * as THREE from 'three';
import type { LevelRig } from './rig';

/**
 * Readies the GPU for everything a flight can show, so nothing is drawn for the first time mid-flight: a texture to
 * upload, a mesh to send or a shader to build would freeze that frame (a fifth of a second, opening at a level and
 * flying back to the shelf for the first time).
 *
 * Without freezing the page. On a player's first visit no cache on the machine has these shaders, and readying them
 * all at once froze the page for 7 s (24 s once, one by one). A shader takes two kinds of work, and both are spread:
 * - Compiling: started for many at once, the GPU builds them side by side, off the page's thread
 *   (KHR_parallel_shader_compile).
 * - The first draw: the driver readies the rest of a shader only then (about 40 ms each on an empty cache, the page
 *   held up meanwhile). So a state is drawn a material at a time, within a budget of time per frame; then once whole.
 * A shader built on the spot as it draws (a shadow's, the background's) waits behind every one still compiling, so a
 * state is drawn only once all its shaders are ready, and the next one's start compiling only after the first frame.
 *
 * The first frame waits only for what it shows (first): the scene as it stands. The rest (rest) is readied while the
 * player looks at the shelf, never mid-flight, and a flight asked for before then waits on the ground (hold). The
 * states: the figurines and the shelf dithering as they dissolve, each world a flight can cut to on its own (its
 * backdrop and background, figurines and shelf hidden: their shaders are the same in every world), and all of it whole.
 * Each is drawn into `target`, the buffer the game draws into (its shaders differ from the screen's), none of it left
 * out for being off screen, the shadows too; then the scene is put back as it stood, so no frame shows it.
 */

/** The worlds a flight can cut to: `put` puts up each in turn, `back` the one that stands. */
export interface Worlds {
  put: readonly (() => void)[];
  back(): void;
}

/** What the warm-up works with. */
export interface WarmKit {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  /** The buffer the game draws its scene into. */
  target: THREE.WebGLRenderTarget;
  rigs: readonly LevelRig[];
  shelf: { setOpacity(o: number): void };
  /** How solid the shelf stands now. */
  shelfOpacity(): number;
  worlds: Worlds;
  /** Calls back at the next frame (requestAnimationFrame). */
  nextFrame(cb: () => void): void;
  /** Whether a state may be drawn now: not mid-flight. */
  idle(): boolean;
  /** The page's clock, ms. */
  now?(): number;
}

/** Milliseconds of drawing a frame may spend on the warm-up: before the first frame, and while the shelf shows. */
export const BUDGET = { first: 50, rest: 10 };

/** What the player is told while a flight waits on the ground for more than a moment (HOLD_CUE_MS). */
export const WAIT_HINT = 'Warming up the water…';
/** A wait shorter than this passes unseen. */
export const HOLD_CUE_MS = 300;

/** Something that tells the player a flight waits: shown once the wait is long enough to notice, gone as it takes off. */
export interface HoldCue {
  show(): void;
  hide(): void;
}

/** One state of the warm-up, for checks: the shaders it started building, its draws, and when (ms on the page's clock). */
export interface WarmStep {
  state: string;
  /** Shaders it started building. */
  programs: number;
  compiled: number;
  /** When all its shaders could draw. */
  ready: number;
  /** When it was drawn whole, the last of it. */
  drawn: number;
  /** Its draws, a material each, and the slowest of them (ms, the GPU waited for), with the shaders it built on the spot. */
  draws: number;
  slowest: number;
  slowestMade: number;
}

type Program = { isReady(): boolean };
/** A state of the warm-up: how to put it up, the shaders to wait for, what is left to draw (a material's things each). */
type State = { step: WarmStep; put: () => void; programs: Program[]; draws: ReadonlySet<THREE.Object3D>[]; whole: boolean };

const isDrawn = (o: THREE.Object3D) =>
  (o as THREE.Mesh).isMesh === true || (o as THREE.Points).isPoints === true || (o as THREE.Line).isLine === true || (o as THREE.Sprite).isSprite === true;

export class FlightWarmup {
  /** Every state so far: the first frame's, then the rest. */
  readonly steps: WarmStep[] = [];
  private done = false;
  private held: (() => void) | null = null;
  private cue: { timer: ReturnType<typeof setTimeout> | null; shown: boolean; to: HoldCue } | null = null;
  private readonly now: () => number;

  constructor(private readonly kit: WarmKit) {
    this.now = kit.now ?? (() => performance.now());
  }

  /** Every state a flight can show is drawn: flights may go. */
  get ready(): boolean {
    return this.done;
  }

  /** A flight waits for the warm-up. */
  get holding(): boolean {
    return this.held !== null;
  }

  /**
   * A flight asked for before the GPU is ready for it: `go` runs once it is, or now if it is. A later ask replaces one
   * held. If the wait goes on past HOLD_CUE_MS, `cue` shows until it takes off. Returns whether it ran now.
   */
  hold(go: () => void, cue?: HoldCue): boolean {
    if (this.done) {
      go();
      return true;
    }
    this.held = go;
    if (cue && !this.cue) {
      const c: NonNullable<FlightWarmup['cue']> = { timer: null, shown: false, to: cue };
      c.timer = setTimeout(() => {
        c.timer = null;
        c.shown = true;
        cue.show();
      }, HOLD_CUE_MS);
      this.cue = c;
    }
    return false;
  }

  /**
   * Readies what the first frame shows, the scene as it stands, and resolves once it is drawn: the first frame then
   * costs only what can't be readied ahead (the effects' shaders).
   */
  async first(): Promise<void> {
    await this.drain([this.state('first', () => {})], BUDGET.first);
  }

  /**
   * In the background, after the first frame: every other state's shaders start building, a state a frame, never
   * mid-flight; each state is drawn once they are ready. Then a held flight goes, even if the warm-up failed (a flight
   * that may stutter beats one that never comes).
   */
  async rest(): Promise<void> {
    try {
      const { worlds } = this.kit;
      const states: [string, () => void][] = [
        ['dither', () => this.show(0.5)],
        ...worlds.put.map((put, i): [string, () => void] => [`world ${i}`, () => (put(), this.show(0))]),
        ['whole', () => this.show(1)],
      ];
      const later: State[] = [];
      for (const [name, put] of states) {
        do await this.frame();
        while (!this.kit.idle());
        later.push(this.state(name, put));
      }
      await this.drain(later, BUDGET.rest);
    } finally {
      this.done = true;
      const { held: go, cue } = this;
      this.held = null;
      this.cue = null;
      if (cue?.timer) clearTimeout(cue.timer);
      if (cue?.shown) cue.to.hide();
      go?.();
    }
  }

  private show(amount: number): void {
    for (const r of this.kit.rigs) r.fade.set(amount);
    this.kit.shelf.setOpacity(amount);
  }

  /** Puts a state up into the game's buffer, runs `work`, and puts everything back as it stood. */
  private within(put: () => void, work: () => void): void {
    const { renderer, rigs, shelf, worlds, target } = this.kit;
    const fades = rigs.map((r) => r.fade.value);
    const shelfOpacity = this.kit.shelfOpacity();
    const drawingTo = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    put();
    work();
    worlds.back();
    rigs.forEach((r, i) => r.fade.set(fades[i]));
    shelf.setOpacity(shelfOpacity);
    renderer.setRenderTarget(drawingTo);
    renderer.shadowMap.needsUpdate = true;
  }

  /**
   * Starts building a state's shaders, hidden things' too, and lists its draws: what the camera would draw in it, a
   * material's things at a time.
   */
  private state(name: string, put: () => void): State {
    const { renderer, scene, camera } = this.kit;
    const step: WarmStep = { state: name, programs: 0, compiled: 0, ready: 0, drawn: 0, draws: 0, slowest: 0, slowestMade: 0 };
    this.steps.push(step);
    const programOf = (m: THREE.Material) => (renderer.properties.get(m) as { currentProgram?: Program }).currentProgram ?? null;
    const before = renderer.info.programs?.length ?? 0;
    const programs = new Set<Program>();
    const byMaterial = new Map<THREE.Material, Set<THREE.Object3D>>();
    this.within(put, () => {
      for (const m of renderer.compile(scene, camera)) {
        const p = programOf(m);
        if (p) programs.add(p);
      }
      scene.traverseVisible((o) => {
        if (!isDrawn(o) || !o.layers.test(camera.layers)) return;
        for (const m of [(o as THREE.Mesh).material].flat()) {
          if (!m) continue;
          const only = byMaterial.get(m) ?? new Set();
          only.add(o);
          byMaterial.set(m, only);
        }
      });
    });
    step.programs = (renderer.info.programs?.length ?? 0) - before;
    step.compiled = this.now();
    return { step, put, programs: [...programs], draws: [...byMaterial.values()], whole: false };
  }

  /**
   * State by state: once all its shaders are ready (a shader built on the spot, such as a shadow's, would wait behind
   * any still building), its draws, a material at a time within `budget` ms a frame (at least one), never mid-flight;
   * then the state once whole. Resolves when every state is drawn whole.
   */
  private async drain(states: readonly State[], budget: number): Promise<void> {
    const { renderer } = this.kit;
    for (const s of states) {
      while (!s.programs.every((p) => p.isReady())) await this.frame();
      s.step.ready = this.now();
      while (!s.whole) {
        await this.frame();
        if (!this.kit.idle()) continue;
        const start = this.now();
        do {
          const next = s.draws.shift();
          const t0 = this.now();
          const made = renderer.info.programs?.length ?? 0;
          this.draw(s.put, next ?? null);
          this.sync();
          const ms = Math.round(this.now() - t0);
          s.step.draws++;
          if (ms > s.step.slowest) {
            s.step.slowest = ms;
            s.step.slowestMade = (renderer.info.programs?.length ?? 0) - made;
          }
          if (!next) {
            s.whole = true;
            s.step.drawn = this.now();
          }
        } while (!s.whole && this.now() - start < budget);
      }
    }
  }

  /** Draws a state once, none of it left out for being off screen, the shadows too: only `only`, or all of it. */
  private draw(put: () => void, only: ReadonlySet<THREE.Object3D> | null): void {
    const { renderer, scene, camera } = this.kit;
    const culled: THREE.Object3D[] = [];
    const hidden: [THREE.Object3D, number][] = [];
    this.within(put, () => {
      scene.traverse((o) => {
        if (o.frustumCulled) {
          culled.push(o);
          o.frustumCulled = false;
        }
        if (only && isDrawn(o) && !only.has(o)) {
          hidden.push([o, o.layers.mask]);
          o.layers.mask = 0;
        }
      });
      renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, camera);
      for (const o of culled) o.frustumCulled = true;
      for (const [o, mask] of hidden) o.layers.mask = mask;
    });
  }

  /** Waits for the GPU to take in what was drawn (getError is a round trip to it), so the time it took shows. */
  private sync(): void {
    this.kit.renderer.getContext().getError();
  }

  private frame(): Promise<void> {
    return new Promise((r) => this.kit.nextFrame(r));
  }
}
