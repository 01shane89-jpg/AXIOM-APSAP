// Claim trail scorecard (tools/scorecard_claim_trail.mjs, built and saved by netlify/functions/ceo-scorecards.mjs).
// Run from the repo root after `npm ci --prefix netlify`: node tests/scorecard_claim_trail.test.mjs. Network and Blobs are fakes.
import { claimTrailScorecard, claimTrailRow, firstReport, parseThreadsJs, stems, sharedWords, CT_SCORECARD_V, LONELY_H } from "../tools/scorecard_claim_trail.mjs";
import { stems as libStems } from "../tools/threads_lib.mjs";
import { buildScorecards, buildClaimTrail, saveScorecards } from "../netlify/functions/ceo-scorecards.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

// 1) the copied word test agrees with Go deeper's own (tools/threads_lib.mjs stems)
for (const h of ["US Supreme Court Rejects Nidal Hasan's Final Appeal, Clearing Way for Execution", "Flights suspended after the floods died down",
  "Bona afluència de públic a la fira de Nadal d'Ordino", "Наводнение в Бангкоке: 12 погибших", "Studies carried by dying outlets"])
  ok(JSON.stringify([...stems(h)]) === JSON.stringify([...libStems(h)]), "stems agree with threads_lib: " + h.slice(0, 30));
ok(sharedWords(stems("Hasan execution set"), new Set(["execut", "hasan"])) === 2, "a shared start of 5+ letters counts as the same word");
ok(sharedWords(stems("Bus fire in Badda"), new Set(["crash", "cousin", "jessore"])) === 0, "different words share nothing");

// 2) one story at a time
const row = (outlet, date, head, o = {}) => [outlet, "other", "dom", "th", date, o.link || "https://x.example/" + encodeURIComponent(outlet + date), head, o.mt ? 1 : 0, 0];
const story = (id, t, w, rows, o = {}) => ({ id, t, u: o.u || "https://lead.example/" + id, n: new Set(rows.map((r) => r[0])).size, w, rows });
const asof = Date.parse("2026-12-07T14:00:00Z"), hours = 72;
const good = story("a1", "Flood kills 12 in Hat Yai", ["flood", "kill", "hat", "yai"], [
  row("Thai PBS", "2026-12-06T08:00", "Flood kills 12 in Hat Yai"), row("Bangkok Post", "2026-12-06T09:00", "Hat Yai flood death toll rises to 12")]);
const wrong = story("a2", "Bus driver killed by falling rock", ["rock", "bus", "driver", "fall"], [
  row("Daily", "2026-12-06T01:00", "Police suspect car in street race"), row("ABC", "2026-12-06T20:00", "Rock falls on bus, driver killed"),
  row("SBS", "2026-12-06T21:00", "Bus driver dies as rock falls")]);
const edge = story("a3", "Minister resigns over budget", ["minister", "resign", "budget"], [
  row("Nation", "2026-12-04T15:30", "Minister resigns over budget row", { mt: true }), row("Nation", "2026-12-04T16:00", "Minister resigns"),
  row("Khaosod", "2026-12-04T15:30", "Budget minister resigns")]);
const dateOnly = story("a4", "Port strike enters day two", ["port", "strike"], [row("Weekly", "2026-12-06T00:00", "Port strike continues"), row("Wire", "2026-12-06T00:00", "Port workers strike for second day")]);
let fr = firstReport(good, { asof, hours });
ok(fr && fr.first.outlet === "Thai PBS" && fr.lead_h === 1 && !fr.flags.off_words && !fr.flags.lonely && !fr.flags.edge, "a sound first report raises no flag");
fr = firstReport(wrong, { asof, hours });
ok(fr.flags.off_words && fr.flags.lonely && fr.lead_h === 19, "an off-topic first report far ahead is off_words and lonely");
fr = firstReport(edge, { asof, hours });
ok(fr.flags.edge && fr.flags.mt && fr.flags.tie && fr.next.outlet === "Khaosod", "first report at the window start: edge, mt, tie; next is another outlet");
fr = firstReport(dateOnly, { asof, hours });
ok(fr.flags.date_only && !fr.flags.off_words, "a 00:00 time is date_only");
ok(firstReport({ t: "x", rows: [["A", "other", "dom", "th", "not a date", "", "x"]] }) === null, "a story with no dated report has no first report");
const lead = story("a5", "Short", ["zzz"], [row("Lead", "2026-12-06T05:00", "Totally other words here", { link: "https://lead.example/a5" }), row("B", "2026-12-06T06:00", "x y")]);
ok(firstReport(lead, { asof, hours }).flags.off_words === false, "the lead report itself always fits");

