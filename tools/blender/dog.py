"""Biscuit, the muddy puppy of level 4: the generated mesh cleaned up in Blender 5.3, with a collar and a
bone-shaped name tag built here.

Run from the repository root:

    blender --background --python tools/blender/dog.py -- [options]

The options are those of models.py, whose helpers this script uses:

    --raw PATH     the generated GLB to start from (default <media>/models/raw/dog.glb)
    --inspect      only place the raw mesh and draw it from three sides on a 5 cm grid, to set DOG_RULES
    --parts-only   stop after splitting into parts and render them in colours, to tune DOG_RULES quickly
    --no-render    skip the turntable renders
    --no-export    do not write public/models/dog.glb
    --fast         small, quick renders
    --blend PATH   also save the finished scene as a .blend file, for inspection

Input (outside Git): the GLB TRELLIS returned, <media>/007-wash-game/models/raw/dog.glb (see NOTES.md there).
Output:

    public/models/dog.glb                               Draco-compressed, WebP textures
    <media>/007-wash-game/models/dog-turntable.png      eight views on the turntable
    <media>/007-wash-game/models/dog-parts.png          every washable part in its own colour

Conventions as in models.py and docs/art/models.md: metres, Z up, the dog faces -Y, its origin on the
ground under its paws; every washable part is a mesh ``wash:<part>`` with a second UV layer ``UV2`` and its
ambient occlusion baked into it.
"""

import os
import sys
from collections import Counter
from math import atan2, cos, pi, radians, sin

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.dont_write_bytecode = True   # no __pycache__ beside the scripts
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import models as M  # noqa: E402  (the shared pipeline: import, clean, bake, split, export, render)

log = M.log

# ---------------------------------------------------------------------------
# What the dog becomes
# ---------------------------------------------------------------------------

# Part key -> label for the game UI. Order = order in the file. The ears stay with the head: TRELLIS fused
# them to it, as with the pig. The collar and the tag are built here, not generated.
DOG_PARTS = {
    'head': 'Head',
    'chest': 'Chest',
    'back': 'Back',
    'belly': 'Belly',
    'front_legs': 'Front legs',
    'hind_legs': 'Hind legs',
    'tail': 'Tail',
    'collar': 'Collar',
    'tag': 'Name tag',
}

SPEC = dict(
    raw='dog.glb',
    turn=(0.0, 0.0, 0.0),   # TRELLIS returned it upright, facing -Y
    fit=('height', 0.92),   # paws to tail tip, metres: as tall as the pig, so the camera frames it alike
    tris=26000,
    color_px=2048,
    roughness=0.72,         # fur, not skin: duller than the pig's 0.55
    parts=DOG_PARTS,
    ao_distance=0.2,
    on_table=True,
)

# The one flaw of the chosen roll: TRELLIS made the chin a pouch hanging 7 cm under the open mouth, 8 cm wide, with
# upright sides (211 vertices, raw coordinates: its box is about 1 m long). Cut off, it took the lower lip with it
# and the mouth looked cut (Alex: «ей там рот не обрезало»); squashed flat, it became a puck. So it is pulled up to
# `keep` of its height and narrowed towards its bottom by `taper`, into the small round chin of the picture, in the
# raw mesh itself, so its colours come along. `ease`: metres over which the squash sets in below the lip.
CHIN_POUCH = dict(x=(-0.05, 0.05), y=(-1.0, -0.42), top=0.088, keep=0.45, ease=0.006, taper=0.35)

M.PIECES = {'front_legs': 2, 'hind_legs': 2}

# Part boundaries in metres, in the placed dog (0.92 m tall, nose towards -Y, paws at z = 0). Measured on
# the TRELLIS mesh of 2026-12-09 with --inspect (5 cm grid); see docs/art/models.md.
DOG_RULES = dict(
    neck_top=(-0.11, 0.63),      # (y, z): the head is in front of the slanted plane through these two points,
    neck_bottom=(-0.42, 0.50),   # from behind the ears down to the dip of the throat under the chin, above the
                                 # tuft of the chest (y -0.45 at z 0.43) the tag rests on. The collar sits on it.
    chin_z=0.42,                 # the head is above this...
    head_y=-0.02,                # ...and in front of this (the plane would reach the tail)
    chest_y=-0.14,               # in front of this and behind the neck: chest
    belly_z=0.30,                # below: belly
    leg_r=0.105,                 # leg columns around the legs (found at knee height)...
    leg_top=0.24,                # ...up to where they meet the body
    tail_from=(0.18, 0.68),      # (y, z): the tail is above the line through these two points...
    tail_to=(0.42, 0.50),
    tail_y=0.16,                 # ...behind this...
    tail_x=0.14,                 # ...and within this of the middle
)

# The collar: a band on the neck plane, sized from the neck's own outline (metres).
COLLAR = dict(
    width=0.045,       # along the neck
    proud=0.013,       # how far it stands out of the fur
    sink=0.012,        # how deep it sinks into it
    smooth=6.0,        # the outline is smoothed over this many of the segments (a Gaussian's sigma)
    segments=96,
    profile=12,
    repeats=12,        # times the stitched texture repeats round the neck
    colour='#c8323c',
    stitch='#f3d9c9',
)

# The fur round the collar, pressed under it as a real collar flattens a puppy's coat. Heights are measured from the
# neck's smoothed outline, the collar's own: inside the band, fur goes `margin` under its outer face; past its edges
# the allowed height rises `rise` metres per metre, and the pressing fades out from `full` to `zone` past them. `soft`
# lays the fur against that limit smoothly, so a pressed tuft stays above the fur it lies on. A piece of fur standing
# more than `ear` out of the outline is an ear (or the tail, which the neck's plane meets far behind): left alone.
PRESS = dict(margin=0.003, rise=1.0, full=0.012, zone=0.022, ear=0.075, soft=0.002)

