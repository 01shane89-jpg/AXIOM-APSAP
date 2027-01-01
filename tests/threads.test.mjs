// Unit test for tools/threads_lib.mjs (no network): one event told in different words becomes one thread with its follow-ups and
// one-outlet angles; an unrelated story stays out; parts are chosen by the headline's words; names are learnt from how outlets
// capitalize them (a title-case headline does not make "Ground Stop" a name, a shouted "THE" is not an acronym); a country's own
// name is left out; connections list other stories before the same event elsewhere and never the thread's own reports; nothing
// but the outlets' own headlines and links is carried. Then the tool on a small pool writes one threads file per country.
// Usage: node tests/threads.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { buildCountry, outletBook } from "../tools/stories_lib.mjs";
import { nameBook, partOf, stem, connect, MAX_LINKS, sharesEventWord, STOCK, PROC, quakeSize } from "../tools/threads_lib.mjs";

const END = Date.parse("2026-11-14T05:00:00Z");
const at = (h) => new Date(END - h * 36e5).toISOString().slice(0, 16);
let n = 0;
const rep = (outlet, title, h, o = {}) => ({ ccs: [o.cc || "xx"], date: at(h), title, orig: o.orig || "", outlet, link: o.link || "https://e.x/" + (++n), flags: o.flags || "" });

// stems and parts
assert.equal(stem("flights"), "flight"); assert.equal(stem("suspended"), "suspend"); assert.equal(stem("died"), "die"); assert.equal(stem("dies"), "die");
assert.equal(partOf("FAA lifts nationwide ground stop"), "next");
assert.equal(partOf("Stranded passengers sleep in terminal"), "impact");
assert.equal(partOf("Ground stop caused by telecom outage, minister says"), "why");
assert.equal(partOf("Secretary Mullin says there is no threat"), "said");
assert.equal(partOf("Ground stop ordered for all airports"), "what");

// joining threads on distinctive words: a stock word alone is not one event (8 Dec 2026: Plateau State attacks "More than 70 dead"
// joined "Two found dead in running car in Lagos" on "dead", then two more "found dead" stories; "Gunmen kill at least 72 in
// Plateau State" joined "INEC sends election materials to states" on "state")
const M = (o) => new Map(Object.entries(o));
assert.ok(STOCK.has(stem("dead")) && STOCK.has(stem("states")) && STOCK.has(stem("killed")) && STOCK.has(stem("found")));
assert.equal(sharesEventWord(M({ dead: 3, africa: 2, estimat: 1 }), M({ found: 2, dead: 2, runn: 2, car: 2, lago: 2 })), false, "only 'dead' in common: no join");
assert.equal(sharesEventWord(M({ least: 2, state: 2, gunmen: 1 }), M({ inec: 2, material: 2, state: 2 })), false, "only 'state' in common: no join");
assert.equal(sharesEventWord(M({ found: 2, dead: 2, stab: 2 }), M({ ethiopian: 2, found: 2, dead: 2 })), false, "'found dead' twice is two stories");
assert.equal(sharesEventWord(M({ minority: 3, eisenkot: 2 }), M({ minority: 1, emergency: 2 })), true, "an event's own word still joins");
assert.equal(sharesEventWord(M({ dead: 2, plateau: 3 }), M({ plateau: 1, dead: 1 })), true, "a stock word beside an event word still joins");

assert.ok(PROC.has(stem("passes")) && PROC.has(stem("passed")) && PROC.has(stem("approved")) && !PROC.has("chip"));
assert.equal(sharesEventWord(M({ college: 3, bill: 3, send: 2 }), M({ chip: 3, bill: 3, send: 2 })), false, "two bills passed and sent are two stories");

// names
const titles = [
  "Secretary Mullin says the ground stop was not an attack", "Homeland chief Mullin briefs reporters on the outage", "Officials led by Mullin and Duffy hold a briefing at noon",
  "FAA orders a nationwide ground stop", "The FAA lifts the order after hours", "FAA Orders Nationwide Ground Stop For All Airports",
  "THE BIG STORY: what we know", "Read THE report on the ground stop here", "the report is out now on the stop",
  "Delays reported at Washington Dulles International Airport today", "Long lines at Washington Dulles International Airport overnight",
  "Xland says flights resume in Xland today", "Xland prices rise in the capital", "Another day of rain in the city of Xland",
];
const book = nameBook(titles);
assert.ok(book.has("Mullin") && book.has("FAA") && book.has("Washington Dulles International Airport"));
assert.ok(!book.has("Ground Stop") && !book.has("Nationwide Ground Stop"), "a title-case headline does not make a name");
assert.ok(!book.has("THE"), "a shouted ordinary word is not an acronym");
assert.deepEqual(book.find("Long lines at Washington Dulles International Airport, FAA says"), ["Washington Dulles International Airport", "FAA"], "longest name first");

