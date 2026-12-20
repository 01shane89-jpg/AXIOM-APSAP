// How first numbers move (tools/figmove_lib.mjs, rules figmove-v1; assets/osap-ledger.js figMoveText). No network.
// Run from the repo root: node tests/figmove.test.mjs
import { createRequire } from "node:module";
import { storyFigs, fold, rates, sentence, span, MIN_STORIES, RULES } from "../tools/figmove_lib.mjs";
import { figures } from "../tools/factcheck_lib.mjs";

let fails = 0, n = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log("FAIL " + m); } else console.log("PASS " + m); }
const T = createRequire(import.meta.url)("../assets/osap-ledger.js");
const NOW = Date.parse("2026-12-21T00:00Z");
const row = (outlet, date, link, title) => [outlet, "other", "dom", "xx", date, link, title, 0, 0];
const thread = (rows, w = ["bus", "crash", "highway"], n = rows.length) => ({ id: "t" + rows.length, n, w, names: [], d: rows[rows.length - 1][4], rows });

// figures(): the old call is unchanged, opt.all keeps a figure every report agrees on
{
  const rows = [row("A", "2026-12-20T01:00", "https://a.example/1", "Bus crash on highway: 12 killed"), row("B", "2026-12-20T02:00", "https://b.example/1", "Highway bus crash leaves 12 dead")];
  ok(figures(rows, ["bus", "crash", "highway"], []).length === 0, "figures(): a figure every report agrees on is still left out of Figures that differ");
  const all = figures(rows, ["bus", "crash", "highway"], [], { all: true });
  ok(all.length === 1 && all[0][0] === "killed" && all[0][2].length === 2, "figures(opt.all): the same figure in two reports is kept, so unmoved stories count");
}
// storyFigs(): first and latest in time order; too few outlets or a joined headline without the event's words gives nothing
{
  const t = thread([
    row("A", "2026-12-20T01:00", "https://a.example/1", "Bus crash on highway: 12 killed"),
    row("C", "2026-12-20T05:00", "https://c.example/1", "Highway bus crash death toll rises to 19"),
    row("B", "2026-12-20T02:00", "https://b.example/1", "Bus crash on highway leaves 15 dead"),
    row("D", "2026-12-20T06:00", "https://d.example/1", "Floods elsewhere: 40 killed"),
  ]);
  const f = storyFigs(t);
  ok(f.killed && f.killed[0] === 12 && f.killed[2] === 19 && f.killed[4] === 3, "a story's first and latest figure come in time order, and a headline without the event's words does not count (" + JSON.stringify(f.killed) + ")");
  ok(Object.keys(storyFigs({ ...t, n: 2 })).length === 0, "a story from fewer than three outlets is not counted");
  ok(Object.keys(storyFigs(thread([row("A", "2026-12-20T01:00", "https://a.example/1", "Bus crash on highway: 12 killed"), row("B", "2026-12-20T02:00", "https://b.example/1", "Bus crash on highway, rescue under way")], undefined, 3))).length === 0, "one report with a figure is not a story's figure");
}
// fold(): the same story across runs (its thread id changes as reports join) is one story; idempotent; old stories drop
{
  const r1 = [row("A", "2026-12-20T01:00", "https://a.example/1", "Bus crash on highway: 12 killed"), row("B", "2026-12-20T02:00", "https://b.example/1", "Bus crash on highway leaves 12 dead"), row("E", "2026-12-20T02:30", "https://e.example/1", "Highway bus crash")];
  const s1 = fold({ stories: [] }, [{ cc: "xx", t: thread(r1) }], NOW);
  ok(s1.stories.length === 1 && s1.nNew === 1, "a first run keeps one story");
  const again = fold(s1, [{ cc: "xx", t: thread(r1) }], NOW);
  ok(again.stories.length === 1 && again.nNew === 0 && rates(again, NOW).killed[0] === 1, "the same threads delivered twice give one story, counted once");
  const r2 = r1.concat([row("C", "2026-12-20T09:00", "https://c.example/1", "Highway bus crash death toll rises to 19")]);
  const s2 = fold(again, [{ cc: "xx", t: thread(r2) }], NOW);
  ok(s2.stories.length === 1 && s2.stories[0].f.killed[0] === 12 && s2.stories[0].f.killed[2] === 19, "a later run that adds reports continues the story: first 12 kept, latest 19");
  const r3 = [row("C", "2026-12-20T09:00", "https://c.example/1", "Highway bus crash death toll rises to 19"), row("F", "2026-12-20T10:00", "https://f.example/1", "Bus crash on highway: 19 dead"), row("G", "2026-12-20T11:00", "https://g.example/1", "Highway bus crash")];
  const s3 = fold(s2, [{ cc: "xx", t: thread(r3) }], NOW);
  ok(s3.stories.length === 1 && s3.stories[0].f.killed[0] === 12, "when the first reports leave the 72-hour thread, the earlier first figure is kept");
  ok(fold(s3, [{ cc: "yy", t: thread(r3) }], NOW).stories.length === 2, "a story is matched only within its own country");
  ok(fold(s3, [], NOW + 91 * 864e5).stories.length === 0, "a story not seen for 90 days is dropped");
}
// rates() and sentence(): counts, the floor, words that never rate or forecast
{
  const st = { stories: [] };
  const add = (a, b) => st.stories.push({ cc: "xx", l: [], seen: "2026-12-20T00:00", f: { killed: [a, "2026-12-19T00:00", b, "2026-12-20T00:00", 3] } });
  for (let i = 0; i < 10; i++) add(10, 10); for (let i = 0; i < 6; i++) add(10, 14); add(10, 25); for (let i = 0; i < 4; i++) add(10, 8);
  const r = rates(st, NOW).killed;
  ok(JSON.stringify(r) === JSON.stringify([21, 7, 4, 10, 1]), "rates: stories, higher, lower, same, at least double (" + JSON.stringify(r) + ")");
  ok(rates(st, NOW + 120 * 864e5).killed === undefined, "stories older than the window are not counted");
  const s = sentence(r, "death toll", "Since 18 Dec 2026");
  ok(/^Since 18 Dec 2026, of 21 stories OSAP followed that gave a death toll/.test(s) && /higher than the first in 7, lower in 4 and the same in 10; in 1 it was at least double\.$/.test(s), "the sentence gives the counts in plain words: " + s);
  ok(!/\b(will|likely|expect|wrong|false|true|accurate|reliable)\b/i.test(s), "the sentence never forecasts and never rates a figure or a source");
  ok(sentence([MIN_STORIES - 1, 1, 1, 1, 0], "death toll", "x") === "", "below " + MIN_STORIES + " stories nothing is shown");
  ok(span("2026-12-18 01:02Z", NOW) === "Since 18 Dec 2026" && span("2026-08-01 00:00Z", NOW) === "In the last 90 days", "the record's reach: its start date until it is 90 days old");
  ok(RULES === "figmove-v1", "rules name");
}
// the ledger page: one sentence per kind the ledger's figures differ in, text only
{
  const fm = { s: { killed: "Since 18 Dec 2026, of 50 stories ...", injured: "<b>x</b>" } };
  const l = { figs: [["killed", "killed or dead", []], ["killed", "killed or dead", []], ["missing", "missing", []]] };
  const out = T.figMoveText(l, fm);
  ok(out.length === 1 && out[0].indexOf("50 stories") > 0, "the ledger shows the sentence for each kind it has figures in, once, and nothing for a kind without enough stories");
  ok(T.figMoveText({ figs: [] }, fm).length === 0 && T.figMoveText(l, null).length === 0, "no figures or no rates file: nothing");
  const tt = T.trailText({ rows: [], figs: [["killed", "killed or dead", [[12, 0], [19, 1]]]], t: "x" }, "");
  ok(typeof tt === "string", "trail text still builds with figures");
}
console.log(`${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
