# What makes cleaning games satisfying

Research digest, 2026-12-03. A research agent read articles, reviews and developer interviews. Quotes come from page summaries, so check the exact wording before citing any of them in a video. Items marked *unverified* had no solid source.

## Principles we take

1. **Contrast is the reward.** The PowerWash Simulator team: "nothing is more important than the contrast between the clean and dirty state". They repainted a dark grey table cream so the dirt would read better. For us: light, matte clean materials under dark grime. [80.lv](https://80.lv/articles/level-design-of-powerwash-simulator)
2. **Instant response.** The clean patch appears exactly where the stream lands, every frame.
3. **Per-part completion.** Every washable part has its own progress; finishing one plays a chime and a flash. Reviewers compare the chime to music. [80.lv](https://80.lv/articles/level-design-of-powerwash-simulator), [Wikipedia](https://en.wikipedia.org/wiki/PowerWash_Simulator)
4. **Layered dirt.** Easy dirt on top, tougher dirt (rust, moss) underneath; tougher layers need a stronger nozzle or soap. [80.lv](https://80.lv/articles/level-design-of-powerwash-simulator)
5. **Nothing but cleaning.** "Anything that would get in the way of the actual cleaning was left out." Unpacking calls the same idea subtractive design. [80.lv](https://80.lv/articles/level-design-of-powerwash-simulator), [Game Developer](https://www.gamedeveloper.com/design/unpacking-the-design-pillars-of-a-chill-puzzle-game)
6. **No fail state, no timer.** Calm by design; any challenge lives in a separate mode. [Kotaku](https://kotaku.com/powerwash-sim-devs-on-making-cleaning-fun-advanced-cro-1847319502)
7. **Help with the last 1%.** Hunting the last specks is the genre's main complaint; the sequel points players to leftover dirt near the end of a job. For us: after about 90%, highlight what is left. [GameSpot](https://gamespot.com/reviews/powerwash-simulator-review-filthy-rich/1900-6417923/), [GamingBible](https://www.gamingbible.com/features/powerwash-simulator-2-interview-473041-20251023)
8. **Water sound first.** Their sound designer recorded real pressure washers and turned them into loops; water has its own volume slider; some reviewers played podcasts instead of the music. For us: water is the star, music is optional. [Allister Brimble](http://allisterbrimble.com/portfolio/power-wash-simulator/)
9. **Gentle juice.** Scale effects to the moment and let players turn them down (Jan Willem Nijman, "The Art of Screenshake"). A calm toy wants soft effects, not loud ones.
10. **Small optional delights.** Unpacking reports that 14% of players flushed every toilet (*unverified*). For us: little reactions, like the pig wiggling its tail once it is clean.

## Pitfalls

- Tedious micro-tasks (picking items up one by one, as players complain about in Viscera Cleanup Detail): clean in strokes and areas instead.
- Dirt that is hard to read: high-contrast materials, no hidden undersides.
- Music fatigue: music stays optional.

## Why "oddly satisfying" works

There are no direct studies ([Live Science](https://www.livescience.com/62091-oddlysatisfying-videos-satisfying.html)). Popular theories: a "just right" feeling, symmetry, repetition. The most reliable hook is the before/after reveal.

## Where to get sounds

- Kenney audio packs are CC0 ([kenney.nl/support](https://kenney.nl/support)); check each pack's license file.
- Freesound with the "Creative Commons 0" filter; no CC0 pressure-washer recording found yet.
- **Decision (Alex, 2026-12-03): free sounds only, no recordings of our own.** Other free libraries to check, each under its own license: Pixabay sound effects, Mixkit, the Sonniss GDC audio bundles. Every sound gets a row in `CREDITS.md`.

## Unverified

Star thresholds, point formulas, rising-pitch combo sounds, hit-stop values and the Zeigarnik effect. Our points and stars are our own design, not borrowed from another game.
