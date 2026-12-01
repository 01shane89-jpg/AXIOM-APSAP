// Accuracy check for the possible radar emitters layer (tools/rfi_lib.mjs): how close the published sites come to radars whose
// place and frequency are known. Not part of the build; run by hand after a rule change, with Node 20+ from the repo root:
//   node tools/rfi_check_known.mjs RFI_JSON [RADARS_JSON]
// RFI_JSON is a published rfi.json (branch live-rfi). RADARS_JSON is the EUMETNET OPERA radar list (an array of
// { location, country, band, status, frequency (GHz), latitude, longitude }); it is fetched from OPERA when not given and is
// not stored in the repo. Only active C-band radars are scored.
// For each frequency group it prints how many radars have a site within 30 and 60 km, and the same count for the radars moved
// 250 km east and west (a chance baseline: what the site density alone gives). A group well above its baseline is heard.
// It then prints the same scorecard the refresh publishes (rfi.json acc) from the WMO list in data/radars/wrd.json (tools/rfi_refs.mjs).
import fs from "node:fs";
import { loadRefs, loadAirfields, scoreRefs } from "./rfi_refs.mjs";

const OPERA = "https://eumetnet.eu/wp-content/themes/aeron-child/observations-programme/current-activities/opera/database/OPERA_Database/OPERA_RADARS_DB.json";
const [RFI, REF] = process.argv.slice(2);
if (!RFI) { console.error("usage: node tools/rfi_check_known.mjs RFI_JSON [RADARS_JSON]"); process.exit(2); }
const rfi = JSON.parse(fs.readFileSync(RFI, "utf8"));
const ref = REF ? JSON.parse(fs.readFileSync(REF, "utf8")) : await (await fetch(OPERA, { signal: AbortSignal.timeout(60000) })).json();
if (!rfi || !Array.isArray(rfi.sites) || !Array.isArray(ref)) { console.error("unreadable input"); process.exit(1); }

function km(a, b, c, d) {
  const r = Math.PI / 180, x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, x)));
}
// a triangulated site (fix-v1) is scored at its fix
const sites = rfi.sites.map((s) => (s.fix && isFinite(s.fix.la) ? { ...s, la: s.fix.la, lo: s.fix.lo } : s)).filter((s) => isFinite(s.la) && isFinite(s.lo));
const near = (la, lo) => sites.reduce((b, s) => Math.min(b, km(la, lo, s.la, s.lo)), Infinity);
const shift = (la, lo, dkm) => [la, lo + dkm / (111.32 * Math.cos((la * Math.PI) / 180))];
const radars = ref.filter((r) => r && r.band === "C" && String(r.status) === "1" && isFinite(+r.latitude) && isFinite(+r.longitude) && +r.frequency > 0)
  .map((r) => ({ name: r.location + " (" + r.country + ")", f: +r.frequency, la: +r.latitude, lo: +r.longitude }));
for (const r of radars) {
  r.d = near(r.la, r.lo);
  r.base = [250, -250].map((k) => near(...shift(r.la, r.lo, k)));
}
const GROUPS = [["5.43 GHz or below (inside the slice)", 0, 5.4335], ["5.44 to 5.55 GHz", 5.4335, 5.55], ["5.55 GHz and above", 5.55, 99]];
console.log(`rfi ${rfi.rules} built ${rfi.built}: ${sites.length} sites; ${radars.length} active C-band radars with a frequency`);
for (const [label, a, b] of GROUPS) {
  const g = radars.filter((r) => r.f >= a && r.f < b);
  if (!g.length) continue;
  const c = (k) => g.filter((r) => r.d <= k).length, cb = (k) => g.reduce((n, r) => n + r.base.filter((x) => x <= k).length, 0) / 2;
  console.log(`${label}: ${g.length} radars; site within 30 km ${c(30)} (chance ${cb(30).toFixed(1)}), within 60 km ${c(60)} (chance ${cb(60).toFixed(1)})`);
  if (g.length <= 12) for (const r of g.sort((x, y) => x.f - y.f)) console.log(`  ${r.f.toFixed(3)} GHz ${r.name}: nearest site ${isFinite(r.d) ? Math.round(r.d) + " km" : "none"}`);
}
try { console.log("WMO list and airfields (rfi.json acc): " + JSON.stringify(scoreRefs(rfi.sites, loadRefs(), loadAirfields()))); } catch (e) { console.log("answer key not read: " + e.message); }
