import type * as THREE from 'three';
import type { LevelRig } from './rig';

/**
 * Readies the GPU at load for everything a flight can show, so nothing is drawn for the first time mid-flight: a texture
 * to upload, a mesh to send or a shader to build would freeze that frame (a fifth of a second, opening at a level and
 * flying back to the shelf for the first time). Draws the scene once into `target`, the buffer the game draws into (its
 * shaders differ from the screen's): every figurine whole and the shelf shown, none left out for being off screen, the
 * shadows too. Then it starts compiling the shaders of every figurine dithering (they dissolve with the shelf), which
 * the GPU driver finishes in the background. All within this call, so no frame shows the scene as it is drawn here.
 *
 * Other worlds a level brings (a look's base and backdrop) warm the same way if they are in the scene, shown or not,
 * when this runs: compile() builds the shaders of hidden things too; the draw sends what is shown.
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
  for (const r of rigs) r.fade.set(1);
  shelf.setOpacity(1);
  renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);
  for (const r of rigs) r.fade.set(0.5);
  renderer.compile(scene, camera);
  rigs.forEach((r, i) => r.fade.set(fades[i]));
  shelf.setOpacity(shelfOpacity);
  for (const o of culled) o.frustumCulled = true;
  renderer.setRenderTarget(drawingTo);
  renderer.shadowMap.needsUpdate = true;
}
