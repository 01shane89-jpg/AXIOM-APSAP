// GPS jammer locator (rules "jamloc-v1", Shane 16 Dec 2026, idea 7 of 7). OWNER ONLY (tools/locked.mjs "jamloc").
//
// The GPS interference map (tools/gnss.mjs) says WHERE aircraft report poor GPS, cell by cell. This goes one step further and
// asks where a ground jammer would have to be for those aircraft to be hit, using one physical fact: a jammer on the ground
// can only reach an aircraft that is above its radio horizon. An aircraft at h feet sees about 1.23 * sqrt(h) nautical miles
// (plus a little for the jammer's own mast). So every aircraft reporting poor GPS draws a disc around itself, small when it
// flies low, large when it flies high; the jammer, if there is one, sits where those discs overlap. Aircraft reporting good
// GPS close by (well inside any plausible jamming range) count against a place.
//
// Method, per run, on the last WINDOW_S of reports kept in jamloc-state.json (live-air, sealed):
//   1. Cluster: 1° cells with at least MIN_BAD_AC distinct aircraft reporting poor GPS and a bad share of at least BAD_SHARE;
//      touching cells (8 neighbours) form one cluster. One aircraft with faulty equipment cannot make a cluster.
//   2. Candidates: a 0.1° grid (coarser for a big cluster) over the cluster's poor-GPS reports, padded by the largest circle.
//      For each place, a poor-GPS aircraft is "explained" when every one of its kept reports' horizon circles reaches it; a
//      good-GPS aircraft above the place's horizon is "against" when it was nearer than the jammer's reach. The reach is not
//      known, so take the reach with the fewest misfits (poor-GPS aircraft beyond it + good-GPS aircraft inside it).
//      Score = explained - misfits.
//   3. Area: places scoring within TOL (3%) of the aircraft of the best score. The estimate is that area's centre; its size
//      is the distance to the farthest place kept (at least MIN_R_NM). The best place's reach is given too.
//   4. Grade of the AREA, not of a jammer: "tight" (<= TIGHT_NM), "rough" (<= ROUGH_NM), "spread" (larger: the geometry does
//      not pin it). Coverage below MIN_COVER = "no single place fits" (several jammers, spoofing, or equipment).
// What it is not: a jammer may be airborne or on a ship, may point its beam, and spoofing can look the same; the area is
// where a ground jammer could be given what aircraft reported, not a finding that one is there.
// By hand in OSAP: switch on the GPS interference map, read the poor-GPS aircraft and their altitudes in the red cells, draw
// each one's horizon ring (1.23 x the square root of the altitude in feet, in nm) and look where the rings overlap.
//
// The planted case (proof()) builds a made-up jammer and made-up aircraft every run and must find it; when it does not, the
// workflow's last step goes red and the app hides the areas.
import { navState } from "./gnss.mjs";

