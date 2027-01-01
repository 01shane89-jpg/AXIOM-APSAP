/* AXIOM OSAP: On the map, a button over the Legend that says what is showing and turns it off (owner 1 Jan 2027, a picture of
   Population density and ship icons over Taiwan: "these map objects turned on by themselves and i cant see a way to turn them off").
   OSAP remembers the layers and, for each country, the data sets that were on, and puts them back when it opens; layers can also
   come from another device (assets/osap-layersync.js) or a ticked folder. Nothing on the map said so, and the switches sit in
   two panels (Overlays and Data sets). This names them on the map itself, says why each is on, and has one switch for each.
   - A projection only: it lists the switches the page already has (OSAP_PLACES.layers, OSAP_DATASETS, OSAP_DS_EXTRA) and turns one
     off with that switch, so its own module does the work. It never turns anything on, and it stores nothing.
   - Settings of a layer that are on by default while the layer itself is off (ship trails, the heat map when zoomed out) are not
     listed (x.opt), nor are the base map, the analyst's own marks or what a conflict tab draws.
   - An owner-only layer has a switch only on a page the server sent it to (netlify/edge-functions/osap-locked.js), so only that
     account can see it here; its row carries data-osap-locked, which keeps it out of QA pictures.
   window.OSAP_ONMAP = { list(), open(bool), off(key), paint() } */
