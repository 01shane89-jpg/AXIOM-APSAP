/* AXIOM OSAP: My places, folders for the analyst's own saved work (owner 2026-10-29: "I need to be able to save my places and
   routes inside a folder system").
   - One tree, like Google Earth's My Places: folders inside folders (up to 20 deep, owner 2026-11-20), each with an on/off box
     that shows or hides everything inside it on the map. Folders can be made, renamed and deleted; deleting one moves what was in
     it up a level, so nothing saved is ever lost by tidying.
   - Folders organize references, they never own the item (owner 2026-11-20: "A folder should organize objects, not own the
     underlying geographic data"): one saved item can sit in several folders at once ("Also put in"), and is still one record in
     its own tool's store. Taking it out of a folder, or deleting the folder, never deletes the item.
   - A folder can carry a colour that the items inside it, and inside its sub-folders, take on the map (routes, NAI/TAI areas,
     imported shapes and rulers); a sub-folder's own colour wins over its parent's. Points keep their own marker and
     planning graphics their doctrinal colours. Visibility is inherited the same way: an item shows when its own box is on and at
     least one folder chain holding it is on.
   - The whole tree exports as KML (nested Folders, the folder colours as shared Styles, visibility kept, each Placemark tagged with
     its OSAP item key) and as JSON (osap-places-tree/1: folders, references and boxes only, no geodata). Importing either rebuilds
     the folders; a reference to an item this device already has is filed, never copied; a KML Placemark it does not have comes in
     as a new point or imported shape inside the matching folder.
   - Per case: "osap-places" is one of the workspace stores (assets/osap-ws.js KEYS), so each workspace and each shared case
     (assets/osap-cases.js uses the same stores) has its own tree.
   - It files what the other tools already keep, never a second copy: saved points (assets/osap-atak.js, "osap-atak-pts"),
     saved routes (assets/osap-route.js, "osap-routes"), drop zones (assets/osap-dz.js, "osap-dz"), saved flight plans
     (assets/osap-flight.js, "osap-flights"), site surveys (assets/osap-survey.js, "osap-surveys"), NAI/TAI areas (assets/osap-aoi.js, "osap-aoi"), imported KML shapes
     (assets/osap-ws.js, "osap-shapes"), saved viewsheds (assets/osap-terrain.js, "osap-viewsheds") and saved rulers
     (assets/osap-rulers.js, "osap-rulers", 2026-10-31); 2026-10-31 (owner: "a
     folder system that will allow me to turn my saved map data on or off and choose what objects have showing on the map"). Only the folders, which item sits in which folder, and what is hidden are kept here,
     in localStorage "osap-places" (one of the Workspace stores in assets/osap-ws.js):
       { v: 2, folders: [{ id, name, parent, col? }], of: { "<kind>:<id>": folderId | [folderId, ...] }, off: { folderId: 1 },
         hide: { "pt|ai|sh|ru|dw:<id>": 1 }, open: { folderId: 1 } }
     (v1 stores, one folder id per item, read as they are; an item in one folder is still written as a plain id.)
     An item with no folder (everything saved before folders existed) sits at the top of My places. Nothing is moved or rewritten.
   - On the map: a point, an NAI/TAI or an imported shape shows when its own box and every folder above it are on (its own tool
     asks shown() and redraws on "osap:places"); a saved route or viewshed shows when its own on/off switch (the Route tab's, the
     terrain panel's) and its folders are on. Show all / Hide all at the top set every item's own box at once. Drop zones and
     flight plans are only drawn while open in their own tools, so they have no box here.
   - A map layer switched on from a folder that has areas shows inside those areas only (owner 26 Dec 2026: "my sitrep map layers
     turn on for the entire globe"): see "layers kept to a folder's area" below. The same layer's own switch in Map overlays still
     shows it everywhere.
   - A folder that is ticked shows its items wherever they are, whatever country is open (owner 28 Dec 2026: two folders ticked, a
     third country open, neither drawn). anywhere(key) says so to the tool that draws the item. An item in no folder still shows on
     its own country's map only, so loose marks from every country never pile up on one map. A folder that is not ticked draws
     nothing: its items, and the map layers switched on from it, stop.
   Opened from Overlays > Your marks, from Point > My places (folders) on the map toolbar and from Saved routes in the Route tab. These are the analyst's own
   planning marks kept in this browser only: not reports, not evidence; nothing is sent anywhere.
   window.OSAP_PLACES = { open, close, isOpen, shown(key), anywhere(key), turn(lon), folderOf(key), scope(key), state(), KEY } */
