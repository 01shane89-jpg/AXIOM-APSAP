# PROBE (branch claude/radar-nisar-rule, not for main): sweep the NISAR site rule on the sealed live-nisar state.
# Numbers only in the log, never a position. Each variant patches refresh_nisar's rule constants and reports the odd/even
# refound (held-out) against 250 km shifted chance, the excess (hit - chance), and the beacon co-location against chance.
import gzip, json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import refresh_nisar as R

st = json.load(gzip.open(sys.argv[1], "rt"))
frames = st["frames"]; now = time.time()
days = sorted({f["d"] for f in frames})
print(f"state: {len(frames)} frames, {len(days)} days")
BASE = dict(ISR_MIN=10.0, K_MED=50.0, MIN_HITS=2, MIN_DAYS=2, MIN_RATIO=0.35)
VARS = [l for l in os.environ.get("SWEEP", "").split(";") if l.strip()]
def run(name, over, fr):
    for k, v in {**BASE, **over}.items(): setattr(R, k, v)
    t = time.time()
    rf = R.refound(fr, now)
    s = [x for x in R.find_sites(fr, now)]
    bn, bc = R.beacons(s)
    ex = rf["hit"] - rf["chance"]
    print(f"rule {name}: sites {len(s)} | refound {rf['hit']}/{rf['n']} ({100*rf['hit']/max(1,rf['n']):.0f}%) chance {rf['chance']} "
          f"({100*rf['chance']/max(1,rf['n']):.0f}%) ratio {rf['hit']/max(.5,rf['chance']):.2f} excess {ex:.1f} | beacons {bn} vs {bc} "
          f"({bn/max(.5,bc):.2f}) | {time.time()-t:.0f}s", flush=True)
for v in ["base"] + VARS:
    over = {}
    if v != "base":
        for kv in v.split(","):
            k, x = kv.split("="); over[k] = float(x) if "." in x else int(x)
    run(v, over, frames)
# density check: same base rule on the newest 16 days only
cut = days[-16] if len(days) >= 16 else days[0]
run("base-last16d", {}, [f for f in frames if f["d"] >= cut])
