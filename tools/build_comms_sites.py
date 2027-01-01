#!/usr/bin/env python3
"""Government lists of mobile phone sites for the Comms tab (assets/osap-comms.js): which network has antennas where, and
which generations (2G to 5G), as each country's own regulator publishes it.

  fr  Arcep / ANFR, "Donnees sur les reseaux mobiles", data.gouv.fr. Weekly. Licence Ouverte 2.0 (credit the source).
      Rows "En service" and "Techniquement operationnel" only; "Projet approuve" is not built yet and is left out.
  pl  UKE radio permits for base stations, dane.gov.pl dataset 1075. Monthly. CC BY 4.0. The public 2G to 5G files only (no
      rail, power-grid or IoT networks), permits still in date. A permit says a station may transmit, not that it does.
  ch  OFCOM (BAKOM) mobile phone base stations, data.geo.admin.ch. Open use, commercial use allowed. Swisscom, Salt and
      Sunrise; indoor, tunnel and temporary stations are left out because they do not serve the ground around them.
  lu  Cadastre GSM, data.public.lu. CC0. Sites and operators; the list does not say which generation.

WHAT IS LEFT OUT ON PURPOSE (docs/LOCKED_FEATURES.md: tools for awareness, not targeting): antenna direction, frequency,
channel, transmit power, permit numbers and cell identifiers. Only place, height, network and generation are ever written.
Addresses are not kept either. tests/comms_sites.test.mjs fails if a file carries anything else.

  data/comms/sites/index.json      {"v":1, "shard":7, "countries": {"fr": {source, licence, url, at, total, note, ops:[names], permit?, n:{"<z7 quadkey>": sites}}}}
  data/comms/sites/<cc>/<z7 quadkey>.json   {"q": quadkey, "m": [[id, lat, lon, height in m or null, [op, gen, op, gen, ...]], ...]}
      op is an index into the country's ops; gen is a sum of 1 (2G), 2 (3G), 4 (4G), 8 (5G); 0 means the list does not say.

A country is written only when its whole list was read and holds at least MIN sites and 80% of the stored total, so a cut or
changed source keeps the last good copy and the run fails out loud.

Usage: python3 tools/build_comms_sites.py [cc ...]      SITES_OUT=dir   (standard library only)
"""
import csv
import io
import json
import math
import os
import re
import shutil
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from datetime import date, datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from client_name import CLIENT  # noqa: E402

OUT = os.environ.get("SITES_OUT", "data/comms/sites")
SHARD = 7
MAX_BYTES = 300_000_000
MIN = {"fr": 40000, "pl": 15000, "ch": 8000, "lu": 80}
G2, G3, G4, G5 = 1, 2, 4, 8


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": CLIENT})
    for wait in (5, 20, None):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                b = r.read(MAX_BYTES + 1)
            break
        except OSError:
            if wait is None:
                raise
            time.sleep(wait)
    if len(b) > MAX_BYTES:
        raise ValueError("answer too large: " + url)
    return b


def get_json(url):
    return json.loads(get(url).decode("utf-8"))


def member(z, name):
    if z.getinfo(name).file_size > MAX_BYTES * 2:
        raise ValueError("file too large in archive: " + name)
    return z.open(name)


class Sites:
    """Sites by key, each with the generations of every network on it."""

    def __init__(self):
        self.s = {}

    def add(self, key, lat, lon, h, op, gen):
        if not (-90 <= lat <= 90 and -180 <= lon <= 180) or (lat == 0 and lon == 0):
            return
        r = self.s.setdefault(key, [lat, lon, None, {}])
        if h and 0 < h < 1000 and not r[2]:
            r[2] = round(h)
        r[3][op] = r[3].get(op, 0) | gen


# ---------- France ----------
FR_OPS = {"BOUYGUES TELECOM": "Bouygues Telecom", "FREE MOBILE": "Free Mobile", "ORANGE": "Orange", "SFR": "SFR"}