// threads: one event in other words + angles, an unrelated story, background headlines
const feeds = [{ cc: "xx", outlet: "Home Daily" }, { cc: "xx", outlet: "Home Post" }, { cc: "xx", outlet: "Home Times" }, { cc: "yy", outlet: "Far Herald" }, { cc: "zz", outlet: "Far Courier" }];
const ob = outletBook(feeds, {}, new Map());
const bg = [];
// enough other headlines that the event's words are not among the country's most common (4% of its headlines)
for (let i = 0; i < 300; i++) bg.push(rep(i % 2 ? "Home Daily" : "Home Post", "Market report number " + i + " for district" + i + " traders" + i, 2 + (i % 40)));
const ev = [
  rep("Home Daily", "FAA orders nationwide ground stop at all airports", 8),
  rep("Home Post", "FAA orders nationwide ground stop at all airports", 8),
  rep("Far Herald", "FAA orders nationwide ground stop at all airports", 7.9),
  rep("Far Courier", "Airports halt all departures in nationwide ground stop", 7.8),
  rep("Home Times", "Mullin says ground stop caused by telecom outage at FAA", 7),
  rep("Home Post", "Mullin says ground stop caused by telecom outage at FAA", 6.9),
  rep("Home Daily", "Stranded passengers sleep at airports during nationwide ground stop", 6),
  rep("Far Herald", "FAA lifts nationwide ground stop after five hours", 4),
  rep("Home Times", "FAA lifts nationwide ground stop after five hours", 3.9),
];
const other = [rep("Home Daily", "Bridge collapse kills twelve in the capital", 5), rep("Home Post", "Bridge collapse kills twelve in the capital", 5), rep("Home Times", "Twelve killed as bridge collapse hits the capital", 4.5)];
const names2 = nameBook([...titles, ...ev.map((r) => r.title), ...other.map((r) => r.title)]);
const c = buildCountry("xx", [...bg, ...ev, ...other], ob, (t) => (/\bXland\b/.test(t) ? ["xx"] : []), { end: END, names: names2, skipName: (x) => x === "Xland" });
assert.ok(Array.isArray(c.threads) && c.threads.length >= 2, "threads built");
const T = c.threads.find((t) => /ground stop/i.test(t.t));
assert.ok(T, "the event has a thread");
assert.equal(T.r, ev.length, "every headline of the event joins, however it was worded: " + T.rows.map((r) => r[6]).join(" | "));
assert.equal(T.n, 5, "outlets counted once");
assert.ok(!T.rows.some((r) => /bridge/i.test(r[6])), "an unrelated story stays out");
const P = Object.fromEntries(T.parts.map(([k, l]) => [k, l.map(([ix]) => ix.map((i) => T.rows[i][6]))]));
assert.ok(P.next && P.next.flat().every((x) => /lifts/.test(x)), "What happens next holds the follow-up");
assert.ok(P.impact && P.impact.flat().some((x) => /Stranded/.test(x)), "a one-outlet angle is kept, under Who is affected");
assert.ok(P.why && P.why.flat().some((x) => /caused/.test(x)), "the cause is under Why");
assert.equal(T.dev.length, T.parts.reduce((a, [, l]) => a + l.length, 0), "the timeline has each story's first report");
const devMs = T.dev.map((i) => Date.parse(T.rows[i][4] + "Z"));
assert.ok(devMs.every((v, i) => !i || v >= devMs[i - 1]), "the timeline runs oldest first");
assert.ok(T.names.some(([x]) => x === "Mullin") && T.names.some(([x]) => x === "FAA"), "names in the thread: " + JSON.stringify(T.names));
assert.match(T.fp, /^[0-9a-f]{64}$/);
assert.ok(T.rows.every((r) => r.length === 9 && /^https:\/\//.test(r[5])), "rows carry only the outlet's own headline, link and where it is from");
assert.ok(!JSON.stringify(c.threads).includes("summary"), "no outlet text");

// connections: other stories first, then this event elsewhere, never the thread's own reports, one line per other thread
const all = [
  ...T.rows.map((r) => ({ cc: "xx", title: r[6], outlet: r[0], link: r[5], date: r[4], ms: Date.parse(r[4] + "Z"), thread: "xx:" + T.id })),
  { cc: "yy", title: "Mullin defends immigration plan in Senate", outlet: "Far Herald", link: "https://o/1", date: at(30), ms: END - 30 * 36e5, thread: "" },
  { cc: "zz", title: "Mullin says nationwide ground stop is over", outlet: "Far Courier", link: "https://o/2", date: at(2), ms: END - 2 * 36e5, thread: "" },
  { cc: "yy", title: "Mullin trip one", outlet: "A", link: "https://o/3", date: at(10), ms: END - 10 * 36e5, thread: "yy:abc" },
  { cc: "yy", title: "Mullin trip two", outlet: "B", link: "https://o/4", date: at(9), ms: END - 9 * 36e5, thread: "yy:abc" },
];
const ix = new Map([["Mullin", all.map((a, i) => [a, i]).filter(([a]) => /Mullin/.test(a.title)).map(([, i]) => i)]]);
const T2 = JSON.parse(JSON.stringify(T)); T2.names = [["Mullin", 2]];
connect(new Map([["xx", [T2]]]), all, ix, 100);
const L = T2.names[0][3];
assert.ok(!L.some((l) => T.rows.some((r) => r[5] === l[3])), "never the thread's own reports");
assert.equal(L.filter((l) => l[5] === "yy:abc").length, 1, "one line per other thread");
assert.equal(L[L.length - 1][3], "https://o/2", "the same event elsewhere comes after the other stories");
assert.equal(L[L.length - 1][6], 1); assert.equal(L[0][6], 0);
assert.ok(L.length <= MAX_LINKS);
const T3 = JSON.parse(JSON.stringify(T)); T3.names = [["Mullin", 2]];
connect(new Map([["xx", [T3]]]), all, ix, 3);
assert.equal(T3.names.length, 0, "a name in too many headlines connects nothing and is left out");

// the tool on a small pool: a threads file per country, stories files as before
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "threads-"));
fs.mkdirSync(path.join(dir, "ix"));
const row = (r) => [r.ccs.join(","), r.date, r.title, r.orig, r.outlet, r.link, "", r.flags, "", ""];
const day = at(0).slice(0, 10);
fs.writeFileSync(path.join(dir, "ix", day + ".js"), "window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY[\"" + day + "\"]=" + JSON.stringify([...bg, ...ev, ...other].map(row)) + ";");
execFileSync("node", ["tools/news_stories.mjs"], { env: { ...process.env, STORIES_IX: path.join(dir, "ix"), STORIES_OUT: path.join(dir, "stories"), STORIES_END: new Date(END).toISOString(), STORIES_PLACES: "0", STORIES_NEWS: path.join(dir, "no-news") }, stdio: "pipe" });
const read = (f) => { const w = {}; new Function("window", fs.readFileSync(f, "utf8"))(w); return w; };
const tf = read(path.join(dir, "threads", "xx.js")).OSAP_THREADS, sf = read(path.join(dir, "stories", "xx.js")).OSAP_STORIES;
assert.equal(tf.cc, "xx"); assert.equal(tf.schema, "osap-threads/1"); assert.ok(tf.threads.some((t) => /ground stop/i.test(t.t)));
assert.ok(/not AI/.test(tf.method), "the file says how threads are made");
assert.ok(!("threads" in sf), "the story file stays as it was");
fs.rmSync(dir, { recursive: true, force: true });
// two laws on their way through the same chamber are two threads (22 Dec 2026: the top U.S. story, "House passes bill to curb AI
// chip smuggling", opened a trail titled "Senate passes landmark college sports bill, sending it to Trump")
{
  const law = [
    ["Home Daily", "Senate passes landmark college sports bill, sending it to Trump", 9], ["Home Post", "Senate passes landmark college sports bill, sending it to Trump", 8.9],
    ["Home Times", "Congress approves sweeping overhaul of college sports, sending it to Trump", 8.5], ["Far Herald", "What the college sports overhaul changes", 5],
    ["Home Daily", "House passes bill to curb chip smuggling", 4], ["Home Post", "House passes bill to curb chip smuggling", 4], ["Far Courier", "Congress approves chip export bill, sending it to Trump", 3.8],
    ["Home Times", "House sends crackdown on chip smuggling to Trump", 3.5], ["Far Herald", "Congress sends water pipeline bill to Trump after veto", 3],
  ].map(([o, t, h]) => rep(o, t, h));
  // the leader's name is in many of the country's headlines, as it is in life, so it says nothing about one law
  const talk = Array.from({ length: 50 }, (_, i) => rep("Home Post", "Trump speaks about topic" + i + " in place" + i, 2 + (i % 40)));
  const L = buildCountry("xx", [...bg, ...talk, ...law], ob, (t) => (/\bXland\b/.test(t) ? ["xx"] : []), { end: END, names: names2 }).threads;
  const sport = L.find((t) => t.rows.some((r) => /college/.test(r[6]))), chip = L.find((t) => t.rows.some((r) => /chip/.test(r[6])));
  assert.ok(sport && chip && sport !== chip, "each law has its own thread");
  assert.deepEqual([sport.r, chip.r], [4, 4], "each keeps its own reports, told in other words too");
  assert.ok(!sport.rows.some((r) => /chip|pipeline/.test(r[6])) && !chip.rows.some((r) => /college|pipeline/.test(r[6])), "and none of another law's");
}

