// Identity tricks (rules "idtrick-v1", owner 16 Dec 2026, idea 2 of 7: "Flag a ship ID heard in two places at once, positions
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
//                   CS_GAP_S, no jump): it can be ordinary (a flight renumbered, a ferry leg), and it is said so.
//   id_change       (ships) the same MMSI now sends a different name or IMO than it sent within ID_KEEP_D days (both set):
//                   renamed, a swapped transponder, or a typo in the set's static data.
//   imo_two_mmsi    (ships) one IMO number sent from two different MMSIs within ID_KEEP_D days: a ship changed MMSI (reflagged),
//                   or one ship is using another's IMO. A known pattern of the "dark fleet" and also an ordinary reflagging.
// Every event is information, never a finding or a grade: it says what was reported, from which source, and the possible
// reasons, not ranked. Events are kept KEEP_H hours (at most MAX_EVENTS), deduplicated by key.
//
// Planted case (PLANTED): a made-up aircraft and ship (stand-in ids) that do each trick once; proof() must flag every one and
// must flag nothing on the same traffic with the tricks taken out. tools/idtricks_proof.mjs runs it in both jobs and turns the
// run red when it fails.
export const RULES = "idtrick-v2", SCHEMA = "osap-idtricks/1";
export const TWO_AIR_NM = 60, TWO_AIR_S = 90, TWO_SEA_KM = 20, TWO_SEA_S = 600, TWO_SEA_KN = 60;
export const JUMP_AIR_KT = 1300, JUMP_AIR_NM = 40, JUMP_AIR_S = 60, CS_ALT = 10000, CS_GAP_S = 1200;
export const ID_KEEP_D = 7, KEEP_H = 72, MAX_EVENTS = 400, MAX_MEM = 60000;
const HEX = /^[0-9a-f]{6}$/, MMSI = /^[2-7]\d{8}$/;
export const REASONS = {
  two_places: "a cloned or shared ID, a spoofed position, or a receiver or aggregator error",
  jump: "a spoofed or false position, a cloned ID, or a receiver or aggregator error",
  cs_change: "a renumbered or continuing flight, a ferry or positioning leg, a crew entry error, or an aircraft hiding its flight",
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
/** one sweep of aircraft: raw = every row every source answered (before merging), prev / now = the merged rows of the last and
    this sweep (Map hex -> row), names = source names by index. Returns the new events. */
export function airSweep(raw, prev, now, nowS, names = []) {
  const out = [], by = new Map();
  for (const x of raw || []) if (broadcast(x)) { const h = x[0]; if (!by.has(h)) by.set(h, []); by.get(h).push(x); }
  for (const [h, xs] of by) {
    if (xs.length < 2) continue;
    let best = null;
    for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) {
      const a = xs[i], b = xs[j], dt = Math.abs(a[10] - b[10]), d = nm(a[5], a[6], b[5], b[6]);
      if (dt <= TWO_AIR_S && d >= TWO_AIR_NM && (!best || d > best.d)) best = { a, b, d, dt };
    }
    if (best) out.push({ k: "two_places", kind: "air", id: h, t: Math.max(best.a[10], best.b[10]), cs: best.a[1] || best.b[1] || null, type: best.a[3] || best.b[3] || null,
      a: [r(best.a[5]), r(best.a[6]), best.a[10], names[best.a[11]] || String(best.a[11])], b: [r(best.b[5]), r(best.b[6]), best.b[10], names[best.b[11]] || String(best.b[11])],
      nm: Math.round(best.d), dt_s: Math.round(best.dt) });
  }
  for (const [h, x] of now || []) {
    const p = prev && prev.get(h);
    if (!broadcast(x) || !broadcast(p) || !(x[10] > p[10])) continue;
    const dt = x[10] - p[10], d = nm(p[5], p[6], x[5], x[6]), kt = d / (dt / 3600);
    const base = { kind: "air", id: h, t: x[10], cs: x[1] || p[1] || null, type: x[3] || p[3] || null, a: [r(p[5]), r(p[6]), p[10], names[p[11]] || String(p[11])], b: [r(x[5]), r(x[6]), x[10], names[x[11]] || String(x[11])] };
    if (dt >= JUMP_AIR_S && d >= JUMP_AIR_NM && kt >= JUMP_AIR_KT) { out.push({ k: "jump", ...base, nm: Math.round(d), kt: Math.round(kt), dt_s: Math.round(dt) }); continue; }
    const c0 = String(p[1] || "").trim(), c1 = String(x[1] || "").trim();
    if (c0 && c1 && c0 !== c1 && dt <= CS_GAP_S && fin(p[7]) && fin(x[7]) && p[7] >= CS_ALT && x[7] >= CS_ALT)
      out.push({ k: "cs_change", ...base, from: c0, to: c1, alt: x[7], dt_s: Math.round(dt) });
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
  const now = new Map(); for (const x of raw) if (!now.has(x[0]) || x[10] > now.get(x[0])[10]) now.set(x[0], x);
  return { raw, prev, now, nowS: t0 + 330 };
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
/** Every trick must be flagged on the planted traffic, and nothing on the same traffic with the tricks taken out. */
export function proof(nowIso) {
  const A = plantedAir(), S = plantedSea();
  const ea = airSweep(A.raw, A.prev, A.now, A.nowS), es = shipSweep(S.fixes, JSON.parse(JSON.stringify(S.mem)), S.nowMs);
  const has = (es0, k, id) => es0.some((e) => e.k === k && e.id === id);
  const fired = { air_two_places: has(ea, "two_places", "a00010"), air_jump: has(ea, "jump", "a00012"), air_cs_change: has(ea, "cs_change", "a00013"),
    sea_two_places: has(es, "two_places", "299999001"), sea_id_change: has(es, "id_change", "299999002"), sea_imo_two_mmsi: has(es, "imo_two_mmsi", "299999003") };
  // control: the same aircraft and ships without the tricks
  const cleanRaw = A.raw.filter((x) => !(x[0] === "a00010" && x[11] === 1)).map((x) => (x[0] === "a00012" ? [...x.slice(0, 5), 31, 52.6, ...x.slice(7)] : x[0] === "a00013" ? [x[0], "PLNT13", ...x.slice(2)] : x));
  const cleanNow = new Map(); for (const x of cleanRaw) if (!cleanNow.has(x[0]) || x[10] > cleanNow.get(x[0])[10]) cleanNow.set(x[0], x);
  const cleanFix = S.fixes.filter((x) => !(x.mmsi === "299999001" && x.src === "b")).map((x) => (x.mmsi === "299999002" ? { ...x, name: "PLANTED TWO" } : x.mmsi === "299999003" ? { ...x, imo: "9999993" } : x));
  const quiet = airSweep(cleanRaw, A.prev, cleanNow, A.nowS).length + shipSweep(cleanFix, JSON.parse(JSON.stringify(S.mem)), S.nowMs).length;
  const ok = Object.values(fired).every(Boolean) && ea.length === 3 && es.length === 3 && quiet === 0;
  return { v: RULES, ok, fired, extra: ea.length + es.length - 6, control_flags: quiet };
}
