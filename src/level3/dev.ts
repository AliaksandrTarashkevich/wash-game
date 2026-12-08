import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BrightnessContrastEffect,
  EffectComposer,
  EffectPass,
  HueSaturationEffect,
  RenderPass,
  SMAAEffect,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { COTTAGE, loadCottage, modelName } from './cottage';
import { Walker } from './walker';
import { FollowCam, walkDir } from './followCam';
import { WalkControls } from './walkControls';
import { Gait } from './gait';
import { buildLance, WALK_NOZZLES } from './lance';
import { lobTo, type Lob } from './lob';
import { Stream } from '../water/stream';
import { MiniSplash } from '../water/miniSplash';
import { softDotTexture } from '../textures';
import { SprayInput } from '../spray/input';
import { capture } from '../controls';
import type { Nozzle } from '../spray/nozzles';

// A page to try walking the cottage before it becomes level 3: /cottage.html. ?size=WxH renders a fixed size.
const deg = THREE.MathUtils.degToRad;
const params = new URLSearchParams(location.search);
const sizeParam = params.get('size')?.match(/^(\d+)x(\d+)$/);
const fixed = sizeParam ? { w: Number(sizeParam[1]), h: Number(sizeParam[2]) } : null;

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.setPixelRatio(fixed ? 1 : Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.35;
// The cream-to-peach backdrop of the concepts, all round: the camera looks every way from inside the garden.
const sky = document.createElement('canvas');
sky.width = 2;
sky.height = 256;
const sg = sky.getContext('2d')!;
const grad = sg.createLinearGradient(0, 0, 0, 256);
grad.addColorStop(0, '#fbeedd');
grad.addColorStop(0.55, '#f6dcc2');
grad.addColorStop(1, '#eebc98');
sg.fillStyle = grad;
sg.fillRect(0, 0, 2, 256);
const skyTex = new THREE.CanvasTexture(sky);
skyTex.colorSpace = THREE.SRGBColorSpace;
scene.background = skyTex;

const camera = new THREE.PerspectiveCamera(40, 1, 0.005, 30);

// Light as on level 1: a warm low sun from the front left, a soft sky fill, a warm rim from behind.
const sun = new THREE.DirectionalLight('#ffc48a', 4.4);
sun.position.set(-2.6, 3.0, 2.3);
sun.target.position.set(0, 0.25, 0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera;
sc.left = -1.2;
sc.right = 1.2;
sc.top = 1.2;
sc.bottom = -1.2;
sc.near = 1;
sc.far = 8;
sun.shadow.bias = -0.0003;
sun.shadow.normalBias = 0.006;
sun.shadow.radius = 4;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight('#ffe9d2', '#8a6a4a', 1.2));
const rim = new THREE.DirectionalLight('#ff9e5c', 1.8);
rim.position.set(2.4, 1.7, -2.2);
scene.add(rim);

const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
composer.addPass(new RenderPass(scene, camera));
const ao = new N8AOPostPass(scene, camera, 1, 1);
ao.configuration.aoRadius = 0.04;
ao.configuration.distanceFalloff = 1.0;
ao.configuration.intensity = 2.2;
ao.configuration.color = new THREE.Color('#3a1c0c');
ao.configuration.gammaCorrection = false;
ao.configuration.halfRes = true;
ao.setQualityMode('High');
composer.addPass(ao);
composer.addPass(
  new EffectPass(
    camera,
    new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }),
    new HueSaturationEffect({ saturation: 0.1 }),
    new BrightnessContrastEffect({ contrast: 0.06 }),
    new VignetteEffect({ offset: 0.32, darkness: 0.22 }),
  ),
);
composer.addPass(new EffectPass(camera, new SMAAEffect()));

/** Pixels per metre at 1 m from the camera: sizes the mist. */
let mistScale = 512;
function resize(): void {
  const w = fixed?.w ?? window.innerWidth;
  const h = fixed?.h ?? window.innerHeight;
  renderer.setSize(w, h, !fixed);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  mistScale = renderer.getDrawingBufferSize(new THREE.Vector2()).y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
}
resize();
window.addEventListener('resize', resize);

