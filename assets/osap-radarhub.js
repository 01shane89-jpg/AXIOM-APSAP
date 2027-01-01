/* AXIOM OSAP · ELINT and MASINT, each in one place (hub-v3, owner 16 Dec 2026: "Add an ELINT button to the tool bar": the radar
   emitters and the tools that work on them moved from MASINT to their own ELINT section and button; MASINT keeps every other
   locked sensor layer, the open sensors and their tools. Each layer keeps its own on/off switch. Earlier: hub-v2, renamed from "Radar and GEOINT" on owner 15 Dec 2026: "lets change the radar
   button to MASINT and include all these in the MASINT section. with the ability to turn them on and off"; hub-v1 owner 12 Dec 2026: "I want all our radar features available to me on
   my OSAP app", "All bands ... everything", "Put them all in one place", "And on desktop").
   LOCKED (tools/locked.mjs, entry "hub", groups radar + geoint): netlify/edge-functions/osap-locked.js serves this file only to
   the owner and to accounts granted those groups; everyone else gets 404, so the section and its button never exist for them.
   - ELINT (possible radar emitters C and L band, with their history, never-looked shading and band picker inside their own row;
     radar coverage, best radar spots, the emitter pop-up tools) and, under it, MASINT (underground facilities, Nobody's reporting
     this, GPS interference, ships and aircraft gone quiet, possible explosions, open sensors, planes in a Sentinel-2 pass, the
     orbit finder) at the top of Map overlays.
   - Each section holds the locked layer rows this account can open (each module still
     draws its own row; this file only moves the row here, nothing is copied or changed) and, under them, the locked tools that
     act on a place, each with a button that starts it at the map centre, or a line saying where it opens.
   - An "ELINT" and a "MASINT" button open Map overlays at their section, on a phone and on a desktop: in the ATAK view (the default) they sit
     in the map toolbar under Overlays (ELINT, then MASINT); in the classic view they sit beside Layers.
   - It holds only what loaded: a module the server did not send has no row and no line here. The orbit finder has no file of
     its own, so its line shows only to the owner (taken as: the owner-only GPS interference module loaded).
   - Open sensors (owner 15 Dec 2026 picked "Switch in both places"): radiation near nuclear sites, gas plumes (Sentinel-5P),
     satellite heat and night lights stay public in Map overlays; this section only adds a second switch for each that calls
     the layer's own API (OSAP_RAD, OSAP_PLUME, OSAP_DISASTERX "fire", OSAP_REF_LAYERS "night"), so there is one layer and one
     state, and either switch shows the other's change. A layer whose script did not load has no switch here.
   API: window.OSAP_RADARHUB { open(), rows(), tick(), open_sensors(), elint: { open(), rows() } } (open/rows = MASINT) */
