/* AXIOM OSAP · Earthquakes: how hard the ground shook, fault lines, plate boundaries and trenches (owner 2026-12-22: "dont we have
   better map overlays/images for an earthquake report?"). Map overlays, own section "Earthquakes" (#ml-quake).
   - How hard the ground shook: shake.json on the repository's live-shake branch (tools/refresh_shake.mjs, rules shake-v1 in
     tools/shake_lib.mjs, .github/workflows/refresh-shake.yml), read from raw.githubusercontent.com. USGS ShakeMap (public domain)
     for every earthquake of magnitude 5 and up in the last 30 days: areas by intensity (Modified Mercalli) in USGS's own
     colors, a dot at the epicenter ringed in the color of USGS's PAGER impact alert. A model estimate that is revised for days, not a
     damage report.
   - Plate boundaries and trenches: data/quake/plates.json (Bird 2003, ODC-By 1.0). Teeth on a trench point to the plate on top.
   - Fault lines: data/quake/faults.json (GEM Global Active Faults, CC BY-SA 4.0), from zoom 4; from zoom 7 a fault can be tapped.
   Both files are built by tools/build_faults.mjs. Display layers only: nothing here is a record, a finding or evidence.
   Known earthquakes and published geology for situational awareness, so not an owner-only feature; explosions and nuclear tests
   are never asked for (reading those from seismometers is owner-only, docs/LOCKED_FEATURES.md).
   Nothing is fetched until a row is switched on. Choices are kept on this device (localStorage "osap-quake") and stay on when
   another tab opens (index.html extrasOff skips input[data-eq]).
   API: window.OSAP_QUAKE { on(id), set(id, bool), days(n), show(eventId), data(), layers(), load() }   id: shake | plates | faults */
