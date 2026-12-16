// Planes in Sentinel-2 passes, detector rules s2planes-v1 (assets/osap-planes-lib.js). Real 96 x 96 px cut-outs of the four
// 10 m bands (B02, B08, B03, B04; tests/fixtures/satplanes, contains modified Copernicus Sentinel data 2026) with a plane each
// (Dubai sea and city, New York shore, the Channel) must give one find; two town cut-outs that a looser rule set flagged must
// give none. Synthetic scenes check the geometry: speed and line from the band spacing, the 180-degree ambiguity, the
// contrail cue, parallax, still objects and the UTM inverse. Run: node tests/satplanes.test.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const L = createRequire(import.meta.url)("../assets/osap-planes-lib.js");
let fails = 0;
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }

// ---- real cut-outs ----
const IX = JSON.parse(readFileSync("tests/fixtures/satplanes/index.json", "utf8"));
for (const s of IX) {
  const buf = readFileSync(`tests/fixtures/satplanes/${s.name}.u16`), n = s.w * s.h;
  const all = new Uint16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
  const B = [0, 1, 2, 3].map((k) => all.subarray(k * n, (k + 1) * n));
  const r = L.detect({ b02: B[0], b08: B[1], b03: B[2], b04: B[3], w: s.w, h: s.h, off: s.off });
  ok(r.rules === "s2planes-v1" && r.found.length === s.planes, `${s.name} (${s.scene}): ${s.planes} find(s)`, r.found);
  // grey mode (s2planes-g1): the same answers, plus the grey military aircraft v1 misses (Gulf of Mexico, 20 Oct 2026)
  const g = L.detect({ b02: B[0], b08: B[1], b03: B[2], b04: B[3], w: s.w, h: s.h, off: s.off, grey: true });
  ok(g.rules === "s2planes-g1" && g.found.length === s.planesGrey && g.found.every((f) => f.bands === (s.planes ? undefined : 3)), `${s.name}: grey mode ${s.planesGrey} find(s)` + (s.note ? " (" + s.note + ")" : ""), g.found);
  // calibrated rules (s2planes-g2): the same answers as grey mode on every cut-out (town negatives stay empty), each find measured
  const t = L.detect({ b02: B[0], b08: B[1], b03: B[2], b04: B[3], w: s.w, h: s.h, off: s.off, tuned: true });
  ok(t.rules === "s2planes-g2" && t.found.length === s.planesGrey && t.found.every((f) => f.m && f.m.pv.length === 4 && f.m.sum.length === 4 && f.m.area.length === 4 && f.m.bg.length === 4), `${s.name}: calibrated rules ${s.planesGrey} find(s), with measurements`, t.found.map((f) => f.m && f.m.sum));
  for (const f of r.found) {
    const o = L.readOut(f, { trackDeg: 192 });
    ok(f.rms <= 0.6 && o.app >= 40 && o.app <= 480, `${s.name}: fits the band timing and an aircraft's apparent speed`, { rms: f.rms, app: o.app });
  }
}

// ---- where and when a pass saw an aircraft (s2place-v1) ----
ok(L.S2PLACE === "s2place-v1", "placement model is named");
ok(Math.abs(L.s2Time(0, 0, 1) / 1000 - (0.5025 - 6.69)) < 1e-6 && Math.abs(L.s2Time(0, 10000, 1) / 1000 - (0.5025 - 6.69 + 14.43)) < 1e-6, "line time grows 1.443 ms a row on an odd strip");
ok(Math.abs((L.s2Time(0, 5000, 1) - L.s2Time(0, 5000, -1)) / 1000 - 3.11) < 1e-6 && Math.abs(L.s2Time(0, 5000, 0) - (L.s2Time(0, 5000, 1) + L.s2Time(0, 5000, -1)) / 2) < 1e-6, "odd and even strips 3.11 s apart; unknown strip takes the mean");
const sh = L.s2Shift(10000, 10, 90);
ok(Math.abs(sh[0] + 10000 * Math.tan(Math.PI / 18)) < 1e-6 && Math.abs(sh[1]) < 1e-6, "viewing parallax: 10 km up at 10 degrees, satellite to the east: seen 1.76 km west", sh);
ok(L.s2Shift(0, 10, 90)[0] === -0 || L.s2Shift(0, 10, 90)[0] === 0, "on the ground: no shift");

