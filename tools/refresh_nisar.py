# Possible L-band radar emitters from NISAR (rules "nisar-v1"). LOCKED, owner-only (tools/locked.mjs, entry "rfi"): every file
# this writes is sealed by the job (tools/seal_owner.mjs) before it leaves the runner.
#
# NISAR (NASA-ISRO SAR, L band 1215-1300 MHz) keeps, in every RSLC frame, an RFI report: for each azimuth block and range bin, the
# ratio of interference to signal (metadata/RFI/<frequency>/<pol>/<raw>/interferenceSignalRatio) and the bands it listened in.
# Only that report and the frame's geolocation grid are read, by HTTP range requests through NASA Earthdata (EARTHDATA_TOKEN,
# never printed); never the image. A block "stands out" when its ratio is above ISR_MIN and K_MED times the frame's median
# (co-polarised channels only). Blocks are placed on the ground with the geolocation grid (NISAR receives scan-on-receive, so
# the range position follows the receive beam; checked Dec 2026 against radars mapped in OpenStreetMap: about 10 km, not
# better). A 0.1-degree cell is kept when it stood out in MIN_HITS frames on MIN_DAYS days and in at least MIN_RATIO of the
# frames that looked at it; cells within MERGE_KM merge into one site. Checked on 48 days over Europe (Dec 2026): sites built
# from odd UTC days were found again in even days 36 % of the time against 12 % by chance; they sit near big airports no more
# than chance. A site is a possible emitter in NISAR's band, not an identification.
#
#   EARTHDATA_TOKEN=... python3 tools/refresh_nisar.py OUT_DIR [PREV_DIR]
# Writes OUT/nisar.json (the page's file) and OUT/nisar-state.json.gz (one compact record per frame for WINDOW_D days).
# Each run lists the newest NEW_D days and BF_DAYS older days until the window is filled, and reads within BUDGET_MIN minutes.
import gzip, hashlib, json, math, os, sys, time, random, urllib.request, concurrent.futures as cf, multiprocessing as mp
from collections import defaultdict

RULES, SCHEMA = "nisar-v1", "osap-nisar/1"
WINDOW_D, NEW_D, CELL, MERGE_KM = 48, 3, 0.1, 35
ISR_MIN, K_MED, KEEP_ISR, KEEP_K = 10.0, 50.0, 3.0, 20.0  # rules; blocks above KEEP_* are stored so the rules can be re-tuned
MIN_HITS, MIN_DAYS, MIN_RATIO = 2, 2, 0.35
# lgr-v1 (Dec 2026): a site heard on GRADE_DAYS or more days is graded "stronger" (g 1), else g 0. Held out on the live window
# (10 Dec 2026, 32 days, odd/even days and thirds and quarters of the days): sites from one part on 4+ days were found again in the
# other parts 41-47 % of the time against 13-16 % by chance; 2- and 3-day sites 14-17 % against 13-14 %, about chance. A plain
# day count held across 8 to 17 day windows; a share of the window's days did not. The job logs the same check every run.
# lgr-v2 (13 Dec 2026): 5+ days. As the window filled (42 days, more frames a day) 4+ days stopped meaning anything: 57 % of sites
# were "stronger" and held out they were found again 23 % of the time against 15 % by chance (odd/even). 5+ days: 44 % against 16 %
# (odd/even, 1,115 of 11,054 half-window sites, keeping 314 of the 336 excess) and 47 % against 15 % (thirds); the sites below 5
# days fall to chance on odd/even (15 % against 15 %).
GRADE, GRADE_DAYS = "lgr-v2", 5
COLLECTION = "C3622236985-ASF"  # NISAR_L1_RSLC_V1 at ASF DAAC
SOURCE = {"id": "nisar-rfi", "name": "NISAR L-band RSLC RFI reports (NASA/ISRO)", "host": "ASF DAAC via NASA Earthdata",
          "lic": "NASA Earth science data, open, no restrictions on reuse", "credit": "Contains NISAR data (NASA/ISRO), distributed by the Alaska Satellite Facility DAAC"}