export const SCHEMA = "osap-jamloc/1", STATE = "osap-jamloc-state/1", RULES = "jamloc-v1";
export const WINDOW_S = 3600, KEEP_H = 24, MIN_BAD_AC = 5, BAD_SHARE = 0.25, GRID = 0.1, MAST_NM = 12, R_MAX = 250;
export const MIN_COVER = 0.7, TIGHT_NM = 60, ROUGH_NM = 150, MAX_PTS = 80000, GOOD_PER_CELL = 40;
export const MAX_AC = 400, MAX_CAND = 12000, TOL = 0.03, MIN_R_NM = 10;
export const SPELL_NM = 120;
const R = 3440.065; // earth radius, nm
const rad = (d) => (d * Math.PI) / 180;
export function nm(la1, lo1, la2, lo2) {
  const a = Math.sin(rad(la2 - la1) / 2) ** 2 + Math.cos(rad(la1)) * Math.cos(rad(la2)) * Math.sin(rad(lo2 - lo1) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
/** Radio horizon in nm between an aircraft at altFt and a ground jammer with a modest mast. */
export function horizon(altFt) { return Math.min(R_MAX, 1.23 * Math.sqrt(Math.max(0, altFt)) + MAST_NM); }
const cellKey = (la, lo) => Math.floor(la) + "_" + Math.floor(lo);

export function emptyState() { return { schema: STATE, pts: [], spells: [] }; }
export function readState(j) { return j && j.schema === STATE && Array.isArray(j.pts) ? j : emptyState(); }

/** One readsb record to a point [hex, lat, lon, altFt, bad 0/1, t] (null when it says nothing about GPS). A GPS-lost record
 *  also gives its last good position as a good point (readsb gpsOkLat / gpsOkLon). */
export function pointsOf(a, t) {
  const s = navState(a); if (s == null) return [];
  const alt = typeof a.alt_geom === "number" ? a.alt_geom : typeof a.alt_baro === "number" ? a.alt_baro : null;
  if (alt == null || alt < 500) return [];
  const hex = String(a.hex).toLowerCase(), out = [[hex, +a.lat.toFixed(3), +a.lon.toFixed(3), Math.round(alt), s ? 1 : 0, t]];
  if (s === 3 && typeof a.gpsOkLat === "number" && typeof a.gpsOkLon === "number") out.push([hex, +a.gpsOkLat.toFixed(3), +a.gpsOkLon.toFixed(3), Math.round(alt), 0, t]);
  return out;
}
/** Keep this sweep's points: every bad one, and good ones only in cells that have a bad one (capped per cell). */
export function step(state, sweepPts, nowS) {
  const badCells = new Set();
  for (const p of sweepPts) if (p[4]) { const a = Math.floor(p[1]), b = Math.floor(p[2]); for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) badCells.add(a + i + "_" + (b + j)); }
  const perCell = {}, keep = [];
  for (const p of sweepPts) {
    const k = cellKey(p[1], p[2]);
    if (p[4]) { keep.push(p); continue; }
    if (!badCells.has(k)) continue;
    if ((perCell[k] = (perCell[k] | 0) + 1) > GOOD_PER_CELL) continue;
    keep.push(p);
  }
  const pts = state.pts.filter((p) => p[5] > nowS - WINDOW_S).concat(keep);
  state.pts = pts.length > MAX_PTS ? pts.slice(pts.length - MAX_PTS) : pts;
  return state;
}

function clusters(pts) {
  const cells = {};
  for (const p of pts) { const k = cellKey(p[1], p[2]), c = (cells[k] = cells[k] || { bad: new Set(), all: new Set() }); c.all.add(p[0]); if (p[4]) c.bad.add(p[0]); }
  const hot = new Set(Object.keys(cells).filter((k) => cells[k].bad.size >= MIN_BAD_AC && cells[k].bad.size / cells[k].all.size >= BAD_SHARE));
  const seen = new Set(), out = [];
  for (const k of hot) {
    if (seen.has(k)) continue;
    const grp = [], q = [k]; seen.add(k);
    while (q.length) {
      const c = q.pop(); grp.push(c); const [a, b] = c.split("_").map(Number);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const n = a + i + "_" + (b + j); if (hot.has(n) && !seen.has(n)) { seen.add(n); q.push(n); } }
    }
    out.push(grp.sort());
  }
  return out;
}