(function () {
  "use strict";
  var W = window, D = document, L = W.L, map = W.__asapMap;
  if (!L || !map || W.OSAP_ONMAP || /[?&](watchscan|wopen)=/.test(location.search)) return;
  var box = null, btn = null, body = null, shown = false, sig = "", t = 0, why = {}, settled = false, touched = {};
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function extras() { return (W.OSAP_DS_EXTRA || []).filter(function (x) { return x && x.id && typeof x.on === "function" && typeof x.set === "function"; }); }
  function list() {
    var P = W.OSAP_PLACES, S = W.OSAP_DATASETS, out = [];
    try { if (P && P.layers) P.layers().forEach(function (x) { if (x.on && !x.opt) out.push({ key: x.key, name: x.name, kind: "Map layer", locked: x.locked }); }); } catch (e) { /* still loading */ }
    try { if (S && S.list) S.list().forEach(function (x) { if (x.on) out.push({ key: "ds:" + x.id, name: x.name, kind: "Data set" }); }); } catch (e) { /* still loading */ }
    extras().forEach(function (x) { if (x.on()) out.push({ key: "dx:" + x.id, name: x.name, kind: "Data set" }); });
    return out;
  }
  /* why a row is on, when it was not switched on by hand during this visit */
  function folderOf(key) {
    var P = W.OSAP_PLACES, s = null; try { s = JSON.parse(localStorage.getItem(P.KEY) || "null"); } catch (e) { /* none */ }
    var f = s && s.lit && s.lit[key] && s.lit[key][0]; return f && P.folderName ? P.folderName(f) : "";
  }
  function reason(x) { var f = x.kind === "Map layer" ? folderOf(x.key) : ""; return f ? "from your folder " + f : why[x.key] || ""; }
  function off(key) {
    var id = key.slice(3);
    if (key.slice(0, 3) === "ds:") W.OSAP_DATASETS.set(id, false);
    else if (key.slice(0, 3) === "dx:") extras().forEach(function (x) { if (x.id === id) x.set(false); });
    else W.OSAP_PLACES.setLayer(key, false);
    soon();
  }
  function open(v) { shown = !!v; sig = ""; paint(); }
  function paint() {
    t = 0; if (!box) return;
    var all = list(), on = {};
    all.forEach(function (x) { on[x.key] = 1; if (!settled && !touched[x.key] && !why[x.key]) why[x.key] = "still on from your last visit"; });
    Object.keys(why).forEach(function (k) { if (!on[k]) delete why[k]; });
    if (!all.length) shown = false;
    var rows = all.map(function (x) { return [x, reason(x)]; }), s = JSON.stringify([shown, rows]);
    if (s === sig) return; sig = s;
    box.hidden = !all.length; if (!all.length) { btn.innerHTML = body.innerHTML = ""; return; }
    /* the button names a layer everyone can have: an owner-only one is only counted */
    var first = all.filter(function (x) { return !x.locked; })[0], more = all.length - (first ? 1 : 0);
    btn.innerHTML = '<span class="omn">On the map: ' + (first ? esc(first.name) : all.length) + "</span>" + (first && more ? "<b>+" + more + "</b>" : "");
    btn.setAttribute("aria-expanded", String(shown)); box.classList.toggle("shut", !shown); body.hidden = !shown;
    if (!shown) { body.innerHTML = ""; return; }
    var a = D.activeElement, at = a && body.contains(a) ? Array.prototype.indexOf.call(body.querySelectorAll("button"), a) : -1, top = body.scrollTop;
    body.innerHTML = '<ul>' + rows.map(function (r) {
      var x = r[0];
      return "<li" + (x.locked ? " data-osap-locked" : "") + "><span><b>" + esc(x.name) + "</b><i>" + x.kind + (r[1] ? ", " + esc(r[1]) : "") + '</i></span><button type="button" data-omoff="' + esc(x.key) + '" aria-label="Turn off ' + esc(x.name) + '">Turn off</button></li>';
    }).join("") + "</ul>" + (all.length > 1 ? '<button type="button" class="omall" data-omall>Turn all ' + all.length + " off</button>" : "");
    body.scrollTop = top;
    if (at >= 0) { var l = body.querySelectorAll("button"); (l[Math.min(at, l.length - 1)] || btn).focus({ preventScroll: true }); }
  }
  function soon() { if (!t) t = setTimeout(paint, 150); }
  /* one at a time, at the pace Turn off all layers uses (assets/osap-mlfold.js), so the map stays usable while each clears */
  var busy = false;
  function allOff() {
    if (busy) return; busy = true;
    var ks = list().map(function (x) { return x.key; });
    (function next() { var k = ks.shift(); if (!k) { busy = false; paint(); return; } if (list().some(function (x) { return x.key === k; })) off(k); setTimeout(next, 160); })();
  }

  var css = D.createElement("style");
  css.textContent =
    ".omctl{background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:6px;box-shadow:0 1px 4px rgba(0,0,0,.25);width:max-content;max-width:min(300px,calc(100vw - 90px));font:inherit}.omctl[hidden]{display:none}" +
    ".omctl .ombtn{display:flex;align-items:center;gap:6px;width:100%;font:inherit;font-size:12px;font-weight:600;color:var(--ink);background:none;border:0;padding:7px 10px;min-height:32px;cursor:pointer;text-align:left}" +
    ".omctl .omn{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.omctl .ombtn b{flex:none;color:var(--accent)}" +
    ".omctl .ombtn::after{content:'\\25BE';margin-left:auto;padding-left:4px}.omctl.shut .ombtn::after{content:'\\25B4'}" +
    ".omctl .ombody{max-height:min(38vh,300px);overflow-y:auto;padding:2px 10px 8px;border-top:1px solid var(--line)}.omctl .ombody[hidden]{display:none}" +
    ".omctl ul{list-style:none;margin:0;padding:0}.omctl li{display:flex;align-items:center;gap:10px;padding:6px 0;border-bottom:1px solid var(--line)}.omctl li:last-child{border-bottom:0}" +
    ".omctl li span{flex:1;min-width:0;font-size:12.5px;line-height:1.35}.omctl li b{display:block;font-weight:600}.omctl li i{font-style:normal;font-size:11.5px;color:var(--muted)}" +
    ".omctl .ombody button{flex:none;font:inherit;font-size:12px;font-weight:600;min-height:30px;padding:3px 10px;border:1px solid var(--line);border-radius:5px;background:var(--surface);color:var(--accent);cursor:pointer}.omctl .omall{width:100%;margin-top:4px}" +
    "html.phone .omctl{max-width:calc(100vw - 80px)}html.phone .omctl .ombody{max-height:32vh}html.phone .omctl .ombody button{min-height:40px}@media print{.omctl{display:none}}";
  D.head.appendChild(css);
  var Ctl = L.Control.extend({ options: { position: "bottomleft" }, onAdd: function () {
    box = L.DomUtil.create("div", "leaflet-control omctl shut"); box.hidden = true;
    box.innerHTML = '<button type="button" class="ombtn" aria-expanded="false" aria-controls="om-body" title="What is showing on the map, with a switch to turn each off"></button><div class="ombody" id="om-body" hidden></div>';
    btn = box.firstChild; body = box.lastChild;
    L.DomEvent.disableClickPropagation(box); L.DomEvent.disableScrollPropagation(box);
    box.addEventListener("click", function (e) {
      if (e.target.closest(".ombtn")) { open(!shown); return; }
      var b = e.target.closest("[data-omoff]"); if (b) { off(b.getAttribute("data-omoff")); return; }
      if (e.target.closest("[data-omall]")) allOff();
    });
    box.addEventListener("keydown", function (e) { if (e.key === "Escape" && shown) { e.stopPropagation(); open(false); btn.focus({ preventScroll: true }); } });
    return box; } });
  new Ctl().addTo(map);
  /* a switch pressed by hand needs no reason; one that assets/osap-layersync.js presses says so first */
  D.addEventListener("osap:lysync", function (e) { var k = "ly:" + String(e.detail || "").replace(":", "-"); why[k] = "turned on from your other device"; soon(); });
  D.addEventListener("click", function (e) {
    if (!e.isTrusted || settled) return;
    var i = e.target.closest && e.target.closest("label"); i = i ? i.querySelector("input[type=checkbox]") : e.target; if (!i || i.type !== "checkbox") return;
    var before = {}; list().forEach(function (x) { before[x.key] = 1; });
    setTimeout(function () { list().forEach(function (x) { if (!before[x.key]) { touched[x.key] = 1; delete why[x.key]; } }); soon(); }, 0);
  }, true);
  D.addEventListener("change", soon);
  ["osap:floodx", "osap:places", "osap:view"].forEach(function (k) { D.addEventListener(k, soon); });
  if (W.OSAP_DATASETS && W.OSAP_DATASETS.onChange) W.OSAP_DATASETS.onChange(soon);
  /* some parts of the page add their switches late, and a few modules set a switch without saying so */
  setInterval(function () { if (D.visibilityState !== "hidden") soon(); }, 4000);
  W.addEventListener("load", function () { setTimeout(function () { paint(); settled = true; }, 8000); });
  soon();
  W.OSAP_ONMAP = { list: list, open: open, off: off, paint: paint };
})();
