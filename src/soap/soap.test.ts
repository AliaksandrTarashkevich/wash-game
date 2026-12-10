import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { FOAM, STAGE_ID, type FoamStage } from '../dirt/foam';
import type { SprayStamp } from '../dirt/mask';
import { decode, encode, type LevelState } from '../save';
import { decodeSoap, encodeSoap } from './save';
import { SOAP, SOAP_HINTS, SoapWash, type FoamLayer, type SoapMode, type SoapStep } from './soap';

/** A foam layer that records what it is asked, and answers readings when told to. Three parts, side by side in u. */
class FakeFoam implements FoamLayer {
  calls: string[] = [];
  /** The stages last set, by part. */
  stages: number[] = [];
  pending: { stages: number[]; resolve: (s: Float32Array) => void }[] = [];
  fill(v: number) {
    this.calls.push(`fill ${v}`);
  }
  fillStaged() {
    this.calls.push('fill staged');
  }
  setStages(byPart: readonly number[]) {
    this.stages = [...byPart];
  }
  partAt(uv: THREE.Vector2) {
    return Math.floor(uv.x * 3);
  }
  update(_dt: number, stamp: SprayStamp | null, stage: FoamStage) {
    this.calls.push(`update ${stage} ${stamp ? 'stamp' : 'none'}`);
    return stamp !== null;
  }
  measure() {
    return new Promise<Float32Array>((resolve) => this.pending.push({ stages: this.stages, resolve }));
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
/** The same stage on all three parts. */
const all = (id: number) => [id, id, id];
/** An atlas uv on part `p` of the fake's three. */
const on = (p: number) => new THREE.Vector2((p + 0.5) / 3, 0.5);

function setup(mode?: SoapMode) {
  const foam = new FakeFoam();
  const dirt = { snap: vi.fn() };
  const soap = new SoapWash(foam, dirt, 3, mode);
  const steps: SoapStep[] = [];
  const hints: string[] = [];
  const soaped: (number | null)[] = [];
  soap.onStep = (s) => steps.push(s);
  soap.hint = (t) => hints.push(t);
  soap.onSoaped = (p) => soaped.push(p);
  return { foam, dirt, soap, steps, hints, soaped };
}

describe('SoapWash', () => {
  it('starts as a foam gun with no foam: the dirt gets no stamp, the foam does', () => {
    const { foam, soap } = setup();
    expect(foam.calls).toEqual(['fill 0']);
    expect(soap.step).toBe('soap');
    expect(soap.foamGun).toBe(true);
    expect(soap.soaping).toBe(true);
    expect(foam.stages).toEqual(all(STAGE_ID.soap));
    expect(soap.forDirt(stamp)).toBeNull();
    expect(soap.update(1 / 60, stamp)).toBe(true);
    expect(foam.calls.at(-1)).toBe('update soap stamp');
  });

  it('once all is soaped: a pause with no spray and no readings, then the rinse', async () => {
    const { foam, soap, steps, hints, soaped } = setup();
    const rinse = vi.fn();
    soap.onRinse = rinse;
    soap.allSoaped(123);
    expect(soap.step).toBe('switch');
    expect(soap.switching).toBe(true);
    expect(soap.foamGun).toBe(true);
    expect(soap.soapStart).toBe(123);
    expect(hints).toEqual([SOAP_HINTS.rinse]);
    expect(soaped).toEqual([null]);
    await expect(soap.measure()).rejects.toThrow();
    // The pause lays no foam, and counts down.
    expect(soap.update(SOAP.pause / 2, stamp)).toBe(false);
    expect(foam.calls.filter((c) => c.startsWith('update'))).toEqual([]);
    expect(rinse).not.toHaveBeenCalled();
    soap.update(SOAP.pause / 2 + 1e-3, null);
    expect(rinse).toHaveBeenCalledOnce();
    expect(soap.step).toBe('rinse');
    expect(steps).toEqual(['switch', 'rinse']);
    expect(foam.stages).toEqual(all(STAGE_ID.rinse));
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
    expect(foam.pending[1].stages).toEqual(all(STAGE_ID.rinse));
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

  it('says once that the water comes on, when everything is soaped', () => {
    const { soap, hints } = setup();
    soap.allSoaped(1);
    soap.allSoaped(1);
    expect(hints).toEqual([SOAP_HINTS.rinse]);
  });

  it('done: no foam, the dirt washes as on any level; wash again starts soaping afresh', () => {
    const { foam, soap } = setup();
    soap.allSoaped(9);
    soap.finish();
    expect(soap.step).toBe('done');
    expect(soap.foamGun).toBe(false);
    expect(foam.stages).toEqual(all(STAGE_ID.done));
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
    const { foam, soap } = setup();
    const save = { stage: 'rinse' as const, foam: new Uint8Array(4), soapStart: 17 };
    soap.begin(save);
    expect(foam.calls.at(-1)).toBe(`fill ${FOAM.full}`);
    expect(soap.step).toBe('rinse');
    expect(foam.stages).toEqual(all(STAGE_ID.rinse));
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

describe('SoapWash, each part in turn', () => {
  it('the nozzle is what the part it lands on needs; the step that shows is that part\'s', () => {
    const { foam, soap, steps } = setup('each');
    expect(soap.each).toBe(true);
    expect(soap.soaping).toBe(false);
    // Before the spray lands anywhere, the first part not yet clean shows.
    expect(soap.step).toBe('soap');
    expect(soap.foamGun).toBe(true);
    expect(foam.stages).toEqual(all(STAGE_ID.soap));
    expect(soap.aimedPart).toBe(-1);
    soap.aimAt(on(1));
    expect(soap.aimedPart).toBe(1);
    soap.soaped(1, 5);
    expect(soap.partSteps).toEqual(['soap', 'switch', 'soap']);
    expect(soap.switching).toBe(true);
    expect(steps).toEqual(['switch']);
    // Its pause runs down on its own; then the water comes on for it alone.
    soap.update(SOAP.pause + 0.01, null);
    expect(soap.partSteps).toEqual(['soap', 'rinse', 'soap']);
    expect(foam.stages).toEqual([STAGE_ID.soap, STAGE_ID.rinse, STAGE_ID.soap]);
    expect(soap.step).toBe('rinse');
    expect(soap.forDirt(stamp)!.power).toBeCloseTo(2 * (1 + FOAM.boost));
    soap.update(1 / 60, stamp);
    expect(foam.calls.at(-1)).toBe('update rinse stamp');
    // Onto a part still to soap: the foam gun again, and the dirt there is left alone.
    soap.aimAt(on(0));
    expect(soap.step).toBe('soap');
    expect(soap.forDirt(stamp)).toBeNull();
    soap.update(1 / 60, stamp);
    expect(foam.calls.at(-1)).toBe('update soap stamp');
    expect(steps).toEqual(['switch', 'rinse', 'soap']);
  });

  it('a part soaped: its foam snaps on, the notes and bubbles, and the hint the first time only', () => {
    const { foam, soap, hints, soaped } = setup('each');
    soap.soaped(0, 4);
    soap.soaped(2, 6);
    soap.soaped(2, 6);
    expect(foam.calls.filter((c) => c.startsWith('snap'))).toEqual(['snap 0 soap', 'snap 2 soap']);
    expect(soaped).toEqual([0, 2]);
    expect(hints).toEqual([SOAP_HINTS.rinseEach]);
    expect(soap.soapStart).toBe(10);
  });

  it('a part rinsed is done; then the next part still to wash shows, and the last one done gets plain water', () => {
    const { soap } = setup('each');
    soap.aimAt(on(2));
    soap.soaped(2, 1);
    soap.rinsed(2);
    expect(soap.partSteps[2]).toBe('switch');
    soap.update(SOAP.pause + 0.01, null);
    expect(soap.forDirt(stamp)).not.toBe(stamp);
    soap.rinsed(2);
    expect(soap.partSteps).toEqual(['soap', 'soap', 'done']);
    // Still landing on the clean part, the next one's foam is what shows (the dishes: the next one coming in).
    expect(soap.step).toBe('soap');
    expect(soap.foamGun).toBe(true);
    soap.finish();
    expect(soap.step).toBe('done');
    expect(soap.foamGun).toBe(false);
    expect(soap.forDirt(stamp)).toBe(stamp);
  });

  it('readings are taken at every step; one from before a part moved on is stale', async () => {
    const { foam, soap } = setup('each');
    const old = soap.measure();
    soap.soaped(1, 1);
    foam.answer(0);
    await expect(old).rejects.toThrow('stale');
    soap.update(SOAP.pause + 0.01, null);
    const now = soap.measure();
    expect(foam.pending[1].stages).toEqual([STAGE_ID.soap, STAGE_ID.rinse, STAGE_ID.soap]);
    foam.answer(1);
    await expect(now).resolves.toHaveLength(4);
  });

  it('a part snaps by its own step: soaping, foam covers it; rinsed, its dirt and foam come off; dev snapAll too', () => {
    const { foam, dirt, soap } = setup('each');
    soap.snap(1);
    expect(foam.calls.at(-1)).toBe('snap 1 soap');
    expect(dirt.snap).not.toHaveBeenCalled();
    soap.soaped(1, 1);
    soap.update(SOAP.pause + 0.01, null);
    soap.rinsed(1);
    soap.snap(1);
    expect(dirt.snap).toHaveBeenCalledWith(1);
    expect(foam.calls.at(-1)).toBe('snap 1 rinse');
    soap.soaped(0, 1);
    soap.update(SOAP.pause + 0.01, null);
    soap.soaped(2, 1);
    foam.calls = [];
    soap.snapAll();
    // Part 0 rinses, part 1 is clean, part 2 is in its pause.
    expect(foam.calls).toEqual(['snap 0 rinse', 'snap 1 rinse']);
  });

  it('saves each part\'s step (its pause as rinsing) and puts them back, each from its own foam', async () => {
    const { soap } = setup('each');
    soap.soaped(0, 3);
    soap.update(SOAP.pause + 0.01, null);
    soap.soaped(1, 2);
    expect(await soap.save()).toEqual({ stage: 'soap', foam: new Uint8Array([7, 8, 9]), soapStart: 5, steps: ['rinse', 'rinse', 'soap'] });
    const back = setup('each');
    back.soap.begin({ stage: 'rinse', foam: new Uint8Array(4), soapStart: 5, steps: ['done', 'rinse', 'soap'] });
    expect(back.soap.partSteps).toEqual(['done', 'rinse', 'soap']);
    expect(back.foam.stages).toEqual([STAGE_ID.done, STAGE_ID.rinse, STAGE_ID.soap]);
    expect(back.foam.calls.at(-1)).toBe('fill staged');
    expect(back.soap.step).toBe('rinse');
    expect(back.soap.soapStart).toBe(5);
    // A save from before each part kept its own step: every part takes the saved stage.
    back.soap.begin({ stage: 'soap', foam: new Uint8Array(4), soapStart: 0 });
    expect(back.soap.partSteps).toEqual(['soap', 'soap', 'soap']);
  });

  it('done: every part, nothing to save; wash again: every part soaps afresh', () => {
    const { foam, soap } = setup('each');
    soap.allSoaped(5);
    expect(soap.partSteps).toEqual(['soap', 'soap', 'soap']);
    soap.finish();
    expect(soap.partSteps).toEqual(['done', 'done', 'done']);
    expect(foam.stages).toEqual(all(STAGE_ID.done));
    expect(soap.save()).toBeNull();
    soap.reset();
    expect(soap.partSteps).toEqual(['soap', 'soap', 'soap']);
    expect(soap.soapStart).toBe(0);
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

  it('round-trips each part\'s step, and drops a save with a step it does not know', () => {
    const steps: ('soap' | 'rinse' | 'done')[] = ['done', 'rinse', 'soap'];
    const s = { ...base(), soap: { stage: 'soap' as const, foam: new Uint8Array([1, 2, 3, 4]), soapStart: 2, steps } };
    const back = decode(encode(s), 'L', MASK);
    expect(back?.soap?.steps).toEqual(steps);
    const rec = encodeSoap(s.soap);
    expect(decodeSoap({ ...rec, steps: ['soap', 'scrub'] }, 4)).toBeUndefined();
    expect(decodeSoap({ ...rec, steps: undefined }, 4)?.steps).toBeUndefined();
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