// ---- synthetic scenes ----
function scene(w, h, objs, opts = {}) {
  const B = [0, 1, 2, 3].map(() => new Uint16Array(w * h));
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const b of B) for (let i = 0; i < w * h; i++) b[i] = 1000 + 300 + Math.round((rnd() - 0.5) * 40);   // dark sea, 3 % reflectance
  const put = (b, x, y, v) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = Math.round(x) + dx, Y = Math.round(y) + dy; if (X >= 0 && Y >= 0 && X < w && Y < h) b[Y * w + X] = 1000 + 300 + Math.round(v * (dx || dy ? 0.45 : 1)); } };
  for (const o of objs) {
    if (o.still) { for (const b of B) put(b, o.x, o.y, o.v); continue; }
    if (o.trail) for (let t = 6; t < 70; t++) for (const b of B) { const X = Math.round(o.x - o.trail[0] * t), Y = Math.round(o.y - o.trail[1] * t); if (X >= 0 && Y >= 0 && X < w && Y < h) b[Y * w + X] = 1000 + 300 + 500; }
    // band m sees the object at x0 + v * t_m (o.rev: the reversed detector strip, red first)
    for (let m = 0; m < 4; m++) { const t = o.rev ? L.DT[3] - L.DT[m] : L.DT[m]; put(B[m], o.x + o.vx * t, o.y + o.vy * t, o.v); }
  }
  return { b02: B[0], b08: B[1], b03: B[2], b04: B[3], w, h, off: 1000 };
}
// 250 m/s due east (25 px/s), normal order; plus a still bright roof and a second plane going south
let r = L.detect(scene(200, 200, [{ x: 40, y: 50, vx: 25, vy: 0, v: 3000 }, { still: true, x: 150, y: 150, v: 3000 }, { x: 120, y: 60, vx: 0, vy: 18, v: 2500 }]));
ok(r.found.length === 2, "two moving planes found, the still roof not", r.found);
const east = r.found.find((f) => Math.abs(f.d[1]) < 1), south = r.found.find((f) => Math.abs(f.d[0]) < 1);
ok(east && Math.abs(east.d[0] - 25 * 1.005) < 0.8, "blue-to-red displacement = speed x 1.005 s", east);
const oE = L.readOut(east, { trackDeg: 192 });
ok(Math.abs(oE.app - 250) < 10 && oE.line === 90, "apparent speed 250 m/s, line 090", { app: oE.app, line: oE.line });
ok(oE.readings[0].hdg === 90 && oE.readings[1].hdg === 270, "both readings given: 090 or 270", oE.readings);
ok(oE.pick === -1, "no contrail and both speeds possible: which way is left open", oE.pick);
ok(oE.readings[0].lo <= 250 && oE.readings[0].hi >= 250, "the height range includes the true speed", oE.readings[0]);
const oS = L.readOut(south, { trackDeg: 192 });
ok(oS.line === 180, "line 180 for the plane going south (image y grows southwards)", oS.line);
// reversed strip: same plane, same line, the displacement points the other way
r = L.detect(scene(200, 200, [{ x: 80, y: 50, vx: 25, vy: 0, v: 3000, rev: true }]));
ok(r.found.length === 1 && r.found[0].d[0] < -20, "reversed detector strip: found, displacement reversed", r.found);
// contrail behind a plane flying east on a reversed strip: the trail sits on the +d side, so the reversed reading (east) is picked
r = L.detect(scene(220, 120, [{ x: 140, y: 60, vx: 25, vy: 0, v: 3000, rev: true, trail: [1, 0] }]));
const oc = r.found[0] && L.readOut(r.found[0], { trackDeg: 192 });
ok(r.found.length === 1 && r.found[0].contrail === 1 && oc.pick === 1 && oc.readings[1].hdg === 90 && oc.why === "contrail", "contrail behind it settles the heading (090)", r.found[0] && { c: r.found[0].contrail, oc });
// too slow to be told from a still object (2 px in 1 s) and too fast (60 px): not reported
r = L.detect(scene(240, 120, [{ x: 40, y: 60, vx: 2, vy: 0, v: 3000 }, { x: 120, y: 60, vx: 60, vy: 0, v: 3000 }]));
ok(r.found.length === 0, "under 4 px or over 48 px blue-to-red: not reported", r.found);
// images of very different brightness (a bright and a faint thing that happen to line up): not one object
const sc = scene(200, 120, [{ x: 40, y: 60, vx: 25, vy: 0, v: 3000 }]);
for (let i = 0; i < sc.b04.length; i++) if (sc.b04[i] > 2000) sc.b04[i] = 1000 + 300 + Math.round((sc.b04[i] - 1300) / 6);
ok(L.detect(sc).found.length === 0, "the red image 6 times fainter than the blue: not one object");

