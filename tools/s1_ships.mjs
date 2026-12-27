// Radar ships ("s1ships-v2"): finds ships on a Sentinel-1 radar picture and checks each against AIS where an AIS source listens.
// OWNER-ONLY (docs/LOCKED_FEATURES.md, dark-ship sensing): the job's output is sealed; nothing here is a public file.
//
// What a "radar ship" is, step by step (an analyst can repeat every step by eye on the same picture in OSAP):
//   1. Picture: one Sentinel-1 IW scene, VH polarisation (ships stand out most against the sea in VH), 20 m pixels
//      (tools/s1_scenes.mjs readBox at level 1). Values are linear backscatter (gamma0), from the pass itself (GRD, placed on
//      the map by OSAP) or, when that is missing, from its terrain-corrected copy (RTC).
//   2. Sea (seamask-v2): the picture is cut into SEA_BLOCK x SEA_BLOCK pixel blocks (200 m). A block is sea when its MEDIAN
//      VH is below SEA_DB dB (open water is dark; land, ice ridges and towns are bright and stay bright in the median, a small
//      ship covers too few pixels to move it). A bright patch of at most ISLE_BLOCKS touching blocks with no map land in it is sea with
//      something on it: a ship of 200 m or more fills a block, and s1ships-v1 took it for land and cut it out with the water
//      around it (found 27 Dec 2026 against Danish AIS). Islets that are not on the map now come out as targets and are sorted
//      by step 5. Sea blocks touching a land block are dropped (SHORE_BLOCKS rings) so piers, quays and
//      breakwaters are never counted. Blocks whose centre is map land (s1land-v1: Natural Earth 1:10m on a 0.005-degree grid,
//      tools/s1_land.json) are land too, because dark desert and mudflats look like calm sea on radar. Then sea areas smaller than SEA_MIN_BLOCKS blocks (small lakes, harbour basins) are dropped.
//   3. Bright spots (CFAR): a sea pixel is bright when it is K_MEAN times the mean of the sea around it (a square ring of
//      BG_R pixels with a GUARD_R pixel hole, sea pixels only) AND above MIN_DB dB. The ring follows the local sea state,
//      so rough water raises the bar.
//   4. Ships: bright pixels that touch (8-neighbours, gaps up to MERGE_PX) form one target. A target keeps its brightness-
//      weighted centre, peak dB, pixel count and its length along the longest side; targets with fewer than MIN_PX pixels or
//      longer than MAX_LEN_M are dropped (speckle; land or ice edges). The length on the picture is longer than the ship: bright echoes
//      smear, so a 400 m ship can measure over 500 m, and MAX_LEN_M leaves room for that. A peak at the edge of the picture's data is dropped.
//   5. Fixed things: a target found within FIXED_M of a target on FIXED_PASSES or more earlier passes of the same place is
//      "fixed" (rocks, lighthouses, platforms, wind turbines, moored buoys) and is never a dark candidate.
//   6. AIS check (only where an AIS source covers the water, see `covered`): each target is matched to the AIS ships heard
//      within AIS_WIN_MIN minutes of the radar time, moved to that time along their reported course and speed. A moving ship
//      also shows up shifted along the satellite track (Doppler), so the match distance is MATCH_KM plus that shift's bound.
//      Unmatched, not fixed, inside AIS cover  => "dark candidate" (a PROPOSAL for the analyst, never a verdict).
//      Outside AIS cover                       => "radar only, AIS not checked" (never called dark).
//      Where AIS explains too few of the radar ships around a candidate (POOL_MIN, POOL_SHARE in classify) => "ais_thin".
//
// Limits stated with every result: 20 m pixels miss boats under ~20 m; wind streaks, rain cells, ice floes and wakes can make
// targets; a ship moving across the satellite's line of sight is drawn up to a few km off its true spot; AIS gaps of a
// terrestrial network near its range edge look the same as a ship that is not sending.

export const RULES = "s1ships-v2";
export const SEA_BLOCK = 10, SEA_DB = -20, SHORE_BLOCKS = 2, SEA_MIN_BLOCKS = 400, ISLE_BLOCKS = 4;
export const BG_R = 40, GUARD_R = 8, K_MEAN = 8, MIN_DB = -14, MERGE_PX = 2, MIN_PX = 3, MAX_LEN_M = 900;
export const FIXED_M = 150, FIXED_PASSES = 2;
export const POOL_MIN = 2, POOL_SHARE = 0.6;
export const AIS_WIN_MIN = 20, MATCH_KM = 1.0, DOPPLER_KM_PER_KN = 0.15, DOPPLER_MAX_KM = 3;

