// World view (tools/world_lib.mjs): the World area's stories and headlines are a projection of every country's Story coverage.
// No network. Run from the repo root: node tests/world.test.mjs
import fs from "node:fs";
import { WW, worldStories, worldNews, mostReported, MOST_KEEP } from "../tools/world_lib.mjs";
import { splitByCountry } from "../tools/split_country.mjs";
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

const END = Date.parse("2026-11-15T03:00Z");
const st = (id, t, n, d, links, extra = {}) => ({ id, t, u: links[0], s: "Outlet " + id, d0: d, d, n, k: { state: 0, public: 0, other: n }, o: { dom: n, out: 0, unk: 0 },
  src: links.map((l, i) => ["Outlet " + id + i, "other", "dom", "", d, l, t, 0, 0]), ...extra });
const built = new Map([
  ["ir", { reports: 100, outlets: 10, stories: [st("a", "Two supertankers explode in Strait of Hormuz", 80, "2026-11-15T01:00", ["https://x/1", "https://x/2"]),
    st("b", "Second Iran story", 30, "2026-11-15T00:00", ["https://x/3", "https://x/4"]), st("c", "Third Iran story", 29, "2026-11-15T00:00", ["https://x/5", "https://x/6"]),
    st("d", "Fourth Iran story", 28, "2026-11-15T00:00", ["https://x/7", "https://x/8"]), st("e", "Fifth Iran story", 27, "2026-11-15T00:00", ["https://x/9", "https://x/10"])] }],
  // the same tanker story filed under the US too (it shares a link): kept once, under Iran with more outlets
  ["us", { reports: 50, outlets: 5, stories: [st("f", "Tankers explode in Hormuz, oil jumps", 20, "2026-11-15T02:00", ["https://x/2", "https://y/1"]),
    st("g", "Ground stop ordered for all airports nationwide", 25, "2026-11-15T02:00", ["https://y/2", "https://y/3"]),
    st("h", "Messi scores twice as Argentina beat Uruguay", 90, "2026-11-15T02:00", ["https://y/4", "https://y/5"]),
    st("i", "Old story from last week", 99, "2026-11-05T02:00", ["https://y/6", "https://y/7"]),
    st("j", "Blindspot story", 50, "2026-11-15T02:00", ["https://y/8", "https://y/9"], { b: "state-only" })] }],
  ["ww", { reports: 999, outlets: 9, stories: [st("z", "never from ww itself", 500, "2026-11-15T02:00", ["https://z/1", "https://z/2"])] }]
]);
const W = worldStories(built, { end: END, hours: 72 });
const T = W.stories.map((s) => s.t);
ok(W.cc === WW && W.hours === 72, "World file is the ww area");
ok(T[0] === "Two supertankers explode in Strait of Hormuz" && W.stories[0].cc === "ir", "most-covered story leads, kept with its country");
ok(!T.some((t) => /Tankers explode in Hormuz, oil/.test(t)), "a story filed under two countries (shared link) is kept once");
ok(!T.some((t) => /Messi/.test(t)), "sport is left out of the world list");
ok(!T.some((t) => /Old story/.test(t)), "a story older than the window is left out");
ok(!T.some((t) => /Blindspot/.test(t)), "a story only state media carried is left out");
ok(!T.some((t) => /never from ww/.test(t)) && W.reports === 150, "the World list is never built from itself");
ok(W.stories.filter((s) => s.cc === "ir").length === 4, "at most 4 stories a country");
ok(T.includes("Ground stop ordered for all airports nationwide"), "other countries' stories fill the list");
{
  // a planted story the country's own state media did not carry (the chip export bill, 27 Dec 2026: 61 outlets, marked
  // "state-silent" under China) is World news like any other; the two other blindspot kinds stay out
  const b1 = new Map([
    ["cn", { stories: [st("m", "Planted: chip export bill", 61, "2026-11-15T01:00", ["https://m/1", "https://m/2"], { b: "state-silent" }),
      st("o", "Planted: only state media", 70, "2026-11-15T01:00", ["https://o/1", "https://o/2"], { b: "state-only" }),
      st("q", "Planted: not covered at home", 65, "2026-11-15T01:00", ["https://q/1", "https://q/2"], { b: "outside-only" })] }],
    ["ir", { stories: [st("r", "Planted: smaller story", 30, "2026-11-15T01:00", ["https://r/1", "https://r/2"])] }]]);
  const w1 = worldStories(b1, { end: END }).stories;
  ok(w1.length === 2 && w1[0].t === "Planted: chip export bill" && w1[0].cc === "cn", "a big story state media stayed silent on is in World, by its outlets");
  ok(!("b" in w1[0]), "World drops the blindspot mark, or the page would hide the story (Most covered lists unmarked stories only)");
  ok(b1.get("cn").stories[0].b === "state-silent", "the country's own story keeps its mark");
  ok(!w1.some((s) => /only state media|not covered at home/.test(s.t)), "state-only and outside-only stories stay out of World");
}
{
  // a country's most reported stories, for Today's Top stories on every plan (1 Jan 2027)
  const L = (k, n) => Array.from({ length: n }, (_, i) => "https://" + k + "/" + i), D = "2026-11-15T01:00", OLD = "2026-11-13T01:00";
  const list = [st("p1", "Planted: commission reports on a ranch", 28, D, L("p1", 28), { b: "state-silent" }), st("p2", "Planted: big two days ago, quiet since", 60, OLD, L("p2", 60)),
    st("p3", "Planted: smaller story today", 9, D, L("p3", 9)), st("p4", "Planted: football coach sacked", 50, D, L("p4", 50)),
    st("p5", "Planted: only state media", 40, D, L("p5", 40), { b: "state-only" }), st("p6", "Planted: two outlets", 2, D, L("p6", 2))];
  const M = mostReported({ stories: list }, { end: END });
  ok(M.map((x) => x.t).join("|") === "Planted: commission reports on a ranch|Planted: smaller story today", "most reported: outlets of the last day decide, whatever the subject or words; sport, state-only, stale and two-outlet stories stay out");
  ok(M[0].n === 28 && M[0].l.length === 28 && M[0].o.length === 3 && !M[0].st && !M[0].mt, "each keeps its outlet count, links and first outlets");
  ok(mostReported({ stories: Array.from({ length: 20 }, (_, i) => st("q" + i, "Planted story " + i, 5, D, L("q" + i, 5))) }, { end: END }).length === MOST_KEEP && !mostReported(null).length, "a bounded list, and none for a country without stories");
}
{
  const big = new Map([["ir", { stories: [st("k", "Big story", 30, "2026-11-15T01:00", Array.from({ length: 30 }, (_, i) => "https://k/" + i))] }]]);
  const k = worldStories(big, { end: END }).stories[0];
  ok(k.src.length === 10 && k.srcMore === 20 && k.src[0][5] === k.u && k.n === 30, "Who carried it keeps the lead and the first 10 outlets, with the count of the rest");
}

