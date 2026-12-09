"""Fence piece and tin bucket for wash-game level 2, the muddy pig, built from code in Blender 5.3.

They stand on the turntable next to the pig, as in media/007-wash-game/concepts/pig-A.png:
a rustic wooden fence piece at the left behind the pig and a little galvanized tin bucket
at the right. Both are washable, like the pig's parts.

Run from the repository root:

    blender --background --python tools/blender/pig_props.py

Options go after a double dash, for example
``blender --background --python tools/blender/pig_props.py -- --fast --no-export``:

    --fast         half-size render, 32 samples, 48-sample AO bake
    --no-bake      skip the ambient-occlusion bake
    --no-render    skip the preview render
    --no-export    do not write public/models/pig-props.glb
    --check        report UV2 per part: overlapping cells, UVs outside 0..1, share in use
    --with-pig     also render the props beside public/models/pig.glb, to judge their size
    --samples N    render samples (default 256, 32 with --fast)
    --cpu          render and bake on the CPU instead of the GPU (Metal)
    --blend PATH   also save the scene as a .blend file, for inspection

Output:
    public/models/pig-props.glb                     both props, Draco-compressed, WebP AO maps
    <media>/007-wash-game/pig/props-preview.png     preview render, 1536x1024
    <media>/007-wash-game/pig/props-with-pig.png    with --with-pig

The media folder is found by walking up from the repository to a folder that
holds media/007-wash-game; set WASH_MEDIA_DIR to override.

Conventions, the same as tools/blender/cottage.py (see docs/art/models.md and docs/art/cottage.md):
- Each prop is one washable part: one mesh object named ``wash:fence`` or
  ``wash:bucket`` with one material, the custom properties washPart, washLabel
  and washMask (glTF extras, ``userData`` in three.js), a second UV layer
  ``UV2`` without overlaps (TEXCOORD_1, ``uv1`` in three.js) and ambient
  occlusion baked into UV2 (the material's occlusion map).
- Colour is per vertex in the ``Col`` attribute (COLOR_0), linear RGB; the
  palette is written as sRGB hex. Render-only detail (wood grain, tin spangle)
  lives in the Blender materials for the preview and is stripped before export.
- Both parts hang under one root node ``props``. A part's node carries only a
  translation; its vertices sit around the node's origin, which is on the
  ground under the middle of the part (the bucket's axis).
- Blender is Z-up; the glTF exporter converts to Y-up. The fence runs along X
  and faces -Y here, which becomes +Z in three.js.
"""

import json
import math
import os
import random
import struct
import sys
import time
from math import acos, atan, cos, pi, radians, sin, sqrt, tan

import bpy
import numpy as np
from mathutils import Matrix, Vector

T0 = time.time()


def log(*parts):
    print(f'[pig_props {time.time() - T0:6.1f}s]', *parts, flush=True)


# ---------------------------------------------------------------------------
# Options and paths
# ---------------------------------------------------------------------------

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def opt(name, default=None):
    """Flag (default None) or typed value after the flag."""
    if name not in ARGS:
        return False if default is None else default
    if default is None:
        return True
    i = ARGS.index(name)
    return type(default)(ARGS[i + 1]) if i + 1 < len(ARGS) else default


FAST = opt('--fast')
NO_BAKE = opt('--no-bake')
NO_EXPORT = opt('--no-export')
NO_RENDER = opt('--no-render')
CHECK = opt('--check')
WITH_PIG = opt('--with-pig')
SAMPLES = opt('--samples', 32 if FAST else 256)
BLEND_PATH = opt('--blend', '')

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(HERE, '..', '..'))
GLB_PATH = os.path.join(REPO, 'public', 'models', 'pig-props.glb')
PIG_GLB = os.path.join(REPO, 'public', 'models', 'pig.glb')


def find_media_dir():
    env = os.environ.get('WASH_MEDIA_DIR')
    if env:
        return env
    d = REPO
    for _ in range(8):
        cand = os.path.join(d, 'media', '007-wash-game')
        if os.path.isdir(cand):
            return cand
        d = os.path.dirname(d)
    return None


# ---------------------------------------------------------------------------
# Dimensions (metres = scene units). The pig is 0.72 x 1.20 x 0.92 m.
# ---------------------------------------------------------------------------

# Where the parts' nodes sit in the GLB (three.js X is Blender X). The game moves each node by name.
PLACE = {'fence': Vector((-0.5, 0.0, 0.0)), 'bucket': Vector((0.5, 0.0, 0.0))}

# Fence piece, about 0.56 m long: two chunky posts and two rails nailed to their front.
POST_W, POST_R = 0.07, 0.011          # post width; radius of its rounded vertical edges
POSTS = [                             # x, height, sideways lean (degrees), top tilt (dz/dx, dz/dy), worn corner (x, y, depth)
    dict(x=-0.215, h=0.342, lean=-1.6, tilt=(0.05, -0.03), wear=(-0.03, -0.03, 0.007)),
    dict(x=0.215, h=0.318, lean=1.0, tilt=(-0.04, 0.05), wear=(0.035, 0.03, 0.005)),
]
RAIL_H, RAIL_T, RAIL_R = 0.05, 0.022, 0.006   # rail height, thickness, edge radius
RAILS = [                             # centre line: left end (x, z), right end (x, z)
    ((-0.283, 0.257), (0.279, 0.233)),  # upper rail, tilted by about 2.5 degrees
    ((-0.271, 0.110), (0.287, 0.106)),  # lower rail, almost level
]
GROOVE, GROOVE_W = 0.0017, 0.0028     # grain grooves along the boards: depth, half width
NAIL = [(0.0, -0.001), (0.0068, -0.001), (0.0068, 0.0009), (0.0056, 0.0026), (0.0031, 0.0035), (0.0, 0.0038)]

# Tin bucket, about 0.24 m tall: tapered wall, rolled rim, two pressed ribs, wire bail handle on two ear lugs.
B_H = 0.24                            # height to the top of the rolled rim
B_R0, B_R1 = 0.099, 0.1165            # outer radius of the plain side wall at z = 0 and at z = B_H
B_T = 0.0035                          # sheet thickness, toy-thick
RIM_R = 0.0062                        # radius of the rolled rim's bead: 0.25 m across the top
RIBS = (0.088, 0.162)                 # heights of the pressed ribs
RIB_H, RIB_W = 0.0045, 0.0085         # how far a rib stands out; half its height
FLOOR = 0.012                         # the floor inside
B_SEGS = 40                           # segments around
EAR_Z, EAR_R, EAR_DOME = 0.203, 0.0165, 0.0058   # ear lugs: height of their centres, radius, height off the wall
EAR_PROFILE = [(0.0, -0.003), (EAR_R, -0.003), (EAR_R, 0.0012), (EAR_R - 0.0018, 0.0040), (EAR_R - 0.0058, EAR_DOME),
               (0.0068, 0.0046), (0.0040, 0.0032), (0.0, 0.0030)]   # (radius, height off the wall): a ring with a dip
