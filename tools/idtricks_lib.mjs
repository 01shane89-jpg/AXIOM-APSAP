// Identity tricks (rules "idtrick-v4", owner 16 Dec 2026, idea 2 of 7: "Flag a ship ID heard in two places at once, positions
// that jump impossibly, and aircraft or ships that change callsign or ID mid-trip. Spoofing is the more common way to hide now.")
// Pure rules, no network: tools/refresh_air.mjs and tools/refresh_darkships.mjs call them once a sweep with what they already
// heard, and write the events to ids.json on their own live branch, sealed (tools/locked.mjs "idtricks", owner only, not
// grantable). The page is assets/osap-idtricks.js.
//
// What is flagged, and what each one is NOT:
//   two_places      (aircraft, ships) the same ICAO address / MMSI reported at two positions too far apart for the time between
//                   them, inside one sweep: TWO_AIR_NM / TWO_SEA_KM apart within TWO_AIR_S / TWO_SEA_S. Possible: a cloned or
//                   shared ID, a spoofed position, or a receiver/aggregator error. MLAT and TIS-B positions are left out (they
//                   are computed by others, not broadcast).
//   jump            (aircraft) between two sweeps the same address moved faster than any aircraft flies: JUMP_AIR_KT or more over
//                   JUMP_AIR_NM or more, at least JUMP_AIR_S apart. Ships' jumps are dark-v2's own "jump" events
//                   (tools/darkships_lib.mjs), not repeated here.
//   cs_change       (aircraft) the call sign changed between two sweeps while airborne (both at or above CS_ALT ft, within
//                   CS_GAP_S, no jump): it can be ordinary (a flight renumbered, a ferry leg), and it is said so. idtrick-v3
//                   takes a closer look at each one (closerLook below).
//   hex_change      (aircraft, idtrick-v3) an address stopped being heard and a new address with the same call sign turned up
//                   where the first one should have been by then (HEX_NM plus HEX_PCT of the distance flown, within HEX_ALT ft):
//                   a replaced or re-set transponder, a data error, or one aircraft taking another ID.
//   id_change       (ships) the same MMSI now sends a different name or IMO than it sent within ID_KEEP_D days (both set):
//                   renamed, a swapped transponder, or a typo in the set's static data.
//   imo_two_mmsi    (ships) one IMO number sent from two different MMSIs within ID_KEEP_D days: a ship changed MMSI (reflagged),
//                   or one ship is using another's IMO. A known pattern of the "dark fleet" and also an ordinary reflagging.
// Every event is information, never a finding or a grade: it says what was reported, from which source, and the possible
// reasons, not ranked. Events are kept KEEP_H hours (at most MAX_EVENTS), deduplicated by key.
//
// The closer look (idtrick-v3, owner 1 Jan 2027: "can we add this closer look to our identity tricks feature?"). Five checks on
// every call sign change; each answers "odd", "ok" or "none" (could not be checked), with the numbers it used. They say what
// stands out, never why, and the count of odd ones is not a grade:
//   id     does another aircraft send either of the two call signs in the same sweep (a swap)?
//   track  is the new position one the aircraft could reach at its own reported speed (TRACK_KT over it is odd)?
//   gap    did sweeps that asked receivers around it, and heard other aircraft there, not hear it in between (GAP_MISS or more)?
//          Time in which nobody was asked is not a gap and is said so. Aircraft lost at or above CS_ALT are remembered for
//          LOST_S (ids.json "lost"), so a change across a gap is seen at all; v2 dropped those.
//   turn   did its course change by TURN_DEG or more between the two reports?
//   fit    does the new call sign fit the aircraft? Odd: another registration than its own; another operator's three-letter code;
//          a code whose other aircraft in this sweep (FIT_N or more) are all of a very different size (light or helicopter against
//          airliner), or none of them military when this one is (and the reverse). The comparison is with what is flying now, not
//          with a fleet list.
//
// Receiver mix-ups (idtrick-v4, 2 Jan 2027). Replaying 100 live sweeps showed 45 call sign changes, and 37 of them were not changes
// at all: a second aircraft whose address differs by one or two bits was flying within 300 nm with the "new" call sign, and the
// first one usually had its own back in the next sweep. One damaged bit in a message is enough for a receiver to file it under the
// neighbour's address. So when an aircraft at most MIX_BITS bits away and MIX_NM off sends either call sign in this sweep or sent
// it in the last one, the event is kept and carries mix { id, cs, bits, nm }, and that borrowed call sign does not make "id" or
// "fit" stand out. Position, gap and turn are still judged, and so is any other aircraft with the same call sign.
//
// Planted case (PLANTED): a made-up aircraft and ship (stand-in ids) that do each trick once; proof() must flag every one and
// must flag nothing on the same traffic with the tricks taken out. tools/idtricks_proof.mjs runs it in both jobs and turns the
// run red when it fails.
import { nm as gcNm, dest, coverage, covered, R_NM } from "./airdark_lib.mjs";
export const RULES = "idtrick-v4", SCHEMA = "osap-idtricks/1";
export const TWO_AIR_NM = 60, TWO_AIR_S = 90, TWO_SEA_KM = 20, TWO_SEA_S = 600, TWO_SEA_KN = 60;
export const JUMP_AIR_KT = 1300, JUMP_AIR_NM = 40, JUMP_AIR_S = 60, CS_ALT = 10000, CS_GAP_S = 1200;
export const LOST_S = 1800, LOST_MAX = 3000, TRACK_KT = 150, GAP_MISS = 2, TURN_DEG = 60, FIT_N = 8, HEX_NM = 10, HEX_PCT = 0.1, HEX_ALT = 3000;
export const MIX_BITS = 2, MIX_NM = 500; // two aircraft one receiver can hear at cruise height: about 250 nm each way
export const ID_KEEP_D = 7, KEEP_H = 72, MAX_EVENTS = 400, MAX_MEM = 60000;
const HEX = /^[0-9a-f]{6}$/, MMSI = /^[2-7]\d{8}$/;
export const REASONS = {
  two_places: "a cloned or shared ID, a spoofed position, or a receiver or aggregator error",
  jump: "a spoofed or false position, a cloned ID, or a receiver or aggregator error",
  cs_change: "a receiver mixing up two nearly identical addresses, a renumbered or continuing flight, a ferry or positioning leg, a crew entry error, or an aircraft hiding its flight",
  hex_change: "a replaced or re-set transponder, a second aircraft using the same call sign, a receiver or aggregator error, or an aircraft taking another ID",
  id_change: "a renamed or resold ship, a transponder moved from another ship, or an entry error in the set's static data",
  imo_two_mmsi: "a reflagged ship with a new MMSI, one ship using another's IMO, or an entry error",
};
const r = (x, d = 4) => Math.round(x * 10 ** d) / 10 ** d;
export function nm(a, b, c, d) {
  const k = Math.PI / 180, x = Math.sin(((c - a) * k) / 2), y = Math.sin(((d - b) * k) / 2);
  return 6875.5 * Math.asin(Math.sqrt(x * x + Math.cos(a * k) * Math.cos(c * k) * y * y));
}
const km = (a, b, c, d) => nm(a, b, c, d) * 1.852;
// idtrick-v2 (17 Dec 2026): some sources pass AIS's "@" name padding through as a trailing "0" ("TSIRKON 0", "FINLANDIA0"), so
// a ship heard from two sources would look renamed every sweep; zeros right after a letter at the end are padding, not name
const normName = (s) => String(s || "").toUpperCase().replace(/@+$/, "").replace(/[^A-Z0-9]+/g, " ").trim().replace(/([A-Z])\s*0+$/, "$1");
const fin = (x) => typeof x === "number" && isFinite(x);