const db = (v) => 10 * Math.log10(v);
const lin = (d) => Math.pow(10, d / 10);

/** median of a small array (copied, sorted) */
function median(a) {
  if (!a.length) return NaN;
  const s = Float32Array.from(a).sort();
  return s[s.length >> 1];
}

/**
 * seamask-v2: Uint8Array(w*h), 1 = sea usable for ship finding. `extraLand(lat, lon)` (optional) marks map land too
 * (the land mask's cells), so a dark tidal flat or a frozen lake is not taken for sea.
 */
export function seaMask(r, o = {}) {
  const B = o.block || SEA_BLOCK, bw = Math.ceil(r.w / B), bh = Math.ceil(r.h / B), thr = lin(o.seaDb ?? SEA_DB);
  // 0 = no data, 1 = sea, 2 = bright (land or a big ship), 4 = map land
  const blk = new Uint8Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const vals = [];
    for (let y = by * B; y < Math.min(r.h, (by + 1) * B); y++) for (let x = bx * B; x < Math.min(r.w, (bx + 1) * B); x++) {
      const v = r.data[y * r.w + x];
      if (v === v) vals.push(v);
    }
    if (vals.length < B * B * 0.5) { blk[by * bw + bx] = 0; continue; }
    let land = median(vals) < thr ? 1 : 2;
    if (o.extraLand) { const [la, lo] = r.toLatLon(bx * B + B / 2, by * B + B / 2); if (o.extraLand(la, lo)) land = 4; }
    blk[by * bw + bx] = land;
  }
  // a small bright patch with no map land touching it is sea with something on it (step 2 in the header)
  const isle = o.isle ?? ISLE_BLOCKS;
  if (isle > 0) {
    const seen = new Uint8Array(bw * bh);
    for (let i = 0; i < bw * bh; i++) {
      if (blk[i] !== 2 || seen[i]) continue;
      const comp = [i];
      seen[i] = 1;
      for (let k = 0; k < comp.length; k++) {
        const y = (comp[k] / bw) | 0, x = comp[k] % bw;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const yy = y + dy, xx = x + dx, q = yy * bw + xx;
          if (yy >= 0 && xx >= 0 && yy < bh && xx < bw && !seen[q] && (blk[q] === 2 || blk[q] === 4)) { seen[q] = 1; comp.push(q); }
        }
      }
      if (comp.length <= isle && !comp.some((j) => blk[j] === 4)) for (const j of comp) blk[j] = 1;
    }
  }
  for (let i = 0; i < blk.length; i++) if (blk[i] === 4) blk[i] = 2;
  // drop SHORE_BLOCKS rings of sea next to land or the data edge
  const rings = o.shore ?? SHORE_BLOCKS;
  let cur = blk;
  for (let k = 0; k < rings; k++) {
    const nx = cur.slice();
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      if (cur[by * bw + bx] !== 1) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const y = by + dy, x = bx + dx;
        if (y < 0 || x < 0 || y >= bh || x >= bw || cur[y * bw + x] !== 1) { nx[by * bw + bx] = 3; dy = dx = 2; }
      }
    }
    cur = nx;
  }
  // keep sea areas of at least SEA_MIN_BLOCKS blocks (4-connected)
  const min = o.minBlocks ?? SEA_MIN_BLOCKS, seen = new Uint8Array(bw * bh), keep = new Uint8Array(bw * bh);
  for (let i = 0; i < bw * bh; i++) {
    if (cur[i] !== 1 || seen[i]) continue;
    const comp = [i], st = [i];
    seen[i] = 1;
    while (st.length) {
      const j = st.pop(), y = (j / bw) | 0, x = j % bw;
      for (const [yy, xx] of [[y - 1, x], [y + 1, x], [y, x - 1], [y, x + 1]]) {
        if (yy < 0 || xx < 0 || yy >= bh || xx >= bw) continue;
        const q = yy * bw + xx;
        if (!seen[q] && cur[q] === 1) { seen[q] = 1; st.push(q); comp.push(q); }
      }
    }
    if (comp.length >= min) for (const j of comp) keep[j] = 1;
  }
  const m = new Uint8Array(r.w * r.h);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (keep[((y / B) | 0) * bw + ((x / B) | 0)] && r.data[y * r.w + x] === r.data[y * r.w + x]) m[y * r.w + x] = 1;
  return m;
}

