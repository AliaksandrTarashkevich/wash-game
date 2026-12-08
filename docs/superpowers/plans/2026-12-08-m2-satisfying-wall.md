# m2 "satisfying wall" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Level 1 complete in look A: the whole diorama washes in three layers, every part chimes and sparkles when clean, points and combos, two nozzles, leftover glow, the generated mural revealed, the end of the level with a 5-second timelapse and 1–3 stars, free sounds, and a half-washed wall that survives closing the tab.

**Architecture:** The m1 mask covered one rectangle, the wall's front. m2 turns it into an **atlas**: every washable object (the wall, the two pillars with their caps, the bench, the lamp) is a *frame* with a box projection, six *patches*, each a rectangle in one 2048×1024 RGBA16F mask (R mud, G grime, B moss, A wetness). A *surface atlas* rendered once at start stores, per texel, its position in turntable space, its normal, its part and its patch, so the spray pass works in 3D (distance to the swept segment, facing the stream) and the same pass serves every object. Surfaces sample the mask through the same projection. A second render target (MRT) records when each texel came clean, for the timelapse and the before/after slider. Progress is reduced per 16×16 block and summed per part on the CPU; parts are the mural's pictures plus the physical pieces.

**Tech Stack:** three.js 0.187 (WebGL2, MRT), TypeScript 7, Vite 8, postprocessing 6.39 + N8AO, Web Audio, IndexedDB, Vitest 5.1.1. Offline tools: Python 3.11 + numpy with ffmpeg for image work (outputs are committed). No new npm dependencies.

