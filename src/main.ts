import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BlendFunction,
  BrightnessContrastEffect,
  HueSaturationEffect,
  EffectComposer,
  EffectPass,
  KernelSize,
  OutlineEffect,
  RenderPass,
  SMAAEffect,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { loadTexture, softDotTexture } from './textures';
import { TABLE } from './props';
import { buildBase, lookFor, type LevelLook } from './look/looks';
import { warmUp, World } from './look/world';
import { bindWorldKey, WorldPicks } from './look/pick';
import { DirtMask, LOW, type SprayStamp } from './dirt/mask';
import { StrokeTracker } from './dirt/stamp';
import { SurfaceAtlas } from './dirt/surfaces';
import { finaleOff, GLOW_LOOK, type DirtLook } from './dirt/material';
import { ATLAS } from './dirt/atlas';
import { MeshAtlas } from './dirt/meshAtlas';
import type { MeshDirtLook } from './dirt/meshMaterial';
import { LEVELS, levelFor } from './levels';
import { dirtHit, movedSpots } from './levels/moved';
import type { DevKit, Level } from './levels/level';
import { readyBoxDirt, readyMeshDirt, type MeshDirtSpec } from './levels/dirt';
import { SprayInput } from './spray/input';
import { NOZZLES, nozzleForKey, type Nozzle } from './spray/nozzles';
import { AimDepth, FanTurn } from './spray/hand';
import { aimDistance, waterLanding, type Landing } from './spray/landing';
import { Stream } from './water/stream';
import { Splash } from './water/splash';
import { MiniSplash } from './water/miniSplash';
import {
  WATER_LOOKS,
  WATER_ORDER,
  cycleWaterLook,
  startingWaterLook,
  storeWaterLook,
  waterLookIn,
  withWaterLook,
  type WaterLook,
  type WaterLookId,
} from './water/look';
import { capture, TurntableControls } from './controls';
import { CHIME, ChimeBank, muteWhenAway, offlinePeaks, WaterSound, type WaterKind } from './audio';
import { Hud, ICON, ICONS, iconUv } from './hud';
import { dirtShare, shownPercent } from './progress';
import { PartTracker, type PartEvent } from './parts';
import { levelBase, Score } from './score';
import { Breath, GlowSwitch } from './glow';
import { Finale, WashHistory } from './finale';
import { SaveScheduler, SaveStore, idbStore, layoutKey } from './save';
import { Sparkles, sparkleCount, type SparkleSpot } from './fx/sparkles';
import { foamLook } from './dirt/foamLook';
import { EachParts, soapModeFor, soapSaveKey, soapWash, SoapFx, SOAP_HINTS, SOAP_LOOK, type PartProgress } from './soap';
import { qualityLadder, QualityGovernor, type Quality } from './perf';
import { aoFader, QualityFade } from './qualityFade';
import { EdgeBlur } from './edgeBlur';
import { SwitchableBloom } from './bloom';
import { FrameLoop, FramePacer, restless, storedFps, storeFps } from './loop';
import { Hub, flightPose, shelfOpacity, smootherstep } from './shelf/hub';
import { Shelf } from './shelf/shelf';
import { BestStars } from './shelf/stars';
import { figurineScale, shelfSpots, spotAt, startsOnShelf } from './shelf/spots';
import { FirstPick, hoverCard, onScreen, soonHint, starCounter } from './shelf/menu';
import { ShelfMenu } from './shelf/menuHud';
import { escapeAction, SoundSwitch } from './pause';
import { PauseMenu } from './pauseMenu';
import { GameHints, cameraView } from './hintCard';

// One level per page, on its turntable: ?level=<id> picks it (src/levels/), the garden wall when none is named.
// ?shot renders a fixed 1536×1024 frame for screenshots; ?size=WxH renders any fixed size (for benchmarks).
const params = new URLSearchParams(location.search);
const sizeParam = params.get('size')?.match(/^(\d+)x(\d+)$/);
const SHOT_W = sizeParam ? Number(sizeParam[1]) : 1536;
const SHOT_H = sizeParam ? Number(sizeParam[2]) : 1024;
const fixedSize = params.has('shot') || Boolean(sizeParam);
const level = levelFor(location.search);
// The game opens on the shelf (src/shelf/), the title screen and hub, unless the address names a level or asks for a
// fixed-size frame; a click on the level's figurine flies it to the table, Esc or the end card's "Put on shelf" flies it
// back.
const hub = new Hub(startsOnShelf(location.search) ? 'shelf' : 'play');
// The browser's localStorage: the frame rate F chose, the stars each level earned.
const storage = (() => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
})();

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.setPixelRatio(fixedSize ? 1 : Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
// Around the diorama: the world its look names (src/look/), such as an oak desk by a window or the sky, or the one the
// player picked for it with B; the shelf stands by the window. applyLook() puts one up, and does nothing when it
// already stands.
const worldPicks = new WorldPicks(storage);
const world = new World(scene, location.search, worldPicks);
const applyLook = (l: Level | null) => world.apply(l);
applyLook(hub.mode === 'play' ? level : null);

// The level's diorama on its round base (src/levels/). Everything on it that washes shares one dirt atlas on the GPU,
// and starts fully grimy.
const time = { value: 0 };
const maskUniform: { value: THREE.Texture | null } = { value: null };
const dirtLayers = {
  mud: loadTexture('mud.webp', { tile: true }),
  grime: loadTexture('grime.webp', { tile: true }),
  moss: loadTexture('moss.webp', { tile: true }),
};
// The dirt atlas, made once by the level: boxes around its objects (kit.dirt, the wall) or its models' own unwraps
// (kit.meshDirt, the pig).
const made: { box?: DirtLook; mesh?: MeshDirtLook & { atlas: MeshAtlas }; spec?: MeshDirtSpec } = {};
// A two-stage wash, soap then rinse (src/soap/): on a level that asks for it, or on any level with ?soap (?soap=each:
// each part soaped and rinsed in turn).
const soapMode = soapModeFor(level.soap, params);
const foam = soapMode ? foamLook() : undefined;
const shared = () => ({ mask: maskUniform, time, layers: dirtLayers, glow: { value: 0 }, breath: { value: 0 }, replay: { value: null }, finale: finaleOff(), foam });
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
  audio: () => sound.heard,
  base: (ground) => buildBase(lookFor(level, location.search), ground),
});
const noDirt = (): never => {
  throw new Error(`${level.id}: build() never called kit.dirt() or kit.meshDirt()`);
};
const dirt = made.box ?? made.mesh ?? noDirt();
/** The box frames, for the dev helpers that name them; a mesh level has none. */
const frames = made.box?.atlas.frames ?? [];
const PARTS = diorama.parts;
// The base is thicker than a turntable, so everything on it is lifted by LIFT to stand it on the desk.
const LIFT = -diorama.footing.bottom;
/** Where the stream can land below the table top: down the cut side to the desk. */
const footing = diorama.footing;

const camera = new THREE.PerspectiveCamera(24, SHOT_W / SHOT_H, 0.05, 50);
const look = diorama.view.look.clone();
const camAzim = diorama.view.azim;
// A level walked as the tiny cleaner (Diorama.walk) moves the camera itself, and the table's controls hear nothing.
// The walk has the lens and the keys only while the level is at the table: from here if the page opens there, else
// from the moment it lands (arrive), until it goes back to the shelf (goShelf).
const walk = diorama.walk;
if (hub.mode === 'play') walk?.setup(camera, renderer.domElement);
// Swipe to turn and tilt, pinch to zoom (trackpad first); right-drag and wheel with a mouse; Q/E turn, W/S tilt.
const controls = new TurntableControls(walk ? document.createElement('div') : renderer.domElement, { dist: diorama.view.dist, elev: diorama.view.elev });
/** The view of the shelf: the whole plank, from a little higher than the table's. */
const SHELF_VIEW = { look: new THREE.Vector3(-0.04, 0.6, -0.3), dist: 4.15, elev: THREE.MathUtils.degToRad(14), azim: THREE.MathUtils.degToRad(4) };
const viewLook = new THREE.Vector3();
function placeCamera(): void {
  const { dist, elev } = controls;
  if (hub.mode === 'play') {
    camera.position.set(
      look.x + dist * Math.cos(elev) * Math.sin(camAzim),
      look.y + dist * Math.sin(elev),
      look.z + dist * Math.cos(elev) * Math.cos(camAzim),
    );
    camera.lookAt(look);
    return;
  }
  // On the shelf, or flying between it and the table: the view eases from the one to the other.
  const k = smootherstep(hub.t);
  const d = THREE.MathUtils.lerp(SHELF_VIEW.dist, dist, k);
  const e = THREE.MathUtils.lerp(SHELF_VIEW.elev, elev, k);
  const a = THREE.MathUtils.lerp(SHELF_VIEW.azim, camAzim, k);
  viewLook.lerpVectors(SHELF_VIEW.look, look, k);
  camera.position.set(viewLook.x + d * Math.cos(e) * Math.sin(a), viewLook.y + d * Math.sin(e), viewLook.z + d * Math.cos(e) * Math.cos(a));
  camera.lookAt(viewLook);
}
placeCamera();