(function () {
  "use strict";
  var W = window, D = document, L = W.L, map = W.__asapMap;
  if (!L || !map || W.OSAP_PLACES || /[?&]watchscan=1(&|$)/.test(location.search)) return;
  var KEY = "osap-places", RKEY = "osap-routes", FKEY = "osap-flights", AKEY = "osap-aoi", SKEY = "osap-shapes", VKEY = "osap-viewsheds", UKEY = "osap-rulers", DWKEY = "osap-draw", SVKEY = "osap-surveys", MAX_FOLDERS = 200, MAX_DEPTH = 20;
  /* one item can be filed in every folder (owner 26 Dec 2026: a SITREP folder for each conflict, all holding the same few map
     layers and data sets). It was 12, and a tree import dropped the rest without saying so. */
  var MAX_REFS = MAX_FOLDERS;
  var KCOL = ["#2b8a3e", "#ae3ec9", "#d6336c", "#0c8599", "#f08c00", "#5f3dc4", "#a61e4d", "#495057"];
  var KCNAME = ["Green", "Purple", "Pink", "Teal", "Orange", "Violet", "Wine", "Grey"];
  var KIND = { pt: "Point", rt: "Route", ai: "Area", sh: "Shape", ru: "Ruler", dw: "Drawing", vs: "Viewshed", dz: "Drop zone", fl: "Flight plan", sv: "Site survey", ly: "Map layer", ds: "Data set", rp: "Report", ar: "Archive report" };
  /* kinds whose on/off box lives here (the hide list); routes and viewsheds keep their own switch; drop zones and flight plans none */
  var HIDE_RE = /^(pt|ai|sh|ru|dw):[\w-]{1,60}$/, KEY_RE = /^(pt|rt|dz|fl|ai|sh|ru|vs|sv|dw|ly|ds|rp|ar):[\w-]{1,60}$/, ORDER = "lydsrparptaishrudwrtvsdzflsv";
  /* references to things that are not the analyst's own map items (owner 13 Dec 2026, desktop layout sketch: "the user makes their
     own tree and adds the data layers and information/saved places as they see fit"): a map layer switch (ly:), a data set (ds:)
     or a saved report from My work (rp:), or a report filed from the Archive (ar:, owner 14 Dec 2026; assets/osap-archive.js keeps
     its record). They exist here only while filed in a folder, and are never copied: the layer, the data set and the saved report
     each stay in their own module, which keeps drawing and switching them as before. */
  var REF_RE = /^(ly|ds|rp|ar):/;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function jget(k, d) { try { var v = JSON.parse(localStorage.getItem(k) || "null"); return v == null ? d : v; } catch (e) { return d; } }
  /* false when this browser would not store it. A full store (about 5 MB per site) first lets go of the neighbour-report caches
     (index.html "asap-xrecs-*", fetched again when needed) and tries once more, as saved points do (assets/osap-atak.js): the
     analyst's own folders must not lose to a cache (the owner's tree import of 18 Dec 2026 failed on a full store) */
  function freeCaches() { try { var ks = []; for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf("asap-xrecs-") === 0) ks.push(k); } ks.forEach(function (k) { localStorage.removeItem(k); }); } catch (e) {} }
  function jset(k, v) {
    var t = JSON.stringify(v);
    try { localStorage.setItem(k, t); return true; } catch (e) {}
    freeCaches();
    try { localStorage.setItem(k, t); return true; } catch (e) { return false; }
  }
  function toast(t) { if (W.OSAP_ATAK && W.OSAP_ATAK.toast) W.OSAP_ATAK.toast(t); }
  function obj(o) { return o && typeof o === "object" && !Array.isArray(o) ? o : {}; }

  /* ---------- the store: checked on every read, so a bad copy cannot break the page ---------- */
  function read() {
    var s = obj(jget(KEY, {})), seen = {}, out = { v: 1, folders: [], of: {}, off: {}, hide: {}, open: {}, scope: {}, lit: {} };
    (Array.isArray(s.folders) ? s.folders : []).forEach(function (f) {
      if (!f || !/^f[a-z0-9]{4,24}$/.test(f.id || "") || seen[f.id] || out.folders.length >= MAX_FOLDERS) return;
      seen[f.id] = 1; var g = { id: f.id, name: String(f.name || "Folder").slice(0, 60), parent: typeof f.parent === "string" ? f.parent : "" };
      if (KCOL.indexOf(f.col) >= 0) g.col = f.col;
      out.folders.push(g);
    });
    /* a parent that is gone, or a loop, puts the folder at the top */
    out.folders.forEach(function (f) { if (f.parent && (!seen[f.parent] || loops(out.folders, f))) f.parent = ""; });
    /* in memory every item has a list of folders; v1 stored one id */
    var of = obj(s.of); Object.keys(of).forEach(function (k) {
      if (!KEY_RE.test(k)) return;
      var l = (Array.isArray(of[k]) ? of[k] : [of[k]]).filter(function (f, i, a) { return typeof f === "string" && seen[f] && a.indexOf(f) === i; }).slice(0, MAX_REFS);
      if (l.length) out.of[k] = l;
    });
    ["off", "open"].forEach(function (n) { var o = obj(s[n]); Object.keys(o).forEach(function (k) { if (seen[k] && o[k]) out[n][k] = 1; }); });
    var h = obj(s.hide); Object.keys(h).forEach(function (k) { if (HIDE_RE.test(k) && h[k]) out.hide[k] = 1; });
    /* the folders a layer was switched on from. One that no longer holds the layer is dropped, but the entry stays (as an empty
       list) until the layer is off: a layer kept to an area must never fall back to showing the whole world by itself */
    var sc = obj(s.scope); Object.keys(sc).forEach(function (k) {
      if (scopable(k) && Array.isArray(sc[k])) out.scope[k] = sc[k].filter(function (f, i, a) { return a.indexOf(f) === i && (out.of[k] || []).indexOf(f) >= 0; });
    });
    /* the folders each layer is on from, so a ticked folder's layers come back after a reload (relight) */
    var lt = obj(s.lit); Object.keys(lt).forEach(function (k) {
      if (!/^ly:/.test(k) || !Array.isArray(lt[k])) return;
      var l = lt[k].filter(function (f, i, a) { return a.indexOf(f) === i && (out.of[k] || []).indexOf(f) >= 0; }); if (l.length) out.lit[k] = l;
    });
    return out;
  }
  /* the same, for looking only (never changed by the caller): read once per change, since every item drawn asks */
  var pkRaw = null, pk = null;
  function peek() {
    var r = null; try { r = localStorage.getItem(KEY); } catch (e) {}
    if (!pk || r !== pkRaw) { pk = read(); pkRaw = r; }
    return pk;
  }
  function loops(list, f) { var by = {}, n = 0, p = f.parent; list.forEach(function (x) { by[x.id] = x; }); while (p && n++ < 50) { if (p === f.id) return true; p = by[p] ? by[p].parent : ""; } return n >= 50; }
  /* one folder is written as a plain id, as v1 did; more as a list */
  function pack(s) { var o = {}; Object.keys(s.of).forEach(function (k) { var l = s.of[k]; if (l && l.length) o[k] = l.length === 1 ? l[0] : l.slice(); }); return { v: 2, folders: s.folders, of: o, off: s.off, hide: s.hide, open: s.open, scope: s.scope, lit: s.lit }; }
  function write(s) { var ok = jset(KEY, pack(s)); if (!ok) toast("Not saved: this browser's storage for OSAP is full."); changed(); return ok; }
  /* the map tools redraw (points, routes here and in the Route tab), and anything listing places hears of it */
  function changed() { drawRoutes(); if (W.OSAP_ATAK && W.OSAP_ATAK.pts) { W.OSAP_ATAK.pts.draw(); W.OSAP_ATAK.pts.paint(); } D.dispatchEvent(new Event("osap:places")); }
  function byId(s) { var o = {}; s.folders.forEach(function (f) { o[f.id] = f; }); return o; }
  function depth(s, id) { var by = byId(s), n = 0; while (id && by[id] && n < 50) { n++; id = by[id].parent; } return n; }
  /* a folder is on when it and every folder above it are on */
  function folderOn(s, id) { var by = byId(s), n = 0; while (id && by[id] && n++ < 50) { if (s.off[id]) return false; id = by[id].parent; } return true; }
  /* the folders an item is filed in ([] = the top of My places) */
  function refs(s, key) { return s.of[key] || []; }
  /* an item shows when at least one folder chain holding it is on (or it sits at the top) */
  function refOn(s, key) { var l = refs(s, key); return !l.length || l.some(function (f) { return folderOn(s, f); }); }
  /* My places is part of the Full plan (tools/tiers.mjs TOOLS.mine, owner 21 Dec 2026 "Keep all of My places Full"): without it the
     tree cannot be opened, so nothing it hid stays hidden on the map (a plan that lapsed never strands an item off the map) */
  function mine() { return !(W.OSAP_TIER && W.OSAP_TIER.tool) || W.OSAP_TIER.tool("mine", true); }
  function shown(key) { if (!mine()) return true; var s = peek(); return !s.hide[key] && refOn(s, key); }
  /* drawn on every country's map: an item filed in a folder (shown() still says whether that folder is ticked) */
  function anywhere(key) { return mine() && refs(peek(), key).length > 0; }
  /* The map does not repeat round the world, but it can be dragged past the date line: with the Pacific in the middle, a place at 80 west is at
     280 east. turn(lon) is what to add (0, 360, -360) so a place is drawn in the turn of the world on screen;
     turned() does it for a point or lists of them. When a move changes the answer for something drawn, "osap:turn" asks for a redraw. */
  var turns = {};
  function turnOf(lon) { return 360 * Math.round((map.getCenter().lng - lon) / 360); }
  function turn(lon) { return (turns[lon] = turnOf(+lon) || 0); }
  function turned(p, by) { return !by || !p.length ? p : Array.isArray(p[0]) ? p.map(function (q) { return turned(q, by); }) : [p[0], p[1] + by]; }
  map.on("moveend", function () {
    if (!Object.keys(turns).some(function (k) { return (turnOf(+k) || 0) !== turns[k]; })) return;
    turns = {}; drawRoutes(); D.dispatchEvent(new Event("osap:turn"));
  });
  /* a folder's colour, or the nearest one above it */
  function folderCol(s, id) { var by = byId(s), n = 0; while (id && by[id] && n++ < 50) { if (by[id].col) return by[id].col; id = by[id].parent; } return ""; }
  /* the colour an item takes on the map from its folders: the first folder (that is on) with a colour, or "" (its own colour) */
  function colorOf(key) { var s = peek(), l = refs(s, key); for (var i = 0; i < l.length; i++) { if (!folderOn(s, l[i])) continue; var c = folderCol(s, l[i]); if (c) return c; } return ""; }
  function newId() { var b = new Uint8Array(4); crypto.getRandomValues(b); return "f" + Date.now().toString(36) + Array.prototype.map.call(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }

  /* ---------- the items the other tools keep ---------- */
  function cc() { return (W.TSAP && W.TSAP.country) || ""; }
  function arrOf(k) { var a = jget(k, []); return Array.isArray(a) ? a : []; }
  function okPts(P) { return Array.isArray(P) && P.length > 1 && P.every(function (q) { return Array.isArray(q) && isFinite(q[0]) && isFinite(q[1]); }); }
  function viewsheds() { return arrOf(VKEY).filter(function (v) { return v && typeof v.id === "string" && v.observer && isFinite(v.observer.lat) && isFinite(v.observer.lon); }); }
  function routes() { var a = jget(RKEY, []); return Array.isArray(a) ? a.filter(function (x) { return x && x.id && Array.isArray(x.wps); }) : []; }
  function items() {
    var out = [], A = W.OSAP_ATAK, Z = W.OSAP_DZ, fl = jget(FKEY, []);
    (A && A.pts ? A.pts.all() : []).forEach(function (p) { out.push({ key: "pt:" + p.id, kind: "pt", id: p.id, name: p.n || "Point", cc: p.cc, at: [p.lat, p.lon], sym: p.sym }); });
    routes().forEach(function (r) { out.push({ key: "rt:" + r.id, kind: "rt", id: r.id, name: r.name || "Route", cc: r.cc, show: !!r.show, color: KCOL.indexOf(r.color) >= 0 ? r.color : KCOL[0], r: r }); });
    (Z && Z.list ? Z.list() : []).forEach(function (d) { out.push({ key: "dz:" + d.id, kind: "dz", id: d.id, name: d.name, cc: d.cc, at: d.pi }); });
    (W.OSAP_AOI && W.OSAP_AOI.all ? W.OSAP_AOI.all() : arrOf(AKEY)).forEach(function (a) { if (a && typeof a.id === "string" && okPts(a.pts)) out.push({ key: "ai:" + a.id, kind: "ai", id: a.id, name: (a.type ? a.type + " " : "") + (a.name || "Area"), cc: a.cc, pts: a.pts }); });
    (W.OSAP_RULERS ? W.OSAP_RULERS.all() : arrOf(UKEY)).forEach(function (r) { if (r && typeof r.id === "string" && okPts(r.pts)) out.push({ key: "ru:" + r.id, kind: "ru", id: r.id, name: r.name || "Ruler", cc: r.cc, pts: r.pts, color: r.col }); });
    /* planning graphics (assets/osap-draw.js): each with its type, colour and on/off box; Go to fits the whole drawing */
    (W.OSAP_DRAW ? W.OSAP_DRAW.all() : []).forEach(function (r) { var bb = W.OSAP_DRAW.bbox(r); if (bb) out.push({ key: "dw:" + r.id, kind: "dw", id: r.id, name: W.OSAP_DRAW.label(r), cc: r.cc, pts: bb, color: r.col, dwType: (W.OSAP_DRAW.TYPES[r.t] || {}).lab }); });
    arrOf(SKEY).forEach(function (x) { if (x && typeof x.id === "string" && okPts(x.pts)) out.push({ key: "sh:" + x.id, kind: "sh", id: x.id, name: x.name || (x.kind === "line" ? "Line" : "Area"), cc: x.cc, pts: x.pts, line: x.kind === "line" }); });
    viewsheds().forEach(function (v) { out.push({ key: "vs:" + v.id, kind: "vs", id: v.id, name: v.name || "Viewshed", on: v.on !== false, at: [v.observer.lat, v.observer.lon] }); });
    /* site surveys (assets/osap-survey.js, "osap-surveys"), read from storage since that file loads only when a survey is opened */
    arrOf(SVKEY).forEach(function (x) { if (x && typeof x.id === "string" && x.g && Array.isArray(x.g.c)) out.push({ key: "sv:" + x.id, kind: "sv", id: x.id, name: x.name || "Site survey", cc: x.cc, at: x.g.c, svKind: x.kind }); });
    (Array.isArray(fl) ? fl : []).forEach(function (p) { if (p && typeof p.id === "string") out.push({ key: "fl:" + p.id, kind: "fl", id: p.id, name: p.name || "Flight plan", plan: p, at: p.pts && p.pts[0] ? [p.pts[0].lat, p.pts[0].lon] : null }); });
    return out.concat(refItems()).filter(function (x) { return /^[\w-]{1,60}$/.test(x.id); });
  }

  /* ---------- map layers, data sets and saved reports a folder can hold ---------- */
  /* Map layer switches are the rows the layer modules already put in Map overlays and Weather (#ml-panel). Nothing is copied: a
     filed layer is the same switch, found again by its own data-* attribute. A row the server did not send (an owner-only layer
     for an account without access, assets/osap-tier.js and netlify/edge-functions/osap-locked.js) has no switch on this page, so
     the reference is kept but nothing is listed: the lock stays server-side and the tree never names it. */
  /* #atk-back: the Tactical toolbar switch (classic mode's way back) is a control, not a map layer (feature audit 21 Dec 2026) */
  var LY_SKIP = "#ml-ds,#ml-disp,.mlnav,#ml-locked-open,#atk-back";
  var LY_LOCKED = "#ml-locked,#ml-elint,#ml-rfi,#ml-gnss,#ml-dark,#ml-airdark,#ml-quiet,#ml-ugf,[data-rhb],[data-elb],#satpl,#radarcov,[data-osap-locked]";
  /* a setting of a layer, on by default while the layer is off: not something showing on the map (assets/osap-onmap.js) */
  var LY_OPT = ".trsub,.rfictl,#ml-heat,[data-trf=ground],[data-wg=ended]";
  var LY_LOCKED_ATTR = /^data-(rfi|gnss|dark|airdark|quieton|ugfon)$/;
  /* the keys those switches get (layerRows): a filed one is known locked even on a page where the owner-only rows never loaded */
  var LY_LOCKED_KEY = /^ly:(rfi|gnss|dark|airdark|quieton|ugfon)-/;
  function slug(t) { return String(t || "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48); }
  function rowOf(i) { return i.closest("label") || i.parentNode; }
  function rowName(i) {
    var r = rowOf(i), b = r && r.querySelector("b,strong"), t = "";
    if (b) t = b.textContent;
    else if (r) { var c = r.cloneNode(true); Array.prototype.forEach.call(c.querySelectorAll("i,small,.mlkey"), function (x) { x.remove(); }); t = c.textContent; }
    return String(t).replace(/\s+/g, " ").trim().slice(0, 80) || "Layer";
  }
  /* the section a row sits in: the nearest heading (.mlh) above it */
  function rowSection(i) {
    var part = i.closest("[data-mlin]"); // a section moved inside another counts as that one (index.html mlArrange)
    for (var n = part ? part.parentNode : i.parentNode, k = 0; n && n.id !== "ml-panel" && k < 12; n = n.parentNode, k++) {
      var h = n.firstElementChild;
      if (h && h.classList && h.classList.contains("mlh")) {
        var t = ""; Array.prototype.forEach.call(h.childNodes, function (c) { if (c.nodeType === 3 || (c.nodeType === 1 && !c.matches("button,input,select,.rhtag"))) t += c.textContent; });
        t = t.replace(/\s+/g, " ").replace(/\s*\d+ on$/, "").trim(); if (t) return t.slice(0, 60);
      }
    }
    return "Map overlays";
  }
  function layerRows() {
    var seen = {}, out = [];
    Array.prototype.forEach.call(D.querySelectorAll("#ml-panel input[type=checkbox], #ml-extra input[type=checkbox], #ml-wx input[type=checkbox]"), function (i) {
      /* a layer's own switch is a Map overlays row (label.mlrow); filters inside a layer (ship kinds, Fit to view) are not layers */
      /* a row that is hidden on its own (not inside a folded section) stands in for a switch shown elsewhere: Infrastructure's
         Power plants row while the power grid section has its own (assets/osap-infra.js here()), so it is not listed twice */
      if ((i.closest(LY_SKIP) && !i.closest("#ml-disp [data-mlin]")) || !i.closest("label.mlrow") || i.closest("label.mlrow").hasAttribute("hidden") || out.some(function (o) { return o.el === i; })) return;
      var a = Array.prototype.filter.call(i.attributes, function (x) { return /^data-/.test(x.name); })[0];
      var base = a ? slug(a.name.slice(5) + "-" + a.value) : "t-" + slug(rowName(i));
      if (!base || base === "t-") return;
      seen[base] = (seen[base] || 0) + 1;
      var id = seen[base] > 1 ? base + "-" + seen[base] : base;
      out.push({ key: "ly:" + id, id: id, el: i, name: rowName(i), section: rowSection(i), locked: !!i.closest(LY_LOCKED) || !!(a && LY_LOCKED_ATTR.test(a.name)) });
    });
    /* the satellite flood and fire pictures (index.html dxRows) are drawn pictures, not reports: although their ticks sit in the
       data set list, they are map layers here (owner 13 Dec 2026: each item lives in one panel, map layers vs data sets) */
    Array.prototype.forEach.call(D.querySelectorAll("#ml-ds input[type=checkbox][data-fx]"), function (i) {
      var id = slug("fx-" + i.getAttribute("data-fx")); if (!id || seen[id]) return; seen[id] = 1;
      out.push({ key: "ly:" + id, id: id, el: i, name: rowName(i), section: "Satellite imagery", locked: false });
    });
    return out;
  }
  function dataSets() {
    var D2 = W.OSAP_DATASETS; if (!D2 || !D2.list) return [];
    try { return D2.list().filter(function (x) { return x && /^[\w-]{1,60}$/.test(x.id) && x.id !== "timeline"; }); } catch (e) { return []; }
  }
  /* saved reports, notes and review marks of the open country (assets/osap-work.js) */
  function savedReports() {
    var Wk = W.OSAP_WORK, all = Wk && Wk.items ? Wk.items() : {}, here = cc(), out = [];
    Object.keys(all || {}).forEach(function (k) {
      var it = all[k]; if (!it || !/^[0-9a-f]{16}$/.test(k) || (it.cc && here && it.cc !== here)) return;
      if (!it.saved && !it.note && !it.reviewed && !it.grade) return;
      out.push({ key: "rp:" + k, id: k, name: String((it.snap && it.snap.title) || "(untitled report)").slice(0, 120), it: it });
    });
    return out;
  }
  /* the filed references, as tree items; one whose layer, data set or report is not on this page is left out of the list */
  function refItems() {
    var s = read(), keys = Object.keys(s.of).filter(function (k) { return REF_RE.test(k); }), out = [];
    if (!keys.length) return out;
    var ly = {}, ds = {}, rp = {};
    layerRows().forEach(function (x) { ly[x.key] = x; });
    dataSets().forEach(function (x) { ds["ds:" + x.id] = x; });
    savedReports().forEach(function (x) { rp[x.key] = x; });
    /* reports filed from the Archive (assets/osap-archive.js keeps their records, this browser only) */
    var A = W.OSAP_ARCHIVE, ar = A && A.filed ? A.filed() : {};
    keys.forEach(function (k) {
      var id = k.slice(3);
      if (ly[k]) out.push({ key: k, kind: "ly", id: id, name: ly[k].name, section: ly[k].section, on: !!ly[k].el.checked, off: !!ly[k].el.disabled, locked: ly[k].locked, el: ly[k].el });
      else if (ds[k]) out.push({ key: k, kind: "ds", id: id, name: ds[k].name, on: !!ds[k].on });
      else if (rp[k]) out.push({ key: k, kind: "rp", id: id, name: rp[k].name });
      else if (k.slice(0, 3) === "ar:" && ar[id]) out.push({ key: k, kind: "ar", id: id, name: String(ar[id].title || "(untitled report)").slice(0, 120) + (ar[id].day ? " · " + ar[id].day.slice(0, 4) : "") });
    });
    return out;
  }
  /* switch a filed layer or data set on or off with its own control (the module's own listener does the rest) */
  /* a Map overlays switch (not Weather, not the flood and fire pictures of the data set list) needs the Overlays plan, like the
     toolbar's Overlays button: the tree asks before turning one on */
  function lyPaid(el, quiet) {
    if (!el || !el.closest("#ml-panel") || el.closest("#ml-extra, #ml-wx, #ml-ds")) return true;
    return !(W.OSAP_TIER && W.OSAP_TIER.tool) || W.OSAP_TIER.tool("overlays", quiet);
  }
  function setRef(x, on, fid) {
    if (x.kind === "ly" && on && !lyPaid(x.el)) return;
    if (x.kind === "ly") setLy(x, !!on, fid);
    else if (x.kind === "ds" && W.OSAP_DATASETS) W.OSAP_DATASETS.set(x.id, !!on);
  }

  /* ---------- layers kept to a folder's area (owner 26 Dec 2026) ----------
     Most map layers are worldwide. Switched on from a folder that has areas (a SITREP folder: Areas beside Map layers), a layer
     shows only inside the box round those areas, drawn as a dashed line so an empty map outside it is not read as "nothing
     there". On from two such folders, it shows in both boxes, and switching one folder off leaves the other. A folder with no
     areas, and a layer's own switch in Map overlays, show it everywhere as before.
     How: a layer with a map pane to itself has that pane clipped (PANES, and the picture stack's "stk-" panes of
     assets/osap-stack.js); layers that share a pane are cut by their own module, which asks scope(key) (SHARED:
     assets/osap-infra.js, osap-evac.js, osap-warngeo.js). A layer in neither list is switched as before, and so is every
     owner-only one: nothing here loads, names or unlocks those. */
  var PANES = { "ly:choke-on": "chokepane", "ly:trf-sea": "trafseapane", "ly:trf-air": "trafairpane", "ly:as-on": "asppane", "ly:mm-on": "milpt", "ly:bd-countries": "bdrpane", "ly:rad-on": "radpane", "ly:pwr-lines": "pwrpane", "ly:pwr-subs": "pwrpt" };
  var STACKED = /^ly:((fx|rl|tl)-[\w-]+|pop-1)$/;
  var SHARED = /^ly:(inf-(af|port|dam|cable|plant|rail|water|telecom|gov|emg|fuel)|pwr-plants|evac-[a-z]+|wg-(sea|air))$/;
  function scopable(k) { return !!PANES[k] || STACKED.test(k) || SHARED.test(k); }
  function paneOfKey(k) { return PANES[k] || (STACKED.test(k) ? "stk-" + k.slice(3) : ""); }
  /* the areas that belong to a folder: filed in it or in a plain sub-folder of it (one with no layers and no folders of its own,
     like "Areas"); if it has none, the folder above is asked the same way. Another SITREP's areas are never taken. */
  function regionOf(s, fid) {
    var by = byId(s), n = 0, shapes = {};
    (W.OSAP_AOI && W.OSAP_AOI.all ? W.OSAP_AOI.all() : arrOf(AKEY)).forEach(function (a) { if (a && okPts(a.pts)) shapes["ai:" + a.id] = a.pts; });
    arrOf(SKEY).forEach(function (x) { if (x && x.kind !== "line" && okPts(x.pts)) shapes["sh:" + x.id] = x.pts; });
    for (; fid && by[fid] && n++ < 50; fid = by[fid].parent) {
      var from = [fid].concat(s.folders.filter(function (f) {
        return f.parent === fid && !s.folders.some(function (g) { return g.parent === f.id; }) && !Object.keys(s.of).some(function (k) { return /^ly:/.test(k) && s.of[k].indexOf(f.id) >= 0; });
      }).map(function (f) { return f.id; })), so = 90, w = 540, no = -90, e = -540;
      Object.keys(shapes).forEach(function (k) {
        if (!(s.of[k] || []).some(function (f) { return from.indexOf(f) >= 0; })) return;
        shapes[k].forEach(function (p) { so = Math.min(so, p[0]); no = Math.max(no, p[0]); w = Math.min(w, p[1]); e = Math.max(e, p[1]); });
      });
      if (no < so) continue;
      /* a little room round the areas: a tenth of the box, at least a quarter of a degree */
      var pa = Math.max(0.25, (no - so) * 0.1), po = Math.max(0.25, (e - w) * 0.1);
      return { fid: fid, name: by[fid].name, box: [Math.max(-85, so - pa), w - po, Math.min(85, no + pa), e + po] };
    }
    return null;
  }
  /* only folders that are ticked count: a layer never goes on showing for one that is not */
  function regions(s, key) { return (s.scope[key] || []).filter(function (f) { return folderOn(s, f); }).map(function (f) { return regionOf(s, f); }).filter(Boolean); }
  /* null: everywhere. Otherwise the boxes [south, west, north, east] the layer shows in; none ([]) shows nothing */
  function scope(key) { if (!mine()) return null; var s = peek(); return s.scope[key] ? regions(s, key).map(function (r) { return r.box; }) : null; }
  function inScope(boxes, la, lo) { return !boxes || boxes.some(function (b) { return la >= b[0] && la <= b[2] && lo >= b[1] && lo <= b[3]; }); }
  /* lines ([[lat, lon], ...] each) cut to the boxes: only the parts inside are left */
  function cutLines(boxes, lns) {
    if (!boxes) return lns;
    var out = [];
    boxes.forEach(function (b) {
      var bb = L.bounds([b[1], b[0]], [b[3], b[2]]);
      lns.forEach(function (ln) {
        var cur = null;
        for (var i = 1; i < ln.length; i++) {
          var a = L.point(ln[i - 1][1], ln[i - 1][0]), z = L.point(ln[i][1], ln[i][0]), c = L.LineUtil.clipSegment(a, z, bb, false, false);
          if (!c) { cur = null; continue; }
          if (!cur) { cur = [[c[0].y, c[0].x]]; out.push(cur); }
          cur.push([c[1].y, c[1].x]);
          if (!c[1].equals(z)) cur = null;
        }
      });
    });
    return out;
  }
  /* rings ([[lat, lon], ...] each, the outer one first) cut to the boxes: a list of polygons, one per box it reaches */
  function cutRings(boxes, rings) {
    if (!boxes) return [rings];
    return boxes.map(function (b) {
      var bb = L.bounds([b[1], b[0]], [b[3], b[2]]);
      return rings.map(function (r) { return L.PolyUtil.clipPolygon(r.map(function (p) { return L.point(p[1], p[0]); }), bb).map(function (p) { return [p.y, p.x]; }); });
    }).filter(function (p) { return p[0] && p[0].length > 2; }).map(function (p) { return p.filter(function (r) { return r.length > 2; }); });
  }
  /* is a layer row on, as this folder sees it? One kept to other folders' areas is not on here */
  function lyOn(s, key, on, fid) { return !!on && (!s.scope[key] || !fid || s.scope[key].indexOf(fid) >= 0); }
  var setting = false;
  function click(i) { if (!i || !i.isConnected || i.disabled) return; setting = true; try { i.click(); } finally { setting = false; } }
  function setLy(x, on, fid) {
    var i = x.el; if (!i || !i.isConnected || i.disabled) return;
    var s = read(), sc = s.scope[x.key] && s.scope[x.key].filter(function (f) { return folderOn(s, f) || f === fid; });
    var lt = (s.lit[x.key] || []).filter(function (f) { return f !== fid; });
    if (on && fid) lt.push(fid);
    if (lt.length && fid) s.lit[x.key] = lt; else delete s.lit[x.key];
    if (on) {
      if (i.checked && !sc) { jset(KEY, pack(s)); return; }       /* already on everywhere */
      if (scopable(x.key) && fid && mine() && regionOf(s, fid)) s.scope[x.key] = (i.checked && sc ? sc : []).filter(function (f) { return f !== fid; }).concat(fid);
      else delete s.scope[x.key];
    } else {
      var left = i.checked && sc && fid ? sc.filter(function (f) { return f !== fid; }) : [];
      if (left.length) { s.scope[x.key] = left; on = true; } else delete s.scope[x.key];
    }
    /* not kept (storage full): leave the layer as it is rather than show it everywhere */
    if (!jset(KEY, pack(s))) { toast("Not saved: this browser's storage for OSAP is full."); return; }
    if (i.checked !== on) click(i);
    scopeChanged();
  }
  /* a layer switched by its own box in Map overlays is the worldwide one: it lets go of the folders' areas */
  D.addEventListener("change", function (e) {
    var i = e.target; if (setting || !i || i.type !== "checkbox" || !i.closest || !i.closest("#ml-panel, #ml-extra, #ml-wx")) return;
    var s = read(); if (!Object.keys(s.scope).length && !Object.keys(s.lit).length) return;
    var x = layerRows().filter(function (r) { return r.el === i; })[0]; if (!x || !(s.scope[x.key] || s.lit[x.key])) return;
    delete s.scope[x.key]; delete s.lit[x.key]; jset(KEY, pack(s)); setTimeout(scopeChanged, 0);
  }, true);
  var clipped = {}, scLayer = L.layerGroup().addTo(map);
  if (!map.getPane("scopepane")) { map.createPane("scopepane"); map.getPane("scopepane").style.zIndex = 454; map.getPane("scopepane").style.pointerEvents = "none"; }
  /* clip the panes. Layer points move when the zoom changes, so this runs again after each zoom */
  function clipPanes() {
    var s = read(), on = mine(), now = {};
    if (on) Object.keys(s.scope).forEach(function (k) {
      var n = paneOfKey(k), p = n && map.getPane(n); if (!p) return;
      now[n] = 1;
      var d = regions(s, k).map(function (r) {
        var a = map.latLngToLayerPoint([r.box[2], r.box[1]]), z = map.latLngToLayerPoint([r.box[0], r.box[3]]);
        return "M" + a.x + " " + a.y + "H" + z.x + "V" + z.y + "H" + a.x + "Z";
      }).join("");
      p.style.clipPath = 'path("' + (d || "M0 0Z") + '")';
    });
    Object.keys(clipped).forEach(function (n) { if (!now[n] && map.getPane(n)) map.getPane(n).style.clipPath = ""; });
    clipped = now;
  }
  /* the dashed box and its label, for each folder with a layer on; a layer whose folder or areas are gone, or whose
     folders are all unticked, is switched off */
  function drawScopes() {
    scLayer.clearLayers();
    var s = read(), ks = Object.keys(s.scope); if (!ks.length || !mine()) return;
    var on = {}, drawn = {}; layerRows().forEach(function (r) { if (r.el.checked) on[r.key] = r; });
    ks.forEach(function (k) {
      if (!on[k]) return;
      var rs = regions(s, k);
      if (!rs.length) { setLy(on[k], false); return; }
      rs.forEach(function (r) {
        if (drawn[r.fid]) return; drawn[r.fid] = 1;
        var b = r.box, col = folderCol(s, r.fid) || "#0c8599";
        L.rectangle([[b[0], b[1]], [b[2], b[3]]], { pane: "scopepane", interactive: false, color: col, weight: 1.5, dashArray: "6 5", fill: false }).addTo(scLayer);
        L.marker([b[2], b[1]], { pane: "scopepane", interactive: false, keyboard: false, o3skip: true, icon: L.divIcon({ className: "", iconSize: [0, 0], html: '<span style="position:absolute;left:0;bottom:3px;white-space:nowrap;background:rgba(20,24,28,.85);color:#fff;border-radius:3px;font:700 11px/15px \'IBM Plex Sans\',sans-serif;padding:1px 6px;border-left:4px solid ' + col + '">' + esc(r.name) + ": folder layers stop at this line</span>" }) }).addTo(scLayer);
      });
    });
  }
  var scQ = 0;
  function scopeSoon() { clearTimeout(scQ); scQ = setTimeout(function () { clipPanes(); drawScopes(); }, 80); }
  var batch = false, batchCh = false;
  function scopeChanged() { if (batch) { batchCh = true; return; } clipPanes(); D.dispatchEvent(new Event("osap:scope")); scopeSoon(); }
  map.on("zoomend viewreset", clipPanes);
  map.on("moveend", function () { if (Object.keys(read().scope).length) scopeSoon(); });
  /* a layer's pane can be made after its switch (the picture stack makes one when the first picture arrives) */
  map.on("layeradd", function (e) { if (!e.layer || !e.layer.options || !e.layer.options.pane || e.layer.options.pane === "scopepane") return; if (e.layer._osapStk || e.layer instanceof L.GridLayer || e.layer instanceof L.Renderer) scopeSoon(); });
  D.addEventListener("osap:places", scopeChanged);

  /* a folder's box sets every layer and data set filed in it and in its sub-folders, a few at a time so the map stays usable.
     A sub-folder that is unticked stays off when the one above it is ticked. Each is worked out when its turn comes, and a second
     folder joins the queue: ticking quickly down a list used to drop what was left of the folder before. The tree is painted
     once, when the queue is done: painting it after every layer made a folder of 18 take most of a minute (owner 28 Dec 2026). */
  var applyT = 0, applyQ = [], applyIts = {}, SLICE = 40;
  function filedUnder(s, fid) {
    var want = [];
    (function walk(id) {
      Object.keys(s.of).forEach(function (k) { if (/^(ly|ds):/.test(k) && s.of[k].indexOf(id) >= 0) want.push([k, id]); });
      s.folders.forEach(function (f) { if (f.parent === id) walk(f.id); });
    })(fid);
    return want;
  }
  function queue(want) {
    want.forEach(function (w) { if (!applyQ.some(function (q) { return q[0] === w[0] && q[1] === w[1]; })) applyQ.push(w); });
    applyIts = {}; refItems().forEach(function (x) { applyIts[x.key] = x; });
    if (!applyT) applyNext();
  }
  function applyFolder(fid) {
    var s = read(), want = filedUnder(s, fid);
    if (!want.length) return;
    /* what was asked for is kept first, so a reload half way, or a layer whose part of the page is still loading, loses nothing */
    want.forEach(function (w) {
      if (!/^ly:/.test(w[0])) return;
      var l = (s.lit[w[0]] || []).filter(function (f) { return f !== w[1]; }); if (folderOn(s, w[1])) l.push(w[1]);
      if (l.length) s.lit[w[0]] = l; else delete s.lit[w[0]];
      delete litDone[w[0] + " " + w[1]];
    });
    jset(KEY, pack(s));
    queue(want); relightSoon();
  }
  function applyNext() {
    applyT = 0;
    var t0 = Date.now(), ds = {}; dataSets().forEach(function (x) { ds["ds:" + x.id] = !!x.on; });
    batch = true;
    try {
      while (applyQ.length && Date.now() - t0 < SLICE) {
        var s = peek(), w = applyQ.shift(), x = applyIts[w[0]], on = folderOn(s, w[1]);
        /* the data set list is drawn again after each switch, and the satellite pictures' ticks sit in it: find the new one */
        if (x && x.kind === "ly" && !x.el.isConnected) { refItems().forEach(function (y) { applyIts[y.key] = y; }); x = applyIts[w[0]]; }
        if (!x || lyOn(s, w[0], x.kind === "ly" ? x.el.checked : ds[w[0]], w[1]) === on) continue;
        /* a data set, or a layer that cannot be kept to an area, stays on while another ticked folder holds it */
        if (!on && !scopable(w[0]) && refOn(s, w[0])) continue;
        setRef(x, on, w[1]);
        if (x.kind === "ds") ds[w[0]] = on;
      }
    } finally { batch = false; }
    if (batchCh) { batchCh = false; scopeChanged(); }
    if (applyQ.length) applyT = setTimeout(applyNext, 30); else paintSoon();
  }
  /* the layers that were on from a folder when the page was left come back on, each as soon as its switch is on the page. Tried for
     half a minute, since some parts of the page load late; each is switched once, so one turned off by hand stays off */
  var litT = 0, litN = 0, litDone = {};
  function relight() {
    litT = 0;
    var s = peek(), keys = Object.keys(s.lit), left = 0, want = [], rows = {};
    if (!keys.length) return;
    if (mine()) layerRows().forEach(function (x) { rows[x.key] = x; });
    keys.forEach(function (k) {
      s.lit[k].forEach(function (f) {
        if (litDone[k + " " + f] || !folderOn(s, f)) return;
        var x = rows[k]; if (!x || x.el.disabled || !lyPaid(x.el, true)) { left++; return; }
        litDone[k + " " + f] = 1; if (!lyOn(s, k, x.el.checked, f)) want.push([k, f]);
      });
    });
    if (want.length) queue(want);
    if (left && ++litN < 30) litT = setTimeout(relight, 1000);
  }
  function relightSoon() { litN = 0; if (!litT) litT = setTimeout(relight, 1000); }
  relightSoon();
  var paintQ = 0;
  function paintSoon() { if (paintQ) return; paintQ = setTimeout(function () { paintQ = 0; if (applyT) return; if (el && !ui.edit && (isOpen() || docked())) paintTree(); }, 60); }

  /* ---------- saved routes on the other tabs (the Route tab draws its own) ---------- */
  if (!map.getPane("plcpane")) { map.createPane("plcpane"); map.getPane("plcpane").style.zIndex = 455; }
  var rLayer = L.layerGroup().addTo(map);
  function view() { return D.documentElement.getAttribute("data-view") || ""; }
  function drawRoutes() {
    rLayer.clearLayers();
    if (view() === "route") return;
    var s = read();
    routes().forEach(function (x) {
      if (!x.show || !refOn(s, "rt:" + x.id)) return;
      var ln = Array.isArray(x.line) && x.line.length > 1 ? x.line : x.wps.map(function (w) { return [w.lat, w.lon]; });
      ln = ln.filter(function (p) { return p && isFinite(p[0]) && isFinite(p[1]); }); if (ln.length < 2) return;
      ln = turned(ln, turn(ln[0][1]));
      var col = colorOf("rt:" + x.id) || (KCOL.indexOf(x.color) >= 0 ? x.color : KCOL[0]);
      L.polyline(ln, { pane: "plcpane", color: "#fff", weight: 7, opacity: 0.85, interactive: false }).addTo(rLayer);
      var pl = L.polyline(ln, { pane: "plcpane", color: col, weight: 4, opacity: 0.95, dashArray: Array.isArray(x.line) && x.line.length > 1 ? null : "8 6" });
      pl.bindPopup(function () {
        var d = D.createElement("div"); d.setAttribute("data-keep-pop", "1");
        d.innerHTML = "<h3>" + esc(x.name) + '</h3><p class="obs">Saved route, ' + x.wps.length + " waypoints. Your own plan kept in this browser, not a report.</p>" +
          (typeof x.note === "string" && x.note ? '<p class="obs" style="white-space:pre-line">' + esc(x.note.slice(0, 1000)) + "</p>" : "") +
          '<div class="rtpb"><button type="button" data-plr="route">Open the Route tab</button><button type="button" data-plr="hide">Hide</button></div>';
        d.addEventListener("click", function (e) {
          var b = e.target.closest("[data-plr]"); if (!b) return; map.closePopup();
          if (b.getAttribute("data-plr") === "hide") setRouteShow(x.id, false); else goRouteTab();
        });
        return d;
      });
      pl.addTo(rLayer);
      L.marker(ln[Math.floor(ln.length / 2)], { pane: "plcpane", interactive: false, keyboard: false,
        icon: L.divIcon({ className: "rtkn", html: '<span class="rtkname" style="border-left:4px solid ' + col + '">' + esc(x.name) + "</span>", iconSize: [0, 0] }) }).addTo(rLayer);
    });
  }
  function goRouteTab() { var b = D.querySelector('#view-seg button[data-view="route"]'); if (b) b.click(); }
  function setRouteShow(id, v) {
    var list = routes(), x = list.filter(function (r) { return r.id === id; })[0]; if (!x) return;
    x.show = !!v; if (!jset(RKEY, list)) toast("Not saved: this browser's storage for OSAP is full."); changed();
  }
  D.addEventListener("osap:view", function () { setTimeout(drawRoutes, 0); });

  /* ---------- the window ---------- */
  var el = null, ui = { edit: "", q: "", menu: "" };
  var CSS =
    "#plc{position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.45);overflow:auto;padding:16px}#plc[hidden]{display:none}" +
    "#plc .cbox{max-width:720px;margin:0 auto;background:var(--surface,#fff);color:var(--ink,#111);border-radius:8px;padding:10px 16px 16px;font-size:13px;line-height:1.45}" +
    "#plc .chead{display:flex;align-items:center;gap:8px;position:sticky;top:-16px;background:var(--surface,#fff);padding:6px 0;z-index:1;flex-wrap:wrap}#plc .chead h2{margin:0;font-size:16px;flex:1}" +
    "#plc button{font:inherit;font-size:12.5px;border:1px solid var(--line,#bbb);background:var(--surface,#fff);color:inherit;border-radius:5px;padding:3px 9px;min-height:30px;cursor:pointer}" +
    "#plc button.pri{background:#0b7285;border-color:#0b7285;color:#fff;font-weight:700}#plc .obs{color:var(--muted,#555);font-size:12px}#plc p{margin:4px 0}" +
    "#plc .plbar{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:4px 0 8px}#plc .plbar input{flex:1;min-width:140px;font:inherit;padding:4px 8px;border:1px solid var(--line,#bbb);border-radius:5px;background:var(--surface,#fff);color:inherit}" +
    "#plc ul{list-style:none;margin:0;padding:0}#plc ul ul{margin-left:18px;border-left:1px dashed var(--line,#ccc);padding-left:6px}" +
    "#plc .plr.pldrop{outline:2px dashed var(--accent,#1c7ed6);outline-offset:-2px;background:var(--accent-weak,rgba(28,126,214,.08))}" +
    "#plc .plr{display:flex;align-items:center;gap:6px;padding:3px 0;border-bottom:1px solid var(--line,#eee);flex-wrap:wrap}#plc .plr.dim>.pln{opacity:.55}" +
    "#plc .plr input[type=checkbox]{width:18px;height:18px;margin:0;flex:none}#plc .pln{flex:1;min-width:120px;overflow-wrap:anywhere}" +
    "#plc .plf>.plr .pln{font-weight:700}#plc .plf>.plr .plfold{border:0;background:none;min-height:28px;padding:0 4px;font-size:14px;width:24px}" +
    "#plc .plk{font-weight:400;font-size:10.5px;color:var(--muted,#555);border:1px solid var(--line,#ccc);border-radius:3px;padding:0 4px;white-space:nowrap}" +
    "#plc .pldel{display:inline-flex;align-items:center;justify-content:center;min-width:32px;min-height:30px;padding:0 6px;color:var(--muted,#666)}#plc .pldel:hover,#plc .pldel:focus-visible{color:#c92a2a;border-color:#c92a2a}" +
    "#plc .plundo{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:8px;margin:0 0 6px;padding:6px 8px;border-radius:6px;background:var(--ink,#222);color:var(--paper,#fff);font-size:13px}#plc .plundo span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#plc .plundo button{font:inherit;font-weight:700;min-height:30px;padding:2px 10px;border:1px solid currentColor;border-radius:5px;background:none;color:inherit;cursor:pointer}" +
    "#plc .plr select{font:inherit;font-size:12px;max-width:150px;min-height:30px;border:1px solid var(--line,#bbb);border-radius:5px;background:var(--surface,#fff);color:inherit}" +
    "#plc .plr input.plnm{font:inherit;font-weight:700;flex:1;min-width:120px;padding:3px 6px;border:1px solid var(--accent,#0b7285);border-radius:4px}" +
    "#plc .plio{border-top:1px solid var(--line,#ddd);padding-top:8px;margin-top:8px}#plc .plimp{font-size:12.5px;border:1px solid var(--line,#bbb);border-radius:5px;padding:3px 9px;min-height:30px;display:inline-flex;align-items:center;cursor:pointer;box-sizing:border-box}#plc .plalso{border-style:dashed}#plc .plmsg:empty{display:none}" +
    "#plc .plsw{display:inline-block;width:12px;height:12px;border-radius:2px;flex:none}#plc .plempty{padding:4px 0 4px 30px}" +
    "#plc .plr>button.pldots{display:inline-flex;align-items:center;justify-content:center;flex:none;width:32px;min-height:32px;padding:0;border:0;background:none;color:var(--muted,#555);font-size:20px;font-weight:700;line-height:1;border-radius:6px}#plc .plr>button.pldots:hover,#plc .plr>button.pldots[aria-expanded=true]{background:var(--surface2,#eee);color:var(--ink,#111)}" +
    "#plcmenu{position:fixed;z-index:100003;box-sizing:border-box;width:250px;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);overflow:auto;padding:6px;background:var(--surface,#fff);color:var(--ink,#111);border:1px solid var(--line,#bbb);border-radius:8px;box-shadow:0 6px 22px rgba(0,0,0,.35);font-size:14px}#plcmenu[hidden]{display:none}" +
    "#plcmenu .plmh{margin:0;padding:4px 10px 6px;font-size:12.5px;font-weight:700;color:var(--muted,#555);overflow-wrap:anywhere}#plcmenu>button{display:block;width:100%;min-height:36px;padding:6px 10px;border:0;border-radius:5px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}#plcmenu>button:hover,#plcmenu>button:focus-visible{background:var(--accent-soft,#e7f5f8)}" +
    "#plcmenu .plmm{display:flex;align-items:center;gap:8px;min-height:36px;padding:2px 10px;white-space:nowrap}#plcmenu .plmm select{flex:1;min-width:0;min-height:32px;font:inherit;font-size:13px;border:1px solid var(--line,#bbb);border-radius:5px;background:var(--surface,#fff);color:inherit}" +
    "#plcmenu .plmc{padding:6px 10px 8px}#plcmenu .plmc>div{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}#plcmenu .plmc button{width:26px;height:26px;padding:0;border:1px solid var(--line,#bbb);border-radius:5px;cursor:pointer}#plcmenu .plmc button[aria-pressed=true]{outline:2px solid var(--ink,#111);outline-offset:1px}#plcmenu .plmn{background:linear-gradient(to top right,transparent 46%,#c92a2a 46%,#c92a2a 54%,transparent 54%)}" +
    "#plcmenu>button.plmd{border-top:1px solid var(--line,#ddd);border-radius:0 0 5px 5px;color:var(--bad,#b3261e)}" +
    "#plcadd{position:fixed;inset:0;z-index:100002;background:rgba(0,0,0,.45);overflow:auto;padding:16px}#plcadd[hidden]{display:none}" +
    "#plcadd .cbox{max-width:560px;margin:0 auto;background:var(--surface,#fff);color:var(--ink,#111);border-radius:8px;padding:10px 16px 16px;font-size:13px;line-height:1.45}" +
    "#plcadd .chead{display:flex;align-items:center;gap:8px;padding:6px 0}#plcadd .chead h2{margin:0;font-size:16px;flex:1}#plcadd .obs{color:var(--muted,#555);font-size:12px;margin:4px 0}" +
    "#plcadd button{font:inherit;font-size:12.5px;border:1px solid var(--line,#bbb);background:var(--surface,#fff);color:inherit;border-radius:5px;padding:3px 9px;min-height:32px;cursor:pointer}#plcadd button.pri{background:#0b7285;border-color:#0b7285;color:#fff;font-weight:700}" +
    "#plcadd .plabar{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:6px 0}#plcadd select,#plcadd input[type=search]{flex:1;min-width:160px;font:inherit;min-height:32px;padding:3px 6px;border:1px solid var(--line,#bbb);border-radius:5px;background:var(--surface,#fff);color:inherit}" +
    "#plcadd .plalist{max-height:56vh;overflow:auto;border:1px solid var(--line,#ddd);border-radius:5px;margin-top:6px}#plcadd .plag{font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted,#555);padding:8px 10px 2px;position:sticky;top:0;background:var(--surface,#fff)}" +
    "#plcadd label.plar{display:flex;align-items:center;gap:8px;padding:5px 10px;border-top:1px solid var(--line,#eee);cursor:pointer}#plcadd label.plar input{width:18px;height:18px;margin:0;flex:none}#plcadd label.plar span{flex:1;min-width:0}" +
    "#plcadd .plon{font-size:10.5px;color:#2b8a3e;border:1px solid #2b8a3e;border-radius:3px;padding:0 4px;white-space:nowrap}#plcadd [hidden]{display:none!important}" +
    "#plcsv{position:fixed;inset:0;z-index:100002;background:rgba(0,0,0,.45);overflow:auto;padding:16px}#plcsv[hidden]{display:none}" +
    "#plcsv .cbox{max-width:520px;margin:0 auto;background:var(--surface,#fff);color:var(--ink,#111);border-radius:8px;padding:10px 16px 16px;font-size:13px;line-height:1.45}" +
    "#plcsv .chead{display:flex;align-items:center;gap:8px;padding:6px 0}#plcsv .chead h2{margin:0;font-size:16px;flex:1}#plcsv .obs{color:var(--muted,#555);font-size:12px}" +
    "#plcsv button{font:inherit;font-size:12.5px;border:1px solid var(--line,#bbb);background:var(--surface,#fff);color:inherit;border-radius:5px;padding:3px 9px;min-height:32px;cursor:pointer}#plcsv button.pri{background:#0b7285;border-color:#0b7285;color:#fff;font-weight:700}" +
    "#plcsv .plsvl{display:flex;align-items:center;gap:8px;margin:6px 0}#plcsv .plsvl[hidden]{display:none}#plcsv select,#plcsv input[type=text]{flex:1;font:inherit;min-height:32px;padding:3px 6px;border:1px solid var(--line,#bbb);border-radius:5px;background:var(--surface,#fff);color:inherit}" +
    "#plcsv .plsvlist{list-style:none;margin:6px 0;padding:0;max-height:40vh;overflow:auto;border:1px solid var(--line,#ddd);border-radius:5px}#plcsv .plsvlist li{padding:4px 8px;border-top:1px solid var(--line,#eee)}#plcsv .plsvlist li:first-child{border-top:0}" +
    "#plcsv .plk{font-size:10.5px;color:var(--muted,#555);border:1px solid var(--line,#ccc);border-radius:3px;padding:0 4px}#plcsv .plbar{display:flex;gap:6px;margin-top:8px}" +
    /* inside the My work side panel on the left of the map (assets/osap-work.js #mywk): no backdrop, no box of its own */
    "#plc.pldock{position:static;inset:auto;z-index:auto;background:none;overflow:visible;padding:0}#plc.pldock .cbox{max-width:none;margin:0;padding:0;border-radius:0;background:none}" +
    "#plc.pldock .plbar input{min-width:100px}#plc.pldock .plr{flex-wrap:nowrap;gap:5px}#plc.pldock .pln{min-width:0}#plc.pldock .plr select{max-width:96px;flex:none}" +
    "#plc.pldock .plr button{flex:none;padding:3px 7px}#plc.pldock ul ul{margin-left:10px;padding-left:5px}#plc.pldock .plempty{padding-left:24px}" +
    "@media (max-width:700px){#plc.pldock .plr select{max-width:72px}}" +
    "@media (max-width:700px){#plc{padding:6px}#plc .cbox{padding:8px 10px 12px}#plc .plr select{max-width:96px}#plc ul ul{margin-left:10px}}";
  function ensure() {
    if (el) return el;
    if (!D.getElementById("plc-css")) { var st = D.createElement("style"); st.id = "plc-css"; st.textContent = CSS; D.head.appendChild(st); }
    el = D.createElement("div"); el.id = "plc"; el.hidden = true; el.setAttribute("role", "dialog"); el.setAttribute("aria-labelledby", "plc-h");
    el.innerHTML = '<div class="cbox"></div>';
    D.body.appendChild(el);
    el.addEventListener("click", onClick); el.addEventListener("change", onChange);
    /* a report card dragged from the Reports list onto a folder row: saved and filed there (assets/osap-work.js fileId) */
    var dropRow = function (e) { var t = e.target.closest && e.target.closest("li.plf[data-f] > .plr"); return t && e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], "text/x-osap-rec") >= 0 ? t : null; };
    el.addEventListener("dragover", function (e) { var t = dropRow(e); if (!t) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; t.classList.add("pldrop"); });
    el.addEventListener("dragleave", function (e) { var t = e.target.closest && e.target.closest(".pldrop"); if (t && !t.contains(e.relatedTarget)) t.classList.remove("pldrop"); });
    el.addEventListener("drop", function (e) {
      var t = dropRow(e); if (!t) return; e.preventDefault(); t.classList.remove("pldrop");
      var id = e.dataTransfer.getData("text/x-osap-rec"), fid = t.parentNode.getAttribute("data-f");
      if (id && fid && W.OSAP_WORK && W.OSAP_WORK.fileId) W.OSAP_WORK.fileId(id, fid);
    });
    el.addEventListener("input", function (e) { if (e.target.id === "plc-q") { ui.q = e.target.value.trim().toLowerCase().slice(0, 60); paintTree(); } });
    el.addEventListener("keydown", function (e) {
      if (e.target.classList && e.target.classList.contains("plnm")) {
        if (e.key === "Enter") { e.preventDefault(); rename(e.target.getAttribute("data-fid"), e.target.value); }
        else if (e.key === "Escape") { e.stopPropagation(); ui.edit = ""; paintTree(); }
        return;
      }
      if (e.key === "Escape") { e.stopPropagation(); close(); }
    });
    el.addEventListener("focusout", function (e) { if (e.target.classList && e.target.classList.contains("plnm") && ui.edit) rename(e.target.getAttribute("data-fid"), e.target.value); });
    el.addEventListener("click", function (e) { if (e.target === el && !docked()) close(); });
    return el;
  }
  /* docked: #plc sits in the My work side panel on the left of the map (owner 2026-11-01: "I want My places to be combined with
     My work and I want it to open to the left of the map. Make it a drop down."). The full window is only a fallback for a
     page without My work. */
  function docked() { return !!el && el.classList.contains("pldock"); }
  function mount(host) {
    ensure();
    if (el.parentNode !== host) host.appendChild(el);
    el.classList.add("pldock"); el.removeAttribute("role"); el.removeAttribute("aria-modal"); el.hidden = false;
    ui.edit = ""; paint();
  }
  /* back out of a side panel (the desktop column was turned off): a closed window again, until something mounts it */
  function unmount() {
    if (!el || !docked()) return;
    el.classList.remove("pldock"); el.setAttribute("role", "dialog"); el.hidden = true; ui.edit = "";
    D.body.appendChild(el); paint();
  }
  function paint() {
    var box = el.querySelector(".cbox"), dk = docked();
    box.innerHTML = (dk ? "" : '<div class="chead"><h2 id="plc-h">My places</h2><button type="button" class="x" data-pl="close">Close</button></div>') +
      (dk ? '<p class="obs">Your folders of map layers, data sets, saved reports and map items. A folder\'s box turns everything in it on or off.</p>'
        : '<p class="obs">Everything you have saved to the map, in folders: points, routes, saved shapes and NAI/TAI areas, rulers, imported shapes, viewsheds, drop zones and flight plans. Tick a folder or an item to show or hide it on the map; use Move to file an item. Kept in this browser only, with the open workspace.</p>') +
      '<div class="plbar"><button type="button" class="pri" data-pl="newf" data-fid="">New folder</button><button type="button" data-pladd="" title="Put map layers, data sets or saved reports in one of your folders">Add layers</button><button type="button" data-pl="all1" title="Tick every folder and item: everything you saved shows on the map">Show all</button><button type="button" data-pl="all0" title="Untick every item: nothing you saved shows on the map (nothing is deleted)">Hide all</button>' + labBtn() + '<input type="search" id="plc-q" placeholder="Find by name" aria-label="Find a place by name" value="' + esc(ui.q) + '"></div>' +
      '<div class="pltree"></div>' +
      '<div class="plbar plio"><span class="obs">The whole tree:</span><button type="button" data-pl="xkml" title="Every folder and item as KML (Google Earth, ATAK, ArcGIS): nested folders, folder colours and what is shown">Export KML</button>' +
      '<button type="button" data-pl="xjson" title="The folders and which items sit where, as JSON. References only: no map data is copied">Export JSON</button>' +
      '<label class="plimp" title="A My places KML or JSON tree: folders are rebuilt, items already here are filed, not copied">Import tree<input type="file" accept=".kml,.json,application/vnd.google-earth.kml+xml,application/json" data-plimp hidden></label></div>' +
      '<p class="obs plmsg" role="status" aria-live="polite"></p>';
    paintTree();
  }
  /* the folder choices for Move: every folder, indented under its parent */
  function folderOpts(s, cur, pfx) {
    pfx = pfx || "";
    var o = '<option value="' + pfx + '"' + (cur === "" ? " selected" : "") + ">My places (top)</option>";
    var kids = {}; s.folders.forEach(function (f) { (kids[f.parent] = kids[f.parent] || []).push(f); });
    (function walk(pid, pre) {
      (kids[pid] || []).sort(byName).forEach(function (f) {
        o += '<option value="' + pfx + esc(f.id) + '"' + (f.id === cur ? " selected" : "") + ">" + pre + esc(f.name) + "</option>"; walk(f.id, pre + "\u00a0\u00a0");
      });
    })("", "\u00a0\u00a0");
    return o;
  }
  var COLL = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  function byName(a, b) { return COLL.compare(a.name, b.name); }
  function paintTree() {
    if (!el) return;
    var s = read(), all = items(), box = el.querySelector(".pltree"), here = cc(), q = ui.q, inDesk = !!el.closest("#deskl");
    /* an item filed in several folders is listed in each of them: the same record, one row per folder */
    var inF = {}; all.forEach(function (x) { var l = refs(s, x.key); (l.length ? l : [""]).forEach(function (f) { (inF[f] = inF[f] || []).push(x); }); });
    /* how many items a folder holds, its sub-folders included */
    function count(fid) { var n = (inF[fid] || []).length; s.folders.forEach(function (f) { if (f.parent === fid) n += count(f.id); }); return n; }
    function match(x) { return !q || x.name.toLowerCase().indexOf(q) >= 0; }
    function anyMatch(fid) { return (inF[fid] || []).some(match) || s.folders.some(function (f) { return f.parent === fid && (f.name.toLowerCase().indexOf(q) >= 0 || anyMatch(f.id)); }); }
    function itemRow(x, on, fid) {
      var l = refs(s, x.key), fc = fid ? folderCol(s, fid) : "", others = l.filter(function (f) { return f !== fid; });
      var vis = HIDE_RE.test(x.key) ? !s.hide[x.key] : x.kind === "rt" ? x.show : x.kind === "ly" ? lyOn(s, x.key, x.on, fid) : x.kind === "vs" || x.kind === "ds" ? x.on : null, away = x.cc && here && x.cc !== here;
      var box2 = vis === null ? '<span style="width:18px;flex:none"></span>' : '<input type="checkbox" data-pli="' + esc(x.key) + '"' + (REF_RE.test(x.key) ? ' data-plin="' + esc(fid || "") + '"' : "") + (vis ? " checked" : "") + (x.off ? " disabled" : "") + ' aria-label="Show ' + esc(x.name) + ' on the map">';
      if (REF_RE.test(x.key)) return refRow(x, vis, on, fid, box2, l);
      return '<li class="pli"><div class="plr' + (on && vis !== false ? "" : " dim") + '">' + box2 +
        (fc && /^(rt|ai|sh|ru)$/.test(x.kind) ? '<span class="plsw" style="background:' + fc + '" title="Colour from the folder"></span>' : x.kind === "rt" || ((x.kind === "ru" || x.kind === "dw") && /^#[0-9a-f]{6}$/i.test(x.color || "")) ? '<span class="plsw" style="background:' + x.color + '"></span>' : "") +
        '<span class="pln">' + esc(x.name) + (others.length ? ' <span class="plk plalso" title="The same item, also filed in: ' + esc(others.map(function (f) { return (byId(s)[f] || {}).name || ""; }).join(", ")) + '">also in ' + others.length + " more</span>" : "") + ' <span class="plk">' + (x.kind === "sh" && x.line ? "Line" : x.kind === "sv" ? ({ dz: "DZ", hlz: "HLZ", lz: "LZ / airfield" }[x.svKind] || "Site") + " survey" : x.kind === "dw" && x.dwType ? esc(x.dwType) : KIND[x.kind]) + (away ? " · " + esc(String(x.cc).toUpperCase()) : "") + "</span></span>" +
        '<button type="button" data-plgo="' + esc(x.key) + '">' + (x.kind === "dz" || x.kind === "fl" || x.kind === "sv" ? "Open" : "Go to") + "</button>" +
        (STORE[x.kind] ? '<button type="button" class="pldel" data-pldel="' + esc(x.key) + '" aria-label="Delete ' + esc(x.name) + '" title="Delete ' + esc(x.name) + ' (you can undo)">' + BIN + "</button>" : "") +
        '<select data-plmv="' + esc(x.key) + '" data-plfrom="' + esc(fid || "") + '" aria-label="Move ' + esc(x.name) + ' to a folder" title="Move to a folder, or also put it in another">' + folderOpts(s, fid || "") +
        refOpts(s, l, fid) + "</select></div></li>";
    }
    /* a filed map layer, data set or saved report: its own switch (or Open for a report), and a menu that files it elsewhere or
       takes it out of this folder; it has no "top" spot, since it is only in the tree while a folder holds it */
    function refRow(x, vis, on, fid, box2, l) {
      var tag = x.kind === "ly" ? x.section : KIND[x.kind], only = x.kind === "ly" && vis && s.scope[x.key];
      return '<li class="pli plref"' + (x.locked ? " data-osap-locked" : "") + '><div class="plr' + (on && vis !== false ? "" : " dim") + '">' + box2 +
        '<span class="pln">' + esc(x.name) + ' <span class="plk">' + esc(tag) + "</span>" + (only ? ' <span class="plk" title="Shown only inside this folder\'s areas. To see it everywhere, use its own switch in Map overlays">this area only</span>' : "") + "</span>" +
        (x.kind === "rp" ? '<button type="button" data-plrp="' + esc(x.id) + '">Open</button>' : x.kind === "ar" ? '<button type="button" data-plar="' + esc(x.id) + '">Open</button>' : "") +
        '<select data-plmv="' + esc(x.key) + '" data-plfrom="' + esc(fid || "") + '" aria-label="Move ' + esc(x.name) + ' to another folder or take it out" title="Move to another folder, also put it in one, or take it out of this folder">' +
        folderOpts(s, fid || "").replace(/<option value=""[^>]*>[^<]*<\/option>/, "") + refOpts(s, l, fid, true) + "</select></div></li>";
    }
    /* "Also put in" (a second reference, never a copy) and "Take out of this folder" while it is in another one too */
    function refOpts(s, l, fid, any) {
      var add = s.folders.filter(function (g) { return l.indexOf(g.id) < 0 && g.id !== fid; });
      return (add.length && l.length < MAX_REFS ? '<optgroup label="Also put in (same item, not a copy)">' + folderOpts({ folders: add }, null, "add:").replace(/<option value="add:"[^>]*>[^<]*<\/option>/, "") + "</optgroup>" : "") +
        (fid && (l.length > 1 || any) ? '<optgroup label="This folder"><option value="rm:">Take out of this folder</option></optgroup>' : "");
    }
    /* some of what a folder holds is showing and some is not: its box shows a dash (the folder is on, not everything in it) */
    function visOf(x, id) { return HIDE_RE.test(x.key) ? !s.hide[x.key] : x.kind === "rt" ? !!x.show : x.kind === "ly" ? lyOn(s, x.key, x.on, id) : x.kind === "vs" || x.kind === "ds" ? !!x.on : null; }
    function mixed(fid) {
      var seen = { t: 0, f: 0 };
      (function walk(id) { (inF[id] || []).forEach(function (x) { var v = visOf(x, id); if (v === true) seen.t++; else if (v === false) seen.f++; }); s.folders.forEach(function (g) { if (g.parent === id) walk(g.id); }); })(fid);
      return seen.t > 0 && seen.f > 0;
    }
    /* a folder that holds folders: one button for every folder under it, on while any of them is off */
    function subsBtn(f, on) {
      var l = subsOf(s, f.id); if (!l.length) return "";
      var up = !on || l.some(function (id) { return s.off[id]; });
      return '<button type="button" class="plsubs" data-plsubs="' + esc(f.id) + '" data-plto="' + (up ? 1 : 0) + '" title="' + (up ? "Turn on every folder inside " + esc(f.name) + ", with the items, map layers and data sets in them" : "Turn off every folder inside " + esc(f.name)) +
        '" aria-label="' + (up ? "Turn on all " : "Turn off all ") + l.length + " folders inside " + esc(f.name) + '">' + (up ? "All on" : "All off") + "</button>";
    }
    function folderHtml(f, upOn) {
      if (q && f.name.toLowerCase().indexOf(q) < 0 && !anyMatch(f.id)) return "";
      var on = upOn && !s.off[f.id], open = !!s.open[f.id] || !!q, n = count(f.id), nm;
      if (ui.edit === f.id) nm = '<input class="plnm" data-fid="' + esc(f.id) + '" maxlength="60" value="' + esc(f.name) + '" aria-label="Folder name">';
      else nm = (inDesk ? '<span class="plfsw" style="background:' + (folderCol(s, f.id) || "#B7791F") + '" aria-hidden="true"></span>' : f.col ? '<span class="plsw" style="background:' + f.col + '" title="Items in this folder take this colour on the map"></span>' : "") + '<span class="pln">' + esc(f.name) + ' <span class="obs">(' + n + ")</span></span>";
      return '<li class="plf' + (open ? " plopen" : "") + '" data-f="' + esc(f.id) + '"><div class="plr' + (on ? "" : " dim") + (subsOf(s, f.id).length ? " plhs" : "") + '"><button type="button" class="plfold" data-plfold="' + esc(f.id) + '" aria-expanded="' + open + '" aria-label="' + (open ? "Close " : "Open ") + esc(f.name) + '">' + (open ? "▾" : "▸") + "</button>" +
        '<input type="checkbox" data-plf="' + esc(f.id) + '"' + (s.off[f.id] ? "" : " checked") + (!s.off[f.id] && mixed(f.id) ? " data-plmixed" : "") + ' aria-label="Show everything in ' + esc(f.name) + ' on the map">' + nm +
        subsBtn(f, on) +
        /* everything else a folder can do is behind its three dots (owner 1 Jan 2027: "the three dots to the right of the folder
           and if clicked it will open the options"), on every screen: nothing appears just because a row is pointed at */
        '<button type="button" class="pldots" data-pldots="' + esc(f.id) + '" aria-haspopup="dialog" aria-expanded="' + (ui.menu === f.id) + '" aria-label="Options for the folder ' + esc(f.name) + '" title="Folder options"><span aria-hidden="true">\u22ee</span></button></div>' +
        (open ? "<ul>" + level(f.id, on) + "</ul>" : "") + "</li>";
    }
    function level(fid, on) {
      var sub = s.folders.filter(function (f) { return f.parent === fid; }).sort(byName).map(function (f) { return folderHtml(f, on); }).join("");
      var its = (inF[fid] || []).filter(match).sort(function (a, b) { return a.kind === b.kind ? byName(a, b) : ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind); }).map(function (x) { return itemRow(x, on, fid); }).join("");
      return sub + its || (fid && !q ? (desk() ? '<li class="obs plempty"><button type="button" data-pladd="' + esc(fid) + '">Add layers</button></li>' : '<li class="obs plempty">Empty folder. <button type="button" data-pladd="' + esc(fid) + '">Add layers, data sets or reports</button></li>') : "");
    }
    var body = level("", true);
    /* nothing saved and no folders: the desktop column hides the controls that would do nothing (Show all, Hide all, find, export) */
    el.classList.toggle("plnone", !body && !q);
    box.innerHTML = (gone ? '<p class="plundo" role="status"><span>Deleted <b>' + esc(gone.name) + '</b></span><button type="button" data-plundo="1">Undo</button></p>' : "") + (body ? "<ul>" + body + "</ul>" : '<p class="obs">' + (q ? "Nothing by that name." : desk() ? "No folders yet." : docked() ? "Nothing here yet. Make a folder, then use Add layers to put map layers, data sets or saved reports in it. Points, routes, areas and other map items you save land here too." : "Nothing saved yet. Points (Point on the toolbar), routes (Route tab), shapes and NAI/TAI areas (Area), rulers (Save in Measure), imported KML shapes, viewsheds, drop zones, flight plans and site surveys you save are listed here.") + "</p>");
    Array.prototype.forEach.call(box.querySelectorAll("[data-plmixed]"), function (i) { i.indeterminate = true; i.setAttribute("aria-checked", "mixed"); });
    if (ui.menu && !dotsOf(ui.menu)) menuClose();
    if (ui.edit) { var inp = box.querySelector(".plnm"); if (inp) { inp.focus(); inp.select(); } }
  }
  /* ---------- a folder's options, opened by its three dots ----------
     It sits on the page, not in the tree, so the narrow column and its scrolling cannot cut it off. */
  var menu = null, menuAt = 0;
  function dotsOf(id) { return Array.prototype.filter.call(el ? el.querySelectorAll("[data-pldots]") : [], function (b) { return b.getAttribute("data-pldots") === id; })[0] || null; }
  function menuHtml(s, f) {
    var id = esc(f.id), sub = subsOf(s, f.id), up = !folderOn(s, f.id) || sub.some(function (x) { return s.off[x]; }), none = folderCol(s, f.parent) ? "Same as the folder above" : "No colour (items keep their own)";
    function act(v, t, c) { return '<button type="button" data-plact="' + id + '" data-plv="' + v + '"' + (c ? ' class="' + c + '"' : "") + ">" + t + "</button>"; }
    return '<p class="plmh">' + esc(f.name) + "</p>" +
      (sub.length ? '<button type="button" data-plsubs="' + id + '" data-plto="' + (up ? 1 : 0) + '">' + (up ? "Turn on" : "Turn off") + " all folders inside</button>" : "") +
      '<button type="button" data-pladd="' + id + '">Add layers, data sets or reports</button>' +
      (depth(s, f.id) < MAX_DEPTH ? '<button type="button" data-pl="newf" data-fid="' + id + '">New folder inside</button>' : "") +
      act("ren", "Rename") +
      '<label class="plmm">Move into<select data-plact="' + id + '">' + '<option value="" selected>Choose a folder</option>' + folderOpts({ folders: s.folders.filter(function (g) { return g.id !== f.id && !under(s, g.id, f.id); }) }, null, "mv:") + "</select></label>" +
      '<div class="plmc" role="group" aria-label="Colour on the map"><span>Colour on the map</span><div>' +
      '<button type="button" class="plmn" data-plact="' + id + '" data-plv="col:" aria-pressed="' + !f.col + '" aria-label="' + none + '" title="' + none + '"></button>' +
      KCOL.map(function (c, i) { return '<button type="button" data-plact="' + id + '" data-plv="col:' + c + '" style="background:' + c + '" aria-pressed="' + (f.col === c) + '" aria-label="' + KCNAME[i] + '" title="' + KCNAME[i] + '"></button>'; }).join("") + "</div></div>" +
      act("del", "Delete folder", "plmd");
  }
  /* the tree was drawn again: the keyboard stays on the same folder's dots, unless the action moved it (a name box, the picker) */
  function menuBack(id) { var b = dotsOf(id); if (b && (!D.activeElement || D.activeElement === D.body)) b.focus({ preventScroll: true }); }
  function menuOpen(id) {
    var s = read(), f = byId(s)[id], b = dotsOf(id); if (!f || !b) return;
    if (!menu) {
      menu = D.createElement("div"); menu.id = "plcmenu"; menu.setAttribute("role", "dialog"); D.body.appendChild(menu);
      /* close first, then act: Rename and New folder put the cursor in the tree, and the picker takes it for itself */
      menu.addEventListener("click", function (e) { var t = e.target.closest("button"); if (!t) return; var id = ui.menu; menuClose(true); onClick(e, t); menuBack(id); });
      menu.addEventListener("change", function (e) { if (!e.target.value) return; var id = ui.menu; menuClose(true); onChange(e); menuBack(id); });
      menu.addEventListener("keydown", function (e) {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); menuClose(true); return; }
        if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.target.tagName === "SELECT") return;
        var l = Array.prototype.slice.call(menu.querySelectorAll("button,select")), n = l.indexOf(D.activeElement) + (e.key === "ArrowDown" ? 1 : -1);
        e.preventDefault(); l[(n + l.length) % l.length].focus();
      });
      D.addEventListener("pointerdown", function (e) { if (ui.menu && !menu.contains(e.target) && !(e.target.closest && e.target.closest("[data-pldots]"))) menuClose(); }, true);
      D.addEventListener("focusin", function (e) { if (ui.menu && !menu.contains(e.target) && !(e.target.closest && e.target.closest("[data-pldots]"))) menuClose(); });
      D.addEventListener("scroll", function (e) { if (!ui.menu || menu.contains(e.target)) return; var b = dotsOf(ui.menu); if (!b || Math.abs(b.getBoundingClientRect().top - menuAt) > 4) menuClose(); }, true);
      W.addEventListener("resize", function () { menuClose(); });
    }
    if (ui.menu) menuClose();
    ui.menu = id; menu.innerHTML = menuHtml(s, f); menu.setAttribute("aria-label", "Options for the folder " + f.name); menu.hidden = false;
    b.setAttribute("aria-expanded", "true");
    /* to the right of the dots, or to their left where there is no room (a phone): always whole on the screen, and never on top of
       this folder's dots or another's, which a tap must still reach to close it or move it */
    var r = b.getBoundingClientRect(); menuAt = r.top;
    var w = menu.offsetWidth, h = menu.offsetHeight, vw = D.documentElement.clientWidth, x = r.right + 4;
    if (x + w > vw - 8) x = r.left - w - 4;
    menu.style.left = Math.max(8, Math.min(x, vw - w - 8)) + "px";
    menu.style.top = Math.max(8, Math.min(r.top, W.innerHeight - h - 8)) + "px";
    menu.querySelector("button").focus({ preventScroll: true });
  }
  function menuClose(back) {
    if (!ui.menu) return;
    var b = dotsOf(ui.menu); ui.menu = ""; menu.hidden = true;
    if (b) { b.setAttribute("aria-expanded", "false"); if (back) b.focus({ preventScroll: true }); }
  }
  /* is folder id inside folder top (at any depth)? */
  function under(s, id, top) { var by = byId(s), n = 0, p = by[id] ? by[id].parent : ""; while (p && n++ < 50) { if (p === top) return true; p = by[p] ? by[p].parent : ""; } return false; }

  function newFolder(parent) {
    var s = read();
    if (s.folders.length >= MAX_FOLDERS) { toast("Up to " + MAX_FOLDERS + " folders."); return; }
    if (parent && depth(s, parent) >= MAX_DEPTH) { toast("Folders go up to " + MAX_DEPTH + " deep."); return; }
    var n = 1, names = s.folders.filter(function (f) { return f.parent === (parent || ""); }).map(function (f) { return f.name; });
    while (names.indexOf("New folder" + (n > 1 ? " " + n : "")) >= 0) n++;
    var f = { id: newId(), name: "New folder" + (n > 1 ? " " + n : ""), parent: parent || "" };
    s.folders.push(f); if (parent) s.open[parent] = 1;
    if (write(s)) { ui.edit = f.id; paintTree(); }
    return f.id;
  }
  function rename(id, name) {
    if (ui.edit !== id) return;
    ui.edit = "";
    var s = read(), f = byId(s)[id], v = String(name || "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (f && v && v !== f.name) { f.name = v; write(s); }
    paintTree();
  }
  /* deleting a folder keeps its contents: its items and folders move up to the folder it was in */
  function delFolder(id, ask) {
    var s = read(), f = byId(s)[id]; if (!f) return;
    var n = Object.keys(s.of).filter(function (k) { return s.of[k].indexOf(id) >= 0; }).length + s.folders.filter(function (g) { return g.parent === id; }).length;
    var up = f.parent ? (byId(s)[f.parent] || {}).name : "My places";
    if (ask && n && !W.confirm('Delete the folder "' + f.name + '"? The ' + n + " thing" + (n === 1 ? "" : "s") + " in it move up to " + up + "; nothing saved is deleted.")) return;
    /* each reference in the folder moves up a level; one already filed up there, or in another folder, is not doubled */
    Object.keys(s.of).forEach(function (k) {
      var l = s.of[k]; if (l.indexOf(id) < 0) return;
      l = l.map(function (x) { return x === id ? f.parent : x; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
      /* a reference that went to the top while the item is still in other folders just drops */
      l = l.filter(function (x) { return x; });
      if (l.length) s.of[k] = l; else delete s.of[k];
    });
    s.folders.forEach(function (g) { if (g.parent === id) g.parent = f.parent; });
    s.folders = s.folders.filter(function (g) { return g.id !== id; }); delete s.off[id]; delete s.open[id];
    write(s); paintTree();
  }
  /* moveItem(key, to): the item sits in that folder only ("" = the top). With from: only that reference moves, the others stay. */
  function moveItem(key, fid, from) {
    var s = read(); if (!KEY_RE.test(key) || (fid && !byId(s)[fid])) return;
    var l = refs(s, key).slice();
    if (from == null) l = fid ? [fid] : [];
    else { l = l.filter(function (x) { return x !== from; }); if (fid && l.indexOf(fid) < 0) l.push(fid); }
    if (l.length) s.of[key] = l; else delete s.of[key];
    write(s); paintTree();
  }
  /* a second (third...) reference to the same item: no copy is made */
  function addRef(key, fid) {
    var s = read(); if (!KEY_RE.test(key) || !byId(s)[fid]) return false;
    var l = refs(s, key).slice(); if (l.indexOf(fid) >= 0) return true;
    if (l.length >= MAX_REFS) { toast("One item can be in up to " + MAX_REFS + " folders."); return false; }
    l.push(fid); s.of[key] = l; s.open[fid] = 1; write(s); paintTree(); return true;
  }
  function removeRef(key, fid) { var s = read(), l = refs(s, key).filter(function (x) { return x !== fid; }); if (l.length) s.of[key] = l; else delete s.of[key]; write(s); paintTree(); }
  function setColor(id, c) { var s = read(), f = byId(s)[id]; if (!f) return; if (KCOL.indexOf(c) >= 0) f.col = c; else delete f.col; write(s); paintTree(); }
  function moveFolder(id, to) {
    var s = read(), f = byId(s)[id]; if (!f || to === id || (to && (!byId(s)[to] || under(s, to, id)))) { paintTree(); return; }
    f.parent = to || ""; write(s); paintTree();
  }
  function goTo(key) {
    var x = items().filter(function (i) { return i.key === key; })[0]; if (!x) return;
    if (x.kind === "sv") { if (W.OSAP_SURVEY_GO) W.OSAP_SURVEY_GO({ id: x.id }); closeIfFull(); return; }
    if (x.kind === "dz") { if (W.OSAP_DZSO_GO) W.OSAP_DZSO_GO({ id: x.id, at: x.at, name: x.name }); closeIfFull(); return; }
    if (x.kind === "fl") {
      if (!W.OSAP_FLIGHT_GO) return; W.OSAP_FLIGHT_GO({});
      (function load(n) { if (W.OSAP_FLIGHT && W.OSAP_FLIGHT.load) W.OSAP_FLIGHT.load(x.plan); else if (n < 100) setTimeout(function () { load(n + 1); }, 100); })(0);
      closeIfFull(); return;
    }
    if (x.cc && cc() && x.cc !== cc() && !anywhere(key)) { toast(x.name + " is saved in " + String(x.cc).toUpperCase() + ". Choose that country to see it."); return; }
    var s = read();
    if (x.kind === "pt") {
      if (s.hide[key] || !refOn(s, key)) { delete s.hide[key]; showChain(s, refs(s, key)[0] || ""); write(s); }
      centreOn(x.at, Math.max(map.getZoom(), 14));
    } else if (x.kind === "ai" || x.kind === "sh" || x.kind === "ru" || x.kind === "dw") {
      if (s.hide[key] || !refOn(s, key)) { delete s.hide[key]; showChain(s, refs(s, key)[0] || ""); write(s); }
      try { var o1 = pad(); o1.maxZoom = 15; map.fitBounds(L.latLngBounds(x.pts), o1); } catch (e) {}
    } else if (x.kind === "vs") {
      if (!refOn(s, key)) { showChain(s, refs(s, key)[0] || ""); write(s); }
      if (W.OSAP_TERRAIN_ANALYSIS && W.OSAP_TERRAIN_ANALYSIS.showSaved) W.OSAP_TERRAIN_ANALYSIS.showSaved(x.id); else centreOn(x.at, Math.max(map.getZoom(), 13));
    } else if (x.kind === "rt") {
      if (!refOn(s, key)) { showChain(s, refs(s, key)[0] || ""); write(s); }
      if (!x.show) setRouteShow(x.id, true);
      var ln = Array.isArray(x.r.line) && x.r.line.length > 1 ? x.r.line : x.r.wps.map(function (w) { return [w.lat, w.lon]; });
      try { var o2 = pad(); o2.maxZoom = 15; map.fitBounds(L.latLngBounds(ln), o2); } catch (e) {}
    }
    closeIfFull();
  }
  /* a saved viewshed's own switch (the same one Map overlays > Elevation and the terrain panel show) */
  function setVsOn(id, v) {
    if (W.OSAP_TERRAIN_ANALYSIS && W.OSAP_TERRAIN_ANALYSIS.setOn) { W.OSAP_TERRAIN_ANALYSIS.setOn(id, v); return; }
    var a = arrOf(VKEY); a.forEach(function (x) { if (x && x.id === id) x.on = !!v; }); if (!jset(VKEY, a)) toast("Not saved: this browser's storage for OSAP is full."); changed();
  }
  /* the names beside the items on the map, all at once: the same switch as Map overlays > Map display (assets/osap-display.js) */
  function labBtn() {
    /* osap-display.js loads after this file: hidden until it says it is ready */
    var X = W.OSAP_DISPLAY;
    return '<button type="button" data-pl="labels"' + (X ? "" : " hidden") + ' title="Show or hide the names beside your items on the map">' + (!X || X.get("ptlab") ? "Hide labels" : "Show labels") + "</button>";
  }
  D.addEventListener("osap:labels", function () { var b = el && el.querySelector('[data-pl="labels"]'); if (b) b.outerHTML = labBtn(); });
  /* Show all ticks every folder and every item's own box; Hide all unticks every item (folders keep their boxes, so Show all
     or one item's box brings things back one at a time). Nothing is deleted either way. */
  function subsOf(s, fid) { var out = []; (function walk(id, n) { if (n > 50) return; s.folders.forEach(function (f) { if (f.parent === id) { out.push(f.id); walk(f.id, n + 1); } }); })(fid, 0); return out; }
  /* All on / All off beside a folder that holds folders (owner 28 Dec 2026, "an option to turn on all subfolders from the main
     folder"). The folder's own box still leaves an unticked sub-folder alone; this is the deliberate way to tick them all. On also
     shows the items inside that were hidden one by one; off unticks the sub-folders and leaves the folder's own things showing. */
  function setSubs(fid, on) {
    var s = read(), l = subsOf(s, fid), top = ""; if (!l.length) return;
    if (on) {
      delete s.off[fid]; top = showAbove(s, fid);
      l.forEach(function (id) { delete s.off[id]; });
      Object.keys(s.hide).forEach(function (k) { if (refs(s, k).some(function (f) { return f === fid || l.indexOf(f) >= 0; })) delete s.hide[k]; });
    } else l.forEach(function (id) { s.off[id] = 1; });
    write(s); paintTree(); applyFolder(top || fid);
  }
  function setAll(on) {
    var s = read(), all = items();
    if (on) { s.off = {}; s.hide = {}; } else all.forEach(function (x) { if (HIDE_RE.test(x.key)) s.hide[x.key] = 1; });
    var rl = routes(), rch = false; rl.forEach(function (r) { if (!!r.show !== on) { r.show = on; rch = true; } });
    if (rch && !jset(RKEY, rl)) toast("Not saved: this browser's storage for OSAP is full.");
    var vl = arrOf(VKEY), vch = false; vl.forEach(function (v) { if (v && typeof v.id === "string" && (v.on !== false) !== on) { v.on = on; vch = true; } });
    if (vch) jset(VKEY, vl);
    write(s);
    /* the terrain panel's own list and layer follow its store */
    if (vch && W.OSAP_TERRAIN_ANALYSIS && W.OSAP_TERRAIN_ANALYSIS.setOn) try { W.OSAP_TERRAIN_ANALYSIS.setOn(null); } catch (e) {}
    paintTree();
  }
  /* going to an item in a hidden folder turns that folder (and the ones above it) back on */
  /* ticking a folder inside an unticked one ticks the ones above it as well, or nothing would show; what else they hold in
     folders stays off, since only this one was asked for. Returns the highest folder it ticked */
  function showAbove(s, fid) {
    var by = byId(s), n = 0, top = "", c = by[fid];
    while (c && c.parent && by[c.parent] && n++ < 50) {
      var p = c.parent;
      if (s.off[p]) { delete s.off[p]; top = p; s.folders.forEach(function (g) { if (g.parent === p && g.id !== c.id) s.off[g.id] = 1; }); }
      c = by[p];
    }
    return top;
  }
  function showChain(s, fid) { var by = byId(s), n = 0; while (fid && by[fid] && n++ < 50) { delete s.off[fid]; fid = by[fid].parent; } }
  /* a full window hides the map: close it so the place is in view. Split view keeps it open beside the map. */
  function closeIfFull() {
    /* the side panel leaves the map in view on a wide screen; on a phone it covers most of it, so it closes */
    if (docked()) { if (W.OSAP_WORK && W.OSAP_WORK.covers && W.OSAP_WORK.covers()) close(); return; }
    if (!(W.OSAP_SPLIT && W.OSAP_SPLIT.on())) close();
  }
  /* fitBounds / setView padding so what you go to is not under the side panel */
  function pad() { var p = W.OSAP_WORK && W.OSAP_WORK.pad && docked() ? W.OSAP_WORK.pad() : [0, 0]; return { paddingTopLeft: [40 + p[0], 40], paddingBottomRight: [40, 40] }; }
  function centreOn(at, z) {
    var p = W.OSAP_WORK && W.OSAP_WORK.pad && docked() ? W.OSAP_WORK.pad()[0] : 0;
    if (!p) { map.setView(at, z); return; }
    /* put the point in the middle of the part of the map the panel leaves free */
    var c = map.unproject(map.project(L.latLng(at), z).subtract([p / 2, 0]), z);
    map.setView(c, z);
  }

  /* ---------- deleting a saved item (owner 15 Dec 2026: "need to be able to deleted these if i want") ----------
     A point, route, area, shape, ruler, drawing, viewshed, drop zone, flight plan or site survey is deleted from its own store (the
     module that made it reads that store each time and redraws on "osap:places"), and its places in folders go with it. For 10
     seconds an Undo bar at the top of the tree puts it back where it was; a point's photos are only let go once that time is up.
     Folders keep their own Delete folder (the three-dot menu, asks first, nothing inside is deleted). Map layers, data sets and reports in a
     folder are references: "Take out of this folder" removes them, never the layer itself. */
  var STORE = { pt: "osap-atak-pts", rt: RKEY, dz: "osap-dz", fl: FKEY, ai: AKEY, sh: SKEY, ru: UKEY, dw: DWKEY, vs: VKEY, sv: SVKEY }, UNDO_MS = 10000, gone = null;
  var BIN = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';
  function storeTold(kind) { if (kind === "rt") D.dispatchEvent(new Event("osap:routes")); }
  function delItem(key) {
    var m = /^([a-z]{2}):([\w-]{1,60})$/.exec(String(key || "")); if (!m || !STORE[m[1]]) return false;
    var kind = m[1], id = m[2], sk = STORE[kind], arr = jget(sk, []);
    if (!Array.isArray(arr)) return false;
    var at = -1; arr.forEach(function (r, i) { if (at < 0 && r && r.id === id) at = i; });
    if (at < 0) return false;
    var x = items().filter(function (i) { return i.key === key; })[0];
    endUndo();
    var rec = arr[at], left = arr.slice(0, at).concat(arr.slice(at + 1));
    if (!jset(sk, left)) { toast("Not deleted: this browser would not save the change."); return false; }
    var s = read();
    gone = { key: key, kind: kind, id: id, sk: sk, at: at, rec: rec, name: (x && x.name) || KIND[kind], of: s.of[key] ? s.of[key].slice() : null, hide: !!s.hide[key] };
    delete s.of[key]; delete s.hide[key];
    write(s); storeTold(kind); paintTree();
    gone.timer = setTimeout(endUndo, UNDO_MS);
    return true;
  }
  /* the undo time is up (or another item is deleted): the deletion stands */
  function endUndo() {
    if (!gone) return; clearTimeout(gone.timer); var g = gone; gone = null;
    if (g.kind === "pt" && W.OSAP_POINTS && W.OSAP_POINTS.forget) W.OSAP_POINTS.forget(g.id);
    paintTree();
  }
  function undoDel() {
    if (!gone) return false; clearTimeout(gone.timer); var g = gone; gone = null;
    var arr = jget(g.sk, []); if (!Array.isArray(arr)) arr = [];
    if (!arr.some(function (r) { return r && r.id === g.id; })) { arr.splice(Math.min(g.at, arr.length), 0, g.rec); jset(g.sk, arr); }
    var s = read(); if (g.of) s.of[g.key] = g.of; if (g.hide) s.hide[g.key] = 1;
    write(s); storeTold(g.kind); paintTree(); toast(g.name + " is back.");
    return true;
  }

  function folderAct(k, v) {
    if (v === "ren") { ui.edit = k; paintTree(); }
    else if (v === "del") delFolder(k, true);
    else if (/^mv:/.test(v)) moveFolder(k, v.slice(3));
    else if (/^col:/.test(v)) setColor(k, v.slice(4));
  }
  function onClick(e, from) {
    var b = from || e.target.closest("button"); if (!b || (!from && !el.contains(b))) return;
    var k;
    if ((k = b.getAttribute("data-pldots")) != null) { if (ui.menu === k) menuClose(true); else menuOpen(k); return; }
    if ((k = b.getAttribute("data-plact")) != null) { folderAct(k, b.getAttribute("data-plv") || ""); return; }
    if ((k = b.getAttribute("data-pl")) === "close") close();
    else if (k === "newf") newFolder(b.getAttribute("data-fid") || "");
    else if (k === "all1" || k === "all0") setAll(k === "all1");
    else if (k === "labels") W.OSAP_DISPLAY.set("ptlab", !W.OSAP_DISPLAY.get("ptlab"));
    else if (k === "xkml" || k === "xjson") { exportTree(k === "xjson" ? "json" : "kml"); say((k === "xjson" ? "JSON" : "KML") + " saved to your downloads."); }
    else if ((k = b.getAttribute("data-plsubs")) != null) setSubs(k, b.getAttribute("data-plto") === "1");
    else if ((k = b.getAttribute("data-plfold")) != null) { var s = read(); if (s.open[k]) delete s.open[k]; else s.open[k] = 1; jset(KEY, pack(s)); paintTree(); }
    else if ((k = b.getAttribute("data-plgo")) != null) goTo(k);
    else if ((k = b.getAttribute("data-pldel")) != null) delItem(k);
    else if (b.hasAttribute("data-plundo")) undoDel();
    else if ((k = b.getAttribute("data-pladd")) != null) addOpen(k);
    else if ((k = b.getAttribute("data-plrp")) != null) { if (W.OSAP_WORK && W.OSAP_WORK.openKey) W.OSAP_WORK.openKey(k); }
    else if ((k = b.getAttribute("data-plar")) != null) { if (W.OSAP_ARCHIVE && W.OSAP_ARCHIVE.openFiled) W.OSAP_ARCHIVE.openFiled(k); }
  }
  function say(m) { var p = el && el.querySelector(".plmsg"); if (p) p.textContent = m || ""; if (m) toast(m); }
  function onChange(e) {
    var t = e.target, k, s;
    if (t.hasAttribute && t.hasAttribute("data-plimp")) { var fl = t.files && t.files[0]; t.value = ""; importTree(fl).then(function (m) { paintTree(); say(m); }); return; }
    if ((k = t.getAttribute("data-plf")) != null) { s = read(); if (t.checked) delete s.off[k]; else s.off[k] = 1; var top = t.checked ? showAbove(s, k) : ""; write(s); paintTree(); applyFolder(top || k); }
    else if ((k = t.getAttribute("data-pli")) != null) {
      /* ticking a layer in a folder that is not ticked ticks the folder too, or nothing would show */
      if (/^(ly|ds):/.test(k) && t.checked && (s = read(), !folderOn(s, t.getAttribute("data-plin") || ""))) { showChain(s, t.getAttribute("data-plin")); write(s); }
      if (REF_RE.test(k)) { var rx = refItems().filter(function (x) { return x.key === k; })[0]; if (rx) setRef(rx, t.checked, t.getAttribute("data-plin") || ""); paintSoon(); return; }
      if (/^rt:/.test(k)) { setRouteShow(k.slice(3), t.checked); paintTree(); return; }
      if (/^vs:/.test(k)) { setVsOn(k.slice(3), t.checked); paintTree(); return; }
      s = read(); if (t.checked) delete s.hide[k]; else s.hide[k] = 1; write(s); paintTree();
    }
    else if ((k = t.getAttribute("data-plmv")) != null) {
      var mv = t.value, from = t.getAttribute("data-plfrom") || "";
      if (/^add:/.test(mv)) addRef(k, mv.slice(4)); else if (mv === "rm:") removeRef(k, from); else moveItem(k, mv, from);
    }
    else if ((k = t.getAttribute("data-plact")) != null) {
      folderAct(k, t.value);
    }
  }
  /* My places opens in the My work side panel when it is there (Point menu, Route > Saved routes, Overlays > Your marks,
     Save to folder's "Open My places") */
  /* the desktop layout (assets/osap-desk.js) holds the tree in its own column on the left of the page */
  function desk() { return !!(W.OSAP_DESK && W.OSAP_DESK.on && W.OSAP_DESK.on() && el && el.closest && el.closest("#deskl")); }
  function open() {
    /* every door into My places (Draw card, Point menu, Overlays > Your marks, Route > Saved routes, Save to folder) asks here */
    if (W.OSAP_TIER && W.OSAP_TIER.tool && !W.OSAP_TIER.tool("mine")) return;
    if (W.OSAP_DESK && W.OSAP_DESK.on && W.OSAP_DESK.on()) { W.OSAP_DESK.show("tree"); if (el) { ui.edit = ""; paint(); } return; }
    if (W.OSAP_WORK && W.OSAP_WORK.dock) { W.OSAP_WORK.dock("places"); return; }
    ensure(); ui.edit = ""; el.hidden = false; paint(); var x = el.querySelector("[data-pl=close]"); if (x) x.focus({ preventScroll: true });
  }
  function close() { ui.edit = ""; if (desk()) return; if (docked()) { if (W.OSAP_WORK && W.OSAP_WORK.undock) W.OSAP_WORK.undock(); return; } if (el) el.hidden = true; }
  function isOpen() { if (desk()) return W.OSAP_DESK.shown("tree"); return docked() ? !!(W.OSAP_WORK && W.OSAP_WORK.sectionOpen && W.OSAP_WORK.sectionOpen("places")) : !!el && !el.hidden; }
  /* how many things are saved here (this country and others), for the My work panel's section title */
  function count() { try { return items().length; } catch (e) { return null; } }
  /* the other tools changed what is saved: list it again */
  ["osap:points", "osap:routes", "osap:rulers", "osap:draw"].forEach(function (ev) { D.addEventListener(ev, function () { if (ev === "osap:routes") drawRoutes(); if (isOpen() && !ui.edit) paintTree(); }); });
  if (W.OSAP_DZ && W.OSAP_DZ.on) W.OSAP_DZ.on(function () { if (isOpen() && !ui.edit) paintTree(); });
  /* a filed layer or data set switched anywhere else (Map overlays, Weather, the Data sets list): its box here follows */
  D.addEventListener("change", function (e) { var t = e.target; if (t && t.closest && t.type === "checkbox" && !t.closest("#plc") && t.closest("#ml-panel,#ml-extra,#ml-wx,#ml-ds")) paintSoon(); });
  (function dsHook(n) { if (W.OSAP_DATASETS && W.OSAP_DATASETS.onChange) W.OSAP_DATASETS.onChange(paintSoon); else if (n < 100) setTimeout(function () { dsHook(n + 1); }, 300); })(0);
  W.addEventListener("storage", function (e) { if (e.key === KEY || e.key === RKEY || e.key === AKEY || e.key === SKEY || e.key === VKEY || e.key === UKEY || e.key === DWKEY) { changed(); if (isOpen() && !ui.edit) paintTree(); } });


  /* ---------- the whole tree out and in: KML (Google Earth, ATAK, ArcGIS) and JSON (references only) ---------- */
  var TREE_SCHEMA = "osap-places-tree/1", MAX_TREE_FILE = 10 * 1048576;
  function xesc(t) { return esc(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ""); }
  function isLL(q) { return Array.isArray(q) && isFinite(q[0]) && isFinite(q[1]) && Math.abs(q[0]) <= 90 && Math.abs(q[1]) <= 180; }
  /* an item's shape for KML: [{ g: "Point" | "LineString" | "Polygon", P: [[lat, lon], ...], col }] */
  function geomOf(x) {
    var o = [];
    function pt(a) { if (isLL(a)) o.push({ g: "Point", P: [a] }); }
    if (x.kind === "pt" || x.kind === "vs" || x.kind === "sv" || x.kind === "fl") pt(x.at);
    else if (x.kind === "dz") pt(Array.isArray(x.at) ? x.at : x.at && [x.at.lat, x.at.lon]);
    else if (x.kind === "rt") { var ln = Array.isArray(x.r.line) && x.r.line.length > 1 ? x.r.line : x.r.wps.map(function (w) { return [w.lat, w.lon]; }); ln = ln.filter(isLL); if (ln.length > 1) o.push({ g: "LineString", P: ln, col: x.color }); }
    else if (x.kind === "ai" || x.kind === "sh") { var P = x.pts.filter(isLL); if (P.length > (x.line ? 1 : 2)) o.push({ g: x.line ? "LineString" : "Polygon", P: P }); }
    else if (x.kind === "ru") { var R = x.pts.filter(isLL); if (R.length > 1) o.push({ g: "LineString", P: R, col: x.color }); }
    else if (x.kind === "dw" && W.OSAP_DRAW) {
      var rec = W.OSAP_DRAW.all().filter(function (r) { return r.id === x.id; })[0];
      if (rec) try { W.OSAP_DRAW.features(rec).forEach(function (f) { var Q = (f.P || []).filter(isLL); if (Q.length && /^(Point|LineString|Polygon)$/.test(f.g)) o.push({ g: f.g, P: Q, col: f.col }); }); } catch (e) {}
    }
    return o;
  }
  function kcol(h, a) { return W.OSAP_WS && W.OSAP_WS.kHex ? W.OSAP_WS.kHex(h, a) : "ff0c59e8"; }
  function lls(P, ring) { var o = P.map(function (p) { return (+p[1]).toFixed(6) + "," + (+p[0]).toFixed(6) + ",0"; }); if (ring && P.length) o.push(o[0]); return o.join(" "); }
  function kmlGeom(g) {
    return g.g === "Point" ? "<Point><coordinates>" + lls(g.P) + "</coordinates></Point>" : g.g === "LineString" ? "<LineString><tessellate>1</tessellate><coordinates>" + lls(g.P) + "</coordinates></LineString>"
      : "<Polygon><outerBoundaryIs><LinearRing><coordinates>" + lls(g.P, true) + "</coordinates></LinearRing></outerBoundaryIs></Polygon>";
  }
  function kstyle(c) { return "<IconStyle><color>" + kcol(c) + "</color></IconStyle><LineStyle><color>" + kcol(c) + "</color><width>3</width></LineStyle><PolyStyle><color>" + kcol(c, 0.2) + "</color></PolyStyle>"; }
  /* the KML: one Folder per folder, nested as in My places; an item in several folders is a Placemark in each (KML has no
     references), all carrying the same osap_key so OSAP files them as one item again on import */
  function treeKml(name) {
    var s = read(), all = items(), inF = {}, styles = "";
    all.forEach(function (x) { var l = refs(s, x.key); (l.length ? l : [""]).forEach(function (f) { (inF[f] = inF[f] || []).push(x); }); });
    s.folders.forEach(function (f) { if (f.col) styles += '<Style id="plc-' + f.id + '">' + kstyle(f.col) + "</Style>"; });
    function pm(x, fid) {
      var G = geomOf(x); if (!G.length) return "";
      var fc = fid ? folderCol(s, fid) : "", own = x.color && /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : x.kind === "pt" && /([0-9a-f]{6})$/.exec(x.sym || "") ? "#" + /([0-9a-f]{6})$/.exec(x.sym)[1] : "";
      var src = fc ? s.folders.filter(function (f) { return f.col === fc && (f.id === fid || under(s, fid, f.id)); })[0] : null;
      var vis = HIDE_RE.test(x.key) ? !s.hide[x.key] : x.kind === "rt" ? x.show : x.kind === "vs" ? x.on : true;
      return "<Placemark><name>" + xesc(x.name) + "</name><visibility>" + (vis ? 1 : 0) + "</visibility>" +
        "<description>" + xesc((KIND[x.kind] || "Item") + " saved in AXIOM OSAP. The analyst's own planning mark, not a report." + (x.cc ? " Country: " + String(x.cc).toUpperCase() + "." : "")) + "</description>" +
        (src ? "<styleUrl>#plc-" + src.id + "</styleUrl>" : own ? "<Style>" + kstyle(own) + "</Style>" : "") +
        '<ExtendedData><Data name="osap_key"><value>' + xesc(x.key) + '</value></Data><Data name="osap_kind"><value>' + xesc(x.kind) + "</value></Data></ExtendedData>" +
        (G.length === 1 ? kmlGeom(G[0]) : "<MultiGeometry>" + G.map(kmlGeom).join("") + "</MultiGeometry>") + "</Placemark>";
    }
    function level(fid) {
      return s.folders.filter(function (f) { return f.parent === fid; }).sort(byName).map(function (f) {
        return '<Folder id="' + f.id + '"><name>' + xesc(f.name) + "</name><visibility>" + (s.off[f.id] ? 0 : 1) + "</visibility><open>" + (s.open[f.id] ? 1 : 0) + "</open>" + level(f.id) + "</Folder>";
      }).join("") + (inF[fid] || []).map(function (x) { return pm(x, fid); }).join("");
    }
    return '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>' + xesc(name) + "</name><open>1</open>" +
      "<description>" + xesc("AXIOM OSAP My places, exported " + new Date().toISOString().slice(0, 16) + "Z. The analyst's own marks in their folders, not reports or evidence.") + "</description>" +
      styles + level("") + "</Document></kml>\n";
  }
  /* the JSON: the tree and which items sit where, never the items' geodata (that stays in each tool's own store) */
  function treeJson() {
    var s = read(), all = items();
    return { schema: TREE_SCHEMA, exported_utc: new Date().toISOString(), workspace: W.OSAP_WS && W.OSAP_WS.active ? (W.OSAP_WS.active() || {}).name || "" : "",
      note: "References only: each item stays one record in its own OSAP store. Import on a device with the same workspace to restore the folders.",
      folders: s.folders.map(function (f) { var o = { id: f.id, name: f.name, parent: f.parent }; if (f.col) o.col = f.col; if (s.off[f.id]) o.off = true; if (s.open[f.id]) o.open = true; return o; }),
      refs: noLocked(pack(s).of, all), hide: Object.keys(s.hide),
      items: all.filter(function (x) { return !x.locked; }).map(function (x) { return { key: x.key, kind: x.kind, name: x.name }; }) };
  }
  /* an owner-only layer is never written to a file: the export leaves its reference out */
  function noLocked(of, all) {
    var lk = {}; all.forEach(function (x) { if (x.locked) lk[x.key] = 1; });
    layerRows().forEach(function (x) { if (x.locked) lk[x.key] = 1; });
    var o = {}; Object.keys(of).forEach(function (k) { if (!lk[k] && !LY_LOCKED_KEY.test(k)) o[k] = of[k]; }); return o;
  }
  function wsName() { var n = W.OSAP_WS && W.OSAP_WS.active ? (W.OSAP_WS.active() || {}).name : ""; return n || "My places"; }
  function fname(n) { return String(n || "places").replace(/[^A-Za-z0-9 _-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 40) || "places"; }
  function download(name, text, type) {
    var u = URL.createObjectURL(new Blob([text], { type: type })), a = D.createElement("a"); a.href = u; a.download = name; D.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(u); }, 30000);
  }
  function exportTree(fmt) {
    var base = "osap-my-places-" + fname(wsName()) + "-" + new Date().toISOString().slice(0, 10);
    if (fmt === "json") download(base + ".json", JSON.stringify(treeJson(), null, 1), "application/json");
    else download(base + ".kml", treeKml("My places, " + wsName()), "application/vnd.google-earth.kml+xml");
  }
  /* a folder for a path of names under parent, made when missing (same name at the same level = the same folder) */
  function folderFor(s, parent, name, made) {
    var f = s.folders.filter(function (g) { return g.parent === parent && g.name === name; })[0];
    if (f) return f.id;
    if (s.folders.length >= MAX_FOLDERS || (parent && depth(s, parent) >= MAX_DEPTH)) return parent;
    f = { id: newId() + (made.n++).toString(36), name: name, parent: parent }; s.folders.push(f); return f.id;
  }
  function fileRef(s, key, fid) { if (!fid) return; var l = refs(s, key).slice(); if (l.indexOf(fid) < 0 && l.length < MAX_REFS) l.push(fid); s.of[key] = l; }
  /* JSON in: folders merged by id (this device's copy of a folder wins), references filed only for items this device has */
  function importJson(o) {
    if (!o || o.schema !== TREE_SCHEMA || !Array.isArray(o.folders)) throw new Error("This is not an OSAP My places tree file.");
    var s = read(), by = byId(s), have = {}, nf = 0, nr = 0, miss = 0;
    items().forEach(function (x) { have[x.key] = 1; });
    var inc = o.folders.filter(function (f) { return f && /^f[a-z0-9]{4,24}$/.test(f.id || ""); }).slice(0, MAX_FOLDERS);
    var ids = {}; inc.forEach(function (f) { ids[f.id] = f; });
    /* parents first, so depth can be checked as they come in */
    var placed = {}, guard = 0;
    while (inc.some(function (f) { return !placed[f.id]; }) && guard++ < MAX_DEPTH + 5) inc.forEach(function (f) {
      if (placed[f.id]) return;
      var par = typeof f.parent === "string" && ids[f.parent] ? f.parent : "";
      if (par && !placed[par]) return;
      placed[f.id] = 1;
      if (by[f.id]) return;
      if (s.folders.length >= MAX_FOLDERS) return;
      if (par && !by[par]) par = "";
      if (par && depth(s, par) >= MAX_DEPTH) par = by[par] ? by[par].parent : "";
      var g = { id: f.id, name: clip(f.name, 60) || "Folder", parent: par }; if (KCOL.indexOf(f.col) >= 0) g.col = f.col;
      s.folders.push(g); by[g.id] = g; nf++;
      if (f.off) s.off[g.id] = 1; if (f.open) s.open[g.id] = 1;
    });
    var R = obj(o.refs);
    Object.keys(R).forEach(function (k) {
      if (!KEY_RE.test(k)) return;
      /* a map layer, data set or report reference is filed as it comes: it lists once that layer, set or report is on this page */
      if (!have[k] && !REF_RE.test(k)) { miss++; return; }
      (Array.isArray(R[k]) ? R[k] : [R[k]]).forEach(function (f) { if (typeof f === "string" && by[f] && refs(s, k).indexOf(f) < 0) { fileRef(s, k, f); nr++; } });
    });
    (Array.isArray(o.hide) ? o.hide : []).forEach(function (k) { if (HIDE_RE.test(k) && have[k]) s.hide[k] = 1; });
    if (!write(s)) throw new Error("this browser's storage for OSAP is full, so nothing was changed.");
    return "Tree imported: " + nf + " folder" + (nf === 1 ? "" : "s") + " added, " + nr + " item" + (nr === 1 ? "" : "s") + " filed" + (miss ? ". " + miss + " item" + (miss === 1 ? " is" : "s are") + " not on this device and were left out (import its workspace first)" : "") + ". Nothing was copied.";
  }
  /* KML in: its Folders become folders under one named after the file; a Placemark OSAP exported (osap_key) for an item this
     device has is filed, not copied; the rest come in as new points and imported shapes (assets/osap-ws.js) in their folder */
  function importKmlTree(text, file) {
    if (!W.OSAP_WS || !W.OSAP_WS.parseKml || !W.OSAP_WS.addParsed) throw new Error("KML import is not available on this page.");
    var R = W.OSAP_WS.parseKml(text, file), s = read(), have = {}, made = { n: 0 }, nr = 0, newP = [], newS = [], dest = [], seen = {};
    items().forEach(function (x) { have[x.key] = 1; });
    var top = folderFor(s, "", clip(String(file || "Imported").replace(/\.kml$/i, ""), 60) || "Imported", made);
    function fid(path) {
      var f = top;
      (path || []).slice(0, MAX_DEPTH - 1).forEach(function (p) { var n = folderFor(s, f, p.name, made); if (n !== f && !p.vis) s.off[n] = 1; f = n; });
      return f;
    }
    function one(x, kind, list) {
      var f = fid(x._fp), k = x._key;
      if (k && have[k]) { if (refs(s, k).indexOf(f) < 0) { fileRef(s, k, f); nr++; } return; }
      /* the same exported item in several folders: one new copy, filed in each */
      if (k && seen[k]) { seen[k].f.push(f); return; }
      var d = { x: x, kind: kind, f: [f] }; if (k) seen[k] = d; list.push(x); dest.push(d);
    }
    R.pts.forEach(function (x) { one(x, "pt", newP); });
    R.shapes.forEach(function (x) { one(x, "sh", newS); });
    if (!write(s)) throw new Error("this browser's storage for OSAP is full, so nothing was changed.");
    var got = W.OSAP_WS.addParsed(newP, newS), kept = {};
    got.pts.concat(got.shapes).forEach(function (x) { kept[x.id] = 1; });
    s = read();
    dest.forEach(function (d) {
      if (!kept[d.x.id]) return;
      var key = d.kind + ":" + d.x.id; d.f.forEach(function (f) { fileRef(s, key, f); });
      if (d.x._vis === false) s.hide[key] = 1;
    });
    var by = byId(s); if (by[top]) s.open[top] = 1;
    if (!write(s)) throw new Error("the items came in but this browser's storage for OSAP is full, so they could not be filed in folders.");
    D.dispatchEvent(new Event("osap:points"));
    var nNew = got.pts.length + got.shapes.length, left = newP.length + newS.length - nNew;
    return "Imported " + file + " into My places: " + nNew + " new item" + (nNew === 1 ? "" : "s") + (nr ? ", " + nr + " already here filed (not copied)" : "") + (left ? ", " + left + " left out (saved items are full)" : "") + (R.skipped ? ", " + R.skipped + " without a usable location skipped" : "") + ".";
  }
  function importTree(file) {
    if (!file) return Promise.resolve("");
    if (file.size > MAX_TREE_FILE) return Promise.resolve("That file is over 10 MB.");
    return file.text().then(function (t) {
      if (/\.json$/i.test(file.name) || /^\s*\{/.test(t)) { var o; try { o = JSON.parse(t); } catch (e) { throw new Error("This JSON file could not be read."); } return importJson(o); }
      return importKmlTree(t, clip(file.name, 80));
    }).catch(function (e) { return "Not imported: " + ((e && e.message) || "the file could not be read."); });
  }

  /* ---------- Save to folder: map items OSAP made (a medical plan's hospitals and routes, landing zone candidates) ----------
     (owner 2026-10-31: "if I made a folder called med plan, can I save all the routes and places in that folder for quick
     reference later?") The tool hands over a set: { title, tool, note, items: [{ type: "pt", name, lat, lon, sym, note } |
     { type: "rt", name, line: [[lat, lon], ...], note }] }. Saving keeps a COPY as the analyst's own saved point or saved route
     (the same stores Point and Route use, so it shows, routes, exports and moves with the workspace like anything saved by
     hand), filed in the folder chosen. Each copy keeps where it came from: from { tool, title, at } and a note that carries the
     tool's own caveat (an automatic draft from open data stays marked as one). It is a snapshot: rebuilding the plan later
     does not change it, and deleting it does not touch the plan. */
  var PKEY = "osap-atak-pts", MAX_PTS = 500, MAX_RTS = 100, sv = null, svSet = null;
  function clip(t, n) { return String(t == null ? "" : t).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n); }
  function okLL(a, b) { return isFinite(a) && isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180; }
  function rid(p) { var b = new Uint8Array(4); crypto.getRandomValues(b); return p + Date.now().toString(36) + Array.prototype.map.call(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }
  /* only well-formed items, at most 60 */
  function cleanSet(o) {
    o = obj(o);
    var its = (Array.isArray(o.items) ? o.items : []).map(function (x) {
      if (!x || typeof x !== "object") return null;
      if (x.type === "pt" && okLL(+x.lat, +x.lon)) return { type: "pt", name: clip(x.name, 80) || "Point", lat: +(+x.lat).toFixed(6), lon: +(+x.lon).toFixed(6), sym: typeof x.sym === "string" ? x.sym.slice(0, 40) : "", note: clip(x.note, 900) };
      if (x.type === "rt" && Array.isArray(x.line)) {
        var ln = x.line.filter(function (q) { return Array.isArray(q) && okLL(+q[0], +q[1]); }).map(function (q) { return [+(+q[0]).toFixed(6), +(+q[1]).toFixed(6)]; });
        if (ln.length > 4000) { var st = Math.ceil(ln.length / 4000); ln = ln.filter(function (q, i) { return i % st === 0 || i === ln.length - 1; }); }
        if (ln.length >= 2) return { type: "rt", name: clip(x.name, 60) || "Route", line: ln, note: clip(x.note, 900), m: isFinite(x.m) ? +x.m : undefined, s: isFinite(x.s) ? +x.s : undefined };
      }
      return null;
    }).filter(Boolean).slice(0, 60);
    return { title: clip(o.title, 60) || "Saved from OSAP", tool: clip(o.tool, 24) || "osap", note: clip(o.note, 600), items: its };
  }
  /* -> { folder, pts, rts, left } ; folder: an existing folder id, or { name, parent } for a new one */
  function saveSet(set, folder, pick) {
    set = cleanSet(set); var at = new Date().toISOString(), here = cc(), from = { tool: set.tool, title: set.title, at: at };
    var s = read(), fid = "";
    if (folder && typeof folder === "object") {
      if (s.folders.length >= MAX_FOLDERS) return { err: "Up to " + MAX_FOLDERS + " folders." };
      var par = folder.parent && byId(s)[folder.parent] && depth(s, folder.parent) < MAX_DEPTH ? folder.parent : "";
      fid = newId(); s.folders.push({ id: fid, name: clip(folder.name, 60) || set.title, parent: par }); if (par) s.open[par] = 1;
    } else if (typeof folder === "string" && byId(s)[folder]) fid = folder;
    var P = jget(PKEY, []); P = Array.isArray(P) ? P : [];
    var R = routes(), nP = 0, nR = 0, left = 0, cols = 0;
    set.items.forEach(function (x, i) {
      if (pick && !pick[i]) return;
      var note = [x.note, set.note].filter(Boolean).join("\n").slice(0, 1000);
      if (x.type === "pt") {
        if (P.length >= MAX_PTS) { left++; return; }
        var p = { id: rid("p"), cc: here, lat: x.lat, lon: x.lon, n: x.name, t: Date.now(), note: note, from: from };
        if (x.sym) p.sym = x.sym;
        P.push(p); if (fid) s.of["pt:" + p.id] = [fid]; nP++;
      } else {
        if (R.length >= MAX_RTS) { left++; return; }
        var a = x.line[0], b = x.line[x.line.length - 1];
        var r = { id: rid("rt-"), name: x.name, cc: here, mode: "car", wps: [{ lat: a[0], lon: a[1] }, { lat: b[0], lon: b[1] }], line: x.line, m: x.m, s: x.s,
          saved: at, show: true, color: KCOL[(R.length + cols++) % KCOL.length], note: note, from: from };
        R.push(r); if (fid) s.of["rt:" + r.id] = [fid]; nR++;
      }
    });
    if (nP && !jset(PKEY, P)) return { err: "Not saved: this browser's storage for OSAP is full." };
    if (nR && !jset(RKEY, R)) return { err: "Not saved: this browser's storage for OSAP is full." };
    if (fid) delete s.off[fid];
    write(s);
    if (nP) D.dispatchEvent(new Event("osap:points"));
    if (nR) D.dispatchEvent(new Event("osap:routes"));
    return { folder: fid, pts: nP, rts: nR, left: left };
  }
  /* ---------- Add layers: put map layers, data sets and saved reports in a folder ---------- */
  var addEl = null, addUi = { fid: "", q: "" };
  function addChoices() {
    var out = [];
    dataSets().forEach(function (x) { out.push({ key: "ds:" + x.id, name: x.name, group: "Data sets", on: !!x.on }); });
    layerRows().forEach(function (x) { if (!x.el.disabled) out.push({ key: x.key, name: x.name, group: x.section, on: !!x.el.checked, locked: x.locked }); });
    savedReports().forEach(function (x) { out.push({ key: x.key, name: x.name, group: "Saved reports and notes" }); });
    return out;
  }
  function addOpen(fid) {
    var s = read();
    if (!s.folders.length) {
      var f = { id: newId(), name: "My layers", parent: "" }; s.folders.push(f); s.open[f.id] = 1; write(s); fid = f.id;
    }
    if (!fid || !byId(s)[fid]) fid = (byId(s)[addUi.fid] ? addUi.fid : s.folders.slice().sort(byName)[0].id);
    addUi.fid = fid; addUi.q = "";
    if (!addEl) {
      addEl = D.createElement("div"); addEl.id = "plcadd"; addEl.setAttribute("role", "dialog"); addEl.setAttribute("aria-modal", "true"); addEl.setAttribute("aria-labelledby", "plcadd-h");
      addEl.innerHTML = '<div class="cbox"><div class="chead"><h2 id="plcadd-h">Add to a folder</h2><button type="button" data-pla-x>Done</button></div>' +
        '<p class="obs">Tick what this folder should hold. The folder\'s box then turns all of them on or off together. Nothing is copied: each layer, data set and report stays where it is and keeps its own switch.</p>' +
        '<div class="plabar"><select data-pla-f aria-label="Folder"></select></div>' +
        '<div class="plabar"><input type="search" data-pla-q placeholder="Find a layer, data set or report" aria-label="Find a layer, data set or report"><button type="button" class="pri" data-pla-now title="Put every layer and data set that is on the map now in this folder">Add what is on now</button></div>' +
        '<p class="obs plamsg" role="status" aria-live="polite"></p><div class="plalist"></div></div>';
      D.body.appendChild(addEl);
      addEl.addEventListener("click", function (e) {
        if (e.target === addEl || (e.target.closest && e.target.closest("[data-pla-x]"))) { addClose(); return; }
        if (e.target.closest && e.target.closest("[data-pla-now]")) {
          var n = 0; addChoices().forEach(function (x) { if (x.on && refs(read(), x.key).indexOf(addUi.fid) < 0 && addRef(x.key, addUi.fid)) n++; });
          addMsg(n ? n + " added." : "Everything on the map is already in this folder."); addPaint();
        }
      });
      addEl.addEventListener("change", function (e) {
        var t = e.target, k;
        if (t.hasAttribute("data-pla-f")) { addUi.fid = t.value; addPaint(); return; }
        if ((k = t.getAttribute("data-pla")) != null) { if (t.checked) addRef(k, addUi.fid); else removeRef(k, addUi.fid); addMsg(""); }
      });
      addEl.addEventListener("input", function (e) { if (e.target.hasAttribute("data-pla-q")) { addUi.q = e.target.value.trim().toLowerCase().slice(0, 60); addFilter(); } });
      addEl.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.stopPropagation(); addClose(); } });
    }
    addEl.querySelector("[data-pla-q]").value = "";
    addEl.hidden = false; addMsg(""); addPaint();
    addEl.querySelector("[data-pla-q]").focus({ preventScroll: true });
  }
  function addMsg(m) { var p = addEl && addEl.querySelector(".plamsg"); if (p) p.textContent = m || ""; }
  function addClose() { if (addEl) addEl.hidden = true; paintSoon(); }
  function addPaint() {
    var s = read(), sel = addEl.querySelector("[data-pla-f]"), groups = [], by = {};
    sel.innerHTML = folderOpts(s, addUi.fid).replace(/<option value=""[^>]*>[^<]*<\/option>/, "");
    addChoices().forEach(function (x) { if (!by[x.group]) { by[x.group] = []; groups.push(x.group); } by[x.group].push(x); });
    addEl.querySelector(".plalist").innerHTML = groups.length ? groups.map(function (g) {
      return '<div class="plagrp"><div class="plag">' + esc(g) + "</div>" + by[g].map(function (x) {
        return '<label class="plar"' + (x.locked ? " data-osap-locked" : "") + ' data-plan="' + esc((x.name + " " + g).toLowerCase()) + '"><input type="checkbox" data-pla="' + esc(x.key) + '"' + (refs(s, x.key).indexOf(addUi.fid) >= 0 ? " checked" : "") + ">" +
          "<span>" + esc(x.name) + "</span>" + (x.on ? '<span class="plon">on now</span>' : "") + "</label>";
      }).join("") + "</div>";
    }).join("") : '<p class="obs" style="padding:8px 10px">The map layers are still loading.</p>';
    addFilter();
  }
  function addFilter() {
    var q = addUi.q;
    Array.prototype.forEach.call(addEl.querySelectorAll(".plagrp"), function (g) {
      var any = false;
      Array.prototype.forEach.call(g.querySelectorAll("label.plar"), function (r) { var hit = !q || r.getAttribute("data-plan").indexOf(q) >= 0; r.hidden = !hit; if (hit) any = true; });
      g.hidden = !any;
    });
  }

  /* the small window: which folder (a new one named after the set, or one already made) and which items */
  function saveTo(set) {
    svSet = cleanSet(set);
    if (!svSet.items.length) { toast("Nothing to save yet."); return; }
    ensure();
    if (!sv) {
      sv = D.createElement("div"); sv.id = "plcsv"; sv.hidden = true; sv.setAttribute("role", "dialog"); sv.setAttribute("aria-labelledby", "plcsv-h");
      D.body.appendChild(sv);
      sv.addEventListener("click", function (e) {
        if (e.target === sv) { sv.hidden = true; return; }
        var b = e.target.closest("button[data-sv]"); if (!b) return;
        var k = b.getAttribute("data-sv");
        if (k === "x") { sv.hidden = true; return; }
        if (k === "save") {
          var sel = sv.querySelector("#plcsv-f").value, nm = sv.querySelector("#plcsv-n").value, pick = {};
          sv.querySelectorAll("[data-svi]").forEach(function (c) { pick[+c.getAttribute("data-svi")] = c.checked; });
          var r = saveSet(svSet, sel === "new" ? { name: nm, parent: "" } : sel.slice(4) ? sel.slice(4) : "", pick);
          if (r.err) { toast(r.err); return; }
          sv.hidden = true;
          var f = r.folder ? byId(read())[r.folder] : null;
          toast("Saved " + [r.pts ? r.pts + " point" + (r.pts === 1 ? "" : "s") : "", r.rts ? r.rts + " route" + (r.rts === 1 ? "" : "s") : ""].filter(Boolean).join(" and ") + " to " + (f ? f.name : "My places") + (r.left ? ". " + r.left + " left out: saved items are full." : ""));
        }
        if (k === "places") { sv.hidden = true; open(); }
      });
      sv.addEventListener("change", function (e) { if (e.target.id === "plcsv-f") sv.querySelector("#plcsv-nw").hidden = e.target.value !== "new"; });
      sv.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.stopPropagation(); sv.hidden = true; } });
    }
    var s = read(), n = { pt: 0, rt: 0 }; svSet.items.forEach(function (x) { n[x.type]++; });
    sv.innerHTML = '<div class="cbox"><div class="chead"><h2 id="plcsv-h">Save to My places</h2><button type="button" data-sv="x">Close</button></div>' +
      '<p class="obs">Keeps a copy of ' + [n.pt ? n.pt + " place" + (n.pt === 1 ? "" : "s") : "", n.rt ? n.rt + " route" + (n.rt === 1 ? "" : "s") : ""].filter(Boolean).join(" and ") + " from " + esc(svSet.title) + " as your own saved points and routes, in one folder. Each keeps a note of where it came from" + (svSet.note ? " and that it is a draft from open data" : "") + ". Rebuilding the plan later does not change these copies.</p>" +
      '<label class="plsvl">Folder <select id="plcsv-f"><option value="new" selected>New folder…</option>' + folderOpts(s, null, "fid:").replace('<option value="fid:">My places (top)</option>', '<option value="fid:">My places (top, no folder)</option>') + "</select></label>" +
      '<label class="plsvl" id="plcsv-nw">Name <input type="text" id="plcsv-n" maxlength="60" value="' + esc(svSet.title) + '"></label>' +
      '<ul class="plsvlist">' + svSet.items.map(function (x, i) { return '<li><label><input type="checkbox" data-svi="' + i + '" checked> ' + esc(x.name) + ' <span class="plk">' + (x.type === "pt" ? "Place" : "Route") + "</span></label></li>"; }).join("") + "</ul>" +
      '<div class="plbar"><button type="button" class="pri" data-sv="save">Save</button><button type="button" data-sv="places">Open My places</button></div></div>';
    sv.hidden = false;
    var inp = sv.querySelector("#plcsv-n"); if (inp) { inp.focus(); inp.select(); }
  }

  W.OSAP_PLACES = { open: open, close: close, isOpen: isOpen, shown: shown, anywhere: anywhere, turn: turn, turned: turned, KEY: KEY, mount: mount, unmount: unmount, count: count,
    /* folderOf: the first folder an item is in (v1 callers); foldersOf: all of them */
    folderOf: function (key) { return refs(read(), key)[0] || ""; }, foldersOf: function (key) { return refs(read(), key).slice(); },
    /* of: as stored (one folder = its id, several = a list) */
    state: function () { var s = read(), p = pack(s); return { folders: s.folders.slice(), of: p.of, off: s.off, hide: s.hide, scope: s.scope, routesDrawn: rLayer.getLayers().length }; },
    newFolder: newFolder, addOpen: addOpen,
    /* the folder list as <option>s ("" = My places top level) and a folder's name, for other tools' Save forms (assets/osap-aoi.js,
       assets/osap-draw.js) so what is saved lands in the folder the analyst picks */
    folderOptions: function (cur) { return folderOpts(read(), cur || ""); }, folderName: function (fid) { var f = byId(read())[fid]; return f ? f.name : ""; },
    /* switch a map layer by its tree key with its own switch (the desktop column's Map layers list) */
    setLayer: function (key, on) { var x = layerRows().filter(function (r) { return r.key === key; })[0]; if (x && on && !lyPaid(x.el)) return false; if (x && !x.el.disabled && x.el.checked !== !!on) x.el.click(); return !!x; }, layers: function () { return layerRows().map(function (x) { return { key: x.key, name: x.name, section: x.section, on: !!x.el.checked, off: !!x.el.disabled, locked: x.locked, opt: !!x.el.closest(LY_OPT) }; }); },
    /* where a layer shows: null everywhere, or its folders' boxes; the helpers cut points, lines and shapes to them */
    scope: scope, inScope: inScope, cutLines: cutLines, cutRings: cutRings, paneScope: function (n) { for (var k in PANES) if (PANES[k] === n) return scope(k); return null; },
    move: function (key, fid, from) { moveItem(key, fid, from); }, addRef: addRef, removeRef: removeRef, setColor: setColor, colorOf: colorOf, MAX_DEPTH: MAX_DEPTH,
    remove: function (id) { delFolder(id, false); },
    /* delete one saved item (pt:, rt:, ai: ... key) with the Undo bar, and undo it while the bar shows */
    deleteItem: function (key) { return delItem(key); }, undoDelete: function () { return undoDel(); },
    /* Save to folder for map items other tools made: saveTo(set) asks which folder; saveSet(set, folder) saves without asking */
    saveTo: saveTo, saveSet: saveSet,
    /* the whole tree: treeKml(name) / treeJson() as text and object; importTree(File) -> Promise<message>; importText(text, name) */
    treeKml: treeKml, treeJson: treeJson, exportTree: exportTree, importTree: importTree,
    importText: function (text, name) { if (/\.json$/i.test(name || "")) return importJson(JSON.parse(text)); return importKmlTree(text, name || "file.kml"); } };
  /* points and routes drawn before this file arrived honour the folders now */
  changed();
})();