# The bone-shaped name tag hanging from it, and the name on it (metres; the tag's own x along it, y up).
TAG = dict(
    length=0.135,      # lobe tip to lobe tip
    lobe_r=0.0185,
    lobe_y=0.015,      # the lobes' centres above and below the middle
    shaft_h=0.015,     # half the shaft's height
    blend=0.004,       # the concave corners are rounded this much
    thick=0.008,
    text='BISCUIT',
    cap=0.013,         # cap height of the letters
    silver='#cfd5dc',
    ink='#3a4048',
    shine='#f4f7fa',
    ring_r=0.011,      # the ring it hangs from
    ring_wire=0.0022,
    clearance=0.003,   # from the fur it rests on
    texture=(1024, 512),
)


# ---------------------------------------------------------------------------
# 1. The raw mesh, its chin squashed up
# ---------------------------------------------------------------------------

def squash_chin(raw):
    """Pull the pouch under the mouth up into a small round chin (raw coordinates: call before place). Returns how
    many vertices moved."""
    me = raw.data
    co = M.coords(me)
    b = CHIN_POUCH
    inside = ((co[:, 0] > b['x'][0]) & (co[:, 0] < b['x'][1]) & (co[:, 1] > b['y'][0]) & (co[:, 1] < b['y'][1])
              & (co[:, 2] < b['top']))
    d = b['top'] - co[inside, 2]
    k, e = b['keep'], b['ease']
    # Slope 1 at the lip, `keep` further down: smooth, no crease.
    co[inside, 2] = b['top'] - (k * d + (1 - k) * e * (1 - np.exp(-d / e)))
    mid = co[inside, :2].mean(0)
    narrow = 1 - b['taper'] * smoothstep(0, d.max(), d)
    co[inside, :2] = mid + (co[inside, :2] - mid) * narrow[:, None]
    me.vertices.foreach_set('co', co.ravel())
    me.update()
    return int(inside.sum())


# ---------------------------------------------------------------------------
# 2. Inspection: the placed dog on a 5 cm grid
# ---------------------------------------------------------------------------

GRID_VIEWS = {  # camera direction, (horizontal axis, sign), (vertical axis, sign)
    'left': ((1, 0, 0), (1, 1), (2, 1)),   # image right = +y
    'front': ((0, -1, 0), (0, 1), (2, 1)),
    'top': ((0, 0, 1), (0, 1), (1, 1)),
}


def grid_views(obs, out):
    """Orthographic views with a line every 5 cm (red every 10 cm, green through zero), to read coordinates off."""
    scene = bpy.context.scene
    co = np.concatenate([np.array([o.matrix_world @ v.co for v in o.data.vertices]) for o in obs])
    lo, hi = co.min(0), co.max(0)
    centre = (lo + hi) / 2
    span = float(max(hi - lo)) * 1.1
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.view_settings.view_transform = 'Standard'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'TEXTURE'
    cam = M.link(bpy.data.objects.new('grid', bpy.data.cameras.new('grid')))
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = span
    scene.camera = cam
    paths = []
    for name, (d, hax, vax) in GRID_VIEWS.items():
        c = Vector(centre.tolist())
        cam.location = c + Vector(d) * 3
        cam.rotation_euler = (0, 0, 0) if name == 'top' else (c - cam.location).to_track_quat('-Z', 'Y').to_euler()
        p = os.path.join(out, f'grid-{name}.png')
        M.render(p, 900)
        img = bpy.data.images.load(p)
        w, h = img.size
        pix = np.empty(w * h * 4, np.float32)
        img.pixels.foreach_get(pix)
        pix = pix.reshape(h, w, 4)
        for axis, sign, size, along in ((hax[0], hax[1], w, 1), (vax[0], vax[1], h, 0)):
            for k in range(-40, 41):
                val = k * 0.05
                at = int(round((sign * (val - centre[axis]) / span + 0.5) * size))
                if not 0 <= at < size:
                    continue
                colour = np.array([0, 0.8, 0]) if k == 0 else np.array([1, 0, 0]) if k % 2 == 0 else np.array([0, 0.5, 1])
                sl = (slice(None), at) if along else (at, slice(None))
                pix[sl + (slice(0, 3),)] = pix[sl + (slice(0, 3),)] * 0.45 + colour * 0.55
        img.pixels.foreach_set(pix.ravel())
        img.save()
        paths.append(p)
        log(f'grid {name}: horizontal {"xyz"[hax[0]]} (sign {hax[1]}), vertical {"xyz"[vax[0]]}; '
            f'centre {np.round(centre, 3)}, span {span:.3f} m')
    M.contact_sheet(paths, 3, os.path.join(out, 'grid.png'))
    bpy.data.objects.remove(cam)


def describe(ob):
    """Numbers to set the rules from: paws, and the body's width and height every 5 cm along its length."""
    co = M.coords(ob.data)
    lo, hi = co.min(0), co.max(0)
    log(f'placed size {np.round(hi - lo, 3)}, from {np.round(lo, 3)} to {np.round(hi, 3)}')
    feet = co[co[:, 2] < 0.03]
    for sx in (-1, 1):
        for sy in (-1, 1):
            q = feet[(np.sign(feet[:, 0]) == sx) & (np.sign(feet[:, 1]) == sy)]
            if len(q):
                log(f'paw x{sx:+d} y{sy:+d}: centre {np.round(q[:, :2].mean(0), 3)}, '
                    f'x {np.round([q[:, 0].min(), q[:, 0].max()], 3)}, y {np.round([q[:, 1].min(), q[:, 1].max()], 3)}')
    mid = co[np.abs(co[:, 0]) < 0.03]
    for z0 in np.arange(0.24, 0.62, 0.02):
        s = mid[np.abs(mid[:, 2] - z0) < 0.01]
        if len(s):
            log(f'front at z {z0:.2f}: y {s[:, 1].min():+.3f} (middle, |x| < 3 cm)')
    for y0 in np.arange(round(lo[1], 2), hi[1], 0.05):
        s = co[np.abs(co[:, 1] - y0) < 0.01]
        if len(s):
            log(f'y {y0:+.2f}: z {s[:, 2].min():.3f}..{s[:, 2].max():.3f}, x {s[:, 0].min():+.3f}..{s[:, 0].max():+.3f}')


