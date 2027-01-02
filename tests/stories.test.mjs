// Unit test for tools/stories_lib.mjs and tools/news_stories.mjs (no network): outlets counted once per story, who owns them and
// where they are based, the three blindspots, and the cases where a blindspot must not be claimed (the silent side was not
// publishing, or carried a near-matching headline). Then the tool on a small pool: only headlines and links are written, one file
// per country with news, stale files removed.
// Usage: node tests/stories.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { outletBook, outletName, fromRow, group, joinEvents, steadyEvents, buildCountry, ccsOfInstitutions } from "../tools/stories_lib.mjs";

const END = Date.parse("2026-10-23T12:00:00Z");
const at = (h) => new Date(END - h * 36e5).toISOString().slice(0, 16);
let n = 0;
const rep = (outlet, title, o = {}) => ({ ccs: [o.cc || "xx"], date: o.date || at(2), title, orig: o.orig || "", outlet, link: o.link || "https://e.x/" + (++n), flags: o.flags || "" });
const feeds = [
  { cc: "xx", outlet: "Home Daily" }, { cc: "xx", outlet: "Home Post" }, { cc: "xx", outlet: "Home Times" }, { cc: "xx", outlet: "State Agency", state: true },
  { cc: "yy", outlet: "Far Herald" }, { cc: "zz", outlet: "Far Courier" }, { cc: "ww", outlet: "Far Ledger" }, { cc: "xx", outlet: "BBC Xland" },
  { cc: "xx", outlet: "Twice" }, { cc: "yy", outlet: "Twice" },
];
const owners = { state: [["^xinhua", "cn"]], public: [["^bbc", "gb"]], based: [["^reuters", "gb"]] };
const named = (t) => (/\bXland\b/.test(t) ? ["xx"] : []);

// outlet names and the outlet book
assert.equal(outletName("Reuters on MSN (via Bing News search)"), "Reuters");
const book = outletBook(feeds, owners, new Map([["blog of x", new Map([["xx", 9]])], ["mixed", new Map([["xx", 5], ["yy", 5]])]]));
assert.deepEqual(book.of("Home Daily"), { kind: "other", cc: "xx", how: "feed" });
assert.deepEqual(book.of("State Agency"), { kind: "state", cc: "xx", how: "feed" });
assert.deepEqual(book.of("BBC Xland"), { kind: "public", cc: "gb", how: "list" }, "a broadcaster's foreign service is based where the broadcaster is");
assert.deepEqual(book.of("Xinhua (via Bing News search)"), { kind: "state", cc: "cn", how: "list" });
assert.deepEqual(book.of("Reuters on MSN"), { kind: "other", cc: "gb", how: "list" });
assert.equal(book.of("Twice").cc, null, "an outlet name filed under two countries is not placed");
assert.deepEqual(book.of("Blog of X"), { kind: "other", cc: "xx", how: "inferred" });
assert.equal(book.of("Mixed").cc, null, "a publisher split between countries is not placed");

// a regional feed is filed under one of the countries it covers, not where the outlet is based (5 Dec 2026: Middle East Eye and
// Middle East Monitor, both in London, showed as based in Bahrain); its known base (owners.based) wins, and without one the feed
// still places it as before
const regionalFeeds = [
  { cc: "bh", outlet: "Middle East Eye (regional)", covers: ["bh", "ps"] }, { cc: "bh", outlet: "Middle East Monitor (regional)", covers: ["bh", "ps"] },
  { cc: "bh", outlet: "Al-Monitor (regional)", covers: ["bh", "ps"] }, { cc: "bh", outlet: "Unlisted Gulf Wire (regional)", covers: ["bh", "ps"] },
  { cc: "bh", outlet: "Gulf Daily" },
];
const realOwners = JSON.parse(fs.readFileSync(new URL("../tools/outlet_owners.json", import.meta.url), "utf8"));
const rbook = outletBook(regionalFeeds, { ...realOwners, based: [...realOwners.based, ["^gulf daily", "gb"]] });
assert.deepEqual(rbook.of("Middle East Eye (regional)"), { kind: "other", cc: "gb", how: "list" }, "Middle East Eye is based in London");
assert.deepEqual(rbook.of("Middle East Monitor (regional)"), { kind: "other", cc: "gb", how: "list" }, "Middle East Monitor is based in London");
assert.equal(rbook.of("Al-Monitor (regional)").cc, "us", "Al-Monitor is based in Washington");
assert.deepEqual(rbook.of("Unlisted Gulf Wire (regional)"), { kind: "other", cc: "bh", how: "feed" }, "a regional outlet with no known base keeps its feed's country");
assert.deepEqual(rbook.of("Gulf Daily"), { kind: "other", cc: "bh", how: "feed" }, "a national outlet's own feed still comes before the based list");
assert.equal(outletBook(JSON.parse(fs.readFileSync(new URL("../tools/news_feeds.json", import.meta.url), "utf8")).feeds, realOwners).of("Middle East Monitor (regional)").cc, "gb", "the real feed list and owners list place it in London");

