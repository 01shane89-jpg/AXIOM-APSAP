/* AXIOM OSAP · North Korea underground facilities, as published (Map overlays > Infrastructure > "North Korea UGFs").
   - What it shows: the underground facilities (UGFs) that CSIS Beyond Parallel and 38 North have published for North Korea,
     each point with its source, the source's date, the link, and how the point was placed. They are SOURCE CLAIMS: OSAP did not
     find or confirm any of them. Where two publications differ (a second base point, a different entrance count), both stay and
     the pop-up says how they differ; two base points of one site are joined by a dashed line.
   - How a point was placed (shape): filled dot = the source printed a coordinate for the UGF or its entrance; ring + pale circle =
     the source printed one for the base or facility only; small grey dot = a town the source named; dashed circle = the source
     printed no coordinate and OSAP put a ring on the public Wikidata point for the place it names (area only).
   - Data: assets/osap-ugf-data.js, sealed for the owner key and built by tools/build_ugf.mjs from a list kept outside the public
     repository. Loaded only when the layer is switched on (localStorage "osap-ugf"). Nothing about the viewer is sent anywhere.
   - LOCKED (tools/locked.mjs feature "ugf", group "geoint"; owner 2026-12-06 "keep that one locked to me and my team"): this file
     and its data are sent only to the owner and accounts granted the geoint group; for everyone else neither exists. Never used
     in share pictures, reels, Today cards or other public outputs.
   - Offered on the North Korea and South Korea tabs only (QA notes, 6 and 30 Dec 2026: the switch showed in Utah and Cuba). On any
     other tab it has no row, draws nothing and asks for no data; the choice itself is kept for the next visit to a Korea tab.
   API: window.OSAP_UGF { on(), set(bool), data(), show(siteId) } */
