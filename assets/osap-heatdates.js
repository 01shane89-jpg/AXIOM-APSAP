/* AXIOM OSAP: heat detections by date (asked for by George, a daily geolocator, 29 Dec 2026: "choose dates, browse history, see exact
   detection time and satellite"; owner the same day: "Let's add all his suggestions").
   Data sets > Natural disasters > Heat detections by date. Every fire and heat detection NASA FIRMS published, for any UTC day since
   1 November 2000, each one a dot that opens with its time (UTC and local), satellite, confidence, heat output and position.
   Source: the vector squares of NASA GIBS (Global Imagery Browse Services), the same FIRMS records NASA's own Worldview draws; no key,
   read straight by the browser, nothing stored. Checked 29 Dec 2026: 2,492 NOAA-20 detections in one 9 degree square for 27 Dec, the
   same count as FIRMS's own file, at every zoom level (NASA does not thin them zoomed out). Only the EPSG:4326 squares answer; the
   Web Mercator ones NASA lists return 404.
   What it says: something hot was seen then and there. It cannot tell a wildfire from field burning, a gas flare, a factory or a
   strike, and no dot never means no fire: cloud hides fires, and each satellite passes a place about twice a day.
   NASA's published records shown as published, so it stays public (docs/LOCKED_FEATURES.md: satellite heat).
   Known places near a detection (owner 2 Jan 2027): each dot's box names the volcanoes and oil and gas fields within 10 km, with the
   distance and a link to each one's record (data/places/heat-places.json, tools/build_heat_places.mjs). What is there, never why it
   is hot. Single facilities are not in the list, nor any field in or near an active war zone (docs/LOCKED_FEATURES.md).
   index.html loads this file the first time the layer is switched on. W.OSAP_HEATDATES {start(map, off), stop, setOpacity, state};
   module.exports = core (tests/heatdates.test.mjs, tests/heatdates_smoke.mjs). */
