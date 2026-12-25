// Ships gone quiet near chokepoints and AIS position jumps (tools/darkships_lib.mjs, rules dark-v2 = dark-v1 candidates + explanations, area, grade).
// Run from the repo root: node tests/darkships.test.mjs
import { RULES, BOXES, SOURCE, boxArea, toFix, emptyState, sweepBox, keepEvents, deadReckon, km, coverage, CELL, TRACK, addPoint, TRK_MAX, AFTER_H,
  sweepContext, explain, darkArea, gradeDark, cellOf, AREA, GRADE, ID_GRACE_MIN, landMask } from "../tools/darkships_lib.mjs";
import { readFileSync } from "node:fs";
import { fromDigitraffic } from "../tools/ais_sources.mjs";
import { parseSdnVessels, sanctionsMatcher, SANC_SOURCE } from "../tools/vessel_sanctions.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const MIN = 60e3, H = 36e5, T0 = Date.parse("2026-11-18T00:00:00Z");
const iso = (t) => new Date(t).toISOString();
const feat = (mmsi, la, lo, t, p = {}) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lo, la] },
  properties: Object.assign({ kind: "vessel", mmsi, seen: iso(t), sog: 12, cog: 90, nav_status: 0, type: 70, name: "SHIP " + mmsi, flag: "PA", source: "aishub" }, p) });
const BOX = ["test", "Test strait", 10, 50, 12, 54];
// steady neighbours heard in every sweep around (11.0, 50.3 .. 53.1): coverage along the whole strait. Under way (not at anchor), so
// dark-v2 does not learn these cells as an anchorage; anchored crowds are tested separately below
const crowd = (t, extra = {}) => { const a = []; for (let i = 0; i < 12; i++) for (let k = 0; k < 3; k++) a.push(feat(String(200000000 + i * 10 + k), 11.01 + k * 0.01, 50.3 + i * 0.25, t, { sog: 8, nav_status: 0, ...extra })); return a; };

ok(RULES === "dark-v2" && SOURCE.nc === true, "rules dark-v2; Open Waters tagged non-commercial (personal use only)");
ok(BOXES.every((b) => boxArea(b) <= 100 && b[2] < b[4] && b[3] < b[5]), "every chokepoint box is valid and at most 100 square degrees (anonymous cap)");
ok(new Set(BOXES.map((b) => b[0])).size === BOXES.length, "box ids are unique");

// fixes
ok(toFix(feat("311002381", 11, 51, T0)).mmsi === "311002381", "a ship's 9-digit MMSI is kept");
ok(toFix(feat("992351000", 11, 51, T0)) === null && toFix(feat("111232500", 11, 51, T0)) === null && toFix(feat("12345", 11, 51, T0)) === null, "aids to navigation, SAR aircraft and malformed MMSIs are left out");
ok(toFix(feat("311002381", 11, 51, T0, { type: 37 })) === null && toFix(feat("311002381", 11, 51, T0, { type: 36 })) === null, "sailing and pleasure craft are never kept");
ok(toFix(feat("311002381", 11, 51, T0, { kind: "gear" })) === null && toFix(feat("311002381", 11, 51, T0, { seen: "" })) === null, "gear and a report without a time are left out");
const dr = deadReckon(0, 0, 90, 10, 1);
ok(Math.abs(km(0, 0, dr[0], dr[1]) - 18.52) < 0.2 && Math.abs(dr[0]) < 1e-9, "dead reckoning: 10 kn east for 1 h is 18.5 km east");
ok(coverage([toFix(feat("311000001", 11.01, 51.01, T0)), toFix(feat("311000002", 11.02, 51.02, T0)), toFix(feat("311000003", 11.03, 51.03, T0))], T0).length === 1 &&
  coverage([toFix(feat("311000001", 11.01, 51.01, T0 - 40 * MIN)), toFix(feat("311000002", 11.02, 51.02, T0)), toFix(feat("311000003", 11.03, 51.03, T0))], T0).length === 0,
  "a cell is covered with 3 ships heard in the last 30 min, not with an old one counted");

