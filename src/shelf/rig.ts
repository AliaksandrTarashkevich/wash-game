import * as THREE from 'three';
import { ATLAS, type Frame } from '../dirt/atlas';
import { foamLook } from '../dirt/foamLook';
import { DirtMask } from '../dirt/mask';
import { finaleOff, type DirtLook } from '../dirt/material';
import { MeshAtlas } from '../dirt/meshAtlas';
import type { MeshDirtLook } from '../dirt/meshMaterial';
import { SurfaceAtlas } from '../dirt/surfaces';
import type { SparkleSpot } from '../fx/sparkles';
import { readyBoxDirt, readyMeshDirt, type MeshDirtSpec, type ReadyDirt } from '../levels/dirt';
import type { Diorama, Level } from '../levels/level';
import { buildBase, lookFor } from '../look/looks';
import { PartTracker } from '../parts';
import { SaveStore, idbStore, type LevelState } from '../save';
import { EachParts, soapModeFor, soapSaveKey, soapWash, type PartProgress, type SoapWash } from '../soap';
import { figurineScale } from './spots';

/** What every level's rig shares: the renderer, the clock and the dirt's textures, and the sound for a level's own. */
export interface RigKit {
  renderer: THREE.WebGLRenderer;
  time: { value: number };
  layers: { mud: THREE.Texture; grime: THREE.Texture; moss: THREE.Texture };
  audio(): BaseAudioContext | null;
  /** The address, which may ask for another base to try (?base=trunk). */
  search: string;
}

/**
 * One level, built once for the page and kept: its diorama on its own turntable (a figurine on the shelf, or at the
 * table), its dirt on the GPU, and its save. Every level of the game has one, so a click on any figurine flies it to
 * the table at once: nothing to load, nothing to compile, no page to change.
 */
export interface LevelRig {
  level: Level;
  diorama: Diorama;
  /** The look every washable material of the level shares: its mask, glow, breath and finale uniforms. */
  dirt: DirtLook | (MeshDirtLook & { atlas: MeshAtlas });
  /** The box atlas's look (box levels), for the dev helpers that name its patches. */
  box: DirtLook | null;
  /** The box frames, for the dev helpers that name them; a mesh level has none. */
  frames: Frame[];
  ready: ReadyDirt;
  mask: DirtMask;
  /** A two-stage wash, soap then rinse (src/soap/), if the level asks for one or the address tries it (?soap). */
  soap: SoapWash | null;
  /** Where its save goes: the level's own, or a save apart for soap of another kind than its own (?soap=each). */
  saveKey: string;
  /** The turntable the diorama stands on: lifted by `lift` at the table, scaled down to `figure` on the shelf. */
  turntable: THREE.Group;
  lift: number;
  figure: number;
  /** How tall the figurine stands above its plank, and how far it is turned there (Figurine.yaw). */
  height: number;
  yaw: number;
  /** Where its pieces were last put between the shelf (0) and the table (1): Figurine.arrange. */
  atTable: number;
  /** Where each part can sparkle, and the atlas block of each such spot; filled in once the GPU answers. */
  sparkleSpots: SparkleSpot[][];
  spotBlocks: number[][];
  store: SaveStore;
  /** The first reading of its dirt as it starts (null until taken): the parts count progress from it. */
  start: Float32Array | null;
  /** Done before, and standing clean on the shelf: a click starts it afresh. */
  finished: boolean;
  /** Done before and taken off the shelf to wash again: until the water touches it, it goes back clean. */
  again: boolean;
  /** Dissolves the figurine with the shelf, and hides it while another level is at the table. */
  fade: Fader;
}

