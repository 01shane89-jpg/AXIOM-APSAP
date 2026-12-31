// Unit test for the data health rules (tools/health_lib.mjs) and the shipped tools/health.json (no network).
// Usage: node tests/health.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseStamp, stampOf, sourcesOf, countOf, freshSources, newestOf, evaluate, decide, lastAnnounced, fpTag, ago } from "../tools/health_lib.mjs";

const NOW = Date.parse("2026-09-28T12:00:00Z");
const iso = (minAgo) => new Date(NOW - minAgo * 60000).toISOString();
const cfg = { amberMin: 40, downMin: 60, defaultMaxMin: 120 };

// time stamps as the data files write them
assert.equal(parseStamp("2026-09-28 13:12Z"), Date.parse("2026-09-28T13:12:00Z"));
assert.equal(parseStamp("2026-09-28T13:12:05Z"), Date.parse("2026-09-28T13:12:05Z"));
assert.equal(parseStamp("2026-09-28 20:00"), Date.parse("2026-09-28T20:00:00Z"));
assert.equal(parseStamp("yesterday"), null);
assert.equal(parseStamp(null), null);
assert.equal(stampOf('window.X={"asof":"2026-09-28 13:12Z","n":1};'), "2026-09-28T13:12:00.000Z");
assert.equal(stampOf('window.LIVE={"asof":"2026-09-28 20:00","built":"2026-09-28 13:12Z"};', "built"), "2026-09-28T13:12:00.000Z");
assert.equal(stampOf("window.ASAP_RW=null;"), null);

// source lists: arrays or objects of entries with ok flags; anything else is not a source list
assert.deepEqual(sourcesOf({ sources: [{ source: "A", ok: true }, { source: "B", ok: false }] }), { ok: 1, fail: 1, failing: ["B"] });
assert.deepEqual(sourcesOf({ feeds: { x: { id: "x", ok: false }, y: { id: "y", ok: true } } }), { ok: 1, fail: 1, failing: ["x"] });
// the warnings file names its sources by agency and country; an unnamed source shows its host, never "?"
assert.deepEqual(sourcesOf({ feeds: [{ cc: "ph", agency: "PAGASA", url: "https://publicalert.pagasa.dost.gov.ph/feeds/", ok: false }, { cc: "jp", agency: "JMA", ok: true }] }),
  { ok: 1, fail: 1, failing: ["PH PAGASA"] });
assert.deepEqual(sourcesOf({ feeds: [{ url: "https://example.org/rss", ok: false }] }), { ok: 0, fail: 1, failing: ["example.org"] });
assert.equal(sourcesOf({ features: [{ ok: true }] }), null);
assert.equal(sourcesOf(null), null);

const feed = (id, minAgo, extra = {}) => ({ id, name: id.toUpperCase(), key: true, maxMin: 60, asof: minAgo == null ? null : iso(minAgo), ...extra });

// all fresh: ok, nothing to send
let ev = evaluate({ asof: iso(10), feeds: [feed("quakes", 20), feed("news", 30)] }, cfg, NOW);
assert.equal(ev.state, "ok");
assert.deepEqual(ev.alerts, []);

// a key feed stale: down, one alert line naming it
ev = evaluate({ asof: iso(10), feeds: [feed("quakes", 20), feed("news", 95)] }, cfg, NOW);
assert.equal(ev.state, "down");
assert.deepEqual(ev.alerts, ["NEWS: last updated 1 h 35 min."]);
assert.equal(ev.fp, "news");

// a non-key feed stale or empty: amber only, no alert
ev = evaluate({ asof: iso(10), feeds: [feed("quakes", 20), feed("rw", null, { key: false })] }, cfg, NOW);
assert.equal(ev.state, "amber");
assert.deepEqual(ev.alerts, []);
assert.equal(ev.problems[0].why, "no data");

// most of a key feed's sources failing: down
ev = evaluate({ asof: iso(10), feeds: [feed("news", 10, { src: { ok: 3, fail: 7, failing: [] } })] }, cfg, NOW);
assert.equal(ev.state, "down");
assert.match(ev.alerts[0], /7 of 10 sources failing/);
// a few failing sources is normal
ev = evaluate({ asof: iso(10), feeds: [feed("news", 10, { src: { ok: 360, fail: 5, failing: [] } })] }, cfg, NOW);
assert.equal(ev.state, "ok");

// refresh late but under the down limit: amber
ev = evaluate({ asof: iso(45), feeds: [feed("quakes", 50)] }, cfg, NOW);
assert.equal(ev.state, "amber");

// the whole refresh stalled (this morning's outage): one alert line, not one per feed
ev = evaluate({ asof: iso(500), feeds: [feed("quakes", 510), feed("news", 505)] }, cfg, NOW);
assert.equal(ev.state, "down");
assert.equal(ev.alerts.length, 1);
assert.match(ev.alerts[0], /^No new data for 8 h 20 min/);
assert.equal(ev.fp, "stall");

// no health file at all
ev = evaluate(null, cfg, NOW);
assert.equal(ev.state, "down");
assert.equal(ev.ui.state, "down");

