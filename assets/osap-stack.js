/* AXIOM OSAP: the picture layer stack (owner 21 Dec 2026: "I want to be able to do overlays. stack multiple layers and adjust the
   opacity"; left panel milestone 2, after the Layers pane in assets/osap-desk.js).
   The map's picture layers (tiles and image overlays: hillshade, terrain analysis, population, satellite pictures, night lights,
   land cover, sea marks, weather pictures, flood and fire pictures) each get a pane of their own here, "stk-<row>", so each can be
   faded and put above or below the others. The modules that draw them are not changed: when one of their layers joins the map,
   this finds the Layers row it belongs to (ROWS below, by its pane, class name or address; weather asks assets/osap-weather.js)
   and moves its element into that row's pane. Leaflet keeps positioning it: every pane moves with the map pane.
   A picture first takes the place its module gave it (by its pane's height); moved by the analyst, it keeps the new place.
   The stack sits in one band of the map, above the base map and below every shape, line and pin (z-index BAND_LO to BAND_HI), so
   a picture never hides a marker. Opacity is the pane's own (it multiplies with any opacity the module sets, such as the weather
   sliders). Kept on this device (localStorage "osap-stack": { order: [row keys, top first], op: { row key: 0.1-1 } }).
   Only the picture rows listed in ROWS take part; owner-only layers are never listed here (assets/osap-places.js LY_LOCKED).
   window.OSAP_STACK = { rows(), on(), opacity(key[, v]), move(key, up), rowOf(layer), onChange(fn) } */
