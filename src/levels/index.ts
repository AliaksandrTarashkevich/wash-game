import { gardenWall } from '../level1/level';
import { muddyPig } from '../level2/level';
import { cottage } from '../level3/level';
import { muddyDog } from '../level4/level';
import type { Level } from './level';

/** Every level, in the order they are played: the wall, then the pig, then the cottage, then the puppy. */
export const LEVELS: Level[] = [gardenWall, muddyPig, cottage, muddyDog];

/** The level an address names with ?level=<id>; the first level when it names none, or one there isn't. */
export function levelFor(search: string, levels: Level[] = LEVELS): Level {
  const id = new URLSearchParams(search).get('level');
  return levels.find((l) => l.id === id) ?? levels[0];
}