// what app readers see (ev.ui): milder than the alert state
const minor = (id, minAgo, extra = {}) => feed(id, minAgo, { key: false, ...extra });
const fresh = [feed("quakes", 5), feed("news", 10), feed("warnings", 8), feed("storms", 3)];
// everything fresh: green, plain line
ev = evaluate({ asof: iso(10), feeds: fresh }, cfg, NOW);
assert.equal(ev.ui.state, "ok");
assert.equal(ev.ui.line, "All 4 feeds are fresh.");
assert.equal(ev.ui.short, "");
// one key feed 6 h late (the conflict tabs case): the keeper is alerted, the reader sees amber naming it
ev = evaluate({ asof: iso(10), feeds: fresh.concat(feed("conflicts", 360, { name: "Conflict tabs" })) }, cfg, NOW);
assert.equal(ev.state, "down");                       // alert rule unchanged
assert.equal(ev.ui.state, "amber");
assert.equal(ev.ui.line, "Conflict tabs last updated 6 h ago; everything else is fresh.");
assert.equal(ev.ui.short, "Conflict tabs late");
// one key feed late plus minor ones: the key feed is named, the minor ones counted
ev = evaluate({ asof: iso(10), feeds: fresh.concat(feed("conflicts", 360, { name: "Conflict tabs" }), minor("volcano", 17 * 1440, { name: "Volcanoes" }), minor("rw", null)) }, cfg, NOW);
assert.equal(ev.ui.state, "amber");
assert.equal(ev.ui.line, "Conflict tabs last updated 6 h ago; 2 minor feeds are also late; everything else is fresh.");
// only a minor feed with no data: amber, named
ev = evaluate({ asof: iso(10), feeds: fresh.concat(minor("rw", null, { name: "ReliefWeb reports" })) }, cfg, NOW);
assert.equal(ev.ui.state, "amber");
assert.equal(ev.ui.line, "ReliefWeb reports has no data; everything else is fresh.");
// two of five key feeds late: still amber, both named
ev = evaluate({ asof: iso(10), feeds: [feed("quakes", 5), feed("news", 200), feed("warnings", 8), feed("storms", 3), feed("gdacs", 300)] }, cfg, NOW);
assert.equal(ev.ui.state, "amber");
assert.equal(ev.ui.short, "2 key feeds late");
assert.match(ev.ui.line, /^NEWS last updated 3 h 20 min ago, GDACS last updated 5 h ago; everything else is fresh\.$/);
// most key feeds down: red
ev = evaluate({ asof: iso(10), feeds: [feed("quakes", 500), feed("news", 200), feed("warnings", 8), feed("storms", null)] }, cfg, NOW);
assert.equal(ev.ui.state, "down");
assert.match(ev.ui.line, /^Most key feeds are down: QUAKES, NEWS and STORMS\.$/);
// a key feed whose sources mostly fail: amber for readers, worded plainly
ev = evaluate({ asof: iso(10), feeds: fresh.concat(feed("dense", 10, { name: "Open-data feeds", src: { ok: 3, fail: 7, failing: [] } })) }, cfg, NOW);
assert.equal(ev.ui.state, "amber");
assert.equal(ev.ui.line, "Open-data feeds has 7 of 10 sources failing; everything else is fresh.");
// all stalled: red, says nothing has refreshed
ev = evaluate({ asof: iso(500), feeds: [feed("quakes", 510), feed("news", 505)] }, cfg, NOW);
assert.equal(ev.ui.state, "down");
assert.equal(ev.ui.line, "No new data for 8 h 20 min. Everything shown is at least that old.");
// refresh late but under the down limit, feeds fine: amber, says when it last ran
ev = evaluate({ asof: iso(45), feeds: [feed("quakes", 50)] }, cfg, NOW);
assert.equal(ev.ui.state, "amber");
assert.match(ev.ui.line, /^The last refresh was 45 min ago/);
// late refresh and a late feed: the tail says the refresh is late rather than "everything else is fresh"
ev = evaluate({ asof: iso(45), feeds: [feed("quakes", 50), feed("news", 50), minor("rw", null)] }, cfg, NOW);
assert.equal(ev.ui.line, "RW has no data; the last refresh was 45 min ago.");
// the app's copy of the rule (assets/osap-health.js) gives the same answers
{
  const src = fs.readFileSync(new URL("../assets/osap-health.js", import.meta.url), "utf8");
  const m = /\/\* same rules as tools\/health_lib\.mjs[\s\S]*?\n  (function evaluate[\s\S]*?\n  \})\n/.exec(src);
  assert.ok(m, "evaluate() copy found in assets/osap-health.js");
  const helpers = /(function parseStamp[\s\S]*?)\n  function when/.exec(src)[1];
  const appEval = new Function(helpers + "\n" + m[1] + "\nreturn evaluate;")();
  const cases = [
    { asof: iso(10), feeds: fresh },
    { asof: iso(10), feeds: fresh.concat(feed("conflicts", 360, { name: "Conflict tabs" })) },
    { asof: iso(10), feeds: fresh.concat(feed("conflicts", 360, { name: "Conflict tabs" }), minor("volcano", 17 * 1440), minor("rw", null)) },
    { asof: iso(10), feeds: [feed("quakes", 500), feed("news", 200), feed("warnings", 8), feed("storms", null)] },
    { asof: iso(500), feeds: [feed("quakes", 510), feed("news", 505)] },
    { asof: iso(45), feeds: [feed("quakes", 50), feed("news", 50), minor("rw", null)] },
    { asof: iso(10), feeds: fresh.concat(minor("volcano", 10, { newest: "2026-09-07", newestDays: 12 })) },
    { asof: iso(10), feeds: fresh.concat(minor("volcano", 10, { newest: "2026-09-16", newestDays: 12 })) },
    { asof: iso(10), feeds: fresh.concat(minor("flash", 10, { fresh: 1, freshMin: 3, freshHours: 6 })) },
  ];
  for (const h of cases) {
    const a = appEval(Object.assign({ amberMin: 40, downMin: 60 }, h), NOW), b = evaluate(h, cfg, NOW).ui;
    assert.equal(a.state, b.state, "app state for " + JSON.stringify(h.feeds.map((f) => f.id)));
    assert.equal(a.line, b.line);
    assert.equal(a.short, b.short);
  }
}

