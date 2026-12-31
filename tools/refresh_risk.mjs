// Risk rating "equivalents" for every country and its major cities (run every 6 hours by .github/workflows/refresh-risk.yml).
// Derived by OSAP with the fixed formula in tools/risk_lib.mjs from data OSAP already holds plus open World Bank indicators.
// Not an official travel advisory and not an analyst assessment; official advisories are never an input.
// Inputs, all keyless and free:
//  - World Bank World Development Indicators and Worldwide Governance Indicators (CC BY 4.0): political stability and absence
//    of violence/terrorism, rule of law, intentional homicides (UNODC), deaths before age 5 (UN IGME), population, access to electricity,
//    internet use: the most recent value of each. Slow-moving, so read once a week and kept in data/live/risk/_wb.json.
//  - OSAP's own feeds in data/live: conflict deaths (UCDP GED and candidate events, data/live/conflicts/history/cc and
//    data/live/ucdp), WHO Disease Outbreak News and CDC travel health notices, GDACS alerts, USGS earthquakes, official
//    warnings, tropical cyclone forecasts, volcanic ash advisories and IODA internet outage signals.
//  - The major cities in data/risk/cities.json (GeoNames, CC BY 4.0; tools/build_risk_cities.mjs).
// Cities: security uses the conflict deaths within 50 km, hazards the events within 150-300 km of the city; crime, health and
// infrastructure are national figures (no free city-level source covers every country), which each record says.
//  - Reported strikes: OSAP's own headline index (data/live/news-index, about 30 days) read with the fixed word rules in
//    tools/strike_lib.mjs. They add no points: they only withhold a Minimal or Low security level (Partial). What was found is
//    kept 60 days in data/live/risk/_strikes.json, because the headline index is shorter than the lag of the conflict deaths.
// Writes data/live/risk/<cc>.json for every country and data/live/risk/index.json (the overall level of each).
import fs from "node:fs";
import vm from "node:vm";
import crypto from "node:crypto";
import { COUNTRIES, ccsAt } from "./geo_cc.mjs";
import { RULE, LEVELS, CATS, rate, km, latest, deathsFrom, outbreakEvents, hazardEvents, wbRows } from "./risk_lib.mjs";
import { clientFor } from "./client_name.mjs";
import { RULES as STRIKE_RULES, targets, matcher, reported, keep } from "./strike_lib.mjs";
import { outletName } from "./stories_lib.mjs";

