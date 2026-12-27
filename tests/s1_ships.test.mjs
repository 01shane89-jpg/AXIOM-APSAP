// Radar ships (tools/s1_ships.mjs, rules s1ships-v2), its planted case (tools/s1_ships_planted.mjs) and the AIS snapshots the
// ships-gone-quiet job keeps for it (tools/s1_snap.mjs). Offline. Run from the repo root: node tests/s1_ships.test.mjs
import { readFileSync } from "node:fs";
import * as S from "../tools/s1_ships.mjs";
import { toUtm, fromUtm, parseCal, lutAt, tieGrid, tieToUtm, utmToTie, utmOf } from "../tools/s1_scenes.mjs";
import { readPlanted, runPlanted, PLANTED } from "../tools/s1_ships_planted.mjs";
import { s1Snap, s1SnapNow } from "../tools/s1_snap.mjs";
import { lockedLive } from "../tools/locked.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

// UTM both ways (the picture grid)
const u = toUtm(32640, 26.5, 56.3), b = fromUtm(32640, u[0], u[1]);
ok(Math.abs(b[0] - 26.5) < 1e-7 && Math.abs(b[1] - 56.3) < 1e-7, "UTM there and back is exact");

// a synthetic 20 m picture: sea at -24 dB with speckle, land strip on the left at -8 dB, two ships, one rock (on earlier passes)
function picture(ships) {
  const w = 400, h = 400, data = new Float32Array(w * h);
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = x < 60 ? Math.pow(10, -0.8) * (0.5 + rnd()) : Math.pow(10, -2.4) * -Math.log(1 - rnd() * 0.999);
  for (const [c, r, n] of ships) for (let y = r; y < r + n; y++) for (let x = c; x < c + 2; x++) data[y * w + x] = 2; // +3 dB
  const lat0 = 60, lon0 = 25;
  return { data, w, h, px: 20, toLatLon: (c, r) => [lat0 - (r * 20) / 111320, lon0 + (c * 20) / (111320 * Math.cos((lat0 * Math.PI) / 180))],
    toPixel: (la, lo) => [((lo - lon0) * 111320 * Math.cos((lat0 * Math.PI) / 180)) / 20, ((lat0 - la) * 111320) / 20] };
}
const r = picture([[200, 100, 8], [300, 300, 10], [150, 250, 3]]);
const m = S.seaMask(r, { minBlocks: 50 });
ok(m[200 * r.w + 10] === 0 && m[200 * r.w + 61] === 0 && m[200 * r.w + 200] === 1, "sea mask: land and the shore band are not sea, open water is");
const d = S.detect(r, { mask: m });
ok(d.targets.length === 3, "three bright targets found on the sea (" + d.targets.length + "), none on land");
ok(d.targets.every((g) => g.len_m <= S.MAX_LEN_M && g.px >= S.MIN_PX), "each target has a size within the limits");
const pos = d.targets.map((g) => [g.lat, g.lon]);
const [A, B, R] = [...d.targets].sort((p, q) => p.row - q.row); // rows 100 (A), 250 (rock R), 300 (B)
// AIS: ship A heard 5 min before at its spot, stopped; ship B not heard
const t = Date.parse("2026-12-16T04:17:00Z");
const ais = [{ mmsi: "200000001", la: A.lat + 0.001, lo: A.lon, t: t - 300e3, sog: 0, cog: null }, { mmsi: "200000009", la: 59.9, lo: 25.5, t: t - 60 * 60e3, sog: 10, cog: 90 }];
const mm = S.matchAis(d.targets, ais, t);
ok(mm.targets.find((g) => g.lat === A.lat).ais && mm.targets.filter((g) => g.ais).length === 1, "AIS: the heard ship matches its target; a report an hour old is not used");
const prior = [[[R.lat, R.lon]], [[R.lat + 0.0003, R.lon]], [[50, 10]]];
const lab = S.classify(S.markFixed(mm.targets, prior), () => true, { poolMin: 1, poolShare: 0.5 });
const st = (g) => lab.find((x) => x.lat === g.lat).status;
ok(st(A) === "matched" && st(B) === "dark_candidate" && st(R) === "fixed", "labels: matched, dark candidate (no AIS), fixed (seen on 2 earlier passes)");
// NEGATIVE: where AIS explains too few of the radar ships around, an unmatched ship is "ais_thin", never dark
const thin = S.classify(S.markFixed(mm.targets, prior), () => true);
ok(thin.find((x) => x.lat === B.lat).status === "ais_thin" && !thin.some((g) => g.status === "dark_candidate"), "AIS explains 1 of 2 ships around: AIS too thin to tell, not dark");
// NEGATIVE: where no AIS source listens, nothing is ever a dark candidate
const lab2 = S.classify(S.markFixed(mm.targets, prior), () => false);
ok(!lab2.some((g) => g.status === "dark_candidate") && lab2.find((x) => x.lat === B.lat).status === "not_checked", "outside AIS cover: radar only, AIS not checked, never dark");
// NEGATIVE: without enough earlier passes, unmatched ships wait for the fixed check instead of being called dark
const lab3 = S.classify(mm.targets, () => true, { fixedReady: false });
ok(lab3.find((x) => x.lat === B.lat).status === "fixed_check_pending", "too few earlier passes: fixed check pending, not dark");
// an AIS ship is used once
const two = S.matchAis([{ ...A }, { ...A, lat: A.lat + 0.002 }], [ais[0]], t);
ok(two.targets.filter((g) => g.ais).length === 1, "one AIS ship matches one target only");
// a ship on a tile edge is found by both tiles: one target kept, the larger
const dd = S.dedupe([{ lat: 24.9, lon: 119.9, px: 40 }, { lat: 24.9003, lon: 119.9, px: 30 }, { lat: 24.91, lon: 119.9, px: 5 }]);
ok(dd.length === 2 && dd[0].px === 40, "a ship found twice on a tile edge is kept once");
// moving reports: forward and back along the course
const f = { la: 60, lo: 25, t, sog: 10, cog: 0 };
ok(S.moveTo(f, t + 36e5)[0] > 60.16 && S.moveTo(f, t - 36e5)[0] < 59.84, "a report is moved forward in time along its course and back against it");