// Light: a warm low sun from the left, a soft fill, a warm rim from behind.
const sun = new THREE.DirectionalLight('#ffc48a', 4.4);
sun.position.set(-2.6, 3.0, 2.3);
sun.target.position.set(0, 0.25 + LIFT, 0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera;
sc.left = -1.6;
sc.right = 1.6;
sc.top = 1.6;
sc.bottom = -1.6;
sc.near = 0.5;
sc.far = 9;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.012;
sun.shadow.radius = 6;
scene.add(sun, sun.target);
const rim = new THREE.DirectionalLight('#ff9e5c', 1.8);
rim.position.set(2.4, 1.7, -2.2);
scene.add(rim);

// The diorama turns with its base.
const turntable = new THREE.Group();
turntable.position.y = LIFT;
turntable.add(diorama.root);
scene.add(turntable);
// The shelf on the desk, where the diorama is washed: it fades away while one flies down to the table. The level on
// this page stands on it as a figurine (the turntable itself moves there, scaled down); every other spot is covered.
const best = new BestStars(storage);
const spots = shelfSpots(LEVELS, level.id);
const shelf = new Shelf(spots, (id) => best.get(id));
scene.add(shelf.group);
// Both worlds this page can show, the shelf's and the level's, are painted and compiled now, for every light the scene
// holds (the lamp's too): the cut between them doesn't stutter.
for (const l of [null, level]) warmUp(renderer, camera, scene, world.prepare(l).group);
const liveSpot = spots.findIndex((s) => s.kind === 'live');
const figure = figurineScale(new THREE.Box3().setFromObject(diorama.root).getSize(new THREE.Vector3()));
// The hints over the shelf point just over the figurine: how tall it stands there (its box is the turntable's own).
shelf.setLiveHeight(figure * (LIFT + new THREE.Box3().setFromObject(diorama.root).max.y));
// Over the shelf: the game's name, the stars won so far and what to do; on a first visit, an arrow at the level to pick.
const menu = new ShelfMenu(() => renderer.domElement.getBoundingClientRect());
const firstPick = new FirstPick(storage);
/** The level is done and stands clean on the shelf: a click on it starts it afresh. */
let finished = false;
/** The plaque's stars once the diorama lands back on the shelf: its best now, and before this wash. */
let landing: { stars: number; from: number } | null = null;
/** Where the turntable is: at the table, on the shelf, or flying between them. */
function placeTurntable(): void {
  // A walked level's table doesn't turn: he walks round it instead.
  const spin = walk ? 0 : controls.spin;
  if (hub.mode === 'play') {
    turntable.position.set(0, LIFT, 0);
    turntable.scale.setScalar(1);
    turntable.rotation.y = spin + finale.spin;
    return;
  }
  const onShelf = shelf.pose(liveSpot, figure, LIFT);
  const p = hub.mode === 'shelf' ? onShelf : flightPose(onShelf, { x: 0, y: LIFT, z: 0, scale: 1, yaw: spin }, hub.t);
  turntable.position.set(p.x, p.y, p.z);
  turntable.scale.setScalar(p.scale);
  turntable.rotation.y = p.yaw;
}
// Near the end the leftover dirt glows, so the last bits are easy to find; it breathes in play (glow.ts).
let glow = new GlowSwitch();
const breath = new Breath();
const need = <T>(x: T | undefined, what: string): T => {
  if (x === undefined) throw new Error(`${level.id}: a box level needs ${what}`);
  return x;
};
const ready = made.mesh
  ? readyMeshDirt(renderer, made.mesh.atlas, made.spec!)
  : readyBoxDirt(renderer, made.box!.atlas, need(diorama.sources, 'sources'), need(diorama.partAt, 'partAt'));
const mask = new DirtMask(renderer, ready.surfaces, maskUniform, dirt.replay, { start: ready.start });
mask.reset();
// The parts of the level: which atlas block belongs to which, how far each is washed, and where it can sparkle.
const blockPart = ready.blockPart;
mask.setParts(blockPart);
// Soaping first, the parts count the foam laid; rinsing, the foam and dirt taken off (soap/soap.ts). Each part soaped
// and rinsed in turn, EachParts counts both for each part (soap/each.ts).
const soap = foam && soapMode ? soapWash(renderer, ready.surfaces, mask, foam, blockPart, PARTS.length, soapMode) : null;
const newParts = (): PartProgress =>
  soap?.each ? new EachParts(blockPart, PARTS.length, soap, ready.blockArea) : new PartTracker(blockPart, PARTS.length, ready.blockArea);
let parts = newParts();
const sparkleSpots: SparkleSpot[][] = PARTS.map(() => []);
/** The atlas block of each sparkle spot (for the scripted checks). */
const spotBlocks: number[][] = PARTS.map(() => []);
ready.surfaces
  .blockMeans(renderer)
  .then(({ points, normals }) => {
    blockPart.forEach((part, b) => {
      // Only blocks the part's surface mostly covers.
      if (part < 0 || points[b * 4 + 3] < 96) return;
      const at = (a: Float32Array) => new THREE.Vector3(a[b * 4], a[b * 4 + 1], a[b * 4 + 2]);
      sparkleSpots[part].push({ point: at(points), normal: at(normals).normalize() });
      spotBlocks[part].push(b);
    });
  })
  .catch(() => {});
const iconSheet = new THREE.TextureLoader().load(ICONS.url);
iconSheet.colorSpace = THREE.SRGBColorSpace;
const sparkles = new Sparkles(iconSheet, new THREE.Vector4(...iconUv(ICON.sparkle)));
turntable.add(sparkles.points);
// What the stream can hit, as boxes in turntable space.
const proxies = diorama.proxies;
// And the level's own shapes, for what boxes can't describe.
const shapes = diorama.hit ? (ray: THREE.Ray) => diorama.hit!(ray) : undefined;

// Post: ambient occlusion, tilt-shift on the table's near edge, bloom, filmic tone, vignette, anti-aliasing.
// When frames run slow, the quality governor below turns the costly ones down before it touches the resolution.
const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
composer.addPass(new RenderPass(scene, camera));
const ao = new N8AOPostPass(scene, camera, SHOT_W, SHOT_H);
ao.configuration.aoRadius = 0.09;
ao.configuration.distanceFalloff = 1.0;
ao.configuration.intensity = 2.6;
ao.configuration.color = new THREE.Color('#3a1c0c');
ao.configuration.gammaCorrection = false;
ao.setQualityMode('High');
// Half resolution: the same picture (0.08% of pixels differ visibly at 1536×1024) at less than half the cost.
ao.configuration.halfRes = true;
composer.addPass(ao);
// Everything on the table stays sharp; only its near edge goes soft, as in the concepts. It shares the grade's
// pass, which saves a full-screen copy.
const edgeBlur = new EdgeBlur(camera, diorama.focus);
const bloom = new SwitchableBloom({ luminanceThreshold: 0.78, luminanceSmoothing: 0.2, intensity: 0.55, mipmapBlur: true, radius: 0.7 });
composer.addPass(
  new EffectPass(
    camera,
    edgeBlur,
    bloom,
    new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }),
    new HueSaturationEffect({ saturation: 0.1 }),
    new BrightnessContrastEffect({ contrast: 0.06 }),
    new VignetteEffect({ offset: 0.32, darkness: 0.22 }),
  ),
);
composer.addPass(new EffectPass(camera, new SMAAEffect()));
// On the shelf, the diorama under the pointer glows round its edge, warm and soft: a pass of its own before the
// anti-aliasing, on only while something glows, so the washing view never runs it.
const outline = new OutlineEffect(scene, camera, {
  blendFunction: BlendFunction.SCREEN,
  edgeStrength: 0,
  visibleEdgeColor: 0xffd27a,
  hiddenEdgeColor: 0xffd27a,
  blur: true,
  kernelSize: KernelSize.SMALL,
  xRay: false,
});
const outlinePass = new EffectPass(camera, outline);
outlinePass.enabled = false;
composer.addPass(outlinePass, composer.passes.length - 1);

