/* AXIOM OSAP: the Route tab (view id "route"), route planning on every country. Loaded only when the tab is first opened.
   - Waypoints: tap the map, search a place (Open-Meteo/GeoNames towns and Photon/OpenStreetMap places), type lat/lon, DMS or
     MGRS, or start at the device's position (only when asked; never stored). Drag to move, reorder, rename, stop time.
   - Routing: Drive, Truck, Walk and Cycle on roads and paths through the free FOSSGIS routers on OpenStreetMap data (OSRM,
     with Valhalla as the fallback and for trucks), up to three alternatives; Straight line for cross-country foot, vehicle,
     boat or air legs at a chosen speed.
   - Per leg: distance, time, true and magnetic bearing, arrival time (Zulu and local). Elevation profile (Open-Meteo,
     Copernicus 90 m DEM), light (BMNT, sunrise, sunset, EENT, darkness en route, moon), weather at each point at the time
     you pass it (Open-Meteo forecast), hazards within a chosen distance of the route from what the app already holds
     (this country's reports, road closures, GDACS, USGS quakes, UCDP events, storms, saved NAI/TAI), turn-by-turn steps.
   - Search this route: one brief of everything along the route within the chosen distance: the reports and news OSAP holds
     (located ones inside the corridor, and unlocated ones that name a town the route passes through), neighbouring countries'
     reports, open data and event groups, summarised and cited by assets/osap-areasum.js; movement restrictions mapped in
     OpenStreetMap (border posts, checkpoints, military and protected areas, fords, weight and height limits); and the hazards,
     weather and light worked out below, at a glance.
   - Preview route: steps through the route on show with street-level pictures where open sources hold them, satellite,
     terrain or map where not (assets/osap-preview.js, loaded on first use).
   - Export: GPX, KML, GeoJSON, print sheet, share link, copy as text. Routes are saved in this browser only
     (localStorage "osap-routes"); a share link carries the waypoints after "#", so opening it sends them to no server; nothing is sent anywhere except the waypoints to the routing, elevation and forecast hosts,
     and, when "Search this route" is pressed, the route line to OpenStreetMap's Photon (town names) and Overpass (restrictions).
   A route is a planning aid built by the analyst, never a record or evidence. Hazards listed are the app's existing records
   and feeds, shown with their own sources; roads, closures and conditions change and must be checked on the ground.
   The main page calls window.OSAP_ROUTETAB.show(ctx) from setView; ctx = { rail, layer, map, cc, name, bounds, esc, put, seed }. */