// a list fetched on time whose newest report is weeks old (Smithsonian weekly volcano report, 23 Dec 2026): amber, named, no alert
assert.equal(newestOf({ items: [{ date: "2026-09-02" }, { date: "2026-09-09T10:00Z" }, { date: "" }, {}] }, "items", "date", NOW), "2026-09-09");
assert.equal(newestOf({ items: [{ date: "2026-09-02" }, { date: "2027-01-01" }] }, "items", "date", NOW), "2026-09-02"); // a future day can't hide it
assert.equal(newestOf({ items: [] }, "items", "date", NOW), null);
assert.equal(newestOf(null, "items", "date", NOW), null);
const volc = (newest) => ({ asof: iso(10), feeds: fresh.concat(minor("volcano", 10, { name: "Volcanoes", newest, newestDays: 12 })) });
ev = evaluate(volc("2026-09-07"), cfg, NOW);
assert.equal(ev.state, "amber");
assert.deepEqual(ev.alerts, []);
assert.equal(ev.ui.line, "Volcanoes has no new report since 2026-09-07; everything else is fresh.");
assert.equal(evaluate(volc("2026-09-16"), cfg, NOW).state, "ok");   // 12 days old: one late weekly report is normal
assert.equal(evaluate(volc("2026-09-15"), cfg, NOW).state, "amber"); // 13 days
{
  const V = JSON.parse(fs.readFileSync(new URL("../tools/health.json", import.meta.url), "utf8")).feeds.find((f) => f.id === "volcano");
  assert.deepEqual(V.newest, { field: "date", days: 12 });
}

// what to send, given the last health message in the channel
const down = { state: "down", fp: "news" }, ok = { state: "ok", fp: "" };
assert.equal(decide(down, null), "down");                                            // first alert
assert.equal(decide(down, { state: "down", tag: fpTag("news") }), null);              // same problem: not again
assert.equal(decide(down, { state: "down", tag: fpTag("stall") }), "down");           // a different problem
assert.equal(decide(ok, { state: "down", tag: fpTag("news") }), "ok");                // recovered: one all-clear
assert.equal(decide(ok, { state: "ok", tag: "" }), null);                             // still fine
assert.equal(decide(ok, null), null);
assert.equal(decide({ state: "amber", fp: "" }, { state: "down", tag: "k1" }), "ok"); // amber counts as recovered

// reading the channel back (ntfy NDJSON poll): the newest health message wins, other messages are ignored
const nd = [
  JSON.stringify({ event: "open" }),
  JSON.stringify({ event: "message", time: 100, tags: ["warning", "osap-down", fpTag("news")] }),
  JSON.stringify({ event: "message", time: 200, tags: ["test"] }),
  "not json",
  JSON.stringify({ event: "message", time: 300, tags: ["white_check_mark", "osap-ok", fpTag("")] }),
].join("\n");
assert.deepEqual(lastAnnounced(nd), { state: "ok", tag: fpTag(""), time: 300 });
assert.equal(lastAnnounced(""), null);
assert.match(fpTag("news,quakes"), /^k[0-9a-z]+$/);
assert.equal(ago(59 * 60000), "59 min");
assert.equal(ago(3 * 86400000), "3 days");

