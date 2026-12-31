// AI source-check scorecard (tools/scorecard_source_check.mjs, netlify/functions/ceo-scorecards.mjs, served by ceo-metrics.mjs).
// Run from the repo root after `npm ci --prefix netlify`: node tests/scorecard_source_check.test.mjs. Network and Blobs are fakes.
import { parseDailyJs, sourceCheckScorecard, scorecardRow, SCORECARD_V } from "../tools/scorecard_source_check.mjs";
import { buildScorecards, saveScorecards } from "../netlify/functions/ceo-scorecards.mjs";
import { answer } from "../netlify/functions/ceo-metrics.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

const line = (s, t = [["Kyiv", [1]]]) => ({ text: "x", refs: [1], g: { v: "ground/1", s, t, m: s === "flagged" ? [["name", "Y"]] : [] } });
const day = (date, o = {}) => ({ date, method: "ai", bluf: [line("traced"), line("flagged")], ai_watch: [line("traced", [])],
  ground: { checked: 4, traced: 2, flagged: 1, dropped: 1, kinds: { name: 1, number: 1 }, judged: true }, ...o });
const docA = { cc: "ua", name: "Ukraine", days: [
  day("2026-12-05", { retries: [{ ok: false, why: "the model found no supported line" }] }),
  day("2026-12-04", { ground: { checked: 4, traced: 2, flagged: 1, dropped: 1, kinds: { number: 1, name: 1 }, judged: false } }),
  day("2026-11-20"), // outside the 7-day window
  { date: "2026-12-03", method: "rules", bluf: [] }, // rule-written: nothing to score
] };
const docB = { cc: "th", name: "Thailand", days: [day("2026-12-05", { retries: [{ ok: true }, { ok: false }] })] };
const js = (d) => `window.OSAP_DAILY=window.OSAP_DAILY||{};window.OSAP_DAILY["${d.cc}"]=${JSON.stringify(d)};\n`;

/* ---------- parsing the published file, without eval ---------- */
ok(parseDailyJs(js(docA)).cc === "ua" && parseDailyJs(js(docA)).days.length === 4, "a published daily file parses to its document");
ok(parseDailyJs("window.OSAP_DAILY=window.OSAP_DAILY||{};") === null && parseDailyJs("<html>") === null && parseDailyJs('x["a"]={broken') === null,
  "an empty, HTML or broken file is null, never a guess");
ok(parseDailyJs('window.OSAP_DAILY["zz"]={"cc":"zz","days":[]};alert(1)') === null, "code after the document is refused (JSON only, nothing runs)");

/* ---------- the card ---------- */
const c = sourceCheckScorecard([docA, docB, null], { today: "2026-12-05", at: "2026-12-05T02:41:00Z" });
ok(c.v === SCORECARD_V && c.window.from === "2026-11-29" && c.window.to === "2026-12-05", "a 7-day window ending today");
ok(c.totals.country_days === 3, "only AI days inside the window count (old day and rule day left out)");
ok(c.totals.lines === 12 && c.totals.traced === 6 && c.totals.flagged === 3 && c.totals.dropped === 3, "line counts come from each day's own source-check record");
ok(c.totals.traced_pct === 50 && c.totals.dropped_pct === 25, "percentages of lines checked");
ok(c.totals.judged_days === 2 && c.totals.kinds.number === 3, "judge coverage and gap kinds are summed");
ok(c.totals.retry_tried === 3 && c.totals.retry_recovered === 1, "retries tried and recovered are counted");
ok(c.totals.traced_on_nothing === 3 && c.totals.kept === 9, "a kept line 'traced' with nothing checked is counted as such");
const E = Object.fromEntries(c.embarrass.map((e) => [e.key, e]));
ok(c.embarrass.length >= 1 && c.embarrass.every((e) => e.label && e.why && e.of), "the card carries numbers meant to embarrass us, each with why");
ok(E.untraced.value === 50 && E.retry.value === 33.3 && E.unjudged.value === 33.3 && E.traced_on_nothing.value === 33.3, "embarrassing numbers are computed, not typed");
ok(c.worst.length === 0, "no country is named worst on fewer than 10 lines");
ok(c.by_day.map((x) => x.d).join() === "2026-12-04,2026-12-05" && c.by_day[1].lines === 8, "a per-day trend, oldest first");
const empty = sourceCheckScorecard([], { today: "2026-12-05" });
ok(empty.totals.lines === 0 && empty.totals.traced_pct === null && empty.embarrass[0].value === null, "no data gives null, never 0% or 100%");
const row = scorecardRow(c);
ok(row.d === "2026-12-05" && row.traced_pct === 50 && row.retry_pct === 33.3 && !("worst" in row), "a history row keeps only the headline numbers");