// a regular tanker transits east at 12 kn, heard every 10 min for 40 min, then goes silent mid-strait while the crowd stays heard
function run(opts = {}) {
  const st = emptyState(); let t = T0, last = null;
  for (let i = 0; i <= 4; i++, t += 10 * MIN) {
    const p = deadReckon(11.0, 50.6, 90, 12, (i * 10) / 60);
    const f = [...crowd(t), feat("636000001", p[0], p[1], t, opts.p || {})];
    last = sweepBox(st, BOX, f, t);
  }
  const tq = t;
  for (; t <= tq + (opts.hours || 4) * H; t += 15 * MIN) last = sweepBox(st, BOX, opts.noCrowd && t > tq + H ? [] : crowd(t), t);
  return { st, last, t };
}
let r = run();
ok(r.last.quiet.length === 1 && r.last.quiet[0].mmsi === "636000001", "a regular ship under way that falls silent inside steady coverage is flagged quiet");
ok(r.last.quiet[0].gap_h >= 3 && r.last.quiet[0].dr.length >= 3 && r.last.quiet[0].fixes === 5, "the flag keeps the gap, the dead-reckoned track and the fixes: " + JSON.stringify(r.last.quiet[0]).slice(0, 160));
r = run({ hours: 2 });
ok(r.last.quiet.length === 0, "under 3 hours silent is not flagged");
r = run({ noCrowd: true });
ok(r.last.quiet.length === 0, "when the receivers stop hearing anyone there it is a coverage gap, not a quiet ship");
r = run({ p: { sog: 1.5 } });
ok(r.last.quiet.length === 0, "a ship last reported under 3 kn is not flagged");
r = run({ p: { nav_status: 1 } });
ok(r.last.quiet.length === 0, "a ship last reported at anchor is not flagged");
r = run({ p: { cog: 0, sog: 20 } });
ok(r.last.quiet.length === 0, "a ship whose course takes it out of the box (or out of coverage) is not flagged");
{ // seen only twice: not a regular transmitter
  const st = emptyState(); let t = T0, last;
  for (let i = 0; i < 2; i++, t += 10 * MIN) last = sweepBox(st, BOX, [...crowd(t), feat("636000002", 11.0, 50.6 + i * 0.03, t)], t);
  for (const end = t + 4 * H; t <= end; t += 15 * MIN) last = sweepBox(st, BOX, crowd(t), t);
  ok(last.quiet.length === 0, "a ship heard only twice is not flagged");
}
{ // reappears: one event with the gap and the distance
  const r1 = run(), st = r1.st; let t = r1.t + 15 * MIN;
  const back = sweepBox(st, BOX, [...crowd(t), feat("636000001", 11.2, 52.7, t)], t);
  const ev = back.events.find((e) => e.k === "reappeared");
  ok(ev && ev.gap_h > 3 && ev.km > 100 && ev.to[0] === 11.2 && !back.quiet.length, "a quiet ship heard again gives one reappeared event and leaves the quiet list: " + JSON.stringify(ev));
  t += 10 * MIN;
  const again = sweepBox(st, BOX, [...crowd(t), feat("636000001", 11.2, 52.75, t)], t);
  ok(!again.events.length, "the next ordinary fix is no event");
}
{ // jump: 200 km in 10 minutes from one MMSI
  const st = emptyState(); let t = T0;
  sweepBox(st, BOX, [feat("636000003", 11.0, 50.6, t)], t); t += 10 * MIN;
  const j = sweepBox(st, BOX, [feat("636000003", 11.0, 52.43, t)], t);
  ok(j.events.length === 1 && j.events[0].k === "jump" && j.events[0].kn > 600, "two fixes 200 km apart 10 minutes apart are a position jump: " + JSON.stringify(j.events[0]));
  t += 10 * MIN;
  const n = sweepBox(st, BOX, [feat("636000003", 11.0, 52.47, t)], t);
  ok(!n.events.length, "an ordinary next fix is no jump");
  const same = sweepBox(st, BOX, [feat("636000003", 11.0, 52.47, t)], t);
  ok(!same.events.length, "the same report read again changes nothing (idempotent)");
}
{ // a vessel not heard for 3 days is forgotten
  const st = emptyState();
  sweepBox(st, BOX, [feat("636000004", 11.0, 50.6, T0)], T0);
  sweepBox(st, BOX, [], T0 + 73 * H);
  ok(!st.boxes.test.v["636000004"], "a vessel not heard for over 72 hours is forgotten");
}
{ // after a long pause in the sweeps (off in the paid version 4-13 Dec 2026): an old held ship starts afresh
  const r1 = run(), st = r1.st, t = r1.t + 8 * 24 * H;
  const back = sweepBox(st, BOX, [...crowd(t), feat("636000001", 11.2, 52.7, t)], t);
  ok(!back.events.length && st.boxes.test.v["636000001"].n === 1 && !st.boxes.test.v["636000001"].quiet, "a ship held from 8 days ago is forgotten first: no 'reappeared' after days, counted afresh");
  const old = { k: "reappeared", mmsi: "9", gap_h: 190, to: [0, 0, iso(t)] }, fine = { k: "reappeared", mmsi: "8", gap_h: 6, to: [0, 0, iso(t)] };
  const kept2 = keepEvents([old, fine], [], t);
  ok(kept2.length === 1 && kept2[0].mmsi === "8", "a 'reappeared' left over from a pause (gap over 72 h) is dropped from the events");
}
// ---------- routes (track-v1) ----------
ok(TRACK === "track-v1", "routes are versioned track-v1, separate from the flag rules (dark-v1 unchanged)");
{
  const tr = [];
  for (let i = 0; i < 7; i++) addPoint(tr, { la: 11, lo: 50 + i * 0.01, t: T0 + i * 4 * MIN });
  ok(tr.length === 3 && tr[tr.length - 1][2] === Math.round((T0 + 24 * MIN) / 60e3) && tr.every((p, i) => !i || i === tr.length - 1 || p[2] - tr[i - 1][2] >= 10),
    "route: the newest fix always kept, earlier ones at least 10 min apart: " + JSON.stringify(tr));
  const n = tr.length; addPoint(tr, { la: 11, lo: 50, t: T0 }); ok(tr.length === n, "route: an older report changes nothing");
  const big = []; for (let i = 0; i < 100; i++) addPoint(big, { la: 11, lo: 50, t: T0 + i * 11 * MIN });
  ok(big.length === TRK_MAX, "route: capped at " + TRK_MAX + " points");
}
{ // the quiet ship carries the route it was heard on, ending at its last report
  const r1 = run(), q = r1.last.quiet[0];
  ok(Array.isArray(q.before) && q.before.length >= 3 && q.before.every((p) => p.length === 3 && /Z$/.test(p[2])), "quiet: route before the gap as [lat, lon, time]: " + JSON.stringify(q.before));
  const end = q.before[q.before.length - 1];
  ok(Math.abs(end[0] - q.la) < 0.001 && Math.abs(end[1] - q.lo) < 0.001 && end[2] === q.last.slice(0, 16) + "Z", "quiet: route ends at the last report");
  ok(q.before.every((p, i) => !i || p[1] > q.before[i - 1][1]), "quiet: route points in time order (eastbound here)");
  // reappears: event keeps the route before the gap and starts the route after; later sweeps add to it for AFTER_H hours
  const st = r1.st; let t = r1.t + 15 * MIN;
  const back = sweepBox(st, BOX, [...crowd(t), feat("636000001", 11.2, 52.7, t)], t);
  const ev = back.events.find((e) => e.k === "reappeared");
  ok(ev && ev.before.length >= 3 && ev.after.length === 1 && ev.after[0][0] === 11.2 && ev.before[ev.before.length - 1][2] === ev.from[2].slice(0, 16) + "Z",
    "reappeared: route before the gap ends at the last report, route after starts at the new one");
  st.events = keepEvents(st.events, back.events, t);
  for (let i = 1; i <= 4; i++) { t += 12 * MIN; sweepBox(st, BOX, [...crowd(t), feat("636000001", 11.2, 52.7 + i * 0.05, t)], t); }
  const held = st.events.find((e) => e.k === "reappeared");
  ok(held.after.length === 5 && held.after[4][1] === 52.9, "reappeared: later sweeps add the route after the gap: " + JSON.stringify(held.after));
  const same = JSON.stringify(held.after); sweepBox(st, BOX, [...crowd(t), feat("636000001", 11.2, 52.9, t)], t);
  ok(JSON.stringify(held.after) === same, "reappeared: the same report read twice adds nothing (idempotent)");
  t += AFTER_H * 36e5; sweepBox(st, BOX, [...crowd(t), feat("636000001", 11.3, 53.0, t)], t);
  ok(held.after.length === 5, "reappeared: no more points after " + AFTER_H + " h");
  ok(st.boxes.test.v["636000001"].trk.length >= 1 && !st.boxes.test.v["636000001"].ev, "reappeared: the ship's own route carries on");
}
{ // old state without routes (dark-v1 before track-v1) still works
  const st = emptyState(); let t = T0;
  sweepBox(st, BOX, [feat("636000005", 11.0, 50.6, t)], t); delete st.boxes.test.v["636000005"].trk; t += 10 * MIN;
  const j = sweepBox(st, BOX, [feat("636000005", 11.0, 52.43, t)], t);
  ok(j.events.length === 1 && j.events[0].before.length === 1 && j.events[0].after.length === 1, "old state without a route: jump still found, route from the last fix");
}
// ---------- sanctions (OFAC SDN) ----------
{
  const csv = [
    '4243,"EBANO","vessel","CUBA",-0- ,-0- ,"General Cargo","2595","1865","Panama","Some Owner S.A.","Vessel Registration Identification IMO 7406784; f.k.a. \'ANA I\'."',
    '15036,"ARTAVIL","vessel","IRAN",-0- ,"9HYI9","Crude Oil Tanker",-0- ,"156809","Malta","NITC","Vessel Registration Identification IMO 9187629; MMSI 572469210."',
    '306,"BANCO NACIONAL DE CUBA",-0- ,"CUBA",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,"a.k.a. \'BNC\'."',
    '4238,"MAR AZUL","vessel","CUBA",-0- ,"CL2192","Tug",-0- ,"212","Cuba","Samir de Navegacion S.A.",-0- ',
  ].join("\n");
  const l = parseSdnVessels(csv);
  ok(l.length === 2 && l[0].imo === "7406784" && l[1].mmsi === "572469210" && l.every((v) => !("owner" in v)) && !JSON.stringify(l).includes("Owner"),
    "OFAC: vessels with an IMO or MMSI kept; non-vessels and owners never kept: " + JSON.stringify(l));
  ok(SANC_SOURCE.nc === false && /public domain/.test(SANC_SOURCE.lic), "OFAC list is public domain (usable in the sold version)");
  const m = sanctionsMatcher(l);
  ok(m("9187629", "").by === "imo" && m("9187629", "").name === "ARTAVIL", "OFAC: IMO match");
  const mm = m("9999999", "572469210");
  ok(mm.by === "mmsi" && mm.listed_imo === "9187629", "OFAC: MMSI-only match is marked weaker and gives the listed IMO to compare");
  ok(m("", "") === null && m("1234567", "311000001") === null, "OFAC: no number, no match");
  // in a sweep: the quiet ship whose IMO is listed is flagged as a match, the others are not
  const r = run({ p: { imo: 9187629 } });
  ok(r.last.quiet[0].imo === "9187629" && r.last.quiet[0].sanc === undefined, "without a list nothing is matched");
  const st = emptyState(); let t = T0, last;
  for (let i = 0; i <= 4; i++, t += 10 * MIN) { const p = deadReckon(11.0, 50.6, 90, 12, (i * 10) / 60); last = sweepBox(st, BOX, [...crowd(t), feat("636000001", p[0], p[1], t, { imo: 9187629 })], t, m); }
  for (const end = t + 4 * H; t <= end; t += 15 * MIN) last = sweepBox(st, BOX, crowd(t), t, m);
  ok(last.quiet.length === 1 && last.quiet[0].sanc && last.quiet[0].sanc.by === "imo" && last.quiet[0].sanc.list === "OFAC SDN", "a quiet ship whose IMO is on the OFAC list carries the match");
  ok(toFix(feat("311002381", 11, 51, T0, { imo: 123 })).imo === "" && toFix(feat("311002381", 11, 51, T0, { imo: 9187629 })).imo === "9187629", "only 7-digit IMO numbers are kept");
}

