/* AXIOM OSAP · Live drones: drones and other military aircraft broadcasting ADS-B, as a Layers-menu overlay on every tab.
   Data: drones.json on the repository's live-drones branch, written every two minutes by tools/refresh_drones.mjs
   (.github/workflows/refresh-drones.yml) from the free, keyless community aggregators adsb.lol (primary, ODbL) and adsb.fi
   (fallback). The aggregators send no CORS headers, so the page cannot read them directly; raw.githubusercontent.com can be.
   Every item is a position the aircraft itself broadcast, passed on as reported: not verified, not an identification, and not
   every drone in the air (most military drones fly with ADS-B off; small drones on Remote ID are in no public feed).
   A drone is flagged only on a stated reason (type code, emitter category, type description or call sign), shown in its pop-up.
   Read-only: it never adds a record. Loaded off; nothing is fetched until a switch is turned on. */
(function () {
  "use strict";
  var W = window, D = document;
  var URL_ = "https://raw.githubusercontent.com/01shane89-jpg/AXIOM-APSAP/live-drones/drones.json", ORBITS_URL = "locked/live-drones/orbits.json", PROOF_URL = "locked/live-drones/orbits-proof.json", PROOF = null, ORB_NO = false;
  var EVERY = 60e3, STALE = 20 * 60e3, LSK = "osap-air";
  var ON = lsGet() || { uav: false, mil: false }, DATA = null, ERR = "", FP = {}, map = null, grp = null, timer = null, busy = false, M = {};

  function lsGet() { try { return JSON.parse(localStorage.getItem(LSK) || "null"); } catch (e) { return null; } }
  function lsSet() { try { localStorage.setItem(LSK, JSON.stringify(ON)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { return /^https:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function zt(ms) { return W.OSAP_TIME && W.OSAP_TIME.dualT ? W.OSAP_TIME.dualT(ms, { date: true }) : new Date(ms).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function ago(ms) { var m = Math.max(0, Math.round((Date.now() - ms) / 60e3)); return m < 1 ? "under a minute ago" : m < 60 ? m + " min ago" : m < 2880 ? Math.floor(m / 60) + " h" + (m % 60 ? " " + m % 60 + " min" : "") + " ago" : Math.round(m / 1440) + " days ago"; }
  function mgrs(lat, lon) { try { return W.MGRS_OF ? W.MGRS_OF(lat, lon) : ""; } catch (e) { return ""; } }
  function sha256(s) {
    if (!(W.crypto && crypto.subtle && W.TextEncoder)) return Promise.resolve("");
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)).then(function (b) {
      return Array.prototype.map.call(new Uint8Array(b), function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
    });
  }
  // the fixed field list the fingerprint covers, so a changed report shows
  function canon(a) { return [a.hex, a.cs, a.reg, a.t, a.lat, a.lon, a.alt, a.gs, a.trk, a.pos_ms, a.src, (a.why || []).join("|")].join("␟"); }

  function load(force) {
    if (busy) return; busy = true;
    // raw.githubusercontent.com keeps each file for up to five minutes whatever the query, so a new file shows within about 5 min
    var u = URL_;
    var ctl = W.AbortController ? new AbortController() : null, t = setTimeout(function () { if (ctl) ctl.abort(); }, 20000);
    fetch(u, ctl ? { signal: ctl.signal, cache: force ? "no-store" : "default" } : {}).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status); return r.json();
    }).then(function (j) {
      clearTimeout(t);
      if (!j || j.schema !== "osap-live-air/1" || !Array.isArray(j.ac)) throw new Error("unexpected file");
      return Promise.all(j.ac.map(function (a) { return sha256(canon(a)).then(function (h) { FP[a.hex] = h; }); })).then(orbits).then(function () { DATA = j; ERR = ""; });
      /* the orbit and racetrack finder is locked (tools/locked.mjs): served by netlify/edge-functions/osap-locked.js to the owner
         and to an account granted it by name (404 for everyone else; the server decides). Asked for by a signed-in page; after a
         404 this page stops asking until it is reloaded */
      function orbits() {
        var T = W.OSAP_TIER, mine = T && T.owner && T.owner();
        if (!mine && (ORB_NO || !(T && T.signedIn && T.signedIn()))) return null;
        return fetch(ORBITS_URL, { cache: "no-store", credentials: "same-origin" }).then(function (r) { if (r.status === 404 && !mine) ORB_NO = true; return r.ok ? r.json() : null; }).then(function (o) {
          if (o && o.schema === "osap-orbits/1" && o.pat) j.ac.forEach(function (a) { if (o.pat[a.hex]) a.pat = o.pat[a.hex]; });
        }, function () {}).then(function () {
          // planted case (tools/milpat_proof.mjs): recorded orbits replayed through today's rule each run, red if not flagged
          return fetch(PROOF_URL, { cache: "no-store", credentials: "same-origin" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (p) {
            PROOF = p && p.schema === "osap-milpat-proof/1" ? p : null;
          }, function () {});
        });
      }
    }).catch(function (e) {
      clearTimeout(t); ERR = e && e.name === "AbortError" ? "no answer in 20 s" : String(e && e.message || e);
    }).then(function () { busy = false; draw(); panel(); });
  }

  function kindOf(a) { return a.why ? "uav" : a.rotor ? "rw" : "fw"; }
  var NAME = { uav: "Drone (unmanned aircraft)", fw: "Military aircraft", rw: "Military helicopter" }, ORB = "#6a1b9a";
  function shown(a) { var k = kindOf(a); return (k === "uav" ? ON.uav : ON.mil) && Date.now() - a.pos_ms <= STALE; }
  // milpat-v2 flags an orbit (within 90 km of one point) or a long racetrack (up to 300 km, coming back on itself)
  function hasPat(a) { return !!(a.pat && (a.pat.k === "orbit" || a.pat.k === "racetrack") && Array.isArray(a.pat.c)); }
  function orbiting() { return DATA ? DATA.ac.filter(function (a) { return hasPat(a) && shown(a); }) : []; }
  function pop(a) {
    var s = DATA.sources[a.src] || {}, k = kindOf(a), track = safeUrl(String(s.track || "").replace("{hex}", encodeURIComponent(a.hex)));
    var alt = a.alt === "ground" ? "on the ground" : a.alt != null ? a.alt.toLocaleString() + " ft (barometric)" : "not sent";
    return '<div class="pop airpop"><b>' + esc(NAME[k]) + (a.cs ? " · " + esc(a.cs) : "") + "</b>" +
      '<p class="obs" style="margin:4px 0">' +
        (a.t ? "Type " + esc(a.t) + (a.desc ? " (" + esc(a.desc) + ")" : "") + "<br>" : "") +
        (a.reg ? "Registration " + esc(a.reg) + "<br>" : "") +
        "ICAO address " + esc(a.hex.toUpperCase()) + (a.sqk ? " · squawk " + esc(a.sqk) : "") + "<br>" +
        "Altitude " + esc(alt) + (a.gs != null ? " · " + esc(a.gs) + " kt" : "") + (a.trk != null ? " · heading " + esc(("00" + a.trk).slice(-3)) + "°" : "") + "<br>" +
        "Position " + esc(a.lat.toFixed(4) + ", " + a.lon.toFixed(4)) + (mgrs(a.lat, a.lon) ? " · MGRS " + esc(mgrs(a.lat, a.lon)) : "") + "<br>" +
        "Reported " + esc(zt(a.pos_ms)) + " (" + esc(ago(a.pos_ms)) + ")" + (a.mlat ? " · placed by receiver timing (MLAT)" : "") + "</p>" +
      (a.why ? '<p class="obs" style="margin:4px 0">Shown as a drone because of: ' + esc(a.why.join("; ")) + ".</p>" : "") +
      (hasPat(a) ? '<p class="obs osap-locked-orbit" style="margin:4px 0;color:' + ORB + '"><b>Flying ' + (a.pat.k === "racetrack" ? "a long racetrack" : "an orbit") + "</b>: turned " + esc(Math.abs(a.pat.turn)) + "° " + (a.pat.turn > 0 ? "clockwise" : "anticlockwise") +
        " in " + esc(a.pat.min) + " min, staying within " + esc(a.pat.km) + " km of one point (dashed ring)" + (a.pat.k === "racetrack" && a.pat.back != null ? " and coming back within " + esc(a.pat.back) + " km of where that stretch began" : "") + "." + (a.pat.role ? " " + esc(a.t) + " is a " + esc(a.pat.role) + "." : "") +
        '<br><span style="font-size:11px;color:inherit;opacity:.85">Common for surveillance, refuelling tracks, airborne early warning and holding. Trainer types and low circuits at airports are not flagged. The shape only, from its own broadcast positions: not a mission. Rules ' + esc(a.pat.rules) + ".</span></p>" : "") +
      '<p class="obs" style="margin:4px 0">Source: ' + (track ? '<a href="' + esc(track) + '" target="_blank" rel="noopener noreferrer">' + esc(s.name || "") + " live track</a>" : esc(s.name || "")) +
        " (" + esc(s.licence || "") + (s.nc ? ", non-commercial source" : "") + ")</p>" +
      '<p class="obs" style="font-size:10.5px">A position the aircraft broadcast, relayed by volunteer receivers. Reported, not verified, and not an identification. Record fingerprint ' +
        esc((FP[a.hex] || "").slice(0, 16)) + "&hellip;</p></div>";
  }

  function draw() {
    if (!map || !grp) return;
    grp.clearLayers(); M = {};
    var any = ON.uav || ON.mil;
    if (!any || !DATA) { legend(); return; }
    var sym = typeof W.osapSym === "function";
    DATA.ac.forEach(function (a) {
      var k = kindOf(a);
      if (k === "uav" ? !ON.uav : !ON.mil) return;
      if (Date.now() - a.pos_ms > STALE) return;
      var orb = hasPat(a);
      if (a.tr && a.tr.length > 1) grp.addLayer(L.polyline(a.tr.map(function (p) { return [p[0], p[1]]; }), { pane: orb ? "orbpane" : "airpane", color: orb ? ORB : k === "uav" ? "#b8860b" : "#607d8b", weight: orb ? 2.5 : 2, opacity: 0.8, dashArray: "4 4", interactive: false }));
      if (orb) { var ring = L.circle(a.pat.c, { pane: "orbpane", radius: Math.max(2, a.pat.km) * 1000, color: ORB, weight: 1.5, opacity: 0.7, dashArray: "6 6", fill: false, interactive: false }); ring.orbit = a.hex; grp.addLayer(ring); }
      var ic = sym ? W.osapSym("air_" + k, { text: k === "uav" ? a.cs || a.t || "" : "" }) : null;
      var m = ic ? L.marker([a.lat, a.lon], { icon: ic, pane: "airpane", keyboard: false, title: (a.cs || a.hex) + (a.t ? " " + a.t : "") })
        : L.circleMarker([a.lat, a.lon], { pane: "airpane", radius: k === "uav" ? 7 : 5, color: "#fff", weight: 1.5, fillColor: k === "uav" ? "#b8860b" : "#607d8b", fillOpacity: 0.95,
            lgk: "air:" + k, lgl: NAME[k] + ", live ADS-B position" });
      m.bindPopup(pop(a), { maxWidth: 330 });
      grp.addLayer(m); M[a.hex] = m;
    });
    legend();
  }
  function legend() {
    if (!W.OSAP_LEGEND) return;
    if (!(ON.uav || ON.mil)) { W.OSAP_LEGEND.set("air", ""); return; }
    W.OSAP_LEGEND.set("air", "<h3>Live aircraft (ADS-B)</h3>" +
      '<p class="mlkey" style="margin:2px 0"><span style="background:none;border-top:2px dashed #b8860b;height:0;vertical-align:middle"></span>Drone track, past hour' +
      (ON.mil ? ' <span style="background:none;border-top:2px dashed #607d8b;height:0;vertical-align:middle"></span>Military aircraft track' : "") + "</p>" +
      (DATA ? (function (b, old) {
        return '<p class="mlkey" style="margin:2px 0' + (old ? ";color:#c62828;font-weight:600" : "") + '">' + (old ? "Stale: " : "") + "data " + esc(ago(b).replace(" ago", "")) + " old (updated " + esc(zt(b)) + ").</p>";
      })(Date.parse(DATA.built), Date.now() - Date.parse(DATA.built) > STALE) : '<p class="mlkey" style="margin:2px 0">Loading…</p>') +
      (orbiting().length ? '<p class="mlkey osap-locked-orbit" style="margin:2px 0"><span style="background:none;border:2px dashed ' + ORB + ';border-radius:50%;width:9px;height:9px"></span>Flying an orbit or long racetrack (shape only)</p>' : "") +
      '<p class="mlkey" style="margin:2px 0">Only aircraft broadcasting ADS-B.</p>');
  }

  function status() {
    if (ERR && !DATA) return "Could not load the live file (" + esc(ERR) + ").";
    if (!DATA) return (ON.uav || ON.mil) ? "Loading…" : "Off. Switch on to load.";
    var b = Date.parse(DATA.built), old = Date.now() - b > STALE;
    var n = DATA.ac.filter(function (a) { return a.why && Date.now() - a.pos_ms <= STALE; }).length, mil = DATA.ac.filter(function (a) { return !a.why && Date.now() - a.pos_ms <= STALE; }).length;
    var failed = (DATA.status || []).filter(function (s) { return !s.ok; }).map(function (s) { return s.src + " " + s.q; });
    return (old ? '<b style="color:#c62828">Stale:</b> ' : "") + "Updated " + esc(zt(b)) + " (" + esc(ago(b)) + "). " +
      n + " drone" + (n === 1 ? "" : "s") + " and " + mil + " other military aircraft broadcasting worldwide" +
      (DATA.nopos && DATA.nopos.length ? "; " + DATA.nopos.length + " more drone" + (DATA.nopos.length === 1 ? "" : "s") + " heard without a position" : "") + "." +
      (orbiting().length ? ' <b class="osap-locked-orbit">' + orbiting().length + ' flying an orbit or racetrack now.</b>' : "") +
      (failed.length ? " Not answering this time: " + esc(failed.join(", ")) + "." : "") + (ERR ? " Last update failed (" + esc(ERR) + "); showing the previous one." : "");
  }
  // owner only: when the orbit finder last proved it can still fire (tools/milpat_proof.mjs, sealed orbits-proof.json)
  function proofLine() {
    if (!PROOF || !ON.mil) return "";
    var last = Date.parse(PROOF.last_ok), ran = Date.parse(PROOF.ran), n = Array.isArray(PROOF.cases) ? PROOF.cases.length : 0;
    var when = isFinite(last) ? "<b>Orbit finder last proved able to fire on " + esc(zt(last)) + "</b>" : "<b>Orbit finder not yet proved able to fire.</b>";
    var why = " " + n + " recorded military flight" + (n === 1 ? "" : "s") + " (" + esc((PROOF.cases || []).map(function (c) { return (c.region || c.id) + (c.orbits ? ", " + (c.flag_label || "orbit") : "") + (c.controls ? ", " + (c.quiet_label || "straight flight") : ""); }).join("; ")) +
      ") are replayed through today's rule each run: each orbit or racetrack must be flagged, each straight flight or training circuit must not, or the job goes red.";
    var body = PROOF.ok ? when + "." + why : '<b style="color:#c62828">The orbit finder\'s planted case failed at ' + esc(isFinite(ran) ? zt(ran) : "the last run") + ": " + esc(PROOF.why || "no flag") +
      ". No orbits on the map may mean a broken rule, not empty skies.</b> " + when + "." + why;
    return '<p class="mlkey osap-locked-orbit" id="air-proof" style="margin:4px 0">' + body + "</p>";
  }
  function listHtml() {
    if (!DATA) return proofLine();
    var d = ON.uav ? DATA.ac.filter(function (a) { return a.why && Date.now() - a.pos_ms <= STALE; }) : [];
    // orbiting: reconnaissance, early warning, patrol and tanker types first, trainers last
    var o = orbiting().sort(function (a, b) { var r = function (x) { return !x.pat.role ? 1 : /trainer/.test(x.pat.role) ? 2 : 0; }; return r(a) - r(b) || b.pat.min - a.pat.min; });
    var li = function (a, extra) { return '<li><button type="button" data-airgo="' + esc(a.hex) + '">' + esc(a.cs || a.hex.toUpperCase()) + (a.t ? " · " + esc(a.t) : "") + (extra || "") + " · " + esc(ago(a.pos_ms)) + "</button></li>"; };
    return (d.length ? '<ul class="airlist">' + d.map(function (a) { return li(a); }).join("") + "</ul>" : "") +
      (o.length ? '<p class="mlkey osap-locked-orbit" style="margin:4px 0 0"><b>Flying an orbit or racetrack now</b></p><ul class="airlist airorb osap-locked-orbit">' + o.slice(0, 12).map(function (a) { return li(a, " · " + Math.abs(a.pat.turn) + "° in " + a.pat.min + " min"); }).join("") + "</ul>" : "") +
      proofLine();
  }
  function panel() {
    var st = D.getElementById("air-st"), li = D.getElementById("air-list");
    if (st) st.innerHTML = status();
    if (li) li.innerHTML = listHtml();
  }
  function mount() {
    var ex = W.ASAP_MAPLAYERS && W.ASAP_MAPLAYERS.panel && W.ASAP_MAPLAYERS.panel();
    if (!ex) return false;
    if (D.getElementById("ml-air")) return true;
    var d = D.createElement("div"); d.id = "ml-air";
    d.innerHTML = '<div class="mlh">Live aircraft</div>' +
      '<label class="mlrow"><input type="checkbox" data-air="uav"' + (ON.uav ? " checked" : "") + '><span><b>Drones in the air</b><i>Unmanned aircraft broadcasting ADS-B, from adsb.lol. Refreshed every 2 minutes; positions reach the map a few minutes late</i></span></label>' +
      '<label class="mlrow"><input type="checkbox" data-air="mil"' + (ON.mil ? " checked" : "") + '><span><b>Other military aircraft</b><i>Aircraft the aggregators list as military, same feed</i></span></label>' +
      '<p class="mlkey" id="air-st"></p><div id="air-list"></div>' +
      '<p class="mlkey">Only aircraft that broadcast ADS-B appear. Most military drones fly with it switched off, and small drones (Remote ID) are in no public feed, so an empty map does not mean no drones. Positions are reported, not verified.</p>';
    ex.appendChild(d);
    d.addEventListener("change", function (e) {
      var k = e.target.dataset && e.target.dataset.air; if (!k) return;
      ON[k] = e.target.checked; lsSet(); run();
    });
    d.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-airgo]"); if (!b) return;
      var m = M[b.getAttribute("data-airgo")]; if (!m || !map) return;
      map.setView(m.getLatLng(), Math.max(map.getZoom(), 7)); m.openPopup();
    });
    panel();
    return true;
  }
  function run() {
    var any = ON.uav || ON.mil;
    if (any) {
      if (!map.hasLayer(grp)) grp.addTo(map);
      if (!DATA) load();
      if (!timer) timer = setInterval(function () { if (!D.hidden) load(); }, EVERY);
    } else {
      if (map.hasLayer(grp)) map.removeLayer(grp);
      if (timer) { clearInterval(timer); timer = null; }
    }
    draw(); panel();
  }
  function start(n) {
    map = W.__asapMap;
    if (!map || !W.L || !mount()) { if (n < 80) setTimeout(function () { start(n + 1); }, 250); return; }
    var css = D.createElement("style");
    css.textContent = "#ml-air .airlist{list-style:none;margin:2px 0 6px;padding:0}#ml-air .airlist button{font:inherit;font-size:12px;background:none;border:0;padding:2px 0;color:var(--accent,#1d5a86);text-decoration:underline;cursor:pointer;text-align:left}";
    D.head.appendChild(css);
    if (!map.getPane("airpane")) { map.createPane("airpane"); map.getPane("airpane").style.zIndex = 664; }
    /* orbit rings and tracks (owner-only orbit finder) in their own pane, so a QA screenshot can leave them out (assets/osap-tier.js) */
    if (!map.getPane("orbpane")) { map.createPane("orbpane"); map.getPane("orbpane").style.zIndex = 663; }
    grp = L.layerGroup();
    D.addEventListener("visibilitychange", function () { if (!D.hidden && (ON.uav || ON.mil)) load(); });
    if (ON.uav || ON.mil) run();
  }
  W.OSAP_AIR = { reload: function () { load(true); }, data: function () { return DATA; } };
  start(0);
})();
