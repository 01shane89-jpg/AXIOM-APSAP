/* AXIOM OSAP · GPS jammer locator (Map overlays > MASINT > "GPS jammer locator"). Rules "jamloc-v1" in tools/jamloc_lib.mjs
   (Shane 16 Dec 2026, idea 7 of 7).
   - Data: jamloc.json on the live-air branch (tools/refresh_air.mjs, every sweep), sealed for the owner and read through
     /locked/live-air/jamloc.json. Its input: what aircraft report about their own GPS accuracy (adsb.fi, adsb.lol).
   - Areas: where a ground jammer could be for the aircraft reporting poor GPS in the last hour to be above its horizon, with
     good-GPS aircraft nearer than the jammer's reach counted against. Each area: centre, size, grade of the AREA (tight /
     rough / spread / no single place fits), aircraft counts, reach. Drawn on the map as a dashed ring; Show moves the map.
   - Event cues: gone-quiet aircraft whose last position sits inside an area, each with the Dark fleet button
     (assets/osap-darkfleet.js popButton) and a line in the aircraft gone quiet pop-up (OSAP_JAMLOC.lineFor).
   - Not a finding that a jammer is there: a jammer may be airborne or on a ship, may point its beam; spoofing or equipment
     faults can look the same.
   - An analyst can do the same by hand: switch on the GPS interference map, read the poor-GPS aircraft and their altitudes
     in the red cells, draw each one's horizon ring (1.23 x square root of altitude in feet, nm) and look where they overlap.
   - The planted case must fire in every run; when it did not, no areas are shown and the row says so.
   - Off until switched on (localStorage "osap-jamloc"); nothing is fetched until then, except for a pop-up line.
   - OWNER-ONLY (tools/locked.mjs "jamloc", not grantable): this file and its data are sent to the owner only.
   API: window.OSAP_JAMLOC { on(), set(bool), data(), load(), lineFor(kind, ev) } */
