import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Press } from '../levels/level';
import { NOZZLES, type Nozzle } from '../spray/nozzles';
import { dentAt, dentShift, Jelly, JELLY, JELLY_VERT, jellyProfile, jellyUniforms, patchJelly, pressDepth } from './jelly';

const FPS = 60;
const DT = 1 / FPS;
/** Frames for the skin's spring to die down a hundred thousand times, as JELLY sets it. */
const SETTLE = Math.ceil((FPS * Math.log(1e5)) / (JELLY.damping * 2 * Math.PI * JELLY.hz));
/** The water flying straight at a flank that faces +z, landing at (x, y, 0). */
const water = (x: number, y = 0.5, nozzle: Nozzle = NOZZLES.jet0, dir = new THREE.Vector3(0, 0, -1)): Press => ({
  point: new THREE.Vector3(x, y, 0),
  normal: new THREE.Vector3(0, 0, 1),
  dir: dir.clone().normalize(),
  nozzle,
});
/** Runs the skin for `frames` frames of dt, the water given per frame; the depth of the first dent after each. */
function run(j: Jelly, frames: number, press: (f: number) => Press | null, dt = DT): number[] {
  const depths: number[] = [];
  for (let f = 0; f < frames; f++) {
    j.update(dt, press(f));
    depths.push(j.dents[0]?.x ?? 0);
  }
  return depths;
}
const signChanges = (xs: number[]) => {
  const signs = xs.map(Math.sign).filter((s) => s !== 0);
  return signs.slice(1).filter((s, i) => s !== signs[i]).length;
};

describe('the skin before the water first lands', () => {
  it('has no dents: every slot the shader reads is empty, so the pig on the shelf keeps its shape', () => {
    for (const v of jellyUniforms().jellyAt.value) expect(v.w).toBe(0);
  });
});

describe('the skin under the water', () => {
  it('sinks where a still jet lands, past its depth at first, then holds there', () => {
    const j = new Jelly();
    const d = run(j, SETTLE, () => water(0));
    expect(j.dents).toHaveLength(1);
    const held = d[d.length - 1];
    expect(held).toBeCloseTo(pressDepth(water(0)), 5);
    expect(Math.max(...d)).toBeGreaterThan(held * 1.15);
    expect(Math.min(...d)).toBeGreaterThan(0);
  });

  it('springs back past its rest once the water moves on, bulging out a little, and soon lies still', () => {
    const j = new Jelly();
    const d = run(j, 2 * SETTLE, (f) => (f < SETTLE ? water(0) : null));
    const held = d[SETTLE - 1];
    const after = d.slice(SETTLE);
    expect(Math.min(...after)).toBeLessThan(-0.15 * held);
    expect(Math.min(...after)).toBeGreaterThan(-0.6 * held);
    expect(signChanges(after)).toBeGreaterThanOrEqual(3);
    expect(j.dents).toHaveLength(0);
    expect(j.update(DT, null)).toBe(false);
  });

  it('keeps the game drawing while the skin still moves', () => {
    const j = new Jelly();
    run(j, 30, () => water(0));
    expect(j.update(DT, null)).toBe(true);
  });

  it('gives deeper under the 0° jet than under the fan, whose sheet presses a long upright dent', () => {
    const jet = new Jelly();
    run(jet, FPS, () => water(0, 0.5, NOZZLES.jet0));
    const fan = new Jelly();
    run(fan, FPS, () => water(0, 0.5, NOZZLES.fan25));
    expect(jet.dents[0].x).toBeGreaterThan(fan.dents[0].x * 1.8);
    const f = fan.dents[0];
    expect(dentAt(f, new THREE.Vector3(0, 0.56, 0))).toBeGreaterThan(dentAt(f, new THREE.Vector3(0.06, 0.5, 0)) + 0.05 * f.x);
    const r = jet.dents[0];
    expect(dentAt(r, new THREE.Vector3(0, 0.53, 0))).toBeCloseTo(dentAt(r, new THREE.Vector3(0.03, 0.5, 0)), 9);
  });

  it("turns the fan's dent with its strip, as the hand turns the lance: laid level, the dent runs across", () => {
    const fan = new Jelly();
    run(fan, FPS, () => ({ ...water(0, 0.5, NOZZLES.fan25), turn: Math.PI / 2 }));
    const f = fan.dents[0];
    expect(dentAt(f, new THREE.Vector3(0.06, 0.5, 0))).toBeGreaterThan(dentAt(f, new THREE.Vector3(0, 0.56, 0)) + 0.05 * f.x);
  });

  it('gives less where the water strikes at a slant', () => {
    const square = new Jelly();
    run(square, FPS, () => water(0));
    const slant = new Jelly();
    run(slant, FPS, () => water(0, 0.5, NOZZLES.jet0, new THREE.Vector3(1, 0, -1)));
    expect(slant.dents[0].x).toBeLessThan(square.dents[0].x * 0.8);
  });

  it('pushes the skin partly the way the water flies, so a slanting jet drags it along', () => {
    const j = new Jelly();
    run(j, 5, () => water(0, 0.5, NOZZLES.jet0, new THREE.Vector3(1, 0, -1)));
    const d = j.dents[0].dir;
    expect(d.z).toBeLessThan(0);
    expect(d.x).toBeGreaterThan(0.1);
    expect(d.length()).toBeCloseTo(1, 9);
  });

  it('leaves a trail as the jet sweeps on: a new dent every few centimeters, only the one under the jet pressed', () => {
    const j = new Jelly();
    run(j, 18, (f) => water(f * DT));
    const xs = j.dents.map((d) => d.at.x).sort((a, b) => a - b);
    expect(xs.length).toBeGreaterThanOrEqual(Math.floor(0.28 / (2 * JELLY.spacing)));
    expect(xs.length).toBeLessThanOrEqual(Math.ceil(0.28 / JELLY.spacing) + 1);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(JELLY.spacing - 1e-9);
    const pressed = j.dents.filter((d) => d.target > 0);
    expect(pressed).toHaveLength(1);
    expect(pressed[0].at.x).toBe(xs[xs.length - 1]);
  });

  it('presses the same dent again when the jet comes back to it, rather than stacking a new one on it', () => {
    const j = new Jelly();
    run(j, 40, (f) => (f < 10 ? water(0) : f < 20 ? null : water(0.01)));
    expect(j.dents).toHaveLength(1);
  });

  it('never rings more dents than the shader holds: the quietest make way, the one under the jet stays', () => {
    const j = new Jelly();
    for (let f = 0; f < 240; f++) {
      j.update(DT, water((f * 3 * DT) % 1.5));
      expect(j.dents.length).toBeLessThanOrEqual(JELLY.max);
      expect(j.dents.some((d) => d.target > 0)).toBe(true);
    }
  });

  it('moves the same at 30 and at 120 frames a second', () => {
    const at = (fps: number) => {
      const d = run(new Jelly(), Math.round(0.7 * fps), (f) => (f < Math.round(0.4 * fps) ? water(0) : null), 1 / fps);
      return d[d.length - 1];
    };
    expect(at(30)).toBeCloseTo(at(120), 7);
  });

  it('smooths out at once for a fresh wash', () => {
    const j = new Jelly();
    run(j, 20, () => water(0));
    j.reset();
    expect(j.dents).toHaveLength(0);
    expect(j.update(DT, null)).toBe(false);
  });
});

