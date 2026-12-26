// PROBE (branch claude/radar-key171, not for main): today's detector against the fixed radar stations on Wikidata (CC0), as an
// answer key. Counts only in the log, never a name or position. Stations inside an active war zone (tools/warzones.json) are left
// out. A station "has a site" when a published site (its fix where it has one) lies within HIT_KM; chance = the same station moved
// 250 km east and west. Split by band and grade.
import fs from "node:fs";
import { zoneAt } from "./rfi_warzone.mjs";
import { HIT_KM, CHANCE_KM } from "./rfi_refs.mjs";
const [, , RFI, NIS, TAFL] = process.argv;
const rfi = JSON.parse(fs.readFileSync(RFI, "utf8")), nis = JSON.parse(fs.readFileSync(NIS, "utf8"));
const km = (a, b, c, d) => { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(Math.min(1, x))); };
const Q = `SELECT ?item ?lab ?lat ?lon ?prec WHERE { ?item wdt:P31/wdt:P279* wd:Q89578131 ; p:P625 ?st . ?st psv:P625 ?v . ?v wikibase:geoLatitude ?lat ; wikibase:geoLongitude ?lon . OPTIONAL { ?v wikibase:geoPrecision ?prec } OPTIONAL { ?item rdfs:label ?lab FILTER(lang(?lab)="en") } }`;
const r = await fetch("https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(Q), { headers: { "user-agent": "AXIOM-OSAP-probe/1.0 (answer-key count)", accept: "application/sparql-results+json" } });
const rows = (await r.json()).results.bindings;
const seen = new Map();
for (const b of rows) {
  const id = b.item.value, lab = (b.lab && b.lab.value) || "", la = +b.lat.value, lo = +b.lon.value, pr = b.prec ? +b.prec.value : 1;
  if (/weather|meteo|wetter|doppler radar/i.test(lab) || !(pr <= 0.0025) || seen.has(id)) continue;
  seen.set(id, { la, lo });
}
const all = [...seen.values()], st = all.filter((s) => !zoneAt(s.la, s.lo, false));
console.log(`key: ${rows.length} rows, ${all.length} stations after weather/precision filter, ${st.length} outside war zones`);
const pos = (s) => (s.fix && isFinite(s.fix.la) ? s.fix : s);
const C = (rfi.sites || []).map((s) => ({ ...pos(s), g: (s.cf && s.cf.g) || "?" })).filter((p) => isFinite(p.la));
const L = (nis.sites || []).filter((s) => !s.wz).map((s) => ({ la: s.la, lo: s.lo, g: s.g ? "stronger" : "weaker" }));
const sh = (s, d) => ({ la: s.la, lo: s.lo + d / (111.32 * Math.max(0.05, Math.cos((s.la * Math.PI) / 180))) });
const near = (p, sites) => sites.some((q) => Math.abs(q.la - p.la) < 0.5 && km(p.la, p.lo, q.la, q.lo) <= HIT_KM);
function line(name, sites, set = st) {
  const hit = set.filter((s) => near(s, sites)).length, ch = set.reduce((a, s) => a + [CHANCE_KM, -CHANCE_KM].filter((d) => near(sh(s, d), sites)).length, 0) / 2;
  console.log(`key171 ${name}: ${hit} of ${st.length} stations have a site within ${HIT_KM} km vs ${ch} by chance (excess ${(hit - ch).toFixed(1)}), from ${sites.length} sites`.replace("of " + st.length, "of " + set.length));
}
line("C band all", C);
for (const g of ["high", "moderate", "low"]) line("C band " + g, C.filter((p) => p.g === g));
line("C band fixed only", (rfi.sites || []).filter((s) => s.fix && isFinite(s.fix.la)).map((s) => s.fix));
line("L band all", L);
line("L band stronger", L.filter((p) => p.g === "stronger"));
line("L band weaker", L.filter((p) => p.g === "weaker"));
line("either band", C.concat(L));

// before-test (12 Dec): WMO weather radars that are operating vs closed/planned/standby (data/radars/wrd.json, st). If sites sit
// near operating radars because the radar transmits, closed ones should fall to chance; if it is the place (hilltops, airports),
// closed ones stay above chance. Out of war zones only.
const wrd = JSON.parse(fs.readFileSync(new URL("../data/radars/wrd.json", import.meta.url), "utf8"));
const W = (f) => wrd.radars.filter(f).map((x) => ({ la: x[2], lo: x[3] })).filter((s) => isFinite(s.la) && !zoneAt(s.la, s.lo, false));
const OP = W((x) => x[6] === "op"), OFF = W((x) => x[6] === "cl"), OTHER = W((x) => x[6] !== "op" && x[6] !== "cl");
for (const [n, set] of [["WMO operating", OP], ["WMO closed", OFF], ["WMO planned/standby", OTHER]]) {
  line(n + " vs C band", C, set); line(n + " vs L band", L, set);
}
// closed radars with no operating radar within 30 km (a replacement beside it would carry the old site's count)
const kmA = (a, b) => km(a.la, a.lo, b.la, b.lo);
const ALONE = OFF.filter((c) => !OP.some((o) => kmA(c, o) <= 30)), BESIDE = OFF.filter((c) => OP.some((o) => kmA(c, o) <= 30));
for (const [n, set] of [["WMO closed, no operating radar within 30 km", ALONE], ["WMO closed, operating radar within 30 km", BESIDE]]) {
  line(n + " vs C band", C, set); line(n + " vs L band", L, set);
}
// civil registry (12 Dec): ISED Canada TAFL aeronautical extract, NAV CANADA (civil air navigation) assignments at 1215-1300 MHz
// (the NISAR L-band slice), one point per site. Military/government defence licensees would be dropped; none are in this extract.
if (TAFL && fs.existsSync(TAFL)) {
  const seenS = new Map();
  for (const ln of fs.readFileSync(TAFL, "utf8").split(/\r?\n/)) {
    const c = ln.match(/"([^"]*)"/g); if (!c) continue; const v = c.map((x) => x.slice(1, -1));
    const f = +v[1], la = +v[40], lo = +v[41], who = v[54] || "";
    if (!(f >= 1215 && f <= 1300) || !isFinite(la) || !isFinite(lo) || !la || !/^NAV CANADA/i.test(who) || /defen[cs]e|forces|military/i.test(who)) continue;
    seenS.set(la.toFixed(2) + "," + lo.toFixed(2), { la, lo });
  }
  const NC = [...seenS.values()].filter((s) => !zoneAt(s.la, s.lo, false));
  line("ISED NAV CANADA L-band radars vs L band", L, NC); line("ISED NAV CANADA L-band radars vs L band stronger", L.filter((p) => p.g === "stronger"), NC);
  line("ISED NAV CANADA L-band radars vs C band", C, NC);
  // 26 Dec: position check, nearest L-band site to each registry station (distances only, sorted, no names), and how many NISAR
  // looks the area had (sites within 300 km = coverage proxy)
  const dist = (sites) => NC.map((s) => sites.reduce((m, q) => Math.min(m, km(s.la, s.lo, q.la, q.lo)), 1e9)).sort((a, b) => a - b).map((d) => d.toFixed(1));
  console.log(`key171 ISED nearest L site km: ${dist(L).join(" ")}; nearest stronger: ${dist(L.filter((p) => p.g === "stronger")).join(" ")}; nearest C site/fix: ${dist(C).join(" ")}`);
  console.log(`key171 ISED L sites within 300 km of a station: ${NC.map((s) => L.filter((q) => km(s.la, s.lo, q.la, q.lo) <= 300).length).sort((a, b) => a - b).join(" ")}`);
}
