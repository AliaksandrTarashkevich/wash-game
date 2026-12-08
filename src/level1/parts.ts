import type { Frame, Patch } from '../dirt/atlas';
import { MURAL, wallHeight } from '../wall';
import { FRAME } from './frames';
import muralParts from './muralParts.json';

/** The parts of level 1: the mural's seven pictures, then the pieces of the diorama. Each chimes when it's clean. */
export const PART = {
  sun: 0,
  balloon: 1,
  clouds: 2,
  sky: 3,
  hills: 4,
  path: 5,
  bicycle: 6,
  wallTop: 7,
  back: 8,
  pillarL: 9,
  pillarR: 10,
  bench: 11,
  lamp: 12,
} as const;

export const PARTS: { id: number; name: string }[] = [
  'Sun', 'Balloon', 'Clouds', 'Sky', 'Hills', 'Path', 'Bicycle',
  'Wall top', 'Back of the wall', 'Left pillar', 'Right pillar', 'Bench', 'Lamp post',
].map((name, id) => ({ id, name }));

/** The mural's pictures as a coarse map, one digit (the part) per cell, rows from the top. Made by tools/mural/parts.py. */
const MAP = muralParts as { cell: number; rows: string[] };

/** The mural picture at a pixel of the mural (from its top-left corner); off the picture, the nearest edge. */
export function muralPartAt(px: number, py: number): number {
  const row = MAP.rows[Math.min(MAP.rows.length - 1, Math.max(0, Math.floor(py / MAP.cell)))];
  return row.charCodeAt(Math.min(row.length - 1, Math.max(0, Math.floor(px / MAP.cell)))) - 48;
}

/** The part at a point of a patch, given as 0–1 across it (u) and up it (v): the level's PartAt. */
export function partOf(f: Frame, p: Patch, u: number, v: number): number {
  if (f.id === FRAME.pillarL) return PART.pillarL;
  if (f.id === FRAME.pillarR) return PART.pillarR;
  if (f.id === FRAME.bench) return PART.bench;
  if (f.id === FRAME.lamp) return PART.lamp;
  // The wall. Its header row is the wall top, on the front and the back too.
  const y = v * p.size.y;
  if (p.axis === 2 || y > wallHeight()) return PART.wallTop;
  if (p.axis === 5) return PART.back;
  return muralPartAt((u * p.size.x) / MURAL.px, MURAL.bottom - y / MURAL.px);
}