(function (root) {
  "use strict";
  var DAY = 864e5, URL0 = "https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/";
  /* id, name, GIBS layer, its tile set, first and last day; the ends are from NASA's own list of days, read 29 Dec 2026,
     except NOAA-21: NASA lists it from 17 Jan 2024 but answers only from 13 Aug 2024 */
  var SATS = [
    { id: "N20", name: "NOAA-20", layer: "VIIRS_NOAA20_Thermal_Anomalies_375m_All", set: "500m", from: "2020-01-01", to: "", px: "375 m" },
    { id: "N21", name: "NOAA-21", layer: "VIIRS_NOAA21_Thermal_Anomalies_375m_All", set: "500m", from: "2024-08-13", to: "", px: "375 m" },
    { id: "NPP", name: "Suomi NPP", layer: "VIIRS_SNPP_Thermal_Anomalies_375m_All", set: "500m", from: "2012-01-20", to: "2026-11-02", px: "375 m" },
    { id: "AQ", name: "Aqua", layer: "MODIS_Aqua_Thermal_Anomalies_All", set: "1km", from: "2002-07-04", to: "", px: "1 km" },
    { id: "TE", name: "Terra", layer: "MODIS_Terra_Thermal_Anomalies_All", set: "1km", from: "2000-11-01", to: "2026-12-01", px: "1 km" }
  ];
  var FIRST = "2000-11-01", SPANS = [1, 2, 3, 7], MAXREQ = 90, MAXDOTS = 15000, ZMIN = 5;
  function iso(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function dayMs(d) { return Date.parse(d + "T00:00:00Z"); }
  function addDays(d, n) { return iso(dayMs(d) + n * DAY); }
  function validDay(d, today) { return /^\d{4}-\d\d-\d\d$/.test(d || "") && isFinite(dayMs(d)) && iso(dayMs(d)) === d && d >= FIRST && d <= today; }
  function flew(s, d) { return d >= s.from && (!s.to || d <= s.to); }
  /* the days a span ending on d covers, newest first */
  function days(d, n) { var out = []; for (var i = 0; i < n; i++) { var x = addDays(d, -i); if (x >= FIRST) out.push(x); } return out; }
  /* the squares over a view (s, w, n, e): level z has squares 288 / 2^z degrees wide from (90 N, 180 W); about two to four across the view. Level 6 is the closest both of NASA's grids have.
     Longitudes past 180 wrap, so a view over the date line reads both sides */
  function squares(b) {
    var wide = Math.max(0.5, Math.min(360, b.e - b.w), (b.n - b.s)), z = Math.max(1, Math.min(6, Math.floor(Math.log(288 / (wide / 1.6)) / Math.LN2))), sp = 288 / Math.pow(2, z), seen = {}, out = [];
    var cols = Math.ceil(360 / sp), rows = Math.ceil(180 / sp);
    for (var r = Math.max(0, Math.floor((90 - Math.min(90, b.n)) / sp)); r <= Math.min(rows - 1, Math.floor((90 - Math.max(-90, b.s)) / sp)); r++)
      for (var x = b.w; ; x += sp) {
        var lon = Math.min(x, b.e), c = Math.min(cols - 1, Math.floor((((lon + 180) % 360 + 360) % 360) / sp)), k = z + "/" + r + "/" + c;
        if (!seen[k]) { seen[k] = 1; out.push(k); }
        if (x >= b.e) break;
      }
    return out;
  }
  function url(s, d, sq) { return URL0 + s.layer + "/default/" + d + "/" + s.set + "/" + sq + ".mvt"; }

  /* the properties of every feature in a Mapbox Vector Tile (protobuf); the dots' places are in LATITUDE and LONGITUDE, so geometry is skipped */
  function readTile(buf) {
    var u = new Uint8Array(buf), dv = new DataView(u.buffer, u.byteOffset, u.byteLength), out = [], td = new TextDecoder();
    function rd(p, end, f) {   /* walks one message: f(field, wire, value or start, stop) */
      while (p < end) {
        var t = vi(p); p = t[1]; var fld = Math.floor(t[0] / 8), w = t[0] & 7, v;
        if (w === 0) { v = vi(p); p = v[1]; f(fld, w, v[0]); }
        else if (w === 1) { f(fld, w, p); p += 8; }
        else if (w === 5) { f(fld, w, p); p += 4; }
        else if (w === 2) { v = vi(p); p = v[1]; if (p + v[0] > end) throw new Error("cut short"); f(fld, w, p, p + v[0]); p += v[0]; }
        else throw new Error("not a tile");
      }
    }
    function vi(p) { var r = 0, m = 1, b; do { if (p >= u.length) throw new Error("cut short"); b = u[p++]; r += (b & 127) * m; m *= 128; } while (b & 128); return [r, p]; }
    rd(0, u.length, function (f, w, a, z) {
      if (f !== 3 || w !== 2) return;
      var keys = [], vals = [], feats = [];
      rd(a, z, function (f2, w2, a2, z2) {
        if (f2 === 3) keys.push(td.decode(u.subarray(a2, z2)));
        else if (f2 === 2) feats.push([a2, z2]);
        else if (f2 === 4) {
          var v = null;
          rd(a2, z2, function (f3, w3, a3, z3) {
            v = f3 === 1 ? td.decode(u.subarray(a3, z3)) : f3 === 2 ? dv.getFloat32(a3, true) : f3 === 3 ? dv.getFloat64(a3, true) : f3 === 6 ? (a3 % 2 ? -(a3 + 1) / 2 : a3 / 2) : a3;
          });
          vals.push(v);
        }
      });
      feats.forEach(function (ft) {
        var o = {};
        rd(ft[0], ft[1], function (f2, w2, a2, z2) {
          if (f2 !== 2) return;
          for (var p = a2; p < z2;) { var k = vi(p), v = vi(k[1]); p = v[1]; o[keys[k[0]]] = vals[v[0]]; }
        });
        out.push(o);
      });
    });
    return out;
  }
  /* VIIRS gives a word or its first letter, MODIS 0 to 100 (NASA's own bands: under 30 low, 80 and up high) */
  function conf(v) {
    if (typeof v === "number") return v >= 80 ? 3 : v >= 30 ? 2 : 1;
    v = String(v || "").toLowerCase().charAt(0); return v === "h" ? 3 : v === "n" ? 2 : v === "l" ? 1 : 0;
  }
  /* one NASA record as a dot, or null when it has no place or time */
  function dot(p, s) {
    var la = +p.LATITUDE, lo = +p.LONGITUDE, tm = /^(\d{1,2}):?(\d\d)$/.exec(String(p.ACQ_TIME == null ? "" : p.ACQ_TIME)), t = tm ? Date.parse(p.ACQ_DATE + "T" + ("0" + tm[1]).slice(-2) + ":" + tm[2] + ":00Z") : NaN;
    if (!isFinite(la) || !isFinite(lo) || p.LATITUDE == null || !isFinite(t)) return null;
    return { la: +la.toFixed(5), lo: +lo.toFixed(5), t: t, s: s.id, c: conf(p.CONFIDENCE), cp: typeof p.CONFIDENCE === "number" ? p.CONFIDENCE : null, frp: p.FRP == null ? null : +(+p.FRP).toFixed(1),
      k: +(p.BRIGHT_TI4 || p.BRIGHTNESS || 0).toFixed(1), px: p.SCAN && p.TRACK ? [+(+p.SCAN).toFixed(2), +(+p.TRACK).toFixed(2)] : null, nrt: /NRT/.test(p.VERSION || "") };
  }
  /* what the list of known places has within NEAR km of a detection, nearest first: [{ k, name, km, dir, url }] */
  var NEAR = 10, DIRS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  function near(items, la, lo) {
    var R = Math.PI / 180, out = [];
    items.forEach(function (i) {
      if (Math.abs(i[2] - la) > NEAR / 110) return;
      var dLo = ((i[3] - lo + 540) % 360) - 180, x = dLo * R * Math.cos((i[2] + la) / 2 * R), y = (i[2] - la) * R, km = 6371 * Math.sqrt(x * x + y * y);
      if (km <= NEAR) out.push({ k: i[0], name: i[1], km: km, dir: DIRS[Math.round(((Math.atan2(x, y) / R) + 360) % 360 / 45) % 8],
        url: i[0] === "v" ? "https://volcano.si.edu/volcano.cfm?vn=" + i[4] : "https://www.wikidata.org/wiki/" + i[4] });
    });
    return out.sort(function (a, b) { return a.km - b.km; });
  }
  var CORE = { near: near, NEAR: NEAR, SATS: SATS, FIRST: FIRST, days: days, squares: squares, url: url, readTile: readTile, dot: dot, conf: conf, flew: flew, validDay: validDay, addDays: addDays };
  if (typeof module !== "undefined" && module.exports) module.exports = CORE;
  var W = root, D = W.document; if (!D || !D.createElement) return;
  var L = W.L, KEY = "osap-heatdates", map = null, off = null, ctl = null, box = null, grp = null, rend = null, op = 1, cache = {}, order = [], run = 0, abort = null, T = 0;
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function today() { return iso(Date.now()); }
  function fmtDay(d) { return +d.slice(8) + " " + MON[+d.slice(5, 7) - 1] + " " + d.slice(0, 4); }
  function hm(t) { return new Date(t).toISOString().slice(11, 16); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  /* the day is not kept: the layer always opens on today, so an old date is never mistaken for now. The other choices are */
  var S = { d: today(), n: 2, c: 1, off: {}, open: W.innerWidth >= 700 }   /* open: the choices under the day; folded on a phone, where the card would cover half the map */, last = { dots: [], bad: [], gap: [], msg: "" };
  try { var o0 = JSON.parse(localStorage.getItem(KEY)) || {}; if (SPANS.indexOf(o0.n) >= 0) S.n = o0.n; if (o0.c >= 1 && o0.c <= 3) S.c = o0.c; if (o0.off && typeof o0.off === "object") S.off = o0.off; } catch (e) { /* first use */ }
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ n: S.n, c: S.c, off: S.off })); } catch (e) { /* private window */ } }
  /* the satellites that flew on any day of the span. MODIS sees 1 km squares: used only where no sharper one flew, unless ticked */
  function flying() { var ds = days(S.d, S.n); return SATS.filter(function (s) { return ds.some(function (d) { return flew(s, d); }); }); }
  function isOn(s) { return S.off[s.id] != null ? !S.off[s.id] : s.px === "375 m" || !flying().some(function (x) { return x.px === "375 m"; }); }

  /* newest darkest; one color a day, so days can be told apart */
  var RAMP = ["#a50f15", "#e6550d", "#fd8d3c", "#fdae6b", "#d9b38c", "#c7b199", "#b3a89c"];
  function colorOf(t) { return RAMP[Math.max(0, Math.min(6, Math.round((dayMs(S.d) - dayMs(iso(t))) / DAY)))]; }
  function get(s, d, sq, sig) {
    var k = s.id + "|" + d + "|" + sq, c = cache[k];
    /* today and yesterday are still filling: read again after 10 minutes */
    if (c && (c.done || Date.now() - c.at < 6e5)) return Promise.resolve(c);
    return fetch(url(s, d, sq), { signal: sig, credentials: "omit", referrerPolicy: "no-referrer" }).then(function (r) {
      /* NASA says which: a day it does not hold (a gap in the record), or a square asked for wrongly, which is a failure */
      if (r.status === 400 || r.status === 404) return r.text().then(function (x) { if (/InvalidParameterValue|TIME/.test(x) && !/TileOutOfRange/.test(x)) return { gap: 1 }; throw new Error("HTTP " + r.status); });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.arrayBuffer().then(function (b) { return { dots: readTile(b).map(function (p) { return dot(p, s); }).filter(Boolean) }; });
    }).then(function (o) {
      o.at = Date.now(); o.done = d < addDays(today(), -2);
      if (!cache[k]) order.push(k); cache[k] = o;
      while (order.length > 400) delete cache[order.shift()];
      return o;
    });
  }
  function soon() { clearTimeout(T); T = setTimeout(load, 350); }
  function load() {
    if (!map) return;
    var my = ++run, b = map.dataBounds(), v = { s: b.getSouth(), n: b.getNorth(), w: b.getWest(), e: b.getEast() }, ds = days(S.d, S.n), on = flying().filter(isOn), jobs = [], sig;
    if (abort) abort.abort(); abort = W.AbortController ? new AbortController() : null; sig = abort ? abort.signal : undefined;
    if (!on.length) return done([], [], [], "Tick a satellite to see its detections.");
    if (map.getZoom() < ZMIN) return done([], [], [], "Zoom in to a country or closer to see each detection.");
    squares(v).forEach(function (sq) { ds.forEach(function (d) { on.forEach(function (s) { if (flew(s, d)) jobs.push([s, d, sq]); }); }); });
    if (jobs.length > MAXREQ) return done([], [], [], "Zoom in or pick fewer days to see each detection.");
    say("Reading NASA's detections…"); if (box) box.setAttribute("aria-busy", "true");
    var all = {}, bad = {}, gap = {}, i = 0;
    function next() {
      if (my !== run || i >= jobs.length) return Promise.resolve();
      var j = jobs[i++];
      return get(j[0], j[1], j[2], sig).then(function (o) {
        if (o.gap) { gap[j[0].name + ", " + fmtDay(j[1])] = 1; return; }
        o.dots.forEach(function (p) { all[p.s + p.t + p.la + "," + p.lo] = p; });   /* squares overlap at their edges */
      }, function () { if (my === run) bad[j[0].name + ", " + fmtDay(j[1])] = 1; }).then(next);
    }
    Promise.all([0, 1, 2, 3, 4, 5].map(next)).then(function () {
      if (my !== run) return;
      done(Object.keys(all).map(function (k) { return all[k]; }), Object.keys(bad), Object.keys(gap), "");
    });
  }
  function done(dots, bad, gap, msg) {
    last = { dots: dots, bad: bad, gap: gap, msg: msg }; if (box) box.removeAttribute("aria-busy"); draw();
  }
  function draw() {
    if (!map) return;
    /* the dot whose box is open stays while it is still among the detections, or the map settling after a tap would close the box */
    var open = null; grp.eachLayer(function (l) { if (l.isPopupOpen() && last.dots.some(function (p) { return p === l.hd || (p.s === l.hd.s && p.t === l.hd.t && p.la === l.hd.la && p.lo === l.hd.lo); })) open = l; else grp.removeLayer(l); });
    var b = map.dataBounds(), z = map.getZoom(), cx = b.getCenter().lng, list = last.dots.filter(function (p) { return p.c === 0 || p.c >= S.c; }).map(function (p) {
      /* the copy of the world on screen */
      return { p: p, x: p.lo + 360 * Math.round((cx - p.lo) / 360) };
    }).filter(function (q) { return b.contains([q.p.la, q.x]); }).sort(function (a, c) { return a.p.t - c.p.t; }), n = list.length, cnt = {};
    list.forEach(function (q) { cnt[q.p.s] = (cnt[q.p.s] || 0) + 1; });
    if (n > MAXDOTS) list = list.slice(n - MAXDOTS);
    var r = z < 7 ? 2.2 : z < 9 ? 3.2 : z < 12 ? 4.5 : 6;
    list.forEach(function (q) {
      if (open && open.hd.s === q.p.s && open.hd.t === q.p.t && open.hd.la === q.p.la && open.hd.lo === q.p.lo) return;
      var m = L.circleMarker([q.p.la, q.x], { renderer: rend, pane: "heatdpane", radius: r, stroke: z >= 9, color: "#fff", weight: 1, opacity: op, fillColor: colorOf(q.p.t), fillOpacity: op, bubblingMouseEvents: false })
        .bindPopup(function () { return popup(q.p); }, { maxWidth: 320 }); m.hd = q.p; m.addTo(grp);
    });
    paintNote(n, cnt, list);
    legend(n);
  }
  function satName(id) { var s = SATS.filter(function (x) { return x.id === id; })[0]; return s ? s.name : id; }
  /* the list of known places: read once, when the layer is first switched on; a failed read is tried again at a dot opened half a minute later or more */
  var known = null, knownBad = false, knownBusy = false, knownAt = 0;
  function loadKnown() {
    if (known || knownBusy || Date.now() - knownAt < 3e4) return; knownBusy = true; knownAt = Date.now();
    fetch("data/places/heat-places.json").then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) { if (!j || !Array.isArray(j.items) || !j.items.length) throw new Error("no places"); known = j; knownBad = false; })
      .catch(function () { knownBad = true; })
      .then(function () { knownBusy = false; knownAt = Date.now(); if (grp) redo(); });
  }
  function key(p) { return [p.la, p.lo, p.t, p.s].join(); }
  /* the list arrived with a box open. On a phone, and beside the open Reports list, the page shows a copy of the box (popPkg in
     index.html), which never changes by itself: the dot is opened again, so the copy, its links and its fingerprint are made anew */
  function redo() {
    var c = Array.prototype.filter.call(D.querySelectorAll("#rv-pkg .hd-k"), function (e) { return e.getClientRects().length; })[0], k = c && c.getAttribute("data-dot"), again = null;
    grp.eachLayer(function (l) { if (l.isPopupOpen()) l.getPopup().update(); else if (k && l.hd && key(l.hd) === k) again = l; });
    if (again) again.openPopup();
  }
  function knownHtml(p) {
    var note = function (t) { return '<p class="note" style="margin:4px 0">' + t + "</p>"; }, head = '<div class="hd-k" data-dot="' + esc(key(p)) + '" style="margin:6px 0"><b>Known places within ' + NEAR + " km</b>";
    if (!known) { loadKnown(); return head + note(knownBad && !knownBusy ? "The list of known places did not load, so nothing was checked." : "Reading the list…") + "</div>"; }
    var a = near(known.items, p.la, p.lo), war = (known.zones || []).some(function (b) { return p.lo >= b[0] && p.lo <= b[2] && p.la >= b[1] && p.la <= b[3]; });
    return head + (a.length ? '<ul style="margin:3px 0;padding-left:18px">' + a.slice(0, 3).map(function (x) {
      return "<li>" + esc(known.kinds[x.k]) + ': <a href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer">' + esc(x.name) + "</a>, " + (x.km < 1 ? "under 1 km" : x.km.toFixed(x.km < 9.95 ? 1 : 0) + " km " + x.dir) + "</li>"; }).join("") + "</ul>" +
      (a.length > 3 ? note("And " + (a.length - 3) + " more.") : "") + note("This says what is nearby, not what caused the heat. Distances are to one listed point; a volcano or a field can spread for kilometers.")
      : note("None in OSAP's list. The list holds volcanoes and oil and gas fields, and it is not complete.")) +
      (war ? note("Oil and gas fields are left out in and near active war zones.") : "") +
      note("Names and places: Wikidata, list of " + esc(fmtDay(known.at)) + "." + (a.slice(0, 3).some(function (x) { return x.k === "v"; }) ? " Volcano links open the Smithsonian's record." : "")) + "</div>";
  }
  function popup(p) {
    var Z = W.OSAP_ZTIME, z = Z && Z.at(p.la, p.lo, p.t), lt = z ? new Date(p.t + z.off * 6e4).toISOString() : "", s = SATS.filter(function (x) { return x.id === p.s; })[0];
    var g = W.OSAP_ATAK && W.OSAP_ATAK.fmt ? W.OSAP_ATAK.fmt(p.la, p.lo) : p.la + ", " + p.lo;
    function row(a, b) { return "<tr><th style=\"text-align:left;font-weight:400;padding:1px 10px 1px 0;vertical-align:top\">" + a + "</th><td>" + b + "</td></tr>"; }
    return '<b>Heat detection</b><table style="border-collapse:collapse;margin:4px 0">' +
      row("Seen", "<b>" + esc(fmtDay(iso(p.t))) + " " + hm(p.t) + "Z</b>" + (z ? "<br>" + esc(fmtDay(lt.slice(0, 10))) + " " + lt.slice(11, 16) + " local (" + esc(z.utc) + (z.how === "zone" ? "" : ", by longitude") + ")" : "")) +
      row("Satellite", esc(s.name) + " (" + (s.px === "1 km" ? "MODIS" : "VIIRS") + ", " + s.px + ")") +
      row("Confidence", (["not given", "Low", "Nominal", "High"][p.c]) + (p.cp != null ? " (" + p.cp + " of 100)" : "")) +
      (p.frp != null ? row("Heat output", p.frp + " MW") : "") + (p.k ? row("Brightness", p.k + " K") : "") +
      row("Position", esc(g)) + (p.px ? row("Spot size", p.px[0] + " by " + p.px[1] + " km") : "") + "</table>" +
      '<p class="note" style="margin:4px 0">The heat is somewhere inside the spot, not exactly on the dot. A detection does not say what caused it.</p>' + knownHtml(p) +
      '<p class="note" style="margin:4px 0">NASA FIRMS, ' + (p.nrt ? "near real-time" : "standard quality") + ' record. <a href="https://firms.modaps.eosdis.nasa.gov/map/#d:' + iso(p.t) + ";@" + p.lo.toFixed(3) + "," + p.la.toFixed(3) + ',12.0z" target="_blank" rel="noopener noreferrer">See it on NASA FIRMS</a></p>';
  }
  function say(t) { var e = box && box.querySelector(".hd-n"); if (e) e.textContent = t; }
  function paintNote(n, cnt, list) {
    var e = box && box.querySelector(".hd-n"); if (!e) return;
    if (last.msg) { e.textContent = last.msg; return; }
    var miss = last.bad.length ? "Did not load: " + last.bad.slice(0, 4).join("; ") + (last.bad.length > 4 ? " and " + (last.bad.length - 4) + " more" : "") + "." : "",
      gone = last.gap.length ? "NASA's map service has no record for " + last.gap.slice(0, 4).join("; ") + (last.gap.length > 4 ? " and " + (last.gap.length - 4) + " more" : "") + "." : "";
    if (!n) {
      var hid = last.dots.length && S.c > 1, lost = last.bad.concat(last.gap), on = flying().filter(isOn).filter(function (s) { return !lost.some(function (x) { return x.indexOf(s.name + ",") === 0; }); }), E = W.OSAP_EMPTY, y = Date.now();
      e.innerHTML = E ? E.why({ what: "heat detection in this map view" + (hid ? " at that confidence" : ""), topic: "Heat detections", note: "Cloud hides fires, and each satellite passes about twice a day.",
        src: on.map(function (s) { return { name: "NASA " + s.name, asof: y }; }).concat(lost.map(function (x) { return { name: x, ok: false }; })) }) : "";
      return;
    }
    var newest = list[list.length - 1].p;
    e.textContent = n.toLocaleString("en-US") + (n === 1 ? " detection" : " detections") + " in view: " + SATS.filter(function (s) { return cnt[s.id]; }).map(function (s) { return s.name + " " + cnt[s.id].toLocaleString("en-US"); }).join(", ") +
      ". Newest " + fmtDay(iso(newest.t)) + " " + hm(newest.t) + "Z, " + satName(newest.s) + "." + (n > MAXDOTS ? " Only the newest " + MAXDOTS.toLocaleString("en-US") + " are drawn; zoom in for all." : "") + (miss ? " " + miss : "") + (gone ? " " + gone : "");
  }
  function legend(n) {
    if (!W.OSAP_LEGEND) return;
    W.OSAP_LEGEND.set("fldkey-heat", !map ? "" : "<h3>Heat detections by date</h3>" + days(S.d, S.n).map(function (d, i) {
      return '<p class="mlkey" style="margin:2px 0"><span style="background:' + RAMP[i] + ';border-radius:50%"></span>' + esc(fmtDay(d)) + " (UTC)</p>"; }).join("") + '<p class="mlkey" style="margin:2px 0">Tap a dot for its exact time and satellite.</p>', null);
  }
  function paint() {
    var fl = flying(), t = today();
    box.innerHTML = '<div class="hd-h"><b>Heat detections by date</b><span><button type="button" data-hd="more" aria-expanded="' + S.open + '">Options</button><button type="button" data-hd="x" aria-label="Turn this layer off" title="Turn this layer off">✕</button></span></div>' +
      '<div class="hd-r"><button type="button" data-hd="prev" aria-label="' + (S.n > 1 ? S.n + " days" : "One day") + ' earlier"' + (S.d <= FIRST ? " disabled" : "") + '>‹</button><input type="date" data-hdi="d" aria-label="Last day to show (UTC)" min="' + FIRST + '" max="' + t + '" value="' + S.d + '">' +
      '<button type="button" data-hd="next" aria-label="' + (S.n > 1 ? S.n + " days" : "One day") + ' later"' + (S.d >= t ? " disabled" : "") + '>›</button><button type="button" data-hd="now"' + (S.d >= t ? " disabled" : "") + ">Today</button></div>" +
      '<div class="hd-o"' + (S.open ? "" : " hidden") + '><div class="hd-r"><label>Show <select data-hdi="n">' + SPANS.map(function (n) { return '<option value="' + n + '"' + (n === S.n ? " selected" : "") + ">" + (n === 1 ? "that day" : n + " days to it") + "</option>"; }).join("") + "</select></label>" +
      '<label>Confidence <select data-hdi="c">' + ["all", "nominal and high", "high only"].map(function (x, i) { return '<option value="' + (i + 1) + '"' + (S.c === i + 1 ? " selected" : "") + ">" + x + "</option>"; }).join("") + "</select></label></div>" +
      '<div class="hd-r hd-s">' + fl.map(function (s) { return '<label><input type="checkbox" data-hds="' + s.id + '"' + (isOn(s) ? " checked" : "") + "> " + esc(s.name) + (s.px === "1 km" ? " (1 km)" : "") + "</label>"; }).join("") + "</div></div>" +
      '<div class="hd-n" role="status"></div>';
  }
  function day(d) { S.d = d < FIRST ? FIRST : d > today() ? today() : d; paint(); load(); }
  function build() {
    if (!D.getElementById("hd-css")) {
      var st = D.createElement("style"); st.id = "hd-css";
      st.textContent = ".hdcard{box-sizing:border-box;width:min(330px,calc(100vw - 90px));background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:8px 10px;font:13px/1.35 'IBM Plex Sans',system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.25)}" +
        ".hdcard .hd-h{display:flex;justify-content:space-between;align-items:center}.hdcard .hd-r{display:flex;flex-wrap:wrap;gap:5px 8px;align-items:center;margin-top:6px}" +
        ".hdcard button,.hdcard input[type=date],.hdcard select{font:inherit;color:inherit;background:var(--surface);border:1px solid var(--line);border-radius:5px;padding:4px 7px;min-height:32px}.hdcard button{cursor:pointer;min-width:32px}.hdcard button:disabled{opacity:.45;cursor:default}" +
        ".hdcard [data-hd=x]{border:0}.hdcard [data-hd=more][aria-expanded=true]{background:var(--line)}.hdcard input[type=date]{width:136px;padding:3px 5px}@media(max-width:699px){.hdcard{padding:6px 8px}.hdcard .hd-r{gap:4px 5px}.hdcard button{padding:4px 6px}}.hdcard select{max-width:140px}.hdcard label{display:inline-flex;gap:4px;align-items:center}.hdcard .hd-n{margin-top:6px;color:var(--muted);font-size:12.5px}.hdcard[aria-busy] .hd-n{font-style:italic}";
      D.head.appendChild(st);
    }
    box = L.DomUtil.create("div", "hdcard leaflet-control"); box.setAttribute("role", "group"); box.setAttribute("aria-label", "Heat detections by date");
    L.DomEvent.disableClickPropagation(box); L.DomEvent.disableScrollPropagation(box);
    box.addEventListener("click", function (e) {
      var b = e.target.closest("[data-hd]"), k = b && b.getAttribute("data-hd"); if (!k) return;
      if (k === "x") { if (off) off(); return; }
      if (k === "more") { S.open = !S.open; box.querySelector(".hd-o").hidden = !S.open; b.setAttribute("aria-expanded", S.open); return; }
      day(k === "now" ? today() : addDays(S.d, k === "prev" ? -S.n : S.n));
      /* the card was drawn again: the keyboard stays on the same button, or its neighbor when that one is used up */
      var f = box.querySelector('[data-hd="' + k + '"]:not(:disabled)') || box.querySelector("[data-hdi=d]"); if (f) f.focus({ preventScroll: true });
    });
    box.addEventListener("change", function (e) {
      var t = e.target, k = t.getAttribute("data-hdi"), s = t.getAttribute("data-hds");
      if (k === "d") { if (validDay(t.value, today())) day(t.value); else { t.value = S.d; say("Pick a day from " + fmtDay(FIRST) + " to today."); } return; }
      if (k === "n") { S.n = +t.value; save(); paint(); load(); } else if (k === "c") { S.c = +t.value; save(); draw(); } else if (s) { S.off[s] = t.checked ? 0 : 1; save(); load(); }
    });
    paint(); return box;
  }
  W.OSAP_HEATDATES = {
    /* m: the map; turnOff: called when the card's own close button is pressed, so the tick in Data sets goes off with it */
    start: function (m, turnOff) {
      if (map) return; map = m; off = turnOff; S.d = today(); if (W.OSAP_ZTIME) W.OSAP_ZTIME.load(); loadKnown();
      if (!m.getPane("heatdpane")) { m.createPane("heatdpane"); m.getPane("heatdpane").style.zIndex = 432; }
      rend = rend || L.canvas({ pane: "heatdpane", padding: 0.1, tolerance: 4 }); grp = L.layerGroup().addTo(m);
      ctl = new (L.Control.extend({ options: { position: "bottomleft" }, onAdd: build }))().addTo(m);
      m.attributionControl && m.attributionControl.addAttribution("NASA FIRMS / GIBS");
      m.on("moveend", soon); load();
    },
    stop: function () {
      if (!map) return; var m = map; run++; clearTimeout(T); if (abort) abort.abort();
      m.off("moveend", soon); m.removeLayer(grp); m.removeLayer(rend); m.removeControl(ctl); m.attributionControl && m.attributionControl.removeAttribution("NASA FIRMS / GIBS");
      map = null; box = null; last = { dots: [], bad: [], gap: [], msg: "" }; if (W.OSAP_LEGEND) W.OSAP_LEGEND.set("fldkey-heat", "", null);
    },
    setOpacity: function (v) { op = Math.max(0.35, Math.min(1, (+v || 1) + 0.3)); if (map) draw(); },
    state: function () { return { d: S.d, n: S.n, c: S.c, on: !!map, dots: last.dots.length, drawn: grp ? grp.getLayers().length : 0, bad: last.bad, gap: last.gap }; }
  };
})(typeof window !== "undefined" ? window : this);
