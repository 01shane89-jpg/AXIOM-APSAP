# PROBE (branch claude/radar-nisar-rule, not for main): does a site's own record (days, hits, hits/looks, isr) predict whether it is
# found again on held-out days? Sites from one half (odd/even UTC days, base rule) are bucketed; each bucket's refound share against
# the other half's sites (within MERGE_KM) is compared with the same sites moved 250 km east and west (chance). Counts only.
import gzip, json, os, sys, time, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import refresh_nisar as R
st = json.load(gzip.open(sys.argv[1], "rt")); fr = st["frames"]; now = time.time()
dn = lambda d: int(time.mktime(time.strptime(d, "%Y-%m-%d")) // 86400)
H = [R.find_sites([f for f in fr if dn(f["d"]) % 2 == k], now) for k in (0, 1)]
nd = [len({f["d"] for f in fr if dn(f["d"]) % 2 == k}) for k in (0, 1)]
print(f"halves: sites {len(H[0])}/{len(H[1])}, days {nd}")
def near(p, Y, sh=0):
    lo = p["lo"] + sh / (111.32 * max(0.05, math.cos(math.radians(p["la"]))))
    return any(R.km(p["la"], lo, q["la"], q["lo"]) <= R.MERGE_KM for q in Y)
rows = []
for a, b in ((0, 1), (1, 0)):
    for p in H[a]:
        rows.append((p, near(p, H[b]), (near(p, H[b], 250) + near(p, H[b], -250)) / 2))
def show(name, key):
    g = {}
    for p, h, c in rows:
        k = key(p); x = g.setdefault(k, [0, 0, 0.0]); x[0] += 1; x[1] += h; x[2] += c
    for k in sorted(g):
        n, h, c = g[k]
        print(f"grade {name}={k}: n {n} refound {100*h/n:.0f}% chance {100*c/n:.0f}% ratio {h/max(.5,c):.2f} excess {h-c:.0f}", flush=True)
show("days", lambda p: min(p["days"], 5))
show("hits", lambda p: min(p["hits"], 5))
show("ratio", lambda p: "a<.5" if p["hits"]/p["looks"] < .5 else "b<.75" if p["hits"]/p["looks"] < .75 else "c>=.75")
show("isr", lambda p: "a<30" if p["isr"] < 30 else "b<100" if p["isr"] < 100 else "c>=100")
show("cells", lambda p: min(p["cells"], 3))
show("d3h3", lambda p: ("D" if p["days"] >= 3 else "d") + ("H" if p["hits"] >= 3 else "h"))
show("d3r5", lambda p: ("D" if p["days"] >= 3 else "d") + ("R" if p["hits"]/p["looks"] >= .5 else "r"))
