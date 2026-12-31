// Since when? (rules since-v1, tools/since_lib.mjs) on made-up headlines, then the build (tools/since.mjs) on a temporary index.
// Run from the repo root: node tests/since.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { RULES, lookback, apart, build, claimsOf, rivals, sidesOf } from "../tools/since_lib.mjs";
import { tierOfPath } from "../tools/tiers.mjs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const lb = (t) => { const x = lookback(t, 2026); return x ? [x.kind, x.lo, x.hi].join(" ") : null; };

// 1. reading a look-back
ok(lb("Storm is the worst since 2006") === "worst 2006 2006", "since a year is that year");
ok(lb("First visit by a minister in 14 years") === "first 2011 2013", "in 14 years is a year either way");
ok(lb("Central bank takes rates to 31-year high") === "high 1994 1996" && lb("Oil output at 23-year low") === "low 2002 2004", "31-year high and 23-year low");
ok(lb("First cyclone in 150 years hits islands") === "first 1868 1884", "a round 150 years is loose by 5%");
ok(lb("Coldest day in almost twenty years").endsWith(" 2008") && lb("Coldest day in almost twenty years").includes("2005"), "almost twenty years: shorter than 20, and a year of slack " + lb("Coldest day in almost twenty years"));
ok(lb("First measles death in more than 4 decades").endsWith(" 1986") && +lb("First measles death in more than 4 decades").split(" ")[1] <= 1977, "more than four decades reaches back, never forward");
ok(lb("Largest build-up since World War II") === "high 1939 1945" && lb("First shots since the end of World War II") === "first 1939 1945", "since World War II");
ok([["Highest price in 26 months"], ["First time in history"], ["Man, 65, is first in 2 days"], ["He was jailed in 2006"], ["First phase will finish in two years' time"], ["Deadliest mine disasters: major tragedies since 1936"], ["First flight since 2026"]].every(([t]) => lb(t) === null),
  "months, history, future times, lists after a colon and this year are not look-backs");
ok(apart({ lo: 2012, hi: 2012 }, { lo: 2007, hi: 2007 }) && !apart({ lo: 2014, hi: 2014 }, { lo: 2011, hi: 2013 }), "a one-year gap is rounding, not a difference");

