"""L0 probe (test branch only, never in the app): can Sentinel-1 raw data show a known CIVIL weather radar's pulses?
Reads one IW RAW slice from ASF (Earthdata token from the EARTHDATA_TOKEN secret), decodes packet headers with s1isp
(Apache-2.0), picks the passive noise packets and the burst lines whose power is most impulsive (data-driven, no site
position used), decodes those lines' I/Q and reports, numbers only: how impulsive they are, pulse widths and the gaps
between pulses (microseconds). Answer-key comparison happens later, outside this job. Logs carry no coordinates."""
import os, sys, io, zipfile, time, math, json, urllib.request
import numpy as np
os.environ.setdefault("TQDM_DISABLE", "1")
from s1isp.decoder import decode_stream, decoded_stream_to_dict, EUdfDecodingMode
# s1isp b40ba34 get_baq_lut uses simple reconstruction for thidx < 2**(nbits-1); the spec table (S1-IF-ASD-PL-0007 5.2-1)
# has 4/6/11 rows for BAQ3/4/5, so thidx 6..7 (BAQ4) and 11..15 (BAQ5) raised IndexError. Use the table length as the bound
import s1isp.luts as _L, s1isp.udf as _U
from functools import lru_cache
@lru_cache
def _baq_lut(baqmode, thidx, dtype="float32"):
    baqmode = _L.EBaqMode(baqmode); nbits = baqmode.value; n = 2 ** (nbits - 1)
    lut = np.empty(2 ** nbits, dtype=np.float64); a = _L.SRM_LUT_A[baqmode]
    if thidx < len(a):
        lut[: n - 1] = np.arange(n - 1, dtype=np.float64); lut[n - 1] = a[thidx]
    else:
        lut[:n] = np.asarray(_L.BAQ_NRL_LUT[baqmode]) * _L.SIGMA_FACTORS_LUT[thidx]
    lut[n:] = -lut[:n]
    return lut.astype(dtype)
_L.get_baq_lut = _baq_lut; _U.get_baq_lut = _baq_lut

URL = os.environ["L0_URL"]
TOK = os.environ.get("EARTHDATA_TOKEN", "")
WORK = os.environ.get("WORK", "/tmp/l0")
os.makedirs(WORK, exist_ok=True)
t0 = time.time()
zp = os.path.join(WORK, "s.zip")
req = urllib.request.Request(URL, headers={"Authorization": "Bearer " + TOK, "User-Agent": "AXIOM-OSAP probe"})
with urllib.request.urlopen(req, timeout=600) as r, open(zp, "wb") as f:
    while True:
        b = r.read(8 << 20)
        if not b: break
        f.write(b)
print("download MB", round(os.path.getsize(zp) / 1e6), "s", round(time.time() - t0))
pol = os.environ.get("POL", "vv")
with zipfile.ZipFile(zp) as z:
    names = [n for n in z.namelist() if n.endswith(".dat") and ("-" + pol + "-") in n and not n.endswith("index.dat") and not n.endswith("annot.dat")]
    print("dat files", len(names))
    dat = z.extract(names[0], WORK)
os.remove(zp)
recs, offs, _ = decode_stream(dat, udf_decoding_mode=EUdfDecodingMode.NONE)
md = decoded_stream_to_dict(recs, enum_value=True)
print("packets", len(md), "keys sample", sorted(md[0].keys())[:60])
k_sig = next(k for k in md[0] if k.endswith("signal_type")); k_sw = next(k for k in md[0] if k.endswith("swath_number"))
k_ct = next(k for k in md[0] if k.endswith("coarse_time")); k_ft = next(k for k in md[0] if k.endswith("fine_time"))
k_pri = next(k for k in md[0] if k.endswith("pri")); k_swl = next(k for k in md[0] if k.endswith("swl"))
k_rank = next((k for k in md[0] if k.endswith("rank")), None)
REF = 37.53472224  # MHz, S1 reference frequency
t = np.array([m[k_ct] + (m[k_ft] + 0.5) / 65536 for m in md]); t -= t[0]
sig = np.array([m[k_sig] for m in md]); sw = np.array([m[k_sw] for m in md])
print("signal types", {int(s): int((sig == s).sum()) for s in np.unique(sig)}, "swaths", {int(s): int((sw == s).sum()) for s in np.unique(sw)})
print("pri us", sorted(set(round(m[k_pri] / REF, 2) for m in md[:5000]))[:6], "rank", sorted(set(m[k_rank] for m in md[:5000]))[:6] if k_rank else None)

