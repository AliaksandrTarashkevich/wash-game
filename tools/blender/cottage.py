"""Cottage diorama for wash-game level 3, built from code in Blender 5.3.

Run from the repository root:

    blender --background --python tools/blender/cottage.py

Options go after a double dash, for example
``blender --background --python tools/blender/cottage.py -- --fast --no-bake``:

    --fast         half-size render, 32 samples, 48-sample AO bake, no side-by-side
    --no-bake      skip the ambient-occlusion bake
    --no-export    do not write public/models/cottage.glb
    --no-render    skip the preview render and the side-by-side picture
    --check        report UV2 per part: overlaps, UVs outside 0..1, share in use
    --pack SHAPE   UV2 packing: aabb (default, seconds), convex or concave (slow)
    --stage N      build only up to stage N: 1 shell, 2 house details, 3 garden
    --name NAME    file name of the preview render (default cottage-preview.png)
    --samples N    render samples (default 256, 32 with --fast)
    --res PCT      render size in percent of 1536x1024 (default 100, 50 with --fast)
    --cpu          render and bake on the CPU instead of the GPU (Metal)
    --blend PATH   also save the scene as a .blend file, for inspection

Camera and look (for checking details and tuning; defaults match cottage-A):

    --close                          close look at the house front, no depth of field
    --target X,Y,Z --dist D          any close look (Blender Z-up coordinates), with
        --elev DEG --azim DEG        elevation and azimuth; --elev/--dist/--azim
                                     also move the main camera
    --view NAME --look NAME          colour management (default Khronos PBR Neutral)
    --exposure EV                    exposure (default 0)
    --backdrop HEX                   backdrop colour (sRGB hex)
    --sun W --fill W --rim W         light strengths
    --ambient S                      world (ambient) strength

Output:
    public/models/cottage.glb                        the diorama, Draco-compressed
    <media>/007-wash-game/cottage/<name>             preview render, 1536x1024
    <media>/007-wash-game/cottage/cottage-vs-concept.png

The media folder is found by walking up from the repository to a folder that
holds media/007-wash-game; set WASH_MEDIA_DIR to override.

Conventions (see docs/art/cottage.md):
- Every washable part is one mesh object named ``wash:<part>``, with one
  material, a second UV layer ``UV2`` without overlaps (TEXCOORD_1, ``uv1`` in
  three.js) and ambient occlusion baked into UV2 (the material's occlusion map).
- Everything else (plants, glass, turntable, roof boards) has no prefix.
- Colours are given as sRGB hex for readability and converted to linear
  before they reach a shader or a colour attribute.
- Blender is Z-up; the glTF exporter converts to Y-up. The house front faces
  -Y here, which becomes +Z in three.js.
"""

import math
import os
import random
import sys
import time
from collections import defaultdict
from math import atan2, cos, pi, radians, sin, sqrt, tan

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, geometry, noise

T0 = time.time()


def log(*parts):
    print(f'[cottage {time.time() - T0:6.1f}s]', *parts, flush=True)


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
STAGE = opt('--stage', 9)
RENDER_NAME = opt('--name', 'cottage-preview.png')
SAMPLES = opt('--samples', 32 if FAST else 256)
BLEND_PATH = opt('--blend', '')
CHECK = opt('--check')
PACK = opt('--pack', 'aabb').upper()   # UV2 packing shape: aabb, convex or concave

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(HERE, '..', '..'))
GLB_PATH = os.path.join(REPO, 'public', 'models', 'cottage.glb')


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
# Dimensions (metres = scene units). The turntable has the wall level's height and
# rim, but is wider: an open lawn round the house, with room to run all round it.
# ---------------------------------------------------------------------------

TABLE_R = 1.2
TOP = 0.1209          # top of the walnut disc, as in buildTurntable (props.ts)
TOP_R = TABLE_R - 0.055
G = TOP + 0.012       # garden ground: top of the lawn. House heights are above G.
LAWN_R = 1.05

# Main block: tall, gable to the front (right in the camera view).
MX0, MX1, MY0, MY1 = 0.02, 0.50, -0.17, 0.41
M_EAVE, M_PITCH = 0.44, radians(50)
# Wing: lower, eaves to the front (left in the camera view).
WX0, WY0, WY1 = -0.44, -0.12, 0.36
W_EAVE, W_PITCH = 0.27, radians(42)
# Porch gable over the door, on the wing's front.
PX0, PX1 = -0.23, -0.01
P_PROJ, P_PITCH = 0.012, radians(55)
P_BACK = WY0 + 0.22

# Roof build-up.
T_DECK = 0.007                     # roof boards under the tiles
T_TILE = 0.0085                    # tile thickness
TILE_W, TILE_L, TILE_E = 0.054, 0.068, 0.041  # width, length, exposed length
TILE_GAP = 0.0042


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
    'plaster': lin('#efd9a6'),
    'timber': lin('#7b4f31'),
    'timber_dark': lin('#5e3a22'),
    'tile': [lin(c) for c in ('#c0603d', '#b25439', '#cf7349', '#9e4a33', '#c96b45', '#a85a3c', '#d48058')],
    'deck': lin('#7b573c'),
    'stone': [lin(c) for c in ('#948f86', '#a8a195', '#827b70', '#b3aa9a', '#6f6a63', '#9a9184', '#8a8070')],
    'mortar': lin('#b9b1a2'),
    'sage': lin('#86a184'),
    'sage_dark': lin('#6f8c6e'),
    'frame': lin('#80583a'),
    'glass': lin('#ffb85c'),
    'curtain': lin('#f4ead6'),
    'iron': lin('#3b3229'),
    'brass': lin('#c9a24e'),
    'mailbox': lin('#a8503a'),
    'maple': lin('#e2b37b'),     # honey maple, the same as the m1 turntable
    'walnut': lin('#6b2f17'),
    'lawn': [lin(c) for c in ('#5e7d32', '#6d8c3a', '#53722b', '#7a9443')],
    'soil': lin('#5b4130'),
    'path': [lin(c) for c in ('#8f877b', '#857d71', '#9a9083', '#7b7469', '#938a7c')],
    'pot': [lin(c) for c in ('#c8734a', '#bd6a43', '#cf7c52')],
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


def S(sx, sy=None, sz=None):
    sy = sx if sy is None else sy
    sz = sx if sz is None else sz
    return Matrix.Diagonal((sx, sy, sz, 1.0))


def bm_lists(bm):
    bm.verts.index_update()
    verts = [v.co.copy() for v in bm.verts]
    faces = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return verts, faces


def p_box(sx, sy, sz, bevel=0.0, segs=2):
    """Box centred on the origin, optionally with rounded edges."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * sx, v.co.y * sy, v.co.z * sz))
    if bevel > 0:
        b = min(bevel, 0.45 * min(sx, sy, sz))
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=b, offset_type='OFFSET',
                        segments=segs, profile=0.5, affect='EDGES', clamp_overlap=True)
    return bm_lists(bm)


def p_prism(poly, z0, z1, cap_bottom=True, cap_top=True, inset=0.0, inset_h=0.0):
    """Extrude a 2D polygon (counter-clockwise, in XY) from z0 to z1.

    With ``inset`` the top gets a small chamfer ring: the outline sits at
    z1 - inset_h and the top face is inset by ``inset``.
    """
    n = len(poly)
    verts = [Vector((x, y, z0)) for x, y in poly]
    top_z = z1 - inset_h if inset > 0 else z1
    verts += [Vector((x, y, top_z)) for x, y in poly]
    faces = []
    if cap_bottom:
        faces.append(tuple(reversed(range(n))))
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n + j, n + i))
    if inset > 0:
        cx = sum(p[0] for p in poly) / n
        cy = sum(p[1] for p in poly) / n
        inner = []
        for x, y in poly:
            d = Vector((cx - x, cy - y))
            L = d.length
            k = min(inset, 0.45 * L) / L if L > 1e-9 else 0.0
            inner.append(Vector((x + d.x * k, y + d.y * k, z1)))
        verts += inner
        for i in range(n):
            j = (i + 1) % n
            faces.append((n + i, n + j, 2 * n + j, 2 * n + i))
        if cap_top:
            faces.append(tuple(range(2 * n, 3 * n)))
    elif cap_top:
        faces.append(tuple(range(n, 2 * n)))
    return verts, faces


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


def p_ico(subdiv=1, radius=1.0):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=radius)
    return bm_lists(bm)


def p_halftube(R, r, L, a0=0.0, a1=pi, segs=10):
    """Curved shell along X: an arc from a0 to a1 in the YZ plane, outer radius R, inner r."""
    verts, faces = [], []
    m = segs + 1
    for x in (-L / 2, L / 2):
        for rad in (R, r):
            for k in range(m):
                a = a0 + (a1 - a0) * k / segs
                verts.append(Vector((x, rad * cos(a), rad * sin(a))))

    def idx(xi, ri, k):
        return (xi * 2 + ri) * m + k

    for k in range(segs):
        faces.append((idx(0, 0, k), idx(0, 0, k + 1), idx(1, 0, k + 1), idx(1, 0, k)))
        faces.append((idx(0, 1, k), idx(1, 1, k), idx(1, 1, k + 1), idx(0, 1, k + 1)))
        faces.append((idx(0, 0, k), idx(0, 1, k), idx(0, 1, k + 1), idx(0, 0, k + 1)))
        faces.append((idx(1, 0, k), idx(1, 0, k + 1), idx(1, 1, k + 1), idx(1, 1, k)))
    faces.append((idx(0, 0, 0), idx(1, 0, 0), idx(1, 1, 0), idx(0, 1, 0)))
    faces.append((idx(0, 0, segs), idx(0, 1, segs), idx(1, 1, segs), idx(1, 0, segs)))
    return verts, faces


def beam_between(geo, p, q, w, h, col, bevel=0.002, up=Vector((0, 0, 1))):
    """A box from point p to point q with a w x h cross-section."""
    d = q - p
    x = d.normalized()
    y = up.cross(x)
    if y.length < 1e-6:
        y = Vector((0, 1, 0)).cross(x)
    y.normalize()
    z = x.cross(y)
    v, f = p_box(d.length, w, h, bevel=bevel)
    geo.add(v, f, col, mat=frame((p + q) / 2, x, y, z))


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


class Geo:
    """Collects pieces of geometry with per-vertex colours for one mesh object."""

    def __init__(self):
        self.verts, self.faces, self.cols, self.smooth = [], [], [], []

    def add(self, verts, faces, col, mat=None, smooth=True, cols=None):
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
        return b

    def extend(self, other):
        b = len(self.verts)
        self.verts.extend(other.verts)
        self.cols.extend(other.cols)
        self.faces.extend(tuple(b + i for i in f) for f in other.faces)
        self.smooth.extend(other.smooth)

    def __bool__(self):
        return bool(self.faces)

    def build(self, name, coll, material=None, normals='smooth', recalc=False):
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(v) for v in self.verts], [], self.faces)
        me.update(calc_edges=True)
        if recalc:
            bm = bmesh.new()
            bm.from_mesh(me)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bm.to_mesh(me)
            bm.free()
        me.polygons.foreach_set('use_smooth', [s and normals != 'flat' for s in self.smooth])
        attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        attr.data.foreach_set('color', [c for col in self.cols for c in col])
        me.color_attributes.active_color = attr
        me.color_attributes.render_color_index = me.color_attributes.active_color_index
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


# ---------------------------------------------------------------------------
# Materials
# ---------------------------------------------------------------------------

def new_material(name, color=None, rough=0.6, metal=0.0, vcol=True, emit=None, emit_strength=0.0,
                 detail=None, bump=0.0, double_sided=False, sheen=0.0):
    """Principled material.

    The colour comes from the 'Col' attribute (vcol=True) or from ``color``.
    ``detail`` adds render-only texture (noise, wood grain) that is stripped
    before glTF export, so the game gets plain colours plus baked AO.
    """
    mat = bpy.data.materials.new(name)
    mat.use_backface_culling = not double_sided
    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links
    bsdf = nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if color is not None:
        bsdf.inputs['Base Color'].default_value = tuple(color[:3]) + (1.0,)
    base = None
    if vcol:
        ca = nodes.new('ShaderNodeVertexColor')
        ca.layer_name = 'Col'
        ca.location = (-700, 300)
        base = ca.outputs['Color']
        mat['vcol_node'] = ca.name
    elif detail:
        rgb = nodes.new('ShaderNodeRGB')
        rgb.outputs[0].default_value = tuple(color[:3]) + (1.0,)
        rgb.location = (-700, 300)
        base = rgb.outputs[0]
    if emit is not None:
        bsdf.inputs['Emission Color'].default_value = tuple(emit[:3]) + (1.0,)
        bsdf.inputs['Emission Strength'].default_value = emit_strength
    if sheen > 0:
        bsdf.inputs['Sheen Weight'].default_value = sheen
    mat['detail'] = detail or ''
    if detail and base is not None:
        base = add_detail(nt, base, detail, bump, bsdf)
    if base is not None:
        links.new(base, bsdf.inputs['Base Color'])
    return mat


def add_detail(nt, base, kind, bump, bsdf):
    """Render-only surface detail: modulates the base colour and adds bump."""
    nodes, links = nt.nodes, nt.links
    coord = nodes.new('ShaderNodeTexCoord')
    coord.location = (-1300, 0)
    if kind == 'wood':
        tex = nodes.new('ShaderNodeTexWave')
        tex.wave_type = 'BANDS'
        tex.bands_direction = 'Z'
        tex.inputs['Scale'].default_value = 26.0
        tex.inputs['Distortion'].default_value = 6.0
        tex.inputs['Detail'].default_value = 3.0
        links.new(coord.outputs['Object'], tex.inputs['Vector'])
        fac = tex.outputs['Fac']
        lo, hi = 0.82, 1.08
    elif kind == 'rings':
        tex = nodes.new('ShaderNodeTexWave')
        tex.wave_type = 'RINGS'
        tex.inputs['Scale'].default_value = 3.0
        tex.inputs['Distortion'].default_value = 7.0
        tex.inputs['Detail'].default_value = 4.0
        links.new(coord.outputs['Object'], tex.inputs['Vector'])
        fac = tex.outputs['Fac']
        lo, hi = 0.85, 1.07
    else:
        tex = nodes.new('ShaderNodeTexNoise')
        scale = {'plaster': 170.0, 'stone': 60.0, 'clay': 70.0, 'grass': 45.0, 'bark': 70.0}.get(kind, 60.0)
        tex.inputs['Scale'].default_value = scale
        tex.inputs['Detail'].default_value = 8.0
        tex.inputs['Roughness'].default_value = 0.6
        links.new(coord.outputs['Object'], tex.inputs['Vector'])
        fac = tex.outputs['Fac']
        lo, hi = {'plaster': (0.9, 1.06), 'grass': (0.75, 1.15), 'bark': (0.7, 1.15)}.get(kind, (0.85, 1.1))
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
    out = mul.outputs['Result']
    if kind == 'plaster':
        # large soft blotches in the colour, fine grain in the bump
        blot = nodes.new('ShaderNodeTexNoise')
        blot.inputs['Scale'].default_value = 7.0
        blot.inputs['Detail'].default_value = 4.0
        links.new(coord.outputs['Object'], blot.inputs['Vector'])
        rng = nodes.new('ShaderNodeMapRange')
        rng.inputs['To Min'].default_value = 0.9
        rng.inputs['To Max'].default_value = 1.05
        links.new(blot.outputs['Fac'], rng.inputs['Value'])
        mul2 = nodes.new('ShaderNodeMix')
        mul2.data_type = 'RGBA'
        mul2.blend_type = 'MULTIPLY'
        mul2.inputs['Factor'].default_value = 1.0
        links.new(out, mul2.inputs['A'])
        links.new(rng.outputs['Result'], mul2.inputs['B'])
        out = mul2.outputs['Result']
    if bump > 0:
        bp = nodes.new('ShaderNodeBump')
        bp.location = (-450, -200)
        bp.inputs['Strength'].default_value = bump
        bp.inputs['Distance'].default_value = 0.002
        links.new(fac, bp.inputs['Height'])
        links.new(bp.outputs['Normal'], bsdf.inputs['Normal'])
    return out


def simplify_for_export(mat):
    """Strip render-only detail: the colour attribute feeds Base Color directly.

    Sheen goes too: the glTF exporter writes the sheen tint at full strength and
    ignores the weight, which would frost leaves and flowers white in three.js.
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
    bsdf.inputs['Sheen Weight'].default_value = 0.0
    for key in ('vcol_node', 'detail'):
        if key in mat:
            del mat[key]


