// Possible radar emitters from Sentinel-1, rules "rfi-v1", fixed and versioned so every marker can be explained.
// Run by tools/refresh_rfi.mjs (.github/workflows/refresh-rfi.yml).
//
// Source: the RFI annotation file ESA's processor writes into every Sentinel-1 Level-1 product (IPF 3.4 and later), read from
// the Microsoft Planetary Computer copy of the GRD archive (free, anonymous access token, no account or key). Copernicus
// Sentinel data: free and open, commercial use allowed with the credit "Contains modified Copernicus Sentinel data".
//
// What is measured: while imaging, Sentinel-1 regularly switches its transmitter off and only listens ("noise sensing"), about
// every 5 to 6 seconds in each of the three IW sub-swaths. ESA's processor tests each of those listen-only packets for
// radio-frequency interference and writes rfiDetected true or false (rfiDetectionFromNoiseReport). With the transmitter off,
// anything strong in the packet came from a transmitter on the ground (or at sea) inside the antenna beam at that moment, in
// Sentinel-1's receive band around 5.405 GHz (C band). OSAP places each packet on the ground: along track from its time in the
// scene, across track as the sub-swath the beam was pointed at.
//
// Where a packet sits: the scene footprint corners (STAC, in image order: last line near range, first line near range, first
// line far range, last line far range; under 1 km from the product's own tie points inside the scene), the packet time as a
// fraction of the scene's duration, AZ_KM either side along track (azimuth beam sweep plus margin), and the sub-swath's share
// of the ground range (SWATH, from the products' noise vectors, within about 1 %). The emitter's position across the
// sub-swath (about 85 km wide) is not in the packet: a streak's range position in the image is set by the emitter's pulse
// timing, not by its distance. Passes from other orbits and the opposite direction cross the strip at other angles; where
// flagged strips from several looks cross, the emitter's position narrows to a few cells.
//
// What a marker is: a "possible emitter", the 0.1-degree cell where flagged listen-only packets from at least MIN_HITS passes
// on MIN_DAYS different days overlap, and at least MIN_RATIO of all packets that looked at the cell were flagged. A single flag
// is common (ship radars, passing aircraft, other satellites) and is never shown. What it is not: an identification, a
// military radar, or a confirmed transmitter. Only emitters inside Sentinel-1's listening slice (5.405 GHz, about 5.38 to
// 5.43 GHz) are visible at all: most C-band weather radars (5.6 GHz) are not (tools/rfi_check_known.mjs). Nothing is said
// about who operates one. "New" means flagged repeatedly in the last RECENT_D days but never in at least BASE_MIN_OBS earlier looks;
// "quiet" means flagged before but not in at least BASE_MIN_OBS looks in the last RECENT_D days.
export const RULES = "rfi-v1", SCHEMA = "osap-rfi/1";
export const WINDOW_D = 90, RECENT_D = 30, CELL = 0.1, AZ_KM = 10;
export const MIN_HITS = 3, MIN_DAYS = 3, MIN_RATIO = 0.35, CONTRAST = 2.5, MIN_OBS = 4, BASE_MIN_OBS = 4, MAX_CELLS = 400, MAX_SITES = 6000, MAX_PASSES = 4, MERGE_KM = 35, R_MIN = 30;
// act-v1: each site's on/off history over the window, and "active again" after a quiet spell (see activity())
export const ACT = "act-v1", BACK_HITS = 2, BACK_RECENT_D = 14, BACK_GAP_LOOKS = 4, BACK_GAP_D = 21, BACK_QUIET_D = 14, HOLE_SHARE = 0.4;
export const SWATH = { IW1: [0, 0.34], IW2: [0.335, 0.69], IW3: [0.685, 1] };
export const SW_NAMES = ["IW1", "IW2", "IW3"];
export const SOURCE = {
  id: "s1-rfi", name: "Copernicus Sentinel-1 RFI annotation (ESA)", host: "Microsoft Planetary Computer", lic: "Copernicus Sentinel data, free and open (credit required)",
  credit: "Contains modified Copernicus Sentinel data", nc: false,
  stac: "https://planetarycomputer.microsoft.com/api/stac/v1", // token: the storage-account endpoint first. From 5 Dec 2026 the collection endpoint (tokens[1]) answered 502 "Backend returned
  // 400" to GitHub Actions while the account one answered 200, and the job read no new scenes for three days (stuck data)
  token: "https://planetarycomputer.microsoft.com/api/sas/v1/token/sentinel1euwest/s1-grd",
  tokens: ["https://planetarycomputer.microsoft.com/api/sas/v1/token/sentinel1euwest/s1-grd", "https://planetarycomputer.microsoft.com/api/sas/v1/token/sentinel-1-grd"],
};
const MAX_XML = 2e6;

function tag(b, k) { const m = new RegExp("<" + k + ">([^<]{0,80})</" + k + ">").exec(b); return m ? m[1].trim() : null; }
const ms = (s) => (s ? Date.parse(/Z$/.test(s) ? s : s + "Z") : NaN);

/** the RFI annotation XML to { mit, start, stop, n: [[sw (0-2), ms after start, det 0/1, psd]] } or null if it is not one.
 *  Only the listen-only noise reports are used in rfi-v1; the per-burst reports measure the echo and are dominated by the
 *  scene itself (sea clutter scores as high as interference), so they are left out. */
export function parseRfi(xml) {
  if (typeof xml !== "string" || xml.length > MAX_XML || xml.indexOf("<rfi>") < 0) return null;
  const head = /<adsHeader>([\s\S]{0,2000}?)<\/adsHeader>/.exec(xml);
  if (!head) return null;
  const start = ms(tag(head[1], "startTime")), stop = ms(tag(head[1], "stopTime"));
  if (!isFinite(start) || !isFinite(stop) || stop <= start || stop - start > 600e3) return null;
  const n = [];
  const re = /<rfiDetectionFromNoiseReport>([\s\S]{0,1200}?)<\/rfiDetectionFromNoiseReport>/g;
  let m;
  while ((m = re.exec(xml)) && n.length < 400) {
    const sw = SW_NAMES.indexOf(tag(m[1], "swath")), t = ms(tag(m[1], "noiseSensingTime")), det = tag(m[1], "rfiDetected");
    if (sw < 0 || !isFinite(t) || (det !== "true" && det !== "false")) continue;
    const psd = +tag(m[1], "maxRfiPsd");
    n.push([sw, Math.round(t - start), det === "true" ? 1 : 0, isFinite(psd) ? Math.round(psd * 10) / 10 : 0]);
  }
  // the per-burst reports (one per burst of about 2.75 s in each sub-swath, end to end): only the time-domain share of affected
  // echo lines is kept. It is not used to find sites (over the sea, clutter raises it too) but to place them along track: where a
  // site's flags come from, the burst that saw the transmitter best stands out from the rest of its pass (fixSites)
  const b = [], rb = /<rfiBurstReport>([\s\S]{0,2500}?)<\/rfiBurstReport>/g;
  while ((m = rb.exec(xml)) && b.length < 300) {
    const sw = SW_NAMES.indexOf(tag(m[1], "swath")), t = ms(tag(m[1], "azimuthTime")), td = /<timeDomainRfiReport>\s*<percentageAffectedLines>([^<]{0,30})</.exec(m[1]);
    const v = td ? +td[1] : NaN;
    if (sw < 0 || !isFinite(t) || !isFinite(v)) continue;
    b.push([sw, Math.round(t - start), Math.round(Math.max(0, Math.min(100, v)) * 10) / 10]);
  }
  return { mit: (tag(xml, "rfiMitigationApplied") || "").slice(0, 30), start, stop, n, b };
}

