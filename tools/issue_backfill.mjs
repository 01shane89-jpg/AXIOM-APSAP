// Fill an issue data set's earlier days from the news archive (docs/NEWS-ARCHIVE.md: one gzip per day, GitHub releases). Run once
// when a set is added to tools/issue_sets.json, or to rebuild one: the news index itself holds only about 30 days. It writes the
// matches to tools/issue_seed/<set id>.json; every refresh (tools/refresh_layerfeed.mjs) tests them again and drops those out of the
// window, so a seed older than the set's "days" can be deleted.
// Usage: node tools/issue_backfill.mjs <set id> <folder of news-YYYY-MM-DD.json.gz files>
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { compile, selfCheck, pick, isOwn } from "./issue_lib.mjs";
const [, , id, dir] = process.argv;
const s = JSON.parse(fs.readFileSync(new URL("./issue_sets.json", import.meta.url), "utf8")).sets.find((x) => x.id === id);
if (!s || !dir) { console.error("usage: node tools/issue_backfill.mjs <set id> <folder>"); process.exit(1); }
const wrong = selfCheck(s); if (wrong.length) { console.error(wrong.join("\n")); process.exit(1); }
const rule = compile(s), rows = [];
for (const f of fs.readdirSync(dir).filter((f) => /^news-\d{4}-\d\d-\d\d\.json\.gz$/.test(f)))
  for (const r of JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, f)))).rows)
    if (String(r[0]).split(",").some((c) => s.from.includes(c)) && r[5] && rule(r[2] + " \n " + (r[3] || ""), isOwn(s, r[0]))) rows.push(r);
const items = pick(s, rows, [], () => null, Date.now());
fs.mkdirSync(new URL("./issue_seed/", import.meta.url), { recursive: true });
fs.writeFileSync(new URL("./issue_seed/" + id + ".json", import.meta.url), "[\n" + items.map((i) => JSON.stringify(i)).join(",\n") + "\n]\n");
console.log(`${id}: ${items.length} earlier reports, ${items.length ? items[items.length - 1].d.slice(0, 10) + " to " + items[0].d.slice(0, 10) : "none"}`);
