// The area each US National Weather Service warning covers, so a watch on a city or a drawn area can match it.
// Used by tools/refresh_warnings.mjs (the "nws" feed). Writes two files:
//   data/live/warn-areas/us.js     window.ASAP_WARNAREA.us = { asof, items, zones }: every severe or extreme alert in force, each with
//                                  its own shape (g) or the ids of the forecast zones and counties it names (z), shapes once in zones
//   data/live/warn-areas/us-zones.json   the zone shapes already fetched, so each is asked for once, not every 15 minutes
// The Weather Service draws a shape for storm-based warnings (tornado, severe thunderstorm, flash flood) and names zones for the
// rest. Shapes are simplified to about 2 km and kept as [lat, lon, lat, lon, ...] with 2 decimals; holes are left out, so a place
// in a hole still matches (an alert too many, never one too few).
// Public domain (U.S. Government work). The page side is addWarnRecords() and wMatch() in index.html.
import fs from "node:fs";

export const TOL = 0.02, MAX_RINGS = 60, ZONE_DAYS = 90;
const DIR = "data/live/warn-areas", ZONES = DIR + "/us-zones.json", OUT = DIR + "/us.js";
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
export function pack(g) {
  return outer(g).map((r) => {
    let x0 = 180, x1 = -180, y0 = 90, y1 = -90;
    for (const [x, y] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    // an islet smaller than the tolerance would shrink to a line: it is kept as the box round it
    const s = Math.max(x1 - x0, y1 - y0) <= 3 * TOL ? [[x0 - 0.01, y0 - 0.01], [x1 + 0.01, y0 - 0.01], [x1 + 0.01, y1 + 0.01], [x0 - 0.01, y1 + 0.01]] : simplify(r);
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
export async function writeAreas(items, asof, getText, { ms = 120000, side = 8 } = {}) {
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
  fs.writeFileSync(OUT, "(window.ASAP_WARNAREA=window.ASAP_WARNAREA||{}).us=" + JSON.stringify(body).replace(/<\//g, "<\\/") + ";\n");
  console.log(`warn-areas: us ${items.length} alerts, ${items.length - none} with an area, ${got} zone shapes fetched, ${failed} failed, ${todo.length} left for the next run`);
  // every alert names an area, so none at all with one means the format changed
  if (items.length && none === items.length) console.log("::warning::warn-areas: no US alert has an area, so area watches get no weather warnings");
}
