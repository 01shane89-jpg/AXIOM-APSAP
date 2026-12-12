// Answer key for the possible radar emitters layer (tools/rfi_refs.mjs). Run from the repo root: node tests/rfi_refs.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { REFS_SCHEMA, HEAR, NEAR_KM, AF_KM, hear, km, buildRefs, loadRefs, loadAirfields, knownNear, scoreRefs } from "../tools/rfi_refs.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

// the hearing slice
ok(hear(5430) === "in" && hear(5433) === "in" && hear(5373) === "in" && hear(5437) === "in", "5430 and 5433 MHz (heard in the Dec 2026 check) are inside the slice");
ok(hear(5450) === "edge" && hear(5468) === "edge" && hear(5365) === "out" && hear(5625) === "out" && hear(2800) === "out", "5450-5468 at the edge; Japan's 5365, the usual 5625 and S band outside");
ok(hear(null) === "unknown" && hear(0) === "unknown" && hear(NaN) === "unknown", "no published frequency: unknown, never counted as heard");

// building from WRD rows: contact names are never copied; a blank frequency is filled only from the named list
const row = (o) => ({ RADAR_NAME: "R", ALPHA2: "CH", RADAR_LAT: "46.5", RADAR_LON: "7.5", FREQUENCY: "5625", BAND: "C", STATUS_NAME: "Operational", PRF_MIN: "600", PRF_MAX: "1500", PULSE_WIDTH_1: "0.50",
  OWNER_SHORT_NAME: "MCH", PERSONAL_NAME: "Petra", PERSONAL_SURNAME: "Secret", ...o });
const b = buildRefs({ data: [row({}), row({ RADAR_NAME: "La Dôle", FREQUENCY: null }), row({ RADAR_NAME: "Blank", FREQUENCY: "" }), row({ RADAR_LAT: "x" }), row({ RADAR_LAT: "0", RADAR_LON: "0" })] }, "2026-11-30");
ok(b.schema === REFS_SCHEMA && b.radars.length === 3 && b.src.lic === "CC BY-SA 4.0" && /WMO/.test(b.src.credit), "rows without a usable place are dropped; source, licence and WMO credit kept");
ok(!/Petra|Secret/.test(JSON.stringify(b)), "contact names in WRD records are never copied");
const ld = b.radars.find((r) => r[0] === "La Dôle"), bl = b.radars.find((r) => r[0] === "Blank");
ok(ld[4] === 5430 && /MeteoSwiss/.test(ld[11]) && bl[4] === null, "La Dôle's blank frequency is filled from the operator (source noted); other blanks stay blank");
ok(buildRefs(null, "x").radars.length === 0 && buildRefs({ data: "nope" }, "x").radars.length === 0, "unreadable input: empty list, no throw");

// the committed list
const R = loadRefs();
ok(R.radars.length > 1000 && R.src.lic === "CC BY-SA 4.0" && R.radars.every((r) => isFinite(r.la) && isFinite(r.lo) && Math.abs(r.la) <= 90 && Math.abs(r.lo) <= 180), "data/radars/wrd.json: " + R.radars.length + " radars, all placed");
const ins = R.radars.filter((r) => r.h === "in").map((r) => r.n).sort();
ok(ins.join("|") === "Asunción|La Dôle|Weissfluhgipfel", "radars Sentinel-1 can hear: " + ins.join(", "));
ok(!/PERSONAL|NOVAK/i.test(fs.readFileSync("data/radars/wrd.json", "utf8")), "no contact fields in the committed file");

// known near each site: a fix wins over the strip crossing; closed radars are left out; at most 3, nearest first
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "af-"));
fs.mkdirSync(path.join(dir, "ch")); fs.mkdirSync(path.join(dir, "xx"));
fs.writeFileSync(path.join(dir, "ch", "af.json"), JSON.stringify({ items: [
  { t: "L", nm: "Geneva International Airport", la: 46.2381, lo: 6.109, x: { icao: "LSGG" } },
  { t: "S", nm: "Small strip", la: 46.40, lo: 6.10, x: {} },
  { t: "S", nm: "Payerne Air Base", la: 46.84, lo: 6.91, x: { icao: "LSMP", military: true } },
  { t: "H", nm: "Heliport", la: 46.42, lo: 6.10, x: { military: true } },
  { t: "S", nm: "Hilltop Air Force Base", la: 46.60, lo: 6.50, x: {} }] }));
