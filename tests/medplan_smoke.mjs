// Headless check of the Medical plan (assets/osap-medplan.js) opened from its own Med plan button on the map toolbar, on a desktop and a
// phone. OpenStreetMap (Overpass), OSRM and Open-Meteo are answered by fixed test data here, so the check is the same every
// run; tools/probe_medplan.sh checks the real hosts. Checks: the toolbar has a Med plan button and the Area menu does not list it; the plan
// lists hospitals sorted by road drive time with MGRS grids, emergency and helipad flags; a clinic named after a doctor is
// withheld; phone numbers never appear; helipads and airfields are listed; "Use as HLZ" fills the HLZ field, which is kept on
// the device; a typed CCP can be the start point; weather flags come from the rules; the map shows numbered marks that go
// when the plan closes; Print prints only the plan; a failed OpenStreetMap lookup says so and offers Try again; and nothing
// in the plan carries the "AI generated" tag.
// Run from the repo root: node tests/medplan_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { parseOsrm, osrmRoute as esriToOsrmRoute, osrmTable as esriToOsrmTable, NOT_SET_UP } from "../tools/esri_route.mjs";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
const TILES = { mode: "", osm: 0, esri: 0, now: 0, max: 0, st: [] };
const PNG1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

/* a small made-up neighbourhood round 13.75 N, 100.50 E */
const C0 = [13.75, 100.5];
const OSM = { osm3s: { timestamp_osm_base: "2026-09-30T06:00:00Z" }, elements: [
  { type: "node", id: 1, lat: 13.80, lon: 100.50, tags: { amenity: "hospital", name: "Far North Hospital", emergency: "yes", beds: "300", phone: "+66 2 123 4567", "addr:street": "North Road", "addr:city": "Testburi" } },
  { type: "way", id: 2, center: { lat: 13.76, lon: 100.51 }, tags: { amenity: "hospital", healthcare: "hospital", name: "Near Hospital", "operator:type": "public", "contact:phone": "+66 2 999 0000", website: "https://near.example.org/" } },
  { type: "node", id: 3, lat: 13.7605, lon: 100.5102, tags: { aeroway: "helipad" } },
  { type: "node", id: 4, lat: 13.74, lon: 100.49, tags: { amenity: "clinic", name: "Dr Somchai Clinic", phone: "+66 81 777 8888" } },
  { type: "node", id: 5, lat: 13.745, lon: 100.505, tags: { amenity: "clinic", name: "Community Health Centre 7" } },
  { type: "node", id: 6, lat: 13.748, lon: 100.502, tags: { amenity: "clinic", healthcare: "dentist", name: "Smile Dental" } },
  { type: "node", id: 7, lat: 13.91, lon: 100.60, tags: { aeroway: "aerodrome", name: "Test Airfield", icao: "VTXX", iata: "TXX" } },
  { type: "node", id: 8, lat: 13.70, lon: 100.45, tags: { aeroway: "helipad", name: "Riverside Pad" } },
  { type: "node", id: 9, lat: 13.71, lon: 100.46, tags: { aeroway: "helipad", disused: "yes" } },
  { type: "node", id: 10, lat: 13.70, lon: 100.40, tags: { amenity: "hospital", name: "Trauma Test Hospital", "healthcare:speciality": "trauma;surgery;neurosurgery" } },
  { type: "node", id: 12, lat: 13.7608, lon: 100.5108, tags: { amenity: "hospital", name: "โรงพยาบาลใกล้" } },
  { type: "node", id: 11, lat: 13.752, lon: 100.498, tags: { emergency: "ambulance_station", name: "City Ambulance Station", phone: "+66 2 111 2222" } }
] };
/* hospitals' published phone numbers (data/hospitals/th/phones.json): Far North's own OSM number stays; Trauma Test gets
   its emergency line and call centre from its website */
const PHONES = { schema: "osap-hospital-phones/1", cc: "th", read_at: "2026-10-03T23:39:00Z", hospitals: {
  n1: { p: { n: "02 000 0001", src: "embassy_list", name: "Test Embassy hospital list", url: "https://example.org/embassy.pdf", at: "2026-10-03" } },
  n10: { e: { n: "02 777 1669", src: "hospital_website", name: "Trauma Test Hospital website", url: "https://trauma.example.org/contact", at: "2026-10-03" },
    h: { n: "1719", src: "hospital_website", name: "Trauma Test Hospital website", url: "https://trauma.example.org/", at: "2026-10-03" } } } };
/* air rescue bases and U.S. posts (the second, wider Overpass request) */
const OSMX = { elements: [
  { type: "node", id: 20, lat: 13.90, lon: 100.60, tags: { emergency: "air_rescue_service", name: "Test Air Rescue", phone: "+66 2 555 0100" } },
  { type: "node", id: 31, lat: 13.74, lon: 100.53, tags: { healthcare: "blood_bank", name: "Test National Blood Centre", phone: "+66 2 256 4300" } },
  { type: "node", id: 32, lat: 13.80, lon: 100.55, tags: { healthcare: "blood_donation", name: "Test Donation Room" } },
  { type: "node", id: 33, lat: 12.68, lon: 100.88, tags: { amenity: "clinic", healthcare: "clinic", "healthcare:speciality": "hyperbaric_medicine;diving_medicine", name: "Test Hyperbaric Centre", phone: "+66 38 000 911" } },
  { type: "node", id: 21, lat: 13.7362, lon: 100.5465, tags: { office: "diplomatic", diplomatic: "embassy", country: "US", name: "Embassy of the United States", phone: "+66 2 205 4000" } }
] };
/* OSAP's sourced list for the test country: one trauma centre OSM lacks, a 24-hour emergency note for Near Hospital,
   an international airport and the U.S. Embassy */
const SOF = { asof: "2026-09-27", hospitals: [
  { id: "sof:th:hospital:sourced-trauma", name: "Sourced Trauma Centre", city: "Testburi", address: "1 Trauma Way", emergency_24h: null, trauma_level: "Level 2 trauma centre (test)", lat: 13.80, lon: 100.56, src: "https://example.org/trauma", srcname: "Test ministry list" },
  /* owner 2026-10-02: only hospitals with a documented trauma level can be picked, so the test country documents three */
  { id: "sof:th:hospital:trauma-test", name: "Trauma Test Hospital", city: "Testburi", address: "", emergency_24h: null, trauma_level: "Level 1 trauma centre (test)", lat: 13.70, lon: 100.40, src: "https://example.org/tt", srcname: "Test registry" },
  { id: "sof:th:hospital:far-north", name: "Far North Hospital", city: "Testburi", address: "", emergency_24h: null, trauma_level: "Level 4 trauma centre (test)", lat: 13.80, lon: 100.50, src: "https://example.org/fn", srcname: "Test registry" },
  /* owner 2026-10-03: beyond the search radius, a hospital whose own website documents burn, neuro and critical care; the
     wider search finds it when nothing nearer has those documented */
  { id: "sof:th:hospital:distant", name: "Distant Burn Centre", city: "Farburi", address: "", emergency_24h: null, trauma_level: null, lat: 12.60, lon: 100.90, src: "https://en.wikipedia.org/wiki/Test", srcname: "English Wikipedia",
    caps: Object.fromEntries(["ed.24_7", "dx.ct", "cc.icu", "cc.ventilator", "surg.neuro", "spec.burn", "surg.plastic"].map((k) => [k, { src: "https://distant.example.org/" + k, srcname: "Distant Burn Centre website", quote: "Test statement for " + k, asof: "2026-10-03" }])) },
  { id: "sof:th:hospital:near", name: "Near Hospital", city: "Testburi", address: "", emergency_24h: true, trauma_level: null, lat: 13.7601, lon: 100.5101, src: "https://example.org/near", srcname: "Test wiki" }
], airports: [{ name: "Test International", icao: "VTTT", iata: "TTT", type: "large_airport", scheduled_service: "yes", lat: 13.69, lon: 100.75, src: "https://ourairports.com/airports/VTTT/", srcname: "OurAirports" }],
  posts: [{ name: "U.S. Embassy Bangkok", kind: "embassy", address: "95 Wireless Road, Bangkok", lat: 13.736167, lon: 100.546444, src: "https://travel.state.gov/test", srcname: "travel.state.gov" }] };
/* road time by destination: Trauma Test 70 min, Sourced Trauma 40, Far North 10, Near 25, the airport 30 */
function secsTo(lon, lat) {
  const k = lat.toFixed(2) + "," + lon.toFixed(2);
  return { "12.60,100.90": 9000, "13.70,100.40": 4200, "13.80,100.56": 2400, "13.80,100.50": 600, "13.76,100.51": 1500, "13.69,100.75": 1800 }[k] ?? 700;
}
function osrm(url) {
  const pts = new URL(url).pathname.split("/").pop().split(";").slice(1).map((x) => x.split(",").map(Number));
  return { code: "Ok", durations: [[0].concat(pts.map((p) => secsTo(p[0], p[1])))], distances: [[0].concat(pts.map((p) => secsTo(p[0], p[1]) * 10))] };
}
function osrmRoute(url) {
  const pts = new URL(url).pathname.split("/").pop().split(";").map((x) => x.split(",").map(Number)), d = secsTo(pts[1][0], pts[1][1]);
  return { code: "Ok", routes: [{ duration: d, distance: d * 10, geometry: { type: "LineString", coordinates: [pts[0], [(pts[0][0] + pts[1][0]) / 2, pts[0][1]], pts[1]] },
    legs: [{ steps: [{ name: "Rama IV Road", distance: 5000 }, { name: "", distance: 50 }, { name: "Sukhumvit Road", ref: "3", distance: 2500 }, { name: "Soi 1", distance: 300 }] }] }] };
}
function osrmAlts(url) {
  const pts = new URL(url).pathname.split("/").pop().split(";").map((x) => x.split(",").map(Number)), d = secsTo(pts[1][0], pts[1][1]);
  const step = (n, at) => ({ name: n, distance: 5000, duration: 300, maneuver: { type: "depart", location: at, bearing_after: 90 } });
  const line = (k) => [pts[0], [(pts[0][0] + pts[1][0]) / 2, pts[0][1] + k], pts[1]];
  return { code: "Ok", routes: [0, 0.2].map((k, i) => ({ duration: d * (1 + i * 0.3), distance: d * 10 * (1 + i * 0.4), geometry: { type: "LineString", coordinates: line(k) },
    legs: [{ distance: d * 10, duration: d, steps: [step(i ? "Bypass Road" : "Rama IV Road", pts[0])] }] })) };
}
function iso(url) {
  const j = JSON.parse(new URL(url).searchParams.get("json")), c = j.locations[0], ring = (d) => [[c.lon - d, c.lat - d], [c.lon + d, c.lat - d], [c.lon + d, c.lat + d], [c.lon - d, c.lat + d], [c.lon - d, c.lat - d]];
  return { type: "FeatureCollection", features: j.contours.map((x) => ({ type: "Feature", properties: { contour: x.time }, geometry: { type: "Polygon", coordinates: [ring(x.time / 300)] } })) };
}
function vhMatrix(url) {
  const j = JSON.parse(new URL(url).searchParams.get("json"));
  return { sources_to_targets: [j.targets.map((t) => ({ time: secsTo(t.lon, t.lat), distance: secsTo(t.lon, t.lat) / 100 }))] };
}
/* a two-point Valhalla shape: polyline6 of [[lat, lon], [lat, lon]] */
function enc6(pts) {
  let out = "", pl = 0, pn = 0;
  const one = (v) => { v = v < 0 ? ~(v << 1) : v << 1; let s = ""; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
  for (const [la, lo] of pts) { const a = Math.round(la * 1e6), b = Math.round(lo * 1e6); out += one(a - pl) + one(b - pn); pl = a; pn = b; }
  return out;
}
function vhRoute(url) {
  const j = JSON.parse(new URL(url).searchParams.get("json")), a = j.locations[0], b = j.locations[1], d = secsTo(b.lon, b.lat);
  return { trip: { summary: { time: d, length: d / 100 }, legs: [{ shape: enc6([[a.lat, a.lon], [b.lat, b.lon]]), maneuvers: [{ street_names: ["Valhalla Road"], length: 4 }, { street_names: [], length: 0.1 }] }] } };
}
const WD = { results: { bindings: [
  { c: { value: "http://www.wikidata.org/entity/Q869" }, nLabel: { value: "191" }, u1Label: { value: "police" } },
  { c: { value: "http://www.wikidata.org/entity/Q869" }, nLabel: { value: "1669" }, d: { value: "emergency medical services number in Thailand" } },
  { c: { value: "http://www.wikidata.org/entity/Q869" }, nLabel: { value: "199" }, u2Label: { value: "Q12345" } }
] } };
/* Wikidata hospitals round the plan: one matches Trauma Test Hospital by location (30 m), one is far from every OSM hospital */
const WDH = { results: { bindings: [
  { h: { value: "http://www.wikidata.org/entity/Q900001" }, hLabel: { value: "Trauma Test Hospital" }, c: { value: "Point(100.4003 13.7002)" }, phone: { value: "+66 2 777 1000" }, web: { value: "https://trauma-test.example.org/" }, beds: { value: "250" } },
  { h: { value: "http://www.wikidata.org/entity/Q900002" }, hLabel: { value: "Elsewhere Hospital" }, c: { value: "Point(100.9 14.2)" }, phone: { value: "+66 2 000 0000" } }
] } };
function meteo() {
  const days = ["2026-09-27", "2026-09-28", "2026-09-29", "2026-09-30", "2026-10-01", "2026-10-02"], ht = [], vis = [], g = [], lc = [], pr = [], at = [];
  days.forEach((d) => { for (let h = 0; h < 24; h++) { ht.push(d + "T" + String(h).padStart(2, "0") + ":00"); vis.push(d === "2026-10-01" && h === 5 ? 800 : 20000); g.push(10); lc.push(d === "2026-10-02" ? 95 : 20); pr.push(0); at.push(30); } });
  return { hourly: { time: ht, visibility: vis, wind_gusts_10m: g, cloud_cover_low: lc, precipitation: pr, apparent_temperature: at },
    daily: { time: days, sunrise: days.map((d) => d + "T23:00"), sunset: days.map((d) => d + "T11:10"), precipitation_sum: [10, 8, 6, 0, 25, 0], wind_gusts_10m_max: [10, 10, 10, 12, 35, 10],
      apparent_temperature_max: [33, 33, 33, 36, 40, 31], apparent_temperature_min: [24, 24, 24, 25, 25, 24] } };
}
/* OSAP's stored copy (data/medfac) for the fixture: every element in one 2-degree tile, the countries in reach listed as built */
const MF_ROWS = OSM.elements.map((e) => [e.type.charAt(0) + e.id, e.lat ?? e.center.lat, e.lon ?? e.center.lon, "th", e.tags]);
const MF_ALL = ["th", "kh", "la", "mm", "vn", "my"];
const mfIndex = (ccs, xs) => ({ v: 1, tile: 2, countries: Object.fromEntries(ccs.map((c) => [c, Object.assign({ at: "2026-09-30T02:00:00Z", n: {}, tiles: ["12_100"] }, (xs || []).includes(c) ? { x: { b: 2, d: 1, r: 1 } } : {})])), tiles: { "12_100": MF_ROWS.length } });
/* the stored blood services, chamber and air rescue base (data/medfac/x/th.json): the live extras answer without the embassy */
const MFX_TH = OSMX.elements.filter((e) => !e.tags.country).map((e) => [e.type.charAt(0) + e.id, e.lat, e.lon, "th", e.tags]);
async function open(opts, o) {
  o = typeof o === "object" ? o : { overpassFails: !!o };
  const overpassFails = o.overpassFails;
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  /* the classic layout: these counts and the side panel's geometry assume the map's full width; the desktop layout's left column
     (assets/osap-desk.js) has its own test, tests/desk_layout_smoke.mjs */
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-desk", "off"); } catch (e) {} });
  const errors = [], calls = { overpass: 0, overpassX: 0, osrm: 0, route: 0, meteo: 0, wd: 0, iso: 0, vhm: 0, vhr: 0, medfac: 0 };
  const J = (r, b) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(b) });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const u = r.request().url();
    /* Postpass is down unless the case asks for it, so the Overpass checks below still run; with o.postpass it answers GeoJSON */
    if (/postpass\.geofabrik\.de/.test(u)) {
      const q = decodeURIComponent((r.request().postData() || "").replace(/\+/g, " "));
      calls.pp = (calls.pp || 0) + 1; (calls.ppSql = calls.ppSql || []).push(q);
      if (!o.postpass) return r.fulfill({ status: 503, body: "" });
      const els = /air_rescue_service/.test(q) ? OSMX.elements.filter((e) => !e.tags.country) : /'country' = 'US'/.test(q) ? OSMX.elements.filter((e) => e.tags.country) : OSM.elements;
      return J(r, { type: "FeatureCollection", features: els.map((e) => ({ type: "Feature", properties: { osm_type: e.type.charAt(0).toUpperCase(), osm_id: e.id, tags: e.tags }, geometry: { type: "Point", coordinates: [e.lon != null ? e.lon : e.center.lon, e.lat != null ? e.lat : e.center.lat] } })) });
    }
    if (/overpass|interpreter/.test(u)) {
      const q = decodeURIComponent(r.request().postData() || ""), x = /air_rescue_service/.test(q);
      if (x) { calls.overpassX++; return o.xFails ? r.fulfill({ status: 504, body: "" }) : J(r, OSMX); }
      if (/"country"="US"/.test(q)) { calls.overpassP = (calls.overpassP || 0) + 1; return J(r, { elements: OSMX.elements.filter((e) => e.tags.country) }); }
      calls.overpass++; return overpassFails ? r.fulfill({ status: 504, body: "" }) : J(r, OSM);
    }
    if (/\/table\/v1\//.test(u)) { calls.osrm++; return o.osrmFails ? r.fulfill({ status: 504, body: "" }) : J(r, osrm(u)); }
    /* the Route tab's alternates (phase 3 P/A/C): two lines, the second slower round a bend */
    if (/\/route\/v1\/.*alternatives=3/.test(u)) { calls.alt = (calls.alt || 0) + 1; return o.altFails ? r.fulfill({ status: 504, body: "" }) : J(r, osrmAlts(u)); }
    if (/\/route\/v1\//.test(u)) { calls.route++; return o.osrmFails ? r.fulfill({ status: 504, body: "" }) : J(r, osrmRoute(u)); }
    if (/valhalla.*sources_to_targets/.test(u)) { calls.vhm++; return o.vhFails ? r.fulfill({ status: 504, body: "" }) : J(r, vhMatrix(u)); }
    if (/valhalla.*\/route\?/.test(u) && /exclude_locations/.test(decodeURIComponent(u))) { calls.vhx = (calls.vhx || 0) + 1; return o.vhFails ? r.fulfill({ status: 504, body: "" }) : J(r, vhRoute(u)); }
    if (/valhalla.*\/route\?/.test(u)) { calls.vhr++; return o.vhFails ? r.fulfill({ status: 504, body: "" }) : J(r, vhRoute(u)); }
    if (/valhalla/.test(u)) { calls.iso++; return J(r, iso(u)); }
    if (/query\.wikidata\.org/.test(u) && /wikibase%3Aaround|wikibase:around/.test(u)) { calls.wdh = (calls.wdh || 0) + 1; return o.wdFails ? r.fulfill({ status: 504, body: "" }) : J(r, WDH); }
    if (/query\.wikidata\.org/.test(u)) { calls.wd++; return J(r, WD); }
    /* print map tiles (off unless a check sets TILES): "half" fails OpenStreetMap's odd columns, the Esri street map stands in */
    if (TILES.mode && /tile\.openstreetmap\.org\/|World_Street_Map/.test(u)) {
      const osm = /openstreetmap/.test(u), x = osm ? +u.split("/").slice(-2)[0] : 0;
      if (osm) { TILES.osm++; TILES.now++; TILES.max = Math.max(TILES.max, TILES.now); } else TILES.esri++;
      return new Promise((res) => setTimeout(res, osm ? 150 : 0)).then(() => {
        if (osm) TILES.now--;
        return osm && TILES.mode === "half" && x % 2 ? r.fulfill({ status: 503, body: "" }) : r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: PNG1 });
      });
    }
    /* the sold version's print map: Esri's static street map squares (512 pixels) with the site's key */
    if (TILES.mode === "sold" && /static-map-tiles-api\.arcgis\.com\/.*\/arcgis\/streets\/static\/tile\//.test(u)) { TILES.st.push(u.split("/static/tile/")[1].split("?")[0]); return r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: PNG1 }); }
    if (/api\.open-meteo\.com\/v1\/forecast/.test(u)) { if (/hourly=visibility,wind_gusts_10m,cloud_cover_low/.test(u)) calls.meteo++; return J(r, meteo()); }
    return r.abort();
  });
  /* o.sold: the paid build (assets/osap-sold.js switched on, no hosts of its own), so road routing goes to OSAP's relay
     (/api/route/, netlify/edge-functions/osap-route.js). o.sold === "nokey" answers as the relay does with no routing key;
     otherwise Esri's answers are made here from the same drive times and turned into OSRM form by tools/esri_route.mjs */
  if (o.sold) {
    const src = (await readFile(join(root, "assets/osap-sold.js"), "utf8")).replace("window.OSAP_SOLD = false;", "window.OSAP_SOLD = true;");
    await ctx.route(/\/assets\/osap-sold\.js/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: src }));
    await ctx.route(/\/api\/om\//, (r) => J(r, meteo()));
    await ctx.route(/\/api\/route\//, (r) => {
      const u = new URL(r.request().url()), q = parseOsrm(u.pathname, u.search);
      calls.relay = (calls.relay || 0) + 1;
      if (q.err) return r.fulfill({ status: q.status, contentType: "application/json", body: JSON.stringify({ code: q.code || "InvalidUrl", message: q.err }) });
      if (o.sold === "nokey") return r.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ code: "NotSetUp", message: NOT_SET_UP }) });
      if (q.op === "table") {
        const row = { "1": {} }; q.pts.slice(1).forEach((p, i) => { row["1"][String(i + 1)] = [secsTo(p[0], p[1]) / 60, secsTo(p[0], p[1]) / 100]; });
        return J(r, esriToOsrmTable({ odCostMatrix: Object.assign({ costAttributeNames: ["TravelTime", "Kilometers"] }, row) }, q.pts.length));
      }
      const d = secsTo(q.pts[1][0], q.pts[1][1]), a0 = q.pts[0], b0 = q.pts[q.pts.length - 1];
      return J(r, esriToOsrmRoute({ routes: { features: [{ attributes: {}, geometry: { paths: [[a0, [(a0[0] + b0[0]) / 2, a0[1]], b0]] } }] },
        directions: [{ summary: { totalLength: d * 10, totalTime: d / 60 }, features: [
          { attributes: { length: 0, time: 0, text: "Start", maneuverType: "esriDMTDepart" } },
          { attributes: { length: d * 6, time: d / 120, text: "Turn left on Rama IV Road", maneuverType: "esriDMTTurnLeft" }, strings: [{ string: "Rama IV Road", stringType: "esriDSTStreetName" }] },
          { attributes: { length: d * 4, time: d / 120, text: "Turn right on Sukhumvit Road", maneuverType: "esriDMTTurnRight" }, strings: [{ string: "Sukhumvit Road", stringType: "esriDSTStreetName" }] },
          { attributes: { length: 0, time: 0, text: "Finish", maneuverType: "esriDMTStop" } }] }] }));
    });
  }
  await ctx.route(/\/data\/medfac\//, (r) => {
    calls.medfac++;
    const u = r.request().url();
    if (!o.medfac) return r.fulfill({ status: 404, body: "" });
    if (/index\.json/.test(u)) return J(r, mfIndex(o.medfac, o.medfacX));
    const xm = /\/x\/([a-z]{2})\.json/.exec(u);
    if (xm) { calls.medfacX = (calls.medfacX || 0) + 1; return (o.medfacX || []).includes(xm[1]) ? J(r, xm[1] === "th" ? MFX_TH : []) : r.fulfill({ status: 404, body: "" }); }
    if (/t\/12_100\.json/.test(u)) return J(r, MF_ROWS);
    return r.fulfill({ status: 404, body: "" });
  });
  /* what hospitals state on their own websites (data/hospitals/<cc>/web.json) and the official records (th/registry.json):
     none unless a check supplies them */
  await ctx.route(/\/data\/hospitals\//, (r) => o.web === "fail" ? r.fulfill({ status: 503, body: "" }) : o.web && /\/th\/web\.json/.test(r.request().url()) ? J(r, o.web) :
    o.gov && /\/th\/registry\.json/.test(r.request().url()) ? J(r, o.gov) : o.phones !== null && /\/th\/phones\.json/.test(r.request().url()) ? J(r, o.phones || PHONES) : r.fulfill({ status: 404, body: "" }));
  /* the split view setting (shared with Find LZ, Watch, NAI/TAI) starts on; these checks start from the full window */
  /* the checks below read every section and every map object, so they start unfolded with every object on; the flow case
     (o.flow) keeps the plan's own defaults: two sections open, clinics and landing sites off the map */
  await ctx.addInitScript((flow) => { try { localStorage.setItem("osap-home", "map"); if (localStorage.getItem("osap.split") === null) localStorage.setItem("osap.split", "0");
    if (!flow && localStorage.getItem("osap-medplan-open") === null) localStorage.setItem("osap-medplan-open", JSON.stringify({ conop: 1, pic: 1, val: 1, pst: 1, pstmore: 1, gh: 1, fac: 1, rt: 1, ems: 1, air: 1, oc: 1, thr: 1, wx: 1, unit: 1, src: 1 }));
    if (!flow && localStorage.getItem("osap-medplan-layers") === null) localStorage.setItem("osap-medplan-layers", "[\"oh\"]"); } catch (e) {} }, !!o.flow);
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" }); await p.waitForFunction(() => window.TSAP && window.TSAP.areaApi && document.getElementById("atk-tools"), null, { timeout: 60000 });
  await p.waitForTimeout(3000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(300);
  /* fixed "now" for the weather rows: 2026-09-30 12:00Z */
  await p.evaluate(() => { const T = Date.parse("2026-09-30T12:00:00Z"), R = Date.now; Date.now = () => T; window.__realNow = R; });
  await p.evaluate((S) => { window.ASAP_SOF = window.ASAP_SOF || {}; window.ASAP_SOF[window.TSAP.areaApi.cc || "th"] = Object.assign({ cc: "th", country: "Thailand" }, S); }, SOF);
  return { ctx, p, errors, calls };
}
const square = (c, d) => [[c[0] - d, c[1] - d], [c[0] - d, c[1] + d], [c[0] + d, c[1] + d], [c[0] + d, c[1] - d]];
async function areaMenu(p) {
  for (let i = 0; i < 2; i++) {
    await p.click('#atk-tools [data-atk="area"]'); await p.waitForTimeout(150);
    if (await p.evaluate(() => !document.getElementById("atk-pop").hidden)) break;
  }
  return p.textContent("#atk-pop");
}
/* the toolbar's Med plan button (it closes an open plan, so it is only pressed when the plan is shut) */
async function medBtn(p) {
  await p.evaluate(() => { const m = document.getElementById("atk-pop"); if (m && !m.hidden) document.querySelector('#atk-tools [data-atk="area"]').click(); });
  if (await p.evaluate(() => { const m = document.getElementById("medplan"); return !m || m.hidden; })) await p.click('#atk-tools [data-atk="plans"]').then(() => p.click('#atk-pop [data-pk="medplan"]'));
}
async function openPlan(p) {
  await medBtn(p);
  await p.waitForFunction(() => { const t = document.querySelector("#mp-fac table"), w = document.querySelector("#mp-wx table"); return t && w && /min/.test(document.getElementById("mp-fac").textContent); }, null, { timeout: 20000 });
}

