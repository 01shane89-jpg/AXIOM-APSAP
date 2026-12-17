// Builds the incident registry (tools/incident_registry_lib.mjs, rules incidents-v1) from the shipping-incident lists in
// data/live/maritime.js (window.ASAP_MAR.asam, tools/refresh_more.mjs) and the registry's own earlier file, into
// data/live/incidents/maritime.js (window.OSAP_INCIDENTS). Run by .github/workflows/refresh-flood.yml after the maritime feeds,
// or by hand with Node 20+ from the repo root. No network. Logs carry counts only.
// The registry is the source lists as OSAP has seen them over time: delete the file and the next run starts again from the
// lists as they stand (records the sources have dropped are then gone, as they would be from the sources).
//   INCIDENTS_MAR (default data/live/maritime.js), INCIDENTS_OUT (data/live/incidents/maritime.js), INCIDENTS_NOW (now)
import fs from "node:fs";
import path from "node:path";
import { merge } from "./incident_registry_lib.mjs";
import { COMMERCIAL } from "./nc_strip.mjs";

const MAR = process.env.INCIDENTS_MAR || "data/live/maritime.js", OUT = process.env.INCIDENTS_OUT || "data/live/incidents/maritime.js";
const NOW = process.env.INCIDENTS_NOW || new Date().toISOString();
const readJs = (f) => { const t = fs.readFileSync(f, "utf8"); return JSON.parse(t.slice(t.indexOf("=") + 1).trim().replace(/;\s*$/, "")); };
let mar = null, prev = null;
try { mar = readJs(MAR); } catch (e) { console.error("incidents: no maritime lists (" + e.message + "); registry left as it is"); process.exit(0); }
try { prev = readJs(OUT); } catch (e) { prev = null; }
// a source that failed this run keeps its records as they were (on_list false), so a feed outage never looks like a removal
const reg = merge(prev, mar.asam, NOW, COMMERCIAL);
reg.lists = (mar.status || []).map((s) => ({ source: String(s.source || ""), ok: !!s.ok, n: s.n || 0 }));
reg.lists_asof = String(mar.asof || "");
// what a run may change on a record: its account (fp), whether it is listed, and the checks OSAP adds (a position check or a
// superseded mark from a newer rule must reach the file even when the source changed nothing)
const sig = (r) => [r.id, r.fp, r.on_list, r.pos_check ? r.pos_check.off_nm : null, r.superseded_by || null];
// unchanged sources, unchanged file: asof moves only when a record does, so a quiet run commits nothing
if (prev && !reg.count.added && !reg.count.changed && JSON.stringify(prev.incidents.map(sig)) === JSON.stringify(reg.incidents.map(sig))) {
  console.log(`incidents: no change (${reg.incidents.length} records, ${reg.count.listed_now} on the source lists)`);
  process.exit(0);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, "window.OSAP_INCIDENTS=" + JSON.stringify(reg).replace(/<\//g, "<\\/") + ";\n");
console.log(`incidents: ${reg.incidents.length} records (${reg.count.listed_now} on the source lists now, ${reg.count.added} new, ${reg.count.changed} changed) -> ${OUT}`);