fs.writeFileSync(path.join(dir, "xx", "af.json"), "not json");
const AF = loadAirfields(dir);
ok(AF.length === 3 && AF.find((a) => a.icao === "LSMP").mil && AF.find((a) => a.icao === "LSGG").t === "L" && !AF.find((a) => a.icao === "LSGG").mil, "airfields: large/medium and military kept, small strips and heliports dropped, a broken file skipped");
ok(AF.some((a) => a.n === "Hilltop Air Force Base" && a.mil), "an airfield named as military (Air Force Base) counts as military though OurAirports does not mark it");
ok(loadAirfields(path.join(dir, "missing")).length === 0, "no airfield layer: empty, no throw");
const refs = { src: R.src, fetched: R.fetched, radars: [
  { n: "La Dôle", cc: "CH", la: 46.4258, lo: 6.0997, f: 5430, st: "op", h: "in" },
  { n: "Closed one", cc: "CH", la: 46.43, lo: 6.10, f: 5430, st: "cl", h: "in" },
  { n: "Far", cc: "CH", la: 46.9, lo: 6.1, f: 5625, st: "op", h: "out" },
  { n: "A", cc: "FR", la: 46.5, lo: 6.2, f: 5625, st: "op", h: "out" }, { n: "B", cc: "FR", la: 46.55, lo: 6.2, f: null, st: "op", h: "unknown" },
  { n: "C", cc: "FR", la: 46.6, lo: 6.2, f: 5600, st: "op", h: "out" }] };
const s1 = { id: "a", la: 46.6, lo: 6.6, fix: { la: 46.43, lo: 6.11, a: 8, b: 4 } }, s2 = { id: "b", la: 10, lo: 100 }, s3 = { id: "c", la: 46.9, lo: 6.1, kr: [["stale"]], ka: ["stale"] };
const n = knownNear([s1, s2, s3], refs, AF);
ok(s1.kr[0][0] === "La Dôle" && s1.kr[0][2] === 1 && s1.kr[0][4] === "in" && s1.kr.length === 3 && !s1.kr.some((r) => r[0] === "Closed one"), "site placed at its fix: La Dôle 1 km first, closed radar left out, 3 at most: " + JSON.stringify(s1.kr));
ok(s1.kr.every((r, i) => i === 0 || r[2] >= s1.kr[i - 1][2]) && s1.kr.every((r) => r[2] <= NEAR_KM), "nearest first, all within " + NEAR_KM + " km");
ok(s1.ka && s1.ka[1] === "LSGG" && s1.ka[2] <= AF_KM && s1.ka[3] === "L" && s1.ka[4] === 0, "nearest big airfield within " + AF_KM + " km: " + JSON.stringify(s1.ka));
ok(!s2.kr && !s2.ka && n === 2 && s3.kr[0][0] === "Far" && !s3.ka, "nothing near: no fields (stale ones cleared); count of sites with context");

// scorecard
const sc = scoreRefs([s1, s2], refs, AF);
ok(sc.km === 30 && sc.hear[0] === HEAR[0] && sc.groups.in.n === 1 && sc.groups.in.hit === 1 && sc.groups.in.radars[0][3] === 1, "in-band radar with a site 1 km away: a hit, distance reported");
ok(sc.groups.out.n === 3 && sc.groups.out.hit === 2 && typeof sc.groups.out.chance === "number" && sc.groups.unknown.n === 1, "out-of-band radars counted with a chance baseline; closed ones not scored");
ok(sc.airfields && sc.airfields.large.n === 1 && sc.airfields.large.hit === 1 && sc.airfields.military.n === 2, "airfield groups scored too (the one marked military and the one named so)");
ok(scoreRefs([], refs).groups.in.hit === 0 && scoreRefs([], refs).airfields === undefined, "no sites: no hits, no airfield block without airfields");
fs.rmSync(dir, { recursive: true, force: true });
ok(km(46.4258, 6.0997, 46.4258, 6.0997) === 0, "distance sanity");

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