(function () {
  "use strict";
  var W = window, D = document;
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  function map() { return W.__asapMap || null; }
  function centre() { var m = map(); if (!m) return null; var c = m.getCenter(); return [c.lat, c.lng]; }
  /* the public sensor layers mirrored in MASINT: each entry reads and sets the layer through its own API */
  var OPEN = [
    { id: "rad", b: "Radiation near nuclear sites", i: "Safecast sensors, live", has: function () { return W.OSAP_RAD; }, on: function () { return W.OSAP_RAD.on(); }, set: function (v) { W.OSAP_RAD.set(v); } },
    { id: "plume", b: "Gas plumes (SO2, NO2)", i: "Sentinel-5P, one pass a day", has: function () { return W.OSAP_PLUME; }, on: function () { return W.OSAP_PLUME.on(); }, set: function (v) { W.OSAP_PLUME.set(v); } },
    { id: "heat", b: "Satellite heat", i: "NASA VIIRS fire and heat, yesterday", has: function () { var X = W.OSAP_DISASTERX; return X && X.list().some(function (x) { return x.id === "fire"; }); },
      on: function () { return W.OSAP_DISASTERX.list().some(function (x) { return x.id === "fire" && x.on; }); }, set: function (v) { W.OSAP_DISASTERX.set("fire", v); } },
    { id: "night", b: "Night lights by date", i: "NASA Black Marble", has: function () { var R = W.OSAP_REF_LAYERS; return R && R.state && (R.state().list || []).indexOf("night") >= 0; },
      on: function () { return W.OSAP_REF_LAYERS.on("night"); }, set: function (v) { W.OSAP_REF_LAYERS.set("night", v); } }
  ];
  function openList() { return OPEN.filter(function (o) { try { return !!o.has(); } catch (e) { return false; } }); }
  /* the two sections. ELINT (owner 16 Dec 2026, "Add an ELINT button to the tool bar"): the radar emitters and the tools that
     work on them. MASINT: every other locked sensor layer, the open sensors and their tools. */
  function elintTools() {
    var out = [], R = W.OSAP_RADARCOV, S = W.OSAP_RADARSITE;
    if (R && typeof R.open === "function") out.push({ id: "cov", b: "Radar coverage from the map centre", i: "What a radar there could see and its blind spots (computed). Also: long-press a place > Terrain, or any emitter pop-up." });
    if (S && typeof S.best === "function") out.push({ id: "best", b: "Best radar spots round the map centre", i: "Five likeliest radar spots by terrain. Also: long-press > Terrain. Each emitter pop-up has Narrow the search (terrain)." });
    if (W.OSAP_RFI) out.push({ id: "pop", i: "In each emitter pop-up: why it has or has no fix, pass lines, History and patterns, Check the area, photos of the spot and the accuracy check. New and active-again emitters arrive as Watch alerts." });
    return out;
  }
  function masintTools() {
    var out = [];
    if (W.OSAP_SATPLANES && W.OSAP_SAT && typeof W.OSAP_SAT.open === "function") out.push({ id: "planes", b: "Planes in a Sentinel-2 pass", i: "Opens Satellite before/after; then Planes in the air > Find planes in the After pass." });
    if (W.OSAP_GNSS) out.push({ id: "orbit", i: "Aircraft flying an orbit or racetrack: marked on the Live aircraft layer (Map overlays > Live aircraft), yours only." });
    return out;
  }
  var SEC = {
    elint: { key: "elint", name: "ELINT", box: "ml-elint", rows: ["ml-rfi"], tools: elintTools, open: false, btn: "data-elb", ctl: "elctl",
      lead: "Radar emitters picked up from satellite images, and the tools that work on them, each with its own switch. A possible emitter is never an identification.",
      tip: "ELINT: radar emitters and the tools that work on them",
      icon: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 13v8M9 21h6"/><path d="M5 9a7 7 0 0 1 14 0"/><path d="M8 10a4 4 0 0 1 8 0"/><circle cx="12" cy="11" r="1.4" fill="currentColor"/></svg>' },
    masint: { key: "hub", name: "MASINT", box: "ml-locked", rows: ["ml-ugf", "ml-quiet", "ml-gnss", "ml-dark", "ml-airdark", "ml-seis", "ml-trackday", "ml-idtricks", "ml-thinning", "ml-exercues", "ml-jamloc"], tools: masintTools, open: true, btn: "data-rhb", ctl: "rhctl",
      lead: "Every other sensor layer and tool you can open, each with its own switch. A possible signal is never an identification.",
      tip: "MASINT: every sensor layer and tool you can open, in one place",
      icon: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5" opacity=".6"/><path d="M12 12l6-6"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>' }
  };
  var ORDER = [SEC.elint, SEC.masint];
  var lastOpen = "";
  function syncOpen() {
    var b = D.getElementById("ml-locked-open"); if (!b) return;
    var l = openList(), key = l.map(function (o) { return o.id; }).join(",");
    if (key !== lastOpen) {
      lastOpen = key;
      b.innerHTML = l.length ? '<div class="mlh2">Open sensors</div>' + l.map(function (o) {
        return '<label class="mlrow"><input type="checkbox" data-rhx="' + esc(o.id) + '"><span><b>' + esc(o.b) + "</b><i>" + esc(o.i) + "</i></span></label>";
      }).join("") : "";
    }
    l.forEach(function (o) { var c = b.querySelector('[data-rhx="' + o.id + '"]'); var v = false; try { v = !!o.on(); } catch (e) {} if (c && c.checked !== v) c.checked = v; });
  }
  function runTool(k) {
    var c = centre();
    if (k === "cov" && c) W.OSAP_RADARCOV.open(c[0], c[1]);
    else if (k === "best" && c) W.OSAP_RADARSITE.best(c[0], c[1]);
    else if (k === "planes") W.OSAP_SAT.open();
  }
  function box(S) {
    var pan = D.getElementById("ml-panel");
    if (!pan) return null;
    var b = D.getElementById(S.box);
    if (!b) {
      b = D.createElement("div"); b.id = S.box; b.className = "rhsec";
      b.innerHTML = '<div class="mlh">' + S.name + ' <span class="rhtag">yours only</span></div>' +
        '<p class="mlkey" style="margin:2px 0 4px">' + esc(S.lead) + "</p>" +
        '<div id="' + S.box + '-rows"></div>' + (S.open ? '<div id="' + S.box + '-open"></div>' : "") + '<div id="' + S.box + '-tools"></div>';
      b.addEventListener("click", function (e) { var t = e.target.closest && e.target.closest("[data-rh]"); if (t) runTool(t.getAttribute("data-rh")); });
      if (S.open) b.addEventListener("change", function (e) {
        var t = e.target, k = t && t.getAttribute && t.getAttribute("data-rhx"); if (!k) return;
        e.stopPropagation();
        var o = OPEN.filter(function (x) { return x.id === k; })[0]; if (o) { try { o.set(t.checked); } catch (err) {} }
        setTimeout(syncOpen, 0);
      });
    }
    if (b.parentNode !== pan) pan.insertBefore(b, pan.firstChild);
    place(pan);
    return b;
  }
  /* ELINT first, then MASINT, at the top of Map overlays */
  function place(pan) {
    var e = D.getElementById(SEC.elint.box), m = D.getElementById(SEC.masint.box);
    if (e && pan.firstChild !== e) pan.insertBefore(e, pan.firstChild);
    if (m) { var want = e && e.parentNode === pan ? e.nextSibling : pan.firstChild; if (want !== m) pan.insertBefore(m, want); }
  }
  function toolsHtml(t) {
    return t.length ? '<div class="mlh2">Tools</div>' + t.map(function (x) {
      return x.b ? '<p style="margin:6px 0"><button type="button" class="mlbtn2" data-rh="' + esc(x.id) + '">' + esc(x.b) + '</button><span class="mlkey" style="display:block;margin-top:2px">' + esc(x.i) + "</span></p>"
        : '<p class="mlkey" style="margin:6px 0" data-rhi="' + esc(x.id) + '">' + esc(x.i) + "</p>";
    }).join("") : "";
  }
  function tickSec(S) {
    var b = box(S);
    if (!b) return false;
    var rows = D.getElementById(S.box + "-rows");
    /* in this order; a row a module redraws or adds late is put back in its place */
    var want = S.rows.map(function (id) { return D.getElementById(id); }).filter(Boolean);
    var have = Array.prototype.slice.call(rows.children);
    if (want.length !== have.length || want.some(function (e, i) { return have[i] !== e; })) want.forEach(function (e) { rows.appendChild(e); });
    var t = S.tools(), key = t.map(function (x) { return x.id; }).join(",");
    if (key !== S.lastTools) { S.lastTools = key; D.getElementById(S.box + "-tools").innerHTML = toolsHtml(t); }
    return true;
  }
  function tick() { var a = tickSec(SEC.elint), b = tickSec(SEC.masint); syncOpen(); return a && b; }
  /* Map overlays, opened at a section: in the ATAK view (the default) through its overlays sheet, else the Layers panel */
  function atak() { return !!(W.OSAP_ATAK && D.documentElement.classList.contains("atak")); }
  function openSec(S) {
    if (atak() && typeof W.OSAP_ATAK.overlays === "function") W.OSAP_ATAK.overlays("overlays");
    else {
      var btn = D.querySelector("#map .mlctl:not(.rhctl):not(.elctl) .mlbtn[aria-controls='ml-panel']");
      if (btn && btn.getAttribute("aria-expanded") !== "true") btn.click();
    }
    tick();
    if (rfReg()) RF.show(S.key);
    if (W.OSAP_MLFOLD && W.OSAP_MLFOLD.show) W.OSAP_MLFOLD.show(S.box);   /* Map overlays starts folded: the button opens its own section */
    var b = D.getElementById(S.box);
    if (b) setTimeout(function () { b.scrollIntoView({ block: "start" }); }, 60);
  }
  /* the ATAK toolbar: "ELINT" and "MASINT" buttons under Overlays, drawn like their neighbours (no data-atk, so the toolbar's
     own handler leaves them alone). Marked data-osap-locked: left out of QA screenshots, and never named in the public guide */
  function addAtak() {
    var list = D.querySelector("#atk-tools .atk-list");
    if (!list) return false;
    var ov = list.querySelector('[data-atk="overlays"]'), prev = ov;
    ORDER.forEach(function (S) {
      var b = list.querySelector("[" + S.btn + "]");
      if (!b) {
        b = D.createElement("button");
        b.type = "button"; b.setAttribute(S.btn, "1"); b.setAttribute("data-osap-locked", ""); b.title = S.tip;
        b.setAttribute("aria-label", S.name); b.innerHTML = S.icon + '<span class="atk-l">' + S.name + "</span>";
        b.addEventListener("click", function (e) { e.stopPropagation(); openSec(S); });
      }
      var want = prev ? prev.nextSibling : list.firstChild;
      if (want !== b) list.insertBefore(b, want);
      prev = b;
    });
    return true;
  }
  function addButton() {
    var m = map();
    if (!m || !W.L) return false;
    ORDER.slice().reverse().forEach(function (S) {
      if (D.querySelector("." + S.ctl)) return;
      var C = W.L.Control.extend({ options: { position: "topright" }, onAdd: function () {
        var d = W.L.DomUtil.create("div", "leaflet-bar mlctl " + S.ctl);
        d.innerHTML = '<button type="button" class="mlbtn" aria-expanded="false" title="' + esc(S.tip) + '">' + (S === SEC.elint ? "&#8962; " : "&#9678; ") + S.name + "</button>";
        W.L.DomEvent.disableClickPropagation(d);
        d.querySelector("button").addEventListener("click", function () { openSec(S); });
        return d;
      } });
      new C().addTo(m);
    });
    return true;
  }
  var css = D.createElement("style");
  css.textContent = ".rhsec{border:1px solid var(--accent,#1565c0);border-radius:8px;padding:4px 8px 6px;margin:4px 0 8px}" +
    ".rhsec .rhtag{font-size:11px;font-weight:600;color:#b26a00;border:1px solid #b26a00;border-radius:4px;padding:0 4px;margin-left:4px;vertical-align:middle}" +
    ".rhsec #ml-rfi,.rhsec #ml-ugf,.rhsec #ml-quiet,.rhsec #ml-gnss,.rhsec #ml-dark,.rhsec #ml-airdark,.rhsec #ml-seis,.rhsec #ml-trackday,.rhsec #ml-idtricks,.rhsec #ml-thinning,.rhsec #ml-exercues,.rhsec #ml-jamloc{border-top:1px solid var(--line,#ddd);margin-top:6px;padding-top:4px}";
  D.head.appendChild(css);
  /* modules add their rows when Map overlays is built and when their data arrives: follow the panel, and settle at start */
  var n = 0;
  (function wait() {
    var ok = tick(); addButton(); addAtak(); rfReg();
    if (ok && !wait.mo) { wait.mo = new MutationObserver(function () { tick(); }); wait.mo.observe(D.getElementById("ml-panel"), { childList: true, subtree: true }); }
    if (n++ < 120) setTimeout(wait, n < 20 ? 500 : 3000);
  })();
  /* THE DETAILS PANEL FOLLOWS THE SECTION IN USE (owner, 14 Dec 2026: "i am looking al the radar feature so the right info pannel
     should be displaying the radar details"). While a section is in use (its button pressed, or one of its layers switched on)
     the right-hand Details panel (assets/osap-railfeat.js) shows that section's card: each layer with its own on/off switch (the
     same switch as in Map overlays, pressed for you) and the tools; the ELINT card also has the emitter status line and the
     possible emitters inside the map view (tap one to go to it and open its box). It goes away with Back, when every layer of the
     section is off, or when another data set is opened. Built here, so it exists only where the server sent this file. */
  /* no initial values: the start-up loop above may already have called rfReg() before this line runs */
  var RF, rfT, rfSeen;
  function rowInfo(id) {
    var r = D.getElementById(id), i = r && r.querySelector(".mlrow input[type=checkbox]"), n = r && r.querySelector(".mlrow b");
    return i && n ? { id: id, name: n.textContent.trim(), on: !!i.checked, input: i } : null;
  }
  function anyOn(S) { return S.rows.some(function (id) { var x = rowInfo(id); return x && x.on; }); }
  function secOfRow(id) { return ORDER.filter(function (S) { return S.rows.indexOf(id) >= 0; })[0] || null; }
  var GORD = { high: 0, stronger: 1, moderate: 2, low: 3, weaker: 4 };
  /* the "yours only" tag is a <b>, not a <span>: .mlkey span is the 10 px legend dot (index.html), which squeezed the tag
     to 10 px wide so its text ran over "A possible emitter" (training-video capture, 15 Dec 2026) */
  function render(S, el) {
    var rows = S.rows.map(rowInfo).filter(Boolean), R = W.OSAP_RFI, m = map(), h = "";
    h += '<p class="mlkey" style="margin:0 0 6px">Shown while you use this section<b class="rhtag" style="font-size:11px;font-weight:600;color:#b26a00;border:1px solid #b26a00;border-radius:4px;padding:0 4px;margin-left:6px;display:inline-block;white-space:nowrap">yours only</b>. ' + (S === SEC.elint ? "A possible emitter is never an identification." : "A possible signal is never an identification.") + "</p>";
    h += "<h3>Layers</h3>" + (rows.length ? rows.map(function (x) {
      return '<div class="rfrow"><span>' + esc(x.name) + '</span><button type="button" class="rfsw" data-rfrow="' + esc(x.id) + '" aria-pressed="' + (x.on ? "true" : "false") + '" aria-label="' + esc(x.name) + (x.on ? ": on, press to turn off" : ": off, press to turn on") + '">' + (x.on ? "On" : "Off") + "</button></div>";
    }).join("") : '<p class="mlkey">None of these layers has loaded yet.</p>');
    if (S === SEC.elint && R && typeof R.summary === "function") {
      h += "<h3>Possible radar emitters</h3><p class=\"mlkey\" style=\"margin:2px 0\">" + R.summary() + "</p>";
      if (R.on() && typeof R.list === "function" && m) {
        var L = R.list(m.getBounds()), c = L.filter(function (x) { return x.band === "C"; }).length;
        L.sort(function (a, b) { return (GORD[a.g] == null ? 5 : GORD[a.g]) - (GORD[b.g] == null ? 5 : GORD[b.g]) || (b.hits / (b.looks || 1)) - (a.hits / (a.looks || 1)); });
        h += "<h3>In the map view</h3><p class=\"mlkey\" style=\"margin:2px 0 4px\">" + (L.length ? esc(L.length) + (L.length === 1 ? " possible emitter" : " possible emitters") + " here: " + esc(c) + " C band, " + esc(L.length - c) + " L band." + (L.length > 15 ? " The 15 strongest first; zoom in for the rest." : "") + " Tap one to go to it." : "None in this part of the map. Pan or zoom out to see more.") + "</p>" +
          L.slice(0, 15).map(function (x) {
            return '<button type="button" class="rfitem" data-rfsite="' + esc(x.id) + '"><b>' + esc(x.band === "C" ? "C band" : "L band") + "</b> · " + esc(x.label) + "<br><span class=\"mlkey\">" + esc(x.hits) + " of " + esc(x.looks) + " passes · last " + esc(String(x.last || "").slice(0, 10)) + " · " + esc(x.la.toFixed(2)) + ", " + esc(x.lo.toFixed(2)) + "</span></button>";
          }).join("");
      }
      if (S === SEC.elint) rfSeen = R.data ? R.data() : null;
    }
    var t = S.tools();
    if (t.length) h += "<h3>Tools</h3>" + t.map(function (x) {
      return x.b ? '<p style="margin:6px 0"><button type="button" class="mlbtn2" data-rh="' + esc(x.id) + '">' + esc(x.b) + '</button><span class="mlkey" style="display:block;margin-top:2px">' + esc(x.i) + "</span></p>" : '<p class="mlkey" style="margin:6px 0">' + esc(x.i) + "</p>";
    }).join("");
    el.innerHTML = h;
  }
  function rfReg() {
    if (RF || !W.OSAP_RAILFEAT) return !!RF;
    RF = W.OSAP_RAILFEAT;
    ORDER.forEach(function (S) { RF.register(S.key, { title: function () { return S.name; }, locked: true, render: function (el) { render(S, el); } }); });
    var sel = ORDER.map(function (S) { var f = "#rail-feat[data-feat=" + S.key + "] "; return f + "[data-rfrow]," + f + "[data-rfsite]," + f + "[data-rh]"; }).join(",");
    D.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest(sel);
      if (!b) return;
      if (b.hasAttribute("data-rfrow")) { var id = b.getAttribute("data-rfrow"), x = rowInfo(id), S = secOfRow(id); if (x) x.input.click(); setTimeout(function () { if (S) RF.refresh(S.key); }, 60); }
      else if (b.hasAttribute("data-rfsite")) { if (W.OSAP_RFI && W.OSAP_RFI.openSite) W.OSAP_RFI.openSite(b.getAttribute("data-rfsite")); }
      else runTool(b.getAttribute("data-rh"));
    });
    /* a layer of a section switched on (in Map overlays or in the panel): the panel shows that section; all off: it goes */
    D.addEventListener("change", function (e) {
      var t = e.target; if (!t || !t.closest) return;
      ORDER.forEach(function (S) {
        if (!t.closest(S.rows.map(function (id) { return "#" + id + " .mlrow"; }).join(","))) return;
        if (t.checked) RF.show(S.key); else if (RF.active() === S.key && !anyOn(S)) RF.hide(S.key); else if (RF.active() === S.key) RF.refresh(S.key);
      });
    });
    var m = map();
    if (m) m.on("moveend", function () { if (RF.active() !== "elint") return; clearTimeout(rfT); rfT = setTimeout(function () { RF.refresh("elint"); }, 250); });
    /* new emitter data arrived while the ELINT card is up */
    setInterval(function () { if (RF.active() === "elint" && W.OSAP_RFI && W.OSAP_RFI.data && W.OSAP_RFI.data() !== rfSeen) RF.refresh("elint"); }, 4000);
    return true;
  }
  /* a switch turned elsewhere (the layer's own row, Data sets, Clear map) shows here too */
  D.addEventListener("change", function (e) { if (!(e.target && e.target.getAttribute && e.target.getAttribute("data-rhx"))) setTimeout(syncOpen, 0); }, true);
  D.addEventListener("osap:floodx", function () { setTimeout(syncOpen, 0); });
  function rowsOf(S) { var r = D.getElementById(S.box + "-rows"); return r ? Array.prototype.map.call(r.children, function (e) { return e.id; }) : []; }
  W.OSAP_RADARHUB = {
    open_sensors: function () { return openList().map(function (o) { return o.id; }); },
    open: function () { openSec(SEC.masint); }, tick: tick, rows: function () { return rowsOf(SEC.masint); },
    elint: { open: function () { openSec(SEC.elint); }, rows: function () { return rowsOf(SEC.elint); } }
  };
})();