export function emptyState() { return { schema: "osap-idtricks-state/1", rules: RULES, events: [] }; }
export function keyOf(e) { return [e.k, e.kind, e.id, e.t].join("|"); }
/** add new events (dropping repeats), keep KEEP_H hours and MAX_EVENTS, newest first */
export function keep(old, add, nowS) {
  const seen = new Set(), out = [];
  for (const e of add.concat(old || [])) {
    const k = keyOf(e); if (seen.has(k) || nowS - e.t > KEEP_H * 3600) continue;
    seen.add(k); out.push(e);
  }
  return out.sort((a, b) => b.t - a.t).slice(0, MAX_EVENTS);
}

/* ---------- aircraft (rows in tools/air_rows.mjs FIELDS order) ---------- */
// [0 hex, 1 cs, 2 reg, 3 t, 4 desc, 5 lat, 6 lon, 7 alt, 8 gs, 9 trk, 10 pos time (s), 11 src, 12 sqk, 13 cat, 14 fl]
const broadcast = (x) => Array.isArray(x) && HEX.test(String(x[0])) && fin(x[5]) && fin(x[6]) && fin(x[10]) && !((x[14] | 0) & (2 | 8));
const csOf = (x) => { const c = String((x && x[1]) || "").trim().toUpperCase(); return /[A-Z1-9]/.test(c) && !/@/.test(c) ? c : ""; };
const bare = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
/** the three-letter operator code of an airline-style call sign (three letters, then a digit), or "" */
export const opOf = (c) => { const m = /^([A-Z]{3})\d[A-Z0-9]{0,4}$/.exec(bare(c)); return m ? m[1] : ""; };
/** a registration other than the aircraft's own? Same country mark and length as its own registration, different characters */
export function otherReg(cs, reg) {
  const c = bare(cs), r0 = String(reg || "").toUpperCase(), own = bare(r0);
  if (!c || !own || c === own || opOf(c)) return false;
  if (/^N\d/.test(own)) return /^N\d{1,5}[A-Z]{0,2}$/.test(c);
  const mark = r0.includes("-") ? bare(r0.split("-")[0]) : "";
  return !!mark && c.length === own.length && c.startsWith(mark);
}
const sizeOf = (x) => { const c = x[13]; return c === "A1" || c === "A7" ? "small" : /^A[345]$/.test(c || "") ? "large" : c === "A2" ? "mid" : ""; };
const SIZE = { small: "a light aircraft or helicopter", large: "airliner-sized" };
const turnOf = (a, b) => (fin(a) && fin(b) ? Math.abs(((b - a + 540) % 360) - 180) : null);
function fitCheck(p, x, others) {
  const to = csOf(x), from = csOf(p), a = opOf(from), b = opOf(to), reg = x[2] || p[2], n = others.length, odd = [];
  if (otherReg(to, reg)) odd.push("the new call sign is a registration, but this aircraft's own is " + reg);
  if (a && b && a !== b) odd.push("operator code changed from " + a + " to " + b);
  if (b && n >= FIT_N) {
    const z = sizeOf(x), zs = others.map(sizeOf).filter(Boolean), mil = (x[14] | 0) & 1, nm1 = others.filter((y) => (y[14] | 0) & 1).length;
    if (SIZE[z] && zs.length >= FIT_N && zs.every((q) => SIZE[q] && q !== z)) odd.push("it is " + SIZE[z] + ", while the " + zs.length + " other aircraft using " + b + " now are not");
    if (mil && nm1 === 0) odd.push("listed as military, while none of the " + n + " others using " + b + " now are");
    if (!mil && nm1 === n) odd.push("not listed as military, while all " + n + " others using " + b + " now are");
  }
  if (odd.length) return ["fit", "odd", odd.join("; ")];
  if (bare(to) === bare(reg) && bare(reg)) return ["fit", "ok", "the new call sign is its own registration"];
  if (a && a === b) return ["fit", "ok", "same operator code (" + a + "), new flight number"];
  if (b && n >= FIT_N) return ["fit", "ok", "fits the " + n + " others using " + b + " now"];
  return ["fit", "none", "no operator code or registration to compare"];
}
/** how many of the 24 address bits differ */
export function bitsApart(a, b) { let v = parseInt(a, 16) ^ parseInt(b, 16), n = 0; for (; v; v >>>= 1) n += v & 1; return n; }
/** the aircraft whose message was probably filed under x's address: nearly the same address, near enough for one receiver, and it
    sends (or sent in the last sweep) the call sign x had or has. The nearest address wins. null = none */
