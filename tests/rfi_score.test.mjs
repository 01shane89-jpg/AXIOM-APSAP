// Daily scorecard for possible radar emitters (tools/rfi_score.mjs, score-v1). Run from the repo root: node tests/rfi_score.test.mjs
import { SCORE, scorecard, scoreDue, scoreLine } from "../tools/rfi_score.mjs";
import { findSites, fixSites, confidence } from "../tools/rfi_lib.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const NOW = Date.parse("2026-11-30T12:00:00Z"), DAY = 864e5, E = [103.6, 10.5];
// the same synthetic passes as tests/rfi.test.mjs: one emitter heard from two orbits, every 12 days, on odd and even days
function scene(t, dir, rel, w, flag, sat) {
  const s0 = dir === "A" ? 9 : 11, s1 = dir === "A" ? 11 : 9, f = dir === "A" ? 1 : -1;
  const c = [[w, s1], [w, s0], [w + 2.3 * f, s0], [w + 2.3 * f, s1]];
  const v = Math.abs(E[0] - w) / 2.3, sw = v < 0.335 ? 0 : v < 0.69 ? 1 : 2, u = (E[1] - s0) / (s1 - s0), n = [];
  for (let k = 0; k < 3; k++) for (let ds = 5; ds < 300; ds += 55) n.push([k, ds, 0]);
  n.push([sw, Math.round(u * 300), flag ? 50 : 0]);
  return { id: "S" + t + dir + rel, path: "", t: new Date(t).toISOString().slice(0, 19) + "Z", d: 30000, sat, dir, rel, c, n };
}
const scenes = [];
for (let i = 0; i < 12; i++) scenes.push(scene(NOW - (2 + i * 7) * DAY, "A", 99, 102.5, true, i % 2 ? "S1D" : "S1C"));
for (let i = 0; i < 12; i++) scenes.push(scene(NOW - (5 + i * 7) * DAY, "D", 91, 104.4, true, i % 2 ? "S1D" : "S1C"));
const sites = findSites(scenes, NOW); fixSites(sites, scenes); for (const s of sites) s.cf = confidence(s);
const refs = { src: { name: "test" }, fetched: "x", radars: [
  { n: "Near Radar", cc: "KH", la: 10.55, lo: 103.62, f: 5420, st: "op", h: "in" },
  { n: "Far Radar", cc: "KH", la: 20, lo: 100, f: 5620, st: "op", h: "out" },
  { n: "Old Radar", cc: "KH", la: 10.5, lo: 103.6, f: 5420, st: "closed", h: "in" }] };
const c = scorecard({ sites, scenes, refs, af: [], now: NOW });
ok(c.v === SCORE && SCORE === "score-v1" && c.sites === sites.length && c.scenes === scenes.length && c.grades.high + c.grades.moderate + c.grades.low === sites.length, "counts and grades of the full window " + JSON.stringify(c.grades));
const tot = Object.values(c.refound).reduce((a, x) => a + x[1], 0), hit = Object.values(c.refound).reduce((a, x) => a + x[0], 0);
ok(tot === 2 && hit === 2, "a steady emitter heard on odd and even days is built from each half and found again in the other (" + JSON.stringify(c.refound) + ")");
const chn = Object.values(c.refound).reduce((a, x) => a + x[2], 0);
ok(chn === 0 && Object.values(c.refound).every((x) => x.length === 3), "ex-v1: each grade carries chance (the site moved 250 km east and west); none for a lone emitter (" + JSON.stringify(c.refound) + ")");
ok(c.known.length === 1 && c.known[0][0] === "Near Radar" && c.known[0][1] < 30, "only working in-band reference radars are scored, with the distance to the nearest site " + JSON.stringify(c.known));
ok(Array.isArray(c.out) && c.out[0] === 0, "radars Sentinel-1 cannot hear: hits against chance " + JSON.stringify(c.out));
const lone = scenes.filter((s) => Math.floor(Date.parse(s.t) / DAY) % 2 === 0);
const c2 = scorecard({ sites: findSites(lone, NOW), scenes: lone, now: NOW });
ok(Object.values(c2.refound).every((x) => x[0] === 0) && !c2.known && !c2.out, "heard only on even days: the odd half finds nothing to refind; no answer key, no known rows");
ok(scoreDue([], NOW) && scoreDue(undefined, NOW) && !scoreDue([{ t: "2026-11-30T03:00Z" }], NOW) && scoreDue([{ t: "2026-11-29T23:00Z" }], NOW), "due once a UTC day");
const line = scoreLine(c);
ok(/^scorecard score-v1: refound high/.test(line) && /in-band reference radars Near Radar \d/.test(line) && /% chance \(excess -?\d+\)/.test(line) && !/10\.5|103\.6/.test(line), "the log line carries numbers and reference-radar names, never a site position: " + line);
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
