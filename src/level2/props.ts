import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { PIG } from './pig';

/**
 * The little wooden fence piece and the tin bucket by the pig, as in the concept
 * (media/007-wash-game/concepts/pig-A.png): the fence behind its turned head, the bucket by its tail. They stand clean
 * and the water stops at them, but only the pig is washed (Alex, 2026-12-09). `public/models/pig-props.glb` (made by
 * tools/blender/pig_props.py): `wash:fence` and `wash:bucket`, made as washable parts in case they ever are, each with
 * its origin on the ground under its middle; the fence runs along its own x and faces +z.
 */
export const PROPS = {
  url: `${import.meta.env.BASE_URL}models/pig-props.glb`,
  /**
   * Where it stands on the turntable (x, z), its turn about the vertical (radians), and half its size on the ground:
   * its rails' length, its posts' depth. It runs along the pig on the pig's far side, its rails toward the camera.
   */
  fence: { at: [-0.56, -0.32] as const, turn: PIG.turn + Math.PI / 2, half: [0.286, 0.048] as const },
  /** Where it stands (x, z), the radius it takes on the ground (its rim and the handle's ears), its rim's height. */
  bucket: { at: [0.725, 0.115] as const, r: 0.135, top: 0.24 },
};

export type PropKey = 'fence' | 'bucket';

/** A prop's footprint on the turntable, (x, z): the fence's four corners, points round the bucket's rim. */
export function outline(key: PropKey): [number, number][] {
  if (key === 'bucket') {
    const { at, r } = PROPS.bucket;
    return Array.from({ length: 24 }, (_, i) => {
      const a = (2 * Math.PI * i) / 24;
      return [at[0] + r * Math.cos(a), at[1] + r * Math.sin(a)];
    });
  }
  const { at, turn, half } = PROPS.fence;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  // A node turned by `turn` about y carries its own (x, z) to (x c + z s, −x s + z c).
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => {
    const x = i * half[0];
    const z = j * half[1];
    return [at[0] + x * c + z * s, at[1] - x * s + z * c];
  });
}

/** Loads the fence and the bucket and stands them in their places on the table top, `ground` meters up. */
export async function loadProps(ground: number): Promise<THREE.Object3D> {
  const draco = new DRACOLoader().setDecoderPath(PIG.draco);
  const loader = new GLTFLoader().setDRACOLoader(draco);
  try {
    const gltf = await loader.loadAsync(PROPS.url);
    const props = gltf.scene.getObjectByName('props') ?? gltf.scene;
    props.position.set(0, 0, 0);
    props.rotation.set(0, 0, 0);
    props.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      const key = m.userData.washPart as PropKey;
      if (key === 'fence') {
        m.position.set(PROPS.fence.at[0], ground, PROPS.fence.at[1]);
        m.rotation.set(0, PROPS.fence.turn, 0);
      } else if (key === 'bucket') {
        m.position.set(PROPS.bucket.at[0], ground, PROPS.bucket.at[1]);
      }
    });
    return props;
  } finally {
    draco.dispose();
  }
}
