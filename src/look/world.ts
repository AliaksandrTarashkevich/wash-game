import * as THREE from 'three';
import type { Level } from '../levels/level';
import { BACKDROPS, lookFor, type BackdropId } from './looks';
import { worldsFor } from './pick';
import type { Backdrop } from './types';

/** What the world needs of a level: its look, and its id for the world the player picked for it with B. */
export type LookOf = Pick<Level, 'look'> & { id?: string };

/** The worlds the player picked, per level (pick.ts). */
export interface PickedWorlds {
  get(levelId: string): BackdropId | null;
}

/**
 * The world around the table: the desk or the sky a level's look names (or the one the player picked for it), its
 * background and its fill light. The shelf stands in its own (lookFor(null)). Each world is built the first time it is
 * needed and kept, so going back and forth between the shelf and a level swaps them at once.
 */
export class World {
  /** The room's fill light, set by the world. */
  readonly hemi = new THREE.HemisphereLight();
  /** The fill light's color times its strength, for what shades itself (the water): updated in place on each swap. */
  readonly ambient = new THREE.Color();
  /** Called after each swap. */
  onChange: ((backdrop: Backdrop) => void) | null = null;
  private readonly listeners: ((backdrop: Backdrop) => void)[] = [];
  private readonly built = new Map<BackdropId, Backdrop>();
  private id: BackdropId | null = null;
  private now: Backdrop | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    /** The address, which may ask for another world to try (?bg=sky); B's pick rewrites it when it names one. */
    public search = '',
    /** The worlds the player picked with B, which stand in for a level's own. */
    private readonly picks: PickedWorlds | null = null,
  ) {
    scene.add(this.hemi);
  }

  /** Also called after each swap, after onChange. */
  listen(f: (backdrop: Backdrop) => void): void {
    this.listeners.push(f);
  }

  /** Which world stands now. */
  get current(): BackdropId | null {
    return this.id;
  }

  /**
   * Which world a level stands in (the shelf's for null): the address's, else the player's pick if the level still lets
   * B go there, else the level's own.
   */
  worldOf(level: LookOf | null): BackdropId {
    const picked = level?.id ? (this.picks?.get(level.id) ?? null) : null;
    return lookFor(level, this.search, picked && level && worldsFor(level).includes(picked) ? picked : null).backdrop;
  }

  /** Builds the world of a level's look (the shelf's for null) without putting it up, so putting it up later is instant. */
  prepare(level: LookOf | null): Backdrop {
    return this.build(this.worldOf(level));
  }

  /** Builds a world by its id, once, without putting it up. */
  build(id: BackdropId): Backdrop {
    let b = this.built.get(id);
    if (!b) {
      b = BACKDROPS[id].build();
      this.built.set(id, b);
    }
    return b;
  }

  /** Puts up the world of a level's look, or the shelf's for null. Does nothing when it already stands. */
  apply(level: LookOf | null): Backdrop {
    const id = this.worldOf(level);
    if (this.now && id === this.id) return this.now;
    if (this.now) this.scene.remove(this.now.group);
    const b = this.build(id);
    this.scene.add(b.group);
    this.scene.background = b.background;
    this.scene.environmentIntensity = b.env;
    this.hemi.color.set(b.hemi.sky);
    this.hemi.groundColor.set(b.hemi.ground);
    this.hemi.intensity = b.hemi.intensity;
    this.ambient.set(b.hemi.sky).multiplyScalar(b.hemi.intensity);
    this.id = id;
    this.now = b;
    this.onChange?.(b);
    for (const f of this.listeners) f(b);
    return b;
  }

  /** Moves what drifts in the world that stands (the clouds). Call it each drawn frame; it never keeps the game awake. */
  update(dt: number): void {
    this.now?.update?.(dt);
  }
}

/**
 * Compiles a world's shaders and uploads its pictures before it is first put up, so the cut to it doesn't stutter.
 * The scene gives the lights the shaders are compiled for. They are compiled for drawing into a buffer, as the game
 * draws its scene (the effects come after), not straight onto the screen: that would be another program.
 */
export function warmUp(renderer: THREE.WebGLRenderer, camera: THREE.Camera, scene: THREE.Scene, group: THREE.Object3D): void {
  group.traverse((o) => {
    const mats = (o as THREE.Mesh).material;
    for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) {
      for (const v of Object.values(m)) if ((v as THREE.Texture)?.isTexture) renderer.initTexture(v as THREE.Texture);
    }
  });
  const buffer = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(buffer);
  renderer
    .compileAsync(group, camera, scene)
    .catch(() => {})
    .finally(() => buffer.dispose());
  renderer.setRenderTarget(before);
}
