// Standing radar watch (tools/rfi_watch.mjs, watch-v1). Run from the repo root: node tests/rfi_watch.test.mjs
import { WATCH, WATCH_DAYS, WATCH_MAX, WATCH_KEEP_D, AREAS, inArea, keepWatch, watchReport, watchAlerts } from "../tools/rfi_watch.mjs";
import { sampleQuad } from "../tools/rfi_lib.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const DAY = 864e5, T0 = Date.parse("2026-11-01T11:00:00Z");

// a scene over Ream (lon, lat corners), one packet per sub-swath; `flag` lists the sub-swaths flagged
const scene = (day, flag, over = [103.3, 10.1, 103.9, 10.9], rel = 26) => {
  const n = [];
  for (let k = 0; k < 3; k++) n.push([k, 150, flag.includes(k) ? 40 : 0]);
  const [w, s, e, nn] = over;
  return { id: "S" + day + "-" + rel + "-" + over[0], t: new Date(T0 + day * DAY).toISOString().slice(0, 19) + "Z", d: 30000, sat: "S1C", dir: "A", rel, c: [[w, nn], [w, s], [e, s], [e, nn]], n };
};
const ctr = (s, k) => { const q = sampleQuad(s, s.n[k]); return [q.reduce((z, p) => z + p[1], 0) / 4, q.reduce((z, p) => z + p[0], 0) / 4]; };
const probe = scene(0, [1]), [cla, clo] = ctr(probe, 1);
ok(WATCH === "watch-v1" && inArea(AREAS.ream, cla, clo), "the test scene's middle sub-swath falls inside the Ream area: " + cla.toFixed(3) + "," + clo.toFixed(3));
ok(inArea(AREAS.border, 13, 103) && !inArea(AREAS.border, 16, 103) && !inArea(AREAS.ream, 11.5, 103.6), "inArea: box and circle, outside both");

// keepWatch: only scenes over an area, bursts filled in later, oldest dropped past WATCH_MAX
const far = scene(1, [1], [20, 34, 22.3, 36]);
let kept = keepWatch({}, [scene(1, [1]), far, null, { id: "x" }]);
ok(Object.keys(kept).length === 1 && !kept[far.id], "keepWatch keeps scenes over a watch area only");
const withB = { ...scene(1, [1]), b: [[1, 2]] };
kept = keepWatch(kept, [withB]);
ok(Array.isArray(kept[withB.id].b) && Object.keys(kept).length === 1, "a kept scene gains its burst reports when they are read later");
const many = {};
for (let i = 0; i < WATCH_MAX + 3; i++) many["k" + i] = { id: "k" + i, t: new Date(T0 + i * 60e3).toISOString() };
const trimmed = keepWatch(many, []);
ok(Object.keys(trimmed).length === WATCH_MAX && !trimmed.k0 && !trimmed.k2 && trimmed.k3, "past " + WATCH_MAX + " scenes the oldest are dropped");

// one spot flagged on 2 days: no alert; on a 3rd day: one "repeat" alert, raised once only
const alerted = {};
kept = keepWatch({}, [scene(1, [1]), scene(2, [1]), scene(3, []), scene(4, [])]);
let r = watchReport(kept, alerted);
ok(r.areas.ream.spots.length === 1 && r.areas.ream.spots[0].days === 2 && r.alerts.length === 0, "two days flagged: a spot, no alert");
ok(r.areas.ream.passes === 4 && r.areas.ream.flags === 2 && r.areas.ream.spots[0].listened === 4, "passes that listened are counted, flagged or not");
kept = keepWatch(kept, [scene(9, [1])]);
r = watchReport(kept, alerted);
const rep = r.alerts.filter((a) => a.kind === "repeat");
ok(rep.length === 1 && rep[0].days === WATCH_DAYS && rep[0].area === AREAS.ream.name && rep[0].last.t.startsWith("2026-11-10"), "third day: one repeat alert, dated at the latest flagged pass");
ok(watchReport(kept, alerted).alerts.length === 0, "the same spot never alerts twice (alerted is kept in state)");
kept = keepWatch(kept, [scene(12, [1])]);
ok(watchReport(kept, alerted).alerts.length === 0 && watchReport(kept, {}).areas.ream.spots[0].days === 4, "a fourth day updates the spot without a new alert");

// a flag outside every area is not a spot
ok(Object.values(watchReport(keepWatch({}, [far]), {}).areas).every((a) => a.spots.length === 0), "flags outside the areas make no spot");

// watchAlerts: page records, unique, dropped after WATCH_KEEP_D days
const now = T0 + 10 * DAY;
let rec = watchAlerts([], rep, now);
ok(rec.length === 1 && rec[0].kind === "watch" && rec[0].wk === "repeat" && rec[0].id === "watch:" + rep[0].id + ":repeat" && rec[0].since.t === rep[0].last.t && rec[0].r === 25, "watch alert record for the page");
rec = watchAlerts(rec, rep, now);
ok(rec.length === 1, "the same alert is not added twice");
ok(watchAlerts(rec, [], now + (WATCH_KEEP_D + 1) * DAY).length === 0 && watchAlerts(rec, [], now + 3 * DAY).length === 1, "kept " + WATCH_KEEP_D + " days, then dropped");
const fx = watchAlerts([], [{ ...rep[0], kind: "fix", fix: { la: 10.5, lo: 103.6, a: 4, b: 2, az: 10, n: 3, g: 2 } }], now)[0];
ok(fx.wk === "fix" && fx.la === 10.5 && fx.r === 4 && fx.fix.n === 3, "a fix alert is placed at the fix, its 95 % semi-axis as the radius");

// wording: possible emitters only
const src = (await import("node:fs")).readFileSync(new URL("../tools/rfi_watch.mjs", import.meta.url), "utf8");
ok(/Possible emitters only/.test(src) && !/\b(military|PLA|Chinese|Cambodian|Thai) (radar|navy|army)\b/i.test(src), "no attribution in the watch code");

console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
