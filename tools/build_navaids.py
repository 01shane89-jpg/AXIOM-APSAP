# DME and TACAN aviation beacons (rules "bcn-v1"), the answer key and labels for possible L-band emitters (roadmap S1).
# Source: OurAirports navaids.csv (https://ourairports.com/data/, released to the public domain). Kept: every beacon with a
# distance-measuring transmitter (DME, TACAN, VORTAC, VOR-DME, NDB-DME), at the DME's own position where one is given. Ground
# DME/TACAN transponders reply on 962-1213 MHz, just below NISAR's 1215-1300 MHz: a strong one near a NISAR site is a possible
# source worth naming, not an identification. Public aeronautical data; not locked (it says nothing OSAP measured).
#   python3 tools/build_navaids.py            -> data/radars/navaids-dme.json
import csv, io, json, os, sys, time, urllib.request
URL = "https://davidmegginson.github.io/ourairports-data/navaids.csv"
KEEP = {"DME", "TACAN", "VORTAC", "VOR-DME", "NDB-DME"}
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "radars", "navaids-dme.json")
def reply_mhz(ch):
    """the ground transponder's reply frequency from its DME/TACAN channel (ICAO Annex 10): X 1-63 = 962-1024, X 64-126 = 1151-1213,
    Y 1-63 = 1088-1150, Y 64-126 = 1025-1087 MHz"""
    ch = (ch or "").strip().upper()
    if len(ch) < 2 or ch[-1] not in "XY" or not ch[:-1].isdigit(): return None
    n = int(ch[:-1])
    if not 1 <= n <= 126: return None
    if ch[-1] == "X": return 961 + n if n <= 63 else 1087 + n
    return 1087 + n if n <= 63 else 961 + n
def main():
    raw = urllib.request.urlopen(urllib.request.Request(URL, headers={"user-agent": "AXIOM-OSAP/1.0 (navaid reference list)"}), timeout=60).read().decode("utf-8")
    rows = []
    for r in csv.DictReader(io.StringIO(raw)):
        if r["type"] not in KEEP: continue
        try:
            la = float(r["dme_latitude_deg"] or r["latitude_deg"]); lo = float(r["dme_longitude_deg"] or r["longitude_deg"])
        except ValueError: continue
        mhz = reply_mhz(r["dme_channel"])
        rows.append([round(la, 4), round(lo, 4), r["ident"][:6], r["type"], r["dme_channel"][:5], r["iso_country"][:2], mhz])
    rows.sort(key=lambda x: (x[5], x[2]))
    body = {"schema": "osap-navaids/1", "rules": "bcn-v1", "built": time.strftime("%Y-%m-%d", time.gmtime()), "src": {"name": "OurAirports navaids", "url": "https://ourairports.com/data/", "lic": "Public domain"},
            "cols": ["la", "lo", "ident", "type", "channel", "cc", "mhz"], "n": len(rows), "rows": rows}
    with open(OUT, "w") as fh: json.dump(body, fh, separators=(",", ":"))
    print("navaids", len(rows), "kept of types", sorted(KEEP))
if __name__ == "__main__": main()
