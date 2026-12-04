// Possible radar emitters from Sentinel-1 RFI flags (tools/rfi_lib.mjs, rules rfi-v1). Run from the repo root: node tests/rfi.test.mjs
// Fixtures: a real RFI annotation (S1C pass over Cambodia, 27 Nov 2026) and its STAC item with tie points from the GeoTIFF.
import fs from "node:fs";
import { EW, MODES, CONF, CONF_HIGH, confidence, ACT, BACK_GAP_LOOKS, holes, activity, RULES, FIX, SOURCE, SWATH, AZ_KM, BURST_MS, parseRfi, sceneRecord, mapper, sampleQuad, eachCell, findSites, prune, km, hull, cellOf, cellKey, newSites, burstLines, fixSite, fixSites, LINE_KEEP_D, compactLines, expandLines, pruneLines } from "../tools/rfi_lib.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const xml = fs.readFileSync("tests/fixtures/rfi/rfi-iw-vv-S1C-20261127T111902.xml", "utf8");
const item = JSON.parse(fs.readFileSync("tests/fixtures/rfi/item-S1C-20261127T111902.json", "utf8"));

ok(RULES === "rfi-v1" && SOURCE.nc === false && /Copernicus/.test(SOURCE.credit) && !/key/i.test(SOURCE.token.replace(/token/g, "")), "rules rfi-v1; Copernicus credit; anonymous token endpoint");
// parsing
const p = parseRfi(xml);
ok(p && p.n.length === 20 && p.mit === "TimeFrequency", "real annotation: 20 listen-only packets, mitigation TimeFrequency");
ok(p.n.filter((x) => x[2]).length === 2 && p.n.filter((x) => x[2]).every((x) => x[0] === 0), "2 flagged packets, both in IW1 (as the Ream check found)");
ok(Math.round(p.stop - p.start) === 29272 && p.n[0][1] === 572, "times are relative to the scene start (ms)");
ok(p.b.length === 33 && p.b.every((x) => x[0] >= 0 && x[0] < 3 && x[2] >= 0 && x[2] <= 100) && p.b[0][2] === 13.7, "33 burst reports kept: sub-swath, time, affected lines %");
ok(parseRfi(xml.replace(/<timeDomainRfiReport>\s*<percentageAffectedLines>[^<]*/, "<timeDomainRfiReport><percentageAffectedLines>x")).b.length === 32, "a burst with an unreadable share is skipped");
ok(parseRfi("<html>nope</html>") === null && parseRfi(null) === null && parseRfi("<rfi>" + " ".repeat(2e6 + 1)) === null, "not an annotation, or too large: null");
ok(parseRfi(xml.replace(/<rfiDetected>true<\/rfiDetected>/, "<rfiDetected>maybe</rfiDetected>")).n.length === 19, "a packet with an unreadable flag is skipped, not counted as clean");
// scene record and geometry
const rec = sceneRecord(item, p);
ok(rec && rec.sat === "S1C" && rec.dir === "A" && rec.rel === 99 && rec.d === 29272 && rec.path.endsWith("_007A") && rec.n.length === 20 && rec.n[0][2] > 0, "compact record: " + JSON.stringify({ ...rec, n: rec.n.length, c: 4 }));
ok(rec.b.length === 33 && rec.b[0][2] === 137 && Number.isInteger(rec.b[0][1]), "record keeps bursts as [sw, deciseconds, 0.1 %]");
ok(sceneRecord({ ...item, geometry: { type: "MultiPolygon", coordinates: [] } }, p) === null, "a split footprint is skipped");
const M = mapper(rec.c);
let worst = 0;
for (const [l, s, lo, la] of item.tiepoints_line_sample_lon_lat) {
  const q = M.at(l / (item.lines - 1), s / (item.samples - 1));
  worst = Math.max(worst, km(la, lo, q[1], q[0]));
}
ok(worst < 1.5, "footprint corners place points within 1.5 km of the product's own tie points (worst " + worst.toFixed(2) + " km)");
ok(M.azKm > 150 && M.azKm < 260, "scene length along track " + Math.round(M.azKm) + " km");
// ew-v1: an Extra Wide swath scene (S1D, 4 Dec 2026) reads the same way, its five sub-swaths kept as 3-7
{
  const ex = fs.readFileSync("tests/fixtures/rfi/rfi-ew-hh-S1D-20261204T105224.xml", "utf8"), ei = JSON.parse(fs.readFileSync("tests/fixtures/rfi/item-S1D-EW-20261204T105224.json", "utf8"));
  const ep = parseRfi(ex), er = sceneRecord(ei, ep), sws = new Set(ep.n.map((x) => x[0]));
  ok(EW === "ew-v1" && MODES.join() === "IW,EW", "ew-v1: IW and EW scenes are read");
  ok(ep && ep.n.length === 59 && [3, 4, 5, 6, 7].every((k) => sws.has(k)) && ep.n.every((x) => x[0] >= 3), "EW annotation: 59 listen-only packets on EW1-EW5 (kept as 3-7)");
  ok(ep.mit === "None" && ep.b.length === 0, "this EW product ran no mitigation, so its burst reports carry no affected-lines share: it adds flags, not crossing lines");
  ok(er && er.path.includes("/EW/") && /_EW_GRDM_/.test(er.path) && er.sat === "S1D", "EW record keeps its product path");
  const eq = sampleQuad(er, [5, 50, 1, 1]), em = mapper(er.c), wide = km(em.at(0.5, 0)[1], em.at(0.5, 0)[0], em.at(0.5, 1)[1], em.at(0.5, 1)[0]);
  const ac = km(eq[0][1], eq[0][0], eq[1][1], eq[1][0]);
  ok(wide > 350 && wide < 450 && ac > 60 && ac < 100, "EW scene about " + Math.round(wide) + " km wide; EW3 quad about " + Math.round(ac) + " km across");
  ok(Object.keys(SWATH).length === 8 && ["EW1", "EW2", "EW3", "EW4", "EW5"].every((k, i, A) => SWATH[k][1] > SWATH[k][0] && (!i || SWATH[k][0] < SWATH[A[i - 1]][1])), "EW sub-swaths cover the range, each overlapping the one before");
  // a standout EW burst gives a line on its own sub-swath
  const bs = [];
  for (let k = 0; k < 9; k++) bs.push([5, k * 28, k === 4 ? 400 : 20]);
  const L = burstLines([{ ...er, id: "ewL", b: bs }]);
  ok(L.length === 1 && L[0].sw === 5 && L[0].half > 30 && L[0].half < 55, "a standout EW3 burst gives one line, half width " + (L[0] ? Math.round(L[0].half) : "-") + " km");
}
const q = sampleQuad(rec, rec.n[0]);
ok(q && q.length === 4, "a packet gives a ground quad");
const side = km(q[0][1], q[0][0], q[3][1], q[3][0]), across = km(q[0][1], q[0][0], q[1][1], q[1][0]);
ok(Math.abs(side - Math.min(2 * AZ_KM, AZ_KM + (rec.n[0][1] * 100 / rec.d + 0.05) * M.azKm)) < 3 && across > 70 && across < 100, "quad: about " + Math.round(side) + " km along track, " + Math.round(across) + " km across (IW1)");
ok(sampleQuad(rec, [1, 99999, 1, 1]) === null && sampleQuad(rec, [8, 10, 1, 1]) === null, "a packet outside the scene or on an unknown sub-swath is dropped");
let nc = 0; eachCell(q, () => nc++);
ok(nc >= 8 && nc <= 40, "quad covers " + nc + " 0.1-degree cells");
ok(SWATH.IW1[1] > SWATH.IW2[0] && SWATH.IW2[1] > SWATH.IW3[0], "sub-swaths overlap a little, no gap");
ok(hull([[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0.5]]).length === 4, "hull drops inner points");

