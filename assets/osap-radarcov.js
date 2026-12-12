/* AXIOM OSAP · Radar coverage and blind spots (Shane 2026-11-30, from the Ream radar brief): what a radar at a point could see,
   and where a target at a given height stays hidden by the ground or below the Earth's curve.
   - Where it lives: long-press ring > Terrain > "Radar coverage from here" (window.OSAP_TERRAIN_TOOLS), and the "Radar coverage
     from here" button in each possible radar emitter's pop-up (assets/osap-rfi.js), so a live Sentinel-1 detection is one tap
     from its coverage. The panel uses the shared split view (W.OSAP_SPLIT).
   - Inputs, all stated in the result: the site (MGRS), antenna height above the ground, the range worked out to, and the
     refraction (standard radar 4/3 Earth, k = 0.25 in the terrain engine's terms, or none). Presets only from published specs,
     with their source; a published figure the preset does not have (antenna height) is left to the user.
   - Method: one terrain sweep (assets/terrain/viewshed-engine.js, through OSAP_TERRAIN_ANALYSIS.viewshed with wide = true, up to
     400 km) gives, for every cell, the lowest height above the ground (or the sea) at which a target there is in line of sight
     (minH). Any target height is then read off at once: seen where minH <= height, blind where it is above, unknown where the
     elevation data has no value. The smooth-Earth radar horizon for the chosen height is drawn as a dashed ring:
     d = sqrt(2 Re h1) + sqrt(2 Re h2), Re = 6,371 km / (1 - k) (with k = 0.25 that is the usual 4.12 (sqrt h1 + sqrt h2) km).
   - What it is not: computed geometry, not an observation. It knows nothing of the radar's power, beam, lowest elevation angle,
     clutter, ducting, or what is on the ground; the elevation model is partly a surface (trees, big buildings). A possible
     emitter's position is only good to kilometres, which the panel says. Nothing is sent anywhere: the elevation tiles are
     downloaded and the sums run on this device.
   - On the map (Shane 2026-12-06, phone): closing the panel no longer wipes a worked-out coverage. It stays on the map with a
     small bar ("Radar coverage on the map", Open, Turn off), like See on map on a report leaves its marker. "See on map" in the
     result (and the sheet's Map stop on a phone) fits the coverage into the part of the map the panel leaves clear.
   window.OSAP_RADARCOV = { open(lat, lon, opts), hide, close (hide and clear), off, isOpen, onMap, seeOnMap, state, M (the pure
   sums, also module.exports for the tests) } */
