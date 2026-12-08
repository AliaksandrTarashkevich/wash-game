import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

/**
 * Level 2's pig, `public/models/pig.glb` (made by tools/blender/models.py, see docs/art/models.md): 0.72 × 1.20 ×
 * 0.92 m, facing +z with its head turned 35° to its left, its origin under the hooves. Seven washable parts, each a
 * mesh with its own material, a second unwrap (uv1) and its occlusion baked into it.
 */
export const PIG = {
  url: `${import.meta.env.BASE_URL}models/pig.glb`,
  draco: `${import.meta.env.BASE_URL}draco/`,
  /** Meters per texel of the dirt masks, before the atlas scales them to fit. */
  texel: 0.002,
  /**
   * Its turn on the table: its body points toward the camera's left and its turned head looks at the camera, three
   * quarters on, as in the concept.
   */
  turn: THREE.MathUtils.degToRad(-60),
};

/** Loads the pig: its root node, `pig`, with the seven washable meshes under it. */
export async function loadPig(): Promise<THREE.Object3D> {
  const draco = new DRACOLoader().setDecoderPath(PIG.draco);
  const loader = new GLTFLoader().setDRACOLoader(draco);
  try {
    const gltf = await loader.loadAsync(PIG.url);
    const pig = gltf.scene.getObjectByName('pig') ?? gltf.scene;
    pig.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
    });
    return pig;
  } finally {
    draco.dispose();
  }
}