MATS = {}


def make_materials():
    M = MATS
    M['plaster'] = new_material('plaster', rough=0.85, detail='plaster', bump=0.55)
    M['timber'] = new_material('timber', rough=0.72, detail='wood', bump=0.15)
    M['tile'] = new_material('tile', rough=0.6, detail='clay', bump=0.12)
    M['deck'] = new_material('roof_boards', rough=0.8, detail='wood', bump=0.1)
    M['stone'] = new_material('stone', rough=0.82, detail='stone', bump=0.35)
    M['paint'] = new_material('paint', rough=0.55, detail='wood', bump=0.08)
    M['metal'] = new_material('metal', rough=0.45, metal=0.6)
    M['clay'] = new_material('clay', rough=0.7, detail='clay', bump=0.12)
    M['glass'] = new_material('glass', vcol=False, color=PAL['glass'], rough=0.15,
                              emit=PAL['glass'], emit_strength=4.0)
    M['fabric'] = new_material('curtains', rough=0.9, sheen=0.4)
    M['maple'] = new_material('turntable_maple', vcol=False, color=PAL['maple'], rough=0.42, detail='wood', bump=0.05)
    M['walnut'] = new_material('turntable_walnut', vcol=False, color=PAL['walnut'], rough=0.5, detail='rings', bump=0.03)
    M['lawn'] = new_material('lawn', rough=0.95, detail='grass', bump=0.4)
    M['leaf'] = new_material('leaves', rough=0.6, double_sided=True, sheen=0.3)
    M['flower'] = new_material('flowers', rough=0.55, double_sided=True, sheen=0.3)
    M['bark'] = new_material('bark', rough=0.9, detail='bark', bump=0.4)
    M['rock'] = new_material('rocks', rough=0.85, detail='stone', bump=0.4)
    M['soil'] = new_material('soil', rough=0.95, detail='stone', bump=0.3)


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
# Stage 1: turntable, lawn, house shell
# ---------------------------------------------------------------------------

class Block:
    """A gable-roofed block. ``axis`` is the ridge direction ('X' or 'Y').

    Overhangs: ``ovh_e`` past the eave walls, ``ovh_g0``/``ovh_g1`` past the
    gable ends at the low/high end of the ridge axis.
    """

    def __init__(self, name, x0, x1, y0, y1, eave, pitch, axis, ovh_e, ovh_g0, ovh_g1, solid_pad=(0, 0, 0, 0)):
        self.name = name
        self.x0, self.x1, self.y0, self.y1 = x0, x1, y0, y1
        self.eave, self.pitch, self.axis = eave, pitch, axis
        self.ovh_e, self.ovh_g0, self.ovh_g1 = ovh_e, ovh_g0, ovh_g1
        self.solid_pad = solid_pad   # how far past the walls the space under the roof counts as inside
        if axis == 'Y':
            self.c, self.half = (x0 + x1) / 2, (x1 - x0) / 2
        else:
            self.c, self.half = (y0 + y1) / 2, (y1 - y0) / 2
        self.ridge = eave + self.half * tan(pitch)

    def roof_z(self, x, y):
        """World height of the roof plane (underside of the boards) at x, y."""
        if self.axis == 'Y':
            if not (self.y0 - self.ovh_g0 <= y <= self.y1 + self.ovh_g1):
                return None
            d = abs(x - self.c)
        else:
            if not (self.x0 - self.ovh_g0 <= x <= self.x1 + self.ovh_g1):
                return None
            d = abs(y - self.c)
        if d > self.half + self.ovh_e:
            return None
        return G + self.eave + (self.half - d) * tan(self.pitch)


MAIN = Block('main', MX0, MX1, MY0, MY1, M_EAVE, M_PITCH, 'Y', 0.055, 0.04, 0.04)
WING = Block('wing', WX0, MX0, WY0, WY1, W_EAVE, W_PITCH, 'X', 0.05, 0.045, 0.06)
PORCH = Block('porch', PX0, PX1, WY0 - P_PROJ, P_BACK, W_EAVE, P_PITCH, 'Y', 0.024, 0.08, 0.0,
              solid_pad=(0.024, 0.024, 0.08, 0.0))
BLOCKS = [MAIN, WING, PORCH]

# Wall planes: axis, coordinate, outward normal, washable part.
WALLS = {
    'main_front': ('y', MY0, (0, -1, 0), 'wall_front'),
    'main_back': ('y', MY1, (0, 1, 0), 'wall_back'),
    'main_right': ('x', MX1, (1, 0, 0), 'wall_right'),
    'main_left': ('x', MX0, (-1, 0, 0), 'wall_left'),
    'wing_front': ('y', WY0, (0, -1, 0), 'wing_wall_front'),
    'porch_front': ('y', WY0 - P_PROJ, (0, -1, 0), 'wing_wall_front'),
    'porch_left': ('x', PX0, (-1, 0, 0), 'wing_wall_front'),
    'porch_right': ('x', PX1, (1, 0, 0), 'wing_wall_front'),
    'wing_back': ('y', WY1, (0, 1, 0), 'wing_wall_back'),
    'wing_left': ('x', WX0, (-1, 0, 0), 'wing_wall_left'),
}


def wall_frame(wall, at, z=0.0):
    """Frame on a wall: x to the right (seen from outside), y up, z out of the wall.

    ``at`` is the world x (front/back walls) or y (side walls); ``z`` is height above G.
    """
    axis, val, n, _ = WALLS[wall]
    n = Vector(n)
    origin = Vector((at, val, G + z)) if axis == 'y' else Vector((val, at, G + z))
    up = Vector((0, 0, 1))
    return frame(origin, up.cross(n), up, n)


# Openings in the walls. 'at' = world x or y of the centre, 'z' = sill height above G.
OPENINGS = [
    dict(name='front_upper', wall='main_front', at=0.26, z=0.47, w=0.09, h=0.10, shutters=True, flower_box=True),
    dict(name='wing_front', wall='wing_front', at=-0.33, z=0.10, w=0.10, h=0.115, curtains=True, sill_pot=True),
    dict(name='door', wall='porch_front', at=(PX0 + PX1) / 2, z=0.0, w=0.10, h=0.19, shape='arch', depth=0.018),
    dict(name='right_a', wall='main_right', at=-0.02, z=0.14, w=0.085, h=0.11, shutters=True, curtains=True),
    dict(name='right_b', wall='main_right', at=0.25, z=0.14, w=0.085, h=0.11, shutters=True, cat=True),
    dict(name='back_upper', wall='main_back', at=0.26, z=0.47, w=0.08, h=0.09),
    dict(name='back_lower', wall='main_back', at=0.26, z=0.14, w=0.09, h=0.11, curtains=True),
    dict(name='wing_left', wall='wing_left', at=0.12, z=0.11, w=0.08, h=0.10),
    dict(name='wing_back', wall='wing_back', at=-0.26, z=0.10, w=0.09, h=0.11),
]
for _op in OPENINGS:
    _op.setdefault('shape', 'rect')
    _op.setdefault('depth', 0.022)
    _op['frame'] = wall_frame(_op['wall'], _op['at'], _op['z'])
    _op['frame_inv'] = _op['frame'].inverted()
    _op['n'] = Vector(WALLS[_op['wall']][2])


def opening_outline(op, grow=0.0):
    """Counter-clockwise outline in the opening's wall frame (x right, y up)."""
    w, h = op['w'] / 2 + grow, op['h'] + grow
    y0 = 0.0 if op['shape'] == 'arch' and op['z'] == 0.0 else -grow
    if op['shape'] == 'arch':
        r = w
        pts = [(-w, y0), (w, y0), (w, h - r)]
        for i in range(1, 12):
            a = pi * i / 12
            pts.append((r * cos(a), h - r + r * sin(a)))
        pts.append((-w, h - r))
        return pts
    return [(-w, y0), (w, y0), (w, h), (-w, h)]