/** a STAC item (as listed by refresh_rfi) and its parsed annotation to the compact scene record kept in state.json */
export function sceneRecord(f, p) {
  const g = f && f.geometry, q = g && g.type === "Polygon" && g.coordinates && g.coordinates[0];
  if (!p || !Array.isArray(q) || q.length !== 5 || !q.every((c) => Array.isArray(c) && isFinite(c[0]) && isFinite(c[1]))) return null;
  const pr = f.properties || {}, href = String(((f.assets || {})["schema-product-vv"] || (f.assets || {})["schema-product-hh"] || {}).href || "");
  const path = (/\/GRD\/(\d{4}\/\d\d?\/\d\d?\/IW\/[A-Z]{2}\/S1[A-Z]_IW_GRD[A-Z]_[0-9A-Z_]+)\/annotation\//.exec(href) || [])[1] || "";
  return {
    id: String(f.id).replace(/[^\w]/g, "").slice(0, 80), path,
    t: new Date(p.start).toISOString().slice(0, 19) + "Z", d: Math.round(p.stop - p.start),
    sat: String(pr.platform || "").replace(/^sentinel-/i, "S").toUpperCase().slice(0, 4), dir: pr["sat:orbit_state"] === "descending" ? "D" : "A",
    rel: +pr["sat:relative_orbit"] || 0,
    c: q.slice(0, 4).map((c) => [Math.round(c[0] * 1e4) / 1e4, Math.round(c[1] * 1e4) / 1e4]),
    n: p.n.map((x) => [x[0], Math.round(x[1] / 100), x[2] ? Math.max(0.1, x[3]) : 0]), // [sw, deciseconds, psd if flagged else 0]
    b: (p.b || []).map((x) => [x[0], Math.round(x[1] / 100), Math.round(x[2] * 10)]), // bursts [sw, deciseconds from start, affected lines in 0.1 %]
  };
}

export function km(a, b, c, d) {
  const r = Math.PI / 180, x = Math.sin((c - a) * r / 2), y = Math.sin((d - b) * r / 2);
  return 12742 * Math.asin(Math.sqrt(x * x + Math.cos(a * r) * Math.cos(c * r) * y * y));
}
const wrap = (lo) => ((((lo + 180) % 360) + 360) % 360) - 180;

/** footprint corners to an image-coordinate mapper: u (0 first line .. 1 last line), v (0 near .. 1 far) -> [lon (unwrapped), lat] */
export function mapper(c) {
  const ref = c[1][0], un = (lo) => lo + (lo - ref > 180 ? -360 : lo - ref < -180 ? 360 : 0);
  const A = [un(c[1][0]), c[1][1]], B = [un(c[2][0]), c[2][1]], C = [un(c[0][0]), c[0][1]], E = [un(c[3][0]), c[3][1]]; // first-near, first-far, last-near, last-far
  const at = (u, v) => [(1 - u) * (1 - v) * A[0] + (1 - u) * v * B[0] + u * (1 - v) * C[0] + u * v * E[0], (1 - u) * (1 - v) * A[1] + (1 - u) * v * B[1] + u * (1 - v) * C[1] + u * v * E[1]];
  const mid0 = at(0, 0.5), mid1 = at(1, 0.5);
  return { at, azKm: km(mid0[1], mid0[0], mid1[1], mid1[0]) };
}

/** the ground quad (4 [lon, lat], lon unwrapped) one listen-only packet looked at, or null when it falls outside the scene */
export function sampleQuad(s, x) {
  const M = s._m || (s._m = mapper(s.c));
  const u = x[1] * 100 / s.d, du = M.azKm > 0 ? AZ_KM / M.azKm : 0.05, sw = SWATH[SW_NAMES[x[0]]];
  if (!sw || !isFinite(u) || u < -du || u > 1 + du) return null;
  const u0 = Math.max(-0.05, u - du), u1 = Math.min(1.05, u + du);
  return [M.at(u0, sw[0]), M.at(u0, sw[1]), M.at(u1, sw[1]), M.at(u1, sw[0])];
}

function inQuad(q, x, y) {
  let ins = false;
  for (let i = 0, j = 3; i < 4; j = i++) {
    const xi = q[i][0], yi = q[i][1], xj = q[j][0], yj = q[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}
export const cellKey = (ix, iy) => ix + ":" + iy;
export const cellOf = (lon, lat) => [Math.floor((wrap(lon) + 180) / CELL), Math.floor((lat + 90) / CELL)];
export const cellCenter = (ix, iy) => [-180 + (ix + 0.5) * CELL, -90 + (iy + 0.5) * CELL];
/** calls fn(key) for every 0.1-degree cell whose centre lies inside the quad */
export function eachCell(q, fn) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of q) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  if (x1 - x0 > 20 || y1 - y0 > 20) return; // a broken footprint, not a beam
  const nx = Math.round(360 / CELL);
  for (let iy = Math.floor((y0 + 90) / CELL); iy <= Math.floor((y1 + 90) / CELL); iy++) {
    const y = -90 + (iy + 0.5) * CELL;
    if (y < -90 || y > 90) continue;
    for (let jx = Math.floor((x0 + 180) / CELL); jx <= Math.floor((x1 + 180) / CELL); jx++) {
      const x = -180 + (jx + 0.5) * CELL;
      if (inQuad(q, x, y)) fn(cellKey(((jx % nx) + nx) % nx, iy));
    }
  }
}

/** scenes (compact records) to the possible-emitter sites, newest evidence first in each site. now: ms. */
export function findSites(scenes, now = Date.now()) {
  const from = now - WINDOW_D * 864e5, cut = now - RECENT_D * 864e5;
  const live = scenes.filter((s) => Date.parse(s.t) >= from);
  // one pass = one satellite on one relative orbit on one UTC day (its consecutive scene slices count once)
  const pk = live.map((s) => s.sat + s.dir + s.rel + s.t.slice(0, 10));
  const gaps = new Set(holes(live, now)); // days Sentinel-1 data is missing: never counted as quiet (activity())
  // pass 1: cells touched by a flagged packet
  const cells = new Map();
  live.forEach((s, si) => {
    for (const x of s.n) {
      if (!x[2]) continue;
      const q = sampleQuad(s, x);
      if (!q) continue;
      eachCell(q, (k) => {
        let c = cells.get(k);
        if (!c) cells.set(k, (c = { h: 0, o: 0, rh: 0, ro: 0, bh: 0, bo: 0, days: new Set(), geo: new Set(), ev: [], psd: 0, hp: new Set(), op: new Set() }));
        const day = s.t.slice(0, 10);
        if (c.hp.has(pk[si])) return; // one hit per pass and cell
        c.hp.add(pk[si]);
        c.h++; c.days.add(day); c.geo.add(s.dir + s.rel); c.ev.push([si, x[0], x[2]]); c.psd = Math.max(c.psd, x[2]);
        if (Date.parse(s.t) >= cut) c.rh++; else c.bh++;
      });
    }
  });
  // pass 2: how many passes looked at those cells at all (flagged or not)
  live.forEach((s, si) => {
    for (const x of s.n) {
      const q = sampleQuad(s, x);
      if (!q) continue;
      eachCell(q, (k) => {
        const c = cells.get(k);
        if (!c || c.op.has(pk[si])) return;
        c.op.add(pk[si]); c.o++;
        const g = pk[si].slice(0, -10); // hist-v1: the time one pass of each orbit came over this cell (the same orbit repeats it)
        if (!c.gt) c.gt = new Map();
        if (!c.gt.has(g)) c.gt.set(g, s.t);
        if (Date.parse(s.t) >= cut) c.ro++; else c.bo++;
      });
    }
  });
  // candidates, strongest first. Each site is the strongest unclaimed cell plus the cells joined to it (side or corner) that
  // pass the same tests with at least 80 % of its hits: where only one look direction flagged it, that is the whole strip
  // across the sub-swath; where looks from several orbits cross, a few cells. Position = hit-weighted centre, r = the distance
  // to the farthest cell's far corner, area = the cells' outline (convex hull of their corners).
  const cand = new Map();
  for (const [k, c] of cells) {
    if (c.h < MIN_HITS || c.days.size < MIN_DAYS || c.o < MIN_OBS || c.h / c.o < MIN_RATIO) continue;
    const [ix, iy] = k.split(":").map(Number), [lo, la] = cellCenter(ix, iy);
    cand.set(k, { k, ix, iy, c, lo, la });
  }
  const order = [...cand.values()].sort((a, b) => b.c.h - a.c.h || b.c.h / b.c.o - a.c.h / a.c.o || b.c.geo.size - a.c.geo.size || (a.k < b.k ? -1 : 1));
  const claimed = new Set(), sites = [], held = [], nx = Math.round(360 / CELL);
  for (const p of order) {
    if (sites.length >= MAX_SITES) break;
    if (claimed.has(p.k)) continue;
    // a strong emitter is heard over a wider area than one cell (beam sidelobes, packet length); weaker peaks within MERGE_KM of
    // a stronger site are the same flags and are not shown as sites of their own
    if (held.some((o) => Math.abs(o.la - p.la) < 0.5 && km(o.la, o.lo, p.la, p.lo) < MERGE_KM)) { claimed.add(p.k); continue; }
    const blob = [p], q = [p];
    claimed.add(p.k);
    while (q.length && blob.length < MAX_CELLS) {
      const o = q.shift();
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const k = cellKey((((o.ix + dx) % nx) + nx) % nx, o.iy + dy), n = cand.get(k);
        if (!n || claimed.has(k) || n.c.h < 0.8 * p.c.h) continue;
        claimed.add(k); blob.push(n); q.push(n);
      }
    }
    // joined cells whose every flagged pass also flagged this site's strongest cell add no evidence of their own (the rest of
    // a strip beyond where it crosses the others): claimed by this site, never a site of their own
    const own = p.c.hp, c0 = p.c, fq = blob.slice();
    while (fq.length) {
      const o = fq.shift();
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const k = cellKey((((o.ix + dx) % nx) + nx) % nx, o.iy + dy), n = cand.get(k);
        if (!n || claimed.has(k) || ![...n.c.hp].every((x) => own.has(x))) continue;
        claimed.add(k); fq.push(n);
      }
    }
    let w = 0, x = 0, y = 0;
    for (const o of blob) { w += o.c.h; y += o.la * o.c.h; x += (p.lo + wrap(o.lo - p.lo)) * o.c.h; }
    const la = y / w, lo = wrap(x / w);
    // checked on the 90 days to 30 Nov 2026 against five known C-band weather radars (MeteoSwiss): the nearest site was 17 km
    // (Weissfluhgipfel), 23 km (La Dole), 39 km (Monte Lema) and 60 km (Albis, one orbit) away; Plaine Morte had none within
    // 60 km. So no site claims better than R_MIN, and the pop-up says where only one orbit flagged it
    const r = Math.max(R_MIN, Math.max(...blob.map((o) => km(la, lo, o.la, o.lo))) + 0.71 * CELL * 111 * Math.max(0.3, Math.cos((la * Math.PI) / 180)));
    const pts = [];
    for (const o of blob) { const x0 = p.lo + wrap(o.lo - p.lo); for (const [ex, ey] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pts.push([x0 + ex * CELL / 2, o.la + ey * CELL / 2]); }
    // the surroundings: the share of looks flagged by passes that did NOT flag this site (its own strips run 40 km and more
    // from it, and are not background), over the cells 60 to 150 km away that were flagged at least once (cells never flagged
    // are not kept, so this reads high, never low). A site must stand CONTRAST times above it: in a band busy everywhere
    // (parts of Europe, the Gulf, the Ukraine front) only the clearly stronger points remain.
    let bh = 0, bo = 0;
    for (let dx = -14; dx <= 14; dx++) for (let dy = -14; dy <= 14; dy++) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) continue;
      const n = cells.get(cellKey((((p.ix + dx) % nx) + nx) % nx, p.iy + dy));
      if (n) { for (const x of n.hp) if (!own.has(x)) bh++; bo += n.o; }
    }
    const ring = bo ? bh / bo : 0;
    held.push({ la, lo }); // a peak that does not stand out still holds its MERGE_KM: weaker peaks next to it are the same flags
    if (c0.h / c0.o < CONTRAST * ring) continue;
    const c = p.c, ev = c.ev.map((e) => ({ s: live[e[0]], sw: e[1], psd: e[2] })).sort((a, b) => (a.s.t < b.s.t ? 1 : -1));
    const st = c.bh === 0 && c.bo >= BASE_MIN_OBS && c.rh >= MIN_HITS ? "new" : c.rh === 0 && c.ro >= BASE_MIN_OBS ? "quiet" : "recurring";
    // a new site's "since": the flagged pass that first gave it MIN_HITS passes on MIN_DAYS days (oldest first). It never changes
    // once passed, so a Watch alert made from it (index.html addRfiRecords) is raised once per site, not on every new pass
    let since;
    if (st === "new") {
      const dd = new Set(), up = ev.slice().reverse();
      for (let i = 0; i < up.length; i++) { dd.add(up[i].s.t.slice(0, 10)); if (i + 1 >= MIN_HITS && dd.size >= MIN_DAYS) { since = { t: up[i].s.t, id: up[i].s.id }; break; } }
    }
    const ac = activity(c, ev, now, gaps);
    // conf-v1: each satellite's own count at the strongest cell (pass keys start with the satellite), [sat, hits, looks]
    const bySat = new Map();
    for (const k of c.op) { const a = bySat.get(k.slice(0, 3)) || [k.slice(0, 3), 0, 0]; a[2]++; if (c.hp.has(k)) a[1]++; bySat.set(a[0], a); }
    sites.push({
      id: "rfi-" + p.k.replace(":", "-"), la: Math.round(la * 1e3) / 1e3, lo: Math.round(lo * 1e3) / 1e3, r: Math.round(r), cells: blob.length,
      area: hull(pts).map((q) => [Math.round(q[0] * 1e3) / 1e3, Math.round(q[1] * 1e3) / 1e3]),
      st, hits: c.h, looks: c.o, ring: Math.round(ring * 100) / 100, days: c.days.size, geo: c.geo.size, recent: [c.rh, c.ro], base: [c.bh, c.bo], psd: c.psd,
      sats: [...bySat.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1)),
      first: ev[ev.length - 1].s.t, last: ev[0].s.t, since, act: ac.act, back: st === "new" ? undefined : ac.back, hist: history(c, now),
      passes: ev.slice(0, MAX_PASSES).map((e) => ({ t: e.s.t, id: e.s.id, sat: e.s.sat, dir: e.s.dir, rel: e.s.rel, sw: SW_NAMES[e.sw], psd: e.psd })),
    });
  }
  return sites;
}

