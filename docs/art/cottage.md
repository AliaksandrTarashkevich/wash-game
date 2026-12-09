# Cottage — the level 3 diorama

A cottage with a garden on the round turntable, an open lawn all round the house and no fence, explored on foot by the tiny cleaner (about 0.1 m tall). It is modelled entirely from code by [`tools/blender/cottage.py`](../../tools/blender/cottage.py) in Blender 5.3 and exported to `public/models/cottage.glb`. Look A, cozy miniature; the target is `media/007-wash-game/concepts/cottage-A.png`.

## Build it

From the repository root:

```bash
/opt/homebrew/bin/blender --background --python tools/blender/cottage.py
```

About 2.5–4 minutes on an Apple-silicon Mac with the GPU: building ~2 s, UV2 for all parts ~5 s, ambient-occlusion bake 1–2 min, preview render 1–1.5 min, export ~2 s. Another Blender rendering at the same time slows both down. The very first GPU run compiles Cycles' Metal kernels, which took about 40 minutes once; they are cached after that. `--cpu` renders without the GPU.

It writes:

| File | What |
| --- | --- |
| `public/models/cottage.glb` | The diorama: 37 meshes, ~142k triangles, two surprise anchors, Draco-compressed, about 2.2 MB. In Git. |
| `media/007-wash-game/cottage/cottage-preview.png` | 1536×1024 render with the camera of `cottage-A.png`. Outside Git. |
| `media/007-wash-game/cottage/cottage-vs-concept.png` | The concept on the left, the render on the right. Outside Git. |

The media folder is found by walking up from the repository to a folder holding `media/007-wash-game`; set `WASH_MEDIA_DIR` to point somewhere else.

### Options

Options go after a double dash: `blender --background --python tools/blender/cottage.py -- --fast --no-bake`.

| Option | Does |
| --- | --- |
| `--fast` | Half-size render, 32 samples, 48-sample AO bake, no side-by-side. For iterating. |
| `--no-bake` | Skip the AO bake. |
| `--no-render` | Skip the preview render and the side-by-side. |
| `--no-export` | Do not write the GLB. |
| `--check` | Report UV2 for every part: overlapping cells, UVs outside 0..1, share of the square in use. Adds a few seconds. |
| `--pack SHAPE` | UV2 packing shape: `aabb` (default), `convex` or `concave`. The other two are much slower for the same result. |
| `--stage N` | Build only up to stage N: 1 shell, 2 house details, 3 garden. |
| `--name NAME` | File name of the preview render (default `cottage-preview.png`). |
| `--samples N` | Render samples (default 256, 32 with `--fast`). |
| `--res PCT` | Render size in percent of 1536×1024 (default 100, 50 with `--fast`). |
| `--cpu` | Render and bake on the CPU. |
| `--blend PATH` | Also save the scene as a `.blend` file, to inspect it in Blender. |
| `--close` | Camera close on the house front, no depth of field. |
| `--target X,Y,Z --dist D --elev DEG --azim DEG` | Camera on any point (Blender coordinates, Z up), no depth of field. `--elev`, `--dist` and `--azim` also move the main camera. |
| `--view NAME`, `--look NAME`, `--exposure EV` | Colour management (default Khronos PBR Neutral, no look, 0 EV). |
| `--backdrop HEX`, `--sun W`, `--fill W`, `--rim W`, `--ambient S` | Look tuning: backdrop colour and light strengths. |

Handy runs:

```bash
# quick look while tuning, nothing baked or exported
/opt/homebrew/bin/blender --background --python tools/blender/cottage.py -- --fast --no-bake --no-export --name wip-look.png
# UV2 only, with the report
/opt/homebrew/bin/blender --background --python tools/blender/cottage.py -- --no-bake --no-render --no-export --check
# close look at the door
/opt/homebrew/bin/blender --background --python tools/blender/cottage.py -- --fast --no-bake --no-export --target -0.12,-0.13,0.22 --dist 0.45 --name wip-door.png
```

## Washable parts

24 parts. The label is the English name for the parts list in the UI. The mask size is a suggestion for the dirt mask (and is the size of the baked AO): `700 × √(area / 0.6)` rounded to a power of two, between 128 and 1024, which gives about 700 texels per metre when 60% of the square is in use. "In use" is the real share of the UV2 square covered by faces; the rest is padding between islands.

| Key | Label | Mask | In use |
| --- | --- | ---: | ---: |
| `wall_front` | Front wall | 512 | 52% |
| `wall_right` | Right wall | 512 | 75% |
| `wall_back` | Back wall | 512 | 52% |
| `wall_left` | Side wall by the porch | 256 | 31% |
| `wing_wall_front` | Porch wall | 256 | 50% |
| `wing_wall_left` | Wing gable | 512 | 70% |
| `wing_wall_back` | Wing back wall | 256 | 57% |
| `roof_left` | Main roof, left | 512 | 50% |
| `roof_right` | Main roof, right | 1024 | 64% |
| `wing_roof_front` | Wing roof, front | 512 | 57% |
| `wing_roof_back` | Wing roof, back | 512 | 56% |
| `porch_roof` | Porch roof | 256 | 45% |
| `ridges` | Ridge tiles | 512 | 51% |
| `chimney` | Chimney | 512 | 57% |
| `door` | Door | 256 | 41% |
| `windows` | Window frames | 512 | 53% |
| `shutters` | Shutters | 256 | 35% |
| `flower_box` | Flower box | 128 | 45% |
| `beams` | Timber beams | 512 | 62% |
| `lantern` | Lantern | 128 | 41% |
| `mailbox` | Mailbox | 128 | 50% |
| `path` | Garden path | 512 | 49% |
| `pots` | Flower pots | 128 | 32% |
| `glass` | Window panes | 256 | 72% |