def solid_block(name, b, x0, x1, y0, y1, z0, coll):
    """Closed gable prism for the boolean union."""
    bm = bmesh.new()
    e, r = G + b.eave, G + b.ridge
    if b.axis == 'Y':
        prof = [(x0, z0), (x1, z0), (x1, e), (b.c, r), (x0, e)]
        ring0 = [bm.verts.new((px, y0, pz)) for px, pz in prof]
        ring1 = [bm.verts.new((px, y1, pz)) for px, pz in prof]
    else:
        prof = [(y0, z0), (y1, z0), (y1, e), (b.c, r), (y0, e)]
        ring0 = [bm.verts.new((x0, py, pz)) for py, pz in prof]
        ring1 = [bm.verts.new((x1, py, pz)) for py, pz in prof]
    bm.faces.new(ring0)
    bm.faces.new(list(reversed(ring1)))
    for i in range(5):
        j = (i + 1) % 5
        bm.faces.new((ring0[i], ring0[j], ring1[j], ring1[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    return ob


def boolean(target, other, operation):
    mod = target.modifiers.new('bool', 'BOOLEAN')
    mod.operation = operation
    mod.object = other
    mod.solver = 'EXACT'
    apply_modifiers(target)


def find_recess(c):
    for op in OPENINGS:
        loc = op['frame_inv'] @ c
        if not (-op['depth'] - 1e-3 <= loc.z <= 1e-3):
            continue
        w = op['w'] / 2 + 1e-3
        if -w <= loc.x <= w and -1e-3 <= loc.y <= op['h'] + 1e-3:
            return op
    return None


def wall_of(c, n):
    best = None
    for key, (axis, val, wn, part) in WALLS.items():
        if n.dot(Vector(wn)) < 0.99:
            continue
        coord = c.x if axis == 'x' else c.y
        d = abs(coord - val)
        if d < 2e-3 and (best is None or d < best[0]):
            best = (d, key)
    return best[1] if best else None


def build_shell(scratch):
    """Union of the three blocks, openings cut, split into washable walls."""
    main = solid_block('shell', MAIN, MX0, MX1, MY0, MY1, G - 0.02, scratch)
    wing = solid_block('wing_solid', WING, WX0, MX0 + 0.05, WY0, WY1, G - 0.025, scratch)
    porch = solid_block('porch_solid', PORCH, PX0, PX1, WY0 - P_PROJ, P_BACK, G - 0.03, scratch)
    boolean(main, wing, 'UNION')
    boolean(main, porch, 'UNION')

    cut = Geo()
    for op in OPENINGS:
        v, f = p_prism(opening_outline(op), -op['depth'], 0.05)
        cut.add(v, f, (1, 1, 1), mat=op['frame'])
    cutter = cut.build('cutters', scratch, recalc=True)
    boolean(main, cutter, 'DIFFERENCE')

    bm = bmesh.new()
    bm.from_mesh(main.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:],
                           plane_co=(0, 0, G - 0.003), plane_no=(0, 0, 1), clear_inner=True)
    bm.faces.ensure_lookup_table()
    groups = defaultdict(list)
    unknown = 0
    for f in bm.faces:
        n, c = f.normal, f.calc_center_median()
        op = find_recess(c)
        if op is not None:
            loc = op['frame_inv'] @ c
            if n.dot(op['n']) > 0.99 and loc.z < -op['depth'] + 2e-3:
                continue  # back of the recess: glass or the door goes here
            groups[WALLS[op['wall']][3]].append(f.index)
            continue
        if abs(n.z) > 0.2:
            continue  # roof planes: the roof is built separately
        key = wall_of(c, n)
        if key is None:
            unknown += 1
            continue
        groups[WALLS[key][3]].append(f.index)
    if unknown:
        log(f'shell: {unknown} faces matched no wall and were dropped')
    parts = {}
    for part, idx in groups.items():
        keep = set(idx)
        b2 = bm.copy()
        b2.faces.ensure_lookup_table()
        bmesh.ops.delete(b2, geom=[f for f in b2.faces if f.index not in keep], context='FACES')
        g = Geo()
        verts, faces = bm_lists(b2)
        g.add(verts, faces, PAL['plaster'], smooth=False)
        parts[part] = g
    bm.free()
    for ob in (main, wing, porch, cutter):
        bpy.data.objects.remove(ob, do_unlink=True)
    return parts


def build_turntable(coll):
    R = TABLE_R
    prof = [(0, 0), (R - 0.025, 0), (R - 0.006, 0.006), (R, 0.022), (R, 0.098), (R - 0.004, 0.112),
            (R - 0.014, 0.119), (R - 0.038, 0.1205), (0, 0.1205)]
    v, f = p_lathe(prof, segs=160)
    g = Geo()
    g.add(v, f, PAL['maple'])
    rim = g.build('turntable_rim', coll, MATS['maple'], normals='smooth')
    v, f = p_lathe([(TOP_R, TOP), (0, TOP)], segs=160)
    g = Geo()
    g.add(v, f, PAL['walnut'], smooth=False)
    top = g.build('turntable_top', coll, MATS['walnut'], normals='flat')
    return rim, top


# Lawn mounds where flower beds are: (x, y, radius, height). Switched on in stage 3.
BEDS = []
GARDEN_BEDS = [(-0.56, -0.30, 0.13, 0.008), (-0.66, -0.12, 0.10, 0.007), (-0.46, -0.44, 0.09, 0.006),
               (-0.33, -0.55, 0.10, 0.005), (-0.40, -0.70, 0.07, 0.004), (-0.46, -0.16, 0.08, 0.006),
               (0.60, -0.06, 0.08, 0.006), (0.52, -0.42, 0.09, 0.006), (0.63, -0.30, 0.07, 0.005),
               (0.35, -0.55, 0.06, 0.004), (-0.33, -0.165, 0.06, 0.005), (0.58, 0.32, 0.09, 0.006),
               (0.63, 0.12, 0.07, 0.005), (0.2, 0.62, 0.08, 0.005), (-0.12, 0.55, 0.08, 0.005),
               (-0.5, 0.52, 0.08, 0.005), (-0.72, 0.0, 0.07, 0.005), (0.7, -0.16, 0.06, 0.005),
               (0.42, 0.55, 0.07, 0.005), (-0.62, 0.29, 0.10, 0.006), (-0.68, 0.12, 0.08, 0.006),
               (0.62, 0.22, 0.06, 0.005), (0.30, -0.70, 0.06, 0.004)]


def ground_z(x, y):
    """Height of the garden surface (lawn plus flower-bed mounds)."""
    z = G
    for bx, by, br, bh in BEDS:
        d = sqrt((x - bx) ** 2 + (y - by) ** 2) / br
        if d < 1.0:
            z = max(z, G + bh * (1 - d * d) ** 2)
    return z


def bed_weight(x, y):
    w = 0.0
    for bx, by, br, bh in BEDS:
        d = sqrt((x - bx) ** 2 + (y - by) ** 2) / br
        if d < 1.0:
            w = max(w, min(1.0, (1.0 - d) * 2.5))
    return w


def build_lawn(coll):
    rnd = random.Random(11)
    rings, segs = 44, 200
    verts, faces, cols = [], [], []
    edge = [LAWN_R + 0.014 * noise.noise(Vector((cos(2 * pi * s / segs) * 2.3, sin(2 * pi * s / segs) * 2.3, 0.5)))
            for s in range(segs)]
    verts.append(Vector((0, 0, ground_z(0, 0))))
    cols.append(PAL['lawn'][0])
    for i in range(1, rings + 1):
        t = i / rings
        for s in range(segs):
            a = 2 * pi * s / segs
            r = edge[s] * t
            x, y = r * cos(a), r * sin(a)
            verts.append(Vector((x, y, ground_z(x, y))))
            n = noise.noise(Vector((x * 7, y * 7, 0.3)))
            base = mix(PAL['lawn'][0], PAL['lawn'][3], 0.5 + 0.5 * n)
            base = vary(base, rnd, 0.06)
            cols.append(mix(base, PAL['soil'], bed_weight(x, y)))
    # rounded edge down to the turntable top
    for dr, dz, k in ((0.004, -0.0025, 0.2), (0.008, -0.0075, 0.6), (0.0095, TOP - G, 1.0)):
        for s in range(segs):
            a = 2 * pi * s / segs
            r = edge[s] + dr
            verts.append(Vector((r * cos(a), r * sin(a), G + dz)))
            cols.append(mix(PAL['lawn'][2], PAL['soil'], k))
    for s in range(segs):
        faces.append((0, 1 + s, 1 + (s + 1) % segs))
    total = rings + 3
    for i in range(1, total):
        a0 = 1 + (i - 1) * segs
        a1 = 1 + i * segs
        for s in range(segs):
            t2 = (s + 1) % segs
            faces.append((a0 + s, a1 + s, a1 + t2, a0 + t2))
    g = Geo()
    g.add(verts, faces, None, cols=cols)
    return g.build('lawn', coll, MATS['lawn'], normals='smooth')


# ---------------------------------------------------------------------------
# Stage 2: roofs, chimney, windows, door, lantern, mailbox, beams
# ---------------------------------------------------------------------------

PART_GEO = defaultdict(Geo)    # washable part -> geometry
DECOR = defaultdict(Geo)       # non-washable object -> geometry
DECOR_MAT = {'roof_boards': 'deck', 'lantern_glass': 'glass', 'curtains': 'fabric', 'soil': 'soil',
             'rocks': 'rock', 'leaves': 'leaf', 'flowers': 'flower', 'tree_trunk': 'bark',
             'tree_leaves': 'leaf', 'grass': 'leaf', 'stems': 'leaf'}
DECOR_SHADING = {'roof_boards': 'flat', 'lantern_glass': 'flat', 'soil': 'flat', 'curtains': 'smooth'}
FLOWER_SPOTS = []              # window boxes and pots, planted in stage 3
HIDERS = []                    # (x0, x1, y0, y1): footprints that hide roof tiles (the chimney)
SURPRISES = []                 # pictures under the dirt: dict(name, part, point, normal, up, size), see make_surprises


class Slope:
    """One roof plane: origin at a lower corner of the overhang, u along the eave,
    v up to the ridge, n out of the roof. ``ends`` says which gable ends get boards."""

    def __init__(self, key, block, origin, u, v, U, V, ends):
        self.key, self.block = key, block
        self.o = Vector(origin)
        self.u, self.v = Vector(u).normalized(), Vector(v).normalized()
        self.n = self.u.cross(self.v)
        self.U, self.V, self.ends = U, V, ends

    def at(self, a, b, h=0.0):
        return self.o + self.u * a + self.v * b + self.n * h

    def frame(self, a, b, h=0.0):
        return frame(self.at(a, b, h), self.u, self.v, self.n)


def block_slopes(b, keys, ends):
    p = b.pitch
    ze = G + b.eave - b.ovh_e * tan(p)
    V = (b.half + b.ovh_e) / cos(p)
    if b.axis == 'Y':
        y0, y1 = b.y0 - b.ovh_g0, b.y1 + b.ovh_g1
        return [Slope(keys[0], b, (b.c + b.half + b.ovh_e, y0, ze), (0, 1, 0), (-cos(p), 0, sin(p)), y1 - y0, V, ends[0]),
                Slope(keys[1], b, (b.c - b.half - b.ovh_e, y1, ze), (0, -1, 0), (cos(p), 0, sin(p)), y1 - y0, V, ends[1])]
    x0, x1 = b.x0 - b.ovh_g0, b.x1 + b.ovh_g1
    return [Slope(keys[0], b, (x0, b.c - b.half - b.ovh_e, ze), (1, 0, 0), (0, cos(p), sin(p)), x1 - x0, V, ends[0]),
            Slope(keys[1], b, (x1, b.c + b.half + b.ovh_e, ze), (-1, 0, 0), (0, -cos(p), sin(p)), x1 - x0, V, ends[1])]


def hides(block, p, lift):
    """Is point p buried in this block: under its roof inside the walls, or inside its roof slab?"""
    z = block.roof_z(p.x, p.y)
    if z is None:
        return False
    px0, px1, py0, py1 = block.solid_pad
    inside = (block.x0 - px0 - 1e-3 <= p.x <= block.x1 + px1 + 1e-3
              and block.y0 - py0 - 1e-3 <= p.y <= block.y1 + py1 + 1e-3)
    if inside:
        return p.z < z + lift
    return z - lift * 1.5 < p.z < z + lift


def hidden_by_box(p, pad=0.004):
    return any(x0 - pad <= p.x <= x1 + pad and y0 - pad <= p.y <= y1 + pad for x0, x1, y0, y1 in HIDERS)


def tile_outline(w, L, rc):
    """A clay tile: square top end, rounded lower corners. Counter-clockwise."""
    pts = [(0.0, L), (-w / 2, L), (-w / 2, L * 0.55)]
    for k in range(4):
        a = pi + (pi / 2) * k / 3
        pts.append((-w / 2 + rc + rc * cos(a), rc + rc * sin(a)))
    pts.append((0.0, 0.0))
    for k in range(4):
        a = 1.5 * pi + (pi / 2) * k / 3
        pts.append((w / 2 - rc + rc * cos(a), rc + rc * sin(a)))
    pts += [(w / 2, L * 0.55), (w / 2, L)]
    return pts


def p_tile(w, L, t, bulge=0.003, bevel=0.0024, bevel_h=0.0016):
    """A slightly domed clay tile with a soft edge. Open underneath (it is never seen)."""
    outline = tile_outline(w, L, min(w, L) * 0.2)
    n = len(outline)

    def dome(x):
        return bulge * max(0.0, 1.0 - (2.0 * x / w) ** 2)

    verts = [Vector((x, y, 0.0)) for x, y in outline]
    verts += [Vector((x, y, t - bevel_h + dome(x) * 0.7)) for x, y in outline]
    for x, y in outline:
        d = Vector((0.0 - x, L * 0.5 - y))
        k = min(bevel, 0.45 * d.length) / d.length if d.length > 1e-9 else 0.0
        xi, yi = x + d.x * k, y + d.y * k
        verts.append(Vector((xi, yi, t + dome(xi))))
    verts.append(Vector((0.0, L * 0.5, t + bulge)))
    faces = []
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n + j, n + i))
        faces.append((n + i, n + j, 2 * n + j, 2 * n + i))
        faces.append((2 * n + i, 2 * n + j, 3 * n))
    return verts, faces


def lay_tiles(slope, geo, rnd, others):
    """Rows of separate, slightly crooked tiles from the eave up to the ridge."""
    U, V = slope.U, slope.V
    n_cols = max(2, round(U / (TILE_W + TILE_GAP)))
    pu = U / n_cols
    lift = T_TILE * 0.9
    alpha = atan2(lift, TILE_L)
    placed, row = 0, 0
    while row * TILE_E < V - 0.012:
        b0 = row * TILE_E
        L = min(TILE_L, V - b0 + 0.003)
        if row % 2 == 0:
            cols = [((i + 0.5) * pu, pu - TILE_GAP) for i in range(n_cols)]
        else:
            cols = [(pu * 0.25, pu * 0.5 - TILE_GAP)]
            cols += [(i * pu, pu - TILE_GAP) for i in range(1, n_cols)]
            cols += [(U - pu * 0.25, pu * 0.5 - TILE_GAP)]
        for a, w in cols:
            k = 2.4 if rnd.random() < 0.1 else 1.0
            da, db = rnd.gauss(0, 0.0012) * k, rnd.gauss(0, 0.0014) * k
            centre = slope.at(a + da, b0 + db + L / 2, T_DECK + T_TILE)
            if any(hides(o, centre, T_DECK + T_TILE * 1.5) for o in others) or hidden_by_box(centre):
                continue
            ww = w * rnd.uniform(0.96, 1.01)
            v, f = p_tile(ww, L * rnd.uniform(0.97, 1.0), T_TILE, bulge=rnd.uniform(0.0022, 0.0036))
            M = (slope.frame(a + da, b0 + db, T_DECK) @ T(0, 0, lift) @ Matrix.Rotation(-alpha, 4, 'X')
                 @ T(0, L / 2, T_TILE / 2)
                 @ rot(radians(rnd.gauss(0, 1.1) * k), radians(rnd.gauss(0, 2.0) * k), radians(rnd.gauss(0, 2.6) * k))
                 @ T(0, -L / 2, -T_TILE / 2))
            geo.add(v, f, vary(rnd.choice(PAL['tile']), rnd, 0.1, 0.04), mat=M)
            placed += 1
        row += 1
    return placed


