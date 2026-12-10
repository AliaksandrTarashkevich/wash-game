/** What a save keeps of a two-stage wash (LevelState.soap): pure data, so save.ts stays free of the GPU. */
export interface SoapSave {
  /** 'soap' while soaping; 'rinse' from the moment everything is soaped. */
  stage: 'soap' | 'rinse';
  /** The foam, a byte per atlas texel (FoamMask.exportState). */
  foam: Uint8Array;
  /** All the foam the soap stage laid (its PartTracker's startAmount), for the stars; 0 while soaping. */
  soapStart: number;
  /** Each part soaped and rinsed in turn (SoapWash 'each'): each part's step; a part in its pause saves as rinsing. */
  steps?: ('soap' | 'rinse' | 'done')[];
}

/** The stored form: plain data with its own copy of the foam. */
export function encodeSoap(s: SoapSave): Record<string, unknown> {
  return { stage: s.stage, foam: s.foam.slice().buffer, soapStart: s.soapStart, ...(s.steps ? { steps: s.steps.slice() } : {}) };
}

/** A stored soap record back; undefined unless it is whole and its foam has a byte for each of `texels`. */
export function decodeSoap(rec: unknown, texels: number): SoapSave | undefined {
  if (!rec || typeof rec !== 'object') return undefined;
  const r = rec as Record<string, unknown>;
  if (r.stage !== 'soap' && r.stage !== 'rinse') return undefined;
  const foam = r.foam instanceof ArrayBuffer ? new Uint8Array(r.foam) : r.foam instanceof Uint8Array ? r.foam : null;
  if (!foam || foam.length !== texels) return undefined;
  if (typeof r.soapStart !== 'number' || !Number.isFinite(r.soapStart) || r.soapStart < 0) return undefined;
  const out: SoapSave = { stage: r.stage, foam: new Uint8Array(foam), soapStart: r.soapStart };
  if (r.steps !== undefined) {
    const ok = Array.isArray(r.steps) && r.steps.every((s) => s === 'soap' || s === 'rinse' || s === 'done');
    if (!ok) return undefined;
    out.steps = (r.steps as SoapSave['steps'])!.slice();
  }
  return out;
}
