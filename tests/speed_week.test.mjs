// Weekly speed run verdict (tools/speed_week_lib.mjs) on planted numbers. Run from the repo root: node tests/speed_week.test.mjs
import { verdict, markdown, median, MEASURES, SLOWER } from "../tools/speed_week_lib.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const all = (v) => Object.fromEntries(Object.keys(MEASURES).map((k) => [k, v(k)]));
const same = all((k) => (MEASURES[k].kind === "tap" ? [100, 110, 105] : [3000, 3100, 3050]));

ok(median([5, 1, 3]) === 3 && median([1, 2, 3, 10]) === 3 && median([null, 4]) === 4 && median([]) === null, "median of odd, even, with a missing run, and none");
ok(SLOWER === 0.15, "slower means 15 % or more");

let v = verdict({ last: same, now: same });
ok(v.red.length === 0 && v.rows.every((r) => r.state === "same"), "the same numbers both weeks: nothing red");

v = verdict({ last: same, now: { ...same, tap_search: [400, 410, 420] } });
ok(v.red.join() === "tap_search" && v.rows.find((r) => r.id === "tap_search").change === 290, "a tap 300 ms slower goes red, with its change");

v = verdict({ last: same, now: { ...same, tap_search: [130, 130, 130] } });
ok(v.red.length === 0, "a tap 25 ms slower is under the 50 ms floor: noise, not red, though it is over 15 %");

v = verdict({ last: same, now: { ...same, load_map: [3300, 3300, 3300] } });
ok(v.red.length === 0, "an open 8 % slower is under 15 %: not red");

v = verdict({ last: same, now: { ...same, load_map: [3800, 3800, 3800] } });
ok(v.red.join() === "load_map", "an open 25 % and 750 ms slower goes red");

v = verdict({ last: same, now: { ...same, tap_today: [null, null, null] } });
ok(v.red.join() === "tap_today" && v.rows.find((r) => r.id === "tap_today").state === "did not finish", "a tap that never answered is red, never a quiet zero");

const noTap = { ...same }; delete noTap.tap_weather;
v = verdict({ last: same, now: noTap });
ok(v.red.join() === "tap_weather" && v.rows.find((r) => r.id === "tap_weather").state === "not measured", "a measure left out of this week's run is red");

v = verdict({ last: same, now: { ...same, tap_basemap: [40, 40, 40] } });
ok(v.rows.find((r) => r.id === "tap_basemap").state === "faster" && !v.red.length, "a tap that got faster is called faster, not red");

v = verdict({ last: {}, now: same });
ok(v.rows.every((r) => r.state === "new") && !v.red.length, "a first run with nothing to compare: every row new, not red");

v = verdict({ last: same, now: { ...same, switch_country: [9000, 9000, 9000] } });
ok(v.slowest === "switch_country", "the slowest thing is the one furthest over its target");

const md = markdown(verdict({ last: same, now: { ...same, tap_search: [400, 400, 400] } }), { before: "abc123", now: "def456", runs: 3, planted: "planted on \"now\"" });
ok(/\| Tap Search: search box shown \| 105 ms \| 400 ms \| \+281 % \| 200 ms \| SLOWER, over target \|/.test(md), "the table row: both weeks, change, target, verdict");
ok(/^RED: Tap Search/m.test(md) && /Last week: abc123\. This week: def456\./.test(md) && /Planted slowdown check/.test(md), "red line, both builds named, planted check line");
ok(/Nothing got slower than last week\./.test(markdown(verdict({ last: same, now: same }))), "a quiet week says so in words");

console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
