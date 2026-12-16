// Ships gone quiet near chokepoints (AIS gaps) and AIS position jumps. Rules "dark-v1", fixed and versioned so every flag can
// be explained. Run by tools/refresh_darkships.mjs (.github/workflows/refresh-darkships.yml).
//
// Sources: tools/ais_sources.mjs (OSAP's own data path since 13 Dec 2026): Fintraffic Digitraffic (CC BY 4.0, commercial OK),
// AISHub (members' terms, commercial OK with credit) once OSAP's own receiver earns a key, and Open Waters AIS (personal use only,
// nc:true, never asked by the sold version). The sweep merges them per box (newest report of each ship wins). Terrestrial receivers
// only: no satellite AIS, so open sea and straits with no receiver (Bab al-Mandab, Suez, Panama, Kerch and Odesa on 13 Dec
// 2026) have no coverage at all, and the page says so. SOURCE below is the Open Waters entry, kept for older callers.
//
// What a flag is: a ship that was transmitting regularly, under way, in an area where receivers are still hearing other ships
// now, and where it should still be in range if it kept its course and speed, yet has not been heard for QUIET_H hours or more.
// What it is not: proof of anything. A ship can switch AIS off lawfully (in war-risk areas such as the Gulf of Aden and Hormuz
// masters are told to consider it), its set can fail, a receiver can drop it, it can enter a port or anchorage out of range.
// A position jump is two reports from one MMSI that a ship could not sail between (over JUMP_KN); it can be spoofing, two ships
// sharing one MMSI, or a bad fix. Never an identification of wrongdoing.
//
// Method:
//   - each sweep asks every chokepoint box once (anonymous tier: one box of at most 100 square degrees, 120 requests a minute);
//   - a fix is a vessel's report with a newer `seen` time than the one already held; only kind "vessel" with a 9-digit MMSI,
//     never sailing or pleasure craft (types 36, 37), whose names are never kept;
//   - coverage: a 0.25-degree cell is covered in a sweep when COV_MIN or more vessels were heard in it within the last 30 minutes;
//     it is steadily covered when covered in at least COV_SWEEPS of the last COV_KEEP sweeps, counting the current one;
//   - a regular transmitter has REG_FIXES or more fixes spanning REG_MIN minutes or more;
//   - gone quiet: a regular transmitter whose last fix was under way (speed >= MIN_KN, status not at anchor, moored or aground),
//     silent for QUIET_H to MAX_QUIET_H hours, whose last position and dead-reckoned track (each hour, and now, at its last
//     course and speed) all stay inside the box and in or next to a steadily covered cell;
//   - reappeared: a ship flagged quiet that is heard again; the event keeps the gap and the distance between the two fixes;
//   - jump: two fixes of one MMSI at least JUMP_MIN_S seconds apart, JUMP_KM or more apart, implying over JUMP_KN knots.
//   Events are kept EVENT_KEEP_H hours; vessels not heard for STATE_KEEP_H hours are forgotten.
//
// Per-ship routes ("track-v1", TRACK below; they never change who is flagged): each held vessel keeps the positions it was heard
// at in this box over the last TRK_KEEP_H hours, at least TRK_STEP_MIN minutes apart (the newest always kept), at most TRK_MAX.
// A quiet ship carries that route up to its last report (`before`); a reappeared ship or a jump carries the route up to the
// gap or jump (`before`) and, for AFTER_H hours, the positions heard after it (`after`, filled in by later sweeps). Points are
// [lat, lon, ISO time] of real reports; the line between two of them is a straight join, not a measured route. The routes are
// a projection of the reports Open Waters served (same NC licence) and are rebuilt from scratch when state.json is deleted.
// dark-v2 (15 Dec 2026, Shane: "say with moderate to high confidence that [it] chose to turn off its transponder and ... give a
// likely area"). The dark-v1 candidate above is now checked against the innocent explanations before it is listed as quiet; a
// candidate any of them explains goes to `explained` with the reasons, never to `quiet`:
//   - heard_elsewhere: the same MMSI was heard more recently anywhere in the sources' area (it sailed into another box);
//   - still_transmitting: an identity (static) message from it arrived ID_GRACE_MIN or more after its last position (set still on);
//   - position_unreliable: its last position followed a position jump within TRK_KEEP_H hours, or reported over MAX_KN knots;
//   - port_or_anchorage: its last position or projected track enters a cell where PORT_MIN or more ships were heard at anchor or
//     moored (learned, kept SEA_KEEP_D days), at PORT_KN knots or less;
//   - course_meets_land: its projected track enters a land cell (tools/darkships_landmask.json, Natural Earth 1:10m land, public
//     domain; 75% or more of the cell is land, unless ships have been heard in it: canals, port basins), so it must turn or
//     stop: arriving or leaving coverage still fits;
//   - course_off_known_water (outside the land mask only): its projected track enters a cell where no ship has been heard in SEA_KEEP_D days (learned sea map,
//     only once SEA_MIN_SWEEPS sweeps have been learned): land, a port basin, or water no receiver hears; either way the
//     straight-line projection behind the coverage check does not hold, so leaving coverage or arriving still fits.
// Every listed quiet ship (and every reappearance of one) carries:
//   - area ("darea-v1"): the 0.25-degree sea cells it could have reached since its last fix at up to vmax = max(1.25 x its speed,
//     its speed + 3 kn), and for a reappearance only the cells on a path from the last fix to the new one within the gap; with
//     the share of reachable cells receivers were NOT steadily hearing (where a ship still transmitting could go unheard),
//     land cells (land mask) left out; outside the mask, reachable cells where no ship was ever heard are counted as unheard;
//   - grade ("dkgrade-v1"): a PROPOSAL that the set was switched off, Low / Moderate / High from points with their reasons
//     (gap length, receivers hearing others along its projected track, no unheard water it could have reached, an earlier
//     silence of the same MMSI within SEA_KEEP_D days, a reappearance far from its projected track). Never final: only the owner
//     approves; never from sanctions, flag or type (context, not evidence of a switch-off). Not yet calibrated against known
//     switch-offs (no answer key yet); it is tested to stay Low or explained on the innocent cases of 15 Dec 2026.
// The sea map, port cells and whole-area coverage are learned from the sweeps (sweepContext), so they rebuild from scratch.
// Sanctions: a ship's IMO (or, weaker, MMSI) is compared with the vessels on the US Treasury OFAC SDN list
// (tools/vessel_sanctions.mjs); a match says the number is on the list, nothing about the voyage.
export const RULES = "dark-v2", SCHEMA = "osap-darkships/1";
export const CELL = 0.25, COV_MIN = 3, COV_KEEP = 6, COV_SWEEPS = 4, FRESH_MIN = 30;
export const REG_FIXES = 3, REG_MIN = 30, MIN_KN = 3, QUIET_H = 3, MAX_QUIET_H = 48;
export const JUMP_KN = 60, JUMP_KM = 10, JUMP_MIN_S = 60, EVENT_KEEP_H = 72, STATE_KEEP_H = 72, MAX_EVENTS = 400;
export const STOPPED_NAV = new Set([1, 5, 6]); // at anchor, moored, aground
export const PRIVATE_TYPES = new Set([36, 37]); // sailing, pleasure craft
export const AREA = "darea-v1", GRADE = "dkgrade-v1";
export const ID_GRACE_MIN = 15, MAX_KN = 50, PORT_MIN = 2, PORT_KN = 14, SEA_KEEP_D = 30, SEA_MIN_SWEEPS = 36, AREA_MAX_CELLS = 800;
export const VMAX_F = 1.25, VMAX_ADD = 3, VMAX_CAP = 30, FAR_KM = 30;
export const TRACK = "track-v1", TRK_STEP_MIN = 10, TRK_KEEP_H = 6, TRK_MAX = 40, AFTER_H = 6, AFTER_MAX = 40;