def fr():
    d = get_json("https://www.data.gouv.fr/api/1/datasets/donnees-sur-les-reseaux-mobiles/")
    if d.get("license") != "lov2":
        raise ValueError("licence changed: " + str(d.get("license")))
    rs = [r for r in d["resources"] if re.search(r"observatoireod-\d{8}.*\.zip$", r["url"].rsplit("/", 1)[-1])]
    r = max(rs, key=lambda r: re.search(r"observatoireod-(\d{8})", r["url"]).group(1))
    at = re.search(r"observatoireod-(\d{8})", r["url"]).group(1)
    z = zipfile.ZipFile(io.BytesIO(get(r["url"])))
    name = next(n for n in z.namelist() if n.lower().endswith(".csv"))
    out = Sites()
    for x in csv.DictReader(io.TextIOWrapper(member(z, name), "utf-8"), delimiter=";"):
        if x["statut"] not in ("En service", "Techniquement opérationnel"):
            continue
        gen = {"2G": G2, "3G": G3, "4G": G4, "5G": G5}.get(x["generation"])
        if not gen:
            raise ValueError("unknown generation: " + x["generation"])
        la, lo = x["coordonnees"].split(",")
        op = x["adm_lb_nom"].strip()
        try:
            h = float(x["sup_nm_haut"].replace(",", "."))
        except ValueError:
            h = None
        out.add(x["sup_id"], float(la), float(lo), h, FR_OPS.get(op, op), gen)
    return out, f"{at[:4]}-{at[4:6]}-{at[6:]}"


# ---------- Poland ----------
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
PL_GEN = [(r"5G\d+", G5), (r"LTE(700|800|900|1800|2100|2600)", G4), (r"UMTS\d+", G3), (r"GSM(900|1800)", G2)]
PL_OPS = {"P4 sp. z o.o.": "Play", "Orange Polska S.A.": "Orange", "T-Mobile Polska S.A.": "T-Mobile", "Polkomtel sp. z o.o.": "Plus"}


def xlsx_rows(b):
    """Rows of the first sheet as {column letter: text}."""
    z = zipfile.ZipFile(io.BytesIO(b))
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in ET.parse(member(z, "xl/sharedStrings.xml")).getroot():
            shared.append("".join(t.text or "" for t in si.iter(NS + "t")))
    sheet = sorted(n for n in z.namelist() if re.match(r"xl/worksheets/sheet\d+\.xml$", n))[0]
    for _, el in ET.iterparse(member(z, sheet)):
        if el.tag != NS + "row":
            continue
        row = {}
        for c in el.iter(NS + "c"):
            v = c.find(NS + "v")
            t = c.get("t")
            if t == "inlineStr":
                s = "".join(x.text or "" for x in c.iter(NS + "t"))
            else:
                s = "" if v is None else v.text or ""
                if t == "s" and s:
                    s = shared[int(s)]
            row[re.match(r"[A-Z]+", c.get("r")).group(0)] = s.strip()
        yield row
        el.clear()


def dms(s):
    m = re.match(r"^\s*(\d+)\s*([NSEW])\s*(\d+)'\s*(\d+(?:[.,]\d+)?)", s)
    if not m:
        return None
    v = int(m.group(1)) + int(m.group(3)) / 60 + float(m.group(4).replace(",", ".")) / 3600
    return -v if m.group(2) in "SW" else v


def pl():
    base = "https://api.dane.gov.pl/1.4/datasets/1075"
    if get_json(base)["data"]["attributes"].get("license_name") != "CC BY 4.0":
        raise ValueError("licence changed")
    res = [r["attributes"] for r in get_json(base + "/resources?per_page=100")["data"]]
    r = max((a for a in res if a.get("data_date") and "GSM" in a["title"]), key=lambda a: a["data_date"])
    z = zipfile.ZipFile(io.BytesIO(get(r["download_url"])))
    out, used, at = Sites(), 0, None
    today = date.today()
    for n in sorted(z.namelist()):
        gen = next((g for p, g in PL_GEN if re.match(p + r"\b", n)), None)
        if not gen:
            continue
        used += 1
        at = (re.search(r"\d{4}-\d{2}-\d{2}", n) or [at])[0]
        rows = xlsx_rows(member(z, n).read())
        col = {v: k for k, v in next(rows).items()}
        need = [col[x] for x in ("Nazwa Operatora", "Data ważności", "Dł geogr stacji", "Szer geogr stacji")]
        for x in rows:
            op, until, lon, lat = (x.get(c, "") for c in need)
            if not op:
                continue
            if re.fullmatch(r"\d+(\.\d+)?", until) and date(1899, 12, 30) + timedelta(days=int(float(until))) < today:
                continue
            la, lo = dms(lat), dms(lon)
            # a few permits carry a mistyped coordinate that falls outside Poland
            if la is None or lo is None or not (48.9 < la < 55 and 14 < lo < 24.2):
                continue
            out.add(f"{la:.5f},{lo:.5f}", la, lo, None, PL_OPS.get(op, op), gen)
    if used < 12:
        raise ValueError(f"only {used} network files found")
    return out, at