function mixUp(x, calls, cx) {
  let best = null;
  for (const c of calls) for (const m of [cx && cx.byCs, cx && cx.wasCs]) for (const y of (m && m.get(c)) || []) {
    const bits = bitsApart(y[0], x[0]), d = nm(y[5], y[6], x[5], x[6]);
    if (bits && bits <= MIX_BITS && d <= MIX_NM && (!best || bits < best.bits)) best = { id: y[0], cs: c, bits, nm: Math.round(d) };
  }
  return best;
}
/** The closer look at one call sign change. p, x: the rows before and after; miss: sweeps that should have heard it in between and
    did not; cx: { byCs: Map call sign -> [rows], byOp: Map operator code -> [rows] } of this sweep; mix: mixUp's answer.
    -> [[check, answer, why], ...] */
export function closerLook(p, x, miss, cx, mix = null) {
  const L = [], from = csOf(p), to = csOf(x), dt = x[10] - p[10], d = nm(p[5], p[6], x[5], x[6]), min = Math.round(dt / 60);
  const oth = [from, to].map((c) => [c, ((cx && cx.byCs.get(c)) || []).filter((y) => y[0] !== x[0] && !(mix && y[0] === mix.id))]).filter((q) => q[0] && q[1].length);
  L.push(oth.length ? ["id", "odd", oth.map((q) => q[0] + " is also sent by " + q[1].slice(0, 3).map((y) => y[0].toUpperCase()).join(", ")).join("; ")]
    : mix ? ["id", "ok", mix.cs + " belongs to " + mix.id.toUpperCase() + ", " + mix.nm + " nm away, whose address differs by " + (mix.bits === 1 ? "one bit" : mix.bits + " bits") + ": most likely a receiver mixed the two up"]
    : ["id", "ok", "same address throughout, and no other aircraft heard with either call sign"]);
  const gs = Math.max(fin(p[8]) ? p[8] : 0, fin(x[8]) ? x[8] : 0), kt = d / (dt / 3600);
  L.push(!gs || dt < JUMP_AIR_S ? ["track", "none", gs ? "reports too close together to tell" : "no speed reported"]
    : ["track", kt > gs + TRACK_KT ? "odd" : "ok", Math.round(d) + " nm in " + (min || 1) + " min needs " + Math.round(kt) + " kt, it reported " + gs + " kt"]);
  L.push(miss >= GAP_MISS ? ["gap", "odd", "not heard for " + min + " min, although " + miss + " sweeps asked there and heard others"]
    : miss ? ["gap", "ok", "missed by one sweep, " + min + " min between reports"] : ["gap", "ok", min + " min between reports, no sweep asked there and missed it"]);
  const tn = turnOf(p[9], x[9]);
  L.push(tn == null ? ["turn", "none", "no course reported"] : ["turn", tn >= TURN_DEG ? "odd" : "ok", "course changed by " + Math.round(tn) + "\u00b0 (" + p[9] + "\u00b0 to " + x[9] + "\u00b0)"]);
  L.push(mix ? ["fit", "none", "not compared, because " + mix.cs + " is most likely the other aircraft's"] : fitCheck(p, x, ((cx && cx.byOp.get(opOf(to))) || []).filter((y) => y[0] !== x[0])));
  return L;
}
/** Aircraft lost in flight, remembered for LOST_S: { hex: [row, missed sweeps] }. An aircraft counts as missed by a sweep only when
    a circle asked covers its last position and where it would be now, and others were heard at both. Returns a new object. */
