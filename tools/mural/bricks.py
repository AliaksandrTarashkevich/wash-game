"""Finds the brick courses and joints painted into the mural, so the 3D bricks can be laid to match them.

Usage (offline; the output is committed):
    python3 tools/mural/bricks.py <mural.png> src/level1/muralBricks.json

Needs numpy and ffmpeg (ffmpeg decodes the PNG). The mural is ../../media/007-wash-game/gen/A/mural.png.

How it works:
- Mortar lines are thin dark lines in the paint. A second difference across them responds to a thin dark line
  and ignores broad shading. Courses: the row profile repeats every ~59.5 px; each bound is refined locally.
- Joints: per course, the column profile has peaks at the painted joints, but also at the edges of the pictures
  (balloon stripes, sun rays, the bicycle). Dynamic programming picks the joints with the strongest response
  under a prior on brick length, and keeps them away from the joints of the course above (bricks are staggered).
"""
import json
import subprocess
import sys

import numpy as np

LMIN, LMAX = 90, 215  # brick length (joint to joint) in mural px
TYPICAL = 145
EDGE_MIN = 24  # shortest cut brick at either end of a course
STAGGER = 16  # joints of neighbouring courses keep at least this far apart (px)


def load_gray(path: str) -> np.ndarray:
    probe = subprocess.check_output(
        ['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', path]
    )
    s = json.loads(probe)['streams'][0]
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', path, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
    rgb = np.frombuffer(raw, np.uint8).reshape(s['height'], s['width'], 3).astype(np.float32) / 255.0
    return rgb.mean(axis=2)


def course_bounds(g: np.ndarray) -> list[int]:
    h = g.shape[0]
    lap = np.zeros_like(g)
    lap[1:-1, :] = g[2:, :] + g[:-2, :] - 2 * g[1:-1, :]
    prof = np.clip(lap, 0, None).mean(axis=1)
    prof = np.convolve(prof, np.ones(5) / 5, mode='same')
    base = prof - np.convolve(prof, np.ones(41) / 41, mode='same')
    best = None
    for per in np.arange(55.0, 65.0, 0.05):
        for ph in np.arange(0.0, per, 0.5):
            idx = np.round(np.arange(ph, h - 2, per)).astype(int)
            score = base[idx].mean()
            if best is None or score > best[0]:
                best = (score, per, ph)
    _, per, ph = best
    bounds = []
    y = ph
    while y < h:
        lo, hi = int(max(0, y - 7)), int(min(h, y + 8))
        bounds.append(lo + int(np.argmax(prof[lo:hi])))
        y += per
    return bounds


def joint_profile(g: np.ndarray, y0: int, y1: int) -> np.ndarray:
    m0, m1 = int(y0 + (y1 - y0) * 0.25), int(y0 + (y1 - y0) * 0.75)
    lap = np.zeros((m1 - m0, g.shape[1]), np.float32)
    band = g[m0:m1, :]
    lap[:, 1:-1] = band[:, 2:] + band[:, :-2] - 2 * band[:, 1:-1]
    prof = np.clip(lap, 0, None).mean(axis=0)
    prof = np.convolve(prof, np.ones(5) / 5, mode='same')
    prof = prof - np.convolve(prof, np.ones(81) / 81, mode='same')
    return prof / (np.abs(prof).max() + 1e-9)


def best_joints(p: np.ndarray, avoid: list[int]) -> list[int]:
    w = len(p)
    gain = p.copy()
    for a in avoid:
        gain[max(0, a - STAGGER):min(w, a + STAGGER + 1)] -= 2.0
    neg = -1e9
    best = np.full(w, neg)
    prev = np.full(w, -1, dtype=int)
    for x in range(EDGE_MIN, LMAX + 1):
        best[x] = gain[x]
    for x in range(LMIN, w - EDGE_MIN):
        lo, hi = max(0, x - LMAX), x - LMIN
        if hi < lo:
            continue
        cand = best[lo:hi + 1] - 0.15 * np.abs((x - np.arange(lo, hi + 1)) - TYPICAL) / TYPICAL
        k = int(np.argmax(cand))
        if cand[k] <= neg / 2:
            continue
        v = cand[k] + gain[x]
        if v > best[x]:
            best[x] = v
            prev[x] = lo + k
    last = max(range(w - LMAX, w - EDGE_MIN + 1), key=lambda x: best[x])
    joints = []
    x = last
    while x >= 0:
        joints.append(x)
        x = prev[x]
    return sorted(joints)


def main() -> None:
    src, out = sys.argv[1], sys.argv[2]
    g = load_gray(src)
    h, w = g.shape
    bounds = course_bounds(g)
    rows = []
    above: list[int] = []
    for i in range(len(bounds) - 1):
        joints = best_joints(joint_profile(g, bounds[i], bounds[i + 1]), above)
        rows.append({'joints': [int(j) for j in joints]})
        above = joints
    with open(out, 'w') as f:
        json.dump({'W': w, 'H': h, 'bounds': [int(b) for b in bounds], 'rows': rows}, f, indent=1)
    print(f'{len(bounds) - 1} courses, bounds {bounds}')
    for i, r in enumerate(rows):
        lens = np.diff([0] + r['joints'] + [w])
        print(f'course {i:2d}: {len(r["joints"])} joints, lengths {lens.min()}..{lens.max()}')


if __name__ == '__main__':
    main()
