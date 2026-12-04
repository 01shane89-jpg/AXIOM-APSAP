# Test only (locked radar work, never published): NISAR L-band RFI as a possible-emitter detector, measured the way the Sentinel-1
# scorecard measures (tools/rfi_score.mjs): blocks that stand out in each frame's RFI report (metadata/RFI: interference to signal
# ratio per azimuth block and range bin) are placed on the ground with the frame's geolocation grid, collected in 0.1-degree cells,
# and kept as sites under the rfi-v1 rules (3 hits, 3 days, 35 % of looks). Re-found: sites built from odd UTC days looked for in
# even days within 35 km, and the reverse. Prints counts, rates and frequencies only; never a position, granule name or the token.
import json, math, os, sys, time, urllib.request, urllib.parse, concurrent.futures as cf
from collections import defaultdict
import fsspec, h5py, numpy as np

TOK = os.environ.get("EARTHDATA_TOKEN", "").strip()
if not TOK: print("EARTHDATA_TOKEN: not set"); sys.exit(1)
DAYS = int(os.environ.get("DAYS", "14")); MAXG = int(os.environ.get("MAXG", "3000")); BUDGET = float(os.environ.get("BUDGET_MIN", "40")) * 60
BBOX = os.environ.get("BBOX", ""); MIN_H, MIN_D = int(os.environ.get("MIN_H", "2")), int(os.environ.get("MIN_D", "2"))
POLS = [p for p in os.environ.get("POLS", "HH,VV").split(",") if p]
K_MED, ISR_MIN, CELL = float(os.environ.get("K_MED", "8")), float(os.environ.get("ISR_MIN", "0.1")), 0.1
UA = {"user-agent": "AXIOM-OSAP/1.0 probe"}
_fs = {}
def FS():  # one filesystem (and event loop) per process
    p = os.getpid()
    if p not in _fs: _fs[p] = fsspec.filesystem("https", client_kwargs={"headers": {"Authorization": "Bearer " + TOK}}, block_size=2**20, skip_instance_cache=True)
    return _fs[p]

def cmr(cid, t0, t1):
    out, page = [], 1
    while len(out) < MAXG:
        u = f"https://cmr.earthdata.nasa.gov/search/granules.json?collection_concept_id={cid}&temporal={t0},{t1}&page_size=500&page_num={page}" + (f"&bounding_box={BBOX}" if BBOX else "")
        with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=90) as r: j = json.load(r)
        e = j["feed"]["entry"]
        if not e: break
        for x in e:
            h = [l["href"] for l in x.get("links", []) if l["href"].startswith("https://") and l["href"].endswith(".h5")]
            if h: out.append((h[0], x["time_start"][:10]))
        page += 1
    return out[:MAXG]

def bilin(tq, rq, T, R, Z):
    i = np.clip(np.searchsorted(T, tq) - 1, 0, len(T) - 2); j = np.clip(np.searchsorted(R, rq) - 1, 0, len(R) - 2)
    ft = np.clip((tq - T[i]) / (T[i + 1] - T[i]), -0.2, 1.2); fr = np.clip((rq - R[j]) / (R[j + 1] - R[j]), -0.2, 1.2)
    return (Z[i, j] * (1 - ft) * (1 - fr) + Z[i + 1, j] * ft * (1 - fr) + Z[i, j + 1] * (1 - ft) * fr + Z[i + 1, j + 1] * ft * fr)

