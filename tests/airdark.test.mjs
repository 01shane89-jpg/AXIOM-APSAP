// Aircraft gone quiet mid-flight near hot spots (tools/airdark_lib.mjs, rules airdark-v3), no network: a regular airborne
// aircraft in a hot spot that sweeps asked about and did not hear, while receivers heard others there, is flagged after 10 min
// and two such sweeps; heard again it gets "reappeared" with the gap and distance. Not flagged: outside the boxes, low, slow,
// possibly landing (descending with an airport in reach, or low and close to a large or medium one), MLAT, OpenSky-only, a short flight, circles not asked, no other aircraft heard there, no airfield list.
// Run: node tests/airdark.test.mjs
import * as A from "../tools/airdark_lib.mjs";
import { airfieldNm } from "../tools/air_tracks.mjs";
let fails = 0;
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }

const T0 = 1_800_000_000, SW = (i) => T0 + i * 300;   // a sweep every five minutes
const sweepSrc = (i) => i < 2;                            // 0 adsb.fi, 1 adsb.lol, 2 OpenSky
// [hex, cs, reg, t, desc, lat, lon, alt, gs, trk, pos, src, sqk, cat, fl]
const row = (hex, lat, lon, t, o = {}) => [hex, o.cs ?? "TEST1", null, o.type ?? "B738", null, lat, lon, o.alt ?? 30000, o.gs ?? 420, o.trk ?? 90, t, o.src ?? 0, o.sqk ?? null, "A3", o.fl ?? 0];
// other aircraft heard near (lat, lon) in this sweep: the receivers there are up
const crowd = (lat, lon, t, n = 4) => Array.from({ length: n }, (_, i) => row("c" + i + "_" + Math.round(lat) + "_" + Math.round(lon), lat + 0.1 * i, lon + 0.1 * i, t));
const trackOf = (hex, lat, lon, t) => new Map([[hex, [[t - 1200, lat, lon - 1, 30000, 0], [t - 600, lat, lon - 0.5, 30000, 0], [t, lat, lon, 30000, 0]]]]);
const far = () => 80, near = () => 10;
const asMap = (rows) => new Map(rows.map((r) => [r[0], r]));
const circles = [[32.0, 52.0], [32.0, 55.0]];

// the Iran case: an airliner over central Iran at FL300 heading east, then nothing
function run(target, opts = {}) {
  let st = A.emptyState();
  const t1 = SW(0), x = target(t1);
  let prev = asMap([x, ...crowd(32.0, 52.0, t1), ...crowd(32.0, 53.0, t1)]);
  const tracks = opts.tracks ?? trackOf(x[0], x[5], x[6], t1);
  const out = [];
  for (let i = 1; i <= 4; i++) {
    const t = SW(i), dr = A.dest(x[5], x[6], x[9], x[8] * (t - x[10]) / 3600);
    const heard = [...crowd(32.0, 52.0, t, opts.crowd ?? 4), ...crowd(dr[0], dr[1], t, opts.crowd ?? 4)];
    if (opts.backAt === i) heard.push(row(x[0], 32.0, 54.2, t));
    const now = asMap(heard);
    st = A.step(st, prev, now, opts.circles ?? circles, i === 1 ? tracks : new Map(), t, opts.fieldNm === undefined ? far : opts.fieldNm, sweepSrc);
    out.push(JSON.parse(JSON.stringify(st)));
    prev = now;
  }
  return out;
}
const base = (t) => row("73a001", 32.0, 52.5, t);
let r = run(base);
ok(r[0].events.length === 0 && r[0].cand["73a001"] && r[0].cand["73a001"].miss === 1, "sweep 1 (5 min quiet): watched, one sweep should have heard it", r[0].cand["73a001"]);
ok(r[1].events.length === 1 && r[1].events[0].k === "quiet" && r[1].events[0].misses === 2, "sweep 2 (10 min quiet, 2 sweeps): flagged gone quiet", r[1].events[0]);
const e = r[1].events[0];
ok(e.box === "gulf" && e.alt === 30000 && e.gs === 420 && e.last_t === SW(0) && e.field_nm === 80 && Array.isArray(e.dr) && e.trail.length === 3 && !("reg" in e), "event keeps box, last report, dead reckoning and the kept flight; no registration", e);
ok(Math.abs(A.nm(e.lat, e.lon, e.dr[0], e.dr[1]) - 420 * 10 / 60) < 1, "dead reckoning: 10 min at 420 kt = 70 nm along its track");
ok(r[3].events.length === 1 && r[3].events[0].misses === 4, "still quiet: one event, misses counted on", r[3].events[0].misses);
const p = A.publish(r[3], "x", []);
ok(p.schema === "osap-airdark/1" && p.rules === "airdark-v3" && p.boxes.length === A.BOXES.length && p.events.length === 1 && p.watching === 1 && !JSON.stringify(p).includes('"cand"'), "published file: events, boxes, rules, how many watched; no candidate list", { watching: p.watching });