/** Locate one cluster of cells. Returns the area or null. */
export function locateCluster(cellsIn, pts) {
  const cs = new Set(cellsIn);
  const bad = pts.filter((p) => p[4] && cs.has(cellKey(p[1], p[2])));
  if (!bad.length) return null;
  const badAc = [...new Set(bad.map((p) => p[0]))];
  let la0 = 90, la1 = -90, lo0 = 180, lo1 = -180, rMax = 0;
  for (const p of bad) { la0 = Math.min(la0, p[1]); la1 = Math.max(la1, p[1]); lo0 = Math.min(lo0, p[2]); lo1 = Math.max(lo1, p[2]); rMax = Math.max(rMax, horizon(p[3])); }
  const padLa = rMax / 60, midLa = (la0 + la1) / 2, padLo = rMax / (60 * Math.max(0.2, Math.cos(rad(midLa))));
  // the jammer must be within every disc of some report of each aircraft: the box of candidates is padded by the largest disc,
  // but capped so one high aircraft cannot make the grid huge
  const gLa0 = Math.max(-89, la0 - Math.min(padLa, 4)), gLa1 = Math.min(89, la1 + Math.min(padLa, 4));
  const gLo0 = lo0 - Math.min(padLo, 6), gLo1 = lo1 + Math.min(padLo, 6);
  const step_ = GRID * Math.max(1, Math.ceil(Math.sqrt(((gLa1 - gLa0) / GRID) * ((gLo1 - gLo0) / GRID) / MAX_CAND)));
  // good points near the cluster, by aircraft (an aircraft that also reported bad is not counted against)
  const badSet = new Set(badAc);
  const good = pts.filter((p) => !p[4] && !badSet.has(p[0]) && p[1] > gLa0 - 4 && p[1] < gLa1 + 4 && p[2] > gLo0 - 6 && p[2] < gLo1 + 6);
  // each poor-GPS report is a constraint (the jammer was above that aircraft's horizon then), so an aircraft counts for a
  // place only when ALL its kept reports reach it; per aircraft keep its lowest report (the tightest circle) plus its first
  // and last, and at most MAX_AC aircraft (spread evenly) so a busy area stays quick
  const byAc = {}; for (const p of bad) (byAc[p[0]] = byAc[p[0]] || []).push(p);
  let acs = Object.keys(byAc).sort().map((h) => {
    const ps = byAc[h].sort((a, b) => a[5] - b[5]), low = ps.reduce((m, p) => (p[3] < m[3] ? p : m), ps[0]);
    return [...new Set([low, ps[0], ps[ps.length - 1]])].map((p) => [p[1], p[2], horizon(p[3])]);
  });
  if (acs.length > MAX_AC) { const k = acs.length / MAX_AC; acs = Array.from({ length: MAX_AC }, (_, i) => acs[Math.floor(i * k)]); }
  // aircraft reporting good GPS: each report is [lat, lon, horizon]; at most MAX_AC aircraft, one report each (its lowest)
  const gAc = {}; for (const g of good) if (!gAc[g[0]] || g[3] < gAc[g[0]][3]) gAc[g[0]] = g;
  let goods = Object.keys(gAc).sort().map((h) => [gAc[h][1], gAc[h][2], horizon(gAc[h][3])]);
  if (goods.length > MAX_AC) { const k = goods.length / MAX_AC; goods = Array.from({ length: MAX_AC }, (_, i) => goods[Math.floor(i * k)]); }
  // For a place: poor-GPS aircraft whose circles all reach it are "explained" if the jammer's reach is at least their farthest
  // report; good-GPS aircraft above its horizon are "against" if they were nearer than that reach. The reach is unknown, so
  // take the one with the fewest misfits (poor-GPS beyond the reach + good-GPS inside it). Score = explained - misfits.
  const cand = [];
  let best = -Infinity, bestCov = 0;
  for (let la = gLa0; la <= gLa1 + 1e-9; la += step_) for (let lo = gLo0; lo <= gLo1 + 1e-9; lo += step_) {
    const bd = [];
    for (const ps of acs) { let mx = 0, okA = true; for (const p of ps) { const d = nm(la, lo, p[0], p[1]); if (d > p[2]) { okA = false; break; } if (d > mx) mx = d; } if (okA) bd.push(mx); }
    if (!bd.length) continue;
    const gd = []; for (const g of goods) { const d = nm(la, lo, g[0], g[1]); if (d <= g[2]) gd.push(d); }
    bd.sort((x, y) => x - y); gd.sort((x, y) => x - y);
    // reach P just covering the i-th nearest poor-GPS aircraft: misfits = poor beyond (n-1-i) + good within P
    let mis = Infinity, reach = 0, j = 0;
    for (let i = 0; i < bd.length; i++) { while (j < gd.length && gd[j] <= bd[i]) j++; const m = bd.length - 1 - i + j; if (m < mis) { mis = m; reach = bd[i]; } }
    const sc = bd.length - mis;
    if (sc > best) { best = sc; bestCov = bd.length; }
    cand.push([la, lo, sc, bd.length, mis, reach]);
  }
  if (!cand.length || best <= 0) return null;
  const tol = Math.max(2, Math.round(TOL * acs.length));
  const area = cand.filter((c) => c[2] >= best - tol);
  const cla = area.reduce((t, c) => t + c[0], 0) / area.length, clo = area.reduce((t, c) => t + c[1], 0) / area.length;
  const radius = Math.max(MIN_R_NM, ...area.map((c) => nm(cla, clo, c[0], c[1])));
  const top = cand.filter((c) => c[2] === best)[0], minAg = top[4], reach = top[5];
  const cover = bestCov / acs.length; // share of the poor-GPS aircraft used that a single place explains
  const lowest = Math.min(...bad.map((p) => p[3]));
  const quality = cover < MIN_COVER ? "no_single_place" : radius <= TIGHT_NM ? "tight" : radius <= ROUGH_NM ? "rough" : "spread";
  return {
    centre: [+cla.toFixed(2), +clo.toFixed(2)], radius_nm: Math.round(radius), quality, cover: Math.round(cover * 100) / 100,
    bad_ac: Object.keys(byAc).length, bad_reports: bad.length, against: minAg, reach_nm: Math.round(reach), lowest_bad_ft: lowest, cells: cellsIn.length,
    bbox: [+Math.max(-90, cla - radius / 60).toFixed(2), +(clo - radius / (60 * Math.max(0.2, Math.cos(rad(cla))))).toFixed(2), +Math.min(90, cla + radius / 60).toFixed(2), +(clo + radius / (60 * Math.max(0.2, Math.cos(rad(cla))))).toFixed(2)],
    from: Math.min(...bad.map((p) => p[5])), to: Math.max(...bad.map((p) => p[5])),
  };
}
export function locate(pts) { return clusters(pts).map((c) => locateCluster(c, pts)).filter(Boolean).sort((a, b) => b.bad_ac - a.bad_ac); }