/** integral image of sea values and sea counts, (w+1)*(h+1) */
function integrals(r, m) {
  const W = r.w + 1, S = new Float64Array(W * (r.h + 1)), N = new Float64Array(W * (r.h + 1));
  for (let y = 0; y < r.h; y++) {
    let rs = 0, rn = 0;
    for (let x = 0; x < r.w; x++) {
      const i = y * r.w + x;
      if (m[i]) { rs += r.data[i]; rn++; }
      S[(y + 1) * W + x + 1] = S[y * W + x + 1] + rs;
      N[(y + 1) * W + x + 1] = N[y * W + x + 1] + rn;
    }
  }
  const box = (A, x0, y0, x1, y1) => { // inclusive-exclusive, clamped
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(r.w, x1); y1 = Math.min(r.h, y1);
    if (x1 <= x0 || y1 <= y0) return 0;
    return A[y1 * W + x1] - A[y0 * W + x1] - A[y1 * W + x0] + A[y0 * W + x0];
  };
  return { S, N, box };
}

/**
 * Finds radar ships on `r` (readBox of VH). Returns { rules, sea_px, targets: [{ lat, lon, peak_db, px, len_m, col, row }] }.
 * `vv` (optional, readBox of VV on the same grid) adds each target's VV peak (vv_db).
 */
export function detect(r, o = {}) {
  const m = o.mask || seaMask(r, o), I = integrals(r, m);
  const BR = o.bgR ?? BG_R, GR = o.guardR ?? GUARD_R, K = o.k ?? K_MEAN, floor = lin(o.minDb ?? MIN_DB);
  const hit = new Uint8Array(r.w * r.h);
  let sea = 0;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const i = y * r.w + x;
    if (!m[i]) continue;
    sea++;
    const v = r.data[i];
    if (!(v > floor)) continue;
    const n = I.box(I.N, x - BR, y - BR, x + BR + 1, y + BR + 1) - I.box(I.N, x - GR, y - GR, x + GR + 1, y + GR + 1);
    if (n < (2 * BR + 1) ** 2 * 0.3) continue; // too little sea around to judge
    const s = I.box(I.S, x - BR, y - BR, x + BR + 1, y + BR + 1) - I.box(I.S, x - GR, y - GR, x + GR + 1, y + GR + 1);
    if (v > K * (s / n)) hit[i] = 1;
  }
  // group bright pixels (8-neighbours, gaps up to MERGE_PX)
  const G = o.merge ?? MERGE_PX, lab = new Int32Array(r.w * r.h), targets = [];
  let id = 0;
  for (let i0 = 0; i0 < hit.length; i0++) {
    if (!hit[i0] || lab[i0]) continue;
    id++;
    const st = [i0], px = [];
    lab[i0] = id;
    while (st.length) {
      const j = st.pop(), y = (j / r.w) | 0, x = j % r.w;
      px.push(j);
      for (let dy = -1 - G; dy <= 1 + G; dy++) for (let dx = -1 - G; dx <= 1 + G; dx++) {
        const yy = y + dy, xx = x + dx;
        if (yy < 0 || xx < 0 || yy >= r.h || xx >= r.w) continue;
        const q = yy * r.w + xx;
        if (hit[q] && !lab[q]) { lab[q] = id; st.push(q); }
      }
    }
    if (px.length < (o.minPx ?? MIN_PX)) continue;
    let sw = 0, sx = 0, sy = 0, pk = 0, pki = px[0], xa = Infinity, xb = -1, ya = Infinity, yb = -1;
    for (const j of px) {
      const v = r.data[j], y = (j / r.w) | 0, x = j % r.w;
      sw += v; sx += v * x; sy += v * y;
      if (v > pk) { pk = v; pki = j; }
      xa = Math.min(xa, x); xb = Math.max(xb, x); ya = Math.min(ya, y); yb = Math.max(yb, y);
    }
    const len = Math.hypot(xb - xa + 1, yb - ya + 1) * r.px;
    if (len > (o.maxLen ?? MAX_LEN_M)) continue;
    const c = sx / sw, rr = sy / sw, [lat, lon] = r.toLatLon(c, rr);
    const t = { lat: +lat.toFixed(5), lon: +lon.toFixed(5), peak_db: +db(pk).toFixed(1), px: px.length, len_m: Math.round(len), col: Math.round(c), row: Math.round(rr) };
    if (o.vv) { let q = 0; for (const j of px) q = Math.max(q, o.vv.data[j] || 0); t.vv_db = q > 0 ? +db(q).toFixed(1) : null; }
    targets.push(t);
  }
  return { rules: RULES, sea_px: sea, sea_km2: Math.round(sea * r.px * r.px / 1e6), targets };
}