export function lostStep(lost, prev, now, circles, heard, nowS) {
  const out = {}, cov = coverage(now.values(), nowS, () => true, heard);
  const asked = (la, lo) => (circles || []).some((c) => gcNm(c[0], c[1], la, lo) <= R_NM);
  const all = Object.entries(lost || {}).filter(([, v]) => Array.isArray(v) && Array.isArray(v[0]));
  for (const [h, x] of prev || []) if (!now.has(h) && broadcast(x) && csOf(x) && x[7] >= CS_ALT && !(lost && lost[h])) all.push([h, [x.slice(), 0]]);
  for (const [h, [x, m]] of all) {
    const dt = nowS - x[10]; if (now.has(h) || dt > LOST_S) continue;
    let miss = m;
    if (fin(x[8]) && fin(x[9])) { const q = dest(x[5], x[6], x[9], (x[8] * dt) / 3600); if (asked(x[5], x[6]) && asked(q[0], q[1]) && covered(cov, x[5], x[6]) && covered(cov, q[0], q[1])) miss++; }
    out[h] = [x, miss];
  }
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1][0][10] - a[1][0][10]).slice(0, LOST_MAX));
}
/** one sweep of aircraft: raw = every row every source answered (before merging), prev / now = the merged rows of the last and
    this sweep (Map hex -> row), names = source names by index, lost = aircraft lost earlier (lostStep's result of the last sweep).
    Returns the new events. */
