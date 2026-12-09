import type * as THREE from 'three';
import { BloomEffect } from 'postprocessing';

/**
 * Bloom that fades and switches off without rebuilding its effect pass (which would recompile the shader mid-game).
 * Its glow scales with its strength (0…1, see qualityFade.ts); at 0 it skips its glow passes and adds nothing. It
 * keeps its buffers sized, so it comes back at any resolution.
 */
export class SwitchableBloom extends BloomEffect {
  private level = 1;
  private readonly full: number;

  constructor(options?: ConstructorParameters<typeof BloomEffect>[0]) {
    super(options);
    this.full = this.intensity;
  }

  /** How strong the glow is: 1 as configured, 0 off. */
  get strength(): number {
    return this.level;
  }

  set strength(s: number) {
    this.level = s;
    this.intensity = this.full * s;
  }

  get active(): boolean {
    return this.level > 0;
  }

  set active(on: boolean) {
    this.strength = on ? 1 : 0;
  }

  override update(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget, deltaTime?: number): void {
    if (this.level > 0) super.update(renderer, inputBuffer, deltaTime);
  }
}