num = lambda k, d: float(os.environ.get(k, d))
BUDGET, CONC, BF_DAYS, MAX_FRAMES = num("BUDGET_MIN", 40) * 60, int(num("CONC", 8)), int(num("BF_DAYS", 3)), int(num("MAX_FRAMES", 6000))
UA = {"user-agent": "AXIOM-OSAP/1.0 (situational awareness; NISAR RFI metadata)"}
TOK = os.environ.get("EARTHDATA_TOKEN", "").strip()
DAY = 86400


def km(a, b, c, d):
    r = math.pi / 180
    x = math.sin((c - a) * r / 2) ** 2 + math.cos(a * r) * math.cos(c * r) * math.sin((d - b) * r / 2) ** 2
    return 12742 * math.asin(math.sqrt(min(1.0, x)))


def cell_of(lo, la):
    return int(math.floor((((lo + 180) % 360) + 360) % 360 / CELL)), int(math.floor((la + 90) / CELL))


def cell_center(c):
    return -90 + (c[1] + 0.5) * CELL, -180 + (c[0] + 0.5) * CELL


def in_quad(q, x, y):
    ins, j = False, 3
    for i in range(4):
        xi, yi, xj, yj = q[i][0], q[i][1], q[j][0], q[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi: ins = not ins
        j = i
    return ins


# ---------- the rules, on stored frame records (pure; tests/nisar.test.py) ----------
def hot_cells(f):
    """cells where a frame stood out under the rules: {cell: [isr, MHz]}"""
    out = {}
    for h in f.get("h", []):
        isr, rel = h[2] / 10, h[3]
        if isr > ISR_MIN and rel > K_MED:
            c = (h[0], h[1])
            if c not in out or isr > out[c][0]: out[c] = [isr, h[4] if len(h) > 4 else 0]
    return out


def looked(f, c):
    la, lo = cell_center(c)
    q = f["q"]
    ref = q[0][0]
    un = lambda x: x + (-360 if x - ref > 180 else 360 if x - ref < -180 else 0)
    qq = [[un(p[0]), p[1]] for p in q]
    return in_quad(qq, un(lo), la)


def find_sites(frames, now):
    """frames: stored records {id, d (YYYY-MM-DD), q (4 [lon, lat]), h ([cx, cy, isr*10, rel, MHz])} -> sites, nearest-first by hits"""
    hits, days, isr, fq, first, last = defaultdict(int), defaultdict(set), defaultdict(float), defaultdict(set), {}, {}
    for f in frames:
        for c, v in hot_cells(f).items():
            hits[c] += 1; days[c].add(f["d"]); isr[c] = max(isr[c], v[0])
            if v[1]: fq[c].add(int(v[1]))
            first[c] = min(first.get(c, f["d"]), f["d"]); last[c] = max(last.get(c, f["d"]), f["d"])
    cand = [c for c in hits if hits[c] >= MIN_HITS and len(days[c]) >= MIN_DAYS]
    if not cand: return []
    # looks: frames whose footprint holds the cell centre (a coarse box first)
    idx, wide = defaultdict(list), []
    for f in frames:
        xs = [p[0] for p in f["q"]]; ys = [p[1] for p in f["q"]]
        if max(xs) - min(xs) > 180: wide.append(f); continue
        for a in range(math.floor(min(ys)), math.floor(max(ys)) + 1):
            for b in range(math.floor(min(xs)), math.floor(max(xs)) + 1): idx[(a, ((b + 180) % 360) - 180)].append(f)
    look = {}
    for c in cand:
        la, lo = cell_center(c)
        look[c] = sum(1 for f in idx.get((math.floor(la), math.floor(lo)), []) + wide if looked(f, c))
    keep = [c for c in cand if hits[c] / max(1, look[c], hits[c]) >= MIN_RATIO]
    keep.sort(key=lambda c: (-hits[c], -isr[c]))
    sites = []
    for c in keep:
        la, lo = cell_center(c)
        for s in sites:
            if km(s["_la"], s["_lo"], la, lo) <= MERGE_KM:
                s["_cells"].append(c); break
        else:
            sites.append({"_la": la, "_lo": lo, "_cells": [c]})
    out = []
    for s in sites:
        cs = s["_cells"]; w = sum(hits[c] for c in cs)
        la = sum(cell_center(c)[0] * hits[c] for c in cs) / w; lo = sum(cell_center(c)[1] * hits[c] for c in cs) / w
        r = max([km(la, lo, *cell_center(c)) for c in cs] + [0]) + 10
        top = max(cs, key=lambda c: hits[c])
        ds = set().union(*[days[c] for c in cs])
        out.append({"id": "n" + hashlib.sha1(f"{top[0]}:{top[1]}".encode()).hexdigest()[:8], "la": round(la, 3), "lo": round(lo, 3), "r": round(r),
                    "hits": hits[top], "looks": max(look[top], hits[top]), "days": len(ds), "first": min(first[c] for c in cs), "last": max(last[c] for c in cs),
                    "isr": round(max(isr[c] for c in cs), 1), "mhz": sorted(set().union(*[fq[c] for c in cs]))[:6], "cells": len(cs),
                    "g": 1 if len(ds) >= GRADE_DAYS else 0})
    return out


# bcn-v1 (roadmap S1, Shane 7 Dec 2026 "build them all"): DME and TACAN aviation beacons (data/radars/navaids-dme.json, OurAirports,
# public domain) as labels and an answer key. Their ground transponders reply on 962-1213 MHz, just below NISAR's band, so a site
# within BCN_KM of one names it as a possible source; the log counts sites near one against the same sites moved 250 km east and
# west (chance). Counts only in the log.
BCN_KM = 15
try:
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "radars", "navaids-dme.json")) as _fh: BCN = json.load(_fh)["rows"]
except Exception: BCN = []
_bidx = defaultdict(list)
for _b in BCN: _bidx[(math.floor(_b[0]), math.floor(_b[1]))].append(_b)
def beacon_near(la, lo, lim=BCN_KM):
    best, bd = None, lim
    for a in range(math.floor(la) - 1, math.floor(la) + 2):
        for o in range(math.floor(lo) - 1, math.floor(lo) + 2):
            for b in _bidx.get((a, ((o + 180) % 360) - 180), []):
                d = km(la, lo, b[0], b[1])
                if d <= bd: best, bd = b, d
    return (best, bd) if best else (None, None)
