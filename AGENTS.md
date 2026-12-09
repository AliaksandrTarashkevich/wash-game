# AGENTS.md — wash-game

A personal browser 3D toy: pressure-wash dirty objects clean, as satisfying as possible. Alex's own project; it may become a YouTube video (topic C-007 in creator-os).

## Read first

1. `README.md`
2. `docs/` — the approved design and plans (none yet on 2026-12-03).
3. The last entries of the build log: `../../creator-os/videos/007-wash-game/BUILD_LOG.md`.

## Working with Alex

- Discuss before building. Build only what the approved design covers; new features need his go.
- Russian in chat; English in code, commits and anything players see.

## Commits are the story

- Commit at every visible step, with a short message a viewer would understand.
- Tag milestones `mN-short-name`.
- After a milestone merges into `main` and is tagged, push `main` and the tag to `origin` right away (Alex, 2026-12-08). Never push work-in-progress branches; never force-push.
- After a milestone, add an event to the build log: expectation, what happened, commit or tag, footage path, Alex's own words if any.
- Screenshots and screen recordings go to `../../media/007-wash-game/`, never into Git.

## Checks

- `npm test` and `npm run build` pass before anything merges.
- `npm run check` opens every level in a headless Chrome that draws on the real GPU, silently. It fails on a level that doesn't load, any console error or failed request, and software rendering. It prints each level's load time and frame time at the top quality rung, and saves a frame per level to `../../media/007-wash-game/check/`.
  - It starts its own dev server on a free port with a fresh browser profile, so it never touches Alex's save or his server on :5212.
  - Frames run at full speed, without the hidden pane's 1–2 fps throttling or its 45-second call limit.
- Options: `--level pig,cottage`, `--size 2560x1600`, `--shots <folder>`, `--bench 0`, `--json`.
  - `--eval "<expression>"` runs in each level, with the dev-only `__game` helpers; it may `await`.
  - `--run my-check.mjs` hands a module's default export `{ page, level, shot, log }` (`page` is Playwright's) for checks with several steps.
- It takes a GPU slot itself (`../.gpu-slot-1` or `-2`, at most two WebGL checks at once) and waits while both are taken. Pass `--no-slot` only when you already hold one.
- Frame times compare only within one run: other sessions load the same GPU. For a before/after, put both variants in one `--run` script, interleave them and compare medians.
- It can't judge taste: frames that change the look still go to Alex as pairs.

## Assets and originality

- Third-party assets only under licenses that allow it: CC0 first, CC-BY with credit. Every asset gets a row in `CREDITS.md`: file, author, source URL, license.
- This is an original game in the pressure-washing genre. Learning from other games' mechanics is fine; do not copy their name, art, levels, UI or sounds (for example, PowerWash Simulator).
- No real pressure-washer brand names in the game.