EAR_TURN = radians(-15)               # the handle's axis: left ear a little behind, right ear a little in front
WIRE_R, GRIP_R, GRIP_L = 0.0029, 0.0062, 0.05   # wire radius; the grip sleeve in its middle: radius, length
BAIL_H, BAIL_N = 0.16, 3.0            # how far the handle reaches from its axis; superellipse exponent (squarer than a half circle)

# Preview layouts: each part's Blender (x, y, turn in degrees), and the camera (target, distance, elevation,
# azimuth in degrees). They stand on a turntable like the game's, its top at z = 0. With the pig, the layout
# copies the game's on 2026-12-09 (src/level2/pig.ts and props.ts; three.js (x, z) is Blender (x, -y)).
PREVIEW = dict(at={'fence': (-0.31, 0.02, 0.0), 'bucket': (0.27, -0.04, 0.0)},
               cam=((-0.04, 0.0, 0.14), 1.85, 19.0, -15.0))
WITH_PIG_VIEW = dict(at={'fence': (-0.56, 0.32, 30.0), 'bucket': (0.725, -0.115, 0.0), 'pig': (0.0, -0.05, -60.0)},
                     cam=((0.0, 0.0, 0.34), 3.6, 22.0, 0.0))
TABLE_TOP = 0.1209   # the turntable's height: the preview's floor is this far below its top


# ---------------------------------------------------------------------------
# Colours
# ---------------------------------------------------------------------------

def lin(hex_rgb):
    """sRGB hex -> linear RGB tuple."""
    h = hex_rgb.lstrip('#')

    def f(s):
        c = int(s, 16) / 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return (f(h[0:2]), f(h[2:4]), f(h[4:6]))


def vary(col, rnd, amount=0.08, tint=0.03):
    """Random brightness and a little per-channel drift, in linear space."""
    k = 1.0 + (rnd.random() * 2 - 1) * amount
    return tuple(max(0.0, min(1.0, c * k * (1.0 + (rnd.random() * 2 - 1) * tint))) for c in col)


def mix(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


PAL = {
    'wood': [lin(c) for c in ('#9a8b78', '#8e8172', '#a39279', '#867a6b', '#958571')],   # weathered grey-brown
    'wood_bleached': lin('#b3ada4'),   # sun-bleached post tops
    'nail': lin('#3d3630'),
    'tin': lin('#adb4b9'),             # galvanized: a light, slightly cool grey, so it stays grey in warm light
    'tin_rim': lin('#bcc2c6'),
    'wire': lin('#899095'),
    'grip': lin('#9aa1a6'),
}


# ---------------------------------------------------------------------------
# Geometry helpers
# ---------------------------------------------------------------------------

def frame(origin, x, y, z):
    """4x4 matrix with the given axes as columns and origin as translation."""
    m = Matrix.Identity(4)
    for i in range(3):
        m[i][0], m[i][1], m[i][2], m[i][3] = x[i], y[i], z[i], origin[i]
    return m


def rot(rx=0.0, ry=0.0, rz=0.0):
    return (Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X'))


def T(x, y=0.0, z=0.0):
    if isinstance(x, Vector):
        return Matrix.Translation(x)
    return Matrix.Translation((x, y, z))


def smoothstep(e0, e1, x):
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def p_lathe(profile, segs=32, close_top=False, close_bottom=False):
    """Spin a (radius, z) profile around Z. Points with radius 0 become poles."""
    verts, faces = [], []
    rings = []
    for r, z in profile:
        if r < 1e-9:
            rings.append([len(verts)])
            verts.append(Vector((0, 0, z)))
        else:
            ring = []
            for s in range(segs):
                a = 2 * pi * s / segs
                ring.append(len(verts))
                verts.append(Vector((r * cos(a), r * sin(a), z)))
            rings.append(ring)
    for a, b in zip(rings[:-1], rings[1:]):
        if len(a) == 1 and len(b) == 1:
            continue
        if len(a) == 1:
            for s in range(segs):
                faces.append((a[0], b[(s + 1) % segs], b[s]))
        elif len(b) == 1:
            for s in range(segs):
                faces.append((a[s], a[(s + 1) % segs], b[0]))
        else:
            for s in range(segs):
                t = (s + 1) % segs
                faces.append((a[s], a[t], b[t], b[s]))
    if close_bottom and len(rings[0]) > 1:
        faces.append(tuple(reversed(rings[0])))
    if close_top and len(rings[-1]) > 1:
        faces.append(tuple(rings[-1]))
    return verts, faces


def p_tube(points, radii, sides=8, cap_start=False, cap_end=True):
    """A tube along a polyline with a radius per point (parallel-transport frames)."""
    pts = [Vector(p) for p in points]
    n = len(pts)
    tangents = []
    for i in range(n):
        a = pts[max(i - 1, 0)]
        b = pts[min(i + 1, n - 1)]
        tangents.append((b - a).normalized())
    ref = Vector((0, 0, 1)) if abs(tangents[0].z) < 0.9 else Vector((1, 0, 0))
    nrm = tangents[0].cross(ref).normalized()
    verts, faces = [], []
    for i in range(n):
        t = tangents[i]
        nrm = (nrm - t * nrm.dot(t)).normalized()
        bin_ = t.cross(nrm)
        for s in range(sides):
            a = 2 * pi * s / sides
            verts.append(pts[i] + (nrm * cos(a) + bin_ * sin(a)) * radii[i])
    for i in range(n - 1):
        for s in range(sides):
            t2 = (s + 1) % sides
            faces.append((i * sides + s, i * sides + t2, (i + 1) * sides + t2, (i + 1) * sides + s))
    if cap_start:
        faces.append(tuple(reversed(range(sides))))
    if cap_end:
        c = len(verts)
        verts.append(pts[-1] + tangents[-1] * radii[-1] * 0.5)
        for s in range(sides):
            faces.append(((n - 1) * sides + s, (n - 1) * sides + (s + 1) % sides, c))
    return verts, faces


def rounded_rect(hx, hy, r, corner_pts=4, grooves=None, depth=GROOVE):
    """Counter-clockwise outline of a 2*hx by 2*hy rectangle with rounded corners, centred on the origin.

    ``grooves`` maps a side ('+x', '-x', '+y', '-y') to positions from -1 to 1 across
    its straight part, each one a small V-groove ``depth`` deep running along the board:
    wood grain. With depth 0 the outline has the same points, flat.
    """
    grooves = grooves or {}
    sides = {   # side -> centre, direction along it (counter-clockwise), outward normal, half its straight part
        '+y': (Vector((0, hy)), Vector((-1, 0)), Vector((0, 1)), hx - r),
        '-x': (Vector((-hx, 0)), Vector((0, -1)), Vector((-1, 0)), hy - r),
        '-y': (Vector((0, -hy)), Vector((1, 0)), Vector((0, -1)), hx - r),
        '+x': (Vector((hx, 0)), Vector((0, 1)), Vector((1, 0)), hy - r),
    }
    corners = [((hx - r, hy - r), 0.0, '+y'), ((r - hx, hy - r), 90.0, '-x'),
               ((r - hx, r - hy), 180.0, '-y'), ((hx - r, r - hy), 270.0, '+x')]   # each followed by a side
    pts = []
    for (cx, cy), a0, side in corners:
        for i in range(corner_pts):
            a = radians(a0 + 90.0 * i / (corner_pts - 1))
            pts.append(Vector((cx + r * cos(a), cy + r * sin(a))))
        centre, along, out, half = sides[side]
        for f in sorted(grooves.get(side, [])):
            base = centre + along * (f * half)
            pts += [base - along * GROOVE_W, base - out * depth, base + along * GROOVE_W]
    return [(p.x, p.y) for p in pts]


def p_loft(flat, grooved, rings, cap_start=True, cap_end=True):
    """A board along Z through a counter-clockwise outline in XY: one ring per (z, scale, grain).

    The outline goes from ``flat`` (grain 0) to ``grooved`` (grain 1), the same points either
    way: the grooves fade out where the board's ends round off, so a scaled-down end ring
    never pokes inside the next one (that would fold its UV island over itself).
    """
    n = len(flat)
    verts = [Vector(((fx + (gx - fx) * k) * s, (fy + (gy - fy) * k) * s, z))
             for z, s, k in rings for (fx, fy), (gx, gy) in zip(flat, grooved)]
    faces = []
    for i in range(len(rings) - 1):
        for j in range(n):
            k = (j + 1) % n
            faces.append((i * n + j, i * n + k, (i + 1) * n + k, (i + 1) * n + j))
    if cap_start:
        faces.append(tuple(reversed(range(n))))
    if cap_end:
        last = (len(rings) - 1) * n
        faces.append(tuple(range(last, last + n)))
    return verts, faces


class Geo:
    """Collects pieces of geometry with per-vertex colours for one mesh object.

    ``grain`` per piece is render-only: 0 for wood that runs up (posts), 1 along X (rails).
    """

    def __init__(self):
        self.verts, self.faces, self.cols, self.smooth, self.grain = [], [], [], [], []

    def add(self, verts, faces, col, mat=None, smooth=True, cols=None, grain=0.0):
        b = len(self.verts)
        if mat is None:
            self.verts.extend(Vector(v) for v in verts)
        else:
            self.verts.extend(mat @ Vector(v) for v in verts)
        if cols is None:
            c = tuple(col[:3]) + (1.0,)
            self.cols.extend([c] * len(verts))
        else:
            self.cols.extend(tuple(c[:3]) + (1.0,) for c in cols)
        self.faces.extend(tuple(b + i for i in f) for f in faces)
        self.smooth.extend([smooth] * len(faces))
        self.grain.extend([grain] * len(verts))
        return b

    def bounds(self):
        co = np.array([tuple(v) for v in self.verts])
        return Vector(co.min(0).tolist()), Vector(co.max(0).tolist())

    def move(self, d):
        self.verts = [v + d for v in self.verts]

    def build(self, name, coll, material=None, normals='smooth'):
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(v) for v in self.verts], [], self.faces)
        me.update(calc_edges=True)
        me.polygons.foreach_set('use_smooth', [s and normals != 'flat' for s in self.smooth])
        attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        attr.data.foreach_set('color', [c for col in self.cols for c in col])
        me.color_attributes.active_color = attr
        me.color_attributes.render_color_index = me.color_attributes.active_color_index
        if any(self.grain):
            me.attributes.new('Grain', 'FLOAT', 'POINT').data.foreach_set('value', self.grain)
        ob = bpy.data.objects.new(name, me)
        coll.objects.link(ob)
        if material is not None:
            me.materials.append(material)
        if normals == 'weighted':
            weighted_normals(ob)
        return ob


