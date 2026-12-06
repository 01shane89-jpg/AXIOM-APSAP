// Unit test for assets/osap-trail.js model() (no browser): the share picture's "first report" is the first outlet on the story
// that makes the claim, not the first to use the exact headline the story is named by. 5 Dec 2026, Gaza tents: Jordan News wrote
// "Nearly 20,000 Displacement Tents Flooded or Damaged by Storm" at 09:28Z, 18 minutes before Anadolu's headline, and the picture
// named Anadolu first. A report that shares only the story's name (every headline says "Gaza") never becomes the first report.
// Usage: node tests/trail.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const win = { ASAP_WORLD: [] };
vm.runInNewContext(fs.readFileSync(new URL("../assets/osap-trail.js", import.meta.url), "utf8"),
  { window: win, Date, Math, JSON, Promise, Object, Array, String, isFinite, encodeURIComponent, setTimeout, clearTimeout });
const T = win.OSAP_TRAIL;
assert.ok(T && T.model, "OSAP_TRAIL.model is exported");

// [outlet, kind, home, outlet's country, date, link, headline, machine translated, country inferred]
const row = (o, cc, d, l, h) => [o, "other", "out", cc, d, l, h, 0, 0];
const AA = "https://www.aa.com.tr/en/middle-east/gaza-storm-floods-20-000-tents/4145130";
const t = {
  id: "0b33f85d2b10", t: "Gaza storm floods 20,000 tents sheltering displaced Palestinians, government says", u: AA, n: 7, r: 8,
  rows: [
    row("Gaza Board Watch", "xx", "2026-12-02T08:10", "https://gbw.x/1", "Board of Peace meets on Gaza reconstruction as storm season nears"),
    row("Jordan News", "jo", "2026-12-02T09:28", "https://www.jordannews.jo/x/59624", "Gaza: Nearly 20,000 Displacement Tents Flooded or Damaged by Storm"),
    row("Anadolu Agency", "tr", "2026-12-02T09:46", AA, "Gaza storm floods 20,000 tents sheltering displaced Palestinians, government says"),
    row("Middle East Eye (regional)", "gb", "2026-12-02T09:51", "https://www.middleeasteye.net/x", "20,000 tents sheltering displaced Palestinians flooded in heavy rains across Gaza"),
    row("Anadolu Agency", "tr", "2026-12-02T10:08", "https://www.aa.com.tr/en/middle-east/rain-threatens/4145196", "Rain threatens nearly 1,000 displacement sites in Gaza as storm hits"),
    row("Middle East Monitor (regional)", "gb", "2026-12-02T15:36", "https://www.middleeastmonitor.com/x", "Gaza storm floods 20,000 tents sheltering displaced Palestinians"),
    row("Bernama", "my", "2026-12-02T16:36", "http://www.bernama.com/x", "World : Gaza Storm Floods Over 20,000 Displacement Tents"),
    row("Dawn", "pk", "2026-12-03T02:52", "https://www.dawn.com/x", "Heavy rain floods tents, hospitals in Gaza"),
  ],
  // the builder's own groups: Anadolu's headline with the copies of it; Jordan News sits in another group
  parts: [["impact", [[[2, 3, 5, 6], 4], [[1, 4], 2], [[7], 1]]], ["next", [[[0], 1]]]],
};
const m = T.model(t, "ps", { asof: "2026-12-05 05:01Z" }, Date.parse("2026-12-05T05:00:00Z"));
assert.equal(m.first.outlet, "Jordan News", "the first outlet on the story to make the claim is the first report");
assert.equal(new Date(m.first.t).toISOString().slice(11, 16), "09:28");
assert.ok(m.repeats.some((r) => r.outlet === "Anadolu Agency"), "Anadolu becomes a repeat");
assert.ok(m.repeats.some((r) => r.outlet === "Bernama"), "\"20,000\" counts as the shared figure");
assert.ok(!m.repeats.concat(m.first).some((r) => r.outlet === "Gaza Board Watch"), "a headline sharing only the story's name and \"storm\" is not the claim");
assert.equal(new Set(m.repeats.map((r) => r.outlet)).size, m.repeats.length, "each outlet repeats once");
assert.ok(!m.repeats.some((r) => r.outlet === m.first.outlet), "the first outlet is not also a repeat");

// a story with no other report making the claim keeps its own headline as the first report
const lone = { ...t, rows: [t.rows[0], t.rows[2], t.rows[7]], parts: [["impact", [[[1], 1], [[2], 1]]], ["next", [[[0], 1]]]] };
assert.equal(T.model(lone, "ps", {}, Date.parse("2026-12-05T05:00:00Z")).first.outlet, "Anadolu Agency");
console.log("trail: all checks passed");
