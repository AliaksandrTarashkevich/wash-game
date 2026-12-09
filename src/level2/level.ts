import * as THREE from 'three';
import { geometryArea, maskSide, orbitEyes, uvCover, washParts } from '../dirt/meshAtlas';
import { attachDirt, patchMeshDirtMaterial } from '../dirt/meshMaterial';
import type { Diorama, Level, LevelKit } from '../levels/level';
import { buildSoilBase } from '../look/base-soil';
import { TABLE } from '../props';
import { MeshHit } from '../spray/meshHit';
import { PART_ORDER, PIG_PAINT, pigStart } from './look';
import { Jelly, jellyUniforms, patchJelly } from './jelly';
import { OinkVoice } from './oink';
import { Droplets, flingDrops, loadPig, PIG } from './pig';
import { loadProps, PROP_KEYS, type PropKey } from './props';
import { oinksAhead, REACTION, shakeRoll, shakeSink, stillMoving, tailSwing } from './reaction';

/**
 * Level 2: a pig caked in mud on the turntable, a little fence piece and a tin bucket by it, splashed too. Washed clean,
 * the pig shakes the water off, wiggles its tail and oinks.
 */
export const muddyPig: Level = {
  id: 'pig',
  title: 'Muddy pig',
  saveKey: 'pig',
  photo: 'muddy-pig.png',
  build,
};

const deg = THREE.MathUtils.degToRad;

