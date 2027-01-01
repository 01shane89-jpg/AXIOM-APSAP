/* AXIOM OSAP: load map data only in a box (owner, 1 Jan 2027: "to reduce lag and excess data loading- can we have an option to
   load data only in a drawn box?").
   - Off unless the person draws a box (Load only in a box, at the top of Overlays and of the Layers list on a wide screen). While it is on:
     1. layers that read the map's view before they fetch (aircraft, ships, power grid, bridges, cell sites, airspace, cameras,
        fire detections, ...) read map.dataBounds() instead: the part of the view inside the box. Nothing outside it is asked for;
     2. picture layers made of tiles (weather radar, flood, hillshade, population, ...) fetch only the tiles that touch the box,
        and are cut at its edge. The base map and its place names are never cut, so the person can still find their way;
     3. everything else put on the map (pins, circles, lines, shapes) is drawn only when it is in or crosses the box. Layers
        published as one whole file are still downloaded whole: for those the box saves drawing, not downloading.
   - What the person made or is working with (points, drawings, areas, routes, rulers, plans, search pins) always shows: KEEP.
   - Display and loading only. It never adds data, and owner-only layers stay behind their own server check, boxed or not.
   - Kept for this window only (sessionStorage), so it survives a reload or a change of country and is gone when OSAP is closed:
     a box forgotten last week never leaves a map looking empty. A button on the map says so for as long as it is on.
   Loaded before the map is made; index.html calls attach(map) as soon as it is, so a kept box also limits the first load.
   window.OSAP_LOADBOX = { attach(map), get(), set([s, w, n, e]), clear(), draw(), has(lat, lon), row(el) } */
