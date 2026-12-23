// Check this pass (locked "satplanes"): the broadcast-history cutter (tools/satpass_extract.py), pass grouping
// (tools/satpass_adsb.mjs) and the find-to-broadcast matcher (match-v1 in assets/osap-planes-lib.js) with its planted case.
//   node tests/satpass.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { group, AREAS, RULES } from "../tools/satpass_adsb.mjs";
const L = createRequire(import.meta.url)("../assets/osap-planes-lib.js");
let fails = 0;
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }

/* ---------- the cutter, on a small made-up day file ---------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "satpass-")), src = path.join(tmp, "src");
fs.mkdirSync(path.join(src, "traces"), { recursive: true });
const T = 1795589920;   // 25 Nov 2026 06:58:40Z
// one airframe, two flights that day: the morning one (ABC1) crosses the pass box at pass time, the evening one (ABC2) later
const tr1 = { icao: "abc123", r: "A6-XYZ", t: "A388", dbFlags: 0, timestamp: T - 1000, trace: [] };
for (let s = 0; s <= 2000; s += 20) tr1.trace.push([s, 26 + (s - 1000) * 0.0005, 52, 38000, 480, 90, 0, 0, s === 0 ? { flight: "ABC1    " } : null]);
tr1.trace.push([30000, 26, 52, 37000, 470, 270, 0, 0, { flight: "ABC2" }]);
const tr2 = { icao: "def456", t: "C17", dbFlags: 1, timestamp: T - 100, trace: [[0, 26.1, 52.1, 25000, 400, 0, 0, 0, { flight: "RCH1" }], [200, 26.2, 52.1, 25000, 400, 0, 0, 0, null]] };
const tr3 = { icao: "000999", t: "B738", timestamp: T - 100, trace: [[0, 10, 10, 30000, 400, 0], [200, 10.1, 10, 30000, 400, 0]] };   // far away
fs.writeFileSync(path.join(src, "traces", "trace_full_abc123.json"), zlib.gzipSync(JSON.stringify(tr1)));
fs.writeFileSync(path.join(src, "traces", "trace_full_def456.json"), JSON.stringify(tr2));
fs.writeFileSync(path.join(src, "traces", "trace_full_000999.json"), JSON.stringify(tr3));
fs.writeFileSync(path.join(src, "traces", "trace_full_bad.json"), "{not json");
execFileSync("tar", ["-cf", path.join(tmp, "day.tar"), "-C", src, "traces"]);
const spec = path.join(tmp, "spec.json"), out = path.join(tmp, "out.json");
fs.writeFileSync(spec, JSON.stringify([{ key: "p1", t0: T - 30, t1: T + 30, bb: [51.5, 25.5, 52.5, 26.5] }, { key: "p2", t0: T + 5000, t1: T + 5100, bb: [51.5, 25.5, 52.5, 26.5] }]));
const r = spawnSync("bash", ["-c", 'cat "$1" | python3 -I tools/satpass_extract.py "$2" "$3"', "t", path.join(tmp, "day.tar"), spec, out], { encoding: "utf8" });
ok(r.status === 0, "the cutter reads a day file (gzip and plain traces, a broken one skipped)", r.stderr.trim());
const got = JSON.parse(fs.readFileSync(out, "utf8"));
const a = got.p1.find((x) => x.id === "abc123"), c = got.p1.find((x) => x.id === "def456");
ok(got.p1.length === 2 && !got.p1.some((x) => x.id === "000999"), "only aircraft inside the pass box are kept", got.p1.map((x) => x.id));
ok(a && a.call === "ABC1" && a.type === "A388" && a.reg === "A6-XYZ" && a.mil === 0, "the call sign is the one in use at the pass, not the airframe's later flight", a && a.call);
ok(c && c.mil === 1 && c.call === "RCH1", "the military flag is kept");
ok(a && a.p[0][0] < T - 30 - 150 + 20 && a.p[a.p.length - 1][0] > T + 30 + 150 - 20 && a.p.length < 25, "reports from 150 s before to 150 s after the pass, plus one each side, and no more", a && [a.p.length, a.p[0][0] - T, a.p[a.p.length - 1][0] - T]);
ok(Array.isArray(got.p2) && got.p2.length === 0, "a window with no aircraft is an empty list, not missing");

/* ---------- grouping scenes into passes ---------- */
const g = group([{ id: "a", t: 1000e3, bb: [1, 1, 2, 2], sat: "sentinel-2a" }, { id: "b", t: 1010e3, bb: [1, 2, 2, 3], sat: "sentinel-2a" }, { id: "c", t: 1010e3, bb: [1, 2, 2, 3], sat: "sentinel-2b" }, { id: "d", t: 9000e3, bb: [1, 1, 2, 2], sat: "sentinel-2a" }], "s2");
ok(g.length === 3 && g[0].items.length === 2 && g.every((p) => p.key.startsWith("s2:")), "scenes of one satellite within 15 minutes are one pass; another satellite or a later orbit is another", g.map((p) => p.key));
ok(RULES === "satpass-v1" && AREAS.tw && AREAS.gulf && Object.values(AREAS).every((x) => (x.bb[2] - x.bb[0]) * (x.bb[3] - x.bb[1]) <= 32), "two watch areas, each kept small");