The two halves of the main roof sit either side of a rounding step (0.635 and 0.666 m²), so one gets 512 and the other 1024. If the difference shows in the dirt, give both the same size.

The window panes are washable so that a surprise can hide on one (below); their glow is dimmed by the dirt on them.

Not washable, no prefix: `turntable_rim`, `turntable_top`, `lawn`, `roof_boards`, `lantern_glass`, `curtains`, `soil`, `leaves`, `flowers`, `grass`, `rocks`, `tree_trunk`, `tree_leaves`.

## Conventions

- **Names.** Every washable part is one mesh object named `wash:<key>` with one material `wash_<key>`. Its custom properties go into the glTF extras: `washPart` (the key), `washLabel` (the UI label) and `washMask` (the suggested mask size). Everything else has no prefix.
- **Units and axes.** Metres. Blender is Z-up; the exporter writes glTF Y-up, so the house front, which faces −Y in Blender, faces +Z in three.js. The turntable has radius 1.2 (`TABLE_R`), wider than the 1.0 of `buildTurntable` in `src/props.ts`, so the cleaner can walk all round the house; its walnut top sits at 0.1209 m like there. The lawn reaches radius 1.05 (`LAWN_R`), and the garden ground is 0.012 m above the walnut.
- **UV layers.** `UVMap` is TEXCOORD_0 (`uv` in three.js): a box projection at 4 UV units per metre, so tiling textures keep one size everywhere. `UV2` is TEXCOORD_1 (`uv1` in three.js): smart project at 60°, islands packed by bounding box, no overlaps, at least 4 texels between islands at the mask size. UV2 is for the dirt mask and the AO.
- **Ambient occlusion.** Baked per part with Cycles into UV2 at the mask size (AO distance 0.15 m, 256 samples, a light 3×3 blur, 4-texel margin), stored as the glTF occlusion texture with `texCoord` 1, JPEG quality 90.
- **Colour.** Every mesh carries its colour per vertex in the `Col` attribute, in linear RGB, exported as COLOR_0. The script writes its palette as sRGB hex and converts it with `lin()`. Base colour factors stay white, so the vertex colour is the colour. The turntable and the glass use plain material colours instead.
- **Materials.** Render-only detail (plaster noise, wood grain, bump, sheen) lives in the Blender materials for the preview and is stripped before export: the GLB carries flat colours, roughness, metalness and the baked AO. Sheen has to go because the glTF exporter writes the sheen colour at full strength whatever the weight, which frosts leaves white in three.js. The glass glows (emissive strength 4). The turntable's maple is `#e2b37b`, the base colour of the maple wood in `buildTurntable`.
- **Surprise anchors.** A picture hidden under the dirt (it shows only once that spot is washed) is placed by an empty named `surprise_<name>`. Its position is the picture's centre on the surface; its extras give `surprisePart` (the washable part it sits on), `surpriseNormal` (out of the surface), `surpriseUp` (the picture's up) and `surpriseSize` (width and height in metres), all in glTF axes (Y up). The model holds only these anchors; the game draws the pictures (`src/surprise/`). Now: `surprise_cat`, a cat sitting in the lower right pane of the ground-floor window on the right wall (`glass`), and `surprise_number`, a house number on the door under its window (`door`).
- **Preview look.** Warm golden sun, a soft neutral fill and a golden rim light, a cream-peach backdrop, Khronos PBR Neutral, depth of field at f/2.2 on the house front. It affects only the preview frames, not the GLB.

## In three.js

```ts
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

// Serve the decoder: copy node_modules/three/examples/jsm/libs/draco/gltf/ to public/draco/.
const draco = new DRACOLoader().setDecoderPath('/draco/');
const gltf = await new GLTFLoader().setDRACOLoader(draco).loadAsync('/models/cottage.glb');

const parts = new Map<string, THREE.Mesh>();
gltf.scene.traverse((o) => {
  if ((o as THREE.Mesh).isMesh && o.userData.washPart) parts.set(o.userData.washPart, o as THREE.Mesh);
});
```

What the loader gives you (checked with three r187):

- GLTFLoader strips `:` from names (`PropertyBinding.sanitizeNodeName`): `wash:wall_front` arrives as `object.name = "washwall_front"`, with the original in `object.userData.name`. Find parts by `userData.washPart`; `washLabel` and `washMask` are next to it.
- UV2 is `geometry.attributes.uv1`; the AO is `material.aoMap` with `aoMap.channel === 1`. three.js applies `aoMap` to indirect light only (hemisphere, ambient, environment); tune it with `aoMapIntensity`.
- The vertex colours are `geometry.attributes.color` with `material.vertexColors === true`, already linear.
- The GLB brings its own turntable (`turntable_rim`, `turntable_top`) with the profile of `buildTurntable` at radius 1.2; use one or the other.
- Draco needs `DRACOLoader` with a decoder path; m1 does not load GLBs yet.

## How it was checked

- `--check`: no overlapping cells and no UVs outside 0..1 in any part.
- Re-imported into an empty Blender scene: 25 `wash:*` objects, each with two UV layers and one AO image of its mask size on the second layer; 25 images in all. (Done with the fence, before the garden opened up.)
- Loaded in Node with three r187 `GLTFLoader` + `DRACOLoader`: 25 parts found by `userData.washPart`, each with `uv`, `uv1`, `color` and an `aoMap` on channel 1 at its mask size; scene bounds 2.0 × 0.97 × 2.0 m. (Also with the fence.)
- Open garden (2026-12-09): `--check` clean for all 24 parts; the GLB's accessor bounds give a scene of 2.4 × 0.96 × 2.4 m; the game loads it with 24 parts and both anchors.