# ---------- Switzerland ----------
def lv95(e, n):
    """Swiss LV95 to WGS84, swisstopo's published approximation (about a metre)."""
    y, x = (e - 2600000) / 1e6, (n - 1200000) / 1e6
    lon = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y ** 3
    lat = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.0140 * x ** 3
    return lat * 100 / 36, lon * 100 / 36


def ch():
    c = "https://data.geo.admin.ch/api/stac/v1/collections/ch.bakom.standorte-mobilfunkanlagen/items"
    it = get_json(c)["features"][0]
    a = next(v for k, v in it["assets"].items() if k.endswith("_2056.json"))
    out = Sites()
    for f in get_json(a["href"])["features"]:
        p = f["properties"]
        op = p["station"].split(" ")[0]
        if op not in ("Swisscom", "Salt", "Sunrise") or not p["typ_en"].startswith("Outdoor"):
            continue
        gen = sum({"2G": G2, "3G": G3, "4G": G4, "5G": G5}[g] for g in set(re.findall(r"[2-5]G", p["techno_en"])))
        e, n = f["geometry"]["coordinates"][:2]
        la, lo = lv95(e, n)
        out.add(f"{e:.0f},{n:.0f}", la, lo, None, op, gen)
    return out, it["properties"]["datetime"][:10]


# ---------- Luxembourg ----------
def luref(E, N):
    """LUREF (EPSG:2169, transverse Mercator on the International 1924 ellipsoid) to WGS84, about a metre."""
    a, f = 6378388.0, 1 / 297.0
    e2 = f * (2 - f)
    lat0, lon0 = math.radians(49 + 50 / 60), math.radians(6 + 10 / 60)

    def marc(p):
        return a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * p - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * math.sin(2 * p)
                    + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * math.sin(4 * p) - 35 * e2 ** 3 / 3072 * math.sin(6 * p))
    p, M = lat0, marc(lat0) + N - 100000
    for _ in range(12):
        p += (M - marc(p)) / a
    s, c, t = math.sin(p), math.cos(p), math.tan(p)
    ep2 = e2 / (1 - e2)
    n1, r1 = a / math.sqrt(1 - e2 * s * s), a * (1 - e2) / (1 - e2 * s * s) ** 1.5
    d, C, T = (E - 80000) / n1, ep2 * c * c, t * t
    lat = p - n1 * t / r1 * (d ** 2 / 2 - (5 + 3 * T + 10 * C - 4 * C * C - 9 * ep2) * d ** 4 / 24)
    lon = lon0 + (d - (1 + 2 * T + C) * d ** 3 / 6) / c
    # to WGS84: the seven-parameter shift registered for EPSG:2169 (position vector), height taken as 0
    s, c = math.sin(lat), math.cos(lat)
    n1 = a / math.sqrt(1 - e2 * s * s)
    X, Y, Z = n1 * c * math.cos(lon), n1 * c * math.sin(lon), n1 * (1 - e2) * s
    sec = math.pi / 180 / 3600
    rx, ry, rz, k = -0.33746 * sec, -3.09264 * sec, 2.53861 * sec, 1 + 0.4598e-6
    X, Y, Z = (-189.6806 + k * (X - rz * Y + ry * Z), 18.3463 + k * (rz * X + Y - rx * Z), -42.7695 + k * (-ry * X + rx * Y + Z))
    A, F = 6378137.0, 1 / 298.257223563
    E2 = F * (2 - F)
    q, la = math.hypot(X, Y), math.atan2(Z, math.hypot(X, Y) * (1 - E2))
    for _ in range(8):
        la = math.atan2(Z + E2 * A / math.sqrt(1 - E2 * math.sin(la) ** 2) * math.sin(la), q)
    return math.degrees(la), math.degrees(math.atan2(Y, X))


LU_OPS = {"POST": "POST Luxembourg", "TANGO": "Tango", "ORANGE": "Orange", "LUXEMBOURG": "Luxembourg Online"}


def lu():
    d = get_json("https://data.public.lu/api/1/datasets/authorisations-measurements-cadastre-gsm/")
    if d.get("license") != "cc-zero":
        raise ValueError("licence changed: " + str(d.get("license")))
    r = next(r for r in d["resources"] if r["url"].endswith("/geolist-gsmcoordprovider.csv"))
    out = Sites()
    for ln in get(r["url"]).decode("utf-8-sig").splitlines():
        m = re.match(r"^\s*(\d+(?:\.\d+)?),(\d+(?:\.\d+)?);(.+?)\s*$", ln)
        if not m:
            continue
        E, N = float(m.group(1)), float(m.group(2))
        la, lo = luref(E, N)
        op = LU_OPS.get(m.group(3).split()[0].upper(), m.group(3))
        out.add(f"{E:.0f},{N:.0f}", la, lo, None, op, 0)
    return out, r["last_modified"][:10]


