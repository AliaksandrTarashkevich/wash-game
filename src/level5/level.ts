import * as THREE from 'three';
import { geometryArea, maskSide, orbitEyes, uvCover, type MeshPart, type ReachEye } from '../dirt/meshAtlas';
import { attachDirt, patchMeshDirtMaterial } from '../dirt/meshMaterial';
import type { Diorama, Level, LevelKit } from '../levels/level';
import { Sequence, type Stage, type StageEvent } from '../levels/sequence';
import { KITCHEN } from '../look/backdrop-kitchen';
import { TABLE } from '../props';
import type { Hit } from '../spray/aim';
import { MeshHit } from '../spray/meshHit';
import { DISH_PAINT, DISH_START, glaze, restCentre, restMatrix } from './dirt';
import { flightPose, FLY_BACK, FLY_IN, FLY_OUT, FLY_SHOW, settle } from './flight';
import { dishTexture } from './patterns';
import { pilePoses, pose, rackPoses, showPose, showPoses, STAND, standPose, type Pose, type ShowSpot } from './places';
import { buildDish, DISHES, type DishId, type Profile } from './shapes';
import { DishVoice } from './sounds';
import { buildStand } from './stand';

/**
 * The board on the kitchen counter, and only the kitchen: the pile and the rack stand in it, so the world key (B, from
 * level-looks) must not swap it away. `worlds: []` says so once LevelLook has the field; until then it rides along
 * unread (a named object, so TypeScript doesn't refuse the extra field), and it needs no line when the two meet.
 */
const LOOK = { base: 'wood', backdrop: 'kitchen', worlds: [] } as const;

/**
 * Level 5: the washing-up. A set of dishes waits dirty in a pile on the kitchen counter. One at a time a dish flies to
 * the stand in the middle of the turntable; soaped, then rinsed clean, it squeaks, sparkles and flies to the drying
 * rack, and the next one flies in. After the sixth, the big plate with a picture under its gravy, the set gathers round the stand,
 * the big plate back in the middle, and a gleam passes over it: the replay and the before/after line cross the whole
 * set. No timer, nothing to fail: a calm one.
 */
export const dishes: Level = {
  id: 'dishes',
  title: 'The dishes',
  saveKey: 'dishes',
  photo: 'the-dishes.png',
  look: LOOK,
  // Each dish is soaped, rests a moment and is rinsed before it counts as clean and flies to the rack (src/soap/).
  soap: 'each',
  build,
};

const deg = THREE.MathUtils.degToRad;

/** Meters of dish per dirt texel before the atlas scales the masks to fit. */
const TEXEL = 0.0025;
/** Pattern canvas sizes: the plates with flowers and a picture get more pixels. */
const PATTERN_SIZE: Record<DishId, number> = { plate: 1024, bowl: 512, mug: 512, saucer: 512, pan: 512, bigPlate: 1024 };
/** The seed of each wash's dirt, kept so a half-washed set comes back with the dirt it had. */
const SEED_KEY = 'wash-game.dishes.seed';

function loadSeed(): number {
  try {
    return Number(localStorage.getItem(SEED_KEY)) || 0;
  } catch {
    return 0;
  }
}

function saveSeed(seed: number): void {
  try {
    localStorage.setItem(SEED_KEY, String(seed));
  } catch {
    // No storage: every visit starts from the same dirt.
  }
}

/** One dish of the set: its shape, the object that carries it, and where it goes. */
interface Dish {
  id: DishId;
  profile: Profile;
  /** The dish in its own frame (body and handle); moved between the kitchen and the turntable. */
  holder: THREE.Group;
  meshes: THREE.Mesh[];
  /** Its copies at its rest pose, where its dirt is made. */
  rest: THREE.Mesh[];
  stand: Pose & { lips: [number, number] };
  pile: Pose;
  rack: Pose;
  /** Where it shows at the end, in turntable space; null: back on the stand (the big plate). */
  show: Pose | null;
  /** How big it is, 0–1, for its sounds. */
  size: number;
}

