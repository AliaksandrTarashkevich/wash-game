import type * as THREE from 'three';
import { FoamMask } from '../dirt/foam';
import type { FoamLook } from '../dirt/foamLook';
import type { DirtMask, DirtSurfaces } from '../dirt/mask';
import { SoapWash } from './soap';

export { SOAP, SOAP_HINTS, SoapWash, type SoapStep } from './soap';
export { SoapFx } from './fx';
export { SOAP_LOOK } from './look';

/**
 * A two-stage wash on a level's dirt atlas: the foam beside the dirt mask, split into the level's parts (blockPart,
 * as for DirtMask.setParts), drawn through `look` (the DirtLook.foam every washable material of the level shares).
 */
export function soapWash(
  renderer: THREE.WebGLRenderer,
  surfaces: DirtSurfaces,
  mask: DirtMask,
  look: FoamLook,
  blockPart: Int16Array,
): SoapWash {
  const foam = new FoamMask(renderer, surfaces, mask, look.map);
  foam.setParts(blockPart);
  look.counts.value = surfaces.normal;
  return new SoapWash(foam, mask, look);
}
