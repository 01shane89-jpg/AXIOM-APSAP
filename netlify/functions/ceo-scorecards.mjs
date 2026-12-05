// The measured feature scorecards for the owner-only /team dashboard (Shane 5 Dec 2026, daily briefing part 2). Once a day,
// after the daily summaries have run, read the published daily summaries and keep the AI source-check scorecard
// (tools/scorecard_source_check.mjs) in the private Blobs store "ceo-metrics" under "scorecards". Served only through
// /api/ceo-metrics (server token). Read-only everywhere else: it fetches public files and writes nothing but this store.
// A country file that fails or does not parse is counted and named, and the card is marked incomplete, never silently short.
import { getStore } from "@netlify/blobs";
import { parseDailyJs, sourceCheckScorecard, scorecardRow } from "../../tools/scorecard_source_check.mjs";
import { upsertHistory } from "../../tools/ceo_metrics.mjs";

const BASE = "https://01shane89-jpg.github.io/AXIOM-APSAP/data/live/";
const CONCURRENCY = 12, BUDGET_MS = 20000, MAX_FILES = 400;

/** Builds the source-check card. fetchImpl and the clock are passed in, so tests run it with fakes. */
export async function buildScorecards({ fetchImpl = fetch, now = Date.now(), budgetMs = BUDGET_MS } = {}) {
  const at = new Date(now).toISOString(), today = at.slice(0, 10);
  const ir = await fetchImpl(BASE + "daily.js");
  if (!ir.ok) return { source_check: { connected: false, why: "daily.js answered " + ir.status, at } };
  const s = await ir.text(), i = s.indexOf("{");
  let idx; try { idx = JSON.parse(s.slice(i).trim().replace(/;\s*$/, "")); } catch { idx = null; }
  const ccs = Object.keys((idx && idx.countries) || {}).filter((c) => /^[a-z]{2,4}$/.test(c)).sort().slice(0, MAX_FILES);
  if (!ccs.length) return { source_check: { connected: false, why: "daily.js lists no countries", at } };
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
  return { source_check: card };
}

/** Keeps the newest card and one history row a UTC day (a later run the same day replaces it: idempotent). */
export async function saveScorecards(store, cards) {
  const prev = (await store.get("scorecards", { type: "json" })) || {};
  const sc = cards.source_check;
  const history = sc && sc.connected ? upsertHistory((prev.source_check_history) || [], scorecardRow(sc)) : (prev.source_check_history || []);
  await store.setJSON("scorecards", { source_check: sc, source_check_history: history });
}

export default async () => {
  const store = getStore({ name: "ceo-metrics", consistency: "strong" });
  await saveScorecards(store, await buildScorecards());
  return new Response("ok");
};

// 02:41 UTC: the daily summaries are made from about 01:00 UTC (data/live/daily.js asof)
export const config = { schedule: "41 2 * * *" };