// a pool row: entities decoded, no summary kept
const r = fromRow(["xx", "2026-10-23T10:00", "Kim&apos;s visit", "", "Home Daily (via Bing News search)", "https://a/1", "a long outlet summary", "gm", "", ""]);
assert.equal(r.title, "Kim's visit"); assert.equal(r.outlet, "Home Daily"); assert.equal(r.flags, "gm");
assert.ok(!("summary" in r), "an outlet's text is never carried");

// grouping
const g = group([{ title: "Flood kills five in northern Xland province" }, { title: "Five killed as flood hits northern Xland province" }, { title: "Central bank raises rates" }]);
assert.equal(g.length, 2);

// joining one happening told in other words (the FAA ground stop of 13 Nov 2026), and not joining unrelated stories that
// share only common words or happened far apart
{
  const T0 = Date.parse("2026-11-13T21:00Z");
  const it = (title, h) => ({ title, ms: T0 + h * 36e5 });
  const filler = [];
  for (let i = 0; i < 300; i++) filler.push(it(`Council votes on item${i} budget plan${i} for ward${i}`, i % 24));
  const faa = [
    it("FAA orders nationwide ground stop due to extraordinary circumstances", 0),
    it("FAA orders nationwide ground stop for departing flights across the United States", 2),
    it("Ground stop ordered for all airports nationwide", 0),
    it("FAA issues nationwide ground stop for all airports", 1),
    it("Mullin says FAA ground stop caused by telecommunications outage", 1),
    it("Secretary Mullin says FAA ground stop was caused by telecommunication outage", 1),
  ];
  const other = [it("Building collapse kills two people in city centre", 3), it("Two people killed as building collapses in city", 3),
  ];
  const j = joinEvents(group([...filler, ...faa, ...other]));
  const home = (t) => j.find((g) => g.items.some((x) => x.title === t));
  assert.equal(home(faa[0].title), home(faa[4].title), "same happening in other words: one story");
  assert.equal(home(faa[0].title).items.length, 6, "nothing else joined to it");
  assert.notEqual(home(other[0].title), home(faa[0].title), "an unrelated story stays apart");
  // the same groups, one of them a day later: left apart
  const g2 = group([...filler, ...faa].map((x) => ({ ...x }))), late = g2.find((g) => g.items.some((x) => x.title === faa[4].title));
  late.items.forEach((x) => { x.ms += 30 * 36e5; });
  const j2 = joinEvents(g2), home2 = (t) => j2.find((g) => g.items.some((x) => x.title === t));
  assert.notEqual(home2(faa[4].title), home2(faa[0].title), "a group more than 12 hours away stays apart");
  assert.ok(home(faa[0].title).items.every((x, k, l) => !k || l[k - 1].ms <= x.ms), "a joined story's reports are in time order");
}

// a group that matches two stories which don't match each other does not chain them (28 Dec 2026: "Serbia to elect president in
// shadow of deadly factory blasts" joined Trump's remarks on the blasts to the election, so the election story opened with them)
{
  const T0 = Date.parse("2026-12-25T10:00Z");
  const G = (ws, k, h, tag) => ({ w: new Set(ws.split(" ")), items: Array.from({ length: k }, (_, i) => ({ title: tag + i, ms: T0 + (h + i * 0.1) * 36e5 })) });
  const filler = [];
  for (let i = 0; i < 300; i++) filler.push(G(`council vote${i} item${i} budget plan${i} ward${i}`, 1, i % 24, "f" + i + "_"));
  const blasts = G("trump question russian sabotag xland factori blast", 6, 0, "A");
  const bridge = G("xland elect presid shadow deadli factori blast", 2, 2, "B");
  const vote = G("xland elect presid earli vote turnout", 6, 4, "C");
  const j = joinEvents([...filler, blasts, bridge, vote]), home = (t) => j.find((g) => g.items.some((x) => x.title === t));
  assert.notEqual(home("A0"), home("C0"), "the remarks on the blasts and the election stay two stories");
  assert.equal(home("B0"), home("C0"), "the bridging headline goes with the story it matches best");
}