def roof_boards(slope, rnd, cut=None):
    """Boards under the tiles. ``cut`` = (u0, u1, v0): between u0 and u1 the boards
    start at v0 instead of the eave (where the porch gable breaks the wing's eave)."""
    geo = DECOR['roof_boards']
    pieces = [(0.0, slope.U, 0.0)]
    if cut:
        u0, u1, v0 = cut
        pieces = [(0.0, u0, 0.0), (u0, u1, v0), (u1, slope.U, 0.0)]
    for a0, a1, b0 in pieces:
        if a1 - a0 < 1e-4:
            continue
        v, f = p_box(a1 - a0, slope.V - b0, T_DECK)
        geo.add(v, f, vary(PAL['deck'], rnd, 0.05), mat=slope.frame((a0 + a1) / 2, (slope.V + b0) / 2, T_DECK / 2),
                smooth=False)
        if b0 == 0.0:   # batten along the eave so the first row of tiles sits like the rest
            v, f = p_box(a1 - a0, 0.012, T_TILE * 0.9)
            geo.add(v, f, PAL['deck'], mat=slope.frame((a0 + a1) / 2, 0.006, T_DECK + T_TILE * 0.45), smooth=False)


def barge_boards(slope, rnd):
    geo = PART_GEO['beams']
    bw = 0.014
    z_lo, z_hi = -0.012, T_DECK + T_TILE + 0.007
    L = slope.V + 0.012
    for end, flag in enumerate(slope.ends):
        if not flag:
            continue
        a = -bw / 2 if end == 0 else slope.U + bw / 2
        v, f = p_box(bw, L, z_hi - z_lo, bevel=0.0025)
        geo.add(v, f, vary(PAL['timber'], rnd, 0.06), mat=slope.frame(a, L / 2 - 0.004, (z_hi + z_lo) / 2))


def ridge_line(geo, start, end, block, rnd, discs=(False, False)):
    """Half-round ridge tiles along the ridge, overlapping, a little uneven.
    ``discs``: a round end tile at the start / end gable, in front of the barge boards."""
    p = block.pitch
    R, LC, overlap, d = 0.021, 0.068, 0.012, radians(20)
    apex = (T_DECK + T_TILE) / cos(p)
    lift = apex - R * (cos(d) * tan(p) - sin(d))
    ax = (end - start)
    length = ax.length
    x = ax.normalized()
    y = Vector((0, 0, 1)).cross(x).normalized()
    z = x.cross(y)
    # ridge beam: fills the notch between the two roof slopes, shows as a beam end at the gables
    v, f = p_box(length, 0.026, 0.026, bevel=0.002)
    DECOR['roof_boards'].add(v, f, vary(PAL['deck'], rnd, 0.04), mat=frame((start + end) / 2 + z * 0.006, x, y, z))
    n = max(1, math.ceil((length - overlap) / (LC - overlap)))
    step = (length - LC) / (n - 1) if n > 1 else 0.0
    for i in range(n):
        c = start + x * (LC / 2 + i * step) + z * lift
        v, f = p_halftube(R, R - 0.0045, LC, -d, pi + d, segs=12)
        M = frame(c, x, y, z) @ rot(radians(rnd.gauss(0, 1.0)), 0, radians(rnd.gauss(0, 1.2)))
        geo.add(v, f, vary(rnd.choice(PAL['tile']), rnd, 0.06), mat=M)
    for at_start, wanted in zip((True, False), discs):
        if not wanted:
            continue
        p0, sign = (start, -1.0) if at_start else (end, 1.0)
        v, f = p_lathe([(0, -0.006), (0.034, -0.006), (0.036, -0.0035), (0.036, 0.0035), (0.034, 0.006), (0, 0.006)],
                       segs=24)
        c = p0 + x * sign * 0.016 + z * 0.022
        geo.add(v, f, vary(PAL['tile'][3], rnd, 0.03), mat=frame(c, y, z, x))


def build_roofs(rnd):
    slopes = (block_slopes(MAIN, ('roof_right', 'roof_left'), ((True, True), (True, True)))
              + block_slopes(WING, ('wing_roof_front', 'wing_roof_back'), ((True, False), (False, True)))
              + block_slopes(PORCH, ('porch_roof', 'porch_roof'), ((True, False), (False, True))))
    for s in slopes:
        others = [b for b in BLOCKS if b is not s.block]
        n = lay_tiles(s, PART_GEO[s.key], rnd, others)
        cut = None
        if s.key == 'wing_roof_front':
            u0 = PX0 - PORCH.ovh_e - s.o.x
            u1 = PX1 + PORCH.ovh_e - s.o.x
            cut = (u0, u1, (WY0 - P_PROJ - s.o.y) / cos(W_PITCH))
        roof_boards(s, rnd, cut)
        barge_boards(s, rnd)
        log(f'roof {s.key}: {n} tiles')
    ridges = PART_GEO['ridges']
    zr = lambda b: G + b.ridge
    ridge_line(ridges, Vector((MAIN.c, MY0 - MAIN.ovh_g0 - 0.004, zr(MAIN))),
               Vector((MAIN.c, MY1 + MAIN.ovh_g1 + 0.004, zr(MAIN))), MAIN, rnd, discs=(True, True))
    x_valley = MX0 + (WING.ridge - M_EAVE) / tan(M_PITCH)
    ridge_line(ridges, Vector((WX0 - WING.ovh_g0 - 0.004, WING.c, zr(WING))),
               Vector((x_valley - 0.012, WING.c, zr(WING))), WING, rnd, discs=(True, False))
    y_valley = WY0 + (PORCH.ridge - W_EAVE) / tan(W_PITCH)
    ridge_line(ridges, Vector((PORCH.c, WY0 - P_PROJ - PORCH.ovh_g0 - 0.004, zr(PORCH))),
               Vector((PORCH.c, y_valley - 0.01, zr(PORCH))), PORCH, rnd, discs=(True, False))


CHIMNEY = dict(cx=-0.175, cy=0.21, wx=0.118, wy=0.098, top=0.69)


def roof_top_z(block, x, y):
    z = block.roof_z(x, y)
    return None if z is None else z + (T_DECK + T_TILE * 1.6) / cos(block.pitch)


def build_chimney(rnd):
    C = CHIMNEY
    geo = PART_GEO['chimney']
    cx, cy, wx, wy = C['cx'], C['cy'], C['wx'], C['wy']
    x0, x1, y0, y1 = cx - wx / 2, cx + wx / 2, cy - wy / 2, cy + wy / 2
    HIDERS.append((x0, x1, y0, y1))
    z_top = G + C['top']
    z_base = roof_top_z(WING, cx, y1) - 0.025
    core_h = z_top - 0.012 - z_base
    v, f = p_box(wx, wy, core_h)
    geo.add(v, f, PAL['mortar'], mat=T(cx, cy, z_base + core_h / 2), smooth=False)
    sides = [((cx, y0), (1, 0, 0), (0, -1, 0), wx / 2), ((x1, cy), (0, 1, 0), (1, 0, 0), wy / 2),
             ((cx, y1), (-1, 0, 0), (0, 1, 0), wx / 2), ((x0, cy), (0, -1, 0), (-1, 0, 0), wy / 2)]
    sd, out = 0.018, 0.0065
    z, row = z_base, 0
    while z < z_top - 0.028:
        hs = rnd.uniform(0.026, 0.032)
        for si, ((ox, oy), t, nrm, half) in enumerate(sides):
            t, nrm = Vector(t), Vector(nrm)
            wraps = (si % 2) == (row % 2)
            s0, s1 = (-half - out, half + out) if wraps else (-half + 0.002, half - 0.002)
            s = s0 - (0.016 if row % 2 else 0.0)
            while s < s1 - 0.01:
                ls = rnd.uniform(0.034, 0.056)
                a, b = max(s, s0), min(s + ls, s1)
                s += ls
                if b - a < 0.01:
                    continue
                mid = (a + b) / 2
                c = Vector((ox, oy, z + hs / 2)) + t * mid + nrm * (out - sd / 2)
                roof = roof_top_z(WING, c.x, c.y)
                if roof is not None and z + hs < roof + 0.002:
                    continue
                v, f = p_box(b - a - 0.0035, hs - 0.0035, sd, bevel=0.0055, segs=3)
                M = frame(c, t, nrm.cross(t), nrm) @ rot(radians(rnd.gauss(0, 2.0)), radians(rnd.gauss(0, 2.0)),
                                                         radians(rnd.gauss(0, 2.0)))
                geo.add(v, f, vary(rnd.choice(PAL['stone']), rnd, 0.12, 0.05), mat=M)
        z += hs
        row += 1
    v, f = p_box(wx + 0.026, wy + 0.026, 0.015, bevel=0.003)
    geo.add(v, f, vary(PAL['stone'][2], rnd, 0.04), mat=T(cx, cy, z_top - 0.0075))
    v, f = p_box(wx * 0.5, wy * 0.45, 0.002)
    geo.add(v, f, lin('#3a332e'), mat=T(cx, cy, z_top + 0.0005), smooth=False)


def build_window(op, rnd):
    F, w, h, d = op['frame'], op['w'], op['h'], op['depth']
    PART_GEO['glass'].add([(-w / 2, 0, -d + 6e-4), (w / 2, 0, -d + 6e-4), (w / 2, h, -d + 6e-4), (-w / 2, h, -d + 6e-4)],
                          [(0, 1, 2, 3)], PAL['glass'], mat=F, smooth=False)
    if op.get('cat'):
        # A cat sits on the sill in the lower right pane, looking out: the picture is 4:5, its feet on the sill.
        pane_w, pane_h = w / 2 - 0.0033, h * 0.55 - 0.0033
        cw = pane_w * 0.92
        ch = cw * 1.25
        SURPRISES.append(dict(name='cat', part='glass', point=F @ Vector((w / 2 - pane_w / 2, ch / 2 + 0.0004, -d + 6e-4)),
                              normal=F.col[2].xyz.normalized(), up=F.col[1].xyz.normalized(), size=(cw, ch)))
        assert ch < pane_h, 'the cat must fit under the cross bar'
    geo = PART_GEO['windows']
    col = vary(PAL['frame'], rnd, 0.05)
    fw, fd = 0.013, 0.007

    def board(sx, sy, sz, x, y, z, c=col, bevel=0.0015):
        v, f = p_box(sx, sy, sz, bevel=bevel)
        geo.add(v, f, c, mat=F @ T(x, y, z))

    board(fw, h + 2 * fw, fd, -(w / 2 + fw / 2), h / 2, fd / 2)
    board(fw, h + 2 * fw, fd, w / 2 + fw / 2, h / 2, fd / 2)
    board(w + 2 * fw + 0.014, fw * 1.3, fd * 1.4, 0, h + fw * 0.65, fd * 0.7, vary(PAL['timber'], rnd, 0.05))
    board(w + 2 * fw + 0.02, 0.011, 0.028, 0, -0.0055, 0.014)
    board(0.0065, h, 0.006, 0, h / 2, -d + 0.0042, bevel=0.001)
    board(w, 0.0065, 0.006, 0, h * 0.55, -d + 0.0042, bevel=0.001)

    if op.get('curtains'):
        cw = w * 0.27
        for side in (-1, 1):
            xs = side * (w / 2 - cw / 2 - 0.001)
            cols_n = 7
            verts, faces = [], []
            for i in range(cols_n):
                x = xs - cw / 2 + cw * i / (cols_n - 1)
                z = -d + 0.0022 + 0.0011 * sin(i * 2.6)
                verts += [Vector((x, 0.004, z)), Vector((x, h - 0.004, z))]
            for i in range(cols_n - 1):
                faces.append((2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1))
            DECOR['curtains'].add(verts, faces, vary(PAL['curtain'], rnd, 0.03), mat=F)

    if op.get('shutters'):
        sg = PART_GEO['shutters']
        sw, sh = w / 2 + 0.006, h + 0.012
        base = vary(PAL['sage'], rnd, 0.05)
        for side in (-1, 1):
            hinge = F @ T(side * (w / 2 + fw + 0.0015), h / 2, 0.0035) @ Matrix.Rotation(-side * radians(rnd.uniform(9, 16)), 4, 'Y')
            bw = sw / 3
            for k in range(3):
                v, f = p_box(bw - 0.0012, sh * rnd.uniform(0.985, 1.0), 0.005, bevel=0.0012)
                sg.add(v, f, vary(base, rnd, 0.05), mat=hinge @ T(side * (k + 0.5) * bw, 0, 0))
            for yy in (-sh * 0.32, sh * 0.32):
                v, f = p_box(sw * 0.9, 0.008, 0.003, bevel=0.001)
                sg.add(v, f, vary(PAL['sage_dark'], rnd, 0.04), mat=hinge @ T(side * sw / 2, yy, 0.004))

    if op.get('flower_box'):
        bg = PART_GEO['flower_box']
        bw, bh, bd = w + 0.06, 0.034, 0.036
        for k in range(2):
            v, f = p_box(bw, bh / 2 - 0.0008, bd, bevel=0.0018)
            bg.add(v, f, vary(PAL['timber'], rnd, 0.08), mat=F @ T(0, -0.016 - bh / 4 - k * bh / 2, bd / 2))
        v, f = p_box(bw - 0.008, 0.006, bd - 0.008)
        DECOR['soil'].add(v, f, PAL['soil'], mat=F @ T(0, -0.016 - 0.0055, bd / 2), smooth=False)
        FLOWER_SPOTS.append(dict(kind='box', pos=F @ Vector((0, -0.016 - 0.0025, bd / 2)),
                                 right=F.col[0].xyz.normalized(), out=F.col[2].xyz.normalized(),
                                 size=(bw - 0.012, bd - 0.012)))

    if op.get('sill_pot'):
        FLOWER_SPOTS.append(dict(kind='pot', pos=F @ Vector((w * 0.24, 0.0, 0.015)), radius=0.012,
                                 height=0.026, flowers='purple'))


