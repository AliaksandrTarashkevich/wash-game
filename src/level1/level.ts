import * as THREE from 'three';
import { atlasUv } from '../dirt/atlas';
import { patchDirtMaterial, patchMossTufts } from '../dirt/material';
import type { FrameSource } from '../dirt/surfaces';
import type { Diorama, Level, LevelKit } from '../levels/level';
import { buildBench, buildGrass, buildIvy, buildLamp, buildMoss, buildPlants, lightLamp, TABLE } from '../props';
import { propProxies, wallProxies } from '../spray/aim';
import { loadTexture } from '../textures';
import { buildWall, WALL, wallFrameAt, wallHeight } from '../wall';
import { FRAME, WALL_GAP, behindProp, frameOccluders, levelFrames } from './frames';
import { PARTS, partOf } from './parts';

/** Level 1: the grimy garden wall with a mural under the grime, a bench and a lamp post that lights up at the end. */
export const gardenWall: Level = {
  id: 'wall',
  title: 'Garden wall',
  saveKey: 'level1',
  photo: 'garden-wall.png',
  // Alex's pick from the look spike (docs/art/look-spike.md): the garden chunk on a desk by a window.
  look: { base: 'soil', backdrop: 'window' },
  build,
};

const ease = (t: number) => t * t * (3 - 2 * t);
const deg = THREE.MathUtils.degToRad;

function build(kit: LevelKit): Diorama {
  // The diorama stands on the base of its look (src/look/), a round piece of garden: lawn on top, the soil cut like a
  // cake on the side. It is thicker than a turntable, so the engine lifts everything on it to stand it on the desk.
  const wallZ = -0.12;
  const frontZ = wallZ + WALL.T / 2;
  const base = kit.base({
    // Puddles where the spray runs off the wall.
    wet: [
      { x: 0.4, z: frontZ + 0.08, r: 0.15 },
      { x: 0.22, z: frontZ + 0.12, r: 0.08 },
      { x: 0.6, z: frontZ + 0.16, r: 0.07 },
    ],
    wallZ,
    // The lawn is worn bare where people would stand in front of the bench.
    worn: new THREE.Vector2(-0.33, 0.2),
  });
  const lift = -base.bottom;
  const root = new THREE.Group();
  root.add(base.group);

  // Everything on the table washes: the wall, its pillars, the bench and the lamp. Their dirt lives on the GPU in one
  // atlas, and starts fully grimy.
  const bench = buildBench();
  bench.position.set(-0.33, TABLE.H, frontZ + 0.13);
  bench.rotation.y = 0.04;
  const lamp = buildLamp();
  lamp.position.set(-0.6, TABLE.H, frontZ + 0.07);
  const frames = levelFrames(bench, lamp);
  const dirt = kit.dirt(frames);
  const atlas = dirt.atlas;
  const wall = buildWall({ mural: loadTexture('mural.webp'), dirt });
  wall.position.set(0, TABLE.H, wallZ);
  const washable = (o: THREE.Object3D) => o.children.filter((c) => c.userData.washable) as THREE.Mesh[];
  for (const [prop, frame] of [[bench, FRAME.bench], [lamp, FRAME.lamp]] as const) {
    for (const m of washable(prop)) patchDirtMaterial(m.material as THREE.MeshStandardMaterial, dirt, { frame });
  }
  const wallMeshes = washable(wall);
  const moss = buildMoss();
  const mossUv = moss.anchors.flatMap((a) => atlasUv(frames, atlas.patches, wallFrameAt(a.point), a.point, a.normal).toArray());
  moss.mesh.geometry.setAttribute('aMossUv', new THREE.InstancedBufferAttribute(Float32Array.from(mossUv), 2));
  patchMossTufts(moss.mesh, dirt);
  wall.add(moss.mesh, buildIvy());
  root.add(wall, bench, lamp);

  // The face right behind the bench is out of the stream's reach: it doesn't count, and comes clean with its parts.
  root.updateMatrixWorld(true);
  const benchBox = new THREE.Box3().setFromObject(bench);
  const occluders = frameOccluders(wallZ, [behindProp(benchBox, frontZ)]);
  const sources: FrameSource[] = frames.map((frame) => ({
    frame,
    root: frame.id === FRAME.bench ? bench : frame.id === FRAME.lamp ? lamp : wall,
    meshes: frame.id === FRAME.bench ? washable(bench) : frame.id === FRAME.lamp ? washable(lamp) : wallMeshes,
    occluders: occluders[frame.id],
    // The bench's and the lamp's backs face the wall from a few centimeters: out of reach, so they don't count.
    wallBehind: frame.id === FRAME.bench || frame.id === FRAME.lamp ? { z: frontZ, gap: WALL_GAP } : undefined,
  }));

  root.add(
    buildGrass([
      [-0.63, frontZ + 0.03], [-0.55, frontZ + 0.1], [-0.18, frontZ + 0.02], [0.05, frontZ + 0.03], [0.7, frontZ + 0.04],
      [0.62, frontZ + 0.02], [-0.72, frontZ + 0.02], [0.32, frontZ + 0.03], [-0.45, frontZ + 0.24], [0.55, frontZ + 0.3],
    ]),
    buildPlants([
      [-0.66, frontZ + 0.06, 14], [-0.52, frontZ + 0.03, 8], [-0.2, frontZ + 0.03, 7], [0.66, frontZ + 0.05, 9], [0.12, frontZ + 0.02, 5],
    ]),
  );

  return {
    root,
    // The stream can land below the table top too: down the base's side, and onto the desk if there is one.
    footing: base.footing,
    sources,
    // What the stream can hit, as boxes in turntable space (measured while the table is unturned).
    proxies: [...wallProxies(wallZ), ...propProxies([bench], FRAME.bench, root), ...propProxies([lamp], FRAME.lamp, root)],
    parts: PARTS,
    partAt: partOf,
    // The camera looks at the wall and follows the lifted diorama a third of the way, so the base shows whole. 4.6 m
    // back: the tall wall and the thick base both fit between the cards at the top and the nozzle bar.
    view: { look: new THREE.Vector3(0, 0.5 + lift / 3, -0.02), dist: 4.6, elev: deg(13), azim: deg(4) },
    focus: new THREE.Vector3(0, lift + TABLE.H + wallHeight() * 0.5, frontZ),
    // On the shelf it stands turned a little, so its side and its depth show.
    figurine: { yaw: 0.32 },
    // The street lamp comes on over the first second of the finale.
    react(t) {
      lightLamp(lamp, ease(Math.min(1, t)));
      return t < 1;
    },
    reset() {
      lightLamp(lamp, 0);
    },
    dev({ mask, uv, aimAtWorld }) {
      // A point of the wall's face, in meters from its lower-left corner.
      const face = (x: number, y: number) => new THREE.Vector3(x - WALL.W / 2, y, WALL.T / 2);
      const front = (x: number, y: number) => uv(FRAME.wall, face(x, y), new THREE.Vector3(0, 0, 1));
      return {
        /** Aims at a point of the wall's face. */
        aimAtFace(x: number, y: number): void {
          aimAtWorld(face(x, y).applyMatrix4(wall.matrixWorld));
        },
        grimeAt: (x: number, y: number) => mask.sample(front(x, y))[1],
        wetAt: (x: number, y: number) => mask.sample(front(x, y))[3],
        /** The replay attachment at a point of the wall's face: [clean time, start mud, grime, moss]. */
        replayAt: (x: number, y: number) => mask.sampleReplay(front(x, y)),
      };
    },
  };
}
