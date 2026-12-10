# The pig and the tiny cleaner: models from images

Made on 2026-12-03 from the approved character sheets. Route and licences were decided in `docs/research/2026-12-03-image-to-3d.md`; this note records what actually happened.

| Model | File | Size in the game | Triangles | File size |
| --- | --- | --- | --- | --- |
| Pig (level 2, washed on the turntable) | `public/models/pig.glb` | 0.72 × 1.20 × 0.92 m (width × length × height) | 26,838 | 0.65 MB |
| Tiny cleaner (level 3, the figure you walk as) | `public/models/cleaner.glb` | 0.058 × 0.037 × 0.100 m (width × depth × height) | 9,034 | 0.23 MB |

Turntable renders: `media/007-wash-game/models/pig-turntable.png`, `cleaner-turntable.png` (eight views each, single frames in `models/turntable/`). The pig's parts in colour: `models/pig-parts.png`.

## 1. Generation

| | Pig | Cleaner |
| --- | --- | --- |
| Input (in `media/007-wash-game/models/`) | `pig.png`, three-quarter view | `cleaner.png` + `cleaner-back.png`, front and back |
| Generator | TRELLIS v1 (`TRELLIS-image-large`), Space [`trellis-community/TRELLIS`](https://huggingface.co/spaces/trellis-community/TRELLIS), Alex's free Hugging Face account | same, "Multiple Images" tab, `stochastic` |
| Seed | 829108980 | 134014197 |
| Stage 1 (sparse structure) | guidance 7.5, 12 steps | guidance 7.5, 12 steps |
| Stage 2 (structured latent) | guidance 3, 12 steps | guidance 3, 12 steps |
| GLB extraction | simplify 0.9, texture 2048 | simplify 0.95, texture 1024 (defaults) |
| Raw output (outside Git) | `models/raw/pig.glb`: 32,214 triangles, 5.3 MB | `models/raw/cleaner.glb`: 9,034 triangles, 1.5 MB |
| Time (Vilnius) | 17:46, about 35 s of GPU | 17:40, about 25 s of GPU |

Run notes are in `media/007-wash-game/models/raw/NOTES.md`.

**Licences.** TRELLIS code and the `TRELLIS-image-large` weights are MIT; both Spaces are marked MIT. Dated copies of the licence files and model cards are in `media/007-wash-game/models/raw/terms-2026-12-03/`. The inputs have a transparent background, so the Space used their alpha as the mask and ran no background remover. TRELLIS v1 would fall back to `rembg` otherwise; only TRELLIS.2 calls BRIA RMBG-2.0, which is non-commercial.

**Why TRELLIS v1 and not TRELLIS.2.** TRELLIS.2 asks for 360 s of GPU per run. The free account is refused with "The requested GPU duration (360s) is larger than the maximum allowed" (17:3x). We did not work around it: TRELLIS v1 asks for 120 s and finished each model in under a minute. It also takes several views of one object, which suits the cleaner: the player sees him from behind, and the back view gave him the right cap strap, crossed braces and back pockets.

## 2. Cleanup: `tools/blender/models.py`

Blender 5.3 from the command line, one script for both models:

```
blender --background --python tools/blender/models.py -- --model pig
blender --background --python tools/blender/models.py -- --model cleaner
```

Steps:

1. **Import and place.** The raw GLB is joined into one mesh, turned to face -Y in Blender (+Z in three.js), scaled, and moved so the origin is on the ground under the middle of the feet (hooves, boot soles).
2. **Clean.** Merge by distance, drop floating bits, fill holes, recalculate normals, decimate to the budget (pig 24,000 triangles before the part cuts; the cleaner's 9,034 are already under 10,000), smooth shading.
3. **Base colour.** A fresh UV map (`UVMap`, Smart UV Project, packed, with no overlapping faces: see section 5) and the generator's colour baked onto it from the raw mesh as emission, so it is copied exactly (pig 2048 px, cleaner 1024 px). Checked on the cleaner: the mean colour of the baked texture matches the raw one within 2%.
4. **Pig only: washable parts** (below).
5. **Export.** GLB with Draco mesh compression and WebP textures (`KHR_draco_mesh_compression`, `EXT_texture_webp`; three.js `GLTFLoader` needs a `DRACOLoader`). Custom properties go out as `extras`.
6. **Check.** The script reads the file back: names, both UV sets, occlusion map on `TEXCOORD_1`, size, feet at z = 0.
7. **Renders.** Eight views on a turntable in the same warm studio as the cottage previews (cream backdrop, low sun, Khronos PBR Neutral).

Debug modes: `--inspect` renders the placed raw mesh from four sides (to set the turn); `--parts-only` splits the pig and renders its parts in colours without baking (to tune the boundaries quickly).

## 3. The pig's washable parts

Same convention as the cottage (`tools/blender/cottage.py`): every washable part is one mesh object named `wash:<part>` with one material, a second UV set `UV2` without overlaps for its dirt mask (`TEXCOORD_1`, `uv1` in three.js), and ambient occlusion baked into `UV2` as the material's occlusion map. The base colour atlas on `UVMap` is shared by all parts. All parts hang under one root node, `pig`.

| Object | `washPart` | `washLabel` | Triangles | AO map |
| --- | --- | --- | --- | --- |
| `wash:snout` | `snout` | Snout | 573 | 128 px |
| `wash:head` | `head` | Head (with the ears) | 11,877 | 512 px |
| `wash:back` | `back` | Back | 2,950 | 256 px |
| `wash:belly` | `belly` | Belly | 5,572 | 512 px |
| `wash:front_legs` | `front_legs` | Front legs | 2,123 | 128 px |
| `wash:hind_legs` | `hind_legs` | Hind legs | 2,233 | 128 px |
| `wash:tail` | `tail` | Tail | 1,510 | 128 px |

The AO maps are small on purpose: they only guide where the starting dirt goes. The size of each part's dirt mask is the game's choice.

How the boundaries are drawn (`PIG_RULES` in the script, in metres on the placed pig):

- **Head:** in front of a slanted plane from behind the ears down to the jowls, and above the chin (z > 0.38). The ears belong to the head: in the generated mesh they are fused to it, and a part boundary that does not follow the visible ear would show "Ears" as clean while half an ear is still dirty.
- **Snout:** a short cylinder (6.5 cm) behind the snout tip, along the direction the face looks.
- **Back / belly:** above / below z = 0.44.
- **Front / hind legs:** columns 12 cm around each hoof, up to z = 0.16 where the legs meet the belly; the hooves are found from what touches the ground.
- **Tail:** the thin curl behind the rump (measured by casting rays inwards: thinner than 8 cm).

Before labelling, the mesh is cut along the planes, so the straight boundaries are clean lines instead of zigzags between triangles. Then a neighbourhood majority filter removes specks, and every part keeps one connected piece (two for each pair of legs). Normals are copied across the cuts, so the seams do not show.

## 4. Notes for the game

- **Names in three.js.** `GLTFLoader` removes `:` from object names (`wash:back` becomes `washback`). Use `userData.washPart` (`back`) and `userData.washLabel` (`Back`); the original name is also kept in `userData.name`.
- **Facing.** Both models face +Z in three.js. The pig's head is turned about 35° to its left (towards +X), as in the drawing: to show its face to a camera on +Z, start the turntable at about -35° around Y.
- **The pig on the turntable.** Origin under the hooves, so put it at the top of the turntable (y = 0.1209). It is 1.2 m from snout to tail, about the concept's proportion on the 2 m table.
- **The tail's origin** is where it meets the rump, so the game can wiggle it in the end-of-level reaction.
- **The eyes** are painted in the head's colour texture, so dirt will cover them like the rest of the head. If that looks wrong, the starting dirt can be kept off the face by position.
- **The cleaner** is a static mesh in an A-pose with empty hands, 0.1 m tall, as the cottage path assumes. Walking animation needs a rig; TRELLIS gives none. Options for later: Meshy Free's auto-rig (CC BY 4.0, needs a Meshy account), or rigging by hand in Blender (Rigify).

## 5. Problems on the way

- **The built-in browser cannot upload files**, and it may not read the clipboard (`Read permission denied`). Alex dragged the images into the Space by hand.
- **TRELLIS.2 refused the free account** (see above).
- **A download stayed under a temporary name** in `~/Downloads` (the desktop app was waiting); the file was complete (GLB length field = file size), so it was copied from there.
- **Red speckles on the pig's ear,** in the fold where the ear lies on the head: the ear on the pig's left (+X), on the right when the pig faces you, on the left of frames 180° and 225°. Found and fixed on 2026-12-04.
  - *Cause: overlapping UVs, not the bake ray.* Smart UV Project puts connected faces that face the same way into one island and does not check that the island lies flat. The top of the ear and the fold under it both face up and are joined at the root of the ear, so they were projected onto the same texels. The bake wrote both surfaces there and the last triangle won: whole triangles of the fold's deep red showed on the ear, and pink ones in the red fold. 516 faces of the colour atlas overlapped, most of them at this ear and its fold and the rest mainly on the hooves, and 162 of the head's dirt-mask set `UV2`, so washing the ear would also have cleaned the fold. That is why a shorter ray changed nothing, and why the raw mesh, with its own UVs, looked clean.
  - *How it was found.* The raw and the built pig rendered from exactly the 225° turntable camera with flat texture colour; then every triangle's UVs rasterised into texels, and triangles that share texels painted red. The red patches matched the speckles one for one.
  - *Fix.* `unwrap()` now looks for overlapping faces after packing (Blender's Select Overlap), projects them again as islands of their own (at 45°, then 30°, then one island per face), packs again, and stops the build if any overlap is left. One round at 45° was enough for every UV set of the pig. Slivers well under a micrometre wide, left by the plane cuts, do not count: they have no area to share. In the written file, Draco rounds texture coordinates to 12 bits for each part on its own, so where a UV island crosses a cut between parts the two sides can share one texel along the cut. Both sides are neighbours with the same colour there, so it does not show; it was in the first file too.
  - *The cleaner had the same problem on a small scale:* after packing, Blender's Select Overlap found 51 overlapping faces; in the written 1024 px atlas that was 3 triangles (44 texels), nothing visible. Rebuilt with the fixed script on 2026-12-04: one round at 45° cleared it; same 9,034 triangles and size, 0.23 MB.
  - Evidence in `media/007-wash-game/models/ear-speckles/`: before and after crops of the turntable frames, the flat-colour renders, and the overlap map.
- **Turntable frames all looked the same:** the glTF importer leaves objects in quaternion rotation mode, so setting Euler angles did nothing. Fixed in the script.
- **First part split was patchy:** the head is turned, so a snout box along -Y landed on a cheek; ears were found only at their thin tips; and keeping one piece per part merged one leg of each pair into the belly. Fixed by the snout axis, the head-with-ears rule, and two pieces per pair of legs.

## 6. Fence and bucket for level 2: `tools/blender/pig_props.py`

Made on 2026-12-09. **In the game they stand clean, as decoration:** the water stops at them, but they are not in the parts list and the level is done when the pig is clean (Alex, 2026-12-09, once they were built and washable: «давай скипать забор и ведро» → «Оставить, но не мыть»). The model keeps the washable-part conventions below, in case they ever get washed again.

Not from images: both props are built from code in Blender, after `media/007-wash-game/concepts/pig-A.png` (a rustic fence piece at the left behind the pig, a galvanized tin bucket at the right), toy-like to match the pig.

```
blender --background --python tools/blender/pig_props.py -- [flags]
```

Flags: `--check` reports `UV2` per part (overlapping cells, UVs outside 0..1, share of the square in use) and ends the run with status 1 if a part fails; the run also fails if the written GLB breaks the conventions below. `--fast` (half-size render, 32 samples, 48-sample bake), `--no-bake`, `--no-render`, `--no-export`, `--with-pig` (also render the props beside `pig.glb`), `--samples N`, `--cpu`, `--blend PATH`. A full run with `--check --with-pig` takes 2–3 minutes on the Metal GPU.

Outputs:

- `public/models/pig-props.glb`, 0.09 MB: Draco geometry, WebP AO maps.
- `media/007-wash-game/pig/props-preview.png`: both props side by side on a turntable, in the cottage's warm light.
- `media/007-wash-game/pig/props-with-pig.png` (with `--with-pig`): the props round the pig in the game's layout of 2026-12-09, to judge their size.

| Object | `washPart` | `washLabel` | Node translation | Triangles | Size, x × y × z in three.js | AO map |
| --- | --- | --- | --- | --- | --- | --- |
| `wash:fence` | `fence` | Fence | (−0.5, 0, 0) | 2,248 | 0.571 × 0.344 × 0.095 m | 512 px |
| `wash:bucket` | `bucket` | Bucket | (0.5, 0, 0) | 3,598 | 0.257 × 0.240 × 0.251 m | 512 px |

- **Same conventions as the pig and the cottage:** one mesh and one material per part; extras `washPart`, `washLabel` and `washMask`; `UV2` (`TEXCOORD_1`) without overlaps, with AO baked into it as the occlusion map (world AO distance 0.15 m, the turntable top as the ground).
- **Hierarchy:** root node `props` with both parts as children. A part's node carries only a translation; its vertices sit around the node's origin, which is on the ground under the middle of the part (the bucket's axis), so the game can place and turn each node.
- **Facing:** the fence runs along X and faces +Z, its rails nailed to the front of the posts; 0.095 m deep with the rails. The bucket's handle axis is turned 15° (right ear towards +Z), and the handle lies down against the front of the bucket.
- **Colour** is per vertex (`COLOR_0`), as on the cottage's wooden props: each board its own weathered grey-brown, bleached post tops, darker damp feet, dark nail heads; light grey tin with a lighter rim and a darker wire. Fence roughness 0.74; bucket metalness 0.6, roughness 0.4. Wood-grain bump and tin spangle exist only in the Blender materials for the preview and are stripped on export; the grooves along the boards and the nail heads are geometry and stay.
- **`UV2` check, 2026-12-09:** clean by the script's raster check (fence 71% of the square in use, bucket 43%) and by Blender's Select Overlap (0 faces on both).

Problems on the way:

- **One `UV2` overlap on the fence.** The grain grooves ran up into the rounded post tops, where the outline shrinks: a groove of a smaller ring poked inside the ring below it and folded the UV island over itself (the same kind of fault as the pig's ear in section 5). The grooves now fade out where the board ends round off.
- **`--with-pig` could not import the pig** (`KeyError: 'Iridescence Factor'`): the glTF importer reused the props' own `glTF Material Output` node group, which has only the Occlusion socket. The script renames that group before importing `pig.glb`.

## 7. Biscuit the puppy for level 4: `tools/blender/dog.py`

Made on 2026-12-09 for level 4 (branch `dog-level`). Alex asked for «моделек, типо модельку собаки», with something hidden under the mud: a collar with a bone-shaped name tag. The name is his choice: **Biscuit**.

| Model | File | Size in the game | Triangles | File size |
| --- | --- | --- | --- | --- |
| Puppy (level 4, washed on the turntable) | `public/models/dog.glb` | 0.50 × 1.02 × 0.92 m (width × length × height to the tail's tip) | 35,269 | 1.30 MB |

Renders: `media/007-wash-game/models/dog-turntable.png` (eight views), `dog-tag.png` (the mouth, the collar and the tag from the front, close), `dog-collar.png` (the collar under the ear, from the side), `dog-parts.png` (the parts in colour).

**Images.** The concept `media/007-wash-game/concepts/dog-A.png` (Alex: «Да, берём») and the clean sheet `models/dog.png` were drawn with OpenAI `gpt-image-2` on Alex's key, with his go-ahead; prompts in the `.json` beside each image, rows in `media/007-wash-game/GEN_LOG.md`. `gpt-image-2` refuses a transparent background, so the sheet was drawn on flat #00FF00 and keyed out in Blender with numpy (alpha from how much greener than red and blue a pixel is, the edge colour unmixed from the green, green spill clamped).

**Generation.** TRELLIS v1 as for the pig, "Single Image", Alex dropped the file into the Space. Roll 1 (seed 556629044, defaults: simplify 0.95, texture 1024) had extra flaps of fur hanging over the cheeks; Alex saw them at once («какие-то лишние артефакты на морде вижу»). Roll 2 (seed 937324140, simplify 0.9, texture 2048) has a clean face and is the one used: 45,149 triangles, 5.9 MB, in `media/007-wash-game/models/raw/dog.glb`. Its one flaw is the chin: a pouch 8 cm wide hanging 7 cm under the open mouth, with upright sides (211 vertices). The script pulls it up to 45% of its height and narrows it towards its bottom by 35%, in the raw mesh before anything else, so the baked colours come along: a small round chin under the tongue, as in the picture (`CHIN_POUCH`).

**Cleanup** uses the helpers of `models.py` (imported, not copied): placed facing −Y as it came, scaled to 0.92 m tall (as tall as the pig, so the camera frames it alike), merged, holes filled, decimated to 26,000 triangles, base colour baked from the raw mesh at 2048 px.

**Parts.** Nine, each `wash:<part>` with its own material, `UV2` and AO, as on the pig. The boundaries are planes measured with `--inspect` (the placed dog drawn on a 5 cm grid) and kept in `DOG_RULES`:

| Part | Label | Triangles | Rule |
| --- | --- | --- | --- |
| `head` | Head | 9,663 | in front of the slanted neck plane (through y −0.11, z 0.63 behind the ears and y −0.42, z 0.50 at the throat), with its ears |
| `chest` | Chest | 4,243 | the front of the body behind that plane, y < −0.14, above the belly |
| `back` | Back | 5,428 | the rest of the body above z 0.30 |
| `belly` | Belly | 3,104 | below z 0.30 |
| `front_legs`, `hind_legs` | Front legs, Hind legs | 2,374, 2,273 | columns of 10.5 cm round each leg (found at knee height), below z 0.24 |
| `tail` | Tail | 3,050 | above the line through (y 0.18, z 0.68) and (y 0.42, z 0.50), behind y 0.16 |
| `collar` | Collar | 2,304 | built here |
| `tag` | Name tag | 2,830 | built here |

The head and the tail have their origins where they meet the body, so the game can turn them; the collar covers the head's seam.

**The collar** sits on the neck plane. The script cuts the mesh with that plane (and with two more, 2.25 cm either side), takes the loop round the neck, measures its radius every 3.75° from its middle, smooths it, and sweeps a rounded band 4.5 cm wide along it: sunk 1.2 cm into the fur, standing 1.3 cm out of it, Its texture is made in numpy: red webbing, a fine rib, a stitched seam along both edges.

**The fur under the collar is pressed**, as a real collar flattens a puppy's coat (`PRESS`): tufts that stood through the band or out from under its edges are laid down under it, smoothly (a soft minimum, so a pressed tuft stays above the fur it lies on), the pressing fading out 1.2 to 2.2 cm past its edges. The ears hang right by the collar and the neck's plane meets the tail far behind: any piece of fur standing more than 7.5 cm out of the neck is left alone (both ears, 180 vertices each, and the tail's tip; the script logs them). 745 vertices are pressed.

**The tag** is a bone: a shaft and four round lobes as a 2D distance field, the concave corners rounded; its outline is traced by walking the field's zero line, then swept into a plate 8 mm thick with round edges. It hangs level from a small ring at the collar's lowest front point, 13.5 × 6.7 cm, swung forward just enough to clear the tuft of the chest (9°). Its face texture is rendered in Workbench: silver, an engraved line round the edge, and BISCUIT in Inter (from Blender's own fonts), 1.3 cm capitals, with a light copy under the letters for the engraving's lit edge. Metallic 0.85, roughness 0.3.

Problems on the way:

- **The mouth looked cut** (Alex, at the turntable: «ей там рот не обрезало»). The first build cut the chin pouch off and filled the hole: the lower lip went with it, and the tongue ended in a flat edge. Squashed flat instead, the pouch became a puck with upright sides; pulled up and narrowed towards its bottom, it is a chin.
- **Fur poked through the collar** (Alex: «из ошейника куски собаки торчат»). The band followed the neck's smoothed outline, so the spiky tufts of the TRELLIS fur stood through it and out from under its edges, front and back. Pressing them by the first rule would have flattened both ears onto the neck too: they were found as separate pieces of fur and left alone.
- **The tag sank into the fur.** Hung from the first collar's front (z 0.45), it was inside the tuft that sticks out of the chest at z 0.42–0.44, at every swing up to 75°. The front profile along the middle showed a dip at the throat (y −0.42 at z 0.46–0.50) above that tuft; the neck plane now runs through the dip, and the tag hangs over the tuft.
- **The side view's grid was mirrored** in my first inspection script, so its lines missed the round values; the camera looking along −X has +Y on its right.
- **The close-up missed the tag:** after the turntable renders, the tag's world matrix still held the last view's turn until the view layer was updated.
- **The fur came out lemon.** TRELLIS baked the fur yellower than the concept (median sRGB 224, 185, 74 against 229, 159, 61), and the game draws it near enough as baked, so in the first playable the clean puppy read lemon. The game moves only the fur's own hue (`FUR` in `src/level4/look.ts`: green and blue scaled down where the color is saturated and between orange and yellow), not the tongue, the eyes or the collar; on screen the clean flank went from 215, 176, 65 to 218, 158, 53.
- **The dirty puppy read pale.** In the first playable a grey-beige dust covered most of the puppy, lighter than its gold, and Alex saw a pale dog, not a dirty one: «он грязный какой-то бледный, а надо грязный». Dirt reads as dirt only when it is darker than what is under it. The fix, measured against the concept: wet mud up to its knees and thrown up its flanks, the dried crust on its body a deep brown, and on its head a grubby gold, the fur's own gold dulled, so its face still reads (`dogPaint` in `src/level4/look.ts`). On screen the flank went from 188, 148, 89 to 123, 78, 29 (concept 108, 57, 24) and the head from 242, 207, 146 to 235, 184, 94 (concept 246, 172, 100). Mud doesn't lie on the crust: the layers come off one after the other, so mud on crust would take two passes.
