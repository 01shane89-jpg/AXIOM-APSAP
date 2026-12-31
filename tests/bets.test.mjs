// The betting-market watch (tools/bets_lib.mjs, rules bets-v1, and the pure parts of assets/osap-bets.js): which bets are marked and
// which are not, the reports set beside them, the running record, and that the marks are sealed and Full.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import * as L from "../tools/bets_lib.mjs";
import { planted, TRADES, FIRST } from "../tools/bets_planted.mjs";
import { COUNTRIES } from "../tools/geo_cc.mjs";
import { TIER_SEALED, tierOfPath } from "../tools/tiers.mjs";
const V = createRequire(import.meta.url)("../assets/osap-bets.js");
let bad = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) bad++; };
const T0 = Date.parse("2026-12-20T12:00Z") / 1000, H = L.H, D = L.DAY, buy = (w, h, usd, px, o = "Yes") => ({ w, side: "BUY", o, sz: usd / px, px, t: T0 + h * H });
const marks = (tr, first, from = T0 - 5 * D) => L.flagsOf(L.purchases(tr), (w) => (w in first ? first[w] : null), from);

/* 1. the rules */
ok(planted().length === 0, "the planted bets are found and nothing else is " + planted().join("; "));
ok(L.flagsOf(L.purchases(TRADES.filter((t) => t.usd !== 0).slice(6, 7)), (w) => FIRST[w], 0).length === 1, "one large bet from a new account is marked alone");
ok(!marks([buy("a", 0, 12000, 0.45)], { a: T0 }).length, "a bet on a likely outcome is not marked");
ok(!marks([buy("a", 0, 12000, 0.2)], {}).length, "an account whose age is unknown is never called new");
ok(!marks([buy("a", 0, 12000, 0.2)], { a: T0 - 8 * D }).length, "an eight-day-old account is not new");
ok(marks([buy("a", 0, 3000, 0.2), buy("a", 1, 2500, 0.2)], { a: T0 })[0].usd === 5500, "one account's purchases are added up");
const six = [0, 1, 2, 3, 4, 5].map((i) => buy("n" + i, i, 200, 0.1)), F6 = Object.fromEntries(six.map((t) => [t.w, t.t]));
ok(marks(six, F6)[0].k === "cluster" && !marks(six.slice(0, 4), F6).length, "five new accounts make a burst, four do not");
{ const busy = [], F = {}; for (let i = 0; i < 40; i++) { const t = buy("b" + i, i * 6 - 240, 200, 0.1); busy.push(t); F[t.w] = t.t; } ok(!marks(busy, F).some((f) => f.k === "cluster"), "a market that always draws new accounts is no burst");
  for (let i = 0; i < 30; i++) { const t = buy("c" + i, i, 200, 0.1); busy.push(t); F[t.w] = t.t; } const c = marks(busy, F, T0 - 10 * D).find((f) => f.k === "cluster"); ok(c && c.n >= 30, "a real jump on that market still is one"); }
ok(!marks(six, F6, T0 - D).length, "with under 48 hours watched before it, nothing is called a burst");
{ const s = marks([buy("a", 0, 6000, 0.2), { w: "a", side: "SELL", o: "Yes", sz: 15000, px: 0.3, t: T0 + 5 * H }], { a: T0 })[0]; ok(s.acc[0].sold === 50, "what the account sold since is held"); }

