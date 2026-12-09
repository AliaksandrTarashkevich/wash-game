import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Stream } from './stream';
import { WATER_LOOKS } from './look';
import { NOZZLES } from '../spray/nozzles';

const mat = (s: Stream) => s.mesh.material as THREE.ShaderMaterial;
const u = (s: Stream) => mat(s).uniforms;
const dropMat = (s: Stream) => s.drops.material as THREE.ShaderMaterial;

describe('Stream looks', () => {
  it('keeps the old ribbon shader for `now`, with no droplets', () => {
    const s = new Stream();
    expect(mat(s).defines).toEqual({ STYLE: 0 });
    expect(mat(s).premultipliedAlpha).toBe(false);
    expect(s.drops.geometry.drawRange.count).toBe(0);
    s.setLook(WATER_LOOKS.real);
    s.setLook(WATER_LOOKS.now);
    expect(mat(s).defines).toEqual({ STYLE: 0 });
    expect(mat(s).premultipliedAlpha).toBe(false);
    expect(s.drops.geometry.drawRange.count).toBe(0);
  });

  it('tears the old ribbon’s edges for `ribbon`, and lets its droplets fly', () => {
    const s = new Stream();
    s.setLook(WATER_LOOKS.ribbon);
    expect(mat(s).defines).toEqual({ STYLE: 0, TEAR: 1 });
    expect(u(s).uTear.value).toBe(WATER_LOOKS.ribbon.stream.tear);
    expect(s.drops.geometry.drawRange.count).toBe(WATER_LOOKS.ribbon.drops.count);
  });

  it('switches to the lit water shader for the new looks, with what each asks for', () => {
    const s = new Stream();
    const real = WATER_LOOKS.real;
    s.setLook(real);
    expect(mat(s).defines).toEqual({ STYLE: 1 });
    expect(mat(s).premultipliedAlpha).toBe(true);
    expect((u(s).uTint.value as THREE.Color).toArray()).toEqual(real.stream.tint);
    expect((u(s).uCore.value as THREE.Vector2).toArray()).toEqual(real.stream.core);
    expect((u(s).uStreaks.value as THREE.Vector3).toArray()).toEqual(real.stream.streaks);
    expect(u(s).uToon.value).toBe(real.stream.toon);
    expect(s.drops.geometry.drawRange.count).toBe(real.drops.count);
    expect(dropMat(s).uniforms.uSize.value).toBe(real.drops.size);
  });

  it("draws the jet as thick as the look asks; the fan's sheet keeps the strip's width", () => {
    const s = new Stream();
    s.setNozzle(NOZZLES.jet0);
    s.setLook(WATER_LOOKS.diorama);
    const k = WATER_LOOKS.diorama.stream.jetWidth;
    expect(u(s).uW0.value).toBeCloseTo(NOZZLES.jet0.width[0] * k, 9);
    expect(u(s).uW1.value).toBeCloseTo(NOZZLES.jet0.width[1] * k, 9);
    s.setNozzle(NOZZLES.fan25);
    expect(u(s).uW0.value).toBe(NOZZLES.fan25.width[0]);
    expect(u(s).uW1.value).toBe(NOZZLES.fan25.width[1]);
    s.setNozzle(NOZZLES.jet0);
    s.setLook(WATER_LOOKS.now);
    expect(u(s).uW0.value).toBe(NOZZLES.jet0.width[0]);
    expect(u(s).uW1.value).toBe(NOZZLES.jet0.width[1]);
  });

  it('flies its droplets along the same curve, and hides them with the stream', () => {
    const s = new Stream();
    expect(s.drops.parent).toBe(s.mesh);
    for (const k of ['uP0', 'uP1', 'uP2', 'uW0', 'uW1', 'uHead', 'uTail', 'uTime', 'uFan', 'uTurn', 'uEnds', 'uLen', 'uOpen']) {
      expect(dropMat(s).uniforms[k]).toBe(u(s)[k]);
    }
    const from = new THREE.Vector3(0.4, 1.7, 3.2);
    const to = new THREE.Vector3(0, 1, -0.05);
    s.update(1 / 60, from, to, true, false);
    expect(u(s).uLen.value).toBeCloseTo(from.distanceTo(to), 9);
  });

  it("walking, draws its pattern and droplets at the cleaner's size, as the splash is", () => {
    const s = new Stream();
    s.setLook(WATER_LOOKS.real);
    expect(dropMat(s).uniforms.uUnit.value).toBe(1);
    s.setScale(0.3);
    expect(dropMat(s).uniforms.uUnit.value).toBe(0.3);
    // The pattern flows along the stream in the wall's metres: a stream a third as long shows as much of it.
    const from = new THREE.Vector3(0.1, 0.4, 0.2);
    const to = new THREE.Vector3(0, 0.3, 0.05);
    s.update(1 / 60, from, to, true, false);
    expect(u(s).uLen.value).toBeCloseTo(from.distanceTo(to) / 0.3, 9);
  });

  it('seeds the droplets the same way every time, so frames repeat byte for byte', () => {
    const a = new Stream().drops.geometry.getAttribute('aSeed').array;
    const b = new Stream().drops.geometry.getAttribute('aSeed').array;
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(a.length).toBeGreaterThanOrEqual(4 * WATER_LOOKS.real.drops.count);
  });

  it('takes the sun it is lit by', () => {
    const s = new Stream();
    s.setLight(new THREE.Vector3(-1, 1, 1), new THREE.Color(1, 0.8, 0.6), new THREE.Color(0.5, 0.5, 0.5));
    expect((u(s).uSunDir.value as THREE.Vector3).length()).toBeCloseTo(1, 9);
    expect((u(s).uSunCol.value as THREE.Color).toArray()).toEqual([1, 0.8, 0.6]);
  });
});