# ---------------------------------------------------------------------------
# 3. The washable parts of the body
# ---------------------------------------------------------------------------

def slant_plane(first, second):
    """Normal and a point of the plane through two (y, z) points and the x axis. The normal is the line from the
    first point to the second turned a quarter to the left: for the neck it points from the head into the body,
    for the tail up and back."""
    (y0, z0), (y1, z1) = first, second
    n = np.array([0.0, z0 - z1, y1 - y0])
    return n / np.linalg.norm(n), np.array([0.0, y0, z0])


def neck_plane():
    return slant_plane(DOG_RULES['neck_top'], DOG_RULES['neck_bottom'])


def tail_plane():
    return slant_plane(DOG_RULES['tail_from'], DOG_RULES['tail_to'])


def leg_centres(me):
    """(x, y) of each leg at knee height, from the vertices there, by quadrant: front legs have y < 0."""
    co = M.coords(me)
    slab = co[(co[:, 2] > 0.08) & (co[:, 2] < 0.16)]
    out = {}
    for sx in (-1, 1):
        for sy in (-1, 1):
            q = slab[(np.sign(slab[:, 0]) == sx) & (np.sign(slab[:, 1]) == sy)]
            if len(q):
                out[(sx, sy)] = q[:, :2].mean(0)
    return out


def dog_labels(ob):
    """Part key for every face, from where it sits on the dog (metres; facing -Y, Z up, origin under the paws)."""
    me = ob.data
    c = np.empty(len(me.polygons) * 3)
    me.polygons.foreach_get('center', c)
    p = c.reshape(-1, 3)
    x, y, z = p.T
    R = DOG_RULES
    labels = np.full(len(x), 'back', dtype=object)
    labels[z < R['belly_z']] = 'belly'
    n, a = neck_plane()
    labels[(y < R['chest_y']) & (z >= R['belly_z']) & ((p - a) @ n >= 0)] = 'chest'
    labels[((p - a) @ n < 0) & (z > R['chin_z']) & (y < R['head_y'])] = 'head'
    for (sx, sy), (fx, fy) in leg_centres(me).items():
        leg = (np.hypot(x - fx, y - fy) < R['leg_r']) & (z < R['leg_top'])
        labels[leg] = 'front_legs' if sy < 0 else 'hind_legs'
    tn, ta = tail_plane()
    labels[((p - ta) @ tn > 0) & (y > R['tail_y']) & (np.abs(x) < R['tail_x'])] = 'tail'
    return list(labels)


def dog_cuts(ob):
    """Cut the mesh along the straight part boundaries, so the parts get clean edges, not zigzags."""
    R = DOG_RULES
    n, a = neck_plane()
    tn, ta = tail_plane()
    planes = [(a, n), ((0, 0, R['chin_z']), (0, 0, 1)), ((0, R['chest_y'], 0), (0, 1, 0)),
              ((0, 0, R['belly_z']), (0, 0, 1)), ((0, 0, R['leg_top']), (0, 0, 1)), (ta, tn)]
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    for co, no in planes:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=tuple(co), plane_no=tuple(no))
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()
    log(f'cut along the part boundaries: {M.tri_count(ob.data)} triangles')


def pivot_at_seam(ob):
    """Put the part's origin at the middle of its open edge (where it meets the body), so the game can turn it."""
    M.tail_pivot(ob)


# ---------------------------------------------------------------------------
# 4. The collar, from the outline of the neck
# ---------------------------------------------------------------------------

def plane_basis(n):
    """Two unit vectors in the neck plane: u across the dog (x), v towards the throat."""
    u = np.array([1.0, 0.0, 0.0])
    v = np.cross(n, u)
    if v[2] > 0:
        v = -v
    return u, v / np.linalg.norm(v)