// ---------- desktop ----------
{
  const { ctx, p, errors, calls } = await open({ viewport: { width: 1400, height: 900 } });
  await p.evaluate(() => { try { window.TSAP.areaApi.setArea(null); } catch (e) {} });
  ok(!/Medical plan/.test(await areaMenu(p)), "desktop: the Area menu no longer lists Medical plan");
  ok(await p.evaluate(() => { const b = document.querySelector('#atk-tools [data-atk="medplan"]'); return !!b && /Med plan/.test(b.textContent); }), "desktop: Med plan has its own toolbar button");
  await medBtn(p); await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.querySelector('#atk-tools [data-atk="medplan"]').getAttribute("aria-pressed") === "true"), "desktop: the Med plan button shows pressed while the plan is open");
  ok(await p.evaluate(() => { const m = document.getElementById("medplan"); return !!m && !m.hidden && /Planned from a point, no drawn area needed/.test(m.textContent); }), "desktop: Medical plan with no area opens straight away on the map centre, no shape needed");
  await p.waitForFunction(() => { const t = document.querySelector("#mp-fac table"), w = document.querySelector("#mp-wx table"); return t && w; }, null, { timeout: 20000 }).catch(() => {});
  await p.evaluate(() => { const b = document.querySelector('#medplan [data-mp="close"]'); if (b) b.click(); }); await p.waitForTimeout(150);
  await p.evaluate((P) => window.TSAP.areaApi.setArea(P), square(C0, 0.02));
  await p.waitForTimeout(1500); Object.keys(calls).forEach((k) => { if (k !== "wd") calls[k] = 0; }); /* the checks below count the requests of one fresh open (Wikidata is cached a week on the device) */
  await p.evaluate(() => { const m = document.getElementById("atk-pop"); if (!m.hidden) document.querySelector('#atk-tools [data-atk="area"]').click(); });
  ok(await p.evaluate(() => document.querySelector('#atk-tools [data-atk="medplan"]').getAttribute("aria-pressed") === "false"), "desktop: closing the plan releases the Med plan button");
  ok(!/Medical plan/.test(await areaMenu(p)), "desktop: still not in the Area menu once an area is drawn");
  /* phase 4: only a confirmed aircraft competes with the road. These checks confirm one at Test Air Rescue with the same legs
     the potential estimate counts (no call, approval or handoff time), so the air times below are the same either way. */
  await p.evaluate((A) => { const n = Date.now === window.__realNow ? Date.now() : window.__realNow(), a = window.OSAP_MEDAIR.makeAsset(Object.assign({}, A, { last_confirmed: new Date(n - 3600000).toISOString() }), new Date(n).toISOString());
    localStorage.setItem("osap-medair-th", JSON.stringify([a])); }, { provider: "Test Air Rescue", base_name: "Test Air Rescue", base_lat: 13.9, base_lon: 100.6, status: "CONFIRMED", valid_h: 48, call_min: 0, approval_min: 0, handoff_min: 0, ground_min: 10, launch_min: 15, cruise_kn: 120, night_capable: "yes", day_capable: "yes" });
  await openPlan(p);
  ok(await p.evaluate(() => !!window.OSAP_MEDPLAN && !document.getElementById("medplan").hidden), "desktop: the Med plan button opens the plan for the drawn area");
  ok(/Centered on the center of the area/.test(await p.textContent("#medplan")), "desktop: with no point of injury set, the plan is centred on the area's centre");
  await p.waitForFunction(() => document.querySelectorAll("#mp-rt h4").length === 3 && !/Working out the route/.test(document.getElementById("mp-rt").textContent), null, { timeout: 10000 });
  const fac = await p.textContent("#mp-fac");
  const order = (await p.$$eval("#mp-fac table", (t) => [...t[0].querySelectorAll("tbody tr td:nth-child(2) b")].map((x) => x.textContent)));
  ok(order.join("|") === "Trauma Test Hospital|Sourced Trauma Centre|Far North Hospital|Near Hospital|Distant Burn Centre", "desktop: hospitals ranked by capability, then drive time: " + order.join(", "));
  ok(await p.evaluate(() => { const r = [...document.querySelectorAll("#mp-fac tbody tr")]; return /Primary/.test(r.find((x) => /Far North Hospital/.test(x.textContent)).textContent) && /Tertiary/.test(r[0].textContent); }), "desktop: the hospital table marks each pick's role");
  ok(/Trauma Level I \(official designation, reported\)/.test(fac) && /Level 1 trauma centre \(test\)/.test(fac) && await p.evaluate(() => [...document.querySelectorAll("#mp-fac a")].some((a) => a.href === "https://example.org/trauma")), "desktop: a stated trauma level shows as stated, with its source link");
  ok(/No verified trauma designation/.test(fac) && !/Role [123] equivalent/.test(fac) && /Observed T5 basic emergency facility \(inferred\); could be T4 if 24\/7 emergency department, blood bank and X-ray or ultrasound are confirmed/.test(fac), "desktop: an observed T-class with what would raise it; no Role estimate");
  ok(/No verified trauma designation/.test(fac) && !/Role [123] equivalent/.test(fac), "desktop: hospitals with no stated trauma level read Trauma level not known, never a Role estimate");
  ok(!/(Basic|Medium|High) \(estimated\)/.test(fac) && !/Not known: no services listed/.test(fac), "desktop: no Low, Medium or High ratings");
  ok(/Listed services: emergency department, 300 beds/.test(fac), "desktop: the services listed for each hospital are shown");
  ok(await p.evaluate(() => { const rows = [...document.querySelectorAll("#mp-fac tr")]; const nr = rows.find((r) => /Near Hospital/.test(r.textContent)), tr = rows.find((r) => /Trauma Test Hospital/.test(r.textContent));
    return !!nr && /No verified trauma designation/.test(nr.textContent) && /Not picked for any casualty type: the needed capabilities are not documented by a credible source/.test(nr.textContent) && !!tr && !/Not picked for any/.test(tr.textContent); }), "desktop: a hospital with no credibly documented capability is marked not picked; picked ones are not");
  ok(await p.evaluate(() => [...document.querySelectorAll("#mp-fac .mptier")].every((t) => /Primary, Secondary and Tertiary are chosen per casualty type from capabilities documented by a credible source/.test(t.title) && /never worked out from what a hospital has/.test(t.title))), "desktop: each level label explains the ranking rule");
  ok(/24-hour emergency \(Test wiki\)/.test(fac), "desktop: an OSM hospital is matched to its sourced record");
  ok(/10 min/.test(fac) && /25 min/.test(fac), "desktop: drive times shown (10 min, 25 min)");
  // Save to folder (assets/osap-places.js): the plan's hospitals, injury point and routes as the analyst's own copies in a new folder
  await p.evaluate(() => document.querySelector('#medplan [data-mp="places"]').click()); await p.waitForTimeout(200);
  ok(await p.evaluate(() => { const d = document.getElementById("plcsv"); return !!d && !d.hidden && /Med plan/.test(d.querySelector("#plcsv-n").value) && d.querySelectorAll("[data-svi]").length >= 3; }), "desktop: Save to folder offers the plan's places and routes in a new folder named after the plan");
  await p.evaluate(() => document.querySelector('#plcsv [data-sv="save"]').click()); await p.waitForTimeout(200);
  const mpSaved = await p.evaluate(() => { const P = JSON.parse(localStorage.getItem("osap-atak-pts") || "[]").filter((x) => x.from && x.from.tool === "medplan"), R = JSON.parse(localStorage.getItem("osap-routes") || "[]").filter((x) => x.from && x.from.tool === "medplan"), st = window.OSAP_PLACES.state(), f = st.folders.find((x) => /^Med plan/.test(x.name));
    return { pts: P.length, rts: R.length, filed: !!f && P.concat(R).every((x) => st.of[(x.wps ? "rt:" : "pt:") + x.id] === f.id), hosp: P.some((x) => /Far North Hospital/.test(x.n) && x.sym === "ms:10042000001207020000"), poi: P.some((x) => /^POI/.test(x.n)), draft: P.concat(R).every((x) => /Automatic draft from open data/.test(x.note)) }; });
  ok(mpSaved.pts >= 2 && mpSaved.rts >= 1 && mpSaved.filed && mpSaved.hosp && mpSaved.poi && mpSaved.draft, "desktop: the plan is saved as points and routes in its folder, hospitals with the hospital symbol, each marked as an automatic draft " + JSON.stringify(mpSaved));
  ok(/Near Hospital \(โรงพยาบาลใกล้\)/.test(fac) && order.length === 5, "desktop: a hospital mapped twice in OSM is listed once, with its other name");
  const gh = await p.$$eval("#mp-fac table", (t) => [...t[0].querySelectorAll("tbody tr")].map((r) => (r.querySelector(".mpgh") || {}).textContent || ""));
  ok(gh[0] === "Beyond golden hour" && gh[1] === "Inside golden hour" && gh[2] === "Inside golden hour", "desktop: golden-hour badges from treat-and-load plus drive: " + gh.join(", "));
  ok(/Helipad on site/.test(fac) || /helipad on site/.test(fac), "desktop: a helipad next to a hospital counts");
  ok(/47P [A-Z]{2} \d{4} \d{4}/.test(fac), "desktop: facilities carry MGRS grids");
  ok(/name withheld/.test(fac) && !/Somchai/.test(await p.textContent("#medplan")) && !/777 8888/.test(await p.innerHTML("#medplan")), "desktop: a clinic named after a doctor is withheld, with its phone");
  ok(/Community Health Centre 7/.test(fac) && !/Smile Dental/.test(fac), "desktop: public clinic listed, dentist left out");
  ok(await p.evaluate(() => !!document.querySelector('#mp-fac a[href="tel:+6629990000"]')) && /Website/.test(fac) && /Address: North Road, Testburi/.test(fac), "desktop: hospital phone, website and address shown");
  ok(/listed in OpenStreetMap/.test(fac), "desktop: each published number says where it is listed");
  await p.waitForFunction(() => /Wikidata Q900001/.test(document.getElementById("mp-fac").textContent), null, { timeout: 8000 }).catch(() => {});
  const wdRow = await p.evaluate(() => [...document.querySelectorAll("#mp-fac tbody tr")].map((r) => r.textContent).find((t) => /Trauma Test Hospital/.test(t)) || "");
  ok(/\+66 2 777 1000 \(Wikidata Q900001, matched by location, \d+ m\)/.test(wdRow) && /Website \(Wikidata Q900001/.test(wdRow) && !/listed in OpenStreetMap/.test(wdRow) && !/000 0000/.test(await p.textContent("#mp-fac")), "desktop: a hospital OSM lists without contacts gets Wikidata's phone and website, each labelled: " + wdRow.slice(0, 200));
  await p.waitForFunction(() => /Call center: 1719/.test(document.getElementById("mp-fac").textContent), null, { timeout: 8000 }).catch(() => {});
  const phRow = await p.evaluate(() => [...document.querySelectorAll("#mp-fac tbody tr")].map((r) => r.innerHTML).find((t) => /Trauma Test Hospital/.test(t)) || "");
  ok(/Emergency: <a href="tel:027771669">02 777 1669<\/a> \(<a [^>]*href="https:\/\/trauma\.example\.org\/contact"[^>]*>the hospital's website<\/a>, read 2026-10-03\)/.test(phRow) && /Call center: <a href="tel:1719">1719<\/a>/.test(phRow),
    "phones: a hospital's emergency line and call centre from its own website, each with its page and date");
  ok(!/02 000 0001/.test(await p.textContent("#mp-fac")) && /\+66 2 123 4567/.test(await p.textContent("#mp-fac")), "phones: a number OpenStreetMap lists is kept; the stored list only fills gaps");
  ok(/OSAP stored list of hospitals' published phone numbers.*read 2026-10-03, numbers for 2 hospitals in the country/.test(await p.textContent("#mp-src")), "phones: the sources list names the stored phone list and its date");
  ok(/flight|kn/i.test(fac) && /at 120 kn/.test(fac), "desktop: flight time from the POI at the stated cruise speed");
  const rt = await p.textContent("#mp-rt");
  ok(/Primary: H3 Far North Hospital/.test(rt) && /Secondary: H2 Sourced Trauma Centre/.test(rt) && /Tertiary: H1 Trauma Test Hospital/.test(rt), "desktop: routes to the Primary, Secondary and Tertiary hospitals");
  const pst = await p.textContent("#mp-pst");
  ok(/Primarymajor trauma · \d+ min by (road|air)( · bypassed)?H3 Far North Hospital/.test(pst) && /Secondary(?: \+ [A-Z][a-z]+)*major trauma[^H]*H2 Sourced Trauma Centre/.test(pst) && /Tertiary(?: \+ [A-Z][a-z]+)*major trauma[^H]*H1 Trauma Test Hospital/.test(pst), "desktop: Primary, Secondary and Tertiary named at the top of the plan, each with a small role label");
  ok(await p.evaluate(() => !document.querySelector("#mp-pst table.mppst th") && [...document.querySelectorAll("#mp-pst table.mppst .mprole")].every((x) => x.getBoundingClientRect().height < 24)), "pick cards: the role is a small label, not a red block (owner 2026-10-04)");
  ok(/Primary for major trauma: Trauma Level IV \(official designation, reported\), \d+ min from injury by (road|air) \(inside golden hour\); documented: official trauma designation/.test(pst) && /Tertiary for major trauma: Trauma Level I \(/.test(pst), "desktop: each pick has a one-line reason: " + pst.slice(0, 200));
  const roles = await p.evaluate(() => [...document.querySelectorAll("#mp-pst table.mproles tbody tr")].map((r) => [...r.children].map((c) => c.textContent)));
  ok(roles.length === 4 && /^Major trauma/.test(roles[0][0]) && /Far North Hospital/.test(roles[0][1]) && /Sourced Trauma Centre/.test(roles[0][2]) && /Trauma Test Hospital/.test(roles[0][3])
    && /Severe head injury/.test(roles[1][0]) && /Distant Burn Centre/.test(roles[1][3]) && /Wider search: nothing within \d+ km has this documented/.test(roles[1][3]) && /Distant Burn Centre/.test(roles[2][3])
    && /Complex limb/.test(roles[3][0]) && /No hospital within \d+ km, nor any of the 1 documented hospitals farther out \(up to 1500 km\), has documented orthopedic/i.test(roles[3][3])
    && /Gap/.test(roles[3][3]) && /Reference only, not eligible: nearest with part documented, H\d+ Distant Burn Centre, [\d.]+ km \(plastic surgery and ICU documented; orthopedic surgery and vascular surgery not\)/i.test(roles[3][3]),
    "desktop: a role table per casualty type; with nothing near documented, the wider search finds the nearest documented hospital; a type no documented hospital covers is a gap that says so " + JSON.stringify(roles[3]));
  ok(await p.evaluate(() => { const r = [...document.querySelectorAll("#mp-fac tbody tr")].find((x) => /Distant Burn Centre/.test(x.textContent)); return !!r && /Beyond the \d+ km search: added as a hospital with documented capability/.test(r.textContent); }),
    "desktop: the hospital found by the wider search is listed and marked");
  ok(await p.evaluate(() => { const f = window.OSAP_MEDPLAN._roles().filter((x) => x.casualty_category === "cat.major_burn" && x.role === "tertiary")[0]; return f.state === "filled" && f.choice.met.join() === "spec.burn,cc.icu,surg.plastic"; }),
    "desktop: capabilities documented one by one on the hospital's own website count as credible; Wikipedia, the record's main source, does not");
  /* bypass by time to required care: with air evacuation on, Tertiary (Trauma Test) is inside the golden hour by air, so
     Primary and Secondary are both bypassed and kept as stabilisation options */
  const bt = await p.evaluate(() => { const R = window.OSAP_MEDPLAN._roles().filter((x) => x.casualty_category === "cat.major_trauma"), g = (k) => R.filter((x) => x.role === k)[0];
    return { p: [g("primary").stop, g("primary").stabilisation_option, (g("secondary").bypassed[0] || {}).reason, !!(g("secondary").bypassed[0] || {}).via_time], s: g("secondary").stop, t: [g("tertiary").stop, g("tertiary").via && g("tertiary").via.from] }; });
  ok(JSON.stringify(bt) === JSON.stringify({ p: [false, true, "direct_inside_golden_hour", true], s: false, t: [true, "secondary"] }) && /POI → Tertiary/.test(roles[0][0]) && /Bypass: go direct to Secondary/.test(roles[0][1]) && /Stabilization option/.test(roles[0][1]) && /Bypass: go direct to Tertiary/.test(roles[0][2]),
    "desktop: bypass by time to required care: direct to Tertiary by air inside the golden hour, Primary and Secondary kept as stabilisation options " + JSON.stringify(bt) + " " + roles[0].join(" | ").slice(0, 300));
  await p.fill('#mp-pst [data-mpf="dwell"]', "0"); await p.waitForTimeout(1100);
  ok(/its time there \(0 min\), transfer activation/.test(await p.textContent("#mp-pst")), "desktop: the time at a stop can be set, and the comparison uses it");
  await p.fill('#mp-pst [data-mpf="handoff"]', "2"); await p.waitForTimeout(1100);
  ok(/plus handoff \(2 min\)/.test(await p.textContent("#mp-pst")) && /Time to required care direct: to Trauma Test Hospital \d+ min \+ handoff 2 min = \d+ min; required care not confirmed available now\./.test(await p.textContent("#mp-pst")), "phase 2: handoff can be set, and the Tertiary shows its time to required care part by part, not confirmed now");
  await p.fill('#mp-pst [data-mpf="dwell"]', "30"); await p.waitForTimeout(1100);
  ok(!/Trauma Test Hospital/.test(roles[1][1] + roles[2][1] + roles[3][1]) && /Head trauma \(neurosurgery\):.*for information; the planned destination is the Severe head injury row/.test(await p.textContent("#mp-pst")), "desktop: OpenStreetMap-only neurosurgery never makes a severe head injury pick (shown for information only)");
  ok(/Phone: \+66 2 777 1000 \(Wikidata Q900001/.test(pst) && /Listed: /.test(pst) && await p.evaluate(() => document.querySelectorAll("#mp-pst [data-mp-assess]").length === 3 && document.querySelectorAll("#mp-pst [data-mp-go]").length === 3), "desktop: each pick shows its contacts, what is listed, and its own Assessment and Map buttons");
  ok(await p.evaluate(() => [...document.querySelectorAll("#mp-pst [data-mp-assess]")].every((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.right <= innerWidth; })), "desktop: the picks' Assessment buttons are on screen");
  // the role cards follow the theme: readable text on the card in light, grey and dark
  const contrast = await p.evaluate(() => {
    const lum = (c) => { const m = c.match(/[\d.]+/g).map(Number).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; };
    const out = {}, prev = document.documentElement.getAttribute("data-map");
    for (const t of ["light", "grey", "dark"]) {
      if (t === "light") document.documentElement.removeAttribute("data-map"); else document.documentElement.setAttribute("data-map", t);
      const td = document.querySelector("#mp-pst table.mppst td"), b = td.querySelector("b") || td;
      const a = lum(getComputedStyle(td).backgroundColor), c = lum(getComputedStyle(b).color);
      out[t] = Math.round((Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05) * 10) / 10;
    }
    if (prev) document.documentElement.setAttribute("data-map", prev); else document.documentElement.removeAttribute("data-map");
    return out;
  });
  ok(contrast.light >= 4.5 && contrast.grey >= 4.5 && contrast.dark >= 4.5, "role cards: the hospital name is readable on the card in light, grey and dark " + JSON.stringify(contrast));
  ok(await p.evaluate(() => ["PRI", "SEC", "TER"].every((t) => [...document.querySelectorAll(".mpicon")].some((m) => m.textContent === t))), "desktop: the three picks are marked on the map");
  /* owner 2026-10-04: the legend follows the plan, alternates are marked, and a stabilization stop is named when nothing near is in the golden hour */
  const lgd = await p.evaluate(() => { const l = document.querySelector('[data-lg="medplan"]'); return { t: l ? l.textContent : "", shown: !!l && !l.hidden, alt: document.querySelectorAll(".mpicon.alt").length }; });
  ok(lgd.shown && /Point of injury|Plan center/.test(lgd.t) && /PRI\s*Primary MTF/.test(lgd.t) && /SEC\s*Secondary MTF/.test(lgd.t) && /TER\s*Tertiary MTF/.test(lgd.t) && !/PRI SEC/.test(lgd.t) && /Route to Primary/.test(lgd.t) && (!lgd.alt || /Alternate MTF/.test(lgd.t)) && !/Other hospital/.test(lgd.t), "legend: the map legend explains the medical plan's own marks and lines " + JSON.stringify(lgd));
  const stb = await p.evaluate(() => { const r = window.OSAP_MEDPLAN._roles().filter((x) => x.casualty_category === "cat.complex_limb" && x.role === "stabilization")[0]; return r ? [r.state, !!r.choice, r.ref && r.ref.f.name] : null; });
  ok(JSON.stringify(stb) === JSON.stringify(["gap", false, "Far North Hospital"]) && /^Complex limb traumaNo planned destination/.test(roles[3][0]) && /No documented stabilization stop\. No planned destination, and no hospital inside the golden hour has an emergency department documented by a credible source\. Nearest, for reference only and not eligible: Far North Hospital, 20 min by road\./.test(roles[3][0]),
    "stabilization: an emergency department OpenStreetMap lists is never a stabilization stop; the plan says none is documented and names the nearest for reference only " + JSON.stringify(stb) + " " + roles[3][0]);
  ok(await p.evaluate(() => /Alternate MTFs, major trauma \(documented by a credible source\): ALT PRI/.test(document.querySelector("#mp-pst .mpalts").textContent) && [...document.querySelectorAll(".mpicon.alt")].every((m) => /^ALT (PRI|SEC|TER)$/.test(m.textContent))), "alternates: only documented alternates, listed per role and marked ALT on the map");
  ok(/Main roads: Rama IV Road \(5\.0 km\) → 3 Sukhumvit Road \(2\.5 km\)/.test(rt), "desktop: each route lists its main roads");
  /* owner 2026-10-29: "i need to be able to easily turn on/off the objects on the map": one chip per kind of object */
  const lyr = () => p.evaluate(() => ({ chips: [...document.querySelectorAll("#mp-layers [data-mp-lyr]")].map((b) => b.textContent + ":" + b.getAttribute("aria-pressed")),
    mk: [...document.querySelectorAll(".mpicon")].map((m) => m.textContent), paths: window.OSAP_MEDPLAN._shown().filter((g) => g === "rt").length, n: window.OSAP_MEDPLAN._shown().length,
    lg: (document.querySelector('[data-lg="medplan"]') || {}).textContent || "", hide: localStorage.getItem("osap-medplan-layers") }));
  const ly0 = await lyr();
  ok(["Point of injury:true", "Planned hospitals:true", "Routes:true", "Road reach:true"].every((c) => ly0.chips.includes(c)) && ly0.chips.includes("All off:null"), "layers: a chip for each kind of map object, all on to start " + JSON.stringify(ly0.chips));
  await p.click('#mp-layers [data-mp-lyr="mtf"]'); await p.waitForTimeout(150);
  const ly1 = await lyr();
  ok(!ly1.mk.some((t) => /^(PRI|SEC|TER)$/.test(t)) && ly1.mk.some((t) => /^(POI|S)$/.test(t)) && !/Primary MTF/.test(ly1.lg) && /"mtf"/.test(ly1.hide || "") && ly1.chips.includes("Planned hospitals:false"), "layers: Planned hospitals off takes the PRI/SEC/TER marks and their key off the map, kept on the device " + JSON.stringify(ly1));
  await p.click('#mp-layers [data-mp-lyr="rt"]'); await p.waitForTimeout(150);
  const ly2 = await lyr();
  ok(ly1.paths > 0 && !ly2.paths && !/Route to (Primary|Secondary)/.test(ly2.lg), "layers: Routes off takes the route lines off the map " + ly1.paths + " -> " + ly2.paths);
  ok(/Route to the Primary|Primary/.test(await p.textContent("#mp-pst")) && /min/.test(await p.textContent("#mp-rt")), "layers: hiding map objects leaves the plan's text untouched");
  await p.click('#mp-layers [data-mp-lyr="*off"]'); await p.waitForTimeout(150);
  const ly3 = await lyr();
  ok(!ly3.mk.length && !ly3.paths && ly3.chips.filter((c) => /:false$/.test(c)).length === ly3.chips.length - 2 && !ly3.n, "layers: All off clears the plan from the map " + JSON.stringify(ly3));
  ok(await p.evaluate(() => !document.querySelector('#medplan [data-mp-opt="gr"]').checked), "layers: the Road reach chip and the section 1 ground rings switch are the same setting");
  await p.click('#mp-layers [data-mp-lyr="*on"]'); await p.waitForTimeout(150);
  const ly4 = await lyr();
  ok(ly4.mk.length > ly0.mk.length && ly4.mk.filter((t) => !/^H\d+$/.test(t)).length === ly0.mk.length && ly4.hide === "[]", "layers: All on puts every object back " + ly4.mk.length + "/" + ly0.mk.length + " marks, " + ly4.paths + "/" + ly0.paths + " lines");
  await p.click('#mp-layers [data-mp-lyr="oh"]'); await p.waitForTimeout(150); /* back to the plan's hospitals only for the checks below */
  const ghs = await p.textContent("#mp-gh");
  ok(/60 minutes from injury/.test(ghs) && /10 minutes to treat and load/.test(ghs) && /green 30 minutes/.test(ghs) && /light blue ring/.test(ghs), "desktop: golden-hour section states its thresholds, the road reach and the air rings");
  const ems = await p.textContent("#mp-ems");
  ok(/1669: emergency medical services number in Thailand/.test(ems) && (await p.$$eval("#mp-ems li", (l) => l.map((x) => x.textContent))).includes("199") && !/Q12345/.test(ems) && /191: police/.test(ems) && ems.indexOf("1669") < ems.indexOf("191"), "desktop: local emergency numbers, ambulance first");
  ok(await p.evaluate(() => [...document.querySelectorAll("#mp-ems a")].some((a) => a.href === "https://www.wikidata.org/wiki/Q869#P2852")), "desktop: emergency numbers link to their Wikidata source");
  ok(/City Ambulance Station/.test(ems) && /111 2222/.test(ems), "desktop: ambulance stations near the POI with their published phone");
  const mev = await p.textContent("#mp-mev");
  ok(/Test Air Rescue/.test(mev) && /555 0100/.test(mev) && /to the POI at 120 kn/.test(mev), "desktop: air rescue base with phone and flight time to the POI");
  ok(/International SOS assistance center, Bangkok/.test(mev) && /\+66 2 206 7777/.test(mev) && /read 2026-10-01/.test(mev) && await p.evaluate(() => [...document.querySelectorAll("#mp-mev a")].some((a) => a.href === "https://www.internationalsos.com/assistance-centres")) && /International SOS assistance centers/.test(await p.textContent("#mp-src")), "desktop: the nearest International SOS assistance centres show with their published numbers and source");
  ok(/TRICARE Overseas, Pacific Area regional call center: \+65-6339-2676/.test(mev) && !/Eurasia-Africa/.test(mev) && await p.evaluate(() => [...document.querySelectorAll("#mp-mev a")].some((a) => /web\.archive\.org\/web\/20260423013428\/https:\/\/www\.tricare\.mil/.test(a.href))), "desktop: the TRICARE Overseas Pacific call centre shows in medevac, with its source");
  ok(/launch, fly in, 10 min on the ground, fly to H1/.test(mev) && /(Inside|Beyond) golden hour|golden-hour limit/.test(mev), "desktop: medevac call-to-hospital time against the golden hour");
  const air = await p.textContent("#mp-air");
  ok(/Riverside Pad/.test(air) && /Test Airfield/.test(air) && /VTXX/.test(air), "desktop: helipads and airfields listed with ICAO code");
  ok(await p.evaluate(() => document.querySelectorAll("#mp-air table")[0].querySelectorAll("tbody tr").length === 2), "desktop: disused helipad left out");
  const wx = await p.textContent("#mp-wx");
  ok(/2026-10-01/.test(wx) && /visibility below 1\.6 km/.test(wx) && /gusts to 35 kn/.test(wx) && /high heat-injury risk/.test(wx), "desktop: weather flags from the rules (visibility, gusts, heat)");
  ok(/low cloud cover up to 95%/.test(wx), "desktop: low cloud flag");
  ok(!/2026-09-29/.test(wx), "desktop: past days are not listed as forecast");
  ok(/24 mm of rain in the last 3 days/.test(wx) && /ground is probably wet/.test(wx), "desktop: ground state from the last 3 days of rain (24 mm: wet)");
  ok(calls.overpass === 1 && calls.overpassX === 1 && calls.osrm === 1 && calls.route === 3 && calls.meteo === 1 && calls.wd === 1 && calls.iso === 1 && calls.vhm === 0, "desktop: one request per source, three routes " + JSON.stringify(calls));
  /* phase 3: primary, alternate and contingency lines per hospital from the Route tab's API, with hazards along each */
  await p.waitForFunction(() => document.querySelectorAll("#mp-rt table.mppac").length >= 1 && !/Looking for alternate/.test(document.getElementById("mp-rt").textContent), null, { timeout: 30000 }).catch(() => {});
  const pac = await p.evaluate(() => ({ t: document.getElementById("mp-rt").textContent, n: document.querySelectorAll("#mp-rt table.mppac").length,
    rows: [...document.querySelectorAll("#mp-rt table.mppac")].map((t) => [...t.querySelectorAll("tbody th")].map((x) => x.textContent).join()),
    val: document.getElementById("mp-val").textContent, src: document.getElementById("mp-src").textContent, blue: (() => { let n = 0; window.__asapMap.eachLayer((l) => { if (l instanceof L.Polyline && !(l instanceof L.Polygon) && l.options.color === "#1d5fa8" && l.options.dashArray) n++; }); return n; })() }));
  ok(pac.n === 3 && pac.rows.every((r) => r === "P primary,A alternate") && /\(\+\d+ min\)/.test(pac.t) && /an order \(fastest first\), not a judgment/.test(pac.t) && /not a clearance/.test(pac.t), "phase 3: each routed hospital gets P and A lines with how much longer A is " + JSON.stringify(pac.rows));
  ok(calls.alt === 3 && pac.blue >= 3, "phase 3: one Route-tab request per hospital, alternates drawn in blue " + JSON.stringify({ alt: calls.alt, blue: pac.blue }));
  ok(/Alternate ground route: A \+\d+ min on the primary/.test(pac.val) && /no contingency line/.test(pac.val) && /Hazards along the primary route/.test(pac.val), "phase 3: validation names the alternate and checks hazards on the primary");
  ok(/Alternate routes and hazards along them/.test(pac.src) && /3 of 3 hospitals routed/.test(pac.src), "phase 3: the sources list the Route tab's lines and what was read");
  /* phase 5: the operational picture: the forecast at the pickup against review rules, heavy rain, air state and data age */
  const pic = await p.evaluate(() => ({ t: document.getElementById("mp-pic").textContent, flags: [...document.querySelectorAll("#mp-pic ul.mppic li b")].map((b) => b.textContent),
    ages: [...document.querySelectorAll("#mp-pic table.mpage tbody tr")].map((r) => r.textContent), val: document.getElementById("mp-val").textContent,
    order: [...document.querySelectorAll("#medplan h3")].map((h) => h.textContent).filter((t) => /^(Operational picture|Plan status)$/.test(t)).join("|") }));
  ok(pic.flags.includes("POINT OF INJURY (NO HLZ GRID) VISIBILITY FORECAST 0.8 KM, GUSTS 35 KN / AIR EVACUATION REVIEW REQUIRED") && pic.flags.includes("HEAVY RAIN FORECAST 25 MM 2026-10-01 / ROADS AND LANDING ZONES MAY FLOOD") &&
    !pic.flags.some((f) => /AIR MEDEVAC|CONFIRMED AIRCRAFT/.test(f)) && /Forecast at the pickup: POINT OF INJURY/.test(pic.val) && pic.order === "Operational picture|Plan status",
    "phase 5: the picture flags the forecast at the pickup and heavy rain (the confirmed aircraft clears the air flag), above the plan status " + JSON.stringify(pic.flags));
  ok(pic.ages.some((r) => /^Hospital dataset/.test(r) && /live read from OpenStreetMap/.test(r)) && pic.ages.some((r) => /^Weather forecast.*live.*Open-Meteo/.test(r)) && pic.ages.some((r) => /^Facility verification.*none.*no planner's check/.test(r)) &&
    /Data age: .*Facility verification not available/.test(pic.val) && /not when this device fetched it/.test(pic.t), "phase 5: each dataset with its own date and whether it is live or a saved copy " + JSON.stringify(pic.ages));
  /* phase 6: page 1, the medical CONOP, with casualty buttons that switch the pathway it shows */
  const cn = await p.evaluate(() => ({ t: document.getElementById("mp-conop").textContent, first: document.querySelector("#medplan .mpbox > #mp-conop") !== null && [...document.querySelectorAll("#medplan h3")][0].textContent }));
  ok(/^Medical plan: /i.test(cn.t) && /Status(GREEN|AMBER|RED)/.test(cn.t) && /Ground evac(AVAILABLE|NOT ROUTED)/.test(cn.t) && /Air MEDEVACCONFIRMED/.test(cn.t) && /Definitive care: Major trauma/.test(cn.t) && /Primary routeAVAILABLE/.test(cn.t) && /Critical gaps/.test(cn.t) && /Receiving hospital acceptance/.test(cn.t),
    "phase 6: the CONOP shows status, ground, air, definitive care, routes and critical gaps " + JSON.stringify(cn.t.slice(0, 400)));
  await p.click('#mp-conop [data-mp-cat="cat.severe_tbi"]');
  const cn2 = await p.evaluate(() => ({ t: document.getElementById("mp-conop").textContent, on: document.querySelector('#mp-conop [aria-pressed="true"]').textContent, kept: localStorage.getItem("osap-medcat") }));
  ok(/Definitive care: Severe head injury/.test(cn2.t) && cn2.on === "Head injury" && cn2.kept === '"cat.severe_tbi"', "phase 6: Head injury switches the CONOP to that pathway and is kept on this device " + JSON.stringify(cn2.t.slice(0, 300)));
  await p.click('#mp-conop [data-mp-cat="cat.major_trauma"]');
  /* head trauma (owner): where neurosurgery is, sourced, else the likely place labelled as an estimate */
  const hd = await p.evaluate(() => (document.querySelector("#mp-pst .mpneuro") || {}).textContent || "");
  ok(/^Head trauma \(neurosurgery\):/.test(hd) && /H\d+ Trauma Test Hospital, \d+ min from injury by (air|road)/.test(hd) && /neurosurgery stated by OpenStreetMap healthcare:speciality/.test(hd) && !/Not known/.test(hd), "head trauma: the nearest hospital that states neurosurgery is named with its time and source: " + hd.slice(0, 220));
  /* the nearest blood bank (owner) */
  await p.waitForFunction(() => /Test National Blood Centre/.test(document.getElementById("mp-fac").textContent), null, { timeout: 8000 }).catch(() => {});
  const bl = await p.evaluate(() => { const f = document.getElementById("mp-fac").textContent; return { f: f.slice(f.indexOf("Nearest blood bank"), f.indexOf("Nearest blood bank") + 400), mk: [...document.querySelectorAll(".mpicon.bl")].map((m) => m.textContent) }; });
  ok(/Test National Blood Centre\s*Blood bank/.test(bl.f) && /\+66 2 256 4300/.test(bl.f) && /Test Donation Room\s*Blood donation center/.test(bl.f) && /km/.test(bl.f) && bl.mk.includes("B1") && bl.mk.includes("B2"), "blood: the nearest blood banks are listed with contacts, distance and their own map marks " + JSON.stringify(bl).slice(0, 260));
  /* the nearest dive decompression chamber (owner) */
  const dc = await p.evaluate(() => { const f = document.getElementById("mp-fac").textContent, i = f.indexOf("Nearest dive decompression"); return { f: f.slice(i, i + 520), mk: [...document.querySelectorAll(".mpicon.dc")].map((m) => m.textContent) }; });
  ok(/Test Hyperbaric Centre/.test(dc.f) && /healthcare:speciality=hyperbaric_medicine/.test(dc.f) && /\+66 38 000 911/.test(dc.f) && /km/.test(dc.f) && /fly as low as safely possible/.test(dc.f) && dc.mk.includes("D1"), "chamber: the nearest decompression chamber is listed with its source, contacts, distance, a D mark and the low-altitude note " + JSON.stringify(dc).slice(0, 240));
  /* air times count the aircraft's flight from its base to the POI (owner) */
  await p.waitForFunction(() => /Aircraft base: Test Air Rescue/.test(document.getElementById("mp-gh").textContent), null, { timeout: 8000 }).catch(() => {});
  /* the base chosen here moves the potential estimate (planning only); the confirmed aircraft's own base is unchanged */
  const airMin = () => p.evaluate(() => { const m = /(\d+) min to fly to it/.exec(document.getElementById("mp-gh").textContent); return m ? +m[1] : /set to start at the point of injury/.test(document.getElementById("mp-gh").textContent) ? 0 : null; });
  const ab = await p.evaluate(() => ({ gh: document.getElementById("mp-gh").textContent, mev: document.getElementById("mp-mev").textContent, fac: document.getElementById("mp-fac").textContent }));
  const withBase = await airMin();
  ok(/Aircraft base: Test Air Rescue, [\d.]+ km from the POI, \d+ min to fly to it \(nearest air rescue base in OpenStreetMap\)/.test(ab.gh) && /Aircraft base used for every air time: Test Air Rescue/.test(ab.mev) && /from the call, with the aircraft's flight in/.test(ab.fac), "air times: the aircraft's base is named and its flight to the POI is counted " + ab.gh.slice(ab.gh.indexOf("Aircraft base"), ab.gh.indexOf("Aircraft base") + 120));
  await p.selectOption("#medplan [data-mp-base]", "poi");
  await p.waitForFunction(() => /set to start at the point of injury/.test(document.getElementById("mp-gh").textContent), null, { timeout: 8000 }).catch(() => {});
  const atPoi = await airMin();
  ok(withBase != null && atPoi != null && atPoi < withBase, "air times: starting the aircraft at the POI drops the flight in (" + withBase + " → " + atPoi + " min)");
  await p.selectOption("#medplan [data-mp-base]", "");
  await p.waitForFunction(() => /nearest air rescue base in OpenStreetMap/.test(document.getElementById("mp-gh").textContent), null, { timeout: 8000 }).catch(() => {});
  ok((await airMin()) === withBase, "air times: back to the nearest air rescue base");
  /* owner 2026-10-29: "i want to decide which hospital i go to": the planner's choice carries the plan; the computed pick stays */
  const selOpts = await p.evaluate(() => [...document.querySelectorAll('#mp-pst [data-mp-sel="primary"] option')].map((o) => [o.value, o.textContent]));
  const nearId = (selOpts.find((o) => /Near Hospital/.test(o[1])) || [])[0];
  ok(/^Computed: H3 Far North Hospital$/.test(selOpts[0][1]) && selOpts[0][0] === "" && nearId && /not documented: emergency department/.test(selOpts.find((o) => o[0] === nearId)[1]), "choice: each role offers the computed pick first, then every hospital saying what is not documented " + JSON.stringify(selOpts.slice(0, 4)));
  await p.selectOption('#mp-pst [data-mp-sel="primary"]', nearId);
  await p.waitForFunction(() => !!document.querySelector("#mp-pst .mpmine"), null, { timeout: 8000 }).catch(() => {});
  const mine = await p.evaluate(() => { const r = window.OSAP_MEDPLAN._roles().find((x) => x.casualty_category === "cat.major_trauma" && x.role === "primary"), card = [...document.querySelectorAll("#mp-pst tr[data-mp-role]")].find((t) => /Your choice/.test(t.textContent));
    return { chose: r.choice.f.name, comp: r.computed && r.computed.f.name, by: r.analyst && r.analyst.decided_by, nd: r.analyst && r.analyst.not_documented, card: card ? card.textContent : "", saved: JSON.stringify(window.OSAP_MEDPLAN._fields().mtfsel || null),
      mk: [...document.querySelectorAll(".mpicon")].map((m) => m.textContent), rt: document.getElementById("mp-rt").textContent }; });
  ok(mine.chose === "Near Hospital" && mine.comp === "Far North Hospital" && mine.by === "planner on this device" && /"primary":\{"id":"[^"]+","name":"Near Hospital","at":"20/.test(mine.saved) && /"computed":\{"id":"[^"]+","name":"Far North Hospital"\}/.test(mine.saved),
    "choice: the planner's Primary is recorded as an analyst decision, with the computed pick kept beside it " + JSON.stringify({ chose: mine.chose, comp: mine.comp, saved: mine.saved }));
  ok(/Your choice/.test(mine.card) && /your choice \(analyst decision, /.test(mine.card) && /computed recommendation: Far North Hospital/.test(mine.card) && /Not documented by a credible source for Primary: emergency department/.test(mine.card) && mine.nd.includes("ed.basic"),
    "choice: the card says it is your choice, names what no credible source documents, and keeps the computed recommendation with its evidence " + mine.card.slice(0, 600));
  ok(mine.mk.includes("PRI") && /Near Hospital/.test(mine.rt), "choice: your Primary carries the map mark and the route");
  await p.fill('#mp-pst [data-mp-selwhy="primary"]', "Unit SOP: closest ER"); await p.press('#mp-pst [data-mp-selwhy="primary"]', "Tab"); await p.waitForTimeout(300);
  const rec = await p.evaluate(() => { const v = document.getElementById("mp-val").textContent; return { why: (window.OSAP_MEDPLAN._fields().mtfsel || {}).primary, val: v.slice(v.indexOf("Your Primary"), v.indexOf("Your Primary") + 200), card: document.getElementById("mp-pst").textContent }; });
  ok(rec.why && rec.why.reason === "Unit SOP: closest ER" && /analyst decision, [^)]*: Unit SOP: closest ER\)/.test(rec.card) && /Your Primary \(analyst decision\):? ?Near Hospital: not documented by a credible source: emergency department; computed pick: Far North Hospital\./.test(rec.val),
    "choice: the reason is kept, and Plan status flags the undocumented choice beside the computed pick " + JSON.stringify({ val: rec.val }));
  await p.click('#medplan [data-mp="print"]'); await p.waitForFunction(() => /Your choice/.test((document.getElementById("brief") || {}).textContent || ""), null, { timeout: 15000 }).catch(() => {});
  const prt = await p.evaluate(() => { const b = document.getElementById("brief"); return { t: b.textContent, sel: !!b.querySelector("select[data-mp-sel]") }; });
  ok(/Your choice/.test(prt.t) && /computed recommendation: Far North Hospital/.test(prt.t) && /Unit SOP: closest ER/.test(prt.t), "choice: the printed plan shows your choice, the reason and the computed recommendation " + JSON.stringify({ sel: prt.sel }));
  await p.click("#mpd-close"); await p.waitForTimeout(300);
  await p.selectOption('#mp-pst [data-mp-sel="primary"]', "");
  await p.waitForFunction(() => !document.querySelector("#mp-pst .mpmine"), null, { timeout: 8000 }).catch(() => {});
  ok(/Primary(?: \+ [A-Z][a-z]+)*major trauma[^H]*H3 Far North Hospital/.test(await p.textContent("#mp-pst")) && !(await p.$("#mp-pst .mpmine")), "choice: back to Computed restores the rule's pick " + (await p.textContent("#mp-pst")).slice(0, 400));
  /* turning a hospital off: it leaves the picks and the map, the next one is picked, and the choice is kept */
  const offId = await p.evaluate(() => { const r = [...document.querySelectorAll("#mp-fac tbody tr")].find((x) => /Sourced Trauma Centre/.test(x.textContent)); return r && r.querySelector("[data-mp-off]").getAttribute("data-mp-off"); });
  const mk0 = await p.evaluate(() => document.querySelectorAll(".mpicon").length);
  await p.click(`#mp-fac [data-mp-off="${offId}"]`);
  await p.waitForFunction(() => /Secondary(?: \+ [A-Z][a-z]+)*major trauma[^H]*H\d+ Trauma Test Hospital/.test(document.getElementById("mp-pst").textContent), null, { timeout: 8000 }).catch(() => {});
  const offd = await p.evaluate((id) => ({ pst: document.getElementById("mp-pst").textContent, row: [...document.querySelectorAll("#mp-fac tbody tr")].find((x) => x.querySelector(`[data-mp-off="${id}"]`)).className,
    mk: document.querySelectorAll(".mpicon").length, saved: localStorage.getItem("osap-medplan-off-th"), note: /1 hospital is turned off/.test(document.getElementById("mp-fac").textContent) }), offId);
  ok(!/Sourced Trauma Centre/.test(offd.pst) && /Secondary(?: \+ [A-Z][a-z]+)*major trauma[^H]*H\d+ Trauma Test Hospital/.test(offd.pst) && offd.row === "mpoff" && offd.note && offd.mk === mk0 - 1 && JSON.parse(offd.saved || "[]").includes(offId), "desktop: unticking a hospital drops it from the picks (the next one is picked), greys its row and is kept on the device " + JSON.stringify(Object.assign({}, offd, { mk0, pst: offd.pst.slice(0, 900) })));
  await p.click('#medplan [data-mp="allon"]');
  await p.waitForFunction(() => /Primary(?: \+ [A-Z][a-z]+)*major trauma[^H]*H3 Far North Hospital/.test(document.getElementById("mp-pst").textContent), null, { timeout: 8000 }).catch(() => {});
  ok(/Primary(?: \+ [A-Z][a-z]+)*major trauma[^H]*H3 Far North Hospital/.test(await p.textContent("#mp-pst")) && !(await p.$("#mp-fac tr.mpoff")), "desktop: Turn all back on restores the picks");
  await p.click('#mp-pst tr:not([data-mp-role=Stabilization]) [data-mp-offbtn]');
  await p.waitForFunction(() => !/Primary(?: \+ [A-Z][a-z]+)*major trauma[^H]*H\d+ Far North/.test(document.getElementById("mp-pst").textContent), null, { timeout: 8000 }).catch(() => {});
  ok(/Primary(?: \+ [A-Z][a-z]+)*major trauma[^H]*H\d+ Sourced Trauma Centre/.test(await p.textContent("#mp-pst")) && !!(await p.$("#mp-fac tr.mpoff")), "desktop: Turn off on a pick drops it and picks the next " + (await p.textContent("#mp-pst")).slice(0, 600));
  /* owner 2026-10-02: with every documented hospital off, nothing is picked, and an undocumented hospital is never put in */
  /* the third off makes the wider search's hospital (documented 24-hour emergency, CT and ICU, beyond the radius) the Primary */
  for (let i = 0; i < 2; i++) { await p.click('#mp-pst tr:not([data-mp-role=Stabilization]) [data-mp-offbtn]'); await p.waitForTimeout(400); }
  await p.waitForFunction(() => /Primary(?: \+ [A-Z][a-z]+)*major trauma[^H]*H\d+ Distant Burn Centre/.test(document.getElementById("mp-pst").textContent), null, { timeout: 8000 }).catch(() => {});
  ok(/Primary(?: \+ [A-Z][a-z]+)*major trauma[^H]*H\d+ Distant Burn Centre/.test(await p.textContent("#mp-pst")) && /found by the wider search \(nothing nearer has it documented\)/.test(await p.textContent("#mp-pst")), "desktop: with every documented hospital near turned off, the nearest documented one farther out is the Primary, and says why");
  await p.click('#mp-pst tr:not([data-mp-role=Stabilization]) [data-mp-offbtn]'); await p.waitForTimeout(400);
  await p.waitForFunction(() => /No Primary, Secondary or Tertiary/.test(document.getElementById("mp-pst").textContent), null, { timeout: 8000 }).catch(() => {});
  const none = await p.textContent("#mp-pst .mpwarn");
  ok(/No Primary, Secondary or Tertiary for major trauma: no hospital within \d+ km, nor OSAP's documented hospitals farther out \(up to 1500 km\), has the needed capabilities documented by a credible source \(or the ones that do are turned off\)/.test(none) && /reference only and are not eligible/.test(none) && !/Near Hospital/.test(none)
    && (await p.evaluate(() => window.OSAP_MEDPLAN._picks().filter((x) => x.role !== "Stabilization").length)) === 0, "desktop: with no documented hospital, the plan says so plainly and picks none, never an undocumented one: " + none.slice(0, 160));
  await p.click('#medplan [data-mp="allon"]');
  await p.waitForFunction(() => /Primary(?: \+ [A-Z][a-z]+)*major trauma[^H]*H3 Far North Hospital/.test(document.getElementById("mp-pst").textContent), null, { timeout: 8000 }).catch(() => {});
  ok(/no stored copy|not read: HTTP 404/.test(await p.textContent("#mp-src")), "desktop: with no stored copy, the plan says so and asks OpenStreetMap live");
  const mks = await p.evaluate(() => [...document.querySelectorAll(".mpicon")].map((m) => m.textContent));
  ok(mks.length === 15 && !mks.some((t) => /^H\d/.test(t)) && ["PRI", "SEC", "TER"].every((t) => mks.includes(t)), "desktop: numbered marks on the map (centre, only the plan's hospitals, 2 clinics, ambulance station, 2 helipads, airfield, air rescue base, 2 blood services, 1 chamber) " + mks.join(","));
  const lines = () => p.evaluate(() => { let r = 0, g = 0, a = 0; window.__asapMap.eachLayer((l) => { if (l instanceof L.Polygon) { if (/#1e7a3a|#c77700/.test(l.options.color)) g++; } else if (l instanceof L.Polyline && /#D7141A|#222|#6a3d9a/.test(l.options.color)) r++; else if (l instanceof L.Circle && /#6fa8dc|#1d5fa8/.test(l.options.color)) a++; }); return { r, g, a }; });
  const ln = await lines();
  ok(ln.r === 3 && ln.g === 2 && ln.a === 2, "desktop: three routes, two road-reach outlines and two air rings drawn on the map " + JSON.stringify(ln));
  await p.uncheck('#mp-gh [data-mp-opt="ar"]'); await p.waitForTimeout(200);
  const ln2 = await lines();
  await p.uncheck('#mp-gh [data-mp-opt="gr"]'); await p.waitForTimeout(200);
  const ln3 = await lines();
  ok(ln2.a === 0 && ln2.g === 2 && ln3.g === 0 && ln3.r === 3, "desktop: air and ground rings switch off separately " + JSON.stringify([ln2, ln3]));
  await p.check('#mp-gh [data-mp-opt="ar"]'); await p.check('#mp-gh [data-mp-opt="gr"]'); await p.waitForTimeout(200);
  ok(JSON.stringify(await lines()) === JSON.stringify(ln), "desktop: and back on");
  await p.uncheck('#mp-gh [data-mp-opt="air"]'); await p.waitForTimeout(300);
  ok(/by road/.test(await p.textContent("#mp-pst")) && !/by air/.test(await p.textContent("#mp-pst")), "desktop: with air evacuation off, the picks use road time only");
  /* by road, Tertiary (80 min with treat-and-load) is beyond the golden hour, so Secondary (50 min) becomes a planned stop */
  const road = await p.evaluate(() => [...document.querySelectorAll("#mp-pst table.mproles tbody tr")][0].textContent);
  ok(/POI → Secondary → Tertiary/.test(road) && /Reached via Secondary in about .*beyond the golden hour/.test(road), "desktop: by road, Tertiary beyond the golden hour, so Secondary is a planned stop " + road.slice(0, 260));
  /* Primary is the quickest hospital that gives a meaningful, credibly documented increase in care, never just the closest:
     with Far North three hours away, Near Hospital (25 min, OpenStreetMap and wiki only) is passed over with its reason */
  const far = await p.evaluate(() => {
    const M = window.OSAP_MEDPLAN, f = M._picks()[0].f, s0 = f.s; f.s = 3 * 3600;
    const r = M._roles().filter((x) => x.casualty_category === "cat.major_trauma" && x.role === "primary")[0], out = { pick: r.choice && r.choice.f.name, by: r.bypassed.map((b) => b.f.name + ":" + b.reason) };
    f.s = s0; return out;
  });
  ok(far.pick === "Sourced Trauma Centre" && far.by.includes("Near Hospital:receiving_capability_unconfirmed"), "desktop: the closest hospital is not Primary without documented capability; it is listed as bypassed with the reason " + JSON.stringify(far));
  await p.check('#mp-gh [data-mp-opt="air"]'); await p.waitForTimeout(300);
  /* side panel: the plan moves to the side and the map beside it stays usable */
  await p.click('#medplan [data-mp="dock"]'); await p.waitForTimeout(200);
  const dk = await p.evaluate(() => {
    const el = document.getElementById("medplan"), r = el.querySelector(".mpbox").getBoundingClientRect(), hit = document.elementFromPoint(40, Math.round(innerHeight / 2));
    return { dock: el.classList.contains("dock"), left: Math.round(r.left), w: Math.round(r.width), vw: innerWidth, map: !!(hit && hit.closest(".leaflet-container")), btn: el.querySelector('[data-mp="dock"]').textContent, modal: el.getAttribute("aria-modal"), kept: localStorage.getItem("osap.split") };
  });
  ok(dk.dock && dk.left > dk.vw / 2 - 2 && dk.map && dk.btn === "Full window" && dk.modal === "false" && dk.kept === "1", "desktop: Side panel moves the plan right and leaves the map usable " + JSON.stringify(dk));
  /* the side panel is a sheet: Map folds it to a bar in the top middle of the map with the plan status, so the whole map shows; Half and Full pull it back */
  await p.click('#medplan .osheet-h [data-osheet-go="min"]'); await p.waitForTimeout(250);
  const fold = await p.evaluate(() => {
    const el = document.getElementById("medplan"), h = el.querySelector(".osheet-h"), r = h.getBoundingClientRect(), bx = el.querySelector(".mpbox"), mr = window.__asapMap.getContainer().getBoundingClientRect(), hit = document.elementFromPoint(Math.round(mr.right - 30), Math.round(mr.top + mr.height * 0.7));
    return { stop: el.getAttribute("data-osheet"), hTop: Math.round(r.top), hH: Math.round(r.height), left: Math.round(r.left), mid: Math.round((r.left + r.right) / 2 - (mr.left + mr.right) / 2), vw: innerWidth, box: getComputedStyle(bx).display, map: !!(hit && hit.closest(".leaflet-container")), t: h.textContent, pad: window.OSAP_SPLIT.clear().br[0] };
  });
  ok(fold.stop === "min" && fold.box === "none" && fold.hH < 80 && Math.abs(fold.mid) < 4 && fold.map && fold.pad === 0 && /Medical plan/.test(fold.t) && /(GREEN|AMBER|RED)|Building/.test(fold.t), "desktop: Map folds the side panel to its bar with the plan status, the map under it usable " + JSON.stringify(fold));
  await p.click('#medplan .osheet-h [data-osheet-go="half"]'); await p.waitForTimeout(250);
  const half = await p.evaluate(() => { const r = document.querySelector("#medplan").getBoundingClientRect(), m = window.__asapMap.getContainer().getBoundingClientRect(); return { h: Math.round(r.height), mh: Math.round(innerHeight - m.top), box: getComputedStyle(document.querySelector("#medplan .mpbox")).display }; });
  ok(half.box !== "none" && Math.abs(half.h - half.mh / 2) < 30, "desktop: Half shows the plan over the top half " + JSON.stringify(half));
  await p.click('#medplan .osheet-h [data-osheet-go="full"]'); await p.waitForTimeout(250);
  ok(await p.evaluate(() => { const r = document.querySelector("#medplan .mpbox").getBoundingClientRect(); return r.bottom >= innerHeight - 2 && r.left > innerWidth / 2 - 2; }), "desktop: Full shows the whole side panel again");
  await p.click('#mp-fac tr:has-text("Far North Hospital") [data-mp-go]'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !document.getElementById("medplan").hidden && !!document.querySelector(".mpicon")), "desktop: Map on a hospital keeps the side panel open with the plan on the map");
  await p.click('#medplan [data-mp="dock"]'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !document.getElementById("medplan").classList.contains("dock") && document.querySelector('#medplan [data-mp="dock"]').textContent === "Side panel" && localStorage.getItem("osap.split") === "0"), "desktop: Full window puts it back (one split view setting)");
  ok(await p.evaluate(() => /Automatic draft/.test(document.querySelector("#medplan .mphead").textContent) && !/AI generated/.test(document.getElementById("medplan").textContent)), "desktop: labelled Automatic draft, no AI tag");
  ok(/published numbers of institutions/.test(await p.textContent("#medplan")), "desktop: the plan says how phone numbers are sourced");
  await p.waitForFunction(() => /^[0-9a-f]{64}$/.test((document.getElementById("mp-fp") || {}).textContent || ""), null, { timeout: 5000 }).catch(() => {});
  ok(/^[0-9a-f]{64}$/.test(await p.textContent("#mp-fp")), "desktop: plan fingerprint is a SHA-256");
  // cruise speed changes flight times without new requests
  await p.fill('#mp-mev [data-mpf="rwkn"]', "240");
  await p.waitForFunction(() => /to the POI at 240 kn/.test(document.getElementById("mp-mev").textContent), null, { timeout: 5000 }).catch(() => {});
  ok(/to the POI at 240 kn/.test(await p.textContent("#mp-mev")) && calls.overpass === 1, "desktop: a new cruise speed recomputes flight times on the device");
  // out of country
  await p.check('#mp-oc [data-mp-oc]');
  await p.waitForFunction(() => /D1/.test(document.getElementById("mp-oc").textContent) && /Road route to P1/.test(document.getElementById("mp-oc").textContent), null, { timeout: 15000 });
  const oc = await p.textContent("#mp-oc");
  ok(/Test International/.test(oc) && /VTTT \/ TTT/.test(oc) && /30 min/.test(oc), "out of country: departure airport with drive time");
  ok(/International SOS assistance center, (Bangkok|Kuala Lumpur|Singapore)/.test(oc), "out of country: International SOS assistance centres listed with the emergency contacts");
  ok(/Receiving hospitals in nearby countries/.test(oc) && await p.evaluate(() => document.querySelectorAll("#mp-oc tbody tr").length >= 2), "out of country: sourced hospitals in nearby countries");
  ok(/at 250 kn \+ 15 min launch/.test(oc), "out of country: flight times state the speed and launch time");
  ok(/U\.S\. Embassy Bangkok/.test(oc) && /205 4000/.test(oc) && /1-888-407-4747/.test(oc) && /\+1 202-501-4444/.test(oc) && /travel\.state\.gov/.test(oc), "out of country: embassy address and phone, State Department emergency numbers with source");
  ok(await p.evaluate(() => [...document.querySelectorAll(".mpicon")].some((m) => m.textContent === "P1")), "out of country: the airport is marked on the map");
  /* strategic evacuation out of Asia-Pacific: east through Hawaii to a west-coast Level I, or west to Germany */
  const se = await p.evaluate(() => [...document.querySelectorAll("#mp-oc table.mpse tbody tr")].map((r) => r.textContent));
  ok(se.length === 2 && /^West\s*Suggested/.test(se[0]) && /Singapore General Hospital.*Landstuhl Regional Medical Center.*Level II trauma center, ACS verified/.test(se[0]) &&
    /^East/.test(se[1]) && /U\.S\. Naval Hospital Okinawa.*Tripler Army Medical Center.*UC San Diego Health, Hillcrest.*Level I trauma center/.test(se[1]), "out of country: two strategic chains, shorter first, each stop with its level and source: " + se.map((x) => x.slice(0, 90)).join(" | "));
  ok(/at 450 kn with 2 h on the ground/.test(oc) && /\d+ h \d{2} min/.test(se[0]), "out of country: chain times are labelled estimates at the stated speed");
  ok(await p.evaluate(() => ["HAW", "DEU", "SGP", "JPN", "USA"].every((t) => [...document.querySelectorAll(".mpicon")].some((m) => m.textContent === t))), "out of country: every chain stop is marked on the map");
  await p.click('#medplan [data-mp="dock"]'); await p.click('#mp-oc [data-mp="strat"]'); await p.waitForTimeout(400);
  ok(await p.evaluate(() => window.__asapMap.getZoom() <= 4 && !document.getElementById("medplan").hidden), "out of country: Show on the map zooms out to the whole chain, beside the side panel");
  await p.click('#medplan [data-mp="dock"]');
  await p.click('#medplan [data-mp="dock"]'); await p.click('#mp-gh [data-mp="airfit"]'); await p.waitForTimeout(400);
  ok(await p.evaluate(() => { const m = window.__asapMap, rings = []; m.eachLayer((l) => { if (l.getRadius && l.options && l.options.fill === false) rings.push(l); }); const b = m.getBounds(); return rings.length >= 1 && rings.every((r) => b.contains(r.getBounds().pad(-0.01))) && !document.getElementById("medplan").hidden; }), "air map: Show the air rings on the map fits the whole of both rings, beside the side panel");
  await p.click('#medplan [data-mp="dock"]');
  await p.fill('#mp-oc [data-mpf="sjkn"]', "300");
  await p.waitForFunction(() => /at 300 kn with 2 h/.test(document.getElementById("mp-oc").textContent), null, { timeout: 5000 }).catch(() => {});
  ok(/at 300 kn with 2 h/.test(await p.textContent("#mp-oc")), "out of country: a new strategic cruise speed recomputes the chains");
  await p.fill('#mp-oc [data-mpf="sjkn"]', "450"); await p.waitForTimeout(1200);
  // point of injury picked on the map
  await p.click('#medplan [data-mp="pick"]');
  ok(await p.evaluate(() => document.getElementById("medplan").hidden && !!document.getElementById("mp-pickbar")), "POI: Pick on map hides the plan and asks for a tap");
  const box = await p.evaluate(() => { const r = window.__asapMap.getContainer().getBoundingClientRect(); return { x: r.left + r.width / 2 + 40, y: r.top + r.height / 2 + 30 }; });
  await p.mouse.click(box.x, box.y);
  await p.waitForFunction(() => !document.getElementById("medplan").hidden && /Centered on the anticipated point of injury/.test(document.getElementById("medplan").textContent), null, { timeout: 5000 });
  ok(/^\d{2}[A-Z] [A-Z]{2} \d{4} \d{4}$/.test(await p.inputValue("#mpf-poi")), "POI: the tapped point fills the POI grid: " + await p.inputValue("#mpf-poi"));
  await p.waitForFunction(() => document.querySelector("#mp-fac table"), null, { timeout: 10000 });
  ok(calls.overpass === 2 && calls.osrm >= 3 && await p.evaluate(() => [...document.querySelectorAll(".mpicon")].some((m) => m.textContent === "POI")), "POI: everything is looked up again from the POI and it is marked on the map");
  // a typed POI
  await p.fill("#mpf-poi", "13.7600, 100.5100"); await p.click('#medplan [data-mp="setpoi"]');
  await p.waitForFunction(() => /13\.76000, 100\.51000/.test(document.getElementById("medplan").textContent), null, { timeout: 5000 });
  ok(true, "POI: a typed lat, lon becomes the POI");
  await p.fill("#mpf-poi", "nowhere"); await p.click('#medplan [data-mp="setpoi"]');
  ok(/Not a grid/.test(await p.textContent("#medplan .mppoi")), "POI: a typed non-grid says so");
  await p.waitForFunction(() => document.querySelector("#mp-air table"), null, { timeout: 10000 });
  // Use as HLZ fills the field and it is kept on the device
  await p.click('#mp-air [data-mp-set="hlz"]');
  const hlz = await p.inputValue("#mpf-hlz1");
  ok(/^\d{2}[A-Z] [A-Z]{2} \d{4} \d{4}/.test(hlz), "desktop: Use as HLZ fills the HLZ with the grid: " + hlz);
  await p.fill("#mpf-unit", "Test element"); await p.fill("#mpf-ccp1", "13.7400, 100.4900"); await p.fill("#mpf-medevac1", "Test Air Rescue, +66 2 555 0100"); await p.waitForTimeout(900);
  const kept = await p.evaluate(() => window.OSAP_MEDPLAN._fields());
  ok(kept && kept.unit === "Test element" && kept.hlz1 === hlz && kept.oc === 1, "desktop: fields kept on this device");
  await p.waitForFunction(() => /PRIMARY HLZ|Forecast at the pickup: No review rule met at the primary HLZ/.test(document.getElementById("mp-pic").textContent + document.getElementById("mp-val").textContent), null, { timeout: 10000 }).catch(() => {});
  const hpic = await p.evaluate(() => ({ t: document.getElementById("mp-pic").textContent, v: document.getElementById("mp-val").textContent }));
  ok(/PRIMARY HLZ VISIBILITY FORECAST 0\.8 KM, GUSTS 35 KN \/ AIR EVACUATION REVIEW REQUIRED/.test(hpic.t) && !/NO HLZ GRID/.test(hpic.t) && calls.meteo >= 1, "phase 5: with an HLZ grid the forecast flag is for the primary HLZ (meteo calls " + calls.meteo + ")");

  /* phase 3: the CCP and HLZ with grids are map objects; the validation says so */
  const sites = await p.evaluate(() => ({ mk: [...document.querySelectorAll(".mpicon.cp")].map((m) => m.textContent).sort().join(), val: document.getElementById("mp-val").textContent }));
  ok(sites.mk === "CCP,HLZ" && /Casualty collection point \(CCP\): 13\.7400, 100\.4900/.test(sites.val) && /Ambulance exchange point \(AXP\): Not set/.test(sites.val), "phase 3: CCP and HLZ drawn on the map from their grids, AXP checked " + JSON.stringify(sites.mk));
  await p.selectOption('#mp-sites [data-mp-sst="ccp1"]', "unusable"); await p.fill('#mp-sites [data-mpf="ccp1_note"]', "bridge out"); await p.waitForTimeout(900);
  const st = await p.evaluate(() => ({ t: document.getElementById("mp-sites").textContent, rows: document.querySelectorAll("#mp-sites tbody tr").length, val: document.getElementById("mp-val").textContent,
    kept: window.OSAP_MEDPLAN._fields() }));
  ok(st.rows === 2 && /km [NESW]{1,2} of/.test(st.t) && st.kept.ccp1_st === "unusable" && st.kept.ccp1_note === "bridge out" && /checked not usable .*bridge out/.test(st.val), "phase 3: each point's status, capacity and notes are kept and the validation reads them " + JSON.stringify(st.val.slice(st.val.indexOf("Casualty collection"), st.val.indexOf("Casualty collection") + 120)));
  const seeded = await p.evaluate(() => { const o = window.OSAP_ROUTE_SEED; let got = null; window.OSAP_ROUTE_SEED = (pts) => { got = pts; }; document.querySelector('#mp-sites [data-mp-siteroute="hlz1"]').click(); window.OSAP_ROUTE_SEED = o; return got; });
  ok(seeded && seeded.length === 2 && Math.abs(seeded[1][0] - 13.74) > 0, "phase 3: Route to it hands the plan centre and the point to the Route tab " + JSON.stringify(seeded));
  /* owner 2026-10-06 (a Sukhothai receiving facility blocked a plan near Lop Buri): section 9's places belong to the place a
     plan was made for, never to the whole country */
  const pk0 = await p.evaluate(() => ({ c: JSON.parse(localStorage.getItem("osap-medplan-th") || "{}"), s: JSON.parse(localStorage.getItem("osap-medplan-sites-th") || "[]"), m: window.__asapMap.getCenter() }));
  ok(!("hlz1" in pk0.c) && !("ccp1" in pk0.c) && pk0.c.unit === "Test element" && pk0.s.length === 1 && pk0.s[0].v.hlz1 === hlz && pk0.s[0].v.ccp1_note === "bridge out",
    "section 9: the HLZ, CCP and their checks are kept with this plan's place, the unit with the country " + JSON.stringify({ c: Object.keys(pk0.c), s: pk0.s.length }));
  await p.evaluate(() => window.OSAP_MEDPLAN.open({ at: [14.80592, 100.70098] }));
  await p.waitForFunction(() => document.getElementById("mpf-hlz1") && /14\.80592/.test(document.getElementById("medplan").textContent), null, { timeout: 10000 });
  const farP = await p.evaluate(() => ({ h: document.getElementById("mpf-hlz1").value, c: document.getElementById("mpf-ccp1").value, u: document.getElementById("mpf-unit").value, mk: document.querySelectorAll(".mpicon.cp").length, f: window.OSAP_MEDPLAN._fields() }));
  ok(farP.h === "" && farP.c === "" && farP.u === "Test element" && farP.mk === 0 && !farP.f.ccp1_st && !farP.f.hlz1, "section 9: a plan opened more than 25 km away starts without the other place's HLZ and CCP and keeps the unit " + JSON.stringify({ h: farP.h, c: farP.c, u: farP.u, mk: farP.mk }));
  await p.fill("#mpf-recv1", "Lop Buri Test Hospital"); await p.waitForTimeout(900);
  await p.evaluate((m) => window.__asapMap.setView([m.lat, m.lng], window.__asapMap.getZoom(), { animate: false }), pk0.m);
  await p.evaluate(() => window.OSAP_MEDPLAN.close()); await medBtn(p); await p.waitForFunction(() => document.getElementById("mp-sites"), null, { timeout: 10000 });
  const back = await p.evaluate(() => ({ h: document.getElementById("mpf-hlz1").value, r: document.getElementById("mpf-recv1").value, s: JSON.parse(localStorage.getItem("osap-medplan-sites-th") || "[]").length }));
  ok(back.h === hlz && back.r === "" && back.s === 2, "section 9: back at the first place its HLZ returns, and the other place's receiving facility does not follow " + JSON.stringify(back));
  /* a receiving facility saved per country before this change is offered once, never used silently */
  await p.evaluate(() => { const k = "osap-medplan-th", v = JSON.parse(localStorage.getItem(k) || "{}"); v.recv1 = "Srisangworn Sukhothai Hospital (47Q NU 9210 9816)"; localStorage.setItem(k, JSON.stringify(v)); });
  await p.evaluate(() => window.OSAP_MEDPLAN.close()); await medBtn(p); await p.waitForFunction(() => document.getElementById("mp-sites") && window.OSAP_MEDPLAN_MODEL && /AMBER|GREEN|RED/.test((document.querySelector("#mp-val .mpvs") || {}).textContent || ""), null, { timeout: 20000 });
  const leg = await p.evaluate(() => ({ n: (document.getElementById("mp-legacy") || {}).textContent || "", r: document.getElementById("mpf-recv1").value, v: document.getElementById("mp-val").textContent }));
  ok(/Saved from an earlier plan, not used here/.test(leg.n) && /Srisangworn Sukhothai/.test(leg.n) && leg.r === "" && !/Srisangworn/.test(leg.v), "section 9: an old country-wide receiving facility is shown to use or discard, not used: " + leg.n.slice(0, 120));
  await p.click('#medplan [data-mp="legacydrop"]');
  await p.waitForFunction(() => document.getElementById("mp-sites") && !document.getElementById("mp-legacy"), null, { timeout: 10000 }).catch(() => {});
  ok(await p.evaluate(() => !document.getElementById("mp-legacy") && !("recv1" in JSON.parse(localStorage.getItem("osap-medplan-th") || "{}"))), "section 9: Discard removes it for good");
  await p.evaluate(() => window.OSAP_MEDPLAN.close()); await medBtn(p); await p.waitForFunction(() => document.getElementById("mp-sites"), null, { timeout: 10000 });
  /* section 4 is drawn once the hospital lookup returns; wait for it rather than read an empty box */
  await p.waitForFunction(() => /Emergency medevac provider and phone: Test Air Rescue/.test((document.getElementById("mp-mev") || {}).textContent || ""), null, { timeout: 20000 }).catch(() => {});
  ok(/Emergency medevac provider and phone: Test Air Rescue/.test(await p.textContent("#mp-mev")), "desktop: the medevac provider typed in prints in the medevac section");
  ok(await p.evaluate(() => [...document.querySelectorAll("#mp-from option")].some((o) => o.value === "ccp1")), "desktop: the typed CCP is offered as the centre");
  const before = calls.osrm;
  await p.selectOption("#mp-from", "ccp1");
  await p.waitForFunction(() => /Centered on Casualty collection point/.test(document.getElementById("medplan").textContent) && document.querySelector("#mp-fac table"), null, { timeout: 10000 });
  ok(calls.osrm > before, "desktop: drive times recomputed from the CCP");
  ok(await p.inputValue("#mpf-unit") === "Test element", "desktop: fields survive a new centre");
  // Plan status (Build Plan v2 phase 0): one plan record, checked by fixed rules
  await p.waitForFunction(() => window.OSAP_MEDPLAN_MODEL && /AMBER|GREEN/.test((document.querySelector("#mp-val .mpvs") || {}).textContent || ""), null, { timeout: 20000 });
  const vs0 = await p.evaluate(() => ({ t: document.querySelector("#mp-val .mpvs").textContent, n: document.querySelectorAll("#mp-val li").length, txt: document.getElementById("mp-val").textContent }));
  ok(vs0.n >= 10 && /Definitive care facility/.test(vs0.txt) && /Definitive facility acceptance/.test(vs0.txt), "plan status: the plan is checked by fixed rules and the result shown (" + vs0.t + ", " + vs0.n + " checks)");
  await p.fill("#mpf-recv1", "Nowhere Memorial Hospital");
  await p.waitForFunction(() => /RED/.test((document.querySelector("#mp-val .mpvs") || {}).textContent || ""), null, { timeout: 10000 });
  ok(/does not match the calculated definitive destination/.test(await p.textContent("#mp-val")), "plan status: a receiving facility in unit details that is not the calculated destination is a blocking error");
  await p.click('#medplan [data-mp="print"]');
  const held = await p.evaluate(() => ({ dis: document.getElementById("mpd-print").disabled, msg: (document.getElementById("mpd-held") || {}).textContent || "" }));
  ok(held.dis && /^Blocking error: .*Nowhere Memorial Hospital/.test(held.msg), "plan status: printing is held while a blocking error stands: " + held.msg.slice(0, 120));
  await p.click("#mpd-close");
  await p.fill("#mpf-recv1", "");
  await p.waitForFunction(() => !/RED/.test((document.querySelector("#mp-val .mpvs") || {}).textContent || ""), null, { timeout: 10000 });
  ok(true, "plan status: clearing the receiving facility clears the blocking error");
  // Print view: every page, with the map, then Print
  await p.click('#medplan [data-mp="print"]');
  await p.waitForFunction(() => /^data:image\/png/.test((document.getElementById("mpd-map") || {}).src || ""), null, { timeout: 20000 });
  const pv = await p.evaluate(() => { const b = document.getElementById("brief"), d = b.querySelector(".mpdoc"); return { shown: !b.hidden && document.documentElement.classList.contains("briefing"), t: d.textContent, h3: [...d.querySelectorAll("h3")].map((h) => h.textContent), btn: d.querySelectorAll("button,input,select").length, w: document.getElementById("mpd-map").naturalWidth }; });
  ok(pv.shown && pv.w >= 1000, "print view: opens with a drawn map " + pv.w);
  await p.waitForFunction(() => /^data:image\/png/.test((document.querySelector("#brief .mpscmap img") || {}).src || ""), null, { timeout: 20000 });
  ok(/East: JPN → HAW → USA/.test(await p.textContent("#brief .mpscmap figcaption")), "print view: the strategic chains have their own world map in section 6");
  if (OUT) await (await p.$("#brief .mpscmap")).screenshot({ path: OUT + "/chain-map.png" });
  /* the air evacuation map (owner 2026-10-08): rings that would zoom the plan map out get their own map with the golden hour */
  {
    const am = await p.evaluate(() => { const d = document.querySelector("#brief .mpdoc"), a = d.querySelector(".mpairmap img"); return { air: !!a, cap: document.getElementById("mpd-cap").textContent, key: d.querySelector("figure .mpkeyd").textContent, inGh: !!(a && a.closest(".mpairmap")) }; });
    if (am.air) {
      await p.waitForFunction(() => /^data:image\/png/.test((document.querySelector("#brief .mpairmap img") || {}).src || ""), null, { timeout: 20000 });
      const ac = await p.evaluate(() => ({ cap: document.querySelector("#brief .mpairmap figcaption").textContent, key: document.querySelector("#brief .mpairmap .mpkeyd").textContent, w: document.querySelector("#brief .mpairmap img").naturalWidth }));
      ok(ac.w >= 1000 && /Helicopter at \d+ kn/.test(ac.cap) && /Light blue/.test(ac.key) && /air evacuation map/.test(am.cap) && !/Air reach/.test(am.key), "air map: the rings are on their own map and the plan map keeps its ground zoom: " + ac.cap.slice(0, 90));
      if (OUT) await (await p.$("#brief .mpairmap")).screenshot({ path: OUT + "/air-map.png" });
    } else ok(/Air reach/.test(am.key) && !/air evacuation map/.test(am.cap), "air map: the rings fit the plan map at its ground zoom, so there is one map");
  }
  const split = await p.evaluate(() => !!document.querySelector("#brief .mpairmap img"));
  ok(["Primary, Secondary", "1. Golden hour", "2. Receiving", "3. Routes", "4. Emergency", "5. Evacuation landing", "6. Evacuate out", "7. Health", "8. Evacuation weather", "9. Unit", "10. Sources"].every((x) => pv.h3.some((h) => h.indexOf(x) === 0)), "print view: every section is there: " + pv.h3.join(" | "));
  ok(pv.btn === 0 && /Test element/.test(pv.t) && /Primary/.test(pv.t), "print view: fields print as their values, no buttons or inputs");
  ok(!/Looking up|Reading…|Still reading/.test(pv.t) && /Plan status/.test(pv.t), "print view: the plan status prints and no lookup is left in progress");
  const pa3 = await p.evaluate(() => [...document.querySelectorAll("#brief .mpdoc .mpaprint")].map((x) => ({ h: x.querySelector("h3").textContent, ct: /Contacts and cover/.test(x.textContent), cap: /Capability and services/.test(x.textContent), ids: x.querySelectorAll("[id]").length, brk: getComputedStyle(x).breakBefore })));
  ok(pa3.length === 3 && /^Hospital assessment, Primary: H3 Far North Hospital/.test(pa3[0].h) && /Secondary/.test(pa3[1].h) && /Tertiary/.test(pa3[2].h) && pa3.every((x) => x.ct && x.cap && !x.ids && x.brk === "page"), "print view: the full assessment of Primary, Secondary and Tertiary prints, each from a new page " + JSON.stringify(pa3.map((x) => x.h)));
  /* phase 6: the Medical CONOP prints apart from the intelligence annex: the operational sections only, no hospital assessments */
  ok(/^Medical intelligence annex, /.test(await p.textContent("#brief .mpdoc h2")), "print view: the full print is the medical intelligence annex");
  await p.click("#mpd-close"); await p.click('#medplan [data-mp="printc"]');
  await p.waitForFunction(() => /^data:image\/png/.test((document.getElementById("mpd-map") || {}).src || ""), null, { timeout: 20000 });
  const pc = await p.evaluate(() => { const d = document.querySelector("#brief .mpdoc"); return { h2: d.querySelector("h2").textContent, h3: [...d.querySelectorAll("h3")].map((h) => h.textContent), a: d.querySelectorAll(".mpaprint").length, src: !!d.querySelector("#brief .mpdoc .mpfp"), srcList: /OpenStreetMap as of|Open-Meteo/.test((d.querySelector(".mpfp") || { parentElement: { textContent: "" } }).parentElement.textContent) }; });
  ok(/^Medical CONOP, /.test(pc.h2) && /^Medical plan: /i.test(pc.h3[0]) && ["Operational picture", "Plan status", "Primary, Secondary", "1. Golden hour", "3. Routes", "4. Emergency", "6. Evacuate out", "9. Unit"].every((x) => pc.h3.some((h) => h.indexOf(x) === 0)) &&
    !pc.h3.some((h) => /^(2\. Receiving|5\. Evacuation landing|7\. Health|8\. Evacuation weather)/.test(h)) && pc.a === 0 && pc.src && !pc.srcList, "phase 6: Print CONOP is the operational plan only, with the fingerprint and without the annex material " + JSON.stringify(pc.h3));
  ok(split === await p.evaluate(() => !!document.querySelector("#brief .mpairmap img")), "air map: the CONOP carries the same air evacuation map as the annex");
  ok(/basemap could not be loaded/.test(await p.textContent("#mpd-cap")), "print map: with no tile host reachable the caption says the basemap could not be loaded");
  /* owner 2026-10-09: most OpenStreetMap tiles of the CONOP map never came back on his iPhone. Six at a time; a failed tile is asked for again, then left grey (Esri's street map stood in until 2026-10-17; its terms need a paid plan for a sold product) */
  Object.assign(TILES, { mode: "half", osm: 0, esri: 0, now: 0, max: 0 });
  await p.click("#mpd-close"); await p.click('#medplan [data-mp="printc"]');
  await p.waitForFunction(() => /^data:image\/png/.test((document.getElementById("mpd-map") || {}).src || "") && !/Drawing the map/.test(document.getElementById("mpd-cap").textContent), null, { timeout: 60000 });
  const tc = await p.textContent("#mpd-cap");
  ok(TILES.osm > 0 && TILES.max <= 6 && TILES.esri === 0 && /could not be loaded and are left gray/.test(tc), "print map: tiles load six at a time; a tile OpenStreetMap fails is left grey and the caption says so (no Esri stand-in since 2026-10-17) " + JSON.stringify(TILES) + " " + tc.slice(0, 120));
  /* let the annex maps of the last view finish before counting again */
  for (let n = -1; n !== TILES.osm + TILES.esri; ) { n = TILES.osm + TILES.esri; await p.waitForTimeout(1500); }
  Object.assign(TILES, { mode: "osm", osm: 0, esri: 0 });
  await p.click("#mpd-close"); await p.click('#medplan [data-mp="printc"]');
  await p.waitForFunction(() => /^data:image\/png/.test((document.getElementById("mpd-map") || {}).src || "") && !/Drawing the map/.test(document.getElementById("mpd-cap").textContent), null, { timeout: 60000 });
  const tc2 = await p.textContent("#mpd-cap");
  ok(TILES.esri === 0 && !/Esri|could not be loaded/.test(tc2), "print map: with OpenStreetMap answering, every tile is its own and the caption says nothing about the basemap " + JSON.stringify(TILES) + " " + tc2.slice(0, 120));
  /* owner 2026-12-06 (iPhone, the live sold version): the printed plan was blank grey, because the sold version has no
     OpenStreetMap tiles. It now takes Esri's static street map with the site's key: 512-pixel squares one zoom level up */
  for (let n = -1; n !== TILES.osm + TILES.esri; ) { n = TILES.osm + TILES.esri; await p.waitForTimeout(1500); }
  Object.assign(TILES, { mode: "sold", osm: 0, esri: 0, st: [] });
  await p.evaluate(() => { window.__wasSold = window.OSAP_SOLD; window.__wasHosts = window.OSAP_SOLD_HOSTS; window.OSAP_SOLD = true; window.OSAP_SOLD_HOSTS = { esriKey: "TESTKEY_abcdefghijklmnopqrstuvwxyz" }; });
  await p.click("#mpd-close"); await p.click('#medplan [data-mp="printc"]');
  await p.waitForFunction(() => /^data:image\/png/.test((document.getElementById("mpd-map") || {}).src || "") && !/Drawing the map/.test(document.getElementById("mpd-cap").textContent), null, { timeout: 60000 });
  const tc3 = await p.textContent("#mpd-cap"), z3 = +((/zoom (\d+)/.exec(tc3) || [])[1]);
  ok(TILES.osm === 0 && TILES.st.some((t) => +t.split("/")[0] === z3 - 1) && !/could not be loaded/.test(tc3),
    "print map, sold version: Esri's static street map fills the map, one zoom level up, and no OpenStreetMap tile is asked for " + JSON.stringify({ osm: TILES.osm, st: TILES.st.slice(0, 4), z: z3 }) + " " + tc3.slice(0, 100));
  await p.evaluate(() => { window.OSAP_SOLD = window.__wasSold; window.OSAP_SOLD_HOSTS = window.__wasHosts; });
  TILES.mode = "";
  await p.click("#mpd-close"); await p.click('#medplan [data-mp="print"]');
  await p.waitForFunction(() => /^data:image\/png/.test((document.getElementById("mpd-map") || {}).src || ""), null, { timeout: 20000 });
  const prn = await p.evaluate(() => new Promise((res) => { window.print = () => res(true); document.getElementById("mpd-print").click(); setTimeout(() => res(false), 5000); }));
  ok(prn, "print view: Print or save PDF opens the print dialog");
  await p.emulateMedia({ media: "print" });
  ok(await p.evaluate(() => [...document.body.children].every((e) => e.id === "brief" || getComputedStyle(e).display === "none") && getComputedStyle(document.getElementById("mpd-print").parentElement).display === "none"), "print view: in print only the plan pages show, without the bar");
  if (OUT) { const pdf = await p.pdf({ path: OUT + "/medplan.pdf", format: "A4", margin: { top: "10mm", bottom: "10mm", left: "10mm", right: "10mm" } }); console.log("pdf pages: " + (pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length); }
  const pages = (( await p.pdf({ format: "A4" })).toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length;
  ok(pages >= 3, "print view: the plan prints on several pages, not one (" + pages + ")");
  await p.emulateMedia({ media: "screen" });
  if (OUT) await p.screenshot({ path: OUT + "/print-view.png", fullPage: true });
  await p.click("#mpd-close");
  ok(await p.evaluate(() => document.getElementById("brief").hidden && !document.getElementById("medplan").hidden), "print view: Back returns to the plan");
  // Hospital assessment: one hospital as printable pages, every gap stated, TRICARE never assumed
  ok(/TRICARE: not known, confirm with TRICARE Overseas/.test(await p.textContent("#mp-fac")), "plan rows: each hospital says its TRICARE status is not known");
  await p.click('#mp-fac tr:has-text("Far North Hospital") [data-mp-assess]');
  await p.waitForFunction(() => /^data:image\/png/.test((document.getElementById("mpa-map") || {}).src || ""), null, { timeout: 20000 });
  const as = await p.evaluate(() => { const d = document.querySelector("#brief .mpdoc"); const row = (k) => { const th = [...d.querySelectorAll("table.mpas th")].find((x) => x.textContent === k); return th ? th.nextElementSibling.textContent : null; };
    return { h2: d.querySelector("h2").textContent, h3: [...d.querySelectorAll("h3")].map((h) => h.textContent), ed: row("Emergency department"), beds: row("Beds"), icu: row("Intensive care (ICU)"), surg: row("Surgery"), or: row("Operating rooms"), s24: row("24-hour surgeon"), oh: row("Opening hours"),
      blood: row("Blood bank"), ct: row("CT and MRI"), pad: row("Helipad"), af: row("Nearest airfield"), tc: row("TRICARE"), mgrs: row("Grid (MGRS)"), road: row("By road"), air: row("By air (potential)"), rt: row("Route"), cap: row("Official trauma designation"), cls: row("Observed class"), flag: [...d.querySelectorAll("table.mpas")].map((t) => [...t.querySelectorAll("tr")].find((r) => r.querySelector("th").textContent === "Emergency department" && /REPORTED/.test(r.textContent))).filter(Boolean).map((r) => r.querySelector("td").textContent)[0] || "", unk: row("Unknown"),
      ct2: row("Contacts"), tclinks: [...d.querySelectorAll("a")].filter((a) => /tricare/.test(a.href)).length, btn: [...d.querySelectorAll("button,input,select")].filter((x) => !x.closest(".noprint")).length, w: document.getElementById("mpa-map").naturalWidth }; });
  ok(/Hospital assessment: Far North Hospital/.test(as.h2) && ["Location", "From the point of injury", "Capability and services", "Landing", "Contacts and cover"].every((h) => as.h3.includes(h)), "assessment: opens for the hospital with every section " + as.h3.join(" | "));
  ok(as.w >= 900, "assessment: has its own map " + as.w);
  ok(/^Yes/.test(as.ed) && /^300/.test(as.beds) && /Trauma Level IV \(official designation, reported\)/.test(as.cap) && /not yet verified with the designating authority/.test(as.cap), "assessment: emergency department, beds and the official designation as reported, with its source");
  ok(as.h3.includes("Capability flags") && /^Observed T5/.test(as.cls) && /^V4 Community source REPORTED, confidence LOW · available now: UNKNOWN \(no planner's check\) · OpenStreetMap emergency=yes/.test(as.flag) && /^U Unknown No source states: 24\/7 emergency department, Trauma team/.test(as.unk), "assessment: capability flags with status, confidence and source; unknown listed as unknown: " + [as.cls, as.flag, as.unk.slice(0, 80)].join(" | "));
  ok(/^Not known/.test(as.icu) && /^Not known/.test(as.surg) && /^Not known/.test(as.blood) && /^Not known/.test(as.ct), "assessment: every gap says Not known (surgery, ICU, blood bank, CT/MRI)");
  ok(/^Not known/.test(as.or) && /^Not known/.test(as.s24) && /ask the hospital/.test(as.s24) && /^Not known/.test(as.oh), "assessment: operating rooms, 24-hour surgeon and opening hours rows, Not known where nothing is published");
  ok(/47P [A-Z]{2} \d{4} \d{4}/.test(as.mgrs) && /min/.test(as.road) && /golden hour/i.test(as.road) && /kn/.test(as.air), "assessment: MGRS, road and air times from the point of injury against the golden hour");
  ok(/Main roads/.test(as.rt), "assessment: the road route with its main roads: " + as.rt);
  ok(as.pad && as.af && /\+66 2 123 4567/.test(as.ct2), "assessment: helipad, nearest airfield and contacts lines");
  ok(/TRICARE status not known/.test(as.tc) && !/accept/i.test(as.tc.replace(/acceptance/g, "")) && as.tclinks >= 2, "assessment: TRICARE status not known, never assumed, with where to confirm: " + as.tc);
  ok(/Pacific Area regional call center: \+65-6339-2676/.test(as.tc), "assessment: TRICARE line gives the Pacific call centre to confirm with");
  ok(as.btn === 0, "assessment: no buttons inside the printed pages");
  // Phase 1: a planner's check, graded V1, with an expiring "available now"; it outranks the designation for the pick
  const chk = async (cap, ex, now, extra) => p.evaluate(([cap, ex, now, extra]) => {
    const f = document.querySelector("#brief form[data-mp-chk]"); f.elements.cap.value = cap; f.elements.exists.value = ex; f.elements.now.value = now; f.elements.method.value = "phone";
    f.elements.role.value = (extra && extra.role) || "ED charge nurse"; f.elements.note.value = (extra && extra.note) || ""; f.elements.h.value = (extra && extra.h) || "24";
    f.querySelector("button[type=submit]").click();
    return { msg: (document.querySelector("#brief .mpchkmsg") || {}).textContent || "", flags: document.getElementById("mpa-caps").textContent, log: document.getElementById("mpa-chk").textContent, logHtml: document.getElementById("mpa-chk").innerHTML };
  }, [cap, ex, now, extra]);
  ok(await p.evaluate(() => /No planner has checked this hospital/.test(document.getElementById("mpa-chk").textContent) && document.querySelector("#brief form[data-mp-chk]").classList.contains("noprint")), "checks: none yet, and the form does not print");
  let ck = await chk("dx.ct", "yes", "available", { note: "<b>CT up</b>" });
  ok(/^Recorded CT,/.test(ck.msg) && /CTV1 Human verified VERIFIED, confidence HIGH · available now: AVAILABLE \(checked .* by phone call, ED charge nurse; expires/.test(ck.flags) && /Planner's check \(phone call\)/.test(ck.flags), "checks: a phone check makes CT V1 human verified and available now, with its expiry: " + ck.flags.slice(ck.flags.indexOf("CTV1"), ck.flags.indexOf("CTV1") + 160));
  ok(/<b>CT up<\/b>/.test(ck.log) && /&lt;b&gt;CT up&lt;\/b&gt;/.test(ck.logHtml), "checks: a typed note is shown as text, never as markup");
  ck = await chk("dx.ct", "no", "available");
  ok(/^Not recorded: check cannot be available now when the hospital does not have it/.test(ck.msg), "DENY checks: available now but does not have it is refused");
  ok(/Primary(?: \+ [A-Z][a-z]+)*major trauma[^H]*H3 Far North Hospital/.test(await p.textContent("#mp-pst")), "checks: Far North is Primary before any check of its emergency department");
  ck = await chk("ed.basic", "yes", "unavailable", { note: "ED closed for flooding" });
  const pst2 = await p.textContent("#mp-pst");
  ok(/available now: UNAVAILABLE/.test(ck.flags) && !/Primary(?: \+ [A-Z][a-z]+)*major trauma[^H]*H3 Far North Hospital/.test(pst2), "checks: emergency department not available now takes Far North off Primary, even with its designation: " + pst2.slice(0, 120));
  ck = await chk("ed.basic", "unknown", "unknown");
  ok(/Primary(?: \+ [A-Z][a-z]+)*major trauma[^H]*H3 Far North Hospital/.test(await p.textContent("#mp-pst")) && /replaced by a newer check/.test(ck.log) && /ED closed for flooding/.test(ck.log), "checks: \"not said\" for both undoes it; the older check stays listed as replaced");
  const stored = await p.evaluate(() => JSON.parse(localStorage.getItem("osap-medcheck-th") || "[]"));
  ok(stored.length === 3 && stored.every((c) => c.by === "planner on this device" && c.expires_at && c.at) && stored[2].supersedes === stored[1].id, "checks: kept on this device as an append-only log, each naming the check it replaced");
  ok(/Capabilities confirmed available now/.test(await p.textContent("#mp-val")), "checks: the plan status says whether the definitive facility's critical capabilities are confirmed available now");
  const aprn = await p.evaluate(() => new Promise((res) => { window.print = () => res(true); document.getElementById("mpa-print").click(); setTimeout(() => res(false), 5000); }));
  ok(aprn, "assessment: Print or save PDF opens the print dialog");
  await p.emulateMedia({ media: "print" });
  const apages = ((await p.pdf({ format: "A4" })).toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length;
  ok(apages >= 1 && await p.evaluate(() => getComputedStyle(document.getElementById("mpa-print").parentElement).display === "none"), "assessment: prints without the bar (" + apages + " pages)");
  if (OUT) await p.pdf({ path: OUT + "/assessment.pdf", format: "A4", margin: { top: "10mm", bottom: "10mm", left: "10mm", right: "10mm" } });
  await p.emulateMedia({ media: "screen" });
  if (OUT) await p.screenshot({ path: OUT + "/assessment.png", fullPage: true });
  await p.click("#mpa-close");
  ok(await p.evaluate(() => document.getElementById("brief").hidden && !document.getElementById("medplan").hidden), "assessment: Back returns to the plan");
  const r0 = calls.route;
  await p.click('#mp-fac tr:has-text("Near Hospital") [data-mp-assess]');
  await p.waitForFunction(() => /^data:image\/png/.test((document.getElementById("mpa-map") || {}).src || ""), null, { timeout: 20000 });
  ok(calls.route > r0 && /Main roads/.test(await p.textContent("#brief")), "assessment: a hospital that is not a pick gets its road route asked when opened");
  ok(/Test wiki/.test(await p.textContent("#brief")), "assessment: a sourced hospital names its source");
  await p.click("#mpa-close");
  /* phase 4: the aircraft for this plan. The confirmed one competes; a planned one is listed but never chosen; removing the
     confirmed one leaves the picks on road times, and the provider item says why */
  const ac0 = await p.evaluate(() => ({ t: document.getElementById("mp-mev").textContent, pst: document.getElementById("mp-pst").textContent, val: document.getElementById("mp-val").textContent }));
  ok(/Aircraft for this plan/.test(ac0.t) && /Test Air Rescue.*Confirmed/.test(ac0.t) && /call 0 min \+ mission approval 0 min \+ launch 15 min \+ fly Test Air Rescue to the (primary HLZ|point of injury) \d+ min/.test(ac0.t) && /by air/.test(ac0.pst) && /Air MEDEVAC provider: Test Air Rescue confirmed until/.test(ac0.val),
    "phase 4: the confirmed aircraft is listed with its mission leg by leg, competes, and clears the provider item " + JSON.stringify([ac0.t.slice(ac0.t.indexOf("Aircraft for this plan"), ac0.t.indexOf("Aircraft for this plan") + 500), /by air/.test(ac0.pst), ac0.val.slice(ac0.val.indexOf("Air MEDEVAC"), ac0.val.indexOf("Air MEDEVAC") + 120)]));
  await p.click("#mp-mev .mpaform summary");
  await p.fill('#mp-mev [data-mpa="provider"]', "Planned Heli"); await p.fill('#mp-mev [data-mpa="base_grid"]', "13.75, 100.50"); await p.fill('#mp-mev [data-mpa="cruise_kn"]', "300");
  await p.click('#mp-mev [data-mpa-add]'); await p.waitForTimeout(400);
  const delId = await p.evaluate(() => JSON.parse(localStorage.getItem("osap-medair-th")).filter((a) => a.provider === "Test Air Rescue")[0].id);
  await p.click(`#mp-mev [data-mpa-del="${delId}"]`); await p.waitForTimeout(400);
  const ac1 = await p.evaluate(() => ({ t: document.getElementById("mp-mev").textContent, pst: document.getElementById("mp-pst").textContent, val: document.getElementById("mp-val").textContent, n: JSON.parse(localStorage.getItem("osap-medair-th")).length }));
  ok(ac1.n === 1 && /Planned Heli.*Planned, not confirmed/.test(ac1.t) && !/by air/.test(ac1.pst) && /Planned Heli \(entered, not confirmed\)\. Air does not compete with the road/.test(ac1.val) && /air times shown are potential/.test(await p.textContent("#mp-gh")),
    "phase 4: a planned aircraft, even a fast one, is never chosen: with no confirmed aircraft the picks use road times and the provider item says why");
  await p.click('#mp-mev [data-mpa-conf]'); await p.waitForTimeout(400);
  ok(/Planned Heli.*Confirmed/.test(await p.textContent("#mp-mev")) && /Air MEDEVAC provider: Planned Heli confirmed but stopped by its limits now: night capability not known/.test(await p.textContent("#mp-val")) && /Stopped by its limits: night capability not known/.test(await p.textContent("#mp-mev")),
    "phase 4: Confirmed now confirms it; at night with night capability not recorded it still does not compete, and says so " + JSON.stringify([(await p.textContent("#mp-val")).match(/Air MEDEVAC provider[^!✓]*/), (await p.textContent("#mp-mev")).match(/Planned Heli.{0,300}/)]));
  if (OUT) await p.screenshot({ path: OUT + "/desk-plan.png" });
  await p.click('#medplan [data-mp="close"]');
  ok(await p.evaluate(() => document.getElementById("medplan").hidden && !document.querySelector(".mpicon")) && JSON.stringify(await lines()) === '{"r":0,"g":0,"a":0}', "desktop: Close hides the plan and takes the marks, routes, outlines and rings off the map");
  ok(await p.evaluate(() => !document.querySelector('[data-lg="medplan"]')), "legend: closing the plan takes its legend away");
  ok(!errors.length, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- from a point, no drawn area ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1400, height: 900 } });
  await p.evaluate(() => { try { window.TSAP.areaApi.setArea(null); } catch (e) {} localStorage.setItem("osap-atak-pts", JSON.stringify([{ id: "pa", cc: "th", lat: 13.70, lon: 100.45, n: "Alpha", t: 1 }])); });
  await p.evaluate(() => window.OSAP_MEDPLAN.open({ at: [13.76, 100.51] }));
  await p.waitForFunction(() => document.querySelector("#mp-fac table") && /min/.test(document.getElementById("mp-fac").textContent), null, { timeout: 20000 }).catch(() => {});
  const pt = await p.evaluate(() => ({ t: document.getElementById("medplan").textContent, poi: document.getElementById("mpf-poi").value, opts: [...document.querySelectorAll("#mp-from option")].map((o) => o.textContent), pst: (document.getElementById("mp-pst") || {}).textContent || "", mk: [...document.querySelectorAll(".mpicon")].some((m) => m.textContent === "POI") }));
  ok(/Planned from a point, no drawn area needed/.test(pt.t) && /Centered on the anticipated point of injury/.test(pt.t) && /^\d{2}[A-Z] [A-Z]{2} \d{4} \d{4}$/.test(pt.poi) && /Primary/.test(pt.pst) && pt.mk, "point: the plan opens on a point with no drawn area, the point as the POI: " + pt.poi);
  ok(pt.opts.some((x) => /^Your point Alpha: 47P/.test(x)) && pt.opts.some((x) => /Map center when opened/.test(x)), "point: your dropped points are offered as other points of injury: " + pt.opts.join(" | "));
  await p.selectOption("#mp-from", "pt:pa");
  await p.waitForFunction(() => /Centered on your point Alpha/.test(document.getElementById("medplan").textContent), null, { timeout: 5000 }).catch(() => {});
  ok(/Centered on your point Alpha/.test(await p.textContent("#medplan")), "point: choosing your point re-centres the plan on it");
  await p.click('#medplan [data-mp="close"]');
  await p.evaluate(() => window.OSAP_MEDPLAN.open({ centre: true })); await p.waitForTimeout(300);
  ok(/Centered on the map center|Centered on the anticipated point of injury/.test(await p.textContent("#medplan")) && !/Draw an area first/.test(await p.textContent("#medplan")), "point: from the Reports menu it opens on the map centre, never asking for an area");
  ok(!errors.length, "point: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- phone, and OpenStreetMap down ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, true);
  await p.evaluate((P) => window.TSAP.areaApi.setArea(P), square(C0, 0.02));
  await p.evaluate(() => { const b = document.getElementById("atk-tools"); if (b && b.classList.contains("folded")) b.querySelector('[data-atk="fold"]').click(); });
  await medBtn(p);
  await p.waitForFunction(() => /could not be reached/.test((document.getElementById("mp-fac") || {}).textContent || ""), null, { timeout: 20000 });
  ok(/Try again/.test(await p.textContent("#mp-fac")), "phone: OpenStreetMap down says so and offers Try again");
  ok(/Sourced Trauma Centre/.test(await p.textContent("#mp-fac")) && /only OSAP's researched hospitals/.test(await p.textContent("#mp-fac")), "phone: OpenStreetMap down still lists OSAP's sourced hospitals, and says that is all");
  await p.waitForFunction(() => /Sourced Trauma Centre/.test((document.getElementById("mp-rt") || {}).textContent || "") && /min/.test(document.getElementById("mp-rt").textContent), null, { timeout: 15000 });
  ok(true, "phone: routes are still planned to the sourced hospitals");
  await p.waitForFunction(() => document.querySelector("#mp-wx table"), null, { timeout: 10000 });
  ok(true, "phone: weather still shows when OpenStreetMap is down");
  await p.waitForFunction(() => /1669/.test(document.getElementById("mp-ems").textContent), null, { timeout: 10000 });
  ok(true, "phone: emergency numbers still show when OpenStreetMap is down");
  ok(await p.evaluate(() => document.getElementById("medplan").scrollWidth <= window.innerWidth + 1 && document.querySelector("#medplan .mpbox").getBoundingClientRect().width <= window.innerWidth), "phone: the plan fits the screen width");
  const plz = await p.evaluate(() => { const L = document.getElementById("mp-layers"), b = L && L.querySelector('[data-mp-lyr="poi"]'), r = b && b.getBoundingClientRect();
    return { n: L ? L.querySelectorAll("[data-mp-lyr]").length : 0, h: r ? Math.round(r.height) : 0, oneRow: L ? getComputedStyle(L).flexWrap : "", w: L ? Math.round(L.getBoundingClientRect().width) : 0, vw: innerWidth }; });
  ok(plz.n >= 3 && plz.h >= 34 && plz.oneRow === "nowrap" && plz.w <= plz.vw, "phone: the map object chips are one swipeable row with tap-sized buttons " + JSON.stringify(plz));
  await p.tap('#mp-layers [data-mp-lyr="poi"]'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => ![...document.querySelectorAll(".mpicon")].some((m) => /^(POI|S)$/.test(m.textContent)) && document.querySelector('#mp-layers [data-mp-lyr="poi"]').getAttribute("aria-pressed") === "false"), "phone: tapping a chip hides that object");
  await p.tap('#mp-layers [data-mp-lyr="poi"]'); await p.waitForTimeout(100);
  if (OUT) await p.screenshot({ path: OUT + "/phone-plan.png" });
  await p.click('#medplan [data-mp="dock"]'); await p.waitForTimeout(200);
  const hs = await p.evaluate(() => { const r = document.querySelector("#medplan .mpbox").getBoundingClientRect(), hit = document.elementFromPoint(20, 120); return { top: Math.round(r.top), vh: innerHeight, w: Math.round(r.width), vw: innerWidth, map: !!(hit && hit.closest(".leaflet-container")) }; });
  ok(hs.top > hs.vh * 0.4 && hs.w <= hs.vw && hs.map, "phone: Half screen puts the plan in the lower half with the map usable above " + JSON.stringify(hs));
  /* owner 2026-10-10: the plan opens folded to a bar at the bottom so the whole map shows; Half or Full (or a drag) pulls it up */
  await p.click('#medplan [data-mp="close"]'); await p.evaluate(() => window.OSAP_MEDPLAN.open()); await p.waitForTimeout(400);
  const sh = () => p.evaluate(() => { const el = document.getElementById("medplan"), r = el.getBoundingClientRect(), h = el.querySelector(".osheet-h"), hr = h.getBoundingClientRect(), hit = document.elementFromPoint(Math.round(innerWidth / 2), Math.round(innerHeight * 0.75));
    return { stop: el.getAttribute("data-osheet"), top: Math.round(r.top), bottom: Math.round(r.bottom), hTop: Math.round(hr.top), hH: Math.round(hr.height), vh: innerHeight, map: !!(hit && hit.closest(".leaflet-container")), t: h.textContent, box: getComputedStyle(el.querySelector(".mpbox")).display, sw: el.scrollWidth, vw: innerWidth }; });
  const s0 = await sh();
  ok(s0.stop === "min" && s0.box === "none" && s0.bottom >= s0.vh - 1 && s0.vh - s0.top < 110 && s0.map && /Medical plan/.test(s0.t) && s0.sw <= s0.vw + 1, "phone: the plan opens folded to a bar at the bottom with its status; the map fills the screen " + JSON.stringify(s0));
  if (OUT) await p.screenshot({ path: OUT + "/phone-sheet-map.png" });
  await p.tap('#medplan .osheet-h [data-osheet-go="half"]'); await p.waitForTimeout(300);
  const s1 = await sh();
  ok(s1.stop === "half" && Math.abs(s1.top - s1.vh / 2) < 10 && s1.box !== "none", "phone: Half pulls the plan up over half the screen " + JSON.stringify(s1));
  if (OUT) await p.screenshot({ path: OUT + "/phone-sheet-half.png" });
  await p.tap('#medplan .osheet-h [data-osheet-go="full"]'); await p.waitForTimeout(300);
  const s2 = await sh();
  ok(s2.stop === "full" && s2.top <= 1 && s2.bottom >= s2.vh - 1, "phone: Full shows the plan over the whole screen " + JSON.stringify(s2));
  if (OUT) await p.screenshot({ path: OUT + "/phone-sheet-full.png" });
  await p.tap('#medplan .osheet-h [data-osheet-go="min"]'); await p.waitForTimeout(300);
  ok((await sh()).stop === "min", "phone: Map folds it back to the bar");
  /* a drag up on the bar pulls the plan up to the nearest stop */
  const hb = await p.evaluate(() => { const r = document.querySelector("#medplan .osheet-h .osh-t").getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; });
  await p.mouse.move(hb.x, hb.y); await p.mouse.down(); await p.mouse.move(hb.x, hb.y - 150, { steps: 6 }); await p.mouse.move(hb.x, 420, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(350);
  const s3 = await sh();
  ok(s3.stop === "half", "phone: dragging the bar up settles on Half " + JSON.stringify(s3));
  await p.click('#medplan [data-mp="dock"]'); await p.waitForTimeout(150);
  ok(!errors.length, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- Postpass answers: the plan reads hospitals and U.S. posts from it; the wide-radius extras stay on Overpass ----------
{
  const { ctx, p, errors, calls } = await open({ viewport: { width: 1400, height: 900 } }, { postpass: true, overpassFails: true });
  await p.evaluate((P) => window.TSAP.areaApi.setArea(P), square(C0, 0.02));
  await medBtn(p);
  await p.waitForFunction(() => { const t = document.querySelector("#mp-fac table"); return t && /Near Hospital/.test(document.getElementById("mp-fac").textContent); }, null, { timeout: 25000 }).catch(() => {});
  await p.waitForFunction(() => /Test Air Rescue/.test((document.getElementById("mp-mev") || {}).textContent || ""), null, { timeout: 25000 }).catch(() => {});
  const fac = await p.textContent("#mp-fac"), sql = (calls.ppSql || []).join("\n");
  ok(/Near Hospital/.test(fac) && !/could not be reached/.test(fac), "postpass: hospitals come from Postpass " + fac.slice(0, 200));
  ok(/Test Air Rescue/.test(await p.textContent("#mp-mev")), "postpass: the air rescue base still shows (extras from Overpass)");
  ok(calls.overpass === 0 && calls.overpassX === 1 && !calls.overpassP, "postpass: Overpass is asked only for the extras when Postpass answers " + JSON.stringify(calls).slice(0, 300));
  ok(/postpass_pointpolygon/.test(sql) && /ST_DWithin\(geom::geography/.test(sql) && /'hospital'/.test(sql) && !/'air_rescue_service'/.test(sql), "postpass: SQL asks by true distance, no wide-radius extras scan");
  ok(!errors.length, "postpass: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- OSAP's stored copy covers the area: Overpass is not asked, and when it is down the plan still lists hospitals ----------
{
  const { ctx, p, errors, calls } = await open({ viewport: { width: 1400, height: 900 } }, { overpassFails: true, medfac: MF_ALL });
  await p.evaluate((P) => window.TSAP.areaApi.setArea(P), square(C0, 0.02));
  await medBtn(p);
  await p.waitForFunction(() => { const t = document.querySelector("#mp-fac table"); return t && /min/.test(document.getElementById("mp-fac").textContent); }, null, { timeout: 20000 });
  const fac = await p.textContent("#mp-fac");
  ok(/Sourced Trauma Centre/.test(fac) && /Far North Hospital/.test(fac) && /Trauma Test Hospital/.test(fac) && /Community Health Centre 7/.test(fac), "stored: hospitals and clinics from the stored copy");
  ok(/From OSAP's stored copy of OpenStreetMap \(2026-09-30\)/.test(fac) && !/could not be reached/.test(fac), "stored: says where the list came from, with its date");
  ok(calls.overpass === 0, "stored: Overpass is not asked when the stored copy covers every country in reach (" + calls.overpass + ")");
  ok(/name withheld/.test(fac) && !/Somchai/.test(await p.textContent("#medplan")), "stored: the doctor-named clinic stays withheld");
  ok(await p.evaluate(() => !!document.querySelector('#mp-fac [data-mp="live"]')), "stored: offers a live OpenStreetMap check");
  await p.click('#mp-fac [data-mp="live"]');
  await p.waitForFunction(() => /could not be reached/.test(document.getElementById("mp-fac").textContent) && document.querySelector("#mp-fac table"), null, { timeout: 20000 });
  ok(calls.overpass >= 1 && /Far North Hospital/.test(await p.textContent("#mp-fac")) && /stored copy/.test(await p.textContent("#mp-fac")), "stored: a failed live check keeps the stored list and says so " + calls.overpass + " " + (await p.textContent("#mp-fac")).slice(0, 300));
  ok(!errors.length, "stored: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const { ctx, p, errors, calls } = await open({ viewport: { width: 1400, height: 900 } }, { overpassFails: true, medfac: ["kh"] });
  await p.evaluate((P) => window.TSAP.areaApi.setArea(P), square(C0, 0.02));
  await medBtn(p);
  await p.waitForFunction(() => /does not yet cover/.test((document.getElementById("mp-fac") || {}).textContent || ""), null, { timeout: 25000 });
  const fac = await p.textContent("#mp-fac");
  ok(/Far North Hospital/.test(fac) && /does not yet cover Thailand: facilities there are missing/.test(fac) && !/Laos|Myanmar/.test(fac) && !/No hospital/.test(fac), "stored, partly: lists the stored hospitals and names the countries not yet stored: " + fac.slice(0, 400));
  ok(calls.overpass >= 1, "stored, partly: Overpass is asked for the rest");
  const tc = await p.evaluate(() => ["th", "de", "br", "ca", "pk", "af", "jp", "ir"].map((c) => window.OSAP_MEDPLAN._tcArea(c)).join(","));
  ok(tc === "pac,ea,la,la,ea,,pac,ea", "stored, partly: TRICARE areas follow the page's own descriptions, none where it names nothing: " + tc);
  const cn = await p.evaluate(() => [window.OSAP_MEDPLAN._ccNear([15.89442, 100.11841], 150000).map((c) => c.id), window.OSAP_MEDPLAN._ccNear([18.8, 100.8], 150000).map((c) => c.id)]);
  ok(cn[0].includes("th") && !cn[0].includes("la") && cn[1].includes("la"), "stored, partly: countries in reach follow their borders, not bounding boxes (Nakhon Sawan " + cn[0] + "; Nan " + cn[1] + ")");
  ok(!errors.length, "stored, partly: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- blood banks, chambers and air rescue from OSAP's stored copy (owner 2026-10-03: "could not be looked up", Overpass timed out) ----------
{
  const { ctx, p, errors, calls } = await open({ viewport: { width: 1400, height: 900 } }, { xFails: true, medfac: MF_ALL, medfacX: MF_ALL });
  await p.evaluate((P) => window.TSAP.areaApi.setArea(P), square(C0, 0.02));
  await medBtn(p);
  await p.waitForFunction(() => /Test National Blood Centre/.test((document.getElementById("mp-fac") || {}).textContent || ""), null, { timeout: 25000 }).catch(() => {});
  const f = await p.textContent("#mp-fac"), bl = f.slice(f.indexOf("Nearest blood bank")), mev = await p.textContent("#mp-mev");
  ok(/Test National Blood Centre/.test(bl) && /Test Donation Room/.test(bl) && /Test Hyperbaric Centre/.test(bl) && /Test Air Rescue/.test(mev) && !/could not be looked up|could not be read/.test(f + mev), "stored extras: blood services, the chamber and the air rescue base come from the stored copy while live Overpass is down " + bl.slice(0, 300));
  ok(/From OSAP's stored copy of OpenStreetMap \(2026-09-30\)/.test(bl), "stored extras: says they come from the stored copy, with its date");
  ok(calls.overpassX === 0 && calls.medfacX >= 1, "stored extras: no live extras request when the copy covers every country within 500 km " + JSON.stringify(calls));
  ok(!errors.length, "stored extras: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  /* only Thailand's extras are stored and the live check fails: Thailand's are listed, the countries missing are named */
  const { ctx, p, errors, calls } = await open({ viewport: { width: 1400, height: 900 } }, { xFails: true, medfac: MF_ALL, medfacX: ["th"] });
  await p.evaluate((P) => window.TSAP.areaApi.setArea(P), square(C0, 0.02));
  await medBtn(p);
  await p.waitForFunction(() => /does not yet cover/.test((document.getElementById("mp-fac") || {}).textContent || ""), null, { timeout: 60000 }).catch(() => {});
  const f = await p.textContent("#mp-fac"), bl = f.slice(f.indexOf("Nearest blood bank"));
  ok(/Test National Blood Centre/.test(bl) && /Test Hyperbaric Centre/.test(bl) && /stored copy does not yet cover [A-Z][a-z]+.* and the live OpenStreetMap check failed/.test(bl) && !/could not be looked up/.test(bl), "stored extras, partly: lists what is stored and names the countries not yet stored " + bl.slice(0, 500));
  ok(calls.overpassX >= 1, "stored extras, partly: Overpass is asked for the rest " + JSON.stringify(calls));
  ok(!errors.length, "stored extras, partly: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- print view on an iPhone-sized screen: the plan is one long page the phone prints in full ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, { medfac: MF_ALL });
  await p.evaluate((P) => window.TSAP.areaApi.setArea(P), square(C0, 0.02));
  await p.evaluate(() => { const b = document.getElementById("atk-tools"); if (b && b.classList.contains("folded")) b.querySelector('[data-atk="fold"]').click(); });
  await medBtn(p);
  await p.waitForFunction(() => document.querySelectorAll("#mp-rt h4").length === 3 && !/Working out the route/.test(document.getElementById("mp-rt").textContent), null, { timeout: 25000 });
  /* owner 2026-10-03: on a phone the role table was squeezed into three narrow columns, one word per line, Tertiary cut off */
  const rl = await p.evaluate(() => {
    const t = document.querySelector("#mp-pst table.mproles"), tw = t.getBoundingClientRect().width, cells = [...t.querySelectorAll("tbody td")];
    return { tw: Math.round(tw), vw: innerWidth, sw: document.getElementById("mp-pst").scrollWidth, cw: document.getElementById("mp-pst").clientWidth, n: cells.length,
      narrow: cells.filter((c) => c.getBoundingClientRect().width < tw * 0.85).length, labels: cells.slice(0, 3).map((c) => getComputedStyle(c, "::before").content).join(" "),
      head: getComputedStyle(t.querySelector("thead")).display };
  });
  ok(rl.n >= 12 && rl.narrow === 0 && rl.sw <= rl.cw + 1 && rl.tw <= rl.vw && rl.head === "none" && /Primary.*Secondary.*Tertiary/.test(rl.labels), "phone: Primary, Secondary and Tertiary stack full width with their labels, nothing cut off " + JSON.stringify(rl));
  if (OUT) await p.evaluate(() => document.querySelector("#mp-pst table.mproles").scrollIntoView());
  if (OUT) await p.screenshot({ path: OUT + "/phone-roles.png" });
  /* on a phone the export buttons fold behind Export, so the plan starts near the top */
  ok(await p.evaluate(() => { const b = document.querySelector('#medplan [data-mp="print"]'), x = document.querySelector('#medplan [data-mp="exp"]'); return !b.offsetParent && !!x.offsetParent && x.getAttribute("aria-expanded") === "false"; }), "phone: the export buttons fold behind one Export button");
  await p.tap('#medplan [data-mp="exp"]'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => !!document.querySelector('#medplan [data-mp="print"]').offsetParent && document.querySelector('#medplan [data-mp="exp"]').getAttribute("aria-expanded") === "true"), "phone: Export shows them");
  await p.click('#medplan [data-mp="print"]');
  await p.waitForFunction(() => /^data:image\/png/.test((document.getElementById("mpd-map") || {}).src || ""), null, { timeout: 20000 });
  await p.waitForTimeout(300);
  const ph = await p.evaluate(() => ({ flow: getComputedStyle(document.getElementById("brief")).position, h: document.documentElement.scrollHeight, vh: innerHeight, w: document.querySelector(".mpdoc").getBoundingClientRect().width, vw: innerWidth,
    img: document.getElementById("mpd-map").getBoundingClientRect().width, plan: getComputedStyle(document.getElementById("medplan")).display }));
  ok(ph.flow !== "fixed" && ph.h > 4 * ph.vh && ph.plan === "none", "phone print view: the plan is the page itself, in normal flow, so iPhone prints every page " + JSON.stringify(ph));
  ok(ph.w <= ph.vw && ph.img > 300 && ph.img <= ph.vw, "phone print view: fits the screen, map across the width");
  /* owner 2026-10-03: the iPhone printed or saved only page 1. Printing at phone width matches the phone layout, which pins
     html and body to one screen with overflow hidden; the print rules must let the report run its full length */
  await p.emulateMedia({ media: "print" });
  const pr = await p.evaluate(() => { const st = (e) => getComputedStyle(e); return { ho: st(document.documentElement).overflowY, bo: st(document.body).overflowY, bh: document.body.getBoundingClientRect().height,
    h: document.documentElement.scrollHeight, vh: innerHeight, phone: document.documentElement.classList.contains("phone"), last: /Sources and fingerprint/.test(document.getElementById("brief").textContent) }; });
  ok(pr.ho === "visible" && pr.bo === "visible" && pr.bh > 4 * pr.vh && pr.h > 4 * pr.vh && pr.last, "phone print: html and body run the full length of the plan, so every page prints " + JSON.stringify(pr));
  await p.emulateMedia({ media: "screen" });
  if (OUT) await p.screenshot({ path: OUT + "/phone-print-view.png", fullPage: true });
  /* owner 2026-10-10: on his iPhone the CONOP's data-age table ran off the left of the screen and its From column wrapped a few
     letters a line. Every print-view table stacks as labelled cards on a phone: nothing past the screen edge, no squeezed cells */
  for (const mode of ["print", "printc"]) {
    await p.click("#mpd-close"); await p.click('#medplan [data-mp="' + mode + '"]');
    await p.waitForFunction(() => /^data:image\/png/.test((document.getElementById("mpd-map") || {}).src || ""), null, { timeout: 20000 });
    await p.waitForTimeout(300);
    const st = await p.evaluate(() => {
      const vw = innerWidth, d = document.querySelector("#brief .mpdoc"), T = [...d.querySelectorAll("table")];
      const out = [...d.querySelectorAll("table, td, th, td *")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.left < -1 || b.right > vw + 1); }).map((e) => e.tagName + ":" + e.textContent.slice(0, 30));
      const cells = [...d.querySelectorAll("td")].filter((c) => c.offsetParent && c.textContent.trim().length > 12);
      const narrow = cells.filter((c) => (c.querySelector(".mpcv") || c).getBoundingClientRect().width < 120).map((c) => c.textContent.slice(0, 30));
      const age = d.querySelector("table.mpage"), td = age && age.querySelector("td[data-l=From]");
      return { n: T.length, flat: T.filter((t) => getComputedStyle(t.querySelector("thead") || t).display !== "none" && t.tHead).length, out: out.slice(0, 5), nOut: out.length, narrow: narrow.slice(0, 5), nNarrow: narrow.length,
        age: !!age, from: td ? getComputedStyle(td, "::before").content : "", top: getComputedStyle(document.getElementById("brief")).paddingTop };
    });
    ok(st.n > 3 && st.flat === 0 && st.nOut === 0 && st.nNarrow === 0 && st.age && /From/.test(st.from), "phone " + mode + ": every table stacks as labelled cards, nothing off the screen and no squeezed column " + JSON.stringify(st));
  }
  await p.click("#mpd-close");
  await p.evaluate(() => document.querySelector('#mp-fac [data-mp-assess]').click());
  await p.waitForFunction(() => /^data:image\/png/.test((document.getElementById("mpa-map") || {}).src || ""), null, { timeout: 20000 });
  await p.waitForTimeout(300);
  const pa = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth, w: document.querySelector(".mpdoc").getBoundingClientRect().width, img: document.getElementById("mpa-map").getBoundingClientRect().width, flow: getComputedStyle(document.getElementById("brief")).position }));
  ok(pa.sw <= pa.vw + 1 && pa.w <= pa.vw && pa.img > 300 && pa.flow !== "fixed", "phone assessment: fits the screen with no sideways scroll, map across the width " + JSON.stringify(pa));
  if (OUT) await p.screenshot({ path: OUT + "/phone-assessment.png", fullPage: true });
  ok(!errors.length, "phone print view: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- hospitals' own websites (build prompt phase 6) ----------
const WEB = { schema: "osap-hospital-web/1", cc: "th", read_at: "2026-10-03T07:48:05Z", facilities: [
  { key: "osm:w2", osm: "w2", sof: "", name: "Near Hospital", lat: 13.76, lon: 100.51, website: "https://near.example.org/",
    caps: { "dx.ct": [{ url: "https://near.example.org/ct", title: "CT", excerpt: "CT scanner open 24 hours", observed: "2026-10-03", sha256: "a".repeat(64) }] } },
  { key: "osm:n99", osm: "n99", sof: "", name: "Website Only Hospital", lat: 13.73, lon: 100.52, website: "https://wo.example.org/",
    caps: { "ed.24_7": [{ url: "https://wo.example.org/er", title: "ER", excerpt: "Emergency room open 24 hours <b>x</b>", observed: "2026-10-03", sha256: "b".repeat(64) }],
      "cc.icu": [{ url: "https://wo.example.org/icu", title: "ICU", excerpt: "\u0e2b\u0e2d\u0e1c\u0e39\u0e49\u0e1b\u0e48\u0e27\u0e22\u0e2b\u0e19\u0e31\u0e01 12 \u0e40\u0e15\u0e35\u0e22\u0e07", excerpt_en: "Intensive care ward, 12 beds", mt: "MADLAD-400 (Google open model, run in the refresh job)", observed: "2026-10-03", sha256: "9".repeat(64) }] } }] };
{
  const { ctx, p, errors } = await open({ viewport: { width: 1400, height: 900 } }, { medfac: MF_ALL, web: WEB });
  await p.evaluate((P) => window.TSAP.areaApi.setArea(P), square(C0, 0.02));
  await openPlan(p);
  ok(/Website Only Hospital/.test(await p.textContent("#mp-fac")), "websites: a hospital documented only by its own website is listed");
  ok(/Hospitals' own websites, read automatically/.test(await p.textContent("#mp-src")) && /read 2026-10-03, 2 hospitals/.test(await p.textContent("#mp-src")), "websites: the sources list names the website reading and its date");
  await p.click('#mp-fac tr:has-text("Near Hospital") [data-mp-assess]');
  await p.waitForFunction(() => /Capability flags/.test((document.getElementById("brief") || {}).textContent || ""), null, { timeout: 20000 });
  const b = await p.textContent("#brief");
  ok(/CT scanner open 24 hours/.test(b) && /Near Hospital website/.test(b) && /hospital website text \(automatic match\)/.test(b) && /aaaaaaaaaaaa/.test(b), "websites: the assessment quotes the hospital's page, names it and shows the evidence SHA-256");
  ok(/REPORTED/.test(b) && !/CONFIRMED|VERIFIED<\/b>, confidence MODERATE · <a[^>]*near\.example/.test(b), "websites: a hospital's own claim is reported, never confirmed");
  await p.click("#mpa-close");
  await p.click('#mp-fac tr:has-text("Website Only Hospital") [data-mp-assess]');
  await p.waitForFunction(() => /Capability flags/.test((document.getElementById("brief") || {}).textContent || ""), null, { timeout: 20000 });
  ok(await p.evaluate(() => !document.querySelector("#brief b b") && /<b>x<\/b>/.test(document.getElementById("brief").textContent)), "websites: quoted page text is shown as text, never as markup");
  /* owner 2026-10-04 "Machine translation is failing": a Thai quote reads in English, says it is machine translated and by what, and keeps the original */
  const bt = await p.textContent("#brief");
  ok(/\u201cIntensive care ward, 12 beds\u201d \(machine translated, MADLAD-400 \(Google open model, run in the refresh job\); original: \u201c\u0e2b\u0e2d\u0e1c\u0e39\u0e49\u0e1b\u0e48\u0e27\u0e22\u0e2b\u0e19\u0e31\u0e01 12 \u0e40\u0e15\u0e35\u0e22\u0e07\u201d\)/.test(bt), "websites: a Thai quote shows its English machine translation, the tool and the original " + (bt.match(/Intensive care ward[^\u00b7]{0,200}/) || [""])[0]);
  await p.click("#mpa-close");
  ok(!errors.length, "websites: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const { ctx, p, errors } = await open({ viewport: { width: 1400, height: 900 } }, { medfac: MF_ALL, web: "fail" });
  await p.evaluate((P) => window.TSAP.areaApi.setArea(P), square(C0, 0.02));
  await openPlan(p);
  const src = await p.textContent("#mp-src");
  ok(/Hospitals' own websites, read automatically/.test(src) && /not read: HTTP 503/.test(src) && /Near Hospital/.test(await p.textContent("#mp-fac")), "websites: an unreadable file is reported as not read and the plan still lists hospitals");
  ok(!errors.length, "websites down: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- official hospital records, Thailand (build prompt phase 7) ----------
const HA_SRC = { name: "HA Thailand open data: test", page: "https://data.ha.or.th/dataset/test", url: "", licence: "CC BY", last_modified: "" };
const GOVDOC = { schema: "osap-th-registry/1", cc: "th", built: "2026-10-03T10:00:00Z", source_type: "government_registry",
  sources: { hospital: HA_SRC, accreditation: HA_SRC, pdsc: Object.assign({}, HA_SRC, { name: "HA Thailand open data: certifications test" }), level: HA_SRC }, hospitals: [
  { hcode: "99001", name_th: "\u0e42\u0e23\u0e07\u0e1e\u0e22\u0e32\u0e1a\u0e32\u0e25\u0e43\u0e01\u0e25\u0e49\u0e17\u0e14\u0e2a\u0e2d\u0e1a", name_en: "Near Hospital", province: "Testburi", health_region: "13", type_th: "\u0e23\u0e1e\u0e28.", type_en: "Regional hospital",
    kind: "hospital", beds_requested: 500, beds_open: 450, specialties_reported: "", level: "A", level_th: "A", level_en: "A (advanced: regional referral)",
    ha: { stage_th: "x", stage_en: "Advanced HA accreditation", accredited: true, from: "2025-01-01", to: "2028-12-31", note: "" },
    programs: [{ kind: "programme", name_th: "stroke-th <b>y</b>", name_en: "Stroke care", stage: "PDSC", from: "2025-02-01", to: "2028-01-31", caps: ["spec.stroke"], src: "pdsc" },
      { kind: "programme", name_th: "hip-th", name_en: "Hip fracture surgery in older people", stage: "PDSC", from: "2021-01-01", to: "2024-01-01", caps: ["surg.ortho"], src: "pdsc" }],
    lat: 13.76, lon: 100.51, osm: "w2", coord_basis: "OpenStreetMap entry with the same name", retrieved: "2026-10-03", sha256: "c".repeat(64) },
  { hcode: "99002", name_th: "x", name_en: "Sourced Trauma Centre", province: "Testburi", type_th: "x", type_en: "General hospital", kind: "hospital", beds_open: 120, level: "S", level_en: "S (standard: provincial)",
    ha: null, programs: [{ kind: "network", name_th: "er-th", name_en: "Emergency care system", stage: "HNC", from: "2025-01-01", to: "2029-01-01", caps: ["ed.basic"], src: "hnc" }],
    lat: 13.8002, lon: 100.5601, osm: "", coord_basis: "MOPH location", retrieved: "2026-10-03", sha256: "d".repeat(64) },
  { hcode: "99004", name_th: "z", name_en: "Moph Only Hospital", province: "Testburi", type_en: "General hospital", kind: "hospital", beds_open: 200, level: "M1", programs: [],
    lat: 13.765, lon: 100.515, osm: "", coord_basis: "MOPH location (CITIZENinfo 2020) for the same name in the same province", retrieved: "2026-10-03", sha256: "f".repeat(64) },
  { hcode: "99003", name_th: "y", name_en: "Unplaced Hospital", province: "Testburi", kind: "hospital", programs: [], lat: null, lon: null, osm: "", coord_basis: "not placed", retrieved: "2026-10-03", sha256: "e".repeat(64) }] };
{
  const { ctx, p, errors } = await open({ viewport: { width: 1400, height: 900 } }, { medfac: MF_ALL, gov: GOVDOC });
  await p.evaluate((P) => window.TSAP.areaApi.setArea(P), square(C0, 0.02));
  await openPlan(p);
  const src = await p.textContent("#mp-src");
  ok(/Official hospital records \(HA Thailand open data\)/.test(src) && /built 2026-10-03, 4 hospitals, 3 placed on the map; 3 in this plan/.test(src), "official records: the sources list names the registry, its date, the placed count and how many plan hospitals it covers " + src.slice(0, 300));
  /* owner 2026-10-08 (fix 2): an official hospital OpenStreetMap lacks joins the plan at its MOPH location, and says so */
  const fac0 = await p.textContent("#mp-fac");
  ok(/Moph Only Hospital/.test(fac0) && /Official record, not in OpenStreetMap; location: MOPH location \(CITIZENinfo 2020\)/.test(fac0) && (fac0.match(/Sourced Trauma Centre/g) || []).length >= 1 && !/Unplaced Hospital/.test(fac0),
    "official records: a hospital placed only by its MOPH location is in the plan, labelled with where its location comes from; an unplaced one is not");
  await p.click('#mp-fac tr:has-text("Near Hospital") [data-mp-assess]');
  await p.waitForFunction(() => /Capability flags/.test((document.getElementById("brief") || {}).textContent || ""), null, { timeout: 20000 });
  const b = await p.textContent("#brief"), h = await p.innerHTML("#brief");
  ok(/Official record/.test(b) && /99001/.test(b) && /Regional hospital/.test(b) && /A \(advanced: regional referral\)/.test(b) && /450 open, 500 registered/.test(b) && /Advanced HA accreditation \(x\), 2025-01-01 to 2028-12-31/.test(b), "official records: the assessment shows the H code, type, MOPH level, beds and HA accreditation");
  ok(/Stroke care/.test(b) && /Hip fracture surgery in older people[^<]*2021-01-01 to 2024-01-01 expired/.test(b), "official records: certified programmes are listed and a past end date reads expired");
  ok(/<th scope="row">Stroke<\/th><td><span class="mpgrade mpg-v2"[^>]*>V2 Official source<\/span> <b>VERIFIED<\/b>, confidence HIGH/.test(h) && /HA Thailand open data: certifications test/.test(b) && /cccccccccccc/.test(b), "official records: a current certificate makes its capability VERIFIED at HIGH confidence, with the source and SHA-256");
  ok(/<th scope="row">Orthopedic surgery<\/th><td><span class="mpgrade mpg-v2"[^>]*>V2 Official source<\/span> <b>REPORTED<\/b>, confidence LOW · available now: <b>UNKNOWN<\/b> \(no planner's check\) · <a[^>]*>[^<]*<\/a> <code>[^<]*expired/.test(h), "official records: an expired certificate leaves its capability REPORTED at LOW confidence, marked expired");
  ok(!/<th scope="row">Cardiac catheterization<\/th><td><b>(VERIFIED|NOT_AVAILABLE)/.test(h), "official records: no certificate is never read as no capability");
  /* owner 2026-10-04: official status counts, as INFERRED and named, for what the status stands for */
  const rowOf = (n) => (h.match(new RegExp('<th scope="row">' + n + '</th>[\\s\\S]*?</tr>')) || [""])[0];
  ok(/INFERRED/.test(rowOf("CT")) && /inferred from the official record: MOPH service level A \(regional referral\), H code 99001/.test(rowOf("CT")) && /INFERRED/.test(rowOf("Emergency operating room")) && !/INFERRED/.test(rowOf("Stroke")) && !/INFERRED/.test(rowOf("Neurosurgery")),
    "official status: a level A hospital's Secondary capabilities are INFERRED from the official record and say so; a certificate stays VERIFIED and nothing else is added " + JSON.stringify(["CT", "Emergency operating room", "Stroke", "Neurosurgery"].map((n) => rowOf(n).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 110))));
  ok(await p.evaluate(() => { const f = window.OSAP_MEDPLAN._roles().filter((x) => x.casualty_category === "cat.major_trauma" && x.role === "secondary")[0]; return !!f.choice; }), "official status: with the official record, a Secondary is found");
  ok(/450 open \(official record, H code 99001\)/.test(b) && /teaching or referral hospital: MOPH service level A/.test(b), "official records: beds open and the MOPH level A referral status come from the official record");
  ok(await p.evaluate(() => !document.querySelector("#brief b b") && /<b>y<\/b>/.test(document.getElementById("brief").textContent)), "official records: registry text is shown as text, never as markup");
  await p.click("#mpa-close");
  /* owner 2026-10-06 (King Narai, level S, credited with an emergency department only): what the MOPH says each service level
     has is INFERRED, named and linked; owner 2026-10-08 ("an unverified T5 is not good"): the Service Plan rooms per level add
     X-ray, blood bank, CT and burn unit from level S, so a level S hospital reads T3; neurosurgery stays unknown */
  ok(/MOPH Service Plan hospital levels/.test(src) && /MOPH health KPI 046\.2/.test(src) && /hospital level criteria \(ICU, OR from level M2 up\)/.test(src) && /MOPH Service Plan 2555 rooms and beds per hospital level/.test(src), "MOPH levels: the four government sources are in the sources list");
  await p.click('#mp-fac tr:has-text("Sourced Trauma Centre") [data-mp-assess]');
  await p.waitForFunction(() => /Capability flags/.test((document.getElementById("brief") || {}).textContent || "") && /Sourced Trauma Centre/.test(document.getElementById("brief").textContent), null, { timeout: 20000 });
  const hS = await p.innerHTML("#brief"), rowS = (n) => (hS.match(new RegExp('<th scope="row">' + n + '</th>[\\s\\S]*?</tr>')) || [""])[0];
  ok(/INFERRED/.test(rowS("General surgeon")) && /MOPH service level S, H code 99002; level S: specialists in every major and secondary branch/.test(rowS("General surgeon")) && /INFERRED/.test(rowS("Orthopedic surgery")) && /INFERRED/.test(rowS("Anesthesia")) &&
    /INFERRED/.test(rowS("Emergency operating room")) && /operating room within 60 minutes/.test(rowS("Emergency operating room")) && /INFERRED/.test(rowS("ICU")) && /ICU and operating theater are level criteria from M2 up/.test(rowS("ICU")) &&
    /INFERRED/.test(rowS("Blood bank")) && /Service Plan rooms for level S \(general hospital, 300-500 beds\)/.test(rowS("Blood bank")) && /INFERRED/.test(rowS("CT")) && /1 CT room/.test(rowS("CT")) &&
    /INFERRED/.test(rowS("X-ray")) && /INFERRED/.test(rowS("Burn care")) && !/INFERRED/.test(rowS("Neurosurgery")) && !/INFERRED/.test(rowS("Mechanical ventilation")),
    "MOPH levels: a level S hospital gets surgery, orthopaedics, anaesthesia, emergency theatre, ICU, X-ray, blood bank, CT and burn unit as INFERRED with the reason; neurosurgery and ventilation stay unknown " + JSON.stringify(["General surgeon", "Emergency operating room", "ICU", "Blood bank", "CT"].map((n) => rowS(n).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 150))));
  ok(/Observed T3 selective definitive trauma \(inferred\)/.test(hS), "MOPH levels: with the Service Plan rooms, a level S hospital reads as observed T3, not T5");
  await p.click("#mpa-close");
  /* owner 2026-10-06 ("We NEED to know about air medevac"): the documented service, how to request it and its source */
  await p.waitForFunction(() => /Thai Sky Doctor/.test((document.getElementById("mp-mev") || {}).textContent || "") && /Thai Sky Doctor/.test((document.getElementById("mp-conop") || {}).textContent || ""), null, { timeout: 20000 }).catch(() => {});
  const airT = await p.evaluate(() => ({ mev: document.getElementById("mp-mev").textContent, tel: !!document.querySelector('#mp-mev a[href="tel:1669"]'), href: !!document.querySelector('#mp-mev a[href="https://thailand.go.th/issue-focus-detail/001_07_002-2"]'),
    conop: document.getElementById("mp-conop").textContent, src: document.getElementById("mp-src").textContent }));
  ok(/Air medevac service documented for this country/.test(airT.mev) && /Thai Sky Doctor \(National Institute for Emergency Medicine, NIEM\)/.test(airT.mev) && airT.tel && airT.href && /can be made using the 1669 system/.test(airT.mev),
    "air: section 4 names Thai Sky Doctor, a tap-to-call 1669, the government source and its words");
  ok(/NOT CONFIRMED/.test(airT.conop) && /Request: Thai Sky Doctor .*call 1669 \(documented service, not confirmed for this mission\)/.test(airT.conop) && /Air MEDEVAC provider not confirmed: request Thai Sky Doctor/.test(airT.conop),
    "air: the CONOP card says who to request and that it is not confirmed " + airT.conop.slice(airT.conop.indexOf("AIR"), airT.conop.indexOf("AIR") + 200));
  ok(/THAILAND\.GO\.TH \(Royal Thai Government\): Thai Sky Doctor/.test(airT.src), "air: the source is in the sources list with its record fingerprint");
  ok(!errors.length, "official records: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- road routing falls back to Valhalla, then to a labelled estimate ----------
{
  const { ctx, p, errors, calls } = await open({ viewport: { width: 1400, height: 900 } }, { osrmFails: true, medfac: MF_ALL });
  await p.evaluate((P) => window.TSAP.areaApi.setArea(P), square(C0, 0.02));
  await medBtn(p);
  await p.waitForFunction(() => /answered by valhalla1/.test((document.getElementById("mp-src") || {}).textContent || "") && /Valhalla Road/.test(document.getElementById("mp-rt").textContent), null, { timeout: 30000 });
  ok(/10 min/.test(await p.textContent("#mp-fac")) && calls.vhm === 1 && calls.vhr === 3, "routing: OSRM down, Valhalla gives drive times and routes " + JSON.stringify(calls));
  ok(!errors.length, "routing: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const { ctx, p, errors } = await open({ viewport: { width: 1400, height: 900 } }, { osrmFails: true, vhFails: true, medfac: MF_ALL });
  await p.evaluate((P) => window.TSAP.areaApi.setArea(P), square(C0, 0.02));
  await medBtn(p);
  await p.waitForFunction(() => /\(estimate\)/.test((document.getElementById("mp-fac") || {}).textContent || ""), null, { timeout: 40000 });
  const fac = await p.textContent("#mp-fac");
  ok(/No road router answered/.test(fac) && /straight line × 1\.4 at 50 km\/h/.test(fac) && /golden hour/i.test(fac), "routing: no router at all gives labelled estimates and golden-hour badges");
  ok(/Primary/.test(await p.textContent("#mp-pst")), "routing: the picks still stand on estimated times");
  ok(!errors.length, "routing estimate: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- the live lookup down, OSAP's own list in hand: the card at the top keeps the hospitals the plan picked (nightly 2026-12-29) ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, { overpassFails: true });
  await p.evaluate((P) => window.TSAP.areaApi.setArea(P), square(C0, 0.02));
  /* what the card and the CONOP status say at every step while the plan is built */
  await p.evaluate(() => { window.__q = []; window.__c = []; setInterval(() => { const q = document.getElementById("mp-quick"), c = document.querySelector("#mp-conop .mpcgrid > .wide"), put = (L, x) => { if (x && L[L.length - 1] !== x) L.push(x); };
    put(window.__q, q && q.textContent); put(window.__c, c && c.textContent); }, 50); });
  await medBtn(p);
  await p.waitForFunction(() => /Trauma Test Hospital/.test((document.getElementById("mp-pst") || {}).textContent || "") && /AMBER|RED|GREEN/.test((document.querySelector("#mp-conop .mpvs") || {}).textContent || ""), null, { timeout: 40000 });
  const g = await p.evaluate(() => ({ t: document.getElementById("mp-quick").textContent, q: window.__q, c: window.__c, roles: [...document.querySelectorAll("#mp-quick [data-mp-q]")].map((x) => x.dataset.mpQ), again: !!document.querySelector('#mp-quick [data-mp="retry"]') }));
  ok(/Some hospitals may be missing: the live map lookup failed, so this uses only OSAP's own researched hospitals/.test(g.t) && g.again && /Closest hospital.*Far North Hospital/.test(g.t) && ["Primary", "Secondary", "Tertiary"].every((r) => g.roles.includes(r)), "live lookup down: At a glance still shows the plan's hospitals and says some may be missing: " + g.t.slice(0, 160));
  ok(!/HTTP \d/.test(g.t) && !g.q.some((x) => /could not be read/.test(x)), "live lookup down: no server codes on the card, and it never says the list could not be read while it is being read");
  ok(g.c.some((x) => /Building the plan/.test(x)) && !g.c.some((x) => /blocking error/.test(x)), "CONOP summary: still reading reads as building, never as a red error " + JSON.stringify(g.c));
  if (OUT) { await p.evaluate(() => document.getElementById("mp-quick").scrollIntoView()); await p.screenshot({ path: OUT + "/phone-glance-partial.png" }); }
  ok(!errors.length, "live lookup down: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- every source down: the plan never says there is no hospital ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1400, height: 900 } }, { overpassFails: true });
  await p.evaluate(() => { const s = window.ASAP_SOF[window.TSAP.areaApi.cc || "th"]; s.hospitals = []; });
  await p.evaluate((P) => window.TSAP.areaApi.setArea(P), square(C0, 0.02));
  await medBtn(p);
  await p.waitForFunction(() => /lookup failed/.test((document.getElementById("mp-fac") || {}).textContent || ""), null, { timeout: 30000 });
  const t = await p.textContent("#medplan");
  ok(/does not mean there is no hospital/.test(t) && !/No hospital within/.test(t) && /No routes: the hospital lookup failed/.test(t), "all down: says the lookup failed, never that there is no hospital");
  await p.waitForFunction(() => /could not be read/.test(document.getElementById("mp-quick").textContent), null, { timeout: 15000 }).catch(() => {});
  const qd = await p.evaluate(() => { const q = document.getElementById("mp-quick"); return { t: q.textContent, tel: !!q.querySelector('a[href^="tel:"]'), again: !!q.querySelector('[data-mp="retry"]') }; });
  ok(/The hospital list could not be read\. This does not mean there is no hospital/.test(qd.t) && !/Finding the closest/.test(qd.t) && !/HTTP \d/.test(qd.t) && qd.tel && qd.again, "all down: the card at the top says so in plain words with the emergency number and Try again, not a spinner: " + qd.t);
  ok(!errors.length, "all down: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- the flow (owner 2026-11-21: "easier to use. Less wordy and more direct facts"; clinics, airfields and LZs not on by default) ----------
for (const dev of [{ name: "desktop", opts: { viewport: { width: 1400, height: 900 } } }, { name: "phone", opts: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } }]) {
  const { ctx, p, errors } = await open(dev.opts, { flow: true });
  await p.evaluate((P) => window.TSAP.areaApi.setArea(P), square(C0, 0.02)); await p.waitForTimeout(800);
  await medBtn(p);
  await p.waitForFunction(() => /Planned hospitals, major trauma/.test((document.getElementById("mp-quick") || {}).textContent || "") && document.querySelectorAll("#mp-quick [data-mp-q]").length >= 3, null, { timeout: 20000 });
  await p.waitForFunction(() => /via |by road/.test(document.getElementById("mp-quick").textContent) && /Chamber|chamber/.test(document.getElementById("mp-quick").textContent), null, { timeout: 15000 }).catch(() => {});
  const q = await p.evaluate(() => { const el = document.getElementById("mp-quick"), D = [...document.querySelectorAll("#medplan details.mpsec")];
    return { t: el.textContent, steps: [...el.querySelectorAll(".mpqs > li > .mpqh")].map((x) => x.firstChild.textContent.trim()), open: D.filter((d) => d.open).map((d) => d.dataset.sec), n: D.length,
      roles: [...el.querySelectorAll("[data-mp-q]")].map((x) => x.dataset.mpQ), links: el.querySelectorAll("a[href^='http']").length, top: el.getBoundingClientRect().top - document.querySelector("#medplan .mpbox").getBoundingClientRect().top,
      chips: [...document.querySelectorAll("#mp-layers [data-mp-lyr]")].map((b) => b.getAttribute("data-mp-lyr") + ":" + b.getAttribute("aria-pressed")), mk: [...document.querySelectorAll(".mpicon")].map((m) => m.textContent) }; });
  ok(JSON.stringify(q.steps) === JSON.stringify(["Closest hospital", "Most capable in reach", "Planned hospitals, major trauma", "Routes", "CASEVAC PACE", "Evacuation"]), dev.name + " flow: the card walks closest, most capable, planned hospitals, routes, PACE, evacuation " + JSON.stringify(q.steps));
  ok(/Closest hospital.*Far North Hospital/.test(q.t) && /Most capable in reach.*Trauma Test Hospital.*Trauma Level I/.test(q.t), dev.name + " flow: closest and most capable are named with their facts " + q.t.slice(0, 400));
  ok(["Primary", "Secondary", "Tertiary"].every((r) => q.roles.includes(r)) && /\d+(\.\d)? km by road · \d+ min drive/.test(q.t) && /~\d+ min air estimate/.test(q.t) && /Blood (bank documented|listed|not documented)/.test(q.t), dev.name + " flow: each planned hospital has distance, drive, flight and blood in one line");
  ok(/tel:/.test(await p.innerHTML("#mp-quick")) && /No published phone|emergency|\(/.test(q.t), dev.name + " flow: a published phone is a call link, else the card says none is published");
  ok(/Test Hyperbaric Centre/.test(q.t) && /Test National Blood Centre/.test(q.t) && /1669/.test(q.t) && q.links >= 3, dev.name + " flow: chamber, blood, the emergency number and the air base are listed, each with its source link (" + q.links + " links)");
  ok(/P Ground ambulance, call 1669/.test(q.t) && /Suggested from this plan, not set by you/.test(q.t), dev.name + " flow: CASEVAC PACE is a labelled suggestion until the planner sets it");
  ok(JSON.stringify(q.open.sort()) === JSON.stringify(["pst", "rt"]) && q.n >= 14, dev.name + " flow: only the hospitals and routes sections start unfolded " + JSON.stringify(q.open));
  ok(["cl", "air", "bl", "dc", "em"].every((g) => !q.chips.some((c) => c.startsWith(g + ":true"))) && ["poi:true", "mtf:true", "rt:true"].every((c) => q.chips.includes(c)) && !q.mk.some((t) => /^(C|L|A|M|B|D|E)\d/.test(t)) && q.mk.some((t) => /^(PRI|SEC|TER)$/.test(t)), dev.name + " flow: clinics, landing sites, ambulance, blood and chambers start off the map; injury point, planned hospitals and routes on " + JSON.stringify(q.chips) + " " + JSON.stringify(q.mk));
  await p.click('#mp-quick [data-mp-sec="ems"]'); await p.waitForTimeout(400);
  ok(await p.evaluate(() => document.querySelector('#medplan details[data-sec="ems"]').open && JSON.parse(localStorage.getItem("osap-medplan-open")).ems === 1), dev.name + " flow: Contacts unfolds section 4 and remembers it");
  await p.click('#mp-quick [data-mp-sec="pst"]'); await p.waitForTimeout(400);
  ok(await p.evaluate(() => document.activeElement && document.activeElement.matches("[data-mp-sel]")), dev.name + " flow: Change goes to the hospital choice");
  /* easy to read: Close stays on the title's row, Set is beside Pick on map, the sentences under a casualty type are not in capitals,
     and the Secondary and Tertiary badges stand out from a dark page */
  const rd = await p.evaluate(() => { const R = (q) => document.querySelector("#medplan " + q).getBoundingClientRect(), mid = (r) => r.top + r.height / 2, h = R(".mphead h2"), c = R('[data-mp="close"]'), subs = [...document.querySelectorAll("#medplan th .sub")];
    document.documentElement.setAttribute("data-map", "dark"); const bg = getComputedStyle(document.querySelector("#medplan .mprole.r-sec")).backgroundColor; document.documentElement.removeAttribute("data-map");
    return { close: Math.round(Math.abs(mid(h) - mid(c))), closeW: Math.round(innerWidth - c.right), set: Math.round(Math.abs(mid(R('[data-mp="pick"]')) - mid(R('[data-mp="setpoi"]')))), subs: subs.length, caps: subs.filter((x) => getComputedStyle(x).textTransform !== "none").length, bg }; });
  ok(rd.close < 12 && rd.closeW >= 0 && rd.set < 3 && rd.subs > 0 && !rd.caps && rd.bg === "rgb(74, 85, 99)", dev.name + " flow: Close on the title's row, Set beside Pick on map, no sentence in capitals, badges visible in the dark " + JSON.stringify(rd));
  if (OUT) {
    await p.evaluate(() => { const b = document.querySelector("#medplan .mpbox"); (b.scrollHeight > b.clientHeight ? b : document.getElementById("medplan")).scrollTop = 0; }); await p.screenshot({ path: OUT + "/" + dev.name + "-flow-top.png" });
    await p.evaluate(() => document.getElementById("mp-quick").scrollIntoView()); await p.screenshot({ path: OUT + "/" + dev.name + "-flow.png" });
    await p.evaluate(() => document.documentElement.setAttribute("data-map", "dark")); await p.waitForTimeout(200); await p.screenshot({ path: OUT + "/" + dev.name + "-flow-dark.png" });
    await p.evaluate(() => document.documentElement.removeAttribute("data-map"));
  }
  /* edit on the map (owner 2026-11-21): a hospital's mark opens a card to make it Primary, Secondary or Tertiary, or turn it off */
  if (dev.name === "desktop") {
    await p.click('#mp-layers [data-mp-lyr="oh"]'); await p.waitForTimeout(300);
    const nearMk = await p.evaluate(() => { const m = [...document.querySelectorAll(".mpicon")].find((x) => /^H\d+$/.test(x.textContent) && /Near Hospital/.test(x.closest(".leaflet-marker-icon") ? "" : "") || false); return [...document.querySelectorAll(".mpicon")].filter((x) => /^H\d+$/.test(x.textContent.trim())).length; });
    ok(nearMk >= 1, "map edit: Other hospitals puts the hospitals outside the plan on the map (" + nearMk + ")");
    const opened = await p.evaluate(() => { const L = window.__asapMap; let hit = null; L.eachLayer((l) => { if (!hit && l.getPopup && l.getPopup() && l.getTooltip && /Near Hospital/.test(String(l.getTooltip().getContent()))) hit = l; }); if (hit) hit.openPopup(); return !!hit; });
    await p.waitForTimeout(200);
    const pop = await p.evaluate(() => { const c = document.querySelector(".mppop .mpedit"); return c ? { t: c.textContent, b: [...c.querySelectorAll("[data-mpe]")].map((b) => b.dataset.mpe) } : null; });
    ok(opened && pop && /Near Hospital/.test(pop.t) && /Not in the plan/.test(pop.t) && ["primary", "secondary", "tertiary", "off"].every((k) => pop.b.includes(k)), "map edit: the hospital's card offers Primary, Secondary, Tertiary and Turn off " + JSON.stringify(pop));
    await p.evaluate(() => document.querySelector('.mppop [data-mpe="primary"]').click()); /* the undocked plan covers the map on a desktop; docked or folded it is pressed by hand */ await p.waitForTimeout(800);
    const ed = await p.evaluate(() => ({ sel: (JSON.parse(localStorage.getItem("osap-medplan-sites-th") || "[]").map((x) => x.v && x.v.mtfsel).filter(Boolean)[0]) || JSON.parse(localStorage.getItem("osap-medplan-th") || "{}").mtfsel || null, q: document.querySelector('#mp-quick [data-mp-q="Primary"]').textContent, pop: !!document.querySelector(".mppop .mpedit") }));
    ok(ed.sel && ed.sel.primary && /Near Hospital/.test(ed.sel.primary.name) && ed.sel.primary.computed && /Far North/.test(ed.sel.primary.computed.name) && /Your choice/.test(ed.q) && /Near Hospital/.test(ed.q) && !ed.pop, "map edit: Primary makes it your Primary, recorded with the computed pick it replaced " + JSON.stringify(ed.sel && ed.sel.primary));
    await p.evaluate(() => { let hit = null; window.__asapMap.eachLayer((l) => { if (!hit && l.getPopup && l.getPopup() && l.getTooltip && /Primary: .*Near Hospital/.test(String(l.getTooltip().getContent()))) hit = l; }); if (hit) hit.openPopup(); }); await p.waitForTimeout(200);
    ok(await p.evaluate(() => { const c = document.querySelector(".mppop .mpedit"); return !!c && /Primary \(your choice\)/.test(c.textContent) && !!c.querySelector('[data-mpe="reset"]'); }), "map edit: the card shows it is your choice and offers Back to computed");
    await p.evaluate(() => document.querySelector('.mppop [data-mpe="reset"]').click()); /* the undocked plan covers the map on a desktop; docked or folded it is pressed by hand */ await p.waitForTimeout(800);
    ok(await p.evaluate(() => /Far North Hospital/.test(document.querySelector('#mp-quick [data-mp-q="Primary"]').textContent) && !/Your choice/.test(document.querySelector('#mp-quick [data-mp-q="Primary"]').textContent)), "map edit: Back to computed restores the computed Primary");
    await p.evaluate(() => { let hit = null; window.__asapMap.eachLayer((l) => { if (!hit && l.getPopup && l.getPopup() && l.getTooltip && /^Primary: .*Far North/.test(String(l.getTooltip().getContent()))) hit = l; }); if (hit) hit.openPopup(); }); await p.waitForTimeout(200);
    await p.evaluate(() => document.querySelector('.mppop [data-mpe="off"]').click()); /* the undocked plan covers the map on a desktop; docked or folded it is pressed by hand */ await p.waitForTimeout(800);
    ok(await p.evaluate(() => !/Far North Hospital/.test(document.querySelector('#mp-quick [data-mp-q="Primary"]') ? document.querySelector('#mp-quick [data-mp-q="Primary"]').textContent : "") && (JSON.parse(localStorage.getItem("osap-medplan-off-th") || "[]")).length === 1), "map edit: Turn off leaves the hospital out and the next one is picked");
    await p.evaluate(() => { let hit = null; window.__asapMap.eachLayer((l) => { if (!hit && l.getPopup && l.getPopup() && l.getTooltip && /Far North.*turned off/.test(String(l.getTooltip().getContent()))) hit = l; }); if (hit) hit.openPopup(); });
    await p.waitForTimeout(1500);
    ok(await p.evaluate(() => !!document.querySelector('.mppop [data-mpe="on"]')), "map edit: the card stays open while the plan redraws");
    await p.evaluate(() => document.querySelector('.mppop [data-mpe="on"]').click()); /* the undocked plan covers the map on a desktop; docked or folded it is pressed by hand */ await p.waitForTimeout(800);
    ok(await p.evaluate(() => /Far North Hospital/.test(document.querySelector('#mp-quick [data-mp-q="Primary"]').textContent) && JSON.parse(localStorage.getItem("osap-medplan-off-th") || "[]").length === 0), "map edit: a turned-off hospital stays on the map (Other hospitals) and Turn on brings it back");
    if (OUT) { await p.evaluate(() => document.querySelector('#medplan [data-mp="dock"]').click()); await p.waitForTimeout(600); await p.evaluate(() => { let hit = null; window.__asapMap.eachLayer((l) => { if (!hit && l.getPopup && l.getPopup() && l.getTooltip && /Near Hospital/.test(String(l.getTooltip().getContent()))) hit = l; }); if (hit) hit.openPopup(); }); await p.waitForTimeout(300); await p.screenshot({ path: OUT + "/desktop-map-edit.png" }); await p.evaluate(() => { window.__asapMap.closePopup(); document.querySelector('#medplan [data-mp="dock"]').click(); }); await p.waitForTimeout(300); }
  }
  /* print still carries every section, unfolded, with its heading */
  const pv = await p.evaluate(() => { document.querySelector('#medplan [data-mp="print"]').click(); const b = document.getElementById("brief"); return { det: b.querySelectorAll("details.mpsec").length, quick: !!b.querySelector(".mpq"), h3: [...b.querySelectorAll("h3")].map((h) => h.textContent) }; });
  ok(!pv.det && !pv.quick && ["1. Golden hour", "2. Receiving hospitals", "3. Routes", "10. Sources"].every((h) => pv.h3.some((x) => x.startsWith(h))) && !pv.h3.includes("CONOP summary"), dev.name + " flow: the annex prints every section unfolded under its heading, without the on-screen card " + JSON.stringify(pv.h3.slice(0, 6)));
  ok(!errors.length, dev.name + " flow: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- rule helpers ----------
{
  const ctx = await browser.newContext({ serviceWorkers: "block" }), p = await ctx.newPage();
  /* a plain empty page on the test server's origin (the server may answer "tests/" with the app, which then reloads itself) */
  await p.route(base + "tests/", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><html><head></head><body></body></html>" }));
  await p.goto(base + "tests/", { waitUntil: "load" });
  p.on("pageerror", (e) => console.log("helper page error: " + e.message));
  await p.addScriptTag({ url: base + "assets/osap-geo.js" });
  for (const f of ["base-provider", "resolver", "sof-provider", "web-provider", "osm-provider", "countries/th-provider"]) await p.addScriptTag({ url: base + "assets/hospital-sources/" + f + ".js" });
  for (const f of ["osap-facility-intel", "osap-medplan-decide", "osap-medplan-air", "osap-medplan-model"]) await p.addScriptTag({ url: base + "assets/" + f + ".js" });
  await p.addScriptTag({ url: base + "assets/osap-medplan.js" });
  const r = await p.evaluate(() => { const M = window.OSAP_MEDPLAN; return {
    a: M._facName({ name: "Klinik dr. Budi" }, "clinic"), b: M._facName({ name: "Dr. Smith's Surgery" }, "clinic"), c: M._facName({ name: "Bangkok Hospital" }, "hospital"),
    d: M._facName({ name: "Hospital Drive Clinic" }, "clinic"), e: M._parseGrid("13.75, 100.5"), f: M._parseGrid("47P PR 6300 2000"), g: M._parseGrid("nonsense"),
    h: M._wxFlags({ vis: 5000, gust: 12, lc: 10, rain: 1, hi: 25, lo: 10 }).length,
    cx: M._capability({ name: "X", lat: 0, lon: 0, er: "no", sofRec: { name: "X", src: "https://x.example/", srcname: "X website", caps: { "ed.basic": { src: "https://x.example/er", srcname: "X website", quote: "Emergency room", quote_basis: "hospital website text (automatic match)", asof: "2026-10-03" } } } }, []).caps["ed.basic"],
    i: M._capability({ name: "X", lat: 0, lon: 0, er: "yes", pad: true, beds: 600 }, []).tier, il: M._capability({ name: "X", lat: 0, lon: 0, er: "yes", pad: true, beds: 600 }, []).low,
    lows: [M._capability({ name: "A", lat: 0, lon: 0, specRaw: "general_surgery" }, []).low, M._capability({ name: "B", lat: 0, lon: 0, er: "yes", beds: 120 }, []).low,
      M._capability({ name: "G", lat: 0, lon: 0, sofRec: { name: "G", notes: "Mahidol University", src: "x" } }, []).low, M._capability({ name: "Y", lat: 0, lon: 0 }, []).low], j: M._capability({ name: "Y", lat: 0, lon: 0 }, []).tier,
    k: M._golden(45 * 60).c + M._golden(55 * 60).c + M._golden(61 * 60).c, l: Math.round(M._flightS(222240, 120) / 60),
    m: M._phoneOf({ phone: "+66 2 123 4567;+66 2 765 4321" }), n: M._phoneOf({ phone: "call us" }), o: M._webOf({ website: "javascript:alert(1)" }), q: M._webOf({ website: "www.x.org" }),
    r1: M._capability({ name: "A", lat: 0, lon: 0, specRaw: "general_surgery" }, []).tier, r2: M._capability({ name: "B", lat: 0, lon: 0, er: "yes", beds: 120 }, []).tier,
    r3: M._capability({ name: "C", lat: 0, lon: 0, er: "yes" }, []).tier, r4: M._capability({ name: "D", lat: 0, lon: 0, specRaw: "surgery;intensive_care" }, []).tier,
    rk: [M._capability({ name: "L1", lat: 0, lon: 0, sofRec: { trauma_level: "Level I trauma center", src: "x" } }, []), M._capability({ name: "L2", lat: 0, lon: 0, sofRec: { trauma_level: "Level 2", src: "x" } }, []),
      M._capability({ name: "TC", lat: 0, lon: 0, sofRec: { trauma_level: "Major Trauma Centre (NSW)", src: "x" } }, []), M._capability({ name: "U", lat: 0, lon: 0, sofRec: { name: "U", notes: "Mahidol University", src: "x" } }, []),
      M._capability({ name: "S", lat: 0, lon: 0, specRaw: "surgery" }, [])].map(M._rankOf),
    tc: (() => { const R = (k) => ({ status: "REPORTED", confidence: "LOW" }), C = (ks) => Object.fromEntries(ks.map((k) => [k, R(k)]));
      const t3 = ["ed.basic", "ed.24_7", "blood.bank", "dx.xray", "dx.ct", "cc.icu", "surg.general", "surg.or_emergency", "surg.anaesthesia", "surg.ortho"];
      const rich = M._capability({ name: "Rich", lat: 0, lon: 0, er: "yes", beds: 900, specRaw: "trauma;neurosurgery;intensive;orthopaedics;vascular_surgery;cardiothoracic_surgery;plastic_surgery;radiology" }, []);
      return { u: M._tClass({})["class"], t5: M._tClass(C(["ed.basic"]))["class"], t3: [M._tClass(C(t3))["class"], M._tcText({ tc: M._tClass(C(t3)) })],
        none: M._tClass({ "ed.basic": { status: "NOT_AVAILABLE", confidence: "LOW" } })["class"], nolev: rich.trauma === null && rich.lvl === null ? 3 : 0 }; })(),
    r5: M._tierLabel(M._capability({ name: "E", lat: 0, lon: 0, sofRec: { trauma_level: "Level II trauma center (ACS)", src: "x" } }, [])), r6: M._tierLabel(M._capability({ name: "F", lat: 0, lon: 0, sofRec: { trauma_level: "Major Trauma Centre (NSW)", src: "x" } }, [])),
    ref: (() => { const f = M._capability({ name: "G", lat: 0, lon: 0, sofRec: { name: "G", notes: "Mahidol University; Emergency and Trauma Center on site", src: "x", srcname: "English Wikipedia" } }, []); return [f.tier, f.why[0], M._tierLabel(f)]; })(),
    nref: M._capability({ name: "H", lat: 0, lon: 0, sofRec: { name: "H", notes: "Major private international hospital", src: "x" } }, []).tier,
    tk: M._tileKeys([13.75, 100.5], 50000), tk2: M._tileKeys([0.5, 179.5], 100000), p6: M._poly6("_izlhA~rlgdF_{geCn{s|J"),
    wh: M._facName({ "osap:withheld": "1" }, "clinic"),
    hc: M._sortOsm([{ type: "node", id: 1, lat: 0, lon: 0, tags: { amenity: "hospital", name: "Ban Test Health Center" } }, { type: "node", id: 2, lat: 0.01, lon: 0, tags: { amenity: "hospital", name: "\u0e42\u0e23\u0e07\u0e1e\u0e22\u0e32\u0e1a\u0e32\u0e25\u0e2a\u0e48\u0e07\u0e40\u0e2a\u0e23\u0e34\u0e21\u0e2a\u0e38\u0e02\u0e20\u0e32\u0e1e\u0e15\u0e33\u0e1a\u0e25 X" } }], [0, 0]) }; });
  ok(/withheld/.test(r.a) && /withheld/.test(r.b) && r.c === "Bangkok Hospital" && r.d === "Hospital Drive Clinic", "rules: doctor-named clinics withheld, others kept");
  ok(r.e && r.e[0] === 13.75 && r.f && Math.abs(r.f[0] - 13.7) < 1 && r.g === null, "rules: grids parse from lat, lon and MGRS; nonsense does not");
  ok(r.h === 0, "rules: calm weather raises no flags");
  ok(r.cx.status === "CONTRADICTED" && r.cx.source.url === "https://x.example/er" && r.cx.conflict && /emergency=no/.test(r.cx.conflict.how), "rules: a website stating an emergency room against OpenStreetMap emergency=no is CONTRADICTED, both kept, never NOT_AVAILABLE");
  ok(r.i === 2 && r.il === true && r.j === 0, "rules: emergency dept + 600 beds ranks only with surgery-level hospitals, low confidence (a bed count never ranks top); nothing listed is level not known");
  ok(r.rk[0] > r.rk[1] && r.rk[1] > r.rk[2] && r.rk[2] > r.rk[3] && r.rk[3] > r.rk[4], "rules: Level 1 above Level 2 above a level-less trauma centre above every hospital without a stated level " + JSON.stringify(r.rk));
  ok(JSON.stringify(r.lows) === "[false,true,false,false]", "rules: low confidence only where no services are listed and nothing is sourced " + JSON.stringify(r.lows));
  ok(r.k === "gar", "rules: golden hour inside up to 50 min, at the limit to 60, beyond after");
  ok(r.l === 60, "rules: 120 nautical miles at 120 kn is 60 minutes");
  ok(r.m === "+66 2 123 4567" && r.n === "" && r.o === "" && r.q === "https://www.x.org", "rules: only well-formed phones and web links are shown");
  ok(r.ref[0] === 3 && /teaching or referral hospital: Mahidol University/.test(r.ref[1]) && /English Wikipedia/.test(r.ref[1]) && r.ref[2] === "No verified trauma designation" && r.nref === 0, "rules: a university teaching or referral hospital in the sourced list ranks top of the not-known group, with its source; a private hospital note is not: " + JSON.stringify([r.ref, r.nref]));
  ok(r.r1 === 2 && r.r2 === 2 && r.r3 === 1 && r.r4 === 3, "rules: surgery is Role 2, ED + 100 beds Role 2, ED alone Role 1, surgery + intensive care Role 3 " + [r.r1, r.r2, r.r3, r.r4]);
  ok(r.r5 === "Trauma Level II (official designation, reported)" && r.r6 === "Trauma center, level not stated (reported)", "rules: a stated trauma level reads as stated: " + r.r5 + ", " + r.r6);
  ok(r.tc.u === "UNKNOWN" && r.tc.t5 === "T5" && r.tc.t3[0] === "T3" && /could be T2 if neurosurgery 24\/7, mechanical ventilation and trauma surgeon or trauma team are confirmed/.test(r.tc.t3[1]) && r.tc.none === "NONE"
    && !/Level/.test(r.tc.t3[1]) && r.tc.nolev === 3, "rules: T-class from flags (unknown stays unknown, a met class names what would raise it, no emergency department is NONE); never worded as a level; capabilities never give an official designation " + JSON.stringify(r.tc));
  ok(r.tk.includes("12_100") && r.tk2.includes("0_178") && r.tk2.includes("0_-180"), "rules: stored-copy tiles cover the reach, across the date line " + r.tk2.join(" "));
  ok(r.p6.length === 2 && Math.abs(r.p6[0][0] - 38.5) < 1e-6 && Math.abs(r.p6[1][1] + 126.453) < 1e-6, "rules: Valhalla route shapes decode " + JSON.stringify(r.p6));
  ok(/withheld/.test(r.wh), "rules: a clinic withheld in the stored copy stays withheld");
  ok(r.hc.H.length === 0 && r.hc.nC === 2, "rules: health centres and health-promoting hospitals mapped as hospitals count as clinics");
  await ctx.close();
}
// ---------- the paid build: road routes through OSAP's relay (Esri World routing), and the true reason when it has no key ----------
for (const mode of ["esri", "nokey"]) {
  const { ctx, p, errors, calls } = await open({ viewport: { width: 1400, height: 900 } }, { sold: mode === "nokey" ? "nokey" : true, medfac: MF_ALL });
  await p.evaluate((P) => window.TSAP.areaApi.setArea(P), square(C0, 0.02));
  await openPlan(p);
  await p.waitForFunction(() => document.querySelectorAll("#mp-rt h4").length >= 1 && !/Working out the route/.test(document.getElementById("mp-rt").textContent), null, { timeout: 20000 }).catch(() => {});
  const rt = await p.textContent("#mp-rt"), src = await p.textContent("#mp-src");
  ok(!/this version/.test(rt) && !/this version/.test(await p.textContent("#mp-fac")), "paid (" + mode + "): no message blames 'this version'");
  ok(calls.osrm === 0 && calls.route === 0 && calls.vhm === 0 && calls.vhr === 0 && calls.relay >= 1, "paid (" + mode + "): the free routers are never asked, OSAP's relay is " + JSON.stringify(calls));
  if (mode === "esri") {
    ok(/min/.test(rt) && /Main roads: Rama IV Road/.test(rt) && !/No road route/.test(rt), "paid: routes drawn from Esri through the relay, with their main roads");
    ok(/Road routes from Esri's World routing service, through OSAP's relay/.test(rt) && !/FOSSGIS/.test(rt), "paid: the routes say Esri answered, not FOSSGIS");
    ok(/Esri World routing, through OSAP's relay/.test(src) && /answered by Esri World routing \(via OSAP\)/.test(src), "paid: the sources list names Esri as the router that answered");
    ok(/10 min/.test(await p.textContent("#mp-fac")) && !/\(estimate\)/.test(await p.textContent("#mp-fac")), "paid: drive times from the relay's table, not estimates");
  } else {
    ok(/not switched on yet: no routing key/.test(rt) && /free public routers do not allow paid use/.test(rt) && !/Valhalla:/.test(rt), "paid, no key: section 3 gives the true reason once: " + rt.slice(0, 200));
    ok(!/Road routes on OpenStreetMap roads from the first router that answered/.test(rt) && !/Road routes from Esri/.test(rt), "paid, no key: no line claims a router answered");
  }
  ok(!errors.length, "paid (" + mode + "): no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} check(s) failed` : "all medical plan checks passed");
process.exit(fails ? 1 : 0);
