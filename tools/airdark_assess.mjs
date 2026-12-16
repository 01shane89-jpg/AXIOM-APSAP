// Did an aircraft that went quiet CHOOSE to stop transmitting? Tests and a PROPOSED grade for every gone-quiet flag
// (tools/airdark_lib.mjs), plus the likely area it flew over while quiet. Rules "airdark-assess-v1" (16 Dec 2026).
//
// Why these tests: a whole day of world traffic (adsb.lol history, 14 Dec 2026, 56,526 aircraft) had 35,694 mid-flight
// silences of 10 min or more at 8,000 ft or more. Receiver gaps, MLAT-only aircraft, silences shared by several aircraft at
// once (GPS interference: the aircraft keeps transmitting without a position) and spots where many aircraft go quiet left
// 4. So a grade above Low has to be earned by ruling each of those out with data, never asserted.
//
// The grade is a PROPOSAL ("status: proposed"). It never makes anything final: only the owner's own decision does. It says
// nothing about why a crew or operator did it: a High grade means every explanation the data can test was ruled out, not that
// intent is proven (a transponder fault looks the same from outside, and many state aircraft fly with it off as routine).
//
// Tests, each [state, detail] with state "pass" (rules that explanation out), "fail" (that explanation fits) or "unknown":
//   cov    receivers heard COV_BAND_MIN or more other aircraft at the same or a LOWER altitude (lower is harder to hear) in the
//          1-degree cell (or a neighbour) of its last position AND of where it would be now. fail = receiver gap. Tested
//          while the flag is open (a receiver picture is of now) and kept once it is heard again.
//   still  the follow-up lookup (airdark_lib checkReply): pass = no receiver hears it at all; fail = still transmitting without
//          a position, GPS lost, heard with a position, or on the ground; unknown = not asked yet.
//   shared another aircraft went quiet within SHARED_NM and SHARED_S of it. fail = something there hit several aircraft.
//   hot    HOT_MIN or more other aircraft went quiet (with receivers hearing others) in the same 1-degree cell in the last
//          HOT_DAYS days. fail = a recurring spot (interference or terrain), not this aircraft.
//   gnss   OSAP's own GPS-interference cells (tools/gnss.mjs, last 24 h) at its last position and where it would be.
//          fail = interference graded there; unknown = too few aircraft there to judge.
//   phase  level or climbing, not descending toward an airfield: fail = descending PHASE_FT or more over its last 10 min
//          within PHASE_NM of an airfield (it may have landed).
//   back   when heard again: pass = the distance fits its speed (it kept flying); fail = it did not (landed, or a different
//          aircraft); unknown = not heard again yet.
// Extra signs (raise the grade, never needed): call sign or squawk different when heard again; heard again placed by
// receiver timing (MLAT) only, so its ADS-B Out stopped while its transponder kept answering; quiet the same way before.
//
// Grade: High = cov, still, shared, hot, gnss and phase all pass, back is not fail, and quiet HIGH_MIN min or more or an extra
// sign. Moderate = none of those fail, at most one unknown, back not fail. Low = anything else.
//
// Area while quiet: heard again -> ellipses with the last fix and the point heard again as their two ends. The outer one is
// the furthest it could fly in the gap at AREA_K times the fastest of its speed before, after and across the gap; the
// likely one is the path length at the average of its speeds before and after (an aircraft that flew on straight at the
// same speed gives a thin likely corridor; one that wandered gives a wide one). Backtest (14 Dec 2026, adsb.lol history,
// 10,241 gaps of 20 to 90 min cut out of fully heard ADS-B flights): the likely corridor held the whole real path 89.9 to
// 92.2% of the time, the outer one 99.4 to 99.9%; likely half-width median about 10% of the gap's straight length (14.7 nm
// on 20 min, 68 nm on 90 min). Real paths: half stay within 4% of the straight length of the line, 9 in 10 within 13%. Not heard again -> a fan from the last fix, FAN_DEG
// either side of its last track, out to AREA_K times its speed for the time quiet. Polygons as [[lat, lon], ...].
import { nm, dest } from "./airdark_lib.mjs";