def frame(url, day):
    """-> (looks: set of cells, hits: {cell: [isr, peak MHz]}) or None"""
    base = "science/LSAR/RSLC/metadata"
    with FS().open(url, "rb", cache_type="blockcache") as fo, h5py.File(fo, "r") as f:
        g = f.get(base + "/geolocationGrid"); rfi = f.get(base + "/RFI")
        if g is None or rfi is None: return None
        if int(np.array(g["epsg"])) != 4326: return None
        H = np.array(g["heightAboveEllipsoid"]); k = int(np.argmin(np.abs(H)))
        T, R = np.array(g["zeroDopplerTime"]), np.array(g["slantRange"])
        X, Y = np.array(g["coordinateX"][k]), np.array(g["coordinateY"][k])
        looks, hits = set(), {}
        for fq in rfi:
            for pol in rfi[fq]:
                if POLS and pol not in POLS: continue
                for raw in rfi[fq][pol]:
                    q = rfi[fq][pol][raw]
                    isr = np.array(q["interferenceSignalRatio"]).astype(float); t = np.array(q["nativeDopplerTime"]); r = np.array(q["slantRange"])
                    if isr.ndim != 2 or isr.shape != (t.size, r.size): continue
                    med = np.nanmedian(isr)
                    if not np.isfinite(med): continue
                    tt, rr = np.meshgrid(t, r, indexing="ij")
                    lo, la = bilin(tt, rr, T, R, X), bilin(tt, rr, T, R, Y)
                    cx = np.floor((lo + 180) / CELL).astype(int); cy = np.floor((la + 90) / CELL).astype(int)
                    for a, b in zip(cx.ravel(), cy.ravel()): looks.add((a, b))
                    rel = isr / max(med, 1e-6)
                    hot = (isr > 0.1) & (rel > 4) & np.isfinite(isr)
                    for ia, ir in zip(*np.nonzero(hot)):
                        c = (int(cx[ia, ir]), int(cy[ia, ir]))
                        if c not in hits or isr[ia, ir] > hits[c][0]: hits[c] = [float(isr[ia, ir]), float(rel[ia, ir])]
        return looks, hits

t_start = time.time()
if os.environ.get("MODE") == "time":
    gs = cmr("C3622236985-ASF", "2026-11-20T00:00:00Z", "2026-12-04T00:00:00Z")[::400][:6]
    for url, d in gs:
        t = time.time(); r = frame(url, d); print(f"frame {round(time.time() - t, 1)} s, looks {len(r[0]) if r else '-'}, hot {len(r[1]) if r else '-'}")
    t = time.time()
    with cf.ThreadPoolExecutor(6) as ex: list(ex.map(lambda x: frame(*x), gs))
    print(f"same 6 in parallel: {round(time.time() - t, 1)} s")
    sys.exit(0)
if os.environ.get("MODE") == "chunks":
    for url, d in cmr("C3622236985-ASF", "2026-11-20T00:00:00Z", "2026-12-04T00:00:00Z")[:2]:
        t = time.time()
        with FS().open(url, "rb", cache_type="blockcache") as fo, h5py.File(fo, "r") as f:
            g = f["science/LSAR/RSLC/metadata/geolocationGrid"]
            for k in ["coordinateX", "zeroDopplerTime", "slantRange"]:
                print(k, g[k].shape, "chunks", g[k].chunks, "compression", g[k].compression)
            print("open", round(time.time() - t, 1), "s"); t = time.time(); x = g["coordinateX"][10]; print("one height slice", round(time.time() - t, 1), "s")
            t = time.time(); x = g["coordinateX"][10, ::40, ::40]; print("strided", round(time.time() - t, 1), "s")
    sys.exit(0)
now = time.gmtime(); t1 = time.strftime("%Y-%m-%dT%H:%M:%SZ", now); t0 = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - DAYS * 86400))
gs = cmr("C3622236985-ASF", t0, t1)
print(f"listed {len(gs)} NISAR RSLC frames over {DAYS} days" + (" in a test box" if BBOX else ""))
recs, fails, done = [], 0, 0
def job(x):
    if time.time() - t_start > BUDGET: return None
    try: return (x[1], frame(*x))
    except Exception: return "fail"
import random
random.seed(1); random.shuffle(gs)
with cf.ProcessPoolExecutor(int(os.environ.get("CONC", "8")), mp_context=__import__("multiprocessing").get_context("fork")) as ex:
    for r in ex.map(job, gs, chunksize=4):
        if r == "fail": fails += 1
        elif r and r[1]: recs.append(r)
print(f"read {len(recs)} frames ({len(set(r[0] for r in recs))} days), failed {fails}, skipped for time {len(gs) - len(recs) - fails}, {time.time() - t_start:.0f} s")

def sites(rs):
    look, hit, days = defaultdict(int), defaultdict(int), defaultdict(set)
    for d, (L, Hh) in rs:
        for c in L: look[c] += 1
        for c in Hh: hit[c] += 1; days[c].add(d)
    keep = [c for c in hit if hit[c] >= MIN_H and len(days[c]) >= MIN_D and hit[c] / max(1, look[c]) >= 0.35]
    pts = [(-90 + (c[1] + 0.5) * CELL, -180 + (c[0] + 0.5) * CELL, hit[c]) for c in keep]
    pts.sort(key=lambda p: -p[2]); out = []
    for p in pts:
        if all(km(p, q) > 35 for q in out): out.append(p)
    return out
