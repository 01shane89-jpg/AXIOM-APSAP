/* AXIOM OSAP · Planes in the air in a Sentinel-2 pass (rules "s2planes-v1", detector in assets/osap-planes-lib.js).
   - Where: Satellite before/after (assets/osap-sat.js) > "Planes in the air" > "Find planes in the After pass". Works on the
     drawn area or the map view, up to MAX_KM across, on the pass picked as After.
   - What it reads: the blue, near-infrared, green and red 10 m bands (B02, B08, B03, B04) of each tile of the pass, as 16-bit
     COGs from the same AWS Open Data bucket the pictures come from (keyless, CORS "*", byte ranges, nothing stored or sent
     anywhere). The search runs in a worker (assets/osap-planes-worker.js) so the map stays usable; without workers it runs on
     the page.
   - What it shows: each find as a ringed dot on the map with its line of travel, and a row in the window. The pop-up shows the
     four-color smear itself (the evidence), the line of travel, the heading when the detector strip (the tile's
     granule_metadata.xml, or cloud parallax on the find's line: rules s2dir-v1), a contrail or the speed settles which way, the
     ground speed as a range over heights 0 to 12 km, the pass and the rule set. It is a detection in a picture, never an
     identification, and it is not checked against flight tracking: the pop-up says so.
   - Landsat 8 and 9 (rules "l89planes-v1", 16 Dec 2026): "List Landsat passes" finds the Collection 2 Level 2 scenes over the same
     area on Microsoft Planetary Computer (keyless STAC search and a short-lived read token, CORS "*"; USGS data, public domain).
     Seven 30 m bands, up to MAX_KM_L across. Level 2 arrives about 8 days after the pass, so this looks back, it does not watch.
     Before each Landsat search the rule is replayed on a recorded aircraft (assets/osap-planes-proof.js, 25 Nov 2026 Gulf A380):
     no find there and the search says the rule is broken instead of reporting a quiet pass (planted-case rule, 16 Dec 2026).
   - Grey mode (rules s2planes-g1, on by default, "Grey aircraft too"): also accepts a find seen in blue, green and red when the
     near-infrared picture shows nothing (grey military aircraft over forest); such finds are marked "3b" and say so.
   - Nothing is saved: results last until the next search or until the window is closed with another pass.
   API: window.OSAP_SATPLANES { run(pass, bbox, src), into(el), clear(), state() } */