(function () {
  "use strict";
  if (typeof window === "undefined" || /[?&](watchscan|wopen)=/.test(location.search)) return;
  var W = window, D = document, LSK = "osap-ugf", DATA_URL = "assets/osap-ugf-data.js";
  var st = { on: false }, DATA = null, ERR = "", loading = false, map = null, grp = null;
  var COL = { pt: "#7f1d1d", base: "#b45309", town: "#6b7280", area: "#7c3aed" };
  try { var v = JSON.parse(localStorage.getItem(LSK) || "null"); if (v) st.on = v.on === true; } catch (e) {}
  function save() { try { localStorage.setItem(LSK, JSON.stringify(st)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { return /^https:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function grid(la, lo) { try { var g = W.OSAP_GEO && W.OSAP_GEO.mgrs(la, lo, 5); if (g) return g; } catch (e) {} return (+la).toFixed(5) + ", " + (+lo).toFixed(5); }
  function km(a, b, c, d) { var r = Math.PI / 180, x = Math.sin((c - a) * r / 2), y = Math.sin((d - b) * r / 2); return 12742 * Math.asin(Math.sqrt(x * x + Math.cos(a * r) * Math.cos(c * r) * y * y)); }
  var CAVEAT = "Source claims, not OSAP findings. Each point is where the named publication puts it, on the date shown; OSAP did not locate or confirm these sites. Open the report for its evidence.";
  var PREC_TXT = { entrance: "UGF or entrance point printed by the source", ugf: "UGF point printed by the source", facility: "facility point printed by the source (not the entrance)", base: "base point printed by the source (not the entrance)", town: "town named by the source (not the site)", area: "area only: no coordinate in the source" };

  function load() {
    if (DATA || loading) return; loading = true; ERR = ""; panel();
    var s = D.createElement("script"); s.src = DATA_URL; s.async = true;
    s.onload = function () {
      loading = false; var d = W.OSAP_UGF_DATA;
      if (!d || d.schema !== "osap-ugf/1" || !Array.isArray(d.sites)) ERR = "unexpected file"; else DATA = d;
      draw(); panel();
    };
    s.onerror = function () { loading = false; ERR = "could not load the list"; panel(); };
    D.head.appendChild(s);
  }
  function srcLine(id) {
    var s = DATA.sources[id]; if (!s) return esc(id);
    var u = safeUrl(s.url);
    return "<b>" + esc(s.org) + "</b>, " + esc(s.date) + (s.date_note ? " (" + esc(s.date_note) + ")" : "") + ": " + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title) + "</a>" : esc(s.title)) +
      (s.authors && s.authors.length ? " · " + esc(s.authors.join(", ")) : "");
  }
  function pop(site, p) {
    var h = '<div class="ugfpop" style="max-width:380px"><h3 style="margin:0 0 2px">' + esc(site.name) + '</h3><p style="margin:0 0 6px;font-size:12px;color:var(--muted,#666)">' + esc(site.kind || "") + "</p>";
    if (p) h += '<p style="margin:0 0 4px"><b>' + esc(p.label) + "</b><br>" + esc(grid(p.la, p.lo)) + " · " + esc(PREC_TXT[p.prec] || p.prec) + (p.r_m ? " (ring " + esc((p.r_m / 1000).toFixed(1)) + " km)" : "") + "</p>" +
      (p.status ? '<p style="margin:0 0 4px">Source status: ' + esc(p.status) + "</p>" : "") + '<p style="margin:0 0 6px;font-size:12px">How it was placed: ' + esc(p.how) + "</p>";
    h += '<p style="margin:6px 0 2px"><b>What the sources say</b></p><ul style="margin:0 0 6px;padding-left:16px">' + site.claims.map(function (c) { return "<li>" + srcLine(c.src) + "<br>" + esc(c.text) + "</li>"; }).join("") + "</ul>";
    var bases = site.places.filter(function (x) { return x.prec === "base"; });
    var diffs = (site.diffs || []).slice();
    if (bases.length > 1) diffs.push("The base points are " + km(bases[0].la, bases[0].lo, bases[1].la, bases[1].lo).toFixed(1) + " km apart.");
    if (diffs.length) h += '<p style="margin:6px 0 2px"><b>Where the sources differ</b></p><ul style="margin:0 0 6px;padding-left:16px">' + diffs.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>";
    if (site.places.length > 1) h += '<p style="margin:0 0 6px;font-size:12px">Points for this site: ' + site.places.map(function (x) { return esc(x.label); }).join("; ") + ".</p>";
    return h + '<p style="margin:0;font-size:11px;color:var(--muted,#666)">' + esc(CAVEAT) + "</p></div>";
  }
  function marker(site, p) {
    var L = W.L, m;
    if (p.prec === "entrance" || p.prec === "ugf") m = L.circleMarker([p.la, p.lo], { pane: "ugfpane", radius: 6, color: "#fff", weight: 2, fillColor: COL.pt, fillOpacity: 1 });
    else if (p.prec === "base" || p.prec === "facility") m = L.circleMarker([p.la, p.lo], { pane: "ugfpane", radius: 7, color: COL.base, weight: 3, fillColor: "#fff", fillOpacity: 0.7 });
    else if (p.prec === "town") m = L.circleMarker([p.la, p.lo], { pane: "ugfpane", radius: 4, color: "#fff", weight: 1, fillColor: COL.town, fillOpacity: 0.9 });
    else m = L.circleMarker([p.la, p.lo], { pane: "ugfpane", radius: 5, color: COL.area, weight: 2, fillColor: "#fff", fillOpacity: 0.6, dashArray: "3 3" });
    m.ugf = site.id;
    m.bindPopup(function () { return pop(site, p); }, { maxWidth: 400 });
    m.bindTooltip(esc(site.name) + " · " + esc(p.label), { direction: "top" });
    grp.addLayer(m);
    if (p.r_m) {
      var c = L.circle([p.la, p.lo], { pane: "ugfpane", radius: p.r_m, color: p.prec === "area" ? COL.area : p.prec === "ugf" ? COL.pt : COL.base, weight: 1.5, fill: p.prec !== "area", fillOpacity: 0.06, dashArray: p.prec === "area" ? "6 5" : null, interactive: false });
      grp.addLayer(c);
    }
  }
  function draw() {
    if (!grp) return;
    grp.clearLayers();
    if (!st.on || !DATA) return;
    DATA.sites.forEach(function (site) {
      site.places.forEach(function (p) { if (isFinite(p.la) && isFinite(p.lo)) marker(site, p); });
      var bases = site.places.filter(function (x) { return x.prec === "base"; });
      if (bases.length > 1) grp.addLayer(W.L.polyline(bases.map(function (b) { return [b.la, b.lo]; }), { pane: "ugfpane", color: COL.base, weight: 2, dashArray: "4 6", interactive: false }));
    });
  }
  function status() {
    if (!st.on) return "Off. Switch on to load.";
    if (ERR) return "Could not load (" + esc(ERR) + ").";
    if (!DATA) return "Loading…";
    var pts = DATA.sites.reduce(function (n, s) { return n + s.places.length; }, 0);
    return esc(DATA.sites.length) + " sites, " + esc(pts) + " points from " + esc(Object.keys(DATA.sources).length) + " publications. List compiled " + esc(String(DATA.built || "").slice(0, 10)) + ".";
  }
  function panel() {
    var s = D.getElementById("ugf-st"); if (s) s.innerHTML = status();
    var l = D.getElementById("ugf-list");
    if (l) l.innerHTML = !st.on || !DATA ? "" : DATA.sites.map(function (x) { return '<button type="button" class="ugfgo" data-ugf="' + esc(x.id) + '" style="margin:2px 4px 2px 0;font-size:12px">' + esc(x.name) + "</button>"; }).join("") +
      ((DATA.unplaced || []).length ? '<p class="mlkey" style="margin:6px 0 0">Not on the map (no coordinate published): ' + DATA.unplaced.map(function (u) { return esc(u.name) + " (" + u.src.map(function (k) { var s = DATA.sources[k]; return s ? esc(s.org) + " " + esc(s.date) : esc(k); }).join(", ") + "). " + esc(u.note); }).join(" ") + "</p>" : "") +
      (DATA.not_found ? '<p class="mlkey" style="margin:6px 0 0">' + esc(DATA.not_found) + "</p>" : "") +
      '<p class="mlkey" style="margin:6px 0 0;font-size:11px">' + esc((DATA.terms && DATA.terms.csis) || "") + "</p>";
    if (W.OSAP_LEGEND) W.OSAP_LEGEND.set("ugf", st.on ? "<h3>North Korea UGFs (as published)</h3>" +
      '<p class="mlkey" style="margin:2px 0"><span style="background:' + COL.pt + ';border:2px solid #fff;border-radius:50%;box-sizing:border-box"></span>UGF or entrance point printed by the source</p>' +
      '<p class="mlkey" style="margin:2px 0"><span style="background:#fff;border:3px solid ' + COL.base + ';border-radius:50%;box-sizing:border-box"></span>Base or facility point (not the entrance)</p>' +
      '<p class="mlkey" style="margin:2px 0"><span style="background:#fff;border:2px dashed ' + COL.area + ';border-radius:50%;box-sizing:border-box"></span>Area only (no coordinate published)</p>' : "");
  }
  function run() {
    if (!map || !grp) return;
    if (st.on) { if (!map.hasLayer(grp)) grp.addTo(map); load(); }
    else if (map.hasLayer(grp)) map.removeLayer(grp);
    draw(); panel();
  }
  function setOn(b) { st.on = !!b; save(); var c = D.querySelector("#ml-ugf [data-ugfon]"); if (c) c.checked = st.on; run(); }
  function show(id) {
    setOn(true);
    (function go(n) {
      var s = DATA && DATA.sites.find(function (x) { return x.id === id; });
      if (!s) { if (n < 40 && !ERR) setTimeout(function () { go(n + 1); }, 150); return; }
      var p = s.places[0];
      map.setView([p.la, p.lo], Math.max(map.getZoom ? map.getZoom() : 0, p.prec === "area" ? 11 : 13));
      setTimeout(function () { var hit = null; grp.eachLayer(function (m) { if (!hit && m.ugf === id && m.openPopup) hit = m; }); if (hit) hit.openPopup(); }, 400);
    })(0);
  }
  function mount() {
    var home = D.getElementById("ml-infra") || D.getElementById("ml-extra");
    if (!home) return false;
    if (D.getElementById("ml-ugf")) return true;
    var d = D.createElement("div"); d.id = "ml-ugf";
    d.style.cssText = "border-top:1px solid var(--line,#ddd);margin-top:6px;padding-top:4px";
    d.innerHTML = '<label class="mlrow"><input type="checkbox" data-ugfon="1"' + (st.on ? " checked" : "") + '><span><b>North Korea UGFs (as published)</b><i>Underground facilities that CSIS Beyond Parallel and 38 North have published, each with its source, date, link and how it was placed. Where publications differ, both are shown</i></span></label>' +
      '<p class="mlkey" id="ugf-st"></p><div id="ugf-list"></div><p class="mlkey">' + esc(CAVEAT) + "</p>";
    home.hidden = false; home.appendChild(d);
    d.addEventListener("change", function (e) { var t = e.target; if (t.dataset && t.dataset.ugfon) setOn(t.checked); });
    d.addEventListener("click", function (e) { var t = e.target.closest && e.target.closest("[data-ugf]"); if (t) show(t.getAttribute("data-ugf")); });
    panel();
    return true;
  }
  /* changing country loads the page again, so this is settled once per page */
  function korea() { return /^(kp|kr)$/.test((W.TSAP && W.TSAP.country) || ""); }
  function start(n) {
    map = W.__asapMap;
    if (map && W.TSAP && W.TSAP.country && !korea()) return;
    if (!map || !W.L || !mount()) { if (n < 160) setTimeout(function () { start(n + 1); }, 250); return; }
    if (!map.getPane("ugfpane")) { map.createPane("ugfpane"); map.getPane("ugfpane").style.zIndex = 654; }
    grp = W.L.layerGroup();
    if (st.on) run(); else panel();
  }
  W.OSAP_UGF = { on: function () { return st.on; }, set: setOn, data: function () { return DATA; }, show: show };
  start(0);
})();
