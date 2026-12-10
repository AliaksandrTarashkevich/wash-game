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
import type { LevelLook } from './look/looks';
import { warmUp, World } from './look/world';
import { bindWorldKey, WorldPicks } from './look/pick';
import { LOW, type SprayStamp } from './dirt/mask';
import { StrokeTracker } from './dirt/stamp';
import { GLOW_LOOK } from './dirt/material';
import { LEVELS, levelFor } from './levels';
import { dirtHit, movedSpots } from './levels/moved';
import type { DevKit, Level } from './levels/level';
import { SprayInput } from './spray/input';
import { NOZZLES, nozzleForKey, type Nozzle } from './spray/nozzles';
import { AimDepth, FanTurn } from './spray/hand';
import { aimDistance, waterLanding, type Landing } from './spray/landing';
import type { Footing } from './spray/aim';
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
import { SaveScheduler, type LevelState } from './save';
import { Sparkles, sparkleCount } from './fx/sparkles';
import { SoapFx, SOAP_HINTS, SOAP_LOOK, type PartProgress } from './soap';
import { qualityLadder, QualityGovernor, type Quality } from './perf';
import { aoFader, QualityFade } from './qualityFade';
import { EdgeBlur } from './edgeBlur';
import { SwitchableBloom } from './bloom';
import { FrameLoop, FramePacer, restless, storedFps, storeFps } from './loop';
import { Hub, cameraProgress, flightPose, nearTurn, shelfOpacity, SQUASH, type Pose } from './shelf/hub';
import { Shelf } from './shelf/shelf';
import { BestStars } from './shelf/stars';
import { shelfSpots, spotAt, startsOnShelf } from './shelf/spots';
import { FirstPick, hoverCard, onScreen, soonHint, starCounter } from './shelf/menu';
import { ShelfMenu } from './shelf/menuHud';
import { arrangeRig, buildRig, newParts, restoreRig, sharedMaterials, showDone, type LevelRig } from './shelf/rig';
import { FlightWarmup, WAIT_HINT } from './shelf/warm';
import { LoadingScreen } from './shelf/loading';
import { saltShaders } from './coldShaders';
import { CameraBlend, mixViews, orbitPosition, shelfView, type OrbitView } from './shelf/view';
import { TURNTABLE_KEYS } from './keyLine';
import { escapeAction, SoundSwitch } from './pause';
import { PauseMenu } from './pauseMenu';
import { GameHints, cameraView } from './hintCard';

// Every level lives on this one page, each on its own turntable (src/shelf/rig.ts): ?level=<id> puts one at the table
// (src/levels/), the garden wall when none is named. ?shot renders a fixed 1536×1024 frame for screenshots; ?size=WxH
// renders any fixed size (for benchmarks).
const params = new URLSearchParams(location.search);
const sizeParam = params.get('size')?.match(/^(\d+)x(\d+)$/);
const SHOT_W = sizeParam ? Number(sizeParam[1]) : 1536;
const SHOT_H = sizeParam ? Number(sizeParam[2]) : 1024;
const fixedSize = params.has('shot') || Boolean(sizeParam);
/** The level at the table, or the last one that was. */
let level = levelFor(location.search);
// The game opens on the shelf (src/shelf/), the title screen and hub, unless the address names a level or asks for a
// fixed-size frame; a click on a figurine flies it to the table, Esc or the end card's "Put on shelf" flies it back.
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
// ?cold (measuring, dev server only): every shader is new to this machine, as on a player's first visit (src/coldShaders.ts).
const cold = import.meta.env.DEV && params.has('cold') ? saltShaders(renderer.getContext() as WebGL2RenderingContext) : null;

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