export function airSweep(raw, prev, now, nowS, names = [], lost = {}) {
  const out = [], by = new Map(), src = (x) => names[x[11]] || String(x[11]);
  for (const x of raw || []) if (broadcast(x)) { const h = x[0]; if (!by.has(h)) by.set(h, []); by.get(h).push(x); }
  for (const [h, xs] of by) {
    if (xs.length < 2) continue;
    let best = null;
    for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) {
      const a = xs[i], b = xs[j], dt = Math.abs(a[10] - b[10]), d = nm(a[5], a[6], b[5], b[6]);
      if (dt <= TWO_AIR_S && d >= TWO_AIR_NM && (!best || d > best.d)) best = { a, b, d, dt };
    }
    if (best) out.push({ k: "two_places", kind: "air", id: h, t: Math.max(best.a[10], best.b[10]), cs: best.a[1] || best.b[1] || null, type: best.a[3] || best.b[3] || null,
      a: [r(best.a[5]), r(best.a[6]), best.a[10], src(best.a)], b: [r(best.b[5]), r(best.b[6]), best.b[10], src(best.b)],
      nm: Math.round(best.d), dt_s: Math.round(best.dt) });
  }
  // who sends which call sign and operator code now (the closer look), and aircraft last heard under each call sign but not now
  const cx = { byCs: new Map(), byOp: new Map(), wasCs: new Map() }, gone = new Map(), add = (m, k, x) => { if (k) (m.get(k) || m.set(k, []).get(k)).push(x); };
  for (const x of (now || new Map()).values()) if (!((x[14] | 0) & 4)) { add(cx.byCs, csOf(x), x); add(cx.byOp, opOf(csOf(x)), x); }
  for (const x of (prev || new Map()).values()) if (!((x[14] | 0) & 4)) add(cx.wasCs, csOf(x), x);
  for (const [h, x] of prev || []) if (!now.has(h) && broadcast(x) && x[7] >= CS_ALT) add(gone, csOf(x), x);
  for (const [h, v] of Object.entries(lost || {})) if (!now.has(h) && !(prev && prev.has(h))) add(gone, csOf(v[0]), v[0]);
  for (const [h, x] of now || []) {
    const q = prev && prev.get(h), was = !q && lost && lost[h], p = q || (was && was[0]);
    if (broadcast(x) && !p && x[7] >= CS_ALT) { // an address not heard before: did another one with this call sign just stop, right where this one is?
      let hit = null;
      for (const g of gone.get(csOf(x)) || []) {
        const dt = x[10] - g[10]; if (!(dt > 0) || dt > LOST_S || !fin(g[8]) || !fin(g[9]) || Math.abs(g[7] - x[7]) > HEX_ALT) continue;
        const run = (g[8] * dt) / 3600, w = dest(g[5], g[6], g[9], run), off = nm(w[0], w[1], x[5], x[6]);
        if (off <= HEX_NM + HEX_PCT * run && (!hit || off < hit.off)) hit = { g, off, dt };
      }
      if (hit) out.push({ k: "hex_change", kind: "air", id: h, t: x[10], cs: x[1], type: x[3] || null, was: hit.g[0], was_type: hit.g[3] || null, off_nm: Math.round(hit.off), dt_s: Math.round(hit.dt), alt: x[7],
        a: [r(hit.g[5]), r(hit.g[6]), hit.g[10], src(hit.g)], b: [r(x[5]), r(x[6]), x[10], src(x)] });
      continue;
    }
    if (!broadcast(x) || !broadcast(p) || !(x[10] > p[10])) continue;
    const dt = x[10] - p[10], d = nm(p[5], p[6], x[5], x[6]), kt = d / (dt / 3600);
    const base = { kind: "air", id: h, t: x[10], cs: x[1] || p[1] || null, type: x[3] || p[3] || null, a: [r(p[5]), r(p[6]), p[10], src(p)], b: [r(x[5]), r(x[6]), x[10], src(x)] };
    const c0 = csOf(p), c1 = csOf(x), chg = c0 && c1 && bare(c0) !== bare(c1);
    // a jump can carry a new call sign too: v2 reported only the jump, v3 says both
    if (dt >= JUMP_AIR_S && d >= JUMP_AIR_NM && kt >= JUMP_AIR_KT) { out.push({ k: "jump", ...base, nm: Math.round(d), kt: Math.round(kt), dt_s: Math.round(dt), ...(chg ? { from: c0, to: c1 } : {}) }); continue; }
    if (chg && dt <= (was ? LOST_S : CS_GAP_S) && p[7] >= CS_ALT && x[7] >= CS_ALT) {
      const mix = mixUp(x, [c0, c1], cx), look = closerLook(p, x, was ? was[1] : 0, cx, mix);
      out.push({ k: "cs_change", ...base, from: c0, to: c1, alt: x[7], dt_s: Math.round(dt), look, odd: look.filter((l) => l[1] === "odd").length, ...(mix ? { mix } : {}) });
    }
  }
  return out;
}

/* ---------- ships (fixes as tools/darkships_lib.mjs toFix returns them: mmsi, la, lo, t (ms), name, imo, src, ...) ---------- */
/** one sweep of ships: fixes = every fix every source answered (before merging); mem = the job's identity memory
    { m: { mmsi: [name, imo, t] }, i: { imo: [[mmsi, t], ...] } } (changed in place). Returns the new events. */