/** Carry spells: an area seen again within SPELL_NM of a spell's last centre continues it. Kept KEEP_H hours. */
export function spells(prev, areas, nowS) {
  const out = (prev || []).filter((s) => s.last > nowS - KEEP_H * 3600).map((s) => Object.assign({}, s));
  for (const a of areas) {
    if (a.quality === "no_single_place") continue;
    const s = out.find((x) => nm(x.centre[0], x.centre[1], a.centre[0], a.centre[1]) <= SPELL_NM && x.last >= nowS - 2 * 3600);
    if (s) { s.last = nowS; s.runs++; s.centre = a.centre; s.radius_nm = a.radius_nm; s.quality = a.quality; s.max_bad_ac = Math.max(s.max_bad_ac, a.bad_ac); }
    else out.push({ id: "j" + nowS.toString(36) + out.length, first: nowS, last: nowS, runs: 1, centre: a.centre, radius_nm: a.radius_nm, quality: a.quality, max_bad_ac: a.bad_ac });
  }
  return out;
}
/** Gone-quiet aircraft (airdark events) whose last position sits inside a located area: event cues for the Dark fleet. */
export function eventCues(areas, airEvents) {
  const out = [];
  for (const e of airEvents || []) {
    if (!e || !e.hex || !isFinite(e.lat) || !isFinite(e.lon) || !e.last_t) continue;
    const hit = areas.filter((a) => a.quality !== "no_single_place").map((a) => ({ a, d: nm(e.lat, e.lon, a.centre[0], a.centre[1]) })).filter((x) => x.d <= x.a.radius_nm + horizon(e.alt || 0)).sort((x, y) => x.d - y.d)[0];
    if (!hit) continue;
    out.push({ key: "air:" + e.hex + "@" + e.last_t, kind: "air", hex: e.hex, cs: e.cs || "", last_t: e.last_t, lat: e.lat, lon: e.lon, alt: e.alt, nm: Math.round(hit.d), area: hit.a.centre, area_r: hit.a.radius_nm, quality: hit.a.quality });
  }
  return out;
}

