// Readable sources for a story behind a subscription (assets/osap-readable.js, owner 2026-12-22): which links are on subscription
// sites, and which other headlines count as the same story. The headlines are the real ones of 21-22 Dec 2026. Also: the word lists
// keep "Trump administration" headlines (tools/relevance.json), which the pool dropped when no other listed word was in them.
import assert from "node:assert/strict";
import fs from "node:fs";
import { compileRelevance, relevance } from "../tools/topics_lib.mjs";
const w = {}; new Function("window", fs.readFileSync("assets/osap-readable.js", "utf8"))(w);
const { gated, matcher } = w.OSAP_READABLE;

assert.ok(gated("https://www.washingtonpost.com/investigations/2026/12/21/x/"));
assert.ok(gated("https://asia.nikkei.com/politics/x") && gated("https://www.ft.com/content/1"));
assert.ok(!gated("https://www.msn.com/en-us/news/politics/washington-post-story/ar-1"), "a copy on an open site is not marked");
assert.ok(!gated("https://notft.com/x") && !gated("https://www.politico.com/news/x") && !gated("") && !gated("javascript:alert(1)"));

const T0 = Date.parse("2026-12-21T23:50Z"), H = 36e5, ID = "https://www.washingtonpost.com/a";
const rows = [
  ["Trump administration signs deal to sell Red Cross headquarters to president’s library foundation", ID, 0],
  ["Trump administration agrees to sell Red Cross HQ to Trump's library foundation, Washington Post reports", "https://www.straitstimes.com/a", 1],
  ["‘US government sells Red Cross building behind closed doors and far below market value to Trump Foundation’", "https://www.ad.nl/a", 1.5],
  ["Red Cross surprised by Trump administration plans to sell its historic headquarters building", "https://www.politico.com/a", 1],
  ["Trump administration signs deal to sell Red Cross headquarters to library foundation", "https://www.politico.com/b", 2],
  ["Trump administration signs deal to sell Red Cross headquarters to president’s library foundation", "https://www.nytimes.com/a", 1],
  ["Trump administration signs deal to sell Red Cross headquarters to president’s library foundation", "https://old.example/a", -80],
  ["Red Cross arrives to attend an emergency and finds a lifeless woman in a house", "https://amprensa.com/a", -5],
  ["Trump administration proposes paying married stay-at-home parents", "https://thehill.com/a", 1],
  ["Olympian seeks more than $3M from Trump administration after failed Reflecting Pool case", "https://thehill.com/b", 1],
];
for (let i = 0; i < 400; i++) rows.push([["Senate passes budget", "Trump visits Ohio", "President signs trade order", "Police arrest suspect in deal gone wrong"][i % 4] + " number" + i, "https://f" + i + ".example/x", i % 40 - 20]);
const m = matcher([{ id: ID, title: rows[0][0], link: ID, ms: T0 }, { id: "short", title: "Vance speaks", link: "https://ft.com/x", ms: T0 }]);
rows.forEach((r) => m.scan(r, r[0], r[1], T0 + r[2] * H));
const got = m.found(ID).map((h) => h.link);
assert.deepEqual([...got].sort(), ["https://www.ad.nl/a", "https://www.politico.com/b", "https://www.straitstimes.com/a"], "the open outlets, one line a site; no subscription site, no 80-hour-old copy, no other Red Cross or Trump story");
assert.deepEqual(m.found("short"), [], "a headline too short to compare has no matches");
assert.deepEqual(m.found("unknown"), []);

const R = compileRelevance(JSON.parse(fs.readFileSync("tools/relevance.json", "utf8")), []);
for (const t of [rows[1][0], rows[3][0], "Trump admin proposes childcare subsidies for married stay-at-home parents", "US govt to sell historic Red Cross HQ"]) assert.equal(relevance(R, t), "keep", t);
assert.equal(relevance(R, "Administrative assistant wins cookery prize"), "none");

const { feeds } = JSON.parse(fs.readFileSync("tools/news_feeds.json", "utf8")), st = feeds.find((f) => f.outlet === "The Straits Times (US news)");
const re = new RegExp(st.title_has);
assert.ok(re.test(rows[1][0]) && re.test("US lawmakers pass chip bill") && re.test("U.S. strikes boat") && !re.test("Heavy rain in Jakarta") && !re.test("Tell us what you think"));
const urls = feeds.filter((f) => f.cc === "us" && !f.st).map((f) => f.url); assert.equal(new Set(urls).size, urls.length, "no U.S. feed listed twice");
console.log("readable sources ok");
