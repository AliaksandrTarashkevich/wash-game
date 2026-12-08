import type * as THREE from 'three';
import { BloomEffect } from 'postprocessing';

/**
 * Bloom that switches off without rebuilding its effect pass (which would recompile the shader mid-game): while off
 * it skips its glow passes and adds nothing. It keeps its buffers sized, so it comes back at any resolution.
 */
export class SwitchableBloom extends BloomEffect {
  private on = true;
  private readonly strength: number;

  constructor(options?: ConstructorParameters<typeof BloomEffect>[0]) {
    super(options);
    this.strength = this.intensity;
  }

  get active(): boolean {
    return this.on;
  }

  set active(on: boolean) {
    this.on = on;
    this.intensity = on ? this.strength : 0;
  }

  override update(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget, deltaTime?: number): void {
    if (this.on) super.update(renderer, inputBuffer, deltaTime);
  }
}