// seamask-v2: a ship big enough to fill whole 200 m blocks is found, not taken for land (s1ships-v1 cut it out)
{
  const big = picture([]);
  for (let y = 200; y < 219; y++) for (let x = 230; x < 240; x++) big.data[y * big.w + x] = 2;
  const found = (o) => S.detect(big, { mask: S.seaMask(big, { minBlocks: 50, ...o }) }).targets;
  ok(found({}).length === 1 && found({ isle: 0 }).length === 0, "a ship 380 m by 200 m is one target; with the old mask it was cut out as land");
  ok(found({ extraLand: (la, lo) => { const [c, q] = big.toPixel(la, lo); return c >= 225 && c < 245 && q >= 195 && q < 225; } }).length === 0, "the same bright patch on map land is still land");
  for (let y = 100; y < 160; y++) for (let x = 230; x < 290; x++) big.data[y * big.w + x] = 2;
  ok(found({}).length === 1, "a bright patch larger than ISLE_BLOCKS stays land");
}

// GRD pictures: calibration table and placing on the map
{
  const vec = (l, k) => `<calibrationVector><line>${l}</line><pixel count="3">0 40 80</pixel><sigmaNought count="3">${k} ${k + 40} ${k + 80}</sigmaNought><gamma count="3">${k * 2} ${k * 2 + 40} ${k * 2 + 80}</gamma></calibrationVector>`;
  const cal = parseCal("<x>" + vec(0, 100) + vec(100, 200) + "</x>");
  ok(cal.length === 2 && lutAt(cal, 0, 20) === 220 && lutAt(cal, 50, 0) === 300 && lutAt(cal, 500, 999) === 480, "calibration table: read, interpolated along and across, held at its ends");
  const ties = [];
  for (let l = 0; l <= 16000; l += 2000) for (let p = 0; p <= 25000; p += 1250) ties.push(p, l, 0, 24 + p * 1.7e-4 + l * 3e-5 + p * p * 1e-11, 60.4 - l * 8.8e-5 + p * 1.5e-5, 0);
  const g = tieGrid(ties, utmOf([24, 59, 27, 61])), q = tieToUtm(g, 7321.5, 9876.5), back = utmToTie(g, q[0], q[1]);
  ok(utmOf([24, 59, 27, 61]) === 32635 && Math.abs(back[0] - 7321.5) < 0.05 && Math.abs(back[1] - 9876.5) < 0.05, "picture to map and back lands on the same pixel");
  const w = toUtm(32635, 60.4 - 9876.5 * 8.8e-5 + 7321.5 * 1.5e-5, 24 + 7321.5 * 1.7e-4 + 9876.5 * 3e-5 + 7321.5 ** 2 * 1e-11);
  ok(Math.hypot(w[0] - q[0], w[1] - q[1]) < 2, "between tie points the place is right to 2 m");
}
ok(S.AOIS.every((a) => Number.isFinite(a[4]) && Math.abs(a[4]) < 110), "every area has its sea height (places GRD pictures)");

