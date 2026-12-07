# Test only (locked radar work): why a named area shows no NISAR L-band site. Counts only; never prints a cell or a position.
# Reads the opened live-nisar state. AREA = "lon0,lat0,lon1,lat1".
import gzip, json, os, sys, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import refresh_nisar as rn
lo0, la0, lo1, la1 = map(float, os.environ["AREA"].split(","))
st = json.load(gzip.open("/tmp/nisar/prev/nisar-state.json.gz", "rt"))
F = st["frames"]
days = sorted({f["d"] for f in F})
print(f"state: {len(F)} frames, {len(days)} days ({days[0] if days else '-'} to {days[-1] if days else '-'})")
inb = lambda la, lo: la0 <= la <= la1 and lo0 <= lo <= lo1
cells = {(cx, cy) for cx in range(rn.cell_of(lo0, la0)[0], rn.cell_of(lo1, la0)[0] + 1) for cy in range(rn.cell_of(lo0, la0)[1], rn.cell_of(lo0, la1)[1] + 1)}
cov = [f for f in F if any(rn.looked(f, c) for c in list(cells)[::7] or cells)]
print(f"frames whose footprint covers part of the area: {len(cov)} on {len({f['d'] for f in cov})} days")
raw = [h for f in cov for h in f.get("h", []) if (h[0], h[1]) in cells]
print(f"interference blocks recorded in the area: {len(raw)} (any strength)")
hot = {}
for f in cov:
    for c, v in rn.hot_cells(f).items():
        if c in cells: hot.setdefault(c, []).append(f["d"])
nh = sorted(len(v) for v in hot.values())
print(f"cells that stood out (isr>{rn.ISR_MIN}, >{rn.K_MED}x frame median) at least once: {len(hot)}; times each: {nh[-10:]}")
print(f"cells meeting hits>={rn.MIN_HITS} on days>={rn.MIN_DAYS}: {sum(1 for v in hot.values() if len(v) >= rn.MIN_HITS and len(set(v)) >= rn.MIN_DAYS)}")
sites = rn.find_sites(F, __import__('time').time())
print(f"sites in the area from the full rules: {sum(1 for s in sites if inb(s['la'], s['lo']))}")
