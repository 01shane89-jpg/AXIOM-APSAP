/* AXIOM OSAP: the Measure tool, on every country and tab (a ruler button under the full-screen button, top left of the map).
   Tap the map to add points; drag a point to move it; tap the first point (three or more) to close the shape for its area.
   Right-click ends the measurement (or Done in the full card): it stays on the map with its figures, and the map's own clicks
   work again, until the box is closed or a new measurement is started.
   Shows each leg's distance, true and magnetic bearing (World Magnetic Model 2025), the total, the area and perimeter of a
   closed shape, and every point as an MGRS grid reference and latitude/longitude, with copy buttons. Units: km, mi or nm;
   bearings in degrees or NATO mils (6400).
   All maths runs in this browser (assets/osap-geo.js); nothing is sent anywhere. Nothing is saved except the unit choice, unless
   the analyst taps Save: that keeps the line as a named, coloured ruler on the map and in My places (assets/osap-rulers.js).
   A measurement is the analyst's own working, never a record. "Plan route" hands the points to the Route tab when it is loaded. */
(function () {
  "use strict";
  if (/[?&]watchscan=1(&|$)/.test(location.search)) return;
  var G = window.OSAP_GEO, map = window.__asapMap;
  if (!G || !map || !window.L) return;
  var UKEY = "osap-meas-unit", phoneMq = window.matchMedia("(max-width: 700px)"), S = { on: false, done: false, more: false, off: null, pts: [], closed: false, unit: "km", mils: false, fmt: "mgrs", hover: null, down: null, dragging: false };
  try { var u0 = JSON.parse(localStorage.getItem(UKEY) || "null"); if (u0) { if (G.UNITS[u0.unit]) S.unit = u0.unit; S.mils = !!u0.mils; if (/^(mgrs|dec|dms)$/.test(u0.fmt)) S.fmt = u0.fmt; } } catch (e) {}
  /* other tools that show distances (the drawn area's size label, saved NAI/TAI labels) listen for "osap-meas-unit" */
  function keep() { try { localStorage.setItem(UKEY, JSON.stringify({ unit: S.unit, mils: S.mils, fmt: S.fmt })); } catch (e) {} try { window.dispatchEvent(new Event("osap-meas-unit")); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  if (!map.getPane("measpane")) { map.createPane("measpane"); map.getPane("measpane").style.zIndex = 675; }
  var svg = L.svg({ pane: "measpane" }), layer = L.layerGroup(), verts = [], lbls = L.layerGroup();

  /* ---------- the button and the card ---------- */
  var RULER = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" d="M3 16.5 16.5 3 21 7.5 7.5 21z"/><path stroke="currentColor" stroke-width="1.6" d="M7 12.5l1.8 1.8M9.5 10l1.2 1.2M12 7.5l1.8 1.8M14.5 5l1.2 1.2"/></svg>';
  var BtnCtl = L.Control.extend({ options: { position: "topleft" }, onAdd: function () {
    var d = L.DomUtil.create("div", "leaflet-bar leaflet-control measctl");
    d.innerHTML = '<a href="#" role="button" id="meas-btn" title="Measure distance, bearing and area" aria-label="Measure distance, bearing and area" aria-pressed="false">' + RULER + "</a>";
    L.DomEvent.disableClickPropagation(d); return d; } });
  var CardCtl = L.Control.extend({ options: { position: "topleft" }, onAdd: function () {
    var d = L.DomUtil.create("div", "leaflet-control meascard"); d.id = "meas-card"; d.hidden = true;
    d.setAttribute("role", "region"); d.setAttribute("aria-label", "Measure");
    L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d); return d; } });
  new BtnCtl().addTo(map); new CardCtl().addTo(map);
  var btn = document.getElementById("meas-btn"), card = document.getElementById("meas-card");
  /* on a phone the card is a slim bar docked at the bottom of the map, above the Legend, so it never covers the line being
     drawn; tap its arrow to open the full card (legs, points, formats) */
  function place() {
    var phone = phoneMq.matches, corner = map._controlCorners && map._controlCorners[phone ? "bottomleft" : "topleft"];
    if (corner && card.parentNode !== corner) { if (phone) corner.insertBefore(card, corner.firstChild); else corner.appendChild(card); }
    card.classList.toggle("mdock", phone);
  }
  /* on a wider screen the card starts as a small box (total, bearing, Save) so the line stays in view: Details opens the rest,
     and the box drags by its top row (or the arrow keys on its handle). S.off is how far it was moved from its home corner */
  var GRIP = '<button type="button" class="mgrip" aria-label="Move the Measure box: drag, or use the arrow keys" title="Drag to move"><svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true"><g fill="currentColor"><circle cx="2.5" cy="3" r="1.3"/><circle cx="7.5" cy="3" r="1.3"/><circle cx="2.5" cy="8" r="1.3"/><circle cx="7.5" cy="8" r="1.3"/><circle cx="2.5" cy="13" r="1.3"/><circle cx="7.5" cy="13" r="1.3"/></g></svg></button>';
  place();
  function onMq() { S.more = false; place(); if (S.on) ui(); }
  if (phoneMq.addEventListener) phoneMq.addEventListener("change", onMq); else if (phoneMq.addListener) phoneMq.addListener(onMq);

  /* ---------- sums ---------- */
  function legs() {
    var P = S.pts, out = [];
    var n = S.closed ? P.length : P.length - 1;
    for (var i = 0; i < n; i++) {
      var a = P[i], b = P[(i + 1) % P.length], inv = G.inverse(a, b), dc = G.decl(a[0], a[1]);
      out.push({ i: i, j: (i + 1) % P.length, m: inv.m, t: inv.b1, mag: inv.b1 - dc, back: (inv.b2 + 180) % 360, dc: dc });
    }
    return out;
  }
  function brg(t) { return G.fmtBrg(t, S.mils); }
  function pos(p) { return S.fmt === "dec" ? G.fmtLL(p[0], p[1]) : S.fmt === "dms" ? G.fmtDms(p[0], p[1]) : (G.mgrs(p[0], p[1]) || G.fmtLL(p[0], p[1]) + " (no MGRS here)"); }
  function declTxt(d) { return Math.abs(d).toFixed(1) + "° " + (d >= 0 ? "E" : "W"); }

  /* ---------- drawing ---------- */
  function draw() {
    layer.clearLayers(); lbls.clearLayers(); verts = [];
    if (!S.on) return;
    var P = S.pts, L0 = legs(), line = [];
    L0.forEach(function (g, k) {
      var seg = G.path(P[g.i], P[g.j], 25);
      /* keep longitudes continuous from the leg before, so a line across the dateline is not drawn the long way round */
      if (line.length) { var off = line[line.length - 1][1] - seg[0][1]; seg = seg.map(function (q) { return [q[0], q[1] + Math.round(off / 360) * 360]; }); }
      line = line.concat(k ? seg.slice(1) : seg);
      var mid = seg[Math.floor(seg.length / 2)];
      L.tooltip({ permanent: true, direction: "center", className: "measlbl", interactive: false }).setLatLng(mid)
        .setContent(esc(G.fmtDist(g.m, S.unit)) + " · " + esc(brg(g.t)) + (S.mils ? "" : "T")).addTo(lbls);
    });
    if (S.closed && P.length >= 3) L.polygon(line, { pane: "measpane", renderer: svg, stroke: false, fillColor: "#f59f00", fillOpacity: 0.15, interactive: false }).addTo(layer);
    if (line.length) {
      L.polyline(line, { pane: "measpane", renderer: svg, color: "#fff", weight: 6, opacity: 0.85, interactive: false }).addTo(layer);
      L.polyline(line, { pane: "measpane", renderer: svg, color: "#e8590c", weight: 3, dashArray: "8 6", interactive: false }).addTo(layer);
    }
    P.forEach(function (p, i) {
      var first = i === 0 && P.length >= 3 && !S.closed && !S.done;
      var m = L.marker(p, { pane: "measpane", draggable: !S.done, interactive: !S.done, keyboard: false, title: S.done ? "" : first ? "Point 1: tap to close the shape" : "Point " + (i + 1) + ": drag to move",
        icon: L.divIcon({ className: "measv" + (i === 0 ? " first" : ""), html: "<span>" + (i + 1) + "</span>", iconSize: [22, 22], iconAnchor: [11, 11] }) });
      m.on("dragstart", function () { S.dragging = true; });
      m.on("drag", function (e) { var ll = e.target.getLatLng(); S.pts[i] = [ll.lat, ll.lng]; drawLines(); });
      m.on("dragend", function (e) { var ll = e.target.getLatLng(); S.pts[i] = [ll.lat, ll.lng]; S.dragging = false; setTimeout(function () { draw(); ui(); }, 0); });
      m.on("click", function (e) { if (e.originalEvent) L.DomEvent.stop(e.originalEvent); if (first) { S.closed = true; draw(); ui(); } });
      m.addTo(layer); verts.push(m);
    });
  }
  /* while a point is dragged only the lines move; labels and the card catch up when it is dropped */
  var dragT = 0;
  function drawLines() { if (dragT) return; dragT = requestAnimationFrame(function () { dragT = 0; var keepV = verts; layer.eachLayer(function (l) { if (keepV.indexOf(l) < 0) layer.removeLayer(l); }); var P = S.pts, L0 = legs(), line = [];
    L0.forEach(function (g, k) { var seg = G.path(P[g.i], P[g.j], 25); line = line.concat(k ? seg.slice(1) : seg); });
    if (line.length) L.polyline(line, { pane: "measpane", renderer: svg, color: "#e8590c", weight: 3, dashArray: "8 6", interactive: false }).addTo(layer);
    lbls.clearLayers(); }); }

  /* ---------- the card ---------- */
  var mouseMq = window.matchMedia("(hover: hover) and (pointer: fine)"), KEPT = "Finished. It stays on the map until you close this box.";
  /* Undo while measuring; once finished, go on with the same line (or, after a closed shape, start a new one) */
  function back(P) {
    if (S.done) return '<button type="button" data-m="resume">' + (S.closed ? "New" : "Add points") + "</button>";
    return '<button type="button" data-m="undo"' + (P.length ? "" : " disabled") + ">Undo</button>";
  }
  function ui() {
    if (!S.on) { card.hidden = true; return; }
    card.hidden = false;
    var P = S.pts, L0 = legs(), tot = 0; L0.forEach(function (g) { tot += g.m; });
    var phone = phoneMq.matches, h;
    if (phone && !S.more) {
      var sum = !P.length ? '<span class="mtip">Tap the map to add points</span>' :
        esc(G.fmtDist(tot, S.unit)) + (L0.length === 1 ? " · " + esc(brg(L0[0].t)) + (S.mils ? "" : "T") : "") +
        (S.closed ? " · " + esc(G.fmtArea(G.area(P), S.unit)) : "") + (P.length > 2 ? ' <span class="mtip">· ' + P.length + " pts</span>" : "");
      card.innerHTML = '<div class="mbar"><div class="msum" aria-live="polite">' + sum + "</div>" +
        '<button type="button" data-mcu="1" title="Change units">' + (S.mils ? S.unit + "·mil" : S.unit) + "</button>" +
        (S.done ? '<button type="button" data-m="resume" aria-label="' + (S.closed ? "New measurement" : "Add points") + '">+</button>' : '<button type="button" data-m="undo" aria-label="Undo last point"' + (P.length ? "" : " disabled") + ">↶</button>") +
        (P.length >= 2 && window.OSAP_RULERS ? '<button type="button" data-m="save" aria-label="Save as a ruler" title="Save as a ruler">Save</button>' : "") +
        '<button type="button" data-mo="1" aria-expanded="false" aria-label="Show details">▴</button>' +
        '<button type="button" class="mx" data-m="off" aria-label="Close measure">×</button></div>';
      fit(); return;
    }
    card.classList.toggle("mslim", !phone && !S.more);
    if (!phone && !S.more) {
      card.innerHTML = '<div class="mhd">' + GRIP + '<div class="msum" aria-live="polite">' + (!P.length ? '<span class="mtip">Tap the map to add points</span>' :
        esc(G.fmtDist(tot, S.unit)) + (L0.length === 1 ? " · " + esc(brg(L0[0].t)) + (S.mils ? "" : "T") : "") + (S.closed ? " · " + esc(G.fmtArea(G.area(P), S.unit)) : "")) + "</div>" +
        '<button type="button" class="mx" data-m="off" aria-label="Close measure">×</button></div>' +
        (S.done ? '<p class="mnote">' + KEPT + "</p>" : P.length && !S.closed ? '<p class="mptr" aria-live="off"></p>' : mouseMq.matches ? '<p class="mnote">Right-click to finish</p>' : "") +
        '<div class="mbtns"><button type="button" data-mcu="1" title="Change units">' + S.unit + "</button>" +
        back(P) +
        (P.length >= 2 && window.OSAP_RULERS ? '<button type="button" data-m="save" class="pri" title="Keep this line on the map as a named ruler (in My places, with an on/off box)">Save</button>' : "") +
        '<button type="button" data-mo="1" aria-expanded="false">Details</button></div>';
      fit(); hoverUi(); return;
    }
    h = '<div class="mhd">' + (phone ? "" : GRIP) + '<b>Measure</b><span>' + '<button type="button" class="mx" data-mo="1" aria-expanded="true" aria-label="' + (phone ? "Fold to a bar" : "Show less") + '">' + (phone ? "▾" : "▴") + "</button>" +
      '<button type="button" class="mx" data-m="off" aria-label="Close measure">×</button></span></div>';
    h += '<div class="mrow" role="group" aria-label="Units">' + ["km", "mi", "nm"].map(function (u) { return '<button type="button" data-mu="' + u + '" aria-pressed="' + (S.unit === u) + '">' + u + "</button>"; }).join("") +
      '<button type="button" data-mm="1" aria-pressed="' + S.mils + '" title="Bearings in NATO mils (6400 to a circle)">mils</button></div>';
    if (!P.length) h += '<p class="mhint">Tap the map to add points. Drag a point to move it. Tap point 1 again to close a shape and get its area.</p>';
    else {
      h += '<div class="mtot"><div><span>' + (S.closed ? "Perimeter" : "Distance") + "</span><b>" + esc(G.fmtDist(tot, S.unit)) + "</b></div>" +
        (S.closed ? "<div><span>Area</span><b>" + esc(G.fmtArea(G.area(P), S.unit)) + "</b></div>" : "") +
        (L0.length === 1 ? "<div><span>Bearing</span><b>" + esc(brg(L0[0].t)) + (S.mils ? "" : "T") + "</b></div>" : "") + "</div>";
      if (L0.length) h += '<table class="mlegs"><thead><tr><th>Leg</th><th>Distance</th><th>True</th><th>Mag</th><th>Back</th></tr></thead><tbody>' +
        L0.map(function (g) { return "<tr><td>" + (g.i + 1) + "–" + (g.j + 1) + "</td><td>" + esc(G.fmtDist(g.m, S.unit)) + "</td><td>" + esc(brg(g.t)) + "</td><td>" + esc(brg(g.mag)) + "</td><td>" + esc(brg(g.back)) + "</td></tr>"; }).join("") + "</tbody></table>";
      h += '<div class="mrow mfmt" role="group" aria-label="Position format">' + [["mgrs", "MGRS"], ["dec", "Lat/lon"], ["dms", "DMS"]].map(function (f) { return '<button type="button" data-mf="' + f[0] + '" aria-pressed="' + (S.fmt === f[0]) + '">' + f[1] + "</button>"; }).join("") + "</div>";
      h += '<ol class="mpts">' + P.map(function (p, i) { return '<li><span class="mn">' + (i + 1) + '</span><code>' + esc(pos(p)) + '</code><button type="button" data-mc="' + i + '" title="Copy">Copy</button><button type="button" data-md="' + i + '" aria-label="Remove point ' + (i + 1) + '">×</button></li>'; }).join("") + "</ol>";
      var d0 = G.decl(P[0][0], P[0][1]);
      h += '<p class="mnote">Ellipsoid distances (WGS 84). Magnetic from ' + G.MODEL + ": declination " + esc(declTxt(d0)) + " at point 1. Back = bearing to return along the leg.</p>";
    }
    h += S.done ? '<p class="mnote">' + KEPT + "</p>" : '<p class="mptr" aria-live="off"></p>';
    var bt = '<div class="mbtns">' +
      back(P) + (P.length >= 2 && !S.done ? '<button type="button" data-m="done" title="End the measurement and keep it on the map (or right-click the map)">Done</button>' : "") +
      '<button type="button" data-m="clear"' + (P.length ? "" : " disabled") + ">Clear</button>" +
      (P.length >= 3 ? '<button type="button" data-m="close">' + (S.closed ? "Open shape" : "Close shape") + "</button>" : "") +
      (P.length >= 2 && window.OSAP_RULERS ? '<button type="button" data-m="save" class="pri" title="Keep this line on the map as a named ruler (in My places, with an on/off box)">Save</button>' : "") +
      (P.length ? '<button type="button" data-m="copy">Copy all</button>' : "") +
      (P.length >= 2 && window.OSAP_ROUTE_SEED ? '<button type="button" data-m="route" class="pri">Plan route</button>' : "") +
      /* the ground along the line (Terrain analysis, assets/osap-terrain.js): A to B line of sight for two points, the
         elevation profile along the path for more */
      (P.length >= 2 && !S.closed && window.OSAP_TERRAIN_ANALYSIS ? '<button type="button" data-m="profile" title="' + (P.length === 2 ? "Terrain line of sight and profile from point 1 to point 2" : "Terrain elevation profile along the line") + '">Profile</button>' : "") + "</div>";
    /* on a phone the buttons sit above the legs and points, so they are reachable without scrolling the card */
    if (phone && h.indexOf('<table class="mlegs"') > 0) h = h.replace('<table class="mlegs"', bt + '<table class="mlegs"');
    else if (phone && h.indexOf('<div class="mrow mfmt"') > 0) h = h.replace('<div class="mrow mfmt"', bt + '<div class="mrow mfmt"');
    else h += bt;
    card.innerHTML = h;
    fit();
    hoverUi();
  }
  /* in its home corner the card stops above the map's Legend (bottom left) so neither covers the other; once moved it may use
     the height of the map, and is kept whole inside it, clear of the side toolbar and the grid readout */
  function rect(el) { var q = el && el.getBoundingClientRect(); return q && q.width && q.height ? q : null; }
  function fit() {
    card.style.transform = ""; card.parentNode.classList.toggle("measmoved", !!S.off && !phoneMq.matches);
    if (phoneMq.matches) { card.style.maxHeight = S.more ? Math.max(160, Math.floor(map.getSize().y * 0.5)) + "px" : ""; lift(); return; }
    card.style.marginBottom = ""; card.style.width = "";
    var mr = map.getContainer().getBoundingClientRect(), cr = card.getBoundingClientRect();
    if (!S.off) {
      var lr = rect(map.getContainer().querySelector(".leaflet-bottom.leaflet-left")), bottom = mr.bottom - 8;
      if (lr && lr.left < cr.right) bottom = Math.min(bottom, lr.top - 6);
      card.style.maxHeight = Math.max(140, Math.floor(bottom - cr.top)) + "px"; return;
    }
    var b = bounds(mr);
    card.style.maxHeight = Math.max(140, Math.floor(b.bottom - b.top)) + "px"; cr = card.getBoundingClientRect();
    var x = Math.max(b.left - cr.left, Math.min(b.right - cr.right, S.off[0])), y = Math.max(b.top - cr.top, Math.min(b.bottom - cr.bottom, S.off[1]));
    card.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px)";
    return [x, y];
  }
  function bounds(mr) {
    var b = { left: mr.left + 6, top: mr.top + 6, right: mr.right - 6, bottom: mr.bottom - 6 };
    var tb = rect(document.getElementById("atk-tools")), bar = rect(document.getElementById("atk-bar"));
    if (tb && tb.left > mr.left + mr.width / 2) b.right = Math.min(b.right, tb.left - 6);
    if (bar && bar.top > mr.top + mr.height / 2) b.bottom = Math.min(b.bottom, bar.top - 6);
    return b;
  }
  /* moving the box: by its top row with a mouse, pen or finger, or with the arrow keys on the handle */
  var mv = null;
  card.addEventListener("pointerdown", function (e) {
    var t = e.target;
    if (phoneMq.matches || !e.isPrimary || (e.pointerType === "mouse" && e.button !== 0) || !t.closest || !t.closest(".mhd") || t.closest("button:not(.mgrip)")) return;
    mv = { id: e.pointerId, x: e.clientX, y: e.clientY, o: S.off || [0, 0], go: false };
    try { card.setPointerCapture(e.pointerId); } catch (x) {}
  });
  card.addEventListener("pointermove", function (e) {
    if (!mv || e.pointerId !== mv.id) return;
    var dx = e.clientX - mv.x, dy = e.clientY - mv.y;
    if (!mv.go && Math.abs(dx) + Math.abs(dy) < 4) return;
    mv.go = true; card.classList.add("mdrag"); S.off = [mv.o[0] + dx, mv.o[1] + dy]; fit();
  });
  function drop(e) { if (!mv || e.pointerId !== mv.id) return; if (mv.go) S.off = fit() || S.off; mv = null; card.classList.remove("mdrag"); }
  card.addEventListener("pointerup", drop); card.addEventListener("pointercancel", drop);
  card.addEventListener("keydown", function (e) {
    var d = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[e.key];
    if (!d || phoneMq.matches || !e.target.closest || !e.target.closest(".mgrip")) return;
    e.preventDefault(); e.stopPropagation(); var o = S.off || [0, 0]; S.off = [o[0] + d[0], o[1] + d[1]]; S.off = fit() || S.off;
  });
  /* on a narrow map the credits line runs the full width along the bottom; with no Legend under it the docked bar would sit
     behind the credits, so lift the bar above them whenever the two would overlap */
  var attr = map.getContainer().querySelector(".leaflet-control-attribution");
  function lift() {
    card.style.marginBottom = ""; card.style.width = "";
    if (!attr || !phoneMq.matches || card.hidden) return;
    var a = attr.getBoundingClientRect(), c = card.getBoundingClientRect();
    if (a.width && c.width && a.left < c.right && a.right > c.left && a.top < c.bottom && a.bottom > c.top) card.style.marginBottom = Math.ceil(c.bottom - a.top + 12) + "px";
    /* a short phone's side toolbar (osap-atak.js) can reach down beside the bar: stop the bar short of it so × stays tappable */
    var tb = document.getElementById("atk-tools"), t = tb && tb.offsetParent ? tb.getBoundingClientRect() : null;
    c = card.getBoundingClientRect();
    if (tb && ro && !tb._measRo) { tb._measRo = 1; ro.observe(tb); }
    if (t && t.width && t.left < c.right && t.top < c.bottom && t.bottom > c.top) card.style.width = Math.floor(t.left - c.left - 6) + "px";
  }
  var ro = window.ResizeObserver ? new ResizeObserver(function () { if (S.on) lift(); }) : null;
  if (ro && attr) ro.observe(attr);
  map.on("resize", function () { if (S.on) fit(); });
  /* the pointer readout (mouse only): where the pointer is, and distance and bearing to it from the last point */
  var hvLine = L.polyline([], { pane: "measpane", renderer: svg, color: "#e8590c", weight: 2, opacity: 0.6, dashArray: "3 5", interactive: false });
  function hoverUi() {
    var el = card.querySelector(".mptr"), P = S.pts, show = S.on && !S.done && S.hover;
    if (el) {
      var hv = "";
      if (!S.more) {   /* the small box: only the distance on from the last point, in a line that is always there so the box keeps its size */
        if (show && P.length && !S.closed) { var is = G.inverse(P[P.length - 1], S.hover); hv = "+ " + G.fmtDist(is.m, S.unit) + " " + brg(is.b1) + (S.mils ? "" : "T") + " to pointer"; }
        el.textContent = hv || "\u00a0";
      } else if (show) {
        hv = "Pointer " + pos(S.hover);
        if (P.length && !S.closed) { var iv = G.inverse(P[P.length - 1], S.hover); hv += " · " + G.fmtDist(iv.m, S.unit) + " " + brg(iv.b1) + (S.mils ? "" : "T") + " from " + P.length; }
      }
      if (S.more) { el.textContent = hv; el.hidden = !hv; }
    }
    if (show && P.length && !S.closed) { hvLine.setLatLngs(G.path(P[P.length - 1], S.hover, 50)); if (!map.hasLayer(hvLine)) hvLine.addTo(map); }
    else if (map.hasLayer(hvLine)) map.removeLayer(hvLine);
  }
  function text() {
    var L0 = legs(), tot = 0, lines = ["AXIOM OSAP measurement (" + G.MODEL + " magnetic, WGS 84)"];
    S.pts.forEach(function (p, i) { lines.push((i + 1) + ". " + G.mgrs(p[0], p[1]) + "  " + G.fmtLL(p[0], p[1])); });
    L0.forEach(function (g) { tot += g.m; lines.push("Leg " + (g.i + 1) + "-" + (g.j + 1) + ": " + G.fmtDist(g.m, S.unit) + ", " + brg(g.t) + " true, " + brg(g.mag) + " magnetic"); });
    lines.push((S.closed ? "Perimeter " : "Total ") + G.fmtDist(tot, S.unit) + (S.closed ? ", area " + G.fmtArea(G.area(S.pts), S.unit) : ""));
    return lines.join("\n");
  }
  function copy(t, b) {
    function ok() { if (b) { var o = b.textContent; b.textContent = "Copied"; setTimeout(function () { b.textContent = o; }, 1200); } }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, function () { window.prompt("Copy:", t); });
    else window.prompt("Copy:", t);
  }
  card.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button"); if (!b || b.classList.contains("mgrip")) return;
    var k = b.getAttribute("data-m");
    if (b.hasAttribute("data-mu")) { S.unit = b.getAttribute("data-mu"); keep(); }
    else if (b.hasAttribute("data-mcu")) { var us = ["km", "mi", "nm"]; S.unit = us[(us.indexOf(S.unit) + 1) % 3]; keep(); }
    else if (b.hasAttribute("data-mm")) { S.mils = !S.mils; keep(); }
    else if (b.hasAttribute("data-mo")) S.more = !S.more;
    else if (b.hasAttribute("data-mf")) { S.fmt = b.getAttribute("data-mf"); keep(); }
    else if (b.hasAttribute("data-mc")) { var p = S.pts[+b.getAttribute("data-mc")]; if (p) copy(pos(p), b); return; }
    else if (b.hasAttribute("data-md")) { S.pts.splice(+b.getAttribute("data-md"), 1); if (S.pts.length < 3) S.closed = false; }
    else if (k === "off") { var fin = S.done; setOn(false); if (fin) { S.pts = []; S.closed = false; } return; }
    else if (k === "done") return finish();
    else if (k === "resume") { if (S.closed) { S.pts = []; S.closed = false; } return setOn(true); }
    else if (k === "undo") { if (S.closed) S.closed = false; else S.pts.pop(); }
    else if (k === "clear") { S.pts = []; S.closed = false; }
    else if (k === "close") S.closed = !S.closed;
    else if (k === "copy") return copy(text(), b);
    else if (k === "save") { if (window.OSAP_RULERS) { var id = window.OSAP_RULERS.save(S.pts.slice(), S.closed); if (id) { setOn(false); S.pts = []; S.closed = false; window.OSAP_RULERS.open(id); } } return; }
    else if (k === "profile") { if (window.OSAP_TERRAIN_ANALYSIS) window.OSAP_TERRAIN_ANALYSIS.line(S.pts.slice()); return; }
    else if (k === "route") { if (window.OSAP_ROUTE_SEED) { var pts = S.pts.slice(); setOn(false); window.OSAP_ROUTE_SEED(pts); } return; }
    if (S.done && !S.pts.length) return setOn(false);   /* a finished measurement cleared from its box: nothing left to show */
    draw(); ui();
  });

  /* ---------- turning it on and taking taps ---------- */
  function setOn(on) {
    if (on && !S.on) S.more = false;   /* always opens small; it stays where it was last put until the page is reloaded */
    S.on = on; S.done = false; S.hover = null;
    btn.setAttribute("aria-pressed", String(on)); btn.classList.toggle("on", on);
    map.getContainer().classList.toggle("measuring", on);
    if (on) { layer.addTo(map); lbls.addTo(map); } else { map.removeLayer(layer); map.removeLayer(lbls); map.removeLayer(hvLine); }
    draw(); ui();
  }
  /* end the measurement: the line, its labels and the box stay, and the map's own clicks, right-click ring and keys work again.
     Fewer than two points is not a measurement, so that just turns the tool off */
  function finish() {
    if (!S.on || S.done) return;
    if (S.pts.length < 2) { S.pts = []; S.closed = false; return setOn(false); }
    S.done = true; S.hover = null; S.down = null;
    btn.setAttribute("aria-pressed", "false"); btn.classList.remove("on"); mapEl.classList.remove("measuring");
    hoverUi(); draw(); ui();
  }
  /* the button after a finished measurement starts a new one */
  btn.addEventListener("click", function (e) { e.preventDefault(); if (S.done) { S.pts = []; S.closed = false; setOn(true); } else setOn(!S.on); });
  /* taps are caught on the window before the page's own map-click handlers (report pop-ups, the canvas dispatcher), so a tap
     that lands on a report dot adds a point instead of opening the report. Drawing an area (Draw area) keeps its own taps. */
  var mapEl = map.getContainer();
  function mine(e) {
    if (!S.on || S.done || !mapEl.contains(e.target)) return false;
    if (e.target.closest && e.target.closest(".leaflet-control,.leaflet-popup" + (e.type === "contextmenu" ? "" : ",.measv"))) return false;
    if (document.querySelector("#area-ctl .areahint")) return false;
    return true;
  }
  var rdown = null;
  window.addEventListener("pointerdown", function (e) { rdown = [e.clientX, e.clientY]; S.down = mine(e) ? [e.clientX, e.clientY] : null; }, true);
  window.addEventListener("click", function (e) {
    if (!mine(e)) return;
    e.preventDefault(); e.stopPropagation();
    var d = S.down; S.down = null;
    if (!d || Math.abs(d[0] - e.clientX) > 6 || Math.abs(d[1] - e.clientY) > 6 || S.dragging) return;   /* a pan, not a tap */
    if (S.closed) { S.closed = false; S.pts = []; }
    var ll = map.mouseEventToLatLng(e);
    S.pts.push([ll.lat, G.wrap(ll.lng)]);
    /* keep the new point on the same side of the dateline as the one before, so the line and labels follow it */
    if (S.pts.length > 1) { var a = S.pts[S.pts.length - 2], b = S.pts[S.pts.length - 1]; while (b[1] - a[1] > 180) b[1] -= 360; while (a[1] - b[1] > 180) b[1] += 360; }
    draw(); ui(); clear();
  }, true);
  /* right-click (a mouse or trackpad; a finger's long press is not one) ends it; a right-button drag does not */
  window.addEventListener("contextmenu", function (e) {
    if (e.pointerType === "touch" || !mine(e)) return;
    e.preventDefault(); e.stopPropagation();
    var d = rdown; rdown = null;
    if (S.dragging || (d && (Math.abs(d[0] - e.clientX) > 6 || Math.abs(d[1] - e.clientY) > 6))) return;
    finish();
  }, true);
  /* on a phone, a point tapped close to the docked bar is moved up into view */
  function clear() {
    if (!phoneMq.matches || !S.pts.length) return;
    var p = map.latLngToContainerPoint(S.pts[S.pts.length - 1]), top = card.getBoundingClientRect().top - mapEl.getBoundingClientRect().top;
    if (top > 0 && p.y > top - 30) map.panBy([0, Math.round(p.y - top + 70)]);
  }
  window.addEventListener("dblclick", function (e) { if (mine(e)) { e.preventDefault(); e.stopPropagation(); } }, true);
  var hovT = 0;
  mapEl.addEventListener("pointermove", function (e) {
    if (e.pointerType !== "mouse" || !S.on || S.done || S.dragging || (e.target.closest && e.target.closest(".leaflet-control"))) return;
    var ll = map.mouseEventToLatLng(e); S.hover = [ll.lat, ll.lng];
    if (!hovT) hovT = requestAnimationFrame(function () { hovT = 0; hoverUi(); });
  });
  mapEl.addEventListener("mouseleave", function () { if (S.on && S.hover) { S.hover = null; hoverUi(); } });
  document.addEventListener("keydown", function (e) {
    if (!S.on || S.done || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || "")) return;
    if (e.key === "Escape") setOn(false);
    else if ((e.key === "Backspace" || (e.key === "z" && (e.ctrlKey || e.metaKey))) && S.pts.length) { e.preventDefault(); if (S.closed) S.closed = false; else S.pts.pop(); draw(); ui(); }
  });

  var st = document.createElement("style");
  st.textContent = ".measctl a{display:flex!important;align-items:center;justify-content:center;color:var(--ink);background:var(--surface)}.leaflet-bar.measctl a.on{background:var(--accent)!important;color:var(--on-accent,#fff)!important}" +
    "#map.measuring,#map.measuring .leaflet-interactive{cursor:crosshair}" +
    ".meascard{background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:6px;box-shadow:0 1px 6px rgba(0,0,0,.3);padding:8px 10px;width:300px;max-width:calc(100vw - 80px);max-height:52vh;overflow:auto;font-size:12.5px;line-height:1.4;clear:both}" +
    ".meascard.mslim{width:auto;min-width:210px;max-width:300px;padding:4px 8px 7px 4px}.meascard.mslim .mhd{margin:0}.meascard.mslim .mbtns,.meascard.mslim .mptr{margin:2px 0 0 4px}.meascard.mslim .mbtns{flex-wrap:nowrap}" +
    ".meascard:not(.mdock) .mhd{cursor:move;touch-action:none;user-select:none;-webkit-user-select:none}.meascard .mhd>b{flex:1}.meascard .mgrip{background:none;border:0;color:var(--muted);cursor:move;touch-action:none;min-width:24px;min-height:32px;padding:0;display:flex;align-items:center;justify-content:center}" +
    ".leaflet-top.measmoved{z-index:1001}.meascard.mdrag{box-shadow:0 4px 14px rgba(0,0,0,.4)}" +
    ".meascard[hidden]{display:none}.meascard .mhd{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}.meascard .mhd b{font-size:14px}" +
    ".meascard .mx{font-size:20px;line-height:1;background:none;border:0;color:var(--ink);cursor:pointer;min-width:32px;min-height:32px}" +
    ".meascard .mrow{display:flex;gap:4px;flex-wrap:wrap;margin:0 0 6px}.meascard .mrow button,.meascard .mbtns button{font:inherit;font-size:12px;font-weight:600;border:1px solid var(--line);background:var(--surface2,var(--surface));color:var(--ink);border-radius:4px;padding:4px 8px;min-height:30px;cursor:pointer}" +
    ".meascard .mrow button[aria-pressed=true]{background:var(--accent);color:var(--on-accent,#fff);border-color:var(--accent)}.meascard .mbtns{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}.meascard .mbtns button[disabled]{opacity:.45;cursor:default}" +
    ".meascard .mbtns .pri{background:var(--accent);color:var(--on-accent,#fff);border-color:var(--accent)}" +
    ".meascard .mtot{display:flex;gap:10px;flex-wrap:wrap;margin:2px 0 6px}.meascard .mtot span{display:block;font-size:11px;color:var(--muted)}.meascard .mtot b{font:600 16px/1.2 'IBM Plex Mono',monospace}" +
    ".meascard table{width:100%;border-collapse:collapse;font:11.5px 'IBM Plex Mono',monospace;margin-bottom:6px}.meascard th{text-align:left;font:600 10.5px system-ui,sans-serif;color:var(--muted)}.meascard td,.meascard th{padding:2px 3px;border-top:1px solid var(--line-soft,var(--line))}" +
    ".meascard ol.mpts{list-style:none;margin:0;padding:0}.meascard ol.mpts li{display:flex;align-items:center;gap:4px;padding:2px 0;border-top:1px solid var(--line-soft,var(--line))}" +
    ".meascard .mn{display:inline-block;min-width:18px;height:18px;border-radius:9px;background:#e8590c;color:#fff;font-size:10.5px;font-weight:700;text-align:center;line-height:18px}" +
    ".meascard code{flex:1;font:11.5px 'IBM Plex Mono',monospace;word-break:break-word}.meascard ol.mpts button{font:inherit;font-size:11px;border:1px solid var(--line);background:none;color:var(--ink);border-radius:3px;padding:1px 5px;cursor:pointer;min-height:24px}" +
    ".meascard .mnote,.meascard .mhint,.meascard .mptr{font-size:11px;color:var(--muted);margin:4px 0 0}.meascard .mptr{font-family:'IBM Plex Mono',monospace;color:var(--ink)}" +
    ".measv{background:none;border:0}.measv span{display:block;width:20px;height:20px;border-radius:50%;background:#e8590c;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.4);color:#fff;font:700 10px/20px system-ui,sans-serif;text-align:center;box-sizing:content-box;margin:-1px;cursor:grab}" +
    ".measv.first span{background:#1f1f1f}.leaflet-tooltip.measlbl{font:600 11px/1.2 'IBM Plex Mono',monospace;padding:1px 5px;background:rgba(255,255,255,.92);color:#111;border:1px solid #e8590c;box-shadow:none}.leaflet-tooltip.measlbl::before{display:none}" +
    ".meascard .mhd .mx{margin-left:2px}.meascard .mbar{display:flex;align-items:center;gap:5px}.meascard .msum{flex:1;min-width:0;font:600 15px/1.2 'IBM Plex Mono',monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".meascard .mtip{font:12px system-ui,sans-serif;color:var(--muted)}.meascard .mbar button{font:inherit;font-size:13px;font-weight:600;border:1px solid var(--line);background:var(--surface2,var(--surface));color:var(--ink);border-radius:4px;min-width:38px;min-height:36px;padding:0 6px;cursor:pointer}" +
    ".meascard .mbar button[disabled]{opacity:.45}.meascard .mbar .mx{border:0;background:none;font-size:20px}" +
    "@media (max-width:700px){.leaflet-control.meascard.mdock{width:calc(100vw - 20px);max-width:none;box-sizing:border-box;padding:5px 6px 5px 10px;margin-bottom:6px}}@media (pointer:coarse){.meascard input,.meascard select{font-size:16px}}";
  document.head.appendChild(st);

  window.OSAP_MEASURE = { on: function (v) { setOn(v !== false); }, state: function () { return { on: S.on, done: S.done, pts: S.pts.slice(), closed: S.closed, unit: S.unit }; },
    /* units and position format, read with no argument or set from Settings: { unit: "km"|"mi"|"nm", fmt: "mgrs"|"dec"|"dms" } */
    prefs: function (o) { if (o) { if (G.UNITS[o.unit]) S.unit = o.unit; if (/^(mgrs|dec|dms)$/.test(o.fmt)) S.fmt = o.fmt; keep(); if (S.pts.length) draw(); ui(); } return { unit: S.unit, fmt: S.fmt }; },
    set: function (pts, closed) { S.pts = (pts || []).map(function (p) { return [+p[0], +p[1]]; }); S.closed = !!closed && S.pts.length >= 3; draw(); ui(); }, text: text };
})();