export function shipSweep(fixes, mem, nowMs) {
  const out = [], by = new Map(), nowS = Math.round(nowMs / 1000);
  mem.m = mem.m || {}; mem.i = mem.i || {}; mem.r = mem.r || {};
  for (const x of fixes || []) if (x && MMSI.test(x.mmsi) && fin(x.la) && fin(x.lo) && fin(x.t)) { if (!by.has(x.mmsi)) by.set(x.mmsi, []); by.get(x.mmsi).push(x); }
  for (const [m, xs] of by) {
    let best = null;
    for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) {
      const a = xs[i], b = xs[j], dt = Math.abs(a.t - b.t) / 1000, d = km(a.la, a.lo, b.la, b.lo), kn = d / 1.852 / (Math.max(dt, 1) / 3600);
      if (dt <= TWO_SEA_S && d >= TWO_SEA_KM && kn >= TWO_SEA_KN && (!best || d > best.d)) best = { a, b, d, dt };
    }
    const nm0 = xs.map((x) => x.name).find(Boolean) || "", last = xs.reduce((p, x) => (x.t > p.t ? x : p), xs[0]);
    if (best) out.push({ k: "two_places", kind: "sea", id: m, t: Math.round(Math.max(best.a.t, best.b.t) / 1000), name: nm0 || null, imo: last.imo || null,
      a: [r(best.a.la), r(best.a.lo), Math.round(best.a.t / 1000), best.a.src || ""], b: [r(best.b.la), r(best.b.lo), Math.round(best.b.t / 1000), best.b.src || ""], km: Math.round(best.d), dt_s: Math.round(best.dt) });
    // identity: the newest name and IMO this sweep, against what this MMSI sent before
    const name = normName(xs.map((x) => x.name).filter(Boolean).pop()), imo = xs.map((x) => x.imo).filter(Boolean).pop() || "";
    const old = mem.m[m], at = [r(last.la), r(last.lo), Math.round(last.t / 1000), last.src || ""];
    if (old && nowS - old[2] <= ID_KEEP_D * 86400) {
      const ch = [];
      if (name && old[0] && name !== old[0]) ch.push(["name", old[0], name]);
      if (imo && old[1] && imo !== old[1]) ch.push(["imo", old[1], imo]);
      if (ch.length) out.push({ k: "id_change", kind: "sea", id: m, t: nowS, name: name || old[0] || null, imo: imo || old[1] || null, changes: ch, b: at, since: old[2] });
    }
    mem.m[m] = [name || (old && old[0]) || "", imo || (old && old[1]) || "", nowS];
    if (imo) {
      const list = (mem.i[imo] || []).filter((q) => nowS - q[1] <= ID_KEEP_D * 86400 && q[0] !== m);
      // idtrick-v2: one event per IMO and pair of MMSIs, not one every sweep while both stay heard (mem.r: pair -> when reported)
      const fresh = list.filter((q) => { const k = imo + "|" + [m, q[0]].sort().join("|"); if (mem.r[k] && nowS - mem.r[k] <= ID_KEEP_D * 86400) return false; mem.r[k] = nowS; return true; });
      if (fresh.length) out.push({ k: "imo_two_mmsi", kind: "sea", id: m, t: nowS, name: name || null, imo, others: list.map((q) => [q[0], q[1]]).slice(0, 5), b: at });
      mem.i[imo] = [...list, [m, nowS]].slice(-6);
    }
  }
  // forget what was not heard for ID_KEEP_D days, and cap the memory
  for (const [m, v] of Object.entries(mem.m)) if (nowS - v[2] > ID_KEEP_D * 86400) delete mem.m[m];
  for (const [k, v] of Object.entries(mem.r)) if (nowS - v > ID_KEEP_D * 86400) delete mem.r[k];
  for (const [i, v] of Object.entries(mem.i)) { const k = v.filter((q) => nowS - q[1] <= ID_KEEP_D * 86400); if (k.length) mem.i[i] = k; else delete mem.i[i]; }
  const ms = Object.entries(mem.m);
  if (ms.length > MAX_MEM) { ms.sort((a, b) => a[1][2] - b[1][2]); for (const [m] of ms.slice(0, ms.length - MAX_MEM)) delete mem.m[m]; }
  return out;
}