def apply_modifiers(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    old = ob.data
    ob.modifiers.clear()
    ob.data = me
    me.name = old.name
    bpy.data.meshes.remove(old)


def weighted_normals(ob):
    """Flat big faces, soft bevels: face-area weighted custom normals."""
    mod = ob.modifiers.new('weighted', 'WEIGHTED_NORMAL')
    mod.mode = 'FACE_AREA'
    mod.weight = 50
    mod.keep_sharp = True
    apply_modifiers(ob)


def tri_count(me):
    return sum(len(p.vertices) - 2 for p in me.polygons)


# ---------------------------------------------------------------------------
# Materials
# ---------------------------------------------------------------------------

def new_material(name, rough=0.6, metal=0.0, detail=None, bump=0.0):
    """Principled material, its colour from the 'Col' attribute.

    ``detail`` adds render-only texture (wood grain, tin spangle) that is stripped
    before glTF export, so the game gets plain colours plus baked AO.
    """
    mat = bpy.data.materials.new(name)
    mat.use_backface_culling = True
    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links
    bsdf = nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    ca = nodes.new('ShaderNodeVertexColor')
    ca.layer_name = 'Col'
    ca.location = (-700, 300)
    base = ca.outputs['Color']
    mat['vcol_node'] = ca.name
    mat['detail'] = detail or ''
    if detail:
        base = add_detail(nt, base, detail, bump, bsdf)
    links.new(base, bsdf.inputs['Base Color'])
    return mat


def add_detail(nt, base, kind, bump, bsdf):
    """Render-only surface detail: modulates the base colour and adds bump."""
    nodes, links = nt.nodes, nt.links
    coord = nodes.new('ShaderNodeTexCoord')
    coord.location = (-1700, 0)
    if kind == 'wood':
        # Grain along each board: the posts' runs up, the rails' along X. The 'Grain'
        # attribute (0 or 1) picks the object coordinates or the same with X and Z swapped,
        # stretched along the board so the bands become long streaks.
        sep = nodes.new('ShaderNodeSeparateXYZ')
        links.new(coord.outputs['Object'], sep.inputs['Vector'])
        swap = nodes.new('ShaderNodeCombineXYZ')
        for a, b in (('Z', 'X'), ('Y', 'Y'), ('X', 'Z')):
            links.new(sep.outputs[a], swap.inputs[b])
        attr = nodes.new('ShaderNodeAttribute')
        attr.attribute_name = 'Grain'
        diff = nodes.new('ShaderNodeVectorMath')
        diff.operation = 'SUBTRACT'
        links.new(swap.outputs['Vector'], diff.inputs[0])
        links.new(coord.outputs['Object'], diff.inputs[1])
        scale = nodes.new('ShaderNodeVectorMath')
        scale.operation = 'SCALE'
        links.new(diff.outputs['Vector'], scale.inputs[0])
        links.new(attr.outputs['Fac'], scale.inputs['Scale'])
        pick = nodes.new('ShaderNodeVectorMath')
        pick.operation = 'ADD'
        links.new(coord.outputs['Object'], pick.inputs[0])
        links.new(scale.outputs['Vector'], pick.inputs[1])
        stretch = nodes.new('ShaderNodeMapping')
        stretch.inputs['Scale'].default_value = (1.0, 1.0, 0.12)
        links.new(pick.outputs['Vector'], stretch.inputs['Vector'])
        tex = nodes.new('ShaderNodeTexWave')
        tex.wave_type = 'BANDS'
        tex.bands_direction = 'DIAGONAL'
        tex.inputs['Scale'].default_value = 30.0
        tex.inputs['Distortion'].default_value = 5.0
        tex.inputs['Detail'].default_value = 3.0
        links.new(stretch.outputs['Vector'], tex.inputs['Vector'])
        fac = tex.outputs['Fac']
        lo, hi = 0.88, 1.05
    else:   # 'tin': galvanized spangle, a slightly different grey per crystal
        tex = nodes.new('ShaderNodeTexVoronoi')
        tex.inputs['Scale'].default_value = 90.0
        links.new(coord.outputs['Object'], tex.inputs['Vector'])
        fac = tex.outputs['Color']
        lo, hi = 0.96, 1.03
    tex.location = (-1100, 0)
    ramp = nodes.new('ShaderNodeMapRange')
    ramp.location = (-850, 0)
    ramp.inputs['To Min'].default_value = lo
    ramp.inputs['To Max'].default_value = hi
    links.new(fac, ramp.inputs['Value'])
    mul = nodes.new('ShaderNodeMix')
    mul.data_type = 'RGBA'
    mul.blend_type = 'MULTIPLY'
    mul.location = (-450, 300)
    mul.inputs['Factor'].default_value = 1.0
    links.new(base, mul.inputs['A'])
    links.new(ramp.outputs['Result'], mul.inputs['B'])
    if bump > 0:
        bp = nodes.new('ShaderNodeBump')
        bp.location = (-450, -200)
        bp.inputs['Strength'].default_value = bump
        bp.inputs['Distance'].default_value = 0.002
        links.new(fac, bp.inputs['Height'])
        links.new(bp.outputs['Normal'], bsdf.inputs['Normal'])
    return mul.outputs['Result']


def simplify_for_export(mat):
    """Strip render-only detail: the colour attribute feeds Base Color directly.

    The script's own bookkeeping properties would otherwise land in the extras.
    """
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    for sock in ('Base Color', 'Normal'):
        for link in list(bsdf.inputs[sock].links):
            nt.links.remove(link)
    name = mat.get('vcol_node')
    if name:
        nt.links.new(nt.nodes[name].outputs['Color'], bsdf.inputs['Base Color'])
    for key in ('vcol_node', 'detail'):
        if key in mat:
            del mat[key]


# ---------------------------------------------------------------------------
# Scene
# ---------------------------------------------------------------------------

def clean_scene():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.cameras,
                 bpy.data.lights, bpy.data.node_groups, bpy.data.curves):
        for item in list(coll):
            coll.remove(item)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)


