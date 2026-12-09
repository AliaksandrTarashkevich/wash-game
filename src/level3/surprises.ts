import * as THREE from 'three';
import type { Under } from '../dirt/meshMaterial';
import { decalsUnder, type Decal } from '../surprise/decal';
import { catPicture, numberPlatePicture } from '../surprise/pictures';

/** How each surprise under the cottage's dirt is painted: its picture, how deep it reaches, how much light shows through. */
export interface SurpriseLook {
  picture: () => THREE.Texture;
  depth: number;
  glow: number;
}

/**
 * The cottage's surprises, by the name the model gives their places (tools/blender/cottage.py, make_surprises): a cat
 * sitting in the lower right pane of the right wall's front window, dark against the lit room with its eyes lit, under
 * the grime on the glass; and the house number, 7, on an enamel plate on the door.
 */
export const COTTAGE_SURPRISES: Record<string, SurpriseLook> = {
  cat: { picture: catPicture, depth: 0.003, glow: 0 },
  number: { picture: () => numberPlatePicture(7), depth: 0.0035, glow: 1 },
};

/**
 * The decals the model marks under the root, by the part they lie on: an empty `surprise_<name>` stands at each one's
 * middle, its extras give the part, normal, up and size. Points are in the root's space.
 */
export function surpriseDecals(root: THREE.Object3D, looks: Record<string, SurpriseLook> = COTTAGE_SURPRISES): Map<string, Decal[]> {
  root.updateWorldMatrix(true, true);
  const toRoot = root.matrixWorld.clone().invert();
  const byPart = new Map<string, Decal[]>();
  root.traverse((o) => {
    const d = o.userData as { surprisePart?: string; surpriseNormal?: number[]; surpriseUp?: number[]; surpriseSize?: number[]; name?: string };
    if (typeof d.surprisePart !== 'string' || !d.surpriseNormal || !d.surpriseUp || !d.surpriseSize) return;
    const name = String(d.name ?? o.name).replace(/^surprise_/, '');
    const look = looks[name];
    if (!look) return;
    const decal: Decal = {
      map: look.picture(),
      center: o.getWorldPosition(new THREE.Vector3()).applyMatrix4(toRoot),
      normal: new THREE.Vector3(...d.surpriseNormal).normalize(),
      up: new THREE.Vector3(...d.surpriseUp).normalize(),
      size: [d.surpriseSize[0], d.surpriseSize[1]],
      depth: look.depth,
      glow: look.glow,
    };
    const list = byPart.get(d.surprisePart) ?? [];
    list.push(decal);
    byPart.set(d.surprisePart, list);
  });
  return byPart;
}

/** What each part of the cottage shows under its dirt, by part key: its surprises, if it has any. */
export function cottageSurprises(root: THREE.Object3D, looks: Record<string, SurpriseLook> = COTTAGE_SURPRISES): Map<string, Under> {
  return new Map([...surpriseDecals(root, looks)].map(([part, decals]) => [part, decalsUnder(decals)]));
}
