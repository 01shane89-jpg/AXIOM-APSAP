# Test only (locked radar work, fusion roadmap S3/M4): does SMAP's RFI product (SPL1BTB_RFICAL, NSIDC) show L-band interference
# zones that repeat and that sit near known L-band transmitters (DME/TACAN beacons, data/radars/navaids-dme.json) more than chance?
# Reads only geolocation and RFI flag arrays by HTTP range requests through NASA Earthdata (EARTHDATA_TOKEN, never printed).
# Prints field names, shapes and counts only; never a position, a granule name or the token. Writes nothing.
import json, math, os, sys, time, urllib.request
from collections import defaultdict
import fsspec, h5py, numpy as np
TOK = os.environ.get("EARTHDATA_TOKEN", "").strip()
if not TOK: print("EARTHDATA_TOKEN: not set"); sys.exit(1)
CMR = "https://cmr.earthdata.nasa.gov/search"
UA = {"user-agent": "AXIOM-OSAP/1.0 probe (SMAP RFI flags)"}
DAYS, BUDGET, CELL = int(os.environ.get("DAYS", "6")), float(os.environ.get("BUDGET_MIN", "40")) * 60, 0.25
T0 = time.time()
def get(u):
    with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60) as r: return json.load(r)
cols = get(f"{CMR}/collections.json?short_name=SPL1BTB_RFICAL&page_size=5")["feed"]["entry"]
print("collections:", [(c["id"], c.get("version_id")) for c in cols])
if not cols: sys.exit(0)
cid = sorted(cols, key=lambda c: c.get("version_id", ""))[-1]["id"]
t1 = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()); t0 = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - DAYS * 86400))
gs = []
for page in range(1, 6):
    es = get(f"{CMR}/granules.json?collection_concept_id={cid}&temporal={t0},{t1}&page_size=200&page_num={page}&sort_key=start_date")["feed"]["entry"]
    for e in es:
        h = [l["href"] for l in e.get("links", []) if l["href"].startswith("https://") and l["href"].endswith(".h5")]
        if h: gs.append((h[0], e.get("time_start", "")[:10], float(e.get("granule_size") or 0)))
    if len(es) < 200: break
# spread reads over the days (round robin by day) so the day rules can work within the budget
byd = defaultdict(list)
for g in gs: byd[g[1]].append(g)
gs = [g for grp in __import__("itertools").zip_longest(*byd.values()) for g in grp if g]
print(f"granules in {DAYS} days: {len(gs)}, median MB {sorted(s for _, _, s in gs)[len(gs) // 2] if gs else 0:.0f}")
import signal
def newfs(): return fsspec.filesystem("https", client_kwargs={"headers": {"Authorization": "Bearer " + TOK}}, block_size=2**20, skip_instance_cache=True)
class Slow(Exception): pass
def _alarm(*a): raise Slow("granule over 90 s")
signal.signal(signal.SIGALRM, _alarm)
def find(f, ends):
    out = {}
    def v(name, obj):
        if isinstance(obj, h5py.Dataset):
            for e in ends:
                if name.endswith(e) and e not in out: out[e] = name
    f.visititems(v); return out
looks = defaultdict(int); lpar = [defaultdict(int), defaultdict(int)]
TS = (1, 4, 8, 12, 16)
H = {T: defaultdict(int) for T in TS}; D = {T: defaultdict(set) for T in TS}; HP = {T: [defaultdict(int), defaultdict(int)] for T in TS}
WANT = ["tb_lat", "tb_lon", "subband_RFI_flag", "fullband_RFI_flag", "subband_footprint_flag", "fullband_MaxPD_flag"]
done = fail = 0
KNOWN = {"tb_lat": "Geolocation/tb_lat", "tb_lon": "Geolocation/tb_lon", "subband_footprint_flag": "Subband_Footprint/subband_footprint_flag"}
for i, (url, d, mb) in enumerate(gs):
    if time.time() - T0 > BUDGET: break
    try:
        signal.alarm(90); fs = newfs()
        with fs.open(url, "rb", cache_type="blockcache") as fo, h5py.File(fo, "r") as f:
            P = KNOWN if all(n in f for n in KNOWN.values()) else find(f, WANT)
            if i == 0:
                for k, n in P.items(): print(f"  field {k}: {n} {f[n].shape} {f[n].dtype}")
                print("  missing:", [w for w in WANT if w not in P])
            if "tb_lat" not in P or "tb_lon" not in P: fail += 1; continue
            la, lo = np.array(f[P["tb_lat"]]), np.array(f[P["tb_lon"]])
            if "subband_footprint_flag" not in P: fail += 1; continue
            a = np.array(f[P["subband_footprint_flag"]]).astype(np.int64)
            cnt = (a != 0).sum(axis=-1)
            ok = np.isfinite(la) & np.isfinite(lo) & (np.abs(la) <= 90)
            ci = np.floor(la[ok] / CELL).astype(int) * 10000 + np.floor(((lo[ok] + 180) % 360) / CELL).astype(int)
            par = int(d[-2:]) % 2
            for k in np.unique(ci): looks[int(k)] += 1; lpar[par][int(k)] += 1
            for T in TS:
                fu = np.unique(ci[cnt[ok] >= T])
                for k in fu: H[T][int(k)] += 1; D[T][int(k)].add(d); HP[T][par][int(k)] += 1
            if i == 0: print("  footprints", int(ok.sum()), "share with >=T subbands flagged:", {T: round(float((cnt[ok] >= T).mean()), 3) for T in TS})
            done += 1
            if i == 0: print(f"  footprints {int(ok.sum())}, flagged share {float(fl[ok].mean()):.3f}")
    except (Exception, Slow) as e:
        fail += 1
        if fail <= 5: print(f"  granule {i + 1} failed: {type(e).__name__}: {str(e).replace(TOK, '***')[:120]}")
    finally:
        signal.alarm(0)
