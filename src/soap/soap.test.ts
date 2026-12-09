import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { FOAM, foamLook, STAGE_ID, type FoamStage } from '../dirt/foam';
import type { SprayStamp } from '../dirt/mask';
import { decode, encode, type LevelState } from '../save';
import { decodeSoap, encodeSoap } from './save';
import { SOAP, SOAP_HINTS, SoapWash, type FoamLayer, type SoapStep } from './soap';

/** A foam layer that records what it is asked, and answers readings when told to. */
class FakeFoam implements FoamLayer {
  calls: string[] = [];
  pending: { stage: FoamStage; resolve: (s: Float32Array) => void }[] = [];
  fill(v: number) {
    this.calls.push(`fill ${v}`);
  }
  update(_dt: number, stamp: SprayStamp | null, stage: FoamStage) {
    this.calls.push(`update ${stage} ${stamp ? 'stamp' : 'none'}`);
    return stamp !== null;
  }
  measure(stage: FoamStage) {
    return new Promise<Float32Array>((resolve) => this.pending.push({ stage, resolve }));
  }
  snap(part: number, stage: FoamStage) {
    this.calls.push(`snap ${part} ${stage}`);
  }
  exportState() {
    return Promise.resolve(new Uint8Array([7, 8, 9]));
  }
  importState(data: Uint8Array) {
    this.calls.push(`import ${data.length}`);
  }
  peek() {
    return Promise.resolve(0.5);
  }
  sample() {
    return 0.5;
  }
  answer(i = 0) {
    this.pending[i].resolve(new Float32Array([1, 2, 3, 0]));
  }
}

const stamp = { power: 2 } as SprayStamp;

function setup() {
  const foam = new FakeFoam();
  const dirt = { snap: vi.fn() };
  const look = foamLook();
  const soap = new SoapWash(foam, dirt, look);
  const steps: SoapStep[] = [];
  const hints: string[] = [];
  soap.onStep = (s) => steps.push(s);
  soap.hint = (t) => hints.push(t);
  return { foam, dirt, look, soap, steps, hints };
}

describe('SoapWash', () => {
  it('starts as a foam gun with no foam: the dirt gets no stamp, the foam does', () => {
    const { foam, look, soap } = setup();
    expect(foam.calls).toEqual(['fill 0']);
    expect(soap.step).toBe('soap');
    expect(soap.foamGun).toBe(true);
    expect(look.stage.value).toBe(STAGE_ID.soap);
    expect(soap.forDirt(stamp)).toBeNull();
    expect(soap.update(1 / 60, stamp)).toBe(true);
    expect(foam.calls.at(-1)).toBe('update soap stamp');
  });

  it('once all is soaped: a pause with no spray and no readings, then the rinse', async () => {
    const { foam, look, soap, steps, hints } = setup();
    const rinse = vi.fn();
    soap.onRinse = rinse;
    soap.allSoaped(123);
    expect(soap.step).toBe('switch');
    expect(soap.switching).toBe(true);
    expect(soap.foamGun).toBe(true);
    expect(soap.soapStart).toBe(123);
    expect(hints).toEqual([SOAP_HINTS.rinse]);
    await expect(soap.measure()).rejects.toThrow();
    // The pause lays no foam, and counts down.
    expect(soap.update(SOAP.pause / 2, stamp)).toBe(false);
    expect(foam.calls.filter((c) => c.startsWith('update'))).toEqual([]);
    expect(rinse).not.toHaveBeenCalled();
    soap.update(SOAP.pause / 2 + 1e-3, null);
    expect(rinse).toHaveBeenCalledOnce();
    expect(soap.step).toBe('rinse');
    expect(steps).toEqual(['switch', 'rinse']);
    expect(look.stage.value).toBe(STAGE_ID.rinse);
    // Rinsing, the water washes the dirt, loosened by the soap, and takes the foam off.
    expect(soap.forDirt(stamp)!.power).toBeCloseTo(2 * (1 + FOAM.boost));
    expect(soap.forDirt(null)).toBeNull();
    soap.update(1 / 60, stamp);
    expect(foam.calls.at(-1)).toBe('update rinse stamp');
  });

  it('allSoaped only acts while soaping', () => {
    const { soap, steps } = setup();
    soap.finish();
    soap.allSoaped(5);
    expect(soap.step).toBe('done');
    expect(steps).toEqual(['done']);
  });

  it("drops a reading that comes back after the step changed", async () => {
    const { foam, soap } = setup();
    const old = soap.measure();
    soap.allSoaped(1);
    foam.answer(0);
    await expect(old).rejects.toThrow('stale');
    soap.update(SOAP.pause + 0.01, null);
    const now = soap.measure();
    expect(foam.pending[1].stage).toBe('rinse');
    foam.answer(1);
    await expect(now).resolves.toHaveLength(4);
  });

  it('snaps foam on while soaping; dirt and foam off while rinsing; dirt alone once done', () => {
    const { foam, dirt, soap } = setup();
    soap.snap(2);
    expect(foam.calls.at(-1)).toBe('snap 2 soap');
    expect(dirt.snap).not.toHaveBeenCalled();
    soap.allSoaped(1);
    soap.update(SOAP.pause + 0.01, null);
    soap.snap(3);
    expect(dirt.snap).toHaveBeenCalledWith(3);
    expect(foam.calls.at(-1)).toBe('snap 3 rinse');
    soap.finish();
    soap.snap(4);
    expect(dirt.snap).toHaveBeenLastCalledWith(4);
    expect(foam.calls.at(-1)).toBe('fill 0');
  });

  it('greets only before the soap is done', () => {
    const { soap, hints } = setup();
    soap.greet();
    soap.allSoaped(1);
    soap.greet();
    expect(hints).toEqual([SOAP_HINTS.start, SOAP_HINTS.rinse]);
  });

  it('done: no foam, the dirt washes as on any level; wash again starts soaping afresh', () => {
    const { foam, look, soap } = setup();
    soap.allSoaped(9);
    soap.finish();
    expect(soap.step).toBe('done');
    expect(soap.foamGun).toBe(false);
    expect(look.stage.value).toBe(STAGE_ID.done);
    expect(soap.forDirt(stamp)).toBe(stamp);
    expect(soap.save()).toBeNull();
    soap.reset();
    expect(soap.step).toBe('soap');
    expect(soap.soapStart).toBe(0);
    expect(foam.calls.slice(-2)).toEqual(['fill 0', 'fill 0']);
  });

  it('saves the stage, the foam and the soap laid; the pause saves as rinsing', async () => {
    const { soap } = setup();
    expect(await soap.save()).toEqual({ stage: 'soap', foam: new Uint8Array([7, 8, 9]), soapStart: 0 });
    soap.allSoaped(42);
    expect(await soap.save()).toEqual({ stage: 'rinse', foam: new Uint8Array([7, 8, 9]), soapStart: 42 });
  });

  it('puts a save back: the stage starts from its own foam, then the saved foam goes on', () => {
    const { foam, look, soap } = setup();
    const save = { stage: 'rinse' as const, foam: new Uint8Array(4), soapStart: 17 };
    soap.begin(save);
    expect(foam.calls.at(-1)).toBe(`fill ${FOAM.full}`);
    expect(soap.step).toBe('rinse');
    expect(look.stage.value).toBe(STAGE_ID.rinse);
    expect(soap.soapStart).toBe(17);
    soap.restoreFoam(save);
    expect(foam.calls.at(-1)).toBe('import 4');
    soap.begin({ ...save, stage: 'soap', soapStart: 0 });
    expect(foam.calls.at(-1)).toBe('fill 0');
    expect(soap.step).toBe('soap');
  });

  it('peeks at the foam only while rinsing', () => {
    const { soap } = setup();
    const uv = new THREE.Vector2(0.5, 0.5);
    expect(soap.peek(uv)).toBeNull();
    soap.allSoaped(1);
    soap.update(SOAP.pause + 0.01, null);
    expect(soap.peek(uv)).not.toBeNull();
  });
});

