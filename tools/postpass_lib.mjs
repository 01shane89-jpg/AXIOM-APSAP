// Reading Postpass (Geofabrik's SQL API over OpenStreetMap) without losing rows, for tools/build_infra.mjs.
// Postpass sends rows as it reads them, so an error part-way ends the answer early and it still arrives as HTTP 200 and valid JSON.
// 29 Dec 2026: "line_interpolate_point: 1st arg isn't a line" did that to every kind of site that can be mapped as a line. The
// Caribbean tile was stored with 56 of 2,664 water and sewage works and 1 of 708 fuel sites, and Cuba showed none of either.

// Wraps a query so every row carries the row count. The count needs all rows before the first is sent, so a row the server cannot
// read now fails the whole query (HTTP 400) instead of cutting the answer short.
export const whole = (sql) => `SELECT t.*, count(*) OVER () AS total FROM (${sql}) t`;

// Refuses an answer with fewer rows than its own count. No rows at all is a real answer: an empty area has no row to carry a count.
export function checkWhole(features) {
  const want = features.length ? Number((features[0].properties || {}).total) : 0;
  if (want !== features.length) throw new Error("short answer: " + features.length + " of " + want + " rows");
  return features;
}

// One point for a line: its midpoint. A line in several parts has none, so any point on it.
export const MID = "CASE WHEN GeometryType(geom) = 'LINESTRING' THEN ST_LineInterpolatePoint(geom, 0.5) ELSE ST_PointOnSurface(geom) END";
