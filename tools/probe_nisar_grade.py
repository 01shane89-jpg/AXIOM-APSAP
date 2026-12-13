# PROBE (branch claude/radar-nisar-rule, not for main): does an absolute day-count grade (4+ days strong, 3 mid, 2 weak) hold when the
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
# 13 Dec: the window filled (42 d) and 57% of sites are now "stronger" (4+ days), held-out refound fell 35% -> 23%. Sweep the
# day threshold T (absolute) and a share-of-the-part threshold, per split K, report stronger/weaker refound, ratio and excess.
for K in (2, 3):
    parts = [[f for f in fr if dn(f["d"]) % K == k] for k in range(K)]
    W = [len({f["d"] for f in P}) for P in parts]
    S = [R.find_sites(P, now) for P in parts]
    rest = [R.find_sites([f for f in fr if dn(f["d"]) % K != k], now) for k in range(K)]
    rows = []
    for k in range(K):
        for p in S[k]:
            rows.append((p["days"], p["days"] / max(1, W[k]), near(p, rest[k]), (near(p, rest[k], 250) + near(p, rest[k], -250)) / 2))
    def rep(name, f):
        for key, sel in (("stronger", [r for r in rows if f(r)]), ("weaker", [r for r in rows if not f(r)])):
            n = len(sel); h = sum(r[2] for r in sel); c = sum(r[3] for r in sel)
            print(f"T K={K} W={W} {name} {key}: n {n} refound {100*h/max(1,n):.0f}% chance {100*c/max(1,n):.0f}% ratio {h/max(.5,c):.2f} excess {h-c:.0f}", flush=True)
    for T in (4, 5, 6, 7, 8, 10):
        rep(f"days>={T}", lambda r, T=T: r[0] >= T)
    for q in (0.2, 0.25, 0.3, 0.4):
        rep(f"share>={q}", lambda r, q=q: r[1] >= q)