SRC = {
    "fr": (fr, "Arcep and ANFR, France", "Licence Ouverte 2.0", "https://www.data.gouv.fr/datasets/donnees-sur-les-reseaux-mobiles", "Sites switched on or ready to be; approved but unbuilt sites are left out."),
    "pl": (pl, "UKE, Poland", "CC BY 4.0", "https://dane.gov.pl/pl/dataset/1075", "Radio permits: a permit says a station may transmit, not that it is on. Most sites of the Plus network are missing, because the list hardly names it."),
    "ch": (ch, "OFCOM, Switzerland", "Open use, source credited", "https://opendata.swiss/en/dataset/mobilfunkanlagen", "Outdoor stations of the three national networks; indoor and tunnel antennas are left out."),
    "lu": (lu, "Cadastre GSM, Luxembourg", "CC0 1.0", "https://data.public.lu/en/datasets/authorisations-measurements-cadastre-gsm/", "The list names the network but not 2G to 5G."),
}


def quadkey(lat, lon, z):
    n = 1 << z
    x = min(n - 1, max(0, int((lon + 180) / 360 * n)))
    s = math.sin(math.radians(max(-85.05, min(85.05, lat))))
    y = min(n - 1, max(0, int((0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n)))
    return "".join(str(((x >> i) & 1) + 2 * ((y >> i) & 1)) for i in range(z - 1, -1, -1))


def dump(x):
    return json.dumps(x, ensure_ascii=False, separators=(",", ":"))


def build(cc, idx):
    fn, source, licence, url, note = SRC[cc]
    sites, at = fn()
    total, had = len(sites.s), (idx["countries"].get(cc) or {}).get("total", 0)
    if total < max(MIN[cc], had * 0.8):
        raise ValueError(f"only {total} sites read, {had} stored: kept the stored copy")
    cnt = {}
    for r in sites.s.values():
        for op in r[3]:
            cnt[op] = cnt.get(op, 0) + 1
    ops = sorted(cnt, key=lambda o: (-cnt[o], o))
    oi = {o: i for i, o in enumerate(ops)}
    tiles = {}
    for r in sites.s.values():
        nets = [v for o in sorted(r[3], key=oi.get) for v in (oi[o], r[3][o])]
        tiles.setdefault(quadkey(r[0], r[1], SHARD), []).append([round(r[0], 5), round(r[1], 5), r[2], nets])
    d = os.path.join(OUT, cc)
    shutil.rmtree(d, ignore_errors=True)
    os.makedirs(d)
    for q, m in tiles.items():
        m.sort(key=lambda x: (x[0], x[1], x[3]))
        # the id only has to be unique and steady while the place is: OSAP's own, never the regulator's station number
        seen, rows = {}, []
        for x in m:
            k = f"{x[0]},{x[1]}"
            seen[k] = seen.get(k, 0) + 1
            rows.append([f"{cc}:{k}" + (f":{seen[k]}" if seen[k] > 1 else ""), *x])
        with open(os.path.join(d, q + ".json"), "w", encoding="utf-8") as f:
            f.write('{"q":"' + q + '","m":[\n' + ",\n".join(dump(x) for x in rows) + "\n]}\n")
    idx["countries"][cc] = {"source": source, "licence": licence, "url": url, "at": at, "total": total, "note": note, "ops": ops,
                            **({"permit": True} if cc == "pl" else {}),  # radio permits, not proof a station is on
                            "n": {q: len(tiles[q]) for q in sorted(tiles)}}
    print(f"{cc}: {total} sites of {at}, {len(tiles)} tiles; " + ", ".join(f"{o} {cnt[o]}" for o in ops))


def main():
    path = os.path.join(OUT, "index.json")
    os.makedirs(OUT, exist_ok=True)
    try:
        with open(path, encoding="utf-8") as f:
            idx = json.load(f)
    except FileNotFoundError:
        idx = {"v": 1, "shard": SHARD, "countries": {}}
    bad = []
    for cc in sys.argv[1:] or list(SRC):
        try:
            build(cc, idx)
        except Exception as e:  # one country's bad day must not stop the others
            bad.append(cc)
            print(f"{cc}: FAILED {type(e).__name__}: {str(e)[:300]}")
            continue
        with open(path, "w", encoding="utf-8") as f:
            f.write(dump(idx) + "\n")
    if bad:
        sys.exit("not refreshed: " + " ".join(bad))


if __name__ == "__main__":
    main()
