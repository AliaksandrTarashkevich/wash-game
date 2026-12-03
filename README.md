# wash-game

*Working title, easy to rename.*

A browser toy about washing dirty things clean with a pressure washer: a grimy wall, a muddy piggy, a small house. The point is pure satisfaction: watching the dirt peel away, hearing it go, earning points and stars.

I'm making it because I was tired and wanted something to relax with.

## Status

**m1 — first spray.** The grimy garden wall stands on its turntable. Click and a pressure-washer stream from the lower right washes the grime off wherever you point: dirt breaks off in flakes, a painted sun appears underneath, fresh-washed brick glistens and dries, water splashes and hisses, and a card in the corner shows how clean the wall is.

Run it: `npm install`, then `npm run dev` and open http://localhost:5199.

- Click to spray, click again to stop; hold the click or Space to spray only while held.
- Two fingers on the trackpad: swipe left/right to turn the table, pinch (or swipe up/down) to zoom. With a mouse: right-drag turns, the wheel zooms. Q/E turn, W/S tilt.

Known gap: from the front, the wall gets stuck at about 91%. The rest hides behind the bench slats and the lamp post; turning and tilting the table gets you to about 96%. m2 fixes this: leftover dirt starts to glow from 90%, and each part snaps clean at the end.

Next: m2, the satisfying wall (three dirt layers, chimes, points, nozzles, the end of the level). The design and the plans are in `docs/`.

## How this repo works

- Every visible step is a commit, and milestones get a tag (`m0-idea`, `m1-...`). The history is the story of the build.
- Third-party models, textures and sounds are listed in [CREDITS.md](CREDITS.md) with author, source and license.
- Notes for AI assistants working here: [AGENTS.md](AGENTS.md).