// synthetic passes over one emitter at 10.5N 103.6E
const NOW = Date.parse("2026-11-30T12:00:00Z"), DAY = 864e5, E = [103.6, 10.5];
// axis-aligned footprint: near edge at lon w, far edge at lon w + 2.3, lines from lat 9 to 11 (ascending) or 11 to 9 (descending)
function scene(t, dir, rel, w, flagAt) {
  const s0 = dir === "A" ? 9 : 11, s1 = dir === "A" ? 11 : 9, f = dir === "A" ? 1 : -1;
  const c = [[w, s1], [w, s0], [w + 2.3 * f, s0], [w + 2.3 * f, s1]];
  const v = Math.abs(E[0] - w) / 2.3, sw = v < 0.335 ? 0 : v < 0.69 ? 1 : 2, u = (E[1] - s0) / (s1 - s0);
  const n = [];
  for (let k = 0; k < 3; k++) for (let ds = 5; ds < 300; ds += 55) n.push([k, ds, 0]);
  n.push([sw, Math.round(u * 300), flagAt ? 50 : 0]); // the packet whose beam was over the emitter
  return { id: "S" + t + dir + rel, path: "", t: new Date(t).toISOString().slice(0, 19) + "Z", d: 30000, sat: "S1C", dir, rel, c, n };
}
const scenes = [];
for (let i = 0; i < 6; i++) scenes.push(scene(NOW - (5 + i * 12) * DAY, "A", 99, 102.5, true)); // asc, emitter in IW2
for (let i = 0; i < 5; i++) scenes.push(scene(NOW - (8 + i * 12) * DAY, "D", 91, 104.4, true)); // desc, emitter in IW1
let sites = findSites(scenes, NOW);
const s = sites[0];
ok(sites.length === 1 && s.hits === 11 && s.looks === 11 && s.days === 11 && s.geo === 2 && s.st === "recurring", "11 flagged passes from 2 orbits: one recurring site " + JSON.stringify({ ...s, passes: s && s.passes.length, area: s && s.area.length }));
ok(s && km(s.la, s.lo, E[1], E[0]) < 20, "crossing strips put it " + (s && km(s.la, s.lo, E[1], E[0]).toFixed(1)) + " km from the emitter");
ok(s && s.passes.length === 4 && s.passes[0].t > s.passes[1].t && s.passes[0].sw && s.passes[0].id, "newest 4 passes, newest first, with scene id and sub-swath");
ok(s && s.recent[0] + s.base[0] === 11 && s.first < s.last, "recent and baseline counts add up");
const one = findSites(scenes.filter((x) => x.dir === "A"), NOW)[0];
ok(one && one.geo === 1 && one.r > s.r && Math.abs(one.lo - E[0]) < 0.6 && Math.abs(one.la - E[1]) < 0.2 && one.area.length >= 4, "one orbit only: the site is the whole strip across IW2 (r " + (one && one.r) + " km vs " + (s && s.r) + " km)");
// a single flag, or flags on too few days, or too rare among looks: nothing
ok(findSites([scene(NOW - DAY, "A", 99, 102.5, true)], NOW).length === 0, "a single flag is never a site");
const rare = [];
for (let i = 0; i < 3; i++) rare.push(scene(NOW - (2 + i * 12) * DAY, "A", 99, 102.5, true));
for (let i = 0; i < 12; i++) rare.push(scene(NOW - (3 + i * 6) * DAY, "D", 91, 104.4, false));
ok(findSites(rare, NOW).length === 0, "3 flags among 15 looks (under 35%): not a site");
const sameDay = [0, 1, 2].map((h) => ({ ...scene(NOW - DAY, "A", 99, 102.5, true), id: "x" + h, sat: ["S1A", "S1C", "S1D"][h] }));
ok(findSites(sameDay, NOW).length === 0, "3 flags on one day: not a site (needs 3 days)");
const slices = [0, 1, 2, 3].map((i) => ({ ...scene(NOW - (3 + i * 12) * DAY, "A", 99, 102.5, true) }));
const dup = slices.concat(slices.map((x) => ({ ...x, id: x.id + "b" })));
ok(findSites(dup, NOW)[0].hits === 4, "two slices of the same pass count once");
// new and quiet
const newer = [];
for (let i = 0; i < 4; i++) newer.push(scene(NOW - (2 + i * 6) * DAY, "A", 99, 102.5, true));
for (let i = 0; i < 5; i++) newer.push(scene(NOW - (40 + i * 9) * DAY, "A", 99, 102.5, false));
const nw = findSites(newer, NOW)[0];
ok(nw.st === "new", "flagged 4 times in 30 days, never in 5 earlier looks: new");
ok(nw.since && nw.since.t === new Date(NOW - 8 * DAY).toISOString().slice(0, 19) + "Z" && nw.since.id === "S" + (NOW - 8 * DAY) + "A99", "new: since = the 3rd flagged pass on its 3rd day (8 days ago), with its scene id");
ok(findSites(newer.concat([scene(NOW - 1 * DAY, "A", 99, 102.5, true)]), NOW)[0].since.t === nw.since.t, "since does not move when a newer flagged pass arrives (one alert per site)");
ok(findSites(scenes, NOW)[0].since === undefined, "a recurring site has no since");
const nf = newSites({ rules: RULES, built: "x", src: SOURCE, sites: [nw, findSites(scenes, NOW)[0], { ...nw, since: undefined }] });
ok(nf.schema === "osap-rfi-new/1" && nf.sites.length === 1 && nf.sites[0].id === nw.id && !nf.sites[0].area && !nf.sites[0].passes && /Copernicus/.test(nf.credit), "rfi-new.json: new sites with a since only, compact");
const quiet = [];
for (let i = 0; i < 4; i++) quiet.push(scene(NOW - (40 + i * 9) * DAY, "A", 99, 102.5, true));
for (let i = 0; i < 4; i++) quiet.push(scene(NOW - (2 + i * 6) * DAY, "A", 99, 102.5, false));
const qs = findSites(quiet, NOW)[0];
ok(qs && qs.st === "quiet" && qs.recent[0] === 0 && qs.recent[1] === 4, "flagged before, not in 4 recent looks: quiet");
ok(findSites(scenes, NOW + 200 * DAY).length === 0, "passes older than 90 days are not counted");
ok(prune(scenes.concat(scenes), NOW).length === 11 && prune(scenes, NOW + 200 * DAY).length === 0, "prune: unique, inside the window");
// antimeridian: a footprint across 180 degrees
const am = { id: "am", path: "", t: new Date(NOW - DAY).toISOString().slice(0, 19) + "Z", d: 30000, sat: "S1A", dir: "A", rel: 1, c: [[179, 1], [179, -1], [-178.7, -1], [-178.7, 1]], n: [[1, 150, 9]] };
let keys = []; eachCell(sampleQuad(am, am.n[0]), (k) => keys.push(k));
const [ax] = cellOf(-179.5, 0), [bx] = cellOf(179.95, 0);
ok(keys.length >= 8 && keys.some((k) => k.startsWith(ax + ":")) && keys.some((k) => k.startsWith(bx + ":")) && keys.every((k) => +k.split(":")[0] >= 0 && +k.split(":")[0] < 3600), "a quad across 180 degrees lands on cells on both sides");

