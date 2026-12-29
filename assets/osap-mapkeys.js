/* AXIOM OSAP: the same spot in another map service, map keys, and a look at the previous map with the space bar (asked for by George,
   a daily geolocator, 29 Dec 2026; owner the same day: "Let's add all his suggestions").
   - Open this spot in: Google Maps, Street View and Earth, Yandex Maps and Panoramas, Bing, 2GIS, OpenStreetMap, Mapillary and
     Panoramax, at the same place and, where the service allows it, the same zoom. Right-click or long-press the map > Open in,
     or toolbar > Base map > Google, Yandex, Bing and more (the map center). Plain links in the services' own published address
     formats: no key, no account, and nothing of theirs is shown inside OSAP. Google's terms bar its maps "with or near a
     non-Google Map", and Yandex's free terms bar paid or closed projects (both read 29 Dec 2026), so they are opened, not embedded.
     The service is sent the spot, so each opens only on a press; the Russian ones stop first on the "Leaving OSAP" card.
   - Number keys 1 to 9 each switch to a base map or open an outside map at the map center; every key can be changed. A key that
     opens an outside map asks for a second press the first time, since it sends the spot to that site.
   - Hold the space bar: the previous base map at the very same view, back to the current one on release (index.html peekShow).
   - H hides every panel round the map, and brings them back. O lists the outside maps. ? opens the list of keys.
   Keys only work while the map is what is on screen, never while typing, with Ctrl, Alt or Cmd held, or in 3D, and one
   switch turns them all off (single-key shortcuts must be possible to turn off, WCAG 2.1.4). Kept on this device ("osap-mapkeys").
   window.OSAP_MAPKEYS {open, close, openIn(id, lat, lon, zoom), items, get}; module.exports = core (tests/mapkeys.test.mjs,
   tests/mapkeys_smoke.mjs). */
