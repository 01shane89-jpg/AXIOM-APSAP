// Layer feed: keeps every country's map layers current between research passes (docs/LAYER-FEED.md).
// Reads the news pool's search index (data/live/news-index/<day>.js, tools/news_index.mjs), which already tags each headline
// with the tabs it belongs to (tools/view_reports.json), and writes one file per country, data/live/layerfeed/<cc>.js
// (window.OSAP_LAYERFEED), with the newest tagged headlines per layer. The page shows them in that layer as automatic reports:
// sorted by machine from the headline's words, not reviewed, never added to a layer's totals and never mixed into the curated
// records in data/layers/. A pin comes only from the place the news job already matched (data/history/<cc>.js "geo").
// Issue data sets (tools/issue_sets.json, owner 23 Dec 2026): a country's layer on one named problem has its own tighter rule,
// may read its neighbors' headlines too, and keeps 90 days. The index holds about 30, so earlier matches are carried over from
// the last file and tested against the rule again on every run; tools/issue_backfill.mjs reads the days before that from the news archive.
// Each set reports its own state (ok, noinput, failed), so a run that finds nothing or cannot run says so on the page.
// Rebuildable at any time from those files; holds nothing of its own. No network. Run after tools/news_index.mjs.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { compile, selfCheck, pick, isOwn } from "./issue_lib.mjs";