// ---------------- planted case ----------------
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
/** Made-up jammer and aircraft. Each aircraft is bad when it is within both the jammer's horizon to it and POWER_NM. */
export function plantedPoints(jam, seed, opts) {
  const o = Object.assign({ n: 700, power: 110, t: 1000000, faulty: 0, resist: 0 }, opts || {});
  const r = rng(seed), pts = [];
  for (let i = 0; i < o.n; i++) {
    const la = jam[0] + (r() - 0.5) * 7, lo = jam[1] + (r() - 0.5) * 9, alt = Math.round(3000 + r() * 36000);
    const d = nm(jam[0], jam[1], la, lo), roll = r(), bad = d <= Math.min(horizon(alt), o.power) && roll >= o.resist ? 1 : 0;
    pts.push(["p" + seed.toString(16) + i.toString(16).padStart(3, "0"), +la.toFixed(3), +lo.toFixed(3), alt, bad, o.t + i]);
  }
  // aircraft with faulty equipment far away, one per cell: must not make a cluster
  for (let i = 0; i < o.faulty; i++) pts.push(["f" + i, +(jam[0] + 20 + i * 1.5).toFixed(3), +(jam[1] + i * 1.5).toFixed(3), 35000, 1, o.t + i]);
  return pts;
}
export const PLANTED = { jam: [40.4, 30.2], seed: 7 };
export function proof() {
  const cases = [];
  const pts = plantedPoints(PLANTED.jam, PLANTED.seed, { faulty: 6 });
  const areas = locate(pts);
  const a = areas[0], d = a ? nm(a.centre[0], a.centre[1], PLANTED.jam[0], PLANTED.jam[1]) : Infinity;
  cases.push({ case: "made-up jammer found", ok: !!a && d <= Math.max(40, a.radius_nm) && a.quality !== "no_single_place", nm: Math.round(d) });
  cases.push({ case: "the area holds the made-up jammer", ok: !!a && d <= a.radius_nm });
  cases.push({ case: "faulty aircraft far away make no area", ok: areas.length === 1 });
  // a tenth of the aircraft in reach keep good GPS (better receivers): the area must still hold the jammer
  const rs = locate(plantedPoints(PLANTED.jam, 13, { resist: 0.1 }))[0], rd = rs ? nm(rs.centre[0], rs.centre[1], PLANTED.jam[0], PLANTED.jam[1]) : Infinity;
  cases.push({ case: "still found when a tenth of aircraft resist", ok: !!rs && rd <= rs.radius_nm, nm: isFinite(rd) ? Math.round(rd) : null });
  const none = locate(plantedPoints(PLANTED.jam, 11, { power: 0, faulty: 6 }));
  cases.push({ case: "no jammer, no area", ok: none.length === 0 });
  const ev = eventCues(areas, [{ hex: "p7plant", cs: "PLANT1", lat: PLANTED.jam[0] + 0.3, lon: PLANTED.jam[1], alt: 20000, last_t: 999 }, { hex: "far", lat: -10, lon: 100, alt: 30000, last_t: 1 }]);
  cases.push({ case: "gone-quiet aircraft inside the area gets an event cue", ok: ev.length === 1 && ev[0].key === "air:p7plant@999" });
  return { ok: cases.every((c) => c.ok), cases };
}

export function publish(areas, sp, evCues, built, prf, inputs) {
  const ok = !!(prf && prf.ok);
  return {
    schema: SCHEMA, rules: RULES, built, window_s: WINDOW_S, proof: prf, inputs,
    areas: ok ? areas : [], spells: ok ? sp : [], events: ok ? evCues : [],
    counts: { areas: areas.length, tight: areas.filter((a) => a.quality === "tight").length, rough: areas.filter((a) => a.quality === "rough").length, spread: areas.filter((a) => a.quality === "spread").length, no_single_place: areas.filter((a) => a.quality === "no_single_place").length, events: evCues.length },
    method: "Each aircraft reporting poor GPS (NACp < 8, NIC < 7 or GPS lost) in the last hour draws its radio horizon (1.23 x square root of altitude in feet, nm, plus " + MAST_NM + " nm for a mast); a ground jammer would sit where those circles overlap. Aircraft reporting good GPS above a place's horizon and nearer than the jammer's reach count against it; the reach is the one with the fewest misfits. Clusters need " + MIN_BAD_AC + " poor-GPS aircraft in a 1° cell.",
    note: "Where a ground jammer could be, given what aircraft reported about their own GPS. Not a finding that one is there: a jammer can be airborne or on a ship, can point its beam, and spoofing or equipment faults can look the same.",
  };
}
