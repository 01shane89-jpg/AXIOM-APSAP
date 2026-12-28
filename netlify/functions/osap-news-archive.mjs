// Search the long-term news archive (rules newsarc-v1, tools/news_archive_lib.mjs): reports older than the 30-day news index.
//   GET /api/news-archive                      what the archive holds (first and last day, days, headlines) and which plan searches
//                                              it; anyone may ask
//   GET /api/news-archive?q=…[&cc=][&from=][&to=][&order=newest|oldest][&cursor=]
//                                              signed in, with the plan tools/tiers.mjs FEATURES.archive names: the matches in up
//                                              to MAX_DAYS days (newest first, or oldest first for the earliest report OSAP holds),
//                                              and a cursor for the next call while days remain, so the page shows results as
//                                              they come instead of waiting for years of days
// Two collections (tools/news_archive_lib.mjs COLLECTIONS): what OSAP collected, and GDELT's article links back to 1 Apr 2013
// (tools/gdelt_archive.mjs); a GDELT result names GDELT, as its terms ask. Every result carries a Wayback Machine link too, for a
// page that is gone. Each day is read from its (locked) release file and checked against the manifest's SHA-256 before a row is used; a day that fails is
// skipped and named. A GDELT day whose feed had gaps is named in "partial" with how many of its files GDELT never published.
// Paid mode (OSAP_COMMERCIAL=true) never returns a row from a non-commercial source, except to the owner's own unsold account
// (isOwner on the server; docs/LOCKED_FEATURES.md "Free sources on the owner's account"); a row filed only under a
// hidden area (tools/hidden-areas.json) goes to the owner only. Nothing is logged but counts; the words searched are not logged.
//
//   GET /api/news-archive?v=2&q=…[&from=][&to=][&col=osap|gdelt][&hide=g,m][&order=oldest|newest][&cursor=]
//                                              the Archive section's search: a Boolean query (AND, OR, NOT, -word, ( ), "phrase",
//                                              word*, cc:, outlet:) answered from the word index (tools/news_wix_lib.mjs, a
//                                              projection rebuilt from the sealed days by tools/news_wix.mjs) over every year at
//                                              once: how many reports match, how many per month, and the matching reports 50 at a
//                                              time in time order with a cursor. Each result names its sealed day, the day file's
//                                              SHA-256 and release, so the day file stays the thing to check. Same plan, sign-in,
//                                              paid-mode and hidden-area rules as above. Days sealed after the index was last
//                                              built are named in "not_indexed".
//
//   GET /api/news-archive?check=<url>          same sign-in and plan: is a report's original page still there? { link: ok|gone|unknown,
//                                              why, code } (tools/link_health.mjs; public addresses only, the address is not logged)
import { planOf, earlyAccess, isOwner } from "../../tools/owner.mjs";
import { ownerStep } from "../../tools/stepup.mjs";
import { tierOfRoles, allows, FEATURES } from "../../tools/tiers.mjs";
import { parseOpts, planDays, matches, shownTo, resultOf, openDay, assetName, MANIFEST_DIR, COLLECTIONS, GDELT_CITE } from "../../tools/news_archive_lib.mjs";
import { parseQuery as wixQuery, openShard, needs, evaluate, not2, clip, monthCounts, hasPhrase, phrasesHold, RULES as WIX_RULES } from "../../tools/news_wix_lib.mjs";
import { linkHealth, RULES as LINK_RULES } from "../../tools/link_health.mjs";
import hiddenAreas from "../../tools/hidden-areas.json" with { type: "json" };

