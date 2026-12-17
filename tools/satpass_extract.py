# Cut broadcast aircraft positions around satellite passes out of one day of adsb.lol history (locked "satplanes", Check this pass).
#   (curl part.aa; curl part.ab) | python3 -I tools/satpass_extract.py spec.json out.json
# spec.json: [{"key": "...", "t0": unix s, "t1": unix s, "bb": [lon0, lat0, lon1, lat1]}, ...]  (one window per pass)
# out.json:  {"<key>": [{"id": hex, "call", "type", "reg", "mil": 0|1, "p": [[t, lat, lon, alt ft|"ground"|null, gs kt, track], ...]}]}
# For each window it keeps every report from t0 - PAD to t1 + PAD inside the box (plus MARGIN degrees), and the nearest report on
# each side of that span, so the panel can place an aircraft at any moment of the pass (between two reports, or dead-reckoned
# up to 300 s). The input is a readsb globe_history tar (trace_full_*.json, gzip or plain): untrusted data, read and never run.
import gzip
import json
import sys
import tarfile

PAD, MARGIN, MAX_MEMBER = 150, 0.5, 64 << 20


def main():
    spec = json.load(open(sys.argv[1]))
    for w in spec:
        b = w["bb"]
        w["box"] = (b[1] - MARGIN, b[3] + MARGIN, b[0] - MARGIN, b[2] + MARGIN)
        w["a"], w["b"] = w["t0"] - PAD, w["t1"] + PAD
    lo_t = min(w["a"] for w in spec) - 600
    hi_t = max(w["b"] for w in spec) + 600
    out = {w["key"]: [] for w in spec}
    n = kept = 0
    tf = tarfile.open(fileobj=sys.stdin.buffer, mode="r|*")
    for m in tf:
        if not m.isfile() or "trace_full_" not in m.name or m.size > MAX_MEMBER:
            continue
        n += 1
        raw = tf.extractfile(m).read()
        try:
            j = json.loads(gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw)
        except Exception:
            continue
        if not isinstance(j, dict):
            continue
        base = j.get("timestamp", 0)
        tr = j.get("trace") or []
        if not isinstance(base, (int, float)) or not tr:
            continue
        if base + tr[-1][0] < lo_t or base + tr[0][0] > hi_t:
            continue
        call = None
        pts, calls = [], []
        for p in tr:
            if not isinstance(p, list) or len(p) < 6 or p[1] is None or p[2] is None:
                continue
            if isinstance(p[8] if len(p) > 8 else None, dict) and p[8].get("flight"):
                call = str(p[8]["flight"]).strip()[:10]
            pts.append([round(base + p[0], 1), round(p[1], 5), round(p[2], 5), p[3] if isinstance(p[3], (int, float, str)) else None,
                        p[4] if isinstance(p[4], (int, float)) else None, p[5] if isinstance(p[5], (int, float)) else None])
            calls.append(call)   # the call sign in use at that report (one airframe flies several flights a day)
        for w in spec:
            la0, la1, lo0, lo1 = w["box"]
            idx = [i for i, q in enumerate(pts) if w["a"] <= q[0] <= w["b"] and la0 <= q[1] <= la1 and lo0 <= q[2] <= lo1]
            if not idx:
                continue
            i0, i1 = max(0, idx[0] - 1), min(len(pts) - 1, idx[-1] + 1)
            sel = pts[i0:i1 + 1]
            flags = j.get("dbFlags", 0)
            c = calls[idx[-1]] or next((x for x in calls[idx[-1]:] if x), "")
            out[w["key"]].append({"id": str(j.get("icao", ""))[:8], "call": c or "", "type": str(j.get("t") or "")[:6],
                                  "reg": str(j.get("r") or "")[:10], "mil": 1 if isinstance(flags, int) and flags & 1 else 0, "p": sel})
            kept += 1
    json.dump(out, open(sys.argv[2], "w"), separators=(",", ":"))
    print("satpass_extract: traces", n, "kept", kept)


if __name__ == "__main__":
    main()