def section(ob, a, n, u, v, inside):
    """The outline of the mesh in a plane, as 2D points (u, v), the one loop around `inside` (2D)."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    cut = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=tuple(a), plane_no=tuple(n))
    edges = [e for e in cut['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
    # Connected pieces of the cut, each as a list of segments.
    adj = {}
    for e in edges:
        for vtx in e.verts:
            adj.setdefault(vtx.index, []).append(e)
    seen, loops = set(), []
    for e in edges:
        if e.index in seen:
            continue
        stack, segs = [e], []
        seen.add(e.index)
        while stack:
            f = stack.pop()
            segs.append([np.array(f.verts[0].co), np.array(f.verts[1].co)])
            for vtx in f.verts:
                for g in adj[vtx.index]:
                    if g.index not in seen:
                        seen.add(g.index)
                        stack.append(g)
        loops.append(segs)
    bm.free()
    best = None
    for segs in loops:
        s2 = np.array([[[(q - a) @ u, (q - a) @ v] for q in seg] for seg in segs])
        if crossings(s2, inside) % 2 == 1:
            area = polygon_extent(s2)
            if best is None or area > best[0]:
                best = (area, s2)
    log(f'section: {len(loops)} pieces of outline, ' + ('found the neck' if best else 'NO LOOP AROUND THE NECK'))
    return best[1] if best else None


def crossings(segs, pt):
    """How many segments a ray from pt towards +u crosses (odd: pt is inside)."""
    (ax, ay), (bx, by) = segs[:, 0].T, segs[:, 1].T
    px, py = pt
    straddle = (ay > py) != (by > py)
    with np.errstate(divide='ignore', invalid='ignore'):
        xc = ax + (py - ay) * (bx - ax) / (by - ay)
    return int(np.sum(straddle & (xc > px)))


def polygon_extent(segs):
    pts = segs.reshape(-1, 2)
    return float(np.prod(pts.max(0) - pts.min(0)))


def radii(segs, centre, angles):
    """The farthest crossing of the outline along a ray from the centre, for every angle."""
    a, b = segs[:, 0] - centre, segs[:, 1] - centre
    out = np.zeros(len(angles))
    for i, t in enumerate(angles):
        d = np.array([cos(t), sin(t)])
        e = b - a
        den = d[0] * e[:, 1] - d[1] * e[:, 0]
        with np.errstate(divide='ignore', invalid='ignore'):
            s = (d[0] * a[:, 1] - d[1] * a[:, 0]) / -den      # along the segment
            r = (a[:, 0] * e[:, 1] - a[:, 1] * e[:, 0]) / den  # along the ray
        ok = (np.abs(den) > 1e-12) & (s >= 0) & (s <= 1) & (r > 0)
        out[i] = r[ok].max() if ok.any() else np.nan
    if np.isnan(out).any():
        good = ~np.isnan(out)
        out = np.interp(np.arange(len(out)), np.nonzero(good)[0], out[good], period=len(out))
    return out


def smooth_round(r, sigma):
    """Gaussian smoothing of a closed sequence."""
    n = len(r)
    k = np.arange(-3 * int(sigma) - 1, 3 * int(sigma) + 2)
    w = np.exp(-0.5 * (k / sigma) ** 2)
    w /= w.sum()
    return np.array([np.sum(w * r[(i + k) % n]) for i in range(n)])


def build_collar(body):
    """A band round the neck on the neck plane: its outline smoothed, the band sunk into the fur and standing out
    of it. Returns the object and where its front hangs lowest (for the tag), in world space."""
    C = COLLAR
    n, a = neck_plane()
    u, v = plane_basis(n)
    top, bottom = np.array([0.0, *DOG_RULES['neck_top']]), np.array([0.0, *DOG_RULES['neck_bottom']])
    inside = np.array([0.0, (bottom - a) @ v * 0.5])
    N, P, w = C['segments'], C['profile'], C['width']
    angles = np.arange(N) * 2 * pi / N
    levels = (-w / 2, 0.0, w / 2)
    # The middle section is taken a hair off the plane: the mesh was already cut along it.
    outlines = [section(body, a + n * (dn or 1e-4), n, u, v, inside) for dn in levels]
    if any(o is None for o in outlines):
        raise SystemExit('collar: no outline of the neck on its plane; check DOG_RULES neck_top / neck_bottom')
    pts = outlines[1].reshape(-1, 2)
    centre = (pts.max(0) + pts.min(0)) / 2
    rings = [smooth_round(radii(o, centre, angles), C['smooth']) for o in outlines]
    log(f'collar: neck {np.round(rings[1].min(), 3)}..{np.round(rings[1].max(), 3)} m from its middle')
    depth = C['sink'] + C['proud']
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('UVMap')
    phis = np.arange(P) * 2 * pi / P - pi          # -pi: the inside of the band, 0: its outer face
    expo = 0.35
    sgnpow = lambda t: np.sign(t) * np.abs(t) ** expo
    c3 = a + u * centre[0] + v * centre[1]
    verts = []
    for i, t in enumerate(angles):
        radial = u * cos(t) + v * sin(t)
        row = []
        for phi in phis:
            dn = (w / 2) * sgnpow(sin(phi))
            dr = depth / 2 * (1 + sgnpow(cos(phi)))  # 0 .. depth
            r = np.interp(dn, levels, [rings[0][i], rings[1][i], rings[2][i]]) - C['sink'] + dr
            row.append(bm.verts.new(tuple(c3 + n * dn + radial * r)))
        verts.append(row)
    for i in range(N):
        for j in range(P):
            i1, j1 = (i + 1) % N, (j + 1) % P
            f = bm.faces.new((verts[i][j], verts[i1][j], verts[i1][j1], verts[i][j1]))
            for loop, (ii, jj) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                loop[uvl].uv = (ii / N * C['repeats'], jj / P)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('wash_collar')
    bm.to_mesh(me)
    bm.free()
    me.shade_smooth()
    ob = M.link(bpy.data.objects.new('wash:collar', me))
    # The lowest front point of its outer face, a little towards the body side: the tag's ring goes there.
    i = int(np.argmax([np.sin(t) for t in angles]))
    radial = u * cos(angles[i]) + v * sin(angles[i])
    dn = w * 0.25
    r = np.interp(dn, levels, [rings[0][i], rings[1][i], rings[2][i]]) - C['sink'] + depth
    hang = c3 + n * dn + radial * r
    log(f'collar: {M.tri_count(me)} triangles, its front at {np.round(hang, 3)}')
    band = dict(centre=c3, n=n, u=u, v=v, angles=angles, rings=rings, half=w / 2, sink=C['sink'])
    return ob, hang, band


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def pieces_of(me, mask):
    """Connected pieces of the masked vertices, along the mesh's edges."""
    e = np.empty(len(me.edges) * 2, dtype=np.int64)
    me.edges.foreach_get('vertices', e)
    e = e.reshape(-1, 2)
    e = e[mask[e[:, 0]] & mask[e[:, 1]]]
    parent = np.arange(len(mask))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for a, b in e:
        ra, rb = root(a), root(b)
        if ra != rb:
            parent[ra] = rb
    idx = np.nonzero(mask)[0]
    roots = np.array([root(i) for i in idx])
    return [idx[roots == r] for r in np.unique(roots)]