/** act-v1. A site's strongest cell, pass by pass: c.op holds every pass that listened there and c.hp the ones that flagged it
 *  (keys end with the UTC day). Returns
 *  act: WINDOW_D characters, oldest day first, the last one today: "." no pass listened, "o" listened and heard nothing, "x" flagged,
 *  "-" Sentinel-1 data missing that day;
 *  back?: { t, id, gap (days), quiet (passes) } when it was flagged again lately after a quiet spell: at least BACK_HITS flagged
 *  passes in the last BACK_RECENT_D days, the run they belong to (no BACK_GAP_LOOKS clean passes in a row inside it) started after
 *  at least BACK_GAP_LOOKS clean passes (the first and last of them BACK_QUIET_D days or more apart; days without Sentinel-1 data
 *  are not quiet) with BACK_GAP_D days or more between the flags either side, inside the last RECENT_D days, and it had been
 *  flagged before that. A transmitter that
 *  switches on again (an exercise, a deployment, a repair) shows this way; so does one Sentinel-1 simply missed for a while, which is
 *  why the quiet spell must be several passes long, and why no day with Sentinel-1 data missing (gaps, see holes()) may fall
 *  inside it. In act such days are "-". ev: the flagged events, newest first ({ s: scene }). */
export function activity(c, ev, now = Date.now(), gaps = new Set()) {
  const DAY = 864e5, d0 = Math.floor(now / DAY) - (WINDOW_D - 1), act = new Array(WINDOW_D).fill(".");
  const looks = [...c.op].map((k) => ({ d: k.slice(-10), h: c.hp.has(k) })).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.h - b.h));
  for (const l of looks) {
    const i = Math.floor(Date.parse(l.d + "T00:00:00Z") / DAY) - d0;
    if (i >= 0 && i < WINDOW_D && act[i] !== "x") act[i] = l.h ? "x" : "o";
  }
  for (const g of gaps) { const i = Math.floor(Date.parse(g + "T00:00:00Z") / DAY) - d0; if (i >= 0 && i < WINDOW_D && act[i] === ".") act[i] = "-"; }
  let back;
  const recentFrom = new Date(now - BACK_RECENT_D * DAY).toISOString().slice(0, 10);
  if (looks.filter((l) => l.h && l.d >= recentFrom).length >= BACK_HITS) {
    // walk back from the newest pass to the start of the current run of flags
    let j = -1, clean = 0;
    for (let i = looks.length - 1; i >= 0; i--) {
      if (looks[i].h) { j = i; clean = 0; } else if (++clean >= BACK_GAP_LOOKS) break;
    }
    let q = 0, i = j - 1;
    while (i >= 0 && !looks[i].h) { q++; i--; }
    const runFrom = new Date(now - RECENT_D * DAY).toISOString().slice(0, 10);
    if (j > 0 && q >= BACK_GAP_LOOKS && i >= 0 && looks[j].d >= runFrom) {
      const gap = Math.round((Date.parse(looks[j].d) - Date.parse(looks[i].d)) / DAY), span = Math.round((Date.parse(looks[j - 1].d) - Date.parse(looks[i + 1].d)) / DAY);
      const e = ev.slice().reverse().find((x) => x.s.t.slice(0, 10) === looks[j].d);
      const hole = [...gaps].some((g) => g > looks[i].d && g < looks[j].d);
      if (gap >= BACK_GAP_D && span >= BACK_QUIET_D && !hole && e) back = { t: e.s.t, id: e.s.id, gap, quiet: q };
    }
  }
  return { act: act.join(""), back };
}

