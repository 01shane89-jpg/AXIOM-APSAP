// Makes tools/darkships_planted.json.gz (planted-v1, see tools/darkships_planted.mjs) from Fintraffic Digitraffic snapshots
// recorded every five minutes: DIR holds <YYYYMMDDTHHMMZ>.loc.json.gz (/api/ais/v1/locations) and .meta.json.gz (/api/ais/v1/vessels).
//   node tools/make_darkships_planted.mjs DIR [FROM_ISO]
// Picks a target in the "finland" box heard under way in every snapshot from FROM (default: the first snapshot) for PRE_MIN
// minutes before the cut and AFTER_H hours after it, keeps the ships within PAD degrees of its path, replaces MMSIs by stand-ins,
// drops names, IMOs and destinations, and keeps the first target whose replay flags with the reports removed and does not flag
// with them kept (runPlanted ok). Prints counts only.
import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";
import { fromDigitraffic } from "./ais_sources.mjs";
import { BOXES, inBox, FRESH_MIN, QUIET_H } from "./darkships_lib.mjs";
import { runPlanted, PLANTED, PLANTED_FILE } from "./darkships_planted.mjs";

const [DIR, FROM] = process.argv.slice(2);
if (!DIR) { console.error("usage: node tools/make_darkships_planted.mjs DIR [FROM_ISO]"); process.exit(2); }
const PRE_MIN = 45, AFTER_H = QUIET_H + 0.4, PAD = 0.6, MIN_KN = 8;
const box = BOXES.find((b) => b[0] === "finland");
const tOf = (f) => Date.parse(f.slice(0, 4) + "-" + f.slice(4, 6) + "-" + f.slice(6, 8) + "T" + f.slice(9, 11) + ":" + f.slice(11, 13) + ":00Z") + 30e3;
const rd = (f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, f))));
const from = FROM ? Date.parse(FROM) : 0;
const snaps = fs.readdirSync(DIR).filter((f) => f.endsWith(".loc.json.gz")).sort().map((f) => ({ f, now: tOf(f) })).filter((s) => s.now >= from);
const need = Math.ceil((PRE_MIN + AFTER_H * 60) / 5) + 1;
if (snaps.length < need) { console.error("need " + need + " snapshots after FROM, have " + snaps.length); process.exit(1); }
const S = snaps.slice(0, need).map((s) => {
  let meta = null; try { meta = rd(s.f.replace(".loc.", ".meta.")); } catch (e) { /* identity times missing in this snapshot */ }
  const rows = fromDigitraffic(rd(s.f), meta).map((x) => ({ m: x.properties.mmsi, la: x.geometry.coordinates[1], lo: x.geometry.coordinates[0], t: Date.parse(x.properties.seen),
    sog: x.properties.sog, cog: x.properties.cog, nav: x.properties.nav_status, type: x.properties.type, idt: x.properties.id_seen ? Date.parse(x.properties.id_seen) : null }))
    .filter((r) => s.now - r.t <= FRESH_MIN * 60e3 && r.t <= s.now);
  return { now: s.now, rows };
});
const cutAt = S[0].now + PRE_MIN * 60e3, ki = S.findIndex((s) => s.now >= cutAt);
// candidates: heard in the box, under way, in every snapshot of the window, with a report in every 15 minutes
const byShip = (s) => new Map(s.rows.map((r) => [r.m, r]));
const maps = S.map(byShip);
const cands = [...maps[0].keys()].filter((m) => /^[2-7]\d{8}$/.test(m) && maps.every((mp) => { const r = mp.get(m); return r && inBox(box, r.la, r.lo) && r.sog >= MIN_KN && r.nav !== 1 && r.nav !== 5; }));
console.log("snapshots " + S.length + ", candidates " + cands.length);
for (const target of cands) {
  const tr = maps.map((mp) => mp.get(target));
  const la0 = Math.min(...tr.map((r) => r.la)) - PAD, la1 = Math.max(...tr.map((r) => r.la)) + PAD, lo0 = Math.min(...tr.map((r) => r.lo)) - PAD * 2, lo1 = Math.max(...tr.map((r) => r.lo)) + PAD * 2;
  const ids = new Map([[target, "200000001"]]); let n = 2;
  const sid = (m) => { if (!ids.has(m)) ids.set(m, String(200000000 + n++)); return ids.get(m); };
  const t0 = Math.floor(S[0].now / 1000) - 3600, cut = Math.floor(S[ki - 1].now / 1000) - t0; // cut just after the last report kept
  const c = { v: PLANTED, src: "Fintraffic / digitraffic.fi, CC BY 4.0 (https://www.digitraffic.fi/en/marine-traffic/); OSAP planted silence, stand-in MMSIs",
    made: new Date().toISOString().slice(0, 10), box: "finland", t0, cut, target: "200000001",
    sweeps: S.map((s) => ({ t: Math.round(s.now / 1000) - t0, rows: s.rows.filter((r) => r.la >= la0 && r.la <= la1 && r.lo >= lo0 && r.lo <= lo1 && /^[2-7]\d{8}$/.test(r.m))
      .map((r) => [sid(r.m), +r.la.toFixed(4), +r.lo.toFixed(4), Math.round(r.t / 1000) - t0, r.sog, r.cog, r.nav, r.type || 0, r.idt ? Math.round(r.idt / 1000) - t0 : null]) })) };
  const res = runPlanted(c);
  if (!res.ok) continue;
  fs.writeFileSync(PLANTED_FILE, zlib.gzipSync(JSON.stringify(c)));
  console.log("planted case written: " + c.sweeps.length + " sweeps, " + ids.size + " ships, " + c.sweeps.reduce((a, s) => a + s.rows.length, 0) + " rows, " + fs.statSync(PLANTED_FILE).size + " bytes; replay " + JSON.stringify(res));
  process.exit(0);
}
console.log("no candidate gave a flag with its reports removed and none with them kept");
process.exit(1);
