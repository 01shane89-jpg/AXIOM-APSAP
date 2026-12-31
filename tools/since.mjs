// Since when? (rules since-v1, method in tools/since_lib.mjs): the "first in 65 years" and "worst since 2006" lines in the
// headlines OSAP holds, put together by event, with the year each outlet points back to and the ones that differ.
// Run by .github/workflows/refresh-flood.yml after tools/news_index.mjs, from the index day files. A projection only: it holds
// nothing of its own and is rebuilt from the index every run. No network, no AI. Logs carry counts only, never a headline.
// Writes data/live/since.js (window.OSAP_SINCE), read by Today (assets/osap-since.js).
// SINCE_NOW=<ISO time> builds as of that time; SINCE_IX and SINCE_OUT move the input folder and the output file (for tests).
import fs from "node:fs";
import { compileRelevance, relevance } from "./topics_lib.mjs";
import { COMMERCIAL } from "./nc_strip.mjs";
import { SSCHEMA, RULES, DAYS, build } from "./since_lib.mjs";

const DIR = process.env.SINCE_IX || "data/live/news-index", OUT = process.env.SINCE_OUT || "data/live/since.js";
const now = process.env.SINCE_NOW ? Date.parse(process.env.SINCE_NOW) : Date.now(), from = now - DAYS * 864e5;
const JS_HEAD = /^window\.\w+=window\.\w+\|\|\{\};window\.\w+\["[^"]+"\]=/;
const rows = [];
let read = 0, bad = 0;
for (const f of fs.existsSync(DIR) ? fs.readdirSync(DIR).sort() : []) {
  const m = f.match(/^(\d{4}-\d{2}-\d{2})\.js$/);
  if (!m || Date.parse(m[1] + "T23:59:59Z") < from || Date.parse(m[1] + "T00:00:00Z") > now) continue;
  let day;
  try { const t = fs.readFileSync(DIR + "/" + f, "utf8"), h = t.match(JS_HEAD); day = JSON.parse(t.slice(h ? h[0].length : 0).trim().replace(/;$/, "")); }
  catch (e) { bad++; console.error("index day unreadable:", f, e.message); continue; }
  read++;
  for (const r of Array.isArray(day) ? day : []) {
    const t = Array.isArray(r) && r[1] ? Date.parse(String(r[1]).slice(0, 16) + "Z") : NaN;
    if (t >= from && t <= now && !(COMMERCIAL && String(r[7] || "").includes("n"))) rows.push(r);
  }
}
// nothing read is a fault upstream, not "no claims": the last good file stays
if (!read) { console.error("since: no index day could be read; nothing changed"); process.exit(1); }
const R = compileRelevance(JSON.parse(fs.readFileSync("tools/relevance.json", "utf8")));
const claims = build(rows, (t) => relevance(R, t) === "drop");
const out = { schema: SSCHEMA, rules: RULES, asof: new Date(now).toISOString().slice(0, 16) + "Z", days: DAYS, read, unread: bad, claims };
fs.writeFileSync(OUT, "window.OSAP_SINCE=" + JSON.stringify(out).replace(/<\//g, "<\\/") + ";\n");
console.log(`since when: ${rows.length} index rows, ${claims.length} claims two or more outlets make, ${claims.filter((c) => c.differ).length} where the years differ`);