# lcov-v1 (Shane 7 Dec, Okinawa: "no signals coming from Okinawa? yeah right"): where NISAR looked, and how often, in the same
# grid as Sentinel-1's cov-v1 (tools/rfi_lib.mjs coverage): one character a COV_RES-degree cell, rows from 90 S up, columns from
# 180 W east; "0" no frame, "1" 1 to COV_FEW - 1 frames, "2" COV_FEW to 9, "3" 10 or more. A site needs the same cell to stand
# out on 2 days and in 35% of the frames that looked, so under COV_FEW frames a blank is "too few looks to judge", not quiet.
COV_RES, COV_FEW = 0.5, 6
def coverage(frames):
    W, H = round(360 / COV_RES), round(180 / COV_RES)
    n = [0] * (W * H)
    for f in frames:
        q = f.get("q")
        if not q or len(q) < 4: continue
        xs = [p[0] for p in q]; ys = [p[1] for p in q]
        if max(xs) - min(xs) > 20 or max(ys) - min(ys) > 20: continue
        h = COV_RES
        for iy in range(max(0, math.floor((min(ys) + 90) / h)), min(H - 1, math.floor((max(ys) + 90) / h)) + 1):
            for jx in range(math.floor((min(xs) + 180) / h), math.floor((max(xs) + 180) / h) + 1):
                cy, cx = -90 + iy * h, -180 + jx * h
                if not any(in_quad(q, x, y) for x, y in ((cx + h / 2, cy + h / 2), (cx, cy), (cx + h, cy), (cx, cy + h), (cx + h, cy + h))): continue
                n[iy * W + (jx % W)] += 1
    g = "".join("0" if v == 0 else "1" if v < COV_FEW else "2" if v < 10 else "3" for v in n)
    return {"v": "lcov-v1", "res": COV_RES, "w": W, "h": H, "few": COV_FEW, "g": g}


