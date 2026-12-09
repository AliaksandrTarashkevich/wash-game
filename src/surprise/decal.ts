import * as THREE from 'three';
import type { Under } from '../dirt/meshMaterial';

/**
 * A picture painted on a surface under its dirt, a surprise: it shows only once the dirt over it is washed off, as the
 * wall's mural does (the cottage's cat in the window, its house number, the pig's heart). It is laid on in space,
 * straight along its normal, so it needs no unwrap of its own: what lies in a box `size` wide and high and `depth` deep
 * either way, centred on `center`, and faces the same way, takes the picture, where dirt showed at the start (w_was in
 * meshMaterial.ts: nothing to find on a spot that starts clean). Facing is judged twice: by the smooth
 * normal (no picture on the far side of a curve) and by the triangle's own, flat one, so the sides of a narrow gap,
 * whose smooth normals lean out toward the face, stay bare: the water never reaches into such a gap, so they start
 * clean, and a picture on them would show before any washing.
 */
export interface Decal {
  /** The picture, RGBA with straight alpha: where alpha is 1 it replaces the clean surface. */
  map: THREE.Texture;
  /** Its middle, in the dirt's space (the diorama's root, as attachDirt was given). */
  center: THREE.Vector3;
  /** Out of the surface, toward whoever looks at it, and the picture's up: in the same space, up square to normal. */
  normal: THREE.Vector3;
  up: THREE.Vector3;
  /** Width and height, meters. */
  size: readonly [number, number];
  /** How far before and behind its plane it still paints, meters: enough for a curved side, never through to the far one. */
  depth: number;
  /** How much of the surface's own light shows where the picture is (a cat before a lit window: 0); 1 if not given. */
  glow?: number;
}

/** Where a point falls on a decal: its place on the picture (0–1 inside) and how far before (+) or behind its plane. */
export function decalPlace(d: Decal, p: THREE.Vector3): { u: number; v: number; out: number } {
  const n = d.normal.clone().normalize();
  const up = d.up.clone().normalize();
  const right = new THREE.Vector3().crossVectors(up, n).normalize();
  const rel = p.clone().sub(d.center);
  return { u: rel.dot(right) / d.size[0] + 0.5, v: rel.dot(up) / d.size[1] + 0.5, out: rel.dot(n) };
}

/**
 * How much a decal paints a point of a surface whose smooth normal is `n` and whose triangle faces `face` (`n` if not
 * given), before its picture's alpha. GLSL twin: w_decal.
 */
export function decalReach(d: Decal, p: THREE.Vector3, n: THREE.Vector3, face = n): number {
  const { u, v, out } = decalPlace(d, p);
  if (u < 0 || u > 1 || v < 0 || v > 1 || Math.abs(out) > d.depth) return 0;
  const N = d.normal.clone().normalize();
  const smooth = THREE.MathUtils.smoothstep(n.clone().normalize().dot(N), 0.05, 0.3);
  return smooth * THREE.MathUtils.smoothstep(Math.abs(face.clone().normalize().dot(N)), 0.3, 0.6);
}

// One decal over the clean surface, in the dirt's space: the picture where the surface faces it (its smooth normal sn
// and its triangle's flat normal fn, either sign) and dirt showed at the start (was), and the surface's own light
// dimmed under it.
const DECAL_GLSL = /* glsl */ `
void w_decal(sampler2D map, vec3 c, vec3 r, vec3 u, vec3 n, float depth, float glow, vec3 p, vec3 sn, vec3 fn, float was, inout vec3 clean, inout float lit) {
  vec3 d = p - c;
  vec2 uv = vec2(dot(d, r), dot(d, u)) + 0.5;
  vec4 col = texture2D(map, clamp(uv, 0.0, 1.0));
  vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
  float facing = smoothstep(0.05, 0.3, dot(sn, n)) * smoothstep(0.3, 0.6, abs(dot(fn, n)));
  float a = col.a * inside.x * inside.y * step(abs(dot(d, n)), depth) * facing * was;
  clean = mix(clean, col.rgb, a);
  lit *= 1.0 - a * (1.0 - glow);
}
`;

/**
 * The decals of one material, as what its dirt covers (MeshDirtOptions.under). Their pictures replace the clean color
 * after the dirt's own colors are set, so no film of dirt ever lets them show through.
 */
export function decalsUnder(decals: readonly Decal[]): Under {
  const uniforms: Record<string, THREE.IUniform> = {};
  let pars = DECAL_GLSL;
  // The triangle's own normal, from how the point moves across the screen (in the dirt's space, so the jelly's dents
  // do not tilt it).
  let main = decals.length ? 'vec3 w_fn = normalize(cross(dFdx(w_sp), dFdy(w_sp)));\n' : '';
  decals.forEach((d, i) => {
    const n = d.normal.clone().normalize();
    const up = d.up.clone().normalize();
    const right = new THREE.Vector3().crossVectors(up, n).normalize();
    const k = `uDecal${i}`;
    uniforms[`${k}Map`] = { value: d.map };
    uniforms[`${k}Center`] = { value: d.center.clone() };
    // Scaled by the size, so a dot product gives the place on the picture.
    uniforms[`${k}Right`] = { value: right.divideScalar(d.size[0]) };
    uniforms[`${k}Up`] = { value: up.divideScalar(d.size[1]) };
    uniforms[`${k}Normal`] = { value: n };
    uniforms[`${k}Depth`] = { value: d.depth };
    uniforms[`${k}Glow`] = { value: d.glow ?? 1 };
    pars += `uniform sampler2D ${k}Map;\nuniform vec3 ${k}Center;\nuniform vec3 ${k}Right;\nuniform vec3 ${k}Up;\nuniform vec3 ${k}Normal;\nuniform float ${k}Depth;\nuniform float ${k}Glow;\n`;
    main += `w_decal(${k}Map, ${k}Center, ${k}Right, ${k}Up, ${k}Normal, ${k}Depth, ${k}Glow, w_sp, w_sn, w_fn, w_was, w_clean, w_glow);\n`;
  });
  return { pars, main, uniforms };
}
