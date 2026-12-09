import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { finaleOff } from './material';
import { attachDirt, patchMeshDirtMaterial, type MeshDirtLook } from './meshMaterial';

function quad(): THREE.Mesh {
  const g = new THREE.PlaneGeometry(1, 1);
  g.setAttribute('uv1', g.getAttribute('uv').clone());
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial());
}

function look(): MeshDirtLook {
  return {
    mask: { value: null },
    atlas: { uv: [new THREE.Vector4(0, 0, 0.5, 0.5), new THREE.Vector4(0.5, 0, 0.25, 0.25)], pattern: new THREE.Texture() },
    time: { value: 0 },
    layers: { mud: new THREE.Texture(), grime: new THREE.Texture(), moss: new THREE.Texture() },
    glow: { value: 0 },
    breath: { value: 0 },
    replay: { value: null },
    finale: finaleOff(),
  };
}

/** Runs the material's patch over three's own standard shader, as the renderer would. */
function compile(mat: THREE.MeshStandardMaterial) {
  const shader = {
    uniforms: {} as Record<string, THREE.IUniform>,
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  mat.onBeforeCompile(shader as never, {} as never);
  return shader;
}

const xyz = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) =>
  [a.getX(i), a.getY(i), a.getZ(i)].map((x) => Math.round(x * 1e6) / 1e6 + 0);

describe('attachDirt', () => {
  it("reads the dirt by the mesh's own second unwrap: dirtUv is uv1 itself", () => {
    const m = quad();
    attachDirt(m, new THREE.Group().add(m));
    expect(m.geometry.getAttribute('dirtUv')).toBe(m.geometry.getAttribute('uv1'));
  });

  it('keeps every vertex where it stands in the atlas space, however the mesh moves later', () => {
    const space = new THREE.Group();
    space.position.set(0, 1, 0);
    const m = quad();
    m.position.set(1, 2, 3);
    m.rotation.y = Math.PI / 2;
    space.add(m);
    attachDirt(m, space);
    // PlaneGeometry's first vertex is (-0.5, 0.5, 0), facing +z; turned a quarter round y it faces +x.
    expect(xyz(m.geometry.getAttribute('dirtPos'), 0)).toEqual([1, 2.5, 3.5]);
    expect(xyz(m.geometry.getAttribute('dirtNormal'), 0)).toEqual([1, 0, 0]);
    m.rotation.y = 0;
    m.updateMatrixWorld();
    expect(xyz(m.geometry.getAttribute('dirtPos'), 0)).toEqual([1, 2.5, 3.5]);
  });

  it('needs a second unwrap', () => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1));
    expect(() => attachDirt(m, new THREE.Group().add(m))).toThrow(/uv1/);
  });
});

describe('patchMeshDirtMaterial', () => {
  it("reads the dirt at its part's place in the atlas", () => {
    const l = look();
    const mat = new THREE.MeshStandardMaterial();
    patchMeshDirtMaterial(mat, l, { part: 1 });
    const s = compile(mat);
    expect(s.uniforms.uPartUv.value).toBe(l.atlas.uv[1]);
    expect(s.uniforms.uMask).toBe(l.mask);
    expect(s.uniforms.uPattern.value).toBe(l.atlas.pattern);
    expect(s.uniforms.uReplayMap).toBe(l.replay);
    expect(s.uniforms.uReplay).toBe(l.finale.replay);
    expect(s.vertexShader).toContain('attribute vec2 dirtUv;');
    expect(s.vertexShader).toContain('vDirtUv = dirtUv * uPartUv.zw + uPartUv.xy;');
  });

  it('patches every chunk it needs: the dirt, the glints and glow, the wet sheen', () => {
    const mat = new THREE.MeshStandardMaterial();
    patchMeshDirtMaterial(mat, look(), { part: 0 });
    const s = compile(mat);
    expect(s.fragmentShader).toContain('diffuseColor.rgb = w_col;');
    expect(s.fragmentShader).toContain('totalEmissiveRadiance += uGlowColor');
    expect(s.fragmentShader).toContain('roughnessFactor = mix(mix(roughnessFactor');
    expect(s.vertexShader).toContain('vDirtPos = dirtPos;');
  });

  it("paints the dirt in the level's own colors", () => {
    const mat = new THREE.MeshStandardMaterial();
    patchMeshDirtMaterial(mat, look(), { part: 0, paint: 'w_mud = vec3(0.1, 0.2, 0.3);' });
    expect(compile(mat).fragmentShader).toContain('w_mud = vec3(0.1, 0.2, 0.3);');
  });

  it('lays what is under the dirt after its colors, where dirt showed at the start, and only when there is some', () => {
    const plain = new THREE.MeshStandardMaterial();
    const hidden = new THREE.MeshStandardMaterial();
    patchMeshDirtMaterial(plain, look(), { part: 0 });
    const under = { pars: 'uniform float uSecret;', main: 'w_clean = vec3(w_was);', uniforms: { uSecret: { value: 1 } } };
    patchMeshDirtMaterial(hidden, look(), { part: 0, under });
    const s = compile(hidden);
    expect(s.fragmentShader).toContain('uniform float uSecret;');
    expect(s.uniforms.uSecret.value).toBe(1);
    const f = s.fragmentShader;
    expect(f.indexOf('float w_was')).toBeGreaterThan(f.indexOf('w_mud = w_mudTex;'));
    expect(f.indexOf('w_clean = vec3(w_was);')).toBeGreaterThan(f.indexOf('float w_was'));
    expect(f.indexOf('w_clean = vec3(w_was);')).toBeLessThan(f.indexOf('vec3 w_col = mix(w_clean'));
    expect(compile(plain).fragmentShader).not.toContain('w_was');
    expect(hidden.customProgramCacheKey()).not.toBe(plain.customProgramCacheKey());
  });

  it("keeps its programs apart from the box dirt's, and one paint's from another's", () => {
    const a = new THREE.MeshStandardMaterial();
    const b = new THREE.MeshStandardMaterial();
    const c = new THREE.MeshStandardMaterial();
    patchMeshDirtMaterial(a, look(), { part: 0 });
    patchMeshDirtMaterial(b, look(), { part: 1 });
    patchMeshDirtMaterial(c, look(), { part: 0, paint: 'w_mud = vec3(0.0);' });
    expect(a.customProgramCacheKey()).toMatch(/^mesh-dirt/);
    expect(b.customProgramCacheKey()).toBe(a.customProgramCacheKey());
    expect(c.customProgramCacheKey()).not.toBe(a.customProgramCacheKey());
  });
});