// fix-v1: synthetic passes on tracks tilted as Sentinel-1's are (about 12 degrees off north at this latitude, rising passes
// heading north-north-west and looking east, falling ones south-south-west and looking west), whose burst reports stand out
// where the emitter is: the burst over it 25 % of lines affected, its neighbours 8 %, the rest 3 %
function bscene(t, dir, rel, v, u, peak) {
  const h = ((dir === "A" ? -12 : 192) * Math.PI) / 180, kx = 111.32 * Math.cos((E[1] * Math.PI) / 180), W = 250, Lk = 220;
  const at = (al, cr) => [E[0] + (al * Math.sin(h) + cr * Math.cos(h)) / kx, E[1] + (al * Math.cos(h) - cr * Math.sin(h)) / 110.57];
  const first = -u * Lk, last = (1 - u) * Lk, near = -v * W, far = (1 - v) * W;
  const c = [at(last, near), at(first, near), at(first, far), at(last, far)].map((p) => [Math.round(p[0] * 1e4) / 1e4, Math.round(p[1] * 1e4) / 1e4]);
  const sw = v < 0.335 ? 0 : v < 0.69 ? 1 : 2, step = BURST_MS / 100, b0 = u * 300 - step / 2, n = [], b = [];
  for (let k = 0; k < 3; k++) for (let ds = 5; ds < 300; ds += 55) n.push([k, ds, 0]);
  n.push([sw, Math.round(u * 300), 50]);
  for (let k = 0; k < 3; k++) for (let ds = b0 - 20 * step; ds < 330; ds += step) {
    if (ds < -10) continue;
    const off = Math.round((ds - b0) / step);
    b.push([k, Math.round(ds), peak && k === sw ? (off === 0 ? 250 : Math.abs(off) === 1 ? 80 : 30) : 30]);
  }
  return { id: "B" + t + dir + rel, path: "", t: new Date(t).toISOString().slice(0, 19) + "Z", d: 30000, sat: "S1C", dir, rel, c, n, b };
}
const bs = [];
for (let i = 0; i < 6; i++) bs.push(bscene(NOW - (5 + i * 12) * DAY, "A", 99, 0.48, 0.55, true)); // emitter in IW2
for (let i = 0; i < 5; i++) bs.push(bscene(NOW - (8 + i * 12) * DAY, "D", 91, 0.2, 0.4, true)); // IW1
for (let i = 0; i < 4; i++) bs.push(bscene(NOW - (3 + i * 12) * DAY, "A", 12, 0.8, 0.3, true)); // IW3
const lines = burstLines(bs);
ok(FIX === "fix-v2" && lines.length === 15 && lines.every((l) => km(l.la, l.lo, E[1], E[0]) < 60), "one standout burst per pass (15 passes): " + lines.length + " lines");
const fsite = findSites(bs, NOW)[0], fx = fixSite(fsite, lines);
ok(fx && km(fx.la, fx.lo, E[1], E[0]) < 6 && fx.n === 15 && fx.g === 3, "lines from 3 orbits cross " + (fx && km(fx.la, fx.lo, E[1], E[0]).toFixed(1)) + " km from the emitter (strip crossing: " + km(fsite.la, fsite.lo, E[1], E[0]).toFixed(1) + " km)");
ok(fx && fx.a >= km(fx.la, fx.lo, E[1], E[0]) && fx.a <= 40, "its ellipse (" + (fx && fx.a + " x " + fx.b) + " km) reaches the emitter");
ok(fx && fx.a >= 4 && fx.b >= 4 && fx.a >= fx.b && fx.az >= 0 && fx.az < 180 && fx.lines.length === 3 && fx.lines.every((q) => q.length === 4 && q.every(isFinite)), "95 % ellipse (" + (fx && fx.a + " x " + fx.b + " km") + ") and one line per look direction for the map");
ok(JSON.stringify(fixSite(fsite, lines)) === JSON.stringify(fx), "same input, same fix and ellipse (fixed bootstrap seed)");
// the same emitter moved south of the equator and west of Greenwich (a negative bootstrap seed crashed the 1 Dec 15:35Z run)
const mv = (la, lo) => [la - 2 * E[1], lo - E[0] - 70];
const sw_ = { ...fsite, la: mv(fsite.la, fsite.lo)[0], lo: mv(fsite.la, fsite.lo)[1], area: fsite.area.map((q) => [mv(q[1], q[0])[1], mv(q[1], q[0])[0]]) };
const swl = lines.map((l) => ({ ...l, la: mv(l.la, l.lo)[0], lo: mv(l.la, l.lo)[1] }));
let swx = null, swErr = "";
try { swx = fixSite(sw_, swl); } catch (e) { swErr = e.message; }
ok(!swErr && swx && km(swx.la, swx.lo, ...mv(E[1], E[0])) < 8, "south-west of 0,0: a fix, no crash " + (swErr || (swx && km(swx.la, swx.lo, ...mv(E[1], E[0])).toFixed(1) + " km")));
ok(fixSite(fsite, lines.slice(0, 4)) === null, "fewer than 5 passes: no fix, the strip crossing stays");
ok(fixSite({ ...fsite, la: fsite.la + 1, area: fsite.area.map((q) => [q[0], q[1] + 1]) }, lines) === null, "lines that cross outside the site's flagged area (another transmitter): no fix");
const flat = bs.map((x) => ({ ...x, b: x.b.map((y) => [y[0], y[1], 30]) }));
ok(burstLines(flat).length === 0, "bursts that never stand out give no lines");
const weak = bs.map((x) => ({ ...x, b: x.b.map((y) => [y[0], y[1], y[2] === 250 ? 70 : y[2] === 80 ? 40 : y[2]]) }));
ok(burstLines(weak).length === 0, "a burst only 4 points above its pass is not a line (needs 5)");
const stray = lines.concat([{ ...lines[0], la: E[1] + 0.3, pk: "stray1" }, { ...lines[1], la: E[1] - 0.3, pk: "stray2" }]);
const fx2 = fixSite(fsite, stray);
ok(fx2 && km(fx2.la, fx2.lo, E[1], E[0]) < 6, "two stray lines 33 km off are outvoted (" + (fx2 && km(fx2.la, fx2.lo, E[1], E[0]).toFixed(1)) + " km)");
ok(fixSite(fsite, lines.filter((l) => l.geo === "A99")) === null, "one look direction only: no fix (nothing crosses its lines)");
const two = fixSite(fsite, lines.filter((l) => l.geo !== "A12"));
ok(!two || two.a >= fx.a, "fewer look directions never give a smaller ellipse (" + (two ? two.a : "none") + " km vs " + fx.a + ")");
const sites2 = findSites(bs, NOW), nl = fixSites(sites2, bs.concat(scenes));
ok(nl.lines === 15 && nl.merged === 0 && sites2[0].fix && sites2[0].fix.la === fx.la, "fixSites adds the fix; scenes without bursts are skipped");
const twin = { ...sites2[0], fix: undefined, id: "twin", hits: sites2[0].hits - 2, la: sites2[0].la + 0.15 }, pair = [sites2[0], twin].map((x) => ({ ...x, fix: undefined }));
const r2 = fixSites(pair, bs);
ok(r2.merged === 1 && pair.length === 1 && pair[0].id === sites2[0].id && pair[0].fix.same === 1, "two sites whose fixes land on the same place become one, the more often flagged");
// fix-v2: lines of older passes kept past the window (lines-v1) vote in the fixes
const rows = compactLines(lines), back = expandLines(rows);
ok(rows.length === 15 && rows.every((r) => r.length === 8) && back.length === 15 && back.every((l, i) => Math.abs(l.la - lines[i].la) < 1e-4 && l.pk === lines[i].pk && l.geo === lines[i].geo), "kept lines round-trip: 8 numbers a row, enough to place");
ok(expandLines([[1, 2], ["x", 1, 2, 3, 4, "p", "g", "t"], null]).length === 0 && expandLines(undefined).length === 0, "broken kept rows are skipped");
const fxK = fixSite(fsite, expandLines(rows));
ok(fxK && km(fxK.la, fxK.lo, fx.la, fx.lo) < 0.5, "a fix from kept lines alone matches the fix from the scenes (" + (fxK && km(fxK.la, fxK.lo, fx.la, fx.lo).toFixed(2)) + " km)");
const s4 = findSites(bs, NOW), only4 = bs.filter((x) => x.dir === "A" && x.rel === 99).slice(0, 4);
const s4a = findSites(bs, NOW), r4a = fixSites(s4a, only4), r4b = fixSites(s4, only4, expandLines(rows.filter((r) => r[6] !== "A99")));
ok(r4a.lines === 4 && !s4a[0].fix && r4b.lines === 13 && s4[0].fix && km(s4[0].fix.la, s4[0].fix.lo, E[1], E[0]) < 8,
  "4 recent passes alone cannot place it; with the kept lines of 9 older passes from other orbits it is placed");
