// Suomi NPP (2 Nov 2026) and Terra (1 Dec 2026) stopped for good, and OSAP went on asking NASA for them: the Daily satellite base map
// and a country's NASA true color and heat layers drew nothing. No live layer may name them. assets/osap-sat.js may, because its
// picker opens past days, but only with the satellite's last full day beside the name. assets/osap-heatdates.js the same.
// Run from the repo root: node tests/gibs_ended.test.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
const ENDED = /(?:VIIRS_SNPP|MODIS_Terra)_\w+/g;
for (const f of ["index.html", ...readdirSync("assets").filter((n) => n.endsWith(".js")).map((n) => "assets/" + n)]) {
  const src = readFileSync(f, "utf8"), hits = src.match(ENDED) || [];
  if (f === "assets/osap-heatdates.js") {   // heat detections by date opens past days too, and asks a satellite only up to its "to" day
    assert.ok(hits.length, "the date picker still offers the past days");
    for (const id of hits) assert.match(src, new RegExp('layer: "' + id + '",[^}]* to: "\\d{4}-\\d{2}-\\d{2}"'), id + " carries its last day");
    continue;
  }
  if (f !== "assets/osap-sat.js") { assert.deepEqual(hits, [], f + " asks for a satellite that has stopped"); continue; }
  assert.ok(hits.length, "the picker still offers the past days");
  for (const id of hits) assert.match(src, new RegExp('\\["' + id + '", "[^"]+", "\\d{4}-\\d{2}-\\d{2}"\\]'), id + " carries its last day");
}
console.log("ok: no live layer uses a stopped satellite");
