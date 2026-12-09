import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ShadowCache } from './shadowCache';

/** A scene like the game's: a turntable carrying shadow casters, a water drop that casts none. */
function world() {
  const scene = new THREE.Scene();
  const turntable = new THREE.Group();
  scene.add(turntable);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  wall.castShadow = true;
  const drop = new THREE.Mesh(new THREE.SphereGeometry(), new THREE.MeshStandardMaterial());
  turntable.add(wall, drop);
  const renderer = { shadowMap: { autoUpdate: true, needsUpdate: false } };
  return { scene, turntable, wall, drop, renderer, cache: new ShadowCache(renderer) };
}

/** Runs a frame: the cache decides, then the renderer draws (which consumes needsUpdate). Returns whether it re-rendered. */
function frame(w: ReturnType<typeof world>, washing = false): boolean {
  w.cache.update(w.scene, washing);
  const drew = w.renderer.shadowMap.needsUpdate;
  w.renderer.shadowMap.needsUpdate = false;
  return drew;
}

describe('ShadowCache', () => {
  it('takes the shadow map off auto update, and draws it on the first frame', () => {
    const w = world();
    expect(w.renderer.shadowMap.autoUpdate).toBe(false);
    expect(frame(w)).toBe(true);
  });

  it('leaves the shadow map alone while nothing that casts a shadow moves', () => {
    const w = world();
    frame(w);
    for (let i = 0; i < 30; i++) expect(frame(w)).toBe(false);
  });

  it('redraws it on the frame the table turns, and stops once the table is still', () => {
    const w = world();
    frame(w);
    w.turntable.rotation.y = 0.1;
    expect(frame(w)).toBe(true);
    w.turntable.rotation.y = 0.2;
    expect(frame(w)).toBe(true);
    expect(frame(w)).toBe(false);
  });

  it('redraws it when a caster is hidden or shown, or a new one appears', () => {
    const w = world();
    frame(w);
    w.wall.visible = false;
    expect(frame(w)).toBe(true);
    expect(frame(w)).toBe(false);
    w.wall.visible = true;
    expect(frame(w)).toBe(true);
    const bench = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    bench.castShadow = true;
    w.turntable.add(bench);
    expect(frame(w)).toBe(true);
  });

  it('ignores things that cast no shadow, like the water', () => {
    const w = world();
    frame(w);
    for (let i = 0; i < 10; i++) {
      w.drop.position.x = i;
      expect(frame(w)).toBe(false);
    }
  });

  it('redraws it every other frame while the dirt changes, and once more when the washing stops', () => {
    const w = world();
    frame(w);
    const drew = Array.from({ length: 8 }, () => frame(w, true));
    expect(drew.filter(Boolean)).toHaveLength(4);
    expect(drew.some((d, i) => d && drew[i + 1])).toBe(false);
    expect(frame(w)).toBe(true);
    expect(frame(w)).toBe(false);
  });

  it('redraws it when asked (the dirt laid down afresh or put back from a save)', () => {
    const w = world();
    frame(w);
    w.cache.refresh();
    expect(frame(w)).toBe(true);
    expect(frame(w)).toBe(false);
  });
});