r = run(base, { backAt: 3 });
const b = r[2].events[0];
ok(b && b.back && b.back.gap_min === 15 && b.back.nm > 0 && !r[2].cand["73a001"], "heard again after 15 min: the event gets the gap and distance, watching stops", b && b.back);

// not flagged
const none = (m, o) => { const x = run(o.t || base, o); ok(x[3].events.length === 0, m, x[3].events[0]); };
none("outside every hot spot (over France)", { t: (t) => row("39a001", 46.5, 2.5, t), circles: [[46.5, 2.5], [46.5, 4.0]] });
none("low (5,000 ft)", { t: (t) => row("73a002", 32.0, 52.5, t, { alt: 5000 }) });
none("slow (120 kt)", { t: (t) => row("73a003", 32.0, 52.5, t, { gs: 120 }) });
none("on the ground", { t: (t) => row("73a004", 32.0, 52.5, t, { fl: 4 }) });
none("placed by MLAT", { t: (t) => row("73a005", 32.0, 52.5, t, { fl: 2 }) });
none("heard only in OpenSky's snapshot", { t: (t) => row("73a006", 32.0, 52.5, t, { src: 2 }) });
// v3 airfield test: fieldNm(la, lo, maxRank, maxNm) -> rank 2 = any airport, rank 1 = large or medium only
const fld = (lm, any) => (la, lo, r = 2) => (r <= 1 ? lm : any);
const desc = (hex, t, from, to) => new Map([[hex, [[t - 1200, 32, 51.5, from, 0], [t - 600, 32, 52, (from + to) / 2, 0], [t, 32, 52.5, to, 0]]]]);
none("descending 1,000 ft a minute with an airport 40 nm away (in reach from 20,000 ft)", { t: (t) => row("73a010", 32.0, 52.5, t, { alt: 20000 }), tracks: desc("73a010", SW(0), 30000, 20000), fieldNm: fld(80, 40) });
none("below 15,000 ft, 10 nm from a large or medium airport", { t: (t) => row("73a011", 32.0, 52.5, t, { alt: 12000 }), tracks: desc("73a011", SW(0), 12000, 12000), fieldNm: fld(10, 10) });
let rv = run(base, { fieldNm: near });
ok(rv[3].events.length === 1 && rv[3].events[0].field_nm === 10 && rv[3].events[0].fpm === 0, "v3: level at 30,000 ft, 10 nm from an airfield IS flagged (v2 dropped it: cruise height is not landing)", rv[3].events[0]);
rv = run((t) => row("73a012", 32.0, 52.5, t, { alt: 30000 }), { tracks: desc("73a012", SW(0), 38000, 30000), fieldNm: fld(200, 200) });
ok(rv[3].events.length === 1 && rv[3].events[0].fpm === 400 && rv[3].events[0].field_nm === 200, "v3: descending 400 ft a minute but no airport within reach (130 nm): flagged, descent kept on the flag", rv[3].events[0]);
rv = run((t) => row("73a013", 32.0, 52.5, t, { alt: 12000 }), { tracks: desc("73a013", SW(0), 12000, 12000), fieldNm: fld(80, 6) });
ok(rv[3].events.length === 1, "v3: below 15,000 ft and level, 6 nm from a small strip only (no large or medium airport near): flagged", rv[3].events[0]);
ok(A.landing(row("x", 32, 52.5, 1000, { alt: 20000 }), [[400, 32, 52, 26000, 0]], fld(95, 95)).land === null && /descending 600/.test(A.landing(row("x", 32, 52.5, 1000, { alt: 20000 }), [[400, 32, 52, 26000, 0]], fld(80, 80)).land), "landing reach: 4 nm for every 1,000 ft plus 10 (90 nm from 20,000 ft)");
none("no airfield list: the airfield test cannot be done", { fieldNm: null });
none("a flight kept for only 2 positions", { tracks: new Map([["73a001", [[SW(0) - 300, 32, 52, 30000, 0], [SW(0), 32, 52.5, 30000, 0]]]]) });
none("receiver circles there not asked this sweep", { circles: [[10, 10]] });
none("no other aircraft heard there (no receivers up)", { crowd: 2 });
ok(run((t) => row("73a007", 32.0, 52.5, t, { fl: 1 }))[3].events[0]?.mil === true, "a military-flagged aircraft is flagged too, marked mil");

