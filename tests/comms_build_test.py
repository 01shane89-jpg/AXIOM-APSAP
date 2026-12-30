"""The builders behind data/comms/cells and data/comms/fcc (tools/build_comms_cells.py, tools/build_comms_fcc.py) on small made-up
files: what is kept and left out, and that a damaged copy never replaces the stored one. Run: python3 tests/comms_build_test.py"""
import gzip, hashlib, json, os, sys, tempfile, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
import build_comms_cells as C  # noqa: E402
import build_comms_fcc as F  # noqa: E402

fails = 0


def ok(c, m):
    global fails
    print(("PASS " if c else "FAIL ") + m)
    fails += not c


def fails_with(mod, *a):
    try:
        mod.main(*a)
    except SystemExit as e:
        return str(e)
    return ""


# ---------- owners ----------
def en(kind, name, first="", last=""):
    a = [""] * 13
    a[6], a[9], a[10], a[12] = kind, name, first, last
    return F.owner(a)


ok(en("L", "STC Five LLC") == "STC Five LLC" and en("", "Lamar County Sheriff") == "Lamar County Sheriff", "organizations are named")
ok(en("I", "Smith, John") == "" and en("", "John Q Smith") == "" and en("T", "Jane Doe Trust") == "" and en("C", "", "John", "Smith") == "" and en("C", "Acme Inc", "John", "Smith") == "",
   "a private person, or an owner who may be one, is never named")
ok(F.iso("07/25/1996") == "1996-07-25" and F.iso("") == "" and abs(F.degrees("77", "52", ".0", "W") + 77.866667) < 1e-5, "dates and coordinates read")

with tempfile.TemporaryDirectory() as d:
    # ---------- FCC ----------
    def ra(reg, key, status):
        a = [""] * 33
        a[0], a[1], a[3], a[4], a[8], a[12], a[17], a[19], a[23], a[30], a[32] = "RA", "REG", reg, key, status, "07/25/1996", "Bridget", "Carter", "1 Main St", "34.7", "POLE"
        return "|".join(a)

    co = lambda reg, key, t, lat: "|".join(["CO", "REG", "", reg, key, t, str(lat), "0", "0.0", "N", "", "90", "0", "0.0", "W", "", "", ""])
    rows = [("1000001", "1", "C"), ("1000002", "2", "G"), ("1000003", "3", "I"), ("1000004", "4", "T"), ("1000005", "5", "A")]
    zp = os.path.join(d, "t.zip")
    with zipfile.ZipFile(zp, "w") as z:
        z.writestr("counts", "File Creation Date: Sun Dec 27 07:29:37 EST 2026\n")
        z.writestr("RA.dat", "\n".join(ra(*r) for r in rows) + "\nbroken remark\n")
        z.writestr("CO.dat", "\n".join([co(r[0], r[1], "T", 40) for r in rows] + [co("1000001", "1", "A", 10)]))
        z.writestr("EN.dat", "\n".join("|".join(["EN", "REG", "", r[0], r[1], "O", "L", "", "L1", "Acme Towers LLC", "", "", "", "", "5551234", "", "a@b.com"]) for r in rows))
    os.environ["FCC_ZIP"] = zp
    F.OUT = os.path.join(d, "fcc")
    ok("looks broken" in fails_with(F) and not os.path.exists(F.OUT), "FCC: a file with almost nothing in it is refused")
    F.MIN_ROWS = 1
    F.main()
    ix = json.load(open(os.path.join(F.OUT, "index.json")))
    sh = open(os.path.join(F.OUT, next(iter(ix["n"])) + ".json")).read()
    ok(ix["total"] == 1 and ix["at"] == "2026-12-27" and json.loads(sh)["m"] == [["1000001", 40.0, -90.0, 34.7, 0, 0, "1996-07-25"]], "FCC: only the constructed structure is kept, at the tower's place, not the array's")
    ok(not any(x in sh for x in ("Bridget", "Carter", "Main St", "5551234", "a@b.com")), "FCC: contact names, address, phone and e-mail are left out")

    # ---------- cells ----------
    src, C.OUT = os.path.join(d, "src"), os.path.join(d, "cells")
    os.mkdir(src)

    def copy(at, lines, sha=None, rows=None):
        b = gzip.compress("\n".join(lines).encode())
        open(os.path.join(src, "520.csv.gz"), "wb").write(b)
        json.dump({"generatedAt": at + "T00:00:00Z", "files": [{"mcc": 520, "file": "520.csv.gz", "rows": rows or len(lines), "bytes": len(b), "sha256": sha or hashlib.sha256(b).hexdigest()}]}, open(os.path.join(src, "manifest.json"), "w"))

    cell = lambda net, lon, lat, up=1780000000: f"LTE,520,{net},1,1,-1,{lon},{lat},1000,1,1,1700000000,{up},0"
    C.DIR = src
    good = [cell(3, 100.5018, 13.7563), cell(3, 100.5018, 13.7563), cell(5, 100.5018, 13.7563), cell(3, 0, 0)]
    copy("2026-12-03", good)
    ok("looks broken" in fails_with(C), "cells: a copy with almost nothing in it is refused")
    C.MIN_ROWS = 1
    C.main()
    ix = json.load(open(os.path.join(C.OUT, "index.json")))
    q = next(iter(ix["n"]))
    c = json.load(open(os.path.join(C.OUT, q + ".json")))["c"]
    ok(ix["cells"] == 4 and ix["spots"] == 2 and sorted(c) == ["520-3", "520-5"] and len(c["520-3"]) == 1, "cells: repeats at one spot count once per network, and a cell with no place is left out")
    before = open(os.path.join(C.OUT, "index.json")).read()
    copy("2027-01-03", good, sha="0" * 64)
    ok("checksum" in fails_with(C), "cells: a file that does not match its checksum stops the build")
    copy("2027-01-03", good, rows=5)
    ok("manifest says 5" in fails_with(C), "cells: a file with rows missing stops the build")
    copy("2027-01-03", good[:1])
    ok("looks broken" in fails_with(C), "cells: a copy much smaller than the last one stops the build")
    ok(open(os.path.join(C.OUT, "index.json")).read() == before, "cells: the stored copy is untouched after all three")

print(f"{fails} failed" if fails else "all passed")
sys.exit(1 if fails else 0)