const DAYS = Number(process.env.LAYERFEED_DAYS || 30), PER_LAYER = Number(process.env.LAYERFEED_PER_LAYER || 40);
const IX = "data/live/news-index", OUT = "data/live/layerfeed";
// a headline goes to one layer only: the first of its tabs in this order (violence before hazards, hazards before weather).
// protest, migration and politics (2026-11-14) are the feed-only topics: unrest after violence, politics last before the weather
const ORDER = ["insurgency", "border", "protest", "crime", "scam", "aml", "migration", "safety", "health", "transport", "infra", "flood", "politics", "weather"];
// Thailand's southern insurgency has its own live reporting (tools/refresh_deepsouth.mjs)
const SKIP = { th: new Set(["insurgency"]) };
const stamp = new Date().toISOString().slice(0, 16).replace("T", " ") + "Z";
const cutoff = new Date(Date.now() - DAYS * 864e5).toISOString().slice(0, 16);
const HEAD = /^(?:window\.\w+=window\.\w+\|\|\{\};)?window\.\w+(?:\["[^"]+"\])?=/;
const readJs = (f) => { const t = fs.readFileSync(f, "utf8"); return JSON.parse(t.slice(t.match(HEAD)[0].length).trim().replace(/;$/, "")); };

if (!fs.existsSync(IX)) { console.error("layer feed: no news index (run tools/news_index.mjs first)"); process.exit(1); }
const CFG = process.env.ISSUE_SETS || fileURLToPath(new URL("./issue_sets.json", import.meta.url));
const SETS = JSON.parse(fs.readFileSync(CFG, "utf8")).sets.map((s) => ({ ...s, rule: compile(s), wrong: selfCheck(s), rows: [], read: 0 }));
const isSet = (cc, layer) => SETS.some((s) => s.cc === cc && s.layer === layer);
const dayAgo = new Date(Date.now() - 864e5).toISOString().slice(0, 16);
const by = {};   // cc -> layer -> rows
let rows = 0;
for (const f of fs.readdirSync(IX).filter((f) => /^\d{4}-\d{2}-\d{2}\.js$/.test(f) && f.slice(0, 10) >= cutoff.slice(0, 10))) {
  let day; try { day = readJs(IX + "/" + f); } catch (e) { console.error("layer feed: unreadable", f, e.message); continue; }
  for (const r of Array.isArray(day) ? day : []) {
    // [cc, date, title, orig, outlet, link, summary, flags, topics, views]
    if (!Array.isArray(r) || !r[0] || !r[5] || r[1] < cutoff) continue;
    const views = String(r[9] || "").split(","), ccs = String(r[0]).split(",").filter((c) => /^[a-z]{2,3}$/.test(c));
    for (const s of SETS) {
      if (!ccs.some((c) => s.from.includes(c))) continue;
      if (r[1] >= dayAgo) s.read++;
      if (!s.wrong.length && s.rule(r[2] + " \n " + (r[3] || ""), isOwn(s, r[0]))) s.rows.push(r);
    }
    if (!r[9]) continue;
    for (const cc of ccs) {
      const layer = ORDER.find((l) => views.includes(l) && !(SKIP[cc] && SKIP[cc].has(l)));
      if (!layer || isSet(cc, layer)) continue;   // an issue data set files its own layer, by its own rule
      ((by[cc] = by[cc] || {})[layer] = by[cc][layer] || []).push(r); rows++;
    }
  }
}
// places the news job matched for each headline (by link), from the country's rolling history
function places(cc) {
  const out = {};
  try { for (const i of readJs("data/history/" + cc + ".js").news || []) if (i.link && i.geo && isFinite(i.geo.la) && isFinite(i.geo.lo)) out[i.link] = i.geo; } catch (e) {}
  return out;
}
fs.mkdirSync(OUT, { recursive: true });
// the issue data sets: this run's matches plus the earlier ones still inside the window and still passing the rule
const issue = {};   // cc -> { items, sets }
for (const s of SETS) {
  let old = []; try { old = readJs(OUT + "/" + s.cc + ".js").items.filter((i) => i.q && i.l === s.layer); } catch (e) {}
  // days before the news index begins, from the news archive (tools/issue_backfill.mjs)
  try { old = old.concat(JSON.parse(fs.readFileSync(new URL("./issue_seed/" + s.id + ".json", import.meta.url), "utf8"))); } catch (e) {}
  const geos = s.from.map(places), geoOf = (u) => { for (const g of geos) if (g[u]) return g[u]; return null; };
  const items = s.wrong.length ? old : pick(s, s.rows, old, geoOf, Date.now());
  const state = s.wrong.length ? "failed" : s.read ? "ok" : "noinput";
  const o = issue[s.cc] = issue[s.cc] || { items: [], sets: {} };
  o.items.push(...items);
  o.sets[s.layer] = { name: s.name, days: s.days, from: s.from, state, read: s.read, n: items.length, newest: items.length ? items[0].d : "" };
  by[s.cc] = by[s.cc] || {};
  if (state !== "ok") { process.exitCode = 1; console.error(`issue set ${s.id}: ${state}${s.wrong.length ? ", its rule fails its own check: " + s.wrong.join(" | ") : ", no headline read from " + s.from.join(", ") + " in the last day"}`); }
  else console.log(`issue set ${s.id}: ${items.length} reports in ${s.days} days, ${s.read} headlines read in the last day`);
}
const written = new Set();
let items = 0, pinned = 0;
for (const [cc, layers] of Object.entries(by)) {
  const geo = places(cc), iss = issue[cc], out = iss ? iss.items.slice() : [], filed = new Set(out.map((i) => i.u));
  for (const [layer, list] of Object.entries(layers)) {
    const seen = new Set();
    list.sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0));
    for (const r of list) {
      if (filed.has(r[5]) || seen.has(r[5])) continue; seen.add(r[5]);
      const g = geo[r[5]], it = { l: layer, d: r[1], t: r[2], s: r[4], u: r[5] };
      if (r[3]) it.o = r[3];
      if (r[7]) it.f = r[7];
      if (g) { it.g = [g.n, g.la, g.lo, g.p]; pinned++; }
      out.push(it);
      if (seen.size >= PER_LAYER) break;
    }
  }
  items += out.length;
  fs.writeFileSync(OUT + "/" + cc + ".js", "window.OSAP_LAYERFEED=" + JSON.stringify({ cc, asof: stamp, days: DAYS,
    method: "Headlines from the news pool sorted into layers by their words (tools/view_reports.json); not reviewed",
    ...(iss ? { sets: iss.sets, setsok: Object.keys(iss.sets).filter((l) => iss.sets[l].state === "ok") } : {}), items: out }).replace(/<\//g, "<\\/") + ";\n");
  written.add(cc + ".js");
}
// a country with nothing tagged gets an empty file, not a stale one: the page asks for this file on every open of every country
// (index.html country-data loader), and a missing one cost a failed request before the page could carry on
for (const f of fs.existsSync("data/live/news") ? fs.readdirSync("data/live/news") : []) {
  const cc = f.replace(/\.js$/, "");
  if (/^[a-z]{2,3}\.js$/.test(f) && !written.has(f)) {
    fs.writeFileSync(OUT + "/" + f, "window.OSAP_LAYERFEED=" + JSON.stringify({ cc, asof: stamp, days: DAYS, method: "Nothing tagged for this country in the last " + DAYS + " days", items: [] }) + ";\n");
    written.add(f);
  }
}
for (const f of fs.readdirSync(OUT)) if (/\.js$/.test(f) && !written.has(f)) fs.rmSync(OUT + "/" + f);
console.log(`layer feed: ${items} reports (${pinned} pinned) for ${written.size} countries from ${rows} tagged headline copies, last ${DAYS} days`);
