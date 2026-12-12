// Road routing for the sold version (2026-12-06, "Why no routes???"). The free FOSSGIS and OSRM demo routers do not allow a
// paid product (sell blockers, 2026-10-25), so the paid app asks OSAP's own relay (netlify/edge-functions/osap-route.js,
// /api/route/routed-car/...) and the relay asks Esri's World routing services (ArcGIS Location Platform, licensed for paid
// apps) with the site's routing key (OSAP_ESRI_ROUTE_KEY), which never reaches the browser. The relay speaks the OSRM API the
// app already uses (route and table), so assets/osap-medplan.js and assets/osap-route.js need no second router client.
// Only driving (routed-car); walking, cycling and truck routes say plainly that they are not set up.

export const MAX_STOPS = 25;     // a route with waypoints
export const MAX_TABLE = 33;     // the POI and up to 32 places (assets/osap-medplan.js MAX_ROUTE)
export const ROUTE_URL = "https://route-api.arcgis.com/arcgis/rest/services/World/Route/NAServer/Route_World/solve";
export const OD_URL = "https://route-api.arcgis.com/arcgis/rest/services/World/OriginDestinationCostMatrix/NAServer/OriginDestinationCostMatrix_World/solveODCostMatrix";
export const NOT_SET_UP = "not switched on yet: no routing key (the free public routers do not allow paid use)";

/** A relay path in OSRM form, or { err, status } when it is not one OSAP answers. */
export function parseOsrm(pathname, search) {
  const m = /^\/api\/route\/routed-([a-z]+)\/(route|table)\/v1\/driving\/([0-9.,;-]{3,2000})$/.exec(String(pathname || ""));
  if (!m) return { err: "not a route request", status: 404 };
  if (m[1] !== "car") return { err: (m[1] === "foot" ? "walking" : m[1] === "bike" ? "cycling" : m[1]) + " routes are not set up in this app; use Drive or Straight line", status: 404, code: "NoProfile" };
  const pts = m[3].split(";").map((p) => p.split(",").map(Number));
  if (pts.some((p) => p.length !== 2 || !isFinite(p[0]) || !isFinite(p[1]) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90)) return { err: "bad coordinates", status: 400, code: "InvalidQuery" };
  const op = m[2], max = op === "route" ? MAX_STOPS : MAX_TABLE;
  if (pts.length < 2 || pts.length > max) return { err: "between 2 and " + max + " points", status: 400, code: "TooBig" };
  const q = new URLSearchParams(search || "");
  if (op === "table" && (q.get("sources") || "0") !== "0") return { err: "only sources=0 is answered", status: 400, code: "InvalidQuery" };
  return { op, pts };
}

/** The form fields for Esri's route service: stops in order, metres, every direction property (maneuver kinds). */
export function routeForm(pts, key) {
  return new URLSearchParams({
    f: "json", token: key, stops: pts.map((p) => p[0].toFixed(6) + "," + p[1].toFixed(6)).join(";"),
    returnRoutes: "true", returnDirections: "true", returnStops: "false", outSR: "4326",
    directionsLengthUnits: "esriNAUMeters", directionsOutputType: "esriDOTComplete", directionsLanguage: "en"
  });
}

/** The form fields for Esri's travel cost matrix: the first point to every other one, minutes and kilometres. */
export function tableForm(pts, key) {
  const fs = (L, o) => JSON.stringify({ spatialReference: { wkid: 4326 }, features: L.map((p, i) => ({ geometry: { x: p[0], y: p[1] }, attributes: { ObjectID: i + 1, Name: String(o + i) } })) });
  return new URLSearchParams({
    f: "json", token: key, origins: fs([pts[0]], 0), destinations: fs(pts.slice(1), 1),
    outputType: "esriNAODOutputSparseMatrix", impedanceAttributeName: "TravelTime", accumulateAttributeNames: "Kilometers,TravelTime"
  });
}

/** Esri's own error, in one line (its JSON has error.message and error.details). */
export function esriError(j) {
  const e = j && j.error; if (!e) return "";
  const d = Array.isArray(e.details) ? e.details.filter(Boolean).join(" ") : "";
  return ("Esri: " + [e.message, d].filter(Boolean).join(": ") + (e.code ? " (" + e.code + ")" : "")).slice(0, 300);
}

function hav(a, b) {
  const r = Math.PI / 180, p1 = a[1] * r, p2 = b[1] * r, dp = p2 - p1, dl = (b[0] - a[0]) * r;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}
