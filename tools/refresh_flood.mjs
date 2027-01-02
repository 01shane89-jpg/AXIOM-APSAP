// Hourly flood snapshot refresh (run by .github/workflows/refresh-flood.yml, or by hand with Node 18+).
// Pulls the same two ThaiWater feeds the page's Refresh button uses and rewrites
// data/thailand/flood-live-snapshot.js: stations, rain, over, asof and built change;
// warnings are rebuilt from those gauges and the Thai Meteorological Department warnings in data/live/warnings.js
// (tools/flood_warnings.mjs), and the ones replaced move to archive; exposure and province bulletins are kept as they were.
// Exit codes: 0 = snapshot updated or unchanged, 1 = feed failed (the old snapshot is left untouched).
import fs from "node:fs";
import { buildWarnings, archiveOf } from "./flood_warnings.mjs";
import { clientFor } from "./client_name.mjs";

const TW = "https://api-v3.thaiwater.net/api/v1/thaiwater30/public/";
const FILE = "data/thailand/flood-live-snapshot.js";
const TIMEOUT = 30000;

async function getJSON(path) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const r = await fetch(TW + path, { signal: ctl.signal, headers: { "user-agent": clientFor(TW + path) } });
    if (!r.ok) throw new Error(path + " HTTP " + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
// same field mapping as pullStations() / pullRain() in the page
function pullStations(wl) {
  const out = [];
  for (const r of wl) {
    const st = r.station || {}, g = r.geocode || {};
    const lat = parseFloat(st.tele_station_lat), lon = parseFloat(st.tele_station_long);
    if (!isFinite(lat) || !isFinite(lon) || r.situation_level == null) continue;
    const n = st.tele_station_name || {}, ag = (r.agency || {}).agency_shortname || {}, bs = (r.basin || {}).basin_name || {};
    out.push({ n: n.en || n.th || "Gauge", p: (g.province_name || {}).en || "", a: (g.amphoe_name || {}).en || "",
      lv: r.situation_level, msl: parseFloat(r.waterlevel_msl), d: parseFloat(r.diff_wl_bank),
      t: r.waterlevel_datetime, ag: ag.en || ag.th || "", b: bs.en || bs.th || "", lat, lon });
  }
  return out;
}
function pullRain(rn) {
  const out = [];
  for (const r of rn) {
    const st = r.station || {}, g = r.geocode || {}, mm = parseFloat(r.rain_24h);
    const lat = parseFloat(st.tele_station_lat), lon = parseFloat(st.tele_station_long);
    if (!isFinite(lat) || !isFinite(lon) || !(mm >= 60)) continue;
    const n = st.tele_station_name || {};
    out.push({ n: n.en || n.th || "", p: (g.province_name || {}).en || "", a: (g.amphoe_name || {}).en || "",
      mm, h1: parseFloat(r.rain_1h) || 0, t: r.rainfall_datetime, lat, lon });
  }
  return out.sort((a, b) => b.mm - a.mm);
}
const clean = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === "number" && !isFinite(v) ? null : v)));

try {
  const src = fs.readFileSync(FILE, "utf8");
  const LIVE = JSON.parse(src.slice(src.indexOf("=") + 1).trim().replace(/;$/, ""));
  const [wl, rn] = await Promise.all([getJSON("waterlevel_load"), getJSON("rain_24h")]);
  const stations = pullStations(wl.waterlevel_data.data), rain = pullRain(rn.data);
  if (stations.length < 100) throw new Error("feed returned only " + stations.length + " stations");
  const over = stations.map((s, i) => (s.lv === 5 ? i : -1)).filter((i) => i >= 0)
    .sort((a, b) => (stations[b].d || 0) - (stations[a].d || 0));
  // ThaiWater times are Bangkok local (UTC+7). A gauge with a clock set ahead (seen 13 Nov: "2026-11-15 00:00"
  // a day early) would pin asof in the future, so every later run said "unchanged" and the snapshot went stale.
  // Readings more than an hour ahead of Bangkok time don't count toward asof.
  const limit = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
  const asof = stations.reduce((m, s) => (s.t && s.t <= limit && s.t > m ? s.t : m), "");
  // official warnings come from the hourly warnings step's last file (a failed read leaves only the gauge lines)
  let tmd = [];
  try { const w = fs.readFileSync("data/live/warnings.js", "utf8"); tmd = (JSON.parse(w.slice(w.indexOf("=") + 1).trim().replace(/;$/, "")).items || {}).th || []; }
  catch (e) { console.error("warnings.js not read: " + e.message); }
  const warnings = buildWarnings({ stations, rain, over, asof, tmd });
  // warnings that leave the list are kept in the archive at their own dates (the page's reports list shows them by period)
  const archive = archiveOf(LIVE.warnings, LIVE.archive, warnings);
  if (asof === LIVE.asof && JSON.stringify(warnings) === JSON.stringify(LIVE.warnings)) { console.log("unchanged: newest gauge reading is still " + asof); process.exit(0); }
  Object.assign(LIVE, clean({ stations, rain, over, asof, warnings, archive }), { built: new Date().toISOString().slice(0, 16).replace("T", " ") + "Z" });
  fs.writeFileSync(FILE, "window.LIVE=" + JSON.stringify(LIVE) + ";\n");
  console.log(`updated: ${stations.length} gauges, ${over.length} over the bank, ${rain.length} rain stations >= 60 mm, ${warnings.length} warning entries, as of ${asof}`);
} catch (e) {
  console.error("flood refresh failed, snapshot left as it was: " + (e.message || e));
  process.exit(1);
}