function build(kit: LevelKit): Diorama {
  // The turntable: a walnut-and-maple board with the stand in its middle. Wet patches darken the wood where the water
  // runs off the dishes.
  const base = kit.base({ wet: [{ x: 0, z: 0.05, r: 0.42 }] });
  const lift = -base.bottom;
  const root = new THREE.Group();
  root.add(base.group);
  const stand = buildStand();
  root.add(stand.group);

  // The dishes, each its own material (its own painted pattern), with copies standing at their rest poses in a space
  // of their own (dirt.ts), where the dirt atlas is made.
  const dishSpace = new THREE.Group();
  const shapes = DISHES.map(buildDish);
  const profiles = Object.fromEntries(shapes.map((s) => [s.spec.id, s.profile])) as Record<DishId, Profile>;
  const piles = pilePoses(profiles);
  const racks = rackPoses(profiles);
  const shows = showPoses(profiles);
  const biggest = Math.max(...shapes.map((s) => s.profile.radius));
  const list: Dish[] = shapes.map((shape, k) => {
    const map = dishTexture(shape, PATTERN_SIZE[shape.spec.id], 8);
    const glazed = new THREE.MeshPhysicalMaterial({ map, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 });
    const handleMat = shape.spec.handle === 'pan' ? new THREE.MeshStandardMaterial({ map, roughness: 0.62 }) : glazed;
    const holder = new THREE.Group();
    holder.name = shape.spec.id;
    const meshes = [new THREE.Mesh(shape.body, glazed), ...(shape.handle ? [new THREE.Mesh(shape.handle, handleMat)] : [])];
    const rest = meshes.map((m) => {
      const r = new THREE.Mesh(m.geometry, m.material);
      r.matrixAutoUpdate = false;
      r.matrix.copy(restMatrix(k));
      dishSpace.add(r);
      return r;
    });
    for (const m of meshes) {
      m.castShadow = true;
      m.receiveShadow = true;
      holder.add(m);
    }
    return {
      id: shape.spec.id,
      profile: shape.profile,
      holder,
      meshes,
      rest,
      stand: standPose(shape.profile),
      pile: piles[shape.spec.id],
      rack: racks[shape.spec.id],
      show: shape.spec.id === 'bigPlate' ? null : shows[shape.spec.id],
      size: shape.profile.radius / biggest,
    };
  });
  dishSpace.updateMatrixWorld(true);

  // One washable part a dish, its mask sized by its area.
  const parts: MeshPart[] = list.map((d) => ({
    key: d.id,
    label: DISHES.find((s) => s.id === d.id)!.label,
    meshes: d.rest,
    mask: maskSide(
      d.rest.reduce((s, m) => s + geometryArea(m.geometry), 0),
      d.rest.reduce((s, m) => s + uvCover(m.geometry), 0),
      TEXEL,
    ),
  }));
  const hits = new MeshHit(
    list.flatMap((d) => d.rest.map((m) => ({ mesh: m, key: d.id }))),
    dishSpace,
  );

  // What the water can reach: each dish as it stands on the stand, seen from all round at the heights the camera
  // takes. Its eyes frame only it (view eyes), and the stand and the board stand by it as they do on the turntable.
  const occluders: THREE.Mesh[] = list.flatMap((d) => d.rest);
  const eyes: ReachEye[] = [];
  const board = new THREE.Mesh(new THREE.CircleGeometry(TABLE.topR, 48).rotateX(-Math.PI / 2).translate(0, TABLE.H, 0));
  list.forEach((d, k) => {
    // From turntable space (around this dish on the stand) to its rest pose.
    const toRest = restMatrix(k).multiply(new THREE.Matrix4().compose(d.stand.p, d.stand.q, new THREE.Vector3(1, 1, 1)).invert());
    const lipAt = (z: number) => new THREE.Matrix4().makeTranslation(0, stand.lips[0].position.y, z);
    for (const [mesh, m] of [
      [stand.plinth, new THREE.Matrix4().makeTranslation(0, TABLE.H, 0)],
      [stand.lips[0], lipAt(d.stand.lips[0])],
      [stand.lips[1], lipAt(d.stand.lips[1])],
      [board, new THREE.Matrix4()],
    ] as const) {
      const o = new THREE.Mesh(mesh.geometry);
      o.matrixAutoUpdate = false;
      o.matrix.multiplyMatrices(toRest, m);
      dishSpace.add(o);
      occluders.push(o);
    }
    const sphere = new THREE.Box3().setFromObject(d.holder).getBoundingSphere(new THREE.Sphere()).applyMatrix4(restMatrix(k));
    const look = restCentre(k);
    for (const point of orbitEyes(look, [3.6], [deg(5), deg(18), deg(31)], 12)) {
      const dist = point.distanceTo(sphere.center);
      eyes.push({ point, view: { at: sphere.center, fov: THREE.MathUtils.radToDeg(2 * Math.atan((sphere.radius * 1.12) / dist)) } });
    }
  });
  dishSpace.updateMatrixWorld(true);

  const seed = { value: loadSeed() };
  const dirt = kit.meshDirt({ parts, space: dishSpace, start: DISH_START, reach: { eyes, occluders }, hits });
  Object.assign(dirt.atlas.uniforms, {
    uDishSeed: seed,
    uDishRect: { value: dirt.atlas.uv },
    uDishAtlas: { value: new THREE.Vector2(dirt.atlas.width, dirt.atlas.height) },
  });
  /** The end's gleam: a band of light passing over the clean set, gathered round the stand (addGleam). */
  const gleam = { value: new THREE.Vector2(-10, 0) };
  /**
   * How much of each dish's dirt shows, 0–1 (DISH_PAINT). "Wash again" makes the new dirt at once; each dish hides it
   * while it flies home from the clean set and lets it come as it lands in the pile.
   */
  const dirtShows = list.map(() => ({ value: 1 }));
  list.forEach((d, k) => {
    for (const r of d.rest) attachDirt(r, dishSpace);
    const mats = new Set(d.meshes.map((m) => m.material as THREE.MeshStandardMaterial));
    for (const mat of mats) {
      patchMeshDirtMaterial(mat, dirt, { part: k, paint: DISH_PAINT });
      if ((mat as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) glaze(mat as THREE.MeshPhysicalMaterial);
      addGleam(mat, gleam, dirtShows[k]);
    }
  });

  // The stand's plinth stops the water; the dish on it washes.
  const standHits = new MeshHit([{ mesh: stand.plinth, key: null }], root);
  const voice = new DishVoice(() => kit.audio());
  const seq = new Sequence(list.length);
  /** Seconds since each dish landed on the stand (its settle), and since the set gathered (the end's gleam). */
  const landed = list.map(() => Infinity);
  let gleamT = -1;
  /** Seconds since the gather began (the set flying from the rack to show round the stand), or -1 before it. */
  let gatherT = -1;
  /** Where each dish was when "Wash again" sent it back to the pile, in world space (null: from the rack). */
  const backFrom: (Pose | null)[] = list.map(() => null);
  /** Seconds since each dish landed back in the pile, its new dirt coming (dirtShows); -1 while none is coming. */
  const DIRT_COMES = 0.35;
  const dirtComing = list.map(() => -1);
  let seeded = false;
  const restored = new Set<number>();
  const lips: [number, number] = [...list[0].stand.lips];

  // The gather at the end: a beat with the rack full, then the set flies to the turntable one after another (the mug
  // after its saucer, to land on it), the big plate last, back onto the stand; it rests there through the replay and
  // the card.
  const GATHER = { pause: 0.5, stagger: 0.2, fly: 1.1, rest: 0.6 };
  const GATHER_ORDER: DishId[] = ['pan', 'bowl', 'saucer', 'mug', 'plate', 'bigPlate'];
  const gatherAt = list.map((d) => GATHER.pause + GATHER_ORDER.indexOf(d.id) * GATHER.stagger);
  const GATHER_FOR = Math.max(...gatherAt) + GATHER.fly + GATHER.rest;
  const BIG = list.findIndex((d) => d.id === 'bigPlate');
  /** How far dish k is on its way to the show, 0–1 (0 before it leaves the rack); -1 while there's no gather. */
  const gathered = (k: number) => (gatherT < 0 ? -1 : THREE.MathUtils.clamp((gatherT - gatherAt[k]) / GATHER.fly, 0, 1));

  // Where each dish stands now, by its stage.
  const tmp = pose(new THREE.Vector3(), new THREE.Quaternion());
  /** A pose in turntable space, in world space (the kitchen's, where the dishes fly). */
  const toWorld = (local: Pose) => {
    root.updateWorldMatrix(true, false);
    const m = new THREE.Matrix4().compose(local.p, local.q, new THREE.Vector3(1, 1, 1)).premultiply(root.matrixWorld);
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    m.decompose(p, q, new THREE.Vector3());
    return pose(p, q);
  };
  const standWorld = (d: Dish) => toWorld(d.stand);
  const showOf = (d: Dish) => d.show ?? d.stand;
  /**
   * Whether the dishes off the turntable may go into the kitchen yet: not before the first frame. The engine compiles
   * the kitchen's shaders before it has made the dirt the dishes' materials read, so until then they wait off stage.
   */
  let staged = false;
  const put = (d: Dish, parent: THREE.Object3D, at: Pose) => {
    if (parent === KITCHEN.dishes && !staged) {
      d.holder.removeFromParent();
      return;
    }
    if (d.holder.parent !== parent) parent.add(d.holder);
    d.holder.position.copy(at.p);
    d.holder.quaternion.copy(at.q);
    d.holder.updateMatrix();
  };
  const place = (k: number) => {
    const d = list[k];
    const s: Stage = seq.stage[k];
    const t = seq.progress(k);
    if (s === 'play' || s === 'clean') {
      tmp.p.copy(d.stand.p);
      tmp.p.y -= settle(landed[k]);
      tmp.q.copy(d.stand.q);
      put(d, root, tmp);
    } else if (s === 'waiting') put(d, KITCHEN.dishes, d.pile);
    else if (s === 'away') {
      const u = gathered(k);
      if (u <= 0) put(d, KITCHEN.dishes, d.rack);
      else if (u < 1) put(d, KITCHEN.dishes, flightPose(d.rack, toWorld(showOf(d)), u, FLY_SHOW, tmp));
      else {
        const at = showOf(d);
        tmp.p.copy(at.p);
        tmp.p.y -= settle(gatherT - gatherAt[k] - GATHER.fly);
        tmp.q.copy(at.q);
        put(d, root, tmp);
      }
    } else if (s === 'in') put(d, KITCHEN.dishes, flightPose(d.pile, standWorld(d), t, FLY_IN, tmp));
    else if (s === 'out') put(d, KITCHEN.dishes, flightPose(standWorld(d), d.rack, t, FLY_OUT, tmp));
    else put(d, KITCHEN.dishes, flightPose(backFrom[k] ?? d.rack, d.pile, t, FLY_BACK, tmp));
  };
  const placeAll = () => list.forEach((_, k) => place(k));

  const answer = (events: StageEvent[]) => {
    for (const e of events) {
      const d = list[e.item];
      if (e.to === 'in') voice.fly(seq.timing.inFor);
      if (e.to === 'out') voice.fly(seq.timing.outFor);
      if (e.to === 'play') {
        landed[e.item] = 0;
        voice.tock(d.size);
      }
      if (e.to === 'away') voice.clink(d.size);
      if (e.from === 'back' && e.to === 'waiting') {
        voice.clink(d.size * 0.6);
        dirtComing[e.item] = 0;
      }
    }
  };

  /** The lips slide to hold the dish on the stand (or the one coming); returns whether they still move. */
  const slideLips = (dt: number) => {
    // At the end the lips hold the big plate, back on the stand.
    const k = seq.current ?? (gatherT >= 0 ? BIG : null);
    if (k === null) return false;
    const target = list[k].stand.lips;
    let moving = false;
    for (let i = 0; i < 2; i++) {
      const next = lips[i] + (target[i] - lips[i]) * (1 - Math.exp(-dt / 0.12));
      lips[i] = Math.abs(next - target[i]) < 1e-4 ? target[i] : next;
      moving ||= lips[i] !== target[i];
      stand.lips[i].position.z = lips[i];
    }
    return moving;
  };

  const GLEAM_FOR = 1.6;
  const showGleam = (t: number) => {
    const u = Math.min(1, Math.max(0, t / GLEAM_FOR));
    gleam.value.set(THREE.MathUtils.lerp(-1.7, 1.9, u), Math.sin(Math.PI * u) * 0.9);
  };

  /** From a dish's rest pose to where it stands now, in turntable space (Diorama.moved). */
  const movedOf = (k: number): THREE.Matrix4 => {
    const d = list[k];
    const now =
      d.holder.parent === root ? d.holder.matrix : new THREE.Matrix4().compose(d.stand.p, d.stand.q, new THREE.Vector3(1, 1, 1));
    return now.clone().multiply(restMatrix(k).invert());
  };

  placeAll();
  slideLips(10);
  root.updateMatrixWorld(true);

  const invRay = new THREE.Ray();
  /** Where a ray meets dish k as it stands now, in turntable space, or null. */
  const dishHit = (k: number, ray: THREE.Ray) => {
    const m = movedOf(k);
    invRay.copy(ray).applyMatrix4(m.clone().invert());
    const h = hits.raycast(invRay, Infinity, (src) => hits.sources[src].key === list[k].id);
    if (!h) return null;
    const point = h.point.clone().applyMatrix4(m);
    const normal = (h.front ? h.normal : h.normal.clone().negate()).transformDirection(m);
    return { point, normal, distance: point.distanceTo(ray.origin) };
  };
  return {
    root,
    footing: base.footing,
    // The dish on the stand catches the water by its own shape (hit); nothing is boxed.
    proxies: [],
    parts: list.map((d, i) => ({ id: i, name: parts[i].label })),
    hit(ray): Hit | null {
      let best: Hit | null = null;
      let bestD = Infinity;
      const s = standHits.raycast(ray);
      if (s) {
        best = { kind: 'solid', point: s.point, normal: s.front ? s.normal : s.normal.clone().negate(), frame: null };
        bestD = s.distance;
      }
      const k = seq.current;
      if (k !== null && (seq.stage[k] === 'play' || seq.stage[k] === 'clean')) {
        const h = dishHit(k, ray);
        if (h && h.distance < bestD) {
          best = { kind: 'wash', point: h.point, normal: h.normal, frame: k };
          bestD = h.distance;
        }
      }
      // At the end the water splashes off the clean set round the stand, not through it.
      if (gatherT >= 0) {
        list.forEach((d, i) => {
          if (d.holder.parent !== root) return;
          const h = dishHit(i, ray);
          if (h && h.distance < bestD) {
            best = { kind: 'solid', point: h.point, normal: h.normal, frame: null };
            bestD = h.distance;
          }
        });
      }
      return best;
    },
    moved: movedOf,
    partDone(part, wasSaved) {
      if (wasSaved) {
        restored.add(part);
        seq.restore(restored);
        placeAll();
        slideLips(10);
        return;
      }
      seq.done(part);
      voice.squeak();
    },
    // The camera looks at the dish on the stand, a little over the board.
    view: { look: new THREE.Vector3(0, TABLE.H + 0.4 + lift * 0.6, 0), dist: 4.3, elev: deg(13), azim: 0 },
    focus: new THREE.Vector3(0, lift + TABLE.H + 0.45, 0),
    react(t) {
      if (!seeded) {
        // The next wash gets new dirt: "Wash again" resets the mask with it, and so does the next visit.
        seeded = true;
        seed.value += 1;
        saveSeed(seed.value);
      }
      if (t > 30) {
        // Shown done: the set at once where the end leaves it, round the stand.
        seq.finish();
        gatherT = GATHER_FOR;
        gleam.value.set(-10, 0);
        placeAll();
        slideLips(10);
        return false;
      }
      // The last dish lands in the rack; the set gathers round the stand; a gleam passes over it.
      if (!seq.finished) return true;
      if (gatherT < 0) gatherT = 0;
      if (gatherT < GATHER_FOR) return true;
      if (gleamT < 0) gleamT = 0;
      return gleamT <= GLEAM_FOR;
    },
    update(dt) {
      staged = true;
      answer(seq.update(dt));
      for (let k = 0; k < landed.length; k++) landed[k] += dt;
      const sliding = slideLips(dt);
      let gathering = false;
      if (gatherT >= 0 && gatherT < GATHER_FOR) {
        const before = gatherT;
        gatherT = Math.min(GATHER_FOR, gatherT + dt);
        // One soft whoosh under the whole flight of the set, and a clink as each lands.
        if (before < GATHER.pause && gatherT >= GATHER.pause) voice.fly(GATHER_FOR - GATHER.pause - GATHER.rest);
        list.forEach((d, k) => {
          const land = gatherAt[k] + GATHER.fly;
          if (before < land && gatherT >= land) {
            if (d.show) voice.clink(d.size * 0.5);
            else voice.tock(d.size);
          }
        });
        gathering = true;
      }
      let dirtying = false;
      dirtComing.forEach((t, k) => {
        if (t < 0) return;
        dirtComing[k] = t + dt;
        dirtShows[k].value = Math.min(1, dirtComing[k] / DIRT_COMES);
        if (dirtShows[k].value >= 1) dirtComing[k] = -1;
        else dirtying = true;
      });
      let gleaming = false;
      if (gleamT >= 0 && gleamT <= GLEAM_FOR) {
        gleamT += dt;
        showGleam(gleamT);
        gleaming = true;
      }
      placeAll();
      const settling = landed.some((t) => t < 0.6);
      return seq.moving || sliding || settling || gathering || dirtying || gleaming;
    },
    reset() {
      seeded = false;
      list.forEach((d, k) => {
        if (!d.holder.parent) return void (backFrom[k] = null);
        d.holder.updateWorldMatrix(true, false);
        const at = pose(new THREE.Vector3(), new THREE.Quaternion());
        d.holder.matrixWorld.decompose(at.p, at.q, new THREE.Vector3());
        backFrom[k] = at;
      });
      gatherT = -1;
      gleamT = -1;
      gleam.value.set(-10, 0);
      restored.clear();
      answer(seq.reset());
      // The new dirt is made already: the dishes flying home keep it hidden until each lands in the pile.
      list.forEach((_, k) => {
        dirtComing[k] = -1;
        dirtShows[k].value = seq.stage[k] === 'back' ? 0 : 1;
      });
      placeAll();
    },
    dev({ aimAtWorld, mask, uv }) {
      /** A point given in the dish on the stand's own frame (y along its axis, its front +y), in turntable space. */
      const onStand = (x: number, y: number, z: number) => {
        const k = seq.current ?? 0;
        return new THREE.Vector3(x, y, z).applyMatrix4(new THREE.Matrix4().compose(list[k].stand.p, list[k].stand.q, new THREE.Vector3(1, 1, 1)));
      };
      return {
        /**
         * Where each dish is: its stage, which one stands on the stand, how far the gather at the end is (seconds, -1
         * before it), and each dish's middle in world space (null while it's off stage).
         */
        dishes: () => ({
          stage: [...seq.stage],
          current: seq.current,
          playing: seq.playing,
          gather: +gatherT.toFixed(3),
          gathered: gatherT >= GATHER_FOR,
          dirtShows: dirtShows.map((u) => +u.value.toFixed(2)),
          at: list.map((d) => (d.holder.parent ? d.holder.getWorldPosition(new THREE.Vector3()).toArray().map((v) => +v.toFixed(3)) : null)),
        }),
        /** The set at once where the end leaves it: in show round the stand (for frames). */
        showNow(): void {
          seq.finish();
          gatherT = GATHER_FOR;
          gleamT = -1;
          gleam.value.set(-10, 0);
          placeAll();
          slideLips(10);
        },
        /** Moves a dish's show spot, to try a layout live (lost on reload; the table is SHOW in places.ts). */
        showSpot(id: DishId, spot: ShowSpot): void {
          const d = list.find((x) => x.id === id);
          if (!d || !d.show) return;
          d.show = showPose(spot);
          placeAll();
        },
        /** Aims at a point of the dish on the stand, in its own frame (y along its axis, the front +y; meters). */
        aimAtDish(x: number, y: number, z: number): void {
          root.updateMatrixWorld(true);
          aimAtWorld(root.localToWorld(onStand(x, y, z)));
        },
        /** The mask [food, film, crust, wet] at dish k's surface nearest a point of its own frame. */
        dirtAtDish: (k: number, x: number, y: number, z: number) =>
          mask.sample(uv(k, new THREE.Vector3(x, y, z).applyMatrix4(restMatrix(k)), new THREE.Vector3())),
        /** The seed of this wash's dirt. */
        seed: () => seed.value,
        /** Each dish's dirt mask side in texels, before the atlas scales them all to fit. */
        masks: () => parts.map((p) => ({ key: p.key, mask: p.mask })),
        /** Shows the end's gleam `t` seconds in, held there until the next frame moves it on (for frames). */
        gleamAt(t: number): void {
          gleamT = Math.min(t, GLEAM_FOR);
          showGleam(gleamT);
        },
      };
    },
  };
}

/**
 * The end's gleam on a dish's material: a band of warm light that passes over the set from left to right (`gleam`: x
 * the band's middle in world x, y its strength), only where the dish is clean; and how much of its dirt shows (`show`,
 * 0–1, which DISH_PAINT reads). Chains onto the dirt's patch.
 */
function addGleam(mat: THREE.MeshStandardMaterial, gleam: { value: THREE.Vector2 }, show: { value: number }): void {
  const before = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    before.call(mat, shader, renderer);
    shader.uniforms.uDishGleam = gleam;
    shader.uniforms.uDishShow = show;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDishWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDishWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDishWorld;\nuniform vec2 uDishGleam;\nuniform float uDishShow;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n{ float d_band = (vDishWorld.x + 0.35 * vDishWorld.y - uDishGleam.x) / 0.06;\n  totalEmissiveRadiance += vec3(1.0, 0.94, 0.82) * exp(-d_band * d_band) * uDishGleam.y * (1.0 - w_left); }',
      );
  };
  mat.customProgramCacheKey = () => `dish-gleam-v3:${key}`;
  mat.needsUpdate = true;
}