/** Builds a level's diorama, its dirt atlas and its mask (fully grimy), on a turntable of its own. */
export async function buildRig(level: Level, kit: RigKit): Promise<LevelRig> {
  const { renderer } = kit;
  const maskUniform: { value: THREE.Texture | null } = { value: null };
  // A two-stage wash, soap then rinse (src/soap/): on a level that asks for it, or on any level with ?soap (?soap=each:
  // each part soaped and rinsed in turn). Its foam is drawn by the same materials as the dirt.
  const soapMode = soapModeFor(level.soap, new URLSearchParams(kit.search));
  const foam = soapMode ? foamLook() : undefined;
  const shared = () => ({ mask: maskUniform, time: kit.time, layers: kit.layers, glow: { value: 0 }, breath: { value: 0 }, replay: { value: null }, finale: finaleOff(), foam });
  const made: { box?: DirtLook; mesh?: MeshDirtLook & { atlas: MeshAtlas }; spec?: MeshDirtSpec } = {};
  const madeOnce = () => {
    if (made.box || made.mesh) throw new Error(`${level.id}: the dirt atlas is made once`);
  };
  const diorama = await level.build({
    dirt(frames) {
      madeOnce();
      made.box = { ...shared(), atlas: new SurfaceAtlas(frames) };
      return made.box;
    },
    meshDirt(spec) {
      madeOnce();
      made.spec = spec;
      made.mesh = { ...shared(), atlas: new MeshAtlas(spec.parts, { width: ATLAS.W, height: ATLAS.H, space: spec.space }) };
      return made.mesh;
    },
    audio: () => kit.audio(),
    base: (ground) => buildBase(lookFor(level, kit.search), ground),
  });
  const dirt = made.box ?? made.mesh;
  if (!dirt) throw new Error(`${level.id}: build() never called kit.dirt() or kit.meshDirt()`);
  const need = <T>(x: T | undefined, what: string): T => {
    if (x === undefined) throw new Error(`${level.id}: a box level needs ${what}`);
    return x;
  };
  const ready =
    made.mesh && made.spec
      ? readyMeshDirt(renderer, made.mesh.atlas, made.spec)
      : readyBoxDirt(renderer, made.box!.atlas, need(diorama.sources, 'sources'), need(diorama.partAt, 'partAt'));
  const mask = new DirtMask(renderer, ready.surfaces, maskUniform, dirt.replay, { start: ready.start });
  mask.reset();
  mask.setParts(ready.blockPart);
  const soap = foam && soapMode ? soapWash(renderer, ready.surfaces, mask, foam, ready.blockPart, diorama.parts.length, soapMode) : null;
  // Walked as the tiny cleaner, the foam's bubbles are as much smaller as the splash is.
  if (foam && diorama.walk) foam.scale.value = diorama.walk.splash;

  // Its first frame's answer, before it is first drawn: a level that sets itself up in update() (the pig's skin) does
  // so on the shelf too, where its update() is not called until it comes to the table.
  diorama.update?.(0, null);
  // The base is thicker than a turntable, so everything on it is lifted to stand it on the desk. Its pieces stand as
  // they do on the shelf when it is measured for its place (the dirt was laid out where they stand at the table).
  const lift = -diorama.footing.bottom;
  diorama.figurine?.arrange?.(0);
  const box = new THREE.Box3().setFromObject(diorama.root);
  const figure = figurineScale(box.getSize(new THREE.Vector3()));
  const turntable = new THREE.Group();
  turntable.name = `turntable:${level.id}`;
  turntable.position.y = lift;
  turntable.add(diorama.root);

  const parts = diorama.parts.length;
  const rig: LevelRig = {
    level,
    diorama,
    dirt,
    box: made.box ?? null,
    frames: made.box?.atlas.frames ?? [],
    ready,
    mask,
    soap,
    saveKey: soapSaveKey(level.saveKey, level.soap, soap ? soapMode : null),
    turntable,
    lift,
    figure,
    height: figure * (lift + box.max.y),
    yaw: diorama.figurine?.yaw ?? 0,
    atTable: 0,
    sparkleSpots: Array.from({ length: parts }, () => []),
    spotBlocks: Array.from({ length: parts }, () => []),
    store: new SaveStore(idbStore(), ready.surfaces.width * ready.surfaces.height * 4),
    start: null,
    finished: false,
    again: false,
    fade: new Fader(turntable),
  };
  // Where each part can sparkle: the middle of each atlas block its surface mostly covers.
  ready.surfaces
    .blockMeans(renderer)
    .then(({ points, normals }) => {
      ready.blockPart.forEach((part, b) => {
        if (part < 0 || points[b * 4 + 3] < 96) return;
        const at = (a: Float32Array) => new THREE.Vector3(a[b * 4], a[b * 4 + 1], a[b * 4 + 2]);
        rig.sparkleSpots[part].push({ point: at(points), normal: at(normals).normalize() });
        rig.spotBlocks[part].push(b);
      });
    })
    .catch(() => {});
  return rig;
}

/** Puts the level's own pieces where they stand `atTable` of the way from the shelf (0) to the table (1), if it moves them. */
export function arrangeRig(rig: LevelRig, atTable: number): void {
  if (atTable === rig.atTable) return;
  rig.atTable = atTable;
  rig.diorama.figurine?.arrange?.(atTable);
}

