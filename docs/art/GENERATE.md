# Art brief for an image-generating assistant — wash-game

You are generating art for **wash-game**, a calm browser 3D toy where you wash dirty things clean with a pressure washer. Each level is a small diorama on a round wooden turntable. Small objects are washed on the turntable (you rotate it); big ones you walk around as a tiny cleaner, seen from above and behind. We are comparing two looks:

- **Look A — cozy miniature:** a photo of a real handmade miniature.
- **Look D — painted storybook:** a page from a children's picture book.

Levels: 1 — a brick garden wall with a mural hidden under the dirt (turntable); 2 — a muddy pig (turntable); 3 — a cottage with a garden (walking).

## Where files go

Save every image into the inbox folder `~/Developer/AI-Studio/creator-os/generated_images/wash-game/` (create it if missing), under its inbox name from the table: the target folder and file joined by dashes, for example `gen-D-brick.png`. Claude then moves each file to its final place in the game's media folder, `~/Developer/AI-Studio/media/007-wash-game/`. Do not edit any other files.

| Batch | Status | Final place | Inbox names |
| --- | --- | --- | --- |
| 1 — concept frames | done, 2026-12-03 | `concepts/` | — |
| 2 — level 1 art, look A | go | `gen/A/` | `gen-A-mural.png`, `gen-A-ui-icons.png`, `gen-A-brick.png`, `gen-A-grime.png`, `gen-A-moss.png`, `gen-A-mud.png` |
| 2 — level 1 art, look D | go | `gen/D/` | `gen-D-mural.png`, `gen-D-ui-icons.png`, `gen-D-brick.png`, `gen-D-wood.png`, `gen-D-grime.png`, `gen-D-mud.png`, `gen-D-moss.png`, `gen-D-grass.png` |
| 3 — model sheets | go | `models/` | `models-pig.png`, `models-cleaner.png`, optional `models-cleaner-back.png` |

Keep `GEN_LOG.md` in the inbox too: one line per file with date, inbox name, prompt number and a short note (for example, "second try: the first one had letters on the wall").

The reference images the prompts ask you to attach are in `~/Developer/AI-Studio/media/007-wash-game/concepts/`.

## Order

Batch 1 is done. Alex gave the go for batches 2 and 3 on 2026-12-03: run batch 2, then batch 3, without stopping in between. Attach the reference image named for each prompt.

## Rules for every image

- Exactly one image per file, at the size given: concept frames and murals 3:2 landscape (1536×1024), textures and icon sheets 1:1 (1024×1024).
- No text, letters, numbers, logos, signatures, watermarks, UI or frames.
- Original designs only: do not imitate any existing game, film, studio or brand.
- Keep these the same in every image:
  - **Turntable:** a round wooden display turntable with a lighter wooden rim.
  - **Pig:** small and chubby, round body, short legs, small floppy ears, a curly tail, a friendly face.
  - **Cleaner:** a tiny figure in blue overalls, a yellow cap and rubber boots, holding a pressure washer with a short wand.
  - **Dirt:** dark-brown wet mud, grey-brown grime, green moss. Clean surfaces are light and bright, so the contrast reads at a glance.
- Before saving, check: no letters anywhere, the pig and the cleaner match the descriptions, clean areas are clearly brighter than dirty ones. Regenerate if not.

## Batch 1 — concept frames

### 1. `concepts/wall-A.png`

```text
Wide landscape image (3:2). A cinematic 3D render that feels like a photo of a real handmade miniature diorama.

Subject: a short section of an old brick garden wall stands on a round wooden display turntable with a lighter wooden rim, with a little wooden bench and a small street lamp beside it. The whole wall is covered in grey-brown grime, soot streaks and patches of green moss. A high-pressure water jet enters from the right edge of the frame and cuts one clean, wet stripe across the wall, revealing a bright, cheerful painted mural underneath: a smiling sun over green hills. Fine spray, droplets catching the light, a small puddle at the foot of the wall.

Look: toy-like proportions, soft vinyl and clay materials, warm golden-hour light from the left, soft shadows, a plain cream-to-peach gradient background with nothing else in it.

Camera: three-quarter view from slightly above. Strong tilt-shift depth of field: the wall is sharp, the front edge of the platform and the background melt into soft blur.

Mood: calm, cozy, satisfying, premium. No text, no letters, no logos, no UI.
```