def beacons(sites):
    """labels each site with its nearest DME/TACAN within BCN_KM (s["bn"] = [ident, type, km, reply MHz]); returns (near, chance)"""
    near, ch = 0, 0.0
    for s in sites:
        b, d = beacon_near(s["la"], s["lo"])
        if b: near += 1; s["bn"] = [b[2], b[3], round(d), b[6]]
        kx = 111.32 * max(0.05, math.cos(math.radians(s["la"])))
        ch += sum(1 for sh in (250, -250) if beacon_near(s["la"], ((s["lo"] + sh / kx + 180) % 360) - 180)[0]) / 2
    return near, ch


# wz-v1 (tools/warzones.json, as tools/rfi_warzone.mjs for Sentinel-1; Shane 7 Dec 2026 "tools, not targets"): inside an active
# war zone only the sites of WZ["delayDays"] days ago leave the job, centred on a grid point as rings of WZ["ringKm"] or more. No
# land mask here, so the sea clause of the Sentinel-1 rule is left out; the edge, outline and eastOf clauses are the same.
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "warzones.json")) as _fh: WZ = json.load(_fh)


def _in_poly(r, la, lo):
    c, j = False, len(r) - 1
    for i in range(len(r)):
        xi, yi = r[i]; xj, yj = r[j]
        if (yi > la) != (yj > la) and lo < (xj - xi) * (la - yi) / (yj - yi) + xi: c = not c
        j = i
    return c


def _dist_poly(r, la, lo):
    if _in_poly(r, la, lo): return 0.0
    kx, best = math.cos(math.radians(la)), float("inf")
    for i in range(len(r)):
        ax, ay = r[i - 1]; bx, by = r[i]
        dx, dy, px, py = (bx - ax) * kx, by - ay, (lo - ax) * kx, la - ay
        L = dx * dx + dy * dy
        t = max(0.0, min(1.0, (px * dx + py * dy) / L)) if L else 0.0
        best = min(best, km(la, lo, ay + t * dy, ax + t * dx / kx))
    return best


def zone_at(la, lo):
    for z in WZ["zones"]:
        b = z["box"]
        if not (b[0] <= lo <= b[2] and b[1] <= la <= b[3]): continue
        d = _dist_poly(z["outline"], la, lo)
        if d <= WZ["edgeKm"] or (d <= WZ["nearKm"] and lo >= z["eastOf"]): return z["id"]
    return None


def war_zones(sites, frames, now):
    """sites outside every zone unchanged; inside, replaced by those found from frames at least delayDays old, made coarse"""
    cut = now - WZ["delayDays"] * DAY
    as_of, g = time.strftime("%Y-%m-%d", time.gmtime(cut)), WZ["gridDeg"]
    out = [s for s in sites if not zone_at(s["la"], s["lo"])]
    held = len(sites) - len(out)
    snap = lambda x: round((math.floor(x / g) + 0.5) * g, 4)
    seen, shown = set(), 0
    for s in find_sites([f for f in frames if f["d"] <= as_of], cut):
        z = zone_at(s["la"], s["lo"])
        if not z: continue
        la, lo = snap(s["la"]), snap(s["lo"])
        sid = f"nwz-{z}-{la:.3f}_{lo:.3f}"
        if sid in seen: continue
        seen.add(sid); shown += 1
        out.append({"id": sid, "la": la, "lo": lo, "r": max(WZ["ringKm"], s["r"]), "hits": s["hits"], "looks": s["looks"], "days": s["days"],
                    "first": s["first"], "last": s["last"], "isr": s["isr"], "mhz": s["mhz"], "g": s["g"], "wz": {"z": z, "asOf": as_of, "delay": WZ["delayDays"]}})
    return out, held, shown, as_of

