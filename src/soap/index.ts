import type * as THREE from 'three';
import { FoamMask } from '../dirt/foam';
import type { FoamLook } from '../dirt/foamLook';
import type { DirtMask, DirtSurfaces } from '../dirt/mask';
import { SoapWash, type SoapMode } from './soap';

export { SOAP, SOAP_HINTS, SoapWash, type SoapMode, type SoapStep } from './soap';
export { EachParts, type PartProgress } from './each';
export { SoapFx } from './fx';
export { SOAP_LOOK } from './look';

/**
 * How the level soaps, if at all: as it asks (Level.soap), or as the address asks to try it on any level: ?soap (as the
 * level does, else everything then the rinse), ?soap=all, ?soap=each.
 */
export function soapModeFor(own: boolean | 'each' | undefined, params: URLSearchParams): SoapMode | null {
  const asked = params.get('soap');
  if (asked === 'all' || asked === 'each') return asked;
  const mine = own === 'each' ? 'each' : own ? 'all' : null;
  return asked === null ? mine : (mine ?? 'all');
}

/** A level tried with soap of another kind than its own keeps a save of its own, one per kind. */
export function soapSaveKey(saveKey: string, own: boolean | 'each' | undefined, mode: SoapMode | null): string {
  const mine = own === 'each' ? 'each' : own ? 'all' : null;
  if (mode === mine || mode === null) return saveKey;
  return mode === 'all' ? `${saveKey}-soap` : `${saveKey}-soap-each`;
}

/**
 * A two-stage wash on a level's dirt atlas: the foam beside the dirt mask, split into the level's `partCount` parts
 * (blockPart, as for DirtMask.setParts), drawn through `look` (the DirtLook.foam every washable material of the level
 * shares).
 */
export function soapWash(
  renderer: THREE.WebGLRenderer,
  surfaces: DirtSurfaces,
  mask: DirtMask,
  look: FoamLook,
  blockPart: Int16Array,
  partCount: number,
  mode: SoapMode,
): SoapWash {
  const foam = new FoamMask(renderer, surfaces, mask, look.map);
  foam.setParts(blockPart);
  look.counts.value = surfaces.normal;
  return new SoapWash(foam, mask, partCount, mode);
}