/* ---------- matcher ---------- */
const fx = JSON.parse(fs.readFileSync("tests/fixtures/satplanes-match/gulf-2026-11-25.json", "utf8"));
const m = L.match.pass(fx.finds, fx.pass, fx.ac), n = (x, gr) => x.filter((y) => y.grade === gr).length;
ok(L.match.RULES === "match-v1" && n(m, "matched") === 11 && n(m, "none") === 2, "Gulf Landsat pass: 11 of 13 finds matched, the 2 unheard ones not", m.map((y) => y.call || y.grade));
ok(m.some((y) => y.call === "UAE9N" && y.type === "A388" && y.km < 0.5), "the A380 matched within half a kilometre");
const noSide = L.match.pass(fx.finds, { sensor: "landsat", t: fx.pass.t }, fx.ac);
ok(!noSide.some((y) => y.call === "FAD1657" && y.grade === "matched"), "without the scene centre (no along-track time, no side-view shift) the high A320 FAD1657 is not matched: both corrections matter");
const late = fx.ac.map((x) => ({ ...x, p: x.p.map((p) => [p[0] + 180].concat(p.slice(1))) }));
ok(n(L.match.pass(fx.finds, fx.pass, late), "matched") <= 2, "broadcasts shifted 3 minutes in time match almost nothing (the match is not luck)", n(L.match.pass(fx.finds, fx.pass, late), "matched"));
ok(L.match.pass(fx.finds, fx.pass, []).every((y) => y.grade === "none"), "with no broadcasts every find is \"none\"");
ok(L.match.posAt([[0, 0, 0, "ground", 0, 0]], 0) === null && L.match.posAt([[0, 0, 0, 30000, 400, 90]], 400) === null, "aircraft on the ground and reports over 300 s away are not used");
const dr = L.match.posAt([[0, 0, 0, 30000, 360, 90]], 100);
ok(dr && Math.abs(dr.lon - 360 * 1.852 / 36 / 111.2) < 1e-3 && dr.dt === 100, "a lone report is dead-reckoned along its track", dr);
const s2 = L.match.pass([{ lat: 0, lon: 0.01, app: 200, hdg: 90 }], { sensor: "s2", t: 0 }, [{ id: "x", call: "X1", p: [[-10, 0, 0, 0, 200 / 0.5144, 90], [10, 0, 0.02, 0, 200 / 0.5144, 90]] }]);
ok(s2[0].grade === "matched" && s2[0].call === "X1", "Sentinel-2: a low aircraft at the tile time matches", s2[0]);

/* ---------- planted case ---------- */
const pr = spawnSync(process.execPath, ["tools/satpass_proof.mjs", path.join(tmp, "proof.json")], { encoding: "utf8" });
const pj = JSON.parse(fs.readFileSync(path.join(tmp, "proof.json"), "utf8"));
ok(pr.status === 0 && pj.ok && pj.matched === 11, "planted case fires (job stays green)", pr.stdout.trim());

fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
