// Translation guard scorecard (tools/scorecard_mt.mjs, built and saved by netlify/functions/ceo-scorecards.mjs).
// Run from the repo root after `npm ci --prefix netlify`: node tests/scorecard_mt.test.mjs. Network and Blobs are fakes.
import { mtScorecard, mtScorecardRow, enHash, retryWhy, MT_SCORECARD_V } from "../tools/scorecard_mt.mjs";
import { enHash as verifyHash } from "../tools/mt_verify.mjs";
import { buildScorecards, buildMtGuard, saveScorecards } from "../netlify/functions/ceo-scorecards.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

const T = (iso) => Date.parse(iso), M = "MADLAD-400 (Google open model, run in the refresh job)";
const rec = (en, v, o = {}) => ({ h: enHash(en), v, m: "claude-haiku-5-5", p: "mt-verify/1", at: T("2026-12-05T01:00:00Z"), ...o });
// main lane: 4 shown (1 checked, 1 checked on an older English, 2 never checked), 1 held by the rules, 1 held by Claude
const mainCache = {
  a: { en: "Ten hurt in Pattani blast", tool: M, at: T("2026-12-05T08:00:00Z") },
  b: { en: "Flood in Hat Yai", tool: M, at: T("2026-12-05T09:00:00Z") },
  c: { en: "Minister visits Songkhla", tool: M, at: T("2026-12-05T10:00:00Z") },
  d: { en: "Market prices up", tool: M, at: T("2026-12-05T11:00:00Z") },
  e: { en: null, rejected: M, beam: 4, at: T("2026-12-05T11:30:00Z") },
  g: { en: null, rejected: M, beam: 4, claude: 1, at: T("2026-12-05T12:00:00Z") },
};
const mainVerify = { usage: { day: "2026-12-05", items: 2000, calls: 100, in: 1000, out: 500 }, records: {
  a: rec("Ten hurt in Pattani blast", "ok"),
  b: rec("Flooding in Hat Yai", "ok"),                                              // passed, but on a different English
  g: rec("Killed 10 at the market", "fail", { k: ["number", "other"], f: 2 }),       // repeat fail
  h: rec("Old", "fail", { k: ["name"], f: 1, at: T("2026-11-20T00:00:00Z") }),       // outside the window
  r1: rec("x", "ok", { retry: { at: "2026-12-04T03:00", ok: true } }),
  r2: rec("y", "fail", { k: ["place"], f: 1, retry: { at: "2026-12-04T03:00", ok: false, why: "Claude check: place" } }),
  r3: { at: T("2026-12-04T03:00:00Z"), retry: { at: "2026-12-04T03:00", ok: false, why: "\"killed\" not in the original" } },
  r4: { at: T("2026-12-04T03:00:00Z"), retry: { at: "2026-12-04T03:00", ok: false, why: "max_tokens" } },
} };
const fastCache = { z: { en: "Strong wind warning", tool: M, at: T("2026-12-05T07:00:00Z") } };
const fastVerify = { usage: { day: "2026-12-05", items: 10 }, records: { z: rec("Strong wind warning", "ok") } };
const lanes = [{ lane: "main", cache: mainCache, verify: mainVerify }, { lane: "news" }, { lane: "fast", cache: fastCache, verify: fastVerify }];

/* ---------- the card ---------- */
ok(enHash("Ten hurt") === verifyHash("Ten hurt") && enHash("") === verifyHash(""), "the scorecard's hash is the Claude check's hash");
const c = mtScorecard(lanes, { today: "2026-12-05", at: "2026-12-05T02:41:00Z" });
ok(c.v === MT_SCORECARD_V && c.window.from === "2026-11-29" && c.window.to === "2026-12-05", "a 7-day window ending today");
ok(c.missing.join() === "news" && c.lanes.length === 2, "a lane without files is named missing and left out, not counted as zero");
ok(c.totals.shown === 5 && c.totals.held === 2 && c.totals.held_by_claude === 1, "shown and held come from the caches as published");
ok(c.totals.checked === 2 && c.totals.checked_stale === 1, "checked only when Claude passed that exact English; an older English does not count");
const L = Object.fromEntries(c.lanes.map((l) => [l.lane, l]));
ok(L.main.checked_pct === 25 && L.fast.checked_pct === 100, "per-lane coverage");
ok(L.main.cap.reached === true && L.fast.cap.reached === false && L.main.cap.of === 2000, "the daily cap is shown as reached or not");
ok(c.totals.verdicts === 6 && c.totals.fails === 2 && c.totals.repeat_fails === 1, "verdicts inside the window only (an old fail is left out)");
ok(c.totals.kinds.number === 1 && c.totals.kinds.other === 1 && c.totals.kinds.place === 1 && c.totals.kinds.name === 0, "fail kinds are summed");
ok(c.totals.retry_tried === 4 && c.totals.retry_used === 1, "retries tried and used are counted");
ok(c.totals.retry_failed.claude === 1 && c.totals.retry_failed.rule === 1 && c.totals.retry_failed.no_answer === 1, "why a retry was not used, in three groups");
ok(retryWhy("Claude check: hedge") === "claude" && retryWhy("month Dec not in the original") === "rule" && retryWhy("unreadable reply") === "no_answer" && retryWhy("") === "no_answer", "retry reasons are grouped");
const E = Object.fromEntries(c.embarrass.map((e) => [e.key, e]));
ok(c.embarrass.length >= 1 && c.embarrass.every((e) => e.label && e.why && e.of), "the card carries numbers meant to embarrass us, each with why");
ok(E.unchecked.value === 60 && E.claude_fail.value === 33.3 && E.held.value === 28.6 && E.retry_bad.value === 75, "embarrassing numbers are computed, not typed");
ok(/main lane 25%/.test(E.unchecked.of), "the least-checked lane is named");
ok(c.by_day.length === 1 && c.by_day[0].d === "2026-12-05" && c.by_day[0].fail_pct === 33.3, "a per-day trend of Claude verdicts");
ok(!JSON.stringify(c).includes("Pattani") && !JSON.stringify(c).includes("Hat Yai"), "the card holds counts only, never a headline");
const empty = mtScorecard([], { today: "2026-12-05" });
ok(empty.totals.shown === 0 && empty.totals.checked_pct === null && empty.embarrass.every((e) => e.value === null), "no data gives null, never 0% or 100%");
// held lines by reason (owner's 12 Dec rule): counted from the cache's held field, with the "floor, not a measure" line
const heldCard = mtScorecard([{ lane: "main", verify: { records: {} }, cache: {
  a: { en: null, rejected: "madlad", held: { en: "Iran says it fired missiles", why: "actor" } },
  b: { en: null, rejected: "madlad", held: { en: "x", why: "country" } },
  c: { en: null, rejected: "madlad" }, d: { en: "fine" }, e: { en: null, rejected: "madlad", held: { en: "y", why: "other" } } } }], { today: "2026-12-05" });