/** hist-v1 (Shane 14 Dec 2026, "review historics and look for patterns regarding a detected signal"): every pass that listened
 *  at a site's strongest cell in the window, flagged or not, so the owner's history panel (assets/osap-rfihist.js) can lay them
 *  out by date, weekday, orbit and on/off spell. Written to the sealed rfi-hist.json, not rfi.json, so the map's file stays small.
 *  Returns { d: the day the window starts in "YYYY-MM-DD" (WINDOW_D + 1 days to today), g: [[sat, dir, rel, "HH:MM" UTC]] one per orbit that looked, in the order
 *  first seen, l: one 3-character entry per pass, oldest first: the day (base 36, 2 characters, days after d) and the orbit
 *  ("a" for g[0], "b" for g[1]...; capital = flagged) }. Sentinel-1 is sun-synchronous: an orbit crosses a place at the same
 *  time every time, so "time of day" is the orbit's time (dawn or dusk local), never a measured switch-on time. Orbits past 26
 *  at one cell are left out (none seen; a cell is crossed by a handful). c: the cell (op, hp, gt). */
export const HIST = "hist-v1";
export function history(c, now = Date.now()) {
  // from the day the window starts in (part of it is in the window), so every pass that counts in looks is here: WINDOW_D + 1 days
  const DAY = 864e5, d0 = Math.floor((now - WINDOW_D * DAY) / DAY), gi = new Map(), g = [], rows = [];
  for (const k of c.op) {
    const key = k.slice(0, -10), day = k.slice(-10), i = Math.floor(Date.parse(day + "T00:00:00Z") / DAY) - d0;
    if (!(i >= 0 && i <= WINDOW_D)) continue;
    if (!gi.has(key)) {
      if (g.length >= 26) continue;
      const m = /T(\d\d:\d\d)/.exec((c.gt && c.gt.get(key)) || "");
      gi.set(key, g.length);
      g.push([key.slice(0, 3), key.slice(3, 4), Number(key.slice(4)), m ? m[1] : ""]);
    }
    rows.push([i, gi.get(key), c.hp.has(k)]);
  }
  rows.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const l = rows.map((r) => r[0].toString(36).padStart(2, "0") + String.fromCharCode((r[2] ? 65 : 97) + r[1])).join("");
  return { d: new Date(d0 * DAY).toISOString().slice(0, 10), g, l };
}

/** days in the window (before the last `skipD` days) on which far fewer scenes were read than usual (under HOLE_SHARE of the
 *  median day): Sentinel-1 data missing there, not quiet transmitters. Oldest first, "YYYY-MM-DD". */
export function holes(scenes, now = Date.now(), skipD = 1) {
  const DAY = 864e5, c = new Map(), d0 = Math.floor(now / DAY) - (WINDOW_D - 1), out = [];
  for (const s of scenes) { const k = s.t.slice(0, 10); c.set(k, (c.get(k) || 0) + 1); }
  const days = [];
  for (let i = 0; i < WINDOW_D - skipD; i++) days.push(new Date((d0 + i) * DAY).toISOString().slice(0, 10));
  const n = days.map((d) => c.get(d) || 0), med = n.slice().sort((a, b) => a - b)[Math.floor(n.length / 2)];
  if (!med) return out;
  days.forEach((d, i) => { if (n[i] < HOLE_SHARE * med) out.push(d); });
  return out;
}

