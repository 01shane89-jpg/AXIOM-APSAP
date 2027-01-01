#!/usr/bin/env python3
"""Builds data/comms/fcc: antenna structures on the U.S. FCC's Antenna Structure Registration (ASR), for the Comms tab
(assets/osap-comms.js). Run by .github/workflows/refresh-comms-cells.yml, or by hand from the repo root:
  python3 tools/build_comms_fcc.py [out dir]      FCC_ZIP=file (use a copy already downloaded)

Source: the FCC's weekly public file (a U.S. Government work, no key). Record layout and status codes: FCC public notice
DA 00-46 (transition.fcc.gov/Bureaus/Wireless/Public_Notices/2000/da000046.txt). Only structures with status C (constructed) are
kept: granted but not reported built, dismantled, cancelled and terminated ones are left out.

The register is NOT a list of cell sites. It holds structures that must be registered, generally those over 200 feet (61 m) or near
an airport, and it does not say which antennas or networks are on one.

Left out on purpose: contact names, street addresses, phone numbers and e-mails. An owner is named only when it is clearly an
organization; one that is, or may be, a private person is stored as "" and the page says so.

  index.json   { v, source, licence, at, total, shard, types: [code], n: { quadkey: count } }
  <quadkey>.json (zoom-7 tile) { q, o: [owner], m: [[registration, lat, lon, height above ground (m) or null, type, owner, built]] }
"""
import io, json, math, os, re, shutil, sys, time, urllib.request, zipfile
from collections import Counter, defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from client_name import CLIENT  # noqa: E402

URL = "https://data.fcc.gov/download/pub/uls/complete/r_tower.zip"
OUT = sys.argv[1] if len(sys.argv) > 1 else "data/comms/fcc"
SHARD, MIN_ROWS, MAX_DROP = 7, 100_000, 0.8
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
# a word that only an organization's name carries; checked when the FCC record does not say what kind of owner it is
ORG = re.compile(r"\b(inc|incorporated|llc|l\.l\.c|llp|corp|corporation|co|company|companies|lp|l\.p|ltd|limited|county|city|state|town|township|village|borough|parish|"
                 r"towers?|communications?|telecommunications?|radio|broadcast\w*|wireless|telephone|telecom|electric|cooperative|co-op|partnership|partners|university|"
                 r"college|schools?|district|department|dept|authority|commission|railroad|railway|power|energy|church|ministries|foundation|association|network|"
                 r"cellular|media|television|board|police|sheriff|bank|pipeline|utilities|hospital|services?|systems?|enterprises?|properties|holdings?)\b", re.I)


def owner(a):
    """the owner's name from an EN record, or "" when it is or may be a private person"""
    kind, name = a[6].strip(), re.sub(r"\s+", " ", a[9]).strip()[:80]
    if not name or a[10].strip() or a[12].strip() or kind == "I":
        return ""
    # company, LLC, government, partnerships, consortium; a trust, "other" or blank kind can be one person
    return name if kind in ("C", "L", "G", "D", "E", "F", "O") or ORG.search(name) else ""


def degrees(d, m, s, side):
    v = float(d or 0) + float(m or 0) / 60 + float(s or 0) / 3600
    return -v if side in ("S", "W") else v


def iso(d):
    m = re.fullmatch(r"(\d\d)/(\d\d)/(\d{4})", d.strip())
    return f"{m[3]}-{m[1]}-{m[2]}" if m else ""


def tile(lat, lon, z):
    n, s = 1 << z, math.sin(math.radians(lat))
    return min(n - 1, int((lon + 180) / 360 * n)), min(n - 1, int((0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n))


def quadkey(x, y, z):
    return "".join(str((x >> i & 1) + 2 * (y >> i & 1)) for i in range(z - 1, -1, -1))


def download():
    if os.environ.get("FCC_ZIP"):
        with open(os.environ["FCC_ZIP"], "rb") as f:
            return f.read()
    err = None
    for k in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(URL, headers={"User-Agent": CLIENT}), timeout=120) as r:
                return r.read()
        except Exception as e:  # network trouble: try again, then stop the build
            err = e
            time.sleep(5 * (k + 1))
    raise SystemExit(f"could not read the FCC file: {err}")


def main():
    z = zipfile.ZipFile(io.BytesIO(download()))
    m = re.search(r"File Creation Date: \w+ (\w+) +(\d+) [\d:]+ \w+ (\d{4})", z.read("counts").decode("latin-1"))
    if not m:
        raise SystemExit("the FCC file does not say when it was made")
    at = f"{m[3]}-{MONTHS.index(m[1]) + 1:02d}-{int(m[2]):02d}"

    def records(name, width):
        for line in io.TextIOWrapper(z.open(name), encoding="latin-1", newline="\n"):
            a = line.rstrip("\r\n").split("|")
            if len(a) >= width and a[1] == "REG":  # a remark broken over two lines gives short scraps
                yield a

    # key (unique system identifier) -> record; field numbers are the FCC layout's, less one
    built = {a[4]: a for a in records("RA.dat", 33) if a[8] == "C"}
    where = {a[4]: (degrees(*a[6:10]), degrees(*a[11:15])) for a in records("CO.dat", 15) if a[5] == "T" and a[4] in built}
    own = {a[4]: owner(a) for a in records("EN.dat", 13) if a[5] == "O" and a[4] in built}

    shards, types, lost = defaultdict(list), Counter(a[32].strip() for a in built.values()), 0
    order = [t for t, _ in sorted(types.items(), key=lambda x: (-x[1], x[0]))]
    ti = {t: i for i, t in enumerate(order)}
    for k, a in built.items():
        p = where.get(k)
        if not p or not (abs(p[0]) <= 85 and abs(p[1]) <= 180) or p == (0, 0):
            lost += 1
            continue
        h = float(a[30] or 0)
        shards[quadkey(*tile(*p, SHARD), SHARD)].append([a[3], round(p[0], 5), round(p[1], 5), h if h > 0 else None, ti[a[32].strip()], own.get(k, ""), iso(a[12])])
    total = sum(map(len, shards.values()))
    try:
        with open(os.path.join(OUT, "index.json")) as f:
            old = json.load(f)
    except FileNotFoundError:
        old = None
    if total < MIN_ROWS or (old and total < old["total"] * MAX_DROP):
        raise SystemExit(f"FCC file of {at} gives {total} structures, last one {old and old['total']}: looks broken, kept the old copy")

    tmp = OUT.rstrip("/") + ".new"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    for q, rows in shards.items():
        names = sorted({r[5] for r in rows})
        oi = {n: i for i, n in enumerate(names)}
        rows.sort(key=lambda r: r[0])
        with open(os.path.join(tmp, q + ".json"), "w", encoding="utf-8") as f:
            json.dump({"q": q, "o": names, "m": [r[:5] + [oi[r[5]], r[6]] for r in rows]}, f, separators=(",", ":"), ensure_ascii=False)
    with open(os.path.join(tmp, "index.json"), "w") as f:
        json.dump({"v": 1, "source": "FCC Antenna Structure Registration", "licence": "U.S. Government work", "at": at, "total": total, "shard": SHARD,
                   "types": order, "n": {q: len(shards[q]) for q in sorted(shards)}}, f, separators=(",", ":"))
    shutil.rmtree(OUT, ignore_errors=True)
    os.replace(tmp, OUT)
    print(f"{total} constructed structures of {at} in {len(shards)} shards; {lost} without a usable place; owner not named on {sum(not own.get(k) for k in built)}")


if __name__ == "__main__":
    main()