(function () {
  "use strict";
  if (typeof window === "undefined") return;
  var W = window, D = document, map = W.__asapMap, Lf = W.L;
  if (!map || !Lf) return;
  var MAX_KM = 30, MAX_ITEMS = 4, KT = 1.943844, KMH = 3.6, RES = 10, CROP = 44, MAX_KM_L = 60, RES_L = 30, CROP_L = 24;
  var PC = "https://planetarycomputer.microsoft.com/api", LS_DAYS = 120, LS_MAXC = 80;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function L() { return W.OSAP_PLANES_LIB; }
  /* what the calibrated rules found on held-out passes (docs/S2PLANES_CALIBRATION.md) */
  var CAL_TXT = "checked against aircraft broadcasting their positions in 126 passes over 10 regions (Oct-Dec 2026), the calibrated rules found 43 of 49 widebodies, 165 of 227 narrowbodies (38 of 42 over sea, 77 of 119 over desert or city), 52 of 72 regional aircraft, 11 of 46 business jets, 6 of 288 light aircraft, 7 of 10 large military transports (C-17, C-130J) and 1 of 20 fighters or trainers";
  function rulesTxt(grey, tuned) { return tuned ? L().RULES_TUNED + " (calibrated, grey mode included)" : L().RULES + (grey ? " with grey mode " + L().RULES_GREY : ""); }
  function io() { return W.OSAP_SAT && W.OSAP_SAT._io; }
  function sizeKm(bb) { var mid = (bb[1] + bb[3]) / 2; return [(bb[2] - bb[0]) * 111.32 * Math.cos(mid * Math.PI / 180), (bb[3] - bb[1]) * 110.57]; }
  function km(a, b, c, d) { var r = Math.PI / 180, x = Math.sin((c - a) * r / 2), y = Math.sin((d - b) * r / 2); return 12742 * Math.asin(Math.sqrt(x * x + Math.cos(a * r) * Math.cos(c * r) * y * y)); }
  function brg(a, b, c, d) { var r = Math.PI / 180, y = Math.sin((d - b) * r) * Math.cos(c * r), x = Math.cos(a * r) * Math.sin(c * r) - Math.sin(a * r) * Math.cos(c * r) * Math.cos((d - b) * r); return (Math.atan2(y, x) / r + 360) % 360; }
  function deg3(v) { v = Math.round(v) % 360; return ("00" + v).slice(-3) + "°"; }
  function kt(lo, hi) { var a = Math.round(lo * KT / 10) * 10, b = Math.round(hi * KT / 10) * 10; return (a === b ? "about " + a : a + "–" + b) + " kt"; }
  function kmh(lo, hi) { var a = Math.round(lo * KMH / 10) * 10, b = Math.round(hi * KMH / 10) * 10; return (a === b ? "about " + a : a + "–" + b) + " km/h"; }
  function spd(lo, hi) { return kt(lo, hi) + " (" + kmh(lo, hi) + ")"; }

  map.createPane("satplpane"); map.getPane("satplpane").style.zIndex = 645;
  var S = { run: 0, busy: "", err: "", pass: null, area: null, src: "", found: [], notes: [], grp: null, box: null, done: false, grey: true, sensor: "s2", proof: null };
  var LS = { busy: "", err: "", passes: null, area: null, tok: null, tokExp: 0 };
  // Check this pass: the find-to-broadcast matcher (match-v1) against the broadcasts the refresh-satpass job saves around each pass
  // over the watch areas (tools/satpass_adsb.mjs; sealed, read through /locked/). Same areas as the job's AREAS.
  var CHK_AREAS = { tw: [117.5, 21.5, 123.5, 26.5], gulf: [50, 24, 57.5, 28] }, CHK = "locked/live-satpass/";
  var C = { run: 0, busy: "", err: "", rows: null, note: "", proof: null, at: "" };
  /* grey mode (rules s2planes-g1 in osap-planes-lib.js): on by default, the analyst can turn it off; remembered on this device */
  try { S.grey = localStorage.getItem("osap-satpl-grey") !== "0"; } catch (e) {}
  /* calibrated rules (s2planes-g2, calibrated against broadcasting aircraft, docs/S2PLANES_CALIBRATION.md): on by default */
  S.tuned = true;
  try { S.tuned = localStorage.getItem("osap-satpl-tuned") !== "0"; } catch (e) {}
  var host = null;

  /* ---------- worker ---------- */
  var wk = null, wkDead = false, RID = 0, PEND = {};
  function detect(msg) {
    if (!wk && !wkDead) {
      try {
        wk = new Worker("assets/osap-planes-worker.js");
        wk.onmessage = function (e) { var m = e.data || {}, p = PEND[m.id]; if (!p) return; delete PEND[m.id]; if (m.error) p[1](new Error(m.error)); else p[0](m.res); };
        wk.onerror = function () { wkDead = true; wk = null; var P = PEND; PEND = {}; Object.keys(P).forEach(function (k) { P[k][1](new Error("worker")); }); };
      } catch (e) { wkDead = true; wk = null; }
    }
    var tx = msg.kind === "landsat" ? L().landsat.BANDS.map(function (b) { return msg[b].buffer; }) : [msg.b02.buffer, msg.b08.buffer, msg.b03.buffer, msg.b04.buffer];
    if (wk) return new Promise(function (res, rej) { var id = ++RID; PEND[id] = [res, rej]; msg.id = id; wk.postMessage(msg, tx); })
      .catch(function (e) { if (String(e && e.message) !== "worker") throw e; return onPage(msg); });
    return onPage(msg);
  }
  function onPage(msg) { return new Promise(function (res) { setTimeout(function () { res(msg.kind === "landsat" ? L().landsat.detect(msg) : L().detect(msg)); }, 30); }); }

  /* ---------- reading the bands ---------- */
  function urlsOf(it) {
    var b = it.bands; if (!b || !/\/B02\.tif$/i.test(b[2])) return null;
    return [b[2], b[2].replace(/B02\.tif$/i, "B08.tif"), b[1], b[0]];   // B02, B08, B03, B04 (detector order)
  }
  function crop(A, w, h, x, y, CROP) {
    CROP = CROP || 44;
    var cv = D.createElement("canvas"); cv.width = CROP; cv.height = CROP;
    var g = cv.getContext("2d"), im = g.createImageData(CROP, CROP), X0 = Math.round(x) - CROP / 2, Y0 = Math.round(y) - CROP / 2, lo = Infinity, hi = -Infinity;
    for (var j = 0; j < CROP; j++) for (var i = 0; i < CROP; i++) { var X = X0 + i, Y = Y0 + j; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; for (var b = 0; b < 3; b++) { var v = A[b][Y * w + X]; if (v) { if (v < lo) lo = v; if (v > hi) hi = v; } } }
    var sp = Math.max(1, hi - lo);
    for (j = 0; j < CROP; j++) for (i = 0; i < CROP; i++) {
      X = X0 + i; Y = Y0 + j; var o = (j * CROP + i) * 4; im.data[o + 3] = 255; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      for (b = 0; b < 3; b++) im.data[o + b] = Math.round(255 * Math.pow(Math.max(0, Math.min(1, (A[b][Y * w + X] - lo) / sp)), 0.7));
    }
    g.putImageData(im, 0, 0);
    try { return cv.toDataURL("image/png"); } catch (e) { return ""; }
  }
  /* the tile's granule_metadata.xml (next to B02.tif in the sentinel-cogs layout, same keyless CORS bucket): the detector strip
     map behind "which way" (direction rules s2dir-v1 in osap-planes-lib.js). Missing or unreadable: null, and the page falls back
     to cloud parallax, the contrail and the speed cues. */
  var GM = {};
  function gridOf(it, sig) {
    var u = urlsOf(it); u = u && u[0].replace(/B02\.tif$/i, "granule_metadata.xml");
    if (!u || !/granule_metadata\.xml$/.test(u) || typeof fetch !== "function") return Promise.resolve(null);
    if (!GM[u]) GM[u] = fetch(u, sig ? { signal: sig } : {}).then(function (r) { return r.ok ? r.text() : ""; }).then(function (t) { return L().detGrid(t); }).catch(function () { delete GM[u]; return null; });
    return GM[u];
  }
  function oneTile(it, bb, run, sig) {
    var U = urlsOf(it); if (!U) return Promise.resolve({ note: it.id + ": the four 10 m bands are not listed for this tile" });
    var X = io(), grid = null;
    gridOf(it, sig).then(function (g) { grid = g; });
    return Promise.all(U.map(X.tif)).then(function (os) {
      if (run !== S.run) return null;
      var o = os[0], z = o.u.zone, so = o.u.south;
      if (os.some(function (b) { return Math.abs(b.res - RES) > 0.01 || b.u.zone !== z; })) return { note: it.id + ": bands are not all 10 m in one grid" };
      var ub = [Infinity, Infinity, -Infinity, -Infinity];
      [[bb[1], bb[0]], [bb[1], bb[2]], [bb[3], bb[0]], [bb[3], bb[2]], [bb[1], (bb[0] + bb[2]) / 2], [bb[3], (bb[0] + bb[2]) / 2]].forEach(function (q) {
        var m = X.utm(q[0], q[1], z, so); ub[0] = Math.min(ub[0], m[0]); ub[1] = Math.min(ub[1], m[1]); ub[2] = Math.max(ub[2], m[0]); ub[3] = Math.max(ub[3], m[1]);
      });
      var r = X.snap([Math.max(ub[0], o.bb[0]), Math.max(ub[1], o.bb[1]), Math.min(ub[2], o.bb[2]), Math.min(ub[3], o.bb[3])], o.bb, RES);
      if (r[2] - r[0] < 300 || r[3] - r[1] < 300) return null;    // under 30 px of this tile in the area: the next tile has it
      var w = Math.round((r[2] - r[0]) / RES), h = Math.round((r[3] - r[1]) / RES);
      return Promise.all(os.map(function (b) { return b.t.readRasters({ bbox: r, width: w, height: h, interleave: true, signal: sig }); })).then(function (A) {
        if (run !== S.run) return null;
        A = A.map(function (a) { return a instanceof Uint16Array ? a : Uint16Array.from(a); });
        var rgb = [A[3].slice(), A[2].slice(), A[0].slice()];     // kept for the pop-up pictures (the worker takes the originals)
        S.busy = "Searching " + it.id + " for moving objects…"; draw();
        return detect({ b02: A[0], b08: A[1], b03: A[2], b04: A[3], w: w, h: h, off: it.off || 0, grey: S.grey, tuned: S.tuned }).then(function (res) {
          return gridOf(it, sig).then(function (g) { return { it: it, r: r, w: w, h: h, z: z, so: so, res: res, rgb: rgb, grid: g || grid }; });
        });
      });
    });
  }
  function place(t) {
    var LB = L(), out = [], ls = t.sensor === "landsat", SEN = ls ? LB.landsat : LB, px = ls ? RES_L : RES;
    (t.res.found || []).forEach(function (f) {
      var E = t.r[0] + (f.x + 0.5) * px, N = t.r[3] - (f.y + 0.5) * px, ll = LB.utmInv(E, N, t.z, t.so), up = LB.utmInv(E, N + 1000, t.z, t.so);
      if (ll[0] < S.area[1] || ll[0] > S.area[3] || ll[1] < S.area[0] || ll[1] > S.area[2]) return;
      var conv = brg(ll[0], ll[1], up[0], up[1]); if (conv > 180) conv -= 360;
      var tr = SEN.trackAt(ll[0]), dir = { how: "", det: 0, cand: [] }, ro;
      if (ls) ro = SEN.readOut(f, { trackDeg: tr, conv: conv });   // Landsat: no strip map; a contrail or the speed settles which way
      else {
      /* which way: the strip from the metadata grid, else cloud parallax along the find's own line (s2dir-v1) */
      var st = LB.detStrips(t.grid, E, N);
      if (st && st.parity) { dir.how = "grid"; dir.det = st.det; dir.parity = st.parity; }
      else {
        if (st) dir.cand = st.cand;
        var cs = LB.cloudStrip(t.rgb[2], t.rgb[0], t.w, t.h, f.x - f.d[0] / 2, f.y - f.d[1] / 2, { trackDeg: tr, conv: conv, off: t.it.off || 0 });
        if (cs.s) { dir.how = "cloud"; dir.parity = cs.s; } else dir.why = cs.why;
      }
      if (!t.grid) dir.noGrid = true;
      ro = LB.readOut(f, { px: RES, trackDeg: tr, conv: conv, parity: dir.parity });
      }
      out.push({ lat: ll[0], lon: ll[1], f: f, ro: ro, dir: ls ? null : dir, tile: t.it.id, t: t.it.t, sensor: t.sensor || "s2", pic: crop(t.rgb, t.w, t.h, f.x - f.d[0] / 2, f.y - f.d[1] / 2, ls ? CROP_L : CROP) });
    });
    return out;
  }

  function run(pass, bb, src) {
    if (!pass || !bb || !L() || !io()) return;
    var k = sizeKm(bb);
    cReset(); S.run++; S.err = ""; S.notes = []; S.found = []; S.pass = pass; S.area = bb; S.src = src || ""; S.done = false; S.searchedGrey = S.grey; S.searchedTuned = S.tuned; S.sensor = "s2"; S.proof = null; layers();
    if (k[0] > MAX_KM + 0.5 || k[1] > MAX_KM + 0.5) {
      S.err = (src === "Map view" ? "The map view" : "The drawn area") + " is " + Math.round(k[0]) + " × " + Math.round(k[1]) + " km. The plane search reads every 10 m pixel of four color bands, so it works on up to " + MAX_KM + " × " + MAX_KM + " km: " + (src === "Map view" ? "zoom in" : "draw a smaller area") + " and try again.";
      draw(); return;
    }
    var runId = S.run, ac = typeof AbortController === "function" ? new AbortController() : null, sig = ac ? ac.signal : null;
    S.ac = ac;
    var items = pass.items.slice(0, MAX_ITEMS);
    S.busy = "Reading the blue, near-infrared, green and red bands…"; draw();
    items.reduce(function (ch, it) {
      return ch.then(function () {
        if (runId !== S.run) return;
        return oneTile(it, bb, runId, sig).then(function (t) {
          if (!t || runId !== S.run) return;
          if (t.note) { S.notes.push(t.note); return; }
          if (t.res.tooBusy) { S.notes.push(t.it.id + ": too much cloud or glare in the area to search"); return; }
          place(t).forEach(function (p) {
            if (S.found.some(function (q) { return km(q.lat, q.lon, p.lat, p.lon) < 0.1; })) return;   // the same plane in two overlapping tiles
            p.rules = t.res.rules; S.found.push(p);
          });
        }).catch(function (e) { if (runId === S.run) S.notes.push(it.id + ": " + (e && e.message || e)); });
      });
    }, Promise.resolve()).then(function () {
      if (runId !== S.run) return;
      S.busy = ""; S.done = true;
      if (!S.found.length && S.notes.length && S.notes.length >= items.length) S.err = "Could not search this pass: " + S.notes.join("; ");
      layers(); draw();
    });
  }
  /* ---------- Landsat 8 and 9 ---------- */
  function areaNow() { var st = W.OSAP_SAT && W.OSAP_SAT.state && W.OSAP_SAT.state(); return st && st.area ? { bb: st.area, src: st.src || "" } : null; }
  function lsToken() {
    if (LS.tok && Date.now() < LS.tokExp - 120000) return Promise.resolve(LS.tok);
    return fetch(PC + "/sas/v1/token/landsateuwest/landsat-c2").then(function (r) { if (!r.ok) throw new Error("read token refused (" + r.status + ")"); return r.json(); }).then(function (j) {
      if (!j || typeof j.token !== "string" || /[\s"<>]/.test(j.token)) throw new Error("read token not understood");
      LS.tok = j.token; LS.tokExp = Date.parse(j["msft:expiry"] || "") || Date.now() + 30 * 60000; return LS.tok;
    });
  }
  function lsList() {
    var A = areaNow(); if (!A) { LS.err = "Draw an area or open the window on the map first."; draw(); return; }
    LS.busy = "Looking for Landsat 8 and 9 passes…"; LS.err = ""; LS.passes = null; LS.area = A; draw();
    var to = new Date(), from = new Date(Date.now() - LS_DAYS * 864e5);
    fetch(PC + "/stac/v1/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
      collections: ["landsat-c2-l2"], bbox: A.bb, datetime: from.toISOString() + "/" + to.toISOString(), limit: 60,
      query: { platform: { "in": ["landsat-8", "landsat-9"] }, "eo:cloud_cover": { lt: LS_MAXC } }, sortby: [{ field: "properties.datetime", direction: "desc" }] }) })
      .then(function (r) { if (!r.ok) throw new Error("catalog search refused (" + r.status + ")"); return r.json(); })
      .then(function (j) {
        var B = L().landsat.BANDS;
        LS.passes = (j.features || []).filter(function (f) { return f && f.assets && B.every(function (b) { return f.assets[b] && /^https:\/\/landsateuwest\.blob\.core\.windows\.net\//.test(f.assets[b].href || ""); }); })
          .map(function (f) { var pr = f.properties || {}; return { id: String(f.id), t: Date.parse(pr.datetime), bb: Array.isArray(f.bbox) && f.bbox.length === 4 ? f.bbox : undefined, sat: pr.platform === "landsat-9" ? "Landsat 9" : "Landsat 8", cloud: pr["eo:cloud_cover"], urls: B.map(function (b) { return f.assets[b].href; }) }; })
          .filter(function (p) { return isFinite(p.t); });
        LS.busy = ""; draw();
      }).catch(function (e) { LS.busy = ""; LS.err = "Could not list Landsat passes: " + (e && e.message || e); draw(); });
  }
  /* the planted case: the recorded 25 Nov 2026 A380 must give one find before a pass is searched */
  function lsProof() {
    var PF = W.OSAP_PLANES_PROOF;
    if (!PF || !PF.landsat) return Promise.resolve({ ok: false, why: "the recorded test aircraft is not loaded" });
    var c = PF.landsat, n = c.w * c.h, msg = { kind: "landsat", w: c.w, h: c.h };
    L().landsat.BANDS.forEach(function (b, k) { msg[b] = c.bands().subarray(k * n, (k + 1) * n).slice(); });
    return detect(msg).then(function (r) { return { ok: !!(r && r.found && r.found.length === 1 && r.rules === L().landsat.RULES), at: Date.now(), name: c.name }; },
      function (e) { return { ok: false, why: String(e && e.message || e) }; });
  }
  function lsTile(p, bb, run, sig, tok) {
    var X = io(), B = L().landsat.BANDS;
    return Promise.all(p.urls.map(function (u) { return X.tif(u + "?" + tok); })).then(function (os) {
      if (run !== S.run) return null;
      var o = os[0], z = o.u.zone, so = o.u.south;
      if (os.some(function (b) { return Math.abs(b.res - RES_L) > 0.01 || b.u.zone !== z; })) return { note: p.id + ": bands are not all 30 m in one grid" };
      var ub = [Infinity, Infinity, -Infinity, -Infinity];
      [[bb[1], bb[0]], [bb[1], bb[2]], [bb[3], bb[0]], [bb[3], bb[2]], [bb[1], (bb[0] + bb[2]) / 2], [bb[3], (bb[0] + bb[2]) / 2]].forEach(function (q) {
        var m = X.utm(q[0], q[1], z, so); ub[0] = Math.min(ub[0], m[0]); ub[1] = Math.min(ub[1], m[1]); ub[2] = Math.max(ub[2], m[0]); ub[3] = Math.max(ub[3], m[1]);
      });
      var r = X.snap([Math.max(ub[0], o.bb[0]), Math.max(ub[1], o.bb[1]), Math.min(ub[2], o.bb[2]), Math.min(ub[3], o.bb[3])], o.bb, RES_L);
      if (r[2] - r[0] < 900 || r[3] - r[1] < 900) return { note: p.id + ": the area is outside this scene" };
      var w = Math.round((r[2] - r[0]) / RES_L), h = Math.round((r[3] - r[1]) / RES_L);
      return Promise.all(os.map(function (b) { return b.t.readRasters({ bbox: r, width: w, height: h, interleave: true, signal: sig }); })).then(function (A) {
        if (run !== S.run) return null;
        A = A.map(function (a) { return a instanceof Uint16Array ? a : Uint16Array.from(a); });
        var I = {}; B.forEach(function (b, k) { I[b] = A[k]; });
        var rgb = [I.red.slice(), I.green.slice(), I.blue.slice()];
        S.busy = "Searching " + p.id + " for moving objects…"; draw();
        var msg = { kind: "landsat", w: w, h: h }; B.forEach(function (b) { msg[b] = I[b]; });
        return detect(msg).then(function (res) { return { it: { id: p.id, t: p.t }, r: r, w: w, h: h, z: z, so: so, res: res, rgb: rgb, sensor: "landsat" }; });
      });
    });
  }
  function runL(i) {
    var p = LS.passes && LS.passes[i], A = LS.area; if (!p || !A || !L() || !io()) return;
    var bb = A.bb, k = sizeKm(bb);
    cReset(); S.run++; S.err = ""; S.notes = []; S.found = []; S.pass = { t: p.t, items: [p], sat: p.sat }; S.area = bb; S.src = A.src; S.done = false; S.sensor = "landsat"; S.proof = null; layers();
    if (k[0] > MAX_KM_L + 0.5 || k[1] > MAX_KM_L + 0.5) {
      S.err = "The area is " + Math.round(k[0]) + " × " + Math.round(k[1]) + " km. The Landsat search reads every 30 m pixel of seven bands, so it works on up to " + MAX_KM_L + " × " + MAX_KM_L + " km: " + (A.src === "Map view" ? "zoom in" : "draw a smaller area") + " and try again.";
      draw(); return;
    }
    var runId = S.run, ac = typeof AbortController === "function" ? new AbortController() : null, sig = ac ? ac.signal : null; S.ac = ac;
    S.busy = "Checking the rule on a recorded aircraft first…"; draw();
    lsProof().then(function (pr) {
      if (runId !== S.run) return;
      S.proof = pr;
      if (!pr.ok) { S.busy = ""; S.err = "The Landsat plane rule did not fire on its recorded test aircraft" + (pr.why ? " (" + pr.why + ")" : "") + ", so a search now could not be trusted. Nothing was searched."; draw(); return; }
      S.busy = "Reading seven Landsat bands…"; draw();
      return lsToken().then(function (tok) { return lsTile(p, bb, runId, sig, tok); }).then(function (t) {
        if (!t || runId !== S.run) return;
        if (t.note) { S.notes.push(t.note); return; }
        if (t.res.tooBusy) { S.notes.push(p.id + ": too much cloud or glare in the area to search"); return; }
        S.found = place(t);
      }).catch(function (e) { if (runId === S.run) S.notes.push(p.id + ": " + (e && e.message || e)); }).then(function () {
        if (runId !== S.run) return;
        S.busy = ""; S.done = true;
        if (!S.found.length && S.notes.length) S.err = "Could not search this pass: " + S.notes.join("; ");
        layers(); draw();
      });
    });
  }
  function clear() { cReset(); S.run++; if (S.ac) try { S.ac.abort(); } catch (e) {} S.found = []; S.busy = ""; S.err = ""; S.done = false; layers(); draw(); }

  /* ---------- map ---------- */
  function whyTxt(p) {
    var ro = p.ro, d = p.dir || {};
    if (ro.why === "strip") return (d.how === "grid" ? "detector strip " + d.det + " took it (the tile's own strip map), and " + (d.det % 2 ? "odd strips take blue first." : "even strips take red first.")
      : "cloud tops on its line shift the way an " + (d.parity > 0 ? "odd strip (blue first)" : "even strip (red first)") + " shifts them.") +
      (ro.clash ? " Note: its " + (ro.clash === "contrail" ? "contrail" : "speed") + " points the other way; check the picture." : "") + " Rules " + esc(L().DIR_RULES) + ".";
    return ro.why === "contrail" ? "its contrail is behind it." : "the other way would be faster or slower than an aircraft flies.";
  }
  function shortWhy(p) { var w = p.ro.why, d = p.dir || {}; return w === "strip" ? (d.how === "grid" ? "strip " + d.det : "cloud parallax") : w; }
  function readingLine(r, ro) { return "heading " + deg3(r.hdg) + ", " + spd(r.lo, r.hi); }
  function popup(p) {
    var ro = p.ro, R = ro.readings, pk = ro.pick, f = p.f, X = io(), ls = p.sensor === "landsat", LL = L().landsat;
    var h = '<div style="max-width:min(300px,100%);font-size:12.5px;line-height:1.4;overflow-wrap:anywhere"><b>Possible aircraft in flight</b> <span style="font-size:10.5px;border:1px solid var(--line);border-radius:3px;padding:0 4px">' + (ls ? "Landsat" : "Sentinel-2") + ' · not AI</span><br>' +
      '<span style="color:var(--muted)">' + esc(X ? X.dual(p.t) : new Date(p.t).toISOString()) + " · " + esc(p.tile) + "</span>";
    var across = ls ? CROP_L * RES_L : CROP * RES;
    if (p.pic) h += '<div style="margin:6px 0"><img src="' + p.pic + '" width="132" height="132" style="image-rendering:pixelated;border-radius:4px;display:block" alt="The object in the blue, green and red bands, ' + across + ' m across"></div>' +
      '<div style="font-size:11.5px;color:var(--muted)">' + across + " m across. The same object in " + (ls ? "blue, then red, then green" : "blue, then green, then red") + ': it moved between the bands.</div>';
    h += "<p style=\"margin:6px 0\">";
    if (pk >= 0) h += "<b>" + esc(readingLine(R[pk], ro)) + "</b><br><span style=\"color:var(--muted)\">Which way: " + whyTxt(p) + "</span>";
    else h += "<b>Line of travel " + deg3(R[0].hdg) + " or " + deg3(R[1].hdg) + "</b><br>" + esc(readingLine(R[0], ro)) + ", or<br>" + esc(readingLine(R[1], ro)) +
      '<br><span style="color:var(--muted)">Which way along the line is not certain: the camera takes the colors in reverse order on every other detector strip' + (ls ? "" : ", " + (p.dir && p.dir.cand && p.dir.cand.length > 1 ? "this spot is where strips " + esc(p.dir.cand.join(" and ")) + " overlap and no cloud on its line settles which one took it" : p.dir && p.dir.noGrid ? "the strip map for this tile could not be read" : "the strip could not be told here")) + ", and no contrail shows.</span>";
    if (f.bands === 3) h += '</p><p style="margin:6px 0;font-size:11.5px"><b>Seen in 3 of 4 pictures</b> (blue, green and red; grey mode). The near-infrared picture showed nothing here, as with grey military aircraft over land. Three images prove less than four: look at the picture.';
    h += "</p><p style=\"margin:6px 0;color:var(--muted);font-size:11.5px\">Speed is a range because height is unknown: a high object seems to move against the satellite's track by about " + (ls ? "10.6" : "9.5") + " m/s per km of height, so 0 to 12 km is allowed. " +
      (ls ? "Seen 7 times in " + LL.DT + " s (blue, coastal, near-infrared, red, green, SWIR 2, SWIR 1)" : f.bands === 3 ? "Seen 3 times in 1.005 s (blue, green, red)" : "Seen 4 times in 1.005 s (blue, near-infrared, green, red)") + " on a straight line, spacing within " + esc(f.rms) + " px of the camera's timing. Rules " + esc(ls ? LL.RULES : p.rules || (f.bands === 3 ? L().RULES_GREY : L().RULES)) + ".</p>" +
      (!ls && W.OSAP_PLANEREF && W.OSAP_PLANEREF.lookLine ? W.OSAP_PLANEREF.lookLine(p) : "") +
      '<p style="margin:6px 0;font-size:11.5px"><b>Not identified</b> and not checked against flight tracking. Birds, balloons and fast vehicles can pass the test. ' + (+p.lat).toFixed(4) + ", " + (+p.lon).toFixed(4) + "</p></div>";
    return h;
  }
  function layers() {
    if (S.grp) { map.removeLayer(S.grp); S.grp = null; }
    if (!S.found.length) return;
    var g = S.grp = Lf.layerGroup().addTo(map), att = S.sensor === "landsat" ? "Landsat data courtesy of the U.S. Geological Survey" : "Contains modified Copernicus Sentinel data " + new Date(S.pass.t).getUTCFullYear();
    S.found.forEach(function (p, i) {
      var R = p.ro.readings, pk = p.ro.pick, h = pk >= 0 ? R[pk].hdg : R[0].hdg, k = 1.2 / 111.32, c = Math.cos(p.lat * Math.PI / 180);
      var dx = Math.sin(h * Math.PI / 180) * k / Math.max(0.2, c), dy = Math.cos(h * Math.PI / 180) * k;
      Lf.polyline(pk >= 0 ? [[p.lat, p.lon], [p.lat + dy, p.lon + dx]] : [[p.lat - dy, p.lon - dx], [p.lat + dy, p.lon + dx]], { pane: "satplpane", color: "#e65100", weight: 3, opacity: 0.9, dashArray: pk >= 0 ? null : "4 4", interactive: false, attribution: att }).addTo(g);
      var m = Lf.circleMarker([p.lat, p.lon], { pane: "satplpane", radius: 8, color: "#fff", weight: 2, fillColor: "#e65100", fillOpacity: 1, className: "satpl-dot" });
      m.bindPopup(function () { return popup(p); }, { maxWidth: 320 }); m.bindTooltip("Possible aircraft " + (i + 1)); m.addTo(g); p.m = m;
    });
  }
  function show(i) {
    var p = S.found[i]; if (!p) return;
    map.setView([p.lat, p.lon], Math.max(map.getZoom(), 13));
    /* on a phone a full-screen window hides the map and the report sheet, so Show looked like it did nothing (29 Nov): the
       window drops to its Map stop, as Show does in the drop zone and survey windows */
    var el = document.getElementById("satba"), SP = window.OSAP_SPLIT;
    if (el && SP && SP.on() && window.innerWidth <= 700 && SP.stop) try { SP.stop(el, "min"); } catch (x) {}
    if (p.m) setTimeout(function () { p.m.openPopup(); }, 250);
  }

  /* ---------- in the Satellite window ---------- */
  /* ---------- Check this pass ---------- */
  function cReset() { C.run++; clearTimeout(C.timer); C.busy = ""; C.err = ""; C.rows = null; C.note = ""; C.proof = null; C.at = ""; C.need = false; C.job = null; }
  function getJ(u) { return fetch(u, { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); }
  var REQ_API = "/api/osap-satpass", REQ_LS = "osap-satpass-req";
  function pollMs() { return W.OSAP_SATPASS_POLL || 30e3; }   // tests set a shorter wait
  function reqMemo(k, v) { try { var m = JSON.parse(localStorage.getItem(REQ_LS) || "{}"); if (v === undefined) return m[k] || null; if (v) m[k] = v; else delete m[k]; localStorage.setItem(REQ_LS, JSON.stringify(m)); } catch (e) { return null; } }
  function passKey() { return S.pass && S.pass.items && S.pass.items[0] ? S.sensor + ":" + S.pass.items[0].id : ""; }
  function authed(method, body, q) {
    var t = W.OSAP_TIER, tok = t && t.token ? t.token() : Promise.resolve(null);
    return Promise.resolve(tok).then(function (a) {
      if (!a) throw new Error("Sign in first.");
      var h = { authorization: "Bearer " + a }; if (body) h["content-type"] = "application/json";
      return fetch(REQ_API + (q || ""), { method: method, headers: h, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || "The server answered " + r.status + "."); e.status = r.status; throw e; } return j; }); });
  }
  function checkPass(quiet) {
    if (!S.done || !S.found.length || !S.area) return;
    var job = C.job; cReset(); C.job = job; var run = C.run, bb = S.area;
    var keys = Object.keys(CHK_AREAS).filter(function (k) { var a = CHK_AREAS[k]; return bb[0] < a[2] && bb[2] > a[0] && bb[1] < a[3] && bb[3] > a[1]; });
    if (!quiet) { C.busy = "Reading the broadcasts saved around this pass…"; draw(); }
    Promise.all([getJ(CHK + "satpass-proof.json"), getJ(CHK + "satpass-req.json")].concat(keys.map(function (k) { return getJ(CHK + "satpass-" + k + ".json"); }))).then(function (got) {
      if (run !== C.run) return;
      C.busy = ""; var pf = got[0], files = got.slice(1).filter(Boolean), M = L().match;
      if (!pf || !pf.ok || pf.rules !== M.RULES) { C.err = "The matcher did not pass its recorded test case" + (pf && pf.at ? " (last run " + pf.at.slice(0, 16).replace("T", " ") + "Z)" : "") + ", so no matches are shown."; draw(); return; }
      C.proof = pf;
      var tiles = {}; S.found.forEach(function (f) { tiles[f.tile] = 1; });
      var rec = null, file = null;
      // a finished on-demand result first (newest first in its file), then the nightly watch areas
      files.forEach(function (F) { (F.passes || []).forEach(function (p) { if ((!rec || (rec.state !== "done" && p.state === "done")) && (p.items || []).some(function (i) { return tiles[i.id]; })) { rec = p; file = F; } }); });
      var mine = reqMemo(passKey());
      if (rec && mine && rec.rid === mine.rid && rec.state === "done") { reqMemo(passKey(), null); C.job = null; }
      if (!rec || rec.state !== "done" || !Array.isArray(rec.ac)) {
        C.need = true;
        if (rec && rec.why) C.err = "Broadcasts for this pass are not in" + (rec.state === "failed" ? "" : " yet") + ": " + rec.why + ". No match is not the same as no aircraft.";
        if (mine && (!C.job || C.job.rid !== mine.rid)) { C.job = { rid: mine.rid, state: "QUEUED" }; poll(run); }
        draw(); return;
      }
      C.need = false; C.job = null; clearTimeout(C.timer);
      C.at = file.at || ""; C.credit = file.credit || "Aircraft positions: adsb.lol (Open Database License)";
      C.rows = S.found.map(function (f) {
        var it = (rec.items || []).filter(function (i) { return i.id === f.tile; })[0]; if (!it) return { grade: "unknown" };
        var r1 = (f.ro.readings || []).filter(function (r) { return r.s === 1; })[0]; if (!r1 || !isFinite(f.ro.app)) return { grade: "unknown" };
        var b = it.bb || rec.bb || S.area, ps = { sensor: rec.sensor, t: it.t, clat: (b[1] + b[3]) / 2, clon: (b[0] + b[2]) / 2 };
        return M.pass([{ lat: f.lat, lon: f.lon, app: f.ro.app, hdg: r1.hdg }], ps, rec.ac)[0];
      });
      draw();
    });
  }
  // On demand: a server job cuts that day's history around this pass (10-15 minutes); the receipt is kept on this device so the
  // job is picked up again after the window or the app was closed.
  function pull() {
    if (!S.pass || !S.area) return;
    var k = passKey(), its = (S.pass.items || []).slice(0, 20).map(function (i) { var o = { id: String(i.id), t: i.t }; if (i.bb) o.bb = i.bb; return o; });
    C.err = ""; C.job = { rid: "", state: "STARTING" }; draw();
    var run = C.run;
    authed("POST", { sensor: S.sensor, items: its, bb: S.area }).then(function (j) {
      reqMemo(k, { rid: j.rid, at: Date.now() }); C.job = { rid: j.rid, state: j.state || "QUEUED" }; if (run === C.run) { draw(); poll(run); }
    }).catch(function (e) { C.job = null; C.err = e.message; draw(); });
  }
  function poll(run) {
    clearTimeout(C.timer);
    C.timer = setTimeout(function () {
      if (run !== C.run || !C.job || !C.job.rid) return;
      authed("GET", null, "?rid=" + C.job.rid).then(function (j) {
        if (run !== C.run) return;
        C.job.state = j.state; C.job.created_at = j.created_at;
        if (j.state === "COMPLETE" || j.state === "FAILED") { C.job.checks = (C.job.checks || 0) + 1; if (C.job.checks <= 8) { checkPass(true); poll(C.run); } else draw(); return; }
        if (j.state === "CANCELLED") { reqMemo(passKey(), null); draw(); return; }
        draw(); poll(run);
      }).catch(function (e) { if (run === C.run) { C.err = e.message; draw(); if (e.status !== 503) poll(run); } });
    }, C.job && C.job.state === "COMPLETE" ? 2 * pollMs() : pollMs());
  }
  function chkHtml() {
    if (!S.done || !S.found.length) return "";
    var h = '<div class="row"><button type="button" data-satpl="check" title="Pair each find with a broadcasting aircraft (ADS-B) at the moment of the pass">Check this pass against broadcasts</button></div>';
    if (C.busy) h += '<p class="mut" role="status">' + esc(C.busy) + "</p>";
    if (C.err) h += '<p class="mut" role="status" style="font-size:12px">' + esc(C.err) + "</p>";
    if (C.job) h += '<p class="mut" role="status" style="font-size:12px">Job ' + esc(C.job.rid || "…") + ": " + esc({ STARTING: "starting", QUEUED: "queued", RUNNING: "downloading and reading that day from adsb.lol", COMPLETE: "done, waiting for the result to show (up to 5 minutes)", FAILED: "failed", CANCELLED: "cancelled" }[C.job.state] || C.job.state) +
      (C.job.created_at ? ", started " + esc(C.job.created_at.slice(11, 16)) + "Z" : "") + ". It keeps running if you close the app.</p>";
    if (C.need && (!C.job || C.job.state === "FAILED" || C.job.state === "CANCELLED")) h += '<p class="mut" style="font-size:12px;margin:2px 0">This pass has no saved broadcasts. OSAP can pull them from adsb.lol for any day it has published (from 2023), which takes 10 to 15 minutes.</p><div class="row"><button type="button" data-satpl="pull">Pull broadcasts for this pass</button></div>';
    if (!C.rows) return h;
    var n = function (g) { return C.rows.filter(function (r) { return r.grade === g; }).length; };
    h += '<p style="margin:4px 0" role="status"><b>' + n("matched") + " matched</b> to a broadcasting aircraft, " + n("possible") + " possibly, <b>" + n("none") + " with no broadcast that fits</b>.</p>";
    h += '<div class="lst"><table><thead><tr><th>#</th><th>Broadcast that fits</th></tr></thead><tbody>' + C.rows.map(function (r, i) {
      var who = r.grade === "matched" || r.grade === "possible" ? (r.grade === "possible" ? "Possibly " : "") + esc(r.call || r.id) + (r.type ? " " + esc(r.type) : "") + '<br><span class="mut">' + esc(Math.round(r.ft / 100) * 100 + " ft, " + r.km + " km off, motion within " + r.verr + " m/s" + (r.dt ? ", last report " + r.dt + " s away" : "")) + "</span>"
        : r.grade === "none" ? "<b>No broadcast fits</b>" : '<span class="mut">Not in this pass\'s history</span>';
      return "<tr><td>" + (i + 1) + "</td><td>" + who + "</td></tr>";
    }).join("") + "</tbody></table></div>";
    h += '<p class="mut" style="font-size:11.5px;margin:4px 0">No broadcast fits does not mean the transponder was switched off: gaps in receiver coverage look the same, and many military aircraft never broadcast. A grey or small military aircraft is mostly not found in the picture at all. Rules ' + esc(L().match.RULES) +
      ", proved on its recorded test pass " + esc((C.proof.at || "").slice(0, 16).replace("T", " ")) + "Z. " + esc(C.credit) + (C.at ? ", saved " + esc(C.at.slice(0, 16).replace("T", " ")) + "Z" : "") + ".</p>";
    return h;
  }

  function html() {
    var h = "";
    if (S.err) h += '<p class="err" role="alert">' + esc(S.err) + "</p>";
    if (S.busy) h += '<p class="mut" role="status">' + esc(S.busy) + " This can take up to a minute for a large area.</p>";
    h += '<label style="display:flex;align-items:flex-start;gap:6px;font-size:12px;margin:4px 0"><input type="checkbox" data-satpl-tuned style="display:inline-block;width:auto;min-width:0;margin:2px 0 0;flex:none"' + (S.tuned ? " checked" : "") + '><span><b>Calibrated rules</b> <span class="mut">tuned on passes checked against broadcasting aircraft: finds more aircraft and far fewer false finds; includes grey aircraft</span></span></label>';
    if (!S.tuned) h += '<label style="display:flex;align-items:flex-start;gap:6px;font-size:12px;margin:4px 0"><input type="checkbox" data-satpl-grey style="display:inline-block;width:auto;min-width:0;margin:2px 0 0;flex:none"' + (S.grey ? " checked" : "") + '><span><b>Grey aircraft too</b> <span class="mut">also accepts a find seen in blue, green and red only: catches grey military jets over land, adds a few false finds</span></span></label>';
    if (W.OSAP_PLANEREF && W.OSAP_PLANEREF.ready()) h += '<p style="font-size:12px;margin:2px 0"><button type="button" class="btn" data-satpl-ref>Reference database (' + W.OSAP_PLANEREF.count() + ' matched finds)</button></p>';
    if (!S.busy && !S.done && !S.err) h += '<p class="mut" style="font-size:12px;margin:2px 0">Sentinel-2 takes its blue, near-infrared, green and red pictures up to a second apart, so an aircraft in flight shows up as a small rainbow. This finds those in the After pass, up to ' + MAX_KM + " × " + MAX_KM + " km.</p>";
    if (S.done) {
      var X = io();
      h += '<p style="margin:4px 0" role="status"><b>' + S.found.length + (S.found.length === 1 ? " possible aircraft" : " possible aircraft") + "</b> in the " + esc(X ? X.dual(S.pass.t) : "") + (S.sensor === "landsat" ? " " + esc(S.pass.sat || "Landsat") : "") + " pass " + (S.found.length ? "(orange dots on the map)." : "over this area.") + "</p>";
      if (S.sensor === "landsat" && S.proof && S.proof.ok) h += '<p class="mut" style="font-size:11.5px;margin:2px 0">Rule proved able to fire just before this search, on a recorded aircraft (' + esc(S.proof.name) + ").</p>";
      if (S.found.length) h += '<div class="lst"><table><thead><tr><th>#</th><th>Line or heading</th><th>Speed <span class="mut" style="font-weight:400">(height 0–12 km)</span></th><th></th></tr></thead><tbody>' + S.found.map(function (p, i) {
        var R = p.ro.readings, pk = p.ro.pick;
        return "<tr><td>" + (i + 1) + (p.f.bands === 3 ? '<br><span class="mut" title="Seen in 3 of 4 pictures (grey mode)">3b</span>' : "") + "</td><td>" + (pk >= 0 ? deg3(R[pk].hdg) + ' <span class="mut">(' + esc(shortWhy(p)) + ")</span>" : deg3(R[0].hdg) + ' <span class="mut">or</span> ' + deg3(R[1].hdg)) + "</td><td>" + (function (lo, hi) { return esc(kt(lo, hi)) + '<br><span class="mut">' + esc(kmh(lo, hi)) + "</span>"; })(pk >= 0 ? R[pk].lo : Math.min(R[0].lo, R[1].lo), pk >= 0 ? R[pk].hi : Math.max(R[0].hi, R[1].hi)) + '</td><td><button type="button" data-satpl="' + i + '">Show</button></td></tr>';
      }).join("") + "</tbody></table></div>";
      h += '<p class="mut" style="font-size:11.5px;margin:4px 0">Each is a detection in the picture, not an identification, and is not checked against flight tracking. Missed: aircraft over bright cloud, small or slow aircraft, planes on the ground' + (S.sensor === "landsat" ? "; at 30 m Landsat sees airliners over water well and over land or desert poorly, and a grey or small military aircraft can be missed, so no find never means no aircraft. Rules " + esc(L().landsat.RULES) + "." : ", and many grey military aircraft: " + (S.searchedTuned ? CAL_TXT : "on two clear Gulf of Mexico passes (20 Oct 2026, checked against ADS-B) it found every white aircraft from business-jet size up and 1 of 18 fighter- or trainer-sized; of 9 grey military sightings it found " + (S.searchedGrey ? "5 with grey mode (a C-17 and C-130Js; grey fighters over the sea none)" : "none without grey mode")) + ", so no find here never means no military aircraft. Rules " + esc(rulesTxt(S.searchedGrey, S.searchedTuned)) + ", direction " + esc(L().DIR_RULES) + ".") +
        (S.notes.length ? " Not searched: " + esc(S.notes.join("; ")) + "." : "") + "</p>";
      h += chkHtml();
      if (S.found.length) h += '<div class="row"><button type="button" data-satpl="clear">Clear planes from the map</button></div>';
    }
    h += lsHtml();
    return h;
  }
  function lsHtml() {
    var h = '<div style="border-top:1px solid var(--line,#ddd);margin-top:8px;padding-top:6px"><div class="row"><b>Landsat 8 and 9</b>' +
      '<button type="button" data-satpl="lslist" title="Landsat\'s camera also takes its color bands a split second apart: list its passes over this area from the last ' + LS_DAYS + ' days">List Landsat passes over the area</button></div>' +
      '<p class="mut" style="font-size:12px;margin:2px 0">30 m pixels, seven bands 0.81 s apart, up to ' + MAX_KM_L + " × " + MAX_KM_L + " km. Its pictures reach the archive about 8 days after the pass, so this looks back rather than watching.</p>";
    if (LS.err) h += '<p class="err" role="alert">' + esc(LS.err) + "</p>";
    if (LS.busy) h += '<p class="mut" role="status">' + esc(LS.busy) + "</p>";
    if (LS.passes) {
      var X = io();
      if (!LS.passes.length) h += '<p class="mut">No Landsat 8 or 9 passes under ' + LS_MAXC + "% cloud over this area in the last " + LS_DAYS + " days.</p>";
      else h += '<div class="lst"><table><thead><tr><th>Pass (Zulu / local)</th><th>Cloud</th><th></th></tr></thead><tbody>' + LS.passes.map(function (p, i) {
        return "<tr><td>" + esc(X ? X.dual(p.t) : new Date(p.t).toISOString()) + ' <span class="mut">' + esc(p.sat) + '</span></td><td>' + esc(p.cloud == null ? "?" : Math.round(p.cloud) + "%") + '</td><td><button type="button" data-satpl="ls' + i + '">Search</button></td></tr>';
      }).join("") + "</tbody></table></div>";
    }
    return h + "</div>";
  }
  function draw() { if (host && host.isConnected) host.innerHTML = html(); else { var X = io(); if (X) X.redraw(); } }
  function into(el) {
    host = el; if (!el) return; el.innerHTML = html();
    if (!el.__satpl) { el.__satpl = 1; }
  }
  D.addEventListener("change", function (e) {
    var t = e.target; if (!t || !t.hasAttribute) return;
    if (t.hasAttribute("data-satpl-tuned")) { S.tuned = !!t.checked; try { localStorage.setItem("osap-satpl-tuned", S.tuned ? "1" : "0"); } catch (x) {} draw(); return; }
    if (!t.hasAttribute("data-satpl-grey")) return;
    S.grey = !!t.checked; try { localStorage.setItem("osap-satpl-grey", S.grey ? "1" : "0"); } catch (x) {}
  });
  D.addEventListener("click", function (e) {
    if (e.target && e.target.closest && e.target.closest("[data-satpl-ref]") && W.OSAP_PLANEREF) { W.OSAP_PLANEREF.open(); return; }
    var t = e.target.closest && e.target.closest("[data-satpl]"); if (!t) return;
    var v = t.getAttribute("data-satpl"); if (v === "check") checkPass(); else if (v === "pull") pull(); else if (v === "clear") clear(); else if (v === "lslist") lsList(); else if (/^ls\d+$/.test(v)) runL(+v.slice(2)); else show(+v);
  });
  W.OSAP_SATPLANES = { run: run, into: into, clear: clear, landsatList: lsList, landsatRun: runL, check: checkPass, checkState: function () { return { busy: C.busy, err: C.err, rows: C.rows, proof: C.proof, need: C.need, job: C.job ? { rid: C.job.rid, state: C.job.state } : null }; }, landsatState: function () { return { busy: LS.busy, err: LS.err, passes: LS.passes ? LS.passes.map(function (p) { return { id: p.id, t: p.t, sat: p.sat, cloud: p.cloud }; }) : null }; },
    state: function () { return { sensor: S.sensor, proof: S.proof, busy: S.busy, err: S.err, done: S.done, onMap: S.grp ? S.grp.getLayers().filter(function (l) { return l instanceof Lf.CircleMarker; }).length : 0, notes: S.notes.slice(), grey: S.grey, tuned: S.tuned, found: S.found.map(function (p) { return { sensor: p.sensor, bands: p.f.bands || 4, rules: p.rules, measured: !!p.f.m, lat: p.lat, lon: p.lon, line: p.ro.line, pick: p.ro.pick, why: p.ro.why, dir: p.dir, clash: p.ro.clash, readings: p.ro.readings, rms: p.f.rms, tile: p.tile, pic: !!p.pic }; }) }; } };
})();
