import type * as THREE from 'three';

/**
 * Draws the sun's shadow map only when a shadow could have changed, instead of every frame. The map holds every
 * caster in the scene (on the wall level about 860 thousand triangles, ~40% of a frame's), and most frames move none
 * of them: the water, the splash, the sparkles and the glow cast no shadow. Measured 2026-12-09 at 2560×1600 on an
 * Apple M4: 25.0 ms a frame with the map drawn every frame, 22.8 ms without.
 *
 * It redraws the map when a caster moves, appears or hides (the table turning or flying to the shelf, the walker, the
 * pig's shake): their world matrices and visibility are compared with the last frame's. Change no matrix shows has
 * to be told: `washing` (the spray or the finale changing the dirt, which shrinks or regrows the moss tufts) redraws
 * every other frame and once more when it stops, `refresh()` once. Nothing else changes a shadow today: the sun
 * stands still, no caster is cut out by a texture (no alphaTest), and the pig's jelly dents and the shelf's fade stay
 * out of the shadow pass. A caster that will change shape some other way (instance matrices, morph targets, a vertex
 * shader its customDepthMaterial runs too) must call refresh() each time.
 */
export class ShadowCache {
  private casters: THREE.Object3D[] = [];
  private matrices = new Float64Array(0);
  private washed = false;
  private skip = false;
  private pending = true;

  constructor(private readonly renderer: { shadowMap: { autoUpdate: boolean; needsUpdate: boolean } }) {
    renderer.shadowMap.autoUpdate = false;
  }

  /** Draws the map with the next frame: the dirt was laid down afresh or put back from a save (the moss tufts regrow). */
  refresh(): void {
    this.pending = true;
  }

  /** Once a frame, after everything has moved and before it is drawn. */
  update(scene: THREE.Object3D, washing: boolean): void {
    scene.updateMatrixWorld();
    let redraw = this.watch(scene) || this.pending;
    if (washing) {
      this.skip = !this.skip;
      if (!this.skip) redraw = true;
    } else if (this.washed) {
      redraw = true;
      this.skip = false;
    }
    this.washed = washing;
    this.pending = false;
    if (redraw) this.renderer.shadowMap.needsUpdate = true;
  }

  /** Whether any shadow caster moved, appeared or hid since the last call. */
  private watch(scene: THREE.Object3D): boolean {
    const now: THREE.Object3D[] = [];
    scene.traverseVisible((o) => {
      const drawn = o as THREE.Object3D & { isMesh?: boolean; isLine?: boolean; isPoints?: boolean };
      if (o.castShadow && (drawn.isMesh || drawn.isLine || drawn.isPoints)) now.push(o);
    });
    let changed = now.length !== this.casters.length || now.some((o, i) => o !== this.casters[i]);
    if (changed) this.matrices = new Float64Array(now.length * 16);
    now.forEach((o, i) => {
      const e = o.matrixWorld.elements;
      for (let k = 0; k < 16; k++) {
        if (this.matrices[i * 16 + k] !== e[k]) {
          this.matrices[i * 16 + k] = e[k];
          changed = true;
        }
      }
    });
    this.casters = now;
    return changed;
  }
}