export const SOURCE = { id: "openwaters", name: "Open Waters AIS", url: "https://openwaters.io/ais/", api: "https://ais.openwaters.io/v1/vessels",
  lic: "Free for personal use (commercial use is paid); Open Waters allowed OSAP's use while OSAP is free (20 Nov 2026), a paid plan once it charges; each position keeps its source's own licence and credit",
  credit: "Vessel positions: Open Waters AIS (openwaters.io/ais/)", nc: true };

// [id, name, minLat, minLon, maxLat, maxLon]; each at most 100 square degrees (Open Waters' anonymous cap, kept for all)
export const BOXES = [
  ["hormuz", "Strait of Hormuz", 24.5, 54.5, 27.5, 58.5],
  ["bab", "Bab al-Mandab", 11.5, 42.0, 14.5, 45.5],
  ["suez", "Suez Canal and Gulf of Suez", 27.5, 32.0, 31.6, 34.0],
  ["malacca", "Singapore and Malacca Straits", 0.8, 98.0, 6.5, 104.6],
  ["taiwan", "Taiwan Strait", 22.0, 117.5, 26.0, 121.0],
  ["korea", "Korea Strait", 33.5, 128.5, 35.5, 130.5],
  ["bosporus", "Bosporus and Dardanelles", 39.8, 25.8, 41.4, 29.4],
  ["kerch", "Kerch Strait", 44.8, 35.8, 45.8, 37.2],
  ["odesa", "Northwest Black Sea (Odesa approaches)", 44.5, 29.5, 46.7, 32.0],
  ["gibraltar", "Strait of Gibraltar", 35.5, -6.5, 36.5, -4.8],
  ["dover", "Dover Strait", 50.5, 0.8, 51.5, 2.2],
  ["danish", "Danish Straits", 54.8, 10.0, 56.2, 13.0],
  ["finland", "Gulf of Finland", 59.2, 22.5, 60.6, 30.3],
  // 13 Dec 2026: the open northern Baltic (Gotland to the Aland Sea), crossed by undersea cables and Gulf of Finland tanker traffic; Fintraffic hears it
  ["baltic", "Northern Baltic (Gotland to the Aland Sea)", 57.0, 17.5, 60.0, 22.5],
  ["panama", "Panama Canal approaches", 8.4, -80.2, 9.6, -79.2],
];
export const boxArea = (b) => (b[4] - b[2]) * (b[5] - b[3]);
export const inBox = (b, la, lo) => la >= b[2] && la <= b[4] && lo >= b[3] && lo <= b[5];