def dec(i):
    r, _, _ = decode_stream(dat, bytes_offset=offs[i], maxcount=1, udf_decoding_mode=EUdfDecodingMode.DECODE)
    return np.asarray(r[0][2]).astype(np.complex64).ravel()

# noise packets: one passive look per burst; impulsiveness = top-0.1% power over median
noise = np.where(sig == 1)[0]
rows = []
for i in noise:
    x = dec(i); p = np.abs(x) ** 2
    if p.size < 100: continue
    rows.append((i, float(np.quantile(p, 0.999) / max(np.median(p), 1e-9)), float(np.mean(p))))
rows.sort(key=lambda r: -r[1])
med = np.median([r[1] for r in rows]) if rows else 0
print("noise packets decoded", len(rows), "impulsive ratio median", round(med, 1), "top 5", [round(r[1], 1) for r in rows[:5]])
# the most impulsive receive-only (noise) looks themselves: no scene, so a run of samples well over the look's median is an
# outside signal. Width and spacing of those runs, in microseconds (sample rate from the look's own length and SWL)
def runs(p, fs, k=20):
    hot = p > k * np.median(p)
    e = np.flatnonzero(np.diff(np.r_[0, hot.astype(int), 0])); st, en = e[0::2], e[1::2]
    # merge runs split by a sample or two (a pulse that dips), then keep runs of 3+ samples
    ms, me = [], []
    for a, b in zip(st, en):
        if ms and a - me[-1] <= 3: me[-1] = b
        else: ms.append(a); me.append(b)
    keep = [(a, b) for a, b in zip(ms, me) if b - a >= 3]
    return [round((b - a) / fs, 2) for a, b in keep], [round((y[0] - x[0]) / fs, 1) for x, y in zip(keep, keep[1:])]
for r in rows[:8]:
    i = r[0]; x = dec(i); p = np.abs(x) ** 2; fs = p.size / (md[i][k_swl] / REF)
    w, g = runs(p, fs)
    print("noise look ratio", round(r[1], 1), "swath", int(sw[i]), "samples", p.size, "fs per us", round(fs, 1), "pulses", len(w), "widths us", w[:12], "gaps us", g[:12])
for r in rows[len(rows) // 2: len(rows) // 2 + 3]:
    i = r[0]; x = dec(i); p = np.abs(x) ** 2; fs = p.size / (md[i][k_swl] / REF); w, g = runs(p, fs)
    print("typical look ratio", round(r[1], 1), "pulses", len(w), "widths us", w[:6])
# echo lines at the start of the bursts around the most impulsive noise packet (same swath, within 1.5 s): the receive-only
# rank echoes carry outside signals with little scene. Pulse = run of samples over 20x the line median
FS = {1: None}
out = {"lines": 0, "pulses": 0, "widths_us": [], "gaps_us": []}
if rows:
    i0 = rows[0][0]; s0 = sw[i0]
    sel = np.where((sig == 0) & (sw == s0) & (np.abs(t - t[i0]) < 1.5))[0][:400]
    for i in sel:
        x = dec(i); p = np.abs(x) ** 2
        if p.size < 100: continue
        fs = p.size / (md[i][k_swl] / REF)  # samples per microsecond (complex, after decimation; approx)
        hot = p > 20 * np.median(p)
        out["lines"] += 1
        if not hot.any(): continue
        e = np.flatnonzero(np.diff(np.r_[0, hot.astype(int), 0]))
        st, en = e[0::2], e[1::2]
        out["pulses"] += len(st)
        out["widths_us"] += [round((b - a) / fs, 2) for a, b in zip(st, en)][:20]
        out["gaps_us"] += [round(g / fs, 1) for g in np.diff(st)][:20]
def summ(a):
    a = np.array(a); return {"n": int(a.size)} if a.size == 0 else {"n": int(a.size), "p10": float(np.quantile(a, .1)), "median": float(np.median(a)), "p90": float(np.quantile(a, .9))}
print("echo lines near the most impulsive noise look:", out["lines"], "pulses", out["pulses"], "width us", summ(out["widths_us"]), "gap us", summ(out["gaps_us"]))
print("total s", round(time.time() - t0))