export const ASSESS = "airdark-assess-v1";
export const COV_BAND_MIN = 2, BAND_FT = 2000, SHARED_NM = 81, SHARED_S = 900, HOT_MIN = 3, HOT_DAYS = 7, HOT_CAP = 40;
export const PHASE_FT = 1500, PHASE_NM = 60, HIGH_MIN = 20, KEPT_LO = 0.6, KEPT_HI = 1.3, AREA_K = 1.05, FAN_DEG = 30, POLY_N = 36;
const MLAT = 2, GROUND = 4, TISB = 8;
const ck = (la, lo) => Math.floor(la) + "_" + Math.floor(lo);
const cellsNear = (la, lo) => { const o = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) o.push(ck(la + i, lo + j)); return o; };
const S = (t, k) => (t && t[k] ? t[k][0] : "unknown");

/** Others heard fresh by this sweep's own replies at or below altFt (+BAND_FT) around (la, lo): the most in any of the 9 cells. */
export function heardBelow(rows, nowS, isSweepSrc, heard, hex, la, lo, altFt, freshS) {
  const want = new Set(cellsNear(la, lo)), n = new Map();
  for (const x of rows) {
    if (!Array.isArray(x) || x[0] === hex || !isSweepSrc(x[11]) || (x[14] & (MLAT | TISB)) || nowS - x[10] > freshS) continue;
    if (heard && !heard.has(x[0])) continue;
    const alt = x[14] & GROUND ? 0 : x[7]; if (typeof alt !== "number" || alt > altFt + BAND_FT) continue;
    const k = ck(x[5], x[6]); if (want.has(k)) n.set(k, (n.get(k) || 0) + 1);
  }
  return Math.max(0, ...n.values());
}
/** Remember silences heard against others (a candidate's first covered miss): st.sil[cell] = [[t, hex], ...], HOT_DAYS kept. */
export function noteSilences(st, nowS) {
  const sil = (st.sil = st.sil || {}), cut = nowS - HOT_DAYS * 86400;
  for (const [h, c] of Object.entries(st.cand || {})) {
    if (c.noted || !(c.miss >= 1)) continue;
    c.noted = 1; const k = ck(c.x[5], c.x[6]); (sil[k] = sil[k] || []).push([c.x[10], h]);
  }
  for (const k of Object.keys(sil)) { sil[k] = sil[k].filter((e) => e[0] >= cut).slice(-HOT_CAP); if (!sil[k].length) delete sil[k]; }
  return sil;
}
function gnssAt(sum, level, la, lo) {
  const v = sum && sum[ck(la, lo)]; return v ? level(v[0], v[1]) : null; // null = too few aircraft; "ok"; low / medium / high
}
export function bearing(a, b, c, d) {
  const r = Math.PI / 180, y = Math.sin((d - b) * r) * Math.cos(c * r), x = Math.cos(a * r) * Math.sin(c * r) - Math.sin(a * r) * Math.cos(c * r) * Math.cos((d - b) * r);
  return ((Math.atan2(y, x) / r) + 360) % 360;
}
/** The likely area while quiet: corridor (heard again) or fan (still quiet at nowS). */
export function area(e, nowS) {
  const b = e.back;
  if (b) {
    const dtH = Math.max(1, b.t - e.last_t) / 3600, D = nm(e.lat, e.lon, b.lat, b.lon), brg = bearing(e.lat, e.lon, b.lat, b.lon);
    const vAvg = typeof b.gs === "number" && e.gs ? (e.gs + b.gs) / 2 : e.gs || D / dtH, vMax = Math.max(e.gs || 0, b.gs || 0, D / dtH);
    const ell = (L2) => {
      L2 = Math.max(D * 1.02, L2); const a = L2 / 2, c = D / 2, bb = Math.sqrt(Math.max(0, a * a - c * c)), mid = dest(e.lat, e.lon, brg, c), poly = [];
      for (let i = 0; i < POLY_N; i++) { const th = (2 * Math.PI * i) / POLY_N, x = a * Math.cos(th), y = bb * Math.sin(th); poly.push(dest(mid[0], mid[1], brg + (Math.atan2(y, x) * 180) / Math.PI, Math.hypot(x, y))); }
      return { poly, half: Math.round(bb), len: Math.round(L2) };
    };
    const out = ell(AREA_K * vMax * dtH), lik = ell(vAvg * dtH);
    return { kind: "corridor", poly: out.poly, half_width_nm: out.half, length_nm: out.len, k: AREA_K, likely_poly: lik.poly, likely_half_nm: lik.half };
  }
  const q = Math.max(0, nowS - e.last_t) / 3600, R = AREA_K * (e.gs || 0) * q, poly = [[e.lat, e.lon]];
  for (let i = 0; i <= 12; i++) poly.push(dest(e.lat, e.lon, e.trk - FAN_DEG + (2 * FAN_DEG * i) / 12, R));
  return { kind: "fan", poly, radius_nm: Math.round(R), deg: FAN_DEG, k: AREA_K };
}
/** Grade from the tests and extra signs. */
export function grade(t, extras, quietMin) {
  const core = ["cov", "still", "shared", "hot", "gnss", "phase"];
  if (S(t, "back") === "fail" || core.some((k) => S(t, k) === "fail")) return "Low";
  const unk = core.filter((k) => S(t, k) === "unknown").length;
  if (unk === 0 && (quietMin >= HIGH_MIN || extras.length)) return "High";
  return unk <= 1 ? "Moderate" : "Low";
}
/** Assess every gone-quiet event in st (after airdark.step and the follow-up checks). rows: this sweep's rows (iterable).
    o: { heard: Set, isSweepSrc(i), freshS, fieldNm(la, lo), gnss: gnss.sum(hours), level: gnss.level }. Sets ev.assess. */