### 2. `concepts/wall-D.png`

```text
Wide landscape image (3:2). A painted illustration like a page from a children's picture book: a storybook painting, not a 3D render.

Subject: a short section of an old brick garden wall on a round wooden platform with a lighter wooden rim, with a little wooden bench and a small street lamp beside it. The wall is covered in grey-brown grime and green moss, laid on with heavy gouache strokes. A jet of water enters from the right edge of the frame and paints one clean stripe across the wall, revealing a bright, cheerful mural underneath: a smiling sun over green hills. Splashes and droplets as soft white highlights, a small puddle at the foot of the wall.

Look: hand-painted with visible soft brush strokes and paper grain, a warm watercolor and gouache palette (peach, cream, sage green, rosy pink), gentle late-afternoon light, soft edges, plenty of air around the platform on a softly painted warm background.

Camera: three-quarter view from slightly above, framed like a toy on a table.

Mood: calm, cozy, a little magical. No text, no letters, no logos, no UI.
```

### 3. `concepts/pig-A.png`

```text
Wide landscape image (3:2). A cinematic 3D render that feels like a photo of a real collectible figurine.

Subject: a small chubby pig with a round body, short legs, small floppy ears and a curly tail stands on a round wooden display turntable with a lighter wooden rim. Its body is half covered in thick, wet, dark-brown mud with drips and splatters. A high-pressure water jet enters from the right edge of the frame and cuts one clean, glossy pink stripe across the pig's back, revealing bright clean skin. The pig looks happy and relieved.

Details: fine water spray and tiny droplets catching the light, a soft mist, a small puddle on the platform, a few grass tufts, a tiny wooden fence piece and a little tin bucket.

Look: toy-like proportions, soft vinyl and clay materials, a subtle warm glow through the pig's ears, warm golden-hour light from the left, soft shadows, a plain cream-to-peach gradient background with nothing else in it.

Camera: three-quarter view from slightly above. Strong tilt-shift depth of field: the pig is sharp, the front edge of the platform and the background melt into soft blur.

Mood: calm, satisfying, premium. No text, no letters, no logos, no UI.
```

### 4. `concepts/pig-D.png`

```text
Wide landscape image (3:2). A painted illustration like a page from a children's picture book: a storybook painting, not a 3D render.

Subject: a small chubby pig with a round body, short legs, small floppy ears and a curly tail stands on a round wooden platform with a lighter wooden rim. Its body is half covered in thick, wet, brown mud laid on with heavy gouache strokes. A jet of water enters from the right edge of the frame and paints one clean, glowing pink stripe across the pig's back. The pig looks happy and relieved.

Details: splashes and droplets as soft white highlights, a little puddle, a few grass tufts, a tiny wooden fence piece and a tin bucket.

Look: hand-painted with visible soft brush strokes and paper grain, a warm watercolor and gouache palette (peach, cream, sage green, rosy pink), gentle late-afternoon light, soft edges, plenty of air around the platform on a softly painted warm background.

Camera: three-quarter view from slightly above, framed like a toy on a table.

Mood: calm, cozy, a little magical. No text, no letters, no logos, no UI.
```

### 5. `concepts/cottage-A.png`

```text
Wide landscape image (3:2). A cinematic 3D render that feels like a photo of a real handmade miniature diorama.

Subject: a small cottage with a garden stands on a large round wooden display turntable with a lighter wooden rim. Its walls, roof and garden path are covered in grime, moss and dark streaks. A tiny cleaner figurine in blue overalls, a yellow cap and rubber boots stands on the path, seen from behind, holding a pressure washer with a short wand; its water jet cuts one bright, clean stripe across the cottage wall, revealing fresh paint, with a wet glossy sheen where it is already clean.

Details: spray, droplets, a puddle on the path, flower pots, a little mailbox.

Look: toy-like proportions, soft vinyl and clay materials, warm golden-hour light, soft shadows, a plain cream-to-peach gradient background.

Camera: from above and slightly behind the figurine, like a third-person game camera. Strong tilt-shift depth of field.

Mood: calm, satisfying, premium. No text, no letters, no logos, no UI.
```

### 6. `concepts/cottage-D.png`

