// Breaking stories (tools/breaking_lib.mjs, rules breaking-v2): a story many outlets have only just started to report leads World and
// its country's page, whatever older stories have gathered over three days (owner 2026-12-28, the US strike on Havana).
// Planted cases, no network. Run from the repo root: node tests/breaking.test.mjs
import assert from "node:assert/strict";
import { breaking, newLead, breakingFirst, burstWithin, live, BR_MIN } from "../tools/breaking_lib.mjs";
import { buildCountry } from "../tools/stories_lib.mjs";
import { worldStories } from "../tools/world_lib.mjs";

const END = Date.parse("2026-12-28T07:40Z"), iso = (ms) => new Date(ms).toISOString().slice(0, 16);
const rep = (i, minAgo, title, x = {}) => ({ ms: END - minAgo * 6e4, date: iso(END - minAgo * 6e4), outlet: "Outlet " + i, kind: "other", occ: "", home: "out", about: true, link: "https://o" + i + ".test/" + minAgo, title, orig: "", ...x });
const many = (n, minAgo, title, x) => Array.from({ length: n }, (_, i) => rep(i, minAgo + (i % 20), title, x));

const now = breaking(many(20, 5, "US launches strike on Havana"), END);
assert.equal(now.n, 20, "20 outlets in the last half hour and none before: breaking");
assert.equal(now.d0, iso(END - 24 * 6e4), "it says when the first of them came");
assert.equal(breaking(many(BR_MIN - 1, 5, "US launches strike on Havana"), END), null, "a few outlets are not enough");
assert.equal(breaking([5, 180, 360, 540, 720, 900, 1080, 1260, 1440, 1620, 1800].flatMap((m) => many(m === 5 ? 20 : 15, m, "Talks go on")), END), null, "a story that has been big all day is not breaking");
// the burst becomes "the busiest 3 hours before" once it is 3 hours old (the real strike at 10:50Z): it must keep its mark for 6 hours
const aged = [...many(50, 200, "US strikes Havana"), ...many(40, 30, "US strikes Havana")];
assert.ok(breaking(aged, END), "3.5 hours after its burst, with 40 outlets still reporting, it is still breaking");
assert.equal(breaking([...many(50, 9.5 * 60, "US strikes Havana"), ...many(20, 30, "US strikes Havana")], END), null, "9 hours after, it is not");
assert.equal(breaking([...many(50, 200, "US strikes Havana"), ...many(5, 30, "US strikes Havana")], END), null, "nor when outlets have stopped reporting it");
assert.ok(burstWithin(aged, END, 24) && !burstWithin(many(20, 28 * 60, "x"), END, 24), "World remembers a burst for a day");
assert.ok(breaking([...many(40, 5, "US strikes Havana"), ...many(15, 6 * 60, "US may strike Havana")], END), "but one that suddenly spreads much faster is");
assert.equal(breaking(many(20, 5, "Strike", { kind: "state", occ: "ru" }), END), null, "state media of one government count once, so they cannot make a story breaking on their own");
assert.equal(breaking(many(20, 5, "Ebola toll rises", { about: false }), END), null, "a story filed under a country its headlines do not name is not breaking there");
assert.equal(breaking(many(20, 5, "Strike").map((r) => ({ ...r, date: "2026-12-28T00:00", ms: Date.parse("2026-12-28T00:00Z") })), Date.parse("2026-12-28T00:30Z")), null, "a report that gives only a day says nothing about the hour");
assert.equal(breaking(many(20, -120, "Strike"), END), null, "a report stamped in the future (local time without a zone) does not count");
assert.equal(newLead([rep(1, 9, "Strike on Havana, says state agency", { kind: "state" }), rep(2, 8, "US strike on Havana port", { orig: "x" }), rep(3, 7, "US strike hits Havana port"), rep(4, 6, "Oil prices jump")]).outlet, "Outlet 3",
  "led by an outlet's own words, never a machine translation or state media while there is another");

