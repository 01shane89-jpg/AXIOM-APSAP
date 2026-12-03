// Home vs abroad (rules hva-v2, tools/homeabroad_lib.mjs) on made-up index rows, then the build (tools/home_abroad.mjs) on a
// made-up index in a temporary folder. Shares are compared, never counts; a big gap that is chance on small editions is not
// shown; an empty side is not an infinite ratio; home headlines are read only through their translation and untranslated ones
// are counted apart; a mostly untranslated home edition is not compared; subjects come from the same English text on both sides;
// search results from the outlet's site are not its edition; and every pair's outlets are real feeds in tools/news_feeds.json,
// marked with the pair; both editions are counted over the same days only (hva-v2: a feed that just started is not weighed
// against a week of the other edition), and a pair needs 5 such days. Run from the repo root: node tests/homeabroad.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { PAIRS, RULES, MIN_DAYS, sharedDays, judge, zScore, editionOf, readable, featuresOf, expand, build } from "../tools/homeabroad_lib.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const named = (t) => ["Ukraine", "China", "North Korea", "Russia"].filter((n) => t.includes(n)).map((n) => ({ Ukraine: "ua", China: "cn", "North Korea": "kp", Russia: "ru" })[n]);
const subj = (t) => (/sanction/i.test(t) ? ["sanctions"] : []).concat(/flood/i.test(t) ? ["flood"] : []);