// two earthquakes, and two accidents, are two stories however alike their headlines read (1 Jan 2027, Indonesia, found while filming:
// the Java trail opened with a magnitude 4.5 quake of two days earlier, the Sulawesi flood trail with a police officer found dead)
{
  for (const [t, v] of [["Magnitude 4.5 earthquake strikes near Tasikmalaya", 4.5], ["6.8 magnitude earthquake near Indonesia", 6.8], ["Earthquake M6.8 Guncang Trenggalek", 6.8], ["5.7-Magnitude Earthquake Hits Border", 5.7],
    ["Moderate mag. 4.0 earthquake - 110 km west of Gorontalo", 4], ["Indonesia's East Java Rattled by Strong Offshore 6.0 Quake", 6], ["6 degree earthquake in Chile", 6], ["BMKG: Gempa magnitudo 6,8", 6.8],
    ["Earthquake kills 12 in the south", null], ["Budget of magnitude 5.2 billion", null], ["Earthquake today, January 1, 2027", null]]) assert.equal(quakeSize(t), v, "size in: " + t);
  const quake = [
    ["Home Daily", "Magnitude 4.5 earthquake strikes near Tasiktown, Javaland", 40], ["Home Daily", "Moderate magnitude 4.0 earthquake hits near Yogtown, Javaland", 20.5],
    ["Home Post", "Magnitude 6.8 earthquake strikes off Javaland coast", 20], ["Far Herald", "Magnitude 6.8 earthquake strikes off Javaland coast", 19.8], ["Home Times", "6.1 magnitude earthquake strikes off Javaland, no tsunami", 19],
    ["Far Courier", "Strong earthquake shakes Javaland coast, no tsunami", 18]].map(([o, t, h]) => rep(o, t, h));
  const sad = [
    ["Home Daily", "Flash floods hit Sulaland, leaving at least 4 people dead and 13 missing", 9], ["Home Post", "Flash floods hit Sulaland, leaving at least 4 people dead and 13 missing", 8.9], ["Far Herald", "Flash floods hit Sulaland, four dead and 14 missing", 8],
    ["Home Times", "Sulaland flash flood toll rises to five, 12 still missing", 5],
    ["Home Times", "SAR team finds missing Jamtown police officer dead in river", 12], ["Far Courier", "Three dead, six missing after Riautown river raft capsizes", 10]].map(([o, t, h]) => rep(o, t, h));
  const B = buildCountry("xx", [...bg, ...quake, ...sad], ob, (t) => (/\bXland\b/.test(t) ? ["xx"] : []), { end: END, names: names2 });
  const q = B.threads.filter((t) => t.rows.some((r) => /6\.8/.test(r[6]))), f = B.threads.filter((t) => t.rows.some((r) => /Flash floods hit/.test(r[6])));
  assert.equal(q.length, 1); assert.equal(f.length, 1);
  assert.ok(!q[0].rows.some((r) => /4\.[05]/.test(r[6])) && q[0].r === 4, "a quake of another size stays out, one reading of 6.1 and one without a size stay in: " + q[0].rows.map((r) => r[6]).join(" | "));
  assert.ok(!f[0].rows.some((r) => /officer|raft/.test(r[6])) && f[0].r === 4, "'dead' and 'missing' alone join nothing to the flood: " + f[0].rows.map((r) => r[6]).join(" | "));
  assert.ok(!B.stories.some((s) => s.src.some((r) => /6\.8/.test(r[6])) && s.src.some((r) => /4\.[05]/.test(r[6]))), "nor in Story coverage");
}

console.log("threads test: all passed");
