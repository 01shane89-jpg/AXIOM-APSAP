// Aircraft gone quiet mid-flight near hot spots. Rules "airdark-v3", fixed and versioned so every flag can be explained. Run
// inside the live air traffic sweep (tools/refresh_air.mjs) from what it already collects: no extra requests to anyone.
//
// What a flag is: an aircraft that was broadcasting its own ADS-B position regularly, airborne, well clear of the ground or of
// any airfield, inside one of the hot-spot boxes below, that the next sweeps no longer hear although they asked the receivers
// around both its last position and where it would be now at its last course and speed, and those receivers were hearing
// other aircraft there at the same time.
// What it is not: proof of anything. A transponder can be switched off or set to stop broadcasting position lawfully (many
// military and state aircraft fly that way all the time), it can fail, an aircraft can drop below the receivers' line of
// sight or land at a strip not in the airfield list, and a volunteer receiver can drop out between sweeps.
//
// Method, per sweep (about every five minutes):
//   - coverage: a 1-degree cell is covered when COV_MIN or more other aircraft with ADS-B positions under FRESH_S old are heard
//     in it in this sweep's own replies (aircraft carried on from the previous file do not count). v2 (15 Dec 2026): v1 measured
//     FRESH_S = 120 s against the END of a sweep that takes about 300 s and asks the busiest circles first, so by then nearly
//     every position was older than 120 s, no cell anywhere counted as covered and nothing could be flagged. Ages are now
//     allowed up to FRESH_S = 600 s (the aggregators' own 300 s plus a whole sweep), and only this sweep's replies count;
//   - a candidate is an aircraft in the previous sweep, not in this one, whose last report was: from adsb.fi or adsb.lol (not
//     OpenSky's snapshot, not placed by receiver timing (MLAT) or relayed (TIS-B)), airborne at ALT_MIN feet or more and at
//     GS_MIN knots or more, inside a hot-spot box, not possibly landing (landing() below), with a kept flight of REG_PTS
//     positions or more over REG_MIN minutes or more (tools/air_tracks.mjs);
//   - possibly landing (v3, 16 Dec 2026): descending DESC_FPM ft a minute or more over its last few minutes with an airport
//     (large, medium or small in OurAirports) within reach of a normal descent from its height (REACH_NM_PER_KFT nm for every
//     1,000 ft, plus REACH_PAD_NM, at most REACH_MAX_NM), or below CLOSE_ALT ft within CLOSE_NM of a large or medium airport.
//     v2 dropped every aircraft within FIELD_NM 25 nm of ANY airfield at any height, heliports and farm strips included, so
//     real stops at cruise height over land could never be flagged (an airliner level at 35,000 ft is not landing at a
//     heliport). Backtest on the whole 14 Dec 2026 adsb.lol day, 5,960 in-flight silences of 10 min or more in the boxes:
//     v2 kept 50% of the aircraft heard again still flying and wrongly kept 1 of 42 that landed near where they went quiet;
//     v3 keeps 89% and wrongly keeps 5 of 42 (4 of them a military display team in level flight at 13,550 ft). Heliports and
//     seaplane bases no longer count;
//   - a sweep "should have heard it" when it asked a receiver circle covering both its last position and its dead-reckoned
//     position (last position moved on at its last ground speed and track), and both cells (or a neighbour) are covered;
//   - gone quiet: QUIET_MIN minutes or more since its last report with MISS_MIN or more such sweeps; it stays a candidate for
//     MAX_QUIET_H hours;
//   - heard again: a flagged aircraft that turns up again gets a "reappeared" event with the gap and the distance;
//   - still transmitting? (v2) after a flag, the sweep asks a source about that one aircraft (checkReply below): an aircraft
//     still sending altitude and speed with no position, or with readsb's "GPS lost" marker, lost its position, it did not go
//     silent (GPS jamming does this); one in no reply was heard by no receiver of that source. The answer goes on the event.
// Events are kept EVENT_KEEP_H hours. Registrations are not kept; call sign, type and the aggregator's own track link are.
export const RULES = "airdark-v3", SCHEMA = "osap-airdark/1";
export const COV_MIN = 3, FRESH_S = 600, ALT_MIN = 8000, GS_MIN = 150, REG_PTS = 3, REG_MIN = 10;
export const DESC_FPM = 300, REACH_NM_PER_KFT = 4, REACH_PAD_NM = 10, REACH_MAX_NM = 120, CLOSE_NM = 12, CLOSE_ALT = 15000, FIELD_SHOW_NM = 60;
export const QUIET_MIN = 10, MISS_MIN = 2, MAX_QUIET_H = 3, EVENT_KEEP_H = 24, MAX_EVENTS = 300, R_NM = 240;

