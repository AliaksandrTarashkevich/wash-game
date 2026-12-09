import { describe, expect, it } from 'vitest';
import {
  FINGERS,
  HINTS,
  HINTS_KEY,
  HINT_ORDER,
  HINT_TIME,
  Hints,
  ICON_LOOP,
  hintSegments,
  hintText,
  hintsMode,
  iconPose,
  type HintChange,
  type HintIcon,
  type HintId,
  type HintInput,
} from './hints';

/** A browser's localStorage, in memory. */
function memory(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}

/** The game at the table, washing nothing yet: the wide fan, the view where it starts. */
const table = (more: Partial<HintInput> = {}): HintInput => ({
  at: 'table',
  busy: false,
  spraying: false,
  nozzle: 'fan25',
  percent: 0,
  partsDone: 0,
  view: { turn: 0, tilt: 0.2, zoom: 3 },
  water: 'now',
  picked: true,
  ...more,
});

/** Runs the hints for `seconds` in steps of 0.25 s (as the card polls them); `input` may change with the time. */
function run(h: Hints, seconds: number, input: HintInput | ((t: number) => HintInput)): HintChange[] {
  const out: HintChange[] = [];
  for (let t = 0; t < seconds - 1e-9; t += 0.25) out.push(...h.update(0.25, typeof input === 'function' ? input(t) : input));
  return out;
}
const shows = (changes: HintChange[]) => changes.filter((c) => c.kind === 'show').map((c) => c.id);

describe('the words of a hint', () => {
  it('splits a line into words and key caps', () => {
    expect(hintSegments('Swipe sideways, or hold [Q] [E]')).toEqual([
      { text: 'Swipe sideways, or hold ', key: false },
      { text: 'Q', key: true },
      { text: ' ', key: false },
      { text: 'E', key: true },
    ]);
    expect(hintSegments('[Space]')).toEqual([{ text: 'Space', key: true }]);
  });

  it('says "look around" when you walk, and leaves out W / S, which walk there', () => {
    expect(hintText('turn', 'table').title).toBe('Give it a spin');
    expect(hintText('turn', 'walk').title).toBe('Look around');
    expect(hintText('tilt', 'table').detail).toContain('[W] [S]');
    expect(hintText('tilt', 'walk').detail).not.toContain('[W]');
  });

  it('keeps every hint short, with a picture', () => {
    for (const id of HINT_ORDER) {
      const t = HINTS[id].text;
      expect(t.title.length).toBeLessThanOrEqual(26);
      expect(hintSegments(t.detail).map((s) => s.text).join('').length).toBeLessThanOrEqual(52);
      expect(t.icon in ICON_LOOP).toBe(true);
    }
  });

  it('counts the waters V switches between', () => {
    expect(hintText('water', 'table').detail).toBe('Press [V] to switch between 6 styles');
  });
});

describe('the address', () => {
  it('shows hints, except in fixed-size frames unless it asks', () => {
    expect(hintsMode('', false)).toEqual({ on: true, reset: false });
    expect(hintsMode('?shot', true)).toEqual({ on: false, reset: false });
    expect(hintsMode('?shot&hints', true)).toEqual({ on: true, reset: false });
  });

  it('forgets the hints seen with ?hints=reset, and shows none with ?hints=off', () => {
    expect(hintsMode('?hints=reset', false)).toEqual({ on: true, reset: true });
    expect(hintsMode('?hints=off', false)).toEqual({ on: false, reset: false });
  });
});