/** Pixels per world unit at distance 1; sizes the mist sprites. */
let mistScale = 512;
function resize(): void {
  const ww = window.innerWidth;
  const wh = window.innerHeight;
  let w = ww;
  let h = wh;
  if (fixedSize) {
    w = SHOT_W;
    h = SHOT_H;
    const k = Math.min(ww / w, wh / h);
    renderer.domElement.style.width = `${Math.floor(w * k)}px`;
    renderer.domElement.style.height = `${Math.floor(h * k)}px`;
    renderer.domElement.style.margin = `${Math.floor((wh - h * k) / 2)}px auto 0`;
  }
  renderer.setSize(w, h, !fixedSize);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const bufferHeight = renderer.getDrawingBufferSize(new THREE.Vector2()).y;
  mistScale = bufferHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  edgeBlur.setHeight(bufferHeight);
}
window.addEventListener('resize', resize);
resize();

const canvas = renderer.domElement;

// Spray: a click toggles it, a held press or held Space sprays while held. It lands where the cursor points.
const input = new SprayInput();
const pointer = new THREE.Vector2();
let hasPointer = false;
let scripted = false;
/** The pause menu is open: the game stands still (see setPaused). */
let paused = false;
const hud = new Hud(level.title);
hud.setParts(PARTS);
hud.setShelf(hub.mode !== 'play');
if (walk) hud.setViewKeys(walk.keys);
function setPointer(e: PointerEvent): void {
  const r = canvas.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  hasPointer = true;
  hud.moveReticle(e.clientX, e.clientY);
}
canvas.addEventListener('pointerleave', () => {
  hud.moveReticle(null);
  if (hub.mode === 'shelf') hoverShelf(null);
});
// Browsers allow sound only after a gesture: the first click or key starts it.
// Two kinds of wash to compare: ?water=patter adds soft drops drumming in it. ?mute: no sound at all (scripted checks).
const sound = new WaterSound(params.get('water') === 'patter' ? 'patter' : 'low', params.has('mute'));
muteWhenAway(sound, window, document);
// The pause menu's sound switch, kept for the next visit: off, the game makes no sound at all.
const soundSwitch = new SoundSwitch(storage);
sound.setSound(soundSwitch.on);
// The water dips under each chime and the final chord, so they ring out over it.
const chimes = new ChimeBank(() => sound.heard, (at) => sound.duck(at));
window.addEventListener('pointerdown', (e) => {
  sound.unlock();
  // A press on the HUD (the nozzle bar) is never a spray press, even if it slides onto the game.
  if (e.button === 0 && e.target instanceof Element && e.target.closest('.ui')) input.uiPress();
});
window.addEventListener('keydown', (e) => {
  sound.unlock();
  // M: the water's sound off or on (the chimes stay), by the key's place so it works on any keyboard layout.
  if (e.code === 'KeyM' && !e.repeat) sound.toggleMute();
});
// Tap timing uses the events' own timestamps. With another mouse button held, a left press or release arrives
// as a move (or as the other button's pointerup), so the hold follows e.buttons.
canvas.addEventListener('pointerdown', (e) => {
  setPointer(e);
  if (hub.mode !== 'play') {
    if (e.button === 0 && hub.mode === 'shelf') clickShelf(spotUnderPointer());
    return;
  }
  if (e.button !== 0 || finale.active) return;
  capture(canvas, e.pointerId);
  input.pointerDown(e.timeStamp);
});
canvas.addEventListener('pointermove', (e) => {
  setPointer(e);
  input.syncButtons(e.buttons, e.timeStamp);
  if (hub.mode === 'shelf') hoverShelf(spotUnderPointer());
});
canvas.addEventListener('pointerup', (e) => input.syncButtons(e.buttons, e.timeStamp));
canvas.addEventListener('pointercancel', () => input.cancel());
window.addEventListener('blur', () => input.cancel());
window.addEventListener('keydown', (e) => {
  // Paused, Space presses the menu's button in focus.
  if (e.code !== 'Space' || paused) return;
  e.preventDefault();
  if (!e.repeat && !finale.active && hub.mode === 'play') input.keyDown();
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') input.keyUp();
});

/** The nozzle in use; the stream and the bar follow it. */
let tool: Nozzle = NOZZLES.fan25;
function pickNozzle(n: Nozzle): void {
  // Walking, the cleaner's own lance: the same nozzles at his size.
  tool = walk ? walk.nozzles[n.id] : n;
  hud.setNozzle(n.id);
  stream.setNozzle(tool);
}
hud.onNozzle = pickNozzle;
window.addEventListener('keydown', (e) => {
  if (finale.active || hub.mode !== 'play' || paused) return;
  const n = nozzleForKey(e.key);
  if (n && !e.repeat) pickNozzle(n);
  // By the key's place, not its letter, so it works on any keyboard layout.
  if (e.code === 'KeyG' && !e.repeat) glow.toggle(percent);
});

const raycaster = new THREE.Raycaster();
const toTable = new THREE.Matrix4();
const tracker = new StrokeTracker();
// The aim trails the cursor by ~30 ms, like a lance in a hand, and smooths out trackpad jitter.
const aimNdc = new THREE.Vector2();

// Crossing an edge, the depth aimed at eases over to the new one: the stream sweeps across instead of jumping.
const depth = new AimDepth();
// The fan's strip turns across the way the hand sweeps: level when swept up and down, upright side to side.
const fan = new FanTurn();
const aimed = new THREE.Vector3();

/** Where the water lands this frame (dt seconds), in turntable space: from the nozzle toward what the aim points at. */
function aimNow(dt: number): Landing & { bend?: THREE.Vector3 | null } {
  camera.updateMatrixWorld();
  turntable.updateMatrixWorld();
  raycaster.setFromCamera(aimNdc, camera);
  toTable.copy(turntable.matrixWorld).invert();
  const reach = tool.spot.round ? tool.spot.w / 2 : tool.spot.h / 2;
  const ray = raycaster.ray.clone().applyMatrix4(toTable);
  const at = depth.next(dt, walk ? walk.aimDistance(ray) : aimDistance(ray, proxies, TABLE.topR, footing, shapes));
  const turn = fan.next(dt, ray.at(at, aimed), ray.direction);
  // Walking, the water starts at the cleaner's lance and arcs over what is in its way.
  if (walk) {
    walk.nozzle(nozzle);
    return walk.land(ray, reach, { at, dt, turn });
  }
  nozzle.copy(NOZZLE_NDC).unproject(camera).sub(camera.position).normalize().multiplyScalar(1.1).add(camera.position);
  return waterLanding(ray, nozzle.clone().applyMatrix4(toTable), reach, proxies, TABLE.topR, footing, shapes, { at, turn });
}