const env = (k) => (typeof Netlify !== "undefined" ? Netlify.env.get(k) : process.env[k]);
const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
export const PAGE = 50, SHARD_CACHE = 24, WIX_CONC = 8, WIX_BUDGET_MS = 8000;
export const MAX_DAYS = 10, MAX_RESULTS = 100, BUDGET_MS = 6000, MANIFEST_TTL_MS = 10 * 60e3, CACHE_DAYS = 6;
// the manifests are site data (data/live/news-archive/, committed by the sealing jobs); the day files are release files
const ORIGIN = () => (env("OSAP_DATA_ORIGIN") || "https://01shane89-jpg.github.io/AXIOM-APSAP").replace(/\/+$/, "");
const BASE = () => (env("OSAP_ARCHIVE_BASE") || "https://github.com/" + (env("OSAP_ARCHIVE_REPO") || "01shane89-jpg/AXIOM-APSAP") + "/releases/download").replace(/\/+$/, "");

let deps = {
  fetchFile: (url) => fetch(url, { signal: AbortSignal.timeout(15000), redirect: "follow" }),
  who: async (req) => {
    const auth = req.headers.get("authorization");
    if (!auth || !/^Bearer\s+\S+$/.test(auth)) return null;
    const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
    return r && r.ok ? await r.json().catch(() => null) : null;
  },
  // a byte range of a release file; GitHub answers a download with a redirect to a signed address, kept a few minutes
  fetchRange: (url, start, end) => fetch(url, { headers: { range: `bytes=${start}-${end}` }, signal: AbortSignal.timeout(15000), redirect: "follow" }),
  now: () => Date.now(),
  linkHealth: (u) => linkHealth(u),
};
let man = null, manAt = 0, wix = null, wixAt = 0;
const shards = new Map();   // tag -> opened shard (its header and the pieces read lately), the last SHARD_CACHE used
const days = new Map();   // "col/day" -> doc, the last CACHE_DAYS read (a warm function answers the next page without reading again)
/** tests only */
export function useDeps(d) { deps = { ...deps, ...d }; man = null; manAt = 0; days.clear(); wix = null; wixAt = 0; shards.clear(); }

/** Both collections' manifests as one: { days: [{ d, n, parts: [{ col, tag, sha256, n }] }], first, last, n, cols }. OSAP's own
    collection must be readable; GDELT's is added when it is there. */
async function manifest() {
  if (man && deps.now() - manAt < MANIFEST_TTL_MS) return man;
  const got = {};
  for (const col of Object.keys(COLLECTIONS)) {
    try {
      const r = await deps.fetchFile(ORIGIN() + "/" + MANIFEST_DIR + "/" + COLLECTIONS[col].manifest);
      if (r.ok) { const m = await r.json(); if (m && Array.isArray(m.days)) got[col] = m; }
    } catch (e) { /* that collection is left out of this answer */ }
  }
  if (!got.osap && !got.gdelt) return man;   // the last good manifest stays in use; with none, the archive says it is not ready
  const by = new Map();
  for (const [col, m] of Object.entries(got)) for (const x of m.days) {
    const e = by.get(x.d) || { d: x.d, n: 0, parts: [] };
    e.n += x.n || 0; e.parts.push({ col, tag: x.tag, sha256: x.sha256, n: x.n }); by.set(x.d, e);
  }
  const list = [...by.values()].sort((a, b) => (a.d < b.d ? -1 : 1));
  const info = new Map();
  for (const [col, m] of Object.entries(got)) for (const x of m.days) info.set(col + "/" + x.d, x);
  man = { raw: got, info, days: list, first: list.length ? list[0].d : null, last: list.length ? list[list.length - 1].d : null, n: list.reduce((s, x) => s + x.n, 0),
    cols: Object.fromEntries(Object.entries(got).map(([c, m]) => [c, { first: m.first, last: m.last, days: m.days.length, n: m.n }])) };
  manAt = deps.now();
  return man;
}
async function part(d, p) {
  const k = p.col + "/" + d;
  if (days.has(k)) { const doc = days.get(k); days.delete(k); days.set(k, doc); return doc; }
  const r = await deps.fetchFile(BASE() + "/" + p.tag + "/" + assetName(d, p.col));
  if (!r.ok) throw new Error("not readable (" + r.status + ")");
  const doc = openDay(Buffer.from(await r.arrayBuffer()), p.sha256);
  days.set(k, doc);
  while (days.size > CACHE_DAYS) days.delete(days.keys().next().value);
  return doc;
}