const R_KM = 6371;
export function km(a, b, c, d) {
  const p = Math.PI / 180, x = (d - b) * p * Math.cos(((a + c) / 2) * p), y = (c - a) * p;
  return R_KM * Math.hypot(x, y);
}

/** an AIS report moved to time t (ms) along its course and speed, forward or back (no move when either is missing or under 0.5 kn) */
export function moveTo(f, t) {
  if (f.sog == null || f.cog == null || f.sog < 0.5) return [f.la, f.lo];
  const h = Math.abs(t - f.t) / 36e5, d = f.sog * 1.852 * h, a = ((t >= f.t ? f.cog : f.cog + 180) * Math.PI) / 180; // a report after time t is moved back
  return [f.la + (d * Math.cos(a)) / 111.32, f.lo + (d * Math.sin(a)) / (111.32 * Math.cos((f.la * Math.PI) / 180))];
}

/**
 * Matches targets to AIS reports. ais: [{ mmsi, la, lo, t (ms), sog, cog }] (all reports heard, several per ship allowed:
 * the one nearest in time to `t` is used). Each AIS ship is used once (nearest target first). Returns targets with
 * `ais: { mmsi, km, dt_min }` or `ais: null`, and `ais_ships_in_view`: ships whose moved position is on the picture's sea.
 */
export function matchAis(targets, ais, t, o = {}) {
  const win = (o.winMin ?? AIS_WIN_MIN) * 60e3, best = new Map();
  for (const f of ais) {
    if (Math.abs(f.t - t) > win) continue;
    const b = best.get(f.mmsi);
    if (!b || Math.abs(f.t - t) < Math.abs(b.t - t)) best.set(f.mmsi, f);
  }
  const ships = [...best.values()].map((f) => { const [la, lo] = moveTo(f, t); return { f, la, lo, lim: (o.matchKm ?? MATCH_KM) + Math.min(DOPPLER_MAX_KM, (f.sog || 0) * DOPPLER_KM_PER_KN) }; });
  const pairs = [];
  targets.forEach((g, i) => { for (const s of ships) { const d = km(g.lat, g.lon, s.la, s.lo); if (d <= s.lim) pairs.push([d, i, s]); } });
  pairs.sort((a, b) => a[0] - b[0]);
  const usedT = new Set(), usedS = new Set(), out = targets.map((g) => ({ ...g, ais: null }));
  for (const [d, i, s] of pairs) {
    if (usedT.has(i) || usedS.has(s.f.mmsi)) continue;
    usedT.add(i); usedS.add(s.f.mmsi);
    out[i].ais = { mmsi: String(s.f.mmsi), km: +d.toFixed(2), dt_min: Math.round((s.f.t - t) / 6e4) };
  }
  const inView = o.onSea ? ships.filter((s) => o.onSea(s.la, s.lo)) : ships;
  return { targets: out, ais_ships: inView.length, ais_unmatched: inView.filter((s) => !usedS.has(s.f.mmsi)).map((s) => ({ mmsi: String(s.f.mmsi), lat: +s.la.toFixed(4), lon: +s.lo.toFixed(4), sog: s.f.sog })) };
}

/** tiles overlap at their edges (each read covers whole pixels), so a ship on an edge is found twice: keeps the larger of two
    targets within DEDUPE_M metres (also used when one pass's tiles are merged) */
export const DEDUPE_M = 100;
export function dedupe(targets, m = DEDUPE_M) {
  const out = [];
  for (const g of [...targets].sort((a, b) => b.px - a.px)) if (!out.some((h) => km(g.lat, g.lon, h.lat, h.lon) * 1000 <= m)) out.push(g);
  return out;
}