const ha = heldCard.embarrass.find((e) => e.key === "held_actor");
ok(ha && ha.value === 2 && heldCard.totals.held_actor.actor === 1 && heldCard.totals.held_actor.country === 1 && /floor, not a measure/i.test(ha.floor) &&
  !JSON.stringify(heldCard).includes("Iran says") && mtScorecardRow(heldCard).held_actor === 2, "held lines are counted by reason, with no text, and marked a floor");
const junk = mtScorecard([{ lane: "main", cache: { a: null, b: "x", c: [1] }, verify: { records: { a: null, b: 7 } } }], { today: "2026-12-05" });
ok(junk.totals.shown === 0 && junk.totals.verdicts === 0, "malformed entries are skipped, nothing throws");
const row = mtScorecardRow(c);
ok(row.d === "2026-12-05" && row.checked_pct === 40 && row.fail_pct === 33.3 && row.complete === false && !("lanes" in row), "a history row keeps only the headline numbers; a missing lane marks it incomplete");

/* ---------- the scheduled build: public files in, failures named ---------- */
const files = { "translation-cache.json": JSON.stringify(mainCache), "mt-verify.json": JSON.stringify(mainVerify),
  "translation-cache-news.json": "<html>404</html>", "mt-verify-news.json": JSON.stringify(mainVerify),
  "translation-cache-fast.json": JSON.stringify(fastCache), "mt-verify-fast.json": JSON.stringify(fastVerify) };
const asked = [];
const fakeFetch = async (url) => { const k = String(url).split("/data/live/")[1]; asked.push(String(url));
  return k in files ? new Response(files[k]) : new Response("", { status: 404 }); };
const now = Date.parse("2026-12-05T02:41:00Z");
const mt = await buildMtGuard({ fetchImpl: fakeFetch, now });
ok(mt.connected && mt.totals.shown === 5 && mt.missing.join() === "news", "the build reads every lane it can");
ok(mt.complete === false && mt.files.failed.join() === "translation-cache-news.json (unreadable)", "an unreadable file is named and the card marked incomplete");
ok(asked.every((u) => u.startsWith("https://01shane89-jpg.github.io/AXIOM-APSAP/data/live/")), "only the public data address is fetched");
const down = await buildMtGuard({ fetchImpl: async () => new Response("", { status: 503 }), now });
ok(down.connected === false && /503/.test(down.why), "every file down: says not connected, not zero");
const thrown = await buildMtGuard({ fetchImpl: async () => { throw new Error("net"); }, now });
ok(thrown.connected === false, "a network error is not connected, never a crash");

/* ---------- both cards in one run, saved side by side ---------- */
const all = await buildScorecards({ fetchImpl: fakeFetch, now });
ok(all.source_check && all.source_check.connected === false && all.mt_guard.connected === true, "one card failing does not stop the other");
const mem = () => { const m = new Map(); return { get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), setJSON: async (k, v) => { m.set(k, JSON.stringify(v)); }, m }; };
const store = mem();
await saveScorecards(store, all); await saveScorecards(store, all);
let saved = await store.get("scorecards");
ok(saved.mt_guard_history.length === 1 && saved.mt_guard.v === MT_SCORECARD_V, "the same day saved twice keeps one translation row");
ok(Array.isArray(saved.source_check_history) && saved.source_check_history.length === 0, "the source-check history is kept beside it");
await saveScorecards(store, { source_check: all.source_check, mt_guard: down });
saved = await store.get("scorecards");
ok(saved.mt_guard.connected === false && saved.mt_guard_history.length === 1, "a failed run is shown as failed and keeps the history");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
