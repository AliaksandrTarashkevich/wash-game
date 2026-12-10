import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Fader, type LevelRig } from './rig';
import { BUDGET, FlightWarmup, HOLD_CUE_MS, type WarmKit } from './warm';

type FakeProgram = { ready: boolean; isReady(): boolean };

/**
 * A stand-in renderer: compile makes a program per material and alpha-hash variant (ready when the test says, or at once
 * once `auto` is on), and each draw notes what it would draw and where. Each draw takes `drawMs` on the clock.
 */
function fakeRenderer(rigs: LevelRig[], shelf: { o: number }, clock: { t: number; drawMs: number }) {
  let target: THREE.WebGLRenderTarget | null = null;
  const gpu = { auto: false };
  const programs: FakeProgram[] = [];
  const variants = new Map<string, FakeProgram>();
  const props = new Map<THREE.Material, { currentProgram?: FakeProgram }>();
  const draws: { target: unknown; drawn: string[]; fades: number[]; shelf: number; culled: number; shadows: boolean; world: string }[] = [];
  const renderer = {
    shadowMap: { needsUpdate: false },
    info: { programs },
    properties: { get: (m: THREE.Material) => props.get(m) ?? props.set(m, {}).get(m)! },
    getRenderTarget: () => target,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => {
      target = t;
    },
    getContext: () => ({ getError: () => 0 }),
    compile: (s: THREE.Object3D) => {
      const made = new Set<THREE.Material>();
      s.traverse((o) => {
        for (const m of [(o as THREE.Mesh).material ?? []].flat()) {
          const key = `${m.uuid}:${m.alphaHash}`;
          let p = variants.get(key);
          if (!p) {
            p = { ready: gpu.auto, isReady: () => p!.ready };
            variants.set(key, p);
            programs.push(p);
          }
          renderer.properties.get(m).currentProgram = p;
          made.add(m);
        }
      });
      return made;
    },
    render: (s: THREE.Scene, camera: THREE.Camera) => {
      const drawn: string[] = [];
      let culled = 0;
      s.traverseVisible((o) => {
        if (o.frustumCulled) culled++;
        if ((o as THREE.Mesh).isMesh && o.layers.test(camera.layers)) drawn.push(o.name);
      });
      const world = s.children.find((o) => o.name.startsWith('world:'))?.name ?? '';
      draws.push({ target, drawn, fades: rigs.map((r) => r.fade.value), shelf: shelf.o, culled, shadows: renderer.shadowMap.needsUpdate, world });
      renderer.shadowMap.needsUpdate = false;
      clock.t += clock.drawMs;
    },
  };
  return {
    renderer,
    draws,
    programs,
    target: () => target,
    /** Every shader built so far comes ready. */
    ready: () => programs.forEach((p) => (p.ready = true)),
    /** Shaders come ready as soon as they are started, from now on. */
    auto: () => {
      gpu.auto = true;
      programs.forEach((p) => (p.ready = true));
    },
  };
}

