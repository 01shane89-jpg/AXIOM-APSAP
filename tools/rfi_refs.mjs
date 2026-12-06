// Answer key for the possible radar emitters layer (tools/rfi_lib.mjs): public radars whose place and frequency are known, used to
// (1) score how well the published sites line up with radars Sentinel-1 can actually hear, against a chance baseline, and
// (2) list the known public radars near each site, with whether Sentinel-1 could hear them at all.
// The list is data/radars/wrd.json, built from the WMO Radar Database (WRD, https://wrd.mgm.gov.tr), CC BY-SA 4.0,
// "World Meteorological Organization (WMO)". Contact names in WRD records are never copied.
// Rebuild it by hand, with Node 20+ from the repo root, from WRD's own list (the JSON the Radar/List page loads from Radar/Search
// with page length 5000; save it from the browser):
//   node tools/rfi_refs.mjs build WRD_SEARCH_JSON
// Airfields (large and medium, and any marked military) come from the repo's own infra layer, data/infra/<cc>/af.json (OurAirports,
// public domain), built by tools/build_infra.mjs: big airfields carry many radars, most outside what Sentinel-1 hears.
// A radar or airfield is context only: a site near one is not identified as it.
import fs from "node:fs";
import path from "node:path";

export const REFS_SCHEMA = "radars-v1";
export const REFS_FILE = "data/radars/wrd.json";
// What Sentinel-1 hears (MHz). Centre 5405, about 64 MHz sampled. Checked on known radars (Dec 2026): 5430 and 5433 heard
// (23 and 17 km, 3 and 6 km once triangulated); 5450-5468 weak or not at all; the 54 Japanese radars at 5350-5370 never.
export const HEAR = [5373, 5437];
export const EDGE = [5437, 5475];
export const NEAR_KM = 60, NEAR_MAX = 3, HIT_KM = 30, CHANCE_KM = 250;
// Frequencies WRD leaves blank but the operator publishes (MHz): name -> [f, source]
const FREQ_ADD = { "La Dôle": [5430, "MeteoSwiss / EUMETNET OPERA"] };
const STATUS = { Operational: "op", "Partly operational": "op", "Pre-operational": "op", "Stand-by": "sb", "Non-reporting": "op", Closed: "cl", Planned: "pl", unknown: "?" };

export function hear(f) {
  if (!(f > 0)) return "unknown";
  if (f >= HEAR[0] && f <= HEAR[1]) return "in";
  if (f > EDGE[0] && f <= EDGE[1]) return "edge";
  return "out";
}

export function km(a, b, c, d) {
  const r = Math.PI / 180, x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, x)));
}

// WRD Radar/Search rows -> the compact list. Rows: [name, ISO2, lat, lon, f MHz | null, band, status, prfMin, prfMax, pulse µs, owner]
export function buildRefs(search, fetched) {
  const rows = (search && Array.isArray(search.data) ? search.data : []).map((r) => {
    const la = +r.RADAR_LAT, lo = +r.RADAR_LON;
    if (!isFinite(la) || !isFinite(lo) || (la === 0 && lo === 0)) return null;
    const name = String(r.RADAR_NAME || "").trim().slice(0, 60);
    let f = +r.FREQUENCY > 0 ? Math.round(+r.FREQUENCY) : null, fs_ = null;
    if (!f && FREQ_ADD[name]) [f, fs_] = FREQ_ADD[name];
    const n = (v) => (isFinite(+v) && +v > 0 ? +v : null);
    const row = [name, String(r.ALPHA2 || "").slice(0, 2), +la.toFixed(4), +lo.toFixed(4), f, String(r.BAND || "").trim().slice(0, 3),
      STATUS[String(r.STATUS_NAME || "").trim()] || "?", n(r.PRF_MIN), n(r.PRF_MAX), n(r.PULSE_WIDTH_1), String(r.OWNER_SHORT_NAME || "").trim().slice(0, 24)];
    if (fs_) row.push(fs_);
    return row;
  }).filter(Boolean).sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]));
  return {
    schema: REFS_SCHEMA, fetched,
    src: { name: "WMO Radar Database (WRD)", host: "wrd.mgm.gov.tr", lic: "CC BY-SA 4.0", credit: "World Meteorological Organization (WMO)" },
    cols: ["name", "cc", "la", "lo", "f", "band", "st", "prfMin", "prfMax", "pw", "owner", "fSrc"],
    radars: rows,
  };
}

export function loadRefs(file = REFS_FILE) {
  const j = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!j || j.schema !== REFS_SCHEMA || !Array.isArray(j.radars)) throw new Error("not a " + REFS_SCHEMA + " file");
  return { src: j.src, fetched: j.fetched, radars: j.radars.map((r) => ({ n: r[0], cc: r[1], la: r[2], lo: r[3], f: r[4], band: r[5], st: r[6], prf: [r[7], r[8]], pw: r[9], own: r[10], h: hear(r[4]) })) };
}

const pos = (s) => (s.fix && isFinite(s.fix.la) ? s.fix : s);
export const AF_KM = 30;
export const MIL_NAME = /air ?force|air ?base|airbase|\bAFB\b|\bAB\b|air station|military|naval air|\bRAF\b|army air|\bJASDF\b|\bROKAF\b|\bPLAAF\b/i;

