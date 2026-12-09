import * as THREE from 'three';
import type { Pass } from 'postprocessing';
import { describe, expect, it, vi } from 'vitest';
import { EDGE, EdgeBlur, edgeBlurAmount } from './edgeBlur';
import { TABLE } from './props';
import { SOIL } from './look/base-soil';
import { pillarHeight, WALL, wallHeight } from './wall';

// The diorama as main.ts places it on the turntable (its axis on the origin), lifted by the garden base under it.
const LIFT = -SOIL.bottom;
const TOP = LIFT + TABLE.H;
const wallZ = -0.12;
const frontZ = wallZ + WALL.T / 2;
const focus = new THREE.Vector3(0, TOP + wallHeight() * 0.5, frontZ);

/** Points on everything that stands on the table: wall, pillar caps, bench, lamp, the outermost plants. */
function diorama(): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) pts.push(new THREE.Vector3(x, y, z));
  };
  const top = TOP + pillarHeight() + 0.046;
  box(-WALL.W / 2, WALL.W / 2, TOP, TOP + wallHeight(), wallZ - WALL.T / 2, wallZ + WALL.T / 2);
  const cap = (WALL.pillar + 0.036) / 2;
  for (const side of [-1, 1]) {
    const cx = side * (WALL.W / 2 + WALL.pillar / 2);
    box(cx - cap, cx + cap, TOP, top, wallZ - cap, wallZ + cap);
  }
  box(-0.33 - 0.16, -0.33 + 0.16, TOP, TOP + 0.2, frontZ + 0.13 - 0.08, frontZ + 0.13 + 0.06);
  box(-0.6 - 0.04, -0.6 + 0.04, TOP, TOP + 0.6, frontZ + 0.07 - 0.04, frontZ + 0.07 + 0.04);
  for (const [x, z] of [[-0.72, frontZ + 0.02], [0.7, frontZ + 0.04], [0.55, frontZ + 0.3], [-0.66, frontZ + 0.06]]) {
    box(x - 0.05, x + 0.05, TOP, TOP + 0.1, z - 0.05, z + 0.05);
  }
  return pts;
}

/** The camera the way main.ts places it: around `look`, `dist` away, `elev` up, 4° to the side. */
const LOOK_Y = 0.5 + LIFT / 3;
function cameraAt(dist: number, elevDeg: number, lookY = LOOK_Y): THREE.Vector3 {
  const elev = THREE.MathUtils.degToRad(elevDeg);
  const azim = THREE.MathUtils.degToRad(4);
  return new THREE.Vector3(dist * Math.cos(elev) * Math.sin(azim), lookY + dist * Math.sin(elev), -0.02 + dist * Math.cos(elev) * Math.cos(azim));
}
const view = cameraAt(4.6, 13);

describe('edge blur', () => {
  it('keeps everything on the table sharp, turned any way, from any camera', () => {
    const pts = diorama();
    const spin = new THREE.Matrix4();
    for (let deg = 0; deg < 360; deg += 10) {
      spin.makeRotationY(THREE.MathUtils.degToRad(deg));
      for (const [dist, elev] of [[2.4, 4], [3.6, 13], [4.6, 13], [6.2, 32]]) {
        const cam = cameraAt(dist, elev);
        for (const p of pts) expect(edgeBlurAmount(p.clone().applyMatrix4(spin), cam, focus)).toBe(0);
      }
    }
  });

  it('blurs the near edge of the base: the rim of the lawn and the soil cut under it', () => {
    expect(edgeBlurAmount(new THREE.Vector3(0, TOP, TABLE.R), view, focus)).toBeGreaterThan(0.95);
    expect(edgeBlurAmount(new THREE.Vector3(0, TOP / 2, TABLE.R), view, focus)).toBeGreaterThan(0.95);
    expect(edgeBlurAmount(new THREE.Vector3(0, 0.01, TABLE.R), view, focus)).toBeGreaterThan(0.95);
  });

  it('fades out along the rim toward the sides, which stay sharp', () => {
    const rim = (deg: number) => {
      const a = THREE.MathUtils.degToRad(deg);
      return edgeBlurAmount(new THREE.Vector3(Math.sin(a), TOP, Math.cos(a)), view, focus);
    };
    expect(rim(30)).toBeGreaterThan(rim(60));
    expect(rim(60)).toBeGreaterThan(rim(80));
    expect(rim(90)).toBe(0);
    expect(rim(-90)).toBe(0);
  });

  it('leaves the backdrop behind the table alone', () => {
    expect(edgeBlurAmount(new THREE.Vector3(0, 0, -10), view, focus)).toBe(0);
  });

  it('puts the same rule into the shader that computes the circle of confusion', () => {
    const blur = new EdgeBlur(new THREE.PerspectiveCamera(), focus);
    const frag = blur.cocMaterial.fragmentShader;
    expect(frag).toContain('length(worldPosition.xz)');
    expect(frag).not.toContain('smoothstep(0.0,focusRange');
    expect(blur.cocMaterial.uniforms.edge.value.toArray()).toEqual([EDGE.ringStart, EDGE.ringEnd, EDGE.frontStart, EDGE.frontEnd]);
  });

  it('blurs by the same share of the picture at any resolution', () => {
    const blur = new EdgeBlur(new THREE.PerspectiveCamera(), focus);
    blur.setHeight(1680);
    expect(blur.bokehScale).toBeCloseTo(EDGE.radius * 1680);
    blur.setHeight(630);
    expect(blur.bokehScale).toBeCloseTo(EDGE.radius * 630);
  });

  it('switches off inside a shared effect pass: none of its passes run and it adds nothing', () => {
    const blur = new EdgeBlur(new THREE.PerspectiveCamera(), focus);
    blur.setHeight(1000);
    const coc = vi.spyOn((blur as unknown as { cocPass: Pass }).cocPass, 'render').mockImplementation(() => {});
    blur.active = false;
    blur.update({} as THREE.WebGLRenderer, {} as THREE.WebGLRenderTarget);
    expect(coc).not.toHaveBeenCalled();
    expect(blur.bokehScale).toBe(0);
    blur.active = true;
    expect(blur.bokehScale).toBeCloseTo(EDGE.radius * 1000);
  });

  it('fades: the blur radius scales with its strength, at any resolution, and at zero none of its passes run', () => {
    const blur = new EdgeBlur(new THREE.PerspectiveCamera(), focus);
    blur.setHeight(1000);
    blur.strength = 0.5;
    expect(blur.bokehScale).toBeCloseTo(EDGE.radius * 500);
    blur.setHeight(2000);
    expect(blur.bokehScale).toBeCloseTo(EDGE.radius * 1000);
    const coc = vi.spyOn((blur as unknown as { cocPass: Pass }).cocPass, 'render').mockImplementation(() => {});
    vi.spyOn(blur.blurPass, 'render').mockImplementation(() => {});
    const parts = blur as unknown as { bokehNearBasePass: Pass; bokehNearFillPass: Pass };
    vi.spyOn(parts.bokehNearBasePass, 'render').mockImplementation(() => {});
    vi.spyOn(parts.bokehNearFillPass, 'render').mockImplementation(() => {});
    blur.update({} as THREE.WebGLRenderer, {} as THREE.WebGLRenderTarget);
    expect(coc).toHaveBeenCalledOnce();
    blur.strength = 0;
    expect(blur.active).toBe(false);
    expect(blur.bokehScale).toBe(0);
    blur.update({} as THREE.WebGLRenderer, {} as THREE.WebGLRenderTarget);
    expect(coc).toHaveBeenCalledOnce();
  });
});
