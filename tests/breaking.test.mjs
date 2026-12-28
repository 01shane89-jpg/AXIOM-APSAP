// Breaking stories (tools/breaking_lib.mjs, rules breaking-v2): a story many outlets have only just started to report leads World and
// its country's page, whatever older stories have gathered over three days (owner 2026-12-28, the US strike on Havana).
// Planted cases, no network. Run from the repo root: node tests/breaking.test.mjs
import assert from "node:assert/strict";
import { breaking, newLead, breakingFirst, burstWithin, live, spreadBreaking, BR_MIN } from "../tools/breaking_lib.mjs";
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

// the United States page, 28 Dec 2026 12:18Z: most of its reports of the strike are the ones Cuba's story is made of
{
  const src = (us, h = 2) => us.map((u) => ["O", "other", "out", "us", iso(END - h * 36e5), u, "", 0, 0]);
  const L = (n, k) => Array.from({ length: n }, (_, i) => "https://" + k + i + ".test/"), cuba = L(40, "c"), br0 = { n: 40, d0: "2026-12-28T07:16", at: iso(END), w: ["cuba", "strike"], l: cuba };
  const mk = (extra = {}) => new Map([["cu", { stories: [{ id: "cu1", t: "strike", n: 60, u: cuba[0], src: src(cuba), br: { ...br0 } }] }],
    ["us", { stories: [{ id: "flights", t: "flights", n: 17, src: src(L(17, "f")) }, { id: "us1", t: "U.S. launches strikes", n: 14, src: src(cuba.slice(0, 10).concat(L(4, "u"))), ...extra }, { id: "few", t: "react", n: 9, src: src(cuba.slice(20, 23).concat(L(6, "r"))) }] }]]);
  const b1 = mk(), u = () => b1.get("us").stories;
  assert.equal(spreadBreaking(b1), 1, "one US story is mostly that event's reports");
  assert.deepEqual(u().map((s) => s.id), ["us1", "flights", "few"], "and it leads the United States page, above a story with more outlets");
  assert.ok(u()[0].br.from === "cu" && u()[0].br.n === 40 && u()[0].br.l.length === 44, "with Cuba's count and both countries' links");
  assert.ok(!u()[2].br, "a story with only a third of its reports in it is not marked");
  // 13:35Z: the strike's US story had 20 reports, 8 of them in Cuba's, and Russia's protest (3 US reports, all in Russia's story) led the page
  const ru = L(20, "r"), late = (k, n) => new Map([["cu", { stories: [{ id: "cu1", t: "strike", n: 60, u: cuba[0], src: src(cuba), br: { ...br0 } }] }],
    ["ru", { stories: [{ id: "ru1", t: "Russia condemns", n: 20, u: ru[0], src: src(ru), br: { ...br0, n: 20, w: ["russia", "condemns"] } }] }],
    ["us", { stories: [{ id: "us1", t: "U.S. launches strikes", n, src: src(cuba.slice(0, k).concat(L(n - k, "u"))) }, { id: "say", t: "Russia denounces", n: 3, src: src(ru.slice(0, 3)) }] }]]);
  const b2 = late(8, 20);
  assert.equal(spreadBreaking(b2), 1, "a page takes one mark from other countries");
  assert.ok(b2.get("us").stories[0].id === "us1" && b2.get("us").stories[0].br.n === 40 && !b2.get("us").stories[1].br, "the strike leads the United States page, not the protest about it");
  const b3 = late(8, 40); spreadBreaking(b3);
  assert.ok(!b3.get("us").stories.find((s) => s.id === "us1").br, "eight shared reports of forty are too few");
  // 14:47Z: Cuba's story had taken in the reports of a warship two days before; 14:54Z: a US story led with an old report that had joined it
  const b4 = late(8, 20), warship = { id: "ship", t: "US warship spotted off Cuba", n: 13, src: src(cuba.slice(20, 33), 48) }; b4.get("us").stories.unshift(warship); spreadBreaking(b4);
  assert.ok(!warship.br && b4.get("us").stories[0].id === "us1", "reports from before the event do not count: the strike leads, not the warship");
  const mixed = late(0, 0), rel = src(cuba.slice(0, 6)).map((r) => [...r.slice(0, 6), "Cuba breaks diplomatic relations with the United States", 0, 0]), old = ["O", "other", "out", "kz", iso(END - 57 * 36e5), "https://old.test/", "35th anniversary of diplomatic relations", 1, 0];
  mixed.get("us").stories = [{ id: "mix", t: old[6], u: old[5], s: "O", n: 7, src: [old, ...rel] }]; spreadBreaking(mixed);
  const mx = mixed.get("us").stories[0];
  assert.ok(mx.br && mx.t === rel[0][6] && rel.some((r) => r[5] === mx.u), "a marked story is led by a headline of its new reports, with that report's link");
  const two = late(8, 20); two.get("us").stories[1] = { id: "say", t: "Russia denounces", n: 6, src: src(ru.slice(0, 6)) }; spreadBreaking(two);
  assert.deepEqual(two.get("us").stories.map((s) => !!s.br), [true, true], "a second event with five or more reports there is marked too, after the biggest");
  assert.equal(spreadBreaking(b1), 0, "a mark that came from another country does not travel on");
  assert.equal(spreadBreaking(mk({ b: "state-only" })), 0, "never a story only state media carried");
}
console.log("breaking: all checks passed");
