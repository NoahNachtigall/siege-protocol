# build_operators.py — high-fidelity operator (bot player) models.
# Parts named to match bots.js: legs / torso / vest / head / helmet / armL /
# armR / gun. Feet on y=0, facing -Z (same convention as the game).

import bpy
import math
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import bevel_box, bevel_cyl, join_objects, mesh_part, write_model, _clean

_clean()

B = bevel_box
C = bevel_cyl

TEAMS = {
    'atk': {'uniform': '#2e6db3', 'accent': '#20508a'},
    'def': {'uniform': '#b3542e', 'accent': '#8a3d1f'},
}


def build_operator(team):
    u = TEAMS[team]['uniform']
    a = TEAMS[team]['accent']
    parts = []

    def add(obj, name, color, m=0.15, r=0.8):
        parts.append({'n': name, 'c': color, 'm': m, 'r': r,
                      'v': [[round(vv, 4) for vv in (obj.matrix_world @ v.co)] for v in obj.data.vertices],
                      'vn': [[round(nn, 3) for nn in (obj.matrix_world.to_3x3() @ v.normal).normalized()] for v in obj.data.vertices],
                      'i': [k for tri in obj.data.loop_triangles for k in tri.vertices]})

    # legs: two legs + boots + belt
    legs = []
    legs.append(B('lL', (0.15, 0.78, 0.17), (-0.1, 0.42, 0)))
    legs.append(B('lR', (0.15, 0.78, 0.17), (0.1, 0.42, 0)))
    legs.append(B('bootL', (0.16, 0.1, 0.26), (-0.1, 0.05, -0.03)))
    legs.append(B('bootR', (0.16, 0.1, 0.26), (0.1, 0.05, -0.03)))
    legs.append(B('belt', (0.37, 0.09, 0.24), (0, 0.83, 0)))
    add(join_objects(legs, 'legs'), 'legs', '#23262b', 0.1, 0.85)

    # torso: chest block + shoulder taper
    tor = [B('chest', (0.42, 0.5, 0.26), (0, 1.14, 0)),
           B('abs', (0.34, 0.16, 0.22), (0, 0.9, 0)),
           B('shL', (0.12, 0.14, 0.24), (-0.26, 1.34, 0)),
           B('shR', (0.12, 0.14, 0.24), (0.26, 1.34, 0))]
    add(join_objects(tor, 'torso'), 'torso', u, 0.15, 0.8)

    # vest: front/back plates + pouches
    ves = [B('vp', (0.4, 0.36, 0.06), (0, 1.16, -0.15)),
           B('vbk', (0.4, 0.36, 0.06), (0, 1.16, 0.15))]
    for i in range(3):
        ves.append(B('pouch', (0.09, 0.1, 0.05), (-0.12 + i * 0.12, 1.02, -0.17)))
    ves.append(B('pack', (0.3, 0.3, 0.12), (0, 1.14, 0.2)))
    add(join_objects(ves, 'vest'), 'vest', '#181a1d', 0.1, 0.9)

    # head: skull + helmet + visor
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.135, location=(0, 1.56, 0))
    head = bpy.context.active_object
    add(head, 'head', '#c9a184', 0.0, 0.9)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=0.152, location=(0, 1.585, 0))
    hel = bpy.context.active_object
    hel.scale = (1, 1, 0.72)
    visor = B('visor', (0.2, 0.06, 0.05), (0, 1.55, -0.11))
    add(join_objects([hel, visor], 'helmet'), 'helmet', '#181a1d', 0.3, 0.5)

    # arms: upper + glove, posed slightly forward
    armL = [B('uaL', (0.1, 0.42, 0.1), (-0.29, 1.14, 0.04), rot=(0.25, 0, 0.12)),
            B('glL', (0.09, 0.1, 0.09), (-0.31, 0.94, 0.12))]
    add(join_objects(armL, 'armL'), 'armL', u, 0.15, 0.8)
    armR = [B('uaR', (0.1, 0.42, 0.1), (0.29, 1.14, 0.08), rot=(0.5, 0, -0.12)),
            B('glR', (0.09, 0.1, 0.09), (0.27, 1.0, 0.26))]
    add(join_objects(armR, 'armR'), 'armR', u, 0.15, 0.8)

    # gun: simplified carbine held across the body
    gun = [B('rcv', (0.05, 0.07, 0.3), (0.16, 1.28, 0.16)),
           B('hg', (0.045, 0.05, 0.18), (0.16, 1.27, -0.08)),
           C('brl', 0.01, 0.16, (0.16, 1.28, -0.25), axis='z'),
           B('stk', (0.04, 0.07, 0.12), (0.16, 1.28, 0.36)),
           B('mg', (0.032, 0.09, 0.05), (0.16, 1.2, 0.06), rot=(0.2, 0, 0))]
    add(join_objects(gun, 'gun'), 'gun', '#1a1c1f', 0.7, 0.4)
    return parts


for team in ('atk', 'def'):
    write_model('op:' + team, build_operator(team))
print('operators done')