describe('a hint at the moment it helps', () => {
  it('asks to spray after a few seconds at the table without spraying', () => {
    const h = new Hints(memory());
    expect(shows(run(h, HINT_TIME.spray - 0.5, table()))).toEqual([]);
    expect(shows(run(h, 1, table()))).toEqual(['spray']);
  });

  it('never asks someone who sprays', () => {
    const h = new Hints(memory(), {});
    expect(shows(run(h, 30, table({ spraying: true })))).not.toContain('spray');
    expect(h.isDone('spray')).toBe(true);
  });

  it('shows how to turn the model after 15 s of spraying without turning it', () => {
    const h = new Hints(memory());
    const changes = run(h, HINT_TIME.turn + 1, table({ spraying: true }));
    expect(shows(changes)).toEqual(['turn']);
    expect(changes.find((c) => c.kind === 'show')).toMatchObject({ text: { title: 'Give it a spin', icon: 'swipe' } });
  });

  it('never shows it to someone who has turned the model', () => {
    const h = new Hints(memory());
    const turning = (t: number) => table({ spraying: true, view: { turn: Math.min(t, 0.5), tilt: 0.2, zoom: 3 } });
    expect(shows(run(h, 30, turning))).not.toContain('turn');
    expect(h.isDone('turn')).toBe(true);
  });

  it("doesn't take the view moving by itself on landing for a turn", () => {
    const h = new Hints(memory());
    run(h, 2, { ...table(), at: 'away', view: { turn: 2, tilt: 0.5, zoom: 6 } });
    run(h, 1, table({ spraying: true }));
    expect(h.isDone('turn')).toBe(false);
    expect(h.isDone('tilt')).toBe(false);
  });

  it('shows tilt and zoom later, once turning is known, to someone who has done neither', () => {
    const h = new Hints(memory());
    const turned = (t: number) => table({ spraying: true, view: { turn: t > 1 ? 1 : 0, tilt: 0.2, zoom: 3 } });
    const changes = run(h, HINT_TIME.tilt + 1, turned);
    expect(shows(changes)).toEqual(['tilt']);
  });

  it("doesn't show tilt and zoom to someone who has zoomed", () => {
    const h = new Hints(memory());
    const zoomed = (t: number) => table({ spraying: true, view: { turn: t > 1 ? 1 : 0, tilt: 0.2, zoom: t > 2 ? 4 : 3 } });
    expect(shows(run(h, 60, zoomed))).not.toContain('tilt');
  });

  it('suggests another water after the first part comes clean', () => {
    const h = new Hints(memory());
    h.learn('turn');
    run(h, 10, table({ spraying: true }));
    expect(shows(run(h, 1, table({ spraying: true, partsDone: 1 })))).toEqual(['water']);
  });

  it('or after a minute at the table', () => {
    const h = new Hints(memory());
    for (const id of ['turn', 'tilt'] as HintId[]) h.learn(id);
    const changes = run(h, HINT_TIME.water + 1, table({ spraying: true }));
    expect(shows(changes)).toEqual(['water']);
  });

  it('not to someone who has pressed V', () => {
    const h = new Hints(memory());
    for (const id of ['turn', 'tilt'] as HintId[]) h.learn(id);
    expect(shows(run(h, 90, (t) => table({ spraying: true, water: t > 3 ? 'real' : 'now' })))).toEqual([]);
  });

  it('points at the wide fan after a big patch washed with the narrow jet', () => {
    const h = new Hints(memory());
    h.learn('turn');
    // 0.5% more of the level clean each second, with the jet: 4% after 8 s.
    const jet = (t: number) => table({ spraying: true, nozzle: 'jet0', percent: 0.5 * t });
    expect(shows(run(h, 7, jet))).toEqual([]);
    const changes = run(h, 3, (t) => jet(7 + t));
    expect(shows(changes)).toEqual(['fan']);
    expect(changes.find((c) => c.kind === 'show')).toMatchObject({ text: { icon: 'key2' } });
  });

  it("doesn't count a reading catching up (a restored save) as washing with the jet", () => {
    const h = new Hints(memory());
    h.learn('turn');
    expect(shows(run(h, 6, (t) => table({ spraying: true, nozzle: 'jet0', percent: t > 2 ? 40 : 0 })))).toEqual([]);
  });

  it('no longer needs the fan hint once the player goes back to the fan', () => {
    const h = new Hints(memory());
    run(h, 2, table({ nozzle: 'jet0', spraying: true }));
    run(h, 1, table({ nozzle: 'fan25', spraying: true }));
    expect(h.isDone('fan')).toBe(true);
  });

  it('shows the walk keys when a walked level lands, and the walk only there', () => {
    const h = new Hints(memory());
    expect(shows(run(h, 10, table({ spraying: true })))).not.toContain('walk');
    run(h, 2, table({ at: 'away' }));
    const changes = run(h, HINT_TIME.walk + 0.5, table({ at: 'walk', spraying: true }));
    expect(shows(changes)).toEqual(['walk']);
    expect(changes[0]).toMatchObject({ text: { title: 'Go for a walk', icon: 'wasd' } });
  });

  it('asks to click a model if nobody picks one on the shelf', () => {
    const h = new Hints(memory());
    const shelf = table({ at: 'shelf', picked: false });
    expect(shows(run(h, HINT_TIME.pick - 0.5, shelf))).toEqual([]);
    expect(shows(run(h, 1, shelf))).toEqual(['pick']);
  });

  it('not to someone who has picked one before', () => {
    const h = new Hints(memory());
    expect(shows(run(h, 30, table({ at: 'shelf', picked: true })))).toEqual([]);
  });

  it('on a level that soaps first, says so a second in, before anything else', () => {
    const h = new Hints(memory());
    const soap = table({ stage: 'soap' });
    expect(shows(run(h, HINT_TIME.soap - 0.25, soap))).toEqual([]);
    const changes = run(h, 0.5, soap);
    expect(shows(changes)).toEqual(['soap']);
    expect(changes[0]).toMatchObject({ text: { title: 'Soap first, then rinse', icon: 'foam' } });
  });

  it('never on a level without soap, and not once the rinse has begun', () => {
    const h = new Hints(memory());
    expect(shows(run(h, 30, table({ spraying: true })))).not.toContain('soap');
    expect(h.isDone('soap')).toBe(false);
    const rinsed = new Hints(memory());
    expect(shows(run(rinsed, 30, table({ stage: 'rinse', spraying: true })))).not.toContain('soap');
    expect(rinsed.isDone('soap')).toBe(true);
  });

  it('keeps V for the rinse: no water hint while the foam gun is on', () => {
    const h = new Hints(memory());
    for (const id of ['soap', 'turn', 'tilt'] as HintId[]) h.learn(id);
    expect(shows(run(h, 90, table({ spraying: true, partsDone: 1, stage: 'soap' })))).toEqual([]);
    expect(shows(run(h, 1, table({ spraying: true, partsDone: 1, stage: 'switch' })))).toEqual([]);
    expect(shows(run(h, 1, table({ spraying: true, partsDone: 1, stage: 'rinse' })))).toEqual(['water']);
  });
});

