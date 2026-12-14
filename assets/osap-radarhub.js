/* AXIOM OSAP · MASINT, all in one place (hub-v2, renamed from "Radar and GEOINT" on Shane 15 Dec 2026: "lets change the radar
   button to MASINT and include all these in the MASINT section. with the ability to turn them on and off"; hub-v1 Shane 12 Dec 2026: "I want all our radar features available to me on
   my OSAP app", "All bands ... everything", "Put them all in one place", "And on desktop").
   LOCKED (tools/locked.mjs, entry "hub", groups radar + geoint): netlify/edge-functions/osap-locked.js serves this file only to
   the owner and to accounts granted those groups; everyone else gets 404, so the section and its button never exist for them.
   - One section at the top of Map overlays, "MASINT". The locked layer rows this account can open (each module still
     draws its own row; this file only moves the row here, nothing is copied or changed) and, under them, the locked tools that
     act on a place, each with a button that starts it at the map centre, or a line saying where it opens.
   - A "MASINT" button opens Map overlays at this section, on a phone and on a desktop: in the ATAK view (the default) it sits
     in the map toolbar under Overlays; in the classic view it sits beside Layers.
   - It holds only what loaded: a module the server did not send has no row and no line here. The orbit finder has no file of
     its own, so its line shows only to the owner (taken as: the owner-only GPS interference module loaded).
   API: window.OSAP_RADARHUB { open(), rows(), tick() } */
