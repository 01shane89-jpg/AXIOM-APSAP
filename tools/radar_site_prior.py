# Rebuilds the terrain model of assets/osap-radarsite.js (site-prior-v1): where radars get built, learned from the weather radar
# sites in the WMO Radar Database list (data/radars/wrd.json, CC BY-SA 4.0) on elevation tiles from Terrain Tiles on AWS
# (terrarium, zoom 10, keyless). Not run by any job: run by hand, then copy the printed weights into MODEL in the asset and the
# fixture into tests/fixtures/radarsite-fixture.json (tests/radarsite.test.mjs checks the asset's terrain measures against it).
#   python3 tools/radar_site_prior.py WORKDIR [RADARS=400]
# It prints counts and rates only. Steps: 1) an elevation grid of 401 x 401 cells round each of RADARS operating radars (random
# order, seed 1); 2) seven terrain measures for every cell (features(), mirrored in the asset); 3) a logistic model, the radar's
# own cell against 60 random cells within 15 km; 4) held-out test: learned on half the radars, each other radar gets a position
# error (normal, sigma 3, 5 and 8 km, centre drawn from it), and the area searched before reaching the radar, likeliest cells
# first, is compared with the error alone, plus how often the 50 % and 90 % areas hold it; 5) weights learned on all radars.
import json, math, os, sys, io, random, urllib.request, concurrent.futures as cf
import numpy as np
from PIL import Image
WORK = sys.argv[1]; os.makedirs(WORK + "/tiles", exist_ok=True); Z = 10
radars = json.load(open("data/radars/wrd.json"))["radars"]
radars = [r for r in radars if r[6] in ("op", "sb") and abs(r[2]) < 70]
random.seed(1); random.shuffle(radars); radars = radars[:int(sys.argv[2]) if len(sys.argv) > 2 else 400]
def tile(z, x, y):
    p = f"{WORK}/tiles/{z}_{x}_{y}.png"
    if not os.path.exists(p):
        for i in range(3):
            try:
                d = urllib.request.urlopen(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png", timeout=30).read(); open(p, "wb").write(d); break
            except Exception: pass
    a = np.asarray(Image.open(p).convert("RGB"), dtype=np.float32)
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
def px(la, lo, z):
    n = 256 * 2 ** z; x = (lo + 180) / 360 * n; s = math.sin(math.radians(la)); y = (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n
    return x, y
HALF = 200  # pixels each side at z10 (~153 m * cos lat): ~30 km at equator, ~21 km at 45 deg
def grid(r):
    la, lo = r[2], r[3]; x, y = px(la, lo, Z); x0, y0 = int(x) - HALF, int(y) - HALF; N = 2 * HALF + 1
    out = np.full((N, N), np.nan, np.float32)
    for ty in range(y0 // 256, (y0 + N) // 256 + 1):
        for tx in range(x0 // 256, (x0 + N) // 256 + 1):
            t = tile(Z, tx % 2 ** Z, ty)
            ax, ay = tx * 256, ty * 256
            sx0, sy0 = max(x0, ax), max(y0, ay); sx1, sy1 = min(x0 + N, ax + 256), min(y0 + N, ay + 256)
            out[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0] = t[sy0 - ay:sy1 - ay, sx0 - ax:sx1 - ax]
    cell = 40075016.7 * math.cos(math.radians(la)) / (256 * 2 ** Z)
    return out, cell, (x - int(x), y - int(y))
def job(r):
    try:
        E, cell, off = grid(r); return (r[0], r[1], r[2], r[3], r[4], E, cell)
    except Exception as e: return None
res = []
with cf.ThreadPoolExecutor(16) as ex:
    for v in ex.map(job, radars): 
        if v: res.append(v)
np.savez_compressed(f"{WORK}/grids.npz", names=np.array([f"{a}|{b}" for a, b, *_ in res]), lat=np.array([v[2] for v in res]), lon=np.array([v[3] for v in res]),
                    E=np.stack([v[5] for v in res]), cell=np.array([v[6] for v in res]))
print("grids", len(res))

# ---------- model ----------
import numpy as np, math, sys
d = np.load(f"{WORK}/grids.npz")
E_all, cell_all, names = d["E"], d["cell"], d["names"]
N = E_all.shape[1]; C = N // 2
def box_mean(E, r):
    N = E.shape[0]
    # mean over a (2r+1)^2 window, NaN-aware, via integral images
    v = np.nan_to_num(E); m = (~np.isnan(E)).astype(np.float64)
    def integ(a): return np.pad(a, ((1, 0), (1, 0))).cumsum(0).cumsum(1)
    Iv, Im = integ(v), integ(m)
    def win(I):
        y0 = np.clip(np.arange(N) - r, 0, N); y1 = np.clip(np.arange(N) + r + 1, 0, N)
        return I[y1][:, y1] - I[y0][:, y1] - I[y1][:, y0] + I[y0][:, y0]
    return win(Iv) / np.maximum(win(Im), 1)
def shift(E, dy, dx):
    N = E.shape[0]
    out = np.full_like(E, np.nan)
    ys, yd = (slice(dy, None), slice(0, N - dy)) if dy >= 0 else (slice(0, N + dy), slice(-dy, None))
    xs, xd = (slice(dx, None), slice(0, N - dx)) if dx >= 0 else (slice(0, N + dx), slice(-dx, None))
    out[yd, xd] = E[ys, xs]; return out
DIST_M = [150, 300, 450, 750, 1200, 1800, 2700, 4000, 6000, 9000, 12000]
def features(E, cell):
    Ef = np.where(np.isnan(E), 0, E)
    r1, r5 = max(1, int(1500 / cell)), max(2, int(5000 / cell))
    t1, t5 = Ef - box_mean(E, r1), Ef - box_mean(E, r5)
    # openness: mean over 16 directions of the highest horizon angle out to ~12 km (lower = more open)
    hz = []
    for a in range(16):
        th = 2 * math.pi * a / 16; best = np.full(E.shape, -np.inf)
        for dm in DIST_M:
            k = dm / cell; dy, dx = int(round(k * math.sin(th))), int(round(k * math.cos(th)))
            if dy == 0 and dx == 0: continue
            if max(abs(dy), abs(dx)) >= E.shape[0] // 2: continue
            dist = cell * math.hypot(dy, dx)
            ang = (shift(Ef, dy, dx) - Ef - dist * dist / (2 * 6371000 * 4 / 3)) / dist
            best = np.fmax(best, np.nan_to_num(ang, nan=-np.inf))
        hz.append(best)
    op = -np.mean(np.arctan(np.stack(hz)), 0)
    sd = max(float(np.nanstd(E)), 25.0)  # at least 25 m, so a low mound on a plain is not taken for certainty
    land = (Ef > 0).astype(float)
    from numpy.lib.stride_tricks import sliding_window_view as sw
    def lmax(r):
        P = np.pad(Ef, r, mode="edge"); return sw(P, (2 * r + 1, 2 * r + 1)).max(axis=(2, 3))
    r05 = max(1, int(500 / cell)); r2 = max(2, int(2000 / cell))
    pk05, pk2 = (Ef - lmax(r05)) / sd, (Ef - lmax(r2)) / sd
    t05 = (Ef - box_mean(E, r05)) / sd
    return np.stack([t1 / sd, t5 / sd, op * 10, (Ef - np.nanmean(E)) / sd, pk05, pk2, t05])
FN = ["tpi1.5km", "tpi5km", "openness", "elev_rel", "peak500m", "peak2km", "tpi500m"]
rng = np.random.default_rng(7)
F = []
for i in range(len(E_all)):
    F.append(features(E_all[i].astype(np.float64), float(cell_all[i])).astype(np.float32))
F = np.stack(F)  # R x f x N x N
ok = np.array([not np.isnan(E_all[i][C, C]) and np.isnan(E_all[i]).mean() < 0.2 for i in range(len(E_all))])
idx = np.where(ok)[0]; rng.shuffle(idx); tr, te = idx[: len(idx) // 2], idx[len(idx) // 2:]
def sample(ids, neg=60):
    X, y = [], []
    for i in ids:
        cs = max(1, int(300 / cell_all[i]))  # truth = best cell within 300 m (positions in lists are rounded)
        X.append(F[i][:, C, C]); y.append(1)
        rr = min(C - 1, int(15000 / cell_all[i]))
        for _ in range(neg):
            a, b = rng.integers(C - rr, C + rr + 1, 2); X.append(F[i][:, a, b]); y.append(0)
    return np.array(X), np.array(y)
def fit(X, y, l2=1e-2, it=300):
    Xb = np.c_[X, np.ones(len(X))]; w = np.zeros(Xb.shape[1])
    for _ in range(it):
        p = 1 / (1 + np.exp(-Xb @ w)); g = Xb.T @ (p - y) / len(y) + l2 * w; H = (Xb.T * (p * (1 - p))) @ Xb / len(y) + l2 * np.eye(len(w))
        w -= np.linalg.solve(H, g)
    return w
Xtr, ytr = sample(tr); w = fit(Xtr, ytr)
print("radars", len(idx), "train", len(tr), "test", len(te), "weights", dict(zip(FN + ["b"], np.round(w, 2))))
yy, xx = np.mgrid[0:N, 0:N]
def evaluate(sig_km, trials=3):
    out = {"area_to_truth_ratio": [], "a90_g": [], "a90_p": [], "in90_g": 0, "in90_p": 0, "in50_g": 0, "in50_p": 0, "n": 0}
    for i in te:
        c = float(cell_all[i]); s = sig_km * 1000 / c
        lp = np.tensordot(w[:-1], F[i], 1)
        for _ in range(trials):
            oy, ox = rng.normal(0, s, 2)
            if abs(oy) > C * 0.6 or abs(ox) > C * 0.6: continue
            g = -((yy - (C + oy)) ** 2 + (xx - (C + ox)) ** 2) / (2 * s * s)
            for name, L in (("g", g), ("p", g + lp)):
                L = L - L.max(); P = np.exp(L); P[np.isnan(E_all[i])] = 0; P /= P.sum()
                o = np.sort(P.ravel())[::-1]; cs = np.cumsum(o)
                t50, t90 = o[np.searchsorted(cs, 0.5)], o[np.searchsorted(cs, 0.9)]
                pt = P[C - 1:C + 2, C - 1:C + 2].max()  # truth cell (1-cell slack for list rounding)
                out["in50_" + name] += pt >= t50; out["in90_" + name] += pt >= t90
                out["a90_" + name].append((P >= t90).sum() * c * c / 1e6)
                if name == "g": ag = (P >= pt).sum()
                else: out["area_to_truth_ratio"].append((P >= pt).sum() / max(ag, 1))
            out["n"] += 1
    n = out["n"]; r = np.array(out["area_to_truth_ratio"])
    print(f"sigma {sig_km} km: n {n}; area searched before reaching the radar, terrain map vs ellipse alone: median {np.median(r):.2f}, mean {r.mean():.2f}, "
          f"smaller in {100*(r<1).mean():.0f}% ; 90% area median {np.median(out['a90_g']):.0f} -> {np.median(out['a90_p']):.0f} km2; "
          f"radar inside 90% area {100*out['in90_g']/n:.0f}% -> {100*out['in90_p']/n:.0f}%; inside 50% area {100*out['in50_g']/n:.0f}% -> {100*out['in50_p']/n:.0f}%")
for s in (3, 5, 8):
    evaluate(s)

import json
wall = fit(*sample(idx))
json.dump({"v": "site-prior-v1", "features": FN, "w": [round(float(x), 4) for x in wall[:-1]], "b": round(float(wall[-1]), 4), "dist_m": DIST_M,
           "trained_on": int(len(idx))}, open(f"{WORK}/weights.json", "w"))
# fixture for the JS port: a 41 x 41 crop and its features at three cells
i0 = idx[0]; E0 = E_all[i0][C - 20:C + 21, C - 20:C + 21].astype(np.float64); c0 = float(cell_all[i0])
F0 = features(E0, c0)
json.dump({"cell": c0, "E": [round(float(x), 2) for x in E0.ravel()], "at": [[20, 20], [5, 30], [33, 12]],
           "f": [[round(float(F0[k, a, b]), 5) for k in range(F0.shape[0])] for a, b in [[20, 20], [5, 30], [33, 12]]]}, open(f"{WORK}/fixture.json", "w"))
print("weights", open(f"{WORK}/weights.json").read())