// map land grid (s1land-v1): dark desert next to Hormuz is land, open strait is sea; a land block is never sea
const L = S.landGrid(JSON.parse(readFileSync("tools/s1_land.json", "utf8")));
ok(L && L(26.949, 56.995) && !L(26.55, 56.55) && L(26.18, 56.25) && !L(0, 0), "land grid: Minab plain and Khasab are land, mid-strait is sea, outside every area is not land");
const mL = S.seaMask(r, { minBlocks: 50, extraLand: (la, lo) => lo > 25.05 });
ok(!mL.some((v, i) => v && r.toLatLon(i % r.w, (i / r.w) | 0)[1] > 25.05 + 0.002), "blocks on map land are never sea");

// tiles and pass plan
for (const a of S.AOIS) ok(S.tiles(a[2]).every((tb) => (tb[2] - tb[0]) * 111.32 * Math.cos((tb[1] * Math.PI) / 180) * (tb[3] - tb[1]) * 110.57 <= S.TILE_KM2 * 1.05), "tiles of " + a[0] + " stay under " + S.TILE_KM2 + " km2");
ok(S.AOIS.every((a) => a[3] === (a[0].startsWith("gof") ? "fintraffic" : "openwaters")), "Gulf of Finland is checked against Fintraffic; Hormuz, Taiwan, Korea against Open Waters (owner's locked account only, 16 Dec)");
const now = Date.parse("2026-12-16T00:00:00Z");
const plan = S.planPasses([{ start: "2026-12-10T04:16:52Z", relOrbit: 109, dir: "descending" }, { start: "2026-12-10T04:17:17Z", relOrbit: 109, dir: "descending" }, { start: "2026-12-01T04:16:52Z", relOrbit: 109, dir: "descending" }], now);
ok(plan.length === 1 && plan[0].t === Date.parse("2026-12-16T04:16:52Z"), "a pass seen 6 days ago is expected again today at the same time, once");

