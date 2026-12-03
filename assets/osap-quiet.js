/* AXIOM OSAP · Nobody's reporting this (Today card + Map overlays > Infrastructure > "Nobody's reporting this").
   - Data: quiet.json on the repository's live-quiet branch, written every 3 hours by tools/refresh_quiet.mjs
     (.github/workflows/refresh-quiet.yml), sealed for the owner and read through /locked/live-quiet/quiet.json. Rules "quiet-v1" in tools/quiet_lib.mjs.
   - What a listing is: a place where two or more DIFFERENT kinds of OSAP instrument flagged something unusual in the same two
     days (new satellite heat, GPS interference that began, a new possible radar emitter, a ship position jump, an aircraft that
     went quiet mid-flight, a seismic event typed as an explosion, a regional internet outage), and no headline in OSAP's news pool
     names the place (or headlines name it, but none about an event like this). Every signal is a flag an existing OSAP layer
     already publishes; this only puts them side by side and checks the news.
   - What it is not: a finding. Farm burning, a wildfire, a weather or network fault, a feed gap, a place the press calls by
     another name, or reporting OSAP does not read can all explain a listing. OSAP does not rule on what happened.
   - The Today card reads the file once each time Today opens (about 5 KB). The map layer is off until switched on (localStorage
     "osap-quiet"). Nothing about the viewer is sent anywhere.
   - OWNER-ONLY (tools/locked.mjs, docs/LOCKED_FEATURES.md): this file and its data are sent to the owner's account only; for
     everyone else neither the Today card nor the layer exists. Never used in share pictures, reels or other public outputs.
   API: window.OSAP_QUIETQ { mount(el, cc, name) } (Today card); window.OSAP_QUIET { on(), set(bool), data(), load(), show(id) } */