(function () {
  "use strict";
  var W = window, D = document, K = "osap-stack", BAND_LO = 300, BAND_HI = 399;
  if (W.OSAP_STACK) return;
  function cls(l) { return " " + String((l.options && l.options.className) || "") + " "; }
  function has(l, c) { return cls(l).indexOf(" " + c + " ") >= 0; }
  function url(l) { return String(l._url || ""); }
  function pane(l) { return (l.options && l.options.pane) || ""; }
  /* row key -> does this map layer belong to it; checked in order, first match wins */
  var ROWS = [
    ["ly:hs-jp", function (l) { return has(l, "osap-hs") && /gsi\.go\.jp/.test(url(l)); }],
    ["ly:hs-world", function (l) { return has(l, "osap-hs") && /World_Hillshade/.test(url(l)); }],
    ["ly:lidar-hs", function (l) { return has(l, "osap-hs") && !url(l); }],
    ["ly:lidar-cov", function (l) { return has(l, "osap-lidar-cov"); }],
    ["ly:pop-1", function (l) { return has(l, "osap-pop"); }],
    ["ly:satg-on", function (l) { return has(l, "osap-gibs"); }],
    ["ly:plume-on", function (l) { return pane(l) === "plumepane"; }],
    ["ly:fx-hist", function (l) { return pane(l) === "fldhpane"; }],
    ["ly:fx-fire", function (l) { return pane(l) === "fldpane" && /wms\.cgi/.test(url(l)); }],
    ["ly:fx-now", function (l) { return pane(l) === "fldpane"; }]
  ];
  ["slope", "aspect", "contour", "tint", "tpi", "low"].forEach(function (k) { ROWS.push(["ly:tl-" + k, function (l) { return has(l, "osap-tl-" + k); }]); });
  ["night", "marble", "land", "sea"].forEach(function (k) { ROWS.push(["ly:rl-" + k, function (l) { return has(l, "osap-rl-" + k); }]); });
  /* the Layers row a map layer belongs to, or "" (shapes, pins and anything not listed stay where their module put them) */
  function rowOf(l) {
    if (!l || !W.L || !(l instanceof W.L.GridLayer || l instanceof W.L.ImageOverlay)) return "";
    if (pane(l) === "wxpane") { var k = W.OSAP_WX && W.OSAP_WX.layerOf ? W.OSAP_WX.layerOf(l) : null; return k ? "ly:wxl-" + k : ""; }
    for (var i = 0; i < ROWS.length; i++) if (ROWS[i][1](l)) return ROWS[i][0];
    return "";
  }
  /* ---------- what is kept ---------- */
  function read() {
    var s = null; try { s = JSON.parse(localStorage.getItem(K) || "null"); } catch (e) {}
    if (!s || typeof s !== "object") s = {};
    if (!Array.isArray(s.order)) s.order = [];
    if (!s.op || typeof s.op !== "object") s.op = {};
    s.order = s.order.filter(function (k) { return typeof k === "string" && /^ly:[a-z0-9-]{1,60}$/.test(k); }).slice(0, 200);
    return s;
  }
  function write(s) { try { localStorage.setItem(K, JSON.stringify(s)); } catch (e) {} }
  function clampOp(v) { v = parseFloat(v); return isFinite(v) ? Math.max(0.1, Math.min(1, Math.round(v * 100) / 100)) : 1; }
  /* ---------- on the map ---------- */
  var map = null, live = {}, fns = [], natural = {};
  function els(l) { var e = l.getContainer ? l.getContainer() : l.getElement ? l.getElement() : null; return e || null; }
  function paneFor(k) {
    var n = "stk-" + k.slice(3), p = map.getPane(n);
    if (!p) { p = map.createPane(n); p.style.pointerEvents = "none"; p.setAttribute("data-stk", k); }
    return p;
  }
  /* the rows on the map, top first: the kept order; a row not placed yet goes where its module drew it (its first pane's height,
     so flooding now stays over flood history and weather over hillshade), above any row at the same height (newest on top) */
  function on() {
    var s = read(), ks = Object.keys(live).filter(function (k) { return live[k] && live[k].length; });
    var top = s.order.filter(function (k) { return ks.indexOf(k) >= 0; });
    ks.filter(function (k) { return top.indexOf(k) < 0; }).forEach(function (f) {
      var z = natural[f] || 0, i = 0; while (i < top.length && (natural[top[i]] || 0) > z) i++;
      top.splice(i, 0, f);
    });
    return top;
  }
  function paint() {
    if (!map) return;
    var s = read(), top = on(), n = top.length;
    top.forEach(function (k, i) {
      var p = paneFor(k);
      p.style.zIndex = String(Math.max(BAND_LO, BAND_HI - i));
      p.style.opacity = String(s.op[k] != null ? clampOp(s.op[k]) : 1);
    });
    /* a row new to the stack is kept where it went; the kept places of the others are not touched */
    if (top.some(function (k) { return s.order.indexOf(k) < 0; })) { s.order = top.concat(s.order.filter(function (k) { return top.indexOf(k) < 0; })); write(s); }
  }
  /* a weather picture joins the map before its module has filed it (LYR[k] = make().addTo(map)): asked again a moment later */
  var later = [];
  function adopt(l) {
    var k = rowOf(l);
    if (!k) { if (pane(l) === "wxpane" && later.indexOf(l) < 0 && later.length < 400) { later.push(l); soon(); } return; }
    var e = els(l); if (!e) return;
    if (natural[k] == null) { var op = map.getPane(pane(l) || "tilePane"); natural[k] = (op && parseInt(op.style.zIndex, 10)) || 200; }
    var p = paneFor(k), from = pane(l) || "tilePane";
    /* the stack pane carries its first home's class too, so what styles or shows that pane still reaches the picture: a conflict
       tab shows only listed panes (assets/osap-conflicts.js CF_SHOW_PANES), and a layer blended into the base map (hillshade:
       multiply) keeps blending, now from its own pane */
    var c = "leaflet-" + from.replace(/Pane$/, "") + "-pane"; if (!p.classList.contains(c)) p.classList.add(c);
    var bl = getComputedStyle(e).mixBlendMode; if (bl && bl !== "normal") p.style.mixBlendMode = bl;
    if (e.parentNode !== p) p.appendChild(e);
    l._osapStk = k;
    (live[k] = live[k] || []).indexOf(l) < 0 && live[k].push(l);
    soon();
  }
  function drop(l) {
    var k = l && l._osapStk; if (!k || !live[k]) return;
    live[k] = live[k].filter(function (x) { return x !== l; });
    if (!live[k].length) delete live[k];
    soon();
  }
  var t = 0;
  function soon() { clearTimeout(t); t = setTimeout(function () { var w = later; later = []; w.forEach(function (l) { if (map && map.hasLayer(l) && rowOf(l)) adopt(l); }); paint(); fns.forEach(function (f) { try { f(); } catch (e) {} }); }, 60); }
  function start(m) {
    map = m;
    m.on("layeradd", function (e) { adopt(e.layer); });
    m.on("layerremove", function (e) { drop(e.layer); });
    m.eachLayer(adopt);
  }
  (function wait(n) { if (W.__asapMap && W.L) { start(W.__asapMap); return; } if (n < 300) setTimeout(function () { wait(n + 1); }, 100); })(0);
  W.OSAP_STACK = {
    rows: function () { return ROWS.map(function (r) { return r[0]; }); },
    rowOf: rowOf,
    on: on,
    opacity: function (k, v) {
      var s = read();
      if (v == null) return s.op[k] != null ? clampOp(s.op[k]) : 1;
      s.op[k] = clampOp(v); write(s);
      if (map && live[k]) paneFor(k).style.opacity = String(s.op[k]);
      return s.op[k];
    },
    /* one place up (toward the top of the stack) or down; returns the new order, top first */
    move: function (k, up) {
      var top = on(), i = top.indexOf(k), j = up ? i - 1 : i + 1;
      if (i < 0 || j < 0 || j >= top.length) return top;
      top.splice(i, 1); top.splice(j, 0, k);
      var s = read(); s.order = top.concat(s.order.filter(function (x) { return top.indexOf(x) < 0; })); write(s);
      paint(); fns.forEach(function (f) { try { f(); } catch (e) {} });
      return top;
    },
    onChange: function (f) { if (typeof f === "function") fns.push(f); }
  };
})();
