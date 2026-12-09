"""The pig and the tiny cleaner for wash-game: generated meshes cleaned up in Blender 5.3.

Run from the repository root:

    blender --background --python tools/blender/models.py -- --model pig

Options go after a double dash:

    --model NAME   pig, cleaner or all (default all)
    --raw PATH     the generated GLB to start from (default <media>/models/raw/<name>.glb)
    --turn X,Y,Z   degrees that turn the raw mesh upright and to face -Y (overrides the spec)
    --inspect      only place the raw mesh and render it from four sides, to set
                   the turn; prints mesh statistics
    --parts-only   pig: stop after splitting into parts and render them in colours,
                   to tune PIG_RULES quickly
    --no-render    skip the turntable renders
    --no-export    do not write public/models/<name>.glb
    --fast         small, quick renders
    --samples N    render samples (default 128, 16 with --fast)
    --blend PATH   also save the finished scene as a .blend file, for inspection

Input (outside Git): the GLB the image-to-3D generator returned, in
<media>/007-wash-game/models/raw/. Output:

    public/models/<name>.glb                            Draco-compressed, WebP textures
    <media>/007-wash-game/models/<name>-turntable.png   eight views on a turntable
    <media>/007-wash-game/models/<name>-parts.png       pig only: every washable part in its own colour

The media folder is found by walking up from the repository to a folder that
holds media/007-wash-game; set WASH_MEDIA_DIR to override.

Conventions (shared with tools/blender/cottage.py, see docs/art/models.md):
- Metres of diorama space: the turntable is 2 m across (TABLE in src/props.ts),
  and the cottage path is made for a cleaner about 0.1 m tall.
- Blender is Z-up; the glTF exporter converts to Y-up. Models face -Y here,
  which becomes +Z in three.js. The origin is on the ground under the model.
- UVMap (TEXCOORD_0) holds the baked base colour: one atlas per model.
- Every washable part is one mesh object named ``wash:<part>``, with one
  material, a second UV layer ``UV2`` without overlaps (TEXCOORD_1, ``uv1`` in
  three.js) and ambient occlusion baked into UV2 (the material's occlusion map).
  three.js drops the colon from object names; the part key and its label are
  also in ``userData.washPart`` and ``userData.washLabel``.
"""

import json
import os
import struct
import sys
import time
from collections import Counter, defaultdict
from math import cos, pi, radians, sin, sqrt

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

T0 = time.time()


def log(*parts):
    print(f'[models {time.time() - T0:6.1f}s]', *parts, flush=True)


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


MODEL = opt('--model', 'all')
RAW_PATH = opt('--raw', '')
TURN = opt('--turn', '')   # e.g. --turn 0,0,-30 overrides the spec's turn while tuning
INSPECT = opt('--inspect')
PARTS_ONLY = opt('--parts-only')
NO_RENDER = opt('--no-render')
NO_EXPORT = opt('--no-export')
FAST = opt('--fast')
SAMPLES = opt('--samples', 16 if FAST else 128)
BLEND_PATH = opt('--blend', '')

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(HERE, '..', '..'))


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


MEDIA = find_media_dir()
MODELS_MEDIA = os.path.join(MEDIA, 'models') if MEDIA else None

TABLE_R, TABLE_TOP = 1.0, 0.1209   # the turntable, as in buildTurntable (src/props.ts)


# ---------------------------------------------------------------------------
# What each model becomes
# ---------------------------------------------------------------------------

# Part key -> label for the game UI. Order = order in the file.
# The ears are part of the head: in the generated mesh they are fused to it,
# and a part boundary that does not follow the visible ear would confuse the player.
PIG_PARTS = {
    'snout': 'Snout',
    'head': 'Head',
    'back': 'Back',
    'belly': 'Belly',
    'front_legs': 'Front legs',
    'hind_legs': 'Hind legs',
    'tail': 'Tail',
}

SPECS = {
    'pig': dict(
        raw='pig.glb',
        turn=(0.0, 0.0, -90.0),  # degrees about X, Y, Z that make the raw mesh face -Y, upright
        fit=('length', 1.2),    # snout to tail, metres: fills the turntable like the concept
        tris=24000,
        color_px=2048,
        roughness=0.55,
        parts=PIG_PARTS,
        ao_distance=0.2,
        on_table=True,
    ),
    'cleaner': dict(
        raw='cleaner.glb',
        turn=(0.0, 0.0, 0.0),
        fit=('height', 0.1),    # cap to boot soles
        tris=10000,
        color_px=1024,
        roughness=0.7,
        parts=None,             # not washable: one mesh, one material
        on_table=False,
    ),
}


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def lin(hexstr):
    """sRGB hex -> linear RGB tuple."""
    h = hexstr.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def coords(me):
    co = np.empty(len(me.vertices) * 3, dtype=np.float64)
    me.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


def tri_count(me):
    return sum(len(p.vertices) - 2 for p in me.polygons)


def select_only(*obs, active=None):
    bpy.context.view_layer.update()
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or obs[0]


def link(ob, coll=None):
    (coll or bpy.context.scene.collection).objects.link(ob)
    return ob


