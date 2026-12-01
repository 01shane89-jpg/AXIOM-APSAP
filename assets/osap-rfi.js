/* AXIOM OSAP · Possible radar emitters (Map overlays > Infrastructure > "Possible radar emitters (Sentinel-1)"), worldwide.
   - Data: rfi.json on the repository's live-rfi branch, written every 3 hours by tools/refresh_rfi.mjs
     (.github/workflows/refresh-rfi.yml), read from raw.githubusercontent.com.
   - Method, rules "rfi-v1" (tools/rfi_lib.mjs): Sentinel-1 regularly stops transmitting and only listens; ESA's processor
     flags each listen-only packet that holds radio-frequency interference (the RFI annotation in every Level-1 product).
     OSAP places each packet on the ground (along track from its time, across track as the sub-swath the beam pointed at) and
     counts, per 0.1° cell over 90 days, how many passes looked and how many were flagged. A possible emitter needs flags from
     at least 3 passes on 3 different days and at least 35% of the passes that looked. A single flag is never shown.
   - Position: where strips from several orbits cross, a few cells; from one look direction only, the whole strip across the
     sub-swath (up to about 90 km), drawn as the dashed outline. The streak's place in the image does not give the distance.
   - Triangulated position (fix-v1, tools/rfi_lib.mjs fixSites), where at least 3 passes give one: each pass's burst report says
     which burst (about 19 km along track) heard the transmitter best, a line across the track; the marker sits where the lines
     from rising and falling passes and other orbits cross, with a 95 % error ellipse from re-drawing the passes at random.
     Checked 1 Dec 2026 on the two in-slice OPERA radars: 3 km (La Dole) and 6 km (Weissfluhgipfel) from the fix, against 23 and
     17 km for the strip crossing. The lines show on the map while a marker's pop-up is open.
   - What it is not: an identification or a military radar. Sentinel-1 listens only near 5.405 GHz (about 5.38 to 5.43 GHz,
     its IW bandwidth). Checked 1 Dec 2026 (tools/rfi_check_known.mjs) against the 169 active C-band weather radars in the
     EUMETNET OPERA list: the two inside that slice (5.430, 5.433 GHz) had a site 17 and 23 km away; the radars at 5.6 GHz were found
     barely more often than chance (161 at 5.55 GHz and above: 14 within 30 km, about 10 by chance). So most weather radars do not show. Nothing here names a system or an operator.
   - Choice kept in this browser only (localStorage "osap-rfi"). Nothing is fetched until switched on.
   - Each pop-up has "Radar coverage from here" (assets/osap-radarcov.js): the terrain-masked coverage and blind spots of a radar
     at the marker, computed, with the position caveat.
   API: window.OSAP_RFI { on(), set(bool), data(), layer(), load() } */