// ---------- cov-v1: where Sentinel-1 looked at all (Shane 6 Dec: nothing in the South China Sea, where its imaging modes never go)
// A blank map can mean "no transmitter" or "never looked". Every pass of the window marks the COV_RES-degree cells its footprint
// covers (once per pass); the map shades cells no pass covered, and lighter those covered by fewer than COV_FEW passes, so an
// empty sea reads as unwatched, not as quiet. One character a cell, rows from 90 S up, columns from 180 W east:
// "0" no pass, "1" 1 to COV_FEW - 1 passes, "2" COV_FEW to 9, "3" 10 or more.
export const COV = "cov-v1", COV_RES = 0.5, COV_FEW = 3;
export function coverage(scenes, now = Date.now()) {
  const from = now - WINDOW_D * 864e5, W = Math.round(360 / COV_RES), H = Math.round(180 / COV_RES), n = new Uint16Array(W * H), seen = new Map();
  for (const s of scenes) {
    if (!(Date.parse(s.t) >= from) || !Array.isArray(s.c) || s.c.length < 3) continue;
    const pk = s.sat + s.dir + s.rel + s.t.slice(0, 10);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of s.c) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    if (x1 - x0 > 20 || y1 - y0 > 20) continue; // across the date line or broken: skipped, like eachCell
    for (let iy = Math.max(0, Math.floor((y0 + 90) / COV_RES)); iy <= Math.min(H - 1, Math.floor((y1 + 90) / COV_RES)); iy++) {
      for (let jx = Math.floor((x0 + 180) / COV_RES); jx <= Math.floor((x1 + 180) / COV_RES); jx++) {
        const j = ((jx % W) + W) % W, k = iy * W + j;
        // the cell counts when its centre or any corner is inside the footprint (a strip narrower than a cell still counts)
        const cy = -90 + iy * COV_RES, cx = -180 + jx * COV_RES, h = COV_RES;
        if (!(inQuad(s.c, cx + h / 2, cy + h / 2) || inQuad(s.c, cx, cy) || inQuad(s.c, cx + h, cy) || inQuad(s.c, cx, cy + h) || inQuad(s.c, cx + h, cy + h))) continue;
        let set = seen.get(k); if (!set) seen.set(k, (set = new Set()));
        if (set.has(pk)) continue;
        set.add(pk); n[k]++;
      }
    }
  }
  let g = "";
  for (let k = 0; k < n.length; k++) g += n[k] === 0 ? "0" : n[k] < COV_FEW ? "1" : n[k] < 10 ? "2" : "3";
  return { v: COV, res: COV_RES, w: W, h: H, few: COV_FEW, g };
}

// ---------- fix-v1: placing a site from the burst reports of the passes that crossed it ----------
// Sentinel-1 cannot take a bearing. What it can say, pass by pass, is which burst (about 2.75 s, some 19 km along track, end to
// end) heard the transmitter best: the burst whose share of affected echo lines stands highest above the rest of its pass in
// that sub-swath. Checked by hand on 30 passes over the two in-band C-band radars in the OPERA list (La Dole, Weissfluhgipfel), that
// burst's centre was 2 to 8 km along track from the radar every time. One pass so gives a line across its track (the along-track
// position) on a band (the sub-swath, about 85 km wide). Lines from rising and falling passes and from other orbits cross; the
// fix is where most of them agree (a few lines from other transmitters are outvoted), and its error ellipse comes from
// re-fitting with the passes drawn again at random (bootstrap), so it shows what the passes really pin down: a small ellipse
// where many crossed, a long one where only one orbit heard it. Nothing in this says what the transmitter is.
// Kept only when it holds up (checked 1 Dec 2026 on 210 sites with every pass read, fitting odd and even days apart): at least
// FIX_MIN passes from two or more look directions; inside the flagged area of the site or within the r it states (FIX_TOL km
// slack), since a burst line can come from another transmitter nearby; and an ellipse, widened FIX_K times so that the two halves of the passes agreed
// within it for 93 % of sites (re-tuned 8 Dec, cal-v1 below), no longer than FIX_MAX_A km. Otherwise the site keeps the strip crossing.
// fix-v2 (4 Dec 2026): the lines of passes older than the 90-day window are kept for LINE_KEEP_D days (lines-v1, refresh_rfi.mjs
// state.lines) and vote too. Checked on a private rebuild: 270 days of lines placed 221 sites against 120 from 90 days, the median
// ellipse fell from 29 to 24 km, La Dole and Weissfluhgipfel stayed 3.5 and 5.8 km from their fixes, and for the 71 sites that
// recent lines alone and older lines alone both placed, the two fixes were a median 5.3 km apart (69 inside the recent ellipse):
// the transmitters Sentinel-1 hears mostly stay put. A site that moved is outvoted by its recent lines or gets no fix.
export const FIX = "fix-v2", LINE_KEEP_D = 365;
export const BURST_MS = 2750, FIX_E_MIN = 50, FIX_AL = 60, FIX_SA = 6, FIX_SC = 15, FIX_EPS = 0.05, FIX_HALF = 80, FIX_BOOT = 24, FIX_MIN = 5, FIX_LINES = 8, FIX_PASS_LINES = 40;
// cal-v1 (8 Dec 2026, Shane 7 Dec "lets get our math realy dialed in"): the 95 % ellipse was too tight. Fitting each site from odd
// days and from even days apart (private 90-day rebuild), the other half's fix fell inside the first half's ellipse for only 56 %
// of 18 pairs at FIX_K 1.5. At FIX_K 2 with FIX_MAX_A 53 (the same 40 km cut, scaled, so the same sites stay placed) it held for
// 93 % of 15 pairs; 156 sites placed against 158, La Dole and Weissfluhgipfel unchanged at 2.5 and 5.3 km. Small samples: re-check
// as the window fills. Ellipses look bigger; they now mean what they say
export const FIX_K = 2, FIX_MAX_A = 53, FIX_TOL = 10, FIX_SAME = 10, FIX_CAL = "cal-v1";

/** every pass's standout bursts, as lines: [{ la, lo, hd (track heading, deg), half (sub-swath half width, km), e (excess, 0.1 %),
 *  pk, geo, t, id, sw }]. A burst stands out when its affected-lines share is FIX_E_MIN (5 points) above its sub-swath's median in
 *  that pass, at least twice that median, and above both neighbours; the line sits at the burst's centre moved toward the
 *  stronger neighbour (a parabola through the three). */