// ---- read-out: parallax and the speed cue ----
// 600 m/s apparent along the line: one reading is impossible at any height, the other possible once parallax is taken off
const fast = { d: [0, -60.3], contrail: 0 };     // north, 60 px in 1.005 s
const of = L.readOut(fast, { trackDeg: 180 });   // satellite going south: parallax makes high things seem to move north
ok(of.readings[0].lo > 330 && of.readings[0].plausible === false, "north reading at 600 m/s is beyond any aircraft at any height", of.readings[0]);
ok(of.readings[1].plausible === false, "south reading also implausible at 600 m/s", of.readings[1]);
const mid = L.readOut({ d: [0, -36], contrail: 0 }, { trackDeg: 180 });    // 358 m/s apparent, northward
ok(mid.readings[0].lo < mid.readings[0].hi && Math.abs(mid.readings[0].lo - (358 - 12 * L.K_PARALLAX)) < 2, "northward reading: 0-12 km of height takes up to 114 m/s off", mid.readings[0]);
ok(mid.readings[1].plausible === false && mid.pick === 0 && mid.why === "speed", "southward reading would be 358-472 m/s: the speed cue picks north", mid);
ok(Math.abs(L.K_PARALLAX - 9.466) < 0.01, "parallax 7.44 km/s / 786 km = 9.47 m/s per km of height");
// grid convergence turns the reading
ok(L.readOut({ d: [25, 0], contrail: 0 }, { conv: 2 }).line === 92, "grid convergence added to the line (090 + 2)");