(function () {
  "use strict";
  if (/[?&](watchscan|wopen)=/.test(location.search)) return;
  var W = window, D = document;
  var URL_ = "https://raw.githubusercontent.com/01shane89-jpg/AXIOM-APSAP/live-rfi/rfi.json", LSK = "osap-rfi", EVERY = 30 * 60e3, STALE = 8 * 36e5;
  var COL = { recurring: "#7b1fa2", new: "#d84315", quiet: "#546e7a" };
  var NAME = { recurring: "Flagged again and again", new: "New: flagged lately, never in earlier looks", quiet: "Quiet lately: flagged before, not in recent looks" };
  var st = { on: false, show: "all" }, DATA = null, ERR = "", map = null, grp = null, rend = null, timer = null, busy = false, AREA_Z = 6;
  try { var v = JSON.parse(localStorage.getItem(LSK) || "null"); if (v) { st.on = v.on === true; st.show = /^(all|half|change)$/.test(v.show || "") ? v.show : "all"; } } catch (e) {}
  function save() { try { localStorage.setItem(LSK, JSON.stringify(st)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function zt(ms) { return W.OSAP_TIME && W.OSAP_TIME.dualT ? W.OSAP_TIME.dualT(ms, { date: true }) : new Date(ms).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function day(iso) { return String(iso || "").slice(0, 10); }
  function ago(ms) { var m = Math.max(0, Math.round((Date.now() - ms) / 60e3)); return m < 1 ? "under a minute ago" : m < 60 ? m + " min ago" : m < 2880 ? Math.floor(m / 60) + " h ago" : Math.round(m / 1440) + " days ago"; }
  function grid(la, lo) { try { var g = W.OSAP_GEO && W.OSAP_GEO.mgrs(la, lo, 2); if (g) return g; } catch (e) {} return (+la).toFixed(2) + ", " + (+lo).toFixed(2); } /* 1 km digits: the position is good to kilometres, not metres */
  function sceneUrl(p, s) {
    var d = day(p.t);
    return "https://browser.dataspace.copernicus.eu/?zoom=9&lat=" + encodeURIComponent(s.la) + "&lng=" + encodeURIComponent(s.lo) +
      "&datasetId=S1_CDAS_IW_VVVH&fromTime=" + d + "T00%3A00%3A00.000Z&toTime=" + d + "T23%3A59%3A59.999Z";
  }
  function recUrl(p) { return "https://planetarycomputer.microsoft.com/api/stac/v1/collections/sentinel-1-grd/items/" + encodeURIComponent(String(p.id || "").replace(/[^\w]/g, "")); }
  var LIMIT = "Only transmitters near 5.4 GHz are heard: Sentinel-1 listens from about 5.38 to 5.43 GHz. Anything outside that slice does not show, including most weather radars, which use 5.6 GHz.";
  var CAVEAT = "A possible emitter, not an identification: nothing here says what the transmitter is or who runs it. Checked against 169 European weather radars (Dec 2026): only the two inside that slice were found, and triangulation placed them 3 and 6 km from their sites. No marker means not heard often enough, not no transmitter.";
  function credit() {
    return 'Source: <a href="https://sentinels.copernicus.eu/web/sentinel/technical-guides/sentinel-1-sar" target="_blank" rel="noopener noreferrer">Sentinel-1</a> RFI annotation (ESA), via Microsoft Planetary Computer. Contains modified Copernicus Sentinel data ' +
      esc(new Date(DATA && DATA.built ? Date.parse(DATA.built) : Date.now()).getUTCFullYear()) + ". Rules " + esc((DATA && DATA.rules) || "rfi-v1") + (DATA && DATA.fix ? ", " + esc(DATA.fix) : "") + ".";
  }
  function pos(s) { return s.fix && isFinite(s.fix.la) && isFinite(s.fix.lo) ? s.fix : s; }
  function where(s) {
    var f = s.fix;
    if (f && isFinite(f.a)) return "Triangulated where " + f.n + " passes from " + f.g + (f.g === 1 ? " look direction" : " look directions") + " cross (the lines on the map): " +
      (f.a - f.b < 3 ? "within about " + f.a + " km" : "within about " + f.a + " km along the long axis of the ellipse and " + f.b + " km across it") + " (95 %)" +
      (f.g === 1 ? ". From one look direction only, so the ellipse is long" : "");
    return s.geo > 1 ? "Where flagged strips from " + s.geo + " different orbits cross: within about " + s.r + " km" :
      "Seen from one orbit only, so it lies somewhere along the flagged strip (dashed outline), up to about " + s.r + " km from the marker";
  }
  function pop(s) {
    var rows = (s.passes || []).map(function (p) {
      return "<li><b>" + esc(zt(Date.parse(p.t))) + "</b> · " + esc(p.sat) + " " + (p.dir === "D" ? "descending" : "ascending") + ", orbit " + esc(p.rel) + ", " + esc(p.sw) +
        ' · <a href="' + esc(sceneUrl(p, s)) + '" target="_blank" rel="noopener noreferrer">Scene</a> · <a href="' + esc(recUrl(p)) + '" target="_blank" rel="noopener noreferrer">Record</a></li>';
    }).join("");
    return '<div class="pop rfipop"><b>Possible emitter</b> <span class="rfitag">C band, about 5.4 GHz</span>' +
      '<p class="obs" style="margin:4px 0"><b style="color:' + COL[s.st] + '">' + esc(NAME[s.st]) + "</b><br>" +
      "Flagged on <b>" + esc(s.hits) + " of " + esc(s.looks) + "</b> Sentinel-1 passes that listened here, on " + esc(s.days) + " days, " + esc(day(s.first)) + " to " + esc(day(s.last)) + ".<br>" +
      "Last 30 days: " + esc(s.recent[0]) + " of " + esc(s.recent[1]) + " passes. Before that: " + esc(s.base[0]) + " of " + esc(s.base[1]) + ".</p>" +
      '<p class="obs" style="margin:4px 0">Grid <b>' + esc(grid(pos(s).la, pos(s).lo)) + "</b>. " + esc(where(s)) + ".</p>" +
      (W.OSAP_RADARCOV ? '<p style="margin:6px 0"><button type="button" class="rfirc" data-radarcov="' + esc([pos(s).la, pos(s).lo, s.fix ? Math.max(5, s.fix.a) : s.r].join(",")) + '">Radar coverage from here</button> <span style="font-size:11px">what a radar at the marker could see, and its blind spots (computed)</span></p>' : "") +
      (rows ? '<p class="obs" style="margin:6px 0 2px"><b>Flagged passes</b>, newest first' + (s.hits > (s.passes || []).length ? " (latest " + (s.passes || []).length + " of " + esc(s.hits) + ")" : "") + ':</p><ul class="rfil">' + rows + "</ul>" : "") +
      '<p class="obs" style="margin:4px 0;font-size:11px">' + esc(LIMIT) + " " + esc(CAVEAT) + "</p>" +
      '<p class="obs" style="margin:4px 0;font-size:11px">' + credit() + "</p></div>";
  }
  /* the Show choice: all sites, those flagged on half the passes that listened or more, or only new and quiet-lately ones */
  function shown(s) { return st.show === "half" ? s.looks > 0 && s.hits / s.looks >= 0.5 : st.show === "change" ? s.st !== "recurring" : true; }
  function draw() {
    if (!grp) return;
    grp.clearLayers();
    if (!st.on || !DATA) return;
    (DATA.sites || []).forEach(function (s) {
      if (!isFinite(s.la) || !isFinite(s.lo) || !COL[s.st] || !shown(s)) return;
      var col = COL[s.st], sm = map.getZoom() < 5 ? 0.6 : 1; /* smaller dots zoomed out, so dense areas stay readable */
      /* outlines only from zoom 6: thousands of strips drawn worldwide hide the map */
      var P = pos(s);
      if (s.fix && isFinite(s.fix.a) && map.getZoom() >= AREA_Z) {
        var e = L.polygon(ellipse(s.fix), { pane: "rfipane", renderer: rend, color: col, weight: 1.5, fillColor: col, fillOpacity: 0.08, interactive: false });
        e.rfi = "ellipse"; grp.addLayer(e);
      } else if (!s.fix && Array.isArray(s.area) && s.area.length >= 3 && map.getZoom() >= AREA_Z) {
        var a = L.polygon(s.area.map(function (q) { return [q[1], q[0]]; }), { pane: "rfipane", renderer: rend, color: col, weight: 1.5, dashArray: "4 4", fillColor: col, fillOpacity: 0.06, interactive: false });
        a.rfi = "area"; grp.addLayer(a);
      }
      /* status is told by shape as well as colour: new = larger with a dark ring, quiet = hollow ring, recurring = filled dot */
      var m = L.circleMarker([P.la, P.lo], s.st === "quiet" ? { pane: "rfipane", renderer: rend, radius: 7 * sm, color: col, weight: 3 * sm, fillColor: "#fff", fillOpacity: 0.7 } :
        s.st === "new" ? { pane: "rfipane", renderer: rend, radius: 9 * sm, color: "#263238", weight: 3 * sm, fillColor: col, fillOpacity: 0.95 } : { pane: "rfipane", renderer: rend, radius: 7 * sm, color: "#fff", weight: 2 * sm, fillColor: col, fillOpacity: 0.95 });
      m.rfi = "site:" + s.st; m.site = s.id;
      m.bindPopup(function () { return pop(s); }, { maxWidth: 380 });
      m.on("popupopen", function () { showLines(s.fix ? s : null); });
      if (s.fix) m.on("popupclose", function () { setTimeout(keepLines, 80); });
      m.bindTooltip((s.st === "new" ? "New · " : s.st === "quiet" ? "Quiet lately · " : "") + "Possible emitter · " + esc(s.hits) + " of " + esc(s.looks) + " passes · last " + esc(day(s.last)), { direction: "top" });
      grp.addLayer(m);
    });
  }
  /* the 95 % ellipse as a polygon: a, b in km, az = long axis from north */
  function ellipse(f) {
    var out = [], kx = 111.32 * Math.cos((f.la * Math.PI) / 180), t = (f.az * Math.PI) / 180;
    for (var i = 0; i < 36; i++) {
      var w = (i / 36) * 2 * Math.PI, u = f.a * Math.cos(w), v = f.b * Math.sin(w);
      out.push([f.la + (u * Math.cos(t) - v * Math.sin(t)) / 110.57, f.lo + (u * Math.sin(t) + v * Math.cos(t)) / kx]);
    }
    return out;
  }
  /* the crossing lines of the site whose pop-up is open (one per look direction, across its sub-swath) */
  var lineGrp = null, watching = false;
  /* the pop-up is moved into the Report panel and closed on the map (index.html popPkg): the lines stay while that panel shows
     this site, and go when it is closed or shows something else */
  function keepLines() {
    var box = D.getElementById("rv-pkg");
    if (!(box && !box.hidden && box.querySelector(".rfipop"))) showLines(null);
    if (box && !watching && W.MutationObserver) { watching = true; new MutationObserver(function () { setTimeout(keepLines, 0); }).observe(box, { attributes: true, attributeFilter: ["hidden"], childList: true }); }
  }
  function showLines(s) {
    if (!map) return;
    if (!lineGrp) lineGrp = L.layerGroup();
    lineGrp.clearLayers();
    if (!s || !s.fix || !Array.isArray(s.fix.lines)) { if (map.hasLayer(lineGrp)) map.removeLayer(lineGrp); return; }
    s.fix.lines.forEach(function (q) {
      if (!Array.isArray(q) || q.length !== 4 || !q.every(isFinite)) return;
      var l = L.polyline([[q[1], q[0]], [q[3], q[2]]], { pane: "rfipane", color: "#0b7285", weight: 2, opacity: 0.85, dashArray: "6 4", interactive: false });
      l.rfi = "line"; lineGrp.addLayer(l);
    });
    if (!map.hasLayer(lineGrp)) lineGrp.addTo(map);
  }
  function status() {
    if (!st.on) return "Off. Switch on to load.";
    if (ERR && !DATA) return "Could not load the file (" + esc(ERR) + ").";
    if (!DATA) return "Loading…";
    var b = Date.parse(DATA.built), old = Date.now() - b > STALE, k = DATA.counts || {}, w = DATA.window || {};
    var fill = w.complete ? "" : " Still filling the 90 days: passes back to " + esc(day(w.oldest)) + " so far.";
    return (old ? '<b style="color:#c62828">Stale: not rebuilt since.</b> ' : "") + "Rebuilt " + esc(zt(b)) + " (" + esc(ago(b)) + ") from " +
      esc((k.scenes || 0).toLocaleString("en-US")) + " passes, " + esc(day(w.oldest)) + " to " + esc(day(w.newest)) + ". " +
      "<b>" + esc(k.sites || 0) + "</b> possible emitters" + (k.new ? ", " + esc(k.new) + " new" : "") + (k.quiet ? ", " + esc(k.quiet) + " quiet lately" : "") + "." +
      (k.fixed ? " " + esc(k.fixed) + " triangulated from crossing passes." : "") + fill +
      (st.show !== "all" ? " Showing " + esc((DATA.sites || []).filter(shown).length) + " of them." : "") +
      (ERR ? " Last update failed (" + esc(ERR) + "); showing the previous one." : "");
  }
  function panel() {
    var s = D.getElementById("rfi-st");
    if (s) s.innerHTML = status();
    if (W.OSAP_LEGEND) W.OSAP_LEGEND.set("rfi", st.on ? "<h3>Possible radar emitters</h3>" +
      ["recurring", "new", "quiet"].map(function (k) {
        var sh = k === "quiet" ? "background:#fff;border:3px solid " + COL[k] + ";border-radius:50%;box-sizing:border-box" : k === "new" ? "background:" + COL[k] + ";border:3px solid #263238;border-radius:50%;box-sizing:border-box" : "background:" + COL[k] + ";border-radius:50%";
        return '<p class="mlkey" style="margin:2px 0"><span style="' + sh + '"></span>' + esc(NAME[k]) + "</p>";
      }).join("") +
      '<p class="mlkey" style="margin:2px 0">Zoom in for where it can be: a solid ellipse where passes crossed (tap the marker for their lines), a dashed outline where they did not. About 5.38 to 5.43 GHz only.</p>' : "");
  }
  function load(force) {
    if (busy || !st.on) return; busy = true;
    fetch(URL_, { cache: force ? "no-store" : "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 404 ? "not published yet" : "HTTP " + r.status); return r.json();
    }).then(function (j) {
      if (!j || j.schema !== "osap-rfi/1" || !Array.isArray(j.sites)) throw new Error("unexpected file");
      DATA = j; ERR = "";
    }).catch(function (e) { ERR = String((e && e.message) || e); }).then(function () { busy = false; draw(); panel(); });
  }
  function run() {
    if (st.on) {
      if (!map.hasLayer(grp)) grp.addTo(map);
      load();
      if (!timer) timer = setInterval(function () { if (!D.hidden) load(); }, EVERY);
    } else {
      if (map.hasLayer(grp)) map.removeLayer(grp);
      if (timer) { clearInterval(timer); timer = null; }
    }
    draw(); panel();
  }
  function mount() {
    var home = D.getElementById("ml-infra") || D.getElementById("ml-extra");
    if (!home) return false;
    if (D.getElementById("ml-rfi")) return true;
    var d = D.createElement("div"); d.id = "ml-rfi";
    d.style.cssText = "border-top:1px solid var(--line,#ddd);margin-top:6px;padding-top:4px";
    d.innerHTML = '<label class="mlrow"><input type="checkbox" data-rfi="on"' + (st.on ? " checked" : "") + '><span><b>Possible radar emitters (Sentinel-1)</b><i>Places where the Sentinel-1 radar satellites keep hearing a ground transmitter in their own band, pass after pass, over the last 90 days. Rebuilt every 3 hours from free Copernicus data</i></span></label>' +
      '<div class="rfictl"><label>Show <select id="rfi-show" aria-label="Which possible emitters to show"><option value="all">All possible emitters</option><option value="half">Flagged on half the passes or more</option><option value="change">Only new and quiet lately</option></select></label></div>' +
      '<p class="mlkey" id="rfi-st"></p>' +
      '<p class="mlkey">A single flag is common and never shown: a marker needs flags on at least 3 passes on 3 days, and on at least 35% of the passes that listened.</p>' +
      '<p class="mlkey">' + esc(LIMIT) + " A possible emitter, not an identification.</p>";
    home.hidden = false;
    home.appendChild(d);
    d.querySelector("#rfi-show").value = st.show;
    d.addEventListener("change", function (e) {
      var t = e.target;
      if (t.dataset && t.dataset.rfi === "on") { st.on = t.checked; save(); run(); }
      else if (t.id === "rfi-show") { st.show = t.value; save(); draw(); panel(); }
    });
    panel();
    return true;
  }
  function start(n) {
    map = W.__asapMap;
    if (!map || !W.L || !mount()) { if (n < 160) setTimeout(function () { start(n + 1); }, 250); return; }
    var css = D.createElement("style");
    css.textContent = "#ml-rfi .rfictl{margin:2px 0 4px 22px}#ml-rfi select{font:inherit;font-size:16px;min-height:40px;max-width:100%;padding:4px 6px;border:1px solid var(--line,#ccc);border-radius:6px;background:var(--surface,#fff);color:var(--ink,inherit);margin-left:6px}" +
      "@media (min-width:700px) and (pointer:fine){#ml-rfi select{font-size:13px;min-height:30px}}.rfipop .rfitag{font-size:11px;opacity:.8;white-space:nowrap}.rfipop .rfil{margin:2px 0 6px;padding-left:18px;font-size:12px}.rfipop .rfil li{margin:2px 0;overflow-wrap:anywhere}.rfipop .rfirc{font:inherit;font-size:12.5px;min-height:32px;padding:3px 10px;border:1px solid #0b7285;border-radius:5px;background:#0b7285;color:#fff;cursor:pointer}";
    D.head.appendChild(css);
    if (!map.getPane("rfipane")) { map.createPane("rfipane"); map.getPane("rfipane").style.zIndex = 654; }
    grp = L.layerGroup();
    /* one canvas for the few thousand markers worldwide (SVG nodes would slow the map) */
    rend = L.canvas({ pane: "rfipane", padding: 0.3 });
    function zb() { var z = map.getZoom(); return z < 5 ? 0 : z < AREA_Z ? 1 : 2; }
    var wasZ = zb();
    map.on("zoomend", function () { var z = zb(); if (z !== wasZ) { wasZ = z; if (st.on) draw(); } });
    D.addEventListener("visibilitychange", function () { if (!D.hidden && st.on) load(); });
    if (st.on) run(); else panel();
  }
  W.OSAP_RFI = {
    on: function () { return st.on; },
    set: function (b) { st.on = !!b; save(); var c = D.querySelector('#ml-rfi [data-rfi="on"]'); if (c) c.checked = st.on; if (map) run(); },
    data: function () { return DATA; },
    layer: function () { return grp; },
    load: function () { load(true); },
  };
  start(0);
})();
