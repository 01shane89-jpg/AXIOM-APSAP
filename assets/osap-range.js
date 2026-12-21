/* AXIOM OSAP: shooting range survey and range card (Shane 2026-11-07: "I want a shooting range survey/range card feature").
   One record per firing position, kept in this browser (localStorage "osap-ranges") and filed in My places like the other
   saved work. The record has two views, switched at the top of the window:
   - Range survey: the firing line, the left and right limits of fire, the weapon and ammunition, and the surface danger zone
     (SDZ) drawn on the map from the published table values (data/range/sdz-small-arms.json: Distance X and Area A read from
     the USMC Range Safety Pocket Guide v2.4 tables, the same tables as DA PAM 385-63 chapter 4). OSAP draws the cone SDZ as a
     planning sketch: the 5 degree dispersion (2 degrees where range control approves it) outside each limit out to Distance X,
     and Area A round it. It never makes up a figure: ammunition not in the table gets no SDZ unless the user types Distance X
     and Area A from the table themselves (marked as theirs). The batwing ricochet construction is not drawn. What OpenStreetMap
     maps inside the SDZ (roads, tracks, buildings, homes, schools, power lines, water, airfields) is listed with where it sits,
     and the worksheet has the usual range survey items (access, backstop, target media, safety staff, comms, guards,
     airspace, medical and evacuation, with a button to the Med plan from the firing line).
   - Range card: the fields of the standard range card (DA Form 5517): unit, weapon, position in MGRS, left and right limits,
     maximum engagement line, TRPs and targets with range, azimuth in degrees and mils (true and magnetic), elevation, ammunition
     and description, dead space and FPL / PDF, with a north-up sector sketch. Line of sight to each TRP or target is checked
     on OSAP's terrain model (From sources, terrain only, no trees or buildings), and Dead space opens the viewshed from the
     position.
   Surveyed values (what the user types, taps or drags) and From sources values (what OSAP looks up, each with its source) are
   kept apart; only the user changes the record and only the user marks it complete. OSAP's own worksheet and card with the
   standard fields, not the official forms; nothing here is range-control approved, analyst-approved or AI.
   Opened from Plans > Range survey / Range card, long-press > Plans > Range survey here / Range card here, the Area menu and
   My places; assets/osap-atak.js loads this file the first time. Export PDF prints the survey or the card through OSAP_PDF.
   window.OSAP_RANGE = { open({ mode, at, id, name }), close, isOpen, state, list, get, remove, core } */
