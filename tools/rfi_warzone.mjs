// wz-v2 (was wz-v1): possible radar emitters inside an active war zone are shown coarse and late (owner, 7 Dec 2026, "tools, not targets";
// wz-v2 same day, "as close as possible on the rings": rings of 15 km or more on a 0.1-degree grid, never tighter;
// OSAP builds tools for understanding an area, not target lists, locked or not). Inside a zone the radar job writes only what it
// would have shown WAR_DELAY_D days ago, as a ring of at least WAR_RING_KM centred on a WAR_GRID-degree grid point: no fix (no
// crossing passes, no error ellipse), no pass lines, no outline of cells, no Watch alert for a new site, no single-pass flag at sea.
// This runs in the sealed job (tools/refresh_rfi.mjs) before anything is written, so no precise or recent position inside a zone
// reaches rfi.json or rfi-new.json; the page (assets/osap-rfi.js) only explains it and keeps its pinpointing tools off there.
// The job's own sealed state (state.json.gz) still holds the raw passes it needs to compute the delayed picture; the page never reads it.
import fs from "node:fs";
import { km, findSites, confidence } from "./rfi_lib.mjs";

const CFG = JSON.parse(fs.readFileSync(new URL("./warzones.json", import.meta.url), "utf8"));
export const WARZONE = CFG.v, WAR_DELAY_D = CFG.delayDays, WAR_RING_KM = CFG.ringKm, WAR_GRID = CFG.gridDeg, WAR_NEAR_KM = CFG.nearKm, WAR_EDGE_KM = CFG.edgeKm;
const DAY = 864e5;

/** the zones (tools/warzones.json, shared with tools/refresh_nisar.py). For each: inside its outline; WAR_EDGE_KM round the
 *  outline everywhere (a site is placed tens of km at best, so one near the line may be on either side); within WAR_NEAR_KM of it
 *  east of eastOf (for Ukraine 31.8 E, where Belarus ends: the Russian border regions, Crimea, which Natural Earth's default view
 *  leaves out, and the Sea of Azov); and the sea within WAR_NEAR_KM of it. */
export const ZONES = CFG.zones;
export const UA = ZONES[0].outline;

function inPoly(r, la, lo) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > la !== yj > la && lo < ((xj - xi) * (la - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
/** km from (la, lo) to the outline (0 inside it), measured to the nearest vertex and edge, good to a few km */
function distPoly(r, la, lo) {
  if (inPoly(r, la, lo)) return 0;
  let best = Infinity;
  const kx = Math.cos((la * Math.PI) / 180);
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, ay] = r[j], [bx, by] = r[i];
    const dx = (bx - ax) * kx, dy = by - ay, px = (lo - ax) * kx, py = la - ay, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, (px * dx + py * dy) / L)) : 0;
    const d = km(la, lo, ay + t * dy, ax + (t * dx) / kx);
    if (d < best) best = d;
  }
  return best;
}
/** the zone id at (la, lo), or null. isSea(la, lo) tells sea from land; without it the sea clause is skipped. */
export function zoneAt(la, lo, isSea) {
  if (!isFinite(la) || !isFinite(lo)) return null;
  for (const z of ZONES) {
    const b = z.box;
    if (lo < b[0] || lo > b[2] || la < b[1] || la > b[3]) continue;
    const d = distPoly(z.outline, la, lo);
    if (d <= WAR_EDGE_KM) return z.id;
    if (d <= WAR_NEAR_KM && (lo >= z.eastOf || (isSea && isSea(la, lo)))) return z.id;
  }
  return null;
}

const snap = (x) => Math.round((Math.floor(x / WAR_GRID) + 0.5) * WAR_GRID * 1e4) / 1e4;
/** one site as it may leave the job inside a zone: centred on its grid cell, a ring of WAR_RING_KM or more, nothing that pins it */
export function coarse(s, zone, asOf) {
  const la = snap(s.la), lo = snap(s.lo);
  return {
    id: "rfi-wz-" + zone + "-" + la.toFixed(3) + "_" + lo.toFixed(3), la, lo, r: Math.max(WAR_RING_KM, Math.round(s.r || 0)),
    st: s.st === "new" ? "recurring" : s.st, hits: s.hits, looks: s.looks, days: s.days, geo: s.geo, sats: s.sats,
    first: s.first, last: s.last, act: s.act, hist: s.hist, cf: s.cf, wz: { z: zone, asOf, delay: WAR_DELAY_D },
  };
}

/** wz-v1 for one run. sites: this run's sites (fixed, graded); scenes: the state's scenes; now: the run time.
 *  Returns { sites (outside every zone untouched, inside replaced by the delayed coarse ones), dropped, delayed, asOf }.
 *  isSea as for zoneAt. The delayed picture is found from the scenes at least WAR_DELAY_D days old near the zone only. */
export function warZones(sites, scenes, now, isSea) {
  const cut = now - WAR_DELAY_D * DAY, asOf = new Date(cut).toISOString().slice(0, 10);
  const out = [], dropped = sites.filter((s) => zoneAt(s.la, s.lo, isSea) || (s.fix && zoneAt(s.fix.la, s.fix.lo, isSea)));
  const drop = new Set(dropped);
  for (const s of sites) if (!drop.has(s)) out.push(s);
  const near = (s) => s.c.some((c) => ZONES.some((z) => c[0] > z.box[0] - 2.5 && c[0] < z.box[2] + 2.5 && c[1] > z.box[1] - 2.5 && c[1] < z.box[3] + 2.5));
  const old = scenes.filter((s) => Date.parse(s.t) <= cut && Array.isArray(s.c) && near(s));
  const late = findSites(old, cut);
  let delayed = 0;
  const seen = new Set();
  for (const s of late) {
    const z = zoneAt(s.la, s.lo, isSea);
    if (!z) continue;
    s.cf = confidence(s);
    const c = coarse(s, z, asOf);
    if (seen.has(c.id)) continue; // two sites in one grid cell show as one ring
    seen.add(c.id); out.push(c); delayed++;
  }
  return { sites: out, dropped: dropped.length, delayed, asOf };
}

/** single-pass flags at sea and Watch alerts inside a zone are left out (both are recent by nature) */
export function outsideZones(list, isSea) {
  return (list || []).filter((e) => !e || !isFinite(e.la) || !zoneAt(e.la, e.lo, isSea));
}
