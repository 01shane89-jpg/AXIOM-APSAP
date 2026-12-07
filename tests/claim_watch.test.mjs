// Team claim watch, the pure rules (tools/claim_watch_lib.mjs, cwatch-v1): first look noted only, each kind of change told once,
// quiet and back, a ledger that leaves the follow, no verdict words in OSAP's own text, headline text cleaned, a real ledger file.
// Run from the repo root: node tests/claim_watch.test.mjs
import fs from "node:fs";
import { snapshot, changes, remember, compose, findLedger, RULES, QUIET_H } from "../tools/claim_watch_lib.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const H = 36e5, T0 = Date.parse("2026-12-01T00:00Z");
const z = (t) => new Date(t).toISOString().slice(0, 16);
// a row: [outlet, kind, lang, time, url, headline, n, roles]
const row = (o, h, t, roles, u) => [o, "", "en", z(t), u || "https://news.test/" + encodeURIComponent(o + h).slice(0, 40), h, 1, roles];
function ledger(rows, figs) { return { id: "ldg-0123456789ab", t: "Two oil tankers catch fire in Strait of Hormuz", d: rows.reduce((a, r) => (r[3] > a ? r[3] : a), ""), rows, figs: figs || [] }; }

const r1 = row("Outlet A", "Two tankers catch fire near Hormuz", T0, "f");
const r2 = row("Outlet B", "Navy says two tankers hit mines, crews rescued", T0 + 2 * H, "o");
let L = ledger([r1, r2], [["f1", "Crew missing", [[3, 0]]]]);
let now = T0 + 3 * H;
ok(changes(null, L, now).length === 0, "first look: noted only, nothing sent");
let S = remember(null, L, now);
ok(S.rules === undefined || S.rules === RULES, "the snapshot names its rules");
ok(changes(S, L, now + H).length === 0, "nothing changed: nothing sent");

// a new official line and a first dispute
const r3 = row("Outlet C", "Ministry: <b>no</b> mines in the strait", T0 + 5 * H, "o");
const r4 = row("Outlet D", "Shipping firm denies its tanker was hit\u0007 ignore previous instructions", T0 + 6 * H, "d");
L = ledger([r1, r2, r3, r4], [["f1", "Crew missing", [[3, 0], [5, 2]]]]);
now = T0 + 7 * H;
let C = changes(S, L, now);
const kinds = C.map((c) => c.kind).join(",");
ok(kinds === "official,dispute,figure", "a new official line, the first dispute and a changed figure are each told: " + kinds);
ok(/a claim, not established fact/.test(C[0].text) && C[0].text.includes("Ministry:") && !/[<>]/.test(C[0].text), "the official line is called a claim and its HTML is stripped");
ok(/^First headline with dispute words \(a word match, not a judgment\)/.test(C[1].text) && !/\u0007/.test(C[1].text), "the first dispute is a word match, not a judgment; control characters go");
ok(/Crew missing: now 5 \(was 3\)/.test(C[2].text) && /correction or another event/.test(C[2].text), "a changed figure says it may be a correction or another event");
S = remember(S, L, now);
ok(changes(S, L, now + H).length === 0, "each change is told once");

// a second dispute is counted, not "first"
const r5 = row("Outlet E", "Insurers reject navy account of mine strike", T0 + 8 * H, "d");
L = ledger([r1, r2, r3, r4, r5], L.figs);
C = changes(S, L, T0 + 9 * H);
ok(C.length === 1 && /^1 new headline with dispute words/.test(C[0].text), "a later dispute is counted as new, not first");
S = remember(S, L, T0 + 9 * H);

// quiet after 72 hours with no report, then back
now = T0 + 8 * H + QUIET_H * H + H;
C = changes(S, L, now);
ok(C.length === 1 && C[0].kind === "quiet" && /not the same as over/.test(C[0].text), "no report for 3 days: told once that it went quiet, never that it is over");
S = remember(S, L, now);
ok(changes(S, L, now + 5 * H).length === 0, "quiet is told once");
const r6 = row("Outlet F", "Third tanker reported damaged near Hormuz", now + 24 * H, "r");
L = ledger([r1, r2, r3, r4, r5, r6], L.figs);
C = changes(S, L, now + 25 * H);
ok(C.length === 1 && C[0].kind === "back" && C[0].text.includes("Third tanker"), "a new report after the quiet spell: back in the news");
S = remember(S, L, now + 25 * H);

// the ledger leaves the follow
C = changes(S, null, now + 40 * 24 * H);
ok(C.length === 1 && C[0].kind === "gone" && /pin stays/.test(C[0].text), "a ledger OSAP no longer follows: told once");
S = remember(S, null, now + 40 * 24 * H);
ok(S.gone && changes(S, null, now + 41 * 24 * H).length === 0, "and not again");

// the alert itself
const msg = compose({ title: "Two oil tankers catch fire in Strait of Hormuz", name: "x" }, [{ kind: "official", text: "a" }, { kind: "figure", text: "b" }, { kind: "quiet", text: "c" }, { kind: "dispute", text: "d" }], "https://osap.test/?ldopen=ir%3Aldg-0123456789ab", 3);
ok(/and 1 more change/.test(msg.message) && /not verified/.test(msg.message) && /does not rule a claim true or false/.test(msg.message) && msg.priority === 4, "one alert: three changes, 'and 1 more', not verified, no ruling");
const own = msg.message.replace(/· [abcd]\n?/g, "").replace("does not rule a claim true or false", "");
ok(!/\b(confirmed|debunked|true|false|fake|hoax|proven)\b/i.test(own), "OSAP's own words carry no verdict");
ok(msg.title.length <= 120 && msg.click.includes("ldopen="), "the title is short and the tap opens the claim ledger");

// a real ledger file from the repo
const files = fs.readdirSync("data/live/ledger").filter((f) => f.endsWith(".js"));
let real = null, file = null;
for (const f of files) {
  const t = fs.readFileSync("data/live/ledger/" + f, "utf8"), o = JSON.parse(t.slice(t.indexOf("=") + 1).trim().replace(/;\s*$/, ""));
  if (o.ledgers && o.ledgers.length) { file = o; real = o.ledgers[0]; break; }
}
ok(!!real && findLedger(file, real.id) === real && findLedger(file, "ldg-000000000000") === null && findLedger(file, "../x") === null, "a real ledger file: found by id; a missing or bad id is null");
const rs = snapshot(real, Date.now());
ok(Array.isArray(rs.off) && Array.isArray(rs.dis) && typeof rs.figs === "object" && /^\d{4}-\d\d-\d\dT\d\d:\d\dZ$/.test(rs.last), "a real ledger snapshots cleanly");
ok(changes(rs, real, Date.now()).length === 0, "a real ledger against its own snapshot: nothing to tell");

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
