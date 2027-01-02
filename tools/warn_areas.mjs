// The area each official weather warning covers, so a watch on a city or a drawn area can match it. The US National Weather Service is
// read here; Japan and Taiwan, which name areas by code, in warn_coded.mjs, and writeCoded() below writes their files.
// Used by tools/refresh_warnings.mjs. For the US (the "nws" feed) it writes two files:
// (and the same pair named gu for the Mariana Islands, whose alerts the same service issues)
//   data/live/warn-areas/us.js     window.ASAP_WARNAREA.us = { asof, items, zones }: every severe or extreme alert in force, each with
//                                  its own shape (g) or the ids of the forecast zones and counties it names (z), shapes once in zones
//   data/live/warn-areas/us-zones.json   the zone shapes already fetched, so each is asked for once, not every 15 minutes
// The Weather Service draws a shape for storm-based warnings (tornado, severe thunderstorm, flash flood) and names zones for the
// rest. Shapes are simplified to about 2 km and kept as [lat, lon, lat, lon, ...] with 2 decimals; holes are left out, so a place
// in a hole still matches (an alert too many, never one too few).
// Public domain (U.S. Government work). The page side is addWarnRecords() and wMatch() in index.html.
import fs from "node:fs";

export const TOL = 0.02, MAX_RINGS = 60, ZONE_DAYS = 90;
const DIR = "data/live/warn-areas";
const r2 = (n) => Math.round(n * 100) / 100;