/* ---------- the scheduled build: public files in, failures named ---------- */
const files = { "daily.js": 'window.OSAP_DAILY_INDEX={"date":"2026-12-05","countries":{"ua":{},"th":{},"xx":{},"bad":{},"../a":{}}};',
  "daily/ua.js": js(docA), "daily/th.js": js(docB), "daily/bad.js": "<html>not found</html>" };
const asked = [];
const fakeFetch = async (url) => { const k = String(url).split("/data/live/")[1]; asked.push(String(url));
  return k in files ? new Response(files[k]) : new Response("", { status: 404 }); };
const now = Date.parse("2026-12-05T02:41:00Z");
const cards = await buildScorecards({ fetchImpl: fakeFetch, now });
const sc = cards.source_check;
ok(sc.connected && sc.totals.country_days === 3, "the build reads every country the index lists");
ok(sc.complete === false && sc.files.read === 2 && sc.files.failed.join() === "bad (unreadable),xx (404)", "a missing or unreadable file is named and the card marked incomplete");
ok(!asked.some((u) => u.includes("..")) && asked.every((u) => u.startsWith("https://01shane89-jpg.github.io/AXIOM-APSAP/data/live/") ||
  /^https:\/\/raw\.githubusercontent\.com\/01shane89-jpg\/AXIOM-APSAP\/live-paid-trails\/data\/live\/threads\/[a-z]+\.js$/.test(u)),
  "only the public data address and the sealed claim trails' branch are fetched; odd country codes are skipped");
const down = await buildScorecards({ fetchImpl: async () => new Response("", { status: 503 }), now });
ok(down.source_check.connected === false && /503/.test(down.source_check.why), "index down: says not connected, not zero");

/* ---------- saving: idempotent, a failure keeps the old trend ---------- */
const mem = () => { const m = new Map(); return { get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), setJSON: async (k, v) => { m.set(k, JSON.stringify(v)); }, m }; };
const store = mem();
await saveScorecards(store, cards); await saveScorecards(store, cards);
let saved = await store.get("scorecards");
ok(saved.source_check_history.length === 1 && saved.source_check_history[0].complete === false, "the same day saved twice keeps one row");
await saveScorecards(store, down);
saved = await store.get("scorecards");
ok(saved.source_check.connected === false && saved.source_check_history.length === 1, "a failed run is shown as failed and keeps the history");

/* ---------- served only with the server token ---------- */
const TOKEN = "t".repeat(40);
const R = (auth) => new Request("https://x/api/ceo-metrics", { headers: auth ? { authorization: auth } : {} });
ok((await answer(R(null), { token: TOKEN, store })).status === 401, "no token: the scorecard is not served");
ok((await answer(R("Bearer " + TOKEN), { token: "", store })).status === 503, "token not set on the site: nobody gets it");
const j = await (await answer(R("Bearer " + TOKEN), { token: TOKEN, store })).json();
ok(j.scorecards && j.scorecards.source_check_history.length === 1, "the right token gets the scorecards with the metrics");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
