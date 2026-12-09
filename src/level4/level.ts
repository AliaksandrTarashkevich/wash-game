import * as THREE from 'three';
import { geometryArea, maskSide, orbitEyes, uvCover, washParts } from '../dirt/meshAtlas';
import { attachDirt, patchMeshDirtMaterial } from '../dirt/meshMaterial';
import { Jelly, jellyUniforms, patchJelly } from '../level2/jelly';
import type { Diorama, Level, LevelKit } from '../levels/level';
import { buildSoilBase } from '../look/base-soil';
import { TABLE } from '../props';
import { MeshHit } from '../spray/meshHit';
import { DogVoice } from './bark';
import { ANATOMY, DOG, loadDog } from './dog';
import { DropCloud, sneezeDrops, spinDrops } from './drops';
import { dogPaint, dogStart, PART_ORDER, toDogLocal } from './look';
import {
  barkLift,
  barksAhead,
  bowDip,
  FaceWatch,
  faceHit,
  REACTION,
  SNEEZE,
  sneezeHead,
  sneezeJolt,
  spinHop,
  spinTurn,
  stillMoving,
  tailWag,
} from './reaction';

/**
 * Level 4: Biscuit, a retriever puppy that has rolled in the mud, on the turntable. Under the thickest cake of mud on
 * its neck there is a red collar with a silver bone that says its name. Water in its face makes it turn away and
 * sneeze; washed clean, it drops into a play bow, barks, spins round with water flying off its coat, and wags its tail.
 */
export const muddyDog: Level = {
  id: 'dog',
  title: 'Muddy puppy',
  saveKey: 'dog',
  photo: 'muddy-puppy.png',
  build,
};

const deg = THREE.MathUtils.degToRad;
const UP = new THREE.Vector3(0, 1, 0);

/** The puppy's pose, all zero at rest: the turn and hop of the spin, the rock about its hind paws, its head, its tail. */
interface Pose {
  spin?: number;
  hop?: number;
  bow?: number;
  headPitch?: number;
  headYaw?: number;
  headRoll?: number;
  tail?: number;
}

/** The name tag shines as metal only where it is clean: under the mud it is as dull as the mud. After the dirt's patch. */
function patchDirtyMetal(mat: THREE.MeshStandardMaterial): void {
  const dirt = mat.onBeforeCompile.bind(mat);
  const key = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    dirt(shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <metalnessmap_fragment>',
      '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - w_left;',
    );
  };
  mat.customProgramCacheKey = () => key() + '|dirty-metal';
  mat.needsUpdate = true;
}

