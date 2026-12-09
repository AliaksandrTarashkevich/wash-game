# Look spike: the base and the background

On 2026-12-08, Alex played m1 and said the base looked like plastic and the background should be nicer. This spike tried three bases and three backgrounds side by side on branch `spike/base-bg`.

**Alex's pick: the garden chunk on a table by a window** (`?base=soil&bg=window`). It replaces m2's plan for the walnut base from the concept.

**Ported into the game in m2.5** (branch `m2.5-sharp-look`): only the pick, as `src/look/base-soil.ts` and `src/look/backdrop-window.ts`. The switcher, the other bases and backgrounds stay on the spike branch. The camera went back to 4.6 m and looks 6 cm higher, so the taller m2 wall and the thick base both fit between the cards at the top and the nozzle bar. The blur on the base's near edge follows the lift (`src/edgeBlur.ts`).

Frames of all nine pairs, the m1 baseline and a 3×3 grid are in `media/007-wash-game/look-variants/`, outside Git.

## What was tried

| Key | Name | What it is |
| --- | --- | --- |
| `wood` | Walnut & maple | Walnut disc in a maple rim, as in the concept |
| `trunk` | Tree slice | End grain with rings and drying cracks, bark round the side |
| `soil` | Garden chunk | Lawn on top; the side cut like a cake shows turf, topsoil, subsoil, sand and gravel, with pebbles and roots |
| `garden` | Garden bokeh | Slatted garden table; a sunny garden far out of focus |
| `window` | Table by a window | Honey oak desk against a wall; window with a sheer curtain and a plant; bright view outside |
| `sky` | Soft sky | The diorama floats over a drifting sea of clouds at golden hour |

Everything is procedural or painted in code. Nothing was downloaded, so `CREDITS.md` is unchanged.

## What to port for the pick

- `src/look/base-soil.ts`: the soil base. Its arguments are the wall line and the spot in front of the bench, from `build.ts`. They keep grass blades out of the wall and wear the lawn bare where people would stand. It depends on:
  - `procedural.ts`: material patching, wet spots, `disposeTree`;
  - `glsl.ts`: noise helpers;
  - `noise.ts`: CPU noise for the geometry.
- `src/look/backdrop-window.ts`: the window background. It depends on:
  - `paint.ts`: soft canvas painting;
  - `m1.ts`: `contactShadow`.
- `src/main.ts`: a thick base lifts the turntable by `-base.bottom`. These follow the lift:
  - the camera look point (lifted by 0.45 of it);
  - the DOF target and the sun target;
  - `aim()` footing (`src/spray/aim.ts`);
  - `splash.tableTop` (`src/water/splash.ts`).
- The default camera distance went from 3.6 to 4.1 so the thick base fits the frame. Recheck this against the m2 camera.
- The switcher is spike-only and can stay behind: `variants.ts`, `panel.ts`, `build.ts`, the other bases and backgrounds, and the panel CSS in `index.html`.

## Polished after the pick (same day)

- **Desk:** a glued solid-oak top. It is made of long strips about 0.19 wide with hairline glue lines and no end joints, so it no longer reads as floorboards.
- **Window:** the view outside is less blown out, so the glazing bars read and soft greenery shows through the panes. The plant stands in front of the glass. The curtain folds are uneven instead of blind-like stripes.
- **Lawn:**
  - 17,000 finer blades instead of 7,000;
  - normals bent up and kept on both faces, so the lawn shades as one soft surface instead of glinting scales;
  - darker roots;
  - no blade shadows;
  - a calmer ground texture under the blades.
- **Frames:** `pick-soil-window-close.png` and `pick-soil-window-low.png` show the pick up close and from low down.

## Still to know when porting

- The wall and the view are paintings on cards. They hold up for the turntable camera, which only zooms and tilts. A free camera would show that they are flat.
- Frame time at 1536×1024: about 12.9 ms for the pick, against about 10.6 ms for m1.

## Every level's look (2026-12-09)

Each level now names its base and the world around the table, as `look` on the level (`src/levels/level.ts`). Both come from tables in `src/look/looks.ts`, and all six from the spike are in them:

| Bases (`BASES`) | Worlds (`BACKDROPS`) |
| --- | --- |
| `soil`: garden chunk | `window`: desk by a window |
| `trunk`: tree slice | `garden`: garden table |
| `wood`: walnut & maple | `sky`: over the clouds (no desk: the base floats) |

- A level that names no look stands where the shelf stands: the garden chunk on the desk by the window.
- A look that names no base keeps the level's own: the cottage stands on the turntable in its model.
- `?base=trunk&bg=sky` in the address tries another pair on any level.
- At the table, B goes to the next world (Shift+B: the one before): the level's own first, then the others in
  `WORLD_ORDER` (`src/look/pick.ts`). Each level keeps the player's pick in the browser (`wash-game.world`). A pick
  beats the level's own world but not the address's `?bg=`, and B rewrites a `?bg=` it finds, so a reload keeps the
  pick. The stream lands on the desk of the world that stands, and over the clouds only down the base's side. The base
  stays the level's own: it is built with the level, so changing it means rebuilding the level.
- A level's look can name the worlds B goes through after its own (`worlds`). `worlds: []` keeps the level in its own
  world, for a kitchen that holds props the level needs: B then only says there is one world here.

Until Alex picks, every level keeps the look it had: the wall and the pig on the garden chunk by the window, the cottage
on its own turntable by the window. The pairs proposed for them, to try from the address:

| Level | Today | Proposed | Try |
| --- | --- | --- | --- |
| Garden wall | garden chunk, window | (Alex's pick, unchanged) | |
| Muddy pig | garden chunk, window | tree slice, garden table | `?level=pig&base=trunk&bg=garden` |
| Cottage | its own turntable, window | garden chunk, over the clouds | `?level=cottage&base=soil&bg=sky` |

Frames of every pair, as labelled grids, are in `media/007-wash-game/looks/` (`grid-wall.png`, `grid-pig.png`,
`grid-cottage.png`), outside Git. A pick is one line: the level's `look`.
- A new base or world is one row in its table. The dishes' kitchen would be a `kitchen` row in `BACKDROPS`.
- The level's `build()` gets its base from `kit.base(ground)`. It tells the base where puddles lie, where a wall stands and where people stand, and puts `base.footing` into its Diorama. When the look names no base, the base is an empty group with no `id`. When it names one, the cottage hides its model's own turntable and lays its lawn over the base.
- The world is put up by `applyLook(level)` in `src/main.ts` (`src/look/world.ts`). The shelf stands in its own world, `applyLook(null)`. A flight between the shelf and the table cuts over halfway, once the shelf has faded. Each world is built once and kept, so a swap is instant.
- Not built yet, kept possible: the player picking a base, and stars unlocking bases and worlds on the shelf. They would go into `lookFor()` between the address and the level's own look, where the world picked with B already goes.