async function build(kit: LevelKit): Promise<Diorama> {
  // The pig stands in a muddy patch of lawn, on the same round piece of garden the wall stands on (src/look/). No
  // wall here, so no lawn is kept clear for one.
  const spot = PIG.spot;
  const base = buildSoilBase(
    [
      { x: 0.05, z: 0.12, r: 0.42 },
      { x: -0.38, z: 0.4, r: 0.12 },
      { x: 0.45, z: -0.32, r: 0.1 },
    ],
    -5,
    new THREE.Vector2(spot.x, spot.z),
  );
  const lift = -base.bottom;
  const root = new THREE.Group();
  root.add(base.group);

  // It shakes about its long axis, low down so its hooves hardly slide: a pivot carries it. The fence and the bucket
  // stand still on the lawn by it (props.ts).
  const [pig, props] = await Promise.all([loadPig(), loadProps(TABLE.H)]);
  const shaker = new THREE.Group();
  shaker.position.set(spot.x, TABLE.H + REACTION.pivot, spot.z);
  shaker.rotation.y = PIG.turn;
  pig.position.y = -REACTION.pivot;
  shaker.add(pig);
  root.add(shaker);
  root.add(props);
  root.updateMatrixWorld(true);

  // Its seven parts, the face first, then the fence and the bucket. Each part's dirt mask is sized by its area: 2 mm a
  // texel before the atlas scales them to fit.
  const fromRoot = root.matrixWorld.clone().invert();
  const toRoot = (m: THREE.Mesh) => fromRoot.clone().multiply(m.matrixWorld);
  const parts = washParts(root, (ms) =>
    maskSide(
      ms.reduce((s, m) => s + geometryArea(m.geometry, toRoot(m)), 0),
      ms.reduce((s, m) => s + uvCover(m.geometry), 0) / ms.length,
      PIG.texel,
    ),
  ).sort((a, b) => PART_ORDER.indexOf(a.key) - PART_ORDER.indexOf(b.key));
  const meshes = parts.flatMap((p) => p.meshes);
  const isProp = (key: unknown): key is PropKey => PROP_KEYS.includes(key as PropKey);
  const pigMeshes = meshes.filter((m) => !isProp(m.userData.washPart));
  const hits = new MeshHit(
    meshes.map((m) => ({ mesh: m, key: m.userData.washPart as string })),
    root,
  );

  // The water comes from the nozzle by the camera: from anywhere round the turning table, 2.4 to 6.2 m away, from
  // level to 32° up. What it can't reach from there (the underside) gets no dirt and doesn't count.
  const reachLook = new THREE.Vector3(spot.x, TABLE.H + 0.42, spot.z);
  const body = new THREE.Box3().setFromObject(pig).union(new THREE.Box3().setFromObject(props)).getBoundingSphere(new THREE.Sphere());
  const eyes = orbitEyes(reachLook, [2.6, 4.5], [deg(2), deg(12), deg(22), deg(32)], 16).map((point) => ({ point, toward: body }));
  const place = { origin: [spot.x, TABLE.H, spot.z] as const, turn: PIG.turn };
  const dirt = kit.meshDirt({
    parts,
    space: root,
    start: pigStart({ ...place, order: parts.map((p) => p.key) }),
    reach: { eyes, occluders: meshes },
    hits,
  });
  // Its skin gives under the water like jelly (jelly.ts): one set of dents, moved by each mesh's vertex shader. The
  // fence and the bucket stay hard.
  const jelly = new Jelly();
  const jellyU = jellyUniforms();
  parts.forEach((p, i) => {
    for (const m of p.meshes) {
      attachDirt(m, root);
      patchMeshDirtMaterial(m.material as THREE.MeshStandardMaterial, dirt, { part: i, paint: PIG_PAINT });
      if (!isProp(p.key)) patchJelly(m.material as THREE.Material, jellyU, m.matrixWorld.clone().invert().multiply(root.matrixWorld));
    }
  });

  // The reaction: the tail wiggles about its root, the drops fly off the back and flanks, two oinks.
  const tail = pigMeshes.find((m) => m.userData.washPart === 'tail');
  const tailRest = tail ? tail.rotation.clone() : new THREE.Euler();
  const ahead = new THREE.Vector3(Math.sin(PIG.turn), 0, Math.cos(PIG.turn));
  const drops = new Droplets(flingDrops(pigMeshes, { point: shaker.position.clone(), dir: ahead }, TABLE.H + 0.3));
  root.add(drops.mesh);
  const voice = new OinkVoice(() => kit.audio());
  let oinked = false;
  const rest = () => {
    shaker.rotation.z = 0;
    shaker.position.y = TABLE.H + REACTION.pivot;
    tail?.rotation.copy(tailRest);
    drops.hide();
  };

  /** A point given in the pig's own frame (x to its left, y up from its hooves, z ahead), in turntable space. */
  const fromPig = (x: number, y: number, z: number) =>
    new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), PIG.turn).add(new THREE.Vector3(spot.x, TABLE.H, spot.z));

  return {
    root,
    footing: { bottom: base.bottom, floorR: 20 },
    // No boxes: the pig is round, its own shapes catch the water (hit).
    proxies: [],
    parts: parts.map((p, i) => ({ id: i, name: p.label })),
    hit(ray) {
      const h = hits.raycast(ray);
      if (!h) return null;
      // One frame for the whole pig, so a stroke runs on across its parts' seams; one each for the fence and the
      // bucket, so a stroke doesn't run on through the air from one to the next.
      const frame = h.key === 'fence' ? 1 : h.key === 'bucket' ? 2 : 0;
      return { kind: 'wash', point: h.point, normal: h.front ? h.normal : h.normal.clone().negate(), frame };
    },
    // The camera looks at the pig and follows the lifted diorama a third of the way, so the base shows whole.
    view: { look: new THREE.Vector3(spot.x, 0.42 + lift / 3, spot.z), dist: 4.4, elev: deg(14), azim: 0 },
    focus: new THREE.Vector3(spot.x, lift + TABLE.H + 0.45, spot.z),
    react(t) {
      shaker.rotation.z = shakeRoll(t);
      shaker.position.y = TABLE.H + REACTION.pivot - shakeSink(t);
      if (tail) tail.rotation.z = tailRest.z + tailSwing(t);
      const flying = drops.show(t);
      if (!oinked) {
        oinked = true;
        for (const o of oinksAhead(t)) voice.play(o.delay, o.pitch);
      }
      const moving = stillMoving(t) || flying;
      if (!moving) rest();
      return moving;
    },
    update(dt, press) {
      // Only the pig's skin gives: water on the fence or the bucket leaves it be.
      const on = press && hits.nearest(press.point, 0.02)?.key;
      const giving = jelly.update(dt, on && !isProp(on) ? press : null);
      jelly.pack(jellyU);
      return giving;
    },
    reset() {
      rest();
      oinked = false;
      jelly.reset();
      jelly.pack(jellyU);
    },
    dev({ aimAtWorld, mask, uv }) {
      return {
        /** Aims at a point given in the pig's own frame: x to its left, y up from its hooves, z ahead. */
        aimAtPig(x: number, y: number, z: number): void {
          root.updateMatrixWorld(true);
          aimAtWorld(root.localToWorld(fromPig(x, y, z)));
        },
        /** The mask [mud, grime, moss, wet] at the pig's surface nearest a point of its own frame. */
        dirtAtPig: (x: number, y: number, z: number) => mask.sample(uv(0, fromPig(x, y, z), new THREE.Vector3())),
        /** Aims at a point of the turntable (x, z on it, y up from the lawn): the fence and the bucket are on it. */
        aimAtTable(x: number, y: number, z: number): void {
          root.updateMatrixWorld(true);
          aimAtWorld(root.localToWorld(new THREE.Vector3(x, TABLE.H + y, z)));
        },
        /** The mask [mud, grime, moss, wet] at the surface nearest a point of the turntable (y up from the lawn). */
        dirtAtTable: (x: number, y: number, z: number) => mask.sample(uv(0, new THREE.Vector3(x, TABLE.H + y, z), new THREE.Vector3())),
        /** Each part's dirt mask side in texels, before the atlas scales them all to fit (meshAtlas.ts fitScale). */
        masks: () => parts.map((p) => ({ key: p.key, mask: p.mask })),
        /** The dents in the skin now: how deep each is (meters, in is +) and how deep the water presses it. */
        dents: () => jelly.dents.map((d) => ({ x: d.x, target: d.target })),
      };
    },
  };
}
