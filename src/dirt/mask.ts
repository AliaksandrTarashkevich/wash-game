import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { WALL, wallHeight } from '../wall';
import { NOISE_GLSL } from './glsl';

/** The wall's front face in meters. The mask covers exactly this rectangle. */
export const FACE = { W: WALL.W, H: wallHeight() };

/** One frame of spraying: the segment the spot swept, in face meters from the lower-left corner. */
export interface SprayStamp {
  a: THREE.Vector2;
  b: THREE.Vector2;
  dose: number;
  wet: boolean;
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Starting dirt: everywhere, heavier along the bottom (splash-back) and under the top (runoff).
const INIT_FRAG = /* glsl */ `
uniform vec2 uFace;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec2 p = vUv * uFace;
  float g = 0.86 + 0.08 * w_fbm(p * 9.0);
  g += 0.06 * (1.0 - smoothstep(0.04, 0.12, p.y));
  g += 0.04 * smoothstep(uFace.y - 0.06, uFace.y - 0.01, p.y);
  gl_FragColor = vec4(0.0, clamp(g, 0.82, 1.0), 0.0, 0.0);
}
`;

/**
 * The dirt on the wall's front face, living on the GPU.
 * RGBA16F: R mud, G grime, B moss, A wetness (m1 uses G and, later, A).
 * Two render targets take turns: each update reads one and writes the other.
 * One texture holds the whole state, so saving a half-washed wall later is a single readback.
 */
export class DirtMask {
  readonly uniform: { value: THREE.Texture };
  private readonly renderer: THREE.WebGLRenderer;
  private readonly targets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private current = 0;
  private readonly quad = new FullScreenQuad();
  private readonly initMat: THREE.ShaderMaterial;

  constructor(renderer: THREE.WebGLRenderer, size = { w: 1024, h: 512 }) {
    this.renderer = renderer;
    const make = () =>
      new THREE.WebGLRenderTarget(size.w, size.h, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        depthBuffer: false,
        stencilBuffer: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.ClampToEdgeWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
        generateMipmaps: false,
      });
    this.targets = [make(), make()];
    this.uniform = { value: this.targets[0].texture };
    this.initMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: INIT_FRAG,
      uniforms: { uFace: { value: new THREE.Vector2(FACE.W, FACE.H) } },
      depthTest: false,
      depthWrite: false,
    });
  }

  /** Covers the whole face with fresh dirt. */
  reset(): void {
    this.draw(this.initMat, this.targets[this.current]);
  }

  private draw(mat: THREE.Material, target: THREE.WebGLRenderTarget): void {
    const prev = this.renderer.getRenderTarget();
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
    this.renderer.setRenderTarget(prev);
  }
}