def setup_cycles(samples):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = samples
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == 'METAL'
        scene.cycles.device = 'GPU'
    except Exception as exc:  # CPU is fine, only slower
        log('GPU not available, using the CPU:', exc)


# ---------------------------------------------------------------------------
# 1. Import and place
# ---------------------------------------------------------------------------

def import_raw(path):
    """Import a GLB and join its meshes into one object with transforms applied."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == 'MESH']
    if not meshes:
        raise SystemExit(f'no mesh in {path}')
    for o in meshes:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    for o in new:
        if o.type != 'MESH':
            bpy.data.objects.remove(o)
    select_only(*meshes)
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ob.name = 'raw'
    return ob


def place(ob, spec):
    """Turn to face -Y, scale to size, and put the origin on the ground under the feet."""
    me = ob.data
    rx, ry, rz = [float(t) for t in TURN.split(',')] if TURN else spec['turn']
    me.transform(Matrix.Rotation(radians(rz), 4, 'Z') @ Matrix.Rotation(radians(ry), 4, 'Y')
                 @ Matrix.Rotation(radians(rx), 4, 'X'))
    co = coords(me)
    lo, hi = co.min(0), co.max(0)
    kind, size = spec['fit']
    s = size / ((hi - lo)[1] if kind == 'length' else (hi - lo)[2])
    # The footprint: what lies in the lowest 4% of the height (hooves, boot soles).
    low = co[co[:, 2] < lo[2] + 0.04 * (hi[2] - lo[2])]
    cx = (low[:, 0].min() + low[:, 0].max()) / 2
    cy = (low[:, 1].min() + low[:, 1].max()) / 2
    me.transform(Matrix.Diagonal((s, s, s, 1.0)) @ Matrix.Translation((-cx, -cy, -lo[2])))
    me.update()
    co = coords(me)
    log(f'placed: size {np.round(co.max(0) - co.min(0), 4)} m, scale x{s:.4f}')
    return s


def mesh_stats(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    islands = face_islands(bm)
    sizes = sorted((len(i) for i in islands), reverse=True)
    stats = dict(
        verts=len(bm.verts), faces=len(bm.faces), tris=tri_count(ob.data),
        islands=len(islands), biggest_islands=sizes[:6],
        boundary_edges=sum(1 for e in bm.edges if e.is_boundary),
        nonmanifold_edges=sum(1 for e in bm.edges if not e.is_manifold and not e.is_boundary),
        uv_layers=[u.name for u in ob.data.uv_layers],
        materials=[m.name for m in ob.data.materials if m],
        images=[i.name + f' {i.size[0]}x{i.size[1]}' for i in bpy.data.images if i.size[0]],
    )
    bm.free()
    return stats


def face_islands(bm):
    """Connected groups of faces (sharing edges)."""
    bm.faces.ensure_lookup_table()
    seen = set()
    islands = []
    for f in bm.faces:
        if f.index in seen:
            continue
        stack, island = [f], []
        seen.add(f.index)
        while stack:
            g = stack.pop()
            island.append(g.index)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen:
                        seen.add(h.index)
                        stack.append(h)
        islands.append(island)
    return islands


# ---------------------------------------------------------------------------
# 2. Clean copy: merged, closed, light, smooth
# ---------------------------------------------------------------------------

def make_clean(raw, name, spec):
    ob = raw.copy()
    ob.data = raw.data.copy()
    ob.name = ob.data.name = name
    link(ob)
    me = ob.data
    me.materials.clear()
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    for attr in [a.name for a in me.color_attributes]:
        me.color_attributes.remove(me.color_attributes[attr])

    size = max(ob.dimensions)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=size * 1e-5)
    # Floating bits: keep islands with at least 2% of the biggest island's faces.
    islands = face_islands(bm)
    biggest = max(len(i) for i in islands)
    drop = {i for isl in islands if len(isl) < 0.02 * biggest for i in isl}
    bm.faces.ensure_lookup_table()
    if drop:
        bmesh.ops.delete(bm, geom=[bm.faces[i] for i in drop], context='FACES')
    log(f'{name}: {len(islands)} islands, dropped {len(drop)} faces of floating bits')
    holes = [e for e in bm.edges if e.is_boundary]
    if holes:
        filled = bmesh.ops.holes_fill(bm, edges=holes, sides=0)['faces']
        bmesh.ops.triangulate(bm, faces=filled)
        log(f'{name}: filled holes with {len(filled)} faces')
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()

    smooth_iters = spec.get('smooth', 0)
    if smooth_iters:
        mod = ob.modifiers.new('smooth', 'LAPLACIANSMOOTH')
        mod.iterations = smooth_iters
        mod.lambda_factor = spec.get('smooth_lambda', 0.5)
        mod.use_volume_preserve = True
        apply_modifiers(ob)

    tris = tri_count(me)
    if tris > spec['tris']:
        mod = ob.modifiers.new('decimate', 'DECIMATE')
        mod.decimate_type = 'COLLAPSE'
        mod.ratio = spec['tris'] / tris
        mod.use_collapse_triangulate = True
        apply_modifiers(ob)
    me.shade_smooth()
    me.update()
    log(f'{name}: {tris} -> {tri_count(me)} triangles')
    return ob


def apply_modifiers(ob):
    select_only(ob)
    for mod in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)


# ---------------------------------------------------------------------------
# 3. UVs and baking
# ---------------------------------------------------------------------------

def unwrap(ob, layer, margin=0.004):
    """Smart UV Project into the named UV layer, then pack it tightly, with no overlaps.

    Smart UV Project puts connected faces that look the same way into one island and does not
    check that the island lies flat. Where the pig's ear lies on its head, the top of the ear
    and the fold under it both face up, so they landed on the same texels: the colour bake wrote
    the fold's deep red onto the ear and the ear's pink into the fold, and they would share one
    spot of the dirt mask. Overlapping faces are projected again as islands of their own, with a
    smaller angle each round and one island per face as the last resort.
    """
    me = ob.data
    uv = me.uv_layers.get(layer) or me.uv_layers.new(name=layer)
    me.uv_layers.active = uv
    select_only(ob)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.context.scene.tool_settings.use_uv_select_sync = True   # UV selection = mesh selection
    bpy.ops.mesh.select_mode(type='FACE')
    bpy.ops.mesh.reveal()
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=radians(60), island_margin=margin, area_weight=0.0,
                             correct_aspect=True, scale_to_bounds=False)
    pack_uv(margin)
    for limit in (45, 30, 0):
        n = select_uv_overlaps(me)
        if not n:
            break
        log(f'{ob.name} {layer}: {n} faces overlap in UV, projected again '
            + (f'at {limit} degrees' if limit else 'one island per face'))
        if limit:
            bpy.ops.uv.smart_project(angle_limit=radians(limit), island_margin=margin, area_weight=0.0,
                                     correct_aspect=True, scale_to_bounds=False)
        else:
            bpy.ops.mesh.mark_seam(clear=False)
            bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=margin)
            bpy.ops.mesh.mark_seam(clear=True)
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.average_islands_scale()
        pack_uv(margin)
    n = select_uv_overlaps(me)
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.object.mode_set(mode='OBJECT')
    if n:
        raise SystemExit(f'{ob.name} {layer}: {n} faces still overlap in UV')
    return uv


def pack_uv(margin):
    try:
        bpy.ops.uv.pack_islands(rotate=True, margin=margin, shape_method='CONCAVE')
    except TypeError:
        bpy.ops.uv.pack_islands(rotate=True, margin=margin)


def select_uv_overlaps(me):
    """Select the faces whose UVs overlap other faces (edit mode, synced selection); return how many.

    The plane cuts leave a few slivers well under a micrometre wide. They have no area to
    share a texel with, so they do not count.
    """
    bpy.ops.mesh.select_all(action='DESELECT')
    bpy.ops.uv.select_overlap()
    return sum(1 for f in bmesh.from_edit_mesh(me).faces if f.select and f.calc_area() > 1e-10)


def image(name, px, color=True):
    img = bpy.data.images.new(name, px, px, alpha=False)
    img.colorspace_settings.name = 'sRGB' if color else 'Non-Color'
    return img


def save_image(img, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()


def emission_from_base_color(ob):
    """Rewire the generator's materials so the bake copies the base colour exactly."""
    for mat in ob.data.materials:
        if not mat:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        out = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None)
        if not bsdf or not out:
            continue
        em = nt.nodes.new('ShaderNodeEmission')
        src = bsdf.inputs['Base Color']
        if src.is_linked:
            nt.links.new(src.links[0].from_socket, em.inputs['Color'])
        else:
            em.inputs['Color'].default_value = src.default_value
        nt.links.new(em.outputs['Emission'], out.inputs['Surface'])