// ---------- dark-v2: innocent explanations, area while dark, switch-off grade (proposal) ----------
// Each innocent case below is modelled on a real one from OSAP's private run of 15 Dec 2026 (Gulf of Finland, Fintraffic data)
// that dark-v1 flagged or would have flagged; none may come out as a quiet ship under dark-v2.
// tanker heard 5 times eastbound, then only `quietFeats(t)` heard each sweep for `hours`
function run2(quietFeats = () => [], o = {}) {
  const st = emptyState(); let t = T0, last = null;
  for (let i = 0; i <= 4; i++, t += 10 * MIN) {
    const p = deadReckon(11.0, 50.6, 90, 12, (i * 10) / 60);
    last = sweepBox(st, BOX, [...(o.crowdFn || crowd)(t, o.crowd), ...(o.pre ? o.pre(i, t) : []), feat("636000001", p[0], p[1], t, o.p || {})], t, null, o.ctx ? o.ctx(st, t) : null);
  }
  const tq = t, lastFix = t - 10 * MIN;
  for (; t <= tq + (o.hours || 4) * H; t += 15 * MIN) {
    const f = [...(o.crowdFn || crowd)(t, o.crowd), ...quietFeats(t, lastFix)];
    last = sweepBox(st, BOX, f, t, null, o.ctx ? o.ctx(st, t, f) : null);
  }
  return { st, last, t, lastFix };
}
ok(RULES === "dark-v2" && AREA === "darea-v1" && GRADE === "dkgrade-v1", "rules dark-v2, area darea-v1, grade dkgrade-v1 (versioned)");
{ // SJ COLOMBO, 15 Dec: positions stopped at 11:14Z but its identity messages kept arriving to 14:05Z -> set still on
  const r = run2((t, lf) => [feat("636000001", 11.0, 50.9, lf, { id_seen: iso(t - 5 * MIN) })]);
  ok(!r.last.quiet.length && r.last.explained.length === 1 && r.last.explained[0].why.includes("still_transmitting") && r.last.explained[0].id_last,
    "identity messages still arriving after the last position: explained (still_transmitting), not quiet: " + JSON.stringify(r.last.explained[0] && r.last.explained[0].why));
  const r2 = run2((t, lf) => [feat("636000001", 11.0, 50.9, lf, { id_seen: iso(lf + (ID_GRACE_MIN - 5) * MIN) })]);
  ok(r2.last.quiet.length === 1, "an identity message only minutes after the last position does not explain hours of silence");
}
{ // 13 of 40 'silent' ships on 15 Dec had sailed from the finland box into the baltic box (silence was counted per box)
  const r = run2(() => [], { ctx: (st, t, f) => sweepContext(st, [...(f || []), feat("636000001", 12.5, 56.0, t - 20 * MIN)], t) });
  ok(!r.last.quiet.length && r.last.explained.length === 1 && r.last.explained[0].why.includes("heard_elsewhere") && r.last.explained[0].heard_last,
    "heard more recently outside this box: explained (heard_elsewhere), not quiet");
}
{ // Vysotsk, 15 Dec: 5 ships jumped 10-44 km between fixed spots at 74-285 kn -> positions not trusted
  const st = emptyState(); let t = T0, last;
  const pos = [[11.0, 50.6], [11.0, 51.2], [11.0, 50.65], [11.0, 51.25], [11.0, 50.7]];
  for (let i = 0; i < pos.length; i++, t += 10 * MIN) last = sweepBox(st, BOX, [...crowd(t), feat("636000002", pos[i][0], pos[i][1], t)], t);
  ok(last.events.some((e) => e.k === "jump"), "the jumping ship gives jump events");
  for (const end = t + 4 * H; t <= end; t += 15 * MIN) last = sweepBox(st, BOX, crowd(t), t);
  ok(!last.quiet.length && last.explained.length === 1 && last.explained[0].why.includes("position_unreliable"), "a ship that jumped just before going silent: explained (position_unreliable), not quiet");
}
{ // seven ships' last positions at one inland point at 40-102 kn on 15 Dec
  const r = run2(() => [], { p: { sog: 80 } });
  ok(!r.last.quiet.length, "a last report at 80 kn is not trusted as a quiet ship's last position");
}
{ // ANIKITOS STAR / KAPITAN DZHUMANOV, 15 Dec: lost at the Ust-Luga approach where ships anchor -> port or anchorage
  const anch = (t) => [feat("211000001", 11.01, 51.2, t, { sog: 0, nav_status: 1 }), feat("211000002", 11.02, 51.21, t, { sog: 0.1, nav_status: 1 })];
  const r = run2((t) => anch(t), { pre: (i, t) => anch(t) });
  ok(!r.last.quiet.length && r.last.explained.length === 1 && r.last.explained[0].why.includes("port_or_anchorage"),
    "projected track into a cell where ships lie at anchor: explained (port_or_anchorage): " + JSON.stringify(r.last.explained[0] && r.last.explained[0].why));
  const one = (t) => [feat("211000001", 11.01, 51.2, t, { sog: 0, nav_status: 1 })];
  ok(run2((t) => one(t), { pre: (i, t) => one(t) }).last.quiet.length === 1, "one anchored ship is not an anchorage (PORT_MIN 2)");
}
{ // SJ COLOMBO's projected track ran onto land: only learned water counts, once the sea map has enough sweeps
  const st = emptyState(); st.seaN = 100; st.sea = { [cellOf(11, 50.6)]: Math.round(T0 / 60e3) };
  const v = { last: { la: 11, lo: 50.6, t: T0, sog: 12, cog: 90 } };
  const ctxOk = { heard: new Map(), idt: new Map(), seaOk: true };
  ok(explain(v, "636000001", { dr: [[11, 50.8]] }, st, ctxOk).includes("course_off_known_water"), "projected track into water where no ship was ever heard: explained (course_off_known_water)");
  ok(!explain(v, "636000001", { dr: [[11, 50.8]] }, st, { ...ctxOk, seaOk: false }).length, "not used while the sea map is still being learned");
}
{ // a synthetic switch-off: regular, under way, silent 9 h in open water that receivers hear everywhere it could reach
  const wide = (t) => { const a = []; for (let la = 8.1; la < 14; la += 0.25) for (let lo = 47.6; lo < 56.6; lo += 0.25) for (let k = 0; k < 3; k++) a.push(feat(String(400000000 + Math.round(la * 100) * 10000 + Math.round(lo * 100) * 10 + k).slice(0, 9), la + k * 0.01, lo, t, { sog: 8 })); return a; };
  const r = run2(() => [], { hours: 9, crowdFn: wide }), q = r.last.quiet[0];
  ok(q && q.area && q.area.v === "darea-v1" && q.area.n > 0 && q.area.unheard === 0 && q.area.unknown === 0 && /learned/.test(q.area.sea), "area while dark: learned sea cells it could reach, none out of receiver range: " + JSON.stringify(q && { ...q.area, cells: q.area.cells.length }));
  ok(q.area.cells.every((c) => km(q.la, q.lo, c[0], c[1]) <= q.area.r_km + 20), "every area cell lies within reach of the last fix");
  ok(q.grade && q.grade.level === "High" && q.grade.proposal === true && q.grade.reasons.length >= 3, "silent 9 h with nowhere unheard to go grades High, as a proposal with reasons: " + JSON.stringify(q.grade));
  ok(!JSON.stringify(q.grade).match(/sanction|OFAC|flag/i), "the grade never uses sanctions or flag");
  // heard again far from where its course put it: the event carries the area between both fixes and the grade
  let t = r.t + 15 * MIN; const st = r.st;
  const back = sweepBox(st, BOX, [...wide(t), feat("636000001", 11.2, 51.5, t)], t);
  const ev = back.events.find((e) => e.k === "reappeared");
  ok(ev && ev.area && ev.area.n > 0 && ev.off_dr_km > 30 && ev.grade.reasons.some((x) => /heard again/.test(x)), "reappeared: area between the two fixes and the distance from its projected position: " + JSON.stringify(ev && ev.grade));
}
{ // the plain 4 h case keeps Low: a short silence with places in reach where no receiver hears fits leaving coverage
  const q = run2().last.quiet[0];
  ok(q && q.grade.level === "Low" && q.grade.reasons.some((x) => /leaving coverage still fits/.test(x)), "4 h silent with unheard water in reach grades Low: " + JSON.stringify(q && q.grade));
}
{ // grade levels
  ok(gradeDark({ gap_h: 3.5, along: 0.5, area: { n: 10, unheard: 0.8 } }).level === "Low", "grade: short gap, unheard water -> Low");
  ok(gradeDark({ gap_h: 7, along: 0.9, area: { n: 10, unheard: 0.5 } }).level === "Moderate", "grade: 7 h, heard along -> Moderate");
  ok(gradeDark({ gap_h: 13, along: 0.9, area: { n: 10, unheard: 0.05 }, repeat: 1 }).pts === 6, "grade: all evidence adds up (6 points)");
}
{ // area with a reappearance: only cells on a path that fits the gap
  const st = emptyState(); st.seaN = 100; const now = Math.round(T0 / 60e3);
  for (let i = 40; i < 50; i++) for (let j = 200; j < 215; j++) st.sea[i + ":" + j] = now;
  const f = { la: 11.1, lo: 50.1, sog: 10 }, ctx = { seaOk: true, gcover: new Set() };
  const free = darkArea(f, 3, st, ctx), both = darkArea(f, 3, st, ctx, [11.1, 50.6]);
  ok(both.n > 0 && both.n < free.n && both.unheard === 1 && free.unknown > 0, "area: a reappearance narrows the cells (" + free.n + " -> " + both.n + "), unheard when no cell is covered");
}
{ // Fintraffic: the vessels list's timestamp (last identity message) travels with the position
  const fs = fromDigitraffic({ features: [{ mmsi: 636000001, geometry: { coordinates: [25, 60] }, properties: { mmsi: 636000001, sog: 10, cog: 90, navStat: 0, timestampExternal: T0 } }] },
    [{ mmsi: 636000001, name: "X", shipType: 70, imo: 9478511, timestamp: T0 + 2 * H }]);
  ok(fs[0].properties.id_seen === iso(T0 + 2 * H) && toFix(fs[0]).idt === T0 + 2 * H, "Fintraffic identity-message time is kept as id_seen");
}
{ // context: impossible speeds never teach the sea map; learned state rebuilds from nothing
  const st = emptyState(); sweepContext(st, [feat("636000009", 57.67, 32.52, T0, { sog: 90 })], T0);
  ok(!Object.keys(st.sea).length && st.seaN === 1, "a report at 90 kn does not mark its cell as water");
}