describe('one hint at a time, each once', () => {
  it('shows one, then waits a quiet gap before the next', () => {
    const h = new Hints(memory());
    const changes = run(h, 40, table());
    // Spray first (5 s), up for 8 s; nothing else is due without spraying.
    expect(shows(changes)).toEqual(['spray']);
    const h2 = new Hints(memory());
    h2.learn('spray');
    const both = run(h2, 60, (t) => table({ spraying: true, nozzle: 'jet0', percent: 0.5 * t }));
    const seq = both.filter((c) => c.kind !== 'got');
    const firstHide = seq.findIndex((c) => c.kind === 'hide');
    expect(seq[0]).toMatchObject({ kind: 'show' });
    expect(seq[firstHide + 1]).toMatchObject({ kind: 'show' });
    expect(new Set(shows(both)).size).toBe(shows(both).length);
  });

  it('never shows over the finale, the pause menu or a toast', () => {
    const h = new Hints(memory());
    expect(shows(run(h, 30, table({ busy: true })))).toEqual([]);
  });

  it('goes at once when the finale starts, and comes again if it was cut short', () => {
    const h = new Hints(memory());
    run(h, HINT_TIME.spray + 0.25, table());
    expect(h.showing).toBe('spray');
    const cut = run(h, 0.25, table({ busy: true }));
    expect(cut).toEqual([{ kind: 'hide', id: 'spray' }]);
    expect(h.isDone('spray')).toBe(false);
    expect(shows(run(h, HINT_TIME.gap + 1, table()))).toEqual(['spray']);
  });

  it('stays up for a while, then goes for good', () => {
    const storage = memory();
    const h = new Hints(storage);
    const changes = run(h, HINT_TIME.spray + HINT_TIME.show + 1, table());
    expect(changes.map((c) => c.kind)).toEqual(['show', 'hide']);
    expect(h.isDone('spray')).toBe(true);
    expect(JSON.parse(storage.getItem(HINTS_KEY) ?? '[]')).toContain('spray');
    // The next visit: no spray hint.
    expect(shows(run(new Hints(storage), 30, table()))).toEqual([]);
  });

  it('ticks a hint the player follows, then lets it go', () => {
    const h = new Hints(memory());
    run(h, HINT_TIME.spray + 0.25, table());
    const changes = run(h, 2, table({ spraying: true }));
    expect(changes).toEqual([
      { kind: 'got', id: 'spray' },
      { kind: 'hide', id: 'spray' },
    ]);
  });

  it('ticks it too when the player follows it late, after it counted as seen', () => {
    const h = new Hints(memory());
    run(h, HINT_TIME.spray + HINT_TIME.seen + 1, table());
    expect(h.isDone('spray')).toBe(true);
    expect(run(h, 0.25, table({ spraying: true }))).toEqual([{ kind: 'got', id: 'spray' }]);
  });

  it('goes when the player leaves the place it is about', () => {
    const h = new Hints(memory());
    run(h, HINT_TIME.pick + 0.25, table({ at: 'shelf', picked: false }));
    expect(h.showing).toBe('pick');
    expect(run(h, 0.25, table({ at: 'away', picked: false }))).toEqual([{ kind: 'hide', id: 'pick' }]);
  });

  it('forgets them all for a fresh start (?hints=reset)', () => {
    const storage = memory();
    storage.setItem(HINTS_KEY, JSON.stringify(['spray', 'turn']));
    expect(new Hints(storage).seen).toEqual(['spray', 'turn']);
    expect(new Hints(storage, { reset: true }).seen).toEqual([]);
    expect(storage.getItem(HINTS_KEY)).toBeNull();
  });

  it('ignores what it does not know in storage, and works without storage', () => {
    const storage = memory();
    storage.setItem(HINTS_KEY, '["spray","nonsense"]');
    expect(new Hints(storage).seen).toEqual(['spray']);
    storage.setItem(HINTS_KEY, '{oops');
    expect(new Hints(storage).seen).toEqual([]);
    expect(shows(run(new Hints(null), 6, table()))).toEqual(['spray']);
  });

  it('shows nothing when turned off', () => {
    const h = new Hints(memory(), { on: false });
    expect(run(h, 60, table())).toEqual([]);
    expect(h.learn('spray')).toEqual([]);
  });
});

