// How hard the ground shook (rules in tools/shake_lib.mjs, "shake-v1"). One run: reads the USGS list of earthquakes of magnitude
// 5 and up with a ShakeMap from the last 30 days, and for each new or revised one draws its intensity areas.
// Run by .github/workflows/refresh-shake.yml, or by hand with Node 20+ from the repo root:
//   node tools/refresh_shake.mjs OUT_DIR [PREV_DIR]
// PREV_DIR holds the last published shake.json: an event USGS has not touched since is taken from it, not fetched again.
//   shake.json { schema, rules, built, days, minMag, src, counts, missed: [id],
//     events: [{ id, mag, place, t, dep (km), la, lo, url, alert (PAGER colour), tsu, rev, upd,
//       sm: { v, code, at, review, land (strongest on land), max (strongest anywhere on the map) },
//       bands: [{ m: 4..10, r: [[[lon, lat], ...], ...] }] }] }     newest first; bands: fill the rings of one m together, even-odd
// Rebuildable: delete shake.json and the next run reads all 30 days again. An event whose ShakeMap could not be read keeps its last
// published shaking and is named in missed. The run fails (red) when the list is empty: the world has about 100 such earthquakes a
// month, so none means the source or this job broke, not a quiet month.
import fs from "node:fs";
import path from "node:path";
import { RULES, SCHEMA, SOURCE, DAYS, MIN_MAG, listUrl, eventOf, pickShake, bands } from "./shake_lib.mjs";
import { clientFor } from "./client_name.mjs";

const [OUT, PREV] = process.argv.slice(2);
if (!OUT) { console.error("usage: node tools/refresh_shake.mjs OUT_DIR [PREV_DIR]"); process.exit(2); }
const now = Date.now();
let prev = null;
try { prev = PREV && JSON.parse(fs.readFileSync(path.join(PREV, "shake.json"), "utf8")); } catch (e) { prev = null; }
const old = new Map(prev && prev.rules === RULES && prev.schema === SCHEMA ? prev.events.map((e) => [e.id, e]) : []);

async function get(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: { "user-agent": clientFor(url), accept: "application/json" }, signal: AbortSignal.timeout(45000) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } catch (e) { if (i >= tries) throw e; await new Promise((ok) => setTimeout(ok, 2000 * i)); }
  }
}
const say = (e) => String((e && e.message) || e).slice(0, 160);

let list;
try { list = await get(listUrl(now)); if (!Array.isArray(list.features)) throw new Error("unexpected answer"); }
catch (e) { console.error("USGS list failed: " + say(e)); process.exit(1); }
const todo = list.features.map((f) => [eventOf(f), f.properties && f.properties.detail]).filter((x) => x[0]);
if (!todo.length) { console.error("USGS lists no earthquake of magnitude " + MIN_MAG + "+ with a ShakeMap in " + DAYS + " days: treated as a fault, nothing published"); process.exit(1); }

const events = [], missed = []; let read = 0, kept = 0, none = 0;
async function one([ev, detail]) {
  const was = old.get(ev.id);
  if (was && was.upd === ev.upd) { kept++; events.push(was); return; }
  try {
    if (!/^https:\/\/earthquake\.usgs\.gov\//.test(detail || "")) throw new Error("no detail address");
    const sm = pickShake(await get(detail));
    if (!sm) { none++; return; } // withdrawn, or no intensity grid
    if (was && was.sm.code === sm.code) { kept++; events.push({ ...ev, sm: was.sm, bands: was.bands }); return; }
    const { grid, ...meta } = sm;
    if (!/^https:\/\/earthquake\.usgs\.gov\//.test(grid)) throw new Error("unexpected grid address");
    events.push({ ...ev, sm: meta, bands: bands(await get(grid)) }); read++;
  } catch (e) {
    missed.push(ev.id); console.error(ev.id + " failed: " + say(e));
    if (was) events.push({ ...ev, upd: was.upd, sm: was.sm, bands: was.bands }); // upd stays old, so the next run tries again
  }
}
const q = todo.slice(); await Promise.all(Array.from({ length: 4 }, async () => { while (q.length) await one(q.shift()); }));
if (missed.length > todo.length / 2) { console.error(missed.length + " of " + todo.length + " ShakeMaps could not be read: nothing published"); process.exit(1); }
events.sort((a, b) => (a.t < b.t ? 1 : a.t > b.t ? -1 : a.id < b.id ? -1 : 1));
const counts = { events: events.length, felt: events.filter((e) => e.bands.length).length, strong: events.filter((e) => e.sm.land >= 5.5).length };
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "shake.json"), JSON.stringify({ schema: SCHEMA, rules: RULES, built: new Date(now).toISOString(), days: DAYS, minMag: MIN_MAG, src: SOURCE, counts, missed, events }) + "\n");
console.log(`shake ${RULES}: ${todo.length} listed, ${read} read, ${kept} unchanged, ${none} without a usable ShakeMap, ${missed.length} failed; ` +
  `${counts.felt} with intensity IV or more somewhere, ${counts.strong} with VI or more on land`);