/** The page's file: events, counts, the planted-case result, the rules. */
export function publish(events, built, proofResult, sources) {
  const counts = {};
  for (const e of events) counts[e.k] = (counts[e.k] || 0) + 1;
  return { schema: SCHEMA, rules: RULES, built, proof: proofResult, sources: sources || [], reasons: REASONS, counts, events,
    note: "Reported positions and identities, not verified. Each event says what was reported and possible reasons, not ranked; none is proof of anything." };
}

/* ---------- planted case ---------- */
// stand-in ids only: never a real aircraft or ship (a0000x are unassigned test addresses here; MMSIs 2999990xx, IMO 9999991)
export function plantedAir(t0 = 1797230000) {
  const row = (h, cs, la, lo, alt, t, src, fl = 0) => [h, cs, null, "A320", null, la, lo, alt, 450, 90, t, src, null, null, fl];
  const prev = new Map([["a00011", row("a00011", "PLNT11", 30, 50, 35000, t0, 0)], ["a00012", row("a00012", "PLNT12", 31, 52, 36000, t0, 0)], ["a00013", row("a00013", "PLNT13", 32, 54, 34000, t0, 0)]]);
  const raw = [row("a00010", "PLNT10", 25, 55, 33000, t0 + 300, 0), row("a00010", "PLNT10", 27, 57, 33000, t0 + 320, 1), // two places: ~165 nm apart in 20 s
    row("a00011", "PLNT11", 30, 50.6, 35000, t0 + 300, 0), row("a00012", "PLNT12", 33, 56, 36000, t0 + 300, 0), row("a00013", "XYZ987", 32, 54.6, 34000, t0 + 300, 0),
    row("a00014", "PLNT14", 20, 40, 30000, t0 + 300, 0), row("a00014", "PLNT14", 22, 42, 30000, t0 + 305, 1, 2)]; // MLAT: never two places
  // the closer look: one call sign change for each check, each odd on that check and no other, and one with nothing odd
  const q = (h, reg, trk) => (x) => { x[0] = h; x[2] = reg; x[9] = trk; return x; }, at = (h, cs0, cs1, reg, la, lo0, lo1, trk1 = 90, dt = 300) => {
    prev.set(h, q(h, reg, 90)(row(h, cs0, la, lo0, 35000, t0, 0))); raw.push(q(h, reg, trk1)(row(h, cs1, la, lo1, 35000, t0 + dt, 0))); };
  at("a00020", "PLN20", "PLN21", "PT-AAA", 10, 20, 20.6); // nothing odd: same code, steady flight
  at("a00021", "PLN22", "PLN23", "PT-AAB", 12, 20, 20.6); raw.push(row("a000c6", "PLN22", 14, 20, 35000, t0 + 300, 0)); // id: another aircraft now sends the old call sign
  at("a00023", "PLN24", "PLN25", "PT-AAC", 16, 20, 21); // track: 58 nm in 5 min, over 690 kt, at a reported 450 kt
  at("a00025", "PLN28", "PLN29", "PT-AAE", 18, 20, 20.4, 200); // turn
  at("a00026", "PLN30", "QQQ31", "PT-AAF", 22, 20, 20.6); // fit: another operator's code
  at("a00029", "PLN34", "RRR35", "PT-AAI", 26, 20, 20.6); raw.push(row("a0002d", "RRR35", 27, 21, 35000, t0 + 300, 0)); // mix-up: the call sign of an address one bit away
  // gap: lost at cruise, missed by two sweeps that asked there, back with a new call sign
  const lost = { a00024: [q("a00024", "PT-AAD", 90)(row("a00024", "PLN26", 20, 20, 35000, t0 - 900, 0)), 2], a00027: [q("a00027", "PT-AAG", 90)(row("a00027", "PLN32", 24, 20, 35000, t0 - 300, 0)), 1] };
  raw.push(q("a00024", "PT-AAD", 90)(row("a00024", "PLN27", 20, 22.6, 35000, t0 + 300, 0)));
  // hex change: a00027 stopped, a new address sends its call sign 75 nm further on, where it should be by now
  raw.push(q("a00028", "PT-AAH", 90)(row("a00028", "PLN32", 24, 21.37, 35000, t0 + 300, 0)));
  const now = new Map(); for (const x of raw) if (!now.has(x[0]) || x[10] > now.get(x[0])[10]) now.set(x[0], x);
  return { raw, prev, now, lost, nowS: t0 + 330 };
}
export function plantedSea(t0 = 1797230000e3) {
  const f = (mmsi, la, lo, t, name, imo, src) => ({ mmsi, la, lo, t, name, imo, src });
  const mem = { m: { "299999002": ["PLANTED TWO", "9999992", t0 / 1000 - 3600] }, i: { "9999991": [["299999004", t0 / 1000 - 7200]] } };
  const fixes = [f("299999001", 26.0, 56.0, t0, "PLANTED ONE", "", "a"), f("299999001", 26.0, 56.5, t0 + 60e3, "PLANTED ONE", "", "b"), // two places: 50 km in a minute
    f("299999002", 25.0, 55.0, t0, "PLANTED NEW", "9999992", "a"), // renamed
    f("299999003", 24.0, 54.0, t0, "PLANTED THREE", "9999991", "a"), // IMO also heard from 299999004
    f("299999005", 23.0, 53.0, t0, "PLANTED FIVE", "9999995", "a"), f("299999005", 23.0, 53.01, t0 + 60e3, "PLANTED FIVE", "9999995", "b")];
  return { fixes, mem, nowMs: t0 + 120e3 };
}
const N_AIR = 11, N_SEA = 3; // events the planted traffic must give, no more and no fewer
/** Every trick must be flagged on the planted traffic, and nothing on the same traffic with the tricks taken out. */
export function proof(nowIso) {
  const A = plantedAir(), S = plantedSea();
  const ea = airSweep(A.raw, A.prev, A.now, A.nowS, [], A.lost), es = shipSweep(S.fixes, JSON.parse(JSON.stringify(S.mem)), S.nowMs);
  const has = (es0, k, id) => es0.some((e) => e.k === k && e.id === id);
  const fired = { air_two_places: has(ea, "two_places", "a00010"), air_jump: has(ea, "jump", "a00012"), air_cs_change: has(ea, "cs_change", "a00013"),
    air_hex_change: has(ea, "hex_change", "a00028"),
    sea_two_places: has(es, "two_places", "299999001"), sea_id_change: has(es, "id_change", "299999002"), sea_imo_two_mmsi: has(es, "imo_two_mmsi", "299999003") };
  // the closer look: on each of these the named check, and only it, must stand out (none on a00020)
  const odd = (id) => { const e = ea.find((x) => x.k === "cs_change" && x.id === id); return e ? e.look.filter((l) => l[1] === "odd").map((l) => l[0]).join("+") || "nothing" : "not flagged"; };
  const look = { a00020: "nothing", a00021: "id", a00023: "track", a00024: "gap", a00025: "turn", a00026: "fit" };
  for (const [id, w] of Object.entries(look)) fired["look_" + (w === "nothing" ? "ordinary" : w)] = odd(id) === w;
  const mx = ea.find((x) => x.k === "cs_change" && x.id === "a00029");
  fired.look_mix = !!(mx && mx.mix && mx.mix.id === "a0002d" && odd("a00029") === "nothing") && ea.filter((x) => x.mix).length === 1;
  // control: the same aircraft and ships without the tricks
  const cleanRaw = A.raw.filter((x) => !(x[0] === "a00010" && x[11] === 1)).map((x) => (x[0] === "a00012" ? [...x.slice(0, 5), 31, 52.6, ...x.slice(7)] : x[0] === "a00013" ? [x[0], "PLNT13", ...x.slice(2)] : x))
    .filter((x) => x[0] !== "a00028").map((x) => { const p = A.prev.get(x[0]) || (A.lost[x[0]] || [])[0]; return p && x[0] >= "a00020" ? [x[0], p[1], ...x.slice(2)] : x; });
  const cleanNow = new Map(); for (const x of cleanRaw) if (!cleanNow.has(x[0]) || x[10] > cleanNow.get(x[0])[10]) cleanNow.set(x[0], x);
  const cleanFix = S.fixes.filter((x) => !(x.mmsi === "299999001" && x.src === "b")).map((x) => (x.mmsi === "299999002" ? { ...x, name: "PLANTED TWO" } : x.mmsi === "299999003" ? { ...x, imo: "9999993" } : x));
  const quiet = airSweep(cleanRaw, A.prev, cleanNow, A.nowS, [], A.lost).length + shipSweep(cleanFix, JSON.parse(JSON.stringify(S.mem)), S.nowMs).length;
  const ok = Object.values(fired).every(Boolean) && ea.length === N_AIR && es.length === N_SEA && quiet === 0;
  return { v: RULES, ok, fired, extra: ea.length + es.length - N_AIR - N_SEA, control_flags: quiet };
}