(function () {
  "use strict";
function main() {
  var G = window.OSAP_GEO, W = window, D = document;
  var PKEY = "osap-route-prefs", CKEY = "osap-route-cur", SKEY = "osap-routes", MAX_WP = 25, MAX_SAVED = 100, MAX_FILE = 5 * 1024 * 1024;
  /* routing and data hosts: all free and keyless, CORS open (checked from GitHub Actions, tools/probe_route.sh).
     The FOSSGIS servers ask for fair use; nc marks sources to review before any commercial use (licence policy). */
  /* the routers to use (assets/osap-sold.js decides; loaded on its own, the free ones) */
  function host(k, free) { return W.OSAP_HOST ? W.OSAP_HOST(k) : free; }
  var HOST = {
    osrm: { name: "FOSSGIS OSRM (routing.openstreetmap.de)", url: host("osrm", "https://routing.openstreetmap.de/"), data: "OpenStreetMap contributors, ODbL", nc: true },
    valhalla: { name: "FOSSGIS Valhalla (valhalla1.openstreetmap.de)", url: host("valhalla", "https://valhalla1.openstreetmap.de/"), data: "OpenStreetMap contributors, ODbL", nc: true },
    elev: { name: "Open-Meteo Elevation (Copernicus DEM GLO-90)", url: "https://open-meteo.com/en/docs/elevation-api", nc: true },
    wx: { name: "Open-Meteo forecast", url: "https://open-meteo.com/", nc: true },
    geo: { name: "Open-Meteo geocoding (GeoNames)", url: "https://open-meteo.com/en/docs/geocoding-api" },
    photon: { name: "Photon (Komoot, OpenStreetMap)", url: "https://photon.komoot.io/", nc: true },
    overpass: { name: "OpenStreetMap via Geofabrik Postpass or the Overpass API", url: "https://postpass.geofabrik.de/", data: "OpenStreetMap contributors, ODbL" }
  };
  /* the sold version (assets/osap-sold.js) has no FOSSGIS routers, only its own (OSAP_OSRM_URL, OSAP_VALHALLA_URL); with
     neither, road modes say so and Straight line and the cross-country speeds still work */
  if (W.OSAP_SOLD) { HOST.osrm.name = "OSAP's OSRM router"; HOST.valhalla.name = "OSAP's Valhalla router"; }
  /* the sold version's relay (assets/osap-sold.js, netlify/edge-functions/osap-route.js): Esri's licensed World routing,
     answered in OSRM form; driving only */
  if (/^\/api\/route\//.test(HOST.osrm.url || "")) { HOST.osrm.name = "Esri World routing (via OSAP)"; HOST.osrm.data = "Esri and its data partners"; HOST.osrm.nc = false; HOST.osrm.relay = true; }
  var NOROAD = (W.OSAP_NOROAD ? W.OSAP_NOROAD() : "no road router is set up") + "; use Straight line";
  var MODES = [
    { id: "car", name: "Drive", road: "car", icon: "🚗" }, { id: "truck", name: "Truck", road: "truck" },
    { id: "foot", name: "Walk", road: "foot" }, { id: "bike", name: "Cycle", road: "bike" }, { id: "line", name: "Straight line" }];
  /* the modes offered: a road mode only when this app has a router for it (assets/osap-sold.js OSAP_ROADS); Straight line always */
  function roads(m) { return !W.OSAP_ROADS || W.OSAP_ROADS(m); }
  function modeOk(id) { return MODES.some(function (m) { return m.id === id && (!m.road || roads(m.road)); }); }
  var SPEEDS = [["foot", "On foot, cross-country", 4], ["march", "Foot, loaded march", 3], ["veh", "Vehicle off-road", 15], ["boat", "Boat (20 kn)", 37],
    ["helo", "Helicopter (120 kn)", 222], ["air", "Light aircraft (180 kn)", 333]];
  var WMO = { 0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Freezing fog", 51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle",
    56: "Freezing drizzle", 57: "Freezing drizzle", 61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain", 71: "Light snow", 73: "Snow",
    75: "Heavy snow", 77: "Snow grains", 80: "Showers", 81: "Heavy showers", 82: "Violent showers", 85: "Snow showers", 86: "Heavy snow showers", 95: "Thunderstorm",
    96: "Thunderstorm, hail", 99: "Thunderstorm, heavy hail" };
  var LET = "ABCDEFGHIJKLMNOPQRSTUVWXY";

  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  var P0 = lsGet(PKEY, {}) || {};
  var S = {
    ctx: null, wps: [], mode: "car", speed: 4, speedId: "foot", acft: "", stopMin: 0, depart: null, unit: G.UNITS[P0.unit] ? P0.unit : "km", buf: [1, 5, 10, 25].indexOf(P0.buf) >= 0 ? P0.buf : 5,
    tap: true, routes: [], sel: 0, err: "", busy: false, token: 0, elev: null, elevErr: "", wx: null, wxErr: "", haz: null, found: null, onlyCc: P0.onlyCc !== false,
    layer: null, hover: null, planT: 0, srch: null, stok: 0, evac: null, evTok: 0, evFoot: /^(both|paths|xc)$/.test(P0.evFoot) ? P0.evFoot : "both"
  };
  if (modeOk(P0.mode)) S.mode = P0.mode; else if (!modeOk(S.mode)) S.mode = "line";
  if (P0.speedId) { S.speedId = P0.speedId; S.speed = +P0.speed || 4; S.acft = acId(P0.acft); }
  function prefs() { lsSet(PKEY, { unit: S.unit, buf: S.buf, mode: S.mode, speedId: S.speedId, speed: S.speed, acft: S.acft, onlyCc: S.onlyCc, evFoot: S.evFoot }); }
  function keepCur() { lsSet(CKEY, { wps: S.wps, mode: S.mode, speedId: S.speedId, speed: S.speed, acft: S.acft, stopMin: S.stopMin }); }
  /* ---------- the aircraft type for straight air legs (owner 2026-10-29: "For the routes I want to be able to pick the aircraft
     type. Load all types in there") ----------
     The types come from the one catalogue the flight planner and the DZSO sheet use (OSAP_DZ.aircraft, filled from
     assets/osap-aircraft.js on first use). Picking a type sets the straight-line speed to its typical cruise, so every leg time
     and arrival uses it; still air, no wind applied. S.acft holds the type's id, "" for none. */
  function acId(v) { return typeof v === "string" && /^[a-z0-9]{1,16}$/.test(v) && v !== "custom" ? v : ""; }
  function acList() { return (W.OSAP_DZ && W.OSAP_DZ.aircraft) || []; }
  function acType(id) { return id ? acList().filter(function (a) { return a.id === id; })[0] || null : null; }
  function setAcft(id) {
    var a = acType(acId(id)); S.acft = a ? a.id : "";
    if (a) { S.speed = Math.round(a.kt * 1.852); S.speedId = "acft"; }
    else if (S.speedId === "acft") S.speedId = "custom";
  }
  (function () { var c = lsGet(CKEY, null); if (c && Array.isArray(c.wps)) { S.wps = cleanWps(c.wps); if (modeOk(c.mode)) S.mode = c.mode; S.stopMin = +c.stopMin || 0; if (c.speedId) { S.speedId = c.speedId; S.speed = +c.speed || S.speed; S.acft = acId(c.acft); } } })();

  function E(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function clean(s, n) { return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n || 80); }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function cleanWps(a) {
    var o = [];
    (a || []).forEach(function (w) {
      if (!w || o.length >= MAX_WP) return;
      var la = +w.lat, lo = +w.lon;
      if (!isFinite(la) || !isFinite(lo) || Math.abs(la) > 90) return;
      o.push({ lat: Math.round(la * 1e6) / 1e6, lon: Math.round(G.wrap(lo) * 1e6) / 1e6, name: clean(w.name, 60) });
    });
    return o;
  }
  function el(id) { return D.getElementById(id); }
  function isRoute() { return D.documentElement.getAttribute("data-view") === "route"; }
  function dist(m) { return G.fmtDist(m, S.unit); }
  function dur(s) { if (!isFinite(s)) return "–"; s = Math.round(s / 60); var h = Math.floor(s / 60), m = s % 60; return h ? h + " h " + (m < 10 ? "0" : "") + m + " min" : m + " min"; }
  function when(ms) { var T = W.OSAP_TIME; if (!isFinite(ms)) return ""; return T && T.dualT ? T.dualT(ms, { date: true }) : new Date(ms).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function zOnly(ms) { var d = new Date(ms); return ("0" + d.getUTCHours()).slice(-2) + ("0" + d.getUTCMinutes()).slice(-2) + "Z"; }
  function wpName(i) { var w = S.wps[i]; return LET.charAt(i) + (w && w.name ? " " + w.name : ""); }
  function departMs() { return S.depart != null ? S.depart : Date.now(); }

  /* ---------- network: every call has a time limit and reports its own failure ---------- */
  function getJSON(url, ms, init) {
    var ac = W.AbortController ? new AbortController() : null, t = setTimeout(function () { if (ac) ac.abort(); }, ms || 20000);
    init = init || {}; if (ac) init.signal = ac.signal;
    return fetch(url, init).then(function (r) {
      clearTimeout(t);
      return r.json().catch(function () { return null; }).then(function (j) {
        if (!r.ok) { var e = new Error((j && (j.message || j.error)) || "HTTP " + r.status); e.status = r.status; throw e; }
        return j;
      });
    }, function (e) { clearTimeout(t); throw new Error(e && e.name === "AbortError" ? "no answer in " + Math.round((ms || 20000) / 1000) + " s" : "network error"); });
  }

  /* ---------- routing ---------- */
  /* hd: the direction the person is moving (navigation re-routes), so the new route starts the way they are going */
  function osrm(profile, wps, hd) {
    if (!HOST.osrm.url) return Promise.reject(new Error(NOROAD));
    var c = wps.map(function (w) { return w.lon.toFixed(6) + "," + w.lat.toFixed(6); }).join(";");
    var br = hd != null && isFinite(hd) ? "&bearings=" + Math.round((hd % 360 + 360) % 360) + ",60" + wps.slice(1).map(function () { return ";"; }).join("") : "";
    return getJSON(HOST.osrm.url + "routed-" + profile + "/route/v1/driving/" + c + "?overview=full&geometries=geojson&steps=true&alternatives=" + (wps.length === 2 && br === "" ? "3" : "false") + br, 25000)
      .then(function (j) {
        if (!j || j.code !== "Ok" || !j.routes || !j.routes.length) throw new Error((j && (j.message || j.code)) || "no route");
        return j.routes.map(function (r) {
          var steps = [];
          r.legs.forEach(function (lg, li) { (lg.steps || []).forEach(function (s) { steps.push(osrmStep(s, li)); }); });
          return { coords: r.geometry.coordinates.map(function (p) { return [p[1], p[0]]; }), m: r.distance, s: r.duration,
            legs: r.legs.map(function (l) { return { m: l.distance, s: l.duration }; }), steps: steps, src: HOST.osrm, road: true };
        });
      });
  }
  /* one router step, with what turn-by-turn navigation (assets/osap-nav.js) needs: the turn's kind and side, a roundabout's exit,
     the road's name and number, and the lanes before the turn where OpenStreetMap maps them */
  function osrmStep(s, li) {
    var m = s.maneuver || {}, x = (s.intersections || [])[0], lanes = x && x.lanes && x.lanes.length ? x.lanes.map(function (l) { return { i: (l.indications || []).slice(0, 4), v: !!l.valid }; }) : null;
    return { text: osrmText(s, li), m: s.distance, s: s.duration, at: [m.location[1], m.location[0]], leg: li,
      k: m.type || "", mod: m.modifier || "", ex: m.exit || null, nm: clean(s.name, 80), ref: clean(s.ref, 30), lanes: lanes, ba: m.bearing_after };
  }
  function card8(b) { return ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][Math.round(((b % 360) + 360) % 360 / 45) % 8]; }
  function osrmText(s, li) {
    var m = s.maneuver || {}, t = m.type, mod = m.modifier || "", road = s.name || s.ref || "", onto = road ? " onto " + road : "";
    if (t === "depart") return "Head " + card8(m.bearing_after || 0) + (road ? " on " + road : "");
    if (t === "arrive") return "Arrive at " + wpName(li + 1);
    if (t === "roundabout" || t === "rotary") return "At the roundabout take exit " + (m.exit || 1) + onto;
    if (t === "exit roundabout" || t === "exit rotary") return "Leave the roundabout" + onto;
    if (t === "merge") return "Merge " + mod + onto;
    if (t === "on ramp") return "Take the ramp " + mod + onto;
    if (t === "off ramp") return "Take the exit " + mod + onto;
    if (t === "fork") return "Keep " + mod + " at the fork" + onto;
    if (t === "end of road") return "At the end of the road turn " + mod + onto;
    if (t === "continue" || t === "new name") return (mod === "uturn" ? "Make a U-turn" : "Continue" + (mod && mod !== "straight" ? " " + mod : "")) + onto;
    if (mod === "uturn") return "Make a U-turn" + onto;
    return (mod === "straight" ? "Go straight" : "Turn " + mod) + onto;
  }
  function poly6(s) {
    var i = 0, lat = 0, lon = 0, out = [];
    while (i < s.length) {
      var r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); lat += r & 1 ? ~(r >> 1) : r >> 1;
      r = 0; sh = 0; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); lon += r & 1 ? ~(r >> 1) : r >> 1;
      out.push([lat / 1e6, lon / 1e6]);
    }
    return out;
  }
  /* Valhalla's maneuver type numbers as OSRM's kind and side (the navigation screen reads one form) */
  var VKIND = { 1: ["depart", ""], 2: ["depart", "right"], 3: ["depart", "left"], 4: ["arrive", ""], 5: ["arrive", "right"], 6: ["arrive", "left"], 7: ["new name", "straight"],
    8: ["continue", "straight"], 9: ["turn", "slight right"], 10: ["turn", "right"], 11: ["turn", "sharp right"], 12: ["turn", "uturn"], 13: ["turn", "uturn"],
    14: ["turn", "sharp left"], 15: ["turn", "left"], 16: ["turn", "slight left"], 17: ["on ramp", "straight"], 18: ["on ramp", "right"], 19: ["on ramp", "left"],
    20: ["off ramp", "right"], 21: ["off ramp", "left"], 22: ["fork", "straight"], 23: ["fork", "right"], 24: ["fork", "left"], 25: ["merge", "straight"],
    26: ["roundabout", ""], 27: ["exit roundabout", ""], 28: ["notification", "straight"], 29: ["notification", "straight"], 37: ["merge", "right"], 38: ["merge", "left"] };
  function valhalla(costing, wps, extra, hd) {
    if (!HOST.valhalla.url) return Promise.reject(new Error(NOROAD));
    var q = { locations: wps.map(function (w, i) { var l = { lat: w.lat, lon: w.lon, type: i === 0 || i === wps.length - 1 ? "break" : "through" }; if (!i && hd != null && isFinite(hd)) { l.heading = Math.round((hd % 360 + 360) % 360); l.heading_tolerance = 60; } return l; }), costing: costing,
      units: "kilometers", alternates: wps.length === 2 ? 2 : 0, directions_options: { units: "kilometers", language: "en-US" } };
    if (extra) Object.keys(extra).forEach(function (k) { q[k] = extra[k]; });
    return getJSON(HOST.valhalla.url + "route?json=" + encodeURIComponent(JSON.stringify(q)), 25000).then(function (j) {
      var trips = [j && j.trip].concat((j && j.alternates || []).map(function (a) { return a.trip; })).filter(Boolean);
      if (!trips.length) throw new Error("no route");
      return trips.map(function (tr) {
        var coords = [], steps = [];
        tr.legs.forEach(function (lg, li) {
          var sh = poly6(lg.shape || ""); coords = coords.concat(coords.length ? sh.slice(1) : sh);
          (lg.maneuvers || []).forEach(function (mv) {
            var p = sh[mv.begin_shape_index] || sh[0], kt = VKIND[mv.type] || ["turn", ""];
            steps.push({ text: mv.instruction || "", m: (mv.length || 0) * 1000, s: mv.time || 0, at: p, leg: li, k: kt[0], mod: kt[1], ex: mv.roundabout_exit_count || null,
              nm: clean((mv.street_names || [])[0], 80), ref: "", lanes: null, say: clean(mv.verbal_pre_transition_instruction, 200) });
          });
        });
        return { coords: coords, m: tr.summary.length * 1000, s: tr.summary.time, legs: tr.legs.map(function (l) { return { m: l.summary.length * 1000, s: l.summary.time }; }),
          steps: steps, src: HOST.valhalla, road: true };
      });
    });
  }
  function straight(wps, kmh) {
    var coords = [], legs = [], m = 0;
    for (var i = 0; i < wps.length - 1; i++) {
      var a = [wps[i].lat, wps[i].lon], b = [wps[i + 1].lat, wps[i + 1].lon], d = G.dist(a, b), seg = G.path(a, b, 5);
      if (coords.length) { var off = coords[coords.length - 1][1] - seg[0][1]; seg = seg.map(function (q) { return [q[0], q[1] + Math.round(off / 360) * 360]; }); }
      coords = coords.concat(coords.length ? seg.slice(1) : seg); legs.push({ m: d, s: d / (kmh / 3.6) }); m += d;
    }
    return { coords: coords, m: m, s: m / (kmh / 3.6), legs: legs, steps: [], src: null, road: false, kmh: kmh };
  }
  function roadRoutes(mode, wps, hd) {
    var o = { car: ["car", "auto"], truck: [null, "truck"], foot: ["foot", "pedestrian"], bike: ["bike", "bicycle"] }[mode];
    if (!HOST.osrm.url && !HOST.valhalla.url) return Promise.reject(new Error(NOROAD));
    if (!HOST.osrm.url) o = [null, o[1]];
    if (!o[0] && !HOST.valhalla.url) return Promise.reject(new Error((mode === "truck" ? "truck" : mode) + " routes are not set up in this app; use Drive or Straight line"));
    var first = o[0] ? osrm(o[0], wps, hd) : valhalla(o[1], wps, null, hd);
    return first.catch(function (e1) {
      if (!o[0] || !HOST.valhalla.url) throw e1;
      return valhalla(o[1], wps, null, hd).then(function (r) { r.forEach(function (x) { x.note = "OSRM did not answer (" + e1.message + "); routed by Valhalla."; }); return r; },
        function (e2) { throw new Error("OSRM: " + e1.message + "; Valhalla: " + e2.message); });
    });
  }

  /* ---------- along-route helpers ---------- */
  function hav(a, b) {
    var p1 = a[0] * Math.PI / 180, p2 = b[0] * Math.PI / 180, dp = p2 - p1, dl = (b[1] - a[1]) * Math.PI / 180;
    var h = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  /* cumulative distance at every vertex, and the time at every vertex from the legs (time spread by distance within a leg) */
  function prep(r) {
    if (r.cum) return r;
    var c = r.coords, cum = [0];
    for (var i = 1; i < c.length; i++) cum.push(cum[i - 1] + hav(c[i - 1], c[i]));
    var tot = cum[cum.length - 1] || 1, scale = r.m / tot;
    r.cum = cum.map(function (x) { return x * scale; });
    /* leg boundaries: the vertex nearest each waypoint after the first */
    var bounds = [0], j = 0;
    for (var k = 1; k < S.wps.length; k++) {
      var w = [S.wps[k].lat, S.wps[k].lon], best = -1, bd = Infinity;
      for (var q = j; q < c.length; q++) { var d = hav(c[q], [w[0], c[q][1] + G.wrap(w[1] - c[q][1])]); if (d < bd) { bd = d; best = q; } if (k < S.wps.length - 1 && d > bd + 50000) break; }
      j = Math.max(best, j); bounds.push(j);
    }
    bounds[bounds.length - 1] = c.length - 1;
    var stop = S.stopMin * 60, t = [0], legStart = 0;
    for (var L0 = 0; L0 < bounds.length - 1; L0++) {
      var a = bounds[L0], b = bounds[L0 + 1], lm = r.cum[b] - r.cum[a] || 1, ls = (r.legs[L0] || {}).s || 0;
      for (var v = a + 1; v <= b; v++) t[v] = legStart + ls * (r.cum[v] - r.cum[a]) / lm;
      legStart += ls + (L0 < bounds.length - 2 ? stop : 0);
      if (L0 < bounds.length - 2) t[b] = t[b];   /* the stop is added after arriving */
    }
    for (var z = 0; z < c.length; z++) if (t[z] == null) t[z] = z ? t[z - 1] : 0;
    r.t = t; r.bounds = bounds; r.total = legStart;
    return r;
  }
  /* n points evenly spaced along the route: { p, m (along), t (seconds after departure) } */
  function sample(r, n) {
    prep(r);
    var out = [], c = r.coords, j = 0, tot = r.cum[c.length - 1];
    for (var i = 0; i < n; i++) {
      var target = tot * i / (n - 1);
      while (j < c.length - 2 && r.cum[j + 1] < target) j++;
      var seg = r.cum[j + 1] - r.cum[j] || 1, f = Math.max(0, Math.min(1, (target - r.cum[j]) / seg));
      out.push({ p: [c[j][0] + (c[j + 1][0] - c[j][0]) * f, c[j][1] + (c[j + 1][1] - c[j][1]) * f], m: target, t: r.t[j] + (r.t[j + 1] - r.t[j]) * f });
    }
    return out;
  }
  /* nearest point of the route to p: { d metres, along metres }, on a local flat projection per segment (fine within tens of km) */
  function near(r, p, pts) {
    var best = { d: Infinity, along: 0 }, cl = Math.cos(p[0] * Math.PI / 180), k = 111320;
    for (var i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1];
      var ax = G.wrap(a.p[1] - p[1]) * cl * k, ay = (a.p[0] - p[0]) * k, bx = G.wrap(b.p[1] - p[1]) * cl * k, by = (b.p[0] - p[0]) * k;
      var dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, f = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
      var x = ax + f * dx, y = ay + f * dy, d = Math.sqrt(x * x + y * y);
      if (d < best.d) best = { d: d, along: a.m + (b.m - a.m) * f, t: a.t + (b.t - a.t) * f };
    }
    return best;
  }
  function inPoly(p, P) {
    var x = p[1], y = p[0], inside = false;
    for (var i = 0, j = P.length - 1; i < P.length; j = i++) {
      var xi = P[i][1], yi = P[i][0], xj = P[j][1], yj = P[j][0];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  /* ---------- the panel ---------- */
  function skeleton() {
    var ctx = S.ctx;
    ctx.rail.innerHTML =
      '<div class="sec rtsec"><div class="banner" style="margin:0"><b>Planning aid, not navigation.</b> ' + (roads("car") ? "Routes come from road routers and change with the map; " : "Routes are straight lines between your points; ") +
      "closures, checkpoints and conditions must be checked on the ground. Everything here is worked out in this browser and kept on this device.</div></div>" +
      '<div class="sec rtsec" id="rt-evac"' + (roads("car") ? "" : " hidden") + '><h2>Evacuation</h2>' +
      '<p><button type="button" class="linkish" data-rt="epe">Plan an evacuation (Evac)</button> <span class="obs">several ways out from one point, side by side, with your P/A/C/E roles.</span></p>' +
      '<details id="rt-evone"><summary>One route to the nearest point</summary>' +
      '<p class="obs">From waypoint A (tap the map, My location, or a grid typed under Waypoints) to the nearest evacuation point, weighing the quickest way against incidents reported near the road.</p>' +
      '<div class="rtrow"><label>To <select id="rt-evto"><option value="any">Nearest of any kind</option><option value="lz">Nearest landing zone (LZ)</option>' +
      '<option value="airfields">Airfield of any size (regional, military, airstrip)</option><option value="airports">Major airport</option><option value="posts">U.S. embassy or consulate</option>' +
      '<option value="seaports">Seaport</option><option value="crossings">Border crossing</option></select></label>' +
      '<label id="rt-evfootl"' + (S.mode === "foot" ? "" : " hidden") + '>Walking <select id="rt-evfoot"><option value="both"' + (S.evFoot === "both" ? " selected" : "") + '>Compare paths and cross-country</option>' +
      '<option value="xc"' + (S.evFoot === "xc" ? " selected" : "") + '>Cross-country, over open ground</option><option value="paths"' + (S.evFoot === "paths" ? " selected" : "") + ">On roads and paths only</option></select></label>" +
      '<label>Incidents from the last <select id="rt-evdays"><option>7</option><option>14</option><option selected>30</option><option>90</option></select> days</label></div>' +
      '<div class="rtbtns"><button type="button" data-rt="evac" class="rtgo">Plan evacuation route</button></div></details><div id="rt-evres"></div><div id="rt-evsaved"></div></div>' +
      (W.OSAP_TIER && W.OSAP_TIER.menuHidden && W.OSAP_TIER.menuHidden("flight") ? "" : '<div class="sec rtsec" id="rt-flight"><h2>Flight plan</h2><p><button type="button" class="linkish" data-rt="flight">Plan a flight (airborne operation)</button> <span class="obs">aircraft, departure airfield, checkpoints, IP, drop zone and landing, as straight air legs with times.</span></p></div>') +
      '<div class="sec rtsec"><h2>Travel by</h2><div class="rtseg" role="group" aria-label="Travel by" id="rt-modes"></div><div id="rt-speed"></div></div>' +
      '<div class="sec rtsec"><h2>Waypoints</h2>' +
      '<form id="rt-find" class="rtfind" autocomplete="off"><input type="search" id="rt-q" placeholder="Place, lat/lon or MGRS" aria-label="Add a waypoint: place, lat/lon or MGRS" maxlength="120">' +
      '<button type="submit">Add</button></form>' +
      '<label class="rtchk"><input type="checkbox" id="rt-onlycc"' + (S.onlyCc ? " checked" : "") + "> Search " + E(ctx.name) + " only</label>" +
      '<div id="rt-found"></div><div id="rt-pts" class="rtrow"></div>' +
      '<div class="rtbtns"><button type="button" data-rt="tap" id="rt-tapbtn"></button><button type="button" data-rt="me">My location</button>' +
      '<button type="button" data-rt="rev">Reverse</button><button type="button" data-rt="clear">Clear</button>' +
      '<button type="button" data-rt="new" title="Keep this route on the map (saved under Saved routes) and start another">New route</button></div><div id="rt-onmap"></div>' +
      '<ol id="rt-wps" class="rtwps"></ol>' +
      '<div class="rtrow"><label>Depart (Zulu) <input type="datetime-local" id="rt-dep" step="60"></label><button type="button" data-rt="now">Now</button></div>' +
      '<div class="rtrow"><label>Stop at each waypoint <input type="number" id="rt-stop" min="0" max="1440" step="5" value="' + S.stopMin + '"> min</label>' +
      '<label>Units <select id="rt-unit"><option value="km">km</option><option value="mi">mi</option><option value="nm">nm</option></select></label></div></div>' +
      '<div class="sec rtsec" id="rt-res"><div id="rt-sum"></div><div id="rt-alt"></div><div id="rt-legs"></div></div>' +
      '<div class="sec rtsec" id="rt-srch"><h2>Search this route</h2>' +
      '<p class="obs">One brief of everything along the route: reports and news, hazards, movement restrictions, weather and light.</p>' +
      '<div class="rtrow"><label>Within <select id="rt-sbuf"><option>1</option><option>5</option><option>10</option><option>25</option></select> km</label>' +
      '<button type="button" data-rt="search" class="rtgo">Search this route</button></div>' +
      '<div id="rt-brief"></div><div id="rt-brep" class="rtbrep" hidden></div><div id="rt-rx"></div></div>' +
      '<div class="sec rtsec" id="rt-profs"><h2>Elevation</h2><div id="rt-prof"></div></div>' +
      '<div class="sec rtsec"><h2>Light</h2><div id="rt-sun"></div></div>' +
      '<div class="sec rtsec"><h2>Weather along the route</h2><div id="rt-wx"></div></div>' +
      '<div class="sec rtsec"><h2>Hazards near the route</h2><div class="rtrow"><label>Within <select id="rt-buf"><option>1</option><option>5</option><option>10</option><option>25</option></select> km</label></div>' +
      '<div id="rt-haz"></div><div id="rt-mob"></div></div>' +
      '<div class="sec rtsec"><details id="rt-dirbox"><summary>Turn-by-turn directions</summary><div id="rt-dir"></div></details></div>' +
      '<div class="sec rtsec"><h2>Save and share</h2><div class="rtbtns">' +
      '<button type="button" data-rt="gpx">GPX</button><button type="button" data-rt="kml">KML</button><button type="button" data-rt="geojson">GeoJSON</button>' + (W.OSAP_TAK ? '<button type="button" data-rt="tak" title="' + E(W.OSAP_TAK.tip) + '">TAK package</button>' : "") +
      '<button type="button" data-rt="print">Export PDF</button><button type="button" data-rt="link">Copy link</button><button type="button" data-rt="text">Copy as text</button>' +
      '<button type="button" data-rt="import">Import GPX/KML</button><input type="file" id="rt-file" accept=".gpx,.kml,.geojson,.json,application/gpx+xml,application/vnd.google-earth.kml+xml,application/geo+json" hidden></div>' +
      '<form id="rt-saveform" class="rtfind"><input type="text" id="rt-name" maxlength="60" placeholder="Name this route" aria-label="Route name"><button type="submit">Save</button></form>' +
      '<p class="obs" id="rt-msg" role="status"></p><div id="rt-saved"></div>' +
      '<p class="obs rtsrc">Sources: roads ' + ([HOST.osrm, HOST.valhalla].filter(function (h) { return h.url; }).map(function (h) { return E(h.name); }).join(" and ") || "none in this version") + " (" + E(HOST.osrm.data) + (W.OSAP_SOLD ? "" : ", fair use") + "); elevation " + E(HOST.elev.name) +
      "; weather " + E(HOST.wx.name) + "; places " + E(HOST.geo.name) + " and " + E(HOST.photon.name) + ". Bearings: " + G.MODEL + " magnetic model, WGS 84.</p></div>";
    el("rt-unit").value = S.unit; el("rt-buf").value = el("rt-sbuf").value = String(S.buf);
    setDepInput();
    wire();
  }
  function setDepInput() {
    var d = new Date(departMs()), p = function (n) { return ("0" + n).slice(-2); };
    var i = el("rt-dep"); if (i) i.value = d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate()) + "T" + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes());
  }
  function modesUi() {
    el("rt-modes").innerHTML = MODES.filter(function (m) { return modeOk(m.id); }).map(function (m) { return '<button type="button" data-mode="' + m.id + '" aria-pressed="' + (S.mode === m.id) + '">' + E(m.name) + "</button>"; }).join("");
    el("rt-speed").innerHTML = S.mode !== "line" ? "" : acUi() +
      '<div class="rtrow"><label>Speed <select id="rt-spd">' + SPEEDS.map(function (s) { return '<option value="' + s[0] + '"' + (S.speedId === s[0] ? " selected" : "") + ">" + E(s[1]) + " · " + s[2] + " km/h</option>"; }).join("") +
      (S.speedId === "acft" && acType(S.acft) ? '<option value="acft" selected>' + E(acType(S.acft).name) + " cruise · " + S.speed + " km/h</option>" : "") +
      '<option value="custom"' + (S.speedId === "custom" ? " selected" : "") + '>Custom</option></select></label><label>km/h <input type="number" id="rt-kmh" min="0.5" max="2000" step="0.5" value="' + S.speed + '"></label></div>' +
      '<p class="obs">Straight lines on the great circle between waypoints, at a steady speed. Use it for cross-country foot or vehicle legs, boats and aircraft; it knows nothing of terrain or obstacles.</p>';
    var fl = el("rt-evfootl"); if (fl) fl.hidden = S.mode !== "foot";
    el("rt-tapbtn").textContent = S.tap ? "Tap map: on" : "Tap map: off";
    el("rt-tapbtn").setAttribute("aria-pressed", String(S.tap));
  }
  /* the Aircraft row of Straight line: grouped drop-down, the type's figures, and a note when the route is longer than its range */
  function acUi() {
    var Z = W.OSAP_DZ, a = acType(S.acft);
    if (Z && Z.aircraftReady && acList().length < 2 && !S.acWait) {
      S.acWait = true;
      Z.aircraftReady().then(function () { S.acWait = false; if (S.acft && !acType(S.acft)) S.acft = ""; if (S.mode === "line" && el("rt-speed")) modesUi(); });
    }
    var opts = Z && Z.aircraftOptions && acList().length > 1 ? Z.aircraftOptions({ sel: S.acft, noCustom: true }) : S.acWait ? '<option value="" disabled>Loading aircraft types…</option>' : "";
    var h = '<div class="rtrow"><label>Aircraft <select id="rt-ac" aria-label="Aircraft type"><option value="">None (set a speed below)</option>' + opts + "</select></label></div>";
    if (!a) return h;
    h += '<p class="obs" id="rt-acinfo">' + E(a.name) + ": cruise " + a.kt + " kt (" + Math.round(a.kt * 1.852) + " km/h)" + (a.range ? ", typical range " + a.range.toLocaleString("en-US") + " nm" : "") +
      (a.ceil ? ", ceiling " + a.ceil.toLocaleString("en-US") + " ft" : "") + ". Leg times use this cruise in still air, no wind or climb. Typical published figure, rounded; set the speed the aircrew gives you.</p>" +
      '<div id="rt-acrng">' + acRange() + "</div>";
    return h;
  }
  /* a note when the waypoints add up to more than the type's typical range; kept current as waypoints change (afterRoute) */
  function acRange() {
    var a = S.mode === "line" ? acType(S.acft) : null, nm = 0; if (!a || !a.range) return "";
    for (var i = 0; i < S.wps.length - 1; i++) nm += G.dist([S.wps[i].lat, S.wps[i].lon], [S.wps[i + 1].lat, S.wps[i + 1].lon]) / 1852;
    return nm > a.range ? '<p class="bad" id="rt-acrange">This route is ' + Math.round(nm).toLocaleString("en-US") + " nm, longer than the " + E(a.name) + "'s typical range of " + a.range.toLocaleString("en-US") + " nm. Plan fuel stops or refueling.</p>" : "";
  }
  function wpsUi() {
    var box = el("rt-wps"); if (!box) return;
    if (!S.wps.length) { box.innerHTML = '<li class="obs">No waypoints yet. Tap the map, search above, or type a position.</li>'; return; }
    var r = S.routes[S.sel], dep = departMs();
    box.innerHTML = S.wps.map(function (w, i) {
      var eta = r && r.t && r.bounds ? dep + (r.t[r.bounds[i]] + (i ? 0 : 0)) * 1000 : null;
      return '<li><span class="rtl">' + LET.charAt(i) + '</span><div class="rtw"><input type="text" value="' + E(w.name) + '" data-wn="' + i + '" maxlength="60" placeholder="' + (i ? i === S.wps.length - 1 ? "End" : "Waypoint" : "Start") + '" aria-label="Name of ' + LET.charAt(i) + '">' +
        '<code>' + E(G.mgrs(w.lat, w.lon, 5) || G.fmtLL(w.lat, w.lon)) + "</code>" + (eta ? '<span class="obs">' + (i ? "Arrive " : "Depart ") + E(when(eta)) + "</span>" : "") + "</div>" +
        '<span class="rtwb"><button type="button" data-wu="' + i + '" aria-label="Move ' + LET.charAt(i) + ' up"' + (i ? "" : " disabled") + ">↑</button>" +
        '<button type="button" data-wd="' + i + '" aria-label="Move ' + LET.charAt(i) + ' down"' + (i < S.wps.length - 1 ? "" : " disabled") + ">↓</button>" +
        '<button type="button" data-wx="' + i + '" aria-label="Remove ' + LET.charAt(i) + '">×</button></span></li>';
    }).join("");
  }
  /* the analyst's saved points in this country (Point on the map toolbar, assets/osap-atak.js) as waypoints */
  function ptsHere() { var A = W.OSAP_ATAK; return A && A.points ? A.points().filter(function (p) { return p && isFinite(p.lat) && isFinite(p.lon); }) : []; }
  function ptsUi() {
    var box = el("rt-pts"); if (!box) return;
    var P = ptsHere(), cur = el("rt-ptsel"), was = cur ? cur.value : "";
    if (!P.length) { box.innerHTML = ""; box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = '<label>Saved point <select id="rt-ptsel">' + P.map(function (p) {
      return '<option value="' + E(p.id) + '"' + (p.id === was ? " selected" : "") + ">" + E(clean(p.n, 40) || "Point") + " · " + E(G.mgrs(p.lat, p.lon, 5) || G.fmtLL(p.lat, p.lon)) + "</option>"; }).join("") +
      '</select></label><button type="button" data-rt="addpt">Add</button>';
  }
  function msg(t) { var m = el("rt-msg"); if (m) m.textContent = t || ""; }

  /* ---------- events ---------- */
  function wire() {
    var rail = S.ctx.rail;
    /* the side panel element is shared with the other data sets, so its own listeners are added once and check the view */
    if (!rail.__rt) {
      rail.__rt = true;
      rail.addEventListener("click", function (e) { if (isRoute()) onClick(e); });
      rail.addEventListener("change", function (e) { if (isRoute()) onChange(e); });
      rail.addEventListener("input", function (e) { if (isRoute() && e.target.hasAttribute("data-wn")) { var i = +e.target.getAttribute("data-wn"); if (S.wps[i]) { S.wps[i].name = clean(e.target.value, 60); keepCur(); drawWps(); } } });
    }
    el("rt-find").addEventListener("submit", function (e) { e.preventDefault(); find(el("rt-q").value); });
    el("rt-saveform").addEventListener("submit", function (e) { e.preventDefault(); saveRoute(el("rt-name").value); });
    el("rt-file").addEventListener("change", function (e) { var f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) importFile(f); });
    var prof = el("rt-prof");
    prof.addEventListener("pointermove", profHover); prof.addEventListener("pointerleave", function () { hoverAt(null); });
  }
  function onClick(e) {
    var b = e.target.closest && e.target.closest("button"); if (!b || !S.ctx.rail.contains(b)) return;
    if (b.hasAttribute("data-mode")) { S.mode = b.getAttribute("data-mode"); prefs(); keepCur(); modesUi(); plan(); return; }
    if (b.hasAttribute("data-wu")) { var i = +b.getAttribute("data-wu"); if (i > 0) { var t = S.wps[i]; S.wps[i] = S.wps[i - 1]; S.wps[i - 1] = t; changed(); } return; }
    if (b.hasAttribute("data-wd")) { var j = +b.getAttribute("data-wd"); if (j < S.wps.length - 1) { var u = S.wps[j]; S.wps[j] = S.wps[j + 1]; S.wps[j + 1] = u; changed(); } return; }
    if (b.hasAttribute("data-wx")) { S.wps.splice(+b.getAttribute("data-wx"), 1); changed(); return; }
    if (b.hasAttribute("data-add")) { var f = (S.found || [])[+b.getAttribute("data-add")]; if (f) { S.fitNext = true; add(f.lat, f.lon, f.name); S.found = null; el("rt-found").innerHTML = ""; el("rt-q").value = ""; } return; }
    if (b.hasAttribute("data-alt")) { S.sel = +b.getAttribute("data-alt"); afterRoute(); return; }
    if (b.hasAttribute("data-evopen")) { evOpen(b.getAttribute("data-evopen")); return; }
    if (b.hasAttribute("data-evdel")) { var ei = b.getAttribute("data-evdel"); lsSet(EV_KEY, evAll().filter(function (x) { return x.id !== ei; })); evSavedUi(); return; }
    if (b.hasAttribute("data-zoom")) { var p = b.getAttribute("data-zoom").split(","); S.ctx.map.setView([+p[0], +p[1]], Math.max(S.ctx.map.getZoom(), 12)); return; }
    if (b.hasAttribute("data-show")) { showSaved(b.getAttribute("data-show")); return; }
    if (b.hasAttribute("data-load")) { loadRoute(b.getAttribute("data-load")); return; }
    if (b.hasAttribute("data-del")) { var id = b.getAttribute("data-del"); lsSet(SKEY, savedAll().filter(function (x) { return x.id !== id; })); savedUi(); drawKept(); return; }
    var k = b.getAttribute("data-rt");
    if (k === "tap") { S.tap = !S.tap; modesUi(); }
    else if (k === "addpt") { var sp = el("rt-ptsel"), pt = sp && ptsHere().filter(function (x) { return x.id === sp.value; })[0]; if (pt) { S.fitNext = true; add(pt.lat, pt.lon, pt.n); } }
    else if (k === "me") myLocation();
    else if (k === "rev") { S.wps.reverse(); changed(); }
    else if (k === "clear") { S.wps = []; changed(); }
    else if (k === "new") newRoute();
    else if (k === "places") { if (W.OSAP_PLACES) W.OSAP_PLACES.open(); }
    else if (k === "now") { S.depart = null; setDepInput(); retime(); }
    else if (k === "gpx" || k === "kml" || k === "geojson" || k === "tak") exportFile(k);
    else if (k === "print") printSheet();
    else if (k === "link") copy(shareLink(), b);
    else if (k === "text") copy(asText(), b);
    else if (k === "import") el("rt-file").click();
    else if (k === "layers") { var mb = D.querySelector(".mlbtn"); if (mb) mb.click(); }
    else if (k === "search") search();
    else if (k === "evac") evPlan();
    else if (k === "preview") preview(b);
    else if (k === "nav") navigate(b);
    else if (k === "fit") fit();
    else if (k === "comms") { /* Comms planning > Coverage checks phone and data coverage segment by segment along this route */
      W.OSAP_COMMSPLAN_WANT = "route";
      if (W.OSAP_COMMSPLAN && D.documentElement.getAttribute("data-view") === "comms") { W.OSAP_COMMSPLAN_WANT = null; W.OSAP_COMMSPLAN.routeCorridor(); }
      else if (W.TSAP && W.TSAP.setView) { W.TSAP.setView("comms"); D.dispatchEvent(new Event("osap:view")); } }
    else if (k === "evsave") evSave();
    else if (k === "flight") { if (W.OSAP_FLIGHT_GO) W.OSAP_FLIGHT_GO({}); }
    else if (k === "epe") { if (W.OSAP_EPE_GO) W.OSAP_EPE_GO(S.wps.length ? { at: [S.wps[0].lat, S.wps[0].lon], how: "Route waypoint A" } : {}); }
    else if (k === "goto") { var to = el(b.getAttribute("data-to")); if (to) { if (to.tagName === "DETAILS") to.open = true; to.scrollIntoView({ behavior: "smooth", block: "start" }); } }
  }
  function onChange(e) {
    var t = e.target, id = t.id;
    if (id === "rt-unit") { S.unit = t.value; prefs(); afterRoute(); }
    else if (id === "rt-buf" || id === "rt-sbuf") { S.buf = +t.value; el("rt-buf").value = el("rt-sbuf").value = String(S.buf); prefs(); hazards(); if (S.srch) search(); }
    else if (id === "rt-onlycc") { S.onlyCc = t.checked; prefs(); }
    else if (id === "rt-evfoot") { S.evFoot = t.value; prefs(); }
    else if (id === "rt-stop") { S.stopMin = Math.max(0, Math.min(1440, +t.value || 0)); keepCur(); retime(); }
    else if (id === "rt-dep") { var ms = Date.parse(t.value + ":00Z"); if (isFinite(ms)) { S.depart = ms; retime(); } }
    else if (id === "rt-ac") { setAcft(t.value); prefs(); keepCur(); modesUi(); plan(); }
    else if (id === "rt-spd") { if (t.value === "acft") return; S.speedId = t.value; S.acft = ""; var s = SPEEDS.filter(function (x) { return x[0] === t.value; })[0]; if (s) S.speed = s[2]; prefs(); keepCur(); modesUi(); plan(); }
    else if (id === "rt-kmh") { var v = +t.value; if (v > 0 && v <= 2000) { S.speed = v; S.speedId = "custom"; S.acft = ""; prefs(); keepCur(); modesUi(); plan(); } }
  }
  function add(lat, lon, name) {
    if (S.wps.length >= MAX_WP) { msg("Up to " + MAX_WP + " waypoints."); return; }
    S.wps.push(cleanWps([{ lat: lat, lon: lon, name: name }])[0]); changed();
  }
  function changed() { S.wps = cleanWps(S.wps); keepCur(); wpsUi(); drawKept(); drawWps(); plan(); }
  function retime() { S.routes.forEach(function (r) { r.cum = null; }); afterRoute(true); }

  /* ---------- finding places ---------- */
  function find(q) {
    q = clean(q, 120); if (q.length < 2) return;
    var p = G.parse(q);
    if (p) { S.fitNext = true; add(p.lat, p.lon, p.how === "MGRS" ? q.toUpperCase() : ""); el("rt-q").value = ""; el("rt-found").innerHTML = ""; return; }
    var box = el("rt-found"), c = S.ctx.cc, iso = c === "oki" ? "JP" : c.toUpperCase(), ctr = S.ctx.map.getCenter();
    box.innerHTML = '<p class="obs">Searching…</p>';
    var a = getJSON("https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(q) + "&count=8&language=en&format=json" + (S.onlyCc && /^[A-Z]{2}$/.test(iso) ? "&countryCode=" + iso : ""), 12000)
      .then(function (j) { return (j && j.results || []).map(function (g) { return { name: g.name, sub: [g.admin1, g.country].filter(Boolean).join(", "), lat: g.latitude, lon: g.longitude, src: "GeoNames" }; }); }, function (e) { return { err: "Town search: " + e.message }; });
    var b = getJSON(HOST.photon.url + "api/?q=" + encodeURIComponent(q) + "&limit=8&lang=en&lat=" + ctr.lat.toFixed(3) + "&lon=" + G.wrap(ctr.lng).toFixed(3), 12000)
      .then(function (j) { return (j && j.features || []).filter(function (f) { return !S.onlyCc || !f.properties.countrycode || f.properties.countrycode.toLowerCase() === (c === "oki" ? "jp" : c); }).map(function (f) {
        var pr = f.properties; return { name: pr.name || pr.street || "", sub: [pr.osm_value, pr.city || pr.county, pr.state, pr.country].filter(Boolean).join(", "), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], src: "OpenStreetMap" }; }); },
        function (e) { return { err: "Place search: " + e.message }; });
    Promise.all([a, b]).then(function (res) {
      var list = [], errs = [];
      res.forEach(function (r) { if (r && r.err) errs.push(r.err); else list = list.concat(r || []); });
      list = list.filter(function (x) { return isFinite(x.lat) && isFinite(x.lon) && x.name; }).slice(0, 14);
      S.found = list;
      box.innerHTML = (list.length ? '<ul class="rtfound">' + list.map(function (x, i) { return '<li><button type="button" data-add="' + i + '">Add</button><span><b>' + E(x.name) + "</b> " + E(x.sub) + ' <i class="obs">' + E(x.src) + "</i></span></li>"; }).join("") + "</ul>"
        : '<p class="obs">No places found for "' + E(q) + '".' + (S.onlyCc ? " Untick the country box to search everywhere." : "") + "</p>") +
        (errs.length ? '<p class="obs rtbad">' + E(errs.join(" · ")) + "</p>" : "");
    });
  }
  function myLocation() {
    var L1 = W.OSAP_LOC, h = L1 && L1.here && L1.here();
    if (h && isFinite(h.lat)) { S.wps.unshift(cleanWps([{ lat: h.lat, lon: h.lon, name: "My location" }])[0]); if (S.wps.length > MAX_WP) S.wps.pop(); changed(); return; }
    if (!navigator.geolocation) { msg("This browser cannot give a position."); return; }
    msg("Asking this device for its position…");
    navigator.geolocation.getCurrentPosition(function (p) {
      msg("Position used once as the start (±" + Math.round(p.coords.accuracy) + " m); it is not stored anywhere.");
      S.wps.unshift(cleanWps([{ lat: p.coords.latitude, lon: p.coords.longitude, name: "My location" }])[0]); if (S.wps.length > MAX_WP) S.wps.pop(); changed();
    }, function (e) { msg("No position: " + (e.code === 1 ? "permission was refused." : e.message || "unavailable.")); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  }

  /* ---------- planning ---------- */
  function plan() {
    clearTimeout(S.planT);
    S.planT = setTimeout(planNow, 350);
  }
  function planNow() {
    var tok = ++S.token;
    S.evac = null; S.evTok++;
    S.routes = []; S.sel = 0; S.err = ""; S.elev = null; S.elevErr = ""; S.wx = null; S.wxErr = ""; S.haz = null;
    if (S.wps.length < 2) { S.busy = false; afterRoute(); return; }
    var mode = MODES.filter(function (m) { return m.id === S.mode; })[0] || MODES[0];
    if (!mode.road) { S.routes = [straight(S.wps, S.speed)]; S.busy = false; afterRoute(); return; }
    S.busy = true; afterRoute();
    roadRoutes(mode.id, S.wps).then(function (rs) {
      if (tok !== S.token) return;
      S.busy = false; S.routes = rs; afterRoute();
    }, function (e) {
      if (tok !== S.token) return;
      S.busy = false; S.err = "Road routing did not answer (" + e.message + "). Showing straight lines at 40 km/h instead; try again later or pick Straight line.";
      S.routes = [straight(S.wps, 40)]; S.routes[0].fallback = true; afterRoute();
    });
  }
  /* after a route arrives (or the unit, departure or stop time changes): redraw, then fill the slower sections one by one */
  function afterRoute(timeOnly) {
    evSync();
    if (S.pvR && S.pvR !== S.routes[S.sel] && W.OSAP_PREVIEW && W.OSAP_PREVIEW.isOpen()) { S.pvR = null; W.OSAP_PREVIEW.close(); }
    drawRoute(); sumUi(); wpsUi(); evUi(); if (!timeOnly) staleSearch();
    var ar = el("rt-acrng"); if (ar) ar.innerHTML = acRange();
    if (!S.routes.length && S.fitNext && S.wps.length === 1 && !S.busy) { S.fitNext = false; fit(); }
    if (!S.routes.length) { ["rt-prof", "rt-sun", "rt-wx", "rt-haz", "rt-dir"].forEach(function (id) { var x = el(id); if (x) x.innerHTML = '<p class="obs">' + (S.busy ? "Planning…" : "Add at least two waypoints.") + "</p>"; }); mobUi(); return; }
    prep(S.routes[S.sel]);
    if (S.fitNext && !S.busy) { S.fitNext = false; fit(); }
    sunUi(); dirUi(); mobUi();
    if (!timeOnly || !S.elev) elevation(); else profUi();
    weather(); hazards();
  }
  /* on a phone the folded sheet's bar carries a Go button, so navigation starts with the map in full view (Google and Apple put Start there too) */
  function goBtn(on) {
    var h = el("rail-handle"), b = el("rt-hgo");
    if (!on || !h || !roads("car")) { if (b) b.remove(); return; }
    if (b) return;
    b = D.createElement("button"); b.type = "button"; b.id = "rt-hgo"; b.textContent = "Go"; b.title = "Start turn-by-turn navigation along this route";
    ["pointerdown", "touchstart", "mousedown"].forEach(function (t) { b.addEventListener(t, function (e) { e.stopPropagation(); }); });
    b.addEventListener("click", function (e) { e.stopPropagation(); if (isRoute()) navigate(b); });
    h.insertBefore(b, h.querySelector(".chev"));
  }
  function sumUi() {
    var box = el("rt-sum"), alt = el("rt-alt"), lg = el("rt-legs"); if (!box) return;
    /* on a phone the folded bottom sheet shows this one line, so the route can be read with the map in full view */
    var res = el("rt-res");
    function note(t) { if (res) res.setAttribute("data-sheet-note", t); }
    goBtn(!S.busy && S.routes.length > 0);
    if (S.busy) { note("Planning the route…"); box.innerHTML = '<p class="obs">Planning the route…</p>'; alt.innerHTML = lg.innerHTML = ""; return; }
    if (!S.routes.length) { note(S.wps.length ? "Tap the map to add the next waypoint" : "Tap the map to add waypoints"); box.innerHTML = S.wps.length ? '<p class="obs">Add one more waypoint to plan a route.</p>' : ""; alt.innerHTML = lg.innerHTML = ""; return; }
    var r = prep(S.routes[S.sel]), dep = departMs(), arr = dep + r.total * 1000;
    note(dist(r.m) + " · " + dur(r.total) + " · arrive " + zOnly(arr));
    box.innerHTML = (S.err ? '<p class="rtbad">' + E(S.err) + "</p>" : "") + (r.note ? '<p class="obs">' + E(r.note) + "</p>" : "") +
      '<div class="rtkpi"><div><b>' + E(dist(r.m)) + "</b><span>distance</span></div><div><b>" + E(dur(r.total)) + "</b><span>time" + (S.stopMin && S.wps.length > 2 ? " with stops" : "") + "</span></div>" +
      "<div><b>" + E(zOnly(arr)) + "</b><span>arrive</span></div></div>" +
      '<p class="obs">Depart ' + E(when(dep)) + " · arrive " + E(when(arr)) + ". " + (r.road ? "Times are the router's estimate for normal traffic." : r.xc ? "Cross-country estimate at off-path walking pace (about 3 km/h on the flat), slowed by slope and seasonal water, with no time for water crossings; averages " + r.kmh + " km/h without rests." : "At " + r.kmh + " km/h without stops for terrain.") + "</p>" +
      '<div class="rtbtns">' + (roads("car") ? '<button type="button" data-rt="nav" class="rtgo rtnavgo" title="Turn-by-turn navigation along this route from where you are: follows you, speaks the turns and re-routes if you leave the route">Navigate</button>' : "") + '<button type="button" data-rt="search" class="rtgo">Search this route</button><button type="button" data-rt="fit" title="Fit the map to this route">Zoom to route</button><button type="button" data-rt="preview" title="Step through the route with street-level pictures where they exist, satellite, terrain or map where not">Preview route</button><button type="button" data-rt="comms" title="Phone and data coverage segment by segment along this route, in Comms planning">Comms along route</button></div>';
    alt.innerHTML = S.routes.length > 1 ? '<div class="rtalts">' + S.routes.map(function (x, i) {
      return '<button type="button" data-alt="' + i + '" aria-pressed="' + (i === S.sel) + '"><b>' + E(x.label || (i ? "Alternative " + i : "Fastest")) + "</b> " + E(dist(x.m)) + " · " + E(dur(x.s)) + "</button>";
    }).join("") + "</div>" : "";
    var rows = [], t = 0;
    for (var i = 0; i < S.wps.length - 1; i++) {
      var a = [S.wps[i].lat, S.wps[i].lon], b = [S.wps[i + 1].lat, S.wps[i + 1].lon], inv = G.inverse(a, b), dc = G.decl(a[0], a[1]), L0 = r.legs[i] || { m: inv.m, s: 0 };
      rows.push("<tr><td>" + LET.charAt(i) + "–" + LET.charAt(i + 1) + "</td><td>" + E(dist(L0.m)) + "</td><td>" + E(dur(L0.s)) + "</td><td>" + E(G.fmtBrg(inv.b1)) + "</td><td>" + E(G.fmtBrg(inv.b1 - dc)) + "</td><td>" + E(zOnly(dep + r.t[r.bounds[i + 1]] * 1000)) + "</td></tr>");
    }
    lg.innerHTML = '<table class="rttab"><thead><tr><th>Leg</th><th>Dist</th><th>Time</th><th title="True bearing from start to end of the leg">True</th><th title="Magnetic bearing (' + G.MODEL + ')">Mag</th><th>Arrive</th></tr></thead><tbody>' + rows.join("") + "</tbody></table>" +
      (r.road ? '<p class="obs">Bearings are straight from each waypoint to the next, not the road\'s turns.</p>' : "");
  }

  /* ---------- map ---------- */
  function ensureLayer() {
    var map = S.ctx.map;
    if (!map.getPane("routepane")) { map.createPane("routepane"); map.getPane("routepane").style.zIndex = 660; }
    /* waypoints get a pane of their own above the lines, so the route never draws over them */
    if (!map.getPane("routewppane")) { map.createPane("routewppane"); map.getPane("routewppane").style.zIndex = 662; }
    if (!S.svg) S.svg = L.svg({ pane: "routepane" });
    if (!S.layer) { S.layer = L.layerGroup(); S.kept = L.layerGroup().addTo(S.layer); S.lines = L.layerGroup().addTo(S.layer); S.marks = L.layerGroup().addTo(S.layer); S.hz = L.layerGroup().addTo(S.layer); S.rxl = L.layerGroup().addTo(S.layer); }
    if (!S.ctx.layer.hasLayer(S.layer)) S.ctx.layer.addLayer(S.layer);
  }
  function drawRoute() {
    ensureLayer(); S.lines.clearLayers();
    S.routes.forEach(function (r, i) {
      if (i === S.sel) return;
      var alt = L.polyline(r.coords, { pane: "routepane", renderer: S.svg, color: "#868e96", weight: 5, opacity: 0.75 });
      alt.bindTooltip(E((r.label || (i ? "Alternative " + i : "Fastest")) + ": " + dist(r.m) + ", " + dur(r.s) + ". Tap to use it."), { sticky: true });
      alt.on("click", function (e) { if (e.originalEvent) L.DomEvent.stop(e.originalEvent); S.sel = i; afterRoute(); });
      alt.addTo(S.lines);
    });
    var r = S.routes[S.sel];
    if (r) {
      L.polyline(r.coords, { pane: "routepane", renderer: S.svg, color: "#fff", weight: 8, opacity: 0.9, interactive: false }).addTo(S.lines);
      var main = L.polyline(r.coords, { pane: "routepane", renderer: S.svg, color: r.road ? "#1c7ed6" : "#e8590c", weight: 4.5, dashArray: r.road ? null : "10 7" });
      main.bindPopup(function () { return '<div data-keep-pop="1"><h3>Planned route</h3><p>' + E(dist(r.m)) + " · " + E(dur(r.total)) + "</p><p class=\"obs\">" + (r.src ? "Routed by " + E(r.src.name) + " on " + E(r.src.data) : "Straight lines at " + r.kmh + " km/h") + ". A planning aid, not a record.</p></div>"; });
      main.addTo(S.lines);
    }
    legend();
    drawKept();
    drawWps();
  }
  function drawWps() {
    if (!S.layer) return;
    S.marks.clearLayers();
    S.wps.forEach(function (w, i) {
      var m = L.marker([w.lat, w.lon], { pane: "routewppane", draggable: true, keyboard: true, title: wpName(i) + ": drag to move",
        // the start point, waypoint and release point, each with its letter
        icon: W.OSAP_SYM && W.OSAP_SYM.tag ? W.OSAP_SYM.tag(i === 0 ? "g_start" : i === S.wps.length - 1 ? "g_release" : "g_waypoint", LET.charAt(i), { cls: "rtv" + (i === 0 ? " s" : i === S.wps.length - 1 ? " e" : ""), scale: 0.8 })
          : L.divIcon({ className: "rtv" + (i === 0 ? " s" : i === S.wps.length - 1 ? " e" : ""), html: "<span>" + LET.charAt(i) + "</span>", iconSize: [26, 26], iconAnchor: [13, 13] }) });
      var pop = D.createElement("div"); pop.setAttribute("data-keep-pop", "1");
      pop.innerHTML = "<h3>" + E(wpName(i)) + "</h3><p><code>" + E(G.mgrs(w.lat, w.lon) || "") + "</code><br>" + E(G.fmtLL(w.lat, w.lon)) + "</p><p class=\"obs\">Waypoint you placed; drag to move it.</p>" +
        '<div class="rtpb"><button type="button" data-wpdel="' + i + '" aria-label="Delete waypoint ' + LET.charAt(i) + '">Delete waypoint</button></div>';
      /* Delete in the popup: same as the list's ×, so the route plans again without it */
      pop.querySelector("[data-wpdel]").addEventListener("click", function (e) { L.DomEvent.stop(e); S.ctx.map.closePopup(); if (S.wps[i]) { S.wps.splice(i, 1); changed(); } });
      m.bindPopup(pop);
      m.on("dragend", function (e) { var ll = e.target.getLatLng(); S.wps[i].lat = ll.lat; S.wps[i].lon = G.wrap(ll.lng); changed(); });
      m.addTo(S.marks);
      if (S.ctx.put) S.ctx.put("rt:" + i, m);
    });
    /* the list beside the map (index.html) lists the route and its waypoints by name */
    D.dispatchEvent(new Event("osap:route"));
  }
  function legend() {
    var Lg = W.OSAP_LEGEND; if (!Lg) return;
    Lg.set("route", S.routes.length ? '<h3>Route</h3><div><span class="rtsw" style="background:#1c7ed6"></span>Planned route on roads</div><div><span class="rtsw" style="background:#e8590c"></span>Straight-line route</div>' +
      (S.routes.length > 1 ? '<div><span class="rtsw" style="background:#868e96"></span>Alternative (tap to use)</div>' : "") + '<div><span class="rtsw" style="background:#c92a2a;height:8px;width:8px;border-radius:50%"></span>Hazard near the route</div>' +
      (S.srch && !S.srch.stale && S.srch.rx && S.srch.rx.length ? '<div><span class="rtsw" style="background:#6a1b9a;height:8px;width:8px;border-radius:50%"></span>Movement restriction (OpenStreetMap; tap for its kind)</div>' : "") : "", S.ctx.rail);
  }
  /* taps on the map add a waypoint while the Route tab is open (not while measuring or drawing an area) */
  var down = null;
  function mine(e) {
    var ctx = S.ctx; if (!ctx || !S.tap || D.documentElement.getAttribute("data-view") !== "route" || D.documentElement.classList.contains("epe-picking")) return false;
    /* while Route preview is open, a tap on the route previews that place instead of adding a waypoint */
    if (D.documentElement.classList.contains("rtpv-on")) return false;
    var mapEl = ctx.map.getContainer();
    if (!mapEl.contains(e.target) || mapEl.classList.contains("measuring") || D.querySelector("#area-ctl .areahint")) return false;
    if (e.target.closest && e.target.closest(".leaflet-control,.leaflet-popup,.rtv,.leaflet-interactive,.leaflet-marker-icon")) return false;
    return true;
  }
  W.addEventListener("pointerdown", function (e) { down = mine(e) ? [e.clientX, e.clientY] : null; }, true);
  W.addEventListener("click", function (e) {
    if (!mine(e)) return;
    e.preventDefault(); e.stopPropagation();
    var d = down; down = null;
    if (!d || Math.abs(d[0] - e.clientX) > 6 || Math.abs(d[1] - e.clientY) > 6) return;
    var ll = S.ctx.map.mouseEventToLatLng(e); add(ll.lat, ll.lng, "");
  }, true);

  /* ---------- elevation profile ---------- */
  function elevation() {
    var r = S.routes[S.sel], tok = S.token, box = el("rt-prof"); if (!r || !box) return;
    var pts = sample(r, 100);
    box.innerHTML = '<p class="obs">Loading elevation…</p>';
    getJSON("https://api.open-meteo.com/v1/elevation?latitude=" + pts.map(function (p) { return p.p[0].toFixed(4); }).join(",") + "&longitude=" + pts.map(function (p) { return G.wrap(p.p[1]).toFixed(4); }).join(","), 15000)
      .then(function (j) {
        if (tok !== S.token || r !== S.routes[S.sel]) return;
        var h = (j && j.elevation) || []; if (h.length !== pts.length) throw new Error("unexpected answer");
        S.elev = pts.map(function (p, i) { return { p: p.p, m: p.m, t: p.t, h: isFinite(h[i]) ? h[i] : null }; }); S.elevErr = ""; profUi();
      }).catch(function (e) { if (tok !== S.token) return; S.elev = null; S.elevErr = "Elevation did not answer (" + e.message + ")."; profUi(); });
  }
  function profUi() {
    var box = el("rt-prof"); if (!box) return;
    if (!S.elev) { box.innerHTML = S.elevErr ? '<p class="rtbad">' + E(S.elevErr) + "</p>" : ""; return; }
    var P = S.elev.filter(function (x) { return x.h != null; }); if (P.length < 2) { box.innerHTML = '<p class="obs">No elevation for this route.</p>'; return; }
    var up = 0, dn = 0, mx = -Infinity, mn = Infinity, gr = 0;
    P.forEach(function (x, i) { mx = Math.max(mx, x.h); mn = Math.min(mn, x.h); if (i) { var d = x.h - P[i - 1].h, run = x.m - P[i - 1].m; if (d > 0) up += d; else dn -= d; if (run > 50) gr = Math.max(gr, Math.abs(d) / run * 100); } });
    var Wd = 320, H = 110, pad = 26, tot = P[P.length - 1].m || 1, lo = Math.floor(mn / 10) * 10, hi = Math.max(lo + 20, Math.ceil(mx / 10) * 10);
    var xs = function (m) { return pad + (Wd - pad - 4) * m / tot; }, ys = function (h) { return 6 + (H - 22) * (1 - (h - lo) / (hi - lo)); };
    var d = P.map(function (x, i) { return (i ? "L" : "M") + xs(x.m).toFixed(1) + " " + ys(x.h).toFixed(1); }).join(" ");
    var ft = S.unit === "mi", hu = function (h) { return ft ? Math.round(h * 3.28084).toLocaleString("en-GB") + " ft" : Math.round(h).toLocaleString("en-GB") + " m"; };
    box.innerHTML = '<div class="rtkpi small"><div><b>' + E(hu(up)) + "</b><span>climb</span></div><div><b>" + E(hu(dn)) + "</b><span>descent</span></div><div><b>" + E(hu(mn)) + "–" + E(hu(mx)) + "</b><span>range</span></div>" +
      "<div><b>" + Math.round(gr) + "%</b><span>steepest (≈)</span></div></div>" +
      '<svg class="rtprof" viewBox="0 0 ' + Wd + " " + H + '" role="img" aria-label="Elevation profile from ' + E(hu(mn)) + " to " + E(hu(mx)) + '">' +
      '<path d="' + d + " L" + xs(tot).toFixed(1) + " " + (H - 16) + " L" + pad + " " + (H - 16) + ' Z" class="fill"/><path d="' + d + '" class="ln"/>' +
      '<text x="2" y="' + (ys(hi) + 4) + '" class="ax">' + E(hu(hi)) + '</text><text x="2" y="' + (ys(lo) + 2) + '" class="ax">' + E(hu(lo)) + "</text>" +
      '<text x="' + pad + '" y="' + (H - 3) + '" class="ax">0</text><text x="' + (Wd - 4) + '" y="' + (H - 3) + '" class="ax" text-anchor="end">' + E(dist(tot)) + "</text>" +
      '<line class="cur" x1="-10" x2="-10" y1="4" y2="' + (H - 16) + '"/></svg><p class="obs" id="rt-profr">Point at the profile to find the spot on the map. Heights from ' + E(HOST.elev.name) + " at 100 points; short climbs between points are missed.</p>";
  }
  function profHover(e) {
    var svg = e.target.closest && e.target.closest("svg.rtprof"); if (!svg || !S.elev) return;
    var b = svg.getBoundingClientRect(), f = (e.clientX - b.left) / b.width * 320, pad = 26, tot = S.elev[S.elev.length - 1].m || 1;
    var m = Math.max(0, Math.min(tot, (f - pad) / (320 - pad - 4) * tot)), best = S.elev[0];
    S.elev.forEach(function (x) { if (Math.abs(x.m - m) < Math.abs(best.m - m)) best = x; });
    var ln = svg.querySelector(".cur"), x = pad + (320 - pad - 4) * best.m / tot; ln.setAttribute("x1", x); ln.setAttribute("x2", x);
    var r = el("rt-profr"); if (r) r.textContent = dist(best.m) + " along · " + (best.h != null ? Math.round(best.h) + " m" : "no height") + " · " + zOnly(departMs() + best.t * 1000);
    hoverAt(best.p);
  }
  function hoverAt(p) {
    if (!S.layer) return;
    if (!p) { if (S.hov) { S.layer.removeLayer(S.hov); S.hov = null; } return; }
    if (!S.hov) S.hov = L.circleMarker(p, { pane: "routepane", renderer: S.svg, radius: 7, color: "#fff", weight: 3, fillColor: "#1c7ed6", fillOpacity: 1, interactive: false }).addTo(S.layer);
    else S.hov.setLatLng(p);
  }

  /* ---------- light ---------- */
  function sunUi() {
    var box = el("rt-sun"), r = S.routes[S.sel]; if (!box || !r) return;
    var dep = departMs(), arr = dep + r.total * 1000, a = S.wps[0], z = S.wps[S.wps.length - 1];
    function line(lbl, w, ms) {
      var s = G.sun(ms, w.lat, w.lon), f = function (t) { return t == null ? "–" : zOnly(t); };
      var polar = s.rise == null ? (G.sunAlt(ms, w.lat, w.lon) > 0 ? "Sun up all day" : "Sun down all day") : "";
      return "<tr><th>" + E(lbl) + "</th><td>" + (polar || f(s.bmnt) + "</td><td>" + f(s.rise) + "</td><td>" + f(s.set) + "</td><td>" + f(s.eent)) + "</td></tr>";
    }
    var pts = sample(r, 60), dark = 0, night = 0;
    pts.forEach(function (x) { var al = G.sunAlt(dep + x.t * 1000, x.p[0], x.p[1]); if (al < -0.833) dark++; if (al < -12) night++; });
    var mo = G.moon(dep + r.total * 500);
    box.innerHTML = '<table class="rttab"><thead><tr><th></th><th title="Begin morning nautical twilight">BMNT</th><th>Sunrise</th><th>Sunset</th><th title="End evening nautical twilight">EENT</th></tr></thead><tbody>' +
      line("Start " + LET.charAt(0), a, dep) + line("End " + LET.charAt(S.wps.length - 1), z, arr) + "</tbody></table>" +
      "<p>" + (dark ? "<b>About " + Math.round(dark / pts.length * 100) + "% of the trip is after sunset or before sunrise</b>" + (night ? ", " + Math.round(night / pts.length * 100) + "% in full darkness (sun below 12°)" : "") + "." : "All of the trip is in daylight.") +
      " Moon " + Math.round(mo.lit * 100) + "% lit, " + (mo.waxing ? "waxing" : "waning") + ".</p><p class=\"obs\">Times in Zulu on the local date; NOAA solar equations, moon from the mean lunar month (about ±5%).</p>";
  }

  /* ---------- weather along the route ---------- */
  function weather() {
    var r = S.routes[S.sel], box = el("rt-wx"), tok = S.token; if (!r || !box) return;
    var dep = departMs(), arr = dep + r.total * 1000, now = Date.now();
    if (dep > now + 15 * 864e5) { box.innerHTML = '<p class="obs">Forecasts reach 16 days ahead; this departure is later than that.</p>'; return; }
    if (arr < now - 90 * 864e5) { box.innerHTML = '<p class="obs">This trip is more than 90 days ago; no weather shown.</p>'; return; }
    var n = Math.min(8, Math.max(2, Math.round(r.m / 25000) + 1)), pts = sample(r, n), day = function (ms) { return new Date(ms).toISOString().slice(0, 10); };
    box.innerHTML = '<p class="obs">Loading the forecast for ' + n + " points…</p>";
    var url = "https://api.open-meteo.com/v1/forecast?latitude=" + pts.map(function (p) { return p.p[0].toFixed(3); }).join(",") + "&longitude=" + pts.map(function (p) { return G.wrap(p.p[1]).toFixed(3); }).join(",") +
      "&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,visibility&timezone=UTC&start_date=" + day(Math.min(dep, now)) + "&end_date=" + day(Math.max(arr, dep) + 3600e3);
    getJSON(url, 15000).then(function (j) {
      if (tok !== S.token || r !== S.routes[S.sel]) return;
      var arrj = Array.isArray(j) ? j : [j];
      var rows = pts.map(function (p, i) {
        var hr = arrj[i] && arrj[i].hourly; if (!hr) return null;
        var at = dep + p.t * 1000, key = new Date(Math.round(at / 3600e3) * 3600e3).toISOString().slice(0, 13) + ":00", k = hr.time.indexOf(key);
        if (k < 0) return null;
        return { p: p, at: at, t: hr.temperature_2m[k], pp: hr.precipitation_probability[k], pr: hr.precipitation[k], wc: hr.weather_code[k], ws: hr.wind_speed_10m[k], wg: hr.wind_gusts_10m[k], vis: hr.visibility[k] };
      });
      S.wx = rows;
      if (S.srch) glance();
      var bad = [];
      rows.forEach(function (x) { if (!x) return; if (x.wc >= 95) bad.push("thunderstorms"); if (x.pr >= 4) bad.push("heavy rain"); if (x.wg >= 60) bad.push("strong gusts"); if (x.vis != null && x.vis < 1000) bad.push("poor visibility"); });
      box.innerHTML = (bad.length ? '<p class="rtbad"><b>Watch for ' + E(bad.filter(function (v, i) { return bad.indexOf(v) === i; }).join(", ")) + ".</b></p>" : "") +
        '<table class="rttab"><thead><tr><th>Along</th><th>When</th><th>Sky</th><th>°C</th><th>Rain</th><th>Wind</th><th>Vis</th></tr></thead><tbody>' +
        rows.map(function (x, i) {
          if (!x) return "<tr><td>" + E(dist(pts[i].m)) + '</td><td colspan="6" class="obs">no forecast for that hour</td></tr>';
          return "<tr><td>" + E(dist(x.p.m)) + "</td><td>" + E(zOnly(x.at)) + "</td><td>" + E(WMO[x.wc] || "–") + "</td><td>" + (x.t != null ? Math.round(x.t) : "–") + "</td><td>" + (x.pp != null ? x.pp + "%" : "–") + (x.pr ? " " + x.pr + " mm" : "") +
            "</td><td>" + (x.ws != null ? Math.round(x.ws) : "–") + (x.wg ? "/" + Math.round(x.wg) : "") + " km/h</td><td>" + (x.vis != null ? (x.vis >= 10000 ? "10+ km" : (x.vis / 1000).toFixed(1) + " km") : "–") + "</td></tr>";
        }).join("") + '</tbody></table><p class="obs">Forecast for the hour you reach each point. ' + E(HOST.wx.name) + " model data; wind is mean/gust.</p>";
    }).catch(function (e) { if (tok !== S.token) return; S.wx = null; box.innerHTML = '<p class="rtbad">Weather did not answer (' + E(e.message) + ").</p>"; });
  }

  /* ---------- hazards near the route (what the app already holds; nothing new is fetched except the road-closure file) ---------- */
  function hazSources() {
    var out = [], T = W.TSAP, A = T && T.areaApi, cc = S.ctx ? S.ctx.cc : S.cc0 || "";
    function push(lat, lon, kind, title, url, date, src) { if (isFinite(+lat) && isFinite(+lon)) out.push({ p: [+lat, +lon], kind: kind, title: clean(title, 160), url: safeUrl(url), date: date || "", src: src || "" }); }
    ((T && T.records) || []).forEach(function (r) {
      if (r.lat == null || r.lon == null || (A && A.inPeriod && !A.inPeriod(r))) return;
      push(r.lat, r.lon, "Report", r.title || r.place, r.url, String(r.ts || "").slice(0, 10), (r.src && r.src.name) || "");
    });
    var rd = W.ASAP_ROADS; ((rd && rd.items) || []).forEach(function (x) { push(x.lat, x.lon, x.kind === "closure" ? "Road closure" : "Road notice", x.title, x.link, x.updated, "Road agency"); });
    var gd = W.ASAP_GDACS; ((gd && gd.events) || []).forEach(function (x) { if (x.current !== false) push(x.lat, x.lon, "Disaster alert", x.name, x.url, x.from, "GDACS"); });
    var q = W.ASAP_QUAKES; ((q && q.features) || []).forEach(function (x) { if (x.mag >= 4) push(x.lat, x.lon, "Earthquake M" + x.mag, x.place, x.url, new Date(x.time).toISOString().slice(0, 10), "USGS"); });
    var nq = W.ASAP_NQ; ((nq && nq.items) || []).forEach(function (x) { if (x.mag >= 4) push(x.lat, x.lon, "Earthquake M" + x.mag, x.place, x.link, x.time, x.agency); });
    var u = W.ASAP_UCDP; ((u && u.items) || []).forEach(function (x) { push(x.lat, x.lon, "Conflict event", x.where + (x.best ? " (" + x.best + " reported deaths)" : ""), "https://ucdp.uu.se/", x.date, "UCDP"); });
    var eo = W.ASAP_EONET; ((eo && eo.items) || []).forEach(function (x) { if (x.last) push(x.last.lat, x.last.lon, "Storm", x.title, x.link, x.last.date, x.srcs || "NASA EONET"); });
    var aoi = W.OSAP_AOI; if (aoi && aoi.list) out.aoi = aoi.list(cc);
    return out;
  }
  function hazards() {
    var r = S.routes[S.sel], box = el("rt-haz"); if (!r || !box) return;
    if (!W.ASAP_ROADS && !S.roadsAsked && /^https?:$/.test(location.protocol)) {
      S.roadsAsked = true; var s = D.createElement("script"); s.src = "data/live/roads.js"; s.async = true; s.onload = function () { hazards(); }; D.body.appendChild(s);
    }
    var pts = sample(r, Math.min(400, Math.max(40, Math.round(r.m / 1000)))), buf = S.buf * 1000, src = hazSources();
    var lat0 = Infinity, lat1 = -Infinity, lo0 = Infinity, lo1 = -Infinity;
    pts.forEach(function (x) { lat0 = Math.min(lat0, x.p[0]); lat1 = Math.max(lat1, x.p[0]); lo0 = Math.min(lo0, x.p[1]); lo1 = Math.max(lo1, x.p[1]); });
    var pad = buf / 111000 + 0.01, hits = [];
    src.forEach(function (h) {
      var lo = h.p[1]; while (lo < lo0 - 180) lo += 360; while (lo > lo1 + 180) lo -= 360;
      if (h.p[0] < lat0 - pad || h.p[0] > lat1 + pad || lo < lo0 - pad * 3 || lo > lo1 + pad * 3) return;
      var n = near(r, [h.p[0], lo], pts); if (n.d <= buf) { h.d = n.d; h.along = n.along; h.t = n.t; hits.push(h); }
    });
    var areas = [];
    (src.aoi || []).forEach(function (a) { var inside = pts.filter(function (x) { return inPoly(x.p, a.pts); }); if (inside.length) areas.push({ a: a, from: inside[0].m, to: inside[inside.length - 1].m }); });
    hits.sort(function (a, b) { return a.along - b.along; });
    S.haz = { hits: hits, areas: areas };
    S.hz.clearLayers();
    hits.slice(0, 200).forEach(function (h) {
      var m = W.OSAP_SYM && W.OSAP_SYM.mark ? W.OSAP_SYM.mark(h.p, W.OSAP_SYM.classify(h.kind, h.title), { pane: "routepane", badge: "#c92a2a", scale: 0.6, fillColor: "#c92a2a" })
        : L.circleMarker(h.p, { pane: "routepane", renderer: S.svg, radius: 6, color: "#fff", weight: 1.5, fillColor: "#c92a2a", fillOpacity: 0.9 });
      m.bindPopup('<div data-keep-pop="1"><h3>' + E(h.kind) + "</h3><p>" + E(h.title) + '</p><p class="obs">' + E(dist(h.d)) + " from the route, " + E(dist(h.along)) + " along" + (h.date ? " · " + E(h.date) : "") + (h.src ? " · " + E(h.src) : "") + "</p>" +
        (h.url ? '<p><a href="' + E(h.url) + '" target="_blank" rel="noopener noreferrer">Source</a></p>' : "") + "</div>");
      m.addTo(S.hz);
    });
    var dep = departMs();
    box.innerHTML = (areas.length ? '<p class="rtbad"><b>Crosses ' + areas.map(function (x) { return E(x.a.type + " " + x.a.name); }).join(", ") + "</b> (your saved areas).</p>" : "") +
      (hits.length ? '<p class="obs">' + hits.length + " within " + S.buf + " km, in order along the route" + (hits.length > 60 ? "; the first 60 are listed" : "") + ".</p><ol class=\"rthaz\">" + hits.slice(0, 60).map(function (h) {
        return '<li><button type="button" data-zoom="' + h.p[0].toFixed(5) + "," + h.p[1].toFixed(5) + '" title="Show on the map">' + E(dist(h.along)) + "</button><div><b>" + E(h.kind) + "</b> " + (h.url ? '<a href="' + E(h.url) + '" target="_blank" rel="noopener noreferrer">' + E(h.title) + "</a>" : E(h.title)) +
          '<span class="obs"> · ' + E(dist(h.d)) + " off · pass " + E(zOnly(dep + h.t * 1000)) + (h.date ? " · " + E(h.date) : "") + (h.src ? " · " + E(h.src) : "") + "</span></div></li>";
      }).join("") + "</ol>" : '<p class="obs">Nothing the app holds lies within ' + S.buf + " km of this route.</p>") +
      '<p class="obs">Checked: this country\'s reports in the chosen period, road closures (where agencies publish them), GDACS alerts, USGS and national earthquakes M4+, UCDP conflict events, storms and your saved NAI/TAI areas. An empty list is not a clearance.</p>';
  }
  function mobUi() {
    var box = el("rt-mob"); if (!box) return;
    box.innerHTML = W.OSAP_MOBILITY ? '<p class="obs">For cross-country legs, switch on <b>Ground mobility</b> in Layers to see go/no-go terrain under the route. <button type="button" class="linkish" data-rt="layers">Open Layers</button></p>' : "";
  }

  /* ---------- evacuation route ----------
     From waypoint A to the nearest suitable evacuation point (a U.S. embassy or consulate, an airport, a seaport or a border
     crossing, from the reference data OSAP_EVAC holds), weighing speed against the incidents reported near the road. For each
     of up to four nearest candidates: the routers' fastest ways, plus a detour the router is asked to make around the incidents
     reported nearest the fastest one (Valhalla exclude_locations, at most 50). Every option is scored by the incidents OSAP
     holds within EV_R of it in the chosen period, weighted by kind and age; the recommendation is the lowest score unless it
     more than doubles the time (plus an hour), then the quickest. The weighting is an estimate from open reporting, not a
     threat assessment, and an empty score is not a clearance. Control points (SP, CP1.., RP) are evenly spaced along the
     chosen line with grid, distance and time; mapped border crossings, reported checkpoints and incidents on the line itself
     are listed with them in order. A plan can be kept on this device (localStorage EV_KEY) and opened with no connection. */
  var EV_R = 2000, EV_KEY = "osap-evac-plans", EV_MAX = 20, EV_W = { conflict: 3, violent: 3, closure: 2, disaster: 2, report: 1, other: 1 };
  var EV_KINDS = { posts: "U.S. embassy or consulate", airports: "Major airport", seaports: "Seaport", crossings: "Border crossing", airfields: "Airfield", lz: "Landing zone candidate" };
  function evKindName(c) { return (c.i && c.i.kind) || EV_KINDS[c.k] || ""; }
  var EV_VIOLENT = /attack|bomb|blast|explos|shoot|gunfire|gunmen|clash|ambush|\bied\b|grenade|mortar|rocket|air ?strike|drone strike|kidnap|abduct|hostage|fighting|militant|insurgent|rebel|armed|riot|unrest|curfew|landmine|checkpoint/i;
  function evKind(h) {
    if (h.kind === "Conflict event") return "conflict";
    if (h.kind === "Road closure") return "closure";
    if (h.kind === "Disaster alert" || h.kind === "Storm") return "disaster";
    if (h.kind === "Report") return EV_VIOLENT.test(h.title || "") ? "violent" : "report";
    return "other";
  }
  /* the incidents to weigh: what the app holds (hazSources), in the last `days` days; undated items count at half weight */
  function evHaz(days) {
    var now = Date.now(), out = [];
    hazSources().forEach(function (h) {
      if (/^Earthquake/.test(h.kind) || h.kind === "Road notice") return;
      var t = Date.parse(String(h.date || "").slice(0, 10)), age = isFinite(t) ? Math.max(0, (now - t) / 864e5) : null;
      if (age != null && age > days) return;
      var k = evKind(h), w = EV_W[k] * (age == null ? 0.5 : Math.max(0.3, 1 - 0.7 * age / days));
      out.push({ p: h.p, kind: h.kind, k: k, w: w, title: h.title, url: h.url, date: h.date, src: h.src });
    });
    return out;
  }
  function withWps(w, f) { var keep = S.wps; S.wps = w; try { return f(); } finally { S.wps = keep; } }
  /* the incidents within EV_R of a route: { score, hits in order along it } */
  function evExposure(r, hz) {
    var pts = sample(r, Math.min(400, Math.max(40, Math.round(r.m / 500)))), lat0 = Infinity, lat1 = -Infinity, lo0 = Infinity, lo1 = -Infinity;
    pts.forEach(function (x) { lat0 = Math.min(lat0, x.p[0]); lat1 = Math.max(lat1, x.p[0]); lo0 = Math.min(lo0, x.p[1]); lo1 = Math.max(lo1, x.p[1]); });
    var pad = EV_R / 111000 + 0.01, hits = [], score = 0;
    hz.forEach(function (h) {
      var lo = h.p[1]; while (lo < lo0 - 180) lo += 360; while (lo > lo1 + 180) lo -= 360;
      if (h.p[0] < lat0 - pad || h.p[0] > lat1 + pad || lo < lo0 - pad * 3 || lo > lo1 + pad * 3) return;
      var n = near(r, [h.p[0], lo], pts);
      if (n.d <= EV_R) { hits.push({ p: h.p, kind: h.kind, k: h.k, w: h.w, title: h.title, url: h.url, date: h.date, src: h.src, d: n.d, along: n.along }); score += h.w * (1 - 0.5 * n.d / EV_R); }
    });
    hits.sort(function (a, b) { return a.along - b.along; });
    return { score: Math.round(score * 10) / 10, hits: hits };
  }
  function evScore(o, wps, hz) { withWps(wps, function () { o.exp = evExposure(o.r, hz); }); o.r.cum = null; return o; }
  function evCost(mode) { return { car: "auto", truck: "truck", foot: "pedestrian", bike: "bicycle" }[mode] || "auto"; }
  function evPlan() {
    var box = el("rt-evres"), EV = W.OSAP_EVAC;
    if (!box) return;
    if (!EV) { box.innerHTML = '<p class="rtbad">The evacuation points are not loaded on this page. Reload and try again.</p>'; return; }
    if (!S.wps.length) { box.innerHTML = '<p class="rtbad">Set the start first: tap the map, press My location, or type a grid (MGRS) in the box above. Waypoint A is the start.</p>'; return; }
    /* a replan still waiting from the last waypoint change would cancel this plan (planNow bumps evTok): drop it */
    clearTimeout(S.planT);
    var a = S.wps[0], to = el("rt-evto").value, days = +el("rt-evdays").value || 30, mode = S.mode === "line" ? "car" : S.mode, tok = ++S.evTok;
    var start = { lat: a.lat, lon: a.lon, name: a.name || "Start" };
    S.evac = null; drawCps();
    box.innerHTML = '<p class="obs">' + (to === "lz" ? "Searching for open, flat ground round the start…" : to === "airfields" ? "Finding the nearest airfields in OpenStreetMap…" : "Finding the nearest evacuation points…") + "</p>";
    evRun(to, start, { mode: mode, days: days, foot: mode === "foot" ? S.evFoot : "paths", alive: function () { return tok === S.evTok; },
      say: function (t) { if (tok === S.evTok) box.innerHTML = '<p class="obs">' + E(t) + "</p>"; } }).then(function (res) {
      if (tok !== S.evTok) return;
      evChoose(res.opts, start, days, mode, res.nCand, res.notes);
    }).catch(function (e) { if (tok !== S.evTok) return; box.innerHTML = '<p class="rtbad">No evacuation route: ' + E(e.message) + ".</p>"; });
  }
  /* the lines from start to the nearest points of one kind (to), each scored by the incidents near it:
     { opts: [{ r, cand, exp }], nCand, notes }. o: { mode, days, foot (paths | xc | both), alive(), say(text), max (candidates) }.
     Used by evPlan here and by the evacuation planner (assets/osap-epe.js) through OSAP_ROUTETAB.evRun. */
  function evRun(to, start, o) {
    var mode = o.mode || "car", days = o.days || 30, foot = mode === "foot" ? o.foot || "paths" : "paths", xcMax = 60000, notes = [];
    var alive = o.alive || function () { return true; }, say = o.say || function () {};
    if (o.cc) S.cc0 = o.cc;
    function gone() { var e = new Error("cancelled"); e.cancelled = true; return e; }
    return evCands(to, [start.lat, start.lon], notes, say).then(function (c) {
      if (!alive()) throw gone();
      if (o.max) c = c.slice(0, o.max);
      var hz = evHaz(days), opts = [], n = 0;
      /* one candidate at a time: the routers are free services that ask for fair use */
      return c.reduce(function (pr, cand) {
        return pr.then(function () {
          if (!alive()) return;
          n++; say("Routing to " + cand.i.name + " (" + n + " of " + c.length + ") and weighing reported incidents…");
          var b = { lat: cand.i.lat, lon: cand.i.lon, name: cand.i.name }, wps = [start, b];
          /* on foot: a cross-country line over open ground as well as (or instead of) the paths the router knows */
          var xc = foot === "paths" || cand.line > xcMax ? Promise.resolve() : xcLoad().then(function (X) {
            if (!alive()) return;
            return X.route([start.lat, start.lon], [b.lat, b.lon], { prog: function (d, t) { say("Working out a cross-country line to " + cand.i.name + " (" + n + " of " + c.length + "): loading elevation and surface water " + d + " of " + t + "…"); } });
          }).then(function (r) {
            if (!r || !alive()) return;
            r.evHow = "cross-country"; r.note = "Cross-country over open ground, worked out in this browser from open elevation and surface water (" + r.cellM + " m grid). " + r.notes.join(" ");
            opts.push(evScore({ r: r, cand: cand }, wps, hz));
          }, function (e) { cand.xcErr = e.message; });
          if (foot === "xc") return xc;
          return xc.then(function () { return roadRoutes(mode, wps); }).then(function (rs) {
            rs.forEach(function (r, j) { r.evHow = j ? "alternative" : "fastest"; opts.push(evScore({ r: r, cand: cand }, wps, hz)); });
            var fast = opts.filter(function (x) { return x.cand === cand; }).sort(function (x, y) { return x.r.s - y.r.s; })[0];
            if (!fast || !fast.exp.hits.length) return;
            var avoid = fast.exp.hits.slice().sort(function (x, y) { return y.w - x.w; }).slice(0, 50);
            return valhalla(evCost(mode), wps, { alternates: 0, exclude_locations: avoid.map(function (h) { return { lat: h.p[0], lon: G.wrap(h.p[1]) }; }) }).then(function (rs2) {
              rs2.forEach(function (r) { r.evHow = "detour"; r.note = "Routed by Valhalla, asked to keep off the roads at " + avoid.length + " reported incidents."; opts.push(evScore({ r: r, cand: cand }, wps, hz)); });
            }, function () { /* no detour from the router: the fastest ways stand */ });
          }, function (e) { cand.err = e.message; });
        });
      }, Promise.resolve()).then(function () {
        if (!alive()) throw gone();
        if (foot !== "paths") {
          var far = c.filter(function (x) { return x.line > xcMax; }).length, xe = c.filter(function (x) { return x.xcErr; })[0];
          if (far) notes.push(far + " of the " + c.length + " nearest points " + (far === 1 ? "is" : "are") + " more than " + xcMax / 1000 + " km away in a straight line, too far for a cross-country line" + (foot === "xc" ? "" : ": only the path route was worked out to " + (far === 1 ? "it" : "them")) + ".");
          if (xe) notes.push("No cross-country line to " + xe.i.name + ": " + xe.xcErr + ".");
        }
        if (!opts.length) {
          if (foot === "xc") throw new Error(c.every(function (x) { return x.line > xcMax; }) ? "the nearest point is " + Math.round(c[0].line / 1000) + " km away in a straight line; cross-country lines are worked out up to " + xcMax / 1000 + " km. Pick On roads and paths, or another destination" : "no cross-country line could be worked out" + (c[0].xcErr ? " (" + c[0].xcErr + ")" : ""));
          throw new Error("the routers did not answer" + (c[0].err ? " (" + c[0].err + ")" : "") + ". Try again in a minute");
        }
        return { opts: opts, nCand: c.length, notes: notes };
      });
    });
  }
  /* the candidates to route to, nearest first (at most four): { k, i: { name, lat, lon, ... }, cc, line: straight-line metres }.
     Reference kinds come from OSAP_EVAC; "airfields" and "lz" are looked up live (OpenStreetMap, the landing zone finder).
     notes collects what the analyst should know about how the list was made (a lookup that failed, a wider search). */
  function evCands(to, p, notes, say) {
    var EV = W.OSAP_EVAC;
    if (to === "lz") return evLz(p, notes, say);
    if (to === "airfields") return evAirfields(p, EV, notes, [50000, 150000, 400000], 3).then(function (c) {
      if (!c.length) throw new Error("no airfield within 400 km in OpenStreetMap or the reference data");
      return c;
    });
    return EV.nearest(p).then(function (nr) {
      var kinds = to === "any" ? ["posts", "airports", "seaports", "crossings"] : [to], c = [];
      kinds.forEach(function (k) { (nr[k] || []).slice(0, to === "any" ? 1 : 3).forEach(function (r) { c.push({ k: k, i: r.x.i, cc: r.x.cc, line: r.m }); }); });
      c = c.filter(function (x) { return x.line < 1500000; });
      if (to !== "any") return c;
      /* "any" also weighs the nearest smaller airfield when OpenStreetMap answers; without it the reference points stand */
      say("Finding the nearest evacuation points and airfields…");
      return evAirfields(p, null, notes, [50000, 150000], 1).then(function (af) {
        af = af.filter(function (x) { return !c.some(function (y) { return y.k === "airports" && hav([x.i.lat, x.i.lon], [y.i.lat, y.i.lon]) < 3000; }); });
        return c.concat(af.slice(0, 1));
      }, function () { return c; });
    }).then(function (c) {
      c = c.sort(function (x, y) { return x.line - y.line; }).slice(0, 4);
      if (!c.length) throw new Error("no " + (to === "any" ? "evacuation point" : EV_KINDS[to].toLowerCase()) + " within 1,500 km in the reference data");
      return c;
    });
  }

  /* ---------- route API for other modules (agreed with the medical plan thread 2026-10-03) ----------
     alternates(a, b, { mode, n, foot, avoid, polys }) -> Promise of up to n (1-3) distinct lines from a to b ([lat, lon]), fastest first,
       as [{ id: "P" | "A" | "C", coords: [[lat, lon], ...], m, s, road, xc, src, how }]. The routers' own alternatives come
       first; when they give fewer than n distinct lines, Valhalla is asked for a detour round the incidents reported nearest
       the fastest one (as the evacuation planner does). foot (mode "foot" only): "paths" (default), "xc" (only a cross-country
       line over open ground) or "both". The ids are an order (primary, alternate, contingency), not a judgement: the analyst
       decides which line is which. Rejects when no router answers.
     hazards(coords, { km, days }) -> what the app already holds within km (default 2) of the line, in order along it:
       [{ kind, layer, at_km, off_km, src, age_h (null when undated), text, url, p }], plus saved NAI/TAI areas it crosses
       (layer "aoi"). Nothing new is fetched: reports are the open country's, road closures only once that file is loaded.
       An empty list is not a clearance. */
  var API_IDS = ["P", "A", "C"];
  function apiLayer(kind) {
    return kind === "Report" ? "reports" : /^Road /.test(kind) ? "roads" : kind === "Disaster alert" ? "gdacs" : /^Earthquake/.test(kind) ? "quakes" :
      kind === "Conflict event" ? "ucdp" : kind === "Storm" ? "storms" : "other";
  }
  function apiLine(coords) {
    var c = (coords || []).filter(function (p) { return p && isFinite(+p[0]) && isFinite(+p[1]); }).map(function (p) { return [+p[0], +p[1]]; }), m = 0;
    for (var i = 1; i < c.length; i++) m += hav(c[i - 1], c[i]);
    return { coords: c, m: m, s: 0, legs: [{ m: m, s: 0 }] };
  }
  /* share of b's line lying within 150 m of a's: two lines this alike are the same option */
  function apiSame(a, b) {
    var ra = apiLine(a.coords), rb = apiLine(b.coords);
    if (ra.coords.length < 2 || rb.coords.length < 2) return false;
    var w = [{ lat: ra.coords[0][0], lon: ra.coords[0][1] }, { lat: ra.coords[ra.coords.length - 1][0], lon: ra.coords[ra.coords.length - 1][1] }];
    return withWps(w, function () {
      var pa = sample(ra, Math.min(300, Math.max(30, Math.round(ra.m / 300)))), pb = sample(rb, 40), close = 0;
      pb.forEach(function (x) { if (near(ra, x.p, pa).d <= 150) close++; });
      return close / pb.length >= 0.9;
    });
  }
  function inRing(p, r) { var x = p[1], y = p[0], c = false; for (var i = 0, j = r.length - 1; i < r.length; j = i++) { var yi = +r[i][0], yj = +r[j][0], xi = +r[i][1], xj = +r[j][1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
  /* up to n points spread over the inside of the rings (a grid, each ring's share by its size) */
  function polyPts(rings, n) {
    var out = [], inside = inRing;
    rings.forEach(function (r) {
      var la = r.map(function (p) { return +p[0]; }), lo = r.map(function (p) { return +p[1]; }), y0 = Math.min.apply(null, la), y1 = Math.max.apply(null, la), x0 = Math.min.apply(null, lo), x1 = Math.max.apply(null, lo);
      var k = Math.max(2, Math.ceil(Math.sqrt(n / rings.length) * 1.6)), got = [];
      for (var i = 0; i <= k; i++) for (var j = 0; j <= k; j++) { var p = [y0 + (y1 - y0) * i / k, x0 + (x1 - x0) * j / k]; if (inside(p, r)) got.push(p); }
      var step = Math.max(1, got.length / Math.max(1, Math.floor(n / rings.length)));
      for (var q = 0; q < got.length; q += step) out.push(got[Math.floor(q)]);
    });
    return out.slice(0, n);
  }
  function alternates(a, b, o) {
    o = o || {};
    var mode = { car: 1, truck: 1, foot: 1, bike: 1 }[o.mode] ? o.mode : "car", n = Math.max(1, Math.min(3, +o.n || 3));
    var foot = mode === "foot" ? ({ paths: 1, xc: 1, both: 1 }[o.foot] ? o.foot : "paths") : "paths";
    if (!a || !b || !isFinite(+a[0]) || !isFinite(+a[1]) || !isFinite(+b[0]) || !isFinite(+b[1])) return Promise.reject(new Error("two points are needed"));
    var wps = [{ lat: +a[0], lon: +a[1], name: "A" }, { lat: +b[0], lon: +b[1], name: "B" }], out = [], errs = [];
    function add(r, how) {
      var x = { coords: r.coords.map(function (p) { return [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6]; }), m: Math.round(r.m), s: Math.round(r.s), road: !!r.road, xc: !!r.xc,
        src: r.xc ? "Cross-country (this browser: open elevation and surface water)" : (r.src && r.src.name) || "", how: how };
      if (x.coords.length > 1 && !out.some(function (y) { return apiSame(y, x); })) out.push(x);
    }
    var xc = foot === "paths" ? Promise.resolve() : xcLoad().then(function (X) { return X.route([wps[0].lat, wps[0].lon], [wps[1].lat, wps[1].lon], {}); })
      .then(function (r) { if (r) { r.xc = true; add(r, "cross-country"); } }, function (e) { errs.push("cross-country: " + e.message); });
    return xc.then(function () {
      if (foot === "xc") return;
      return roadRoutes(mode, wps).then(function (rs) { rs.forEach(function (r, j) { add(r, j ? "alternative" : "fastest"); }); }, function (e) { errs.push(e.message); });
    }).then(function () {
      /* o.avoid: points the analyst has ruled out (an evacuation leg marked unusable): Valhalla is asked to keep off them */
      var av = (o.avoid || []).filter(function (p) { return p && isFinite(+p[0]) && isFinite(+p[1]); }).slice(0, 50);
      if (foot === "xc" || !av.length) return;
      return valhalla(evCost(mode), wps, { alternates: 0, exclude_locations: av.map(function (p) { return { lat: +p[0], lon: G.wrap(+p[1]) }; }) })
        .then(function (rs) { rs.forEach(function (r) { add(r, "avoiding"); }); }, function (e) { errs.push("detour: " + e.message); });
    }).then(function () {
      /* o.polys: areas the analyst wants kept off ([[lat, lon], ...] rings, the evacuation plan's areas to avoid). Valhalla is
         asked to keep out of them (exclude_polygons); a router that refuses them (a perimeter limit) is asked instead to keep
         off the roads at up to 50 points spread inside them. The caller checks each line against the areas. */
      var pg = (o.polys || []).filter(function (r) { return Array.isArray(r) && r.length >= 3; }).slice(0, 10);
      if (foot === "xc" || !pg.length) return;
      return valhalla(evCost(mode), wps, { alternates: 0, exclude_polygons: pg.map(function (r) { return r.map(function (p) { return [G.wrap(+p[1]), +p[0]]; }).concat([[G.wrap(+r[0][1]), +r[0][0]]]); }) })
        .then(function (rs) { rs.forEach(function (r) { add(r, "round the areas to avoid"); }); }, function () {
          var pts = polyPts(pg, 50);
          if (!pts.length) return;
          return valhalla(evCost(mode), wps, { alternates: 0, exclude_locations: pts.map(function (p) { return { lat: p[0], lon: G.wrap(p[1]) }; }) })
            .then(function (rs) { rs.forEach(function (r) { add(r, "round the areas to avoid"); }); }, function (e) { errs.push("round the areas to avoid: " + e.message); });
        });
    }).then(function () {
      var fast = out.filter(function (x) { return x.road; })[0];
      if (foot === "xc" || out.length >= n || !fast) return;
      var hz = evHaz(30), exp = withWps(wps, function () { return evExposure(apiLine(fast.coords), hz); }), avoid = exp.hits.slice().sort(function (x, y) { return y.w - x.w; }).slice(0, 50);
      if (!avoid.length) return;
      return valhalla(evCost(mode), wps, { alternates: 0, exclude_locations: avoid.map(function (h) { return { lat: h.p[0], lon: G.wrap(h.p[1]) }; }) })
        .then(function (rs) { rs.forEach(function (r) { add(r, "detour"); }); }, function () { /* no detour: the routers' lines stand */ });
    }).then(function () {
      if (!out.length) throw new Error(errs.join("; ") || "no route");
      /* with areas to avoid, the lines that keep out of them come first (a vertex inside a ring counts as running through it) */
      var pg2 = (o.polys || []).filter(function (r) { return Array.isArray(r) && r.length >= 3; });
      out.forEach(function (x) { x.thru = pg2.some(function (r) { return x.coords.some(function (p) { return inRing(p, r); }); }); });
      return out.sort(function (x, y) { return (x.thru - y.thru) || x.s - y.s; }).slice(0, n).map(function (x, i) { x.id = API_IDS[i]; return x; });
    });
  }
  function apiHazards(coords, o) {
    o = o || {};
    var r = apiLine(coords); if (r.coords.length < 2) return [];
    var km = Math.max(0.1, Math.min(50, +o.km || 2)), buf = km * 1000, days = +o.days || 0, now = Date.now(), c = r.coords, out = [];
    var w = [{ lat: c[0][0], lon: c[0][1] }, { lat: c[c.length - 1][0], lon: c[c.length - 1][1] }];
    return withWps(w, function () {
      var pts = sample(r, Math.min(400, Math.max(40, Math.round(r.m / 500)))), src = hazSources();
      var lat0 = Infinity, lat1 = -Infinity, lo0 = Infinity, lo1 = -Infinity;
      pts.forEach(function (x) { lat0 = Math.min(lat0, x.p[0]); lat1 = Math.max(lat1, x.p[0]); lo0 = Math.min(lo0, x.p[1]); lo1 = Math.max(lo1, x.p[1]); });
      var pad = buf / 111000 + 0.01;
      src.forEach(function (h) {
        var lo = h.p[1]; while (lo < lo0 - 180) lo += 360; while (lo > lo1 + 180) lo -= 360;
        if (h.p[0] < lat0 - pad || h.p[0] > lat1 + pad || lo < lo0 - pad * 3 || lo > lo1 + pad * 3) return;
        var t = Date.parse(String(h.date || "").slice(0, 10)), age = isFinite(t) ? Math.max(0, Math.floor((now - t) / 36e5)) : null;
        if (days && age != null && age > days * 24) return;
        var nr = near(r, [h.p[0], lo], pts); if (nr.d > buf) return;
        out.push({ kind: h.kind, layer: apiLayer(h.kind), at_km: Math.round(nr.along / 100) / 10, off_km: Math.round(nr.d / 100) / 10, src: h.src || "", age_h: age, text: h.title || "", url: h.url || null, p: h.p.slice() });
      });
      (src.aoi || []).forEach(function (a) {
        var inside = pts.filter(function (x) { return inPoly(x.p, a.pts); });
        if (inside.length) out.push({ kind: "Saved area " + a.type, layer: "aoi", at_km: Math.round(inside[0].m / 100) / 10, off_km: 0, src: "Your saved areas", age_h: null, text: a.name, url: null, p: inside[0].p.slice() });
      });
      return out.sort(function (x, y) { return x.at_km - y.at_km; });
    });
  }

  /* ---------- airfields of any size, from OpenStreetMap ----------
     Aerodromes (international down to private and gliding fields), airstrips, heliports and military airfields round the start,
     widening the search (radii) until `want` are found; then the runways of the ones picked (length worked out from the mapped
     line, surface as tagged). Model-aircraft fields and disused or abandoned ones are left out. The reference airports
     (OurAirports, with published runway data) are merged in and win over an OpenStreetMap point within 3 km of them. Mapped is
     not open: every airfield needs checking for status, access and runway condition. */
  /* OpenStreetMap through OSAP_OSM (assets/osap-osm.js): Postpass first when the caller gives SQL, then each Overpass server */
  function overpassAny(q, ms, sql) {
    return W.OSAP_OSM.query({ sql: sql, ql: q, ppMs: Math.min(ms || 45000, 45000), opMs: ms || 45000 }).catch(function (e) {
      throw new Error(e.tried && e.tried.length ? e.tried.join("; ") : e.message);
    });
  }
  /* SQL helpers for those queries: points (centres) or lines near a point or a line; null across the date line */
  function sqlPts(where, pts, m, lim) {
    if (W.OSAP_OSM.crossesDateLine(pts)) return null;
    return "SELECT osm_type, osm_id, tags, ST_PointOnSurface(geom) AS geom FROM postpass_pointpolygon WHERE (" + where + ") AND " + W.OSAP_OSM.near(pts, m) + (lim ? " LIMIT " + lim : "");
  }
  function afKind(t) {
    var ty = String(t["aerodrome:type"] || t.aerodrome || "").toLowerCase();
    if (t.military === "airfield" || /military|air_?base/.test(ty) || t.landuse === "military") return "Military airfield";
    if (t.aeroway === "heliport") return "Heliport";
    if (t.aeroway === "airstrip") return "Airstrip";
    /* "international" or "regional" is only trusted with an ICAO or IATA code: anyone can tag a flying club or a microlight
       strip as regional (Siem Reap's 320 m Aero Cambodia strip is), and "airport" tells a planner it takes airliners */
    var coded = /^[A-Z0-9]{3,4}$/i.test(String(t.icao || t.iata || "").trim());
    if (coded && /international/.test(ty)) return "International airport";
    if (coded && /regional|domestic/.test(ty)) return "Regional airport";
    if (/gliding|glider/.test(ty)) return "Gliding field";
    if (/private/.test(ty)) return "Private airfield";
    if (/public/.test(ty)) return "Public airfield";
    return "Airfield";
  }
  function afSkip(t) {
    var all = [t["aerodrome:type"], t.aerodrome, t.name, t["name:en"]].join(" ");
    /* model fields; disused, abandoned or closed ones; and an office, shop or company mapped with an aerodrome tag */
    return /\bmodel\b|\brc\b|aeromodel|modelflug/i.test(all) || t.disused === "yes" || t.abandoned === "yes" || t.closed === "yes" ||
      /^(no|disused|abandoned|closed)$/.test(t.operational_status || "") || /^(closed|no)$/.test(t.status || "") || !!(t.office || t.shop || t.craft);
  }
  function afQuery(p, R) {
    var at = "(around:" + Math.round(R) + "," + p[0].toFixed(5) + "," + G.wrap(p[1]).toFixed(5) + ")";
    return "[out:json][timeout:40];(nwr[\"aeroway\"~\"^(aerodrome|airstrip|heliport)$\"]" + at + ";nwr[\"military\"=\"airfield\"]" + at + ";);out center tags qt;";
  }
  function evAirfields(p, EV, notes, radii, want) {
    var refP = EV ? EV.nearest(p).then(function (nr) { return nr.airports || []; }, function () { return []; }) : Promise.resolve([]);
    function look(i) {
      var sq = sqlPts("tags->>'aeroway' IN ('aerodrome','airstrip','heliport') OR tags->>'military' = 'airfield'", [[p[0], G.wrap(p[1])]], radii[i], 2000);
      return overpassAny(afQuery(p, radii[i]), 45000, sq).then(function (j) {
        var out = [], seen = {};
        j.elements.forEach(function (e) {
          var t = e.tags || {}, lat = e.lat != null ? e.lat : e.center && e.center.lat, lon = e.lon != null ? e.lon : e.center && e.center.lon;
          if (lat == null || lon == null || afSkip(t)) return;
          var key = e.type + "/" + (+e.id); if (seen[key]) return; seen[key] = 1;
          var kind = afKind(t), code = clean(t.icao || t.iata || t.ref || "", 8), nm = clean(t["name:en"] || t.name || "", 70);
          out.push({ k: "airfields", cc: "", line: hav(p, [+lat, +lon]), i: {
            id: "osm:" + key, name: nm ? nm + (code ? " (" + code + ")" : "") : kind + (code ? " " + code : ""),
            lat: +lat, lon: +lon, kind: kind, access: /^(private|no|military)$/.test(t.access || "") ? t.access : "",
            surface: clean(t.surface || "", 30), src: "https://www.openstreetmap.org/" + key } });
        });
        if (out.length < want && i + 1 < radii.length) { notes.push("Fewer than " + want + " airfield" + (want === 1 ? " is" : "s are") + " mapped within " + radii[i] / 1000 + " km, so the search was widened to " + radii[i + 1] / 1000 + " km."); return look(i + 1); }
        return out;
      });
    }
    return Promise.all([look(0).catch(function (e) { notes.push("OpenStreetMap airfields did not load (" + e.message + "): only the reference airports were weighed."); return null; }), refP]).then(function (v) {
      var osm = v[0] || [], ref = v[1].map(function (r) {
        var i = r.x.i, o = {}; Object.keys(i).forEach(function (k) { o[k] = i[k]; });
        o.kind = i.type === "large_airport" ? "Major airport" : i.type === "medium_airport" ? "Regional airport" : "Airport";
        return { k: "airfields", i: o, cc: r.x.cc, line: r.m };
      });
      if (v[0] == null && !ref.length) throw new Error("OpenStreetMap airfields did not load and no reference airport is near");
      var all = ref.concat(osm.filter(function (x) { return !ref.some(function (y) { return hav([x.i.lat, x.i.lon], [y.i.lat, y.i.lon]) < 3000; }); }));
      all = all.filter(function (x) { return x.line < 1500000; }).sort(function (x, y) { return x.line - y.line; }).slice(0, 4);
      return afRunways(all).then(function () {
        /* a mapped runway under 800 m takes light aircraft only: say so in the kind, so it is not read as an airport */
        all.forEach(function (x) { var r = x.i.longest_runway; if (/^osm:/.test(x.i.id || "") && r && r.mapped && r.length_m < 800) x.i.kind = (x.i.kind === "Airfield" ? "Short strip" : x.i.kind + ", short strip") + ", light aircraft only"; });
        return all;
      });
    });
  }
  /* runways of the OpenStreetMap airfields picked: the longest mapped one within 3 km of each, with its surface */
  function afRunways(c) {
    var osm = c.filter(function (x) { return /^osm:/.test(x.i.id || ""); });
    if (!osm.length) return Promise.resolve();
    var q = "[out:json][timeout:30];(" + osm.map(function (x) { return 'way["aeroway"="runway"](around:3000,' + x.i.lat.toFixed(5) + "," + G.wrap(x.i.lon).toFixed(5) + ");"; }).join("") + ");out tags geom qt;";
    var sq = osm.map(function (x) { return W.OSAP_OSM.near([[x.i.lat, G.wrap(x.i.lon)]], 3000); }).join(" OR ");
    sq = "SELECT osm_type, osm_id, tags, geom FROM postpass_line WHERE tags->>'aeroway' = 'runway' AND (" + sq + ") LIMIT 200";
    return overpassAny(q, 30000, sq).then(function (j) {
      j.elements.forEach(function (e) {
        var g = (e.geometry || []).filter(function (x) { return x && x.lat != null; }); if (g.length < 2) return;
        var m = 0; for (var k = 1; k < g.length; k++) m += hav([g[k - 1].lat, g[k - 1].lon], [g[k].lat, g[k].lon]);
        var mid = g[Math.floor(g.length / 2)], best = null, bd = 3000;
        osm.forEach(function (x) { var d = hav([x.i.lat, x.i.lon], [mid.lat, mid.lon]); if (d < bd) { bd = d; best = x; } });
        if (!best || m < 100) return;
        if (!best.i.longest_runway || m > best.i.longest_runway.length_m) best.i.longest_runway = { length_m: Math.round(m / 10) * 10, surface: clean((e.tags || {}).surface || "", 30), mapped: true };
      });
    }, function () { /* runway lengths are a help, not a need */ });
  }

  /* ---------- the nearest landing zone ----------
     The landing zone finder (assets/osap-lz.js) searches 2 km round the start with the analyst's own Find LZ size and slope
     settings, then 5 km if nothing fits. Routed to: the nearest few candidates and the best one, and the nearest mapped
     helipad or heliport in the area. The router stops at the road nearest the LZ; the rest is shown as the off-road stretch. */
  var lzWait = null;
  var xcWait = null;
  function xcLoad() {
    if (W.OSAP_XCOUNTRY) return Promise.resolve(W.OSAP_XCOUNTRY);
    if (xcWait) return xcWait;
    xcWait = new Promise(function (res, rej) {
      var sc = document.createElement("script"); sc.src = "assets/osap-xc.js";
      sc.onload = function () { if (W.OSAP_XCOUNTRY) res(W.OSAP_XCOUNTRY); else { xcWait = null; rej(new Error("the cross-country planner did not start")); } };
      sc.onerror = function () { xcWait = null; sc.remove(); rej(new Error("the cross-country planner could not load. Check the connection")); };
      document.head.appendChild(sc);
    });
    return xcWait;
  }
  function lzLoad() {
    if (W.OSAP_LZ && W.OSAP_LZ.scan) return Promise.resolve(W.OSAP_LZ);
    if (lzWait) return lzWait;
    lzWait = new Promise(function (res, rej) {
      var sc = document.createElement("script"); sc.src = "assets/osap-lz.js";
      sc.onload = function () { if (W.OSAP_LZ && W.OSAP_LZ.scan) res(W.OSAP_LZ); else { lzWait = null; rej(new Error("the landing zone finder did not start")); } };
      sc.onerror = function () { lzWait = null; sc.remove(); rej(new Error("the landing zone finder could not load. Check the connection")); };
      document.head.appendChild(sc);
    });
    return lzWait;
  }
  function evLz(p, notes, say) {
    return lzLoad().then(function (Z) {
      var st = Z.state ? Z.state().settings : {}, size = st.d || 100, slope = st.s || 7;
      function one(R) {
        say("Searching " + R / 1000 + " km round the start for open ground " + size + " m across, slope under " + slope + "°…");
        return Z.scan(p, R, { size: size, slope: slope, prog: function (d, t) { say("Loading elevation " + d + " of " + t + " and obstacles from OpenStreetMap (" + R / 1000 + " km round the start)…"); } });
      }
      return one(2000).then(function (r) {
        if (r && (r.cands.length || r.pads.some(function (x) { return x.kind !== "aerodrome"; }))) return r;
        notes.push("No landing zone " + size + " m across fits within 2 km of the start, so the search was widened to 5 km.");
        return one(5000);
      }).then(function (r) {
        (r.warn || []).forEach(function (w) { notes.push(w); });
        var c = [], best = r.cands[0];
        r.cands.slice().sort(function (a, b) { return a.dist - b.dist; }).slice(0, 3).concat(best ? [best] : []).forEach(function (k) {
          if (c.some(function (x) { return x.lz === k; })) return;
          var surf = k.surface ? ", " + k.surface.toLowerCase() : "";
          c.push({ k: "lz", lz: k, cc: "", line: k.dist, i: { id: "lz:" + k.lat.toFixed(5) + "," + k.lon.toFixed(5), name: "LZ " + k.rank + " (" + k.clearD + " m clear)", lat: k.lat, lon: k.lon,
            kind: "Landing zone candidate", note: "Candidate from open data, verify on the ground. About " + k.clearD + " m of clear ground, average slope " + k.mean.toFixed(1) + "°, steepest " + k.max.toFixed(1) + "°" + surf + "." +
              (k.cover ? " Land cover: " + k.cover.toLowerCase() + "." : "") +
              (k.open ? k.axes.length ? " Clear approach and departure (10:1) along " + k.axes.map(function (d) { return ("00" + Math.round(d)).slice(-3) + "°/" + ("00" + Math.round(d + 180) % 360).slice(-3) + "°"; }).join(", ") + "." :
                " Confined: no straight-through approach; in and out only from " + k.open.map(function (d) { return ("00" + Math.round(d)).slice(-3) + "°"; }).join(", ") + "." : "") +
              (k.near.length ? " Nearest obstacle: " + k.near[0].n.toLowerCase() + " " + Math.round(k.near[0].m) + " m " + k.near[0].dir + "." : "") } });
        });
        var pad = r.pads.filter(function (x) { return x.kind !== "aerodrome"; })[0];
        if (pad) c.push({ k: "lz", cc: "", line: pad.dist, i: { id: "lz:" + pad.osm, name: pad.name ? clean(pad.name, 60) : pad.kind === "heliport" ? "Heliport" : "Mapped helipad", lat: pad.lat, lon: pad.lon,
          kind: pad.kind === "heliport" ? "Heliport" : "Mapped helipad", note: "Mapped in OpenStreetMap: check it is in use, its access and what is round it.", src: pad.osm } });
        if (!c.length) throw new Error("no open, flat ground " + size + " m across with slope under " + slope + "° within 5 km of the start, and no mapped helipad. Try a smaller LZ size in Find LZ, or Airfield of any size");
        c.forEach(function (x) { delete x.lz; });
        return c.sort(function (x, y) { return x.line - y.line; }).slice(0, 4);
      });
    }).catch(function (e) {
      if (/^elevation/.test(e.message)) throw new Error("the elevation tiles did not load, so no landing zone search was made. Check the connection and try again");
      throw e;
    });
  }
  function evChoose(opts, start, days, mode, nCand, notes) {
    var quick = opts.slice().sort(function (a, b) { return a.r.s - b.r.s; })[0];
    var safe = opts.slice().sort(function (a, b) { return a.exp.score - b.exp.score || a.r.s - b.r.s; })[0];
    var rec = safe !== quick && safe.exp.score < quick.exp.score && safe.r.s <= quick.r.s * 2 + 3600 ? safe : quick;
    var other = rec === quick ? (safe !== quick ? safe : null) : quick;
    rec.label = !other ? "Recommended: quickest, fewest incidents" : rec === safe ? "Recommended: fewer incidents" : "Recommended: quickest";
    if (other) other.label = other === safe ? "Fewer incidents, much slower" : "Quickest, more incidents";
    var list = [rec].concat(other ? [other] : []);
    /* on foot, comparing: the best line of each kind (paths, cross-country) is always offered */
    [function (o) { return o.r.xc; }, function (o) { return !o.r.xc; }].forEach(function (kind) {
      if (list.some(kind)) return;
      var best = opts.filter(kind).sort(function (a, b) { return a.exp.score - b.exp.score || a.r.s - b.r.s; })[0];
      if (best) { best.label = best.r.xc ? "Cross-country over open ground" : "On roads and paths"; list.push(best); }
    });
    list.forEach(function (o) { o.r.label = o.label; });
    if (S.mode !== mode) { S.mode = mode; prefs(); modesUi(); }
    S.evac = { at: Date.now(), days: days, mode: mode, opts: list, n: opts.length, nCand: nCand, start: start, notes: notes || [] };
    S.routes = list.map(function (o) { return o.r; }); S.sel = 0; S.err = ""; S.busy = false; S.token++;
    S.wps = cleanWps([start, { lat: rec.cand.i.lat, lon: rec.cand.i.lon, name: rec.cand.i.name }]);
    keepCur(); wpsUi(); S.fitNext = true; afterRoute();
  }
  /* the end waypoint follows the option on show (the quickest and the safer way may end at different points) */
  function evSync() {
    var o = S.evac && S.evac.opts[S.sel]; if (!o || !S.wps.length) return;
    var i = o.cand.i, last = S.wps[S.wps.length - 1];
    if (S.wps.length !== 2 || last.lat !== Math.round(i.lat * 1e6) / 1e6 || last.lon !== Math.round(G.wrap(i.lon) * 1e6) / 1e6) {
      S.wps = cleanWps([S.wps[0], { lat: i.lat, lon: i.lon, name: i.name }]); keepCur(); S.routes.forEach(function (r) { r.cum = null; });
    }
  }
  /* SP, CP1.., RP evenly spaced, with crossings mapped within 1 km and reported incidents within 1 km of the line */
  function evCps(r) {
    var o = S.evac && S.evac.opts[S.sel]; if (!o || !r) return [];
    prep(r);
    var n = Math.max(2, Math.min(12, Math.round(r.m / 15000))), pts = sample(r, n + 2), out = [], dest = o.cand.i;
    pts.forEach(function (x, i) {
      var last = i === pts.length - 1;
      out.push({ id: i ? last ? "RP" : "CP" + i : "SP", p: x.p, m: x.m, t: x.t, what: i ? last ? "Release point: " + dest.name : "Control point" : "Start point" + (S.wps[0].name ? ": " + S.wps[0].name : "") });
    });
    var cor = corridor(r, 1000), seen = {};
    Object.keys(W.ASAP_SOF || {}).forEach(function (c) {
      ((W.ASAP_SOF[c] || {}).crossings || []).forEach(function (x) {
        if (seen[x.id]) return; var n2 = cor.at(x.lat, x.lon);
        if (n2) { seen[x.id] = 1; out.push({ id: "BX", p: [x.lat, x.lon], m: n2.along, t: n2.t, what: "Border crossing: " + x.name + (x.hours ? " (open " + x.hours + ")" : ""), url: x.src, flag: true }); }
      });
    });
    (r.xc && r.water || []).forEach(function (w) {
      out.push({ id: "WX", p: w.p, m: w.along, t: null, what: "Water crossing, about " + dist(w.m) + " across: needs a bridge, ford or boat", flag: true });
    });
    (o.exp.hits || []).forEach(function (h) {
      if (h.d > 1000) return;
      out.push({ id: /checkpoint/i.test(h.title || "") ? "CHK" : "INC", p: h.p, m: h.along, t: null, what: (/checkpoint/i.test(h.title || "") ? "Reported checkpoint: " : h.kind + ": ") + h.title + (h.date ? " (" + String(h.date).slice(0, 10) + ")" : ""), url: h.url, flag: true });
    });
    out.sort(function (a, b) { return a.m - b.m || (a.flag ? 1 : 0) - (b.flag ? 1 : 0); });
    /* reported points get the time from the nearest control point line */
    out.forEach(function (x) { if (x.t == null) { var best = pts[0]; pts.forEach(function (q) { if (Math.abs(q.m - x.m) < Math.abs(best.m - x.m)) best = q; }); x.t = best.t + (x.m - best.m) / Math.max(1, r.m) * r.total; } });
    return out;
  }
  function drawCps(cps) {
    if (!S.layer) return;
    if (!S.cpl) { S.cpl = L.layerGroup().addTo(S.layer); }
    S.cpl.clearLayers();
    (cps || []).forEach(function (x) {
      if (x.flag) return;
      L.marker(x.p, { pane: "routewppane", keyboard: false, interactive: true, icon: W.OSAP_SYM && W.OSAP_SYM.tag ? W.OSAP_SYM.tag("g_check", x.id, { cls: "rtcp", scale: 0.6 }) : L.divIcon({ className: "rtcp", html: "<span>" + E(x.id) + "</span>", iconSize: [34, 18], iconAnchor: [17, 9] }) })
        .bindPopup('<div data-keep-pop="1"><h3>' + E(x.id) + "</h3><p>" + E(x.what) + "</p><p><code>" + E(G.mgrs(x.p[0], x.p[1], 5) || "") + "</code></p><p class=\"obs\">" + E(dist(x.m)) + " from the start · " + E(zOnly(departMs() + x.t * 1000)) + "</p></div>")
        .addTo(S.cpl);
    });
  }
  function tel(p) { return String(p || "").replace(/\(0\)/g, "").replace(/[^0-9+]/g, ""); }
  function evUi() {
    var box = el("rt-evres"); if (!box) return;
    var ev = S.evac;
    if (!ev) { drawCps(null); evSavedUi(); return; }
    var o = ev.opts[S.sel] || ev.opts[0], r = S.routes[S.sel], i = o.cand.i, dep = departMs();
    var endP = r && r.coords && r.coords.length ? r.coords[r.coords.length - 1] : null, off = endP ? hav(endP, [i.lat, i.lon]) : 0;
    var cps = r ? evCps(r) : [];
    drawCps(cps);
    var phone = function (p) { return p ? '<a href="tel:' + E(tel(p)) + '">' + E(p) + "</a>" : ""; };
    box.innerHTML = (ev.saved ? '<p class="obs">' + (ev.epe ? "Option from the evacuation plan (Evac), worked out " : "Kept plan from ") + E(when(ev.at)) + ". Incidents and roads are as they were then.</p>" : "") +
      '<div class="rtalts">' + ev.opts.map(function (x, j) {
        return '<button type="button" data-alt="' + j + '" aria-pressed="' + (j === S.sel) + '"><b>' + E(x.label) + "</b> to " + E(x.cand.i.name) + " (" + E(evKindName(x.cand)) + ")<br>" +
          (ev.mode === "foot" ? (x.r.xc ? "Cross-country · " : "Roads and paths · ") : "") + E(dist(x.r.m)) + " · " + E(dur(x.r.s)) + " · " + (x.r.xc && x.r.water && x.r.water.length ? x.r.water.length + " water crossing" + (x.r.water.length === 1 ? "" : "s") + " · " : "") + (x.exp.hits.length ? x.exp.hits.length + " reported incident" + (x.exp.hits.length === 1 ? "" : "s") + " within " + EV_R / 1000 + " km (weight " + x.exp.score + ")" : "no incidents OSAP holds within " + EV_R / 1000 + " km") + "</button>";
      }).join("") + "</div>" +
      '<div class="rtevd"><b>' + E(i.name) + '</b> <span class="obs">' + E(evKindName(o.cand)) + (i.access ? " · access " + E(i.access) : "") + "</span><br>" +
      (i.note ? E(i.note) + "<br>" : "") + (off > 50 && !r.xc ? '<span class="rtbad">The road ends about ' + E(dist(off)) + " short of it: that last stretch is on foot or cross-country.</span><br>" : "") +
      (i.address ? E(i.address) + "<br>" : "") +
      (i.phone ? "Phone " + phone(i.phone) : "") + (i.phone_after_hours ? (i.phone ? " · " : "") + "After hours " + phone(i.phone_after_hours) : "") + (i.phone || i.phone_after_hours ? "<br>" : "") +
      (i.hours ? "Open " + E(i.hours) + "<br>" : "") + (i.longest_runway && i.longest_runway.length_m ? (i.longest_runway.mapped ? "Longest mapped runway about " : "Longest runway ") + E(i.longest_runway.length_m) + " m" + (i.longest_runway.surface ? " (" + E(i.longest_runway.surface) + ")" : "") + "<br>" : i.surface ? "Surface " + E(i.surface) + "<br>" : "") +
      '<code>' + E(G.mgrs(i.lat, i.lon, 5) || "") + "</code>" + (safeUrl(i.src) ? ' · <a href="' + E(i.src) + '" target="_blank" rel="noopener noreferrer">source</a>' : "") + "</div>" +
      ((ev.notes || []).length ? '<p class="obs">' + ev.notes.map(E).join(" ") + "</p>" : "") +
      (o.cand.k === "lz" || o.cand.k === "airfields" ? '<p class="obs">' + (o.cand.k === "lz" ? "Landing zones are worked out from open elevation, OpenStreetMap obstacles and 10 m satellite land cover (Find LZ): a candidate, not a surveyed LZ. Check it on imagery and on the ground before use." :
        "Airfields come from OpenStreetMap (any size, including airstrips, heliports and military fields) and the OurAirports reference list. Mapped is not open: confirm status, access and runway condition.") + "</p>" : "") +
      (r && r.xc ? '<p class="obs"><b>Cross-country line, an estimate.</b> Worked out in this browser on a ' + E(r.cellM) + " m grid from open elevation (AWS Terrain Tiles) and JRC Global Surface Water: it keeps off the sea and slopes over 40°, weighs each slope by Tobler's hiking rule at off-path pace, and crosses lakes and rivers only where it must (WX below; each needs a bridge, ford or boat). " +
        "About " + E(r.climb || 0) + " m of climb in all. It does not see forest, crops, swamp, walls, fences, private or military land, mines or small streams. Check it on imagery and the Ground mobility overlay.</p>" : "") +
      "<h3>Checkpoints</h3>" + (cps.length ? '<table class="rttab rtcps"><thead><tr><th></th><th>Grid</th><th>Along</th><th>Pass</th><th>What</th></tr></thead><tbody>' + cps.map(function (x) {
        return "<tr" + (x.flag ? ' class="rtflag"' : "") + "><td><b>" + E(x.id) + '</b></td><td><button type="button" class="linkish" data-zoom="' + x.p[0].toFixed(5) + "," + x.p[1].toFixed(5) + '">' + E(G.mgrs(x.p[0], x.p[1], 4) || G.fmtLL(x.p[0], x.p[1], 3)) + "</button></td><td>" + E(dist(x.m)) + "</td><td>" + E(zOnly(dep + x.t * 1000)) + "</td><td>" +
          (x.url && safeUrl(x.url) ? '<a href="' + E(x.url) + '" target="_blank" rel="noopener noreferrer">' + E(x.what) + "</a>" : E(x.what)) + "</td></tr>";
      }).join("") + "</tbody></table>" : '<p class="obs">No route.</p>') +
      '<p class="obs">SP, CP and RP are control points spaced evenly along the line for reporting progress. BX is a border crossing mapped in OpenStreetMap, WX a water crossing on a cross-country line, CHK a checkpoint and INC an incident reported within 1 km of the line.</p>' +
      '<p class="obs"><b>Safety weighting is an estimate from open reporting.</b> It counts what OSAP holds within ' + EV_R / 1000 + " km of each line from the last " + ev.days + " days (this country's reports, UCDP conflict events, road closures, disaster alerts and storms), weighted by kind (conflict events and violent reports 3, closures and disasters 2, other reports 1) and fading with age. " +
      ev.n + " lines to " + ev.nCand + " nearest points were weighed. It is not a threat assessment: no reports is not the same as safe, and roads, posts and crossings change. Confirm with the post and on the ground.</p>" +
      '<div class="rtbtns"><button type="button" data-rt="evsave" class="rtgo">Keep for offline use</button><button type="button" data-rt="preview">Preview route</button><button type="button" data-rt="print">Export PDF</button></div>' + '<div id="rt-evsaved"></div>';
    evSavedUi();
  }
  function evAll() { var a = lsGet(EV_KEY, []); return Array.isArray(a) ? a.filter(function (x) { return x && x.id && x.route && Array.isArray(x.route.coords); }) : []; }
  function evSave() {
    var ev = S.evac, o = ev && ev.opts[S.sel], r = S.routes[S.sel]; if (!o || !r) { msg("Plan an evacuation route first."); return; }
    prep(r);
    var i = o.cand.i, b = new Uint8Array(4); crypto.getRandomValues(b);
    var keep = { id: "ev-" + Date.now().toString(36) + Array.prototype.map.call(b, function (x) { return x.toString(16); }).join(""), name: clean(wpName(0) + " to " + i.name, 80), cc: S.ctx.cc,
      saved: new Date().toISOString(), at: ev.at, days: ev.days, mode: ev.mode, label: o.label, n: ev.n, nCand: ev.nCand, wps: S.wps.slice(),
      route: { coords: thinCoords(r.coords, 1500).map(function (p) { return [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5]; }), m: r.m, s: r.s, legs: r.legs, src: r.src ? r.src.name : "", note: r.note || "", xc: !!r.xc, cellM: r.cellM || null, climb: r.climb || null, water: r.xc ? (r.water || []).slice(0, 40) : null },
      dest: { k: o.cand.k, cc: o.cand.cc, i: { id: i.id, name: i.name, lat: i.lat, lon: i.lon, address: i.address || null, phone: i.phone || null, phone_after_hours: i.phone_after_hours || null, hours: i.hours || null, src: i.src || null, longest_runway: i.longest_runway || null,
        kind: i.kind || null, note: i.note || null, access: i.access || null, surface: i.surface || null } },
      notes: (ev.notes || []).slice(0, 6), exp: { score: o.exp.score, hits: o.exp.hits.slice(0, 60).map(function (h) { return { p: h.p, kind: h.kind, w: h.w, title: clean(h.title, 160), url: h.url, date: h.date, d: Math.round(h.d), along: Math.round(h.along) }; }) } };
    var list = evAll(); list.unshift(keep); list = list.slice(0, EV_MAX);
    msg(lsSet(EV_KEY, list) ? "Kept on this device: it opens from Evacuation route with no connection." : "This browser would not keep it (storage full or blocked).");
    evSavedUi();
  }
  function evOpen(id) { var k = evAll().filter(function (x) { return x.id === id; })[0]; if (k) evShow(k); }
  /* a plan in the kept shape (evSave), from this device's list or handed over by the evacuation planner (OSAP_ROUTETAB.evShow) */
  function evShow(k) {
    var r = { coords: k.route.coords, m: k.route.m, s: k.route.s, legs: k.route.legs || [{ m: k.route.m, s: k.route.s }], steps: [], src: { name: k.route.src || "the router", data: k.route.xc ? "AWS Terrain Tiles (Mapzen); JRC Global Surface Water" : "OpenStreetMap contributors, ODbL" }, road: !k.route.xc, xc: !!k.route.xc, kmh: k.route.xc ? Math.round(k.route.m / Math.max(1, k.route.s) * 36) / 10 : null, cellM: k.route.cellM, climb: k.route.climb, water: k.route.water || [], note: "Kept plan: the line as it was routed on " + String(k.saved).slice(0, 10) + ".", label: k.label };
    var o = { r: r, cand: { k: k.dest.k, cc: k.dest.cc, i: k.dest.i }, exp: k.exp, label: k.label };
    S.token++; S.evTok++; S.busy = false; S.err = "";
    S.wps = cleanWps(k.wps); S.routes = [r]; S.sel = 0;
    S.evac = { at: Date.parse(k.saved), days: k.days, mode: k.mode, opts: [o], n: k.n, nCand: k.nCand, saved: k.id, epe: !!k.epe, notes: Array.isArray(k.notes) ? k.notes : [] };
    keepCur(); wpsUi(); S.fitNext = true; afterRoute();
  }
  function evSavedUi() {
    var box = el("rt-evsaved"), list = evAll(); if (!box) return;
    box.innerHTML = list.length ? '<h3>Kept for offline use</h3><ul class="rtsaved">' + list.map(function (x) {
      return "<li><span><b>" + E(x.name) + '</b> <i class="obs">' + E(dist(x.route.m)) + " · " + E(dur(x.route.s)) + " · " + E(String(x.saved).slice(0, 10)) + "</i></span>" +
        '<button type="button" data-evopen="' + E(x.id) + '">Open</button><button type="button" data-evdel="' + E(x.id) + '" aria-label="Delete ' + E(x.name) + '">×</button></li>';
    }).join("") + "</ul>" : "";
  }

  /* ---------- route preview (assets/osap-preview.js, loaded on first use) ----------
     The preview gets a snapshot of the route on show: its line with distance and time along it, the router's turns, the
     elevation profile, the hazards OSAP holds near it (Hazards near the route, with their sources), an evacuation plan's end
     point and control points, and two helpers: the Overpass mirrors and a detour round one place (Valhalla exclude_locations). */
  var pvWait = null;
  function pvLoad() {
    if (W.OSAP_PREVIEW) return Promise.resolve(W.OSAP_PREVIEW);
    if (pvWait) return pvWait;
    pvWait = new Promise(function (res, rej) {
      var sc = document.createElement("script"); sc.src = "assets/osap-preview.js";
      sc.onload = function () { if (W.OSAP_PREVIEW) res(W.OSAP_PREVIEW); else { pvWait = null; rej(new Error("the route preview did not start")); } };
      sc.onerror = function () { pvWait = null; sc.remove(); rej(new Error("the route preview could not load. Check the connection")); };
      document.head.appendChild(sc);
    });
    return pvWait;
  }
  function pvSnap() {
    var r = S.routes[S.sel]; if (!r || !r.coords || r.coords.length < 2) return null;
    prep(r);
    if (!S.haz) hazards();
    var ev = S.evac, o = ev && ev.opts[S.sel];
    return { r: { coords: r.coords.map(function (c) { return [c[0], c[1]]; }), cum: r.cum.slice(), t: r.t.slice(), steps: (r.steps || []).slice(), m: r.m, road: !!r.road, xc: !!r.xc, kmh: r.kmh || null },
      wps: S.wps.map(function (w) { return { lat: w.lat, lon: w.lon, name: w.name || "" }; }), mode: S.mode, unit: S.unit, buf: S.buf, name: routeName(),
      haz: S.haz ? S.haz.hits.map(function (h) { return { p: h.p, kind: h.kind, title: h.title, url: h.url, date: h.date, src: h.src, d: h.d, along: h.along }; }) : [],
      elev: S.elev ? S.elev.map(function (e) { return { m: e.m, h: e.h }; }) : null,
      evac: o ? { dest: { name: o.cand.i.name, lat: o.cand.i.lat, lon: o.cand.i.lon, k: o.cand.k, kind: evKindName(o.cand) }, cps: evCps(r).map(function (c) { return { id: c.id, m: c.m, what: c.what, url: c.url, p: c.p }; }) } : null,
      map: S.ctx.map, cc: S.ctx.cc, overpass: overpassAny,
      detour: function (lat, lon) {
        if (!r.road || S.mode === "line") return Promise.reject(new Error("only road routes can be re-routed"));
        return valhalla(evCost(S.mode), S.wps, { exclude_locations: [{ lat: lat, lon: lon }], alternates: 0 }).then(function (rs) {
          var x = rs[0], pass = x.coords.some(function (c) { return hav(c, [lat, lon]) < 30; });
          return { coords: x.coords, m: x.m, s: x.s, through: pass };
        });
      } };
  }
  function preview(b) {
    var snap = pvSnap(); if (!snap) { msg("Plan a route first, then preview it."); return; }
    if (b) b.disabled = true;
    pvLoad().then(function (P) { S.pvR = S.routes[S.sel]; P.open(snap); }, function (e) { msg("Route preview: " + e.message + "."); })
      .then(function () { if (b) b.disabled = false; });
  }

  /* ---------- navigate: turn-by-turn along the planned route (assets/osap-nav.js, loaded the first time) ---------- */
  var nvWait = null;
  function nvLoad() {
    if (W.OSAP_NAV) return Promise.resolve(W.OSAP_NAV);
    if (nvWait) return nvWait;
    nvWait = new Promise(function (res, rej) {
      var sc = document.createElement("script"); sc.src = "assets/osap-nav.js";
      sc.onload = function () { if (W.OSAP_NAV) res(W.OSAP_NAV); else { nvWait = null; rej(new Error("navigation did not start")); } };
      sc.onerror = function () { nvWait = null; sc.remove(); rej(new Error("navigation could not load. Check the connection")); };
      document.head.appendChild(sc);
    });
    return nvWait;
  }
  /* the phone only lets a page speak, or read the compass, from inside a tap: both are asked for here, before anything loads */
  function navGesture() {
    var g = {};
    try { if (W.speechSynthesis && W.SpeechSynthesisUtterance) { var u = new SpeechSynthesisUtterance(" "); u.volume = 0; W.speechSynthesis.speak(u); g.speech = true; } } catch (e) {}
    try { var DOE = W.DeviceOrientationEvent; if (DOE && typeof DOE.requestPermission === "function") g.compass = DOE.requestPermission().catch(function () { return "denied"; }); } catch (e) {}
    return g;
  }
  function navigate(b) {
    var snap = pvSnap(); if (!snap) { msg("Plan a route first, then navigate it."); return; }
    var g = navGesture(), mode = S.mode;
    snap.gesture = g;
    /* leaving the route: a fresh route from where the person is, through the waypoints still ahead, by the same means of travel */
    snap.reroute = function (from, ahead, hd, avoid) {
      var w = [{ lat: from[0], lon: from[1] }].concat(ahead.map(function (x) { return { lat: x.lat, lon: x.lon, name: x.name || "" }; }));
      if (mode === "line" || !snap.r.road) return Promise.reject(new Error("straight-line routes are not re-routed"));
      /* "avoid the road ahead": Valhalla, kept off the given points (a roadblock, a checkpoint, contact) */
      if (avoid && avoid.length) return valhalla(evCost(mode), w, { alternates: 0, exclude_locations: avoid.slice(0, 50).map(function (p) { return { lat: +p[0], lon: G.wrap(+p[1]) }; }) }, mode === "foot" ? null : hd)
        .then(function (rs) { var x = rs[0]; return { coords: x.coords, m: x.m, s: x.s, legs: x.legs, steps: x.steps, src: x.src ? x.src.name : "", road: true }; });
      /* moving fast enough to have a direction: start the new route that way (a walker can turn on the spot) */
      return roadRoutes(mode, w, mode === "foot" ? null : hd).then(function (rs) { var x = rs[0]; return { coords: x.coords, m: x.m, s: x.s, legs: x.legs, steps: x.steps, src: x.src ? x.src.name : "", road: true }; });
    };
    snap.src = (S.routes[S.sel].src || {}).name || "";
    if (b) b.disabled = true;
    nvLoad().then(function (N) { N.open(snap); }, function (e) { msg("Navigation: " + e.message + "."); })
      .then(function () { if (b) b.disabled = false; });
  }

  /* ---------- search this route: one brief of everything along it ---------- */
  /* the corridor test: nearest point of the route to (lat, lon) when it lies within buf metres, else null */
  function corridor(r, bufM) {
    var pts = sample(r, Math.min(400, Math.max(40, Math.round(r.m / 1000))));
    var lat0 = Infinity, lat1 = -Infinity, lo0 = Infinity, lo1 = -Infinity;
    pts.forEach(function (x) { lat0 = Math.min(lat0, x.p[0]); lat1 = Math.max(lat1, x.p[0]); lo0 = Math.min(lo0, x.p[1]); lo1 = Math.max(lo1, x.p[1]); });
    var pad = bufM / 111000 + 0.01;
    return { pts: pts, at: function (lat, lon) {
      lat = +lat; lon = +lon; if (lat == null || lon == null || !isFinite(lat) || !isFinite(lon)) return null;
      while (lon < lo0 - 180) lon += 360; while (lon > lo1 + 180) lon -= 360;
      if (lat < lat0 - pad || lat > lat1 + pad || lon < lo0 - pad * 3 || lon > lo1 + pad * 3) return null;
      var n = near(r, [lat, lon], pts); return n.d <= bufM ? n : null;
    } };
  }
  function staleSearch() {
    if (!S.srch || S.srch.stale) return;
    S.srch.stale = true; S.stok++;
    if (S.rxl) S.rxl.clearLayers(); legend();
    var b = el("rt-brief"); if (b) b.innerHTML = '<p class="obs">The route changed. <button type="button" class="linkish" data-rt="search">Search again</button></p>';
    var rp = el("rt-brep"); if (rp) rp.hidden = true;
    var rx = el("rt-rx"); if (rx) rx.innerHTML = "";
  }
  function search() {
    var r = S.routes[S.sel];
    if (!r || S.busy) { msg("Plan a route first: add at least two waypoints."); var b0 = el("rt-brief"); if (b0) b0.innerHTML = '<p class="obs">Plan a route first: add at least two waypoints.</p>'; return; }
    var tok = ++S.stok, A = W.TSAP && W.TSAP.areaApi;
    S.srch = { r: r, tok: tok, buf: S.buf, at: Date.now(), cor: corridor(r, S.buf * 1000), towns: [], townsDone: false, townErr: "", rx: null, rxErr: "", reps: null,
      period: A && A.periodLabel ? A.periodLabel() : "the period shown" };
    ensureLayer(); S.rxl.clearLayers();
    reportsAlong(); glance();
    var sec = el("rt-srch"); if (sec && sec.scrollIntoView) sec.scrollIntoView({ behavior: "smooth", block: "start" });
    towns(tok).then(function () { if (tok === S.stok) { reportsAlong(); glance(); } });
    restrictions(tok);
  }
  /* towns the route passes through (Photon reverse geocoding at points along it), so unlocated news that names them is found */
  function towns(tok) {
    var q = S.srch, r = q.r, n = Math.min(16, Math.max(3, Math.round(r.m / 10000) + 1)), pts = sample(r, n), out = [], seen = {}, i = 0, fails = 0;
    function one() {
      if (tok !== S.stok || i >= pts.length) return Promise.resolve();
      var p = pts[i++];
      return getJSON(HOST.photon.url + "reverse?lat=" + p.p[0].toFixed(5) + "&lon=" + G.wrap(p.p[1]).toFixed(5) + "&limit=1&lang=en", 10000).then(function (j) {
        var f = j && j.features && j.features[0], pr = f && f.properties; if (!pr) return;
        var nm = clean(pr.city || (/^(city|town|village|locality|district|suburb)$/.test(pr.type || "") ? pr.name : "") || pr.district || pr.county || "", 60);
        if (nm && !seen[nm.toLowerCase()]) { seen[nm.toLowerCase()] = 1; out.push({ name: nm, along: p.m, sub: clean([pr.county, pr.state].filter(function (x) { return x && x !== nm; }).join(", "), 80) }); }
      }, function () { fails++; }).then(one);
    }
    /* three at a time keeps it quick without hammering the free server */
    return Promise.all([one(), one(), one()]).then(function () {
      if (tok !== S.stok) return;
      out.sort(function (a, b) { return a.along - b.along; });
      q.towns = out; q.townsDone = true; q.townErr = fails && !out.length ? "Town names did not load (" + HOST.photon.name + " did not answer)." : "";
    });
  }
  /* reports, news, neighbouring countries' reports, open data and event groups along the route, handed to the area summary writer */
  function reportsAlong() {
    var q = S.srch, A = W.TSAP && W.TSAP.areaApi, box = el("rt-brep");
    if (!q || !box) return;
    if (!A || !A.records) { q.reps = { items: [], events: [], named: 0, err: "This page has no reports loaded yet." }; return; }
    var at = q.cor.at, items = [];
    function ms(t) { t = String(t || ""); if (!t) return NaN; if (/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(t)) { t = t.replace(" ", "T"); if (!/(Z|[+-]\d\d:?\d\d)$/.test(t)) t = t.slice(0, 16) + "Z"; return Date.parse(t); } return Date.parse(t.slice(0, 10) + "T00:00:00Z"); }
    function where(n) { return dist(n.along) + " along, " + dist(n.d) + " off the route"; }
    /* one article counts once, whichever of its copies is placed on the route (assets/osap-areasum.js) */
    var H = W.OSAP_AREASUM && W.OSAP_AREASUM._story; if (!H) { q.reps = { items: [], events: [], named: 0, err: "The report summary is still loading." }; box.hidden = false; box.innerHTML = '<p class="obs">The report summary is still loading; press Search this route again in a moment.</p>'; return; }
    var copyOf = {}, loose = [];
    function put(st, r0, n, named) {
      var it = H.item(A, st, r0, named || ""); it.note = n ? where(n) : ""; it.along = n ? n.along : null;
      st.forEach(function (c) { copyOf[c.id] = it; }); items.push(it);
    }
    H.of(A, A.records().filter(function (r0) { return A.inPeriod(r0); })).forEach(function (st) {
      var n = null, r0 = st.filter(function (c) { return c.lat != null && (n = at(c.lat, c.lon)); })[0];
      if (r0) put(st, r0, n); else if (st.every(function (c) { return c.lat == null || !isFinite(c.lat); })) loose.push(st);
    });
    /* unlocated reports (most news and social posts) count when they name a town on the route or a place the located items name.
       Names under five letters are skipped as too easily confused. */
    var names = {};
    function addName(nm) { nm = String(nm || "").split(",")[0].replace(/\s+(province|district|subdistrict|city|municipality|region|state|county)$/i, "").trim(); if (nm.length >= 5 && !/\d/.test(nm)) names[nm.toLowerCase()] = nm; }
    q.towns.forEach(function (t) { addName(t.name); });
    S.wps.forEach(function (w) { addName(w.name); });
    items.forEach(function (it) { addName(it.place); if (it.rec) addName(it.rec.prov); });
    var nl = Object.keys(names).sort(function (x, y) { return y.length - x.length; }), named = 0;
    if (nl.length) {
      var re = new RegExp("(^|[^\\p{L}])(" + nl.map(function (n) { return n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }).join("|") + ")(?![\\p{L}])", "iu");
      loose.forEach(function (st) {
        var m = null, r0 = st.filter(function (c) { return m = re.exec(c.title + " " + String(c.detail || "").slice(0, 400)); })[0];
        if (r0) { named++; put(st, r0, null, names[m[2].toLowerCase()]); }
      });
    }
    (A.neighbours ? A.neighbours() : []).forEach(function (x) {
      var n = at(x.lat, x.lon); if (!n || !A.inPeriodDate(x.issued || x.ts)) return;
      items.push({ x: x, id: x.id, title: x.title, detail: "", when: A.fmtTs(x), t: ms(x.issued || x.ts), src: x.src ? x.src.name : "", url: x.url || "", href: A.xbHref(x),
        kind: x.social ? "social" : "neighbour", cc: x.xcc, layer: A.layerName(x.layer), place: x.place || "", note: where(n), along: n.along, sev: x.sev || 0, status: A.status(x) });
    });
    (A.openData ? A.openData() : []).forEach(function (i) {
      var n = at(i.la, i.lo); if (!n || !A.inPeriodDate(i.d)) return;
      items.push({ id: "o:" + (i.u || i.t), title: i.t, detail: i.x || "", when: i.d ? (i.d.length > 10 && W.OSAP_TIME ? W.OSAP_TIME.asofT(i.d) : String(i.d).slice(0, 10)) : "", t: ms(i.d), src: i.src, url: i.u || "",
        kind: "open", layer: i.cat || "Open data", place: "", note: where(n), along: n.along, sev: 0 });
    });
    items.forEach(function (it) { copyOf[it.id] = it; });
    var evs = H.groups(A, (A.events ? A.events() : []).filter(function (v) { return v.loc && at(v.loc.lat, v.loc.lon); }), copyOf);
    q.reps = { items: items, events: evs, named: named };
    var sum = W.OSAP_AREASUM;
    if (!sum) { box.hidden = false; box.innerHTML = '<p class="obs">The report summary is still loading; press Search this route again in a moment.</p>'; return; }
    sum.open("rt-brep", { items: items, events: evs, title: "Reports along this route", period: q.period, inline: true,
      sub: routeName() + " · within " + q.buf + " km" + (q.towns.length ? " · passes " + q.towns.slice(0, 6).map(function (t) { return t.name; }).join(", ") + (q.towns.length > 6 ? "…" : "") : ""),
      where: "within " + q.buf + " km of this route", placeWhere: "on the route", about: "a planned route (" + routeName() + ")",
      empty: "Nothing OSAP holds lies within " + q.buf + " km of this route for " + q.period + ", and no unlocated report names a town on it. Widen the distance or the period in the page header. An empty list is not a clearance." });
  }
  /* movement restrictions mapped in OpenStreetMap along the route (Overpass): points and short features close to the line,
     military and protected areas near it or containing it */
  var RXL = { border: ["Border post or crossing", "#6a1b9a"], chk: ["Military checkpoint", "#b71c1c"], mil: ["Military area: entry may be prohibited", "#b71c1c"],
    prot: ["Protected area: vehicle access may be limited", "#2e7d32"], ford: ["Ford", "#0277bd"], limit: ["Weight or height limit", "#e65100"] };
  function rxKind(t) {
    if (t.military === "checkpoint") return "chk";
    var M = W.OSAP_MOBILITY; if (M && M.rxKind) return M.rxKind(t);
    if (t.barrier === "border_control") return "border"; if (t.landuse === "military" || t.military) return "mil";
    if (t.boundary === "protected_area" || t.leisure === "nature_reserve") return "prot"; if (t.ford && t.ford !== "no") return "ford";
    if (t.maxweight || t.maxheight || t["maxweight:signed"]) return "limit"; return null;
  }
  function rxQuery(r, bufM) {
    var pts = sample(r, Math.min(150, Math.max(20, Math.round(r.m / 2000))));
    var line = pts.map(function (x) { return x.p[0].toFixed(5) + "," + G.wrap(x.p[1]).toFixed(5); }).join(",");
    function A1(m) { return "(around:" + m + "," + line + ")"; }
    var far = Math.min(bufM, 2000), ins = sample(r, Math.min(25, Math.max(3, Math.round(r.m / 10000))));
    return "[out:json][timeout:45];(" +
      'node["barrier"="border_control"]' + A1(1000) + ';way["barrier"="border_control"]' + A1(1000) + ';node["military"="checkpoint"]' + A1(1000) + ";" +
      'way["landuse"="military"]' + A1(far) + ';relation["landuse"="military"]' + A1(far) + ';way["military"~"^(danger_area|range|training_area|base|barracks|airfield)$"]' + A1(far) + ";" +
      'way["boundary"="protected_area"]' + A1(far) + ';way["leisure"="nature_reserve"]' + A1(far) + ";" +
      'node["ford"]["ford"!="no"]' + A1(60) + ';way["ford"]["ford"!="no"]' + A1(60) + ";" +
      'way["highway"]["maxweight"]' + A1(40) + ';way["highway"]["maxheight"]' + A1(40) + ';way["bridge"]["maxweight"]' + A1(40) + ";" +
      ");out tags center 400;out count;" +
      /* areas the route runs inside, found from points along it */
      "(" + ins.map(function (x) { return "is_in(" + x.p[0].toFixed(5) + "," + G.wrap(x.p[1]).toFixed(5) + ");"; }).join("") + ")->.a;" +
      '(area.a["landuse"="military"];area.a["boundary"="protected_area"];area.a["leisure"="nature_reserve"];)->.b;(way(pivot.b);relation(pivot.b););out tags center 100;';
  }
  /* the same ask in Postpass SQL: each kind at its own distance from the route, and _in on areas the route runs through */
  function rxSql(r, bufM) {
    var pts = sample(r, Math.min(150, Math.max(20, Math.round(r.m / 2000)))).map(function (x) { return [x.p[0], G.wrap(x.p[1])]; });
    if (W.OSAP_OSM.crossesDateLine(pts)) return null;
    var far = Math.min(bufM, 2000), N = W.OSAP_OSM.near, line = W.OSAP_OSM.geo(pts);
    var area = "(tags->>'landuse' = 'military' OR tags->>'military' IN ('danger_area','range','training_area','base','barracks','airfield') OR tags->>'boundary' = 'protected_area' OR tags->>'leisure' = 'nature_reserve')";
    var where = "((tags->>'barrier' = 'border_control' OR tags->>'military' = 'checkpoint') AND " + N(pts, 1000) + ")" +
      " OR (" + area + " AND " + N(pts, far) + ")" +
      " OR (tags ? 'ford' AND tags->>'ford' <> 'no' AND " + N(pts, 60) + ")" +
      " OR (((tags ? 'highway' AND (tags ? 'maxweight' OR tags ? 'maxheight')) OR (tags ? 'bridge' AND tags ? 'maxweight')) AND " + N(pts, 40) + ")";
    var tg = "tags || jsonb_build_object('_in', CASE WHEN " + area + " AND GeometryType(geom) IN ('POLYGON','MULTIPOLYGON') AND ST_Intersects(geom, " + line + ") THEN 'yes' ELSE '' END)";
    return "(SELECT osm_type, osm_id, " + tg + " AS tags, ST_PointOnSurface(geom) AS geom FROM postpass_pointpolygon WHERE " + where + " LIMIT 500)" +
      " UNION ALL (SELECT osm_type, osm_id, tags, ST_PointOnSurface(geom) AS geom FROM postpass_line WHERE " + where + " LIMIT 500)";
  }
  function restrictions(tok) {
    var q = S.srch, r = q.r, box = el("rt-rx"); if (!box) return;
    box.innerHTML = '<h3>Movement restrictions</h3><p class="obs">Loading from OpenStreetMap…</p>';
    overpassAny(rxQuery(r, q.buf * 1000), 60000, rxSql(r, q.buf * 1000)).then(function (j) {
      if (tok !== S.stok) return;
      var els = (j && j.elements) || [], out = [], seen = {}, inside = false, cor = corridor(r, 2500);
      els.forEach(function (e) {
        if (e.type === "count") { inside = true; return; }
        var t = e.tags || {}, k = rxKind(t); if (!k) return;
        var key = e.type + "/" + e.id; if (seen[key]) { if (inside || t._in === "yes") seen[key].inside = true; return; }
        var lat = e.lat != null ? e.lat : e.center && e.center.lat, lon = e.lon != null ? e.lon : e.center && e.center.lon;
        var n = lat != null ? near(r, [+lat, +lon], cor.pts) : null;
        var x = { k: k, lbl: RXL[k][0], col: RXL[k][1], name: clean(t.name || t["name:en"] || t.ref || "", 80), inside: inside || t._in === "yes", lat: +lat, lon: +lon, along: n ? n.along : 0, d: n ? n.d : null, area: k === "mil" || k === "prot",
          detail: clean([t.maxweight ? "max weight " + t.maxweight : "", t.maxheight ? "max height " + t.maxheight : "", t.access && t.access !== "yes" ? "access " + t.access : "", t.operator || ""].filter(Boolean).join(" · "), 120),
          url: "https://www.openstreetmap.org/" + (e.type === "relation" ? "relation" : e.type === "way" ? "way" : "node") + "/" + (+e.id) };
        seen[key] = x; out.push(x);
      });
      out.sort(function (a, b) { return a.along - b.along; });
      q.rx = out; rxUi(); glance(); legend();
    }).catch(function (e) {
      if (tok !== S.stok) return;
      q.rxErr = "OpenStreetMap restrictions did not load (" + (/busy/.test(e.message) ? "the free servers are busy" : e.message) + "). Search again in a minute.";
      box.innerHTML = '<h3>Movement restrictions</h3><p class="rtbad">' + E(q.rxErr) + "</p>"; glance();
    });
  }
  function rxUi() {
    var q = S.srch, box = el("rt-rx"); if (!q || !box || !q.rx) return;
    S.rxl.clearLayers();
    q.rx.slice(0, 300).forEach(function (x) {
      if (!isFinite(x.lat) || !isFinite(x.lon)) return;
      (W.OSAP_SYM && W.OSAP_SYM.mark ? W.OSAP_SYM.mark([x.lat, x.lon], W.OSAP_SYM.siteOf(x.lbl, x.name) || (/milit/i.test(x.lbl) ? "milbase" : /border/i.test(x.lbl) ? "crossing" : "g_poi"), { pane: "routepane", badge: x.col, scale: 0.6, fillColor: x.col })
        : L.circleMarker([x.lat, x.lon], { pane: "routepane", renderer: S.svg, radius: x.area ? 5 : 6, color: "#fff", weight: 1.5, fillColor: x.col, fillOpacity: 0.9 }))
        .bindPopup('<div data-keep-pop="1"><h3>' + E(x.lbl) + "</h3>" + (x.name ? "<p>" + E(x.name) + "</p>" : "") + (x.detail ? '<p class="obs">' + E(x.detail) + "</p>" : "") +
          '<p class="obs">' + (x.inside ? "The route runs inside this area. " : "") + "Mapped in OpenStreetMap; community-mapped, may be incomplete or out of date.</p>" +
          '<p><a href="' + E(x.url) + '" target="_blank" rel="noopener noreferrer">OpenStreetMap</a></p></div>').addTo(S.rxl);
    });
    var by = {}; q.rx.forEach(function (x) { by[x.lbl] = (by[x.lbl] || 0) + 1; });
    box.innerHTML = '<h3>Movement restrictions</h3>' + (q.rx.length ? '<p class="obs">' + Object.keys(by).map(function (k) { return E(k) + " " + by[k]; }).join(" · ") + ". In order along the route" + (q.rx.length > 80 ? "; the first 80 are listed" : "") + '.</p><ol class="rthaz">' +
      q.rx.slice(0, 80).map(function (x) {
        return '<li><button type="button" data-zoom="' + x.lat.toFixed(5) + "," + x.lon.toFixed(5) + '" title="Show on the map">' + E(dist(x.along)) + '</button><div><span class="rtrxk" style="background:' + x.col + '"></span><b>' + E(x.lbl) + "</b> " +
          '<a href="' + E(x.url) + '" target="_blank" rel="noopener noreferrer">' + E(x.name || "unnamed") + "</a>" + (x.detail ? " · " + E(x.detail) : "") +
          '<span class="obs"> · ' + (x.inside ? "route runs inside" : x.area ? "near the route" : x.d < 50 ? "on the route" : E(dist(x.d)) + " off") + "</span></div></li>";
      }).join("") + "</ol>" : '<p class="obs">None mapped in OpenStreetMap along this route.</p>') +
      '<p class="obs">Checked in OpenStreetMap: border posts and military checkpoints within 1 km, military and protected areas within ' + Math.min(q.buf, 2) + " km or containing the route, fords and weight or height limits on the route itself. " +
      "Community-mapped (&copy; OpenStreetMap contributors, ODbL); may be incomplete or out of date. An empty list is not a clearance.</p>";
  }
  /* the brief's first block: one line per subject, each linking to its full section */
  function glance() {
    var q = S.srch, box = el("rt-brief"), r = S.routes[S.sel]; if (!q || !box || !r || q.stale) return;
    var dep = departMs(), arr = dep + r.total * 1000, rows = [];
    function row(lbl, html, to, bad) { rows.push("<li><b>" + E(lbl) + "</b><span" + (bad ? ' class="rtbad"' : "") + ">" + html + "</span>" + (to ? '<button type="button" data-rt="goto" data-to="' + to + '">Show</button>' : "<span></span>") + "</li>"); }
    var mode = (MODES.filter(function (m) { return m.id === S.mode; })[0] || {}).name || "";
    row("Route", E(dist(r.m) + " · " + dur(r.total) + " · " + mode) + "<br>" + E("depart " + zOnly(dep) + ", arrive " + zOnly(arr)), "rt-res");
    row("Passes", q.towns.length ? E(q.towns.map(function (t) { return t.name; }).join(", ")) : q.townErr ? E(q.townErr) : q.townsDone ? "No town names found along the route." : "Looking up towns along the route…", null);
    var rp = q.reps;
    row("Reports", !rp ? "Gathering…" : rp.err ? E(rp.err) : rp.items.length ? E(rp.items.length + " for " + q.period + (rp.named ? ", " + rp.named + " of them unlocated but naming a town on the route" : "")) +
      (rp.items.some(function (it) { return it.sev >= 3; }) ? ' · <b class="rtbad">' + rp.items.filter(function (it) { return it.sev >= 3; }).length + " high severity</b>" : "") : "None within " + q.buf + " km for " + E(q.period) + ".", rp && rp.items.length ? "rt-brep" : null);
    var hz = (S.haz && S.haz.hits || []).filter(function (h) { return h.kind !== "Report"; }), hk = {};
    hz.forEach(function (h) { var k = /^Earthquake/.test(h.kind) ? "Earthquakes" : h.kind; hk[k] = (hk[k] || 0) + 1; });
    var ar = S.haz && S.haz.areas || [];
    row("Hazards", (ar.length ? '<b class="rtbad">Crosses ' + E(ar.map(function (x) { return x.a.type + " " + x.a.name; }).join(", ")) + "</b>. " : "") +
      (hz.length ? E(Object.keys(hk).map(function (k) { return k + " " + hk[k]; }).join(" · ")) : "No road closures, disaster alerts, quakes, conflict events or storms within " + S.buf + " km."), "rt-haz", !!(hz.length || ar.length));
    var rx = q.rx;
    if (rx) { var rk = {}; rx.forEach(function (x) { rk[x.lbl] = (rk[x.lbl] || 0) + 1; }); var insd = rx.filter(function (x) { return x.inside; });
      row("Restrictions", rx.length ? (insd.length ? "<b>Runs inside " + E(insd.slice(0, 3).map(function (x) { return (x.name || x.lbl); }).join(", ")) + "</b>. " : "") + E(Object.keys(rk).map(function (k) { return k.split(":")[0] + " " + rk[k]; }).join(" · ")) : "None mapped in OpenStreetMap.", "rt-rx", !!insd.length); }
    else row("Restrictions", q.rxErr ? E(q.rxErr) : "Loading from OpenStreetMap…", q.rxErr ? "rt-rx" : null, !!q.rxErr);
    if (S.wx) {
      var w = S.wx.filter(Boolean), bad = [];
      w.forEach(function (x) { if (x.wc >= 95) bad.push("thunderstorms"); if (x.pr >= 4) bad.push("heavy rain"); if (x.wg >= 60) bad.push("strong gusts"); if (x.vis != null && x.vis < 1000) bad.push("poor visibility"); });
      bad = bad.filter(function (v, i) { return bad.indexOf(v) === i; });
      var tmax = Math.max.apply(null, w.map(function (x) { return x.t == null ? -99 : x.t; })), tmin = Math.min.apply(null, w.map(function (x) { return x.t == null ? 99 : x.t; })), pmax = Math.max.apply(null, w.map(function (x) { return x.pp || 0; }));
      row("Weather", (bad.length ? "<b>Watch for " + E(bad.join(", ")) + ".</b> " : "") + (w.length ? E((Math.round(tmin) === Math.round(tmax) ? Math.round(tmax) : Math.round(tmin) + " to " + Math.round(tmax)) + " °C, rain chance up to " + pmax + "%.") : "No forecast for these hours."), "rt-wx", !!bad.length);
    } else row("Weather", "Loading the forecast…", "rt-wx");
    var pts = sample(r, 60), dark = 0;
    pts.forEach(function (x) { if (G.sunAlt(dep + x.t * 1000, x.p[0], x.p[1]) < -0.833) dark++; });
    row("Light", dark ? E("About " + Math.round(dark / pts.length * 100) + "% of the trip is in darkness.") : "All of the trip is in daylight.", "rt-sun");
    box.innerHTML = '<ul class="rtgl">' + rows.join("") + "</ul>" +
      '<p class="obs">Searched ' + E(when(q.at)) + " within " + q.buf + " km. Reports are what their sources claim, not confirmed. Everything here is a planning aid: check conditions on the ground.</p>";
  }

  /* ---------- directions ---------- */
  function dirUi() {
    var box = el("rt-dir"), r = S.routes[S.sel]; if (!box) return;
    if (!r || !r.steps.length) { box.innerHTML = '<p class="obs">' + (r && !r.road ? "Straight-line routes have no turns: follow the bearings in the leg table." : "No directions.") + "</p>"; return; }
    box.innerHTML = '<ol class="rtdir">' + r.steps.map(function (s) {
      return '<li><button type="button" data-zoom="' + s.at[0].toFixed(5) + "," + s.at[1].toFixed(5) + '" title="Show on the map">⌖</button><span>' + E(s.text) + (s.m ? ' <i class="obs">' + E(dist(s.m)) + "</i>" : "") + "</span></li>";
    }).join("") + "</ol>";
  }

  /* ---------- export, share and saved routes ---------- */
  function xmlEsc(s) { return String(s == null ? "" : s).replace(/[<>&"']/g, function (c) { return { "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]; }); }
  function thinCoords(c, n) { if (c.length <= n) return c; var o = [], s = (c.length - 1) / (n - 1); for (var i = 0; i < n; i++) o.push(c[Math.round(i * s)]); return o; }
  function routeName() { return clean(el("rt-name") && el("rt-name").value, 60) || (S.wps.length ? wpName(0) + " to " + wpName(S.wps.length - 1) : "Route"); }
  function exportFile(kind) {
    if (S.wps.length < 2) { msg("Add at least two waypoints first."); return; }
    var r = S.routes[S.sel], c = r ? thinCoords(r.coords, 5000).map(function (p) { return [p[0], G.wrap(p[1])]; }) : S.wps.map(function (w) { return [w.lat, w.lon]; }), nm = routeName(), body, type, ext;
    if (kind === "gpx") {
      body = '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="AXIOM OSAP" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>' + xmlEsc(nm) + "</name><desc>Planning aid; " + xmlEsc(r && r.src ? "routed by " + r.src.name : "straight lines") + "</desc></metadata>\n" +
        S.wps.map(function (w, i) { return '<wpt lat="' + w.lat + '" lon="' + w.lon + '"><name>' + xmlEsc(wpName(i)) + "</name><cmt>" + xmlEsc(G.mgrs(w.lat, w.lon) || "") + "</cmt></wpt>"; }).join("\n") +
        "\n<rte><name>" + xmlEsc(nm) + "</name>" + S.wps.map(function (w, i) { return '<rtept lat="' + w.lat + '" lon="' + w.lon + '"><name>' + xmlEsc(wpName(i)) + "</name></rtept>"; }).join("") + "</rte>\n" +
        "<trk><name>" + xmlEsc(nm) + "</name><trkseg>" + c.map(function (p) { return '<trkpt lat="' + p[0].toFixed(6) + '" lon="' + p[1].toFixed(6) + '"/>'; }).join("") + "</trkseg></trk>\n</gpx>\n";
      type = "application/gpx+xml"; ext = "gpx";
    } else if (kind === "kml" || kind === "tak") {
      body = '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>' + xmlEsc(nm) + "</name>\n" +
        '<Style id="r"><LineStyle><color>ffd67e1c</color><width>4</width></LineStyle></Style>\n' +
        S.wps.map(function (w, i) { return "<Placemark><name>" + xmlEsc(wpName(i)) + "</name><description>" + xmlEsc(G.mgrs(w.lat, w.lon) || "") + "</description><Point><coordinates>" + w.lon + "," + w.lat + "</coordinates></Point></Placemark>"; }).join("\n") +
        "\n<Placemark><name>" + xmlEsc(nm) + "</name><styleUrl>#r</styleUrl><LineString><tessellate>1</tessellate><coordinates>" + c.map(function (p) { return p[1].toFixed(6) + "," + p[0].toFixed(6); }).join(" ") + "</coordinates></LineString></Placemark>\n</Document></kml>\n";
      type = "application/vnd.google-earth.kml+xml"; ext = "kml";
    } else {
      body = JSON.stringify({ type: "FeatureCollection", properties: { name: nm, generator: "AXIOM OSAP", note: "Planning aid, not a record", mode: S.mode },
        features: S.wps.map(function (w, i) { return { type: "Feature", properties: { name: wpName(i), mgrs: G.mgrs(w.lat, w.lon) }, geometry: { type: "Point", coordinates: [w.lon, w.lat] } }; })
          .concat([{ type: "Feature", properties: { name: nm, distance_m: r ? Math.round(r.m) : null, duration_s: r ? Math.round(r.total) : null }, geometry: { type: "LineString", coordinates: c.map(function (p) { return [+p[1].toFixed(6), +p[0].toFixed(6)]; }) } }]) }, null, 1);
      type = "application/geo+json"; ext = "geojson";
    }
    if (kind === "tak") {
      /* waypoints as markers, the route line as a KML overlay (assets/osap-tak.js) */
      if (!W.OSAP_TAK) { msg("The TAK package module is not loaded."); return; }
      try { msg(W.OSAP_TAK.save({ id: "route|" + nm, name: nm, file: nm.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_").slice(0, 50) || "route", kml: body, color: "#1c7ed6" })); } catch (e) { msg("The TAK package could not be made: " + e.message); }
      return;
    }
    var a = D.createElement("a"), url = URL.createObjectURL(new Blob([body], { type: type }));
    a.href = url; a.download = nm.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_").slice(0, 50) + "." + ext; D.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1000);
    msg("Saved " + a.download + ".");
  }
  function shareLink() {
    var q = S.mode + "~" + (S.mode === "line" ? S.speed + (S.acft ? "@" + S.acft : "") : "") + "~" + S.wps.map(function (w) { return w.lat.toFixed(5) + "," + w.lon.toFixed(5) + (w.name ? "," + w.name.replace(/[~|,]/g, " ") : ""); }).join("|");
    /* after "#", so no server (GitHub Pages included) ever receives the waypoints; assets/osap-start.js reads it */
    return location.origin + location.pathname + "#" + S.ctx.cc + "/route?rt=" + encodeURIComponent(q);
  }
  function fromLink() {
    var raw = null, m = location.search.match(/[?&]rt=([^&]*)/);
    try { raw = sessionStorage.getItem("osap-rt-link"); sessionStorage.removeItem("osap-rt-link"); } catch (e) {}
    if (raw == null && W.OSAP_RT_LINK) { raw = W.OSAP_RT_LINK; W.OSAP_RT_LINK = null; }
    if (raw == null && m) raw = m[1]; /* links made before the waypoints moved after "#" */
    if (raw == null) return false;
    var s; try { s = decodeURIComponent(raw); } catch (e) { return false; }
    var parts = s.split("~"); if (parts.length !== 3) return false;
    var wps = parts[2].split("|").map(function (x) { var f = x.split(","); return { lat: +f[0], lon: +f[1], name: f.slice(2).join(" ") }; });
    wps = cleanWps(wps); if (wps.length < 1) return false;
    if (modeOk(parts[0])) S.mode = parts[0];
    var sp = parts[1].split("@");
    if (+sp[0] > 0 && +sp[0] <= 2000) { S.speed = +sp[0]; S.speedId = "custom"; S.acft = ""; if (acId(sp[1])) { S.acft = acId(sp[1]); S.speedId = "acft"; } }
    S.wps = wps; keepCur();
    try { history.replaceState(null, "", location.pathname + location.search.replace(/([?&])rt=[^&]*&?/, "$1").replace(/[?&]$/, "") + location.hash); } catch (e) {}
    return true;
  }
  function asText() {
    var r = S.routes[S.sel], dep = departMs(), L1 = ["AXIOM OSAP route (planning aid): " + routeName(), "Travel: " + (MODES.filter(function (m) { return m.id === S.mode; })[0] || {}).name + (S.mode === "line" ? " at " + S.speed + " km/h" + (acType(S.acft) ? " (" + acType(S.acft).name + " cruise, " + acType(S.acft).kt + " kt, still air)" : "") : "")];
    S.wps.forEach(function (w, i) { L1.push(LET.charAt(i) + ". " + (w.name || "") + "  " + (G.mgrs(w.lat, w.lon) || "") + "  " + G.fmtLL(w.lat, w.lon) + (r ? "  " + (i ? "arrive " : "depart ") + when(dep + r.t[r.bounds[i]] * 1000) : "")); });
    if (r) {
      L1.push("Total " + dist(r.m) + ", " + dur(r.total) + (r.src ? " (" + r.src.name + ")" : ""));
      for (var i = 0; i < S.wps.length - 1; i++) { var inv = G.inverse([S.wps[i].lat, S.wps[i].lon], [S.wps[i + 1].lat, S.wps[i + 1].lon]); L1.push("Leg " + LET.charAt(i) + "-" + LET.charAt(i + 1) + ": " + dist((r.legs[i] || {}).m || inv.m) + ", " + dur((r.legs[i] || {}).s) + ", " + G.fmtBrg(inv.b1) + "T " + G.fmtBrg(inv.b1 - G.decl(S.wps[i].lat, S.wps[i].lon)) + "M"); }
    }
    var q = S.srch && !S.srch.stale ? S.srch : null;
    if (q && q.towns.length) L1.push("Passes: " + q.towns.map(function (t) { return t.name; }).join(", "));
    if (q && q.reps) L1.push("Reports within " + q.buf + " km (" + q.period + "): " + q.reps.items.length);
    if (q && q.rx) L1.push("Movement restrictions mapped in OpenStreetMap: " + q.rx.length + (q.rx.length ? " (" + q.rx.slice(0, 10).map(function (x) { return x.lbl + " at " + dist(x.along); }).join("; ") + ")" : ""));
    if (S.haz && S.haz.hits.length) L1.push("Hazards within " + S.buf + " km: " + S.haz.hits.length + " (" + S.haz.hits.slice(0, 10).map(function (h) { return h.kind + " at " + dist(h.along); }).join("; ") + ")");
    return L1.join("\n");
  }
  function copy(t, b) {
    function ok() { if (b) { var o = b.textContent; b.textContent = "Copied"; setTimeout(function () { b.textContent = o; }, 1200); } }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, function () { W.prompt("Copy:", t); }); else W.prompt("Copy:", t);
  }
  function printSheet() {
    if (S.wps.length < 2) { msg("Add at least two waypoints first."); return; }
    var pr = el("rt-print"); if (!pr) { pr = D.createElement("div"); pr.id = "rt-print"; D.body.appendChild(pr); }
    var grab = function (id) { var x = el(id); return x ? x.innerHTML.replace(/<button[^>]*>[\s\S]*?<\/button>/g, "") : ""; };
    pr.innerHTML = "<h1>" + E(routeName()) + "</h1><p>AXIOM OSAP route plan, printed " + E(when(Date.now())) + ". A planning aid built in the browser, not a record.</p>" +
      "<h2>Summary</h2>" + grab("rt-sum") + grab("rt-legs") + "<h2>Waypoints</h2><ol>" + S.wps.map(function (w, i) { return "<li><b>" + E(wpName(i)) + "</b> " + E(G.mgrs(w.lat, w.lon) || "") + " · " + E(G.fmtLL(w.lat, w.lon)) + "</li>"; }).join("") + "</ol>" +
      (S.srch && !S.srch.stale ? "<h2>Along the route within " + S.srch.buf + " km</h2>" + grab("rt-brief") + grab("rt-rx") + grab("rt-brep") : "") +
      "<h2>Light</h2>" + grab("rt-sun") + "<h2>Weather</h2>" + grab("rt-wx") + "<h2>Hazards within " + S.buf + " km</h2>" + grab("rt-haz") + "<h2>Directions</h2>" + grab("rt-dir");
    D.documentElement.classList.add("rtprinting");
    W.OSAP_PDF.print({ title: "Route plan: " + routeName(), root: pr }).then(function () { D.documentElement.classList.remove("rtprinting"); });
  }
  /* several routes on the map at once: a saved route marked "on the map" is drawn in its own colour with its name, beside the
     route being planned. Each keeps the line it was saved with (thinned), so showing it needs no router. */
  var KCOL = ["#2b8a3e", "#ae3ec9", "#d6336c", "#0c8599", "#f08c00", "#5f3dc4", "#a61e4d", "#495057"];
  function sameWps(a, b) { return a.length === b.length && a.every(function (w, i) { return Math.abs(w.lat - b[i].lat) < 1e-6 && Math.abs(w.lon - b[i].lon) < 1e-6; }); }
  function curLine() {
    var r = S.routes[S.sel]; if (!r || !r.coords || r.coords.length < 2) return null;
    var c = r.coords.map(function (x) { return x.lat != null ? [x.lat, x.lng] : [x[0], x[1]]; }), step = Math.max(1, Math.ceil(c.length / 1500)), o = [];
    for (var i = 0; i < c.length; i += step) o.push([Math.round(c[i][0] * 1e5) / 1e5, Math.round(c[i][1] * 1e5) / 1e5]);
    var z = c[c.length - 1]; o.push([Math.round(z[0] * 1e5) / 1e5, Math.round(z[1] * 1e5) / 1e5]);
    return { line: o, m: Math.round(r.m || 0), s: Math.round(r.total || r.s || 0), road: !!r.road };
  }
  function keptLine(x) { return Array.isArray(x.line) && x.line.length > 1 ? x.line : x.wps.map(function (w) { return [w.lat, w.lon]; }); }
  function drawKept() {
    if (!S.kept) return; S.kept.clearLayers();
    savedAll().forEach(function (x) {
      if (!x.show || sameWps(x.wps, S.wps) || (W.OSAP_PLACES && !W.OSAP_PLACES.shown("rt:" + x.id))) return;
      /* a folder colour in My places (assets/osap-places.js) wins over the route's own */
      var col = (W.OSAP_PLACES && W.OSAP_PLACES.colorOf && W.OSAP_PLACES.colorOf("rt:" + x.id)) || (KCOL.indexOf(x.color) >= 0 ? x.color : KCOL[0]), ln = keptLine(x), straight = !(Array.isArray(x.line) && x.line.length > 1);
      L.polyline(ln, { pane: "routepane", renderer: S.svg, color: "#fff", weight: 7, opacity: 0.85, interactive: false }).addTo(S.kept);
      var pl = L.polyline(ln, { pane: "routepane", renderer: S.svg, color: col, weight: 4, opacity: 0.95, dashArray: straight ? "8 6" : null });
      pl.bindPopup(function () {
        var d = D.createElement("div"); d.setAttribute("data-keep-pop", "1");
        d.innerHTML = "<h3>" + E(x.name) + "</h3><p>" + (x.m ? E(dist(x.m)) + (x.s ? " · " + E(dur(x.s)) : "") + " · " : "") + x.wps.length + " waypoints</p><p class=\"obs\">Saved route " + E(String(x.saved).slice(0, 10)) + (straight ? ", drawn as straight lines between its waypoints (saved before routes kept their line)" : "") + ". A planning aid, not a record.</p>" +
          '<div class="rtpb"><button type="button" data-kl="1">Edit this route</button><button type="button" data-kh="1">Hide</button></div>';
        d.querySelector("[data-kl]").addEventListener("click", function (e) { L.DomEvent.stop(e); S.ctx.map.closePopup(); loadRoute(x.id); });
        d.querySelector("[data-kh]").addEventListener("click", function (e) { L.DomEvent.stop(e); S.ctx.map.closePopup(); showSaved(x.id, false); });
        return d;
      });
      pl.addTo(S.kept);
      /* its name at the middle of the line (a marker rather than a permanent tooltip, so clearing the layer always takes it away) */
      L.marker(ln[Math.floor(ln.length / 2)], { pane: "routewppane", interactive: false, keyboard: false,
        icon: L.divIcon({ className: "rtkn", html: '<span class="rtkname" style="border-left:4px solid ' + col + '">' + E(x.name) + "</span>", iconSize: [0, 0] }) }).addTo(S.kept);
      if (S.ctx.put) S.ctx.put("rtk:" + x.id, pl);
    });
    onMapUi();
    /* My places (assets/osap-places.js) lists the saved routes and draws them on the other tabs */
    setTimeout(function () { D.dispatchEvent(new Event("osap:routes")); }, 0);
  }
  /* the routes on the map, listed under the waypoints so they can be found and hidden without scrolling to Saved routes */
  function onMapUi() {
    var box = el("rt-onmap"); if (!box) return;
    var on = savedAll().filter(function (x) { return x.show; });
    box.innerHTML = on.length ? '<p class="obs rtonmap">Also on the map: ' + on.map(function (x) {
      return '<button type="button" class="linkish" data-show="' + E(x.id) + '" title="Hide ' + E(x.name) + '"><span class="rtsw" style="background:' + (KCOL.indexOf(x.color) >= 0 ? x.color : KCOL[0]) + '"></span>' + E(x.name) + " ×</button>"; }).join(" ") + "</p>" : "";
  }
  function showSaved(id, v) {
    var list = savedAll(), x = list.filter(function (r) { return r.id === id; })[0]; if (!x) return;
    x.show = v == null ? !x.show : !!v; lsSet(SKEY, list); savedUi(); drawKept();
  }
  /* a route saved without a name: "WING 2 to SFRE AOB" when its ends are named, else Route 1, Route 2… so routes on the map read apart */
  function autoName(list) {
    var a = S.wps[0], z = S.wps[S.wps.length - 1];
    if (a.name && z.name) return clean(a.name + " to " + z.name, 60);
    for (var n = 1; ; n++) if (!list.some(function (x) { return x.name === "Route " + n; })) return "Route " + n;
  }
  function nextColor(list) { var used = list.filter(function (x) { return x.show; }).map(function (x) { return x.color; }); return KCOL.filter(function (c) { return used.indexOf(c) < 0; })[0] || KCOL[list.length % KCOL.length]; }
  /* New route: the route being planned stays on the map (saved, if it is not already) and the waypoints clear for the next one */
  function newRoute() {
    if (S.wps.length < 2) { S.wps = []; changed(); return; }
    var list = savedAll(), x = list.filter(function (r) { return sameWps(r.wps, S.wps); })[0];
    if (x) { x.show = true; if (!x.line) { var cl = curLine(); if (cl) { x.line = cl.line; x.m = cl.m; x.s = cl.s; } } if (!x.color) x.color = nextColor(list); lsSet(SKEY, list); }
    else if (!saveRoute(el("rt-name") && el("rt-name").value)) return;
    var nm = (savedAll().filter(function (r) { return sameWps(r.wps, S.wps); })[0] || {}).name || "the route";
    S.wps = []; changed(); savedUi();
    msg(nm + " stays on the map. Add the waypoints of the next route.");
    if (W.OSAP_ATAK && W.OSAP_ATAK.toast) W.OSAP_ATAK.toast(nm + " stays on the map. Tap the map for the next route.");
  }
  function savedAll() { var a = lsGet(SKEY, []); return Array.isArray(a) ? a.filter(function (x) { return x && x.id && Array.isArray(x.wps); }) : []; }
  function saveRoute(name) {
    if (S.wps.length < 2) { msg("Add at least two waypoints first."); return; }
    var list = savedAll(); if (list.length >= MAX_SAVED) { msg("Up to " + MAX_SAVED + " saved routes. Delete some first."); return; }
    var b = new Uint8Array(4); crypto.getRandomValues(b);
    var cl = curLine() || {}, rec = { id: "rt-" + Date.now().toString(36) + Array.prototype.map.call(b, function (x) { return x.toString(16); }).join(""), name: clean(name, 60) || autoName(list), cc: S.ctx.cc, mode: S.mode, speed: S.speed, acft: S.acft || undefined, stopMin: S.stopMin, wps: S.wps.slice(), saved: new Date().toISOString(),
      line: cl.line, m: cl.m, s: cl.s, show: true, color: nextColor(list) };
    list.unshift(rec);
    var ok = lsSet(SKEY, list);
    msg(ok ? "Saved in this browser. It stays on the map when you plan another route." : "This browser would not save it (storage full or blocked).");
    el("rt-name").value = ""; savedUi(); drawKept();
    return ok;
  }
  function loadRoute(id) {
    var x = savedAll().filter(function (r) { return r.id === id; })[0]; if (!x) return;
    S.wps = cleanWps(x.wps); if (modeOk(x.mode)) S.mode = x.mode; if (x.speed) { S.speed = +x.speed; S.speedId = "custom"; S.acft = ""; } if (acId(x.acft)) { S.acft = acId(x.acft); S.speedId = "acft"; } S.stopMin = +x.stopMin || 0; el("rt-stop").value = S.stopMin;
    modesUi(); changed(); fit();
  }
  function savedUi() {
    var box = el("rt-saved"), list = savedAll(); if (!box) return;
    box.innerHTML = list.length ? "<h3>Saved routes" + (W.OSAP_PLACES ? ' <button type="button" class="linkish" data-rt="places" title="File saved routes and points in folders, and show or hide a whole folder">Folders</button>' : "") + "</h3><ul class=\"rtsaved\">" + list.map(function (x) {
      return "<li><span><b>" + E(x.name) + '</b> <i class="obs">' + E((MODES.filter(function (m) { return m.id === x.mode; })[0] || {}).name || "") + " · " + x.wps.length + " points · " + E(String(x.saved).slice(0, 10)) + "</i></span>" +
        '<button type="button" data-show="' + E(x.id) + '" aria-pressed="' + !!x.show + '" title="Show this route on the map beside the one being planned"><span class="rtsw" style="background:' + (KCOL.indexOf(x.color) >= 0 ? x.color : KCOL[0]) + '"></span>' + (x.show ? "On map" : "Show") + "</button>" +
        '<button type="button" data-load="' + E(x.id) + '">Load</button><button type="button" data-del="' + E(x.id) + '" aria-label="Delete ' + E(x.name) + '">×</button></li>';
    }).join("") + "</ul>" : "";
  }
  function importFile(f) {
    if (f.size > MAX_FILE) { msg("That file is over 5 MB."); return; }
    var rd = new FileReader();
    rd.onload = function () {
      var txt = String(rd.result || ""), pts = [];
      try {
        if (/^\s*[{[]/.test(txt)) {
          var j = JSON.parse(txt), feats = j.type === "FeatureCollection" ? j.features : [j];
          feats.forEach(function (ft) { var g = ft && ft.geometry; if (!g) return; if (g.type === "Point") pts.push({ lat: g.coordinates[1], lon: g.coordinates[0], name: ft.properties && ft.properties.name }); });
          if (!pts.length) feats.forEach(function (ft) { var g = ft && ft.geometry; if (g && g.type === "LineString") pts = pts.concat(g.coordinates.map(function (c) { return { lat: c[1], lon: c[0] }; })); });
        } else {
          var x = new DOMParser().parseFromString(txt, "application/xml");
          if (x.querySelector("parsererror")) throw new Error("not valid XML");
          var nm = function (n) { var t = n.getElementsByTagName("name")[0]; return t ? t.textContent : ""; };
          ["wpt", "rtept"].forEach(function (t) { if (!pts.length) Array.prototype.forEach.call(x.getElementsByTagName(t), function (n) { pts.push({ lat: n.getAttribute("lat"), lon: n.getAttribute("lon"), name: nm(n) }); }); });
          if (!pts.length) Array.prototype.forEach.call(x.getElementsByTagName("trkpt"), function (n) { pts.push({ lat: n.getAttribute("lat"), lon: n.getAttribute("lon") }); });
          if (!pts.length) Array.prototype.forEach.call(x.getElementsByTagName("Placemark"), function (pm) {
            var pt = pm.getElementsByTagName("Point")[0], ls = pm.getElementsByTagName("LineString")[0], c;
            if (pt && (c = pt.getElementsByTagName("coordinates")[0])) { var v = c.textContent.trim().split(","); pts.push({ lat: v[1], lon: v[0], name: nm(pm) }); }
            else if (ls && (c = ls.getElementsByTagName("coordinates")[0])) c.textContent.trim().split(/\s+/).forEach(function (s) { var v = s.split(","); pts.push({ lat: v[1], lon: v[0] }); });
          });
        }
      } catch (e) { msg("Could not read that file: " + e.message + "."); return; }
      var named = pts.some(function (p) { return p.name; });
      if (pts.length > MAX_WP) pts = thinCoords(pts, MAX_WP);
      var w = cleanWps(pts);
      if (w.length < 2) { msg("No usable points in that file."); return; }
      S.wps = w; msg("Imported " + w.length + " waypoints" + (named ? "" : " (a long track is thinned to " + MAX_WP + " points)") + ". The file stays on this device.");
      changed(); fit();
    };
    rd.onerror = function () { msg("Could not read that file."); };
    rd.readAsText(f);
  }
  function fit() {
    var map = S.ctx.map, r = S.routes[S.sel], pts = r ? r.coords : S.wps.map(function (w) { return [w.lat, w.lon]; });
    if (pts.length >= 2) map.fitBounds(L.latLngBounds(pts), { padding: [30, 30], animate: false }); else if (pts.length === 1) map.setView(pts[0], Math.max(map.getZoom(), 9));
  }

  /* ---------- styles ---------- */
  var st = D.createElement("style");
  st.textContent = ".rtkn{background:none;border:0}.rtkname{position:absolute;left:0;top:0;transform:translate(-50%,-50%);white-space:nowrap;background:rgba(20,24,28,.85);color:#fff;border-radius:3px;font:700 10.5px/14px 'IBM Plex Mono',monospace;padding:1px 5px}" +
    ".rtsaved .rtsw,.rtonmap .rtsw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px;vertical-align:-1px}.rtsaved button[aria-pressed=true]{border-color:var(--accent)}.rtonmap .linkish{margin-right:6px}" +
    ".rtsec h2{font-size:14px;margin:0 0 6px}.rtsec h3{font-size:12.5px;margin:10px 0 4px}.rtseg{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px}" +
    ".rtseg button,.rtbtns button,.rtfind button,.rtalts button,.rtrow button,.rtsaved button{font:inherit;font-size:12.5px;font-weight:600;border:1px solid var(--line);background:var(--surface2,var(--surface));color:var(--ink);border-radius:4px;padding:5px 9px;min-height:32px;cursor:pointer}" +
    ".rtseg button[aria-pressed=true],.rtalts button[aria-pressed=true],.rtbtns button[aria-pressed=true]{background:var(--accent);color:var(--on-accent,#fff);border-color:var(--accent)}" +
    ".rtbtns{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}.rtfind{display:flex;gap:4px;margin:4px 0}.rtfind input{flex:1;min-width:0;font:inherit;font-size:13px;padding:5px 7px;border:1px solid var(--line);border-radius:4px;background:var(--surface);color:var(--ink)}" +
    ".rtrow{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0;font-size:12.5px}.rtrow input,.rtrow select{font:inherit;font-size:12.5px;padding:3px 5px;border:1px solid var(--line);border-radius:4px;background:var(--surface);color:var(--ink);max-width:100%}.rtrow input[type=number]{width:70px}" +
    ".rtchk{display:flex;gap:5px;align-items:center;font-size:12px;color:var(--muted)}ul.rtfound,ul.rtsaved{list-style:none;margin:4px 0;padding:0}ul.rtfound li,ul.rtsaved li{display:flex;gap:6px;align-items:center;padding:3px 0;border-top:1px solid var(--line-soft,var(--line));font-size:12.5px}ul.rtsaved li span{flex:1}" +
    "ol.rtwps{list-style:none;margin:6px 0;padding:0}ol.rtwps li{display:flex;gap:6px;align-items:flex-start;padding:5px 0;border-top:1px solid var(--line-soft,var(--line))}" +
    ".rtl{flex:none;width:22px;height:22px;border-radius:50%;background:#1c7ed6;color:#fff;font:700 11.5px/22px system-ui,sans-serif;text-align:center}.rtw{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}" +
    ".rtw input{font:inherit;font-size:13px;padding:2px 4px;border:1px solid transparent;border-radius:3px;background:none;color:var(--ink)}.rtw input:focus,.rtw input:hover{border-color:var(--line)}.rtw code{font:11px 'IBM Plex Mono',monospace;color:var(--muted)}.rtw .obs{font-size:11px}" +
    ".rtwb{display:flex;gap:2px}.rtwb button{font:inherit;font-size:12px;border:1px solid var(--line);background:none;color:var(--ink);border-radius:3px;min-width:26px;min-height:26px;cursor:pointer}.rtwb button[disabled]{opacity:.35;cursor:default}" +
    ".rtkpi{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:4px 0}.rtkpi.small{grid-template-columns:repeat(4,minmax(0,1fr))}.rtkpi div{background:var(--surface2,var(--surface));border-radius:4px;padding:5px 6px}" +
    ".rtkpi b{display:block;font:600 16px/1.2 'IBM Plex Mono',monospace}.rtkpi.small b{font-size:12.5px}.rtkpi span{font-size:11px;color:var(--muted)}.rtalts{display:flex;flex-direction:column;gap:4px;margin:6px 0}.rtalts button{text-align:left;font-weight:400}" +
    ".rttab{width:100%;border-collapse:collapse;font:11.5px 'IBM Plex Mono',monospace;margin:4px 0}.rttab th{text-align:left;font:600 10.5px system-ui,sans-serif;color:var(--muted)}.rttab td,.rttab th{padding:2px 3px;border-top:1px solid var(--line-soft,var(--line));vertical-align:top}" +
    ".rtbad{color:var(--bad,#C0392B)}.rtprof{display:block;width:100%;height:auto;touch-action:none}.rtprof .fill{fill:var(--accent-soft,#d6e3ee)}.rtprof .ln{fill:none;stroke:var(--accent);stroke-width:1.6}.rtprof .ax{font:9px 'IBM Plex Mono',monospace;fill:var(--muted)}.rtprof .cur{stroke:var(--ink);stroke-width:1;stroke-dasharray:3 2}" +
    "ol.rthaz,ol.rtdir{list-style:none;margin:4px 0;padding:0}ol.rthaz li,ol.rtdir li{display:flex;gap:6px;align-items:flex-start;padding:4px 0;border-top:1px solid var(--line-soft,var(--line));font-size:12.5px;line-height:1.35}" +
    "ol.rthaz button,ol.rtdir button{flex:none;font:600 11px 'IBM Plex Mono',monospace;border:1px solid var(--line);background:none;color:var(--accent);border-radius:3px;padding:2px 5px;cursor:pointer;min-width:30px}" +
    ".rtsrc{font-size:11px}.linkish{font:inherit;background:none;border:0;color:var(--accent);text-decoration:underline;padding:0;cursor:pointer}.rtsw{display:inline-block;width:18px;height:4px;border-radius:2px;margin-right:6px;vertical-align:middle}" +
    ".rtv{background:none;border:0}.rtv span{display:block;width:22px;height:22px;border-radius:50%;background:#1c7ed6;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.45);color:#fff;font:700 11.5px/22px system-ui,sans-serif;text-align:center;cursor:grab}" +
    ".rtv.s span{background:#2b8a3e}.rtv.e span{background:#c92a2a}" +
    ".rtpb{display:flex;gap:4px;margin-top:6px}.rtpb button{font:inherit;font-size:12px;border:1px solid var(--line);background:var(--surface);color:#c92a2a;border-radius:4px;padding:4px 10px;min-height:32px;cursor:pointer}" +
    "#rt-hgo{display:none}html.phone[data-view=route] #rt-hgo{display:block;flex:none;margin-left:8px;min-width:64px;height:40px;border-radius:20px;border:none;background:#1a73e8;color:#fff;font-weight:700;font-size:16px;letter-spacing:.02em;box-shadow:0 1px 4px rgba(0,0,0,.35)}" +
    ".rtbtns button.rtnavgo{background:#1a73e8;border-color:#1a73e8;color:#fff}" +
    ".rtbtns button.rtgo,.rtrow button.rtgo{background:var(--accent);color:var(--on-accent,#fff);border-color:var(--accent)}ul.rtgl{list-style:none;margin:6px 0;padding:0}" +
    "ul.rtgl li{display:grid;grid-template-columns:92px minmax(0,1fr) auto;gap:6px;align-items:start;padding:5px 0;border-top:1px solid var(--line-soft,var(--line));font-size:12.5px;line-height:1.35}" +
    "ul.rtgl li>b{font-size:11.5px;color:var(--muted);font-weight:600}ul.rtgl li button{font:inherit;font-size:11.5px;border:1px solid var(--line);background:none;color:var(--accent);border-radius:3px;padding:1px 6px;cursor:pointer}" +
    ".rtbrep{margin-top:8px;border-top:2px solid var(--line);padding-top:4px}.rtbrep .pkghead{display:flex;justify-content:space-between;align-items:center}.rtbrep .pkghead h2{font-size:13.5px;margin:4px 0}" +
    ".rtbrep .pkghead .x{font:inherit;font-size:18px;background:none;border:0;color:var(--muted);cursor:pointer}.rtrxk{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:4px;vertical-align:0}" +
    "#rt-print{display:none}@media print{html.rtprinting body>*:not(#rt-print){display:none!important}html.rtprinting #rt-print{display:block!important;font:10.5pt/1.35 system-ui,sans-serif;color:#000;background:#fff}" +
    "html.rtprinting #rt-print h1{font-size:15pt;margin:0 0 4px}html.rtprinting #rt-print h2{font-size:12pt;margin:12px 0 4px}html.rtprinting #rt-print table{border-collapse:collapse;width:100%}html.rtprinting #rt-print td,html.rtprinting #rt-print th{border-bottom:1px solid #ccc;padding:2px 6px 2px 0;text-align:left}" +
    "html.rtprinting #rt-print .rtkpi{display:flex;gap:18px}html.rtprinting #rt-print ol{padding-left:18px}html.rtprinting #rt-print li{display:list-item!important}}" +
    ".rtcp{background:none;border:0}.rtcp span{display:block;min-width:30px;padding:1px 4px;border-radius:3px;background:#212529;color:#fff;border:1.5px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.45);font:700 10.5px/14px 'IBM Plex Mono',monospace;text-align:center}" +
    ".rtevd{margin:6px 0;padding:6px 8px;border:1px solid var(--line);border-radius:4px;font-size:12.5px;line-height:1.45}.rtcps td:last-child{font-family:system-ui,sans-serif;font-size:11.5px}.rtcps tr.rtflag td{color:var(--bad,#C0392B)}.rtcps tr.rtflag td a{color:inherit}" +
    "@media (pointer:coarse){.rtsec input,.rtsec select{font-size:16px!important}}";
  D.head.appendChild(st);

  /* ---------- entry points ---------- */
  function show(ctx) {
    S.ctx = ctx; S.layer = null; S.srch = null; S.stok++;
    var fromUrl = fromLink();
    /* seed points [lat, lon, name?]: a fresh route, or (seedAppend, a saved point's "Route to") added after the waypoints kept */
    var note = "";
    if (ctx.seed && ctx.seed.length) {
      var sw = ctx.seed.map(function (p) { return { lat: p[0], lon: p[1], name: p[2] || "" }; });
      var nm = sw[0].name || "the point", full = ctx.seedAppend && S.wps.length >= MAX_WP;
      S.wps = cleanWps(ctx.seedAppend ? S.wps.concat(sw) : sw); keepCur();
      if (ctx.seedAppend) note = full ? "Up to " + MAX_WP + " waypoints; " + nm + " was not added." : S.wps.length > 1 ? "Route to " + nm + ": added as " + LET.charAt(S.wps.length - 1) + "." :
        nm + " is A, the only waypoint. Add a start (tap the map or a saved point), then press Reverse.";
    }
    skeleton(); modesUi(); wpsUi(); savedUi(); ptsUi(); ensureLayer(); drawWps();
    if (note) { msg(note); if (W.OSAP_ATAK && W.OSAP_ATAK.toast) W.OSAP_ATAK.toast(note); }
    if (!D.__rtPts) { D.__rtPts = true; D.addEventListener("osap:points", function () { if (isRoute()) ptsUi(); }); }
    /* a folder or route switched on or off in My places */
    if (!D.__rtPlc) { D.__rtPlc = true; D.addEventListener("osap:places", function () { if (isRoute()) { savedUi(); drawKept(); } }); }
    if (S.wps.length >= 2) planNow(); else afterRoute();
    /* opening the tab keeps the map where it was; zoom to the route only for a shared link or measured points handed over.
       A route kept from before stays drawn where it is; "Zoom to route" in its summary brings it into view. */
    if (fromUrl || (ctx.seed && ctx.seed.length)) setTimeout(fit, 0);
  }
  W.OSAP_ROUTETAB = { show: show, seed: function (pts) { if (S.ctx) { S.wps = cleanWps(pts.map(function (p) { return { lat: p[0], lon: p[1] }; })); changed(); fit(); } },
    route: function () { var r = S.routes[S.sel]; return r ? { coords: r.coords.slice(), xc: !!r.xc, road: !!r.road, water: (r.water || []).slice(), m: r.m, s: r.s } : null; },
    state: function () { return { token: S.token, wps: S.wps.slice(), mode: S.mode, routes: S.routes.length, sel: S.sel, err: S.err, busy: S.busy, haz: S.haz && S.haz.hits.length, elev: !!S.elev, wx: !!S.wx,
      speed: S.speed, acft: S.acft, m: S.routes[S.sel] ? S.routes[S.sel].m : null, s: S.routes[S.sel] ? S.routes[S.sel].s : null, legs: S.routes[S.sel] ? S.routes[S.sel].legs.map(function (l) { return l.s; }) : [] }; },
    hosts: HOST, preview: function () { preview(null); }, navigate: function () { navigate(null); },
    /* the evacuation engine for the evacuation planner (assets/osap-epe.js): evRun(to, start, o) -> { opts, nCand, notes };
       evShow(plan in the kept shape) opens one line here with its checkpoints */
    evRun: evRun, evShow: function (k) { if (S.ctx) evShow(k); }, evKinds: EV_KINDS, evR: EV_R,
    /* primary, alternate and contingency lines between two points, and what the app holds along a line (the medical plan) */
    alternates: alternates, hazards: apiHazards,
    /* Overpass with the four mirrors in turn (the evacuation corridor's air and sea nodes), and the landing zone candidates
       round a point as Nearest landing zone finds them: [{ k: "lz", i: { name, lat, lon, kind, note, src } }] */
    overpass: function (q, ms, sql) { return overpassAny(q, ms, sql); },
    /* the way round a lost point (a bridge, tunnel or ferry): Valhalla from a to b keeping off the points in o.avoid ([lat, lon]),
       { coords, m, s, src }; rejects when the router has no answer */
    detour: function (a, b, o) {
      o = o || {}; var mode = { car: 1, truck: 1, foot: 1, bike: 1 }[o.mode] ? o.mode : "car";
      var av = (o.avoid || []).filter(function (p) { return p && isFinite(+p[0]) && isFinite(+p[1]); }).slice(0, 50);
      return valhalla(evCost(mode), [{ lat: +a[0], lon: +a[1] }, { lat: +b[0], lon: +b[1] }], { alternates: 0, exclude_locations: av.map(function (p) { return { lat: +p[0], lon: G.wrap(+p[1]) }; }) })
        .then(function (rs) { var r = rs[0]; return { coords: r.coords.map(function (p) { return [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6]; }), m: Math.round(r.m), s: Math.round(r.s), src: (r.src && r.src.name) || "" }; });
    }, lzNear: function (p, notes, say) { return evLz(p, notes || [], say || function () {}); },
    /* the incidents the evacuation weighting counts within 2 km of any line ([lat, lon] points): { score, hits } as evRun gives */
    exposure: function (coords, days) { var r = apiLine(coords); if (r.coords.length < 2) return { score: 0, hits: [] }; var c = r.coords; return withWps([{ lat: c[0][0], lon: c[0][1] }, { lat: c[c.length - 1][0], lon: c[c.length - 1][1] }], function () { return evExposure(r, evHaz(+days || 30)); }); },
    /* the chosen route's line as [lat, lon] points (the Comms tab checks phone coverage along it), or null */
    line: function () { var r = S.routes[S.sel]; return r && r.coords && r.coords.length > 1 ? r.coords.map(function (c) { return c.lat != null ? [c.lat, c.lng] : [c[0], c[1]]; }) : null; } };
  /* the route as one item for the list beside the map (index.html rvSofItems): its name, length and time, and each waypoint
     with its NATO kind, so the line and its waypoints are listed together, by name */
  W.OSAP_ROUTETAB.summary = function () {
    if (!S.ctx || !S.wps.length) return null;
    var r = S.routes[S.sel], n = S.wps.length;
    return { name: routeName(), dist: r ? dist(r.m) : "", time: r ? dur(r.total != null ? r.total : r.s) : "", road: !!(r && r.road),
      stops: S.wps.map(function (w, i) { return { i: i, name: wpName(i), kind: i === 0 ? "Start point" : i === n - 1 ? "Release point" : "Waypoint", lat: w.lat, lon: w.lon }; }) };
  };
  if (W.OSAP_ROUTE_WAIT && D.documentElement.getAttribute("data-view") === "route") W.OSAP_ROUTE_WAIT();
}
  /* when the page opens straight on this tab, this file can arrive before assets/osap-geo.js has run */
  (function boot(n) { if (window.OSAP_GEO) main(); else if (n < 400) setTimeout(function () { boot(n + 1); }, 50); })(0);
})();