def km(p, q):
    r = math.pi / 180; x = math.sin((q[0] - p[0]) * r / 2) ** 2 + math.cos(p[0] * r) * math.cos(q[0] * r) * math.sin((q[1] - p[1]) * r / 2) ** 2
    return 12742 * math.asin(math.sqrt(min(1, x)))

dn = lambda d: int(time.mktime(time.strptime(d, "%Y-%m-%d")) // 86400)
ref = lambda X, Y: sum(1 for p in X if any(km(p, q) <= 35 for q in Y))
nl = sum(len(L) for _, (L, h) in recs)
import glob
AF = []
for fn in glob.glob("data/infra/*/af.json"):
    try:
        for i in json.load(open(fn)).get("items", []):
            if i.get("t") == "L" and isinstance(i.get("la"), (int, float)): AF.append((i["la"], i["lo"]))
    except Exception: pass
def near_af(S, shift=0):
    n = 0
    for p in S:
        q = (p[0], p[1] + shift / (111.32 * max(0.05, math.cos(math.radians(p[0])))))
        if any(abs(a[0] - q[0]) < 0.5 and km(q, a) <= 30 for a in AF): n += 1
    return n
# answer key: mapped radar towers, radomes and radar sites in OpenStreetMap inside the box (ODbL), positions never printed
OSM = []
if BBOX:
    w, so, e, n = BBOX.split(",")
    a = f"({so},{w},{n},{e})"
    q = f'[out:json][timeout:120];(nwr["tower:type"="radar"]{a};nwr["man_made"="radar"]{a};nwr["man_made"="radome"]{a};nwr["building"="radome"]{a};);out center;'
    try:
        req = urllib.request.Request("https://overpass-api.de/api/interpreter", data=("data=" + urllib.parse.quote(q)).encode(), headers=UA)
        with urllib.request.urlopen(req, timeout=180) as r: el = json.load(r).get("elements", [])
        for x in el:
            la, lo = x.get("lat", (x.get("center") or {}).get("lat")), x.get("lon", (x.get("center") or {}).get("lon"))
            if la is not None: OSM.append((la, lo))
    except Exception as ex: print("overpass failed", type(ex).__name__)
    print(f"answer key: {len(OSM)} mapped radar towers/radomes in the box")
def near_osm(S, d=10, shift=0):
    n = 0
    for p in S:
        q = (p[0], p[1] + shift / (111.32 * max(0.05, math.cos(math.radians(p[0])))))
        if any(abs(o[0] - q[0]) < 0.3 and km(q, o) <= d for o in OSM): n += 1
    return n
for imin, k in [(3, 20), (10, 50), (30, 100)]:
    R2 = [(d, (L, {c: v for c, v in h.items() if v[0] > imin and v[1] > k})) for d, (L, h) in recs]
    nh = sum(len(h) for _, (L, h) in R2)
    S = sites(R2); A = sites([r for r in R2 if dn(r[0]) % 2 == 0]); B = sites([r for r in R2 if dn(r[0]) % 2 == 1])
    rf = ref(A, B) + ref(B, A)
    sh = lambda X, d: [(p[0], p[1] + d / (111.32 * max(0.05, math.cos(math.radians(p[0])))), p[2]) for p in X]
    ch = (ref(sh(A, 250), B) + ref(sh(A, -250), B) + ref(sh(B, 250), A) + ref(sh(B, -250), A)) / 2
    print(f"isr>{imin} and >{k}x median: hot {100 * nh / max(1, nl):.2f} % of {nl} cells; sites {len(S)} (hits {sorted([p[2] for p in S], reverse=True)[:12]}); halves {len(A)}/{len(B)}, refound {rf} of {len(A) + len(B)} ({100 * rf / max(1, len(A) + len(B)):.0f} %, chance {100 * ch / max(1, len(A) + len(B)):.0f} %); sites within 30 km of a large airport {near_af(S)} vs {(near_af(S, 250) + near_af(S, -250)) / 2} by chance; within 10 km of a mapped radar {near_osm(S)} vs {(near_osm(S, 10, 250) + near_osm(S, 10, -250)) / 2} by chance, within 5 km {near_osm(S, 5)} vs {(near_osm(S, 5, 250) + near_osm(S, 5, -250)) / 2}")