export function burstLines(scenes) {
  const byPass = new Map();
  for (const s of scenes) {
    if (!Array.isArray(s.b) || !s.b.length) continue;
    const k = s.sat + s.dir + s.rel + s.t.slice(0, 10);
    (byPass.get(k) || byPass.set(k, []).get(k)).push(s);
  }
  const out = [];
  for (const [pk, ss] of byPass) {
    for (let sw = 0; sw < 3; sw++) {
      const bs = [];
      for (const s of ss) { const t0 = Date.parse(s.t); for (const x of s.b) if (x[0] === sw) bs.push({ s, at: t0 + x[1] * 100, v: x[2] }); }
      if (bs.length < 3) continue;
      bs.sort((a, b) => a.at - b.at);
      const uniq = bs.filter((x, i) => !i || x.at - bs[i - 1].at > 500); // overlapping slices repeat a burst
      const vs = uniq.map((x) => x.v).sort((a, b) => a - b), med = vs[vs.length >> 1];
      for (let i = 0; i < uniq.length; i++) {
        const x = uniq[i], e = x.v - med;
        if (e < FIX_E_MIN || x.v < 2 * med) continue;
        const pr = i > 0 && x.at - uniq[i - 1].at < 1.5 * BURST_MS ? uniq[i - 1].v - med : null, nx = i + 1 < uniq.length && uniq[i + 1].at - x.at < 1.5 * BURST_MS ? uniq[i + 1].v - med : null;
        if ((pr != null && pr > e) || (nx != null && nx >= e)) continue;
        const a = pr == null ? 0 : pr, c = nx == null ? 0 : nx, den = a - 2 * e + c, d = den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den)) : 0;
        const s = x.s, M = s._m || (s._m = mapper(s.c)), u = (x.at - Date.parse(s.t) + BURST_MS / 2 + d * BURST_MS) / s.d, r = SWATH[SW_NAMES[sw]], vm = (r[0] + r[1]) / 2;
        if (!(u > -0.2 && u < 1.2)) continue;
        const p = M.at(u, vm), q = M.at(u + 0.01, vm), n0 = M.at(u, r[0]), n1 = M.at(u, r[1]);
        const kx = Math.cos((p[1] * Math.PI) / 180), hd = (Math.atan2((q[0] - p[0]) * kx, q[1] - p[1]) * 180) / Math.PI;
        out.push({ la: p[1], lo: wrap(p[0]), hd, half: km(n0[1], n0[0], n1[1], n1[0]) / 2, e, pk, geo: s.dir + s.rel, t: s.t, id: s.id, sw });
      }
    }
  }
  return out;
}

/** the fix of one site from the lines near it (lines from burstLines), or null when fewer than FIX_MIN passes give one.
 *  { la, lo, a, b (95 % semi-axes, km), az (deg, of a, from north), n (passes), g (look geometries), lines: [[lo1, la1, lo2, la2]] } */
export function fixSite(site, lines, opt = {}) {
  const la0 = site.la, lo0 = site.lo, kx = 111.32 * Math.cos((la0 * Math.PI) / 180), ky = 110.57;
  const best = new Map();
  for (const l of lines) {
    const X = wrap(l.lo - lo0) * kx, Y = (l.la - la0) * ky, h = (l.hd * Math.PI) / 180, eu = [Math.sin(h), Math.cos(h)], ev = [Math.cos(h), -Math.sin(h)];
    const al = -(X * eu[0] + Y * eu[1]), cr = Math.abs(X * ev[0] + Y * ev[1]) - l.half;
    if (Math.abs(al) > FIX_AL || cr > 2 * FIX_SC) continue;
    const o = best.get(l.pk);
    if (!o || l.e > o.l.e) best.set(l.pk, { l, X, Y, eu, ev });
  }
  const L = [...best.values()];
  // fd-v1 (Shane 7 Dec "make this more comprehensive"): opt.diag, when given, is filled with why the site has or lacks a fix:
  // lines per look, the smallest angle two looks' lines cross at, the widest pass-to-pass scatter of one look's lines, the
  // ellipse it came to and how far the best point fell from the flagged area. Distances and counts only, never a position
  const D = opt.diag;
  if (D) {
    const per = {}, hd = {};
    for (const o of L) { per[o.l.geo] = (per[o.l.geo] || 0) + 1; (hd[o.l.geo] = hd[o.l.geo] || []).push(o); }
    D.n = L.length; D.per = per;
    const mean = Object.values(hd).map((os) => { let c = 0, sn = 0; for (const o of os) { const a = (2 * o.l.hd * Math.PI) / 180; c += Math.cos(a); sn += Math.sin(a); } return Math.atan2(sn, c) / 2; });
    let ang = null;
    for (let i = 0; i < mean.length; i++) for (let j = i + 1; j < mean.length; j++) { let d = Math.abs(mean[i] - mean[j]) % Math.PI; d = (Math.min(d, Math.PI - d) * 180) / Math.PI; if (ang === null || d < ang) ang = d; }
    D.ang = ang === null ? null : Math.round(ang);
    let sp = 0;
    for (const os of Object.values(hd)) if (os.length > 1) { const v = os.map((o) => -(o.X * os[0].eu[0] + o.Y * os[0].eu[1])); sp = Math.max(sp, Math.max(...v) - Math.min(...v)); }
    D.spread = Math.round(sp);
    D.why = L.length < FIX_MIN ? "few" : Object.keys(per).length < 2 ? "onelook" : "";
  }
  if (L.length < FIX_MIN || new Set(L.map((o) => o.l.geo)).size < 2) return null;
  const score = (sel, x, y) => {
    let s = 0;
    for (const o of sel) {
      const dx = x - o.X, dy = y - o.Y, al = dx * o.eu[0] + dy * o.eu[1], cr = Math.abs(dx * o.ev[0] + dy * o.ev[1]) - o.l.half;
      const w = Math.exp(-0.5 * (al / FIX_SA) ** 2) * (cr <= 0 ? 1 : Math.exp(-0.5 * (cr / FIX_SC) ** 2));
      s += Math.log(FIX_EPS + w);
    }
    return s;
  };
  // the best point; where lines agree equally over a stretch (inside the band where sub-swaths overlap), its middle, not an edge
  const peak = (sel, cx, cy, half, step) => {
    const g = [];
    let m = -Infinity;
    for (let y = cy - half; y <= cy + half + 1e-9; y += step) for (let x = cx - half; x <= cx + half + 1e-9; x += step) { const v = score(sel, x, y); g.push([x, y, v]); if (v > m) m = v; }
    let n = 0, sx = 0, sy = 0;
    for (const [x, y, v] of g) if (v >= m - 0.5) { n++; sx += x; sy += y; }
    const r = [sx / n, sy / n];
    r.flat = g.filter((q) => q[2] >= m - 1);
    return r;
  };
  const first = peak(L, 0, 0, FIX_HALF, 2), flat = first.flat;
  let [x, y] = first;
  [x, y] = peak(L, x, y, 2, 0.5);
  // bootstrap: the passes drawn again with replacement (a fixed seed, so a rebuild gives the same ellipse)
  // never negative: a site south of the equator or west of Greenwich gave a negative seed, a negative index and a crash (1 Dec)
  let seed = (((12345 + Math.round(la0 * 1e3) * 7 + Math.round(lo0 * 1e3)) % 2147483648) + 2147483648) % 2147483648;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pts = [];
  for (let k = 0; k < (opt.boot || FIX_BOOT); k++) {
    const sel = L.map(() => L[Math.floor(rnd() * L.length)]);
    let [bx, by] = peak(sel, x, y, 40, 2);
    [bx, by] = peak(sel, bx, by, 1.5, 0.5);
    pts.push([bx, by]);
  }
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  let cxx = 0, cyy = 0, cxy = 0;
  for (const [px, py] of pts) { cxx += (px - mx) ** 2; cyy += (py - my) ** 2; cxy += (px - mx) * (py - my); }
  cxx /= pts.length; cyy /= pts.length; cxy /= pts.length;
  // plus the spread of the stretch where the lines agree about as well (a band that no other look narrows): passes that all
  // say the same thing do not scatter when re-drawn, but they still leave that whole stretch possible
  if (flat.length > 1) {
    const fx = flat.reduce((a, q) => a + q[0], 0) / flat.length, fy = flat.reduce((a, q) => a + q[1], 0) / flat.length;
    let a = 0, b = 0, c = 0;
    for (const q of flat) { a += (q[0] - fx) ** 2; b += (q[1] - fy) ** 2; c += (q[0] - fx) * (q[1] - fy); }
    cxx += a / flat.length; cyy += b / flat.length; cxy += c / flat.length;
  }
  const tr = cxx + cyy, dt = Math.sqrt(Math.max(0, (tr * tr) / 4 - (cxx * cyy - cxy * cxy))), l1 = tr / 2 + dt, l2 = Math.max(0, tr / 2 - dt);
  // 95 % (2.45 sigma), widened FIX_K; never under 4 km: the two radars it was checked on were 2 to 8 km from the burst centres
  const A = Math.max(4, FIX_K * 2.45 * Math.sqrt(l1)), B = Math.max(4, FIX_K * 2.45 * Math.sqrt(l2));
  if (D) D.a = Math.round(A);
  if (A > FIX_MAX_A) { if (D) D.why = "wide"; return null; }
  const az = ((Math.atan2(l1 - cyy, cxy) * 180) / Math.PI + 360) % 180; // direction of the long axis, x east y north -> from north
  const geo = new Set(L.map((o) => o.l.geo)), la = la0 + y / ky, lo = wrap(lo0 + x / kx);
  if (!opt.anywhere && !nearArea(site, la, lo, FIX_TOL)) { if (D) { D.why = "off"; D.off = Math.round(km(site.la, site.lo, la, lo)); } return null; }
  if (D) D.why = "ok";
  // one line per look geometry for the map (the pass whose standout burst was strongest), across its sub-swath
  const per = new Map(); for (const o of L) { const g = per.get(o.l.geo); if (!g || o.l.e > g.l.e) per.set(o.l.geo, o); }
  const r3 = (v) => Math.round(v * 1e3) / 1e3;
  const seg = (o) => {
    const e0 = [o.X - o.ev[0] * o.l.half, o.Y - o.ev[1] * o.l.half], e1 = [o.X + o.ev[0] * o.l.half, o.Y + o.ev[1] * o.l.half];
    return [r3(wrap(lo0 + e0[0] / kx)), r3(la0 + e0[1] / ky), r3(wrap(lo0 + e1[0] / kx)), r3(la0 + e1[1] / ky)];
  };
  const drawn = [...per.values()].sort((a, b) => b.l.e - a.l.e).slice(0, FIX_LINES).map(seg);
  return { la: r3(la), lo: r3(lo), a: Math.round(A), b: Math.round(B), az: Math.round(isFinite(az) ? az : 0), n: L.length, g: geo.size, lines: drawn };
}