const kDup = findSites(bs, NOW); fixSites(kDup, bs, expandLines(rows));
ok(kDup[0].fix && kDup[0].fix.n === 15 && km(kDup[0].fix.la, kDup[0].fix.lo, fx.la, fx.lo) < 0.5, "a pass both in the window and kept counts once (one line per pass)");
const dayK = (d) => new Date(NOW - d * DAY).toISOString().slice(0, 10);
const PL = { days: { [dayK(10)]: 2, [dayK(LINE_KEEP_D + 2)]: 1 }, l: [[1, 2, 3, 4, 5, "a", "g", dayK(10) + "T01:00:00Z"], [1, 2, 3, 4, 5, "b", "g", dayK(LINE_KEEP_D + 2) + "T01:00:00Z"]] };
const pl = pruneLines(PL, NOW);
ok(LINE_KEEP_D === 365 && Object.keys(pl.days).join() === dayK(10) && pl.l.length === 1 && pl.l[0][5] === "a" && pruneLines(undefined, NOW).l.length === 0, "kept lines older than a year are dropped with their days");
const nf2 = newSites({ rules: RULES, built: "x", src: SOURCE, sites: [{ ...nw, fix: { la: 10.51, lo: 103.61, a: 7, b: 4 } }] });
ok(nf2.sites[0].la === 10.51 && nf2.sites[0].lo === 103.61 && nf2.sites[0].r === 7, "rfi-new.json: a triangulated site gives its fix and ellipse size");