// gives up after 3 h
let st = A.emptyState(), x = base(SW(0));
st = A.step(st, asMap([x]), new Map(), circles, trackOf(x[0], 32, 52.5, SW(0)), SW(1), far, sweepSrc);
ok(!!st.cand["73a001"], "watched after one unheard sweep");
st = A.step(st, new Map(), new Map(), circles, new Map(), SW(0) + 3 * 3600 + 60, far, sweepSrc);
ok(!st.cand["73a001"], "watching stops after 3 h");
// old events drop after 24 h; another rule set starts its watch list fresh but keeps flags already raised
st = A.step({ rules: "airdark-v3", cand: {}, events: [{ k: "quiet", hex: "x", t: SW(0) }] }, new Map(), new Map(), circles, new Map(), SW(0) + 25 * 3600, far, sweepSrc);
ok(st.events.length === 0, "events older than 24 h are dropped");
st = A.step({ rules: "airdark-v2", cand: { a: {} }, events: [{ k: "quiet", hex: "y", t: SW(0) }] }, new Map(), new Map(), [], new Map(), SW(1), far, sweepSrc);
ok(st.rules === "airdark-v3" && !st.cand.a && st.events.length === 1 && st.events[0].hex === "y", "a state from another rule set: watch list dropped, flags kept");

// helpers
ok(A.boxOf(48.5, 35.0) === "ukraine" && A.boxOf(24.0, 120.0) === "taiwan" && A.boxOf(51.5, -0.1) === null, "boxes: Ukraine, Taiwan Strait, not London");
const g = new Map([["32_52", [[32.1, 52.1, "OIXX", "Test field", 1]]]]);
ok(Math.abs(airfieldNm(g, 32.0, 52.0) - A.nm(32, 52, 32.1, 52.1)) < 0.01 && airfieldNm(g, 40, 40) === Infinity && airfieldNm(null, 1, 1) === null, "airfield distance from the OurAirports grid");