// Every level's diorama on its round base (src/levels/), built once (src/shelf/rig.ts): everything on it that washes
// shares one dirt atlas on the GPU, and starts fully grimy. Each stands on the shelf as a figurine, and a click flies it
// to the table at once: nothing to load or compile, no page to change. A fixed-size frame of the table (?shot, ?size)
// builds only its own level.
const time = { value: 0 };
const dirtLayers = {
  mud: loadTexture('mud.webp', { tile: true }),
  grime: loadTexture('grime.webp', { tile: true }),
  moss: loadTexture('moss.webp', { tile: true }),
};
const tableOnly = fixedSize && hub.mode === 'play';
const rigs: LevelRig[] = await Promise.all(
  LEVELS.filter((l) => !tableOnly || l === level).map((l) => buildRig(l, { renderer, time, layers: dirtLayers, audio: () => sound.heard, search: location.search })),
);
/**
 * When the levels were built, the first frame's shaders started building (warming), the frames could start, the first
 * was drawn, and everything a flight can show was warm (warmed): ms since the page began loading (dev helper).
 */
const startup = { built: performance.now(), warming: 0, warmed: 0, started: 0, drawn: 0 };
/** The level at the table (or the last one that was) and everything of it the game works with. */
let rig = rigs.find((r) => r.level === level) ?? rigs[0];
let diorama = rig.diorama;
let dirt = rig.dirt;
let PARTS = diorama.parts;
// The base is thicker than a turntable, so everything on it is lifted by LIFT to stand it on the desk.
let LIFT = rig.lift;
/** Where the stream can land below the table top: down the cut side to the desk. */
let footing = diorama.footing;

const TABLE_FOV = 24;
const camera = new THREE.PerspectiveCamera(TABLE_FOV, SHOT_W / SHOT_H, 0.05, 50);
const look = diorama.view.look.clone();
let camAzim = diorama.view.azim;
// A level walked as the tiny cleaner (Diorama.walk) moves the camera itself, and the table's controls hear nothing.
// The walk has the lens and the keys only while the level is at the table: from the start if the page opens there,
// else from the moment it lands (arrive), until it goes back to the shelf (goShelf).
let walk = diorama.walk;
// Swipe to turn and tilt, pinch to zoom (trackpad first); right-drag and wheel with a mouse; Q/E turn, W/S tilt.
const controls = new TurntableControls(renderer.domElement, { dist: diorama.view.dist, elev: diorama.view.elev });
/** The lens the camera should have now: the table's, or a walk's own once it has the camera. */
let lensFov = TABLE_FOV;
/** Hands the camera between the flight's path and a walk's follow camera without a cut. */
const blend = new CameraBlend();
const BLEND = { arrive: 0.9, leave: 0.7 };
/** The view of the shelf that fits the screen (resize), and the views on the way between it and the table's. */
let shelfOrbit: OrbitView = { look: new THREE.Vector3(), dist: 4, elev: 0, azim: 0 };
const tableOrbit: OrbitView = { look, dist: 0, elev: 0, azim: 0 };
const orbit: OrbitView = { look: new THREE.Vector3(), dist: 0, elev: 0, azim: 0 };
function placeCamera(): void {
  tableOrbit.dist = controls.dist;
  tableOrbit.elev = controls.elev;
  tableOrbit.azim = camAzim;
  // On the shelf, or flying between it and the table: the camera follows the figurine a little behind, and settles.
  const k = hub.mode === 'play' ? 1 : hub.mode === 'shelf' ? 0 : hub.mode === 'toPlay' ? cameraProgress(hub.progress) : 1 - cameraProgress(hub.progress);
  mixViews(shelfOrbit, tableOrbit, k, orbit);
  orbitPosition(orbit, camera.position);
  camera.lookAt(orbit.look);
}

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

// Each diorama turns with its base, on its own turntable.
let turntable = rig.turntable;
for (const r of rigs) scene.add(r.turntable);
// The shelf on the desk, where the dioramas are washed: it fades away while one flies down to the table. Every level
// stands on it as its own figurine (its turntable, scaled down), as clean as it was left; a level not built yet shows
// as a dark silhouette.
const best = new BestStars(storage);
const spots = shelfSpots(LEVELS);
const shelf = new Shelf(spots, (id) => best.get(id));
scene.add(shelf.group);
/** The place of a level's figurine on the shelf, and the level standing in a place (none: not built, or not here). */
const spotOf = (r: LevelRig) => spots.findIndex((s) => s.id === r.level.id);
const rigAt = (i: number) => rigs.find((r) => r.level.id === spots[i]?.id);
// The hints over the shelf point just over each figurine.
for (const r of rigs) shelf.setFigurine(spotOf(r), r.height, r.yaw);
// Over the shelf: the game's name, the stars won so far and what to do; on a first visit, an arrow at the first level.
const menu = new ShelfMenu(() => renderer.domElement.getBoundingClientRect());
const firstPick = new FirstPick(storage);
const firstSpot = spots.findIndex((s) => s.kind === 'level');
/** The plaque's stars once the diorama lands back on the shelf: its place, its best now, and before this wash. */
let landing: { spot: number; stars: number; from: number } | null = null;
/** A level taken down to wash again and left untouched: it turns clean again as it lands back on its plank. */
let cleanOnLanding: LevelRig | null = null;
const tablePose: Pose = { x: 0, y: 0, z: 0, scale: 1, yaw: 0, squash: 0 };
/**
 * Where each turntable is: at the table, on the shelf, or flying between them, squashing a little as it lands. The
 * figurines left on the shelf fade with it while one flies, and stay out of sight while it is washed.
 */
