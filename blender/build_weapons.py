# build_weapons.py — high-fidelity weapon viewmodel bodies for the game.
# Bodies only: barrels / muzzle devices / optics / gloved hands stay procedural
# in weapons.js so attachment swapping and the inspect rig keep working.
# Coordinate convention matches weapons.js: origin at receiver center,
# -Z forward, +Y up, meters. Animated nodes: mag / pump / slide / bolt / shells.

import bpy
import math
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (bevel_box, bevel_cyl, join_objects, mesh_part, write_model, _clean, ROLE_HEX)

_clean()

B = bevel_box
C = bevel_cyl


def teeth(x, y, z0, dz, n, w=0.024, h=0.01, d=0.008):
    out = []
    for i in range(n):
        out.append(B('tooth', (w, h, d), (x, y, z0 + i * dz), bevel=0.002))
    return out


def static_role_parts(groups, animated, kind):
    """Join each role list into one static part; export animated nodes."""
    parts = []
    for role, objs in groups.items():
        if not objs:
            continue
        joined = join_objects(objs, role)
        parts.append(mesh_part(joined, role, role=role))
    # animated rig nodes need factory colors too, or the game renders them white
    anim_role = {'mag': 'poly', 'pump': 'tan', 'slide': 'metal', 'bolt': 'metal'}
    for name, obj in animated:
        role = anim_role.get(name) or ('#9c2b20' if name.startswith('shells') else 'dark')
        parts.append(mesh_part(obj, name, role=role, animated=True, local_to=obj.matrix_world.copy()))
        # local_to should be the pivot: for these objects we keep origin at pivot,
        # so matrix_world decomposes to pivot transform; verts exported local.
    return parts


def export_r4c():
    g = {'metal': [], 'poly': [], 'dark': [], 'tan': [], 'tand': []}
    g['tan'].append(B('recv', (0.054, 0.072, 0.3), (0, 0.008, -0.05)))
    g['metal'].append(B('rail', (0.022, 0.01, 0.34), (0, 0.049, -0.09)))
    g['metal'] += teeth(0, 0.057, -0.25, 0.06, 13)
    g['dark'].append(B('eport', (0.004, 0.02, 0.055), (0.028, 0.022, -0.02)))
    bolt = B('bolt', (0.028, 0.012, 0.024), (0, 0.05, 0.1))
    g['metal'].append(B('gas', (0.018, 0.024, 0.05), (0, 0.034, -0.37)))
    g['tan'].append(B('hguard', (0.052, 0.052, 0.2), (0, 0.006, -0.3)))
    g['metal'] += teeth(0, 0.036, -0.39, -0.045, 5)
    for i in range(3):
        g['dark'].append(B('lok', (0.004, 0.011, 0.045), (-0.0265, -0.006, -0.24 - i * 0.06)))
        g['dark'].append(B('lok', (0.004, 0.011, 0.045), (0.0265, -0.006, -0.24 - i * 0.06)))
    g['metal'].append(C('tube', 0.02, 0.12, (0, 0.012, 0.16), axis='z'))
    g['tan'].append(B('stock', (0.045, 0.075, 0.15), (0, -0.004, 0.22)))
    g['poly'].append(B('pad', (0.048, 0.08, 0.02), (0, -0.004, 0.3)))
    grip = B('grip', (0.032, 0.095, 0.05), (0, -0.062, 0.055), rot=(0.25, 0, 0))
    g['poly'].append(grip)
    g['metal'].append(C('fgrip', 0.015, 0.075, (0, -0.058, -0.3)))
    # iron sights
    g['dark'].append(B('fs', (0.006, 0.02, 0.006), (0, 0.062, -0.37)))
    g['dark'].append(B('rs', (0.02, 0.012, 0.008), (0, 0.062, 0.02)))
    # mag pivot at mag well
    mag_pivot = (0, -0.075, -0.085)
    m1 = B('m1', (0.034, 0.08, 0.055), (0, -0.075, -0.085))
    m2 = B('m2', (0.034, 0.075, 0.05), (0, -0.147, -0.103), rot=(0.32, 0, 0))
    mag = join_objects([m1, m2], 'mag')
    mag.location = (0, 0, 0)
    # move origin to pivot: shift mesh by -pivot then set location
    bpy.context.view_layer.objects.active = mag
    bpy.ops.object.select_all(action='DESELECT')
    mag.select_set(True)
    from mathutils import Vector
    for v in mag.data.vertices:
        v.co -= Vector(mag_pivot)
    mag.location = mag_pivot
    mag.rotation_euler = (0.12, 0, 0)
    parts = static_role_parts(g, [('bolt', bolt), ('mag', mag)], 'r4c')
    write_model('wpn:r4c', parts, [{'n': 'muzzle', 'p': [0, 0.012, -0.58]}])


