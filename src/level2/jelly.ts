import * as THREE from 'three';
import type { Press } from '../levels/level';

/**
 * The pig's skin gives under the water like jelly. Where the stream lands, the skin sinks in. Once the stream moves
 * on, it springs back, past its rest and back again a couple of times, and is still within about half a second. Each dent is a damped spring stuck
 * to the skin in the atlas's space, where the meshes' dirtPos stand, so it stays on its spot as the pig shakes. The
 * vertex shader moves the skin by all of them at once. The water's hit test keeps the skin's rest shape.
 */
export const JELLY = {
  /** How many dents ring at once: the length of the shader's arrays. */
  max: 24,
  /** The water presses a new dent once it lands this far, meters, from every dent there is. */
  spacing: 0.025,
  /** How far a dent reaches across its middle, meters: its rim rises at about 0.9 of this. */
  radius: 0.12,
  /**
   * How deep the water presses, meters, for each unit of the nozzle's power (the fan has 1). The skin gives no deeper
   * than `deepest`, which the 0° jet (power 2.6) reaches.
   */
  press: 0.012,
  deepest: 0.024,
  /**
   * Along the fan's sheet a dent reaches this share of the sheet's half length, never less than across: a little past
   * the 25 cm strip's ends, 15 cm, as long as Alex tried and liked it when the strip was 30 cm.
   */
  sheet: 1.2,
  /**
   * Which way the skin gives: 0 straight in, 1 the way the water flies. Seen from the camera, straight in hardly
   * shows; dragged along with the water, the mud on the skin moves and wobbles back.
   */
  along: 0.3,
  /** How strongly a dent's slope turns the light: 1 is true to its shape, more shows a shallow dent better. */
  tilt: 3,
  /**
   * How far the skin around a dent is drawn in toward its middle as it sinks (and pushed out as it bulges), as a share
   * of its depth. From the camera, by the nozzle, this is what shows: the mud on the skin gathers in and springs out.
   */
  pull: 1.5,
  /** The skin's spring: how many times a second it wobbles, and how soon the wobble dies (its damping ratio). */
  hz: 3,
  damping: 0.3,
  /** A dent the water has left is gone once it is this close to rest, meters, and this slow, meters a second. */
  still: 1e-4,
  stillSpeed: 2e-3,
};

/**
 * The dent's shape: its depth as a share of the depth at its middle, at s = (distance / radius)². It sinks in the
 * middle, comes up through zero at s = 1/a, and rises a little above the skin around it, as pressed jelly bulges.
 */
export const PROFILE = { a: 2, b: 3, end: 4 };

export function jellyProfile(s: number): number {
  return s >= PROFILE.end ? 0 : (1 - PROFILE.a * s) * Math.exp(-PROFILE.b * s);
}

/** One dent: a damped spring stuck to the skin. */
export interface Dent {
  /** Its middle, in atlas space, and the way it presses in (unit). */
  at: THREE.Vector3;
  dir: THREE.Vector3;
  /** Its long axis (the fan's sheet, unit), or zero when it is round; how far it reaches across, and along that axis. */
  axis: THREE.Vector3;
  r: number;
  long: number;
  /** How deep it is now (meters; in is +, bulging out is −), how fast that changes, and how deep the water presses it. */
  x: number;
  v: number;
  target: number;
}

/** How deep a press pushes the skin, meters: deeper for a stronger nozzle, less where the water strikes at a slant. */
export function pressDepth(p: Press): number {
  const square = Math.max(0.3, -p.dir.dot(p.normal));
  return Math.min(JELLY.deepest, JELLY.press * p.nozzle.power) * square;
}

/** How far one dent moves the skin at `p` (atlas space), meters, along its inward way. The shader's twin. */
export function dentAt(d: Dent, p: THREE.Vector3): number {
  const off = p.clone().sub(d.at);
  const along = off.dot(d.axis);
  const side2 = off.lengthSq() - along * along;
  return d.x * jellyProfile(side2 / (d.r * d.r) + (along * along) / (d.long * d.long));
}

/**
 * How far one dent moves the skin at `p` (atlas space): in its way by its profile, and drawn toward its middle by
 * `pull`. The shader's twin.
 */