// v2: the coverage test (15 Dec 2026). A sweep takes ~300 s and asks the busiest circles first, so at its end most positions
// are 200-300 s old. v1 counted only positions under 120 s and so never saw any cell as covered.
{
  const t = SW(1), rows = crowd(32.0, 52.0, t - 280, 4);
  const c = A.coverage(rows, t, sweepSrc);
  ok((c.get("32_52") || 0) >= 3, "positions 280 s old at the end of a sweep still show the receivers are up", [...c]);
  ok(A.coverage(crowd(32.0, 52.0, t - 700, 4), t, sweepSrc).size === 0, "positions older than FRESH_S (600 s) do not count");
  ok(A.coverage(rows, t, sweepSrc, new Set()).size === 0, "aircraft carried on from the previous file (not in this sweep's replies) do not count");
  ok((A.coverage(rows, t, sweepSrc, new Set(rows.map((x) => x[0]))).get("32_52") || 0) === 4, "aircraft in this sweep's own replies count");
}
// the 15 Dec bug, end to end: the crowd's positions are 280 s old at each sweep's end. v2 flags; v1's 120 s never could.
{
  let st = A.emptyState();
  const x = base(SW(0) - 280);
  let prev = asMap([x, ...crowd(32.0, 52.0, SW(0) - 280)]);
  for (let i = 1; i <= 3; i++) {
    const t = SW(i), dr = A.dest(x[5], x[6], x[9], x[8] * (t - x[10]) / 3600);
    const now = asMap([...crowd(32.0, 52.0, t - 280), ...crowd(dr[0], dr[1], t - 280)]);
    st = A.step(st, prev, now, circles, i === 1 ? trackOf(x[0], x[5], x[6], x[10]) : new Map(), t, far, sweepSrc, { heard: new Set(now.keys()), dep: new Map([["73a001", ["OIII", "Tehran Mehrabad", 3, SW(0) - 3600, "extra"]]]) });
    prev = now;
  }
  ok(st.events.length === 1 && st.events[0].k === "quiet", "crowd heard 280 s before the end of each sweep: flagged (v1 never could)", st.events.length);
  ok(JSON.stringify(st.events[0].dep) === JSON.stringify(["OIII", "Tehran Mehrabad", 3, SW(0) - 3600]), "the flag keeps where the flight left from", st.events[0].dep);
  // follow-up checks
  const chk = A.toCheck(st, SW(3));
  ok(chk.length === 1 && chk[0].hex === "73a001", "a fresh flag is due a follow-up lookup");
  const nowMs = SW(3) * 1000;
  // the real 15 Dec answers (registration left out): SIF784 over the Gulf of Oman, AXB857 over the UAE
  const sif = { now: nowMs, ac: [{ hex: "73a001", type: "mode_s", flight: "SIF784  ", alt_baro: 3200, gs: 194, squawk: "4051", nic: 0, nac_p: 0, messages: 6614, seen: 0.1,
    lastPosition: { lat: 24.744316, lon: 56.611141, nic: 0, rc: 0, seen_pos: 794.5 } }] };
  let r = A.checkReply(sif, "73a001", 0, nowMs);
  ok(r.state === "no_position" && r.alt === 3200 && r.msgs === 6614 && r.nac_p === 0 && r.last_pos[0] === 24.7443 && r.last_pos[2] === SW(3) - 794 && !("reg" in r), "still transmitting, no position (SIF784, 15 Dec)", r);
  const axb = { now: nowMs, ac: [{ hex: "73a001", type: "mode_s", alt_baro: 34000, gs: 382, nac_p: 0, gpsOkBefore: SW(3) - 840, seen: 0, messages: 9381, lastPosition: { lat: 24.0792, lon: 55.0455, nic: 0, seen_pos: 841 } }] };
  r = A.checkReply(axb, "73a001", 0, nowMs);
  ok(r.state === "gps_lost" && r.gps_lost_t === SW(3) - 840, "readsb's GPS-lost marker: gps_lost with the time (AXB857, 15 Dec)", r);
  ok(A.checkReply({ now: nowMs, ac: [] }, "73a001", 1, nowMs).state === "silent", "not in the reply: silent (no receiver of that source hears it)");
  ok(A.checkReply({ ac: [{ hex: "73a001", lat: 32, lon: 54, seen_pos: 3, alt_baro: 30000 }] }, "73a001", 0, nowMs).state === "position", "heard with a fresh position");
  ok(A.checkReply({ ac: [{ hex: "73a001", alt_baro: "ground", seen: 30 }] }, "73a001", 0, nowMs).state === "ground", "on the ground");
  ok(A.checkReply({ ac: [{ hex: "73a001", lat: 32, lon: 54, seen_pos: 900 }] }, "73a001", 0, nowMs).state === "no_position", "a 15-minute-old position is not a position now");
  const ev = st.events[0];
  A.applyCheck(ev, A.checkReply(sif, "73a001", 0, nowMs));
  A.applyCheck(ev, A.checkReply({ ac: [{ hex: "73a001", alt_baro: "ground" }] }, "73a001", 0, nowMs + 600e3));
  ok(ev.chk.state === "ground" && ev.chk0.state === "no_position", "latest check kept, first 'still transmitting' answer kept too", { chk: ev.chk.state, chk0: ev.chk0.state });
  ok(A.toCheck(st, SW(3) + 60).length === 0 && A.toCheck(st, ev.chk.t + A.CHECK_EVERY_S).length === 1, "asked again only after CHECK_EVERY_S");
  const many = { cand: {}, events: [] };
  for (let i = 0; i < 12; i++) { many.cand["h" + i] = {}; many.events.push({ k: "quiet", hex: "h" + i, chk: i < 2 ? { t: SW(0) } : undefined }); }
  const due = A.toCheck(many, SW(10));
  ok(due.length === A.CHECK_MAX && !due.slice(0, A.CHECK_MAX - 2).some((e) => e.chk), "at most CHECK_MAX lookups a sweep, never-asked first", due.map((e) => e.hex));
  ok(A.toCheck({ cand: {}, events: [{ k: "quiet", hex: "zz" }] }, SW(1)).length === 0, "no lookups once watching has stopped (3 h)");
  ok(A.publish(st, "x", []).reasons.some((s) => /GPS/.test(s)), "published reasons include losing GPS while still transmitting");
}

