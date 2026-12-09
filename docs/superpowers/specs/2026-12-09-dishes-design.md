# Level 5 — the dishes (design, 2026-12-09)

Alex's idea: «уровень с посудой, чтобы у тебя была посуда, оп - подлетала тарелка на центр, ты ее моешь, крутишь - когда она чистая - она улетает на полку и тд». Mood: «На расслабление». No timer, no way to fail.

## The loop

- Six dishes, one at a time: a plate, a bowl, a mug, a saucer, a small pan, and last a big plate with a picture under the dirt.
- Each flies from the dirty pile by the sink to the dish stand in the middle of the turntable and stands upright there. Turning the table shows its front and back, with the usual controls.
- Washed clean (a part snaps clean at 97%, as on every level): it squeaks, chimes and sparkles, then flies to the drying rack, lands with a clink, and the next one flies in.
- After the sixth: the rack gleams, the warm chord, the replay and the end card, as on the other levels. Stars come from points, never from time.
- "Wash again": the dishes fly back to the pile with new dirt (a new seed for the dirt rules).

## The scene

- A kitchen counter by the same window as the other levels (`src/look/backdrop-kitchen.ts`): the window backdrop with the oak desk swapped for a counter, a sink with a tap at the back left, a tiled splashback, the drying rack at the back right.
- The turntable is a round wooden board with the dish stand in its middle. Only the board, the stand and the dish on it turn, so nothing ever stands between the camera and the back of the dish.

## The dishes

- Made in code (`src/level5/`): lathe shapes from profiles; the mug's handle a torus arc, the pan's a box. One part each.
- `uv`: the painted pattern (canvas): blue flowers, stripes, dots; on the big plate a small picture as the surprise.
- `uv1`: the dirt unwrap. Front and back are each a disc (distance along the profile from the middle → radius), side by side in the part's square; a handle gets its own strip.
- Dirt in the mask's three layers, coloured per dish: R food (sauce, soup, coffee drips; one pass), G a greasy film (one pass), B dried-on bits, burnt crust, the coffee ring (two passes, running water doesn't take it).

## What the engine gets (generic, a few lines each)

- `Level.backdrop?()`: a level's own surroundings instead of the window desk.
- `Diorama.moved?(frame)` and `parts[i].frame`: washable things that move after their dirt atlas is made. Each dish's dirt is made at a rest pose of its own, far from the others; the engine moves its stamps, dirt reads and sparkles by this matrix to where the dish stands now.
- `Diorama.partDone?(part, restored)`: tells the level a part came clean (or was clean in a save).
- `src/levels/sequence.ts`: one object at a time — waiting, flying in, in play, done, flying out, put away — reusable by any level with a queue of things to wash.

## Later

- The two-stage wash (soap, then rinse) comes from the soap lane; the dish dirt keeps a flag to switch it on when it lands.

## Checks

Frames of one plate going in and out, then the whole set washed to 100% with its finale: `media/007-wash-game/dishes/`.
