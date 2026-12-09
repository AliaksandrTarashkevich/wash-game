/** Where the stars are kept in the browser: one record for all levels, by level id. */
const KEY = 'wash-game.stars';

/**
 * The best stars each level has earned, for the plaques on the shelf. They live in localStorage, so they outlast the
 * level's own save (which is dropped once the level is done). Without storage (private mode) they last for the visit.
 */
export class BestStars {
  private readonly stars: Record<string, number>;

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null) {
    this.stars = read(storage);
  }

  /** The best stars a level has earned: 0 if it was never finished. */
  get(id: string): number {
    return this.stars[id] ?? 0;
  }

  /** Keeps `stars` if they beat the level's best; true if they did. */
  record(id: string, stars: number): boolean {
    if (stars <= this.get(id)) return false;
    this.stars[id] = stars;
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.stars));
    } catch {
      // Full or blocked: the stars still count for this visit.
    }
    return true;
  }
}

function read(storage: Pick<Storage, 'getItem'> | null): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(KEY) ?? '{}');
    if (typeof parsed !== 'object' || parsed === null) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === 'number'));
  } catch {
    return {};
  }
}