(function (root) {
  "use strict";
  var R_EARTH = 6371008.8;
  /* ---------- the pure sums (node tests: tests/radarcov.test.mjs) ---------- */
  var M = {
    /* smooth-Earth radar horizon in metres, heights in metres above the surface, k the refraction coefficient */
    horizon: function (h1, h2, k) { var Re = R_EARTH / (1 - (k || 0)); return Math.sqrt(2 * Re * Math.max(0, h1)) + Math.sqrt(2 * Re * Math.max(0, h2)); },
    /* seen / blind / unknown over the cells inside the range, for a target height h (metres above the ground) */
    tally: function (cls, minH, h) {
      var v = 0, b = 0, u = 0;
      for (var p = 0; p < cls.length; p++) {
        var c = cls[p]; if (c === 0) continue;
        var m = minH[p];
        if (!(m === m)) u++; else if (m <= h) v++; else b++;
      }
      var t = v + b + u;
      return { cells: t, seen: v, blind: b, unknown: u, seen_pct: t ? v / t * 100 : 0, blind_pct: t ? b / t * 100 : 0, unknown_pct: t ? u / t * 100 : 0 };
    },
    /* bands for "lowest height seen" */
    BANDS: [[30, "under 30 m"], [100, "30 to 100 m"], [300, "100 to 300 m"], [1000, "300 m to 1 km"], [3000, "1 to 3 km"], [10000, "3 to 10 km"], [Infinity, "over 10 km"]],
    band: function (m) { for (var i = 0; i < M.BANDS.length; i++) if (m < M.BANDS[i][0]) return i; return M.BANDS.length - 1; },
    /* the cell (column, row) of a point in a result's grid (Web Mercator cells, bounds [[s, w], [n, e]] at the cell edges) */
    cellOf: function (bounds, n, lat, lon) {
      function my(a) { var s = Math.sin(a * Math.PI / 180); return Math.log((1 + s) / (1 - s)) / 2; }
      var w = bounds[0][1], e = bounds[1][1], s = bounds[0][0], no = bounds[1][0];
      var i = Math.floor((lon - w) / (e - w) * n), j = Math.floor((my(no) - my(lat)) / (my(no) - my(s)) * n);
      return i < 0 || j < 0 || i >= n || j >= n ? null : [i, j];
    }
  };
  if (typeof module !== "undefined" && module.exports) { module.exports = M; return; }

  var W = root, D = document, map = W.__asapMap, L = W.L;
  if (!map || !L || /[?&](watchscan|wopen)=/.test(location.search)) return;
  var KEY = "osap-radarcov", VERSION = "osap-radarcov/1";
  /* presets: only published figures, each with its source */
  var PRESETS = [
    { id: "own", label: "Your own figures" },
    { id: "ks1c", label: "KS-1C air defense battery (HQ-12 export)", rangeKm: 70, minKm: 5, altMin: 300, altMax: 27000,
      src: "Army Recognition, 19 Sep 2023", url: "https://armyrecognition.com/archives/archives-land-defense/land-defense-2023/cambodian-army-now-equipped-with-chinese-made-ks-1c-kaishan-1c-air-defense-system",
      note: "Published engagement envelope: 5 to 70 km range, 300 m to 27 km altitude. Antenna height is not published: set your own.", group: "Air defense" },
    { id: "96l6e", label: "96L6E all-altitude detector (S-300PMU2 / S-400)", rangeKm: 300, minKm: 5, band: "C", group: "Air defense",
      src: "Missilery.info reference, 96L6E table", url: "https://en.missilery.info/missile/c300pmu2/96l6e",
      note: "Published: targets detected 5 to 300 km, C band. Often raised on a 40V6M tower whose height is not given: set your own antenna height." },
    { id: "trml4d", label: "TRML-4D air surveillance radar (Hensoldt)", rangeKm: 250, minKm: 0.2, altMax: 30000, group: "Air surveillance",
      src: "Hensoldt product page", url: "https://www.hensoldt.net/products/trml-4d-air-surveillance-and-target-acquisition-radar",
      note: "Published: instrumented range 250 km, instrumented altitude 30 km, fighters tracked beyond 120 km. Antenna height is not published: set your own." },
    { id: "giraffeambd", label: "Giraffe AMB D (Saab)", rangeKm: 250, ant: 16, band: "C", group: "Air surveillance",
      src: "Saab product page and sheet, June 2026", url: "https://www.saab.com/products/giraffe-amb-d",
      note: "Published: instrumented range 250 km, C band, mast lifts the antenna to 16 m above the ground." },
    { id: "giraffe4a", label: "Giraffe 4A (Saab)", rangeKm: 400, group: "Air surveillance",
      src: "Saab product page", url: "https://www.saab.com/products/giraffe-4a",
      note: "Published: instrumented range up to 400 km for air surveillance. Mast height is not published: set your own." }
  ];
  var HEIGHTS = [30, 100, 300, 1000, 3000, 10000];
  var KS = { "0.25": "Standard radar (4/3 Earth)", "0": "None (Earth's curve only)" };
  function num(v, d) { v = parseFloat(v); return v === v && isFinite(v) ? v : d; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function grid(lat, lon, dg) { try { var g = W.OSAP_GEO && W.OSAP_GEO.mgrs(lat, lon, dg); if (g) return g; } catch (e) {} return (+lat).toFixed(4) + ", " + (+lon).toFixed(4); }
  function zt(ms) { return W.OSAP_TIME && W.OSAP_TIME.dualT ? W.OSAP_TIME.dualT(ms, { date: true }) : new Date(ms).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function hm(m) { return m >= 1000 ? (m / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 }) + " km" : Math.round(m).toLocaleString("en-US") + " m"; }
  function kmTxt(m) { return Math.round(m / 1000).toLocaleString("en-US") + " km"; }
  var S0 = {}; try { S0 = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) {}
  var S = { ant: Math.min(500, Math.max(0, num(S0.ant, 10))), km: Math.min(400, Math.max(5, num(S0.km, 100))), k: KS[String(S0.k)] ? String(S0.k) : "0.25",
    h: HEIGHTS.indexOf(S0.h) >= 0 ? S0.h : 100, view: S0.view === "low" ? "low" : "one", pre: "own" };
  function keep() { try { localStorage.setItem(KEY, JSON.stringify({ ant: S.ant, km: S.km, k: S.k, h: S.h, view: S.view })); } catch (e) {} }
  /* options grouped by role; every preset but "Your own figures" carries its published source */
  function presetOpts() {
    var out = "", grp = null;
    PRESETS.forEach(function (q) {
      if ((q.group || null) !== grp) { if (grp) out += "</optgroup>"; grp = q.group || null; if (grp) out += '<optgroup label="' + esc(grp) + '">'; }
      out += '<option value="' + q.id + '"' + (q.id === S.pre ? " selected" : "") + ">" + esc(q.label) + "</option>";
    });
    return out + (grp ? "</optgroup>" : "");
  }
  function preset() { for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === S.pre) return PRESETS[i]; return PRESETS[0]; }

  var ST = { site: null, res: null, busy: false, err: "", at: 0, tap: null, arm: false, run: 0 };
  var el = null, lay = L.layerGroup(), img = null, imgUrl = null;
  if (!map.getPane("rcpane")) { map.createPane("rcpane"); map.getPane("rcpane").style.zIndex = 420; map.getPane("rcpane").style.pointerEvents = "none"; }
  if (!map.getPane("rclines")) { map.createPane("rclines"); map.getPane("rclines").style.zIndex = 630; }

  var CSS = "#radarcov{position:fixed;inset:0;z-index:100000;overflow:auto;background:rgba(0,0,0,.45);padding:16px}" +
    "#radarcov .cbox{max-width:560px;margin:0 auto;background:var(--surface,#fff);color:var(--ink,#111);border-radius:8px;padding:10px 16px 16px;font-size:13px;line-height:1.45;box-shadow:0 6px 24px rgba(0,0,0,.3)}" +
    "#radarcov .chead{display:flex;align-items:center;gap:8px;position:sticky;top:-16px;background:var(--surface,#fff);padding:6px 0;z-index:1}#radarcov .chead h2{margin:0;font-size:16px;flex:1}" +
    "#radarcov button,#radarcov select,#radarcov input{font:inherit;font-size:13px;min-height:32px;border:1px solid var(--line,#bbb);background:var(--surface,#fff);color:inherit;border-radius:5px;padding:3px 9px}" +
    "#radarcov button{cursor:pointer}#radarcov button.go{background:#0b7285;border-color:#0b7285;color:#fff;font-weight:600}#radarcov button[aria-pressed=true]{background:#0b7285;border-color:#0b7285;color:#fff}" +
    "#radarcov input[type=number]{width:90px}#radarcov .g{display:grid;grid-template-columns:auto 1fr;gap:6px 10px;align-items:center;margin:8px 0}#radarcov .g>span{color:var(--muted,#555)}" +
    "#radarcov .pt{font-family:ui-monospace,Menlo,Consolas,monospace}#radarcov .row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}" +
    "#radarcov .note{font-size:12px;color:var(--muted,#555);margin:4px 0}#radarcov .tag{display:inline-block;font-size:11px;font-weight:700;letter-spacing:.03em;border:1px solid #0b7285;color:#0b7285;border-radius:3px;padding:0 5px;margin-left:6px}" +
    "#radarcov .box{border:1px solid var(--line,#ddd);border-radius:6px;padding:6px 9px;margin:8px 0}#radarcov .err{color:#b71c1c}" +
    "#radarcov .key{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;margin:4px 0}#radarcov .key i{display:inline-block;width:14px;height:12px;border-radius:2px;margin-right:4px;vertical-align:-1px;border:1px solid rgba(0,0,0,.25)}" +
    "#radarcov .big{font-size:15px;font-weight:700}" +
    "@media (max-width:700px){#radarcov{padding:6px}#radarcov .g{grid-template-columns:1fr;gap:2px 0}#radarcov .g>span{margin-top:6px;font-size:12px}#radarcov button,#radarcov select,#radarcov input{font-size:16px;min-height:40px}}" +
    ".rcsite{background:none;border:0}.rcsite span{display:inline-block;transform:translate(10px,-50%);white-space:nowrap;font:600 11px/1.2 ui-monospace,Menlo,Consolas,monospace;background:rgba(255,255,255,.92);color:#0b3d4a;border:1px solid #0b7285;border-radius:3px;padding:1px 4px}" +
    ".rcpop{font-size:12.5px;line-height:1.4}.rcpop b{font-size:13px}" +
    "#rc-onmap{position:absolute;left:10px;bottom:80px;z-index:1000;display:flex;align-items:center;gap:6px;max-width:calc(100% - 24px);box-sizing:border-box;" +
    "background:var(--surface,#fff);color:var(--ink,#111);border:1px solid #0b7285;border-radius:8px;padding:4px 4px 4px 10px;box-shadow:0 2px 10px rgba(0,0,0,.3);font-size:13px;line-height:1.3}" +
    "#rc-onmap[hidden]{display:none}#rc-onmap .t{min-width:0;overflow:hidden}#rc-onmap .t b,#rc-onmap .t .s{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#rc-onmap .t b{color:#0b3d4a}#rc-onmap .t .s{font-size:12px;color:var(--muted,#555)}" +
    "#rc-onmap button{font:inherit;font-size:13px;min-height:32px;border:1px solid var(--line,#bbb);background:var(--surface,#fff);color:inherit;border-radius:5px;padding:3px 9px;cursor:pointer;flex:none}" +
    "#rc-onmap button[data-rcm=off]{border-color:#b71c1c;color:#b71c1c}" +
    "@media (max-width:700px){#rc-onmap button{font-size:15px;min-height:40px}}";
  /* colours: seen green, blind red, unknown hatched grey; "lowest height seen" from dark (seen low) to pale (only high) */
  var C_SEEN = [46, 160, 67, 115], C_BLIND = [198, 40, 40, 120];
  var C_BAND = [[0, 90, 50, 150], [35, 139, 69, 140], [116, 196, 118, 130], [254, 224, 139, 135], [253, 141, 60, 140], [215, 48, 31, 145], [103, 0, 13, 150]];
  function rgba(c) { return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + (c[3] / 255 + 0.25).toFixed(2) + ")"; }

  function ensure() {
    if (el) return el;
    var st = D.createElement("style"); st.textContent = CSS; D.head.appendChild(st);
    el = D.createElement("div"); el.id = "radarcov"; el.hidden = true; el.setAttribute("role", "dialog"); el.setAttribute("aria-labelledby", "radarcov-h");
    el.innerHTML = '<div class="cbox"></div>';
    D.body.appendChild(el);
    el.addEventListener("click", onClick); el.addEventListener("change", onChange);
    el.addEventListener("click", function (e) { if (e.target === el) close(); });
    if (W.OSAP_SPLIT) {
      W.OSAP_SPLIT.add(el, ".chead");
      /* the sheet's own close (its handle's x) presses the panel's Close, which keeps a worked-out coverage on the map */
      if (W.OSAP_SPLIT.sheet) W.OSAP_SPLIT.sheet(el, { close: '[data-rc="close"]', status: status });
    }
    D.addEventListener("osap:split", function () { if (!el.hidden) render(); });
    /* the sheet's Map stop (phone): show the whole coverage in the map left clear */
    D.addEventListener("osap:sheet", function (e) { if (e.detail && e.detail.el === el && e.detail.stop === "min" && ST.res) setTimeout(fit, 60); });
    return el;
  }
  function isOpen() { return !!el && !el.hidden; }
  function onMap() { return !!ST.res || ST.busy; }
  /* the sheet handle's status line, so the Map stop still says what is drawn */
  function status() {
    var r = ST.res; if (ST.busy) return "Working it out…"; if (!r) return "";
    if (S.view !== "one") return "Lowest height seen, " + kmTxt(r.inputs.radius_m);
    return M.tally(r.cls, r.minH, S.h).seen_pct.toFixed(0) + "% seen at " + hm(S.h);
  }
  function horizonFor(h) { var s = ST.site; return M.horizon((s && s.zg > 0 ? s.zg : 0) + S.ant, h, +S.k); }

  function render() {
    ensure();
    var s = ST.site, p = preset(), r = ST.res, h = "";
    h += '<div class="chead"><h2 id="radarcov-h">Radar coverage</h2>' + (W.OSAP_SPLIT ? W.OSAP_SPLIT.btn() : "") + '<button type="button" data-rc="close" aria-label="Close radar coverage">Close</button></div>';
    h += '<p class="note" style="margin-top:0">What a radar at this spot could see, and where a target at a given height stays hidden by the ground or below the Earth\'s curve. <b>Computed geometry, not an observation.</b></p>';
    h += '<div class="g"><span>Radar site</span><div><div class="row">' + (s ? '<span class="pt">' + esc(grid(s.lat, s.lon, s.emitter ? 3 : 5)) + "</span>" : "<i>not set</i>") +
      '<button type="button" data-rc="pick" aria-pressed="' + ST.arm + '">Pick on map</button></div>' +
      (s && s.zg != null ? '<div class="note">Ground there: ' + (s.zg === s.zg ? esc(Math.round(s.zg)) + " m above sea level" : "no elevation data") + "</div>" : "") +
      (s && s.emitter ? '<div class="note">From a possible radar emitter (Sentinel-1 interference flags, C band). Its position is only good to about ' + esc(s.emitter.r) + " km, so the transmitter may not be at the marker: the coverage is drawn from the marker.</div>" : "") + "</div>";
    h += '<span>Preset</span><div><select id="rc-pre" aria-label="Radar preset">' + presetOpts() + "</select>" +
      (p.src ? '<div class="note">' + esc(p.note) + ' Source: <a href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer">' + esc(p.src) + "</a>.</div>" : "") + "</div>";
    h += '<span>Antenna height</span><div class="row"><input type="number" id="rc-ant" min="0" max="500" step="1" value="' + S.ant + '" aria-label="Antenna height in meters above the ground"> m above the ground</div>';
    h += '<span>Work out to</span><div class="row"><input type="number" id="rc-km" min="5" max="400" step="5" value="' + S.km + '" aria-label="Range in kilometers"> km from the radar (5 to 400)</div>';
    h += '<span>Refraction</span><div><select id="rc-k" aria-label="Atmospheric refraction">' + Object.keys(KS).map(function (k) { return '<option value="' + k + '"' + (k === S.k ? " selected" : "") + ">" + esc(KS[k]) + "</option>"; }).join("") + "</select></div></div>";
    h += '<div class="row"><button type="button" class="go" data-rc="run"' + (s && !ST.busy ? "" : " disabled") + ">" + (ST.busy ? "Working it out…" : r ? "Work it out again" : "Work out coverage") + "</button>" +
      (r ? '<button type="button" data-rc="see">See on map</button><button type="button" data-rc="clear">Clear from map</button>' : "") + "</div>";
    if (r) h += '<p class="note">Close keeps the coverage on the map; turn it off from the bar on the map or with Clear from map.</p>';
    if (ST.busy) h += '<p class="note" aria-live="polite">Loading elevation tiles and sweeping ' + esc(kmTxt(S.km * 1000)) + " round the site. The map stays usable.</p>";
    if (ST.err) h += '<p class="err" role="alert">' + esc(ST.err) + "</p>";
    if (r && (r.inputs.ant !== S.ant || r.inputs.k !== +S.k || r.inputs.radius_m !== Math.round(S.km * 1000))) h += '<p class="note" style="color:#e65100"><b>Inputs changed since this was worked out.</b> The map still shows the earlier inputs listed below: work it out again to update it.</p>';
    if (r) h += result(r);
    el.firstChild.innerHTML = h;
    if (W.OSAP_SPLIT && W.OSAP_SPLIT.sheet && el._osheet) W.OSAP_SPLIT.sheet(el);
    bar();
  }
  function result(r) {
    var a = r.inputs, t = M.tally(r.cls, r.minH, S.h), hz = M.horizon((a.zg > 0 ? a.zg : 0) + a.ant, S.h, a.k), p = a.preset;
    var h = '<div class="box"><div class="row" role="group" aria-label="What to show"><button type="button" data-view="one" aria-pressed="' + (S.view === "one") + '">Seen or blind at one height</button><button type="button" data-view="low" aria-pressed="' + (S.view === "low") + '">Lowest height seen</button></div>';
    if (S.view === "one") {
      h += '<p style="margin:8px 0 4px">Target height above the ground (or sea):</p><div class="row" role="group" aria-label="Target height">' +
        HEIGHTS.map(function (x) { return '<button type="button" data-h="' + x + '" aria-pressed="' + (S.h === x) + '">' + esc(hm(x)) + "</button>"; }).join("") + "</div>";
      h += '<p style="margin:8px 0 2px"><span class="big">' + t.seen_pct.toFixed(0) + "% seen</span> · " + t.blind_pct.toFixed(0) + "% blind" + (t.unknown_pct >= 0.5 ? " · " + t.unknown_pct.toFixed(0) + "% unknown" : "") +
        " of the ground within " + esc(kmTxt(a.radius_m)) + ", for a target " + esc(hm(S.h)) + " up.</p>";
      h += '<p class="note">Smooth-Earth radar horizon for that height (dashed ring): <b>' + esc(kmTxt(hz)) + "</b>" + (hz > a.radius_m ? ", beyond the " + esc(kmTxt(a.radius_m)) + " worked out" : "") + ". Inside it, red is ground and hills hiding the target.</p>";
      if (p && (p.altMin || p.altMax) && (S.h < (p.altMin || 0) || S.h > (p.altMax || Infinity))) h += '<p class="note"><b>Outside the published envelope</b> (' + esc(p.altMin ? hm(p.altMin) + " to " + hm(p.altMax) : "up to " + hm(p.altMax)) + "): line of sight alone does not mean it could engage there.</p>";
      h += '<div class="key"><span><i style="background:' + rgba(C_SEEN) + '"></i>Seen</span><span><i style="background:repeating-linear-gradient(45deg,#781414 0 3px,' + rgba(C_BLIND) + ' 3px 8px)"></i>Blind (ground or Earth\'s curve)</span><span><i style="background:repeating-linear-gradient(45deg,#777 0 2px,#bbb 2px 5px)"></i>Unknown (no elevation data)</span></div>';
    } else {
      h += '<p style="margin:8px 0 4px">The lowest a target can be, above the ground or sea, and still be in the radar\'s line of sight. Below that it is in a blind spot.</p>' +
        '<div class="key">' + M.BANDS.map(function (b, i) { return '<span><i style="background:' + rgba(C_BAND[i]) + '"></i>' + esc(b[1]) + "</span>"; }).join("") + '<span><i style="background:repeating-linear-gradient(45deg,#777 0 2px,#bbb 2px 5px)"></i>Unknown</span></div>';
    }
    h += '<p class="note">Tap the map for the lowest height seen at that spot.</p>';
    if (ST.tap) h += '<p class="pt" aria-live="polite">' + esc(ST.tap) + "</p>";
    h += "</div>";
    h += '<div class="box note"><b style="color:var(--ink,#111)">Computed geometry, not observed</b><span class="tag">INFORMATION ONLY</span>' +
      "<p><b>Inputs:</b> radar at " + esc(grid(a.lat, a.lon, a.emitter ? 3 : 5)) + ", ground " + (a.zg === a.zg ? esc(Math.round(a.zg)) + " m" : "unknown") + ", antenna " + esc(a.ant) + " m above the ground; worked out to " + esc(kmTxt(a.radius_m)) +
      "; refraction " + esc(KS[String(a.k)]) + " (k = " + esc(a.k) + (a.k ? ", effective Earth radius " + esc(Math.round(R_EARTH / (1 - a.k) / 1000).toLocaleString("en-US")) + " km" : "") + ")" + (p && p.src ? "; preset " + esc(p.label) + " (" + esc(p.src) + ")" : "") + ".</p>" +
      "<p><b>Ground:</b> " + esc((r.sources || []).map(function (q) { return q.label; }).join("; ") || "OSAP DEM") + ", grid " + esc(Math.round(r.res_m)) + " m, coverage " + (r.coverage_pct >= 99.95 ? "complete" : esc(r.coverage_pct.toFixed(1)) + "%") + ". Sea read as sea level. Worked out " + esc(zt(ST.at)) + ".</p>" +
      "<p><b>Not modelled:</b> the radar's power, beam and lowest elevation angle, ground and sea clutter, ducting and weather, and buildings or trees beyond what the elevation model carries (in places it is a surface model, so forest and big buildings count as ground). A target in line of sight is not necessarily detected; a blind spot here can still be covered by another sensor.</p>" +
      "<p>Method: one sweep from the antenna to every edge cell of the grid, keeping the steepest ground angle along each ray (Earth's curve and refraction applied); the lowest height seen follows from that angle. Rules " + VERSION + ".</p></div>";
    return h;
  }

  /* ---------- the map ---------- */
  function drawSite() {
    lay.eachLayer(function (l) { if (l.rc === "site") lay.removeLayer(l); });
    var s = ST.site; if (!s) return;
    var m = L.circleMarker([s.lat, s.lon], { pane: "rclines", radius: 7, color: "#fff", weight: 2.5, fillColor: "#0b7285", fillOpacity: 1, interactive: false }); m.rc = "site"; lay.addLayer(m);
    var t = L.marker([s.lat, s.lon], { pane: "rclines", interactive: false, keyboard: false, icon: L.divIcon({ className: "rcsite", iconSize: [0, 0], html: "<span>Radar " + esc(grid(s.lat, s.lon, s.emitter ? 3 : 5)) + "</span>" }) }); t.rc = "site"; lay.addLayer(t);
  }
  function drawRings() {
    lay.eachLayer(function (l) { if (l.rc === "ring") lay.removeLayer(l); });
    var r = ST.res; if (!r) return;
    var a = r.inputs, c = [a.lat, a.lon];
    var rg = L.circle(c, { pane: "rclines", radius: a.radius_m, fill: false, color: "#0b3d4a", weight: 1.5, interactive: false }); rg.rc = "ring"; lay.addLayer(rg);
    if (S.view === "one") {
      var hz = M.horizon((a.zg > 0 ? a.zg : 0) + a.ant, S.h, a.k);
      if (hz < a.radius_m * 1.5) { var hr = L.circle(c, { pane: "rclines", radius: hz, fill: false, color: "#0b7285", weight: 2, dashArray: "8 6", interactive: false }); hr.rc = "ring"; hr.bindTooltip("Radar horizon, " + hm(S.h) + " target: " + kmTxt(hz), { sticky: true }); lay.addLayer(hr); }
    }
  }
  function paint() {
    var r = ST.res; if (!r) return;
    var n = r.n, cv = D.createElement("canvas"); cv.width = cv.height = n;
    var cx = cv.getContext("2d"), im = cx.createImageData(n, n), d = im.data, cls = r.cls, mh = r.minH, H = S.h, one = S.view === "one";
    for (var j = 0; j < n; j++) for (var i = 0; i < n; i++) {
      var p = j * n + i, k = p * 4, c = cls[p]; if (c === 0) continue;
      var m = mh[p], col;
      if (!(m === m)) { var hatch = ((i + j) % 6) < 2; d[k] = d[k + 1] = d[k + 2] = hatch ? 70 : 150; d[k + 3] = hatch ? 160 : 60; continue; }
      col = one ? (m <= H ? C_SEEN : C_BLIND) : C_BAND[M.band(m)];
      if (one && m > H && ((i + j) % 8) < 3) { d[k] = 120; d[k + 1] = 20; d[k + 2] = 20; d[k + 3] = 185; continue; } /* blind is striped, not told by colour alone */
      d[k] = col[0]; d[k + 1] = col[1]; d[k + 2] = col[2]; d[k + 3] = col[3];
    }
    cx.putImageData(im, 0, 0);
    var b = L.latLngBounds(r.bounds[0], r.bounds[1]), run = ST.run;
    cv.toBlob(function (bl) {
      if (!bl || !ST.res || ST.run !== run) return;
      var u = URL.createObjectURL(bl);
      if (img) img.setUrl(u).setBounds(b); else { img = L.imageOverlay(u, b, { pane: "rcpane", interactive: false, className: "vsimg" }); lay.addLayer(img); }
      if (imgUrl) URL.revokeObjectURL(imgUrl); imgUrl = u;
    });
    drawRings(); legend();
  }
  function legend() {
    if (!W.OSAP_LEGEND) return;
    var r = ST.res;
    W.OSAP_LEGEND.set("radarcov", r ? "<h3>Radar coverage (computed)</h3>" + (S.view === "one" ?
      '<p class="mlkey" style="margin:2px 0"><span style="background:' + rgba(C_SEEN) + '"></span>Seen, target ' + esc(hm(S.h)) + ' up</p><p class="mlkey" style="margin:2px 0"><span style="background:repeating-linear-gradient(45deg,#781414 0 3px,' + rgba(C_BLIND) + ' 3px 8px)"></span>Blind (ground or Earth\'s curve)</p><p class="mlkey" style="margin:2px 0">Dashed ring: smooth-Earth radar horizon</p>' :
      M.BANDS.map(function (b, i) { return '<p class="mlkey" style="margin:2px 0"><span style="background:' + rgba(C_BAND[i]) + '"></span>Seen from ' + esc(b[1]) + "</p>"; }).join("")) : "");
  }
  function clearMap() { if (img) { lay.removeLayer(img); img = null; } if (imgUrl) { URL.revokeObjectURL(imgUrl); imgUrl = null; } lay.eachLayer(function (l) { if (l.rc === "ring") lay.removeLayer(l); }); if (W.OSAP_LEGEND) W.OSAP_LEGEND.set("radarcov", ""); }

  /* fit the worked-out circle into the part of the map the docked panel leaves clear */
  function fit() {
    var r = ST.res; if (!r) return;
    var c = L.latLng(r.inputs.lat, r.inputs.lon), b = c.toBounds(2 * r.inputs.radius_m);
    var pad = W.OSAP_SPLIT && W.OSAP_SPLIT.clear ? W.OSAP_SPLIT.clear() : { tl: [0, 0], br: [0, 0] };
    pad.br[0] = Math.max(pad.br[0], toolsW());
    try { map.invalidateSize(); map.fitBounds(b, { paddingTopLeft: [pad.tl[0] + 12, pad.tl[1] + 12], paddingBottomRight: [pad.br[0] + 12, pad.br[1] + 12], animate: false }); } catch (e) {}
  }
  /* the map tools rail on the right (assets/osap-atak.js): keep the coverage and the bar out from under it */
  function toolsW() {
    var t = D.getElementById("atk-tools"); if (!t || !t.getClientRects().length) return 0;
    var mr = map.getContainer().getBoundingClientRect(), r = t.getBoundingClientRect();
    return r.left > mr.left + mr.width / 2 ? Math.max(0, Math.round(mr.right - r.left)) : 0;
  }
  /* the bar on the map while the panel is closed and the coverage is still drawn */
  var barEl = null;
  function bar() {
    var show = !isOpen() && onMap() && map.hasLayer(lay);
    if (!show) { if (barEl) barEl.hidden = true; return; }
    if (!barEl) {
      barEl = D.createElement("div"); barEl.id = "rc-onmap"; barEl.setAttribute("role", "region"); barEl.setAttribute("aria-label", "Radar coverage on the map");
      L.DomEvent.disableClickPropagation(barEl); L.DomEvent.disableScrollPropagation(barEl);
      barEl.addEventListener("click", function (e) {
        var b = e.target.closest("button"); if (!b) return;
        var a = b.getAttribute("data-rcm");
        if (a === "open") open();
        else if (a === "off") off();
      });
      map.getContainer().appendChild(barEl);
    }
    var st = status(), s = ST.site;
    barEl.style.maxWidth = "calc(100% - " + (toolsW() + 20) + "px)";
    barEl.innerHTML = '<span class="t"' + (s ? ' title="Radar at ' + esc(grid(s.lat, s.lon, s.emitter ? 3 : 5)) + '"' : "") + "><b>Radar coverage</b>" + (st ? '<span class="s">' + esc(st) + "</span>" : "") + "</span>" +
      '<button type="button" data-rcm="open" aria-label="Open radar coverage">Open</button><button type="button" data-rcm="off" aria-label="Turn off radar coverage">Turn off</button>';
    barEl.hidden = false;
  }
  function seeOnMap() {
    if (!ST.res) return;
    var docked = el && el.classList.contains("osheet-on"), ph = W.innerWidth <= 700;
    map.closePopup();
    if (docked && ph && W.OSAP_SPLIT && W.OSAP_SPLIT.stop) W.OSAP_SPLIT.stop(el, "min");
    else if (!docked) hide();
    setTimeout(fit, ph ? 80 : 0);
  }

  /* ---------- running it ---------- */
  function setSite(lat, lon, emitter) {
    ST.site = { lat: +lat, lon: +lon, zg: null, emitter: emitter || null };
    ST.res = null; ST.tap = null; ST.err = ""; ST.run++; clearMap(); drawSite();
    var T = W.OSAP_TERRAIN_ANALYSIS, site = ST.site;
    if (T && T.elevationAt) T.elevationAt(site.lat, site.lon).then(function (x) { if (ST.site !== site || ST.res) return; site.zg = x && !x.nodata ? x.elev_m : NaN; if (isOpen()) render(); }, function () {});
  }
  function calc() {
    var T = W.OSAP_TERRAIN_ANALYSIS, s = ST.site;
    if (!s) return;
    if (!T || !T.viewshed) { ST.err = "Terrain analysis is still loading. Try again in a moment."; render(); return; }
    var run = ++ST.run, p = preset(), k = +S.k, R = Math.round(S.km * 1000);
    ST.busy = true; ST.err = ""; ST.tap = null; clearMap(); render();
    T.viewshed({ lat: s.lat, lon: s.lon, observer_height_m: S.ant, target_height_m: 0, radius_m: R, res_m: 30, curvature: true, refraction_k: k, wide: true }).then(function (r) {
      if (run !== ST.run) return;
      ST.busy = false; ST.at = Date.now();
      if (!r.minH) throw new Error("This copy of the terrain engine is out of date. Reload the page.");
      r.inputs = { lat: s.lat, lon: s.lon, zg: r.Zg, ant: S.ant, radius_m: r.assumptions ? r.assumptions.radius_m : R, k: k, emitter: s.emitter, preset: p.src ? p : null };
      if (r.Zg === r.Zg) s.zg = r.Zg;
      ST.res = r; render(); paint();
      if (!isOpen() || (el && el.classList.contains("osheet-on"))) fit();
      var rb = el && el.querySelector(".box"); if (rb && rb.scrollIntoView) try { rb.scrollIntoView({ block: "start", behavior: "smooth" }); } catch (x) {}
    }).catch(function (e) {
      if (run !== ST.run) return;
      ST.busy = false; bar(); ST.err = /No elevation at the observer/.test(String(e && e.message)) ? "There is no elevation data at the radar site, so nothing can be worked out from there." : "Could not work it out: " + ((e && e.message) || e) + ". Check the connection and try again.";
      render();
    });
  }
  function readout(lat, lon) {
    var r = ST.res; if (!r) return "";
    var c = M.cellOf(r.bounds, r.n, lat, lon), g = grid(lat, lon, 4);
    if (!c) return g + ": outside the area worked out.";
    var p = c[1] * r.n + c[0], cl = r.cls[p], m = r.minH[p];
    if (cl === 0) return g + ": outside the " + kmTxt(r.inputs.radius_m) + " worked out.";
    if (!(m === m)) return g + ": unknown, no elevation data here or on the way.";
    return g + ": a target here is in the radar's line of sight from " + hm(m) + " above the ground" + (m < 1 ? " (ground level)" : "") + ". Lower than that, it is hidden.";
  }

  /* ---------- the panel's controls ---------- */
  function onClick(e) {
    var b = e.target.closest("button"); if (!b) return;
    var a = b.getAttribute("data-rc");
    if (a === "close") hide();
    else if (a === "see") seeOnMap();
    else if (a === "pick") { ST.arm = !ST.arm; render(); }
    else if (a === "run") calc();
    else if (a === "clear") { ST.res = null; ST.tap = null; ST.run++; clearMap(); render(); }
    else if (b.hasAttribute("data-h")) { S.h = +b.getAttribute("data-h"); keep(); render(); paint(); }
    else if (b.hasAttribute("data-view")) { S.view = b.getAttribute("data-view"); keep(); render(); paint(); }
  }
  function onChange(e) {
    var t = e.target;
    if (t.id === "rc-pre") { S.pre = t.value; var p = preset(); if (p.rangeKm) S.km = Math.min(400, p.rangeKm); if (p.ant != null) S.ant = p.ant; keep(); render(); }
    else if (t.id === "rc-ant") { S.ant = Math.min(500, Math.max(0, num(t.value, S.ant))); keep(); if (ST.res) render(); }
    else if (t.id === "rc-km") { S.km = Math.min(400, Math.max(5, num(t.value, S.km))); t.value = S.km; keep(); if (ST.res) render(); }
    else if (t.id === "rc-k") { S.k = KS[t.value] ? t.value : "0.25"; keep(); if (ST.res) render(); }
  }
  map.on("click", function (e) {
    if (!isOpen()) return;
    if (ST.arm) { ST.arm = false; setSite(e.latlng.lat, e.latlng.lng, null); render(); return; }
    if (!ST.res) return;
    ST.tap = readout(e.latlng.lat, e.latlng.lng); render();
    L.popup({ maxWidth: 260 }).setLatLng(e.latlng).setContent('<div class="rcpop" data-keep-pop>' + esc(ST.tap) + "</div>").openOn(map);
  });

  function open(lat, lon, o) {
    o = o || {};
    ensure();
    if (!map.hasLayer(lay)) lay.addTo(map);
    if (lat != null && lon != null && isFinite(lat) && isFinite(lon)) setSite(lat, lon, o.emitter || null);
    el.hidden = false; render(); bar();
    if (W.OSAP_SPLIT && W.OSAP_SPLIT.apply) try { W.OSAP_SPLIT.apply(el); } catch (e) {}
    if (o.run && ST.site) calc();
  }
  /* Close: the panel goes, a worked-out (or still running) coverage stays on the map with its bar; nothing to keep, all clears */
  function hide() {
    if (!onMap()) { close(); return; }
    if (el) el.hidden = true; ST.arm = false; ST.tap = null; map.closePopup(); bar();
  }
  /* clear everything: panel, picture, rings, site, legend and the bar */
  function close() { if (el) el.hidden = true; ST.arm = false; ST.run++; ST.busy = false; ST.res = null; ST.tap = null; clearMap(); if (map.hasLayer(lay)) map.removeLayer(lay); lay.clearLayers(); bar(); }
  function off() { close(); }

  /* long-press ring > Terrain */
  W.OSAP_TERRAIN_TOOLS = W.OSAP_TERRAIN_TOOLS || [];
  W.OSAP_TERRAIN_TOOLS.push({ id: "radar", label: "Radar coverage from here", run: function (ll) { open(ll.lat, ll.lng); } });
  /* the possible radar emitter pop-up's button (assets/osap-rfi.js): data-radarcov="lat,lon,r km" */
  D.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-radarcov]"); if (!b) return;
    e.preventDefault();
    var v = String(b.getAttribute("data-radarcov")).split(",").map(Number);
    if (!(isFinite(v[0]) && isFinite(v[1]))) return;
    map.closePopup();
    open(v[0], v[1], { emitter: { r: isFinite(v[2]) ? v[2] : null } });
  });

  W.OSAP_RADARCOV = {
    version: VERSION, open: open, close: close, hide: hide, off: off, isOpen: isOpen, onMap: onMap, seeOnMap: seeOnMap, run: calc, M: M,
    set: function (o) { o = o || {}; if (o.ant != null) S.ant = Math.min(500, Math.max(0, +o.ant)); if (o.km != null) S.km = Math.min(400, Math.max(5, +o.km)); if (o.k != null && KS[String(o.k)]) S.k = String(o.k); if (o.h != null && HEIGHTS.indexOf(+o.h) >= 0) S.h = +o.h; if (o.view) S.view = o.view === "low" ? "low" : "one"; if (o.pre) S.pre = o.pre; keep(); if (isOpen()) { render(); paint(); } },
    readout: readout,
    state: function () { var r = ST.res; return { site: ST.site, busy: ST.busy, err: ST.err, tap: ST.tap, settings: Object.assign({}, S), result: r ? { n: r.n, res_m: r.res_m, radius_m: r.inputs.radius_m, Zg: r.Zg, tally: M.tally(r.cls, r.minH, S.h), horizon_m: M.horizon((r.inputs.zg > 0 ? r.inputs.zg : 0) + r.inputs.ant, S.h, r.inputs.k), img: !!img } : null, layers: lay.getLayers().map(function (l) { return l.rc || "img"; }), open: isOpen(), bar: !!barEl && !barEl.hidden }; }
  };
})(typeof window !== "undefined" ? window : this);