// the shipped config: unique ids, files named, key feeds exist, ntfy topic hard to guess
const C = JSON.parse(fs.readFileSync(new URL("../tools/health.json", import.meta.url), "utf8"));
const ids = C.feeds.map((f) => f.id);
assert.equal(new Set(ids).size, ids.length, "duplicate feed id");
for (const f of C.feeds) {
  // a feed is either a file on main or (published on its own branch) a raw.githubusercontent.com address, never both
  if (f.url) { assert.ok(!f.file, f.id + ": url or file, not both"); assert.match(f.url, /^https:\/\/raw\.githubusercontent\.com\/01shane89-jpg\/AXIOM-APSAP\/live-[a-z]+\//, f.id + ": url on a live- branch"); }
  // or a map layer read straight from NASA, named by its layer
  else if (f.gibs) { assert.ok(!f.file, f.id + ": gibs or file, not both"); assert.match(f.gibs, /^[A-Za-z0-9_-]+$/, f.id + ": NASA layer name"); }
  else assert.ok(/^data\//.test(f.file), f.id + ": file under data/");
  assert.ok(f.maxMin > 0, f.id + ": maxMin");
}
// the live air traffic and drone sweeps are watched as key feeds (stale for 5 h 40 min on 4 Nov 2026 with no alert)
for (const id of ["airtraffic", "drones"]) { const f = C.feeds.find((x) => x.id === id); assert.ok(f && f.key && f.url && f.stamp === "built" && f.maxMin <= 60, id + " watched"); }
// their "built" stamp (ISO with milliseconds) is read, and a stale one alerts by name
assert.equal(stampOf('{"schema":"osap-air-traffic/1","built":"2026-09-28T11:00:01.211Z","sweep":5}', "built"), "2026-09-28T11:00:01.211Z");
ev = evaluate({ asof: iso(10), feeds: [feed("quakes", 20), { id: "airtraffic", name: "Live air traffic (ADS-B)", key: true, maxMin: 45, asof: iso(340) }] }, cfg, NOW);
assert.equal(ev.state, "down");
assert.deepEqual(ev.alerts, ["Live air traffic (ADS-B): last updated 5 h 40 min."]);
assert.ok(C.feeds.some((f) => f.key), "at least one key feed");
assert.match(C.topic, /^osap-health-[0-9a-f]{12}$/);
assert.ok(C.downMin > C.amberMin);
// fresh but empty (16 Nov 2026: GDACS sat at 0 alerts for days with a fresh stamp)
assert.equal(countOf({ events: [] }, "events"), 0);
assert.equal(countOf({ events: [1, 2] }, "events"), 2);
assert.equal(countOf({ items: { th: [1, 2], vn: [3] } }, "items"), 3, "news-style object of lists");
assert.equal(countOf({ asof: "x" }, "events"), 0, "a missing list counts as empty");
assert.equal(countOf({ events: "x" }, "events"), null, "not a list: not counted");
ev = evaluate({ asof: iso(10), feeds: [feed("gdacs", 5, { n: 0, minItems: 1 }), feed("quakes", 5), feed("news", 10)] }, cfg, NOW);
assert.equal(ev.state, "down", "an empty key feed alerts even with a fresh stamp");
assert.deepEqual(ev.alerts, ["GDACS: 0 items."]);
assert.equal(ev.ui.line, "GDACS has 0 items; everything else is fresh.");
ev = evaluate({ asof: iso(10), feeds: [feed("gdacs", 5, { n: 37, minItems: 1 })] }, cfg, NOW);
assert.equal(ev.state, "ok", "a feed with items is fine");
ev = evaluate({ asof: iso(10), feeds: [feed("volcano", 5, { key: false, n: 0, minItems: 1 })] }, cfg, NOW);
assert.equal(ev.state, "amber", "an empty minor feed is amber only");
// silent zero (9 Dec 2026): fresh stamp, items held, but almost no source has anything new
{
  const at = Date.parse("2026-12-09T14:19:00Z"), d = (h) => new Date(at - h * 3600000).toISOString().slice(0, 16);
  const obj = { sources: [{ ok: true, newest: d(0.5) }, { ok: true, newest: d(1.9) }, { ok: true, newest: d(3) }, { ok: false, newest: d(0.1) },
    { ok: true, newest: new Date(at + 3600000).toISOString().slice(0, 16) }, { ok: true }] };
  assert.equal(freshSources(obj, at, 2), 2, "counts ok sources with an item in the window; failing, undated and future-dated ones are left out");
  assert.equal(freshSources({ sources: [{ ok: true }] }, at, 2), null, "no dated source: nothing to judge");
  assert.equal(freshSources({ items: [] }, at, 2), null, "no source list: nothing to judge");
}
ev = evaluate({ asof: iso(10), feeds: [feed("news", 10, { n: 7769, minItems: 1, fresh: 40, freshMin: 150, freshHours: 2 })] }, cfg, NOW);
assert.equal(ev.state, "down", "a key feed whose sources stopped bringing anything new alerts though its stamp is fresh");
assert.deepEqual(ev.alerts, ["NEWS: only 40 sources with anything new in 2 h."]);
ev = evaluate({ asof: iso(10), feeds: [feed("news", 10, { n: 7769, minItems: 1, fresh: 386, freshMin: 150, freshHours: 2 })] }, cfg, NOW);
assert.equal(ev.state, "ok", "the quietest normal hour (386 sources, 02:00Z) is fine");
ev = evaluate({ asof: iso(10), feeds: [feed("gdacs", 5, { n: 0 })] }, cfg, NOW);
assert.equal(ev.state, "ok", "no minItems: a count alone never raises a problem");
// the app's copy of the rule (assets/osap-health.js) matches
assert.match(fs.readFileSync(new URL("../assets/osap-health.js", import.meta.url), "utf8"), /f\.minItems > 0 && typeof f\.n === "number" && f\.n < f\.minItems\) why = f\.n \+ " items"/);
// one file per country behind a fresh index (10 Dec 2026: a phone showed the US daily summary of 27 Nov)
{
  const { behindOf } = await import("../tools/health_lib.mjs");
  const b = behindOf([{ cc: "us", stamp: iso(40 * 60) }, { cc: "th", stamp: iso(60) }, { cc: "jp", stamp: null }], 2160, NOW);
  assert.deepEqual(b, { n: 2, of: 3, list: ["us", "jp"] }, "an old or missing country file is behind");
  ev = evaluate({ asof: iso(10), feeds: [feed("daily", 30, { behind: b })] }, cfg, NOW);
  assert.equal(ev.state, "down", "a stuck country summary alerts even when the index is fresh");
  assert.deepEqual(ev.alerts, [ev.problems[0].name + ": 2 of 3 countries behind (us, jp)."]);
  ev = evaluate({ asof: iso(10), feeds: [feed("daily", 30, { behind: { n: 0, of: 176, list: [] } })] }, cfg, NOW);
  assert.equal(ev.state, "ok", "every country fresh: no problem");
  assert.ok(C.feeds.find((f) => f.id === "daily").each, "daily summaries check each country file");
  assert.match(fs.readFileSync(new URL("../assets/osap-health.js", import.meta.url), "utf8"), /f\.behind && f\.behind\.n > 0/);
}
// GDACS and the other always-full key feeds are counted
for (const id of ["quakes", "gdacs", "warnings", "news", "social", "conflicts"]) assert.ok(C.feeds.find((f) => f.id === id).count, id + " has a count list");
console.log("health tests passed");

// ---------- operations checks: quiet sources and late scheduled jobs (20 Nov 2026) ----------
{
  const { updateSeen, quietSources, cronGapMin, cronsOf, jobLimitMin, lateJobs, QUIET_DAYS, DEAD_DAYS } = await import("../tools/health_lib.mjs");
  const day = (d) => "2026-11-" + String(d).padStart(2, "0");
  // a source that answers ok with nothing for 10+ days (NHK's old feed, 8 Aug to 19 Nov 2026) and one that fails
  let seen = {};
  for (let d = 1; d <= 12; d++) {
    seen = updateSeen(seen, [{ feed: "news", sources: [
      { cc: "jp", source: "NHK", url: "https://nhk.example/old", ok: true, n: 0 },
      { cc: "jp", source: "Busy", url: "https://busy.example", ok: true, n: 5 },
      { cc: "th", source: "Broken", url: "https://broken.example", ok: d < 8, n: d < 8 ? 2 : 0 },
    ] }], day(d)).seen;
  }
  const q = quietSources(seen, day(12));
  assert.deepEqual(q.map((x) => x.name).sort(), ["Broken", "NHK"], "the frozen and the failing source are quiet; the busy one is not");
  assert.match(q.find((x) => x.name === "Broken").why, /^failing since 2026-11-07/);
  assert.match(q.find((x) => x.name === "NHK").why, /^no items since it was first listed/);
  assert.equal(quietSources(updateSeen({}, [{ feed: "news", sources: [{ source: "New", url: "u", ok: true, n: 0 }] }], day(1)).seen, day(1)).length, 0, "a new source is not judged on its first day");
  // a source that gives its newest item's date is judged at once
  const nw = updateSeen({}, [{ feed: "news", sources: [{ source: "Frozen", url: "f", ok: true, n: 0, newest: "2026-08-08T03:00" }, { source: "Fine", url: "g", ok: true, n: 0, newest: "2026-11-18T03:00" }] }], day(20)).seen;
  assert.deepEqual(quietSources(nw, day(20)).map((x) => x.why), ["answers, but its newest item is from 2026-08-08"], "a frozen feed shows on its first check");
  // one outlet listed for three countries under one address: judged by its newest item anywhere, in any order
  const reg = (l) => updateSeen({}, [{ feed: "news", sources: l.map(([cc, newest]) => ({ source: "Regional", cc, url: "r", ok: true, n: 1, newest })) }], day(20)).seen;
  assert.equal(quietSources(reg([["la", "2026-11-19T03:00"], ["kh", "2026-10-02T03:00"], ["mm", "2026-11-18T03:00"], ["kp", "2026-09-01T03:00"]]), day(20)).length, 0);
  assert.equal(quietSources(reg([["la", "2026-10-02T03:00"], ["kh", "2026-09-02T03:00"]]), day(20))[0].days, quietSources(reg([["kh", "2026-09-02T03:00"], ["la", "2026-10-02T03:00"]]), day(20))[0].days);
  // a source the feed stopped listing is dropped from the quiet list at once and forgotten after 30 days
  const gone = updateSeen(seen, [{ feed: "news", sources: [] }], day(13)).seen;
  assert.equal(quietSources(gone, day(13)).length, 0);
  assert.equal(Object.keys(updateSeen(gone, [], "2026-12-30").seen).length, 0);
  assert.ok(QUIET_DAYS >= 7 && DEAD_DAYS >= 2);

  // schedules -> longest gap and the late limit
  assert.equal(cronGapMin("17 3 * * *"), 1440);
  assert.equal(cronGapMin("37 */6 * * *"), 360);
  assert.equal(cronGapMin("8,23,38,53 * * * *"), 15);
  assert.equal(cronGapMin("41 4 * * 0"), 10080);
  assert.equal(cronGapMin("17 4 * * 2,5"), 5760);
  assert.ok(cronGapMin("17 5 3 * *") >= 28 * 1440, "monthly");
  assert.equal(cronGapMin("not a cron"), null);
  assert.deepEqual(cronsOf('on:\n  schedule:\n    - cron: "23 1 * * *"\n    - cron: \'53 */3 * * *\'\n'), ["23 1 * * *", "53 */3 * * *"]);
  assert.equal(jobLimitMin(["23 1 * * *", "53 */3 * * *"]), 2 * 180 + 180);
  assert.equal(jobLimitMin([]), null, "no schedule: not watched");
  // a daily job that last succeeded 3 days ago is late; one from yesterday is not
  const N = Date.parse("2026-11-20T12:00:00Z");
  const late = lateJobs([{ file: "a.yml", name: "Econ", maxMin: jobLimitMin(["17 3 * * *"]), last: "2026-11-17T03:30:00Z" },
    { file: "b.yml", name: "Risk", maxMin: jobLimitMin(["17 3 * * *"]), last: "2026-11-19T03:30:00Z" },
    { file: "c.yml", name: "Never", maxMin: 600, last: null }], N);
  assert.deepEqual(late.map((j) => j.name), ["Econ", "Never"]);
  assert.match(late[0].why, /^last succeeded 3 days ago \(runs at least every 24 h\)$/);
  // a monthly job added 6 days ago with no run yet is not late (refresh-outlet-facts.yml, 20 Nov 2026); one added long ago is
  const monthly = jobLimitMin(["41 4 7 * *"]);
  assert.deepEqual(lateJobs([{ file: "o.yml", name: "Outlet facts", maxMin: monthly, last: null, since: "2026-11-14T08:16:00Z" }], N), [], "a new job before its first run is not late");
  assert.equal(lateJobs([{ file: "o.yml", name: "Outlet facts", maxMin: monthly, last: null, since: "2026-07-01T00:00:00Z" }], N).length, 1, "an old job that never succeeded is late");
  // a job with a run going on main is not late (refresh-keeper.yml: 5 h 20 min runs on an hourly schedule, 20 Nov 2026);
  // one "in progress" for 6 h or more is stuck, and late
  const keeper = { file: "refresh-keeper.yml", name: "Keep the 15-minute refresh running", maxMin: 300, last: new Date(N - 319 * 60000).toISOString() };
  assert.equal(lateJobs([keeper], N).length, 1, "past its limit with nothing running: late");
  assert.deepEqual(lateJobs([{ ...keeper, running: new Date(N - 319 * 60000).toISOString() }], N), [], "a run going for 5 h 19 min: working, not late");
  assert.equal(lateJobs([{ ...keeper, running: new Date(N - 400 * 60000).toISOString() }], N).length, 1, "a run 'in progress' for 6 h 40 min: stuck");
  // the job list is asked hourly: a run is judged as of the list's own time, not the reader's clock (22 Nov 2026: a keeper run seen
  // at 5 h 21 min, read 39 min later, counted as 6 h "stuck" and the Today badge said "Keep the 15-minute refresh running late")
  {
    const seen = { ...keeper, running: new Date(N - 360 * 60000).toISOString() }, listAt = new Date(N - 39 * 60000).toISOString();
    assert.equal(lateJobs([seen], N).length, 1, "no list time: judged on the reader's clock, as before");
    assert.deepEqual(lateJobs([seen], N, listAt), [], "seen going 5 h 21 min when the list was asked 39 min ago: working, not late");
    assert.equal(lateJobs([{ ...keeper, running: new Date(N - 400 * 60000).toISOString() }], N, listAt).length, 1, "seen going 6 h 1 min when asked: stuck");
    assert.equal(lateJobs([seen], N, new Date(N - 150 * 60000).toISOString()).length, 1, "a list over 2 h old is not trusted for runs: the reader's clock");
    assert.equal(lateJobs([seen], N, new Date(N + 10 * 60000).toISOString()).length, 1, "a list time in the future is ignored");
    assert.equal(lateJobs([{ ...keeper, last: new Date(N - 400 * 60000).toISOString() }], N, listAt).length, 1, "the list time never excuses a job with no run going");
    // the list is asked hourly and read for up to 2 h: it must ask about a run before the job is late, not only once it is
    // (24 Nov 2026: keeper last success 4 h 36 min old when asked, no "running" kept, shown late 45 min later while it ran)
    const { askRunning, jobStarted } = await import("../tools/health_lib.mjs");
    assert.equal(askRunning(new Date(N - 276 * 60000).toISOString(), 300, N), true, "4 h 36 min of a 5 h limit: ask whether a run is going");
    assert.equal(askRunning(new Date(N - 150 * 60000).toISOString(), 300, N), false, "2 h 30 min of a 5 h limit: no need to ask yet");
    assert.equal(askRunning(null, 300, N), true, "no success on record: ask");
    // a run queued behind another keeps its queue time as run_started_at; its job's start is when it really began
    assert.equal(jobStarted([{ status: "in_progress", started_at: "2026-11-24T15:01:09Z" }]), "2026-11-24T15:01:09Z");
    assert.equal(jobStarted([{ status: "queued", started_at: "2026-11-24T11:01:36Z" }]), null, "a job still queued has not started");
    assert.equal(jobStarted([{ status: "completed", started_at: "2026-11-24T15:02:00Z" }, { status: "in_progress", started_at: "2026-11-24T15:01:09Z" }]), "2026-11-24T15:01:09Z", "earliest started job");
    assert.equal(jobStarted([]), null);
    assert.equal(jobStarted(undefined), null);
    const { jobLabel } = await import("../tools/health_lib.mjs");
    assert.equal(jobLabel("Keep the 15-minute refresh running"), "15-minute refresh keeper");
    assert.equal(jobLabel("Refresh airfield weather (METAR/TAF)"), "Airfield weather (METAR/TAF)");
    assert.equal(jobLabel("Flash alerts loop"), "Flash alerts loop");
  }
  // a job that writes a watched feed is late no later than that feed is stale (refresh-factchecks.yml, 20 Nov 2026)
  {
    const { jobLimitFor } = await import("../tools/health_lib.mjs");
    const feeds = [{ id: "factchecks", file: "data/live/factchecks.js", maxMin: 420 }, { id: "news", file: "data/live/news.js", maxMin: 90 }];
    assert.equal(jobLimitFor(["17 */3 * * *"], "git add data/live/factchecks.js", feeds), 420, "3-hourly job (540) writing a 420-min feed: 420");
    assert.equal(jobLimitFor(["17 */3 * * *"], "git add data/other.js", feeds), 540, "writes no watched feed: its own schedule");
    assert.equal(jobLimitFor(["7,22,37,52 * * * *"], "data/live/news.js", feeds), 90, "15-min job writing a 90-min feed: 90");
    assert.equal(jobLimitFor(["17 3 * * *"], "data/live/news.js", feeds), 1500, "never under one gap of its own schedule + 60");
    assert.equal(jobLimitFor([], "data/live/news.js", feeds), null);
  }
  // quiet sources are listed as ops only: never part of the badge or the phone alerts
  const fresh1 = { asof: new Date(N - 5 * 60000).toISOString(), feeds: [{ id: "quakes", name: "Earthquakes", key: true, maxMin: 90, asof: new Date(N - 10 * 60000).toISOString() }] };
  const evq = evaluate({ ...fresh1, quiet: { n: 2, list: [] } }, cfg, N);
  assert.equal(evq.ui.state, "ok", "quiet sources do not change the badge");
  assert.deepEqual(evq.ops.map((o) => o.id), ["quiet"]);
  // a late job turns the badge amber and is named (20 Nov 2026: three late jobs sat in the panel with the badge green), but no phone alert
  const ev2 = evaluate({ ...fresh1, quiet: { n: 2, list: [] }, jobs: { list: [{ file: "a.yml", name: "Refresh economic stress signals", maxMin: 3060, last: "2026-11-17T03:30:00Z" }] } }, cfg, N);
  assert.equal(ev2.ui.state, "amber", "a late job turns the badge amber");
  assert.equal(ev2.ui.short, "Economic stress signals late");
  assert.equal(ev2.ui.line, "Economic stress signals last updated 3 days ago; everything else is fresh.");
  assert.deepEqual(ev2.alerts, [], "a late job sends no phone alert on its own");
  assert.equal(decide(ev2, null), null);
  assert.deepEqual(ev2.ops.map((o) => o.id), ["job:a.yml", "quiet"], "still listed for the nightly run");
  // the app's copy agrees
  {
    const src = fs.readFileSync(new URL("../assets/osap-health.js", import.meta.url), "utf8");
    const m = /\/\* same rules as tools\/health_lib\.mjs[\s\S]*?\n  (function evaluate[\s\S]*?\n  \})\n/.exec(src);
    const helpers = /(function parseStamp[\s\S]*?)\n  function when/.exec(src)[1];
    const appEval = new Function(helpers + "\n" + m[1] + "\nreturn evaluate;")();
    const jobs = { list: [{ file: "a.yml", name: "Refresh economic stress signals", maxMin: 3060, last: "2026-11-17T03:30:00Z" }, { file: "b.yml", name: "Refresh airfield weather", maxMin: 220, last: new Date(N - 266 * 60000).toISOString() }, { file: "c.yml", name: "On time", maxMin: 220, last: new Date(N - 30 * 60000).toISOString() }] };
    const runJobs = { list: [{ file: "refresh-keeper.yml", name: "Keep the 15-minute refresh running", maxMin: 300, last: new Date(N - 319 * 60000).toISOString(), running: new Date(N - 319 * 60000).toISOString() }] };
    const seenJobs = { at: new Date(N - 39 * 60000).toISOString(), list: [{ file: "refresh-keeper.yml", name: "Keep the 15-minute refresh running", maxMin: 300, last: new Date(N - 370 * 60000).toISOString(), running: new Date(N - 360 * 60000).toISOString() }] };
    const oldList = { ...seenJobs, at: new Date(N - 150 * 60000).toISOString() };
    {
      const a = appEval(Object.assign({ amberMin: 40, downMin: 60 }, { ...fresh1, jobs: seenJobs }), N);
      assert.equal(a.state, "ok", "app: a keeper run seen going when the list was asked is not late (" + a.line + ")");
      const b = appEval(Object.assign({ amberMin: 40, downMin: 60 }, { ...fresh1, jobs: oldList }), N);
      assert.equal(b.short, "15-minute refresh keeper late", "app: a job named 'Keep the ... running' reads as a keeper on the badge");
    }
    for (const h of [{ ...fresh1, jobs: seenJobs }, { ...fresh1, jobs: oldList }, { ...fresh1, jobs: runJobs }, { ...fresh1, jobs }, { ...fresh1, jobs: { list: jobs.list.slice(1) } }, { ...fresh1, feeds: fresh1.feeds.concat({ id: "news", name: "News", key: true, maxMin: 90, asof: new Date(N - 300 * 60000).toISOString() }), jobs }]) {
      const a = appEval(Object.assign({ amberMin: 40, downMin: 60 }, h), N), b = evaluate(h, cfg, N).ui;
      assert.equal(a.state, b.state); assert.equal(a.line, b.line); assert.equal(a.short, b.short);
    }
  }
  console.log("operations checks passed");
}

// ---------- restarting late jobs (tools/late_jobs.mjs, run by refresh-keeper.yml each round) ----------
{
  const { dispatchable, toRestart } = await import("../tools/late_jobs.mjs");
  assert.equal(dispatchable('on:\n  schedule:\n    - cron: "7 * * * *"\n  workflow_dispatch:\n'), true);
  assert.equal(dispatchable('on:\n  schedule:\n    - cron: "7 * * * *"\n  workflow_dispatch:\n    inputs:\n      lane:\n        description: x\n        default: fast\n'), true, "inputs with defaults are fine");
  assert.equal(dispatchable('on:\n  workflow_dispatch:\n    inputs:\n      cc:\n        required: true\n  schedule:\n    - cron: "7 * * * *"\n'), false, "a required input: not started by hand");
  assert.equal(dispatchable('on:\n  schedule:\n    - cron: "7 * * * *"\n'), false, "no workflow_dispatch");
  const N = Date.parse("2026-11-20T12:00:00Z"), yml = 'on:\n  workflow_dispatch:\n';
  const h = { jobs: { list: [{ file: "refresh-avwx.yml", maxMin: 220, last: "2026-11-20T07:00:00Z" }, { file: "refresh-keeper.yml", maxMin: 300, last: "2026-11-19T07:00:00Z" },
    { file: "on-time.yml", maxMin: 220, last: "2026-11-20T11:00:00Z" }, { file: "no-dispatch.yml", maxMin: 220, last: "2026-11-20T01:00:00Z" }, { file: "../x.yml", maxMin: 1, last: null }] } };
  assert.deepEqual(toRestart(h, (f) => (f === "no-dispatch.yml" ? "on:\n  schedule:\n" : yml), N), ["refresh-avwx.yml"], "only late, startable jobs, never the keeper or an odd file name");
  assert.deepEqual(toRestart({}, () => yml, N), []);
  // every scheduled workflow in the repository can be started again by hand
  for (const f of fs.readdirSync(new URL("../.github/workflows/", import.meta.url))) {
    const t = fs.readFileSync(new URL("../.github/workflows/" + f, import.meta.url), "utf8");
    if (/^\s*-\s*cron:/m.test(t)) assert.ok(dispatchable(t), f + " has a schedule but cannot be started by hand");
  }
  console.log("late job restart checks passed");
}

// steps cut off inside a green run (stepOutcomes): 8 Dec 2026, the news index step hit its limit on every news run for 3 h
{
  const { stepOutcomes } = await import("../tools/health_lib.mjs");
  const ENV = "Local news=success;News search index=failure;Story coverage and spikes=success";
  let s = stepOutcomes(null, ENV, "2026-12-08T21:40:00Z", "r1");
  assert.deepEqual(s.list.map((x) => [x.name, x.ok]), [["Local news", true], ["News search index", false], ["Story coverage and spikes", true]]);
  assert.equal(s.list[1].failSince, "2026-12-08T21:40:00Z");
  // the fast lane does not run them (empty outcome): the last real outcome is kept, not wiped
  s = stepOutcomes(s, "Local news=;News search index=;Story coverage and spikes=", "2026-12-08T21:55:00Z", "r2");
  assert.equal(s.list[1].ok, false); assert.equal(s.list[1].at, "2026-12-08T21:40:00Z");
  // failing again keeps the first failure time; a success clears it
  s = stepOutcomes(s, ENV, "2026-12-08T22:26:00Z", "r3");
  assert.equal(s.list[1].failSince, "2026-12-08T21:40:00Z");
  s = stepOutcomes(s, "News search index=success;Local news=skipped", "2026-12-09T00:11:00Z", "r4");
  assert.equal(s.list[1].ok, true); assert.equal(s.list[1].failSince, undefined); assert.equal(s.list[0].at, "2026-12-08T22:26:00Z");
  assert.deepEqual(stepOutcomes(null, undefined, "x").list, []);
  // the workflow passes the outcomes of steps that exist, by id
  const wf = fs.readFileSync(new URL("../.github/workflows/refresh-flood.yml", import.meta.url), "utf8");
  const ids = [...wf.matchAll(/steps\.(\w+)\.outcome/g)].map((m) => m[1]);
  assert.ok(ids.length >= 3);
  for (const id of ids) assert.match(wf, new RegExp("\\n\\s+id: " + id + "\\n"), id);
  console.log("step outcome checks passed");
}

// ---------- regional silent zero (16 Dec 2026 CEO brief, rule 2) ----------
// The Russia-Ukraine heat panel read only NASA's Europe file (ends near 34.8 E): Russia sat at 0 from 8 Dec while the total and
// the stamp looked healthy, found by hand on 15 Dec. A region at 0 for 2 whole days after being above 0 must be named.
{
  const { regionZeros, zeroWhy } = await import("../tools/health_lib.mjs");
  const K = { ua: "Ukraine (government-held)", occ: "Ukraine (occupied)", ru: "Russia" };
  // the real series of 5 to 16 Dec 2026 (data/live/conflicts/extras/russia-ukraine.js)
  const S = [["05", 0, 0, 0], ["06", 3, 0, 3], ["07", 5, 0, 3], ["08", 2, 0, 0], ["09", 1, 0, 0], ["10", 1, 0, 0], ["11", 3, 1, 0], ["12", 5, 1, 0],
    ["13", 8, 0, 0], ["14", 9, 0, 0], ["15", 4, 0, 13], ["16", 0, 0, 6]].map(([d, ua, occ, ru]) => ({ d: "2026-12-" + d, ua, occ, ru }));
  let z = regionZeros(S, K, "2026-12-10", 2);
  assert.deepEqual(z.map((x) => [x.key, x.days, x.since, x.last]), [["ru", 2, "2026-12-08", "2026-12-07"]], "10 Dec: Russia named after 2 whole days at 0 (5 days before it was found by hand)");
  assert.equal(zeroWhy(z), "Russia at 0 for 2 days (last above 0 on 2026-12-07)");
  z = regionZeros(S, K, "2026-12-09", 2);
  assert.deepEqual(z, [], "one whole day at 0 is not yet a silence");
  z = regionZeros(S, K, "2026-12-16", 2);
  assert.deepEqual(z.map((x) => [x.key, x.days]), [["occ", 3]], "16 Dec: today's count (0, still filling) is not judged; occupied areas at 0 since 13 Dec are named");
  assert.deepEqual(regionZeros(S.slice(0, 1).concat(S.slice(0, 1)), K, "2026-12-16", 2), [], "a region that was never above 0 is not a silence");
  assert.deepEqual(regionZeros([{ d: "2026-12-01", ru: 5 }, { d: "2026-12-02" }, { d: "2026-12-03", ru: 0 }], K, "2026-12-10", 2), [], "a day without the count breaks the run");
  assert.deepEqual(regionZeros(null, K, "2026-12-10"), [], "no series: nothing named");
  // evaluate: a zero region is a problem on that feed (badge amber; a phone alert only if the feed is key)
  ev = evaluate({ asof: iso(10), feeds: [minor("ru-ua-heat", 20, { zero: regionZeros(S, K, "2026-12-10", 2) })] }, cfg, NOW);
  assert.equal(ev.state, "amber");
  assert.equal(ev.problems[0].why, "Russia at 0 for 2 days (last above 0 on 2026-12-07)");
  ev = evaluate({ asof: iso(10), feeds: [minor("ru-ua-heat", 20, { zero: [] })] }, cfg, NOW);
  assert.equal(ev.state, "ok", "no silent region: no problem");
  // the heat panel is wired, and the app's copy of the rule matches
  const rf = C.feeds.find((f) => f.id === "ru-ua-heat");
  assert.ok(rf && rf.regions && rf.regions.series === "russia-ukraine.heat.series" && Object.keys(rf.regions.keys).join() === "ua,occ,ru", "Russia-Ukraine heat counts are watched by region");
  assert.match(fs.readFileSync(new URL("../assets/osap-health.js", import.meta.url), "utf8"), /f\.zero && f\.zero\.length\) why = f\.zero\.slice\(0, 3\)/);
  console.log("regional silent zero checks passed");
}

