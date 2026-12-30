# build_maps.py — high-fidelity map dressing layer for SIEGE PROTOCOL.
# Reads blender/layouts.json (collider dump from the running game) and builds:
#   * beveled "shell" covers slightly larger than every wall/furniture collider
#     (the procedural boxes stay inside for collision/LOS — visuals only swap)
#   * theme prop kits (crates, barrels, stalls, pipes, lanterns, beams...)
#   * floor dressing patches
# Soft walls, planks and railings stay procedural (destructibles / thin parts).
# Everything is decorative: no colliders, nothing inside the objective zone.

import bpy
import math
import random
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import bevel_box, bevel_cyl, join_objects, mesh_part, write_model, _clean, load_layouts

_clean()

B = bevel_box
C = bevel_cyl

THEMES = {
    'relay-depot': {
        'wall': ['#7a746a', '#6e685e', '#847d70'], 'trim': '#4a453c',
        'furn': ['#8a6f4d', '#77624a', '#5d5347'],
        'props': ['crate', 'crate', 'barrel', 'sandbag', 'pipes', 'lamp'],
    },
    'pinewatch-outpost': {
        'wall': ['#6e5138', '#5f4630', '#7a5c40'], 'trim': '#3d2c1d',
        'furn': ['#8a6f4d', '#6e5138', '#4f3b28'],
        'props': ['woodpile', 'crate', 'pallet', 'lantern', 'posts'],
    },
    'foundry-social': {
        'wall': ['#7a4038', '#6d3a32', '#84493f'], 'trim': '#33383f',
        'furn': ['#4a3a30', '#5d4a3a', '#33383f'],
        'props': ['pipes', 'column', 'neon', 'crate', 'barrel'],
    },
    'night-market': {
        'wall': ['#4a4f58', '#41464e', '#565b64'], 'trim': '#2a2e34',
        'furn': ['#6a4a32', '#5d4a3a', '#3a3f46'],
        'props': ['awning', 'lantern', 'crate', 'produce', 'ac'],
    },
}

SKIN = '#c9a184'


def part(obj, name, color, m=0.1, r=0.8, e=None):
    d = {'n': name, 'c': color, 'm': m, 'r': r}
    if e:
        d['e'] = e
    deps = bpy.context.evaluated_depsgraph_get()
    eo = obj.evaluated_get(deps)
    me = eo.to_mesh()
    me.calc_loop_triangles()
    mat = obj.matrix_world
    rot3 = mat.to_3x3()
    d['v'] = [[round(x, 3) for x in (mat @ v.co)] for v in me.vertices]
    d['vn'] = [[round(x, 3) for x in (rot3 @ v.normal).normalized()] for v in me.vertices]
    d['i'] = [k for t in me.loop_triangles for k in t.vertices]
    eo.to_mesh_clear()
    return d


