import * as THREE from 'three';
import { DepthOfFieldEffect, type Pass } from 'postprocessing';

/**
 * Tilt-shift for the diorama, as in the look-A concepts: everything standing on the table stays sharp, only the
 * table's near edge (and the floor in front of it) goes soft. Distances in meters; the table's axis is the origin.
 */
export const EDGE = {
  /** Distance from the table's axis where the blur starts and where it is full. The pillar caps reach 0.86 m. */
  ringStart: 0.88,
  ringEnd: 0.97,
  /** How much closer to the camera than the focus a point must be to blur: the near edge, not the sides or the back. */
  frontStart: 0.15,
  frontEnd: 0.75,
  /** Blur radius at full strength, as a share of the picture's height: the same look at any resolution. */
  radius: 0.006,
};

function smoothstep(a: number, b: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/** How blurred a world-space point is, 0…1: the CPU twin of the shader rule below, for tests. */
export function edgeBlurAmount(point: THREE.Vector3, camera: THREE.Vector3, focus: THREE.Vector3): number {
  const ring = smoothstep(EDGE.ringStart, EDGE.ringEnd, Math.hypot(point.x, point.z));
  const front = smoothstep(EDGE.frontStart, EDGE.frontEnd, camera.distanceTo(focus) - camera.distanceTo(point));
  return ring * front;
}

// postprocessing 6.39's circle of confusion: blur grows with the distance from the focus, near and far.
const STOCK_COC =
  'float magnitude=smoothstep(0.0,focusRange,abs(signedDistance));gl_FragColor.rg=magnitude*vec2(step(signedDistance,0.0),step(0.0,signedDistance));';
// Ours: near blur only, and only off the table's edge (edge = ringStart, ringEnd, frontStart, frontEnd).
const EDGE_COC =
  'vec3 worldPosition=(viewToWorld*vec4(viewPosition,1.0)).xyz;' +
  'float ring=smoothstep(edge.x,edge.y,length(worldPosition.xz));' +
  'float front=smoothstep(edge.z,edge.w,-signedDistance);' +
  'gl_FragColor.rg=vec2(ring*front,0.0);';

/** The parts of postprocessing 6.39's DepthOfFieldEffect that the edge blur runs itself. */
interface DofParts {
  cocPass: Pass;
  bokehNearBasePass: Pass;
  bokehNearFillPass: Pass;
  renderTarget: THREE.WebGLRenderTarget;
  renderTargetNear: THREE.WebGLRenderTarget;
  renderTargetCoC: THREE.WebGLRenderTarget;
  renderTargetCoCBlurred: THREE.WebGLRenderTarget;
}

/**
 * Depth of field that blurs only the table's near edge. Its circle of confusion is zero everywhere else, so the
 * bokeh passes skip those pixels, and with no far blur the far half of the effect never runs.
 */
export class EdgeBlur extends DepthOfFieldEffect {
  constructor(camera: THREE.Camera, focus: THREE.Vector3) {
    super(camera, { resolutionScale: 0.5 });
    this.target = focus;
    const coc = this.cocMaterial;
    if (!coc.fragmentShader.includes(STOCK_COC) || !coc.fragmentShader.includes('void main(){')) {
      throw new Error('EdgeBlur: the circle-of-confusion shader changed; check the postprocessing version');
    }
    coc.fragmentShader = coc.fragmentShader
      .replace('void main(){', 'uniform mat4 viewToWorld;uniform vec4 edge;void main(){')
      .replace(STOCK_COC, EDGE_COC);
    coc.uniforms.viewToWorld = new THREE.Uniform(camera.matrixWorld);
    coc.uniforms.edge = new THREE.Uniform(new THREE.Vector4(EDGE.ringStart, EDGE.ringEnd, EDGE.frontStart, EDGE.frontEnd));
  }

  private height = 1;
  private level = 1;

  /** Sizes the blur for a picture `height` pixels tall. */
  setHeight(height: number): void {
    this.height = height;
    this.bokehScale = EDGE.radius * height * this.level;
  }

  /**
   * How strong the blur is, 0…1 (see qualityFade.ts): its radius scales with it, so it fades rather than snaps. It
   * shares an effect pass with the grade, so it can't be switched off by disabling a pass: at 0 it skips its own
   * passes and its blur scale is zero, so the shared pass shows the picture as it is. Nothing recompiles.
   */
  get strength(): number {
    return this.level;
  }

  set strength(s: number) {
    this.level = s;
    this.bokehScale = EDGE.radius * this.height * s;
  }

  /** Whether the blur runs at all. */
  get active(): boolean {
    return this.level > 0;
  }

  set active(on: boolean) {
    this.strength = on ? 1 : 0;
  }

  /**
   * The near half of DepthOfFieldEffect.update. The far bokeh buffer is never drawn, so it stays empty (WebGL
   * starts every buffer at zero) and adds nothing to the picture.
   */
  override update(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget): void {
    if (this.level <= 0) return;
    const p = this as unknown as DofParts;
    if (this.target !== null) this.cocMaterial.focusDistance = this.calculateFocusDistance(this.target);
    p.cocPass.render(renderer, null, p.renderTargetCoC);
    this.blurPass.render(renderer, p.renderTargetCoC, p.renderTargetCoCBlurred);
    p.bokehNearBasePass.render(renderer, inputBuffer, p.renderTarget);
    p.bokehNearFillPass.render(renderer, p.renderTarget, p.renderTargetNear);
  }
}
