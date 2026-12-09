import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LEVELS } from '../levels';
import { TABLE } from '../props';
import { BACKDROPS, BASES, buildBase, HOME, lookFor } from './looks';
import { World } from './world';

const own = { look: { base: 'trunk', backdrop: 'garden' } } as const;

describe('level looks', () => {
  it('gives every level a base and a world from the tables', () => {
    for (const level of LEVELS) {
      const look = lookFor(level);
      expect(Object.keys(BASES), level.id).toContain(look.base);
      expect(Object.keys(BACKDROPS), level.id).toContain(look.backdrop);
    }
  });

  it('keeps Alex’s pick for the garden wall: the garden chunk on a desk by a window', () => {
    expect(lookFor(LEVELS.find((l) => l.id === 'wall')!)).toEqual({ base: 'soil', backdrop: 'window' });
  });

  it('stands a level that names no look where the shelf stands', () => {
    expect(lookFor({})).toEqual(HOME);
    expect(lookFor(null)).toEqual(HOME);
  });

  it('tries another base or world when the address asks for one', () => {
    expect(lookFor(own, '?level=pig&base=soil')).toEqual({ base: 'soil', backdrop: 'garden' });
    expect(lookFor(own, '?bg=sky&shot')).toEqual({ base: 'trunk', backdrop: 'sky' });
    expect(lookFor(own, '?base=wood&bg=window')).toEqual({ base: 'wood', backdrop: 'window' });
  });

  it('ignores names the tables do not have, and never reads the object prototype', () => {
    expect(lookFor(own, '?base=marble&bg=toString')).toEqual(own.look);
  });

  it('keeps the shelf in its own world whatever the address says', () => {
    expect(lookFor(null, '?base=trunk&bg=sky')).toEqual(HOME);
  });

  it('labels every base and world for people', () => {
    for (const t of [BASES, BACKDROPS]) for (const row of Object.values(t)) expect(row.label.length).toBeGreaterThan(3);
  });

  it('lets the stream land on the desk, and over the clouds only down the base’s side', () => {
    const onDesk = buildBase({ base: 'wood', backdrop: 'window' }, { wet: [] });
    expect(onDesk.footing).toEqual({ bottom: onDesk.bottom, floorR: 20 });
    const inSky = buildBase({ base: 'wood', backdrop: 'sky' }, { wet: [] });
    expect(inSky.footing.floorR).toBe(0);
  });

  it('builds every base with its top at the table top, its side about a meter out and its bottom under it', () => {
    for (const id of Object.keys(BASES) as (keyof typeof BASES)[]) {
      const base = buildBase({ base: id, backdrop: 'window' }, { wet: [{ x: 0, z: 0.2, r: 0.1 }], wallZ: -0.12, under: 0.5 });
      expect(base.bottom, id).toBeLessThanOrEqual(0);
      // Its solid shapes, not the blades and pebbles scattered over them.
      const solid: THREE.Object3D[] = [];
      base.group.traverse((o) => (o as THREE.Mesh).isMesh && !(o as THREE.InstancedMesh).isInstancedMesh && solid.push(o));
      const down = new THREE.Raycaster(new THREE.Vector3(0.3, 2, 0.2), new THREE.Vector3(0, -1, 0));
      expect(down.intersectObjects(solid)[0]?.point.y, id).toBeCloseTo(TABLE.H, 2);
      const box = new THREE.Box3();
      for (const o of solid) box.expandByObject(o);
      expect(box.min.y, id).toBeCloseTo(base.bottom, 2);
      expect(box.max.x, id).toBeGreaterThan(0.95);
      expect(box.max.x, id).toBeLessThan(1.1);
    }
  });
});

describe('the world around the table', () => {
  /** A world that is never painted: the tests only swap names. */
  const stubbed = () => {
    const scene = new THREE.Scene();
    const built: string[] = [];
    const world = new World(scene);
    const fake = (id: string) => () => {
      built.push(id);
      return { group: new THREE.Group(), background: new THREE.Color(id === 'sky' ? '#88aaff' : '#eeddcc'), hemi: { sky: '#ffffff', ground: '#808080', intensity: id === 'sky' ? 0.5 : 0.25 }, env: 0.3 };
    };
    const saved = Object.fromEntries(Object.entries(BACKDROPS).map(([id, row]) => [id, row.build]));
    for (const [id, row] of Object.entries(BACKDROPS)) (row as { build: () => unknown }).build = fake(id);
    const restore = () => {
      for (const [id, row] of Object.entries(BACKDROPS)) (row as { build: unknown }).build = saved[id];
    };
    return { scene, world, built, restore };
  };

  it('puts up the shelf’s world, then a level’s, and builds each only once', () => {
    const { scene, world, built, restore } = stubbed();
    try {
      world.apply(null);
      expect(world.current).toBe('window');
      world.apply({ look: { base: 'soil', backdrop: 'sky' } });
      expect(world.current).toBe('sky');
      expect(scene.background).toEqual(new THREE.Color('#88aaff'));
      expect(world.ambient.r).toBeCloseTo(0.5);
      world.apply(null);
      world.apply({ look: { base: 'soil', backdrop: 'sky' } });
      expect(built).toEqual(['window', 'sky']);
      // Only the world that stands is in the scene, with the fill light.
      const groups = scene.children.filter((c) => (c as THREE.Group).isGroup);
      expect(groups).toHaveLength(1);
      expect(scene.children.filter((c) => (c as THREE.HemisphereLight).isHemisphereLight)).toHaveLength(1);
    } finally {
      restore();
    }
  });

  it('does nothing when the world already stands', () => {
    const { world, restore } = stubbed();
    try {
      let swaps = 0;
      world.onChange = () => swaps++;
      world.apply(null);
      world.apply(null);
      world.apply({});
      expect(swaps).toBe(1);
    } finally {
      restore();
    }
  });
});
