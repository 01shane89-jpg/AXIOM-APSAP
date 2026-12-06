# Builds a terrain profile for assets/osap-radarsite.js: where radars of one kind get put, learned from a list of known sites on
# elevation tiles from Terrain Tiles on AWS (terrarium, zoom 10, keyless). Not run by any job: run by hand.
#   python3 tools/radar_site_prior.py WORKDIR [--sites FILE] [--profile ID] [--name TEXT] [--source TEXT] [--limits TEXT]
#                                             [--max 400] [--min-sites 60] [--score-with PROFILE.json]
# Sites: default the operating weather radars of the WMO Radar Database (data/radars/wrd.json, CC BY-SA 4.0, profile "weather").
# Any other list is a JSON file: [[lat, lon], ...] or [{"lat":..,"lon":..}, ...]. Keep such a list OUT of the repository and out
# of logs (locked rule): the script prints counts and rates only, and the profile it writes holds weights and test numbers, never
# a position. This is also how a customer builds its own profile inside its own environment from its own site list: same
# script, its own file, then the profile JSON goes into PROFILES in the asset (or OSAP_RADARSITE.addProfile for a trial).
# Steps: 1) an elevation grid of 401 x 401 cells round each site (random order, seed 1); 2) seven terrain measures for every
# cell (features(), mirrored in the asset); 3) a logistic model, the site's own cell against 60 random cells within 15 km;
# 4) held-out test: learned on half the sites, each other site gets a position error (normal, sigma 3, 5 and 8 km, centre drawn
# from it), and the area searched before reaching the site, likeliest cells first, is compared with the error alone, plus how
# often the 50 % and 90 % areas hold it; 5) weights learned on all sites. Writes WORKDIR/profile-ID.json (the asset's shape,
# with its test card) and, for the weather profile, WORKDIR/fixture.json (tests/fixtures/radarsite-fixture.json).
# --score-with: also score an existing profile (e.g. weather) on these held-out sites, to see whether it carries over.
import json, math, os, sys, io, random, re, argparse, urllib.request, concurrent.futures as cf
import numpy as np
from PIL import Image
ap = argparse.ArgumentParser(); ap.add_argument("work"); ap.add_argument("--sites"); ap.add_argument("--profile", default="weather")
ap.add_argument("--name", default=None); ap.add_argument("--source", default=None); ap.add_argument("--limits", default=None)
ap.add_argument("--max", type=int, default=400); ap.add_argument("--min-sites", type=int, default=60); ap.add_argument("--score-with")
A = ap.parse_args()
if not re.fullmatch(r"[a-z0-9-]{1,24}", A.profile): sys.exit("--profile: 1-24 of a-z 0-9 -")
WORK = A.work; os.makedirs(WORK + "/tiles", exist_ok=True); Z = 10
def load_sites(path):
    raw = json.load(open(path)); out = []
    for v in raw if isinstance(raw, list) else raw.get("sites", []):
        la, lo = (v[0], v[1]) if isinstance(v, (list, tuple)) else (v.get("lat"), v.get("lon"))
        try: la, lo = float(la), float(lo)
        except (TypeError, ValueError): continue
        if math.isfinite(la) and math.isfinite(lo) and abs(la) < 70 and abs(lo) <= 180: out.append((None, None, la, lo, None))
    return out
if A.sites:
    radars = load_sites(A.sites)
else:
    radars = [r for r in json.load(open("data/radars/wrd.json"))["radars"] if r[6] in ("op", "sb") and abs(r[2]) < 70]
# sites closer than 2 km to one already kept are dropped (one site, several antennas), so the test never sees a twin of a training site
kept = []
for r in radars:
    if all(math.hypot((r[2] - k[2]) * 111.2, (r[3] - k[3]) * 111.2 * math.cos(math.radians(r[2]))) >= 2 for k in kept): kept.append(r)
radars = kept
random.seed(1); random.shuffle(radars); radars = radars[:A.max]
if len(radars) < A.min_sites: sys.exit(f"only {len(radars)} usable sites (need {A.min_sites}): too few to learn and test a profile")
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
np.savez_compressed(f"{WORK}/grids-{A.profile}.npz",
                    E=np.stack([v[5] for v in res]), cell=np.array([v[6] for v in res]))
print("grids", len(res))