export function km(a, b, c, d) {
  const r = Math.PI / 180, x = Math.sin((c - a) * r / 2), y = Math.sin((d - b) * r / 2);
  return 12742 * Math.asin(Math.sqrt(x * x + Math.cos(a * r) * Math.cos(c * r) * y * y));
}
export const cellOf = (la, lo) => Math.floor(la / CELL) + ":" + Math.floor(lo / CELL);
/** where a ship at la, lo on course cog (degrees) at sog knots is after h hours (flat-earth step, fine for a few hundred km) */
export function deadReckon(la, lo, cog, sog, h) {
  const d = (sog * 1.852 * h) / 111.2, a = (cog * Math.PI) / 180;
  return [la + d * Math.cos(a), lo + (d * Math.sin(a)) / Math.max(0.05, Math.cos((la * Math.PI) / 180))];
}
const rnd = (x, n = 4) => +(+x).toFixed(n);

/** one GeoJSON feature to a fix { mmsi, la, lo, t (ms), sog, cog, nav, type, name, flag, src } or null when not usable */
export function toFix(f) {
  const p = f && f.properties, c = f && f.geometry && f.geometry.coordinates;
  if (!p || !Array.isArray(c) || typeof c[0] !== "number" || typeof c[1] !== "number") return null;
  if (p.kind && p.kind !== "vessel") return null;
  const mmsi = String(p.mmsi == null ? "" : p.mmsi);
  if (!/^[2-7]\d{8}$/.test(mmsi)) return null; // ships' MMSIs start with a country code 2 to 7; others are aids, aircraft, coast stations
  const t = Date.parse(p.seen);
  if (!isFinite(t) || Math.abs(c[1]) > 90 || Math.abs(c[0]) > 180) return null;
  const type = +p.type || 0;
  if (PRIVATE_TYPES.has(type)) return null;
  return { mmsi, la: rnd(c[1]), lo: rnd(c[0]), t, sog: typeof p.sog === "number" ? p.sog : null, cog: typeof p.cog === "number" ? p.cog : null,
    nav: typeof p.nav_status === "number" ? p.nav_status : null, type, name: String(p.name || "").slice(0, 40), flag: /^[A-Z]{2}$/.test(p.flag || "") ? p.flag : "",
    src: String(p.source || "").slice(0, 40), imo: /^\d{7}$/.test(String(p.imo == null ? "" : p.imo)) && +p.imo > 0 ? String(p.imo) : "",
    idt: isFinite(Date.parse(p.id_seen)) ? Date.parse(p.id_seen) : null };
}

