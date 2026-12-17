/* AXIOM OSAP · Planes in satellite pictures, pure detector (rules "s2planes-v1"). No page code here: assets/osap-satplanes.js
   reads the bands and draws the results; tests/satplanes.test.mjs runs this file under node.

   Why it works: Sentinel-2's camera does not take its colour bands at the same instant. Along each detector strip the four
   10 m bands are recorded in a fixed order, blue (B02) first, then near-infrared (B08) 0.264 s later, green (B03) at 0.527 s
   and red (B04) at 1.005 s (ESA's published inter-band delays; Heiselberg 2019 table 1, Binet et al. 2022 table 2). Anything
   that does not move lands on the same pixel in all four. An aircraft moves between them, so it shows up four times along a
   straight line, spaced in the same proportions as those delays (0 : 0.263 : 0.524 : 1). That spacing is the test: a bright
   roof, a ship's wake or a cloud edge does not repeat itself four times in those proportions.

   What can be read from it, and what cannot:
   - The line of travel (to a few degrees) and the "apparent" speed: the blue-to-red distance divided by 1.005 s.
   - Which way along the line is NOT certain from the bands alone. The band order is reversed on every other detector strip
     of the camera (Binet et al. 2022 sec. 3.4.1). Since 16 Dec 2026 (direction rules s2dir-v1, below) the page reads the strip
     from the tile's granule_metadata.xml, or from cloud-top parallax round the find where two strips overlap. Without either,
     two weaker cues: a contrail (the plane is at its head, the trail is behind it), or one of the two readings giving a speed
     no aircraft flies. Otherwise both headings are given.
   - Height is unknown, and height shifts the bands too (parallax): seen from a satellite moving at about 7.44 km/s at 786 km,
     something at height h appears to move against the satellite's ground track by 7.44 * h / 786 km/s, about 9.5 m/s per km
     of height (CESBIO, Gascoin 2021). So the ground speed is given as a range over heights from 0 to 12 km, not one number.
   - It is a detection in a picture, not an identification: it never says which aircraft, and it is not checked against any
   flight-tracking feed. Birds, balloons and some fast cars on bright roads can pass the test; very slow or small aircraft and
   aircraft over bright cloud are missed.

   API (window.OSAP_PLANES_LIB, or module.exports under node):
     detect({ b02, b08, b03, b04, w, h, off }) -> { rules, found: [...], peaks }  bands: 16-bit DN arrays, row-major w x h;
       off: the L2A offset to take off (1000 from processing baseline 04.00, else 0); 0 = no data.
       Each found item: { x, y (red-band pixel, sub-pixel), d: [dx, dy] blue-to-red displacement in pixels, rms (pixels),
       peak (red reflectance above background), contrail: -1 | 0 | 1 (trail behind the red position along -d / none / along +d) }
     readOut(item, { px: 10, trackDeg, up: north-up angle }) -> speeds and headings in plain numbers (see the function).
   Rules are fixed and versioned so every flag can be explained; change RULES when any threshold changes. */