export function dentShift(d: Dent, p: THREE.Vector3): THREE.Vector3 {
  const off = p.clone().sub(d.at);
  const along = off.dot(d.axis);
  const side = off.clone().addScaledVector(d.axis, -along);
  const s = side.lengthSq() / (d.r * d.r) + (along * along) / (d.long * d.long);
  if (s >= PROFILE.end) return new THREE.Vector3();
  const e = Math.exp(-PROFILE.b * s);
  const toward = side.multiplyScalar(-1 / d.r).addScaledVector(d.axis, -along / d.long);
  return d.dir.clone().multiplyScalar(d.x * (1 - PROFILE.a * s) * e).addScaledVector(toward, d.x * JELLY.pull * e);
}

/**
 * Moves a damped spring on by dt toward `target`, exactly (the closed form, so the same motion at any frame rate):
 * the new [x, v].
 */
export function springStep(x: number, v: number, target: number, dt: number): [number, number] {
  const w = 2 * Math.PI * JELLY.hz;
  const a = JELLY.damping * w;
  const b = w * Math.sqrt(1 - JELLY.damping * JELLY.damping);
  const y = x - target;
  const e = Math.exp(-a * dt);
  const c = Math.cos(b * dt);
  const s = Math.sin(b * dt);
  return [target + e * (y * c + ((v + a * y) / b) * s), e * (v * c - ((w * w * y + a * v) / b) * s)];
}

const UP = new THREE.Vector3(0, 1, 0);

/** A new dent where the water lands: round under the 0° jet, long and upright under the fan's sheet. */
function newDent(p: Press): Dent {
  const axis = new THREE.Vector3();
  if (!p.nozzle.spot.round) {
    // The sheet stands upright, square to the stream, as the strip the water lands on (spray/landing.ts).
    const across = new THREE.Vector3().crossVectors(p.dir, UP);
    if (across.lengthSq() < 1e-6) across.set(1, 0, 0);
    else across.normalize();
    axis.crossVectors(across, p.dir).normalize();
  }
  const r = JELLY.radius;
  return {
    at: p.point.clone(),
    dir: p.normal.clone().negate().lerp(p.dir, JELLY.along).normalize(),
    axis,
    r,
    long: p.nozzle.spot.round ? r : Math.max(r, (JELLY.sheet * p.nozzle.spot.h) / 2),
    x: 0,
    v: 0,
    target: 0,
  };
}

/**
 * The shader's arrays, one slot a dent: middle and depth, the way it gives and its radius, long axis and its reach.
 * And how strongly the dents' slope turns the light (JELLY.tilt).
 */
export interface JellyUniforms {
  jellyAt: { value: THREE.Vector4[] };
  jellyDir: { value: THREE.Vector4[] };
  jellyAxis: { value: THREE.Vector4[] };
  jellyTilt: { value: number };
  jellyPull: { value: number };
}

export function jellyUniforms(): JellyUniforms {
  const slots = () => Array.from({ length: JELLY.max }, () => new THREE.Vector4());
  return { jellyAt: { value: slots() }, jellyDir: { value: slots() }, jellyAxis: { value: slots() }, jellyTilt: { value: JELLY.tilt }, jellyPull: { value: JELLY.pull } };
}

/** The pig's skin: the dents the water presses into it, each springing back once the water moves on. */
export class Jelly {
  readonly dents: Dent[] = [];

  /** Moves the skin on by dt, the water pressing at `press` or nowhere. Returns whether any of it still gives. */
  update(dt: number, press: Press | null): boolean {
    for (const d of this.dents) d.target = 0;
    if (press) this.dentUnder(press).target = pressDepth(press);
    for (const d of this.dents) [d.x, d.v] = springStep(d.x, d.v, d.target, dt);
    // A dent the water has left, come to rest, is gone.
    for (let i = this.dents.length - 1; i >= 0; i--) {
      const d = this.dents[i];
      if (d.target === 0 && Math.abs(d.x) < JELLY.still && Math.abs(d.v) < JELLY.stillSpeed) this.dents.splice(i, 1);
    }
    return this.dents.length > 0;
  }

  /** Smooth skin at once, for a fresh wash. */
  reset(): void {
    this.dents.length = 0;
  }

  /** Writes the dents into the shader's arrays. A spare slot gets depth 0, which the shader skips. */
  pack(u: JellyUniforms): void {
    u.jellyTilt.value = JELLY.tilt;
    u.jellyPull.value = JELLY.pull;
    for (let i = 0; i < JELLY.max; i++) {
      const d = this.dents[i];
      if (!d) {
        u.jellyAt.value[i].set(0, 0, 0, 0);
        continue;
      }
      u.jellyAt.value[i].set(d.at.x, d.at.y, d.at.z, d.x);
      u.jellyDir.value[i].set(d.dir.x, d.dir.y, d.dir.z, d.r);
      u.jellyAxis.value[i].set(d.axis.x, d.axis.y, d.axis.z, d.long);
    }
  }

