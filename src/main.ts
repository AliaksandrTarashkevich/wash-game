import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BrightnessContrastEffect,
  HueSaturationEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { backdropTexture, contactShadowTexture, mossMaskTexture, muralTexture, softDotTexture } from './textures';
import { buildWall, WALL, wallHeight } from './wall';
import { buildBench, buildGrass, buildIvy, buildLamp, buildMoss, buildPlants, buildTurntable, TABLE } from './props';
import { DirtMask, type SprayStamp } from './dirt/mask';
import { StrokeTracker } from './dirt/stamp';
import { SprayInput } from './spray/input';
import { aim, propProxies, wallProxies, type Hit } from './spray/aim';
import { Stream } from './water/stream';
import { Splash } from './water/splash';
import { capture, TurntableControls } from './controls';
import { muteWhenAway, WaterSound } from './audio';
import { Hud } from './hud';
import { CleanMeter } from './progress';
import { qualityLadder, QualityGovernor, type Quality } from './perf';
import { EdgeBlur } from './edgeBlur';
import { SwitchableBloom } from './bloom';

// Look test for level 1: the grimy brick wall on its turntable, mid-wash. Not the game yet.
// ?shot renders a fixed 1536×1024 frame for screenshots; ?size=WxH renders any fixed size (for benchmarks).
const params = new URLSearchParams(location.search);
const sizeParam = params.get('size')?.match(/^(\d+)x(\d+)$/);
const SHOT_W = sizeParam ? Number(sizeParam[1]) : 1536;
const SHOT_H = sizeParam ? Number(sizeParam[2]) : 1024;
const fixedSize = params.has('shot') || Boolean(sizeParam);

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.setPixelRatio(fixedSize ? 1 : Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = backdropTexture();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.32;

const camera = new THREE.PerspectiveCamera(24, SHOT_W / SHOT_H, 0.05, 50);
const look = new THREE.Vector3(0, 0.36, -0.02);
const camAzim = THREE.MathUtils.degToRad(4);
// Swipe to turn, pinch to zoom (trackpad first); right-drag and wheel with a mouse; Q/E turn, W/S tilt.
const controls = new TurntableControls(renderer.domElement, { dist: 3.6, elev: THREE.MathUtils.degToRad(13) });
function placeCamera(): void {
  const { dist, elev } = controls;
  camera.position.set(
    look.x + dist * Math.cos(elev) * Math.sin(camAzim),
    look.y + dist * Math.sin(elev),
    look.z + dist * Math.cos(elev) * Math.cos(camAzim),
  );
  camera.lookAt(look);
}
placeCamera();

// Light: a warm low sun from the left, a soft fill, a warm rim from behind.
const sun = new THREE.DirectionalLight('#ffc48a', 4.4);
sun.position.set(-2.6, 3.0, 2.3);
sun.target.position.set(0, 0.25, 0);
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
scene.add(new THREE.HemisphereLight('#ffe3c8', '#c9714a', 0.6));
const rim = new THREE.DirectionalLight('#ff9e5c', 1.8);
rim.position.set(2.4, 1.7, -2.2);
scene.add(rim);

// Ground: only the shadows show, over the backdrop.
const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: '#7a3a1a', opacity: 0.18 }));
ground.receiveShadow = true;
scene.add(ground);
const blob = new THREE.Mesh(
  new THREE.PlaneGeometry(2.9, 2.9).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false }),
);
blob.position.y = 0.002;
scene.add(blob);

