import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ATLAS, blockPatches, layoutAtlas, type Frame } from '../dirt/atlas';
import { FRAME, wallFrames } from './frames';
import { wallHeight } from '../wall';
import { blockArea, blockParts } from '../parts';
import { PART, PARTS, muralPartAt, partOf } from './parts';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** Stand-ins for the bench and the lamp, the size of the built ones. */
const props: Frame[] = [
  { id: FRAME.bench, name: 'bench', min: v(-0.152, 0, -0.082), max: v(0.152, 0.238, 0.055), texel: 0.0015, axes: [4, 0, 1, 5, 2], topMin: -1 },
  { id: FRAME.lamp, name: 'lamp', min: v(-0.042, 0, -0.042), max: v(0.042, 0.605, 0.042), texel: 0.0015, axes: [4, 0, 1, 5, 2], topMin: 0.54 },
];
const frames = [...wallFrames(), ...props];
const patches = layoutAtlas(frames);
const parts = blockParts(frames, patches, partOf);
const bw = ATLAS.W / ATLAS.block;
const patchOf = (frame: number, axis: number) => patches.find((p) => p.frame === frame && p.axis === axis)!;

/** The part of the block holding a point of a patch, in meters from the patch's lower-left corner. */
function partAt(frame: number, axis: number, x: number, y: number): number {
  const p = patchOf(frame, axis);
  const g = ATLAS.gutter;
  const tx = p.rect.x + g + (x / p.size.x) * (p.rect.w - 2 * g);
  const ty = p.rect.y + g + (y / p.size.y) * (p.rect.h - 2 * g);
  return parts[Math.floor(ty / ATLAS.block) * bw + Math.floor(tx / ATLAS.block)];
}

describe('level 1 parts', () => {
  it('lists 13 parts, the mural pictures first, ids in order', () => {
    expect(PARTS.map((p) => p.name)).toEqual([
      'Sun', 'Balloon', 'Clouds', 'Sky', 'Hills', 'Path', 'Bicycle',
      'Wall top', 'Back of the wall', 'Left pillar', 'Right pillar', 'Bench', 'Lamp post',
    ]);
    PARTS.forEach((p, i) => expect(p.id).toBe(i));
  });

  it('finds the pictures on the mural (mural px from the top-left)', () => {
    expect(muralPartAt(947, 256)).toBe(PART.sun); // the sun's centre
    expect(muralPartAt(892, 721)).toBe(PART.bicycle); // the saddle
    expect(muralPartAt(237, 330)).toBe(PART.balloon); // the basket
    expect(muralPartAt(237, 140)).toBe(PART.balloon); // the envelope
    expect(muralPartAt(518, 141)).toBe(PART.clouds);
    expect(muralPartAt(1363, 134)).toBe(PART.clouds);
    expect(muralPartAt(60, 60)).toBe(PART.sky);
    expect(muralPartAt(537, 896)).toBe(PART.path);
    expect(muralPartAt(60, 700)).toBe(PART.hills);
    // Off the picture: the nearest edge.
    expect(muralPartAt(-5, 2000)).toBe(muralPartAt(0, 1023));
  });

  it('a block at the bottom-left corner of the mural is Hills', () => {
    const front = patchOf(FRAME.wall, 4);
    expect(parts[(front.rect.y / ATLAS.block) * bw + front.rect.x / ATLAS.block]).toBe(PART.hills);
    expect(partAt(FRAME.wall, 4, 0.01, 0.01)).toBe(PART.hills);
  });

  it('the header row belongs to the wall top, front and back; the rest of the back is the back', () => {
    const H = wallHeight();
    expect(partAt(FRAME.wall, 4, 0.6, H + 0.03)).toBe(PART.wallTop);
    expect(partAt(FRAME.wall, 5, 0.6, H + 0.03)).toBe(PART.wallTop);
    expect(partAt(FRAME.wall, 2, 0.6, 0.05)).toBe(PART.wallTop);
    expect(partAt(FRAME.wall, 5, 0.6, 0.4)).toBe(PART.back);
    expect(partAt(FRAME.pillarL, 0, 0.05, 0.3)).toBe(PART.pillarL);
    expect(partAt(FRAME.pillarR, 2, 0.05, 0.05)).toBe(PART.pillarR);
    expect(partAt(FRAME.bench, 4, 0.1, 0.1)).toBe(PART.bench);
    expect(partAt(FRAME.lamp, 1, 0.04, 0.3)).toBe(PART.lamp);
  });

  it('every part has blocks, and blocks outside the patches have none', () => {
    for (const p of PARTS) expect(parts.includes(p.id)).toBe(true);
    const patchOfBlock = blockPatches(patches);
    patchOfBlock.forEach((pi, b) => expect(parts[b] < 0).toBe(pi < 0));
  });

  it('weighs a block by the area of its texels: the back of the wall is coarser than the mural', () => {
    const area = blockArea(patches);
    const at = (frame: number, axis: number) => {
      const p = patchOf(frame, axis);
      return area[(p.rect.y / ATLAS.block + 1) * bw + p.rect.x / ATLAS.block + 1];
    };
    // Patches round up to whole blocks, so texels come out a little finer than asked.
    expect(at(FRAME.wall, 4) / 0.00125 ** 2).toBeCloseTo(1, 1);
    expect(at(FRAME.wall, 5) / at(FRAME.wall, 4)).toBeCloseTo(4, 0);
    expect(area[blockPatches(patches).indexOf(-1)]).toBe(0);
  });
});
