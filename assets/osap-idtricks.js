/* AXIOM OSAP · Identity tricks: aircraft and ships whose ID or position does not add up (Map overlays > MASINT > "Identity tricks
   (spoofing)"). Rules "idtrick-v4" in tools/idtricks_lib.mjs (owner 16 Dec 2026, idea 2 of 7: "Spoofing is the more common way
   to hide now").
   - Data: ids.json on the live-air branch (tools/refresh_air.mjs, every sweep) and on the live-ais branch
     (tools/refresh_darkships.mjs, every sweep), both sealed for the owner and read through /locked/live-air/ids.json and
     /locked/live-ais/ids.json.
   - What a marker is: one reported event of the last 72 hours. Two places at once (two markers joined by a dotted line): the same
     ICAO address or MMSI at two positions too far apart for the seconds between them. Impossible jump (aircraft; ships' jumps
     stay in Ships gone quiet): a move between two sweeps faster than any aircraft flies. Call sign changed in the air, with a
     closer look (owner 1 Jan 2027): five checks (other aircraft using the call sign, position, signal gap, turn, fit with the
     operator and aircraft), each with its numbers; most changes are ordinary and say so. Same call sign from a new address. Ship
     renamed or IMO changed on the same MMSI. One IMO sent from two MMSIs.
   - What it is not: proof of spoofing, or of anything. Each pop-up gives the possible reasons, not ranked, and the sources that
     reported each position. A watched ID in the owner's Dark fleet is marked so.
   - The planted case (a made-up aircraft and ship doing each trick) must fire in every job run; when it did not, the events are
     not shown and the row says so.
   - Off until switched on (localStorage "osap-idtricks", which also keeps the "only call sign changes that stand out"); nothing is fetched until then.
   - OWNER-ONLY (tools/locked.mjs "idtricks", not grantable): this file and its data are sent to the owner only.
   API: window.OSAP_IDTRICKS { on(), set(bool), data(), load(), layer(), list() } */