/**
 * Puts a level's dirt as the player left it, before the shelf first shows: its half-washed save, if it has one; else
 * clean if it was ever done (its best stars), with its own small delight on (the lamp lit); else fully grimy. Takes the
 * reading of its starting dirt on the way (a two-stage wash: of the stage it was in), before the save goes in. Gives up
 * on a save that takes longer than `patience` ms.
 */
export async function restoreRig(rig: LevelRig, done: boolean, patience = 3000): Promise<LevelState | null> {
  const deadline = performance.now() + patience;
  const { soap } = rig;
  const loaded = await rig.store.load(rig.saveKey, rig.ready.layout).catch(() => null);
  // A two-stage wash needs its foam back, and counts from the start of the stage it was in.
  const saved = loaded && (!soap || loaded.soap) ? loaded : null;
  if (saved?.soap) soap?.begin(saved.soap);
  rig.start = await (soap ?? rig.mask).measure();
  if (saved && performance.now() < deadline) {
    rig.mask.importState(saved.mask, saved.washTime);
    if (saved.soap) soap?.restoreFoam(saved.soap);
    return saved;
  }
  if (saved?.soap && soap) {
    soap.reset();
    rig.start = await soap.measure();
  }
  if (done) showDone(rig);
  return null;
}

/** A level's parts and how far each is washed: soaping each part in turn, both steps of each (soap/each.ts). */
export function newParts(rig: LevelRig): PartProgress {
  const { ready, soap } = rig;
  const n = rig.diorama.parts.length;
  return soap?.each ? new EachParts(ready.blockPart, n, soap, ready.blockArea) : new PartTracker(ready.blockPart, n, ready.blockArea);
}

/** A level done before stands clean on the shelf, its own delight on (the wall's lamp lit). */
export function showDone(rig: LevelRig): void {
  rig.soap?.finish();
  for (let p = 0; p < rig.diorama.parts.length; p++) rig.mask.snap(p);
  rig.diorama.react?.(60);
  rig.finished = true;
}

/**
 * Fades a figurine with the shelf. Its materials dither away by alpha hash only while it fades: whole, they draw as
 * they always do (alpha hash's discard would cost the washing view its hidden-surface savings). Gone, its meshes leave
 * the camera's layer, so nothing of it draws or casts a shadow; its lights stay, so the scene's light count, and with
 * it every shader, never changes (a hidden light would recompile them all mid-flight).
 */
export class Fader {
  private readonly materials: { m: THREE.Material; opacity: number; hash: boolean }[] = [];
  private readonly drawn: THREE.Object3D[] = [];
  private shown = true;
  private hashed = false;
  private amount = 1;

  constructor(root: THREE.Object3D) {
    const seen = new Set<THREE.Material>();
    root.traverse((o) => {
      const d = o as THREE.Mesh;
      if (!(d.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite)) return;
      this.drawn.push(o);
      for (const m of [d.material].flat()) {
        if (!m || seen.has(m)) continue;
        seen.add(m);
        this.materials.push({ m, opacity: m.opacity, hash: m.alphaHash });
      }
    });
  }

  /** The materials it fades, to share with no other figurine. */
  get list(): readonly THREE.Material[] {
    return this.materials.map((e) => e.m);
  }

  /** 1 draws it as it is, 0 hides it, and between it dithers. */
  set(amount: number): void {
    const show = amount > 0;
    if (show !== this.shown) {
      this.shown = show;
      for (const o of this.drawn) {
        if (show) o.layers.enable(0);
        else o.layers.disable(0);
      }
    }
    const hash = show && amount < 1;
    if (hash !== this.hashed) {
      this.hashed = hash;
      for (const e of this.materials) {
        e.m.alphaHash = hash || e.hash;
        e.m.needsUpdate = true;
      }
    }
    if (amount === this.amount) return;
    this.amount = amount;
    for (const e of this.materials) e.m.opacity = e.opacity * (hash ? amount : 1);
  }

  get value(): number {
    return this.amount;
  }
}

/**
 * The materials two figurines share, by name: each figurine fades on its own, so a shared one would dither on the one
 * at the table too. There should be none.
 */
export function sharedMaterials(rigs: readonly LevelRig[]): string[] {
  const owner = new Map<THREE.Material, string>();
  const shared = new Set<string>();
  for (const r of rigs) {
    for (const m of r.fade.list) {
      const other = owner.get(m);
      if (other !== undefined && other !== r.level.id) shared.add(`${m.name || m.type} (${other}, ${r.level.id})`);
      owner.set(m, r.level.id);
    }
  }
  return [...shared];
}
