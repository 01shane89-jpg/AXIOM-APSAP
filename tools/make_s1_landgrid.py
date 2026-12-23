#!/usr/bin/env python3
"""Builds tools/s1_land.json (s1land-v1) for radar ships (tools/s1_ships.mjs): for each area in AOIS, a 0.005-degree grid
(about 500 m) of map land from Natural Earth 1:10m land (public domain); a cell is land when its centre is on land. The job uses it
on top of the picture's own sea test, because dark desert and mudflats look like calm sea on radar (Hormuz, 16 Dec 2026).
usage: python3 tools/make_s1_landgrid.py <ne_10m_land.geojson>   (rows stored as runs of land columns)"""
import json, re, sys
import numpy as np
from shapely.geometry import shape, box
from shapely import contains_xy
from shapely.ops import unary_union
STEP = 0.005
src = open('tools/s1_ships.mjs').read()
aois = [(m[0], [float(x) for x in m[1].split(',')]) for m in re.findall(r'\["(\w+)", "[^"]*", \[([-\d., ]+)\], (?:"\w+"|null)\]', src)]
feats = json.load(open(sys.argv[1]))['features']
out = {'v': 's1land-v1', 'step': STEP, 'src': 'Natural Earth 1:10m land (public domain)', 'areas': {}}
for name, bb in aois:
    x0, y0, x1, y1 = bb[0] - 0.05, bb[1] - 0.05, bb[2] + 0.05, bb[3] + 0.05
    v = box(x0, y0, x1, y1)
    land = unary_union([shape(f['geometry']).intersection(v) for f in feats if shape(f['geometry']).intersects(v)])
    nx, ny = round((x1 - x0) / STEP), round((y1 - y0) / STEP)
    xs = x0 + (np.arange(nx) + 0.5) * STEP
    rows = []
    for j in range(ny):
        y = y0 + (j + 0.5) * STEP
        m = contains_xy(land, xs, np.full(nx, y)) if not land.is_empty else np.zeros(nx, bool)
        runs, i = [], 0
        while i < nx:
            if m[i]:
                k = i
                while k + 1 < nx and m[k + 1]: k += 1
                runs.append([i, k]); i = k + 1
            else: i += 1
        rows.append(runs)
    out['areas'][name] = {'x0': round(x0, 4), 'y0': round(y0, 4), 'nx': nx, 'ny': ny, 'rows': rows}
    print(name, nx, ny, sum(len(r) for r in rows), 'runs')
json.dump(out, open('tools/s1_land.json', 'w'), separators=(',', ':'))
