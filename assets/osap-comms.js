/* AXIOM OSAP: the Comms tab (view id "comms"), communications on every country. Loaded only when the tab is first opened.
   - Masts and towers: OpenStreetMap communication masts and towers for the area on screen (OSAP_OSM: Postpass first, then Overpass; keyless), sorted into
     mobile phone masts, radio and TV broadcast towers, and other communication masts (the mapper did not say what they carry).
     Community-mapped: many countries are only partly mapped, so a place with no mast on the map may still have masts.
   - Measured coverage: where phones actually ran speed tests on a mobile network (Ookla Open Data, the two newest quarters,
     folded into cells of about 2.4 km by tools/build_comms_coverage.py). A shaded cell is proof of some service there during
     those months; an empty one says nothing, because nobody may have tested there.
   - Service providers: the network named on each mast (OpenStreetMap operator tags), with an on/off switch per provider; the
     masts on the map, the coloured coverage areas and the coverage check follow the switches. Measured coverage is all networks
     together: the open data does not say which network a test used. Masts with no operator tag are grouped as "Operator not mapped".
   - Coverage by network: where phones picked up each network's cells (OpenCelliD, data/comms/cells), in the network's colour (ProvGrid).
   - US registered towers: antenna structures on the FCC's register (data/comms/fcc). Not a list of cell sites, and the register does
     not say what a structure carries, so they are shown and never counted in the coverage check.
   - Government site lists: where a government publishes its mobile phone sites under open terms (data/comms/sites, tools/build_comms_sites.py:
     France, Poland, Switzerland, Luxembourg), with the networks on each and, where stated, 2G to 5G and height. They count in the
     coverage check like mapped masts; an OpenStreetMap mast at the same spot is shown once, as the government site.
   - Coverage check for a place, a line you tap, or the route planned on the Route tab: measured tests near the place, then
     terrain line of sight from the nearest mapped masts (AWS Terrain Tiles, Earth curvature with normal radio refraction).
     The answer is an estimate shown with its method and sources: Likely, Possible (may be weak), No sign of coverage, or Unknown.
     It cannot see which network a mast serves, its bands, power or antenna direction, buildings, trees or outages.
   Nothing here is a record or evidence: it is a planning aid over public reference data, worked out in this browser. Nothing
   is stored except the layer switches (localStorage "osap-comms"); the places checked are sent to no one (the mast query
   sends only the map box to the Overpass server).
   The main page calls window.OSAP_COMMSTAB.show(ctx) from setView; ctx = { rail, layer, map, cc, name, bounds, esc, put }.
   window.OSAP_COMMS_LIB holds the pure rules (no DOM), for tests/comms.test.mjs. */