(function () {
  "use strict";
  if (/[?&](watchscan|wopen)=/.test(location.search)) return;
  var W = window, D = document, LSK = "osap-quake", EVERY = 10 * 60e3, STALE = 6 * 36e5;
  var SHAKE = "https://raw.githubusercontent.com/01shane89-jpg/AXIOM-APSAP/live-shake/shake.json";
  var FAULT_Z = 4, TAP_Z = 7;
  /* USGS's ShakeMap colors and words */
  var MMI = { 4: ["IV", "Light", "#80ffff", "felt indoors by many; dishes and windows rattle"], 5: ["V", "Moderate", "#7aff93", "felt by nearly everyone; small things fall over"],
    6: ["VI", "Strong", "#ffff00", "felt by all; heavy furniture moves, slight damage"], 7: ["VII", "Very strong", "#ffc800", "poorly built buildings damaged"],
    8: ["VIII", "Severe", "#ff9100", "ordinary buildings partly collapse; chimneys and walls fall"], 9: ["IX", "Violent", "#ff0000", "great damage even in solid buildings"],
    10: ["X+", "Extreme", "#c80000", "most masonry and frame buildings destroyed"] };
  var ALERT = { green: ["#2e7d32", "green: little or no loss expected"], yellow: ["#f9a825", "yellow: some loss possible, local impact"], orange: ["#ef6c00", "orange: significant loss likely"], red: ["#c62828", "red: high loss likely"] };
  /* one color per way the ground moves, the same for faults and plate boundaries */
  var MOVE = { push: ["#6a1b9a", "Pushing together"], pull: ["#c62828", "Pulling apart"], slide: ["#00695c", "Sliding past"], other: ["#546e7a", "Other or not given"] };
  var PK = { sub: ["push", "Trench (subduction zone)"], ocb: ["push", "Plates pushing together, sea floor against land"], ccb: ["push", "Plates pushing together on land"],
    osr: ["pull", "Mid-ocean ridge, plates pulling apart"], crb: ["pull", "Rift on land, plates pulling apart"], otf: ["slide", "Plates sliding past, sea floor"], ctf: ["slide", "Plates sliding past on land"] };
  var FK = { r: ["push", "Thrust or reverse fault"], n: ["pull", "Normal fault"], s: ["slide", "Strike-slip fault"], o: ["other", "Kind of movement not given"] };
  var ROWS = [["shake", "How hard the ground shook", "USGS ShakeMap for earthquakes of magnitude 5 and up, last 30 days, worldwide: areas colored by shaking intensity. Read every 30 minutes"],
    ["plates", "Plate boundaries and trenches", "Where the plates push together, pull apart or slide past. Teeth on a trench point to the plate on top"],
    ["faults", "Fault lines", "About 9,600 mapped active faults, from zoom 4. Tap one from zoom 7 for its name and yearly slip"]];
  var NOTE = { shake: "A model estimate from seismometers, people's reports and the size of the quake. USGS revises it for days. It is not a damage report. The area ends where USGS's map ends.",
    faults: "No line does not mean no fault: the list has few or none for Canada, Madagascar and parts of maritime Southeast Asia." };
  var st = { on: {}, days: 30 }, DATA = null, ERR = "", busy = false, map = null, timer = null, GEO = {}, GERR = {}, G = {}, R = {};
  try { var v = JSON.parse(localStorage.getItem(LSK) || "null"); if (v && v.on) ROWS.forEach(function (r) { st.on[r[0]] = v.on[r[0]] === true; }); if (v && [1, 7, 30].indexOf(v.days) >= 0) st.days = v.days; } catch (e) {}
  function save() { try { localStorage.setItem(LSK, JSON.stringify(st)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function zt(ms) { return W.OSAP_TIME && W.OSAP_TIME.dualT ? W.OSAP_TIME.dualT(ms, { date: true }) : new Date(ms).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function ago(ms) { var m = Math.max(0, Math.round((Date.now() - ms) / 60e3)); return m < 60 ? m + " min ago" : m < 2880 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " days ago"; }
  function lvl(x) { return Math.max(1, Math.min(10, Math.round(x))); }
  function roman(x) { var n = lvl(x); return MMI[n] ? MMI[n][0] + " " + MMI[n][1].toLowerCase() : n < 2 ? "I not felt" : "II to III weak"; }
  function a(u, t) { return '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + t + "</a>"; }
  /* the credit each layer puts on the map's own credit line while it is on; saved and shared map pictures copy that line, so
     the credit and licence travel with the picture (ODC-By 1.0 and CC BY-SA 4.0 ask for that) */
  var CRED = { shake: a("https://earthquake.usgs.gov/data/shakemap/", "USGS ShakeMap"),
    plates: "Plates: " + a("https://github.com/fraxen/tectonicplates", "Bird 2003, H. Ahlenius, Nordpil") + " (" + a("https://opendatacommons.org/licenses/by/1-0/", "ODC-By 1.0") + ", changed)",
    faults: "Faults: " + a("https://github.com/GEMScienceTools/gem-global-active-faults", "GEM Global Active Faults") + " (" + a("https://creativecommons.org/licenses/by-sa/4.0/", "CC BY-SA 4.0") + ", changed)" };
  function shown() { var t0 = Date.now() - st.days * 864e5; return ((DATA && DATA.events) || []).filter(function (e) { return Date.parse(e.t) >= t0; }); }

  /* ---------- shaking ---------- */
  function shakePop(e) {
    var s = e.sm || {}, off = s.land == null || s.max - s.land >= 0.5;
    return '<div class="pop eqpop"><div class="tier">Earthquake shaking · USGS ShakeMap</div><h3>M' + esc((+e.mag).toFixed(1)) + " " + esc(e.place) + "</h3>" +
      '<p class="obs">' + esc(zt(Date.parse(e.t))) + "<br>Depth " + (e.dep == null ? "not given" : esc(e.dep) + " km") + " · " + esc((+e.la).toFixed(3) + ", " + (+e.lo).toFixed(3)) + "</p>" +
      "<p><b>Strongest on land: " + (s.land == null ? "no land in USGS's map" : esc(roman(s.land)) + " (" + esc((+s.land).toFixed(1)) + ")") + "</b>" + (off && s.max != null ? "<br>Strongest anywhere, at sea: " + esc(roman(s.max)) + " (" + esc((+s.max).toFixed(1)) + ")" : "") + "</p>" +
      ((e.bands || []).length ? '<table class="eqt">' + e.bands.slice().reverse().map(function (b) { var k = MMI[b.m]; return k ? '<tr><td><span class="eqsw" style="background:' + k[2] + '"></span>' + k[0] + "</td><td><b>" + k[1] + "</b>: " + k[3] + "</td></tr>" : ""; }).join("") + "</table>" : '<p class="obs">Too weak or too far out to reach intensity IV anywhere.</p>') +
      '<p class="obs">' + (e.alert ? "USGS PAGER impact alert " + esc(ALERT[e.alert][1]) + ". " : "") + (e.tsu ? "USGS links this event to a tsunami message page; that is not a warning by itself." : "") + "</p>" +
      '<p class="obs">ShakeMap version ' + esc(s.v == null ? "not given" : s.v) + ", " + esc(s.review || "review state not given") + ", " + esc(zt(Date.parse(s.at))) + ". " + esc(NOTE.shake) + "</p>" +
      '<p class="obs">' + a(e.url, "USGS event page") + " · Source: USGS (public domain), areas drawn by OSAP from USGS's intensity grid, rules " + esc(DATA && DATA.rules) + "</p></div>";
  }
  function drawShake() {
    G.shake.clearLayers(); G.dots.clearLayers();
    if (!st.on.shake) return;
    var ev = shown(), flat = [];
    ev.forEach(function (e) { (e.bands || []).forEach(function (b) { if (MMI[b.m]) flat.push([b, e]); }); });
    /* weakest first over all events, so an aftershock's faint outer area never covers the main shock's strong one */
    flat.sort(function (x, y) { return x[0].m - y[0].m; });
    flat.forEach(function (x) {
      var b = x[0], e = x[1], k = MMI[b.m];
      var p = L.polygon(b.r.map(function (r) { return r.map(function (q) { return [q[1], q[0]]; }); }), { pane: "shakepane", renderer: R.shake, color: "#37474f", weight: 1, opacity: 0.8, fillColor: k[2], fillOpacity: 1, fillRule: "evenodd", smoothFactor: 0.5 });
      p.eq = e.id + ":" + b.m;
      p.bindPopup(function () { return shakePop(e); }, { maxWidth: 340 });
      p.bindTooltip(esc(k[0] + " " + k[1] + " shaking · M" + (+e.mag).toFixed(1)), { sticky: true });
      G.shake.addLayer(p);
    });
    ev.slice().sort(function (x, y) { return y.mag - x.mag; }).forEach(function (e) {
      var m = L.circleMarker([e.la, e.lo], { pane: "shakept", renderer: R.dots, radius: Math.max(4, Math.min(11, (e.mag - 3) * 2.2)), color: e.alert ? ALERT[e.alert][0] : "#455a64", weight: 3, fillColor: "#fff", fillOpacity: 0.95 });
      m.eq = "dot:" + e.id;
      m.bindPopup(function () { return shakePop(e); }, { maxWidth: 340 });
      m.bindTooltip(esc("M" + (+e.mag).toFixed(1) + " " + e.place + " · " + (e.sm.land == null ? "no land in USGS's map" : roman(e.sm.land) + " on land")), { direction: "top" });
      G.dots.addLayer(m);
    });
  }
  function show(id) {
    var e = ((DATA && DATA.events) || []).filter(function (x) { return x.id === id; })[0]; if (!e || !map) return false;
    if (Date.now() - Date.parse(e.t) > st.days * 864e5) days(30);
    if (!st.on.shake) set("shake", true);
    var o = (e.bands || [])[0], b = L.latLngBounds([[e.la, e.lo], [e.la, e.lo]]);
    if (o) o.r.forEach(function (r) { r.forEach(function (q) { b.extend([q[1], q[0]]); }); });
    if (o) map.fitBounds(b, { padding: [30, 30], maxZoom: 9 }); else map.setView([e.la, e.lo], 6);
    return true;
  }

  /* ---------- plate boundaries and faults ---------- */
  function ll(c) { return c.map(function (q) { return [q[1], q[0]]; }); }
  function platePop(f) {
    var k = PK[f.properties.k], n = (GEO.plates && GEO.plates.names) || {}, p = String(f.properties.p).split("-"), A = n[p[0]] || p[0], B = n[p[1]] || p[1];
    return '<div class="pop eqpop"><div class="tier">Plate boundary</div><h3>' + esc(k[1]) + "</h3><p>" +
      (f.properties.k === "sub" ? "The " + esc(B) + " plate goes under the " + esc(A) + " plate." : "Between the " + esc(A) + " and " + esc(B) + " plates.") + "</p>" +
      '<p class="obs">Drawn from a world model, accurate to a few kilometers or worse. Source: ' + a("https://github.com/fraxen/tectonicplates", "Bird (2003) PB2002, by Hugo Ahlenius, Nordpil") + " (" + a("https://opendatacommons.org/licenses/by/1-0/", "ODC-By 1.0") + "), joined and thinned by OSAP.</p></div>";
  }
  function faultPop(f) {
    var p = f.properties, k = FK[p.k] || FK.o;
    return '<div class="pop eqpop"><div class="tier">Active fault</div><h3>' + esc(p.n || "Unnamed fault") + "</h3><p>" + esc(k[1]) + (p.r ? "<br>Moves about " + esc(p.r) + " mm a year on average" : "") + "</p>" +
      '<p class="obs">A mapped fault, not a sign that it caused any one earthquake. ' + esc(NOTE.faults) + '</p><p class="obs">Source: ' + a("https://github.com/GEMScienceTools/gem-global-active-faults", "GEM Global Active Faults") + " by Styron and Pagani, 2020 (" + a("https://creativecommons.org/licenses/by-sa/4.0/", "CC BY-SA 4.0") + "), thinned by OSAP, catalogue " + esc(p.c) + "</p></div>";
  }
  /* the lines of one file by way of moving, each over a white edge so they read on satellite pictures and dark maps */
  function drawLines(id) {
    var g = G[id], fs = GEO[id] && GEO[id].features, K = id === "plates" ? PK : FK, w = id === "plates" ? 2.6 : 1.5, by = {};
    g.clearLayers();
    if (!st.on[id] || !fs) return;
    if (id === "faults" && map.getZoom() < FAULT_Z) return;
    fs.forEach(function (f) { var m = (K[f.properties.k] || FK.o)[0]; (by[m] || (by[m] = [])).push(ll(f.geometry.coordinates)); });
    var base = { pane: id + "pane", renderer: R[id], interactive: false, smoothFactor: 1.5 };
    Object.keys(by).forEach(function (m) { g.addLayer(L.polyline(by[m], Object.assign({ color: "#fff", weight: w + 2, opacity: 0.75 }, base))); });
    ["other", "slide", "pull", "push"].forEach(function (m) { if (!by[m]) return; var l = L.polyline(by[m], Object.assign({ color: MOVE[m][0], weight: w, opacity: 0.95 }, base)); l.eq = id + ":" + m; g.addLayer(l); });
  }
  /* what follows the view: a wide unseen line over each plate boundary or fault on screen, so a finger can hit it, and the teeth */
  function drawTaps() {
    G.taps.clearLayers();
    var z = map.getZoom(), vb = map.dataBounds().pad(0.15), teeth = [], carry = 14;
    function near(f) {
      for (var c = f.geometry.coordinates, i = 0, s = 90, n = -90, w = 1e9, e = -1e9; i < c.length; i++) { if (c[i][1] < s) s = c[i][1]; if (c[i][1] > n) n = c[i][1]; if (c[i][0] < w) w = c[i][0]; if (c[i][0] > e) e = c[i][0]; }
      if (n < vb.getSouth() || s > vb.getNorth()) return false;
      return [0, 360, -360].some(function (d) { return e + d >= vb.getWest() && w + d <= vb.getEast(); });
    }
    function tap(f, id, pop) {
      var l = L.polyline(ll(f.geometry.coordinates), { pane: "faulttap", renderer: R.taps, color: "#000", opacity: 0, weight: 14, smoothFactor: 1.5 });
      l.eq = "tap:" + id; l.bindPopup(function () { return pop(f); }, { maxWidth: 300 }); G.taps.addLayer(l);
    }
    if (st.on.plates && GEO.plates) GEO.plates.features.forEach(function (f) {
      if (!near(f)) return;
      if (z >= 3) tap(f, "plates", platePop);
      if (f.properties.k !== "sub") return;
      var p = f.geometry.coordinates.map(function (q) { return map.latLngToLayerPoint([q[1], q[0]]); });
      for (var i = 1; i < p.length; i++) {
        var A = p[i - 1], B = p[i], dx = B.x - A.x, dy = B.y - A.y, len = Math.sqrt(dx * dx + dy * dy);
        if (!len || len > 5000) continue;
        var ux = dx / len, uy = dy / len, at = carry;
        for (; at < len; at += 28) {
          var x = A.x + ux * at, y = A.y + uy * at;
          /* the plate on top is on the left of the line's direction: on a screen, where y runs down, that is (uy, -ux) */
          teeth.push([[[x - ux * 5, y - uy * 5], [x + ux * 5, y + uy * 5], [x + uy * 9, y - ux * 9]].map(function (q) { return map.layerPointToLatLng(q); })]);
        }
        carry = at - len;
      }
    });
    if (teeth.length) { var t = L.polygon(teeth, { pane: "faulttap", renderer: R.taps, interactive: false, color: "#fff", weight: 1, fillColor: MOVE.push[0], fillOpacity: 1, smoothFactor: 0 }); t.eq = "teeth:" + teeth.length; G.taps.addLayer(t); }
    if (st.on.faults && GEO.faults && z >= TAP_Z) GEO.faults.features.forEach(function (f) { if (near(f)) tap(f, "faults", faultPop); });
  }
  var lastZ = null;
  function moved() {
    var z = map.getZoom(), was = lastZ; lastZ = z;
    if (st.on.faults && (was === null || (was < FAULT_Z) !== (z < FAULT_Z))) { drawLines("faults"); panel(); }
    if (st.on.plates || st.on.faults) drawTaps();
  }

  /* ---------- the panel and the legend ---------- */
  function shakeStatus() {
    if (!st.on.shake) return "";
    if (!DATA) return ERR ? "Could not load the file (" + esc(ERR) + ")." : "Loading…";
    var b = Date.parse(DATA.built), old = Date.now() - b > STALE, ev = shown();
    var top = ev.filter(function (e) { return e.sm.land != null; }).sort(function (x, y) { return y.sm.land - x.sm.land; }).slice(0, 5);
    return (old ? '<b style="color:#c62828">Stale: not read since.</b> ' : "") + "Read " + esc(zt(b)) + " (" + esc(ago(b)) + "). " + ev.length + " earthquake" + (ev.length === 1 ? "" : "s") + "." +
      ((DATA.missed || []).length ? " " + DATA.missed.length + " could not be read last time and may be missing or old." : "") + (ERR ? " Last update failed (" + esc(ERR) + "); showing the previous one." : "") +
      (top.length ? '<br>Strongest on land:' + top.map(function (e) { return '<button type="button" class="eqgo" data-eqgo="' + esc(e.id) + '"><b>' + esc(roman(e.sm.land)) + "</b> M" + esc((+e.mag).toFixed(1)) + " " + esc(e.place) + ", " + esc(ago(Date.parse(e.t))) + "</button>"; }).join("") : "");
  }
  function lineStatus(id) {
    if (!st.on[id]) return "";
    return GERR[id] ? "Could not load the file (" + esc(GERR[id]) + ")." : !GEO[id] ? "Loading…" : id === "faults" && map.getZoom() < FAULT_Z ? "Zoom in to see the faults." : "";
  }
  function panel() {
    ROWS.forEach(function (r) { var s = D.getElementById("eq-st-" + r[0]); if (s) { s.innerHTML = r[0] === "shake" ? shakeStatus() : lineStatus(r[0]); s.hidden = !s.innerHTML; } var o = D.getElementById("eq-opt-" + r[0]); if (o) o.hidden = !st.on[r[0]]; });
    if (!W.OSAP_LEGEND) return;
    var h = "";
    if (st.on.shake) h += "<h3>Ground shaking (USGS)</h3>" + [4, 5, 6, 7, 8, 9, 10].map(function (m) { return '<p class="mlkey" style="margin:2px 0"><span style="background:' + MMI[m][2] + ';border:1px solid #37474f"></span>' + MMI[m][0] + " " + MMI[m][1] + "</p>"; }).join("") +
      '<p class="mlkey" style="margin:2px 0">Dot: epicenter, ringed in USGS&#39;s impact alert color (gray: none given).</p>';
    if (st.on.plates || st.on.faults) h += "<h3>" + (st.on.plates && st.on.faults ? "Plate boundaries (thick) and faults (thin)" : st.on.plates ? "Plate boundaries" : "Fault lines") + "</h3>" +
      ["push", "pull", "slide"].concat(st.on.faults ? ["other"] : []).map(function (m) { return '<p class="mlkey" style="margin:2px 0"><span style="background:' + MOVE[m][0] + '"></span>' + MOVE[m][1] + "</p>"; }).join("") +
      (st.on.plates ? '<p class="mlkey" style="margin:2px 0">Teeth: a trench, pointing to the plate on top.</p>' : "");
    W.OSAP_LEGEND.set("quake", h);
  }

  /* ---------- loading and switching ---------- */
  function load(force) {
    if (busy || !st.on.shake) return; busy = true;
    fetch(SHAKE, { cache: force ? "no-store" : "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status === 404 ? "not published yet" : "HTTP " + r.status); return r.json(); }).then(function (j) {
      if (!j || j.schema !== "osap-shake/1" || !Array.isArray(j.events)) throw new Error("unexpected file");
      DATA = j; ERR = "";
    }).catch(function (e) { ERR = String((e && e.message) || e); }).then(function () { busy = false; drawShake(); panel(); });
  }
  function loadGeo(id) {
    if (GEO[id] || GERR[id] === null) return; GERR[id] = null; /* null: on its way */
    fetch("data/quake/" + id + ".json").then(function (r) { if (!r.ok) throw new Error(r.status === 402 || r.status === 401 ? "your plan does not include it" : "HTTP " + r.status); return r.json(); })
      .then(function (j) { if (!j || !Array.isArray(j.features)) throw new Error("unexpected file"); GEO[id] = j; GERR[id] = ""; })
      .catch(function (e) { GERR[id] = String((e && e.message) || e); }).then(function () { drawLines(id); drawTaps(); panel(); });
  }
  function put(g, on) { if (on && !map.hasLayer(g)) g.addTo(map); else if (!on && map.hasLayer(g)) map.removeLayer(g); }
  function run(id) {
    put(G[id], st.on[id]);
    if (id === "shake") {
      put(G.dots, st.on.shake);
      if (st.on.shake) { load(); if (!timer) timer = setInterval(function () { if (!D.hidden) load(); }, EVERY); }
      else if (timer) { clearInterval(timer); timer = null; }
      drawShake();
    } else {
      put(G.taps, st.on.plates || st.on.faults);
      if (st.on[id]) loadGeo(id);
      drawLines(id); drawTaps();
    }
    panel();
  }
  function set(id, b) {
    if (!ROWS.some(function (r) { return r[0] === id; })) return;
    st.on[id] = !!b; save(); var c = D.querySelector('#ml-quake [data-eq="' + id + '"]'); if (c) c.checked = st.on[id]; if (map) run(id);
  }
  function days(n) { n = +n; if ([1, 7, 30].indexOf(n) < 0) return; st.days = n; save(); var s = D.getElementById("eq-days"); if (s) s.value = String(n); if (map) { drawShake(); panel(); } }
  function mount() {
    var ex = D.getElementById("ml-extra"); if (!ex) return false;
    if (D.getElementById("ml-quake")) return true;
    var d = D.createElement("div"); d.id = "ml-quake";
    d.innerHTML = '<div class="mlh">Earthquakes</div>' + ROWS.map(function (r) {
      return '<label class="mlrow"><input type="checkbox" data-eq="' + r[0] + '"' + (st.on[r[0]] ? " checked" : "") + "><span><b>" + esc(r[1]) + "</b><i>" + esc(r[2]) + "</i></span></label>" +
        '<div id="eq-opt-' + r[0] + '" hidden>' + (r[0] === "shake" ? '<label class="mlop">Show <select id="eq-days" aria-label="How far back">' + [[1, "Last 24 hours"], [7, "Last 7 days"], [30, "Last 30 days"]].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === st.days ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select></label>" : "") +
        '<p class="mlkey" id="eq-st-' + r[0] + '" hidden></p>' + (NOTE[r[0]] ? '<p class="mlkey">' + esc(NOTE[r[0]]) + "</p>" : "") + "</div>";
    }).join("") + '<p class="mlkey">Sources: USGS (public domain); Bird 2003 by Hugo Ahlenius, Nordpil (ODC-By); GEM Global Active Faults (CC BY-SA 4.0).</p>';
    ex.parentNode.insertBefore(d, ex);
    d.addEventListener("change", function (e) { var t = e.target; if (t.dataset && t.dataset.eq) set(t.dataset.eq, t.checked); else if (t.id === "eq-days") days(t.value); });
    d.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-eqgo]"); if (b) show(b.getAttribute("data-eqgo")); });
    return true;
  }
  function start(n) {
    map = W.__asapMap;
    if (!map || !W.L || !mount()) { map = null; if (n < 160) setTimeout(function () { start(n + 1); }, 250); return; }
    var css = D.createElement("style");
    css.textContent = ".eqpop .eqt{border-collapse:collapse;font-size:12px;margin:4px 0;width:100%}.eqpop .eqt td{vertical-align:top;padding:2px 6px 2px 0;text-align:left!important;white-space:normal!important}.eqpop .eqt td:first-child{white-space:nowrap!important;width:52px}.eqpop .eqsw{display:inline-block;width:12px;height:12px;border:1px solid #37474f;margin-right:5px;vertical-align:-1px}" +
      "#ml-quake .eqgo{display:block;width:100%;text-align:left;font:inherit;font-size:12.5px;min-height:36px;margin:4px 0;padding:4px 8px;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:inherit;cursor:pointer}" +
      "#ml-quake [hidden]{display:none!important}";
    D.head.appendChild(css);
    /* areas under every line and pin; the areas are solid inside their pane and the pane is see-through, so overlaps do not add up */
    [["shakepane", 402], ["faultspane", 404], ["platespane", 405], ["faulttap", 406], ["shakept", 640]].forEach(function (p) { if (!map.getPane(p[0])) { map.createPane(p[0]); map.getPane(p[0]).style.zIndex = p[1]; } });
    map.getPane("shakepane").style.opacity = "0.55";
    ["faultspane", "platespane"].forEach(function (p) { map.getPane(p).style.pointerEvents = "none"; });
    R = { shake: L.svg({ pane: "shakepane" }), dots: L.svg({ pane: "shakept" }), taps: L.svg({ pane: "faulttap" }), faults: L.canvas({ pane: "faultspane" }), plates: L.canvas({ pane: "platespane" }) };
    ["shake", "dots", "plates", "faults", "taps"].forEach(function (k) { G[k] = L.layerGroup([], { attribution: CRED[k] || null }); });
    map.on("moveend zoomend", moved);
    D.addEventListener("visibilitychange", function () { if (!D.hidden && st.on.shake) load(); });
    ROWS.forEach(function (r) { if (st.on[r[0]]) run(r[0]); }); panel();
  }
  W.OSAP_QUAKE = { on: function (id) { return !!st.on[id]; }, set: set, days: days, show: show, data: function () { return DATA; }, layers: function () { return G; }, load: function () { load(true); } };
  start(0);
})();
