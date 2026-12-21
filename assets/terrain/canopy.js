/* AXIOM OSAP tree heights for Terrain analysis (owner 2026-11-07: "in terrain viewshed we need to account for vegetation").
   Source: Meta and World Resources Institute, High Resolution Canopy Height Maps (Tolan et al. 2024), a global 1 m canopy
   height map made from Maxar satellite pictures taken 2009 to 2020 (most 2018 to 2020), CC BY 4.0. Read here from the
   publisher's own downsampled copy on AWS Open Data (alsgedi_global_v6_float_epsg4326_v3_10deg, 1/4000 degree, about 28 m):
   the MEDIAN tree height of each cell, in centimetres, one GeoTIFF per 10 x 10 degrees. The median, not the tallest: a cell
   that is mostly open ground with a few trees reads low, a closed wood reads at its canopy height.
   The bucket sends no CORS header, so the page reads it through OSAP's own relay (/px, netlify/edge-functions/osap-px.js,
   signed-in users only), in byte ranges with geotiff.js (assets/vendor/geotiff-3.0.5.js, loaded on first use).
   Tree heights are an ESTIMATE: the map is a machine-learning model of satellite pictures; trees grow, are cut and lose
   their leaves; single trees and hedges finer than a cell are smoothed away. Nothing here is AI-generated at run time.

   window.OSAP_CANOPY = { forGrid(spec, opt) -> Promise<{ V: Float32Array(w*h) metres (0 = no trees), known_pct, cells,
     tiles: [names] }>, at(lat, lon) -> Promise<metres | null>, label, short, attribution, years, url(name) } */