# ---------- model ----------
import numpy as np, math, sys
d = np.load(f"{WORK}/grids-{A.profile}.npz")
E_all, cell_all = d["E"], d["cell"]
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
print("sites", len(idx), "learned on", len(tr), "held out", len(te))
yy, xx = np.mgrid[0:N, 0:N]
def evaluate(wv, sig_km, label, trials=3):
    r_ = np.random.default_rng(100 + sig_km)  # the same position errors for every profile scored, so they compare fairly
    out = {"ratio": [], "a90_g": [], "a90_p": [], "in90_g": 0, "in90_p": 0, "in50_g": 0, "in50_p": 0, "n": 0}
    for i in te:
        c = float(cell_all[i]); s = sig_km * 1000 / c
        lp = np.tensordot(wv[:-1], F[i], 1)
        for _ in range(trials):
            oy, ox = r_.normal(0, s, 2)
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
                else: out["ratio"].append((P >= pt).sum() / max(ag, 1))
            out["n"] += 1
    n = out["n"]; r = np.array(out["ratio"])
    card = {"sigma_km": sig_km, "n": n, "search_ratio_median": round(float(np.median(r)), 2), "smaller_pct": round(100 * float((r < 1).mean())),
            "in50_pct": round(100 * out["in50_p"] / n), "in50_ellipse_pct": round(100 * out["in50_g"] / n),
            "in90_pct": round(100 * out["in90_p"] / n), "in90_ellipse_pct": round(100 * out["in90_g"] / n),
            "a90_km2_median": round(float(np.median(out["a90_p"]))), "a90_ellipse_km2_median": round(float(np.median(out["a90_g"])))}
    print(f"[{label}] sigma {sig_km} km: n {n}; area searched before reaching the site, terrain map vs ellipse alone: median {card['search_ratio_median']:.2f}, "
          f"mean {r.mean():.2f}, smaller in {card['smaller_pct']}% ; 90% area median {card['a90_ellipse_km2_median']} -> {card['a90_km2_median']} km2; "
          f"site inside 90% area {card['in90_ellipse_pct']}% -> {card['in90_pct']}%; inside 50% area {card['in50_ellipse_pct']}% -> {card['in50_pct']}%")
    card["_r"] = r
    return card
test = [evaluate(w, s, A.profile) for s in (3, 5, 8)]
if A.score_with:
    # the same held-out sites and position errors for both, so the pair can be compared case by case (sign test)
    o = json.load(open(A.score_with)); wo = np.array(list(o["w"]) + [o["b"]], dtype=float)
    for s, mine in zip((3, 5, 8), test):
        other = evaluate(wo, s, "profile " + o.get("id", "?") + " on these sites")
        a_, b_ = mine["_r"], other["_r"]; k = min(len(a_), len(b_)); d = a_[:k] - b_[:k]; win, lose = int((d < 0).sum()), int((d > 0).sum())
        z = (win - lose) / math.sqrt(max(win + lose, 1))
        print(f"  sigma {s} km, {A.profile} vs {o.get('id', '?')}: less ground searched in {win} cases, more in {lose}, same in {k - win - lose}; sign test z {z:.2f} "
              f"({'better' if z > 1.96 else 'worse' if z < -1.96 else 'no clear difference'}); note: 3 trials per site, so cases are not all independent")
for c in test: c.pop("_r", None)

wall = fit(*sample(idx))
DEF = {"weather": ("Fixed weather radars", "WMO Radar Database (CC BY-SA 4.0)", "Fixed weather radar sites only, not military or mobile ones.")}
d0 = DEF.get(A.profile, (A.profile, "site list given by hand", ""))
prof = {"id": A.profile, "v": "site-prior-v2", "name": A.name or d0[0], "src": A.source or d0[1], "lim": A.limits if A.limits is not None else d0[2],
        "f": FN, "w": [round(float(x), 4) for x in wall[:-1]], "b": round(float(wall[-1]), 4), "n": int(len(idx)),
        "test": {"learned": int(len(tr)), "held_out": int(len(te)), "by_sigma": test}}
json.dump(prof, open(f"{WORK}/profile-{A.profile}.json", "w"))
if A.profile == "weather":
    # fixture for the JS port: a 41 x 41 crop and its features at three cells
    i0 = idx[0]; E0 = E_all[i0][C - 20:C + 21, C - 20:C + 21].astype(np.float64); c0 = float(cell_all[i0])
    F0 = features(E0, c0)
    json.dump({"cell": c0, "E": [round(float(x), 2) for x in E0.ravel()], "at": [[20, 20], [5, 30], [33, 12]],
               "f": [[round(float(F0[k, a, b]), 5) for k in range(F0.shape[0])] for a, b in [[20, 20], [5, 30], [33, 12]]]}, open(f"{WORK}/fixture.json", "w"))
print("profile", json.dumps({k: prof[k] for k in ("id", "w", "b", "n")}))
