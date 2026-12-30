# common.py — shared helpers for the SIEGE PROTOCOL Blender pipeline.
# Run headless:  D:\blender.exe --background --python build_weapons.py
# Every build script writes blender/out/<name>.json; make_assets_js.py then
# assembles siege-fps/assets-data.js from those.

import bpy
import bmesh
import json
import os
import math

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
os.makedirs(OUT, exist_ok=True)

# factory material colors (must match weapons.js ROLE_BY_HEX so skin tinting
# keeps recognising parts by color)
ROLE_HEX = {
    'metal': '#2b2e34',
    'poly': '#16171a',
    'dark': '#0a0b0d',
    'tan': '#9a8265',
    'tand': '#77624a',
}
METAL_ROLES = {'metal', 'tand'}


def _clean():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def _select_only(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def bevel_box(name, size, pos=(0, 0, 0), rot=(0, 0, 0), bevel=0.006, segs=2):
    """Beveled box primitive; size = (w, h, d) in meters."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=pos, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    _select_only(obj)
    bpy.ops.object.transform_apply(scale=True)
    m = obj.modifiers.new('bevel', 'BEVEL')
    m.width = bevel
    m.segments = segs
    bpy.ops.object.modifier_apply(modifier='bevel')
    return obj


def bevel_cyl(name, radius, depth, pos=(0, 0, 0), rot=(0, 0, 0), verts=16, bevel=0.004, segs=2, axis='z'):
    r = rot if axis == 'z' else rot
    if axis == 'z':
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=pos, rotation=rot)
    elif axis == 'x':
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=pos,
                                            rotation=(0, math.pi / 2, 0))
    else:  # 'y'
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=pos,
                                            rotation=(math.pi / 2, 0, 0))
    obj = bpy.context.active_object
    obj.name = name
    m = obj.modifiers.new('bevel', 'BEVEL')
    m.width = bevel
    m.segments = segs
    bpy.ops.object.modifier_apply(modifier='bevel')
    return obj


def join_objects(objs, name):
    """Join a list of objects into one (first becomes active)."""
    if len(objs) == 1:
        objs[0].name = name
        return objs[0]
    _select_only(objs[0])
    for o in objs[1:]:
        o.select_set(True)
    bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = name
    return joined


def mesh_part(obj, name, role=None, animated=False, local_to=None):
    """Serialize an object's evaluated mesh to a part dict.

    animated parts keep their node transform + local-space verts so the game
    rig can move them exactly like the procedural ones; static parts are baked
    into model-root space.
    """
    deps = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(deps)
    me = eval_obj.to_mesh()
    me.calc_loop_triangles()
    mat = obj.matrix_world
    rot3 = mat.to_3x3()
    verts = []
    norms = []
    for v in me.vertices:
        if animated:
            co = v.co  # keep node-local so the game rig pivots correctly
            n = v.normal
        else:
            co = mat @ v.co
            n = (rot3 @ v.normal).normalized()
        verts.append([round(vv, 4) for vv in co])
        norms.append([round(nn, 3) for nn in n])
    idx = []
    for t in me.loop_triangles:
        idx.extend([t.vertices[0], t.vertices[1], t.vertices[2]])
    eval_obj.to_mesh_clear()
    part = {
        'n': name,
        'v': [list(map(float, p)) for p in verts],
        'vn': norms,
        'i': idx,
    }
    if role:
        part['c'] = ROLE_HEX.get(role, role)
        part['m'] = 0.85 if role in METAL_ROLES else 0.25
        part['r'] = 0.35 if role in METAL_ROLES else 0.7
    if animated:
        p, r, s = obj.matrix_world.decompose()
        part['p'] = [round(a, 4) for a in p]
        part['ro'] = [round(a, 4) for a in r.to_euler()]
    return part


def write_model(model_id, parts, empties=None):
    data = {'parts': parts}
    if empties:
        data['empties'] = empties
    with open(os.path.join(OUT, model_id.replace(':', '_') + '.json'), 'w', encoding='utf-8') as f:
        json.dump(data, f, separators=(',', ':'))
    print('wrote', model_id, len(parts), 'parts')


def load_layouts():
    with open(os.path.join(HERE, 'layouts.json'), 'r', encoding='utf-8') as f:
        return json.load(f)