function setup() {
  const scene = new THREE.Scene();
  const mesh = (name: string, m: THREE.Material = new THREE.MeshStandardMaterial()) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(), m);
    o.name = name;
    return o;
  };
  const rigs = ['wall', 'pig'].map((id) => {
    const root = new THREE.Group();
    const paint = new THREE.MeshStandardMaterial();
    root.add(mesh(`${id}:front`, paint), mesh(`${id}:back`, paint), mesh(`${id}:roof`));
    scene.add(root);
    return { fade: new Fader(root) } as unknown as LevelRig;
  });
  const sky = mesh('sky', new THREE.MeshBasicMaterial());
  sky.frustumCulled = false;
  scene.add(sky);
  const stowed = mesh('stowed');
  stowed.visible = false;
  scene.add(stowed);
  const worldOf = (name: string) => {
    const g = new THREE.Group();
    g.name = `world:${name}`;
    g.add(mesh(`${name}:backdrop`, new THREE.MeshBasicMaterial()));
    return g;
  };
  const room = worldOf('room');
  const meadow = worldOf('meadow');
  const put = (g: THREE.Group) => () => {
    scene.remove(room, meadow);
    scene.add(g);
  };
  put(room)();
  const shelf = { o: 1, setOpacity(o: number) { this.o = o; } };
  const clock = { t: 0, drawMs: 1 };
  const fake = fakeRenderer(rigs, shelf, clock);
  const buffer = new THREE.WebGLRenderTarget(4, 4);
  const frames: (() => void)[] = [];
  let flying = false;
  const kit: WarmKit = {
    renderer: fake.renderer as unknown as THREE.WebGLRenderer,
    scene,
    camera: new THREE.PerspectiveCamera(),
    target: buffer,
    rigs,
    shelf,
    shelfOpacity: () => 1,
    worlds: { put: [put(room), put(meadow)], back: put(room) },
    nextFrame: (cb) => frames.push(cb),
    idle: () => !flying,
    now: () => clock.t,
  };
  /** Runs the next frame's callbacks, and whatever they set going. */
  const frame = async () => {
    clock.t += 16;
    for (const cb of frames.splice(0)) cb();
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  /** Frames until `p` settles (at most `max`); how many it took. */
  const until = async (p: Promise<unknown>, max = 100) => {
    let settled = false;
    void p.then(() => (settled = true));
    for (let i = 0; i < 20; i++) await Promise.resolve();
    let n = 0;
    while (!settled && n < max) {
      await frame();
      n++;
    }
    return settled ? n : -1;
  };
  const fly = (on: boolean) => {
    flying = on;
  };
  return { scene, rigs, sky, stowed, room, meadow, shelf, clock, fake, buffer, kit, frame, until, fly };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('readying the GPU for flights', () => {
  it('waits for the first frame’s shaders, then draws its things a material at a time, then whole, into the game buffer', async () => {
    const { kit, fake, buffer, frame, until } = setup();
    const w = new FlightWarmup(kit);
    const first = w.first();
    // Compiled as the scene stands, hidden things too: the two figurines' paint and roof, the sky, the stowed box, the room.
    expect(fake.programs).toHaveLength(7);
    expect(w.steps[0]).toMatchObject({ state: 'first', programs: 7 });
    await frame();
    await frame();
    expect(fake.draws).toEqual([]);
    fake.ready();
    expect(await until(first)).toBeGreaterThan(0);
    expect(fake.draws.map((d) => d.drawn)).toEqual([
      ['wall:front', 'wall:back'],
      ['wall:roof'],
      ['pig:front', 'pig:back'],
      ['pig:roof'],
      ['sky'],
      ['room:backdrop'],
      ['wall:front', 'wall:back', 'wall:roof', 'pig:front', 'pig:back', 'pig:roof', 'sky', 'room:backdrop'],
    ]);
    for (const d of fake.draws) expect(d).toMatchObject({ target: buffer, culled: 0, shadows: true, world: 'world:room', fades: [1, 1], shelf: 1 });
    expect(w.ready).toBe(false);
  });

  it('leaves the scene as it found it, and the shadows to be drawn afresh', async () => {
    const { scene, rigs, sky, stowed, shelf, kit, fake, until } = setup();
    rigs[1].fade.set(0);
    shelf.o = 0;
    kit.shelfOpacity = () => 0;
    fake.auto();
    const w = new FlightWarmup(kit);
    expect(await until(w.first())).toBeGreaterThan(0);
    expect(await until(w.rest())).toBeGreaterThan(0);
    expect(rigs.map((r) => r.fade.value)).toEqual([1, 0]);
    expect(shelf.o).toBe(0);
    expect(fake.target()).toBeNull();
    expect(sky.frustumCulled).toBe(false);
    expect(stowed.visible).toBe(false);
    scene.traverse((o) => {
      if (o !== sky) expect(o.frustumCulled).toBe(true);
      if ((o as THREE.Mesh).isMesh && !o.name.startsWith('pig')) expect(o.layers.mask).toBe(1);
    });
    expect(scene.getObjectByName('pig:roof')!.layers.mask).toBe(0);
    expect(fake.renderer.shadowMap.needsUpdate).toBe(true);
  });

  it('spends at most a budget of time a frame on it, and draws at least once a frame', async () => {
    const { kit, fake, clock, frame, until } = setup();
    fake.auto();
    const w = new FlightWarmup(kit);
    const counted = async (frames: number) => {
      const perFrame: number[] = [];
      for (let i = 0; i < frames; i++) {
        const before = fake.draws.length;
        await frame();
        perFrame.push(fake.draws.length - before);
      }
      return perFrame;
    };
    // Before the first frame, 50 ms: at 30 ms a draw, a second still starts within it, a third would not.
    expect(BUDGET).toEqual({ first: 50, rest: 10 });
    clock.drawMs = 30;
    const first = w.first();
    expect(await counted(5)).toEqual([2, 2, 2, 1, 0]);
    expect(await until(first)).toBe(0);
    // Behind the shelf, 10 ms: three draws of 4 ms, or one of 80.
    clock.drawMs = 4;
    const rest = w.rest();
    expect(Math.max(...(await counted(8)))).toBe(3);
    clock.drawMs = 80;
    expect(Math.max(...(await counted(4)))).toBe(1);
    expect(await until(rest)).toBeGreaterThan(0);
  });

  it('in the background, starts each other state’s shaders a frame apart, then draws each once they are ready', async () => {
    const { kit, fake, frame, until } = setup();
    const w = new FlightWarmup(kit);
    const first = w.first();
    fake.ready();
    await until(first);
    const drawnFirst = fake.draws.length;
    const rest = w.rest();
    await frame();
    expect(w.steps.map((s) => s.state)).toEqual(['first', 'dither']);
    // The dithering figurines' paint and roof are new shaders, and so is the meadow's backdrop.
    expect(w.steps[1].programs).toBe(4);
    await frame();
    await frame();
    await frame();
    expect(w.steps.map((s) => [s.state, s.programs])).toEqual([
      ['first', 7],
      ['dither', 4],
      ['world 0', 0],
      ['world 1', 1],
      ['whole', 0],
    ]);
    // Nothing is drawn until they are ready.
    for (let i = 0; i < 3; i++) await frame();
    expect(fake.draws.length).toBe(drawnFirst);
    expect(w.ready).toBe(false);
    fake.ready();
    expect(await until(rest)).toBeGreaterThan(0);
    const all = ['wall:front', 'wall:back', 'wall:roof', 'pig:front', 'pig:back', 'pig:roof', 'sky', 'room:backdrop'];
    const whole = (d: (typeof fake.draws)[number]) => d.drawn.length > 2;
    expect(fake.draws.slice(drawnFirst).filter(whole).map((d) => [d.world, d.fades, d.shelf, d.drawn])).toEqual([
      ['world:room', [0.5, 0.5], 0.5, all],
      ['world:room', [1, 1], 1, all],
    ]);
    // Each world on its own, the figurines and the shelf hidden.
    const worlds = fake.draws.slice(drawnFirst).filter((d) => d.fades[0] === 0);
    expect(worlds.map((d) => [d.world, d.shelf, d.drawn])).toEqual([
      ['world:room', 0, ['sky']],
      ['world:room', 0, ['room:backdrop']],
      ['world:room', 0, ['sky', 'room:backdrop']],
      ['world:meadow', 0, ['sky']],
      ['world:meadow', 0, ['meadow:backdrop']],
      ['world:meadow', 0, ['sky', 'meadow:backdrop']],
    ]);
    expect(fake.draws.at(-1)?.world).toBe('world:room');
    expect(w.ready).toBe(true);
  });

  it('never builds a shader or draws mid-flight', async () => {
    const { kit, fake, frame, until, fly } = setup();
    fake.auto();
    const w = new FlightWarmup(kit);
    await until(w.first());
    const drawn = fake.draws.length;
    const built = fake.programs.length;
    const rest = w.rest();
    fly(true);
    for (let i = 0; i < 24; i++) await frame();
    expect(fake.draws.length).toBe(drawn);
    expect(fake.programs.length).toBe(built);
    expect(w.steps.map((s) => s.state)).toEqual(['first']);
    expect(w.ready).toBe(false);
    fly(false);
    expect(await until(rest)).toBeGreaterThan(0);
    expect(fake.draws.length).toBeGreaterThan(drawn);
    expect(fake.programs.length).toBeGreaterThan(built);
  });

  it('stops between states for a flight, and picks up where it left off', async () => {
    const { kit, fake, frame, until, fly } = setup();
    fake.auto();
    const w = new FlightWarmup(kit);
    await until(w.first());
    const rest = w.rest();
    await frame();
    await frame();
    expect(w.steps.map((s) => s.state)).toEqual(['first', 'dither', 'world 0']);
    fly(true);
    const drawn = fake.draws.length;
    const built = fake.programs.length;
    for (let i = 0; i < 12; i++) await frame();
    expect(w.steps.map((s) => s.state)).toEqual(['first', 'dither', 'world 0']);
    expect([fake.draws.length, fake.programs.length]).toEqual([drawn, built]);
    fly(false);
    expect(await until(rest)).toBeGreaterThan(0);
    expect(w.steps.map((s) => s.state)).toEqual(['first', 'dither', 'world 0', 'world 1', 'whole']);
    expect(w.steps.every((s) => s.drawn > 0)).toBe(true);
  });

  it('holds a flight asked for before it is done, the last ask winning, and lets it go once it is', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { kit, fake, until } = setup();
    fake.auto();
    const w = new FlightWarmup(kit);
    await until(w.first());
    const gone: string[] = [];
    const cue = { show: vi.fn(), hide: vi.fn() };
    expect(w.hold(() => gone.push('pig'), cue)).toBe(false);
    expect(w.hold(() => gone.push('wall'), cue)).toBe(false);
    expect(w.holding).toBe(true);
    // A wait longer than a moment shows the cue, once; it goes as the flight takes off.
    vi.advanceTimersByTime(HOLD_CUE_MS);
    expect(cue.show).toHaveBeenCalledTimes(1);
    expect(gone).toEqual([]);
    expect(await until(w.rest())).toBeGreaterThan(0);
    expect(gone).toEqual(['wall']);
    expect(cue.hide).toHaveBeenCalledTimes(1);
    expect(w.holding).toBe(false);
    // Once ready, a flight goes at once.
    expect(w.hold(() => gone.push('cottage'), cue)).toBe(true);
    expect(gone).toEqual(['wall', 'cottage']);
    expect(cue.show).toHaveBeenCalledTimes(1);
  });

  it('never shows the cue for a wait shorter than a moment', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { kit, fake, until } = setup();
    fake.auto();
    const w = new FlightWarmup(kit);
    await until(w.first());
    const cue = { show: vi.fn(), hide: vi.fn() };
    let gone = false;
    w.hold(() => (gone = true), cue);
    expect(await until(w.rest())).toBeGreaterThan(0);
    vi.advanceTimersByTime(HOLD_CUE_MS * 4);
    expect(gone).toBe(true);
    expect(cue.show).not.toHaveBeenCalled();
    expect(cue.hide).not.toHaveBeenCalled();
  });

  it('lets a held flight go even if the warm-up fails', async () => {
    const { kit, fake, until } = setup();
    fake.auto();
    const w = new FlightWarmup(kit);
    await until(w.first());
    let gone = false;
    w.hold(() => (gone = true));
    kit.renderer.render = () => {
      throw new Error('context lost');
    };
    const rest = w.rest().catch((e: Error) => e.message);
    expect(await until(rest)).toBeGreaterThan(0);
    expect(await rest).toBe('context lost');
    expect(gone).toBe(true);
    expect(w.ready).toBe(true);
  });
});