const tip = document.querySelector<HTMLElement>('.aim')!;
const c = await loadCottage();
scene.add(c.root);
const figure = new THREE.Group();
figure.rotation.order = 'YXZ';
figure.add(c.cleaner);
scene.add(figure);
// The lance in his right hand (he faces +z, so his right is -x), at the height of his hands.
const lance = buildLance();
lance.group.position.set(-0.024, 0.047, 0.012);
figure.add(lance.group);
/** The way he faces: where he walks, or where his water goes while he sprays. */
let faceYaw = COTTAGE.startYaw;

const walker = new Walker({ hits: c.hits, solid: c.solid, edge: COTTAGE.edge }, COTTAGE.start);
walker.heading = COTTAGE.startYaw;
const cam = new FollowCam({ yaw: COTTAGE.startYaw, pitch: deg(20), dist: 0.42, floor: COTTAGE.tableY });
const controls = new WalkControls(renderer.domElement);
const gait = new Gait();

// Where the stream would land under the cursor, and what it is: a ring on the surface and the part's name.
const ring = new THREE.Mesh(
  new THREE.RingGeometry(0.005, 0.008, 32),
  new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthTest: false, toneMapped: false }),
);
ring.renderOrder = 10;
ring.visible = false;
scene.add(ring);
const pointer = new THREE.Vector2(0, 0);
let pointerIn = false;
const canvas = renderer.domElement;
function setPointer(e: PointerEvent): void {
  const r = canvas.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  pointerIn = true;
}
// Spray as on the turntable: a click toggles it, a held press or held Space sprays while held.
const input = new SprayInput();
let scripted = false;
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
canvas.addEventListener('pointerleave', () => (pointerIn = false));
window.addEventListener('blur', () => input.cancel());
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) input.keyDown();
  }
  if (e.key === '1') pick(WALK_NOZZLES.jet0);
  if (e.key === '2') pick(WALK_NOZZLES.fan25);
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') input.keyUp();
});
const raycaster = new THREE.Raycaster();

const stream = new Stream();
scene.add(stream.mesh);
// The wall's splash, a third the size: drops and mist to match a cleaner a hand tall.
const splash = new MiniSplash(softDotTexture(), 0.3);
splash.tableTop = COTTAGE.tableY;
scene.add(splash.group);
let tool: Nozzle = WALK_NOZZLES.fan25;
function pick(n: Nozzle): void {
  tool = n;
  stream.setNozzle(n);
}
pick(tool);
const nozzle = new THREE.Vector3();
const flyOff = new THREE.Vector3();
const incoming = new THREE.Vector3();
let lob: Lob | null = null;

/** The stream from his lance to the spot under the cursor, lobbed when it has to; splashes where it lands. */
function spray(dt: number): void {
  const on = (input.active && pointerIn) || scripted;
  splash.setPointScale(mistScale);
  if (!on && !stream.visible) {
    lob = null;
    splash.update(dt, null);
    return;
  }
  const aim = aimAt(pointer);
  lance.tip.getWorldPosition(nozzle);
  lob = aim ? lobTo(c.hits, nozzle, aim) : null;
  const open = !lob?.hit;
  const target = lob ? lob.p2 : flyOff.copy(raycaster.ray.direction).multiplyScalar(2).add(raycaster.ray.origin);
  stream.update(dt, nozzle, target, on, open, lob?.p1);
  const landing = stream.connected && !open;
  const reach = tool.spot.round ? tool.spot.w / 2 : tool.spot.h / 2;
  splash.update(dt, landing && lob?.hit ? { point: lob.p2, normal: lob.hit.normal, incoming: stream.incoming(incoming), reach } : null);
}

function aimAt(ndc: THREE.Vector2) {
  raycaster.setFromCamera(ndc, camera);
  return c.hits.raycast(raycaster.ray);
}

