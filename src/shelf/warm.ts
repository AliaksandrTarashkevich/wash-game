import type * as THREE from 'three';
import type { LevelRig } from './rig';

/**
 * Readies the GPU at load for everything a flight can show, so nothing is drawn for the first time mid-flight: a texture
 * to upload, a mesh to send or a shader to build would freeze that frame (a fifth of a second, opening at a level and
 * flying back to the shelf for the first time). Draws the scene twice into `target`, the buffer the game draws into (its
 * shaders differ from the screen's), none of it left out for being off screen, the shadows too: every figurine and the
 * shelf whole, then dithering as they dissolve with the shelf. Drawn, not only compiled: the GPU driver readies some of
 * a shader only at its first draw. Before any draw it starts compiling every shader the draws need, and those of
 * whatever is hidden for now, so they build side by side. All within this call, so no frame shows the scene as it is
 * drawn here.
 *
 * First it draws each world a flight can cut to (`worlds`: the shelf's and every level's, its backdrop and its
 * background), on its own: the figurines' shaders are the same in every world. Then it puts back the world that stood.
 */
/** The worlds a flight can cut to: `put` puts up each in turn, `back` the one that stood. */
export interface Worlds {
  put: readonly (() => void)[];
  back(): void;
}

export function warmFlights(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  target: THREE.WebGLRenderTarget,
  rigs: readonly LevelRig[],
  shelf: { setOpacity(o: number): void },
  shelfOpacity: number,
  worlds: Worlds = { put: [], back: () => {} },
): void {
  const fades = rigs.map((r) => r.fade.value);
  // Nothing is left out for being off screen; a world put up meanwhile brings its own, so each draw looks again.
  const culled = new Set<THREE.Object3D>();
  const draw = () => {
    scene.traverse((o) => {
      if (!o.frustumCulled) return;
      culled.add(o);
      o.frustumCulled = false;
    });
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
  };
  const show = (amount: number) => {
    for (const r of rigs) r.fade.set(amount);
    shelf.setOpacity(amount);
  };
  const states = [
    ...worlds.put.map((put) => () => {
      put();
      show(0);
    }),
    () => {
      worlds.back();
      show(1);
    },
    () => show(0.5),
  ];
  const drawingTo = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  // Every shader of every state starts compiling first, hidden things' too: the GPU driver builds them side by side,
  // and the draws then wait for them all at once, not one after another.
  for (const state of states) {
    state();
    renderer.compile(scene, camera);
  }
  for (const state of states) {
    state();
    draw();
  }
  rigs.forEach((r, i) => r.fade.set(fades[i]));
  shelf.setOpacity(shelfOpacity);
  for (const o of culled) o.frustumCulled = true;
  renderer.setRenderTarget(drawingTo);
  renderer.shadowMap.needsUpdate = true;
}