// The diorama.
const wallZ = -0.12;
const frontZ = wallZ + WALL.T / 2;
const turntable = buildTurntable([
  { x: 0.4, z: frontZ + 0.08, r: 0.15 },
  { x: 0.22, z: frontZ + 0.12, r: 0.08 },
  { x: 0.6, z: frontZ + 0.16, r: 0.07 },
]);
scene.add(turntable);
// The dirt on the wall's front face lives on the GPU and starts fully grimy.
const mask = new DirtMask(renderer);
mask.reset();
const time = { value: 0 };
const wall = buildWall({ mural: muralTexture(), moss: mossMaskTexture(), mask: mask.uniform, time });
wall.position.set(0, TABLE.H, wallZ);
wall.add(buildMoss(), buildIvy());
turntable.add(wall);
const bench = buildBench();
bench.position.set(-0.33, TABLE.H, frontZ + 0.13);
bench.rotation.y = 0.04;
turntable.add(bench);
const lamp = buildLamp();
lamp.position.set(-0.6, TABLE.H, frontZ + 0.07);
turntable.add(lamp);
turntable.add(
  buildGrass([
    [-0.63, frontZ + 0.03], [-0.55, frontZ + 0.1], [-0.18, frontZ + 0.02], [0.05, frontZ + 0.03], [0.7, frontZ + 0.04],
    [0.62, frontZ + 0.02], [-0.72, frontZ + 0.02], [0.32, frontZ + 0.03], [-0.45, frontZ + 0.24], [0.55, frontZ + 0.3],
  ]),
  buildPlants([
    [-0.66, frontZ + 0.06, 14], [-0.52, frontZ + 0.03, 8], [-0.2, frontZ + 0.03, 7], [0.66, frontZ + 0.05, 9], [0.12, frontZ + 0.02, 5],
  ]),
);
// What the stream can hit, as boxes in turntable space (measured while the table is unturned).
const proxies = [...wallProxies(wallZ), ...propProxies([bench, lamp])];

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
const edgeBlur = new EdgeBlur(camera, new THREE.Vector3(0, TABLE.H + wallHeight() * 0.5, frontZ));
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
const hud = new Hud('Garden wall');
function setPointer(e: PointerEvent): void {
  const r = canvas.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  hasPointer = true;
  hud.moveReticle(e.clientX, e.clientY);
}
canvas.addEventListener('pointerleave', () => hud.moveReticle(null));
// Browsers allow sound only after a gesture: the first click or key starts it.
const sound = new WaterSound();
muteWhenAway(sound, window, document);
window.addEventListener('pointerdown', () => sound.unlock());
window.addEventListener('keydown', () => sound.unlock());
// Tap timing uses the events' own timestamps. With another mouse button held, a left press or release arrives
// as a move (or as the other button's pointerup), so the hold follows e.buttons.
canvas.addEventListener('pointerdown', (e) => {
  setPointer(e);
  if (e.button !== 0) return;
  capture(canvas, e.pointerId);
  input.pointerDown(e.timeStamp);
});
canvas.addEventListener('pointermove', (e) => {
  setPointer(e);
  input.syncButtons(e.buttons, e.timeStamp);
});
canvas.addEventListener('pointerup', (e) => input.syncButtons(e.buttons, e.timeStamp));
canvas.addEventListener('pointercancel', () => input.cancel());
window.addEventListener('blur', () => input.cancel());
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space') return;
  e.preventDefault();
  if (!e.repeat) input.keyDown();
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') input.keyUp();
});

const raycaster = new THREE.Raycaster();
const toTable = new THREE.Matrix4();
const tracker = new StrokeTracker();
// The aim trails the cursor by ~30 ms, like a lance in a hand, and smooths out trackpad jitter.
const aimNdc = new THREE.Vector2();

/** Where the aim's ray lands this frame, in turntable space. */
function aimNow(): Hit {
  camera.updateMatrixWorld();
  turntable.updateMatrixWorld();
  raycaster.setFromCamera(aimNdc, camera);
  const ray = raycaster.ray.clone().applyMatrix4(toTable.copy(turntable.matrixWorld).invert());
  return aim(ray, proxies, TABLE.topR);
}

// The stream comes from a nozzle just off the lower-right corner of the screen.
const stream = new Stream();
scene.add(stream.mesh);
const splash = new Splash(softDotTexture());
scene.add(splash.group);
const NOZZLE_NDC = new THREE.Vector3(0.92, -1.08, 0.5);
const nozzle = new THREE.Vector3();
const target = new THREE.Vector3();
const hitNormal = new THREE.Vector3();
const incoming = new THREE.Vector3();

/** Moves the stream and the splashes, and returns this frame's stamp on the wall (or null). */
function spray(dt: number): SprayStamp | null {
  const on = (input.active || scripted) && hasPointer;
  splash.setPointScale(mistScale);
  if (!on && !stream.visible) {
    tracker.reset();
    splash.update(dt, null);
    sound.update({ on: false, distance: 0 });
    return null;
  }
  const hit = aimNow();
  nozzle.copy(NOZZLE_NDC).unproject(camera).sub(camera.position).normalize().multiplyScalar(1.1).add(camera.position);
  const open = hit.kind === 'none';
  if (open) {
    target.copy(raycaster.ray.direction).multiplyScalar(controls.dist + 2.5).add(raycaster.ray.origin);
  } else {
    target.copy(hit.point).applyMatrix4(turntable.matrixWorld);
    hitNormal.copy(hit.normal).transformDirection(turntable.matrixWorld);
  }
  stream.update(dt, nozzle, target, on, open);
  sound.update({ on, distance: open ? 7 : camera.position.distanceTo(target) });
  const landing = stream.connected && !open;
  splash.update(dt, landing ? { point: target, normal: hitNormal, incoming: stream.incoming(incoming) } : null);
  if (landing && hit.kind === 'wall') return tracker.next(hit.face, dt);
  tracker.reset();
  return null;
}