def build_door(rnd):
    op = next(o for o in OPENINGS if o['name'] == 'door')
    F, w, h, d = op['frame'], op['w'], op['h'], op['depth']
    r = w / 2
    geo = PART_GEO['door']

    def arch_top(x):
        return h - r + sqrt(max(r * r - x * x, 0.0))

    n, gap = 5, 0.0016
    pw = (w - (n - 1) * gap) / n
    wx0, wx1 = -w / 2 + (pw + gap), -w / 2 + 4 * pw + 3 * gap
    wy0, wy1 = 0.112, 0.152
    for i in range(n):
        xa = -w / 2 + i * (pw + gap)
        xb = xa + pw
        col = vary(PAL['sage'], rnd, 0.06)
        segs = [(0.0, wy0, False), (wy1, None, True)] if 1 <= i <= 3 else [(0.0, None, True)]
        for y0, y1, arch in segs:
            poly = [(xa, y0), (xb, y0)]
            if arch:
                for k in range(5):
                    x = xb + (xa - xb) * k / 4
                    poly.append((x, arch_top(x) - 0.0012))
            else:
                poly += [(xb, y1), (xa, y1)]
            v, f = p_prism(poly, 0.0, 0.007, cap_bottom=False)
            geo.add(v, f, col, mat=F @ T(0, 0, -d + 0.0004))
    PART_GEO['glass'].add([(wx0, wy0, -d + 4e-4), (wx1, wy0, -d + 4e-4), (wx1, wy1, -d + 4e-4), (wx0, wy1, -d + 4e-4)],
                          [(0, 1, 2, 3)], PAL['glass'], mat=F, smooth=False)
    # The house number, on an enamel plate on the planks under the door's window.
    SURPRISES.append(dict(name='number', part='door', point=F @ Vector((0.0, 0.074, -d + 0.0074)),
                          normal=F.col[2].xyz.normalized(), up=F.col[1].xyz.normalized(), size=(0.034, 0.0266)))
    dark = vary(PAL['sage_dark'], rnd, 0.04)
    zf = -d + 0.0085
    for sx, sy, x, y in ((wx1 - wx0 + 0.008, 0.005, 0, wy0 - 0.0015), (wx1 - wx0 + 0.008, 0.005, 0, wy1 + 0.0015),
                         (0.005, wy1 - wy0, wx0 - 0.0015, (wy0 + wy1) / 2), (0.005, wy1 - wy0, wx1 + 0.0015, (wy0 + wy1) / 2),
                         (0.0035, wy1 - wy0, 0, (wy0 + wy1) / 2), (wx1 - wx0, 0.0035, 0, (wy0 + wy1) / 2)):
        v, f = p_box(sx, sy, 0.004, bevel=0.0008)
        geo.add(v, f, dark, mat=F @ T(x, y, zf))
    for y in (0.035, 0.098):
        v, f = p_box(0.04, 0.006, 0.0016, bevel=0.0005)
        geo.add(v, f, PAL['iron'], mat=F @ T(-w / 2 + 0.022, y, -d + 0.0082))
    v, f = p_ico(2, 0.0055)
    geo.add(v, f, PAL['brass'], mat=F @ T(0.031, 0.085, -d + 0.0115))
    # arched frame around the opening
    fw, fd = 0.014, 0.009
    inner, outer = [(-r, 0.0), (-r, h - r)], [(-r - fw, 0.0), (-r - fw, h - r)]
    for k in range(1, 12):
        a = pi - pi * k / 12
        inner.append((r * cos(a), h - r + r * sin(a)))
        outer.append(((r + fw) * cos(a), h - r + (r + fw) * sin(a)))
    inner += [(r, h - r), (r, 0.0)]
    outer += [(r + fw, h - r), (r + fw, 0.0)]
    m = len(inner)
    verts = ([Vector((x, y, fd)) for x, y in inner] + [Vector((x, y, fd)) for x, y in outer]
             + [Vector((x, y, 0)) for x, y in inner] + [Vector((x, y, 0)) for x, y in outer])
    faces = []
    for i in range(m - 1):
        j = i + 1
        faces.append((i, j, m + j, m + i))                       # front
        faces.append((m + i, m + j, 3 * m + j, 3 * m + i))       # outer edge
        faces.append((2 * m + i, 2 * m + j, j, i))               # inner edge
    geo.add(verts, faces, vary(PAL['timber'], rnd, 0.05), mat=F)


def build_lantern(rnd):
    geo = PART_GEO['lantern']
    x0, yw, zb = PORCH.c, WY0 - P_PROJ, G + 0.305
    iron = PAL['iron']

    def box(sx, sy, sz, x, y, z, col=iron, bevel=0.0008):
        v, f = p_box(sx, sy, sz, bevel=bevel)
        geo.add(v, f, col, mat=T(x0 + x, yw - y, zb + z))

    box(0.018, 0.004, 0.03, 0, 0.002, -0.004)
    box(0.005, 0.05, 0.005, 0, 0.027, 0)
    box(0.003, 0.003, 0.014, 0, 0.05, -0.008)
    lc = Vector((x0, yw - 0.05, zb))
    v, f = p_lathe([(0.0225, 0.0), (0.0225, 0.002), (0.0, 0.014)], segs=4, close_bottom=True)
    geo.add(v, f, iron, mat=T(lc + Vector((0, 0, -0.019))) @ rot(0, 0, pi / 4), smooth=False)
    box(0.03, 0.03, 0.003, 0, 0.05, -0.0205)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(0.003, 0.003, 0.038, sx * 0.0125, 0.05 + sy * 0.0125, -0.041)
    box(0.026, 0.026, 0.004, 0, 0.05, -0.062)
    v, f = p_ico(1, 0.004)
    geo.add(v, f, iron, mat=T(lc + Vector((0, 0, -0.067))))
    v, f = p_box(0.023, 0.023, 0.036)
    DECOR['lantern_glass'].add(v, f, PAL['glass'], mat=T(lc + Vector((0, 0, -0.041))), smooth=False)


def build_mailbox(rnd):
    geo = PART_GEO['mailbox']
    x, y, z = 0.10, MY0, G + 0.19
    col = PAL['mailbox']
    v, f = p_box(0.05, 0.004, 0.054, bevel=0.0012)
    geo.add(v, f, vary(PAL['timber'], rnd), mat=T(x, y - 0.002, z + 0.024))
    v, f = p_box(0.044, 0.03, 0.032, bevel=0.003)
    geo.add(v, f, col, mat=T(x, y - 0.019, z + 0.016))
    v, f = p_halftube(0.0158, 0.002, 0.047, 0, pi, segs=12)
    geo.add(v, f, vary(col, rnd, 0.03), mat=T(x, y - 0.019, z + 0.032) @ rot(0, 0, 0))
    v, f = p_box(0.028, 0.002, 0.004)
    geo.add(v, f, lin('#3b2a22'), mat=T(x, y - 0.0345, z + 0.022), smooth=False)


def build_beams(rnd):
    geo = PART_GEO['beams']

    def post(x, y, h, w=0.024):
        v, f = p_box(w, w, h + 0.003, bevel=0.003)
        geo.add(v, f, vary(PAL['timber'], rnd, 0.05), mat=T(x, y, G - 0.003 + (h + 0.003) / 2))

    for x, y in ((MX0, MY0), (MX1, MY0), (MX1, MY1), (MX0, MY1)):
        post(x, y, M_EAVE)
    for x, y in ((WX0, WY0), (WX0, WY1)):
        post(x, y, W_EAVE)
    yf = WY0 - P_PROJ
    for sx, x in ((-1, PX0 + 0.011), (1, PX1 - 0.011)):
        v, f = p_box(0.016, 0.012, W_EAVE - 0.002, bevel=0.002)
        geo.add(v, f, vary(PAL['timber'], rnd, 0.05), mat=T(x, yf - 0.006, G + (W_EAVE - 0.002) / 2))
        tx = x + sx * 0.026
        top = PORCH.roof_z(tx, yf - 0.05) - 0.004
        beam_between(geo, Vector((x, yf - 0.01, G + W_EAVE - 0.075)), Vector((tx, yf - 0.05, top)),
                     0.011, 0.011, vary(PAL['timber'], rnd, 0.05))


def build_house_details(rnd):
    build_chimney(rnd)      # first: its footprint hides the roof tiles under it
    build_roofs(rnd)
    for op in OPENINGS:
        if op['name'] != 'door':
            build_window(op, rnd)
    build_door(rnd)
    build_lantern(rnd)
    build_mailbox(rnd)
    build_beams(rnd)


# ---------------------------------------------------------------------------
# Stage 3: garden
# ---------------------------------------------------------------------------

DOOR_X = (PX0 + PX1) / 2
STEP = dict(x=DOOR_X, y=WY0 - P_PROJ - 0.042, w=0.17, d=0.075, h=0.02)
# Centre line of the path from the door step to the front edge of the lawn.
PATH_LINE = [Vector((DOOR_X, WY0 - P_PROJ - 0.07, 0)), Vector((-0.10, -0.36, 0)),
             Vector((-0.075, -0.56, 0)), Vector((-0.09, -0.74, 0)), Vector((-0.11, -0.93, 0)),
             Vector((-0.13, -1.12, 0))]
PATH_HALF = 0.125   # 0.25 wide: room for the cleaner (about 0.1 tall)
PATIO = (-0.05, 0.44, -0.40, MY0 - 0.012)   # paved area in front of the main wall: x0, x1, y0, y1


def dist_to_polyline(p, line):
    best = 1e9
    for a, b in zip(line[:-1], line[1:]):
        ab = b - a
        t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
        best = min(best, (a + ab * t - p).length)
    return best


def on_path(x, y, margin=0.0):
    p = Vector((x, y, 0))
    wob = 0.012 * noise.noise(Vector((x * 9, y * 9, 1.7)))
    if dist_to_polyline(p, PATH_LINE) < PATH_HALF + margin + wob and sqrt(x * x + y * y) < LAWN_R - 0.03 + margin:
        return True
    x0, x1, y0, y1 = PATIO
    dx = max(x0 - x, 0, x - x1)
    dy = max(y0 - y, 0, y - y1)
    return sqrt(dx * dx + dy * dy) < 0.035 + margin + wob


def in_house(x, y, pad=0.0):
    if MX0 - pad <= x <= MX1 + pad and MY0 - pad <= y <= MY1 + pad:
        return True
    if WX0 - pad <= x <= MX0 and WY0 - pad <= y <= WY1 + pad:
        return True
    return PX0 - pad <= x <= PX1 + pad and WY0 - P_PROJ - pad <= y <= WY0


def clip_halfplane(poly, m, nrm):
    """Keep the part of a convex polygon where (p - m) . nrm <= 0."""
    out = []
    n = len(poly)
    for i in range(n):
        a, b = poly[i], poly[(i + 1) % n]
        da, db = (a - m).dot(nrm), (b - m).dot(nrm)
        if da <= 0:
            out.append(a)
        if (da < 0) != (db < 0) and abs(da - db) > 1e-12:
            out.append(a + (b - a) * (da / (da - db)))
    return out


def inset_polygon(poly, d):
    """Move every edge of a convex counter-clockwise polygon inwards by d."""
    n = len(poly)
    lines = []
    for i in range(n):
        a, b = poly[i], poly[(i + 1) % n]
        e = b - a
        if e.length < 1e-6:
            continue
        nin = Vector((-e.y, e.x)).normalized()
        lines.append((a + nin * d, e.normalized()))
    out = []
    for i in range(len(lines)):
        (p1, d1), (p2, d2) = lines[i - 1], lines[i]
        den = d1.x * d2.y - d1.y * d2.x
        if abs(den) < 1e-9:
            out.append(p2)
            continue
        t = ((p2.x - p1.x) * d2.y - (p2.y - p1.y) * d2.x) / den
        out.append(p1 + d1 * t)
    return out


def chaikin(poly, iterations=2):
    for _ in range(iterations):
        new = []
        n = len(poly)
        for i in range(n):
            a, b = poly[i], poly[(i + 1) % n]
            new += [a * 0.75 + b * 0.25, a * 0.25 + b * 0.75]
        poly = new
    return poly