  /** The dent the water lands on: the nearest within `spacing`, or a new one, which may push out the quietest. */
  private dentUnder(p: Press): Dent {
    let near: Dent | null = null;
    let best = JELLY.spacing;
    for (const d of this.dents) {
      const far = d.at.distanceTo(p.point);
      if (far < best) {
        best = far;
        near = d;
      }
    }
    if (near) return near;
    if (this.dents.length >= JELLY.max) this.dents.splice(this.quietest(), 1);
    const dent = newDent(p);
    this.dents.push(dent);
    return dent;
  }

  /** The dent that moves the least: nearest its rest and slowest. */
  private quietest(): number {
    const w = 2 * Math.PI * JELLY.hz;
    const stir = (d: Dent) => Math.abs(d.x) + Math.abs(d.v) / w;
    let q = 0;
    for (let i = 1; i < this.dents.length; i++) if (stir(this.dents[i]) < stir(this.dents[q])) q = i;
    return q;
  }
}

const glf = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));

/**
 * The vertex shader's part, after the dirt's (which declares dirtPos). It moves the skin by every dent and tilts the
 * normal by the dents' slope, so a dent catches the light. The tilt is the gradient of the inward push, `jx ∇f`.
 */
export const JELLY_VERT = {
  pars: /* glsl */ `
#define JELLY_N ${JELLY.max}
uniform vec4 jellyAt[JELLY_N];
uniform vec4 jellyDir[JELLY_N];
uniform vec4 jellyAxis[JELLY_N];
uniform mat3 jellyBasis;
uniform float jellyScale;
uniform float jellyTilt;
uniform float jellyPull;
`,
  main: /* glsl */ `
vec3 jMove = vec3(0.0);
vec3 jTilt = vec3(0.0);
for (int i = 0; i < JELLY_N; i++) {
  float jx = jellyAt[i].w;
  if (jx == 0.0) continue;
  vec3 off = dirtPos - jellyAt[i].xyz;
  vec3 ax = jellyAxis[i].xyz;
  float along = dot(off, ax);
  vec3 side = off - along * ax;
  float ir2 = 1.0 / (jellyDir[i].w * jellyDir[i].w);
  float il2 = 1.0 / (jellyAxis[i].w * jellyAxis[i].w);
  float s = dot(side, side) * ir2 + along * along * il2;
  if (s >= ${glf(PROFILE.end)}) continue;
  float e = exp(-${glf(PROFILE.b)} * s);
  jMove += jx * (1.0 - ${glf(PROFILE.a)} * s) * e * jellyDir[i].xyz;
  jMove -= jx * jellyPull * e * (side / jellyDir[i].w + along * ax / jellyAxis[i].w);
  jTilt -= jx * 2.0 * e * (${glf(PROFILE.a + PROFILE.b)} - ${glf(PROFILE.a * PROFILE.b)} * s) * (side * ir2 + along * ax * il2);
}
transformed += jellyScale * (jellyBasis * jMove);
#ifndef FLAT_SHADED
vNormal = normalize(normalMatrix * (normalize(objectNormal) + jellyTilt * (jellyBasis * jTilt)));
#ifdef FLIP_SIDED
vNormal = -vNormal;
#endif
#endif
`,
};

/**
 * Adds the jelly to a pig material the dirt has patched already, keeping the dirt's patch. `meshFromSpace` turns
 * atlas space into the mesh's own: its turn moves the dent's way, its scale the dent's depth.
 */
export function patchJelly(mat: THREE.Material, u: JellyUniforms, meshFromSpace: THREE.Matrix4): void {
  const turn = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  meshFromSpace.decompose(new THREE.Vector3(), turn, scale);
  const own = {
    jellyBasis: { value: new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(turn)) },
    jellyScale: { value: scale.x },
  };
  const dirt = mat.onBeforeCompile.bind(mat);
  const key = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    dirt(shader, renderer);
    Object.assign(shader.uniforms, u, own);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + JELLY_VERT.pars)
      .replace('#include <project_vertex>', JELLY_VERT.main + '\n#include <project_vertex>');
  };
  mat.customProgramCacheKey = () => key() + '|jelly';
}
