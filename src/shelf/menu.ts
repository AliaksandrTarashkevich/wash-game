import { UPCOMING, type Spot } from './spots';

/** The ribbon across the cloth over a level not built yet. */
export const RIBBON = 'Coming soon';

/** The hint when a covered spot is clicked: what waits under the cloth. */
export function soonHint(spot: Spot): string {
  const coming = UPCOMING[spot.id];
  return coming ? `${coming} is coming soon` : RIBBON;
}
