# wash-game — design

**Status:** approved by Alex on 2026-12-03 ("Да, строим"), after the look test on branch `spike/wall-look`. A fresh builder read it first; Alex answered its three open questions the same day.
**Sources:** the 2026-12-03 conversation (Alex's words are quoted in `creator-os/videos/007-wash-game/BUILD_LOG.md`), the research digest `docs/research/2026-12-03-satisfaction.md`, the art brief `docs/art/GENERATE.md`, the style board `media/007-wash-game/style-board.html`, and the visual lessons from earlier work in `creator-os/discussions/2026-12-03-visual-lessons.md`.

## 1. Intent

A calm browser toy: you wash dirty things clean with a pressure washer. Each level is a small diorama on a round wooden turntable: a grimy brick wall, a muddy pig, a cottage with a garden.

**Why.** Alex is making it for himself, to relax. It may become a YouTube video: "I was tired and wanted to relax, so I made this toy." His bar: "I want it to be just top."

**Success looks like:**

1. Alex opens it to unwind and loses track of time.
2. Any frame of play is good enough for a video thumbnail.
3. A link opens in a desktop browser and plays within seconds, with nothing to install.

## 2. Goals, non-goals, anti-goals

**Goals**

- The washing itself feels great: the clean patch appears exactly under the stream, dirt comes off in layers, every cleaned part chimes, fresh-washed surfaces glisten and then dry.
- The cozy miniature look; the painted storybook look built as a second approach to compare.
- Points, combos, stars and coins for nozzles and soap.
- Three levels: the wall and the pig on the turntable, the cottage on foot.
- A shelf of cleaned figurines between levels, and a before/after timelapse at the end of each level.

**Non-goals for v1**

- Phones and touch screens.
- Accounts, cloud saves, leaderboards, payments.
- A level editor, more than three levels.
- Real fluid simulation.

**Anti-goals** (it fails even if it technically works)

- Stress: timers, fail states, penalties.
- The "made by AI" look: assets that don't match each other, the same effect on everything, small UI floating in empty space. Alex's earlier style tests were rejected for exactly this.
- Copying another game's name, art, UI, levels or sounds. Mechanics of the genre are fine.
- Hunting the last speck of dirt.
- Loud juice: screen shake, flashing, harsh sounds.

## 3. Constraints

- Desktop browsers with WebGL2: current Chrome, Edge, Safari, Firefox.
- Free assets only: CC0 first, CC-BY with credit. Free sounds only. Every third-party file is listed in `CREDITS.md`.
- Generated art comes from Alex's GPT, following `docs/art/GENERATE.md`. Blender 5.3 runs locally from the command line and can be scripted; it imports FBX and exports glTF.
- Game text in English.
- Every visible step is a commit; milestones are tagged `mN-name`; the creator-os build log gets an entry after each milestone. Footage and raw generated images live in `media/007-wash-game/`, outside Git.
- No real pressure-washer brand names.

## 4. Decided by Alex (2026-12-03)

- **Look:** cozy miniature (A). The painted storybook (D) is a second approach, with textures generated in GPT: "we can do two approaches, both A and D".
- **Camera mode depends on the level:** the turntable for the wall and the pig, walking for the cottage. No free switching.
- **Accepted proposals:** points, combos, a chime per cleaned part, 1–3 stars, coins for nozzles and soap, no timer; the shelf of figurines; the before/after timelapse; level order wall → pig → cottage.
- **Sounds:** free libraries only, no recordings of our own.
- **Walking view:** a tiny cleaner seen from above and behind; the assistant's recommendation, confirmed by Alex.
- **He plays on the MacBook trackpad,** so the controls are built for it first; a mouse works too.
- **Level length:** 5–15 minutes the first time (his pick from the assistant's options).
- **Git from day one,** intermediate results committed, for a possible video.

## 5. Approaches considered

| Approach | What it gives | What it costs |
| --- | --- | --- |
| **three.js + TypeScript + Vite** (chosen) | Full control over the custom parts that make or break this game: painting dirt off inside textures, the water, the painterly filter. Small download. Everything is code in Git, so the history tells the story. | We write more of the glue ourselves. |
| Babylon.js | A full engine: post effects, particles, GUI and an inspector built in. | Heavier download; the custom parts still need custom shaders; fewer stylized examples to learn from. |
| Godot 4, exported to the web | A great editor and engine. | Large download and slow start in the browser, weaker visuals on the web renderer, and an editor workflow that is harder to show as a story in Git. |

React Three Fiber was dropped: a React layer over a game loop adds little here. **Picked by the assistant:** Alex talks about the outcome and left the how to the builder.

## 6. The game, from the player's side

### The loop

A level opens on its diorama. You wash it part by part; every cleaned part chimes and sparkles and its name gets ticked off. At 100% the diorama gleams, the timelapse plays, stars and coins come in, and the figurine moves to the shelf.

A first playthrough takes about 5–8 minutes for the wall and the pig, and 10–15 for the cottage. That sets how much dirt there is, how many parts each object has, and how many coins a level pays.

### Turntable levels: the wall, the pig

Controls are built for the MacBook trackpad first; a mouse works too.

- **Spray:** click once to start, click again to stop, and the stream follows the cursor. A held click or mouse button sprays only while held; holding Space does the same. The stream comes from a nozzle at the lower right of the screen.
- **Rotate:** swipe left or right with two fingers, or press Q/E; with a mouse, drag with the right button. The turntable keeps spinning a little and slows down, like a real one.
- **Zoom:** pinch, or swipe up and down with two fingers; with a mouse, the wheel. W/S tilt the camera a little.
- Keys 1–4 pick a nozzle.

### Walking level: the cottage

- You are a tiny cleaner in blue overalls and a yellow cap, seen from above and behind.
- WASD to walk. Moving a finger on the trackpad, or the mouse, looks around (the cursor is captured).
- The spray works as on the turntable (click to toggle, or hold) and lands on the crosshair.
- A two-finger swipe up or down moves the camera closer or further.
- The camera never goes through walls. You cannot fall off the platform.

### Dirt

- Three layers: **mud** comes off easily, **grime** takes more work, **moss and rust** take the longest. Any nozzle removes every layer: tough dirt just goes slowly with a weak tool, and the turbo nozzle or soap make it quick. No tool is ever required, so nobody gets stuck.
- Dirt sits where it would in life: in cracks and corners, along the bottom of walls, under the roof edge.
- Each layer comes off in its own way: mud in soft washes, grime in streaks along your stroke, moss in torn clumps. Dirt breaks up at the edges instead of fading evenly.

### Nozzles and soap

| Tool | Feel | How you get it |
| --- | --- | --- |
| 0° jet | narrow, strongest, small spot | from the start |
| 25° fan | the everyday nozzle | from the start |
| 40° fan | wide and gentle, fast on big flat areas | coins |
| Turbo | a spinning jet, strong on tough dirt | coins |
| Soap | spray foam, wait a moment, rinse: loosens tough dirt | coins, once; it never runs out |

### Score, stars, coins

- **Points** for every bit of dirt removed.
- **Combo:** keep cleaning without stopping and a multiplier grows up to ×5. A pause lets it drift down slowly; nothing is ever taken away.
- **Part bonus** for every cleaned part.
- **Stars** come from score thresholds per level: one star for finishing, two and three for higher scores. Since every level must be cleaned fully anyway, the higher stars reward smooth, unbroken washing, the relaxing way to play. There is no failing; replaying a level can earn more stars.
- **Coins** are a share of the score and buy nozzles and soap at the shelf.

### Help with the last bit

- A part snaps clean once almost nothing is left on it, so nobody scrubs at invisible specks.
- When the object is 90% clean, leftover dirt glows softly so you can find it. A key toggles the glow at any time.

### End of a level

The object goes from dirty to clean in about five seconds while the camera circles it. Then a before/after slider, then stars and coins. A photo button saves a picture.

### The shelf

A cozy wooden shelf is the title screen and the hub. Every finished diorama stands on it, clean, with its stars on a small plaque; click one to play it again. The shop for nozzles and soap is on the shelf too. Progress is saved in the browser, including a half-washed level: close the tab, come back, and the dirt is where you left it.

### Reactions

Small delights when a level is done: the pig shakes off the water, wiggles its tail and oinks; the street lamp by the wall switches on; birds land on the clean cottage roof.

## 7. Look

### A — cozy miniature (main)

Targets: `media/007-wash-game/concepts/*-A.png`, generated on 2026-12-03; all pairs side by side in `media/007-wash-game/compare.html`. Toy proportions, soft materials, a warm low sun with soft shadows, a cream-to-peach gradient backdrop, tilt-shift depth of field, gentle bloom on wet highlights and sparkles, light film grain. Clean surfaces are light and bright so the dirt reads at a glance.

### D — painted storybook (second approach)

Targets: `media/007-wash-game/concepts/*-D.png`. The same scenes with GPT-painted textures and a painterly filter: brush-stroke smoothing, paper grain, soft edges. Built as a switchable preset on level 1 and compared with A side by side. Then Alex decides: keep A, switch to D, or ship both as an option.

### Water

A glossy stream from the nozzle; splashes, mist and droplets where it hits; bits of dirt flying off in the dirt's own color. Fresh-washed areas look wet and glossy, then dry over a few seconds.

### UI

An HTML layer over the game: English, friendly rounded type, big and readable. While washing: the object's name with a percentage ring, the list of parts, score and combo, the nozzle bar, coins. Icons come from the GPT icon sheet.

## 8. Sound

Free libraries only, every file in `CREDITS.md`.

- Spray: a loop whose pitch and tone shift with distance and nozzle.
- Impact: a loop that sounds grittier on dirt and smoother on clean surfaces.
- Splashes and drips.
- A chime for every cleaned part, each one a step higher on a scale, so a level plays a small tune.
- A warm sting when a level is done; the pig's happy oink.
- Ambience per level: birds, a light breeze.
- Music is optional and off by default; water and ambience carry the mood.
- Settings: master, water, effects, ambience and music volumes.

A quick search on 2026-12-03 found no CC0 pressure-washer recording; free ones on Freesound need credit (CC-BY), which is fine. If nothing good turns up, the spray base can be synthesized in Web Audio from filtered noise and layered with free splash and drip samples.

## 9. Technical notes for the builder

### Stack

three.js on WebGL2, TypeScript, Vite. three-mesh-bvh for fast raycasts and walking collisions. pmndrs `postprocessing` plus N8AO for tone mapping, depth of field, bloom, ambient occlusion and anti-aliasing. Web Audio for sound. Pin dependency versions at least two weeks old.

### Dirt masks

- Every washable part has its own non-overlapping UV set (made in Blender) and a mask texture: R mud, G grime, B moss, A wetness. Resolution depends on the part's size.
- Spraying draws the part into its mask in UV space. Each texel works out its own world position and its distance to the spray cone, then loses dirt according to nozzle power, falloff and the layer's toughness. Working in world space keeps the spray round across UV seams.
- The surface shader compares the mask against noise, so dirt breaks into flakes with crisp edges rather than fading. Different noise per layer gives the mud washes, grime streaks and moss clumps.
- Starting dirt is generated per part from baked ambient occlusion, how much a surface faces up or sits low, and noise; each level sets its own amounts.
- Progress per part comes from shrinking its mask on the GPU, weighted by which texels the UVs actually use, and reading the result back asynchronously a few times a second.
- Wetness decays over time in the mask's alpha.
- For the timelapse, small snapshots of every mask are saved every few seconds and replayed at the end.
- The masks and snapshots of a level in progress are stored in the browser (IndexedDB), so a half-washed level survives closing the tab. Design this in from m1.

### Water and particles

The stream is a tapered mesh with an animated shader. Splashes, mist and dirt bits are GPU-instanced particles.

### Cameras and controls

Turntable and walking controls are described in section 6. Walking uses a kinematic capsule against the diorama's BVH and a third-person spring-arm camera that pulls in to avoid walls.

### Asset pipeline

- **Models:** CC0 packs (Kenney, Quaternius, Poly Haven) or modeled in Blender with Python. Every model goes through one Blender script: split into washable parts, unwrap the second UV set, bake ambient occlusion, export compressed glTF.
- **Textures:** CC0 material sets (ambientCG, Poly Haven) for look A; GPT images for look D, the mural and the icons, cleaned up by our own Python tools (seams, size, compression).
- **Who makes which model:** architecture and props (the wall, bench, lamp, fence, bucket, cottage, turntable, pressure washer) are modeled in Blender with Python: every brick and roof tile its own slightly uneven piece, clean washable parts and UVs from the start. Organic characters (the pig, the cleaner) are generated from clean single-object images: TRELLIS on Hugging Face (MIT) first, Meshy Free (CC BY 4.0, with auto-rigging) second, then cleaned up in Blender. Hunyuan3D is out (its license excludes the EU), Tripo is not cleared. Details: `docs/research/2026-12-03-image-to-3d.md`. Fallback for characters: CC0 models reworked in Blender.
- **The pressure washer machine** gets its own color, not yellow and black, so it doesn't look like a real brand.
- **Candidates found on 2026-12-03:** Quaternius "Farm Animals" includes an animated pig under CC0, in FBX, OBJ and Blend ([itch.io](https://quaternius.itch.io/lowpoly-animated-animals)). It is low-poly, so it will need smoothing to match the soft miniature look; if it doesn't get there, model the pig in Blender.

### Performance

60 fps on an Apple-silicon MacBook at the display's resolution, lowering the render resolution when needed. Level 1 should load in a few seconds on home broadband.

### Video helpers

A key to hide the UI, a free camera, and in-browser clip recording for B-roll. Milestones are tagged in Git, and the build log gets an entry after each.

## 10. Milestones

| Tag | Milestone | Done when |
| --- | --- | --- |
| `m1-first-spray` | The wall diorama with placeholder materials on the turntable | Spraying removes one dirt layer under the cursor; stream, splashes and a basic sound; % clean shown |
| `m2-satisfying-wall` | Level 1 complete in look A | Three layers, wet sheen, a chime and sparkle per part, points and combos, leftover glow, 0° and 25° nozzles (moss comes off slowly with them, by design), the mural revealed, a look pass against `wall-A.png`, free sounds, the end of level with timelapse and stars, a half-washed level survives closing the tab |
| `m3-look-d` | The painted look as a preset on level 1 | A and D side by side; Alex picks |
| `m4-pig` | Level 2 | The pig in mud, its reaction at the end |
| `m5-cottage` | Level 3 | The tiny cleaner walking and washing |
| `m6-shelf` | The hub | Shelf, coins, the shop with the 40° fan, turbo and soap, settings, saved stars and coins |
| `m7-polish` | Ready to publish | Performance, loading, credits, a static build Alex can publish |

## 11. Left to the builder

Exact numbers (mask resolutions, thresholds, combo timing, score values, star thresholds), the specific CC0 models, textures and sounds, libraries inside the chosen stack, code structure, and how to test.

## 12. Calls the assistant made (Alex, check these)

- The stack: three.js, TypeScript, Vite.
- No tool is ever required: any nozzle removes every layer, tough dirt just goes slowly with a weak one. Soap is bought once and never runs out.
- Stars come from score thresholds; combos reward unbroken washing, up to ×5; coins are a share of the score.
- You start with the 0° and 25° nozzles; the 40° fan, turbo and soap arrive with the shop in m6.
- A half-washed level is saved in the browser.
- A part snaps clean once almost nothing is left on it; leftover dirt glows from 90%.
- The spray toggles with a click and also works while held.
- Music is off by default.
- Small reactions at the end of a level: the pig shakes off the water, the lamp lights up, birds land on the roof.
- Look D is built as a switchable preset on level 1, then Alex picks.
- Desktop only in v1; phones later.
