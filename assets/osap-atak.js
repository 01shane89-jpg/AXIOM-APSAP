/* AXIOM OSAP: ATAK-style map controls.
   - one slim icon toolbar down the right side of the map, folding away to a single button (remembered on this device);
     its buttons press the page's own controls (Layers, Measure, Draw area, Watch, My work with What's new, Layout (not on a phone),
     Full screen), which stay in the page but out of sight, so nothing about how they work changes;
   - long-press anywhere on the map (right-click with a mouse) for a radial menu at that point: Measure from here, Route from
     here, Drop a point, Save as NAI/TAI, Watch this area, Plans (Medical plan, Evacuate from here, DZSO sheet here, Site survey here or Dive plan here), Find LZ, Satellite (before/after pictures of the spot), Copy the grid;
   - a readout strip along the bottom of the map: the grid of the map centre (or the mouse), your own position when
     "Use my location" is on, a camera that saves a picture of the map with its grid, time and credits (assets/osap-mapshot.js,
     loaded on the first press), and a lock-on-me button that keeps the map on you until you pan it away;
   - one Overlay Manager sheet holding the data sets, the page's own Layers panel, your marks and saved areas.
   The Today and news screens are untouched. "Classic controls" in the Overlay Manager puts the old buttons back.
   Dropped points are the analyst's own marks, kept in this browser only (localStorage "osap-atak-pts"), never records.
   assets/osap-points.js (when loaded) gives each point a name, a note and photos, and the Point tool adds one.
   The magnifying glass loads assets/osap-search.js (Search places) on its first press.
   Find LZ and Area > Landing zones load assets/osap-lz.js (the landing zone finder) on first use; Evac loads assets/osap-epe.js
   (the evacuation planner) and the DZSO sheet loads assets/osap-dzso.js the same way.
   Uses window.OSAP_GEO (grid maths), OSAP_MEASURE, OSAP_ROUTE_SEED, OSAP_LOC, OSAP_AOI, OSAP_WATCH and TSAP.areaApi. */