ok(RULES === "hva-v2" && MIN_DAYS === 5, "rules hva-v2, 5 shared days");
ok(judge(30, 100, 5, 100) === "home" && judge(5, 100, 30, 100) === "abroad", "30% at home against 5% in English is bigger at home, and the reverse");
ok(judge(60, 600, 10, 100) === null, "the same share in both editions is no difference, however many more headlines the home edition files");
ok(judge(9, 45, 0, 45) === "home" && judge(5, 45, 0, 45) === null, "an empty side counts as half a headline: 9 vs 0 shows, 5 vs 0 is too few");
ok(judge(8, 39, 0, 300) === null, "an edition under 40 readable headlines is never compared");
ok(judge(12, 100, 7, 100) === null, "12% against 7% is not twice and not shown");
ok(Math.abs(zScore(30, 100, 5, 100) - 4.65) < 0.01 && zScore(5, 100, 5, 100) === 0, "pooled two-proportion z");
ok(expand("N. Korea fires; S.Korean troops; DPRK says") === "North Korea fires; South Korean troops; North Korea says", "agency short forms are read as full country names");
{
  const [p, side] = editionOf(PAIRS, "TASS (Russian)"); ok(p.id === "tass" && side === "home", "an outlet name finds its pair and edition");
  ok(editionOf(PAIRS, "TASS Russian News Agency (via Bing News search)") === null && editionOf(PAIRS, "Interfax") === null, "search results from the site and other outlets are no edition");
  ok(readable(["ru", "", "Strike on Kyiv", "Удар по Киеву"], "home") === "Strike on Kyiv" && readable(["ru", "", "Удар по Киеву", ""], "home") === "", "a home headline is read through its translation; an untranslated one is unread");
  const f = featuresOf("Russia and China talk sanctions", "ru", named, subj);
  ok(f.has("c:cn") && !f.has("c:ru") && f.has("v:sanctions"), "countries named (not the outlet's own) and subjects");
  ok(!featuresOf("Flood hits Ukraine", "ru", named, subj).has("v:flood"), "hazard subjects are left out");
}
// whole build on made-up rows: TASS home leans to Ukraine, English to China; a translated-but-sparse pair is not ready
const R = [];
let k = 0;
const DAY = (i) => "2026-11-" + (24 + (i % 7)) + "T10:00";   // spread over 24 to 30 Nov
const row = (outlet, en, orig, d = DAY(k)) => R.push(["ru", d, en, orig, outlet, "https://example.org/" + k++, "", "g", "", "security"]);
for (let i = 0; i < 100; i++) row("TASS (Russian)", i < 40 ? "Strike in Ukraine " + i : "Moscow news " + i, "orig " + i);
for (let i = 0; i < 100; i++) row("TASS", i < 10 ? "Ukraine talks " + i : i < 40 ? "China ties " + i : "Moscow item " + i, "");
for (let i = 0; i < 20; i++) row("TASS (Russian)", "untranslated " + i, "");
R.push(R[0].slice());   // the same article twice (filed under two countries): counted once
for (let i = 0; i < 60; i++) row("Kazinform (Russian)", i < 20 ? "Ukraine " + i : "x " + i, i < 20 ? "o" + i : "");
for (let i = 0; i < 60; i++) row("Kazinform", "y " + i, "");
const out = build(R, named, subj);
const t = out.pairs.find((p) => p.id === "tass"), kz = out.pairs.find((p) => p.id === "kazinform");
ok(t.home.n === 100 && t.home.unread === 20 && t.abroad.n === 100 && t.ready, `home 100 read, 20 unread, English 100 (${JSON.stringify(t.home)})`);
ok(t.more_home.map((x) => x.f).join() === "c:ua" && t.more_abroad.map((x) => x.f).join() === "c:cn", "Ukraine is bigger at home, China bigger in English");
ok(t.more_home[0].hs === 0.4 && t.more_home[0].as === 0.1 && t.more_home[0].eh.length === 3 && t.more_home[0].eh[0][3], "shares, three examples a side, the original kept beside a translated home headline");
ok(!t.more_home.concat(t.more_abroad).some((x) => x.f === "v:security"), "the index's own subject column is not used");
ok(kz.home.unread === 40 && !kz.ready && !kz.more_home.length, "a home edition mostly untranslated (20 of 60) is not compared");
// hva-v2, 3 Dec 2026: a home feed that started today against a week of English (TASS "Health" 8/125 vs 3/781) is not compared
{
  const S = [];
  let j = 0;
  const r2 = (outlet, en, orig, d) => S.push(["ru", d, en, orig, outlet, "https://example.org/s" + j++, "", "g", "", ""]);
  for (let i = 0; i < 125; i++) r2("TASS (Russian)", i < 8 ? "Russia health briefing " + i : "Moscow " + i, "o" + i, "2026-12-03T0" + (i % 9) + ":00");
  for (let i = 0; i < 781; i++) r2("TASS", i < 3 ? "Russia health " + i : "item " + i, "", "2026-11-" + (26 + (i % 5)) + "T10:00");
  for (let i = 0; i < 60; i++) r2("TASS", "today " + i, "", "2026-12-03T10:00");
  const health = (t) => (/health/i.test(t) ? ["health"] : []);
  const s = build(S, named, health).pairs.find((p) => p.id === "tass");
  ok(sharedDays(S).get("tass").size === 1 && s.span.days === 1 && s.span.from === "2026-12-03", "only 3 Dec is covered by both editions");
  ok(s.abroad.n === 60 && s.home.n === 125, "the English edition is counted on that day only (60), not over the week (841)");
  ok(!s.ready && !s.more_home.length && !s.more_abroad.length, "one shared day is not enough: no difference is shown");
  // four shared days: still collecting; five: compared
  const mk = (n) => { const X = []; let q = 0; for (let d = 0; d < 7; d++) for (let i = 0; i < 20; i++) { X.push(["ru", "2026-11-2" + d + "T10:00", "a" + q, "o", "TASS", "https://e.org/a" + q++, "", "", "", ""]); if (d < n) X.push(["ru", "2026-11-2" + d + "T10:00", "h" + q, "o", "TASS (Russian)", "https://e.org/h" + q++, "", "", "", ""]); } return build(X, named, subj).pairs.find((p) => p.id === "tass"); };
  ok(!mk(4).ready && mk(4).span.days === 4 && mk(5).ready && mk(5).span.days === 5 && mk(5).abroad.n === 100, "4 shared days: still collecting; 5: compared, over those 5 days only");
}
// every pair's outlets are feeds OSAP reads, each marked with its pair
{
  const feeds = JSON.parse(fs.readFileSync("tools/news_feeds.json", "utf8")).feeds;
  for (const p of PAIRS) for (const side of ["home", "abroad"]) for (const o of p[side]) {
    const f = feeds.filter((x) => x.outlet === o);
    ok(f.length === 1 && f[0].pair === p.id && (side === "abroad" ? /^en/.test(f[0].lang) : !/^en/.test(f[0].lang)) && !f[0].search, `${p.id} ${side}: ${o} is one feed, marked "${p.id}", in the right language`);
  }
  ok(feeds.filter((x) => x.pair).every((x) => PAIRS.some((p) => p.id === x.pair)), "no feed is marked with a pair that does not exist");
}
// the build script on a temporary index
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hva-")), ix = path.join(dir, "ix"); fs.mkdirSync(ix);
  const w = (day, rows) => fs.writeFileSync(path.join(ix, day + ".js"), `window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY["${day}"]=` + JSON.stringify(rows) + ";\n");
  w("2026-11-28", R); w("2026-11-10", [["ru", "2026-11-10T10:00", "Ukraine old", "o", "TASS (Russian)", "https://example.org/old", "", "", "", ""]]);
  const outF = path.join(dir, "hva.js"), log = execFileSync("node", ["tools/home_abroad.mjs"], { env: { ...process.env, HVA_IX: ix, HVA_OUT: outF, HVA_NOW: "2026-12-01T00:00:00Z" }, encoding: "utf8" });
  const ctx = {}; new Function("window", fs.readFileSync(outF, "utf8"))(ctx); const H = ctx.OSAP_HOMEABROAD;
  const tp = H.pairs.find((p) => p.id === "tass");
  ok(H.schema === "osap-homeabroad/1" && H.rules === RULES && H.days === 7 && tp.home.n === 100, "the build writes the page's file from the window's days only");
  ok(H.labels["c:ua"] === "Ukraine" && H.labels["c:cn"] === "China", "labels name the countries");
  ok(!/Strike in Ukraine|Moscow/.test(log), "the log carries counts, never a headline");
  fs.rmSync(dir, { recursive: true, force: true });
}
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("homeabroad: all passed");