def build_map(map_id, data):
    rng = random.Random(hash(map_id) & 0xffff)
    th = THEMES[map_id]
    parts = []
    boxes = data['boxes']
    obj = data['objective']

    # bounds from floors
    xs, zs = [], []
    for b in boxes:
        if b['t'] == 'floor':
            xs += [b['n'][0], b['N'][0]]
            zs += [b['n'][2], b['N'][2]]
    minx, maxx, minz, maxz = min(xs), max(xs), min(zs), max(zs)

    def near_obj(x, z, pad=1.2):
        return abs(x - obj['x']) < obj['r'] + pad and abs(z - obj['z']) < obj['r'] + pad

    # ---- wall / furniture shells ----
    wall_boxes = [b for b in boxes if b['t'] in ('wall', 'furniture', 'platform')]
    for i, b in enumerate(wall_boxes):
        x0, y0, z0 = b['n']
        x1, y1, z1 = b['N']
        w, h, d = x1 - x0, y1 - y0, z1 - z0
        cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
        cy = (y0 + y1) / 2
        if b['t'] == 'wall':
            col = rng.choice(th['wall'])
            inf = 0.05
        else:
            col = rng.choice(th['furn'])
            inf = 0.03
        if h < 0.12:  # thin floor-ish slabs: skip
            continue
        shell = B('shell', (w + inf * 2, h + inf, d + inf * 2), (cx, cy, cz), bevel=0.012, segs=1)
        parts.append(part(shell, 'shell%d' % i, col, 0.05, 0.85))
        # top cap trim on tall walls
        if b['t'] == 'wall' and h >= 2.4:
            cap = B('cap', (w + 0.12, 0.07, d + 0.12), (cx, y1 + 0.02, cz), bevel=0.01, segs=1)
            parts.append(part(cap, 'cap%d' % i, th['trim'], 0.2, 0.6))

    # ---- props along walls ----
    tall = [b for b in boxes if b['t'] == 'wall' and (b['N'][1] - b['n'][1]) >= 2.2]
    rng.shuffle(tall)
    placed = 0
    for b in tall:
        if placed >= 90:
            break
        if rng.random() > 0.55:
            continue
        x0, y0, z0 = b['n']
        x1, y1, z1 = b['N']
        w, d = x1 - x0, z1 - z0
        cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
        kind = rng.choice(th['props'])
        # pick a face: prefer the longer axis faces
        if w >= d:
            fx, fz = cx, cz + (d / 2 + 0.35 if rng.random() < 0.5 else -1) * (d / 2 + 0.35)
            along = (x1 - x0)
        else:
            fx, fz = cx + (w / 2 + 0.35 if rng.random() < 0.5 else -1) * (w / 2 + 0.35), cz
            along = (z1 - z0)
        if near_obj(fx, fz):
            continue
        placed += 1
        if kind == 'crate':
            s = rng.uniform(0.4, 0.7)
            parts.append(part(B('cr', (s, s, s), (fx, s / 2, fz), rot=(0, rng.uniform(0, 1.5), 0)), 'prop', rng.choice(th['furn']), 0.05, 0.8))
            if rng.random() < 0.5:
                s2 = s * 0.7
                parts.append(part(B('cr2', (s2, s2, s2), (fx + 0.05, s + s2 / 2, fz)), 'prop', rng.choice(th['furn']), 0.05, 0.8))
        elif kind == 'barrel':
            parts.append(part(C('brl', 0.22, 0.6, (fx, 0.3, fz)), 'prop', rng.choice(['#8a3a2a', '#3a5a6a', '#6a5a3a']), 0.4, 0.5))
        elif kind == 'sandbag':
            for k in range(3):
                parts.append(part(B('sb', (0.5, 0.16, 0.28), (fx - 0.25 + k * 0.26, 0.08 + (k % 2) * 0.16, fz)), 'prop', '#6a6a4a', 0.0, 0.95))
        elif kind == 'pipes':
            parts.append(part(C('pipe', 0.06, min(along, 4), (fx, 2.35, fz), axis='x' if w >= d else 'z'), 'prop', '#3a3f46', 0.8, 0.35))
            parts.append(part(C('pipe2', 0.045, min(along, 4), (fx, 2.2, fz), axis='x' if w >= d else 'z'), 'prop', '#5a4a3a', 0.7, 0.4))
        elif kind == 'column':
            parts.append(part(B('col', (0.22, 2.9, 0.22), (fx, 1.45, fz)), 'prop', '#33383f', 0.6, 0.5))
        elif kind == 'neon':
            col = rng.choice(['#37e0c8', '#e05a8a', '#e0b03a'])
            parts.append(part(B('neon', (min(along, 2.5), 0.06, 0.06), (fx, 2.3, fz)), 'prop', col, 0.0, 0.4, e=col))
        elif kind == 'lamp':
            parts.append(part(B('lamp', (0.16, 0.1, 0.16), (fx, 2.7, fz)), 'prop', '#ffd9a0', 0.0, 0.5, e='#ffb45a'))
        elif kind == 'lantern':
            col = rng.choice(['#ff6a4a', '#ffc14a', '#4ae0c8'])
            parts.append(part(B('lan', (0.12, 0.18, 0.12), (fx, 2.45, fz)), 'prop', col, 0.0, 0.5, e=col))
        elif kind == 'awning':
            col = rng.choice(['#2a6a6a', '#a03a3a', '#6a5a2a'])
            parts.append(part(B('aw', (min(along, 2.2), 0.05, 0.7), (fx, 2.25, fz + (0.2 if fz > cz else -0.2)), rot=(0.18, 0, 0)), 'prop', col, 0.0, 0.9))
        elif kind == 'produce':
            for k in range(3):
                parts.append(part(B('pr', (0.22, 0.14, 0.22), (fx - 0.24 + k * 0.24, 0.07, fz)), 'prop', rng.choice(['#7a9a3a', '#c07a2a', '#a03a3a']), 0.0, 0.9))
        elif kind == 'ac':
            parts.append(part(B('ac', (0.5, 0.4, 0.3), (fx, 1.9, fz)), 'prop', '#8a8f96', 0.3, 0.6))
        elif kind == 'woodpile':
            for k in range(4):
                parts.append(part(C('log', 0.09, 0.7, (fx, 0.1 + (k % 2) * 0.18, fz - 0.35 + k * 0.0), axis='z'), 'prop', '#6e5138', 0.0, 0.9))
        elif kind == 'pallet':
            parts.append(part(B('pal', (0.7, 0.08, 0.5), (fx, 0.04, fz)), 'prop', '#8a6f4d', 0.0, 0.9))
        elif kind == 'posts':
            parts.append(part(B('po', (0.14, 2.6, 0.14), (fx, 1.3, fz)), 'prop', '#5f4630', 0.0, 0.85))

    # ---- ceiling beams ----
    beam_y = 2.92
    span = maxx - minx
    for k in range(5):
        z = minz + (k + 0.5) * (maxz - minz) / 5
        if near_obj((minx + maxx) / 2, z, 0):
            continue
        parts.append(part(B('beam', (span * 0.9, 0.12, 0.18), ((minx + maxx) / 2, beam_y, z)), 'prop', th['trim'], 0.2, 0.7))

    # ---- floor dressing ----
    for k in range(8):
        x = rng.uniform(minx + 2, maxx - 2)
        z = rng.uniform(minz + 2, maxz - 2)
        if near_obj(x, z, 0.5):
            continue
        col = rng.choice(['#3a3a38', '#4a4438', '#33383f', '#54483a'])
        parts.append(part(B('patch', (rng.uniform(1.2, 2.6), 0.015, rng.uniform(1.2, 2.6)), (x, 0.012, z)), 'prop', col, 0.0, 0.95))

    write_model('map:' + map_id, parts)


layouts = load_layouts()
for map_id, data in layouts.items():
    build_map(map_id, data)
print('maps done')