# Builds tools/darkships_landmask.json: which 0.25-degree cells around the ships-gone-quiet boxes are land (dark-v2, landmask-v1).
# Source: Natural Earth 1:10m land (public domain, https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-land/).
# Run by hand when the boxes change: python3 tools/make_darkships_landmask.py ne_10m_land.geojson  (needs shapely 2)
# A cell is land when at least LAND_FRAC of a 4 x 4 grid of points inside it lies on land; coastal cells stay water. Lakes are land here (no ship in the boxes uses them).
import json, math, sys, re
import numpy as np
from shapely.geometry import shape
from shapely import STRtree, points

CELL, LAND_FRAC, PAD = 0.25, 0.75, 4.0
src = sys.argv[1]
lib = open("tools/darkships_lib.mjs").read()
boxes = [tuple(float(x) for x in m.groups()) for m in re.finditer(r'\["[a-z]+", "[^"]+", ([-\d.]+), ([-\d.]+), ([-\d.]+), ([-\d.]+)\]', lib)]
geoms = [shape(f["geometry"]) for f in json.load(open(src))["features"]]
tree = STRtree(geoms)
rows, bounds, N = {}, [], 4
for (a, b, c, d) in boxes:
    la0, lo0, la1, lo1 = max(-89.75, a - PAD), b - PAD, min(89.75, c + PAD), d + PAD
    bounds.append([la0, lo0, la1, lo1])
    I = np.arange(math.floor(la0 / CELL), math.floor(la1 / CELL) + 1); J = np.arange(math.floor(lo0 / CELL), math.floor(lo1 / CELL) + 1)
    off = (np.arange(N) + 0.5) / N * CELL
    ii, jj, oy, ox = np.meshgrid(I, J, off, off, indexing="ij")
    pts = points((jj * CELL + ox).ravel(), (ii * CELL + oy).ravel())
    hit = np.zeros(len(pts), bool); hit[np.unique(tree.query(pts, predicate="within")[0])] = True
    frac = hit.reshape(len(I), len(J), N * N).mean(axis=2)
    for x, i in enumerate(I):
        for y, j in enumerate(J):
            if frac[x, y] >= LAND_FRAC: rows.setdefault(int(i), set()).add(int(j))
out = {}
for i, js in sorted(rows.items()):
    js, runs = sorted(js), []
    for j in js:
        if runs and runs[-1][1] == j - 1: runs[-1][1] = j
        else: runs.append([j, j])
    out[str(i)] = runs
json.dump({"v": "landmask-v1", "cell": CELL, "land_frac": LAND_FRAC, "src": "Natural Earth 1:10m land (public domain)",
           "bounds": bounds, "rows": out}, open("tools/darkships_landmask.json", "w"), separators=(",", ":"))
print("boxes", len(boxes), "rows", len(out), "land cells", sum(b - a + 1 for r in out.values() for a, b in r))