def collection(name):
    c = bpy.data.collections.get(name)
    if c is None:
        c = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(c)
    return c


# ---------------------------------------------------------------------------
# The fence piece
# ---------------------------------------------------------------------------

def build_fence(rnd):
    """Two chunky posts with soft, worn tops and two rails nailed to their front, a bit uneven."""
    geo = Geo()
    rail_y = -POST_W / 2 - RAIL_T / 2 + 0.0005    # the rails lie on the posts' front, half a millimetre in
    posts = []
    for p in POSTS:
        h, lean = p['h'], tan(radians(p['lean']))
        grooves = {side: [rnd.uniform(-0.75, -0.25), rnd.uniform(0.15, 0.7)] for side in ('+x', '-x', '+y', '-y')}
        flat = rounded_rect(POST_W / 2, POST_W / 2, POST_R, grooves=grooves, depth=0.0)
        grooved = rounded_rect(POST_W / 2, POST_W / 2, POST_R, grooves=grooves)
        # (z, scale, grain): a small chamfer at the foot, straight sides, a soft rounded top worn smoother
        rings = [(0.0, 0.965, 1.0), (0.004, 1.0, 1.0), (0.075, 1.0, 1.0), (h - 0.024, 1.0, 1.0), (h - 0.013, 0.975, 0.9),
                 (h - 0.0062, 0.915, 0.7), (h - 0.0019, 0.80, 0.45), (h, 0.62, 0.25)]
        verts, faces = p_loft(flat, grooved, rings)
        base = vary(rnd.choice(PAL['wood']), rnd, 0.06)
        wx, wy, wd = p['wear']
        cols = []
        for v in verts:
            top = smoothstep(h - 0.03, h, v.z)
            v.z += (p['tilt'][0] * v.x + p['tilt'][1] * v.y) * top          # the top is not quite level
            d = sqrt((v.x - wx) ** 2 + (v.y - wy) ** 2)
            v.z -= wd * max(0.0, 1.0 - d / 0.045) ** 2 * top               # one corner worn down
            c = mix(base, PAL['wood_bleached'], 0.18 * smoothstep(h - 0.06, h, v.z))   # sun-bleached top
            cols.append(tuple(x * (0.8 + 0.2 * smoothstep(0.0, 0.075, v.z)) for x in c))   # damp foot
            v.x += p['x'] + lean * v.z
        geo.add(verts, faces, base, cols=cols, grain=0.0)
        posts.append((p['x'], lean))

    for (x0, z0), (x1, z1) in RAILS:
        a, b = Vector((x0, rail_y, z0)), Vector((x1, rail_y, z1))
        d = (b - a).normalized()
        # local Z along the rail, Y up across it, X through it (front is -X, -Y in the scene)
        M = frame(a, Vector((0, 1, 0)), Vector((-d.z, 0.0, d.x)), d)
        L = (b - a).length
        grooves = {'-x': [rnd.uniform(-0.78, -0.55), rnd.uniform(0.55, 0.78)], '+x': [rnd.uniform(-0.4, 0.4)]}
        flat = rounded_rect(RAIL_T / 2, RAIL_H / 2, RAIL_R, grooves=grooves, depth=0.0)
        grooved = rounded_rect(RAIL_T / 2, RAIL_H / 2, RAIL_R, grooves=grooves)
        rings = [(0.0, 0.80, 0.0), (0.0025, 0.93, 0.0), (0.007, 1.0, 1.0),
                 (L - 0.007, 1.0, 1.0), (L - 0.0025, 0.93, 0.0), (L, 0.80, 0.0)]
        verts, faces = p_loft(flat, grooved, rings)
        geo.add(verts, faces, vary(rnd.choice(PAL['wood']), rnd, 0.06), mat=M, grain=1.0)
        # a nail where the rail crosses each post's centre line
        k = (z1 - z0) / (x1 - x0)
        for xp, lp in posts:
            x = (xp + lp * (z0 - k * x0)) / (1 - lp * k)
            z = z0 + k * (x - x0)
            v, f = p_lathe(NAIL, segs=12)
            geo.add(v, f, PAL['nail'], mat=T(x, rail_y - RAIL_T / 2, z) @ rot(pi / 2, 0, 0))

    lo, hi = geo.bounds()
    geo.move(Vector((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z)))   # origin on the ground under the middle
    return geo