// AIS snapshots kept by the ships-gone-quiet job
const T = Date.parse("2026-12-16T04:17:00Z"), state = { s1plan: { at: T, p: { gof_east: [{ t: T, rel: 109, dir: "descending" }] } } };
const feat = (mmsi, la, lo, seen, src = "digitraffic") => ({ type: "Feature", geometry: { type: "Point", coordinates: [lo, la] }, properties: { kind: "vessel", mmsi, seen, sog: 8, cog: 90, type: 70, source: src } });
s1SnapNow(state, [feat("230000001", 60, 28, "2026-12-16T04:10:00Z"), feat("230000002", 60, 29, "2026-12-16T04:12:00Z", "openwaters")], T - 7 * 60e3, ["240:112"]);
s1SnapNow(state, [feat("230000001", 60, 28.05, "2026-12-16T04:20:00Z"), feat("230000001", 60, 28.04, "2026-12-16T04:19:00Z")], T + 5 * 60e3, []);
s1SnapNow(state, [feat("230000001", 60, 28.2, "2026-12-16T05:20:00Z")], T + 63 * 60e3, []);
const snap = Object.values(state.s1ais)[0];
ok(Object.keys(state.s1ais).length === 1 && snap.v["230000001"].length === 2 && snap.v["230000001"][1][1] === 28.04, "snapshot keeps each ship's report before the pass and its first after it (" + JSON.stringify(snap.v["230000001"]) + ")");
ok(!snap.v["230000002"], "a Fintraffic area keeps only Fintraffic reports from the sweep");
ok(snap.sweeps === 2 && snap.cells.includes("240:112"), "sweeps far from the pass are ignored; covered cells are kept");
ok(S.snapReports(snap).length === 2, "the snapshot gives back the reports for the AIS check");
// Open Waters areas: snapshots only from their own box request, never from the sweep's features
const st2 = { s1plan: { at: T, p: { korea: [{ t: T, rel: 54, dir: "ascending" }] } } };
s1SnapNow(st2, [feat("440000001", 34.5, 129, "2026-12-16T04:12:00Z", "aishub")], T - 5 * 60e3, ["138:516"]);
ok(!Object.keys(st2.s1ais).length, "an Open Waters area keeps nothing when its own request was not made");
s1SnapNow(st2, [], T - 5 * 60e3, [], { korea: { fixes: [{ mmsi: "440000001", la: 34.5, lo: 129, t: T - 6 * 60e3, sog: 8, cog: 90 }], cells: ["138:516"] } });
const k2 = Object.values(st2.s1ais)[0];
ok(k2 && k2.aoi === "korea" && k2.v["440000001"] && k2.cells.includes("138:516"), "an Open Waters area keeps its own box request's reports and covered cells");
// the request asks Open Waters with latitude first (minLat,minLon,maxLat,maxLon), only while a pass is due
{
  const asked = [];
  const fakeFetch = async (u) => { asked.push(u); return { ok: true, json: async () => ({ type: "FeatureCollection", features: [] }) }; };
  const st3 = { s1plan: { at: T, p: { korea: [{ t: T, rel: 54, dir: "ascending" }], taiwan: [{ t: T + 5 * 36e5, rel: 105, dir: "descending" }] } } };
  await s1Snap(st3, [], T, [], fakeFetch, {});
  ok(asked.length === 0, "Open Waters is never asked while it is switched off on the owner's account (OPENWATERS_OWNER false, 20 Dec 2026): " + JSON.stringify(asked));
}

// planted case
const c = readPlanted();
ok(c.ais.every((a) => /^2000\d{5}$/.test(a.mmsi)) && c.ais.length >= 2, "planted piece: stand-in MMSIs only, " + c.ais.length + " ships");
ok(/Copernicus Sentinel/.test(c.src) && /CC BY 4\.0/.test(c.src), "planted piece credits Copernicus Sentinel data and its licence");
const pr = runPlanted(c);
ok(pr.ok && pr.control && pr.flagged && pr.v === PLANTED, "the ship whose report was removed is a dark candidate, and only then: " + JSON.stringify(pr));
// a chain that can no longer fire must show up: with detection made blind (threshold out of reach), the proof fails
const blind = runPlanted({ ...c, opts: { ...c.opts, minDb: 40 } });
ok(!blind.ok && !blind.flagged, "a blind detector fails the planted case");

// locked
ok(lockedLive("live-s1ships", "s1ships.json") && lockedLive("live-s1ships", "s1state.json"), "the job's files are locked live files (owner only)");
const wf = readFileSync(".github/workflows/refresh-s1ships.yml", "utf8");
ok(/seal_owner\.mjs \/tmp\/s1\/out\/s1ships\.json \/tmp\/s1\/out\/s1state\.json/.test(wf) && /--check/.test(wf) && /proof-failed/.test(wf), "the workflow seals both files, checks the seal, and fails on a planted-case miss");

if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