def refound(frames, now):
    """odd/even UTC day split: share of each half's sites found again in the other within MERGE_KM, and the same with the other
    half moved 250 km east and west (chance); "g" the same for the half's stronger sites (lgr-v1) only"""
    dn = lambda d: int(time.mktime(time.strptime(d, "%Y-%m-%d")) // DAY)
    A = find_sites([f for f in frames if dn(f["d"]) % 2 == 0], now); B = find_sites([f for f in frames if dn(f["d"]) % 2 == 1], now)
    def n(X, Y, sh=0):
        return sum(1 for p in X if any(km(p["la"], p["lo"] + sh / (111.32 * max(0.05, math.cos(math.radians(p["la"])))), q["la"], q["lo"]) <= MERGE_KM for q in Y))
    def part(A, B):
        ch = (n(A, B, 250) + n(A, B, -250) + n(B, A, 250) + n(B, A, -250)) / 2
        return {"n": len(A) + len(B), "hit": n(A, B) + n(B, A), "chance": round(ch, 1)}
    sA, sB = [p for p in A if p["g"]], [p for p in B if p["g"]]
    out = part(A, B)
    # the stronger sites of each half against ALL the other half's sites, as for the whole
    ch = (n(sA, B, 250) + n(sA, B, -250) + n(sB, A, 250) + n(sB, A, -250)) / 2
    out["g"] = {"n": len(sA) + len(sB), "hit": n(sA, B) + n(sB, A), "chance": round(ch, 1)}
    return out


# ---------- reading ----------
def cmr(t0, t1):
    out, page = [], 1
    while True:
        u = f"https://cmr.earthdata.nasa.gov/search/granules.json?collection_concept_id={COLLECTION}&temporal={t0},{t1}&page_size=500&page_num={page}"
        with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=90) as r: e = json.load(r)["feed"]["entry"]
        if not e: break
        for x in e:
            h = [l["href"] for l in x.get("links", []) if l["href"].startswith("https://nisar.asf.earthdatacloud.nasa.gov/") and l["href"].endswith(".h5")]
            if h: out.append({"id": x["title"][:120], "url": h[0], "t": x["time_start"]})
        if len(e) < 500 or page >= 40: break
        page += 1
    return out


_fs = {}
def FS():
    import fsspec
    p = os.getpid()
    if p not in _fs: _fs[p] = fsspec.filesystem("https", client_kwargs={"headers": {"Authorization": "Bearer " + TOK}}, block_size=2**20, skip_instance_cache=True)
    return _fs[p]


def bilin(tq, rq, T, R, Z):
    import numpy as np
    i = np.clip(np.searchsorted(T, tq) - 1, 0, len(T) - 2); j = np.clip(np.searchsorted(R, rq) - 1, 0, len(R) - 2)
    ft = np.clip((tq - T[i]) / (T[i + 1] - T[i]), -0.2, 1.2); fr = np.clip((rq - R[j]) / (R[j + 1] - R[j]), -0.2, 1.2)
    return Z[i, j] * (1 - ft) * (1 - fr) + Z[i + 1, j] * ft * (1 - fr) + Z[i, j + 1] * (1 - ft) * fr + Z[i + 1, j + 1] * ft * fr


def read_frame(g):
    """one frame's stored record, or None when it has no usable report"""
    import h5py, numpy as np
    base = "science/LSAR/RSLC/metadata"
    with FS().open(g["url"], "rb", cache_type="blockcache") as fo, h5py.File(fo, "r") as f:
        geo, rfi = f.get(base + "/geolocationGrid"), f.get(base + "/RFI")
        if geo is None or rfi is None or int(np.array(geo["epsg"])) != 4326: return None
        H = np.array(geo["heightAboveEllipsoid"]); k = int(np.argmin(np.abs(H)))
        T, R = np.array(geo["zeroDopplerTime"]), np.array(geo["slantRange"])
        X, Y = np.array(geo["coordinateX"][k]), np.array(geo["coordinateY"][k])
        q = [[round(float(X[a, b]), 4), round(float(Y[a, b]), 4)] for a, b in ((0, 0), (0, -1), (-1, -1), (-1, 0))]
        hot = {}
        for fq in rfi:
            for pol in rfi[fq]:
                if pol not in ("HH", "VV"): continue
                for raw in rfi[fq][pol]:
                    z = rfi[fq][pol][raw]
                    isr = np.array(z["interferenceSignalRatio"]).astype(float); t = np.array(z["nativeDopplerTime"]); r = np.array(z["slantRange"])
                    if isr.ndim != 2 or isr.shape != (t.size, r.size): continue
                    med = float(np.nanmedian(isr)) if np.isfinite(isr).any() else float("nan")
                    if not math.isfinite(med): continue
                    rel = isr / max(med, 1e-6)
                    sel = np.isfinite(isr) & (isr > KEEP_ISR) & (rel > KEEP_K)
                    if not sel.any(): continue
                    fr = np.array(z["frequency"]) / 1e6; mhz = int(round((fr.min() + fr.max()) / 2))
                    ia, ir = np.nonzero(sel)
                    lo, la = bilin(t[ia], r[ir], T, R, X), bilin(t[ia], r[ir], T, R, Y)
                    for a, b, x, y in zip(ia, ir, lo, la):
                        c = cell_of(float(x), float(y)); v = int(round(min(isr[a, b], 9999) * 10)); w = int(min(rel[a, b], 99999))
                        if c not in hot or v > hot[c][2]: hot[c] = [c[0], c[1], v, w, mhz]
        return {"id": g["id"], "d": g["t"][:10], "q": q, "h": list(hot.values())}