def bake_target(ob, img, uv_map):
    """A throwaway material whose active node is the image to bake into."""
    mat = bpy.data.materials.new(f'bake_{img.name}')
    nt = mat.node_tree
    uv = nt.nodes.new('ShaderNodeUVMap')
    uv.uv_map = uv_map
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    nt.links.new(uv.outputs['UV'], tex.inputs['Vector'])
    nt.nodes.active = tex
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    return mat


def bake_color(raw, clean, name, spec):
    """Base colour of the raw mesh -> the clean mesh's UVMap."""
    setup_cycles(4)
    emission_from_base_color(raw)
    img = image(f'{name}_color', spec['color_px'])
    bake_target(clean, img, 'UVMap')
    size = max(clean.dimensions)
    select_only(raw, clean, active=clean)
    # The clean mesh lies within a millimetre of the raw one. A short ray matters where an ear
    # nearly touches the head: a longer one starts beyond the ear and copies its inner colour.
    bpy.ops.object.bake(type='EMIT', use_selected_to_active=True, cage_extrusion=size * 0.00125,
                        max_ray_distance=size * 0.005, margin=16, margin_type='EXTEND',
                        uv_layer='UVMap', use_clear=True)
    save_image(img, os.path.join(MODELS_MEDIA, 'bake', f'{name}_color.png'))
    log(f'{name}: baked base colour {img.size[0]} px')
    return img


