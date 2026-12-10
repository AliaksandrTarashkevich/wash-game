# wash-game

*Working title, easy to rename.*

A browser toy about washing dirty things clean with a pressure washer: a grimy wall, a muddy piggy, a small house. The point is pure satisfaction: watching the dirt peel away, hearing it go, earning points and stars.

I'm making it because I was tired and wanted something to relax with.

## Status

**m2.5 — sharp, in the garden, easy on the laptop.** After two plays of m2: the wall stays crisp, even while the table turns. When frames run slow, the game drops effects before pixels, and only the near edge of the table goes soft, like a tilt-shift photo. The diorama now stands on a round piece of garden, lawn on top and the soil cut like a cake on the side, with pebbles and roots, on an oak desk by a window. When nothing on screen moves, the game stops drawing until you touch it, so the laptop gets a rest. It runs at 30 frames a second; F switches to 60 and back, and the game remembers.

**m2 — the satisfying wall.** Level 1 is whole. The garden wall on its turntable wears three kinds of dirt: mud and grime come off in one pass, moss holds on for two. Two nozzles: a narrow 0° jet and the 25° fan, which sprays an upright strip 25 cm tall, so each pass scrapes off a layer and you see it fly. Under the dirt is a painted mural: the sun, a hot-air balloon, clouds, hills, a path and a bicycle. The mural, the wall top, the back, both pillars, the bench and the lamp post are 13 parts, and each one chimes and sparkles when it's clean. Washing without stopping builds a combo for more points. From 90% the leftover dirt glows pink, so the last bits are easy to find, and a part that is nearly clean snaps clean: no hunting the last speck. At 100% the lamp comes on, a five-second timelapse replays the wash, a line shows before and after, and the card gives one to three stars. Close the tab halfway and the dirt is where you left it. The water sounds like a soft, low wash; it crackles only while dirt is coming off, a few drops fall after a longer spray, and a warm chord rings at the end. Every sound is made in code.

Run it: `npm install`, then `npm run dev` and open http://localhost:5199.

- Click to spray, click again to stop; hold the click or Space to spray only while held.
- 1 and 2 switch the nozzle; G turns the glow on or off; M mutes the water (the chimes stay); F switches between 30 and 60 frames a second. B changes the world round the table: a desk by a window, a garden table or over the clouds, and each level keeps the one picked last. `?mute` keeps the game silent, for checks run in a browser nobody listens to. `?water=patter` in the address tries a second kind of wash, with soft drops drumming in it.
- To compare how fast the dirt comes off, add knobs to the address, e.g. `?strip=0.3&grime=1&moss=2&mud=0.8&swipe=4` (the defaults): the fan's strip in meters, the passes each kind of dirt takes, and the speed in m/s up to which a sweep counts in full (at twice that it counts for nothing).
- Two fingers on the trackpad: swipe left/right to turn the table, up/down to tilt it (down to look from above), pinch to zoom. With a mouse: right-drag turns, the wheel zooms. Q/E turn, W/S tilt.
- Hints come once each, at the moment they help: how to spray, turn, tilt and zoom, that V switches the water and 2 the wide fan, how to walk in the cottage, and to click a model on the shelf. Someone who finds a trick alone never gets its hint. `?hints=reset` shows them all again, `?hints=off` none.
- A level can wash in two stages: first the nozzle lays white foam until every part is soaped, then a chime, and the water rinses foam and dirt off together. A small badge under the parts list shows the step. Or each part in turn (`soap: 'each'`): a part is soaped, pauses, is rinsed, and only then counts as done, while the rest wait; the nozzle becomes what the part it lands on needs. `?soap` tries the level's own way on any level, `?soap=all` and `?soap=each` pick one, each with a save of its own.

Next: m3, the painted look as a preset on level 1, side by side with this one. The design and the plans are in `docs/`.

## How this repo works

- Every visible step is a commit, and milestones get a tag (`m0-idea`, `m1-...`). The history is the story of the build.
- Third-party models, textures and sounds are listed in [CREDITS.md](CREDITS.md) with author, source and license.
- Notes for AI assistants working here: [AGENTS.md](AGENTS.md).