// route points: held as [lat, lon, minutes since 1970] (small state), published as [lat, lon, ISO time]
const tmin = (t) => Math.round(t / 60e3);
/** adds fix x to route trk (in place): the newest point always kept, earlier ones at least TRK_STEP_MIN apart, at most max */
export function addPoint(trk, x, max = TRK_MAX) {
  const p = [rnd(x.la, 3), rnd(x.lo, 3), tmin(x.t)], n = trk.length;
  if (n && p[2] <= trk[n - 1][2]) return trk; // not newer
  if (n >= 2 && trk[n - 1][2] - trk[n - 2][2] < TRK_STEP_MIN) trk[n - 1] = p; else trk.push(p); // the newest is provisional until TRK_STEP_MIN after the one before
  if (trk.length > max) trk.splice(0, trk.length - max);
  return trk;
}
/** route held for a vessel, cut to the TRK_KEEP_H hours before its newest point */
export function trimTrack(trk) {
  if (!Array.isArray(trk) || !trk.length) return [];
  const end = trk[trk.length - 1][2];
  return trk.filter((p) => end - p[2] <= TRK_KEEP_H * 60);
}
export const routeOut = (trk) => (trk || []).map((p) => [p[0], p[1], new Date(p[2] * 60e3).toISOString().slice(0, 16) + "Z"]);
const evKey = (e) => e.k + "|" + e.mmsi + "|" + e.to[2];

export function emptyState() { return { schema: "osap-darkships-state/1", rules: RULES, boxes: {}, events: [], sea: {}, seaN: 0, port: {}, gcov: [], hist: {} }; }
function boxState(state, id) { return (state.boxes[id] = state.boxes[id] || { v: {}, cov: [] }); }

/** cells (keys) with COV_MIN or more vessels heard within FRESH_MIN minutes of now */
export function coverage(fixes, now) {
  const n = {};
  for (const x of fixes) if (now - x.t <= FRESH_MIN * 60e3) { const k = cellOf(x.la, x.lo); n[k] = (n[k] || 0) + 1; }
  return Object.keys(n).filter((k) => n[k] >= COV_MIN).sort();
}
/** steadily covered cells: in at least COV_SWEEPS of the kept sweeps */
export function steady(cov) {
  const c = {};
  for (const s of cov) for (const k of s.cells) c[k] = (c[k] || 0) + 1;
  return new Set(Object.keys(c).filter((k) => c[k] >= Math.min(COV_SWEEPS, Math.max(1, cov.length))));
}
export function nearCovered(set, la, lo) {
  const i = Math.floor(la / CELL), j = Math.floor(lo / CELL);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (set.has(i + a + ":" + (j + b))) return true;
  return false;
}
const underWay = (f) => f.sog != null && f.sog >= MIN_KN && !(f.nav != null && STOPPED_NAV.has(f.nav));

/** quiet check for one held vessel: null, or { gap_h, dr: [[la, lo], ...] } */
export function quietCheck(v, box, cover, now) {
  const f = v.last, gap = (now - f.t) / 36e5;
  if (!(gap >= QUIET_H && gap <= MAX_QUIET_H)) return null;
  if (!(v.n >= REG_FIXES && (f.t - v.first) >= REG_MIN * 60e3)) return null;
  if (!underWay(f) || f.cog == null || f.cog >= 360) return null;
  if (!nearCovered(cover, f.la, f.lo)) return null;
  const dr = [];
  for (let h = 1; h <= Math.ceil(gap); h++) {
    const p = deadReckon(f.la, f.lo, f.cog, f.sog, Math.min(h, gap));
    if (!inBox(box, p[0], p[1]) || !nearCovered(cover, p[0], p[1])) return null;
    dr.push([rnd(p[0], 3), rnd(p[1], 3)]);
  }
  return { gap_h: Math.round(gap * 10) / 10, dr };
}


// ---------- dark-v2: context learned from the whole sweep, explanations, area while dark, switch-off grade ----------
const cellC = (k) => { const [i, j] = k.split(":").map(Number); return [(i + 0.5) * CELL, (j + 0.5) * CELL]; };
/**
 * Called once per sweep with every feature from every source (not clipped to a box). Learns the sea map (cells where ships are
 * heard), port/anchorage cells (cells where ships are heard at anchor or moored) and whole-area coverage, all in state; returns
 * { heard: Map mmsi -> newest position time, idt: Map mmsi -> newest identity message time, gcover: Set of steadily covered cells, seaOk }.
 */
