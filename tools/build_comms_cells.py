#!/usr/bin/env python3
"""Builds data/comms/cells: where phones picked up each mobile network's cells, for "Coverage by network" on the Comms tab
(assets/osap-comms.js). Run by .github/workflows/refresh-comms-cells.yml, or by hand from the repo root:
  python3 tools/build_comms_cells.py [out dir]      CELLS_DIR=dir (use files already downloaded)  CELLS_FORCE=1 (rebuild anyway)

Source: OpenCelliD (opencellid.org), the community cell database, CC BY-SA 4.0. OpenCelliD's own downloads need an account key;
the monthly per-country copy at github.com/NorthveilSystems/treadstone-celldata does not. Its manifest gives a row count and a
SHA-256 for every file, and each file is checked against it before use.

A cell's place is OpenCelliD's estimate from where phones heard it. Places are rounded to 1/16 of a zoom-14 map tile (about
150 m at the equator, less towards the poles) and one network counts once per spot. Nothing about any phone or person is in the source.

  index.json   { v, source, via, licence, at (day the copy was made), from (day of its oldest reading), cells, spots, z, shard, sub,
                 nets: { "mcc-mnc": spots in the world }, n: { quadkey: spots } }
  <quadkey>.json (zoom-7 tile) { q, c: { "mcc-mnc": [first index, then differences] } }, index = row * side + column, side = 2^(z-shard) * sub
"""
import csv, gzip, hashlib, json, math, os, shutil, sys, time, urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from client_name import CLIENT  # noqa: E402

SRC = "https://github.com/NorthveilSystems/treadstone-celldata/releases/latest/download/"
OUT = sys.argv[1] if len(sys.argv) > 1 else "data/comms/cells"
DIR = os.environ.get("CELLS_DIR")
Z, SHARD, SUB = 14, 7, 16
SIDE = (1 << (Z - SHARD)) * SUB
MIN_ROWS, MAX_DROP = 3_000_000, 0.7  # a copy this small, or this much smaller than the last one, is a broken copy


def get(name):
    if DIR:
        with open(os.path.join(DIR, name), "rb") as f:
            return f.read()
    err = None
    for k in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(SRC + name, headers={"User-Agent": CLIENT}), timeout=90) as r:
                return r.read()
        except Exception as e:  # network trouble: try again, then stop the build
            err = e
            time.sleep(3 * (k + 1))
    raise SystemExit(f"could not read {name}: {err}")


def quadkey(x, y, z):
    return "".join(str((x >> i & 1) + 2 * (y >> i & 1)) for i in range(z - 1, -1, -1))


def spot(lat, lon):
    """(shard x, shard y, index inside the shard) of a place, or None off the map or at 0,0 (no position)"""
    if not (abs(lat) <= 85 and abs(lon) <= 180) or (lat == 0 and lon == 0):
        return None
    s, n = math.sin(math.radians(lat)), (1 << Z) * SUB
    x = min(n - 1, int((lon + 180) / 360 * n))
    y = min(n - 1, int((0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n))
    return x // SIDE, y // SIDE, (y % SIDE) * SIDE + x % SIDE


def main():
    man = json.loads(get("manifest.json"))
    at, total = man["generatedAt"][:10], sum(f["rows"] for f in man["files"])
    try:
        with open(os.path.join(OUT, "index.json")) as f:
            old = json.load(f)
    except FileNotFoundError:
        old = None
    if old and old["at"] == at and not os.environ.get("CELLS_FORCE"):
        print("up to date:", at)
        return
    if total < MIN_ROWS or (old and total < old["cells"] * MAX_DROP):
        raise SystemExit(f"copy of {at} holds {total} cells, last one {old and old['cells']}: looks broken, kept the old copy")

    def fetch(f):
        b = get(os.path.basename(f["file"]))
        if hashlib.sha256(b).hexdigest() != f["sha256"]:
            raise SystemExit(f["file"] + ": checksum does not match the manifest")
        return f, b

    shards, rows, first = defaultdict(lambda: defaultdict(set)), 0, None
    with ThreadPoolExecutor(8) as ex:
        for f, b in ex.map(fetch, man["files"]):
            got = 0
            # radio, mcc, net, area, cell, unit, lon, lat, range, samples, changeable, created, updated, averageSignal
            for r in csv.reader(gzip.decompress(b).decode("utf-8").splitlines()):
                got += 1
                p = spot(float(r[7]), float(r[6]))
                if not p:
                    continue
                first = min(first or int(r[12]), int(r[12]))
                shards[p[:2]][f"{int(r[1])}-{int(r[2])}"].add(p[2])
            if got != f["rows"]:
                raise SystemExit(f"{f['file']}: {got} rows, manifest says {f['rows']}")
            rows += got

    tmp = OUT.rstrip("/") + ".new"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    n, nets = {}, Counter()
    for (x, y), by in sorted(shards.items()):
        q, c = quadkey(x, y, SHARD), {}
        for net in sorted(by, key=lambda k: tuple(map(int, k.split("-")))):
            v = sorted(by[net])
            nets[net] += len(v)
            c[net] = [v[0]] + [b - a for a, b in zip(v, v[1:])]
        n[q] = sum(map(len, c.values()))
        with open(os.path.join(tmp, q + ".json"), "w") as f:
            json.dump({"q": q, "c": c}, f, separators=(",", ":"))
    with open(os.path.join(tmp, "index.json"), "w") as f:
        json.dump({"v": 1, "source": "OpenCelliD (opencellid.org)", "via": "github.com/NorthveilSystems/treadstone-celldata", "licence": "CC BY-SA 4.0",
                   "at": at, "from": time.strftime("%Y-%m-%d", time.gmtime(first)), "cells": rows, "spots": sum(n.values()),
                   "z": Z, "shard": SHARD, "sub": SUB, "nets": dict(sorted(nets.items())), "n": dict(sorted(n.items()))}, f, separators=(",", ":"))
    shutil.rmtree(OUT, ignore_errors=True)
    os.replace(tmp, OUT)
    print(f"{rows} cells of {at} -> {sum(n.values())} spots in {len(n)} shards")


if __name__ == "__main__":
    main()