// ---- which way: the detector strip (direction rules s2dir-v1) ----
// Real: aircraft matched to their own ADS-B tracks on 13 Dec 2026 (tiles 50QQM, 50QNK); parity = which reading the ADS-B track
// agreed with (+1: the camera-order reading, -1: reversed). The tile's viewing-angle grid must name a strip of that parity.
ok(L.DIR_RULES === "s2dir-v1", "direction rules s2dir-v1");
const SC = JSON.parse(readFileSync("tests/fixtures/satplanes/strips.json", "utf8")), GG = {};
for (const c of SC) {
  GG[c.tile] = GG[c.tile] || L.detGrid(readFileSync(`tests/fixtures/satplanes/gm_${c.tile}.xml`, "utf8"));
  const st = L.detStrips(GG[c.tile], c.E, c.N);
  ok(st && st.parity === c.parity, `${c.call} (${c.tile}): strip ${st && st.det} gives the reading its ADS-B track took`, st);
}
ok(GG["S2B_50QQM_20261213_0_L2A"].ulx === 699960 && Object.keys(GG["S2B_50QQM_20261213_0_L2A"].g[1]).length >= 3, "grid parsed: tile corner and several strips");
ok(L.detGrid("<xml/>") === null && L.detStrips(null, 0, 0) === null, "no grid: no answer, nothing thrown");
// a point between two strips' grids (both have angles round it) is an overlap: no answer from the grid
const G0 = GG["S2B_50QQM_20261213_0_L2A"]; let ov = null;
for (let E = G0.ulx; E < G0.ulx + 109800 && !ov; E += 1000) { const st = L.detStrips(G0, E, G0.uly - 50000); if (st && !st.parity && st.cand.length === 2) ov = st; }
ok(ov && ov.cand[1] - ov.cand[0] === 1, "overlap of two neighbouring strips found and left open", ov);
// the strip outranks the other cues, and a clash is reported
const rs = L.readOut({ d: [25, 0], contrail: 0 }, { trackDeg: 192, parity: -1 });
ok(rs.pick === 1 && rs.why === "strip" && rs.readings[1].hdg > 200, "even strip: the reversed reading (westward)", rs);
const rc = L.readOut({ d: [25, 0], contrail: 1 }, { trackDeg: 192, parity: 1 });
ok(rc.pick === 0 && rc.why === "strip" && rc.clash === "contrail", "odd strip with a contrail saying otherwise: strip kept, clash shown", rc);
ok(L.readOut({ d: [25, 0], contrail: 1 }, { trackDeg: 192 }).why === "contrail", "no strip: the contrail still decides");
// cloud parallax: synthetic cloud texture 3 km up shifts ~3 px between blue and red along the track; odd strip = red up-track
function clouds(w, h, sx, sy) {
  const b = new Uint16Array(w * h), r = new Uint16Array(w * h); let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const T = new Float32Array(w * h); for (let i = 0; i < 400; i++) { const cx = rnd() * w, cy = rnd() * h, rr = 3 + rnd() * 10; for (let y = Math.max(0, cy - rr | 0); y < Math.min(h, cy + rr + 1); y++) for (let x = Math.max(0, cx - rr | 0); x < Math.min(w, cx + rr + 1); x++) if ((x - cx) ** 2 + (y - cy) ** 2 < rr * rr) T[y * w + x] += 0.25 + rnd() * 0.2; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, v = T[i]; b[i] = 1000 + 300 + Math.round(v * 6000); const X = x - sx, Y = y - sy; r[i] = 1000 + 300 + (X >= 0 && Y >= 0 && X < w && Y < h ? Math.round(T[Y * w + X] * 6000) : 0); }
  return { b, r };
}
// track due south (180): up-track = north = -y. Odd strip: red sits 3 px north of blue.
let cl = clouds(400, 400, 0, -3), cs = L.cloudStrip(cl.b, cl.r, 400, 400, 200, 200, { trackDeg: 180, off: 1000 });
ok(cs.s === 1, "cloud tops: red 3 px up-track of blue = odd strip", cs);
cl = clouds(400, 400, 0, 3); cs = L.cloudStrip(cl.b, cl.r, 400, 400, 200, 200, { trackDeg: 180, off: 1000 });
ok(cs.s === -1, "cloud tops: red 3 px down-track = even strip", cs);
cl = clouds(400, 400, 3, 0); cs = L.cloudStrip(cl.b, cl.r, 400, 400, 200, 200, { trackDeg: 180, off: 1000 });
ok(cs.s === 0, "a shift across the track only (wind, not height): no answer", cs);
const dark = new Uint16Array(400 * 400).fill(1300);
ok(L.cloudStrip(dark, dark, 400, 400, 200, 200, { off: 1000 }).s === 0, "no cloud: no answer");

// ---- geometry helpers ----
const near = (a, b, e) => Math.abs(a[0] - b[0]) < e && Math.abs(a[1] - b[1]) < e;
// against PROJ (pyproj 3, EPSG 32640, 32631, 32747)
ok(near(L.utmInv(313600, 2832690, 40, false), [25.59997781120509, 55.143893157806275], 1e-7), "UTM 40N inverse matches PROJ");
ok(near(L.utmInv(351700, 5668610, 31, false), [51.149701510808, 0.8796162001158435], 1e-7), "UTM 31N inverse matches PROJ");
ok(near(L.utmInv(500000, 1000000, 47, true), [-81.06088097499796, 99.0], 1e-7), "UTM 47S inverse matches PROJ");
ok(Math.abs(L.trackAt(0) - 192) < 1 && L.trackAt(60) > L.trackAt(0) && L.trackAt(-60) > L.trackAt(0), "Sentinel-2 daytime ground track about 192 at the equator, more westerly toward the poles", [L.trackAt(0), L.trackAt(60)]);

