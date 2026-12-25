// Sensor check beside strike reports (tools/sensor_lib.mjs has the rules "sensor-v1"). Run by .github/workflows/refresh-conflicts.yml
// after the conflict tabs are refreshed, or by hand with Node 20+ from the repo root.
// Reads every listed conflict tab (data/live/conflicts/<id>.js, tools/conflicts.json) and NASA FIRMS's open VIIRS active-fire
// files for the last 24 hours (three satellites, no key; at most every 3 hours, FIRMS adds a pass about every 12 hours per
// satellite). Writes data/live/conflicts/sensors.js, window.OSAP_CF_SENSORS:
//   { schema, rules, asof (last FIRMS read), src: [{ sat, ok, rows | error }],
//     by: { conflict: { report fp: [{ km, h, t, sat, frp, conf }] } }, skipped: { conflict: n persistent detections left out },
//     seis: { conflict: { fp: [seismic event] } } (seismic-v1),
//     pic: { conflict: { fp: { g: GPS interference cell, a: [AIS events], r: radiation site, n: [IODA signals] } } }, pic_rules, pic_src (picture-v1) }
// It also writes data/live/conflicts/sensor-links.js, window.OSAP_CF_LINKS, so a Story coverage card on Today can open the Sensor
// picture and Check it from space for the strike reports it carries (assets/osap-coverage.js):
//   { schema, asof, by: { report link: [conflict, fp, la, lo, date, pin kind, kind] } }
// for the eligible reports (sensor-v1) whose link is one of the headlines in data/live/stories/<cc>.js or threads/<cc>.js now.
// and data/live/conflicts/sensors-state.json, this job's own memory between runs (the page never reads it): det, the
// detections kept near reports (72 h), and hist, { 2 km cell: [UTC days seen] } (10 days, for persistent heat). Rebuildable: delete the file and the next run
// starts again (persistent heat is then learned over 3 days). Logs carry counts only.
// Env: SENSORS_FORCE=1 (read FIRMS now), SENSORS_EVERY_H (3).
import fs from "node:fs";
import { RULES, parseFirms, eligible, addHistory, keepNear, pairReport, km } from "./sensor_lib.mjs";
import * as seis from "./seismic_lib.mjs";
import * as pic from "./picture_lib.mjs";
import { usable } from "./nc_strip.mjs";
import { readPaid, unreadable, paidPath } from "./tier_read.mjs";

const DIR = "data/live/conflicts", OUT = DIR + "/sensors.js", STATE = DIR + "/sensors-state.json", SCHEMA = "osap-cf-sensors/1";
const BASE = "https://firms.modaps.eosdis.nasa.gov/data/active_fire/";
export const FILES = [
  { sat: "NOAA-21", url: BASE + "noaa-21-viirs-c2/csv/J2_VIIRS_C2_Global_24h.csv" },
  { sat: "NOAA-20", url: BASE + "noaa-20-viirs-c2/csv/J1_VIIRS_C2_Global_24h.csv" },
  { sat: "Suomi NPP", url: BASE + "suomi-npp-viirs-c2/csv/SUOMI_VIIRS_C2_Global_24h.csv" },
];
const readJs = (f) => { try { const t = fs.readFileSync(f, "utf8"); return JSON.parse(t.slice(t.indexOf("={") + 1).replace(/;\s*$/, "")); } catch (e) { return null; } };
const readOut = () => { try { const t = fs.readFileSync(OUT, "utf8"); return JSON.parse(t.slice(t.indexOf("=") + 1).trim().replace(/;\s*$/, "")); } catch (e) { return null; } };
const readState = () => { try { return JSON.parse(fs.readFileSync(STATE, "utf8")); } catch (e) { return null; } };

const now = Date.now(), prev = { ...(readOut() || {}), ...(readState() || {}) };
const ids = JSON.parse(fs.readFileSync("tools/conflicts.json", "utf8")).conflicts.map((c) => c.id);
const items = {};
for (const id of ids) { const o = readJs(`${DIR}/${id}.js`); if (o && Array.isArray(o.items)) items[id] = o.items; }
const all = Object.values(items).flat(), elig = all.filter(eligible);

