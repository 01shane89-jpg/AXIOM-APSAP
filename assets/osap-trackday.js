/* AXIOM OSAP · A day of military aircraft tracks (Map overlays > MASINT > "Military aircraft, last 24 h").
   - Data: trackday.json on the repository's live-air branch, rebuilt every sweep (about five minutes) by tools/refresh_air.mjs with
     tools/trackday_lib.mjs (trackday-v1), sealed for the owner and read through /locked/live-air/trackday.json.
   - What a line is: the positions ADS-B receivers reported for one aircraft that the aggregator database marks military, inside the
     Taiwan and Gulf areas, over the past 24 hours, joined in time order. Points are about five minutes apart; nothing is guessed in
     between, and a gap longer than 30 minutes breaks the line.
   - What it is not: every military flight. Many fly with ADS-B off, receivers are thin over open water, and an empty area means
     "not heard". Nothing inside an active war zone is kept (tools/warzones.json; tools, not targets).
   - Orbit and racetrack flags (from 17 Dec 2026): where the orbit finder (milpat, owner only) flagged an aircraft kept here, the
     file carries ac[hex].ev [{ k, t0, t1, lat, lon, r_km, src }]; each is drawn as a dashed ring and listed in the pop-up. The
     shape only, from the aircraft's own broadcasts: never a mission.
   - Off until switched on (localStorage "osap-trackday"); nothing is fetched until then.
   - OWNER-ONLY (tools/locked.mjs "trackday", docs/LOCKED_FEATURES.md; owner 16 Dec 2026 "Build it, owner-only"): this file and its
     data are sent to the owner only. Never grantable by name.
   API: window.OSAP_TRACKDAY { on(), set(bool), data(), load(), layer() } */
