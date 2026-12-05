# NISAR possible L-band emitters (tools/refresh_nisar.py, rules nisar-v1): the rules on synthetic frame records, no network.
# Run from the repo root: python3 tests/nisar.test.py
import importlib.util, os, sys, time
spec = importlib.util.spec_from_file_location("rn", "tools/refresh_nisar.py"); rn = importlib.util.module_from_spec(spec); spec.loader.exec_module(rn)
fails = 0
def ok(c, m):
    global fails
    print(("PASS " if c else "FAIL ") + m)
    if not c: fails += 1

ok(rn.RULES == "nisar-v1" and rn.SCHEMA == "osap-nisar/1" and "NISAR" in rn.SOURCE["credit"], "rules nisar-v1, NISAR credit")
# a frame footprint about 2 x 2 degrees around (10.5 N, 100.5 E), and a cell near its middle
Q = [[99.5, 9.5], [101.5, 9.5], [101.5, 11.5], [99.5, 11.5]]
c = rn.cell_of(100.55, 10.55)
la, lo = rn.cell_center(c)
ok(abs(la - 10.55) < 0.06 and abs(lo - 100.55) < 0.06, "cells are 0.1 degree, centre round trip")
ok(rn.looked({"q": Q}, c) and not rn.looked({"q": Q}, rn.cell_of(103, 10.5)), "a frame looks at cells inside its footprint only")
H = lambda isr, rel: [c[0], c[1], int(isr * 10), rel, 1240]
fr = lambda d, h: {"id": d + str(len(h)) + str(h[0][2] if h else 0), "d": d, "q": Q, "h": h}
# strong on 3 days of 4 looks: a site; weak or not standing out: none
F = [fr("2026-11-01", [H(40, 400)]), fr("2026-11-13", [H(25, 120)]), fr("2026-11-25", [H(60, 900)]), fr("2026-11-20", [])]
S = rn.find_sites(F, time.time())
ok(len(S) == 1 and S[0]["hits"] == 3 and S[0]["looks"] == 4 and S[0]["days"] == 3 and S[0]["first"] == "2026-11-01" and S[0]["last"] == "2026-11-25", "3 strong frames of 4 that looked: one site " + str(S[:1]))
ok(S[0]["mhz"] == [1240] and S[0]["isr"] == 60.0 and abs(S[0]["la"] - la) < 0.01, "site keeps band, strongest ratio, position")
ok(rn.find_sites([fr("2026-11-01", [H(5, 400)]), fr("2026-11-13", [H(5, 400)]), fr("2026-11-25", [H(5, 400)])], 0) == [], "ratio below ISR_MIN is not a hit (kept in state for re-tuning only)")
ok(rn.find_sites([fr("2026-11-01", [H(40, 30)]), fr("2026-11-13", [H(40, 30)]), fr("2026-11-25", [H(40, 30)])], 0) == [], "not standing out from its frame (K_MED) is not a hit")
ok(rn.find_sites([fr("2026-11-01", [H(40, 400)]), fr("2026-11-01", [H(41, 400)])], 0) == [], "two hits on one day: not enough days")
many = [fr("2026-11-%02d" % (d + 1), [H(40, 400)] if d < 2 else []) for d in range(10)]
ok(rn.find_sites(many, 0) == [], "2 hits of 10 looks is below MIN_RATIO")
# two cells 20 km apart merge, 60 km apart stay apart
c2 = rn.cell_of(100.55 + 0.18, 10.55); c3 = rn.cell_of(100.55 + 0.6, 10.55)
G = [{"id": "g%d" % i, "d": "2026-11-%02d" % (i + 1), "q": Q, "h": [[c[0], c[1], 400, 400, 1240], [c2[0], c2[1], 300, 300, 1295], [c3[0], c3[1], 300, 300, 1240]]} for i in range(3)]
S2 = rn.find_sites(G, 0)
ok(len(S2) == 2 and S2[0]["cells"] == 2 and S2[0]["mhz"] == [1240, 1295], "cells within MERGE_KM merge (bands kept), farther ones stay apart")
# refound: the same emitter on odd and even days is found again; chance is lower
R = [fr("2026-11-%02d" % (d + 1), [H(40, 400)]) for d in range(8)]
rf = rn.refound(R, 0)
ok(rf["n"] == 2 and rf["hit"] == 2 and rf["chance"] == 0, "odd/even split: each half finds the other " + str(rf))
print("all passed" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