// [{ n, icao, la, lo, t (L large | M medium), mil }] from data/infra/*/af.json; [] when the layer is missing
export function loadAirfields(dir = "data/infra") {
  const out = [];
  let cc = [];
  try { cc = fs.readdirSync(dir); } catch (e) { return out; }
  for (const c of cc) {
    let j;
    try { j = JSON.parse(fs.readFileSync(path.join(dir, c, "af.json"), "utf8")); } catch (e) { continue; }
    for (const i of (j && j.items) || []) {
      // OurAirports marks few airfields military: 653 named "Air Force Base", "Air Base", "Naval Air Station" and the like were not
      // (Shane 6 Dec, an airstrip by a Korea site), so the name counts too
      const mil = !!(i.x && i.x.military) || MIL_NAME.test(String(i.nm || ""));
      if (!(i.t === "L" || i.t === "M" || (mil && i.t !== "H" && i.t !== "W")) || !isFinite(i.la) || !isFinite(i.lo)) continue;
      out.push({ n: String(i.nm || "").slice(0, 60), icao: (i.x && i.x.icao) || "", la: i.la, lo: i.lo, t: i.t === "L" ? "L" : "M", mil });
    }
  }
  return out;
}

function grid(items) {
  const m = new Map();
  for (const r of items) { const k = Math.floor(r.la) + ":" + Math.floor(r.lo); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  return (la, lo, maxKm) => {
    const out = [], dj = Math.min(180, Math.ceil(maxKm / (111 * Math.max(0.05, Math.cos((la * Math.PI) / 180)))));
    for (let i = -1; i <= 1; i++) for (let j = -dj; j <= dj; j++) {
      for (const r of m.get(Math.floor(la) + i + ":" + (Math.floor(lo) + j)) || []) { const d = km(la, lo, r.la, r.lo); if (d <= maxKm) out.push([r, d]); }
    }
    return out.sort((a, b) => a[1] - b[1]);
  };
}

// Known public radars within NEAR_KM of each site (at its fix when triangulated), nearest first, NEAR_MAX at most, closed and planned
// radars left out: s.kr = [[name, ISO2, km, f MHz | null, hear (in|edge|out|unknown)]]. The nearest large/medium/military airfield
// within AF_KM: s.ka = [name, ICAO, km, L|M, military 1|0]. Returns how many sites got either.
export function knownNear(sites, refs, airfields = []) {
  const rq = grid(refs.radars.filter((r) => r.st !== "cl" && r.st !== "pl")), aq = grid(airfields);
  let n = 0;
  for (const s of sites) {
    const p = pos(s), r = rq(p.la, p.lo, NEAR_KM).slice(0, NEAR_MAX), a = aq(p.la, p.lo, AF_KM)[0];
    if (r.length) s.kr = r.map(([x, d]) => [x.n, x.cc, Math.round(d), x.f, x.h]); else delete s.kr;
    if (a) s.ka = [a[0].n, a[0].icao, Math.round(a[1]), a[0].t, a[0].mil ? 1 : 0]; else delete s.ka;
    if (r.length || a) n++;
  }
  return n;
}

// Score against the answer key. For each hearing group: radars, how many have a site within HIT_KM, the chance count (same radars
// moved CHANCE_KM east and west, averaged), and the distance to the nearest site for the radars Sentinel-1 can hear.
export function scoreRefs(sites, refs, airfields = []) {
  const sq = grid(sites.map(pos).filter((p) => isFinite(p.la) && isFinite(p.lo)));
  const hit = (la, lo) => sq(la, lo, HIT_KM).length > 0;
  const shift = (la, lo, d) => [la, lo + d / (111.32 * Math.max(0.05, Math.cos((la * Math.PI) / 180)))];
  const count = (g) => ({
    n: g.length, hit: g.filter((r) => hit(r.la, r.lo)).length,
    chance: +(g.reduce((a, r) => a + [CHANCE_KM, -CHANCE_KM].filter((k) => hit(...shift(r.la, r.lo, k))).length, 0) / 2).toFixed(1),
  });
  const live = refs.radars.filter((r) => r.st === "op");
  const groups = {};
  for (const h of ["in", "edge", "out", "unknown"]) {
    const g = live.filter((r) => r.h === h);
    groups[h] = count(g);
    if (h === "in" || h === "edge") groups[h].radars = g.map((r) => { const d = sq(r.la, r.lo, 1000)[0]; return [r.n, r.cc, r.f, d ? Math.round(d[1]) : null]; }).sort((a, b) => (a[3] ?? 1e9) - (b[3] ?? 1e9));
  }
  const af = { large: count(airfields.filter((a) => a.t === "L")), medium: count(airfields.filter((a) => a.t === "M" && !a.mil)), military: count(airfields.filter((a) => a.mil)) };
  return { key: refs.src.name, fetched: refs.fetched, km: HIT_KM, shift: CHANCE_KM, hear: HEAR, groups, airfields: airfields.length ? af : undefined };
}

if (import.meta.url === "file://" + process.argv[1] && process.argv[2] === "build") {
  const [, , , IN, OUT = REFS_FILE] = process.argv;
  if (!IN) { console.error("usage: node tools/rfi_refs.mjs build WRD_SEARCH_JSON [OUT]"); process.exit(2); }
  const j = buildRefs(JSON.parse(fs.readFileSync(IN, "utf8")), new Date(fs.statSync(IN).mtimeMs).toISOString().slice(0, 10));
  fs.mkdirSync(OUT.replace(/\/[^/]*$/, ""), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(j).replace(/\],\[/g, "],\n[") + "\n");
  const c = {}; for (const r of j.radars) { const h = hear(r[4]); c[h] = (c[h] || 0) + 1; }
  console.log(`${j.radars.length} radars -> ${OUT}; Sentinel-1 hearing: ${JSON.stringify(c)}`);
}