(function () {
  "use strict";
  var W = window, D = document, L = W.L, K = "osap-loadbox";
  if (!L || W.OSAP_LOADBOX || /[?&]watchscan=1(&|$)/.test(location.search)) return;
  var map = null, box = null, held = {}, edge = null, chip = null, shade = null;
  /* panes the box never touches: base map and borders, the person's own marks and tools, and what follows a tap or a search */
  var KEEP = {};
  ("tilePane hybpane cbase stlines provpane bdrpane popupPane tooltipPane loadboxpane areapane scopepane atakpane dwpane wsshapes plcpane routepane routewppane " +
    "rulpane measpane mylocpane srchpane gridpane lzpane flpane dzpane srvpane srvhpane mppane mpmkpane vspane vslines vspoint anpane idtpane rtpvpane rtpvtop seepane rvpane rvlockpane pplacepane")
    .split(" ").forEach(function (p) { KEEP[p] = 1; });

  function ok(b) { return Array.isArray(b) && b.length === 4 && b.every(function (x) { return typeof x === "number" && isFinite(x); }) && b[2] > b[0] && b[3] > b[1] && b[0] >= -90 && b[2] <= 90 && b[3] - b[1] <= 360; }
  function read() { try { var b = JSON.parse(sessionStorage.getItem(K) || "null"); return ok(b) ? b : null; } catch (e) { return null; } }
  function keep() { try { if (box) sessionStorage.setItem(K, JSON.stringify(box)); else sessionStorage.removeItem(K); } catch (e) {} }
  /* whole turns of the world between a longitude and the box's own */
  function turn(lon) { return 360 * Math.round((lon - (box[1] + box[3]) / 2) / 360); }

  /* ---------- 1. what a layer may fetch ---------- */
  /* the part of these bounds inside the box. Padding it never reaches past the box. Where the two do not meet it is the box's
     nearest point (no size), and off is set */
  function cut(b) {
    if (!box) return b;
    var k = turn(b.getCenter().lng), lim = function (v, a, z) { return Math.max(a, Math.min(z, v)); };
    var s = lim(b.getSouth(), box[0], box[2]), n = lim(b.getNorth(), box[0], box[2]), w = lim(b.getWest(), box[1] + k, box[3] + k), e = lim(b.getEast(), box[1] + k, box[3] + k);
    var o = L.latLngBounds([s, w], [n, e]);
    o.boxed = true; o.off = !(n > s && e > w);
    o.pad = function (r) { return o.off ? o : cut(b.pad(r)); };
    return o;
  }
  function has(la, lo) { if (!box) return true; lo -= turn(lo); return la >= box[0] && la <= box[2] && lo >= box[1] && lo <= box[3]; }
  function meets(b) {
    if (!b || !b.isValid || !b.isValid()) return true;
    var k = turn(b.getCenter().lng), w = b.getWest() - k, e = b.getEast() - k;
    return b.getNorth() >= box[0] && b.getSouth() <= box[2] && [0, 360, -360].some(function (d) { return e + d >= box[1] && w + d <= box[3]; });
  }

  /* ---------- 2. picture layers ---------- */
  function paneName(l) { return (l.options && l.options.pane) || ""; }
  /* a tile layer drawn over the base map: in a pane of its own, or one the layer stack knows by name */
  function overlay(l) { return !KEEP[paneName(l)] || !!(W.OSAP_STACK && W.OSAP_STACK.rowOf(l)); }
  var valid0 = L.GridLayer.prototype._isValidTile;
  L.GridLayer.prototype._isValidTile = function (c) {
    if (!valid0.call(this, c)) return false;
    return !box || this._map !== map || !overlay(this) || meets(this._tileCoordsToBounds(c));
  };
  /* cut at the edge of the box. A tile's place on the page changes with the zoom, so the cut is off while zooming */
  function clip(l, on) {
    var c = l.getContainer && l.getContainer(); if (!c) return;
    if (!on || !box || !overlay(l)) { if (l._lbClip) { c.style.clipPath = ""; l._lbClip = false; } return; }
    var k = turn(map.getCenter().lng), a = map.latLngToLayerPoint([box[2], box[1] + k]), z = map.latLngToLayerPoint([box[0], box[3] + k]);
    /* each end is placed on the world copy nearest the middle of the screen, so a box wider than that is left uncut */
    if (z.x <= a.x) { c.style.clipPath = ""; return; }
    c.style.clipPath = 'path("M' + a.x + " " + a.y + "H" + z.x + "V" + z.y + "H" + a.x + 'Z")'; l._lbClip = true;
  }
  function clips(on) { map.eachLayer(function (l) { if (l instanceof L.GridLayer) clip(l, on); }); }

  /* ---------- 3. everything else that is drawn ---------- */
  function outside(l) {
    if (!box || l._lbLet || (l.options && (l.options.boxskip || l.options.draggable)) || KEEP[paneName(l)]) return false;
    try {
      if (l instanceof L.Circle) return !meets(l.getLatLng().toBounds(l.getRadius() * 2));
      if (l instanceof L.Marker || l instanceof L.CircleMarker) { var p = l.getLatLng(); return !!p && !has(p.lat, p.lng); }
      if (l instanceof L.Polyline || l instanceof L.ImageOverlay) return !meets(l.getBounds());
    } catch (e) {}
    return false;
  }
  /* A layer outside the box is kept aside, not added. To its own module it is on the map as usual (hasLayer says yes, removeLayer
     lets it go), so nothing has to know about the box; it is added for real when the box moves over it or is cleared */
  function gate() {
    var add = map.addLayer, rem = map.removeLayer, hasL = map.hasLayer;
    map.addLayer = function (l) {
      if (box && l && outside(l) && !hasL.call(map, l)) { held[L.stamp(l)] = l; return map; }
      if (l) delete held[L.stamp(l)];
      return add.call(map, l);
    };
    map.removeLayer = function (l) { if (l && held[L.stamp(l)]) { delete held[L.stamp(l)]; return map; } return rem.call(map, l); };
    map.hasLayer = function (l) { return !!(l && l._leaflet_id && held[l._leaflet_id]) || hasL.call(map, l); };
    /* opened by name (a report picked in the list, a search result): that one is shown, box or no box */
    var open = L.Layer.prototype.openPopup;
    L.Layer.prototype.openPopup = function () {
      if (held[this._leaflet_id]) { this._lbLet = true; map.addLayer(this); }
      return open.apply(this, arguments);
    };
    map.on("zoomstart", function () { if (box) clips(false); });
    map.on("zoomend viewreset moveend", function () { if (box) { clips(true); paintChip(); } });
    map.on("layeradd", function (e) { if (box && e.layer instanceof L.GridLayer) clip(e.layer, true); });
  }
  function sweep() {
    var was = held, out = [], tiles = [];
    map.eachLayer(function (l) { delete l._lbLet; if (l instanceof L.GridLayer) tiles.push(l); else if (outside(l)) out.push(l); });
    out.forEach(function (l) { map.removeLayer(l); held[L.stamp(l)] = l; });
    Object.keys(was).forEach(function (id) { var l = was[id]; if (held[id] && !outside(l)) map.addLayer(l); });
    tiles.forEach(function (l) { if (!overlay(l)) return; if (l.redraw) l.redraw(); clip(l, true); });
  }

  /* ---------- the box itself ---------- */
  function drawEdge() {
    if (edge) { edge.remove(); edge = null; }
    if (!box) return;
    edge = L.rectangle([[box[0], box[1]], [box[2], box[3]]], { pane: "loadboxpane", interactive: false, color: "#0b7285", weight: 2.5, dashArray: "9 6", fill: false }).addTo(map);
  }
  function apply() {
    keep(); sweep(); drawEdge(); paintChip(); rows();
    /* every layer that follows the view loads again for what it may now show */
    map.fire("moveend");
    D.dispatchEvent(new Event("osap:loadbox"));
  }
  function set(b) { if (!map || !ok(b)) return false; box = b.slice(); apply(); return true; }
  function clear() { if (!map || !box) return; box = null; apply(); }
  function go() { if (box) map.fitBounds([[box[0], box[1]], [box[2], box[3]]], { padding: [24, 24] }); }
  function fromView() { var b = map.getBounds(); return set([Math.max(-85, b.getSouth()), b.getWest(), Math.min(85, b.getNorth()), Math.min(b.getEast(), b.getWest() + 360)]); }
  function size() {
    var mid = (box[0] + box[2]) / 2, w = (box[3] - box[1]) * 111.32 * Math.cos(mid * Math.PI / 180), h = (box[2] - box[0]) * 110.57;
    var f = function (v) { return v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString("en-US"); };
    return f(w) + " by " + f(h) + " km";
  }
  function toast(t) { if (W.OSAP_ATAK && W.OSAP_ATAK.toast) W.OSAP_ATAK.toast(t, true); }
  /* drag from one corner to the other, with a mouse, a pen or a finger. Esc stops. The wheel still zooms */
  function draw() {
    if (!map || shade) return;
    var x = D.querySelector("#atk-om:not([hidden]) [data-om=x]"); if (x) x.click();
    var el = map.getContainer(), from = null, pid = null, r = null;
    shade = D.createElement("div"); shade.className = "lbdraw"; shade.setAttribute("role", "application"); shade.setAttribute("aria-label", "Drag on the map to draw the box. Escape cancels.");
    shade.innerHTML = '<p>Drag a box on the map <button type="button">Cancel</button></p>';
    el.appendChild(shade);
    function at(e) { var q = el.getBoundingClientRect(); return map.containerPointToLatLng([e.clientX - q.left, e.clientY - q.top]); }
    function px(e) { return [e.clientX, e.clientY]; }
    function end() { if (r) r.remove(); D.removeEventListener("keydown", esc, true); if (shade) shade.remove(); shade = null; }
    function esc(e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(); } }
    D.addEventListener("keydown", esc, true);
    ["mousedown", "touchstart", "click", "dblclick", "contextmenu"].forEach(function (t) { shade.addEventListener(t, function (e) { e.stopPropagation(); if (t === "contextmenu") e.preventDefault(); }); });
    shade.querySelector("button").addEventListener("click", end);
    shade.addEventListener("pointerdown", function (e) {
      if (e.target.closest("p") || from || (e.button && e.button > 0)) return;
      e.preventDefault(); pid = e.pointerId; try { shade.setPointerCapture(pid); } catch (x) {}
      from = { ll: at(e), px: px(e) };
    });
    shade.addEventListener("pointermove", function (e) {
      if (!from || e.pointerId !== pid) return;
      var b = L.latLngBounds(from.ll, at(e));
      if (r) r.setBounds(b); else r = L.rectangle(b, { pane: "loadboxpane", interactive: false, color: "#0b7285", weight: 2.5, fillOpacity: 0.08 }).addTo(map);
    });
    shade.addEventListener("pointercancel", function (e) { if (e.pointerId === pid) { from = null; if (r) r.remove(); r = null; } });
    shade.addEventListener("pointerup", function (e) {
      if (!from || e.pointerId !== pid) return;
      var b = L.latLngBounds(from.ll, at(e)), q = px(e), small = Math.abs(q[0] - from.px[0]) < 12 || Math.abs(q[1] - from.px[1]) < 12;
      from = null; if (r) r.remove(); r = null;
      if (small) return;      /* a tap, not a box: keep waiting */
      end();
      if (set([Math.max(-85, b.getSouth()), b.getWest(), Math.min(85, b.getNorth()), b.getEast()])) toast("Map data now loads only inside the box. To load everywhere again, press ✕ beside Box on.");
    });
  }

  /* ---------- the button on the map, for as long as a box is on ---------- */
  function paintChip() {
    if (!box) { if (chip) chip.remove(); chip = null; return; }
    if (!chip) {
      chip = L.control({ position: "bottomleft" });
      chip.onAdd = function () {
        var d = L.DomUtil.create("div", "lbchip"); L.DomEvent.disableClickPropagation(d);
        d.innerHTML = '<button type="button" data-lb="go" title="Map data loads only inside this box. Go to it"></button><button type="button" data-lb="clear" aria-label="Clear the box and load everywhere" title="Clear the box and load everywhere">\u2715</button>';
        return d;
      };
      chip.addTo(map);
    }
    var t = cut(map.getBounds()).off ? "Go to box" : "Box on", b = chip.getContainer().querySelector("[data-lb=go]");
    if (b.textContent !== t) b.textContent = t;
  }

  /* ---------- its row in Overlays and in the Layers list (assets/osap-mlfold.js and osap-desk.js make the place for it) ---------- */
  var spots = [];
  function row(el) { if (spots.indexOf(el) < 0) spots.push(el); rows(); }
  function rows() {
    var h = box
      ? '<span class="lbnote"><b>Loading only in your box</b> (' + size() + '). Layers that come as one file still download whole, but draw only what is in it.</span><button type="button" data-lb="go">Go to box</button><button type="button" data-lb="draw">Draw again</button><button type="button" class="lbmain" data-lb="clear">Clear box</button>'
      : '<button type="button" class="lbmain" data-lb="draw" title="Draw a box: map layers then load only what is inside it">Load only in a box</button><button type="button" data-lb="view" title="Use what the map shows now as the box">Use this view</button>';
    spots = spots.filter(function (el) { if (el._lbH !== h) { el.innerHTML = h; el._lbH = h; } return true; });
  }
  D.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-lb]"); if (!b || !map) return;
    var k = b.getAttribute("data-lb");
    if (k === "draw") draw(); else if (k === "view") fromView(); else if (k === "clear") clear(); else if (k === "go") go();
  });

  var css = D.createElement("style");
  css.textContent = ".lbdraw{position:absolute;inset:0;z-index:1100;cursor:crosshair;touch-action:none}.lbdraw p{position:absolute;left:50%;top:64px;transform:translateX(-50%);margin:0;white-space:nowrap;background:var(--surface,#fff);color:var(--ink,#222);border:1px solid var(--line,#c9d1d8);border-radius:6px;padding:7px 8px 7px 12px;font:600 13px/1.3 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.25)}.lbdraw p button{margin-left:8px}" +
    ".lbdraw button,.lbchip button{font:600 12px/1.2 system-ui,-apple-system,sans-serif;min-height:30px;padding:4px 9px;border:1px solid var(--line,#c9d1d8);border-radius:6px;background:var(--surface,#fff);color:var(--ink,#222);cursor:pointer}" +
    ".lbchip{display:flex}.lbchip button{border:2px dashed #0b7285;box-shadow:0 1px 4px rgba(0,0,0,.25)}.lbchip button:first-child{border-right:0;border-radius:6px 0 0 6px}.lbchip button:last-child{border-left:0;border-radius:0 6px 6px 0}" +
    ".mlbox{display:flex;flex-wrap:wrap;gap:4px;flex:1 1 100%}#desk-ly .mlbox{margin:6px 0}.mlbox button{font:500 12px/1.2 system-ui,-apple-system,sans-serif;padding:5px 9px;border:1px solid var(--line,#c9d1d8);border-radius:6px;background:var(--surface2,transparent);color:var(--ink,#222);cursor:pointer}.mlbox button.lbmain{border-color:var(--accent,#0b7285);color:var(--accent,#0b7285);font-weight:600}.mlbox .lbnote{flex:1 1 100%;font-size:12px;line-height:1.4;color:var(--ink,#222)}@media (pointer:coarse){.lbchip button,.lbdraw button,.mlbox button{min-height:40px}}@media print{.lbchip{display:none}}";
  D.head.appendChild(css);

  W.OSAP_LOADBOX = {
    attach: function (m) {
      map = m; box = read();
      var p = map.createPane("loadboxpane"); p.style.zIndex = 667; p.style.pointerEvents = "none";
      map.dataBounds = function () { return cut(map.getBounds()); };
      gate(); drawEdge(); paintChip();
    },
    get: function () { return box ? box.slice() : null; }, set: set, clear: clear, draw: draw, has: has, row: row,
    held: function () { return Object.keys(held).length; }
  };
})();
