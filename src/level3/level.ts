import * as THREE from 'three';
import { washParts } from '../dirt/meshAtlas';
import { attachDirt, patchMeshDirtMaterial } from '../dirt/meshMaterial';
import type { Diorama, Level, LevelKit } from '../levels/level';
import { TABLE } from '../props';
import { COTTAGE, loadCottage, modelName } from './cottage';
import { cameraEyes, walkSpots, waterEyes } from './reach';
import { cottageSurprises } from './surprises';
import { partTexels, type PartTexels } from './texels';
import { CottageWalk, WALK_VIEW } from './walk';

/** Level 3: a cottage in its garden, walked as the tiny cleaner; its lantern lights up when it is clean. */
export const cottage: Level = {
  id: 'cottage',
  title: 'Cottage',
  saveKey: 'cottage',
  photo: 'cottage.png',
  // On the turntable in its model, by the window. To try: a tiny world over the clouds, on a round chunk of lawn and
  // soil (?base=soil&bg=sky).
  look: { backdrop: 'window' },
  build,
};

const deg = THREE.MathUtils.degToRad;
const ease = (t: number) => t * t * (3 - 2 * t);

/** A surface whose normal points down more steeply than this (its y) starts clean: about 18° from straight down. */
export const DOWN = -0.95;

/**
 * The dirt a texel of the cottage starts with: grime all over, deeper in the corners; mud splashed up the bottom of
 * the walls; moss where the rain sits, on the roofs and the tops of things. What the water can't reach starts clean,
 * so the end never waits on it: the hidden spots, and what faces straight down (the bottoms of the beams, the
 * chimney's cap from below). The stream only washes those from beneath, and he can't aim up at them.
 */
const START = /* glsl */ `
vec3 startDirt(ivec2 t, vec4 pos, vec4 nrm) {
  if (nrm.w < 0.75 || nrm.y < ${DOWN.toFixed(2)}) return vec3(0.0);
  vec3 pat = texelFetch(uPattern, t, 0).rgb;
  float h = pos.y - uTableH;
  float mud = smoothstep(0.09, 0.0, h) * smoothstep(0.15, 0.5, pat.r);
  float grime = clamp(mix(0.55, 1.0, pat.g) + (1.0 - pos.w) * 0.3, 0.0, 1.0);
  float moss = smoothstep(0.45, 0.85, nrm.y) * smoothstep(0.3, 0.65, pat.b);
  return vec3(mud, grime, moss);
}
`;

/** The model's own turntable (tools/blender/cottage.py), which gives way when the level's look names a base. */
const TURNTABLE = new Set(['turntable_top', 'turntable_rim']);
/** How far the model's lawn reaches from the axis: LAWN_R in tools/blender/cottage.py, and its wavy edge. */
const LAWN_R = 1.07;
/**
 * The bases are built for the other levels' table (props.ts); the cottage's turntable is wider, so he can walk all round
 * the house. A base named for it is widened to match, not made taller: its top reaches as far as the turntable's.
 */
const BASE_WIDEN = COTTAGE.tableR / TABLE.topR;

/** The ground he can walk to, on a grid (meters): where the water and the camera can come from. */
const SPOTS = { step: 0.05, every: 4, room: 0.02 };
/** The heights over his feet the water leaves from: the lance, and where a lobbed arc comes down from. */
const WATER = [0.05, 0.5];
/**
 * How squarely the water must meet a texel for it to count (the wash's own facing, 1 head-on): a third of full speed,
 * about 83° off square. What the stream only grazes (the shutters' inner faces, in the wedge against the wall) would
 * wash several times slower than the rest, a sliver to hunt for: it starts clean instead.
 */
const SQUARE = 0.3;
/**
 * The follow camera's views the bake looks from: turns around him, and [pitch, distance] across what the player can
 * set, from under his chest looking up at the eaves to high over him looking down on the roofs. A narrower view than
 * the player's own: he aims inside the frame, not at its very edge.
 */
const VIEWS = {
  yaws: 8,
  views: [[deg(-25), 0.5], [deg(8), 1.6], [deg(15), 0.6], [deg(35), 1.6], [deg(60), 1.2]] as [number, number][],
  fov: WALK_VIEW.fov * 0.9,
};

