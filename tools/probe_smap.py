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
hits, looks, days = defaultdict(int), defaultdict(int), defaultdict(set)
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
            fl = None
            for k in ("subband_RFI_flag", "fullband_RFI_flag", "subband_footprint_flag"):
                if k in P and f[P[k]].shape[:la.ndim] == la.shape:
                    a = np.array(f[P[k]]).astype(np.int64)
                    if i < 2:
                        v, n = np.unique(a, return_counts=True); print(f"  {k} values (top 8):", sorted(zip(n.tolist(), v.tolist()), reverse=True)[:8], f"read at {time.time() - T0:.0f} s")
                    a = a.reshape(la.shape + (-1,)).any(axis=-1) if a.ndim > la.ndim else a != 0
                    fl = a if fl is None else (fl | a)
            if fl is None:
                if i == 0: print("  no flag array with the geolocation's shape", {k: f[P[k]].shape for k in P})
                fail += 1; continue
            ok = np.isfinite(la) & np.isfinite(lo) & (np.abs(la) <= 90)
            ci = np.floor(la[ok] / CELL).astype(int) * 10000 + np.floor(((lo[ok] + 180) % 360) / CELL).astype(int)
            u, c = np.unique(ci, return_counts=True)
            for k in u: looks[int(k)] += 1
            fu = np.unique(ci[fl[ok]])
            for k in fu: hits[int(k)] += 1; days[int(k)].add(d)
            done += 1
            if i == 0: print(f"  footprints {int(ok.sum())}, flagged share {float(fl[ok].mean()):.3f}")
    except (Exception, Slow) as e:
        fail += 1
        if fail <= 5: print(f"  granule {i + 1} failed: {type(e).__name__}: {str(e).replace(TOK, '***')[:120]}")
    finally:
        signal.alarm(0)
print(f"read {done}, failed {fail}, cells looked {len(looks)}, cells flagged {len(hits)} in {time.time() - T0:.0f} s")
def cc(k): return ((k // 10000) + 0.5) * CELL, ((k % 10000) + 0.5) * CELL - 180
zones = [k for k in hits if len(days[k]) >= 2 and hits[k] / max(1, looks[k]) >= 0.35]
print(f"zones (flagged on 2+ days and 35%+ of looks): {len(zones)} of {len(looks)} cells looked")
# answer key: DME/TACAN beacons (962-1213 MHz, just below SMAP's protected 1400-1427 MHz: a weak key) and chance = shift 250 km
B = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "radars", "navaids-dme.json")))["rows"]
bset = set()
for b in B: bset.add(int(math.floor(b[0] / CELL)) * 10000 + int(math.floor(((b[1] + 180) % 360) / CELL)))
def nb(la, lo):
    return any((int(math.floor((la + dy * CELL) / CELL)) * 10000 + int(math.floor(((lo + dx * CELL + 180) % 360) / CELL))) in bset for dy in (-1, 0, 1) for dx in (-1, 0, 1))
real = sum(nb(*cc(k)) for k in zones)
ch = sum(sum(nb(cc(k)[0], ((cc(k)[1] + sh / (111.32 * max(0.05, math.cos(math.radians(cc(k)[0])))) + 180) % 360) - 180) for sh in (250, -250)) / 2 for k in zones)
land = sum(nb(*cc(k)) for k in looks if hits.get(k, 0) == 0)
print(f"zones within a cell of a DME/TACAN beacon: {real} vs {ch:.1f} by chance; unflagged cells near a beacon: {land} of {len(looks) - len(hits)}")
# repeat check: zones from odd days found again on even days
def zs(par):
    h, l = defaultdict(int), looks
    return {k for k in hits if sum(1 for d in days[k] if int(d[-2:]) % 2 == par) >= 1}
odd, even = zs(1), zs(0)
print(f"cells flagged on odd days {len(odd)}, on even days {len(even)}, both {len(odd & even)}; zone share flagged both {round(100 * len([k for k in zones if k in odd and k in even]) / max(1, len(zones)))}%")