export function sweepContext(state, features, now, land = null) {
  state.sea = state.sea || {}; state.port = state.port || {}; state.gcov = state.gcov || []; state.hist = state.hist || {}; state.seaN = state.seaN || 0;
  const heard = new Map(), idt = new Map(), fixes = [], m = tmin(now), keep = SEA_KEEP_D * 1440;
  for (const f of features || []) {
    const x = toFix(f); if (!x || x.t > now + 5 * 60e3) continue;
    if (!(heard.get(x.mmsi) >= x.t)) heard.set(x.mmsi, x.t);
    if (x.idt && !(idt.get(x.mmsi) >= x.idt)) idt.set(x.mmsi, x.idt);
    fixes.push(x);
    if (x.sog != null && x.sog > MAX_KN) continue; // impossible speeds never teach the sea map
    const k = cellOf(x.la, x.lo), t = tmin(x.t);
    if (!(state.sea[k] >= t)) state.sea[k] = t;
    if ((x.nav != null && (x.nav === 1 || x.nav === 5)) || (x.sog != null && x.sog < 0.3)) {
      const c = (state.port[k] = state.port[k] || {});
      c[x.mmsi] = t;
      const ks = Object.keys(c); if (ks.length > 12) ks.sort((a, b) => c[a] - c[b]).slice(0, ks.length - 12).forEach((q) => delete c[q]);
    }
  }
  if (fixes.length) state.seaN++;
  for (const k of Object.keys(state.sea)) if (m - state.sea[k] > keep) delete state.sea[k];
  for (const k of Object.keys(state.port)) {
    const c = state.port[k]; for (const q of Object.keys(c)) if (m - c[q] > keep) delete c[q];
    if (!Object.keys(c).length) delete state.port[k];
  }
  for (const q of Object.keys(state.hist)) { state.hist[q] = state.hist[q].filter((t) => m - t <= keep); if (!state.hist[q].length) delete state.hist[q]; }
  state.gcov.push({ t: now, cells: coverage(fixes, now) }); state.gcov = state.gcov.slice(-COV_KEEP);
  return { heard, idt, gcover: steady(state.gcov), seaOk: state.seaN >= SEA_MIN_SWEEPS, land };
}
/** compiles tools/darkships_landmask.json (landmask-v1, Natural Earth land, made by tools/make_darkships_landmask.py) for ctx.land */
export function landMask(j) {
  if (!j || j.v !== "landmask-v1" || !j.rows) return null;
  const rows = new Map(Object.entries(j.rows).map(([i, r]) => [+i, r])), b = j.bounds || [];
  return {
    v: j.v,
    inBounds: (la, lo) => b.some((x) => la >= x[0] && la <= x[2] && lo >= x[1] && lo <= x[3]),
    has: (k) => { const [i, jj] = k.split(":").map(Number), r = rows.get(i); return !!r && r.some((x) => jj >= x[0] && jj <= x[1]); },
  };
}
const isPort = (state, k) => !!(state.port && state.port[k] && Object.keys(state.port[k]).length >= PORT_MIN);

/** the innocent explanations that fit a dark-v1 candidate (empty = none fits): codes listed in the header */
export function explain(v, mmsi, q, state, ctx) {
  const f = v.last, why = [];
  if (ctx.heard && ctx.heard.get(mmsi) > f.t) why.push("heard_elsewhere");
  const id = ctx.idt && ctx.idt.get(mmsi);
  if (id && id > f.t + ID_GRACE_MIN * 60e3) why.push("still_transmitting");
  if ((v.jt && f.t - v.jt <= TRK_KEEP_H * 36e5) || (f.sog != null && f.sog > MAX_KN)) why.push("position_unreliable");
  const path = [[f.la, f.lo]].concat(q.dr || []);
  if (f.sog <= PORT_KN && path.some((p) => isPort(state, cellOf(p[0], p[1])))) why.push("port_or_anchorage");
  // land mask where it reaches (Natural Earth), else the learned sea map
  // a land cell where ships have been heard (a canal, a port basin) counts as water
  const L = ctx.land, inL = (p) => L && L.inBounds(p[0], p[1]), sea = state.sea || {};
  if ((q.dr || []).some((p) => { const k = cellOf(p[0], p[1]); return inL(p) && L.has(k) && !sea[k]; })) why.push("course_meets_land");
  else if (ctx.seaOk && (q.dr || []).some((p) => !inL(p) && !(state.sea || {})[cellOf(p[0], p[1])])) why.push("course_off_known_water");
  return why;
}

