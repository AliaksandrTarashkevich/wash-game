import type * as THREE from 'three';
import type { Frame } from '../dirt/atlas';
import type { DirtMask } from '../dirt/mask';
import type { DirtLook } from '../dirt/material';
import type { MeshAtlas } from '../dirt/meshAtlas';
import type { MeshDirtLook } from '../dirt/meshMaterial';
import type { FrameSource } from '../dirt/surfaces';
import type { LevelBase, LevelLook } from '../look/looks';
import type { Ground } from '../look/types';
import type { PartAt } from '../parts';
import type { Footing, Hit, Proxy } from '../spray/aim';
import type { Hold, Landing } from '../spray/landing';
import type { Nozzle } from '../spray/nozzles';
import type { Figurine } from '../shelf/figurine';
import type { MeshDirtSpec } from './dirt';

/**
 * One level of the game: a diorama to wash clean. The engine (main.ts) does the washing, the water, the points, the
 * finale and the saves; a level only says what stands on its table, what washes, and how it splits into parts.
 * New levels go into LEVELS (levels/index.ts) and open with ?level=<id>.
 */
export interface Level {
  /** Its name in the address (?level=wall) and in code. */
  id: string;
  /** The name on the card at the top left, and on the shelf. */
  title: string;
  /** The IndexedDB record of a half-washed level. The wall keeps 'level1', so saves made before levels still load. */
  saveKey: string;
  /** The file "Save photo" downloads. */
  photo: string;
  /**
   * A two-stage wash (src/soap/): the nozzle is a foam gun until every part is soaped to 100%, then the water rinses
   * foam and dirt off together. 'each': each part is soaped, then rinsed, before it counts as clean, for things washed
   * one at a time (the dishes). Off when left out; ?soap (or ?soap=all, ?soap=each) turns it on for any level, to try.
   */
  soap?: boolean | 'each';
  /**
   * What it stands on and the world around the table, by name from the tables in look/looks.ts: the garden chunk on
   * a desk by a window when it names no look; a base of its own when the look names no base (the cottage's turntable).
   * The engine puts up the world (applyLook); build() gets the base from kit.base(). ?base= and ?bg= in the address
   * try others.
   */
  look?: LevelLook;
  /** Builds the diorama; may load models first. Called once per page. */
  build(kit: LevelKit): Diorama | Promise<Diorama>;
}

/** What the engine lends a level while it builds. */
export interface LevelKit {
  /**
   * The dirt every washable material of the level shares: one atlas over all of these frames, frame ids 0…n−1 in
   * order. Call it once, as soon as the frames are known (a prop's frame may need its built mesh), and before patching
   * any material with patchDirtMaterial. The returned look's atlas lays out the patches (atlas.patches).
   */
  dirt(frames: Frame[]): DirtLook;
  /**
   * Instead of dirt(), for shapes boxes can't describe (the pig): the dirt lives on the models' own second unwraps
   * (uv1), one MeshAtlas over the spec's parts. Call it once, then attachDirt() and patchMeshDirtMaterial() on every
   * washable mesh. The engine draws the atlas and finds what the water can reach after build().
   */
  meshDirt(spec: MeshDirtSpec): MeshDirtLook & { atlas: MeshAtlas };
  /** The sound's audio context, for the level's own sounds (the pig's oink): null until the player has unlocked the sound, and always under ?mute. */
  audio(): BaseAudioContext | null;
  /**
   * The base of the level's look, built for what the level says about the ground on it (puddles, a wall, where people
   * stand). Add its group to the root and give its footing to the Diorama; the engine lifts everything by -bottom.
   * When the look names no base, the group is empty and has no id: the level stands on its own.
   */
  base(ground: Ground): LevelBase;
}

/** Where the water presses on a washable surface this frame, in turntable space. */
export interface Press {
  /** The middle of the spot, on the surface, and the surface's normal there (facing the water). */
  point: THREE.Vector3;
  normal: THREE.Vector3;
  /** The way the water flies, unit length. */
  dir: THREE.Vector3;
  /** The nozzle it comes from: its spot and its power. */
  nozzle: import('../spray/nozzles').Nozzle;
  /** How far the fan's strip is turned from upright around the stream, radians (spray/hand.ts FanTurn); 0 if not given. */
  turn?: number;
}

