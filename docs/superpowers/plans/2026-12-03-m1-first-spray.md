# m1 "first spray" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Alex clicks on the look-test wall and a pressure-washer stream from the lower right washes the grime off exactly where the cursor points, in real time: flaky dirt edges, the sun mural appearing, wet glistening bricks, splashes, a water sound and a "% clean" readout.

**Architecture:** The dirt lives in a GPU mask (two RGBA16F render targets, ping-pong) laid over the wall's flat front face, exactly where the look test's canvas mask was. Every frame a full-screen pass removes dirt along the segment the spray swept and updates wetness; the wall shader reads the mask and thresholds it against a flake field, so dirt breaks off in pieces. Aiming is a cheap ray test against box proxies in turntable space; the stream is a camera-facing ribbon whose curve is evaluated in the vertex shader; progress is a GPU reduction read back asynchronously a few times a second.

**Tech Stack:** three.js 0.187 (WebGL2), TypeScript 7, Vite 8, postprocessing 6.39 + N8AO (unchanged), Web Audio, Vitest 5.1.1 for the pure logic.

**Spec:** `docs/superpowers/specs/2026-12-03-wash-game-design.md` — §6 controls, §8 sound, §9 dirt masks, §10 milestone row `m1-first-spray`.

## Global Constraints

- Done when (§10): "Spraying removes one dirt layer under the cursor; stream, splashes and a basic sound; % clean shown."
- The look-test picture must not get worse: same light, post chain, props, dirty-wall colors. Compare against `media/007-wash-game/look-test/look-v4.png` and `concepts/wall-A.png`.
- Every color written in GLSL is linear, not sRGB (the look test turned the grime lime-green before this rule).
- Mask layout from §9: R mud, G grime, B moss, A wetness. m1 uses one layer, G (the look test's grime with its moss tint); R and B stay 0. The mask stays in front-face space (wall-local x, y); the UV2 version arrives with the pig (m4).
- The mask is one RGBA16F texture, so saving a half-washed wall in m2 is one async readback and restoring is one draw (§9 "design this in from m1"). No IndexedDB in m1.
- Controls (§6): click toggles the spray; a held click or held Space sprays while held; two-finger swipe turns the table and keeps a little spin; pinch or vertical two-finger swipe zooms; mouse: right-drag turns, wheel zooms; Q/E turn, W/S tilt.
- Sound: Web Audio synthesis only. Downloading sound files needs Alex's yes first; anything third-party goes to `CREDITS.md`.
- Game text in English. No brand names. No timers, no fail states, no screen shake.
- Dependencies pinned and at least two weeks old (Vitest 5.1.1, published 2026-11-18).
- Each visible step is its own commit with a viewer-readable message; the milestone ends merged into `main` with tag `m1-first-spray`. Footage goes to `media/007-wash-game/`, never into Git. Nothing is pushed or published.

## Review Focus

1. **Tap-to-click vs. a held press on the trackpad.** A tap (down→up within 280 ms, any small movement) toggles; a longer press sprays only while held. Losing window focus mid-hold must stop the spray, not leave it stuck on. → Task 2 tests `releases holds on blur`.
2. **Pinch in Safari.** Chrome, Edge and Firefox send pinch as `wheel` + `ctrlKey`; Safari sends `gesturechange` with `scale`. Both must zoom and neither may zoom the page. → Task 5 browser check in both event paths (dispatch synthetic events).
3. **Aim jumps.** When the aim leaves the wall (props, sky) or jumps more than 0.25 m in one frame (fast spin), the next stamp starts fresh instead of painting a clean line across the gap. → Task 2 test `breaks the stroke on a jump`.
4. **Sweep speed.** A fast sweep must not clean more area per second than a slow one (dose spread over the swept length). → Task 2 test `spreads the dose over the swept length`.
5. **Percent vs. what you see.** The readout counts dirt exactly as the shader draws it (same flake threshold), and reads 0% on a fresh wall, so "looks clean" and "100%" agree. → Task 7 tests plus a browser check at start and after a scripted full sweep.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `src/dirt/glsl.ts` (new) | GLSL chunks shared by the wall shader and the mask passes: hash/noise/fbm, `flakeField`, `dirtVisibility`. |
| `src/dirt/mask.ts` (new) | `DirtMask`: render targets, starting dirt, per-frame spray + wetness pass, progress measurement. |
| `src/dirt/stamp.ts` (new) | `StrokeTracker`: turns per-frame wall hits into spray stamps (segment, dose). Pure. |
| `src/spray/input.ts` (new) | `SprayInput`: click-toggle / hold / Space state machine. Pure. |
| `src/spray/aim.ts` (new) | Box proxies of the diorama and `aim()`: ray → wall face point, solid, or nothing. Pure. |
| `src/water/stream.ts` (new) | `Stream`: the ribbon from the nozzle to the hit point, with start/stop animation. |
| `src/water.ts` → `src/water/splash.ts` | `Splash`: droplets and mist at a moving impact point, world space. |
| `src/controls.ts` (new) | `TurntableControls`: wheel, pinch, Safari gestures, right-drag, Q/E, W/S. |
| `src/audio.ts` (new) | `WaterSound`: synthesized spray loop. |
| `src/progress.ts` (new) | Half-float averaging and the clean-percent math. Pure. |
| `src/hud.ts` (new) | The HTML readout: name, ring, percent; the reticle; the hint line. |
| `src/wall.ts` | `patchWallMaterial` reads the live mask, flakes, wetness, sparkles. |
| `src/textures.ts` | Drop the pre-cut stripe mask (`dirtMaskTexture`). |
| `src/main.ts` | Wiring and the frame loop; dev helpers `__game` and `__shot`. |
| `vite.config.js` | `/__shot` accepts a subfolder of `media/007-wash-game/`. |

---

### Task 1: Live dirt mask on the GPU

**Files:** Create `src/dirt/glsl.ts`, `src/dirt/mask.ts`. Modify `src/wall.ts`, `src/main.ts`, `src/textures.ts`.

**Interfaces:**
- Produces:
  - `export const FACE: { W: number; H: number }` (wall front face in meters, from `WALL`), in `src/dirt/mask.ts`.
  - `export class DirtMask { constructor(renderer: THREE.WebGLRenderer, size?: { w: number; h: number }); readonly uniform: { value: THREE.Texture }; reset(): void; update(dt: number, stamp: SprayStamp | null): void; measure(): Promise<number> /* Task 7 */ }`
  - `export interface SprayStamp { a: THREE.Vector2; b: THREE.Vector2; dose: number; wet: boolean }` — face meters, origin at the face's lower-left corner.
  - GLSL in `src/dirt/glsl.ts`: `NOISE_GLSL` (`w_hash`, `w_noise`, `w_fbm`), `FLAKE_GLSL` (`float flakeField(vec2 p)`, `float dirtVisibility(float grime, vec2 p, float aa)`).
  - `patchWallMaterial(mat, tex: { mural; moss; mask: { value: THREE.Texture }; time: { value: number } })`.

- [ ] **Step 1:** `DirtMask` with two `WebGLRenderTarget(1024, 512, { type: HalfFloatType, depthBuffer: false, minFilter/magFilter: LinearFilter })` and a `FullScreenQuad`. `reset()` draws the starting dirt: G = 0.86 + 0.08·fbm(p·9) + 0.06 in the bottom 12 cm + 0.04 in the top 6 cm, clamped to [0.82, 1]; R = B = A = 0. Every texel must stay ≥ 0.82 so a fresh wall is fully dirty.
- [ ] **Step 2:** `dirtVisibility` (both the wall shader and Task 7 call it):

```glsl
// p: face meters. 0 = clean, 1 = dirty. Flakes: whole Voronoi cells flip at their own threshold, ragged by fbm.
float dirtVisibility(float grime, vec2 p, float aa) {
  float t = grime + (flakeField(p) - 0.5) * 0.55;
  return smoothstep(0.5 - aa, 0.5 + aa, t);
}
```
  `flakeField(p)`: nearest-cell hash of a jittered grid at ~60 cells/m, mixed 60/40 with `w_fbm(p·180)`, result in [0, 1].
- [ ] **Step 3:** `patchWallMaterial` samples `uMask` at the face UV for front texels; `w_d = dirtVisibility(mask.g, faceP, fwidth-based aa)`; non-front faces stay fully grimy as in the look test. Keep the look test's grime, streak and moss formulas unchanged. `buildWall` takes the shared uniform objects so all three wall materials see the swapped texture.
- [ ] **Step 4:** `main.ts`: create the mask, `reset()`, pass `mask.uniform` to `buildWall`; remove `dirtMaskTexture` from `textures.ts`.
- [ ] **Step 5:** Verify: `npm run typecheck` passes; preview at http://localhost:5199 shows a fully grimy front face (no pre-cut stripe), light and props unchanged, no console errors; save `m1/01-dirty-wall.png`.
- [ ] **Step 6:** Commit `The wall starts fully dirty, from a live mask on the GPU`.

### Task 2: Click to spray — the dirt comes off under the cursor

**Files:** Create `src/spray/input.ts`, `src/spray/aim.ts`, `src/dirt/stamp.ts` and their `*.test.ts`. Modify `src/dirt/mask.ts`, `src/main.ts`, `package.json` (Vitest 5.1.1, `"test": "vitest run"`).

**Interfaces:**
- Consumes: `DirtMask.update`, `SprayStamp`, `FACE` (Task 1).
- Produces:
  - `export const CLICK_MS = 280; export class SprayInput { pointerDown(ms: number): void; pointerUp(ms: number): void; keyDown(): void; keyUp(): void; cancel(): void; get active(): boolean }`
  - `export type HitKind = 'wall' | 'solid' | 'none'; export interface Hit { kind: HitKind; point: THREE.Vector3; normal: THREE.Vector3; face: THREE.Vector2 | null }` (point/normal in turntable space; `face` only for `'wall'`).
  - `export interface Proxy { box: THREE.Box3; kind: 'wall' | 'solid' }; export function wallProxies(wallZ: number): Proxy[]; export function propProxies(objects: THREE.Object3D[]): Proxy[]; export function aim(ray: THREE.Ray, proxies: Proxy[], tableR: number): Hit` — the table top (`y = TABLE.H`, radius `tableR`) counts as `'solid'`.
  - `export const SPRAY = { radius: 0.045, rate: 1.6, maxJump: 0.25 }; export class StrokeTracker { next(face: THREE.Vector2 | null, dt: number): SprayStamp | null; reset(): void }`

- [ ] **Step 1: Write the failing tests.**

```ts
// input.test.ts
it('a tap toggles the spray on, the next tap turns it off', ...)      // down(0), up(120) → active; down(500), up(600) → !active
it('a long press sprays only while held', ...)                         // down(0) → active; up(900) → !active
it('Space sprays while held and leaves a toggle alone', ...)           // tap on; keyDown; keyUp → still active
it('a long press while toggled on stops on release', ...)
it('releases holds on blur', ...)                                      // down(0); cancel() → !active
// aim.test.ts
it('maps a ray at the wall centre to the middle of the face', ...)     // face ≈ (FACE.W/2, FACE.H/2), kind 'wall', normal (0,0,1)
it('the bench blocks the wall behind it', ...)                         // kind 'solid'
it('the back of the wall is solid, not washable', ...)
it('a ray past the diorama hits nothing', ...)                         // kind 'none'
// stamp.test.ts
it('starts a stroke as a dot', ...)                                    // first face hit → a == b
it('breaks the stroke on a jump', ...)                                 // jump 0.3 m → a == b at the new point
it('breaks the stroke when the aim leaves the wall', ...)
it('spreads the dose over the swept length', ...)                      // dose(len=4r) == dose(len=0) / 3
```
- [ ] **Step 2:** `npm test` → all fail (modules missing).
- [ ] **Step 3:** Implement. Stamp dose = `SPRAY.rate * dt / (1 + len / (2 * SPRAY.radius))`. The mask pass removes `dose * k(d)` from RGB, `k = 1 - smoothstep(0.2, 1.0, d / radius)`, `d` = distance from the texel to segment `a–b`. Proxies: the wall body box (front face → `'wall'` with `face = (x + W/2, y − TABLE.H)`), pillars, caps, and one box per bench/lamp mesh (`Box3.setFromObject` while the table is at rotation 0).
- [ ] **Step 4:** `npm test` → all pass.
- [ ] **Step 5:** `main.ts`: pointer → NDC from the canvas rect → camera ray → turntable space → `aim` → `StrokeTracker` → `mask.update`. Left button only; `blur` and `pointercancel` call `cancel()`. Remove the static look-test `Water` from the scene for now. Dev helper `window.__game = { aimAtFace(x, y), setSpray(on) }`.
- [ ] **Step 6:** Verify in the preview: a scripted sweep across the mural cleans a band under the aim; no console errors; save `m1/02-first-clean.png`.
- [ ] **Step 7:** Commit `Click to spray: the grime washes off under the cursor`.

### Task 3: Flakes, the sun mural, wet glisten

**Files:** Modify `src/dirt/mask.ts`, `src/dirt/glsl.ts`, `src/wall.ts`, `src/main.ts`.

**Interfaces:** Consumes Task 1–2. Produces `WET = { radius: 0.075, dryTime: 7 }` in `mask.ts`; a shared `time` uniform.

- [ ] **Step 1:** Mask pass, wetness: while spraying, `A = max(A, 1 − smoothstep(0.5, 1.0, d / WET.radius))`; every frame `A −= dt / WET.dryTime`; water runs down: `A = max(A, A(texel above) · 0.994 − 0.0015)` gated by a per-column noise so it forms a few rivulets, not a sheet.
- [ ] **Step 2:** Wall shader: wet texels get roughness → 0.14 and color × 0.86; sparse twinkling glints (`totalEmissiveRadiance`, ~2% of 4 mm cells, linear warm white, scaled by wetness) so freshly washed brick glistens and then dries back to matte; a thin darker rim on the dirty side of flake edges.
- [ ] **Step 3:** Tune flake size and spread against a scripted sweep until edges read as chips, not a blur. Compare with `look-v4.png`: the clean mural must be at least as bright and readable.
- [ ] **Step 4:** Save `m1/03-flakes-wet.png`; commit `Dirt breaks off in flakes; washed brick glistens, then dries`.

### Task 4: The stream from the lower right, splashes where it hits

**Files:** Create `src/water/stream.ts`. Move `src/water.ts` → `src/water/splash.ts` and rework it. Modify `src/main.ts`.

**Interfaces:**
- Consumes: `Hit` (Task 2).
- Produces:
  - `export class Stream { readonly mesh: THREE.Mesh; update(dt: number, nozzle: THREE.Vector3, target: THREE.Vector3, on: boolean, camera: THREE.Camera): void; get connected(): boolean; get visible(): boolean }`
  - `export class Splash { readonly group: THREE.Group; constructor(dot: THREE.Texture); update(dt: number, emit: { point: THREE.Vector3; normal: THREE.Vector3; incoming: THREE.Vector3 } | null): void }`

- [ ] **Step 1:** `Stream`: a strip of 128×2 vertices with attributes `aT ∈ [0,1]`, `aSide = ±1`; the vertex shader evaluates the quadratic Bézier (nozzle, mid + up·0.05·length, target) and widens the strip across the view (0.007 m at the nozzle → 0.012 m at the target). Fragment: soft core, bright centre line, streaks scrolling toward the target, brightness ~1.6 linear at the core so the existing bloom catches it. On: head runs 0→1 in ~70 ms; off: tail runs 0→1 in ~100 ms. `connected` = head reached the target and the tail has not left the nozzle. Transparent, no depth write.
- [ ] **Step 2:** Nozzle = camera position + 1.1 m along the ray through NDC (0.92, −1.08). Target = hit point; with no hit, a point 2.5 m beyond the wall depth along the aim ray, fading out. The aim point follows the cursor with a 30 ms smoothing.
- [ ] **Step 3:** `Splash` in world space: pools of 420 droplets (stretched along velocity) and 100 mist sprites; emits only while `emit` is given (≈650 droplets/s, 60 mist/s); bounce back off the surface toward the incoming side; on vertical surfaces a share of drops run down; droplets die below the table top. Keep the look test's materials.
- [ ] **Step 4:** Washing only while `stream.connected`. Verify: stream leaves the lower-right corner, lands on the cursor, splashes there, and stops cleanly; save `m1/04-stream.png`; commit `The stream follows the cursor from the nozzle; splashes where it lands`.

### Task 5: Trackpad and mouse controls

**Files:** Create `src/controls.ts`. Modify `src/main.ts`, `index.html`.

**Interfaces:** Produces `export class TurntableControls { constructor(el: HTMLElement); spin: number; dist: number; elev: number; update(dt: number): void }`.

- [ ] **Step 1:** Wheel without Ctrl: `deltaX` → spin velocity (content follows the fingers), `deltaY` → zoom `dist *= exp(deltaY · 0.0015)`; with Ctrl (pinch in Chrome/Edge/Firefox): `dist *= exp(deltaY · 0.01)`; normalize `deltaMode` lines/pages to pixels; `preventDefault` (passive: false). Safari `gesturestart/gesturechange/gestureend`: `dist = startDist / scale`, `preventDefault`. Right-button drag turns; `contextmenu` prevented. Q/E spin impulses; W/S tilt within 4°–32° while held. Spin velocity decays by `pow(0.04, dt)`. Zoom range 2.4–6.2 m.
- [ ] **Step 2:** Verify by dispatching synthetic `wheel` (with and without `ctrlKey`) and `gesturechange` events in the preview: the camera distance and spin change and the page does not zoom. Commit `Trackpad controls: swipe to turn, pinch to zoom, click to spray`.

### Task 6: Water sound

**Files:** Create `src/audio.ts`. Modify `src/main.ts`.

**Interfaces:** Produces `export class WaterSound { unlock(): void; update(dt: number, s: { on: boolean; distance: number }): void }`.

- [ ] **Step 1:** On the first pointer or key event create the `AudioContext`. A 3 s looped pink-noise buffer feeds a hiss branch (highpass 900 Hz → peaking 3.2 kHz +3 dB → lowpass 6.5 kHz) and a body branch (bandpass 520 Hz, Q 0.8, its gain wobbled by two slow LFOs at 5.3 and 8.9 Hz), then a master gain. Attack 60 ms, release 180 ms; farther hits sound duller and quieter. Peak level below −6 dBFS; nothing harsh.
- [ ] **Step 2:** Verify: no console errors, the context runs after the first click, the master gain follows the spray state (read it from `__game`). Commit `The spray sounds like water (synthesized in the browser)`.

### Task 7: How clean is the wall

**Files:** Create `src/progress.ts` + `src/progress.test.ts`, `src/hud.ts`. Modify `src/dirt/mask.ts`, `src/main.ts`, `index.html`.

**Interfaces:**
- Produces: `export function averageHalfR(buf: Uint16Array): number; export function cleanPercent(dirty: number, dirtyAtStart: number): number` (0–100, clamped); `export function shownPercent(p: number): number` (whole number; ≥ 99.5 shows 100); `DirtMask.measure()`; `export class Hud { setPercent(p: number): void; setSpraying(on: boolean): void; moveReticle(x: number, y: number): void }`.

- [ ] **Step 1: Failing tests.** `averageHalfR` of four texels with R = 1, 0, 0.5, 0.5 → 0.5; `cleanPercent(0.25, 1) === 75`; `cleanPercent(0, 0.9) === 100`; `cleanPercent(1.2, 1) === 0`; `shownPercent(99.6) === 100`; `shownPercent(42.4) === 42`.
- [ ] **Step 2:** `npm test` fails; implement; `npm test` passes.
- [ ] **Step 3:** `measure()`: a reduction pass into a 64×32 RGBA16F target, each texel averaging `dirtVisibility(grime, p, 0)` over its 16×16 block of mask texels with `texelFetch`; `readRenderTargetPixelsAsync`; never two reads in flight. Measured after `reset()` for `dirtyAtStart`, then every 250 ms.
- [ ] **Step 4:** HUD: a warm cream card top-left — "Garden wall", a ring and the percent, big rounded type (`ui-rounded, "Arial Rounded MT Bold", system-ui`); a small ring reticle replaces the cursor over the canvas; the hint line names the controls.
- [ ] **Step 5:** Verify: 0% on load; a scripted full sweep reaches 100%. Commit `Shows how clean the wall is`.

### Task 8: Check, footage, merge, tag, log

**Files:** Modify `vite.config.js` (done in Task 1 if needed), `README.md`, `../../creator-os/videos/007-wash-game/BUILD_LOG.md`.

- [ ] **Step 1:** `npm run typecheck`, `npm test`, `npm run build` all pass. Frame time in the preview stays near 16 ms at the display's resolution.
- [ ] **Step 2:** Look check: a mid-wash frame from the same camera as `look-v4.png`, side by side with it and `wall-A.png`; fix anything that got worse. Save the frames to `media/007-wash-game/m1/`.
- [ ] **Step 3:** README status → m1. Commit. Merge `m1-first-spray` into `main` (`--no-ff`), tag `m1-first-spray`. No push.
- [ ] **Step 4:** BUILD_LOG event from the template: expectation, what happened, commits and tag, footage paths, Alex's words if any (none yet in this session — do not invent).
