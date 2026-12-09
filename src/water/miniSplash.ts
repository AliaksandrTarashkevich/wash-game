import * as THREE from 'three';
import { Splash, type DirtLevels, type SplashEmitter } from './splash';
import type { SplashLook } from './look';
import { SCALE } from '../level3/lance';

/**
 * A look for the wall's splash, at the cottage. There the strip the water paints is a fifth of the wall's (SCALE) but the
 * splash a third (k), so all a look adds to the old splash would bury the door: here it adds half as much, and its foam
 * spreads past the strip in step with the strip.
 */
export function atCleanerSize(look: SplashLook, k: number): SplashLook {
  const half = (x: number): number => 1 + (x - 1) / 2;
  return {
    ...look,
    drops: half(look.drops),
    dropSize: half(look.dropSize),
    dropSpeed: half(look.dropSpeed),
    dropLife: half(look.dropLife),
    mist: half(look.mist),
    mistSize: half(look.mistSize),
    mistSpeed: half(look.mistSpeed),
    foamSize: (look.foamSize * SCALE) / k,
  };
}

/**
 * The wall's splash at the cottage's scale. The whole splash is drawn shrunk k times around the world's origin, and
 * the spot it splashes from is moved out by 1/k, so it lands exactly where the water does while its drops, their
 * spread and its mist all come out k times smaller.
 */
export class MiniSplash {
  readonly splash: Splash;
  private readonly local: SplashEmitter = { point: new THREE.Vector3(), normal: new THREE.Vector3(), incoming: new THREE.Vector3(), reach: 0 };

  constructor(
    dot: THREE.Texture,
    readonly k: number,
  ) {
    this.splash = new Splash(dot);
    this.splash.group.scale.setScalar(k);
  }

  get group(): THREE.Group {
    return this.splash.group;
  }

  /** World height of the table top, where drops landing on it vanish. */
  get tableTop(): number {
    return this.splash.tableTop * this.k;
  }

  set tableTop(y: number) {
    this.splash.tableTop = y / this.k;
  }

  get busy(): boolean {
    return this.splash.busy;
  }

  get dirtState(): { levels: number[]; flying: number } {
    return this.splash.dirtState;
  }

  /** Pixels per metre at 1 m, as for the wall's splash. */
  setPointScale(scale: number): void {
    this.splash.setPointScale(scale * this.k);
  }

  setDirt(levels: DirtLevels | null): void {
    this.splash.setDirt(levels);
  }

  /** The wall's splash look, drawn at this scale (atCleanerSize). */
  setLook(look: SplashLook): void {
    this.splash.setLook(atCleanerSize(look, this.k));
  }

  update(dt: number, emit: SplashEmitter | null): void {
    if (!emit) return this.splash.update(dt, null);
    this.local.point.copy(emit.point).divideScalar(this.k);
    this.local.normal.copy(emit.normal);
    this.local.incoming.copy(emit.incoming);
    this.local.reach = emit.reach / this.k;
    this.local.turn = emit.turn;
    this.splash.update(dt, this.local);
  }
}