// act-v1: activity history and "active again"
const dayOf = (d) => new Date(NOW - d * DAY).toISOString().slice(0, 10), DI = (d) => 89 - (Math.floor(NOW / DAY) - Math.floor((NOW - d * DAY) / DAY));
const bk = [];
for (const d of [80, 74, 68, 62]) bk.push(scene(NOW - d * DAY, "A", 99, 102.5, true)); // on
for (const d of [56, 50, 44, 38, 32]) bk.push(scene(NOW - d * DAY, "A", 99, 102.5, false)); // quiet, 5 passes over 24 days
for (const d of [12, 6, 1]) bk.push(scene(NOW - d * DAY, "A", 99, 102.5, true)); // on again
const bs1 = findSites(bk, NOW)[0];
ok(ACT === "act-v1" && bs1 && bs1.act.length === 90 && bs1.act[DI(80)] === "x" && bs1.act[DI(44)] === "o" && bs1.act[DI(1)] === "x" && bs1.act[DI(20)] === "." && (bs1.act.match(/x/g) || []).length === 7 && (bs1.act.match(/o/g) || []).length === 5,
  "act: one character a day, x flagged, o listened and heard nothing, . no pass");
ok(bs1.back && bs1.back.t === new Date(NOW - 12 * DAY).toISOString().slice(0, 19) + "Z" && bs1.back.quiet === 5 && bs1.back.gap === 50 && bs1.st === "recurring", "active again: since the first flagged pass after 5 quiet passes, 50 days after the last flag before " + JSON.stringify(bs1.back));
const bk3 = bk.filter((x) => !/S\d+A99/.test(x.id) || ![56, 50].some((d) => x.id === "S" + (NOW - d * DAY) + "A99"));
ok(bk3.length === bk.length - 2 && !findSites(bk3, NOW)[0].back, "only 3 quiet passes (fewer than " + BACK_GAP_LOOKS + "): not active again, Sentinel-1 may just have missed it");
const bk4 = bk.filter((x) => x.id !== "S" + (NOW - 1 * DAY) + "A99" && x.id !== "S" + (NOW - 6 * DAY) + "A99");
ok(!findSites(bk4, NOW)[0].back, "only one flag in the last 14 days: not active again yet");
const nb = newSites({ rules: RULES, built: "x", src: SOURCE, sites: [bs1] });
ok(nb.sites.length === 1 && nb.sites[0].kind === "back" && nb.sites[0].since.t === bs1.back.t && nb.sites[0].gap === 50 && nb.sites[0].quiet === 5, "rfi-new.json carries active-again sites, kind back, dated at the switch-on");
// days Sentinel-1 data is missing
const dense = [];
for (let d = 0; d < 90; d++) for (let k = 0; k < (d >= 20 && d < 25 ? 2 : 10); k++) dense.push({ t: new Date(NOW - d * DAY - k * 6e4).toISOString().slice(0, 19) + "Z" });
const hs = holes(dense, NOW);
ok(hs.length === 5 && hs[0] === dayOf(24) && hs[4] === dayOf(20), "holes: the 5 days read at a fifth of the usual count " + hs.join(","));
ok(holes([], NOW).length === 0 && holes(dense, NOW, 30).every((d) => d <= dayOf(30)), "holes: none without data; the newest skipD days are not judged");
// a quiet spell that runs over missing data is not a quiet spell
const gapSet = new Set([dayOf(45), dayOf(46)]);
const cc = { op: new Set(), hp: new Set() };
for (const x of bk) { const k = "S1CA99" + x.t.slice(0, 10); cc.op.add(k); if (x.n.some((q) => q[2])) cc.hp.add(k); }
const evs = bk.filter((x) => x.n.some((q) => q[2])).map((x) => ({ s: x })).sort((a, b) => (a.s.t < b.s.t ? 1 : -1));
ok(activity(cc, evs, NOW).back && !activity(cc, evs, NOW, gapSet).back && activity(cc, evs, NOW, gapSet).act[DI(45)] === "-", "missing data inside the quiet spell: no active-again, and the day shows -");
// conf-v1: the grade and its reasons
ok(CONF === "conf-v1" && Array.isArray(s.sats) && s.sats.length === 1 && s.sats[0][0] === "S1C" && s.sats[0][1] === 11 && s.sats[0][2] === 11, "each site keeps each satellite's own count at its strongest cell " + JSON.stringify(s.sats));
const twoSat = scenes.map((x, i) => (i % 2 ? { ...x, sat: "S1D", id: x.id + "D" } : x)), s2 = findSites(twoSat, NOW)[0];
ok(s2.sats.length === 2 && s2.sats.every((a) => a[1] > 0) && s2.sats[0][1] + s2.sats[1][1] === s2.hits, "two satellites: counts split between them and add up to the site's hits " + JSON.stringify(s2.sats));
const cf2 = confidence(s2);
ok(cf2.why.some((w) => w[1] === "sats" && w[0] > 0) && cf2.why.some((w) => w[1] === "geo2") && cf2.why.some((w) => w[1] === "many"), "both satellites heard it, 2 orbits, 11 passes: reasons " + JSON.stringify(cf2.why));
const cBase = { hits: 10, looks: 12, ring: 0.05, geo: 3, sats: [["S1C", 5, 6], ["S1D", 5, 6]] };
ok(confidence(cBase).g === "high" && confidence(cBase).pts >= CONF_HIGH && confidence(cBase).loc === "narrowed", "both satellites, 3 orbits, well above background, 10 passes: high, narrowed");
const cWeak = { hits: 3, looks: 8, ring: 0.15, geo: 1, sats: [["S1C", 3, 4], ["S1D", 0, 4]] };
const cw = confidence(cWeak);
ok(cw.g === "low" && cw.why.some((w) => w[1] === "onesat" && w[0] < 0) && cw.why.some((w) => w[1] === "strip" && w[0] < 0) && cw.loc === "strip", "one satellite deaf on 4 looks, one orbit, barely above background: low, strip " + JSON.stringify(cw));
ok(!confidence({ ...cWeak, sats: [["S1C", 3, 4], ["S1D", 0, 2]] }).why.some((w) => w[1] === "onesat"), "a satellite that listened only twice is not counted against it");
ok(!confidence({ ...cWeak, sats: [["S1C", 3, 4]] }).why.some((w) => w[1] === "onesat" || w[1] === "sats"), "only one satellite listened: neither for nor against");
ok(confidence({ ...cBase, fix: { a: 8, b: 4 } }).loc === "placed" && confidence({ ...cBase, fix: { a: 30, b: 10 } }).loc === "narrowed" && confidence({ ...cBase, geo: 1 }).loc === "strip", "placement: triangulated tight, a wide fix or crossing orbits narrowed, one orbit a strip");
ok(confidence({ hits: 0, looks: 0, geo: 0 }).g === "low" && confidence({}).g === "low", "missing numbers grade low, never throw");
ok(newSites({ rules: RULES, built: "x", src: SOURCE, sites: [{ ...bs1, cf: { g: "moderate" } }] }).sites[0].g === "moderate", "rfi-new.json carries the grade for Watch alerts");
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
