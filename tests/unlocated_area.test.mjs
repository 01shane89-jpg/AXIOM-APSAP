// Unlocated reports (Claim Trail issue 1, 2026-12-14): a report that names only a sea area or strait (a "weak" place in
// tools/conflict_extras/<id>-places.json, placed by tools/gazetteer.mjs siteMatcher with p "area") has no position. It must never
// become a point that pairing or strike zones use: not FIRMS heat (tools/sensor_lib.mjs), not the strike-zone circles
// (tools/front_zones.mjs), not the UCDP match (assets/osap-cf-match.js) or incident coding (assets/osap-cf-code.js).
// Usage: node tests/unlocated_area.test.mjs
import fs from "node:fs";
import { zonesFront, areaNames } from "../tools/front_zones.mjs";
import { eligible } from "../tools/sensor_lib.mjs";

let bad = 0;
const ok = (c, msg) => { if (!c) bad++; console.log((c ? "ok   " : "FAIL ") + msg); };

ok(areaNames("iran-war").has("Strait of Hormuz") && areaNames("iran-war").has("Bab el-Mandeb") && !areaNames("iran-war").has("Qeshm Island"), "the Iran war's areas are the two weak places only");
ok(areaNames("no-such-conflict").size === 0, "a conflict with no places file has no areas");

const now = Date.parse("2026-12-14T12:00:00Z"), fp = (c) => c.repeat(64);
const area = { n: "Strait of Hormuz", la: 26.57, lo: 56.25, p: "area", b: "area", r: 100 };
const items = [
  { kind: "drone", date: "2026-12-13T09:00", title: "IRGC drone hits tanker in the Strait of Hormuz", link: "https://example.org/1", fp: fp("1"), geo: area },
  { kind: "missile", date: "2026-12-13T10:00", title: "Missile strikes ship in the Strait of Hormuz", link: "https://example.org/2", fp: fp("2"), geo: area },
  { kind: "drone", date: "2026-12-13T11:00", title: "Drone strike on Bandar Abbas port", link: "https://example.org/3", fp: fp("3"), geo: { n: "Bandar Abbas", la: 27.18, lo: 56.27, p: "approx" } },
];
const c = { id: "iran-war", bounds: [[12.0, 32.0], [40.0, 64.0]] };
const fr = zonesFront(c, { id: "osap-zones", days: 14 }, items, "2026-12-14T12:00Z", now);
const zones = fr.areas.features.filter((f) => f.properties.ctl === "strike-zone");
ok(zones.length === 1 && zones[0].properties.n === 1 && /Bandar Abbas/.test(zones[0].properties.name), "strike zones: only the placed report makes a zone; the two unlocated strait reports do not");

// the same check with the hand-curated backfill: a record whose place or site is the strait is not a strike place either
const tmp = fs.mkdtempSync("/tmp/unloc-"), bfFile = tmp + "/bf.json";
fs.writeFileSync(bfFile, JSON.stringify([
  { t: "2026-12-12", place: "Strait of Hormuz", lat: 26.57, lon: 56.25, kind: "drone", title: "Drone attack on ship in Hormuz", source: "X", url: "https://example.org/b1" },
  { t: "2026-12-12", site: "Strait of Hormuz", lat: 26.57, lon: 56.25, kind: "missile", title: "Missile hits ship in Hormuz", source: "X", url: "https://example.org/b2" },
]));
const fr2 = zonesFront(c, { id: "osap-zones", days: 14, backfill: bfFile }, [], "2026-12-14T12:00Z", now);
ok(!fr2.areas.features.some((f) => f.properties.ctl === "strike-zone"), "strike zones: backfill records that name only the strait make no zone");

ok(!eligible(items[0]) && eligible(items[2]), "satellite heat: an unlocated report is never paired; a town pin still is");

// browser rules: the UCDP match radius and the coded place
const match = fs.readFileSync("assets/osap-cf-match.js", "utf8");
ok(/if \(rep\.geo && rep\.geo\.p === "area"\) return 0;/.test(match), "UCDP match: an unlocated report has no match radius");
const code = fs.readFileSync("assets/osap-cf-code.js", "utf8");
ok(/i\.geo\.la != null && i\.geo\.p !== "area"\) pl =/.test(code), "incident coding: an unlocated report codes no place");
const conflicts = fs.readFileSync("assets/osap-conflicts.js", "utf8");
ok(/var gs = all\.filter\(function \(g\) \{ return !area_\(g\.lead\.geo\); \}\)/.test(conflicts) && /W\.L\.circle\(\[a\.la, a\.lo\], \{ pane: "cfarea"/.test(conflicts),
  "conflict map: unlocated reports are drawn as a shaded area, never as report pins");
ok(/AREA_TXT/.test(conflicts) && /i\.geo\.p === "area" \? AREA_TXT/.test(conflicts), "conflict list: each unlocated report says it is unlocated");
const sites = fs.readFileSync("assets/osap-cf-sites.js", "utf8");
ok(/i\.geo\.p === "area" \|\| !inP\(i\.date\)/.test(sites), "strikes on military sites: an unlocated report is never counted at a site");
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