/** is the point inside the site's flagged area (its outline, or r around it), or within tol km of it */
function nearArea(s, la, lo, tol) {
  const A = s.area;
  if (km(s.la, s.lo, la, lo) <= (s.r || R_MIN) + tol) return true;
  if (!Array.isArray(A) || A.length < 3) return false;
  let ins = false;
  for (let i = 0, j = A.length - 1; i < A.length; j = i++) {
    const xi = A[i][0], yi = A[i][1], xj = A[j][0], yj = A[j][1], x = s.lo + wrap(lo - s.lo), xi2 = s.lo + wrap(xi - s.lo), xj2 = s.lo + wrap(xj - s.lo);
    if ((yi > la) !== (yj > la) && x < ((xj2 - xi2) * (la - yi)) / (yj - yi) + xi2) ins = !ins;
  }
  if (ins) return true;
  for (let i = 0, j = A.length - 1; i < A.length; j = i++) {
    // distance to each edge, sampled (edges are a few 0.1-degree cells long)
    for (let t = 0; t <= 1; t += 0.1) if (km(la, lo, A[j][1] + t * (A[i][1] - A[j][1]), A[j][0] + t * wrap(A[i][0] - A[j][0])) <= tol) return true;
  }
  return false;
}

/** pass lines for the map (Shane 6 Dec: "switch on the lines as the satellite is passing so I can see the actual overlap"): every
 *  pass whose standout burst line runs near the site (the same reach fixSite counts, the strongest line of each pass), oldest
 *  first, the newest FIX_PASS_LINES, placed or not, so an unplaced site shows why its lines do not cross yet.
 *  [[lo1, la1, lo2, la2, "YYYY-MM-DDTHH:MMZ", sat, look (dir + rel orbit), excess]] */
export function passLines(site, lines) {
  const la0 = site.la, lo0 = site.lo, kx = 111.32 * Math.cos((la0 * Math.PI) / 180), ky = 110.57, best = new Map();
  for (const l of lines) {
    if (!l.t) continue;
    const X = wrap(l.lo - lo0) * kx, Y = (l.la - la0) * ky, h = (l.hd * Math.PI) / 180, eu = [Math.sin(h), Math.cos(h)], ev = [Math.cos(h), -Math.sin(h)];
    const al = -(X * eu[0] + Y * eu[1]), cr = Math.abs(X * ev[0] + Y * ev[1]) - l.half;
    if (Math.abs(al) > FIX_AL || cr > 2 * FIX_SC) continue;
    const o = best.get(l.pk);
    if (!o || l.e > o.l.e) best.set(l.pk, { l, X, Y, ev });
  }
  const r3 = (v) => Math.round(v * 1e3) / 1e3;
  return [...best.values()].sort((a, b) => (a.l.t < b.l.t ? -1 : a.l.t > b.l.t ? 1 : 0)).slice(-FIX_PASS_LINES).map((o) => {
    const e0 = [o.X - o.ev[0] * o.l.half, o.Y - o.ev[1] * o.l.half], e1 = [o.X + o.ev[0] * o.l.half, o.Y + o.ev[1] * o.l.half];
    return [r3(wrap(lo0 + e0[0] / kx)), r3(la0 + e0[1] / ky), r3(wrap(lo0 + e1[0] / kx)), r3(la0 + e1[1] / ky), String(o.l.t).slice(0, 16) + "Z", String(o.l.pk || "").slice(0, 3), String(o.l.geo || ""), Math.round(o.l.e)];
  });
}

/** adds .fix (or nothing) and .pl (pass lines, when any) to each site and drops sites whose fix repeats a stronger one's; lines indexed by 1-degree cell so each
 *  site reads only the lines near it. extra: kept lines of older passes (expandLines). Returns { lines, merged } */
export function fixSites(sites, scenes, extra = []) {
  const lines = burstLines(scenes).concat(extra), idx = new Map();
  for (const l of lines) { const k = Math.floor(l.la) + ":" + Math.floor(wrap(l.lo)); (idx.get(k) || idx.set(k, []).get(k)).push(l); }
  for (const s of sites) {
    const near = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) { const a = idx.get(Math.floor(s.la) + dy + ":" + Math.floor(wrap(s.lo + dx))); if (a) near.push(...a); }
    const fd = {}, f = fixSite(s, near, { diag: fd });
    if (f) s.fix = f;
    if (fd.why) s.fd = fd; // fd-v1: why it has or lacks a fix (no fd: no pass line near it at all)
    const pl = passLines(s, near);
    if (pl.length) s.pl = pl;
  }
  // a transmitter heard in two neighbouring strips can be two sites; when their fixes land within FIX_SAME km of each other they
  // are the same place, and only the one flagged on most passes stays (the other's passes are the same transmitter)
  const fixed = sites.filter((s) => s.fix).sort((a, b) => b.hits - a.hits || b.hits / b.looks - a.hits / a.looks || (a.id < b.id ? -1 : 1)), drop = new Set();
  for (let i = 0; i < fixed.length; i++) {
    if (drop.has(fixed[i])) continue;
    for (let j = i + 1; j < fixed.length; j++) if (!drop.has(fixed[j]) && km(fixed[i].fix.la, fixed[i].fix.lo, fixed[j].fix.la, fixed[j].fix.lo) <= FIX_SAME) { drop.add(fixed[j]); fixed[i].fix.same = (fixed[i].fix.same || 0) + 1; }
  }
  for (let i = sites.length - 1; i >= 0; i--) if (drop.has(sites[i])) sites.splice(i, 1);
  return { lines: lines.length, merged: drop.size };
}

