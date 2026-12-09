import type * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { SwitchableBloom } from './bloom';

const renderer = {} as THREE.WebGLRenderer;
const input = {} as THREE.WebGLRenderTarget;

describe('SwitchableBloom', () => {
  it('skips its glow passes while off, and adds nothing to the picture', () => {
    const bloom = new SwitchableBloom({ intensity: 0.55, mipmapBlur: true });
    const bright = vi.spyOn(bloom.luminancePass, 'render').mockImplementation(() => {});
    const blur = vi.spyOn(bloom.mipmapBlurPass, 'render').mockImplementation(() => {});
    bloom.active = false;
    bloom.update(renderer, input);
    expect(bright).not.toHaveBeenCalled();
    expect(blur).not.toHaveBeenCalled();
    expect(bloom.intensity).toBe(0);
  });

  it('comes back at its own strength', () => {
    const bloom = new SwitchableBloom({ intensity: 0.55, mipmapBlur: true });
    const blur = vi.spyOn(bloom.mipmapBlurPass, 'render').mockImplementation(() => {});
    vi.spyOn(bloom.luminancePass, 'render').mockImplementation(() => {});
    bloom.active = false;
    bloom.active = true;
    bloom.update(renderer, input);
    expect(blur).toHaveBeenCalledOnce();
    expect(bloom.intensity).toBeCloseTo(0.55);
  });

  it('fades: its glow scales with its strength, and its passes run until it reaches zero', () => {
    const bloom = new SwitchableBloom({ intensity: 0.55, mipmapBlur: true });
    const blur = vi.spyOn(bloom.mipmapBlurPass, 'render').mockImplementation(() => {});
    vi.spyOn(bloom.luminancePass, 'render').mockImplementation(() => {});
    bloom.strength = 0.25;
    expect(bloom.intensity).toBeCloseTo(0.55 * 0.25);
    expect(bloom.active).toBe(true);
    bloom.update(renderer, input);
    expect(blur).toHaveBeenCalledOnce();
    bloom.strength = 0;
    expect(bloom.active).toBe(false);
    bloom.update(renderer, input);
    expect(blur).toHaveBeenCalledOnce();
  });
});
