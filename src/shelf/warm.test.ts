import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Fader, type LevelRig } from './rig';
import { warmFlights } from './warm';

/** A stand-in renderer that notes, at each draw, what it would draw and where. */
function fakeRenderer(start: THREE.WebGLRenderTarget | null, scene: THREE.Scene, rigs: LevelRig[], shelf: { o: number }) {
  let target = start;
  const draws: { target: unknown; fades: number[]; shelf: number; culled: number; shadows: boolean; world: string }[] = [];
  const calls: string[] = [];
  const renderer = {
    shadowMap: { needsUpdate: false },
    getRenderTarget: () => target,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => {
      target = t;
    },
    render: () => {
      calls.push('render');
      let culled = 0;
      scene.traverse((o) => {
        if (o.frustumCulled) culled++;
      });
      const world = scene.children.find((o) => o.name.startsWith('world:'))?.name ?? '';
      draws.push({ target, fades: rigs.map((r) => r.fade.value), shelf: shelf.o, culled, shadows: renderer.shadowMap.needsUpdate, world });
      renderer.shadowMap.needsUpdate = false;
    },
    compile: () => {
      calls.push('compile');
      return new Set();
    },
  };
  return { renderer, draws, calls, target: () => target };
}

function setup() {
  const scene = new THREE.Scene();
  const rigs = [0, 1].map(() => {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
    scene.add(root);
    return { fade: new Fader(root) } as unknown as LevelRig;
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(), new THREE.MeshBasicMaterial());
  sky.frustumCulled = false;
  scene.add(sky);
  rigs[0].fade.set(0);
  const shelf = { o: 0, setOpacity(o: number) { this.o = o; } };
  const buffer = new THREE.WebGLRenderTarget(4, 4);
  const fake = fakeRenderer(null, scene, rigs, shelf);
  const camera = new THREE.PerspectiveCamera();
  return { scene, rigs, sky, shelf, buffer, fake, camera };
}

describe('readying the GPU for flights at load', () => {
  it('draws everything into the game buffer, whole and then dithering, none of it culled, shadows too', () => {
    const { scene, rigs, shelf, buffer, fake, camera } = setup();
    warmFlights(fake.renderer as unknown as THREE.WebGLRenderer, scene, camera, buffer, rigs, shelf, 0);
    expect(fake.draws).toEqual([
      { target: buffer, fades: [1, 1], shelf: 1, culled: 0, shadows: true, world: '' },
      { target: buffer, fades: [0.5, 0.5], shelf: 0.5, culled: 0, shadows: true, world: '' },
    ]);
    expect(fake.calls).toEqual(['compile', 'compile', 'render', 'render']);
  });

  it('leaves the scene as it found it, and the shadows to be drawn afresh', () => {
    const { scene, rigs, sky, shelf, buffer, fake, camera } = setup();
    warmFlights(fake.renderer as unknown as THREE.WebGLRenderer, scene, camera, buffer, rigs, shelf, 0);
    expect(rigs.map((r) => r.fade.value)).toEqual([0, 1]);
    expect(shelf.o).toBe(0);
    expect(fake.target()).toBeNull();
    expect(sky.frustumCulled).toBe(false);
    scene.traverse((o) => {
      if (o !== sky) expect(o.frustumCulled).toBe(true);
    });
    expect(fake.renderer.shadowMap.needsUpdate).toBe(true);
  });

  it('starts compiling every state before it draws any, so the shaders build side by side', () => {
    const { scene, rigs, shelf, buffer, fake, camera } = setup();
    warmFlights(fake.renderer as unknown as THREE.WebGLRenderer, scene, camera, buffer, rigs, shelf, 0, {
      put: [() => {}, () => {}],
      back: () => {},
    });
    expect(fake.calls).toEqual(['compile', 'compile', 'compile', 'compile', 'render', 'render', 'render', 'render']);
  });

  it('draws each world a flight can cut to on its own first, then puts back the one that stood', () => {
    const { scene, rigs, shelf, buffer, fake, camera } = setup();
    const worldOf = (name: string) => {
      const g = new THREE.Group();
      g.name = `world:${name}`;
      g.add(new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial()));
      return g;
    };
    const window = worldOf('window');
    const sky = worldOf('sky');
    const put = (g: THREE.Group) => () => {
      scene.remove(window, sky);
      scene.add(g);
    };
    put(window)();
    warmFlights(fake.renderer as unknown as THREE.WebGLRenderer, scene, camera, buffer, rigs, shelf, 0, {
      put: [put(window), put(sky)],
      back: put(window),
    });
    expect(fake.draws.map((d) => [d.world, d.fades, d.shelf, d.culled])).toEqual([
      ['world:window', [0, 0], 0, 0],
      ['world:sky', [0, 0], 0, 0],
      ['world:window', [1, 1], 1, 0],
      ['world:window', [0.5, 0.5], 0.5, 0],
    ]);
    expect(scene.children).toContain(window);
    expect(scene.children).not.toContain(sky);
    expect(sky.children[0].frustumCulled).toBe(true);
    expect(rigs.map((r) => r.fade.value)).toEqual([0, 1]);
  });
});