# ---------------------------------------------------------------------------
# The tin bucket
# ---------------------------------------------------------------------------

def r_wall(z):
    """Outer radius of the plain side wall at height z."""
    return B_R0 + (B_R1 - B_R0) * z / B_H


def r_out(z):
    """Outer radius of the side wall at height z, the pressed ribs included."""
    r = r_wall(z)
    for zr in RIBS:
        t = (z - zr) / RIB_W
        if abs(t) < 1.0:
            r += RIB_H * cos(t * pi / 2) ** 2
    return r


def bucket_profile():
    """(radius, height) from the middle of the underside, round the bottom bead, up the outside,
    over the rolled rim, and down the inside to the middle of the floor."""
    prof = [(0.0, 0.0045), (0.090, 0.0045)]          # the underside is a little recessed: the bead stands
    cx, cz, rr = 0.0988, 0.0046, 0.0046              # bottom bead, where the floor is folded into the wall
    for a in (-150, -110, -90, -55, -15, 30, 75):
        prof.append((cx + rr * cos(radians(a)), cz + rr * sin(radians(a))))
    for zr in RIBS:                                   # pressed ribs
        for t in (-1.0, -0.5, 0.0, 0.5, 1.0):
            z = zr + t * RIB_W
            prof.append((r_out(z), z))
    rc, zc = B_R1 - B_T + RIM_R, B_H - RIM_R         # rolled rim: its inside is flush with the inner wall
    a0 = -acos((B_T - RIM_R) / RIM_R)                # where the outer wall runs into it
    for k in range(12):
        a = a0 + (pi - a0) * k / 11
        prof.append((rc + RIM_R * cos(a), zc + RIM_R * sin(a)))
    prof += [(r_wall(FLOOR + 0.007) - B_T, FLOOR + 0.007),       # inner wall, a small round corner, the floor
             (r_wall(FLOOR + 0.0018) - B_T - 0.0019, FLOOR + 0.0018),
             (r_wall(FLOOR) - B_T - 0.0058, FLOOR), (0.0, FLOOR)]
    return prof


def bail_path(theta):
    """The wire handle's centre line, a radius per point, and the slice of points along its arc.

    The handle turns on the axis through the two ears; theta is its angle from upright,
    towards the bucket's front. Each end leaves its ear outwards and bends into a
    squarish arc with a grip sleeve in the middle.
    """
    A = Vector((cos(EAR_TURN), sin(EAR_TURN), 0.0))        # from the left ear to the right ear
    F = Vector((A.y, -A.x, 0.0))                           # where it hangs: the front, a little to the left
    D = Vector((0.0, 0.0, cos(theta))) + F * sin(theta)
    E = Vector((0.0, 0.0, EAR_Z))
    wall = r_wall(EAR_Z)
    a = wall + EAR_DOME + WIRE_R + 0.001                   # half the span: just clear of the ears
    rb = 0.0045                                            # bend radius where the wire leaves an ear

    # the squarish arc in its own (u, v) plane, without its ends (the bends replace them)
    dense = []
    for i in range(1201):
        f = pi * i / 1200
        c, s = cos(f), sin(f)
        p = Vector((a * math.copysign(abs(c) ** (2 / BAIL_N), c), BAIL_H * abs(s) ** (2 / BAIL_N)))
        if p.y >= rb:
            dense.append(p)
    lengths, turning = [0.0], [0.0]
    for i in range(1, len(dense)):
        lengths.append(lengths[-1] + (dense[i] - dense[i - 1]).length)
        if i < len(dense) - 1:
            d0, d1 = dense[i] - dense[i - 1], dense[i + 1] - dense[i]
            turning.append(turning[-1] + abs(math.atan2(d0.x * d1.y - d0.y * d1.x, d0.dot(d1))))
    turning.append(turning[-1])
    lengths, turning = np.array(lengths), np.array(turning)
    total, mid = lengths[-1], lengths[-1] / 2
    # stations spaced by length and by turning, so the bends get more of them than the straight runs
    weight = lengths / total + turning / turning[-1]
    even = np.interp(np.linspace(0.0, weight[-1], 27), weight, lengths)
    ends = (mid - GRIP_L / 2, mid + GRIP_L / 2)
    extra = [mid + sg * e for sg in (-1, 1) for e in (GRIP_L / 2 + 0.0004, GRIP_L / 2, GRIP_L / 2 - 0.0035)]
    stations = sorted(extra + [s for s in even if min(abs(s - e) for e in ends) > 0.005])

    def at(s):
        j = max(0, min(np.searchsorted(lengths, s) - 1, len(dense) - 2))
        f = (s - lengths[j]) / max(lengths[j + 1] - lengths[j], 1e-12)
        uv = dense[j].lerp(dense[j + 1], min(max(f, 0.0), 1.0))
        return E + A * uv.x + D * uv.y

    def radius(s):
        inside = GRIP_L / 2 - abs(s - mid)                 # how far inside the grip sleeve
        return WIRE_R if inside < -1e-9 else GRIP_R * (0.75 + 0.25 * smoothstep(0.0, 0.0035, inside))

    def ear_end(sign):
        """From inside the ear outwards, bending into the arc (sign -1: the other ear, same order)."""
        C = E + A * (sign * (a - rb)) + D * rb
        pts = [E + A * (sign * (wall + 0.0015))]
        pts += [C - D * (rb * cos(radians(b))) + A * (sign * rb * sin(radians(b))) for b in (0, 30, 60)]
        return pts

    start, end = ear_end(1), ear_end(-1)[::-1]
    arc = [at(s) for s in stations]
    points = start + arc + end
    radii = [WIRE_R] * len(start) + [radius(s) for s in stations] + [WIRE_R] * len(end)
    return points, radii, slice(len(start), len(start) + len(arc))


def clearance(points, radii):
    """The smallest gap between the handle and the bucket's side wall."""
    return min(Vector((p.x, p.y)).length - r - r_out(p.z) for p, r in zip(points, radii))


def hang_angle(gap=0.0015):
    """Let the handle down from horizontal until it would come closer than ``gap`` to the wall."""
    best = radians(90)
    for k in range(1, 161):
        theta = radians(90 + 0.5 * k)
        points, radii, arc = bail_path(theta)
        if clearance(points[arc], radii[arc]) < gap:
            break
        best = theta
    return best