// ---------- conf-v1: how far each marker can be trusted, in words ----------
// Two questions, answered apart, because they fail in different ways:
//  heard: is a transmitter in Sentinel-1's band really there, again and again? The strongest test is independence: Sentinel-1C and
//    Sentinel-1D are two satellites with their own receivers, so a site both heard on their own (each on CONF_SAT_HITS passes or
//    more and on at least MIN_RATIO of its own passes there) is not one receiver's fault or one unlucky day. Where one satellite
//    listened CONF_SAT_LOOKS times or more and never heard it while the other did, that counts against it. More look directions,
//    many flagged passes and a fix from crossing burst lines add to it. (Standing above the background is already a rule of every
//    site; tested as an extra point it did not make a site more likely to repeat, so it is not one.)
//  where: how tightly it is placed: triangulated (a fix with its 95 % ellipse), narrowed by crossing strips, or one strip only.
// The grade says nothing about what the transmitter is or who runs it. Checked on a private 90-day rebuild (see the PR): sites
// graded on odd days were found again on the even days far more often the higher the grade.
export const CONF = "conf-v1", CONF_SAT_HITS = 2, CONF_SAT_LOOKS = 3, CONF_HITS = 8, CONF_HIGH = 4, CONF_MOD = 2, CONF_FIX_KM = 15;

/** { g: "high" | "moderate" | "low", pts, why: [[+1|-1, code]], loc: "placed" | "narrowed" | "strip" } for one site. Codes:
 *  sats (both satellites heard it on their own), onesat (one satellite listened and never heard it), geo2 / geo3 (look directions),
 *  strip (one look direction only), many (CONF_HITS flagged passes or more), fixed (the burst lines of its passes cross: fix-v1) */
export function confidence(s) {
  const why = [], sats = Array.isArray(s.sats) ? s.sats : [];
  const heard = sats.filter((a) => a[1] >= CONF_SAT_HITS && a[2] > 0 && a[1] / a[2] >= MIN_RATIO), deaf = sats.filter((a) => a[1] === 0 && a[2] >= CONF_SAT_LOOKS);
  if (heard.length >= 2) why.push([2, "sats"]);
  else if (heard.length && deaf.length) why.push([-1, "onesat"]);
  if (s.geo >= 3) why.push([2, "geo3"]); else if (s.geo === 2) why.push([1, "geo2"]); else why.push([-1, "strip"]);
  if (s.hits >= CONF_HITS) why.push([1, "many"]);
  if (s.fix && isFinite(s.fix.a)) why.push([1, "fixed"]);
  const pts = why.reduce((a, w) => a + w[0], 0);
  const loc = s.fix && isFinite(s.fix.a) && s.fix.a <= CONF_FIX_KM ? "placed" : s.fix || s.geo > 1 ? "narrowed" : "strip";
  return { g: pts >= CONF_HIGH ? "high" : pts >= CONF_MOD ? "moderate" : "low", pts, why, loc };
}

/** lines-v1: burst lines (burstLines) to the compact rows kept in state.lines past the window, and back.
 *  Row: [la, lo, hd, half, e, pk, geo, t] (only what fixSite reads, plus the pass time) */
export function compactLines(lines) {
  const r = (v, k) => Math.round(v * k) / k;
  return lines.map((l) => [r(l.la, 1e4), r(l.lo, 1e4), r(l.hd, 10), r(l.half, 10), l.e, l.pk, l.geo, l.t]);
}
export function expandLines(rows) {
  const out = [];
  for (const x of rows || []) if (Array.isArray(x) && x.length >= 8 && isFinite(x[0]) && isFinite(x[1]) && isFinite(x[2]) && isFinite(x[3])) out.push({ la: x[0], lo: x[1], hd: x[2], half: x[3], e: x[4], pk: x[5], geo: x[6], t: x[7] });
  return out;
}
/** drops kept lines older than LINE_KEEP_D days and the days they came from; lines = { days: { "YYYY-MM-DD": n }, l: [rows] } */
export function pruneLines(lines, now = Date.now()) {
  const cut = new Date(now - LINE_KEEP_D * 864e5).toISOString().slice(0, 10), days = {};
  for (const [d, n] of Object.entries((lines && lines.days) || {})) if (d >= cut) days[d] = n;
  return { days, l: ((lines && lines.l) || []).filter((x) => Array.isArray(x) && String(x[7]).slice(0, 10) >= cut) };
}

/** the small file of new sites only (refresh_rfi.mjs writes it as rfi-new.json): what the page needs for Watch alerts */
export function newSites(body) {
  // new sites, and (act-v1) sites flagged again after a quiet spell: kind "back", since = the first flagged pass after it, gap/quiet
  const sites = ((body && body.sites) || []).filter((s) => ((s.st === "new" && s.since) || s.back) && isFinite(s.la) && isFinite(s.lo))
    .map((s) => {
      const o = { id: s.id, la: s.fix ? s.fix.la : s.la, lo: s.fix ? s.fix.lo : s.lo, r: s.fix ? s.fix.a : s.r, geo: s.geo, g: s.cf ? s.cf.g : undefined, hits: s.hits, looks: s.looks, days: s.days, first: s.first, last: s.last };
      return s.st === "new" && s.since ? { ...o, since: s.since } : { ...o, kind: "back", since: { t: s.back.t, id: s.back.id }, gap: s.back.gap, quiet: s.back.quiet };
    });
  return { schema: "osap-rfi-new/1", rules: body.rules, built: body.built, credit: body.src && body.src.credit, sites };
}

/** convex hull (monotone chain) of [x, y] points, counter-clockwise */
export function hull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

/** drops scenes older than the window; keeps the list sorted newest first and unique by id */
export function prune(scenes, now = Date.now()) {
  const from = now - (WINDOW_D + 1) * 864e5, seen = new Set();
  return scenes.filter((s) => Date.parse(s.t) >= from && !seen.has(s.id) && seen.add(s.id)).sort((a, b) => (a.t < b.t ? 1 : -1));
}

// SILENT ZERO (locked-layers audit, 12-13 Dec 2026): hours since the newest scene in the window when that is past maxH (the run
// should go red), else null. Sentinel-1 scenes reach the window every few hours (4 to 8 h old at each run, 9-12 Dec 2026).
export const NEWEST_MAX_H = 24;
export function newestTooOld(newest, now, maxH = NEWEST_MAX_H) {
  const t = newest ? Date.parse(newest) : NaN;
  if (!Number.isFinite(t) || !(maxH > 0)) return null;
  const h = (now - t) / 36e5;
  return h > maxH ? h : null;
}