/** the sea cells a ship last seen at fix f could be in after gap_h hours (re: [la, lo] of a reappearance limits it to paths ending there) */
export function darkArea(f, gap_h, state, ctx, re = null) {
  const vmax = Math.min(VMAX_CAP, Math.max((f.sog || 0) * VMAX_F, (f.sog || 0) + VMAX_ADD)), R = vmax * 1.852 * gap_h;
  const dla = R / 111.2, dlo = R / (111.2 * Math.max(0.05, Math.cos((f.la * Math.PI) / 180)));
  const sea = state.sea || {}, useSea = !!ctx.seaOk, cells = [];
  let unheard = 0, unknown = 0;
  const i0 = Math.floor((f.la - dla) / CELL), i1 = Math.floor((f.la + dla) / CELL), j0 = Math.floor((f.lo - dlo) / CELL), j1 = Math.floor((f.lo + dlo) / CELL);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const k = i + ":" + j, c = cellC(k);
    const d = km(f.la, f.lo, c[0], c[1]) + (re ? km(c[0], c[1], re[0], re[1]) : 0);
    if (d > R + CELL * 111.2 * 0.5) continue; // half a cell of slack: a cell counts when part of it is reachable
    // a reachable cell where no ship was heard in SEA_KEEP_D days is land OR water no receiver hears: not drawn as area, but
    // counted as unheard (conservative: without a land mask, it is never taken as proof that nowhere unheard was in reach)
    if (ctx.land && ctx.land.inBounds(c[0], c[1])) { if (ctx.land.has(k) && !sea[k]) continue; } // land mask: land is never area; all other cells are water
    else if (useSea && !sea[k]) { unknown++; continue; }
    cells.push(k); if (!(ctx.gcover && ctx.gcover.has(k))) unheard++;
  }
  const all = cells.length + unknown;
  const out = { v: AREA, vmax_kn: Math.round(vmax * 10) / 10, r_km: Math.round(R), n: cells.length, unknown, unheard: all ? Math.round(((unheard + unknown) / all) * 100) / 100 : null,
    sea: (ctx.land ? "land mask (Natural Earth)" + (useSea ? ", learned water beyond it" : "") : useSea ? "learned" : "not yet learned (all cells counted)"), cells: cells.slice(0, AREA_MAX_CELLS).map((k) => cellC(k).map((x) => rnd(x, 3))) };
  if (cells.length > AREA_MAX_CELLS) out.more = cells.length - AREA_MAX_CELLS;
  return out;
}

/** switch-off grade (a proposal for the owner, never final). o: { gap_h, along (share of projected positions in steadily heard cells), area, repeat, reKm } */
export function gradeDark(o) {
  const reasons = []; let pts = 0;
  const add = (n, r) => { pts += n; reasons.push((n > 0 ? "+" : "") + n + " " + r); };
  if (o.gap_h >= 12) add(2, "silent " + o.gap_h + " h (well beyond a receiver dropout)");
  else if (o.gap_h >= 6) add(1, "silent " + o.gap_h + " h");
  if (o.along != null && o.along >= 0.8) add(1, "receivers heard other ships in " + Math.round(o.along * 100) + "% of the cells it should have been in");
  if (o.area && o.area.n && o.area.unheard != null) {
    if (o.area.unheard <= 0.1) add(2, "receivers hear almost everywhere it could have reached (" + Math.round(o.area.unheard * 100) + "% unheard or never heard)");
    else if (o.area.unheard <= 0.3) add(1, Math.round(o.area.unheard * 100) + "% of where it could have reached is unheard or never heard");
    else reasons.push("0 " + Math.round(o.area.unheard * 100) + "% of where it could have reached is unheard or never heard: leaving coverage still fits");
  }
  if (o.repeat) add(1, "the same MMSI went quiet before (" + o.repeat + " earlier time" + (o.repeat === 1 ? "" : "s") + " in " + SEA_KEEP_D + " days)");
  if (o.reKm != null && o.reKm >= FAR_KM) add(1, "heard again " + Math.round(o.reKm) + " km from where its course and speed put it");
  const level = pts >= 4 ? "High" : pts >= 2 ? "Moderate" : "Low";
  return { v: GRADE, level, pts, reasons, proposal: true, note: "Proposal only: the owner approves or rejects it. Not yet calibrated against known switch-offs." };
}

/**
 * One sweep of one box. features: the API's GeoJSON features. Updates state in place; returns { fixes, cells, quiet, events }.
 * box: an entry of BOXES. now: ms.
 */