def build_bucket():
    """Galvanized tin bucket: open at the top, its inside and floor kept, a wire handle resting on its side."""
    geo = Geo()
    verts, faces = p_lathe(bucket_profile(), segs=B_SEGS)
    rim = B_H - 2 * RIM_R - 0.0005
    cols = [PAL['tin_rim'] if v.z > rim and Vector((v.x, v.y)).length > B_R1 - B_T - 0.001 else PAL['tin']
            for v in verts]
    geo.add(verts, faces, PAL['tin'], cols=cols)

    theta = hang_angle()
    points, radii, arc = bail_path(theta)
    sides = 8
    verts, faces = p_tube(points, radii, sides=sides, cap_start=True, cap_end=True)
    ring_cols = [PAL['grip'] if r > WIRE_R * 1.3 else PAL['wire'] for r in radii]
    cols = [c for c in ring_cols for _ in range(sides)] + [ring_cols[-1]]
    geo.add(verts, faces, PAL['wire'], cols=cols)
    log(f'bucket handle hangs at {math.degrees(theta):.1f} degrees from upright, '
        f'{clearance(points[arc], radii[arc]) * 1000:.1f} mm off the wall')

    A = Vector((cos(EAR_TURN), sin(EAR_TURN), 0.0))
    slope = atan((B_R1 - B_R0) / B_H)
    up = Vector((0, 0, 1))
    for sign in (1, -1):
        radial = A * sign
        normal = radial * cos(slope) - up * sin(slope)          # the wall's outward normal
        tangent = up.cross(radial).normalized()
        origin = Vector((0, 0, EAR_Z)) + radial * r_wall(EAR_Z)
        v, f = p_lathe(EAR_PROFILE, segs=14)
        geo.add(v, f, PAL['tin'], mat=frame(origin, tangent, normal.cross(tangent), normal))
    return geo


# ---------------------------------------------------------------------------
# Washable parts: naming, UVs, ambient occlusion
# ---------------------------------------------------------------------------

# Part key -> (label for the game UI, material, shading).
PARTS = {
    'fence': ('Fence', dict(rough=0.74, detail='wood', bump=0.2), 'weighted'),
    'bucket': ('Bucket', dict(rough=0.4, metal=0.6, detail='tin'), 'weighted'),
}


def make_part(key, geo, coll):
    label, mat_args, shading = PARTS[key]
    mat = new_material(f'wash_{key}', **mat_args)
    ob = geo.build(f'wash:{key}', coll, mat, normals=shading)
    ob.data.name = f'wash_{key}'
    ob['washPart'] = key
    ob['washLabel'] = label
    return ob


def select_only(ob):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


def box_project_uv(me, layer, scale=4.0):
    """UVMap: world-scale box projection, so tiling textures keep one size everywhere."""
    data = layer.data
    for poly in me.polygons:
        n = poly.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if ax == 0:
                uv = (co.y * (1 if n.x > 0 else -1), co.z)
            elif ax == 1:
                uv = (co.x * (-1 if n.y > 0 else 1), co.z)
            else:
                uv = (co.x, co.y * (1 if n.z > 0 else -1))
            data[li].uv = (uv[0] * scale, uv[1] * scale)


def part_area(me):
    return sum(p.area for p in me.polygons)


def mask_size(area):
    """Suggested mask (and AO) resolution: about 700 texels per metre, a power of two."""
    x = sqrt(area / 0.6) * 700.0
    return int(max(128, min(1024, 2 ** round(math.log2(max(x, 1.0))))))


def unwrap_uv2(ob):
    """UVMap for textures, UV2 for the dirt mask: every face its own place, no overlaps.

    Layers are addressed by index: Python references to them go stale once
    edit mode rebuilds the mesh. UVMap (index 0) stays the active and render
    layer, so the exporter writes it as TEXCOORD_0 and UV2 as TEXCOORD_1.
    """
    me = ob.data
    box_project_uv(me, me.uv_layers.new(name='UVMap'))
    me.uv_layers.new(name='UV2')
    me.uv_layers.active_index = me.uv_layers.find('UV2')
    size = mask_size(part_area(me))
    select_only(ob)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=radians(60), island_margin=0.0, area_weight=0.0,
                             correct_aspect=True, scale_to_bounds=False)
    # The margin pads every island, so 2 texels each keeps islands at least 4 texels apart at the mask size.
    bpy.ops.uv.pack_islands(rotate=True, rotate_method='ANY', scale=True, margin_method='FRACTION',
                            margin=2.0 / size, shape_method='AABB')
    bpy.ops.object.mode_set(mode='OBJECT')
    me.uv_layers.active_index = me.uv_layers.find('UVMap')
    me.uv_layers['UVMap'].active_render = True
    ob['washMask'] = size
    log(f'{ob.name}: UV2 {size}px, {part_area(me):.3f} m2')
    return size


def uv2_report(ob, res=512):
    """Check UV2: (cells covered by two different faces, share of the square in use, UVs outside 0..1)."""
    clash = uv2_overlap_cells(ob, res)
    me = ob.data
    co = np.empty(len(me.loops) * 2, dtype=np.float32)
    me.uv_layers['UV2'].data.foreach_get('uv', co)
    outside = int(((co < -1e-4) | (co > 1 + 1e-4)).sum())
    used = 0.0
    uv = co.reshape(-1, 2)
    for tri in me.loop_triangles:
        (ax, ay), (bx, by), (cx, cy) = uv[list(tri.loops)]
        used += abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2
    return clash, used, outside


def uv2_overlap_cells(ob, res=512):
    """Rasterise UV2 triangles into a grid; count cells covered by two different faces."""
    me = ob.data
    uv = me.uv_layers['UV2'].data
    me.calc_loop_triangles()
    owner = np.full((res, res), -1, dtype=np.int64)
    clash = 0
    for tri in me.loop_triangles:
        pts = [uv[li].uv for li in tri.loops]
        (ax, ay), (bx, by), (cx, cy) = [(p.x * res, p.y * res) for p in pts]
        x0, x1 = max(int(min(ax, bx, cx)), 0), min(int(max(ax, bx, cx)) + 1, res)
        y0, y1 = max(int(min(ay, by, cy)), 0), min(int(max(ay, by, cy)) + 1, res)
        if x1 <= x0 or y1 <= y0:
            continue
        d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(d) < 1e-12:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
        l1 = ((by - cy) * (gx - cx) + (cx - bx) * (gy - cy)) / d
        l2 = ((cy - ay) * (gx - cx) + (ax - cx) * (gy - cy)) / d
        inside = (l1 > 0.02) & (l2 > 0.02) & (1 - l1 - l2 > 0.02)
        cells = owner[y0:y1, x0:x1]
        clash += int((inside & (cells >= 0) & (cells != tri.polygon_index)).sum())
        cells[inside] = tri.polygon_index
    return clash


def gltf_output_group():
    """The node group Blender's glTF exporter reads the occlusion map from."""
    g = bpy.data.node_groups.get('glTF Material Output')
    if g is None:
        g = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
        g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
        g.nodes.new('NodeGroupInput')
    return g