{ // land mask (landmask-v1, Natural Earth): the real file, and its use
  const m = landMask(JSON.parse(readFileSync("tools/darkships_landmask.json", "utf8")));
  ok(m && m.inBounds(59.9, 26.0) && !m.has(cellOf(59.9, 26.0)) && m.has(cellOf(57.67, 32.52)) && m.has(cellOf(59.608, 28.345)) && !m.has(cellOf(59.784, 28.415)),
    "land mask: Gulf of Finland water, the inland Russian point and SJ COLOMBO's projected point on land (15 Dec), its last fix on water");
  ok(!m.has(cellOf(26.5, 56.4)) && m.has(cellOf(23.0, 57.0)) && m.inBounds(12.6, 43.3) && !m.inBounds(0, -30), "land mask: Hormuz water, Oman land, every box covered, open Atlantic out of bounds");
  // SJ COLOMBO, 15 Dec: projected track ran onto land at the Ust-Luga approach
  const st = emptyState(), v = { last: { la: 59.7843, lo: 28.4151, t: T0, sog: 3.6, cog: 191 } }, ctx = { heard: new Map(), idt: new Map(), seaOk: false, land: m };
  ok(explain(v, "440897000", { dr: [[59.726, 28.39], [59.667, 28.37], [59.608, 28.345]] }, st, ctx).includes("course_meets_land"), "projected track onto land: explained (course_meets_land)");
  st.sea[cellOf(59.608, 28.345)] = Math.round(T0 / 60e3);
  ok(!explain(v, "440897000", { dr: [[59.608, 28.345]] }, st, ctx).includes("course_meets_land"), "a land cell where ships were heard (canal, port basin) counts as water");
  // area: land cells left out, other cells are water even if no ship was heard there
  const a = darkArea({ la: 59.9, lo: 26.0, sog: 12 }, 3, emptyState(), { seaOk: false, gcover: new Set(), land: m });
  ok(a.n > 0 && a.unknown === 0 && a.cells.every((c) => !m.has(cellOf(c[0], c[1]))) && /land mask/.test(a.sea), "area: land cells left out with the land mask, no unknown cells: " + a.n + " cells");
}
// events kept
const e1 = { k: "jump", mmsi: "1", to: [0, 0, iso(T0)] }, e2 = { k: "jump", mmsi: "2", to: [0, 0, iso(T0 - 80 * H)] };
const kept = keepEvents([e1, e2], [e1], T0);
ok(kept.length === 1 && kept[0].mmsi === "1", "events: repeats dropped, older than 72 h dropped");
ok(Number.isInteger(1 / CELL), "coverage cells divide a degree");

