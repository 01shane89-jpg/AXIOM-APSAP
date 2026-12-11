# PROBE (branch claude/radar-nisar-rule, not for main): does a day-share grade (site days / days in its window) hold when the
# window length changes? Days are split by UTC day number mod K (K = 2, 3, 4); sites from each part (base rule) are graded by
# their share of that part's days and checked against the sites of all other parts together (within MERGE_KM), against the same
# sites moved 250 km east and west (chance). Counts only.
import gzip, json, os, sys, time, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import refresh_nisar as R
st = json.load(gzip.open(sys.argv[1], "rt")); fr = st["frames"]; now = time.time()
dn = lambda d: int(time.mktime(time.strptime(d, "%Y-%m-%d")) // 86400)
def near(p, Y, sh=0):
    lo = p["lo"] + sh / (111.32 * max(0.05, math.cos(math.radians(p["la"]))))
    return any(R.km(p["la"], lo, q["la"], q["lo"]) <= R.MERGE_KM for q in Y)
for K in (2, 3, 4):
    parts = [[f for f in fr if dn(f["d"]) % K == k] for k in range(K)]
    W = [len({f["d"] for f in P}) for P in parts]
    S = [R.find_sites(P, now) for P in parts]
    rest = [R.find_sites([f for f in fr if dn(f["d"]) % K != k], now) for k in range(K)]
    g = {}
    for k in range(K):
        for p in S[k]:
            sh = p["days"] / W[k]
            key = "strong" if sh >= 0.25 else "mid" if sh >= 0.18 else "weak"
            x = g.setdefault(key, [0, 0, 0.0]); x[0] += 1; x[1] += near(p, rest[k]); x[2] += (near(p, rest[k], 250) + near(p, rest[k], -250)) / 2
    for key in ("strong", "mid", "weak"):
        n, h, c = g.get(key, [0, 0, 0.0])
        print(f"grade K={K} W={W} {key}: n {n} refound {100*h/max(1,n):.0f}% chance {100*c/max(1,n):.0f}% ratio {h/max(.5,c):.2f} excess {h-c:.0f}", flush=True)
