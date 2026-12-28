/* AXIOM OSAP: infrastructure sites on the map, in Map overlays > Infrastructure (#ml-infra, after the other infrastructure rows;
   Roads stays last). Not a data set: it never filters reports. Loaded when the page is idle; the country's sites
   (data/infra/<cc>/<layer>.json, built weekly by tools/build_infra.mjs) load one layer at a time, when its switch is turned on.
   - Airfields and heliports: every airport, airstrip, helipad and seaplane base in OurAirports (public domain) that is not closed.
     Small fields stay unnamed unless their name says what they are (a private strip is often named after its owner).
   - Ports and harbours: seaports in the NGA World Port Index (public domain) and UN/LOCODE, plus ports and ferry terminals in
     OpenStreetMap.
   Each site is merged from every source that lists it; the popup names the others under "Also listed by".
   - Dams: named dams in OpenStreetMap and Wikidata.
   - Submarine cables: cables and landing points from TeleGeography (CC BY-NC-SA, non-commercial; marked so it can be removed).
   - Power plants of every fuel (coal, gas, oil and diesel, nuclear, hydro, pumped storage, solar, wind on and offshore, geothermal,
     biomass and waste, tidal, battery): WRI Global Power Plant Database (CC BY 4.0, frozen in 2021) leads, Wikidata and OpenStreetMap
     add the rest. Each fuel has its own colour and can be filtered. The switch sits with the power grid (#pwr-sec) when that block is
     on the page; osap-power.js hands it here.
   - Refineries, LNG and oil terminals, fuel depots and oil and gas pipelines (OpenStreetMap).
   - Railways and stations: main and branch lines and railway stations (OpenStreetMap), stations also from Wikidata.
   - Bridges and tunnels: 150 m and longer on motorways, main roads and railways, with weight and height limits where mapped
     (OpenStreetMap, Wikidata). From street level (zoom 13) assets/osap-bridges.js, loaded the first time the switch is turned on,
     adds every bridge in view read live from OpenStreetMap with a crossing summary (limits, width, structure, what it crosses);
     the stored OpenStreetMap bridges it covers step aside. Mobility planning should still check the crossing on the ground.
   - Water and sewage works: drinking water treatment, desalination and sewage plants (OpenStreetMap, Wikidata).
   - Telephone exchanges: central offices of the fixed telephone network (OpenStreetMap, Wikidata).
   - Government, prisons and border crossings; police and fire stations (OpenStreetMap, Wikidata). Facility names only.
   Big sites (large and medium airports, large and medium ports, cable routes) draw at every zoom; the rest from zoom 8, or sooner
   when only a few are in view. Nothing here changes a record; each point keeps its source link, licence and a SHA-256
   fingerprint. window.OSAP_INFRA {set, state, load, kinds}. */