(function () {
  "use strict";
  if (/[?&](watchscan|wopen)=/.test(location.search)) return;
  var W = window, D = document;
  var URL_ = W.OSAP_JAMLOC_URL || "locked/live-air/jamloc.json", LSK = "osap-jamloc", EVERY = 10 * 60e3, STALE = 2 * 36e5;
  var st = { on: false }, DATA = null, ERR = "", busy = false, map = null, timer = null, layer = null;
  try { var v = JSON.parse(localStorage.getItem(LSK) || "null"); if (v) st.on = v.on === true; } catch (e) {}
  function save() { try { localStorage.setItem(LSK, JSON.stringify(st)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function zt(m) { return !isFinite(m) ? "" : W.OSAP_TIME && W.OSAP_TIME.dualT ? W.OSAP_TIME.dualT(m, { date: true }) : new Date(m).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function ago(m) { var x = Math.max(0, Math.round((Date.now() - m) / 60e3)); return x < 60 ? x + " min ago" : x < 2880 ? Math.floor(x / 60) + " h ago" : Math.round(x / 1440) + " days ago"; }
  function num(x) { return isFinite(+x) ? +x : 0; }
  function proofOk(d) { return !!(d && d.proof && d.proof.ok); }
  function ll(c) { return Array.isArray(c) && isFinite(+c[0]) && isFinite(+c[1]) ? num(c[0]).toFixed(2) + ", " + num(c[1]).toFixed(2) : "?"; }
  var GRADE = { tight: "tight area", rough: "rough area", spread: "spread out (the geometry does not pin it)", no_single_place: "no single place fits (several jammers, spoofing or equipment)" };
  var CAVEAT = "Where a ground jammer could be, given what aircraft reported about their own GPS. Not a finding that one is there: a jammer can be airborne or on a ship, can point its beam, and spoofing or equipment faults can look the same.";

  function load(force) {
    if (busy) return; busy = true;
    fetch(URL_, { cache: force ? "no-store" : "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 404 ? "not published yet" : "HTTP " + r.status); return r.json();
    }).then(function (j) {
      if (!j || j.schema !== "osap-jamloc/1" || !Array.isArray(j.areas)) throw new Error("unexpected file");
      DATA = j; ERR = "";
    }).catch(function (e) { ERR = String((e && e.message) || e); }).then(function () { busy = false; panel(); draw(); });
  }
  function areaRow(a, i) {
    return '<li class="jlrow"><b>Near ' + esc(ll(a.centre)) + "</b> · within " + esc(num(a.radius_nm)) + " nm · " + esc(GRADE[a.quality] || a.quality) + "<br>" +
      esc(num(a.bad_ac)) + " aircraft reporting poor GPS (lowest at " + esc(num(a.lowest_bad_ft)) + " ft), " + esc(num(a.against)) + " with good GPS against, reach about " + esc(num(a.reach_nm)) + " nm, " +
      esc(Math.round(num(a.cover) * 100)) + "% explained by one place · " + esc(zt(num(a.from) * 1000)) + " to " + esc(zt(num(a.to) * 1000)) +
      ' <button type="button" class="jlgo" data-jlgo="' + i + '">Show</button></li>';
  }
  function fleetBtn(e) {
    var F = W.OSAP_DARKFLEET; if (!F || !F.popButton) return "";
    return F.popButton({ hex: e.hex, last_t: e.last_t, cs: e.cs, lat: e.lat, lon: e.lon }, "air", { src: { file: "live-air/jamloc.json", rules: DATA.rules, built: DATA.built } });
  }
  function evRow(e) {
    return '<li class="jlrow"><b>' + esc(e.cs || e.hex) + "</b> aircraft · quiet from " + esc(zt(num(e.last_t) * 1000)) + "<br>Last position " + esc(num(e.nm)) + " nm from the centre of the area near " + esc(ll(e.area)) + " (" + esc(GRADE[e.quality] || e.quality) + ")." + fleetBtn(e) + "</li>";
  }
  function panel() {
    var box = D.getElementById("jl-st"), lst = D.getElementById("jl-list"); if (!box || !lst) return;
    if (!st.on) { box.textContent = ""; lst.innerHTML = ""; return; }
    if (!DATA) { box.textContent = ERR ? "Could not load (" + ERR + ")." : "Loading…"; lst.innerHTML = ""; return; }
    var b = Date.parse(DATA.built), c = DATA.counts || {};
    if (!proofOk(DATA)) { box.textContent = (Date.now() - b > STALE ? "STALE. " : "") + "Updated " + ago(b) + ". The planted case did not fire in the last run, so no areas are shown."; lst.innerHTML = ""; return; }
    box.textContent = (Date.now() - b > STALE ? "STALE. " : "") + "Updated " + ago(b) + ". " + num(c.areas) + " areas from the last hour (" + num(c.tight) + " tight, " + num(c.rough) + " rough, " + num(c.spread) + " spread, " + num(c.no_single_place) + " no single place); " + num(c.events) + " gone-quiet aircraft inside one.";
    var h = "";
    if (DATA.events.length) h += '<h4 class="jlh">Gone quiet inside an area</h4><ul class="jllist">' + DATA.events.slice(0, 20).map(evRow).join("") + "</ul>";
    h += '<h4 class="jlh">Areas</h4>' + (DATA.areas.length ? '<ul class="jllist">' + DATA.areas.slice(0, 30).map(areaRow).join("") + "</ul>" : '<p class="mlkey">No cluster of aircraft reporting poor GPS in the last hour.</p>');
    if (DATA.spells && DATA.spells.length) h += '<p class="mlkey">' + esc(DATA.spells.length) + (DATA.spells.length === 1 ? " area" : " areas") + " seen in the last 24 h; longest run " + esc(Math.max.apply(null, DATA.spells.map(function (s) { return num(s.runs); }))) + " sweeps.</p>";
    lst.innerHTML = h + '<p class="mlkey">Rules ' + esc(DATA.rules) + ". " + esc(DATA.method || "") + "</p>";
  }
  function draw() {
    if (!map || !W.L) return;
    if (layer) { map.removeLayer(layer); layer = null; }
    if (!st.on || !proofOk(DATA)) return;
    layer = W.L.layerGroup();
    DATA.areas.forEach(function (a) {
      if (a.quality === "no_single_place" || !Array.isArray(a.centre)) return;
      var col = a.quality === "tight" ? "#B3261E" : a.quality === "rough" ? "#C25E00" : "#8A6D00";
      layer.addLayer(W.L.circle([num(a.centre[0]), num(a.centre[1])], { pane: "jamlocpane", radius: num(a.radius_nm) * 1852, color: col, weight: 1.5, dashArray: "6 5", fillColor: col, fillOpacity: 0.08, interactive: false, className: "jlring" }));
    });
    layer.addTo(map);
  }
  function go(i) { var a = DATA && DATA.areas[i]; if (!a || !a.bbox || !map) return; map.fitBounds([[a.bbox[0], a.bbox[1]], [a.bbox[2], a.bbox[3]]], { maxZoom: 9 }); }
  /* one line for a gone-quiet aircraft pop-up */
  function lineFor(kind, ev) {
    if (kind !== "air" || !ev) return "";
    if (!DATA) { if (!busy) load(false); return ""; }
    if (!proofOk(DATA)) return "";
    var key = "air:" + ev.hex + "@" + ev.last_t;
    var e = DATA.events.filter(function (x) { return x.key === key; })[0]; if (!e) return "";
    return '<p class="obs jlline" style="margin:4px 0"><b>GPS jammer area</b>: last position ' + esc(num(e.nm)) + " nm from the centre of an area where a ground jammer could be (" + esc(GRADE[e.quality] || e.quality) + "). Context, not a finding.</p>";
  }
  function run() {
    if (st.on) { load(false); if (!timer) timer = setInterval(function () { if (!D.hidden) load(false); }, EVERY); }
    else if (timer) { clearInterval(timer); timer = null; }
    panel(); draw();
  }
  function setOn(b) { st.on = !!b; save(); var c = D.querySelector("#ml-jamloc [data-jlon]"); if (c) c.checked = st.on; run(); }
  function mount() {
    var home = D.getElementById("ml-infra") || D.getElementById("ml-extra");
    if (!home) return false;
    if (D.getElementById("ml-jamloc")) return true;
    var d = D.createElement("div"); d.id = "ml-jamloc";
    d.innerHTML = '<label class="mlrow"><input type="checkbox" data-jlon="1"' + (st.on ? " checked" : "") + '><span><b>GPS jammer locator</b><i>Where a ground jammer could be for the aircraft reporting poor GPS in the last hour, and gone-quiet aircraft inside. Every sweep</i></span></label>' +
      '<p class="mlkey" id="jl-st"></p><div id="jl-list"></div><p class="mlkey">' + esc(CAVEAT) + "</p>";
    home.hidden = false; home.appendChild(d);
    d.addEventListener("change", function (e) { var t = e.target; if (t.dataset && t.dataset.jlon) setOn(t.checked); });
    d.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-jlgo]"); if (b) go(+b.getAttribute("data-jlgo")); });
    panel();
    return true;
  }
  function start(n) {
    map = W.__asapMap;
    if (!map || !mount()) { if (n < 160) setTimeout(function () { start(n + 1); }, 250); return; }
    if (!map.getPane("jamlocpane")) { map.createPane("jamlocpane"); map.getPane("jamlocpane").style.zIndex = 384; }
    var css = D.createElement("style");
    css.textContent = "#jl-list{margin:2px 0 4px 22px;font-size:12px}#jl-list .jlh{margin:8px 0 2px;font-size:12px}#jl-list .jllist{margin:2px 0;padding-left:16px}#jl-list .jlrow{margin:4px 0;overflow-wrap:anywhere}" +
      "#jl-list .jlgo{font:inherit;font-size:12px;min-height:32px;padding:2px 8px;cursor:pointer;margin-left:4px}@media (pointer:coarse){#jl-list .jlgo{min-height:44px}}";
    D.head.appendChild(css);
    D.addEventListener("visibilitychange", function () { if (!D.hidden && st.on) load(false); });
    run();
  }
  W.OSAP_JAMLOC = { on: function () { return st.on; }, set: setOn, data: function () { return DATA; }, load: function () { load(true); }, lineFor: lineFor };
  start(0);
})();