async function build(kit: LevelKit): Promise<Diorama> {
  // It stands in the muddy patch of lawn it has rolled in, on the round piece of garden the pig stands on.
  const spot = DOG.spot;
  const base = buildSoilBase(
    [
      { x: 0.04, z: 0.1, r: 0.44 },
      { x: 0.42, z: 0.38, r: 0.11 },
      { x: -0.4, z: -0.34, r: 0.1 },
    ],
    -5,
    new THREE.Vector2(spot.x, spot.z),
  );
  const lift = -base.bottom;
  const root = new THREE.Group();
  root.add(base.group);

  // It spins and hops on its spot (mover), rocks about its hind paws (bower); its head and its tail turn on their own.
  const dog = await loadDog();
  const mover = new THREE.Group();
  mover.position.set(spot.x, TABLE.H, spot.z);
  mover.rotation.y = DOG.turn;
  const bower = new THREE.Group();
  bower.position.set(ANATOMY.hindPaws[0], ANATOMY.hindPaws[1], ANATOMY.hindPaws[2]);
  dog.position.set(-ANATOMY.hindPaws[0], -ANATOMY.hindPaws[1], -ANATOMY.hindPaws[2]);
  bower.add(dog);
  mover.add(bower);
  root.add(mover);
  root.updateMatrixWorld(true);

  // Its nine parts, the face first, the collar and the tag last. Each part's dirt mask is sized by its area: 2 mm a
  // texel before the atlas scales them to fit.
  const fromRoot = root.matrixWorld.clone().invert();
  const toRoot = (m: THREE.Mesh) => fromRoot.clone().multiply(m.matrixWorld);
  const parts = washParts(dog, (ms) =>
    maskSide(
      ms.reduce((s, m) => s + geometryArea(m.geometry, toRoot(m)), 0),
      ms.reduce((s, m) => s + uvCover(m.geometry), 0) / ms.length,
      DOG.texel,
    ),
  ).sort((a, b) => PART_ORDER.indexOf(a.key) - PART_ORDER.indexOf(b.key));
  const meshes = parts.flatMap((p) => p.meshes);
  const hits = new MeshHit(
    meshes.map((m) => ({ mesh: m, key: m.userData.washPart as string })),
    root,
  );

  // The water comes from the nozzle by the camera, as on the pig's level: what it can't reach (the underside, the fur
  // under the collar, the chest behind the tag) gets no dirt and doesn't count.
  const reachLook = new THREE.Vector3(spot.x, TABLE.H + 0.42, spot.z);
  const body = new THREE.Box3().setFromObject(dog).getBoundingSphere(new THREE.Sphere());
  const eyes = orbitEyes(reachLook, [2.6, 4.5], [deg(2), deg(12), deg(22), deg(32)], 16).map((point) => ({ point, toward: body }));
  const place = { origin: [spot.x, TABLE.H, spot.z] as const, turn: DOG.turn };
  const dirt = kit.meshDirt({
    parts,
    space: root,
    start: dogStart({ ...place, order: parts.map((p) => p.key) }),
    reach: { eyes, occluders: meshes },
    hits,
  });
  // Its coat gives under the water like the pig's skin (level2/jelly.ts), the collar with it; the tag is metal.
  const jelly = new Jelly();
  const jellyU = jellyUniforms();
  const paint = dogPaint(place);
  parts.forEach((p, i) => {
    for (const m of p.meshes) {
      const mat = m.material as THREE.MeshStandardMaterial;
      attachDirt(m, root);
      patchMeshDirtMaterial(mat, dirt, { part: i, paint });
      if (p.key === 'tag') patchDirtyMetal(mat);
      else patchJelly(mat, jellyU, m.matrixWorld.clone().invert().multiply(root.matrixWorld));
    }
  });

  const head = meshes.find((m) => m.userData.washPart === 'head');
  const tail = meshes.find((m) => m.userData.washPart === 'tail');
  const headRest = head ? head.rotation.clone() : new THREE.Euler();
  const tailRest = tail ? tail.rotation.clone() : new THREE.Euler();
  const pose = (p: Pose) => {
    mover.rotation.y = DOG.turn + (p.spin ?? 0);
    mover.position.y = TABLE.H + (p.hop ?? 0);
    bower.rotation.x = p.bow ?? 0;
    head?.rotation.set(headRest.x + (p.headPitch ?? 0), headRest.y + (p.headYaw ?? 0), headRest.z + (p.headRoll ?? 0));
    if (tail) tail.rotation.z = tailRest.z + (p.tail ?? 0);
  };

  /** A point given in the puppy's own frame (x to its left, y up from its paws, z ahead), in turntable space. */
  const fromDog = (x: number, y: number, z: number) =>
    new THREE.Vector3(x, y, z).applyAxisAngle(UP, DOG.turn).add(new THREE.Vector3(spot.x, TABLE.H, spot.z));
  /** A direction of turntable space in the puppy's own frame. */
  const intoDog = (v: THREE.Vector3) => toDogLocal([v.x, v.y, v.z], { origin: [0, 0, 0], turn: DOG.turn });
  const ahead = new THREE.Vector3(0, 0, 1).applyAxisAngle(UP, DOG.turn);
  const left = new THREE.Vector3(1, 0, 0).applyAxisAngle(UP, DOG.turn);

  // The finale's water, flung off its coat as it spins (not off the collar and the tag), and the sneezes' spray.
  const coat = meshes.filter((m) => m.userData.washPart !== 'collar' && m.userData.washPart !== 'tag');
  const spinCloud = new DropCloud(REACTION.drops.count, REACTION.drops.life).set(
    spinDrops(coat, new THREE.Vector3(spot.x, TABLE.H, spot.z), TABLE.H + 0.25),
  );
  const sneezeCloud = new DropCloud(SNEEZE.drops.nose + SNEEZE.drops.ears, SNEEZE.drops.life, 17);
  root.add(spinCloud.mesh, sneezeCloud.mesh);
  const voice = new DogVoice(() => kit.audio());
  const face = new FaceWatch();
  let sneezeT = -1;
  let sneezes = 0;
  let finale = false;
  let barked = false;

  /** A sneeze begins: its sound, and its spray back at `back` (unit: towards where the water came from). */
  const sneeze = (back: THREE.Vector3) => {
    voice.sneeze();
    const ears = [fromDog(ANATOMY.ear[0], ANATOMY.ear[1], ANATOMY.ear[2]), fromDog(-ANATOMY.ear[0], ANATOMY.ear[1], ANATOMY.ear[2])] as const;
    sneezeCloud.set(sneezeDrops(fromDog(ANATOMY.nose[0], ANATOMY.nose[1], ANATOMY.nose[2]), ears, back, left, 3 + sneezes++));
    sneezeT = 0;
  };
  const rest = () => {
    pose({});
    spinCloud.hide();
    sneezeCloud.hide();
    sneezeT = -1;
  };

  return {
    root,
    footing: { bottom: base.bottom, floorR: 20 },
    // No boxes: the puppy is round, its own shapes catch the water (hit).
    proxies: [],
    parts: parts.map((p, i) => ({ id: i, name: p.label })),
    hit(ray) {
      const h = hits.raycast(ray);
      if (!h) return null;
      const normal = h.front ? h.normal : h.normal.clone().negate();
      // One frame for the whole puppy: a stroke runs on across its parts' seams.
      return { kind: 'wash', point: h.point, normal, frame: 0 };
    },
    // The camera looks at the puppy as at the pig, and follows the lifted diorama a third of the way.
    view: { look: new THREE.Vector3(spot.x, 0.42 + lift / 3, spot.z), dist: 4.4, elev: deg(14), azim: 0 },
    focus: new THREE.Vector3(spot.x, lift + TABLE.H + 0.45, spot.z),
    react(t) {
      if (!finale) {
        finale = true;
        face.reset();
        sneezeCloud.hide();
        sneezeT = -1;
      }
      pose({ spin: spinTurn(t), hop: spinHop(t), bow: bowDip(t), headPitch: -barkLift(t), tail: tailWag(t) });
      const flying = spinCloud.show(t);
      if (!barked) {
        barked = true;
        for (const b of barksAhead(t)) voice.bark(b.delay, b.pitch);
      }
      const moving = stillMoving(t) || flying;
      if (!moving) rest();
      return moving;
    },
    update(dt, press) {
      const giving = jelly.update(dt, press);
      jelly.pack(jellyU);
      if (finale) return giving;
      // Water in its face: it turns its face away from it, and sneezes if it stays.
      let hit = false;
      let from = 0;
      if (press) {
        hit = faceHit(toDogLocal([press.point.x, press.point.y, press.point.z], place), intoDog(press.normal));
        from = -intoDog(press.dir)[0];
      }
      if (face.step(dt, hit, from)) sneeze(press ? press.dir.clone().negate() : ahead.clone());
      let flying = false;
      if (sneezeT >= 0) {
        sneezeT += dt;
        flying = sneezeCloud.show(sneezeT);
        if (!flying && sneezeT > SNEEZE.end) {
          sneezeT = -1;
          sneezeCloud.hide();
        }
      }
      const s = face.sneeze >= 0 ? sneezeHead(face.sneeze) : { pitch: 0, roll: 0 };
      const away = face.away;
      pose({
        headYaw: face.side * away * SNEEZE.away.yaw,
        headPitch: s.pitch - away * SNEEZE.away.lift,
        headRoll: s.roll,
        bow: -away * SNEEZE.away.lean + (face.sneeze >= 0 ? sneezeJolt(face.sneeze) : 0),
      });
      return giving || face.moving || flying;
    },
    reset() {
      rest();
      finale = false;
      barked = false;
      face.reset();
      jelly.reset();
      jelly.pack(jellyU);
    },
    dev({ aimAtWorld, mask, uv }) {
      return {
        /** Aims at a point given in the puppy's own frame: x to its left, y up from its paws, z ahead. */
        aimAtDog(x: number, y: number, z: number): void {
          root.updateMatrixWorld(true);
          aimAtWorld(root.localToWorld(fromDog(x, y, z)));
        },
        /** The mask [mud, grime, moss, wet] at the surface of any of its parts nearest a point of its own frame. */
        dirtAtDog: (x: number, y: number, z: number) => mask.sample(uv(0, fromDog(x, y, z), new THREE.Vector3())),
        /** Its anatomy in its own frame (dog.ts ANATOMY): where the nose, the eyes, the tag are. */
        anatomy: () => ANATOMY,
        /** A point of turntable space (where the water lands, say) in the puppy's own frame. */
        toDog: (x: number, y: number, z: number) => toDogLocal([x, y, z], place),
        /** Each part's dirt mask side in texels, before the atlas scales them all to fit (meshAtlas.ts fitScale). */
        masks: () => parts.map((p) => ({ key: p.key, mask: p.mask })),
        /** The dents in the coat now: how deep each is (meters, in is +) and how deep the water presses it. */
        dents: () => jelly.dents.map((d) => ({ x: d.x, target: d.target })),
        /** The face's answer to the water now: how far it has turned away (0–1), and the sneeze's clock (−1: none). */
        face: () => ({ away: face.away, side: face.side, sneeze: face.sneeze }),
        /** Makes it sneeze now, spraying back the way it faces. */
        sneeze(): void {
          face.begin();
          sneeze(ahead.clone());
        },
      };
    },
  };
}