(function () {
  "use strict";
  var W = window, D = document, map = W.__asapMap, L = W.L;
  if (!map || !L || /[?&]watchscan=1/.test(location.search)) return;
  var G = function () { return W.OSAP_GEO; };
  var K_UI = "osap-ui", K_FOLD = "osap-atak-fold", K_FMT = "osap-atak-fmt", K_PTS = "osap-atak-pts", K_R = "osap-atak-r", K_PTG = "osap-atak-ptgrid";
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function cc() { return (W.TSAP && W.TSAP.country) || ""; }
  var root = D.documentElement, mapEl = map.getContainer();
  function on() { return lsGet(K_UI) !== "classic"; }

  /* ---------- icons (24px grid, stroke) ---------- */
  function ic(d, extra) { return '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + d + (extra || "") + "</svg>"; }
  var I = {
    fold: ic('<path d="M9 6l6 6-6 6"/>'), unfold: ic('<path d="M15 6l-6 6 6 6"/>'),
    globe: ic('<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9c-2.6-2.6-3.9-5.6-3.9-9S9.4 5.6 12 3z"/>'),
    data: ic('<ellipse cx="12" cy="5.5" rx="8" ry="2.8"/><path d="M4 5.5v6.5c0 1.5 3.6 2.8 8 2.8s8-1.3 8-2.8V5.5"/><path d="M4 12v6.5c0 1.5 3.6 2.8 8 2.8s8-1.3 8-2.8V12"/>'),
    home: ic('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>'),
    cloud: ic('<path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9.5a4.25 4.25 0 0 1-.5 8.5z"/><path d="M9 21l1-2M13 21l1-2" opacity=".7"/>'),
    layers: ic('<path d="M12 3 2 8l10 5 10-5z"/><path d="M2 13l10 5 10-5"/><path d="M2 17.5l10 5 10-5" opacity=".55"/>'),
    ruler: ic('<path d="M3 16.5 16.5 3 21 7.5 7.5 21z"/><path d="M7 12.5l1.8 1.8M9.5 10l1.2 1.2M12 7.5l1.8 1.8M14.5 5l1.2 1.2"/>'),
    area: ic('<path d="M5 7l6-3 8 4-2 9-9 2-4-6z" stroke-dasharray="3 2.4"/><circle cx="5" cy="7" r="1.4" fill="currentColor"/><circle cx="19" cy="8" r="1.4" fill="currentColor"/><circle cx="8" cy="19" r="1.4" fill="currentColor"/>'),
    eye: ic('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    bell: ic('<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>'),
    work: ic('<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18"/>'),
    layout: ic('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M13 4v16"/><path d="M15.5 8h3M15.5 11h3M15.5 14h3"/>'),
    today: ic('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
    full: ic('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
    route: ic('<circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M8 18h6a3.5 3.5 0 0 0 0-7h-4a3.5 3.5 0 0 1 0-7h6"/>'),
    pin: ic('<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.4"/>'),
    nai: ic('<rect x="3.5" y="5.5" width="17" height="13" rx="1" stroke-dasharray="3.2 2.2"/><path d="M8 15V9l4 6V9M15 9v6"/>'),
    medic: ic('<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>'),
    copy: ic('<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>'),
    cam: ic('<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.5"/>'),
    lock: ic('<circle cx="12" cy="12" r="3.2" fill="currentColor"/><circle cx="12" cy="12" r="7.5"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3"/>'),
    x: ic('<path d="M6 6l12 12M18 6 6 18"/>'),
    book: ic('<path d="M12 6.5C10 5 7 4.5 3.5 5v13.5c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5z"/><path d="M12 6.5V20"/>'),
    pen: ic('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'),
    search: ic('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/>'),
    view: ic('<rect x="3" y="4" width="18" height="13" rx="1.5"/><path d="M8 21h8M12 17v4"/>'),
    plans: ic('<rect x="5" y="4" width="14" height="17" rx="1.5"/><path d="M9 4V2.8h6V4M8.5 10h7M8.5 14h7M8.5 18h4"/>'),
    evac: ic('<path d="M10 4H5v16h5"/><path d="M14 8l4 4-4 4M18 12H9"/>'),
    /* comms: a mast with radio waves either side */
    radio: ic('<path d="M12 10v11M9 21h6M12 10l-3 11M12 10l3 11"/><circle cx="12" cy="8" r="1.6" fill="currentColor"/><path d="M8.5 4.5a5 5 0 0 0 0 7M15.5 4.5a5 5 0 0 1 0 7M5.6 2a9 9 0 0 0 0 12M18.4 2a9 9 0 0 1 0 12"/>'),
    heli: ic('<circle cx="12" cy="12" r="9"/><path d="M9 7.5v9M15 7.5v9M9 12h6"/>'),
    /* terrain: a ridge with a sight line over it */
    /* a square with an arrow leaving it: opens outside OSAP */
    out: ic('<path d="M10 5H5v14h14v-5"/><path d="M13 4h7v7"/><path d="M20 4l-9 9"/>'),
    ba: ic('<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M12 2.5v19"/><path d="M3 16l4-4.5 5 5"/><path d="M15 9h3M15 12h3M15 15h3"/>'),
    mtn: ic('<path d="M2 19l6-9 4 5 3-4 7 8z"/><path d="M3 7h18" stroke-dasharray="2.5 2"/>')
  };

  /* ---------- the page's own controls, pressed on the analyst's behalf ---------- */
  function q(s) { return D.querySelector(s); }
  function press(s) { var b = typeof s === "string" ? q(s) : s; if (b) b.click(); return !!b; }
  var areaEl = q("#area-ctl");
  function areaPress(k) {
    if (!areaEl) return;
    var b = areaEl.querySelector('[data-area="' + k + '"]');
    /* a shape just drawn stays in Edit shape (Save, Delete, Style, Done) and that panel has no Summarise area: finish editing first */
    if (!b && k !== "edit") { var dn = areaEl.querySelector('[data-area="done"]'); if (dn) { dn.click(); b = areaEl.querySelector('[data-area="' + k + '"]'); } }
    /* the open Area control lists Clear area too: Delete from the menu or the Area card works after editing is finished */
    if (!b && /^(lasso|poly|circle|rect|edit|clear)$/.test(k)) { press(areaEl.querySelector('[data-area="open"]')); b = areaEl.querySelector('[data-area="' + k + '"]'); }
    if (b) b.click();
  }
  function areaOn() { var A = W.TSAP && W.TSAP.areaApi; return !!(A && A.area && A.area()); }
  /* an area tool picked before a shape is drawn: ask for the shape, then run the tool as soon as the shape is finished */
  var areaWaitT = 0;
  function areaWait(run, label) {
    clearInterval(areaWaitT);
    toast("Draw the area for " + label + ": pick a shape");
    var ab = bar.querySelector('[data-atk="area"]');
    if (ab) popOpen(ab, [["lasso", "Lasso"], ["poly", "Polygon"], ["circle", "Circle"], ["rect", "Square"]]);
    var until = Date.now() + 600000;
    areaWaitT = setInterval(function () {
      if (areaOn()) { clearInterval(areaWaitT); setTimeout(run, 250); }
      else if (Date.now() > until) clearInterval(areaWaitT);
    }, 400);
  }

  /* ---------- the toolbar ---------- */
  /* the toolbar in groups, top to bottom, with a thin line between groups (owner 2026-09-30: easy and intuitive to find):
       Home:   Today (the start screen; the header logo opens it too)
       Find:   Search
       Show:   Data sets (reporting topics), Weather, Overlays (map layers, your marks), Base map
       Map:    View, a drop-down for Grid, Crosshair (osap-grid.js), 3D (osap-3d.js), Compass, Layout and Full screen
       Tools:  Measure, Route, Area (draw, summarise, NAI/TAI), Plans, Point, Watch
       Yours:  My work, Reports (phone)
     2026-11-01 (owner picked "One Plans drop-down", thread "Make hidden features easier to find"): the toolbar was 21 buttons
     and ran off a phone and a 1366 laptop. Med plan, Evac and Comms moved into the Plans drop-down with every other planning
     tool (several were only reachable from inside another tool), and Grid, Crosshair, 3D, Layout and Full into View. Those
     buttons stay in the DOM, hidden by CSS (FOLDED below), so other modules that add or paint them, the paywall locks and the
     search keep working; the drop-downs press them.
     New map layers (power grid, communications towers) go in Overlays; area tools (a medical plan) go in the Area menu. */
  /* the evacuation planner needs a road router: with none (assets/osap-sold.js OSAP_ROADS) its button and menu rows are left out */
  var NOROADS = !!W.OSAP_ROADS && !W.OSAP_ROADS("car");
  var TOOLS = [
    ["today", "Today", I.home, "Back to Today: weather, alerts and top stories"],
    ["search", "Search", I.search, "Search places, or go to an MGRS, UTM or lat/long"],
    ["datasets", "Data sets", I.data, "Data sets: the reporting topics the map and the list show"],
    ["weather", "Weather", I.cloud, "Weather: radar, cloud, wind, warnings, cyclones and forecasts"],
    ["overlays", "Overlays", I.layers, "Map overlays: flooding, terrain, roads, aircraft, your marks"],
    ["basemap", "Base map", I.globe, "Choose the base map: gray, streets, topographic, satellite and more"],
    ["view", "View", I.view, "View: grid lines, crosshair, labels, 3D, compass, map and list layout, full screen"],
    ["measure", "Measure", I.ruler, "Measure distance, bearing and area"],
    ["route", "Route", I.route, "Plan a route on roads or in a straight line"],
    ["area", "Area", I.area, "Draw an area to filter the map, summarize it or save it as an NAI/TAI"],
    /* its own button (owner 2026-11-07: "I need to be able to draw on the map ie add shapes and items for planning purposes"):
       planning graphics kept on the map (assets/osap-draw.js) */
    ["draw", "Draw", I.pen, "Draw on the map for planning: lines, phase lines, boundaries, arrows, objectives, areas, range rings, sectors of fire, labels and control measure points"],
    /* every planning tool in one drop-down (owner 2026-11-01): medical, evacuation, flight, landing and drop zones, comms, terrain, weather */
    ["plans", "Plans", I.plans, "Plans: medical plan, hospital assessment, " + (NOROADS ? "" : "evacuation, ") + "landing zones, comms, terrain analysis"],
    /* its own button (owner 2026-10-02): the plan for the drawn area, or from the map centre when nothing is drawn */
    ["medplan", "Med plan", I.medic, "Medical plan: receiving hospitals, evacuation times and routes for the drawn area or the map center"],
    /* its own button next to Med plan (owner 2026-10-03, EPE decision 1): ways out from one point, with the analyst's P/A/C/E roles */
    ["evac", "Evac", I.evac, "Evacuation plan: ground routes from one point to the embassy, airports, airfields and seaport, with your P/A/C/E roles"],
    /* its own button next to Evac (owner 2026-10-09): opens the Comms planning view (PACE, coverage, links, networks,
       equipment, status); Map overlays > Infrastructure > Communications infrastructure still opens it too */
    ["comms", "Comms", I.radio, "Comms planning: PACE plan, phone coverage, radio links, networks, equipment and status"],
    ["point", "Point", I.pin, "Add a point with a name, a note and photos"],
    ["watch", "Watch", I.eye, "Watch an area and get told about new reports inside it"],
    ["mine", "My work", I.work, "My places (your saved map items in folders), saved reports and notes, and what's new since your last visit"],
    ["layout", "Layout", I.layout, "Map only, map with list, or list"],
    ["full", "Full", I.full, "Full-screen map"]
  ];
  var bar = D.createElement("div");
  bar.id = "atk-tools"; bar.className = "leaflet-control"; bar.setAttribute("role", "toolbar"); bar.setAttribute("aria-label", "Map tools"); bar.setAttribute("aria-orientation", "vertical");
  bar.innerHTML = '<button type="button" class="atk-fold" data-atk="fold" aria-expanded="true" title="Fold the toolbar away">' + I.fold + "</button>" +
    '<div class="atk-list">' + TOOLS.map(function (t) {
      return '<button type="button" data-atk="' + t[0] + '"' + (t[0] === "evac" && NOROADS ? " hidden" : "") + ' title="' + esc(t[3]) + '" aria-label="' + esc(t[1]) + '">' + t[2] + '<span class="atk-l">' + esc(t[1]) + "</span></button>";
    }).join("") + "</div>";
  L.DomEvent.disableClickPropagation(bar); L.DomEvent.disableScrollPropagation(bar);
  /* when the tools run past the bottom of the map (phones), a fade and a down arrow say there are more below */
  /* measured once per frame however many changes ask for it: each measure is a full page layout, and a redraw can change the
     toolbar many times over */
  var cueQ = 0;
  function moreCue() {
    if (cueQ) return;
    cueQ = (W.requestAnimationFrame || setTimeout)(function () {
      cueQ = 0;
      var l = bar.querySelector(".atk-list"); if (l) bar.classList.toggle("more", !bar.classList.contains("folded") && l.scrollTop + l.clientHeight < l.scrollHeight - 4);
    });
  }
  bar.querySelector(".atk-list").addEventListener("scroll", moreCue, { passive: true });
  W.addEventListener("resize", moreCue);
  if (W.ResizeObserver) new ResizeObserver(moreCue).observe(bar.querySelector(".atk-list"));
  if (W.MutationObserver) new MutationObserver(moreCue).observe(bar.querySelector(".atk-list"), { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
  /* every floating piece carries leaflet-control, so the page's map-click dispatcher leaves its taps alone */
  var pop = D.createElement("div"); pop.id = "atk-pop"; pop.className = "leaflet-control"; pop.hidden = true; pop.setAttribute("role", "menu");
  L.DomEvent.disableClickPropagation(pop); L.DomEvent.disableScrollPropagation(pop);

  function fold(v) {
    bar.classList.toggle("folded", v); lsSet(K_FOLD, v ? "1" : null);
    var b = bar.querySelector(".atk-fold"); b.innerHTML = v ? I.unfold : I.fold; b.setAttribute("aria-expanded", String(!v));
    b.title = v ? "Show the map tools" : "Fold the toolbar away"; popClose(); moreCue();
  }
  function popFill(items) {
    pop.innerHTML = items.map(function (it) {
      /* [id, label, on]; [null, heading] a small heading; null a rule */
      return !it ? "<hr>" : it[0] === null ? '<div class="atk-ph">' + esc(it[1]) + "</div>" : '<button type="button" role="menuitem" data-pk="' + esc(it[0]) + '"' + (it[2] ? ' class="on"' : "") + ">" + esc(it[1]) + "</button>";
    }).join("");
  }
  function popOpen(btn, items) {
    popFill(items);
    pop.hidden = false; pop._for = btn.getAttribute("data-atk"); pop._ll = null; pop.style.left = "";
    var r = btn.getBoundingClientRect(), mr = mapEl.getBoundingClientRect();
    pop.style.top = Math.max(4, Math.min(r.top - mr.top, mr.height - pop.offsetHeight - 34)) + "px";
    pop.style.right = (mr.right - r.left + 6) + "px";
  }
  function popClose() { pop.hidden = true; pop._for = null; }
  /* the Base map list: the main maps, then one "Esri maps" line that opens the Esri maps (many, in headed groups) in the same
     menu, with a way back (2026-10-29: all the Esri maps the site's key can use) */
  function basemapPop(btn, esri) {
    var BM = W.OSAP_BASEMAP; if (!BM || !btn) return;
    var cur = BM.get(), all = BM.list(), ex = all.filter(function (x) { return x.group; }), it = [], g = null;
    if (!esri) {
      it = all.filter(function (x) { return !x.group; }).map(function (x) { return [x.id, x.name, x.id === cur]; });
      if (ex.length) {
        var on = ex.filter(function (x) { return x.id === cur; })[0];
        it.push(null, ["_esri", (on ? "Esri: " + on.name : "Esri maps (" + ex.length + ")") + " \u203a", !!on]);
      }
      /* country borders over any base map (assets/osap-borders.js), where the plan has them */
      var bd = q("#ml-bounds [data-bd]"); if (bd && !bd.disabled && !(W.OSAP_TIER && W.OSAP_TIER.on && W.OSAP_TIER.on() && !W.OSAP_TIER.allows("full"))) it.push(null, ["_borders", "Country borders", bd.checked]);
      /* maps OSAP may not show inside itself, opened at the map center in a new tab (assets/osap-mapkeys.js) */
      if (W.OSAP_MAPKEYS) it.push(null, ["_out", "Google, Yandex, Bing and more \u203a"]);
    }
    else {
      it.push(["_back", "\u2039 Base maps"]);
      ex.forEach(function (x) { if (x.group !== g) { g = x.group; it.push([null, g]); } it.push([x.id, x.name, x.id === cur]); });
    }
    popOpen(btn, it);
  }
  function paintTools() {
    var mb = q("#meas-btn"), m = bar.querySelector('[data-atk="measure"]');
    if (m) m.setAttribute("aria-pressed", mb && mb.getAttribute("aria-pressed") === "true" ? "true" : "false");
    var a = bar.querySelector('[data-atk="area"]'); if (a) a.classList.toggle("on", areaOn());
    /* My work carries What's new too: its badge counts the new reports (orange), else the saved items (grey) */
    var nb = q('[data-wk-btn="new"] .wkn'), mw = q('[data-wk-btn="mine"] .wkn'), mm = bar.querySelector('[data-atk="mine"]');
    if (mm) { var b2 = mm.querySelector(".atk-n"), src = nb || mw; if (src) { if (!b2) { b2 = D.createElement("span"); mm.appendChild(b2); } b2.className = "atk-n" + (nb ? "" : " n2"); b2.textContent = src.textContent; } else if (b2) b2.remove(); }
    var mb2 = bar.querySelector('[data-atk="medplan"]'), mpe = D.getElementById("medplan"); if (mb2) mb2.setAttribute("aria-pressed", String(!!(mpe && !mpe.hidden)));
    var evb = bar.querySelector('[data-atk="evac"]'), epe = D.getElementById("epe"); if (evb) evb.setAttribute("aria-pressed", String(!!(epe && !epe.hidden)));
    ["route", "comms"].forEach(function (v) { var vb = bar.querySelector('[data-atk="' + v + '"]'); if (vb) { vb.hidden = !q('#view-seg button[data-view="' + v + '"]'); vb.setAttribute("aria-pressed", String(onView(v))); } });
    var fs = bar.querySelector('[data-atk="full"]'); if (fs) fs.setAttribute("aria-pressed", String(root.classList.contains("mapfull")));
    /* Plans is lit while one of its panels is open (Medical plan, Evac, Comms planning) */
    var pb = bar.querySelector('[data-atk="plans"]');
    if (pb) pb.setAttribute("aria-pressed", String(!!((mpe && !mpe.hidden) || (epe && !epe.hidden) || onView("comms"))));
    var lay = bar.querySelector('[data-atk="layout"]'), seg = q("#rv-seg");
    if (lay) lay.hidden = !seg || phone();   /* on a phone the list sheet is dragged up and down instead */
  }
  bar.addEventListener("click", function (e) {
    var b = e.target.closest("[data-atk]"); if (!b) return;
    var k = b.getAttribute("data-atk");
    if (k === "fold") { fold(!bar.classList.contains("folded")); return; }
    if (pop._for === k) { popClose(); return; }
    popClose();
    if (k === "today") { omClose(); if (W.OSAP_TODAY) W.OSAP_TODAY.show(); }
    else if (k === "search") search();
    else if (k === "datasets" || k === "overlays" || k === "weather") { if (!om.hidden && omMode === k) omClose(); else omOpen(k); }
    else if (k === "basemap") basemapPop(b, false);
    else if (k === "view") popOpen(b, viewItems());
    else if (k === "plans") popOpen(b, planItems());
    else if (k === "measure") { press("#meas-btn"); setTimeout(paintTools, 30); }
    else if (k === "draw") { if (W.OSAP_DRAW) W.OSAP_DRAW.palette(); else toast("Draw is still loading. Try again in a moment."); }
    else if (k === "route" || k === "comms") {
      /* Route and Comms open their view in the list; pressed again they go back to the view that was open before */
      if (!onView(k)) {
        if (root.getAttribute("data-cf") || !/^(route|comms)$/.test(root.getAttribute("data-view") || "")) rtBack = root.getAttribute("data-cf") ? '#view-seg button[data-view="cf-' + root.getAttribute("data-cf") + '"]' : '#view-seg button[data-view="' + (root.getAttribute("data-view") || "timeline") + '"]';
        press('#view-seg button[data-view="' + k + '"]');
        /* on a phone the list comes up half way so the comms panel shows */
        if (k === "comms" && phone() && W.ASAP_PHONE && W.ASAP_PHONE.setSheet) setTimeout(function () { W.ASAP_PHONE.setSheet("half"); }, 80);
      }
      else press(rtBack && q(rtBack) ? rtBack : '#view-seg button[data-view="timeline"]');
      if (phone() && !om.hidden) omClose(); setTimeout(paintTools, 60);
    }
    else if (k === "area") {
      var has = areaOn();
      /* the area tools are always listed, so they can be found before anything is drawn; picking one with no shape asks for the shape first */
      popOpen(b, [["lasso", "Lasso"], ["poly", "Polygon"], ["circle", "Circle"], ["rect", "Square"], null, ["sum", "Summarize area"]].concat((W.OSAP_AREA_TOOLS || []).filter(function (x) { return x.id !== "med" && !x.point; }).map(function (x) { return [x.id, x.label]; }),
        has ? [null, ["edit", "Edit shape"], ["save", "Save shape (or NAI/TAI)"], ["clear", "Delete shape"]] : []));
    }
    else if (k === "medplan") {
      var mp = D.getElementById("medplan");
      if (mp && !mp.hidden && W.OSAP_MEDPLAN) W.OSAP_MEDPLAN.close(); else if (W.OSAP_MEDPLAN) W.OSAP_MEDPLAN.open();
      setTimeout(paintTools, 60);
    }
    else if (k === "evac") {
      var ep = D.getElementById("epe");
      if (ep && !ep.hidden && W.OSAP_EPE) W.OSAP_EPE.close(); else epeGo({});
      setTimeout(paintTools, 60);
    }
    else if (k === "watch") press("#watch-btn");
    /* My work drops down on the left of the map: My places and saved reports, with What's new, Trends and Export on its top row */
    else if (k === "mine") { if (W.OSAP_WORK && W.OSAP_WORK.toggle) W.OSAP_WORK.toggle(); else press('[data-wk-btn="mine"]'); }
    else if (k === "layout") {
      var cur = q("#rv-seg [aria-pressed=true]") || q("#rv-seg .on"), mode = cur ? cur.getAttribute("data-rv-mode") : "";
      popOpen(b, [["map", "Map only", mode === "map"], ["split", "Map and list", mode === "split"], ["list", "List", mode === "list"]]);
    }
    else if (k === "point") {
      var hm = W.OSAP_LOC && W.OSAP_LOC.here && W.OSAP_LOC.here();
      popOpen(b, (W.OSAP_POINTS && W.OSAP_POINTS.snap ? [["snap", "Take a photo here (grid + heading)"]] : []).concat(W.OSAP_PHOTOCHECK && W.OSAP_PHOTOCHECK.open ? [["photo", "Check a photo or video"]] : [], W.OSAP_PHOTOPLACE ? [["pplace", "Find the place in a photo"]] : [], [["centre", "At the map center"], ["tap", "Tap the map to place it"]], hm ? [["me", "At my position"]] : [], [null, ["grid", "Show MGRS on points", ptGrid()]], W.OSAP_PLACES ? [["places", "My places (folders)"]] : []));
    }
    else if (k === "full") { press("#fs-btn"); setTimeout(paintTools, 80); }
  });
  /* ---------- View and Plans drop-downs ---------- */
  function pressed(sel) { var b = q(sel); return !!b && b.getAttribute("aria-pressed") === "true"; }
  function viewItems() {
    var it = [[null, "Map"]];
    if (q("#atk-tools [data-ogrid=lines]")) it.push(["lines", "Grid lines (MGRS)", pressed("#atk-tools [data-ogrid=lines]")], ["cross", "Crosshair", pressed("#atk-tools [data-ogrid=cross]")]);
    /* the names beside saved points, routes, drawings and rulers (assets/osap-display.js keeps the choice) */
    if (W.OSAP_DISPLAY) it.push(["labels", "Labels on map items", W.OSAP_DISPLAY.get("ptlab")]);
    if (q("#atk-tools [data-o3d]")) it.push(["3d", "3D terrain"]);
    if (W.OSAP_COMPASS && W.OSAP_COMPASS.open) it.push(["compass", "Compass and bearings", !!(W.OSAP_COMPASS.isOpen && W.OSAP_COMPASS.isOpen())]);
    var lay = bar.querySelector('[data-atk="layout"]');
    /* not on a conflict tab, which keeps its own report list beside the map (osap-conflicts.js hides the Layout button there) */
    if (lay && !lay.hidden && !root.getAttribute("data-cf")) {
      var cur = q("#rv-seg [aria-pressed=true]") || q("#rv-seg .on"), mode = cur ? cur.getAttribute("data-rv-mode") : "";
      it.push(null, [null, "Layout"], ["map", "Map only", mode === "map"], ["split", "Map and list", mode === "split"], ["list", "List", mode === "list"]);
    }
    /* the desktop layout's left column (assets/osap-desk.js): Saved layers over Data sets, wide screens only */
    if (W.OSAP_DESK && W.OSAP_DESK.can && W.OSAP_DESK.can()) it.push(null, [null, "Desktop"], ["desk", "Saved layers panel on the left", W.OSAP_DESK.on()]);
    it.push(null, ["full", "Full screen", root.classList.contains("mapfull")]);
    /* a device with a mouse or trackpad has a keyboard to go with it */
    if (W.OSAP_MAPKEYS && W.matchMedia && W.matchMedia("(any-pointer:fine)").matches) it.push(["keys", "Map keys (shortcuts)"]);
    return it;
  }
  function viewRun(k) {
    if (k === "lines" || k === "cross") press('#atk-tools [data-ogrid="' + k + '"]');
    else if (k === "labels") { var lb = !W.OSAP_DISPLAY.get("ptlab"); W.OSAP_DISPLAY.set("ptlab", lb); toast(lb ? "Labels on." : "Labels off. Tap an item to see what it is."); }
    else if (k === "3d") press("#atk-tools [data-o3d]");
    else if (k === "compass") { if (W.OSAP_COMPASS.isOpen && W.OSAP_COMPASS.isOpen()) W.OSAP_COMPASS.close(); else W.OSAP_COMPASS.open(); }
    else if (k === "map" || k === "split" || k === "list") press('#rv-seg [data-rv-mode="' + k + '"]');
    else if (k === "full") press('#atk-tools [data-atk="full"]');
    else if (k === "keys") W.OSAP_MAPKEYS.open();
    else if (k === "desk" && W.OSAP_DESK) W.OSAP_DESK.set(!W.OSAP_DESK.on());
    setTimeout(paintTools, 60);
  }
  /* the Plans list: [id, label, shown?, on?]; the old doors (ring > Plans, Route, Area, Reports) stay as they were */
  /* planning tools: the plan each needs and which the menus leave out (tools/tiers.mjs TOOLS and MENU_HIDDEN, owner 2026-12-23) */
  function may(k) { return !(W.OSAP_TIER && W.OSAP_TIER.tool && !W.OSAP_TIER.tool(k)); }
  function menuHid(k) { return (k === "evac" && NOROADS) || !!(W.OSAP_TIER && W.OSAP_TIER.menuHidden && W.OSAP_TIER.menuHidden(k)); }
  function planList() {
    var mp = D.getElementById("medplan"), ep = D.getElementById("epe"), cb = bar.querySelector('[data-atk="comms"]');
    return [
      [null, "Medical"],
      ["medplan", "Medical plan", !!W.OSAP_MEDPLAN, !!(mp && !mp.hidden)],
      ["hosp", "Medical plan: one hospital (Hospital assessment)", !!(W.OSAP_MEDPLAN && W.OSAP_MEDPLAN.hospital)],
      ["sea", "Sea transit medevac", !!(W.OSAP_SEATRANSIT && W.OSAP_SEATRANSIT.open)],
      ["dive", "Dive plan and dive medical plan (Navy tables)", true],
      [null, "Movement"],
      ["evac", "Evacuation plan (Evac)", true, !!(ep && !ep.hidden)],
      ["flight", "Flight plan (airborne)", true],
      ["lz", "Landing zones (HLZ finder)", true],
      [null, "Airborne"],
      ["dzso", "Drop zone (DZSO)", true],
      ["survey", "Site survey (DZ, HLZ, airfield)", true],
      [null, "Comms and ground"],
      ["comms", "Comms planning", !!(cb && !cb.hidden), onView("comms")],
      ["terrain", "Terrain analysis (viewshed, line of sight)", !!W.OSAP_TERRAIN_ANALYSIS],
      [null, "Map drawing"],
      ["draw", "Draw planning graphics (callout boxes, lines, areas, range rings, labels)", !!W.OSAP_DRAW, !!(W.OSAP_DRAW && W.OSAP_DRAW.isOpen())]
    ].filter(function (x) { return x[0] === null || (x[2] && !menuHid(x[0])); });
  }
  /* one of the Area menu's choices, from the menu or from the Area card in the Details panel / phone sheet (assets/osap-areafeat.js) */
  function areaPick(k) {
    /* area tools from other modules (a medical plan): W.OSAP_AREA_TOOLS = [{ id, label, run, point }, ...] */
    var at = (W.OSAP_AREA_TOOLS || []).filter(function (x) { return x && x.id === k; })[0];
    var run = at ? function () { if (typeof at.run === "function") at.run(); } : k === "sum" ? function () { areaPress("sum"); } : null;
    /* a tool marked point: true (the medical plan) runs without a shape, from the map centre */
    if (run && !areaOn() && !(at && at.point)) { areaWait(run, at ? at.label : "Summarize area"); return; }
    if (run) run();
    /* Save keeps the drawn shape as a plain Shape with its look; its form also offers NAI and TAI (assets/osap-aoi.js) */
    else if (k === "save") { if (W.OSAP_AOI && W.OSAP_AOI.saveDrawn) W.OSAP_AOI.saveDrawn(); else press("[data-aoi-save]"); } else areaPress(k);
    setTimeout(paintTools, 30);
  }
  function planItems() {
    var it = planList().map(function (x) { return x[0] === null ? x : [x[0], x[1], !!x[3]]; });
    /* a heading left with nothing under it is dropped */
    it = it.filter(function (x, i) { return x[0] !== null || (it[i + 1] && it[i + 1][0] !== null); });
    it.push(null, [null, (phone() ? "Long-press" : "Right-click") + " the map for plans at that spot"]);
    return it;
  }
  function areaTool(k) {
    var at = (W.OSAP_AREA_TOOLS || []).filter(function (x) { return x && x.id === k; })[0]; if (!at) return;
    var run = function () { if (typeof at.run === "function") at.run(); };
    if (!areaOn() && !at.point) areaWait(run, at.label); else run();
  }
  function planRun(k) {
    if (k === "medplan" || k === "evac" || k === "comms") press('#atk-tools [data-atk="' + k + '"]');
    else if (k === "hosp") W.OSAP_MEDPLAN.hospital({ pick: true });
    else if (k === "sea") W.OSAP_SEATRANSIT.open();
    else if (k === "flight") flightGo({});
    else if (k === "lz") { if (may("lz")) areaTool("lz"); }
    else if (k === "dzso") dzsoGo({});
    else if (k === "survey") surveyGo({});
    else if (k === "dive") diveGo({});
    else if (k === "terrain") W.OSAP_TERRAIN_ANALYSIS.open();
    else if (k === "wxbrief") W.OSAP_WX.brief();
    else if (k === "draw") W.OSAP_DRAW.palette(true);
    setTimeout(paintTools, 60);
  }
  pop.addEventListener("click", function (e) {
    var b = e.target.closest("[data-pk]"); if (!b) return;
    var k = b.getAttribute("data-pk"), f = pop._for, pll = pop._ll; popClose(); pop._ll = null;
    if (f === "plans") { if (pll) act(k, pll); else planRun(k); }
    else if (f === "outmap") { if (pll && W.OSAP_MAPKEYS) W.OSAP_MAPKEYS.openIn(k, pll.lat, pll.lng); }
    else if (f === "view") viewRun(k);
    else if (f === "basemap") {
      if (k === "_borders") { press("#ml-bounds [data-bd]"); return; }
      if (k === "_out") { popOpen(bar.querySelector('[data-atk="basemap"]'), [["_back", "\u2039 Base maps"]].concat(outItems())); }
      else if (W.OSAP_MAPKEYS && W.OSAP_MAPKEYS.items.some(function (x) { return x[0] === k; })) W.OSAP_MAPKEYS.openIn(k);
      else if (k === "_esri" || k === "_back") basemapPop(bar.querySelector('[data-atk="basemap"]'), k === "_esri");
      else if (W.OSAP_BASEMAP) W.OSAP_BASEMAP.set(k);
    }
    else if (f === "area") areaPick(k);
    else if (f === "layout") press('#rv-seg [data-rv-mode="' + k + '"]');
    else if (f === "mine") press('[data-wk-btn="' + k + '"]');
    else if (f === "point") {
      var hm = W.OSAP_LOC && W.OSAP_LOC.here && W.OSAP_LOC.here();
      /* Photo to map (assets/osap-points.js): still inside this tap, so iOS can ask for compass access */
      if (k === "snap") W.OSAP_POINTS.snap();
      else if (k === "photo") W.OSAP_PHOTOCHECK.open();
      else if (k === "pplace") W.OSAP_PHOTOPLACE.open();
      else if (k === "centre") ptAdd(map.getCenter());
      else if (k === "me" && hm) ptAdd(L.latLng(hm.lat, hm.lon));
      else if (k === "tap") { armTap = Date.now(); toast("Tap the map where the point goes"); }
      /* each saved point's MGRS under its name on the map; a device choice */
      else if (k === "places") W.OSAP_PLACES.open();
      else if (k === "grid") { setGrid(!ptGrid()); toast(ptGrid() ? "Points show their grid (MGRS)" : "Points no longer show their grid"); }
    }
  });
  /* Search places lives in assets/osap-search.js, run the first time the magnifying glass is pressed */
  var srchLoading = false;
  /* its file (about 7 KB) is fetched ahead, not run, so the first press does not wait on the network. Asked for now, not in an
     idle moment, and not at low priority: either way it came after every other script of the page, seconds later, just as people
     start to tap (weekly speed run 24 Dec 2026) */
  (function () {
    var l = D.createElement("link"); l.rel = "preload"; l.as = "script"; l.href = "assets/osap-search.js"; D.head.appendChild(l);
  })();
  function search() {
    var S = W.OSAP_SEARCH;
    if (S) { if (S.isOpen()) S.close(); else S.open(); return; }
    if (srchLoading) return; srchLoading = true;
    var sc = D.createElement("script"); sc.src = "assets/osap-search.js";
    sc.onload = function () { srchLoading = false; if (W.OSAP_SEARCH) W.OSAP_SEARCH.open(); };
    sc.onerror = function () { srchLoading = false; sc.remove(); toast("Search could not load. Check the connection."); };
    D.head.appendChild(sc);
  }
  /* Map picture lives in assets/osap-mapshot.js, fetched the first time the camera on the readout strip is pressed */
  var shotLoading = false;
  function mapShot() {
    if (W.OSAP_MAPSHOT) { W.OSAP_MAPSHOT.take(); return; }
    if (shotLoading) return; shotLoading = true;
    var sc = D.createElement("script"); sc.src = "assets/osap-mapshot.js";
    sc.onload = function () { shotLoading = false; if (W.OSAP_MAPSHOT) W.OSAP_MAPSHOT.take(); };
    sc.onerror = function () { shotLoading = false; sc.remove(); toast("Map picture could not load. Check the connection."); };
    D.head.appendChild(sc);
  }
  /* "Tap the map to place it": the next tap on the map (within 30 s) is the point, not a report under the finger */
  var armTap = 0;
  mapEl.addEventListener("click", function (e) {
    if (!armTap || Date.now() - armTap > 30000 || e.target.closest(".leaflet-control, .leaflet-popup")) return;
    armTap = 0; e.stopPropagation(); e.preventDefault();
    var r = mapEl.getBoundingClientRect(); ptAdd(map.containerPointToLatLng([e.clientX - r.left, e.clientY - r.top]));
  }, true);
  D.addEventListener("pointerdown", function (e) { if (!pop.hidden && !pop.contains(e.target) && !bar.contains(e.target)) popClose(); }, true);

  /* ---------- the readout strip ---------- */
  var strip = D.createElement("div"); strip.id = "atk-bar"; strip.className = "leaflet-control";
  strip.innerHTML = '<button type="button" class="atk-pos" data-sb="fmt" title="Tap to switch between MGRS, decimal degrees and degrees-minutes-seconds"><b class="atk-k">Center</b> <span class="atk-v"></span></button>' +
    '<button type="button" class="atk-ic" data-sb="copy" title="Copy this grid" aria-label="Copy this grid">' + I.copy + "</button>" +
    /* a picture of the map with the grid, Zulu and local time and the map credits under it (assets/osap-mapshot.js) */
    '<button type="button" class="atk-ic" data-sb="shot" title="Save a picture of the map" aria-label="Save a picture of the map">' + I.cam + "</button>" +
    /* the local time and military zone letter at that grid, beside Zulu (assets/osap-zonetime.js) */
    '<span class="atk-tm" hidden><b class="atk-lt"></b><span class="atk-off"></span><span class="atk-zt"></span></span>' +
    '<span class="atk-me" hidden><b class="atk-k">Me</b> <span class="atk-mv"></span></span>' +
    '<button type="button" class="atk-ic atk-lock" data-sb="lock" aria-pressed="false" title="Lock the map on my position" aria-label="Lock the map on my position">' + I.lock + "</button>";
  L.DomEvent.disableClickPropagation(strip); L.DomEvent.disableScrollPropagation(strip);
  var cross = D.createElement("div"); cross.id = "atk-cross"; cross.setAttribute("aria-hidden", "true");
  var FMTS = ["mgrs", "dd", "dms"], fmt = FMTS.indexOf(lsGet(K_FMT)) >= 0 ? lsGet(K_FMT) : "mgrs", cursor = null, locked = false, toastT = 0;
  function fmtPt(lat, lon, f) {
    var g = G(); if (!g) return lat.toFixed(5) + ", " + lon.toFixed(5);
    f = f || fmt;
    if (f === "mgrs") return g.mgrs(lat, lon, 5) || g.fmtLL(lat, lon, 5) + " (no MGRS at the poles)";
    if (f === "dms") return g.fmtDms(lat, lon);
    return g.fmtLL(lat, lon, 5);
  }
  function readPt() { if (cursor) return [cursor.lat, cursor.lng]; var c = map.getCenter(); return [c.lat, L.Util.wrapNum(c.lng, [-180, 180], true)]; }
  function paintStrip() {
    if (!root.classList.contains("atak")) return;
    var p = readPt();
    strip.querySelector(".atk-k").textContent = cursor ? "Cursor" : "Center";
    strip.querySelector(".atk-v").textContent = fmtPt(p[0], p[1]);
    paintTime(p);
    var h = W.OSAP_LOC && W.OSAP_LOC.here && W.OSAP_LOC.here(), me = strip.querySelector(".atk-me");
    me.hidden = !h;
    if (h) strip.querySelector(".atk-mv").textContent = fmtPt(h.lat, h.lon) + (h.acc ? " ±" + (h.acc >= 1000 ? (h.acc / 1000).toFixed(1) + " km" : Math.round(h.acc) + " m") : "");
    var lk = strip.querySelector(".atk-lock"); lk.setAttribute("aria-pressed", String(locked)); lk.classList.toggle("on", locked);
  }
  /* "22:04G UTC+7 15:04Z": the local clock at the grid with its zone letter, then Zulu. At a point on UTC itself, Zulu alone.
     The tooltip gives the offset and how the zone was found (time zone map, or nautical zone at sea). */
  function paintTime(p) {
    var T = W.OSAP_ZTIME, el = strip.querySelector(".atk-tm");
    if (!T) { el.hidden = true; return; }
    var c = T.clock(p[0], p[1]), lt = el.querySelector(".atk-lt");
    el.hidden = false;
    lt.hidden = c.utc === "UTC";
    lt.textContent = c.local;
    /* the UTC offset beside the zone letter, "12:01G UTC+7 05:01Z" (owner 21 Oct: a time zone indicator, "UTC +/- also");
       a zone with no letter already shows its offset in the local time, and a point on UTC shows Zulu alone */
    var off = el.querySelector(".atk-off"); off.textContent = c.letter && c.utc !== "UTC" ? c.utc : ""; off.hidden = !off.textContent;
    el.querySelector(".atk-zt").textContent = c.zulu;
    el.title = c.why + ": " + (c.letter ? c.letter + " (" + c.utc + ")" : c.utc) + (c.day ? ", " + (c.day > 0 ? "the day after" : "the day before") + " the UTC date" : "") + ". Zulu = UTC.";
  }
  if (W.OSAP_ZTIME) W.OSAP_ZTIME.onReady(function () { paintStrip(); });
  /* the clocks move on with no map move: once a minute, on the minute */
  (function tick() { setTimeout(function () { if (!D.hidden) paintStrip(); tick(); }, 60500 - Date.now() % 60000); })();
  var rafP = 0; function soon() { if (!rafP) rafP = requestAnimationFrame(function () { rafP = 0; paintStrip(); }); }
  map.on("move", soon);
  var fine = W.matchMedia && W.matchMedia("(hover:hover) and (pointer:fine)").matches;
  map.on("mousemove", function (e) { if (!fine) return; cursor = e.latlng; soon(); });
  map.on("mouseout", function () { cursor = null; soon(); });
  map.on("movestart", function () { cross.classList.add("show"); });
  map.on("moveend", function () { clearTimeout(cross._t); cross._t = setTimeout(function () { cross.classList.remove("show"); }, 1200); });
  map.on("dragstart", function () { if (locked) { locked = false; paintStrip(); toast("Unlocked from your position"); } });
  /* wrap: a longer note runs onto more lines instead of being cut short (Clear tool results names everything it took off) */
  function toast(t, wrap) {
    var n = q("#atk-toast"); if (!n) { n = D.createElement("div"); n.id = "atk-toast"; n.setAttribute("role", "status"); mapEl.appendChild(n); }
    n.textContent = t; n.classList.toggle("wrap", !!wrap); n.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(function () { n.classList.remove("show"); }, Math.max(1800, t.length * 60));
  }
  function copy(t) {
    var done = function () { toast("Copied " + t); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, function () { toast(t); });
    else toast(t);
  }
  function lockTo() { var h = W.OSAP_LOC && W.OSAP_LOC.here && W.OSAP_LOC.here(); if (locked && h) map.setView([h.lat, h.lon], Math.max(map.getZoom(), 13), { animate: true }); }
  if (W.OSAP_LOC && W.OSAP_LOC.onChange) W.OSAP_LOC.onChange(function (h) { if (!h) locked = false; lockTo(); paintStrip(); });
  strip.addEventListener("click", function (e) {
    var b = e.target.closest("[data-sb]"); if (!b) return;
    var k = b.getAttribute("data-sb");
    if (k === "fmt") { fmt = FMTS[(FMTS.indexOf(fmt) + 1) % FMTS.length]; lsSet(K_FMT, fmt); paintStrip(); }
    else if (k === "copy") { var p = readPt(); copy(fmtPt(p[0], p[1])); }
    else if (k === "shot") mapShot();
    else if (k === "lock") {
      if (locked) { locked = false; paintStrip(); return; }
      locked = true;
      if (W.OSAP_LOC && (!W.OSAP_LOC.on() || !W.OSAP_LOC.here())) { toast("Finding you… (Use my location)"); W.OSAP_LOC.use(); }
      lockTo(); paintStrip();
    }
  });

  /* ---------- dropped points: the analyst's own marks, this browser only ---------- */
  if (!map.getPane("atakpane")) { map.createPane("atakpane"); map.getPane("atakpane").style.zIndex = 670; }
  var ptLayer = L.layerGroup().addTo(map);
  var CAM = ' <svg class="atk-cam" viewBox="0 0 24 24" width="11" height="11" aria-label="photos" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.5"/></svg>';
  function ptsAll() { try { var a = JSON.parse(lsGet(K_PTS) || "[]"); return Array.isArray(a) ? a.filter(function (p) { return p && isFinite(p.lat) && isFinite(p.lon); }) : []; } catch (e) { return []; } }
  /* false when this browser would not store them. A full store (Safari keeps about 5 MB per site) first lets go of the
     neighbour-report caches (index.html "asap-xrecs-*", fetched again when needed) and tries once more. */
  function ptsSave(a) {
    var v = JSON.stringify(a.slice(-500));
    try { localStorage.setItem(K_PTS, v); ptsSaid(); return true; } catch (e) {}
    try { for (var i = localStorage.length - 1; i >= 0; i--) { var k = localStorage.key(i); if (k && k.indexOf("asap-xrecs-") === 0) localStorage.removeItem(k); } } catch (e) {}
    try { localStorage.setItem(K_PTS, v); ptsSaid(); return true; } catch (e) { return false; }
  }
  /* other tools that list the points (Route > Waypoints > Saved point) hear of each change */
  function ptsSaid() { setTimeout(function () { D.dispatchEvent(new Event("osap:points")); }, 0); }
  var SAVE_FAIL = "Point not saved: this browser's storage for OSAP is full. Delete some saved items or workspaces, then try again.";
  function ptsHere() { var c = cc(); return ptsAll().filter(function (p) { return p.cc === c; }); }
  function ptGrid() { return lsGet(K_PTG) === "1"; }
  /* the grid (MGRS) beside each saved point, on or off: a device choice, set from Point > Show MGRS on points or from
     Map overlays > Map display (assets/osap-display.js), which hears "osap:ptgrid" to keep its box in step. The class on
     <html> lets Map display hide the names on their own and still show the grid. */
  function gridCls() { D.documentElement.classList.toggle("osap-ptgrid", ptGrid()); }
  function setGrid(v) { lsSet(K_PTG, v ? "1" : null); gridCls(); ptDraw(); D.dispatchEvent(new Event("osap:ptgrid")); }
  gridCls();
  /* the label beside a point: its name and photo count (.atk-pn, hidden by Map display > Labels on map items off),
     and its MGRS (.atk-pg) when the grid is on */
  function ptLab(p) { return '<b class="atk-pn">' + esc(p.n) + (p.ph ? CAM + p.ph : "") + "</b>" + (ptGrid() ? '<b class="atk-pg">' + esc(fmtPt(p.lat, p.lon, "mgrs")) + "</b>" : ""); }
  /* a point with no chosen icon: the point-of-interest icon; the teal diamond if the symbols did not load */
  function defIcon(p) {
    var lab = "<span>" + ptLab(p) + "</span>", d = W.OSAP_SYM && W.OSAP_SYM.d && W.OSAP_SYM.d.g_poi;
    if (!d) return L.divIcon({ className: "atk-pt", html: "<i></i>" + lab, iconSize: [18, 18], iconAnchor: [9, 9] });
    var sc = 0.75, w = Math.round(d[1] * sc), h = Math.round(d[2] * sc);
    return L.divIcon({ className: "atk-pt", html: '<i class="atk-def" style="width:' + w + "px;height:" + h + 'px">' + d[0] + "</i>" + lab.replace("<span>", '<span style="left:' + (w + 2) + "px;top:" + Math.max(0, Math.round(h / 2 - 8)) + 'px">'),
      iconSize: [w, h], iconAnchor: [Math.round(d[3] * sc), Math.round(d[4] * sc)] });
  }
  function ptDraw() {
    ptLayer.clearLayers();
    /* this country's points, and those in a ticked My places folder whatever country is open */
    var c = cc(), PL = W.OSAP_PLACES;
    ptsAll().forEach(function (p) {
      if (p.cc !== c && !(PL && PL.anywhere("pt:" + p.id))) return;
      /* a point hidden in My places (its own box, or a folder above it, unticked: assets/osap-places.js) is not drawn */
      if (W.OSAP_PLACES && !W.OSAP_PLACES.shown("pt:" + p.id)) return;
      /* the point's own icon (assets/osap-milsym.js: a military or planning icon, a shape or a pin); the teal diamond otherwise */
      var sy = p.sym && W.OSAP_MSYM ? W.OSAP_MSYM.draw(p.sym) : null;
      var ic = sy ? L.divIcon({ className: "atk-pt atk-sym", html: sy.html + '<span style="left:' + (sy.w + 2) + "px;top:" + Math.max(0, Math.round(sy.cy - 8)) + 'px">' + ptLab(p) + "</span>", iconSize: [sy.w, sy.h], iconAnchor: [sy.ax, sy.ay] }) : defIcon(p);
      /* a photo point that has a heading: a wedge from the point the way the camera faced (turned on the svg, since
         assets/osap-ptdeclutter.js sets the transform of the icon's children to shrink them) */
      if (typeof p.az === "number" && isFinite(p.az)) {
        var an = ic.options.iconAnchor;
        ic.options.html = '<b class="atk-az" style="left:' + (an[0] - 30) + "px;top:" + (an[1] - 30) + 'px" aria-hidden="true"><svg viewBox="0 0 60 60" width="60" height="60" style="transform:rotate(' + Math.round(p.az) + 'deg)"><path d="M30 30 L22 3 A28 28 0 0 1 38 3 Z" fill="rgba(11,114,133,.35)" stroke="#0b7285" stroke-width="1.5"/></svg></b>' + ic.options.html;
      }
      var m = L.marker([p.lat, p.lon + (PL ? PL.turn(p.lon) : 0)], { pane: "atakpane", keyboard: false, title: p.n,
        icon: ic });
      m.bindPopup(function () {
        var d = D.createElement("div"); d.setAttribute("data-keep-pop", ""); d.className = "atk-ptpop";
        var PX = W.OSAP_POINTS;
        d.innerHTML = "<b>" + esc(p.n) + "</b>" + (typeof p.addedBy === "string" && p.addedBy ? " <span class=\"obs\">added by " + esc(p.addedBy.slice(0, 24)) + (+p.addedAt > 0 && W.OSAP_TIME ? ", " + esc(W.OSAP_TIME.dualT(+p.addedAt, { date: true })) : "") + "</span>" : "") + (p.sym && W.OSAP_MSYM && W.OSAP_MSYM.valid(p.sym) ? '<p class="obs atk-psym">' + esc(W.OSAP_MSYM.label(p.sym)) + "</p>" : "") + (p.note ? '<p class="atk-note">' + esc(p.note) + "</p>" : "") + (typeof p.az === "number" ? '<p class="atk-paz">Facing <b>' + esc(("00" + Math.round(p.az) % 360).slice(-3)) + "\u00b0 " + (p.azRef === "true" ? "true" : "magnetic") + "</b> \u00b7 " + Math.round(p.az * 6400 / 360) % 6400 + " mils" + (p.azEd ? " (corrected)" : "") + (p.acc ? ' <span class="obs">GPS \u00b1' + esc(p.acc) + " m</span>" : "") + "</p>" : "") + (PX && p.ph ? '<div class="atk-pph"></div>' : "") + "<code>" + esc(fmtPt(p.lat, p.lon, "mgrs")) + "</code><code>" + esc(fmtPt(p.lat, p.lon, "dd")) + "</code>" +
          '<p class="obs">Dropped ' + esc(new Date(p.t).toISOString().slice(0, 16).replace("T", " ")) + "Z. Kept in this browser only; not a report.</p>" +
          '<div class="atk-pb">' + (PX ? '<button type="button" data-pp="edit">Edit, photos</button>' : "") + '<button type="button" data-pp="measure">Measure from</button><button type="button" data-pp="route">Route from</button><button type="button" data-pp="routeto">Route to</button>' + (W.OSAP_MEDPLAN ? '<button type="button" data-pp="medplan">Medical plan here</button>' : "") + (W.OSAP_PHOTOCHECK && W.OSAP_PHOTOCHECK.open ? '<button type="button" data-pp="photo">Check a photo here</button>' : "") + (menuHid("dzso") ? "" : '<button type="button" data-pp="dzso">DZSO sheet</button>') + '<button type="button" data-pp="copy">Copy</button><button type="button" data-pp="del">Remove</button></div>';
        d.addEventListener("click", function (e) {
          var b = e.target.closest("[data-pp]"); if (!b) return; var k = b.getAttribute("data-pp");
          map.closePopup();
          if (k === "del") ptDel(p.id);
          else if (k === "edit") PX.edit(p.id);
          else if (k === "photo") W.OSAP_PHOTOCHECK.open({ lat: p.lat, lon: p.lon, place: p.n });
          /* Route from starts a new route at this point; Route to adds it to the end of the route being planned. Both keep its name. */
          else if (k === "route" || k === "routeto") { if (W.OSAP_ROUTE_SEED) W.OSAP_ROUTE_SEED([[p.lat, p.lon, p.n]], { append: k === "routeto" }); }
          else if (k === "dzso") dzsoGo({ at: [p.lat, p.lon], name: p.n });
          else act(k, L.latLng(p.lat, p.lon));
        });
        if (PX && p.ph) PX.thumbs(d.querySelector(".atk-pph"), p.id);
        return d;
      }, { maxWidth: 280 });
      m.addTo(ptLayer);
    });
  }
  D.addEventListener("osap:turn", ptDraw);
  function ptAdd(ll, name) {
    var a = ptsAll(), c = cc(), n = 1;
    a.forEach(function (p) { var m = /^P(\d+)$/.exec(p.n || ""); if (p.cc === c && m) n = Math.max(n, +m[1] + 1); });
    name = String(name || "").trim().slice(0, 80) || "P" + n;
    a.push({ id: "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), cc: c, lat: +ll.lat.toFixed(6), lon: +L.Util.wrapNum(ll.lng, [-180, 180], true).toFixed(6), n: name, t: Date.now() });
    var pt = a[a.length - 1];
    if (!ptsSave(a)) { toast(SAVE_FAIL); return null; }
    ptDraw(); omPaint(); toast("Dropped " + name);
    if (W.OSAP_POINTS) W.OSAP_POINTS.edit(pt.id);
    return pt;
  }
  /* removing a point also removes its photos from this device */
  function ptDel(id) { ptsSave(ptsAll().filter(function (x) { return x.id !== id; })); ptDraw(); omPaint(); if (W.OSAP_POINTS) W.OSAP_POINTS.forget(id); }

  /* the landing zone finder lives in assets/osap-lz.js, fetched the first time Find LZ (long-press) or Area > Landing zones is used */
  var lzWait = null;
  function lzLoad(fn) {
    if (W.OSAP_LZ) { fn(W.OSAP_LZ); return; }
    if (lzWait) { lzWait.push(fn); return; } lzWait = [fn];
    var sc = D.createElement("script"); sc.src = "assets/osap-lz.js";
    sc.onload = function () { var f = lzWait; lzWait = null; if (W.OSAP_LZ) f.forEach(function (g) { g(W.OSAP_LZ); }); };
    sc.onerror = function () { lzWait = null; sc.remove(); toast("The landing zone finder could not load. Check the connection."); };
    D.head.appendChild(sc);
  }
  /* the evacuation planner lives in assets/osap-epe.js, fetched the first time Evac (toolbar, long-press or the Route tab) is used.
     opts: { at: [lat, lon], how } sets the origin */
  var epeWait = null;
  function epeGo(opts) {
    if (W.OSAP_TIER && W.OSAP_TIER.tool && !W.OSAP_TIER.tool("evac")) return;
    function go(E) { E.open(opts || {}); setTimeout(paintTools, 60); }
    if (W.OSAP_EPE) { go(W.OSAP_EPE); return; }
    if (epeWait) { epeWait.push(go); return; } epeWait = [go];
    var sc = D.createElement("script"); sc.src = "assets/osap-epe.js";
    sc.onload = function () { var f = epeWait; epeWait = null; if (W.OSAP_EPE) f.forEach(function (g) { g(W.OSAP_EPE); }); };
    sc.onerror = function () { epeWait = null; sc.remove(); toast("The evacuation planner could not load. Check the connection."); };
    D.head.appendChild(sc);
  }
  W.OSAP_EPE_GO = epeGo;
  /* Evac was open when this tab reloaded (device sync brings changes in with a reload, an update reloads, a phone drops a tab in
     the background): open it again once the map is up, with the plan that was open (assets/osap-epe.js keeps it as current) */
  try {
    if (sessionStorage.getItem("osap-epe-open") === "1") (function wait(n) {
      if (W.__asapMap && W.L) epeGo({}); else if (n < 300) setTimeout(function () { wait(n + 1); }, 100);
    })(0);
  } catch (e) { /* private mode: nothing remembered */ }
  /* the flight planner (airborne operations) lives in assets/osap-flight.js, fetched the first time "Plan a flight" (Route tab)
     is used. opts: { at: [lat, lon], name, cc, role } adds that point */
  /* both offer the aircraft catalogue (assets/osap-aircraft.js), fetched first so a saved plan's type is known when it loads */
  function acReady() { return W.OSAP_DZ && W.OSAP_DZ.aircraftReady ? W.OSAP_DZ.aircraftReady() : Promise.resolve(); }
  var flWait = null;
  function flightGo(opts) {
    if (!may("flight")) return;
    function go(F) { F.open(opts || {}); }
    if (W.OSAP_FLIGHT) { go(W.OSAP_FLIGHT); return; }
    if (flWait) { flWait.push(go); return; } flWait = [go];
    var sc = D.createElement("script"); sc.src = "assets/osap-flight.js";
    sc.onload = function () { var f = flWait; flWait = null; if (W.OSAP_FLIGHT) f.forEach(function (g) { g(W.OSAP_FLIGHT); }); };
    sc.onerror = function () { flWait = null; sc.remove(); toast("The flight planner could not load. Check the connection."); };
    acReady().then(function () { D.head.appendChild(sc); });
  }
  W.OSAP_FLIGHT_GO = flightGo;
  /* the DZSO sheet lives in assets/osap-dzso.js, fetched the first time Plans > DZSO sheet here, a point's DZSO sheet button or
     Area > Drop zone (DZSO) is used. opts: { at: [lat, lon], name, id } */
  var dzWait = null;
  function dzsoGo(opts) {
    if (!may("dzso")) return;
    function go(Z) { Z.open(opts || {}); }
    if (W.OSAP_DZSO && W.OSAP_DZSO.open) { go(W.OSAP_DZSO); return; }
    if (dzWait) { dzWait.push(go); return; } dzWait = [go];
    var sc = D.createElement("script"); sc.src = "assets/osap-dzso.js";
    sc.onload = function () { var f = dzWait; dzWait = null; if (W.OSAP_DZSO && W.OSAP_DZSO.open) f.forEach(function (g) { g(W.OSAP_DZSO); }); };
    sc.onerror = function () { dzWait = null; sc.remove(); toast("The DZSO sheet could not load. Check the connection."); };
    acReady().then(function () { D.head.appendChild(sc); });
  }
  W.OSAP_DZSO_GO = dzsoGo;
  /* the site survey (DZ, HLZ, airfield worksheet) lives in assets/osap-survey.js, fetched the first time Plans > Site survey here,
     the Area menu, the DZSO sheet, the HLZ finder or My places opens it. opts: { kind, at, id, dz, dzId, name, size, finder } */
  var svWait = null;
  function surveyGo(opts) {
    if (!may("survey")) return;
    function go(Z) { Z.open(opts || {}); }
    if (W.OSAP_SURVEY && W.OSAP_SURVEY.open) { go(W.OSAP_SURVEY); return; }
    if (svWait) { svWait.push(go); return; } svWait = [go];
    var sc = D.createElement("script"); sc.src = "assets/osap-survey.js";
    sc.onload = function () { var f = svWait; svWait = null; if (W.OSAP_SURVEY && W.OSAP_SURVEY.open) f.forEach(function (g) { g(W.OSAP_SURVEY); }); };
    sc.onerror = function () { svWait = null; sc.remove(); toast("The site survey could not load. Check the connection."); };
    D.head.appendChild(sc);
  }
  W.OSAP_SURVEY_GO = surveyGo;
  /* the dive plan and dive medical plan (US Navy Diving Manual Rev 7 tables) live in assets/osap-dive.js, fetched the first time
     Plans > Dive plan, long-press > Plans > Dive plan here or the Area menu opens it. opts: { at, name, id } */
  var dvWait = null;
  function diveGo(opts) {
    if (!may("dive")) return;
    function go(Z) { Z.open(opts || {}); }
    if (W.OSAP_DIVE && W.OSAP_DIVE.open) { go(W.OSAP_DIVE); return; }
    if (dvWait) { dvWait.push(go); return; } dvWait = [go];
    var sc = D.createElement("script"); sc.src = "assets/osap-dive.js";
    sc.onload = function () { var f = dvWait; dvWait = null; if (W.OSAP_DIVE && W.OSAP_DIVE.open) f.forEach(function (g) { g(W.OSAP_DIVE); }); };
    sc.onerror = function () { dvWait = null; sc.remove(); toast("The dive plan could not load. Check the connection."); };
    D.head.appendChild(sc);
  }
  W.OSAP_DIVE_GO = diveGo;
  (W.OSAP_AREA_TOOLS = W.OSAP_AREA_TOOLS || []).push({ id: "dive", label: "Dive plan (Navy dive tables)", point: true, run: function () { diveGo({}); } });
  (W.OSAP_AREA_TOOLS = W.OSAP_AREA_TOOLS || []).push({ id: "survey", label: "Site survey (DZ, HLZ, airfield)", point: true, run: function () { surveyGo({}); } });
  (W.OSAP_AREA_TOOLS = W.OSAP_AREA_TOOLS || []).push({ id: "dzso", label: "Drop zone (DZSO)", point: true, run: function () { dzsoGo({}); } });
  (W.OSAP_AREA_TOOLS = W.OSAP_AREA_TOOLS || []).push({ id: "lz", label: "Landing zones", run: function () { if (may("lz")) lzLoad(function (Z) { Z.area(); }); } });

  /* ---------- the radial menu ---------- */
  var RAD = [
    ["measure", "Measure", I.ruler], ["route", "Route", I.route], ["pin", "Point", I.pin],
    ["nai", "NAI/TAI", I.nai], ["watch", "Watch", I.eye], ["plans", "Plans", I.plans], ["lz", "Find LZ", I.heli], ["terrain", "Terrain", I.mtn],
    ["satba", "Satellite", I.ba, "Satellite before/after"], ["hist", "History", I.book, "Background on this place (Wikipedia)"],
    ["outmap", "Open in", I.out], ["copy", "Copy", I.copy]
  ];
  /* "Open in": the same spot and zoom in Google, Yandex, Bing and other map services (assets/osap-mapkeys.js, which loads after this file) */
  function outItems() { return W.OSAP_MAPKEYS ? [[null, "Open this spot in"]].concat(W.OSAP_MAPKEYS.items, [null, [null, "New tab. That site sees the spot."]]) : []; }
  function outOpen(r, ll) {
    if (!W.OSAP_MAPKEYS) { toast("Other maps are still loading. Try again in a moment."); return; }
    popFill(outItems()); popAt(r, "outmap", ll);
  }
  /* "Plans" opens a short list: Med plan from here and Hospital assessment here (once assets/osap-medplan.js has loaded; it
     loads after this file) and Evacuate from here (layout owner 2026-10-04: one ring entry for both, to keep the ring short) */
  /* one more button, Clear, only while a map tool has something on the map */
  function radNow() { return clrDrawn().length ? RAD.concat([["clear", "Clear", I.x]]) : RAD; }
  function plansOpen(r, ll) {
    var items = (W.OSAP_MEDPLAN ? [["medplan", "Med plan from here"]] : []).concat(W.OSAP_MEDPLAN && W.OSAP_MEDPLAN.hospital ? [["hosp", "Hospital assessment here"]] : [], [["evac", "Evacuate from here"], ["dzso", "DZSO sheet here"], ["survey", "Site survey here"], ["dive", "Dive plan here"], ["dwbox", "Callout box here"], ["dwrings", "Range rings here"]].filter(function (x) { return !menuHid(x[0]); }), W.OSAP_WX && W.OSAP_WX.briefAt ? [["wxbrief", "Weather brief here"]] : []);
    pop.innerHTML = items.map(function (it) { return '<button type="button" role="menuitem" data-pk="' + it[0] + '">' + esc(it[1]) + "</button>"; }).join("");
    popAt(r, "plans", ll);
  }
  /* the filled drop-down under the ring button that was pressed, for the spot ll */
  function popAt(r, what, ll) {
    pop.hidden = false; pop._for = what; pop._ll = ll;
    /* under the button, kept inside the map */
    var mr = mapEl.getBoundingClientRect();
    pop.style.right = "auto";
    pop.style.left = Math.max(4, Math.min(r.left - mr.left, mr.width - pop.offsetWidth - 4)) + "px";
    pop.style.top = Math.max(4, Math.min(r.bottom - mr.top + 4, mr.height - pop.offsetHeight - 34)) + "px";
    var f = pop.querySelector("[data-pk]"); if (f) f.focus({ preventScroll: true });
  }
  var RADII = [0.5, 1, 5, 10];
  function radius() { var r = +lsGet(K_R); return RADII.indexOf(r) >= 0 ? r : 1; }
  var ring = D.createElement("div"); ring.id = "atk-ring"; ring.className = "leaflet-control"; ring.hidden = true; ring.setAttribute("role", "menu"); ring.setAttribute("aria-label", "Actions at this point");
  L.DomEvent.disableClickPropagation(ring); L.DomEvent.disableScrollPropagation(ring);
  var ringLL = null, ringMark = null;
  function circle(ll, km) {
    var g = G(), P = [];
    for (var i = 0; i < 32; i++) { var d = g ? g.dest([ll.lat, ll.lng], i * 360 / 32, km * 1000) : [ll.lat + km / 111 * Math.cos(i / 32 * 2 * Math.PI), ll.lng + km / 111 / Math.cos(ll.lat * Math.PI / 180) * Math.sin(i / 32 * 2 * Math.PI)]; P.push([+d[0].toFixed(6), +d[1].toFixed(6)]); }
    return P;
  }
  function ringOpen(ll) {
    ringLL = ll; var p = map.latLngToContainerPoint(ll), sz = mapEl.getBoundingClientRect(), R = Math.max(118, Math.round(radNow().length * 9.4) + 26);
    var x = Math.max(R, Math.min(sz.width - R, p.x)), y = Math.max(R - 10, Math.min(sz.height - R - 30, p.y));
    var RN = radNow(), n = RN.length, r = Math.max(sz.width < 380 ? 70 : 76, Math.round(n * 9.4));  /* wider as actions are added, so the buttons do not touch */
    ring.innerHTML = RN.map(function (a, i) {
      var t = -Math.PI / 2 + i * 2 * Math.PI / n, bx = Math.round(Math.cos(t) * r), by = Math.round(Math.sin(t) * r);
      return '<button type="button" role="menuitem" data-rk="' + a[0] + '"' + (a[3] ? ' title="' + esc(a[3]) + '" aria-label="' + esc(a[3]) + '"' : "") + ' style="transform:translate(' + bx + "px," + by + 'px)">' + a[2] + "<span>" + esc(a[1]) + "</span></button>";
    }).join("") +
      '<div class="atk-rc" title="Grid of this point"><span>' + esc(fmtPt(ll.lat, ll.lng, "mgrs")) + "</span></div>" +
      '<div class="atk-rr" role="group" aria-label="Area radius for NAI/TAI and Watch"><span>Radius</span>' + RADII.map(function (k) {
        return '<button type="button" data-rr="' + k + '"' + (k === radius() ? ' aria-pressed="true"' : "") + ">" + k + "</button>"; }).join("") + "<span>km</span></div>" +
      '<button type="button" class="atk-rx" data-rk="close" aria-label="Close">' + I.x + "</button>";
    /* the grid and the radius sit just under the lowest button, however wide the ring is */
    ring.querySelector(".atk-rc").style.top = r + 28 + "px"; ring.querySelector(".atk-rr").style.top = r + 56 + "px";
    ring.style.left = x + "px"; ring.style.top = y + "px"; ring.hidden = false;
    if (!ringMark) ringMark = L.circleMarker(ll, { pane: "atakpane", radius: 5, color: "#fff", weight: 2, fillColor: "#0b7285", fillOpacity: 1, interactive: false });
    ringMark.setLatLng(ll).addTo(map);
    if (navigator.vibrate) try { navigator.vibrate(12); } catch (e) {}
    var f = ring.querySelector("[data-rk]"); if (f) f.focus({ preventScroll: true });
  }
  function ringClose() { ring.hidden = true; ringLL = null; if (ringMark) map.removeLayer(ringMark); }
  /* the ring's actions that are paid tools: each asks the plan first (OSAP_TIER.tool), as their toolbar buttons do */
  var RING_NEED = { route: "route", pin: "point", nai: "area", watch: "watch", medplan: "medplan", evac: "evac", lz: "lz", satba: "area" };
  function act(k, ll) {
    if (RING_NEED[k] && W.OSAP_TIER && W.OSAP_TIER.tool && !W.OSAP_TIER.tool(RING_NEED[k])) return;
    var P = [ll.lat, L.Util.wrapNum(ll.lng, [-180, 180], true)];
    if (k === "measure") { if (W.OSAP_MEASURE) { W.OSAP_MEASURE.on(true); W.OSAP_MEASURE.set([P], false); toast("Measuring from here: tap the next point"); setTimeout(paintTools, 30); } }
    else if (k === "route") { if (W.OSAP_ROUTE_SEED) W.OSAP_ROUTE_SEED([P]); }
    else if (k === "pin") ptAdd(ll);
    /* Draw (assets/osap-draw.js): range rings centered on the long-pressed spot, sized to the view, opened to set the distances */
    else if (k === "dwrings") { if (W.OSAP_DRAW) { var dw = W.OSAP_DRAW.add("rings", [P]); if (dw) W.OSAP_DRAW.open(dw); } }
    /* a callout box pointing at the spot, open for typing */
    else if (k === "dwbox") { if (W.OSAP_DRAW && W.OSAP_DRAW.callout) W.OSAP_DRAW.callout(P); }
    else if (k === "lz") lzLoad(function (Z) { Z.at(P); });
    /* Terrain analysis (assets/osap-terrain.js): a short list at the point, Viewshed from here, Elevation here, and tools other modules add */
    else if (k === "terrain") { if (W.OSAP_TERRAIN_ANALYSIS) W.OSAP_TERRAIN_ANALYSIS.menu(P); else toast("Terrain analysis is still loading. Try again in a moment."); }
    /* Satellite before/after (assets/osap-sat.js, which loads after this file) for a box about 8 km across round this point */
    else if (k === "satba") { if (!W.OSAP_SAT) toast("Satellite pictures are still loading. Try again in a moment."); else if (!W.OSAP_SAT.openPoint(P[0], P[1])) toast("No Sentinel-2 pictures this close to the pole."); }
    /* background on the spot (assets/osap-placehist.js): the Wikipedia articles near it and the sources they cite */
    else if (k === "hist") { if (W.OSAP_PLACEHIST) W.OSAP_PLACEHIST.open(P[0], P[1]); else toast("Background is still loading. Try again in a moment."); }
    else if (k === "copy") copy(fmtPt(P[0], P[1]));
    else if (k === "clear") clrAll();
    /* the medical plan from this point as the point of injury; no drawn area needed */
    else if (k === "medplan") { if (W.OSAP_MEDPLAN) W.OSAP_MEDPLAN.open({ at: P }); }
    /* one hospital's standalone assessment: the hospital here, else the hospitals round this point to pick from */
    else if (k === "hosp") { if (W.OSAP_MEDPLAN && W.OSAP_MEDPLAN.hospital) W.OSAP_MEDPLAN.hospital({ at: P, from: P, pick: true }); }
    /* Evacuate from here: this point is the origin */
    else if (k === "evac") epeGo({ at: P, how: "Long-press on the map" });
    /* DZSO sheet: this point is the drop zone's point of impact */
    else if (k === "dzso") dzsoGo({ at: P });
    /* site survey (DZ, HLZ or airfield worksheet) centred on this point */
    else if (k === "survey") surveyGo({ at: P });
    /* dive plan and dive medical plan for a dive site at this point */
    else if (k === "dive") diveGo({ at: P });
    /* one-page weather brief for this point and 25 km around it (assets/osap-weather.js) */
    else if (k === "wxbrief") { if (W.OSAP_WX && W.OSAP_WX.briefAt) W.OSAP_WX.briefAt({ lat: P[0], lon: P[1] }); else toast("Weather is still loading. Try again in a moment."); }
    else if (k === "nai" || k === "watch") {
      var A = W.TSAP && W.TSAP.areaApi; if (!A || !A.setArea) return;
      A.setArea(circle(ll, radius())); setTimeout(paintTools, 30);
      if (k === "nai") (function tryIt(n) {
        /* osap-aoi.js adds "Save as NAI/TAI" beside Draw area once the area is drawn */
        if (press("[data-aoi-save]")) return;
        if (n > 0) setTimeout(function () { tryIt(n - 1); }, 60); else toast("Saved areas are not available here");
      })(15);
      else if (W.OSAP_WATCH) setTimeout(function () { W.OSAP_WATCH.open("new"); var r = q('[name="w-area"][value="drawn"]'); if (r && !r.disabled) { r.checked = true; r.dispatchEvent(new Event("change", { bubbles: true })); } }, 60);
    }
  }
  ring.addEventListener("click", function (e) {
    var rr = e.target.closest("[data-rr]");
    if (rr) { lsSet(K_R, rr.getAttribute("data-rr")); Array.prototype.forEach.call(ring.querySelectorAll("[data-rr]"), function (b) { b.setAttribute("aria-pressed", String(b === rr)); }); return; }
    if (e.target.closest(".atk-rc")) { var l0 = ringLL; ringClose(); act("copy", l0); return; }
    var b = e.target.closest("[data-rk]"); if (!b) return;
    var k = b.getAttribute("data-rk"), ll = ringLL, br = b.getBoundingClientRect(); ringClose();
    if (k === "plans" && ll) plansOpen(br, ll);
    else if (k === "outmap" && ll) outOpen(br, ll);
    else if (k !== "close" && ll) act(k, ll);
  });
  D.addEventListener("keydown", function (e) { if (e.key === "Escape") { if (!ring.hidden) ringClose(); popClose(); } });
  D.addEventListener("pointerdown", function (e) { if (!ring.hidden && !ring.contains(e.target)) ringClose(); }, true);
  map.on("zoomstart", function () { if (!ring.hidden) ringClose(); });

  /* long-press: our own timer for touch (iOS Safari sends no contextmenu), right-click for a mouse */
  function busy() { return !root.classList.contains("atak") || !!(areaEl && areaEl.querySelector(".areahint")) || mapEl.classList.contains("measuring"); }
  var lp = null, swallow = false;
  mapEl.addEventListener("pointerdown", function (e) {
    if (e.pointerType === "mouse" || !e.isPrimary) { if (lp) { clearTimeout(lp.t); lp = null; } return; }
    if (e.target.closest(".leaflet-control, .leaflet-popup, .cobox, #atk-ring, #atk-bar, #atk-tools, #atk-om, #atk-pop")) return;
    if (busy()) return;
    var x = e.clientX, y = e.clientY;
    lp = { x: x, y: y, t: setTimeout(function () {
      lp = null; var r = mapEl.getBoundingClientRect();
      swallow = true; setTimeout(function () { swallow = false; }, 700);
      ringOpen(map.containerPointToLatLng([x - r.left, y - r.top]));
    }, 550) };
  }, true);
  function lpCancel(e) { if (lp && (!e || e.type !== "pointermove" || Math.abs(e.clientX - lp.x) + Math.abs(e.clientY - lp.y) > 10)) { clearTimeout(lp.t); lp = null; } }
  ["pointermove", "pointerup", "pointercancel"].forEach(function (k) { mapEl.addEventListener(k, lpCancel, true); });
  map.on("movestart zoomstart", function () { lpCancel(); });
  /* the tap that ends a long-press must not also select a report under the finger */
  mapEl.addEventListener("click", function (e) { if (swallow && e.isTrusted && !e.target.closest("#atk-ring, #pt-ed")) { swallow = false; e.stopPropagation(); e.preventDefault(); } }, true);
  mapEl.addEventListener("contextmenu", function (e) {
    if (!root.classList.contains("atak")) return;
    if (e.target.closest(".leaflet-control, .cobox, #atk-ring, #atk-bar, #atk-tools")) return;
    e.preventDefault();
    if (e.pointerType === "touch" || busy() || swallow) return;
    var r = mapEl.getBoundingClientRect(); ringOpen(map.containerPointToLatLng([e.clientX - r.left, e.clientY - r.top]));
  });


  /* ---------- Clear tool results: one way to take off everything the long-press tools drew ----------
     A user asked (2026-12-07): "Is there a way to clear the map once I use the right-click overlay options?" Each tool only
     cleared from inside its own panel, and a viewshed stayed on the map once its panel was closed. This takes off the
     unsaved results of every map tool at once: terrain (viewshed, line of sight, slope, corridor), radar coverage and radar
     spots, landing zones, the med plan, Evacuate from here, the DZSO, site survey and dive sheets, Measure, and the drawn
     area. The base map, data sets, weather and other layers, and everything the analyst saved (points, drawings, saved
     NAI/TAI, saved viewsheds and sheets) stay. Another tool joins by pushing { id, label, drawn(), clear() } onto
     window.OSAP_MAP_CLEAR. */
  function fnOk(o, k) { return !!o && typeof o[k] === "function"; }
  function sheet(name, label) {
    return { id: name, label: label, drawn: function () { var m = W["OSAP_" + name.toUpperCase()]; return fnOk(m, "isOpen") && m.isOpen(); },
      clear: function () { var m = W["OSAP_" + name.toUpperCase()]; if (fnOk(m, "close")) m.close(); } };
  }
  var CLR = [
    { id: "terrain", label: "Terrain", drawn: function () { var T = W.OSAP_TERRAIN_ANALYSIS, s = fnOk(T, "state") && fnOk(T, "clear") && T.state(); return !!s && (s.marks + (s.corMarks || 0) > 0 || !!s.busy); },
      clear: function () { W.OSAP_TERRAIN_ANALYSIS.clear(); } },
    { id: "radarcov", label: "Radar coverage", drawn: function () { var R = W.OSAP_RADARCOV; return fnOk(R, "onMap") && !!R.onMap(); }, clear: function () { W.OSAP_RADARCOV.close(); } },
    { id: "radarsite", label: "Radar spots", drawn: function () { var R = W.OSAP_RADARSITE, s = fnOk(R, "state") && R.state(); return !!s && (!!s.result || s.img || !!s.busy); }, clear: function () { W.OSAP_RADARSITE.clear(); } },
    { id: "lz", label: "Landing zones", drawn: function () { var Z = W.OSAP_LZ; return fnOk(Z, "isOpen") && (Z.isOpen() || (fnOk(Z, "state") && !!Z.state().res)); }, clear: function () { W.OSAP_LZ.close(); } },
    { id: "medplan", label: "Med plan", drawn: function () { var M = W.OSAP_MEDPLAN; return fnOk(M, "drawn") && M.drawn(); }, clear: function () { W.OSAP_MEDPLAN.close(); } },
    { id: "epe", label: "Evacuation plan", drawn: function () { var E = W.OSAP_EPE; return fnOk(E, "state") && E.state().drawn > 0; }, clear: function () { W.OSAP_EPE.close(); } },
    sheet("dzso", "DZSO sheet"), sheet("survey", "Site survey"), sheet("dive", "Dive plan"),
    { id: "measure", label: "Measure", drawn: function () { var M = W.OSAP_MEASURE; return fnOk(M, "state") && M.state().on && M.state().pts.length > 0; },
      clear: function () { W.OSAP_MEASURE.set([], false); W.OSAP_MEASURE.on(false); } },
    { id: "area", label: "Drawn area", drawn: function () { var A = W.TSAP && W.TSAP.areaApi; return !!A && fnOk(A, "area") && fnOk(A, "setArea") && !!A.area(); },
      clear: function () { W.TSAP.areaApi.setArea(null); } }
  ];
  function clrList() { return CLR.concat((W.OSAP_MAP_CLEAR || []).filter(function (t) { return t && t.id && fnOk(t, "drawn") && fnOk(t, "clear"); })); }
  function clrDrawn() { return clrList().filter(function (t) { try { return !!t.drawn(); } catch (e) { return false; } }); }
  function clrAll() {
    var done = [];
    clrDrawn().forEach(function (t) { try { t.clear(); done.push(t.label); } catch (e) { /* one tool failing must not stop the rest */ } });
    map.closePopup(); setTimeout(paintTools, 30); clrPaint();
    toast(done.length ? "Cleared " + done.join(", ") + ". Saved points and drawings stay (My places)." : "Nothing from the map tools to clear.", true);
    return done;
  }
  var clrBtn = D.createElement("button"); clrBtn.type = "button"; clrBtn.id = "atk-clr"; clrBtn.className = "leaflet-control"; clrBtn.hidden = true;
  clrBtn.innerHTML = I.x + "<span>Clear tool results</span>";
  clrBtn.title = "Take off what the map tools drew (viewshed, coverage, med plan, landing zones, sheets). Base map, data sets and saved points and drawings stay.";
  L.DomEvent.disableClickPropagation(clrBtn);
  clrBtn.addEventListener("click", function () { clrAll(); });
  var clrT = 0;
  function clrPaint() { clrT = 0; var n = clrDrawn().length; clrBtn.hidden = !n; clrBtn.setAttribute("aria-label", "Clear tool results (" + n + ")"); }
  function clrSoon() { if (!clrT) clrT = setTimeout(clrPaint, 250); }
  map.on("layeradd layerremove", clrSoon);
  /* sheets and panels open and close without a map layer changing at that moment */
  D.addEventListener("click", function () { setTimeout(clrSoon, 120); });
  D.addEventListener("keyup", function (e) { if (e.key === "Escape") setTimeout(clrSoon, 120); });

  /* ---------- Overlay Manager ---------- */
  var om = D.createElement("aside"); om.id = "atk-om"; om.className = "leaflet-control"; om.hidden = true; om.setAttribute("aria-label", "Overlay Manager");
  om.innerHTML = '<div class="atk-omh"><h2>Overlays</h2><button type="button" class="atk-ic" data-om="x" aria-label="Close">' + I.x + "</button></div>" +
    '<div class="atk-omb"><section class="atk-s-ds"><h3>Data sets</h3><div id="atk-ds"></div></section>' +
    '<section class="atk-s-ml"><div id="atk-ml"></div></section>' +
    '<section class="atk-s-ov"><h3>Your marks <span class="obs">(this browser only)</span></h3><div id="atk-marks"></div></section>' +
    '<section class="atk-s-ov"><h3>Controls</h3><label class="atk-sw"><input type="checkbox" id="atk-classic"> <span>Classic controls (the old buttons instead of this toolbar)</span></label></section></div>';
  L.DomEvent.disableClickPropagation(om); L.DomEvent.disableScrollPropagation(om);
  var mlHome = null, omMode = "datasets", rtBack = null;
  function omPaint() {
    if (om.hidden) return;
    /* data sets: once the page has its own on/off checklist (window.OSAP_DATASETS, #ml-ds inside the Layers panel that this
       sheet holds), that is the one list; until then the page's own tabs, pressed as before */
    var dsSec = om.querySelector("#atk-ds").parentNode; dsSec.hidden = !!(W.OSAP_DATASETS && q("#ml-ds"));
    if (dsSec.hidden && W.OSAP_DATASETS.refresh) W.OSAP_DATASETS.refresh();
    var ds = om.querySelector("#atk-ds"), btns = D.querySelectorAll("#view-seg button[data-view]");
    ds.innerHTML = Array.prototype.map.call(btns, function (b) {
      var v = b.getAttribute("data-view"), sel = b.getAttribute("aria-selected") === "true";
      return '<button type="button" class="atk-dsb' + (sel ? " on" : "") + (b.classList.contains("stub") ? " stub" : "") + '" data-ds="' + esc(v) + '" aria-pressed="' + sel + '">' + esc(b.textContent) + "</button>";
    }).join("") || '<p class="obs">No data sets on this tab.</p>';
    var mk = om.querySelector("#atk-marks"), P = ptsHere(), A = W.OSAP_AOI ? W.OSAP_AOI.list(cc()) : [];
    /* My places (assets/osap-places.js): every saved map object in folders, each folder and item with its own on/off box */
    mk.innerHTML = (W.OSAP_PLACES ? '<button type="button" class="atk-plc" data-mk-places="1" title="Folders for everything you saved to the map, each with an on/off box">My places: folders, show or hide</button>' : "") +
      (P.length || A.length ? "" : '<p class="obs">Use Point on the toolbar, or long-press the map, to add a point. Long-press to save an NAI/TAI.</p>') +
      P.map(function (p) { return '<div class="atk-mk"><button type="button" data-mk-go="' + esc(p.id) + '"><i class="atk-dot"></i>' + esc(p.n) + (p.ph ? " <span class=\"obs\">" + CAM + p.ph + "</span>" : "") + ' <code>' + esc(fmtPt(p.lat, p.lon, "mgrs")) + '</code></button>' + (W.OSAP_WX && W.OSAP_WX.briefAt ? '<button type="button" class="atk-ic" data-mk-wx="' + esc(p.id) + '" aria-label="Weather brief at ' + esc(p.n) + '" title="One-page weather brief here">' + I.cloud + "</button>" : "") + (W.OSAP_POINTS ? '<button type="button" class="atk-ic" data-mk-ed="' + esc(p.id) + '" aria-label="Edit ' + esc(p.n) + '" title="Name, note and photos">' + I.pen + "</button>" : "") + '<button type="button" class="atk-ic" data-mk-del="' + esc(p.id) + '" aria-label="Remove ' + esc(p.n) + '">' + I.x + "</button></div>"; }).join("") +
      A.map(function (a) { return '<div class="atk-mk"><button type="button" data-aoi-go="' + esc(a.id) + '"><span class="chip aoichip aoi-' + a.type.toLowerCase() + '">' + a.type + "</span> " + esc(a.name) + "</button></div>"; }).join("");
    om.querySelector("#atk-classic").checked = !on();
  }
  /* one sheet, three separate uses, each opened only by its own toolbar button (no tabs between them): "datasets" shows only the data set list;
     "overlays" shows the map layers, your marks and controls; "weather" shows only the weather layers */
  function omOpen(mode) {
    var was = om.hidden ? "" : omMode;
    omMode = mode === "overlays" || mode === "weather" ? mode : "datasets";
    var ttl = { datasets: "Data sets", overlays: "Map overlays", weather: "Weather" }[omMode];
    om.setAttribute("data-mode", omMode); om.setAttribute("aria-label", ttl);
    om.querySelector("h2").textContent = ttl;
    ["datasets", "overlays", "weather"].forEach(function (k) { var b = bar.querySelector('[data-atk="' + k + '"]'); if (b) b.setAttribute("aria-pressed", String(k === omMode)); });
    var ml = q("#ml-panel");
    if (ml && ml.parentNode !== om.querySelector("#atk-ml")) { mlHome = ml.parentNode; om.querySelector("#atk-ml").appendChild(ml); }
    if (ml) ml.hidden = false;
    om.hidden = false; root.classList.add("atk-omopen"); omPaint();
    if (was !== omMode) om.querySelector(".atk-omb").scrollTop = 0; /* the three share one sheet: each opens at its own top */
    var x = om.querySelector("[data-om=x]"); if (x) x.focus({ preventScroll: true });
  }
  function omClose() {
    om.hidden = true; root.classList.remove("atk-omopen");
    ["datasets", "overlays", "weather"].forEach(function (k) { var b = bar.querySelector('[data-atk="' + k + '"]'); if (b) b.setAttribute("aria-pressed", "false"); });
    var ml = q("#ml-panel"); if (ml && mlHome && ml.parentNode !== mlHome) { mlHome.appendChild(ml); ml.hidden = true; var b = mlHome.querySelector(".mlbtn"); if (b) b.setAttribute("aria-expanded", "false"); }
  }
  om.addEventListener("click", function (e) {
    var t = e.target, b;
    if (t.closest("[data-om=x]")) { omClose(); return; }
    if ((b = t.closest(".atk-dsb[data-ds]"))) { press('#view-seg button[data-view="' + b.getAttribute("data-ds") + '"]'); setTimeout(omPaint, 60); return; }
    if ((b = t.closest("[data-mk-del]"))) { ptDel(b.getAttribute("data-mk-del")); return; }
    if ((b = t.closest("[data-mk-wx]"))) { var pw = ptsAll().filter(function (x) { return x.id === b.getAttribute("data-mk-wx"); })[0]; if (pw && W.OSAP_WX) { omClose(); W.OSAP_WX.briefAt({ lat: pw.lat, lon: pw.lon, name: pw.n }); } return; }
    if ((b = t.closest("[data-mk-ed]"))) { if (phone()) omClose(); if (W.OSAP_POINTS) W.OSAP_POINTS.edit(b.getAttribute("data-mk-ed")); return; }
    if ((b = t.closest("[data-mk-places]"))) { omClose(); W.OSAP_PLACES.open(); return; }
    if ((b = t.closest("[data-mk-go]"))) { var p = ptsAll().filter(function (x) { return x.id === b.getAttribute("data-mk-go"); })[0]; if (p) { if (phone()) omClose(); map.setView([p.lat, p.lon], Math.max(map.getZoom(), 12)); } return; }
    if ((b = t.closest("[data-aoi-go]"))) { if (W.OSAP_AOI) { omClose(); W.OSAP_AOI.open(b.getAttribute("data-aoi-go")); } return; }
  });
  /* Open on a data set or view in the list: on a phone the sheet closes and the list comes up half way, so the choice shows */
  D.addEventListener("osap:dsopen", function () {
    if (!phone() || om.hidden) return;
    omClose(); if (W.ASAP_PHONE && W.ASAP_PHONE.setSheet) setTimeout(function () { W.ASAP_PHONE.setSheet("half"); }, 80);
  });
  om.addEventListener("change", function (e) { if (e.target.id === "atk-classic") { setMode(!e.target.checked); if (!e.target.checked) omPaint(); } });
  function phone() { return root.classList.contains("phone") || W.innerWidth <= 700; }
  function onView(v) { return root.getAttribute("data-view") === v && !root.getAttribute("data-cf"); }

  /* ---------- mode switch ---------- */
  function setMode(atak) {
    lsSet(K_UI, atak ? null : "classic");
    root.classList.toggle("atak", atak);
    if (!atak) { omClose(); ringClose(); popClose(); locked = false; toast("Classic controls. Turn the toolbar back on from Layers."); }
    paintTools(); paintStrip(); addClassicSwitch();
  }
  /* in classic mode, a way back: one line at the foot of the Layers panel */
  function addClassicSwitch() {
    var ex = q("#ml-extra"); if (!ex || q("#atk-back")) return;
    var d = D.createElement("label"); d.id = "atk-back"; d.className = "mlrow";
    d.innerHTML = '<input type="checkbox"> <span><b>Tactical toolbar</b><i>ATAK-style side toolbar, long-press menu and grid readout</i></span>';
    ex.parentNode.insertBefore(d, ex.nextSibling);
    d.querySelector("input").addEventListener("change", function (e) { if (e.target.checked) { setMode(true); } });
  }
  function syncBack() { var b = q("#atk-back input"); if (b && b.checked !== on()) b.checked = on(); var l = q("#atk-back"); if (l && l.hidden !== on()) l.hidden = on(); }

  /* ---------- styles ---------- */
  var st = D.createElement("style");
  st.textContent =
    /* the old controls stay in the page but out of sight; Draw area comes back while a shape is being drawn */
    "html.atak #map .leaflet-top.leaflet-right>.leaflet-control:not(#atk-tools):not(.meascard):not(.leaflet-control-attribution):not(:has(.areahint)),html.atak #map .fsctl,html.atak #map .measctl,html.atak #map .locctl{display:none!important}" +
    "html.atak #map .leaflet-top.leaflet-right>#area-ctl:has(.areahint){display:flex!important;position:absolute;right:52px;top:0;margin:8px 0 0!important;z-index:5}" +
    /* on a phone that corner is a zero-size scroll box, which clipped the drawing and editing panel out of sight */
    "html.atak #map .leaflet-top.leaflet-right:has(>#area-ctl .areahint){overflow:visible!important}" +
    /* the toolbar has its own Base map button, so Overlays does not repeat the list */
    "html.atak #ml-panel .mlbase{display:none}" +
    /* Data sets shows the list alone; Map overlays shows everything else in the Layers panel, plus your marks and controls */
    /* the sheet's header switches between the two, so on a phone (where the sheet covers the toolbar) neither needs closing first */
    "#atk-om h2{margin:0;font:700 17px system-ui,sans-serif}" +
    "#atk-om[data-mode=datasets] .atk-s-ov,#atk-om[data-mode=datasets] #ml-panel>:not(#ml-ds),#atk-om[data-mode=overlays] #ml-ds,#atk-om[data-mode=overlays] #ml-wx{display:none!important}" +
    /* Weather shows the weather section of the Layers panel alone */
    "#atk-om[data-mode=weather] .atk-s-ov,#atk-om[data-mode=weather] #ml-panel>:not(#ml-extra),#atk-om[data-mode=weather] #ml-extra>:not(#ml-wx),#atk-om[data-mode=weather] #ml-wx>.mlh:first-child{display:none!important}" +
    "html.atak #map #atk-tools,html.atak #map #atk-bar{display:flex}#atk-tools,#atk-bar,#atk-cross,#atk-ring[hidden],#atk-om[hidden],#atk-pop[hidden]{display:none}" +
    "html.phone.atak #map .leaflet-control-zoom{display:none}" +
    "html.atak #map .leaflet-bottom{bottom:30px}html.atak #map{-webkit-touch-callout:none}" +
    /* toolbar */
    "#atk-tools{position:absolute;right:0;top:0;z-index:1000;flex-direction:column;align-items:stretch;top:8px;right:8px;margin:0!important;background:rgba(20,24,28,.86);border-radius:10px;padding:3px;box-shadow:0 2px 10px rgba(0,0,0,.35);max-height:calc(100% - 46px);box-sizing:border-box;pointer-events:auto}" +
    "#atk-tools .atk-list{display:flex;flex-direction:column;gap:2px;overflow-y:auto;scrollbar-width:none}#atk-tools .atk-list::-webkit-scrollbar{display:none}" +
    "#atk-tools button{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;width:48px;min-height:40px;padding:4px 2px;border:0;border-radius:7px;background:none;color:#e9eef2;cursor:pointer;font:600 9.5px/1.1 system-ui,-apple-system,sans-serif;letter-spacing:.01em}" +
    /* a thin line above the first button of each group */
    "#atk-tools .atk-list>[data-atk=search],#atk-tools .atk-list>[data-atk=datasets],#atk-tools .atk-list>[data-atk=measure],#atk-tools .atk-list>[data-atk=mine]{margin-top:5px}#atk-tools .atk-list>[data-atk=medplan],#atk-tools .atk-list>[data-atk=evac],#atk-tools .atk-list>[data-atk=comms],#atk-tools .atk-list>[data-atk=layout],#atk-tools .atk-list>[data-atk=full],#atk-tools .atk-list>[data-ogrid],#atk-tools .atk-list>[data-o3d]{display:none!important}" +
    "#atk-tools .atk-list>[data-atk=search]::before,#atk-tools .atk-list>[data-atk=datasets]::before,#atk-tools .atk-list>[data-atk=measure]::before,#atk-tools .atk-list>[data-atk=mine]::before{content:'';position:absolute;left:8px;right:8px;top:-4px;border-top:1px solid rgba(255,255,255,.22)}" +
    "#atk-tools button:hover{background:rgba(255,255,255,.1)}#atk-tools button:focus-visible{outline:2px solid #4dabf7;outline-offset:-2px}" +
    "#atk-tools button[aria-pressed=true],#atk-tools button.on{background:#0b7285;color:#fff}#atk-tools button[hidden]{display:none}" +
    "#atk-tools .atk-fold{min-height:28px;color:#9fb3c1;border-bottom:1px solid rgba(255,255,255,.12);border-radius:7px 7px 0 0;margin-bottom:2px}" +
    "#atk-tools.folded{padding:2px}#atk-tools.folded .atk-list{display:none}#atk-tools.folded .atk-fold{border:0;min-height:40px;width:36px;border-radius:8px;margin:0}" +
    "#atk-tools .atk-n{position:absolute;top:2px;right:3px;min-width:16px;padding:0 4px;border-radius:8px;background:#e8590c;color:#fff;font:700 9.5px/16px system-ui,sans-serif}#atk-tools .atk-n.n2{background:#495057}" +
    "#atk-pop{position:absolute;z-index:1001;display:flex;flex-direction:column;min-width:170px;max-height:calc(100% - 42px);overflow-y:auto;padding:4px;background:#14181c;border-radius:9px;box-shadow:0 4px 14px rgba(0,0,0,.4)}" +
    "#atk-pop button{text-align:left;padding:10px 12px;border:0;border-radius:6px;background:none;color:#e9eef2;font:500 14px/1.2 system-ui,-apple-system,sans-serif;cursor:pointer}#atk-pop button:hover,#atk-pop button.on{background:#0b7285;color:#fff}#atk-pop hr{border:0;border-top:1px solid rgba(255,255,255,.14);margin:3px 4px}" +
    "#atk-pop .atk-ph{padding:8px 12px 2px;color:#9fb0bd;font:600 11px/1.2 system-ui,-apple-system,sans-serif;text-transform:uppercase;letter-spacing:.05em}" +
    /* readout strip */
    "#atk-bar{position:absolute;left:0;right:0;bottom:0;z-index:1000;margin:0!important;height:30px;align-items:center;gap:2px;padding:0 4px 0 6px;background:rgba(20,24,28,.86);color:#e9eef2;font:12px/1 'IBM Plex Mono',ui-monospace,monospace;box-sizing:border-box;white-space:nowrap;overflow:hidden}" +
    "#atk-bar button{border:0;background:none;color:inherit;font:inherit;cursor:pointer;height:30px;padding:0 6px;border-radius:5px}#atk-bar button:hover{background:rgba(255,255,255,.1)}" +
    "#atk-bar .atk-pos{flex:0 1 auto;overflow:hidden;text-overflow:ellipsis;text-align:left}#atk-bar .atk-k{font:700 10px system-ui,sans-serif;text-transform:uppercase;letter-spacing:.06em;color:#8fd3e0;margin-right:2px}" +
    "#atk-bar .atk-tm{flex:0 0 auto;padding:0 8px 0 4px;border-left:1px solid rgba(255,255,255,.18)}#atk-bar .atk-tm[hidden]{display:none}#atk-bar .atk-lt{font-weight:700;color:#ffd43b;margin-right:6px}#atk-bar .atk-off{font-size:.86em;opacity:.8;margin-right:6px}#atk-bar .atk-off[hidden]{display:none}" +
    "#atk-bar .atk-me{flex:0 1 auto;overflow:hidden;text-overflow:ellipsis;margin-left:auto;padding-left:8px;border-left:1px solid rgba(255,255,255,.18)}#atk-bar .atk-me .atk-k{color:#74c0fc}" +
    "#atk-bar .atk-ic{display:flex;flex:0 0 auto;align-items:center;justify-content:center;width:34px;padding:0}#atk-bar .atk-ic svg{width:17px;height:17px}#atk-bar .atk-lock{margin-left:auto}#atk-bar .atk-me:not([hidden])+.atk-lock{margin-left:0}" +
    "#atk-bar .atk-lock.on{background:#1a73e8;color:#fff}" +
    "html.atak #atk-cross{display:block;position:absolute;left:50%;top:50%;width:22px;height:22px;margin:-11px 0 0 -11px;z-index:640;pointer-events:none;opacity:0;transition:opacity .25s}#atk-cross.show{opacity:.85}" +
    "#atk-cross::before,#atk-cross::after{content:'';position:absolute;background:#0b7285;box-shadow:0 0 0 1px rgba(255,255,255,.8)}#atk-cross::before{left:10px;top:0;width:2px;height:22px}#atk-cross::after{top:10px;left:0;height:2px;width:22px}" +
    /* Clear tool results: a pill in the bottom-left corner above Legend (in thumb reach on a phone, and clear of the notes along
       the top of the map), only while a map tool has drawn something */
    "#atk-clr{display:flex;align-items:center;gap:6px;min-height:36px;padding:0 14px 0 10px;border:1px solid rgba(255,255,255,.28);border-radius:18px;background:rgba(20,24,28,.9);color:#fff;font:600 13px/1 system-ui,-apple-system,sans-serif;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.35);white-space:nowrap}" +
    "#atk-clr[hidden]{display:none}@media (pointer:coarse){#atk-clr{min-height:44px;padding:0 16px 0 12px}}#atk-clr svg{width:16px;height:16px}#atk-clr:hover{background:#c92a2a}#atk-clr:focus-visible{outline:2px solid #4dabf7;outline-offset:2px}" +
    "#atk-ring [data-rk=clear]{background:rgba(201,42,42,.94)}#atk-ring [data-rk=clear]:hover,#atk-ring [data-rk=clear]:focus-visible{background:#e03131}" +
    "#atk-toast{position:absolute;left:50%;top:10px;transform:translateX(-50%);z-index:1002;max-width:calc(100% - 24px);padding:7px 12px;border-radius:6px;background:rgba(20,24,28,.92);color:#fff;font:13px/1.3 system-ui,-apple-system,sans-serif;opacity:0;pointer-events:none;transition:opacity .2s;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#atk-toast.show{opacity:1}#atk-toast.wrap{white-space:normal;width:max-content;text-align:center}" +
    /* radial menu */
    "#atk-ring{position:absolute;z-index:1003;width:0;height:0;margin:0!important}#atk-pop,#atk-om{margin:0!important}" +
    "#atk-ring [data-rk]{position:absolute;left:-26px;top:-26px;width:52px;height:52px;border-radius:50%;border:0;background:rgba(20,24,28,.92);color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.4);font:600 9px/1 system-ui,-apple-system,sans-serif;animation:atkpop .14s ease-out both}" +
    "#atk-ring [data-rk]:hover,#atk-ring [data-rk]:focus-visible{background:#0b7285;outline:none}#atk-ring [data-rk] svg{width:19px;height:19px}#atk-ring [data-rk] span{max-width:48px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
    "#atk-ring .atk-rx{width:30px;height:30px;left:-15px;top:-15px;background:rgba(255,255,255,.95);color:#222;animation:none}#atk-ring .atk-rx svg{width:15px;height:15px}#atk-ring .atk-rx:hover{background:#fff;color:#c92a2a}" +
    "#atk-ring .atk-rc{position:absolute;left:50%;top:112px;transform:translateX(-50%);white-space:nowrap;cursor:pointer;padding:4px 8px;border-radius:5px;background:rgba(20,24,28,.92);color:#8fd3e0;font:600 12px/1.2 'IBM Plex Mono',monospace;box-shadow:0 2px 8px rgba(0,0,0,.35)}" +
    "#atk-ring .atk-rr{position:absolute;left:50%;top:140px;transform:translateX(-50%);display:flex;align-items:center;gap:3px;padding:3px 6px;border-radius:6px;background:rgba(20,24,28,.92);color:#cfd8dc;font:11px system-ui,sans-serif;white-space:nowrap}" +
    "#atk-ring .atk-rr button{min-width:30px;height:26px;border:1px solid rgba(255,255,255,.25);border-radius:4px;background:none;color:#fff;font:600 11.5px system-ui,sans-serif;cursor:pointer}#atk-ring .atk-rr button[aria-pressed=true]{background:#0b7285;border-color:#0b7285}" +
    "@keyframes atkpop{from{opacity:0;scale:.4}to{opacity:1;scale:1}}@media (prefers-reduced-motion:reduce){#atk-ring [data-rk]{animation:none}}" +
    /* dropped points */
    ".atk-pt .atk-az{position:absolute;width:60px;height:60px;pointer-events:none}.atk-pt .atk-az svg{display:block;transform-origin:30px 30px}.atk-paz{margin:4px 0}" +
    ".atk-pt{background:none;border:0}.atk-pt i{position:absolute;left:3px;top:3px;width:12px;height:12px;background:#15aabf;border:2px solid #fff;transform:rotate(45deg);box-shadow:0 1px 3px rgba(0,0,0,.5);box-sizing:border-box}" +
    ".atk-pt i.atk-def{left:0;top:0;background:none;border:0;transform:none;box-shadow:none}.atk-pt i.atk-def svg{display:block;width:100%;height:100%;overflow:visible;filter:drop-shadow(0 0 1px rgba(0,0,0,.6))}" +
    ".atk-pt span{position:absolute;left:19px;top:1px;padding:0 4px;border-radius:3px;background:rgba(20,24,28,.85);color:#fff;font:700 10.5px/15px 'IBM Plex Mono',monospace;white-space:nowrap}.atk-pt span .atk-pn{font-weight:inherit}.atk-pt span .atk-pg{display:block;font-weight:500;font-size:10px;line-height:13px;color:#cfe8ff}" +
    ".atk-ptpop .atk-note{white-space:pre-wrap;word-break:break-word;margin:4px 0}" +
    ".atk-ptpop code{display:block;font:12px/1.4 'IBM Plex Mono',monospace;margin:3px 0 0}.atk-ptpop .obs{color:var(--muted);font-size:11.5px}.atk-ptpop p{margin:6px 0}" +
    ".atk-pb{display:flex;flex-wrap:wrap;gap:4px}.atk-pb button{font:inherit;font-size:12px;border:1px solid var(--line);background:var(--surface);color:var(--ink);border-radius:4px;padding:4px 8px;min-height:30px;cursor:pointer}" +
    /* Overlay Manager: a side sheet on wide screens, a bottom sheet on phones */
    "#atk-om{position:absolute;top:0;right:0;bottom:30px;z-index:1004;width:min(360px,92%);display:flex;flex-direction:column;background:var(--surface,#fff);color:var(--ink,#222);box-shadow:-4px 0 18px rgba(0,0,0,.3);font-size:13px}" +
    "#atk-om .atk-omh{display:flex;align-items:center;justify-content:space-between;padding:8px 8px 8px 14px;border-bottom:1px solid var(--line)}#atk-om h2{font-size:15px;margin:0}" +
    "#atk-om .atk-ic{display:flex;align-items:center;justify-content:center;width:36px;height:36px;border:0;border-radius:6px;background:none;color:inherit;cursor:pointer}#atk-om .atk-ic:hover{background:var(--surface2)}" +
    "#atk-om .atk-omb{overflow:auto;padding:0 0 12px;flex:1}#atk-om section{padding:10px 14px;border-bottom:1px solid var(--line-soft,var(--line))}" +
    "#atk-om h3{font-size:11.5px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);margin:0 0 8px}#atk-om h3 .obs{text-transform:none;letter-spacing:0;font-weight:400}#atk-om .obs{color:var(--muted);font-size:12px}" +
    "#atk-ds{display:flex;flex-wrap:wrap;gap:5px}.atk-dsb{border:1px solid var(--line);background:var(--surface);color:var(--ink);border-radius:999px;padding:6px 11px;font:500 12.5px system-ui,sans-serif;cursor:pointer;min-height:32px}.atk-dsb.on{background:#0b7285;border-color:#0b7285;color:#fff}.atk-dsb.stub{opacity:.6}" +
    /* overflow:visible: .atk-omb is what scrolls here. Left as its own scroll box, the panel (overscroll-behavior:contain) swallowed the
       wheel and the list could not be scrolled at all (QA note, 31 Dec 2026) */
    "#atk-ml #ml-panel{display:block!important;position:static!important;max-height:none!important;overflow:visible!important;box-shadow:none!important;border:0!important;padding:0!important;margin:0!important;width:auto!important;background:none!important}" +
    ".atk-plc{display:block;width:100%;margin:2px 0 6px;min-height:36px;font:inherit;font-weight:700;text-align:left;padding:6px 10px;border:1px solid var(--accent,#0b7285);border-radius:6px;background:none;color:var(--accent,#0b7285);cursor:pointer}" +
    ".atk-mk{display:flex;align-items:center;gap:4px;border-top:1px solid var(--line-soft,var(--line))}.atk-mk:first-child{border-top:0}.atk-mk>button:first-child{flex:1;text-align:left;border:0;background:none;color:inherit;font:inherit;padding:8px 2px;cursor:pointer;display:flex;align-items:center;gap:6px}" +
    ".atk-mk code{font:11.5px 'IBM Plex Mono',monospace;color:var(--muted)}.atk-dot{display:inline-block;width:9px;height:9px;background:#15aabf;transform:rotate(45deg);border:1.5px solid #fff;box-shadow:0 0 0 1px #15aabf}" +
    ".atk-sw{display:flex;gap:8px;align-items:flex-start;cursor:pointer}.atk-sw input{margin-top:2px}" +
    "@media (max-width:700px){#atk-om{left:0;right:0;top:auto;width:auto;max-height:55%;border-radius:12px 12px 0 0;box-shadow:0 -4px 18px rgba(0,0,0,.3)}" +
    "#atk-tools{top:6px;right:6px;max-height:calc(100% - 76px)}#atk-tools button{width:50px;min-height:44px}#atk-tools .atk-fold{min-height:26px}}" +
    "#atk-tools.more::after{content:'';position:absolute;left:3px;right:3px;bottom:3px;height:26px;border-radius:0 0 8px 8px;pointer-events:none;background:linear-gradient(rgba(20,24,28,0),rgba(20,24,28,.95) 70%)}" +
    "#atk-tools.more::before{content:'';position:absolute;z-index:1;left:50%;bottom:9px;width:7px;height:7px;margin-left:-5px;border:solid #e9eef2;border-width:0 2px 2px 0;transform:rotate(45deg);pointer-events:none}" +
    "@media (max-width:700px) and (max-height:760px){#atk-tools button{min-height:40px}}";
  D.head.appendChild(st);

  /* ---------- mount ---------- */
  mapEl.appendChild(bar); mapEl.appendChild(pop); mapEl.appendChild(strip); mapEl.appendChild(cross); mapEl.appendChild(ring); mapEl.appendChild(om);
  root.classList.toggle("atak", on());
  if (lsGet(K_FOLD) === "1") fold(true);
  /* a Leaflet control so the corner stacks it with Legend and the other bottom-left controls (bottom corners put a new control
     above the ones already there) */
  new (L.Control.extend({ options: { position: "bottomleft" }, onAdd: function () { return clrBtn; } }))().addTo(map);
  ptDraw(); paintTools(); paintStrip(); addClassicSwitch(); syncBack(); clrPaint();
  /* the other scripts add their buttons and counts as they load; keep the toolbar's states in step */
  new MutationObserver(function (recs) {
    if (recs.every(function (r) { var t = r.target; return bar.contains(t) || (t.closest && t.closest("#atk-back")) || (r.addedNodes.length === 1 && r.addedNodes[0].id === "atk-back"); })) return;
    paintTools(); syncBack(); }).observe(mapEl.querySelector(".leaflet-control-container") || mapEl, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-pressed", "class", "hidden"] });
  /* the Med plan button shows pressed while the plan is open; the plan's own Close or Esc releases it */
  D.addEventListener("click", function (e) { if (e.target.closest && e.target.closest("#medplan")) setTimeout(paintTools, 60); });
  D.addEventListener("keyup", function (e) { if (e.key === "Escape") setTimeout(paintTools, 60); });
  W.addEventListener("hashchange", function () { setTimeout(function () { ptDraw(); omPaint(); }, 300); });
  D.addEventListener("osap:view", function () { setTimeout(omPaint, 60); setTimeout(paintTools, 60); });
  /* the page's "No data sets on the map: Choose" note opens the Layers menu, which this toolbar holds in the Overlay Manager */
  D.addEventListener("click", function (e) {
    if (root.classList.contains("atak") && e.target.closest && e.target.closest("[data-dspick]")) { e.stopPropagation(); e.preventDefault(); omOpen("datasets"); }
  }, true);
  if (W.OSAP_DATASETS && W.OSAP_DATASETS.onChange) W.OSAP_DATASETS.onChange(function () { omPaint(); });

  /* the View and Plans drop-downs' items, for the search box (assets/osap-findall.js): [{ id, name, menu, run }] */
  function menuTools() {
    var out = [];
    planList().forEach(function (x) { if (x[0]) out.push({ id: x[0], name: x[1], menu: "Plans", run: function () { planRun(x[0]); } }); });
    viewItems().forEach(function (x) { if (x && x[0]) out.push({ id: x[0], name: x[1], menu: "View", run: function () { viewRun(x[0]); } }); });
    return out;
  }
  W.OSAP_ATAK = { menuTools: menuTools, on: on, areaPick: areaPick, mode: setMode, ring: function (lat, lon) { ringOpen(L.latLng(lat, lon)); }, close: ringClose, overlays: omOpen, points: ptsHere,
    /* the outside maps for the map center, listed in the middle of the map (the O key, assets/osap-mapkeys.js) */
    openIn: function () { var r = mapEl.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 3; outOpen({ left: x - 110, bottom: y }, map.getCenter()); }, fmt: fmtPt, toast: toast,
    /* the readout's position format ("mgrs", "dd" or "dms"): read with no argument, set from Settings with one */
    posFmt: function (f) { if (f && FMTS.indexOf(f) >= 0) { fmt = f; lsSet(K_FMT, f); paintStrip(); } return fmt; },
    /* the grid beside saved points: read with no argument, switch with one (Map overlays > Map display) */
    ptGrid: function (v) { if (v !== undefined && !!v !== ptGrid()) setGrid(!!v); return ptGrid(); },
    pts: { all: ptsAll, save: ptsSave, fail: SAVE_FAIL, draw: ptDraw, del: ptDel, paint: omPaint, add: ptAdd }, search: search,
    /* Clear tool results: drawn() names what is on the map now, clear() takes it all off and returns what it cleared */
    clearTools: { drawn: function () { return clrDrawn().map(function (t) { return t.id; }); }, clear: function () { return clrAll(); } } };
})();