export function sweepBox(state, box, features, now, sanc = null, ctx = null) {
  const id = box[0], B = boxState(state, id), events = [];
  if (!ctx) ctx = sweepContext(state, features, now); // a caller sweeping several boxes passes one context built from every feature
  // forget vessels not heard for STATE_KEEP_H before reading this sweep: after a long pause in the sweeps (the layer was off
  // in the paid version 4-13 Dec 2026) an old held ship must start afresh, never come back as "reappeared" after days or count
  // as a regular transmitter from reports a week old
  for (const [mmsi, v] of Object.entries(B.v)) if (now - v.last.t > STATE_KEEP_H * 36e5) delete B.v[mmsi];
  const held = new Map((state.events || []).map((e) => [evKey(e), e]));
  const hit = (x, p) => (sanc ? sanc(x.imo || (p && p.imo) || "", x.mmsi) : null);
  const fixes = [];
  for (const f of features || []) { const x = toFix(f); if (x && inBox(box, x.la, x.lo)) fixes.push(x); }
  const cells = coverage(fixes, now);
  B.cov.push({ t: now, cells }); B.cov = B.cov.slice(-COV_KEEP);
  for (const x of fixes) {
    const v = B.v[x.mmsi];
    if (!v) { B.v[x.mmsi] = { first: x.t, n: 1, last: x, trk: addPoint([], x) }; continue; }
    if (!(x.t > v.last.t)) continue; // nothing new heard
    const p = v.last, dt = (x.t - p.t) / 1000, d = km(p.la, p.lo, x.la, x.lo), kn = dt > 0 ? (d / 1.852) / (dt / 3600) : Infinity;
    const before = () => routeOut(trimTrack(v.trk || [[rnd(p.la, 3), rnd(p.lo, 3), tmin(p.t)]]));
    let ev = null;
    if (v.quiet) {
      ev = { k: "reappeared", box: id, mmsi: x.mmsi, name: x.name || p.name, type: x.type || p.type, flag: x.flag || p.flag,
        from: [p.la, p.lo, new Date(p.t).toISOString()], to: [x.la, x.lo, new Date(x.t).toISOString()], gap_h: Math.round((dt / 3600) * 10) / 10,
        km: Math.round(d * 10) / 10, kn: Math.round(kn * 10) / 10 };
      // dark-v2: where it could have been between the two fixes, and the grade with the distance from its projected position
      const gh = dt / 3600, pr = p.sog != null && p.cog != null && p.cog < 360 ? deadReckon(p.la, p.lo, p.cog, p.sog, gh) : null;
      const reKm = pr ? km(pr[0], pr[1], x.la, x.lo) : null, held = (state.hist || {})[x.mmsi] || [];
      ev.area = darkArea(p, gh, state, ctx, [x.la, x.lo]);
      if (ev.area.n === 0) ev.area.note = "no learned sea cell lies on a path it could sail in the gap: one of the two positions is doubtful";
      ev.grade = gradeDark({ gap_h: ev.gap_h, along: v.along, area: ev.area, repeat: held.filter((t) => t !== tmin(p.t)).length, reKm: reKm != null && reKm < 1e4 ? reKm : null });
      if (reKm != null) ev.off_dr_km = Math.round(reKm);
      delete v.quiet;
    } else if (dt >= JUMP_MIN_S && d >= JUMP_KM && kn > JUMP_KN) {
      ev = { k: "jump", box: id, mmsi: x.mmsi, name: x.name || p.name, type: x.type || p.type, flag: x.flag || p.flag,
        from: [p.la, p.lo, new Date(p.t).toISOString()], to: [x.la, x.lo, new Date(x.t).toISOString()], gap_h: Math.round((dt / 3600) * 100) / 100,
        km: Math.round(d * 10) / 10, kn: Math.round(kn) };
      v.jt = x.t; // dark-v2: positions around a jump are not trusted for a quiet flag (position_unreliable)
    }
    if (ev) {
      const imo = x.imo || p.imo || "", sm = hit(x, p);
      if (imo) ev.imo = imo;
      if (sm) ev.sanc = sm;
      ev.before = before(); ev.after = routeOut([[rnd(x.la, 3), rnd(x.lo, 3), tmin(x.t)]]);
      events.push(ev);
      // the route after a gap starts afresh at the new fix; later sweeps add to ev.after for AFTER_H hours
      v.trk = []; v.ev = { key: evKey(ev), until: x.t + AFTER_H * 36e5 };
    } else if (v.ev) {
      const e = held.get(v.ev.key);
      if (!e || x.t > v.ev.until) delete v.ev;
      else {
        const a = (e.after || []).map((q) => [q[0], q[1], tmin(Date.parse(q[2]))]);
        e.after = routeOut(addPoint(a, x, AFTER_MAX));
      }
    }
    v.trk = trimTrack(addPoint(v.trk || [], x));
    v.n++; v.last = x;
  }
  const cover = steady(B.cov), quiet = [], explained = [];
  for (const [mmsi, v] of Object.entries(B.v)) {
    if (now - v.last.t > STATE_KEEP_H * 36e5) { delete B.v[mmsi]; continue; }
    const q = quietCheck(v, box, cover, now);
    const why = q ? explain(v, mmsi, q, state, ctx) : [];
    if (q && why.length) {
      // dark-v2: a dark-v1 candidate an innocent explanation fits; listed with the reasons, never as quiet
      const f = v.last, row = { box: id, mmsi, name: f.name, type: f.type, la: f.la, lo: f.lo, sog: f.sog, cog: f.cog, last: new Date(f.t).toISOString(), gap_h: q.gap_h, why };
      if (f.imo) row.imo = f.imo;
      if (ctx.idt && ctx.idt.get(mmsi) > f.t) row.id_last = new Date(ctx.idt.get(mmsi)).toISOString();
      if (ctx.heard && ctx.heard.get(mmsi) > f.t) row.heard_last = new Date(ctx.heard.get(mmsi)).toISOString();
      explained.push(row);
      if (v.quiet) delete v.quiet;
    } else if (q) {
      v.quiet = 1;
      const f = v.last;
      const row = { box: id, mmsi, name: f.name, type: f.type, flag: f.flag, la: f.la, lo: f.lo, sog: f.sog, cog: f.cog, nav: f.nav, src: f.src,
        last: new Date(f.t).toISOString(), gap_h: q.gap_h, dr: q.dr, fixes: v.n,
        before: routeOut(trimTrack(v.trk && v.trk.length ? v.trk : [[rnd(f.la, 3), rnd(f.lo, 3), tmin(f.t)]])) };
      if (f.imo) row.imo = f.imo;
      const sm = hit(f, null); if (sm) row.sanc = sm;
      // dark-v2: area while dark and the switch-off grade (proposal)
      const along = q.dr.length ? q.dr.filter((p) => cover.has(cellOf(p[0], p[1]))).length / q.dr.length : null;
      v.along = along;
      const H = (state.hist = state.hist || {}), h = (H[mmsi] = H[mmsi] || []), t0 = tmin(f.t);
      if (!h.includes(t0)) h.push(t0);
      row.area = darkArea(f, q.gap_h, state, ctx);
      row.grade = gradeDark({ gap_h: q.gap_h, along, area: row.area, repeat: h.filter((t) => t !== t0).length });
      quiet.push(row);
    } else if (v.quiet && (now - v.last.t) / 36e5 > MAX_QUIET_H) delete v.quiet;
  }
  quiet.sort((a, b) => b.gap_h - a.gap_h || (a.mmsi < b.mmsi ? -1 : 1));
  explained.sort((a, b) => b.gap_h - a.gap_h || (a.mmsi < b.mmsi ? -1 : 1));
  return { fixes: fixes.length, cells: cells.length, steady: cover.size, quiet, explained, events };
}

/** adds new events (dropping exact repeats), keeps EVENT_KEEP_H hours and at most MAX_EVENTS, newest first */
export function keepEvents(old, add, now) {
  const seen = new Set(), out = [];
  for (const e of add.concat(old || [])) {
    const k = e.k + "|" + e.mmsi + "|" + e.to[2];
    if (seen.has(k)) continue; seen.add(k);
    if (e.k === "reappeared" && e.gap_h > STATE_KEEP_H) continue; // left over from a pause in the sweeps (see sweepBox): not a gap anyone measured
    if (now - Date.parse(e.to[2]) > EVENT_KEEP_H * 36e5) continue;
    out.push(e);
  }
  out.sort((a, b) => (a.to[2] < b.to[2] ? 1 : a.to[2] > b.to[2] ? -1 : 0));
  return out.slice(0, MAX_EVENTS);
}