// 2. groups, sides and what counts as a difference
let k = 0;
const row = (t, outlet, d = "2026-12-20T10:00", cc = "au", flags = "", orig = "") => [cc, d, t, orig, outlet, "https://example.org/" + k++, "", flags, "", ""];
const R = [
  row("Sydney set for coldest Christmas in 14 years", "Paper A"), row("Sydney shivers through coldest Christmas since 2012", "Paper B"),
  row("Cold rain empties Sydney beaches, coldest Christmas since 2007", "Paper C", "2026-12-21T09:00", "gr", "m", "Κρύο"), row("Sydney celebrates coldest Christmas in almost 20 years", "Paper D"),
  row("Minister makes first visit to Tripoli port since 2011", "Paper A", "2026-12-18T10:00", "ly"), row("Minister on first visit to Tripoli port in 15 years", "Paper B", "2026-12-18T12:00", "ly"),
  row("Lonely claim is the worst flood since 1950", "Paper A"),
  row("Same outlet twice says worst harvest since 1950", "Paper A"), row("Same outlet twice says worst harvest since 1950", "Paper A"),
];
const C = build(R), syd = C[0], tri = C[1];
ok(C.length === 2, "a claim needs two outlets " + C.length);
ok(syd.differ && syd.n === 4 && syd.s.length === 2 && syd.s.map((s) => s.lo).sort().join() === "2007,2012" && syd.s.every((s) => s.n === 2), "2012 against 2007, two outlets each, comes first");
ok(!tri.differ && tri.s.length === 1 && tri.s[0].lo === 2011 && tri.s[0].n === 2, "since 2011 and in 15 years agree");
ok(syd.s.flatMap((s) => s.r).find((r) => r[0] === "Paper C")[5] === "Κρύο", "a machine translated headline keeps its original");
ok(syd.q.includes("sydney") && C.every((c) => Object.keys(c).join() === "id,cc,kind,d0,d,n,differ,q,s"), "the archive words are the event's own, and no verdict is stored");
const two = (a, b, c) => build([row(a, "Paper A"), row(a, "Paper B"), row(b, "Paper C"), ...(c ? [c] : [])]).some((x) => x.differ);
ok(!two("Pusan National University student assembly meets for first time in 8 years over impeachment", "Yonsei University student assembly meets for first time in 2 years over impeachment"), "two universities are two events, not a difference");
ok(!two("Bank of Japan raises interest rate to 31-year high", "Japanese business confidence jumps to 40-year high ahead of Bank interest rate move"), "two different measures are not a difference");
ok(two("UN set for first caretaker secretary general in 65 years after failing to agree", "The first time in 81 years that the UN failed to elect a new General Secretary"), "the same body, different years: a difference to look at");
ok(!build([row("Sydney set for coldest Christmas in 14 years", "Paper A"), row("Sydney coldest Christmas since 2007", "Paper C")]).some((x) => x.differ), "two outlets alone are too few to call a difference");
ok(build(R, (t) => /Sydney/.test(t)).length === 1, "sport and show business can be left out");
ok(!build([row("Sydney set for coldest Christmas in 14 years", "Paper A", "2026-12-01T10:00"), row("Sydney set for coldest Christmas since 2012 again", "Paper B")]).length, "reports weeks apart are not one event");
const c2 = claimsOf(R); ok(rivals(c2.find((c) => c.o === "Paper B" && c.lo === 2012), c2.find((c) => c.o === "Paper C")) && sidesOf(c2.filter((c) => /Sydney/.test(c.t))).length === 2, "sides and rivals on their own");
const rev = build(R.slice().reverse()); ok(JSON.stringify(rev) === JSON.stringify(C), "the order rows arrive in changes nothing");

// 3. the build
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "since-")), ix = path.join(dir, "ix"), out = path.join(dir, "since.js"); fs.mkdirSync(ix);
  const w = (day, rows) => fs.writeFileSync(path.join(ix, day + ".js"), `window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY["${day}"]=` + JSON.stringify(rows) + ";\n");
  const env = { ...process.env, SINCE_IX: ix, SINCE_OUT: out, SINCE_NOW: "2026-12-22T00:00:00Z", OSAP_COMMERCIAL: "" };
  const none = spawnSync("node", ["tools/since.mjs"], { env, encoding: "utf8" });
  ok(none.status === 1 && !fs.existsSync(out), "no index to read: it stops and writes nothing, never an empty list");
  w("2026-12-20", R); w("2026-11-01", [row("Old storm worst since 1999", "Paper A", "2026-11-01T10:00"), row("Old storm worst since 1999, says bureau", "Paper B", "2026-11-01T10:00")]);
  const log = execFileSync("node", ["tools/since.mjs"], { env, encoding: "utf8" }), W = {}; new Function("window", fs.readFileSync(out, "utf8"))(W);
  ok(W.OSAP_SINCE.rules === RULES && W.OSAP_SINCE.claims.length === 2 && W.OSAP_SINCE.read === 1, "the build reads the window's days only");
  ok(!/Sydney|Tripoli/.test(log), "the log carries counts, never a headline");
  w("2026-12-20", R.map((r) => (r[4] === "Paper C" || r[4] === "Paper D" ? r.map((v, i) => (i === 7 ? "n" : v)) : r)));
  execFileSync("node", ["tools/since.mjs"], { env: { ...env, OSAP_COMMERCIAL: "true" } }); const P = {}; new Function("window", fs.readFileSync(out, "utf8"))(P);
  ok(!/Paper [CD]/.test(JSON.stringify(P.OSAP_SINCE)), "the sold version leaves non-commercial sources out");
  fs.rmSync(dir, { recursive: true, force: true });
}
// 4. the plan: Full, like the other checks
ok(tierOfPath("data/live/since.js") === "full", "the file needs Full");
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("since: all passed");
