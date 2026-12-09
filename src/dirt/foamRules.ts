// The foam's rules, shared by its GPU passes (foam.ts), their CPU twin (cpuMask.ts) and the surface materials
// (foamLook.ts). No imports: the materials load before the dirt mask, which foam.ts needs.

/**
 * The foam of a two-stage wash (src/soap/): first the player covers everything in foam, then rinses it off together
 * with the dirt. Per texel the foam is one number, 0 to `max`:
 * - lay: what a whole pass of the foam gun lays (× the nozzle's power); held still it piles up to `max`, puffier.
 * - full: what a part that snaps soaped is left with.
 * - spread: like a layer of dirt, foam shows where its amount and its pattern put it above 0.5. Its pattern is the moss
 *   clumps' (the atlas's pattern B), so foam comes and goes in soft clumps, and the measurement counts it the same way.
 * - rinse: what a whole pass of water takes off; runoff: what running water (wetness above 1) carries off a second, per
 *   unit of runoff, so trails run down under a held spot.
 * - boost: soap loosens the dirt. While rinsing, a pass of water is worth 1 + boost passes on it: moss, mud and grime
 *   all come off in one pass, with the foam over them.
 */
export const FOAM = { lay: 1, max: 1.5, full: 1, spread: 0.6, rinse: 2, runoff: 1.5, boost: 3 };

/** The two stages of the wash: soap it all, then rinse it all. */
export type FoamStage = 'soap' | 'rinse';

/** Under this amount foam shows nowhere, whatever its pattern. */
export const FOAM_LOW = 0.5 - FOAM.spread / 2;

/** Whether foam shows (and counts as soaped) at a texel with this much foam and this moss pattern. GLSL: foamed. */
export const foamShows = (foam: number, pattern: number): boolean => foam + (pattern - 0.5) * FOAM.spread >= 0.5;

/**
 * The stage as the surface shaders read it (FoamLook.stage): 1 soaping (bare spots glow near the end), 2 rinsing
 * (what is left glows, foam or dirt), 0 done.
 */
export const STAGE_ID = { done: 0, soap: 1, rinse: 2 } as const;