/** A level's diorama, built. Points and boxes are in turntable space, where y = TABLE.H is the top of the base. */
export interface Diorama {
  /** Everything on the turntable: the base and what stands on it. The engine lifts it by −footing.bottom and turns it. */
  root: THREE.Object3D;
  /** The base under the diorama: how far down its side goes, and how far the desk under it reaches. */
  footing: Footing;
  /** Box levels (kit.dirt): the washable frames with their meshes, one per frame given to kit.dirt(), in the same order. */
  sources?: FrameSource[];
  /** What the stream can hit, as boxes in turntable space. */
  proxies: Proxy[];
  /** The parts, ticked off one by one as they come clean; ids are 0…n−1 in list order. */
  parts: { id: number; name: string }[];
  /** Box levels: which part a point of the atlas belongs to. (A mesh atlas knows: each part has its own square.) */
  partAt?: PartAt;
  /**
   * The level's own shapes, for what boxes can't describe (the pig's round body): where a ray in turntable space meets
   * them first, or null. Tried along with the boxes; the nearer wins. Its frame joins strokes: give one connected
   * model one frame (the pig: 0), so a stroke runs on across its parts' seams.
   */
  hit?(ray: THREE.Ray): Hit | null;
  /**
   * For parts that move about (the dishes fly to a stand and away): where part `part` stands now, as a matrix from
   * where its dirt was made (the space the level gave meshDirt) to turntable space, or null where it stands as made.
   * The engine takes the stream's hits on it back through it, and bursts its sparkles where it stands. Keep a part
   * turned as its dirt was made, up still up (a turn about y is fine): the fan's strip and running water go by "up".
   */
  moved?(part: number): THREE.Matrix4 | null;
  /** Part `part` came clean, or was clean in the save the level came back from (`restored`): the level can answer it. */
  partDone?(part: number, restored: boolean): void;
  /**
   * A level you walk through as the tiny cleaner instead of turning the table (the cottage). With it, the walk moves
   * the camera, the water starts at the cleaner's lance and lands where walk.land() says, and the table doesn't turn.
   */
  walk?: Walk;
  /**
   * The view at the start, in world space (the base already lifted): the point the camera looks at, how far back it
   * stands, how high it looks down (elev) and how far it sits round to the right (azim), both in radians.
   */
  view: { look: THREE.Vector3; dist: number; elev: number; azim: number };
  /** The point the tilt-shift keeps sharp, in world space: only the table's near edge goes soft. */
  focus: THREE.Vector3;
  /**
   * The level's own small delight at its end, called each frame of the finale with the seconds since it began (the
   * wall's lamp comes on). Returns whether it still moves, so the game doesn't fall asleep on it.
   */
  react?(t: number): boolean;
  /** Undoes the reaction for "Wash again". */
  reset?(): void;
  /**
   * Called every frame before it is drawn, with where the water presses on the level, or null where it washes nothing,
   * so the level can answer it (the pig's skin gives). Returns whether the level still moves on its own, so the game
   * keeps drawing until it settles.
   */
  update?(dt: number, press: Press | null): boolean;
  /** Dev-server helpers for scripted checks, merged into window.__game. */
  dev?(kit: DevKit): Record<string, unknown>;
  /** How it stands as a figurine on the shelf, if not just as itself made small and facing the front (shelf/figurine.ts). */
  figurine?: Figurine;
}

/** What the engine lends a level's dev helpers. */
export interface DevKit {
  /** The live dirt mask: sample(uv) reads mud, grime, moss and wetness at an atlas uv. */
  mask: DirtMask;
  /** The atlas uv of a point of a frame (box levels: in its root's space, on the face its normal points to) or of a part (mesh levels: in turntable space). */
  uv(frame: number, p: THREE.Vector3, n: THREE.Vector3): THREE.Vector2;
  /** Points the aim (and the stream, while it sprays) at a point in world space. */
  aimAtWorld(p: THREE.Vector3): void;
}

/** A level walked as the tiny cleaner (Diorama.walk). Points are in turntable space unless they say otherwise. */
export interface Walk {
  /** Takes over the camera's lens and listens to the keys and the trackpad on the canvas: each time the level gets the table. */
  setup(camera: THREE.PerspectiveCamera, el: HTMLElement): void;
  /** Gives the lens back as setup found it and stops listening: the level is going back to the shelf. */
  release(camera: THREE.PerspectiveCamera): void;
  /** Moves the cleaner and puts the camera behind him. Called every frame, before the water. */
  update(dt: number, camera: THREE.PerspectiveCamera): void;
  /** Whether he, his camera or a held key still moves anything: the game doesn't sleep until all are still. */
  readonly moving: boolean;
  /** Where the stream starts, in world space: the tip of his lance. */
  nozzle(out: THREE.Vector3): THREE.Vector3;
  /**
   * Where the water lands when he aims along `view`, and the point its arc bends through (null: the stream's own
   * bulge). `hold`: the depth along the view the aim eases to, and the frame's length, over which the arc eases.
   */
  land(view: THREE.Ray, reach: number, hold?: Hold): Landing & { bend: THREE.Vector3 | null };
  /** How far along `view` he aims: to what it meets. */
  aimDistance(view: THREE.Ray): number;
  /** The nozzles at his size, by id. */
  nozzles: Record<Nozzle['id'], Nozzle>;
  /** How much smaller than the wall's the splash is drawn. */
  splash: number;
  /** How he walks and looks, for the line of keys under the game, in place of the turntable's turn and tilt. */
  readonly keys: string;
}
