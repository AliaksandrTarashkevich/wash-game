import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

/**
 * Level 4's puppy, Biscuit: `public/models/dog.glb` (made by tools/blender/dog.py, see docs/art/models.md), 0.50 ×
 * 1.02 × 0.92 m, facing +z, its origin on the ground under its paws. Nine washable parts, each a mesh with its own
 * material, a second unwrap (uv1) and its occlusion baked into it: the body in seven, and the collar and the
 * bone-shaped name tag built in Blender. The head and the tail have their origins where they meet the body, so they
 * can turn there; the collar hides the head's seam.
 */
export const DOG = {
  url: `${import.meta.env.BASE_URL}models/dog.glb`,
  draco: `${import.meta.env.BASE_URL}draco/`,
  /** Meters per texel of the dirt masks, before the atlas scales them to fit. */
  texel: 0.002,
  /** Its turn on the table: three quarters on, its face and the tag toward the camera, its body toward the camera's left. */
  turn: THREE.MathUtils.degToRad(-32),
  /** Where it stands on the turntable (x, z). */
  spot: { x: 0, z: 0.04 },
  /** Its size in its own frame, meters: across (x), nose to tail (z), and its height to the tip of its tail. */
  size: { width: 0.5, length: 1.02, height: 0.92 },
};

/**
 * Points of the puppy in its own frame (x to its left, y up from its paws, z ahead), meters, measured on the model:
 * the tip of its nose, between its eyes, its hind paws (where it rocks back when it flinches and bows), and the
 * name tag's face.
 */
export const ANATOMY = {
  nose: [0, 0.67, 0.565] as const,
  eyes: [0, 0.715, 0.5] as const,
  hindPaws: [0, 0, -0.26] as const,
  tag: [0, 0.455, 0.44] as const,
  /** The tip of its left ear (its right one mirrors it, x < 0). */
  ear: [0.222, 0.555, 0.25] as const,
};

/** Loads the puppy: its root node, `dog`, with the nine washable meshes under it. */
export async function loadDog(): Promise<THREE.Object3D> {
  const draco = new DRACOLoader().setDecoderPath(DOG.draco);
  const loader = new GLTFLoader().setDRACOLoader(draco);
  try {
    const gltf = await loader.loadAsync(DOG.url);
    const dog = gltf.scene.getObjectByName('dog') ?? gltf.scene;
    dog.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
    });
    return dog;
  } finally {
    draco.dispose();
  }
}
