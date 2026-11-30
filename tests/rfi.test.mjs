// Possible radar emitters from Sentinel-1 RFI flags (tools/rfi_lib.mjs, rules rfi-v1). Run from the repo root: node tests/rfi.test.mjs
// Fixtures: a real RFI annotation (S1C pass over Cambodia, 27 Nov 2026) and its STAC item with tie points from the GeoTIFF.
import fs from "node:fs";
import { RULES, SOURCE, SWATH, AZ_KM, parseRfi, sceneRecord, mapper, sampleQuad, eachCell, findSites, prune, km, hull, cellOf, cellKey, newSites } from "../tools/rfi_lib.mjs";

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
ok(parseRfi("<html>nope</html>") === null && parseRfi(null) === null && parseRfi("<rfi>" + " ".repeat(2e6 + 1)) === null, "not an annotation, or too large: null");
ok(parseRfi(xml.replace(/<rfiDetected>true<\/rfiDetected>/, "<rfiDetected>maybe</rfiDetected>")).n.length === 19, "a packet with an unreadable flag is skipped, not counted as clean");
// scene record and geometry
const rec = sceneRecord(item, p);
ok(rec && rec.sat === "S1C" && rec.dir === "A" && rec.rel === 99 && rec.d === 29272 && rec.path.endsWith("_007A") && rec.n.length === 20 && rec.n[0][2] > 0, "compact record: " + JSON.stringify({ ...rec, n: rec.n.length, c: 4 }));
ok(sceneRecord({ ...item, geometry: { type: "MultiPolygon", coordinates: [] } }, p) === null, "a split footprint is skipped");
const M = mapper(rec.c);
let worst = 0;
for (const [l, s, lo, la] of item.tiepoints_line_sample_lon_lat) {
  const q = M.at(l / (item.lines - 1), s / (item.samples - 1));
  worst = Math.max(worst, km(la, lo, q[1], q[0]));
}
ok(worst < 1.5, "footprint corners place points within 1.5 km of the product's own tie points (worst " + worst.toFixed(2) + " km)");
ok(M.azKm > 150 && M.azKm < 260, "scene length along track " + Math.round(M.azKm) + " km");
const q = sampleQuad(rec, rec.n[0]);
ok(q && q.length === 4, "a packet gives a ground quad");
const side = km(q[0][1], q[0][0], q[3][1], q[3][0]), across = km(q[0][1], q[0][0], q[1][1], q[1][0]);
ok(Math.abs(side - Math.min(2 * AZ_KM, AZ_KM + (rec.n[0][1] * 100 / rec.d + 0.05) * M.azKm)) < 3 && across > 70 && across < 100, "quad: about " + Math.round(side) + " km along track, " + Math.round(across) + " km across (IW1)");
ok(sampleQuad(rec, [1, 99999, 1, 1]) === null && sampleQuad(rec, [7, 10, 1, 1]) === null, "a packet outside the scene or on an unknown sub-swath is dropped");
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
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