const OUT = process.env.RISK_OUT || "data/live/risk";
const LIVE = process.env.RISK_LIVE || "data/live";
const NOW = +(process.env.RISK_NOW_MS || Date.now()), STAMP = new Date(NOW).toISOString().slice(0, 16) + "Z", Y = new Date(NOW).getUTCFullYear();
const ONLY = (process.env.RISK_ONLY || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const DAY = 864e5, iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const log = (...a) => console.log(...a);
fs.mkdirSync(OUT, { recursive: true });

function loadJs(file) {
  try { const w = {}; vm.runInNewContext(fs.readFileSync(file, "utf8"), { window: w }, { timeout: 20000 }); return w; } catch (e) { return null; }
}
async function getJson(url, ms = 180000) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  try { const r = await fetch(url, { headers: { "user-agent": clientFor(url), accept: "application/json" }, signal: ac.signal }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}

// ---------- 1. World Bank indicators, read once a week ----------
// each with the ids to try: the Worldwide Governance Indicators moved to GOV_WGI_* ids in 2024; the older ids are a fallback
const WB = [
  { k: "pv", ids: ["GOV_WGI_PV.EST", "PV.EST"], page: "GOV_WGI_PV_EST" },
  { k: "rl", ids: ["GOV_WGI_RL.EST", "RL.EST"], page: "GOV_WGI_RL_EST" },
  { k: "homicide", ids: ["VC.IHR.PSRC.P5"] },
  { k: "u5", ids: ["SH.DYN.MORT"] },
  { k: "pop", ids: ["SP.POP.TOTL"] },
  { k: "elec", ids: ["EG.ELC.ACCS.ZS"] },
  { k: "net", ids: ["IT.NET.USER.ZS"] }
];
let wb = null;
try { wb = JSON.parse(fs.readFileSync(OUT + "/_wb.json", "utf8")); } catch (e) {}
// schema 2 (21 Nov 2026): rows read through wbRows; a schema 1 file may hold mislabeled rows, so it is read again
const WB_SCHEMA = "osap-risk-wb/2";
const wbOld = !wb || wb.schema !== WB_SCHEMA || !wb.read || NOW - Date.parse(wb.read) > 7 * DAY || WB.some((d) => !(wb.series || {})[d.k]) || process.env.RISK_WB === "1";
if (wbOld && process.env.RISK_WB !== "0") {
  const next = { schema: WB_SCHEMA, read: STAMP, series: {}, ids: {}, errors: {}, conflicts: {}, renamed: {} };
  for (const d of WB) {
    for (const id of d.ids) {
      // the latest value of each country first (small and quick); the Governance Indicators do not take mrnev, so a year range next
      for (const extra of ["&mrnev=1", "&date=" + (Y - 10) + ":" + Y, "&date=" + (Y - 10) + ":" + Y + "&source=3"]) {
        if (next.series[d.k]) break;
        if (/source=3/.test(extra) && !/WGI|\.EST$/.test(id)) continue;
        for (let attempt = 0; attempt < 2 && !next.series[d.k]; attempt++) try {
          const j = await getJson("https://api.worldbank.org/v2/country/all/indicator/" + id + "?format=json&per_page=20000" + extra);
          const rows = (Array.isArray(j) && j[1]) || [], W = wbRows(rows), o = W.series;
          if (Object.keys(o).length >= 50) {
            next.series[d.k] = o; next.ids[d.k] = id; log("World Bank", d.k, id + extra, Object.keys(o).length, "countries");
            if (W.conflicts.length) { next.conflicts[d.k] = W.conflicts; log("World Bank", d.k, "conflicting values dropped:", W.conflicts.join("; ")); }
            if (W.renamed.length) { next.renamed[d.k] = W.renamed; log("World Bank", d.k, "rows relabeled by name:", W.renamed.join("; ")); }
          }
          else next.errors[d.k] = id + extra + ": " + Object.keys(o).length + " countries" + (j && j[0] && j[0].message ? " " + JSON.stringify(j[0].message).slice(0, 200) : "");
        } catch (e) { next.errors[d.k] = id + extra + ": " + e.message; }
      }
    }
    if (!next.series[d.k]) {
      log("World Bank", d.k, "not read:", next.errors[d.k]);
      if (wb && wb.series && wb.series[d.k]) { next.series[d.k] = wb.series[d.k]; next.ids[d.k] = wb.ids[d.k]; next.stale = (next.stale || []).concat(d.k); }
    }
  }
  wb = next;
  fs.writeFileSync(OUT + "/_wb.json", JSON.stringify(wb) + "\n");
}
wb = wb || { series: {}, ids: {} };
function wbInd(k, a3, a2, maxAge) {
  const v = a3 && wb.series[k] && latest(wb.series[k][a3], Y, maxAge);
  if (!v) return null;
  const d = WB.find((x) => x.k === k), id = wb.ids[k] || d.ids[0];
  return Object.assign(v, { src: "https://data.worldbank.org/indicator/" + (d.page && /^GOV_WGI/.test(id) ? d.page : id) + "?locations=" + a2 });
}

// ---------- 2. OSAP's own feeds ----------
const feed = (f, key) => { const w = loadJs(LIVE + "/" + f); return w && w[key] ? w[key] : null; };
const WHO = feed("outbreaks.js", "ASAP_WHO"), CDC = feed("cdc.js", "ASAP_CDC"), GDACS = feed("gdacs.js", "ASAP_GDACS"), QUAKES = feed("quakes.js", "ASAP_QUAKES"),
  WARN = feed("warnings.js", "ASAP_WARN"), STORMS = feed("storms.js", "ASAP_STORMS"), VOLC = feed("volcano.js", "ASAP_VOLC"), IODA = feed("outages.js", "ASAP_IODA");
const hazardsOk = !!(GDACS || QUAKES || WARN || STORMS);
const CITIES = JSON.parse(fs.readFileSync("data/risk/cities.json", "utf8"));
const since365 = iso(NOW - 365 * DAY), since90 = iso(NOW - 90 * DAY);

// conflict events of one country in the past 365 days: the history chunks that reach into the window, plus the latest candidates
function conflictRows(cc) {
  const rows = new Map();
  const H = loadJs(LIVE + "/conflicts/history/cc/" + cc + ".js"), idx = H && H.OSAP_CF_HIST && H.OSAP_CF_HIST["cc/" + cc];
  let read = false;
  if (idx) {
    read = true;
    for (const ch of idx.chunks || []) {
      if (+ch.to < +since365.slice(0, 4)) continue;
      const C = loadJs(LIVE + "/conflicts/history/" + ch.f), d = C && C.OSAP_CF_HIST && C.OSAP_CF_HIST[ch.f.replace(/\.js$/, "")];
      const cols = (d && d.cols) || idx.cols || [], ev = (d && (d.events || d.rows || d.items)) || [];
      for (const r of ev) {
        const o = Array.isArray(r) ? Object.fromEntries(cols.map((c, i) => [c, r[i]])) : r;
        if (o && o.date >= since365) rows.set(String(o.id), { date: o.date, lat: +o.lat, lon: +o.lon, best: +o.best || 0 });
      }
    }
  }
  const U = loadJs(LIVE + "/ucdp/" + cc + ".js"), u = U && U.ASAP_UCDP_CC;
  if (u) { read = true; for (const o of u.items || []) if (o.date >= since365) rows.set(String(o.id), { date: o.date, lat: +o.lat, lon: +o.lon, best: +o.best || 0 }); }
  return read ? [...rows.values()] : null;
}

// hazard events with a place: GDACS alerts in force, M6+ earthquakes of the past 7 days, cyclone forecast points (72 h)
const gdacsPts = ((GDACS && GDACS.events) || []).filter((g) => g.current !== false && isFinite(g.lat) && isFinite(g.lon));
const quakePts = ((QUAKES && QUAKES.features) || []).filter((q) => q.mag >= 6 && NOW - q.time <= 7 * DAY && q.type !== "explosion");
const stormPts = [];
for (const s of (STORMS && STORMS.storms) || []) for (const p of (s.products || []).slice(0, 1)) {
  for (const f of [p.now].concat(p.fc || [])) if (f && isFinite(f.lat) && isFinite(f.lon) && (f.h || 0) <= 72 && (f.wind_kt || 0) >= 34) stormPts.push({ name: s.name || p.name, lat: f.lat, lon: f.lon, wind_kt: f.wind_kt, t: f.t });
}
function stormsNear(points) {
  const best = {};
  for (const s of stormPts) for (const pt of points) {
    const d = km(pt.lat, pt.lon, s.lat, s.lon);
    if (d <= 300 && (!best[s.name] || s.wind_kt > best[s.name].wind_kt)) best[s.name] = { name: s.name, wind_kt: s.wind_kt, km: Math.round(d), t: s.t };
  }
  return Object.values(best);
}
const gdacsCc = {};
for (const g of gdacsPts) {
  const ccs = new Set(ccsAt(g.lat, g.lon, 0.5));
  for (const a3 of g.iso3 || []) for (const c of COUNTRIES) if (c.a3 === a3) ccs.add(c.id);
  for (const c of ccs) (gdacsCc[c] = gdacsCc[c] || []).push(g);
}
const quakeCc = {};
for (const q of quakePts) for (const c of ccsAt(q.lat, q.lon, 1)) (quakeCc[c] = quakeCc[c] || []).push(q);
const fresh = (d, days) => d && NOW - Date.parse(String(d).length <= 10 ? d + "T00:00Z" : d) <= days * DAY;

// strikes many outlets report, per country; a run that cannot read the headlines keeps what was held
function readStrikes() {
  const dir = LIVE + "/news-index", f = OUT + "/_strikes.json"; let old = {};
  try { const j = JSON.parse(fs.readFileSync(f, "utf8")); if (j.rules === STRIKE_RULES) old = j.items || {}; } catch (e) {}
  const match = matcher(targets(CITIES.cities)), rows = {}; let days = 0;
  try {
    for (const d of fs.readdirSync(dir).filter((x) => /^\d{4}-\d\d-\d\d\.js$/.test(x))) {
      const w = loadJs(dir + "/" + d), day = w && w.OSAP_NEWSIX_DAY; if (!day) continue; days++;
      for (const r of Object.values(day).flat()) for (const h of match(r[2] || r[3])) if (Date.parse(r[1] + "Z") <= NOW) (rows[h.cc] = rows[h.cc] || []).push([r[1], outletName(r[4]), r[2] || r[3], r[5]]);
    }
  } catch (e) { log("reported strikes: headlines not read:", e.message); }
  const items = {};
  for (const cc of [...new Set([...Object.keys(old), ...Object.keys(rows)])].sort()) { const k = keep(old[cc], rows[cc] && reported(rows[cc]), NOW); if (k) items[cc] = k; }
  fs.writeFileSync(f, JSON.stringify({ schema: "osap-risk-strikes/1", rules: STRIKE_RULES, items }) + "\n");
  log("reported strikes:", days, "days of headlines;", Object.keys(items).join(" ") || "none");
  return items;
}
const STRIKES = readStrikes();

// ---------- 3. every country ----------
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
let list = COUNTRIES.map((c) => c.id).filter((v, i, a) => a.indexOf(v) === i).sort();
if (ONLY.length) list = list.filter((c) => ONLY.includes(c));
const index = { schema: "osap-risk-index/1", asof: STAMP, rule: RULE, kind: "derived-equivalent", items: {} };
let n = 0;
for (const cc of list) {
  const C = COUNTRIES.find((c) => c.id === cc), a3 = cc === "oki" ? "JPN" : C.a3, ucc = cc;
  const a2 = cc === "oki" ? "JP" : cc.toUpperCase();
  const I = { pv: wbInd("pv", a3, a2, 6), rl: wbInd("rl", a3, a2, 6), homicide: wbInd("homicide", a3, a2, 10), u5: wbInd("u5", a3, a2, 8), elec: wbInd("elec", a3, a2, 8), net: wbInd("net", a3, a2, 8) };
  const pop = wbInd("pop", a3, a2, 8);
  const rows = conflictRows(ucc);
  if (rows) {
    const d = deathsFrom(rows, since365);
    I.deaths = { n: d.n, events: d.events, popM: pop ? pop.v / 1e6 : 0, window: since365 + " to " + iso(NOW), src: "https://ucdp.uu.se/", note: "UCDP Georeferenced Event Dataset and monthly candidate events; candidate data lags one to two months." };
  }
  if (STRIKES[cc === "oki" ? "jp" : cc]) I.strike = STRIKES[cc === "oki" ? "jp" : cc];
  const who = ((WHO && WHO.items) || []).filter((x) => (x.ccs || []).includes(cc === "oki" ? "jp" : cc) && x.date >= since90);
  const cdc = ((CDC && CDC.items) || []).filter((x) => (x.ccs || []).includes(cc === "oki" ? "jp" : cc) && x.date >= since90);
  const healthEv = outbreakEvents(who, cdc);
  const cities = (CITIES.cities[cc] || []);
  const warn = ((WARN && WARN.items && WARN.items[cc]) || []).filter((x) => fresh(x.date, 3));
  const volc = ((VOLC && VOLC.items) || []).filter((v) => v.country && C.name && String(v.country).toLowerCase() === C.name.toLowerCase() && fresh(v.date, 7));
  const hz = hazardEvents({ gdacs: gdacsCc[cc] || [], quakes: quakeCc[cc] || [], warnings: warn, storms: stormsNear(cities), volcano: volc });
  const io = IODA && IODA.items && IODA.items[cc] ? Object.assign({ link: "https://ioda.inetintel.cc.gatech.edu/country/" + (cc === "oki" ? "JP" : cc.toUpperCase()) }, IODA.items[cc]) : null;
  const R = rate(I, { health: healthEv, hazards: hz, hazardsOk, outage: io });

  // the cities: local conflict deaths (50 km) and local hazard events; crime, health and infrastructure stay national
  const cityOut = cities.map((ct) => {
    const Ic = Object.assign({}, I);
    // headlines rarely place a strike, so its cities are Partial where the country is; where the country keeps its level, so do they
    if (R.cats.security.partial !== true) delete Ic.strike;
    if (rows) { const d = deathsFrom(rows, since365, ct, 50); Ic.deaths = Object.assign({}, I.deaths, { n: d.n, events: d.events, popM: ct.pop > 0 ? ct.pop / 1e6 : 0, note: "Within 50 km of the city; per million of the city's people. " + I.deaths.note }); }
    const hzc = hazardEvents({
      gdacs: gdacsPts.filter((g) => km(ct.lat, ct.lon, g.lat, g.lon) <= 150),
      quakes: quakePts.filter((q) => km(ct.lat, ct.lon, q.lat, q.lon) <= 200),
      storms: stormsNear([ct])
    });
    const Rc = rate(Ic, { health: healthEv, hazards: hzc, hazardsOk, outage: io, warDeaths: I.deaths });
    return { n: ct.n, lat: ct.lat, lon: ct.lon, pop: ct.pop, cap: ct.cap, overall: Rc.overall,
      cats: Object.fromEntries(Object.entries(Rc.cats).map(([k, v]) => [k, k === "security" || k === "hazards" ? v : { score: v.score, level: v.level, label: v.label, national: true }])) };
  });

  const rec = { schema: "osap-risk/1", cc, name: C.name, asof: STAMP, rule: RULE, kind: "derived-equivalent",
    note: "OSAP risk equivalent: derived by OSAP from open data with a fixed formula. Not an official travel advisory and not an analyst assessment.",
    overall: R.overall, cats: R.cats, cities: cityOut,
    inputs: { wb_read: wb.read || null, wb_stale: wb.stale || [], conflict: rows ? "read" : "none", who: WHO ? WHO.asof : null, cdc: CDC ? CDC.asof : null,
      gdacs: GDACS ? GDACS.asof : null, quakes: QUAKES ? QUAKES.asof : null, warnings: WARN ? WARN.asof : null, storms: STORMS ? STORMS.asof : null, ioda: IODA ? IODA.asof : null },
    sources: { cities: CITIES.source } };
  rec.fp = sha(JSON.stringify([rec.cc, rec.rule, rec.overall, rec.cats, rec.cities]));
  const file = OUT + "/" + cc + ".json", body = JSON.stringify(rec) + "\n";
  // the same content keeps its earlier file (and time stamp), so the job commits only real changes
  let same = false;
  try { const old = JSON.parse(fs.readFileSync(file, "utf8")); same = old.fp === rec.fp; if (same) rec.asof = old.asof; } catch (e) {}
  if (!same) fs.writeFileSync(file, body);
  index.items[cc] = { level: R.overall.level, label: R.overall.label, score: R.overall.score, partial: R.overall.partial || undefined, cities: cityOut.length, worst_city: cityOut.reduce((m, c) => Math.max(m, c.overall.level || 0), 0) };
  n++;
}
if (!ONLY.length) fs.writeFileSync(OUT + "/index.json", JSON.stringify(index) + "\n");
const dist = [1, 2, 3, 4, 5].map((l) => LEVELS[l] + " " + Object.values(index.items).filter((x) => x.level === l).length).join(", ");
log("risk ratings:", n, "countries;", dist, "; partial", Object.values(index.items).filter((x) => x.partial).length, "; none", Object.values(index.items).filter((x) => !x.level && !x.partial).length, "; categories", CATS.map((c) => c.k).join(" "));