// enough background headlines that each side counts as publishing (20 state, 10 home)
const bg = [];
for (let i = 0; i < 22; i++) bg.push(rep("State Agency", "Minister opens ceremony number " + i + " in town" + i, { flags: "g" }));
for (let i = 0; i < 12; i++) bg.push(rep(i % 2 ? "Home Daily" : "Home Post", "Local market report " + i + " for district" + i));
const story = (t, outlets, o = {}) => outlets.map((x) => rep(x, t, { flags: x === "State Agency" ? "g" : "", ...o }));
const reps = [
  ...bg,
  // carried by 5 outlets, twice by one of them: counted once
  ...story("Bridge collapse in Xland capital kills twelve", ["Home Daily", "Home Post", "Home Daily", "State Agency", "Far Herald", "BBC Xland"]),
  // only state media
  ...story("President praises record harvest across eastern farms", ["State Agency", "Xinhua"]),
  // state media silent: three other outlets
  ...story("Opposition leader arrested after rally in port city", ["Home Daily", "Home Times", "Far Herald"]),
  // not covered at home: three outlets elsewhere, the story names the country
  ...story("Xland army moves troops toward disputed border pass", ["Far Herald", "Far Courier", "Far Ledger"]),
  // three outlets elsewhere, but a home outlet carried a near-matching headline: no blindspot
  ...story("Xland signs gas pipeline deal with neighbour", ["Far Herald", "Far Courier", "Far Ledger"]),
  rep("Home Times", "Gas pipeline deal signed with neighbour, ministry says"),
  // out of the 72-hour window: left out
  ...story("Old story about Xland drought relief effort", ["Home Daily", "Home Post"], { date: at(80) }),
];

// one article an outlet files under two sections (two links, same headline, same minute) is one report (5 Dec 2026: Anadolu's
// Gaza tents story at /en/middle-east/ and /en/world/ was listed twice under All reports); the same headline at another time is
// a second report, and another outlet's identical headline is its own report
{
  const d = at(3), t2 = "Storm floods 20,000 tents in Xland";
  const twice = [
    rep("Home Daily", t2, { date: d, link: "https://hd.x/middle-east/storm/1" }), rep("Home Daily", t2, { date: d, link: "https://hd.x/world/storm/1" }),
    rep("Home Daily", t2, { date: at(1), link: "https://hd.x/world/storm/2" }), rep("Home Post", t2, { date: d, link: "https://hp.x/storm" }),
  ];
  const kept = buildCountry("xx", twice, outletBook(feeds, owners), named, { end: END });
  assert.equal(kept.reports, 3, "the second section's copy is dropped, nothing else (story threads are built from these reports)");
  assert.ok(kept.stories.some((s) => s.src.some((x) => x[5] === "https://hd.x/middle-east/storm/1")), "the first link is the one kept");
}
const c = buildCountry("xx", reps, outletBook(feeds, owners), named, { end: END });
const find = (w) => c.stories.find((s) => s.t.includes(w));
const bridge = find("Bridge collapse");
assert.equal(bridge.n, 5, "an outlet that carried a story twice counts once");
assert.deepEqual(bridge.k, { state: 1, public: 1, other: 3 });
assert.deepEqual(bridge.o, { dom: 3, out: 2, unk: 0 });
assert.equal(bridge.b, undefined);
assert.match(bridge.fp, /^[0-9a-f]{64}$/);
assert.equal(bridge.src.length, 5);
assert.ok(bridge.src.every((x) => x.length === 9 && /^https:/.test(x[5])), "each outlet line: outlet, kind, home, country, date, link, headline, mt, inferred");
// separate voices (tools/voices_lib.mjs) for Today's coverage bar: an upper bound, never more than the outlets; state voices counted apart
assert.ok(c.stories.every((s) => Number.isInteger(s.v) && s.v >= 1 && s.v <= s.n && Number.isInteger(s.vs) && s.vs >= 0 && s.vs <= s.v), "every story says at most how many separate voices, and how many are state media");
assert.equal(bridge.v, 1, "five outlets running the same wording are at most one separate voice (copy)");
assert.equal(bridge.vs, 0, "and that voice is the first outlet's, not state media");
assert.equal(find("record harvest").b, "state-only");
assert.equal(find("Opposition leader").b, "state-silent");
assert.equal(find("army moves troops").b, "outside-only");
// the home headline told it in other words, and joining by shared words puts it in the same story, which it now leads
const pipe = find("pipeline");
assert.notEqual(pipe.b, "outside-only", "a near-matching home headline stops the not-covered-at-home blindspot");
assert.equal(pipe.b, "state-silent", "the state agency still carried nothing like it");
assert.equal(pipe.o.dom, 1); assert.equal(pipe.s, "Home Times", "the country's own outlet leads its own story");
assert.equal(find("drought relief"), undefined, "a story older than 72 hours is left out");
assert.deepEqual(c.sides.stateRead, ["State Agency"]);
assert.equal(c.sides.active.state, true); assert.equal(c.sides.active.home, true);