{
  // a story breaking now outranks an older story with somewhat more outlets in all: outlets in the last 24 hours count twice
  // (the CIA breach, 24 Nov 2026: 26 outlets in three hours sat 20th behind three-day-old stories)
  const fresh = (id, n, d) => ({ ...st(id, "Story " + id, n, d, Array.from({ length: n }, (_, i) => "https://" + id + "/" + i)) });
  const b2 = new Map([["ua", { stories: [fresh("old", 40, "2026-11-12T06:00")] }], ["us", { stories: [fresh("new", 26, "2026-11-15T01:00")] }]]);
  const w2 = worldStories(b2, { end: END }).stories.map((s) => s.t);
  ok(w2[0] === "Story new" && w2[1] === "Story old", "a story with 26 outlets today ranks above one with 40 outlets two days ago");
}

{
  // a story that turned (27 Dec 2026: "Trump to sign" the chip bill, then "won't sign"): the newer telling takes the older one's place
  const tell = (id, rows, extra) => { const src = rows.map(([title, d], i) => ["Outlet " + id + i, "other", "out", "", d, `https://${id}/${i}`, title, 0, 0]);
    return { ...st(id, rows[rows.length - 1][0], rows.length, rows[rows.length - 1][1], src.map((r) => r[5]), extra), u: src[src.length - 1][5], src }; };
  const rep = (n, title, d) => Array.from({ length: n }, () => [title, d]);
  const OLD = "Trump to sign bill restricting China access to chips, Beijing threatens retaliation", DAY2 = "2026-11-13T06:00", NOW = "2026-11-15T01:00";
  const other = tell("mid", rep(20, "Flood in Guangdong forces thousands from homes", DAY2));
  const turned = tell("new", [...rep(3, "Beijing threatens retaliation as Trump to sign chips bill", DAY2), ...rep(4, "Trump says he will not sign China chips bill, fears Beijing retaliation", NOW)]);
  const run = (...s) => worldStories(new Map([["cn", { stories: s }]]), { end: END }).stories.map((x) => x.t);
  const got = run(tell("old", rep(40, OLD, DAY2)), other, turned);
  ok(got.length === 2 && got[0] === turned.t && got[1] === other.t, "a story that turned: World shows the newer telling, in the older one's place");
  const still = run(tell("old", [...rep(40, OLD, DAY2), ...rep(2, OLD, NOW)]), other, turned);
  ok(still.length === 3 && still[0] === OLD, "an older telling that outlets are still picking up stays");
  const diff = run(tell("old", rep(40, OLD, DAY2)), tell("dif", rep(5, "Beijing police arrest forty in Trump mask fraud ring", NOW)));
  ok(diff.length === 2 && diff[0] === OLD, "a fresh story about something else in the same country replaces nothing");
}

