/* AXIOM OSAP: the map layers you have on, kept the same on your own devices (a QA note, 30 Dec 2026: "The layers I have on my
   computer are not shared on my phone. They should follow my login"). It only keeps the list; Sync my devices (assets/osap-sync.js)
   carries it, sealed like the rest of what that syncs, and only while sync is on. With sync off nothing leaves the device.
   - What is kept: for each switch in LAYERS below, on (1) or off (0), once the person has used it. localStorage "osap-layers":
     { s: {id: 1|0}, todo: {id: 1}, f: 1 once the layers already on were noted }. The first time it runs it notes the layers already on. A layer another part of OSAP turns on
     by itself is not a choice and is not noted.
   - LAYERS is a fixed list of public layers. A switch that is not in it is never read, sent or switched, and a name that comes in
     from outside and is not in it is dropped. Owner-only and named-access layers are NOT in it and must never be added
     (tests/layersync.test.mjs checks): their names stay off the relays, and sync can never turn one on. A switch the account's plan
     does not include is left alone too.
   - Coming in: a change from another device waits in "todo" and is put on the switch itself, one at a time, so each layer loads
     through its own code. A switch that is not on this page (another country's) stays waiting until it is.
   - Not kept: the base map, grid, labels and other display settings, trails and ship types, data sets.
   window.OSAP_LAYERSYNC {LAYERS, ok, state, take, sig}. */
(function (G, factory) {
  var api = factory(G);
  if (typeof module === "object" && module.exports) module.exports = api;
  else if (G.document) { G.OSAP_LAYERSYNC = api; api.boot(); }
})(typeof window !== "undefined" ? window : globalThis, function (W) {
  "use strict";
  /* the switch's own data attribute: its values */
  var LAYERS = {
    pwr: "plants lines subs", dc: "ai all", rad: "on", inf: "af port dam cable plant rail bridge water telecom gov emg fuel", mm: "on", roads: "1",
    evac: "posts airports seaports crossings", cam: "on", lidar: "hs cov", hs: "jp world", tl: "slope aspect contour tint tpi low", ter: "ter fp",
    pop: "1", satg: "on", plume: "on", rl: "night marble land sea", eq: "shake plates faults", mob: "on rx", air: "uav mil", trf: "air ground sea",
    choke: "on", wg: "sea air ended", as: "on", bd: "countries", wxl: "radar sprecip rain ir cloud wind flow temp aq tc warn"
  };
  var IDS = {}; Object.keys(LAYERS).forEach(function (a) { LAYERS[a].split(" ").forEach(function (v) { IDS[a + ":" + v] = 1; }); });
  var LSK = "osap-layers", PACE = 160;
  function ok(id) { return Object.prototype.hasOwnProperty.call(IDS, id); }
  function read() {
    var x = null; try { x = JSON.parse(W.localStorage.getItem(LSK) || "null"); } catch (e) {}
    var o = { s: {}, todo: {} };
    if (!x || typeof x !== "object" || !x.s || typeof x.s !== "object") return null;
    Object.keys(x.s).forEach(function (id) { if (ok(id) && (x.s[id] === 0 || x.s[id] === 1)) o.s[id] = x.s[id]; });
    Object.keys(x.todo || {}).forEach(function (id) { if (id in o.s) o.todo[id] = 1; });
    if (x.f) o.f = 1;
    return o;
  }
  function write(o) { try { W.localStorage.setItem(LSK, JSON.stringify(o)); return true; } catch (e) { return false; } }
  /* {id: 1|0}: what this device would send */
  function state() { var o = read(); return o ? o.s : {}; }
  function sig() { var s = state(); return Object.keys(s).sort().map(function (id) { return id + s[id]; }).join(); }
  /* what the merge settled on, from another device; the number of layers that will change */
  function take(m) {
    var o = read() || { s: {}, todo: {} }, n = 0;
    Object.keys(m || {}).forEach(function (id) { if (ok(id) && (m[id] === 0 || m[id] === 1) && o.s[id] !== m[id]) { o.s[id] = m[id]; o.todo[id] = 1; n++; } });
    if (n) { write(o); if (W.document) soon(); }
    return n;
  }

  /* ---------- the page ---------- */
  function idOf(i) {
    if (!i || i.type !== "checkbox" || !i.dataset) return "";
    for (var a in LAYERS) if (i.dataset[a] != null && ok(a + ":" + i.dataset[a])) return a + ":" + i.dataset[a];
    return "";
  }
  /* never a locked section's row, nor one the plan leaves out */
  function mine(i) { return !i.disabled && !i.closest("#ml-elint,#ml-locked,[data-osap-locked],[data-tier-need]"); }
  function rowOf(id) {
    var p = id.split(":"), l = W.document.querySelectorAll('#ml-panel input[type=checkbox][data-' + p[0] + '="' + p[1] + '"]');
    for (var k = 0; k < l.length; k++) if (mine(l[k])) return l[k];
    return null;
  }
  var tm = 0, tries = 0;
  function soon() { tries = 0; clearTimeout(tm); tm = setTimeout(step, 400); }
  /* one waiting switch at a time, so the map stays usable while each layer loads (as Turn on all layers does) */
  function step() {
    var o = read(); if (!o) return;
    var ids = Object.keys(o.todo), i = null, id = "";
    for (var k = 0; k < ids.length && !i; k++) { i = rowOf(ids[k]); id = ids[k]; }
    if (!i) { if (ids.length && tries++ < 20) tm = setTimeout(step, 1000); return; }   /* its section may still be loading */
    delete o.todo[id]; write(o);
    if (i.checked !== !!o.s[id]) { if (o.s[id]) try { W.document.dispatchEvent(new W.CustomEvent("osap:lysync", { detail: id })); } catch (e) {} i.click(); }   /* says why it comes on: assets/osap-onmap.js */
    tm = setTimeout(step, PACE);
  }
  function boot() {
    if (/[?&](watchscan|wopen)=/.test(W.location.search)) return;
    var D = W.document;
    D.addEventListener("change", function (e) {
      var id = idOf(e.target); if (!id || !e.target.closest("#ml-panel") || !mine(e.target)) return;
      var o = read() || { s: {}, todo: {} };
      o.s[id] = e.target.checked ? 1 : 0; delete o.todo[id]; write(o);
    });
    /* first run: the layers already on, once their sections have loaded */
    W.addEventListener("load", function () {
      setTimeout(function () {
        var o = read() || { s: {}, todo: {} };
        if (!o.f) {
          o.f = 1;
          Array.prototype.forEach.call(D.querySelectorAll("#ml-panel input[type=checkbox]:checked"), function (i) { var id = idOf(i); if (id && !(id in o.s) && mine(i)) o.s[id] = 1; });
          write(o);
        }
        if (Object.keys(o.todo).length) soon();
      }, 1500);
    });
  }
  return { LAYERS: LAYERS, ok: ok, state: state, take: take, sig: sig, boot: boot };
});
