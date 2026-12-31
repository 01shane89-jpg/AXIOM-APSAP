// The measured feature scorecards for the owner-only /team dashboard (owner 5 Dec 2026, daily briefing part 2). Once a day,
// after the daily summaries have run, read the published daily summaries and keep the AI source-check scorecard
// (tools/scorecard_source_check.mjs), and read the published translation caches and Claude check records for the translation
// guard scorecard (tools/scorecard_mt.mjs), and read the published story files for the claim trail scorecard
// (tools/scorecard_claim_trail.mjs), in the private Blobs store "ceo-metrics" under "scorecards". Served only through
// /api/ceo-metrics (server token). Read-only everywhere else: it fetches public files and writes nothing but this store.
// A country file that fails or does not parse is counted and named, and the card is marked incomplete, never silently short.
import { getStore } from "@netlify/blobs";
import { parseDailyJs, sourceCheckScorecard, scorecardRow } from "../../tools/scorecard_source_check.mjs";
import { mtScorecard, mtScorecardRow, LANES } from "../../tools/scorecard_mt.mjs";
import { parseThreadsJs, claimTrailScorecard, claimTrailRow } from "../../tools/scorecard_claim_trail.mjs";
import { isSealed, loadTierKey, openForTier } from "../../tools/tier_open.mjs";
import { upsertHistory } from "../../tools/ceo_metrics.mjs";
import { paidBranchOf } from "../../tools/tiers.mjs";

const BASE = "https://01shane89-jpg.github.io/AXIOM-APSAP/data/live/", RAW = "https://raw.githubusercontent.com/01shane89-jpg/AXIOM-APSAP/";
// the country summaries are paid data, sealed on Pages once the key is in place (tools/seal_tier.mjs); one that cannot be opened is
// named as unreadable on the card
const openText = async (t) => {
  if (!isSealed(t)) return t;
  const key = await loadTierKey(process.env.OSAP_TIER_KEY).catch(() => null), plain = await openForTier(t, key).catch(() => null);
  return plain ? new TextDecoder().decode(plain) : "";
};
const CONCURRENCY = 12, BUDGET_MS = 20000, MAX_FILES = 400;

/** Builds the cards. fetchImpl and the clock are passed in, so tests run it with fakes. */
export async function buildScorecards({ fetchImpl = fetch, now = Date.now(), budgetMs = BUDGET_MS } = {}) {
  const [source_check, mt_guard, claim_trail] = await Promise.all([buildSourceCheck({ fetchImpl, now, budgetMs }), buildMtGuard({ fetchImpl, now }),
    buildClaimTrail({ fetchImpl, now, budgetMs })]);
  return { source_check, mt_guard, claim_trail };
}

/** The countries daily.js lists (the same list the source check reads), or { why } when it cannot be read. */
async function countryList(fetchImpl) {
  const ir = await fetchImpl(BASE + "daily.js");
  if (!ir.ok) return { why: "daily.js answered " + ir.status };
  const s = await ir.text(), i = s.indexOf("{");
  let idx; try { idx = JSON.parse(s.slice(i).trim().replace(/;\s*$/, "")); } catch { idx = null; }
  const ccs = Object.keys((idx && idx.countries) || {}).filter((c) => /^[a-z]{2,4}$/.test(c)).sort().slice(0, MAX_FILES);
  return ccs.length ? { ccs } : { why: "daily.js lists no countries" };
}

/** Fetches one file a country with a few at a time and a time budget; a file that fails or does not parse is named, never skipped quietly. */
async function fetchEach(ccs, path, parse, { fetchImpl, budgetMs }) {
  const docs = [], failed = [], t0 = Date.now();
  let next = 0;
  async function worker() {
    while (next < ccs.length) {
      const cc = ccs[next++];
      if (Date.now() - t0 > budgetMs) { failed.push(cc + " (time)"); continue; }
      try {
        // a file kept on a sealed branch (tools/paid_branch.mjs) is read there first, then from Pages
        const pb = paidBranchOf("data/live/" + path(cc)), a = pb ? await fetchImpl(RAW + pb + "/data/live/" + path(cc)).catch(() => null) : null;
        let r = a, doc = a && a.ok ? parse(await openText(await a.text())) : null;
        if (!doc) { r = await fetchImpl(BASE + path(cc)); doc = r.ok ? parse(await openText(await r.text())) : null; }
        if (doc) docs.push(doc); else failed.push(cc + (r.ok ? " (unreadable)" : " (" + r.status + ")"));
      } catch (e) { failed.push(cc + " (fetch)"); }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return { docs, failed: failed.sort() };
}

/** The claim trail card: one story file a country (data/live/threads/<cc>.js). */
export async function buildClaimTrail({ fetchImpl = fetch, now = Date.now(), budgetMs = BUDGET_MS } = {}) {
  const at = new Date(now).toISOString(), today = at.slice(0, 10);
  const list = await countryList(fetchImpl);
  if (!list.ccs) return { connected: false, why: list.why, at };
  const { docs, failed } = await fetchEach(list.ccs, (cc) => "threads/" + cc + ".js", parseThreadsJs, { fetchImpl, budgetMs });
  if (!docs.length) return { connected: false, why: "no story file could be read (" + failed.length + " failed)", at };
  const card = claimTrailScorecard(docs, { today, at });
  card.connected = true; card.files = { asked: list.ccs.length, read: docs.length, failed: failed.slice(0, 40) };
  card.complete = failed.length === 0;
  return card;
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
  // the nightly actor sample (tools/mt_actor_sample.mjs) is the card's second line; read apart so it never counts as a lane file
  let sample = null;
  const [lanes] = await Promise.all([Promise.all(LANES.map(async ([lane, sfx]) => {
    const [cache, verify] = await Promise.all([get("translation-cache" + sfx + ".json"), get("mt-verify" + sfx + ".json")]);
    return cache && verify ? { lane, cache, verify } : { lane };
  })), (async () => { try { const r = await fetchImpl(BASE + "mt-actor-sample.json"); if (r.ok) sample = JSON.parse(await r.text()); else if (r.status === 404) sample = undefined; } catch { sample = null; } })()]);
  if (!lanes.some((l) => l.cache)) return { connected: false, why: "no lane could be read: " + failed.sort().join(", "), at };
  const card = mtScorecard(lanes, { today, at, sample });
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
        const doc = r.ok ? parseDailyJs(await openText(await r.text())) : null;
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
  const sc = cards.source_check, mt = cards.mt_guard, ct = cards.claim_trail;
  const history = sc && sc.connected ? upsertHistory((prev.source_check_history) || [], scorecardRow(sc)) : (prev.source_check_history || []);
  const mtHistory = mt && mt.connected ? upsertHistory((prev.mt_guard_history) || [], mtScorecardRow(mt)) : (prev.mt_guard_history || []);
  const ctHistory = ct && ct.connected ? upsertHistory((prev.claim_trail_history) || [], claimTrailRow(ct)) : (prev.claim_trail_history || []);
  await store.setJSON("scorecards", { source_check: sc, source_check_history: history, mt_guard: mt || null, mt_guard_history: mtHistory,
    claim_trail: ct || null, claim_trail_history: ctHistory });
}

export default async () => {
  const store = getStore({ name: "ceo-metrics", consistency: "strong" });
  await saveScorecards(store, await buildScorecards());
  return new Response("ok");
};

// 02:41 UTC: the daily summaries are made from about 01:00 UTC (data/live/daily.js asof)
export const config = { schedule: "41 2 * * *" };