/** outer rings of a GeoJSON geometry, as GeoJSON [lon, lat] lists */
export function outer(g) {
  if (!g) return [];
  if (g.type === "Polygon") return g.coordinates.slice(0, 1);
  if (g.type === "MultiPolygon") return g.coordinates.map((p) => p[0]).filter(Boolean);
  if (g.type === "GeometryCollection") return (g.geometries || []).flatMap(outer);
  return [];
}
/** Douglas-Peucker on one closed ring, without recursion (zone coastlines run to tens of thousands of points) */
export function simplify(ring, tol = TOL) {
  const n = ring.length; if (n < 5) return ring;
  // a closed ring starts and ends on one point: split it at the point farthest from the start
  let far = 0, best = -1;
  for (let i = 1; i < n; i++) { const d = (ring[i][0] - ring[0][0]) ** 2 + (ring[i][1] - ring[0][1]) ** 2; if (d > best) { best = d; far = i; } }
  const keep = new Uint8Array(n); keep[0] = keep[far] = keep[n - 1] = 1;
  const todo = [[0, far], [far, n - 1]];
  while (todo.length) {
    const [a, b] = todo.pop(); if (b - a < 2) continue;
    const [ax, ay] = ring[a], dx = ring[b][0] - ax, dy = ring[b][1] - ay, len = dx * dx + dy * dy;
    let m = -1, md = tol * tol;
    for (let i = a + 1; i < b; i++) {
      const px = ring[i][0] - ax, py = ring[i][1] - ay, t = len ? Math.max(0, Math.min(1, (px * dx + py * dy) / len)) : 0;
      const d = (px - t * dx) ** 2 + (py - t * dy) ** 2; if (d > md) { md = d; m = i; }
    }
    if (m > 0) { keep[m] = 1; todo.push([a, m], [m, b]); }
  }
  return ring.filter((p, i) => keep[i]);
}
/** a geometry as the page reads it: flat [lat, lon, ...] rings, the biggest MAX_RINGS of them */
export function pack(g, { tol = TOL } = {}) {
  return outer(g).map((r) => {
    let x0 = 180, x1 = -180, y0 = 90, y1 = -90;
    for (const [x, y] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    // an islet smaller than the tolerance would shrink to a line: it is kept as the box round it
    const s = Math.max(x1 - x0, y1 - y0) <= 3 * tol ? [[x0 - 0.01, y0 - 0.01], [x1 + 0.01, y0 - 0.01], [x1 + 0.01, y1 + 0.01], [x0 - 0.01, y1 + 0.01]] : simplify(r, tol);
    return { size: Math.hypot(x1 - x0, y1 - y0), flat: s.flatMap(([x, y]) => [r2(y), r2(x)]) };
  }).sort((a, b) => b.size - a.size).slice(0, MAX_RINGS).map((r) => r.flat).filter((f) => f.length >= 6);
}
/** api.weather.gov alerts (GeoJSON) in the shape parseFeed gives, plus geom, zones and until */
export function nwsItems(j) {
  return ((j || {}).features || []).map((f) => {
    const p = (f && f.properties) || {}, where = String(p.areaDesc || "").replace(/\s+/g, " ").trim();
    const text = String(p.description || "").replace(/\s+/g, " ").trim();
    return { title: p.headline || p.event || "", summary: ((where ? "Area: " + (where.length > 200 ? where.slice(0, 200).replace(/;[^;]*$/, "") + " and more" : where) + ". " : "") + text).slice(0, 400),
      date: p.sent || p.effective || "", link: (p["@id"] || f.id || "") + ".cap", severity: p.severity || "", expires: p.ends || p.expires || "",
      geom: f.geometry || null, zones: (p.affectedZones || []).map((u) => String(u).split("/zones/")[1]).filter((z) => /^[a-z]+\/[A-Z]{2}[CZ]\d{3}$/.test(z || "")) };
  }).filter((i) => i.title && /^https:\/\/api\.weather\.gov\//.test(i.link));
}
/** items (nwsItems, already filtered) and known zone shapes to the page's file; also how many ended up with no area at all */
export function build(items, zones, asof) {
  const used = {}; let none = 0;
  const out = items.map((i) => {
    const o = { t: i.title, s: i.summary, d: i.date, u: i.link, v: i.severity, x: i.until || "" }, g = i.geom ? pack(i.geom) : [];
    if (g.length) o.g = g;
    else { o.z = i.zones.filter((z) => zones[z] && zones[z].r.length); o.z.forEach((z) => { used[z] = zones[z].r; }); if (!o.z.length) none++; }
    return o;
  });
  return { body: { asof, items: out, zones: used }, none };
}
/** fetches the zone shapes not held yet (at most `ms` of work a run; the rest come next run) and writes both files */
export async function writeAreas(items, asof, getText, { ms = 120000, side = 8, cc = "us" } = {}) {
  const ZONES = `${DIR}/${cc}-zones.json`, OUT = `${DIR}/${cc}.js`;
  let zones = {}; try { zones = JSON.parse(fs.readFileSync(ZONES, "utf8")); } catch (e) {}
  const day = new Date().toISOString().slice(0, 10), need = [...new Set(items.filter((i) => !i.geom).flatMap((i) => i.zones))];
  const todo = need.filter((z) => !zones[z]), stop = Date.now() + ms; let failed = 0, got = 0;
  await Promise.all(Array.from({ length: side }, async () => {
    while (todo.length && Date.now() < stop) {
      const z = todo.shift();
      try { zones[z] = { r: pack(JSON.parse(await getText("https://api.weather.gov/zones/" + z)).geometry), at: day }; got++; } catch (e) { failed++; }
    }
  }));
  // last use, to the month, so the file changes only when it must
  need.forEach((z) => { if (zones[z] && zones[z].at.slice(0, 7) !== day.slice(0, 7)) zones[z].at = day; });
  for (const z of Object.keys(zones)) if (Date.now() - Date.parse(zones[z].at) > ZONE_DAYS * 864e5) delete zones[z];
  const { body, none } = build(items, zones, asof);
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(ZONES, JSON.stringify(zones, Object.keys(zones).sort().concat("r", "at")).replace(/\},"/g, '},\n"') + "\n");
  fs.writeFileSync(OUT, `(window.ASAP_WARNAREA=window.ASAP_WARNAREA||{}).${cc}=` + JSON.stringify(body).replace(/<\//g, "<\\/") + ";\n");
  console.log(`warn-areas: ${cc} ${items.length} alerts, ${items.length - none} with an area, ${got} zone shapes fetched, ${failed} failed, ${todo.length} left for the next run`);
  // every alert names an area, so none at all with one means the format changed
  if (items.length && none === items.length) console.log(`::warning::warn-areas: no ${cc.toUpperCase()} alert has an area, so area watches get no weather warnings`);
}
/** Japan and Taiwan (warn_coded.mjs): items already translated, each naming its areas by the codes in `shapes` ({ code: { r: rings } })
 *  or carrying its own rings. Same file as the US one, plus the original words: o title, os summary, l language, m translator. */
export function buildCoded(items, shapes, asof) {
  const zones = {}; let none = 0;
  const out = items.map((i) => {
    const z = (i.zones || []).filter((c) => shapes[c] && shapes[c].r), g = z.length ? [] : i.rings || []; z.forEach((c) => { zones[c] = shapes[c].r; }); if (!z.length && !g.length) none++;
    return { t: i.title_en || "", s: i.summary_en || "", o: i.title, os: i.summary, l: i.lang, ...(i.mt ? { m: i.mt } : {}), d: i.date, u: i.link, v: i.severity, x: i.until || "", ...(g.length ? { g } : { z }) };
  });
  return { body: { asof, items: out, zones }, none };
}
export function writeCoded(cc, items, asof) {
  const shapes = JSON.parse(fs.readFileSync(new URL(`./warn_shapes/${cc === "oki" ? "jp" : cc}.json`, import.meta.url), "utf8")), { body, none } = buildCoded(items, shapes, asof);
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(`${DIR}/${cc}.js`, `(window.ASAP_WARNAREA=window.ASAP_WARNAREA||{}).${cc}=` + JSON.stringify(body).replace(/<\//g, "<\\/") + ";\n");
  console.log(`warn-areas: ${cc} ${items.length} warnings, ${items.length - none} with an area`);
  if (items.length > 2 && none === items.length) console.log(`::warning::warn-areas: no ${cc} warning has an area, so area watches there get no weather warnings`);
}
