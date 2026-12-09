/**
 * How a level stands on the shelf: its figurine. A level gets one without a line of shelf code. Once it is in LEVELS
 * (levels/index.ts), the shelf builds it with the others at load (shelf/rig.ts) and stands its whole diorama in its
 * place, scaled down to fit (spots.ts figurineScale), its dirt as the player left it:
 * - a half-washed save: half-washed, just as it was;
 * - else, if it was ever done (best stars ≥ 1): clean, every part snapped clean and its own delight on (react(60): the
 *   wall's lamp lit);
 * - else: its dirt as the level starts.
 * A click flies that same diorama to the table: the figurine is the level, so it can't look different from it.
 *
 * Its place on the shelf is the level's id in SHELF_ORDER (spots.ts); until the level is built, a dark silhouette
 * (COMING, silhouette.ts) holds it. A level may say more about its figurine through Diorama.figurine.
 */
export interface Figurine {
  /** How far it stands turned on its plank, in radians, the way the table turns it (the wall: 0.32, its side in view). */
  yaw?: number;
  /**
   * For a level whose figurine is not just itself made small (the dishes: a small stack of plates on the shelf, laid
   * out on the counter at the table). Puts the level's own pieces where they stand at `atTable`: 0 on the shelf, 1 at
   * the table, rising evenly through the flight there (falling on the way back), so they can move as it flies.
   * build() leaves them as they stand at the table; the shelf calls arrange(0) once the dirt is laid out, before it
   * measures the figurine, and then whenever the value changes. Same value, same pose: it keeps no time of its own.
   */
  arrange?(atTable: number): void;
}