def bake_ao(ob, size, samples):
    """Ambient occlusion from the part itself and the ground, baked into the part's UV2."""
    key = ob['washPart']
    img = bpy.data.images.new(f'ao_{key}', size, size, alpha=False, float_buffer=False, is_data=True)
    nt = ob.data.materials[0].node_tree
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    tex.location = (-700, -500)
    uvn = nt.nodes.new('ShaderNodeUVMap')
    uvn.uv_map = 'UV2'
    uvn.location = (-950, -500)
    nt.links.new(uvn.outputs['UV'], tex.inputs['Vector'])
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    sep.location = (-450, -500)
    nt.links.new(tex.outputs['Color'], sep.inputs['Color'])
    grp = nt.nodes.new('ShaderNodeGroup')
    grp.node_tree = gltf_output_group()
    grp.location = (-200, -500)
    nt.links.new(sep.outputs['Red'], grp.inputs['Occlusion'])
    nt.nodes.active = tex
    select_only(ob)
    scene = bpy.context.scene
    scene.cycles.samples = samples
    me = ob.data
    me.uv_layers.active_index = me.uv_layers.find('UV2')
    bpy.ops.object.bake(type='AO', uv_layer='UV2', margin=4, margin_type='EXTEND', use_clear=True,
                        target='IMAGE_TEXTURES')
    me.uv_layers.active_index = me.uv_layers.find('UVMap')
    # soften the sampling noise a little; the bake margins keep islands from bleeding
    px = np.empty(size * size * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    a = px.reshape(size, size, 4)
    p = np.pad(a[:, :, 0], 1, mode='edge')
    k = (p[:-2, :-2] + 2 * p[:-2, 1:-1] + p[:-2, 2:] + 2 * p[1:-1, :-2] + 4 * p[1:-1, 1:-1]
         + 2 * p[1:-1, 2:] + p[2:, :-2] + 2 * p[2:, 1:-1] + p[2:, 2:]) / 16.0
    a[:, :, 0] = a[:, :, 1] = a[:, :, 2] = k
    a[:, :, 3] = 1.0
    img.pixels.foreach_set(a.ravel())
    img.pack()
    return img


# ---------------------------------------------------------------------------
# Export and check
# ---------------------------------------------------------------------------

def export_glb(root, parts):
    for ob in parts:
        if 'Grain' in ob.data.attributes:            # render-only, not for the game
            ob.data.attributes.remove(ob.data.attributes['Grain'])
        simplify_for_export(ob.data.materials[0])
    for o in bpy.context.view_layer.objects:
        o.select_set(o == root or o in parts)
    os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
    want = dict(
        filepath=GLB_PATH, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
        export_texcoords=True, export_normals=True, export_tangents=False, export_materials='EXPORT',
        export_vertex_color='MATERIAL', export_all_vertex_colors=False, export_extras=True,
        export_cameras=False, export_lights=False, export_animations=False, export_skins=False, export_morph=False,
        export_image_format='WEBP', export_image_quality=90,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14, export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12, export_draco_color_quantization=10)
    known = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    skipped = [k for k in want if k not in known]
    if skipped:
        log('exporter does not know', skipped)
    bpy.ops.export_scene.gltf(**{k: v for k, v in want.items() if k in known})
    log(f'exported {os.path.relpath(GLB_PATH, REPO)} ({os.path.getsize(GLB_PATH) / 1e6:.3f} MB)')


def read_glb_json(path):
    with open(path, 'rb') as f:
        data = f.read()
    magic, _, _ = struct.unpack_from('<III', data, 0)
    assert magic == 0x46546C67, 'not a GLB'
    length, kind = struct.unpack_from('<II', data, 12)
    assert kind == 0x4E4F534A
    return json.loads(data[20:20 + length])


def check_glb(path):
    """Read the written file back: hierarchy, node transforms, extras, UV sets, colours, occlusion maps."""
    g = read_glb_json(path)
    nodes = g.get('nodes', [])
    problems = []
    roots = [nodes[i].get('name') for i in g['scenes'][g.get('scene', 0)]['nodes']]
    if roots != ['props']:
        problems.append(f'root nodes {roots}, not ["props"]')
    for node in nodes:
        name = node.get('name', '')
        kids = [nodes[i].get('name') for i in node.get('children', [])]
        if any(k in node for k in ('rotation', 'scale', 'matrix')):
            problems.append(f'{name}: rotation, scale or matrix on the node')
        line = f'node {name}: translation {node.get("translation", [0, 0, 0])}'
        if kids:
            line += f', children {kids}'
        if 'mesh' in node:
            prims = g['meshes'][node['mesh']]['primitives']
            if len(prims) != 1:
                problems.append(f'{name}: {len(prims)} primitives, not 1')
            prim = prims[0]
            attrs = prim.get('extensions', {}).get('KHR_draco_mesh_compression', {}).get('attributes', prim['attributes'])
            mat = g['materials'][prim['material']]
            pos = g['accessors'][prim['attributes']['POSITION']]
            occ = mat.get('occlusionTexture', {})
            line += (f', extras {node.get("extras")}, attributes {sorted(attrs)}, material {mat.get("name")} '
                     f'(occlusion texCoord {occ.get("texCoord")}), bounds {pos["min"]} .. {pos["max"]}')
            for need in ('TEXCOORD_1', 'COLOR_0'):
                if need not in attrs:
                    problems.append(f'{name}: no {need}')
            if occ.get('texCoord') != 1:
                problems.append(f'{name}: occlusion map not on TEXCOORD_1')
            if not node.get('extras', {}).get('washPart'):
                problems.append(f'{name}: no washPart extra')
        log(line)
    log('extensions used', g.get('extensionsUsed'), 'required', g.get('extensionsRequired'))
    for p in problems:
        log('PROBLEM', p)
    return not problems


# ---------------------------------------------------------------------------
# Studio: camera, light, backdrop, render (the warm look of the cottage previews)
# ---------------------------------------------------------------------------

def setup_render_device():
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    if opt('--cpu'):
        scene.cycles.device = 'CPU'
        return
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == 'METAL'
        scene.cycles.device = 'GPU'
    except Exception as exc:  # CPU is fine, only slower
        log('GPU not available, rendering on CPU:', exc)


def build_studio(coll):
    """Cream-peach backdrop (its floor is also the ground for the AO bake), golden sun from the left,
    a soft neutral fill and a golden rim light, as in cottage.py."""
    scene = bpy.context.scene
    g = Geo()
    pts = [(-8.0, 0.0)]
    for i in range(1, 25):
        a = (pi / 2) * i / 24
        pts.append((3.0 + 2.5 * sin(a), 2.5 - 2.5 * cos(a)))
    pts.append((5.5, 9.0))
    verts, faces = [], []
    for xs in (-9.0, 9.0):
        for y, z in pts:
            verts.append(Vector((xs, y, z - TABLE_TOP)))
    n = len(pts)
    for i in range(n - 1):
        faces.append((i, n + i, n + i + 1, i + 1))
    back = bpy.data.materials.new('backdrop')
    bsdf = back.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = lin('#f2d0b8') + (1.0,)
    bsdf.inputs['Roughness'].default_value = 1.0
    g.add(verts, faces, (1, 1, 1))
    g.build('backdrop', coll, back)

    # A turntable like cottage.py's: a maple rim round the top, here earthy brown (the pig stands in mud), so
    # the props' own colours show. The props stand on the top (z = 0), which is also their ground in the AO bake.
    prof = [(0, 0), (0.975, 0), (0.994, 0.006), (1.0, 0.022), (1.0, 0.098), (0.996, 0.112),
            (0.986, 0.119), (0.962, 0.1205), (0, 0.1205)]
    g = Geo()
    g.add(*p_lathe(prof, segs=160), lin('#e2b37b'), mat=T(0, 0, -TABLE_TOP))
    g.build('turntable_rim', coll, new_material('turntable_maple', rough=0.42))
    g = Geo()
    g.add(*p_lathe([(0.945, 0.0), (0.0, 0.0)], segs=160), lin('#5b4130'), smooth=False)
    g.build('turntable_top', coll, new_material('turntable_top', rough=0.85), normals='flat')

    world = bpy.data.worlds.new('studio')
    scene.world = world
    bg = world.node_tree.nodes.get('Background')
    bg.inputs['Color'].default_value = lin('#f7e3cf') + (1.0,)
    bg.inputs['Strength'].default_value = 0.35

    def light(name, kind, loc, target, energy, color, size=1.0, angle=None):
        data = bpy.data.lights.new(name, kind)
        data.energy = energy
        data.color = color
        if kind == 'AREA':
            data.size = size
            data.shape = 'DISK'
        if kind == 'SUN' and angle is not None:
            data.angle = angle
        ob = bpy.data.objects.new(name, data)
        ob.location = loc
        ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        coll.objects.link(ob)

    light('sun', 'SUN', (-2.7, -2.4, 2.7), (0, 0, 0.3), 4.2, lin('#ffd6a0'), angle=radians(7))
    light('fill', 'AREA', (2.6, -3.2, 1.6), (0, 0, 0.35), 120.0, lin('#fff0e0'), size=3.0)
    light('rim', 'AREA', (-1.6, 2.6, 2.8), (0, 0, 0.5), 520.0, lin('#ffcf94'), size=1.6)

    cam = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    cam.data.lens = 50
    cam.data.sensor_width = 36
    coll.objects.link(cam)
    scene.camera = cam
    scene.render.resolution_x = 1536
    scene.render.resolution_y = 1024
    scene.render.resolution_percentage = 50 if FAST else 100
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.cycles.use_adaptive_sampling = True
    scene.view_settings.view_transform = 'Khronos PBR Neutral'
    scene.view_settings.look = 'None'
    return cam


def aim(cam, target, dist, elev, azim):
    target = Vector(target)
    elev, azim = radians(elev), radians(azim)
    cam.location = target + Vector((sin(azim) * cos(elev), -cos(azim) * cos(elev), sin(elev))) * dist
    cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()


def render_view(parts, cam, view, path):
    """Render the parts at the view's spots, then put them back where the GLB has them."""
    scene = bpy.context.scene
    for ob in parts:
        x, y, turn = view['at'][ob['washPart']]
        ob.location = (x, y, 0.0)
        ob.rotation_euler = (0.0, 0.0, radians(turn))
    aim(cam, *view['cam'])
    scene.cycles.samples = SAMPLES
    scene.render.filepath = path
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    log('rendering', os.path.basename(path), f'{SAMPLES} samples')
    bpy.ops.render.render(write_still=True)
    log('rendered', path)
    for ob in parts:
        ob.location = PLACE[ob['washPart']]
        ob.rotation_euler = (0.0, 0.0, 0.0)


def add_pig(view):
    """The pig from public/models/pig.glb, where the game stands it: only to judge the props' size."""
    group = bpy.data.node_groups.get('glTF Material Output')
    if group:   # the importer would reuse ours and miss the sockets it expects
        group.name = 'glTF Material Output (props)'
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=PIG_GLB)
    x, y, turn = view['at']['pig']
    for ob in bpy.data.objects:
        if ob not in before and ob.parent is None:
            ob.rotation_mode = 'XYZ'   # the glTF importer leaves objects in quaternion mode
            ob.location = (x, y, 0.0)
            ob.rotation_euler = (0.0, 0.0, radians(turn))


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def size_text(ob):
    """The part's bounding box around its node, in three.js axes (x, y up, z towards the front)."""
    co = np.array([tuple(v.co) for v in ob.data.vertices])
    lo, hi = co.min(0), co.max(0)
    x, y, z = (lo[0], hi[0]), (lo[2], hi[2]), (-hi[1], -lo[1])
    return (f'x {x[0]:+.3f}..{x[1]:+.3f}, y {y[0]:+.3f}..{y[1]:+.3f}, z {z[0]:+.3f}..{z[1]:+.3f} '
            f'({x[1] - x[0]:.3f} x {y[1] - y[0]:.3f} x {z[1] - z[0]:.3f} m)')


