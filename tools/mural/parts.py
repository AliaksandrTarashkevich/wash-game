"""Finds the mural's pictures and writes them as a coarse map of parts for the game.

Usage (offline, numpy and pillow from the uv cache):
  uv run --offline --no-project --with pillow --with numpy python tools/mural/parts.py <mural.png> src/level1/muralParts.json [overlay.png]

Each cell of CELL x CELL mural pixels gets the part most of its pixels belong to:
  0 Sun, 1 Balloon, 2 Clouds, 3 Sky, 4 Hills, 5 Path, 6 Bicycle (the order of PARTS in src/level1/parts.ts).
Colors find the sky/hills line, the clouds, the sun's rays and the path; the balloon, the bicycle and the sun's disc
are drawn as shapes, so their insides (ropes, spokes, the sun's face) belong to them. The optional overlay paints the
map over the mural for checking by eye.
"""

import json
import sys
from collections import deque

import numpy as np
from PIL import Image

CELL = 8
SUN, BALLOON, CLOUDS, SKY, HILLS, PATH, BIKE = range(7)
# Shapes in mural px, measured on the generated mural (1536 x 1024).
SUN_C, SUN_DISC, SUN_REACH = (947, 256), 160, 345
BALLOON_ENVELOPE = ((237, 158), (114, 104))
BALLOON_ROPES = [(178, 236), (297, 236), (282, 374), (194, 374)]
WHEELS = [((823, 854), 88), ((1092, 854), 88)]
BIKE_FRAME = [(860, 698), (936, 696), (980, 662), (1040, 660), (1066, 760), (1092, 854), (960, 908), (823, 854)]


def hsv(im):
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    mx = im.max(-1)
    mn = im.min(-1)
    d = np.maximum(mx - mn, 1e-6)
    hue = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    return hue, (mx - mn) / np.maximum(mx, 1e-6), mx


def in_polygon(xx, yy, pts):
    """Even-odd rule over a grid of points."""
    inside = np.zeros(xx.shape, bool)
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        cross = ((y1 > yy) != (y2 > yy)) & (xx < (x2 - x1) * (yy - y1) / (y2 - y1 + 1e-9) + x1)
        inside ^= cross
    return inside


def components(mask):
    """Connected components (4-neighbour) of a boolean grid: label grid and sizes."""
    lab = np.full(mask.shape, -1, int)
    sizes = []
    h, w = mask.shape
    for y0 in range(h):
        for x0 in range(w):
            if not mask[y0, x0] or lab[y0, x0] >= 0:
                continue
            k = len(sizes)
            lab[y0, x0] = k
            q = deque([(y0, x0)])
            n = 0
            while q:
                y, x = q.popleft()
                n += 1
                for yy, xx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                    if 0 <= yy < h and 0 <= xx < w and mask[yy, xx] and lab[yy, xx] < 0:
                        lab[yy, xx] = k
                        q.append((yy, xx))
            sizes.append(n)
    return lab, sizes


def fill_holes(mask, region):
    """Cells of `region` that `mask` encloses (not reachable from the grid's border without crossing mask) join it."""
    free = region & ~mask
    lab, _ = components(free | ~region)
    border = set(lab[0, :]) | set(lab[-1, :]) | set(lab[:, 0]) | set(lab[:, -1])
    out = mask.copy()
    for k in set(lab[free].ravel()) - border - {-1}:
        out |= (lab == k) & free
    return out


def main():
    src, out = sys.argv[1], sys.argv[2]
    overlay = sys.argv[3] if len(sys.argv) > 3 else None
    img = Image.open(src).convert('RGB')
    im = np.asarray(img).astype(np.float32) / 255
    H, W, _ = im.shape
    hue, sat, val = hsv(im)
    yy, xx = np.mgrid[:H, :W]

    green = (hue > 60) & (hue < 170) & (sat > 0.3)
    cream = (sat < 0.35) & (val > 0.75) & (((hue > 15) & (hue < 75)) | (sat < 0.08))
    yellow = (hue > 35) & (hue < 62) & (sat > 0.45) & (val > 0.6)
    path_color = (hue > 28) & (hue < 50) & (sat > 0.55) & (val > 0.8)

    # The line between sky and hills: per column of cells, the first run of green below the sky's lowest cloud.
    rows, cols = H // CELL, W // CELL
    cell = lambda m: m[: rows * CELL, : cols * CELL].reshape(rows, CELL, cols, CELL).mean((1, 3))
    g = cell(green)
    horizon = np.zeros(cols, int)
    for c in range(cols):
        below = [r for r in range(380 // CELL, rows - 1) if g[r, c] > 0.5 and g[r + 1, c] > 0.5]
        horizon[c] = below[0] if below else rows
    hills = np.arange(rows)[:, None] >= horizon[None, :]

    # Shapes, then colors, per cell by majority.
    sun_d = np.hypot(xx - SUN_C[0], yy - SUN_C[1])
    sun = (sun_d < SUN_DISC) | (yellow & (sun_d < SUN_REACH))
    (bx, by), (rx, ry) = BALLOON_ENVELOPE
    balloon = (((xx - bx) / rx) ** 2 + ((yy - by) / ry) ** 2 < 1) | in_polygon(xx, yy, BALLOON_ROPES)
    bike = in_polygon(xx, yy, BIKE_FRAME)
    for (cx, cy), r in WHEELS:
        bike |= np.hypot(xx - cx, yy - cy) < r

    labels = np.where(hills, HILLS, SKY)
    sky = ~hills
    clouds = (cell(cream) > 0.5) & sky
    lab, sizes = components(clouds)
    clouds = np.isin(lab, [k for k, n in enumerate(sizes) if n >= 40])
    clouds = fill_holes(clouds, sky)
    labels[clouds] = CLOUDS
    labels[(cell(sun) > 0.5) & sky] = SUN
    labels[cell(balloon) > 0.5] = BALLOON

    path = (cell(path_color) > 0.5) & hills
    lab, sizes = components(path)
    path = lab == int(np.argmax(sizes))
    path = fill_holes(path, hills)
    labels[path] = PATH
    labels[cell(bike) > 0.5] = BIKE

    data = {
        'source': 'tools/mural/parts.py',
        'cell': CELL,
        'W': W,
        'H': H,
        'legend': '0 Sun, 1 Balloon, 2 Clouds, 3 Sky, 4 Hills, 5 Path, 6 Bicycle; rows from the top',
        'rows': [''.join(str(v) for v in row) for row in labels],
    }
    with open(out, 'w') as f:
        json.dump(data, f, indent=0)
        f.write('\n')
    counts = np.bincount(labels.ravel(), minlength=7)
    print('cells per part', dict(zip(['sun', 'balloon', 'clouds', 'sky', 'hills', 'path', 'bike'], counts.tolist())))

    if overlay:
        colors = np.array(
            [[255, 200, 0], [230, 40, 40], [255, 255, 255], [40, 120, 255], [40, 200, 60], [255, 120, 0], [200, 0, 200]],
            np.float32,
        )
        up = np.repeat(np.repeat(labels, CELL, 0), CELL, 1)
        base = np.asarray(img).astype(np.float32)[: up.shape[0], : up.shape[1]]
        mixed = base * 0.45 + colors[up] * 0.55
        edge = np.zeros(up.shape, bool)
        edge[1:, :] |= up[1:, :] != up[:-1, :]
        edge[:, 1:] |= up[:, 1:] != up[:, :-1]
        mixed[edge] = 0
        Image.fromarray(mixed.astype(np.uint8)).save(overlay)


if __name__ == '__main__':
    main()