// The stream comes from a nozzle just off the lower-right corner of the screen.
const stream = new Stream();
// Walking, the water is drawn at the cleaner's size, as the splash below is.
if (walk) stream.setScale(walk.splash);
pickNozzle(tool);
scene.add(stream.mesh);
// Walking, the splash is drawn at the cleaner's size.
const splash = walk ? new MiniSplash(softDotTexture(), walk.splash) : new Splash(softDotTexture());
splash.tableTop = LIFT + TABLE.H;
scene.add(splash.group);
// How the water looks (water/look.ts): the address's ?water=<id>, else the player's last pick, else the water as it was.
// It is lit by the scene's sun.
let waterLook: WaterLookId = startingWaterLook(location.search, storage);
function setWaterLook(id: WaterLookId): void {
  waterLook = id;
  // Soaping, the nozzle is a foam gun; the water picked comes on for the rinse.
  const look = soap?.foamGun ? SOAP_LOOK : WATER_LOOKS[id];
  stream.setLook(look);
  splash.setLook(look.splash);
}
// V: the next look of the water (Shift+V: the one before), for every player, kept for the next visit. An address that
// names a look follows the pick, or a reload would bring the old one back.
window.addEventListener('keydown', (e) => {
  // By the key's place, so it works on any keyboard layout; Cmd+V stays the browser's paste.
  if (e.code !== 'KeyV' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if (finale.active || hub.mode !== 'play') return;
  const id = cycleWaterLook(waterLook, e.shiftKey ? -1 : 1);
  setWaterLook(id);
  storeWaterLook(storage, id);
  if (waterLookIn(location.search)) {
    window.history.replaceState(window.history.state, '', withWaterLook(location.search, id) + location.hash);
  }
  hud.showHint(`Water ${WATER_ORDER.indexOf(id) + 1}/${WATER_ORDER.length}: ${WATER_LOOKS[id].name}${soap?.foamGun ? ` ${SOAP_HINTS.water}` : ''} · V: next`);
});
// The water is lit by the sun and the world's fill light.
const lightWater = () => stream.setLight(sun.position.clone().sub(sun.target.position), sun.color.clone().multiplyScalar(sun.intensity / Math.PI), world.ambient);
lightWater();
world.onChange = lightWater;
setWaterLook(waterLook);
// B: the next world round the table (Shift+B: the one before), kept per level for the next visit (look/pick.ts).
bindWorldKey({
  world,
  picks: worldPicks,
  level: () => level,
  footing,
  allowed: () => !finale.active && hub.mode === 'play',
  hint: (text) => hud.showHint(text),
  warm: (group) => warmUp(renderer, camera, scene, group),
});

// A two-stage wash's bubbles, the foam gun's sound and the stage badge (soap/fx.ts). The spray's look follows the
// stage; once everything is soaped, the rinse starts the parts afresh.
const soapFx = soap && new SoapFx({ audio: () => sound.heard, muted: () => sound.muted, scale: walk?.splash });
// Walked as the tiny cleaner, the foam's bubbles are as much smaller as the splash is.
if (foam && walk) foam.scale.value = walk.splash;
if (soap && soapFx) {
  turntable.add(soapFx.bubbles.points);
  soap.hint = (text) => hud.showHint(text);
  soap.onStep = (step) => {
    soapFx.setStep(step);
    setWaterLook(waterLook);
    wake();
  };
  soap.onRinse = () => {
    hud.setParts(PARTS);
    hud.setPercent(0);
    readPercent();
  };
  // Soaped: the notes; each part in turn, bubbles rise off the part, and it scores its bonus, as every part soaped does
  // when everything is soaped first (finishPart).
  soap.onSoaped = (part) => {
    const spots = part === null ? [] : movedSpots(diorama, part, sparkleSpots[part]);
    soapFx.soaped(spots, sparkleCount(spots.length));
    if (part !== null) score.partDone();
    wake();
  };
}
const NOZZLE_NDC = new THREE.Vector3(0.92, -1.08, 0.5);
const nozzle = new THREE.Vector3();
const target = new THREE.Vector3();
const hitNormal = new THREE.Vector3();
const incoming = new THREE.Vector3();
const splashAt = new THREE.Vector3();
const bendAt = new THREE.Vector3();

/** Where the water presses on the level this frame, for the level's own answer to it (Diorama.update). */
let press: import('./levels/level').Press | null = null;
/** Whether the level still moves on its own (the pig's skin springing back): the game keeps drawing until it settles. */
let levelMoving = false;

/** Moves the stream and the splashes, and returns this frame's stamp on whatever washes (or null). */
/** The stream on the last frame it ran, in turntable space, for scripted checks; null while it is off. */
let water: { kind: string; from: number[]; point: number[]; bend: number[] | null; dir: number[]; turn: number } | null = null;

function spray(dt: number): SprayStamp | null {
  // Nothing sprays in the pause between the soap and the rinse.
  const on = (input.active || scripted) && hasPointer && !finale.active && hub.mode === 'play' && !soap?.switching;
  splash.setPointScale(mistScale);
  stream.setPointScale(mistScale);
  press = null;
  if (!on && !stream.visible) {
    water = null;
    depth.reset();
    fan.reset();
    tracker.reset();
    splash.update(dt, null);
    sound.update({ on: false, distance: 0 });
    soapFx?.spray(false, 0, false);
    return null;
  }
  const hit = aimNow(dt);
  water = {
    kind: hit.kind,
    from: nozzle.clone().applyMatrix4(toTable).toArray(),
    point: hit.point.toArray(),
    bend: hit.bend ? hit.bend.toArray() : null,
    dir: hit.dir.toArray(),
    turn: fan.angle,
  };
  const open = hit.kind === 'none';
  target.copy(hit.point).applyMatrix4(turntable.matrixWorld);
  if (!open) hitNormal.copy(hit.normal).transformDirection(turntable.matrixWorld);
  // A lobbed stream bends through its arc's control point. Each slice of a straight fan ends where it lands; a lob's
  // sheet is measured along straight lines, so it ends whole where it lands.
  if (hit.bend) bendAt.copy(hit.bend).applyMatrix4(turntable.matrixWorld);
  stream.setTurn(fan.angle);
  stream.update(dt, nozzle, target, on, open, hit.bend ? bendAt : undefined, hit.bend ? undefined : hit.sheet);
  const landing = stream.connected && !open;
  const distance = open ? 7 : camera.position.distanceTo(target);
  // The foam gun has its own sound in place of the water's (soap/sound.ts).
  sound.update({ on: on && !soap?.foamGun, distance, narrow: tool.spot.round, landing });
  soapFx?.spray(on, distance, landing);
  // Only the part of the strip that meets something splashes.
  splashAt.copy(hit.splash.point).applyMatrix4(turntable.matrixWorld);
  splash.update(
    dt,
    landing ? { point: splashAt, normal: hitNormal, incoming: stream.incoming(incoming), reach: hit.splash.reach, turn: fan.angle } : null,
  );
  if (landing && hit.kind === 'wash') {
    press = { point: hit.point, normal: hit.normal, dir: hit.dir, nozzle: tool, turn: fan.angle };
    soapFx?.land(dt, hit.point, hit.normal, hit.dir);
    const at = dirtHit(diorama, hit.frame, hit);
    const stamp = tracker.next({ point: at.point, frame: hit.frame!, dir: at.dir }, tool, fan.angle);
    if (stamp) peekDirt(stamp, at.contact, at.normal);
    return stamp;
  }
  splash.setDirt(null);
  sound.setDirt(0);
  tracker.reset();
  return null;
}

/**
 * Reads back what dirt shows just ahead of the spot, where it cuts in (under it when held still), so bits of that dirt
 * fly off with the splash: from the first touch, the player sees what is coming off.
 */
const ahead = new THREE.Vector3();
const showing = (m: number[], l: number) => Math.min(1, Math.max(0, (m[l] - LOW[l]) / (0.8 - LOW[l])));
function peekDirt(stamp: SprayStamp, at: THREE.Vector3, normal: THREE.Vector3): void {
  ahead.copy(stamp.b).sub(stamp.a).clampLength(0, 0.03).add(at);
  let uv: THREE.Vector2;
  try {
    uv = ready.uvAt(stamp.frame, ahead, normal);
  } catch {
    return;
  }
  // A two-stage wash: rinsing, the foam just ahead flies off as suds; soaping, no dirt comes off. Each part in turn, the
  // nozzle becomes what the part it lands on needs.
  soap?.aimAt(uv);
  soap
    ?.peek(uv)
    ?.then((f) => soapFx?.seeFoam(f))
    .catch(() => {});
  if (soap?.foamGun) {
    splash.setDirt(null);
    sound.setDirt(0);
    return;
  }
  mask
    .peek(uv)
    ?.then((m) => {
      const dirt: [number, number, number] = [showing(m, 0), showing(m, 1), showing(m, 2)];
      splash.setDirt(dirt);
      // The crackle sounds only while there is dirt to come off.
      sound.setDirt(Math.max(...dirt));
    })
    .catch(() => {});
}

// How clean each part is: measured on the GPU a few times a second, against the dirt it started with. A part that
// is all but clean snaps clean, chimes one step up the scale and sparkles; the percent shows 100 only once all are.
let percent = 0;
let measureClock = 0;
// Points for the dirt that came off between readings, times the combo, and a bonus for each part done.
let score = new Score();
let lastReading = -1;
// The end of the level: the wash replayed from the dirt it started with, then before and after, then the card.
const finale = new Finale();
let history = new WashHistory();
let stars = 1;
/** The before/after split, 0–1 across the view. */
let compareX = 0.5;
/** Seconds since the finale began, for the level's own reaction (Diorama.react), and whether that still moves. */
let finaleTime = 0;
let reacting = false;
let cardShown = false;
function finishPart(e: PartEvent, i: number): void {
  const delay = i * CHIME.gap;
  // A two-stage wash: soaping, a part done is covered in foam and bubbles rise off it.
  if (soap) soap.snap(e.part);
  else mask.snap(e.part);
  hud.tickPart(e.part);
  chimes.play(e.order, delay);
  const spots = movedSpots(diorama, e.part, sparkleSpots[e.part]);
  if (soap?.soaping) soapFx?.burst(spots, sparkleCount(spots.length), delay);
  else sparkles.burst(spots, sparkleCount(spots.length), delay);
  score.partDone();
  // Only the level-wide soap sends soaped parts here; with 'each' only rinsed ones come.
  if (!soap?.soaping) diorama.partDone?.(e.part, false);
}
function readPercent(): void {
  // A reading counts only for the parts' count it was taken for: one still on its way when everything is soaped (or
  // the level starts afresh) belongs to the old count.
  const counting = parts;
  (soap ? soap.measure() : mask.measure())
    .then((stats) => {
      if (counting !== parts) return;
      const events = parts.read(stats);
      if (lastReading >= 0) score.add(parts.removed * 1e4, time.value - lastReading);
      lastReading = time.value;
      events.forEach(finishPart);
      percent = parts.percent;
      // The finale replays the rinse: the soap stage leaves no history.
      if (!soap?.foamGun) history.record(mask.washTime, parts.allDone ? 100 : percent);
      hud.setPercent(parts.allDone ? 100 : Math.min(99, percent));
      if (parts.allDone && soap?.soaping) allSoaped();
      else if (parts.allDone && finale.start()) beginFinale();
      // A reading may tick a part off, sparkle or start the finale: draw it, even if the picture had come to rest.
      wake();
    })
    .catch(() => {});
}
function measure(dt: number): void {
  if (finale.active || hub.mode !== 'play') return;
  measureClock += dt;
  if (measureClock < 0.25) return;
  measureClock = 0;
  readPercent();
}

/**
 * A two-stage wash: everything is soaped. The spray pauses for a moment (a chime, a hint), then, if the player still
 * holds it, the water comes on for the rinse, which counts its parts afresh (soap.onRinse).
 */
function allSoaped(): void {
  soap?.allSoaped(parts.startAmount);
  parts = new PartTracker(blockPart, PARTS.length, ready.blockArea);
  glow = new GlowSwitch();
  percent = 0;
}
/** The stars' base: all the dirt at ×1 and each part's bonus; a two-stage wash counts the foam and both stages' parts. */
const starBase = () => levelBase((parts.startAmount + (soap?.soapStart ?? 0)) * 1e4, PARTS.length * (soap ? 2 : 1));

/** Everything is clean: the spray stops, the stars are counted, and the finale runs (updateFinale). */
function beginFinale(): void {
  input.cancel();
  scripted = false;
  hud.setPlaying(false);
  soap?.finish();
  stars = score.stars(starBase());
  // As the lamp comes on, after the last part's chime has rung.
  chimes.chord(0.9);
  // The level is done: no half-washed state to come back to.
  void saver.stop().then(() => store.clear(SAVE_KEY));
}

// Close the tab and come back: the dirt, the points and the parts done are saved 2 s after the spray stops and when
// the page is hidden, and put back before the first frame. A save from another atlas layout is dropped.
// A level tried with soap of another kind than its own (?soap, ?soap=each) keeps its own save, apart from the level's.
const SAVE_KEY = soapSaveKey(level.saveKey, level.soap, soap ? soapMode : null);
const layout = ready.layout;
const store = new SaveStore(idbStore(), ready.surfaces.width * ready.surfaces.height * 4);
const saver = new SaveScheduler(async () => {
  if (finale.active) return;
  // The parts done and the soap's stage as they are now, before the readbacks.
  const done = parts.doneParts;
  const soapSave = soap?.save();
  const { data, washTime } = await mask.exportState();
  const soapState = (await soapSave) ?? undefined;
  await store.save(SAVE_KEY, { layout, mask: data, washTime, score: score.state, done, history: history.samples, soap: soapState });
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saver.hidden();
});
// The dirt lives only in GPU memory. If the browser drops the WebGL context (a GPU reset, too many WebGL pages at once),
// it's gone and the wall shows clean: no saves from then on, and once the context is back the page reloads, so the level
// comes back from its last save.
renderer.domElement.addEventListener('webglcontextlost', () => void saver.stop());
renderer.domElement.addEventListener('webglcontextrestored', () => location.reload());

/** Puts a saved level back; gives up (and starts fresh) if it takes longer than `patience` ms. */
async function restoreLevel(patience = 3000): Promise<boolean> {
  const deadline = performance.now() + patience;
  const saved = await store.load(SAVE_KEY, layout);
  if (!saved || performance.now() > deadline) return false;
  // A two-stage wash needs its foam back, and counts from the start of the stage it was in.
  if (soap && !saved.soap) return false;
  if (soap && saved.soap) soap.begin(saved.soap);
  // The tracker's first reading is the dirt as it started, so progress counts from there.
  const start = await (soap ? soap.measure() : mask.measure());
  if (performance.now() > deadline) {
    soap?.reset();
    return false;
  }
  parts.read(start);
  parts.restore(saved.done);
  mask.importState(saved.mask, saved.washTime);
  if (soap && saved.soap) soap.restoreFoam(saved.soap);
  score.restore(saved.score);
  history = WashHistory.from(saved.history);
  for (const p of saved.done) {
    hud.tickPart(p);
    diorama.partDone?.(p, true);
  }
  return true;
}

const drawSize = new THREE.Vector2();
/** Each frame of the finale: the level reacts (the lamp comes on), the surfaces replay the wash, then before and after, then the card. */
function updateFinale(dt: number): void {
  // The gleam waits while the level still reacts (last frame's answer), so its dirt doesn't rewind on mid-reaction.
  finale.update(dt, reacting);
  const f = dirt.finale;
  const share = finale.replay;
  f.replay.value = share === null ? -1 : share >= 1 ? 1e9 : history.timeAt(share);
  // Freshly washed texels stay wet for a moment of the replay.
  f.wetFor.value = Math.max(0.25, 0.04 * history.timeAt(1));
  f.compare.value = finale.phase === 'compare' ? compareX * renderer.getDrawingBufferSize(drawSize).x : -1;
  if (!finale.active) return;
  finaleTime += dt;
  reacting = diorama.react?.(finaleTime) ?? false;
  if (finale.phase === 'compare') hud.showCompare(compareX);
  if (finale.showCard && !cardShown) {
    cardShown = true;
    hud.showCard({ stars, points: score.points });
  }
}
hud.onCompare = (x) => {
  compareX = x;
  wake();
};

/** "Wash again": fresh dirt, a fresh score, the level's reaction undone (the lamp off). */
hud.onAgain = () => freshLevel();
function freshLevel(): void {
  mask.reset();
  soap?.reset();
  parts = newParts();
  score = new Score();
  glow = new GlowSwitch();
  history = new WashHistory();
  finale.reset();
  lastReading = -1;
  percent = 0;
  compareX = 0.5;
  finaleTime = 0;
  reacting = false;
  cardShown = false;
  diorama.reset?.();
  hud.setParts(PARTS);
  hud.setPercent(0);
  hud.showCompare(null);
  hud.showCard(null);
  hud.setPlaying(true);
  saver.resume();
  readPercent();
  wake();
}

/** The spot of the shelf under the pointer, or null. */
function spotUnderPointer(): number | null {
  if (!hasPointer) return null;
  raycaster.setFromCamera(pointer, camera);
  return spotAt(raycaster.ray, spots);
}
let hoverSpot: number | null = null;
/** The pointer moved over the shelf: the spot under it rises, and the cursor says it can be clicked. */
function hoverShelf(i: number | null): void {
  if (i === hoverSpot) return;
  hoverSpot = i;
  shelf.hover(i);
  hud.setShelf(true, i !== null);
  wake();
}
/** A click on the shelf: the live level flies to the table; another level opens on its own page; one not built yet shivers. */
function clickShelf(i: number | null): void {
  if (i === null || hub.mode !== 'shelf') return;
  const spot = spots[i];
  if (spot.kind !== 'soon') firstPick.done();
  if (spot.kind === 'soon') {
    shelf.wiggle(i);
    hud.showHint(soonHint(spot));
  } else if (spot.kind === 'elsewhere') {
    const p = new URLSearchParams(location.search);
    p.delete('shelf');
    p.set('level', spot.id);
    location.search = p.toString();
  } else {
    // A level done before comes off the shelf with its dirt back on.
    if (finished) freshLevel();
    finished = false;
    controls.spin = 0;
    controls.spinVel = 0;
    controls.dist = diorama.view.dist;
    controls.elev = diorama.view.elev;
    hoverShelf(null);
    hud.setShelf(true);
    hub.play();
  }
  wake();
}
/** Back to the shelf: from the end card (the clean diorama, its stars onto the plaque) or mid-wash (saved first). */
function goShelf(): void {
  if (hub.mode !== 'play') return;
  if (finale.active) {
    if (!cardShown) return;
    const from = best.get(level.id);
    best.record(level.id, stars);
    landing = { stars: best.get(level.id), from };
    finale.reset();
    compareX = 0.5;
    cardShown = false;
    hud.showCompare(null);
    hud.showCard(null);
    finished = true;
  } else {
    saver.hidden();
  }
  input.cancel();
  scripted = false;
  hud.setShelf(true);
  // He lets go of the lens and the keys: on the shelf they do nothing, and the view cuts to the table's.
  walk?.release(camera);
  hub.shelf();
  wake();
}
hud.onShelf = goShelf;

// Pause: Esc or the button in the corner. The game stands still under the menu (the frame loop sleeps) until Resume
// or Esc; Back to shelf goes as Esc used to. On the end card Esc still puts the diorama on the shelf.
const pause = new PauseMenu();
pause.setSound(soundSwitch.on);
function setPaused(on: boolean): void {
  if (on === paused || (on && (hub.mode !== 'play' || finale.active))) return;
  paused = on;
  if (on) {
    input.cancel();
    scripted = false;
    // The water fades out now (the frame loop that would do it stands still), and the wash is saved.
    sound.update({ on: false, distance: 0 });
    saver.hidden();
    hud.moveReticle(null);
    pause.open(`${level.title} · ${shownPercent(percent)}% ${soap?.soaping ? 'soaped' : 'clean'}`);
  } else {
    pause.close();
  }
  hud.setPaused(on);
  wake();
}
pause.onPause = () => setPaused(true);
pause.onResume = () => setPaused(false);
pause.onShelf = () => {
  setPaused(false);
  goShelf();
};
pause.onSound = () => {
  soundSwitch.set(!soundSwitch.on);
  sound.setSound(soundSwitch.on);
  // Back on: this click starts the sound.
  sound.unlock();
  pause.setSound(soundSwitch.on);
};
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Escape' || e.repeat) return;
  const act = escapeAction({ mode: hub.mode, paused, finale: finale.active });
  if (act === 'pause') setPaused(true);
  else if (act === 'resume') setPaused(false);
  else if (act === 'shelf') goShelf();
});
/** A flight has landed: at the table the washing HUD comes back; on the shelf, new stars pop onto the plaque. */
function arrive(at: 'play' | 'shelf'): void {
  if (at === 'play') {
    // A walked level: the flight ends on the table's view, and the camera cuts to him.
    walk?.setup(camera, renderer.domElement);
    hud.setShelf(false);
    readPercent();
    return;
  }
  if (!landing) return;
  const { stars: now, from } = landing;
  shelf.setStars(liveSpot, now, now > from);
  // Each new star chimes as it pops in, one step up the scale.
  for (let s = from; s < now; s++) chimes.play(2 * s, 0.25 + (s - from) * 0.18);
  landing = null;
}
/** The level was done on an earlier visit (its save went when it was done): it stands clean on the shelf, the lamp on. */
function showDone(): void {
  soap?.finish();
  for (let p = 0; p < PARTS.length; p++) mask.snap(p);
  diorama.react?.(60);
  finished = true;
}

