# Test only (locked radar work): checks that the EARTHDATA_TOKEN secret opens NISAR (ASF) and SMAP (NSIDC) files, and what RFI
# fields each product carries, by reading only HDF5 metadata through HTTP range requests (never a whole file). Prints names,
# shapes, counts and byte totals; never a position, a granule name or the token. Run: EARTHDATA_TOKEN=... python3 tools/probe_lband.py
import json, os, sys, time, urllib.request
import fsspec, h5py, numpy as np

TOK = os.environ.get("EARTHDATA_TOKEN", "").strip()
if not TOK:
    print("EARTHDATA_TOKEN: not set"); sys.exit(1)
CMR = "https://cmr.earthdata.nasa.gov/search/granules.json"

def granules(cid, n):
    u = f"{CMR}?collection_concept_id={cid}&page_size={n}&sort_key=-start_date"
    with urllib.request.urlopen(urllib.request.Request(u, headers={"user-agent": "AXIOM-OSAP/1.0 probe"}), timeout=60) as r:
        j = json.load(r)
    out = []
    for e in j["feed"]["entry"]:
        h = [l["href"] for l in e.get("links", []) if l["href"].startswith("https://") and l["href"].endswith(".h5")]
        if h: out.append((h[0], float(e.get("granule_size") or 0)))
    return out

fs = fsspec.filesystem("https", client_kwargs={"headers": {"Authorization": "Bearer " + TOK}}, block_size=2**20)

def walk(f, want):
    hits = []
    def v(name, obj):
        if isinstance(obj, h5py.Dataset) and any(w in name.lower() for w in want): hits.append((name, obj.shape, str(obj.dtype)))
    f.visititems(v)
    return hits

def probe(label, cid, n, want, read):
    print(f"== {label}")
    try:
        gs = granules(cid, n)
    except Exception as e:
        print(f"  CMR search failed: {type(e).__name__}"); return
    print(f"  granules listed: {len(gs)}, sizes MB: {[round(s) for _, s in gs]}")
    for i, (url, size) in enumerate(gs):
        t0 = time.time()
        try:
            with fs.open(url, "rb", cache_type="blockcache") as fo, h5py.File(fo, "r") as f:
                hits = walk(f, want)
                if i == 0:
                    for name, shape, dt in hits[:40]: print(f"  field {name} {shape} {dt}")
                vals = read(f, hits)
            print(f"  granule {i + 1}: opened in {time.time() - t0:.1f} s, {len(hits)} RFI fields, {vals}")
        except Exception as e:
            msg = str(e).replace(TOK, "***")[:160]
            print(f"  granule {i + 1}: failed ({type(e).__name__}: {msg})")

def nisar_read(f, hits):
    out = []
    for name, shape, dt in hits:
        if name.endswith("rfiLikelihood"):
            a = np.array(f[name]).ravel().astype(float)
            ok = np.isfinite(a)
            tag = "/".join(name.split("/")[-3:-1])
            out.append(f"{tag} likelihood n={a.size} nan={int((~ok).sum())} max={float(a[ok].max()):.3f}" if ok.any() else f"{tag} likelihood all nan")
    return out or "no rfiLikelihood"

def smap_read(f, hits):
    out = []
    for name, shape, dt in hits:
        if "qual_flag" in name and len(shape) >= 1 and np.prod(shape) < 5e6:
            a = np.array(f[name]).ravel().astype(np.int64)
            bits = [int(((a >> b) & 1).sum()) for b in range(16)]
            out.append(f"{name.split('/')[-1]} n={a.size} bit counts {bits}")
    return out or "no qual flags read"

# second pass: across 12 recent frames, which carry the per-block RFI group, its signal ratios and frequency span, and the
# geolocation grid that would place a block on the ground (names and shapes only)
def nisar2():
    print("== NISAR RFI blocks across recent frames")
    gs = granules("C3622236985-ASF", 12)
    for i, (url, size) in enumerate(gs):
        mode = url.rsplit("/", 1)[-1].split("_")[10] if url.count("_") > 12 else "?"
        try:
            with fs.open(url, "rb", cache_type="blockcache") as fo, h5py.File(fo, "r") as f:
                base = "science/LSAR/RSLC/metadata"
                rfi = f.get(base + "/RFI")
                line = [f"frame {i + 1}: {mode} {round(size)} MB"]
                if rfi is None:
                    line.append("no RFI group")
                else:
                    for fq in rfi:
                        for pol in rfi[fq]:
                            for raw in rfi[fq][pol]:
                                g = rfi[fq][pol][raw]
                                isr = np.array(g["interferenceSignalRatio"]).astype(float); fr = np.array(g["frequency"]).astype(float)
                                hc = np.array(g["hitCount"]).astype(float)
                                ok = np.isfinite(isr)
                                q = np.nanpercentile(isr[ok], [50, 90, 99]) if ok.any() else [np.nan] * 3
                                line.append(f"{fq}/{pol} isr p50/p90/p99/max {q[0]:.3g}/{q[1]:.3g}/{q[2]:.3g}/{np.nanmax(isr):.3g} blocks>0.1 {int((isr > 0.1).sum())}/{isr.size} freq {fr.min()/1e6:.1f}-{fr.max()/1e6:.1f} MHz hit bins>0 {int((hc.sum(axis=(0, 1)) > 0).sum())}")
                if i == 0:
                    geo = f.get(base + "/geolocationGrid")
                    if geo is not None:
                        for k in geo: print(f"  geolocationGrid/{k} {getattr(geo[k], 'shape', 'group')}")
                    sw = f.get("science/LSAR/RSLC/swaths")
                    if sw is not None: print("  swaths:", list(sw.keys())[:10])
                print("  " + "; ".join(line))
        except Exception as e:
            print(f"  frame {i + 1}: failed ({type(e).__name__}: {str(e).replace(TOK, '***')[:120]})")

nisar2()