export function assess(st, rows, nowS, o = {}) {
  const list = [...rows], sil = noteSilences(st, nowS), evs = (st.events || []).filter((e) => e.k === "quiet");
  const src = o.isSweepSrc || (() => true), fresh = o.freshS || 600, lvl = o.level || (() => null);
  for (const e of evs) {
    const prevT = (e.assess && e.assess.tests) || {}, t = {}, extras = [], b = e.back, quietMin = Math.round(((b ? b.t : nowS) - e.last_t) / 60);
    if (!b) {
      const dr = Array.isArray(e.dr) ? e.dr : [e.lat, e.lon];
      const n1 = heardBelow(list, nowS, src, o.heard, e.hex, e.lat, e.lon, e.alt, fresh), n2 = heardBelow(list, nowS, src, o.heard, e.hex, dr[0], dr[1], e.alt, fresh);
      t.cov = n1 >= COV_BAND_MIN && n2 >= COV_BAND_MIN ? ["pass", n1 + " and " + n2 + " other aircraft at or below its height heard at its last position and where it would be"] :
        ["fail", "only " + Math.min(n1, n2) + " other aircraft at or below its height heard: a receiver gap"];
      if (S(prevT, "cov") === "fail" && t.cov[0] === "pass") t.cov = prevT.cov; // a gap seen once stays on the record
    } else t.cov = prevT.cov || ["unknown", "not tested before it was heard again"];
    const c = e.chk0 || e.chk;
    t.still = !c ? ["unknown", "not asked yet"] : c.state === "silent" ? ["pass", "no receiver hears it at all"] :
      ["fail", c.state === "position" ? "heard with a position" : c.state === "ground" ? "reports being on the ground" : "still transmitting without a position"];
    const others = new Set();
    for (const [h, x] of Object.entries(st.cand || {})) if (h !== e.hex && x.miss >= 1 && Math.abs(x.x[10] - e.last_t) <= SHARED_S && nm(x.x[5], x.x[6], e.lat, e.lon) <= SHARED_NM) others.add(h);
    for (const x of evs) if (x.hex !== e.hex && Math.abs(x.last_t - e.last_t) <= SHARED_S && nm(x.lat, x.lon, e.lat, e.lon) <= SHARED_NM) others.add(x.hex);
    t.shared = S(prevT, "shared") === "fail" && !others.size ? prevT.shared : others.size ? ["fail", others.size + " other aircraft went quiet nearby at the same time"] :
      ["pass", "no other aircraft went quiet within " + SHARED_NM + " nm and " + SHARED_S / 60 + " min"];
    const hk = new Set((sil[ck(e.lat, e.lon)] || []).filter((x) => x[1] !== e.hex && x[0] < e.last_t - SHARED_S).map((x) => x[1])).size;
    t.hot = [hk >= HOT_MIN ? "fail" : "pass", hk + " other aircraft went quiet in this 1-degree cell in the " + HOT_DAYS + " days before"];
    const to = b ? [b.lat, b.lon] : Array.isArray(e.dr) ? e.dr : [e.lat, e.lon];
    const g = [gnssAt(o.gnss, lvl, e.lat, e.lon), gnssAt(o.gnss, lvl, to[0], to[1])], bad = g.filter((x) => x && x !== "ok");
    t.gnss = bad.length ? ["fail", "GPS interference graded " + bad.join(" / ") + " there"] : g[0] === "ok" && g[1] === "ok" ? ["pass", "no GPS interference measured there"] :
      ["unknown", "too few aircraft there to judge GPS interference"];
    const tr = (e.trail || []).filter((p) => Array.isArray(p) && typeof p[3] === "number"), old = tr.filter((p) => p[0] <= e.last_t - 540).pop();
    const desc = old && typeof e.alt === "number" ? old[3] - e.alt : 0, fld = o.fieldNm ? o.fieldNm(e.lat, e.lon) : e.field_nm;
    t.phase = !old ? ["unknown", "too little of its flight kept"] : desc >= PHASE_FT && fld != null && fld <= PHASE_NM ? ["fail", "descending " + desc + " ft in its last 10 min, " + Math.round(fld) + " nm from an airfield"] :
      ["pass", desc >= PHASE_FT ? "descending, but " + Math.round(fld) + " nm from any airfield" : "level or climbing"];
    if (b) {
      const h = Math.max(1, b.t - e.last_t) / 3600, r = e.gs ? b.nm / h / e.gs : 0;
      t.back = r >= KEPT_LO && r <= KEPT_HI ? ["pass", "heard again " + b.nm + " nm on after " + b.gap_min + " min: it kept flying"] : ["fail", "heard again " + b.nm + " nm away after " + b.gap_min + " min: does not fit its speed"];
      if (b.cs && e.cs && String(b.cs).trim() !== String(e.cs).trim()) extras.push("call sign changed (" + String(e.cs).trim() + " to " + String(b.cs).trim() + ")");
      if (b.sqk && e.sqk && b.sqk !== e.sqk) extras.push("squawk changed (" + e.sqk + " to " + b.sqk + ")");
      if (b.mlat) extras.push("heard again by receiver timing only (MLAT): its ADS-B Out was off while its transponder kept answering");
    } else t.back = ["unknown", "not heard again yet"];
    const before = (st.events || []).filter((x) => x !== e && x.hex === e.hex && x.k === "quiet" && x.last_t < e.last_t && x.assess && x.assess.grade !== "Low").length;
    if (before) extras.push("went quiet the same way " + before + " time" + (before > 1 ? "s" : "") + " before");
    e.assess = { v: ASSESS, status: "proposed", grade: grade(t, extras, quietMin), quiet_min: quietMin, tests: t, extras, area: area(e, nowS) };
  }
  return st;
}