function updateAim(): void {
  const hit = pointerIn ? aimAt(pointer) : null;
  ring.visible = Boolean(hit);
  if (!hit) {
    tip.textContent = '';
    return;
  }
  const n = hit.front ? hit.normal : hit.normal.clone().negate();
  ring.position.copy(hit.point).addScaledVector(n, 0.001);
  ring.lookAt(hit.point.clone().add(n));
  tip.textContent = hit.key ? (c.parts.get(hit.key)?.label ?? hit.key) : modelName(c.meshes[hit.source]);
}

function pose(dt: number): void {
  const p = gait.pose();
  // While he sprays he faces his water, so he can walk sideways along a wall washing it.
  let want = faceYaw;
  if (lob) want = Math.atan2(lob.p1.x - walker.pos.x, lob.p1.z - walker.pos.z);
  else if (walker.vel.lengthSq() > 1e-4) want = walker.heading;
  faceYaw += Math.atan2(Math.sin(want - faceYaw), Math.cos(want - faceYaw)) * (1 - Math.exp(-12 * dt));
  figure.position.set(walker.pos.x, walker.pos.y + p.lift, walker.pos.z);
  figure.rotation.set(p.lean, faceYaw, p.roll);
  figure.updateMatrixWorld(true);
  // The lance points along the water's first stretch.
  if (lob) lance.group.lookAt(lob.p1);
  else lance.group.rotation.set(0.5, 0, 0);
  // With the camera pressed into his back, he would fill the screen from inside: hide him instead.
  figure.visible = !cam.tooClose;
}

function step(dt: number, fwd = controls.fwd, side = controls.side): void {
  const look = controls.take(dt);
  cam.yaw += look.yaw;
  cam.pitch += look.pitch;
  cam.dist *= look.zoom;
  const [wx, wz] = walkDir(cam.yaw, fwd, side);
  walker.update(dt, wx, wz);
  gait.update(dt, walker.vel.length());
  cam.update(dt, walker.pos, c.hits, c.solid);
  camera.position.copy(cam.position);
  camera.lookAt(cam.target);
  camera.updateMatrixWorld();
  pose(dt);
  spray(dt);
}

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  step(dt);
  updateAim();
  composer.render(dt);
  requestAnimationFrame(frame);
}
step(0);
requestAnimationFrame(frame);

/** Saves the current frame to media/007-wash-game/<dir>/ through the dev server. */
async function shot(name: string, dir = 'cottage-level'): Promise<string> {
  composer.render(0);
  const data = renderer.domElement.toDataURL('image/png');
  const res = await fetch('/__shot', { method: 'POST', body: JSON.stringify({ name, data, dir }) });
  return res.text();
}

// For scripted checks in the browser: walk without keys, look at things, save frames.
Object.assign(window, {
  __walk: {
    cottage: c,
    walker,
    cam,
    camera,
    /** n frames of 1/60 s with the stick held (fwd W+/S-, side D+/A-), then one render. */
    walk(n: number, fwd: number, side: number) {
      for (let i = 0; i < n; i++) step(1 / 60, fwd, side);
      composer.render(1 / 60);
      return { x: walker.pos.x, y: walker.pos.y, z: walker.pos.z, heading: walker.heading };
    },
    /** What the cursor would point at, at normalised screen coordinates (-1..1). */
    aim(x: number, y: number) {
      const hit = aimAt(new THREE.Vector2(x, y));
      return hit && { key: hit.key, name: modelName(c.meshes[hit.source]), point: hit.point.toArray(), distance: hit.distance };
    },
    shot,
    /** Spray at normalised screen coordinates without the mouse (null stops). */
    spray(x: number | null, y = 0) {
      scripted = x !== null;
      if (x !== null) pointer.set(x, y);
      return lob && { lift: lob.lift, key: lob.hit?.key ?? null, p2: lob.p2.toArray() };
    },
  },
});
