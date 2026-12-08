import { describe, expect, it } from 'vitest';
import { BREATH, Breath, GLOW, GlowSwitch } from './glow';

/** Runs the switch for `seconds` at `percent`; returns how many times it asked for the hint. */
function run(g: GlowSwitch, percent: number, seconds: number): number {
  let hints = 0;
  for (let t = 0; t < seconds; t += 1 / 60) if (g.update(percent, 1 / 60)) hints++;
  return hints;
}

describe('the leftover glow', () => {
  it('stays off below 90% and comes on by itself from 90%', () => {
    const g = new GlowSwitch();
    expect(GLOW.from).toBe(90);
    expect(g.on(89.9)).toBe(false);
    expect(g.on(90)).toBe(true);
  });

  it('G turns it on before 90% and off after it, and the choice sticks', () => {
    const g = new GlowSwitch();
    g.toggle(40);
    expect(g.on(40)).toBe(true);
    expect(g.on(95)).toBe(true);
    g.toggle(95);
    expect(g.on(95)).toBe(false);
    expect(g.on(99)).toBe(false);
  });

  it('fades in and out over about half a second, never at once', () => {
    const g = new GlowSwitch();
    expect(g.value).toBe(0);
    g.update(95, 1 / 60);
    expect(g.value).toBeLessThan(0.1);
    run(g, 95, 0.4);
    expect(g.value).toBeGreaterThan(0.55);
    expect(g.value).toBeLessThan(0.75);
    run(g, 95, 2);
    expect(g.value).toBeGreaterThan(0.99);
    g.toggle(95);
    run(g, 95, 2);
    expect(g.value).toBeLessThan(0.01);
  });

  it('asks for the hint once, the first time it comes on by itself', () => {
    const g = new GlowSwitch();
    expect(run(g, 50, 1)).toBe(0);
    expect(run(g, 90, 1)).toBe(1);
    expect(run(g, 93, 1)).toBe(0);
    g.toggle(93);
    g.toggle(93);
    expect(run(g, 93, 1)).toBe(0);
  });

  it('gives no hint when the player turned it on first', () => {
    const g = new GlowSwitch();
    g.toggle(30);
    expect(run(g, 30, 1)).toBe(0);
    expect(run(g, 92, 1)).toBe(0);
  });

  it('comes to rest exactly, so the game can stop drawing', () => {
    const g = new GlowSwitch();
    run(g, 95, 0.5);
    expect(g.easing(95)).toBe(true);
    run(g, 95, 4);
    expect(g.value).toBe(1);
    expect(g.easing(95)).toBe(false);
    g.toggle(95);
    run(g, 95, 4);
    expect(g.value).toBe(0);
    expect(g.easing(95)).toBe(false);
  });
});

describe('the glow breathing', () => {
  it('breathes in play, about every 2.6 s', () => {
    const b = new Breath();
    expect(b.amp).toBe(1);
    expect((2 * Math.PI) / BREATH.rate).toBeCloseTo(2.6, 1);
    expect(b.at(Math.PI / 2 / BREATH.rate)).toBeCloseTo(1, 6);
  });

  it('settles to a steady glow once everything else rests, and breathes again when play resumes', () => {
    const b = new Breath();
    b.update(BREATH.fade / 2, true);
    expect(b.amp).toBeCloseTo(0.5, 6);
    expect(b.moving).toBe(true);
    b.update(BREATH.fade, true);
    expect(b.amp).toBe(0);
    expect(b.moving).toBe(false);
    expect(b.at(1.234)).toBe(0);
    b.update(1 / 60, false);
    expect(b.amp).toBeGreaterThan(0);
    expect(b.moving).toBe(true);
  });
});

