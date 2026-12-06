/* AXIOM OSAP · Where would a radar sit? (Shane 2026-12-06: "narrow down the locations statistically", "how would I visualize the
   best placement of a radar node"). OWNER-ONLY and named grants (tools/locked.mjs, entry "radarcov"); served by the edge function
   osap-locked.js to the owner and the radar and GEOINT groups, 404 to everyone else.
   Two tools, one terrain model:
   - Narrow the search: a possible radar emitter's position (assets/osap-rfi.js) is only good to an ellipse (placed) or a few tens
     of km (not placed). Inside it, the ground that radar builders pick (summits, open views, ground above its surroundings) is
     far likelier than a valley floor. The emitter's own position error (a normal distribution from its 95 % ellipse, or its r)
     is multiplied by the terrain model and normalised, giving a probability for every cell. The map shades the smallest area
     that holds 50 % and 90 % of it and numbers the five likeliest spots. Button "Narrow the search (terrain)" in the pop-up.
   - Best radar spots round here: long-press ring > Terrain. The same terrain model ranks the ground within 15 km of the point,
     then the five best spots each get a coverage sweep (the radar coverage engine, assets/osap-radarcov.js and
     OSAP_TERRAIN_ANALYSIS.viewshed) and are ranked by the ground they see.
   The terrain model (site-prior-v1): a logistic model of seven terrain measures, learned from 400 weather radar sites in the WMO
   Radar Database (CC BY-SA 4.0) against random ground within 15 km of each, on elevation tiles from Terrain Tiles on AWS
   (tools/radar_site_prior.py rebuilds it). Held-out test (200 radars learned, 200 not seen): with a position error of 3 to 8 km,
   the area searched before reaching the radar, cells taken likeliest first, was median 0.33 to 0.41 of the area the ellipse alone
   needs, smaller for 83 to 86 % of radars; the 90 % area still held the radar 92 to 93 % of the time.
   Honest limits, said in the legend: learned from fixed weather radar sites, not military or mobile ones (no public list of
   those positions exists); terrain only (no roads, power, buildings, land use); the elevation model is partly a surface
   (forest, big buildings); a likely spot is ground worth checking first, never a finding. Nothing is sent anywhere: the
   elevation tiles are downloaded and the sums run on this device.
   window.OSAP_RADARSITE = { narrow(site), best(lat, lon), clear, state, M (pure sums, also module.exports for the tests) } */