def mem_free():
    try:
        with open("/proc/meminfo") as fh:
            for line in fh:
                if line.startswith("MemAvailable:"): return int(line.split()[1]) // 1024
    except Exception: pass
    return -1


def worker(g):
    if time.time() > DEADLINE: return ("time", g["id"])
    try:
        r = read_frame(g)
        return ("ok", r) if r else ("none", g["id"])
    except Exception as e:
        return ("fail", g["id"], type(e).__name__)


def main():
    global DEADLINE
    if len(sys.argv) < 2: print("usage: refresh_nisar.py OUT [PREV]"); sys.exit(2)
    OUT, PREV = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else "")
    os.makedirs(OUT, exist_ok=True)
    now = time.time(); t0 = now
    state = {"rules": RULES, "bf": None, "frames": [], "skip": {}}
    try:
        with gzip.open(os.path.join(PREV, "nisar-state.json.gz"), "rt") as fh:
            s = json.load(fh)
            if s.get("rules") == RULES: state = s
    except Exception: pass
    win0 = time.strftime("%Y-%m-%d", time.gmtime(now - WINDOW_D * DAY))
    state["frames"] = [f for f in state["frames"] if f["d"] >= win0]
    have = {f["id"] for f in state["frames"]}
    if not TOK:
        print("EARTHDATA_TOKEN not set: nothing read, state kept"); listed, res = [], []
    else:
        iso = lambda x: time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(x))
        listed, fails = [], 0
        try: listed += cmr(iso(now - NEW_D * DAY), iso(now))
        except Exception as e: fails += 1; print("listing new days failed:", type(e).__name__)
        bf_to = time.mktime(time.strptime(state["bf"], "%Y-%m-%d")) if state.get("bf") else now - NEW_D * DAY
        bf_from = max(bf_to - BF_DAYS * DAY, now - WINDOW_D * DAY)
        bf_listed = []
        if bf_to > now - WINDOW_D * DAY:
            try: bf_listed = cmr(iso(bf_from), iso(bf_to))
            except Exception as e: fails += 1; print("listing backfill failed:", type(e).__name__)
        listed += bf_listed
        queue = [g for g in {g["id"]: g for g in listed}.values() if g["id"] not in have and state["skip"].get(g["id"], 0) < 3]
        queue.sort(key=lambda g: g["t"], reverse=True); queue = queue[:MAX_FRAMES]
        DEADLINE = t0 + BUDGET
        res = []
        # workers are replaced every 10 frames (h5py + aiohttp memory grows with each file opened); a counts-only progress line
        # every 250 frames with the runner's free memory, so a stopped run still shows how far it got
        with mp.get_context("fork").Pool(CONC, maxtasksperchild=10) as pool:
            for r in pool.imap_unordered(worker, queue, chunksize=4):
                res.append(r)
                if len(res) % 250 == 0:
                    print(f"nisar progress: {len(res)} of {len(queue)} done, {sum(1 for x in res if x[0] == 'ok')} read, "
                          f"{sum(1 for x in res if x[0] == 'fail')} failed, {time.time() - t0:.0f} s, free memory {mem_free()} MB", flush=True)
        got = [r[1] for r in res if r[0] == "ok"]
        state["frames"] += got
        for r in res:
            if r[0] in ("none",): state["skip"][r[1]] = 9
            elif r[0] == "fail": state["skip"][r[1]] = state["skip"].get(r[1], 0) + 1
        left = {r[1] for r in res if r[0] == "time"} | {r[1] for r in res if r[0] == "fail" and state["skip"].get(r[1], 0) < 3}
        if bf_listed and not fails and not any(g["id"] in left for g in bf_listed):
            state["bf"] = time.strftime("%Y-%m-%d", time.gmtime(bf_from))
        print(f"nisar: listed {len(listed)}, queued {len(queue)}, read {len(got)}, no report {sum(1 for r in res if r[0] == 'none')}, failed {sum(1 for r in res if r[0] == 'fail')}, "
              f"left for later {sum(1 for r in res if r[0] == 'time')}, listing failures {fails}, {time.time() - t0:.0f} s")
    keep_ids = {f["id"] for f in state["frames"]}
    state["skip"] = {k: v for k, v in state["skip"].items() if k in {g["id"] for g in listed} or v >= 9}
    if len(state["skip"]) > 100000: state["skip"] = {}
    frames = state["frames"]
    sites, wz_held, wz_shown, wz_as_of = war_zones(find_sites(frames, now), frames, now)
    days_have = sorted({f["d"] for f in frames})
    complete = bool(state.get("bf")) and state["bf"] <= win0
    rf = refound(frames, now) if frames else {"n": 0, "hit": 0, "chance": 0, "g": {"n": 0, "hit": 0, "chance": 0}}
    bn_near, bn_ch = beacons([x for x in sites if not x.get("wz")])
    body = {"schema": SCHEMA, "rules": RULES, "built": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now)), "src": SOURCE,
            "params": {"isr": ISR_MIN, "k": K_MED, "hits": MIN_HITS, "days": MIN_DAYS, "ratio": MIN_RATIO, "cell": CELL, "merge": MERGE_KM},
            "grade": {"v": GRADE, "days": GRADE_DAYS, "n": sum(1 for x in sites if x.get("g"))},
            "window": {"days": WINDOW_D, "oldest": days_have[0] if days_have else None, "newest": days_have[-1] if days_have else None, "complete": complete},
            "frames": len(frames), "refound": rf, "sites": sites, "cov": coverage(frames), "beacons": {"v": "bcn-v1", "km": BCN_KM, "n": len(BCN), "near": bn_near, "chance": round(bn_ch, 1)},
            "warzone": {"v": WZ["v"], "delay": WZ["delayDays"], "ring": WZ["ringKm"], "asOf": wz_as_of, "held": wz_held, "shown": wz_shown, "zones": WZ["zones"]}}
    with open(os.path.join(OUT, "nisar.json"), "w") as fh: json.dump(body, fh, separators=(",", ":"))
    with gzip.open(os.path.join(OUT, "nisar-state.json.gz"), "wt") as fh: json.dump(state, fh, separators=(",", ":"))
    # ex-v1 (Shane 11 Dec 2026): the excess (found again minus chance) beside each rate, a count of real repeats that density cannot lift
    pc = lambda x: f"{round(100 * x['hit'] / x['n'])}% of {x['n']} (excess {round(x['hit'] - x['chance'])})" if x["n"] else "-"
    print(f"nisar {RULES}: {len(frames)} frames over {len(days_have)} days ({'complete' if complete else 'filling'}); sites {len(sites)} (war zones {wz_held} held back, {wz_shown} shown coarse as of {wz_as_of}); "
          f"refound {pc(rf)} vs {round(100 * rf['chance'] / rf['n']) if rf['n'] else '-'}% by chance; near a DME/TACAN beacon (within {BCN_KM} km) {bn_near} vs {bn_ch:.1f} by chance")
    g = rf.get("g") or {"n": 0, "hit": 0, "chance": 0}
    print(f"nisar grade {GRADE}: stronger (on {GRADE_DAYS}+ days) {sum(1 for x in sites if x.get('g'))} of {len(sites)} sites; held out, stronger refound {pc(g)} vs "
          f"{round(100 * g['chance'] / g['n']) if g['n'] else '-'}% by chance")


DEADLINE = 0
if __name__ == "__main__":
    main()
