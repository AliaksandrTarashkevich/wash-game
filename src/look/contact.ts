import * as THREE from 'three';
import { contactShadowTexture } from '../textures';

/** A soft dark blob under the base, so it sits on the desk even where the sun's shadow misses. `tint` multiplies its brown. */
export function contactShadow(tint: THREE.ColorRepresentation, opacity: number, size = 2.9): THREE.Mesh {
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: contactShadowTexture(), color: tint, transparent: true, opacity, depthWrite: false }),
  );
  blob.position.y = 0.002;
  blob.renderOrder = 1;
  return blob;
}
