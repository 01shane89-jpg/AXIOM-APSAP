// Builds the entity index (tools/entity_index_lib.mjs) from the news index on disk, hourly (.github/workflows/refresh-entities.yml):
//   node tools/refresh_entities.mjs <out dir>
// writes _index.json (how many reports name each entity) and 00.json to 3f.json (each entity's days, countries and newest reports).
// Fails, publishing nothing, when the build proves it did not work (whyNot), so a silent zero never replaces a good index.
import fs from "node:fs";
import path from "node:path";
import { build, whyNot, INPUTS } from "./entity_index_lib.mjs";

const [CAT, NEWS, HIDDEN] = INPUTS, OUT = process.argv[2];
if (!OUT) { console.error("refresh_entities: say where to write"); process.exit(2); }
const catalogue = JSON.parse(fs.readFileSync(CAT, "utf8")), hidden = JSON.parse(fs.readFileSync(HIDDEN, "utf8")).hidden || [];
function* rows() {
  for (const f of fs.readdirSync(NEWS).filter((x) => /^\d{4}-\d\d-\d\d\.js$/.test(x)).sort().reverse()) {
    const t = fs.readFileSync(path.join(NEWS, f), "utf8");
    yield* JSON.parse(t.slice(t.indexOf("]=") + 2).trim().replace(/;$/, ""));
  }
}
const out = build(catalogue, rows(), { hidden }), no = whyNot(out, catalogue);
if (no) { console.error("::error::refresh_entities: not published: " + no); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "_index.json"), JSON.stringify(out.index));
let bytes = 0;
for (const [k, s] of Object.entries(out.shards)) { const t = JSON.stringify(s); bytes += t.length; fs.writeFileSync(path.join(OUT, k + ".json"), t); }
console.log(`refresh_entities: ${out.read} reports read, ${out.named} name an entity, ${Object.keys(out.index.n).length} entities, ${Math.round(bytes / 1e6)} MB in ${Object.keys(out.shards).length} files`);