// a NASA map layer that readers load straight from NASA is watched by the newest day NASA lists (the MODIS flood map ended on
// 16 Dec 2026 and sat blank for a week with every feed green). Answers as NASA gave them on 23 Dec 2026.
{
  const { gibsLastDay } = await import("../tools/health_lib.mjs");
  const dom = (d) => "<Domains><DimensionDomain><ows:Identifier>time</ows:Identifier><Domain>" + d + "</Domain><Size>1</Size></DimensionDomain></Domains>";
  assert.equal(gibsLastDay(dom("2026-12-10/2026-12-16/P1D")), "2026-12-16");
  assert.equal(gibsLastDay(dom("2026-12-10/2026-12-14/P1D,2026-12-16/2026-12-23/P1D")), "2026-12-23", "a gap in the middle: the newest day counts");
  assert.equal(gibsLastDay(dom("")), null, "no days in the window");
  assert.equal(gibsLastDay("<html>error</html>"), null);
  const C = JSON.parse(fs.readFileSync(new URL("../tools/health.json", import.meta.url), "utf8")), f = C.feeds.find((x) => x.id === "nasaflood");
  assert.ok(f && f.gibs, "the satellite flood map is watched");
  const page = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.ok(page.includes('"_Combined_Flood_3-Day/default/"') && f.gibs === "VIIRS_Combined_Flood_3-Day", "the layer watched is the one the page draws");
  const at = (last, now) => evaluate({ asof: new Date(now).toISOString(), feeds: [{ id: f.id, name: f.name, key: !!f.key, maxMin: f.maxMin, asof: last + "T00:00:00.000Z" }] }, C, now);
  assert.equal(at("2026-12-22", Date.parse("2026-12-23T23:50:00Z")).state, "ok", "yesterday's map is there: nothing to say");
  assert.equal(at("2026-12-16", Date.parse("2026-12-18T23:50:00Z")).state, "ok", "a day late is not yet an ending");
  const ev = at("2026-12-16", Date.parse("2026-12-19T00:20:00Z"));
  assert.equal(ev.state, "amber", "the MODIS ending would have been named on 19 Dec");
  assert.match(ev.ui.line, /Satellite flood map \(NASA\) last updated/);
  assert.equal(ev.alerts.length, 0, "no phone alert on its own");
  // every NASA layer watched is one the app still draws, and there is room for its normal lag (up to 3 days: 6-day limit)
  const app = page + fs.readdirSync(new URL("../assets/", import.meta.url)).filter((n) => n.endsWith(".js")).map((n) => fs.readFileSync(new URL("../assets/" + n, import.meta.url), "utf8")).join("\n");
  const G = C.feeds.filter((x) => x.gibs);
  assert.ok(G.length >= 8, "the NASA layers shown by default are watched");
  for (const g of G) {
    assert.ok(app.includes(g.gibs.replace(/^VIIRS(?=_Combined_Flood)/, "")), g.id + ": the app draws " + g.gibs);
    assert.ok(g.maxMin >= 4320 && !g.key && (g.level === undefined || g.level > 0), g.id + ": day-long limits, badge only");
  }
  console.log("NASA map layer checks passed");
}
