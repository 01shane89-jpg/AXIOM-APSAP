// Home vs abroad (rules hva-v2, method in tools/homeabroad_lib.mjs): for each outlet OSAP reads in both its home language and
// English, which countries and subjects take a clearly bigger share of one edition than the other over the last 7 days.
// Run by .github/workflows/refresh-flood.yml after tools/news_index.mjs, from the index day files. A projection only: it holds
// nothing of its own and is rebuilt from the index every run. No network and no AI: the home headlines are read through the
// machine translation the index already holds. Logs carry counts only, never a headline.
// Writes data/live/homeabroad.js (window.OSAP_HOMEABROAD), read by Today (assets/osap-homeabroad.js).
// HVA_NOW=<ISO time> builds as of that time; HVA_IX and HVA_OUT move the input folder and the output file (for tests).
import fs from "node:fs";
import { COUNTRIES } from "./geo_cc.mjs";
import { countriesNamed, compileTopics, topicsOf } from "./topics_lib.mjs";
import { compileViews, viewsOf } from "./view_reports_lib.mjs";
import { RULES, DAYS, MIN_DAYS, MIN_N, MIN_HITS, RATIO, Z, SUBJECTS, build } from "./homeabroad_lib.mjs";

const DIR = process.env.HVA_IX || "data/live/news-index", OUT = process.env.HVA_OUT || "data/live/homeabroad.js";
const now = process.env.HVA_NOW ? Date.parse(process.env.HVA_NOW) : Date.now(), from = now - DAYS * 864e5;
const JS_HEAD = /^window\.\w+=window\.\w+\|\|\{\};window\.\w+\["[^"]+"\]=/;
const rows = [];
for (const f of fs.existsSync(DIR) ? fs.readdirSync(DIR).sort() : []) {
  const m = f.match(/^(\d{4}-\d{2}-\d{2})\.js$/);
  if (!m || Date.parse(m[1] + "T23:59:59Z") < from || Date.parse(m[1] + "T00:00:00Z") > now) continue;
  let day;
  try { const t = fs.readFileSync(DIR + "/" + f, "utf8"), h = t.match(JS_HEAD); day = JSON.parse(t.slice(h ? h[0].length : 0).trim().replace(/;$/, "")); }
  catch (e) { console.error("index day unreadable:", f, e.message); continue; }
  for (const r of Array.isArray(day) ? day : []) {
    const t = Array.isArray(r) && r[1] ? Date.parse(String(r[1]).slice(0, 16) + "Z") : NaN;
    if (t >= from && t <= now) rows.push(r);
  }
}
const named = (text) => countriesNamed(COUNTRIES, text);
const T = compileTopics(JSON.parse(fs.readFileSync("tools/topics.json", "utf8")).topics), V = compileViews(JSON.parse(fs.readFileSync("tools/view_reports.json", "utf8")));
// the subjects' general words only: a country's own extra words (by_country) are written for its English press and would make
// every headline of a desk that covers one subject (Yonhap's North Korea desk) count under it
const subjectsOf = (text) => viewsOf(V, text, [], topicsOf(T, text, []));
const { pairs } = build(rows, named, subjectsOf);
const names = Object.fromEntries(COUNTRIES.filter((c) => c && c.id && c.name).map((c) => [c.id, c.name]));
const used = new Set(pairs.flatMap((p) => [...p.more_home, ...p.more_abroad]).map((x) => x.f));
const out = {
  schema: "osap-homeabroad/1", rules: RULES, asof: new Date(now).toISOString().slice(0, 16) + "Z", days: DAYS,
  limits: { min_days: MIN_DAYS, min_n: MIN_N, min_hits: MIN_HITS, ratio: RATIO, z: Z },
  labels: Object.fromEntries([...used].map((f) => [f, f.startsWith("c:") ? names[f.slice(2)] || f.slice(2).toUpperCase() : SUBJECTS[f.slice(2)] || f.slice(2)])),
  pairs
};
fs.writeFileSync(OUT, "window.OSAP_HOMEABROAD=" + JSON.stringify(out) + ";\n");
console.log(`home vs abroad: ${rows.length} index rows, ${pairs.length} pairs seen, ${pairs.filter((p) => p.ready).length} with enough headlines on both sides`);
for (const p of pairs) console.log(`  ${p.id}: home ${p.home.n} (+${p.home.unread} unread), abroad ${p.abroad.n}; bigger at home ${p.more_home.length}, bigger abroad ${p.more_abroad.length}`);