def clip_away(cell, site, box, gap):
    """Cut a convex cell so it stays out of an axis-aligned box, on the site's side."""
    x0, x1, y0, y1 = box
    if not any(x0 - gap < c.x < x1 + gap and y0 - gap < c.y < y1 + gap for c in cell):
        return cell
    options = [(x0 - site.x, Vector((x0 - gap, 0)), Vector((1, 0))), (site.x - x1, Vector((x1 + gap, 0)), Vector((-1, 0))),
               (y0 - site.y, Vector((0, y0 - gap)), Vector((0, 1))), (site.y - y1, Vector((0, y1 + gap)), Vector((0, -1)))]
    _, m, nrm = max(options, key=lambda o: o[0])
    if nrm.x:
        m = Vector((m.x, site.y))
    else:
        m = Vector((site.x, m.y))
    return clip_halfplane(cell, m, nrm)


def poisson(rnd, count, spacing, test, bounds):
    x0, x1, y0, y1 = bounds
    pts = []
    for _ in range(count):
        p = Vector((rnd.uniform(x0, x1), rnd.uniform(y0, y1)))
        if test(p.x, p.y) and all((p - q).length >= spacing for q in pts):
            pts.append(p)
    return pts


def build_path(rnd):
    geo = PART_GEO['path']
    # door step
    v, f = p_box(STEP['w'], STEP['d'], STEP['h'], bevel=0.004)
    geo.add(v, f, vary(PAL['path'][1], rnd, 0.04), mat=T(STEP['x'], STEP['y'], G + STEP['h'] / 2 - 0.002))
    sx0, sx1 = STEP['x'] - STEP['w'] / 2 - 0.01, STEP['x'] + STEP['w'] / 2 + 0.01
    sy0, sy1 = STEP['y'] - STEP['d'] / 2 - 0.01, STEP['y'] + STEP['d'] / 2 + 0.01

    def ok(x, y):
        return on_path(x, y) and not in_house(x, y, 0.008) and not (sx0 <= x <= sx1 and sy0 <= y <= sy1)

    sites = poisson(rnd, 11000, 0.05, ok, (-0.30, 0.48, -1.10, -0.05))
    obstacles = [(MX0, MX1, MY0, MY1), (WX0, MX0, WY0, WY1), (PX0, PX1, WY0 - P_PROJ, WY0),
                 (STEP['x'] - STEP['w'] / 2, STEP['x'] + STEP['w'] / 2, STEP['y'] - STEP['d'] / 2, STEP['y'] + STEP['d'] / 2)]
    n = 0
    for i, p in enumerate(sites):
        cell = [p + Vector((dx, dy)) for dx, dy in ((-0.04, -0.04), (0.04, -0.04), (0.04, 0.04), (-0.04, 0.04))]
        for j, q in enumerate(sites):
            if i != j and (q - p).length < 0.11:
                cell = clip_halfplane(cell, (p + q) / 2, (q - p).normalized())
        for box in obstacles:
            if len(cell) >= 3:
                cell = clip_away(cell, p, box, 0.004)
        if len(cell) < 3:
            continue
        cell = inset_polygon(cell, 0.0035)
        if len(cell) < 3:
            continue
        cell = chaikin(cell, 2)
        cell = [c + (c - p).normalized() * rnd.uniform(-0.0012, 0.0012) for c in cell]
        # The jitter can dent the outline; a dent lets the top chamfer fold over the
        # stone's own top, which overlaps in UV2. Keep the outline convex.
        cell = [cell[k] for k in geometry.convex_hull_2d([c.to_2d() for c in cell])]
        if sum(a.x * b.y - b.x * a.y for a, b in zip(cell, cell[1:] + cell[:1])) < 0:
            cell.reverse()
        top = rnd.uniform(0.0045, 0.0085)
        v, f = p_prism([(c.x, c.y) for c in cell], -0.004, top, cap_bottom=False, inset=0.0028, inset_h=0.0016)
        M = T(0, 0, G) @ T(p.x, p.y, 0) @ rot(radians(rnd.gauss(0, 1.2)), radians(rnd.gauss(0, 1.2)), 0) @ T(-p.x, -p.y, 0)
        geo.add(v, f, vary(rnd.choice(PAL['path']), rnd, 0.08, 0.03), mat=M)
        n += 1
    log(f'path: {n} stones')


def leaf(geo, pos, normal, tip, length, width, col, bend=0.25):
    """One small leaf: a bent diamond of 4 vertices."""
    z = normal.normalized()
    y = (tip - z * tip.dot(z))
    if y.length < 1e-6:
        y = z.orthogonal()
    y.normalize()
    x = y.cross(z)
    c = width * bend
    verts = [Vector((0, 0, 0)), Vector((width / 2, length * 0.45, c)), Vector((0, length, 0)),
             Vector((-width / 2, length * 0.45, c))]
    geo.add(verts, [(0, 1, 2, 3)], col, mat=frame(pos, x, y, z))


def rand_dir(rnd, up=0.0):
    while True:
        v = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
        if 0.05 < v.length <= 1:
            v.normalize()
            v.z += up
            return v.normalized()


def leaf_ball(geo, centre, radius, count, palette, rnd, size=(0.016, 0.026), squash=0.8, up=0.35, shell=0.55):
    for _ in range(count):
        d = rand_dir(rnd, up)
        r = radius * (shell + (1 - shell) * rnd.random())
        p = centre + Vector((d.x * r, d.y * r, d.z * r * squash))
        L = rnd.uniform(*size)
        tip = rand_dir(rnd, 0.2)
        leaf(geo, p, d + Vector((0, 0, 0.4)), tip, L, L * rnd.uniform(0.5, 0.7), vary(rnd.choice(palette), rnd, 0.1, 0.05))


LEAF_GREENS = [lin(c) for c in ('#4f7a2a', '#5f8a32', '#6e9a3a', '#3e6623', '#7aa544', '#56802e')]
TREE_GREENS = [lin(c) for c in ('#7da43c', '#8fb447', '#6f9a35', '#a3c055', '#5e8a2f', '#b2c763')]


def flower_head(geo, pos, normal, radius, petals, col, centre_col, rnd, cup=0.25):
    """A flat flower: petals as thin diamonds around a raised centre."""
    z = normal.normalized()
    x = z.orthogonal().normalized()
    y = z.cross(x)
    M = frame(pos, x, y, z) @ rot(0, 0, rnd.uniform(0, 2 * pi))
    for k in range(petals):
        a = 2 * pi * k / petals
        d = Vector((cos(a), sin(a), cup))
        w = radius * 2.6 / petals * 1.4
        verts = [Vector((0, 0, 0.0005)), Vector((cos(a) * radius * 0.5 - sin(a) * w / 2, sin(a) * radius * 0.5 + cos(a) * w / 2, radius * cup * 0.5)),
                 d * radius, Vector((cos(a) * radius * 0.5 + sin(a) * w / 2, sin(a) * radius * 0.5 - cos(a) * w / 2, radius * cup * 0.5))]
        geo.add(verts, [(0, 1, 2, 3)], vary(col, rnd, 0.06), mat=M)
    v, f = p_ico(1, radius * 0.32)
    geo.add([Vector((p.x, p.y, p.z * 0.6 + radius * 0.12)) for p in v], f, centre_col, mat=M)


def stem(geo, a, b, r, col):
    v, f = p_tube([a, (a + b) / 2 + Vector((0, 0, 0.002)), b], [r, r * 0.9, r * 0.8], sides=4, cap_end=False)
    geo.add(v, f, col)


def plant_daisies(flowers, leaves, centre, radius, count, rnd):
    for _ in range(count):
        a, r = rnd.uniform(0, 2 * pi), radius * sqrt(rnd.random())
        x, y = centre.x + r * cos(a), centre.y + r * sin(a)
        z0 = ground_z(x, y)
        top = Vector((x + rnd.gauss(0, 0.004), y + rnd.gauss(0, 0.004), z0 + rnd.uniform(0.025, 0.05)))
        stem(leaves, Vector((x, y, z0)), top, 0.0012, LEAF_GREENS[1])
        flower_head(flowers, top, Vector((rnd.gauss(0, 0.25), rnd.gauss(0, 0.25) - 0.2, 1)), rnd.uniform(0.008, 0.011),
                    11, lin('#f8f4ea'), lin('#f2c230'), rnd, cup=0.15)
        for _ in range(2):
            leaf(leaves, Vector((x, y, z0 + 0.003)), Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 1.5)),
                 rand_dir(rnd), rnd.uniform(0.014, 0.022), 0.008, vary(rnd.choice(LEAF_GREENS), rnd))


def plant_bush(leaves, flowers, centre, radius, rnd, blossom=None, count=None, palette=LEAF_GREENS):
    z = ground_z(centre.x, centre.y)
    c = Vector((centre.x, centre.y, z + radius * 0.75))
    leaf_ball(leaves, c, radius, count or int(900 * radius), palette, rnd, size=(0.014, 0.022), squash=0.85)
    if blossom:
        col, n, size = blossom
        for _ in range(n):
            d = rand_dir(rnd, 0.8)
            p = c + Vector((d.x * radius, d.y * radius, d.z * radius * 0.85)) * 1.02
            flower_head(flowers, p, d, size * rnd.uniform(0.85, 1.15), 5, col, lin('#f5d35a'), rnd, cup=0.3)


def plant_hydrangea(leaves, flowers, centre, rnd, balls=4):
    z = ground_z(centre.x, centre.y)
    leaf_ball(leaves, Vector((centre.x, centre.y, z + 0.05)), 0.075, 230, LEAF_GREENS, rnd, size=(0.02, 0.03), squash=0.75)
    blues = [lin(c) for c in ('#8d9be3', '#a08ae0', '#7f8fdc', '#b3a2ea', '#9ab0ee')]
    for _ in range(balls):
        a, r = rnd.uniform(0, 2 * pi), rnd.uniform(0.01, 0.055)
        bc = Vector((centre.x + r * cos(a), centre.y + r * sin(a), z + rnd.uniform(0.08, 0.11)))
        rad = rnd.uniform(0.028, 0.038)
        base = rnd.choice(blues)
        for _ in range(95):
            d = rand_dir(rnd, 0.5)
            p = bc + d * rad
            s = rnd.uniform(0.006, 0.008)
            z_ = d
            x_ = z_.orthogonal().normalized()
            y_ = z_.cross(x_)
            col = vary(mix(base, rnd.choice(blues), 0.4), rnd, 0.1)
            verts = [Vector((0, -s, 0)), Vector((s, 0, 0.001)), Vector((0, s, 0)), Vector((-s, 0, 0.001))]
            flowers.add(verts, [(0, 1, 2, 3)], col, mat=frame(p, x_, y_, z_) @ rot(0, 0, rnd.uniform(0, pi)))


def plant_foxglove(leaves, flowers, base_xy, rnd, height=None):
    x, y = base_xy
    z0 = ground_z(x, y)
    h = height or rnd.uniform(0.16, 0.22)
    lean = Vector((rnd.gauss(0, 0.012), rnd.gauss(0, 0.012), 0))
    top = Vector((x, y, z0 + h)) + lean
    stem(leaves, Vector((x, y, z0)), top, 0.002, LEAF_GREENS[0])
    for _ in range(9):
        leaf(leaves, Vector((x, y, z0 + 0.004)), Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 1.2)),
             rand_dir(rnd), rnd.uniform(0.03, 0.045), 0.016, vary(rnd.choice(LEAF_GREENS), rnd))
    pinks = [lin(c) for c in ('#e07aa8', '#d989c0', '#ea8fb8', '#c8709f')]
    base = rnd.choice(pinks)
    n = 18
    for k in range(n):
        t = 0.35 + 0.62 * k / n
        p = Vector((x, y, z0)) + (top - Vector((x, y, z0))) * t
        a = k * 2.4
        size = 0.011 * (1.0 - 0.55 * (k / n))
        d = Vector((cos(a), sin(a), -0.35)).normalized()
        v, f = p_lathe([(0.0, 0.0), (size * 0.35, 0.0002), (size * 0.5, size * 0.9), (size * 0.62, size * 1.25)], segs=6)
        z_ = d
        x_ = z_.orthogonal().normalized()
        y_ = z_.cross(x_)
        flowers.add(v, f, vary(mix(base, lin('#f6d6e6'), 0.15 * (k % 3)), rnd, 0.06),
                    mat=frame(p + d * size * 0.3, x_, y_, z_))


def plant_pinks(leaves, flowers, centre, radius, rnd, count=14, col=None):
    col = col or lin('#ef86b0')
    z = ground_z(centre.x, centre.y)
    leaf_ball(leaves, Vector((centre.x, centre.y, z + radius * 0.5)), radius, int(1200 * radius), LEAF_GREENS, rnd,
              size=(0.012, 0.02), squash=0.6)
    for _ in range(count):
        d = rand_dir(rnd, 1.2)
        p = Vector((centre.x, centre.y, z + radius * 0.5)) + Vector((d.x * radius, d.y * radius, d.z * radius * 0.65)) * 1.05
        flower_head(flowers, p, d + Vector((0, 0, 1)), rnd.uniform(0.008, 0.012), 5, vary(col, rnd, 0.08),
                    lin('#f6d65c'), rnd, cup=0.3)


