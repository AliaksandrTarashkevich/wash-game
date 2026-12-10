# Level 5 — the dishes (design, 2026-12-09)

Alex's idea: «уровень с посудой, чтобы у тебя была посуда, оп - подлетала тарелка на центр, ты ее моешь, крутишь - когда она чистая - она улетает на полку и тд». Mood: «На расслабление». No timer, no way to fail.

## The loop

- Six dishes, one at a time: a plate, a bowl, a mug, a saucer, a small pan, and last a big plate with a picture under the dirt.
- Each flies from the dirty pile by the sink to the dish stand in the middle of the turntable and stands upright there. Turning the table shows its front and back, with the usual controls.
- Soaped first (since 2026-12-10, `soap: 'each'`, src/soap/): the nozzle is a foam gun and the foam covers the dirt without taking it off; soaped, the dish rests a moment on the stand; then the water rinses foam and dirt off together.
- Rinsed clean (a part snaps clean at 97%, as on every level): it squeaks, chimes and sparkles, then flies to the drying rack, lands with a clink, and the next one flies in. A dish never leaves the stand soaped.
- After the sixth (Alex, 2026-12-09: «Собрать на круге»): the rack stands full for a beat, then the set gathers on the turntable, one dish after another, so the replay, the before/after line and "Save photo" cross the whole set. The big plate goes back on the stand; the plate and the bowl float to its left, the pan to its right, and the mug lands on its saucer. A glint passes over the set, then the warm chord, the replay and the end card, as on the other levels. Stars come from points, never from time.
- "Wash again": the dishes fly back to the pile from where they show, with new dirt (a new seed for the dirt rules) and fresh soap to do. The new dirt is made at once, but each dish keeps it hidden while it flies home and lets it show as it lands in the pile.

## The scene

- A kitchen counter by the same window as the other levels (`src/look/backdrop-kitchen.ts`, the `kitchen` row of the looks table): the window backdrop with its desk swapped for a tiled counter; a basin with a tap at the back left (the mug soaks in it), the dirty pile on a tea towel at the front left, soap and a sponge at the back, the drying rack at the back right. Dirty things come from the left, clean ones go to the right.
- The turntable is a round wooden board with the dish stand in its middle. Only the board, the stand and the dish on it turn, so nothing ever stands between the camera and the back of the dish.

## The dishes

- Made in code (`src/level5/`): lathe shapes from profiles; the mug's handle a torus arc, the pan's a box. One part each.
- `uv`: the painted pattern (canvas): blue flowers, stripes, dots; on the big plate a small picture as the surprise.
- `uv1`: the dirt unwrap. Front and back are each a disc (distance along the profile from the middle → radius), side by side in the part's square; a handle gets its own strip.
- Dirt in the mask's three layers, coloured per dish: R food (sauce, soup, coffee drips; one pass), G a greasy film (one pass), B dried-on bits, burnt crust, the coffee ring (two passes, running water doesn't take it).

## What the engine gets (generic, a few lines each)

- `Level.look: { base: 'wood', backdrop: 'kitchen' }`: the board and the counter come from the looks table (merged from `level-looks`).
- `Diorama.moved?(part)`: washable things that move after their dirt atlas is made. Each dish's dirt is made at a rest pose of its own, far from the others; `moved` gives the matrix from there to where the dish stands now, and `src/levels/moved.ts` takes the stream's hits back through it and bursts the sparkles where the dish stands. A dish keeps its rest pose's turn (up stays up), so the fan's strip and running water stay right.
- `Diorama.partDone?(part, restored)`: tells the level a part came clean (or was clean in a save).
- `src/levels/sequence.ts`: one object at a time — waiting, flying in, in play, clean, flying out, put away, flying back — reusable by any level with a queue of things to wash. A thing that comes clean before it reaches the stand still lands, then goes straight on.

## Later

- Done 2026-12-10: the two-stage wash from the soap lane is on for the dishes, one dish at a time (`soap: 'each'`). Open for Alex: white foam on a white plate reads as a frosted coat (`l5-27-soap-plate.png`); the soap lane's own dishes frames look the same.
- Decided (Alex, 2026-12-09): the set gathers on the board for the finale instead of standing in the rack at the right, where the before/after line showed only the basin on its "before" side. The layout (`SHOW` in `src/level5/places.ts`) was picked from three tried in frames (`l5-24-*`).

## Checks

Frames in `media/007-wash-game/dishes/`: `l5-02-swap-*` (the plate out, the bowl in), `l5-06-dish*`/`l5-07-dish*` (each dish's dirt), `l5-11-start`, `l5-12-finale-*` (the big plate to the rack, the gleam, the replay), `l5-13-spray` (a real spray sweep), `l5-14-restored` (a half-washed set back from its save), `l5-16-card`, `l5-17-again-*` ("Wash again"), `l5-24-*` (three layouts of the gathered set, dirty and clean), `l5-25-gleam-*` (the glint over it, off and at three moments), `dishes-*` (the check: `npm run check -- --level dishes --run tools/checks/dishes.mjs --shots dishes`; `dishes-soap-0…4` the plate dirty, half foamed, soaped, half rinsed, rinsed; `dishes-again-flying` the clean set leaving after "Wash again"), `l5-27-soap-plate` (dirty, soaped, rinsed side by side).