// the silent side was not publishing: no blindspot is claimed
const quiet = buildCountry("xx", reps.filter((x) => !bg.includes(x)), outletBook(feeds, owners), named, { end: END });
assert.equal(quiet.sides.active.state, false); assert.equal(quiet.sides.active.home, false);
assert.equal(quiet.stories.find((s) => s.t.includes("Opposition leader")).b, undefined);
assert.equal(quiet.stories.find((s) => s.t.includes("army moves troops")).b, undefined);
assert.equal(quiet.stories.find((s) => s.t.includes("record harvest")).b, "state-only", "only-state-media needs no activity test");
// state media found only through searches (no g flag) never make the state side "publishing"
const searched = buildCountry("xx", reps.map((x) => ({ ...x, flags: "" })), outletBook(feeds, owners), named, { end: END });
assert.equal(searched.sides.active.state, false);
assert.equal(searched.stories.find((s) => s.t.includes("Opposition leader")).b, undefined);

// the tool on a small pool (geo_cc reads the page's country list, so it runs from the repository with the pool elsewhere)
// a story that turned stays one story from refresh to refresh (28 Dec 2026: "Trump won't sign the chip bill" left the story it
// reversed, and came back, as the story's own headlines made "bill" and "chip" common words)
{
  const T = Date.parse("2026-12-28T00:00Z"), at = (h) => T + h * 36e5;
  const rep = (n, title, h, k) => Array.from({ length: n }, (_, i) => ({ link: "https://" + k + "/" + i, outlet: k + i, title, ms: at(h) + i * 6e4 }));
  const old = rep(12, "Trump to sign bill restricting chip exports to China, Beijing threatens retaliation", -30, "old");
  const turn = rep(5, "Trump refuses to sign bill restricting chip exports to China after Beijing retaliation threats", -20, "turn");
  // unrelated news, then a burst of other headlines that use the story's words, after the last even hour
  const places = "Harbin Wuhan Dalian Xiamen Ningbo Suzhou Lhasa Kunming Guiyang Hefei Jinan Taiyuan Nanning Haikou Urumqi Yinchuan Xining Lanzhou Foshan Zhuhai".split(" ");
  const filler = places.flatMap((p, i) => [0, 1, 2].map((k) => ({ link: "https://f/" + i + k, outlet: "f" + i + k, title: [p + " metro tunnel opens", p + " typhoon damages harbour", p + " museum returns bronze"][k], ms: at(-40 + i) })));
  const burst = places.map((p, i) => ({ link: "https://b/" + i, outlet: "b" + i, title: p + [" sign bill", " chip bill retaliation", " restricting exports threats", " sign exports Beijing", " refuses chip retaliation"][i % 5], ms: at(0.5) + i * 1000 }));
  const end = at(1), rows = [...filler, ...old, ...turn, ...burst].sort((a, b) => a.ms - b.ms), G = () => group(rows);
  // the two tellings start as separate groups, as they did, so only the joining is tested
  const cut = (gs) => gs.flatMap((g) => { const a = g.items.filter((i) => /^old/.test(i.outlet)), b = g.items.filter((i) => !/^old/.test(i.outlet)); return a.length && b.length ? [...group(a), ...group(b)] : [g]; });
  const one = (J) => J.some((g) => g.items.some((i) => i.outlet === "old0") && g.items.some((i) => i.outlet === "turn0"));
  const opt = { sim: 0.99 }, before = new Map([...old, ...turn].map((r) => [r.link, 1]));
  assert.ok(!one(joinEvents(cut(G()), opt)), "planted: on this refresh alone the two tellings fall apart");
  assert.ok(one(joinEvents(cut(G()), { ...opt, prev: before })), "a telling that was in the story stays in it");
  // words that no longer match the story let it go, even though it was in it before
  const drift = rep(5, "Typhoon Mirinae floods Guangdong villages, thousands evacuated overnight", -10, "gone");
  const gd = group([...filler, ...old, ...drift]), pd = new Map([...old, ...drift].map((r) => [r.link, 1]));
  assert.ok(!joinEvents(gd, { prev: pd }).some((g) => g.items.some((i) => i.outlet === "old0") && g.items.some((i) => i.outlet === "gone0")), "a group about something else leaves the story");
  // two reports are too few to be held
  const two = turn.slice(0, 2), g3 = cut(group([...filler, ...old, ...two]));
  assert.ok(!one(joinEvents(g3, { ...opt, prev: new Map([...old, ...two].map((r) => [r.link, 1])) })), "fewer than three earlier reports are not held to a story");
  // the same pool and end give the same stories, and no report is lost or doubled
  const key = (J) => J.map((g) => g.items.map((i) => i.link).sort().join()).sort().join("\n");
  const a = steadyEvents(rows, group(rows), end), b = steadyEvents(rows.slice(), group(rows), end);
  assert.equal(key(a), key(b), "the same pool gives the same stories: nothing is remembered between builds");
  assert.equal(a.reduce((n, g) => n + g.items.length, 0), rows.length, "every report is in exactly one story");
}