(function () {
  "use strict";
  var W = window, D = document;
  var ROWS = ["ml-rfi", "ml-ugf", "ml-quiet", "ml-gnss", "ml-dark", "ml-airdark", "ml-seis"];
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  function map() { return W.__asapMap || null; }
  function centre() { var m = map(); if (!m) return null; var c = m.getCenter(); return [c.lat, c.lng]; }
  function tools() {
    var out = [], R = W.OSAP_RADARCOV, S = W.OSAP_RADARSITE;
    if (R && typeof R.open === "function") out.push({ id: "cov", b: "Radar coverage from the map centre", i: "What a radar there could see and its blind spots (computed). Also: long-press a place > Terrain, or any emitter pop-up." });
    if (S && typeof S.best === "function") out.push({ id: "best", b: "Best radar spots round the map centre", i: "Five likeliest radar spots by terrain. Also: long-press > Terrain. Each emitter pop-up has Narrow the search (terrain)." });
    if (W.OSAP_SATPLANES && W.OSAP_SAT && typeof W.OSAP_SAT.open === "function") out.push({ id: "planes", b: "Planes in a Sentinel-2 pass", i: "Opens Satellite before/after; then Planes in the air > Find planes in the After pass." });
    if (W.OSAP_GNSS) out.push({ id: "orbit", i: "Aircraft flying an orbit or racetrack: marked on the Live aircraft layer (Map overlays > Live aircraft), yours only." });
    if (W.OSAP_RFI) out.push({ id: "pop", i: "In each emitter pop-up: why it has or has no fix, pass lines, Check the area, photos of the spot and the accuracy check. New and active-again emitters arrive as Watch alerts." });
    return out;
  }
  function box() {
    var pan = D.getElementById("ml-panel");
    if (!pan) return null;
    var b = D.getElementById("ml-locked");
    if (!b) {
      b = D.createElement("div"); b.id = "ml-locked";
      b.innerHTML = '<div class="mlh">MASINT <span class="rhtag">yours only</span></div>' +
        '<p class="mlkey" style="margin:2px 0 4px">Every sensor layer and tool you can open, each with its own switch. A possible emitter or signal is never an identification.</p>' +
        '<div id="ml-locked-rows"></div><div id="ml-locked-tools"></div>';
      pan.insertBefore(b, pan.firstChild);
      b.addEventListener("click", function (e) {
        var t = e.target.closest && e.target.closest("[data-rh]");
        if (!t) return;
        var c = centre(), k = t.getAttribute("data-rh");
        if (k === "cov" && c) W.OSAP_RADARCOV.open(c[0], c[1]);
        else if (k === "best" && c) W.OSAP_RADARSITE.best(c[0], c[1]);
        else if (k === "planes") W.OSAP_SAT.open();
      });
    }
    return b;
  }
  var lastTools = "";
  function tick() {
    var b = box();
    if (!b) return false;
    var rows = b.querySelector("#ml-locked-rows");
    /* in this order, the possible emitters (C and L band) first; a row a module redraws or adds late is put back in its place */
    var want = ROWS.map(function (id) { return D.getElementById(id); }).filter(Boolean);
    var have = Array.prototype.slice.call(rows.children);
    if (want.length !== have.length || want.some(function (e, i) { return have[i] !== e; })) want.forEach(function (e) { rows.appendChild(e); });
    var t = tools(), key = t.map(function (x) { return x.id; }).join(",");
    if (key !== lastTools) {
      lastTools = key;
      b.querySelector("#ml-locked-tools").innerHTML = t.length ? '<div class="mlh2">Tools</div>' + t.map(function (x) {
        return x.b ? '<p style="margin:6px 0"><button type="button" class="mlbtn2" data-rh="' + esc(x.id) + '">' + esc(x.b) + '</button><span class="mlkey" style="display:block;margin-top:2px">' + esc(x.i) + "</span></p>"
          : '<p class="mlkey" style="margin:6px 0" data-rhi="' + esc(x.id) + '">' + esc(x.i) + "</p>";
      }).join("") : "";
    }
    return true;
  }
  /* Map overlays, opened at this section: in the ATAK view (the default) through its overlays sheet, else the Layers panel */
  function atak() { return !!(W.OSAP_ATAK && D.documentElement.classList.contains("atak")); }
  function open() {
    if (atak() && typeof W.OSAP_ATAK.overlays === "function") W.OSAP_ATAK.overlays("overlays");
    else {
      var btn = D.querySelector("#map .mlctl:not(.rhctl) .mlbtn[aria-controls='ml-panel']");
      if (btn && btn.getAttribute("aria-expanded") !== "true") btn.click();
    }
    tick();
    var b = D.getElementById("ml-locked");
    if (b) setTimeout(function () { b.scrollIntoView({ block: "start" }); }, 60);
  }
  /* the ATAK toolbar: a "MASINT" button under Overlays, drawn like its neighbours (it carries no data-atk, so the toolbar's own
     handler leaves it alone). Marked data-osap-locked: left out of QA screenshots, and never named in the public guide */
  var ICON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5" opacity=".6"/><path d="M12 12l6-6"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>';
  function addAtak() {
    var list = D.querySelector("#atk-tools .atk-list");
    if (!list) return false;
    if (list.querySelector("[data-rhb]")) return true;
    var b = D.createElement("button");
    b.type = "button"; b.setAttribute("data-rhb", "1"); b.setAttribute("data-osap-locked", ""); b.title = "MASINT: every sensor layer and tool you can open, in one place";
    b.setAttribute("aria-label", "MASINT"); b.innerHTML = ICON + '<span class="atk-l">MASINT</span>';
    b.addEventListener("click", function (e) { e.stopPropagation(); open(); });
    var ov = list.querySelector('[data-atk="overlays"]');
    list.insertBefore(b, ov ? ov.nextSibling : null);
    return true;
  }
  function addButton() {
    var m = map();
    if (!m || !W.L || D.querySelector(".rhctl")) return !!D.querySelector(".rhctl");
    var C = W.L.Control.extend({ options: { position: "topright" }, onAdd: function () {
      var d = W.L.DomUtil.create("div", "leaflet-bar mlctl rhctl");
      d.innerHTML = '<button type="button" class="mlbtn" aria-expanded="false" title="MASINT: every sensor layer and tool">&#9678; MASINT</button>';
      W.L.DomEvent.disableClickPropagation(d);
      d.querySelector("button").addEventListener("click", open);
      return d;
    } });
    new C().addTo(m);
    return true;
  }
  var css = D.createElement("style");
  css.textContent = "#ml-locked{border:1px solid var(--accent,#1565c0);border-radius:8px;padding:4px 8px 6px;margin:4px 0 8px}" +
    "#ml-locked .rhtag{font-size:11px;font-weight:600;color:#b26a00;border:1px solid #b26a00;border-radius:4px;padding:0 4px;margin-left:4px;vertical-align:middle}" +
    "#ml-locked #ml-rfi,#ml-locked #ml-ugf,#ml-locked #ml-quiet,#ml-locked #ml-gnss,#ml-locked #ml-dark,#ml-locked #ml-airdark,#ml-locked #ml-seis{border-top:1px solid var(--line,#ddd);margin-top:6px;padding-top:4px}";
  D.head.appendChild(css);
  /* modules add their rows when Map overlays is built and when their data arrives: follow the panel, and settle at start */
  var n = 0;
  (function wait() {
    var ok = tick(); addButton(); addAtak();
    if (ok && !wait.mo) { wait.mo = new MutationObserver(function () { tick(); }); wait.mo.observe(D.getElementById("ml-panel"), { childList: true, subtree: true }); }
    if (n++ < 120) setTimeout(wait, n < 20 ? 500 : 3000);
  })();
  W.OSAP_RADARHUB = { open: open, tick: tick, rows: function () { var r = D.getElementById("ml-locked-rows"); return r ? Array.prototype.map.call(r.children, function (e) { return e.id; }) : []; } };
})();