describe('the skin around a dent', () => {
  it('is drawn in toward the middle while the dent sinks, and pushed out as it bulges back', () => {
    const j = new Jelly();
    run(j, FPS, () => water(0));
    const d = j.dents[0];
    const beside = new THREE.Vector3(0.04, 0.5, 0);
    expect(dentShift(d, beside).x).toBeLessThan(-0.1 * d.x);
    expect(dentShift({ ...d, x: -d.x }, beside).x).toBeGreaterThan(0.1 * d.x);
    expect(dentShift(d, new THREE.Vector3(0, 0.5, 0)).x).toBeCloseTo(0, 12);
    expect(dentShift(d, new THREE.Vector3(0.5, 0.5, 0)).length()).toBeLessThan(1e-6);
  });

  it('moves the middle of the dent the way it gives, by its depth', () => {
    const j = new Jelly();
    run(j, FPS, () => water(0));
    const d = j.dents[0];
    expect(dentShift(d, d.at).distanceTo(d.dir.clone().multiplyScalar(d.x))).toBeLessThan(1e-12);
  });
});

describe('the shape of a dent', () => {
  it('is deepest in its middle, rises into a soft raised rim, and is gone two radii out', () => {
    expect(jellyProfile(0)).toBe(1);
    const s = Array.from({ length: 401 }, (_, i) => (i / 400) * 4);
    const rim = Math.min(...s.map(jellyProfile));
    expect(rim).toBeLessThan(-0.02);
    expect(rim).toBeGreaterThan(-0.1);
    expect(Math.abs(jellyProfile(4))).toBeLessThan(1e-3);
  });
});

describe('the jelly in the shader', () => {
  it('hands each dent to the GPU: middle and depth, inward way and radius, long axis and length; spare slots lie flat', () => {
    const j = new Jelly();
    run(j, 20, () => water(0, 0.5, NOZZLES.fan25));
    const u = jellyUniforms();
    u.jellyAt.value[1].set(1, 2, 3, 0.01);
    j.pack(u);
    const d = j.dents[0];
    expect(u.jellyAt.value[0].toArray()).toEqual([0, 0.5, 0, d.x]);
    expect(u.jellyDir.value[0].clone().sub(new THREE.Vector4(0, 0, -1, JELLY.radius)).length()).toBeLessThan(1e-12);
    expect(u.jellyAxis.value[0].y).toBeCloseTo(1, 9);
    expect(u.jellyAxis.value[0].w).toBeGreaterThan(JELLY.radius);
    expect(u.jellyAt.value.slice(1).every((v) => v.w === 0)).toBe(true);
    expect(u.jellyTilt.value).toBe(JELLY.tilt);
    expect(u.jellyPull.value).toBe(JELLY.pull);
  });

  it("joins the dirt's patch of a pig material, moving the skin and tilting its normal before it is drawn", () => {
    const mat = new THREE.MeshStandardMaterial();
    let dirt = false;
    mat.onBeforeCompile = () => {
      dirt = true;
    };
    mat.customProgramCacheKey = () => 'dirt';
    const u = jellyUniforms();
    patchJelly(mat, u, new THREE.Matrix4().makeRotationY(1).scale(new THREE.Vector3(2, 2, 2)));
    const shader = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: '', uniforms: {} as Record<string, THREE.IUniform> };
    mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    expect(dirt).toBe(true);
    const vs = shader.vertexShader;
    expect(vs).toContain(`#define JELLY_N ${JELLY.max}`);
    expect(vs.indexOf('transformed +=')).toBeGreaterThan(0);
    expect(vs.indexOf('transformed +=')).toBeLessThan(vs.indexOf('#include <project_vertex>'));
    expect(vs.indexOf('vNormal =')).toBeLessThan(vs.indexOf('#include <project_vertex>'));
    expect(shader.uniforms.jellyAt).toBe(u.jellyAt);
    expect(shader.uniforms.jellyScale.value).toBeCloseTo(2, 9);
    expect(mat.customProgramCacheKey()).toBe('dirt|jelly');
    expect(JELLY_VERT.main).toContain('dirtPos');
  });
});
