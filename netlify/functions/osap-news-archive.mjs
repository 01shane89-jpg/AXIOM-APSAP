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
// Paid mode (OSAP_COMMERCIAL=true) never returns a row from a non-commercial source; a row filed only under a
// hidden area (tools/hidden-areas.json) goes to the owner only. Nothing is logged but counts; the words searched are not logged.
import { planOf, earlyAccess, isOwner } from "../../tools/owner.mjs";
import { tierOfRoles, allows, FEATURES } from "../../tools/tiers.mjs";
import { parseOpts, planDays, matches, shownTo, resultOf, openDay, assetName, MANIFEST_DIR, COLLECTIONS, GDELT_CITE } from "../../tools/news_archive_lib.mjs";
import hiddenAreas from "../../tools/hidden-areas.json" with { type: "json" };

const env = (k) => (typeof Netlify !== "undefined" ? Netlify.env.get(k) : process.env[k]);
const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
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
  now: () => Date.now(),
};
let man = null, manAt = 0;
const days = new Map();   // "col/day" -> doc, the last CACHE_DAYS read (a warm function answers the next page without reading again)
/** tests only */
export function useDeps(d) { deps = { ...deps, ...d }; man = null; manAt = 0; days.clear(); }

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
  man = { days: list, first: list.length ? list[0].d : null, last: list.length ? list[list.length - 1].d : null, n: list.reduce((s, x) => s + x.n, 0),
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

export default async (req) => {
  if (req.method !== "GET") return json({ error: "method not allowed" }, 405);
  const p = new URL(req.url).searchParams, m = await manifest();
  const about = m ? { first: m.first, last: m.last, days: m.days.length, n: m.n, collections: m.cols } : null;
  if (!p.get("q")) return json({ on: !!(m && m.days.length), need: FEATURES.archive, ...(about || {}) });
  const me = await deps.who(req);
  if (!me) return json({ error: "Sign in to search the archive.", need: FEATURES.archive }, 401);
  const plan = planOf(me, env("OSAP_OWNERS"), tierOfRoles, earlyAccess(env));
  if (!allows(plan, FEATURES.archive)) return json({ error: "Searching the archive needs the " + FEATURES.archive + " plan.", need: FEATURES.archive }, 402);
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
