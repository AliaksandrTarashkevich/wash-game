import { describe, expect, it } from 'vitest';
import { soonHint } from './menu';
import { shelfSpots } from './spots';

const wall = { id: 'wall', title: 'Garden wall' };

describe('a click on a covered spot', () => {
  it('says what waits under the cloth', () => {
    const [, p, c] = shelfSpots([wall], 'wall');
    expect(soonHint(p)).toBe('Muddy pig is coming soon');
    expect(soonHint(c)).toBe('Cottage is coming soon');
  });

  it('says only "Coming soon" when it knows nothing of what is coming', () => {
    const [, boat] = shelfSpots([wall], 'wall', ['wall', 'boat']);
    expect(soonHint(boat)).toBe('Coming soon');
  });
});