describe('a save of a two-stage wash', () => {
  const MASK = 16;
  const base = (): LevelState => ({
    layout: 'L',
    mask: new Uint8Array(MASK).fill(200),
    washTime: 3,
    score: { total: 10, level: 1 },
    done: [0],
    history: [[1, 20]],
  });

  it('round-trips the stage, foam and soap laid', () => {
    const s = { ...base(), soap: { stage: 'rinse' as const, foam: new Uint8Array([1, 2, 3, 4]), soapStart: 0.5 } };
    const back = decode(encode(s), 'L', MASK);
    expect(back?.soap?.stage).toBe('rinse');
    expect(Array.from(back!.soap!.foam)).toEqual([1, 2, 3, 4]);
    expect(back?.soap?.soapStart).toBe(0.5);
  });

  it('a level without soap saves and loads as before', () => {
    const rec = encode(base());
    expect('soap' in rec).toBe(false);
    expect('soap' in decode(rec, 'L', MASK)!).toBe(false);
  });

  it('drops soap that does not fit, and keeps the rest of the save', () => {
    const good = encodeSoap({ stage: 'soap', foam: new Uint8Array(4), soapStart: 0 });
    expect(decodeSoap(good, 4)).toBeDefined();
    expect(decodeSoap(good, 5)).toBeUndefined();
    expect(decodeSoap({ ...good, stage: 'scrub' }, 4)).toBeUndefined();
    expect(decodeSoap({ ...good, soapStart: -1 }, 4)).toBeUndefined();
    expect(decodeSoap(null, 4)).toBeUndefined();
    const back = decode({ ...encode(base()), soap: { ...good, stage: 'scrub' } }, 'L', MASK);
    expect(back).not.toBeNull();
    expect(back!.soap).toBeUndefined();
  });

  it('the stored foam is a copy', () => {
    const foam = new Uint8Array([5, 6, 7, 8]);
    const rec = encodeSoap({ stage: 'soap', foam, soapStart: 0 });
    foam[0] = 0;
    expect(new Uint8Array(rec.foam as ArrayBuffer)[0]).toBe(5);
  });
});
