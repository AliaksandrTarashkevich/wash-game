import { WATER_LOOKS, type WaterLook } from '../water/look';

/**
 * The foam gun of the soap stage: a thick, slow rope of white foam, lit by the sun, that breaks into clumps and puffs
 * white where it lands. Whatever water the player picked with V comes back for the rinse. It keeps its base look's id
 * (the stream and the splash never read it; V's list doesn't hold this one).
 */
const base = WATER_LOOKS.diorama;
export const SOAP_LOOK: WaterLook = {
  ...base,
  name: 'Foam',
  stream: {
    ...base.stream,
    style: 1,
    jetWidth: 2.2,
    tint: [0.93, 0.95, 1.0],
    foam: [1, 1, 1],
    speed: 2.2,
    body: 0.92,
    core: [0.1, 1],
    streaks: [10, 0.55, 0.5],
    bands: 1,
    breakup: [0.8, 1.25],
    dots: 0.6,
    rims: [0.22, 1],
    ragged: 0.65,
    aerate: [0.5, 1],
    spec: [0.5, 10],
    fresnel: 0.15,
    toon: 0.35,
    outline: 0.12,
  },
  drops: { count: 220, from: 0.35, spread: 0.07, size: 0.008, edge: 0.6, alpha: 0.95, speed: 2.4 },
  splash: {
    ...base.splash,
    drops: 0.35,
    dropSize: 2.2,
    dropSpeed: 0.55,
    dropLife: 0.9,
    runoff: 0.1,
    dropGlow: 0.1,
    dropOpacity: 0.95,
    maxDrops: 300,
    mist: 1.6,
    mistSize: 1.5,
    mistAlpha: 0.92,
    mistLife: 0.7,
    mistSpeed: 0.55,
    mistMax: 140,
    mistBlend: 'normal',
    foam: 1,
    foamSize: 0.1,
  },
};