def build_pot(pos, radius, height, rnd, flowers_kind, leaves, flowers):
    geo = PART_GEO['pots']
    r, h = radius, height
    if abs(pos.z - G) < 1e-6 and on_path(pos.x, pos.y):
        pos = pos + Vector((0, 0, 0.0085))   # stand on the paving, not in it
    prof = [(0.0, 0.0), (r * 0.72, 0.0), (r * 0.74, 0.002), (r * 0.92, h * 0.78), (r * 1.08, h * 0.8),
            (r * 1.1, h * 0.84), (r * 1.1, h), (r * 1.05, h * 1.02), (r * 0.94, h), (r * 0.9, h * 0.86)]
    v, f = p_lathe(prof, segs=20, close_top=True)
    geo.add(v, f, vary(rnd.choice(PAL['pot']), rnd, 0.05), mat=T(pos))
    v, f = p_lathe([(r * 0.9, h * 0.9), (0.0, h * 0.92)], segs=20)
    DECOR['soil'].add(v, f, PAL['soil'], mat=T(pos))
    top = pos + Vector((0, 0, h * 0.92))
    cols = {'yellow': lin('#f4c63c'), 'pink': lin('#ef7fae'), 'purple': lin('#a77ad8')}
    leaf_ball(leaves, top + Vector((0, 0, r * 0.7)), r * 1.15, 70, LEAF_GREENS, rnd, size=(0.01, 0.017), squash=0.7)
    for _ in range(9 if r > 0.015 else 6):
        d = rand_dir(rnd, 1.5)
        p = top + Vector((0, 0, r * 0.7)) + Vector((d.x * r * 1.1, d.y * r * 1.1, d.z * r * 0.8))
        flower_head(flowers, p, d + Vector((0, 0, 1)), rnd.uniform(0.007, 0.01), 5, vary(cols[flowers_kind], rnd, 0.08),
                    lin('#f7e08a') if flowers_kind != 'yellow' else lin('#c8781f'), rnd, cup=0.3)


def build_window_box_flowers(spot, leaves, flowers, rnd):
    w, d = spot['size']
    right, out = spot['right'], spot['out']
    for i in range(26):
        u = rnd.uniform(-w / 2, w / 2)
        v_ = rnd.uniform(-d / 2, d / 2)
        p = spot['pos'] + right * u + out * v_ + Vector((0, 0, rnd.uniform(0.006, 0.02)))
        flower_head(flowers, p, Vector((0, 0, 1)) + out * 0.5 + rand_dir(rnd) * 0.3, rnd.uniform(0.008, 0.011), 5,
                    vary(lin('#ef86b0'), rnd, 0.1), lin('#f6d65c'), rnd, cup=0.3)
    for i in range(70):
        u = rnd.uniform(-w / 2, w / 2)
        p = spot['pos'] + right * u + out * rnd.uniform(-d / 2, d / 2) + Vector((0, 0, rnd.uniform(0.0, 0.012)))
        leaf(leaves, p, Vector((0, 0, 1)) + out * 0.6 + rand_dir(rnd) * 0.4, out * 0.7 + rand_dir(rnd) * 0.5,
             rnd.uniform(0.012, 0.02), 0.009, vary(rnd.choice(LEAF_GREENS), rnd))
    # a few trailing strands over the front edge
    for i in range(5):
        u = rnd.uniform(-w / 2, w / 2)
        p = spot['pos'] + right * u + out * (d / 2 + 0.004)
        for k in range(5):
            q = p + Vector((0, 0, -0.009 * k)) + out * 0.002 * k
            leaf(leaves, q, out + rand_dir(rnd) * 0.4, Vector((0, 0, -1)) + rand_dir(rnd) * 0.4,
                 0.012, 0.008, vary(rnd.choice(LEAF_GREENS), rnd))


def build_tree(rnd):
    """A gnarled garden tree behind the wing, its crown a dome of leafy clumps."""
    trunk = DECOR['tree_trunk']
    leaves = DECOR['tree_leaves']
    base = Vector((-0.62, 0.29, G - 0.004))
    pts = [base, base + Vector((-0.035, -0.01, 0.1)), base + Vector((0.015, -0.02, 0.2)),
           base + Vector((-0.01, -0.035, 0.3)), base + Vector((0.05, -0.04, 0.4))]
    radii = [0.056, 0.044, 0.037, 0.032, 0.027]
    bark = lin('#6e5440')

    def tube(points, rads, sides=10):
        v, f = p_tube(points, rads, sides=sides)
        cols = []
        for p in v:
            n = noise.noise(Vector((p.x * 60, p.y * 60, p.z * 25)))
            cols.append(vary(mix(bark, lin('#8a6d55'), 0.5 + 0.5 * n), rnd, 0.05))
        trunk.add(v, f, None, cols=cols)

    tube(pts, radii)
    # flared roots
    for k in range(5):
        a = 2 * pi * k / 5 + rnd.uniform(-0.3, 0.3)
        d = Vector((cos(a), sin(a), 0))
        tube([base + Vector((0, 0, 0.03)), base + d * 0.04 + Vector((0, 0, 0.008)), base + d * 0.07 + Vector((0, 0, 0.0))],
             [0.016, 0.01, 0.004], sides=6)
    centre = Vector((-0.53, 0.25, G + 0.64))
    radius = Vector((0.24, 0.22, 0.14))
    clumps = []
    while len(clumps) < 24:
        d = rand_dir(rnd, 0.5)
        if d.z < -0.4:
            continue
        r = rnd.uniform(0.45, 1.0)
        c = centre + Vector((d.x * radius.x * r, d.y * radius.y * r, d.z * radius.z * r))
        if c.x > -0.36 or (c.x > -0.53 and c.z < G + 0.61):
            continue  # keep clear of the chimney and the wing roof
        clumps.append(c)
    top = pts[-1]
    for i, c in enumerate(clumps):
        if i % 2 == 0:
            start = pts[-2] + (top - pts[-2]) * rnd.uniform(0.2, 1.0)
            mid = start + (c - start) * 0.5 + Vector((rnd.gauss(0, 0.02), rnd.gauss(0, 0.02), 0.04))
            r0 = rnd.uniform(0.011, 0.016)
            tube([start, mid, c], [r0, r0 * 0.7, r0 * 0.35], sides=7)
        leaf_ball(leaves, c, rnd.uniform(0.09, 0.12), 200, TREE_GREENS, rnd, size=(0.024, 0.036), squash=0.72,
                  up=0.5, shell=0.4)


def build_rocks(rnd, spots):
    geo = DECOR['rocks']
    for x, y, s in spots:
        v, f = p_ico(2, 1.0)
        seed = Vector((rnd.uniform(0, 50), rnd.uniform(0, 50), rnd.uniform(0, 50)))
        sq = rnd.uniform(0.55, 0.75)
        verts, cols = [], []
        for p in v:
            k = 1.0 + 0.22 * noise.noise(p * 1.6 + seed) + 0.06 * noise.noise(p * 5 + seed)
            q = Vector((p.x * k * s, p.y * k * s * rnd.uniform(0.95, 1.05), max(p.z, -0.3) * k * s * sq))
            verts.append(q)
            up = max(0.0, p.z) ** 1.5
            cols.append(mix(vary(rnd.choice(PAL['stone']), rnd, 0.06), lin('#6f8a3c'), 0.55 * up * (0.5 + 0.5 * noise.noise(p * 3 + seed))))
        M = T(x, y, ground_z(x, y) - s * 0.12) @ rot(0, 0, rnd.uniform(0, 2 * pi))
        geo.add(verts, f, None, mat=M, cols=cols)


def build_grass(rnd, count):
    geo = DECOR['grass']
    greens = [lin(c) for c in ('#6f9a2e', '#87ac3a', '#5d8526', '#a2b84a', '#7aa034')]
    placed = 0
    while placed < count:
        a, r = rnd.uniform(0, 2 * pi), (LAWN_R - 0.02) * sqrt(rnd.random())
        x, y = r * cos(a), r * sin(a)
        if on_path(x, y, 0.005) or in_house(x, y, 0.03):
            continue
        z = ground_z(x, y)
        for _ in range(rnd.randint(4, 7)):
            h = rnd.uniform(0.012, 0.028)
            w = rnd.uniform(0.003, 0.005)
            d = rand_dir(rnd, 3.5)
            base = Vector((x + rnd.gauss(0, 0.005), y + rnd.gauss(0, 0.005), z - 0.001))
            side = Vector((-d.y, d.x, 0)).normalized() * w / 2 if abs(d.z) < 0.999 else Vector((w / 2, 0, 0))
            tip = base + d * h
            geo.add([base - side, base + side, tip], [(0, 1, 2)], vary(rnd.choice(greens), rnd, 0.1))
        placed += 1


def build_ground_cover(leaves, rnd, centres):
    for x, y, r, n in centres:
        z = ground_z(x, y)
        leaf_ball(leaves, Vector((x, y, z + r * 0.25)), r, n, LEAF_GREENS, rnd, size=(0.012, 0.02), squash=0.35,
                  up=1.0, shell=0.2)


# Daisy clumps and pebbles round the rim of the open lawn: (angle in degrees from +X, toward +Y; how many / size).
# The path leaves the garden at about -97 degrees, so nothing goes there.
RIM_DAISIES = [(-40, 9), (12, 8), (58, 10), (108, 8), (152, 9), (205, 8)]
RIM_PEBBLES = [(-18, 0.03), (34, 0.026), (84, 0.034), (131, 0.028), (186, 0.032), (228, 0.026)]


def build_open_lawn(leaves, flowers, rnd):
    """The lawn outside the old garden: open grass to run on, a little life at its rim."""
    for a, n in RIM_DAISIES:
        a = radians(a)
        plant_daisies(flowers, leaves, Vector((0.97 * cos(a), 0.97 * sin(a))), 0.045, n, rnd)
    build_rocks(rnd, [(0.99 * cos(radians(a)), 0.99 * sin(radians(a)), s) for a, s in RIM_PEBBLES])


def build_garden(rnd):
    leaves, flowers = DECOR['leaves'], DECOR['flowers']
    build_path(rnd)
    # pots: by the door, at the front corner of the main block, on the porch window sill
    build_pot(Vector((DOOR_X - 0.115, WY0 - P_PROJ - 0.035, G)), 0.02, 0.04, rnd, 'yellow', leaves, flowers)
    build_pot(Vector((0.43, MY0 - 0.06, G)), 0.022, 0.045, rnd, 'pink', leaves, flowers)
    build_pot(Vector((0.36, MY0 - 0.035, G)), 0.016, 0.032, rnd, 'pink', leaves, flowers)
    for spot in FLOWER_SPOTS:
        if spot['kind'] == 'pot':
            build_pot(spot['pos'], spot['radius'], spot['height'], rnd, spot['flowers'], leaves, flowers)
        elif spot['kind'] == 'box':
            build_window_box_flowers(spot, leaves, flowers, rnd)

    # flower beds: hydrangeas and daisies front left, foxgloves at the corners,
    # pink flowers front right, bushes round the sides and behind the house
    plant_hydrangea(leaves, flowers, Vector((-0.56, -0.30)), rnd, balls=5)
    plant_hydrangea(leaves, flowers, Vector((-0.66, -0.12)), rnd, balls=4)
    plant_hydrangea(leaves, flowers, Vector((-0.47, -0.44)), rnd, balls=4)
    plant_hydrangea(leaves, flowers, Vector((-0.68, 0.12)), rnd, balls=3)
    plant_daisies(flowers, leaves, Vector((-0.33, -0.55)), 0.08, 22, rnd)
    plant_daisies(flowers, leaves, Vector((-0.40, -0.68)), 0.055, 12, rnd)
    plant_daisies(flowers, leaves, Vector((0.30, -0.70)), 0.05, 9, rnd)
    for xy in ((-0.47, -0.17), (-0.42, -0.19), (-0.5, -0.12), (-0.45, -0.24)):
        plant_foxglove(leaves, flowers, xy, rnd)
    for xy in ((0.6, -0.1), (0.64, -0.03), (0.56, -0.04), (0.6, 0.03)):
        plant_foxglove(leaves, flowers, xy, rnd)
    for xy in ((0.56, 0.4), (-0.3, 0.45)):
        plant_foxglove(leaves, flowers, xy, rnd)
    plant_pinks(leaves, flowers, Vector((0.52, -0.42)), 0.065, rnd, 22)
    plant_pinks(leaves, flowers, Vector((0.63, -0.28)), 0.05, rnd, 14)
    plant_pinks(leaves, flowers, Vector((0.35, -0.55)), 0.045, rnd, 12)
    plant_pinks(leaves, flowers, Vector((0.62, 0.22)), 0.05, rnd, 12, col=lin('#b58ae0'))
    plant_bush(leaves, flowers, Vector((-0.33, -0.165)), 0.042, rnd)
    plant_bush(leaves, flowers, Vector((0.64, 0.10)), 0.06, rnd)
    plant_bush(leaves, flowers, Vector((0.58, 0.34)), 0.075, rnd, blossom=(lin('#f2f0f6'), 16, 0.008))
    plant_bush(leaves, flowers, Vector((0.22, 0.6)), 0.075, rnd)
    plant_bush(leaves, flowers, Vector((-0.1, 0.56)), 0.065, rnd, blossom=(lin('#ef86b0'), 12, 0.009))
    plant_bush(leaves, flowers, Vector((-0.5, 0.52)), 0.07, rnd)
    plant_bush(leaves, flowers, Vector((-0.72, 0.0)), 0.055, rnd)
    plant_bush(leaves, flowers, Vector((0.7, -0.16)), 0.05, rnd)
    plant_bush(leaves, flowers, Vector((-0.62, -0.46)), 0.05, rnd)
    plant_bush(leaves, flowers, Vector((0.62, -0.5)), 0.05, rnd)
    plant_pinks(leaves, flowers, Vector((0.4, 0.56)), 0.05, rnd, 10, col=lin('#b58ae0'))
    build_tree(rnd)
    build_rocks(rnd, [(-0.27, -0.76, 0.045), (-0.33, -0.70, 0.032), (-0.21, -0.81, 0.03), (0.09, -0.78, 0.04),
                      (0.16, -0.72, 0.03), (0.22, -0.66, 0.036), (0.28, -0.6, 0.026), (-0.24, -0.6, 0.026),
                      (0.66, -0.36, 0.036), (-0.66, -0.32, 0.034), (0.45, 0.58, 0.04), (-0.35, 0.62, 0.035),
                      (-0.52, -0.6, 0.03), (0.48, -0.62, 0.03)])
    build_ground_cover(leaves, rnd, [(-0.36, -0.3, 0.07, 80), (0.38, -0.66, 0.06, 60), (-0.2, -0.7, 0.05, 50),
                                     (0.62, -0.46, 0.06, 60), (-0.58, -0.48, 0.07, 70), (0.55, 0.45, 0.07, 70),
                                     (-0.7, 0.3, 0.07, 70), (0.0, 0.7, 0.07, 70), (0.72, 0.2, 0.06, 60),
                                     (-0.45, -0.6, 0.05, 50), (0.5, -0.56, 0.05, 50), (0.3, 0.68, 0.06, 60),
                                     (-0.3, 0.7, 0.06, 60), (0.7, 0.0, 0.05, 50), (-0.72, -0.15, 0.05, 50)])
    build_open_lawn(leaves, flowers, rnd)
    build_grass(rnd, 800 if not FAST else 400)