(function (root) {
  "use strict";
  var MODEL = { v: "site-prior-v1", f: ["tpi1.5km", "tpi5km", "openness", "elev_rel", "peak500m", "peak2km", "tpi500m"],
    w: [0.1319, 0.2455, 0.4692, 0.254, 0.3832, 1.0445, 0.054], b: -2.4744,
    dist: [150, 300, 450, 750, 1200, 1800, 2700, 4000, 6000, 9000, 12000], n: 400 };
  var K95 = 2.4477; /* a 95 % ellipse's semi-axis in standard deviations (chi-square, 2 degrees of freedom) */
  var RE43 = 6371000 * 4 / 3;

  /* ---------- the pure sums (node tests: tests/radarsite.test.mjs, checked against the training code's own numbers) ---------- */
  function bround(x) { var r = Math.round(x); return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r; } /* half to even */
  /* mean over a (2r+1)^2 window clipped at the grid's edge, cells without a value left out */
  function boxMean(E, n, r) {
    var S = new Float64Array((n + 1) * (n + 1)), C = new Float64Array((n + 1) * (n + 1)), out = new Float64Array(n * n);
    for (var j = 0; j < n; j++) for (var i = 0; i < n; i++) {
      var v = E[j * n + i], ok = v === v, a = (j + 1) * (n + 1) + i + 1;
      S[a] = (ok ? v : 0) + S[a - 1] + S[a - n - 1] - S[a - n - 2];
      C[a] = (ok ? 1 : 0) + C[a - 1] + C[a - n - 1] - C[a - n - 2];
    }
    for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
      var y0 = Math.max(0, j - r), y1 = Math.min(n, j + r + 1), x0 = Math.max(0, i - r), x1 = Math.min(n, i + r + 1);
      var s = S[y1 * (n + 1) + x1] - S[y0 * (n + 1) + x1] - S[y1 * (n + 1) + x0] + S[y0 * (n + 1) + x0];
      var c = C[y1 * (n + 1) + x1] - C[y0 * (n + 1) + x1] - C[y1 * (n + 1) + x0] + C[y0 * (n + 1) + x0];
      out[j * n + i] = s / Math.max(c, 1);
    }
    return out;
  }
  /* highest value within r cells (square window, the grid's edge repeated) */
  function winMax(Ef, n, r) {
    var t = new Float64Array(n * n), out = new Float64Array(n * n), i, j, k, m;
    for (j = 0; j < n; j++) for (i = 0; i < n; i++) { m = -Infinity; for (k = -r; k <= r; k++) m = Math.max(m, Ef[j * n + Math.min(n - 1, Math.max(0, i + k))]); t[j * n + i] = m; }
    for (j = 0; j < n; j++) for (i = 0; i < n; i++) { m = -Infinity; for (k = -r; k <= r; k++) m = Math.max(m, t[Math.min(n - 1, Math.max(0, j + k)) * n + i]); out[j * n + i] = m; }
    return out;
  }
  /* the seven terrain measures for every cell of an n x n grid of cell metres (E: metres above sea level, NaN = no value) */
  function features(E, n, cell) {
    var N2 = n * n, Ef = new Float64Array(N2), sum = 0, cnt = 0, p, i, j;
    for (p = 0; p < N2; p++) { var v = E[p]; Ef[p] = v === v ? v : 0; if (v === v) { sum += v; cnt++; } }
    var mean = cnt ? sum / cnt : 0, ss = 0;
    for (p = 0; p < N2; p++) if (E[p] === E[p]) ss += (E[p] - mean) * (E[p] - mean);
    var sd = Math.max(cnt ? Math.sqrt(ss / cnt) : 0, 25); /* at least 25 m, so a low mound on a plain is not taken for certainty */
    var r1 = Math.max(1, Math.floor(1500 / cell)), r5 = Math.max(2, Math.floor(5000 / cell)), r05 = Math.max(1, Math.floor(500 / cell)), r2 = Math.max(2, Math.floor(2000 / cell));
    var m1 = boxMean(E, n, r1), m5 = boxMean(E, n, r5), m05 = boxMean(E, n, r05), x05 = winMax(Ef, n, r05), x2 = winMax(Ef, n, r2);
    /* openness: in 16 directions the steepest angle up to the ground out to 12 km (Earth's curve, radio 4/3), averaged */
    var hz = new Float64Array(N2), half = Math.floor(n / 2);
    for (var a = 0; a < 16; a++) {
      var th = 2 * Math.PI * a / 16, best = new Float64Array(N2).fill(-Infinity);
      for (var q = 0; q < MODEL.dist.length; q++) {
        var k = MODEL.dist[q] / cell, dy = bround(k * Math.sin(th)), dx = bround(k * Math.cos(th));
        if (dy === 0 && dx === 0) continue;
        if (Math.max(Math.abs(dy), Math.abs(dx)) >= half) continue;
        var dist = cell * Math.hypot(dy, dx), drop = dist * dist / (2 * RE43);
        for (j = 0; j < n; j++) { var jj = j + dy; if (jj < 0 || jj >= n) continue;
          for (i = 0; i < n; i++) { var ii = i + dx; if (ii < 0 || ii >= n) continue;
            var g = (Ef[jj * n + ii] - Ef[j * n + i] - drop) / dist, b = j * n + i; if (g > best[b]) best[b] = g; } }
      }
      for (p = 0; p < N2; p++) hz[p] += Math.atan(best[p]);
    }
    var F = []; for (var f = 0; f < 7; f++) F.push(new Float32Array(N2));
    for (p = 0; p < N2; p++) {
      F[0][p] = (Ef[p] - m1[p]) / sd; F[1][p] = (Ef[p] - m5[p]) / sd; F[2][p] = -hz[p] / 16 * 10; F[3][p] = (Ef[p] - mean) / sd;
      F[4][p] = (Ef[p] - x05[p]) / sd; F[5][p] = (Ef[p] - x2[p]) / sd; F[6][p] = (Ef[p] - m05[p]) / sd;
    }
    return F;
  }
  /* log-odds of "a radar would sit here" for every cell */
  function logit(F) { var n2 = F[0].length, o = new Float32Array(n2).fill(MODEL.b); for (var f = 0; f < 7; f++) for (var p = 0; p < n2; p++) o[p] += MODEL.w[f] * F[f][p]; return o; }
  /* the position error: log of a normal distribution from a 95 % ellipse (a, b km semi-axes, az degrees from north of the long
     axis) centred at cell (cx, cy); i runs east, j south */
  function ellLog(n, cell, cx, cy, e) {
    var sa = Math.max(0.3, e.a) * 1000 / K95, sb = Math.max(0.3, e.b != null ? e.b : e.a) * 1000 / K95, az = (e.az || 0) * Math.PI / 180;
    var o = new Float32Array(n * n), s = Math.sin(az), c = Math.cos(az);
    for (var j = 0; j < n; j++) for (var i = 0; i < n; i++) {
      var dx = (i - cx) * cell, dy = -(j - cy) * cell, u = dx * s + dy * c, v = dx * c - dy * s;
      o[j * n + i] = -0.5 * (u * u / (sa * sa) + v * v / (sb * sb));
    }
    return o;
  }
  /* add log terms, exponentiate, normalise; cells without an elevation value get nothing */
  function normalise(E, terms) {
    var n2 = E.length, L = new Float64Array(n2), mx = -Infinity, p, t;
    for (p = 0; p < n2; p++) { var s = 0; for (t = 0; t < terms.length; t++) s += terms[t][p]; L[p] = s; if (E[p] === E[p] && s > mx) mx = s; }
    var P = new Float64Array(n2), tot = 0;
    for (p = 0; p < n2; p++) if (E[p] === E[p]) { P[p] = Math.exp(L[p] - mx); tot += P[p]; }
    if (tot > 0) for (p = 0; p < n2; p++) P[p] /= tot;
    return P;
  }
  /* the smallest set of cells holding each share of the probability: { level: [threshold, cells] } */
  function hpd(P, levels) {
    var o = Array.prototype.slice.call(P).sort(function (x, y) { return y - x; }), out = {}, cs = 0, k = 0;
    levels.slice().sort().forEach(function (lv) { while (k < o.length && cs < lv) cs += o[k++]; out[lv] = [o[Math.max(0, k - 1)], k]; });
    return out;
  }
  /* the k likeliest spots at least sep metres apart, each with the share of the probability within 1 km */
  function spots(P, n, cell, k, sep) {
    var idx = []; for (var p = 0; p < P.length; p++) if (P[p] > 0) idx.push(p);
    idx.sort(function (x, y) { return P[y] - P[x]; });
    var out = [], s2 = (sep / cell) * (sep / cell), r1 = Math.ceil(1000 / cell);
    for (var q = 0; q < idx.length && out.length < k; q++) {
      var i = idx[q] % n, j = Math.floor(idx[q] / n), far = true;
      for (var t = 0; t < out.length; t++) if ((out[t].i - i) * (out[t].i - i) + (out[t].j - j) * (out[t].j - j) < s2) { far = false; break; }
      if (!far) continue;
      var sh = 0; for (var y = Math.max(0, j - r1); y <= Math.min(n - 1, j + r1); y++) for (var x = Math.max(0, i - r1); x <= Math.min(n - 1, i + r1); x++) if ((x - i) * (x - i) + (y - j) * (y - j) <= r1 * r1) sh += P[y * n + x];
      out.push({ i: i, j: j, p: P[idx[q]], share: sh });
    }
    return out;
  }
  var M = { MODEL: MODEL, K95: K95, bround: bround, boxMean: boxMean, winMax: winMax, features: features, logit: logit, ellLog: ellLog, normalise: normalise, hpd: hpd, spots: spots };
  if (typeof module !== "undefined" && module.exports) { module.exports = M; return; }

  /* ---------- on the map ---------- */
  var W = root, D = document, map = W.__asapMap, L = W.L;
  if (!map || !L || /[?&](watchscan|wopen)=/.test(location.search)) return;
  var VERSION = "osap-radarsite/1";
  var ST = { run: 0, busy: false, err: "", res: null, kind: "" };
  var lay = L.layerGroup(), img = null, imgUrl = null;
  if (!map.getPane("rspane")) { map.createPane("rspane"); map.getPane("rspane").style.zIndex = 415; map.getPane("rspane").style.pointerEvents = "none"; }
  if (!map.getPane("rsmark")) { map.createPane("rsmark"); map.getPane("rsmark").style.zIndex = 640; }
  var st = D.createElement("style");
  st.textContent = ".rsspot{background:none;border:0}.rsspot span{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:#6a1b9a;color:#fff;font:700 12px/1 system-ui,sans-serif;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.5);transform:translate(-11px,-11px)}" +
    ".rspop{font-size:12.5px;line-height:1.45}.rspop b{font-size:13px}.rspop button{font:inherit;font-size:12px;min-height:30px;border:1px solid #6a1b9a;background:#fff;color:#6a1b9a;border-radius:5px;padding:2px 8px;cursor:pointer;margin-top:4px}" +
    ".rsleg p{margin:2px 0}.rsleg button{font:inherit;font-size:12px;min-height:28px;border:1px solid #888;background:#fff;color:inherit;border-radius:4px;padding:1px 8px;cursor:pointer}";
  D.head.appendChild(st);
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function grid(lat, lon) { try { var g = W.OSAP_GEO && W.OSAP_GEO.mgrs(lat, lon, 5); if (g) return g; } catch (e) {} return (+lat).toFixed(4) + ", " + (+lon).toFixed(4); }
  function km2(cells, cell) { var v = cells * cell * cell / 1e6; return v < 0.1 ? "under 0.1" : v >= 100 ? Math.round(v).toLocaleString("en-US") : v >= 10 ? v.toFixed(0) : v.toFixed(1); }
  function pc(x) { return x >= 0.995 ? "99" : x < 0.01 ? "under 1" : String(Math.round(x * 100)); }
  var C50 = [106, 27, 154, 150], C90 = [171, 71, 188, 70];

  function legend() {
    if (!W.OSAP_LEGEND) return;
    var r = ST.res, h = '<div class="rsleg"><h3>' + (ST.kind === "best" ? "Best radar spots (terrain model)" : "Where the radar likely sits (terrain model)") + "</h3>";
    if (ST.busy) h += "<p>Loading elevation tiles and working it out on this device. The map stays usable.</p>";
    else if (ST.err) h += '<p style="color:#b71c1c">' + esc(ST.err) + "</p>";
    else if (r && ST.kind === "narrow") {
      h += '<p class="mlkey"><span style="background:rgba(106,27,154,.85)"></span>Half the probability: ' + esc(km2(r.h50, r.cell)) + " km²</p>" +
        '<p class="mlkey"><span style="background:rgba(171,71,188,.5)"></span>90 %: ' + esc(km2(r.h90, r.cell)) + " km² (position error alone: " + esc(km2(r.g90, r.cell)) + " km²)</p>" +
        "<p>Numbered: the five likeliest spots, 1 first. Check them on the satellite and aerial pictures.</p>";
    } else if (r && ST.kind === "best") {
      h += "<p>Numbered by the ground a radar 10 m up would see (target 100 m up, within " + esc(r.km) + " km), 1 most. Spots picked by the terrain model within 15 km of the point.</p>";
    }
    if (r || ST.err) h += '<p style="font-size:11px">Learned from ' + MODEL.n + " fixed weather radar sites (WMO Radar Database), not military or mobile ones. Terrain only: no roads, power or buildings. A likely spot is ground worth checking first, not a finding.</p>" +
      '<p><button type="button" data-rsite="clear">Clear</button></p>';
    W.OSAP_LEGEND.set("radarsite", h + "</div>");
  }
  function clear() {
    ST.run++; ST.busy = false; ST.err = ""; ST.res = null;
    if (img) { lay.removeLayer(img); img = null; } if (imgUrl) { URL.revokeObjectURL(imgUrl); imgUrl = null; }
    lay.clearLayers(); if (map.hasLayer(lay)) map.removeLayer(lay);
    if (W.OSAP_LEGEND) W.OSAP_LEGEND.set("radarsite", "");
  }
  /* the elevation grid round a point: radius R metres at res metres a cell */
  function ground(lat, lon, R, res) {
    var T = W.OSAP_TERRAIN_ANALYSIS;
    /* the elevation sources load with the terrain tools the first time they are asked for a height */
    var ready = W.OSAP_TERRAIN_SRC && (W.OSAP_TERRAIN_PROVIDERS || []).length ? Promise.resolve() : T && T.elevationAt ? T.elevationAt(lat, lon).then(function () {}, function () {}) : Promise.resolve();
    return ready.then(function () { return gridAt(lat, lon, R, res); });
  }
  function gridAt(lat, lon, R, res) {
    var SRC = W.OSAP_TERRAIN_SRC;
    if (!SRC || !SRC.around) return Promise.reject(new Error("Terrain analysis is still loading. Try again in a moment."));
    var s = SRC.around(lat, lon, R, res);
    return SRC.grid(s).then(function (g) {
      if (g.coverage_pct < 50) throw new Error("There is too little elevation data here to work it out.");
      var a = SRC.toLL(s, -0.5, -0.5), b = SRC.toLL(s, s.n - 0.5, s.n - 0.5);
      return { spec: s, E: g.E, n: s.n, cell: res, bounds: [[b[0], a[1]], [a[0], b[1]]], toLL: function (i, j) { return SRC.toLL(s, i, j); } };
    });
  }
  function paint(r, P, t50, t90) {
    var n = r.n, cv = D.createElement("canvas"); cv.width = cv.height = n;
    var cx = cv.getContext("2d"), im = cx.createImageData(n, n), d = im.data;
    for (var p = 0; p < n * n; p++) { var c = P[p] >= t50 ? C50 : P[p] >= t90 ? C90 : null; if (!c) continue; var k = p * 4; d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = c[3]; }
    cx.putImageData(im, 0, 0);
    var run = ST.run;
    cv.toBlob(function (bl) {
      if (!bl || run !== ST.run) return;
      var u = URL.createObjectURL(bl);
      img = L.imageOverlay(u, L.latLngBounds(r.bounds[0], r.bounds[1]), { pane: "rspane", interactive: false }); lay.addLayer(img);
      if (imgUrl) URL.revokeObjectURL(imgUrl); imgUrl = u;
    });
  }
  function mark(r, list, popup) {
    list.forEach(function (s, k) {
      var ll = r.toLL(s.i, s.j), m = L.marker(ll, { pane: "rsmark", keyboard: true, title: "Likely spot " + (k + 1), icon: L.divIcon({ className: "rsspot", iconSize: [0, 0], html: "<span>" + (k + 1) + "</span>" }) });
      m.bindPopup('<div class="rspop" data-keep-pop>' + popup(s, k, ll) + "</div>", { maxWidth: 280 });
      lay.addLayer(m);
    });
  }
  function popRow(s, ll, r) {
    var z = r.E[s.j * r.n + s.i];
    return "<br>" + esc(grid(ll[0], ll[1])) + (z === z ? " · ground " + Math.round(z) + " m" : "") +
      '<br><button type="button" data-radarcov="' + esc([ll[0].toFixed(5), ll[1].toFixed(5), 1].join(",")) + '">Radar coverage from here</button>';
  }

  /* emitter: { la, lo, a, b, az } (placed: the 95 % ellipse in km) or { la, lo, r } (r km) */
  function narrow(e) {
    clear(); if (!map.hasLayer(lay)) lay.addTo(map);
    var a = e.a != null ? +e.a : +e.r || 30, b = e.a != null ? (e.b != null ? +e.b : a) : a, az = e.a != null ? +e.az || 0 : 0;
    var R = Math.min(60000, 3 * a * 1000 / K95 + 12000), res = Math.max(120, Math.ceil(2 * R / 360));
    var run = ++ST.run; ST.busy = true; ST.kind = "narrow"; legend();
    return ground(+e.la, +e.lo, R, res).then(function (r) {
      if (run !== ST.run) return null;
      var c = (r.n - 1) / 2, g = ellLog(r.n, r.cell, c, c, { a: a, b: b, az: az }), F = features(r.E, r.n, r.cell), lg = logit(F);
      var P = normalise(r.E, [g, lg]), G = normalise(r.E, [g]), h = hpd(P, [0.5, 0.9]), hg = hpd(G, [0.9]);
      r.h50 = h[0.5][1]; r.h90 = h[0.9][1]; r.g90 = hg[0.9][1];
      var list = spots(P, r.n, r.cell, 5, 1500);
      ST.busy = false; ST.res = r; r.spots = list.map(function (s) { var ll = r.toLL(s.i, s.j); return { lat: ll[0], lon: ll[1], share: s.share }; });
      paint(r, P, h[0.5][0], h[0.9][0]);
      mark(r, list, function (s, k, ll) { return "<b>Likely spot " + (k + 1) + "</b><br>" + pc(s.share) + " % of the probability within 1 km" + popRow(s, ll, r); });
      legend(); return r;
    }).catch(function (x) { if (run !== ST.run) return null; ST.busy = false; ST.err = (x && x.message) || String(x); legend(); return null; });
  }
  /* the best spots for a radar within 15 km of a point, ranked by the ground they see */
  function best(lat, lon) {
    clear(); if (!map.hasLayer(lay)) lay.addTo(map);
    var run = ++ST.run, KM = 50; ST.busy = true; ST.kind = "best"; legend();
    var T = W.OSAP_TERRAIN_ANALYSIS;
    return ground(lat, lon, 27000, 150).then(function (r) {
      if (run !== ST.run) return null;
      var c = (r.n - 1) / 2, rr = 15000 / r.cell, inside = new Float32Array(r.n * r.n);
      for (var j = 0; j < r.n; j++) for (var i = 0; i < r.n; i++) inside[j * r.n + i] = (i - c) * (i - c) + (j - c) * (j - c) <= rr * rr ? 0 : -1e9;
      var P = normalise(r.E, [inside, logit(features(r.E, r.n, r.cell))]), list = spots(P, r.n, r.cell, 5, 2000);
      r.km = KM; ST.res = r;
      var cand = list.map(function (s) { var ll = r.toLL(s.i, s.j); return { s: s, lat: ll[0], lon: ll[1], seen: null }; });
      if (!T || !T.viewshed) throw new Error("Terrain analysis is still loading. Try again in a moment.");
      var q = Promise.resolve();
      cand.forEach(function (x) {
        q = q.then(function () {
          if (run !== ST.run) return;
          return T.viewshed({ lat: x.lat, lon: x.lon, observer_height_m: 10, target_height_m: 0, radius_m: KM * 1000, res_m: 90, curvature: true, refraction_k: 0.25, wide: true }).then(function (v) {
            var seen = 0, cellA = (v.res_m || 90) * (v.res_m || 90);
            for (var p = 0; p < v.cls.length; p++) if (v.cls[p] !== 0 && v.minH[p] <= 100) seen++;
            x.seen = seen * cellA / 1e6;
          }, function () { x.seen = null; });
        });
      });
      return q.then(function () {
        if (run !== ST.run) return null;
        cand.sort(function (p1, p2) { return (p2.seen || -1) - (p1.seen || -1); });
        ST.busy = false; r.spots = cand.map(function (x) { return { lat: x.lat, lon: x.lon, seen: x.seen }; });
        mark(r, cand.map(function (x) { return x.s; }), function (s, k) {
          var x = cand[k], ll = [x.lat, x.lon];
          return "<b>Radar spot " + (k + 1) + "</b><br>" + (x.seen != null ? "Sees about " + Math.round(x.seen).toLocaleString("en-US") + " km² of ground, target 100 m up, within " + KM + " km (antenna 10 m up)" : "Coverage could not be worked out") + popRow(s, ll, r);
        });
        legend(); return r;
      });
    }).catch(function (x) { if (run !== ST.run) return null; ST.busy = false; ST.err = (x && x.message) || String(x); legend(); return null; });
  }

  W.OSAP_TERRAIN_TOOLS = W.OSAP_TERRAIN_TOOLS || [];
  W.OSAP_TERRAIN_TOOLS.push({ id: "radarsite", label: "Best radar spots round here", run: function (ll) { best(ll.lat, ll.lng); } });
  /* the emitter pop-up's button (assets/osap-rfi.js): data-radarsite="lat,lon,a,b,az" (placed) or "lat,lon,r" */
  D.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-radarsite],[data-rsite]"); if (!t) return;
    e.preventDefault();
    if (t.hasAttribute("data-rsite")) { clear(); return; }
    var v = String(t.getAttribute("data-radarsite")).split(",").map(Number);
    if (!(isFinite(v[0]) && isFinite(v[1]))) return;
    map.closePopup();
    narrow(v.length >= 5 ? { la: v[0], lo: v[1], a: v[2], b: v[3], az: v[4] } : { la: v[0], lo: v[1], r: v[2] });
  });
  W.OSAP_RADARSITE = { version: VERSION, narrow: narrow, best: best, clear: clear, M: M,
    state: function () { var r = ST.res; return { busy: ST.busy, err: ST.err, kind: ST.kind, img: !!img, result: r ? { n: r.n, cell: r.cell, h50: r.h50, h90: r.h90, g90: r.g90, spots: r.spots || [] } : null }; } };
})(typeof window !== "undefined" ? window : this);