```text
Wide landscape image (3:2). A painted illustration like a page from a children's picture book: a storybook painting, not a 3D render.

Subject: a small cottage with a garden on a large round wooden platform with a lighter wooden rim. Its walls, roof and garden path are covered in grime, moss and dark streaks painted with heavy gouache strokes. A tiny cleaner in blue overalls, a yellow cap and rubber boots stands on the path, seen from behind, holding a pressure washer with a short wand; its water jet paints one bright, clean stripe across the cottage wall, revealing fresh paint.

Details: splashes as soft white highlights, a puddle on the path, flower pots, a little mailbox.

Look: hand-painted with visible soft brush strokes and paper grain, a warm watercolor and gouache palette (peach, cream, sage green, rosy pink), gentle late-afternoon light, soft edges, a softly painted warm background.

Camera: from above and slightly behind the cleaner, like a third-person game camera.

Mood: calm, cozy, a little magical. No text, no letters, no logos, no UI.
```

### 7. `concepts/shelf-A.png` (optional)

```text
Wide landscape image (3:2). A cinematic 3D render that feels like a photo of real handmade miniatures.

Subject: a cozy wooden wall shelf holding three finished dioramas on round wooden turntables with lighter wooden rims, all spotless and gleaming after a wash: a short brick wall with a bright mural of a smiling sun over green hills, a happy clean pink pig, and a little cottage with a garden. A few soft sparkles in the air. A small blank brass plaque under each diorama.

Look: toy-like proportions, soft vinyl and clay materials, warm evening lamp light, soft shadows, a softly blurred cozy room behind.

Camera: straight on, slightly below eye level, shallow depth of field.

Mood: proud, calm, cozy. No text, no letters, no logos, no UI.
```

## Batch 2 — level 1 art (go: Alex, 2026-12-03)

Attach the matching concept frame as the style reference: `concepts/wall-A.png` for files in `gen/A/`, `concepts/wall-D.png` for files in `gen/D/`.

### 8. `gen/A/mural.png` and `gen/D/mural.png`

```text
Wide landscape image (3:2), seen straight on and filling the whole frame: a cheerful mural painted on a brick wall. A big smiling sun over green rolling hills, a hot-air balloon, and a winding road with a small red bicycle. Bright, saturated colors; the bricks and mortar show slightly through the paint. Flat front view, evenly lit, no shadows, no perspective, no text, no letters, no signature.

Keep the idea and colors of the mural glimpsed in the attached reference image.
```

Add one line for the look:

- A: `Painted with bright, clean wall paint and crisp shapes, like a mural on a miniature scale model.`
- D: `Hand-painted in gouache and watercolor with visible brush strokes and paper grain, warm storybook palette.`

### 9. `gen/A/ui-icons.png` and `gen/D/ui-icons.png`

```text
Square image (1:1). A sheet of ten game icons on a flat, pure green background (#00FF00), in two rows of five, with generous empty space around each icon; nothing touches the edges or another icon. No green inside the icons. No text, no numbers, no drop shadows on the background.

Top row, left to right: a full gold star; an empty star outline; a gold coin; a water drop; a light-blue soap bottle with bubbles.
Bottom row, left to right: a sparkle; a nozzle tip with a narrow jet; a nozzle tip with a wide fan spray; a spinning turbo nozzle; a small happy pig face.

Every icon must read clearly at 48 pixels: simple shapes, soft and friendly. Take colors and material feel from the attached reference image.
```

Add one line for the look:

- A: `Glossy soft 3D toy icons, like small vinyl figurines, warm light.`
- D: `Hand-painted icons in gouache with a soft dark outline.`

### 10–15. Painted textures, look D only: `gen/D/brick.png`, `wood.png`, `grime.png`, `mud.png`, `moss.png`, `grass.png`

One prompt per file: the shared text below, with the file's subject filled in.

```text
Seamless tileable texture, square (1:1). Viewed straight on, flat and evenly lit: no shadows, no highlights, no perspective, no vignette, nothing lying on top, no text. The pattern must continue across the left/right and top/bottom edges.

Subject: {SUBJECT}

Style: hand-painted in gouache and watercolor, visible soft brush strokes and fine paper grain, warm storybook palette. Match the colors and brushwork of the attached reference image.
```