def main():
    clean_scene()
    setup_render_device()
    coll = collection('props')
    studio = collection('studio')

    root = bpy.data.objects.new('props', None)
    coll.objects.link(root)
    parts = [make_part('fence', build_fence(random.Random(7)), coll),
             make_part('bucket', build_bucket(), coll)]
    for ob in parts:
        ob.location = PLACE[ob['washPart']]
        ob.parent = root
        log(f'{ob.name}: {tri_count(ob.data)} triangles, {len(ob.data.vertices)} vertices; {size_text(ob)}')

    cam = build_studio(studio)
    for ob in parts:
        unwrap_uv2(ob)
    bad = []
    if CHECK:
        for ob in parts:
            clash, used, outside = uv2_report(ob)
            log(f'check {ob.name}: overlapping cells {clash}, UVs outside 0..1: {outside}, '
                f'square in use {used:.0%}')
            if clash or outside:
                bad.append(ob.name)
        log('UV2 check:', 'clean, no overlaps' if not bad else f'PROBLEMS in {", ".join(bad)}')
    if not NO_BAKE:
        bpy.context.scene.world.light_settings.distance = 0.15
        for ob in parts:
            bake_ao(ob, ob['washMask'], 48 if FAST else 256)
        log('AO baked for', len(parts), 'parts')

    if BLEND_PATH:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(BLEND_PATH))
    media = find_media_dir()
    out = os.path.join(media, 'pig') if media else None
    if not NO_RENDER and out:
        os.makedirs(out, exist_ok=True)
        render_view(parts, cam, PREVIEW, os.path.join(out, 'props-preview.png'))
    ok = not bad   # a failed UV2 check still bakes, renders and exports, to look at, but ends with status 1
    if not NO_EXPORT:
        export_glb(root, parts)
        ok = check_glb(GLB_PATH) and ok
    if WITH_PIG and not NO_RENDER and out:
        add_pig(WITH_PIG_VIEW)
        render_view(parts, cam, WITH_PIG_VIEW, os.path.join(out, 'props-with-pig.png'))
    log('done' if ok else 'done, with problems')
    if not ok:
        sys.exit(1)


main()
