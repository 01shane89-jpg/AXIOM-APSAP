// Flash alerts planted case (tools/flash_proof.mjs): the case file, the planted items, and how a page's matches are judged.
// The real-page replay runs in map-smoke (tests/flash_proof_smoke.mjs). Run from the repo root: node tests/flash_proof.test.mjs
import fs from "node:fs";
import { readCase, plantedItems, judge, lastOk, stamp, SCHEMA } from "../tools/flash_proof.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const throws = (f) => { try { f(); return false; } catch (e) { return true; } };

// the case file in the repo
const fx = readCase(JSON.parse(fs.readFileSync("tools/flash_proof_case.json", "utf8")));
ok(fx.positive.length >= 2 && new Set(fx.positive.map((p) => p.outlet)).size >= 2, "the case has two outlets' reports of one event");
ok((fx.negative || []).length >= 1, "the case has at least one negative that must not flash");
ok(throws(() => readCase({ schema: "osap-flash-proof-case/1", cc: "ph", positive: [{ outlet: "A", title: "x" }, { outlet: "A", title: "y" }] })), "one outlet twice is refused: a flash needs two sources");
ok(throws(() => readCase({ schema: "other", cc: "ph", positive: [] })), "a file that is not a case is refused");

// planted items: fresh, on a reserved host, never mistaken for real reports
const now = Date.UTC(2026, 11, 17, 13, 0);
const pl = plantedItems(fx, now);
ok(pl.pos.length === fx.positive.length && pl.neg.length === fx.negative.length, "one planted item per headline");
ok(pl.pos.concat(pl.neg, pl.old).every((i) => /^https:\/\/planted\.osap\.invalid\//.test(i.link)), "every planted link is on the reserved .invalid host");
ok(pl.pos.every((i) => Date.parse(i.date + "Z") <= now && Date.parse(i.date + "Z") >= now - 60 * 6e4), "planted items are dated within the last hour, so the push check would still send them");
ok(new Set(pl.pos.concat(pl.neg, pl.old).map((i) => i.link)).size === pl.pos.length + pl.neg.length + pl.old.length, "every planted item has its own link");
ok(stamp(now) === "2026-12-17T13:00", "dates are UTC minutes, as the news files keep them");

// judging what the page matched
const row = (i, o) => Object.assign({ url: i.link, t: fx.positive[0].title, rt: i.title, gk: "ev1", ns: 2, off: 0, sev: 1 }, o);
const good = pl.pos.map((i) => row(i)).concat(pl.neg.map((i) => ({ url: i.link, t: i.title, rt: i.title, gk: i.link, ns: 1, off: 0, sev: 1 })))
  // the follow-up: one serious event with two sources, first reported when its older report was
  .concat(pl.old.map((i) => ({ url: i.link, t: pl.old[0].title, rt: i.title, gk: "ev-old", ns: 2, off: 0, sev: 1, t0: Date.parse(pl.old[0].date + "Z") })));
let r = judge(good, pl);
ok(r.ok && r.checks.every((c) => c.ok), "two outlets grouped into one serious event, negatives quiet: fired");
r = judge(good.filter((m) => m.url !== pl.pos[1].link), pl);
ok(!r.ok, "a planted report the page did not match: red");
r = judge(pl.pos.map((i, k) => row(i, { gk: "ev" + k, ns: 1 })).concat(good.slice(pl.pos.length)), pl);
ok(!r.ok && r.checks.some((c) => !c.ok && /grouped/.test(c.what)), "reports the page no longer groups into one event: red");
r = judge(pl.pos.map((i) => row(i, { t: "Parade held downtown", rt: "Parade held downtown" })).concat(good.slice(pl.pos.length)), pl);
ok(!r.ok && r.checks.some((c) => !c.ok && /serious/.test(c.what)), "a rule that no longer finds the event serious: red");
r = judge(good.slice(0, pl.pos.length).concat(pl.neg.map((i) => ({ url: i.link, t: "Bomb kills 4", rt: i.title, gk: i.link, ns: 2, off: 0, sev: 1 }))), pl);
ok(!r.ok && r.checks.some((c) => !c.ok && /not a flash/.test(c.what)), "a negative that flashes (a rule that flags everything): red");
const oldRows = (o) => good.map((m) => (m.gk === "ev-old" ? { ...m, ...o } : m));
ok(pl.old.length === 2 && Date.parse(pl.old[0].date + "Z") < now - 24 * 36e5 && Date.parse(pl.old[1].date + "Z") > now - 36e5, "the follow-up: first reported over a day ago, newest report within the hour");
r = judge(oldRows({ t0: Date.now() - 6e4 }), pl);
ok(!r.ok && r.checks.some((c) => !c.ok && /follow-up/.test(c.what)), "a follow-up to an old event that flashes: red");
r = judge(oldRows({ ns: 1 }), pl);
ok(!r.ok, "a follow-up the page no longer groups with its first report proves nothing: red");
ok(!judge([], pl).ok, "a page that matched nothing: red");

// last proved able to fire
const at = "2026-12-17T13:00:00.000Z", before = { schema: SCHEMA, last_ok: "2026-12-16T13:00:00.000Z" };
ok(lastOk({ ok: true, at }, before) === at, "a run that fired is the new last proof");
ok(lastOk({ ok: false, at }, before) === before.last_ok, "a failed run keeps the day it last fired");
ok(lastOk({ ok: false, at }, null) === null && lastOk({ ok: false, at }, { schema: SCHEMA, last_ok: "nope" }) === null, "never fired (or an unreadable file): none");

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
