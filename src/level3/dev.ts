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

function resize(): void {
  const w = fixed?.w ?? window.innerWidth;
  const h = fixed?.h ?? window.innerHeight;
  renderer.setSize(w, h, !fixed);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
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

const walker = new Walker({ hits: c.hits, solid: c.solid, edge: COTTAGE.edge }, COTTAGE.start);
walker.heading = COTTAGE.startYaw;
const cam = new FollowCam({ yaw: COTTAGE.startYaw, pitch: deg(20), dist: 0.42 });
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
renderer.domElement.addEventListener('pointermove', (e) => {
  const r = renderer.domElement.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  pointerIn = true;
});
renderer.domElement.addEventListener('pointerleave', () => (pointerIn = false));
const raycaster = new THREE.Raycaster();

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

function pose(): void {
  const p = gait.pose();
  figure.position.set(walker.pos.x, walker.pos.y + p.lift, walker.pos.z);
  figure.rotation.set(p.lean, walker.heading, p.roll);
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
  pose();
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
  },
});