(function () {
  "use strict";
  var RULES = "s2planes-v1";
  var DT = [0, 0.264, 0.527, 1.005];               // B02, B08, B03, B04 seconds after B02 (ESA)
  var FR = [0, DT[1] / DT[3], DT[2] / DT[3], 1];  // where along the blue-to-red line each band should sit
  var K_PARALLAX = 7440 / 786;                     // m/s of apparent motion per km of height, against the ground track
  var T_PEAK = 0.035;        // reflectance above the local background for a band peak (water ~0.02-0.06, aircraft 0.15-0.5)
  var BG_R = 12;             // background = mean of a (2*BG_R+1)^2 box
  var D_MIN = 4, D_MAX = 48; // blue-to-red distance in pixels: 4 px = 40 m/s apparent; 48 px = 478 m/s (covers jets + parallax)
  var FIT_MAX = 0.6;         // largest rms distance (pixels) of the four band positions from the fitted line and spacing
  var BLOB_MAX = 30;         // pixels at more than half the peak height in the 9x9 box around a red peak (aircraft <= ~80 m)
  var SEP_MIN = 3, ALONE = 0.4; // see detect(): another band 3 px or more away must be under 40 % of this band's peak here
  var BRIGHT_RATIO = 3;      // brightest of the four images at most 3 times the faintest
  var GONE = 0.5;            // where the red band saw nothing yet: red at the blue position must be under this share of the red peak
  var T_CAP = 0.1;           // ... but never above this, so a plane over a city (red ~0.3-0.6 above the roofs) is still a peak
  var SIGMAS = 8;            // threshold floor in multiples of the picture's own spread (see threshold())
  var PEAK_SHARE = 0.02;     // per band, peaks per pixel; a picture with more is cloud or glare and is not searched further
  var V_MIN = 40, V_MAX = 330; // plausible ground speeds (m/s) for the "only one reading fits" cue
  /* GREY MODE (rules "s2planes-g1", 16 Dec 2026, opt-in: detect({ ..., grey: true })). On two clear Gulf of Mexico passes (20 Oct
     2026, checked against ADS-B) s2planes-v1 found every white aircraft from business-jet size up but 0 of 9 grey military
     aircraft: over forest the near-infrared picture is bright and busy (its threshold sits at the 0.10 cap) and a grey C-17 or
     C-130J does not stand out in it, so the four-image test failed on the near-infrared image alone. Grey mode accepts blue,
     green and red when the near-infrared image is missing, with a tighter fit and a longer minimum smear (three points prove
     less than four). Each such find says bands: 3. Same thresholds otherwise: a grey fighter over open sea (0.016 above the
     water) is still below the 0.035 peak floor and is still missed. */
  var RULES_GREY = "s2planes-g1", FIT_MAX3 = 0.35, D_MIN3 = 6;
  /* TUNED (rules "s2planes-g2", 16 Dec 2026, detect({ ..., tuned: true }), grey mode included). Calibrated against aircraft
     that were broadcasting their positions (ADS-B) in 64 Sentinel-2 passes (Taiwan Strait 9 Oct, 31 Oct, 13-15 Dec; Gulf of
     Mexico 20 Oct): search wider (lower peak floor, looser fit and brightness checks), then keep a find only if it looks like
     one small solid object: every image at least 0.03 above its background (0.05 when only three pictures show it: bright city
     roofs pass three-picture tests far more often than aircraft), brightest at most 4 times the faintest, fit within
     0.5 px (0.3 px with three images), and the blue, green and red images each no bigger than 8 pixels above half their peak
     (cloud edges and surf are larger and softer). Of 127 heard aircraft over clear ground or sea it found 68
     (s2planes-v1: 53) with 122 finds no broadcast explains (s2planes-v1: 882). On 52 held-out passes elsewhere (Madrid, Nevada,
     California, UAE, Cairo, Arizona, Tokyo, Korea): 232 of 777 (s2planes-v1: 183), 101 unexplained (s2planes-v1: 128).
     docs/S2PLANES_CALIBRATION.md has the tables. */
  var RULES_TUNED = "s2planes-g2";
  var P_V1 = { T_PEAK: T_PEAK, SIGMAS: SIGMAS, T_CAP: T_CAP, FIT_MAX: FIT_MAX, FIT_MAX3: FIT_MAX3, BRIGHT_RATIO: BRIGHT_RATIO, ALONE: ALONE, acc: null };
  var P_G2 = { T_PEAK: 0.02, SIGMAS: 6, T_CAP: 0.08, FIT_MAX: 0.9, FIT_MAX3: 0.5, BRIGHT_RATIO: 5, ALONE: 0.5,
    acc: { lo: 0.03, lo3: 0.05, ratio: 4, rms: 0.5, rms3: 0.3, area: 8 } };

  function refl(a, off, n) {
    var r = new Float32Array(n), ok = new Uint8Array(n);
    for (var i = 0; i < n; i++) { var v = a[i]; if (v > 0) { r[i] = (v - off) / 10000; ok[i] = 1; } }
    return { r: r, ok: ok };
  }
  /* value minus the mean of the surrounding box (no-data pixels left out), via summed-area tables */
  function highpass(R, w, h, bgr) {
    var BG = bgr || BG_R;
    var r = R.r, ok = R.ok, W1 = w + 1, S = new Float64Array(W1 * (h + 1)), C = new Uint32Array(W1 * (h + 1)), out = new Float32Array(w * h);
    for (var y = 0; y < h; y++) {
      var rs = 0, rc = 0;
      for (var x = 0; x < w; x++) { var i = y * w + x; if (ok[i]) { rs += r[i]; rc++; } S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + rs; C[(y + 1) * W1 + x + 1] = C[y * W1 + x + 1] + rc; }
    }
    for (y = 0; y < h; y++) {
      var y0 = Math.max(0, y - BG), y1 = Math.min(h, y + BG + 1);
      for (x = 0; x < w; x++) {
        i = y * w + x; if (!ok[i]) continue;
        var x0 = Math.max(0, x - BG), x1 = Math.min(w, x + BG + 1);
        var s = S[y1 * W1 + x1] - S[y0 * W1 + x1] - S[y1 * W1 + x0] + S[y0 * W1 + x0];
        var c = C[y1 * W1 + x1] - C[y0 * W1 + x1] - C[y1 * W1 + x0] + C[y0 * W1 + x0];
        out[i] = c ? r[i] - s / c : 0;
      }
    }
    return out;
  }
  /* local maxima above T_PEAK, with a 3x3 weighted centre */
  /* busy ground (cities, surf, broken cloud) has many small bright spots: the threshold rises to SIGMAS times the picture's
     own spread (median absolute deviation of the high-passed values, sampled) where that is higher than T_PEAK */
  function threshold(H, C) {
    var S = [], step = Math.max(1, Math.floor(H.length / 200000));
    for (var i = 0; i < H.length; i += step) if (H[i] !== 0) S.push(Math.abs(H[i]));
    if (!S.length) return C.T_PEAK;
    S.sort(function (a, b) { return a - b; });
    return Math.min(C.T_CAP, Math.max(C.T_PEAK, C.SIGMAS * 1.4826 * S[Math.floor(S.length / 2)]));
  }
  function peaks(H, w, h, C) {
    var out = [], max = Math.max(2000, Math.round(w * h * PEAK_SHARE)), T = threshold(H, C || P_V1);
    for (var y = 1; y < h - 1; y++) for (var x = 1; x < w - 1; x++) {
      var i = y * w + x, v = H[i]; if (v < T) continue;
      var top = true, sw = 0, sx = 0, sy = 0;
      for (var dy = -1; dy <= 1 && top; dy++) for (var dx = -1; dx <= 1; dx++) {
        var u = H[i + dy * w + dx]; if ((dx || dy) && (u > v || (u === v && (dy < 0 || (dy === 0 && dx < 0))))) { top = false; break; }
        if (u > 0) { sw += u; sx += u * dx; sy += u * dy; }
      }
      if (!top) continue;
      out.push([x + sx / sw, y + sy / sw, v, i]);
      if (out.length > max) return null;
    }
    return out;
  }
  function grid(P, cell) {
    var G = {}; P.forEach(function (p, k) { var key = Math.floor(p[0] / cell) + "," + Math.floor(p[1] / cell); (G[key] = G[key] || []).push(k); });
    return G;
  }
  function near(P, G, cell, x, y, r) {
    var best = -1, bd = r * r, cx = Math.floor(x / cell), cy = Math.floor(y / cell), n = Math.ceil(r / cell);
    for (var a = cx - n; a <= cx + n; a++) for (var b = cy - n; b <= cy + n; b++) {
      var L = G[a + "," + b]; if (!L) continue;
      for (var j = 0; j < L.length; j++) { var p = P[L[j]], dd = (p[0] - x) * (p[0] - x) + (p[1] - y) * (p[1] - y); if (dd <= bd) { bd = dd; best = L[j]; } }
    }
    return best;
  }
  function blob(H, w, h, x, y, v) {
    var n = 0, X = Math.round(x), Y = Math.round(y);
    for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) { var a = X + dx, b = Y + dy; if (a >= 0 && b >= 0 && a < w && b < h && H[b * w + a] > v / 2) n++; }
    return n;
  }
  function at(H, w, h, x, y) { var X = Math.round(x), Y = Math.round(y); return X >= 0 && Y >= 0 && X < w && Y < h ? H[Y * w + X] : 0; }
  /* fit the four positions to p0 + f*D (f = FR) by least squares; returns D and the rms distance */
  function fit(pts) {   // pts[k] null = band k not used (the near-infrared image in the grey/land mode)
    var K = [0, 1, 2, 3].filter(function (k) { return pts[k]; }), nk = K.length, mf = 0, mx = 0, my = 0;
    K.forEach(function (k) { mf += FR[k] / nk; mx += pts[k][0] / nk; my += pts[k][1] / nk; });
    var sff = 0, sfx = 0, sfy = 0; K.forEach(function (k) { var df = FR[k] - mf; sff += df * df; sfx += df * (pts[k][0] - mx); sfy += df * (pts[k][1] - my); });
    var dx = sfx / sff, dy = sfy / sff, x0 = mx - mf * dx, y0 = my - mf * dy, e = 0;
    K.forEach(function (k) { var ex = x0 + FR[k] * dx - pts[k][0], ey = y0 + FR[k] * dy - pts[k][1]; e += ex * ex + ey * ey; });
    return { d: [dx, dy], p0: [x0, y0], rms: Math.sqrt(e / nk) };
  }
  /* contrail: mean red brightness along the line 8..60 px either side of the plane (only beyond its own four images) */
  function contrail(H, w, h, x, y, d) {
    var L = Math.hypot(d[0], d[1]), ux = d[0] / L, uy = d[1] / L, side = [0, 0];
    [1, -1].forEach(function (s, si) {
      var sum = 0, n = 0, start = s > 0 ? 8 : L + 8; // behind the blue position on the -d side, past the red one on the +d side
      for (var t = start; t < start + 52; t += 1) { sum += Math.max(0, at(H, w, h, x + s * ux * t, y + s * uy * t)); n++; }
      side[si] = sum / n;
    });
    if (Math.max(side[0], side[1]) < 0.012) return 0;
    if (side[0] > 2.5 * side[1]) return 1;
    if (side[1] > 2.5 * side[0]) return -1;
    return 0;
  }

  function detect(o) {
    var w = o.w, h = o.h, n = w * h, off = o.off || 0;
    var tuned = !!o.tuned, C = tuned ? P_G2 : P_V1;
    var Rf = [o.b02, o.b08, o.b03, o.b04].map(function (a) { return refl(a, off, n); });
    var B = Rf.map(function (R) { return highpass(R, w, h); });
    var P = B.map(function (H) { return peaks(H, w, h, C); });
    var grey = tuned || !!o.grey;
    var res = { rules: tuned ? RULES_TUNED : grey ? RULES_GREY : RULES, found: [], peaks: P.map(function (p) { return p ? p.length : -1; }) };
    if (grey && !P[1]) P[1] = [];                                   // grey mode: a near-infrared picture too busy to use is left out
    if (P.some(function (p) { return !p; })) { res.tooBusy = true; return res; }
    var CELL = 8, G = P.map(function (p) { return grid(p, CELL); }), used = {};
    P[3].forEach(function (r) {            // each red peak = the plane's last image
      if (blob(B[3], w, h, r[0], r[1], r[2]) > BLOB_MAX) return;
      var cand = [], cx = Math.floor(r[0] / CELL), cy = Math.floor(r[1] / CELL), nn = Math.ceil(D_MAX / CELL);
      for (var a = cx - nn; a <= cx + nn; a++) for (var b = cy - nn; b <= cy + nn; b++) (G[0][a + "," + b] || []).forEach(function (k) { cand.push(k); });
      var best = null;
      cand.forEach(function (k) {
        var bl = P[0][k], dx = r[0] - bl[0], dy = r[1] - bl[1], D = Math.hypot(dx, dy);
        if (D < D_MIN || D > D_MAX) return;
        if (at(B[3], w, h, bl[0], bl[1]) > GONE * r[2]) return;           // red already bright at the blue spot: not moving
        if (at(B[0], w, h, r[0], r[1]) > GONE * bl[2]) return;            // blue still bright at the red spot: not moving
        var pts = [bl, null, null, r];
        for (var m = 1; m <= 2; m++) {
          var j = near(P[m], G[m], CELL, bl[0] + FR[m] * dx, bl[1] + FR[m] * dy, 1.8);
          if (j < 0) { if (m === 1 && grey) continue; return; }
          pts[m] = P[m][j];
        }
        var three = !pts[1];
        // each image belongs to one band only: where band m saw the object, a band n that looked 3 px or more away sees
        // much less there (a roof or a wave is bright in every band at once)
        for (m = 0; m < 4; m++) for (var q = 0; q < 4; q++) {
          if (q === m || Math.abs(FR[m] - FR[q]) * D < SEP_MIN || !pts[m] || (three && q === 1)) continue;
          if (at(B[q], w, h, pts[m][0], pts[m][1]) > C.ALONE * pts[m][2]) return;
        }
        var V = pts.filter(Boolean).map(function (p) { return p[2]; }), lo = Math.min.apply(null, V), hi = Math.max.apply(null, V);
        if (hi > C.BRIGHT_RATIO * lo) return;                                            // four images of one object are of similar brightness
        var f = fit(pts); if (f.rms > (three ? C.FIT_MAX3 : C.FIT_MAX) || Math.hypot(f.d[0], f.d[1]) < (three ? D_MIN3 : D_MIN)) return;
        if (!best || (three ? 1 : 0) < (best.three ? 1 : 0) || ((three ? 1 : 0) === (best.three ? 1 : 0) && f.rms < best.rms)) best = { x: r[0], y: r[1], d: f.d, rms: f.rms, peak: r[2], bi: bl[3], three: three, p0: f.p0, pv: pts.map(function (p) { return p ? p[2] : null; }) };
      });
      if (!best || used[best.bi]) return;
      used[best.bi] = 1;
      var m = measure(Rf, B, w, h, best);
      if (C.acc && !accept(best, m, C.acc)) return;
      best.contrail = contrail(B[3], w, h, r[0], r[1], best.d);
      var it = { x: rd(best.x), y: rd(best.y), d: [rd(best.d[0]), rd(best.d[1])], rms: rd(best.rms), peak: Math.round(best.peak * 1000) / 1000, contrail: best.contrail };
      if (best.three) it.bands = 3;                                   // grey mode: blue, green and red only (no near-infrared image)
      it.m = m;
      res.found.push(it);
    });
    return res;
  }
  function rd(v) { return Math.round(v * 100) / 100; }
  /* WHERE AND WHEN a Sentinel-2 pass saw an aircraft (calibration "s2place-v1", 16 Dec 2026; docs/S2PLANES_CALIBRATION.md).
     Fitted on 339 aircraft matched to their broadcasts in 126 passes, 10 regions: the item's time is not the moment every line
     was imaged. A pixel row (from the top of the 10 m tile grid) is imaged 1.443 ms per row later, and odd and even detector
     strips are about 3 s apart. s2Time returns the time (ms) of a find's smear middle (the place scan reports) from the item's
     time, the row and the strip parity (1 odd, -1 even, 0 unknown or in an overlap: mean). s2Shift returns the viewing
     parallax: an aircraft h metres up appears h x tan(view zenith) away from the satellite, i.e. opposite the viewing azimuth
     (degrees, from granule_metadata.xml). Predicted place = broadcast position at s2Time, moved by s2Shift. Median error 190 m,
     90 % within 500 m (item time alone: median about 1 km, 90 % within 5.6 km). */
  var S2PLACE = "s2place-v1", S2_A_ODD = -6.69, S2_A_EVEN = -9.80, S2_PER_ROW = 1.443e-3, S2_MID = 0.5025;
  function s2Time(itemMs, row, parity) {
    var a = parity > 0 ? S2_A_ODD : parity < 0 ? S2_A_EVEN : (S2_A_ODD + S2_A_EVEN) / 2;
    return itemMs + (S2_MID + a + S2_PER_ROW * row) * 1000;
  }
  function s2Shift(hM, zenDeg, azDeg) {
    var d = hM * Math.tan(zenDeg * Math.PI / 180), az = azDeg * Math.PI / 180;
    return [-d * Math.sin(az), -d * Math.cos(az)];   // [east, north] metres
  }
  /* Measurements of one find, per band at that band's own place on the fitted line (blue, near-infrared, green, red):
     pv  the band's peak above its background (as found), sum  the excess summed over the 5x5 pixels around it (grows with the
     aircraft's size and brightness), area  pixels above half the local peak in the 7x7 box, bg  the background reflectance
     (mean of a 25x25 box). They feed the tuned rules' last check and the reference database (assets/osap-planeref-lib.js). */
  function measure(Rf, B, w, h, best) {
    var out = { pv: [], sum: [], area: [], bg: [] };
    for (var k = 0; k < 4; k++) {
      var cx = Math.round(best.p0[0] + FR[k] * best.d[0]), cy = Math.round(best.p0[1] + FR[k] * best.d[1]), pk = 0, s = 0, a = 0, bs = 0, bn = 0, dx, dy, xx, yy, v;
      for (dy = -3; dy <= 3; dy++) for (dx = -3; dx <= 3; dx++) { xx = cx + dx; yy = cy + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h && B[k][yy * w + xx] > pk) pk = B[k][yy * w + xx]; }
      for (dy = -3; dy <= 3; dy++) for (dx = -3; dx <= 3; dx++) {
        xx = cx + dx; yy = cy + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; v = B[k][yy * w + xx];
        if (Math.abs(dx) <= 2 && Math.abs(dy) <= 2 && v > 0) s += v; if (v > pk / 2) a++;
      }
      for (dy = -12; dy <= 12; dy += 2) for (dx = -12; dx <= 12; dx += 2) { xx = cx + dx; yy = cy + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h && Rf[k].ok[yy * w + xx]) { bs += Rf[k].r[yy * w + xx]; bn++; } }
      out.pv.push(best.pv[k] == null ? null : Math.round(best.pv[k] * 1000) / 1000); out.sum.push(Math.round(s * 1000) / 1000); out.area.push(a); out.bg.push(bn ? Math.round(bs / bn * 1000) / 1000 : null);
    }
    return out;
  }
  function accept(best, m, A) {
    var V = m.pv.filter(function (v) { return v != null; }), lo = Math.min.apply(null, V), hi = Math.max.apply(null, V);
    var ar = [m.area[0], m.area[2], m.area[3]].sort(function (a, b) { return a - b; })[1];
    return lo >= (best.three ? A.lo3 : A.lo) && hi <= A.ratio * lo && best.rms <= (best.three ? A.rms3 : A.rms) && ar <= A.area;
  }

  /* Plain numbers for one detection. px: metres per pixel (10). trackDeg: the satellite's ground track heading (compass
     degrees, ~190 for Sentinel-2's descending passes). Pixel y grows southwards, x eastwards, in a north-up UTM grid; conv:
     grid convergence in degrees (UTM north vs true north at the point), added to grid bearings.
     Returns { line: compass bearing of the blue-to-red displacement, app: apparent speed m/s, readings: [ { s, hdg, lo, hi,
     plausible }, ... ] for s = +1 (camera order blue first) and -1 (reversed), with the ground speed range over heights 0-12 km,
     and pick: index of the reading the strip, contrail or speed cue supports, or -1; why: "strip" | "contrail" | "speed" | "";
     clash: the cue that disagrees with the strip, if any }. o.parity: +1 odd strip / -1 even strip (detStrips or cloudStrip),
     which outranks the other cues: it is how the camera works, not a guess. */
  function readOut(it, o) {
    o = o || {}; var px = o.px || 10, dt = o.dt || DT[3], kp = o.k || K_PARALLAX, tr = (o.trackDeg == null ? 190 : o.trackDeg) * Math.PI / 180, conv = o.conv || 0;
    var ae = it.d[0] * px / dt, an = -it.d[1] * px / dt;             // apparent velocity, m/s east / north (grid)
    var c = conv * Math.PI / 180, e0 = ae * Math.cos(c) + an * Math.sin(c), n0 = -ae * Math.sin(c) + an * Math.cos(c);
    var ue = Math.sin(tr), un = Math.cos(tr);
    function brg(e, n) { return (Math.atan2(e, n) * 180 / Math.PI + 360) % 360; }
    var R = [1, -1].map(function (s) {
      var sp = [], hd = [];
      for (var km = 0; km <= 12; km += 1) { var ve = s * e0 + kp * km * ue, vn = s * n0 + kp * km * un; sp.push(Math.hypot(ve, vn)); hd.push(brg(ve, vn)); }
      var lo = Math.min.apply(null, sp), hi = Math.max.apply(null, sp);
      return { s: s, hdg: Math.round(brg(s * e0, s * n0)), hdg11: Math.round(hd[11]), lo: Math.round(lo), hi: Math.round(hi), plausible: hi >= V_MIN && lo <= V_MAX };
    });
    var pick = -1, why = "", clash = "";
    var cue = it.contrail ? (it.contrail > 0 ? 1 : 0) : -1;   // trail on the +d side: the plane moved along -d, the reversed reading
    if (o.parity === 1 || o.parity === -1) {                 // the detector strip (s2dir-v1): odd = camera order, even = reversed
      pick = o.parity === 1 ? 0 : 1; why = "strip";
      if (cue >= 0 && cue !== pick) clash = "contrail";
      else if (cue < 0 && R[0].plausible !== R[1].plausible && (R[0].plausible ? 0 : 1) !== pick) clash = "speed";
    } else if (cue >= 0) { pick = cue; why = "contrail"; }
    else if (R[0].plausible !== R[1].plausible) { pick = R[0].plausible ? 0 : 1; why = "speed"; }
    return { line: Math.round(brg(e0, n0)), app: Math.round(Math.hypot(ae, an)), readings: R, pick: pick, why: why, clash: clash };
  }

  /* UTM -> WGS84 (Krüger series, inverse of osap-sat.js utm(); well under a metre inside a zone) */
  function utmInv(E, N, zone, south) {
    var a = 6378137, f = 1 / 298.257223563, k0 = 0.9996, n = f / (2 - f), n2 = n * n, n3 = n2 * n;
    var A = a / (1 + n) * (1 + n2 / 4 + n2 * n2 / 64), be = [n / 2 - 2 * n2 / 3 + 37 * n3 / 96, n2 / 48 + n3 / 15, 17 * n3 / 480];
    var de = [2 * n - 2 * n2 / 3 - 2 * n3, 7 * n2 / 3 - 8 * n3 / 5, 56 * n3 / 15];
    var xi = (N - (south ? 10000000 : 0)) / (k0 * A), eta = (E - 500000) / (k0 * A), x = xi, y = eta;
    for (var j = 1; j <= 3; j++) { x -= be[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); y -= be[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); }
    var chi = Math.asin(Math.sin(x) / Math.cosh(y)), phi = chi;
    for (j = 1; j <= 3; j++) phi += de[j - 1] * Math.sin(2 * j * chi);
    var lon = (zone * 6 - 183) + Math.atan2(Math.sinh(y), Math.cos(x)) * 180 / Math.PI;
    return [phi * 180 / Math.PI, lon];
  }
  /* compass heading of Sentinel-2's ground track on its daytime (descending) pass at a latitude: orbit inclination 98.62
     degrees, ~7.44 km/s, plus the Earth turning under it. About 192 at the equator, more westerly further north and south. */
  function trackAt(lat) {
    var c = Math.cos(lat * Math.PI / 180), a0 = Math.asin(Math.min(1, 0.14953 / Math.max(0.2, c)));
    var west = 7.44 * Math.sin(a0) + 0.4651 * c, south = 7.44 * Math.cos(a0);
    return 180 + Math.atan2(west, south) * 180 / Math.PI;
  }

  /* ---------- which way: the detector strip under a find (direction rules "s2dir-v1", 16 Dec 2026) ----------
     Sentinel-2 records the bands blue-first on odd-numbered detector strips and red-first on even ones (Binet et al. 2022
     sec. 3.4.1). OSAP checked this on 15 of 15 aircraft matched to their own ADS-B tracks around Taiwan (13-15 Dec 2026): odd strip
     = the s = +1 reading, even strip = the s = -1 reading, every time. Two ways to tell which strip a find is on:
     1. detStrips(): the tile's own granule_metadata.xml lists, per band and detector, the viewing angles on a 5 km grid (NaN where
        that detector does not see). Where only one detector has angles round the find in both the blue and red bands, that is the
        strip. Where two strips overlap (about 2.5-5 km wide every ~25 km) the grid is too coarse and it gives no answer.
     2. cloudStrip(): cloud tops are kilometres high, so they shift between the blue and red bands along the satellite's track by
        parallax, and that shift flips sign with the strip: red lands up-track (towards the satellite's past, roughly north) of
        blue on odd strips, down-track on even ones. Checked on 1,441 cloud windows across five strips of one tile and 484 of
        another (0 wrong against the grid); it found the overlap seam within 22 px (220 m) of ESA's exact strip mask. Needs
        bright cloud on the find's own line along the track (within 15 km); the seams run along the track, so that cloud is on
        the find's strip. */
  var DIR_RULES = "s2dir-v1";
  /* parse a granule_metadata.xml: { ulx, uly, step, g: { band: { det: rows of zenith angles } } } for bands 1 (B02) and 3 (B04) */
  function detGrid(xml) {
    xml = String(xml || "");
    var gp = /<Geoposition resolution="10">\s*<ULX>([\d.]+)<\/ULX>\s*<ULY>([\d.]+)<\/ULY>/.exec(xml);
    if (!gp) return null;
    var out = { ulx: +gp[1], uly: +gp[2], step: 5000, g: { 1: {}, 3: {} } }, re = /<Viewing_Incidence_Angles_Grids bandId="(\d+)" detectorId="(\d+)">([\s\S]*?)<\/Viewing_Incidence_Angles_Grids>/g, m, n = 0;
    while ((m = re.exec(xml))) {
      var b = +m[1]; if (b !== 1 && b !== 3) continue;
      var z = /<Zenith>[\s\S]*?<COL_STEP[^>]*>([\d.]+)<\/COL_STEP>[\s\S]*?<Values_List>([\s\S]*?)<\/Values_List>/.exec(m[3]); if (!z) continue;
      out.step = +z[1];
      out.g[b][+m[2]] = z[2].match(/<VALUES>[^<]*<\/VALUES>/g).map(function (r) { return r.replace(/<\/?VALUES>/g, "").trim().split(/\s+/).map(Number); });
      n++;
    }
    return n ? out : null;
  }
  /* the strip under a point (UTM easting E, northing N in the tile's zone): { det, parity: +1 odd / -1 even, how } or { cand } */
  function detStrips(G, E, N) {
    if (!G) return null;
    var c = (E - G.ulx) / G.step, r = (G.uly - N) / G.step, seen = {};
    [1, 3].forEach(function (b) {
      Object.keys(G.g[b]).forEach(function (d) {
        var v = G.g[b][d], hit = 0;
        [Math.floor(r), Math.ceil(r)].forEach(function (rr) { [Math.floor(c), Math.ceil(c)].forEach(function (cc) { if (v[rr] && isFinite(v[rr][cc])) hit++; }); });
        if (hit) (seen[d] = seen[d] || {})[b] = hit;
      });
    });
    var D = Object.keys(seen).map(Number);
    if (D.length === 1 && seen[D[0]][1] && seen[D[0]][3]) return { det: D[0], parity: D[0] % 2 ? 1 : -1, how: "grid" };
    return { cand: D.sort(function (a, b) { return a - b; }) };
  }
  /* cloud-top parallax between blue (b02) and red (b04) round pixel (x, y) of a w x h cut: +1 odd strip, -1 even, 0 unknown.
     trackDeg: satellite ground track (compass), conv: grid convergence (degrees), off: L2A offset; len, wid: the band (px). */
  function cloudStrip(b02, b04, w, h, x, y, o) {
    o = o || {}; var S = 5, off = o.off || 0, BR = off + 1500, LEN = o.len || 1500, WID = o.wid || 15;   // cloud: blue reflectance above 0.15
    var t = ((o.trackDeg == null ? 192 : o.trackDeg) - (o.conv || 0)) * Math.PI / 180, ux = Math.sin(t), uy = -Math.cos(t);   // track in pixel axes (y down)
    /* only a narrow band along the track through the find: strip seams run along the track, so every cloud pixel in a band
       WID px either side of the find's own line is on the find's strip (a square window across a seam was wrong 12 times in 890) */
    var idx = [], got = {};
    for (var a0 = -LEN; a0 <= LEN; a0++) {
      if (Math.abs(a0) < 12) continue;
      for (var q = -WID; q <= WID; q++) {
        var xx = Math.round(x + a0 * ux - q * uy), yy = Math.round(y + a0 * uy + q * ux);
        if (xx < S || yy < S || xx >= w - S || yy >= h - S) continue;
        var k0 = yy * w + xx; if (got[k0]) continue; got[k0] = 1;
        if (b02[k0] > BR) idx.push(k0);
      }
    }
    if (idx.length < 300) return { s: 0, why: "no cloud along the track" };
    var best = null, C = {};
    for (var dy = -S; dy <= S; dy++) for (var dx = -S; dx <= S; dx++) {
      var sb = 0, sr = 0, sbb = 0, srr = 0, sbr = 0, n = idx.length, sh = dy * w + dx;
      for (var k = 0; k < n; k++) { var b = b02[idx[k]], q = b04[idx[k] + sh]; sb += b; sr += q; sbb += b * b; srr += q * q; sbr += b * q; }
      var cc = (sbr - sb * sr / n) / Math.sqrt(Math.max(1e-9, (sbb - sb * sb / n) * (srr - sr * sr / n)));
      C[dx + "," + dy] = cc; if (!best || cc > best[2]) best = [dx, dy, cc];
    }
    if (best[2] < 0.9 || Math.abs(best[0]) === S || Math.abs(best[1]) === S) return { s: 0, why: "cloud texture does not line up" };
    function g(a, b) { var v = C[a + "," + b]; return v == null ? best[2] : v; }
    var bx = best[0], by = best[1], c0 = best[2];
    var fx = bx + 0.5 * (g(bx - 1, by) - g(bx + 1, by)) / Math.min(-1e-9, g(bx - 1, by) - 2 * c0 + g(bx + 1, by));
    var fy = by + 0.5 * (g(bx, by - 1) - g(bx, by + 1)) / Math.min(-1e-9, g(bx, by - 1) - 2 * c0 + g(bx, by + 1));
    var a = fx * ux + fy * uy;                                                                                                 // red shift along the track, px
    if (Math.abs(a) < 0.7) return { s: 0, why: "cloud too low to tell", a: rd(a) };
    return { s: a < 0 ? 1 : -1, a: rd(a), c: rd(c0), n: idx.length };
  }

  /* ---------- Landsat 8 and 9 (rules "l89planes-v1") ----------
     The OLI camera on Landsat 8 and 9 records its bands along each detector strip in a fixed order too: panchromatic, blue,
     coastal, near-infrared, red, green, SWIR 2, SWIR 1, cirrus (NASA, "Flying high: Landsat 8 sees the International Space
     Station"). OSAP reads the seven 30 m surface-reflectance bands of Collection 2 Level 2 (Microsoft Planetary Computer, keyless
     read token, CORS "*"). An aircraft shows up seven times on a straight line, evenly spaced through the five visible and
     near-infrared bands and then the two SWIR bands.
     Measured, not taken from a table (OSAP 16 Dec 2026): on the 25 Nov 2026 Landsat 8 pass over the Gulf (path 162, row 42) three
     airliners whose ADS-B tracks were known (an A380 at FL380, an A350 at FL315, an A320neo at FL350) sat at these shares of the
     blue-to-SWIR 1 distance: coastal 0.16, near-infrared 0.32, red 0.48, green 0.64, SWIR 2 0.85, SWIR 1 1. With their ADS-B
     velocity and height, the blue-to-SWIR 1 time came out at 0.81 s (least squares, 0.2 px residual), and their direction
     matched once height parallax was taken off. Like Sentinel-2, alternate detector strips reverse the order (all three sat on
     reversed strips), so which way along the line is open unless a contrail or the speed settles it.
     Smaller than Sentinel-2's picture: a 30 m pixel and 0.81 s mean an airliner moves 6 to 9 px blue to SWIR 1, a slow light
     aircraft 2 to 3 px. Water is dark in the SWIR bands and aircraft are bright there, so over sea the test is strong; over bright
     desert or cloud a white aircraft barely stands out (the 5 Dec 2026 Dubai pass: none of 8 heard aircraft over land showed).
     Level 2 reaches the archive about 8 days after the pass, so this is for looking back, not for today. */
  var L_RULES = "l89planes-v1";
  var L_BANDS = ["blue", "coastal", "nir08", "red", "green", "swir22", "swir16"];   // camera order
  var L_FR = [0, 0.16, 0.32, 0.48, 0.64, 0.85, 1];
  var L_DT = 0.81;                    // s, blue to SWIR 1 (measured, see above)
  var L_K = 7505 / 705;               // m/s of apparent motion per km of height (orbit speed / height)
  var L_SCALE = 2.75e-5, L_OFF = -0.2; // Collection 2 Level 2 surface reflectance = DN * 2.75e-5 - 0.2; DN 0 = no data
  var L_T_PEAK = 0.02, L_T_CAP = 0.08, L_BG = 6;
  var L_D_MIN = 2.5, L_D_MAX = 24;    // px blue to SWIR 1: 2.5 px = 93 m/s apparent, 24 px = 890 m/s
  var L_NEAR = 1.2, L_FIT = 0.3, L_RATIO = 6, L_GONE = 0.5;
  function lrefl(a, n) {
    var r = new Float32Array(n), ok = new Uint8Array(n);
    for (var i = 0; i < n; i++) { var v = a[i]; if (v > 0) { r[i] = v * L_SCALE + L_OFF; ok[i] = 1; } }
    return { r: r, ok: ok };
  }
  function fitN(pts, F) {
    var N = pts.length, mf = 0, mx = 0, my = 0, k;
    for (k = 0; k < N; k++) { mf += F[k] / N; mx += pts[k][0] / N; my += pts[k][1] / N; }
    var sff = 0, sfx = 0, sfy = 0; for (k = 0; k < N; k++) { var df = F[k] - mf; sff += df * df; sfx += df * (pts[k][0] - mx); sfy += df * (pts[k][1] - my); }
    var dx = sfx / sff, dy = sfy / sff, x0 = mx - mf * dx, y0 = my - mf * dy, e = 0;
    for (k = 0; k < N; k++) { var ex = x0 + F[k] * dx - pts[k][0], ey = y0 + F[k] * dy - pts[k][1]; e += ex * ex + ey * ey; }
    return { d: [dx, dy], p0: [x0, y0], rms: Math.sqrt(e / N) };
  }
  /* o: { blue, coastal, nir08, red, green, swir22, swir16 (16-bit DN arrays, row-major w x h), w, h }
     -> { rules, found: [ { x, y (SWIR 1 position), d: [dx, dy] blue-to-SWIR 1 px, rms, peak, contrail } ], peaks } */
  function detectLandsat(o) {
    var w = o.w, h = o.h, n = w * h;
    var B = L_BANDS.map(function (k) { if (!o[k] || o[k].length !== n) throw new Error("band " + k + " missing"); return highpass(lrefl(o[k], n), w, h, L_BG); });
    var P = B.map(function (H) { return lpeaks(H, w, h); });
    var res = { rules: L_RULES, found: [], peaks: P.map(function (p) { return p ? p.length : -1; }) };
    if (P.some(function (p) { return !p; })) { res.tooBusy = true; return res; }
    var LAST = L_BANDS.length - 1, CELL = 8, G = P.map(function (p) { return grid(p, CELL); }), used = {};
    P[LAST].forEach(function (r) {                       // each SWIR 1 peak = the last image along the strip
      if (blob(B[LAST], w, h, r[0], r[1], r[2]) > 9) return;  // an aircraft is 1 to 3 pixels at 30 m
      var cand = [], cx = Math.floor(r[0] / CELL), cy = Math.floor(r[1] / CELL), nn = Math.ceil(L_D_MAX / CELL);
      for (var a = cx - nn; a <= cx + nn; a++) for (var b = cy - nn; b <= cy + nn; b++) (G[0][a + "," + b] || []).forEach(function (k) { cand.push(k); });
      var best = null;
      cand.forEach(function (k) {
        var bl = P[0][k], dx = r[0] - bl[0], dy = r[1] - bl[1], D = Math.hypot(dx, dy);
        if (D < L_D_MIN || D > L_D_MAX) return;
        if (at(B[LAST], w, h, bl[0], bl[1]) > L_GONE * r[2]) return;    // SWIR 1 already bright where blue saw it: not moving
        if (at(B[0], w, h, r[0], r[1]) > L_GONE * bl[2]) return;        // blue still bright where SWIR 1 saw it
        var pts = [bl]; for (var m = 1; m < LAST; m++) {
          var j = near(P[m], G[m], CELL, bl[0] + L_FR[m] * dx, bl[1] + L_FR[m] * dy, L_NEAR); if (j < 0) return; pts.push(P[m][j]);
        }
        pts.push(r);
        // each image belongs to its own band: a band that looked 2 px or more away sees much less there (a roof or a wave is
        // bright in every band at once)
        for (m = 0; m <= LAST; m++) for (var q = 0; q <= LAST; q++) {
          if (q === m || Math.abs(L_FR[m] - L_FR[q]) * D < 2) continue;
          if (at(B[q], w, h, pts[m][0], pts[m][1]) > L_GONE * pts[m][2]) return;
        }
        var lo = Infinity, hi = 0; pts.forEach(function (p) { lo = Math.min(lo, p[2]); hi = Math.max(hi, p[2]); });
        if (hi > L_RATIO * lo) return;
        var f = fitN(pts, L_FR); if (f.rms > L_FIT || Math.hypot(f.d[0], f.d[1]) < L_D_MIN) return;
        if (!best || f.rms < best.rms) best = { x: r[0], y: r[1], d: f.d, rms: f.rms, peak: r[2], bi: bl[3] };
      });
      if (!best || used[best.bi]) return;
      used[best.bi] = 1;
      best.contrail = lcontrail(B[3], w, h, best.x, best.y, best.d);
      res.found.push({ x: rd(best.x), y: rd(best.y), d: [rd(best.d[0]), rd(best.d[1])], rms: rd(best.rms), peak: Math.round(best.peak * 1000) / 1000, contrail: best.contrail });
    });
    return res;
  }
  /* local maxima, with the threshold worked out per 128 x 128 px block (3.8 km): a coast or a town in the same area must not
     raise the threshold over the water next to it (25 Nov 2026: two airliners off Doha were missed when one threshold covered
     the whole area) */
  var L_BLOCK = 128;
  function lpeaks(H, w, h) {
    var bw = Math.ceil(w / L_BLOCK), bh = Math.ceil(h / L_BLOCK), TT = new Float32Array(bw * bh), out = [], max = Math.max(2000, Math.round(w * h * PEAK_SHARE));
    for (var by = 0; by < bh; by++) for (var bx = 0; bx < bw; bx++) {
      var S = [];
      for (var y = by * L_BLOCK; y < Math.min(h, (by + 1) * L_BLOCK); y += 2) for (var x = bx * L_BLOCK; x < Math.min(w, (bx + 1) * L_BLOCK); x += 2) { var v = H[y * w + x]; if (v !== 0) S.push(Math.abs(v)); }
      S.sort(function (p, q) { return p - q; });
      TT[by * bw + bx] = S.length ? Math.min(L_T_CAP, Math.max(L_T_PEAK, SIGMAS * 1.4826 * S[Math.floor(S.length / 2)])) : L_T_PEAK;
    }
    for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
      var i = y * w + x; v = H[i]; if (v < L_T_PEAK || v < TT[Math.floor(y / L_BLOCK) * bw + Math.floor(x / L_BLOCK)]) continue;
      var top = true, sw = 0, sx = 0, sy = 0;
      for (var dy = -1; dy <= 1 && top; dy++) for (var dx = -1; dx <= 1; dx++) {
        var u = H[i + dy * w + dx]; if ((dx || dy) && (u > v || (u === v && (dy < 0 || (dy === 0 && dx < 0))))) { top = false; break; }
        if (u > 0) { sw += u; sx += u * dx; sy += u * dy; }
      }
      if (!top) continue;
      out.push([x + sx / sw, y + sy / sw, v, i]);
      if (out.length > max) return null;
    }
    return out;
  }
  /* contrail on the red band: mean brightness 4..24 px beyond either end of the seven images */
  function lcontrail(H, w, h, x, y, d) {
    var L = Math.hypot(d[0], d[1]), ux = d[0] / L, uy = d[1] / L, side = [0, 0];
    [1, -1].forEach(function (s, si) {
      var sum = 0, n = 0, start = s > 0 ? 4 : L + 4;
      for (var t = start; t < start + 20; t += 1) { sum += Math.max(0, at(H, w, h, x + s * ux * t, y + s * uy * t)); n++; }
      side[si] = sum / n;
    });
    if (Math.max(side[0], side[1]) < 0.012) return 0;
    if (side[0] > 2.5 * side[1]) return 1;
    if (side[1] > 2.5 * side[0]) return -1;
    return 0;
  }
  /* ground track heading of Landsat 8 and 9 on the daytime pass (inclination 98.2 degrees, 7.5 km/s) */
  function trackAtLandsat(lat) {
    var c = Math.cos(lat * Math.PI / 180), a0 = Math.asin(Math.min(1, 0.14263 / Math.max(0.2, c)));
    var west = 7.505 * Math.sin(a0) + 0.4651 * c, south = 7.505 * Math.cos(a0);
    return 180 + Math.atan2(west, south) * 180 / Math.PI;
  }
  var LANDSAT = { RULES: L_RULES, BANDS: L_BANDS, FR: L_FR, DT: L_DT, K: L_K, PX: 30, detect: detectLandsat, trackAt: trackAtLandsat,
    readOut: function (it, o) { o = o || {}; return readOut(it, { px: 30, dt: L_DT, k: L_K, trackDeg: o.trackDeg, conv: o.conv }); }, _fit: fitN };


  /* ---------- Find-to-broadcast matching (rules "match-v1", 16 Dec 2026) ----------
     Pairs each find with the broadcast (ADS-B) aircraft that fits it, for the locked "Check this pass" panel. Measured on the
     25 Nov 2026 Gulf Landsat pass (10 of 13 finds matched; the panel's test case) and the 13-15 Dec Taiwan Sentinel-2 passes.
     - Time: Sentinel-2 = the tile's catalogue time. Landsat = the scene's catalogue time + the along-track distance from the scene
       centre at 6.76 km/s + 1.5 s (measured bias, about +-2 s).
     - Place: the aircraft is moved to that time (between two reports, or dead-reckoned up to 300 s), then, for Landsat, shifted
       away from the ground track by height x cross-track distance / 705 km (the camera sees it from the side).
     - Motion: apparent = s x (v - K x h x u), u the ground-track direction, s = +1 or -1 (strip order); the find's apparent motion
       must be within 40 m/s of one of the two.
     - Grades: "matched" within 1.8 km (Landsat) or 3 km (Sentinel-2); "possible" within the time-widened tolerance; else "none".
       "none" means no broadcast fits, never that a transponder was switched off: receiver gaps look the same. */
  var M_RULES = "match-v1", M_DR = 300, M_VERR = 40, M_BIAS_L = 1.5, M_ALONG_L = 6.76;
  function kmBetween(a, b, c, d) {
    var r = Math.PI / 180, x = Math.pow(Math.sin((c - a) * r / 2), 2) + Math.cos(a * r) * Math.cos(c * r) * Math.pow(Math.sin((d - b) * r / 2), 2);
    return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, x)));
  }
  // An aircraft's position, height (ft), ground speed (kt) and track at time T (s), or null: p = [[t, lat, lon, alt, gs, trk], ...] sorted.
  function posAt(p, T) {
    var i = 0; while (i < p.length && p[i][0] < T) i++;
    var b = i > 0 ? p[i - 1] : null, a = i < p.length ? p[i] : null, q, la, lo, dt;
    if (b && a && a[0] - b[0] < 600) { var k = (T - b[0]) / Math.max(1e-6, a[0] - b[0]); la = b[1] + k * (a[1] - b[1]); lo = b[2] + k * (a[2] - b[2]); q = T - b[0] < a[0] - T ? b : a; dt = Math.min(T - b[0], a[0] - T); }
    else {
      q = b && (!a || T - b[0] < a[0] - T) ? b : a; if (!q || Math.abs(q[0] - T) > M_DR) return null;
      dt = T - q[0]; la = q[1]; lo = q[2];
      if (typeof q[4] === "number" && typeof q[5] === "number") { var d = q[4] * 1.852 / 3600 * dt; la += d * Math.cos(q[5] * Math.PI / 180) / 111.2; lo += d * Math.sin(q[5] * Math.PI / 180) / (111.2 * Math.cos(la * Math.PI / 180)); }
      dt = Math.abs(dt);
    }
    if (q[3] === "ground" || typeof q[4] !== "number" || typeof q[5] !== "number") return null;
    return { lat: la, lon: lo, ft: typeof q[3] === "number" ? q[3] : 0, gs: q[4], trk: q[5], dt: dt };
  }
  // finds: [{lat, lon, app (m/s), hdg (the s=+1 reading, degrees true)}]; pass: {sensor "s2"|"landsat", t (ms), clat?, clon?};
  // ac: [{id, call, type, reg, p: [[t, lat, lon, alt, gs, trk]]}]. Returns one row per find: {grade, km, verr, s, ac, ft, dt} .
  function matchPass(finds, pass, ac) {
    var ls = pass.sensor === "landsat", K = ls ? L_K : K_PARALLAX, near = ls ? 1.8 : 3, T0 = pass.t / 1000;
    return finds.map(function (f) {
      var T = T0 + (ls ? ((pass.clat - f.lat) * 111.2 / M_ALONG_L + M_BIAS_L) : 0);
      var tr = (ls ? trackAtLandsat(f.lat) : trackAt(f.lat)) * Math.PI / 180, ux = Math.sin(tr), uy = Math.cos(tr);
      var ax = f.app * Math.sin(f.hdg * Math.PI / 180), ay = f.app * Math.cos(f.hdg * Math.PI / 180), best = null;
      ac.forEach(function (a) {
        var q = posAt(a.p, T); if (!q) return;
        var la = q.lat, lo = q.lon, h = q.ft * 0.3048 / 1000;
        if (ls && typeof pass.clat === "number") {            // seen from the side: shifted away from the ground track
          var e = (lo - pass.clon) * 111.2 * Math.cos(la * Math.PI / 180), n = (la - pass.clat) * 111.2, x = e * uy - n * ux, sh = h * x / 705;
          // x = signed cross-track km (positive to the right of the track); the shift is along (uy, -ux), the right-hand normal
          la = q.lat + sh * -ux / 111.2; lo = q.lon + sh * uy / (111.2 * Math.cos(q.lat * Math.PI / 180));
        }
        var km = kmBetween(f.lat, f.lon, la, lo), tol = Math.min(15, near + 0.15 * q.gs * 0.5144 * q.dt / 1000);
        if (km > tol) return;
        var vx = q.gs * 0.5144 * Math.sin(q.trk * Math.PI / 180) - K * h * ux, vy = q.gs * 0.5144 * Math.cos(q.trk * Math.PI / 180) - K * h * uy;
        var e1 = Math.hypot(vx - ax, vy - ay), e2 = Math.hypot(-vx - ax, -vy - ay), verr = Math.min(e1, e2);
        if (verr > M_VERR) return;
        if (!best || km < best.km) best = { km: km, verr: verr, s: e1 <= e2 ? 1 : -1, ac: a, ft: q.ft, dt: q.dt };
      });
      if (!best) return { grade: "none" };
      return { grade: best.km <= near ? "matched" : "possible", km: Math.round(best.km * 100) / 100, verr: Math.round(best.verr), s: best.s,
        id: best.ac.id, call: best.ac.call || "", type: best.ac.type || "", reg: best.ac.reg || "", ft: best.ft, dt: Math.round(best.dt) };
    });
  }
  var MATCH = { RULES: M_RULES, pass: matchPass, posAt: posAt, km: kmBetween };

  var API = { RULES: RULES, RULES_GREY: RULES_GREY, RULES_TUNED: RULES_TUNED, S2PLACE: S2PLACE, s2Time: s2Time, s2Shift: s2Shift, DIR_RULES: DIR_RULES, detGrid: detGrid, detStrips: detStrips, cloudStrip: cloudStrip, DT: DT, FR: FR, K_PARALLAX: K_PARALLAX, detect: detect, readOut: readOut, utmInv: utmInv, trackAt: trackAt, _fit: fit, landsat: LANDSAT, match: MATCH };
  if (typeof module === "object" && module.exports) module.exports = API;
  if (typeof self !== "undefined") self.OSAP_PLANES_LIB = API;   // the page (window) and the worker (assets/osap-planes-worker.js)
})();