(function () {
  "use strict";
  var W = window, D = document;
  var BASE = "https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float_epsg4326_v3_10deg/";
  var LIB = "assets/vendor/geotiff-3.0.5.js", NODATA = 65535, MAX_ROWS = 4000, TIMEOUT = 45000;
  /* the 10-degree files the publisher has (top-left corner "lat:lon,lon,..."), listed 2026-12-21 from the bucket */
  var IDX = "90.0:-110.0,-100.0,-90.0,-80.0,-70.0,-60.0,0.0,10.0,20.0,30.0,40.0,50.0,60.0,70.0,80.0,90.0,100.0|80.0:-180.0,-170.0,-160.0,-150.0,-140.0,-130.0,-120.0,-110.0,-100.0,-90.0,-80.0,-70.0,-10.0,0.0,10.0,20.0,30.0,40.0,50.0,60.0,70.0,80.0,90.0,100.0,110.0,120.0,130.0,140.0,150.0,160.0,170.0,180.0|70.0:-180.0,-170.0,-160.0,-150.0,-140.0,-130.0,-120.0,-110.0,-100.0,-90.0,-80.0,-70.0,-30.0,-20.0,-10.0,0.0,10.0,20.0,30.0,40.0,50.0,60.0,70.0,80.0,90.0,100.0,110.0,120.0,130.0,140.0,150.0,160.0,170.0,180.0|60.0:-180.0,-170.0,-160.0,-150.0,-140.0,-130.0,-120.0,-110.0,-100.0,-90.0,-80.0,-70.0,-60.0,-20.0,-10.0,0.0,10.0,20.0,30.0,40.0,50.0,60.0,70.0,80.0,90.0,100.0,110.0,120.0,130.0,140.0,150.0,160.0,170.0,180.0|50.0:-130.0,-120.0,-110.0,-100.0,-90.0,-80.0,-70.0,-60.0,-40.0,-30.0,-10.0,0.0,10.0,20.0,30.0,40.0,50.0,60.0,70.0,80.0,90.0,100.0,110.0,120.0,130.0,140.0,150.0|40.0:-130.0,-120.0,-110.0,-100.0,-90.0,-80.0,-40.0,-30.0,-20.0,-10.0,0.0,10.0,20.0,30.0,40.0,50.0,60.0,70.0,80.0,90.0,100.0,110.0,120.0,130.0,140.0|30.0:-180.0,-170.0,-160.0,-120.0,-110.0,-100.0,-90.0,-80.0,-70.0,-20.0,-10.0,0.0,10.0,20.0,30.0,40.0,50.0,60.0,70.0,80.0,90.0,100.0,110.0,120.0,130.0,140.0,150.0|20.0:-180.0,-170.0,-160.0,-120.0,-110.0,-100.0,-90.0,-80.0,-70.0,-60.0,-30.0,-20.0,-10.0,0.0,10.0,20.0,30.0,40.0,50.0,60.0,70.0,80.0,90.0,100.0,110.0,120.0,130.0,140.0,150.0,160.0,170.0|10.0:-180.0,-170.0,-160.0,-100.0,-90.0,-80.0,-70.0,-60.0,-50.0,-20.0,-10.0,0.0,10.0,20.0,30.0,40.0,50.0,70.0,80.0,90.0,100.0,110.0,120.0,130.0,140.0,150.0,160.0,170.0|-0.0:-180.0,-170.0,-160.0,-150.0,-140.0,-100.0,-90.0,-80.0,-70.0,-60.0,-50.0,-40.0,0.0,10.0,20.0,30.0,40.0,50.0,70.0,90.0,100.0,110.0,120.0,130.0,140.0,150.0,160.0,170.0,180.0|-10.0:-180.0,-170.0,-160.0,-150.0,-140.0,-80.0,-70.0,-60.0,-50.0,-40.0,10.0,20.0,30.0,40.0,50.0,60.0,90.0,100.0,110.0,120.0,130.0,140.0,150.0,160.0,170.0,180.0|-20.0:-180.0,-170.0,-160.0,-150.0,-140.0,-130.0,-80.0,-70.0,-60.0,-50.0,-40.0,10.0,20.0,30.0,40.0,50.0,110.0,120.0,130.0,140.0,150.0,160.0,170.0|-30.0:-180.0,-80.0,-70.0,-60.0,-50.0,10.0,20.0,30.0,110.0,120.0,130.0,140.0,150.0,160.0,170.0,180.0|-40.0:-180.0,-80.0,-70.0,-60.0,140.0,150.0,160.0,170.0,180.0|-50.0:-80.0,-70.0,-60.0,-40.0,150.0,160.0,170.0";
  var HAVE = {};
  IDX.split("|").forEach(function (row) { var p = row.split(":"); p[1].split(",").forEach(function (lo) { HAVE[(Math.round(+p[0]) | 0) + "," + (Math.round(+lo) | 0)] = [p[0], lo]; }); });
  /* the file holding (lat, lon): its top-left corner is the next 10 degrees north, the 10 degrees west */
  function fileAt(lat, lon) {
    var top = Math.ceil(lat / 10) * 10, left = Math.floor(lon / 10) * 10;
    var t = HAVE[(top | 0) + "," + (left | 0)];
    return t ? "meta_chm_lat=" + t[0] + "_lon=" + t[1] + "_median.tif" : null;
  }
  function url(name) { return (location.protocol === "file:" ? "" : location.origin) + "/px?u=" + encodeURIComponent(BASE + name); }

  var libP = null;
  function lib() {
    if (W.GeoTIFF) return Promise.resolve(W.GeoTIFF);
    if (libP) return libP;
    return (libP = new Promise(function (res, rej) {
      var s = D.createElement("script"); s.src = LIB; s.async = true;
      s.onload = function () { if (W.GeoTIFF) res(W.GeoTIFF); else { libP = null; rej(new Error("The GeoTIFF reader did not load")); } };
      s.onerror = function () { libP = null; s.remove(); rej(new Error("The GeoTIFF reader could not be fetched")); };
      D.head.appendChild(s);
    }));
  }
  /* one image per file, kept for the session (the header with its strip table is read once) */
  var IMG = {};
  function image(name) {
    if (IMG[name]) return IMG[name];
    var p = lib().then(function (G) { return G.fromUrl(url(name), { allowFullFile: false, cacheSize: 256 }); }).then(function (t) { return t.getImage(0); });
    IMG[name] = p; p.catch(function () { delete IMG[name]; });
    return p;
  }
  function timeout(p, ms, signal) {
    return new Promise(function (res, rej) {
      var t = setTimeout(function () { rej(new Error("Tree heights took too long to load")); }, ms);
      if (signal) signal.addEventListener("abort", function () { clearTimeout(t); rej(new DOMException("Aborted", "AbortError")); });
      p.then(function (v) { clearTimeout(t); res(v); }, function (e) { clearTimeout(t); rej(e); });
    });
  }

  /* tree heights on a terrain grid (terrain-provider.js spec: z, x0, y0, cellPx, w, h): the nearest cell of the map at each
     grid cell's centre. Cells with no value (no file, cloud, the sea) are 0 and do not count as known. */
  function forGrid(spec, opt) {
    opt = opt || {};
    var SRC = W.OSAP_TERRAIN_SRC, w = spec.w || spec.n, h = spec.h || spec.n, N = w * h;
    var lat = new Float64Array(N), lon = new Float64Array(N), V = new Float32Array(N), known = 0, groups = {};
    for (var j = 0; j < h; j++) {
      var la = SRC.latOf(spec.y0 + (j + 0.5) * spec.cellPx, spec.z);
      for (var i = 0; i < w; i++) {
        var k = j * w + i, lo = SRC.lonOf(spec.x0 + (i + 0.5) * spec.cellPx, spec.z);
        lo = ((lo + 540) % 360) - 180; lat[k] = la; lon[k] = lo;
        var f = fileAt(la, lo); if (!f) continue;
        (groups[f] = groups[f] || []).push(k);
      }
    }
    var names = Object.keys(groups);
    var work = Promise.all(names.map(function (name) {
      var ks = groups[name];
      return image(name).then(function (im) {
        var bb = im.getBoundingBox(), Wd = im.getWidth(), Ht = im.getHeight(), sx = (bb[2] - bb[0]) / Wd, sy = (bb[3] - bb[1]) / Ht;
        var c0 = Infinity, c1 = -Infinity, r0 = Infinity, r1 = -Infinity, cols = new Int32Array(ks.length), rows = new Int32Array(ks.length);
        for (var q = 0; q < ks.length; q++) {
          var c = Math.floor((lon[ks[q]] - bb[0]) / sx), r = Math.floor((bb[3] - lat[ks[q]]) / sy);
          cols[q] = c; rows[q] = r;
          if (c < 0 || r < 0 || c >= Wd || r >= Ht) continue;
          if (c < c0) c0 = c; if (c > c1) c1 = c; if (r < r0) r0 = r; if (r > r1) r1 = r;
        }
        if (c1 < c0 || r1 < r0) return;
        if (r1 - r0 + 1 > MAX_ROWS) throw new Error("The area is too big for tree heights");
        return im.readRasters({ window: [c0, r0, c1 + 1, r1 + 1], samples: [0], interleave: false, signal: opt.signal }).then(function (ras) {
          var A = ras[0], aw = c1 - c0 + 1;
          for (var q = 0; q < ks.length; q++) {
            var c = cols[q] - c0, r = rows[q] - r0;
            if (c < 0 || r < 0 || c >= aw || r > r1 - r0) continue;
            var v = A[r * aw + c];
            if (v === NODATA || !(v >= 0)) continue;
            V[ks[q]] = v / 100; known++;
          }
        });
      });
    })).then(function () { return { V: V, known_pct: N ? known / N * 100 : 0, cells: N, tiles: names }; });
    return timeout(work, opt.timeout || TIMEOUT, opt.signal);
  }
  /* the tree height at one point (the long-press menu's Elevation here) */
  function at(la, lo) {
    var name = fileAt(la, lo); if (!name) return Promise.resolve(null);
    return image(name).then(function (im) {
      var bb = im.getBoundingBox(), c = Math.floor((lo - bb[0]) / (bb[2] - bb[0]) * im.getWidth()), r = Math.floor((bb[3] - la) / (bb[3] - bb[1]) * im.getHeight());
      return im.readRasters({ window: [c, r, c + 1, r + 1], samples: [0], interleave: false }).then(function (ras) { var v = ras[0][0]; return v === NODATA ? null : v / 100; });
    });
  }
  W.OSAP_CANOPY = {
    forGrid: forGrid, at: at, url: url, fileAt: fileAt, years: "2009–2020",
    label: "Meta / WRI global canopy height map (1 m, satellite pictures 2009–2020; median per ~28 m cell)",
    short: "Meta / WRI canopy height, imagery 2009–2020",
    attribution: 'Tree heights: <a href="https://registry.opendata.aws/dataforgood-fb-forests/" target="_blank" rel="noopener">Meta and World Resources Institute High Resolution Canopy Height Maps</a> (CC BY 4.0)'
  };
})();