(function () {
  "use strict";
  if (/[?&](watchscan|wopen)=/.test(location.search)) return;
  var W = window, D = document;
  var URLS = W.OSAP_IDTRICKS_URLS || { air: "locked/live-air/ids.json", sea: "locked/live-ais/ids.json" }, LSK = "osap-idtricks", EVERY = 10 * 60e3, STALE = 3 * 36e5;
  var st = { on: false, odd: false }, DATA = { air: null, sea: null }, ERR = { air: "", sea: "" }, busy = 0, map = null, grp = null, timer = null;
  try { var v = JSON.parse(localStorage.getItem(LSK) || "null"); if (v) { st.on = v.on === true; st.odd = v.odd === true; } } catch (e) {}
  function save() { try { localStorage.setItem(LSK, JSON.stringify(st)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function zt(s) { var m = s * 1000; return !isFinite(m) ? "" : W.OSAP_TIME && W.OSAP_TIME.dualT ? W.OSAP_TIME.dualT(m, { date: true }) : new Date(m).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function ago(m) { var x = Math.max(0, Math.round((Date.now() - m) / 60e3)); return x < 60 ? x + " min ago" : x < 2880 ? Math.floor(x / 60) + " h ago" : Math.round(x / 1440) + " days ago"; }
  function grid(la, lo) { try { var g = W.OSAP_GEO && W.OSAP_GEO.mgrs(la, lo, 2); if (g) return g; } catch (e) {} return (+la).toFixed(3) + ", " + (+lo).toFixed(3); }
  var TITLE = { two_places: "Same ID in two places at once", jump: "Impossible jump", cs_change: "Call sign changed in the air", hex_change: "Same call sign, new address", id_change: "Ship's name or IMO changed", imo_two_mmsi: "One IMO from two MMSIs" };
  var COL = { two_places: "#b91c1c", jump: "#7c3aed", cs_change: "#c2410c", hex_change: "#be185d", id_change: "#0f766e", imo_two_mmsi: "#1d4ed8" };
  var CAVEAT = "Reported positions and identities, not verified. A pointer, not a finding: none of the possible reasons is proof of anything.";

  var CHECK = { id: "Other aircraft", track: "Position", gap: "Signal gap", turn: "Turn", fit: "Fits the aircraft" };
  var ANS = { odd: "Stands out", ok: "Ordinary", none: "Not checked" };
  function looked(e) { return e.k === "cs_change" && Array.isArray(e.look) ? e.look.filter(function (l) { return Array.isArray(l) && CHECK[l[0]]; }) : null; }
  function odds(e) { return (looked(e) || []).filter(function (l) { return l[1] === "odd"; }); }
  function title(e) { return e.k === "cs_change" && e.mix ? "Call sign mixed up by a receiver (likely)" : TITLE[e.k] || e.k; }
  // one line for the list; "" for other kinds of event
  function lookLine(e) {
    if (e.k !== "cs_change") return "";
    var l = looked(e), o = odds(e);
    return !l ? "no closer look (older event)" : o.length ? "stands out: " + o.map(function (x) { return CHECK[x[0]].toLowerCase(); }).join(", ") : e.mix ? "most likely " + String(e.mix.id || "").toUpperCase() + "'s call sign" : "nothing stands out";
  }
  function lookTable(e) {
    var l = looked(e); if (!l) return "";
    return '<div class="idlook"><b>Closer look: ' + (odds(e).length ? odds(e).length + " of " + l.length + " checks stand out" : "nothing stands out") + "</b>" + l.map(function (x) {
      var a = ANS[x[1]] ? x[1] : "none";
      return '<div class="idl-' + a + '"><span>' + esc(CHECK[x[0]]) + "</span><span><b>" + ANS[a] + ".</b> " + esc(x[2]) + "</span></div>";
    }).join("") + "</div>";
  }
  function proofOk(d) { return !!(d && d.proof && d.proof.ok); }
  function load(force) {
    if (busy) return;
    ["air", "sea"].forEach(function (k) {
      busy++;
      fetch(URLS[k], { cache: force ? "no-store" : "no-cache" }).then(function (r) {
        if (!r.ok) throw new Error(r.status === 404 ? "not published yet" : "HTTP " + r.status); return r.json();
      }).then(function (j) {
        if (!j || j.schema !== "osap-idtricks/1" || !Array.isArray(j.events)) throw new Error("unexpected file");
        DATA[k] = j; ERR[k] = "";
      }).catch(function (e) { ERR[k] = String((e && e.message) || e); }).then(function () { busy--; draw(); panel(); });
    });
  }
  function list() {
    var out = [];
    ["air", "sea"].forEach(function (k) { var d = DATA[k]; if (proofOk(d)) d.events.forEach(function (e) { if (!st.odd || e.k !== "cs_change" || odds(e).length) out.push(e); }); });
    return out.sort(function (a, b) { return b.t - a.t; });
  }
  function watched(e) {
    var F = W.OSAP_DARKFLEET; if (!F || !F.ready || !F.ready()) return null;
    var k = e.kind + ":" + e.id, en = F.entries().filter(function (x) { return x.key === k; })[0];
    return en || null;
  }
  function who(e) {
    return e.kind === "air" ? esc(e.cs || e.id.toUpperCase()) + (e.type ? " · " + esc(e.type) : "") + ' <span style="color:var(--muted,#56626f)">(' + esc(e.id.toUpperCase()) + ")</span>"
      : esc(e.name || "MMSI " + e.id) + ' <span style="color:var(--muted,#56626f)">(MMSI ' + esc(e.id) + (e.imo ? ", IMO " + esc(e.imo) : "") + ")</span>";
  }
  function at(p, lab) { return Array.isArray(p) ? lab + " " + esc(grid(p[0], p[1])) + " at " + esc(zt(p[2])) + (p[3] ? " (" + esc(p[3]) + ")" : "") : ""; }
  function what(e) {
    if (e.k === "two_places") return "<b>" + esc(e.kind === "air" ? e.nm + " nm" : e.km + " km") + " apart within " + esc(e.dt_s) + " s</b><br>" + at(e.a, "Reported at") + "<br>" + at(e.b, "and at");
    if (e.k === "jump") return "<b>" + esc(e.nm) + " nm in " + esc(Math.round(e.dt_s / 60)) + " min (" + esc(e.kt) + " kt)</b>: faster than any aircraft flies" + (e.from && e.to ? "<br>Call sign also changed: <b>" + esc(e.from) + " became " + esc(e.to) + "</b>" : "") + "<br>" + at(e.a, "From") + "<br>" + at(e.b, "to");
    if (e.k === "cs_change") return "<b>" + esc(e.from) + " became " + esc(e.to) + "</b> at " + esc(Math.round(e.alt).toLocaleString("en-US")) + " ft, " + esc(Math.round(e.dt_s / 60)) + " min between reports<br>" + at(e.b, "At") + lookTable(e);
    if (e.k === "hex_change") return "<b>" + esc(String(e.was || "").toUpperCase()) + (e.was_type ? " (" + esc(e.was_type) + ")" : "") + " stopped, " + esc(e.id.toUpperCase()) + " appeared</b> with the same call sign " + esc(Math.round(e.dt_s / 60)) +
      " min later, " + esc(e.off_nm) + " nm from where the first should have been<br>" + at(e.a, "Last heard") + "<br>" + at(e.b, "New address at");
    if (e.k === "id_change") return (e.changes || []).map(function (c) { return "<b>" + esc(c[0] === "imo" ? "IMO" : "Name") + " " + esc(c[1]) + " became " + esc(c[2]) + "</b>"; }).join("<br>") +
      "<br>Earlier identity last sent " + esc(zt(e.since)) + "<br>" + at(e.b, "Now at");
    if (e.k === "imo_two_mmsi") return "<b>IMO " + esc(e.imo) + "</b> also sent from MMSI " + (e.others || []).map(function (o) { return esc(o[0]) + " (" + esc(zt(o[1])) + ")"; }).join(", ") + "<br>" + at(e.b, "Now at");
    return "";
  }
  // hand the flag to the Dark fleet register (assets/osap-darkfleet.js) in the shape it keeps; nothing is added without the owner's press and reason
  function fleetBtn(e, d) {
    var F = W.OSAP_DARKFLEET, p = pt(e.b) || pt(e.a); if (!F || !F.popButton || !p) return "";
    var ev = { last_t: e.t, lat: p[0], lon: p[1], desc: "Identity trick: " + title(e) + (odds(e).length ? " (" + lookLine(e).replace("stands out: ", "") + ")" : "") };
    if (e.kind === "air") { ev.hex = e.id; if (e.cs) ev.cs = e.cs; if (e.type) ev.type = e.type; if (e.alt) ev.alt = e.alt; }
    else { ev.mmsi = e.id; if (e.name) ev.name = e.name; }
    return F.popButton(ev, e.kind, { src: { file: (e.kind === "air" ? "live-air" : "live-ais") + "/ids.json", rules: (d && d.rules) || "idtrick-v4", built: (d && d.built) || "" } });
  }
  function pop(e) {
    var d = DATA[e.kind], en = watched(e);
    return '<div class="pop idpop"><b>' + esc(title(e)) + ": " + who(e) + "</b>" + (e.kind === "air" && W.OSAP_CRAFTPIC ? W.OSAP_CRAFTPIC.slot({ type: e.type }) : "") +
      '<p class="obs" style="margin:4px 0">' + what(e) + "</p>" +
      (en ? '<p class="obs" style="margin:4px 0"><b>In your Dark fleet</b> (' + esc(en.status) + ").</p>" : "") + fleetBtn(e, d) +
      '<p class="obs" style="margin:4px 0;font-size:11px">Possible reasons, not ranked: ' + esc(((d && d.reasons) || {})[e.k] || "") + ". " + esc(CAVEAT) + " Rules " + esc(d && d.rules) + ".</p></div>";
  }
  function pt(p) { return Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]) ? [p[0], p[1]] : null; }
  function draw() {
    if (!grp) return;
    grp.clearLayers();
    if (!st.on) return;
    list().forEach(function (e) {
      var a = pt(e.a), b = pt(e.b), c = COL[e.k] || "#334155";
      if (a && b) { var ln = L.polyline([a, b], { pane: "idtpane", color: c, weight: 2, dashArray: "2 6", opacity: 0.9 }); ln.idt = "line"; grp.addLayer(ln); }
      [a, b].forEach(function (p, i) {
        if (!p || (i === 0 && e.k !== "two_places")) return;
        var m = L.circleMarker(p, { pane: "idtpane", radius: 7, color: c, weight: 3, fillColor: "#fff", fillOpacity: 0.8, opacity: looked(e) && !odds(e).length ? 0.45 : 1 });
        m.idt = e.k; m.bindPopup(function () { return pop(e); }, { maxWidth: 360 });
        m.bindTooltip(esc(title(e)) + " · " + esc(e.kind === "air" ? e.cs || e.id.toUpperCase() : e.name || e.id), { direction: "top" });
        grp.addLayer(m);
      });
    });
  }
  function status() {
    if (!st.on) return "Off. Switch on to load.";
    var parts = [];
    [["air", "Aircraft"], ["sea", "Ships"]].forEach(function (x) {
      var d = DATA[x[0]];
      if (!d) { parts.push(x[1] + ": " + (ERR[x[0]] ? "could not load (" + esc(ERR[x[0]]) + ")" : "loading…")); return; }
      var b = Date.parse(d.built), n = Object.keys(d.counts || {}).reduce(function (t, k) { return t + d.counts[k]; }, 0);
      if (!proofOk(d)) { parts.push("<b>" + x[1] + ": the planted case did not fire in the last run, so its events are not shown</b> (the rule may be broken)"); return; }
      parts.push((Date.now() - b > STALE ? '<b style="color:#c62828">Stale.</b> ' : "") + x[1] + ": <b>" + esc(n) + "</b> in 72 h, rebuilt " + esc(ago(b)));
    });
    return parts.join(". ") + ".";
  }
  function panel() {
    var s = D.getElementById("idt-st"); if (s) s.innerHTML = status();
    var l = D.getElementById("idt-list");
    if (l) l.innerHTML = st.on ? list().slice(0, 12).map(function (e, i) {
      return '<button type="button" class="idtrow" data-idtgo="' + i + '"><span class="idtsw" style="border-color:' + (COL[e.k] || "#334155") + '"></span><b>' + esc(title(e)) + "</b> · " + who(e) + "<i>" + esc(zt(e.t)) + (lookLine(e) ? " · " + esc(lookLine(e)) : "") + (watched(e) ? " · in your Dark fleet" : "") + "</i></button>";
    }).join("") : "";
    if (W.OSAP_LEGEND) W.OSAP_LEGEND.set("idtricks", st.on ? "<h3>Identity tricks</h3>" + Object.keys(TITLE).map(function (k) {
      return '<p class="mlkey" style="margin:2px 0"><span style="background:#fff;border:3px solid ' + COL[k] + ';border-radius:50%;box-sizing:border-box"></span>' + esc(TITLE[k]) + "</p>";
    }).join("") : "");
  }
  function go(i) {
    var e = list()[i]; if (!e || !map) return;
    var p = pt(e.b) || pt(e.a); if (!p) return;
    map.setView(p, Math.max(map.getZoom(), 7));
    // after the click has finished bubbling, or the map's own click handler closes the pop-up straight away
    setTimeout(function () {
      var hit = null; grp.eachLayer(function (l) { if (!hit && l.idt === e.k && l.getLatLng && l.getLatLng().lat === p[0] && l.getLatLng().lng === p[1]) hit = l; });
      if (hit) hit.openPopup();
    }, 400);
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
  function setOn(b) { st.on = !!b; save(); var c = D.querySelector("#ml-idtricks [data-idton]"); if (c) c.checked = st.on; run(); }
  function mount() {
    var home = D.getElementById("ml-infra") || D.getElementById("ml-extra");
    if (!home) return false;
    if (D.getElementById("ml-idtricks")) return true;
    var d = D.createElement("div"); d.id = "ml-idtricks";
    d.innerHTML = '<label class="mlrow"><input type="checkbox" data-idton="1"' + (st.on ? " checked" : "") + '><span><b>Identity tricks (spoofing)</b><i>Aircraft and ships whose ID or position does not add up: the same ID in two places at once, an impossible jump, a call sign (with a closer look), address, name or IMO changed mid-trip, one IMO from two MMSIs. Last 72 h, every sweep</i></span></label>' +
      '<button type="button" class="idtodd" data-idtodd="1" aria-pressed="' + st.odd + '">Only call sign changes that stand out</button><p class="mlkey" id="idt-st"></p><div id="idt-list"></div><p class="mlkey">' + esc(CAVEAT) + "</p>";
    home.hidden = false; home.appendChild(d);
    d.addEventListener("change", function (e) { var t = e.target; if (t.dataset && t.dataset.idton) setOn(t.checked); });
    d.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-idtgo]"); if (b) go(+b.getAttribute("data-idtgo"));
      b = e.target.closest && e.target.closest("[data-idtodd]"); if (b) { st.odd = !st.odd; b.setAttribute("aria-pressed", st.odd); save(); draw(); panel(); } });
    panel();
    return true;
  }
  function start(n) {
    map = W.__asapMap;
    if (!map || !W.L || !mount()) { if (n < 160) setTimeout(function () { start(n + 1); }, 250); return; }
    var css = D.createElement("style");
    css.textContent = "#idt-list{display:flex;flex-direction:column;gap:2px;margin:2px 0 4px 22px}" +
      "#idt-list .idtrow{font:inherit;font-size:12px;text-align:left;padding:6px 8px;min-height:36px;border:1px solid var(--line,#ddd);border-radius:6px;background:var(--surface,#fff);color:var(--ink,inherit);cursor:pointer}" +
      "#idt-list .idtrow i{display:block;font-style:normal;font-size:11px;color:var(--muted,#56626f)}" +
      "#idt-list .idtsw{display:inline-block;width:9px;height:9px;border:2px solid;border-radius:50%;margin-right:5px;vertical-align:-1px}" +
      "#ml-idtricks .idtodd{font:inherit;font-size:12px;margin:2px 0 4px 22px;padding:5px 10px;min-height:32px;border:1px solid var(--line,#ddd);border-radius:16px;background:var(--surface,#fff);color:var(--ink,inherit);cursor:pointer}" +
      "#ml-idtricks .idtodd[aria-pressed=true]{background:var(--ink,#17202a);color:var(--surface,#fff);border-color:var(--ink,#17202a)}" +
      ".idpop .idlook{margin:6px 0 2px;border-top:1px solid var(--line,#ddd);padding-top:4px}" +
      ".idpop .idlook>div{display:grid;grid-template-columns:92px 1fr;gap:6px;padding:2px 0}.idpop .idlook>div>span:first-child{color:var(--muted,#56626f)}" +
      ".idpop .idl-odd>span:last-child>b{color:var(--warn,#8a5a00)}" +
      "@media (pointer:coarse){#idt-list .idtrow,#ml-idtricks .idtodd{min-height:44px}}";
    D.head.appendChild(css);
    if (!map.getPane("idtpane")) { map.createPane("idtpane"); map.getPane("idtpane").style.zIndex = 656; }
    grp = L.layerGroup();
    D.addEventListener("visibilitychange", function () { if (!D.hidden && st.on) load(false); });
    if (st.on) run(); else panel();
  }
  W.OSAP_IDTRICKS = { on: function () { return st.on; }, set: setOn, data: function () { return DATA; }, load: function () { load(true); }, layer: function () { return grp; }, list: list };
  start(0);
})();