describe('the animated pictures', () => {
  const icons = Object.keys(ICON_LOOP) as HintIcon[];

  it('loop seamlessly (the drop of the V key changes its water with each press)', () => {
    const still = (icon: HintIcon, t: number) => ({ ...iconPose(icon, t), tint: undefined });
    for (const icon of icons) {
      for (const t of [0, 0.3, 0.77]) expect(still(icon, t + ICON_LOOP[icon])).toEqual(still(icon, t));
    }
    expect(iconPose('keyV', 0.3 + ICON_LOOP.keyV).tint).toBe(iconPose('keyV', 0.3).tint! + 1);
  });

  it('keep the fingertips on the trackpad', () => {
    for (const icon of ['swipe', 'tilt'] as HintIcon[]) {
      for (let t = 0; t < ICON_LOOP[icon]; t += 0.05) {
        const f = iconPose(icon, t).fingers!;
        for (const p of [f.a, f.b]) {
          expect(Math.abs(p[0])).toBeLessThanOrEqual(FINGERS.gap + Math.max(FINGERS.swipe, FINGERS.pinch) + 1e-9);
          expect(Math.abs(p[1])).toBeLessThanOrEqual(FINGERS.tilt + 1e-9);
        }
      }
    }
  });

  it('swipe there and back, both fingers together', () => {
    const xs = Array.from({ length: 40 }, (_, i) => iconPose('swipe', (i / 40) * ICON_LOOP.swipe).fingers!.a[0]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(2 * FINGERS.swipe, 0);
  });

  it('press W, A, S and D one after another', () => {
    const order: number[] = [];
    for (let t = 0; t < ICON_LOOP.wasd; t += 0.02) {
      const keys = iconPose('wasd', t).keys!;
      expect(keys.filter((k) => k > 0.5).length).toBeLessThanOrEqual(1);
      const down = keys.findIndex((k) => k > 0.9);
      if (down >= 0 && order.at(-1) !== down) order.push(down);
    }
    expect(order).toEqual([0, 1, 2, 3]);
  });

  it('press the key, and change the drop with each press', () => {
    const loop = ICON_LOOP.keyV;
    expect(iconPose('keyV', 0).keys![0]).toBe(0);
    expect(iconPose('keyV', 0.3 * loop).keys![0]).toBe(1);
    expect(iconPose('keyV', 0.05 * loop).tint).toBe(0);
    expect(iconPose('keyV', 0.3 * loop).tint).toBe(1);
    expect(iconPose('keyV', 1.3 * loop).tint).toBe(2);
  });

  it('spread the foam over the dirt first, then rinse it all off', () => {
    const f = (u: number) => iconPose('foam', u * ICON_LOOP.foam).foam!;
    expect(f(0.02)).toMatchObject({ soap: 0, rinse: 0 });
    expect(f(0.3).soap).toBeGreaterThan(0);
    expect(f(0.3).rinse).toBe(0);
    expect(f(0.45)).toMatchObject({ soap: 1, rinse: 0, show: 1 });
    expect(f(0.65).rinse).toBeGreaterThan(0);
    expect(f(0.9)).toMatchObject({ rinse: 1, show: 1 });
    expect(f(0.995).show).toBeLessThan(0.5);
  });

  it('click, and the pointer comes in, clicks with a ripple, and goes', () => {
    expect(iconPose('click', 0.3 * ICON_LOOP.click).press).toBe(1);
    const p = (u: number) => iconPose('point', u * ICON_LOOP.point).pointer!;
    expect(p(0).in).toBe(0);
    expect(p(0.5)).toMatchObject({ in: 1, press: 1 });
    expect(p(0.6).ripple).toBeGreaterThan(0);
    expect(p(0.2).ripple).toBeNull();
  });
});