(function () {
  "use strict";
  if (/[?&](watchscan|wopen)=/.test(location.search)) return;
  var W = window, D = document;
  var URL_ = W.OSAP_TRACKDAY_URL || "locked/live-air/trackday.json", LSK = "osap-trackday", EVERY = 10 * 60e3, STALE = 45 * 60e3, BREAK_S = 1800;
  var st = { on: false }, DATA = null, ERR = "", busy = false, map = null, grp = null, timer = null;
  try { var v = JSON.parse(localStorage.getItem(LSK) || "null"); if (v) st.on = v.on === true; } catch (e) {}
  function save() { try { localStorage.setItem(LSK, JSON.stringify(st)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function zt(s) { var m = +s * 1000; return !isFinite(m) ? "" : W.OSAP_TIME && W.OSAP_TIME.dualT ? W.OSAP_TIME.dualT(m, { date: true }) : new Date(m).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function ago(m) { var x = Math.max(0, Math.round((Date.now() - m) / 60e3)); return x < 60 ? x + " min ago" : Math.floor(x / 60) + " h ago"; }
  var CAVEAT = "Only aircraft heard on ADS-B and marked military in the aggregator's database. Many fly with transponders off; no receivers means not heard. Not every flight.";
  var COL = { taiwan: "#7c3aed", gulf: "#b45309" }, ORB = "#d81b60";
  function evs(a) { return Array.isArray(a.ev) ? a.ev.filter(function (e) { return e && (e.k === "orbit" || e.k === "racetrack") && isFinite(e.lat) && isFinite(e.lon) && isFinite(e.t0) && isFinite(e.t1); }) : []; }
  function evLine(e) { return (e.k === "racetrack" ? "Long racetrack" : "Orbit") + " " + esc(zt(e.t0)) + (e.t1 > e.t0 ? " to " + esc(zt(e.t1)) : "") + ", within " + esc(e.r_km) + " km of " + esc((+e.lat).toFixed(2)) + ", " + esc((+e.lon).toFixed(2)) + (e.src ? " (" + esc(e.src) + ")" : ""); }

  function load(force) {
    if (busy) return; busy = true;
    fetch(URL_, { cache: force ? "no-store" : "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 404 ? "not published yet" : "HTTP " + r.status); return r.json();
    }).then(function (j) {
      if (!j || j.schema !== "osap-trackday/1" || !j.ac) throw new Error("unexpected file");
      DATA = j; ERR = "";
    }).catch(function (e) { ERR = String((e && e.message) || e); }).then(function () { busy = false; draw(); panel(); });
  }
  function segments(p) {
    var out = [], cur = [];
    for (var i = 0; i < p.length; i++) {
      if (cur.length && p[i][0] - p[i - 1][0] > BREAK_S) { out.push(cur); cur = []; }
      cur.push([p[i][1], p[i][2]]);
    }
    if (cur.length) out.push(cur);
    return out;
  }
  function label(hex, a) { return (a.cs || a.reg || hex.toUpperCase()) + (a.type ? " · " + a.type : ""); }
  function pop(hex, a) {
    var p = a.p, f = p[0], l = p[p.length - 1];
    return '<div class="pop"><b>' + esc(label(hex, a)) + "</b>" + (W.OSAP_CRAFTPIC ? W.OSAP_CRAFTPIC.slot({ reg: a.reg, type: a.type }) : "") +
      '<p class="obs" style="margin:4px 0">ICAO ' + esc(hex.toUpperCase()) + (a.reg ? " · registration " + esc(a.reg) : "") + " · area " + esc(a.area) + "</p>" +
      '<p class="obs" style="margin:4px 0">First heard ' + esc(zt(f[0])) + "<br>Last heard " + esc(zt(l[0])) + (l[3] != null ? " at " + esc(l[3]) + " ft" : "") + "<br>" + esc(p.length) + " positions</p>" +
      (evs(a).length ? '<p class="obs osap-locked-orbit" style="margin:4px 0;color:' + ORB + '"><b>Flagged by the orbit finder</b><br>' + evs(a).map(evLine).join("<br>") +
        '<br><span style="font-size:11px;opacity:.85">The shape only, from its own broadcasts: not a mission.</span></p>' : "") +
      '<p class="obs" style="margin:4px 0;font-size:11px">' + esc(CAVEAT) + " Rules " + esc(DATA.v) + ".</p></div>";
  }
  function draw() {
    if (!grp) return;
    grp.clearLayers();
    if (!st.on || !DATA) return;
    Object.keys(DATA.ac).forEach(function (hex) {
      var a = DATA.ac[hex]; if (!a || !Array.isArray(a.p) || !a.p.length) return;
      var c = COL[a.area] || "#374151", l = a.p[a.p.length - 1];
      segments(a.p).forEach(function (seg) {
        var line = seg.length > 1 ? L.polyline(seg, { pane: "trackdaypane", color: c, weight: 2, opacity: 0.85 }) : null;
        if (line) { line.bindPopup(function () { return pop(hex, a); }, { maxWidth: 340 }); line.bindTooltip(esc(label(hex, a)), { sticky: true }); grp.addLayer(line); }
      });
      evs(a).forEach(function (e) {
        var ring = L.circle([e.lat, e.lon], { pane: "trackdaypane", radius: Math.max(2, +e.r_km || 0) * 1000, color: ORB, weight: 1.5, opacity: 0.8, dashArray: "6 6", fill: false });
        ring.tdOrbit = hex; ring.bindPopup(function () { return pop(hex, a); }, { maxWidth: 340 }); ring.bindTooltip(esc(label(hex, a)) + " · " + (e.k === "racetrack" ? "long racetrack" : "orbit"), { sticky: true }); grp.addLayer(ring);
      });
      var m = L.circleMarker([l[1], l[2]], { pane: "trackdaypane", radius: 4, color: "#fff", weight: 1.5, fillColor: c, fillOpacity: 1 });
      m.bindPopup(function () { return pop(hex, a); }, { maxWidth: 340 });
      m.bindTooltip(esc(label(hex, a)) + " · last " + esc(zt(l[0])), { direction: "top" });
      grp.addLayer(m);
    });
  }
  function counts() {
    var n = { taiwan: 0, gulf: 0, orb: 0 };
    Object.keys(DATA.ac).forEach(function (h) { var a = DATA.ac[h]; if (a && a.area in n) n[a.area]++; if (a && evs(a).length) n.orb++; });
    return n;
  }
  function status() {
    if (!st.on) return "Off. Switch on to load.";
    if (ERR && !DATA) return "Could not load the file (" + esc(ERR) + ").";
    if (!DATA) return "Loading…";
    var b = DATA.built * 1000, n = counts();
    return (Date.now() - b > STALE ? '<b style="color:#c62828">Stale: not rebuilt since.</b> ' : "") + "Rebuilt " + esc(zt(DATA.built)) + " (" + esc(ago(b)) + "). " +
      "Heard in 24 h: <b>" + n.taiwan + "</b> military aircraft around Taiwan, <b>" + n.gulf + "</b> in the Gulf; <b>" + n.orb + "</b> flagged by the orbit finder (dashed rings)." +
      (DATA.orbits && DATA.orbits.used === false ? " Orbit finder not read this sweep (" + esc(DATA.orbits.why) + ")." : "") +
      (ERR ? " Last update failed (" + esc(ERR) + "); showing the previous one." : "");
  }
  function exportDay() {
    if (!DATA) return;
    var b = new Blob([JSON.stringify(DATA)], { type: "application/json" }), u = URL.createObjectURL(b), a = D.createElement("a");
    a.href = u; a.download = "osap-trackday-" + new Date(DATA.built * 1000).toISOString().slice(0, 16).replace(/[:T]/g, "") + "Z.json";
    D.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 2000);
  }
  function panel() {
    var s = D.getElementById("trackday-st"); if (s) s.innerHTML = status();
    var x = D.getElementById("trackday-x"); if (x) x.hidden = !(st.on && DATA);
    if (W.OSAP_LEGEND) W.OSAP_LEGEND.set("trackday", st.on ? "<h3>Military aircraft, last 24 h</h3>" +
      '<p class="mlkey" style="margin:2px 0"><span style="background:' + COL.taiwan + '"></span>Around Taiwan</p>' +
      '<p class="mlkey" style="margin:2px 0"><span style="background:' + COL.gulf + '"></span>The Gulf</p>' +
      '<p class="mlkey" style="margin:2px 0"><span style="background:none;border:2px dashed ' + ORB + ';border-radius:50%;width:9px;height:9px"></span>Flagged as an orbit or long racetrack (shape only)</p>' : "");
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
  function setOn(b) { st.on = !!b; save(); var c = D.querySelector("#ml-trackday [data-tdon]"); if (c) c.checked = st.on; run(); }
  function mount() {
    var home = D.getElementById("ml-infra") || D.getElementById("ml-extra");
    if (!home) return false;
    if (D.getElementById("ml-trackday")) return true;
    var d = D.createElement("div"); d.id = "ml-trackday";
    d.innerHTML = '<label class="mlrow"><input type="checkbox" data-tdon="1"' + (st.on ? " checked" : "") + '><span><b>Military aircraft, last 24 h</b><i>Tracks of aircraft marked military that ADS-B receivers heard around Taiwan and in the Gulf over the past day. Rebuilt about every five minutes</i></span></label>' +
      '<p class="mlkey" id="trackday-st"></p><p class="mlkey">' + esc(CAVEAT) + '</p><p class="mlkey"><button type="button" class="btn" id="trackday-x" hidden>Export the day (JSON)</button></p>';
    home.hidden = false; home.appendChild(d);
    d.addEventListener("change", function (e) { var t = e.target; if (t.dataset && t.dataset.tdon) setOn(t.checked); });
    d.addEventListener("click", function (e) { if (e.target && e.target.id === "trackday-x") exportDay(); });
    panel();
    return true;
  }
  function start(n) {
    map = W.__asapMap;
    if (!map || !W.L || !mount()) { if (n < 160) setTimeout(function () { start(n + 1); }, 250); return; }
    if (!map.getPane("trackdaypane")) { map.createPane("trackdaypane"); map.getPane("trackdaypane").style.zIndex = 654; }
    grp = L.layerGroup();
    D.addEventListener("visibilitychange", function () { if (!D.hidden && st.on) load(false); });
    if (st.on) run(); else panel();
  }
  W.OSAP_TRACKDAY = { on: function () { return st.on; }, set: setOn, data: function () { return DATA; }, load: function () { load(true); }, layer: function () { return grp; } };
  start(0);
})();
