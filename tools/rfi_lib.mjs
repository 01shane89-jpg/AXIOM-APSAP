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
export const SWATH = { IW1: [0, 0.34], IW2: [0.335, 0.69], IW3: [0.685, 1] };
export const SW_NAMES = ["IW1", "IW2", "IW3"];
export const SOURCE = {
  id: "s1-rfi", name: "Copernicus Sentinel-1 RFI annotation (ESA)", host: "Microsoft Planetary Computer", lic: "Copernicus Sentinel data, free and open (credit required)",
  credit: "Contains modified Copernicus Sentinel data", nc: false,
  stac: "https://planetarycomputer.microsoft.com/api/stac/v1", token: "https://planetarycomputer.microsoft.com/api/sas/v1/token/sentinel-1-grd",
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
  return { mit: (tag(xml, "rfiMitigationApplied") || "").slice(0, 30), start, stop, n };
}

/** a STAC item (as listed by refresh_rfi) and its parsed annotation to the compact scene record kept in state.json */
export function sceneRecord(f, p) {
  const g = f && f.geometry, q = g && g.type === "Polygon" && g.coordinates && g.coordinates[0];
  if (!p || !Array.isArray(q) || q.length !== 5 || !q.every((c) => Array.isArray(c) && isFinite(c[0]) && isFinite(c[1]))) return null;
  const pr = f.properties || {}, href = String(((f.assets || {})["schema-product-vv"] || (f.assets || {})["schema-product-hh"] || {}).href || "");
  const path = (/\/GRD\/(\d{4}\/\d\d\/\d\d\/IW\/[A-Z]{2}\/S1[A-Z]_IW_GRD[A-Z]_[0-9A-Z_]+)\/annotation\//.exec(href) || [])[1] || "";
  return {
    id: String(f.id).replace(/[^\w]/g, "").slice(0, 80), path,
    t: new Date(p.start).toISOString().slice(0, 19) + "Z", d: Math.round(p.stop - p.start),
    sat: String(pr.platform || "").replace(/^sentinel-/i, "S").toUpperCase().slice(0, 4), dir: pr["sat:orbit_state"] === "descending" ? "D" : "A",
    rel: +pr["sat:relative_orbit"] || 0,
    c: q.slice(0, 4).map((c) => [Math.round(c[0] * 1e4) / 1e4, Math.round(c[1] * 1e4) / 1e4]),
    n: p.n.map((x) => [x[0], Math.round(x[1] / 100), x[2] ? Math.max(0.1, x[3]) : 0]), // [sw, deciseconds, psd if flagged else 0]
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
    sites.push({
      id: "rfi-" + p.k.replace(":", "-"), la: Math.round(la * 1e3) / 1e3, lo: Math.round(lo * 1e3) / 1e3, r: Math.round(r), cells: blob.length,
      area: hull(pts).map((q) => [Math.round(q[0] * 1e3) / 1e3, Math.round(q[1] * 1e3) / 1e3]),
      st, hits: c.h, looks: c.o, ring: Math.round(ring * 100) / 100, days: c.days.size, geo: c.geo.size, recent: [c.rh, c.ro], base: [c.bh, c.bo], psd: c.psd,
      first: ev[ev.length - 1].s.t, last: ev[0].s.t, since,
      passes: ev.slice(0, MAX_PASSES).map((e) => ({ t: e.s.t, id: e.s.id, sat: e.s.sat, dir: e.s.dir, rel: e.s.rel, sw: SW_NAMES[e.sw], psd: e.psd })),
    });
  }
  return sites;
}

/** the small file of new sites only (refresh_rfi.mjs writes it as rfi-new.json): what the page needs for Watch alerts */
export function newSites(body) {
  const sites = ((body && body.sites) || []).filter((s) => s.st === "new" && s.since && isFinite(s.la) && isFinite(s.lo))
    .map((s) => ({ id: s.id, la: s.la, lo: s.lo, r: s.r, geo: s.geo, hits: s.hits, looks: s.looks, days: s.days, first: s.first, last: s.last, since: s.since }));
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
