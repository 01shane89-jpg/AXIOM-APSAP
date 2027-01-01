// The Free plan's one full trail a day (tools/trail_day.mjs; owner 21 Dec 2026). One thread a UTC day, the same one all day, brought
// up to date while its thread lasts; never a second trail, and never one the plan rules open to Free any other way.
// Run from the repo root: node tests/trail_day.test.mjs
import assert from "node:assert/strict";
import { dayTrail, DSCHEMA, MIN_OUTLETS } from "../tools/trail_day.mjs";
import { tierOfPath, allows } from "../tools/tiers.mjs";
const NOW = Date.parse("2026-12-21T09:00:00Z"), H = 36e5;
const row = (u, kind = "other") => ["Outlet " + u, kind, "", "us", "2026-12-21T01:00", "https://x.test/" + u, "Headline " + u, 0, 0];
const thread = (id, us, o = {}) => ({ id, t: "Story " + id, u: "https://x.test/" + us[0], n: us.length, r: us.length, k: { other: us.length }, rows: us.map((u) => row(u)), dev: [0, 1], parts: [["what", [[[0], 1]]]], names: [], ...o });
const story = (cc, us) => ({ cc, u: "https://x.test/" + us[0], src: us.slice(0, 2).map((u) => row(u)) });
const A = ["a1", "a2", "a3", "a4", "a5"], B = ["b1", "b2", "b3", "b4"], C = ["c1", "c2"];
const T = { us: [thread("s1", C), thread("s2", A)], fr: [thread("f1", B)] }, of = (cc) => T[cc] || [];
const world = [story("us", C), story("us", A), story("fr", B)], meta = { asof: "now", method: "m", hours: 72 };

const one = dayTrail(null, world, of, NOW, meta);
assert.equal(one.schema, DSCHEMA); assert.equal(one.day, "2026-12-21");
assert.equal(one.threads.length, 1, "one trail and no more");
assert.equal(one.threads[0].id, "s2", `the first World story whose trail has ${MIN_OUTLETS} or more outlets`);

// later the same day another story leads: the pick stays, and its thread is brought up to date
const T2 = { ...T, us: [thread("s9", [...A, "a6"])] };
const later = dayTrail(one, [story("fr", B), story("us", A)], (cc) => T2[cc] || [], NOW + 10 * H, meta);
assert.equal(later.day, "2026-12-21"); assert.equal(later.threads[0].rows.length, 6, "the same story, with its newest report"); assert.equal(later.cc, "us");
// built twice from the same input: the same file
assert.deepEqual(dayTrail(one, world, of, NOW, meta), one);
// the thread is gone from the window: the day keeps its last copy, with its own time
assert.deepEqual(dayTrail(one, [story("fr", B)], (cc) => (cc === "fr" ? T.fr : []), NOW + H, { ...meta, asof: "later" }), one);

// the next day: a new story, not yesterday's, though yesterday's still leads
const next = dayTrail(later, world, of, NOW + 24 * H, meta);
assert.equal(next.day, "2026-12-22"); assert.equal(next.threads[0].id, "f1"); assert.equal(next.past[0][0], "2026-12-21");
// nothing else qualifies: yesterday's story again rather than none; and nothing at all keeps the last copy
assert.equal(dayTrail(later, [story("us", A)], of, NOW + 24 * H, meta).threads[0].rows.length, 5);
assert.deepEqual(dayTrail(one, [], of, NOW + 24 * H, meta), one);
assert.equal(dayTrail(null, [], of, NOW, meta), null, "nothing to show is no file, never an empty trail");
// one government's line alone is not picked; a damaged file is not trusted
assert.equal(dayTrail(null, [story("ru", B)], () => [thread("r1", B, { k: { state: 4 } })], NOW, meta), null);
assert.equal(dayTrail({ ...one, threads: [T.us[1], T.fr[0]] }, world, of, NOW, meta).threads.length, 1, "a file with two trails is replaced by one with one");

// the plan rules: Free opens this one file; and since 30 Dec 2026 every country's trail; Story coverage and the claim ledger are Full
assert.ok(allows("free", tierOfPath("data/live/trail-day.js")));
for (const p of ["data/live/threads/us.js", "data/live/threads/ww.js"]) assert.ok(allows("free", tierOfPath(p)), p + " is free");
for (const p of ["data/live/threads/trail-day.js", "data/live/trail-day/us.js", "data/live/trail-day.json", "data/live/stories/us.js", "data/live/ledger/us.js"])
  assert.ok(!allows("free", tierOfPath(p)) && allows("full", tierOfPath(p)), p + " is Full");
console.log("trail_day: all checks passed");
