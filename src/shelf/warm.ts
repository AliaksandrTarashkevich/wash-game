import type * as THREE from 'three';
import type { LevelRig } from './rig';

/**
 * Readies the GPU at load for everything a flight can show, so nothing is drawn for the first time mid-flight: a texture
 * to upload, a mesh to send or a shader to build would freeze that frame (a fifth of a second, opening at a level and
 * flying back to the shelf for the first time). Draws the scene twice into `target`, the buffer the game draws into (its
 * shaders differ from the screen's), none of it left out for being off screen, the shadows too: every figurine and the
 * shelf whole, then dithering as they dissolve with the shelf. Drawn, not only compiled: the GPU driver readies some of
 * a shader only at its first draw. After each draw it compiles the shaders of whatever is hidden for now. All within
 * this call, so no frame shows the scene as it is drawn here.
 *
 * Other worlds a level brings (a look's base and backdrop) warm the same way if they are in the scene, shown or not,
 * when this runs: the draws send what is shown, compile() readies the shaders of the rest.
 */
export function warmFlights(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  target: THREE.WebGLRenderTarget,
  rigs: readonly LevelRig[],
  shelf: { setOpacity(o: number): void },
  shelfOpacity: number,
): void {
  const fades = rigs.map((r) => r.fade.value);
  const culled: THREE.Object3D[] = [];
  scene.traverse((o) => {
    if (!o.frustumCulled) return;
    culled.push(o);
    o.frustumCulled = false;
  });
  const drawingTo = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  for (const amount of [1, 0.5]) {
    for (const r of rigs) r.fade.set(amount);
    shelf.setOpacity(amount);
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    renderer.compile(scene, camera);
  }
  rigs.forEach((r, i) => r.fade.set(fades[i]));
  shelf.setOpacity(shelfOpacity);
  for (const o of culled) o.frustumCulled = true;
  renderer.setRenderTarget(drawingTo);
  renderer.shadowMap.needsUpdate = true;
}
