/* AXIOM OSAP · Weather: an operational weather brief for the open country or the drawn area, and weather map layers.
   Self-contained. It reads the map (window.__asapMap), the open country (window.TSAP.country), the drawn area (localStorage
   asap-area-<cc>) and the snapshots the page already holds (ASAP_WXF, ASAP_WARN, ASAP_STORMS, ASAP_GDACS, OSAP_XC). Model forecasts
   are fetched in the browser from Open-Meteo; map layers are tiles drawn by their publishers.
   Everything here is model output, satellite estimate or an agency's statement. Nothing is added to the record list, and nothing
   here is an analyst judgement. The impact colours use generic planning thresholds, shown on the brief, not any service's doctrine. */
(function () {
  "use strict";
  var W = window, map, L;

  /* ---------- small helpers ---------- */
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function cc() { return (W.TSAP && W.TSAP.country) || (location.hash.replace(/^#/, "").split("/")[0]) || "th"; }
  function r0(x) { return x == null || !isFinite(x) ? null : Math.round(x); }
  function hav(a, b, c, d) {
    var R = 6371, p = Math.PI / 180, x = Math.sin((c - a) * p / 2), y = Math.sin((d - b) * p / 2);
    return 2 * R * Math.asin(Math.sqrt(x * x + Math.cos(a * p) * Math.cos(c * p) * y * y));
  }
  function mgrs(lat, lon) { try { return W.MGRS_OF ? W.MGRS_OF(lat, lon, 3) : ""; } catch (e) { return ""; } }
  function ll(lat, lon) { return Math.abs(lat).toFixed(2) + (lat < 0 ? "S " : "N ") + Math.abs(lon).toFixed(2) + (lon < 0 ? "W" : "E"); }
  function zt(ms, tz, date) { return W.OSAP_TIME ? W.OSAP_TIME.dualT(ms, { tz: tz, date: !!date }) : new Date(ms).toISOString().slice(11, 16) + "Z"; }
  function zOnly(ms) { var d = new Date(ms); return ("0" + d.getUTCHours()).slice(-2) + ("0" + d.getUTCMinutes()).slice(-2) + "Z"; }
  function dayLbl(ms, tz) { try { return new Date(ms).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: tz }); } catch (e) { return new Date(ms).toISOString().slice(5, 10); } }
  var FETCH_MS = 25000;
  function getJSON(url) {
    var ctl = W.AbortController ? new AbortController() : null, t = setTimeout(function () { if (ctl) ctl.abort(); }, FETCH_MS);
    return fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) {
      clearTimeout(t);
      if (!r.ok) return r.text().then(function (x) { var m = /"reason"\s*:\s*"([^"]+)"/.exec(x); throw new Error("HTTP " + r.status + (m ? ": " + m[1] : "")); });
      return r.json();
    }, function (e) { clearTimeout(t); throw new Error(e && e.name === "AbortError" ? "no answer in " + FETCH_MS / 1000 + " s" : "network error"); });
  }

  /* ---------- the region: drawn area, else the open country ---------- */
  var C28 = { th: ["Thailand", "THA", [[5.5, 97.2], [20.6, 105.8]]], vn: ["Vietnam", "VNM", [[8.3, 101.8], [23.6, 109.7]]], kh: ["Cambodia", "KHM", [[10.1, 102.0], [15.0, 107.9]]],
    la: ["Laos", "LAO", [[13.6, 99.8], [22.8, 108.0]]], mm: ["Myanmar", "MMR", [[9.6, 91.9], [28.8, 101.4]]], ph: ["Philippines", "PHL", [[4.4, 116.8], [21.2, 127.0]]],
    my: ["Malaysia", "MYS", [[0.6, 99.3], [7.7, 119.6]]], sg: ["Singapore", "SGP", [[1.1, 103.5], [1.6, 104.2]]], id: ["Indonesia", "IDN", [[-11.2, 94.9], [6.2, 141.3]]],
    bn: ["Brunei", "BRN", [[3.9, 113.9], [5.2, 115.5]]], tl: ["Timor-Leste", "TLS", [[-9.8, 123.7], [-7.8, 127.6]]], cn: ["China", "CHN", [[17.9, 73.3], [53.9, 135.1]]],
    tw: ["Taiwan", "TWN", [[21.8, 118.1], [25.4, 122.1]]], kp: ["North Korea", "PRK", [[37.6, 124.2], [43.1, 130.8]]], kr: ["South Korea", "KOR", [[33.0, 125.0], [38.7, 130.0]]],
    jp: ["Japan", "JPN", [[30.5, 128.5], [45.8, 146.1]]], oki: ["Okinawa", "JPN", [[24.0, 122.9], [27.9, 128.4]], null], mn: ["Mongolia", "MNG", [[41.5, 87.7], [52.2, 119.9]]],
    au: ["Australia", "AUS", [[-44.0, 112.6], [-9.8, 154.0]]], nz: ["New Zealand", "NZL", [[-47.5, 166.0], [-34.0, 178.8]]], pg: ["Papua New Guinea", "PNG", [[-11.9, 140.6], [-1.1, 156.3]]],
    "in": ["India", "IND", [[6.5, 68.0], [35.7, 97.5]]], pk: ["Pakistan", "PAK", [[23.6, 60.8], [37.1, 77.9]]], np: ["Nepal", "NPL", [[26.3, 80.0], [30.5, 88.3]]],
    bt: ["Bhutan", "BTN", [[26.7, 88.7], [28.4, 92.2]]], bd: ["Bangladesh", "BGD", [[20.6, 88.0], [26.7, 92.7]]], lk: ["Sri Lanka", "LKA", [[5.8, 79.5], [9.9, 82.0]]],
    mv: ["Maldives", "MDV", [[-0.8, 72.5], [7.2, 73.8]]] };
  function country(c) {
    var x = C28[c];
    if (x) return { name: x[0], a3: x[1], bounds: x[2], ne: x.length > 3 ? x[3] : x[0] };
    var w = (W.ASAP_WORLD || []).filter(function (e) { return e.id === c; })[0];
    return w ? { name: w.name, a3: w.a3, bounds: w.bounds, ne: w.ne } : { name: c.toUpperCase(), a3: "", bounds: null, ne: null };
  }
  function inRing(lat, lon, ring) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function outline(ne) {
    if (!ne) return null;
    var fs = ((W.COUNTRY_BASE || {}).features || []).concat((W.WORLD_BASE || {}).features || []);
    var f = fs.filter(function (x) { return x.properties && x.properties.n === ne && x.geometry; })[0];
    if (!f) return null;
    return f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  }
  function inPolys(lat, lon, P) {
    return P.some(function (p) { return inRing(lat, lon, p[0]) && !p.slice(1).some(function (h) { return inRing(lat, lon, h); }); });
  }
  /* the analyst's choice of place for the brief, per country (localStorage osap-wx-place-<cc>):
     {k:"country"} | {k:"area"} | {k:"reg", n, t, la, lo, b:[s,w,n,e], r:[rings]} | {k:"spot", lat, lon, name, km}.
     ak records the drawn area at the time of the choice, so drawing a new area switches the brief to it. */
  function areaKey(a) { return Array.isArray(a) && a.length >= 3 ? a.map(function (p) { return p.join(","); }).join(";") : ""; }
  function place(c, area) {
    var pl = lsGet("osap-wx-place-" + c), ak = areaKey(area);
    if (pl && pl.k === "area" && !ak) pl = null;
    if (pl && ak && pl.ak !== ak) pl = null;
    return pl || { k: ak ? "area" : "country" };
  }
  function setPlace(pl) { var c = cc(); pl.ak = areaKey(lsGet("asap-area-" + c)); lsSet("osap-wx-place-" + c, pl); }
  function region() {
    var c = cc(), k = country(c), area = lsGet("asap-area-" + c), R = { cc: c, country: k }, pl = place(c, area);
    if (pl.k === "area") {
      var ring = area.map(function (p) { return [p[1], p[0]]; });
      var la = area.map(function (p) { return p[0]; }), lo = area.map(function (p) { return p[1]; });
      R.kind = "area"; R.name = "Drawn area, " + k.name; R.bbox = [[Math.min.apply(0, la), Math.min.apply(0, lo)], [Math.max.apply(0, la), Math.max.apply(0, lo)]];
      R.test = function (lat, lon) { return inRing(lat, lon, ring); };
      R.key = c + ":" + areaKey(area);
    } else if (pl.k === "reg" && pl.b && pl.r) {
      var rb = [[pl.b[0], pl.b[1]], [pl.b[2], pl.b[3]]], RP = pl.r.map(function (x) { return [x]; });
      R.kind = "region"; R.pname = pl.n; R.name = pl.n + " (" + pl.t + "), " + k.name; R.bbox = rb; R.poly = RP; R.label = { lat: pl.la, lon: pl.lo };
      R.test = function (lat, lon) {
        if (lat < rb[0][0] || lat > rb[1][0] || lon < rb[0][1] || lon > rb[1][1]) return false;
        return inPolys(lat, lon, RP);
      };
      R.key = c + ":reg:" + pl.n;
    } else if (pl.k === "spot" && isFinite(pl.lat) && isFinite(pl.lon)) {
      var km = pl.km || 25, dy = km / 111, dx = km / (111 * Math.max(0.1, Math.cos(pl.lat * Math.PI / 180)));
      R.kind = "spot"; R.center = { lat: pl.lat, lon: pl.lon, name: pl.name || ll(pl.lat, pl.lon) }; R.km = km;
      R.name = R.center.name + ", " + km + " km around"; R.bbox = [[pl.lat - dy, pl.lon - dx], [pl.lat + dy, pl.lon + dx]];
      R.test = function (lat, lon) { return hav(lat, lon, pl.lat, pl.lon) <= km; };
      R.key = c + ":pt:" + pl.lat.toFixed(3) + "," + pl.lon.toFixed(3);
    } else {
      var b = k.bounds || (map ? [[map.getBounds().getSouth(), map.getBounds().getWest()], [map.getBounds().getNorth(), map.getBounds().getEast()]] : [[-10, -10], [10, 10]]);
      var P = outline(k.ne);
      R.kind = "country"; R.name = k.name; R.bbox = b; R.poly = P;
      R.test = function (lat, lon) {
        if (lat < b[0][0] || lat > b[1][0] || lon < b[0][1] || lon > b[1][1]) return false;
        return P ? inPolys(lat, lon, P) : true;
      };
      R.key = c;
    }
    return R;
  }
  /* provinces/states of a country (assets/regions/<ISO3>.json, from Natural Earth admin-1), loaded once when the Weather section shows */
  var REG = {}, regLoading = {};
  function regsFor(c) {
    var k = country(c), a3 = k.a3, list = a3 && REG[a3];
    if (!list) return null;
    if (c === "oki") list = list.filter(function (r) { return /okinawa/i.test(r[0]); });
    return list;
  }
  var regWait = {};
  function loadRegs(c, cb) {
    var a3 = country(c).a3;
    if (!a3 || REG[a3]) return;
    if (cb) (regWait[a3] = regWait[a3] || []).push(cb);
    if (regLoading[a3]) return;
    regLoading[a3] = 1;
    fetch("assets/regions/" + a3 + ".json").then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) { REG[a3] = j.r || []; }, function () { REG[a3] = []; })
      .then(function () { regLoading[a3] = 0; redraw(); (regWait[a3] || []).splice(0).forEach(function (f) { try { f(); } catch (e) {} }); });
  }
  /* reference point plus up to 8 spread points inside the region; up to 3 extra points at sea just off it, for sea state */
  function samplePoints(R) {
    var b = R.bbox, pts = [], wx = ((W.ASAP_WXF || {}).points || {})[R.cc] || [];
    function grid(n, pad) {
      var out = [], dl = (b[1][0] - b[0][0]) || 0.2, dn = (b[1][1] - b[0][1]) || 0.2;
      for (var i = 0; i < n; i++) for (var j = 0; j < n; j++)
        out.push({ lat: b[0][0] - dl * pad + (dl * (1 + 2 * pad)) * (i + 0.5) / n, lon: b[0][1] - dn * pad + (dn * (1 + 2 * pad)) * (j + 0.5) / n });
      return out;
    }
    var inside = grid(9, 0).filter(function (p) { return R.test(p.lat, p.lon); });
    function nearest(list, lat, lon) { var best = null, bd = 1e9; list.forEach(function (p) { var d = hav(lat, lon, p.lat, p.lon); if (d < bd) { bd = d; best = p; } }); return best; }
    var ref = null;
    if (R.kind === "area") {
      var la = 0, lo = 0, a = lsGet("asap-area-" + R.cc) || [];
      a.forEach(function (p) { la += p[0]; lo += p[1]; });
      ref = { lat: la / a.length, lon: lo / a.length };
      if (!R.test(ref.lat, ref.lon)) ref = nearest(inside, ref.lat, ref.lon) || { lat: a[0][0], lon: a[0][1] };
      ref = { lat: ref.lat, lon: ref.lon, name: "Center of the drawn area" };
    } else if (R.kind === "spot") {
      ref = { lat: R.center.lat, lon: R.center.lon, name: R.center.name };
    } else {
      var cap = wx.filter(function (p) { return R.test(p.lat, p.lon) || !R.poly; })[0];
      if (cap) ref = { lat: cap.lat, lon: cap.lon, name: cap.name };
      else if (R.label && R.test(R.label.lat, R.label.lon)) ref = { lat: R.label.lat, lon: R.label.lon, name: "Center of " + R.pname };
      else {
        var cy = (b[0][0] + b[1][0]) / 2, cx = (b[0][1] + b[1][1]) / 2, n = nearest(inside, cy, cx) || { lat: cy, lon: cx };
        ref = { lat: n.lat, lon: n.lon, name: "Center of " + (R.pname || R.name) };
      }
    }
    ref.ref = true; pts.push(ref);
    wx.forEach(function (p) {
      if (pts.length >= 4 || (Math.abs(p.lat - ref.lat) < 0.05 && Math.abs(p.lon - ref.lon) < 0.05)) return;
      if (R.test(p.lat, p.lon)) pts.push({ lat: p.lat, lon: p.lon, name: p.name });
    });
    /* spread the rest: repeatedly take the grid point farthest from those already chosen */
    var cand = inside.slice();
    while (pts.length < 9 && cand.length) {
      var bi = -1, bd = -1;
      cand.forEach(function (c, i) { var d = Math.min.apply(0, pts.map(function (p) { return hav(c.lat, c.lon, p.lat, p.lon); })); if (d > bd) { bd = d; bi = i; } });
      if (bd < 15) break;
      var g = cand.splice(bi, 1)[0]; pts.push({ lat: +g.lat.toFixed(3), lon: +g.lon.toFixed(3), name: "Grid " + ll(g.lat, g.lon) });
    }
    var sea = [];
    if (R.kind !== "area") {
      /* for a province or spot, only points that are also outside the country's land outline count as offshore */
      var CP = R.kind === "country" ? null : outline(R.country.ne);
      var off = grid(9, 0.08).filter(function (p) { return !R.test(p.lat, p.lon) && !(CP && inPolys(p.lat, p.lon, CP)); });
      off.forEach(function (p) { p.d = Math.min.apply(0, inside.concat(pts).map(function (q) { return hav(p.lat, p.lon, q.lat, q.lon); })); });
      off.sort(function (x, y) { return x.d - y.d; });
      off.slice(0, 12).forEach(function (p) {
        if (sea.length >= 3 || sea.some(function (s) { return hav(s.lat, s.lon, p.lat, p.lon) < 60; })) return;
        sea.push({ lat: +p.lat.toFixed(3), lon: +p.lon.toFixed(3), name: "Offshore " + ll(p.lat, p.lon), sea: true });
      });
    }
    return { pts: pts, sea: sea };
  }

  /* ---------- Open-Meteo requests ---------- */
  var LEV = [1000, 950, 900, 850, 800, 700, 600, 500];
  var HV = ["temperature_2m", "relative_humidity_2m", "dew_point_2m", "apparent_temperature", "precipitation", "rain", "showers", "snowfall", "weather_code",
    "cloud_cover", "cloud_cover_low", "cloud_cover_mid", "cloud_cover_high", "visibility", "wind_speed_10m", "wind_direction_10m", "wind_gusts_10m", "cape", "lifted_index",
    "freezing_level_height", "pressure_msl", "precipitation_probability", "uv_index", "wind_speed_850hPa", "wind_direction_850hPa", "wind_speed_700hPa", "wind_direction_700hPa", "wind_speed_500hPa",
    "wind_direction_500hPa", "wind_speed_300hPa", "wind_direction_300hPa"]
    .concat(LEV.map(function (l) { return "cloud_cover_" + l + "hPa"; })).concat(LEV.map(function (l) { return "geopotential_height_" + l + "hPa"; }));
  var MV = ["wave_height", "wave_direction", "wave_period", "swell_wave_height", "wind_wave_height", "sea_surface_temperature"];
  var OM = "https://api.open-meteo.com/v1/forecast", OMM = "https://marine-api.open-meteo.com/v1/marine", OMA = "https://air-quality-api.open-meteo.com/v1/air-quality";
  function coords(pts) { return "latitude=" + pts.map(function (p) { return p.lat.toFixed(3); }).join(",") + "&longitude=" + pts.map(function (p) { return p.lon.toFixed(3); }).join(","); }
  function asList(j) { return Array.isArray(j) ? j : [j]; }
  function series(j, vars) {
    var h = j.hourly || {}, out = { t: (h.time || []).map(function (s) { return s * 1000; }), v: {} };
    vars.forEach(function (k) { out.v[k] = h[k] || []; });
    return out;
  }
  var CACHE = {}, CACHE_MS = 15 * 60 * 1000;
  function loadRegion(R, days) {
    var key = R.key + "|" + days, c = CACHE[key];
    if (c && Date.now() - c.at < CACHE_MS) return Promise.resolve(c);
    var S = samplePoints(R), q = "&timeformat=unixtime&timezone=auto&wind_speed_unit=kn&past_days=1&forecast_days=" + days;
    var fc = getJSON(OM + "?" + coords(S.pts) + "&hourly=" + HV.join(",") + q);
    var all = S.pts.concat(S.sea);
    var mar = getJSON(OMM + "?" + coords(all) + "&hourly=" + MV.join(",") + "&timeformat=unixtime&timezone=GMT&past_days=1&forecast_days=" + days)
      .then(function (j) { return { ok: true, list: asList(j) }; }, function (e) { return { ok: false, err: e.message }; });
    var aq = getJSON(OMA + "?" + coords([S.pts[0]]) + "&hourly=us_aqi,pm2_5,dust,aerosol_optical_depth&timeformat=unixtime&timezone=GMT&forecast_days=" + Math.min(days, 5))
      .then(function (j) { return { ok: true, list: asList(j) }; }, function (e) { return { ok: false, err: e.message }; });
    return Promise.all([fc, mar, aq]).then(function (r) {
      var F = asList(r[0]);
      S.pts.forEach(function (p, i) { var j = F[i] || {}; p.h = series(j, HV); p.tz = j.timezone || "UTC"; p.elev = j.elevation || 0; p.off = j.utc_offset_seconds || 0; });
      if (r[1].ok) all.forEach(function (p, i) { var j = r[1].list[i]; p.m = j ? series(j, MV) : null; });
      var A = r[2].ok && r[2].list[0] ? series(r[2].list[0], ["us_aqi", "pm2_5", "dust", "aerosol_optical_depth"]) : null;
      var out = { at: Date.now(), R: R, pts: S.pts, sea: S.sea, aq: A, marErr: r[1].ok ? "" : r[1].err, aqErr: r[2].ok ? "" : r[2].err, tz: S.pts[0].tz };
      CACHE[key] = out;
      return out;
    });
  }

  /* ---------- derived values at one point and hour ---------- */
  var M2FT = 3.28084;
  function at(p, k, i) { var a = p.h && p.h.v[k]; return a && a[i] != null && isFinite(a[i]) ? a[i] : null; }
  /* ceiling: lowest model pressure level above ground whose cloud cover is 60% or more (about broken, 5/8); failing that, when low cloud
     is 60% or more, the lifted condensation level (125 m per degree of dew-point depression). An estimate, not an observed ceiling. */
  function ceilingFt(p, i) {
    var elev = p.elev || 0, best = null;
    LEV.forEach(function (l) {
      var cc = at(p, "cloud_cover_" + l + "hPa", i), z = at(p, "geopotential_height_" + l + "hPa", i);
      if (cc == null || z == null) return;
      var agl = z - elev;
      if (agl < 0 || cc < 60) return;
      if (best == null || agl < best) best = agl;
    });
    var low = at(p, "cloud_cover_low", i), t = at(p, "temperature_2m", i), td = at(p, "dew_point_2m", i), code = at(p, "weather_code", i);
    if ((code === 45 || code === 48) && t != null && td != null) best = Math.min(best == null ? 1e9 : best, Math.max(30, 125 * (t - td)));
    else if (best == null && low != null && low >= 60 && t != null && td != null) best = Math.max(60, 125 * (t - td));
    return best == null ? null : best * M2FT;
  }
  /* temperatures are shown in both units, as "31°C / 88°F" */
  function cToF(c) { return c * 9 / 5 + 32; }
  function degCF(c) { return c == null || isNaN(c) ? "–" : Math.round(c) + "°C / " + Math.round(cToF(c)) + "°F"; }
  function pairCF(c) { return c == null || isNaN(c) ? "–" : Math.round(c) + "/" + Math.round(cToF(c)); }
  /* a low/high pair in both units: "24/33°C · 75/91°F" (one number when they round the same) */
  function mmCF(a, b) {
    if (a == null || b == null) return "–";
    var c1 = Math.round(a), c2 = Math.round(b), f1 = Math.round(cToF(a)), f2 = Math.round(cToF(b));
    return (c1 === c2 ? c2 : c1 + "/" + c2) + "°C · " + (f1 === f2 ? f2 : f1 + "/" + f2) + "°F";
  }
  function rangeCF(a, b) { return Math.round(a) + " to " + Math.round(b) + "°C (" + Math.round(cToF(a)) + " to " + Math.round(cToF(b)) + "°F)"; }
  /* heat index (NOAA Rothfusz regression) and wind chill (Environment Canada / NWS 2001), both in °C */
  function heatIndex(t, rh) {
    if (t == null || rh == null || t < 26.7) return null;
    var f = t * 9 / 5 + 32, hi = -42.379 + 2.04901523 * f + 10.14333127 * rh - 0.22475541 * f * rh - 6.83783e-3 * f * f - 5.481717e-2 * rh * rh +
      1.22874e-3 * f * f * rh + 8.5282e-4 * f * rh * rh - 1.99e-6 * f * f * rh * rh;
    return (hi - 32) * 5 / 9;
  }
  function windChill(t, kt) {
    if (t == null || kt == null || t > 10) return null;
    var v = kt * 1.852; if (v <= 4.8) return null;
    return 13.12 + 0.6215 * t - 11.37 * Math.pow(v, 0.16) + 0.3965 * t * Math.pow(v, 0.16);
  }
  var WMO = { 0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Freezing fog", 51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle",
    56: "Freezing drizzle", 57: "Freezing drizzle", 61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain", 71: "Light snow", 73: "Snow",
    75: "Heavy snow", 77: "Snow grains", 80: "Light showers", 81: "Showers", 82: "Violent showers", 85: "Snow showers", 86: "Heavy snow showers", 95: "Thunderstorms",
    96: "Thunderstorms with hail", 99: "Thunderstorms with heavy hail" };
  var WMOA = { 45: "FG", 48: "FZFG", 51: "-DZ", 53: "DZ", 55: "+DZ", 56: "FZDZ", 57: "FZDZ", 61: "-RA", 63: "RA", 65: "+RA", 66: "FZRA", 67: "FZRA", 71: "-SN", 73: "SN",
    75: "+SN", 77: "SG", 80: "-SHRA", 81: "SHRA", 82: "+SHRA", 85: "SHSN", 86: "+SHSN", 95: "TS", 96: "TSGR", 99: "+TSGR" };
  /* which weather matters most, for picking the one to show for a block */
  function wxRank(c) {
    if (c == null) return -1;
    if (c >= 95) return 100 + c; if (c === 56 || c === 57 || c === 66 || c === 67 || c === 48) return 90; if (c >= 71 && c <= 77 || c === 85 || c === 86) return 80 + c % 10;
    if (c === 65 || c === 82) return 75; if (c === 63 || c === 81) return 70; if (c === 61 || c === 80) return 65; if (c >= 51 && c <= 55) return 60; if (c === 45) return 55; return c;
  }
  function tsState(p, i) {
    var c = at(p, "weather_code", i), cape = at(p, "cape", i), li = at(p, "lifted_index", i), pr = at(p, "precipitation", i);
    if (c != null && c >= 95) return 2;
    if (cape != null && cape >= 1000 && (li == null || li <= -2) && pr != null && pr > 0.1) return 1;
    return 0;
  }
  function vecMean(dirs, spd) {
    var x = 0, y = 0, n = 0;
    dirs.forEach(function (d, k) { if (d == null || spd[k] == null) return; var r = d * Math.PI / 180; x += Math.sin(r) * spd[k]; y += Math.cos(r) * spd[k]; n++; });
    if (!n || (Math.abs(x) < 1e-6 && Math.abs(y) < 1e-6)) return null;
    return (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;
  }
  function dir3(d) { return d == null ? "VRB" : ("00" + (Math.round(d / 10) * 10 % 360 || 360)).slice(-3); }
  function compass(d) { return d == null ? "" : ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"][Math.round(d / 22.5) % 16]; }
  /* Douglas sea scale from significant wave height */
  function douglas(h) {
    if (h == null) return null;
    var t = [[0, 0, "Calm (glassy)"], [0.1, 1, "Calm (rippled)"], [0.5, 2, "Smooth"], [1.25, 3, "Slight"], [2.5, 4, "Moderate"], [4, 5, "Rough"], [6, 6, "Very rough"],
      [9, 7, "High"], [14, 8, "Very high"], [1e9, 9, "Phenomenal"]];
    for (var i = 0; i < t.length; i++) if (h <= t[i][0]) return { n: t[i][1], name: t[i][2] };
    return { n: 9, name: "Phenomenal" };
  }

  /* ---------- time blocks for a period ---------- */
  var PERIODS = { now: { name: "Now", hrs: 6, step: 1, days: 2 }, h24: { name: "24 h", hrs: 24, step: 3, days: 2 }, h72: { name: "72 h", hrs: 72, step: 6, days: 4 },
    d7: { name: "7 days", hrs: 168, step: 24, days: 8 } };
  function blocks(per, tz) {
    var P = PERIODS[per], now = Date.now(), h0 = Math.floor(now / 36e5) * 36e5, out = [];
    if (per === "d7") {
      /* local calendar days, the first one from now */
      var start = h0;
      for (var d = 0; d < 7; d++) {
        var t1 = nextLocalMidnight(start, tz);
        out.push({ t0: start, t1: t1, lbl: dayLbl(start + 36e5, tz) });
        start = t1;
      }
      return out;
    }
    for (var i = 0; i < P.hrs / P.step; i++) out.push({ t0: h0 + i * P.step * 36e5, t1: h0 + (i + 1) * P.step * 36e5 });
    return out;
  }
  function nextLocalMidnight(ms, tz) {
    var p = {};
    try { new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", hour: "numeric", minute: "numeric" }).formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; }); }
    catch (e) { p = { hour: new Date(ms).getUTCHours(), minute: new Date(ms).getUTCMinutes() }; }
    var left = ((24 - (+p.hour % 24)) * 60 - (+p.minute)) * 6e4;
    return Math.floor((ms + left) / 6e4) * 6e4;
  }

  /* ---------- aggregate a point over a block ---------- */
  function agg(p, b) {
    if (!p.h || !p.h.t.length) return null;
    var idx = [], t = p.h.t;
    for (var i = 0; i < t.length; i++) if (t[i] >= b.t0 && t[i] < b.t1) idx.push(i);
    if (!idx.length) return null;
    var o = { ceil: null, vis: null, cloud: null, code: null, pr: 0, sn: 0, wind: null, gust: null, tmin: null, tmax: null, hi: null, wc: null, ts: 0, cape: null, fzl: null, n: idx.length, tsH: 0, cs: [], vs: [] };
    var dirs = [], spd = [];
    function mn(k, v) { if (v != null && (o[k] == null || v < o[k])) o[k] = v; }
    function mx(k, v) { if (v != null && (o[k] == null || v > o[k])) o[k] = v; }
    idx.forEach(function (i) {
      var c = ceilingFt(p, i); if (c != null) { mn("ceil", c); o.cs.push(c); }
      var vv = at(p, "visibility", i); mn("vis", vv); if (vv != null) o.vs.push(vv); mx("cloud", at(p, "cloud_cover", i));
      var code = at(p, "weather_code", i); if (wxRank(code) > wxRank(o.code)) o.code = code;
      o.pr += at(p, "precipitation", i) || 0; o.sn += at(p, "snowfall", i) || 0;
      mx("wind", at(p, "wind_speed_10m", i)); mx("gust", at(p, "wind_gusts_10m", i));
      dirs.push(at(p, "wind_direction_10m", i)); spd.push(at(p, "wind_speed_10m", i));
      var T = at(p, "temperature_2m", i); mn("tmin", T); mx("tmax", T);
      mx("hi", heatIndex(T, at(p, "relative_humidity_2m", i))); mn("wc", windChill(T, at(p, "wind_speed_10m", i)));
      var tsi = tsState(p, i); o.ts = Math.max(o.ts, tsi); if (tsi === 2) o.tsH++; mx("cape", at(p, "cape", i)); mn("fzl", at(p, "freezing_level_height", i));
    });
    o.dir = vecMean(dirs, spd);
    /* for impacts, a low ceiling or visibility counts only when it lasts 2 hours or more: the second-lowest hour */
    function second(a) { a.sort(function (x, y) { return x - y; }); return a.length >= 2 ? a[1] : null; }
    o.ceil2 = second(o.cs); o.vis2 = second(o.vs); delete o.cs; delete o.vs;
    /* upper winds at the middle hour of the block */
    var mid = idx[Math.floor(idx.length / 2)];
    o.up = [850, 700, 500, 300].map(function (l) { return { l: l, d: at(p, "wind_direction_" + l + "hPa", mid), s: at(p, "wind_speed_" + l + "hPa", mid) }; });
    /* rain in the 24 h to the end of the block, for going soft underfoot */
    var tr = 0;
    for (var j = 0; j < t.length; j++) if (t[j] >= b.t1 - 864e5 && t[j] < b.t1) tr += at(p, "precipitation", j) || 0;
    o.pr24 = tr;
    return o;
  }
  function aggSea(p, b) {
    if (!p.m || !p.m.t.length) return null;
    var o = { wave: null, per: null, swell: null, sst: null, dir: null }, t = p.m.t, any = false;
    for (var i = 0; i < t.length; i++) {
      if (t[i] < b.t0 || t[i] >= b.t1) continue;
      var w = p.m.v.wave_height[i];
      if (w != null && (o.wave == null || w > o.wave)) { o.wave = w; o.per = p.m.v.wave_period[i]; o.dir = p.m.v.wave_direction[i]; any = true; }
      var s = p.m.v.swell_wave_height[i]; if (s != null && (o.swell == null || s > o.swell)) o.swell = s;
      var sst = p.m.v.sea_surface_temperature[i]; if (sst != null) o.sst = sst;
    }
    return any ? o : null;
  }
  /* worst case across the region for one block */
  function worst(list) {
    var o = { ceil: null, vis: null, gust: null, wind: null, pr: null, sn: null, pr24: null, tmin: null, tmax: null, hi: null, wc: null, ts: 0, code: null, cloud: null, wave: null, where: {} };
    list.forEach(function (x) {
      var a = x.a; if (!a) return;
      function mn(k, v) { if (v != null && (o[k] == null || v < o[k])) { o[k] = v; o.where[k] = x.p.name; } }
      function mx(k, v) { if (v != null && (o[k] == null || v > o[k])) { o[k] = v; o.where[k] = x.p.name; } }
      mn("ceil", a.ceil); mn("vis", a.vis); mx("gust", a.gust); mx("wind", a.wind); mx("pr", a.pr); mx("sn", a.sn); mx("pr24", a.pr24); mn("tmin", a.tmin); mx("tmax", a.tmax);
      mx("hi", a.hi); mn("wc", a.wc); mx("cloud", a.cloud);
      if (a.ts > o.ts) { o.ts = a.ts; o.where.ts = x.p.name; }
      if (wxRank(a.code) > wxRank(o.code)) { o.code = a.code; o.where.code = x.p.name; }
    });
    return o;
  }

  /* ---------- impacts: generic planning thresholds (illustrative, not doctrine) ---------- */
  /* Each row lists its red and amber limits as numbers; the colour, the reason shown on a cell and the legend text all come from the
     same numbers. Keys: ceil and vis are "below", wc is "at or below", the rest are "at or above"; ts is thunderstorms (forecast in
     red, possible in amber); frz is freezing precipitation or icing. Sizes follow common classes (US DoD drone groups 1 to 5). */
  var LIM_ORDER = ["ts", "frz", "ceil", "vis", "wind", "gust", "prh", "pr24", "sn", "wave", "hi", "wc", "tmax"];
  var THR = [
    /* fixed-wing: light aircraft fly VFR, so FAA VFR (1,000 ft, 3 sm) and marginal VFR (3,000 ft, 5 sm) limits (14 CFR 91.155,
       FAA flight categories); transports and jets fly IFR, so a precision approach minimum (200 ft, 800 m; 550 m for CAT I jets)
       and the IFR line (1,000 ft, 3 sm). Rotary-wing: Army day VFR minimum of 500 ft and 1 sm (AR 95-1) and 1,000 ft, 3 sm.
       Drone wind and rain limits are typical maker figures by size. Gust limits are generic. */
    ["fwl", "Air", "Fixed-wing, light (VFR, single or twin prop)", "FW light", { ceil: 1000, vis: 4800, gust: 25, ts: 1, frz: 1 }, { ceil: 3000, vis: 8000, gust: 15, ts: 1 }],
    ["fwm", "Air", "Fixed-wing, medium transport (IFR, C-130 class)", "FW medium", { ceil: 200, vis: 800, gust: 35, ts: 1 }, { ceil: 1000, vis: 4800, gust: 25, ts: 1, frz: 1 }],
    ["fwh", "Air", "Fixed-wing, large or heavy jet (IFR)", "FW heavy", { ceil: 200, vis: 550, gust: 40, ts: 1 }, { ceil: 1000, vis: 4800, gust: 30, ts: 1, frz: 1 }],
    ["rwl", "Air", "Rotary-wing, light (under about 5 t)", "RW light", { ceil: 500, vis: 1600, gust: 30, ts: 1, frz: 1 }, { ceil: 1000, vis: 4800, gust: 20, ts: 1, tmax: 35 }],
    ["rwm", "Air", "Rotary-wing, medium (Black Hawk class)", "RW medium", { ceil: 500, vis: 1600, gust: 35, ts: 1, frz: 1 }, { ceil: 1000, vis: 4800, gust: 25, ts: 1, tmax: 35 }],
    ["rwh", "Air", "Rotary-wing, heavy lift (Chinook class)", "RW heavy", { ceil: 500, vis: 1600, gust: 40, ts: 1, frz: 1 }, { ceil: 1000, vis: 4800, gust: 30, ts: 1, tmax: 35 }],
    ["uas1", "Air", "Drones, small (Group 1–2, quadcopters, hand-launched)", "Drone small", { wind: 20, gust: 25, prh: 1, ts: 1 }, { wind: 12, gust: 18, prh: 0.2, vis: 1600, ts: 1 }],
    ["uas3", "Air", "Drones, medium (Group 3, ScanEagle or Shadow class)", "Drone medium", { wind: 25, gust: 30, prh: 4, ts: 1, frz: 1 }, { wind: 18, gust: 22, prh: 1, vis: 3000, ts: 1 }],
    ["uas4", "Air", "Drones, large (Group 4–5, MQ-9 class)", "Drone large", { gust: 35, ts: 1, frz: 1 }, { gust: 25, ceil: 500, vis: 1600, ts: 1 }],
    ["isr", "Air", "Air observation (EO sensors)", "Air ISR", { ceil: 500, vis: 1000 }, { ceil: 1500, vis: 5000 }],
    /* airborne (parachute) operations: the surface-wind limits match the DZSO sheet's load profiles (assets/osap-dzso.js: 13 kt static line, the
       training limit commonly applied under TC 3-21.220; 18 kt ram-air free fall, a placeholder); "14 kt or more" is "over 13 kt". Static line
       needs the cloud base above the usual 1,250 ft drop height and the DZ in sight; free fall needs the DZ in sight from altitude. Amber is
       within about 3 kt of the limit, light rain or a lower cloud base. Generic figures: the unit's SOP and the DZSO decide. */
    ["asl", "Airborne", "Parachute, static line (personnel)", "Static line", { wind: 14, gust: 14, ceil: 1250, vis: 1600, prh: 4, ts: 1, frz: 1 }, { wind: 10, gust: 11, ceil: 2000, vis: 4800, prh: 1, ts: 1 }],
    ["amf", "Airborne", "Parachute, military free fall (ram-air)", "Free fall", { wind: 19, gust: 19, vis: 1600, prh: 4, ts: 1, frz: 1 }, { wind: 15, gust: 16, ceil: 3000, vis: 4800, prh: 1, ts: 1 }],
    ["gwl", "Ground", "Wheeled, light (4x4s, light trucks), off-road", "Wheeled light", { pr24: 40, sn: 15 }, { pr24: 20, sn: 5, vis: 200 }],
    ["gwh", "Ground", "Wheeled, heavy (MRAPs, heavy trucks), off-road", "Wheeled heavy", { pr24: 30, sn: 20 }, { pr24: 15, sn: 10, gust: 45, vis: 200 }],
    ["trk", "Ground", "Tracked (tanks, armored carriers), off-road", "Tracked", { pr24: 75, sn: 40 }, { pr24: 40, sn: 20, vis: 200 }],
    ["per", "Ground", "Dismounted troops (heat, cold)", "Dismounted", { hi: 41, wc: -28 }, { hi: 32, wc: -10, ts: 1 }],
    ["obs", "Ground", "Ground observation", "Ground obs", { vis: 500 }, { vis: 2000, ts: 1 }],
    ["sb", "Maritime", "Small boats and RHIBs", "Small boats", { wave: 2, wind: 28 }, { wave: 1, wind: 20, ts: 1 }],
    ["pc", "Maritime", "Patrol craft (about 20 to 60 m)", "Patrol craft", { wave: 3.5, wind: 40 }, { wave: 2, wind: 28, ts: 1 }],
    ["sh", "Maritime", "Ships (frigates, landing ships, cargo)", "Ships", { wave: 5, wind: 48 }, { wave: 3, wind: 34 }]
  ].map(function (r) {
    var t = { id: r[0], grp: r[1], name: r[2], short: r[3], sea: r[1] === "Maritime" };
    t.red = limText(r[4], true); t.amber = limText(r[5], false);
    var cR = limConds(r[4], true), cA = limConds(r[5], false);
    t.f = function (w) {
      if (t.sea && w.wave == null) return [-1, "no sea in the region"];
      if (limHit(w, r[4], true)) return [2, why(w, cR)];
      if (limHit(w, r[5], false)) return [1, why(w, cA)];
      return [0, ""];
    };
    return t;
  });
  function limOp(k) { return k === "ceil" || k === "vis" ? "<" : k === "wc" ? "<=" : ">="; }
  function limConds(L, red) {
    return LIM_ORDER.filter(function (k) { return L[k] != null; }).map(function (k) {
      return k === "ts" ? (red ? "ts" : "ts1") : k === "frz" ? "frz" : k + limOp(k) + L[k];
    });
  }
  function limHit(w, L, red) {
    return LIM_ORDER.some(function (k) {
      var x = L[k]; if (x == null) return false;
      if (k === "ts") return red ? w.ts === 2 : !!w.ts;
      if (k === "frz") return frz(w.code);
      var op = limOp(k); return op === "<" ? lt(w[k], x) : op === "<=" ? le(w[k], x) : ge(w[k], x);
    });
  }
  function limText(L, red) {
    var n = function (v) { return v.toLocaleString("en-GB"); }, T = {
      ts: function () { return red ? "thunderstorms for 2 hours or more" : "thunderstorms for 1 hour or possible"; }, frz: function () { return "freezing precipitation or icing"; },
      ceil: function (v) { return "ceiling below " + n(v) + " ft"; }, vis: function (v) { return "visibility below " + n(v) + " m"; },
      wind: function (v) { return "wind " + v + " kt or more"; }, gust: function (v) { return "gusts " + v + " kt or more"; },
      prh: function (v) { return "rain " + v + " mm/h or more"; }, pr24: function (v) { return v + " mm or more of rain in 24 h"; },
      sn: function (v) { return v + " cm or more of snow"; }, wave: function (v) { return "waves " + v + " m or more (sea state " + douglas(v).n + "+)"; },
      hi: function (v) { return "heat index " + degCF(v) + " or more"; }, wc: function (v) { return "wind chill " + degCF(v) + " or below"; },
      tmax: function (v) { return "temperature " + degCF(v) + " or more (less lift)"; }
    };
    var parts = LIM_ORDER.filter(function (k) { return L[k] != null; }).map(function (k) { return T[k](L[k]); });
    return parts.length > 1 ? parts.slice(0, -1).join(", ") + ", or " + parts[parts.length - 1] : parts[0] || "";
  }

  function lt(v, x) { return v != null && v < x; }
  function le(v, x) { return v != null && v <= x; }
  function ge(v, x) { return v != null && v >= x; }
  function frz(c) { return c === 56 || c === 57 || c === 66 || c === 67 || c === 48; }
  /* the reason text for a colour: the first condition in the list that holds */
  function why(w, conds) {
    for (var i = 0; i < conds.length; i++) {
      var c = conds[i], m = /^([a-z0-9]+)(<=|>=|<|>)?(-?[\d.]+)?$/.exec(c), k = m[1], v = w[k];
      if (k === "ts" && w.ts === 2) return "thunderstorms forecast" + at_(w, "ts");
      if (k === "ts1" && w.ts) return (w.ts === 2 ? "thunderstorms forecast" : "thunderstorms possible") + at_(w, "ts");
      if (k === "frz" && frz(w.code)) return "freezing precipitation" + at_(w, "code");
      if (!m[2] || v == null) continue;
      var x = +m[3], hit = m[2] === "<" ? v < x : m[2] === ">=" ? v >= x : m[2] === "<=" ? v <= x : v > x;
      if (hit) return fmtWhy(k, v) + at_(w, k);
    }
    return "";
  }
  function at_(w, k) { var p = w.where && w.where[k]; return p ? " (" + p + ")" : ""; }
  function fmtWhy(k, v) {
    return { ceil: "ceiling about " + ft(v), vis: "visibility " + vis(v), gust: "gusts " + Math.round(v) + " kt", wind: "wind " + Math.round(v) + " kt", prh: "rain " + v.toFixed(1) + " mm/h",
      pr24: Math.round(v) + " mm of rain in 24 h", sn: Math.round(v) + " cm of snow", hi: "heat index " + degCF(v), wc: "wind chill " + degCF(v),
      wave: "waves " + v.toFixed(1) + " m", tmax: "temperature " + degCF(v) }[k] || k;
  }
  function ft(v) { if (v == null) return "none"; if (v < 1000) return Math.max(100, Math.round(v / 100) * 100) + " ft"; return (Math.round(v / 500) * 500).toLocaleString("en-GB") + " ft"; }
  function vis(v) { if (v == null) return "–"; if (v >= 9999) return "10 km+"; if (v >= 5000) return Math.round(v / 1000) + " km"; if (v >= 1000) return (v / 1000).toFixed(1) + " km"; return Math.round(v / 50) * 50 + " m"; }
  var RAG = ["G", "A", "R"], RAGN = ["Good (green): little or no effect", "Marginal (amber): possible, but take care", "No-go (red): unsafe or not possible"];

  /* ---------- the analysis for a period ---------- */
  /* Impacts rate the chosen place (the reference point), as a weather officer briefs a mission location; the worst anywhere in
     the region stays in its own table. Ceiling and visibility use the value that lasts 2 hours or more; thunderstorms are red when
     forecast for 2 hours or more, amber for 1 hour or when only possible. Sea rows use the nearest sea (worst sea point). */
  function placeW(a, w, hrs, ref) {
    if (!a) return w;
    var o = {}; for (var k in a) o[k] = a[k];
    o.ceil = a.ceil2 != null ? a.ceil2 : a.ceil; o.vis = a.vis2 != null ? a.vis2 : a.vis;
    o.ts = a.tsH >= 2 ? 2 : a.ts ? 1 : 0;
    o.prh = a.pr != null ? a.pr / Math.max(1, hrs) : null;
    o.wave = w.wave; o.where = { wave: w.where && w.where.wave };
    return o;
  }
  function analyse(D, per, own) {
    var BL = own || blocks(per, D.tz), ref = D.pts[0];
    var rows = BL.map(function (b) {
      var list = D.pts.map(function (p) { return { p: p, a: agg(p, b) }; });
      var w = worst(list), hrs = (b.t1 - b.t0) / 36e5;
      w.prh = w.pr != null ? w.pr / Math.max(1, hrs) : null;
      var seaList = D.pts.concat(D.sea).map(function (p) { return { p: p, s: aggSea(p, b) }; }).filter(function (x) { return x.s; });
      seaList.forEach(function (x) { if (w.wave == null || x.s.wave > w.wave) { w.wave = x.s.wave; w.where.wave = x.p.name; } });
      var imp = THR.map(function (t) { var r = t.f(placeW(list[0].a, w, hrs, ref)); return { id: t.id, c: r[0], why: r[1] }; });
      return { b: b, ref: list[0].a, w: w, sea: seaList, imp: imp, list: list };
    }).filter(function (r) { return r.ref; });
    return { per: per, blocks: rows, ref: ref };
  }
  /* a short plain-language summary, made by rules from the numbers above (not an AI or forecaster text) */
  function synopsis(A, D) {
    var rs = A.blocks; if (!rs.length) return "No forecast hours in this period.";
    var s = [], ts = rs.filter(function (r) { return r.w.ts; }), wet = rs.reduce(function (m, r) { return Math.max(m, r.w.pr || 0); }, 0);
    var gust = rs.reduce(function (m, r) { return Math.max(m, r.w.gust || 0); }, 0), lowc = rs.reduce(function (m, r) { return r.w.ceil != null && (m == null || r.w.ceil < m) ? r.w.ceil : m; }, null);
    var lowv = rs.reduce(function (m, r) { return r.w.vis != null && (m == null || r.w.vis < m) ? r.w.vis : m; }, null);
    var hi = rs.reduce(function (m, r) { return r.w.hi != null && (m == null || r.w.hi > m) ? r.w.hi : m; }, null), wc = rs.reduce(function (m, r) { return r.w.wc != null && (m == null || r.w.wc < m) ? r.w.wc : m; }, null);
    var skyN = {}; rs.forEach(function (r) { var c = r.ref.code; if (c != null) skyN[WMO[c] || c] = (skyN[WMO[c] || c] || 0) + 1; });
    var sky = Object.keys(skyN).sort(function (a, b) { return skyN[b] - skyN[a]; })[0];
    s.push("At " + A.ref.name + ", " + String(sky || "no sky data").toLowerCase() + " in most periods, " + tRange(rs) + ".");
    if (ts.length) s.push("Thunderstorms " + (ts.some(function (r) { return r.w.ts === 2; }) ? "forecast" : "possible") + " in " + ts.length + " of " + rs.length + " periods, first " + blkLbl(ts[0].b, D.tz) + ".");
    if (wet >= 1) s.push("Heaviest rain in the region about " + Math.round(wet) + " mm in one period.");
    if (gust >= 25) s.push("Gusts up to " + Math.round(gust) + " kt.");
    if (lowc != null && lowc < 1500) s.push("Lowest ceiling about " + ft(lowc) + ".");
    if (lowv != null && lowv < 5000) s.push("Visibility down to " + vis(lowv) + ".");
    if (hi != null && hi >= 32) s.push("Heat index up to " + degCF(hi) + ".");
    if (wc != null && wc <= -10) s.push("Wind chill down to " + degCF(wc) + ".");
    var wv = rs.reduce(function (m, r) { return r.w.wave != null && (m == null || r.w.wave > m) ? r.w.wave : m; }, null);
    if (wv != null) { var dg = douglas(wv); s.push("Seas up to " + wv.toFixed(1) + " m (sea state " + dg.n + ", " + dg.name.toLowerCase() + ")."); }
    return s.join(" ");
  }
  function tRange(rs) {
    var a = null, b = null; rs.forEach(function (r) { if (r.ref.tmin != null && (a == null || r.ref.tmin < a)) a = r.ref.tmin; if (r.ref.tmax != null && (b == null || r.ref.tmax > b)) b = r.ref.tmax; });
    return a == null ? "temperature not available" : rangeCF(a, b);
  }
  function blkLbl(b, tz) {
    if (b.lbl) return b.lbl;
    return zOnly(b.t0) + "–" + zOnly(b.t1) + " (" + zt(b.t0, tz).replace(/^\S+ \/ /, "").replace(/ \S+$/, "") + " local)";
  }
  function blkLine(b, tz) {
    if (b.lbl) return esc(b.lbl);
    var loc = (zt(b.t0, tz).split(" / ")[1] || "").replace(/ \S+$/, "");
    return esc(zOnly(b.t0) + (loc ? " / " + loc : ""));
  }
  function blkHead(b, tz, short) {
    if (b.lbl) return esc(b.lbl);
    var loc = zt(b.t0, tz).split(" / ")[1] || "";
    return esc(zOnly(b.t0)) + (short ? "" : "<br><span class=\"wxl\">" + esc(loc.replace(/ \S+$/, "")) + "</span>");
  }

  /* ---------- sun and moon (same low-precision formulas as the Light and sea conditions table) ---------- */
  var AR = Math.PI / 180, DMS = 864e5, J2000 = 2451545, OBL = AR * 23.4397;
  function jd(ms) { return ms / DMS - 0.5 + 2440588 - J2000; }
  function fromJd(j) { return (j + J2000 + 0.5 - 2440588) * DMS; }
  function raOf(l, b) { return Math.atan2(Math.sin(l) * Math.cos(OBL) - Math.tan(b) * Math.sin(OBL), Math.cos(l)); }
  function decOf(l, b) { return Math.asin(Math.sin(b) * Math.cos(OBL) + Math.cos(b) * Math.sin(OBL) * Math.sin(l)); }
  function sunL(M) { return M + AR * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) + AR * 102.9372 + Math.PI; }
  function sunEq(d) { var M = AR * (357.5291 + 0.98560028 * d), L2 = sunL(M); return { dec: decOf(L2, 0), ra: raOf(L2, 0) }; }
  function moonEq(d) {
    var L2 = AR * (218.316 + 13.176396 * d), M = AR * (134.963 + 13.064993 * d), F = AR * (93.272 + 13.22935 * d);
    var l = L2 + AR * 6.289 * Math.sin(M), b = AR * 5.128 * Math.sin(F);
    return { ra: raOf(l, b), dec: decOf(l, b), dist: 385001 - 20905 * Math.cos(M) };
  }
  function sunTimes(noonMs, lat, lon) {
    var lw = -AR * lon, phi = AR * lat, d = jd(noonMs), n = Math.round(d - 0.0009 - lw / (2 * Math.PI));
    var ds = 0.0009 + lw / (2 * Math.PI) + n, M = AR * (357.5291 + 0.98560028 * ds), L2 = sunL(M), dec = decOf(L2, 0);
    var corr = 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L2), noon = ds + corr;
    function tw(h) {
      var w = Math.acos((Math.sin(h * AR) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec)));
      var set = 0.0009 + (w + lw) / (2 * Math.PI) + n + corr;
      return [fromJd(noon - (set - noon)), fromJd(set)];
    }
    var r = tw(-0.833), nt = tw(-12);
    return { bmnt: nt[0], rise: r[0], set: r[1], eent: nt[1] };
  }
  function sunAlt(ms, lat, lon) {
    var d = jd(ms), c = sunEq(d), H = AR * (280.16 + 360.9856235 * d) + AR * lon - c.ra, phi = AR * lat;
    return Math.asin(Math.sin(phi) * Math.sin(c.dec) + Math.cos(phi) * Math.cos(c.dec) * Math.cos(H));
  }
  function moonAlt(ms, lat, lon) {
    var d = jd(ms), c = moonEq(d), H = AR * (280.16 + 360.9856235 * d) + AR * lon - c.ra, phi = AR * lat;
    return Math.asin(Math.sin(phi) * Math.sin(c.dec) + Math.cos(phi) * Math.cos(c.dec) * Math.cos(H));
  }
  function moonIllum(ms) {
    var d = jd(ms), s = sunEq(d), m = moonEq(d), sd = 149598000;
    var p = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
    var inc = Math.atan2(sd * Math.sin(p), m.dist - sd * Math.cos(p));
    var ang = Math.atan2(Math.cos(s.dec) * Math.sin(s.ra - m.ra), Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra));
    return { frac: (1 + Math.cos(inc)) / 2, waxing: ang < 0 };
  }
  function moonRiseSet(t0, t1, lat, lon) {
    var hc = 0.133 * AR, step = 6e5, prev = moonAlt(t0, lat, lon) - hc, rise = null, set = null;
    for (var t = t0 + step; t <= t1; t += step) {
      var cur = moonAlt(t, lat, lon) - hc;
      if (prev < 0 && cur >= 0 && rise === null) rise = t - step * cur / (cur - prev);
      if (prev >= 0 && cur < 0 && set === null) set = t - step * cur / (cur - prev);
      prev = cur;
    }
    return { rise: rise, set: set };
  }
  function lightRows(ref, tz, days) {
    var out = [], start = Date.now(), mid0 = nextLocalMidnight(start, tz) - DMS;
    for (var i = 0; i < days; i++) {
      var mid = mid0 + i * DMS, noon = mid + DMS / 2;
      var st = sunTimes(noon, ref.lat, ref.lon), mr = moonRiseSet(mid, mid + DMS, ref.lat, ref.lon), il = moonIllum(st.eent && isFinite(st.eent) ? st.eent + 2 * 36e5 : mid + DMS);
      out.push({ day: dayLbl(noon, tz), st: st, mr: mr, il: il });
    }
    return out;
  }
  function clk(ms, tz) { return ms == null || !isFinite(ms) ? "none" : esc(zt(ms, tz).replace(/ \S+$/, "")); }

  /* ---------- warnings, cyclones and floods that bear on the region ---------- */
  /* none listed: say what was read, up to when, and what was not (assets/osap-empty.js) */
  function hazNone(H) {
    if (!W.OSAP_EMPTY) return "";
    var st = W.ASAP_STORMS, g = W.ASAP_GDACS, fs = H.warnFeeds || [];
    return W.OSAP_EMPTY.why({ what: "warning, cyclone or flood for this region", topic: "Warnings, cyclones and floods",
      src: (fs.length ? fs.map(function (f) { return { name: f.agency, ok: f.ok, asof: H.warnAsof }; }) : [{ name: "national weather warnings (no feed OSAP can read is set up for this country)", ok: false }])
        .concat([{ name: "tropical cyclones", ok: !!st && !(st.status || []).some(function (x) { return !x.ok; }), asof: st && st.asof }, { name: "GDACS", ok: !!g, asof: g && g.asof }]) });
  }
  function hazards(R) {
    var out = { warn: [], storms: [], gdacs: [], pdc: [] }, b = R.bbox, pad = 5;
    function near(lat, lon, km) {
      if (lat == null || lon == null) return false;
      if (R.test(lat, lon)) return true;
      var cy = Math.max(b[0][0], Math.min(b[1][0], lat)), cx = Math.max(b[0][1], Math.min(b[1][1], lon));
      return hav(lat, lon, cy, cx) <= km;
    }
    var w = W.ASAP_WARN;
    if (w && w.items && w.items[R.cc]) out.warn = w.items[R.cc].slice().sort(function (x, y) { return String(y.date || "") < String(x.date || "") ? -1 : 1; }).slice(0, 8);
    out.warnFeeds = w && w.feeds ? w.feeds.filter(function (f) { return f.cc === R.cc; }) : [];
    out.warnAsof = w ? w.asof : "";
    ((W.ASAP_STORMS || {}).storms || []).forEach(function (st) {
      var best = null;
      st.products.forEach(function (p) {
        [p.now].concat(p.fc || []).forEach(function (x) {
          if (!x) return;
          var cy = Math.max(b[0][0], Math.min(b[1][0], x.lat)), cx = Math.max(b[0][1], Math.min(b[1][1], x.lon)), d = R.test(x.lat, x.lon) ? 0 : hav(x.lat, x.lon, cy, cx);
          if (!best || d < best.km) best = { km: d, t: x.t, agency: p.agency, now: p.now, cat: p.cat, url: p.url };
        });
      });
      if (best && best.km <= 800) out.storms.push({ name: st.name, best: best });
    });
    var a3 = R.country.a3;
    ((W.ASAP_GDACS || {}).events || []).forEach(function (e) {
      if (e.current === false) return;
      if (!/^(TC|FL|DR|WF)$/.test(e.type)) return;
      if ((a3 && (e.iso3 || []).indexOf(a3) >= 0 && R.kind === "country") || near(e.lat, e.lon, e.type === "TC" ? 800 : 50)) out.gdacs.push(e);
    });
    var X = W.OSAP_XC && W.OSAP_XC[R.cc];
    if (X && X.items) X.items.forEach(function (i) {
      if (i.f !== "pdc" || !/severeweather|flood|storm|cyclone|landslide|drought|winter|heat|wind|fog/i.test(i.k + " " + i.x)) return;
      if (R.kind !== "country" && !near(i.la, i.lo, 25)) return;
      out.pdc.push(i);
    });
    return out;
  }
  /* the dense open-data file for this country holds PDC hazards; load it once if the Open data tab has not already */
  var xLoading = {};
  function loadX(c) {
    if ((W.OSAP_XC && W.OSAP_XC[c]) || xLoading[c]) return Promise.resolve();
    xLoading[c] = new Promise(function (res) {
      var s = document.createElement("script"); s.src = "data/live/x/" + c + ".js"; s.onload = s.onerror = function () { res(); }; document.head.appendChild(s);
    });
    return xLoading[c];
  }

  /* ---------- rendering: the Weather view section ---------- */
  var ST = { per: lsGet("osap-wx-per") || "h24", data: null, err: "", busy: false, R: null };
  if (!PERIODS[ST.per]) ST.per = "h24";
  function ragCell(c, why, lbl) {
    if (c < 0) return '<td class="wxc wxn" title="' + esc(why) + '">–</td>';
    return '<td class="wxc wx' + RAG[c].toLowerCase() + '" title="' + esc(RAGN[c] + (why ? ": " + why : "")) + '">' + (lbl || RATES[c]) + "</td>";
  }
  function matrixHtml(A, D, cls) {
    var rs = A.blocks, hasSea = rs.some(function (r) { return r.w.wave != null; });
    var sm = cls === "wxsm", head = "<tr><th>" + (sm ? "" : "Impact") + "</th>" + rs.map(function (r) { return "<th>" + blkHead(r.b, D.tz, sm) + "</th>"; }).join("") + "</tr>";
    var grp = "";
    return '<div class="wxscroll"><table class="wxm ' + (cls || "") + '">' + head + THR.filter(function (t) { return !t.sea || hasSea; }).map(function (t) {
      var g = t.grp !== grp ? (grp = t.grp, '<tr class="wxg"><td colspan="' + (rs.length + 1) + '">' + esc(t.grp) + "</td></tr>") : "";
      return g + '<tr><td class="wxt" title="Red: ' + esc(t.red) + ". Amber: " + esc(t.amber) + '.">' + esc(sm || cls === "wxbm" ? t.short : t.name) + "</td>" + rs.map(function (r) {
        var x = r.imp.filter(function (i) { return i.id === t.id; })[0]; return ragCell(x.c, x.why);
      }).join("") + "</tr>";
    }).join("") + "</table></div>" + (sm && !rs[0].b.lbl ? '<p class="note">Column times are Zulu; local is ' + esc(offLbl(D)) + ".</p>" : "");
  }
  function offLbl(D) {
    var o = (D.pts[0].off || 0) / 60, h = Math.floor(Math.abs(o) / 60), m = Math.abs(o) % 60;
    return "Z" + (o < 0 ? "−" : "+") + h + (m ? ":" + ("0" + m).slice(-2) : "") + (W.OSAP_TIME ? " (" + W.OSAP_TIME.abbr(D.tz, Date.now()) + ")" : "");
  }
  function wxCell(a) {
    if (!a) return "–";
    var ab = WMOA[a.code], txt = WMO[a.code] || "";
    return esc(ab || (a.cloud != null ? cloudOkta(a.cloud) : "")) + (ab ? ' <span class="wxl">' + esc(txt) + "</span>" : "");
  }
  function cloudOkta(c) { return c < 12 ? "SKC" : c < 37 ? "FEW" : c < 62 ? "SCT" : c < 88 ? "BKN" : "OVC"; }
  function windStr(a) { return a && a.wind != null ? dir3(a.dir) + "/" + ("0" + Math.round(a.wind)).slice(-2) + (a.gust != null && a.gust >= a.wind + 10 ? "G" + Math.round(a.gust) : "") + "KT" : "–"; }
  function tempStr(a) {
    if (!a || a.tmin == null) return "–";
    var s = mmCF(a.tmin, a.tmax);
    if (a.hi != null && a.hi >= 32) s += ' <span class="wxl">HI ' + esc(degCF(a.hi)) + "</span>";
    if (a.wc != null && a.wc <= -5) s += ' <span class="wxl">WC ' + esc(degCF(a.wc)) + "</span>";
    return s;
  }
  function prStr(a) {
    if (!a) return "–";
    if (a.sn >= 0.5) return a.sn.toFixed(a.sn < 10 ? 1 : 0) + " cm snow";
    return a.pr >= 0.1 ? a.pr.toFixed(a.pr < 10 ? 1 : 0) + " mm" : "nil";
  }
  function fcTable(A, D, compact) {
    return '<div class="wxscroll"><table class="reg cond wxf"><tr><th>Valid</th><th>Sky, ceiling</th><th>Vis</th><th>Weather, precip</th><th>Wind</th><th>Temp</th></tr>' + A.blocks.map(function (r) {
      var a = r.ref;
      return "<tr" + (r.w.ts ? ' class="hot"' : "") + "><td>" + (compact ? blkLine(r.b, D.tz) : blkHead(r.b, D.tz)) + "</td><td>" + (a.cloud != null ? cloudOkta(a.cloud) : "–") + " " + (a.ceil != null ? esc(ft(a.ceil)) : '<span class="wxl">no ceiling</span>') +
        "</td><td>" + esc(vis(a.vis)) + "</td><td>" + wxCell(a) + ' <span class="wxl">' + esc(prStr(a)) + (a.ts === 1 ? ", TS possible" : "") + '</span></td><td class="n">' + esc(windStr(a)) + '</td><td class="n">' + tempStr(a) + "</td></tr>";
    }).join("") + "</table></div>";
  }
  /* the place chooser: whole country, drawn area, any province or state, a town by name, or a spot tapped on the map */
  function placeHtml(R) {
    var c = R.cc, list = regsFor(c), area = areaKey(lsGet("asap-area-" + c)), cur = R.kind === "region" ? "reg:" + R.pname : R.kind;
    if (!list) loadRegs(c);
    var o = '<option value="country"' + (cur === "country" ? " selected" : "") + ">Whole country: " + esc(R.country.name) + "</option>";
    if (area) o += '<option value="area"' + (cur === "area" ? " selected" : "") + ">Drawn area</option>";
    if (R.kind === "spot") o += '<option value="spot" selected>' + esc(R.center.name) + "</option>";
    if (!list) o += "<option disabled>Loading provinces…</option>";
    else if (list.length) {
      var ty = {}; list.forEach(function (r) { ty[r[1]] = (ty[r[1]] || 0) + 1; });
      var top = Object.keys(ty).sort(function (x, y) { return ty[y] - ty[x]; })[0];
      o += '<optgroup label="' + esc(list.length + " " + (Object.keys(ty).length > 1 ? "provinces, states and regions" : /y$/i.test(top) ? top.slice(0, -1).toLowerCase() + "ies" : top.toLowerCase() + "s")) + '">' +
        list.map(function (r, i) { return '<option value="reg:' + i + '"' + (cur === "reg:" + r[0] ? " selected" : "") + ">" + esc(r[0]) + (Object.keys(ty).length > 1 ? " (" + esc(r[1]) + ")" : "") + "</option>"; }).join("") + "</optgroup>";
    }
    var found = ST.found ? (ST.found.busy ? '<p class="obs">Searching for &ldquo;' + esc(ST.found.q) + "&rdquo;…</p>" : ST.found.err ? '<p class="obs"><span class="badge stale">FAILED</span> ' + esc(ST.found.err) + "</p>" :
      !ST.found.list.length ? '<p class="obs">No place called &ldquo;' + esc(ST.found.q) + "&rdquo; in " + esc(R.country.name) + ".</p>" :
      '<p class="wxfound">' + ST.found.list.map(function (g, i) { return '<button type="button" class="refresh" data-wxfound="' + i + '">' + esc(g.name + (g.admin1 && g.admin1 !== g.name ? ", " + g.admin1 : "")) + "</button>"; }).join(" ") + "</p>") : "";
    return '<div class="wxplace"><label>Region <select data-wxplace aria-label="Region for the weather brief">' + o + "</select></label>" +
      '<form data-wxfind><input type="search" name="q" placeholder="Find a town" aria-label="Find a town" value="' + esc(ST.found ? ST.found.q : "") + '"><button type="submit" class="refresh">Find</button></form>' +
      '<button type="button" class="refresh' + (ST.picking ? " primary" : "") + '" data-wxpick="1" aria-pressed="' + !!ST.picking + '">' + (ST.picking ? "Tap the map… (Esc to cancel)" : "Tap a spot on the map") + "</button></div>" + found +
      (ST.picking ? "" : R.kind === "country" ? '<p class="note">Pick a province, find a town, tap the map, or draw an area to brief just that place.</p>' : "");
  }
  function chooseRegion(r) {
    setPlace({ k: "reg", n: r[0], t: r[1], la: r[2], lo: r[3], b: r[4], r: r[5] });
    if (map) try { map.fitBounds([[r[4][0], r[4][1]], [r[4][2], r[4][3]]], { maxZoom: 10, padding: [20, 20] }); } catch (e) {}
    placeChanged();
  }
  function chooseSpot(lat, lon, name) {
    setPlace({ k: "spot", lat: +lat.toFixed(4), lon: +lon.toFixed(4), name: name || ll(lat, lon), km: 25 });
    if (map) try { map.setView([lat, lon], Math.max(map.getZoom(), 9)); } catch (e) {}
    placeChanged();
  }
  function placeChanged() { ST.found = null; ST.data = null; ST.err = ""; go().catch(function () {}); }
  /* town search: Open-Meteo geocoding (GeoNames places), limited to the open country */
  function findTown(q) {
    var c = cc(), iso2 = c === "oki" ? "JP" : c.toUpperCase();
    q = String(q || "").trim().slice(0, 80);
    if (q.length < 2) return;
    ST.found = { q: q, list: [], busy: true }; redraw();
    getJSON("https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(q) + "&count=10&language=en&format=json&countryCode=" + iso2)
      .then(function (j) { ST.found = { q: q, list: (j.results || []).filter(function (g) { return isFinite(g.latitude) && isFinite(g.longitude); }).map(function (g) { return { name: g.name, admin1: g.admin1 || "", lat: g.latitude, lon: g.longitude }; }) }; },
        function (e) { ST.found = { q: q, list: [], err: "Town search did not answer (" + (e.message || e) + ")." }; })
      .then(redraw);
  }
  /* tap the map: the next click on the map (not on a marker) becomes the spot */
  /* brief: the spot opens the one-page brief at once (the Weather toolbar's "Weather brief for a spot") */
  function pickStart(brief) {
    if (!map) return;
    if (ST.picking) return pickStop();
    ST.picking = true; ST.pickBrief = !!brief; map.getContainer().classList.add("wxpicking"); redraw(); pickPaint();
    ST.pickFn = function (e) {
      var b = ST.pickBrief; pickStop();
      if (b) briefAt({ lat: e.latlng.lat, lon: e.latlng.lng }); else chooseSpot(e.latlng.lat, e.latlng.lng, "Spot " + ll(e.latlng.lat, e.latlng.lng));
    };
    map.once("click", ST.pickFn);
  }
  function pickStop() {
    if (map && ST.pickFn) map.off("click", ST.pickFn);
    ST.picking = false; ST.pickBrief = false; ST.pickFn = null; if (map) map.getContainer().classList.remove("wxpicking"); redraw(); pickPaint();
  }
  function pickPaint() {
    var b = document.querySelector("#ml-wx [data-wxbpick]"); if (!b) return;
    var on = !!(ST.picking && ST.pickBrief);
    b.setAttribute("aria-pressed", String(on)); b.textContent = on ? "Tap the map for the spot… (Esc to cancel)" : "Weather brief for a spot: tap the map";
  }
  /* what the one-page brief covers right now, for the Weather toolbar's button */
  function placeLabel() { var R = region(); return R.kind === "area" ? "drawn area" : R.kind === "country" ? R.name : R.kind === "spot" ? R.center.name : R.pname; }
  function placeLabelPaint() { var b = document.querySelector('#ml-wx [data-wxbrief]'); if (b) b.textContent = "One-page weather brief: " + placeLabel(); }
  /* the chosen province or spot is outlined on the map while the weather section is showing */
  var OUT = { key: "", lyr: null };
  function outlineSync() {
    if (!map || !L) return;
    var R = ST.R, want = document.getElementById("wx-ops") && R && (R.kind === "region" || R.kind === "spot") ? R.key : "";
    if (want === OUT.key) return;
    if (OUT.lyr) { map.removeLayer(OUT.lyr); OUT.lyr = null; }
    OUT.key = want;
    if (!want) return;
    var st = { pane: "wxvec", color: "#0b6bcb", weight: 2, dashArray: "6 4", fill: false };
    OUT.lyr = R.kind === "spot" ? L.circle([R.center.lat, R.center.lon], L.extend({ radius: R.km * 1000 }, st)) :
      L.polygon(R.poly.map(function (p) { return p[0].map(function (x) { return [x[1], x[0]]; }); }), st);
    OUT.lyr.bindPopup('<div class="pop"><div class="tier">Weather area</div><h3>' + esc(R.name) + '</h3><p class="obs">The ' + (R.kind === "spot" ? "spot and radius" : "province") +
      " you chose for the operational weather forecast. The forecast is Open-Meteo's model for this area, not an observation.</p></div>");
    OUT.lyr.addTo(map);
  }
  function sectionHtml() {
    var R = ST.R || region(), D = ST.data;
    var btns = Object.keys(PERIODS).map(function (k) { return '<button type="button" class="refresh' + (k === ST.per ? " primary" : "") + '" data-wxper="' + k + '" aria-pressed="' + (k === ST.per) + '">' + PERIODS[k].name + "</button>"; }).join(" ");
    var head = '<div class="sec" id="wx-ops"><h2>Operational weather</h2>' + placeHtml(R) + '<p class="obs"><b>' + esc(R.name) + "</b></p>" +
      '<p class="wxbtns">' + btns + "</p>";
    if (ST.busy && !D) return head + '<p class="obs">Asking Open-Meteo for the model forecast…</p></div>';
    if (ST.err && !D) return head + '<p class="obs"><span class="badge stale">FAILED</span> The forecast could not be loaded (' + esc(ST.err) + '). <button type="button" class="refresh" data-wxgo="1">Try again</button></p></div>';
    if (!D) return head + '<p><button type="button" class="refresh primary" data-wxgo="1">Get the weather brief</button></p></div>';
    var A = analyse(D, ST.per), ref = D.pts[0];
    if (!A.blocks.length) return head + '<p class="obs">The model returned no hours for this period.</p></div>';
    return head + '<p class="obs"><span class="badge stale">MODEL</span> Open-Meteo forecast, fetched ' + esc(zt(D.at, D.tz, true)) + ". Worst case over " + D.pts.length + " points in the region" +
      (D.sea.length ? " and " + D.sea.filter(function (p) { return p.m; }).length + " offshore" : "") + ". Reference point: " + esc(ref.name) + (mgrs(ref.lat, ref.lon) ? " (" + esc(mgrs(ref.lat, ref.lon)) + ")" : "") + ".</p>" +
      easyHtml(D) + '<h3>Details for specialists</h3><p class="wxsyn">' + esc(synopsis(A, D)) + "</p>" +
      '<h3>Airfield reports near ' + esc(ref.name) + ' <span class="badge">OFFICIAL</span></h3>' + avwxHtml((avLoad(ref), ST.av), ref, D.tz, false) +
      '<p><button type="button" class="refresh primary" data-wxreport="1">Detailed report</button> <span class="obs">Hour by hour, 16 days, model agreement, sea, air, light; four printed pages.</span></p>' +
      "<h3>Next 7 days at " + esc(ref.name) + "</h3>" + meteogram(D, 7) +
      "<h3>Impacts at " + esc(ref.name) + "</h3>" + matrixHtml(A, D, "wxsm") +
      '<p class="note">Generic planning thresholds, for illustration only: not doctrine and not any unit&rsquo;s limits. Hover or tap a cell for the reason.</p>' + legendHtml() +
      "<h3>Forecast at " + esc(ref.name) + "</h3>" + fcTable(A, D) +
      '<p class="note">Ceiling is estimated from the model&rsquo;s cloud layers (lowest layer at 60% cover or more), not observed. Wind in knots (direction from, true); G = gusts. HI heat index, WC wind chill. Official warnings take precedence over this model output.</p>' +
      '<p><button type="button" class="refresh primary" data-wxreport="1">Detailed report</button> <button type="button" class="refresh" data-wxeasy="1">Easy-read page</button> <button type="button" class="refresh" data-wxbrief="1">One-page brief</button> <button type="button" class="refresh" data-wxchart="1">5-day chart</button> <button type="button" class="refresh" data-ilopen="1">Night illumination</button> <button type="button" class="refresh" data-wxgo="1">Refresh</button></p>' + termsHtml() + "</div>";
  }
  /* where the section goes: above the storms, warnings and forecast of the Weather view; for countries that have no Weather view
     (those with automatic global feeds only), at the top of the Live hazards view */
  function mountSection() {
    if (document.getElementById("wx-ops")) return;
    var fc = document.getElementById("wx-fc"), first = null;
    if (fc) first = fc.previousElementSibling && fc.previousElementSibling.previousElementSibling ? fc.previousElementSibling.previousElementSibling : fc;
    else {
      var rs = document.getElementById("rail-sof"), view = (location.hash || "").replace(/^#/, "").split("/").pop();
      if (!rs || rs.hidden || view !== "hazards" || !rs.firstElementChild || document.querySelector('[data-view="weather"],option[value="weather"]')) return;
      first = rs.firstElementChild;
    }
    var box = document.createElement("div");
    box.innerHTML = sectionHtml();
    first.parentNode.insertBefore(box.firstChild, first);
    if (!ST.data && !ST.busy && !ST.err) go().catch(function () {});
  }
  function redraw() {
    var el = document.getElementById("wx-ops");
    if (!el) return;
    var box = document.createElement("div"); box.innerHTML = sectionHtml(); el.parentNode.replaceChild(box.firstChild, el);
    outlineSync();
  }
  function go(force) {
    var R = region();
    if (ST.R && ST.R.key !== R.key) { ST.data = null; }
    if (ST.R && ST.R.cc !== R.cc) { ST.found = null; if (ST.picking) { ST.picking = false; if (map) { map.off("click", ST.pickFn); map.getContainer().classList.remove("wxpicking"); } } }
    ST.R = R; ST.busy = true; ST.err = "";
    if (force) Object.keys(CACHE).forEach(function (k) { if (k.indexOf(R.key + "|") === 0) delete CACHE[k]; });
    redraw();
    loadX(R.cc);
    return loadRegion(R, 8).then(function (D) { ST.data = D; ST.busy = false; redraw(); return D; },
      function (e) { ST.busy = false; ST.err = e.message || String(e); redraw(); throw e; });
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-wxez],[data-wxper],[data-wxgo],[data-wxbrief],[data-wxeasy],[data-wxreport],[data-wxchart],[data-wxb],[data-wxpick],[data-wxbpick],[data-wxfound]");
    if (!t) return;
    if (t.hasAttribute("data-wxez")) { ST.ezr = t.getAttribute("data-wxez"); if (t.hasAttribute("data-wxezd")) ST.ezd = +t.getAttribute("data-wxezd"); return easyRedraw(); }
    if (t.hasAttribute("data-wxpick")) return pickStart();
    if (t.hasAttribute("data-wxbpick")) {
      /* on a phone the toolbar sheet covers the map: close it so the map can be tapped */
      if (!ST.picking && W.innerWidth <= 700) { var x = document.querySelector("#atk-om [data-om=x]"); if (x) x.click(); }
      return pickStart(true);
    }
    if (t.hasAttribute("data-wxfound")) { var g = ST.found && ST.found.list[+t.getAttribute("data-wxfound")]; if (g) chooseSpot(g.lat, g.lon, g.name + (g.admin1 && g.admin1 !== g.name ? ", " + g.admin1 : "")); return; }
    if (t.hasAttribute("data-wxper")) { ST.per = t.getAttribute("data-wxper"); lsSet("osap-wx-per", ST.per); if (document.getElementById("wxb-page")) openBrief(); redraw(); }
    else if (t.hasAttribute("data-wxgo")) go(true).catch(function () {});
    else if (t.hasAttribute("data-wxbrief")) openBrief();
    else if (t.hasAttribute("data-wxeasy")) openEasy();
    else if (t.hasAttribute("data-wxreport")) openReport();
    else if (t.hasAttribute("data-wxchart")) openChart();
    else if (t.getAttribute("data-wxb") === "print") {
      /* the page's own heading names it; the 5-day chart prints landscape with narrow margins (chartPageStyle) */
      var pg = document.querySelector("#brief #wxc-page,#brief #wxr-page,#brief #wxb-page,#brief #wxe-page");
      var chart = !!(pg && pg.id === "wxc-page"), nm = pg && pg.querySelector("h2");
      window.OSAP_PDF.print({ title: (chart ? "5-day weather chart" : pg && pg.id === "wxr-page" ? "Detailed weather report" : pg && pg.id === "wxe-page" ? "Weather, easy read" : "Weather brief") + (nm ? ": " + nm.textContent : ""),
        root: document.getElementById("brief"), landscape: chart, margin: chart ? "9mm 7mm" : undefined });
    }
    else if (t.getAttribute("data-wxb") === "close") closeBrief();
  });
  document.addEventListener("change", function (e) {
    var t = e.target;
    if (!t.hasAttribute || !t.hasAttribute("data-wxplace")) return;
    var v = t.value, list = regsFor(cc());
    if (v === "country" || v === "area") { setPlace({ k: v }); placeChanged(); }
    else if (/^reg:\d+$/.test(v) && list && list[+v.slice(4)]) chooseRegion(list[+v.slice(4)]);
  });
  document.addEventListener("submit", function (e) {
    var f = e.target;
    if (!f.hasAttribute || !f.hasAttribute("data-wxfind")) return;
    e.preventDefault(); findTown(f.elements.q.value);
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && ST.picking) pickStop(); });
  /* a new drawn area or a new country resets the brief */
  W.addEventListener("storage", function () { var R = region(); if (ST.R && R.key !== ST.R.key) { ST.data = null; ST.R = R; redraw(); } });
  setInterval(function () { outlineSync(); placeLabelPaint(); if (!document.getElementById("wx-ops")) return; var R = region(); if (ST.R && R.key !== ST.R.key) { ST.data = null; ST.R = R; go().catch(function () {}); } }, 2000);

  /* ---------- easy read: the forecast for people who are not weather specialists ----------
     A day-by-day picture strip (like a phone weather app), a plain-language summary and a Good / Marginal / No-go line for flying,
     driving and boats. Everything is made by fixed rules from the same model numbers as the tables below; it is not a forecaster's
     or an AI's text. Speeds are given in mph and knots, temperatures in °C and °F, times in local and Zulu. */
  var RATE = ["Good", "Marginal", "No-go"], RATEW = ["little or no effect", "possible, but take care: slower, harder or less safe", "unsafe or not possible"];
  var RATES = ["✓", "!", "✕"];
  function kt2mph(v) { return Math.round(v * 1.15078); }
  function windWords(kt, gust, dir) {
    if (kt == null) return "wind not available";
    var s = kt < 3 ? "calm" : "wind from the " + compassWord(dir) + " at " + kt2mph(kt) + " mph (" + Math.round(kt) + " kt)";
    if (gust != null && gust >= kt + 8 && gust >= 15) s += ", gusts to " + kt2mph(gust) + " mph (" + Math.round(gust) + " kt)";
    return s;
  }
  function compassWord(d) {
    if (d == null) return "variable direction";
    return ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"][Math.round(d / 45) % 8];
  }
  /* local clock and Zulu, e.g. "Thu 14:00 local (0700Z)" */
  function whenWords(ms, tz) {
    var loc = "";
    try { loc = new Date(ms).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: tz }); } catch (e) { loc = new Date(ms).toISOString().slice(11, 16); }
    return loc.replace(",", "") + " local (" + zOnly(ms) + ")";
  }
  function partOfDay(ms, tz) {
    var h = 12;
    try { h = +new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", hour: "numeric" }).format(new Date(ms)) % 24; } catch (e) {}
    return h < 6 ? "night" : h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
  }
  function dayName(ms, tz, i) {
    if (i === 0) return "Today";
    try { return new Date(ms).toLocaleDateString("en-GB", { weekday: "short", timeZone: tz }); } catch (e) { return dayLbl(ms, tz); }
  }
  /* the forecast hours ix at point p summed into one card: high and low, chance and amount of rain, strongest wind, storms, sky */
  function ezAgg(p, ix, o) {
    o.hi = null; o.lo = null; o.pp = null; o.pr = 0; o.sn = 0; o.wind = null; o.gust = null; o.ts = 0; o.cloud = 0; o.nc = 0; o.fog = 0;
    var dirs = [], spd = [];
    ix.forEach(function (i) {
      var T = at(p, "temperature_2m", i); if (T != null) { if (o.hi == null || T > o.hi) o.hi = T; if (o.lo == null || T < o.lo) o.lo = T; }
      var pp = at(p, "precipitation_probability", i); if (pp != null && (o.pp == null || pp > o.pp)) o.pp = pp;
      o.pr += at(p, "precipitation", i) || 0; o.sn += at(p, "snowfall", i) || 0;
      var ws = at(p, "wind_speed_10m", i), wg = at(p, "wind_gusts_10m", i);
      if (ws != null && (o.wind == null || ws > o.wind)) o.wind = ws; if (wg != null && (o.gust == null || wg > o.gust)) o.gust = wg;
      dirs.push(at(p, "wind_direction_10m", i)); spd.push(ws);
      o.ts = Math.max(o.ts, tsState(p, i));
      var c = at(p, "cloud_cover", i); if (c != null) { o.cloud += c; o.nc++; }
      var code = at(p, "weather_code", i); if (code === 45 || code === 48) o.fog++;
    });
    o.cloud = o.nc ? o.cloud / o.nc : null; o.dir = vecMean(dirs, spd);
    /* fog needs 3 foggy hours in a day, or most of a shorter block */
    var fogN = ix.length >= 12 ? 3 : Math.max(1, Math.ceil(ix.length / 2));
    o.kind = o.ts === 2 ? "storm" : o.sn >= 1 ? "snow" : o.pr >= 2 || (o.pp != null && o.pp >= 60 && o.pr >= 0.5) ? "rain" : o.pr >= 0.3 ? "showers" : o.fog >= fogN ? "fog" :
      o.cloud == null ? "cloud" : o.cloud < 25 ? "sun" : o.cloud < 70 ? "part" : "cloud";
    if (o.ts === 1 && o.kind !== "storm") o.tsMaybe = true;
    return o;
  }
  /* sun below the horizon at the place: clear and part-cloudy pictures show the moon */
  function isNight(ms, p) { return sunAlt(ms, p.lat, p.lon) < -0.833 * AR; }
  function nightKind(k, night) { return night && (k === "sun" || k === "part") ? (k === "sun" ? "moon" : "mpart") : k; }
  /* one local day at the reference point */
  function easyDays(D, n) {
    var p = D.pts[0], tz = D.tz, out = [], start = hourNow();
    for (var d = 0; d < n; d++) {
      /* from the hour now to the next local midnight: at 23:00 local today is one hour, not 23:00 to the midnight after next */
      var t1 = nextLocalMidnight(start, tz), ix = hrsFrom(p, start, t1);
      if (!ix.length) break;
      out.push(ezAgg(p, ix, { t0: start, t1: t1, lbl: dayName(start, tz, d), date: dayLbl(start, tz) }));
      start = t1;
    }
    return out;
  }
  /* "Tue 14:00" on the local clock */
  function locHM(ms, tz) {
    try { return new Date(ms).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: tz }).replace(",", ""); }
    catch (e) { return new Date(ms).toISOString().slice(11, 16); }
  }
  /* n blocks of hrs hours from this hour (the 24 h and 72 h cards), each labelled with its local start and Zulu */
  function easyBlocks(D, hrs, n) {
    var p = D.pts[0], tz = D.tz, out = [], start = hourNow();
    for (var k = 0; k < n; k++) {
      var t0 = start + k * hrs * 36e5, t1 = t0 + hrs * 36e5, ix = hrsFrom(p, t0, t1);
      if (!ix.length) break;
      var o = ezAgg(p, ix, { t0: t0, t1: t1, lbl: locHM(t0, tz), z: zOnly(t0) + "–" + zOnly(t1), date: whenWords(t0, tz) + " to " + whenWords(t1, tz) });
      o.kind = nightKind(o.kind, isNight((t0 + t1) / 2, p));
      out.push(o);
    }
    return out;
  }
  var KIND = { sun: "Sunny", part: "Some cloud", cloud: "Cloudy", showers: "Showers", rain: "Rain", storm: "Storms", snow: "Snow", fog: "Fog", moon: "Clear", mpart: "Some cloud" };
  /* small pictures drawn here (no image files), each with its words for screen readers */
  function wxIcon(k) {
    var sun = '<circle cx="16" cy="16" r="6" fill="#f5b400"/><g stroke="#f5b400" stroke-width="2" stroke-linecap="round"><path d="M16 3v3M16 26v3M3 16h3M26 16h3M6.8 6.8l2.1 2.1M23.1 23.1l2.1 2.1M6.8 25.2l2.1-2.1M23.1 8.9l2.1-2.1"/></g>';
    var moon = '<path d="M20 5a11 11 0 1 0 7 19A9 9 0 0 1 20 5z" fill="#c9b458" stroke="#8a7a2c" stroke-width=".8"/>';
    var cloud = function (x, y, f) { return '<path transform="translate(' + x + " " + y + ')" d="M8 22h15a5 5 0 0 0 .6-10A7 7 0 0 0 10 10.5 5.8 5.8 0 0 0 8 22z" fill="' + f + '" stroke="#7b8794" stroke-width="1"/>'; };
    var drops = '<g stroke="#1e6fd9" stroke-width="2" stroke-linecap="round"><path d="M11 25l-1.5 4M16 25l-1.5 4M21 25l-1.5 4"/></g>';
    var g = { sun: sun, part: '<g transform="translate(-5 -5) scale(.8)">' + sun + "</g>" + cloud(2, 2, "#e9edf1"), cloud: cloud(0, -2, "#d5dbe1"),
      moon: moon, mpart: '<g transform="translate(-4 -4) scale(.8)">' + moon + "</g>" + cloud(2, 2, "#e9edf1"),
      showers: '<g transform="translate(-5 -6) scale(.7)">' + sun + "</g>" + cloud(1, -4, "#d5dbe1") + drops, rain: cloud(0, -5, "#b9c3cd") + drops,
      storm: cloud(0, -6, "#9aa5b1") + '<path d="M17 18l-4 7h4l-2 6 6-9h-4l2-4z" fill="#f59e0b" stroke="#b45309" stroke-width=".6"/>',
      snow: cloud(0, -5, "#d5dbe1") + '<g fill="#5b8fd9"><circle cx="11" cy="26" r="1.6"/><circle cx="16" cy="28" r="1.6"/><circle cx="21" cy="26" r="1.6"/></g>',
      fog: '<g stroke="#8a96a3" stroke-width="2.2" stroke-linecap="round"><path d="M5 11h22M3 16h24M6 21h20M4 26h18"/></g>' }[k] || "";
    return '<svg class="wxico" viewBox="0 0 32 32" role="img" aria-label="' + esc(KIND[k] || "") + '">' + g + "</svg>";
  }
  /* strongest wind and gust as "8–18" (gusts shown when 8 kt or more above the wind), in mph or knots */
  function windSpan(d, f) { return d.wind == null ? "–" : f(d.wind) + (d.gust != null && d.gust >= d.wind + 8 ? "–" + f(d.gust) : ""); }
  function stripHtml(days, tz) {
    return '<div class="wxstrip" role="list" aria-label="Weather ' + (days[0] && days[0].z ? "by time" : "day by day") + '">' + days.map(function (d) {
      return '<div class="wxday" role="listitem" title="' + esc(d.date) + '"><b>' + esc(d.lbl) + "</b>" + (d.z ? '<span class="wxdz">' + esc(d.z) + "</span>" : "") + wxIcon(d.kind) + '<span class="wxdk">' + esc(KIND[d.kind]) + (d.tsMaybe ? ", storms possible" : "") + "</span>" +
        '<span class="wxdt"><b>' + (d.hi != null ? Math.round(d.hi) + "°" : "–") + '</b> <span class="wxdl">' + (d.lo != null ? Math.round(d.lo) + "°C" : "") + "</span></span>" +
        '<span class="wxdf">' + (d.hi != null ? Math.round(cToF(d.hi)) + "° / " + Math.round(cToF(d.lo)) + "°F" : "") + "</span>" +
        '<span class="wxdr" title="Highest chance of rain, and the total">💧 ' + (d.pp != null ? Math.round(d.pp) + "%" : "–") + (d.pr >= 0.1 ? " · " + (d.pr < 10 ? d.pr.toFixed(1) : Math.round(d.pr)) + " mm" : "") + "</span>" +
        '<span class="wxdw" title="Strongest wind and gusts, in mph and knots">💨 ' + windSpan(d, kt2mph) + (d.wind != null ? " mph" : "") + "</span>" +
        (d.wind != null ? '<span class="wxdkt">' + windSpan(d, Math.round) + " kt</span>" : "") + "</div>";
    }).join("") + "</div>";
  }
  /* the hour-by-hour table for one local day at the reference point */
  function hourKind(p, i) {
    var code = at(p, "weather_code", i), pr = at(p, "precipitation", i) || 0, sn = at(p, "snowfall", i) || 0, c = at(p, "cloud_cover", i), ts = tsState(p, i);
    var k = ts === 2 || code >= 95 ? "storm" : sn >= 0.1 ? "snow" : pr >= 1 ? "rain" : pr >= 0.1 ? "showers" : code === 45 || code === 48 ? "fog" : c == null ? "cloud" : c < 25 ? "sun" : c < 70 ? "part" : "cloud";
    return nightKind(k, isNight(p.h.t[i] + 18e5, p));
  }
  function hourHtml(D, day) {
    var p = D.pts[0], tz = D.tz, ix = hrsFrom(p, Math.max(day.t0, hourNow()), day.t1);
    if (!ix.length) return '<p class="obs">No forecast hours for this day.</p>';
    var kt = function (v) { return v == null ? "–" : Math.round(v) + " kt <span class=\"wxl\">" + kt2mph(v) + " mph</span>"; };
    var cf = function (v) { return v == null ? "–" : Math.round(v) + "°C <span class=\"wxl\">" + Math.round(cToF(v)) + "°F</span>"; };
    /* wind first after the temperature, so a phone shows it without scrolling the table */
    return '<div class="wxscroll"><table class="wxhh"><thead><tr><th scope="col">Local <span class="wxl">(Zulu)</span></th><th scope="col">Sky</th><th scope="col">Temp</th>' +
      '<th scope="col">Wind <span class="wxl">(from)</span></th><th scope="col">Gusts</th><th scope="col">Rain</th><th scope="col">Cloud base</th><th scope="col">Visibility</th><th scope="col">Feels like</th></tr></thead><tbody>' +
      ix.map(function (i) {
        var t = p.h.t[i], pp = at(p, "precipitation_probability", i), pr = at(p, "precipitation", i) || 0;
        var k = hourKind(p, i), code = at(p, "weather_code", i), ts = tsState(p, i), d = at(p, "wind_direction_10m", i), ws = at(p, "wind_speed_10m", i);
        return "<tr" + (ts ? ' class="wxhts"' : "") + '><th scope="row">' + esc(locHM(t, tz).replace(/^\S+ /, "")) + ' <span class="wxl">' + esc(zOnly(t)) + "</span></th><td>" + wxIcon(k) + " " +
          esc(WMO[code] || KIND[k] || "") + (ts && code < 95 ? ", storms possible" : "") + "</td><td>" + cf(at(p, "temperature_2m", i)) + "</td><td>" +
          (ws != null && ws < 3 ? "calm" : kt(ws) + (d != null ? ' <span class="wxl">' + esc(compass(d)) + "</span>" : "")) + "</td><td>" + kt(at(p, "wind_gusts_10m", i)) + "</td><td>" +
          (pp != null ? Math.round(pp) + "%" : "–") + (pr >= 0.1 ? " · " + pr.toFixed(1) + " mm" : "") + "</td><td>" + esc(ft(ceilingFt(p, i))) + "</td><td>" + esc(vis(at(p, "visibility", i))) + "</td><td>" +
          cf(at(p, "apparent_temperature", i)) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
  }
  /* one line for the chosen day in the hour-by-hour view */
  function daySummary(D, day) {
    var p = D.pts[0], tz = D.tz, s = [], ix = hrsFrom(p, Math.max(day.t0, hourNow()), day.t1);
    s.push("<b>" + esc(day.lbl === "Today" ? "Today" : day.date) + ":</b> " + esc(KIND[day.kind]).toLowerCase() + ", " + (day.hi != null ? "high " + esc(degCF(day.hi)) + ", low " + esc(degCF(day.lo)) : "temperature not available") +
      ", rain chance up to " + (day.pp != null ? Math.round(day.pp) + "%" : "–") + (day.pr >= 0.1 ? ", about " + esc(day.pr < 10 ? day.pr.toFixed(1) : String(Math.round(day.pr))) + " mm" : "") +
      "; " + (day.wind == null ? "wind not available" : "wind up to " + kt2mph(day.wind) + " mph (" + Math.round(day.wind) + " kt)" + (day.gust != null ? ", gusts " + kt2mph(day.gust) + " mph (" + Math.round(day.gust) + " kt)" : "")) + ".");
    var tsI = ix.filter(function (i) { return tsState(p, i); });
    if (tsI.length) s.push("<b>Thunderstorms:</b> " + (tsI.some(function (i) { return tsState(p, i) === 2; }) ? "likely" : "possible") + " from about " + esc(whenWords(p.h.t[tsI[0]], tz)) + " to " + esc(whenWords(p.h.t[tsI[tsI.length - 1]] + 36e5, tz)) +
      ". Lightning, sudden strong gusts and heavy rain; stay off high ground and out of the water.");
    return s;
  }
  /* 3-hour periods over the rest of one local day, for its Good / Marginal / No-go lines */
  function dayBlocks(day) {
    var out = [], t = Math.max(day.t0, hourNow());
    while (t < day.t1) { out.push({ t0: t, t1: Math.min(t + 3 * 36e5, day.t1) }); t += 3 * 36e5; }
    return out;
  }
  /* Good / Marginal / No-go for each kind of activity, from the same limits as the impact table */
  var FAM = [["Flying", "Air", { fwl: "light planes", fwm: "transport planes", fwh: "jets", rwl: "light helicopters", rwm: "medium helicopters", rwh: "heavy helicopters", uas1: "small drones", uas3: "medium drones", uas4: "large drones", isr: "air observation" }],
    ["Airborne operations", "Airborne", { asl: "static-line jumps", amf: "free-fall jumps" }],
    ["On the ground", "Ground", { gwl: "light vehicles off-road", gwh: "heavy vehicles off-road", trk: "tracked vehicles off-road", per: "people on foot", obs: "ground observation" }],
    ["On the water", "Maritime", { sb: "small boats", pc: "patrol craft", sh: "ships" }]];
  var EZW3 = { span: "in the next 3 days", unit: "six-hour periods", good: "Good for the next 3 days.", cap: "next 3 days" };
  function activityLines(D, A, Wd) {
    A = A || analyse(D, "h72"); Wd = Wd || EZW3;
    var tz = D.tz, out = [];
    if (!A.blocks.length) return out;
    FAM.forEach(function (f) {
      var ids = Object.keys(f[2]), worst = -1, first = null, who = {}, why = "";
      A.blocks.forEach(function (r) {
        r.imp.forEach(function (x) { if (ids.indexOf(x.id) < 0 || x.c < 0) return; if (x.c > worst) { worst = x.c; first = r; why = x.why; who = {}; } if (x.c === worst && r === first) who[f[2][x.id]] = 1; });
      });
      if (worst < 0) return;
      var names = Object.keys(who), s;
      if (worst === 0) s = Wd.good;
      else {
        var span = A.blocks.filter(function (r) { return r.imp.some(function (x) { return ids.indexOf(x.id) >= 0 && x.c === worst; }); });
        var last = span[span.length - 1];
        s = RATE[worst] + " at times " + Wd.span + (span.length === A.blocks.length ? " (the whole time)" : ", first from " + whenWords(first.b.t0, tz) +
          (span.length > 1 ? "; " + span.length + " of " + A.blocks.length + " " + Wd.unit + ", the last ending " + whenWords(last.b.t1, tz) : " to " + whenWords(first.b.t1, tz))) +
          ". Mainly " + plainWhy(why) + ". Affects " + (names.length > 4 ? names.slice(0, 4).join(", ") + " and " + (names.length - 4) + " more" : names.join(", ")) + ".";
      }
      out.push({ name: f[0], c: worst, text: s });
    });
    return out;
  }
  /* the limit reasons in everyday words: "ceiling about 300 ft" is a low cloud base */
  function plainWhy(w) { return String(w || "the weather").replace(/ceiling about/g, "low cloud, base about").replace(/\bts\b/g, "thunderstorms"); }
  /* the plain-language summary: right now, rain, storms, heat or cold, and the activity lines */
  function easySummary(D, days) {
    var p = D.pts[0], tz = D.tz, now = hourNow(), ix = hrsFrom(p, now, now + 36e5)[0], s = [];
    if (ix != null) {
      var T = at(p, "temperature_2m", ix), fl = at(p, "apparent_temperature", ix), code = at(p, "weather_code", ix);
      s.push("<b>Now:</b> " + esc(String(WMO[code] || (KIND[days[0] && days[0].kind] || "")).toLowerCase() || "no sky data") + ", " + esc(T != null ? Math.round(T) + "°C (" + Math.round(cToF(T)) + "°F)" : "temperature not available") +
        (fl != null && T != null && Math.abs(fl - T) >= 3 ? ", feels like " + esc(Math.round(fl) + "°C (" + Math.round(cToF(fl)) + "°F)") : "") + ", " + esc(windWords(at(p, "wind_speed_10m", ix), at(p, "wind_gusts_10m", ix), at(p, "wind_direction_10m", ix))) + ".");
    }
    /* rain in the next 24 hours: when it starts and how much */
    var r24 = hrsFrom(p, now, now + DMS), wetI = null, tot = 0;
    r24.forEach(function (i) { var v = at(p, "precipitation", i) || 0, pp = at(p, "precipitation_probability", i); tot += v; if (wetI == null && (v >= 0.5 || (pp != null && pp >= 60 && v >= 0.1))) wetI = i; });
    s.push("<b>Next 24 hours:</b> " + (wetI == null ? (tot >= 0.2 ? "mostly dry, a few light spots of rain possible." : "dry.") :
      "rain from about " + esc(whenWords(p.h.t[wetI], tz)) + ", about " + esc(tot < 10 ? tot.toFixed(1) : String(Math.round(tot))) + " mm (" + esc((tot / 25.4).toFixed(2)) + " in) in total."));
    var st = days.filter(function (d) { return d.ts; })[0];
    if (st) {
      var sI = null; hrsFrom(p, st.t0, st.t0 + 30 * 36e5).some(function (i) { if (tsState(p, i)) { sI = i; return true; } return false; });
      s.push("<b>Thunderstorms:</b> " + (st.ts === 2 ? "likely" : "possible") + " " + esc(st.lbl === "Today" ? "today" : "on " + st.lbl) + (sI != null ? " " + esc(partOfDay(p.h.t[sI], tz)) + ", from about " + esc(whenWords(p.h.t[sI], tz)) : "") +
        ". Lightning, sudden strong gusts and heavy rain; stay off high ground and out of the water.");
    } else s.push("<b>Thunderstorms:</b> none expected in the next " + days.length + " days.");
    var hot = days.slice(0, 3).reduce(function (m, d) { return d.hi != null && d.hi > m ? d.hi : m; }, -99), cold = days.slice(0, 3).reduce(function (m, d) { return d.lo != null && d.lo < m ? d.lo : m; }, 99);
    var hiI = null; hrsFrom(p, now, now + 3 * DMS).forEach(function (i) { var v = heatIndex(at(p, "temperature_2m", i), at(p, "relative_humidity_2m", i)); if (v != null && (hiI == null || v > hiI)) hiI = v; });
    if (hiI != null && hiI >= 32) s.push("<b>Heat:</b> feels like up to " + esc(degCF(hiI)) + " in the next 3 days. " + (hiI >= 41 ? "Dangerous heat for hard work outdoors: water, shade and rest breaks." : "Hard work outdoors is tiring: drink water and take breaks."));
    else if (hot >= 32) s.push("<b>Heat:</b> up to " + esc(degCF(hot)) + " in the next 3 days.");
    if (cold <= 0) s.push("<b>Cold:</b> down to " + esc(degCF(cold)) + "; ice and frost likely.");
    return s;
  }
  function legendHtml() {
    return '<p class="wxleg2">' + RATE.map(function (r, i) { return '<span class="wxc wx' + RAG[i].toLowerCase() + ' wxlegc">' + RATES[i] + "</span> <b>" + r + "</b>: " + RATEW[i]; }).join(" &nbsp; ") + "</p>";
  }
  /* the easy-read block: the Weather section shows it first; the printable easy-read page wraps it. A range picker (24 h, 72 h, week, hour by
     hour for a chosen day) changes the cards and the Good / Marginal / No-go lines; the week is the default. */
  var EZR = [["h24", "24 h"], ["h72", "72 h"], ["d7", "Week"], ["hr", "Hour by hour"]];
  function easyHtml(D, print) {
    var r = ST.ezr || "d7", days = easyDays(D, 7), di = Math.max(0, Math.min(ST.ezd || 0, days.length - 1)), day = days[di], body, head, A, Wd, sum;
    if (r === "hr" && !day) r = "d7";
    if (r === "h24") { body = stripHtml(easyBlocks(D, 3, 8), D.tz); A = analyse(D, "h24"); head = "Next 24 hours, every 3 hours";
      Wd = { span: "in the next 24 hours", unit: "three-hour periods", good: "Good for the next 24 hours.", cap: "next 24 hours" }; }
    else if (r === "h72") { body = stripHtml(easyBlocks(D, 6, 12), D.tz); A = analyse(D, "h72"); head = "Next 3 days, every 6 hours"; Wd = EZW3; }
    else if (r === "hr") {
      var dn = day.lbl === "Today" ? "today" : day.date;
      body = '<div class="wxezd noprint" role="group" aria-label="Day">' + days.map(function (d, i) {
        return '<button type="button" class="refresh' + (i === di ? " primary" : "") + '" data-wxez="hr" data-wxezd="' + i + '" aria-pressed="' + (i === di) + '">' + esc(d.lbl) + "</button>";
      }).join(" ") + "</div>" + hourHtml(D, day);
      A = analyse(D, "hr", dayBlocks(day)); head = "Hour by hour, " + (day.lbl === "Today" ? "today (" + day.date + ")" : day.date);
      Wd = { span: dn === "today" ? "later today" : "on " + dn, unit: "three-hour periods", good: dn === "today" ? "Good for the rest of today." : "Good all day " + dn + ".", cap: dn === "today" ? "rest of today" : dn };
      sum = daySummary(D, day);
    }
    else { body = stripHtml(days, D.tz); A = analyse(D, "h72"); head = "Next 7 days, day by day"; Wd = EZW3; }
    var acts = activityLines(D, A, Wd);
    return '<div class="wxez" data-ezr="' + r + '"' + (print ? ' data-print="1"' : "") + '><div class="wxezr noprint" role="group" aria-label="Forecast range">' + EZR.map(function (x) {
        return '<button type="button" class="refresh' + (x[0] === r ? " primary" : "") + '" data-wxez="' + x[0] + '" aria-pressed="' + (x[0] === r) + '">' + x[1] + "</button>";
      }).join(" ") + '</div><h4 class="wxezh">' + esc(head) + " at " + esc(D.pts[0].name) + "</h4>" + body +
      '<ul class="wxezs">' + (sum || easySummary(D, days)).map(function (x) { return "<li>" + x + "</li>"; }).join("") + "</ul>" +
      (acts.length ? '<table class="wxact"><caption>What the weather means, ' + esc(Wd.cap) + "</caption>" + acts.map(function (a) {
        return '<tr><th scope="row">' + esc(a.name) + '</th><td class="wxc wx' + RAG[a.c].toLowerCase() + '">' + RATES[a.c] + " " + RATE[a.c] + "</td><td>" + esc(a.text) + "</td></tr>";
      }).join("") + "</table>" + legendHtml() : "") +
      '<p class="note">Automatic plain-language reading of the model forecast at ' + esc(D.pts[0].name) + ", made by fixed rules (not a forecaster, not AI). Limits are generic planning figures, not any unit&rsquo;s; airborne limits follow the DZSO sheet&rsquo;s defaults and the DZSO decides. Wind in knots and mph. Official warnings come first." +
      (print ? "" : ' <button type="button" class="refresh" data-wxeasy="1">Print this (easy-read page)</button>') + "</p></div>";
  }
  /* a range or day button: redraw every easy-read block on the page with the same forecast */
  function easyRedraw() {
    if (!ST.data) return;
    [].slice.call(document.querySelectorAll(".wxez")).forEach(function (el) {
      var b = document.createElement("div"); b.innerHTML = easyHtml(ST.data, el.hasAttribute("data-print")); el.parentNode.replaceChild(b.firstChild, el);
    });
  }
  /* what the short words in the detailed tables mean */
  var TERMS = [["Ceiling", "height of the lowest layer of cloud that covers more than half the sky; low ceilings stop flying"], ["Visibility (vis)", "how far you can see"],
    ["kt", "knots: 1 kt = 1.15 mph = 1.85 km/h"], ["G (in wind)", "gusts, e.g. 230/12G24KT = wind from 230° at 12 kt, gusting 24 kt"], ["HI, WC", "heat index (how hot it feels), wind chill (how cold it feels)"],
    ["SKC, FEW, SCT, BKN, OVC", "clear, a few clouds, scattered, broken (mostly cloudy), overcast"], ["RA, SHRA, TS, FG, DZ, SN", "rain, showers, thunderstorm, fog, drizzle, snow; - light, + heavy"],
    ["METAR, TAF", "an airfield's observed weather report, and its official forecast"], ["VFR, MVFR, IFR, LIFR", "good, marginal, poor and very poor flying conditions by cloud and visibility"],
    ["BMNT, EENT", "first and last light usable without night vision (nautical twilight)"], ["Z, Zulu", "UTC, the same clock worldwide; local time is shown beside it"], ["hPa", "air pressure level: 850 hPa is about 5,000 ft up"]];
  function termsHtml() {
    return '<details class="wxterms"><summary>What do these terms mean?</summary><dl>' + TERMS.map(function (t) { return "<dt>" + esc(t[0]) + "</dt><dd>" + esc(t[1]) + "</dd>"; }).join("") + "</dl></details>";
  }
  /* the printable easy-read page (one page) */
  function easyPage(D) {
    var R = D.R, now = Date.now();
    return '<div class="bbar noprint"><button type="button" class="refresh primary" data-wxb="print">Export PDF</button> <button type="button" class="refresh" data-wxb="close">Close</button> <span class="obs">One page. Export PDF opens the print dialog: choose &ldquo;Save as PDF&rdquo;.</span></div>' +
      '<article class="bpage wxbp wxep" id="wxe-page"><header><div><b>AXIOM OSAP</b> · Weather, easy read</div><h2>' + esc(R.name) + "</h2><div>Made " + esc(zt(now, D.tz, true)) + ". Times are local with Zulu (UTC) in brackets.</div></header>" +
      '<p class="bwarn">Model forecast (Open-Meteo), not an official forecast. Official warnings take precedence. Not analyst-approved.</p>' + easyHtml(D, true) +
      '<h3>Words used</h3><dl class="wxtermp">' + TERMS.slice(0, 6).map(function (t) { return "<dt>" + esc(t[0]) + "</dt><dd>" + esc(t[1]) + "</dd>"; }).join("") + "</dl>" +
      "<footer>Forecast: Open-Meteo.com (CC BY 4.0), best-match blend of national weather models. Pictures and sentences are made by fixed rules from the numbers. The detailed brief and report carry the full tables.</footer></article>";
  }
  function openEasy() {
    var el = document.getElementById("brief");
    if (!el) return;
    function page(html) { el.innerHTML = html; el.hidden = false; document.documentElement.classList.add("briefing"); el.scrollTop = 0; }
    if (ST.data) return page(easyPage(ST.data));
    var bar = '<div class="bbar noprint"><button type="button" class="refresh" data-wxb="close">Close</button></div>';
    page(bar + '<article class="bpage wxbp wxep" id="wxe-page"><p class="obs">Asking Open-Meteo for the model forecast…</p></article>');
    go().then(function (D) { if (document.getElementById("wxe-page")) page(easyPage(D)); }, function (e) {
      if (document.getElementById("wxe-page")) page(bar + '<article class="bpage wxbp wxep" id="wxe-page"><p class="obs"><span class="badge stale">FAILED</span> The forecast could not be loaded (' + esc(e && e.message || String(e)) + '). <button type="button" class="refresh" data-wxeasy="1">Try again</button></p></article>');
    });
  }

  /* ---------- the printable one-page weather brief (uses the page's #brief overlay and its print rules) ---------- */
  function briefHtml(D, lim) {
    var R = D.R, A = analyse(D, ST.per), ref = D.pts[0], tz = D.tz, H = hazards(R), now = Date.now(), rs = A.blocks;
    var P = PERIODS[ST.per], t0 = rs.length ? rs[0].b.t0 : now, t1 = rs.length ? rs[rs.length - 1].b.t1 : now;
    var SRC = [];
    function src(url) { var n = SRC.indexOf(url); if (n < 0) { SRC.push(url); n = SRC.length - 1; } return '<sup class="po">' + (n + 1) + "</sup>"; }
    function bl(url, html) { return url ? '<a class="bl" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + html + "</a>" + src(url) : html; }
    var o = '<div class="bbar noprint"><button type="button" class="refresh primary" data-wxb="print">Export PDF</button> <button type="button" class="refresh" data-wxb="close">Close</button> ' +
      Object.keys(PERIODS).map(function (k) { return '<button type="button" class="refresh' + (k === ST.per ? " primary" : "") + '" data-wxper="' + k + '">' + PERIODS[k].name + "</button>"; }).join(" ") +
      ' <span class="obs">One page on A4 or Letter. Export PDF opens the print dialog: choose &ldquo;Save as PDF&rdquo;.</span></div>';
    o += '<article class="bpage wxbp" id="wxb-page"><header><div><b>AXIOM OSAP</b> · Weather brief · ' + esc(P.name) + "</div><h2>" + esc(R.name) + "</h2><div>Valid " + esc(zt(t0, tz, true)) + " to " + esc(zt(t1, tz, true)) +
      ". Compiled " + esc(zt(now, tz, true)) + ". Reference point " + esc(ref.name) + " " + esc(mgrs(ref.lat, ref.lon) || ll(ref.lat, ref.lon)) + ".</div></header>";
    o += '<p class="bwarn">Model forecast (Open-Meteo), not an official forecast and not observed. Official warnings below take precedence. Impact colors use generic planning thresholds, not doctrine. Not analyst-approved.</p>';
    var sum = "<h3>" + bl("https://open-meteo.com/", "Summary") + '</h3><p class="wxsum">' + esc(synopsis(A, D)) + "</p>";
    /* hazards */
    var hz = [];
    H.storms.forEach(function (s) {
      var b = s.best; hz.push("<tr><td>Tropical cyclone</td><td class=\"w\">" + bl(b.url, esc((b.cat ? b.cat + " " : "") + s.name)) + ' <span class="bm">' + esc(b.agency) + (b.now && b.now.wind_kt ? ", " + b.now.wind_kt + " kt now" : "") +
        (b.km ? ", forecast track within about " + Math.round(b.km) + " km" + (b.t ? " around " + zt(Date.parse(/Z$/.test(b.t) ? b.t : b.t + "Z"), tz, true) : "") : ", forecast track crosses the region") + "</span></td></tr>");
    });
    H.gdacs.slice(0, lim.hz).forEach(function (e) {
      hz.push("<tr><td>GDACS " + esc(e.alert || "") + "</td><td class=\"w\">" + bl(e.url, esc(e.name)) + ' <span class="bm">' + esc([e.from ? e.from.slice(0, 10) : "", e.to ? "to " + e.to.slice(0, 10) : ""].join(" ")) + "</span></td></tr>");
    });
    H.pdc.slice(0, lim.hz).forEach(function (i) { hz.push("<tr><td>PDC hazard</td><td class=\"w\">" + bl(i.u, esc(i.t)) + ' <span class="bm">' + esc(i.d ? i.d.replace("T", " ") + " (as published)" : "") + "</span></td></tr>"); });
    H.warn.slice(0, lim.warn).forEach(function (i) {
      hz.push("<tr><td>" + esc(i.agency) + "</td><td class=\"w\">" + bl(i.link || i.feed, esc(i.title_en || i.title)) + ' <span class="bm">' + esc(i.date ? W.OSAP_TIME.asofT(i.date) : "") + (i.mt ? ", machine translated" : "") + "</span>" + (W.OSAP_ORIG ? W.OSAP_ORIG.ofItem(i) : "") + "</td></tr>");
    });
    var more = H.gdacs.length + H.pdc.length + H.warn.length - hz.length + H.storms.length;
    var haz = "<h3>Warnings, cyclones and floods</h3>" + (hz.length ? '<table class="btwo wxhz">' + hz.join("") + "</table>" + (more > 0 ? '<p class="bm">' + more + " more in the Weather view.</p>" : "") : hazNone(H));
    var fct = "<h3>Forecast at the reference point, " + esc(ref.name) + "</h3>" + fcTable(A, D, true).replace("reg cond wxf", "wxbt wxbf");
    /* upper winds */
    var ub = rs.filter(function (r, i) { return rs.length <= 6 || i % Math.ceil(rs.length / 6) === 0; });
    var upw = '<h3>Upper winds (°/kt) and freezing level</h3><table class="wxbt"><tr><th>Level</th>' + ub.map(function (r) { return "<th>" + blkHead(r.b, tz, true) + "</th>"; }).join("") + "</tr>" +
      [["850 hPa, 5,000 ft", 0], ["700 hPa, 10,000 ft", 1], ["500 hPa, 18,000 ft", 2], ["300 hPa, 30,000 ft", 3]].map(function (L2) {
        return "<tr><td>" + L2[0] + "</td>" + ub.map(function (r) { var u = r.ref.up[L2[1]]; return "<td>" + (u.s != null ? dir3(u.d) + "/" + Math.round(u.s) : "–") + "</td>"; }).join("") + "</tr>";
      }).join("") + "<tr><td>Freezing level MSL</td>" + ub.map(function (r) { return "<td>" + (r.ref.fzl != null ? esc(ft(r.ref.fzl * M2FT)) : "–") + "</td>"; }).join("") + "</tr></table>";
    /* light: every local day the period touches */
    var lr = lightRows(ref, tz, Math.min(lim.light, Math.max(1, Math.ceil((t1 - (nextLocalMidnight(now, tz) - DMS)) / DMS))));
    var lit = '<h3>Light at the reference point</h3><table class="wxbt"><tr><th>Day (local)</th><th>BMNT</th><th>Sunrise</th><th>Sunset</th><th>EENT</th><th>Moonrise</th><th>Moonset</th><th>Moon lit</th></tr>' +
      lr.map(function (x) { return "<tr><td>" + esc(x.day) + "</td><td>" + clk(x.st.bmnt, tz) + "</td><td>" + clk(x.st.rise, tz) + "</td><td>" + clk(x.st.set, tz) + "</td><td>" + clk(x.st.eent, tz) + "</td><td>" +
        clk(x.mr.rise, tz) + "</td><td>" + clk(x.mr.set, tz) + "</td><td>" + Math.round(x.il.frac * 100) + "% " + (x.il.waxing ? "waxing" : "waning") + "</td></tr>"; }).join("") + "</table>";
    /* region spread */
    var agAll = D.pts.map(function (p) { return { p: p, a: agg(p, { t0: t0, t1: t1 }) }; }).filter(function (x) { return x.a; }).slice(0, lim.pts);
    var spread = '<h3>Across the region, whole period</h3><table class="wxbt"><tr><th>Place</th><th>Lowest ceiling</th><th>Lowest vis</th><th>Max gust</th><th>Rain</th><th>Temp</th></tr>' +
      agAll.map(function (x) { var a = x.a; return "<tr><td>" + esc(x.p.name) + (x.p.ref ? " (ref)" : "") + "</td><td>" + esc(a.ceil != null ? ft(a.ceil) : "none") + "</td><td>" + esc(vis(a.vis)) + "</td><td>" +
        (a.gust != null ? Math.round(a.gust) + " kt" : "–") + "</td><td>" + esc(prStr(a)) + (a.ts ? " TS" : "") + "</td><td>" + mmCF(a.tmin, a.tmax) + "</td></tr>"; }).join("") + "</table>";
    /* sea state */
    var seaP = D.pts.concat(D.sea).filter(function (p) { return p.m && aggSea(p, { t0: t0, t1: t1 }); }).slice(0, lim.sea);
    var sea = "<h3>" + bl("https://open-meteo.com/en/docs/marine-weather-api", "Sea state") + "</h3>" + (seaP.length ? '<table class="wxbt"><tr><th>Place</th><th>Max wave</th><th>Sea state</th><th>Period</th><th>Swell</th><th>Sea temp</th></tr>' +
      seaP.map(function (p) { var sa = aggSea(p, { t0: t0, t1: t1 }), dg = douglas(sa.wave); return "<tr><td>" + esc(p.name) + "</td><td>" + sa.wave.toFixed(1) + " m " + esc(compass(sa.dir)) + "</td><td>" + dg.n + " " + esc(dg.name) + "</td><td>" +
        (sa.per != null ? Math.round(sa.per) + " s" : "–") + "</td><td>" + (sa.swell != null ? sa.swell.toFixed(1) + " m" : "–") + "</td><td>" + degCF(sa.sst) + "</td></tr>"; }).join("") + "</table>"
      : '<p class="bm">' + (D.marErr ? "Marine forecast unavailable (" + esc(D.marErr) + ")." : "No sea in or next to the region.") + "</p>");
    /* air quality at the reference point */
    var aqh = "";
    if (D.aq) {
      var aqi = null, dust = null;
      D.aq.t.forEach(function (t, i) { if (t < t0 || t >= t1) return; var v = D.aq.v.us_aqi[i]; if (v != null && (aqi == null || v > aqi)) aqi = v; var d = D.aq.v.dust[i]; if (d != null && (dust == null || d > dust)) dust = d; });
      if (aqi != null) aqh = "<h3>" + bl("https://open-meteo.com/en/docs/air-quality-api", "Air quality") + '</h3><p class="bm">Worst US AQI at the reference point ' + Math.round(aqi) + " (" + aqiName(aqi) + ")" + (dust != null && dust >= 50 ? ", dust up to " + Math.round(dust) + " µg/m³ (can cut visibility)" : "") + ". CAMS model, not measured.</p>";
    }
    var imp = "<h3>Impacts at " + esc(ref.name) + "</h3>" + matrixHtml(A, D, "wxbm") + legendHtml() +
      (lim.thr === 0 ? '<p class="bm wxthr"><b>Generic planning thresholds, not doctrine.</b> Hover or tap a cell in the Weather view for each limit and the reason.</p>' :
      '<p class="bm wxthr"><b>Generic planning thresholds, not doctrine.</b> ' + THR.map(function (t) { return "<b>" + esc(t.short) + "</b> No-go: " + esc(t.red) + "; marginal: " + esc(t.amber) + "."; }).join(" ") + "</p>");
    o += '<div class="bcols"><div>' + sum + briefObs(ref, tz) + haz + "</div><div>" + spread + sea + aqh + "</div></div>" + fct + upw + lit + imp;
    o += '<footer>Forecast: Open-Meteo.com (CC BY 4.0), best-match blend of national weather models; marine and air quality: Open-Meteo (CC BY 4.0; air quality contains modified Copernicus Atmosphere Monitoring Service information). ' +
      "Ceilings are estimated from model cloud layers; visibility is the model&rsquo;s. Sun and moon computed, accurate to a minute or two. BMNT and EENT are nautical twilight (sun 12° below the horizon). " +
      "Warnings are the agencies&rsquo; statements as the app last read them. Times are Zulu / local (" + esc(tz) + ").</footer>" +
      (SRC.length ? '<div class="po bsrcs"><b>Sources.</b> ' + SRC.map(function (u, i) { return (i + 1) + " " + esc(u.replace(/^https?:\/\/(www\.)?/, "").slice(0, 70)); }).join(" · ") + "</div>" : "") + "</article>";
    return o;
  }
  /* observed now: the nearest airfield's METAR, decoded, and whether a TAF is in force, in one short paragraph, so the model brief starts from what is being reported */
  function avNone(ref) { return W.OSAP_EMPTY ? W.OSAP_EMPTY.why({ cant: "No airfield within " + AV_FAR + " km of " + ref.name + " sends weather reports (METAR or TAF), so there is no observation to show." }) : ""; }
  function briefObs(ref, tz) {
    var A = ST.av && ST.av.key === avRefKey(ref) ? ST.av : null, h = '<h3>Observed now, nearest airfield (METAR via NOAA AWC)</h3>';
    if (!A || A.busy) return h + '<p class="bm">Reading the nearest airfield reports…</p>';
    if (A.err) return h + '<p class="bm">Airfield reports could not be loaded (' + esc(A.err) + ").</p>";
    var s = A.list[0];
    if (!s) return h + avNone(ref);
    var m = s.m, f = s.f, old = m && Date.now() - m.t > 2 * 36e5;
    return h + '<p class="bm wxbobs"><b>' + esc(s.id) + "</b> " + esc(s.n || "") + ", " + Math.round(s.km) + " km " + bearing(ref.lat, ref.lon, s.la, s.lo) + " of " + esc(ref.name) +
      (A.far ? " (nearest; none within " + AV_NEAR + " km)" : "") + (m && m.cat ? ' <span class="avcat" style="background:' + (CATC[m.cat] || "#666") + '">' + esc(m.cat) + "</span>" : "") +
      (m ? ". METAR " + esc(zt(m.t, tz, true)) + ", " + esc(ageTxt(m.t)) + (old ? " (OLD)" : "") + ": " + esc(avDecoded(m)) + "." : ". No recent METAR.") +
      (f ? " TAF in force to " + esc(f.vt ? zt(f.vt, tz, true) : "?") + " (full text in the Weather view)." : "") + "</p>";
  }
  function aqiName(v) { return v <= 50 ? "good" : v <= 100 ? "moderate" : v <= 150 ? "unhealthy for sensitive groups" : v <= 200 ? "unhealthy" : v <= 300 ? "very unhealthy" : "hazardous"; }
  function fitBrief(D) {
    var lim = { hz: 3, warn: 4, pts: 7, sea: 3, light: 4 }, order = ["pts", "warn", "hz", "light", "sea", "pts", "warn", "hz", "pts", "light", "sea", "pts", "warn", "pts", "light"];
    var m = document.createElement("div"); m.className = "bmeasure"; document.body.appendChild(m);
    var html = briefHtml(D, lim);
    /* 218 mm of page per 186 mm of width: the print rules set the page about 8% taller than this measure, and US Letter is the shorter sheet */
    function fits() { var pg = m.querySelector(".bpage"); return !pg || pg.getBoundingClientRect().height <= m.getBoundingClientRect().width * 218 / 186; }
    for (var i = 0; i <= order.length; i++) {
      m.innerHTML = html;
      if (fits() || i === order.length) break;
      if (lim[order[i]] > 1) lim[order[i]]--; html = briefHtml(D, lim);
    }
    /* still too long (many time blocks): a smaller type size, down to 7.4 px */
    for (var fs = 8.2; !fits() && fs >= 7.39; fs -= 0.4) { html = html.replace(/<article class="bpage wxbp"( style="[^"]*")?/, '<article class="bpage wxbp" style="font-size:' + fs.toFixed(1) + 'px"'); m.innerHTML = html; }
    /* last resort: the full list of limits gives way to a pointer to the Weather view, where every cell explains itself */
    if (!fits()) { lim.thr = 0; var st = /<article class="bpage wxbp"( style="[^"]*")?/.exec(html); html = briefHtml(D, lim).replace(/<article class="bpage wxbp"/, st[0]); m.innerHTML = html; }
    m.parentNode.removeChild(m);
    return html;
  }
  function openBrief() {
    var el = document.getElementById("brief");
    if (!el) return;
    function page(html) { el.innerHTML = html; el.hidden = false; document.documentElement.classList.add("briefing"); el.scrollTop = 0; }
    function show(D) { avLoad(D.pts[0]); page(fitBrief(D)); }
    if (ST.data) return show(ST.data);
    /* while the forecast loads (and if it fails) the overlay says so, with Close and Try again, never an endless wait */
    var R = ST.R || region(), bar = '<div class="bbar noprint"><button type="button" class="refresh" data-wxb="close">Close</button></div>';
    page(bar + '<article class="bpage wxbp" id="wxb-page"><header><div><b>AXIOM OSAP</b> · Weather brief</div><h2>' + esc(R.name) + '</h2></header><p class="obs">Asking Open-Meteo for the model forecast…</p></article>');
    go().then(function (D) { if (document.getElementById("wxb-page")) show(D); }, function (e) {
      if (document.getElementById("wxb-page")) page(bar + '<article class="bpage wxbp" id="wxb-page"><header><div><b>AXIOM OSAP</b> · Weather brief</div><h2>' + esc(R.name) + '</h2></header><p class="obs"><span class="badge stale">FAILED</span> The forecast could not be loaded (' +
        esc(e && e.message || String(e)) + '). <button type="button" class="refresh" data-wxbrief="1">Try again</button></p></article>');
    });
  }
  /* a brief for a place chosen elsewhere: the drawn area ({area: true}) or a point ({lat, lon, name}) with the usual 25 km around it.
     The choice is remembered like any other Weather place, so the Weather view shows the same place afterwards. */
  function briefAt(o) {
    o = o || {};
    if (o.area) { if (!areaKey(lsGet("asap-area-" + cc()))) return false; setPlace({ k: "area" }); }
    else if (isFinite(o.lat) && isFinite(o.lon)) {
      var la = +(+o.lat).toFixed(4), lo = +(+o.lon).toFixed(4);
      setPlace({ k: "spot", lat: la, lon: lo, name: String(o.name || "").slice(0, 80) || (mgrs(la, lo) ? "Point " + mgrs(la, lo) : "Point " + ll(la, lo)), km: 25 });
    }
    ST.found = null; ST.data = null; ST.err = "";
    openBrief();
    return true;
  }
  function closeBrief() {
    var el = document.getElementById("brief");
    if (!el || !el.querySelector("#wxb-page,#wxr-page,#wxe-page,[data-wxb]")) return;
    chartPageStyle(false);
    el.hidden = true; el.innerHTML = ""; document.documentElement.classList.remove("briefing");
  }
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeBrief(); });

  /* ---------- the detailed weather report: several printed pages, opened from the Weather section ----------
     Extra requests at the reference point only: a 16-day daily outlook, three weather models side by side (to show how far they
     agree) and a longer air-quality run. Everything else comes from the brief's own data (D). */
  var DV = ["weather_code", "temperature_2m_max", "temperature_2m_min", "apparent_temperature_max", "apparent_temperature_min", "precipitation_sum", "precipitation_hours",
    "precipitation_probability_max", "wind_speed_10m_max", "wind_gusts_10m_max", "wind_direction_10m_dominant", "uv_index_max", "sunshine_duration"];
  var MODELS = [["ecmwf_ifs025", "ECMWF IFS"], ["gfs_seamless", "NOAA GFS"], ["icon_seamless", "DWD ICON"]];
  var MDV = ["temperature_2m_max", "temperature_2m_min", "precipitation_sum", "wind_gusts_10m_max"];
  var AQV = ["us_aqi", "pm2_5", "pm10", "dust", "ozone", "uv_index"];
  var XCACHE = {};
  function daily(j, vars, suffix) {
    var d = j && j.daily || {}, out = { t: (d.time || []).map(function (s) { return s * 1000; }), v: {} };
    vars.forEach(function (k) { out.v[k] = d[k + (suffix || "")] || []; });
    return out;
  }
  function loadExtras(D) {
    var ref = D.pts[0], key = D.R.key, c = XCACHE[key];
    if (c && c.at === D.at) return Promise.resolve(c);
    var q = coords([ref]) + "&timeformat=unixtime&timezone=auto&wind_speed_unit=kn";
    function soft(p) { return p.then(function (j) { return { ok: true, j: j }; }, function (e) { return { ok: false, err: e.message || String(e) }; }); }
    return Promise.all([
      soft(getJSON(OM + "?" + q + "&daily=" + DV.join(",") + "&forecast_days=16")),
      soft(getJSON(OM + "?" + q + "&daily=" + MDV.join(",") + "&models=" + MODELS.map(function (m) { return m[0]; }).join(",") + "&forecast_days=7")),
      soft(getJSON(OMA + "?" + coords([ref]) + "&hourly=" + AQV.join(",") + "&timeformat=unixtime&timezone=GMT&forecast_days=5"))
    ]).then(function (r) {
      var X = { at: D.at };
      X.d16 = r[0].ok ? daily(r[0].j, DV) : null; X.d16Err = r[0].ok ? "" : r[0].err;
      X.models = r[1].ok ? MODELS.map(function (m) { return { id: m[0], name: m[1], d: daily(r[1].j, MDV, "_" + m[0]) }; }).filter(function (m) { return m.d.v.temperature_2m_max.some(function (v) { return v != null; }); }) : [];
      X.modErr = r[1].ok ? "" : r[1].err;
      X.aq = r[2].ok ? series(asList(r[2].j)[0] || {}, AQV) : null; X.aqErr = r[2].ok ? "" : r[2].err;
      XCACHE[key] = X;
      return X;
    });
  }
  function num(v, d) { return v == null || !isFinite(v) ? "–" : (+v).toFixed(d || 0); }
  function hrsFrom(p, t0, t1) { var o = []; if (!p.h) return o; p.h.t.forEach(function (t, i) { if (t >= t0 && t < t1) o.push(i); }); return o; }
  function hourNow() { var n = Date.now(); return n - n % 36e5; }

  /* meteogram: 7 days at the reference point. Top: temperature, dew point, rain per hour. Bottom: wind, gusts, cloud cover. Plain SVG. */
  function meteogram(D, days, w) {
    var p = D.pts[0], t0 = hourNow(), t1 = t0 + days * DMS, ix = hrsFrom(p, t0, t1);
    if (ix.length < 6) return "";
    w = w || 760; var h1 = 150, h2 = 90, gap = 22, L0 = 34, R0 = 34, H = h1 + gap + h2 + 18, pw = w - L0 - R0;
    function X(t) { return L0 + (t - t0) / (t1 - t0) * pw; }
    function vals(k) { return ix.map(function (i) { return at(p, k, i); }); }
    var T = vals("temperature_2m"), Td = vals("dew_point_2m"), Pr = vals("precipitation"), Pp = vals("precipitation_probability"), Ws = vals("wind_speed_10m"), Wg = vals("wind_gusts_10m"),
      Wd = vals("wind_direction_10m"), Cc = vals("cloud_cover"), tt = ix.map(function (i) { return p.h.t[i]; });
    var tv = T.concat(Td).filter(function (v) { return v != null; }), tmn = Math.floor(Math.min.apply(0, tv) - 1), tmx = Math.ceil(Math.max.apply(0, tv) + 1);
    var pmx = Math.max(2, Math.ceil(Math.max.apply(0, Pr.map(function (v) { return v || 0; })))), wmx = Math.max(20, Math.ceil(Math.max.apply(0, Wg.concat(Ws).map(function (v) { return v || 0; })) / 10) * 10);
    function Yt(v) { return h1 - (v - tmn) / (tmx - tmn) * (h1 - 8) - 2; }
    function Yp(v) { return h1 - v / pmx * (h1 * 0.6); }
    function Yw(v) { return h1 + gap + h2 - v / wmx * (h2 - 6); }
    function line(a, Y, cls) {
      var d = "", pen = false;
      a.forEach(function (v, k) { if (v == null) { pen = false; return; } d += (pen ? "L" : "M") + X(tt[k]).toFixed(1) + "," + Y(v).toFixed(1); pen = true; });
      return '<path class="' + cls + '" d="' + d + '"/>';
    }
    var s = '<svg class="wxmg" viewBox="0 0 ' + w + " " + H + '" role="img" aria-label="' + days + '-day meteogram at ' + esc(p.name) + '">';
    /* day bands and labels (local days) */
    var mid = nextLocalMidnight(t0, D.tz);
    for (var dm = mid - DMS; dm < t1; dm += DMS) {
      var a = Math.max(t0, dm), b = Math.min(t1, dm + DMS);
      if (b <= a) continue;
      if (Math.round((dm - mid) / DMS) % 2 === 0) s += '<rect class="mgday" x="' + X(a).toFixed(1) + '" y="0" width="' + (X(b) - X(a)).toFixed(1) + '" height="' + (h1 + gap + h2) + '"/>';
      if (b - a > 6 * 36e5) s += '<text class="mglbl" x="' + ((X(a) + X(b)) / 2).toFixed(1) + '" y="' + (H - 4) + '" text-anchor="middle">' + esc(dayLbl(a + (b - a) / 2, D.tz)) + "</text>";
    }
    /* cloud cover as a grey band along the top of the wind panel */
    Cc.forEach(function (v, k) { if (v == null || v < 5) return; s += '<rect class="mgcloud" x="' + X(tt[k]).toFixed(1) + '" y="' + (h1 + gap - 10) + '" width="' + (pw / ix.length + 0.4).toFixed(2) + '" height="8" style="opacity:' + (v / 100 * 0.85).toFixed(2) + '"/>'; });
    /* rain bars, darker when the chance of rain is higher */
    Pr.forEach(function (v, k) { if (!v || v < 0.05) return; var y = Yp(v), pp = Pp[k]; s += '<rect class="mgrain" x="' + X(tt[k]).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + Math.max(1, pw / ix.length - 0.3).toFixed(2) + '" height="' + (h1 - y).toFixed(1) + '"' + (pp != null ? ' style="opacity:' + (0.35 + pp / 100 * 0.65).toFixed(2) + '"' : "") + "/>"; });
    /* grid lines and axes */
    for (var g = Math.ceil(tmn / 5) * 5; g <= tmx; g += 5) s += '<line class="mggrid" x1="' + L0 + '" x2="' + (w - R0) + '" y1="' + Yt(g).toFixed(1) + '" y2="' + Yt(g).toFixed(1) + '"/><text class="mgax" x="' + (L0 - 3) + '" y="' + (Yt(g) + 3).toFixed(1) + '" text-anchor="end">' + g + '°</text><text class="mgax" x="' + (w - R0 + 3) + '" y="' + (Yt(g) + 3).toFixed(1) + '">' + Math.round(cToF(g)) + "°</text>";
    s += '<text class="mgax mgr" x="' + (w - R0 - 3) + '" y="' + (Yp(pmx) - 2).toFixed(1) + '" text-anchor="end">' + pmx + " mm</text>";
    for (var gw = 0; gw <= wmx; gw += wmx / 2) s += '<line class="mggrid" x1="' + L0 + '" x2="' + (w - R0) + '" y1="' + Yw(gw).toFixed(1) + '" y2="' + Yw(gw).toFixed(1) + '"/><text class="mgax" x="' + (L0 - 3) + '" y="' + (Yw(gw) + 3).toFixed(1) + '" text-anchor="end">' + gw + "</text>";
    s += line(Td, Yt, "mgdew") + line(T, Yt, "mgtemp") + line(Wg, Yw, "mggust") + line(Ws, Yw, "mgwind");
    /* wind direction arrows every 6 hours (arrow points where the wind blows to) */
    ix.forEach(function (i, k) {
      if (k % 6 || Wd[k] == null || Ws[k] == null) return;
      var x = X(tt[k]), y = Yw(Ws[k]) - 9;
      s += '<g transform="translate(' + x.toFixed(1) + "," + Math.max(h1 + gap + 4, y).toFixed(1) + ") rotate(" + Math.round(Wd[k] + 180) + ')"><path class="mgarrow" d="M0,-5 L0,5 M-3,1 L0,5 L3,1"/></g>';
    });
    var nowX = X(Date.now()); if (nowX >= L0) s += '<line class="mgnow" x1="' + nowX.toFixed(1) + '" x2="' + nowX.toFixed(1) + '" y1="0" y2="' + (h1 + gap + h2) + '"/>';
    s += '<text class="mgax" x="' + L0 + '" y="10">°C</text><text class="mgax" x="' + (w - R0 + 3) + '" y="10">°F</text><text class="mgax" x="' + L0 + '" y="' + (h1 + gap - 12) + '">kt · cloud</text></svg>';
    s += '<div class="mgkey"><span class="k kt"></span>Temperature <span class="k kd"></span>Dew point <span class="k kr"></span>Rain per hour (darker = likelier) <span class="k kw"></span>Wind <span class="k kg"></span>Gusts <span class="k kc"></span>Cloud cover</div>';
    return s;
  }

  /* model agreement per day: spread between the three models, turned into a confidence word by fixed rules */
  function agreement(X, tz) {
    if (!X.models || X.models.length < 2) return null;
    var days = X.models[0].d.t.length, out = [];
    for (var i = 0; i < days; i++) {
      var row = { t: X.models[0].d.t[i], m: X.models.map(function (m) { return { name: m.name, tx: m.d.v.temperature_2m_max[i], tn: m.d.v.temperature_2m_min[i], pr: m.d.v.precipitation_sum[i], g: m.d.v.wind_gusts_10m_max[i] }; }) };
      function spread(k) { var v = row.m.map(function (x) { return x[k]; }).filter(function (x) { return x != null; }); return v.length > 1 ? Math.max.apply(0, v) - Math.min.apply(0, v) : null; }
      var st = spread("tx"), sg = spread("g"), prs = row.m.map(function (x) { return x.pr; }).filter(function (x) { return x != null; });
      var wet = prs.filter(function (v) { return v >= 1; }).length, rainSplit = wet > 0 && wet < prs.length, bigSplit = prs.some(function (v) { return v >= 10; }) && prs.some(function (v) { return v < 1; });
      var score = 0;
      if (st != null) score += st > 4 ? 2 : st > 2 ? 1 : 0;
      if (sg != null) score += sg > 20 ? 2 : sg > 10 ? 1 : 0;
      score += bigSplit ? 2 : rainSplit ? 1 : 0;
      row.st = st; row.sg = sg; row.rain = !prs.length ? "–" : wet === prs.length ? "all wet" : wet === 0 ? "all dry" : wet + " of " + prs.length + " wet";
      row.conf = score >= 3 ? "Low" : score >= 1 ? "Medium" : "High";
      out.push(row);
    }
    return out;
  }

  function reportHtml(D, X) {
    var R = D.R, ref = D.pts[0], tz = D.tz, now = Date.now(), H = hazards(R), A72 = analyse(D, "h72"), A7 = analyse(D, "d7");
    var SRC = [];
    function src(url) { var n = SRC.indexOf(url); if (n < 0) { SRC.push(url); n = SRC.length - 1; } return '<sup class="po">' + (n + 1) + "</sup>"; }
    function bl(url, html) { return url ? '<a class="bl" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + html + "</a>" + src(url) : html; }
    function page(n, title, body) {
      return '<article class="bpage wxbp wxrp"' + (n === 1 ? ' id="wxr-page"' : "") + "><header><div><b>AXIOM OSAP</b> · Detailed weather report · page " + n + "</div>" +
        (n === 1 ? "<h2>" + esc(R.name) + "</h2><div>Compiled " + esc(zt(now, tz, true)) + ". Reference point " + esc(ref.name) + " " + esc(mgrs(ref.lat, ref.lon) || ll(ref.lat, ref.lon)) +
          ". Times Zulu / local (" + esc(tz) + ", " + esc(offLbl(D)) + ").</div>" : "<h2>" + esc(title) + "</h2><div>" + esc(R.name) + "</div>") + "</header>" + body + "</article>";
    }
    var o = '<div class="bbar noprint"><button type="button" class="refresh primary" data-wxb="print">Export PDF</button> <button type="button" class="refresh" data-wxb="close">Close</button> ' +
      '<button type="button" class="refresh" data-wxbrief="1">One-page brief</button> <span class="obs">Four pages on A4 or Letter. Export PDF opens the print dialog: choose &ldquo;Save as PDF&rdquo;.</span></div>';

    /* page 1: summary, warnings, meteogram, 72 h impacts */
    var hz = [];
    H.storms.forEach(function (s) { var b = s.best; hz.push("<tr><td>Tropical cyclone</td><td class=\"w\">" + bl(b.url, esc((b.cat ? b.cat + " " : "") + s.name)) + ' <span class="bm">' + esc(b.agency) + (b.km ? ", forecast track within about " + Math.round(b.km) + " km" : ", forecast track crosses the region") + "</span></td></tr>"); });
    H.gdacs.forEach(function (e) { hz.push("<tr><td>GDACS " + esc(e.alert || "") + "</td><td class=\"w\">" + bl(e.url, esc(e.name)) + ' <span class="bm">' + esc([e.from ? e.from.slice(0, 10) : "", e.to ? "to " + e.to.slice(0, 10) : ""].join(" ")) + "</span></td></tr>"); });
    H.pdc.forEach(function (i) { hz.push("<tr><td>PDC hazard</td><td class=\"w\">" + bl(i.u, esc(i.t)) + ' <span class="bm">' + esc(i.d ? i.d.replace("T", " ") + " (as published)" : "") + "</span></td></tr>"); });
    H.warn.forEach(function (i) { hz.push("<tr><td>" + esc(i.agency) + "</td><td class=\"w\">" + bl(i.link || i.feed, esc(i.title_en || i.title)) + ' <span class="bm">' + esc(i.date && W.OSAP_TIME ? W.OSAP_TIME.asofT(i.date) : "") + (i.mt ? ", machine translated" : "") + "</span>" + (W.OSAP_ORIG ? W.OSAP_ORIG.ofItem(i) : "") + "</td></tr>"); });
    var p1 = '<p class="bwarn">Model forecast (Open-Meteo), not an official forecast and not observed. Official warnings take precedence. Summary and confidence words are made by fixed rules from the numbers, not by a forecaster or AI. Impact colors use generic planning thresholds, not doctrine. Not analyst-approved.</p>' +
      "<h3>Next 72 hours</h3><p class=\"wxsum\">" + esc(synopsis(A72, D)) + "</p>" +
      "<h3>Next 7 days</h3><p class=\"wxsum\">" + esc(synopsis(A7, D).replace(/^At [^,]+, /, "")) + "</p>" +
      "<h3>Warnings, cyclones and floods (" + hz.length + ")</h3>" + (hz.length ? '<table class="btwo wxhz">' + hz.join("") + "</table>" : hazNone(H)) +
      "<h3>" + bl("https://open-meteo.com/", "7-day meteogram at " + esc(ref.name)) + "</h3>" + meteogram(D, 7) +
      "<h3>Impacts at " + esc(ref.name) + ", next 72 hours</h3>" + matrixHtml(A72, D, "wxbm") + legendHtml();

    /* page 2: hour by hour, next 48 hours, at the reference point */
    var t0 = hourNow(), ix = hrsFrom(ref, t0, t0 + 48 * 36e5);
    var hr = '<table class="wxbt wxhr"><tr><th>Z</th><th>Local</th><th>Weather</th><th>Cloud L/M/H %</th><th>Ceiling</th><th>Vis</th><th>°C/°F</th><th>Dew °C/°F</th><th>RH</th><th>Feels °C/°F</th><th>Rain mm</th><th>Chance</th><th>Wind kt</th><th>850 hPa</th><th>CAPE</th><th>hPa</th></tr>' +
      ix.map(function (i) {
        var t = ref.h.t[i], code = at(ref, "weather_code", i), T = at(ref, "temperature_2m", i), rh = at(ref, "relative_humidity_2m", i), ws = at(ref, "wind_speed_10m", i), wg = at(ref, "wind_gusts_10m", i);
        var hi = heatIndex(T, rh), wc = windChill(T, ws), feel = hi != null ? hi : wc != null ? wc : at(ref, "apparent_temperature", i), c = ceilingFt(ref, i), ts = tsState(ref, i);
        var loc = (zt(t, tz).split(" / ")[1] || "").replace(/ \S+$/, "");
        var cl = (ts ? "hot " : "") + (loc === "00:00" ? "wxday" : "");
        return "<tr" + (cl ? ' class="' + cl.trim() + '"' : "") + "><td>" + esc(zOnly(t)) + "</td><td>" + esc(loc) + "</td><td>" + esc(WMOA[code] || (WMO[code] || "")) + (/TS/.test(WMOA[code] || "") ? "" : ts === 1 ? " TS?" : ts === 2 ? " TS" : "") + "</td><td>" +
          num(at(ref, "cloud_cover_low", i)) + "/" + num(at(ref, "cloud_cover_mid", i)) + "/" + num(at(ref, "cloud_cover_high", i)) + "</td><td>" + esc(c != null ? ft(c) : "–") + "</td><td>" + esc(vis(at(ref, "visibility", i))) + "</td><td>" +
          pairCF(T) + "</td><td>" + pairCF(at(ref, "dew_point_2m", i)) + "</td><td>" + num(rh) + "</td><td>" + pairCF(feel) + "</td><td>" + num(at(ref, "precipitation", i), 1) + "</td><td>" + (at(ref, "precipitation_probability", i) != null ? num(at(ref, "precipitation_probability", i)) + "%" : "–") + "</td><td>" +
          esc(dir3(at(ref, "wind_direction_10m", i)) + "/" + num(ws)) + (wg != null && ws != null && wg >= ws + 10 ? "G" + num(wg) : "") + "</td><td>" + esc(dir3(at(ref, "wind_direction_850hPa", i)) + "/" + num(at(ref, "wind_speed_850hPa", i))) + "</td><td>" + num(at(ref, "cape", i)) + "</td><td>" + num(at(ref, "pressure_msl", i)) + "</td></tr>";
      }).join("") + "</table>";
    var p2 = (ix.length ? hr : '<p class="bm">No hourly forecast returned.</p>') +
      '<p class="bm">Ceiling is estimated from the model&rsquo;s cloud layers (lowest at 60% cover or more), not observed. Feels is the heat index above 27°C / 81°F, wind chill below 10°C / 50°F, otherwise the model&rsquo;s apparent temperature. TS thunderstorm (TS? possible), from model weather code, CAPE and lifted index. 850 hPa is about 5,000 ft. Rows shaded: thunderstorm risk.</p>';

    /* page 3: 16-day outlook and model agreement */
    var d16 = X.d16, rows16 = "";
    if (d16 && d16.t.length) {
      rows16 = '<table class="wxbt"><tr><th>Day (local)</th><th>Weather</th><th>Max / min</th><th>Feels max</th><th>Rain mm</th><th>Rain hours</th><th>Chance</th><th>Wind / gust kt</th><th>From</th><th>UV</th><th>Sun h</th></tr>' +
        d16.t.map(function (t, i) {
          var v = function (k) { return d16.v[k][i]; }, g = v("wind_gusts_10m_max"), wet = (v("precipitation_sum") || 0) >= 10 || (v("precipitation_probability_max") || 0) >= 80;
          return "<tr" + (g != null && g >= 34 || wet ? ' class="hot"' : "") + "><td>" + esc(dayLbl(t + DMS / 2, tz)) + (i >= 10 ? " *" : "") + "</td><td>" + esc(WMO[v("weather_code")] || "–") + "</td><td>" + mmCF(v("temperature_2m_max"), v("temperature_2m_min")) +
            "</td><td>" + esc(degCF(v("apparent_temperature_max"))) + "</td><td>" + num(v("precipitation_sum"), 1) + "</td><td>" + num(v("precipitation_hours")) + "</td><td>" + (v("precipitation_probability_max") != null ? num(v("precipitation_probability_max")) + "%" : "–") +
            "</td><td>" + num(v("wind_speed_10m_max")) + " / " + num(g) + "</td><td>" + esc(compass(v("wind_direction_10m_dominant"))) + "</td><td>" + num(v("uv_index_max")) + "</td><td>" + (v("sunshine_duration") != null ? num(v("sunshine_duration") / 3600, 1) : "–") + "</td></tr>";
        }).join("") + "</table>" + '<p class="bm">* Days 11 to 16 have low skill; use them for trends only. Shaded: gusts 34 kt or more, or 10 mm of rain or an 80% chance.</p>';
    } else rows16 = '<p class="bm">16-day outlook unavailable' + (X.d16Err ? " (" + esc(X.d16Err) + ")" : "") + ".</p>";
    var AG = agreement(X, tz), agh;
    if (AG) {
      agh = '<table class="wxbt"><tr><th>Day</th>' + X.models.map(function (m) { return "<th>" + esc(m.name) + "<br>max/min · rain · gust</th>"; }).join("") + "<th>Spread</th><th>Confidence</th></tr>" +
        AG.map(function (r) {
          return "<tr><td>" + esc(dayLbl(r.t + DMS / 2, tz)) + "</td>" + r.m.map(function (x) { return "<td>" + mmCF(x.tx, x.tn) + " · " + num(x.pr, 1) + " · " + num(x.g) + "</td>"; }).join("") +
            "<td>" + (r.st != null ? num(r.st, 1) + "°C / " + num(r.st * 9 / 5, 1) + "°F" : "–") + ", " + (r.sg != null ? num(r.sg) + " kt" : "–") + ", " + esc(r.rain) + '</td><td class="wxconf wxc' + r.conf.charAt(0) + '">' + r.conf + "</td></tr>";
        }).join("") + "</table>" +
        '<p class="bm">Confidence by fixed rules: High when the models are within 2°C (4°F) on the day&rsquo;s maximum and 10 kt on gusts and agree on wet or dry; Low when they differ by more than 4°C (7°F) or 20 kt, or one model has 10 mm or more where another is dry; Medium otherwise.</p>';
    } else agh = '<p class="bm">Model comparison unavailable' + (X.modErr ? " (" + esc(X.modErr) + ")" : "") + ".</p>";
    var p3 = "<h3>" + bl("https://open-meteo.com/en/docs", "16-day outlook at " + esc(ref.name)) + "</h3>" + rows16 +
      "<h3>" + bl("https://open-meteo.com/en/docs", "How far the weather models agree, next 7 days") + "</h3>" + agh;

    /* page 4: across the region by day, sea, air, light, upper winds */
    var mid0 = nextLocalMidnight(now, tz) - DMS, dayB = [0, 1, 2].map(function (k) { var a = Math.max(now, mid0 + k * DMS); return { t0: a, t1: mid0 + (k + 1) * DMS }; });
    var reg = '<table class="wxbt"><tr><th>Place</th>' + dayB.map(function (b) { return "<th>" + esc(dayLbl(b.t0 + 36e5, tz)) + "<br>temp<br>rain · gust · vis</th>"; }).join("") + "</tr>" +
      D.pts.map(function (p) {
        return "<tr><td>" + esc(p.name) + (p.ref ? " (ref)" : "") + "</td>" + dayB.map(function (b) {
          var a = agg(p, b); if (!a) return "<td>–</td>";
          return "<td" + (a.ts ? ' class="hot"' : "") + ">" + mmCF(a.tmin, a.tmax) + "<br>" + esc(prStr(a)) + " · " + (a.gust != null ? Math.round(a.gust) : "–") + " · " + esc(vis(a.vis)) + (a.ts ? " · TS" : "") + "</td>";
        }).join("") + "</tr>";
      }).join("") + "</table>";
    var seaP = D.pts.concat(D.sea).filter(function (p) { return p.m && p.m.v.wave_height.some(function (v) { return v != null; }); }).slice(0, 4), seaH;
    if (seaP.length) {
      var sd = []; for (var k = 0; k < 7; k++) sd.push({ t0: Math.max(now, mid0 + k * DMS), t1: mid0 + (k + 1) * DMS });
      seaH = '<table class="wxbt"><tr><th>Place</th>' + sd.map(function (b) { return "<th>" + esc(dayLbl(b.t0 + 36e5, tz)) + "</th>"; }).join("") + "</tr>" +
        seaP.map(function (p) {
          return "<tr><td>" + esc(p.name) + "</td>" + sd.map(function (b) { var s = aggSea(p, b); if (!s) return "<td>–</td>"; var dg = douglas(s.wave); return "<td" + (dg.n >= 5 ? ' class="hot"' : "") + ">" + s.wave.toFixed(1) + " m SS" + dg.n + "<br>" + esc(compass(s.dir)) + (s.per != null ? " " + Math.round(s.per) + " s" : "") + (s.sst != null ? "<br>" + degCF(s.sst) : "") + "</td>"; }).join("") + "</tr>";
        }).join("") + "</table><p class=\"bm\">Highest wave of the day (significant height), direction it comes from, period, Douglas sea state, sea surface temperature. Shaded: sea state 5 (rough) or more.</p>";
    } else seaH = '<p class="bm">' + (D.marErr ? "Marine forecast unavailable (" + esc(D.marErr) + ")." : "No sea in or next to the region.") + "</p>";
    var aqH = "";
    if (X.aq && X.aq.t.length) {
      var ad = []; for (var k2 = 0; k2 < 5; k2++) ad.push({ t0: Math.max(now, mid0 + k2 * DMS), t1: mid0 + (k2 + 1) * DMS });
      var mx = function (b, key) { var m = null; X.aq.t.forEach(function (t, i) { if (t < b.t0 || t >= b.t1) return; var v = X.aq.v[key][i]; if (v != null && (m == null || v > m)) m = v; }); return m; };
      aqH = '<table class="wxbt"><tr><th>Day</th><th>US AQI</th><th>PM2.5</th><th>PM10</th><th>Dust</th><th>Ozone</th><th>UV max</th></tr>' + ad.map(function (b) {
        var aqi = mx(b, "us_aqi");
        return "<tr" + (aqi != null && aqi > 150 ? ' class="hot"' : "") + "><td>" + esc(dayLbl(b.t0 + 36e5, tz)) + "</td><td>" + (aqi != null ? Math.round(aqi) + " " + esc(aqiName(aqi)) : "–") + "</td><td>" + num(mx(b, "pm2_5")) + "</td><td>" + num(mx(b, "pm10")) + "</td><td>" + num(mx(b, "dust")) + "</td><td>" + num(mx(b, "ozone")) + "</td><td>" + num(mx(b, "uv_index"), 1) + "</td></tr>";
      }).join("") + '</table><p class="bm">Daily highest at the reference point; particles and ozone in µg/m³. CAMS model, not measured.</p>';
    } else aqH = '<p class="bm">Air-quality forecast unavailable' + (X.aqErr ? " (" + esc(X.aqErr) + ")" : "") + ".</p>";
    var lr = lightRows(ref, tz, 7);
    var lit = '<table class="wxbt"><tr><th>Day (local)</th><th>BMNT</th><th>Sunrise</th><th>Sunset</th><th>EENT</th><th>Moonrise</th><th>Moonset</th><th>Moon lit</th></tr>' +
      lr.map(function (x) { return "<tr><td>" + esc(x.day) + "</td><td>" + clk(x.st.bmnt, tz) + "</td><td>" + clk(x.st.rise, tz) + "</td><td>" + clk(x.st.set, tz) + "</td><td>" + clk(x.st.eent, tz) + "</td><td>" + clk(x.mr.rise, tz) + "</td><td>" + clk(x.mr.set, tz) + "</td><td>" + Math.round(x.il.frac * 100) + "% " + (x.il.waxing ? "waxing" : "waning") + "</td></tr>"; }).join("") + "</table>";
    var ub = A72.blocks;
    var upw = '<table class="wxbt"><tr><th>Level</th>' + ub.map(function (r) { return "<th>" + blkHead(r.b, tz, true) + "</th>"; }).join("") + "</tr>" +
      [["850 hPa, 5,000 ft", 0], ["700 hPa, 10,000 ft", 1], ["500 hPa, 18,000 ft", 2], ["300 hPa, 30,000 ft", 3]].map(function (L2) {
        return "<tr><td>" + L2[0] + "</td>" + ub.map(function (r) { var u = r.ref.up[L2[1]]; return "<td>" + (u.s != null ? dir3(u.d) + "/" + Math.round(u.s) : "–") + "</td>"; }).join("") + "</tr>";
      }).join("") + "<tr><td>Freezing level MSL</td>" + ub.map(function (r) { return "<td>" + (r.ref.fzl != null ? esc(ft(r.ref.fzl * M2FT)) : "–") + "</td>"; }).join("") + "</tr></table>";
    var p4 = "<h3>Across the region, next 3 days</h3>" + reg + "<h3>" + bl("https://open-meteo.com/en/docs/marine-weather-api", "Sea, next 7 days") + "</h3>" + seaH +
      "<h3>" + bl("https://open-meteo.com/en/docs/air-quality-api", "Air quality and UV") + "</h3>" + aqH + "<h3>Light at the reference point</h3>" + lit +
      "<h3>Upper winds (°/kt) and freezing level, next 72 hours</h3>" + upw +
      '<footer>Forecast: Open-Meteo.com (CC BY 4.0), best-match blend of national weather models; model comparison: ECMWF IFS, NOAA GFS and DWD ICON through Open-Meteo; marine and air quality: Open-Meteo (CC BY 4.0; air quality contains modified Copernicus Atmosphere Monitoring Service information). Sun and moon computed. BMNT and EENT are nautical twilight. Warnings are the agencies&rsquo; statements as the app last read them.</footer>' +
      (SRC.length ? '<div class="po bsrcs"><b>Sources.</b> ' + SRC.map(function (u, i) { return (i + 1) + " " + esc(u.replace(/^https?:\/\/(www\.)?/, "").slice(0, 70)); }).join(" · ") + "</div>" : "");
    return o + page(1, "", p1) + page(2, "Hour by hour, next 48 hours at " + ref.name, p2) + page(3, "16-day outlook and model agreement", p3) + page(4, "Region, sea, air, light and upper winds", p4);
  }
  function openReport() {
    var el = document.getElementById("brief");
    if (!el) return;
    function show(D) {
      el.innerHTML = '<div class="bbar noprint"><button type="button" class="refresh" data-wxb="close">Close</button> <span class="obs">Building the detailed report…</span></div>';
      el.hidden = false; document.documentElement.classList.add("briefing"); el.scrollTop = 0;
      loadExtras(D).then(function (X) { if (!el.hidden) { el.innerHTML = reportHtml(D, X); el.scrollTop = 0; } });
    }
    if (ST.data) show(ST.data); else go().then(show, function () {});
  }

  /* ---------- 5-day forecast chart ----------
     The layout military weather portals print for a training or operating area: each local day split into night (00-12) and day
     (12-24) halves with temperatures, winds, crosswind on a runway, sky, density and pressure altitude, sun and moon times and night
     illumination, then hour-by-hour mission impact bars. Filled from the brief's own Open-Meteo forecast at the reference point:
     model output, not observed and not an official forecast. One landscape page. */
  var RWYK = "osap-wx-rwy";
  function rwyNum() { var v = +lsGet(RWYK); return v >= 1 && v <= 36 ? Math.round(v) : 36; }
  function rwyName(n) { var a = (n - 1) % 18 + 1; return ("0" + a).slice(-2) + "/" + (a + 18); }
  function locHM(ms, tz) {
    try { var p = {}; new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; }); return p.hour + ":" + p.minute; }
    catch (e) { return new Date(ms).toISOString().slice(11, 16); }
  }
  function locHour(ms, tz) { return +locHM(ms, tz).slice(0, 2); }
  function dateYY(ms, tz) { try { return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit", timeZone: tz }).toUpperCase(); } catch (e) { return new Date(ms).toISOString().slice(0, 10); } }
  function hm(ms, tz) { return ms == null || !isFinite(ms) ? "none" : locHM(ms, tz); }
  /* pressure altitude from the model's sea-level pressure (about 27 ft per hPa below standard) and the ground height; density altitude by
     the usual rule (120 ft for every °C above the standard atmosphere at that pressure altitude) */
  function paFt(p, i) { var q = at(p, "pressure_msl", i); return q == null ? null : (p.elev || 0) * M2FT + (1013.25 - q) * 27; }
  function daFt(p, i) { var pa = paFt(p, i), t = at(p, "temperature_2m", i); return pa == null || t == null ? null : pa + 120 * (t - (15 - 1.98 * pa / 1000)); }
  function sunAlt(ms, lat, lon) {
    var d = jd(ms), c = sunEq(d), H = AR * (280.16 + 360.9856235 * d) + AR * lon - c.ra, phi = AR * lat;
    return Math.asin(Math.sin(phi) * Math.sin(c.dec) + Math.cos(phi) * Math.cos(c.dec) * Math.cos(H)) / AR;
  }
  /* Pasquill stability class (Turner's table): daytime by sun height and cloud, night by cloud, both by wind. A-C unstable, D neutral,
     E-F stable (an inversion: a release stays concentrated and drifts far downwind) */
  function stability(p, i) {
    var kt = at(p, "wind_speed_10m", i), cc = at(p, "cloud_cover", i), ms = kt == null ? null : kt * 0.5144;
    if (ms == null) return null;
    var w = ms < 2 ? 0 : ms < 3 ? 1 : ms < 5 ? 2 : ms < 6 ? 3 : 4, alt = sunAlt(p.h.t[i], p.lat, p.lon);
    if (alt > 0) {
      var ins = alt > 60 ? 0 : alt > 35 ? 1 : alt > 15 ? 2 : 3;
      if (cc != null && cc >= 85 && ins < 3) ins++;
      if (ins === 3) return "D";
      return [["A", "A", "B"], ["A", "B", "C"], ["B", "B", "C"], ["C", "C", "D"], ["C", "D", "D"]][w][ins];
    }
    return (cc != null && cc >= 50) ? ["E", "E", "D", "D", "D"][w] : ["F", "F", "E", "D", "D"][w];
  }
  /* mission rows: generic planning thresholds (red, amber), same keys as the impact table above. Not doctrine, not any unit's limits. */
  var CHR = [
    ["halo", "HALO / HAHO", "Military free fall", { wind: 18, gust: 23, ceil: 2500, vis: 1600, ts: 1, frz: 1 }, { wind: 14, gust: 18, ceil: 5000, vis: 4800, ts: 1 }],
    ["sl", "Static line", "Static-line parachuting", { wind: 13, gust: 18, ceil: 1000, vis: 1600, ts: 1 }, { wind: 10, gust: 15, ceil: 1500, vis: 4800, ts: 1 }],
    ["rw", "Rotary wing", "Rotary wing, medium (Black Hawk class)", { ceil: 500, vis: 1600, gust: 35, ts: 1, frz: 1 }, { ceil: 1000, vis: 4800, gust: 25, ts: 1, tmax: 35 }],
    ["fw", "Fixed wing", "Fixed wing, medium transport (IFR)", { ceil: 200, vis: 800, gust: 35, ts: 1 }, { ceil: 1000, vis: 4800, gust: 25, ts: 1, frz: 1 }],
    ["gnd", "Ground ops", "Ground maneuver and dismounted troops", { gust: 50, vis: 200, pr24: 40, hi: 41, wc: -28 }, { gust: 35, vis: 1000, pr24: 20, hi: 32, wc: -10, ts: 1 }],
    ["isr", "ISR", "Drones (Group 3) and EO sensors", { wind: 25, gust: 30, prh: 4, ceil: 500, vis: 1000, ts: 1, frz: 1 }, { wind: 18, gust: 22, prh: 1, ceil: 1500, vis: 3000, ts: 1 }],
    ["nbc", "NBC ops", "Chemical or biological release: air stability and wind", null, null]
  ];
  var LETTER = { ts: "T", frz: "I", ceil: "C", vis: "V", wind: "W", gust: "W", prh: "P", pr24: "P", sn: "P", hi: "H", wc: "H", tmax: "H" };
  function limKey(w, L, red) {
    for (var n = 0; n < LIM_ORDER.length; n++) {
      var k = LIM_ORDER[n], x = L[k]; if (x == null) continue;
      if (k === "ts") { if (red ? w.ts === 2 : w.ts) return k; continue; }
      if (k === "frz") { if (frz(w.code)) return k; continue; }
      var op = limOp(k); if (op === "<" ? lt(w[k], x) : op === "<=" ? le(w[k], x) : ge(w[k], x)) return k;
    }
    return null;
  }
  function hourW(p, i) {
    var t = at(p, "temperature_2m", i), ws = at(p, "wind_speed_10m", i), pr24 = 0;
    for (var j = Math.max(0, i - 23); j <= i; j++) pr24 += at(p, "precipitation", j) || 0;
    return { wind: ws, gust: at(p, "wind_gusts_10m", i), ceil: ceilingFt(p, i), vis: at(p, "visibility", i), ts: tsState(p, i), code: at(p, "weather_code", i),
      prh: at(p, "precipitation", i), pr24: pr24, hi: heatIndex(t, at(p, "relative_humidity_2m", i)), wc: windChill(t, ws), tmax: t };
  }
  function rateHour(row, p, i) {
    var w = hourW(p, i);
    if (row[0] === "nbc") {
      var s = stability(p, i);
      if (s === "E" || s === "F") return [2, "S", "stable air (Pasquill " + s + ")"];
      if (w.wind != null && w.wind >= 20) return [1, "W", "wind " + Math.round(w.wind) + " kt"];
      if (s === "D") return [1, "S", "neutral air (Pasquill D)"];
      return s ? [0, "", "unstable air (Pasquill " + s + ")"] : [-1, "", ""];
    }
    var k = limKey(w, row[3], true); if (k) return [2, LETTER[k], why(w, limConds(row[3], true))];
    k = limKey(w, row[4], false); if (k) return [1, LETTER[k], why(w, limConds(row[4], false))];
    return [0, "", ""];
  }
  /* the local days the chart covers: from today, or from tomorrow once it is evening (as the portals do) */
  function chartDays(tz, n) {
    var now = Date.now(), m = nextLocalMidnight(now, tz) - DMS;
    if (locHour(now, tz) >= 18) m += DMS;
    var out = [];
    for (var k = 0; k < n; k++) { var e = nextLocalMidnight(m + 36e5, tz); out.push({ t0: m, t1: e }); m = e; }
    return out;
  }
  function idxIn(p, t0, t1) { var o = []; p.h.t.forEach(function (t, i) { if (t >= t0 && t < t1) o.push(i); }); return o; }
  var ICO = {
    sun: '<circle cx="20" cy="18" r="8" fill="#f9a825" stroke="#e65100" stroke-width="1"/>' + [0, 45, 90, 135, 180, 225, 270, 315].map(function (a) { return '<line x1="20" y1="5" x2="20" y2="8" stroke="#f9a825" stroke-width="2" transform="rotate(' + a + ' 20 18)"/>'; }).join(""),
    moon: '<path d="M24 8a10 10 0 1 0 6 16a8 8 0 1 1 -6 -16z" fill="#fff59d" stroke="#9e9d24" stroke-width="1"/>',
    cloud: '<path d="M10 30h22a6 6 0 0 0 0-12a8 8 0 0 0-15-2a6 6 0 0 0-7 14z" fill="#eceff1" stroke="#78909c" stroke-width="1.2"/>',
    dark: '<path d="M10 30h22a6 6 0 0 0 0-12a8 8 0 0 0-15-2a6 6 0 0 0-7 14z" fill="#90a4ae" stroke="#546e7a" stroke-width="1.2"/>',
    rain: '<path d="M14 33l-2 5M21 33l-2 5M28 33l-2 5" stroke="#1565c0" stroke-width="2" stroke-linecap="round"/>',
    snow: '<g fill="#1565c0"><circle cx="13" cy="35" r="1.6"/><circle cx="20" cy="37" r="1.6"/><circle cx="27" cy="35" r="1.6"/></g>',
    bolt: '<path d="M22 30l-5 7h4l-3 6 8-9h-4l3-4z" fill="#f9a825" stroke="#e65100" stroke-width=".8"/>',
    fog: '<path d="M8 34h26M10 38h22M12 42h18" stroke="#78909c" stroke-width="2" stroke-linecap="round"/>'
  };
  function icon(code, cover, day) {
    var s = "", body = day ? ICO.sun : ICO.moon;
    if (code === 45 || code === 48) s = ICO.cloud + ICO.fog;
    else if (code != null && code >= 95) s = ICO.dark + ICO.rain + ICO.bolt;
    else if (code != null && (code >= 71 && code <= 77 || code === 85 || code === 86)) s = ICO.dark + ICO.snow;
    else if (code != null && code >= 51) s = ICO.dark + ICO.rain;
    else if (cover != null && cover >= 85) s = ICO.dark;
    else if (cover != null && cover >= 35) s = '<g transform="translate(-5 -4)">' + body + "</g>" + ICO.cloud;
    else s = body;
    return '<svg class="wxcico" viewBox="0 0 40 44" width="40" height="44" aria-hidden="true">' + s + "</svg>";
  }
  function arrow(dir) {
    if (dir == null) return "";
    return '<svg class="wxcarr" viewBox="-12 -12 24 24" width="22" height="22" aria-hidden="true"><g transform="rotate(' + Math.round(dir + 180) + ')"><path d="M-3.5 -9h7v8h4.5l-8 10-8-10h4.5z" fill="#26c6da" stroke="#00838f" stroke-width="1"/></g></svg>';
  }
  function half(D, t0, t1) {
    var p = D.pts[0], ix = idxIn(p, t0, t1); if (!ix.length) return null;
    var o = { pr: 0, tmin: null, tmax: null, iMin: null, iMax: null, ws: null, gs: null, xw: null, hi: null, wc: null, dust: null, cov: 0, nc: 0, cs: [], vs: [], da: null, pa: null, code: null, codes: {} };
    var dirs = [], spd = [], R = rwyNum() * 10;
    ix.forEach(function (i) {
      o.pr += at(p, "precipitation", i) || 0;
      var t = at(p, "temperature_2m", i);
      if (t != null && (o.tmin == null || t < o.tmin)) { o.tmin = t; o.iMin = i; }
      if (t != null && (o.tmax == null || t > o.tmax)) { o.tmax = t; o.iMax = i; }
      var ws = at(p, "wind_speed_10m", i), wd = at(p, "wind_direction_10m", i), g = at(p, "wind_gusts_10m", i);
      if (ws != null && (o.ws == null || ws > o.ws)) o.ws = ws; if (g != null && (o.gs == null || g > o.gs)) o.gs = g;
      dirs.push(wd); spd.push(ws);
      if (ws != null && wd != null) { var x = Math.abs(ws * Math.sin((wd - R) * AR)); if (o.xw == null || x > o.xw) o.xw = x; }
      var h = heatIndex(t, at(p, "relative_humidity_2m", i)); if (h != null && (o.hi == null || h > o.hi)) o.hi = h;
      var c = windChill(t, ws); if (c != null && (o.wc == null || c < o.wc)) o.wc = c;
      var cv = at(p, "cloud_cover", i); if (cv != null) { o.cov += cv; o.nc++; }
      var ce = ceilingFt(p, i); if (ce != null) o.cs.push(ce);
      var v = at(p, "visibility", i); if (v != null) o.vs.push(v);
      var da = daFt(p, i), pa = paFt(p, i); if (da != null && (o.da == null || da > o.da)) o.da = da; if (pa != null && (o.pa == null || pa > o.pa)) o.pa = pa;
      var code = at(p, "weather_code", i); if (code != null) { if (code > 3 && wxRank(code) > wxRank(o.code)) o.code = code; o.codes[code] = (o.codes[code] || 0) + 1; }
    });
    /* a weather code (fog, rain, storms) shows when it lasts 2 hours or more; otherwise the commonest sky */
    if (o.code != null && o.codes[o.code] < 2 && o.code < 95) o.code = null;
    if (o.code == null) o.code = +Object.keys(o.codes).sort(function (a, b) { return o.codes[b] - o.codes[a]; })[0];
    o.cov = o.nc ? o.cov / o.nc : null;
    /* ceiling and visibility count when they last 2 hours or more: the second-lowest hour, as the impact table does */
    o.cs.sort(function (a, b) { return a - b; }); o.ceil = o.cs.length >= 2 ? o.cs[1] : null;
    o.vs.sort(function (a, b) { return a - b; }); o.vmin = o.vs.length ? o.vs[Math.min(1, o.vs.length - 1)] : null;
    o.dir = vecMean(dirs, spd);
    if (D.aq) D.aq.t.forEach(function (t, i) { if (t < t0 || t >= t1) return; var d = D.aq.v.dust[i]; if (d != null && (o.dust == null || d > o.dust)) o.dust = d; });
    o.dp = o.iMin == null ? null : [at(p, "dew_point_2m", o.iMin), at(p, "dew_point_2m", o.iMax)];
    o.rh = o.iMin == null ? null : [at(p, "relative_humidity_2m", o.iMin), at(p, "relative_humidity_2m", o.iMax)];
    return o;
  }
  function fc(c) { return c == null ? "–" : Math.round(cToF(c)) + "F/" + Math.round(c) + "C"; }
  function sm(v) {
    if (v == null) return "–";
    var s = v / 1609.34;
    return s >= 7 ? "7 SM" : s >= 1 ? Math.floor(s) + " SM" : s >= 0.74 ? "3/4 SM" : s >= 0.49 ? "1/2 SM" : s >= 0.24 ? "1/4 SM" : "<1/4 SM";
  }
  function cigTxt(c) { return c == null ? "NO CIG" : (c < 1000 ? Math.max(100, Math.round(c / 100) * 100) : Math.round(c / 500) * 500) + "FT"; }
  function sky(h, dayHalf) {
    if (h.dust != null && h.dust >= 100) return h.ws != null && h.ws >= 15 ? "BLOWING DUST" : "DUST";
    var c = h.code;
    if (c != null && c > 3) return String(WMO[c] || "").toUpperCase();
    var cv = h.cov;
    return cv == null ? "–" : cv < 12 ? (dayHalf ? "SUNNY" : "CLEAR") : cv < 35 ? "MOSTLY CLEAR" : cv < 65 ? "PARTLY CLOUDY" : cv < 88 ? "MOSTLY CLOUDY" : "OVERCAST";
  }
  function sgn(v) { return v == null ? "–" : (v >= 0 ? "+" : "−") + Math.abs(Math.round(v)) + "FT"; }
  /* night illumination bar: EENT to the next BMNT, yellow while the moon is up, black while it is down; % lit at each end */
  function illumBar(ref, d, tz) {
    var s0 = sunTimes(d.t0 + DMS / 2, ref.lat, ref.lon), s1 = sunTimes(d.t1 + DMS / 2, ref.lat, ref.lon), a = s0.eent, b = s1.bmnt;
    if (a == null || b == null || !isFinite(a) || !isFinite(b) || b <= a) return '<span class="wxcil">no full dark (twilight all night)</span>';
    var n = 48, step = (b - a) / n, segs = "", W2 = 100 / n;
    for (var k = 0; k < n; k++) { var up = moonAlt(a + (k + 0.5) * step, ref.lat, ref.lon) > 0; segs += '<rect x="' + (k * W2).toFixed(2) + '" y="0" width="' + (W2 + 0.05).toFixed(2) + '" height="10" fill="' + (up ? "#ffeb3b" : "#111") + '"/>'; }
    var p0 = Math.round(moonIllum(a).frac * 100), p1 = Math.round(moonIllum(b).frac * 100);
    return '<span class="wxcil"><b>' + p0 + '%</b><svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-label="moon up (yellow) or down (black) from EENT ' + esc(hm(a, tz)) + " to BMNT " + esc(hm(b, tz)) + '">' + segs + "</svg><b>" + p1 + "%</b></span>";
  }
  function chartHtml(D) {
    var ref = D.pts[0], tz = D.tz, now = Date.now(), days = chartDays(tz, 5), H = [];
    days.forEach(function (d) { var mid = d.t0 + (d.t1 - d.t0) / 2; H.push({ t0: d.t0, t1: mid, day: d, n: 0 }, { t0: mid, t1: d.t1, day: d, n: 1 }); });
    H.forEach(function (h) { h.v = half(D, h.t0, h.t1); });
    var rn = rwyNum(), T0 = days[0].t0, T1 = days[days.length - 1].t1;
    function row(label, f, cls) { return '<tr class="' + (cls || "") + '"><th>' + label + "</th>" + H.map(function (h) { return '<td class="' + (h.n ? "h1" : "h0") + '">' + (h.v ? f(h.v, h) : "–") + "</td>"; }).join("") + "</tr>"; }
    var bar = '<div class="bbar noprint"><button type="button" class="refresh primary" data-wxb="print">Export PDF</button> <button type="button" class="refresh" data-wxb="close">Close</button> ' +
      '<label class="obs">Crosswind runway <select data-wxrwy="1">' + Array.apply(null, Array(18)).map(function (_, k) { var n = k + 1; return '<option value="' + n + '"' + ((rn - 1) % 18 + 1 === n ? " selected" : "") + ">" + rwyName(n) + "</option>"; }).join("") + "</select></label>" +
      ' <span class="obs">One landscape page. Export PDF opens the print dialog: choose &ldquo;Save as PDF&rdquo;.</span></div>';
    var avc = ST.av && ST.av.list && ST.av.list.length ? ST.av.list[0] : null;
    var o = bar + '<article class="bpage wxcp' + (avc ? " wxcpav" : "") + '" id="wxc-page"><div class="wxcban">OPEN-SOURCE MODEL FORECAST · PLANNING USE ONLY · NOT AN OFFICIAL FORECAST</div>' +
      "<h2>" + esc(String(ref.name).toUpperCase()) + " 5-DAY FORECAST</h2>" +
      '<div class="wxcsub">AS OF ' + esc(locHM(D.at, tz).replace(":", "")) + " HRS LOCAL " + esc(dateYY(D.at, tz)) + " (" + esc(zOnly(D.at)) + ") · " +
      esc(mgrs(ref.lat, ref.lon) || ll(ref.lat, ref.lon)) + " · ELEV " + Math.round((ref.elev || 0) * M2FT) + "FT · " + esc(tz) + "</div>";
    o += '<div class="wxscroll"><table class="wxct"><colgroup><col class="wxclab">' + H.map(function () { return "<col>"; }).join("") + "</colgroup>";
    o += "<tr><th></th>" + days.map(function (d) { return '<th colspan="2" class="wxcday">' + esc(dayLbl(d.t0 + DMS / 2, tz)) + "</th>"; }).join("") + "</tr>";
    o += row('<span class="wxcvert">FORECAST</span>', function (v, h) {
      var dayHalf = sunAlt(h.t0 + (h.n ? 3 : 9) * 36e5, ref.lat, ref.lon) > 0;
      return icon(v.code, v.cov, dayHalf) + (v.dust != null && v.dust >= 100 ? '<span class="wxcdust">DUST</span>' : "");
    }, "wxcicons");
    o += row("12H PRECIP", function (v) { return '<span class="wxcpr">' + (v.pr / 25.4).toFixed(2) + " in</span> <span class=\"wxcmm\">" + (v.pr >= 0.05 ? v.pr.toFixed(1) : "0") + " mm</span>"; });
    o += row("TEMPS", function (v, h) {
      var hiT = h.n === 1, val = hiT ? v.tmax : v.tmin, k = hiT ? 1 : 0;
      return '<div class="wxct' + (hiT ? "hi" : "lo") + '"><b>' + (hiT ? "HI: " : "LO: ") + esc(fc(val)) + "</b></div>" +
        '<div class="wxckv"><span>DP:</span><b>' + esc(v.dp ? fc(v.dp[k]) : "–") + "</b></div>" +
        '<div class="wxckv"><span>RH:</span><b>' + (v.rh && v.rh[k] != null ? Math.round(v.rh[k]) + "%" : "–") + "</b></div>" +
        '<div class="wxckv"><span class="wxcsm">' + (hiT ? "HEAT<br>INDEX" : "WIND<br>CHILL") + "</span><b>" + esc(hiT ? (v.hi != null ? fc(v.hi) : "N/A") : (v.wc != null ? fc(v.wc) : "N/A")) + "</b></div>";
    }, "wxctemps");
    o += row("WINDS", function (v) {
      var s = v.ws == null ? "–" : Math.round(v.ws) + (v.gs != null && v.gs >= v.ws + 10 ? "G" + Math.round(v.gs) : "");
      return '<div class="wxcwind">' + arrow(v.dir) + "<b>" + esc(s) + " KTS</b></div>";
    });
    o += row("X-WINDS", function (v) { return '<span class="wxcsm">' + rwyName(rn) + " L&amp;R:</span> <b class=\"wxcx\">" + (v.xw == null ? "–" : Math.round(v.xw) + " KTS") + "</b>"; }, "wxcxw");
    o += row("SKY/VIS/WX<br>CONDITIONS", function (v, h) {
      return '<b title="' + esc(vis(v.vmin)) + '">' + esc(sm(v.vmin)) + " / " + esc(cigTxt(v.ceil)) + '</b><div class="wxcsm">' + esc(sky(v, sunAlt(h.t0 + (h.n ? 3 : 9) * 36e5, ref.lat, ref.lon) > 0)) + "</div>";
    });
    /* one value per day: the highest density altitude on the left, the highest pressure altitude on the right */
    o += "<tr><th>DA / PA</th>" + days.map(function (d, k) {
      var a = H[2 * k].v, b = H[2 * k + 1].v; if (!a || !b) return '<td colspan="2">–</td>';
      return '<td class="h0">MAX DA: <b class="wxcda">' + esc(sgn(Math.max(a.da, b.da))) + '</b></td><td class="h1">MAX PA: <b class="wxcda">' + esc(sgn(Math.max(a.pa, b.pa))) + "</b></td>";
    }).join("") + "</tr>";
    o += "<tr class=\"wxclight\"><th>SOLAR /<br>LUNAR<br>DATA<br>(LOCAL)</th>" + days.map(function (d) {
      var st = sunTimes(d.t0 + DMS / 2, ref.lat, ref.lon), mr = moonRiseSet(d.t0, d.t1, ref.lat, ref.lon);
      function kv(k, ms) { return "<div><span>" + k + ":</span><b>" + esc(hm(ms, tz)) + "</b></div>"; }
      return '<td class="h0">' + kv("BMNT", st.bmnt) + kv("SR", st.rise) + kv("MR", mr.rise) + '</td><td class="h1">' + kv("EENT", st.eent) + kv("SS", st.set) + kv("MS", mr.set) + "</td>";
    }).join("") + "</tr>";
    o += "<tr><th>ILLUM DATA</th>" + days.map(function (d) { return '<td colspan="2">' + illumBar(ref, d, tz) + "</td>"; }).join("") + "</tr>";
    /* mission impacts hour by hour, merged into runs; a letter marks the limiting factor at the start of each run */
    var p = ref, ix = idxIn(p, T0, T1), span = T1 - T0;
    CHR.forEach(function (r) {
      var runs = [], cur = null;
      ix.forEach(function (i) {
        var x = rateHour(r, p, i), t = p.h.t[i];
        if (cur && cur.c === x[0] && cur.l === x[1]) { cur.t1 = t + 36e5; return; }
        cur = { c: x[0], l: x[1], why: x[2], t0: t, t1: t + 36e5 }; runs.push(cur);
      });
      var svg = '<svg class="wxcbar" viewBox="0 0 1000 14" preserveAspectRatio="none" role="img" aria-label="' + esc(r[2]) + ' impacts">' + runs.map(function (u) {
        var x0 = (u.t0 - T0) / span * 1000, w = (u.t1 - u.t0) / span * 1000, col = u.c === 2 ? "#d50000" : u.c === 1 ? "#ffea00" : u.c === 0 ? "#1b8a1b" : "#bbb";
        return '<rect x="' + x0.toFixed(2) + '" y="0" width="' + (w + 0.3).toFixed(2) + '" height="14" fill="' + col + '"><title>' + esc(zt(u.t0, tz, true) + ": " + RAGN[u.c] + (u.why ? " (" + u.why + ")" : "")) + "</title></rect>" +
          (u.l && w >= 8 ? '<text x="' + (x0 + Math.min(w / 2, 14)).toFixed(1) + '" y="11" text-anchor="middle" class="' + (u.c === 2 ? "wl" : "") + '">' + u.l + "</text>" : "");
      }).join("") + (now > T0 && now < T1 ? '<line x1="' + ((now - T0) / span * 1000).toFixed(1) + '" x2="' + ((now - T0) / span * 1000).toFixed(1) + '" y1="0" y2="14" stroke="#000" stroke-width="2"/>' : "") +
        days.slice(1).map(function (d) { var x = ((d.t0 - T0) / span * 1000).toFixed(1); return '<line x1="' + x + '" x2="' + x + '" y1="0" y2="14" stroke="#fff" stroke-width="1.2"/>'; }).join("") + "</svg>";
      o += '<tr class="wxcimp"><th title="' + esc(r[2]) + '">' + esc(r[1].toUpperCase()) + '</th><td colspan="10">' + svg + "</td></tr>";
    });
    /* time axes every 6 local hours, local and Zulu */
    var ticks = [];
    for (var t = T0; t <= T1; t += 36e5) { var lh = locHour(t, tz); if (lh % 6 === 0) ticks.push(t); }
    function axis(f) { return '<svg class="wxcax" viewBox="0 0 1000 12" preserveAspectRatio="none">' + ticks.map(function (t) { var x = (t - T0) / span * 1000; return '<text x="' + x.toFixed(1) + '" y="10" text-anchor="' + (x < 5 ? "start" : x > 995 ? "end" : "middle") + '">' + f(t) + "</text>"; }).join("") + "</svg>"; }
    o += '<tr class="wxctime"><th>TIME (LOCAL)</th><td colspan="10">' + axis(function (t) { return ("0" + locHour(t, tz)).slice(-2); }) + "</td></tr>";
    o += '<tr class="wxctime"><th>TIME (ZULU)</th><td colspan="10">' + axis(function (t) { return ("0" + new Date(t).getUTCHours()).slice(-2); }) + "</td></tr></table></div>";
    o += '<p class="wxcleg"><b>W</b> wind · <b>C</b> ceiling · <b>V</b> visibility · <b>T</b> thunderstorms · <b>I</b> icing or freezing rain · <b>P</b> precipitation · <b>H</b> heat or cold · <b>S</b> air stability. ' +
      '<span class="wxcsw g"></span>little or no effect <span class="wxcsw a"></span>degraded <span class="wxcsw r"></span>severe or unsafe. Black line: now.</p>';
    o += '<p class="wxcthr"><b>Generic planning thresholds, not doctrine and not any unit&rsquo;s limits.</b> ' + CHR.filter(function (r) { return r[3]; }).map(function (r) { return "<b>" + esc(r[1]) + "</b> R: " + esc(limText(r[3], true)) + "; A: " + esc(limText(r[4], false)) + "."; }).join(" ") +
      " <b>NBC ops</b> R: stable air (Pasquill E or F, an inversion keeps a release concentrated far downwind); A: neutral air (D) or wind 20 kt or more; G: unstable air (A to C).</p>";
    if (avc) o += '<div class="wxcav">' + avwxHtml(ST.av, ref, tz, true) + "</div>";
    o += '<footer>FORECAST: Open-Meteo.com model blend (CC BY 4.0) at ' + esc(ref.name) + ", fetched " + esc(zt(D.at, tz, true)) + "; dust: CAMS through Open-Meteo. Not a forecaster&rsquo;s product, not observed, not analyst-approved; official warnings take precedence. " +
      "Ceiling (60% cloud cover or more, from model cloud layers) and visibility are the second-lowest hour of each half, so a single hour does not set them. Visibility capped at 7 SM. LO and HI with dew point and humidity at that hour. Winds: highest sustained, G = gusts 10 kt or more above it; arrows fly with the wind. " +
      "Crosswind: the largest sustained component across runway " + rwyName(rn) + ". DA/PA from model sea-level pressure, temperature and ground height (" + Math.round((ref.elev || 0) * M2FT) + " ft). " +
      "Sun and moon computed; BMNT and EENT are nautical twilight. Illumination: moon lit at EENT and at the next BMNT; bar yellow while the moon is up." +
      (avc ? " OBSERVED: the official METAR and TAF of the nearest reporting airfield" + (ST.av.far ? " (over " + AV_NEAR + " km away, so conditions here may differ)" : "") + ", relayed by NOAA&rsquo;s Aviation Weather Center (public domain); not for flight planning." : "") + "</footer></article>";
    return o;
  }
  function chartPageStyle(on) {
    var s = document.getElementById("wxc-pagestyle");
    if (on && !s) { s = document.createElement("style"); s.id = "wxc-pagestyle"; s.textContent = "@media print{@page{size:landscape;margin:7mm}html,body{background:#fff!important}}"; document.head.appendChild(s); }
    if (!on && s) s.parentNode.removeChild(s);
  }
  function openChart(keep) {
    var el = document.getElementById("brief");
    if (!el) return;
    function show(D) { var y = el.scrollTop; avLoad(D.pts[0]); el.innerHTML = chartHtml(D); el.hidden = false; document.documentElement.classList.add("briefing"); chartPageStyle(true); el.scrollTop = keep ? y : 0; }
    if (ST.data) show(ST.data); else go().then(show, function () {});
  }
  document.addEventListener("change", function (e) {
    var t = e.target;
    if (!t.hasAttribute || !t.hasAttribute("data-wxrwy")) return;
    lsSet(RWYK, +t.value);
    if (document.getElementById("wxc-page")) openChart();
  });

  /* ---------- airfield reports: official METAR observations and TAF forecasts ----------
     Every METAR and TAF in the Aviation Weather Center's worldwide cache, filed by 10° map cell on the live-avwx branch by
     tools/refresh_avwx.mjs (.github/workflows/refresh-avwx.yml, every 20 minutes; aviationweather.gov has no CORS). The raw report
     is always shown: it is the issuing weather service's own text. The decoded line and the colour come from the AWC's decode. */
  var AVWX = "https://raw.githubusercontent.com/01shane89-jpg/AXIOM-APSAP/live-avwx/", AVC = {}, AV_TTL = 10 * 60e3, AV_NEAR = 150, AV_FAR = 400;
  function avCell(k) {
    var c = AVC[k];
    if (c && Date.now() - c.at < AV_TTL) return c.p;
    var p = getJSON(AVWX + "c/" + k + ".json").then(function (j) {
      if (!j || j.schema !== "osap-avwx/1" || !Array.isArray(j.st)) throw new Error("unexpected file");
      return j;
    }, function (e) { if (/HTTP 404/.test(e.message)) return { st: [], built: null }; throw e; });
    AVC[k] = { at: Date.now(), p: p };
    p.catch(function () { delete AVC[k]; });
    return p;
  }
  function avKey(la, lo) { return Math.floor(la / 10) * 10 + "_" + Math.floor(Math.min(lo, 179.999) / 10) * 10; }
  /* the airfields with a report nearest the point: up to n within AV_NEAR km, else the nearest within AV_FAR km */
  function avNear(lat, lon, n) {
    var dLa = AV_FAR / 111, dLo = Math.min(30, AV_FAR / (111 * Math.max(0.2, Math.cos(lat * Math.PI / 180)))), keys = {};
    [-dLa, 0, dLa].forEach(function (a) { [-dLo, 0, dLo].forEach(function (b) {
      var la = Math.max(-89.9, Math.min(89.9, lat + a)), lo = lon + b; lo = ((lo + 540) % 360) - 180; keys[avKey(la, lo)] = 1;
    }); });
    return Promise.all(Object.keys(keys).map(avCell)).then(function (cells) {
      var all = [], built = null;
      cells.forEach(function (c) { if (c.built && (!built || c.built > built)) built = c.built; c.st.forEach(function (s) { if (isFinite(s.la) && isFinite(s.lo)) all.push(s); }); });
      all.forEach(function (s) { s.km = hav(lat, lon, s.la, s.lo); });
      all = all.filter(function (s) { return s.km <= AV_FAR; }).sort(function (a, b) { return a.km - b.km; });
      var near = all.filter(function (s) { return s.km <= AV_NEAR; }).slice(0, n || 3);
      return { list: near.length ? near : all.slice(0, 1), far: !near.length && all.length > 0, built: built };
    });
  }
  function bearing(a, b, c, d) {
    var p = Math.PI / 180, y = Math.sin((d - b) * p) * Math.cos(c * p), x = Math.cos(a * p) * Math.sin(c * p) - Math.sin(a * p) * Math.cos(c * p) * Math.cos((d - b) * p);
    return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(((Math.atan2(y, x) / p + 360) % 360) / 45) % 8];
  }
  function ageTxt(ms) { var m = Math.max(0, Math.round((Date.now() - ms) / 6e4)); return m < 90 ? m + " min old" : (m / 60).toFixed(1) + " h old"; }
  var CATC = { VFR: "#1b8a1b", MVFR: "#1565c0", IFR: "#c62828", LIFR: "#ad1457" };
  /* the TAF one change group per line (FM, BECMG, TEMPO, PROB) */
  function tafLines(raw) { return String(raw || "").replace(/\s+(?=(FM\d{6}|BECMG|TEMPO|PROB\d{2})\b)/g, "\n").replace(/(PROB\d{2})\n(TEMPO)/g, "$1 $2").split("\n"); }
  function avDecoded(m) {
    var b = [];
    if (m.ws != null) b.push("Wind " + (m.ws === 0 ? "calm" : (m.wd === "VRB" ? "variable" : ("00" + m.wd).slice(-3) + "°") + " " + m.ws + (m.wg ? "G" + m.wg : "") + " kt"));
    if (m.vis != null) b.push("Vis " + (m.vis >= 6 && m.visp ? "6+ SM (10 km+)" : m.vis + " SM (" + (m.vis * 1.609).toFixed(m.vis < 3 ? 1 : 0) + " km)"));
    b.push(m.cig != null ? "Ceiling " + Math.round(m.cig).toLocaleString("en-GB") + " ft" : "No ceiling");
    if (m.wx) b.push(m.wx);
    if (m.tc != null) b.push(m.tc + "/" + (m.dc != null ? m.dc : "–") + " °C");
    if (m.alt != null) b.push("QNH " + Math.round(m.alt * 33.8639) + " hPa / " + m.alt.toFixed(2) + " inHg");
    return b.join(" · ");
  }
  /* compact: one airfield, for the 5-day chart page */
  function avwxHtml(A, ref, tz, compact) {
    if (!A) return "";
    if (A.busy) return '<div class="avwx"><p class="obs">Reading the nearest airfield reports…</p></div>';
    if (A.err) return '<div class="avwx"><p class="obs"><span class="badge stale">FAILED</span> Airfield reports could not be loaded (' + esc(A.err) + ").</p></div>";
    if (!A.list.length) return '<div class="avwx">' + avNone(ref) + "</div>";
    if (compact) {
      /* the chart page: one airfield in two columns, so the page still prints on one sheet; its source goes in the footer */
      var c = A.list[0], cm = c.m, cf = c.f;
      return '<div class="avwx avc"><div class="avg"><div><div class="avhd"><span class="wxcavh">OBSERVED (OFFICIAL, NOT MODEL):</span> <b>' + esc(c.id) + "</b> " + esc(c.n || "") + ' <span class="obs">' + Math.round(c.km) + " km " + bearing(ref.lat, ref.lon, c.la, c.lo) + "</span>" +
        (cm && cm.cat ? ' <span class="avcat" style="background:' + (CATC[cm.cat] || "#666") + '">' + esc(cm.cat) + "</span>" : "") + "</div>" +
        (cm ? '<span class="avk">METAR</span> <span class="obs">' + esc(zt(cm.t, tz, true)) + " · " + esc(ageTxt(cm.t)) + '</span><code class="avraw">' + esc(cm.raw) + "</code>" : '<span class="obs">No recent METAR.</span>') + "</div><div>" +
        (cf ? '<span class="avk">TAF</span> <span class="obs">valid ' + esc(cf.vf ? zOnly(cf.vf) : "?") + " to " + esc(cf.vt ? zOnly(cf.vt) : "?") + '</span><code class="avraw">' + tafLines(cf.raw).map(esc).join(" <b>/</b> ") + "</code>" : '<span class="obs">No TAF in force.</span>') + "</div></div></div>";
    }
    var list = A.list;
    return '<div class="avwx' + (compact ? " avc" : "") + '">' + list.map(function (s) {
      var m = s.m, f = s.f, h = '<div class="avst"><div class="avhd"><b>' + esc(s.id) + "</b> " + esc(s.n || "") + ' <span class="obs">' + Math.round(s.km) + " km " + bearing(ref.lat, ref.lon, s.la, s.lo) +
        " of " + esc(ref.name) + (s.el != null ? " · elev " + Math.round(s.el * M2FT) + " ft" : "") + "</span>" +
        (m && m.cat ? ' <span class="avcat" style="background:' + (CATC[m.cat] || "#666") + '">' + esc(m.cat) + "</span>" : "") + "</div>";
      if (m) {
        var old = Date.now() - m.t > 2 * 36e5;
        h += '<div class="avln"><span class="avk">METAR</span> <span class="obs">observed ' + esc(zt(m.t, tz, true)) + " · " + esc(ageTxt(m.t)) + (old ? ' <span class="badge stale">OLD</span>' : "") + "</span></div>" +
          (compact ? "" : '<div class="avdec">' + esc(avDecoded(m)) + "</div>") + '<code class="avraw">' + esc(m.raw) + "</code>";
      } else h += '<div class="avln obs">No recent METAR from this airfield.</div>';
      if (f) {
        h += '<div class="avln"><span class="avk">TAF</span> <span class="obs">issued ' + esc(f.it ? zt(f.it, tz, true) : "?") + " · valid " + esc(f.vf ? zt(f.vf, tz, true) : "?") + " to " + esc(f.vt ? zt(f.vt, tz, true) : "?") + "</span></div>" +
          '<code class="avraw avtaf">' + tafLines(f.raw).map(esc).join("<br>") + "</code>";
      } else if (!compact) h += '<div class="avln obs">This airfield issues no TAF (or none is in force).</div>';
      return h + "</div>";
    }).join("") + (A.far ? '<p class="note">No reporting airfield within ' + AV_NEAR + " km; this is the nearest, so conditions at the place may differ.</p>" : "") +
      '<p class="note">OFFICIAL reports as issued by each weather service, relayed by NOAA&rsquo;s Aviation Weather Center (public domain) and filed by OSAP every 20 minutes' +
      (A.built ? " (last filed " + esc(zt(Date.parse(A.built), tz, true)) + ")" : "") + ". Times Zulu and local. Color: VFR green, MVFR blue, IFR red, LIFR magenta (ceiling and visibility). Not for flight planning; use the official briefing service.</p></div>";
  }
  /* loads once per reference point; redraws whichever of the section and the chart is open */
  function avRefKey(ref) { return ref.lat.toFixed(3) + "," + ref.lon.toFixed(3); }
  function avLoad(ref) {
    var key = avRefKey(ref);
    if (ST.av && ST.av.key === key && (ST.av.busy || Date.now() - ST.av.at < AV_TTL)) return;
    ST.av = { key: key, busy: true, at: Date.now(), list: [] };
    avNear(ref.lat, ref.lon, 3).then(function (r) { if (ST.av.key !== key) return; ST.av = { key: key, at: Date.now(), list: r.list, far: r.far, built: r.built }; },
      function (e) { if (ST.av.key !== key) return; ST.av = { key: key, at: Date.now(), list: [], err: e.message || String(e) }; })
      .then(function () { redraw(); if (document.getElementById("wxc-page") && ST.data) openChart(true); else if (document.getElementById("wxb-page") && ST.data) openBrief(); });
  }

  /* ---------- weather map layers ---------- */
  var LSK = "osap-wx-layers", LS = lsGet(LSK) || {};
  function lsave() { lsSet(LSK, LS); }
  function opOf(k, d) { return LS["op_" + k] > 0 ? LS["op_" + k] : d; }
  var NOWCOAST = "https://nowcoast.noaa.gov/geoserver/", GIBS = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/";
  /* Rain radar: the national weather services' own open radar networks. RainViewer was removed on 7 Nov 2026: it replied to the
     business inbox that its API is for personal or educational use only, not for apps, and it sells no commercial licence.
     Each network is keyless, licensed for any use with attribution, drawn only inside its own area (bounds), latest frame, in
     that service's own colour scale:
       North America (Canada and the 48 states): MSC GeoMet RADAR_1KM_RRAI, Environment and Climate Change Canada (ECCC Data
         Server End-use Licence / Open Government Licence - Canada);
       Alaska, Hawaii, Puerto Rico and the Caribbean, Guam: NOAA nowCOAST regional base reflectivity mosaics (public domain);
       Germany: DWD Niederschlagsradar (GeoNutzV / CC BY 4.0);
       Finland: FMI suomi_dbz_eureffin (CC BY 4.0); Netherlands: KNMI RAD_NL25_PCP_CM (CC BY 4.0);
       Japan: JMA high-resolution precipitation nowcast tiles (Government of Japan Standard Terms of Use 2.0, CC BY 4.0
         compatible).
     Checked from GitHub Actions 2026-11-07 (branch claude/sold-sources-probe): every one answered, keyless. Elsewhere the
     worldwide NASA IMERG satellite rain estimate and the model rain forecast fill in. "ts" changes every 10 minutes so a
     refresh fetches new images. OSAP_WX.radarLayer gives the same layers to the open-data panel's radar overlay. */
  var NAT_RADAR = [
    { id: "ca", name: "ECCC", wms: "https://geo.weather.gc.ca/geomet", layers: "RADAR_1KM_RRAI", b: [[24, -170], [84, -50]], attr: 'Radar: <a href="https://eccc-msc.github.io/open-data/licence/readme_en/" target="_blank" rel="noopener noreferrer">ECCC MSC GeoMet</a>' },
    { id: "ak", name: "NOAA", wms: NOWCOAST + "observations/weather_radar/wms", layers: "alaska_base_reflectivity_mosaic", b: [[50, -180], [72, -128]], attr: "Radar: NOAA nowCOAST" },
    { id: "hi", name: "NOAA", wms: NOWCOAST + "observations/weather_radar/wms", layers: "hawaii_base_reflectivity_mosaic", b: [[17, -162], [24, -153]], attr: "Radar: NOAA nowCOAST" },
    { id: "pr", name: "NOAA", wms: NOWCOAST + "observations/weather_radar/wms", layers: "caribbean_base_reflectivity_mosaic", b: [[15, -70], [21, -63]], attr: "Radar: NOAA nowCOAST" },
    { id: "gu", name: "NOAA", wms: NOWCOAST + "observations/weather_radar/wms", layers: "guam_base_reflectivity_mosaic", b: [[10, 141], [18, 149]], attr: "Radar: NOAA nowCOAST" },
    { id: "de", name: "DWD", wms: "https://maps.dwd.de/geoserver/dwd/wms", layers: "dwd:Niederschlagsradar", b: [[46.5, 2.5], [56, 16.5]], attr: 'Radar: <a href="https://www.dwd.de/" target="_blank" rel="noopener noreferrer">Deutscher Wetterdienst</a>' },
    { id: "fi", name: "FMI", wms: "https://openwms.fmi.fi/geoserver/Radar/wms", layers: "Radar:suomi_dbz_eureffin", b: [[58, 18], [71, 33]], attr: "Radar: Finnish Meteorological Institute (CC BY 4.0)" },
    { id: "nl", name: "KNMI", wms: "https://geoservices.knmi.nl/adaguc-server?DATASET=RADAR&", layers: "RAD_NL25_PCP_CM", b: [[49, 0], [56, 10]], attr: "Radar: KNMI (CC BY 4.0)" },
    { id: "jp", name: "JMA", jma: true, b: [[20, 118], [48, 150]], attr: 'Radar: <a href="https://www.jma.go.jp/" target="_blank" rel="noopener noreferrer">Japan Meteorological Agency</a>' }
  ];
  var NATR = { jma: null, at: 0 };
  /* JMA publishes its tiles under a base time; the newest is the first entry of targetTimes_N1.json */
  function jmaTime() {
    if (NATR.jma && Date.now() - NATR.at < 5 * 60 * 1000) return Promise.resolve(NATR.jma);
    return getJSON("https://www.jma.go.jp/bosai/jmatile/data/nowc/targetTimes_N1.json").then(function (j) {
      var t = j && j[0]; if (!t || !/^\d{14}$/.test(t.basetime)) throw new Error("no JMA frame");
      NATR = { jma: t, at: Date.now() }; return t;
    });
  }
  var RADAR_NAMES = NAT_RADAR.reduce(function (a, r) { if (a.indexOf(r.name) < 0) a.push(r.name); return a; }, []);
  function radarLayer(op, pane) {
    var g = L.layerGroup(), ts = Math.floor(Date.now() / 600000);
    NAT_RADAR.forEach(function (r) {
      var bounds = L.latLngBounds(r.b);
      if (r.jma) {
        jmaTime().then(function (t) {
          g.addLayer(L.tileLayer("https://www.jma.go.jp/bosai/jmatile/data/nowc/" + t.basetime + "/none/" + t.validtime + "/surf/hrpns/{z}/{x}/{y}.png",
            { pane: pane || "wxpane", opacity: op, minZoom: 2, maxNativeZoom: 10, maxZoom: 18, bounds: bounds, attribution: r.attr }));
        }, function () { /* Japan only: the other networks still show */ });
      } else {
        g.addLayer(L.tileLayer.wms(r.wms, { layers: r.layers, format: "image/png", transparent: true, version: "1.3.0", ts: ts, pane: pane || "wxpane", opacity: op, bounds: bounds, attribution: r.attr }));
      }
    });
    return g;
  }
  /* no ground radar reaches the part of the map in view (QA note 28 Dec 2026, Ecuador: "nothing shows on the map"): the layer says so
     and offers the two rain layers that do cover it. Checked again each time the map moves. */
  function radarHere() { var b = map.getBounds(); return NAT_RADAR.some(function (r) { return b.intersects(r.b); }); }
  function radarNote() { var t = radarHere() ? LBYK.radar.stamp : "No national ground radar covers this part of the map, so nothing is drawn. Use the satellite rain estimate or the rain forecast instead."; if (t !== NOTE.radar) note("radar", t); }
  function radarAlt() {
    var k = radarHere() ? [] : [["sprecip", "Show satellite rain estimate"], ["rain", "Show rain forecast"]].filter(function (x) { return !ON[x[0]]; });
    return k.length ? '<div class="wxalt">' + k.map(function (x) { return '<button type="button" class="wxbtn" data-wxalt="' + x[0] + '">' + x[1] + "</button>"; }).join("") + "</div>" : "";
  }
  /* legend swatches: [colour, label] */
  var LEG = {
    temp: { ramp: ["#6e40aa", "#3b5bd6", "#1ea6d6", "#2fcf9a", "#9bd44b", "#f2c230", "#f6862b", "#d93a2b", "#8e1a2a"], lo: "−20°C / −4°F", hi: "40°C / 104°F",
      ticks: ["−20°C", "−5", "10", "25", "40°C"] },
    rain: { ramp: ["#88ddee", "#0099cc", "#0077aa", "#005588", "#ffee00", "#ffaa00", "#ff4400", "#c10000", "#ffaaff"], lo: "0.1 mm/h", hi: "50 mm/h or more",
      ticks: ["0.1", "1", "4", "16", "50 mm/h"] },
    flow: { ramp: ["#1d4f91", "#1a7fa0", "#1f9e6e", "#7aa51f", "#d1a10f", "#e8701a", "#d33a1f", "#9b1c5a"], lo: "calm", hi: "64 kt or more" },
    aq: { cats: [["#00e400", "0–50 good"], ["#ffff00", "51–100 moderate"], ["#ff7e00", "101–150 sensitive"], ["#ff0000", "151–200 unhealthy"], ["#8f3f97", "201–300 very"], ["#7e0023", "301+ hazardous"]] }
  };
  /* colour ramps as numbers, blended smoothly between their stops (the legend bar uses the same stops, evenly spaced) */
  function hexRgb(h) { var n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  var RGB = {}; ["temp", "rain", "flow"].forEach(function (k) { RGB[k] = LEG[k].ramp.map(hexRgb); });
  function rampAt(k, x) {
    var r = RGB[k], f = Math.max(0, Math.min(1, x)) * (r.length - 1), i = Math.min(r.length - 2, Math.floor(f)), t = f - i, a = r[i], b = r[i + 1];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  function tempCol(t) {
    var r = LEG.temp.ramp, x = Math.max(0, Math.min(1, (t + 20) / 60)) * (r.length - 1), i = Math.floor(x);
    return r[Math.min(i, r.length - 1)];
  }
  /* rain per hour on the radar ramp; null below 0.1 mm/h (dry) */
  var RAIN_STEPS = [0.1, 0.5, 1, 2, 4, 8, 16, 32, 50];
  function rainCol(mm) {
    if (mm == null || mm < 0.1) return null;
    for (var i = RAIN_STEPS.length - 1; i >= 0; i--) if (mm >= RAIN_STEPS[i]) return LEG.rain.ramp[i];
    return LEG.rain.ramp[0];
  }
  /* where a rain rate sits on the ramp, 0 to 1: log-spaced between the steps, so the map and the legend bar agree */
  function rainPos(mm) {
    var S = RAIN_STEPS, n = S.length - 1;
    if (mm <= S[0]) return 0; if (mm >= S[n]) return 1;
    for (var i = 0; i < n; i++) if (mm < S[i + 1]) return (i + Math.log(mm / S[i]) / Math.log(S[i + 1] / S[i])) / n;
    return 1;
  }
  var FLOW_STEPS = [0, 5, 10, 15, 22, 34, 48, 64];
  function flowCol(kt) { for (var i = FLOW_STEPS.length - 1; i >= 0; i--) if (kt >= FLOW_STEPS[i]) return i; return 0; }
  function aqCol(v) { return v <= 50 ? "#00e400" : v <= 100 ? "#ffff00" : v <= 150 ? "#ff7e00" : v <= 200 ? "#ff0000" : v <= 300 ? "#8f3f97" : "#7e0023"; }
  var AQ_RGB = ["#00e400", "#ffff00", "#ff7e00", "#ff0000", "#8f3f97", "#7e0023"].map(hexRgb);
  function smooth(a, b, x) { var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
  /* the space each field is blended in: rain on its log ramp (dry = a little below the first step), the rest as they are */
  var FIELD_IN = { rain: function (mm) { return mm <= 0 ? -0.25 : mm < 0.1 ? -0.25 + 2.5 * mm : rainPos(mm); } };
  /* one blended value to [r, g, b, alpha 0..1] for the smooth map fields; null draws nothing */
  var FIELD_COL = {
    temp: function (t) { return rampAt("temp", (t + 20) / 60).concat(1); },
    /* rain is blended on its ramp position, not in mm (see FIELD_IN), and fades in around 0.1 mm/h, the legend's lowest step: a shower
       next to dry ground gets a soft edge instead of a cliff, and dry ground stays clear */
    rain: function (f) { var a = smooth(-0.08, 0.06, f); return a > 0 ? rampAt("rain", Math.max(0, f)).concat(a) : null; },
    /* cloud: a cool grey that reads on light, dark and satellite maps; thin cloud below 15% is left clear */
    cloud: function (c) { if (c < 15) return null; var a = Math.min(1, (c - 15) / 85); return [150, 162, 176, Math.pow(a, 1.1)]; },
    aq: function (v) { return AQ_RGB[v <= 50 ? 0 : v <= 100 ? 1 : v <= 150 ? 2 : v <= 200 ? 3 : v <= 300 ? 4 : 5].concat(1); }
  };
  var LAY = [
    { k: "radar", name: "Rain radar", grp: "Rain", note: "National weather services' latest ground radar: Canada and the United States (with Alaska, Hawaii, the Caribbean and Guam), Germany, Finland, the Netherlands and Japan. Elsewhere use Satellite rain estimate or Rain, model forecast.", op: 0.75,
      lic: "ECCC, NOAA, DWD, FMI, KNMI and JMA open data, with attribution",
      legend: function () { return '<span class="wxrl"><span>Colors follow each national service: blue and green light rain, yellow and red heavy rain or hail.</span></span>'; },
      make: function (op) {
        this.stamp = "National radar networks (" + RADAR_NAMES.join(", ") + "), latest images " + zt(Date.now(), null, true) + "; refreshes every 10 minutes";
        radarNote();
        return radarLayer(op);
      } },
    { k: "sprecip", name: "Satellite rain estimate", grp: "Rain", note: "NASA IMERG, 30-minute rain rate over land and sea, worldwide. Runs about 4 to 6 hours behind.", op: 0.8,
      lic: "NASA GIBS, public domain", legend: function () { return '<img alt="IMERG rain rate scale, mm/h" src="https://gibs.earthdata.nasa.gov/legends/IMERG_Precipitation_Rate_H.svg" onerror="this.replaceWith(document.createTextNode(\'Light blue light rain, through green and yellow, to red heavy rain (mm/h).\'))">'; },
      make: function (op) { return L.tileLayer(GIBS + "IMERG_Precipitation_Rate_30min/default/default/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png", { pane: "wxpane", opacity: op, maxNativeZoom: 6, maxZoom: 13, attribution: "NASA IMERG via GIBS" }); } },
    { k: "rain", name: "Rain, model forecast", grp: "Rain", grid: true, note: "Rain and snow per hour from the chosen weather model, at the chosen time. Press play to watch it move across the next four days.", op: 0.7,
      lic: "Open-Meteo, CC BY 4.0 (model data from the publishing weather service)", legend: function () { return ramp(LEG.rain); } },
    { k: "ir", name: "Cloud, satellite infrared", grp: "Cloud", note: "NOAA global mosaic of geostationary satellites (GOES, Himawari, Meteosat), longwave infrared: bright white = cold, high cloud tops such as storms.", op: 0.7,
      lic: "NOAA nowCOAST, public domain", legend: function () { return '<span class="wxramp" style="background:linear-gradient(90deg,#111,#777,#eee)"></span><span class="wxrl"><span>warm, low or clear</span><span>cold, high tops</span></span>'; },
      make: function (op) { return L.tileLayer.wms(NOWCOAST + "satellite/wms", { layers: "global_longwave_imagery_mosaic", format: "image/png", transparent: true, version: "1.3.0", pane: "wxpane", opacity: op, attribution: "NOAA nowCOAST" }); } },
    { k: "cloud", name: "Cloud cover, model", grp: "Cloud", grid: true, note: "Open-Meteo model total cloud cover at the chosen time; the only cloud layer that also forecasts ahead.", op: 0.7,
      lic: "Open-Meteo, CC BY 4.0", legend: function () { return '<span class="wxramp" style="background:linear-gradient(90deg,rgba(150,162,176,0) 15%,rgb(150,162,176))"></span><span class="wxrl"><span>clear (under 15%)</span><span>100%</span></span>'; } },
    { k: "wind", name: "Wind barbs, 10 m", grp: "Wind", grid: true, note: "Open-Meteo model wind at the chosen time, knots. Barbs point into the wind: half barb 5 kt, full 10 kt, flag 50 kt.", op: 0.95,
      lic: "Open-Meteo, CC BY 4.0", legend: function () { return '<span class="wxcat">' + barb(0, 15, 26) + " 15 kt from the north</span> " + '<span class="wxcat">' + barb(270, 55, 26) + " 55 kt from the west</span>"; } },
    { k: "flow", name: "Wind flow, animated", grp: "Wind", grid: true, note: "Moving streaks follow the chosen model's 10 m wind at the chosen time; color is speed. Smoothed between grid points, so small valleys and coasts are not resolved.", op: 0.9,
      lic: "Open-Meteo, CC BY 4.0 (model data from the publishing weather service)", legend: function () { return ramp(LEG.flow); } },
    { k: "temp", name: "Temperature, 2 m", grp: "Temperature", grid: true, note: "Open-Meteo model air temperature at the chosen time, °C and °F.", op: 0.55,
      lic: "Open-Meteo, CC BY 4.0", legend: function () { return ramp(LEG.temp); } },
    { k: "aq", name: "Air quality (US AQI)", grp: "Air", grid: true, note: "Open-Meteo / Copernicus CAMS model air quality at the chosen time. A model, not sensor readings.", op: 0.55,
      lic: "Open-Meteo, CC BY 4.0; contains modified Copernicus CAMS information", legend: function () { return cats(LEG.aq.cats); } },
    { k: "fnow", name: "Flooding now", grp: "Flooding", mirror: "now", note: "NASA VIIRS 3-day flood map (the same layer as under Flooding above).", lic: "NASA LANCE VIIRS via GIBS, public domain",
      legend: function () { return cats([["#ff1744", "flood water"], ["rgba(255,166,0,.7)", "seasonal flood"], ["rgba(150,150,150,.35)", "not enough data (often cloud)"]]); } },
    { k: "fhist", name: "Flood history", grp: "Flooding", mirror: "hist", note: "How often each spot was under water, 1984 to 2021 (JRC Global Surface Water).", lic: "EC JRC / Google, CC BY 4.0",
      legend: function () { return '<span class="wxramp" style="background:linear-gradient(90deg,rgba(149,109,235,.2),rgba(115,80,235,.6),rgba(80,50,235,.75))"></span><span class="wxrl"><span>rarely wet</span><span>often wet</span></span>'; } },
    { k: "tc", name: "Tropical cyclones", grp: "Storms", note: "Tracks and forecast cones: JMA and JTWC (from the app's 15-minute snapshot), NOAA NHC, CPHC and JTWC (nowCOAST), and GDACS storm alerts worldwide.", op: 0.85,
      lic: "JMA, JTWC, NOAA nowCOAST (public domain), GDACS", legend: function () { return (W.OSAP_SYM ? W.OSAP_SYM.sw("a_hydromet", "#c62828") + " storm now " : "") +
        cats([["#c62828", "JMA"], ["#6a1b9a", "JTWC"], ["#ef6c00", "GDACS"]]) + '<div class="wxl">Solid: track so far. Dashed: forecast. Shaded: uncertainty cone.</div>' +
        '<div class="wxl">Dots: forecast wind</div><div class="stkey">' + STORM_CAT.map(function (c, i) { var lo = i ? STORM_CAT[i - 1][0] : 0;
          return '<span title="' + (i ? lo + " kt or more" : "under 34 kt") + '"><i style="background:' + c[2] + '"></i>' + esc(c[1].replace("category ", "cat ")) + "</span>"; }).join("") + "</div>"; },
      make: function (op) { return stormLayer(op); } },
    { k: "warn", name: "Weather warnings", grp: "Warnings", note: "Mapped warnings and alerts: GDACS (worldwide), Pacific Disaster Center hazards for the open country, and U.S. National Weather Service warning areas. Warnings without a map position are listed in the Weather view.", op: 0.8,
      lic: "GDACS; PDC DisasterAWARE; NOAA NWS (public domain)", legend: function () { return (W.OSAP_SYM ? "Event icons (flood, storm, quake, fire…); the dot is the level: " : "") + cats([["#c62828", "red or warning"], ["#ef6c00", "orange or watch"], ["#2e7d32", "green or advisory"]]); },
      make: function (op) { return warnLayer(op); } }
  ];
  var LBYK = {}; LAY.forEach(function (l) { LBYK[l.k] = l; });
  function ramp(g) {
    var bar = '<span class="wxramp" style="background:linear-gradient(90deg,' + g.ramp.join(",") + ')"></span>';
    if (!g.ticks) return bar + '<span class="wxrl"><span>' + esc(g.lo) + "</span><span>" + esc(g.hi) + "</span></span>";
    /* tick marks under the bar, evenly spaced like the colour stops; the end labels carry the units */
    return bar + '<span class="wxtk" aria-hidden="true">' + g.ticks.map(function () { return "<i></i>"; }).join("") + '</span><span class="wxrl wxrlt">' + g.ticks.map(function (t) { return "<span>" + esc(t) + "</span>"; }).join("") + "</span>" +
      '<span class="wxsr">' + esc(g.lo + " to " + g.hi) + "</span>";
  }
  function cats(c) { return c.map(function (x) { return '<span class="wxcat"><i style="background:' + x[0] + '"></i>' + esc(x[1]) + "</span>"; }).join(" "); }
  function barb(dir, kt, size) {
    size = size || 34;
    var s = Math.round(kt / 5) * 5, h = size / 2, len = size * 0.46, parts = "", y = -len, step = size * 0.09, bl2 = size * 0.22;
    if (s < 3) return '<svg width="' + size + '" height="' + size + '" viewBox="' + (-h) + " " + (-h) + " " + size + " " + size + '" class="wxbarb"><circle r="' + (size * 0.1) + '" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
    var n50 = Math.floor(s / 50), n10 = Math.floor((s % 50) / 10), n5 = (s % 10) >= 5 ? 1 : 0;
    for (var i = 0; i < n50; i++) { parts += '<path d="M0 ' + y + " L" + bl2 + " " + (y + step) + " L0 " + (y + 2 * step) + 'Z" fill="currentColor"/>'; y += 2 * step + 1; }
    for (i = 0; i < n10; i++) { parts += '<line x1="0" y1="' + y + '" x2="' + bl2 + '" y2="' + (y - step) + '"/>'; y += step; }
    if (n5) { if (!n50 && !n10) y += step; parts += '<line x1="0" y1="' + y + '" x2="' + bl2 / 2 + '" y2="' + (y - step / 2) + '"/>'; }
    return '<svg width="' + size + '" height="' + size + '" viewBox="' + (-h) + " " + (-h) + " " + size + " " + size + '" class="wxbarb"><g transform="rotate(' + Math.round(dir || 0) + ')" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">' +
      '<line x1="0" y1="0" x2="0" y2="' + (-len) + '"/>' + parts + "</g></svg>";
  }
  var ON = {}, LYR = {}, NOTE = {};
  function note(k, s) { NOTE[k] = s; var el = document.getElementById("wxn-" + k); if (el) el.textContent = s; legendDraw(); }

  /* weather model for the map layers: Open-Meteo's best-match blend, or one named global model (keyless, through Open-Meteo).
     The choice is a device preference (osap-wx-layers.model). Each is the publisher's raw model output, not a forecaster's view. */
  var MAP_MODELS = [
    ["best_match", "Best match (Open-Meteo blend)", "Open-Meteo picks the best model for each place, mixing in local high-resolution models where they exist."],
    ["ecmwf_ifs025", "ECMWF IFS (Europe)", "European Centre for Medium-Range Weather Forecasts, global 0.25°. Often the most skilful global model."],
    ["ecmwf_aifs025_single", "ECMWF AIFS (Europe, machine-learning)", "ECMWF's machine-learning global model, 0.25°. No gusts."],
    ["gfs_seamless", "NOAA GFS (United States)", "U.S. Global Forecast System, blended with NOAA's high-resolution models over North America."],
    ["icon_seamless", "DWD ICON (Germany)", "German Weather Service global ICON, with its finer European nests."],
    ["ukmo_seamless", "UK Met Office", "UK Met Office Unified Model, global 10 km, with the 2 km UK model over Britain."],
    ["meteofrance_seamless", "Météo-France ARPEGE / AROME", "French global ARPEGE, with the 1.3 km AROME over France. About four days ahead."],
    ["jma_seamless", "JMA (Japan)", "Japan Meteorological Agency global model, with its 5 km model over Japan. No gusts."],
    ["gem_seamless", "ECCC GEM (Canada)", "Environment and Climate Change Canada global GEM, with regional nests over North America."],
    ["cma_grapes_global", "CMA GRAPES (China)", "China Meteorological Administration global GRAPES model, 0.125°. About five days ahead."]
  ];
  var MODEL = MAP_MODELS.some(function (m) { return m[0] === LS.model; }) ? LS.model : "best_match";
  function modelName(id) { var m = MAP_MODELS.filter(function (x) { return x[0] === id; })[0]; return m ? m[1] : id; }
  function modelNote(id) { var m = MAP_MODELS.filter(function (x) { return x[0] === id; })[0]; return m ? m[2] : ""; }

  /* model grid for the cloud, rain, wind, temperature and air-quality layers: points spread over the map view, one request */
  var GRID = { key: "", data: null, aq: null, busy: false }, GRID_H = 96, HOUR = Math.min(GRID_H, LS.hour || 0);
  function gridOn() { return LAY.some(function (l) { return l.grid && ON[l.k]; }); }
  function gridPts() {
    var b = map.dataBounds(), n = map.getSize().x < 600 ? 7 : 11, m = Math.max(4, Math.round(n * map.getSize().y / Math.max(1, map.getSize().x)) + 1), out = [];
    var s = Math.max(-85, b.getSouth()), nn = Math.min(85, b.getNorth()), w = b.getWest(), e = b.getEast();
    if (e - w > 360) { w = -180; e = 180; }
    for (var i = 0; i < m; i++) for (var j = 0; j < n; j++) {
      var lat = s + (nn - s) * (i + 0.5) / m, lon = w + (e - w) * (j + 0.5) / n;
      out.push({ lat: lat, lon: ((lon + 540) % 360) - 180, dlat: (nn - s) / m, dlon: (e - w) / n, x: lon });
    }
    out.box = { s: s, n: nn, w: w, e: e, rows: m, cols: n };
    return out;
  }
  var gridT = null;
  function gridSoon() { clearTimeout(gridT); gridT = setTimeout(gridLoad, 500); }
  function gridLoad() {
    if (!gridOn()) return;
    var P = gridPts(), mod = MODEL, key = mod + "|" + P.map(function (p) { return p.lat.toFixed(1) + "," + p.lon.toFixed(1); }).join(";");
    var needAq = !!ON.aq;
    if (key === GRID.key && GRID.data && (!needAq || GRID.aq)) { gridDraw(); return; }
    GRID.busy = true; note("grid", "Loading " + modelName(mod) + "…");
    var base = "&timeformat=unixtime&timezone=GMT&forecast_days=" + (GRID_H / 24 + 1), mdl = mod === "best_match" ? "" : "&models=" + mod;
    var f = getJSON(OM + "?" + coords(P) + "&hourly=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,precipitation" + base + "&wind_speed_unit=kn" + mdl);
    var a = needAq ? getJSON(OMA + "?" + coords(P) + "&hourly=us_aqi" + base).catch(function (e) { return { err: e.message }; }) : Promise.resolve(null);
    Promise.all([f, a]).then(function (r) {
      if (mod !== MODEL) return;   /* the analyst picked another model while this one loaded */
      GRID = { key: key, pts: P, box: P.box, model: mod, data: asList(r[0]), aq: r[1] && !r[1].err ? asList(r[1]) : null, aqErr: r[1] && r[1].err, busy: false, at: Date.now() };
      note("grid", "");
      gridDraw();
    }, function (e) { if (mod !== MODEL) return; GRID.busy = false; note("grid", modelName(mod) + " did not load (" + e.message + "). Try another model."); });
  }
  function gridIdx(j) {
    var t = (j && j.hourly && j.hourly.time) || [], want = Date.now() / 1000 + HOUR * 3600, bi = 0, bd = 1e12;
    for (var i = 0; i < t.length; i++) { var d = Math.abs(t[i] - want); if (d < bd) { bd = d; bi = i; } }
    return { i: bi, t: t[bi] ? t[bi] * 1000 : null };
  }
  /* which of the chosen layers this model left empty at this hour (the machine-learning model and some others skip cloud, gusts or rain) */
  var GRID_VAR = { cloud: "cloud_cover", rain: "precipitation", wind: "wind_speed_10m", flow: "wind_speed_10m", temp: "temperature_2m" };
  function gridGaps() {
    return Object.keys(GRID_VAR).filter(function (k) {
      return ON[k] && !GRID.data.some(function (j) { var h = j && j.hourly, a = h && h[GRID_VAR[k]]; return a && a[gridIdx(j).i] != null; });
    }).map(function (k) { return LBYK[k].name; });
  }
  /* ---------- smooth model fields ----------
     The model answers on a coarse grid (7 to 11 points across the view). Each field layer is drawn as one picture: every pixel
     blends its four nearest grid points (bilinear), and the colour comes from the same ramp as the legend, so there are no hard
     squares. Rows are placed in Web Mercator, as the map is, so the picture lines up with coasts at every latitude. A grid point the
     model left empty stays clear, never painted as a value. */
  var FIELD = {};
  function mercY(lat) { var r = Math.max(-85, Math.min(85, lat)) * Math.PI / 180; return Math.log(Math.tan(Math.PI / 4 + r / 2)); }
  function fieldDraw(k, vals) {
    var B = GRID.box, rows = B.rows, cols = B.cols, op = opOf(k, LBYK[k].op), col = FIELD_COL[k];
    FIELD[k] = { vals: vals, cols: cols, rows: rows };
    if (FIELD_IN[k]) vals = vals.map(function (v) { return v == null ? null : FIELD_IN[k](v); });
    if (!vals.some(function (v) { return v != null; })) return;
    /* about 3 screen pixels per picture pixel, capped; the browser smooths it further when it scales it to the map */
    var sz = map.getSize(), Wd = Math.max(cols * 8, Math.min(640, Math.round(sz.x / 3))), Ht = Math.max(rows * 8, Math.min(640, Math.round(sz.y / 3)));
    var cv = document.createElement("canvas"); cv.width = Wd; cv.height = Ht;
    var cx = cv.getContext("2d"), img = cx.createImageData(Wd, Ht), d = img.data, yN = mercY(B.n), yS = mercY(B.s);
    for (var py = 0; py < Ht; py++) {
      var my = yN + (yS - yN) * (py + 0.5) / Ht, lat = (2 * Math.atan(Math.exp(my)) - Math.PI / 2) * 180 / Math.PI;
      var fi = Math.max(0, Math.min(rows - 1, (lat - B.s) / (B.n - B.s) * rows - 0.5)), i0 = Math.floor(fi), i1 = Math.min(rows - 1, i0 + 1), di = fi - i0;
      for (var px = 0; px < Wd; px++) {
        var fj = Math.max(0, Math.min(cols - 1, (px + 0.5) / Wd * cols - 0.5)), j0 = Math.floor(fj), j1 = Math.min(cols - 1, j0 + 1), dj = fj - j0;
        var q = [[vals[i0 * cols + j0], (1 - di) * (1 - dj)], [vals[i0 * cols + j1], (1 - di) * dj], [vals[i1 * cols + j0], di * (1 - dj)], [vals[i1 * cols + j1], di * dj]];
        var sw = 0, sv = 0;
        for (var n = 0; n < 4; n++) if (q[n][0] != null) { sv += q[n][0] * q[n][1]; sw += q[n][1]; }
        if (sw < 0.35) continue;   /* mostly next to empty grid points: leave clear */
        var c = col(sv / sw); if (!c) continue;
        var o = (py * Wd + px) * 4; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = Math.round(255 * c[3] * Math.min(1, sw));
      }
    }
    cx.putImageData(img, 0, 0);
    FIELD[k].canvas = cv;
    LYR[k].addLayer(L.imageOverlay(cv.toDataURL("image/png"), [[B.s, B.w], [B.n, B.e]], { pane: "wxpane", opacity: op, interactive: false, className: "wxfield" }));
  }
  function gridDraw() {
    ["cloud", "rain", "wind", "temp", "aq"].forEach(function (k) { if (LYR[k]) LYR[k].clearLayers(); });
    if (LYR.hit) LYR.hit.clearLayers();
    if (!GRID.data) return;
    if (!LYR.hit) LYR.hit = L.layerGroup();
    var anyCell = ["cloud", "rain", "wind", "temp", "aq"].some(function (k) { return ON[k]; });
    if (anyCell) LYR.hit.addTo(map); else map.removeLayer(LYR.hit);
    var tt = null, small = map.getSize().x / ((GRID.box && GRID.box.cols) || 8) < 66, V = { cloud: [], rain: [], temp: [], aq: [] };
    GRID.pts.forEach(function (p, n) {
      var j = GRID.data[n];
      if (!j || !j.hourly) { V.cloud[n] = V.rain[n] = V.temp[n] = V.aq[n] = null; return; }
      var ix = gridIdx(j), i = ix.i, h = j.hourly; tt = ix.t;
      var b = [[p.lat - p.dlat / 2, p.x - p.dlon / 2], [p.lat + p.dlat / 2, p.x + p.dlon / 2]], c = [p.lat, p.x];
      function v(k) { return h[k] && h[k][i] != null ? h[k][i] : null; }
      var T = v("temperature_2m"), S = v("wind_speed_10m"), G = v("wind_gusts_10m"), Pr = v("precipitation"), Cc = v("cloud_cover");
      var aqv = GRID.aq && GRID.aq[n] && GRID.aq[n].hourly ? GRID.aq[n].hourly.us_aqi[gridIdx(GRID.aq[n]).i] : null;
      V.cloud[n] = Cc; V.rain[n] = Pr; V.temp[n] = T; V.aq[n] = aqv == null ? null : aqv;
      // every grid cell opens the model's values for that cell, the valid time and where they came from (an invisible square over the cell)
      var pop = '<div class="pop"><div class="tier">Model forecast grid cell · ' + esc(modelName(GRID.model)) + '</div><h3>' + esc(p.lat.toFixed(2) + ", " + p.x.toFixed(2)) + '</h3><p class="obs">' +
        esc([T != null ? "Temperature " + degCF(T) : "",
          S != null ? "wind " + Math.round(S) + " kt from " + Math.round(v("wind_direction_10m")) + "°" + (G != null ? ", gusts " + Math.round(G) + " kt" : "") : "",
          Pr != null ? (Pr >= 0.1 ? "rain " + Pr.toFixed(1) + " mm in the hour" : "dry") : "",
          Cc != null ? "cloud " + Math.round(Cc) + "%" : "", aqv != null ? "US AQI " + Math.round(aqv) : ""].filter(Boolean).join(" · ")) +
        "<br>Valid " + esc(ix.t ? zt(ix.t, null, true) : "") + '</p><p class="obs">Source: ' + esc(modelName(GRID.model)) + ' through <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a>' + (aqv != null ? "; air quality CAMS" : "") +
        ", averaged over this cell and blended smoothly between cells on the map. A forecast, not a measurement.</p></div>";
      if (anyCell) LYR.hit.addLayer(L.rectangle(b, { pane: "wxpane", stroke: false, fillColor: "#000", fillOpacity: 0 }).bindPopup(pop, { maxWidth: 300 }));
      function lbl(k, html, w, ay) { LYR[k].addLayer(L.marker(c, { pane: "wxlbl", interactive: false, keyboard: false, icon: L.divIcon({ className: "wxval", html: html, iconSize: [w, 16], iconAnchor: [w / 2, ay == null ? 8 : ay] }) })); }
      if (ON.rain && Pr != null && Pr >= 0.1 && !small) lbl("rain", Pr.toFixed(Pr < 10 ? 1 : 0) + " mm", 48);
      if (ON.temp && T != null) lbl("temp", small ? Math.round(T) + "°" : Math.round(T) + "°C " + Math.round(cToF(T)) + "°F", 64, -6);
      if (ON.wind && S != null) {
        LYR.wind.addLayer(L.marker(c, { pane: "wxlbl", interactive: false, keyboard: false, opacity: opOf("wind", 0.95),
          icon: L.divIcon({ className: "wxbarbi", html: barb(v("wind_direction_10m"), S) + '<span class="wxbv">' + Math.round(S) + (G != null && G >= S + 10 ? "G" + Math.round(G) : "") + "</span>", iconSize: [34, 34], iconAnchor: [17, 17] }) }));
      }
      if (ON.aq && aqv != null) lbl("aq", String(Math.round(aqv)), 34);
    });
    ["temp", "cloud", "rain", "aq"].forEach(function (k) { if (ON[k] && LYR[k]) fieldDraw(k, V[k]); else delete FIELD[k]; });
    flowField();
    var gaps = gridGaps();
    note("grid", tt ? modelName(GRID.model) + ", valid " + zt(tt, null, true) + (gaps.length ? ". This model gives nothing for: " + gaps.join(", ") + "." : "") + (ON.aq && GRID.aqErr ? " Air quality did not load (" + GRID.aqErr + ")." : "") : "");
    var tl = document.getElementById("wx-tlbl"); if (tl) tl.textContent = tt ? (HOUR ? "+" + HOUR + " h · " : "Now · ") + zt(tt, null, true) : (HOUR ? "+" + HOUR + " h" : "Now");
  }

  /* ---------- wind flow: streaks drawn on a canvas, moved by the model wind ----------
     The grid's u/v (knots) is interpolated bilinearly onto a coarse screen lattice after every map move or time step, so each frame only
     reads an array. Streaks fade behind themselves; colour is speed. Paused while the map pans or zooms (and by the browser when the tab
     is hidden). With "reduce motion" set on the device, the streaks are drawn once and left still. */
  var FLOW = { cv: null, ctx: null, raf: 0, parts: [], f: null, cell: 8, cols: 0, rows: 0, on: false, still: false };
  function reduceMotion() { try { return !!(W.matchMedia && W.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } }
  function flowUV(lat, x) {
    var B = GRID.box, D = GRID.data;
    var fi = (lat - B.s) / (B.n - B.s) * B.rows - 0.5, fj = (x - B.w) / (B.e - B.w) * B.cols - 0.5;
    fi = Math.max(0, Math.min(B.rows - 1, fi)); fj = Math.max(0, Math.min(B.cols - 1, fj));
    var i0 = Math.floor(fi), j0 = Math.floor(fj), i1 = Math.min(B.rows - 1, i0 + 1), j1 = Math.min(B.cols - 1, j0 + 1), di = fi - i0, dj = fj - j0;
    function uv(i, j) {
      var d = D[i * B.cols + j], h = d && d.hourly; if (!h) return null;
      var k = gridIdx(d).i, s = h.wind_speed_10m && h.wind_speed_10m[k], dir = h.wind_direction_10m && h.wind_direction_10m[k];
      if (s == null || dir == null) return null;
      var r = dir * Math.PI / 180; return [-s * Math.sin(r), -s * Math.cos(r)];   /* direction the wind comes from, to u (east) and v (north) */
    }
    var a = uv(i0, j0), b = uv(i0, j1), c = uv(i1, j0), d = uv(i1, j1);
    if (!a || !b || !c || !d) return null;
    return [(a[0] * (1 - dj) + b[0] * dj) * (1 - di) + (c[0] * (1 - dj) + d[0] * dj) * di, (a[1] * (1 - dj) + b[1] * dj) * (1 - di) + (c[1] * (1 - dj) + d[1] * dj) * di];
  }
  function flowField() {
    if (!ON.flow || !GRID.data || !GRID.box || !FLOW.cv) return;
    var sz = map.getSize(), C = FLOW.cell, cols = Math.ceil(sz.x / C) + 1, rows = Math.ceil(sz.y / C) + 1, f = new Float32Array(cols * rows * 2);
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      var ll = map.containerPointToLatLng([c * C, r * C]), uv = flowUV(ll.lat, ll.lng), o = (r * cols + c) * 2;
      f[o] = uv ? uv[0] : NaN; f[o + 1] = uv ? uv[1] : NaN;
    }
    FLOW.f = f; FLOW.cols = cols; FLOW.rows = rows;
    if (FLOW.still) flowStill();
    else if (FLOW.on && !FLOW.raf && FLOW.cv.style.display !== "none") FLOW.raf = W.requestAnimationFrame(flowLoop);
  }
  function flowAt(x, y) {
    var C = FLOW.cell, c = Math.round(x / C), r = Math.round(y / C);
    if (!FLOW.f || c < 0 || r < 0 || c >= FLOW.cols || r >= FLOW.rows) return null;
    var o = (r * FLOW.cols + c) * 2, u = FLOW.f[o]; return isNaN(u) ? null : [u, FLOW.f[o + 1]];
  }
  function flowSeed(p) { var sz = map.getSize(); p.x = Math.random() * sz.x; p.y = Math.random() * sz.y; p.age = 30 + Math.floor(Math.random() * 90); return p; }
  function flowSize() {
    var sz = map.getSize(), cv = FLOW.cv, dpr = Math.min(2, W.devicePixelRatio || 1);
    cv.width = sz.x * dpr; cv.height = sz.y * dpr; cv.style.width = sz.x + "px"; cv.style.height = sz.y + "px";
    FLOW.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    L.DomUtil.setPosition(cv, map.containerPointToLayerPoint([0, 0]));
    var n = Math.min(sz.x < 600 ? 1500 : 3500, Math.round(sz.x * sz.y / 320));
    FLOW.parts = []; for (var i = 0; i < n; i++) FLOW.parts.push(flowSeed({}));
  }
  /* one step: fade what is there, then move every streak and draw its new segment, batched by colour */
  function flowStep(fade) {
    var ctx = FLOW.ctx, sz = map.getSize(), K = 0.065, buckets = LEG.flow.ramp.map(function () { return []; });
    /* fade: a gentle step most frames for long trails, a stronger one every 8th so 8-bit alpha rounding cannot leave a faint haze behind */
    if (fade) { ctx.globalCompositeOperation = "destination-in"; ctx.fillStyle = (FLOW.frames || 0) % 8 === 7 ? "rgba(0,0,0,0.85)" : "rgba(0,0,0,0.965)"; ctx.fillRect(0, 0, sz.x, sz.y); ctx.globalCompositeOperation = "source-over"; }
    FLOW.parts.forEach(function (p) {
      var uv = p.age > 0 && flowAt(p.x, p.y);
      if (!uv) { flowSeed(p); return; }
      var x2 = p.x + uv[0] * K, y2 = p.y - uv[1] * K;
      buckets[flowCol(Math.sqrt(uv[0] * uv[0] + uv[1] * uv[1]))].push(p.x, p.y, x2, y2);
      p.x = x2; p.y = y2; p.age--;
      if (p.x < 0 || p.y < 0 || p.x > sz.x || p.y > sz.y) p.age = 0;
    });
    ctx.lineWidth = sz.x < 600 ? 1.5 : 1.8; ctx.lineCap = "round";
    buckets.forEach(function (b, i) {
      if (!b.length) return;
      ctx.strokeStyle = LEG.flow.ramp[i]; ctx.beginPath();
      for (var k = 0; k < b.length; k += 4) { ctx.moveTo(b[k], b[k + 1]); ctx.lineTo(b[k + 2], b[k + 3]); }
      ctx.stroke();
    });
    FLOW.frames = (FLOW.frames || 0) + 1;
  }
  function flowLoop() {
    FLOW.raf = 0;
    if (!FLOW.on || !FLOW.f) return;
    flowStep(true);
    FLOW.raf = W.requestAnimationFrame(flowLoop);
  }
  function flowStill() {
    var sz = map.getSize(); FLOW.ctx.clearRect(0, 0, sz.x, sz.y);
    FLOW.parts.forEach(function (p) { p.age = 40; });
    for (var i = 0; i < 24; i++) flowStep(false);
  }
  function flowGo() {
    if (FLOW.raf) { W.cancelAnimationFrame(FLOW.raf); FLOW.raf = 0; }
    if (!FLOW.on || !FLOW.cv) return;
    FLOW.cv.style.display = ""; FLOW.still = reduceMotion();
    flowSize(); flowField();
  }
  function flowPause() { if (FLOW.raf) { W.cancelAnimationFrame(FLOW.raf); FLOW.raf = 0; } if (FLOW.cv) FLOW.cv.style.display = "none"; }
  function flowSet(on) {
    FLOW.on = !!on;
    if (on && !FLOW.cv) {
      FLOW.cv = L.DomUtil.create("canvas", "wxflow", map.getPane("wxpane"));
      FLOW.ctx = FLOW.cv.getContext("2d");
      map.on("movestart zoomstart", function () { if (FLOW.on) flowPause(); });
      map.on("moveend resize", function () { if (FLOW.on) flowGo(); });
    }
    if (!FLOW.cv) return;
    FLOW.cv.style.opacity = opOf("flow", 0.9);
    if (on) flowGo(); else { flowPause(); FLOW.f = null; }
  }

  /* ---------- time: the model hour, stepped by hand or played ---------- */
  var PLAY = { t: 0 };
  function setHour(h) {
    HOUR = Math.max(0, Math.min(GRID_H, h)); LS.hour = HOUR; lsave();
    var r = document.getElementById("wx-hour"); if (r && +r.value !== HOUR) r.value = HOUR;
    if (GRID.data) gridDraw();
  }
  function playSet(on) {
    clearInterval(PLAY.t); PLAY.t = 0;
    if (on && gridOn()) PLAY.t = setInterval(function () { if (!gridOn()) return playSet(false); setHour(HOUR >= GRID_H ? 0 : HOUR + 3); }, 900);
    var b = document.getElementById("wx-play");
    if (b) { b.setAttribute("aria-pressed", String(!!PLAY.t)); b.textContent = PLAY.t ? "❚❚" : "▶"; b.title = PLAY.t ? "Pause" : "Play the next four days, 3 hours a step"; b.setAttribute("aria-label", b.title); }
  }

  /* storm intensity by the agency's forecast wind, knots: the usual tropical-depression / storm / category 1-5 steps */
  var STORM_CAT = [[34, "depression", "#6ab0f0"], [64, "storm", "#22b5a5"], [83, "category 1", "#f2d04c"], [96, "category 2", "#f2a04a"], [113, "category 3", "#eb6040"], [137, "category 4", "#c8326e"], [1e9, "category 5", "#8e2bb0"]];
  function stormCat(kt) { if (kt == null) return ["wind not given", "#b0b8c0"]; for (var i = 0; i < STORM_CAT.length; i++) if (kt < STORM_CAT[i][0]) return [STORM_CAT[i][1], STORM_CAT[i][2]]; return ["category 5", "#8e2bb0"]; }
  /* the cone: for each pair of consecutive positions with an uncertainty radius, the convex hull of both circles, as one ring each */
  function stormCone(tr) {
    function circ(x) { var r = x.r_km || 0, out = [], k = Math.cos(x.lat * Math.PI / 180) || 1; for (var a = 0; a < 360; a += 15) out.push([x.lat + r / 111.2 * Math.cos(a * Math.PI / 180), x.lon + r / (111.2 * k) * Math.sin(a * Math.PI / 180)]); return out; }
    function hull(P) {
      P = P.slice().sort(function (a, b) { return a[1] - b[1] || a[0] - b[0]; });
      function cr(o, a, b) { return (a[1] - o[1]) * (b[0] - o[0]) - (a[0] - o[0]) * (b[1] - o[1]); }
      var lo = [], up = [], i;
      for (i = 0; i < P.length; i++) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], P[i]) <= 0) lo.pop(); lo.push(P[i]); }
      for (i = P.length - 1; i >= 0; i--) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], P[i]) <= 0) up.pop(); up.push(P[i]); }
      return lo.slice(0, -1).concat(up.slice(0, -1));
    }
    var rings = [];
    for (var i = 0; i + 1 < tr.length; i++) { if (!tr[i + 1].r_km) continue; rings.push(hull(circ(tr[i]).concat(circ(tr[i + 1])))); }
    return rings;
  }
  /* tropical cyclones: the app's JMA/JTWC tracks, nowCOAST cones and tracks (NHC, CPHC, JTWC), GDACS storm points */
  function stormLayer(op) {
    var g = L.layerGroup(), col = { JMA: "#c62828", JTWC: "#6a1b9a", GDACS: "#ef6c00" };
    g.addLayer(L.tileLayer.wms(NOWCOAST + "tropical_cyclones/wms", { layers: "tropical_cyclone_cone_of_uncertainty_forecast,tropical_cyclone_track_forecast,tropical_cyclone_intensity_forecast",
      format: "image/png", transparent: true, version: "1.3.0", pane: "wxpane", opacity: op, attribution: "NOAA nowCOAST" }));
    ((W.ASAP_STORMS || {}).storms || []).forEach(function (st) {
      st.products.forEach(function (p) {
        var c = col[p.agency] || "#c62828";
        // the storm's past track, forecast track and forecast circles open the same pop-up as its position, each saying which part it is
        var src = '<p class="obs"><a href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer">' + esc(p.agency) + " product</a>. The agency's statement, not confirmed here.</p></div>";
        function part(what) { return '<div class="pop"><div class="tier">Tropical cyclone · ' + esc(p.agencyName || p.agency) + "</div><h3>" + esc((p.cat ? p.cat + " " : "") + st.name) + '</h3><p class="obs">' + what + "</p>" + src; }
        /* each line sits on a white casing so it reads over every basemap, rain and cloud */
        function line(pts, dash, w, what) {
          var ll = pts.map(function (x) { return [x.lat, x.lon]; });
          g.addLayer(L.polyline(ll, { pane: "wxvec", color: "#fff", weight: w + 3, opacity: 0.85 * op, interactive: false }));
          g.addLayer(L.polyline(ll, { pane: "wxvec", color: c, weight: w, dashArray: dash, opacity: op }).bindPopup(part(what)));
        }
        if (p.past && p.past.length > 1) line(p.past, null, 2.5, "Track so far, as the agency reported it");
        if (!p.now) return;
        var tr = [p.now].concat(p.fc || []);
        /* the agency's uncertainty circles joined into one soft cone (each pair of circles wrapped in its hull, filled as one shape) */
        var cone = stormCone(tr);
        if (cone.length) g.addLayer(L.polygon(cone, { pane: "wxvec", stroke: false, fillColor: c, fillOpacity: 0.16 * op, fillRule: "nonzero", interactive: false }));
        (p.fc || []).forEach(function (x) { if (x.r_km) g.addLayer(L.circle([x.lat, x.lon], { pane: "wxvec", radius: x.r_km * 1000, stroke: false, fillOpacity: 0 })
          .bindPopup(part("Forecast position" + (x.t ? " for " + esc(String(x.t).replace("T", " ")) : "") + ", within about " + Math.round(x.r_km) + " km (the agency's uncertainty circle)"))); });
        if (tr.length > 1) line(tr, "7 5", 2.5, "Forecast track");
        /* forecast points: a dot coloured by the agency's forecast wind (the key in the legend), labelled with the time, every 24 h */
        (p.fc || []).forEach(function (x) {
          var k = stormCat(x.wind_kt), lab = (x.t ? zOnly(Date.parse(String(x.t).replace(/Z?$/, "Z"))) + " " + dayLbl(Date.parse(String(x.t).replace(/Z?$/, "Z")), "UTC").split(" ")[0] : "+" + x.h + " h") + (x.wind_kt != null ? " · " + x.wind_kt + " kt" : "");
          var m = L.circleMarker([x.lat, x.lon], { pane: "wxvec", radius: 5.5, color: "#1b1f24", weight: 1.5, fillColor: k[1], fillOpacity: op, opacity: op })
            .bindPopup(part("Forecast for " + esc(x.t ? String(x.t).replace("T", " ") : "+" + x.h + " h") + ": " + esc([x.wind_kt != null ? x.wind_kt + " kt (" + k[0] + ")" : "", x.gust_kt != null ? "gusts " + x.gust_kt + " kt" : "", x.cat || ""].filter(Boolean).join(", "))));
          if (x.h && x.h % 24 === 0) m.bindTooltip(esc(lab), { permanent: true, direction: "right", offset: [7, 0], className: "sttime" });
          g.addLayer(m);
        });
        g.addLayer(wxMark([p.now.lat, p.now.lon], "a_hydromet", c, 0.9, { pane: "wxvec", radius: 9, color: "#fff", weight: 2, fillColor: c, fillOpacity: 1 })
          .bindPopup(part(esc([p.now.wind_kt != null ? p.now.wind_kt + " kt" : "", p.now.pressure ? p.now.pressure + " hPa" : "", p.now.course ? "moving " + p.now.course : ""].filter(Boolean).join(" · "))))
          .bindTooltip(esc(st.name + (p.now.wind_kt != null ? " · " + p.now.wind_kt + " kt" : "")), { permanent: true, direction: "right", offset: [10, 0], className: "stlbl" }));
      });
    });
    ((W.ASAP_GDACS || {}).events || []).forEach(function (e) {
      if (e.type !== "TC" || e.current === false || e.lat == null) return;
      var c = { Red: "#c62828", Orange: "#ef6c00", Green: "#2e7d32" }[e.alert] || "#555";
      g.addLayer(wxMark([e.lat, e.lon], "a_hydromet", c, 0.75, { pane: "wxvec", radius: 7, color: "#fff", weight: 1.5, fillColor: c, fillOpacity: 0.95 })
        .bindPopup('<div class="pop"><div class="tier">GDACS ' + esc(e.alert || "") + ' alert</div><h3>' + esc(e.name) + '</h3><p class="obs">' + esc(e.severity || "") + ' · <a href="' + esc(e.url) + '" target="_blank" rel="noopener noreferrer">GDACS report</a></p></div>'));
    });
    return g;
  }
  /* storms and warnings are drawn with event icons, the agency's or alert level's colour as the dot */
  var GTYPE = { TC: "a_hydromet", FL: "a_flood", DR: "a_drought", EQ: "a_quake", VO: "a_volcano", WF: "a_wildfire", TS: "a_tsunami" };
  function wxMark(ll, k, col, sc, st, op) {
    var S = W.OSAP_SYM; if (!S || !S.mark) return L.circleMarker(ll, st);
    return S.mark(ll, S.d[k] ? k : "a_incident", { pane: st.pane, badge: col, scale: sc, opacity: op == null ? 1 : Math.max(0.35, op) });
  }
  /* warnings: GDACS alerts, PDC hazards for the open country, U.S. NWS warning areas */
  var NWS = { at: 0, g: null };
  function warnLayer(op) {
    var g = L.layerGroup(), C = { Red: "#c62828", Orange: "#ef6c00", Green: "#2e7d32" };
    ((W.ASAP_GDACS || {}).events || []).forEach(function (e) {
      if (e.current === false || e.lat == null || e.type === "EQ") return;
      g.addLayer(wxMark([e.lat, e.lon], GTYPE[e.type] || "a_incident", C[e.alert] || "#555", 0.75, { pane: "wxvec", radius: 7, color: "#fff", weight: 1.5, fillColor: C[e.alert] || "#555", fillOpacity: op }, op)
        .bindPopup('<div class="pop"><div class="tier">GDACS ' + esc(e.alert || "") + " alert · " + esc(e.type) + "</div><h3>" + esc(e.name) + '</h3><p class="obs">' + esc([e.from ? "from " + e.from.slice(0, 10) : "", e.to ? "to " + e.to.slice(0, 10) : ""].join(" ")) +
          ' · <a href="' + esc(e.url) + '" target="_blank" rel="noopener noreferrer">GDACS report</a>. A disaster-alert model score, not an official warning.</p></div>'));
    });
    loadX(cc()).then(function () {
      if (!ON.warn) return;
      var X = W.OSAP_XC && W.OSAP_XC[cc()];
      ((X && X.items) || []).forEach(function (i) {
        if (i.f !== "pdc" || i.la == null) return;
        var lvl = /WARNING/.test(i.t) ? "#c62828" : /WATCH/.test(i.t) ? "#ef6c00" : "#2e7d32";
        g.addLayer(wxMark([i.la, i.lo], W.OSAP_SYM && W.OSAP_SYM.classify ? W.OSAP_SYM.classify(i.k || "", i.t || "") : "a_incident", lvl, 0.7, { pane: "wxvec", radius: 6, color: "#fff", weight: 1.5, fillColor: lvl, fillOpacity: op }, op)
          .bindPopup('<div class="pop"><div class="tier">Pacific Disaster Center · ' + esc(i.k || "") + "</div><h3>" + esc(i.t) + '</h3><p class="obs">' + esc(i.d ? i.d.replace("T", " ") + ", as published" : "") +
            ' · <a href="' + esc(i.u) + '" target="_blank" rel="noopener noreferrer">DisasterAWARE</a></p></div>'));
      });
    });
    /* NWS polygons only when the map shows part of the United States */
    var b = map.dataBounds();
    if (b.intersects(L.latLngBounds([[17, -180], [72, -64]])) || b.intersects(L.latLngBounds([[13, 144], [22, 146]]))) {
      var draw = function (fc) {
        if (!ON.warn) return;
        g.addLayer(L.geoJSON(fc, { pane: "wxvec", style: function (f) {
          var s = f.properties.severity, c = s === "Extreme" || s === "Severe" ? "#c62828" : s === "Moderate" ? "#ef6c00" : "#2e7d32";
          return { color: c, weight: 1.2, fillColor: c, fillOpacity: 0.18 * op, opacity: op };
        }, filter: function (f) { return !!f.geometry; }, onEachFeature: function (f, l) {
          var p = f.properties;
          l.bindPopup('<div class="pop"><div class="tier">U.S. National Weather Service · ' + esc(p.severity || "") + "</div><h3>" + esc(p.event) + '</h3><p class="obs">' + esc(p.headline || "") +
            '</p><p class="obs">' + esc(p.areaDesc || "").slice(0, 300) + ' · <a href="' + esc(p["@id"] || "https://alerts.weather.gov/") + '" target="_blank" rel="noopener noreferrer">NWS alert</a></p></div>', { maxWidth: 320 });
        } }));
      };
      if (NWS.g && Date.now() - NWS.at < 10 * 60 * 1000) draw(NWS.g);
      else getJSON("https://api.weather.gov/alerts/active?status=actual&message_type=alert").then(function (j) { NWS = { at: Date.now(), g: j }; draw(j); }, function (e) { note("warn", "NWS alerts did not load (" + e.message + ")."); });
    }
    return g;
  }

  function setLayer(k, on) {
    var l = LBYK[k];
    ON[k] = !!on; LS[k] = !!on; lsave();
    if (l.mirror) {
      var src = document.querySelector('#ml-ds input[data-fx="' + l.mirror + '"]'), DX = window.OSAP_DISASTERX;
      if (src && src.checked !== !!on) { src.checked = !!on; src.dispatchEvent(new Event("change", { bubbles: true })); }
      else if (!src && DX) DX.set(l.mirror, !!on);
    } else if (l.grid) {
      if (!LYR[k]) LYR[k] = L.layerGroup();
      if (on) { LYR[k].addTo(map); gridSoon(); } else { map.removeLayer(LYR[k]); LYR[k].clearLayers(); }
      if (k === "flow") flowSet(on);
      if (GRID.data) gridDraw();   /* also clears the cell pop-up squares once the last model layer is off */
      if (!gridOn()) playSet(false);
    } else {
      if (LYR[k]) { map.removeLayer(LYR[k]); LYR[k] = null; }
      if (on) LYR[k] = l.make(opOf(k, l.op)).addTo(map);
    }
    var row = document.querySelector('.wxrow[data-wxrow="' + k + '"]'); if (row) row.classList.toggle("on", !!on);
    var cb = document.querySelector('#ml-wx input[data-wxl="' + k + '"]'); if (cb && cb.checked !== !!on) cb.checked = !!on;
    legendDraw();
  }
  function setOp(k, v) {
    var l = LBYK[k]; LS["op_" + k] = v; lsave();
    if (l.mirror) { var s = document.getElementById("ml-op"); if (s) { s.value = v; s.dispatchEvent(new Event("input", { bubbles: true })); } return; }
    if (k === "flow") { if (FLOW.cv) FLOW.cv.style.opacity = v; return; }
    if (l.grid) { if (GRID.data) gridDraw(); return; }
    if (LYR[k]) { map.removeLayer(LYR[k]); LYR[k] = l.make(v).addTo(map); }
  }
  function panelHtml() {
    var grp = "";
    /* the Weather view (forecasts, warnings, storms) opens from here: weather sits with the map overlays, not the data sets */
    var wxv = document.querySelector('#view-seg button[data-view="weather"]');
    return '<div id="ml-wx"><div class="mlh">Weather</div>' +
      (wxv ? '<button type="button" class="wxopen" data-wxopen="1">Open forecasts and warnings</button>' : "") +
      '<details class="wxreps"><summary>Weather reports and night light</summary>' +
      '<button type="button" class="wxopen" data-wxeasy="1">Easy-read weather: pictures by day, in plain words</button>' +
      '<button type="button" class="wxopen" data-wxbrief="1">One-page weather brief: ' + esc(placeLabel()) + "</button>" +
      '<button type="button" class="wxopen" data-wxbpick="1" aria-pressed="false">Weather brief for a spot: tap the map</button>' +
      '<p class="mlkey">For an area, draw it with Area, then Weather brief. Long-press any point, then Plans, for a brief there.</p>' +
      '<button type="button" class="wxopen" data-ilopen="1">Night illumination: sun, twilight and moon</button></details>' +
      /* the weather model and the forecast hour drive every model layer below (rain, cloud, wind, temperature) */
      '<div class="wxmodel"><label class="mlop">Weather model <select id="wx-model">' + MAP_MODELS.map(function (m) { return '<option value="' + m[0] + '"' + (m[0] === MODEL ? " selected" : "") + ">" + esc(m[1]) + "</option>"; }).join("") +
      '</select></label><i class="wxl" id="wx-mnote">' + esc(modelNote(MODEL)) + "</i>" +
      '<div class="wxtime"><button type="button" class="wxbtn" id="wx-play" aria-pressed="false" title="Play the next four days, 3 hours a step" aria-label="Play the next four days, 3 hours a step">▶</button>' +
      '<input type="range" id="wx-hour" min="0" max="' + GRID_H + '" step="1" value="' + HOUR + '" aria-label="Forecast hour, 0 to ' + GRID_H + ' hours ahead"><output id="wx-tlbl" class="wxl">' + (HOUR ? "+" + HOUR + " h" : "Now") + "</output></div>" +
      '<output id="wxn-grid" class="wxl"></output></div>' +
      /* the flood rows mirror the Flooding rows higher up the same panel: listed once, up there */
      LAY.filter(function (l) { return !l.mirror || !document.querySelector('#ml-ds input[data-fx="' + l.mirror + '"]'); }).map(function (l) {
        var g = l.grp !== grp ? (grp = l.grp, "") : "";
        var chk = l.mirror ? !!(document.querySelector('#ml-ds input[data-fx="' + l.mirror + '"]') || {}).checked : !!ON[l.k];
        return g + '<div class="wxrow' + (chk ? " on" : "") + '" data-wxrow="' + l.k + '"><label class="mlrow"><input type="checkbox" data-wxl="' + l.k + '"' + (chk ? " checked" : "") + "><span><b>" + esc(l.name) + "</b><i>" + esc(l.note) + '</i><i class="wxlic">' + esc(l.lic) + "</i>" +
          '<i class="wxnote" id="wxn-' + l.k + '">' + esc(NOTE[l.k] || "") + "</i></span></label>" +
          '<div class="wxmore"><div class="wxleg">' + l.legend() + "</div>" + (l.extra ? l.extra() : "") +
          '<label class="mlop">Opacity <input type="range" min="0.1" max="1" step="0.05" value="' + (l.mirror ? (lsGet("asap-map-layers") || {}).op || 0.6 : opOf(l.k, l.op)) + '" data-wxop="' + l.k + '"></label></div></div>';
      }).join("") + '<p class="mlkey">Model layers are the chosen weather model&rsquo;s forecast (through Open-Meteo) on a coarse grid across the map view, blended smoothly between grid points; not observations. Rain radar and satellite layers are the publishers&rsquo; images.</p></div>';
  }
  function mountPanel() {
    var ex = W.ASAP_MAPLAYERS && W.ASAP_MAPLAYERS.panel && W.ASAP_MAPLAYERS.panel();
    if (!ex || document.getElementById("ml-wx")) return !!ex;
    var d = document.createElement("div"); d.innerHTML = panelHtml(); ex.insertBefore(d.firstChild, ex.firstChild);
    var box = document.getElementById("ml-wx");
    box.addEventListener("change", function (e) {
      var t = e.target;
      if (t.dataset.wxl) setLayer(t.dataset.wxl, t.checked);
      else if (t.id === "wx-model") {
        MODEL = t.value; LS.model = MODEL; lsave(); GRID.key = "";
        var mn = document.getElementById("wx-mnote"); if (mn) mn.textContent = modelNote(MODEL);
        if (gridOn()) gridLoad();
      }
    });
    box.addEventListener("input", function (e) {
      var t = e.target;
      if (t.dataset.wxop) setOp(t.dataset.wxop, parseFloat(t.value));
      else if (t.id === "wx-hour") { playSet(false); setHour(+t.value); }
    });
    box.addEventListener("click", function (e) {
      /* Play with no model layer on plays the rain forecast (QA note 28 Dec 2026: Play with only Rain radar ticked "plays nothing") */
      if (e.target.id === "wx-play") { if (!gridOn()) setLayer("rain", true); playSet(!PLAY.t); return; }
      var b = e.target.closest && e.target.closest("[data-wxopen]"), v = document.querySelector('#view-seg button[data-view="weather"]'); if (!b || !v) return;
      v.click(); document.dispatchEvent(new CustomEvent("osap:dsopen", { detail: "weather" }));
    });
    /* keep the mirrored flood rows in step with the layers themselves: index.html's setFlood says each change, whether made
       by a tick, by Clear map or by a tab change */
    function mirrorSync(fx, v) {
      LAY.forEach(function (l) {
        if (l.mirror !== fx) return;
        var mine = box.querySelector('input[data-wxl="' + l.k + '"]'); if (mine) mine.checked = v;
        var row = box.querySelector('.wxrow[data-wxrow="' + l.k + '"]'); if (row) row.classList.toggle("on", v);
        ON[l.k] = v;
      });
      legendDraw();
    }
    document.addEventListener("osap:floodx", function (e) { var d = e.detail || {}; if (d.id) mirrorSync(d.id, !!d.on); });
    return true;
  }
  /* a satellite flood layer's real state (index.html's window.OSAP_DISASTERX), not a tick that may be stale */
  function floodOn(fx) {
    var DX = window.OSAP_DISASTERX, x = DX && DX.list().filter(function (y) { return y.id === fx; })[0];
    return x ? !!x.on : !!(document.querySelector('#ml-ds input[data-fx="' + fx + '"]') || {}).checked;
  }
  /* the map legend: one small box listing the weather layers that are on */
  var legCtl = null;
  function legendDraw() {
    if (!map) return;
    var on = LAY.filter(function (l) { return l.mirror ? floodOn(l.mirror) : ON[l.k]; });
    if (!on.length) { if (legCtl) { map.removeControl(legCtl); legCtl = null; } return; }
    if (!legCtl) {
      var Ctl = L.Control.extend({ options: { position: "bottomleft" }, onAdd: function () { var d = L.DomUtil.create("div", "leaflet-control wxlegend"); L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d); return d; } });
      legCtl = new Ctl().addTo(map);
    }
    var el = legCtl.getContainer(), open = !LS.legHidden;
    el.innerHTML = '<button type="button" class="wxlegb" aria-expanded="' + open + '">Weather legend</button>' + (open ? on.map(function (l) {
      return '<div class="wxli"><b>' + esc(l.name) + "</b>" + (l.grid && NOTE.grid ? ' <span class="wxl">' + esc(NOTE.grid) + "</span>" : NOTE[l.k] ? ' <span class="wxl">' + esc(NOTE[l.k]) + "</span>" : "") + "<div>" + l.legend() + "</div>" + (l.k === "radar" ? radarAlt() : "") + "</div>";
    }).join("") : "");
    Array.prototype.forEach.call(el.querySelectorAll("[data-wxalt]"), function (b) { b.onclick = function () { setLayer(b.getAttribute("data-wxalt"), true); }; });
    el.querySelector(".wxlegb").onclick = function () { LS.legHidden = !LS.legHidden; lsave(); legendDraw(); };
  }

  /* ---------- credits: add the new weather sources, with their licences, to the Credits box ---------- */
  var CRED = ['Operational weather brief and model map layers: <a href="https://open-meteo.com/">Open-Meteo.com</a> forecast, marine and air-quality APIs (CC BY 4.0; air quality contains modified Copernicus Atmosphere Monitoring Service information).',
    'Weather models on the map, through Open-Meteo: ECMWF IFS and AIFS (CC BY 4.0), NOAA GFS (public domain), DWD ICON, UK Met Office, Météo-France ARPEGE/AROME, JMA, ECCC GEM and CMA GRAPES, each the publishing service&rsquo;s open data.',
    'Weather region list (provinces and states): <a href="https://www.naturalearthdata.com/">Natural Earth</a> admin-1 boundaries (public domain). Town search: <a href="https://open-meteo.com/en/docs/geocoding-api">Open-Meteo geocoding</a> with <a href="https://www.geonames.org/">GeoNames</a> places (CC BY 4.0).',
    'Rain radar: national weather-service networks: <a href="https://eccc-msc.github.io/open-data/licence/readme_en/">ECCC MSC GeoMet</a> (Environment and Climate Change Canada, Open Government Licence &ndash; Canada), NOAA <a href="https://nowcoast.noaa.gov/">nowCOAST</a> (public domain), <a href="https://www.dwd.de/">Deutscher Wetterdienst</a> (GeoNutzV / CC BY 4.0), Finnish Meteorological Institute and KNMI (CC BY 4.0), <a href="https://www.jma.go.jp/jma/en/copyright.html">Japan Meteorological Agency</a> (Government of Japan Standard Terms of Use).',
    'Satellite rain estimate: NASA GPM IMERG via <a href="https://www.earthdata.nasa.gov/eosdis/science-system-description/eosdis-components/gibs">NASA GIBS</a> (public domain).',
    'Satellite infrared mosaic, tropical cyclone cones and tracks: NOAA <a href="https://nowcoast.noaa.gov/">nowCOAST</a> (U.S. Government work, public domain).',
    'Warning areas in the United States: NOAA <a href="https://www.weather.gov/documentation/services-web-api">National Weather Service API</a> (public domain). Hazards: Pacific Disaster Center DisasterAWARE; GDACS.'];
  function creditsAdd() {
    var el = document.getElementById("credits");
    if (!el || el.hidden || el.querySelector("#wx-credits")) return;
    var hs = el.querySelectorAll("h3"), h = null;
    for (var i = 0; i < hs.length; i++) if (/^Weather/.test(hs[i].textContent)) h = hs[i];
    var ul = h && h.nextElementSibling;
    if (!ul) return;
    CRED.forEach(function (c, n) { var li = document.createElement("li"); if (!n) li.id = "wx-credits"; li.innerHTML = c; li.querySelectorAll("a").forEach(function (a) { a.target = "_blank"; a.rel = "noopener"; }); ul.appendChild(li); });
  }

  /* ---------- styles ---------- */
  function css() {
    var s = document.createElement("style");
    s.textContent = [
      "#wx-ops .wxplace{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:4px 0}#wx-ops .wxplace select{max-width:100%;min-width:0;flex:0 1 auto;font:inherit}#wx-ops .wxplace label{display:flex;gap:4px;align-items:center;max-width:100%;min-width:0}",
      "#wx-ops .wxplace form{display:flex;gap:4px}#wx-ops .wxplace input{width:10em;font:inherit}#wx-ops .wxfound{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0}.wxpicking,.wxpicking .leaflet-interactive{cursor:crosshair!important}",
      "svg.wxmg{display:block;width:100%;height:auto;max-width:800px;font:10px system-ui,sans-serif}.wxmg .mgday{fill:rgba(120,140,160,.08)}.wxmg .mggrid{stroke:rgba(128,128,128,.3);stroke-width:.6}",
      ".wxmg .mgax,.wxmg .mglbl{fill:currentColor;opacity:.75}.wxmg .mgtemp{fill:none;stroke:#c62828;stroke-width:1.8}.wxmg .mgdew{fill:none;stroke:#2e7d32;stroke-width:1.2;stroke-dasharray:4 3}",
      ".wxmg .mgrain{fill:#1565c0}.wxmg .mgcloud{fill:#78909c}.wxmg .mgwind{fill:none;stroke:#37474f;stroke-width:1.6}.wxmg .mggust{fill:none;stroke:#8d6e63;stroke-width:1;stroke-dasharray:2 2}",
      ".wxmg .mgarrow{fill:none;stroke:#37474f;stroke-width:1.3}.wxmg .mgnow{stroke:#f9a825;stroke-width:1.2}html.dark .wxmg .mgwind,html.dark .wxmg .mgarrow{stroke:#cfd8dc}",
      ".mgkey{font-size:10.5px;display:flex;flex-wrap:wrap;gap:3px 10px;align-items:center;margin:2px 0 6px}.mgkey .k{display:inline-block;width:14px;height:3px;margin-right:3px;vertical-align:middle}",
      ".mgkey .kt{background:#c62828}.mgkey .kd{background:#2e7d32}.mgkey .kr{background:#1565c0;height:8px}.mgkey .kw{background:#37474f}.mgkey .kg{background:#8d6e63}.mgkey .kc{background:#78909c;height:8px}",
      /* on screen, wide report tables scroll sideways inside their own box so the page never runs past a phone's edge; print is unchanged */
      "@media screen and (max-width:860px){.wxrp{overflow-wrap:anywhere}.wxrp table.wxbt{display:block;max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}.wxrp table.wxbt th,.wxrp table.wxbt td{overflow-wrap:normal}}",
      "#brief .wxrp table.wxbt td:first-child{white-space:nowrap}table.wxm td.wxt{overflow-wrap:normal;word-break:normal}@media screen{#brief table.wxm td.wxt{white-space:nowrap}}",
      ".wxrp{margin-bottom:18px}.wxrp table.wxhr{font-size:.9em}.wxrp table.wxhr td,.wxrp table.wxhr th{padding:1px 2px;white-space:nowrap}.wxrp tr.wxday td{border-top:1.5px solid #12324a}.wxrp tr.hot td,.wxrp td.hot{background:#fff3e0}",
      ".wxrp td.wxconf{font-weight:700}.wxrp td.wxcH{color:#2e7d32}.wxrp td.wxcM{color:#b26a00}.wxrp td.wxcL{color:#c62828}.wxrp table.wxbt{table-layout:auto}.wxrp table.wxbt td:first-child{white-space:nowrap}",
      "@media print{html.briefing .wxbp p.wxthr{column-count:2;column-gap:12px;font-size:.8em}html.briefing table.wxm th:first-child{width:84px}html.briefing table.wxm td{padding:0 2px;line-height:1.2}html.briefing .wxrp{margin:0}html.briefing .wxrp+.wxrp{break-before:page;page-break-before:always}html.briefing .wxrp tr{break-inside:avoid}html.briefing .wxrp{font-size:8.6px}html.briefing .wxrp table.wxhr{font-size:7.8px}}",
      /* the 5-day chart: one landscape page; on a phone the table scrolls sideways */
      "#brief .wxcp{max-width:1180px;font:10.5px/1.2 Arial,Helvetica,sans-serif;padding:0 0 8px;-webkit-print-color-adjust:exact;print-color-adjust:exact}.wxcp .wxcban{background:#1faa00;color:#111;font-weight:700;text-align:center;font-size:11px;padding:1px 0;letter-spacing:.02em}",
      ".wxcp h2{text-align:center;font-size:20px;margin:6px 0 1px;letter-spacing:.02em}.wxcp .wxcsub{text-align:center;font-weight:700;font-size:11px;margin-bottom:4px}.wxcp footer,.wxcp .wxcleg,.wxcp .wxcthr{margin:3px 10px}",
      ".wxcp table.wxct{width:100%;min-width:960px;border-collapse:collapse;table-layout:fixed}.wxcp col.wxclab{width:88px}.wxcp table.wxct td,.wxcp table.wxct th{border:0;padding:1px 2px;vertical-align:middle;text-align:center;overflow-wrap:normal;white-space:normal}",
      ".wxcp table.wxct th{font-weight:700;font-size:11px;text-align:right;padding-right:5px;color:#111}.wxcp table.wxct td.h0{border-left:1.5px solid #333}.wxcp table.wxct tr:first-child th.wxcday{font-size:15px;text-align:center;border:1.5px solid #333;border-bottom:0}",
      ".wxcp .wxcvert{writing-mode:vertical-rl;text-orientation:upright;letter-spacing:-2px;font-size:9px}.wxcp .wxcicons td{height:48px}.wxcp .wxcico{display:block;margin:0 auto}.wxcp .wxcdust{display:block;font:900 10px Arial;color:#555;letter-spacing:.06em;margin-top:-6px}",
      ".wxcp .wxcpr{color:#1a237e;font-weight:700}.wxcp .wxcmm{color:#555;font-size:.9em}.wxcp .wxctlo b{color:#1565c0;font-size:13px}.wxcp .wxcthi b{color:#d50000;font-size:13px}",
      ".wxcp .wxckv{display:flex;justify-content:space-between;gap:4px;padding:0 4px}.wxcp .wxckv span{color:#1565c0;font-weight:700}.wxcp td.h1 .wxckv span{color:#d50000}.wxcp .wxckv b{color:#1565c0}.wxcp td.h1 .wxckv b{color:#d50000}.wxcp .wxcsm{font-size:8px;line-height:1;text-align:left}",
      ".wxcp .wxcwind{display:flex;align-items:center;justify-content:center;gap:4px}.wxcp .wxcwind b{font-size:11px}.wxcp .wxcxw td{font-size:9px}.wxcp b.wxcx{color:#1565c0}.wxcp b.wxcda{color:#1a237e}",
      ".wxcp tr.wxclight td div{display:flex;justify-content:space-between;padding:0 8px}.wxcp tr.wxclight td span{font-weight:700}.wxcp tr.wxclight td b{color:#6a1b9a;font-weight:600}",
      ".wxcp .wxcil{display:flex;align-items:center;gap:4px;font-size:9px}.wxcp .wxcil svg{flex:1;height:10px;border:1px solid #333}.wxcp tr.wxcimp th{font-size:10.5px;padding-top:0;padding-bottom:0}.wxcp tr.wxcimp td{padding:0;border-left:0!important}",
      ".wxcp svg.wxcbar{display:block;width:100%;height:14px}.wxcp svg.wxcbar text{font:700 10px Arial;fill:#111}.wxcp svg.wxcbar text.wl{fill:#111}.wxcp svg.wxcax{display:block;width:100%;height:12px;background:#fbe3c8}.wxcp svg.wxcax text{font:9px Arial;fill:#111}",
      ".wxcp tr.wxctime td{padding:0;border-left:0!important}.wxcp .wxcsw{display:inline-block;width:12px;height:9px;margin:0 3px 0 8px;vertical-align:middle}.wxcp .wxcsw.g{background:#1b8a1b}.wxcp .wxcsw.a{background:#ffea00;border:1px solid #bbb}.wxcp .wxcsw.r{background:#d50000}",
      ".wxcp .wxcleg{text-align:center;font-size:10.5px}.wxcp .wxcthr{font-size:8px;line-height:1.25;color:#333}.wxcp footer{font-size:8px}",
      "@media print{html.briefing .wxcp{font-size:9.5px}html.briefing .wxcp table.wxct{min-width:0}html.briefing .wxcp .wxscroll{overflow:visible}}",
      "#wx-ops .wxbtns{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 6px}#wx-ops .wxsyn{margin:6px 0;line-height:1.4}",
      ".avwx .avst{border-left:3px solid #8aa;padding:2px 0 4px 8px;margin:6px 0}.avwx .avhd{line-height:1.5}.avwx .avcat{color:#fff;font-weight:700;font-size:11px;padding:0 6px;border-radius:3px;-webkit-print-color-adjust:exact;print-color-adjust:exact}",
      ".avwx .avln{margin-top:3px}.avwx .avk{font-weight:700;font-size:11px;letter-spacing:.03em}.avwx .avdec{margin:2px 0}.avwx code.avraw{display:block;font:12px/1.35 ui-monospace,Menlo,Consolas,monospace;white-space:normal;overflow-wrap:anywhere;padding:2px 0}",
      ".wxcp .wxcav{margin:4px 0 0;border:1.5px solid #333;padding:2px 6px}.wxcp .wxcavh{font-weight:700;font-size:10.5px}.wxcp .avwx.avc .avg{display:grid;grid-template-columns:1fr 1.6fr;gap:0 10px}.wxcp .avwx.avc .avhd{line-height:1.3}.wxcp .avwx.avc code.avraw{font-size:10px;line-height:1.2;padding:0}@media print{.wxcp .avwx.avc code.avraw{font-size:8.5px}.wxcpav h2{font-size:17px;margin:0}.wxcpav table.wxct td,.wxcpav table.wxct th{padding-top:0;padding-bottom:0}.wxcpav .wxcthr,.wxcpav footer{font-size:7.3px;line-height:1.12;margin:2px 8px}}",
      ".wxl{color:var(--muted,#667);font-size:.88em;font-weight:400}",
      ".wxscroll{overflow-x:auto;max-width:100%}#wx-ops table.wxsm{font-size:11px}#wx-ops table.wxsm th{font-size:10px;padding:1px 2px}#wx-ops table.wxsm td{padding:1px 2px}#wx-ops table.wxf{font-size:12px}",
      "table.wxm{border-collapse:collapse;width:100%;font-size:12px;margin:4px 0;table-layout:auto}table.wxm th,table.wxm td{border:1px solid rgba(128,128,128,.35);padding:2px 3px;text-align:center;white-space:nowrap}",
      "table.wxm td.wxt{text-align:left;white-space:normal}table.wxm tr.wxg td{text-align:left;font-weight:600;background:rgba(128,128,128,.12)}table.wxm th{font-weight:600;font-size:11px}",
      "td.wxc{font-weight:700;-webkit-print-color-adjust:exact;print-color-adjust:exact;cursor:help}td.wxg{background:#2e7d32;color:#fff}td.wxa{background:#f9a825;color:#111}td.wxr{background:#c62828;color:#fff}td.wxn{color:#888}",
      "span.wxlegc{display:inline-block;min-width:1.5em;text-align:center;font-weight:700;border-radius:3px;-webkit-print-color-adjust:exact;print-color-adjust:exact}span.wxg{background:#2e7d32;color:#fff}span.wxa{background:#f9a825;color:#111}span.wxr{background:#c62828;color:#fff}.wxleg2{margin:3px 0;font-size:.92em;line-height:1.5}",
      ".wxez{margin:6px 0 10px}.wxstrip{display:grid;grid-template-columns:repeat(auto-fit,minmax(84px,1fr));gap:4px;margin:4px 0 8px}.wxday{display:flex;flex-direction:column;align-items:center;text-align:center;gap:1px;padding:5px 2px;border:1px solid var(--line,#ccd);border-radius:8px;background:var(--surface,#fff);font-size:12px;line-height:1.25}",
      ".wxday svg.wxico{width:40px;height:40px}.wxdk{font-weight:600}.wxdt b{font-size:15px}.wxdl,.wxdf{color:var(--muted,#667)}.wxdf{font-size:11px}.wxez ul.wxezs{margin:4px 0 6px;padding-left:18px;line-height:1.45}.wxez ul.wxezs li{margin:2px 0}",
      "table.wxact{border-collapse:collapse;width:100%;margin:4px 0;font-size:13px}table.wxact caption{text-align:left;font-weight:700;margin-bottom:2px}table.wxact th,table.wxact td{border:1px solid rgba(128,128,128,.35);padding:3px 5px;vertical-align:top;text-align:left}table.wxact th{white-space:nowrap}table.wxact td:last-child{white-space:normal;min-width:12em}.wxez p.note{font-size:.9em}@media (max-width:600px){.wxstrip,.wxep .wxstrip{grid-template-columns:repeat(4,1fr)}table.wxact th,table.wxact td.wxc{white-space:normal}}table.wxact td.wxc{white-space:nowrap;cursor:default}",
      ".wxterms{margin:8px 0}.wxterms summary{cursor:pointer;font-weight:600}.wxterms dl,dl.wxtermp{display:grid;grid-template-columns:max-content 1fr;gap:2px 10px;margin:4px 0}.wxterms dt,dl.wxtermp dt{font-weight:700}.wxterms dd,dl.wxtermp dd{margin:0}",
      ".wxep{font-size:11px}.wxep .wxstrip{grid-template-columns:repeat(7,1fr)}.wxep .wxday{border-color:#bbb;background:#fff;color:#111}@media print{.wxep .wxday{break-inside:avoid}.wxep table.wxact{font-size:10.5px}}",
      /* range picker, time cards and the hour-by-hour table */
      ".wxezr,.wxezd{display:flex;flex-wrap:wrap;gap:4px;margin:2px 0 6px}.wxezr .refresh,.wxezd .refresh{min-height:32px}h4.wxezh{margin:2px 0 4px;font-size:13px}.wxdz{font-size:10px;color:var(--muted,#667)}.wxdkt{font-size:11px;color:var(--muted,#667)}",
      ".wxez[data-ezr=h24] .wxstrip,.wxep .wxez[data-ezr=h24] .wxstrip{grid-template-columns:repeat(auto-fit,minmax(72px,1fr))}.wxez[data-ezr=h72] .wxstrip,.wxep .wxez[data-ezr=h72] .wxstrip{grid-template-columns:repeat(6,1fr)}",
      "@media (max-width:600px){.wxez[data-ezr=h24] .wxstrip,.wxep .wxez[data-ezr=h24] .wxstrip,.wxez[data-ezr=h72] .wxstrip,.wxep .wxez[data-ezr=h72] .wxstrip{grid-template-columns:repeat(4,1fr)}}",
      ".bpage table.wxhh,.bpage table.wxact{table-layout:auto}.bpage table.wxact td:last-child{width:100%}"+
      "table.wxhh{border-collapse:collapse;width:100%;font-size:12px}table.wxhh th,table.wxhh td{border:1px solid rgba(128,128,128,.3);padding:1px 4px;text-align:left;white-space:nowrap;vertical-align:middle}table.wxhh thead th{font-size:11px}table.wxhh svg.wxico{width:18px;height:18px;vertical-align:middle}table.wxhh tr.wxhts td{background:rgba(245,158,11,.14)}table.wxhh .wxl{color:var(--muted,#667);font-size:.9em}",
      ".wxep table.wxhh{font-size:10px}.wxep table.wxhh td,.wxep table.wxhh th{color:#111}@media print{.wxep table.wxhh{font-size:8.6px}.wxep table.wxhh svg.wxico{width:13px;height:13px}.wxep table.wxhh tr{break-inside:avoid}.wxep table.wxhh tr.wxhts td{-webkit-print-color-adjust:exact;print-color-adjust:exact}.wxep .wxez[data-ezr=h72] .wxday,.wxep .wxez[data-ezr=h24] .wxday{font-size:10px;padding:2px 1px;line-height:1.15}.wxep .wxez[data-ezr=h72] .wxday svg.wxico,.wxep .wxez[data-ezr=h24] .wxday svg.wxico{width:28px;height:28px}.wxep .wxez[data-ezr=h72] .wxdt b{font-size:13px}}",
      "b.wxr{background:#c62828;color:#fff;padding:0 3px;-webkit-print-color-adjust:exact;print-color-adjust:exact}b.wxa{background:#f9a825;color:#111;padding:0 3px;-webkit-print-color-adjust:exact;print-color-adjust:exact}",
      "table.wxf td{vertical-align:top}.wxbp table.wxbt{table-layout:auto}.wxbp table.wxbt th,.wxbp table.wxbt td{padding:1px 3px;white-space:nowrap}.wxbp table.wxbt td:first-child{white-space:normal}",
      ".wxbp table.wxm{font-size:inherit}.wxbp details.wxthr summary{cursor:pointer}.wxbp details.wxthr table td{padding:1px 3px}",
      ".wxbp p.wxthr{font-size:.86em;line-height:1.25;margin:3px 0}.wxbp .wxsum{margin:2px 0}.wxbp table.wxbf td{white-space:normal}.wxbp table.wxhz td:first-child{width:80px}table.wxhz td:first-child{white-space:normal;overflow-wrap:break-word}",
      ".wxbp table.wxbt td,.wxbp table.wxbt th{line-height:1.15}.wxbp table.wxbm td,.wxbp table.wxbm th{padding:0 2px;line-height:1.2}.wxbp table.wxbm th .wxl{font-size:.85em}.wxbp p.wxthr,.wxbp footer{font-size:7.6px;line-height:1.2}",
      ".bmeasure .wxbp,html.briefing .wxbp{font-size:8.6px;line-height:1.25}.bmeasure .wxbp h3,html.briefing .wxbp h3{margin:4px 0 1px}.bmeasure .wxbp td,.bmeasure .wxbp th{padding:0 3px}",
      "@media print{.wxscroll{overflow:visible}html.briefing .wxbp{font-size:8.6px;line-height:1.25}html.briefing .wxbp td,html.briefing .wxbp th{padding:0 3px}html.briefing .wxbp .bcols{gap:10px}}",
      "#ml-wx .wxreps{margin:0 0 8px}#ml-wx .wxreps>summary{cursor:pointer;min-height:34px;line-height:34px;font-size:13px;font-weight:600}@media (pointer:coarse){#ml-wx .wxreps>summary{min-height:44px;line-height:44px}}" +
      "#ml-wx .wxopen{display:block;width:100%;margin:2px 0 8px;font:inherit;font-size:13px;font-weight:600;min-height:34px;padding:4px 10px;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:var(--ink);cursor:pointer;text-align:left}" +
      "#ml-wx .wxrow .wxmore{display:none;margin:0 0 6px 24px}#ml-wx .wxrow.on .wxmore{display:block}#ml-wx .wxlic{font-style:normal;opacity:.75;font-size:.9em}#ml-wx .wxnote{font-style:normal;color:var(--accent,#1b6)}",
      "#ml-wx .wxmodel{margin:2px 0 8px;padding:6px 8px;border:1px solid var(--line);border-radius:6px}#ml-wx .wxmodel label.mlop{display:block}#ml-wx .wxmodel select{display:block;width:100%;max-width:100%;box-sizing:border-box;font:inherit;margin-top:2px}#ml-wx .wxmodel>i{display:block;font-style:normal;margin:2px 0 4px}",
      "#ml-wx .wxtime{display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px}#ml-wx .wxtime input{flex:1;min-width:0}#ml-wx .wxtime output{flex-basis:100%;font-weight:600}",
      "#ml-wx .wxbtn{font:inherit;font-size:12px;min-height:30px;min-width:34px;padding:2px 8px;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:var(--ink);cursor:pointer}#ml-wx .wxbtn[aria-pressed=true]{background:var(--accent,#1b6);color:#fff;border-color:transparent}",
      ".wxalt{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 2px}.wxlegend .wxalt .wxbtn{font:inherit;font-size:12px;min-height:30px;padding:2px 8px;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:var(--ink);cursor:pointer}",
      "#ml-wx .wxmore .wxbtn{margin:4px 0}canvas.wxflow{position:absolute;left:0;top:0;pointer-events:none}",
      ".wxramp{display:block;height:9px;border-radius:2px;margin:3px 0 1px;min-width:140px}.wxrl{display:flex;justify-content:space-between;font-size:10.5px;gap:8px}",
      /* legend scale: ticks under the bar at the stops, values centred on each tick (the end ones pinned to the bar's edges) */
      ".wxtk{display:flex;justify-content:space-between;height:3px;margin:-1px 0 0}.wxtk i{width:1px;background:currentColor;opacity:.55}.wxrl.wxrlt{gap:2px;font-variant-numeric:tabular-nums}.wxrl.wxrlt span{flex:1;text-align:center}.wxrl.wxrlt span:first-child{text-align:left}.wxrl.wxrlt span:last-child{text-align:right}",
      ".wxsr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}",
      /* the smooth field pictures are scaled up by the browser: keep that smooth, never pixelated */
      "img.wxfield{image-rendering:auto}",
      /* storm track: forecast point labels and the intensity key */
      ".sttime{font:600 10.5px/14px system-ui,sans-serif;color:#111;background:rgba(255,255,255,.88);border:0;border-radius:3px;box-shadow:0 0 0 1px rgba(0,0,0,.25);padding:0 4px;white-space:nowrap}.sttime:before{display:none}",
      ":root[data-map=dark] .sttime,:root[data-map=grey] .sttime{color:#eef3f7;background:rgba(18,26,34,.88);box-shadow:0 0 0 1px rgba(255,255,255,.25)}",
      ".stkey{display:flex;flex-wrap:wrap;gap:2px 8px;margin-top:3px}.stkey span{display:inline-flex;align-items:center;gap:3px;font-size:10.5px;white-space:nowrap}.stkey i{width:10px;height:10px;border-radius:50%;border:1.5px solid #1b1f24;display:inline-block}",
      ".wxcat{display:inline-flex;align-items:center;gap:3px;font-size:10.5px;margin-right:6px;white-space:nowrap}.wxcat i{display:inline-block;width:10px;height:10px;border-radius:2px;border:1px solid rgba(0,0,0,.25)}",
      ".wxleg img{max-width:100%;height:auto;background:#fff}.wxlegend{background:var(--surface,#fff);color:var(--ink,#111);padding:5px 7px;border-radius:6px;box-shadow:0 1px 4px rgba(0,0,0,.3);max-width:250px;max-height:45vh;overflow:auto;font-size:11px}",
      ".wxlegb{background:none;border:0;padding:0;font:inherit;font-weight:600;cursor:pointer;color:inherit}.wxli{margin-top:5px}.wxli .wxbarb{vertical-align:middle}",
      ".wxval{color:#111;font:600 11px/16px system-ui,sans-serif;text-align:center;text-shadow:0 0 3px #fff,0 0 3px #fff;pointer-events:none}",
      /* barbs keep a thin light halo so they stay readable over satellite imagery and coloured fields; dark maps flip it */
      ".wxbarbi svg{filter:drop-shadow(0 0 1px #fff) drop-shadow(0 0 1px #fff)}:root[data-map=dark] .wxbarbi svg,:root[data-map=grey] .wxbarbi svg{filter:drop-shadow(0 0 1px #000) drop-shadow(0 0 1px #000)}",
      ".wxbarbi{color:#10263a;pointer-events:none}.wxbarbi .wxbv{position:absolute;left:24px;top:18px;font:600 10px/12px system-ui,sans-serif;text-shadow:0 0 3px #fff,0 0 3px #fff}",
      /* the map theme is :root[data-map] (light, grey or dark); barbs turn light on the grey and dark maps */
      ":root[data-map=dark] .wxbarbi,:root[data-map=grey] .wxbarbi{color:#e8f1f8}:root[data-map=dark] .wxbarbi .wxbv,:root[data-map=grey] .wxbarbi .wxbv{text-shadow:0 0 3px #000,0 0 3px #000}"
    ].join("\n");
    document.head.appendChild(s);
  }

  /* ---------- start ---------- */
  function init() {
    L = W.L; css();
    if (!map.getPane("wxpane")) { map.createPane("wxpane"); map.getPane("wxpane").style.zIndex = 425; map.getPane("wxpane").style.pointerEvents = "none"; }
    if (!map.getPane("wxvec")) { map.createPane("wxvec"); map.getPane("wxvec").style.zIndex = 652; }
    if (!map.getPane("wxlbl")) { map.createPane("wxlbl"); map.getPane("wxlbl").style.zIndex = 660; map.getPane("wxlbl").style.pointerEvents = "none"; }
    var mo = new MutationObserver(function () {
      mountSection(); mountPanel(); creditsAdd();
    });
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
    mountSection(); mountPanel();
    /* weather layers start off, like every other map extra (the page switches them off on start and on each tab change);
       the analyst ticks the ones wanted in the Layers menu */
    map.on("moveend", function () { if (ON.radar) radarNote(); if (gridOn()) gridSoon(); if (ON.warn && LYR.warn) { map.removeLayer(LYR.warn); LYR.warn = warnLayer(opOf("warn", 0.8)).addTo(map); } });
    setInterval(function () { if (ON.radar && LYR.radar) { map.removeLayer(LYR.radar); LYR.radar = LBYK.radar.make(opOf("radar", 0.75)).addTo(map); } }, 10 * 60 * 1000);
    legendDraw();
    W.OSAP_WX = { radarLayer: radarLayer, region: region,
      /* which weather layer a map picture belongs to ("radar", "ir", "temp" ...), for the Layers pane's stack (assets/osap-stack.js) */
      layerOf: function (l) {
        function inside(g) { if (g === l) return true; if (!g || !g.eachLayer || g === map) return false; var f = false; g.eachLayer(function (c) { if (!f && inside(c)) f = true; }); return f; }
        for (var k in LYR) if (LYR[k] && inside(LYR[k])) return k; return null;
      }, brief: openBrief, briefAt: briefAt, easy: openEasy, report: openReport, chart: openChart,
      /* for the Today card: the chosen province or spot (null for the whole country or a drawn area), the province list, and choosing one */
      placePoint: function (c) { var pl = place(c, lsGet("asap-area-" + c)); return pl.k === "reg" ? { name: pl.n, lat: pl.la, lon: pl.lo } : pl.k === "spot" ? { name: pl.name, lat: pl.lat, lon: pl.lon } : null; },
      regions: function (c, cb) { var l = regsFor(c); if (!l) loadRegs(c, cb); return l ? l.map(function (r) { return r[0]; }) : null; },
      chooseRegion: function (c, i) { var l = regsFor(c), r = l && l[i]; if (!r || c !== cc()) return false; setPlace({ k: "reg", n: r[0], t: r[1], la: r[2], lo: r[3], b: r[4], r: r[5] }); return true; }, refresh: function () { return go(true); }, layers: function () { return Object.keys(ON).filter(function (k) { return ON[k]; }); },
      airfields: avNear,
      _test: { cells: function (k) { var F = FIELD[k], n = 0, w = 0; if (F) F.vals.forEach(function (v) { n++; if (v != null && FIELD_COL[k](FIELD_IN[k] ? FIELD_IN[k](v) : v)) w++; }); return { all: n, wet: w }; },
        /* the drawn field picture: how many pixels are painted and how many distinct colours (a smooth blend has many, squares a few) */
        field: function (k) { var F = FIELD[k]; if (!F || !F.canvas) return { painted: 0, colours: 0, overlays: 0 }; var d = F.canvas.getContext("2d").getImageData(0, 0, F.canvas.width, F.canvas.height).data, seen = {}, p = 0, ov = 0;
          for (var i = 0; i < d.length; i += 4) if (d[i + 3]) { p++; seen[d[i] + "," + d[i + 1] + "," + d[i + 2] + "," + d[i + 3]] = 1; }
          LYR[k].eachLayer(function (l) { if (l.setUrl) ov++; }); return { painted: p, colours: Object.keys(seen).length, overlays: ov, w: F.canvas.width, h: F.canvas.height }; }, rainCol: rainCol, flowCol: flowCol, MAP_MODELS: MAP_MODELS, flowState: function () { return { on: FLOW.on, frames: FLOW.frames || 0, still: FLOW.still, field: !!FLOW.f, parts: FLOW.parts.length }; }, chartHtml: chartHtml, avwxHtml: avwxHtml, tafLines: tafLines, avDecoded: avDecoded, stability: stability, daFt: daFt, paFt: paFt, agreement: agreement, meteogram: meteogram, analyse: analyse, samplePoints: samplePoints, ceilingFt: ceilingFt, heatIndex: heatIndex, windChill: windChill, douglas: douglas, THR: THR, barb: barb } };
  }
  /* Area > Weather brief: the one-page brief for the drawn shape (osap-atak.js asks for a shape first when there is none) */
  (W.OSAP_AREA_TOOLS = W.OSAP_AREA_TOOLS || []).push({ id: "wxbrief", label: "Weather brief", run: function () { if (W.OSAP_WX && W.OSAP_WX.briefAt) W.OSAP_WX.briefAt({ area: true }); } });
  function boot() { map = W.__asapMap; if (!map || !W.L || !W.TSAP || !W.OSAP_TIME) return setTimeout(boot, 300); init(); }
  boot();
})();