// receiver gaps (15 Dec, product gap 4): every 1-degree cell of the boxes, covered or not by the rule's own test
{
  const cov = new Map([["32_52", 4], ["10_36", 2]]);
  const c = A.cells(cov), at = (la, lo) => c.find((x) => x[0] === la && x[1] === lo);
  const nBox = A.BOXES.reduce((s, b) => s + (Math.ceil(b[4]) - Math.floor(b[2])) * (Math.ceil(b[5]) - Math.floor(b[3])), 0);
  ok(c.length <= nBox && c.length > 1000 && new Set(c.map((x) => x[0] + "_" + x[1])).size === c.length, "one row per box cell, cells in two boxes once", c.length);
  ok(at(32, 52)[2] === 4 && at(32, 52)[3] === 1 && at(33, 53)[3] === 1, "a cell with COV_MIN heard is covered, and so are its neighbours");
  ok(at(10, 36)[2] === 2 && at(10, 36)[3] === 0 && at(35, 60)[3] === 0, "under COV_MIN or nothing heard: a receiver gap");
  // an open flag records whether receivers hear others where it would be now
  let st = A.emptyState();
  const x = row("73a00f", 32.0, 52.0, SW(0)), tr = trackOf("73a00f", 32.0, 52.0, SW(0));
  let prev = asMap([x, ...crowd(32.0, 52.0, SW(0))]);
  for (let i = 1; i <= 3; i++) {
    const t = SW(i), dr = A.dest(x[5], x[6], x[9], x[8] * (t - x[10]) / 3600);
    const now = asMap([...crowd(32.0, 52.0, t), ...crowd(dr[0], dr[1], t)]);
    st = A.step(st, prev, now, [[32, 52], [32, 54]], tr, t, far, sweepSrc); prev = now;
  }
  ok(st.events.length === 1 && st.events[0].dr_heard === true && Array.isArray(st.cells), "flag: others heard where it would be now", st.events[0]);
  const t4 = SW(4), now4 = asMap(crowd(32.0, 52.0, t4));   // nothing heard further east any more
  st = A.step(st, prev, now4, [[32, 52], [32, 54]], tr, t4, far, sweepSrc);
  ok(st.events[0].dr_heard === false, "the receivers there go quiet too: the flag says it is now in a receiver gap");
  ok(Array.isArray(A.publish(st, "x", []).cells) && A.publish(st, "x", []).cells.length === c.length, "the published file carries the cells");
}

// seven-day history for owner deep dives (sealed dark-history.json)
{
  const day = 86400, ev = (hex, t, o = {}) => ({ k: "quiet", hex, last_t: t - 900, t, ...o });
  let h = A.history(null, { events: [ev("aaa001", SW(0))], cand: { aaa001: {} }, cells: [[1, 2, 0, 0], [1, 3, 5, 1]] }, SW(0), { asked: 49, heard: 900 });
  ok(h.schema === "osap-airdark-history/1" && h.rules === A.RULES && Object.keys(h.events).length === 1 && h.sweeps.length === 1 && h.sweeps[0].join() === [SW(0), 49, 900, 1, 1, 1].join(), "first sweep: one flag, one sweep line [t, asked, heard, watched, open, gap cells]", h.sweeps[0]);
  h = A.history(h, { events: [ev("aaa001", SW(0), { misses: 5 })], cand: {} }, SW(0), { asked: 49, heard: 900 });
  ok(Object.keys(h.events).length === 1 && h.sweeps.length === 1 && h.events["aaa001-" + (SW(0) - 900)].misses === 5, "the same sweep written twice: one sweep line, the flag kept once in its latest form");
  h = A.history(h, { events: [ev("bbb002", SW(1))] }, SW(1), { asked: 49, heard: 880 });
  ok(Object.keys(h.events).length === 2 && h.sweeps.length === 2, "a flag that has left the 24 h file stays in the history");
  h = A.history(h, { events: [] }, SW(0) + 8 * day, { asked: 49, heard: 870 });
  ok(Object.keys(h.events).length === 0 && h.sweeps.length === 1, "older than seven days: dropped");
  const big = { events: Array.from({ length: A.HIST_MAX + 5 }, (_, i) => ev("c" + i, SW(0) + i)) };
  h = A.history(null, big, SW(0) + A.HIST_MAX + 5, null);
  ok(Object.keys(h.events).length === A.HIST_MAX && !h.events["c0-" + (SW(0) - 900)] && h.sweeps.length === 0, "at most HIST_MAX flags, oldest dropped first; no sweep line without a sweep");
  ok(!JSON.stringify(h).includes('"reg"'), "no registrations in the history");
}

console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