# ---------------------------------------------------------------------------
# Washable parts: naming, UVs, ambient occlusion
# ---------------------------------------------------------------------------

# Part key -> (label for the game UI, material key, shading).
PARTS = {
    'wall_front': ('Front wall', 'plaster', 'flat'),
    'wall_right': ('Right wall', 'plaster', 'flat'),
    'wall_back': ('Back wall', 'plaster', 'flat'),
    'wall_left': ('Side wall by the porch', 'plaster', 'flat'),
    'wing_wall_front': ('Porch wall', 'plaster', 'flat'),
    'wing_wall_left': ('Wing gable', 'plaster', 'flat'),
    'wing_wall_back': ('Wing back wall', 'plaster', 'flat'),
    'roof_left': ('Main roof, left', 'tile', 'weighted'),
    'roof_right': ('Main roof, right', 'tile', 'weighted'),
    'wing_roof_front': ('Wing roof, front', 'tile', 'weighted'),
    'wing_roof_back': ('Wing roof, back', 'tile', 'weighted'),
    'porch_roof': ('Porch roof', 'tile', 'weighted'),
    'ridges': ('Ridge tiles', 'tile', 'weighted'),
    'chimney': ('Chimney', 'stone', 'weighted'),
    'door': ('Door', 'paint', 'weighted'),
    'windows': ('Window frames', 'timber', 'weighted'),
    'shutters': ('Shutters', 'paint', 'weighted'),
    'flower_box': ('Flower box', 'timber', 'weighted'),
    'beams': ('Timber beams', 'timber', 'weighted'),
    'lantern': ('Lantern', 'metal', 'weighted'),
    'mailbox': ('Mailbox', 'paint', 'weighted'),
    'path': ('Garden path', 'stone', 'weighted'),
    'pots': ('Flower pots', 'clay', 'weighted'),
    'glass': ('Window panes', 'glass', 'flat'),
}


def gl(v):
    """A direction in Blender's Z-up space as the glTF exporter writes it, Y-up."""
    return [round(v.x, 6), round(v.z, 6), round(-v.y, 6)]


def make_surprises(coll):
    """An empty for each picture under the dirt, where the game paints it (src/level3/surprises.ts): its middle, and
    in its extras the part it lies on, its normal and up (glTF space) and its size in metres."""
    for sp in SURPRISES:
        ob = bpy.data.objects.new(f'surprise_{sp["name"]}', None)
        coll.objects.link(ob)
        ob.location = sp['point']
        ob.empty_display_size = 0.02
        ob['surprisePart'] = sp['part']
        ob['surpriseNormal'] = gl(sp['normal'])
        ob['surpriseUp'] = gl(sp['up'])
        ob['surpriseSize'] = [round(x, 6) for x in sp['size']]


def make_part(key, geo, coll):
    label, mat_key, shading = PARTS[key]
    mat = MATS[mat_key].copy()
    mat.name = f'wash_{key}'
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
    t0 = time.time()
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=radians(60), island_margin=0.0, area_weight=0.0,
                             correct_aspect=True, scale_to_bounds=False)
    t1 = time.time()
    # Bounding-box packing: a few seconds for all parts. The concave packer took
    # ~280 s and the convex one stalls for minutes on the porch wall, for the
    # same result. The margin pads every island, so 2 texels each keeps islands
    # at least 4 texels apart at the mask size.
    bpy.ops.uv.pack_islands(rotate=True, rotate_method='ANY', scale=True, margin_method='FRACTION',
                            margin=2.0 / size, shape_method=PACK)
    t2 = time.time()
    bpy.ops.object.mode_set(mode='OBJECT')
    me.uv_layers.active_index = me.uv_layers.find('UVMap')
    me.uv_layers['UVMap'].active_render = True
    ob['washMask'] = size
    log(f'{ob.name}: UV2 {size}px, {part_area(me):.3f} m2, smart project {t1 - t0:.1f}s, '
        f'pack {t2 - t1:.1f}s')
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
    """Ambient occlusion from the whole diorama, baked into the part's UV2."""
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


def export_glb(dio):
    for mat in bpy.data.materials:
        if mat.node_tree and mat.node_tree.nodes.get('Principled BSDF'):
            simplify_for_export(mat)
    for o in bpy.context.view_layer.objects:
        o.select_set(o.name in dio.objects)
    os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
        export_texcoords=True, export_normals=True, export_tangents=False, export_materials='EXPORT',
        export_vertex_color='MATERIAL', export_all_vertex_colors=False, export_extras=True,
        export_cameras=False, export_lights=False, export_animations=False,
        export_image_format='JPEG', export_image_quality=90,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14, export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12, export_draco_color_quantization=10)
    log(f'exported {GLB_PATH} ({os.path.getsize(GLB_PATH) / 1e6:.2f} MB)')


def side_by_side(concept_path, render_path, out_path, gap=24):
    """Concept on the left, render on the right, same height."""
    def pixels(path):
        img = bpy.data.images.load(path)
        w, h = img.size
        px = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        return px.reshape(h, w, 4)

    pa, pb = pixels(concept_path), pixels(render_path)
    if pa.shape != pb.shape:
        log('side by side: sizes differ', pa.shape, pb.shape)
        return
    h, w = pa.shape[:2]
    out = np.ones((h, 2 * w + gap, 4), dtype=np.float32)
    out[:, :w] = pa
    out[:, w + gap:] = pb
    img = bpy.data.images.new('side_by_side', 2 * w + gap, h, alpha=False)
    img.pixels.foreach_set(out.ravel())
    img.filepath_raw = out_path
    img.file_format = 'PNG'
    img.save()
    log('saved', out_path)


# ---------------------------------------------------------------------------
# Studio: camera, light, backdrop, render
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
    scene = bpy.context.scene
    # Seamless backdrop: floor curving up into a back wall.
    g = Geo()
    pts = [(-8.0, 0.0)]
    for i in range(1, 25):
        a = (pi / 2) * i / 24
        pts.append((3.0 + 2.5 * sin(a), 2.5 - 2.5 * cos(a)))
    pts.append((5.5, 9.0))
    verts, faces = [], []
    for j, xs in enumerate((-9.0, 9.0)):
        for y, z in pts:
            verts.append(Vector((xs, y, z)))
    n = len(pts)
    for i in range(n - 1):
        faces.append((i, i + 1, n + i + 1, n + i))
    back = bpy.data.materials.new('backdrop')
    bsdf = back.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = lin(opt('--backdrop', '#f2d0b8')) + (1.0,)
    bsdf.inputs['Roughness'].default_value = 1.0
    g.add(verts, faces, (1, 1, 1))
    bd = g.build('backdrop', coll, back, normals='smooth', recalc=True)

    world = bpy.data.worlds.new('studio')
    scene.world = world
    bg = world.node_tree.nodes.get('Background')
    bg.inputs['Color'].default_value = lin('#f7e3cf') + (1.0,)
    bg.inputs['Strength'].default_value = opt('--ambient', 0.35)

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
        d = Vector(target) - Vector(loc)
        ob.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        coll.objects.link(ob)
        return ob

    light('sun', 'SUN', (-2.7, -2.4, 2.7), (0, 0, 0.3), opt('--sun', 4.2), lin('#ffd6a0'), angle=radians(7))
    light('fill', 'AREA', (2.6, -3.2, 1.6), (0, 0, 0.35), opt('--fill', 120.0), lin('#fff0e0'), size=3.0)
    light('rim', 'AREA', (-1.6, 2.6, 2.8), (0, 0, 0.5), opt('--rim', 520.0), lin('#ffcf94'), size=1.6)

    cam_data = bpy.data.cameras.new('camera')
    cam_data.lens = 50
    cam_data.sensor_width = 36
    cam = bpy.data.objects.new('camera', cam_data)
    coll.objects.link(cam)
    if opt('--target', ''):   # any close look, e.g. --target 0.26,-0.2,0.86 --dist 0.5
        target = Vector([float(c) for c in opt('--target', '').split(',')])
        elev, dist, azim = radians(opt('--elev', 15.0)), opt('--dist', 0.6), radians(opt('--azim', 0.0))
    elif opt('--close'):   # a close look at the house front, for checking details
        target, elev, dist, azim = Vector((0.0, -0.1, G + 0.3)), radians(18), 1.55, radians(opt('--azim', 0.0))
    else:
        target = Vector((0.0, 0.0, 0.31))
        # The concept's framing, pulled back as far as the table is wider than the concept's 2 m one.
        elev, dist, azim = radians(opt('--elev', 33.0)), opt('--dist', 3.4 * TABLE_R), radians(opt('--azim', 0.0))
    cam.location = target + Vector((sin(azim) * cos(elev), -cos(azim) * cos(elev), sin(elev))) * dist
    cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
    focus = bpy.data.objects.new('focus', None)
    focus.location = (0.05, -0.2, G + 0.2)
    coll.objects.link(focus)
    cam_data.dof.use_dof = not (opt('--close') or opt('--target', ''))
    cam_data.dof.focus_object = focus
    cam_data.dof.aperture_fstop = 2.2
    scene.camera = cam

    scene.render.resolution_x = 1536
    scene.render.resolution_y = 1024
    scene.render.resolution_percentage = opt('--res', 50 if FAST else 100)
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.cycles.use_adaptive_sampling = True
    try:
        scene.view_settings.view_transform = opt('--view', 'Khronos PBR Neutral')
        scene.view_settings.look = opt('--look', 'None')
    except TypeError as exc:
        log('colour management:', exc)
    scene.view_settings.exposure = opt('--exposure', 0.0)
    return bd


def render_preview(path):
    scene = bpy.context.scene
    scene.render.filepath = path
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    log('rendering', os.path.basename(path), f'{scene.cycles.samples} samples')
    bpy.ops.render.render(write_still=True)
    log('rendered', path)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main():
    clean_scene()
    setup_render_device()
    make_materials()
    dio = collection('diorama')
    studio = collection('studio')
    scratch = collection('scratch')

    build_turntable(dio)
    walls = build_shell(scratch)
    for key, geo in walls.items():
        PART_GEO[key].extend(geo)
    log('shell parts:', ', '.join(sorted(walls)))
    if STAGE >= 2:
        build_house_details(random.Random(5))
    if STAGE >= 3:
        BEDS.extend(GARDEN_BEDS)
        build_garden(random.Random(9))
    build_lawn(dio)

    parts = []
    for key in PARTS:
        if PART_GEO[key]:
            parts.append(make_part(key, PART_GEO[key], dio))
    make_surprises(dio)
    for name, geo in DECOR.items():
        if geo:
            geo.build(name, dio, MATS[DECOR_MAT[name]], normals=DECOR_SHADING.get(name, 'smooth'))
    log('objects:', len(dio.objects), 'vertices:', sum(len(o.data.vertices) for o in dio.objects if o.type == 'MESH'))

    build_studio(studio)
    bpy.data.collections.remove(scratch)

    t = time.time()
    for ob in parts:
        unwrap_uv2(ob)
    log(f'UV2 for {len(parts)} parts in {time.time() - t:.0f}s')
    if CHECK:
        bad = []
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
    out = os.path.join(media, 'cottage') if media else None
    if not NO_RENDER and out:
        os.makedirs(out, exist_ok=True)
        bpy.context.scene.cycles.samples = SAMPLES
        render_preview(os.path.join(out, RENDER_NAME))
        concept = os.path.join(media, 'concepts', 'cottage-A.png')
        if os.path.exists(concept) and not FAST:
            side_by_side(concept, os.path.join(out, RENDER_NAME), os.path.join(out, 'cottage-vs-concept.png'))
    if not NO_EXPORT:
        export_glb(dio)
    log('done')


main()