const repo = path.resolve(new URL("..", import.meta.url).pathname);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "st-")), ix = path.join(dir, "ix"), out = path.join(dir, "stories");
fs.mkdirSync(ix); fs.mkdirSync(out);
fs.writeFileSync(path.join(out, "zz.js"), "stale");
const day = "2026-10-23", row = (cc, t, o, l) => [cc, "2026-10-23T09:00", t, "", o, l, "outlet summary text that must not be written", "", "", ""];
fs.writeFileSync(path.join(ix, day + ".js"), "window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY[" + JSON.stringify(day) + "]=" + JSON.stringify([
  row("th", "Flood kills five in northern Thailand province", "Bangkok Post", "https://a/1"),
  row("th", "Five killed as flood hits northern Thailand province", "Khaosod English", "https://a/2"),
  row("my", "Flood kills five in northern Thailand province, officials say", "Malay Mail", "https://a/3"),
]) + ";\n");
// a headline that names a country only through one of its national bodies (the CIA breach, 24 Nov 2026) counts for that country
assert.deepEqual(ccsOfInstitutions("Unclassified CIA system breached in a cyberattack: AP"), ["us"]);
assert.deepEqual(ccsOfInstitutions("Cyber-hacking targets the CIA and security agencies in Washington"), ["us"]);
assert.deepEqual(ccsOfInstitutions("MI5 issues urgent warning to UK defence companies; Kremlin denies"), ["gb", "ru"]);
assert.deepEqual(ccsOfInstitutions("Special forces unit on social media"), [], "no acronym inside other words (special, social)");
assert.deepEqual(ccsOfInstitutions("Congress party wins Kerala; Department of Justice in Manila files case"), [], "bodies other states also have do not count");
const env = { ...process.env, STORIES_IX: ix, STORIES_OUT: out, STORIES_END: "2026-10-23T12:00:00Z", STORIES_PLACES: "0", STORIES_NEWS: path.join(path.dirname(out), "no-news") };
execFileSync("node", ["tools/news_stories.mjs"], { cwd: repo, env, encoding: "utf8" });
const read = (f) => { const w = {}; new Function("window", fs.readFileSync(f, "utf8"))(w); return w; };
const th = read(path.join(out, "th.js")).OSAP_STORIES;
assert.equal(th.cc, "th"); assert.equal(th.stories.length, 1); assert.equal(th.stories[0].n, 3);
assert.deepEqual(th.stories[0].o, { dom: 2, out: 1, unk: 0 }, "Malay Mail (Malaysia) covering Thailand counts as elsewhere");
assert.ok(!fs.readFileSync(path.join(out, "th.js"), "utf8").includes("outlet summary"), "no outlet text is written");
assert.ok(!fs.existsSync(out + "-trail-day.js"), "three outlets are too few for the day's trail (tools/trail_day.mjs): no file, never an empty one");
assert.ok(!fs.existsSync(path.join(out, "zz.js")), "a stale country file is removed");
assert.ok(fs.existsSync(path.join(out, "my.js")));
const sum = read(out + ".js").OSAP_STORIESIX;
assert.deepEqual(sum.countries.th, [1, 0, 1], "stories, blindspots, story threads");
fs.rmSync(dir, { recursive: true, force: true });
console.log("stories: all checks passed");