/** "Save photo": the view as it is (with the before/after line, if it shows) as a PNG. */
hud.onPhoto = () => {
  composer.render(0);
  const src = renderer.domElement;
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext('2d');
  if (!ctx) return;
  ctx.drawImage(src, 0, 0);
  hud.drawCompareInto(ctx, c.height / src.getBoundingClientRect().height);
  c.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = level.photo;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
};

/** One frame of the game: turn the table, aim, spray, render. */
function tick(dt: number, draw = true): void {
  if (hub.mode === 'play' && !walk) controls.update(dt);
  const arrived = hub.update(dt);
  // Halfway through a flight, when the shelf has faded, the world cuts over: the shelf's by the window, the level's at the table.
  if (hub.flying || arrived) applyLook(hub.t > 0.5 ? level : null);
  world.update(dt);
  shelf.setOpacity(shelfOpacity(hub.t));
  shelf.update(dt);
  placeTurntable();
  if (arrived) arrive(arrived);
  time.value += dt;
  // At the table a walked level's camera follows him; on the shelf and in flight, the table's view (a cut between).
  if (walk && hub.mode === 'play') walk.update(dt, camera);
  else placeCamera();
  aimNdc.lerp(pointer, 1 - Math.exp(-dt / 0.03));
  const stamp = spray(dt);
  levelMoving = diorama.update?.(dt, press) ?? false;
  // A two-stage wash: soaping, the spray lays foam and leaves the dirt; rinsing, it takes both off (soap/soap.ts).
  mask.update(dt, soap ? soap.forDirt(stamp) : stamp);
  soap?.update(dt, stamp);
  saver.update(dt, stamp !== null);
  sparkles.setScale(mistScale);
  sparkles.update(dt);
  soapFx?.update(dt, mistScale);
  hud.setSpraying(input.active || scripted);
  hud.setScore(score.points, score.combo, score.comboFill, dt);
  if (glow.update(percent, dt) && !parts.allDone) hud.showHint(soap?.soaping ? SOAP_HINTS.glow : 'The last bits of dirt glow now · G turns the glow off');
  // Nothing glows in the finale: the dirt it replays is the dirt as it started.
  dirt.glow.value = finale.active ? 0 : glow.value;
  updateFinale(dt);
  measure(dt);
  // Once nothing else moves, the glow stops breathing and the picture comes to rest.
  moving = stillMoving();
  breath.update(dt, moving.length === 0);
  dirt.breath.value = breath.at(time.value);
  if (dirt.glow.value > 0 && breath.moving) moving.push('breath');
  updateMenu();
  fade.update(dt);
  if (draw) composer.render(dt);
}