def press_fur(body, band):
    """Press the fur that pokes through the collar or out from under it down under its edge (`PRESS`), leaving the
    ears alone. Pressed, smoothed, pressed again. Returns how many vertices moved."""
    P, C = PRESS, COLLAR
    me = body.data
    ang = np.append(band['angles'], 2 * pi)
    half, depth, expo = band['half'], C['sink'] + C['proud'], 0.35

    def press(co, only=None):
        d = co - band['centre']
        dn = d @ band['n']
        flat = d - np.outer(dn, band['n'])
        pu, pv = flat @ band['u'], flat @ band['v']
        rho = np.maximum(np.hypot(pu, pv), 1e-9)
        theta = np.mod(np.arctan2(pv, pu), 2 * pi)
        r = [np.interp(theta, ang, np.append(ring, ring[0])) for ring in band['rings']]
        t = np.clip(dn / half, -1, 1)
        outline = np.where(t < 0, r[1] + (r[1] - r[0]) * t, r[1] + (r[2] - r[1]) * t)
        h = rho - outline
        past = np.maximum(np.abs(dn) - half, 0)
        face = -C['sink'] + depth / 2 * (1 + (1 - np.abs(t) ** (1 / expo)) ** expo)   # the band's profile
        cap = face - P['margin'] + P['rise'] * past
        k = P['soft']
        laid = -k * np.logaddexp(-h / k, -cap / k)          # a smooth min(h, cap)
        new_h = h + (1 - smoothstep(P['full'], P['zone'], past)) * (laid - h)
        moves = new_h < h - 1e-4
        if only is not None:
            moves &= only
        scale = (outline[moves] + new_h[moves]) / rho[moves]
        out = co.copy()
        out[moves] = (band['centre'] + np.outer(dn[moves], band['n']) + np.outer(pu[moves] * scale, band['u'])
                      + np.outer(pv[moves] * scale, band['v']))
        return out, moves, h

    co = M.coords(me)
    _, moves, h = press(co)
    keep = np.zeros(len(co), bool)
    left = np.zeros(len(co), bool)
    for piece in pieces_of(me, moves):
        if h[piece].max() > P['ear']:
            left[piece] = True
            log(f'collar: left alone {len(piece)} vertices round {np.round(co[piece].mean(0), 3)}, '
                f'{h[piece].max():.3f} m out of the neck (an ear or the tail)')
        else:
            keep[piece] = True
    co, moved, _ = press(co, keep)
    me.vertices.foreach_set('co', co.ravel())
    me.update()
    # Smooth what moved and the fur round it, then press again what the smoothing lifted.
    e = np.empty(len(me.edges) * 2, dtype=np.int64)
    me.edges.foreach_get('vertices', e)
    e = e.reshape(-1, 2)
    ring = moved.copy()
    ring[e[moved[e[:, 0]], 1]] = True
    ring[e[moved[e[:, 1]], 0]] = True
    ring &= ~left
    vg = body.vertex_groups.new(name='pressed')
    vg.add(np.nonzero(ring)[0].tolist(), 1.0, 'REPLACE')
    mod = body.modifiers.new('smooth_pressed', 'SMOOTH')
    mod.factor = 0.5
    mod.iterations = 4
    mod.vertex_group = 'pressed'
    M.apply_modifiers(body)
    body.vertex_groups.remove(body.vertex_groups['pressed'])   # `vg` went stale with the modifier applied
    co, again, _ = press(M.coords(me), ring)
    me.vertices.foreach_set('co', co.ravel())
    me.update()
    log(f'collar: pressed {int(moved.sum())} vertices of fur under it ({int(again.sum())} again after smoothing)')
    return int(moved.sum())


def collar_texture():
    """Red webbing with a stitched seam along both edges of its outer face (u round the neck, v across)."""
    C = COLLAR
    W, H = 512, 128
    img = bpy.data.images.new('collar_color', W, H, alpha=False)
    img.colorspace_settings.name = 'sRGB'
    red = np.array(hexrgb(C['colour']))
    pix = np.tile(red, (H, W, 1))
    v = (np.arange(H) + 0.5) / H                    # across: 0.5 is the middle of the outer face
    across = np.abs(v - 0.5)
    shade = np.clip(1.0 - 0.9 * np.maximum(across - 0.16, 0), 0.75, 1.0)  # darker towards the edges
    pix *= shade[:, None, None]
    weave = 1.0 + 0.04 * np.sin((np.arange(W) + 0.5) / W * 2 * pi * 64)[None, :, None]  # a fine woven rib
    pix *= weave
    stitch = np.array(hexrgb(C['stitch']))
    u = (np.arange(W) + 0.5) / W
    dash = ((u * 22) % 1.0) < 0.6
    for centre in (0.5 - 0.105, 0.5 + 0.105):
        rows = np.abs(v - centre) < 0.012
        pix[np.ix_(rows, dash)] = stitch
    rgba = np.concatenate([pix, np.ones((H, W, 1))], axis=2)   # row 0 is v = 0, as Blender stores them
    img.pixels.foreach_set(rgba.astype(np.float32).ravel())
    M.save_image(img, os.path.join(M.MODELS_MEDIA, 'bake', 'dog_collar_color.png'))
    return img


def hexrgb(hexstr):
    h = hexstr.lstrip('#')
    return [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]


# ---------------------------------------------------------------------------
# 5. The name tag: a bone of silver with the name engraved
# ---------------------------------------------------------------------------