/** marks targets that sit within FIXED_M of targets found on FIXED_PASSES or more earlier passes (`prev`: arrays of [lat, lon] per pass) */
export function markFixed(targets, prev, o = {}) {
  const M = (o.fixedM ?? FIXED_M) / 1000, need = o.passes ?? FIXED_PASSES;
  return targets.map((g) => {
    let n = 0;
    for (const pass of prev) if (pass.some((p) => km(g.lat, g.lon, p[0], p[1]) <= M)) n++;
    return n >= need ? { ...g, fixed: n } : g;
  });
}

/**
 * What each target is for the analyst: "matched" (AIS ship there), "fixed", "dark_candidate" (inside AIS cover, no AIS ship,
 * not fixed: a PROPOSAL), or "not_checked" (no AIS source covers this water: radar only, never called dark).
 */
export function classify(targets, covered, o = {}) {
  const out = targets.map((g) => ({ ...g, status: g.ais ? "matched" : g.fixed ? "fixed" : !covered(g.lat, g.lon) ? "not_checked" : o.fixedReady === false ? "fixed_check_pending" : "dark_candidate" }));
  // AIS completeness (ais-share-v1): a terrestrial network inside its range can still miss many ships (Gulf of Finland, 16 Dec
  // 2026: Fintraffic heard 4 of ~50 radar ships off Kronstadt). Around each candidate (its 0.25-degree cell and the 8 next to it)
  // the radar ships AIS explains must be at least POOL_MIN and at least POOL_SHARE of the matched + unmatched ships there;
  // otherwise the candidate is "ais_thin": AIS too thin here to tell, never dark.
  const cellOf = (g) => [Math.floor(g.lat / 0.25), Math.floor(g.lon / 0.25)], pool = {};
  for (const g of out) {
    if (g.status !== "matched" && g.status !== "dark_candidate") continue;
    const [i, j] = cellOf(g);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = i + a + ":" + (j + b), q = (pool[k] = pool[k] || [0, 0]); q[g.status === "matched" ? 0 : 1]++; }
  }
  for (const g of out) {
    if (g.status !== "dark_candidate") continue;
    const [m, u] = pool[cellOf(g).join(":")] || [0, 0];
    if (m < (o.poolMin ?? POOL_MIN) || m / (m + u) < (o.poolShare ?? POOL_SHARE)) { g.status = "ais_thin"; g.pool = [m, m + u]; }
  }
  return out;
}

/** compiles tools/s1_land.json (s1land-v1, tools/make_s1_landgrid.py) into (lat, lon) => true on map land, for seaMask's extraLand */
export function landGrid(j) {
  if (!j || j.v !== "s1land-v1") return null;
  const A = Object.values(j.areas || {}), S = j.step;
  return (la, lo) => {
    for (const a of A) {
      const c = Math.floor((lo - a.x0) / S), r = Math.floor((la - a.y0) / S);
      if (c < 0 || r < 0 || c >= a.nx || r >= a.ny) continue;
      return a.rows[r].some((x) => c >= x[0] && c <= x[1]);
    }
    return false;
  };
}

// ---------- the job's areas, tiles, pass plan and AIS snapshots (tools/refresh_s1ships.mjs, tools/refresh_darkships.mjs) ----------
// Areas the job reads on every new Sentinel-1 pass. ais: the AIS source that listens there (Fintraffic Digitraffic through the
// ships-gone-quiet job), or null = radar only, AIS not checked (owner 16 Dec 2026: Taiwan, Korea, Hormuz radar only).
// seaH: height of the sea above the WGS 84 ellipsoid there in metres (EGM96 geoid, middle of the area), which places GRD pictures.
// [id, name, [minLon, minLat, maxLon, maxLat], ais, seaH]
export const AOIS = [
  ["gof_east", "Eastern Gulf of Finland (St Petersburg, Ust-Luga, Primorsk approaches)", [26.8, 59.55, 30.3, 60.45], "fintraffic", 15.5],
  ["gof_west", "Western Gulf of Finland (Helsinki-Tallinn)", [23.0, 59.35, 26.8, 60.2], "fintraffic", 18],
  ["hormuz", "Strait of Hormuz", [55.6, 25.9, 57.2, 27.0], "openwaters", -29],
  ["taiwan", "Taiwan Strait (middle)", [118.9, 23.6, 120.4, 25.2], "openwaters", 15],
  ["korea", "Korea Strait", [128.6, 34.0, 130.0, 35.3], "openwaters", 30],
];
export const TILE_KM2 = 4000, PREV_PASSES = 12, FIXED_READY = 4, SNAP_WIN_MIN = 15, SNAP_KEEP_H = 72, PLAN_EVERY_H = 3;