// hot spots: [id, name, minLat, minLon, maxLat, maxLon]. Fixed list, named in every event; changing it changes RULES.
export const BOXES = [
  ["ukraine", "Ukraine, Black Sea and western Russia", 43.0, 22.0, 53.0, 42.0],
  ["baltic", "Baltic Sea and Kaliningrad", 53.5, 12.0, 60.5, 30.0],
  ["levant", "Eastern Mediterranean and the Levant", 29.0, 31.0, 37.5, 40.5],
  ["gulf", "Persian Gulf, Iraq and Iran", 23.0, 43.0, 38.0, 63.0],
  ["redsea", "Red Sea, Yemen and the Horn of Africa", 10.0, 36.0, 22.0, 51.0],
  ["kashmir", "India-Pakistan border and Kashmir", 29.0, 69.0, 37.0, 80.0],
  ["taiwan", "Taiwan Strait and around Taiwan", 20.0, 116.0, 27.0, 124.5],
  ["scs", "South China Sea", 5.0, 108.0, 20.0, 120.0],
  ["korea", "Korean Peninsula and the Sea of Japan approaches", 33.0, 124.0, 43.0, 132.5],
  ["caribbean", "Southern Caribbean and Venezuela", 8.0, -75.0, 16.0, -59.0],
];
export const REASONS = ["transponder switched off or set to stop broadcasting position (lawful in some cases; routine for many military and state flights)",
  "transponder failure", "flew below the receivers' line of sight, or landed at a strip, heliport or airfield not in the airfield list", "a volunteer receiver dropped out between sweeps",
  "lost its GPS position (jamming or interference) while still transmitting"];
export const CHECK_MAX = 8, CHECK_EVERY_S = 600; // follow-up lookups per sweep, and how often one event is asked about again

export function nm(a, b, c, d) {
  const r = Math.PI / 180, x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(x)));
}
export function dest(la, lo, brgDeg, dNm) {
  const r = Math.PI / 180, d = dNm / 3440.065, b = brgDeg * r, p1 = la * r, l1 = lo * r;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [+(p2 / r).toFixed(4), +((((l2 / r) + 540) % 360) - 180).toFixed(4)];
}
export function boxOf(la, lo) { const b = BOXES.find((x) => la >= x[2] && la <= x[4] && lo >= x[3] && lo <= x[5]); return b ? b[0] : null; }
const cellKey = (la, lo) => Math.floor(la) + "_" + Math.floor(lo);
export function coverage(rows, nowS, isSweepSrc, heard) {
  const c = new Map();
  for (const x of rows) {
    if (!Array.isArray(x) || !isSweepSrc(x[11]) || (x[14] & 10) || nowS - x[10] > FRESH_S) continue;
    if (heard && !heard.has(x[0])) continue; // carried on from the previous file: says nothing about receivers now
    const k = cellKey(x[5], x[6]); c.set(k, (c.get(k) || 0) + 1);
  }
  return c;
}
export function covered(cov, la, lo) {
  // the cell or one of its 8 neighbours: an aircraft near a cell edge is heard by the same receivers
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if ((cov.get(cellKey(la + i, lo + j)) || 0) >= COV_MIN) return true;
  return false;
}
/** Receiver picture inside the hot-spot boxes for one sweep: [[lat, lon, n, ok], ...] for every 1-degree cell in a box (south-west
    corner; n = aircraft heard fresh in the cell by this sweep's own replies; ok = 1 when the cell counts as covered by the
    same test the rule uses, the cell or a neighbour with COV_MIN or more). ok 0 is a receiver gap: an aircraft not heard
    there says little. Cells in two boxes are listed once. */
