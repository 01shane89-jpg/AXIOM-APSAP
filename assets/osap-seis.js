/* AXIOM OSAP · Possible explosions on seismometers (Map overlays > MASINT > "Possible explosions (seismic)").
   - Data: seis.json on the repository's live-seis branch, written every hour by tools/refresh_seis.mjs
     (.github/workflows/refresh-seis.yml), sealed for the owner and read through /locked/live-seis/seis.json. Rules "seis-v1" in tools/seis_lib.mjs.
   - What a marker is: a seismic event from USGS ComCat or EMSC in the last 7 days that the network itself typed as a blast
     (filled square), or that looks like one by three clues (open circle): working hours by local sun time, a weekday, very shallow.
   - What it is not: a strike, a test or an attack. Almost all are mine and quarry blasts; a shallow daytime earthquake scores the
     same; an explosion at night or on a Sunday scores low; most events outside the US and Europe carry a fixed 10 km depth, so
     they are rarely flagged by the clues. Measured on US networks that type their blasts (docs/SEIS_SCORECARD.md).
   - Off until switched on (localStorage "osap-seis"); nothing is fetched until then.
   - OWNER-ONLY (tools/locked.mjs "seis", docs/LOCKED_FEATURES.md): this file and its data are sent to the owner only.
   API: window.OSAP_SEIS { on(), set(bool), data(), load(), layer() } */