/* Esri's maneuver kinds as OSRM's type and modifier (what the Route tab's turn list and navigation read) */
const KIND = {
  esriDMTDepart: ["depart", ""], esriDMTStop: ["arrive", ""], esriDMTStraight: ["continue", "straight"],
  esriDMTBearLeft: ["turn", "slight left"], esriDMTBearRight: ["turn", "slight right"], esriDMTTurnLeft: ["turn", "left"], esriDMTTurnRight: ["turn", "right"],
  esriDMTSharpLeft: ["turn", "sharp left"], esriDMTSharpRight: ["turn", "sharp right"], esriDMTUTurn: ["turn", "uturn"],
  esriDMTRoundabout: ["roundabout", ""], esriDMTHighwayMerge: ["merge", "straight"], esriDMTHighwayExit: ["off ramp", "right"],
  esriDMTHighwayChange: ["fork", "straight"], esriDMTForkCenter: ["fork", "straight"], esriDMTForkLeft: ["fork", "left"], esriDMTForkRight: ["fork", "right"],
  esriDMTRampLeft: ["on ramp", "left"], esriDMTRampRight: ["on ramp", "right"], esriDMTEndOfFerry: ["notification", "straight"], esriDMTFerry: ["notification", "straight"],
  esriDMTTurnLeftRight: ["turn", "left"], esriDMTTurnRightLeft: ["turn", "right"], esriDMTTurnLeftLeft: ["turn", "left"], esriDMTTurnRightRight: ["turn", "right"]
};
function streetName(f) {
  const s = (f.strings || []).filter((x) => x && x.stringType === "esriDSTStreetName" && x.string)[0];
  return s ? String(s.string).slice(0, 80) : "";
}

/** Esri's route answer as OSRM's: one route, a leg between each pair of stops, steps placed along the line by distance. */
export function osrmRoute(j) {
  const err = esriError(j); if (err) return { code: "NoRoute", message: err };
  const rf = j && j.routes && j.routes.features && j.routes.features[0], dir = j && j.directions && j.directions[0];
  const paths = rf && rf.geometry && rf.geometry.paths;
  if (!paths || !paths.length) return { code: "NoRoute", message: "Esri found no road route between these points" };
  const coords = [].concat(...paths).map((p) => [+p[0].toFixed(6), +p[1].toFixed(6)]);
  const cum = [0]; for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + hav(coords[i - 1], coords[i]));
  const at = (m) => { let i = 0; while (i < cum.length - 1 && cum[i + 1] < m) i++; return coords[i]; };
  const a = (rf.attributes || {}), feats = (dir && dir.features) || [];
  const legs = [{ distance: 0, duration: 0, steps: [] }]; let along = 0;
  feats.forEach((f, i) => {
    const t = f.attributes || {}, k = KIND[t.maneuverType] || ["continue", "straight"], m = +t.length || 0, s = (+t.time || 0) * 60, leg = legs[legs.length - 1];
    if (k[0] === "depart" && leg.steps.length) return;   // a waypoint's "start again" line: the leg already runs on
    const loc = at(along), nm = streetName(f);
    leg.steps.push({ distance: m, duration: s, name: nm, ref: "", mode: "driving", text: String(t.text || "").slice(0, 200),
      maneuver: { type: k[0], modifier: k[1] || undefined, location: loc, bearing_after: 0 }, intersections: [{ location: loc }] });
    leg.distance += m; leg.duration += s; along += m;
    if (k[0] === "arrive" && i < feats.length - 1) legs.push({ distance: 0, duration: 0, steps: [] });
  });
  const sum = (dir && dir.summary) || {};
  const distance = +sum.totalLength || (a.Total_Kilometers != null ? a.Total_Kilometers * 1000 : cum[cum.length - 1]);
  const duration = (+sum.totalDriveTime || +sum.totalTime || +a.Total_TravelTime || 0) * 60;
  if (legs.length === 1 && !legs[0].steps.length) { legs[0].distance = distance; legs[0].duration = duration; }
  return { code: "Ok", routes: [{ distance, duration, weight: duration, geometry: { type: "LineString", coordinates: coords }, legs }],
    waypoints: [], via: "Esri World routing" };
}

/** Esri's travel cost matrix as OSRM's table for sources=0: seconds and metres, null where no road connects. */
export function osrmTable(j, n) {
  const err = esriError(j); if (err) return { code: "NoTable", message: err };
  const M = j && j.odCostMatrix, names = (M && M.costAttributeNames) || [];
  const it = names.indexOf("TravelTime"), ik = names.indexOf("Kilometers"), row = M && M["1"];
  if (!M || it < 0) return { code: "NoTable", message: "Esri gave no travel times" };
  const dur = [0], dist = [0];
  for (let d = 1; d < n; d++) { const c = row && row[String(d)]; dur.push(c && c[it] != null ? c[it] * 60 : null); dist.push(c && ik >= 0 && c[ik] != null ? c[ik] * 1000 : null); }
  return { code: "Ok", durations: [dur], distances: [dist], via: "Esri World routing" };
}