| File | {SUBJECT} |
| --- | --- |
| `brick.png` | a brick wall: warm terracotta and soft red bricks with cream mortar, slightly irregular hand-laid rows, clean, no dirt |
| `wood.png` | wooden planks seen from above, warm honey-colored wood with gentle grain, clean |
| `grime.png` | a layer of grey-brown grime and soot covering the whole surface, uneven, with darker streaks and blotches |
| `mud.png` | thick, wet, dark-brown mud covering the whole surface, with glossy wet spots, small clumps and drips |
| `moss.png` | soft green moss and pale lichen covering the whole surface, fuzzy and uneven |
| `grass.png` | short lawn grass seen from above, fresh green with gentle variation, a few tiny clover leaves |

### 19–22. Tileable textures, look A: `gen/A/brick.png`, `grime.png`, `moss.png`, `mud.png`

The same idea as the D textures, in the miniature look. Attach `concepts/wall-A.png`.

```text
Seamless tileable texture, square (1:1). Viewed straight on, flat and evenly lit: no shadows, no highlights, no perspective, no vignette, nothing lying on top, no text. The pattern must continue across the left/right and top/bottom edges.

Subject: {SUBJECT}

Style: the surface of a handmade miniature model, like the attached reference photo: chunky, slightly irregular shapes, soft color, crisp small details, no photo noise. Match its colors.
```

| File | {SUBJECT} |
| --- | --- |
| `brick.png` | old garden bricks: warm terracotta and brick red, some darker and some lighter, chipped corners and edges, cream mortar, slightly irregular rows, clean |
| `grime.png` | a layer of dark brown-grey grime and soot covering the whole surface, with streaks running downward and darker blotches |
| `moss.png` | thick dark-green moss with yellow-green tips and pale lichen spots, covering the whole surface, fuzzy and clumpy |
| `mud.png` | thick, wet, dark-brown mud covering the whole surface, with glossy wet spots, small clumps and drips |

## Batch 3 — model sheets for 3D (go: Alex, 2026-12-03)

These images are turned into 3D models by an image-to-3D tool, so they follow its rules: one object, transparent background, even light, nothing else in the frame. Save them as PNG with real transparency. If your tool cannot make a transparent background, use pure white (#FFFFFF) and say so.

### 16. `models/pig.png` — reference: `concepts/pig-A.png`

```text
Square image (1:1) with a transparent background. A single clean cartoon pig, the same design as in the attached reference: small and chubby, round body, short legs, small floppy ears, a curly tail, a friendly face with a soft closed-mouth smile. Completely clean pink skin, no mud, no water.

Pose: standing in a neutral pose, three-quarter front view, all four legs clearly visible and slightly apart, the tail visible.

Framing: centered, filling about 85% of the frame, nothing else in the image: no ground, no platform, no shadow, no props.

Light: soft, even, shadowless light from the front; no cast shadows, no strong highlights, no depth of field, no blur.

Look: a 3D render of a soft vinyl collectible figurine. No text, no letters, no logos.
```

### 17. `models/cleaner.png` — reference: `concepts/cottage-A.png`

```text
Square image (1:1) with a transparent background. A single tiny cleaner figurine, the same design as in the attached reference: a small, friendly person in blue denim overalls over a cream T-shirt, a yellow cap, yellow rubber boots, short brown hair, a simple cute face.

Pose: standing straight, front view, A-pose: arms held slightly away from the body, hands open and empty, no tools, legs slightly apart.

Framing: centered, the whole body from cap to boots filling about 85% of the frame, nothing else in the image: no ground, no shadow, no props.

Light: soft, even, shadowless light from the front; no cast shadows, no strong highlights, no depth of field, no blur.

Look: a 3D render of a soft vinyl collectible figurine. No text, no letters, no logos.
```

### 18. `models/cleaner-back.png` (optional) — reference: `models/cleaner.png`

```text
The same figurine as in the attached image, in exactly the same A-pose, seen straight from behind. Same proportions, colors and materials. Square image (1:1) with a transparent background, centered, filling about 85% of the frame, soft even shadowless light, nothing else in the image. No text, no letters, no logos.
```

## Not for you

- Look A textures come from free CC0 libraries; the game's builder downloads them.
- The builder turns the batch 3 images into 3D models; everything else (the wall, the cottage, props) is modeled in Blender.
- Sounds come from free libraries.
- Painted textures for the pig and the cottage come later, once their 3D models exist.

## When you are done

Tell Alex which files you saved in the inbox, which ones needed retries and why, and anything you could not make well. Do not touch any other files, including the build log.