(function () {
  "use strict";
  if (/[?&](watchscan|wopen)=/.test(location.search)) return;
  var D = document, W = window;
  var KINDS = [
    { k: "af", name: "Airfields and heliports", sub: "Every airport, airstrip and heliport (OurAirports, OpenStreetMap). Small fields from zoom 8", items: ["af"] },
    { k: "port", name: "Ports and harbors", sub: "Seaports (NGA World Port Index, UN/LOCODE), ports and ferry terminals (OpenStreetMap)", items: ["port"] },
    { k: "dam", name: "Dams", sub: "Named dams (OpenStreetMap, Wikidata)", items: ["dam"] },
    { k: "cable", name: "Submarine cables", sub: "Cables and landing points (TeleGeography, non-commercial)", items: ["lp"], lines: "cable" },
    { k: "plant", name: "Power plants", sub: "Every fuel, colored by fuel (WRI, Wikidata, OpenStreetMap). Small plants from zoom 8", items: ["plant"], pwr: true },
    { k: "rail", name: "Railways and stations", sub: "Main and branch lines, railway stations (OpenStreetMap, Wikidata). Stations from zoom 8", items: ["stn"], lines: "rail" },
    { k: "bridge", name: "Bridges and tunnels", sub: "Major ones (150 m and longer) at any zoom; zoom in to street level for every bridge in view with its limits, width, structure and what it crosses (OpenStreetMap, live)", items: ["br", "tn"] },
    { k: "water", name: "Water and sewage works", sub: "Drinking water treatment, desalination and sewage plants (OpenStreetMap, Wikidata)", items: ["wat"] },
    { k: "telecom", name: "Telephone exchanges", sub: "Central offices of the fixed telephone network (OpenStreetMap, Wikidata)", items: ["tx"] },
    { k: "gov", name: "Government, prisons and border crossings", sub: "Ministries, parliaments, top courts, prisons, border crossings (OpenStreetMap, Wikidata)", items: ["gov"] },
    { k: "emg", name: "Police and fire stations", sub: "Police and fire stations (OpenStreetMap, Wikidata). From zoom 8, or sooner when few are in view", items: ["emg"] },
    { k: "fuel", name: "Refineries, fuel depots and pipelines", sub: "Refineries, LNG and oil terminals, fuel depots (OpenStreetMap, Wikidata), oil and gas pipelines (OpenStreetMap)", items: ["fuel"], lines: "pipe" }
  ];
  /* power plant fuels, in the order of the filter: [label, colour] */
  var FUELS = [["coal", "Coal", "#343a40"], ["gas", "Gas", "#f08c00"], ["oil", "Oil and diesel", "#8d5524"], ["nuclear", "Nuclear", "#ae3ec9"],
    ["hydro", "Hydro", "#1971c2"], ["pumped", "Pumped storage", "#4c6ef5"], ["solar", "Solar", "#f2c200"], ["wind", "Wind, onshore", "#12b886"],
    ["windoff", "Wind, offshore", "#0b7285"], ["geo", "Geothermal", "#c92a2a"], ["bio", "Biomass and waste", "#5c940d"], ["tidal", "Tidal and wave", "#15aabf"],
    ["battery", "Battery storage", "#e64980"], ["other", "Other or not listed", "#868e96"]];
  var RAIL = { M: ["Railway, main line", "#343a40", 2.6], B: ["Railway, branch line", "#6c757d", 1.9], X: ["Railway, military", "#c92a2a", 2], O: ["Railway", "#868e96", 1.6] };
  var PIPE = { gas: ["Gas pipeline", "#f08c00"], oil: ["Oil pipeline", "#6f4518"], fuel: ["Fuel pipeline", "#d9480f"] };
  var S = { on: {}, data: null, got: {}, busy: false, err: "", ix: null, cc: "", n: {}, off: {} };
  var SRC = { oa: "OurAirports", wpi: "NGA World Port Index", locode: "UN/LOCODE", osm: "OpenStreetMap", wd: "Wikidata", tg: "TeleGeography Submarine Cable Map", osc: "OpenStreetMap",
    wri: "WRI Global Power Plant Database", wdp: "Wikidata", wdf: "Wikidata", wdr: "Wikidata", wdb: "Wikidata", wdw: "Wikidata", wdt: "Wikidata", wdg: "Wikidata" };
  var LIC = { oa: "OurAirports (public domain)", wpi: "NGA World Port Index, Pub. 150 (public domain, U.S. Government)", osm: "&copy; OpenStreetMap contributors (ODbL)",
    locode: "UN/LOCODE, UNECE (free reuse)", wd: "Wikidata (CC0)", wdp: "Wikidata (CC0)", wdf: "Wikidata (CC0)", wdr: "Wikidata (CC0)", wdb: "Wikidata (CC0)", wdw: "Wikidata (CC0)", wdt: "Wikidata (CC0)", wdg: "Wikidata (CC0)", tg: "TeleGeography (CC BY-NC-SA 3.0, non-commercial use only)", osc: "&copy; OpenStreetMap contributors (ODbL)",
    wri: "WRI Global Power Plant Database (CC BY 4.0; last updated 2021)" };
  /* what each point is, its colour and whether it is big enough to draw at every zoom */
  var TYPE = {
    "af:L": ["Major airport", "#1864ab", 1], "af:M": ["Airport", "#1c7ed6", 1], "af:S": ["Airstrip", "#4dabf7", 0], "af:H": ["Heliport", "#9c36b5", 0], "af:W": ["Seaplane base", "#3bc9db", 0],
    "port:M": ["Seaport, large or medium", "#087f5b", 1], "port:P": ["Seaport, small", "#0ca678", 0], "port:O": ["Port (OpenStreetMap)", "#20c997", 0], "port:F": ["Ferry terminal", "#66a80f", 0],
    "dam:D": ["Dam", "#a0522d", 0], "lp:C": ["Cable landing point", "#c2255c", 0],
    "stn:S": ["Railway station", "#495057", 0],
    "br:H": ["Bridge, motorway or trunk road", "#e8590c", 0], "br:P": ["Bridge, main road", "#f08c00", 0], "br:R": ["Railway bridge", "#5c5f66", 0], "br:B": ["Bridge", "#d9480f", 0],
    "tn:H": ["Tunnel, motorway or trunk road", "#364fc7", 0], "tn:P": ["Tunnel, main road", "#4c6ef5", 0], "tn:R": ["Railway tunnel", "#5f3dc4", 0], "tn:B": ["Tunnel", "#4c6ef5", 0],
    "wat:W": ["Water treatment works", "#1c7ed6", 0], "wat:D": ["Desalination plant", "#0c8599", 1], "wat:S": ["Sewage works", "#795548", 0],
    "tx:E": ["Telephone exchange", "#7048e8", 0],
    "gov:M": ["Ministry or government office", "#1d3557", 1], "gov:E": ["Head of government or state", "#14213d", 1], "gov:L": ["Parliament", "#264653", 1],
    "gov:C": ["Supreme or constitutional court", "#3d405b", 1], "gov:J": ["Prison", "#6d597a", 0], "gov:X": ["Border crossing", "#b5179e", 0],
    "emg:P": ["Police station", "#1971c2", 0], "emg:F": ["Fire station", "#e03131", 0],
    "fuel:R": ["Oil refinery", "#5f3dc4", 1], "fuel:L": ["LNG terminal", "#e8590c", 1], "fuel:T": ["Fuel terminal or depot", "#9c6644", 0], "fuel:G": ["Oil or gas site", "#a17a5a", 0]
  };
  FUELS.forEach(function (f) { TYPE["plant:" + f[0]] = [f[0] === "other" ? "Power plant, fuel not listed" : f[1] + " power plant", f[2], 0]; });
  TYPE["plant:battery"][0] = "Battery storage"; TYPE["plant:pumped"][0] = "Pumped-storage hydro plant";
  /* big enough to draw at every zoom: the type says so, or a plant of 100 MW and up, or any nuclear plant */
  function isBig(i, ty) { return !!ty[2] || (i.k === "plant" && (i.t === "nuclear" || ((i.x && i.x.mw) || 0) >= 100)) || ((i.k === "br" || i.k === "tn") && ((i.x && i.x.len_m) || 0) >= 1000); }
  /* the official symbol for each kind of site: MIL-STD-2525D / APP-6 land installations in the neutral (civilian) frame, drawn by
     assets/osap-symbols.js (keys i_*). Power plants carry the fuel modifier where the standard has one (coal, gas, oil, hydro,
     geothermal, nuclear) and a dot in the fuel's colour, so the fuel filter and its colours still read on the map. */
  var SYM = { "af:L": "i_air", "af:M": "i_air", "af:S": "i_air", "af:W": "i_air", "af:H": "i_heli",
    "port:M": "i_port", "port:P": "i_port", "port:O": "i_port", "port:F": "i_ferry", "dam:D": "i_dam", "lp:C": "i_cable", "stn:S": "i_rail",
    "br:H": "i_bridge", "br:P": "i_bridge", "br:R": "i_bridge", "br:B": "i_bridge", "tn:H": "i_tunnel", "tn:P": "i_tunnel", "tn:R": "i_tunnel", "tn:B": "i_tunnel",
    "wat:W": "i_watert", "wat:D": "i_water", "wat:S": "i_sewage", "tx:E": "i_phone",
    "gov:M": "i_gov", "gov:E": "i_govlead", "gov:L": "i_gov", "gov:C": "i_gov", "gov:J": "i_prison", "gov:X": "i_customs", "emg:P": "i_police", "emg:F": "i_fire",
    "fuel:R": "i_petrol", "fuel:L": "i_natgas", "fuel:T": "i_pol", "fuel:G": "i_pol",
    "plant:coal": "i_coal", "plant:gas": "i_gas", "plant:oil": "i_oil", "plant:nuclear": "i_nuclear", "plant:hydro": "i_hydro", "plant:pumped": "i_hydro", "plant:geo": "i_geo",
    "plant:solar": "i_solar", "plant:wind": "i_wind", "plant:windoff": "i_wind", "plant:bio": "i_bio", "plant:battery": "i_battery", "plant:tidal": "i_water" };
  function symOf(t) { return SYM[t] || (/^plant:/.test(t) ? "i_gen" : null); }
  function haveSym(t) { var k = symOf(t); return !!(k && W.OSAP_SYM && W.OSAP_SYM.d[k] && W.OSAP_SYM.mark); }
  /* the fuel dot on a power plant's symbol */
  function badgeOf(t) { return null; }
  var MINZ = 8, FEW = 600;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function cc() { return (W.TSAP && W.TSAP.country) || ""; }
  function bust() { return "?t=" + Math.floor(Date.now() / 36e5); }
  function fmt(n) { return Math.round(n).toLocaleString("en-US"); }
  function anyOn() { return KINDS.some(function (x) { return S.on[x.k]; }); }
  function kindOf(i) { for (var j = 0; j < KINDS.length; j++) if (KINDS[j].items.indexOf(i.k) >= 0) return KINDS[j].k; return null; }

  /* ---------- data ---------- */
  /* each layer has its own file (data/infra/<cc>/<layer>.json), read the first time its switch is turned on */
  var busyN = 0;
  function has(ix, c, k) {
    var n = ix && ix.countries && ix.countries[c]; if (!n) return false;
    var x = KINDS.filter(function (y) { return y.k === k; })[0];
    return x.items.some(function (i) { return n[i]; }) || !!(x.lines && n[x.lines]);
  }
  function load(k, done) {
    var c = cc();
    if (S.cc !== c) { S.cc = c; S.got = {}; S.data = null; if (ptL) ptL.clearLayers(); if (lnL) lnL.clearLayers(); have = {}; haveL = {}; }
    if (S.got[k]) { if (done) done(); return; }
    if (S.got[k] === 0) return;   /* already being read */
    S.got[k] = 0; busyN++; S.busy = true; S.err = ""; paint();
    var fin = function (j) { busyN--; S.busy = busyN > 0; if (S.cc !== c) return; S.got[k] = j || { items: [], lines: [] }; S.data = view(); draw(); paint(); if (done) done(); };
    (S.ix ? Promise.resolve(S.ix) : fetch("data/infra/index.json" + bust()).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })).then(function (ix) {
      S.ix = ix;
      if (ix && ix.countries && !has(ix, c, k)) return fin(null);
      return fetch("data/infra/" + encodeURIComponent(c) + "/" + k + ".json" + bust()).then(function (r) {
        if (r.status === 404) return null;
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      }).then(fin);
    }).catch(function () { busyN--; S.busy = busyN > 0; delete S.got[k]; S.err = "The infrastructure list could not be read just now. Switch it off and on to try again."; paint(); });
  }
  /* every layer read so far, as one list */
  function view() {
    var d = { items: [], lines: [] };
    Object.keys(S.got).forEach(function (k) { var g = S.got[k]; if (g) { d.items = d.items.concat(g.items || []); d.lines = d.lines.concat(g.lines || []); } });
    return d;
  }

  /* ---------- map ---------- */
  var map = null, ptL = null, lnL = null, rend = null, lrend = null;
  var LBL = { icao: "ICAO", iata: "IATA", elev_ft: "Elevation", rw_m: "Longest runway", surface: "Runway surface", sched: "Scheduled flights", town: "Serves",
    size: "Harbor size", type: "Harbor type", shelter: "Shelter", max_len_m: "Largest vessel", chan_m: "Channel depth", anch_m: "Anchorage depth", unlocode: "UN/LOCODE",
    wpi: "World Port Index no.", ferry: "Ferry terminal", op: "Operator", height_m: "Height", purpose: "Purpose", river: "River", reservoir: "Reservoir", built: "Built",
    cables: "Cables landing here", military: "Military", fuel: "Fuel", method: "Method", mw: "Capacity", data_year: "Capacity as of", facility: "Facility",
    product: "Product", substance: "Carries", location: "Laid", diameter: "Diameter", usage: "Use", carries: "Carries", road: "Road", len_m: "Length",
    capacity: "Capacity", police: "Police type", maxweight: "Weight limit", maxheight: "Height limit", lanes: "Lanes", gauge: "Gauge (mm)", electrified: "Electrified", narrow: "Narrow gauge", kind: "Type", ref: "Code" };
  function val(k, v) {
    if (k === "elev_ft") return fmt(v) + " ft (" + fmt(v * 0.3048) + " m)";
    if (k === "rw_m") return fmt(v) + " m (" + fmt(v / 0.3048) + " ft)";
    if (/_m$/.test(k)) return fmt(v) + " m";
    if (k === "mw") return (v >= 10 ? fmt(v) : String(Math.round(v * 10) / 10)) + " MW";
    if (k === "sched" || k === "ferry" || k === "military" || k === "narrow") return "Yes";
    if (k === "maxweight" && /^[\d.]+$/.test(String(v))) return v + " t";
    if (k === "maxheight" && /^[\d.]+$/.test(String(v))) return v + " m";
    return String(v);
  }
  function pop(i) {
    var ty = TYPE[i.k + ":" + i.t] || ["Site", "#495057"], x = i.x || {};
    var rows = Object.keys(LBL).filter(function (k) { return x[k] != null && x[k] !== ""; }).map(function (k) { return "<dt>" + LBL[k] + "</dt><dd>" + esc(val(k, x[k])) + "</dd>"; }).join("");
    return '<div class="pop"><div class="tier" style="color:' + ty[1] + '">' + esc(ty[0]) + " · " + esc(SRC[i.s] || i.s) + "</div>" +
      "<h3>" + esc(i.nm || ty[0] + " (no name mapped)") + "</h3>" + (rows ? "<dl>" + rows + "</dl>" : "") + also(i) +
      '<p class="obs">' + (safeUrl(i.u) ? '<a href="' + esc(i.u) + '" target="_blank" rel="noopener noreferrer">Source record</a> · ' : "") + LIC[i.s] +
      "<br>" + esc(i.la.toFixed(4) + ", " + i.lo.toFixed(4)) + (W.MGRS_OF ? " · MGRS " + esc(W.MGRS_OF(i.la, i.lo)) : "") +
      (i.fp ? '<br>Fingerprint <code class="fp">' + esc(i.fp.slice(0, 16)) + "…</code>" : "") +
      (x.approx ? "<br>Placed to the nearest arc-minute by the source (about 2 km)." : "") +
      (i.s === "osm" ? "<br>Community-mapped; may be incomplete or out of date." : "") +
      (i.k === "br" ? "<br>Zoom in to street level and tap the bridge for its full crossing summary." : "") + "</p></div>";
  }
  /* the other sources that list the same site */
  function also(i) {
    var a = i.also || [];
    if (!a.length) return "";
    return '<p class="obs inf-also"><b>Also listed by</b> ' + a.map(function (o) {
      var t = esc(SRC[o.s] || o.s) + (o.nm ? " as \u201c" + esc(o.nm) + "\u201d" : "");
      return safeUrl(o.u) ? '<a href="' + esc(o.u) + '" target="_blank" rel="noopener noreferrer">' + t + "</a>" : t;
    }).join("; ") + ". " + a.map(function (o) { return LIC[o.s] || ""; }).filter(function (v, j, r) { return v && r.indexOf(v) === j; }).join(" · ") + "</p>";
  }
  function lpop(l) {
    var pipe = l.k === "pipe" || l.k === "rail", ty = l.k === "rail" ? RAIL[l.t] || RAIL.O : pipe ? PIPE[l.t] || PIPE.fuel : ["Submarine cable", l.c], x = l.x || {};
    var rows = pipe ? Object.keys(LBL).filter(function (k) { return x[k] != null && x[k] !== ""; }).map(function (k) { return "<dt>" + LBL[k] + "</dt><dd>" + esc(val(k, x[k])) + "</dd>"; }).join("") : "";
    return '<div class="pop"><div class="tier" style="color:' + esc(ty[1]) + '">' + esc(ty[0]) + " · " + esc(SRC[l.s] || l.s) + "</div><h3>" + esc(l.nm || ty[0] + (pipe ? " (no name mapped)" : "")) + "</h3>" +
      (rows ? "<dl>" + rows + "</dl>" : "") +
      '<p class="obs">' + (safeUrl(l.u) ? '<a href="' + esc(l.u) + '" target="_blank" rel="noopener noreferrer">Source record</a> · ' : "") + LIC[l.s] +
      (l.k === "rail" ? "<br>Community-mapped; track is joined per line and simplified to about 500 m, sidings and yards left out." :
        pipe ? "<br>Community-mapped and simplified to about 500 m; many pipelines are buried and unmapped." : "<br>Route as drawn by the source; the real cable path at sea is approximate.") +
      (l.fp ? '<br>Fingerprint <code class="fp">' + esc(l.fp.slice(0, 16)) + "…</code>" : "") + "</p></div>";
  }
  function lineKind(l) { return l.k === "pipe" ? "fuel" : l.k === "rail" ? "rail" : "cable"; }
  /* a line's box, worked out once */
  function lbox(l) {
    if (!l._b) { var s = 90, w = 180, n = -90, e = -180; l.g.forEach(function (ln) { ln.forEach(function (v) { if (v[0] < s) s = v[0]; if (v[0] > n) n = v[0]; if (v[1] < w) w = v[1]; if (v[1] > e) e = v[1]; }); }); l._b = L.latLngBounds([s, w], [n, e]); }
    return l._b;
  }
  /* a kind switched on from a My places folder with areas shows inside them only (assets/osap-places.js scope) */
  function scopes() {
    var P = W.OSAP_PLACES, o = {}; if (!P || !P.scope) return o;
    KINDS.forEach(function (x) { if (S.on[x.k]) o[x.k] = P.scope("ly:inf-" + x.k) || (x.k === "plant" ? P.scope("ly:pwr-plants") : null); });
    return o;
  }
  var have = {}, haveL = {}, cutSig = "";
  function draw() {
    if (!ptL || !map) return;
    var d = (S.data && S.cc === cc() && S.data) || { items: [], lines: [] };
    var b = map.getBounds().pad(0.25), z = map.getZoom(), inView = {}, n = { shown: {}, hidden: 0, total: {}, lines: {} };
    /* cable routes and pipelines: the ones crossing the view; what is already drawn stays (an open popup stays open) */
    var wantL = {}, sc = scopes(), P = W.OSAP_PLACES, sig = JSON.stringify(sc);
    if (sig !== cutSig) { cutSig = sig; Object.keys(haveL).forEach(function (id) { lnL.removeLayer(haveL[id]); delete haveL[id]; }); }
    (d.lines || []).forEach(function (l) {
      var k = lineKind(l); if (!S.on[k] || !l.g) return;
      n.lines[k] = (n.lines[k] || 0) + 1;
      if (b.intersects(lbox(l))) wantL[l.id] = l;
    });
    Object.keys(haveL).forEach(function (id) { if (!wantL[id]) { lnL.removeLayer(haveL[id]); delete haveL[id]; } });
    Object.keys(wantL).forEach(function (id) {
      if (haveL[id]) return;
      var l = wantL[id], lsc = sc[lineKind(l)], lg = lsc ? P.cutLines(lsc, l.g) : l.g; if (!lg.length) return;
      var pipe = l.k === "pipe", rail = l.k === "rail", ty = rail ? RAIL[l.t] || RAIL.O : pipe ? PIPE[l.t] || PIPE.fuel : null;
      haveL[id] = L.polyline(lg, { renderer: lrend, pane: "infln", color: ty ? ty[1] : l.c || "#0b7285", weight: rail ? ty[2] : pipe ? 2.2 : 2, opacity: pipe || rail ? 0.9 : 0.8,
        dashArray: pipe ? "6 3" : null, lgk: rail ? "inf:rail:" + l.t : pipe ? "inf:pipe:" + l.t : "inf:cable", lgl: ty ? ty[0] : "Submarine cable (TeleGeography)" })
        .bindPopup(lpop(l), { maxWidth: 320 }).addTo(lnL);
    });
    (d.items || []).forEach(function (i) {
      var k = kindOf(i); if (!k || !S.on[k] || i.la == null) return;
      if (k === "plant" && S.off[i.t]) return;
      /* where the live street-level bridge view covers it, an OpenStreetMap bridge is drawn there instead (with its details) */
      if (i.k === "br" && i.s === "osm" && W.OSAP_BRIDGES && W.OSAP_BRIDGES.covers(i.la, i.lo)) return;
      n.total[k] = (n.total[k] || 0) + 1;
      if (b.contains([i.la, i.lo]) && (!sc[k] || P.inScope(sc[k], i.la, i.lo))) (inView[k] = inView[k] || []).push(i);
    });
    /* each kind on its own: small sites show when few of that kind are in view, or from zoom 8 */
    var want = {};
    Object.keys(inView).forEach(function (k) {
      var few = inView[k].length <= FEW;
      inView[k].forEach(function (i) {
        var ty = TYPE[i.k + ":" + i.t] || ["Site", "#495057", 0];
        if (!isBig(i, ty) && !few && z < MINZ) { n.hidden++; return; }
        want[i.id] = [i, ty];
        n.shown[k] = (n.shown[k] || 0) + 1;
      });
    });
    /* keep what is already drawn (an open popup stays open when the map pans to show it); add only what is new.
       Every site is its official symbol on the shared canvas (thousands stay fast on a phone); big sites draw a little larger. */
    Object.keys(have).forEach(function (key) { if (!want[key]) { ptL.removeLayer(have[key]); delete have[key]; } });
    Object.keys(want).forEach(function (key) {
      if (have[key]) return;
      var i = want[key][0], ty = want[key][1], t = i.k + ":" + i.t, bg = isBig(i, ty);
      var huge = t === "af:L" || (i.k === "plant" && ((i.x && i.x.mw) || 0) >= 1000);
      var m = haveSym(t)
        ? W.OSAP_SYM.mark([i.la, i.lo], symOf(t), { renderer: rend, pane: "infpt", scale: huge ? 0.9 : bg ? 0.75 : 0.6, badge: badgeOf(t), lgk: "inf:" + t, lgl: ty[0] })
        : L.circleMarker([i.la, i.lo], { renderer: rend, pane: "infpt", radius: bg ? 6 : 4.5, color: "#fff", weight: 1.3, fillColor: ty[1], fillOpacity: 0.95, lgk: "inf:" + t, lgl: ty[0] });
      m.bindPopup(pop(i), { maxWidth: 320 }).addTo(ptL);
      have[key] = m;
    });
    S.n = n;
    map.fire("layeradd", { layer: ptL });
  }

  /* ---------- the block in Map overlays > Infrastructure ---------- */
  var sec = null;
  /* the plants switch lives with the power grid when that block is on the page */
  function pwrHome() { return !!D.getElementById("pwr-sec"); }
  function here(x) { return !(x.pwr && pwrHome()); }
  function kmsg(x) {
    var n = S.n || { total: {}, lines: {} }, t = n.total[x.k] || 0, l = (n.lines || {})[x.k] || 0;
    if (!t && !l) return x.name + ": " + (x.k === "plant" && Object.keys(S.off).length ? "none of the fuels picked" : "none listed for this country");
    return x.name + ": " + fmt(t) + (x.k === "cable" ? " landing points, " + fmt(l) + " cables" : x.k === "fuel" ? " sites, " + fmt(l) + " pipelines" : x.k === "rail" ? " stations, " + fmt(l) + " lines" : "") + " in this country";
  }
  function msg(only) {
    var ks = KINDS.filter(function (x) { return S.on[x.k] && (only ? x.k === only : here(x)); });
    if (!ks.length) return "";
    if (S.busy) return "Loading infrastructure sites…";
    if (S.err) return S.err;
    if (!S.data) return "";
    if (ks.some(function (x) { return !S.got[x.k]; })) return "Loading infrastructure sites…";
    var n = S.n || { shown: {}, total: {}, hidden: 0 }, bits = ks.map(kmsg);
    var ix = S.ix, stale = ix && ix.sources ? Object.keys(ix.sources).filter(function (k) { return ix.sources[k].ok === false; }).map(function (k) { return ix.sources[k].name; }) : [];
    var cv = ix && ix.sources && ix.sources.osm && ix.sources.osm.cover;
    return bits.join(". ") + "." + (cv && cv.tiles < cv.of ? " OpenStreetMap sites are still filling in: " + cv.tiles + " of " + cv.of + " map tiles read so far." : "") + (n.hidden ? " " + fmt(n.hidden) + " smaller sites in view appear when you zoom in." : "") +
      (ix && ix.at ? " List built " + String(ix.at).replace("T", " ") + "." : "") +
      (stale.length ? " Last refresh could not reach " + stale.join(", ") + "; their sites are from the run before." : "");
  }
  /* the fuel filter under the plants switch: one chip per fuel, with this country's count */
  function fuelHtml() {
    var c = {}; ((S.got.plant && S.got.plant.items) || []).forEach(function (i) { c[i.t] = (c[i.t] || 0) + 1; });
    return '<div class="inf-fuels" role="group" aria-label="Power plant fuels">' + FUELS.filter(function (f) { return c[f[0]] || S.off[f[0]]; }).map(function (f) {
      return '<button type="button" data-fuel="' + f[0] + '" aria-pressed="' + !S.off[f[0]] + '"><span style="background:' + f[2] + '"></span>' + esc(f[1]) + " " + fmt(c[f[0]] || 0) + "</button>";
    }).join("") + (Object.keys(S.off).length ? '<button type="button" data-fuel="*">Show all</button>' : "") + "</div>" +
      '<p class="mlkey pwr-m" aria-live="polite">' + esc(msg("plant")) + "</p>";
  }
  function fuel(f) {
    if (f === "*") S.off = {}; else if (S.off[f]) delete S.off[f]; else S.off[f] = 1;
    draw(); paint();
  }
  function secHtml() {
    return '<div class="inf-t">Transport, utility and energy sites</div>' + KINDS.map(function (x) {
      return '<label class="mlrow' + (x.pwr ? " inf-pwrrow" : "") + '"><input type="checkbox" data-inf="' + x.k + '"><span><b>' + esc(x.name) + "</b><i>" + esc(x.sub) + "</i></span></label>" +
        (x.pwr ? '<div data-inffuel hidden></div>' : "");
    }).join("") +
      '<p class="mlkey pwr-m" data-infmsg aria-live="polite" hidden></p>' +
      '<p class="mlkey pwr-m">Bridge and tunnel limits are as mapped; check a crossing on the ground before relying on it.</p>' +
      '<p class="mlkey pwr-m">OurAirports and NGA World Port Index (public domain) · UN/LOCODE (UNECE) · &copy; OpenStreetMap contributors (ODbL) · Wikidata (CC0) · WRI Global Power Plant Database (CC BY 4.0) · TeleGeography (CC BY-NC-SA, non-commercial).</p>';
  }
  function paint() {
    if (sec) {
      Array.prototype.forEach.call(sec.querySelectorAll("input[data-inf]"), function (i) { i.checked = !!S.on[i.getAttribute("data-inf")]; });
      var m = sec.querySelector("[data-infmsg]"), t = msg(); if (m) { m.textContent = t; m.hidden = !t; }
      var pr = sec.querySelector(".inf-pwrrow"); if (pr) pr.hidden = pwrHome();
    }
    /* the fuel filter: under whichever plants switch is showing */
    var ph = pwrHome();
    Array.prototype.forEach.call(D.querySelectorAll("[data-inffuel]"), function (h) {
      var mine = !!(sec && sec.contains(h)), show = !!S.on.plant && mine !== ph;
      h.hidden = !show; h.innerHTML = show ? fuelHtml() : "";
    });
    legend();
  }
  function legend() {
    if (!W.OSAP_LEGEND) return;
    if (!anyOn()) { W.OSAP_LEGEND.set("infra", ""); return; }
    var h = '<div class="lgh" style="font-weight:600;margin-bottom:2px">Infrastructure sites</div>';
    /* only the kinds of site this country has */
    var pc = {}, d = S.data || { items: [], lines: [] };
    (d.items || []).forEach(function (i) { pc[i.k + ":" + i.t] = 1; });
    Object.keys(TYPE).forEach(function (t) {
      var k = t.split(":")[0], kind = kindOf({ k: k }); if (!S.on[kind] || !pc[t]) return;
      if (k === "plant" && S.off[t.slice(6)]) return;
      var ty = TYPE[t];
      h += haveSym(t) ? '<div class="lg msyml">' + W.OSAP_SYM.sw(symOf(t), badgeOf(t)) + "<div>" + esc(ty[0]) + "</div></div>"
        : '<div class="lg"><span class="sw" style="background:' + ty[1] + ';border-radius:50%;width:10px;height:10px;border:1.5px solid #fff"></span><div>' + esc(ty[0]) + "</div></div>";
    });
    if (S.on.cable) h += '<div class="lg"><span class="sw" style="background:#0b7285;height:3px;width:16px"></span><div>Submarine cable (each in its own color)</div></div>';
    var lc = {}; (d.lines || []).forEach(function (l) { lc[l.k + ":" + l.t] = 1; });
    if (S.on.rail) Object.keys(RAIL).forEach(function (t) { if (!lc["rail:" + t]) return; h += '<div class="lg"><span class="sw" style="background:' + RAIL[t][1] + ';height:3px;width:16px"></span><div>' + RAIL[t][0] + "</div></div>"; });
    if (S.on.fuel) Object.keys(PIPE).forEach(function (t) { h += '<div class="lg"><span class="sw" style="background:repeating-linear-gradient(90deg,' + PIPE[t][1] + ' 0 6px,transparent 6px 9px);height:3px;width:16px"></span><div>' + PIPE[t][0] + "</div></div>"; });
    if (S.on.plant) h += '<div class="lg"><div><span class="d">Plants of 100 MW and up, and nuclear plants, show at every zoom.</span></div></div>';
    if (W.OSAP_SYM && W.OSAP_SYM.mark) h += '<div class="lg"><div><span class="d">Official map symbols (MIL-STD-2525D / APP-6 installations, green square = civilian facility).' + (S.on.plant ? " The dot on a power plant is its fuel color." : "") + "</span></div></div>";
    W.OSAP_LEGEND.set("infra", h);
  }
  function set(k, on) {
    if (!KINDS.some(function (x) { return x.k === k; }) || !map) return;
    S.on[k] = !!on;
    if (S.on[k]) { S.err = ""; load(k, function () { draw(); paint(); }); } else draw();
    paint();
    /* every bridge in view, with details, from street level: its own file, read the first time the switch is turned on */
    if (k === "bridge" && S.on[k] && !W.OSAP_BRIDGES && !D.getElementById("osap-bridges-js")) {
      var sc = D.createElement("script"); sc.id = "osap-bridges-js"; sc.src = "assets/osap-bridges.js"; sc.async = true; D.body.appendChild(sc);
    }
    try { D.dispatchEvent(new CustomEvent("osap:infra", { detail: { k: k, on: S.on[k] } })); } catch (e) {}
  }
  var css = D.createElement("style");
  css.textContent =
    "#inf-sec{margin:2px 0 6px}#inf-sec .inf-t{font-weight:600;font-size:13px;margin:8px 0 0}#inf-sec .pwr-m[hidden]{display:none}" +
    ".inf-fuels{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0 2px 26px}.inf-fuels button{display:inline-flex;align-items:center;gap:4px;font:inherit;font-size:11.5px;padding:3px 7px;border-radius:12px;border:1px solid var(--line,rgba(128,128,128,.4));background:var(--panel,transparent);color:inherit;cursor:pointer;min-height:26px}" +
    ".inf-fuels button span{width:9px;height:9px;border-radius:50%;border:1px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.3)}.inf-fuels button[aria-pressed=false]{opacity:.45;text-decoration:line-through}" +
    "[data-inffuel] .pwr-m{margin-left:26px}.mlrow[hidden]{display:none}";
  /* the fuel chips work wherever they are drawn (here or under the power grid's plants switch) */
  D.addEventListener("click", function (e) { var b = e.target && e.target.closest && e.target.closest("[data-inffuel] button[data-fuel]"); if (b) { e.preventDefault(); fuel(b.getAttribute("data-fuel")); } });
  D.head.appendChild(css);

  function mount() {
    var home = D.getElementById("ml-infra") || D.getElementById("ml-extra");
    if (!home) return false;
    if (sec && sec.parentNode === home) return true;
    if (!sec) {
      sec = D.createElement("div"); sec.id = "inf-sec"; sec.innerHTML = secHtml();
      sec.addEventListener("change", function (e) { var k = e.target && e.target.getAttribute("data-inf"); if (k) set(k, e.target.checked); });
    }
    if (home.id === "ml-extra" && !home.querySelector("#pwr-sec") && !sec.querySelector(".mlh")) sec.insertAdjacentHTML("afterbegin", '<div class="mlh">Infrastructure</div>');
    /* Roads stays last in Infrastructure (mlArrange moves it there too) */
    var roads = home.querySelector(":scope > #ml-roads");
    if (roads) home.insertBefore(sec, roads); else home.appendChild(sec);
    home.hidden = false;
    paint();
    return true;
  }
  var tmr = 0;
  function init() {
    map = W.__asapMap;
    if (!map || !W.L || !mount()) return false;
    if (!map.getPane("infpt")) { map.createPane("infpt"); map.getPane("infpt").style.zIndex = 657; }
    if (!map.getPane("infln")) { map.createPane("infln"); map.getPane("infln").style.zIndex = 432; }
    rend = L.canvas({ pane: "infpt", padding: 0.3 }); lrend = L.canvas({ pane: "infln", padding: 0.3 });
    lnL = L.layerGroup().addTo(map); ptL = L.layerGroup().addTo(map);
    map.on("moveend", function () { if (!anyOn() || !S.data) return; clearTimeout(tmr); tmr = setTimeout(function () { draw(); paint(); }, 120); });
    D.addEventListener("osap:dsopen", function () { setTimeout(mount, 0); });
    D.addEventListener("osap:scope", function () { if (anyOn() && S.data && JSON.stringify(scopes()) !== cutSig) { draw(); paint(); } });
    paint();
    return true;
  }
  W.OSAP_INFRA = { set: set, load: load, redraw: function () { if (S.data) { draw(); paint(); } }, fuel: fuel, fuels: FUELS.map(function (f) { return f[0]; }), kinds: KINDS.map(function (x) { return x.k; }), state: function () {
    var shown = 0, s = S.n && S.n.shown || {}; Object.keys(s).forEach(function (k) { shown += s[k]; });
    return { on: Object.assign({}, S.on), busy: S.busy, err: S.err, msg: msg(), plantMsg: msg("plant"), off: Object.keys(S.off), shown: Object.assign({}, s), hidden: S.n ? S.n.hidden : 0,
      drawn: { points: ptL ? ptL.getLayers().length : 0, lines: lnL ? lnL.getLayers().length : 0 }, total: shown, mounted: !!(sec && sec.isConnected) };
  } };
  (function wait(n) { if (!init() && n < 120) setTimeout(function () { wait(n + 1); }, 250); })(0);
})();