export function cells(cov) {
  const out = [], done = new Set();
  for (const b of BOXES) for (let la = Math.floor(b[2]); la < Math.ceil(b[4]); la++) for (let lo = Math.floor(b[3]); lo < Math.ceil(b[5]); lo++) {
    const k = la + "_" + lo; if (done.has(k)) continue; done.add(k); out.push([la, lo, cov.get(k) || 0, covered(cov, la + 0.5, lo + 0.5) ? 1 : 0]);
  }
  return out;
}
/** Possibly landing? x: its last row; pts: its kept flight [[t, lat, lon, alt, gnd], ...]; fieldNm(la, lo, maxRank, maxNm):
    distance to the nearest airfield of that rank or better (0 large, 1 medium, 2 small airport). -> { land: reason or null,
    fpm: descent in ft a minute over its last 3 to 12 minutes (null when not kept), field_nm: nearest airport of any size }.
    null when there is no airfield list (then nothing can be a candidate). */
export function landing(x, pts, fieldNm) {
  if (!fieldNm) return null;
  const alt = x[7], la = x[5], lo = x[6], t = x[10];
  const old = (pts || []).filter((p) => Array.isArray(p) && typeof p[3] === "number" && t - p[0] >= 180 && t - p[0] <= 720)[0];
  const fpm = old ? Math.round((old[3] - alt) / ((t - old[0]) / 60)) : null;
  const reach = Math.min(REACH_MAX_NM, (alt / 1000) * REACH_NM_PER_KFT + REACH_PAD_NM);
  const near = fieldNm(la, lo, 2, FIELD_SHOW_NM);
  if (near == null) return null;
  const out = { land: null, fpm, field_nm: isFinite(near) ? Math.round(near) : null };
  if (fpm != null && fpm >= DESC_FPM) {
    const d = near <= reach ? near : fieldNm(la, lo, 2, reach);
    if (d != null && d <= reach) out.land = "descending " + fpm + " ft/min with an airport " + Math.round(d) + " nm away";
  }
  if (!out.land && alt < CLOSE_ALT) {
    const d = fieldNm(la, lo, 1, CLOSE_NM);
    if (d != null && d < CLOSE_NM) out.land = "below " + CLOSE_ALT + " ft, " + Math.round(d) + " nm from a large or medium airport";
  }
  return out;
}
export function emptyState() { return { schema: "osap-airdark-state/1", rules: RULES, cand: {}, events: [] }; }

/** One sweep. st: state from the previous sweep (or emptyState()). prev, now: Map hex -> row (tools/air_rows.mjs FIELDS) of the
    previous and this sweep. circles: [[lat, lon], ...] receiver circles asked successfully this sweep. tracks: Map hex -> kept
    flight points [[t, lat, lon, alt, gnd], ...] from the previous sweep. fieldNm(la, lo, maxRank, maxNm): distance to the nearest airfield in nm (tools/air_tracks.mjs airfieldNm),
    or Infinity / null when the list is missing (then no aircraft is a candidate: the airfield test cannot be done).
    isSweepSrc(i): true for adsb.fi / adsb.lol rows. o (optional): { heard: Set of hex heard in this sweep's own replies (others
    in now were carried on), dep: Map hex -> [ident, name, nm, t] where the flight left from (tools/air_tracks.mjs) }.
    Returns the new state (events included). */