(function (root) {
  "use strict";
  var R = Math.PI / 180, MIL = 6400 / 360;

  /* ---------- pure geometry (also loaded by tests/range.test.mjs) ---------- */
  function local(o, p) { return [(p[1] - o[1]) * 111320 * Math.cos(o[0] * R), (p[0] - o[0]) * 110574]; }
  function unlocal(o, xy) { return [o[0] + xy[1] / 110574, o[1] + xy[0] / (111320 * Math.cos(o[0] * R))]; }
  function n360(a) { return ((a % 360) + 360) % 360; }
  function dest(o, az, d) { var a = az * R; return unlocal(o, [d * Math.sin(a), d * Math.cos(a)]); }
  function bearing(a, b) { var xy = local(a, b); return n360(Math.atan2(xy[0], xy[1]) / R); }
  function dist(a, b) { return Math.hypot.apply(null, local(a, b)); }
  function mils(deg) { return n360(deg) * MIL; }
  /* the sector from the left limit clockwise to the right limit, in degrees; 0 when the limits are the same */
  function sector(l, r) { return n360(r - l); }
  /* the cone SDZ as a planning sketch: o { fp, flw (firing line width m), left, right (true degrees), x (Distance X m),
     a (Area A m), disp (degrees) } -> { fl: [FL, FR], mid, impact: polygon, outer: polygon } or null. The firing line runs
     square to the middle of the sector, centred on fp; the impact area runs from the left end along (left - disp) and from
     the right end along (right + disp) out to Distance X and is closed by an arc; Area A is a band of its width round it. */
  function sdz(o) {
    var w = sector(o.left, o.right), x = +o.x, A = Math.max(0, +o.a || 0), d = Math.max(0, +o.disp || 0);
    if (!o.fp || !(w > 0 && w <= 180) || !(x > 0)) return null;
    var mid = n360(o.left + w / 2), h = Math.max(0, +o.flw || 0) / 2, FL = dest(o.fp, mid - 90, h), FR = dest(o.fp, mid + 90, h);
    var aL = o.left - d, aR = o.left + w + d, span = aR - aL, n = Math.max(4, Math.ceil(span / 2));
    function blend(t) { var p = local(FL, FR); return unlocal(FL, [p[0] * t, p[1] * t]); }
    var arc = [], arcA = [];
    for (var i = 0; i <= n; i++) { var t = i / n, ang = aL + span * t, c = blend(t); arc.push(dest(c, ang, x)); arcA.push(dest(c, ang, x + A)); }
    var impact = [FL].concat(arc, [FR]);
    if (!(A > 0)) return { fl: [FL, FR], mid: mid, impact: impact, outer: impact.slice(), aL: aL, aR: aR };
    var cl = [], cr = [], k;
    for (k = 1; k < 8; k++) cl.push(dest(dest(FL, aL, x), aL - 90 + 90 * k / 8, A));
    for (k = 1; k < 8; k++) cr.push(dest(dest(FR, aR, x), aR + 90 * k / 8, A));
    var outer = [dest(FL, aL - 90, A), dest(dest(FL, aL - 90, A), aL, x)].concat(cl, arcA, cr, [dest(dest(FR, aR + 90, A), aR, x), dest(FR, aR + 90, A), FR, FL]);
    return { fl: [FL, FR], mid: mid, impact: impact, outer: outer, aL: aL, aR: aR };
  }
  /* point in polygon, in the polygon's own local frame */
  function inPoly(p, poly) {
    if (!poly || poly.length < 3) return false;
    var o = poly[0], q = local(o, p), xy = poly.map(function (v) { return local(o, v); }), c = false;
    for (var i = 0, j = xy.length - 1; i < xy.length; j = i++) {
      var a = xy[i], b = xy[j];
      if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < (b[0] - a[0]) * (q[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  /* a true azimuth in the reference the user works in (mag or true degrees, or magnetic mils), and back */
  function fromTrue(t, ref, dec) { var m = n360(t - (dec || 0)); return ref === "true" ? n360(t) : ref === "mils" ? mils(m) : m; }
  function toTrue(v, ref, dec) { v = +v; if (!isFinite(v)) return null; return ref === "true" ? n360(v) : ref === "mils" ? n360(v / MIL + (dec || 0)) : n360(v + (dec || 0)); }
  /* angle of sight in mils for a height difference over a range */
  function sightMils(dz, run) { return run > 0 && isFinite(dz) ? Math.atan2(dz, run) / R * MIL : null; }
  var CORE = { local: local, unlocal: unlocal, n360: n360, dest: dest, bearing: bearing, dist: dist, mils: mils, sector: sector, sdz: sdz, inPoly: inPoly, fromTrue: fromTrue, toTrue: toTrue, sightMils: sightMils };
  if (typeof module === "object" && module.exports) { module.exports = CORE; return; }
  var W = root;
  if (!W.document || /[?&]watchscan=1(&|$)/.test(location.search)) { W.OSAP_RANGE = { core: CORE }; return; }
  var D = document, map = W.__asapMap, L = W.L;
  if (!map || !L) { W.OSAP_RANGE = { core: CORE }; return; }

  /* ---------- the record ---------- */
  var KEY = "osap-ranges", MAX = 200, MAXT = 40;
  var MEDIA = ["", "Earth / berm / soil", "Water", "Steel / concrete / rock", "Mixed"];
  var YN = ["", "Yes", "No", "Not checked"];
  /* the range survey's items: [key, label, type, options]; type t text, a long text, s select, n number, d date */
  var SECS = {
    site: { h: "Site and surveyor", f: [["surveyor", "Surveyed by (name, unit)", "t"], ["sdate", "Survey date (Zulu)", "d"], ["method", "How surveyed", "s", ["", "On the ground (walked)", "From the air", "Imagery and maps only"]],
      ["purpose", "Unit, training event, weapons to be fired", "t"], ["owner", "Range control / landowner, permission, range number", "t"], ["access", "Access routes, gates, parking, vehicle access", "a"], ["review", "Next review due", "d"]] },
    fire: { h: "Firing line", f: [["n_pts", "Number of firing points / lanes", "n"], ["positions", "Firing positions (prone, kneeling, standing, bench, vehicle, tower)", "t"], ["fl_surf", "Firing line surface and condition", "t"],
      ["cover", "Shelter, shade, overhead cover, ready line", "t"]] },
    tgt: { h: "Target area and backstop", f: [["tgt_type", "Targets (paper, steel, pop-up, vehicles)", "t"], ["media", "Target / impact media", "s", MEDIA], ["backstop", "Backstop / berm (height, material, condition)", "a"],
      ["impact", "Impact area, duds / UXO, last cleared", "a"], ["ricochet", "Hard surfaces, rock, water or trees in the SDZ (ricochet)", "a"]] },
    safety: { h: "Safety and control", f: [["oic", "OIC and RSO (names, contact)", "t"], ["comms", "Range control / radio frequency, call sign, phone backup", "t"], ["flags", "Red flag / light, warning signs at the entrances", "s", YN],
      ["guards", "Road guards and barriers for roads and tracks in the SDZ", "a"], ["airspace", "Airspace (vertical hazard), restricted area or NOTAM", "t"], ["ammo", "Ammunition point, holding area, brass and dud collection", "t"],
      ["fire_risk", "Fire risk (dry grass, tracers), fire fighting", "t"], ["weather", "Lightning, heat and cold plan", "t"]] },
    med: { h: "Medical and evacuation", f: [["cls", "Medic / CLS, aid bag, AED, litter", "t"], ["evac_veh", "Evacuation vehicle and driver", "t"], ["hlz", "HLZ / ambulance exchange point (grid)", "t"],
      ["hosp", "Nearest hospital and route, drive time", "a"], ["med_comms", "MEDEVAC frequency / 9-line", "t"]] },
    rem: { h: "Remarks", f: [["remarks", "Remarks", "a"]] }
  };
  var SURVEY_SECS = ["site", "fire", "tgt", "safety", "med", "rem"];
  /* the range card's own items (DA Form 5517 fields) */
  var CARD = [["unit", "Unit / squad / team", "t"], ["weapon", "Weapon", "t"], ["cdate", "Date", "d"], ["pos_desc", "Position (description, primary / alternate / supplementary)", "t"],
    ["mel", "Maximum engagement line (m)", "n"], ["fpl", "FPL / PDF (machine guns): direction, grazing fire, dead space along it", "a"], ["card_rem", "Remarks (wind, light, obstacles, where to report)", "a"]];
  var TK = { trp: { n: "TRP", c: "#ffab00" }, tgt: { n: "Target", c: "#d32f2f" }, dead: { n: "Dead space", c: "#7b1fa2" } };
  var REFS = { mag: "° magnetic", "true": "° true", mils: "mils magnetic" };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function G() { return W.OSAP_GEO; }
  function grid(p) { var g = G(), m = g && p && g.mgrs(p[0], p[1], 5); return m || (p ? (+p[0]).toFixed(5) + ", " + (+p[1]).toFixed(5) : ""); }
  function cc() { return (W.TSAP && W.TSAP.country) || ""; }
  function toast(t) { if (W.OSAP_ATAK && W.OSAP_ATAK.toast) W.OSAP_ATAK.toast(t); }
  function dir3(d) { return ("00" + (Math.round(n360(d)) % 360)).slice(-3); }
  function mil4(d) { return ("000" + (Math.round(mils(d)) % 6400)).slice(-4); }
  function fmtM(m) { return m < 1000 ? Math.round(m) + " m" : (m / 1000).toFixed(m < 10000 ? 2 : 1) + " km"; }
  function zt(ms) { return new Date(ms).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function stamp(ms) { return W.OSAP_TIME && W.OSAP_TIME.dualT ? W.OSAP_TIME.dualT(ms, { date: true }) : zt(ms); }
  function str(v, n) { return typeof v === "string" ? v.slice(0, n) : v == null ? "" : String(v).slice(0, n); }
  function num(v, lo, hi, d) { v = +v; return v === v && isFinite(v) && v >= lo && v <= hi ? v : d; }
  function pt(p) { return Array.isArray(p) && isFinite(+p[0]) && isFinite(+p[1]) && Math.abs(+p[0]) <= 90 && Math.abs(+p[1]) <= 180 ? [+(+p[0]).toFixed(6), +(+p[1]).toFixed(6)] : null; }
  function rid(pf) { var b = new Uint8Array(4); crypto.getRandomValues(b); return pf + Date.now().toString(36) + Array.prototype.map.call(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }

  function readAll() { try { var a = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function cleanRec(r) {
    if (!r || !/^rg[a-z0-9]{4,24}$/.test(r.id || "")) return null;
    var fp = pt(r.fp); if (!fp) return null;
    var obs = {}, o = r.obs && typeof r.obs === "object" ? r.obs : {};
    Object.keys(o).slice(0, 80).forEach(function (k) { if (/^[a-z0-9_]{1,24}$/.test(k)) obs[k] = str(o[k], 2000); });
    var tg = (Array.isArray(r.tg) ? r.tg : []).slice(0, MAXT).map(function (x) {
      x = x || {}; return { id: /^t[a-z0-9]{4,24}$/.test(x.id || "") ? x.id : rid("t"), k: TK[x.k] ? x.k : "trp", at: pt(x.at), d: str(x.d, 200), ammo: str(x.ammo, 60), el: str(x.el, 40), rem: str(x.rem, 300) };
    });
    return { id: r.id, name: str(r.name, 80).trim() || "Range", cc: /^[a-z]{2,3}$/.test(r.cc || "") ? r.cc : "", mode: r.mode === "card" ? "card" : "survey",
      fp: fp, flw: Math.round(num(r.flw, 0, 2000, 0)), left: +n360(num(r.left, -1e6, 1e6, 330)).toFixed(1) % 360, right: +n360(num(r.right, -1e6, 1e6, 30)).toFixed(1) % 360,
      wpn: /^[a-z0-9-]{1,24}$/.test(r.wpn || "") ? r.wpn : "", disp: +r.disp === 2 ? 2 : 5, ox: num(r.ox, 1, 50000, null), oa: num(r.oa, 0, 5000, null),
      ref: REFS[r.ref] ? r.ref : "mag", obs: obs, tg: tg, auto: r.auto && typeof r.auto === "object" ? r.auto : {}, status: r.status === "complete" ? "complete" : "draft",
      created: +r.created || Date.now(), updated: +r.updated || Date.now() };
  }
  function list() { return readAll().map(cleanRec).filter(Boolean); }
  function get(id) { return list().filter(function (r) { return r.id === id; })[0] || null; }
  function saveRec(r) {
    var c = cleanRec(Object.assign({}, r, { updated: Date.now() })); if (!c) return null;
    var a = list().filter(function (x) { return x.id !== c.id; }); a.push(c); if (a.length > MAX) a = a.slice(a.length - MAX);
    try { localStorage.setItem(KEY, JSON.stringify(a)); } catch (e) { toast("Not saved: this browser's storage for OSAP is full."); return null; }
    D.dispatchEvent(new Event("osap:places")); return c;
  }
  function removeRec(id) { var a = list(), b = a.filter(function (x) { return x.id !== id; }); if (b.length !== a.length) { try { localStorage.setItem(KEY, JSON.stringify(b)); } catch (e) {} D.dispatchEvent(new Event("osap:places")); } }

  /* ---------- the published SDZ table ---------- */
  var TBL = null, TBLp = null, TBLerr = "";
  function table() {
    if (!TBLp) TBLp = fetch("data/range/sdz-small-arms.json").then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) { if (!j || !Array.isArray(j.weapons)) throw new Error("not the SDZ table"); TBL = j; TBLerr = ""; return j; }, function (e) { TBLp = null; TBLerr = (e && e.message) || "no answer"; throw e; });
    return TBLp;
  }
  function wpnRow(r) { return TBL && r.wpn && r.wpn !== "other" ? TBL.weapons.filter(function (w) { return w.id === r.wpn; })[0] || null : null; }
  /* the figures the SDZ is drawn from: { x, a, src, row } or null */
  function figs(r) {
    var w = wpnRow(r);
    if (w) return { x: w.x, a: w.a || 0, src: "table " + w.table + ", " + w.media, row: w, mine: false };
    if (r.wpn === "other" && r.ox) return { x: r.ox, a: r.oa || 0, src: "entered by you from the table", row: null, mine: true };
    return null;
  }
  function decl(r) { var a = r.auto.decl; return a && isFinite(a.v) ? a.v : null; }
  function zone(r) { var f = figs(r); return f ? sdz({ fp: r.fp, flw: r.flw, left: r.left, right: r.right, x: f.x, a: f.a, disp: r.disp }) : null; }

  var ST = { r: null, saved: false, arm: "", busy: { osm: false, los: false, el: false }, err: { osm: "", los: "", el: "" }, run: { osm: 0, los: 0, el: 0 } };
  function geoKey(r) { var f = figs(r); return [r.fp.join(","), r.flw, Math.round(r.left), Math.round(r.right), r.disp, f ? f.x + "/" + f.a : "-"].join("|"); }
  function newRec(o) {
    var at = pt(o.at) || [0, 0];
    return cleanRec({ id: rid("rg"), name: o.name || (o.mode === "card" ? "Range card" : "Range survey"), cc: cc(), mode: o.mode === "card" ? "card" : "survey", fp: at, flw: o.mode === "card" ? 0 : 50,
      left: 330, right: 30, wpn: "556-m855", disp: 5, ref: "mag", obs: { sdate: new Date().toISOString().slice(0, 10), cdate: new Date().toISOString().slice(0, 10) }, tg: [], auto: {}, status: "draft" });
  }
  function keep() { if (!ST.saved || !ST.r) return; var c = saveRec(ST.r); if (c) ST.r = c; }

  /* ---------- the map ---------- */
  if (!map.getPane("rngpane")) { map.createPane("rngpane"); map.getPane("rngpane").style.zIndex = 669; }
  var rend = L.svg({ pane: "rngpane" }), layer = L.layerGroup().addTo(map), hzLayer = L.layerGroup().addTo(map), mkLayer = L.layerGroup().addTo(map);
  function lbl(at, t, cls) { return L.marker(at, { pane: "rngpane", interactive: false, keyboard: false, icon: L.divIcon({ className: "rglbl" + (cls ? " " + cls : ""), html: "<span>" + esc(t) + "</span>", iconSize: [0, 0] }) }); }
  /* how far the limit lines run: the SDZ's Distance X in the survey, else the maximum engagement line or the farthest target */
  function reach(r) {
    var f = figs(r), far = 0; r.tg.forEach(function (t) { if (t.at) far = Math.max(far, dist(r.fp, t.at)); });
    if (r.mode === "survey" && f) return f.x;
    return Math.max(+r.obs.mel || 0, far * 1.15, 300);
  }
  function draw() { drawLines(); drawHandles(); }
  function drawLines() {
    layer.clearLayers(); if (!ST.r || !isOpen()) return;
    var r = ST.r, o = { pane: "rngpane", renderer: rend, interactive: false }, z = r.mode === "survey" ? zone(r) : null, len = reach(r);
    if (z) {
      L.polygon(z.outer, Object.assign({ color: "#ff6f00", weight: 1.5, dashArray: "6 5", fillColor: "#ff6f00", fillOpacity: 0.08 }, o)).addTo(layer);
      L.polygon(z.impact, Object.assign({ color: "#d50000", weight: 2.5, fillColor: "#d50000", fillOpacity: 0.12 }, o)).addTo(layer);
      lbl(z.impact[Math.floor(z.impact.length / 2)], "Distance X " + fmtM(figs(r).x), "x").addTo(layer);
    }
    var mid = n360(r.left + sector(r.left, r.right) / 2), h = r.flw / 2, FL = dest(r.fp, mid - 90, h), FR = dest(r.fp, mid + 90, h);
    if (h > 0) L.polyline([FL, FR], Object.assign({ color: "#fff", weight: 4 }, o)).addTo(layer);
    L.polyline([FL, dest(FL, r.left, len)], Object.assign({ color: "#00e5ff", weight: 2.5 }, o)).addTo(layer);
    L.polyline([FR, dest(FR, r.right, len)], Object.assign({ color: "#00e5ff", weight: 2.5 }, o)).addTo(layer);
    if (+r.obs.mel > 0) { var arc = []; for (var i = 0; i <= 24; i++) arc.push(dest(r.fp, r.left + sector(r.left, r.right) * i / 24, +r.obs.mel)); L.polyline(arc, Object.assign({ color: "#00e5ff", weight: 1.5, dashArray: "4 4" }, o)).addTo(layer); lbl(arc[12], "MEL " + fmtM(+r.obs.mel), "x").addTo(layer); }
    var dec = decl(r);
    lbl(dest(FL, r.left, len * 0.55), "L " + azTxt(r.left, dec), "l").addTo(layer); lbl(dest(FR, r.right, len * 0.55), "R " + azTxt(r.right, dec), "l").addTo(layer);
  }
  function drawHandles() {
    mkLayer.clearLayers(); if (!ST.r || !isOpen()) return;
    var r = ST.r, len = reach(r), mid = n360(r.left + sector(r.left, r.right) / 2), h = r.flw / 2, FL = dest(r.fp, mid - 90, h), FR = dest(r.fp, mid + 90, h);
    /* the handles: the position, the two limits and each TRP / target / dead space point, all dragged with a finger or mouse */
    handle("fp", r.fp, "FP", "Firing position: drag to move");
    handle("L", dest(FL, r.left, Math.min(len, Math.max(200, len * 0.35))), "L", "Left limit: drag to turn");
    handle("R", dest(FR, r.right, Math.min(len, Math.max(200, len * 0.35))), "R", "Right limit: drag to turn");
    r.tg.forEach(function (t, i) { if (t.at) handle("t" + i, t.at, tgLabel(r, i), TK[t.k].n + ": drag to move", t.k); });
  }
  function handle(k, at, txt, title, kind) {
    var m = L.marker(at, { pane: "rngpane", draggable: !!(ST.r && isOpen()), keyboard: false, zIndexOffset: 1000, title: title,
      icon: L.divIcon({ className: "rgh rgh-" + (kind || k.charAt(0)), html: "<b>" + esc(txt) + "</b>", iconSize: [30, 30], iconAnchor: [15, 15] }) }).addTo(mkLayer);
    var e = m.getElement(); if (e) e.setAttribute("data-rgh", k);
    m.on("drag", function (ev) { dragTo(k, ev.target.getLatLng(), false); });
    m.on("dragend", function (ev) { dragTo(k, ev.target.getLatLng(), true); });
  }
  function dragTo(k, ll, done) {
    var r = ST.r, p = [+ll.lat.toFixed(6), +L.Util.wrapNum(ll.lng, [-180, 180], true).toFixed(6)];
    if (k === "fp") r.fp = p;
    else if (k === "L" || k === "R") { var b = Math.round(bearing(r.fp, p)); if (k === "L") r.left = b; else r.right = b; }
    else { var t = r.tg[+k.slice(1)]; if (t) t.at = p; }
    var tip = el && el.querySelector("[data-rgtip]");
    if (tip) tip.textContent = k === "fp" ? grid(p) : k === "L" ? "Left limit " + azTxt(r.left, decl(r)) : k === "R" ? "Right limit " + azTxt(r.right, decl(r)) : grid(p) + ", " + fmtM(dist(r.fp, p)) + " at " + azTxt(bearing(r.fp, p), decl(r));
    if (!done) { drawLive(); return; }
    ST.r = cleanRec(r) || r; keep(); paint(); draw(); drawHz(); if (k === "fp") fill(); else if (k === "L" || k === "R") fillSoon();
  }
  /* while dragging: the lines only, so the handle under the finger is not rebuilt */
  var liveT = 0;
  function drawLive() { var n = Date.now(); if (n - liveT < 60) return; liveT = n; drawLines(); }
  /* a long press on a handle drags it; it must not also open the map's action ring */
  W.addEventListener("contextmenu", function (e) { if (e.target.closest && e.target.closest("[data-rgh]")) { e.preventDefault(); e.stopPropagation(); } }, true);
  function tgLabel(r, i) {
    var t = r.tg[i], n = 0; for (var j = 0; j <= i; j++) if (r.tg[j].k === t.k) n++;
    return (t.k === "trp" ? "TRP" : t.k === "tgt" ? "T" : "DS") + n;
  }
  function azTxt(t, dec) { return dec != null ? dir3(t - dec) + "° / " + mil4(t - dec) + " mils mag" : dir3(t) + "° true"; }
  function drawHz() {
    hzLayer.clearLayers(); if (!ST.r || !isOpen() || ST.r.mode !== "survey") return;
    var O = ST.r.auto.osm; if (!O || O.key !== geoKey(ST.r)) return;
    O.items.forEach(function (it) {
      var c = HZ[it.k] ? HZ[it.k].c : "#555", m = it.line ? L.polyline(it.line, { pane: "rngpane", renderer: rend, color: c, weight: 3, opacity: 0.9 }) : L.circleMarker(it.at, { pane: "rngpane", renderer: rend, radius: 4, color: "#fff", weight: 1, fillColor: c, fillOpacity: 0.95 });
      m.bindTooltip(esc(HZ[it.k].n + (it.name ? ": " + it.name : "") + ", " + it.where + " (OpenStreetMap)"), { sticky: true }); m.addTo(hzLayer);
    });
  }

  /* ---------- from sources: declination, ground at the position, what OpenStreetMap maps inside the SDZ, line of sight ---------- */
  var HZ = { road: { n: "Road", c: "#e65100" }, track: { n: "Track / path", c: "#a1887f" }, rail: { n: "Railway", c: "#424242" }, bldg: { n: "Building", c: "#455a64" },
    home: { n: "Homes (residential area)", c: "#6a1b9a" }, school: { n: "School", c: "#c2185b" }, hosp: { n: "Hospital / clinic", c: "#c2185b" }, worship: { n: "Place of worship", c: "#8e24aa" },
    power: { n: "Power line", c: "#d32f2f" }, water: { n: "Water", c: "#1565c0" }, aero: { n: "Airfield / helipad", c: "#0d47a1" } };
  function fill(what) {
    var r = ST.r; if (!r) return;
    var dec = G() && G().decl ? G().decl(r.fp[0], r.fp[1]) : null;
    r.auto.decl = isFinite(dec) && dec !== null ? { v: +dec.toFixed(1), src: "World Magnetic Model 2025 (NOAA / NGA)", at: Date.now() } : null;
    if (!what || what === "el") loadElev();
    if ((!what || what === "osm") && r.mode === "survey") loadOsm();
  }
  function loadElev() {
    var r = ST.r, T = W.OSAP_TERRAIN_ANALYSIS, run = ++ST.run.el, key = r.fp.join(",");
    if (!T || !T.elevationAt) { ST.err.el = "terrain analysis is not loaded on this page"; return; }
    ST.busy.el = true; ST.err.el = "";
    T.elevationAt(r.fp[0], r.fp[1]).then(function (x) {
      if (run !== ST.run.el || !ST.r) return;
      if (!x || x.elev_m == null) { ST.err.el = "no elevation came back for this place"; return; }
      ST.r.auto.elev = { z: +x.elev_m.toFixed(1), src: (x.sources || []).map(function (s) { return s.label || s.id; }).join(", ") || "OSAP terrain sources", at: Date.now(), key: key }; keep();
    }, function (e) { if (run === ST.run.el) ST.err.el = "the elevation lookup failed (" + ((e && e.message) || "no answer") + ")"; })
      .then(function () { if (run === ST.run.el) { ST.busy.el = false; paint(); } });
  }
  function bbox(poly, padM) {
    var la = poly.map(function (p) { return p[0]; }), lo = poly.map(function (p) { return p[1]; }), c = Math.cos(la[0] * R), pd = (padM || 0) / 111000;
    return [Math.min.apply(null, la) - pd, Math.min.apply(null, lo) - pd / c, Math.max.apply(null, la) + pd, Math.max.apply(null, lo) + pd / c];
  }
  function osmQuery(z) {
    var b = bbox(z.outer, 50), env = "ST_MakeEnvelope(" + [b[1], b[0], b[3], b[2]].map(function (v) { return v.toFixed(5); }).join(",") + ",4326)";
    var bb = "(" + b.map(function (v) { return v.toFixed(5); }).join(",") + ")";
    function sel(where, n, gx) { return "(SELECT osm_type, osm_id, tags, " + (gx || "ST_Intersection(geom, " + env + ")") + " AS geom FROM postpass_pointlinepolygon WHERE (" + where + ") AND geom && " + env + " LIMIT " + n + ")"; }
    var lines = "tags ? 'highway' OR tags ? 'railway' OR tags->>'power' IN ('line','minor_line') OR tags->>'waterway' IN ('river','stream','canal')";
    var areas = "tags->>'landuse' = 'residential' OR tags->>'amenity' IN ('school','kindergarten','college','university','hospital','clinic','place_of_worship') OR tags->>'natural' = 'water' OR tags->>'aeroway' IN ('aerodrome','helipad','heliport','runway','airstrip')";
    var sql = sel(lines, 1500) + " UNION ALL " + sel("(" + areas + ") AND NOT (" + lines + ")", 400) + " UNION ALL " + sel("tags ? 'building' AND NOT (" + areas + ")", 3000, "ST_PointOnSurface(geom)");
    var ql = "[out:json][timeout:25];(way[\"highway\"]" + bb + ";way[\"railway\"~\"^(rail|light_rail|narrow_gauge|tram)$\"]" + bb + ";way[\"power\"~\"^(line|minor_line)$\"]" + bb + ";way[\"waterway\"~\"^(river|stream|canal)$\"]" + bb +
      ";nwr[\"landuse\"=\"residential\"]" + bb + ";nwr[\"amenity\"~\"^(school|kindergarten|college|university|hospital|clinic|place_of_worship)$\"]" + bb + ";nwr[\"natural\"=\"water\"]" + bb + ";nwr[\"aeroway\"~\"^(aerodrome|helipad|heliport|runway|airstrip)$\"]" + bb + ";);out geom 2000;way[\"building\"]" + bb + ";out center 3000;";
    return { sql: W.OSAP_OSM && W.OSAP_OSM.crossesDateLine && W.OSAP_OSM.crossesDateLine([[0, b[1]], [0, b[3]]]) ? "" : sql, ql: ql };
  }
  function kindOf(t) {
    if (t.aeroway) return "aero";
    if (t.amenity === "hospital" || t.amenity === "clinic") return "hosp";
    if (t.amenity === "place_of_worship") return "worship";
    if (t.amenity) return "school";
    if (t.landuse === "residential") return "home";
    if (t.power) return "power";
    if (t.railway) return "rail";
    if (t.waterway || t.natural === "water") return "water";
    if (t.highway) return /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service|living_street)(_link)?$/.test(t.highway) ? "road" : "track";
    if (t.building) return "bldg";
    return "";
  }
  function pts(e) { return e.geometry ? e.geometry.map(function (q) { return [q.lat, q.lon]; }) : isFinite(e.lat) ? [[e.lat, e.lon]] : e.center ? [[e.center.lat, e.center.lon]] : []; }
  function densify(P, step) {
    var out = [P[0]];
    for (var i = 1; i < P.length; i++) { var d = dist(P[i - 1], P[i]), n = Math.min(60, Math.ceil(d / step)); for (var j = 1; j <= n; j++) out.push([P[i - 1][0] + (P[i][0] - P[i - 1][0]) * j / n, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * j / n]); }
    return out.length > 800 ? out.filter(function (_, k) { return k % Math.ceil(out.length / 800) === 0; }) : out;
  }
  /* each mapped feature: in the impact area (worst) or in Area A, and how far from the firing position */
  function analyseOsm(els, r, z) {
    var items = [], seen = {}, nb = { impact: 0, a: 0 };
    (els || []).forEach(function (e) {
      var t = e.tags || {}, k = kindOf(t), P = pts(e); if (!k || !P.length) return;
      var id = (e.type || "way") + "/" + String(e.id).replace(/^\w+\//, ""); if (seen[id]) return;
      var best = null; (P.length > 1 ? densify(P, 40) : P).forEach(function (p) {
        var w = inPoly(p, z.impact) ? 2 : inPoly(p, z.outer) ? 1 : 0; if (!w) return;
        var d = dist(r.fp, p); if (!best || w > best.w || (w === best.w && d < best.d)) best = { w: w, d: d, at: p };
      });
      if (!best) return; seen[id] = 1;
      if (k === "bldg") { nb[best.w === 2 ? "impact" : "a"]++; if (items.filter(function (x) { return x.k === "bldg"; }).length >= 40) return; }
      items.push({ k: k, name: t["name:en"] || t.name || t.ref || "", cls: t.highway || t.railway || t.waterway || t.power || "", w: best.w, d: Math.round(best.d),
        where: (best.w === 2 ? "in the impact area" : "in Area A") + ", " + fmtM(best.d) + " " + dir3(bearing(r.fp, best.at)) + "° true from the firing position",
        at: [+best.at[0].toFixed(6), +best.at[1].toFixed(6)], line: P.length > 1 && /^(road|track|rail|power)$/.test(k) ? P.map(function (p) { return [+p[0].toFixed(6), +p[1].toFixed(6)]; }) : null, url: "https://www.openstreetmap.org/" + id });
    });
    var rank = { home: 9, school: 9, hosp: 9, worship: 8, road: 7, rail: 7, aero: 7, bldg: 6, track: 5, power: 4, water: 3 };
    items.sort(function (a, b) { return b.w - a.w || (rank[b.k] || 0) - (rank[a.k] || 0) || a.d - b.d; });
    return { items: items.slice(0, 150), n: items.length, bldg: nb };
  }
  function loadOsm() {
    var r = ST.r, z = zone(r), O = W.OSAP_OSM, run = ++ST.run.osm, key = geoKey(r);
    if (!z) { ST.busy.osm = false; paint(); return; }
    if (!O) { ST.err.osm = "the OpenStreetMap reader is not loaded on this page"; paint(); return; }
    var q = osmQuery(z); ST.busy.osm = true; ST.err.osm = ""; paint();
    O.query({ sql: q.sql, ql: q.ql }).then(function (j) {
      if (run !== ST.run.osm || !ST.r) return;
      var a = analyseOsm(j.elements, ST.r, z); a.via = j.via; a.dataAt = j.at; a.at = Date.now(); a.key = key; ST.r.auto.osm = a; keep();
    }, function (e) { if (run === ST.run.osm) ST.err.osm = (e && e.message) === "busy" ? "the OpenStreetMap servers were busy" : "the OpenStreetMap lookup failed (" + ((e && e.message) || "no answer") + ")"; })
      .then(function () { if (run === ST.run.osm) { ST.busy.osm = false; paint(); drawHz(); } });
  }
  /* line of sight from the firer's eye to each TRP / target on the terrain model, one after another */
  function checkLos() {
    var r = ST.r, T = W.OSAP_TERRAIN_ANALYSIS, run = ++ST.run.los, eye = num(r.obs.eye_h, 0.2, 10, 0.5);
    if (!T || !T.profile) { ST.err.los = "terrain analysis is not loaded on this page"; paint(); return; }
    var todo = r.tg.filter(function (t) { return t.at && t.k !== "dead"; }); if (!todo.length) { ST.err.los = "add a TRP or target with a grid first"; paint(); return; }
    ST.busy.los = true; ST.err.los = ""; r.auto.los = r.auto.los || {}; paint();
    todo.reduce(function (p, t) {
      return p.then(function () {
        if (run !== ST.run.los) return;
        return T.profile(r.fp, t.at, { hA: eye, hB: 1, res_m: 30 }).then(function (x) {
          var s = x.samples || [], zA = s.length ? s[0].elev_m : null, zB = s.length ? s[s.length - 1].elev_m : null;
          r.auto.los[t.id] = { los: x.los, block_m: x.block_m != null ? Math.round(x.block_m) : null, zA: zA, zB: zB, res: x.res_m, src: (x.sources || []).map(function (q) { return q.label || q.id; }).join(", "), key: r.fp.join(",") + "|" + t.at.join(","), at: Date.now(), eye: eye };
        }, function () { r.auto.los[t.id] = { los: "UNKNOWN", key: r.fp.join(",") + "|" + t.at.join(","), at: Date.now() }; });
      });
    }, Promise.resolve()).then(function () { if (run === ST.run.los) { ST.busy.los = false; keep(); paint(); } });
  }
  function losFor(r, t) { var x = r.auto.los && r.auto.los[t.id]; return x && t.at && x.key === r.fp.join(",") + "|" + t.at.join(",") ? x : null; }

  /* ---------- the window ---------- */
  var el = null;
  var CSS =
    "#rng{position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.45);overflow:auto;padding:16px}#rng[hidden]{display:none}" +
    "#rng .cbox{max-width:920px;margin:0 auto;background:var(--surface,#fff);color:var(--ink,#111);border-radius:8px;padding:10px 16px 16px;font-size:13px;line-height:1.45}" +
    "#rng .chead{display:flex;align-items:center;gap:8px;position:sticky;top:-16px;background:var(--surface,#fff);padding:6px 0;z-index:1;flex-wrap:wrap}#rng .chead h2{margin:0;font-size:16px;flex:1;min-width:12em}" +
    "#rng h3{font-size:13.5px;margin:14px 0 4px;padding-top:8px;border-top:1px solid var(--line,#ddd)}#rng p{margin:4px 0}#rng .obs{color:var(--muted,#555);font-size:12px}" +
    "#rng .tag{font-size:10.5px;border:1px solid var(--line,#bbb);border-radius:3px;padding:0 4px;color:var(--muted,#555);font-weight:400}" +
    "#rng .src{display:inline-block;font-size:10.5px;border-radius:3px;padding:0 4px;background:#e3f2fd;color:#0d47a1;font-weight:600;margin-right:4px}#rng .you{display:inline-block;font-size:10.5px;border-radius:3px;padding:0 4px;background:#fff3e0;color:#8a4b00;font-weight:600;margin-right:4px}" +
    "#rng .g{display:grid;grid-template-columns:minmax(11em,auto) 1fr;gap:5px 10px;align-items:start}#rng .g>span{color:var(--muted,#555);padding-top:4px}#rng .r{display:flex;flex-wrap:wrap;gap:5px 8px;align-items:center}" +
    "#rng button{font:inherit;font-size:12.5px;border:1px solid var(--line,#bbb);background:var(--surface,#fff);color:inherit;border-radius:5px;padding:3px 9px;min-height:30px;cursor:pointer}" +
    "#rng button.pri{background:#0b7285;border-color:#0b7285;color:#fff;font-weight:700}#rng button[aria-pressed=true]{background:var(--accent-soft,#e3f2f4);border-color:var(--accent,#0b7285)}" +
    "#rng .seg{display:inline-flex;border:1px solid var(--line,#bbb);border-radius:6px;overflow:hidden}#rng .seg button{border:0;border-radius:0;min-height:32px}#rng .seg button[aria-pressed=true]{background:#0b7285;color:#fff;font-weight:700}" +
    "#rng input,#rng select,#rng textarea{font:inherit;font-size:12.5px;max-width:100%;box-sizing:border-box}#rng input[type=number]{width:6.5em}#rng .w{width:min(26em,100%)}#rng textarea{width:100%;min-height:2.6em}" +
    "#rng .pt{font-family:ui-monospace,Menlo,Consolas,monospace}#rng .tw{overflow-x:auto}#rng table{border-collapse:collapse;font-size:12px;width:100%}#rng th,#rng td{border-bottom:1px solid var(--line,#e2e2e2);padding:3px 5px;text-align:left;vertical-align:top;white-space:normal}" +
    "#rng th{font-weight:600;background:var(--surface2,#f4f6f8)}#rng .bad{color:#b71c1c;font-weight:600}#rng .ok{color:#2e7d32;font-weight:600}#rng .fv{display:flex;flex-direction:column;gap:2px}#rng .fv .fs{font-size:11.5px;color:var(--muted,#555)}" +
    "#rng .tip{font-weight:600;color:#006064}#rng .warn{background:#fff8e1;border:1px solid #ffcc80;border-radius:6px;padding:6px 9px;margin:6px 0}#rng .tgr{border:1px solid var(--line,#ddd);border-radius:6px;padding:5px 8px;margin:5px 0;display:flex;flex-direction:column;gap:5px}#rng .tgr .tl{flex-basis:100%}" +
    ".rgh{border-radius:50%;background:#fff;border:2px solid #006064;box-shadow:0 1px 4px rgba(0,0,0,.5);display:flex!important;align-items:center;justify-content:center;font:700 10.5px/1 system-ui,sans-serif;color:#006064;cursor:grab;touch-action:none}" +
    ".rgh-f{background:#006064;color:#fff;border-color:#fff}.rgh-L,.rgh-R{background:#00e5ff;color:#000;border-color:#000}.rgh-trp{background:#ffab00;color:#000;border-color:#000}.rgh-tgt{background:#d32f2f;color:#fff;border-color:#fff}.rgh-dead{background:#7b1fa2;color:#fff;border-color:#fff}" +
    ".rglbl span{display:inline-block;transform:translate(8px,-50%);white-space:nowrap;font:600 11px/1.2 system-ui,sans-serif;background:rgba(0,0,0,.72);color:#00e5ff;border-radius:3px;padding:1px 4px}.rglbl.x span{color:#ffab91}" +
    "@media (max-width:700px){#rng{padding:6px}#rng .g{grid-template-columns:1fr;gap:2px 0}#rng .g>span{margin-top:6px;font-size:12px}}" +
    ".rgp h2{font-size:14px;margin:10px 0 4px}.rgp table{border-collapse:collapse;width:100%;font-size:9.5px;table-layout:fixed}.rgp th,.rgp td{border:1px solid #bbb;padding:2px 4px;text-align:left;vertical-align:top;white-space:normal;overflow-wrap:anywhere}.rgp th{background:#eef1f4}" +
    ".rgp .rgdg{break-inside:avoid;page-break-inside:avoid}.rgp p{margin:3px 0;font-size:10px}.rgp svg{width:100%;max-width:640px;height:auto;border:1px solid #bbb}";
  function ensure() {
    if (el) return el;
    if (!D.getElementById("rng-css")) { var st = D.createElement("style"); st.id = "rng-css"; st.textContent = CSS; D.head.appendChild(st); }
    el = D.createElement("div"); el.id = "rng"; el.hidden = true; el.setAttribute("role", "dialog"); el.setAttribute("aria-labelledby", "rng-h");
    el.innerHTML = '<div class="cbox"></div>'; D.body.appendChild(el);
    el.addEventListener("click", onClick); el.addEventListener("change", onChange); el.addEventListener("input", onInput);
    el.addEventListener("click", function (e) { if (e.target === el) close(); });
    el.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.stopPropagation(); close(); } });
    if (W.OSAP_SPLIT) W.OSAP_SPLIT.add(el, ".chead");
    /* the docked bar's title follows the view (survey or card) and the name */
    if (W.OSAP_SPLIT && W.OSAP_SPLIT.sheet && el._osheet) W.OSAP_SPLIT.sheet(el, { title: function () { return ST.r ? (ST.r.mode === "card" ? "Range card: " : "Range survey: ") + ST.r.name : "Range"; } });
    D.addEventListener("osap:split", function () { if (isOpen()) paint(); });
    return el;
  }
  function isOpen() { return !!el && !el.hidden; }
  function srcTag(t) { return '<span class="src" title="Looked up by OSAP from the source named, not surveyed">From sources</span>' + (t ? '<span class="obs">' + esc(t) + "</span>" : ""); }
  function youTag() { return '<span class="you" title="What you entered, tapped or dragged">Surveyed</span>'; }
  function input(f, v) {
    var t = f[2], o = ' data-o="' + f[0] + '" aria-label="' + esc(f[1]) + '"';
    if (t === "a") return "<textarea" + o + ' rows="2" maxlength="2000">' + esc(v) + "</textarea>";
    if (t === "s") return "<select" + o + ">" + f[3].map(function (x) { return '<option value="' + esc(x) + '"' + (x === v ? " selected" : "") + ">" + esc(x || "Not set") + "</option>"; }).join("") + "</select>";
    if (t === "n") return '<input type="number" min="0" step="any"' + o + ' value="' + esc(v) + '">';
    if (t === "d") return '<input type="date"' + o + ' value="' + esc(v) + '">';
    return '<input type="text" class="w"' + o + ' maxlength="300" value="' + esc(v) + '">';
  }
  function autoFor(k) {
    var r = ST.r, O = r.auto.osm, cur = O && O.key === geoKey(r);
    if (k === "ricochet" && cur) { var w = O.items.filter(function (x) { return x.k === "water"; }); return w.length ? w.length + " mapped water feature" + (w.length > 1 ? "s" : "") + " in the SDZ (OpenStreetMap)" : ""; }
    if (k === "guards" && cur) { var rd = O.items.filter(function (x) { return x.k === "road" || x.k === "track" || x.k === "rail"; }); return rd.length ? rd.length + " mapped roads, tracks or railways cross the SDZ: " + rd.slice(0, 6).map(function (x) { return (x.name || HZ[x.k].n) + (x.cls ? " (" + x.cls + ")" : ""); }).join(", ") + (rd.length > 6 ? "…" : "") : "No mapped roads or tracks in the SDZ"; }
    if (k === "airspace") { var f = figs(r); return f && f.row && f.row.vh ? "Ricochet vertical hazard " + f.row.vh + " m (" + Math.round(f.row.vh / 0.3048) + " ft), table " + f.row.table : ""; }
    return "";
  }
  function fieldRows(fs) { var r = ST.r; return fs.map(function (f) { var a = autoFor(f[0]); return "<span>" + esc(f[1]) + '</span><div class="fv">' + input(f, r.obs[f[0]] || "") + (a ? '<div class="fs">' + srcTag() + esc(a) + "</div>" : "") + "</div>"; }).join(""); }
  function azIn(k, t, r) { var dec = decl(r), ref = dec == null && r.ref !== "true" ? "true" : r.ref, v = fromTrue(t, ref, dec); return '<input type="number" step="any" data-f="' + k + '" value="' + (ref === "mils" ? Math.round(v) : Math.round(v * 10) / 10) + '" aria-label="' + (k === "left" ? "Left" : "Right") + " limit in " + REFS[ref] + '">'; }
  function paint() {
    if (!el || !ST.r) return;
    var r = ST.r, box = el.querySelector(".cbox"), sc = box.scrollTop, dec = decl(r), card = r.mode === "card";
    var h = '<div class="chead"><h2 id="rng-h">' + (card ? "Range card: " : "Range survey: ") + esc(r.name) + ' <span class="tag" tabindex="0" title="Your own record. OSAP\'s own worksheet and card with the standard fields; not the official forms, not range-control approved, not analyst-approved and not AI.">' + (r.status === "complete" ? "Complete" : "Draft") + "</span></h2>" +
      '<span class="seg" role="group" aria-label="View"><button type="button" data-rg="mode" data-m="survey" aria-pressed="' + !card + '">Range survey</button><button type="button" data-rg="mode" data-m="card" aria-pressed="' + card + '">Range card</button></span>' +
      '<button type="button" data-rg="pdf">Export PDF</button>' + (W.OSAP_SPLIT ? W.OSAP_SPLIT.btn() : "") + '<button type="button" class="x" data-rg="close">Close</button></div>';
    h += '<p class="obs">' + (card ? "Range card with the fields of DA Form 5517 (OSAP's own card, not the official form)." : "Range survey and surface danger zone (SDZ) from the published small arms tables (DA PAM 385-63 / MCO 3570.1C). A planning sketch: range control approves the SDZ.") +
      " " + youTag() + " is what you enter, tap or drag; " + srcTag() + " is what OSAP looked up, with its source.</p>";
    var saved = list();
    h += '<div class="g"><span>Name</span><div class="r"><input class="w" data-f="name" maxlength="80" value="' + esc(r.name) + '" aria-label="Name">' +
      (ST.saved ? '<span class="ok">Saved in My places</span>' : '<button type="button" class="pri" data-rg="save">Save</button>') + "</div>" +
      (saved.length ? '<span>Open a saved one</span><div><select data-f="pick"><option value="">Choose…</option>' + saved.map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === r.id ? " selected" : "") + ">" + esc(x.name) + "</option>"; }).join("") + "</select></div>" : "") +
      '<span>Status</span><div class="r"><select data-f="status"><option value="draft"' + (r.status === "draft" ? " selected" : "") + '>Draft</option><option value="complete"' + (r.status === "complete" ? " selected" : "") + ">Complete (your call)</option></select></div></div>";
    /* the position and the sector */
    var E = r.auto.elev && r.auto.elev.key === r.fp.join(",") ? r.auto.elev : null, w = sector(r.left, r.right);
    h += "<h3>" + youTag() + (card ? "Position and sector of fire" : "Firing line and limits of fire") + "</h3>" +
      '<p class="obs">Drag FP to move the position, L and R to turn the limits, and each TRP or target to move it. <span data-rgtip class="tip"></span></p>' +
      '<div class="g"><span>' + (card ? "Position" : "Firing line center") + '</span><div class="r"><span class="pt">' + esc(grid(r.fp)) + "</span>" + (E ? '<span class="obs">' + srcTag() + Math.round(E.z) + " m MSL</span>" : "") +
      '<button type="button" data-rg="tapfp" aria-pressed="' + (ST.arm === "fp") + '">' + (ST.arm === "fp" ? "Tap the map…" : "Move: tap the map") + '</button><input style="width:13em" data-f="grid" placeholder="MGRS or lat, lon" aria-label="Position as MGRS or lat, lon"><button type="button" data-rg="grid">Set</button><button type="button" data-rg="show">Show on map</button></div>' +
      (card ? "" : '<span>Firing line width</span><div class="r"><input type="number" min="0" max="2000" data-f="flw" value="' + r.flw + '"> m <span class="obs">end to end, across the lanes (0 for one firing point)</span></div>') +
      '<span>Limits in</span><div class="r"><select data-f="ref">' + Object.keys(REFS).map(function (k) { return '<option value="' + k + '"' + (k === r.ref ? " selected" : "") + (dec == null && k !== "true" ? " disabled" : "") + ">" + REFS[k] + "</option>"; }).join("") + "</select>" +
      (dec != null ? '<span class="obs">' + srcTag() + "declination " + Math.abs(dec).toFixed(1) + "° " + (dec >= 0 ? "E" : "W") + " (WMM2025)</span>" : "") + "</div>" +
      '<span>Left limit</span><div class="r">' + azIn("left", r.left, r) + '<button type="button" data-rg="tapL" aria-pressed="' + (ST.arm === "L") + '">' + (ST.arm === "L" ? "Tap…" : "Tap the map") + '</button><span class="obs">' + esc(dir3(r.left)) + "° true" + (dec != null ? " · " + dir3(r.left - dec) + "° / " + mil4(r.left - dec) + " mils mag" : "") + "</span></div>" +
      '<span>Right limit</span><div class="r">' + azIn("right", r.right, r) + '<button type="button" data-rg="tapR" aria-pressed="' + (ST.arm === "R") + '">' + (ST.arm === "R" ? "Tap…" : "Tap the map") + '</button><span class="obs">' + esc(dir3(r.right)) + "° true" + (dec != null ? " · " + dir3(r.right - dec) + "° / " + mil4(r.right - dec) + " mils mag" : "") + "</span></div>" +
      "<span>Sector</span><div>" + (w > 0 && w <= 180 ? Math.round(w) + "° (" + Math.round(w * MIL) + " mils) wide" : '<span class="bad">The right limit must be clockwise from the left limit and the sector no wider than 180°.</span>') + "</div></div>";
    h += card ? cardBody() : surveyBody();
    h += secTargets();
    h += '<h3>Delete</h3><p>' + (ST.saved ? '<button type="button" data-rg="del">Delete this range record</button>' : '<span class="obs">Not saved yet.</span>') + "</p>";
    h += '<p class="obs">Sources: SDZ figures from the USMC Range Safety Pocket Guide v2.4 tables (MCO 3570.1C, joint with DA PAM 385-63), as listed with each figure; places in the SDZ &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors (ODbL), only what is mapped; elevation and line of sight from OSAP\'s terrain model (terrain only, no trees or buildings); declination WMM2025.</p>';
    box.innerHTML = h; box.scrollTop = sc;
    if (W.OSAP_SPLIT && W.OSAP_SPLIT.sheet && el._osheet) W.OSAP_SPLIT.sheet(el);
  }
  function surveyBody() {
    var r = ST.r, f = figs(r), z = zone(r), h = "<h3>" + youTag() + "Weapon and surface danger zone</h3>";
    h += '<div class="g"><span>Weapon / ammunition</span><div class="r"><select data-f="wpn"><option value=""' + (!r.wpn ? " selected" : "") + ">Choose…</option>" +
      (TBL ? TBL.weapons.map(function (w) { return '<option value="' + esc(w.id) + '"' + (w.id === r.wpn ? " selected" : "") + ">" + esc(w.n) + "</option>"; }).join("") : "") +
      '<option value="other"' + (r.wpn === "other" ? " selected" : "") + ">Other (enter the table's figures)</option></select>" + (!TBL ? '<span class="' + (TBLerr ? "bad" : "obs") + '">' + (TBLerr ? "The SDZ table did not load (" + esc(TBLerr) + ")." : "Loading the SDZ table…") + "</span>" : "") + "</div>" +
      (r.wpn === "other" ? '<span>Distance X / Area A</span><div class="r"><label>X <input type="number" min="1" max="50000" data-f="ox" value="' + esc(r.ox == null ? "" : r.ox) + '"> m</label><label>Area A <input type="number" min="0" max="5000" data-f="oa" value="' + esc(r.oa == null ? "" : r.oa) + '"> m</label><span class="obs">from the published table for your ammunition; OSAP does not check these</span></div>' : "") +
      '<span>Dispersion</span><div class="r"><select data-f="disp"><option value="5"' + (r.disp === 5 ? " selected" : "") + '>5° (standard)</option><option value="2"' + (r.disp === 2 ? " selected" : "") + ">2° (static or locked mount, approved by range control)</option></select></div></div>";
    if (f) {
      h += '<div class="tw"><table><thead><tr><th>Figure</th><th>Value</th><th>Source</th></tr></thead><tbody>' +
        "<tr><td>Distance X (maximum range)</td><td>" + f.x.toLocaleString("en-US") + " m</td><td>" + (f.mine ? youTag() + "entered by you" : srcTag() + esc(TBL.source.title.split(",")[0] + ", " + f.src)) + "</td></tr>" +
        "<tr><td>Area A (lateral buffer)</td><td>" + (f.a ? f.a + " m" : "none (not required)") + "</td><td>" + (f.mine ? "entered by you" : esc(f.src)) + "</td></tr>" +
        "<tr><td>Dispersion each side of the limits</td><td>" + r.disp + "°</td><td>DA PAM 385-63 para 4-1d</td></tr>" +
        (f.row ? "<tr><td>Ricochet vertical hazard</td><td>" + (f.row.vh != null ? f.row.vh + " m (" + Math.round(f.row.vh / 0.3048) + " ft)" : "not required") + "</td><td>" + esc(f.src) + "</td></tr>" +
          "<tr><td>Batwing figures (not drawn)</td><td>" + (f.row.y != null ? "Dist Y " + f.row.y + " m, Dist W " + f.row.w + " m, angle P " + f.row.p + "°, angle Q " + f.row.q + "°" : "not required") + "</td><td>" + esc(f.src) + "</td></tr>" : "") + "</tbody></table></div>";
      if (z) { var span = sector(r.left, r.right) + 2 * r.disp; h += '<p class="obs">Drawn: the impact area (red) from the firing line ends along the limits plus ' + r.disp + "° dispersion out to Distance X, " + Math.round(span) + "° across; Area A (orange dashes) round it. A cone SDZ planning sketch, not a certified SDZ; the batwing ricochet area is not drawn.</p>"; }
      if (/steel|concrete|rock|mixed/i.test(r.obs.media || "")) h += '<p class="warn"><b>Steel, concrete or rock targets:</b> the tables give bigger ricochet figures for these. OSAP draws the earth / water figures only; use the steel / concrete row of the table.</p>';
      h += secHazards(z);
    } else h += '<p class="warn">No SDZ drawn: ' + (r.wpn === "other" ? "enter Distance X (and Area A) from the published table." : r.wpn && !TBL ? (TBLerr ? "the SDZ table did not load." : "loading the SDZ table…") : "choose the weapon and ammunition.") + "</p>";
    SURVEY_SECS.forEach(function (s) {
      h += "<h3>" + youTag() + esc(SECS[s].h) + '</h3><div class="g">' + fieldRows(SECS[s].f) + "</div>";
      if (s === "med" && W.OSAP_MEDPLAN && W.OSAP_MEDPLAN.open) h += '<p><button type="button" data-rg="medplan">Medical plan from the firing line</button> <span class="obs">Opens the Med plan with the firing line as the point of injury (hospitals, routes, HLZs).</span></p>';
    });
    return h;
  }
  function secHazards(z) {
    var r = ST.r, O = r.auto.osm, cur = O && O.key === geoKey(r), h = "<h3>" + srcTag() + "Inside the SDZ (OpenStreetMap)</h3>";
    if (ST.busy.osm) h += '<p class="obs">Asking OpenStreetMap…</p>';
    else if (ST.err.osm) h += '<p class="bad">' + esc(ST.err.osm) + '. This is a failure, not "nothing in the SDZ". <button type="button" data-rg="refresh">Try again</button></p>';
    if (O && !cur && !ST.busy.osm) h += '<p class="obs"><b>For an earlier SDZ:</b> <button type="button" data-rg="refresh">Refresh from sources</button></p>';
    if (O && cur) {
      var nI = O.items.filter(function (x) { return x.w === 2 && x.k !== "bldg"; }).length + O.bldg.impact, nA = O.items.filter(function (x) { return x.w === 1 && x.k !== "bldg"; }).length + O.bldg.a;
      h += '<p class="' + (nI ? "bad" : "obs") + '">' + (nI || nA ? nI + " mapped features in the impact area, " + nA + " in Area A, including " + (O.bldg.impact + O.bldg.a) + " buildings" : "Nothing mapped in the SDZ") + ". " + esc(O.via || "") + ", " + esc(stamp(O.at)) + '. Only what is mapped: walk the SDZ.</p>';
      if (O.items.length) h += '<div class="tw"><table><thead><tr><th>What</th><th>Where</th><th>Source</th></tr></thead><tbody>' + O.items.slice(0, 40).map(function (it) {
        return "<tr><td>" + esc(HZ[it.k].n + (it.name ? ": " + it.name : "") + (it.cls && it.k !== "bldg" ? " (" + it.cls + ")" : "")) + "</td><td" + (it.w === 2 ? ' class="bad"' : "") + ">" + esc(it.where) + '</td><td><a href="' + esc(it.url) + '" target="_blank" rel="noopener">OSM</a></td></tr>';
      }).join("") + "</tbody></table></div>" + (O.items.length > 40 ? '<p class="obs">' + (O.items.length - 40) + " more on the map.</p>" : "");
    }
    return h;
  }
  function cardBody() {
    var r = ST.r;
    return "<h3>" + youTag() + 'Range card</h3><div class="g">' + fieldRows(CARD) + "<span>Firer's eye height for line of sight</span><div class=\"r\">" + input(["eye_h", "Eye height (m)", "n"], r.obs.eye_h || "") + '<span class="obs">m above the ground (0.5 m prone if empty)</span></div></div>';
  }
  function secTargets() {
    var r = ST.r, dec = decl(r), card = r.mode === "card";
    var h = "<h3>" + youTag() + (card ? "TRPs, targets and dead space (data section)" : "Targets and reference points") + "</h3>" +
      (r.tg.length ? r.tg.map(function (t, i) {
        var d = t.at ? dist(r.fp, t.at) : null, b = t.at ? bearing(r.fp, t.at) : null, L0 = losFor(r, t), inS = b != null && sector(r.left, b) <= sector(r.left, r.right);
        var los = !t.at || t.k === "dead" || !L0 ? "" : L0.los === "CLEAR" ? '<span class="ok">Line of sight clear</span>' : L0.los === "BLOCKED" ? '<span class="bad">Masked at ' + fmtM(L0.block_m) + "</span>" : "Line of sight unknown (no terrain data)";
        if (L0 && L0.zA != null && L0.zB != null && d) los += ' <span class="obs">' + (L0.zB - L0.zA >= 0 ? "+" : "") + Math.round(L0.zB - L0.zA) + " m, " + Math.round(sightMils(L0.zB - L0.zA, d)) + " mils angle of sight</span>";
        return '<div class="tgr"><div class="r"><b>' + esc(tgLabel(r, i)) + "</b>" + (d != null ? "<span>" + fmtM(d) + "</span><span>" + (dec != null ? dir3(b - dec) + "° / " + mil4(b - dec) + " mils mag" : "") + ' <span class="obs">' + dir3(b) + "° true</span></span>" + (inS ? "" : '<span class="bad">outside the sector</span>') : '<span class="obs">no grid yet</span>') +
          (los ? '<span class="tl">' + srcTag() + los + "</span>" : "") + "</div>" +
          '<div class="r"><select data-tg="k" data-i="' + i + '" aria-label="Kind">' + Object.keys(TK).map(function (k) { return '<option value="' + k + '"' + (k === t.k ? " selected" : "") + ">" + TK[k].n + "</option>"; }).join("") + "</select>" +
          '<input class="w" data-tg="d" data-i="' + i + '" value="' + esc(t.d) + '" maxlength="200" placeholder="Description" aria-label="Description">' +
          '<input data-tg="g" data-i="' + i + '" value="' + esc(t.at ? grid(t.at) : "") + '" placeholder="MGRS" aria-label="Grid" style="width:12.5em"><button type="button" data-rg="ttap" data-i="' + i + '" aria-pressed="' + (ST.arm === "t" + i) + '">' + (ST.arm === "t" + i ? "Tap…" : "Tap map") + "</button>" +
          (card && t.k !== "dead" ? '<input data-tg="el" data-i="' + i + '" value="' + esc(t.el) + '" maxlength="40" placeholder="Elevation" aria-label="Elevation (T&amp;E or angle)" style="width:8em"><input data-tg="ammo" data-i="' + i + '" value="' + esc(t.ammo) + '" maxlength="60" placeholder="Ammunition" aria-label="Ammunition" style="width:9em">' : "") +
          '<button type="button" data-rg="tdel" data-i="' + i + '" aria-label="Remove ' + esc(tgLabel(r, i)) + '">Remove</button></div></div>';
      }).join("") : '<p class="obs">None yet. Add a TRP or target, then drag it on the map, tap the map or type its grid.</p>') +
      '<p class="r"><button type="button" data-rg="tadd" data-k="trp">Add a TRP</button><button type="button" data-rg="tadd" data-k="tgt">Add a target</button><button type="button" data-rg="tadd" data-k="dead">Add dead space</button>' +
      '<button type="button" data-rg="los"' + (ST.busy.los ? " disabled" : "") + ">" + (ST.busy.los ? "Checking line of sight…" : "Check line of sight") + "</button>" +
      (W.OSAP_TERRAIN_ANALYSIS && W.OSAP_TERRAIN_ANALYSIS.viewshedAt ? '<button type="button" data-rg="vs">Show dead space (viewshed)</button>' : "") + "</p>" +
      (ST.err.los ? '<p class="bad">' + esc(ST.err.los) + "</p>" : "") + '<p class="obs">Line of sight is worked out on the terrain model only (no trees, buildings or berms): ground truth is what you see from the position.</p>';
    return h;
  }

  /* ---------- the PDF ---------- */
  /* the diagram's frame, north up: a box round the given points */
  function frame(P) {
    var c = P[0], xs = P.map(function (p) { return local(c, p); }), Wd = 640, Hd = 480, pad = 22;
    var x0 = Math.min.apply(null, xs.map(function (q) { return q[0]; })), x1 = Math.max.apply(null, xs.map(function (q) { return q[0]; })), y0 = Math.min.apply(null, xs.map(function (q) { return q[1]; })), y1 = Math.max.apply(null, xs.map(function (q) { return q[1]; }));
    var mid = unlocal(c, [(x0 + x1) / 2, (y0 + y1) / 2]), s = Math.min((Wd - 2 * pad) / Math.max(50, x1 - x0), (Hd - 2 * pad) / Math.max(50, y1 - y0));
    return { c: mid, Wd: Wd, Hd: Hd, pad: pad, s: s };
  }
  /* satellite imagery under the diagram, each tile embedded as a data: picture (as the site survey's PDF, so iOS prints it) */
  function imagery(F) {
    var c = Math.cos(F.c[0] * R), esri = W.OSAP_ESRI ? W.OSAP_ESRI("World_Imagery") : "", eox = W.OSAP_HOST ? W.OSAP_HOST("sat") : "";
    var url = esri || eox, src = esri ? "Imagery \u00a9 Esri, Maxar, Earthstar Geographics and the GIS user community" : eox ? "Imagery: Sentinel-2 cloudless by EOX (Copernicus Sentinel data)" : "";
    if (!url) return Promise.resolve({ svg: "", src: "" });
    var zmax = esri ? 18 : 15, z = Math.max(3, Math.min(zmax, Math.ceil(Math.log(156543.03 * c * F.s * 2) / Math.LN2))), n = Math.pow(2, z);
    function tx(lon) { return (lon + 180) / 360 * n; }
    function ty(lat) { var t = Math.sin(lat * R); return (0.5 - Math.log((1 + t) / (1 - t)) / (4 * Math.PI)) * n; }
    function lon(x) { return x / n * 360 - 180; }
    function lat(y) { var k = Math.PI - 2 * Math.PI * y / n; return Math.atan(Math.sinh(k)) / R; }
    var nw = unlocal(F.c, [-F.Wd / 2 / F.s, F.Hd / 2 / F.s]), se = unlocal(F.c, [F.Wd / 2 / F.s, -F.Hd / 2 / F.s]), T = [];
    for (var y = Math.floor(ty(nw[0])); y <= Math.floor(ty(se[0])); y++) for (var x = Math.floor(tx(nw[1])); x <= Math.floor(tx(se[1])); x++) {
      if (y < 0 || y >= n || T.length >= 40) continue;
      var a = local(F.c, [lat(y), lon(x)]), b = local(F.c, [lat(y + 1), lon(x + 1)]);
      T.push({ u: url.replace("{z}", z).replace("{y}", y).replace("{x}", ((x % n) + n) % n), x: (F.Wd / 2 + a[0] * F.s).toFixed(1), y: (F.Hd / 2 - a[1] * F.s).toFixed(1), w: ((b[0] - a[0]) * F.s + 0.6).toFixed(1), h: ((a[1] - b[1]) * F.s + 0.6).toFixed(1) });
    }
    function one(t) {
      var ac = W.AbortController ? new AbortController() : null, tm = setTimeout(function () { if (ac) ac.abort(); }, 10000);
      return fetch(t.u, { mode: "cors", signal: ac ? ac.signal : undefined }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.blob(); })
        .then(function (bl) { return new Promise(function (ok, no) { var fr = new FileReader(); fr.onload = function () { ok(fr.result); }; fr.onerror = no; fr.readAsDataURL(bl); }); })
        .then(function (d) { clearTimeout(tm); t.d = d; }, function () { clearTimeout(tm); });
    }
    return Promise.all(T.map(one)).then(function () {
      var got = T.filter(function (t) { return t.d; }).length;
      return { svg: T.map(function (t) { return '<image href="' + esc(t.d || t.u) + '" x="' + t.x + '" y="' + t.y + '" width="' + t.w + '" height="' + t.h + '" preserveAspectRatio="none"/>'; }).join(""), src: src, got: got, n: T.length };
    });
  }
  function diagramPts(r) {
    var z = r.mode === "survey" ? zone(r) : null, len = reach(r), P = [r.fp, dest(r.fp, r.left, len), dest(r.fp, r.right, len)];
    if (z) P = P.concat(z.outer); else { for (var i = 0; i <= 12; i++) P.push(dest(r.fp, r.left + sector(r.left, r.right) * i / 12, len)); P.push(dest(r.fp, r.left + 180 + sector(r.left, r.right) / 2, len * 0.08)); }
    r.tg.forEach(function (t) { if (t.at) P.push(t.at); });
    return P;
  }
  function diagram(img, F) {
    var r = ST.r, Wd = F.Wd, Hd = F.Hd, s = F.s, sat = !!(img && img.svg), dec = decl(r);
    function P(p) { var q = local(F.c, p); return [(Wd / 2 + q[0] * s).toFixed(1), (Hd / 2 - q[1] * s).toFixed(1)]; }
    function pl(a) { return a.map(function (p) { return P(p).join(","); }).join(" "); }
    function txt(p, t, o) { var q = P(p); return '<text x="' + (+q[0] + ((o && o.dx) || 6)) + '" y="' + (+q[1] + ((o && o.dy) || 4)) + '" font-size="' + ((o && o.fs) || 10) + '" font-weight="700" stroke="#fff" stroke-width="3" paint-order="stroke" fill="' + ((o && o.c) || "#000") + '">' + esc(t) + "</text>"; }
    var out = '<svg viewBox="0 0 ' + Wd + " " + Hd + '" xmlns="http://www.w3.org/2000/svg" font-family="system-ui,sans-serif" font-size="11"><rect width="' + Wd + '" height="' + Hd + '" fill="#f7f8f6"/>' + (sat ? img.svg : "");
    var z = r.mode === "survey" ? zone(r) : null, len = reach(r), w = sector(r.left, r.right), mid = n360(r.left + w / 2), h = r.flw / 2, FL = dest(r.fp, mid - 90, h), FR = dest(r.fp, mid + 90, h);
    if (z) out += '<polygon points="' + pl(z.outer) + '" fill="#ff6f00" fill-opacity=".1" stroke="#ff6f00" stroke-width="1.6" stroke-dasharray="6 4"/><polygon points="' + pl(z.impact) + '" fill="#d50000" fill-opacity=".14" stroke="#d50000" stroke-width="2.2"/>';
    /* range rings for the card: round steps out to the reach */
    if (!z) { var step = [50, 100, 200, 250, 500, 1000].filter(function (m) { return len / m <= 6; })[0] || 1000; for (var m = step; m < len; m += step) { var arc = []; for (var i = 0; i <= 24; i++) arc.push(dest(r.fp, r.left + w * i / 24, m)); out += '<polyline points="' + pl(arc) + '" fill="none" stroke="' + (sat ? "#fff" : "#666") + '" stroke-width="1.1" stroke-dasharray="3 3"/>' + txt(arc[24], m + " m", { fs: 8.5, dx: 3 }); } }
    if (+r.obs.mel > 0) { var me = []; for (var j = 0; j <= 24; j++) me.push(dest(r.fp, r.left + w * j / 24, +r.obs.mel)); out += '<polyline points="' + pl(me) + '" fill="none" stroke="#00838f" stroke-width="2" stroke-dasharray="7 4"/>' + txt(me[12], "MEL " + fmtM(+r.obs.mel), { c: "#006064" }); }
    out += '<line x1="' + P(FL)[0] + '" y1="' + P(FL)[1] + '" x2="' + P(dest(FL, r.left, len))[0] + '" y2="' + P(dest(FL, r.left, len))[1] + '" stroke="#00838f" stroke-width="2.4"/><line x1="' + P(FR)[0] + '" y1="' + P(FR)[1] + '" x2="' + P(dest(FR, r.right, len))[0] + '" y2="' + P(dest(FR, r.right, len))[1] + '" stroke="#00838f" stroke-width="2.4"/>';
    out += txt(dest(FL, r.left, len * 0.6), "L " + azTxt(r.left, dec), { c: "#006064" }) + txt(dest(FR, r.right, len * 0.6), "R " + azTxt(r.right, dec), { c: "#006064" });
    if (h > 0) out += '<line x1="' + P(FL)[0] + '" y1="' + P(FL)[1] + '" x2="' + P(FR)[0] + '" y2="' + P(FR)[1] + '" stroke="#000" stroke-width="3.5"/>';
    if (z) out += txt(z.impact[Math.floor(z.impact.length / 2)], "X " + fmtM(figs(r).x), { c: "#b71c1c" });
    if (z && r.auto.osm && r.auto.osm.key === geoKey(r)) r.auto.osm.items.forEach(function (it) { if (it.k === "bldg") return; var q = P(it.at); out += '<circle cx="' + q[0] + '" cy="' + q[1] + '" r="2.8" fill="' + HZ[it.k].c + '" stroke="#fff" stroke-width=".7"/>'; });
    r.tg.forEach(function (t, i) { if (!t.at) return; var q = P(t.at); out += (t.k === "dead" ? '<rect x="' + (+q[0] - 5) + '" y="' + (+q[1] - 5) + '" width="10" height="10" fill="' + TK.dead.c + '" fill-opacity=".6" stroke="#000"/>' : '<circle cx="' + q[0] + '" cy="' + q[1] + '" r="4.5" fill="' + TK[t.k].c + '" stroke="#000"/>') + txt(t.at, tgLabel(r, i)); });
    var f0 = P(r.fp); out += '<circle cx="' + f0[0] + '" cy="' + f0[1] + '" r="5" fill="#006064" stroke="#fff" stroke-width="1.5"/>' + txt(r.fp, "FP", { dy: 14 });
    /* true north, and magnetic north beside it when the declination is known */
    out += '<rect x="' + (Wd - 64) + '" y="6" width="58" height="54" rx="3" fill="#fff" fill-opacity=".88"/><path d="M' + (Wd - 46) + " 50 L" + (Wd - 40) + " 28 L" + (Wd - 34) + ' 50 Z" fill="#333"/><text x="' + (Wd - 45) + '" y="22" font-weight="700" font-size="10">TN</text>';
    if (dec != null) { var mx = Wd - 20, a = -dec * R; out += '<line x1="' + mx + '" y1="50" x2="' + (mx - Math.sin(a) * 20).toFixed(1) + '" y2="' + (50 - Math.cos(a) * 20).toFixed(1) + '" stroke="#b71c1c" stroke-width="2"/><text x="' + (mx - 7) + '" y="22" font-weight="700" font-size="10" fill="#b71c1c">MN</text>'; }
    var bar = [25, 50, 100, 200, 250, 500, 1000, 2000].filter(function (m) { return m * s <= Wd / 4; }).pop() || 25;
    out += '<rect x="' + (F.pad - 6) + '" y="' + (Hd - F.pad - 20) + '" width="' + (bar * s + 12).toFixed(1) + '" height="28" rx="3" fill="#fff" fill-opacity=".85"/><line x1="' + F.pad + '" y1="' + (Hd - F.pad) + '" x2="' + (F.pad + bar * s).toFixed(1) + '" y2="' + (Hd - F.pad) + '" stroke="#333" stroke-width="3"/><text x="' + F.pad + '" y="' + (Hd - F.pad - 6) + '">' + fmtM(bar) + "</text>";
    if (sat && img.got) out += '<text x="' + (Wd - 6) + '" y="' + (Hd - 6) + '" text-anchor="end" font-size="8.5" fill="#fff" stroke="#000" stroke-width="2" paint-order="stroke">' + esc(img.src) + "</text>";
    return out + "</svg>";
  }
  function tr(a) { return "<tr>" + a.map(function (x) { return "<td>" + x + "</td>"; }).join("") + "</tr>"; }
  function tgTable(r, card) {
    var dec = decl(r);
    return "<table>" + (card ? '<colgroup><col style="width:11%"><col style="width:17%"><col style="width:14%"><col style="width:8%"><col style="width:16%"><col style="width:10%"><col style="width:10%"><col style="width:14%"></colgroup>' : '<colgroup><col style="width:13%"><col style="width:24%"><col style="width:17%"><col style="width:10%"><col style="width:20%"><col style="width:16%"></colgroup>') + "<thead><tr><th>No.</th><th>Description</th><th>Grid</th><th>Range</th><th>Azimuth</th>" + (card ? "<th>Elevation</th><th>Ammo</th>" : "") + "<th>Line of sight (From sources)</th></tr></thead><tbody>" +
      (r.tg.length ? r.tg.map(function (t, i) {
        var d = t.at ? dist(r.fp, t.at) : null, b = t.at ? bearing(r.fp, t.at) : null, L0 = losFor(r, t);
        return tr([esc(tgLabel(r, i)) + " " + TK[t.k].n, esc(t.d || ""), t.at ? esc(grid(t.at)) : "-", d != null ? fmtM(d) : "-", b != null ? esc(azTxt(b, dec)) + (dec != null ? "; " + dir3(b) + "° true" : "") : "-"].concat(card ? [esc(t.el || ""), esc(t.ammo || "")] : [],
          [!L0 || t.k === "dead" ? "" : L0.los === "CLEAR" ? "Clear" : L0.los === "BLOCKED" ? "Masked at " + fmtM(L0.block_m) : "Unknown"]));
      }).join("") : tr(["-", "None recorded", "", "", ""].concat(card ? ["", ""] : [], [""]))) + "</tbody></table>";
  }
  function printSheet(img, F) {
    var r = ST.r, card = r.mode === "card", dec = decl(r), f = figs(r), z = zone(r), E = r.auto.elev && r.auto.elev.key === r.fp.join(",") ? r.auto.elev : null, d = D.createElement("div"); d.className = "rgp";
    var h = "<p>" + (card ? "Range card with the fields of DA Form 5517; OSAP's own card, not the official form." : "Range survey with a cone surface danger zone drawn from the published small arms table as a planning sketch; range control approves the SDZ.") +
      " Status: <b>" + (r.status === "complete" ? "Complete (user's call)" : "Draft") + "</b>. Values marked From sources were looked up by OSAP and are not surveyed. Not analyst-approved, not AI.</p>";
    if (card) {
      h += "<h2>Card</h2><table><tbody>" + tr(["Unit", esc(r.obs.unit || "________________"), "Weapon", esc(r.obs.weapon || "________________")]) + tr(["Position", esc(grid(r.fp)) + (E ? ", " + Math.round(E.z) + " m MSL (From sources)" : ""), "Date", esc(r.obs.cdate || "")]) +
        tr(["Position description", esc(r.obs.pos_desc || ""), "Declination", dec != null ? Math.abs(dec).toFixed(1) + "° " + (dec >= 0 ? "E" : "W") + " (WMM2025)" : "-"]) +
        tr(["Left limit", esc(azTxt(r.left, dec)), "Right limit", esc(azTxt(r.right, dec))]) + tr(["Max engagement line", +r.obs.mel > 0 ? fmtM(+r.obs.mel) : "-", "Sector", Math.round(sector(r.left, r.right)) + "° / " + Math.round(sector(r.left, r.right) * MIL) + " mils"]) + "</tbody></table>";
    } else {
      h += "<h2>Range</h2><table><tbody>" + tr(["Firing line center", esc(grid(r.fp)) + (E ? ", " + Math.round(E.z) + " m MSL (From sources)" : "")]) + tr(["Firing line width", r.flw + " m"]) +
        tr(["Left / right limits", esc(azTxt(r.left, dec)) + " to " + esc(azTxt(r.right, dec)) + (dec != null ? " (" + dir3(r.left) + "° to " + dir3(r.right) + "° true)" : "")]) +
        tr(["Weapon / ammunition", f ? (f.row ? esc(f.row.n) : "Other (figures entered by the user)") : "Not chosen"]) +
        (f ? tr(["SDZ figures", "Distance X " + f.x.toLocaleString("en-US") + " m; Area A " + (f.a || 0) + " m; dispersion " + r.disp + "°" + (f.row && f.row.vh != null ? "; ricochet vertical hazard " + f.row.vh + " m" : "") + ". Source: " + esc(f.mine ? "entered by the user" : TBL.source.title + ", " + f.src)]) : "") + "</tbody></table>";
    }
    h += '<div class="rgdg"><h2>' + (card ? "Sector sketch (north up)" : "SDZ diagram (north up)") + "</h2>" + diagram(img, F) + (img && img.svg && img.got ? "" : "<p>No satellite imagery could be loaded for the diagram.</p>") + "</div>";
    h += "<h2>" + (card ? "Data section" : "Targets and reference points") + "</h2>" + tgTable(r, card);
    if (card) {
      h += "<h2>FPL / PDF and remarks</h2><table><tbody>" + tr(["FPL / PDF", esc(r.obs.fpl || "")]) + tr(["Remarks", esc(r.obs.card_rem || "")]) + "</tbody></table>";
    } else {
      var O = r.auto.osm;
      if (z && O && O.key === geoKey(r)) h += "<h2>Inside the SDZ (From sources: OpenStreetMap, " + esc(stamp(O.at)) + ")</h2><p>" + (O.bldg.impact + O.bldg.a) + " buildings (" + O.bldg.impact + " in the impact area). Only what is mapped.</p><table><thead><tr><th>What</th><th>Where</th><th>Source</th></tr></thead><tbody>" +
        (O.items.length ? O.items.slice(0, 40).map(function (it) { return tr([esc(HZ[it.k].n + (it.name ? ": " + it.name : "")), esc(it.where), esc(it.url)]); }).join("") : tr(["Nothing mapped", "", ""])) + "</tbody></table>";
      SURVEY_SECS.forEach(function (s) {
        h += "<h2>" + esc(SECS[s].h) + '</h2><table><colgroup><col style="width:32%"><col style="width:40%"><col style="width:28%"></colgroup><thead><tr><th>Item</th><th>Surveyed</th><th>From sources (not surveyed)</th></tr></thead><tbody>' +
          SECS[s].f.map(function (x) { return tr([esc(x[1]), esc(r.obs[x[0]] || "________________"), esc(autoFor(x[0]) || "")]); }).join("") + "</tbody></table>";
      });
    }
    h += "<p>Sources: " + (card ? "" : "SDZ figures " + esc(TBL ? TBL.source.title + " (" + TBL.source.excerpts + ") " + TBL.source.url : "") + "; places in the SDZ OpenStreetMap contributors (https://www.openstreetmap.org/copyright); ") + "line of sight and elevation OSAP terrain model (terrain only); declination WMM2025. Printed " + esc(stamp(Date.now())) + ".</p>";
    d.innerHTML = h;
    return d;
  }

  /* ---------- events ---------- */
  var tapOn = false;
  function tapStart(what) { ST.arm = what; if (!tapOn) { map.on("click", onTap); tapOn = true; } map.getContainer().style.cursor = "crosshair"; paint(); }
  function tapEnd() { ST.arm = ""; if (tapOn) { map.off("click", onTap); tapOn = false; } map.getContainer().style.cursor = ""; }
  function onTap(ev) {
    var what = ST.arm, r = ST.r, p = [+ev.latlng.lat.toFixed(6), +L.Util.wrapNum(ev.latlng.lng, [-180, 180], true).toFixed(6)]; tapEnd();
    if (what === "fp") setFp(p);
    else if (what === "L" || what === "R") { var b = Math.round(bearing(r.fp, p)); if (what === "L") r.left = b; else r.right = b; changed(true); }
    else if (/^t\d+$/.test(what)) { var t = r.tg[+what.slice(1)]; if (t) { t.at = p; changed(false); } }
  }
  function changed(geo) { ST.r = cleanRec(ST.r) || ST.r; keep(); paint(); draw(); drawHz(); if (geo) fillSoon(); }
  function setFp(p) { ST.r.fp = p; changed(false); fill(); }
  function onClick(ev) {
    var b = ev.target.closest && ev.target.closest("[data-rg]"); if (!b || !ST.r) return;
    var k = b.getAttribute("data-rg"), r = ST.r, i = +b.getAttribute("data-i");
    if (k === "close") close();
    else if (k === "save") { ST.saved = true; var c = saveRec(r); if (c) { ST.r = c; toast("Saved in My places"); } else ST.saved = false; paint(); }
    else if (k === "mode") { r.mode = b.getAttribute("data-m") === "card" ? "card" : "survey"; keep(); paint(); draw(); drawHz(); fitMap(); if (r.mode === "survey" && (!r.auto.osm || r.auto.osm.key !== geoKey(r))) fill("osm"); }
    else if (k === "tapfp") { if (ST.arm === "fp") { tapEnd(); paint(); } else tapStart("fp"); }
    else if (k === "tapL" || k === "tapR") { var a = k.slice(3); if (ST.arm === a) { tapEnd(); paint(); } else tapStart(a); }
    else if (k === "ttap") { if (ST.arm === "t" + i) { tapEnd(); paint(); } else tapStart("t" + i); }
    else if (k === "show") { fitMap(); if (W.OSAP_SPLIT && W.OSAP_SPLIT.on() && W.innerWidth <= 700 && W.OSAP_SPLIT.stop) try { W.OSAP_SPLIT.stop(el, "min"); } catch (x) {} }
    else if (k === "grid") { var inp = el.querySelector('[data-f="grid"]'), gp = G() && G().parse(inp && inp.value); if (gp) setFp([+gp.lat.toFixed(6), +gp.lon.toFixed(6)]); else if (inp) { inp.setCustomValidity("Not a grid OSAP can read"); inp.reportValidity(); } }
    else if (k === "refresh") fill();
    else if (k === "tadd") {
      if (r.tg.length >= MAXT) return;
      /* a new point starts inside the sector, at a fraction of the reach, so it is on the map at once and can be dragged */
      var kk = TK[b.getAttribute("data-k")] ? b.getAttribute("data-k") : "trp", n0 = r.tg.length, at = dest(r.fp, r.left + sector(r.left, r.right) * ((n0 % 5) + 1) / 6, Math.min(reach(r), 1500) * (0.3 + 0.1 * (n0 % 4)));
      r.tg.push({ id: rid("t"), k: kk, at: [+at[0].toFixed(6), +at[1].toFixed(6)], d: "", ammo: "", el: "", rem: "" }); changed(false);
      var ins = el.querySelectorAll('[data-tg="d"]'); if (ins.length) ins[ins.length - 1].focus();
    }
    else if (k === "tdel") { r.tg.splice(i, 1); changed(false); }
    else if (k === "los") checkLos();
    else if (k === "vs") { var T = W.OSAP_TERRAIN_ANALYSIS; if (T && T.viewshedAt) T.viewshedAt([r.fp[0], r.fp[1]]); }
    else if (k === "medplan") { if (W.OSAP_MEDPLAN && W.OSAP_MEDPLAN.open) W.OSAP_MEDPLAN.open({ at: r.fp.slice() }); }
    else if (k === "del") { if (!W.confirm("Delete " + r.name + " from this browser?")) return; removeRec(r.id); ST.saved = false; r.id = rid("rg"); paint(); }
    else if (k === "pdf") {
      if (!W.OSAP_PDF || b.disabled) return;
      b.disabled = true; b.textContent = "Loading the map…";
      var F = frame(diagramPts(r)), hold = D.createElement("div"); hold.style.cssText = "position:absolute;left:-9999px;top:0;width:800px"; D.body.appendChild(hold);
      imagery(F).catch(function () { return null; }).then(function (img) {
        var sh = printSheet(img, F); hold.appendChild(sh); b.disabled = false; b.textContent = "Export PDF";
        var p = W.OSAP_PDF.panel(sh, { title: (r.mode === "card" ? "Range card: " : "Range survey: ") + r.name }); hold.remove(); return p;
      });
    }
  }
  function onChange(ev) {
    var t = ev.target, f = t.getAttribute && t.getAttribute("data-f"), r = ST.r; if (!r) return;
    var o = t.getAttribute && t.getAttribute("data-o"); if (o) { r.obs[o] = String(t.value).slice(0, 2000); keep(); if (o === "mel" || o === "media") { paint(); draw(); } return; }
    var tg = t.getAttribute && t.getAttribute("data-tg"), x = tg ? r.tg[+t.getAttribute("data-i")] : null;
    if (x) {
      if (tg === "g") { var gp = G() && G().parse(t.value); if (gp) x.at = [+gp.lat.toFixed(6), +gp.lon.toFixed(6)]; else if (!t.value.trim()) x.at = null; else { t.setCustomValidity("Not a grid OSAP can read"); t.reportValidity(); return; } }
      else if (tg === "k") x.k = TK[t.value] ? t.value : "trp";
      else x[tg] = String(t.value).slice(0, tg === "d" ? 200 : 60);
      changed(false); return;
    }
    if (!f || f === "grid") return;
    var v = t.value, n = parseFloat(v), geo = false;
    if (f === "pick") { if (v) openRec(get(v)); return; }
    if (f === "name") r.name = String(v).trim().slice(0, 80) || "Range";
    else if (f === "status") r.status = v === "complete" ? "complete" : "draft";
    else if (f === "ref") r.ref = REFS[v] ? v : "mag";
    else if (f === "left" || f === "right") { var tt = toTrue(n, decl(r) == null ? "true" : r.ref, decl(r)); if (tt != null) { r[f] = Math.round(tt * 10) / 10; geo = true; } }
    else if (f === "flw" && isFinite(n)) { r.flw = n; geo = true; }
    else if (f === "wpn") { r.wpn = v; geo = true; }
    else if (f === "disp") { r.disp = +v === 2 ? 2 : 5; geo = true; }
    else if ((f === "ox" || f === "oa") && (isFinite(n) || v === "")) { r[f] = v === "" ? null : n; geo = true; }
    changed(geo);
  }
  var fillT = null;
  function fillSoon() { clearTimeout(fillT); fillT = setTimeout(function () { if (isOpen() && ST.r.mode === "survey") fill("osm"); }, 700); }
  var obT = null;
  function onInput(ev) {
    var t = ev.target, r = ST.r; if (!r) return;
    var o = t.getAttribute && t.getAttribute("data-o"); if (o) { r.obs[o] = String(t.value).slice(0, 2000); clearTimeout(obT); obT = setTimeout(keep, 400); return; }
    var tg = t.getAttribute && t.getAttribute("data-tg"), x = tg ? r.tg[+t.getAttribute("data-i")] : null;
    if (x && (tg === "d" || tg === "el" || tg === "ammo")) { x[tg] = String(t.value).slice(0, tg === "d" ? 200 : 60); clearTimeout(obT); obT = setTimeout(keep, 400); }
  }

  /* ---------- open and close ---------- */
  function openRec(rec, mode) { if (!rec) return; ST.r = rec; if (mode) ST.r.mode = mode === "card" ? "card" : "survey"; ST.saved = true; ST.err = { osm: "", los: "", el: "" }; show(); }
  function show() {
    el.hidden = false; paint(); draw(); drawHz();
    var r = ST.r; if (!r.auto.osm || r.auto.osm.key !== geoKey(r) || !r.auto.elev) fill(); else fill("none");
    table().then(function () { if (isOpen()) { paint(); draw(); fitMap(); if (ST.r.mode === "survey" && (!ST.r.auto.osm || ST.r.auto.osm.key !== geoKey(ST.r))) fill("osm"); } }, function () { if (isOpen()) paint(); });
    fitMap();
    var f = el.querySelector('[data-rg="close"]'); if (f) f.focus({ preventScroll: true });
  }
  /* the map shows the whole sector (the SDZ in the survey), zoomed in for a short card */
  function fitMap() { try { map.fitBounds(L.latLngBounds(diagramPts(ST.r)).pad(0.15), { maxZoom: 16 }); } catch (x) {} }
  function open(o) {
    o = o || {}; ensure(); tapEnd(); ST.run.osm++; ST.run.los++; ST.run.el++; ST.busy = { osm: false, los: false, el: false };
    if (o.id) { var rec = get(o.id); if (rec) { openRec(rec, o.mode); return; } }
    var at = pt(o.at);
    if (!at) { var Ar = W.TSAP && W.TSAP.areaApi, P = Ar && Ar.area && Ar.area(); if (P && P.length > 2) { var la = 0, lo = 0; P.forEach(function (p) { la += p[0]; lo += p[1]; }); at = [la / P.length, lo / P.length]; } }
    if (!at) { var c = map.getCenter(); at = [+c.lat.toFixed(6), +L.Util.wrapNum(c.lng, [-180, 180], true).toFixed(6)]; }
    /* a saved range within 30 m of the point opens instead of a second one */
    var near = list().filter(function (x) { return dist(x.fp, at) < 30; })[0];
    if (near) { openRec(near, o.mode); return; }
    ST.r = newRec(Object.assign({}, o, { at: at })); ST.saved = false; ST.err = { osm: "", los: "", el: "" };
    show();
  }
  function close() { tapEnd(); ST.run.osm++; ST.run.los++; ST.run.el++; ST.busy = { osm: false, los: false, el: false }; if (el) el.hidden = true; layer.clearLayers(); hzLayer.clearLayers(); mkLayer.clearLayers(); }
  W.OSAP_RANGE = { open: open, close: close, isOpen: isOpen, list: list, get: get, remove: removeRec, core: CORE, KEY: KEY, table: table, _print: printSheet,
    state: function () { return { r: ST.r ? JSON.parse(JSON.stringify(ST.r)) : null, saved: ST.saved, busy: Object.assign({}, ST.busy), err: Object.assign({}, ST.err), sdz: ST.r ? zone(ST.r) : null, tableLoaded: !!TBL }; } };
})(typeof window !== "undefined" ? window : this);