let det = Array.isArray(prev.det) ? prev.det : [], hist = prev.hist && typeof prev.hist === "object" ? prev.hist : {};
let asof = prev.asof || "", src = prev.src || [];
const due = process.env.SENSORS_FORCE || !asof || now - Date.parse(asof.replace(" ", "T")) >= Math.max(1, +(process.env.SENSORS_EVERY_H || 3)) * 36e5;
if (due) {
  src = []; let fresh = [];
  // a first run (no history yet) reads the 7-day files, so standing heat (flares, industry) is known from the start
  const cold = !Object.keys(hist).length;
  for (const f of FILES) {
    try {
      const r = await fetch(cold ? f.url.replace("_24h.csv", "_7d.csv") : f.url, { headers: { "user-agent": "AXIOM-OSAP/1.0 (situational awareness; sensor check)" }, signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const rows = parseFirms(await r.text(), f.sat);
      // the history learns from every detection near a report, whatever its age in the file, so standing heat is known
      fresh = fresh.concat(rows);
      src.push({ sat: f.sat, ok: true, rows: rows.length, file: cold ? "7d" : "24h" });
    } catch (e) { src.push({ sat: f.sat, ok: false, error: String(e.message || e).slice(0, 120) }); }
  }
  if (src.some((s) => s.ok)) {
    // persistent heat: every fresh detection within reach of a report counts toward its cell's days
    addHistory(hist, keepNear(fresh, elig, now - 10 * 864e5), now);
    det = keepNear(det.concat(fresh), elig, now);
    asof = new Date(now).toISOString().slice(0, 16).replace("T", " ") + "Z";
  }
}
addHistory(hist, [], now);   // trims the history to its 10 days

const by = {}, skipped = {}, prevBy = prev.by || {};
let paired = 0;
for (const [id, list] of Object.entries(items)) {
  for (const i of list) {
    if (!eligible(i)) continue;
    let { pairs, skipped: s } = pairReport(i, det, hist);
    // a report older than the kept detections keeps the pairings it had
    if (!pairs.length && prevBy[id] && prevBy[id][i.fp]) pairs = prevBy[id][i.fp];
    if (s) skipped[id] = (skipped[id] || 0) + s;
    if (pairs.length) { (by[id] = by[id] || {})[i.fp] = pairs; paired++; }
  }
}
// seismic check (tools/seismic_lib.mjs, rules seismic-v1): USGS and EMSC events near the same reports, read every run
// (SEIS_EVERY_H, default 1); only events within reach of a report are kept between runs
let sev = Array.isArray(prev.sev) ? prev.sev : [], sAsof = prev.seis_asof || "", sSrc = prev.seis_src || [];
const sDue = process.env.SENSORS_FORCE || !sAsof || now - Date.parse(sAsof.replace(" ", "T")) >= Math.max(0.5, +(process.env.SEIS_EVERY_H || 1)) * 36e5;
if (sDue && elig.length) {
  sSrc = []; const got = [], start = new Date(now - seis.KEEP_H * 36e5).toISOString().slice(0, 19);
  const SEIS = [
    { net: "USGS", url: "https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&orderby=time&limit=20000&starttime=" + start, parse: seis.parseUsgs, lic: "USGS, public domain" },
    { net: "EMSC", url: "https://www.seismicportal.eu/fdsnws/event/1/query?format=json&orderby=time&limit=20000&starttime=" + start, parse: seis.parseEmsc, lic: "EMSC, CC BY 4.0" },
  ];
  for (const s of SEIS) {
    try {
      const r = await fetch(s.url, { headers: { "user-agent": "AXIOM-OSAP/1.0 (situational awareness; seismic check)" }, signal: AbortSignal.timeout(90000) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const rows = s.parse(await r.json()); got.push(rows);
      sSrc.push({ net: s.net, ok: true, rows: rows.length, lic: s.lic });
    } catch (e) { sSrc.push({ net: s.net, ok: false, error: String(e.message || e).slice(0, 120), lic: s.lic }); }
  }
  if (sSrc.some((s) => s.ok)) {
    const pins = elig.map((i) => [i.geo.la, i.geo.lo]);
    const near = (e) => pins.some((p) => Math.abs(p[0] - e.la) < 1 && km(p[0], p[1], e.la, e.lo) <= seis.NEAR_KM);
    sev = seis.merge([...got, sev.filter((e) => !got.some((l) => l.some((x) => x.id === e.id)))], now).filter(near);
    sAsof = new Date(now).toISOString().slice(0, 16).replace("T", " ") + "Z";
  }
}
const seisBy = {}, prevSeis = prev.seis || {};
let sPaired = 0, sDeep = 0;
for (const [id, list] of Object.entries(items)) {
  for (const i of list) {
    if (!eligible(i)) continue;
    let { pairs, deep } = seis.pairSeismic(i, sev); sDeep += deep;
    if (!pairs.length && prevSeis[id] && prevSeis[id][i.fp]) pairs = prevSeis[id][i.fp];
    if (pairs.length) { (seisBy[id] = seisBy[id] || {})[i.fp] = pairs; sPaired++; }
  }
}
// sensor picture (tools/picture_lib.mjs, rules picture-v1): GPS interference cell, ships gone quiet or jumping, radiation near a
// nuclear site and internet outage signals beside the same reports, plus outage reports. GNSS days and IODA come from this
// repository; dark ships and radiation from their live branches (raw.githubusercontent.com). A source that cannot be read is
// named in pic_src and the pairings an earlier run made are kept.
const LIVE = "https://raw.githubusercontent.com/01shane89-jpg/AXIOM-APSAP/";
// The GPS interference map and ships gone quiet are owner-only (tools/locked.mjs, owner 2026-12-01), so this public picture no
// longer pairs them with reports: psrc.gnss stays empty and "ais" is not read.
const picSrc = [], psrc = { gnss: {} };
psrc.ioda = readJs("data/live/outages.js"); picSrc.push({ id: "ioda", ok: !!(psrc.ioda && psrc.ioda.items), asof: psrc.ioda && psrc.ioda.asof || "" });
for (const s of usable([{ id: "rad", url: LIVE + "live-rad/rad.json", nc: false }])) {
  try {
    const r = await fetch(s.url, { headers: { "user-agent": "AXIOM-OSAP/1.0 (situational awareness; sensor picture)" }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    psrc[s.id] = await r.json(); picSrc.push({ id: s.id, ok: true, built: String(psrc[s.id].built || "").slice(0, 16), nc: s.nc });
  } catch (e) { picSrc.push({ id: s.id, ok: false, error: String(e.message || e).slice(0, 120), nc: s.nc }); }
}
const picBy = {}, prevPic = prev.pic || {};
let pPaired = 0;
for (const [id, list] of Object.entries(items)) {
  for (const i of list) {
    if (!pic.wanted(i)) continue;
    // g (GPS interference) and a (ships) are owner-only now: dropped, including what earlier runs had paired
    const p0 = pic.mergePrev(pic.pictureFor(i, psrc, now), prevPic[id] && prevPic[id][i.fp]);
    if (p0) { delete p0.g; delete p0.a; }
    const p = p0 && Object.keys(p0).length ? p0 : null;
    if (p) { (picBy[id] = picBy[id] || {})[i.fp] = p; pPaired++; }
  }
}
const body = { schema: SCHEMA, rules: RULES, asof, src, by, skipped, seis: seisBy, seis_rules: seis.RULES, seis_asof: sAsof, seis_src: sSrc,
  pic: picBy, pic_rules: pic.RULES, pic_src: picSrc };
fs.mkdirSync(DIR, { recursive: true });
fs.writeFileSync(OUT, "window.OSAP_CF_SENSORS=" + JSON.stringify(body).replace(/<\//g, "<\\/") + ";\n");
// the story links: only reports whose link a Story coverage card carries now, so the file stays small
const LINKS = DIR + "/sensor-links.js", storyLinks = new Set();
// sealed story files this step cannot open would read as no stories: the links file is then left as it is
const shut = ["stories", "threads"].flatMap((sub) => unreadable(paidPath("data/live/" + sub)));
for (const sub of ["stories", "threads"]) {
  let files = []; try { files = fs.readdirSync(paidPath("data/live/" + sub)).filter((f) => /^[a-z]{2,3}\.js$/.test(f)); } catch (e) {}
  if (!files.length) shut.push(sub); // no files at all is a failed copy, not a quiet day
  for (const f of files) {
    const t = (() => { try { return readPaid(`${paidPath("data/live/" + sub)}/${f}`); } catch (e) { return ""; } })();
    let o = null; try { o = JSON.parse(t.slice(t.indexOf("=") + 1).trim().replace(/;\s*$/, "")); } catch (e) {}
    for (const c of (o && (o.stories || o.threads)) || []) for (const r of c.src || c.rows || []) if (r && typeof r[5] === "string") storyLinks.add(r[5]);
  }
}
const lk = { schema: "osap-cf-links/1", asof: new Date(now).toISOString().slice(0, 16).replace("T", " ") + "Z", by: {} };
for (const [id, list] of Object.entries(items)) {
  for (const i of list) {
    if (!eligible(i) || !i.link || !storyLinks.has(i.link)) continue;
    lk.by[i.link] = [id, i.fp, +i.geo.la.toFixed(4), +i.geo.lo.toFixed(4), String(i.date).slice(0, 16), i.geo.p, i.kind];
  }
}
if (shut.length) console.error(`story links: ${shut.length} story files or folders are missing or sealed and cannot be opened (is OSAP_TIER_KEY set?); links left as they were`);
else fs.writeFileSync(LINKS, "window.OSAP_CF_LINKS=" + JSON.stringify(lk).replace(/<\//g, "<\\/") + ";\n");
fs.writeFileSync(STATE, JSON.stringify({ asof, src, det, hist, sev, seis_asof: sAsof, seis_src: sSrc }) + "\n");
console.log(`story links: ${Object.keys(lk.by).length} strike reports carried by Story coverage cards`);
console.log(`sensors ${RULES}: ${elig.length} reports checked, ${paired} with heat nearby, ${Object.values(skipped).reduce((a, b) => a + b, 0)} persistent left out; ` +
  `picture ${pic.RULES}: ${pPaired} reports with a reading (${picSrc.map((x) => x.id + (x.ok ? "" : " unread")).join(", ")}); ` +
  `seismic ${seis.RULES}: ${sPaired} reports with an event nearby, ${sDeep} deep events left out, kept ${sev.length} events (${sDue ? sSrc.map((s) => s.net + (s.ok ? " " + s.rows : " failed: " + s.error)).join(", ") : "not due"}); ` +
  `FIRMS ${due ? src.map((s) => s.sat + (s.ok ? " " + s.rows : " failed: " + s.error)).join(", ") : "not due (read " + asof + ")"}; kept ${det.length} detections, ${Object.keys(hist).length} cells`);