export function step(st, prev, now, circles, tracks, nowS, fieldNm, isSweepSrc, o = {}) {
  // new rules: candidates start fresh (they were picked by the old test), flags already raised are kept
  if (!st || st.rules !== RULES) st = { ...emptyState(), events: (st && Array.isArray(st.events) ? st.events : []) };
  const cov = coverage(now.values(), nowS, isSweepSrc, o.heard), cand = st.cand || {}, events = (st.events || []).filter((e) => nowS - e.t <= EVENT_KEEP_H * 3600);
  const asked = (la, lo) => circles.some((c) => nm(c[0], c[1], la, lo) <= R_NM);
  // new candidates: last sweep's aircraft not heard now
  for (const [h, x] of prev) {
    if (now.has(h) || cand[h]) continue;
    if (!isSweepSrc(x[11]) || (x[14] & 14) || typeof x[7] !== "number" || x[7] < ALT_MIN || !(x[8] >= GS_MIN) || typeof x[9] !== "number") continue;
    const box = boxOf(x[5], x[6]); if (!box) continue;
    const pts = (tracks && tracks.get(h)) || [];
    if (pts.length < REG_PTS || (pts[pts.length - 1][0] - pts[0][0]) / 60 < REG_MIN) continue;
    const L = landing(x, pts, fieldNm);
    if (!L || L.land) continue;
    cand[h] = { x: x.slice(), box, miss: 0, field_nm: L.field_nm, fpm: L.fpm, trail: pts.slice(-12).map((p) => [p[0], p[1], p[2], p[3]]) };
    const d = o.dep && o.dep.get(h); if (Array.isArray(d)) cand[h].dep = d.slice(0, 4);
  }
  for (const [h, c] of Object.entries(cand)) {
    const x = c.x, quietS = nowS - x[10];
    if (now.has(h)) {
      const ev = events.find((e) => e.hex === h && e.k === "quiet" && !e.back);
      if (ev) {
        const y = now.get(h);
        ev.back = { t: y[10], lat: y[5], lon: y[6], alt: y[7], gap_min: Math.round((y[10] - x[10]) / 60), nm: Math.round(nm(x[5], x[6], y[5], y[6])),
          cs: y[1] || null, sqk: y[12] || null, gs: typeof y[8] === "number" ? y[8] : null, mlat: !!(y[14] & 2) };
      }
      delete cand[h]; continue;
    }
    if (quietS > MAX_QUIET_H * 3600) { delete cand[h]; continue; }
    const dr = dest(x[5], x[6], x[9], x[8] * quietS / 3600);
    if (asked(x[5], x[6]) && asked(dr[0], dr[1]) && covered(cov, x[5], x[6]) && covered(cov, dr[0], dr[1])) c.miss++;
    if (!c.flagged && quietS >= QUIET_MIN * 60 && c.miss >= MISS_MIN) {
      c.flagged = true;
      events.push({ k: "quiet", hex: h, cs: x[1], type: x[3], desc: x[4], mil: !!(x[14] & 1), lat: x[5], lon: x[6], alt: x[7], gs: x[8], trk: x[9], sqk: x[12],
        last_t: x[10], t: nowS, box: c.box, field_nm: c.field_nm, ...(c.fpm != null ? { fpm: c.fpm } : {}), misses: c.miss, dr, trail: c.trail, src: x[11], ...(c.dep ? { dep: c.dep } : {}) });
    } else if (c.flagged) {
      const ev = events.find((e) => e.hex === h && e.k === "quiet" && !e.back); if (ev) { ev.misses = c.miss; ev.dr = dr; }
    }
    // open flag: are receivers hearing other aircraft where it would be now? false = a receiver gap there (says little)
    const ev = c.flagged && events.find((e) => e.hex === h && e.k === "quiet" && !e.back);
    if (ev) ev.dr_heard = covered(cov, dr[0], dr[1]);
  }
  events.sort((a, b) => b.t - a.t);
  return { schema: "osap-airdark-state/1", rules: RULES, cand, events: events.slice(0, MAX_EVENTS), cells: cells(cov) };
}
/** Events to ask about this sweep: gone quiet, not heard again, never asked or last asked CHECK_EVERY_S or more ago, still
    watched (a candidate); never-asked first, then the longest since asked; at most CHECK_MAX. */
export function toCheck(st, nowS) {
  const c = st.cand || {};
  return (st.events || []).filter((e) => e.k === "quiet" && !e.back && c[e.hex] && (!e.chk || nowS - e.chk.t >= CHECK_EVERY_S))
    .sort((a, b) => (a.chk ? a.chk.t : 0) - (b.chk ? b.chk.t : 0)).slice(0, CHECK_MAX);
}
/** One source's answer about one aircraft (readsb JSON from adsb.fi /api/v2/hex/<hex> or adsb.lol /v2/hex/<hex>), asked at
    nowMs -> { t, src, state, ... }. state: "silent" (no receiver of that source hears it), "no_position" (still transmitting,
    no position), "gps_lost" (still transmitting, readsb marks GPS lost), "position" (heard with a position: the next sweep
    marks it back), "ground" (reports being on the ground). Only what the answer says; nothing is guessed. */