function placeTurntables(): void {
  const shows = shelfOpacity(hub.mode, hub.progress);
  for (const r of rigs) {
    const home = shelf.pose(spotOf(r), r.figure);
    let p = home;
    arrangeRig(r, r === rig ? hub.t : 0);
    if (r === rig && hub.mode !== 'shelf') {
      // A walked level's table doesn't turn: he walks round it instead.
      tablePose.yaw = walk ? 0 : controls.spin + (hub.mode === 'play' ? finale.spin : 0);
      if (hub.mode === 'play') p = tablePose;
      else p = hub.mode === 'toPlay' ? flightPose(home, tablePose, hub.progress) : flightPose(tablePose, home, hub.progress);
    }
    const s = p.scale;
    const wide = 1 + p.squash * SQUASH.out;
    r.turntable.scale.set(s * wide, s * (1 - p.squash), s * wide);
    r.turntable.position.set(p.x, p.y + r.turntable.scale.y * r.lift, p.z);
    r.turntable.rotation.y = p.yaw;
    r.fade.set(r === rig ? 1 : shows);
  }
}
// Near the end the leftover dirt glows, so the last bits are easy to find; it breathes in play (glow.ts).
let glow = new GlowSwitch();
const breath = new Breath();
let ready = rig.ready;
let mask = rig.mask;
// The parts of the level: which atlas block belongs to which, how far each is washed, and where it can sparkle.
let blockPart = ready.blockPart;
// A two-stage wash, soap then rinse, if the level at the table has one (built with it: rig.ts). Soaping first, the parts
// count the foam laid; rinsing, the foam and dirt taken off (soap/soap.ts); each part soaped and rinsed in turn, both
// steps of each part (soap/each.ts).
let soap = rig.soap;
let parts: PartProgress = newParts(rig);
let sparkleSpots = rig.sparkleSpots;
/** The atlas block of each sparkle spot (for the scripted checks). */
let spotBlocks = rig.spotBlocks;
const iconSheet = new THREE.TextureLoader().load(ICONS.url);
iconSheet.colorSpace = THREE.SRGBColorSpace;
const sparkles = new Sparkles(iconSheet, new THREE.Vector4(...iconUv(ICON.sparkle)));
turntable.add(sparkles.points);
// What the stream can hit, as boxes in turntable space.
let proxies = diorama.proxies;
// And the level's own shapes, for what boxes can't describe.
const shapes = (ray: THREE.Ray) => diorama.hit?.(ray) ?? null;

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

