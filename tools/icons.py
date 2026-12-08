"""Cuts the game's UI icons out of the generated sheet: keys out the green, centres each icon in a square cell.

Usage (offline; the output is committed):
    uv run --no-project --with pillow --with numpy python tools/icons.py <ui-icons.png> public/ui/icons.png

The sheet is ../../media/007-wash-game/gen/A/ui-icons.png: ten icons on #00FF00, five across and two down.
Top row: full star, empty star, coin, drop, soap. Bottom row: sparkle, narrow jet, fan spray, turbo, pig face.
The output keeps that order in cells of CELL px, five across: icon i is at column i % 5, row i // 5.

How it works:
- Alpha comes from how much greener than red and blue a pixel is: the pure key is fully transparent, the icons'
  own colours (none of them green) fully opaque, and antialiased edges in between.
- Edge pixels are un-mixed from the green they were blended with, so no green fringe is left.
- Each icon is found by its bounding box inside its sheet cell, then scaled to fit its output cell with a margin.
"""
import sys

import numpy as np
from PIL import Image

COLS, ROWS = 5, 2
CELL = 128
MARGIN = 6  # px of air around each icon in its cell
# Greenness (g - max(r, b)) at which a pixel is fully opaque, and fully transparent.
SOLID, KEY = 40, 200


def key_out(rgb: np.ndarray) -> np.ndarray:
    """RGBA from an RGB image on green, with the green removed from the edges."""
    f = rgb.astype(np.float32)
    r, g, b = f[..., 0], f[..., 1], f[..., 2]
    greenness = g - np.maximum(r, b)
    a = np.clip((KEY - greenness) / (KEY - SOLID), 0.0, 1.0)
    # observed = a * colour + (1 - a) * green, so colour = (observed - (1 - a) * green) / a.
    out = f.copy()
    safe = np.maximum(a, 1e-3)
    out[..., 1] = (g - (1.0 - a) * 255.0) / safe
    out[..., 0] = r / safe
    out[..., 2] = b / safe
    out = np.clip(out, 0, 255)
    # Whatever green is left on a partly transparent edge goes.
    edge = a < 1.0
    out[..., 1] = np.where(edge, np.minimum(out[..., 1], np.maximum(out[..., 0], out[..., 2])), out[..., 1])
    return np.dstack([out, a * 255.0]).astype(np.uint8)


def main(src: str, dst: str) -> None:
    sheet = key_out(np.asarray(Image.open(src).convert('RGB')))
    h, w = sheet.shape[:2]
    out = Image.new('RGBA', (COLS * CELL, ROWS * CELL), (0, 0, 0, 0))
    for row in range(ROWS):
        for col in range(COLS):
            x0, x1 = round(col * w / COLS), round((col + 1) * w / COLS)
            y0, y1 = round(row * h / ROWS), round((row + 1) * h / ROWS)
            cell = sheet[y0:y1, x0:x1]
            ys, xs = np.nonzero(cell[..., 3] > 8)
            if len(xs) == 0:
                raise SystemExit(f'no icon in cell {row},{col}')
            icon = Image.fromarray(cell[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1])
            fit = CELL - 2 * MARGIN
            scale = fit / max(icon.width, icon.height)
            icon = icon.resize((max(1, round(icon.width * scale)), max(1, round(icon.height * scale))), Image.LANCZOS)
            out.alpha_composite(icon, (col * CELL + (CELL - icon.width) // 2, row * CELL + (CELL - icon.height) // 2))
    out.save(dst, optimize=True)
    print(f'{dst}: {out.width}x{out.height}, {COLS * ROWS} icons of {CELL} px')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2])
