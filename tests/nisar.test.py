# NISAR possible L-band emitters (tools/refresh_nisar.py, rules nisar-v1): the rules on synthetic frame records, no network.
# Run from the repo root: python3 tests/nisar.test.py
import importlib.util, os, sys, time
sys.path.insert(0, "tools"); spec = importlib.util.spec_from_file_location("rn", "tools/refresh_nisar.py"); rn = importlib.util.module_from_spec(spec); spec.loader.exec_module(rn)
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
R = [fr("2026-11-%02d" % (d + 1), [H(40, 400)]) for d in range(10)]
rf = rn.refound(R, 0)
ok(rf["n"] == 2 and rf["hit"] == 2 and rf["chance"] == 0, "odd/even split: each half finds the other " + str(rf))
# lgr-v2: heard on 5+ days = stronger (g 1); 3 days = g 0; the held-out check is kept for the stronger sites too
ok(rn.GRADE == "lgr-v2" and rn.GRADE_DAYS == 5 and S[0]["g"] == 0 and rn.find_sites(R, 0)[0]["g"] == 1, "grade: 3 days g 0, 10 days g 1")
ok(rf["g"] == {"n": 2, "hit": 2, "chance": 0}, "grade: each half's stronger site (5 days) is found again in the other " + str(rf["g"]))
rf3 = rn.refound(R[:6], 0)
ok(rf3["n"] == 2 and rf3["g"]["n"] == 0, "grade: halves of 3 days have no stronger site " + str(rf3))
# wz-v2 (tools/warzones.json; 15 km floor, 0.1-degree grid): inside an active war zone only the sites of 30 days ago leave the job, coarse
ok(rn.zone_at(49.99, 36.23) == "ua" and rn.zone_at(44.95, 34.1) == "ua" and rn.zone_at(47.01, 28.86) is None and rn.zone_at(10.5, 100.5) is None, "war zone: Kharkiv and Crimea in, Chisinau and Thailand out")
QK = [[35.5, 49], [37.5, 49], [37.5, 51], [35.5, 51]]
ck = rn.cell_of(36.62, 49.81)
frk = lambda d: {"id": "k" + d, "d": d, "q": QK, "h": [[ck[0], ck[1], 400, 400, 1240]]}
now = time.mktime(time.strptime("2026-12-07", "%Y-%m-%d")) - time.timezone
old, new = [frk("2026-10-20"), frk("2026-10-28"), frk("2026-11-03")], [frk("2026-11-20"), frk("2026-11-28"), frk("2026-12-04")]
live = rn.find_sites(old + new + F, now)
out, held, shown, as_of = rn.war_zones(live, old + new + F, now)
w = [s for s in out if s.get("wz")]
ok("g" in w[0] and held == 1 and shown == 1 and len(w) == 1 and as_of == "2026-11-07" and w[0]["last"] <= as_of and w[0]["r"] >= rn.WZ["ringKm"] == 15 and w[0]["id"].startswith("nwz-ua-"), "zone site held back, shown as of 30 days ago as a ring: " + str(w and {k: w[0][k] for k in ("la", "lo", "r", "last")}))
ok(any(not s.get("wz") and abs(s["la"] - 10.55) < 0.1 for s in out), "a site outside the zone is untouched")
ok(abs(((w[0]["la"] / 0.1) % 1) - 0.5) < 1e-6 and abs(((w[0]["lo"] / 0.1) % 1) - 0.5) < 1e-6 and rn.WZ["gridDeg"] == 0.1, "zone ring centred on a 0.1-degree grid point")
out2, h2, s2, _ = rn.war_zones(rn.find_sites(new, now), new, now)
ok(h2 == 1 and s2 == 0 and out2 == [], "heard only in the last 30 days: nothing shows in the zone yet")

# bcn-v1: DME/TACAN beacons label sites and count against chance
ok(len(rn.BCN) > 3000 and all(len(b) == 7 for b in rn.BCN[:50]), "beacon list loaded (" + str(len(rn.BCN)) + ")")
b0 = rn.BCN[0]
ss = [{"la": b0[0] + 0.05, "lo": b0[1]}, {"la": -60.0, "lo": -120.0}]
near, ch = rn.beacons(ss)
ok(near == 1 and ss[0]["bn"][0] == b0[2] and ss[0]["bn"][2] <= 6 and "bn" not in ss[1], "a site 5 km from a beacon is labelled with it; one far from any is not " + str(ss[0].get("bn")))
ok(ch >= 0 and ch <= 2, "chance count is the same sites moved 250 km east and west")
import importlib.util as _u, os as _os
_sp = _u.spec_from_file_location("bn", _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "..", "tools", "build_navaids.py")); _bn = _u.module_from_spec(_sp); _sp.loader.exec_module(_bn)
ok(_bn.reply_mhz("1X") == 962 and _bn.reply_mhz("63X") == 1024 and _bn.reply_mhz("64X") == 1151 and _bn.reply_mhz("126X") == 1213 and _bn.reply_mhz("1Y") == 1088 and _bn.reply_mhz("64Y") == 1025 and _bn.reply_mhz("") is None, "DME reply frequency from the channel (ICAO Annex 10)")

# lcov-v1: where NISAR looked, in the same grid as Sentinel-1's cov-v1
Q1 = [[100.2, 10.2], [101.8, 10.2], [101.8, 11.8], [100.2, 11.8]]
cv = rn.coverage([{"q": Q1}] * 3 + [{"q": [[100.2, 10.2], [100.8, 10.2], [100.8, 10.8], [100.2, 10.8]]}] * 4)
ix = lambda la, lo: int((la + 90) // 0.5) * cv["w"] + int((lo + 180) // 0.5)
ok(cv["v"] == "lcov-v1" and cv["few"] == 6 and len(cv["g"]) == cv["w"] * cv["h"] == 720 * 360, "coverage grid: lcov-v1, 0.5 degree, few 6")
ok(cv["g"][ix(11.2, 101.2)] == "1" and cv["g"][ix(10.4, 100.4)] == "2" and cv["g"][ix(40, 10)] == "0", "coverage: 3 frames = too few, 7 = enough, none = 0")
print("all passed" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
