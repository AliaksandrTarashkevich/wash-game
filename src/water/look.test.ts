import { describe, expect, it } from 'vitest';
import { DROPS_CAP, MIST_CAP, STREAM_DROPS_CAP, WATER_LOOKS, WATER_ORDER, cycleWaterLook, waterLookIn, withWaterLook } from './look';

describe('water look switch', () => {
  it('opens with the look the game had, when the address names none', () => {
    expect(waterLookIn('')).toBe('now');
    expect(waterLookIn('?level=cottage&mute')).toBe('now');
  });

  it('takes ?water=<id> for any look it knows, and the look it had for anything else', () => {
    expect(waterLookIn('?water=real')).toBe('real');
    expect(waterLookIn('?level=cottage&water=diorama&shot')).toBe('diorama');
    expect(waterLookIn('?water=nonsense')).toBe('now');
  });

  it("leaves ?water=patter to the sound, and still finds a look named beside it", () => {
    expect(waterLookIn('?water=patter')).toBe('now');
    expect(waterLookIn('?water=patter&water=glass')).toBe('glass');
  });

  it('cycles through every look and wraps round, both ways', () => {
    let id = WATER_ORDER[0];
    const seen = [id];
    for (let i = 1; i < WATER_ORDER.length; i++) seen.push((id = cycleWaterLook(id)));
    expect(seen).toEqual(WATER_ORDER);
    expect(cycleWaterLook(id)).toBe(WATER_ORDER[0]);
    expect(cycleWaterLook(WATER_ORDER[0], -1)).toBe(WATER_ORDER[WATER_ORDER.length - 1]);
  });

  it('writes the look into the address and keeps everything else in it, the sound’s patter too', () => {
    const s = withWaterLook('?level=cottage&water=real&mute&water=patter', 'glass');
    const p = new URLSearchParams(s);
    expect(p.getAll('water').sort()).toEqual(['glass', 'patter']);
    expect(p.get('level')).toBe('cottage');
    expect(p.has('mute')).toBe(true);
    expect(waterLookIn(s)).toBe('glass');
    expect(waterLookIn(withWaterLook('', 'impact'))).toBe('impact');
  });
});

describe('water looks', () => {
  it('has one for every id in the order, each under its own id', () => {
    for (const id of WATER_ORDER) expect(WATER_LOOKS[id].id).toBe(id);
    expect(new Set(WATER_ORDER).size).toBe(WATER_ORDER.length);
    expect(Object.keys(WATER_LOOKS).sort()).toEqual([...WATER_ORDER].sort());
  });

  it('keeps `now` exactly the water of 2026-12-09: the old shader, no droplets on the stream, the old splash', () => {
    const now = WATER_LOOKS.now;
    expect(now.stream.style).toBe(0);
    expect(now.stream.tear).toBe(0);
    expect(now.stream.jetWidth).toBe(1);
    expect(now.drops.count).toBe(0);
    expect(now.splash).toMatchObject({
      drops: 1, dropSize: 1, dropSpeed: 1, dropLife: 1, runoff: 0.18, dropGlow: 0.45, dropOpacity: 0.88, maxDrops: 420,
      mist: 1, mistSize: 1, mistAlpha: 0.3, mistLife: 1.6, mistSpeed: 1, mistMax: 100, mistBlend: 'add', foam: 0,
    });
  });

  it('fits every look in what the stream and the splash allocate once', () => {
    for (const id of WATER_ORDER) {
      const l = WATER_LOOKS[id];
      expect(l.drops.count).toBeLessThanOrEqual(STREAM_DROPS_CAP);
      expect(l.splash.maxDrops).toBeLessThanOrEqual(DROPS_CAP);
      expect(l.splash.mistMax).toBeLessThanOrEqual(MIST_CAP);
      // A ring of drops shorter than one frame's worth would recycle drops still in the air within a frame.
      expect(l.splash.maxDrops).toBeGreaterThan((650 * l.splash.drops) / 30);
    }
  });
});
