import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ATLAS, atlasUniforms, atlasUv, blockPatches, layoutAtlas, patchAxis, patchCoords, type Frame } from './atlas';
import { FRAME, frameOccluders, hidden, wallFrames } from '../level1/frames';
import { HEADER, WALL, wallHeight } from '../wall';
import { TABLE } from '../props';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = v(0, 1, 0);
const FRONT = v(0, 0, 1);

/** Stand-ins for the bench and the lamp, the size of the built ones. */
const props: Frame[] = [
  { id: FRAME.bench, name: 'bench', min: v(-0.152, 0, -0.082), max: v(0.152, 0.238, 0.055), texel: 0.0015, axes: [4, 0, 1, 5, 2], topMin: -1 },
  { id: FRAME.lamp, name: 'lamp', min: v(-0.042, 0, -0.042), max: v(0.042, 0.605, 0.042), texel: 0.0015, axes: [4, 0, 1, 5, 2], topMin: 0.54 },
];
const frames = [...wallFrames(), ...props];
const patches = layoutAtlas(frames);
const patchOf = (frame: number, axis: number) => patches.find((p) => p.frame === frame && p.axis === axis)!;

describe('dirt atlas', () => {
  it('packs every face of the level inside the atlas, block-aligned, without overlaps', () => {
    expect(patches.length).toBe(3 + 5 + 5 + 5 + 5);
    for (const p of patches) {
      expect(p.rect.x % ATLAS.block).toBe(0);
      expect(p.rect.y % ATLAS.block).toBe(0);
      expect(p.rect.x + p.rect.w).toBeLessThanOrEqual(ATLAS.W);
      expect(p.rect.y + p.rect.h).toBeLessThanOrEqual(ATLAS.H);
    }
    for (const a of patches) {
      for (const b of patches) {
        if (a === b) continue;
        const apart =
          a.rect.x + a.rect.w <= b.rect.x || b.rect.x + b.rect.w <= a.rect.x || a.rect.y + a.rect.h <= b.rect.y || b.rect.y + b.rect.h <= a.rect.y;
        expect(apart).toBe(true);
      }
    }
  });

  it('keeps the mural face as fine as before: 1.25 mm per texel or finer', () => {
    const front = patchOf(FRAME.wall, 4);
    expect(front.size.x / (front.rect.w - 2 * ATLAS.gutter)).toBeLessThanOrEqual(0.00125);
    expect(front.size.y / (front.rect.h - 2 * ATLAS.gutter)).toBeLessThanOrEqual(0.00125);
  });

  it('maps the wall front by face coordinates: the middle of the face to the middle of its patch', () => {
    const front = patchOf(FRAME.wall, 4);
    const top = frames[FRAME.wall].max.y;
    const c = patchCoords(frames[FRAME.wall], front, v(0, top / 2, WALL.T / 2));
    expect(c.x).toBeCloseTo(0.5, 6);
    expect(c.y).toBeCloseTo(0.5, 6);
    const uv = atlasUv(frames, patches, FRAME.wall, v(-WALL.W / 2, 0, WALL.T / 2), FRONT);
    expect(uv.x * ATLAS.W).toBeCloseTo(front.rect.x + ATLAS.gutter, 4);
    expect(uv.y * ATLAS.H).toBeCloseTo(front.rect.y + ATLAS.gutter, 4);
  });

  it('serves up-facing points from the top patch only above topMin; lower ledges use the nearest side', () => {
    const wall = frames[FRAME.wall];
    expect(patchAxis(wall, v(0.1, wall.max.y - 0.002, 0), UP)).toBe(2);
    // The top of a brick in the top course, just behind the front face, is under the header row.
    expect(patchAxis(wall, v(0.1, wallHeight(), WALL.T / 2 - 0.01), UP)).toBe(4);
    expect(patchAxis(wall, v(0.1, wallHeight(), -WALL.T / 2 + 0.01), UP)).toBe(5);
    // Down-facing points never get a patch of their own.
    expect(patchAxis(wall, v(0.1, 0.3, WALL.T / 2 - 0.01), v(0, -1, 0))).toBe(4);
  });

  it('puts the front of a pillar on the pillar’s own patch, and the wall’s ends on its nearest face', () => {
    const cx = -(WALL.W / 2 + WALL.pillar / 2);
    const p = v(cx, 0.4, WALL.pillar / 2);
    expect(patchAxis(frames[FRAME.pillarL], p, FRONT)).toBe(4);
    // The wall has no end patches: a brick end in a joint near the front reads the front.
    expect(patchAxis(frames[FRAME.wall], v(0.2, 0.4, WALL.T / 2 - 0.004), v(1, 0, 0))).toBe(4);
  });

  it('gives every block of a patch to that patch and leaves the rest empty', () => {
    const blocks = blockPatches(patches);
    const bw = ATLAS.W / ATLAS.block;
    let owned = 0;
    for (const p of patches) {
      owned += (p.rect.w / ATLAS.block) * (p.rect.h / ATLAS.block);
      expect(blocks[(p.rect.y / ATLAS.block) * bw + p.rect.x / ATLAS.block]).toBe(p.index);
      expect(blocks[((p.rect.y + p.rect.h) / ATLAS.block - 1) * bw + (p.rect.x + p.rect.w) / ATLAS.block - 1]).toBe(p.index);
    }
    expect(blocks.filter((b) => b >= 0).length).toBe(owned);
  });

  it('gives the shaders tables that reproduce the patch coordinates', () => {
    const u = atlasUniforms(frames, patches);
    for (const p of patches) {
      const f = frames[p.frame];
      const q = new THREE.Vector3().lerpVectors(f.min, f.max, 0.37);
      const local = q.clone().sub(f.min);
      const want = patchCoords(f, p, q);
      const PU = u.uPU.value[p.index];
      const PV = u.uPV.value[p.index];
      expect(local.dot(new THREE.Vector3(PU.x, PU.y, PU.z)) + PU.w).toBeCloseTo(want.x, 6);
      expect(local.dot(new THREE.Vector3(PV.x, PV.y, PV.z)) + PV.w).toBeCloseTo(want.y, 6);
      const packed = u.uFPatch.value[p.frame * 2 + Math.floor(p.axis / 4)];
      expect([packed.x, packed.y, packed.z, packed.w][p.axis % 4]).toBe(p.index);
    }
  });

  it('excludes texels inside another solid: a pillar’s inner side behind the wall', () => {
    const wallZ = -0.12;
    const occ = frameOccluders(wallZ)[FRAME.pillarL];
    const innerX = -WALL.W / 2;
    // Where the wall meets the pillar: hidden.
    expect(hidden(v(innerX - 0.001, TABLE.H + 0.4, wallZ), occ)).toBe(true);
    // The strip of the inner side in front of the wall, and the part above the header row: visible.
    expect(hidden(v(innerX - 0.001, TABLE.H + 0.4, wallZ + WALL.T / 2 + 0.012), occ)).toBe(false);
    expect(hidden(v(innerX - 0.001, TABLE.H + wallHeight() + HEADER.y + HEADER.h / 2 + 0.01, wallZ), occ)).toBe(false);
    // Nothing hides the wall itself.
    expect(frameOccluders(wallZ)[FRAME.wall].length).toBe(0);
  });
});