/** Pixels per world unit at distance 1, for the lens on now (a walk widens it); sizes the mist sprites. */
let mistScale = 512;
let drawHeight = SHOT_H;
function lensChanged(): void {
  mistScale = drawHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
}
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
  drawHeight = renderer.getDrawingBufferSize(new THREE.Vector2()).y;
  lensChanged();
  edgeBlur.setHeight(drawHeight);
  // The shelf fills the screen between the title and the call to action, whatever its shape.
  shelfOrbit = shelfView(shelf.bounds, TABLE_FOV, w / h);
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
// Walking, the splash is drawn at the cleaner's size: each walked level has its own, made (and compiled) with the rest.
const dot = softDotTexture();
const tableSplash = new Splash(dot);
const walkSplashes = new Map(rigs.flatMap((r) => (r.diorama.walk ? [[r, new MiniSplash(dot, r.diorama.walk.splash)] as const] : [])));
const splashes = [tableSplash, ...walkSplashes.values()];
let splash: Splash | MiniSplash = walkSplashes.get(rig) ?? tableSplash;
for (const s of splashes) {
  s.group.visible = s === splash;
  scene.add(s.group);
}
splash.tableTop = LIFT + TABLE.H;
// How the water looks (water/look.ts): the address's ?water=<id>, else the player's last pick, else the water as it was.
// It is lit by the scene's sun.
let waterLook: WaterLookId = startingWaterLook(location.search, storage);
function setWaterLook(id: WaterLookId): void {
  waterLook = id;
  // Soaping, the nozzle is a foam gun; the water picked comes on for the rinse.
  const look = soap?.foamGun ? SOAP_LOOK : WATER_LOOKS[id];
  stream.setLook(look);
  for (const s of splashes) s.setLook(look.splash);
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
// B: the next world round the table (Shift+B: the one before), kept per level for the next visit (look/pick.ts). It
// keeps the desk under the stream with the world that stands: on the footing of whichever level is at the table.
const footingAtTable = new Proxy({} as Footing, { get: (_, k) => Reflect.get(footing, k), set: (_, k, v) => Reflect.set(footing, k, v) });
bindWorldKey({
  world,
  picks: worldPicks,
  level: () => level,
  footing: footingAtTable,
  allowed: () => !finale.active && hub.mode === 'play',
  hint: (text) => hud.showHint(text),
  warm: (group) => warmUp(renderer, camera, scene, group),
});

// A two-stage wash's bubbles, the foam gun's sound and the stage badge (soap/fx.ts): one set for the levels that soap,
// on the turntable at the table (fitRig), sized for the first level that soaps (the dishes), the badge shown only while
// a level that soaps is at the table. The spray's look follows the stage of the level at the table; once everything is
// soaped, the rinse starts the parts afresh.
const soapFx = rigs.some((r) => r.soap) ? new SoapFx({ audio: () => sound.heard, muted: () => sound.muted, scale: rigs.find((r) => r.soap)?.diorama.walk?.splash }) : null;
if (soapFx) {
  turntable.add(soapFx.bubbles.points);
  soapFx.badge.el.style.display = soap ? '' : 'none';
}
for (const { soap: s } of rigs) {
  if (!s || !soapFx) continue;
  s.hint = (text) => {
    if (s === soap) hud.showHint(text);
  };
  s.onStep = (step) => {
    if (s !== soap) return;
    soapFx.setStep(step);
    setWaterLook(waterLook);
    wake();
  };
  s.onRinse = () => {
    if (s !== soap) return;
    hud.setParts(PARTS);
    hud.setPercent(0);
    readPercent();
  };
  // Soaped: the notes; each part in turn, bubbles rise off the part, and it scores its bonus, as every part soaped does
  // when everything is soaped first (finishPart).
  s.onSoaped = (part) => {
    if (s !== soap) return;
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
  // A reading counts only for the parts' count it was taken for: one still on its way when another level has the table,
  // when everything is soaped, or when the level starts afresh belongs to the old count.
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
      // The finale and the rinse wait for the table: a reading taken as the level takes off only readies the HUD.
      if (parts.allDone && hub.mode === 'play') {
        if (soap?.soaping) allSoaped();
        else if (finale.start()) beginFinale();
      }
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
  const [s, of] = [saver, rig];
  void s.stop().then(() => of.store.clear(of.saveKey));
}

/** How far a level's wash has come: kept for each level while another one is at the table. */
interface Session {
  parts: PartProgress;
  score: Score;
  glow: GlowSwitch;
  history: WashHistory;
  percent: number;
  lastReading: number;
}
const sessions = new Map<LevelRig, Session>();
/** A level's wash as it stands: fresh, or picked up from its save. Its parts count progress from its starting dirt. */
function newSession(r: LevelRig, saved: LevelState | null): Session {
  const s: Session = {
    parts: newParts(r),
    score: new Score(),
    glow: new GlowSwitch(),
    history: new WashHistory(),
    percent: 0,
    lastReading: -1,
  };
  if (r.start) s.parts.read(r.start);
  if (saved) {
    s.parts.restore(saved.done);
    s.score.restore(saved.score);
    s.history = WashHistory.from(saved.history);
    // Parts that move about stand where a done part goes (the dishes on the rack).
    for (const p of saved.done) r.diorama.partDone?.(p, true);
  }
  return s;
}

// Close the tab and come back: the dirt, the points and the parts done are saved 2 s after the spray stops and when
// the page is hidden, and put back before the first frame. A save from another atlas layout is dropped. Each level
// keeps its own save, and saves only its own wash, wherever the table has gone since. A level tried with soap of another
// kind than its own (?soap, ?soap=each) keeps a save apart from the level's own (rig.saveKey).
const savers = new Map(
  rigs.map((r) => [
    r,
    new SaveScheduler(async () => {
      if (r === rig && finale.active) return;
      const s = r === rig ? { score, parts, history } : sessions.get(r);
      if (!s) return;
      // The parts done and the soap's stage as they are now, before the readbacks.
      const done = s.parts.doneParts;
      const soapSave = r.soap?.save();
      const { data, washTime } = await r.mask.exportState();
      const soapState = (await soapSave) ?? undefined;
      await r.store.save(r.saveKey, { layout: r.ready.layout, mask: data, washTime, score: s.score.state, done, history: s.history.samples, soap: soapState });
    }),
  ]),
);
let saver = savers.get(rig)!;
let store = rig.store;
let SAVE_KEY = rig.saveKey;
let layout = ready.layout;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saver.hidden();
});
// The dirt lives only in GPU memory. If the browser drops the WebGL context (a GPU reset, too many WebGL pages at once),
// it's gone and the levels show clean: no saves from then on, and once the context is back the page reloads, so each
// level comes back from its last save.
renderer.domElement.addEventListener('webglcontextlost', () => savers.forEach((s) => void s.stop()));
renderer.domElement.addEventListener('webglcontextrestored', () => location.reload());