// ---- Landsat 8 and 9, rules l89planes-v1 ----
// Real 48 x 48 px cut-outs of the seven 30 m bands of LC08_L2SP_162042_20261125_02_T1 (tests/fixtures/satplanes-landsat, Landsat
// data courtesy of the U.S. Geological Survey): five airliners whose ADS-B tracks put them there at the pass must give one find
// each, and five compact objects bright in every band (ships, platforms, surf) none.
const LS = L.landsat;
ok(LS.RULES === "l89planes-v1" && LS.BANDS.join() === "blue,coastal,nir08,red,green,swir22,swir16" && LS.FR.length === 7, "Landsat rule set and camera band order");
const LIX = JSON.parse(readFileSync("tests/fixtures/satplanes-landsat/index.json", "utf8"));
function lcut(s) {
  const buf = readFileSync(`tests/fixtures/satplanes-landsat/${s.name}.u16`), n = s.w * s.h, all = new Uint16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length)), o = { w: s.w, h: s.h };
  LS.BANDS.forEach((b, k) => { o[b] = all.subarray(k * n, (k + 1) * n); }); return o;
}
for (const s of LIX) {
  const r = LS.detect(lcut(s));
  ok(r.rules === "l89planes-v1" && r.found.length === s.planes, `Landsat ${s.name} (${s.note}): ${s.planes} find(s)`, r.found);
}
// the A380 (FL380, 455 kt, track 296): with ADS-B's height, one reading's heading must be its track within 15 degrees and its speed range must hold 234 m/s
{
  const f = LS.detect(lcut(LIX.find((s) => s.name === "gulf-a380"))).found[0], o = LS.readOut(f, { trackDeg: LS.trackAt(26.2) });
  const R = o.readings.find((r) => Math.abs(((r.hdg11 - 296 + 540) % 360) - 180) <= 15);
  ok(!!R && R.lo <= 234 && R.hi >= 234, "A380: a reading at its ADS-B height matches its track and speed", o.readings);
  ok(f.rms <= 0.15 && Math.hypot(f.d[0], f.d[1]) > 7 && Math.hypot(f.d[0], f.d[1]) < 8.5, "A380: seven images on a line, 7-8.5 px blue to SWIR 1", f);
}
// the planted case the app replays before every Landsat search
{
  const P = createRequire(import.meta.url)("../assets/osap-planes-proof.js").landsat, n = P.w * P.h, o = { w: P.w, h: P.h };
  LS.BANDS.forEach((b, k) => { o[b] = P.bands().subarray(k * n, (k + 1) * n); });
  ok(LS.detect(o).found.length === 1, "planted case (assets/osap-planes-proof.js, 25 Nov 2026 A380) gives one find");
  const flat = { w: P.w, h: P.h }; LS.BANDS.forEach((b) => { flat[b] = new Uint16Array(n).fill(9000); });
  ok(LS.detect(flat).found.length === 0, "an empty picture gives none (what the app refuses on)");
}
// synthetic: one 30 m object at speed v moving through the seven bands; still object; too slow
function lscene(w, h, objs) {
  const B = LS.BANDS.map(() => new Uint16Array(w * h)); let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const dn = (r) => Math.round((r + 0.2) / 2.75e-5);
  for (const b of B) for (let i = 0; i < w * h; i++) b[i] = dn(0.02 + (rnd() - 0.5) * 0.004);
  const put = (b, x, y, v) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = Math.round(x) + dx, Y = Math.round(y) + dy; if (X >= 0 && Y >= 0 && X < w && Y < h) b[Y * w + X] = dn(0.02 + v * (dx || dy ? 0.3 : 1)); } };
  for (const o of objs) for (let m = 0; m < 7; m++) { const t = o.still ? 0 : LS.FR[m] * LS.DT; put(B[m], o.x + o.vx * t, o.y + o.vy * t, o.v); }
  const o = { w, h }; LS.BANDS.forEach((b, k) => { o[b] = B[k]; }); return o;
}
let lr = LS.detect(lscene(160, 160, [{ x: 40, y: 50, vx: 10, vy: 0, v: 0.2 }, { still: true, x: 120, y: 120, v: 0.25 }, { x: 100, y: 40, vx: 1, vy: 0, v: 0.2 }]));
ok(lr.found.length === 1 && Math.abs(lr.found[0].d[0] - 10 * LS.DT) < 0.5, "synthetic: the 300 m/s object found (8.1 px), the still one and the 30 m/s one not", lr.found);
ok(LS.readOut(lr.found[0]).app === 300 && LS.readOut(lr.found[0]).line === 90, "apparent speed 300 m/s, line 090", LS.readOut(lr.found[0]));
ok(Math.abs(LS.K - 10.645) < 0.01 && Math.abs(LS.trackAt(0) - 192) < 1.5, "Landsat parallax 7.505 km/s / 705 km, track about 192 at the equator", [LS.K, LS.trackAt(0)]);
// Sentinel-2 results are unchanged by the shared helpers taking options
ok(L.RULES === "s2planes-v1" && L.readOut({ d: [25, 0], contrail: 0 }).app === Math.round(25 * 10 / 1.005), "Sentinel-2 read-out unchanged");

console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
