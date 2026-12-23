// Build the rainbow reference database's seed file from the calibration bench (docs/S2PLANES_CALIBRATION.md) and seal it for
// the owner key, so the public repository holds only ciphertext (tools/seal_owner.mjs; served opened to the owner alone by
// netlify/edge-functions/osap-data.js, tools/locked.mjs "planeref").
//   node tools/planeref_seed.mjs BENCH.json data/locked/planeref-seed.json
// BENCH.json: { rows: [...matched finds...], passes: [...pass summaries...], bench: "what produced it" }. Every row goes through
// the same check as a row the owner adds by hand (tools/planeref.mjs cleanRow): only matched finds with measurements, an ICAO
// type and a hex; only listed fields. Rows marked by: "bench".
import fs from "node:fs";
import { cleanRow } from "./planeref.mjs";
import { sealFiles } from "./seal_owner.mjs";
const [inp, out] = process.argv.slice(2);
if (!inp || !out) { console.error("usage: node tools/planeref_seed.mjs BENCH.json OUT.json"); process.exit(2); }
const B = JSON.parse(fs.readFileSync(inp, "utf8")), rows = [], seen = new Set();
let refused = 0;
for (const r of B.rows || []) {
  try { const c = await cleanRow(Object.assign({}, r, { by: "bench" })); if (!seen.has(c.id)) { seen.add(c.id); rows.push(c); } } catch (e) { refused++; }
}
const passes = (B.passes || []).slice(0, 3000).map((p) => ({ item: String(p.item || "").slice(0, 60), t: String(p.t || "").slice(0, 30), sensor: String(p.sensor || "").slice(0, 20), rules: String(p.rules || "").slice(0, 30),
  heard: (p.heard || []).slice(0, 400).map((h) => ({ type: /^[A-Z0-9]{2,4}$/.test(h.type || "") ? h.type : "", mil: h.mil ? 1 : 0, alt: typeof h.alt === "number" ? Math.round(h.alt) : null, found: h.found ? 1 : 0, scl: typeof h.scl === "number" ? h.scl : null })) }));
fs.writeFileSync(out, JSON.stringify({ schema: "osap-planeref-seed/1", bench: String(B.bench || "").slice(0, 300), built: new Date().toISOString(), rows, passes }));
await sealFiles([out]);
console.log(`seed: ${rows.length} rows (${refused} refused), ${passes.length} passes, sealed ${out}`);