def bake_ao(parts, ground, spec):
    """Ambient occlusion of every washable part into its UV2, with the whole model and the ground as occluders."""
    setup_cycles(96)
    scene = bpy.context.scene
    if not scene.world:
        scene.world = bpy.data.worlds.new('bake')
    scene.world.light_settings.distance = spec.get('ao_distance', 0.2)
    ground.hide_render = False
    out = {}
    for key, ob in parts.items():
        area = sum(p.area for p in ob.data.polygons)
        px = int(min(512, max(128, 2 ** round(np.log2(sqrt(area) * 400)))))
        img = image(f'wash_{key}_ao', px, color=False)
        keep = list(ob.data.materials)
        bake_target(ob, img, 'UV2')
        select_only(ob)
        bpy.ops.object.bake(type='AO', margin=8, margin_type='EXTEND', uv_layer='UV2', use_clear=True)
        ob.data.materials.clear()
        for m in keep:
            ob.data.materials.append(m)
        save_image(img, os.path.join(MODELS_MEDIA, 'bake', f'pig_{key}_ao.png'))
        out[key] = img
        log(f'AO {key}: {px} px')
    ground.hide_render = True
    return out


# ---------------------------------------------------------------------------
# 4. The pig's washable parts
# ---------------------------------------------------------------------------

def thickness(ob, reach):
    """How far a ray travels inwards from each face before it leaves the mesh: ears and tail are thin."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.faces.ensure_lookup_table()
    bvh = BVHTree.FromBMesh(bm)
    out = np.full(len(bm.faces), reach)
    for f in bm.faces:
        n = f.normal
        hit = bvh.ray_cast(f.calc_center_median() - n * 1e-4, -n, reach)
        if hit[0] is not None:
            out[f.index] = hit[3]
    bm.free()
    return out


def pig_labels(ob):
    """Part key for every face, from where it sits on the pig (metres; facing -Y, Z up, origin under the hooves)."""
    me = ob.data
    c = np.empty(len(me.polygons) * 3)
    me.polygons.foreach_get('center', c)
    x, y, z = c.reshape(-1, 3).T
    P = PIG_RULES
    labels = np.full(len(x), 'back', dtype=object)
    labels[z < P['belly_z']] = 'belly'
    n, a = neck_plane()
    labels[((np.stack([x, y, z], 1) - a) @ n < 0) & (z > P['chin_z'])] = 'head'
    # Legs: columns over the four hooves, found from what touches the ground.
    co = coords(me)
    feet = co[co[:, 2] < 0.03]
    for sx in (-1, 1):
        for sy in (-1, 1):
            q = feet[(np.sign(feet[:, 0]) == sx) & (np.sign(feet[:, 1]) == sy)]
            if not len(q):
                continue
            fx, fy = q[:, :2].mean(0)
            leg = (np.hypot(x - fx, y - fy) < P['leg_r']) & (z < P['leg_top'])
            labels[leg] = 'front_legs' if sy < 0 else 'hind_legs'
    # Snout: a short cylinder behind its tip, along the way the face looks.
    d, tip = snout_axis()
    rel = np.stack([x, y, z], 1) - tip
    along = rel @ d
    radial = np.linalg.norm(rel - np.outer(along, d), axis=1)
    labels[(along > -P['snout_len']) & (radial < P['snout_r'])] = 'snout'
    # Tail: the thin curl behind the rump.
    thin = thickness(ob, 0.1) < P['thin']
    labels[(y > P['tail_y']) & (z > P['tail_z']) & (thin | (y > P['tail_y'] + 0.04))] = 'tail'
    return list(labels)


def neck_plane():
    """Normal (towards the body) and a point of the slanted plane between the head and the body."""
    (y0, z0), (y1, z1) = PIG_RULES['neck_top'], PIG_RULES['neck_bottom']
    n = np.array([0.0, z0 - z1, y1 - y0])
    return n / np.linalg.norm(n), np.array([0.0, y0, z0])


def snout_axis():
    a = radians(PIG_RULES['face_turn'])
    return np.array([sin(a), -cos(a), 0.0]), np.array(PIG_RULES['snout_tip'])


def pig_cuts(ob):
    """Cut the mesh along the straight part boundaries, so the parts get clean edges, not zigzags."""
    P = PIG_RULES
    d, tip = snout_axis()
    n, a = neck_plane()
    planes = [(tuple(a), tuple(n)), ((0, 0, P['chin_z']), (0, 0, 1)),
              ((0, 0, P['belly_z']), (0, 0, 1)), ((0, 0, P['leg_top']), (0, 0, 1)),
              (tuple(tip - d * P['snout_len']), tuple(d))]
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    for co, no in planes:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()
    log(f'cut along the part boundaries: {tri_count(ob.data)} triangles')


# Boundaries in metres, in the placed pig (1.2 m long, snout towards -Y, hooves at z = 0).
# Measured on the TRELLIS mesh of 2026-12-03; see docs/art/models.md.
PIG_RULES = dict(
    belly_z=0.44,              # below: belly, above: back
    neck_top=(-0.09, 0.85),    # (y, z): the head (with the ears) is in front of the slanted
    neck_bottom=(-0.21, 0.38), # plane through these two points, behind the ears down to the jowls...
    chin_z=0.38,               # ...and above this
    leg_r=0.12,                # leg columns around the hooves...
    leg_top=0.16,              # ...up to where they meet the belly
    face_turn=35.0,            # the head looks this many degrees from -Y towards +X (the pig's left)
    snout_tip=(0.26, -0.51, 0.635),
    snout_len=0.065,
    snout_r=0.085,
    thin=0.08,                 # the tail is thinner than this
    tail_y=0.5,
    tail_z=0.45,
)

# Parts that are more than one piece of surface.
PIECES = {'front_legs': 2, 'hind_legs': 2}


def tidy_labels(ob, labels, rounds=10):
    """Majority filter over neighbouring faces, then one connected piece per part."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.faces.ensure_lookup_table()
    nbrs = [[h.index for e in f.edges for h in e.link_faces if h is not f] for f in bm.faces]
    lab = list(labels)
    for _ in range(rounds):
        new = list(lab)
        for i, ns in enumerate(nbrs):
            if not ns:
                continue
            k, cnt = Counter(lab[j] for j in ns).most_common(1)[0]
            if k != lab[i] and cnt * 2 > len(ns):
                new[i] = k
        lab = new
    # Small stray pieces join the part they touch most.
    for _ in range(3):
        changed = False
        for key in set(lab):
            comps = []
            seen = set()
            for i in range(len(lab)):
                if lab[i] != key or i in seen:
                    continue
                stack, comp = [i], []
                seen.add(i)
                while stack:
                    j = stack.pop()
                    comp.append(j)
                    for k in nbrs[j]:
                        if lab[k] == key and k not in seen:
                            seen.add(k)
                            stack.append(k)
                comps.append(comp)
            comps.sort(key=len, reverse=True)
            keep = PIECES.get(key, 1)
            for comp in comps[keep:]:
                border = Counter(lab[k] for j in comp for k in nbrs[j] if lab[k] != key)
                if border:
                    target = border.most_common(1)[0][0]
                    for j in comp:
                        lab[j] = target
                    changed = True
        if not changed:
            break
    bm.free()
    return lab