// 3) the card
const docs = [
  { schema: "osap-threads/1", asof: "2026-12-07 14:00Z", cc: "th", hours, threads: [good, wrong, edge, dateOnly] },
  { schema: "osap-threads/1", asof: "2026-12-07 13:00Z", cc: "au", hours, threads: [story("b1", "Solo story", ["solo"], [row("Only", "2026-12-06T10:00", "Solo story")])] },
  null,
];
const card = claimTrailScorecard(docs, { today: "2026-12-07", at: "2026-12-07T15:00:00Z" });
ok(card.v === CT_SCORECARD_V && card.totals.countries === 2 && card.totals.stories === 5, "counts 5 stories in 2 country files, skips a broken doc");
ok(card.totals.off_words === 1 && card.totals.pct.off_words === 20, "off_words 1 of 5 = 20%");
ok(card.totals.lonely === 1 && card.totals.pct.lonely === 25 && card.totals.one_outlet === 1, "lonely counted against stories with 2+ outlets (1 of 4)");
ok(card.totals.edge === 1 && card.totals.mt === 1 && card.totals.date_only === 1, "edge, mt and date_only counted");
ok(card.window.asof_oldest === "2026-12-07T13:00:00.000Z" && card.window.asof_newest === "2026-12-07T14:00:00.000Z", "window spans the files' asof");
const keys = card.embarrass.map((e) => e.key).join(",");
ok(keys === "off_words,lonely,edge,mt,hand_checked" && card.embarrass.every((e) => e.why && e.of), "five embarrassing numbers, each with why");
const hc = card.hand_check.sample;
ok(hc.length === 5 && new Set(hc.map((x) => x.cc + x.id)).size === 5, "the hand-check sample takes every story once when there are fewer than ten");
ok(hc.slice(0, 2).every((x) => x.flags.some((f) => ["off_words", "lonely", "edge"].includes(f))), "flagged stories come first in the sample");
ok(hc.every((x) => x.first.link && x.ask), "each sample line has the first report's link and the question");
const again = claimTrailScorecard(docs, { today: "2026-12-07" }).hand_check.sample.map((x) => x.id).join();
ok(again === hc.map((x) => x.id).join(), "the same day picks the same sample");
const big = { asof: "2026-12-07 14:00Z", cc: "us", hours, threads: Array.from({ length: 40 }, (_, i) => story("s" + i, "Story number " + i + " flood", ["story", "flood"], [row("A" + i, "2026-12-06T10:00", "Story flood " + i), row("B" + i, "2026-12-06T11:00", "Flood story " + i)])) };
ok(claimTrailScorecard([big], { today: "2026-12-07" }).hand_check.sample.length === 10, "the sample is capped at ten");
const r = claimTrailRow(card);
ok(r.d === "2026-12-07" && r.stories === 5 && r.off_words_pct === 20 && r.lonely_pct === 25, "history row");
ok(claimTrailScorecard([], { today: "2026-12-07" }).totals.pct.off_words === null, "no stories gives empty percentages, not zero");

// 4) parse
ok(parseThreadsJs("window.OSAP_THREADS=" + JSON.stringify(docs[0]) + ";").cc === "th", "parses a published story file");
ok(parseThreadsJs("window.OSAP_THREADS={bad") === null && parseThreadsJs('window.X={"a":1};') === null, "a broken or wrong file is null");

// 5) the Netlify function with a fake network
const daily = 'window.OSAP_DAILY={"countries":{"th":{},"au":{},"zz":{}}};';
const pub = { "daily.js": daily, "threads/th.js": "window.OSAP_THREADS=" + JSON.stringify(docs[0]) + ";", "threads/au.js": "window.OSAP_THREADS=" + JSON.stringify(docs[1]) + ";" };
const fake = async (u) => { const k = u.replace(/^.*\/data\/live\//, ""); return k in pub ? { ok: true, status: 200, text: async () => pub[k] } : { ok: false, status: 404, text: async () => "" }; };
const ct = await buildClaimTrail({ fetchImpl: fake, now: Date.parse("2026-12-07T15:00:00Z") });
ok(ct.connected && ct.totals.stories === 5 && ct.files.read === 2 && ct.files.failed.join() === "zz (404)" && ct.complete === false, "function: names the missing file and marks the card incomplete");
const down = await buildClaimTrail({ fetchImpl: async () => ({ ok: false, status: 503, text: async () => "" }) });
ok(down.connected === false && /503/.test(down.why), "function: daily.js down gives a not-connected card with why");
const all = await buildScorecards({ fetchImpl: fake, now: Date.parse("2026-12-07T15:00:00Z") });
ok(all.claim_trail && all.claim_trail.connected && "source_check" in all && "mt_guard" in all, "buildScorecards returns all three cards");
const mem = new Map(), store = { get: async (k) => mem.get(k) || null, setJSON: async (k, v) => mem.set(k, JSON.parse(JSON.stringify(v))) };
mem.set("scorecards", { claim_trail_history: [{ d: "2026-12-06", stories: 1 }], mt_guard_history: [{ d: "2026-12-06" }] });
await saveScorecards(store, { source_check: { connected: false }, mt_guard: null, claim_trail: ct });
await saveScorecards(store, { source_check: { connected: false }, mt_guard: null, claim_trail: ct });
const saved = mem.get("scorecards");
ok(saved.claim_trail.v === CT_SCORECARD_V && saved.claim_trail_history.length === 2 && saved.claim_trail_history[1].d === "2026-12-07", "saved: one history row a day, a second run the same day replaces it");
ok(saved.mt_guard_history.length === 1, "saving keeps the other cards' history");
await saveScorecards(store, { source_check: { connected: false }, mt_guard: null, claim_trail: down });
ok(mem.get("scorecards").claim_trail_history.length === 2, "a not-connected card adds no history row");
ok(LONELY_H === 12, "lonely is 12 hours");

console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