/** splits an area into tiles of at most TILE_KM2 (each read at 20 m stays under readBox's pixel cap) */
export function tiles(bb, maxKm2 = TILE_KM2) {
  const midLat = (bb[1] + bb[3]) / 2, w = (bb[2] - bb[0]) * 111.32 * Math.cos((midLat * Math.PI) / 180), h = (bb[3] - bb[1]) * 110.57;
  const n = Math.max(1, Math.ceil(Math.sqrt((w * h) / maxKm2))), nx = Math.max(1, Math.round(n * Math.sqrt(w / h))), ny = Math.max(1, Math.ceil((w * h) / maxKm2 / nx));
  const out = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x0 = bb[0] + ((bb[2] - bb[0]) * i) / nx, x1 = bb[0] + ((bb[2] - bb[0]) * (i + 1)) / nx, y0 = bb[1] + ((bb[3] - bb[1]) * j) / ny, y1 = bb[1] + ((bb[3] - bb[1]) * (j + 1)) / ny;
    out.push([+x0.toFixed(4), +y0.toFixed(4), +x1.toFixed(4), +y1.toFixed(4)]);
  }
  return out;
}

/**
 * Expected passes from recent ones: Sentinel-1C and -1D fly the same orbits half a cycle apart, so a relative orbit seen at
 * time t is flown again about 6 and 12 days later at the same time of day (within a minute). scenes: search() results of the
 * last 13 days. Returns [{ t (ms), rel, dir }] after `now`, within `aheadH` hours, one per pass.
 */
export function planPasses(scenes, now, aheadH = 36) {
  const out = [];
  for (const s of scenes) for (const d of [6, 12]) {
    const t = Date.parse(s.start) + d * 864e5;
    if (t > now - SNAP_WIN_MIN * 60e3 && t < now + aheadH * 36e5 && !out.some((p) => p.rel === s.relOrbit && Math.abs(p.t - t) < 30 * 60e3)) out.push({ t, rel: s.relOrbit, dir: s.dir });
  }
  return out.sort((a, b) => a.t - b.t);
}

/**
 * Adds a sweep's AIS reports to the snapshot kept for a pass (AIS can't be asked for the past, so the ships-gone-quiet job keeps
 * the reports heard around each expected pass): per ship, the newest report at or before the pass time and the first after it.
 * snap: { t, bb, v: { mmsi: [[la, lo, t_s, sog, cog]...] }, cells: [steadily covered cells] }; fixes: [{ mmsi, la, lo, t, sog, cog }].
 */
export function snapAdd(snap, fixes, cells) {
  const T = snap.t, [x0, y0, x1, y1] = snap.bb;
  for (const f of fixes) {
    if (!(f.lo >= x0 && f.lo <= x1 && f.la >= y0 && f.la <= y1) || Math.abs(f.t - T) > (SNAP_WIN_MIN + AIS_WIN_MIN) * 60e3) continue;
    const r = [+f.la.toFixed(5), +f.lo.toFixed(5), Math.round(f.t / 1000), f.sog == null ? null : f.sog, f.cog == null ? null : f.cog];
    const v = (snap.v[f.mmsi] = snap.v[f.mmsi] || []);
    const before = v.find((x) => x[2] * 1000 <= T), after = v.find((x) => x[2] * 1000 > T);
    if (f.t <= T) { if (!before || r[2] > before[2]) snap.v[f.mmsi] = [r, ...(after ? [after] : [])]; }
    else if (!after || r[2] < after[2]) snap.v[f.mmsi] = [...(before ? [before] : []), r];
  }
  snap.cells = [...new Set([...(snap.cells || []), ...(cells || [])])].sort();
  return snap;
}
/** the snapshot as AIS reports for matchAis (which uses each ship's report nearest the radar time) */
export function snapReports(snap) {
  const out = [];
  for (const [mmsi, v] of Object.entries(snap.v || {})) for (const r of v) out.push({ mmsi, la: r[0], lo: r[1], t: r[2] * 1000, sog: r[3], cog: r[4] });
  return out;
}