def bone_sdf(p):
    """Signed distance (metres) to the bone's outline in its own plane: a shaft and four round lobes, the corners
    between them rounded."""
    T = TAG
    x, y = np.abs(p[..., 0]), np.abs(p[..., 1])
    lobe_x = T['length'] / 2 - T['lobe_r']
    qx, qy = x - lobe_x, y - T['shaft_h']
    box = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0)
    lobe = np.hypot(x - lobe_x, y - T['lobe_y']) - T['lobe_r']
    k = T['blend']
    h = np.clip(0.5 + 0.5 * (lobe - box) / k, 0, 1)
    return lobe * (1 - h) + box * h - k * h * (1 - h)


def bone_grad(p, e=1e-6):
    gx = (bone_sdf(p + [e, 0]) - bone_sdf(p - [e, 0])) / (2 * e)
    gy = (bone_sdf(p + [0, e]) - bone_sdf(p - [0, e])) / (2 * e)
    return np.array([gx, gy])


def bone_outline(level, step=0.0018):
    """Points round the outline where the distance is `level` (negative: inside), counter-clockwise, and their
    outward normals."""
    def onto(q):
        for _ in range(10):
            g = bone_grad(q)
            q = q - (bone_sdf(q) - level) * g / (g @ g)
        return q
    p0 = onto(np.array([0.0, TAG['shaft_h']]))
    pts, p, walked = [p0], p0, 0.0
    while True:
        g = bone_grad(p)
        t = np.array([-g[1], g[0]]) / np.linalg.norm(g)
        p = onto(p + t * step)
        walked += step
        if walked > 10 * step and np.linalg.norm(p - p0) < step * 0.75:
            break
        if walked > 2.0:
            raise SystemExit('tag: the outline does not close')
        pts.append(p)
    pts = np.array(pts)
    nrm = np.array([bone_grad(q) for q in pts])
    nrm /= np.linalg.norm(nrm, axis=1)[:, None]
    return pts, nrm


def tag_frame():
    """The rectangle of the tag's own plane that its texture covers (x0, y0, width, height), 2:1."""
    w = TAG['length'] * 1.06
    return -w / 2, -w / 4, w, w / 2


def tag_texture():
    """Render the tag's face: silver, an engraved line round its edge and the name in the middle. Workbench, flat
    colours, in an empty scene (call before anything else is loaded)."""
    T = TAG
    scene = bpy.context.scene
    x0, y0, fw, fh = tag_frame()

    def flat(name, me, colour, z):
        ob = M.link(bpy.data.objects.new(name, me))
        ob.location.z = z
        ob.color = M.lin(colour) + (1.0,)
        return ob

    bpy.ops.mesh.primitive_plane_add(size=1.0)
    back = bpy.context.active_object
    back.scale = (fw * 1.2, fh * 1.2, 1)
    back.color = M.lin(T['silver']) + (1.0,)
    # The engraved border: a thin ribbon 2.6 mm inside the edge, dark, with a light line under it.
    pts, nrm = bone_outline(-0.0026 - T['thick'] / 2)
    for name, colour, dy, half in (('rim_shine', T['shine'], -0.00045, 0.00042), ('rim', T['ink'], 0.0, 0.00032)):
        me = bpy.data.meshes.new(name)
        bm = bmesh.new()
        outer = [bm.verts.new((*(q + m * half + [0, dy]), 0)) for q, m in zip(pts, nrm)]
        inner = [bm.verts.new((*(q - m * half + [0, dy]), 0)) for q, m in zip(pts, nrm)]
        for i in range(len(pts)):
            j = (i + 1) % len(pts)
            bm.faces.new((outer[i], outer[j], inner[j], inner[i]))
        bm.to_mesh(me)
        bm.free()
        flat(name, me, colour, 0.001 if name == 'rim' else 0.0005)
    # The name: Inter (SIL OFL 1.1), from Blender's own fonts; a light copy under it reads as the engraving's lit edge.
    font = None
    path = os.path.join(bpy.utils.system_resource('DATAFILES', path='fonts'), 'Inter.woff2')
    try:
        font = bpy.data.fonts.load(path)
    except Exception as exc:
        log('tag: Inter not loaded, using the built-in font:', exc)
    for name, colour, dy, z in (('name_shine', T['shine'], -0.0005, 0.0015), ('name', T['ink'], 0.0, 0.002)):
        cu = bpy.data.curves.new(name, 'FONT')
        cu.body = T['text']
        if font:
            cu.font = font
        cu.align_x = 'CENTER'
        cu.align_y = 'CENTER'
        cu.size = T['cap'] / 0.727      # Inter's capitals are 0.727 of its size
        cu.space_character = 1.06
        cu.offset = 0.00035             # a bolder stroke
        ob = M.link(bpy.data.objects.new(name, cu))
        ob.location = (0, dy, z)
        ob.color = M.lin(colour) + (1.0,)
    bpy.context.view_layer.update()
    width = bpy.data.objects['name'].dimensions.x
    log(f'tag: the name is {width * 100:.1f} cm wide')
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'FLAT'
    scene.display.shading.color_type = 'OBJECT'
    scene.display.render_aa = '32'
    scene.view_settings.view_transform = 'Standard'
    cam = M.link(bpy.data.objects.new('tagcam', bpy.data.cameras.new('tagcam')))
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = fw
    cam.location = (x0 + fw / 2, y0 + fh / 2, 1.0)
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = T['texture']
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    path = os.path.join(M.MODELS_MEDIA, 'bake', 'dog_tag_color.png')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    log('tag: texture', path)
    return path