(function (root) {
  "use strict";
  function n6(v) { return String(+(+v).toFixed(6)); }
  function lonW(v) { return ((+v + 180) % 360 + 360) % 360 - 180; }
  function zm(z, lo, hi) { return Math.max(lo, Math.min(hi, Math.round(z))); }
  /* eye height in metres that shows about what a 900 px tall map shows at zoom z */
  function eye(lat, z) { return Math.round(156543.034 * Math.cos(lat * Math.PI / 180) / Math.pow(2, z) * 900 / (2 * Math.tan(17.5 * Math.PI / 180))); }
  /* [id, name, address for (lat, lon, zoom)] ; the formats were opened in a browser or read in the service's own help on 29 Dec 2026 */
  var OUT = [
    ["gmap", "Google Maps satellite", function (a, o, z) { return "https://www.google.com/maps/@?api=1&map_action=map&center=" + a + "%2C" + o + "&zoom=" + zm(z, 1, 21) + "&basemap=satellite"; }],
    ["gsv", "Google Street View", function (a, o) { return "https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=" + a + "%2C" + o; }],
    ["gearth", "Google Earth", function (a, o, z) { return "https://earth.google.com/web/@" + a + "," + o + ",0a," + eye(+a, z) + "d,35y,0h,0t,0r"; }],
    ["yandex", "Yandex Maps satellite", function (a, o, z) { return "https://yandex.com/maps/?ll=" + o + "%2C" + a + "&z=" + zm(z, 2, 19) + "&l=sat"; }],
    ["ypano", "Yandex Panoramas", function (a, o) { return "https://yandex.com/maps/?ll=" + o + "%2C" + a + "&z=17&panorama%5Bpoint%5D=" + o + "%2C" + a; }],
    ["bing", "Bing Maps aerial", function (a, o, z) { return "https://www.bing.com/maps?cp=" + a + "~" + o + "&lvl=" + zm(z, 1, 20) + "&style=a"; }],
    ["dgis", "2GIS", function (a, o, z) { return "https://2gis.com/?m=" + o + "%2C" + a + "%2F" + zm(z, 2, 18); }],
    ["osm", "OpenStreetMap", function (a, o, z) { return "https://www.openstreetmap.org/?mlat=" + a + "&mlon=" + o + "#map=" + zm(z, 1, 19) + "/" + a + "/" + o; }],
    ["mapillary", "Mapillary street pictures", function (a, o, z) { return "https://www.mapillary.com/app/?lat=" + a + "&lng=" + o + "&z=" + zm(z, 2, 20); }],
    ["panoramax", "Panoramax street pictures", function (a, o, z) { return "https://api.panoramax.xyz/#focus=map&map=" + zm(z, 2, 19) + "/" + a + "/" + o; }]
  ];
  function link(id, lat, lon, z) {
    var it = OUT.filter(function (x) { return x[0] === id; })[0];
    if (!it || !isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90) return "";
    return it[2](n6(lat), n6(lonW(lon)), isFinite(z) ? +z : 15);
  }
  /* what each number does until the reader changes it: "b:" a base map of OSAP's, "o:" an outside map */
  var DEF = { 1: "b:sat", 2: "b:hybrid", 3: "b:streets", 4: "b:topo", 5: "b:grey", 6: "o:gmap", 7: "o:yandex", 8: "o:bing", 9: "o:gsv" };
  function clean(s) {
    s = s && typeof s === "object" ? s : {};
    var k = {}, i, v; for (i = 1; i <= 9; i++) { v = s.k && s.k[i]; k[i] = typeof v === "string" && /^(b:[\w:\/-]{1,60}|o:[a-z]{2,12}|)$/.test(v) ? v : DEF[i]; }
    return { on: s.on !== false, k: k, seen: s.seen && typeof s.seen === "object" ? s.seen : {} };
  }
  var CORE = { OUT: OUT, link: link, DEF: DEF, clean: clean };
  if (typeof module !== "undefined" && module.exports) module.exports = CORE;
  var W = root, D = W.document;
  if (!D || !D.addEventListener) return;
  var map = W.__asapMap; if (!map || /[?&]watchscan=1/.test(location.search)) return;
  var html = D.documentElement, mapEl = map.getContainer(), KEY = "osap-mapkeys";
  var S; try { S = clean(JSON.parse(localStorage.getItem(KEY))); } catch (e) { S = clean(null); }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* private window: kept for this visit */ } }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function toast(t) { if (W.OSAP_ATAK && W.OSAP_ATAK.toast) W.OSAP_ATAK.toast(t); }
  function BM() { return W.OSAP_BASEMAP; }
  function bases() { return BM() ? BM().list() : []; }
  function baseName(id) { var b = bases().filter(function (x) { return x.id === id; })[0]; return b ? (b.group ? "Esri: " : "") + b.name : ""; }
  function outName(id) { var o = OUT.filter(function (x) { return x[0] === id; })[0]; return o ? o[1] : ""; }

  function openIn(id, lat, lon, z) {
    var c = map.getCenter(); if (lat == null) { lat = c.lat; lon = c.lng; }
    var u = link(id, lat, lon, z == null ? map.getZoom() : z); if (!u) return;
    /* assets/osap-leave.js covers window.open: a Russian service stops on its card first */
    W.open(u, "_blank", "noopener,noreferrer");
  }

  /* ---------- keys ---------- */
  function shown(e) { return !!(e && !e.hidden && e.getClientRects().length); }
  /* the map is what the reader is looking at: its middle is not under Today, a dialog or a full-page panel */
  function mapInView() {
    if (html.classList.contains("o3d-on")) return false;
    var r = mapEl.getBoundingClientRect(); if (r.width < 80 || r.height < 80) return false;
    if (Array.prototype.some.call(D.querySelectorAll('[aria-modal="true"]'), shown)) return false;
    /* three places across the middle, since a small card may sit on one of them */
    return [0.5, 0.3, 0.7].some(function (f) { var e = D.elementFromPoint(r.left + r.width * f, r.top + r.height / 2); return !!e && mapEl.contains(e) && !e.closest("#atk-om"); });
  }
  function typing(t) { return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|IFRAME)$/.test(t.tagName)); }
  /* the button last pressed with a mouse or finger; :focus-visible cannot tell, since Chrome turns it on with the key itself */
  var clicked = null;
  D.addEventListener("pointerdown", function (e) { clicked = e.target.closest ? e.target.closest("button,a[href],summary,label,[tabindex],[role=button],[role=slider],audio,video") : null; }, true);
  D.addEventListener("keydown", function (e) { if (e.key === "Tab") clicked = null; }, true);
  /* a button, link or switch the keyboard is on keeps its own keys. One that only has the focus because it was just clicked does not */
  function taken(t) {
    if (!t || t === D.body || t === html || t === mapEl || !t.closest) return false;
    if (typing(t)) return true;
    var c = t.closest("button,a[href],summary,label,[tabindex],[role=button],[role=slider],audio,video"); if (!c || c === mapEl) return false;
    if (c !== clicked || c.hasAttribute("data-hold")) return true;
    c.blur(); return false;
  }
  var peeking = false, tag = null;
  function label(t) {
    if (!tag) { tag = D.createElement("div"); tag.id = "mk-peek"; tag.className = "leaflet-control"; tag.setAttribute("role", "status"); mapEl.appendChild(tag); }
    tag.textContent = t || ""; tag.hidden = !t;
  }
  function peekEnd() { if (!peeking) return; peeking = false; if (BM()) BM().peek(false); label(""); }
  var ask = 0, askId = "";
  function number(n) {
    var v = S.k[n], id = v.slice(2);
    if (!v) { toast("Key " + n + " is not set. Press ? to choose a map for it."); return; }
    if (v.charAt(0) === "b") {
      var nm = baseName(id); if (!nm) { toast("That map is not available here. Press ? to choose another for key " + n + "."); return; }
      if (BM().get() !== id) BM().set(id);
      toast(nm); return;
    }
    if (!S.seen[id] && !(askId === id && Date.now() - ask < 6000)) {
      askId = id; ask = Date.now(); toast("Press " + n + " again to open " + outName(id) + " at the map center. That site will see the spot you are looking at."); return;
    }
    if (!S.seen[id]) { S.seen[id] = 1; save(); }
    openIn(id); toast(outName(id) + " at the map center, in a new tab.");
  }
  D.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && box && !box.hidden) { close(); e.stopPropagation(); return; }
    if (!S.on || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
    if (e.key === " " && peeking) { e.preventDefault(); return; }
    var num = /^[1-9]$/.test(e.key), k = e.key.length === 1 ? e.key.toLowerCase() : "";
    if (!num && k !== " " && k !== "h" && k !== "o" && k !== "?") return;
    if (e.repeat || e.defaultPrevented || typing(e.target) || !mapInView() || taken(e.target)) return;
    /* the Comms and Preview panels have keys of their own while they are open (Preview: the space bar plays) */
    if (k === " " && W.OSAP_PREVIEW && W.OSAP_PREVIEW.isOpen && W.OSAP_PREVIEW.isOpen()) return;
    if (k === " ") {
      var b = BM(); if (!b || !b.peek) return;
      e.preventDefault(); peeking = true; b.peek(true); label(baseName(b.shown()) + " · let go of the space bar to go back");
      return;
    }
    e.preventDefault();
    if (num) number(+e.key);
    else if (k === "h") { var f = D.getElementById("fs-btn"); if (f) { f.click(); toast(html.classList.contains("mapfull") ? "Panels hidden. Press H to bring them back." : "Panels back."); } }
    else if (k === "o") { if (W.OSAP_ATAK && W.OSAP_ATAK.openIn) W.OSAP_ATAK.openIn(); }
    else if (k === "?") { if (box && !box.hidden) close(); else open(); }
  }, true);
  D.addEventListener("keyup", function (e) { if (e.key === " " && peeking) { e.preventDefault(); peekEnd(); } }, true);
  W.addEventListener("blur", peekEnd);
  D.addEventListener("visibilitychange", function () { if (D.hidden) peekEnd(); });

  /* ---------- the card: what each key does, and changing it ---------- */
  var box = null, back = null;
  function opts(v) {
    var o = function (val, nm) { return '<option value="' + esc(val) + '"' + (val === v ? " selected" : "") + ">" + esc(nm) + "</option>"; }, L = bases();
    var known = L.some(function (x) { return "b:" + x.id === v; }) || OUT.some(function (x) { return "o:" + x[0] === v; });
    return o("", known || !v ? "Nothing" : "Not available here") +
      '<optgroup label="Maps in OSAP">' + L.filter(function (x) { return !x.group; }).map(function (x) { return o("b:" + x.id, x.name); }).join("") + "</optgroup>" +
      '<optgroup label="Opens in a new tab at the same spot">' + OUT.map(function (x) { return o("o:" + x[0], x[1]); }).join("") + "</optgroup>" +
      (L.some(function (x) { return x.group; }) ? '<optgroup label="Esri maps">' + L.filter(function (x) { return x.group; }).map(function (x) { return o("b:" + x.id, x.name); }).join("") + "</optgroup>" : "");
  }
  function paint() {
    var rows = ""; for (var i = 1; i <= 9; i++) rows += '<label class="mk-r"><kbd>' + i + '</kbd><select data-mk="' + i + '" aria-label="Map for key ' + i + '">' + opts(S.k[i]) + "</select></label>";
    box.innerHTML = '<div class="mk-h"><h2 id="mk-t">Map keys</h2><button type="button" class="mk-x" data-mka="x" aria-label="Close">✕</button></div>' +
      '<label class="mk-on"><input type="checkbox" data-mka="on"' + (S.on ? " checked" : "") + "> Use these keys on the map</label>" +
      '<fieldset' + (S.on ? "" : " disabled") + '><div class="mk-g">' + rows + "</div></fieldset>" +
      '<ul class="mk-f"><li><kbd>Space</kbd> Hold to see the previous map, let go to come back</li><li><kbd>H</kbd> Hide or show every panel round the map</li>' +
      "<li><kbd>O</kbd> Open the map center in another map service</li><li><kbd>?</kbd> This list</li><li><kbd>/</kbd> Search</li></ul>" +
      '<p class="mk-n">The view, your markers, drawings and layers stay as they are when the map changes. An outside map opens in a new tab, and that site sees the spot. Kept on this device.</p>' +
      '<button type="button" class="mk-b" data-mka="reset">Reset the keys</button>';
  }
  function build() {
    if (box) return;
    var st = D.createElement("style");
    st.textContent = "#mapkeys{position:fixed;z-index:1700;left:50%;top:50%;transform:translate(-50%,-50%);width:min(440px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow:auto;box-sizing:border-box;background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:10px;padding:12px 16px 14px;box-shadow:0 10px 34px rgba(0,0,0,.35);font-size:14px;line-height:1.4}" +
      "#mapkeys[hidden]{display:none}#mapkeys .mk-h{display:flex;align-items:center;justify-content:space-between}#mapkeys h2{font-size:17px;margin:0}" +
      "#mapkeys .mk-x{font:inherit;font-size:16px;width:44px;height:44px;margin:-6px -10px -6px 0;border:0;background:none;color:var(--ink);cursor:pointer}" +
      "#mapkeys .mk-on{display:flex;gap:8px;align-items:center;margin:4px 0 8px;cursor:pointer}#mapkeys fieldset{border:0;margin:0;padding:0}#mapkeys fieldset:disabled{opacity:.5}" +
      "#mapkeys .mk-g{display:grid;gap:5px}#mapkeys .mk-r{display:flex;align-items:center;gap:10px}#mapkeys select{flex:1;min-width:0;font:inherit;padding:5px 6px;border:1px solid var(--line);border-radius:5px;background:var(--surface);color:var(--ink)}" +
      "#mapkeys .mk-f kbd{margin-right:6px}#mapkeys kbd{display:inline-block;min-width:22px;box-sizing:border-box;text-align:center;padding:1px 6px;border:1px solid var(--line);border-bottom-width:2px;border-radius:4px;font:600 12.5px/1.5 'IBM Plex Mono',monospace}" +
      "#mapkeys .mk-f{list-style:none;margin:12px 0 0;padding:10px 0 0;border-top:1px solid var(--line);display:grid;gap:5px}#mapkeys .mk-n{color:var(--muted);font-size:12.5px;margin:10px 0}" +
      "#mapkeys .mk-b{font:inherit;padding:6px 12px;border:1px solid var(--line);border-radius:5px;background:none;color:var(--ink);cursor:pointer}";
    D.head.appendChild(st);
    box = D.createElement("div"); box.id = "mapkeys"; box.hidden = true; box.tabIndex = -1; box.setAttribute("role", "dialog"); box.setAttribute("aria-labelledby", "mk-t");
    D.body.appendChild(box);
    box.addEventListener("click", function (e) {
      var a = e.target.closest("[data-mka]"), k = a && a.getAttribute("data-mka");
      if (k === "x") close(); else if (k === "reset") { S = clean({ on: S.on, seen: S.seen }); save(); paint(); toast("The keys are back to how they started."); }
    });
    box.addEventListener("change", function (e) {
      var t = e.target, n = t.getAttribute("data-mk");
      if (n) { S.k[n] = t.value; save(); } else if (t.getAttribute("data-mka") === "on") { S.on = t.checked; save(); box.querySelector("fieldset").disabled = !S.on; }
    });
    D.addEventListener("pointerdown", function (e) { if (!box.hidden && !box.contains(e.target)) close(); }, true);
  }
  function open() { build(); back = D.activeElement; paint(); box.hidden = false; box.focus({ preventScroll: true }); }
  function close() { if (!box || box.hidden) return; box.hidden = true; if (back && back.focus && back !== D.body && D.contains(back)) try { back.focus({ preventScroll: true }); } catch (e) { /* gone */ } }

  var css = D.createElement("style");
  css.textContent = "#mk-peek{position:absolute;z-index:1002;left:50%;top:10px;transform:translateX(-50%);margin:0!important;max-width:calc(100% - 140px);padding:6px 12px;border-radius:6px;background:rgba(20,24,28,.92);color:#fff;font:600 13px/1.35 'IBM Plex Sans',system-ui,sans-serif;pointer-events:none}#mk-peek[hidden]{display:none}";
  D.head.appendChild(css);
  W.OSAP_MAPKEYS = { open: open, close: close, openIn: openIn, items: OUT.map(function (x) { return [x[0], x[1]]; }), get: function () { return clean(S); }, link: link };
})(typeof window !== "undefined" ? window : this);