const hintAt = new THREE.Vector3();
let glowing: number | null = null;
/**
 * The shelf's hints follow the picture: the stars counted as they pop onto the plaques, the arrow over the level to
 * pick (until the first pick), the card over the diorama under the pointer, and the glow round it.
 */
function updateMenu(): void {
  const onShelf = hub.mode === 'shelf';
  menu.setOn(onShelf);
  menu.setCounter(starCounter(spots, (id) => shelf.shownStars(spots.findIndex((s) => s.id === id))));
  const card = onShelf && hoverSpot !== null ? hoverCard(spots[hoverSpot], best.get(spots[hoverSpot].id), hoverSpot === liveSpot && finished) : null;
  const at = (i: number) => {
    const p = onScreen(shelf.anchor(i, hintAt), camera);
    return p.ahead ? { x: p.x, y: p.y } : null;
  };
  menu.showCard(card, card && hoverSpot !== null ? at(hoverSpot) : null);
  menu.pointAt(onShelf && firstPick.pending && !card && liveSpot >= 0 ? at(liveSpot) : null);
  const { spot, amount } = shelf.glow;
  if (spot !== glowing) {
    glowing = spot;
    const cover = spot === null ? null : shelf.cover(spot);
    const lit: THREE.Object3D[] = [];
    if (cover) lit.push(cover);
    else if (spot !== null) turntable.traverse((o) => (o as THREE.Mesh).isMesh && lit.push(o));
    outline.selection.set(lit);
  }
  outline.edgeStrength = 4 * amount;
  outlinePass.enabled = hub.mode !== 'play' && spot !== null && amount > 0;
}

/** The frames to draw before the game may sleep: shaders compile, the quality settles, the textures arrive. */
const WARMUP = 45;
/** What still moves on screen; the frame loop sleeps once nothing does. */
let moving: string[] = [];
function stillMoving(): string[] {
  return restless({
    warmup: framesDrawn < WARMUP,
    spray: input.active || scripted || stream.visible,
    turn: hub.mode === 'play' && (walk ? walk.moving : controls.moving),
    flight: hub.flying,
    shelf: shelf.busy,
    splash: splash.busy,
    sparkles: sparkles.busy,
    soap: (soap?.switching || soapFx?.busy) ?? false,
    wet: mask.settling,
    glow: glow.easing(percent),
    // The combo drifts down with each reading, and the points count up; in the finale the combo stands still.
    score: (score.draining && !finale.active) || hud.counting,
    finale: finale.active && !cardShown,
    reaction: finale.active && reacting,
    level: levelMoving,
    save: saver.waiting,
    quality: fade.busy,
  });
}

// Keep ~60 fps by walking down a quality ladder: the effects go first, the resolution last (see perf.ts). The HTML
// layer stays sharp either way. Fixed-size shots stay at full quality.
const ladder = qualityLadder(renderer.getPixelRatio(), window.devicePixelRatio);
const governor = new QualityGovernor(ladder);
// The effects a rung turns on or off fade in or out over a second (qualityFade.ts): switched at once they flash the light.
const fade = new QualityFade({ ao: aoFader(ao), edgeBlur, bloom });
let aoMode = 'High';
/** Puts a rung of the ladder on screen; `instant` skips the fade (benchmarks, rungs held from the console). */
function applyQuality(q: Quality, instant = false): void {
  fade.set(q, instant);
  const mode = q.ao === 'medium' ? 'Medium' : 'High';
  if (q.ao !== 'off' && mode !== aoMode) {
    ao.setQualityMode(mode);
    aoMode = mode;
  }
  if (!fixedSize && q.ratio !== renderer.getPixelRatio()) {
    renderer.setPixelRatio(q.ratio);
    resize();
  }
}
/** A rung held from the console (dev helper); null lets the governor choose. */
let heldLevel: number | null = null;
let framesDrawn = 0;