(function () {
  "use strict";
  if (/[?&](watchscan|wopen)=/.test(location.search)) return;
  var W = window, D = document;
  var URL_ = W.OSAP_QUIET_URL || "locked/live-quiet/quiet.json", LSK = "osap-quiet", EVERY = 30 * 60e3, STALE = 8 * 36e5;
  var SHORT = { heat: "New heat", gps: "GPS jamming began", emitter: "New radar emitter", ship: "Ship position jump", plane: "Plane went quiet", blast: "Blast on seismometers", outage: "Internet outage" };
  var COV = { none: "No headline names this area", named: "Named in the news, but not about an event like this", reported: "Headlines name it with an event word: check if they are about this" };
  var COL = { none: "#c2410c", named: "#b45309", reported: "#64748b" };
  var st = { on: false }, DATA = null, ERR = "", busy = false, waiters = [], map = null, grp = null, timer = null, card = null, CC = "", NAME = "";
  try { var v = JSON.parse(localStorage.getItem(LSK) || "null"); if (v) st.on = v.on === true; } catch (e) {}
  function save() { try { localStorage.setItem(LSK, JSON.stringify(st)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function ms(t) { return Date.parse(String(t || "").replace(/(T\d\d:\d\d)Z?$/, "$1Z")); }
  function zt(t) { var m = ms(t); return !isFinite(m) ? "" : W.OSAP_TIME && W.OSAP_TIME.dualT ? W.OSAP_TIME.dualT(m, { date: true }) : new Date(m).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function ago(m) { var x = Math.max(0, Math.round((Date.now() - m) / 60e3)); return x < 60 ? x + " min ago" : x < 2880 ? Math.floor(x / 60) + " h ago" : Math.round(x / 1440) + " days ago"; }
  function grid(la, lo) { try { var g = W.OSAP_GEO && W.OSAP_GEO.mgrs(la, lo, 2); if (g) return g; } catch (e) {} return (+la).toFixed(2) + ", " + (+lo).toFixed(2); }
  function ccName(cc) { try { var c = [].concat(W.OSAP_COUNTRIES || [], W.ASAP_WORLD || []).find(function (x) { return x && x.id === cc; }); if (c && c.name) return c.name; } catch (e) {} return String(cc || "").toUpperCase(); }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  var CAVEAT = "A pointer to look, not a finding. Farm burning, a wildfire, a weather or network fault, a feed gap, a place the press calls by another name, or reporting OSAP does not read can all explain it. OSAP does not rule on what happened.";

  function load(force, cb) {
    if (cb) waiters.push(cb);
    if (busy) return; busy = true;
    fetch(URL_, { cache: force ? "no-store" : "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 404 ? "not published yet" : "HTTP " + r.status); return r.json();
    }).then(function (j) {
      if (!j || j.schema !== "osap-quiet/1" || !Array.isArray(j.items)) throw new Error("unexpected file");
      DATA = j; ERR = "";
    }).catch(function (e) { ERR = String((e && e.message) || e); }).then(function () {
      busy = false; var w = waiters; waiters = []; w.forEach(function (f) { try { f(); } catch (e) {} }); drawCard(); draw(); panel();
    });
  }
  function listed() { return DATA ? DATA.items.filter(function (i) { return i.cov !== "reported"; }) : []; }
  function where(i) {
    var n = (i.near || [])[0];
    return (i.sea ? "At sea" + (n ? ", nearest town " + n : "") : n ? "Near " + n : grid(i.la, i.lo)) + (i.cc && i.cc.length ? " · " + i.cc.map(ccName).join(" / ") : "");
  }
  function chips(i) { return i.kinds.map(function (k) { return '<span class="qtchip qk-' + esc(k) + '">' + esc(SHORT[k] || k) + "</span>"; }).join(""); }
  function covLine(i) {
    return i.cov === "none" ? "No headline names this area" : i.cov === "named" ? "Named in " + i.named + " headline" + (i.named === 1 ? "" : "s") + ", none about an event like this" : "Named in " + i.reported + " headline" + (i.reported === 1 ? "" : "s") + " with an event word";
  }

  /* ---------- Today card ---------- */
  var CSS = ".tdquiet .qthead{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}.tdquiet h2{margin:0}.tdquiet .qtsub{font-size:12px;color:var(--muted)}" +
    ".tdquiet ul.qtl{list-style:none;margin:8px 0 0;padding:0;display:grid;gap:8px}.tdquiet .qti{border:1px solid var(--line);border-left:4px solid #c2410c;border-radius:6px;padding:8px 10px;min-width:0}" +
    ".tdquiet .qti.cv-named{border-left-color:#b45309}.tdquiet .qtw{font-weight:600;overflow-wrap:anywhere}.tdquiet .qtm{font-size:12.5px;color:var(--muted);margin-top:2px}" +
    ".qtchip{display:inline-block;font-size:11.5px;line-height:1.4;padding:1px 7px;margin:4px 4px 0 0;border-radius:999px;border:1px solid var(--line,#cbd5e1);background:var(--surface,#fff);color:var(--ink,inherit);white-space:nowrap}" +
    ".tdquiet .qtb{margin-top:6px}.tdquiet .qtb button{font:inherit;font-size:13px;min-height:36px;padding:4px 12px;border:1px solid var(--line);border-radius:6px;background:var(--surface,#fff);color:var(--ink,inherit);cursor:pointer}" +
    ".tdquiet .qtfoot{font-size:11.5px;color:var(--muted);margin:8px 0 0}.tdquiet .qtnone{margin:8px 0 0;font-size:13px}" +
    ".qtpop .qtsig{margin:2px 0 6px;padding-left:18px;font-size:12px}.qtpop .qtsig li{margin:2px 0;overflow-wrap:anywhere}.qtpop .qtlook{font-size:11.5px;overflow-wrap:anywhere}" +
    ".qtpop .qtcov{font-weight:600}";
  function css() { if (D.getElementById("quiet-css")) return; var s = D.createElement("style"); s.id = "quiet-css"; s.textContent = CSS; D.head.appendChild(s); }
  function head() { return '<div class="qthead"><h2>Nobody\'s reporting this</h2><span class="qtsub">Two different instruments flagged a place, and no headline names it</span></div>'; }
  function drawCard() {
    if (!card) return;
    css();
    if (!DATA) {
      card.innerHTML = head() + '<p class="qtnone">' + (ERR ? "Could not load the list just now (" + esc(ERR) + ")." : "Checking the instruments against the news…") + "</p>";
      card.hidden = false; return;
    }
    var all = listed(), mine = all.filter(function (i) { return (i.cc || []).indexOf(CC) >= 0; }), rest = all.filter(function (i) { return (i.cc || []).indexOf(CC) < 0; });
    var show = mine.concat(rest).slice(0, 4), b = ms(DATA.built), old = Date.now() - b > STALE;
    var h = head();
    if (!show.length) h += '<p class="qtnone">No place right now where two different instruments flagged something and the news is silent. Checked ' + esc(Object.keys(DATA.signals || {}).reduce(function (a, k) { return a + (DATA.signals[k] || 0); }, 0)) + " signals against " + esc((DATA.headlines || 0).toLocaleString("en-US")) + " headlines.</p>";
    else h += '<ul class="qtl">' + show.map(function (i) {
      return '<li class="qti cv-' + esc(i.cov) + '"><div class="qtw">' + esc(where(i)) + '</div><div>' + chips(i) + '</div><div class="qtm">' + esc(covLine(i)) + " · " + esc(zt(i.first)) + (i.last !== i.first ? " to " + esc(zt(i.last)) : "") + "</div>" +
        '<div class="qtb"><button type="button" data-quiet="' + esc(i.id) + '">Show on map</button></div></li>';
    }).join("") + "</ul>" + (all.length > show.length ? '<p class="qtfoot">' + esc(all.length - show.length) + " more on the map layer (Map overlays, Infrastructure).</p>" : "");
    h += '<p class="qtfoot">' + (old ? '<b style="color:#c62828">Not rebuilt since</b> ' : "Rebuilt ") + esc(zt(DATA.built)) + " (" + esc(ago(b)) + "). " + esc(CAVEAT) + " Rules " + esc(DATA.rules) + ".</p>";
    card.innerHTML = h; card.hidden = false;
  }
  function mountCard(box, cc, name) {
    if (!box) return;
    card = box; CC = cc || ""; NAME = name || cc; card.classList.add("tdquiet");
    card.addEventListener("click", function (e) { var t = e.target.closest && e.target.closest("[data-quiet]"); if (t) showOnMap(t.getAttribute("data-quiet")); });
    drawCard(); load(false);
  }

  /* ---------- map layer ---------- */
  function pop(i) {
    var sig = (i.sig || []).map(function (s) {
      return "<li><b>" + esc(SHORT[s.k] || s.k) + "</b> · " + esc(zt(s.t)) + " · " + esc(s.w) + (safeUrl(s.url) ? ' · <a href="' + esc(safeUrl(s.url)) + '" target="_blank" rel="noopener noreferrer">record</a>' : "") + "</li>";
    }).join("");
    var links = (i.links || []).map(function (l) {
      return "<li>" + esc(zt(l.t)) + " · " + (safeUrl(l.u) ? '<a href="' + esc(safeUrl(l.u)) + '" target="_blank" rel="noopener noreferrer">' + esc(l.h) + "</a>" : esc(l.h)) + " · " + esc(l.o) + " (names " + esc(l.name) + ")</li>";
    }).join("");
    return '<div class="pop qtpop"><b>Nobody\'s reporting this?</b><p class="obs" style="margin:4px 0">' + esc(where(i)) + " · grid <b>" + esc(grid(i.la, i.lo)) + "</b></p>" +
      "<div>" + chips(i) + "</div>" +
      '<p class="obs" style="margin:6px 0 2px">' + esc(i.n) + " signal" + (i.n === 1 ? "" : "s") + " from " + esc(i.kinds.length) + " kinds of instrument, " + esc(zt(i.first)) + (i.last !== i.first ? " to " + esc(zt(i.last)) : "") +
      (i.kc ? " (" + i.kinds.map(function (k) { return esc(i.kc[k]) + " " + esc((SHORT[k] || k).toLowerCase()); }).join(", ") + "; the newest of each below)" : "") + ":</p><ul class=\"qtsig\">" + sig + "</ul>" +
      '<p class="obs qtcov" style="margin:6px 0 2px;color:' + (COL[i.cov] || "inherit") + '">' + esc(COV[i.cov] || "") + "</p>" +
      (links ? '<ul class="qtsig">' + links + "</ul>" : "") +
      '<p class="obs qtlook" style="margin:4px 0">Names looked for in ' + esc((DATA.headlines || 0).toLocaleString("en-US")) + " headlines from " + esc(DATA.window_h) + " h before the first signal: " + esc((i.looked || []).join(", ") || "none within reach") +
      (i.spellings ? ", and " + esc(i.spellings) + " other spellings of them (GeoNames)" : "") + ". A headline that names only the country does not count.</p>" +
      '<p class="obs" style="margin:4px 0;font-size:11px">' + esc(CAVEAT) + " Rules " + esc(DATA.rules) + ". " + esc(DATA.credit || "") + "</p></div>";
  }
  function draw() {
    if (!grp) return;
    grp.clearLayers();
    if (!st.on || !DATA) return;
    DATA.items.forEach(function (i) {
      if (!isFinite(i.la) || !isFinite(i.lo)) return;
      var col = COL[i.cov] || "#64748b";
      /* told by shape as well as colour: nothing named = large filled, named = ring, reported = small grey */
      var m = L.circleMarker([i.la, i.lo], i.cov === "none" ? { pane: "quietpane", radius: 10, color: "#1f2937", weight: 2, fillColor: col, fillOpacity: 0.95 } :
        i.cov === "named" ? { pane: "quietpane", radius: 9, color: col, weight: 4, fillColor: "#fff", fillOpacity: 0.85 } : { pane: "quietpane", radius: 6, color: "#fff", weight: 1.5, fillColor: col, fillOpacity: 0.8 });
      m.quiet = i.id;
      m.bindPopup(function () { return pop(i); }, { maxWidth: 400 });
      m.bindTooltip(esc(i.kinds.map(function (k) { return SHORT[k] || k; }).join(" + ")) + " · " + esc(covLine(i)), { direction: "top" });
      grp.addLayer(m);
    });
  }
  function status() {
    if (!st.on) return "Off. Switch on to load.";
    if (ERR && !DATA) return "Could not load the file (" + esc(ERR) + ").";
    if (!DATA) return "Loading…";
    var b = ms(DATA.built), sig = DATA.signals || {};
    return (Date.now() - b > STALE ? '<b style="color:#c62828">Stale: not rebuilt since.</b> ' : "") + "Rebuilt " + esc(zt(DATA.built)) + " (" + esc(ago(b)) + ") from " +
      Object.keys(sig).map(function (k) { return esc(sig[k]) + " " + esc((SHORT[k] || k).toLowerCase()); }).join(", ") + ". <b>" + esc(DATA.unreported) + "</b> place" + (DATA.unreported === 1 ? "" : "s") + " with no headline about it" +
      (DATA.items.length > DATA.unreported ? ", " + esc(DATA.items.length - DATA.unreported) + " reported (grey)" : "") + "." + (ERR ? " Last update failed (" + esc(ERR) + "); showing the previous one." : "");
  }
  function panel() {
    var s = D.getElementById("quiet-st"); if (s) s.innerHTML = status();
    if (W.OSAP_LEGEND) W.OSAP_LEGEND.set("quiet", st.on ? "<h3>Nobody's reporting this</h3>" +
      '<p class="mlkey" style="margin:2px 0"><span style="background:' + COL.none + ';border:2px solid #1f2937;border-radius:50%;box-sizing:border-box"></span>' + esc(COV.none) + "</p>" +
      '<p class="mlkey" style="margin:2px 0"><span style="background:#fff;border:3px solid ' + COL.named + ';border-radius:50%;box-sizing:border-box"></span>' + esc(COV.named) + "</p>" +
      '<p class="mlkey" style="margin:2px 0"><span style="background:' + COL.reported + ';border-radius:50%"></span>Reported (kept for checking)</p>' : "");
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
  function setOn(b) { st.on = !!b; save(); var c = D.querySelector('#ml-quiet [data-quieton]'); if (c) c.checked = st.on; run(); }
  function showOnMap(id) {
    if (W.OSAP_TODAY && W.OSAP_TODAY.isOpen && W.OSAP_TODAY.isOpen() && W.OSAP_TODAY.hide) W.OSAP_TODAY.hide();
    setOn(true);
    function go() {
      var i = DATA && DATA.items.find(function (x) { return x.id === id; }); if (!i || !map) return;
      map.setView([i.la, i.lo], Math.max(map.getZoom ? map.getZoom() : 0, 8));
      setTimeout(function () { grp && grp.eachLayer(function (m) { if (m.quiet === id && m.openPopup) m.openPopup(); }); }, 400);
    }
    if (DATA) go(); else load(false, go);
  }
  function mount() {
    var home = D.getElementById("ml-infra") || D.getElementById("ml-extra");
    if (!home) return false;
    if (D.getElementById("ml-quiet")) return true;
    var d = D.createElement("div"); d.id = "ml-quiet";
    d.style.cssText = "border-top:1px solid var(--line,#ddd);margin-top:6px;padding-top:4px";
    d.innerHTML = '<label class="mlrow"><input type="checkbox" data-quieton="1"' + (st.on ? " checked" : "") + '><span><b>Nobody\'s reporting this</b><i>Places where two different kinds of OSAP instrument (heat, GPS jamming, radar emitters, ship spoofing, planes going quiet, blasts, internet outages) flagged something in the same two days, and no headline names the place. Rebuilt every 3 hours</i></span></label>' +
      '<p class="mlkey" id="quiet-st"></p><p class="mlkey">' + esc(CAVEAT) + "</p>";
    home.hidden = false; home.appendChild(d);
    d.addEventListener("change", function (e) { var t = e.target; if (t.dataset && t.dataset.quieton) setOn(t.checked); });
    panel();
    return true;
  }
  function start(n) {
    map = W.__asapMap;
    if (!map || !W.L || !mount()) { if (n < 160) setTimeout(function () { start(n + 1); }, 250); return; }
    css();
    if (!map.getPane("quietpane")) { map.createPane("quietpane"); map.getPane("quietpane").style.zIndex = 656; }
    grp = L.layerGroup();
    D.addEventListener("visibilitychange", function () { if (!D.hidden && st.on) load(false); });
    if (st.on) run(); else panel();
  }
  W.OSAP_QUIETQ = { mount: mountCard };
  W.OSAP_QUIET = { on: function () { return st.on; }, set: setOn, data: function () { return DATA; }, load: function () { load(true); }, show: showOnMap, layer: function () { return grp; } };
  start(0);
})();
