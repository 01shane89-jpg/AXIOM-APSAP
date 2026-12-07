// The measured feature scorecards for the owner-only /team dashboard (Shane 5 Dec 2026, daily briefing part 2). Once a day,
// after the daily summaries have run, read the published daily summaries and keep the AI source-check scorecard
// (tools/scorecard_source_check.mjs), and read the published translation caches and Claude check records for the translation
// guard scorecard (tools/scorecard_mt.mjs), in the private Blobs store "ceo-metrics" under "scorecards". Served only through
// /api/ceo-metrics (server token). Read-only everywhere else: it fetches public files and writes nothing but this store.
// A country file that fails or does not parse is counted and named, and the card is marked incomplete, never silently short.
import { getStore } from "@netlify/blobs";
import { parseDailyJs, sourceCheckScorecard, scorecardRow } from "../../tools/scorecard_source_check.mjs";
import { mtScorecard, mtScorecardRow, LANES } from "../../tools/scorecard_mt.mjs";
import { upsertHistory } from "../../tools/ceo_metrics.mjs";

const BASE = "https://01shane89-jpg.github.io/AXIOM-APSAP/data/live/";
const CONCURRENCY = 12, BUDGET_MS = 20000, MAX_FILES = 400;

/** Builds the cards. fetchImpl and the clock are passed in, so tests run it with fakes. */
export async function buildScorecards({ fetchImpl = fetch, now = Date.now(), budgetMs = BUDGET_MS } = {}) {
  const [source_check, mt_guard] = await Promise.all([buildSourceCheck({ fetchImpl, now, budgetMs }), buildMtGuard({ fetchImpl, now })]);
  return { source_check, mt_guard };
}

/** The translation guard card: two public files per refresh lane. A lane that fails is named and the card marked incomplete. */
export async function buildMtGuard({ fetchImpl = fetch, now = Date.now() } = {}) {
  const at = new Date(now).toISOString(), today = at.slice(0, 10), failed = [];
  const get = async (name) => {
    try {
      const r = await fetchImpl(BASE + name);
      if (!r.ok) { failed.push(name + " (" + r.status + ")"); return null; }
      const j = JSON.parse(await r.text());
      if (j && typeof j === "object" && !Array.isArray(j)) return j;
    } catch (e) { /* named below */ }
    failed.push(name + " (unreadable)"); return null;
  };
  const lanes = await Promise.all(LANES.map(async ([lane, sfx]) => {
    const [cache, verify] = await Promise.all([get("translation-cache" + sfx + ".json"), get("mt-verify" + sfx + ".json")]);
    return cache && verify ? { lane, cache, verify } : { lane };
  }));
  if (!lanes.some((l) => l.cache)) return { connected: false, why: "no lane could be read: " + failed.sort().join(", "), at };
  const card = mtScorecard(lanes, { today, at });
  card.connected = true; card.files = { failed: failed.sort() }; card.complete = failed.length === 0;
  return card;
}

/** The AI source-check card. */
export async function buildSourceCheck({ fetchImpl = fetch, now = Date.now(), budgetMs = BUDGET_MS } = {}) {
  const at = new Date(now).toISOString(), today = at.slice(0, 10);
  const ir = await fetchImpl(BASE + "daily.js");
  if (!ir.ok) return { connected: false, why: "daily.js answered " + ir.status, at };
  const s = await ir.text(), i = s.indexOf("{");
  let idx; try { idx = JSON.parse(s.slice(i).trim().replace(/;\s*$/, "")); } catch { idx = null; }
  const ccs = Object.keys((idx && idx.countries) || {}).filter((c) => /^[a-z]{2,4}$/.test(c)).sort().slice(0, MAX_FILES);
  if (!ccs.length) return { connected: false, why: "daily.js lists no countries", at };
  const docs = [], failed = [], t0 = Date.now();
  let next = 0;
  async function worker() {
    while (next < ccs.length) {
      const cc = ccs[next++];
      if (Date.now() - t0 > budgetMs) { failed.push(cc + " (time)"); continue; }
      try {
        const r = await fetchImpl(BASE + "daily/" + cc + ".js");
        const doc = r.ok ? parseDailyJs(await r.text()) : null;
        if (doc) docs.push(doc); else failed.push(cc + (r.ok ? " (unreadable)" : " (" + r.status + ")"));
      } catch (e) { failed.push(cc + " (fetch)"); }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  const card = sourceCheckScorecard(docs, { today, at });
  card.connected = true; card.files = { asked: ccs.length, read: docs.length, failed: failed.sort().slice(0, 40) };
  card.complete = failed.length === 0;
  return card;
}

/** Keeps the newest card and one history row a UTC day (a later run the same day replaces it: idempotent). */
export async function saveScorecards(store, cards) {
  const prev = (await store.get("scorecards", { type: "json" })) || {};
  const sc = cards.source_check, mt = cards.mt_guard;
  const history = sc && sc.connected ? upsertHistory((prev.source_check_history) || [], scorecardRow(sc)) : (prev.source_check_history || []);
  const mtHistory = mt && mt.connected ? upsertHistory((prev.mt_guard_history) || [], mtScorecardRow(mt)) : (prev.mt_guard_history || []);
  await store.setJSON("scorecards", { source_check: sc, source_check_history: history, mt_guard: mt || null, mt_guard_history: mtHistory });
}

export default async () => {
  const store = getStore({ name: "ceo-metrics", consistency: "strong" });
  await saveScorecards(store, await buildScorecards());
  return new Response("ok");
};

// 02:41 UTC: the daily summaries are made from about 01:00 UTC (data/live/daily.js asof)
export const config = { schedule: "41 2 * * *" };