def split_parts(ob, labels, parts):
    """One object per part, keeping the smooth normals across the seams."""
    me = ob.data
    vnorm = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('normal', vnorm)
    vnorm = vnorm.reshape(-1, 3)
    tree = KDTree(len(me.vertices))
    for v in me.vertices:
        tree.insert(v.co, v.index)
    tree.balance()
    out = {}
    for key, label in parts.items():
        pme = me.copy()
        bm = bmesh.new()
        bm.from_mesh(pme)
        bm.faces.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if labels[f.index] != key], context='FACES')
        bm.to_mesh(pme)
        bm.free()
        if not pme.polygons:
            log(f'part {key}: no faces, skipped')
            continue
        normals = [vnorm[tree.find(v.co)[1]] for v in pme.vertices]
        pme.normals_split_custom_set_from_vertices(normals)
        pob = bpy.data.objects.new(f'wash:{key}', pme)
        pme.name = f'wash_{key}'
        pob['washPart'] = key
        pob['washLabel'] = label
        link(pob)
        out[key] = pob
        log(f'part {key}: {tri_count(pme)} triangles')
    return out


def tail_pivot(ob):
    """Put the tail's origin where it meets the body, so the game can wiggle it."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    edge = [v.co.copy() for v in bm.verts if v.is_boundary]
    bm.free()
    if not edge:
        return
    root = sum(edge, Vector()) / len(edge)
    ob.data.transform(Matrix.Translation(-root))
    ob.location = root


# ---------------------------------------------------------------------------
# 5. Materials for the game
# ---------------------------------------------------------------------------

def gltf_output_group():
    """The node group the glTF exporter reads the occlusion map from."""
    ng = bpy.data.node_groups.get('glTF Material Output')
    if ng:
        return ng
    ng = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
    ng.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    ng.interface.new_socket('Thickness', in_out='INPUT', socket_type='NodeSocketFloat')
    return ng


def game_material(name, color_img, roughness, ao_img=None):
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links
    bsdf = nodes.get('Principled BSDF')
    uv0 = nodes.new('ShaderNodeUVMap')
    uv0.uv_map = 'UVMap'
    tex = nodes.new('ShaderNodeTexImage')
    tex.image = color_img
    links.new(uv0.outputs['UV'], tex.inputs['Vector'])
    links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = 0.0
    if ao_img is not None:
        uv1 = nodes.new('ShaderNodeUVMap')
        uv1.uv_map = 'UV2'
        ao = nodes.new('ShaderNodeTexImage')
        ao.image = ao_img
        links.new(uv1.outputs['UV'], ao.inputs['Vector'])
        sep = nodes.new('ShaderNodeSeparateColor')
        links.new(ao.outputs['Color'], sep.inputs['Color'])
        grp = nodes.new('ShaderNodeGroup')
        grp.node_tree = gltf_output_group()
        links.new(sep.outputs['Red'], grp.inputs['Occlusion'])
    return mat


# ---------------------------------------------------------------------------
# 6. Export and check
# ---------------------------------------------------------------------------

def export_glb(obs, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    select_only(*obs)
    want = dict(
        filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
        export_texcoords=True, export_normals=True, export_tangents=False, export_materials='EXPORT',
        export_image_format='WEBP', export_image_quality=90, export_extras=True,
        export_animations=False, export_skins=False, export_morph=False, export_cameras=False,
        export_lights=False, export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6, export_draco_position_quantization=14,
        export_draco_normal_quantization=10, export_draco_texcoord_quantization=12,
    )
    known = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    skipped = [k for k in want if k not in known]
    if skipped:
        log('exporter does not know', skipped)
    bpy.ops.export_scene.gltf(**{k: v for k, v in want.items() if k in known})
    log(f'exported {os.path.relpath(path, REPO)}: {os.path.getsize(path) / 1e6:.2f} MB')


def read_glb_json(path):
    with open(path, 'rb') as f:
        data = f.read()
    magic, _, _ = struct.unpack_from('<III', data, 0)
    assert magic == 0x46546C67, 'not a GLB'
    length, kind = struct.unpack_from('<II', data, 12)
    assert kind == 0x4E4F534A
    return json.loads(data[20:20 + length])


def check_glb(path, washable):
    """Read the written file back: names, UV sets, occlusion maps, size, origin."""
    g = read_glb_json(path)
    problems = []
    names = [n.get('name', '') for n in g.get('nodes', [])]
    for node in g.get('nodes', []):
        if 'mesh' not in node:
            continue
        mesh = g['meshes'][node['mesh']]
        for prim in mesh['primitives']:
            attrs = prim.get('extensions', {}).get('KHR_draco_mesh_compression', {}).get('attributes', prim['attributes'])
            mat = g['materials'][prim['material']] if 'material' in prim else {}
            if node['name'].startswith('wash:'):
                if 'TEXCOORD_1' not in attrs:
                    problems.append(f"{node['name']}: no TEXCOORD_1")
                if mat.get('occlusionTexture', {}).get('texCoord') != 1:
                    problems.append(f"{node['name']}: occlusion map not on TEXCOORD_1")
                if 'washPart' not in node.get('extras', {}):
                    problems.append(f"{node['name']}: no washPart extra")
            if 'baseColorTexture' not in mat.get('pbrMetallicRoughness', {}):
                problems.append(f"{node['name']}: no base colour texture")
    parts = [n for n in names if n.startswith('wash:')]
    if washable and not parts:
        problems.append('no wash: parts')
    reset()
    bpy.ops.import_scene.gltf(filepath=path)
    co = np.concatenate([np.array([o.matrix_world @ v.co for v in o.data.vertices])
                         for o in bpy.data.objects if o.type == 'MESH'])
    lo, hi = co.min(0), co.max(0)
    tris = sum(tri_count(o.data) for o in bpy.data.objects if o.type == 'MESH')
    uv_ok = all(len(o.data.uv_layers) >= (2 if o.name.startswith('wash:') else 1)
                for o in bpy.data.objects if o.type == 'MESH')
    if not uv_ok:
        problems.append('UV layers missing after re-import')
    log(f'check {os.path.basename(path)}: {tris} triangles, size {np.round(hi - lo, 4)} m, '
        f'feet at z={lo[2]:.4f}, centre x={(lo[0] + hi[0]) / 2:.3f} y={(lo[1] + hi[1]) / 2:.3f}, '
        f'parts {parts or "-"}, extensions {g.get("extensionsUsed")}')
    for p in problems:
        log('PROBLEM', p)
    return not problems


# ---------------------------------------------------------------------------
# 7. Pictures: inspection views and turntables
# ---------------------------------------------------------------------------

def studio(target_h, cam_dist, table):
    """Warm studio like the cottage previews: cream backdrop, low sun, soft fill."""
    scene = bpy.context.scene
    coll = scene.collection
    s = target_h / 0.35    # light rig scale relative to a 0.35 m tall subject

    floor = bpy.data.meshes.new('backdrop')
    bm = bmesh.new()
    prof = [(-8.0, 0.0)] + [(3.0 + 2.5 * sin(pi / 2 * i / 24), 2.5 - 2.5 * cos(pi / 2 * i / 24)) for i in range(1, 25)] + [(5.5, 9.0)]
    rows = [[bm.verts.new((x * s, y * s, z * s)) for (y, z) in prof] for x in (-9.0, 9.0)]
    for i in range(len(prof) - 1):
        bm.faces.new((rows[0][i], rows[0][i + 1], rows[1][i + 1], rows[1][i]))
    bm.to_mesh(floor)
    bm.free()
    floor.shade_smooth()
    back = bpy.data.materials.new('backdrop')
    b = back.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = lin('#efcab6') + (1.0,)
    b.inputs['Roughness'].default_value = 1.0
    floor.materials.append(back)
    link(bpy.data.objects.new('backdrop', floor))

    if table:
        bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=TABLE_R, depth=TABLE_TOP, location=(0, 0, TABLE_TOP / 2))
        disc = bpy.context.active_object
        disc.name = 'turntable'
        wood = bpy.data.materials.new('walnut')
        w = wood.node_tree.nodes.get('Principled BSDF')
        w.inputs['Base Color'].default_value = lin('#8a5a3c') + (1.0,)
        w.inputs['Roughness'].default_value = 0.55
        disc.data.materials.append(wood)
        bev = disc.modifiers.new('bevel', 'BEVEL')
        bev.width = 0.02
        bev.segments = 4
        disc.data.shade_smooth()

    world = bpy.data.worlds.new('studio')
    scene.world = world
    bg = world.node_tree.nodes.get('Background')
    bg.inputs['Color'].default_value = lin('#f6d8c4') + (1.0,)
    bg.inputs['Strength'].default_value = 0.35

    def light(name, kind, loc, aim, energy, color, size=1.0, angle=None):
        data = bpy.data.lights.new(name, kind)
        data.energy = energy
        data.color = color
        if kind == 'AREA':
            data.size = size
            data.shape = 'DISK'
        if angle is not None:
            data.angle = angle
        ob = bpy.data.objects.new(name, data)
        ob.location = loc
        ob.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        link(ob)

    mid = (0, 0, target_h * 0.5)
    light('sun', 'SUN', (-2.7 * s, -2.4 * s, 2.7 * s), mid, 4.2, lin('#ffcb8c'), angle=radians(7))
    light('fill', 'AREA', (2.6 * s, -3.2 * s, 1.6 * s), mid, 220.0 * s * s, lin('#ffe2cc'), size=3.0 * s)
    light('rim', 'AREA', (-1.6 * s, 2.6 * s, 2.8 * s), mid, 520.0 * s * s, lin('#ffc27a'), size=1.6 * s)

    cam_data = bpy.data.cameras.new('camera')
    cam_data.lens = 50
    cam = bpy.data.objects.new('camera', cam_data)
    link(cam)
    target = Vector(mid)
    elev = radians(22)
    cam.location = target + Vector((0, -cos(elev), sin(elev))) * cam_dist
    cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam
    scene.view_settings.view_transform = 'Khronos PBR Neutral'
    scene.cycles.use_denoising = True
    scene.cycles.use_adaptive_sampling = True
    return cam


def render(path, px):
    scene = bpy.context.scene
    scene.render.resolution_x = scene.render.resolution_y = px
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def contact_sheet(paths, cols, out):
    imgs = [bpy.data.images.load(p) for p in paths]
    w, h = imgs[0].size
    rows = (len(imgs) + cols - 1) // cols
    sheet = np.ones((rows * h, cols * w, 4), dtype=np.float32)
    for i, img in enumerate(imgs):
        px = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        r, c = i // cols, i % cols
        y0 = (rows - 1 - r) * h      # Blender images are stored bottom-up
        sheet[y0:y0 + h, c * w:(c + 1) * w] = px.reshape(h, w, 4)
    big = bpy.data.images.new(os.path.basename(out), cols * w, rows * h, alpha=False)
    big.pixels.foreach_set(sheet.ravel())
    save_image(big, out)
    for img in imgs:
        bpy.data.images.remove(img)
    log('saved', out)


def turntable(root, name, spec, views=8):
    """Eight views on a turntable, the model turning and the light staying put."""
    co = np.concatenate([np.array([o.matrix_world @ v.co for v in o.data.vertices])
                         for o in root.children_recursive if o.type == 'MESH'] if root.type == 'EMPTY'
                        else [np.array([root.matrix_world @ v.co for v in root.data.vertices])])
    h = co[:, 2].max()
    radius = np.linalg.norm(co[:, :2], axis=1).max()
    table = spec['on_table']
    if table:
        root.location.z = TABLE_TOP
    dist = TABLE_R * 3.4 if table else max(radius * 1.6, h) * 2.1
    setup_cycles(SAMPLES)
    studio(h, dist, table)
    px = 256 if FAST else 640
    paths = []
    tmp = os.path.join(MODELS_MEDIA, 'turntable', name)
    os.makedirs(tmp, exist_ok=True)
    root.rotation_mode = 'XYZ'   # the glTF importer leaves objects in quaternion mode
    for i in range(views):
        root.rotation_euler.z = 2 * pi * i / views
        p = os.path.join(tmp, f'{name}-{i * 360 // views:03d}.png')
        render(p, px)
        paths.append(p)
    contact_sheet(paths, 4, os.path.join(MODELS_MEDIA, f'{name}-turntable.png'))
    root.rotation_euler.z = 0
    root.location.z = 0


FLAT_VIEWS = {'front': (0, -1, 0), 'right': (-1, 0, 0), 'back': (0, 1, 0), 'left': (1, 0, 0),
              'top': (0, 0, 1), 'below': (0, 0, -1)}


def flat_views(obs, name, out, views, color_type):
    """Flat-lit orthographic views (Workbench), for checking the turn and the parts."""
    scene = bpy.context.scene
    co = np.concatenate([np.array([o.matrix_world @ v.co for v in o.data.vertices]) for o in obs])
    lo, hi = co.min(0), co.max(0)
    centre = Vector(((lo + hi) / 2).tolist())
    span = float(max(hi - lo)) * 1.15
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO' if color_type == 'OBJECT' else 'FLAT'
    scene.display.shading.color_type = color_type
    scene.view_settings.view_transform = 'Standard'
    cam_data = bpy.data.cameras.new('ortho')
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = span
    cam = link(bpy.data.objects.new('ortho', cam_data))
    scene.camera = cam
    paths = []
    tmp = os.path.join(MODELS_MEDIA, 'inspect')
    os.makedirs(tmp, exist_ok=True)
    for view in views:
        d = Vector(FLAT_VIEWS[view])
        cam.location = centre + d * span * 2
        if view == 'top':
            cam.rotation_euler = (0.0, 0.0, 0.0)
        elif view == 'below':
            cam.rotation_euler = (pi, 0.0, 0.0)
        else:
            cam.rotation_euler = (centre - cam.location).to_track_quat('-Z', 'Y').to_euler()
        p = os.path.join(tmp, f'{name}-{view}.png')
        render(p, 512)
        paths.append(p)
    contact_sheet(paths, min(len(paths), 3 if len(paths) > 4 else 4), out)
    bpy.data.objects.remove(cam)


def inspect(raw, name):
    flat_views([raw], name, os.path.join(MODELS_MEDIA, 'inspect', f'{name}-inspect.png'),
               ['front', 'right', 'back', 'top'], 'TEXTURE')


PART_COLOURS = {'snout': '#ff4fa3', 'head': '#ffb000', 'back': '#22c55e',
                'belly': '#06b6d4', 'front_legs': '#ef4444', 'hind_legs': '#3b82f6', 'tail': '#1f2937'}


def parts_preview(parts, name):
    for key, ob in parts.items():
        ob.color = lin(PART_COLOURS.get(key, '#888888')) + (1.0,)
    flat_views(list(parts.values()), f'{name}-parts', os.path.join(MODELS_MEDIA, f'{name}-parts.png'),
               ['front', 'right', 'back', 'left', 'top', 'below'], 'OBJECT')


# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------

def build(name):
    spec = SPECS[name]
    raw_path = RAW_PATH or os.path.join(MODELS_MEDIA, 'raw', spec['raw'])
    log(f'{name}: from {raw_path}')
    reset()
    raw = import_raw(raw_path)
    place(raw, spec)
    log(f'{name} raw:', mesh_stats(raw))
    if INSPECT:
        inspect(raw, name)
        return True

    clean = make_clean(raw, name, spec)
    if spec['parts']:
        pig_cuts(clean)
    if PARTS_ONLY and spec['parts']:
        bpy.data.objects.remove(raw)
        parts = split_parts(clean, tidy_labels(clean, pig_labels(clean)), spec['parts'])
        bpy.data.objects.remove(clean)
        parts_preview(parts, name)
        return True
    unwrap(clean, 'UVMap')
    color = bake_color(raw, clean, name, spec)
    bpy.data.objects.remove(raw)

    if spec['parts']:
        labels = tidy_labels(clean, pig_labels(clean))
        log('faces per part:', dict(Counter(labels)))
        parts = split_parts(clean, labels, spec['parts'])
        bpy.data.objects.remove(clean)
        parts_preview(parts, name)
        for ob in parts.values():
            unwrap(ob, 'UV2', margin=0.006)
            ob.data.uv_layers.active = ob.data.uv_layers['UVMap']
        bpy.ops.mesh.primitive_plane_add(size=6.0)
        ground = bpy.context.active_object
        ground.name = 'ground'
        ao = bake_ao(parts, ground, spec)
        bpy.data.objects.remove(ground)
        root = link(bpy.data.objects.new(name, None))
        for key, ob in parts.items():
            ob.data.materials.clear()
            ob.data.materials.append(game_material(f'wash_{key}', color, spec['roughness'], ao[key]))
            if key == 'tail':
                tail_pivot(ob)
            ob.parent = root
        meshes = list(parts.values())
    else:
        clean.data.materials.clear()
        clean.data.materials.append(game_material(name, color, spec['roughness']))
        root = clean
        meshes = [clean]

    glb = os.path.join(REPO, 'public', 'models', f'{name}.glb')
    if not NO_EXPORT:
        export_glb([root] + [m for m in meshes if m is not root], glb)
    if not NO_RENDER:
        turntable(root, name, spec)
    if BLEND_PATH:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(BLEND_PATH))
    return check_glb(glb, bool(spec['parts'])) if not NO_EXPORT else True


def main():
    if not MODELS_MEDIA:
        raise SystemExit('media/007-wash-game not found; set WASH_MEDIA_DIR')
    names = list(SPECS) if MODEL == 'all' else [MODEL]
    ok = all([build(n) for n in names])
    log('done' if ok else 'done, with problems')
    if not ok:
        sys.exit(1)


if __name__ == '__main__':   # tools/blender/dog.py imports the helpers above
    main()