/* ---------- index mode (v=2): the Archive section ---------- */
async function wixIndex() {
  if (wix && deps.now() - wixAt < MANIFEST_TTL_MS) return wix;
  try {
    const r = await deps.fetchFile(ORIGIN() + "/" + MANIFEST_DIR + "/wix.json");
    if (r.ok) { const w = await r.json(); if (w && Array.isArray(w.shards)) { wix = w; wixAt = deps.now(); } }
  } catch (e) { /* the last good index stays in use */ }
  return wix;
}
async function shardOf(s) {
  if (shards.has(s.tag)) { const x = shards.get(s.tag); shards.delete(s.tag); shards.set(s.tag, x); return x; }
  const url = BASE() + "/" + s.tag + "/" + s.asset;
  const read = async (a, b) => {
    const r = await deps.fetchRange(url, a, b);
    if (r.status !== 206 && r.status !== 200) throw new Error("index file not readable (" + r.status + ")");
    const buf = Buffer.from(await r.arrayBuffer());
    return r.status === 200 ? buf.subarray(a, b + 1) : buf;   // a server that ignores Range sends the whole file
  };
  const x = await openShard(read);
  shards.set(s.tag, x);
  while (shards.size > SHARD_CACHE) shards.delete(shards.keys().next().value);
  return x;
}
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export function v2Opts(p) {
  const from = String(p.get("from") || ""), to = String(p.get("to") || ""), col = String(p.get("col") || "");
  const hide = String(p.get("hide") || "").split(",").filter((f) => f === "g" || f === "m");
  const cur = Number(p.get("cursor") || 0);
  return { tree: wixQuery(p.get("q")), from: DAY.test(from) ? from : "", to: DAY.test(to) ? to : "", col: col === "osap" || col === "gdelt" ? col : "",
    hide, order: p.get("order") === "newest" ? "newest" : "oldest", cursor: Number.isInteger(cur) && cur > 0 ? cur : 0 };
}
async function searchIndex(me, p, m) {
  let o;
  try { o = v2Opts(p); } catch (e) { return json({ error: e.message }, 400); }
  if (!o.tree) return json({ error: "Give at least one word of 2 or more letters." }, 400);
  const w = await wixIndex();
  if (!w || !w.shards.length) return json({ error: "The archive's word index is not ready yet.", off: true }, 503);
  const who = { commercial: String(env("OSAP_COMMERCIAL") || "").trim().toLowerCase() === "true", hidden: hiddenAreas.hidden || [], owner: isOwner(me, env("OSAP_OWNERS")) };
  const t0 = deps.now();
  const list = w.shards.filter((s) => (!o.col || s.col === o.col) && (!o.from || s.last >= o.from) && (!o.to || s.first <= o.to))
    .sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : 0));
  const need = needs(o.tree), failed = [];
  const drop = [...(who.commercial && !who.owner ? ["f:n"] : []), ...o.hide.map((f) => "f:" + f)];
  // every shard at once: the term lists, the Boolean answer, the date window, then paid-mode and flag filters as lists too
  const per = await pool(list, WIX_CONC, async (s) => {
    try {
      const sh = await shardOf(s), lists = new Map(), expand = new Map();
      for (const pre of need.prefixes) expand.set(pre, await sh.prefix(pre));
      const terms = new Set([...need.terms, ...[...expand.values()].flat(), ...drop]);
      await Promise.all([...terms].map(async (t) => lists.set(t, await sh.term(t))));
      let ids = clip(evaluate(o.tree, lists, expand), sh.span(o.from, o.to));
      let held = 0;
      for (const t of drop) { const before = ids.length; ids = not2(ids, lists.get(t)); if (t === "f:n") held += before - ids.length; }
      return { s, sh, ids, held, months: monthCounts(sh, ids) };
    } catch (e) { failed.push({ shard: s.col + "/" + s.period, why: e.message }); return null; }
  });
  const got = per.filter(Boolean), total = got.reduce((a, x) => a + x.ids.length, 0), held = got.reduce((a, x) => a + x.held, 0);
  const months = {};
  for (const x of got) for (const [k, n] of Object.entries(x.months)) months[k] = (months[k] || 0) + n;
  // the page: walk the matches in time order from the cursor; rows are read in small groups, phrases checked on the row
  const seq = o.order === "oldest" ? got : got.slice().reverse(), exact = !hasPhrase(o.tree);
  const results = []; let pos = 0, skip = o.cursor, readTo = o.cursor;
  const dayInfo = (col, d) => (m && m.info && m.info.get(col + "/" + d)) || null;
  outer: for (const x of seq) {
    const n = x.ids.length;
    if (skip >= n) { skip -= n; pos += n; continue; }
    let k = skip; skip = 0;
    while (k < n) {
      if (results.length >= PAGE || (results.length && deps.now() - t0 > WIX_BUDGET_MS)) break outer;
      const take = Math.min(n - k, (PAGE - results.length) * (exact ? 1 : 2));
      const idx = []; for (let j = 0; j < take; j++) idx.push(o.order === "oldest" ? x.ids[k + j] : x.ids[n - 1 - k - j]);
      const rows = await x.sh.rows(idx);
      for (let j = 0; j < rows.length; j++) {
        const r = rows[j]; readTo = pos + k + j + 1;
        if (!r || !shownTo(r, who) || (!exact && !phrasesHold(o.tree, r))) continue;
        const dm = x.sh.dayOf(idx[j]), mi = dayInfo(x.s.col, dm.d) || {};
        const res = resultOf(r, { day: dm.d, archived_at: mi.archived_at || null, source: mi.source || { kind: x.s.col === "gdelt" ? "gdelt" : "news-index" } });
        res.collection = x.s.col; res.day_sha256 = dm.sha256; res.release = mi.tag || null;
        if (mi.coverage) res.coverage = mi.coverage;   // a GDELT day with gaps: how many of its files GDELT published
        results.push(res);
        if (results.length >= PAGE) break;
      }
      k += take;
    }
    pos += n;
  }
  const next = readTo < total ? readTo : null;
  // days sealed after the index was built: named so the page can say the newest days are not in this answer yet
  const not_indexed = [];
  for (const [col, mm] of Object.entries((m && m.raw) || {})) {
    if (o.col && o.col !== col) continue;
    const last = w.shards.filter((s) => s.col === col).reduce((a, s) => (s.last > a ? s.last : a), "");
    const late = (mm.days || []).filter((x) => x.n && x.d > last && (!o.from || x.d >= o.from) && (!o.to || x.d <= o.to));
    if (late.length) not_indexed.push({ collection: col, from: late[0].d, to: late[late.length - 1].d, days: late.length });
  }
  console.log(`news-archive v2: ${list.length} shards, ${failed.length} failed, ${total} matches, ${results.length} shown, ${deps.now() - t0} ms`);
  return json({ rules: WIX_RULES, order: o.order, total, exact, months, results, next, held_back: held, failed, not_indexed,
    index: { asof: w.asof, shards: w.shards.length, n: w.n },
    note: "Earliest report OSAP holds, from what OSAP collected and GDELT's article lists. Not proof of when a story first appeared." +
      (exact ? "" : " Counts with a phrase are upper bounds: the phrase is checked when each report is read."),
    cite: GDELT_CITE });
}

