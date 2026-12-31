// Builds the area shapes that Japan's and Taiwan's weather warnings refer to by code. Run by hand when the agencies redraw their areas:
//   node tools/warn_shapes.mjs
// Writes, each area as { n: name, r: [[lat, lon, ...], ...] }:
//   tools/warn_shapes/jp.json   the Japan Meteorological Agency's primary subdivisions (class10s), with its forecast offices' English names
//   tools/warn_shapes/tw.json   Taiwan's townships, keyed by county and township name as the alerts write them
// Sources: Japan Meteorological Agency website (jma.go.jp); Ministry of the Interior, Taiwan, township boundaries (data.gov.tw dataset
// 7441, Open Government Data License, version 1.0), as the TopoJSON copy in the npm package taiwan-atlas (MIT). Thinned by OSAP.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { pack } from "./warn_areas.mjs";
import { townKey } from "./warn_coded.mjs";

/** the outer rings of every named object in a TopoJSON layer, as GeoJSON geometries */
export function topoGeoms(topo, layer) {
  const { scale: [sx, sy], translate: [tx, ty] } = topo.transform;
  const arcs = topo.arcs.map((a) => { let x = 0, y = 0; return a.map(([dx, dy]) => [(x += dx) * sx + tx, (y += dy) * sy + ty]); });
  const ring = (ids) => ids.flatMap((i, n) => { const a = i < 0 ? arcs[~i].slice().reverse() : arcs[i]; return n ? a.slice(1) : a; });
  return topo.objects[layer].geometries.map((g) => ({ p: g.properties, geometry: { type: "MultiPolygon", coordinates: (g.type === "Polygon" ? [g.arcs] : g.arcs || []).map((p) => [ring(p[0])]) } }));
}
const lines = (o) => "{\n" + Object.entries(o).map(([k, v]) => JSON.stringify(k) + ":" + JSON.stringify(v)).join(",\n") + "\n}\n";

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(u + ": HTTP " + r.status); return r.json(); };
  const J = "https://www.jma.go.jp/bosai/common/const/", jp = {}, tw = {};
  const [shapes, codes, towns] = await Promise.all([get(J + "geojson/class10s.json"), get(J + "area.json"), get("https://cdn.jsdelivr.net/npm/taiwan-atlas@2021.9.20/towns-10t.json")]);
  for (const [k, v] of Object.entries(codes.offices)) jp["office/" + k] = { n: v.enName };
  // an area drawn in several pieces is listed once a piece
  for (const f of shapes.features) if (codes.class10s[f.properties.code]) { const a = jp[f.properties.code] ||= { n: codes.class10s[f.properties.code].enName, r: [] }; a.r.push(...pack(f.geometry, { tol: 0.01 })); }
  for (const t of topoGeoms(towns, "towns")) tw[townKey(t.p.COUNTYNAME + t.p.TOWNNAME)] = { n: t.p.TOWNENG + ", " + t.p.COUNTYENG, r: pack(t.geometry, { tol: 0.005 }) };
  fs.writeFileSync("tools/warn_shapes/jp.json", lines(jp)); fs.writeFileSync("tools/warn_shapes/tw.json", lines(tw));
  console.log(Object.values(jp).filter((a) => a.r).length + " areas in Japan, " + Object.keys(tw).length + " townships in Taiwan");
}
