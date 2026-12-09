# Credits

Every third-party asset in the game: what it is, who made it, where it came from, and its license.

| File | What | Author | Source | License |
| --- | --- | --- | --- | --- |
| `public/models/pig.glb` | The pig: a 3D mesh generated from our own image `pig.png`, cleaned up and split into washable parts by `tools/blender/models.py` | Microsoft (TRELLIS, image-to-3D model `TRELLIS-image-large`), run on the `trellis-community/TRELLIS` Hugging Face Space | [Space](https://huggingface.co/spaces/trellis-community/TRELLIS), [code](https://github.com/microsoft/TRELLIS), [model](https://huggingface.co/JeffreyXiang/TRELLIS-image-large) | MIT (the generator); generated 2026-12-03, see `docs/art/models.md` |
| `public/models/cleaner.glb` | The tiny cleaner: a 3D mesh generated from our own front and back images `cleaner.png`, `cleaner-back.png`, cleaned up by `tools/blender/models.py` | Microsoft (TRELLIS, image-to-3D model `TRELLIS-image-large`), run on the `trellis-community/TRELLIS` Hugging Face Space | [Space](https://huggingface.co/spaces/trellis-community/TRELLIS), [code](https://github.com/microsoft/TRELLIS), [model](https://huggingface.co/JeffreyXiang/TRELLIS-image-large) | MIT (the generator); generated 2026-12-03, see `docs/art/models.md` |
| `public/draco/draco_wasm_wrapper.js`, `public/draco/draco_decoder.wasm` | The Draco decoder that unpacks the compressed models (cottage, pig, cleaner), copied from three.js r187 `examples/jsm/libs/draco/gltf/` | Google (Draco) | [github.com/google/draco](https://github.com/google/draco) | Apache-2.0 |