// 30 or 60 frames a second: F switches, and the choice is kept for the next visit. 30 at first: half the frames to
// draw, so a fanless laptop stays cool. The governor still keeps every frame fit for 60 (FramePacer).
const pacer = new FramePacer(storedFps(storage));
hud.setFps(pacer.fps);
window.addEventListener('keydown', (e) => {
  // By the key's place, so it works on any keyboard layout; Cmd+F stays the browser's find.
  if (e.code !== 'KeyF' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  pacer.fps = pacer.fps === 30 ? 60 : 30;
  storeFps(storage, pacer.fps);
  hud.setFps(pacer.fps);
  hud.showHint(pacer.fps === 30 ? '30 fps, easy on the laptop · F: 60 fps' : '60 fps, the smoothest · F: 30 fps');
});

// Hints that show once each, at the moment they help (src/hints.ts): what the game looks like to them. The shelf can
// call hints.picked() when a model is picked.
const hints = new GameHints(storage, location.search, fixedSize, () => ({
  at: hub.mode === 'shelf' ? 'shelf' : hub.mode !== 'play' ? 'away' : walk ? 'walk' : 'table',
  busy: finale.active || paused || hud.toastOn,
  spraying: input.active || scripted,
  nozzle: tool.id,
  percent,
  partsDone: parts.doneParts.length,
  view: walk ? cameraView(camera) : { turn: controls.spin, tilt: controls.elev, zoom: controls.dist },
  water: waterLook,
  picked: !firstPick.pending,
  // A level that soaps first: its step, for the "Soap first, then rinse" card.
  stage: soap?.step,
}));

/** One tick of the browser's frame clock; returns whether anything still moves. */
function frame(now: number, woke: boolean): boolean {
  // Paused, nothing moves: the loop sleeps until Resume wakes it.
  if (paused) return false;
  // The first frame after a sleep draws at once and steps one frame: the sleep is no frame, and says nothing of speed.
  const pace = pacer.tick(now, woke);
  if (pace.sample !== null && !fixedSize && heldLevel === null) {
    const q = governor.frame(pace.sample, input.active || scripted || stream.visible);
    if (q) applyQuality(q);
  }
  // Between frames at 30 fps: nothing to draw yet. Only a drawn frame decides that the picture has come to rest.
  if (!pace.draw) return true;
  // The pointer may have moved while the game slept: the aim starts where it points, not where it was.
  if (woke) aimNdc.copy(pointer);
  tick(pace.dt);
  if (++framesDrawn === WARMUP) (window as unknown as { __ready: boolean }).__ready = true;
  return moving.length > 0;
}

// The game sleeps when nothing moves: no stream, the table at rest, every splash, sparkle, drip, glow fade, count and
// the finale done. Then it draws nothing at all, so a laptop stays cool while the player looks. Anything that may
// change the picture wakes it for the next frame: a press, a release or a drag (a plain move only moves the HTML
// reticle), the wheel, a pinch, a key, a new size, focus, the tab coming back, a texture arriving, a reading.
const loop = new FrameLoop((cb) => requestAnimationFrame(cb), frame);
let playing = false;
function wake(): void {
  if (playing) loop.wake();
}
const wakeOn = { capture: true, passive: true };
for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'wheel', 'keydown', 'keyup', 'gesturestart', 'gesturechange', 'gestureend', 'resize', 'blur', 'focus']) {
  window.addEventListener(type, wake, wakeOn);
}
window.addEventListener('pointermove', (e) => e.buttons !== 0 && wake(), wakeOn);
document.addEventListener('visibilitychange', wake);
THREE.DefaultLoadingManager.onProgress = wake;
// The first frame waits for a saved level to come back.
void Promise.race([restoreLevel(), new Promise<boolean>((r) => setTimeout(() => r(false), 3000))])
  .catch(() => false)
  .then((restored) => {
    if (hub.mode === 'shelf' && !restored && best.get(level.id) > 0) showDone();
  })
  .finally(() => {
    // On the shelf the parts are read once the level reaches the table.
    if (hub.mode === 'play') readPercent();
    playing = true;
    loop.start();
  });