// How clean the wall is: measured on the GPU a few times a second, against the dirt it started with.
// A failed readback is skipped; the next one tries again.
const meter = new CleanMeter();
let percent = 0;
let measureClock = 0;
function readPercent(): void {
  mask
    .measure()
    .then((d) => {
      const p = meter.read(d);
      if (p === null) return;
      percent = p;
      hud.setPercent(percent);
    })
    .catch(() => {});
}
readPercent();
function measure(dt: number): void {
  measureClock += dt;
  if (measureClock < 0.25) return;
  measureClock = 0;
  readPercent();
}

/** One frame of the game: turn the table, aim, spray, render. */
function tick(dt: number, draw = true): void {
  controls.update(dt);
  turntable.rotation.y = controls.spin;
  time.value += dt;
  placeCamera();
  aimNdc.lerp(pointer, 1 - Math.exp(-dt / 0.03));
  mask.update(dt, spray(dt));
  hud.setSpraying(input.active || scripted);
  measure(dt);
  if (draw) composer.render(dt);
}

// Keep ~60 fps by walking down a quality ladder: the effects go first, the resolution last (see perf.ts). The HTML
// layer stays sharp either way. Fixed-size shots stay at full quality.
const ladder = qualityLadder(renderer.getPixelRatio(), window.devicePixelRatio);
const governor = new QualityGovernor(ladder);
let aoMode = 'High';
/** Puts a rung of the ladder on screen. */
function applyQuality(q: Quality): void {
  ao.enabled = q.ao !== 'off';
  const mode = q.ao === 'medium' ? 'Medium' : 'High';
  if (q.ao !== 'off' && mode !== aoMode) {
    ao.setQualityMode(mode);
    aoMode = mode;
  }
  edgeBlur.active = q.edgeBlur;
  bloom.active = q.bloom;
  if (!fixedSize && q.ratio !== renderer.getPixelRatio()) {
    renderer.setPixelRatio(q.ratio);
    resize();
  }
}
/** A rung held from the console (dev helper); null lets the governor choose. */
let heldLevel: number | null = null;
let last = performance.now();
let frames = 0;
function frame(now: number): void {
  const interval = now - last;
  const dt = Math.min(0.05, interval / 1000);
  last = now;
  if (!fixedSize && heldLevel === null) {
    const q = governor.frame(interval);
    if (q) applyQuality(q);
  }
  tick(dt);
  if (++frames === 45) (window as unknown as { __ready: boolean }).__ready = true;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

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
        hud.drawInto(ctx, c2.height / 820);
        data = c2.toDataURL('image/png');
      }
    }
    const res = await fetch('/__shot', { method: 'POST', body: JSON.stringify({ name, data, dir }) });
    return res.text();
  };

  // Dev helpers for scripted checks: aim at a point of the wall's face (meters from its lower-left corner) and spray.
  Object.assign(window, {
    __game: {
      aimAtFace(x: number, y: number): void {
        const p = new THREE.Vector3(x - WALL.W / 2, y, WALL.T / 2).applyMatrix4(wall.matrixWorld).project(camera);
        pointer.set(p.x, p.y);
        hasPointer = true;
      },
      setSpray(on: boolean): void {
        scripted = on;
      },
      /** Runs n frames of dt seconds right now, without waiting for the browser's frame clock; draws only the last. */
      step(n = 1, dt = 1 / 60): void {
        for (let i = 0; i < n; i++) tick(dt, i === n - 1);
      },
      grimeAt: (x: number, y: number) => mask.sample(x, y)[1],
      wetAt: (x: number, y: number) => mask.sample(x, y)[3],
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
      get view(): { dist: number; elev: number; spin: number } {
        return { dist: controls.dist, elev: controls.elev, spin: controls.spin };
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
      /** Holds a rung of the ladder (with ?size, only its effects); null hands the choice back to the governor. */
      setQuality(level: number | null): void {
        heldLevel = level === null ? null : THREE.MathUtils.clamp(Math.round(level), 0, ladder.levels.length - 1);
        applyQuality(ladder.levels[heldLevel ?? governor.level]);
      },
      get percent(): number {
        return percent;
      },
      measure: () => mask.measure(),
      get spraying(): boolean {
        return input.active || scripted;
      },
    },
  });
}
