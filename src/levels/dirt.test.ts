import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MeshAtlas, washParts } from '../dirt/meshAtlas';
import { MeshHit } from '../spray/meshHit';
import { atlasUv, layoutAtlas } from '../dirt/atlas';
import { FRAME, wallFrames } from '../level1/frames';
import { boxUvAt, meshLayoutKey, meshUvAt } from './dirt';

/** A 1 m square facing +z, its second unwrap the same as its first, as a washable part. */
function square(key: string, z: number): THREE.Mesh {
  const g = new THREE.PlaneGeometry(1, 1);
  g.setAttribute('uv1', g.getAttribute('uv').clone());
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial());
  m.position.z = z;
  m.userData.washPart = key;
  return m;
}

function scene(scale?: number) {
  const root = new THREE.Group();
  const a = square('a', 0);
  const b = square('b', 0.01);
  root.add(a, b);
  root.updateMatrixWorld(true);
  const atlas = new MeshAtlas(washParts(root, () => 100), { width: 2048, height: 1024, space: root, scale });
  const hits = new MeshHit([{ mesh: a, key: 'a' }, { mesh: b, key: 'b' }], root);
  return { root, atlas, hits };
}

describe('meshUvAt', () => {
  it("finds a point's texel through its part's own unwrap", () => {
    const { atlas, hits } = scene();
    // Part a's square sits at the atlas's corner: its texels from 2 to 110 on both axes (gutter 2, side 112).
    const uv = meshUvAt(atlas, hits)(0, new THREE.Vector3(0.25, 0.25, 0));
    // On the square, (0.25, 0.25) is uv1 (0.75, 0.75).
    expect(uv.x).toBeCloseTo((2 + 0.75 * 108) / 2048, 6);
    expect(uv.y).toBeCloseTo((2 + 0.75 * 108) / 1024, 6);
  });

  it('reads the part asked for, even with another one nearer', () => {
    const { atlas, hits } = scene();
    const t = atlas.uv[1];
    const uv = meshUvAt(atlas, hits)(1, new THREE.Vector3(0.25, 0.25, 0));
    expect(uv.x).toBeCloseTo(0.75 * t.z + t.x, 6);
    expect(uv.y).toBeCloseTo(0.75 * t.w + t.y, 6);
  });

  it('finds the texel on whichever part is nearest when none is named: one stroke runs on across part seams', () => {
    const { atlas, hits } = scene();
    const t = atlas.uv[1];
    // Part b stands 1 cm in front of part a: a point on b's face is on b.
    const uv = meshUvAt(atlas, hits)(null, new THREE.Vector3(0.25, 0.25, 0.01));
    expect(uv.x).toBeCloseTo(0.75 * t.z + t.x, 6);
    expect(uv.y).toBeCloseTo(0.75 * t.w + t.y, 6);
  });

  it('has no texel for a point far from the part', () => {
    const { atlas, hits } = scene();
    expect(() => meshUvAt(atlas, hits)(0, new THREE.Vector3(0, 0, 0.5))).toThrow(/part a/);
  });
});

describe('meshLayoutKey', () => {
  it('names a layout the same each time, and another layout otherwise, so a save from it is dropped', () => {
    expect(meshLayoutKey(scene().atlas)).toBe(meshLayoutKey(scene().atlas));
    expect(meshLayoutKey(scene(0.5).atlas)).not.toBe(meshLayoutKey(scene().atlas));
  });
});

describe('boxUvAt', () => {
  it("finds a point on the table through its frame's root, as the atlas holds the frame's points", () => {
    const frames = wallFrames();
    const patches = layoutAtlas(frames);
    const root = new THREE.Group();
    root.position.set(0.2, 0.05, -0.3);
    root.rotation.y = 0.4;
    root.updateMatrix();
    const uvAt = boxUvAt(frames, patches, [{ frame: frames[FRAME.wall], root }]);
    // A point of the wall's front, in the wall's own space and then on the table.
    const local = new THREE.Vector3(0.1, 0.6, frames[FRAME.wall].max.z);
    const n = new THREE.Vector3(0, 0, 1);
    const want = atlasUv(frames, patches, FRAME.wall, local, n);
    const got = uvAt(FRAME.wall, local.clone().applyMatrix4(root.matrix), n.clone().transformDirection(root.matrix));
    expect(got.x).toBeCloseTo(want.x, 6);
    expect(got.y).toBeCloseTo(want.y, 6);
    // Taken as the wall's own point, the same table point lands somewhere else.
    expect(atlasUv(frames, patches, FRAME.wall, local.clone().applyMatrix4(root.matrix), n).distanceTo(want)).toBeGreaterThan(0.01);
  });
});