**Spec:** `docs/superpowers/specs/2026-12-03-wash-game-design.md` — §6 (dirt, nozzles, score, help with the last bit, end of a level, the shelf's save), §7 look A, §8 sound, §9 dirt masks, §10 row `m2-satisfying-wall`, §12 calls to check. Code layout from `docs/superpowers/plans/2026-12-03-m1-first-spray.md`.

## Global Constraints

- Done when (§10): "Three layers, wet sheen, a chime and sparkle per part, points and combos, leftover glow, 0° and 25° nozzles (moss comes off slowly with them, by design), the mural revealed, a look pass against `wall-A.png`, free sounds, the end of level with timelapse and stars, a half-washed level survives closing the tab."
- Any nozzle removes every layer; tough dirt only goes slower. No timers, no fail states, no penalties, no screen shake or flashing. Nothing is ever taken away from the score.
- Every color written in GLSL is linear. Game text in English, no brand names.
- Art: `media/007-wash-game/gen/A/` (mural, brick, grime, moss, mud, ui-icons) is copied into `public/` as WebP or PNG sprites; `gen/D/` waits for m3. `public/models/*.glb` stay untouched.
- Sounds: free only, CC0 or CC-BY, each in `CREDITS.md`; no own recordings. Before downloading any file, ask Alex with the file, source, licence and size. Synthesized Web Audio sounds need no download.
- Pinned dependencies, none added. Footage to `media/007-wash-game/m2/`, never into Git. One commit per visible step, messages a viewer understands. Merge into `main`, tag `m2-satisfying-wall`, then push `main` and the tag (Alex, 2026-12-08: «Да, пушить»); never the work-in-progress branch, never force.

## Decisions taken here (Alex confirmed all four, 2026-12-08: «Да, всё ок»)

- **The wall grows to 17 courses and the mural covers its whole face.** The generated mural has 17 painted brick courses (59.2 px each) and exactly the width of the face, like the clean wall on `concepts/shelf-A.png`. The front bricks are laid from the painted joints, so 3D bricks and painted bricks line up; the header row stays plain brick. The face becomes 1.28 × 0.84 m (was 0.57 m tall), close to the proportions in `wall-A.png`.
- **13 parts, 13 notes:** the mural's pictures — Sun, Balloon, Clouds, Sky, Hills, Path, Bicycle — and Wall top, Back of the wall, Left pillar, Right pillar, Bench, Lamp post. Each chimes one step higher on a pentatonic scale.
- **Moss clumps blast off:** the 3D moss tufts shrink away as the moss layer under them is washed. The ivy stays.
- **Snap at 97%:** a part snaps clean once 97% of its starting dirt is gone; leftover dirt glows from 90% overall, G toggles the glow.

## Review Focus

1. **Surfaces no stream can reach** (a pillar's inner side inside the wall, undersides on the table, a pillar top under its cap) must not count, or a part stalls below its snap. → Task 2 test `excludes texels inside another solid`; Task 12 scripted wash ends at 100% with all 13 parts done.
2. **A broken or outdated save** (closing the tab mid-save, a build with a different atlas) must never show a broken wall: drop it and start fresh. → Task 9 tests `drops a save from another layout`, `a failed save keeps the previous one`.
3. **Spraying what is already clean** (washed brick, the table, the sky) earns nothing and lets the combo drift down; the score never decreases. → Task 6 tests.
4. **Clicks on the HUD** (nozzle bar, end card, slider, buttons) must not start the spray; spray, keys and turning are ignored during the finale. → Task 4 test `presses that start on the UI do not spray`; Task 8 browser check.
5. **Two parts finishing in one reading**, or the last part finishing while spraying: each chimes once, in order, and the finale starts exactly once. → Task 5 test `two parts done in one reading chime in order`; Task 8 test `finale starts once`.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `tools/mural/bricks.py` (new) | Offline: finds the mural's painted courses and head joints, writes `src/level1/muralBricks.json`. |
| `tools/icons.py` (new) | Offline: keys the #00FF00 out of `ui-icons.png`, writes `public/ui/icons.png` (5×2 sheet, 128 px cells). |
| `src/level1/muralBricks.json` (new, generated) | Course bounds (px) and joints per course. |
| `src/level1/parts.ts` (new) | The 13 parts: ids, names, the mural shapes (mural px) and `muralPartAt(px, py)`. |
| `src/dirt/atlas.ts` (new) | Frames, patches, the packed atlas layout, blocks → parts, CPU projection `atlasUv()`. |
| `src/dirt/surfaces.ts` (new) | Renders the surface atlas (position + part, normal + patch) from the washable meshes; occluders; dilation. |
| `src/dirt/glsl.ts` | + atlas lookup, per-layer visibility (mud washes, grime streaks, moss clumps), 3D noise. |
| `src/dirt/mask.ts` | `DirtMask` on the atlas: init, 3D spray pass with layers and nozzles, MRT clean time, snap, block stats, start copy, export/import. |
| `src/dirt/cpuMask.ts` | CPU twin of the new passes on a strip of the front patch. |
| `src/dirt/stamp.ts` | `StrokeTracker` in 3D: breaks on a jump or a frame change. |
| `src/spray/nozzles.ts` (new) | The 0° jet and 25° fan. |
| `src/spray/aim.ts` | Proxies carry a frame; every face of a washable proxy is washable. |
| `src/wall.ts` | The 17-course wall from the painted joints; `patchDirtMaterial` for any frame. |
| `src/props.ts` | Bench and lamp with baked transforms and dirt materials; moss clumps tied to the mask. |
| `src/parts.ts` (new) | `PartTracker`: per-part progress from block stats, snap and done events, overall percent. |
| `src/score.ts` (new) | Points, combo, stars. |
| `src/fx/sparkles.ts` (new) | A burst of sparkles over a finished part. |
| `src/finale.ts` (new) | End of level: timelapse, before/after slider, stars card, lamp on, photo, wash again. |
| `src/save.ts` (new) | Encode/decode a level state; the IndexedDB store. |
| `src/audio.ts` | + chimes, sparkle, impact grit, splashes; ambience and sting from files once Alex says yes. |
| `src/hud.ts`, `index.html` | Part list, score and combo, nozzle bar, icons. |
| `src/main.ts` | Wiring, the frame loop, dev helpers. |

---

### Task 1: The mural wall — 17 courses laid from the painted joints

**Files:** Create `tools/mural/bricks.py`, `src/level1/muralBricks.json`, `public/textures/{mural,brick,grime,moss,mud}.webp`, `src/wall.test.ts`. Modify `src/wall.ts`, `src/textures.ts`, `src/main.ts`, `src/props.ts`, `src/dirt/mask.ts`.

**Interfaces:**
- Produces: `WALL.rows = 17`, `WALL.pillarExtraRows = 2`, `export const COURSES: number[]` (18 course bounds in face meters, bottom 0, top `wallHeight()`), `export const MURAL = { px: 1280 / 1536 / 1000 /* m per px */, top: 11, bottom: 1017 }`, `export function frontBricks(): { x0: number; x1: number; row: number }[]`; `loadTexture(name): THREE.Texture` for the WebP art.

- [x] **Step 1:** `bricks.py`: rows from a vertical line detector (second difference, period ≈ 59.5 px, each bound refined ±7 px); per row, joints by dynamic programming over the horizontal line response with brick lengths 90–215 px (false peaks inside the balloon, sun rays and bicycle lose to the length prior). Output `{ W: 1536, H: 1024, bounds: number[18], rows: { joints: number[] }[17] }`.
- [x] **Step 2: Failing tests** `wall.test.ts`: bounds strictly increasing, `COURSES[0] === 0`, `COURSES[17] ≈ wallHeight()`; every front brick lies inside the face and is 0.07–0.19 m long; joints of neighbouring rows never coincide within 1 cm (bricks stay staggered).
- [x] **Step 3:** Implement; the back face and pillars use the same course bounds (pillar courses above the wall at the mean height). Mural in face space: x = px · MURAL.px, y = (1017 − py) · MURAL.px; the header row stays brick. Copy the art with `cwebp -q 88`.
- [x] **Step 4:** Camera reframed so the taller diorama fits (look target and distance); m1 tests pass with the new `FACE`.
- [x] **Step 5:** Browser: dirty wall at start, a sweep reveals the new mural with bricks lined up; save `m2/01-mural-wall.png`. Commit `A taller wall, laid brick by brick to match the new mural`.

### Task 2: Everything on the turntable can be washed

**Files:** Create `src/dirt/atlas.ts`, `src/dirt/surfaces.ts`, `src/dirt/atlas.test.ts`. Modify `src/dirt/mask.ts`, `src/dirt/glsl.ts`, `src/dirt/cpuMask.ts`, `src/dirt/stamp.ts`, `src/spray/aim.ts`, `src/wall.ts`, `src/props.ts`, `src/main.ts`, tests of stamp/aim/mask.

**Interfaces:**
- Produces:
  - `export const ATLAS = { W: 2048, H: 1024, block: 16 }`; `export interface Frame { id: number; name: string; origin: THREE.Vector3; size: THREE.Vector3; texel: number }` (origin = min corner in turntable space, unrotated); `export interface Patch { frame: number; axis: 0..5; rect: { x: number; y: number; w: number; h: number }; u: THREE.Vector3; v: THREE.Vector3; texel: number }` (v points up on side patches); `export function layoutAtlas(frames: Frame[]): Patch[]` (block-aligned, 2-texel gutter, throws if it doesn't fit); `export function atlasUv(patches, frame, local: THREE.Vector3, normal: THREE.Vector3): THREE.Vector2`.
  - Frames: `wall`, `pillarL`, `pillarR` (each with its cap), `bench`, `lamp`.
  - `SprayStamp` becomes `{ a: Vector3; b: Vector3; dir: Vector3; frame: number; dose: number; wet: boolean; nozzle: Nozzle }` in turntable space.
  - `Hit` gains `frame: number` (−1 for the table, the ground, nothing).
  - GLSL `ATLAS_GLSL`: `vec2 atlasUv(int frame, vec3 local, vec3 flatNormal)`, patch table as uniform arrays.
  - `patchDirtMaterial(mat, opts: { frame: number | 'byX'; uniforms: DirtUniforms })`.
- [x] **Step 1: Failing tests** (`atlas.test.ts`): patches don't overlap and are block-aligned; `layoutAtlas` fits all five frames; `atlasUv` of the centre of the wall's front lands inside the front patch; a point on the left pillar's front maps to the pillar's +z patch; **`excludes texels inside another solid`**: the CPU occluder rule marks a point on the left pillar's inner side at mid-height inside the wall as hidden and the same side above the wall as visible. `stamp.test.ts`: `breaks the stroke when the frame changes`; existing sweep and drip tests run on the 3D CPU twin.
- [x] **Step 2:** Surface atlas: per patch, an orthographic camera along the patch axis renders the frame's meshes into the patch rect (MRT: position + part, normal + patch), depth test keeps the outermost surface; texels inside an occluder box or facing down at the table become unused (part −1); three dilation passes fill the gutters.
- [x] **Step 3:** Spray pass on the atlas: per texel, distance from its position to the segment a–b, weighted by `smoothstep(0.0, 0.5, dot(n, −dir))`; wetness and runoff as m1, drips only on side patches and only from a texel above in the same patch.
- [x] **Step 4:** Surface shader: frame from a uniform (or from x for the wall group's meshes), flat normal from derivatives, patch from the dominant axis, atlas uv; bench and lamp meshes get their transforms baked so object space is frame space.
- [x] **Step 5:** `npm test` passes; browser: the back, pillars, caps, bench and lamp wash; save `m2/02-everything-washes.png`. Commit `Everything on the turntable can be washed: pillars, the back of the wall, the bench, the lamp`.

### Task 3: Three kinds of dirt

**Files:** Modify `src/dirt/mask.ts`, `src/dirt/glsl.ts`, `src/dirt/cpuMask.ts`, `src/wall.ts`, `src/props.ts`, `src/dirt/mask.test.ts`.

**Interfaces:** Produces `export const LAYERS = { mud: { tough: 0.35, rinse: 1 }, grime: { tough: 1, rinse: 1 }, moss: { tough: 4, rinse: 0 } }` and `GIVE`, `RINSE` (per channel) in `mask.ts`; `SprayStamp` gains `radius`, `power`; `StrokeTracker.next(landing, dt, nozzle = NOZZLES.fan25)`; `SPRAY = { rate: 1.6, maxJump: 0.25 }`; GLSL `layerPatterns(vec2) → vec3`, `layerLevels(amounts, patterns) → vec3` (a layer shows above 0.5), `startMud/startGrime/startMoss` (`START_GLSL`); `Frame.moss?: MossGrowth { top, droop, foot, corners }`; `SurfaceAtlas.pattern` (third attachment: the three patterns per texel); `buildMoss() → { mesh, anchors }`, `wallFrameAt(p)`, `patchMossTufts(mesh, look)`.

*As built (2026-12-08):* the hold-still timings below were first planned as mud < 0.4 s, grime 0.5–1 s, moss 1.8–3.5 s; at those rates one careful pass no longer cleaned grime, which is m1's core feel, so m1's spray rate stays and the moss got tougher instead. Layer order is grime, then mud, then moss on top, so the green reads from the start without thinning the grime under it. The surface shader reads the patterns from the atlas (linear filtered) instead of computing them per pixel.

- [x] **Step 1: Failing tests** (CPU twin, 25° fan held still): the spot centre loses its mud in under 0.2 s, its grime in 0.2–0.45 s, its moss in 1–2 s; with the 0° jet moss goes at least twice as fast; one careful pass clears grime and mud along its line but only thins moss.
- [x] **Step 2:** Starting dirt from the surface atlas (position, normal, part) and 3D noise: mud in the bottom 15–20 cm with splashes; grime everywhere, streaky under the top; moss on up-facing surfaces, under the header, at the base and in the corners by the pillars, thinner grime where moss is thick so the green reads at the start.
- [x] **Step 3:** Looks: `mud.webp`, `grime.webp`, `moss.webp` sampled in patch meters; mud in soft washes (big blobs, soft edges), grime in vertical streaks, moss in torn clumps (ragged cells); order moss < grime < mud; m1's dark rim at flake edges per layer. Measure pass counts a texel dirty when any layer shows.
- [x] **Step 4:** Moss tufts: each instance gets its anchor's atlas uv (`atlasUv`) as an attribute; the vertex shader scales it by the moss left there.
- [x] **Step 5:** Browser check, save `m2/03-three-layers.png`. Commit `Three kinds of dirt: mud washes off fast, grime takes work, moss holds on`.

### Task 4: Two nozzles

**Files:** Create `src/spray/nozzles.ts`, `src/spray/nozzles.test.ts`. Modify `src/dirt/stamp.ts`, `src/dirt/mask.ts`, `src/water/stream.ts`, `src/hud.ts`, `index.html`, `src/main.ts`, `src/spray/input.ts`; create `tools/icons.py`, `public/ui/icons.png`.

**Interfaces:** Produces `export interface Nozzle { id: 'jet0' | 'fan25'; key: string; radius: number; stretch: number; power: number; width: [number, number] }`, `export const NOZZLES: Nozzle[]` (0° jet: radius 0.018 m, power 2.6, round; 25° fan: radius 0.045 m, stretch 1.5 (horizontal ellipse), power 1); `Hud.setNozzle(id)`; `SprayInput.pointerDown` ignores presses whose target is inside the HUD.

*As built (2026-12-08):* `NOZZLES` is a record (`NOZZLES.jet0`, `NOZZLES.fan25`) with `label` and `icon` too, plus `NOZZLE_BAR: Nozzle[]` and `nozzleForKey(key)`. The fan stretches across the stream (`across = normalize(cross(dir, up))`, `SprayStamp.stretch`); the wet film stays round. A window `pointerdown` on any `.ui` element calls `SprayInput.uiPress()`; the press is ignored until the left button comes up, and a press on the game clears it. Icons are keyed off the sheet's green by `tools/icons.py` into 128 px cells and shown at 48 px; the bar is drawn into screenshots too.

- [x] **Step 1: Failing tests:** 0° clears a 1 cm moss spot at least twice as fast as 25°; 25° clears more grime area per second than 0°; **`presses that start on the UI do not spray`**.
- [x] **Step 2:** Implement; keys 1 and 2, and clicks on the nozzle bar (bottom centre, icons from the sheet at 64 px); the stream is thinner and brighter for 0°; the spray loop's pitch rises for 0°.
- [x] **Step 3:** Browser check, save `m2/04-nozzles.png`. Commit `Two nozzles: a narrow 0° jet and the 25° fan`.

### Rework of Tasks 3–4 after Alex's first play (2026-12-08)

Alex, after playing m1: «керхер льет такой полосой вертикальной, т.е. как скребком снимается слой грязи»; «надо держать как будто около секунды чтобы что-то отмылось»; «слой за слоем и они снимались бы или повторным проходом или долгим мытьем в одну точку». This replaces the dose-over-time model and the timings in Tasks 3–4.

- **The fan is an upright strip**, 1.5 cm across the stream and 15 cm (three courses) along the fan; the jet is a round spot 2 cm across. `Nozzle.spot = { w, h, round }` replaces `radius`/`stretch`; `SprayStamp` carries `half`, `round`, `power` and no dose; `StrokeTracker.next(landing, nozzle)`; `SPRAY = { maxJump }`.
- **Dirt comes off a layer per pass.** Each time the spot sweeps right across a texel counts as one pass, whatever the speed (`spotWork`: the share of the spot's chord along the slide), unless the spot crosses it in under 8 ms (then less) or 4 ms (then nothing): sweeping the fan sideways, full passes up to ~1.9 m/s (about 1000 px/s at the starting view), nothing from ~3.75 m/s. Holding still is worth 3 passes a second, and each of the jet's passes counts 2.6 (`PASS`). Layers peel from the top, moss → mud → grime (`peel`); a full layer takes mud 0.8, grime 1.5, moss 3 passes, and the last of a layer, too little to show, goes with it (`LAYERS`, `LOW`, `COST`). In play: mud goes in one pass; grime in one, with a few flakes at speed that a second pass or the 97% snap takes; moss in three passes or about 1 s held still; with the jet, moss goes in one pass or about 0.35 s held.
- **Feedback from the first touch:** the strip and a 2 cm margin go wet at once (`WET.margin`); runoff is poured under the spot (`RUNOFF.pour`). The splash lands along the strip, and muddy drops in the color of the layer being cut fly off (`DirtMask.peek` reads the texel just ahead of the spot without stalling the GPU; `Splash.setDirt`). The fan's stream is an upright sheet of water.
- Tests rewritten: `mask.test.ts` (the spot's passes at any speed and frame rate; a layer per pass; wet from the first frame), `nozzles.test.ts` (strip and spot sizes), `stamp.test.ts`. Shots: `m2/06-fan-strip-mid-pass.png`, `m2/07-moss-fan-3-passes-jet-1-pass.png`. Commit `The fan sprays an upright strip: each pass scrapes off a layer of dirt, and you see it fly`.

### Task 5: Every part chimes and sparkles

**Files:** Create `src/level1/parts.ts`, `src/parts.ts`, `src/parts.test.ts`, `src/level1/parts.test.ts`, `src/fx/sparkles.ts`. Modify `src/dirt/mask.ts` (block stats, snap), `src/hud.ts`, `src/audio.ts`, `src/main.ts`, `index.html`.

**Interfaces:**
- `export const PARTS: { id: number; name: string }[]` (13, in the order above); `export function muralPartAt(px: number, py: number): number`.
- `export class PartTracker { constructor(blockPart: Int16Array, partCount: number); read(stats: Float32Array): PartEvent[]; get percent(): number; progress(id: number): number; done(id: number): boolean }`, `type PartEvent = { kind: 'done'; part: number; order: number }`; snap at `SNAP = 0.97`.
- `DirtMask.snap(part: number)`, `DirtMask.measure(): Promise<Float32Array>` (per block: dirty texels, used texels, layer sum, moss sum).
- `Sparkles.burst(center: Vector3, radius: number)`; `ChimeBank.play(order: number)`.

*As built (2026-12-08):* the mural's pictures come from a map, `src/level1/muralParts.json` (one digit per 8 px cell), made by `tools/mural/parts.py`: colors find the sky line, the clouds, the sun's rays and the path; the balloon, the bicycle and the sun's disc are drawn as shapes so their insides belong to them. `blockParts(frames, patches)` gives each block the part at its centre (the header row, front and back, is the wall top) and `blockArea(patches)` its texel area; `PartTracker` weights everything by that area, so the percent follows the surface washed, and the HUD shows 100 only once every part is done (the old whole-wall meter is gone). A failed readback (zeros) is skipped; a part that starts clean is done without a chime. `DirtMask.snap(part)` needs `setParts(blockPart)` first and leaves a light sheen (`SNAP_SHEEN` 0.35) that dries. Sparkles are `Sparkles.burst(spots, count, delay)` over the part's block means (`SurfaceAtlas.blockMeans`), `sparkleCount` by size; `ChimeBank.play(order, delay)` shares the spray's audio context, peaks at −10 dBFS alone and −7.4 dBFS for two parts at once.
- [x] **Step 1: Failing tests:** the sun's centre is `Sun`, the bicycle's saddle is `Bicycle`, a block at the bottom-left corner is `Hills`; a part with 97% of its starting dirt gone emits `done` once; **`two parts done in one reading chime in order`**; overall percent weights parts by area; unused blocks never count.
- [x] **Step 2:** Implement; the HUD lists the parts with a tick each; the chime is synthesized (bell partials, pentatonic from C5); the sparkle burst uses the sparkle icon as instanced sprites, soft and short.
- [x] **Step 3:** Browser check (scripted wash of the balloon until it chimes), save `m2/05-part-done.png`. Commit `Every part chimes and sparkles when it's clean`.

### Task 6: Points and combo

**Files:** Create `src/score.ts`, `src/score.test.ts`. Modify `src/hud.ts`, `src/main.ts`, `index.html`.

**Interfaces:** `export class Score { add(removedCm2: number, dt: number): void; partDone(): void; get points(): number; get combo(): number /* 1..5 */; get comboFill(): number; stars(base: number): 1 | 2 | 3 }`; `POINTS = { perCm2: 3, partBonus: 250, comboEvery: 5, decayAfter: 1.5, decayEvery: 3 }`; stars: 2 at ≥ 2.2·base, 3 at ≥ 3.4·base (tuned in Task 12).
*As built (2026-12-08):* `Score.add` is fed at each reading (about 4 a second) with `PartTracker.removed × 1e4`: the layers' amount times texel area that came off parts not yet done since the last reading, so what a snap takes earns nothing (the part bonus stands for it). The combo is a smooth level whose whole part is the multiplier (`maxCombo` 5). `PartTracker.startAmount` is all the dirt at the start, for the stars' base in Task 8. The card top right shows ×N in an amber ring that fills toward the next step and the points counting up over about 0.25 s; `drawInto` paints it into shots. Water still running off after the spray stops counts for a second or two.
- [x] **Step 1: Failing tests:** steady cleaning reaches ×2 after 5 s and ×5 after 20 s; with nothing removed for 1.5 s the combo starts drifting down one step per 3 s; **no points for zero removal; the score never decreases**; a part bonus is added once per part.
- [x] **Step 2:** Implement; HUD top right: the score counting up, the combo as ×N with a fill ring.
- [x] **Step 3:** Commit `Points, and a combo for washing without stopping`.

### Task 7: Leftover dirt glows from 90%

**Files:** Modify `src/dirt/glsl.ts`, `src/wall.ts`, `src/main.ts`, `src/hud.ts`.
- [x] **Step 1:** A uniform `uGlow` (eased 0→1) adds a soft warm pulse to visible dirt; on from 90% overall; G toggles it either way; a one-line hint appears when it first turns on.
- [x] **Step 2:** Browser check from a 90% state, save `m2/07-glow.png`. Commit `Leftover dirt glows from 90%, so the last bits are easy to find`.

As built: the switch is `src/glow.ts` (`GlowSwitch`, tested: off below 90%, on from 90%, G either way and the choice holds, a 0.4 s fade, the hint once and only when it comes on by itself); the shader part is in `src/dirt/material.ts` (`GLOW_LOOK`). The glow is pink, not warm: side-by-side shots showed a warm orange made the dirt on the brick pillars look like clean brick, and a pale gold made the flakes vanish into the mural; pink shows on the mural, the brick and the wood alike. The dirt darkens under it and it breathes slowly (every ~2.6 s, 55–100%). G is read by key position (`KeyG`), so it works on any keyboard layout. The shot is `m2/09-glow.png` (07 was taken).

### Task 8: The end of the level

**Files:** Create `src/finale.ts`, `src/finale.test.ts`. Modify `src/dirt/mask.ts` (MRT clean time, start copy), `src/wall.ts`, `src/props.ts` (lamp light), `src/hud.ts`, `src/main.ts`, `index.html`.

**Interfaces:** `export function timelapseAt(t: number): { cleanBefore: number; spin: number }` (t in 0..1 of 5 s, ease-in-out, one full turn); `export class Finale { start(): void; update(dt): void; get active(): boolean }`; shader uniforms `uTimelapse` (−1 off) and `uSplit` (before/after, −1 off).
- [x] **Step 1: Failing tests:** `timelapseAt(0)` shows the start, `timelapseAt(1)` everything clean and a full turn; **`finale starts once`** even when the last two parts finish together.
- [x] **Step 2:** The spray pass writes the washing time at which each texel came clean; the start state is kept in an RGBA8 copy. At 100%: the spray stops, the lamp lights up, a 5 s timelapse plays while the table turns once, then the before/after slider (drag), then the card: stars (icons), points, "Wash again", "Save photo".
- [x] **Step 3:** Browser check of the whole finale; save `m2/08-timelapse.png`, `m2/08-before-after.png`, `m2/08-stars.png`. Commit `The end: a five-second timelapse, before and after, and stars`.

As built: the mask target has a second RGBA16F attachment (`REPLAY_OUT`): R the wash time at which the texel stopped showing dirt (−1 before), GBA the dirt it started with, so no separate RGBA8 copy; every mask pass (init, spray, snap) writes it, and `DirtMask.washTime` counts only frames with a stamp. The finale runs gleam 1.2 s (the lamp comes on) → rewind 0.8 s (the dirt runs back on) → timelapse 5 s → compare, with the card 0.8 s later (`src/finale.ts`, tested). The replay goes by share of the cleaning, not by wash time (`WashHistory`, from the readings), so it moves at an even pace however long the last bits took; freshly washed texels look wet for a moment of it. The uniforms are `uReplay` and `uCompare` (`uSplit` was taken); moss tufts follow both. Stars use `levelBase(startCm2, parts)` in `src/score.ts`. The shots are `m2/10-timelapse.png`, `m2/10-before-after.png`, `m2/10-stars.png` (08 was taken). Perf note for Task 12: the extra attachment adds about 32 MB of traffic per spraying frame.

### Task 9: Close the tab and come back

**Files:** Create `src/save.ts`, `src/save.test.ts`. Modify `src/dirt/mask.ts` (export/import), `src/main.ts`.

**Interfaces:** `export interface LevelState { layout: string; mask: Uint8Array /* RGBA8: mud, grime, moss, clean-time hi */; cleanLo: Uint8Array; score: number; combo: number; washTime: number; done: number[] }`; `encode(state): Blob`, `decode(blob, layout): LevelState | null`; `class SaveStore { load(key): Promise<LevelState | null>; save(key, state): Promise<void>; clear(key): Promise<void> }` (falls back to no saving when IndexedDB is unavailable).
- [x] **Step 1: Failing tests:** round trip keeps every byte; **`drops a save from another layout`**; **`a failed save keeps the previous one`** (one record per key, written in one put); the save scheduler fires 2 s after the spray stops and on `hidden`, never twice at once.
- [x] **Step 2:** Implement; restore at start before the first frame; finishing the level clears the half-washed state (best stars are kept for m6).
- [x] **Step 3:** Browser: wash a part, reload, the same dirt and score are back. Commit `Close the tab and come back: the dirt is where you left it`.

As built: `LevelState` is `{ layout, mask, washTime, score: { total, level }, done, history }`. The mask is one RGBA8 texel per atlas texel (8 MB): mud, grime, moss, and the clean time as a share of the wash time in the alpha byte (0: not yet clean), packed and unpacked on the GPU (`DirtMask.exportState` / `importState`); the dirt each texel started with comes back from the init pass, and wetness isn't kept. The store sits on a small `KeyValue` (IndexedDB in the browser, a map in tests), so `encode`/`decode` work on plain records rather than Blobs. On restore the tracker first reads the dirt as it started, then the saved parts are marked done without chimes (`PartTracker.restore`), and the score and wash history come back (`Score.restore`, `WashHistory.from`). The first frame waits up to 3 s for it. Checked in the browser: after a reload the same dirt (to 1/255), percent, points, ticked parts and clean times were back; shot `m2/11-restored-after-reload.png`.

### Task 10: Free sounds

**Files:** Modify `src/audio.ts`, `src/audio.test.ts`, `CREDITS.md`, `public/sounds/*`.
- [x] **Step 1:** Ask Alex with the candidate list (file, source, licence, size); download only what he approves, into `public/sounds/`, re-encoded to Ogg/MP3 at a modest bitrate.
- [x] **Step 2:** Garden ambience loop (quiet), splashes and drips under the stream, a warm sting at the end; the impact gets grittier while dirt is coming off; master and water volumes stay below −6 dBFS peaks (OfflineAudioContext test as m1).
- [x] **Step 3:** `CREDITS.md` rows. Commit `Birdsong, splashes and a happy sting: free sounds, credited`.

*As built (2026-12-08):* every sound is synthesized, so no `CREDITS.md` rows and no `public/sounds/`. Alex approved all five BigSoundBank CC0 recordings he was asked about («Да, качай»: birds waking, a big splash, drops of water, a small cascade, a brush on concrete), but the site turns away scripted downloads (a Cloudflare 403) and the agent's fetch of them was refused, so nothing was downloaded; there is no birdsong yet. Alex's notes after playing (below) reshaped the rest anyway. The final sting is a chord (`CHORD`, `ChimeBank.chord`), the drops are synthesized, and the grit is a crackle that follows the dirt.

### Task 11: Look pass against `wall-A.png`

**Files:** Modify `src/main.ts`, `src/props.ts`, `src/wall.ts`, `src/textures.ts`, `src/dirt/glsl.ts`.

*Scope (2026-12-08):* the base, background, resolution and tilt-shift are being worked on separately (branches `fix/sharp` and `spike/base-bg`; Alex decides on merging them), so this pass leaves them, `src/perf.ts` and the DepthOfField alone. It covers the dirt's colors, trimming the ivy over the balloon, and whatever else reads wrong against the concept.
- [x] **Step 1:** Side by side with `concepts/wall-A.png` from the same angle: warm golden light from the left, soft shadows, walnut top with a light maple rim, tilt-shift blur on the table's front edge, bloom on wet highlights, light film grain; the dirt reads at a glance against the clean surfaces.
- [x] **Step 2:** Save `m2/11-look-compare.png` (concept · m1 · m2). Commit per visible change.

*As built (2026-12-08):* the grime was a dark, even chocolate film; on the concept it's a dusty grey-brown one with the brick showing through. Now, in broad patches (noise at about 33 cm), 6–38% of the brick's own color shows through it, the mortar keeps only 4% and stays dark, and lighter patches of dust grey it. Tried and dropped: the brick through everywhere at 42%, which made the dirty wall look clean. Moss is yellower (`× (0.82, 0.86, 0.62)`). The ivy over the front is down to two short strands by the left pillar, so the balloon shows whole. The table, background, tilt-shift and bloom stay with `fix/sharp` and `spike/base-bg`. The shot is `m2/12-look-compare.png`, since 11 is the restore shot.

### After Alex played it (2026-12-08)

Alex played the build at 14859f5. The dirt took too long to come off, and the spray's constant hiss got tiring. Both are fixed before the merge.

*Faster dirt:* the fan's strip is twice as tall, 30 cm (`FEEL.strip`; the stream's sheet follows it), grime comes off in one pass instead of 1.5, moss in two instead of three, mud stays at 0.8. A sweep now counts as a whole pass up to 4 m/s, about 2000 px a second on screen, where m2 had cut it down from 1.9 m/s and counted nothing past 3.75; a frantic wave past 8 m/s still takes nothing (`PASS.fast` follows `FEEL.swipe`). All five are knobs in the address, read once at load by `src/feel.ts` (`?strip=0.3&mud=0.8&grime=1&moss=2&swipe=4` are the defaults; out-of-range values are clamped), so Alex can compare by hand. Held still, the fan takes moss off in about half a second. With grime easier, the runoff rinses it a little faster too (`RINSE` is per pass). Shot: `m2/15-strip-30cm.png`. On the CPU twin, a 60 cm strip of the face washed in rows at a calm 0.6 m/s is 99% clean after 13 s instead of 31 s, and 96% after 9 s instead of 23: about 2.4 times faster, and more for brisk sweeps, which m2 had cut down. So the level that took a scripted 562 s should take about 4 minutes by script and roughly 2.5–3.5 by hand, under the spec's 5–8; Alex asked for faster, and the knobs can slow it back down. Not re-run by script in the browser: Alex was playing in that tab, and a run would have overwritten his save. The star thresholds stay; a shorter level spends more of itself building the combo, so watch whether 3 stars still comes with steady washing.

*Softer water* (`src/audio.ts`, all synthesized): the hiss (pink noise, 0.9–6.5 kHz with a lift at 3.2 kHz, on the whole time the spray ran) is gone. The stream is a low wash: pink noise between 140 and 900 Hz, rolled off steeply above, with two slow surges, duller at a distance and a little brighter for the 0° jet. It swells in about 0.3 s and fades in about 0.55 s (m1: 60 ms and 180 ms), so a click doesn't go "pshh". A dry crackle (grains 0.8–3.5 kHz) joins it only while dirt shows where the spot cuts in: the same readback that throws the dirt flakes (`peekDirt`) sets `WaterSound.setDirt`, and a reading that comes back after the spray stopped is ignored. A spray that landed for 0.6 s or more leaves six soft drops over four seconds. M mutes the water, chimes stay (`KeyM`, any layout). `?water=patter` is a second kind of wash to compare, with soft low drops drumming in it. The water dips to 12% under each chime and the final chord, which plays 0.9 s into the gleam: C major rolled up from C5 over a low C. The buffers are made in code, seeded, and loop without a seam (tested). Measured by rendering offline (`__game.audioPeaks`): the water up close with the crackle at full peaks at −12 dBFS, with two chimes over it −6.6 (two chimes alone had peaked at −5.8, so `CHIME.gain` went from 0.24 to 0.22), the drops −19.2, the chord −9.4. Against m1's hiss, A-weighted: −27.9 dB, the wash −33.9 on clean brick and −32.2 while the crackle runs at full.

### Task 12: Check, footage, merge, tag, log

- [x] **Step 1:** `npm run typecheck`, `npm test`, `npm run build` pass. Scripted full wash: 100%, 13 chimes, finale; reload mid-wash restores. Tune star thresholds and level length (5–8 minutes by hand).
- [x] **Step 2:** Shots and a short clip in `media/007-wash-game/m2/`; README status → m2.
- [x] **Step 3:** Merge into `main` (`--no-ff`), tag `m2-satisfying-wall`, push both (`git push origin main refs/tags/m2-satisfying-wall`). Append one event to `creator-os/videos/007-wash-game/BUILD_LOG.md` from its template.

*As built (2026-12-08):* typecheck, 139 tests and the build pass. A scripted wash with the 25° fan at a calm 0.6 m/s had the front at 30% after 65 s and the back done (about 63%) after 132 s; the pillars, the wall top, the bench and the lamp post took the rest, 562 s of spraying in all, part of it the script going over clean brick. By hand that should come to about 6–7.5 minutes; Alex judges it by playing, and the snap point (`SNAP` 0.97) is the lever if it feels long. The first full runs stuck short of 100% on dirt the stream can't reach: the strip of wall behind the bench, the backs of the bench and the lamp post that face the wall from less than 10 cm, and the rounded lower edges of the bricks, which face down. The first two no longer count (`behindProp`, `facesWall` and `WALL_GAP` in `src/level1/frames.ts`, `uWallBehind` in `src/dirt/surfaces.ts`); they still start dirty and their part's snap cleans them. The stream now meets a downward edge as if it faced more forward (`LEDGE` 0.15 in `src/dirt/mask.ts`). That took the stars' base from 137.5k to 132.8k. Then the run reached 100% with all 13 parts chiming, the finale played, the card gave 3 stars and the save was cleared; it scored 595,614, 4.48 times the base with the combo never broken, so the thresholds stay at 2.2 and 3.4. A reload mid-wash came back at 99.48% with the points and the ticked parts. The mask passes, the replay attachment included, cost about 0.8 ms a frame while spraying or wet, next to about 10 ms for the render, so the attachment stays. The clips are `m2/13-wash-clip.mp4` (8 s) and `m2/14-finale-clip.mp4` (10.7 s); the finale clip's points run high because the script snapped parts with the dev helper before they were done, which counts what the snap takes; in play a snap earns nothing.