(function () {
  "use strict";
  if (/[?&](watchscan|wopen)=/.test(location.search)) return;
  var W = window, D = document;
  var URL_ = W.OSAP_SEIS_URL || "locked/live-seis/seis.json", LSK = "osap-seis", EVERY = 30 * 60e3, STALE = 4 * 36e5;
  var st = { on: false }, DATA = null, ERR = "", busy = false, map = null, grp = null, timer = null;
  try { var v = JSON.parse(localStorage.getItem(LSK) || "null"); if (v) st.on = v.on === true; } catch (e) {}
  function save() { try { localStorage.setItem(LSK, JSON.stringify(st)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function ms(t) { return Date.parse(String(t || "").replace(/(T\d\d:\d\d)Z?$/, "$1Z")); }
  function zt(t) { var m = ms(t); return !isFinite(m) ? "" : W.OSAP_TIME && W.OSAP_TIME.dualT ? W.OSAP_TIME.dualT(m, { date: true }) : new Date(m).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function ago(m) { var x = Math.max(0, Math.round((Date.now() - m) / 60e3)); return x < 60 ? x + " min ago" : x < 2880 ? Math.floor(x / 60) + " h ago" : Math.round(x / 1440) + " days ago"; }
  function grid(la, lo) { try { var g = W.OSAP_GEO && W.OSAP_GEO.mgrs(la, lo, 2); if (g) return g; } catch (e) {} return (+la).toFixed(3) + ", " + (+lo).toFixed(3); }
  function hm(h) { var m = Math.round(+h * 60); return isFinite(m) ? String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0") : "?"; }
  function safeUrl(u) { return /^https:\/\//i.test(String(u || "")) ? String(u) : ""; }
  var CAVEAT = "A pointer, not a finding. Almost all are mine and quarry blasts, and a shallow daytime earthquake scores the same. OSAP does not rule on what happened.";
  var TYPED = "#b91c1c", CLUE = "#c2410c";

  function load(force) {
    if (busy) return; busy = true;
    fetch(URL_, { cache: force ? "no-store" : "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 404 ? "not published yet" : "HTTP " + r.status); return r.json();
    }).then(function (j) {
      if (!j || j.schema !== "osap-seis/1" || !Array.isArray(j.items)) throw new Error("unexpected file");
      DATA = j; ERR = "";
    }).catch(function (e) { ERR = String((e && e.message) || e); }).then(function () { busy = false; draw(); panel(); });
  }
  function pop(i) {
    var u = safeUrl(i.url);
    return '<div class="pop"><b>' + (i.typed ? "Typed as " + esc(i.type) + " by the network" : "Possible explosion (by its clues)") + "</b>" +
      '<p class="obs" style="margin:4px 0">' + esc(i.place || "") + " · grid <b>" + esc(grid(i.la, i.lo)) + "</b></p>" +
      '<p class="obs" style="margin:4px 0">' + esc(zt(i.t)) + " · magnitude " + esc(i.mag == null ? "not given" : i.mag) + " · depth " + esc(i.dep == null ? "not given" : i.dep + " km") +
      " · " + esc(hm(i.hr)) + " local sun time</p>" +
      '<p class="obs" style="margin:4px 0">Clues: ' + esc((i.why || []).join(", ") || "none") + " (score " + esc(i.s) + " of 4.5)" + (u ? ' · <a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + (i.src === "usgs" ? "USGS record" : "EMSC record") + "</a>" : "") + "</p>" +
      '<p class="obs" style="margin:4px 0;font-size:11px">' + esc(CAVEAT) + " Rules " + esc(DATA.rules) + ". " + esc(DATA.credit || "") + "</p></div>";
  }
  function draw() {
    if (!grp) return;
    grp.clearLayers();
    if (!st.on || !DATA) return;
    DATA.items.forEach(function (i) {
      if (!isFinite(i.la) || !isFinite(i.lo)) return;
      var m = i.typed ? L.marker([i.la, i.lo], { pane: "seispane", icon: L.divIcon({ className: "", html: '<span style="display:block;width:12px;height:12px;background:' + TYPED + ';border:2px solid #fff;box-shadow:0 0 0 1px #1f2937"></span>', iconSize: [14, 14], iconAnchor: [7, 7] }) })
        : L.circleMarker([i.la, i.lo], { pane: "seispane", radius: 7, color: CLUE, weight: 3, fillColor: "#fff", fillOpacity: 0.7 });
      m.bindPopup(function () { return pop(i); }, { maxWidth: 360 });
      m.bindTooltip(esc(i.typed ? "Typed " + i.type : "Possible explosion") + " · " + esc(zt(i.t)), { direction: "top" });
      grp.addLayer(m);
    });
  }
  function status() {
    if (!st.on) return "Off. Switch on to load.";
    if (ERR && !DATA) return "Could not load the file (" + esc(ERR) + ").";
    if (!DATA) return "Loading…";
    var b = ms(DATA.built);
    return (Date.now() - b > STALE ? '<b style="color:#c62828">Stale: not rebuilt since.</b> ' : "") + "Rebuilt " + esc(zt(DATA.built)) + " (" + esc(ago(b)) + "). " +
      esc(DATA.checked) + " events in 7 days checked: <b>" + esc(DATA.typed) + "</b> typed as blasts by the network, <b>" + esc(DATA.flagged) + "</b> flagged by the clues." +
      ((DATA.down || []).length ? " Not reached this time: " + esc(DATA.down.join("; ")) + "." : "") + (ERR ? " Last update failed (" + esc(ERR) + "); showing the previous one." : "");
  }
  function panel() {
    var s = D.getElementById("seis-st"); if (s) s.innerHTML = status();
    if (W.OSAP_LEGEND) W.OSAP_LEGEND.set("seis", st.on ? "<h3>Possible explosions (seismic)</h3>" +
      '<p class="mlkey" style="margin:2px 0"><span style="background:' + TYPED + ';border:2px solid #fff;box-shadow:0 0 0 1px #1f2937;box-sizing:border-box"></span>Typed as a blast by the network</p>' +
      '<p class="mlkey" style="margin:2px 0"><span style="background:#fff;border:3px solid ' + CLUE + ';border-radius:50%;box-sizing:border-box"></span>Daytime, weekday, shallow</p>' : "");
  }
  function run() {
    if (!map || !grp) return;
    if (st.on) {
      if (!map.hasLayer(grp)) grp.addTo(map);
      load(false);
      if (!timer) timer = setInterval(function () { if (!D.hidden) load(false); }, EVERY);
    } else {
      if (map.hasLayer(grp)) map.removeLayer(grp);
      if (timer) { clearInterval(timer); timer = null; }
    }
    draw(); panel();
  }
  function setOn(b) { st.on = !!b; save(); var c = D.querySelector("#ml-seis [data-seison]"); if (c) c.checked = st.on; run(); }
  function mount() {
    var home = D.getElementById("ml-infra") || D.getElementById("ml-extra");
    if (!home) return false;
    if (D.getElementById("ml-seis")) return true;
    var d = D.createElement("div"); d.id = "ml-seis";
    d.innerHTML = '<label class="mlrow"><input type="checkbox" data-seison="1"' + (st.on ? " checked" : "") + '><span><b>Possible explosions (seismic)</b><i>Seismic events of the last 7 days (USGS, EMSC) that the network typed as a blast, or that happened in working hours, on a weekday and very shallow. Rebuilt every hour</i></span></label>' +
      '<p class="mlkey" id="seis-st"></p><p class="mlkey">' + esc(CAVEAT) + "</p>";
    home.hidden = false; home.appendChild(d);
    d.addEventListener("change", function (e) { var t = e.target; if (t.dataset && t.dataset.seison) setOn(t.checked); });
    panel();
    return true;
  }
  function start(n) {
    map = W.__asapMap;
    if (!map || !W.L || !mount()) { if (n < 160) setTimeout(function () { start(n + 1); }, 250); return; }
    if (!map.getPane("seispane")) { map.createPane("seispane"); map.getPane("seispane").style.zIndex = 655; }
    grp = L.layerGroup();
    D.addEventListener("visibilitychange", function () { if (!D.hidden && st.on) load(false); });
    if (st.on) run(); else panel();
  }
  W.OSAP_SEIS = { on: function () { return st.on; }, set: setOn, data: function () { return DATA; }, load: function () { load(true); }, layer: function () { return grp; } };
  start(0);
})();