def bone_mesh():
    """The tag as a plate with rounded edges, in its own frame: x along it, y up, z out of its face."""
    T = TAG
    b = T['thick'] / 2
    pts, nrm = bone_outline(-b)
    steps = 4
    bm = bmesh.new()
    rings = []
    for k in range(steps + 1):
        phi = pi * k / steps
        rings.append([bm.verts.new((q[0] + m[0] * b * sin(phi), q[1] + m[1] * b * sin(phi), b * cos(phi)))
                      for q, m in zip(pts, nrm)])
    n = len(pts)
    for k in range(steps):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]))
    front = bm.faces.new(rings[0])
    back = bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.triangulate(bm, faces=[front, back])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    x0, y0, fw, fh = tag_frame()
    uvl = bm.loops.layers.uv.new('UVMap')
    for f in bm.faces:
        face_on = f.normal.z > 0.5
        for loop in f.loops:
            co = loop.vert.co
            loop[uvl].uv = ((co.x - x0) / fw, (co.y - y0) / fh) if face_on else (0.004, 0.008)
    return bm


def ring_mesh(bm, centre, axis, up, uvl):
    """A small ring (torus) into an existing bmesh: in the plane of `up` and the tag's face, round `axis`."""
    T = TAG
    e3 = axis / np.linalg.norm(axis)
    e1 = up / np.linalg.norm(up)
    e2 = np.cross(e3, e1)
    A, B = 24, 8
    grid = []
    for i in range(A):
        a = 2 * pi * i / A
        d = e1 * cos(a) + e2 * sin(a)
        grid.append([bm.verts.new(tuple(centre + d * (T['ring_r'] + T['ring_wire'] * cos(2 * pi * j / B))
                                        + e3 * T['ring_wire'] * sin(2 * pi * j / B))) for j in range(B)])
    for i in range(A):
        for j in range(B):
            f = bm.faces.new((grid[i][j], grid[(i + 1) % A][j], grid[(i + 1) % A][(j + 1) % B], grid[i][(j + 1) % B]))
            for loop in f.loops:
                loop[uvl].uv = (0.004, 0.008)


def build_tag(body, hang):
    """The tag on its ring below the collar's front, hanging straight down, or swung forward just enough to rest
    on the fur of the chest."""
    T = TAG
    bvh_bm = bmesh.new()
    bvh_bm.from_mesh(body.data)
    bvh = BVHTree.FromBMesh(bvh_bm)
    # The ring hooks over the collar's lower edge; its bottom passes through a hole 3 mm under the top edge of the
    # tag's shaft, so the bone hangs level and the name reads across. Both swing about the ring's middle.
    ring_c = hang + np.array([0.0, -0.004, -T['ring_r'] * 0.55])
    drop = T['ring_r'] + T['shaft_h'] - 0.003
    half_h = T['lobe_y'] + T['lobe_r']
    # Sample points of the tag's back, in its own frame.
    xs = np.linspace(-T['length'] / 2, T['length'] / 2, 25)
    ys = np.linspace(-half_h, half_h, 11)
    grid = np.array([[x, y] for x in xs for y in ys])
    grid = grid[bone_sdf(grid) < 0]
    best = None
    for deg in range(0, 76):
        al = radians(deg)
        X = np.array([1.0, 0.0, 0.0])
        Y = np.array([0.0, sin(al), cos(al)])
        Z = np.cross(X, Y)
        centre = ring_c - Y * drop
        # How far its back would sink into the fur (or come closer than the clearance), at the worst point.
        worst = 0.0
        for x, y in grid:
            q = Vector(centre + X * x + Y * y - Z * T['thick'] / 2)
            loc, nrm, _, dist = bvh.find_nearest(q)
            if loc is None:
                continue
            signed = dist if (q - loc).dot(nrm) >= 0 else -dist
            worst = max(worst, T['clearance'] - signed)
        if best is None or worst < best[0] - 1e-4:
            best = (worst, deg, X, Y, Z, centre)
        if worst <= 0.001:
            break
    bvh_bm.free()
    worst, deg, X, Y, Z, centre = best
    if worst > 0.001:
        log(f'tag: sinks {worst * 1000:.1f} mm into the fur at best')
    bm = bone_mesh()
    mat = Matrix(((X[0], Y[0], Z[0], centre[0]), (X[1], Y[1], Z[1], centre[1]),
                  (X[2], Y[2], Z[2], centre[2]), (0, 0, 0, 1)))
    bmesh.ops.transform(bm, matrix=mat, verts=bm.verts)
    ring_mesh(bm, ring_c, X, Y, bm.loops.layers.uv['UVMap'])
    me = bpy.data.meshes.new('wash_tag')
    bm.to_mesh(me)
    bm.free()
    me.shade_smooth()
    ob = M.link(bpy.data.objects.new('wash:tag', me))
    log(f'tag: swung {deg} degrees forward, centre {np.round(centre, 3)}, {M.tri_count(me)} triangles')
    return ob


def name_part(ob, key):
    ob['washPart'] = key
    ob['washLabel'] = DOG_PARTS[key]
    ob.name = f'wash:{key}'
    ob.data.name = f'wash_{key}'


# ---------------------------------------------------------------------------
# 6. Bakes, previews
# ---------------------------------------------------------------------------

def bake_ao(parts, ground, spec):
    """models.bake_ao, with the dog's file names (that one writes pig_<part>_ao.png)."""
    M.setup_cycles(96)
    scene = bpy.context.scene
    if not scene.world:
        scene.world = bpy.data.worlds.new('bake')
    scene.world.light_settings.distance = spec.get('ao_distance', 0.2)
    ground.hide_render = False
    out = {}
    for key, ob in parts.items():
        area = sum(p.area for p in ob.data.polygons)
        px = int(min(512, max(128, 2 ** round(np.log2(np.sqrt(area) * 400)))))
        img = M.image(f'wash_{key}_ao', px, color=False)
        keep = list(ob.data.materials)
        M.bake_target(ob, img, 'UV2')
        M.select_only(ob)
        bpy.ops.object.bake(type='AO', margin=8, margin_type='EXTEND', uv_layer='UV2', use_clear=True)
        ob.data.materials.clear()
        for m in keep:
            ob.data.materials.append(m)
        M.save_image(img, os.path.join(M.MODELS_MEDIA, 'bake', f'dog_{key}_ao.png'))
        out[key] = img
        log(f'AO {key}: {px} px')
    ground.hide_render = True
    return out