const S = [["a", 0, []], ["b", 12, ["strike", "cuba", "trump"]], ["c", 40, ["strike", "cuba", "trump", "precision"]], ["d", 11, ["building", "collapse", "germany"]]].map(([id, n, w]) => ({ id, br: n ? { n, w } : null }));
assert.deepEqual(breakingFirst(S, (x) => x.br).list.map((x) => x.id), ["c", "d", "a", "b"], "biggest first; one event filed twice leads once, and its copy keeps its ordinary place");
const M = (id, cc, n, w, d0) => ({ id, cc, br: { n, w, d0 } });
const split = [M("de", "de", 19, ["building", "collapses", "germany"], "2026-12-28T06:30"), M("cu1", "cu", 17, ["cuba", "precision", "strike", "trump"], "2026-12-28T07:15"), M("cu2", "cu", 15, ["attacks", "cuba", "shipyard", "trump"], "2026-12-28T07:20")];
assert.deepEqual(breakingFirst(split, (x) => x.br).lead.map((x) => x.id), ["cu1", "de"], "one country's event still split in two stories leads once, sized by both");
split[2].br.d0 = "2026-12-28T05:00";
assert.equal(breakingFirst(split, (x) => x.br).lead.length, 3, "two shared words alone, hours apart, are two events");
split.push(M("cu3", "cu", 13, ["kremlin", "aggression", "unprovoked"], "2026-12-28T07:46"));
assert.deepEqual(breakingFirst(split, (x) => x.br, 3, true).lead.map((x) => x.id), ["de", "cu1"], "on World a country takes one place, so reactions to an event do not fill the top");
assert.equal(breakingFirst(split, (x) => x.br, 3).lead.length, 3, "its own page still leads with each");
assert.equal(live({ br: { n: 20, at: "2026-12-28T07:40" } }, END + 4 * 36e5), null, "a mark hours old no longer counts");

// the Havana case, planted: three days of "may strike" from 60 outlets, the strike from 20 outlets abroad, 20 headlines by outlets at home
const row = (i, h, title) => ({ ccs: ["cu"], date: iso(END - h * 36e5), title, orig: "", outlet: "Paper " + i, link: "https://p" + i + ".test/" + Math.round(h * 60), flags: "" });
const reps = [];
for (let i = 0; i < 60; i++) reps.push(row(i, 30 + (i % 30), "Lawmakers warn Trump against military action in Cuba"));
for (let i = 0; i < 20; i++) reps.push(row(i, 0.1 + i / 60, "US launches precision strike on Havana port, Trump says"));
for (let i = 0; i < 20; i++) reps.push({ ...row(200 + i, 10 + i, "Cuba sugar harvest number " + "abcdefghijklmnopqrst"[i].repeat(5) + " opens"), outlet: "Granma Diario" });
const book = { of: (o) => ({ kind: "other", cc: o === "Granma Diario" ? "cu" : "gb", how: "" }) };
const c = buildCountry("cu", reps, book, (t) => (/cuba|havana/i.test(t) ? ["cu"] : []), { end: END });
assert.match(c.stories[0].t, /precision strike/, "the strike leads the country, above the story three times its size");
assert.ok(c.stories[0].br && c.stories[0].br.n === 20 && !c.stories[0].b, "marked breaking, and not a blindspot because outlets at home have not filed yet");
assert.ok(c.stories.some((s) => s.n === 60 && !s.br), "the older story keeps its count and is not marked");
const w = worldStories(new Map([["cu", c]]), { end: END });
assert.match(w.stories[0].t, /precision strike/, "it leads World too");
assert.ok(w.stories[0].br && w.stories.slice(1).every((s) => !s.br), "World marks only the story that leads");
const later = worldStories(new Map([["cu", c]]), { end: END + 5 * 36e5 });
assert.ok(later.stories.every((s) => !s.br), "read five hours later nothing is breaking");
// ten hours on, with still no outlet at home on it: no longer breaking, a blindspot on the country's page, and still on World
const c10 = buildCountry("cu", reps, book, (t) => (/cuba|havana/i.test(t) ? ["cu"] : []), { end: END + 10 * 36e5 }), s10 = c10.stories.find((s) => /precision strike/.test(s.t));
assert.ok(s10 && s10.b === "outside-only" && !s10.br && s10.wk, "marked not covered at home");
assert.ok(worldStories(new Map([["cu", c10]]), { end: END + 10 * 36e5 }).stories.some((s) => /precision strike/.test(s.t)), "but World keeps it");
console.log("breaking: all checks passed");
