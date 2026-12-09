import * as THREE from 'three';
import { NOZZLES, type Nozzle } from '../spray/nozzles';

/**
 * The cleaner's spray lance, sized for his 10 cm: a teal gun in his right hand and a 4 cm wand with a brass tip. The
 * figure has empty hands (docs/art/models.md), so the lance is its own little model. Not yellow and black: no real brand.
 */
export function buildLance(): { group: THREE.Group; tip: THREE.Object3D } {
  const group = new THREE.Group();
  const teal = new THREE.MeshStandardMaterial({ color: '#2f8f86', roughness: 0.45 });
  const steel = new THREE.MeshStandardMaterial({ color: '#a7aeb2', roughness: 0.3, metalness: 0.7 });
  const brass = new THREE.MeshStandardMaterial({ color: '#c9a24a', roughness: 0.35, metalness: 0.8 });
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.009, 0.014), teal);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.01, 0.005), teal);
  grip.position.set(0, -0.007, -0.004);
  grip.rotation.x = 0.35;
  const wand = new THREE.Mesh(new THREE.CylinderGeometry(0.0011, 0.0011, 0.04, 10).rotateX(Math.PI / 2), steel);
  wand.position.z = 0.027;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0022, 0.006, 12).rotateX(Math.PI / 2), brass);
  cap.position.z = 0.049;
  const tip = new THREE.Object3D();
  tip.position.z = 0.053;
  for (const m of [gun, grip, wand, cap]) {
    m.castShadow = true;
    group.add(m);
  }
  group.add(tip);
  return { group, tip };
}

/**
 * The nozzles at the cleaner's scale. On the wall the fan paints a 30 cm strip across a 2 m wall; here a door is 20 cm
 * tall and the cleaner 10, so the water lands in a spot a fifth of the size.
 */
export const SCALE = 0.2;
const scaled = (n: Nozzle): Nozzle => ({
  ...n,
  spot: { ...n.spot, w: n.spot.w * (n.spot.round ? 0.5 : 0.6), h: n.spot.h * SCALE },
  width: [n.width[0] * 0.4, n.width[1] * (n.spot.round ? 0.4 : SCALE)],
});
export const WALK_NOZZLES: Record<Nozzle['id'], Nozzle> = { jet0: scaled(NOZZLES.jet0), fan25: scaled(NOZZLES.fan25) };