async function build(kit: LevelKit): Promise<Diorama> {
  const c = await loadCottage();
  const root = c.root;
  const parts = washParts(root, (meshes) => (meshes[0].userData.washMask as number | undefined) ?? 256);
  const spotsEvery = (every: number) => walkSpots(c.hits, c.solid, { start: COTTAGE.start, ground: COTTAGE.tableY, edge: COTTAGE.edge, ...SPOTS, every });
  const spots = spotsEvery(SPOTS.every);
  // The water goes through what is soft (grass, flowers, leaves), so only the solid stands in its way.
  const occluders = c.meshes.filter((_, i) => c.solid(i));
  const water = waterEyes(spots, WATER);
  // The views are the real camera's, pulled in by what is solid as it is.
  const views = cameraEyes(c.hits, c.solid, spots, { ...VIEWS, floor: COTTAGE.tableY });
  const look = kit.meshDirt({
    parts,
    space: root,
    start: START,
    // Dirt counts where the water can reach it and some view of his shows it, to aim at.
    // The glass behind a curtain: the water washes it, but nobody sees it, so it starts clean.
    reach: [
      { eyes: water, occluders, counts: SQUARE },
      { eyes: views, occluders: [...occluders, ...c.screens] },
    ],
    hits: c.hits,
  });
  // Surprises under the dirt (surprises.ts): a cat in a window, the house number on the door.
  const under = cottageSurprises(root);
  parts.forEach((part, i) => {
    for (const mesh of part.meshes) {
      attachDirt(mesh, root);
      const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
      mesh.material = mat;
      patchMeshDirtMaterial(mat, look, { part: i, under: under.get(part.key) });
    }
  });

  const walk = new CottageWalk({
    root,
    hits: c.hits,
    solid: c.solid,
    edge: COTTAGE.edge,
    cleaner: c.cleaner,
    start: COTTAGE.start,
    yaw: COTTAGE.startYaw,
    ground: COTTAGE.tableY,
  });
  const lantern = lanternLight(c.parts.get('lantern')?.mesh);
  root.add(lantern.group);

  // When the level's look names a base (src/look/), the model's turntable gives way to it, with the garden's lawn laid
  // over its middle. The turntable stays in the model's hits, out of sight, so he walks and the water lands where they
  // did: on the base's top, within a millimetre. With no base named, the group is empty and the turntable stays.
  const base = kit.base({ wet: [], under: LAWN_R / BASE_WIDEN });
  if (base.id) {
    root.traverse((o) => {
      if (TURNTABLE.has(modelName(o))) o.visible = false;
    });
    base.group.scale.set(BASE_WIDEN, 1, BASE_WIDEN);
  }
  root.add(base.group);
  const lift = -base.bottom;

  return {
    root,
    footing: base.footing,
    proxies: [],
    parts: parts.map((p, i) => ({ id: i, name: p.label })),
    view: { look: new THREE.Vector3(0.03, 0.4 + lift, -0.1), dist: 3.1, elev: deg(24), azim: deg(18) },
    focus: walk.focus,
    walk,
    react(t) {
      lantern.set(ease(Math.min(1, t)));
      return t < 1;
    },
    reset() {
      lantern.set(0);
    },
    dev({ mask, uv }) {
      // Where each part's texels lie on its surface, found once, on first use.
      const texels: PartTexels[] = [];
      return {
        walk,
        eyes: { water: water.length, views: views.length },
        /** The spots of ground he can walk to, every `every` steps of the walking grid (the reach bake's by default): [x, ground y, z]. */
        stands(every = SPOTS.every): number[][] {
          return (every === SPOTS.every ? spots : spotsEvery(every)).map((p) => p.toArray());
        },
        /** Stands him at (x, z) facing yaw (0 looks toward +z), the camera behind him. */
        place: (x: number, z: number, yaw: number) => walk.place(x, z, yaw),
        /** Holds the stick at (fwd, side) as the keys would, or lets go (null). */
        stick(fwd: number | null, side = 0): void {
          walk.stick = fwd === null ? null : [fwd, side];
        },
        /** Turns the camera behind him: yaw and pitch in radians, distance in meters. */
        look(yaw: number, pitch: number, dist: number): void {
          walk.cam.yaw = yaw;
          walk.cam.pitch = pitch;
          walk.cam.dist = dist;
        },
        /** Points of the part's surface whose texel still shows dirt, and their normals: every such texel, thinned to about `max`. */
        async dirtyPoints(part: number, max = 600): Promise<{ p: number[]; n: number[] }[]> {
          const t = (texels[part] ??= partTexels(parts[part].meshes, root, look.atlas.uv[part], mask.width, mask.height));
          // The whole mask in one read (as a save packs it), not a GPU stall per point.
          const { data } = await mask.exportState();
          const dirty: number[] = [];
          for (let k = 0; k < t.index.length; k++) {
            const i = t.index[k] * 4;
            if (Math.max(data[i], data[i + 1], data[i + 2]) > 0.05 * 255) dirty.push(k);
          }
          const every = Math.max(1, Math.ceil(dirty.length / max));
          return dirty
            .filter((_, j) => j % every === 0)
            .map((k) => ({ p: Array.from(t.points.subarray(3 * k, 3 * k + 3)), n: Array.from(t.normals.subarray(3 * k, 3 * k + 3)) }));
        },
        /** The dirt [mud, grime, moss, wet] at a point of a part. */
        dirtAt: (part: number, x: number, y: number, z: number) => mask.sample(uv(part, new THREE.Vector3(x, y, z), new THREE.Vector3())),
      };
    },
  };
}

/** A warm light in the lantern by the door, off until the cottage is clean. */
function lanternLight(mesh: THREE.Mesh | undefined): { group: THREE.Group; set(k: number): void } {
  const group = new THREE.Group();
  if (mesh) {
    mesh.geometry.computeBoundingBox();
    mesh.geometry.boundingBox!.getCenter(group.position).applyMatrix4(mesh.matrixWorld);
  }
  const light = new THREE.PointLight('#ffb35c', 0, 0.6, 2);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.006, 12, 8), new THREE.MeshBasicMaterial({ color: '#ffd9a0', toneMapped: false }));
  bulb.visible = false;
  group.add(light, bulb);
  return {
    group,
    set(k) {
      light.intensity = 0.06 * k;
      bulb.visible = k > 0.05;
      (bulb.material as THREE.MeshBasicMaterial).color.setRGB(1, 0.85, 0.63).multiplyScalar(0.3 + 2.2 * k);
    },
  };
}