// OFF when no source may be asked (locked-layers silent-zero audit, 12-13 Dec 2026): the sweep runs with OSAP_COMMERCIAL=true and
// only Open Waters allowed (DARKSHIPS_SOURCES), asks nobody (no network: a fresh sanctions list sits in PREV), and says "off" in
// the file, the log and a marker for the workflow, instead of a green "0 gone quiet"
const sweep = async (envx) => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path"), { spawnSync } = await import("node:child_process");
  const { SANC_SCHEMA } = await import("../tools/vessel_sanctions.mjs");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "darkships-off-")), prev = path.join(tmp, "prev"), out = path.join(tmp, "out");
  fs.mkdirSync(prev);
  fs.writeFileSync(path.join(prev, "sanctions.json"), JSON.stringify({ schema: SANC_SCHEMA, built: new Date().toISOString(), vessels: [] }));
  const r = spawnSync(process.execPath, ["tools/refresh_darkships.mjs", out, prev], { encoding: "utf8", env: { ...process.env, OPENWATERS_TOKEN: "", AISHUB_KEY: "", ...envx }, timeout: 60000 });
  let j = null; try { j = JSON.parse(fs.readFileSync(path.join(out, "darkships.json"), "utf8")); } catch (e) {}
  const marker = fs.existsSync(path.join(out, "off")) ? fs.readFileSync(path.join(out, "off"), "utf8").trim() : "";
  fs.rmSync(tmp, { recursive: true, force: true });
  return { r, j, marker };
};
{
  const { r, j, marker } = await sweep({ OSAP_COMMERCIAL: "true", OWNER_ONLY_SWEEP: "0", DARKSHIPS_SOURCES: "openwaters" });
  ok(r.status === 0 && j && j.off && j.off.why === "sold" && j.src === null && j.boxes.every((b) => !b.ok), "sold version, Open Waters only: the file says off (why sold), no source, no box read: " + (r.stderr || "").slice(0, 200));
  ok(j && j.srcs.length === 1 && j.srcs[0].skipped === "sold" && j.srcs[0].ok === false, "sold version: Open Waters is listed as skipped (personal use only), never asked");
  ok(marker === "sold" && /::warning::Ships gone quiet is OFF/.test(r.stdout), "sold version: the workflow marker is written and the log carries a warning, not a quiet green 0");
}
{ // the owner's own sweep (OWNER_ONLY_SWEEP on, the default): Open Waters is switched off there too since 20 Dec 2026 (no written OK)
  const { r, j } = await sweep({ OSAP_COMMERCIAL: "true", DARKSHIPS_SOURCES: "openwaters" });
  ok(r.status === 0 && j && j.off && j.srcs.length === 1 && j.srcs[0].skipped === "off" && j.srcs[0].ok === false && /written OK/.test(j.srcs[0].error) && j.boxes.every((b) => !b.ok),
    "owner sweep: Open Waters is listed as switched off (no written OK yet), never asked, and the layer says off: " + (r.stderr || "").slice(0, 200));
}
{ // AISHub without a key is skipped and said so; with nothing else allowed the layer is off, not a quiet 0
  const { r, j } = await sweep({ OSAP_COMMERCIAL: "true", DARKSHIPS_SOURCES: "aishub" });
  ok(r.status === 0 && j && j.off && j.srcs[0].id === "aishub" && j.srcs[0].skipped === "no key" && /aishub skipped \(no key\)/.test(r.stdout), "AISHub without AISHUB_KEY: skipped, listed, never asked");
}
// the page says off, never "0 gone quiet", when the file is off
{
  const src = (await import("node:fs")).readFileSync("assets/osap-darkships.js", "utf8");
  ok(/if \(DATA\.off\) return "<b>Off" \+/.test(src) && /if \(DATA\.off\) return '<p class="mlkey">Not watched while off\.<\/p>'/.test(src), "page: status and list say off before any count");
  ok(/b\.nosrc \? "<b>Not watched: no ship source OSAP may use covers this chokepoint yet/.test(src) && /Not watched: " \+ nosrc\.length/.test(src), "page: a chokepoint no usable source covers says not watched, never 0");
}

{ // the sweep asks non-commercial sources (Open Waters) because its output is owner-only: that must stay true
  const { GRANTABLE, LOCKED } = await import("../tools/locked.mjs");
  const f = LOCKED.find((x) => x.id === "darkships");
  ok(f && !GRANTABLE.includes("darkships") && !(f.groups || []).length, "darkships stays owner-only (not grantable), so its nc sources reach only the owner");
  const src = readFileSync(new URL("../tools/refresh_darkships.mjs", import.meta.url), "utf8");
  ok(/OWNER_ONLY_SWEEP \? SOURCES : usable\(SOURCES\)/.test(src), "owner-only sweep asks every source; OWNER_ONLY_SWEEP=0 restores the sold-version rule");
}

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);