/* 2. the reports beside a bet */
const places = L.placer(COUNTRIES), row = (d, t) => ["cu", d, t, "", "The Daily Test (via X)", "https://example.org/" + encodeURIComponent(t)];
const q = "US strike on Cuba by December 31?", m = { cc: places(q), acts: L.actsOf(q) };
ok(m.cc.join() === ["cu", "us"].filter((c) => m.cc.includes(c)).sort((a, b) => m.cc.indexOf(a) - m.cc.indexOf(b)).join() && m.cc.length === 2 && m.acts.includes("strike"), "the market's countries and kind of event are read");
const R = [row("2026-12-20T06:00", "US warships near Cuba as strike threat grows"), row("2026-12-20T18:00", "US missiles hit Cuba, Havana says attack ongoing"), row("2026-12-20T07:00", "Cuban baseball season opens in Havana"), row("2026-12-20T08:00", "US strikes militants in Syria overnight, Pentagon says"), row("2026-12-19T00:00", "Cuba warns the US against any attack on its soil"), row("2026-12-10T06:00", "US attack on Cuba would be a mistake, says senator")];
const n = L.reportsNear(m, { t0: T0, t1: T0 + H }, R, places);
ok(n.nb === 1 && n.nb48 === 1 && n.na === 1 && /warships/.test(n.before[0].h) && n.before[0].s === "The Daily Test", "only reports of that place and kind, split at the first bet: " + JSON.stringify([n.nb, n.na]));
ok(L.reportsNear({ cc: [], acts: ["strike"] }, { t0: T0, t1: T0 }, R, places) === null, "a market with no place matches nothing, not everything");
ok(!places("Trump tells us to wait").includes("xx") && !L.placer(COUNTRIES)("Tell us more about it").includes("us"), "the word us is not the United States");
ok(L.SKIP.test("What will Trump say during the press conference?") && !L.SKIP.test(q), "markets that count words are skipped");

/* 3. keeping and scoring */
const f = { ...marks([buy("a", 0, 6000, 0.2)], { a: T0 })[0], c: "0xabc", q, st: "open", found: T0 }; f.id = L.idOf(f, f.c);
const later = L.merge([f], [{ ...f, usd: 9000, found: T0 + D, t1: T0 + 9 * H }], T0 + D);
ok(later.length === 1 && later[0].usd === 9000 && later[0].found === T0, "a mark seen again grows, and keeps when it was first found");
ok(L.merge([f], [], T0 + 91 * D).length === 0 && L.merge([f], [], T0 + 80 * D).length === 1, "marks are kept 90 days");
const tl = L.tally([{ ...f, st: "won", usd: 12000 }, { ...f, st: "lost", usd: 12000 }, { ...f, st: "open", usd: 12000 }]); ok(tl.big.n === 2 && tl.big.won === 1, "only ended markets count in the record");

/* 4. the screen's own reading */
const g = V.group([f, { ...f, k: "cluster", t0: T0 + H }, { ...f, c: "0xdef", t1: T0 + 5 * D }]); ok(g.length === 2 && g[0].f[0].c === "0xdef" && g[1].f.length === 2, "one row a market and outcome, newest first");
ok(V.lead({ news: { nb48: 12 } }) === "heavy" && V.lead({ news: { nb48: 0 } }) === "none" && V.lead({}) === "unknown", "how much was already reported");
ok(V.beat(L.RECORD.big) && !V.beat(L.RECORD.mid) && !V.beat(L.RECORD.cluster) && !V.beat(L.RECORD.major), "only large bets from new accounts are said to beat the odds");
const doc = readFileSync("docs/BETTING_WATCH.md", "utf8"); ok(["big", "mid", "cluster", "major"].every((k) => doc.includes(`| ${L.RECORD[k].n} (${L.RECORD[k].events}) | ${Math.round(L.RECORD[k].px * 100)}% | ${Math.round(L.RECORD[k].won * 100)}% |`)), "the method page and the screen give the same record");

/* 5. who gets it */
ok(TIER_SEALED.some((r) => r.test("data/live/bets/flags.js")) && !TIER_SEALED.some((r) => r.test("data/live/bets.js")), "the marks are sealed, the counts are not");
ok(tierOfPath("data/live/bets/flags.js") === "full", "the marks need Full");
const src = readFileSync("tools/refresh_bets.mjs", "utf8"); ok(!/pseudonym|profile_?image|\.name\b.*wallet/i.test(src) && !/method:\s*"POST"/.test(src), "the job reads no profile name and sends nothing");
process.exit(bad ? 1 : 0);