export function checkReply(j, hex, srcIdx, nowMs) {
  const now = typeof j?.now === "number" ? j.now : nowMs, t = Math.round(nowMs / 1000);
  const a = Array.isArray(j?.ac) ? j.ac.find((x) => x && String(x.hex).toLowerCase() === hex) : null;
  if (!a) return { t, src: srcIdx, state: "silent" };
  const r = { t, src: srcIdx, seen_s: typeof a.seen === "number" ? Math.round(a.seen) : null };
  if (typeof a.messages === "number") r.msgs = a.messages;
  if (typeof a.alt_baro === "number") r.alt = Math.round(a.alt_baro);
  if (typeof a.gs === "number") r.gs = Math.round(a.gs);
  if (typeof a.nac_p === "number") r.nac_p = a.nac_p;
  if (typeof a.nic === "number") r.nic = a.nic;
  if (typeof a.gpsOkBefore === "number") r.gps_lost_t = Math.round(a.gpsOkBefore);
  const lp = a.lastPosition;
  if (lp && typeof lp.lat === "number" && typeof lp.lon === "number") r.last_pos = [+lp.lat.toFixed(4), +lp.lon.toFixed(4), typeof lp.seen_pos === "number" ? Math.round(now / 1000 - lp.seen_pos) : null];
  if (a.alt_baro === "ground") r.state = "ground";
  else if (typeof a.lat === "number" && typeof a.lon === "number" && typeof a.seen_pos === "number" && a.seen_pos <= 300) r.state = "position";
  else r.state = r.gps_lost_t ? "gps_lost" : "no_position";
  return r;
}
/** Put a check on its event: the latest answer in chk, and the first "still transmitting" answer kept in chk0. */
export function applyCheck(ev, r) {
  if (!ev || !r) return ev;
  if (!ev.chk0 && (r.state === "no_position" || r.state === "gps_lost")) ev.chk0 = r;
  ev.chk = r;
  return ev;
}
/** Seven-day history for owner deep dives (sealed dark-history.json, opened only through the locked path): every flag in its
    latest form (keyed by hex + last report time, so a flag rewritten each sweep stays one entry) and one line per sweep
    [t, circles asked, aircraft heard, being watched, open flags, receiver-gap cells]. The same sweep written twice adds
    nothing. Registrations are never kept (events carry none). */
export const HIST_DAYS = 7, HIST_MAX = 3000; // at most 3,000 flags kept (oldest dropped first), about 4 MB
export function history(h, st, nowS, sweep) {
  const keep = nowS - HIST_DAYS * 86400;
  const out = h && h.schema === "osap-airdark-history/1" ? h : { schema: "osap-airdark-history/1", events: {}, sweeps: [] };
  out.rules = RULES; out.days = HIST_DAYS;
  for (const e of st.events || []) if (e && e.hex && e.last_t) out.events[e.hex + "-" + e.last_t] = e;
  for (const [k, e] of Object.entries(out.events)) if (!e || e.t < keep) delete out.events[k];
  const ks = Object.keys(out.events); if (ks.length > HIST_MAX) ks.sort((a, b) => out.events[a].t - out.events[b].t).slice(0, ks.length - HIST_MAX).forEach((k) => delete out.events[k]);
  const t = Math.round(nowS);
  if (sweep && !out.sweeps.some((x) => x[0] === t)) {
    out.sweeps.push([t, sweep.asked | 0, sweep.heard | 0, Object.keys(st.cand || {}).length,
      (st.events || []).filter((e) => e.k === "quiet" && !e.back).length, (st.cells || []).filter((c) => c[3] === 0).length]);
  }
  out.sweeps = out.sweeps.filter((x) => x[0] >= keep).sort((a, b) => a[0] - b[0]);
  return out;
}
// the published file: the events, the boxes and the rules, nothing about candidates not yet flagged
export function publish(st, built, sources) {
  return { schema: SCHEMA, rules: RULES, built, boxes: BOXES.map((b) => ({ id: b[0], name: b[1], bbox: [b[3], b[2], b[5], b[4]] })),
    thresholds: { COV_MIN, FRESH_S, ALT_MIN, GS_MIN, DESC_FPM, REACH_NM_PER_KFT, REACH_PAD_NM, REACH_MAX_NM, CLOSE_NM, CLOSE_ALT, REG_PTS, REG_MIN, QUIET_MIN, MISS_MIN, MAX_QUIET_H, EVENT_KEEP_H, CHECK_MAX, CHECK_EVERY_S },
    reasons: REASONS, sources, watching: Object.keys(st.cand || {}).length, events: st.events || [], cells: st.cells || [] };
}