/** Puts every level as the player left it (rig.ts: restoreRig), then picks up the wash of the one at the table. */
async function restoreLevels(): Promise<void> {
  await Promise.all(
    rigs.map(async (r) => {
      // A level done before stands clean on the shelf; at the table, where the page opened on it, it starts afresh.
      const atTable = hub.mode === 'play' && r === rig;
      const saved = await restoreRig(r, !atTable && best.get(r.level.id) > 0).catch(() => null);
      sessions.set(r, newSession(r, saved));
    }),
  );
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
  parts = newParts(rig);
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

/** Dev server only: puts the helpers of the level at the table on window.__game (see the end of this file). */
let devHelpers: (() => void) | null = null;
/** Keeps the wash of the level at the table, to pick up when it comes back. */
function stashSession(): void {
  sessions.set(rig, { parts, score, glow, history, percent, lastReading });
}
/** Picks up the wash of the level at the table, and shows it on the HUD. */
function loadSession(): void {
  const s = sessions.get(rig);
  if (s) ({ parts, score, glow, history, percent, lastReading } = s);
  measureClock = 0;
  hud.setParts(PARTS);
  for (const p of PARTS) if (parts.done(p.id)) hud.tickPart(p.id);
  hud.setPercent(parts.allDone ? 100 : Math.min(99, percent));
}
/**
 * Gives the table to level r: the washing, the water, the HUD and the camera follow it from now on. It is all built and
 * compiled already, so this costs a frame nothing.
 */
function useRig(r: LevelRig): void {
  if (r === rig) return;
  stashSession();
  rig = r;
  fitRig();
  loadSession();
}
/** Points everything the game works with at the level at the table. */
function fitRig(): void {
  ({ level, diorama, dirt, ready, mask, soap, turntable, sparkleSpots, spotBlocks, store } = rig);
  PARTS = diorama.parts;
  LIFT = rig.lift;
  footing = diorama.footing;
  walk = diorama.walk;
  proxies = diorama.proxies;
  blockPart = ready.blockPart;
  SAVE_KEY = rig.saveKey;
  layout = ready.layout;
  saver = savers.get(rig)!;
  look.copy(diorama.view.look);
  camAzim = diorama.view.azim;
  controls.enabled = !walk;
  sun.target.position.set(0, 0.25 + LIFT, 0);
  sun.target.updateMatrixWorld();
  edgeBlur.target = diorama.focus;
  turntable.add(sparkles.points);
  if (soapFx) {
    turntable.add(soapFx.bubbles.points);
    soapFx.badge.el.style.display = soap ? '' : 'none';
    if (soap) soapFx.setStep(soap.step);
  }
  splash.group.visible = false;
  splash = walkSplashes.get(rig) ?? tableSplash;
  splash.group.visible = true;
  splash.tableTop = LIFT + TABLE.H;
  stream.setScale(walk ? walk.splash : 1);
  pickNozzle(NOZZLES[tool.id]);
  setWaterLook(waterLook);
  hud.setName(level.title);
  hud.setViewKeys(walk ? walk.keys : TURNTABLE_KEYS);
  if (import.meta.env.DEV) devHelpers?.();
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
/** A click on the shelf: that level's figurine flies to the table, on this same page; one not built yet shivers. */
function clickShelf(i: number | null): void {
  if (i === null || hub.mode !== 'shelf') return;
  const spot = spots[i];
  const r = rigAt(i);
  if (spot.kind === 'soon') {
    shelf.wiggle(i);
    hud.showHint(soonHint(spot));
  } else if (r && !warmup.ready) {
    // Its flight isn't ready to draw yet (src/shelf/warm.ts): it takes off as soon as it is.
    warmup.hold(() => clickShelf(i), waitCue);
  } else if (r) {
    firstPick.done();
    hints.picked();
    useRig(r);
    controls.spin = 0;
    controls.spinVel = 0;
    controls.dist = diorama.view.dist;
    controls.elev = diorama.view.elev;
    hoverShelf(null);
    hud.setShelf(true);
    // A level done before comes off the shelf with its dirt back on. Either way the HUD has the level's parts and
    // percent by the time it lands.
    r.again = r.finished;
    if (r.finished) freshLevel();
    else readPercent();
    r.finished = false;
    hub.play();
  }
  wake();
}
/** Back to the shelf: from the end card (the clean diorama, its stars onto the plaque) or mid-wash (saved first). */
function goShelf(): void {
  if (hub.mode !== 'play') return;
  if (!warmup.ready) {
    warmup.hold(goShelf, waitCue);
    return;
  }
  if (finale.active) {
    if (!cardShown) return;
    const from = best.get(level.id);
    best.record(level.id, stars);
    landing = { spot: spotOf(rig), stars: best.get(level.id), from };
    finale.reset();
    compareX = 0.5;
    cardShown = false;
    hud.showCompare(null);
    hud.showCard(null);
    rig.finished = true;
  } else if (rig.again && mask.washTime === 0) {
    // Taken down to wash again and never touched by the water: it goes back as clean as it came, once it stands on its
    // plank (small there; at the table the change would jump out).
    cleanOnLanding = rig;
  } else {
    saver.hidden();
  }
  rig.again = false;
  input.cancel();
  scripted = false;
  hud.setShelf(true);
  // The table turns back the short way to the figurine's own turn on the shelf.
  controls.spin = nearTurn(controls.spin, shelf.pose(spotOf(rig), 1).yaw);
  controls.spinVel = 0;
  // He lets go of the lens and the keys: on the shelf they do nothing. The camera eases out from behind him onto the
  // flight's path.
  if (walk) {
    blend.start(camera, BLEND.leave);
    walk.release(camera);
    lensFov = camera.fov;
  }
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
    // A walked level: the flight ends on the table's view, and the camera glides down behind him.
    if (walk) {
      blend.start(camera, BLEND.arrive);
      walk.setup(camera, renderer.domElement);
      lensFov = camera.fov;
    }
    hud.setShelf(false);
    readPercent();
    return;
  }
  if (cleanOnLanding) {
    showDone(cleanOnLanding);
    cleanOnLanding = null;
  }
  if (!landing) return;
  const { spot, stars: now, from } = landing;
  shelf.setStars(spot, now, now > from);
  // Each new star chimes as it pops in, one step up the scale.
  for (let s = from; s < now; s++) chimes.play(2 * s, 0.25 + (s - from) * 0.18);
  landing = null;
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
  const shelfShows = shelfOpacity(hub.mode, hub.progress);
  shelf.setOpacity(shelfShows);
  // The world round the table cuts over in flight while nothing of the shelf shows: the level's own once the shelf has
  // faded out behind the flight to the table, the shelf's by the window as the shelf starts to show on the way back.
  // `level` is the level in flight, to the table or from it.
  if (hub.flying || arrived) applyLook(shelfShows > 0 ? null : level);
  world.update(dt);
  shelf.update(dt);
  placeTurntables();
  if (arrived) arrive(arrived);
  time.value += dt;
  // At the table a walked level's camera follows him; on the shelf and in flight, the flight's path. Between the two
  // the camera blends over, so it never cuts.
  if (walk && hub.mode === 'play') walk.update(dt, camera);
  else placeCamera();
  blend.apply(camera, lensFov, dt);
  lensChanged();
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
  const hovered = hoverSpot === null ? null : spots[hoverSpot];
  const card = onShelf && hovered ? hoverCard(hovered, best.get(hovered.id), rigAt(hoverSpot!)?.finished ?? false) : null;
  const at = (i: number) => {
    const p = onScreen(shelf.anchor(i, hintAt), camera);
    return p.ahead ? { x: p.x, y: p.y } : null;
  };
  menu.showCard(card, card && hoverSpot !== null ? at(hoverSpot) : null);
  menu.pointAt(onShelf && firstPick.pending && !card && firstSpot >= 0 ? at(firstSpot) : null);
  const { spot, amount } = shelf.glow;
  if (spot !== glowing) {
    glowing = spot;
    const lit: THREE.Object3D[] = [];
    if (spot !== null) rigAt(spot)?.turntable.traverse((o) => (o as THREE.Mesh).isMesh && lit.push(o));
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
    flight: hub.flying || blend.active,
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
  if (framesDrawn === 0) {
    startup.drawn = performance.now();
    loading.hide();
  }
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
// Everything a flight can show is drawn once before any flight (src/shelf/warm.ts), every world it can cut to too, the
// shelf's and each level's (levels may share one). The first frame waits only for its own shaders; the rest build while
// the shelf shows, and a flight asked for meanwhile waits on the ground.
const flightWorlds = new Map<object, Level | null>();
for (const l of [null, ...rigs.map((r) => r.level)]) {
  const b = world.prepare(l);
  if (!flightWorlds.has(b)) flightWorlds.set(b, l);
}
const warmup = new FlightWarmup({
  renderer,
  scene,
  camera,
  target: composer.inputBuffer,
  rigs,
  shelf,
  shelfOpacity: () => shelfOpacity(hub.mode, hub.progress),
  worlds: { put: [...flightWorlds.values()].map((l) => () => applyLook(l)), back: () => applyLook(hub.mode === 'play' ? level : null) },
  nextFrame: (cb) => requestAnimationFrame(cb),
  idle: () => !hub.flying,
});
const waitCue = { show: () => hud.showHint(WAIT_HINT), hide: () => hud.hideHint(WAIT_HINT) };
// The loading screen goes at the first frame (src/shelf/loading.ts); the rest of the warm-up starts once it has gone.
const loading = new LoadingScreen();
// The first frame waits for the saved levels to come back, and for its shaders.
fitRig();
void Promise.race([restoreLevels(), new Promise<void>((r) => setTimeout(r, 3500))])
  .catch(() => {})
  .then(() => {
    for (const r of rigs) if (!sessions.has(r)) sessions.set(r, newSession(r, null));
    loadSession();
    if (hub.mode === 'play') {
      walk?.setup(camera, renderer.domElement);
      lensFov = camera.fov;
    }
    placeTurntables();
    startup.warming = performance.now();
    return warmup.first();
  })
  .catch(() => {})
  .finally(() => {
    // On the shelf the parts are read once the level takes off for the table.
    if (hub.mode === 'play') readPercent();
    playing = true;
    startup.started = performance.now();
    loop.start();
    void loading.gone
      .then(() => warmup.rest())
      .catch((e) => console.error('The warm-up failed:', e))
      .then(() => {
        startup.warmed = performance.now();
        wake();
      });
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
        if (soap) soapFx?.badge.drawInto(ctx, c2.height / 820);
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
      get frames() {
        return rig.frames;
      },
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
      /** Where the game is: on the shelf, at the table, or flying (t: 0 shelf … 1 table), and the level at the table. */
      get hub(): { mode: string; t: number; level: string } {
        return { mode: hub.mode, t: hub.t, level: level.id };
      },
      /** Every level's figurine: its place, whether it stands clean, how much of it shows, and where it stands now. */
      get figurines(): { id: string; spot: number; finished: boolean; fade: number; at: number[]; scale: number }[] {
        return rigs.map((r) => ({
          id: r.level.id,
          spot: spotOf(r),
          finished: r.finished,
          fade: r.fade.value,
          at: r.turntable.position.toArray(),
          scale: r.turntable.scale.x,
        }));
      },
      /** When the levels were built, the warm-up began, the frames could start, the first was drawn, and all was warm: ms since the page began loading. */
      get startup(): { built: number; warming: number; warmed: number; started: number; drawn: number; levels: number } {
        return { ...startup, levels: rigs.length };
      },
      /** The warm-up's steps (src/shelf/warm.ts): the shaders each started building, when they were ready and drawn. */
      get warmup(): { ready: boolean; holding: boolean; steps: object[] } {
        return { ready: warmup.ready, holding: warmup.holding, steps: warmup.steps.map((s) => ({ ...s })) };
      },
      /** With ?cold: the number this load's shaders were salted with, and how many came out salted or plain. */
      get cold(): { salt: number; salted: number; plain: number } | null {
        return cold && { ...cold };
      },
      /** Materials two figurines share: each must fade on its own, so there should be none. */
      sharedMaterials: () => sharedMaterials(rigs),
      /** The scene, the renderer and every level's rig, to look into from the console. */
      get debug(): { scene: THREE.Scene; renderer: THREE.WebGLRenderer; rigs: LevelRig[] } {
        return { scene, renderer, rigs };
      },
      /**
       * Runs n frames of dt seconds right now, each drawn and waited for on the GPU: milliseconds each took, to find a
       * frame that stalls (a shader compiling mid-flight).
       */
      timeFrames(n = 120, dt = 1 / 60): number[] {
        const gl = renderer.getContext();
        const px = new Uint8Array(4);
        const out: number[] = [];
        for (let i = 0; i < n; i++) {
          const t0 = performance.now();
          tick(dt);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          out.push(performance.now() - t0);
        }
        return out;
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
        const box = rig.box?.atlas;
        if (!box) return [];
        const out = box.patches.map((p) => ({ frame: rig.frames[p.frame].name, axis: p.axis, counted: 0, dirty: 0 }));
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
      for (const s of splashes) s.setLook(l.splash);
      return l;
    },
  });
  Object.assign(game, { hints: hints.dev });
  // A helper may change the picture: every call wakes the frame loop, as the player's input does.
  const wakeful = (o: object): object => {
    for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(o))) {
      const fn: unknown = d.value;
      if (typeof fn !== 'function') continue;
      Object.defineProperty(o, key, {
        ...d,
        value(this: unknown, ...args: unknown[]) {
          const out: unknown = (fn as (...a: unknown[]) => unknown).apply(this, args);
          wake();
          return out;
        },
      });
    }
    return o;
  };
  wakeful(game);
  // The level at the table adds its own (Diorama.dev); another level at the table brings its own instead.
  let levelKeys: string[] = [];
  devHelpers = () => {
    for (const k of levelKeys) delete (game as Record<string, unknown>)[k];
    const devKit: DevKit = { mask, uv: (frame, p, n) => ready.uvAt(frame, p, n), aimAtWorld };
    const own = wakeful(diorama.dev?.(devKit) ?? {});
    // A two-stage wash (soap/): its step, the foam at a point (as maskAt), and the stage's parts all done at once (the
    // next reading ticks them off).
    const s = soap;
    if (s) {
      Object.assign(
        own,
        wakeful({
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
        }),
      );
    }
    levelKeys = Object.keys(own);
    Object.assign(game, own);
  };
  devHelpers();
}