def export_mp5():
    g = {'metal': [], 'poly': [], 'dark': [], 'tan': [], 'tand': []}
    g['metal'].append(B('recv', (0.05, 0.066, 0.28), (0, 0.008, -0.05)))
    g['metal'].append(C('upper', 0.017, 0.2, (0, 0.032, -0.08), axis='z'))
    g['poly'].append(C('hguard', 0.02, 0.11, (0, 0.012, -0.25), axis='z'))
    g['metal'].append(C('rib1', 0.0215, 0.012, (0, 0.012, -0.21), axis='z'))
    g['metal'].append(C('rib2', 0.0215, 0.012, (0, 0.012, -0.29), axis='z'))
    g['metal'].append(C('sarm1', 0.006, 0.15, (-0.02, 0.004, 0.15), axis='z'))
    g['metal'].append(C('sarm2', 0.006, 0.15, (0.02, 0.004, 0.15), axis='z'))
    g['poly'].append(B('plate', (0.055, 0.065, 0.014), (0, 0.004, 0.23)))
    grip = B('grip', (0.032, 0.09, 0.048), (0, -0.06, 0.05), rot=(0.3, 0, 0))
    g['poly'].append(grip)
    bolt = B('bolt', (0.014, 0.014, 0.04), (0, 0.052, 0.05))
    bpy.ops.mesh.primitive_torus_add(major_radius=0.011, minor_radius=0.0025, location=(0, 0.062, -0.02), rotation=(0, 0, 0))
    ring = bpy.context.active_object
    g['metal'].append(ring)
    g['metal'].append(B('fpost', (0.006, 0.018, 0.006), (0, 0.055, -0.31)))
    mag_pivot = (0, -0.09, -0.09)
    m1 = B('m1', (0.03, 0.1, 0.048), (0, -0.09, -0.09))
    m2 = B('m2', (0.03, 0.09, 0.046), (0, -0.178, -0.102), rot=(0.22, 0, 0))
    mag = join_objects([m1, m2], 'mag')
    from mathutils import Vector
    bpy.context.view_layer.objects.active = mag
    bpy.ops.object.select_all(action='DESELECT')
    mag.select_set(True)
    for v in mag.data.vertices:
        v.co -= Vector(mag_pivot)
    mag.location = mag_pivot
    mag.rotation_euler = (0.06, 0, 0)
    parts = static_role_parts(g, [('bolt', bolt), ('mag', mag)], 'mp5')
    write_model('wpn:mp5', parts, [{'n': 'muzzle', 'p': [0, 0.012, -0.47]}])


def export_m590a1():
    g = {'metal': [], 'poly': [], 'dark': [], 'tan': [], 'tand': []}
    g['metal'].append(B('recv', (0.054, 0.068, 0.34), (0, 0.008, -0.04)))
    g['metal'].append(C('tmag', 0.012, 0.38, (0, -0.014, -0.33), axis='z'))
    pump_objs = [C('p', 0.02, 0.16, (0, -0.008, -0.3), axis='z')]
    for i in range(4):
        pump_objs.append(C('pr', 0.0215, 0.008, (0, -0.008, -0.36 + i * 0.04), axis='z'))
    pump = join_objects(pump_objs, 'pump')
    g['tan'].append(B('stock', (0.05, 0.07, 0.2), (0, -0.002, 0.19)))
    g['poly'].append(B('pad', (0.052, 0.075, 0.02), (0, -0.002, 0.3)))
    grip = B('grip', (0.034, 0.09, 0.05), (0, -0.058, 0.06), rot=(0.25, 0, 0))
    g['poly'].append(grip)
    g['metal'].append(B('carrier', (0.012, 0.02, 0.11), (0.033, 0.012, -0.12)))
    g['tan'].append(B('bead', (0.014, 0.02, 0.014), (0, 0.052, -0.56)))
    # shells as 7 animated sub-parts (game toggles visibility during reload)
    shells = []
    for i in range(7):
        s = C('shell%d' % i, 0.008, 0.03, (0.02, -0.03, -0.05 + i * 0.0), axis='z')
        # stack them along the feed ramp like the reload cue
        s.location = (0.02, -0.03 + 0, -0.05)
        s.location = (0.02, -0.02, -0.06 + i * 0.008)
        shells.append(s)
    parts = static_role_parts(g, [('pump', pump)] + [('shells%d' % i, s) for i, s in enumerate(shells)], 'm590a1')
    write_model('wpn:m590a1', parts, [{'n': 'muzzle', 'p': [0, 0.03, -0.6]}])


def export_p226():
    g = {'metal': [], 'poly': [], 'dark': [], 'tan': [], 'tand': []}
    slide = B('slide', (0.034, 0.048, 0.19), (0, 0.018, -0.045))
    for i in range(4):
        g['dark'].append(B('serr', (0.036, 0.03, 0.005), (0, 0.018, 0.02 + i * 0.012)))
    g['poly'].append(B('frame', (0.032, 0.028, 0.16), (0, -0.02, -0.03)))
    g['poly'].append(B('arail', (0.02, 0.012, 0.09), (0, -0.036, -0.08)))
    grip = B('grip', (0.03, 0.095, 0.048), (0, -0.062, 0.045), rot=(0.22, 0, 0))
    g['poly'].append(grip)
    g['poly'].append(B('tl', (0.02, 0.026, 0.055), (0, -0.036, -0.1)))
    g['dark'].append(B('fs', (0.006, 0.012, 0.006), (0, 0.048, -0.125)))
    g['dark'].append(B('rs', (0.02, 0.01, 0.008), (0, 0.046, 0.03)))
    mag_pivot = (0, -0.078, 0.045)
    mag = B('mag', (0.024, 0.075, 0.042), mag_pivot)
    from mathutils import Vector
    bpy.context.view_layer.objects.active = mag
    bpy.ops.object.select_all(action='DESELECT')
    mag.select_set(True)
    for v in mag.data.vertices:
        v.co -= Vector(mag_pivot)
    mag.location = mag_pivot
    parts = static_role_parts(g, [('slide', slide), ('mag', mag)], 'p226')
    write_model('wpn:p226', parts, [{'n': 'muzzle', 'p': [0, 0.018, -0.16]}])


export_r4c()
export_mp5()
export_m590a1()
export_p226()
print('weapons done')