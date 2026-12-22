// The entity index (rules entname-v1, assets/osap-entity-lib.js): for each entity in data/entities/catalogue.json, the reports of
// the last 30 days whose headline (translated or original) names it. A projection of the news index (data/live/news-index), so it
// can be thrown away and built again at any time; the catalogue is the only record of what an entity is.
// Reads public news only. Nothing from a locked feature (tools/locked.mjs: radar, SIGINT, dark ships, sealed files) is an input, so
// an entity known only from a locked source cannot appear here for anyone; tests/entity_reports.test.mjs checks the inputs.
import L from "../assets/osap-entity-lib.js";

export const SCHEMA = "osap-entity-index/1", MAX_ROWS = 150, SHARDS = 64;
export const INPUTS = ["data/entities/catalogue.json", "data/live/news-index", "tools/hidden-areas.json"];
const URL_OK = /^https?:\/\//i;

/**
 * rows: news index rows [ccs, date, title, original title, outlet, link, summary, flags, ...] (tools/news_index.mjs).
 * A row from a non-commercial source (flag n) or filed only under a hidden area is left out. One link counts once.
 * Returns { index, shards: { "00".."3f": {...} }, rows (read), named (rows naming at least one entity) }.
 */
export function build(catalogue, rows, { hidden = [], built = new Date().toISOString() } = {}) {
  const M = L.compile(catalogue), per = new Map(), seen = new Set(), hide = new Set(hidden);
  let read = 0, named = 0, first = "", last = "";
  for (const r of rows) {
    const ccs = String(r[0] || "").split(",").filter(Boolean), flags = String(r[7] || ""), day = String(r[1] || "").slice(0, 10);
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || !URL_OK.test(r[5] || "") || flags.includes("n")) continue;
    if (ccs.length && ccs.every((c) => hide.has(c))) continue;
    if (seen.has(r[5])) continue;
    seen.add(r[5]); read++;
    if (!first || day < first) first = day;
    if (day > last) last = day;
    const hits = M.find(r[2] + " \n " + (r[3] || ""), ccs);
    if (hits.length) named++;
    for (const h of hits) {
      const p = per.get(h.id) || per.set(h.id, { n: 0, days: {}, ccs: {}, rows: [] }).get(h.id);
      p.n++; p.days[day] = (p.days[day] || 0) + 1;
      for (const c of ccs) if (!hide.has(c)) p.ccs[c] = (p.ccs[c] || 0) + 1;
      p.rows.push([ccs.filter((c) => !hide.has(c)).join(","), r[1], r[2] || r[3], r[4], r[5], flags.replace(/[^gm]/g, "")]);
      // only the newest are kept, so a country named in 14,000 reports does not hold them all in memory
      if (p.rows.length > MAX_ROWS * 4) p.rows = newest(p.rows);
    }
  }
  const head = { rules: L.RULES, built, catalogue: catalogue.read, first, last };
  const index = { schema: SCHEMA, ...head, read, named, n: {} }, shards = {};
  for (let i = 0; i < SHARDS; i++) shards[("0" + i.toString(16)).slice(-2)] = { schema: SCHEMA, ...head, entities: {} };
  for (const id of [...per.keys()].sort()) {
    const p = per.get(id); index.n[id] = p.n;
    shards[L.shard(id)].entities[id] = { n: p.n, days: p.days, ccs: p.ccs, rows: newest(p.rows) };
  }
  return { index, shards, read, named };
}
const newest = (rows) => rows.sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0)).slice(0, MAX_ROWS);

/** Why a build must not be published, or null. Every detector proves it can fire: a planted headline must be found by the same
 *  rules, a private person's must not, and a normal day's news must name many entities. */
export function whyNot(out, catalogue) {
  const T = "2026-01-02T03:04", row = (t, l) => ["zz", T, t, "", "Planted", "https://planted.invalid/" + l, "", ""];
  const p = build(catalogue, [row("NATO and Hezbollah named in one planted headline", 1), row("Local baker Jane Exampleperson wins a prize", 2)]);
  if (p.named !== 1 || Object.keys(p.index.n).length !== 2) return "the planted headline was not read as expected (" + p.named + " reports, " + Object.keys(p.index.n).length + " entities)";
  if (out.read < 50000) return "only " + out.read + " reports read; the news index normally holds over a million";
  if (out.named / out.read < 0.1) return "only " + out.named + " of " + out.read + " reports name an entity; about 3 in 10 normally do";
  if (Object.keys(out.index.n).length < 500) return "only " + Object.keys(out.index.n).length + " entities named; about 1,700 normally are";
  return null;
}