print(f"read {done}, failed {fail}, cells looked {len(looks)} in {time.time() - T0:.0f} s")
def cc(k): return ((k // 10000) + 0.5) * CELL, ((k % 10000) + 0.5) * CELL - 180
def km(a, b, c, d):
    p = math.pi / 180
    return 6371 * 2 * math.asin(min(1, math.sqrt(math.sin((c - a) * p / 2) ** 2 + math.cos(a * p) * math.cos(c * p) * math.sin((d - b) * p / 2) ** 2)))
def shift(la, lo, sh): return la, ((lo + sh / (111.32 * max(0.05, math.cos(math.radians(la)))) + 180) % 360) - 180
# answer key 1: NISAR L-band sites (sealed live-nisar, opened in the job; positions never printed). Key 2: DME/TACAN beacons (weak:
# 962-1213 MHz, outside SMAP's 1400-1427 MHz). Chance = the same zones moved 250 km east and west.
NS = []
try:
    NS = [(x["la"], x["lo"]) for x in json.load(open(os.environ.get("NISAR_JSON", "/tmp/nisar/prev/nisar.json")))["sites"] if not x.get("wz")]
except Exception as e: print("  no NISAR sites:", type(e).__name__)
B = [(b[0], b[1]) for b in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "radars", "navaids-dme.json")))["rows"]]
def grid(P):
    g = defaultdict(list)
    for la, lo in P: g[(int(la // 1), int(lo // 1))].append((la, lo))
    return g
GN, GB = grid(NS), grid(B)
def near(g, la, lo, X):
    return any(km(la, lo, a, b) <= X for dy in (-1, 0, 1) for dx in (-1, 0, 1) for a, b in g.get((int(la // 1) + dy, int(lo // 1) + dx), ()))
print(f"NISAR sites outside war zones: {len(NS)}; beacons {len(B)}")
for T in TS:
    z = [k for k in H[T] if looks[k] >= 6 and len(D[T][k]) >= 2 and H[T][k] / looks[k] >= 0.5]
    oz = {k for k in HP[T][1] if lpar[1][k] >= 3 and HP[T][1][k] / lpar[1][k] >= 0.5}
    ez = {k for k in HP[T][0] if lpar[0][k] >= 3 and HP[T][0][k] / lpar[0][k] >= 0.5}
    both = len(oz & ez)
    # chance for the repeat: even-day zones moved 250 km (one 0.25-degree cell row is about 28 km, so move by whole cells)
    sc = round(250 / 111.32 / CELL)
    ch = sum(1 for k in oz if (k + sc) in ez or (k - sc) in ez) / 2
    zp = [cc(k) for k in z]
    rn = sum(near(GN, la, lo, 50) for la, lo in zp); cn = sum(near(GN, *shift(la, lo, sh), 50) for la, lo in zp for sh in (250, -250)) / 2
    rb = sum(near(GB, la, lo, 30) for la, lo in zp); cb = sum(near(GB, *shift(la, lo, sh), 30) for la, lo in zp for sh in (250, -250)) / 2
    print(f"T>={T:2d} subbands: zones {len(z)} of {len(looks)}; odd {len(oz)} even {len(ez)} both {both} vs {ch:.1f} shifted; "
          f"near NISAR site (50 km) {rn} vs {cn:.1f}; near beacon (30 km) {rb} vs {cb:.1f}")