// Dev helpers exist only on the dev server (npm run dev), never in a build.
if (import.meta.env.DEV) {
  // Dev helper: render a frame and save it as a PNG through the dev server, into media/007-wash-game/<dir>/.
  // With `withHud`, the readout card is painted on top, since the WebGL canvas can't see the HTML layer.
  (window as unknown as { __shot: (name: string, dir?: string, withHud?: boolean) => Promise<string> }).__shot = async (
    name: string,
    dir = 'look-test',
    withHud = false,
  ) => {
    for (let i = 0; i < 3; i++) composer.render(1 / 60);
    let data = renderer.domElement.toDataURL('image/png');
    if (withHud) {
      const c2 = document.createElement('canvas');
      c2.width = renderer.domElement.width;
      c2.height = renderer.domElement.height;
      const ctx = c2.getContext('2d');
      if (ctx) {
        ctx.drawImage(renderer.domElement, 0, 0);
        menu.drawInto(ctx, c2.height / 820);
        hud.drawInto(ctx, c2.height / 820);
        hints.drawInto(ctx, c2.height / 820);
        soapFx?.badge.drawInto(ctx, c2.height / 820);
        pause.drawInto(ctx, c2.height / 820);
        data = c2.toDataURL('image/png');
      }
    }
    const res = await fetch('/__shot', { method: 'POST', body: JSON.stringify({ name, data, dir }) });
    return res.text();
  };

  // Dev helpers for scripted checks: aim at any point on the table, and spray. The level adds its own (Diorama.dev): the
  // wall's aimAtFace, grimeAt, wetAt and replayAt take a point of its face, in meters from its lower-left corner.
  const aimAtWorld = (p: THREE.Vector3): void => {
    p.project(camera);
    pointer.set(p.x, p.y);
    hasPointer = true;
  };
  Object.assign(window, {
    __game: {
      /** Aims at a point in turntable space. */
      aimAt(x: number, y: number, z: number): void {
        turntable.updateMatrixWorld();
        aimAtWorld(new THREE.Vector3(x, y, z).applyMatrix4(turntable.matrixWorld));
      },
      /** The dirt mask at a point of a frame, in its root's space, on the face its normal points to. */
      maskAt(frame: number, p: [number, number, number], n: [number, number, number]): number[] {
        return mask.sample(ready.uvAt(frame, new THREE.Vector3(...p), new THREE.Vector3(...n)));
      },
      frames,
      setSpray(on: boolean): void {
        scripted = on;
      },
      setNozzle(id: Nozzle['id']): void {
        pickNozzle(NOZZLES[id]);
      },
      /**
       * Runs n frames of dt seconds right now, without waiting for the browser's frame clock; draws only the last, or
       * none with draw false (fast scripted strokes).
       */
      step(n = 1, dt = 1 / 60, draw = true): void {
        for (let i = 0; i < n; i++) tick(dt, draw && i === n - 1);
      },
      /** The stream: from the nozzle to where it lands, what it meets, the point a lobbed arc bends through. Turntable space. */
      get water() {
        return water;
      },
      /** The dirt the splash throws off right now, and how many bits are flying. */
      get splashDirt(): { levels: number[]; flying: number } {
        return splash.dirtState;
      },
      /** Renders n frames back to back and waits for the GPU: milliseconds per frame, free of rAF throttling. */
      bench(n = 30): number {
        const gl = renderer.getContext();
        const px = new Uint8Array(4);
        composer.render(1 / 60);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        const t0 = performance.now();
        for (let i = 0; i < n; i++) composer.render(1 / 60);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return (performance.now() - t0) / n;
      },
      get view(): { dist: number; elev: number; spin: number; lookY: number } {
        return { dist: controls.dist, elev: controls.elev, spin: controls.spin, lookY: look.y };
      },
      /** Turns, tilts or zooms the view at once; lookY moves the point the camera looks at up or down. */
      setView(v: { dist?: number; elev?: number; spin?: number; lookY?: number }): void {
        const { lookY, ...rest } = v;
        Object.assign(controls, rest);
        if (lookY !== undefined) look.y = lookY;
        placeCamera();
      },
      get audio(): { context: string; target: number } {
        return sound.state;
      },
      /** The post-processing passes, to switch them off one by one when profiling. */
      get passes(): { enabled: boolean; name: string }[] {
        return composer.passes;
      },
      get pixelRatio(): number {
        return renderer.getPixelRatio();
      },
      /** The rung of the quality ladder on screen, and the whole ladder. */
      get quality(): { level: number; held: boolean; ladder: Quality[] } & Quality {
        const level = heldLevel ?? governor.level;
        return { level, held: heldLevel !== null, ladder: ladder.levels, ...ladder.levels[level] };
      },
      /**
       * Holds a rung of the ladder (with ?size, only its effects); null hands the choice back to the governor. At
       * once, unless `faded`: then its effects fade in or out as the governor's rungs do.
       */
      setQuality(level: number | null, faded = false): void {
        heldLevel = level === null ? null : THREE.MathUtils.clamp(Math.round(level), 0, ladder.levels.length - 1);
        applyQuality(ladder.levels[heldLevel ?? governor.level], !faded);
      },
      get percent(): number {
        return percent;
      },
      measure: () => mask.measure().then(dirtShare),
      /** Each part: how much of its starting dirt is gone (0–1), and whether it's done. */
      get parts(): { name: string; progress: number; done: boolean }[] {
        return PARTS.map((p) => ({ name: p.name, progress: parts.progress(p.id), done: parts.done(p.id) }));
      },
      /** The points, the combo, the level's base (all its dirt at ×1) and the stars the points would earn now. */
      get score(): { points: number; combo: number; fill: number; base: number; stars: number } {
        const base = starBase();
        return { points: score.points, combo: score.combo, fill: score.comboFill, base, stars: score.stars(base) };
      },
      get glow(): { on: boolean; value: number } {
        return { on: glow.on(percent), value: glow.value };
      },
      get finale(): { phase: string; timelapse: number; replay: number; compare: number; stars: number; washTime: number } {
        return {
          phase: finale.phase,
          timelapse: finale.timelapse,
          replay: dirt.finale.replay.value,
          compare: dirt.finale.compare.value,
          stars,
          washTime: mask.washTime,
        };
      },
      /** Drags the before/after line to x (0–1), as the player would. */
      compareAt(x: number): void {
        compareX = x;
      },
      /** The end card's buttons. */
      washAgain: () => hud.onAgain?.(),
      putOnShelf: () => goShelf(),
      /** Which world stands around the table (src/look/), and another put up to try without a reload (null: the shelf's). */
      get world(): string | null {
        return world.current;
      },
      tryWorld: (look: LevelLook | null) => world.apply(look && { look }),
      /** Where the game is: on the shelf, at the table, or flying (t: 0 shelf … 1 table). */
      get hub(): { mode: string; t: number } {
        return { mode: hub.mode, t: hub.t };
      },
      /** The shelf's spots, left to right, and the best stars of each. */
      get shelfSpots(): { id: string; kind: string; stars: number }[] {
        return spots.map((s) => ({ id: s.id, kind: s.kind, stars: best.get(s.id) }));
      },
      /** Clicks spot i of the shelf, as the player would. */
      pickSpot: (i: number) => clickShelf(i),
      /** Puts the pointer over spot i of the shelf (null: off it), as the player would. */
      hoverSpot: (i: number | null) => hoverShelf(i),
      /** Forgets every level's stars (takes a reload to show). */
      forgetStars: () => storage?.removeItem('wash-game.stars'),
      /** Saves the level now, as a pause in the spray would. */
      saveNow: () => {
        saver.update(0, true);
        saver.hidden();
      },
      /** The saved level, in short; and a way to forget it. */
      saved: async () => {
        const s = await store.load(SAVE_KEY, layout);
        return s && { washTime: s.washTime, points: Math.floor(s.score.total), done: s.done, readings: s.history.length };
      },
      clearSave: () => store.clear(SAVE_KEY),
      glowLook: GLOW_LOOK,
      /** Washes a part clean at once, as if the player had; the next reading ticks it off. */
      snap: (part: number) => mask.snap(part),
      /** Takes a reading now and acts on it, like the frame loop does. */
      readParts: readPercent,
      chime: (order: number) => chimes.play(order),
      chord: () => chimes.chord(),
      /** Renders the sound offline: its peaks in dBFS. */
      audioPeaks: (kind: WaterKind = 'low') => offlinePeaks(kind),
      toggleWater: () => sound.toggleMute(),
      sparkle: (part: number) => sparkles.burst(sparkleSpots[part], sparkleCount(sparkleSpots[part].length)),
      sparkleSpots: () => sparkleSpots.map((s) => s.length),
      /**
       * A part's spots that still show dirt (over 2% of their block), in turntable space (for aimAt), how squarely each
       * faces the camera now (1 head-on, below 0 away), and the share of its block that shows dirt.
       */
      async dirtySpots(part: number): Promise<{ p: number[]; n: number[]; facing: number; dirty: number }[]> {
        const stats = await mask.measure();
        turntable.updateMatrixWorld();
        const toCam = new THREE.Vector3();
        return sparkleSpots[part].flatMap(({ point, normal }, i) => {
          const b = spotBlocks[part][i];
          if (!(stats[b * 4] > 0.02 * stats[b * 4 + 1])) return [];
          toCam.copy(camera.position).sub(point.clone().applyMatrix4(turntable.matrixWorld)).normalize();
          const facing = normal.clone().transformDirection(turntable.matrixWorld).dot(toCam);
          return [{ p: point.toArray(), n: normal.toArray(), facing, dirty: stats[b * 4] / stats[b * 4 + 1] }];
        });
      },
      /** Per patch of the atlas: its frame and face, the texels that count, and how many of them show dirt. */
      async patchStats(): Promise<{ frame: string; axis: number; counted: number; dirty: number }[]> {
        const stats = await mask.measure();
        const box = made.box?.atlas;
        if (!box) return [];
        const out = box.patches.map((p) => ({ frame: frames[p.frame].name, axis: p.axis, counted: 0, dirty: 0 }));
        box.blockPatch.forEach((pi, b) => {
          if (pi < 0) return;
          out[pi].dirty += stats[b * 4];
          out[pi].counted += stats[b * 4 + 1];
        });
        return out;
      },
      get spraying(): boolean {
        return input.active || scripted;
      },
      /** The frame rate F chose: 30 or 60. */
      get fps(): number {
        return pacer.fps;
      },
      /** Whether the frame loop sleeps, what still moves, and how many frames it has drawn. */
      get sleep(): { asleep: boolean; moving: string[]; framesDrawn: number } {
        return { asleep: loop.asleep, moving: [...moving], framesDrawn };
      },
    },
  });
  const game = (window as unknown as { __game: object }).__game;
  Object.assign(game, {
    /** The look of the water (water/look.ts), and a way to pick one. */
    waterLook: () => waterLook,
    setWaterLook: (id: WaterLookId) => setWaterLook(id),
    /** Tries changes to the current look's numbers without touching look.ts (gone with the next pick or reload). */
    tuneWater(patch: { stream?: Partial<WaterLook['stream']>; drops?: Partial<WaterLook['drops']>; splash?: Partial<WaterLook['splash']> }): WaterLook {
      const base = WATER_LOOKS[waterLook];
      const l: WaterLook = {
        ...base,
        stream: { ...base.stream, ...patch.stream },
        drops: { ...base.drops, ...patch.drops },
        splash: { ...base.splash, ...patch.splash },
      };
      stream.setLook(l);
      splash.setLook(l.splash);
      return l;
    },
  });
  // A two-stage wash (soap/): its step, the foam at a point (as maskAt), and the stage's parts all done at once (the
  // next reading ticks them off).
  if (soap) {
    const s = soap;
    Object.assign(game, {
      soapStep: () => s.step,
      soapSteps: () => s.partSteps.slice(),
      foamAt: (frame: number, p: [number, number, number], n: [number, number, number]) =>
        s.foam.sample(ready.uvAt(frame, new THREE.Vector3(...p), new THREE.Vector3(...n))),
      /** The part the soap finds at a point (as foamAt): soaping each part in turn, what the nozzle follows. */
      soapPartAt: (frame: number, p: [number, number, number], n: [number, number, number]) =>
        s.foam.partAt(ready.uvAt(frame, new THREE.Vector3(...p), new THREE.Vector3(...n))),
      soapAimed: () => s.aimedPart,
      /** One part done with its step at once (SoapWash.snap): soaped, or rinsed clean; the next reading moves it on. */
      soapSnap: (part: number) => s.snap(part),
      snapStage: () => s.snapAll(),
    });
  }
  const devKit: DevKit = { mask, uv: (frame, p, n) => ready.uvAt(frame, p, n), aimAtWorld };
  Object.assign(game, diorama.dev?.(devKit));
  Object.assign(game, { hints: hints.dev });
  // A helper may change the picture: every call wakes the frame loop, as the player's input does.
  for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(game))) {
    const fn: unknown = d.value;
    if (typeof fn !== 'function') continue;
    Object.defineProperty(game, key, {
      ...d,
      value(this: unknown, ...args: unknown[]) {
        const out: unknown = (fn as (...a: unknown[]) => unknown).apply(this, args);
        wake();
        return out;
      },
    });
  }
}