(function (root) {
  "use strict";
  var DEG = Math.PI / 180, RE = 6371008.8, K = 4 / 3;
  /* ---------- pure rules ---------- */
  var MOBILE_KEYS = /^communication:(mobile_phone|mobile|gsm|umts|lte|nr|5g|4g|3g|2g|cdma)$/;
  var BCAST_KEYS = /^communication:(radio|television|tv|fm|am|dab|dvb|dvb_t|broadcast|broadcasting)$/;
  function yes(v) { return v != null && !/^(no|none|0|false)$/i.test(String(v).trim()); }
  /* "cell" mobile phone mast, "bcast" radio or TV broadcast tower, "comm" communication mast with no service tagged, or null */
  function kind(t) {
    t = t || {};
    var tt = String(t["tower:type"] || "").toLowerCase(), mm = String(t.man_made || "").toLowerCase(), k, cell = false, bc = false;
    for (k in t) { if (MOBILE_KEYS.test(k) && yes(t[k])) cell = true; if (BCAST_KEYS.test(k) && yes(t[k])) bc = true; }
    if (/cellular|mobile|gsm|lte|base_station|bts/.test(tt)) cell = true;
    if (tt === "broadcasting" || tt === "broadcast") bc = true;
    if (cell) return "cell";
    if (bc) return "bcast";
    if (/^(communication|telecommunication|telecom|radio|antenna|repeater|microwave)$/.test(tt) || mm === "communications_tower") return "comm";
    return null;
  }
  /* height in metres from the OSM height tag ("45", "45 m", "150 ft", "150'"), or null */
  function height(v) {
    var m = String(v == null ? "" : v).trim().match(/^([0-9]+(?:[.,][0-9]+)?)\s*(m|metres|meters|ft|feet|')?$/i);
    if (!m) return null;
    var n = parseFloat(m[1].replace(",", ".")); if (!(n > 0 && n < 700 * 3.3)) return null;
    return /^(ft|feet|')$/i.test(m[2] || "") ? n * 0.3048 : n;
  }
  /* assumed antenna height when none is mapped */
  function antH(t) { var h = height((t || {}).height); if (h) return Math.min(h, 400); return String((t || {}).man_made) === "communications_tower" ? 60 : 30; }
  function hav(a, b) {
    var p1 = a[0] * DEG, p2 = b[0] * DEG, dp = p2 - p1, dl = (b[1] - a[1]) * DEG;
    var h = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    return 2 * RE * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  /* zoom-14 web-mercator cell of a place, and the zoom-7 shard (quadkey) that holds it */
  var CZ = 14, SZ = 7, N14 = 1 << CZ;
  function cell(lat, lon) {
    lat = Math.max(-85.05, Math.min(85.05, lat)); lon = ((lon + 180) % 360 + 360) % 360 - 180;
    var s = Math.sin(lat * DEG);
    return [Math.min(N14 - 1, Math.floor((lon + 180) / 360 * N14)), Math.min(N14 - 1, Math.max(0, Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N14)))];
  }
  function quadkey(x, y, z) { var q = ""; for (var i = z - 1; i >= 0; i--) q += String(((x >> i) & 1) + 2 * ((y >> i) & 1)); return q; }
  function shardOf(cx, cy) { return quadkey(cx >> (CZ - SZ), cy >> (CZ - SZ), SZ); }
  /* the shard's cells as [cx, cy, band]: the file stores sorted codes ((dy * 128 + dx) * 4 + band) as differences */
  function decodeShard(q, d) {
    var x0 = 0, y0 = 0, i, out = [], c = 0, S = 1 << (CZ - SZ);
    for (i = 0; i < q.length; i++) { var v = +q.charAt(i); x0 = x0 * 2 + (v & 1); y0 = y0 * 2 + (v >> 1); }
    for (i = 0; i < d.length; i++) { c += d[i]; var b = c & 3, idx = c >> 2; out.push([x0 * S + (idx % S), y0 * S + Math.floor(idx / S), b]); }
    return out;
  }
  /* where one network was heard inside a data/comms/cells shard: sorted indexes stored as differences -> [x, y, x, y, ...], 0 to 2047 */
  var SPOTS = (1 << CZ) * 16;
  function decodeSpots(d) {
    var side = SPOTS >> SZ, out = [], c = 0;
    for (var i = 0; i < d.length; i++) { c += d[i]; out.push(c % side, Math.floor(c / side)); }
    return out;
  }
  /* terrain line of sight from an antenna to a person: prof = ground heights (m) at n+1 evenly spaced points from the mast (0)
     to the person (n), over dist metres. Earth bulge with 4/3 refraction. Returns { clear, worst } where worst is the smallest
     clearance in metres (negative = the ground or the Earth's curve is in the way). */
  function los(prof, dist, hTx, hRx) {
    var n = prof.length - 1, a = prof[0] + hTx, b = prof[n] + (hRx == null ? 1.5 : hRx), worst = Infinity;
    for (var i = 1; i < n; i++) {
      var f = i / n, d1 = dist * f, d2 = dist - d1, line = a + (b - a) * f, bulge = d1 * d2 / (2 * K * RE);
      var cl = line - (prof[i] + bulge); if (cl < worst) worst = cl;
    }
    return { clear: worst >= 0, worst: n > 1 ? worst : 0 };
  }
  /* the answer for one place from what was found:
     meas = { here: band or -1 (tests in the place's own cell), near: band or -1 (tests within about 3 km) }
     masts = [{ kind, d (m), clear (true/false/null when the terrain could not be read) }], mastsOk = masts could be loaded
     level: 3 likely, 2 possible, 1 no sign, 0 unknown */
  var LIKELY_LOS = 12000, FRINGE_LOS = 35000, CLOSE_BLOCKED = 3000;
  function verdict(meas, masts, mastsOk) {
    var why = [], lv = 0, est = 0, best = null;
    (masts || []).forEach(function (m) {
      if (m.kind !== "cell" && m.kind !== "comm") return;
      var e = m.clear === true ? (m.d <= LIKELY_LOS ? 3 : m.d <= FRINGE_LOS ? 2 : 0) : m.d <= CLOSE_BLOCKED ? 2 : 0;
      if ((m.kind === "comm" || (m.m && m.m.permit)) && e === 3) e = 2;   /* not tagged as carrying mobile service, or only a permit to transmit */
      if (e > est) { est = e; best = m; }
    });
    if (meas.here >= 0) { lv = 3; why.push("here"); }
    else if (meas.near >= 0) { lv = 2; why.push("near"); }
    if (est > lv) lv = est;
    if (est) why.push("mast");
    if (!lv) lv = mastsOk || meas.here >= 0 || meas.near >= 0 ? 1 : 0;
    return { level: lv, why: why, mast: best };
  }
  /* service providers named on a mast: the mobile operator tag, else operator, else brand; several split on ";", " / " or "+".
     key folds case, punctuation and company suffixes, so "AIS", "ais" and "AIS Co., Ltd." are one provider. */
  var SUFFIX = /\b(public company limited|company limited|co\.?,? ?ltd\.?|ltd\.?|limited|plc|pcl|inc\.?|llc|corp\.?|corporation|gmbh|pty|tbk|bhd|sdn)(?=[^a-z]|$)/gi;
  /* words that say what a company does rather than which it is: "Globe Telecoms", "Globe Telecom" and "Globe" are one network */
  var GENERIC = /\b(telecoms?|telecommunications?|communications?|cellular|mobile|wireless|networks?|group|holdings?|bts|public|company|co)\b|株式会社/gi;
  /* the same network under its product name */
  var ALIAS = { truemove: "true", truemoveh: "true", truecorporation: "true", truemovehuniversalcommunication: "true", dtactrinet: "dtac", totpcl: "tot", postluxembourg: "post" };
  function provKey(n) {
    var raw = String(n == null ? "" : n).toLowerCase().replace(SUFFIX, " "), k = raw.replace(GENERIC, " ").replace(/[^a-z0-9\u00c0-\uffff]+/g, "");
    if (!k) k = raw.replace(/[^a-z0-9\u00c0-\uffff]+/g, "");
    return ALIAS[k] || ALIAS[raw.replace(/[^a-z0-9]+/g, "")] || k;
  }
  function providers(t) {
    t = t || {};
    var v = t["communication:mobile_phone:operator"] || t.operator || t["operator:en"] || t.brand || "", out = [], seen = {};
    String(v).split(/\s*;\s*|\s+\/\s+|\s*\+\s*/).forEach(function (n) {
      n = n.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
      var k = provKey(n); if (!k || seen[k]) return; seen[k] = 1; out.push({ key: k, name: n });
    });
    return out;
  }
  /* FCC structure type codes in words: a leading digit is the number of towers in an array, "TA" and the last digit which one this is */
  var FCC_T = { TOWER: "Tower, free-standing or guyed", LTOWER: "Lattice tower", MTOWER: "Monopole", GTOWER: "Guyed tower", POLE: "Pole", MAST: "Mast", BANT: "Antenna on a building", BTWR: "Tower on a building",
    B: "Building", TANK: "Tank", UPOLE: "Utility pole or tower", TREE: "Tree-style pole", BMAST: "Mast on a building", BPOLE: "Pole on a building", SILO: "Silo", STACK: "Smokestack", PIPE: "Pipe", BPIPE: "Pipe on a building", RIG: "Oil or other rig", SIGN: "Sign", BRIDG: "Bridge" };
  function fccType(c) {
    var m = /^(\d+)[A-Z]*TA(\d+)$/.exec(c || "");
    return m ? "Tower " + m[2] + " of an array of " + m[1] : FCC_T[c] || (c ? "Code " + c : "Not stated");
  }
  /* 2G to 5G from a site list's code: 1 = 2G, 2 = 3G, 4 = 4G, 8 = 5G; "" when the list does not say */
  function gens(g) { return ["2G", "3G", "4G", "5G"].filter(function (x, i) { return g & (1 << i); }).join(", "); }
  var LIB = { gens: gens, kind: kind, providers: providers, provKey: provKey, height: height, antH: antH, hav: hav, cell: cell, quadkey: quadkey, shardOf: shardOf, decodeShard: decodeShard, decodeSpots: decodeSpots, SPOTS: SPOTS, fccType: fccType, los: los, verdict: verdict,
    LIKELY_LOS: LIKELY_LOS, FRINGE_LOS: FRINGE_LOS, CLOSE_BLOCKED: CLOSE_BLOCKED };
  root.OSAP_COMMS_LIB = LIB;
  if (typeof document === "undefined") return;

function main() {
  var W = window, D = document, G = W.OSAP_GEO;
  var KEY = "osap-comms", COV = W.OSAP_COMMS_COV || "data/comms/cov/", MASTS = W.OSAP_COMMS_MASTS || "data/comms/masts/";
  /* masts are read through OSAP_OSM (assets/osap-osm.js): Postpass first, then the public Overpass servers. Probed 2026-10-01
     from a GitHub runner: maps.mail.ru answered every mast query in 10-16 s; the other Overpass servers gave no answer in 60 s.
     By 2026-10-28 maps.mail.ru mostly 504'd too, while Postpass answered in under 3 s. */
  var DEM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png", DEMZ = 12;
  var MASTZ = 9, COVZ = 5, BOX = 0.25, MAX_BOXES = 30, VIEW_BOXES = 64, R_CHECK = 35000, R_BCAST = 60000;
  var KINDS = {
    cell: { name: "Mobile phone mast", plural: "Mobile phone masts", col: "#1971c2" },
    bcast: { name: "Radio or TV broadcast tower", plural: "Radio and TV towers", col: "#9c36b5" },
    comm: { name: "Communication mast (services not mapped)", plural: "Other communication masts", col: "#495057" }
  };
  var BANDS = ["under 2 Mbps", "2 to 10 Mbps", "10 to 50 Mbps", "over 50 Mbps"], BCOL = ["#fcc419", "#a9e34b", "#51cf66", "#2b8a3e"];
  var LV = [{ t: "Unknown", c: "#868e96" }, { t: "No sign of coverage", c: "#e03131" }, { t: "Possible, may be weak", c: "#f08c00" }, { t: "Likely coverage", c: "#2f9e44" }];
  function lsGet() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  var sv = lsGet();
  var S = {
    ctx: null, on: { cell: sv.cell !== false, bcast: sv.bcast !== false, comm: sv.comm !== false, cov: !W.OSAP_SOLD && sv.cov !== false, pcov: sv.pcov !== false, fcc: sv.fcc !== false, gov: sv.gov !== false },
    masts: {}, boxes: {}, boxWait: {}, mastErr: "", mastBusy: 0,
    cov: null, covIdx: null, covWait: {}, covCells: new Map(), covErr: "",
    mode: "place", line: [], result: null, token: 0,
    stored: {}, storedIdx: null, pcol: {}, pcolN: 0,
    sites: {}, siteQ: {}, siteIx: null, siteErr: false, siteDrawn: 0, siteGrid: new Map(), siteVer: 0,
    fcc: {}, fccQ: {}, fccIx: null, fccErr: false, fccDrawn: 0, cells: null, prov: {}, netK: {}, netN: {}, netSt: {}, pcolCC: "", nets: null, cellNets: {}, ocErr: false, off: (function () { try { return JSON.parse(localStorage.getItem(KEY + "-prov")) || {}; } catch (e) { return {}; } })(), drawn: 0
  };
  /* "?" stands for masts with no operator tag; broadcast towers are not switched by provider */
  function provOn(m) { if (m.kind === "bcast") return true; if (!m.p.length) return !S.off["?"]; return m.p.some(function (k) { return !S.off[k]; }); }
  function provName(k) { return k === "?" ? "Operator not mapped" : (S.prov[k] || k); }
  function offSet() { try { localStorage.setItem(KEY + "-prov", JSON.stringify(S.off)); } catch (e) {} }
  function lsSet() { try { localStorage.setItem(KEY, JSON.stringify(S.on)); } catch (e) {} }
  function E(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function clean(s, n) { return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n || 80); }
  function km(m) { return m < 1000 ? Math.round(m) + " m" : (m < 10000 ? (m / 1000).toFixed(1) : Math.round(m / 1000)) + " km"; }
  function active() { return !!S.ctx && D.documentElement.getAttribute("data-view") === "comms"; }
  function withTimeout(ms) { var c = W.AbortController ? new AbortController() : null; if (c) setTimeout(function () { c.abort(); }, ms); return c; }

  /* ---------- masts from OpenStreetMap, fetched in 0.25 degree boxes ---------- */
  function boxKey(i, j) { return i + ":" + j; }
  function boxesFor(s, w, n, e) {
    var out = [];
    for (var j = Math.floor(s / BOX); j <= Math.floor(n / BOX); j++) for (var i = Math.floor(w / BOX); i <= Math.floor(e / BOX); i++) out.push([i, j]);
    return out;
  }
  function query(s, w, n, e) {
    var bb = "(" + [s, w, n, e].map(function (v) { return v.toFixed(4); }).join(",") + ")";
    /* every mast and tower, sorted into kinds here: a key-pattern filter on the server made the same query time out (504) */
    return "[out:json][timeout:25];nwr[\"man_made\"~\"^(mast|tower|communications_tower)$\"]" + bb + ";out center tags 10000;";
  }
  /* the same ask in Postpass SQL */
  function sqlQuery(s, w, n, e) {
    return "SELECT osm_type, osm_id, tags, ST_PointOnSurface(geom) AS geom FROM postpass_pointpolygon WHERE tags->>'man_made' IN ('mast','tower','communications_tower') AND " +
      "geom && ST_MakeEnvelope(" + [w, s, e, n].map(function (v) { return v.toFixed(4); }).join(",") + ",4326) LIMIT 10000";
  }
  function post(q, sql) {
    var c = withTimeout(80000);
    return W.OSAP_OSM.query({ sql: sql, ql: q, signal: c && c.signal });
  }
  /* loads every missing box in the area, one request per block of up to 4 x 4 boxes (one degree), at most two at a time;
     draws as each block arrives. With cap, only the cap boxes nearest the middle are loaded (a wide screen at zoom 9 holds 200+). */
  var queue = [], running = 0;
  function pump() {
    while (running < 2 && queue.length) {
      var job = queue.shift(); running++;
      job().finally(function () { running--; pump(); });
    }
  }
  function loadBlock(blk, now) {
    var i0 = Infinity, i1 = -Infinity, j0 = Infinity, j1 = -Infinity;
    blk.forEach(function (b) { i0 = Math.min(i0, b[0]); i1 = Math.max(i1, b[0]); j0 = Math.min(j0, b[1]); j1 = Math.max(j1, b[1]); });
    var res, rej, p = new Promise(function (y, n) { res = y; rej = n; });
    blk.forEach(function (b) { S.boxWait[boxKey(b[0], b[1])] = p; });
    S.mastBusy++; paintStatus();
    queue.push(function () {
      return post(query(j0 * BOX, i0 * BOX, (j1 + 1) * BOX, (i1 + 1) * BOX), sqlQuery(j0 * BOX, i0 * BOX, (j1 + 1) * BOX, (i1 + 1) * BOX)).then(function (j) {
        (j.elements || []).forEach(function (el) {
          var lat = el.lat != null ? el.lat : el.center && el.center.lat, lon = el.lon != null ? el.lon : el.center && el.center.lon;
          if (lat != null && lon != null) addMast(el.type + "/" + el.id, lat, lon, el.tags || {});
        });
        blk.forEach(function (b) { S.boxes[boxKey(b[0], b[1])] = 1; });
        S.mastErr = "";
        if (active()) drawMasts();
        res();
      }, function (err) { S.mastErr = err && err.name === "AbortError" ? "The mast server took too long" : "The mast servers did not answer"; rej(err); })
        .finally(function () { S.mastBusy--; blk.forEach(function (b) { delete S.boxWait[boxKey(b[0], b[1])]; }); paintStatus(); });
    });
    /* a place being checked jumps the queue: the view's loads can hold both slots for a minute or more */
    if (now) { var job = queue.pop(); running++; job().finally(function () { running--; pump(); }); }
    else pump();
    return p;
  }
  function ensureMasts(s, w, n, e, cap, now) {
    var need = boxesFor(s, w, n, e);
    if (cap && need.length > cap) {
      /* keep whole one-degree blocks, nearest the middle first, so each request is a full block */
      var ci = (w + e) / 2 / BOX / 4 - 0.5, cj = (s + n) / 2 / BOX / 4 - 0.5, keep = {}, bl = {};
      need.forEach(function (b) { bl[Math.floor(b[0] / 4) + ":" + Math.floor(b[1] / 4)] = [Math.floor(b[0] / 4), Math.floor(b[1] / 4)]; });
      Object.keys(bl).sort(function (a, b) { return Math.hypot(bl[a][0] - ci, bl[a][1] - cj) - Math.hypot(bl[b][0] - ci, bl[b][1] - cj); })
        .slice(0, Math.max(1, Math.round(cap / 16))).forEach(function (k) { keep[k] = 1; });
      need = need.filter(function (b) { return keep[Math.floor(b[0] / 4) + ":" + Math.floor(b[1] / 4)]; });
    } else if (need.length > MAX_BOXES * 4) return Promise.reject(new Error("area too large"));
    var waits = [], blocks = {};
    need.forEach(function (b) {
      var k = boxKey(b[0], b[1]);
      if (S.boxes[k]) return;
      if (S.boxWait[k]) { if (waits.indexOf(S.boxWait[k]) < 0) waits.push(S.boxWait[k]); return; }
      var bk = Math.floor(b[0] / 4) + ":" + Math.floor(b[1] / 4); (blocks[bk] = blocks[bk] || []).push(b);
    });
    Object.keys(blocks).forEach(function (bk) { waits.push(loadBlock(blocks[bk], now)); });
    return Promise.all(waits);
  }
  /* a colour per phone network, the biggest first, so the whole country's footprint of each reads at a glance */
  var PCOL = ["#e8590c", "#2f9e44", "#c2255c", "#f59f00", "#0c8599", "#5c940d", "#3b5bdb", "#a61e4d", "#7048e8", "#e64980", "#1098ad", "#862e9c"];
  function provCol(m) {
    if (m.kind === "bcast") return KINDS.bcast.col;
    var k = m.gov ? m.p.filter(function (x) { return !S.off[x]; })[0] || m.p[0] : m.p[0]; if (!k) return KINDS[m.kind].col;
    if (!S.pcol[k] && S.pcolN < PCOL.length) S.pcol[k] = PCOL[S.pcolN++];
    return S.pcol[k] || KINDS[m.kind].col;
  }
  function colourProviders() {
    var n = {};
    var cb = S.ctx && S.ctx.bounds && (typeof S.ctx.bounds === "function" ? S.ctx.bounds() : S.ctx.bounds), lb = cb && W.L ? L.latLngBounds(cb) : null;
    Object.keys(S.masts).forEach(function (id) { var m = S.masts[id]; if (m.kind !== "bcast" && m.p[0] && (!lb || lb.contains([m.lat, m.lon]))) n[m.p[0]] = (n[m.p[0]] || 0) + 1; });
    Object.keys(n).sort(function (a, b) { return n[b] - n[a]; }).forEach(function (k) { if (!S.pcol[k] && S.pcolN < PCOL.length) S.pcol[k] = PCOL[S.pcolN++]; });
  }
  function addMast(id, lat, lon, t) {
    var k = kind(t); if (!k) return;
    /* the shortest spelling seen names the network ("Globe" over "Globe Telecoms, Inc.") */
    var pv = providers(t); pv.forEach(function (x) { if (!S.prov[x.key] || x.name.length < S.prov[x.key].length) S.prov[x.key] = x.name; });
    S.masts[id] = { id: id, kind: k, lat: +lat, lon: +lon, t: t, h: antH(t), hm: !!height(t.height), p: pv.map(function (x) { return x.key; }) };
  }
  /* the stored copy of a whole country (tools/build_comms_masts.mjs): every mast at once, at any zoom */
  function loadStored(cc) {
    if (!cc || S.stored[cc]) return;
    var st = S.stored[cc] = { busy: true };
    var c = withTimeout(60000);
    st.p = (S.storedIdx = S.storedIdx || fetch(MASTS + "index.json").then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).catch(function () { S.storedIdx = null; return { countries: {} }; }))
      .then(function (ix) {
        var e = ix.countries && ix.countries[cc];
        if (!e) { st.busy = false; st.none = true; return; }
        return fetch(MASTS + cc + ".json", c ? { signal: c.signal } : {}).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(function (j) {
          var T = { n: "node/", w: "way/", r: "relation/" };
          (j.m || []).forEach(function (row) { addMast(T[row[0].charAt(0)] + row[0].slice(1), row[1], row[2], row[3] || {}); });
          st.busy = false; st.ok = true; st.at = j.base || j.at; st.n = (j.m || []).length;
          colourProviders();
        });
      }).catch(function () { st.busy = false; st.err = true; delete S.stored[cc]; })
      .then(function () { if (active() && S.ctx.cc === cc) { drawMasts(); paintStatus(); } });
  }
  /* resolves once the stored copy of the country has loaded or failed (at most ms) */
  function storedReady(ms) {
    var st = S.ctx && S.stored[S.ctx.cc];
    if (!st || !st.busy || !st.p) return Promise.resolve();
    return Promise.race([st.p.then(function () {}, function () {}), wait(ms)]);
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function storedHere() { var st = S.ctx && S.stored[S.ctx.cc]; return !!(st && st.ok); }
  /* masts show at every zoom where the country is stored; elsewhere from city zoom, read live */
  function seeMasts() { return S.ctx.map.getZoom() >= MASTZ || storedHere(); }
  function mastsNear(lat, lon, r) {
    var out = [];
    Object.keys(S.masts).forEach(function (id) { var m = S.masts[id], d = hav([lat, lon], [m.lat, m.lon]); if (d <= r && !siteAt(m)) out.push({ m: m, d: d }); });
    Object.keys(S.sites).forEach(function (id) { var m = S.sites[id], d = hav([lat, lon], [m.lat, m.lon]); if (d <= r) out.push({ m: m, d: d }); });
    return out.sort(function (a, b) { return a.d - b.d; });
  }
  function around(lat, lon, r) { var dl = r / 111320, dn = r / (111320 * Math.max(0.1, Math.cos(lat * DEG))); return [lat - dl, lon - dn, lat + dl, lon + dn]; }

  /* ---------- governments' own lists of mobile phone sites ---------- */
  var SITES = W.OSAP_COMMS_SITES || "data/comms/sites/", SAME_SITE = 60, siteP = null;
  /* the French list covers its overseas territories too */
  var SITE_CC = { gp: "fr", mq: "fr", gf: "fr", re: "fr", yt: "fr", pm: "fr", bl: "fr", mf: "fr", wf: "fr", pf: "fr", nc: "fr" };
  function siteCC() { var c = S.ctx && S.ctx.cc; return SITE_CC[c] || c; }
  function siteList() { return (S.siteIx && S.siteIx.countries[siteCC()]) || null; }
  function gridKey(a, o) { return a * 400000 + o; }
  function siteIndex() {
    siteP = siteP || getJSON(SITES + "index.json").then(function (j) { S.siteIx = j; paintToggles(); paintSources(); return j; });
    siteP.catch(function () { siteP = null; });
    return siteP;
  }
  function siteShard(cc, q) {
    var k = cc + "/" + q; if (S.siteQ[k]) return S.siteQ[k];
    S.siteQ[k] = getJSON(SITES + k + ".json").then(function (j) {
      var ops = S.siteIx.countries[cc].ops, permit = !!S.siteIx.countries[cc].permit;
      j.m.forEach(function (r) {
        var m = { id: "site/" + r[0], gov: cc, kind: "cell", lat: r[1], lon: r[2], h: Math.min(r[3] || 30, 400), hm: !!r[3], t: {}, p: [], nets: [], permit: permit };
        for (var i = 0; i < r[4].length; i += 2) {
          var n = ops[r[4][i]], key = provKey(n); if (!S.prov[key]) S.prov[key] = n;
          if (m.p.indexOf(key) < 0) m.p.push(key);
          m.nets.push([key, r[4][i + 1]]);
        }
        S.sites[m.id] = m;
        var g = gridKey(Math.floor(m.lat * 1000), Math.floor((m.lon + 180) * 1000)), a = S.siteGrid.get(g); if (a) a.push(m); else S.siteGrid.set(g, [m]);
      });
      S.siteVer++; S.siteErr = false;
    });
    S.siteQ[k].catch(function () { delete S.siteQ[k]; S.siteErr = true; });
    return S.siteQ[k];
  }
  /* loads the tiles of the country's list that touch the box; true when the list covers this country and every tile came in */
  function ensureSites(s, w, n, e) {
    var cc = siteCC(); if (!cc) return Promise.resolve(false);
    return siteIndex().then(function (ix) {
      var c = ix.countries[cc]; if (!c) return false;
      var a = cell(n, Math.max(-180, w)), b = cell(s, Math.min(180, e)), d = CZ - SZ, jobs = [];
      for (var y = a[1] >> d; y <= b[1] >> d; y++) for (var x = a[0] >> d; x <= b[0] >> d; x++) { var q = quadkey(x, y, SZ); if (c.n[q]) jobs.push(siteShard(cc, q)); }
      return Promise.all(jobs).then(function () { return true; });
    }).catch(function () { return false; });
  }
  function loadSites() {
    if (!S.on.gov || S.ctx.map.getZoom() < MASTZ) { siteIndex().catch(function () {}); return; }
    var b = S.ctx.map.dataBounds(), v = S.siteVer; if (b.off) return;
    ensureSites(b.getSouth(), b.getWest(), b.getNorth(), b.getEast()).then(function () { if (active() && (v !== S.siteVer || S.siteErr)) drawMasts(); });
  }
  /* the government site a mapped mast duplicates: within 60 m, and the mapper named no network the list does not have there */
  function siteAt(m) {
    if (m.kind === "bcast" || !S.siteVer) return null;
    if (m.sv === S.siteVer) return m.site;
    var a = Math.floor(m.lat * 1000), o = Math.floor((m.lon + 180) * 1000), best = null, bd = SAME_SITE;
    for (var i = a - 1; i <= a + 1; i++) for (var j = o - 1; j <= o + 1; j++) (S.siteGrid.get(gridKey(i, j)) || []).forEach(function (g) {
      var d = hav([m.lat, m.lon], [g.lat, g.lon]);
      if (d <= bd && m.p.every(function (k) { return g.p.indexOf(k) >= 0; })) { bd = d; best = g; }
    });
    m.sv = S.siteVer; m.site = best; if (best) best.osm = m.id;
    return best;
  }
  function siteInfo(m) {
    var c = S.siteIx.countries[m.gov], rows = [["Networks", m.nets.map(function (x) { var g = gens(x[1]); return provName(x[0]) + (g ? " (" + g + ")" : ""); }).join("; ")]];
    if (!m.nets.some(function (x) { return x[1]; })) rows.push(["2G to 5G", "not stated"]);
    rows.push(["Height", m.hm ? Math.round(m.h) + " m" : "not stated (30 m assumed)"], ["Grid", (G && G.mgrs(m.lat, m.lon)) || m.lat.toFixed(5) + ", " + m.lon.toFixed(5)]);
    if (m.osm) rows.push(["Also mapped", "OpenStreetMap " + m.osm]);
    rows.push(["Source", c.source + ", list of " + c.at]);
    return "<h3>" + (c.permit ? "Mobile phone site with a radio permit" : "Mobile phone site") + '</h3><table class="comtip">' + rows.map(function (r) { return "<tr><th>" + E(r[0]) + "</th><td>" + E(r[1]) + "</td></tr>"; }).join("") + "</table>";
  }

  /* ---------- structures on the FCC's register (US states and territories) ---------- */
  var FCC = W.OSAP_COMMS_FCC || "data/comms/fcc/", FCC_CC = { us: 1, pr: 1, vi: 1, gu: 1, as: 1, mp: 1 }, FCC_COL = "#212529", fccP = null;
  function fccHere() { return !!(S.ctx && FCC_CC[S.ctx.cc]); }
  function fccShard(q) {
    if (S.fccQ[q]) return S.fccQ[q];
    fccP = fccP || getJSON(FCC + "index.json").then(function (j) { S.fccIx = j; paintSources(); return j; });
    fccP.catch(function () { fccP = null; });
    S.fccQ[q] = fccP.then(function (ix) {
      if (!ix.n[q]) return;
      return getJSON(FCC + q + ".json").then(function (j) {
        j.m.forEach(function (r) { S.fcc["fcc/" + r[0]] = { id: "fcc/" + r[0], kind: "fcc", lat: r[1], lon: r[2], h: r[3], type: ix.types[r[4]], owner: j.o[r[5]], built: r[6], p: [] }; });
      });
    }).then(function () { S.fccErr = false; });
    S.fccQ[q].catch(function () { delete S.fccQ[q]; S.fccErr = true; });
    return S.fccQ[q];
  }
  function loadFcc() {
    if (!S.on.fcc || !fccHere() || S.ctx.map.getZoom() < MASTZ) return;
    var b = S.ctx.map.dataBounds(); if (b.off) return;
    var a = cell(b.getNorth(), Math.max(-180, b.getWest())), c = cell(b.getSouth(), Math.min(180, b.getEast())), d = CZ - SZ, jobs = [];
    for (var y = a[1] >> d; y <= c[1] >> d; y++) for (var x = a[0] >> d; x <= c[0] >> d; x++) { var q = quadkey(x, y, SZ); if (!S.fccQ[q]) jobs.push(fccShard(q)); }
    if (jobs.length) Promise.all(jobs).then(function () { if (active()) drawMasts(); }, function () { if (active()) { drawMasts(); paintStatus(); } });
  }
  function fccInfo(m) {
    var rows = [["Type", fccType(m.type)], ["Owner", m.owner || "not shown (may be a private person)"], ["Height", m.h ? Math.round(m.h) + " m above ground" : "not stated"], ["Built", m.built || "date not stated"],
      ["Grid", (G && G.mgrs(m.lat, m.lon)) || m.lat.toFixed(5) + ", " + m.lon.toFixed(5)], ["Source", "FCC register, copy of " + (S.fccIx ? S.fccIx.at : "")]];
    return "<h3>FCC registered structure " + E(m.id.slice(4)) + '</h3><table class="comtip">' + rows.map(function (r) { return "<tr><th>" + E(r[0]) + "</th><td>" + E(r[1]) + "</td></tr>"; }).join("") + "</table>";
  }

  /* ---------- measured coverage shards ---------- */
  /* Ookla Open Data is CC BY-NC-SA 4.0 (non-commercial), so the sold version (assets/osap-sold.js) neither has the tiles
     (tools/nc_strip.mjs takes data/comms/cov out) nor asks for them, and leaves the layer out (owner 2026-12-31) */
  var COV_SOLD = "Measured coverage is off in the paid version: Ookla's open speed-test data is for non-commercial use only";
  function covIndex() {
    if (S.covIdx) return S.covIdx;
    /* the owner's own unsold account (assets/osap-ownerfree.js) asks: the server serves it the sealed full copy that
       .github/workflows/refresh-ownerfree.yml keeps (netlify/edge-functions/osap-data.js), and a 404 when there is none yet */
    if (W.OSAP_SOLD) return Promise.reject(new Error(COV_SOLD));
    var c = withTimeout(30000);
    S.covIdx = fetch(COV + "index.json", c ? { signal: c.signal } : {}).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) { S.cov = j; S.covErr = ""; paintSources(); return j; }, function (e) { S.covIdx = null; S.covErr = "Measured coverage could not be loaded"; paintStatus(); throw e; });
    return S.covIdx;
  }
  function loadShard(q) {
    if (S.covWait[q]) return S.covWait[q];
    S.covWait[q] = covIndex().then(function (ix) {
      if (!ix.n[q]) return [];
      var c = withTimeout(30000);
      return fetch(COV + q + ".json", c ? { signal: c.signal } : {}).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then(function (j) { var cells = decodeShard(q, j.d || []); cells.forEach(function (c) { S.covCells.set(c[1] * N14 + c[0], c[2]); }); return cells; });
    }).catch(function (e) { delete S.covWait[q]; throw e; });
    return S.covWait[q];
  }
  function bandAt(cx, cy) { var b = S.covCells.get(cy * N14 + cx); return b == null ? -1 : b; }
  /* measured tests in the place's own cell, and the best within one cell around it (about 3 km) */
  function measured(lat, lon) {
    var c = cell(lat, lon), qs = {};
    for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) { var x = c[0] + dx, y = c[1] + dy; if (x >= 0 && y >= 0 && x < N14 && y < N14) qs[shardOf(x, y)] = 1; }
    return Promise.all(Object.keys(qs).map(loadShard)).then(function () {
      var near = -1;
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) if (dx || dy) near = Math.max(near, bandAt(c[0] + dx, c[1] + dy));
      return { here: bandAt(c[0], c[1]), near: near, ok: true };
    }, function () { return { here: -1, near: -1, ok: false }; });
  }

  /* ---------- terrain ---------- */
  var demCache = new Map();
  function demTile(x, y) {
    var k = x + "/" + y;
    if (demCache.has(k)) return demCache.get(k);
    var p = new Promise(function (res, rej) {
      var im = new Image(); im.crossOrigin = "anonymous";
      im.onload = function () {
        try {
          var c = D.createElement("canvas"); c.width = c.height = 256;
          var g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(im, 0, 0);
          var d = g.getImageData(0, 0, 256, 256).data, e = new Float32Array(65536);
          for (var i = 0; i < 65536; i++) e[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
          res(e);
        } catch (err) { rej(err); }
      };
      im.onerror = function () { rej(new Error("terrain tile")); };
      /* a tile that never arrives must not hold the answer up: count it as terrain not read */
      setTimeout(function () { rej(new Error("terrain tile timeout")); im.src = ""; }, 12000);
      im.src = DEM.replace("{z}", DEMZ).replace("{x}", x).replace("{y}", y);
    });
    p.catch(function () { demCache.delete(k); });
    demCache.set(k, p);
    if (demCache.size > 80) demCache.delete(demCache.keys().next().value);
    return p;
  }
  function tilePx(lat, lon) {
    var n = 256 << DEMZ, s = Math.sin(Math.max(-85, Math.min(85, lat)) * DEG);
    return [((lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
  }
  /* ground heights along the straight line a -> b */
  function profile(a, b, dist) {
    var n = Math.max(8, Math.min(240, Math.round(dist / 120))), pts = [], tiles = {};
    for (var i = 0; i <= n; i++) {
      var f = i / n, p = tilePx(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f), tx = Math.floor(p[0] / 256), ty = Math.floor(p[1] / 256);
      pts.push([tx, ty, Math.min(255, Math.floor(p[0] - tx * 256)), Math.min(255, Math.floor(p[1] - ty * 256))]); tiles[tx + "/" + ty] = [tx, ty];
    }
    var keys = Object.keys(tiles);
    return Promise.all(keys.map(function (k) { return demTile(tiles[k][0], tiles[k][1]); })).then(function (arr) {
      var by = {}; keys.forEach(function (k, i) { by[k] = arr[i]; });
      return pts.map(function (p) { return Math.max(0, by[p[0] + "/" + p[1]][p[3] * 256 + p[2]]); });
    });
  }
  function sight(m, lat, lon, d) {
    return profile([m.lat, m.lon], [lat, lon], d).then(function (prof) { return los(prof, d, m.h, 1.5); }, function () { return null; });
  }

  /* ---------- checking a place ---------- */
  /* the masts for a place the analyst tapped: the stored copy of the country when the place is in it (no network wait),
     else a live read of the boxes round it, ahead of the view's loads and never longer than LIVE_WAIT */
  var LIVE_WAIT = 25000;
  function withSites(p, s, w, n, e) {
    return Promise.all([p, Promise.race([ensureSites(s, w, n, e), wait(15000)])]).then(function (r) { return r[0] || r[1] === true; });
  }
  function placeMasts(lat, lon) {
    return storedReady(15000).then(function () {
      var cb = S.ctx && S.ctx.bounds && (typeof S.ctx.bounds === "function" ? S.ctx.bounds() : S.ctx.bounds);
      if (storedHere() && (!cb || L.latLngBounds(cb).pad(0.02).contains([lat, lon]))) return true;
      var bb = around(lat, lon, R_CHECK);
      return Promise.race([ensureMasts(bb[0], bb[1], bb[2], bb[3], 0, true).then(function () { return true; }, function () { return false; }), wait(LIVE_WAIT).then(function () { return "slow"; })]);
    });
  }
  /* opt.onStage(result) (a place the analyst tapped): an early answer from measured tests and the masts already known, with
     result.partial saying what is still being read, then the full answer once the masts and the terrain are in */
  function checkPlace(lat, lon, opt) {
    opt = opt || {};
    var bb = around(lat, lon, opt.bcast === false ? R_CHECK : R_BCAST);
    var mp = opt.noMasts ? Promise.resolve(!!opt.mastsOk) : withSites(opt.onStage ? placeMasts(lat, lon) : ensureMasts(bb[0], bb[1], bb[2], bb[3]).then(function () { return true; }, function () { return false; }), bb[0], bb[1], bb[2], bb[3]);
    var mq = measured(lat, lon);
    if (opt.onStage) mq.then(function (meas) {
      if (mp.done) return;
      var r = build(meas, false, mastsNear(lat, lon, R_BCAST), null);
      r.partial = "masts";
      opt.onStage(r);
    });
    mp.then(function () { mp.done = true; });
    function build(meas, ok, near, sl) {
      var inRange = near.filter(function (x) { return x.m.kind !== "bcast" && x.d <= R_CHECK && (opt.all || provOn(x.m)); });
      var cellish = inRange.slice(0, opt.few ? 2 : 6);
      var provs = [], seenP = {};
      if (!opt.few) inRange.forEach(function (x) {
        var ks = x.m.p.length ? x.m.p : ["?"];
        ks.forEach(function (k) { if (seenP[k] || S.off[k] || provs.length >= 8) return; seenP[k] = 1; provs.push(k); if (cellish.indexOf(x) < 0) cellish.push(x); });
      });
      var bc = opt.bcast === false ? [] : near.filter(function (x) { return x.m.kind === "bcast"; }).slice(0, 4), all = cellish.concat(bc);
      var rows = all.map(function (x, i) { var t = sl && sl[i]; return { m: x.m, kind: x.m.kind, d: x.d, clear: t ? t.clear : null, worst: t ? t.worst : null }; });
      var cr = rows.filter(function (x) { return x.kind !== "bcast"; });
      var byProv = provs.map(function (k) {
        var mine = cr.filter(function (x) { return k === "?" ? !x.m.p.length : x.m.p.indexOf(k) >= 0; });
        var pv = verdict({ here: -1, near: -1 }, mine, true);
        return { key: k, name: provName(k), level: pv.level, mast: pv.mast || mine[0] || null };
      });
      return { lat: lat, lon: lon, meas: meas, mastsOk: ok, rows: rows, v: verdict(meas, cr, ok), byProv: byProv, all: all, offN: Object.keys(S.off).filter(function (k) { return S.off[k]; }).length, when: new Date() };
    }
    if (opt.onStage) return Promise.all([mq, mp]).then(function (r) {
      var meas = r[0], ok = r[1] === true, slow = r[1] === "slow", near0 = mastsNear(lat, lon, R_BCAST), first = build(meas, ok || slow, near0, null);
      if (slow) first.slow = true;
      if (!first.all.length) return first;
      first.partial = "terrain"; opt.onStage(first);
      return Promise.all(first.all.map(function (x) { return sight(x.m, lat, lon, x.d); })).then(function (sl) { var fin = build(meas, ok || slow, near0, sl); if (slow) fin.slow = true; return fin; });
    });
    return Promise.all([mq, mp]).then(function (r) {
      var meas = r[0], ok = r[1];
      var near = mastsNear(lat, lon, R_BCAST), inRange = near.filter(function (x) { return x.m.kind !== "bcast" && x.d <= R_CHECK && (opt.all || provOn(x.m)); });
      var cellish = inRange.slice(0, opt.few ? 2 : 6);
      /* for a place, also the nearest mast of each provider in range (up to 8), so each network gets its own answer */
      var provs = [], seenP = {};
      if (!opt.few) inRange.forEach(function (x) {
        var ks = x.m.p.length ? x.m.p : ["?"];
        ks.forEach(function (k) { if (seenP[k] || S.off[k] || provs.length >= 8) return; seenP[k] = 1; provs.push(k); if (cellish.indexOf(x) < 0) cellish.push(x); });
      });
      var bc = opt.bcast === false ? [] : near.filter(function (x) { return x.m.kind === "bcast"; }).slice(0, 4);
      return Promise.all(cellish.concat(bc).map(function (x) { return sight(x.m, lat, lon, x.d); })).then(function (sl) {
        var rows = cellish.concat(bc).map(function (x, i) { return { m: x.m, kind: x.m.kind, d: x.d, clear: sl[i] ? sl[i].clear : null, worst: sl[i] ? sl[i].worst : null }; });
        var cr = rows.filter(function (x) { return x.kind !== "bcast"; });
        var v = verdict(meas, cr, ok);
        var byProv = provs.map(function (k) {
          var mine = cr.filter(function (x) { return k === "?" ? !x.m.p.length : x.m.p.indexOf(k) >= 0; });
          var pv = verdict({ here: -1, near: -1 }, mine, true);
          return { key: k, name: provName(k), level: pv.level, mast: pv.mast || mine[0] || null };
        });
        return { lat: lat, lon: lon, meas: meas, mastsOk: ok, rows: rows, v: v, byProv: byProv, offN: Object.keys(S.off).filter(function (k) { return S.off[k]; }).length, when: new Date() };
      });
    });
  }
  /* ---------- checking a line: points every 1 km or so (at most 80), two nearest masts each ---------- */
  function sampleLine(pts) {
    var segs = [], total = 0, i;
    for (i = 1; i < pts.length; i++) { var d = hav(pts[i - 1], pts[i]); segs.push(d); total += d; }
    var step = Math.max(1000, total / 80), out = [], acc = 0;
    out.push({ p: pts[0], at: 0 });
    for (i = 1; i < pts.length; i++) {
      var d0 = segs[i - 1], t = step - acc;
      while (t <= d0) { var f = t / d0; out.push({ p: [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f], at: 0 }); t += step; }
      acc = (acc + d0) % step;
    }
    out.push({ p: pts[pts.length - 1] });
    var run = 0; for (i = 0; i < out.length; i++) { if (i) run += hav(out[i - 1].p, out[i].p); out[i].at = run; }
    return { pts: out, total: total };
  }
  /* opt (from other tools): all = every provider, whatever the switches say; quiet = no progress text; signal = stop when aborted */
  function checkLine(pts, opt) {
    opt = opt || {};
    var sm = sampleLine(pts), s = 90, w = 180, n = -90, e = -180, pad;
    sm.pts.forEach(function (x) { s = Math.min(s, x.p[0]); n = Math.max(n, x.p[0]); w = Math.min(w, x.p[1]); e = Math.max(e, x.p[1]); });
    pad = around((s + n) / 2, (w + e) / 2, R_CHECK);
    var dLat = (pad[2] - pad[0]) / 2, dLon = (pad[3] - pad[1]) / 2;
    var big = boxesFor(s - dLat, w - dLon, n + dLat, e + dLon).length > MAX_BOXES * 4;
    /* the stored copy of the country answers a line inside it at once; else a live read, never waited on longer than LIVE_WAIT */
    var cb = S.ctx && S.ctx.bounds && (typeof S.ctx.bounds === "function" ? S.ctx.bounds() : S.ctx.bounds);
    var pre = big ? Promise.resolve(false) : storedReady(15000).then(function () {
      if (storedHere() && (!cb || L.latLngBounds(cb).pad(0.02).contains(L.latLngBounds([[s, w], [n, e]])))) return true;
      return Promise.race([ensureMasts(s - dLat, w - dLon, n + dLat, e + dLon, 0, true).then(function () { return true; }, function () { return false; }), wait(LIVE_WAIT).then(function () { return Object.keys(S.masts).length > 0; })]);
    });
    return (big ? pre : withSites(pre, s - dLat, w - dLon, n + dLat, e + dLon)).then(function (ok) {
      var out = [], i = 0;
      function next() {
        if (i >= sm.pts.length) return Promise.resolve();
        if (opt.signal && opt.signal.aborted) return Promise.reject(new DOMException("Stopped", "AbortError"));
        var x = sm.pts[i++];
        return checkPlace(x.p[0], x.p[1], { bcast: false, few: true, noMasts: true, mastsOk: ok, all: opt.all }).then(function (r) { r.at = x.at; out.push(r); if (!opt.quiet) prog(i, sm.pts.length); return next(); });
      }
      return Promise.all([next(), next(), next(), next()]).then(function () {
        out.sort(function (a, b) { return a.at - b.at; });
        return { line: true, pts: pts, samples: out, total: sm.total, big: big, mastsOk: ok, when: new Date() };
      });
    });
  }
  function prog(i, n) { var el = S.ctx && S.ctx.rail.querySelector("#com-prog"); if (el) el.textContent = "Checking " + Math.min(i, n) + " of " + n + " points…"; }

  /* ---------- map ---------- */
  var covLayer = null, mastLayer = null, chkLayer = null, canv = null;
  function panes() {
    var map = S.ctx.map;
    [["comcov", 405], ["comchk", 663]].forEach(function (p) { if (!map.getPane(p[0])) { map.createPane(p[0]); map.getPane(p[0]).style.zIndex = p[1]; } });
    map.getPane("comcov").style.pointerEvents = "none";
  }
  var CovGrid = W.L && L.GridLayer.extend({
    createTile: function (co, done) {
      var t = D.createElement("canvas"); t.width = t.height = 256;
      var z = co.z, cs = 256 * Math.pow(2, z - CZ), x0 = co.x * 256, y0 = co.y * 256;
      /* zoomed in, cells are blended smoothly: one pixel per cell on a small canvas, scaled up with smoothing,
         so neighbouring cells fade into each other instead of reading as hard squares. A one-cell margin
         from the next tile keeps the blend seamless across tile edges */
      var smooth = cs >= 3, mg = smooth ? 1 : 0;
      var cx0 = Math.floor(x0 / cs) - mg, cy0 = Math.floor(y0 / cs) - mg, cx1 = Math.floor((x0 + 255) / cs) + mg, cy1 = Math.floor((y0 + 255) / cs) + mg, qs = {}, a, b;
      var SS = 1 << (CZ - SZ), NS = 1 << SZ;
      for (b = Math.floor(cy0 / SS); b <= Math.floor(cy1 / SS); b++) for (a = Math.floor(cx0 / SS); a <= Math.floor(cx1 / SS); a++) if (b >= 0 && b < NS) qs[quadkey(((a % NS) + NS) % NS, b, SZ)] = 1;
      Promise.all(Object.keys(qs).map(function (q) { return loadShard(q).catch(function () { return []; }); })).then(function (lists) {
        var g = t.getContext("2d");
        if (smooth) {
          var nw = cx1 - cx0 + 1, nh = cy1 - cy0 + 1, o = D.createElement("canvas"), og;
          o.width = nw; o.height = nh; og = o.getContext("2d");
          lists.forEach(function (cells) {
            (cells || []).forEach(function (c) {
              if (c[0] < cx0 || c[0] > cx1 || c[1] < cy0 || c[1] > cy1) return;
              og.fillStyle = BCOL[c[2]]; og.fillRect(c[0] - cx0, c[1] - cy0, 1, 1);
            });
          });
          g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
          g.drawImage(o, cx0 * cs - x0, cy0 * cs - y0, nw * cs, nh * cs);
          done(null, t); return;
        }
        /* draw from the shards' own cell lists: zoomed out, a tile spans up to a million cells and most are empty;
           a cell under 2 px is drawn 2 px so measured coverage still reads at country zoom */
        var w = Math.max(z < CZ - 6 ? 2 : 1, cs);
        lists.forEach(function (cells) {
          (cells || []).forEach(function (c) {
            if (c[0] < cx0 || c[0] > cx1 || c[1] < cy0 || c[1] > cy1) return;
            g.fillStyle = BCOL[c[2]]; g.fillRect(Math.floor(c[0] * cs - x0), Math.floor(c[1] * cs - y0), Math.ceil(w), Math.ceil(w));
          });
        });
        done(null, t);
      });
      return t;
    }
  });
  function drawCov() {
    if (!S.ctx) return;
    if (!covLayer) covLayer = new CovGrid({ pane: "comcov", minZoom: COVZ, opacity: 0.5, maxNativeZoom: 18, updateWhenIdle: true, keepBuffer: 1 });
    var on = S.on.cov;
    if (on && !S.ctx.layer.hasLayer(covLayer)) S.ctx.layer.addLayer(covLayer);
    if (!on && S.ctx.layer.hasLayer(covLayer)) S.ctx.layer.removeLayer(covLayer);
  }
  /* ---------- coverage by network, from the cells phones have seen ----------
     OpenCelliD (community cell-ID database, CC BY-SA 4.0) records each mobile network cell that phones have picked up: its
     network code (MCC-MNC) and a place worked out from where it was heard. tools/build_comms_cells.py folds the newest monthly
     copy into data/comms/cells: per zoom-7 tile, the spots (about 150 m at the equator) where each network was heard. Each spot is
     drawn as a disc of about 1.5 km in its network's colour: a phone heard that network there, which is not a promise of signal.
     Network names come from data/comms/networks.json (the MCC-MNC list, tools/build_comms_networks.mjs). Each network is painted
     solid on its own canvas and then laid down see-through, so its own discs do not darken where they overlap and another network
     shows through. The same spots name the networks heard round a mast that mappers left without an operator (mast info box). */
  var CELLS = W.OSAP_COMMS_CELLS || "data/comms/cells/";
  var NETS = W.OSAP_COMMS_NETS || "data/comms/networks.json", CELL_R = 1500, NEAR_R = 500, PCOVZ = 10;
  var ixP = null, netP = null;
  function getJSON(u) {
    var c = withTimeout(60000);
    return fetch(u, c ? { signal: c.signal } : {}).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }
  function cellIndex() {
    if (ixP) return ixP;
    ixP = getJSON(CELLS + "index.json").then(function (j) { S.cells = j; paintSources(); return j; });
    ixP.catch(function () { ixP = null; });
    return ixP;
  }
  /* "December 2026", the month the copy of the cells was made */
  function monthOf(d) { var m = /^(\d{4})-(\d\d)/.exec(d || ""); return m ? "January February March April May June July August September October November December".split(" ")[m[2] - 1] + " " + m[1] : ""; }
  function cellsAt() { return monthOf(S.cells && S.cells.at) || "monthly"; }
  function nets() {
    if (netP) return netP;
    netP = Promise.all([getJSON(NETS), cellIndex().catch(function () {})]).then(function (r) { return r[0]; })
      .then(function (j) { S.nets = j.mcc || {}; S.netsAt = j.at || ""; S.pcol = {}; S.pcolN = 0; colourNets(); if (active()) drawMasts(); return S.nets; });
    netP.catch(function () { netP = null; });
    return netP;
  }
  /* the provider key of a cell's network: its brand in the MCC-MNC list, else the operator, else the bare code */
  function netKey(mcc, mnc) {
    var id = mcc + "-" + mnc, k = S.netK[id]; if (k) return k;
    var c = S.nets && S.nets[mcc], r = c && c.n[mnc], name = r ? clean(r[0] || r[1], 60) : "";
    if (!name) name = "Network " + id;
    k = provKey(name) || id;
    if (!S.prov[k]) S.prov[k] = name;
    /* 2 a code listed as operating, 1 status unknown or not listed, 0 listed as no longer operating */
    S.netSt[k] = Math.max(S.netSt[k] == null ? -1 : S.netSt[k], r ? (r[2] === 1 ? 2 : r[2] === 2 ? 1 : 0) : 1);
    if (S.nets && !S.netK[id]) S.netN[k] = (S.netN[k] || 0) + ((S.cells && S.cells.nets && S.cells.nets[id]) || 0);
    if (S.nets) S.netK[id] = k;
    return k;
  }
  /* the mobile networks the MCC-MNC list says operate in this country, each once */
  function countryNets() {
    var out = [], seen = {}, cc = S.ctx && S.ctx.cc;
    if (!S.nets || !cc) return out;
    Object.keys(S.nets).forEach(function (mcc) {
      var c = S.nets[mcc]; if (c.cc !== cc && !(c.cc === "us" && FCC_CC[cc])) return; /* the US territories use the US codes */
      Object.keys(c.n).sort(function (a, b) { return a - b; }).forEach(function (mnc) { if (c.n[mnc][2] !== 1) return; var k = netKey(+mcc, +mnc), h = (S.cells && S.cells.nets && S.cells.nets[mcc + "-" + mnc]) || 0; if (seen[k] == null) { seen[k] = 0; out.push(k); } seen[k] += h; });
    });
    /* the networks heard in the most places first: a country can list more networks than there are colors, and code order gave the
       US colors to small carriers and left Verizon and AT&T both gray */
    return out.sort(function (a, b) { return seen[b] - seen[a]; });
  }
  /* the country's mobile networks take the first colours, then the other operators named on masts */
  function colourNets() { countryNets().forEach(function (k) { if (!S.pcol[k] && S.pcolN < PCOL.length) S.pcol[k] = PCOL[S.pcolN++]; }); colourProviders(); }
  function pcovCol(k) {
    if (k === "?") return KINDS.cell.col;
    if (!S.pcol[k] && S.pcolN < PCOL.length) S.pcol[k] = PCOL[S.pcolN++];
    return S.pcol[k] || "#868e96";
  }
  /* shards read lately: { quadkey: promise of { "bx:by" (zoom-10 tile inside the shard): [mcc, mnc, x, y, ...] } }, x and y in spots */
  var CT = new Map(), CT_N = 16;
  function cellShard(q) {
    var v = CT.get(q);
    if (v) { CT.delete(q); CT.set(q, v); return v; }
    v = cellIndex().then(function (ix) {
      if (!ix.n[q]) return {};
      return getJSON(CELLS + q + ".json").then(function (j) {
        var out = {};
        Object.keys(j.c || {}).forEach(function (id) {
          var n = id.split("-"), mcc = +n[0], mnc = +n[1], P = decodeSpots(j.c[id]);
          for (var i = 0; i < P.length; i += 2) { var k = (P[i] >> 8) + ":" + (P[i + 1] >> 8); (out[k] || (out[k] = [])).push(mcc, mnc, P[i], P[i + 1]); }
        });
        return out;
      });
    }).then(function (o) { S.ocErr = false; return o; });
    v.catch(function () { CT.delete(q); S.ocErr = true; paintStatus(); });
    CT.set(q, v); while (CT.size > CT_N) CT.delete(CT.keys().next().value);
    return v;
  }
  /* every spot in a box of world spot coordinates (0 to SPOTS across; x may run past an edge of the map), as each(mcc, mnc, x, y) at
     the middle of the spot. Resolves with false when some of it could not be read. */
  function eachSpot(x0, y0, x1, y1, each) {
    var side = SPOTS >> SZ, jobs = [], ok = true;
    for (var sy = Math.max(0, Math.floor(y0 / side)); sy <= Math.min((1 << SZ) - 1, Math.floor(y1 / side)); sy++) for (var sx = Math.floor(x0 / side); sx <= Math.floor(x1 / side); sx++) (function (sx, sy) {
      var n = 1 << SZ, ox = sx * side, oy = sy * side;
      jobs.push(cellShard(quadkey(((sx % n) + n) % n, sy, SZ)).then(function (B) {
        for (var by = Math.max(0, (y0 - oy) >> 8); by <= Math.min(7, (y1 - oy) >> 8); by++) for (var bx = Math.max(0, (x0 - ox) >> 8); bx <= Math.min(7, (x1 - ox) >> 8); bx++) {
          var P = B[bx + ":" + by] || [];
          for (var i = 0; i < P.length; i += 4) { var x = ox + P[i + 2] + 0.5, y = oy + P[i + 3] + 0.5; if (x >= x0 && x <= x1 && y >= y0 && y <= y1) each(P[i], P[i + 1], x, y); }
        }
      }, function () { ok = false; }));
    })(sx, sy);
    return Promise.all(jobs).then(function () { return ok; });
  }
  var ProvGrid = W.L && L.GridLayer.extend({
    createTile: function (co, done) {
      var t = D.createElement("canvas"); t.width = t.height = 256;
      if (!S.on.pcov) { setTimeout(function () { done(null, t); }, 0); return t; }
      /* a little beyond the tile's edge, so a disc from a spot just over it still reaches in */
      var z = co.z, k0 = SPOTS / (256 * Math.pow(2, z)), yC = (co.y + 0.5) / Math.pow(2, z), la = Math.atan(Math.sinh(Math.PI * (1 - 2 * yC)));
      var r = Math.max(1.5, CELL_R / (40075016.686 * Math.cos(la) / (256 * Math.pow(2, z)))), X0 = co.x * 256 * k0, Y0 = co.y * 256 * k0, by = {}, order = [];
      nets().catch(function () {}).then(function () {
        return eachSpot(X0 - r * k0, Y0 - r * k0, X0 + (256 + r) * k0, Y0 + (256 + r) * k0, function (mcc, mnc, x, y) {
          var k = netKey(mcc, mnc); S.cellNets[k] = 1; if (S.off[k]) return;
          if (!by[k]) { by[k] = []; order.push(k); }
          by[k].push((x - X0) / k0, (y - Y0) / k0);
        });
      }).then(function () {
        if (order.length) {
          var g = t.getContext("2d"), o = D.createElement("canvas"), og; o.width = o.height = 256; og = o.getContext("2d");
          /* the biggest network first, so a small network's area is not buried under it; by its size in the whole copy, not in this
             tile, so the colors blend in the same order in every tile and no seam shows between them */
          order.sort(function (a, b) { return (S.netN[b] || 0) - (S.netN[a] || 0) || (a < b ? -1 : 1); }).forEach(function (k) {
            var P = by[k]; og.clearRect(0, 0, 256, 256); og.fillStyle = pcovCol(k); og.beginPath();
            for (var m = 0; m < P.length; m += 2) { og.moveTo(P[m] + r, P[m + 1]); og.arc(P[m], P[m + 1], r, 0, 2 * Math.PI); }
            og.fill(); g.globalAlpha = 0.3; g.drawImage(o, 0, 0);
          });
        }
        done(null, t);
        clearTimeout(S.pcT); S.pcT = setTimeout(paintCounts, 300);
      });
      return t;
    }
  });
  /* the networks heard within 500 m of a place, from the cells phones have seen (mast info box): [{ key, n }] most spots first */
  function netsNear(lat, lon) {
    var s = Math.sin(lat * DEG), fx = (lon + 180) / 360 * SPOTS, fy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * SPOTS;
    var d = NEAR_R / (40075016.686 * Math.cos(lat * DEG) / SPOTS) + 1, c = {};
    return nets().catch(function () {}).then(function () {
      return eachSpot(fx - d, fy - d, fx + d, fy + d, function (mcc, mnc, x, y) {
        var clat = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / SPOTS))) / DEG, clon = x / SPOTS * 360 - 180;
        if (hav([lat, lon], [clat, clon]) <= NEAR_R) { var k = netKey(mcc, mnc); c[k] = (c[k] || 0) + 1; }
      });
    }).then(function (ok) {
      if (!ok) throw new Error("cells not read");
      return Object.keys(c).sort(function (a, b) { return c[b] - c[a]; }).map(function (k) { return { key: k, n: c[k] }; });
    });
  }
  var pcovLayer = null, pcovSig = "";
  function drawPcov() {
    if (!S.ctx || !ProvGrid) return;
    if (!pcovLayer) { pcovLayer = new ProvGrid({ pane: "comcov", className: "compcov", minZoom: PCOVZ, maxNativeZoom: 18, updateWhenIdle: true, keepBuffer: 1 }); pcovSig = ""; }
    var on = S.on.pcov, sig = JSON.stringify(S.off);
    if (on && !S.ctx.layer.hasLayer(pcovLayer)) { S.ctx.layer.addLayer(pcovLayer); pcovSig = sig; }
    else if (!on && S.ctx.layer.hasLayer(pcovLayer)) S.ctx.layer.removeLayer(pcovLayer);
    else if (on && sig !== pcovSig) { pcovSig = sig; pcovLayer.redraw(); }
  }
  /* the tower's data, for the hover card and the click popup: every line comes from its OpenStreetMap tags */
  var SKIP_TAG = /^(name|name:en|man_made|tower:type|operator|owner|height|ref|brand|source.*|note.*|fixme|created_by|check_date.*|wikidata|wikipedia|image|website|url|phone|contact:.*|email|addr:.*)$/;
  function mastInfo(m) {
    if (m.kind === "fcc") return fccInfo(m);
    if (m.gov) return siteInfo(m);
    var t = m.t, k = KINDS[m.kind], svc = [], freq = [], other = [], rows = [];
    Object.keys(t).forEach(function (x) {
      var mm = x.match(/^communication:([a-z_]+)$/);
      if (mm && yes(t[x])) svc.push(mm[1].replace(/_/g, " "));
      else if (/frequency|band|channel|technology|generation|radio|antenna|mobile_phone:|polarisation|erp|power/i.test(x) && !SKIP_TAG.test(x)) freq.push(x.replace(/^communication:/, "").replace(/[_:]/g, " ") + ": " + clean(t[x], 60));
      else if (/^(tower:construction|construction|structure|material|colour|start_date|ele|access|operator:type|owner:type)$/.test(x)) other.push(x.replace(/[_:]/g, " ") + ": " + clean(t[x], 40));
    });
    var name = clean(t.name || t["name:en"] || "", 80), prov = m.p.map(provName);
    rows.push(["Type", k.name + (t["tower:type"] ? " (" + clean(t["tower:type"], 30) + ")" : "")]);
    rows.push(["Provider", prov.length ? prov.join(", ") : "not mapped"]);
    if (t.operator && clean(t.operator, 80) !== prov.join(", ")) rows.push(["Operator tag", clean(t.operator, 80)]);
    if (t.owner) rows.push(["Owner", clean(t.owner, 80)]);
    if (t.ref) rows.push(["Ref", clean(t.ref, 40)]);
    rows.push(["Height", m.hm ? Math.round(m.h) + " m (mapped)" : "not mapped (" + m.h + " m assumed)"]);
    if (svc.length) rows.push(["Carries", svc.join(", ").slice(0, 160)]);
    if (freq.length) rows.push(["Radio", freq.slice(0, 6).join("; ").slice(0, 220)]);
    if (other.length) rows.push(["Details", other.slice(0, 5).join("; ").slice(0, 160)]);
    rows.push(["Grid", (G && G.mgrs(m.lat, m.lon)) || m.lat.toFixed(5) + ", " + m.lon.toFixed(5)]);
    rows.push(["Source", "OpenStreetMap " + m.id]);
    return "<h3>" + E(name || k.name) + '</h3><table class="comtip">' + rows.map(function (r) { return "<tr><th>" + E(r[0]) + "</th><td>" + E(r[1]) + "</td></tr>"; }).join("") + "</table>";
  }
  function mastPopup(m) {
    var near = '<div class="comnear" data-comnear="' + E(m.id) + '"><p class="obs">Looking up the networks phones heard round this mast…</p></div>', chk = '<p><button type="button" class="linkish" data-comchk="' + m.lat.toFixed(5) + "," + m.lon.toFixed(5) + '">Check coverage here</button></p></div>';
    if (m.kind === "fcc") return '<div data-keep-pop="1">' + fccInfo(m) +
      '<p class="obs">The register holds structures that must be registered, generally over 200 feet (61 m) or near an airport. It is not a list of cell sites and does not say which networks are on this one. ' +
      '<a href="https://wireless2.fcc.gov/UlsApp/AsrSearch/asrRegistrationSearch.jsp" target="_blank" rel="noopener noreferrer">Look up the number at the FCC</a></p>' + near + chk;
    if (m.gov) { var gl = S.siteIx.countries[m.gov]; return '<div data-keep-pop="1">' + siteInfo(m) +
      '<p class="obs">' + E(gl.note) + ' <a href="' + E(gl.url) + '" target="_blank" rel="noopener noreferrer">Open the source list</a> (' + E(gl.licence) + ")</p>" + near + chk; }
    var osm = "https://www.openstreetmap.org/" + m.id.replace(/^(node|way|relation)\//, "$1/");
    return '<div data-keep-pop="1">' + mastInfo(m) +
      '<p class="obs">OpenStreetMap, community-mapped; may be missing, moved or out of date. <a href="' + E(osm) + '" target="_blank" rel="noopener noreferrer">Open in OpenStreetMap</a></p>' +
      (m.kind === "bcast" ? "" : near) + chk;
  }
  /* fills the mast box with the networks whose cells phones picked up within 500 m: an inference, not the mast's own tag */
  function fillNear(m) {
    netsNear(m.lat, m.lon).then(function (L) {
      var el = D.querySelector('[data-comnear="' + (W.CSS && CSS.escape ? CSS.escape(m.id) : m.id) + '"]'); if (!el) return;
      el.innerHTML = '<p><b>Networks heard within 500 m</b> <small>(OpenCelliD, ' + cellsAt() + ' copy)</small>: ' +
        (L.length ? L.slice(0, 6).map(function (x) { return '<span class="comsw" style="background:' + pcovCol(x.key) + '"></span>' + E(provName(x.key)) + " (" + x.n + (x.n === 1 ? " spot" : " spots") + ")"; }).join(", ") : "none recorded") + "</p>" +
        '<p class="obs">' + (m.p.length ? "Cells near a mast may be on other masts close by." : m.kind === "fcc" ? "These are the networks phones picked up close to this structure; their antennas may be on it or on others close by." : "Mappers did not name this mast's network; these are the networks phones picked up close to it, a likely match, not a record.") + "</p>";
    }, function () {
      var el = D.querySelector('[data-comnear="' + (W.CSS && CSS.escape ? CSS.escape(m.id) : m.id) + '"]'); if (el) el.innerHTML = '<p class="obs">The networks heard here could not be looked up.</p>';
    });
  }
  /* hover card on mouse and pen screens; on touch the tap popup carries the same data */
  var HOVER = !!(W.matchMedia && W.matchMedia("(hover: hover)").matches);
  /* map canvases ignore the pointer (index.html hands clicks out itself), so Leaflet tooltips never open on canvas circles:
     find the mast under the mouse here and open one shared card on it */
  var shown = [], tip = null, tipId = "", hovRaf = 0;
  function hoverOff() { if (tip && S.ctx) S.ctx.layer.removeLayer(tip); tip = null; tipId = ""; }
  function mastAt(e) {
    var map = S.ctx.map, pt = map.mouseEventToContainerPoint(e), best = null, bd = 9;
    bd = map.getZoom() < 9 ? 9 : 12;
    shown.forEach(function (m) { var q = map.latLngToContainerPoint([m.lat, m.lon]), d = Math.hypot(q.x - pt.x, q.y - pt.y); if (d < bd) { bd = d; best = m; } });
    return best;
  }
  function onHover(e) {
    if (hovRaf) return;
    hovRaf = requestAnimationFrame(function () {
      hovRaf = 0;
      if (!active() || !shown.length || (e.target && e.target.closest && e.target.closest(".leaflet-popup, .leaflet-control"))) { hoverOff(); return; }
      var m = mastAt(e);
      if (!m) { hoverOff(); return; }
      if (m.id === tipId) return;
      hoverOff();
      tip = L.tooltip({ direction: "top", offset: [0, -7], className: "comtipw", opacity: 1, interactive: false }).setLatLng([m.lat, m.lon]).setContent(mastInfo(m));
      tipId = m.id; S.ctx.layer.addLayer(tip);
    });
  }
  /* a mast drawn as a tower icon on the shared canvas (thousands stay fast; taps still hit the round badge):
     a coloured badge with a white lattice tower, radio waves for phone masts, wider waves for broadcast towers.
     Small zoomed-out badges stay plain dots, where a glyph would only be noise */
  var MastMark = W.L && L.CircleMarker.extend({
    _updatePath: function () {
      var R = this._renderer; if (!R._drawing || this._empty()) return;
      var c = R._ctx, p = this._point, r = this._radius, o = this.options, k = o.kind;
      c.beginPath();
      /* a structure on the FCC's register is a diamond, so it never reads as a mapped mast */
      if (k === "fcc") { c.moveTo(p.x, p.y - r); c.lineTo(p.x + r, p.y); c.lineTo(p.x, p.y + r); c.lineTo(p.x - r, p.y); c.closePath(); }
      else c.arc(p.x, p.y, r, 0, Math.PI * 2);
      c.fillStyle = o.fillColor; c.globalAlpha = o.fillOpacity; c.fill(); c.globalAlpha = 1;
      c.lineWidth = o.weight; c.strokeStyle = o.color; c.stroke();
      if (r < 6 || k === "fcc") return;
      var h = r * 0.62, x = p.x, y = p.y + r * 0.08;
      c.strokeStyle = "#fff"; c.lineWidth = Math.max(1.2, r / 6); c.lineCap = "round"; c.lineJoin = "round";
      c.beginPath();
      c.moveTo(x - h * 0.5, y + h); c.lineTo(x, y - h * 0.75); c.lineTo(x + h * 0.5, y + h);
      c.moveTo(x - h * 0.28, y + h * 0.3); c.lineTo(x + h * 0.28, y + h * 0.3);
      c.stroke();
      c.beginPath(); c.arc(x, y - h * 0.75, Math.max(1, r / 9), 0, Math.PI * 2); c.fillStyle = "#fff"; c.fill();
      if (k === "comm") return;
      var waves = k === "bcast" ? [0.5, 0.85] : [0.5];
      c.lineWidth = Math.max(1, r / 8);
      waves.forEach(function (w) {
        var rr = h * w;
        c.beginPath(); c.arc(x, y - h * 0.75, rr, -Math.PI * 0.32, Math.PI * 0.32); c.stroke();
        c.beginPath(); c.arc(x, y - h * 0.75, rr, Math.PI * 0.68, Math.PI * 1.32); c.stroke();
      });
    }
  });
  /* the checked place: the communications checkpoint, its answer's colour as the dot; the phone glyph without the symbols */
  function comIcon(lv, wait) {
    if (W.OSAP_SYM && W.OSAP_SYM.icon) return W.OSAP_SYM.icon("g_comcheck", { cls: "comv" + (wait ? " comv-wait" : ""), badge: LV[lv].c, scale: 0.8 });
    return L.divIcon({ className: "comv" + (wait ? " comv-wait" : ""), html: '<span style="background:' + LV[lv].c + '">' + PHONE + "</span>", iconSize: [28, 28], iconAnchor: [14, 14] });
  }
  function drawMasts() {
    if (!S.ctx) return;
    if (!canv) canv = L.canvas({ padding: 0.3 });
    if (!mastLayer) mastLayer = L.layerGroup();
    if (!S.ctx.layer.hasLayer(mastLayer)) S.ctx.layer.addLayer(mastLayer);
    /* the mast whose info box is open is kept through a redraw (a map move, a finished check), so the box stays open */
    var map = S.ctx.map, pop = map._popup, keep = pop && map.hasLayer(pop) && pop._source && mastLayer.hasLayer(pop._source) ? pop._source : null;
    mastLayer.eachLayer(function (l) { if (l !== keep) mastLayer.removeLayer(l); });
    if (!seeMasts()) { S.drawn = S.fccDrawn = S.siteDrawn = 0; drawPcov(); paintCounts(); paintStatus(); return; }
    var z = map.getZoom(), b = map.dataBounds().pad(0.1), n = 0, rad = z < 7 ? 0.6 : z < 9 ? 0.75 : z < 11 ? 1.4 : 1.8;
    shown = []; hoverOff();
    Object.keys(S.masts).forEach(function (id) {
      var m = S.masts[id]; if (!S.on[m.kind] || !provOn(m) || !b.contains([m.lat, m.lon])) return;
      if (S.on.gov && z >= MASTZ && siteAt(m)) return;
      if (keep && keep.options.mid === id) { n++; shown.push(m); return; }
      var mo = { renderer: canv, mid: id, kind: m.kind, radius: (m.kind === "bcast" ? 5.5 : 5) * rad, color: "#fff", weight: z < 9 ? 1 : 1.5, fillColor: provCol(m), fillOpacity: 0.95 };
      // the telecommunications-tower symbol, the network's (or kind's) colour as the dot
      var mk = W.OSAP_SYM && W.OSAP_SYM.mark ? W.OSAP_SYM.mark([m.lat, m.lon], "i_tower", L.extend(mo, { badge: mo.fillColor, scale: Math.min(0.85, 0.3 + rad * 0.3) })) : new MastMark([m.lat, m.lon], mo);
      mk.bindPopup(function () { if (m.kind !== "bcast") setTimeout(function () { fillNear(m); }, 0); return mastPopup(m); });
      mk.addTo(mastLayer); n++; shown.push(m);
    });
    S.drawn = n; S.fccDrawn = 0; S.siteDrawn = 0;
    if (S.on.gov && z >= MASTZ) Object.keys(S.sites).forEach(function (id) {
      var m = S.sites[id]; if (m.gov !== siteCC() || !provOn(m) || !b.contains([m.lat, m.lon])) return;
      S.siteDrawn++; shown.push(m);
      if (keep && keep.options.mid === id) return;
      new MastMark([m.lat, m.lon], { renderer: canv, mid: id, kind: "gov", radius: z < 12 ? 3 : z < 14 ? 5 : 7, color: "#212529", weight: z < 12 ? 0.8 : 1.5, fillColor: provCol(m), fillOpacity: 0.95 })
        .bindPopup(function () { setTimeout(function () { fillNear(m); }, 0); return mastPopup(m); }).addTo(mastLayer);
    });
    if (S.on.fcc && fccHere() && z >= MASTZ) Object.keys(S.fcc).forEach(function (id) {
      var m = S.fcc[id]; if (!b.contains([m.lat, m.lon])) return;
      S.fccDrawn++; shown.push(m);
      if (keep && keep.options.mid === id) return;
      new MastMark([m.lat, m.lon], { renderer: canv, mid: id, kind: "fcc", radius: z < 11 ? 4 : 6, color: "#fff", weight: 1.5, fillColor: FCC_COL, fillOpacity: 0.9 })
        .bindPopup(function () { setTimeout(function () { fillNear(m); }, 0); return mastPopup(m); }).addTo(mastLayer);
    });
    drawPcov(); paintCounts(); paintStatus();
  }
  function loadView() {
    if (!active()) return;
    var map = S.ctx.map;
    loadStored(S.ctx.cc); loadFcc(); loadSites();
    if (map.getZoom() < MASTZ) { drawMasts(); paintStatus(); return; }
    var b = map.dataBounds(), all = boxesFor(b.getSouth(), b.getWest(), b.getNorth(), b.getEast()).length;
    S.partial = all > VIEW_BOXES;
    var cb = S.ctx.bounds && (typeof S.ctx.bounds === "function" ? S.ctx.bounds() : S.ctx.bounds);
    if (storedHere() && cb && L.latLngBounds(cb).contains(b)) { S.partial = false; drawMasts(); paintStatus(); return; }
    ensureMasts(b.getSouth(), b.getWest(), b.getNorth(), b.getEast(), VIEW_BOXES).then(drawMasts, drawMasts);
    drawMasts(); paintStatus();
  }
  function drawResult() {
    if (!S.ctx) return;
    if (!chkLayer) chkLayer = L.layerGroup();
    if (!S.ctx.layer.hasLayer(chkLayer)) S.ctx.layer.addLayer(chkLayer);
    chkLayer.clearLayers();
    var r = S.result, svg = L.svg({ pane: "comchk" });
    if (S.mode === "line" && S.line.length && !(r && r.line)) {
      L.polyline(S.line, { pane: "comchk", renderer: svg, color: "#1c7ed6", weight: 3, dashArray: "6 6", interactive: false }).addTo(chkLayer);
      S.line.forEach(function (p) { L.circleMarker(p, { pane: "comchk", renderer: svg, radius: 4, color: "#1c7ed6", fillColor: "#fff", fillOpacity: 1, interactive: false }).addTo(chkLayer); });
    }
    if (!r) return;
    if (r.busy && r.lat != null) {
      L.marker([r.lat, r.lon], { pane: "comchk", keyboard: false, title: "Checking this place",
        icon: comIcon(0, true) }).addTo(chkLayer);
      return;
    }
    if (!r.rows && !r.line) return;
    if (r.line) {
      for (var i = 1; i < r.samples.length; i++) {
        var a = r.samples[i - 1], b = r.samples[i], lv = Math.min(a.v.level, b.v.level);
        L.polyline([[a.lat, a.lon], [b.lat, b.lon]], { pane: "comchk", renderer: svg, color: "#fff", weight: 9, opacity: 0.9, interactive: false }).addTo(chkLayer);
        L.polyline([[a.lat, a.lon], [b.lat, b.lon]], { pane: "comchk", renderer: svg, color: LV[lv].c, weight: 5.5, opacity: 1 })
          .bindTooltip(LV[lv].t + " at " + km(a.at) + " to " + km(b.at) + " along", { sticky: true }).addTo(chkLayer);
      }
      return;
    }
    /* one sight line per nearby mast: solid green = clear line of sight over the terrain, dashed red = terrain in the way.
       A wide invisible line under each one makes it easy to tap for the mast's name and the reason */
    r.rows.forEach(function (x) {
      if (x.kind === "bcast" || x.clear == null) return;
      var ll = [[x.m.lat, x.m.lon], [r.lat, r.lon]], why = sightText(x);
      L.polyline(ll, { pane: "comchk", renderer: svg, color: x.clear ? "#2f9e44" : "#e03131", weight: 2.5, opacity: 0.9, dashArray: x.clear ? null : "5 5", interactive: false }).addTo(chkLayer);
      var hit = L.polyline(ll, { pane: "comchk", renderer: svg, color: "#000", weight: 16, opacity: 0, className: "comsight" });
      hit.bindPopup(function () { return '<div data-keep-pop="1">' + why + "</div>"; });
      if (HOVER) hit.bindTooltip(why, { sticky: true, className: "comtipw" });
      hit.addTo(chkLayer);
    });
    var pin = L.marker([r.lat, r.lon], { pane: "comchk", keyboard: true, title: LV[r.v.level].t + (r.partial ? " (still checking)" : ""),
      icon: comIcon(r.v.level, r.partial) });
    pin.addTo(chkLayer);
    if (S.ctx.put) S.ctx.put("com:check", pin);
  }
  /* the checked place: a phone with signal bars on a badge coloured by the answer */
  var PHONE = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="4" y="3" width="9" height="18" rx="2"/><path d="M8 17.5h1"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
  function sightText(x) {
    var pn = x.m.p.map(provName).join(", "), n = clean(x.m.t.name || "", 60) || pn || KINDS[x.kind].name;
    return "<b>" + E(n) + "</b>, " + E(km(x.d)) + "<br>" + (x.clear ? "Clear line of sight from this mast to the checked place"
      : "Terrain blocks the line of sight from this mast (" + Math.round(-x.worst) + " m short)") + '<br><small>Estimate over terrain only: no buildings, trees or antenna direction</small>';
  }
  function legend() {
    var Lg = W.OSAP_LEGEND; if (!Lg || !S.ctx) return;
    var h = "<h3>Comms</h3>";
    Object.keys(KINDS).forEach(function (k) { if (S.on[k]) h += '<div>' + (W.OSAP_SYM ? W.OSAP_SYM.sw("i_tower", KINDS[k].col) : '<span class="comsw" style="background:' + KINDS[k].col + '"></span>') + E(KINDS[k].plural) + (k === "cell" ? " (named networks in their own colors)" : "") + "</div>"; });
    if (S.on.gov && siteList()) h += '<div><span class="comsw comgov"></span>Phone sites on the government list (each in a network\'s color, dark ring)</div>';
    if (S.on.fcc && fccHere()) h += '<div><span class="comdia"></span>FCC registered structures</div>';
    if (S.on.cov) h += '<div class="comkey">Phones tested here: ' + BANDS.map(function (b, i) { return '<span class="comsq" style="background:' + BCOL[i] + '" title="' + E(b) + '"></span>'; }).join("") + " <small>slow to fast; each test cell is about 2.4 km, blended for display</small></div>";
    if (S.on.pcov) h += '<div class="comkey">Coverage by network, where phones picked up its cells (OpenCelliD): ' + Object.keys(S.pcol).filter(function (k) { return !S.off[k]; }).slice(0, 8).map(function (k) { return '<span class="comsq" style="background:' + S.pcol[k] + '" title="' + E(provName(k)) + '"></span>'; }).join("") + " <small>each network in its own color</small></div>";
    if (S.result) h += '<div class="comkey">' + [3, 2, 1].map(function (l) { return '<span class="comsw" style="background:' + LV[l].c + '"></span>' + E(LV[l].t); }).join("<br>") + "</div>";
    if (S.result && !S.result.line) h += '<div class="comkey"><span class="comln"></span>Mast in clear line of sight<br><span class="comln comln-x"></span>Terrain blocks the mast</div>';
    Lg.set("comms", h, S.ctx.rail);
  }

  /* ---------- panel ---------- */
  function skeleton() {
    var r = S.ctx.rail;
    r.innerHTML =
      '<div class="sec comsec" data-cppart="coverage"><h3>Will I have phone signal?</h3>' +
      '<div class="combtns" role="group" aria-label="What to check"><button type="button" data-cmode="place">A place</button><button type="button" data-cmode="line">Along a line</button><button type="button" data-cmode="route">Planned route</button></div>' +
      '<p class="obs" id="com-hint"></p><div id="com-res" aria-live="polite"></div></div>' +
      '<div class="sec comsec" data-cppart="networks"><h3>On the map</h3><div id="com-tg"></div><p class="obs" id="com-st"></p></div>' +
      '<div class="sec comsec" id="com-ops" data-cppart="networks"></div>' +
      '<div class="sec comsec" data-cppart="coverage"><h3>How the answer is worked out</h3>' +
      "<p>1. <b>Measured</b>: did phones run speed tests on a mobile network in this spot (a cell about 2.4 km across) or right next to it? A test there proves there was some service, on some network, in those months.</p>" +
      "<p>2. <b>Estimated</b>: for the nearest mapped masts within 35 km, is there a clear line of sight over the terrain from a " +
      "mast (its mapped height, or 30 m) to a phone held 1.5 m up, allowing for the Earth's curve? In sight within 12 km counts as likely, 12 to 35 km as possible, and a mast within 3 km but behind a hill as possible.</p>" +
      '<p class="obs">This is an estimate, not a promise of signal. It cannot see which network a mast serves, its bands, power or which way its antennas point, buildings, trees, outages or jamming. ' +
      "A place with no measured tests and no mapped mast may still have signal: many masts are not mapped. Before relying on a phone, carry another way to talk (satellite messenger or radio).</p>" +
      '<p class="obs rtsrc" id="com-src"></p></div>';
    r.querySelector(".combtns").addEventListener("click", function (e) {
      var b = e.target.closest("[data-cmode]"); if (!b) return;
      var m = b.getAttribute("data-cmode");
      if (m === "route") { checkRoute(); return; }
      S.mode = m; S.line = []; if (m === "line" && S.result && !S.result.line) S.result = null;
      paintMode(); drawResult();
    });
    r.addEventListener("click", function (e) {
      var t = e.target.closest("[data-comact]"); if (!t) return;
      var a = t.getAttribute("data-comact");
      if (a === "undo") { S.line.pop(); paintMode(); drawResult(); }
      else if (a === "clear") { S.line = []; S.result = null; paintMode(); paintResult(); drawResult(); legend(); }
      else if (a === "go") runLine(S.line.slice());
      else if (a === "zoom") { var bb = S.result && S.result.line ? L.latLngBounds(S.result.pts) : S.result && L.latLngBounds([[S.result.lat, S.result.lon]]); if (bb) S.ctx.map.fitBounds(bb.pad(0.2), { maxZoom: 13 }); }
    });
    r.querySelector("#com-ops").addEventListener("change", function (e) {
      var k = e.target.getAttribute("data-comprov"); if (k == null) return;
      if (e.target.checked) delete S.off[k]; else S.off[k] = true;
      provChanged();
    });
    r.querySelector("#com-ops").addEventListener("click", function (e) {
      var b = e.target.closest("[data-comprovall]"); if (!b) return;
      if (b.getAttribute("data-comprovall") === "1") S.off = {};
      else { Object.keys(S.prov).forEach(function (k) { S.off[k] = true; }); S.off["?"] = true; }
      provChanged();
    });
    r.querySelector("#com-tg").addEventListener("change", function (e) {
      var k = e.target.getAttribute("data-comtg"); if (!k) return;
      S.on[k] = e.target.checked; lsSet();
      if (k === "cov") drawCov(); else if (k === "pcov") drawPcov(); else { drawMasts(); if (k === "fcc") loadFcc(); if (k === "gov") loadSites(); }
      legend();
    });
    paintToggles(); paintMode(); paintResult(); paintSources(); paintStatus();
  }
  function paintToggles() {
    var el = S.ctx && S.ctx.rail.querySelector("#com-tg"); if (!el) return;
    el.innerHTML = Object.keys(KINDS).map(function (k) {
      return '<label class="comtg"><input type="checkbox" data-comtg="' + k + '"' + (S.on[k] ? " checked" : "") + '><span class="comsw" style="background:' + KINDS[k].col + '"></span>' + E(KINDS[k].plural) + (k === "cell" ? " (named networks in their own colors)" : "") + ' <span class="comn" data-comn="' + k + '"></span></label>';
    }).join("") + (W.OSAP_SOLD ? "" : '<label class="comtg"><input type="checkbox" data-comtg="cov"' + (S.on.cov ? " checked" : "") + '><span class="comsq" style="background:' + BCOL[2] + '"></span>Measured phone coverage (all networks)</label>') +
      '<label class="comtg"><input type="checkbox" data-comtg="pcov"' + (S.on.pcov ? " checked" : "") + '><span class="comsq" style="background:' + PCOL[0] + '"></span>Coverage by network (cells phones have picked up)</label>' +
      (siteList() ? '<label class="comtg"><input type="checkbox" data-comtg="gov"' + (S.on.gov ? " checked" : "") + '><span class="comsw comgov"></span>Phone sites on the government list <span class="comn" data-comn="gov"></span></label>' +
        '<p class="obs">' + E(siteList().source + ", " + siteList().at + ". " + siteList().note) + (siteList().permit ? " In the coverage check they count as possible, never likely." : "") + "</p>" : "") +
      (fccHere() ? '<label class="comtg"><input type="checkbox" data-comtg="fcc"' + (S.on.fcc ? " checked" : "") + '><span class="comdia"></span>FCC registered structures <span class="comn" data-comn="fcc"></span></label>' +
        '<p class="obs">The US register of antenna structures, generally those over 200 feet (61 m) or near an airport. It is not a list of cell sites, and the coverage check does not count them.</p>' : "");
    paintCounts();
  }
  function paintCounts() {
    if (!S.ctx) return;
    var map = S.ctx.map, b = map.dataBounds(), c = { cell: 0, bcast: 0, comm: 0 }, ops = {}, nm = 0, all = 0;
    var z = seeMasts(), gv = S.on.gov && map.getZoom() >= MASTZ;
    if (z) Object.keys(S.masts).forEach(function (id) {
      var m = S.masts[id]; if (!b.contains([m.lat, m.lon]) || (gv && siteAt(m))) return;
      if (provOn(m)) c[m.kind]++;
      if (m.kind === "bcast") return;
      all++;
      if (!m.p.length) { nm++; return; }
      m.p.forEach(function (k) { ops[k] = (ops[k] || 0) + 1; });
    });
    if (gv) Object.keys(S.sites).forEach(function (id) {
      var m = S.sites[id]; if (m.gov !== siteCC() || !b.contains([m.lat, m.lon])) return;
      all++; m.p.forEach(function (k) { ops[k] = (ops[k] || 0) + 1; });
    });
    var ge = S.ctx.rail.querySelector('[data-comn="gov"]'); if (ge) ge.textContent = map.getZoom() >= MASTZ ? "(" + S.siteDrawn + " in view)" : "(zoom in to see them)";
    Object.keys(c).forEach(function (k) { var el = S.ctx.rail.querySelector('[data-comn="' + k + '"]'); if (el) el.textContent = z ? "(" + c[k] + " in view)" : ""; });
    var fe = S.ctx.rail.querySelector('[data-comn="fcc"]'); if (fe) fe.textContent = map.getZoom() >= MASTZ ? "(" + S.fccDrawn + " in view)" : "(zoom in to see them)";
    paintProviders(ops, nm, all, z);
    legend();
  }
  /* the providers whose masts are in view, then the country's mobile networks from the MCC-MNC list and any other network whose
     cells are on the map, each with its switch; a provider switched off stays listed while it is in view */
  function paintProviders(ops, nm, all, z) {
    var oe = S.ctx.rail.querySelector("#com-ops"); if (!oe) return;
    var ol = Object.keys(ops).sort(function (a, b) { return ops[b] - ops[a] || provName(a).localeCompare(provName(b)); }).slice(0, 24);
    /* the country's mobile networks first, then other operators named on masts in view, then networks only seen as cells */
    var cn = countryNets(), seen = {}, list = [], cnSet = {};
    cn.forEach(function (k) { cnSet[k] = 1; });
    cn.concat(ol, S.on.pcov ? Object.keys(S.cellNets) : []).forEach(function (k) { if (!seen[k] && list.length < 32) { seen[k] = 1; list.push(k); } });
    if (nm) list.push("?");
    var offN = Object.keys(S.off).filter(function (k) { return S.off[k]; }).length;
    if (!list.length) {
      oe.innerHTML = "<h3>Service providers</h3><p class=\"obs\">" + (z ? "No phone or communication mast in view." : "Zoom in to about city level to see the networks whose masts are here.") +
        (offN ? " " + offN + " provider" + (offN === 1 ? " is" : "s are") + ' switched off. <button type="button" class="linkish" data-comprovall="1">Switch all on</button>' : "") + "</p>";
      return;
    }
    oe.innerHTML = "<h3>Service providers</h3>" +
      '<p class="obs">Tick the networks to show. Each network has its own color for its masts and for the places phones have picked up its cells; the masts, the colored areas and the coverage check follow your choice.</p>' +
      '<div class="comprov">' + list.map(function (k) {
        var why = k === "?" ? nm + " masts in view" : ops[k] ? ops[k] + " masts in view" : cnSet[k] ? "network in " + (S.ctx.name || "this country") : S.netSt[k] === 0 ? "cells on the map; listed as no longer operating" : "cells on the map";
        return '<label class="comtg"><input type="checkbox" data-comprov="' + E(k) + '"' + (S.off[k] ? "" : " checked") + '><span class="comsw" style="background:' + pcovCol(k) + '"></span>' + E(provName(k)) + ' <span class="comn">(' + E(why) + ")</span></label>";
      }).join("") + "</div>" +
      '<p><button type="button" data-comprovall="1">All</button> <button type="button" data-comprovall="0">None</button></p>' +
      '<p class="obs">Mast names come from ' + (siteList() ? "the government list and from " : "") + 'the "operator" tags mappers put on masts in OpenStreetMap' + (nm ? "; " + nm + " of " + all + " masts in view have none (tap one to see the networks heard round it)" : "") + ". " +
      "Some names are tower companies that rent space to several networks. The country's networks come from the list of mobile network codes (MCC-MNC). " +
      "The colored areas are where phones picked up each network's cells (OpenCelliD, " + cellsAt() + " copy), drawn about 1.5 km round each spot: proof a phone heard that network there, not a promise of signal, and empty where nobody collected. " +
      "The measured-coverage shading (yellow to green squares) counts all networks together.</p>";
  }
  function paintStatus() {
    var el = S.ctx && S.ctx.rail.querySelector("#com-st"); if (!el) return;
    var z = S.ctx.map.getZoom(), msg = [], st = S.stored[S.ctx.cc] || {}, see = seeMasts();
    if (st.busy) msg.push("Loading the stored masts and towers for " + (S.ctx.name || "this country") + "…");
    else if (st.ok) msg.push("Masts and towers for all of " + (S.ctx.name || "this country") + " from a stored OpenStreetMap copy of " + String(st.at || "").slice(0, 10) + (z >= MASTZ ? "; outside it they are read live." : "."));
    if (!see) msg.push("Zoom in to about city level to load masts and towers.");
    else if (S.mastBusy) msg.push("Loading masts and towers from OpenStreetMap…");
    else if (S.mastErr) msg.push(S.mastErr + "; move the map to try again.");
    else if (S.partial) msg.push("Masts are loaded for the middle of the map; zoom in or pan to see the rest.");
    if (S.on.cov && z < COVZ) msg.push("Zoom in to see measured coverage.");
    if (S.on.pcov && z < PCOVZ) msg.push("Zoom in to about city level to see coverage by network.");
    if (S.on.pcov && S.ocErr) msg.push("Some of the coverage by network did not load; move the map to try again.");
    if (S.on.gov && S.siteErr) msg.push("Some sites on the government list did not load; move the map to try again.");
    if (S.on.fcc && fccHere() && S.fccErr) msg.push("Some FCC registered structures did not load; move the map to try again.");
    if (S.covErr) msg.push(S.covErr + ".");
    el.textContent = msg.join(" ");
    var masts = S.on.cell || S.on.bcast || S.on.comm || (S.on.gov && !!siteList()), far = !see && !st.busy && masts, dn = S.drawn + S.siteDrawn;
    /* the panel note sits below the fold on a phone: say it on the map, with a button that does it */
    if (chip) chip.hidden = !far;
    S.note = !masts ? "" : st.busy ? "Loading towers…" : far ? "Zoom in to see towers" : S.mastBusy && !dn ? "Loading towers…" : S.mastErr && !dn ? "Towers did not load; move the map to retry" :
      dn + (dn === 1 ? " tower" : " towers") + " on the map";
    paintNote();
  }
  /* on a phone the folded sheet shows one line under the tab name: the check's answer, else what the map shows */
  function paintNote() {
    var el = S.ctx && S.ctx.rail.querySelector("#com-res"); if (!el) return;
    var r = S.result, n = r && r.v ? LV[r.v.level].t + " here" : r && r.line ? "Coverage along the line checked" : S.note;
    if (n) el.setAttribute("data-sheet-note", n); else el.removeAttribute("data-sheet-note");
  }
  var chip = null;
  var Chip = W.L && L.Layer.extend({
    onAdd: function (map) {
      chip = D.createElement("button"); chip.type = "button"; chip.className = "comzoom"; chip.hidden = true;
      chip.textContent = "Zoom in to see towers";
      L.DomEvent.disableClickPropagation(chip);
      chip.addEventListener("click", function () { map.setView(map.getCenter(), MASTZ + 1); });
      map.getContainer().appendChild(chip); paintStatus();
    },
    onRemove: function () { if (chip) chip.remove(); chip = null; }
  });
  function paintSources() {
    var el = S.ctx && S.ctx.rail.querySelector("#com-src"); if (!el) return;
    var c = S.cov;
    el.innerHTML = 'Sources: masts and towers, <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a> (ODbL) via Geofabrik Postpass or Overpass, read live. ' +
      (W.OSAP_SOLD ? "" : 'Measured coverage, <a href="https://github.com/teamookla/ookla-open-data" target="_blank" rel="noopener noreferrer">Speedtest by Ookla Global Fixed and Mobile Network Performance Maps</a>' +
      (c ? ", " + E((c.periods || []).join(" and ")) : "") + " (CC BY-NC-SA 4.0, non-commercial). ") +
      'Coverage by network, <a href="https://opencellid.org" target="_blank" rel="noopener noreferrer">OpenCelliD</a> (CC BY-SA 4.0), ' + cellsAt() + ' copy' + (S.cells ? " (made " + E(S.cells.at) + ", readings since " + E(S.cells.from) + ")" : "") + ', places rounded by OSAP; network names from the MCC-MNC list (cavoq/mcc-mnc-list, from Wikipedia, CC BY-SA 4.0). ' +
      (siteList() ? 'Phone sites, <a href="' + E(siteList().url) + '" target="_blank" rel="noopener noreferrer">' + E(siteList().source) + "</a> (" + E(siteList().licence) + "), list of " + E(siteList().at) + ", arranged by OSAP. " : "") +
      (fccHere() ? 'Registered structures, <a href="https://www.fcc.gov/wireless/systems-utilities/antenna-structure-registration" target="_blank" rel="noopener noreferrer">FCC Antenna Structure Registration</a> (US Government work)' + (S.fccIx ? ", copy of " + E(S.fccIx.at) : "") + ", constructed structures only. " : "") +
      "Terrain, AWS Terrain Tiles (SRTM, GMTED and others, about 30 to 90 m). Worked out in this browser; a planning aid, not a record.";
  }
  function paintMode() {
    if (!S.ctx) return;
    var r = S.ctx.rail;
    r.querySelectorAll("[data-cmode]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-cmode") === S.mode)); });
    var h = r.querySelector("#com-hint");
    if (S.mode === "place") h.innerHTML = "Tap the map where you will be.";
    else h.innerHTML = "Tap the map to draw the line you will travel (" + S.line.length + " point" + (S.line.length === 1 ? "" : "s") + ")." +
      ' <button type="button" data-comact="go"' + (S.line.length < 2 ? " disabled" : "") + '>Check this line</button> <button type="button" data-comact="undo"' + (S.line.length ? "" : " disabled") + ">Undo</button>" +
      ' <button type="button" data-comact="clear"' + (S.line.length || S.result ? "" : " disabled") + ">Clear</button>";
  }
  function provRow(p) {
    var m = p.mast, why = !m ? "no mast within 35 km" : m.clear === true ? "mast " + km(m.d) + " away, in line of sight" : m.clear === false ? "mast " + km(m.d) + " away, behind terrain" : "mast " + km(m.d) + " away";
    return '<li><span class="comsw" style="background:' + LV[p.level].c + '"></span><b>' + E(p.name) + "</b>: " + E(LV[p.level].t) + ", " + E(why) + "</li>";
  }
  function mastRow(x) {
    var pn = x.m.p.map(provName).join(", "), n = clean(x.m.t.name || "", 60) || pn, k = KINDS[x.kind];
    if (n && pn && n !== pn) n += " (" + pn + ")";
    var los = x.clear == null ? (S.result && S.result.partial ? "checking terrain…" : "terrain not read") : x.clear ? "in line of sight" : "behind terrain (" + Math.round(-x.worst) + " m short)";
    return "<li>" + '<span class="comsw" style="background:' + k.col + '"></span>' + E(n || k.name) + ", " + km(x.d) + ", " + los + "</li>";
  }
  function paintResult() {
    var el = S.ctx && S.ctx.rail.querySelector("#com-res"); if (!el) return;
    var r = S.result;
    /* on a phone the folded sheet shows the answer under the tab name */
    paintNote();
    if (!r) { el.innerHTML = ""; return; }
    if (r.busy) { el.innerHTML = '<p class="obs" id="com-prog">' + E(r.busy) + "</p>"; return; }
    if (r.err) { el.innerHTML = '<p class="obs">' + E(r.err) + "</p>"; return; }
    var head = function (lv, sub) { return '<div class="comv-h" style="border-color:' + LV[lv].c + '"><b style="color:' + LV[lv].c + '">' + E(LV[lv].t) + "</b>" + (sub ? "<br><span>" + sub + "</span>" : "") + "</div>"; };
    if (r.line) {
      var cnt = [0, 0, 0, 0], gap = 0, run = 0, runStart = 0, gaps = [];
      r.samples.forEach(function (s, i) {
        cnt[s.v.level]++;
        var bad = s.v.level <= 1;
        if (bad && !run) runStart = s.at;
        run = bad ? 1 : 0;
        var nx = r.samples[i + 1];
        if (bad && (!nx || nx.v.level > 1)) { var len = (nx ? nx.at : s.at) - runStart; gaps.push([runStart, len]); gap = Math.max(gap, len); }
      });
      var nS = r.samples.length, pc = function (l) { return Math.round(cnt[l] / nS * 100); };
      /* the headline: likely when most of the line is, no sign when half of it has none, possible otherwise */
      var overall = cnt[0] === nS ? 0 : cnt[3] >= nS * 0.7 ? 3 : cnt[1] + cnt[0] >= nS * 0.5 ? 1 : 2;
      el.innerHTML = head(overall, E(km(r.total)) + " checked at " + nS + " points: " + pc(3) + "% likely, " + pc(2) + "% possible, " + pc(1) + "% no sign" + (cnt[0] ? ", " + pc(0) + "% unknown" : "") + ".") +
        (gaps.length ? "<p><b>Stretches with no sign of coverage</b>" + (gap ? " (longest about " + E(km(gap)) + ")" : "") + ":</p><ul class=\"comgaps\">" +
          gaps.slice(0, 8).map(function (g) { return "<li>From " + E(km(g[0])) + " along, for about " + E(km(Math.max(g[1], 500))) + "</li>"; }).join("") + "</ul>" : "<p>No stretch without any sign of coverage.</p>") +
        (r.big ? '<p class="obs">The line is long, so only measured tests were used (no mast line-of-sight). Check shorter parts for the terrain estimate.</p>' : "") +
        (!r.mastsOk && !r.big ? '<p class="obs">Masts could not be loaded, so this uses measured tests only.</p>' : "") +
        '<p><button type="button" data-comact="zoom">Zoom to the line</button> <button type="button" data-comact="clear">Clear</button></p>';
      return;
    }
    var m = r.meas, v = r.v, parts = [];
    if (m.here >= 0) parts.push("Phones ran speed tests on a mobile network in this spot (best average " + E(BANDS[m.here]) + ").");
    else if (m.near >= 0) parts.push("No tests in this spot, but there were next to it, within about 3 km (best average " + E(BANDS[m.near]) + ").");
    else if (m.ok) parts.push("No phone speed tests were recorded within about 3 km.");
    else parts.push("Measured coverage could not be loaded.");
    var cells = r.rows.filter(function (x) { return x.kind !== "bcast"; }).sort(function (a, b) { return a.d - b.d; }).slice(0, 8), bcs = r.rows.filter(function (x) { return x.kind === "bcast"; });
    if (r.partial === "masts") parts.push(r.mastsOk ? "Reading the masts round this place…" : "Loading the masts round this place…");
    else if (r.partial === "terrain") parts.push("Checking the terrain between the masts and this place…");
    if (r.slow) parts.push("The live mast server is slow, so this uses the masts already loaded; check again later for more.");
    if (r.partial === "masts" && !cells.length) {}
    else if (!r.mastsOk) parts.push("Masts could not be loaded, so there is no line-of-sight estimate.");
    else if (!cells.length) parts.push("No communication mast is mapped within 35 km.");
    else if (v.mast) parts.push("The best mapped mast is " + E(km(v.mast.d)) + " away and " + (v.mast.clear ? "in line of sight" : v.mast.clear == null ? "close enough to count before the terrain is read" : "behind terrain, but close") + ".");
    else parts.push("The mapped masts nearby are out of sight behind terrain or too far away.");
    if (cells.some(function (x) { return x.m.permit; })) parts.push("Sites from the list of radio permits count as possible at most: a permit does not show that a station is on.");
    el.innerHTML = head(v.level, "<code>" + E((G && G.mgrs(r.lat, r.lon)) || "") + "</code>" + (r.partial ? ' <span class="comwait">Still checking</span>' : "")) + "<p>" + parts.join(" ") + "</p>" +
      (r.offN ? '<p class="obs">Only the providers you ticked are counted (' + r.offN + " switched off). Measured tests are from all networks.</p>" : "") +
      (r.byProv && r.byProv.length ? "<p><b>By provider</b> <small>(estimate from their mapped masts)</small></p><ul class=\"comlist\">" + r.byProv.map(provRow).join("") + "</ul>" : "") +
      (cells.length ? "<p><b>Nearest masts</b></p><ul class=\"comlist\">" + cells.map(mastRow).join("") + "</ul>" : "") +
      (bcs.length ? "<p><b>Radio and TV towers within 60 km</b></p><ul class=\"comlist\">" + bcs.map(mastRow).join("") + "</ul>" : r.mastsOk ? '<p class="obs">No radio or TV broadcast tower is mapped within 60 km.</p>' : "") +
      '<p><button type="button" data-comact="zoom">Zoom here</button> <button type="button" data-comact="clear">Clear</button></p>';
  }

  /* a provider switched on or off: redraw, and check the place again for the networks now chosen */
  function provChanged() {
    offSet(); drawMasts();
    var r = S.result;
    if (r && r.v && !r.line) runPlace(r.lat, r.lon);
    else if (r && r.line) { var el = S.ctx.rail.querySelector("#com-res"); if (el && !el.querySelector(".comre")) el.insertAdjacentHTML("afterbegin", '<p class="obs comre">You changed the providers: check the line again to use them.</p>'); }
  }

  /* ---------- actions ---------- */
  function runPlace(lat, lon) {
    var tok = ++S.token;
    S.result = { busy: "Checking this place…", lat: lat, lon: lon }; paintResult(); drawResult();
    checkPlace(lat, lon, { onStage: function (r) { if (tok !== S.token) return; S.result = r; paintResult(); drawResult(); } }).then(function (r) { if (tok !== S.token) return; S.result = r; paintResult(); drawResult(); legend(); drawMasts(); },
      function () { if (tok !== S.token) return; S.result = { err: "The check could not be finished. Try again." }; paintResult(); });
  }
  function runLine(pts) {
    if (pts.length < 2) return;
    var tok = ++S.token;
    S.result = { busy: "Checking the line…" }; paintResult();
    checkLine(pts).then(function (r) { if (tok !== S.token) return; S.result = r; S.line = []; paintMode(); paintResult(); drawResult(); legend(); drawMasts(); },
      function () { if (tok !== S.token) return; S.result = { err: "The check could not be finished. Try again." }; paintResult(); });
  }
  function routeLine() {
    var rt = W.OSAP_ROUTETAB, c = rt && rt.line && rt.line();
    if (c && c.length >= 2) return c.map(function (p) { return [p.lat != null ? p.lat : p[0], p.lng != null ? p.lng : p[1]]; });
    try { var cur = JSON.parse(localStorage.getItem("osap-route-cur")); if (cur && cur.wps && cur.wps.length >= 2) return cur.wps.map(function (w) { return [+w.lat, +w.lon]; }); } catch (e) {}
    return null;
  }
  function checkRoute() {
    var pts = routeLine();
    if (!pts) { S.result = { err: "There is no planned route yet. Plan one on the Route tab, or draw a line here." }; S.mode = "line"; paintMode(); paintResult(); return; }
    S.mode = "line"; S.line = []; paintMode();
    runLine(pts);
    S.ctx.map.fitBounds(L.latLngBounds(pts).pad(0.15), { maxZoom: 13 });
  }
  /* taps on the map while the Comms tab is open (not while measuring or drawing an area) */
  var down = null;
  function mine(e) {
    if (!active()) return false;
    var mapEl = S.ctx.map.getContainer();
    if (!mapEl.contains(e.target) || mapEl.classList.contains("measuring") || D.querySelector("#area-ctl .areahint")) return false;
    if (e.target.closest && e.target.closest(".leaflet-control,.leaflet-popup,.comv,.leaflet-interactive,.leaflet-marker-icon")) return false;
    /* masts sit on a canvas that ignores the pointer, so a tap on one reaches here as a tap on the map: leave it to the
       mast (its info box), or the place check it started redrew the masts and closed the box straight away */
    if (shown.length && mastAt(e)) return false;
    /* Comms planning is waiting for a tap to set a terrain link end (Link tab) */
    if (W.OSAP_COMMSPLAN && W.OSAP_COMMSPLAN.picking && W.OSAP_COMMSPLAN.picking()) return false;
    return true;
  }
  W.addEventListener("pointerdown", function (e) { down = mine(e) ? [e.clientX, e.clientY] : null; }, true);
  W.addEventListener("click", function (e) {
    if (!mine(e) || !down || Math.abs(e.clientX - down[0]) + Math.abs(e.clientY - down[1]) > 8) return;
    var ll = S.ctx.map.mouseEventToLatLng(e), lat = ll.lat, lon = G ? G.wrap(ll.lng) : ll.lng;
    if (S.mode === "line") { if (S.result && S.result.line) S.result = null; if (S.line.length < 60) S.line.push([lat, lon]); paintMode(); paintResult(); drawResult(); }
    else runPlace(lat, lon);
  });
  D.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-comchk]"); if (!b || !active()) return;
    var p = b.getAttribute("data-comchk").split(",").map(Number); S.ctx.map.closePopup(); S.mode = "place"; paintMode(); runPlace(p[0], p[1]);
  });
  var mvT = null;
  function onMove() { if (!active()) return; clearTimeout(mvT); mvT = setTimeout(function () { loadView(); paintStatus(); }, 350); }

  var st = D.createElement("style");
  st.textContent = ".comsec h3{margin-bottom:6px}.combtns{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 8px}.combtns button{flex:1 1 auto}" +
    ".combtns button[aria-pressed=true]{background:var(--accent);color:var(--on-accent,#fff);border-color:var(--accent)}" +
    ".comtg{display:flex;align-items:center;gap:6px;margin:3px 0}.comn{color:var(--muted);font-size:12px}" +
    ".comsw{display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:5px;vertical-align:middle;border:1px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.25)}" +
    ".comgov{background:#adb5bd;border-color:#212529;border-width:2px;box-shadow:none}" +
    ".comsq{display:inline-block;width:12px;height:12px;margin-right:2px;vertical-align:middle;opacity:.8}" +
    ".comdia{display:inline-block;width:9px;height:9px;margin:0 6px 0 1px;vertical-align:middle;transform:rotate(45deg);background:#212529;border:1px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.35)}" +
    ".comln{display:inline-block;width:22px;height:0;border-top:3px solid #2f9e44;margin-right:6px;vertical-align:middle}.comln-x{border-top:3px dashed #e03131}" +
    ".comv-h{border-left:5px solid;padding:6px 10px;margin:6px 0;background:var(--card,rgba(0,0,0,.03));border-radius:4px}.comv-h b{font-size:16px}.comv-h span{font-size:12px}" +
    ".comlist,.comgaps{margin:4px 0 8px;padding-left:18px}.comlist li,.comgaps li{margin:2px 0}.comlist{list-style:none;padding-left:0}" +
    ".comv-wait span,.comv-wait .msb{animation:comwait 1.1s ease-in-out infinite}@keyframes comwait{50%{opacity:.45}}.comwait{font-weight:600}@media (prefers-reduced-motion:reduce){.comv-wait span{animation:none}}" +
    ".comv{background:none;border:0}.comv span{display:flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.5)}.comv svg{display:block}" +
    ".comkey{margin-top:4px}.rtsrc{font-size:11px}.linkish{font:inherit;background:none;border:0;color:var(--accent);text-decoration:underline;padding:0;cursor:pointer}" +
    ".combtns button{min-height:32px}@media (pointer:coarse){.comsec input,.comsec select{font-size:16px!important}.combtns button,[data-comact]{min-height:40px}}" +
    ".comzoom{position:absolute;left:50%;top:44px;transform:translateX(-50%);z-index:800;padding:8px 14px;min-height:40px;border-radius:20px;border:1px solid var(--line,#ccc);" +
    "background:var(--surface,#fff);color:var(--ink,#111);font:600 14px/1.2 inherit;box-shadow:0 2px 8px rgba(0,0,0,.35);cursor:pointer}.comzoom[hidden]{display:none}" +
    ".comtipw{width:max-content;max-width:320px;white-space:normal}.comtipw h3,.leaflet-popup-content .comtip+p{margin:0 0 4px}.comtipw h3{font-size:13px}" +
    "table.comtip{border-collapse:collapse;font-size:12px;line-height:1.35}table.comtip th{text-align:left;font-weight:600;padding:1px 8px 1px 0;vertical-align:top;white-space:nowrap;color:var(--muted,#555)}table.comtip td{padding:1px 0;white-space:normal;overflow-wrap:anywhere}";
  D.head.appendChild(st);

  /* ---------- entry point ---------- */
  var hooked = null;
  function show(ctx) {
    S.ctx = ctx; mastLayer = null; covLayer = null; chkLayer = null; pcovLayer = null;
    /* colours are handed out per country, biggest networks first, so every country gets the full set */
    if (S.pcolCC !== ctx.cc) { S.pcolCC = ctx.cc; S.pcol = {}; S.pcolN = 0; if (S.nets) colourNets(); else colourProviders(); }
    panes(); skeleton(); drawCov(); drawResult(); legend();
    if (Chip) ctx.layer.addLayer(new Chip());
    if (hooked !== ctx.map) {
      ctx.map.on("moveend", onMove); hooked = ctx.map;
      if (HOVER) { var box = ctx.map.getContainer(); box.addEventListener("mousemove", onHover); box.addEventListener("mouseleave", function () { hoverOff(); }); }
    }
    shown = []; tip = null; tipId = "";
    covIndex().catch(function () {});
    nets().catch(function () {});
    setTimeout(loadView, 0);
  }
  W.OSAP_COMMSTAB = { show: show, check: function (lat, lon) { S.mode = "place"; paintMode(); runPlace(lat, lon); }, line: function (pts) { runLine(pts); },
    /* the line check without touching the panel or the map, for Comms planning's route corridor: every provider counted.
       Resolves { samples: [{ at (m), v: { level 0-3 }, meas: { ok }, mastsOk }], total, big, mastsOk }. */
    netsNear: function (lat, lon) { return netsNear(lat, lon).then(function (L) { return L.map(function (x) { return { key: x.key, name: provName(x.key), n: x.n }; }); }); },
    evaluate: function (pts, opt) { return checkLine(pts, { all: true, quiet: true, signal: opt && opt.signal }); },
    sources: function () { var st = S.ctx && S.stored[S.ctx.cc]; return { cov: S.cov ? (S.cov.periods || []).join(" and ") : "", masts: st && st.ok ? String(st.at || "").slice(0, 10) : "" }; },
    state: function () { return { gov: S.siteDrawn, sites: Object.keys(S.sites).length, siteErr: S.siteErr, fcc: S.fccDrawn, cellsAt: S.cells && S.cells.at, pcov: !!(pcovLayer && S.ctx && S.ctx.layer.hasLayer(pcovLayer)), pcol: S.pcol, drawn: S.drawn, prov: S.prov, off: S.off, masts: Object.keys(S.masts).length, boxes: Object.keys(S.boxes).length, cov: S.covCells.size, mode: S.mode, line: S.line.length, result: S.result, on: S.on, mastErr: S.mastErr, covErr: S.covErr }; } };
  if (W.OSAP_COMMS_WAIT && D.documentElement.getAttribute("data-view") === "comms") W.OSAP_COMMS_WAIT();
}
  (function boot(n) { if (window.OSAP_GEO && window.L) main(); else if (n < 400) setTimeout(function () { boot(n + 1); }, 50); })(0);
})(typeof window !== "undefined" ? window : globalThis);