export default async (req) => {
  if (req.method !== "GET") return json({ error: "method not allowed" }, 405);
  const p = new URL(req.url).searchParams, m = await manifest();
  const about = m ? { first: m.first, last: m.last, days: m.days.length, n: m.n, collections: m.cols } : null;
  if (p.has("check")) {
    // is a report's original page still there? (tools/link_health.mjs) Same sign-in and plan as a search; the address is not logged
    const me = await ownerStep(req, await deps.who(req));
    if (!me) return json({ error: "Sign in to search the archive.", need: FEATURES.archive }, 401);
    if (!allows(planOf(me, env("OSAP_OWNERS"), tierOfRoles, earlyAccess(env)), FEATURES.archive)) return json({ error: "Searching the archive needs the " + FEATURES.archive + " plan.", need: FEATURES.archive }, 402);
    const h = await deps.linkHealth(p.get("check"));
    console.log(`news-archive link check: ${h.link}${h.code ? " " + h.code : ""}`);
    return Response.json({ rules: LINK_RULES, ...h, checked_at: new Date(deps.now()).toISOString() }, { headers: { "cache-control": "private, max-age=3600" } });
  }
  if (!p.get("q")) return json({ on: !!(m && m.days.length), need: FEATURES.archive, ...(about || {}) });
  const me = await ownerStep(req, await deps.who(req));
  if (!me) return json({ error: "Sign in to search the archive.", need: FEATURES.archive }, 401);
  const plan = planOf(me, env("OSAP_OWNERS"), tierOfRoles, earlyAccess(env));
  if (!allows(plan, FEATURES.archive)) return json({ error: "Searching the archive needs the " + FEATURES.archive + " plan.", need: FEATURES.archive }, 402);
  if (p.get("v") === "2") return searchIndex(me, p, m);
  const o = parseOpts(p);
  if (!o) return json({ error: "Give at least one word of 2 or more letters." }, 400);
  if (!m || !m.days.length) return json({ error: "The archive is not ready yet.", off: true }, 503);

  const who = { commercial: String(env("OSAP_COMMERCIAL") || "").trim().toLowerCase() === "true", hidden: hiddenAreas.hidden || [], owner: isOwner(me, env("OSAP_OWNERS")) };
  const byDay = new Map(m.days.map((x) => [x.d, x])), plan_ = planDays(m, o), t0 = deps.now();
  const results = [], searched = [], failed = [], partial = [];
  let i = 0, held = 0;
  for (; i < plan_.length && i < MAX_DAYS && results.length < MAX_RESULTS; i++) {
    if (i > 0 && deps.now() - t0 > BUDGET_MS) break;
    const d = plan_[i], e = byDay.get(d);
    let readOne = false;
    for (const p of e.parts) {
      let doc; try { doc = await part(d, p); } catch (err) { failed.push({ day: d, collection: p.col, why: err.message }); continue; }
      readOne = true;
      if (doc.coverage && doc.coverage.missing) partial.push({ day: d, collection: p.col, files: doc.coverage.files, missing: doc.coverage.missing });
      for (const r of doc.rows) {
        if (!matches(r, o)) continue;
        if (!shownTo(r, who)) { held++; continue; }
        results.push(resultOf(r, doc));
      }
    }
    if (readOne) searched.push(d);
  }
  // results.length can pass MAX_RESULTS by one day's matches: the day is never cut in half, so the cursor stays exact
  results.sort((a, b) => (o.order === "oldest" ? (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) : (a.date > b.date ? -1 : a.date < b.date ? 1 : 0)));
  const next = i < plan_.length ? plan_[i] : null;
  console.log(`news-archive: ${searched.length} days read, ${failed.length} failed, ${results.length} matches, ${held} held back, ${deps.now() - t0} ms`);
  return json({ rules: "newsarc-v1", order: o.order, results, searched, failed, partial, held_back: held, next, archive: about,
    note: "Earliest report OSAP holds, from what OSAP collected and GDELT's article lists. Not proof of when a story first appeared.",
    cite: GDELT_CITE });
};
export const config = { path: "/api/news-archive" };