{
  // the headline of a story that moved on (28 Dec 2026: the chip bill led with a report from before Trump refused to sign it)
  const row = (o, title, d, kind = "other", mt = 0) => ["Outlet " + o, kind, "out", "", d, "https://hd/" + o, title, mt, 0];
  const make = (late) => { const src = [row("a", "Trump signals China chip curbs, Beijing vows to retaliate", "2026-11-13T02:00"), row("b", "Trump to sign China chip bill", "2026-11-13T03:00"), ...late];
    return { ...st("hd", src[0][6], src.length, src[src.length - 1][4], src.map((r) => r[5])), u: src[0][5], s: src[0][0], src }; };
  const top = (late) => worldStories(new Map([["cn", { stories: [make(late)] }]]), { end: END }).stories[0];
  const D = "2026-11-15T01:00";
  const late = [row("c", "Trump refuses to sign China chip bill", D, "state"), row("d", "Trump will not sign China chip export bill", D), row("e", "Trump will not sign chip bill on China", D, "other", 1), row("f", "Laos leader visits China summit", D)];
  const s = top(late);
  ok(s.t === "Trump will not sign China chip export bill" && s.s === "Outlet d" && s.u === "https://hd/d" && s.src[0][5] === s.u, "a lead over a day old gives way to the headline most of the new outlets agree on, with its own outlet and link");
  ok(s.n === 6 && s.src.length === 6, "outlet count and list stay the same");
  ok(top(late.slice(0, 2)).u === "https://hd/a", "fewer than three new outlets change nothing");
  ok(top(["g", "h", "i"].map((o) => row(o, "Trump will not sign China chip bill", D, "other", 1))).u === "https://hd/a", "a machine translated headline never takes the lead");
  ok(top([1, 2, 3].map((i) => row("x" + i, "Laos leader visits China summit " + i, D))).u === "https://hd/a", "new headlines about something else change nothing");
}

const news = worldNews(W, (cc) => cc === "ir" ? [{ title: "دو نفتکش", title_en: "Two supertankers explode", link: "https://x/1", date: "2026-11-15T01:00", outlet: "Mehr", geo: { n: "Hormuz", la: 26.5, lo: 56.3 } }] : [], "2026-11-15 03:00Z");
const I = news.items[WW];
ok(Object.keys(news.items).length === 1 && I.length === W.stories.length, "one World headline per world story, under items.ww");
ok(I[0].title_en === "Two supertankers explode" && I[0].geo && I[0].cc === "ir" && I[0].n === 80, "a headline the country's news file holds keeps its translation and place");
const g = I.find((i) => /Ground stop/.test(i.title));
ok(g && g.link === "https://y/2" && g.cc === "us" && g.date === "2026-11-15T02:00", "a headline not in the news file comes from the story's lead");

// the per-country split never deletes the World file
const dir = fs.mkdtempSync("/tmp/osap-world-"), f = dir + "/news.js";
fs.writeFileSync(f, "window.ASAP_NEWS=" + JSON.stringify({ asof: "x", sources: [], items: { fr: [] } }) + ";\n");
fs.mkdirSync(dir + "/news"); fs.writeFileSync(dir + "/news/ww.js", "x"); fs.writeFileSync(dir + "/news/zz.js", "x");
splitByCountry(f, "ASAP_NEWS");
ok(fs.existsSync(dir + "/news/ww.js") && !fs.existsSync(dir + "/news/zz.js") && fs.existsSync(dir + "/news/fr.js"), "splitByCountry keeps news/ww.js and drops stale files");
fs.rmSync(dir, { recursive: true });

// the committed World files have the page's shape
const read = (p) => { const t = fs.readFileSync(p, "utf8"); return JSON.parse(t.slice(t.indexOf("=") + 1).trim().replace(/;$/, "")); };
const S = read("data/live/stories/ww.js"), N = read("data/live/news/ww.js");
ok(S.cc === WW && Array.isArray(S.stories) && S.stories.every((s) => s.cc && s.cc !== WW && s.u), "data/live/stories/ww.js: each story under its own country");
ok(Array.isArray(N.items[WW]) && N.items[WW].every((i) => i.link && i.title && i.cc), "data/live/news/ww.js: items.ww headlines with link and country");

if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