DOG_COLOURS = {'head': '#ffb000', 'chest': '#ff4fa3', 'back': '#22c55e', 'belly': '#06b6d4',
               'front_legs': '#ef4444', 'hind_legs': '#3b82f6', 'tail': '#1f2937', 'collar': '#a21caf',
               'tag': '#e5e7eb'}


def parts_preview(parts):
    for key, ob in parts.items():
        ob.color = M.lin(DOG_COLOURS.get(key, '#888888')) + (1.0,)
    M.flat_views(list(parts.values()), 'dog-parts', os.path.join(M.MODELS_MEDIA, 'dog-parts.png'),
                 ['front', 'right', 'back', 'left', 'top', 'below'], 'OBJECT')


def closeup(root, path, at, toward, dist):
    """A close look at a part (`at`: its key) on the turntable's light, from `toward` (in the dog's frame: -Y is in
    front of it), `dist` metres away: the tag and the mouth from the front, the collar from the side."""
    scene = bpy.context.scene
    bpy.context.view_layer.update()
    ob = next(o for o in root.children if o.name == f'wash:{at}')
    co = np.array([ob.matrix_world @ v.co for v in ob.data.vertices])
    target = Vector(((co.min(0) + co.max(0)) / 2).tolist())
    cam = scene.camera
    keep = cam.location.copy(), cam.rotation_euler.copy(), cam.data.lens
    cam.location = target + Vector(toward).normalized() * dist
    cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = 50
    M.render(path, 800)
    cam.location, cam.rotation_euler, cam.data.lens = keep
    log('saved', path)


# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------

def build():
    raw_path = M.RAW_PATH or os.path.join(M.MODELS_MEDIA, 'raw', SPEC['raw'])
    log(f'dog: from {raw_path}')
    M.reset()
    tag_png = None if (M.INSPECT or M.PARTS_ONLY) else tag_texture()
    M.reset()
    raw = M.import_raw(raw_path)
    log(f'chin: squashed {squash_chin(raw)} vertices of the pouch under the mouth')
    M.place(raw, SPEC)
    if M.INSPECT:
        out = os.path.join(M.MODELS_MEDIA, 'inspect', 'dog')
        os.makedirs(out, exist_ok=True)
        describe(raw)
        grid_views([raw], out)
        return True

    clean = M.make_clean(raw, 'dog', SPEC)
    dog_cuts(clean)
    if M.PARTS_ONLY:
        bpy.data.objects.remove(raw)
    else:
        M.unwrap(clean, 'UVMap')
        color = M.bake_color(raw, clean, 'dog', SPEC)
        bpy.data.objects.remove(raw)

    labels = M.tidy_labels(clean, dog_labels(clean))
    log('faces per part:', dict(Counter(labels)))
    body_parts = {k: v for k, v in DOG_PARTS.items() if k not in ('collar', 'tag')}
    collar, hang, band = build_collar(clean)
    press_fur(clean, band)
    tag = build_tag(clean, hang)
    parts = M.split_parts(clean, labels, body_parts)
    bpy.data.objects.remove(clean)
    name_part(collar, 'collar')
    name_part(tag, 'tag')
    parts['collar'] = collar
    parts['tag'] = tag
    parts_preview(parts)
    if M.PARTS_ONLY:
        return True

    for ob in parts.values():
        M.unwrap(ob, 'UV2', margin=0.006)
        ob.data.uv_layers.active = ob.data.uv_layers['UVMap']
    bpy.ops.mesh.primitive_plane_add(size=6.0)
    ground = bpy.context.active_object
    ground.name = 'ground'
    ao = bake_ao(parts, ground, SPEC)
    bpy.data.objects.remove(ground)
    collar_img = collar_texture()
    tag_img = bpy.data.images.load(tag_png)
    root = M.link(bpy.data.objects.new('dog', None))
    for key in DOG_PARTS:
        ob = parts[key]
        ob.data.materials.clear()
        if key == 'collar':
            mat = M.game_material('wash_collar', collar_img, 0.6, ao[key])
        elif key == 'tag':
            mat = M.game_material('wash_tag', tag_img, 0.3, ao[key])
            mat.node_tree.nodes.get('Principled BSDF').inputs['Metallic'].default_value = 0.85
        else:
            mat = M.game_material(f'wash_{key}', color, SPEC['roughness'], ao[key])
        ob.data.materials.append(mat)
        if key in ('tail', 'head'):
            pivot_at_seam(ob)
        ob.parent = root
    meshes = [parts[k] for k in DOG_PARTS]

    glb = os.path.join(M.REPO, 'public', 'models', 'dog.glb')
    if not M.NO_EXPORT:
        M.export_glb([root] + meshes, glb)
    if not M.NO_RENDER:
        M.turntable(root, 'dog', SPEC)
        root.location.z = M.TABLE_TOP
        closeup(root, os.path.join(M.MODELS_MEDIA, 'dog-tag.png'), 'tag', (0.25, -0.95, 0.35), 0.5)
        closeup(root, os.path.join(M.MODELS_MEDIA, 'dog-collar.png'), 'collar', (0.85, -0.45, 0.3), 0.75)
        root.location.z = 0
    if M.BLEND_PATH:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(M.BLEND_PATH))
    return M.check_glb(glb, True) if not M.NO_EXPORT else True


def main():
    if not M.MODELS_MEDIA:
        raise SystemExit('media/007-wash-game not found; set WASH_MEDIA_DIR')
    ok = build()
    log('done' if ok else 'done, with problems')
    if not ok:
        sys.exit(1)


if __name__ == '__main__':   # a check script may import the steps above
    main()
