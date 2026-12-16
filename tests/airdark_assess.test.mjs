// Did it choose to go quiet? (tools/airdark_assess.mjs, rules airdark-assess-v1), no network. Each other explanation is
// tested and the grade is a PROPOSAL: a clean silence with every test passed is High; any explanation that fits makes it Low;
// one test not known yet makes it Moderate. The likely area while quiet: a corridor that holds the true straight path when it
// is heard again, a fan before. Run: node tests/airdark_assess.test.mjs
import * as X from "../tools/airdark_assess.mjs";
import { dest, nm } from "../tools/airdark_lib.mjs";
let fails = 0;
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }
const T = 1_800_000_000, src = (i) => i < 2;
const row = (hex, lat, lon, t, o = {}) => [hex, o.cs ?? "OTH1", null, "B738", null, lat, lon, o.alt ?? 30000, o.gs ?? 420, o.trk ?? 90, t, o.src ?? 0, null, "A3", o.fl ?? 0];
const crowd = (lat, lon, t, n = 3, alt = 28000) => Array.from({ length: n }, (_, i) => row("c" + i + "_" + lat + "_" + lon + "_" + alt, lat + 0.1 * i, lon + 0.1 * i, t, { alt }));
const okL = (n, b) => (n >= 10 ? (b / n > 0.1 ? "high" : "ok") : null);
// an airliner last heard at (32, 52.5) FL300 420 kt heading 90, 30 min ago, sweeps since did not hear it
function ev(o = {}) {
  const last = T - (o.quietS ?? 1800);
  return { k: "quiet", hex: "73a001", cs: "TEST1", lat: 32, lon: 52.5, alt: 30000, gs: 420, trk: 90, sqk: "1234", last_t: last, t: last + 600, field_nm: 80,
    dr: dest(32, 52.5, 90, 420 * (T - last) / 3600), trail: [[last - 1200, 32, 51.5, 30000], [last - 600, 32, 52, o.oldAlt ?? 30000], [last, 32, 52.5, 30000]],
    chk: o.chk === null ? undefined : o.chk ?? { t: T - 60, src: 1, state: "silent" }, ...(o.extra || {}) };
}
function rowsFor(e, o = {}) {
  const r = [...crowd(32, 52.5, T, o.n ?? 3, o.othersAlt ?? 28000), ...crowd(e.dr[0], e.dr[1], T, o.n ?? 3, o.othersAlt ?? 28000)];
  return r;
}
const gnssClean = (cells) => Object.fromEntries(cells.map((c) => [c, [20, 0, 0]]));
function run(e, o = {}) {
  const st = { cand: o.cand || {}, events: [e, ...(o.more || [])], sil: o.sil };
  const rows = rowsFor(e, o);
  const fl = (p) => Math.floor(p[0]) + "_" + Math.floor(p[1]);
  const g = o.gnss ?? gnssClean(["32_52", fl(e.dr), ...(e.back ? [fl([e.back.lat, e.back.lon])] : [])]);
  X.assess(st, rows, T, { heard: new Set(rows.map((r) => r[0])), isSweepSrc: src, freshS: 600, fieldNm: () => o.field ?? 80, gnss: g, level: okL });
  return { st, a: e.assess };
}
// 1. clean: every explanation ruled out -> High, fan area
let { a } = run(ev());
ok(a.status === "proposed" && a.grade === "High", "clean silence, all tests passed -> proposed High", [a.grade, a.status]);
ok(Object.values(a.tests).filter((t) => t[0] === "pass").length === 6 && a.tests.back[0] === "unknown", "six tests ruled out, back not known yet", a.tests);
ok(a.area.kind === "fan" && Math.abs(a.area.radius_nm - Math.round(1.05 * 420 * 0.5)) <= 1 && a.area.poly.length === 14, "fan out to 1.05 x speed x time quiet", a.area.radius_nm);
// 2. each explanation that fits -> Low
ok(run(ev({ chk: { t: T - 60, src: 1, state: "no_position", alt: 30000 } })).a.grade === "Low", "still transmitting without a position -> Low");
ok(run(ev({ chk: { t: T - 60, src: 1, state: "gps_lost" } })).a.tests.still[0] === "fail", "GPS lost -> still test fits");
ok(run(ev(), { othersAlt: 38000 }).a.tests.cov[0] === "fail", "only higher aircraft heard: a receiver gap for it -> cov fits");
ok(run(ev(), { n: 1 }).a.grade === "Low", "too few others heard -> receiver gap -> Low");
const other = { x: ["ab0001", "X", null, "B738", null, 32.3, 52.8, 30000, 420, 90, T - 1800 + 120, 0, null, "A3", 0], miss: 1 };
ok(run(ev(), { cand: { ab0001: other } }).a.tests.shared[0] === "fail", "another aircraft quiet 30 nm away 2 min apart -> shared fits");
ok(run(ev(), { sil: { "32_52": [[T - 86400, "b1"], [T - 50000, "b2"], [T - 40000, "b3"]] } }).a.grade === "Low", "3 others quiet in this cell this week -> hot spot -> Low");
ok(run(ev(), { sil: { "32_52": [[T - 9 * 86400, "b1"], [T - 50000, "b2"], [T - 40000, "b3"]] } }).a.tests.hot[0] === "pass", "a silence 9 days ago is dropped (7 days kept)");
ok(run(ev(), { gnss: { "32_52": [20, 8, 0], "32_54": [20, 0, 0], "32_55": [20, 0, 0] } }).a.tests.gnss[0] === "fail", "GPS interference graded at its last position -> gnss fits");
ok(run(ev({ oldAlt: 34000 }), { field: 30 }).a.tests.phase[0] === "fail", "descending 4,000 ft in 10 min 30 nm from an airfield -> landing fits");
ok(run(ev({ oldAlt: 34000 }), { field: 120 }).a.tests.phase[0] === "pass", "descending far from any airfield -> landing ruled out");
// 3. one not known -> Moderate; two -> Low
ok(run(ev({ chk: null })).a.grade === "Moderate", "not asked yet, all else passed -> Moderate");
ok(run(ev({ chk: null }), { gnss: {} }).a.grade === "Low", "two tests not known -> Low");
ok(run(ev({ quietS: 900 })).a.grade === "Moderate", "all passed but only 15 min quiet and no extra sign -> Moderate");
// 4. heard again: corridor, kept flying, extra signs
const gap = 1800, b = (() => { const p = dest(32, 52.5, 90, 420 * gap / 3600); return { t: T - 1800 + gap, lat: p[0], lon: p[1], alt: 30000, gap_min: 30, nm: Math.round(nm(32, 52.5, p[0], p[1])), cs: "OTHER9", sqk: "1234", mlat: true }; })();
const e4 = ev({ extra: { back: b, assess: { tests: { cov: ["pass", "earlier sweep"] } } } });
({ a } = run(e4));
ok(a.tests.back[0] === "pass" && a.tests.cov[0] === "pass", "heard again 210 nm on after 30 min: kept flying; cov kept from before", a.tests.back);
ok(a.extras.some((x) => /call sign changed/.test(x)) && a.extras.some((x) => /MLAT/.test(x)), "extra signs: call sign changed, heard again by MLAT only", a.extras);
ok(a.area.kind === "corridor" && a.area.half_width_nm > 0 && a.area.half_width_nm < 0.2 * a.area.length_nm, "outer corridor narrower than a fifth of its length", [a.area.half_width_nm, a.area.length_nm]);
ok(a.area.likely_half_nm <= 0.1 * a.area.length_nm, "straight at the same speed: likely corridor within a tenth of its length", a.area.likely_half_nm);
// the true straight path lies inside the corridor polygon (point in polygon, flat projection is fine at this size)
function inside(p, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [yi, xi] = poly[i], [yj, xj] = poly[j]; if ((yi > p[0]) !== (yj > p[0]) && p[1] < ((xj - xi) * (p[0] - yi)) / (yj - yi) + xi) c = !c; } return c; }
const truth = [0.1, 0.3, 0.5, 0.7, 0.9].map((f) => dest(32, 52.5, 90, 420 * gap * f / 3600));
ok(truth.every((p) => inside(p, a.area.poly)) && truth.every((p) => inside(p, a.area.likely_poly)), "every point of the true path is inside both corridors");
ok(!inside(dest(32, 52.5, 0, 150), a.area.poly), "a point 150 nm north is outside it");
const e5 = ev({ extra: { back: { ...b, nm: 20, lat: 32, lon: 52.9, cs: "TEST1", mlat: false } } });
ok(run(e5).a.grade === "Low", "heard again only 20 nm on after 30 min: does not fit its speed -> Low");
// 5. repeat: went quiet the same way before
const prior = { ...ev({ quietS: 86400 }), assess: { grade: "Moderate" } };
({ a } = run(ev({ quietS: 900 }), { more: [prior] }));
ok(a.extras.some((x) => /same way 1 time before/.test(x)) && a.grade === "High", "quiet before graded Moderate+ is an extra sign: 15 min becomes High", [a.extras, a.grade]);
// 6. silences remembered for the hot-spot test
const st6 = { cand: { aa: { x: ["aa", "", null, "", null, 10.5, 20.5, 30000, 400, 0, T - 600, 0, null, "", 0], miss: 1 }, bb: { x: ["bb", "", null, "", null, 10, 20, 0, 0, 0, T, 0, null, "", 0], miss: 0 } }, sil: { "1_1": [[T - 8 * 86400, "zz"]] } };
X.noteSilences(st6, T);
ok(st6.sil["10_20"] && st6.sil["10_20"].length === 1 && !st6.sil["1_1"] && st6.cand.aa.noted === 1, "a covered miss is remembered once; 8-day-old ones are dropped", st6.sil);
X.noteSilences(st6, T); ok(st6.sil["10_20"].length === 1, "not counted twice");
console.log(fails ? fails + " FAILED" : "ALL PASS"); process.exit(fails ? 1 : 0);
