/* AXIOM OSAP · Find the place in a photo (rules "photoplace-v2", matcher in assets/osap-photoplace-lib.js, docs/PHOTO_PLACE.md).
   - Where: Point menu > "Find the place in a photo", Search (Find anything), and a button under a photo in Photo and video check.
   - Drop a photo in (or browse, or paste). OSAP first reads the position the camera saved, if the file still has one. Then:
     from above: it searches satellite imagery inside a box round the middle of the map, or inside an area drawn by hand with the Area
     tool's own lasso, polygon or square, for the place whose lines fit the photo. A drawn area is cut into overlapping pieces, searched
     from its middle outward; the bar for a match rises with the ground searched, because more spots give luck more chances;
     from the ground: it hands the photo to Skyline match (assets/osap-skyline.js), which needs visible hills.
   - The photo never leaves the device: it is read, shrunk and compared here, in workers. Only satellite tiles for the box are asked for,
     so the map host sees which area is searched, as it does when the map is moved there.
   - The answer is "strong match", "possible match" or "no match in this box", from an independent check of 24 pieces of the photo. It is
     a proposal: it says where the picture was taken, not when, by whom, or what happened there. Nothing is saved until the
     analyst presses "Save as a point".
   - "Match by eye" (rules photoplace-eye-v1) is for close-ups the search cannot place: look the site up by the name on the photo or in the
     news, size the photo from something of known length, turn and move the satellite picture beside it, and mark the same features on both.
     OSAP works out the turn, size and place from the marks and how far each mark misses where the others put it. The analyst decides.
     The typed name goes to the place search host (Photon); the list of named sites asks OpenStreetMap about the map area.
   - Works everywhere, active war zones included: the owner took that limit out on 29 Dec 2026, for this owner-only tool alone.
   - OWNER-ONLY (tools/locked.mjs "photoplace", docs/LOCKED_FEATURES.md): this file, the matcher and the worker go to the owner only.
   API: window.OSAP_PHOTOPLACE { open(o), close(), isOpen(), setFile(file), run(), state(), result(), eye } */
(function () {
  "use strict";
  if (typeof window === "undefined" || /[?&](watchscan|wopen)=/.test(location.search)) return;
  var W = window, D = document, Lf = W.L, map = W.__asapMap, LB = W.OSAP_PHOTOPLACE_LIB;
  if (!Lf || !map || !LB || W.OSAP_PHOTOPLACE) return;
  var RAD = Math.PI / 180, MAXPX = 900, MAXFILE = 60e6, WIDTHS = [100, 150, 200, 300, 400, 600, 1000], HEIGHTS = [30, 50, 75, 100, 150, 200, 300, 500, 1000], ANYW = [900, 600, 400, 270, 180, 120], ANYH = [100, 150, 65, 225, 340], BOXES = [1, 2, 4], MAXTILES = 420, MAXPIECES = 150, SECS = Math.round(135 / Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1))), NCOLOR = "#0b7285";
  var P = { width: 0, box: 2, height: 0 }, KEY = "osap-photoplace";
  try { var v0 = JSON.parse(localStorage.getItem(KEY) || "null"); if (v0) { if (v0.width === 0 || WIDTHS.indexOf(v0.width) >= 0) P.width = v0.width; if (BOXES.indexOf(v0.box) >= 0) P.box = v0.box; if (HEIGHTS.indexOf(v0.height) >= 0) P.height = v0.height; } } catch (e) {}
  var S = { photo: null, view: "above", covers: [], busy: false, prog: 0, stage: "", err: "", res: null, sel: 0, run: 0, note: "", mode: "auto", area: false, drawing: false, per: 0, cam: null, line: false, flat: null }, el = null, lay = Lf.layerGroup(), PANE = "pplacepane", boxLay = Lf.layerGroup();
  /* its own pane: a QA screenshot or map picture leaves owner-only panes out (LOCKED_PANES in assets/osap-tier.js) */
  map.createPane(PANE); map.getPane(PANE).style.zIndex = 645;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (e) {} }
  function mgrs(la, lo) { try { return W.OSAP_GEO && W.OSAP_GEO.mgrs ? W.OSAP_GEO.mgrs(la, lo, 4) : ""; } catch (e) { return ""; } }

  /* ---------- the photo ---------- */
  function setFile(f) {
    if (!f) return Promise.resolve(false);
    stop(); wipe();
    if (!/^image\//.test(f.type || "") && !/\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(f.name || "")) { S.err = "That is not a picture. Drop a JPEG, PNG or WebP photo."; paint(); return Promise.resolve(false); }
    if (f.size > MAXFILE) { S.err = "That file is over 60 MB. Save a smaller copy and drop that."; paint(); return Promise.resolve(false); }
    var run = ++S.run; S.err = ""; S.stage = "Reading the photo…"; paint();
    return f.arrayBuffer().then(function (buf) {
      var C = W.OSAP_PHOTOCHECK && W.OSAP_PHOTOCHECK.core, meta = null;
      try { meta = C && C.readMeta ? C.readMeta(buf) : null; } catch (e) {}
      var url = URL.createObjectURL(f), im = new Image();
      var dig = W.crypto && W.crypto.subtle ? W.crypto.subtle.digest("SHA-256", buf).then(function (h) { return Array.prototype.map.call(new Uint8Array(h), function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }).catch(function () { return ""; }) : Promise.resolve("");
      return Promise.all([dig, new Promise(function (ok, no) { im.onload = ok; im.onerror = function () { no(new Error("this browser cannot open that picture format (HEIC photos: save a JPEG copy first)")); }; im.src = url; })]).then(function (r) {
        if (run !== S.run) { URL.revokeObjectURL(url); return false; }
        var k = Math.min(1, MAXPX / Math.max(im.naturalWidth, im.naturalHeight)), cv = D.createElement("canvas");
        cv.width = Math.max(1, Math.round(im.naturalWidth * k)); cv.height = Math.max(1, Math.round(im.naturalHeight * k));
        cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height);
        S.photo = { url: url, name: String(f.name || "photo").slice(0, 120), sha: r[0], cv: cv, w: cv.width, h: cv.height, gps: meta && meta.gps && isFinite(meta.gps.lat) && isFinite(meta.gps.lon) ? meta.gps : null };
        S.cam = camNew(meta && meta.f35); S.photo.lens = S.cam.from ? meta.f35 * Math.hypot(cv.width, cv.height) / 43.27 : 0;
        S.stage = ""; if (Math.min(cv.width, cv.height) < 120) S.err = "This picture is very small. A match needs at least about 200 pixels across.";
        paint(); return true;
      });
    }).catch(function (e) { if (run !== S.run) return false; S.stage = ""; S.err = "Could not read the photo: " + (e && e.message || e); paint(); return false; });
  }
  function wipe() { if (S.photo && S.photo.url) try { URL.revokeObjectURL(S.photo.url); } catch (e) {} S.photo = null; S.covers = []; S.res = null; S.sel = 0; S.err = ""; S.note = ""; S.cam = camNew(); S.line = false; S.flat = null; eyeReset(); sgReset(); lay.clearLayers(); }
  function grey(cv) {
    var d = cv.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, cv.width, cv.height).data, o = new Float32Array(cv.width * cv.height);
    for (var i = 0; i < o.length; i++) o[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    return { d: o, w: cv.width, h: cv.height };
  }
  function holeOf() {
    if (!S.covers.length) return null;
    var p = S.photo, h = new Uint8Array(p.w * p.h);
    S.covers.forEach(function (c) { for (var y = Math.floor(c[1] * p.h); y < Math.ceil(c[3] * p.h) && y < p.h; y++) for (var x = Math.floor(c[0] * p.w); x < Math.ceil(c[2] * p.w) && x < p.w; x++) h[y * p.w + x] = 1; });
    return h;
  }

  /* ---------- a slanted photo: the camera, and the ground laid out as seen from above ---------- */
  function camNew(f35) { var f = f35 > 8 && f35 < 400 ? f35 : 0, p = S.photo, a = p ? Math.max(p.w, p.h) / Math.hypot(p.w, p.h) : 0.8; return { tilt: 30, roll: 0, fov: f ? Math.max(15, Math.min(110, Math.round(2 * Math.atan(a * 43.27 / 2 / f) / RAD))) : 70, from: f ? "file" : "", how: "" }; }
  function slant() { return S.view === "slant"; }
  function camOf() { var p = S.photo, c = S.cam; var f = Math.max(p.w, p.h) / 2 / Math.tan(c.fov * RAD / 2); return { f: f, tilt: c.tilt, roll: c.roll, far: LB.reach(c.tilt, f, p.h) }; }
  /* { cv (transparent where there is no ground), w, h, d, hole, across, at, from } or null when the camera sees no ground */
  function flatNow() {
    if (!S.photo) return null; var c = camOf(), key = JSON.stringify([c, S.covers]); if (S.flat && S.flat.key === key) return S.flat.q;
    var d = S.photo.cv.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, S.photo.w, S.photo.h).data, n = S.photo.w * S.photo.h, hole = holeOf(), ch = [0, 1, 2].map(function (k) { var o = new Float32Array(n); for (var i = 0; i < n; i++) o[i] = d[i * 4 + k]; return LB.flatten({ d: o, w: S.photo.w, h: S.photo.h }, c, hole); }), q = ch[0];
    if (q) {
      var cv = D.createElement("canvas"), g, im; cv.width = q.w; cv.height = q.h; g = cv.getContext("2d"); im = g.createImageData(q.w, q.h); q = { w: q.w, h: q.h, hole: q.hole, across: q.across, at: q.at, from: q.from, eye: q.eye, d: new Float32Array(q.w * q.h), cv: cv };
      for (var i = 0; i < q.d.length; i++) { q.d[i] = 0.299 * ch[0].d[i] + 0.587 * ch[1].d[i] + 0.114 * ch[2].d[i]; for (var k = 0; k < 3; k++) im.data[i * 4 + k] = ch[k].d[i]; im.data[i * 4 + 3] = q.hole[i] ? 0 : 255; } g.putImageData(im, 0, 0);
    }
    S.flat = { key: key, q: q }; return q;
  }
  function camSet() { S.res = null; S.err = ""; E.pairs = []; E.pend = null; E.fit = null; lay.clearLayers(); }
  /* the horizon drawn on the photo, ends as shares of its width and height */
  function horizonAt(a, b) {
    var p = S.photo, h = LB.horizon([a[0] * p.w, a[1] * p.h], [b[0] * p.w, b[1] * p.h], p.w, p.h, camOf().f); S.line = false; camSet();
    if (h.tilt < 3) S.err = "That line leaves the camera looking level or up, so there is too little ground to lay out. The horizon is where flat land would meet the sky, usually above the middle of the photo."; else { S.cam.tilt = Math.min(85, Math.round(h.tilt * 2) / 2); S.cam.roll = Math.max(-25, Math.min(25, Math.round(h.roll * 2) / 2)); S.cam.how = "horizon marked"; } paint();
  }
  /* where the horizon lies on the photo now: [left y, right y] as shares of the height */
  function horizonNow() { var p = S.photo, c = camOf(), t = Math.tan(c.tilt * RAD) * c.f, r = c.roll * RAD; return [0, p.w].map(function (x) { return ((p.h - 1) / 2 - t / Math.cos(r) + (x - p.w / 2) * Math.tan(r)) / p.h; }); }
  /* what "Match by eye" works on: the photo, or the ground laid flat */
  function eyePic() { return slant() ? flatNow() || S.photo : S.photo; }
  /* ground widths to try: the photo's own, or the laid-out ground's for each camera height */
  function widths() { if (!slant()) return P.width ? [P.width] : ANYW; var q = flatNow(); return q ? (P.height ? [P.height] : ANYH).map(function (h) { return Math.round(q.across * h); }) : []; }
  function guess(w) { return slant() ? "Camera about " + Math.round(w / flatNow().across) + " m up" : "Photo about " + w + " m across"; }
  /* trying many sizes gives luck more chances than the grades were tested with (3 widths, or 1 camera height), so the bars rise by the log of it */
  function loose() { return given() ? 0 : Math.log(slant() ? ANYH.length : ANYW.length / 3) / Math.LN10; }
  function bar0() { return (slant() ? LB.CAM.possible : LB.GRADE.possible) + loose(); }
  function given() { return slant() ? P.height : P.width; }

  /* ---------- the satellite picture ---------- */
  function wx(lon, n) { return (lon + 180) / 360 * n; }
  function wy(lat, n) { var s = Math.sin(lat * RAD); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n; }
  function lonOf(x, n) { return x / n * 360 - 180; }
  function latOf(y, n) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) / RAD; }
  function zoomFor(lat, mpp) { return Math.max(10, Math.min(19, Math.ceil(Math.log(156543.034 * Math.cos(lat * RAD) / mpp) / Math.LN2 - 0.15))); }
  /* the box (km a side) round a centre as a canvas at tile zoom z. blankTile=false makes the host answer 404 where it has no picture that sharp */
  function mosaic(c, km, z, sig, tick) {
    var u = W.OSAP_ESRI ? W.OSAP_ESRI("World_Imagery") : ""; if (!u) return Promise.reject(new Error("no satellite imagery is set up in this version"));
    var n = 256 * Math.pow(2, z), half = km * 500 / (156543.034 * Math.cos(c.lat * RAD) / Math.pow(2, z)), cx = wx(c.lng, n), cy = wy(c.lat, n);
    var x0 = Math.round(cx - half), y0 = Math.round(cy - half), size = Math.round(half * 2), cv = D.createElement("canvas"), todo = [], got = 0, miss = 0;
    cv.width = cv.height = size; var g = cv.getContext("2d", { willReadFrequently: true });
    for (var ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + size - 1) / 256); ty++) for (var tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + size - 1) / 256); tx++) todo.push([tx, ty]);
    var all = todo.length; if (all > MAXTILES) return Promise.reject(new Error("that box needs too many map tiles (" + all + ")"));
    function one() {
      var t = todo.shift(); if (!t) return Promise.resolve();
      var side = Math.pow(2, z), a = u.replace("{z}", z).replace("{y}", t[1]).replace("{x}", ((t[0] % side) + side) % side); a += (a.indexOf("?") < 0 ? "?" : "&") + "blankTile=false";
      return fetch(a, sig ? { signal: sig } : {}).then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.blob(); }).then(function (b) { return createImageBitmap(b); })
        .then(function (b) { g.drawImage(b, t[0] * 256 - x0, t[1] * 256 - y0); if (b.close) b.close(); }, function (e) { if (e && e.name === "AbortError") throw e; miss++; })
        .then(function () { got++; if (tick) tick(got / all); return one(); });
    }
    return Promise.all([one(), one(), one(), one(), one(), one(), one(), one()]).then(function () {
      return { cv: cv, x0: x0, y0: y0, n: n, z: z, size: size, miss: miss / all, mpp: 156543.034 * Math.cos(c.lat * RAD) / Math.pow(2, z) };
    });
  }
  /* the sharpest zoom at or under z that has pictures for at least 9 in 10 tiles */
  function sharpest(c, km, z, sig, tick) { return mosaic(c, km, z, sig, tick).then(function (m) { return m.miss <= 0.1 ? m : z > 13 ? sharpest(c, km, z - 1, sig, tick) : Promise.reject(new Error("no satellite picture answered for this box (" + Math.round(m.miss * 100) + "% of the tiles are missing)")); }); }

  /* ---------- workers ---------- */
  var POOL = [], RID = 0;
  function killPool() { POOL.forEach(function (w) { try { w.terminate(); } catch (e) {} }); POOL = []; }
  function job(kind, jobs, tick) {
    killPool(); var part = jobs.map(function () { return 0; });
    return Promise.all(jobs.map(function (j, i) {
      return new Promise(function (ok, no) {
        var w = new Worker("assets/osap-photoplace-worker.js"), id = ++RID; POOL.push(w);
        w.onmessage = function (e) { var m = e.data || {}; if (m.id !== id) return; if (m.p != null) { part[i] = m.p; tick(part.reduce(function (a, b) { return a + b; }, 0) / part.length); } else if (m.error) no(new Error(m.error)); else ok(m.res); };
        w.onerror = function () { no(new Error("the matcher did not start")); };
        w.postMessage({ id: id, kind: kind, job: j });
      });
    })).then(function (r) { killPool(); return [].concat.apply([], r); }, function (e) { killPool(); throw e; });
  }
  function deal(list, n) { var o = []; for (var i = 0; i < n; i++) o.push([]); list.forEach(function (x, i) { o[i % n].push(x); }); return o.filter(function (x) { return x.length; }); }

  /* ---------- the search ---------- */
  function setP(stage, p) { S.stage = stage; S.prog = p; paintProg(); }
  /* one width guess: tiles, coarse search, fine search, grade */
  function pass(c, width, run, sig, from, to, side, pre) {
    var km = side || P.box, mpp1 = width / LB.WORK, mpp2 = mpp1 / 2, raw = grey(S.photo.cv), rawHole = holeOf(), fl = slant() ? flatNow() : null, cam = fl ? camOf() : null, ph = fl ? { d: fl.d, w: fl.w, h: fl.h } : raw, hole = fl ? fl.hole : rawHole, n = Math.max(1, Math.min(side ? 8 : 4, (navigator.hardwareConcurrency || 4) - 1)), at = function (f) { return from + (to - from) * f; }, lab = pre || guess(width) + ": ";
    if (km * 1000 / mpp1 > LB.MAXN) return Promise.reject(new Error("a photo this small needs a smaller box"));
    if (km * 1000 < width * 1.6) return Promise.reject(new Error("the box is too small for a photo covering " + width + " m: pick a bigger box"));
    setP(lab + "getting satellite pictures…", at(0));
    return sharpest(c, km, zoomFor(c.lat, mpp2), sig, function (f) { setP(lab + "getting satellite pictures…", at(f * 0.1)); }).then(function (M) {
      if (run !== S.run) throw new Error("stopped");
      var full = grey(M.cv), A = LB.resize(full, M.mpp / mpp1), B = LB.resize(full, M.mpp / mpp2), k1 = A.w / M.size, k2 = B.w / M.size;
      return job("coarse", deal(LB.turns(), n).map(function (t) { return { map: A, photo: ph, hole: hole, mpp: M.mpp / k1, width: width, turns: t, scales: LB.SCALES }; }), function (f) { setP(lab + "trying every turn and size…", at(0.1 + f * 0.65)); }).then(function (co) {
        if (run !== S.run) throw new Error("stopped");
        var top = LB.merge(co, 10, 60).map(function (q) { return { x: q.x * k2 / k1, y: q.y * k2 / k1, scale: q.scale, rot: q.rot }; });
        if (!top.length) throw new Error("nothing in the photo to compare: too few clear lines");
        return job("fine", deal(top, n).map(function (t) { return { map: B, photo: raw, hole: rawHole, cam: cam, top: Math.ceil(LB.CAM.top / n), mpp: M.mpp / k2, width: width, cands: t }; }), function (f) { setP(lab + "checking the best places…", at(0.75 + f * 0.25)); });
      }).then(function (fi) {
        var r = LB.rank(fi, 20, loose()); r.width = width; r.M = M; r.sharp = +(M.mpp).toFixed(2);
        r.list = r.list.slice(0, side ? 5 : 3).map(function (q) { return place(q, k2, M, width); }); return r;
      });
    });
  }
  function place(q, k2, M, width) {
    if (q.cam) return placeSlant(q, k2, M, width);
    var X = M.x0 + (q.x + 0.5) / k2, Y = M.y0 + (q.y + 0.5) / k2, w = width * q.scale, a = w / 2 / M.mpp, b = a * S.photo.h / S.photo.w, cs = Math.cos(q.rot * RAD), sn = Math.sin(q.rot * RAD);
    var ring = [[-a, -b], [a, -b], [a, b], [-a, b]].map(function (p) { return [latOf(Y + p[0] * sn + p[1] * cs, M.n), lonOf(X + p[0] * cs - p[1] * sn, M.n)]; });
    return { lat: +latOf(Y, M.n).toFixed(6), lon: +lonOf(X, M.n).toFixed(6), rot: q.rot, width: Math.round(w), agree: q.agree, of: q.of, odds: q.odds, fit: q.s, score: q.score, gap: q.gap, pieces: q.pieces, ring: ring, px: X - M.x0, py: Y - M.y0, M: M };
  }
  /* a slanted photo: the ring is the ground it shows, lat and lon the middle of that ground, eye the spot under the camera */
  function placeSlant(q, k2, M, width) {
    var p = S.photo, F = LB.flatten(grey(p.cv), q.cam), w = width * q.scale, k = w / F.w / M.mpp, X = M.x0 + (q.x + 0.5) / k2, Y = M.y0 + (q.y + 0.5) / k2, cs = Math.cos(q.rot * RAD) * k, sn = Math.sin(q.rot * RAD) * k, ring = [], i, v, a;
    function px(z) { var x = z[0] - (F.w - 1) / 2, y = z[1] - (F.h - 1) / 2; return [X + x * cs - y * sn, Y + x * sn + y * cs]; } function ll(z) { var t = px(z); return [latOf(t[1], M.n), lonOf(t[0], M.n)]; }
    for (i = 0; i <= 12; i++) for (v = 0, a = null; v < p.h && !a; v += 2) { a = F.at(i / 12 * (p.w - 1), v); if (a) ring.push(ll(a)); }
    [p.w - 1, 0].forEach(function (u) { a = F.at(u, p.h - 1); if (a) ring.push(ll(a)); });
    var m = F.w / F.across, e = ll([(F.w - 1) / 2 + F.eye[0] * m, (F.h - 1) / 2 - F.eye[1] * m]);
    return { lat: +latOf(Y, M.n).toFixed(6), lon: +lonOf(X, M.n).toFixed(6), rot: q.rot, width: Math.round(w), agree: q.agree, of: q.of, odds: q.odds, fit: q.s, score: q.score, gap: q.gap, pieces: q.pieces, ring: ring, M: M, cam: q.cam, height: q.height, eye: { lat: +e[0].toFixed(6), lon: +e[1].toFixed(6) },
      /* photo pixel -> pixel of the satellite picture, and the middle of piece i on the photo */
      sat: function (u, v) { var z = F.at(u, v); if (!z) return null; z = px(z); return [z[0] - M.x0, z[1] - M.y0]; }, mid: function (i) { return F.from((i % 6 + 0.5) / 6 * F.w - 0.5, ((i / 6 | 0) + 0.5) / 4 * F.h - 0.5); } };
  }
  /* ---------- the drawn area ---------- */
  function ringNow() { var A = W.TSAP && W.TSAP.areaApi, a = A && A.area ? A.area() : null; if (!a || a.length < 3) return null; var m = 0; a.forEach(function (p) { m += p[1] / a.length; }); m = 360 * Math.round(m / 360); return a.map(function (p) { return [p[0], p[1] - m]; }); }
  function km2(ring) { try { return W.OSAP_GEO.area(ring) / 1e6; } catch (e) { return 0; } }
  function kmText(v) { return v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString("en-US"); }
  function minText(s) { return s < 90 ? "about a minute" : s < 5400 ? "about " + Math.round(s / 60) + " minutes" : "about " + (s / 3600).toFixed(1) + " hours"; }
  /* what a search of the drawn area takes: the widths to try and the pieces for each. big: more than one search may hold */
  function plan() {
    var ring = ringNow(); if (!ring) return null;
    var o = { ring: ring, km2: km2(ring), n: 0, big: false, passes: [] };
    widths().forEach(function (w) { var z = LB.pieceOf(w), l = LB.cells(ring, z.step, MAXPIECES); o.passes.push({ width: w, side: z.side / 1000, cells: l }); o.n += l.length; });
    o.big = o.n > MAXPIECES; if (o.big && !given() && !slant()) o.only = [600, 1000].filter(function (w) { return LB.cells(ring, LB.pieceOf(w).step, MAXPIECES).length <= MAXPIECES; })[0]; o.secs = o.n * (S.per || SECS); return o;
  }
  function draw(k) {
    if (!W.OSAP_ATAK || !W.OSAP_ATAK.areaPick) return; stop(); S.res = null; S.err = ""; lay.clearLayers(); boxLay.clearLayers();
    var before = JSON.stringify(ringNow()), box = map.getContainer(), full = !(W.OSAP_SPLIT && W.OSAP_SPLIT.on()), was = !full && W.OSAP_SPLIT.stop(el); W.OSAP_ATAK.areaPick(k);
    if (!box.classList.contains("area-drawing")) { S.err = "The drawing tool did not start. Use Area in the toolbar, then come back here."; paint(); return; }
    S.drawing = k; paint(); if (full) el.hidden = true; else if (W.innerWidth <= 700) W.OSAP_SPLIT.stop(el, "min");
    /* the class goes when the drawing is finished or cancelled */
    var mo = new MutationObserver(function () {
      if (box.classList.contains("area-drawing")) return; mo.disconnect(); if (!S.drawing) return; S.drawing = false; S.drew = Date.now(); el.hidden = false; if (was) W.OSAP_SPLIT.stop(el, was);
      if (JSON.stringify(ringNow()) !== before) S.area = true; paint();
    });
    mo.observe(box, { attributes: true, attributeFilter: ["class"] });
  }
  function far(a, b) { return map.distance([a.lat, a.lon], [b.lat, b.lon]); }
  /* one width over every piece of the drawn area: the best few places of all pieces, ranked together */
  function sweep(pl, w, id, sig, base) {
    var best = [], miss = 0, n = pl.cells.length, i = 0, extra = Math.max(0, Math.log(base.km2 / 16) / Math.LN10), last = null, why = "";
    function next() {
      if (id !== S.run) throw new Error("stopped");
      if (i >= n || (S.halt && last)) return end();
      var c = pl.cells[i++], t = Date.now(), left = (base.n - base.done) * (S.per || SECS); S.cell = { lat: c.lat, lng: c.lng, km: pl.side }; drawBox();
      return pass(c, w, id, sig, base.done / base.n, (base.done + 1) / base.n, pl.side, guess(w) + ", piece " + i + " of " + n + " (" + minText(left) + " left): ").then(function (r) {
        S.per = S.per ? S.per * 0.7 + (Date.now() - t) / 1000 * 0.3 : (Date.now() - t) / 1000; last = r;
        /* a place counts when the photo's middle is inside the line, or within half a photo of it */
        best = best.concat(r.list.filter(function (q) { return near(base.ring, q, w / 2); })).sort(function (a, b) { return b.score - a.score || b.fit - a.fit; });
        var keep = []; best.forEach(function (q) { if (keep.length < 4 && !keep.some(function (o) { return far(o, q) <= w * 0.1; })) keep.push(q); }); best = keep; S.part = true;
      }, function (e) { if (id !== S.run || (e && e.name === "AbortError")) throw e; miss++; why = e && e.message || String(e); }).then(function () { base.done++; return next(); });
    }
    function end() {
      if (!last) throw new Error(why || "no piece could be searched");
      var r = LB.rank(best.map(function (q, k) { q.x = k * 1e6; q.y = 0; q.s = q.fit; return q; }), 1, extra + loose()); r.list = r.list.slice(0, 3); r.width = w; r.M = r.list[0] ? r.list[0].M : last.M; r.sharp = +(r.M.mpp).toFixed(2); r.bar = bar0() + extra; r.missed = miss; r.pieces = n; if (S.halt && i < n) { r.cut = true; if (r.grade === "strong") r.grade = "possible"; } if (miss) r.why = why; return r;
    }
    return Promise.resolve().then(next);
  }
  function near(ring, q, m) {
    if (LB.inside(ring, q.lat, q.lon)) return true; var a = m / 111195, b = a / Math.cos(q.lat * RAD);
    for (var i = 0; i < 16; i++) if (LB.inside(ring, q.lat + a * Math.sin(i * Math.PI / 8), q.lon + b * Math.cos(i * Math.PI / 8))) return true; return false;
  }
  function run() {
    if (!S.photo || S.busy) return Promise.resolve(null);
    var area = S.area ? plan() : null; if (S.area && !area) { S.area = false; paint(); return Promise.resolve(null); }
    if (area && area.big) { S.err = tooBig(area); paint(); return Promise.resolve(null); }
    if (slant() && !flatNow()) { S.err = "At this tilt the photo shows no ground. Mark the horizon or move Tilt."; paint(); return Promise.resolve(null); }
    if (area) area.done = 0; S.halt = false;
    var c = map.getCenter(); S.res = null; S.cell = null; S.part = false; S.err = ""; S.note = ""; lay.clearLayers();
    var id = ++S.run, ac = typeof AbortController === "function" ? new AbortController() : null, t0 = Date.now();
    var list = area ? area.passes.map(function (p) { return p.width; }) : widths().filter(function (w) { return given() || P.box * 1000 / (w / LB.WORK) <= LB.MAXN && P.box * 1000 >= w * 1.6; }), best = null, i = 0, fails = [];
    S.ac = ac; S.busy = true; S.prog = 0; S.stage = "Starting…"; paint();
    function next() {
      if (id !== S.run) throw new Error("stopped");
      if (i >= list.length || (best && (best.grade === "strong" || S.halt))) return best;
      var w = list[i], f = i / list.length; i++;
      return (area ? sweep(area.passes[i - 1], w, id, ac && ac.signal, area) : pass(c, w, id, ac && ac.signal, f, i / list.length)).then(function (r) { if (!best || (r.list[0] && r.list[0].score > (best.list[0] ? best.list[0].score : 0))) best = r; if (r.missed) fails.push(r.missed + " of " + r.pieces + " pieces (" + guess(w) + "; " + r.why + ")"); }, function (e) { if (id !== S.run || (e && e.name === "AbortError")) throw e; fails.push(guess(w) + ": " + (e && e.message || e)); }).then(next);
    }
    return Promise.resolve().then(next).then(function (r) {
      if (id !== S.run) return null;
      if (!r) throw new Error(fails.join("; ") || "no answer");
      S.busy = false; S.stage = "";
      r.tried = list.slice(0, i); r.fails = fails; r.box = area ? 0 : P.box; r.area = area ? { km2: +area.km2.toFixed(2), ring: area.ring, pieces: area.done, of: area.n, cut: area.done < area.n && S.halt } : null; r.centre = [+c.lat.toFixed(5), +c.lng.toFixed(5)]; r.secs = Math.round((Date.now() - t0) / 1000);
      r.leads = r.grade === "none" ? r.list.slice() : []; if (r.grade === "none") r.shown = []; else r.shown = r.grade === "strong" ? r.list.slice(0, 1) : r.list.filter(function (q) { return q.score >= (r.bar || bar0()); });
      r.record = { rules: slant() ? LB.CAM.rules : LB.RULES, made: new Date().toISOString(), photo: { name: S.photo.name, sha256: S.photo.sha, position_in_file: S.photo.gps ? { lat: S.photo.gps.lat, lon: S.photo.gps.lon } : null }, inputs: { area_drawn: r.area ? { km2: r.area.km2, pieces_searched: r.area.pieces, pieces_planned: r.area.of, stopped_early: r.area.cut, line: r.area.ring } : null, box_km: r.area ? null : r.box, centre: r.area ? null : r.centre, odds_needed: +(r.bar || bar0()).toFixed(2), width_m: slant() ? undefined : P.width || "not given", camera: slant() ? { tilt_below_level_deg: S.cam.tilt, lean_deg: S.cam.roll, view_deg: S.cam.fov, height_m: P.height || "not given", tilt_from: S.cam.how || "set by hand" } : undefined, widths_tried: r.tried, parts_covered: S.covers.length },
        imagery: "Esri World Imagery, zoom " + r.M.z + " (" + r.sharp + " m a pixel); its date is in Image date", answer: r.grade === "strong" ? "strong match" : r.grade === "possible" ? "possible match" : "no match in this " + (r.area ? "area" : "box"),
        proposals: r.shown.map(function (q) { return { lat: q.lat, lon: q.lon, mgrs: mgrs(q.lat, q.lon), top_of_photo_points_deg: Math.round(q.rot * 10) / 10, ground_width_m: q.width, camera_spot: q.eye ? { lat: q.eye.lat, lon: q.eye.lon, height_m: Math.round(q.height), tilt_below_level_deg: +q.cam.tilt.toFixed(1), note: "worked out from the tilt, rougher than the ground" } : undefined, fit_over_next_best: q.gap == null ? undefined : +Math.pow(10, q.gap).toFixed(2), pieces_agree: q.agree + " of " + q.of, by_luck_1_in: Math.round(Math.pow(10, Math.min(12, q.odds))) }; }), spots_to_compare_not_matches: r.leads.map(function (q) { return { lat: q.lat, lon: q.lon, pieces_agree: q.agree + " of " + q.of }; }), not_finished: fails, status: "proposal, not verified" };
      S.res = r; S.sel = 0; paint(); drawMap(true); return r.record;
    }).catch(function (e) { if (id !== S.run) return null; S.busy = false; S.stage = ""; S.err = "Could not finish: " + (e && e.message || e); paint(); return null; });
  }
  function stop() { S.run++; if (S.ac) try { S.ac.abort(); } catch (e) {} killPool(); S.busy = false; S.stage = ""; S.cell = null; }

  /* ---------- match by eye ---------- */
  var E = null, CLUE = { q: "", list: null, msg: "", seq: 0 };
  var KNOWN = [["car", "Car", 4.6], ["truck", "Army truck", 8], ["bus", "Bus or large truck", 12], ["c20", "20 ft container", 6.1], ["c40", "40 ft container", 12.2], ["lane", "Road, two lanes wide", 7], ["track", "Railway track gauge", 1.44]];
  var SG = null;                                                                     /* suggestions read in for this photo */
  function sgReset() { SG = { text: "", err: "", got: null, at: -1, out: [] }; }
  sgReset();
  function onGround() { return S.view === "ground"; }
  function eyeReset() { E = { width: 60, rot: 0, X: null, Y: null, M: null, load: false, err: "", pairs: [], pend: null, tool: "mark", known: "car", over: 0, fit: null, seq: E ? E.seq + 1 : 1 }; }
  eyeReset();
  function M0(lat) { return 40075016.686 * Math.cos(lat * RAD); }                         /* metres round the Earth at that latitude */
  function eLat() { return latOf(E.Y, 1); }
  function eyeAt(lat, lon, o) { E.X = wx(lon, 1); E.Y = wy(lat, 1); if (o) { if (o.width) E.width = o.width; if (o.rot != null) E.rot = o.rot; } return eyeLoad(); }
  /* satellite pictures round the middle of the view, sharp enough for its width; asked again when the view nears their edge */
  function eyeLoad() {
    var lat = eLat(), c = { lat: lat, lng: lonOf(E.X, 1) }, km = Math.min(4, Math.max(0.4, E.width * 4 / 1000)), id = ++E.seq, me = E; E.err = "";
    E.load = true; if (S.mode === "eye") paint();
    return sharpest(c, km, zoomFor(lat, E.width / 500), null).then(function (M) { if (me !== E || id !== E.seq) return false; E.M = M; E.km = km; E.load = false; paint(); return true; }, function (e) { if (me !== E || id !== E.seq) return false; E.load = false; E.err = "Satellite pictures did not load: " + (e && e.message || e); paint(); return false; });
  }
  function eyeNear() { if (!E.M || E.load) return; var M = E.M, k = M.n, far = Math.max(Math.abs(E.X * k - M.x0 - M.size / 2), Math.abs(E.Y * k - M.y0 - M.size / 2)); if (far > M.size * 0.36 || E.width > E.km * 500 || (E.width < E.km * 120 && M.z < 19 && E.km > 0.4)) eyeLoad(); }
  function eyeFit() {
    E.fit = null; S.note = ""; if (SG.out[SG.at]) SG.out[SG.at].said = ""; if (E.pairs.length < 2) return; var o = E.pairs[0].b, k = M0(latOf(o[1], 1)), p = eyePic();
    var ps = E.pairs.map(function (q) { return { a: [q.a[0] * p.w, q.a[1] * p.h], b: [(q.b[0] - o[0]) * k, (q.b[1] - o[1]) * k] }; }), f = onGround() ? LB.stand(ps, p.w, p.h, p.lens) : LB.eye(ps, p.w, p.h);
    if (onGround()) {
      E.fit = f; if (!f.at) return; f.X = o[0] + f.at[0] / k; f.Y = o[1] + f.at[1] / k; f.lat = +latOf(f.Y, 1).toFixed(6); f.lon = +lonOf(f.X, 1).toFixed(6); f.near = Math.max(3, Math.ceil(f.off * 1.5));
      f.ring = [[f.lat, f.lon]].concat([-0.5, 0.5].map(function (e) { var a = (f.rot + e * f.view) * RAD, d = f.far * 1.4; return ll([f.at[0] + Math.sin(a) * d, f.at[1] - Math.cos(a) * d]); })); return;
    }
    if (!f.centre) return;
    function ll(q) { return [latOf(o[1] + q[1] / k, 1), lonOf(o[0] + q[0] / k, 1)]; }
    f.X = o[0] + f.centre[0] / k; f.Y = o[1] + f.centre[1] / k; f.lat = +latOf(f.Y, 1).toFixed(6); f.lon = +lonOf(f.X, 1).toFixed(6);
    f.ring = [[0, 0], [p.w, 0], [p.w, p.h], [0, p.h]].map(function (q) { return ll(f.at(q)); }); E.fit = f;
  }
  function eyeText(f) {
    var n = E.pairs.length, ST = LB.STAND;
    if (onGround()) {
      if (!f || f.why === "few") return "<b>Not enough yet.</b> " + (n ? n + " marked. " : "") + "Mark at least " + ST.few + " upright edges, spread across the photo; " + ST.many + " or more is better.";
      if (f.why === "miss") return "<b>The marks do not fit together.</b> " + (f.worst < 1e4 ? "The worst is " + f.worst.toFixed(1) + " m to the side of where the others put it; the limit is " + f.limit.toFixed(1) + " m. " : "") + "Either a mark is off, or this is not the place.";
      if (f.why === "narrow") return "<b>The marks are too close together.</b> Add edges nearer the left and right sides of the photo.";
      if (f.why === "two") return "<b>Two different spots fit these marks.</b> Mark another edge, nearer or farther away than the rest.";
      if (f.why === "loose") return "<b>The marks fit, but they do not pin the spot down.</b> It moves by up to " + Math.round(f.off) + " m when one mark is left out. Add edges at different distances.";
      if (f.why === "alike") return "<b>Possible.</b> The camera stood within about " + f.near + " m of this spot, if this is the right street. But OSAP moved the corners about, as if the houses were wider or narrower, and " + Math.round(f.alike * 100) + " percent of those made-up streets fit as well. So the fit does not prove the street. Check house fronts, signs and roofs, or mark corners off the street line, such as a side street.";
      return (f.why === "good" ? "<b>Good lead.</b> " : "<b>Possible.</b> ") + "The camera stood within about " + f.near + " m of this spot, if the marks are right. " + f.n + " edges fit within " + f.worst.toFixed(1) + " m. " + (f.why === "good" ? "" : ST.many + " or more would make it firmer. ") + "Check that no nearby street has the same layout.";
    }
    if (!f || f.why === "few") return "<b>Not enough yet.</b> " + (n ? n + " marked. " : "") + "Mark at least " + LB.EYE.few + " features, spread over the photo; " + LB.EYE.many + " or more is better.";
    if (f.why === "miss") return "<b>The marks do not fit together.</b> The worst is " + f.worst.toFixed(1) + " m from where the others put it; the limit is " + f.limit.toFixed(1) + " m. Either a mark is off, or this is not the place.";
    if (f.why === "narrow") return "<b>The marks are too close together.</b> Add features near the other edges of the photo.";
    return (f.why === "good" ? "<b>Good lead.</b> " : "<b>Possible.</b> ") + f.n + " features fit within " + f.worst.toFixed(1) + " m at one turn and size. " + (f.why === "good" ? "" : LB.EYE.many + " or more would make it firmer. ") + "Check that no neighboring building or street has the same layout.";
  }
  function eyeRecord() {
    var f = E.fit, p = S.photo; if (!f) return null;
    var g = SG.got && SG.got.places[SG.at], so = SG.out[SG.at], from = E.pairs.filter(function (q) { return q.from; }).length;
    var sug = g ? { rules: LB.SUGGEST.format, by: SG.got.by, place: g.name, why: g.why, how_sure_it_said: g.sure, position_it_gave: { lat: g.lat, lon: g.lon, within_m: g.within }, analyst: so.said || "not decided" } : undefined, who = from ? "marks suggested by " + SG.got.by + (from < E.pairs.length ? ", others by the analyst" : "") + ", fit measured by OSAP" : "analyst, by eye";
    var feats = E.pairs.map(function (q, i) { return { n: i + 1, what: q.name || "", photo_x: +q.a[0].toFixed(4), photo_y: +q.a[1].toFixed(4), lat: +latOf(q.b[1], 1).toFixed(7), lon: +lonOf(q.b[0], 1).toFixed(7), miss_m: f.miss[i] == null || !isFinite(f.miss[i]) ? null : +f.miss[i].toFixed(2), marked_by: q.from ? SG.got.by : "analyst" }; });
    if (onGround()) return { rules: LB.STAND.rules, made: new Date().toISOString(), photo: { name: p.name, sha256: p.sha, position_in_file: p.gps ? { lat: p.gps.lat, lon: p.gps.lon } : null }, clue_typed: CLUE.q || null, lens: p.lens ? "from the file" : "not in the file, worked out from the marks", imagery: E.M ? "Esri World Imagery, zoom " + E.M.z + " (" + E.M.mpp.toFixed(2) + " m a pixel); its date is in Image date" : "",
      answer: f.why === "good" ? "good lead" : f.why === "some" || f.why === "alike" ? "possible" : "not shown", why: f.why, camera_spot: f.grade === "none" ? null : { lat: f.lat, lon: f.lon, mgrs: mgrs(f.lat, f.lon), within_about_m: f.near, looking_deg: Math.round(f.rot), view_deg: Math.round(f.view) }, worst_miss_m: f.worst == null || !isFinite(f.worst) ? null : +f.worst.toFixed(2), limit_m: f.limit == null ? null : +f.limit.toFixed(2), other_layouts_that_fit: f.alike == null ? null : +f.alike.toFixed(2), features: feats, suggestion: sug, matched_by: who, status: "proposal, not verified" };
    return { rules: LB.EYE.rules, made: new Date().toISOString(), photo: { name: p.name, sha256: p.sha, position_in_file: p.gps ? { lat: p.gps.lat, lon: p.gps.lon } : null }, clue_typed: CLUE.q || null, laid_flat_with: slant() ? { tilt_below_level_deg: S.cam.tilt, lean_deg: S.cam.roll, view_deg: S.cam.fov } : undefined,
      imagery: E.M ? "Esri World Imagery, zoom " + E.M.z + " (" + E.M.mpp.toFixed(2) + " m a pixel); its date is in Image date" : "", answer: f.why === "good" ? "good lead" : f.why === "some" || f.why === "alike" ? "possible" : "not shown", why: f.why,
      place: f.grade === "none" ? null : { lat: f.lat, lon: f.lon, mgrs: mgrs(f.lat, f.lon), top_of_photo_points_deg: Math.round(f.rot * 10) / 10, ground_width_m: Math.round(f.width * 10) / 10 },
      worst_miss_m: f.worst == null ? null : +f.worst.toFixed(2), limit_m: +f.limit.toFixed(2),
      features: feats, suggestion: sug, matched_by: who, status: "proposal, not verified" };
  }
  /* view <-> ground: the view is as wide as E.width metres and turned so that its top points E.rot degrees */
  function vk(cv) { return cv.width / E.width * M0(eLat()); }
  function toView(cv, b) { var k = vk(cv), x = (b[0] - E.X) * k, y = (b[1] - E.Y) * k, c = Math.cos(E.rot * RAD), s = Math.sin(E.rot * RAD); return [cv.width / 2 + x * c + y * s, cv.height / 2 - x * s + y * c]; }
  function toGround(cv, v) { var k = vk(cv), x = v[0] - cv.width / 2, y = v[1] - cv.height / 2, c = Math.cos(E.rot * RAD), s = Math.sin(E.rot * RAD); return [E.X + (x * c - y * s) / k, E.Y + (x * s + y * c) / k]; }
  function dot(g, x, y, t, col, z) { g.save(); g.translate(x, y); g.scale(z, z); g.beginPath(); g.arc(0, 0, 2.5, 0, 7); g.fillStyle = col; g.fill(); g.lineWidth = 1.2; g.strokeStyle = "#111"; g.stroke(); g.beginPath(); g.moveTo(0, -3); g.lineTo(0, -8); g.stroke(); g.beginPath(); g.arc(0, -17, 9, 0, 7); g.fill(); g.stroke(); g.fillStyle = "#111"; g.font = "bold 12px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(t), 0, -16.5); g.restore(); }
  function eyeDraw(line) {
    var A = el && el.querySelector("[data-eye=photo]"), B = el && el.querySelector("[data-eye=sat]"); if (!A || !B) return; var p = eyePic(), w = A.width, h = A.height, z = w / (A.clientWidth || w), g = A.getContext("2d");
    g.clearRect(0, 0, w, h); g.drawImage(p.cv, 0, 0, w, h);
    E.pairs.forEach(function (q, i) { dot(g, q.a[0] * w, q.a[1] * h, i + 1, bad(i) ? "#ff8787" : "#ffd400", z); }); if (E.pend) dot(g, E.pend[0] * w, E.pend[1] * h, E.pairs.length + 1, "#74c0fc", z);
    if (line) { g.beginPath(); g.moveTo(line[0] * w, line[1] * h); g.lineTo(line[2] * w, line[3] * h); g.lineWidth = 3 * z; g.strokeStyle = "#74c0fc"; g.stroke(); }
    g = B.getContext("2d"); g.fillStyle = "#cfd6d9"; g.fillRect(0, 0, w, h);
    if (E.M) { var M = E.M, k = vk(B) / M.n; g.save(); g.translate(w / 2, h / 2); g.rotate(-E.rot * RAD); g.scale(k, k); g.imageSmoothingQuality = "high"; g.drawImage(M.cv, M.x0 - E.X * M.n, M.y0 - E.Y * M.n); g.restore(); }
    else { g.fillStyle = "#333"; g.font = 15 * z + "px sans-serif"; g.textAlign = "center"; g.fillText(E.load ? "Loading satellite pictures…" : "No satellite picture yet", w / 2, h / 2); }
    if (onGround() && E.fit && E.fit.grade !== "none") {
      var cs = toView(B, [E.fit.X, E.fit.Y]); g.save(); g.lineWidth = 2 * z; g.strokeStyle = "#d9480f"; g.fillStyle = "rgba(217,72,15,.12)"; g.beginPath(); g.moveTo(cs[0], cs[1]); E.fit.ring.slice(1).forEach(function (q) { var v = toView(B, [wx(q[1], 1), wy(q[0], 1)]); g.lineTo(v[0], v[1]); }); g.closePath(); g.fill(); g.stroke();
      g.beginPath(); g.arc(cs[0], cs[1], 7 * z, 0, 7); g.fillStyle = "#d9480f"; g.fill(); g.strokeStyle = "#fff"; g.stroke(); g.restore();
    }
    if (E.over > 0 && !onGround()) { var f = E.fit && E.fit.n >= 2 ? E.fit : { X: E.X, Y: E.Y, rot: E.rot, width: E.width }, c = toView(B, [f.X, f.Y]), q = f.width / E.width * w / p.w; g.save(); g.globalAlpha = E.over / 100; g.translate(c[0], c[1]); g.rotate((f.rot - E.rot) * RAD); g.scale(q, q); g.drawImage(p.cv, -p.w / 2, -p.h / 2); g.restore(); }
    E.pairs.forEach(function (q, i) { var v = toView(B, q.b); dot(g, v[0], v[1], i + 1, bad(i) ? "#ff8787" : "#ffd400", z); });
    function bad(i) { return E.fit && E.fit.miss[i] != null && E.fit.miss[i] > E.fit.limit; }
  }
  function eyeMark(which, v) {
    if (which === "photo") { E.pend = v; paint(); return true; }
    if (!E.pend || !E.M || E.pairs.length >= 20) return false;
    E.pairs.push({ a: E.pend, b: v, name: "", from: 0 }); E.pend = null; eyeFit(); paint(); drawMap(); return true;
  }
  /* clue: place search (the same host as the magnifying glass; GeoNames towns when it does not answer) */
  function getJ(u) { return fetch(u, W.AbortSignal && AbortSignal.timeout ? { signal: AbortSignal.timeout(12000) } : {}).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }); }
  function lookup(q) {
    q = String(q || "").trim().slice(0, 120); CLUE.q = q; if (q.length < 2) return Promise.resolve([]); var id = ++CLUE.seq, c = map.getCenter(); CLUE.list = null; CLUE.msg = "Looking it up…"; paint();
    return getJ("https://photon.komoot.io/api/?q=" + encodeURIComponent(q) + "&limit=8&lang=en&lat=" + c.lat.toFixed(1) + "&lon=" + Lf.Util.wrapNum(c.lng, [-180, 180], true).toFixed(1) + "&location_bias_scale=0.3").then(function (j) {
      return (j.features || []).map(function (f) { var p = f.properties || {}, xy = f.geometry && f.geometry.coordinates || []; return { name: p.name || p.street || p.city || "", sub: [String(p.osm_value || "").replace(/_/g, " "), p.city, p.country].filter(function (x) { return x && x !== "yes" && x !== p.name; }).join(", "), lat: +xy[1], lon: +xy[0] }; });
    }).catch(function () { return getJ("https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(q) + "&count=8&language=en&format=json").then(function (j) { return (j.results || []).map(function (g) { return { name: g.name, sub: [g.admin1, g.country].filter(Boolean).join(", "), lat: g.latitude, lon: g.longitude }; }); }); })
      .then(function (l) { return got(id, l, "Nothing found. Try the town first, then list the named sites there."); }, function () { return got(id, [], "The place search did not answer. Move the map there yourself, then press Use the middle of the map."); });
  }
  function got(id, l, none) { if (id !== CLUE.seq) return []; CLUE.list = l.filter(function (x) { return x.name && isFinite(x.lat) && isFinite(x.lon); }).slice(0, 30); CLUE.msg = CLUE.list.length ? "" : none; paint(); return CLUE.list; }
  /* named sites within 3 km of the middle of the map, the ones sharing a word with the clue first */
  function sites() {
    var c = map.getCenter(), a = "(around:3000," + c.lat.toFixed(4) + "," + Lf.Util.wrapNum(c.lng, [-180, 180], true).toFixed(4) + ")[name]", id = ++CLUE.seq; CLUE.list = null; CLUE.msg = "Asking OpenStreetMap for named sites…"; paint();
    var ql = "[out:json][timeout:25];(nwr" + ["[military]", "[landuse~\"^(military|industrial|port|harbour|depot|railway)$\"]", "[industrial]", "[waterway~\"^(dock|boatyard)$\"]", "[aeroway~\"^(aerodrome|hangar|terminal)$\"]", "[man_made~\"^(works|pier)$\"]", "[power~\"^(plant|substation)$\"]", "[harbour]"].map(function (t) { return a + t; }).join(";nwr") + ";);out tags center 80;", O = ["https://overpass.private.coffee/api/interpreter", "https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
    function ask(i) { return getJ(O[i] + "?data=" + encodeURIComponent(ql)).catch(function (e) { if (i + 1 < O.length) return ask(i + 1); throw e; }); }
    function plain(t) { return String(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
    var ws = plain(CLUE.q).split(/[^a-z0-9]+/).filter(function (w) { return w.length > 3; });
    return ask(0).then(function (j) {
      var seen = {}; return got(id, (j.elements || []).map(function (e) { var t = e.tags || {}, q = e.center || e; return { name: t["name:en"] || t.name, sub: [t.military && "military " + t.military, t.industrial, t.landuse, t.waterway, t.aeroway, t.man_made, t.power].filter(Boolean).join(", ").replace(/_/g, " "), lat: q.lat, lon: q.lon, hit: ws.filter(function (w) { return plain((t.name || "") + " " + (t["name:en"] || "") + " " + (t.industrial || "") + " " + (t.waterway || "")).indexOf(w) >= 0; }).length, mil: t.military || t.landuse === "military" ? 1 : 0 }; })
        .filter(function (x) { var k = x.name + (+x.lat).toFixed(3); if (seen[k]) return false; seen[k] = 1; return true; }).sort(function (a, b) { return b.hit - a.hit || b.mil - a.mil; }), "OpenStreetMap has no named sites within 3 km of the middle of the map.");
    }, function () { return got(id, [], "OpenStreetMap did not answer. Try again in a minute, or move the map yourself."); });
  }
  /* ---------- suggestions pasted in from Claude or Sam: places to look at and marks to test, never answers ---------- */
  function sgRead(text) {
    SG.text = String(text || ""); SG.err = ""; var g = LB.suggest(SG.text, S.photo && S.photo.sha); if (g.err) { SG.err = g.err; paint(); return false; }
    stop(); if (S.view !== g.view) { S.view = g.view; S.line = false; camSet(); } S.mode = "eye"; eyeReset(); SG.got = g; SG.at = -1; SG.text = ""; SG.out = g.places.map(function () { return { said: "", fit: "" }; });
    var c = map.getCenter(); eyeAt(c.lat, Lf.Util.wrapNum(c.lng, [-180, 180], true)); return true;
  }
  function sgGo(i) {
    var q = SG.got.places[i]; SG.at = i; E.pend = null; E.tool = "mark";
    E.pairs = slant() ? [] : q.marks.map(function (m) { return { a: [m.x, m.y], b: [wx(m.lon, 1), wy(m.lat, 1)], name: m.what, from: 1 }; });
    var said = SG.out[i].said; eyeFit(); SG.out[i].said = said; if (E.fit) SG.out[i].fit = E.fit.why;
    if (q.within > LB.SUGGEST.wide) map.fitBounds(Lf.latLng(q.lat, q.lon).toBounds(Math.min(q.within * 2, 4e6)), { animate: false }); else map.setView([q.lat, q.lon], Math.max(map.getZoom(), 16), { animate: false });
    drawMap(); var f = E.fit, on = f && f.grade !== "none"; var mid = on && onGround() ? [f.ring[0][0] * 0.5 + (f.ring[1][0] + f.ring[2][0]) * 0.25, f.ring[0][1] * 0.5 + (f.ring[1][1] + f.ring[2][1]) * 0.25] : on ? [f.lat, f.lon] : [q.lat, q.lon]; return eyeAt(mid[0], mid[1], { width: Math.max(onGround() ? 150 : 60, Math.min(1000, on && onGround() ? f.far * 3 : q.within <= 500 ? q.within * 2 : 400)) });
  }
  function sgHtml() {
    var g = SG.got, h = '<details class="sg"' + (SG.err || SG.text ? " open" : "") + '><summary>Suggestions from Claude or Sam</summary><p class="mut">Paste what Claude or Sam wrote about this photo. OSAP checks that it is for this file and measures the marks itself. Nothing counts until you accept it.</p><textarea rows="4" data-pp="sgtext" spellcheck="false" aria-label="Suggestions from Claude or Sam">' + esc(SG.text) + '</textarea><div class="row"><button type="button" data-pp="sgread">Read the suggestions</button></div>' + (SG.err ? '<p class="err" role="alert">' + esc(SG.err) + "</p>" : "") + "</details>";
    if (!g) return h;
    h += '<div class="sgl"><p><b>Suggested by ' + esc(g.by) + ".</b> Not checked." + (g.places.length ? "" : " It named no place.") + "</p>" + (g.clues.length ? '<p class="mut">What it saw: ' + g.clues.map(esc).join("; ") + "</p>" : "");
    g.places.forEach(function (q, i) {
      var o = SG.out[i], km = q.within >= 1000 ? Math.round(q.within / 1000) + " km" : q.within + " m", left = q.left + (slant() ? q.marks.length : 0);
      h += '<div class="sgp' + (i === SG.at ? " on" : "") + '"><b>' + esc(q.name) + '</b> <span class="mut">' + (q.within > LB.SUGGEST.wide ? "somewhere around here, within " : "within ") + km + "; it said its confidence is " + q.sure + "</span>" + (q.why ? "<br>" + esc(q.why) : "") + "<br>" + (slant() && q.marks.length ? "Marks on a slanted photo cannot be used yet. " : q.marks.length ? q.marks.length + " marks to test. " : "No marks: look for yourself. ") + (q.left ? q.left + " marks have no position and were left out. " : "") + (o.said ? "<b>You " + o.said + " it.</b>" : "") +
        '<div class="row"><button type="button" data-pp="sg:' + i + '" aria-pressed="' + (i === SG.at) + '">' + (q.marks.length && !slant() ? "Look and measure" : "Look here") + '</button>' + (o.said === "rejected" ? "" : '<button type="button" data-pp="sgno:' + i + '">Reject</button>') + "</div></div>";
    });
    return h + "</div>";
  }
  function eyeHtml() {
    var f = E.fit, p = eyePic(), h = '<h3>1. Narrow it down</h3><p class="mut">Start with what the photo or the news says: a caption, a town, a base, a shipyard.</p><div class="row"><input type="search" data-pp="clue" value="' + esc(CLUE.q) + '" placeholder="Name on the photo or in the news" aria-label="Name on the photo or in the news"><button type="button" data-pp="look">Look it up</button><button type="button" data-pp="sites">Named sites near the middle of the map</button></div>' + sgHtml();
    if (CLUE.msg) h += '<p class="mut" role="status">' + esc(CLUE.msg) + "</p>";
    if (CLUE.list && CLUE.list.length) h += '<div class="sites" role="group" aria-label="Places to look at">' + CLUE.list.map(function (x, i) { return '<button type="button" data-pp="go:' + i + '"><b>' + esc(x.name) + "</b>" + (x.sub ? " <span>" + esc(x.sub) + "</span>" : "") + "</button>"; }).join("") + "</div>";
    h += '<div class="row"><button type="button" data-pp="mid">Use the middle of the map</button></div>';
    h += onGround() ? "<h3>2. Turn and move the satellite picture to the street or yard in the photo</h3>" : '<h3>2. Turn, size and move the satellite picture until it looks like the photo</h3>';
    if (!onGround()) h += '<div class="row"><label>Something you know in the photo <select data-pp="known">' + KNOWN.map(function (k) { return '<option value="' + k[0] + '"' + (k[0] === E.known ? " selected" : "") + ">" + k[1] + " (" + k[2] + " m)</option>"; }).join("") + '</select></label><button type="button" data-pp="size" aria-pressed="' + (E.tool === "size") + '">' + (E.tool === "size" ? "Now drag along it on the photo" : "Size the photo from it") + "</button></div>";
    h += '<div class="row"><label class="sl">Turn <input type="range" min="0" max="359" step="1" value="' + Math.round(E.rot) % 360 + '" data-pp="rot"><output>' + Math.round(E.rot) % 360 + '°</output></label><label class="sl">Ground across <input type="range" min="0" max="100" step="1" value="' + Math.round(Math.log(E.width / 15) / Math.log(1000 / 15) * 100) + '" data-pp="ew"><output>' + Math.round(E.width) + ' m</output></label>' + (onGround() ? "" : '<label class="sl">Photo laid over <input type="range" min="0" max="100" step="5" value="' + E.over + '" data-pp="over"><output>' + E.over + "%</output></label>") + "</div>";
    var H = Math.round(900 * p.h / p.w);
    h += '<div class="eye"><figure><canvas width="900" height="' + H + '" data-eye="photo" role="img" aria-label="The photo, with the marked features numbered"></canvas><figcaption>' + (slant() ? "The photo, laid flat with the camera set above" : "The photo") + '</figcaption></figure><figure><canvas width="900" height="' + H + '" data-eye="sat" role="img" aria-label="Satellite picture, with the same features numbered"></canvas><figcaption>Satellite, drag to move. Imagery © Esri and its suppliers' + (E.load ? ". Loading…" : "") + "</figcaption></figure></div>";
    if (E.err) h += '<p class="err" role="alert">' + esc(E.err) + "</p>";
    h += '<h3>3. Mark the same features on both</h3><p role="status">' + (E.tool === "size" ? "Drag from one end of it to the other on the photo." : E.pend ? "<b>Now click the same feature " + (E.pairs.length + 1) + " on the satellite picture.</b>" : onGround() ? "Click an upright edge on the photo: a building corner, a pole, a tower, the end of a wall. Then click the foot of it on the satellite picture. If the edge leans in the photo, click it at eye level, where the horizon would be. The photo should have been taken with the camera held about level." : "Click a feature on the photo: a roof corner, the end of a wall, a curb, a road corner. Leave out things that move, such as vehicles.") + "</p>";
    if (E.pairs.length) h += '<ol class="marks">' + E.pairs.map(function (q, i) { var m = f && f.miss[i], b = m != null && m > f.limit; return "<li" + (b ? ' class="err"' : "") + '><input type="text" maxlength="60" data-pp="nm:' + i + '" value="' + esc(q.name) + '" placeholder="What is it?" aria-label="What feature ' + (i + 1) + ' is"><span>' + (m == null ? "" : m < 1e4 ? m.toFixed(1) + " m off" : "does not fit") + '</span><button type="button" data-pp="rm:' + i + '" aria-label="Remove feature ' + (i + 1) + '">Remove</button></li>'; }).join("") + "</ol>";
    if (f && !onGround()) h += '<div class="row"><button type="button" data-pp="line">Turn and size the satellite picture from the marks</button></div>';
    h += '<h3>4. Does it fit?</h3><div class="verd ' + (f && f.why === "good" ? "strong" : f && (f.why === "some" || f.why === "alike") ? "possible" : "") + '" role="status">' + eyeText(f) + "</div>";
    if (f && f.grade !== "none") h += "<p><b>" + f.lat.toFixed(5) + ", " + f.lon.toFixed(5) + "</b>" + (mgrs(f.lat, f.lon) ? " · " + esc(mgrs(f.lat, f.lon)) : "") + "<br>" + (onGround() ? "The camera stood here, looking " + ("00" + Math.round(f.rot) % 360).slice(-3) + "°, with a view " + Math.round(f.view) + "° wide." : "The photo covers about " + Math.round(f.width) + " m of ground. Its top edge points " + ("00" + Math.round(f.rot) % 360).slice(-3) + "°.") + "</p>" + (SG.out[SG.at] && SG.out[SG.at].said !== "accepted" ? '<div class="row"><button type="button" class="pri" data-pp="sgyes">Accept this place</button></div>' : "") + '<div class="row"><button type="button" data-pp="show">Show it on the map</button><button type="button" data-pp="point">Save as a point</button><button type="button" data-pp="copy">Copy the record</button>' + (S.note ? '<span role="status">' + esc(S.note) + "</span>" : "") + "</div><p>This shows where the photo was taken. It does not show when, who took it, or what happened there.</p>";
    return h + '<div class="note">OSAP does not send the photo anywhere. If you gave it to Claude or Sam yourself, that copy went where they send it. The name you type goes to the place search, and the map host and OpenStreetMap see which area you look at. The satellite picture may be years older than the photo.</div>';
  }

  /* ---------- on the map ---------- */
  function drawBox() {
    boxLay.clearLayers(); if (!isOpen() || !S.photo || S.view === "ground" || S.mode === "eye" || S.drawing || S.res || (S.area ? !S.cell : S.busy)) return;
    if (!map.hasLayer(boxLay)) boxLay.addTo(map);
    var c = S.area ? S.cell : map.getCenter(), a = (S.area ? c.km : P.box) / 2 / 111.195, b = a / Math.cos(c.lat * RAD);
    Lf.rectangle([[c.lat - a, c.lng - b], [c.lat + a, c.lng + b]], { color: NCOLOR, weight: 2, dashArray: "6 5", fill: false, interactive: false, pane: PANE }).addTo(boxLay);
  }
  function drawMap(go) {
    lay.clearLayers(); boxLay.clearLayers(); if (S.mode === "eye") { var f = E.fit; if (f && f.grade !== "none") { if (!map.hasLayer(lay)) lay.addTo(map); Lf.polygon(f.ring, { color: "#d9480f", weight: 3, fillOpacity: 0.05, interactive: false, pane: PANE }).addTo(lay); Lf.circleMarker([f.lat, f.lon], { radius: 6, color: "#fff", weight: 2, fillColor: "#d9480f", fillOpacity: 1, pane: PANE }).bindTooltip(onGround() ? "Where the camera stood, from the marks, not verified" : "Matched by eye: where the photo was taken, not verified").addTo(lay); if (go) map.setView([f.lat, f.lon], Math.max(map.getZoom(), 18)); } return; }
    var r = S.res; if (!r || !r.shown.length) return; if (!map.hasLayer(lay)) lay.addTo(map);
    r.shown.forEach(function (q, i) {
      var on = i === S.sel, col = on ? "#d9480f" : "#5c7cfa";
      Lf.polygon(q.ring, { color: col, weight: on ? 3 : 2, fillOpacity: 0.05, interactive: false, pane: PANE }).addTo(lay);
      if (q.eye) { Lf.polyline([[q.eye.lat, q.eye.lon], [q.lat, q.lon]], { color: col, weight: 2, dashArray: "4 5", interactive: false, pane: PANE }).addTo(lay); Lf.circleMarker([q.eye.lat, q.eye.lon], { radius: 6, color: col, weight: 3, fillColor: "#fff", fillOpacity: 1, pane: PANE }).bindTooltip("Proposal " + (i + 1) + ": the camera was about here, not verified").addTo(lay); }
      Lf.circleMarker([q.lat, q.lon], { radius: 6, color: "#fff", weight: 2, fillColor: col, fillOpacity: 1, pane: PANE }).bindTooltip("Proposal " + (i + 1) + ": " + (q.eye ? "the ground in the photo, not verified" : "where the photo was taken, not verified")).on("click", function () { S.sel = i; paint(); drawMap(); }).addTo(lay);
    });
    var s = r.shown[S.sel]; if (go && s) { var z = Math.max(map.getZoom(), s.width > 400 ? 16 : s.width > 200 ? 17 : 18); if (W.OSAP_SPLIT && W.OSAP_SPLIT.focus && W.OSAP_SPLIT.on()) W.OSAP_SPLIT.focus(s.lat, s.lon, z); else map.setView([s.lat, s.lon], z); }
  }
  /* the photo and the satellite picture turned the same way, side by side, with the pieces that agree numbered on both */
  function pair(host) {
    var r = S.res, q = r && r.shown[S.sel]; if (!q || !host) return;
    var w = 480, h = Math.round(w * S.photo.h / S.photo.w), cv = D.createElement("canvas"); cv.width = w * 2 + 12; cv.height = h; cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "The photo beside the satellite picture of the proposed place, with the pieces that agree numbered on both");
    var g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, h); g.drawImage(S.photo.cv, 0, 0, w, h);
    if (q.sat) satView(g, q, w, h); else { g.save(); g.beginPath(); g.rect(w + 12, 0, w, h); g.clip(); g.translate(w + 12 + w / 2, h / 2); g.rotate(-q.rot * RAD); var k = w / (q.width / q.M.mpp); g.scale(k, k); g.drawImage(q.M.cv, -q.px, -q.py); g.restore(); }
    var no = 0; q.pieces.forEach(function (p) {
      if (!p || !p.ok) return; no++; var x = (p.i % 6 + 0.5) / 6 * w, y = ((p.i / 6 | 0) + 0.5) / 4 * h, z = q.mid && q.mid(p.i); if (z) { x = z[0] / S.photo.w * w; y = z[1] / S.photo.h * h; } if (x < 0 || y < 0 || x > w || y > h) return;
      [x, x + w + 12].forEach(function (X) { g.beginPath(); g.arc(X, y, 11, 0, 7); g.fillStyle = "#ffd400"; g.fill(); g.lineWidth = 1.5; g.strokeStyle = "#111"; g.stroke(); g.fillStyle = "#111"; g.font = "bold 12px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(no), X, y + 0.5); });
    });
    host.innerHTML = ""; host.appendChild(cv);
  }

  /* the satellite picture as this camera would see it: every photo pixel looks up its own spot of ground */
  function satView(g, q, w, h) {
    var M = q.M, s = M.cv.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, M.size, M.size).data, im = g.createImageData(w, h), o = im.data;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var i = (y * w + x) * 4, z = q.sat((x + 0.5) / w * S.photo.w - 0.5, (y + 0.5) / h * S.photo.h - 0.5), a = z ? z[0] - 0.5 : -1, b = z ? z[1] - 0.5 : -1; o[i + 3] = 255;
      if (a < 0 || b < 0 || a >= M.size - 1 || b >= M.size - 1) { o[i] = 207; o[i + 1] = 214; o[i + 2] = 217; continue; }
      var x0 = a | 0, y0 = b | 0, fx = a - x0, fy = b - y0, t = (y0 * M.size + x0) * 4, u = t + M.size * 4;
      for (var k = 0; k < 3; k++) o[i + k] = (s[t + k] * (1 - fx) + s[t + 4 + k] * fx) * (1 - fy) + (s[u + k] * (1 - fx) + s[u + 4 + k] * fx) * fy;
    }
    g.putImageData(im, w + 12, 0);
  }

  /* ---------- the window ---------- */
  var CSS = "#pplace{position:fixed;inset:0;z-index:100000;overflow:auto;background:rgba(0,0,0,.45);padding:16px}#pplace[hidden]{display:none}" +
    "#pplace .cbox{max-width:820px;margin:0 auto;background:var(--surface,#fff);color:var(--ink,#111);border-radius:8px;padding:10px 16px 72px;font-size:13px;line-height:1.45;box-shadow:0 6px 24px rgba(0,0,0,.3)}" +
    "#pplace .sg{margin:8px 0}#pplace .sg summary{cursor:pointer;min-height:32px;font-weight:600}#pplace .sg textarea{width:100%;box-sizing:border-box;font:12px/1.4 monospace;border:1px solid var(--line,#bbb);border-radius:6px;padding:6px;background:var(--surface,#fff);color:inherit}#pplace .sgl{border:1px solid var(--line,#ccc);border-radius:6px;padding:4px 10px;margin:8px 0}#pplace .sgp{border-top:1px solid var(--line,#ddd);padding:6px 0 6px 8px;border-left:3px solid transparent}#pplace .sgp.on{border-left-color:#d9480f}#pplace .sgp .row{margin:4px 0}" +
    "#pplace.wide .cbox{max-width:1240px}#pplace .chead{display:flex;align-items:center;gap:8px;position:sticky;top:-16px;background:var(--surface,#fff);padding:6px 0;z-index:1}#pplace .chead h2{margin:0;font-size:16px;flex:1}" +
    "#pplace button,#pplace select{font:inherit;font-size:13px;min-height:40px;border:1px solid var(--line,#bbb);background:var(--surface,#fff);color:inherit;border-radius:6px;padding:4px 10px}#pplace button{cursor:pointer}" +
    "#pplace h3{font-size:14px;margin:14px 0 2px}#pplace input[type=search],#pplace input[type=text]{font:inherit;min-height:40px;border:1px solid var(--line,#bbb);border-radius:6px;padding:4px 10px;background:var(--surface,#fff);color:inherit;flex:1 1 220px;min-width:0}#pplace .sites{display:flex;flex-direction:column;gap:4px;max-height:200px;overflow:auto;margin:6px 0}#pplace .sites button{text-align:left}#pplace .sites span{color:var(--muted,#555)}" +
    "#pplace .sl{display:flex;align-items:center;gap:6px;flex:1 1 220px}#pplace .sl input{flex:1;min-width:80px;min-height:32px}#pplace .sl output{min-width:46px}#pplace .eye{display:grid;grid-template-columns:1fr 1fr;gap:10px}#pplace figure{margin:0;min-width:0}#pplace figcaption{font-size:11.5px;color:var(--muted,#555)}#pplace .eye canvas{width:100%;height:auto;display:block;border-radius:4px;touch-action:none;cursor:crosshair}#pplace .marks{margin:4px 0;padding-left:26px}#pplace .marks li{padding:2px 0}#pplace .marks li>*{vertical-align:middle;margin-right:8px}#pplace .marks span{display:inline-block;min-width:66px}#pplace button.pri{background:#0b7285;border-color:#0b7285;color:#fff;font-weight:700}#pplace button[aria-pressed=true]{background:var(--accent-soft,#e3f2f4);border-color:var(--accent,#0b7285);font-weight:600}" +
    "#pplace .row{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;margin:8px 0}#pplace .mut{color:var(--muted,#555)}#pplace .err{color:#b71c1c}" +
    "#pplace .drop{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;min-height:150px;border:2px dashed var(--line,#999);border-radius:8px;padding:16px;text-align:center;cursor:pointer;margin:8px 0}#pplace .drop b{font-size:15px}#pplace .drop.over,#pplace .drop:focus-within{border-color:#0b7285;background:var(--accent-soft,#e3f2f4)}" +
    "#pplace .drop input{position:absolute;width:1px;height:1px;opacity:0}#pplace .pic{position:relative;display:inline-block;max-width:100%;touch-action:none;cursor:crosshair;user-select:none}#pplace .pic img{display:block;max-width:100%;max-height:38vh;-webkit-user-drag:none}" +
    "#pplace .cam{display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:start}#pplace .cam .pic{overflow:hidden}#pplace .cam p{margin:4px 0}#pplace .cam canvas{max-width:100%;max-height:38vh;display:block;background:var(--surface2,#eef2f3);border-radius:4px}#pplace .pic svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}#pplace .pic i{position:absolute;background:rgba(20,20,20,.72);border:1px solid #ffd400;pointer-events:none}#pplace .bar{height:8px;background:var(--line,#ddd);border-radius:4px;overflow:hidden}#pplace .bar i{display:block;height:100%;background:#0b7285;width:0}" +
    "#pplace .verd{border-left:4px solid #5f6b73;padding:6px 10px;background:var(--surface2,#f4f7f8);margin:10px 0}#pplace .verd.strong{border-color:#2b8a3e}#pplace .verd.possible{border-color:#e67700}#pplace .pair canvas{width:100%;height:auto;display:block;border-radius:4px}" +
    "#pplace .note{font-size:11.5px;color:var(--muted,#555);border-top:1px solid var(--line,#ddd);margin-top:10px;padding-top:6px}#pplace .tag{font-size:10.5px;font-weight:400;border:1px solid var(--line,#bbb);border-radius:3px;padding:0 4px;white-space:nowrap}" +
    "#pplace .cbox{container-type:inline-size}@container (max-width:620px){#pplace .eye{grid-template-columns:1fr}}@media (max-width:700px){#pplace{padding:6px}#pplace .eye{grid-template-columns:1fr}#pplace .marks input{width:46%}#pplace input[type]{font-size:16px}#pplace button,#pplace select{font-size:16px}}";
  function ensure() {
    if (el) return el;
    var st = D.createElement("style"); st.id = "pplace-css"; st.textContent = CSS; D.head.appendChild(st);
    el = D.createElement("div"); el.id = "pplace"; el.hidden = true; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Find the place in a photo"); el.innerHTML = '<div class="cbox"></div>'; D.body.appendChild(el);
    el.addEventListener("click", function (e) {
      if (e.target === el) return close();
      var b = e.target.closest && e.target.closest("[data-pp]"); if (!b || b.tagName !== "BUTTON") return; var k = b.getAttribute("data-pp"), m;
      if (k === "close") close(); else if (k === "new") { stop(); wipe(); paint(); } else if (k === "above" || k === "slant" || k === "ground") { if (S.view === k) return; stop(); S.view = k; S.line = false; camSet(); paint(); } else if (k === "horizon") { S.line = !S.line; paint(); }
      else if (k === "auto" || k === "eye") eyeMode(k); else if (k === "look") lookup(el.querySelector('[data-pp="clue"]').value); else if (k === "sites") { CLUE.q = el.querySelector('[data-pp="clue"]').value.trim().slice(0, 120); sites(); }
      else if (k === "mid") { var mc = map.getCenter(); eyeAt(mc.lat, Lf.Util.wrapNum(mc.lng, [-180, 180], true)); } else if (k === "size") { E.tool = E.tool === "size" ? "mark" : "size"; E.pend = null; paint(); }
      else if (k === "line") { E.X = E.fit.X; E.Y = E.fit.Y; E.rot = E.fit.rot; E.width = Math.max(15, Math.min(1000, E.fit.width)); paint(); eyeNear(); } else if (k === "show") drawMap(true);
      else if ((m = /^go:(\d+)$/.exec(k))) { var gs = CLUE.list[+m[1]]; map.setView([gs.lat, gs.lon], Math.max(map.getZoom(), 16), { animate: false }); eyeAt(gs.lat, gs.lon); }
      else if ((m = /^rm:(\d+)$/.exec(k))) { E.pairs.splice(+m[1], 1); eyeFit(); paint(); drawMap(); }
      else if (k === "sgread") sgRead(el.querySelector('[data-pp="sgtext"]').value); else if ((m = /^sg:(\d)$/.exec(k))) sgGo(+m[1]); else if ((m = /^sgno:(\d)$/.exec(k))) { SG.out[+m[1]].said = "rejected"; if (+m[1] === SG.at) { E.pairs = []; E.fit = null; drawMap(); } paint(); }
      else if (k === "sgyes") { if (SG.out[SG.at] && E.fit && E.fit.grade !== "none") SG.out[SG.at].said = "accepted"; paint(); }
      else if ((m = /^lead:(\d)$/.exec(k))) { var ld = S.res.leads[+m[1]]; eyeMode("eye", ld); }
      else if (/^draw:(lasso|poly|rect)$/.test(k)) draw(k.slice(5)); else if (k === "usearea" || k === "usebox") { S.area = k === "usearea"; S.res = null; S.err = ""; lay.clearLayers(); paint(); }
      else if (k === "only") { P.width = (plan() || {}).only || 600; save(); S.err = ""; paint(); }
      else if (k === "run") run(); else if (k === "stop") { if (S.area && S.cell && !S.halt && S.part) { S.halt = true; paint(); } else { stop(); paint(); } } else if (k === "uncover") { S.covers.pop(); S.res = null; lay.clearLayers(); paint(); }
      else if (k === "gps") { map.setView([S.photo.gps.lat, S.photo.gps.lon], Math.max(map.getZoom(), 16)); drawBox(); }
      else if (k === "sky") { var ph = S.photo; W.OSAP_SKYLINE.open({ url: ph.url, name: ph.name, sha: ph.sha }); el.hidden = true; boxLay.clearLayers(); }
      else if (k === "copy") { try { navigator.clipboard.writeText(JSON.stringify(S.mode === "eye" ? eyeRecord() : S.res.record, null, 2)).then(function () { b.textContent = "Copied"; }, function () { b.textContent = "Copy was blocked"; }); } catch (x) { b.textContent = "Copy was blocked"; } }
      else if (k === "point") { var ey = S.mode === "eye", q = ey ? E.fit : S.res.shown[S.sel]; try { W.OSAP_ATAK.pts.add(Lf.latLng(q.lat, q.lon), "Photo place (" + (ey ? "by eye, " + (q.why === "good" ? "good lead" : "possible") : (S.res.grade === "strong" ? "strong" : "possible") + " match") + ", not verified)"); S.note = "Saved as a point on this device."; } catch (x) { S.note = "The point could not be saved."; } paint(); }
      else if ((m = /^sel:(\d)$/.exec(k))) { S.sel = +m[1]; paint(); drawMap(true); }
    });
    el.addEventListener("change", function (e) {
      var k = e.target.getAttribute("data-pp"), v = +e.target.value;
      if (k === "file") { if (e.target.files && e.target.files[0]) setFile(e.target.files[0]); return; }
      if (k === "known") { E.known = e.target.value; return; } if (k === "rot" || k === "ew") { eyeNear(); return; } if (/^cam:/.test(k || "")) { paint(); return; } if (/^(clue|over|nm:|sgtext)/.test(k || "")) return;
      if (k === "width" && (v === 0 || WIDTHS.indexOf(v) >= 0)) P.width = v; else if (k === "height" && (v === 0 || HEIGHTS.indexOf(v) >= 0)) P.height = v; else if (k === "box" && BOXES.indexOf(v) >= 0) P.box = v; else return;
      save(); S.res = null; S.err = ""; lay.clearLayers(); paint();
    });
    /* sliders and names keep the page as it is while they move */
    el.addEventListener("input", function (e) {
      var k = e.target.getAttribute("data-pp") || "", v = +e.target.value, o = e.target.nextElementSibling, m;
      if ((m = /^cam:(tilt|roll|fov)$/.exec(k))) { S.cam[m[1]] = v; S.cam.how = ""; if (m[1] === "fov") S.cam.from = ""; o.textContent = camText(m[1]); if (S.res || E.pairs.length) { camSet(); } camDraw(); return; }
      if (k === "rot") { E.rot = v; o.textContent = v + "°"; } else if (k === "ew") { E.width = 15 * Math.pow(1000 / 15, v / 100); o.textContent = Math.round(E.width) + " m"; } else if (k === "over") { E.over = v; o.textContent = v + "%"; }
      else if (k === "clue") { CLUE.q = e.target.value; return; } else if (k === "sgtext") { SG.text = e.target.value; return; } else if ((m = /^nm:(\d+)$/.exec(k))) { E.pairs[+m[1]].name = e.target.value.slice(0, 60); return; } else return; eyeDraw();
    });
    el.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.getAttribute("data-pp") === "clue") lookup(e.target.value); });
    var ed = null; function cpos(e, c) { if (!c.isConnected) c = el.querySelector('[data-eye="' + c.getAttribute("data-eye") + '"]') || c; var r = c.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; }
    el.addEventListener("pointerdown", function (e) { var c = e.target; if (!c.getAttribute || !c.getAttribute("data-eye")) return; e.preventDefault(); ed = { c: c, w: c.getAttribute("data-eye"), a: cpos(e, c), sx: e.clientX, sy: e.clientY, X: E.X, Y: E.Y, far: false }; });
    D.addEventListener("pointermove", function (e) {
      if (!ed) return; var b = cpos(e, ed.c); if (Math.hypot(e.clientX - ed.sx, e.clientY - ed.sy) > 5) ed.far = true; if (!ed.far) return;
      if (ed.w === "photo") { if (E.tool === "size") eyeDraw(ed.a.concat(b)); return; } if (E.X == null) return;
      E.X = ed.X; E.Y = ed.Y; var p = toGround(ed.c, [ed.a[0] * ed.c.width, ed.a[1] * ed.c.height]), q = toGround(ed.c, [b[0] * ed.c.width, b[1] * ed.c.height]); E.X = ed.X - (q[0] - p[0]); E.Y = ed.Y - (q[1] - p[1]); eyeDraw();
    });
    D.addEventListener("pointerup", function (e) {
      if (!ed) return; var d = ed, b = cpos(e, d.c); ed = null;
      if (d.w === "photo" && E.tool === "size") { if (d.far) { var len = Math.hypot((b[0] - d.a[0]) * eyePic().w, (b[1] - d.a[1]) * eyePic().h) / eyePic().w, kn = KNOWN.filter(function (x) { return x[0] === E.known; })[0]; if (len > 0.005) { E.width = Math.max(15, Math.min(1000, kn[2] / len)); E.tool = "mark"; paint(); eyeNear(); } } return; }
      if (d.far) { if (d.w === "sat") eyeNear(); return; }
      if (d.w === "photo") eyeMark("photo", d.a); else if (E.X != null) eyeMark("sat", toGround(d.c, [d.a[0] * d.c.width, d.a[1] * d.c.height]));
    });
    D.addEventListener("pointercancel", function () { ed = null; });
    /* drop anywhere on the window; without this the browser would open the picture in place of OSAP */
    ["dragenter", "dragover", "dragleave", "drop"].forEach(function (t) { el.addEventListener(t, function (e) {
      e.preventDefault(); var d = el.querySelector(".drop"); if (d) d.classList.toggle("over", t === "dragenter" || t === "dragover");
      if (t === "drop") { var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) setFile(f); else { S.err = "Drop the picture file itself. A picture dragged from a web page may arrive as a link only: save it first."; paint(); } }
    }); });
    D.addEventListener("paste", function (e) { if (!isOpen()) return; var f = e.clipboardData && Array.prototype.filter.call(e.clipboardData.files || [], function (x) { return /^image\//.test(x.type); })[0]; if (f) { e.preventDefault(); setFile(f); } });
    D.addEventListener("keydown", function (e) { if (e.key === "Escape" && isOpen() && !S.drawing && Date.now() - (S.drew || 0) > 400) close(); });
    /* drag on the photo to cover a label, an arrow or a logo */
    var dr = null; function pos(e, i) { var r = i.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))]; }
    el.addEventListener("pointerdown", function (e) { var p = e.target.closest && e.target.closest(".pic"); if (!p || S.busy) return; e.preventDefault(); var i = p.querySelector("img"); dr = { i: i, p: p, a: pos(e, i), n: D.createElement("i"), line: S.line }; if (!dr.line) p.appendChild(dr.n); });
    D.addEventListener("pointermove", function (e) { if (!dr) return; var b = pos(e, dr.i); if (dr.line) { dr.e = b; camLine(dr.a[0], dr.a[1], b[0], b[1]); return; } dr.b = [Math.min(dr.a[0], b[0]), Math.min(dr.a[1], b[1]), Math.max(dr.a[0], b[0]), Math.max(dr.a[1], b[1])]; if (!dr.n.isConnected) { var pc = el.querySelector(".pic"); if (pc) pc.appendChild(dr.n); } cover(dr.n, dr.b); });
    D.addEventListener("pointerup", function () { if (!dr) return; var b = dr.b, ln = dr.line && dr; dr = null; if (ln) { if (ln.e && Math.abs(ln.e[0] - ln.a[0]) > 0.1) horizonAt(ln.a, ln.e); else paint(); return; } if (b && b[2] - b[0] > 0.015 && b[3] - b[1] > 0.015 && S.covers.length < 40) { S.covers.push(b); S.res = null; lay.clearLayers(); } paint(); });
    map.on("move", function () { if (isOpen() && !S.area) drawBox(); }); map.on("zoomend", tiny);
    /* the area was changed or deleted with the Area tool */
    D.addEventListener("osap:area", function () { if (S.drawing || !S.photo || S.busy) return; if (S.area && !ringNow()) S.area = false; if (S.area && S.res) { S.res = null; lay.clearLayers(); } if (isOpen() && S.mode !== "eye") paint(); });
    if (W.OSAP_SPLIT) W.OSAP_SPLIT.add(el, ".chead");
    return el;
  }
  function eyeMode(k, at) {
    stop(); S.mode = k; S.note = ""; var c = map.getCenter(); lay.clearLayers(); boxLay.clearLayers(); paint(); drawMap();
    if (k === "eye" && at) { E.pairs = []; E.pend = null; E.fit = null; eyeAt(at.lat, at.lon, { width: Math.max(15, at.width), rot: at.rot }); } else if (k === "eye" && E.X == null) eyeAt(c.lat, Lf.Util.wrapNum(c.lng, [-180, 180], true), onGround() ? { width: 150 } : null);
  }
  /* the horizon on the photo: the drawn one while it is dragged, else where the tilt puts it */
  function camLine(x1, y1, x2, y2) { var g = el && el.querySelector(".pic svg line"); if (!g) return; [["x1", x1], ["y1", y1], ["x2", x2], ["y2", y2]].forEach(function (a) { g.setAttribute(a[0], a[1] * 100 + "%"); }); }
  function camText(k) { var c = S.cam; return k === "tilt" ? c.tilt + "° down" : k === "roll" ? (c.roll ? Math.abs(c.roll) + "° " + (c.roll > 0 ? "right" : "left") : "level") : c.fov + "°"; }
  function camDraw() {
    var cv = el && el.querySelector("[data-pp-flat]"); if (!cv) return; var y = horizonNow(), q = flatNow(), n = el.querySelector("[data-pp-hz]"); camLine(0, y[0], 1, y[1]);
    if (n) n.textContent = Math.max(y[0], y[1]) < 0 ? "At this tilt the horizon is above the photo." : "The yellow line is where the horizon should be.";
    if (q) { cv.width = q.w; cv.height = q.h; cv.getContext("2d").drawImage(q.cv, 0, 0); } else { cv.width = 300; cv.height = 60; cv.getContext("2d").fillText("No ground at this tilt", 10, 30); }
  }
  function camHtml(pic) {
    var c = S.cam, dis = S.busy ? " disabled" : ""; function sl(k, lab, a, b, st) { return '<label class="sl">' + lab + ' <input type="range" min="' + a + '" max="' + b + '" step="' + st + '" value="' + c[k] + '" data-pp="cam:' + k + '"' + dis + "><output>" + camText(k) + "</output></label>"; }
    return '<h3>Set the camera</h3><p class="mut">If the horizon shows, or you can tell where it would be, mark it. If not, move Tilt until the flat picture looks like a map: square corners square, straight roads the same width all along.</p>' +
      '<div class="cam"><div>' + pic.replace("</div>", '<svg aria-hidden="true"><line stroke="#ffd400" stroke-width="3" stroke-dasharray="8 5"/></svg></div>') + '<p class="mut" data-pp-hz></p></div><div><canvas data-pp-flat role="img" aria-label="The ground in the photo, laid flat as seen from above"></canvas><p class="mut">The ground, laid flat</p></div></div>' +
      '<div class="row"><button type="button" data-pp="horizon" aria-pressed="' + S.line + '"' + dis + ">" + (S.line ? "Now drag along the horizon on the photo" : "Mark the horizon") + "</button>" + sl("tilt", "Tilt", 5, 85, 0.5) + sl("roll", "Lean", -25, 25, 0.5) + sl("fov", "Lens view", 15, 110, 1) + '</div><p class="mut">' + (c.from ? "Lens view comes from the photo file." : "Lens view: most drones and phones are 65 to 75°, a zoomed-in photo is less.") + "</p>";
  }
  function cover(n, b) { n.style.left = b[0] * 100 + "%"; n.style.top = b[1] * 100 + "%"; n.style.width = (b[2] - b[0]) * 100 + "%"; n.style.height = (b[3] - b[1]) * 100 + "%"; }
  function open(o) { ensure(); el.hidden = false; paint(); if (o && o.file) setFile(o.file); return true; }
  function close() { if (!el) return; stop(); el.hidden = true; lay.clearLayers(); boxLay.clearLayers(); }
  function isOpen() { return !!(el && !el.hidden); }

  function verdict(r) {
    var q = r.shown[0];
    var wh = r.area ? "area" : "box", cut = r.area && r.area.cut ? " You stopped after " + r.area.pieces + " of " + r.area.of + " pieces, so the rest of the area was not looked at." : "";
    if (r.grade === "strong") return "<b>Strong match.</b> " + q.agree + " of " + q.of + " pieces of the photo land in the right place on their own, and no other place in the " + wh + " comes close.";
    if (r.grade === "possible") return "<b>Possible match.</b> " + q.agree + " of " + q.of + " pieces agree, which is not enough to be sure. Compare the two pictures by eye before you use it." + cut;
    return "<b>No match in this " + wh + ".</b> OSAP found nowhere here that fits the photo well enough to call a match. The place may be outside the " + wh + ", " + (slant() ? "the camera height or tilt may be off" : "the ground width may be off, the photo may be slanted") + ", or the site may have changed." + cut;
  }
  function tooBig(a) { return "That area is " + kmText(a.km2) + " km², more than one search can cover" + (!slant() && P.width ? " for a photo " + P.width + " m across" : "") + ". Draw a smaller area" + (slant() ? ", or give the camera height." : P.width >= 600 ? "." : ", or say the photo covers more ground if it does."); }
  /* where to search: the box round the middle of the map, or an area drawn by hand */
  function whereHtml() {
    var ring = ringNow(), dis = S.busy ? " disabled" : "", a = S.area && !S.busy ? plan() : null, h = '<div class="row" role="group" aria-label="Where to search"><b>Where to search</b><button type="button" data-pp="draw:lasso"' + dis + ">Draw by hand</button>" + '<button type="button" data-pp="draw:poly"' + dis + ">Draw point by point</button>" + '<button type="button" data-pp="draw:rect"' + dis + ">Draw a square</button>" +
      (S.area ? '<button type="button" data-pp="usebox"' + dis + ">Use the box instead</button>" : ring ? '<button type="button" data-pp="usearea"' + dis + ">Use the area already drawn</button>" : "") + "</div>";
    if (S.drawing) return h + '<p role="status"><b>Now draw on the map.</b> ' + (S.drawing === "poly" ? "Click each corner, then the first one again." : S.drawing === "rect" ? "Drag from one corner to the other." : "Hold the button down and drag round the area.") + " Esc cancels.</p>";
    if (S.busy) return h; if (!S.area) return h + '<p class="mut">Searches the dashed box in the middle of the map.<span data-pp-tiny></span></p>';
    if (a.big) return h + '<p class="err">' + esc(tooBig(a)) + (a.only && !slant() ? ' <button type="button" data-pp="only">Photo covers about ' + a.only + " m or more</button>" : "") + "</p>";
    return h + '<p class="mut" role="status">Searches the ' + kmText(a.km2) + " km² you drew, in " + a.n + (a.n === 1 ? " piece" : " pieces") + ": up to " + minText(a.secs) + "." + (given() ? "" : " Giving the " + (slant() ? "camera height" : "ground across the photo") + " makes it faster.") + "</p>";
  }
  function tiny() { var n = el && el.querySelector("[data-pp-tiny]"); if (!n) return; var c = map.getCenter(), px = P.box * 1000 / (156543.034 * Math.cos(c.lat * RAD) / Math.pow(2, map.getZoom())); n.textContent = px < 24 ? " At this zoom the box is too small to see: zoom in, or draw the area by hand." : ""; }
  var shot = null;
  function paint() {
    if (!el) return; var p = S.photo, r = S.res;
    var h = '<div class="chead"><h2>Find the place in a photo <span class="tag" title="Never a confirmation">Proposals</span></h2>' + (W.OSAP_SPLIT ? W.OSAP_SPLIT.btn() : "") + '<button type="button" data-pp="close" aria-label="Close Find the place in a photo">Close</button></div>';
    if (!p) h += '<label class="drop"><b>Drop a photo here</b><span class="mut">or click to choose one, or paste it</span><input type="file" accept="image/*" data-pp="file" aria-label="Choose a photo"></label>' + (S.stage ? '<p class="mut" role="status">' + esc(S.stage) + "</p>" : "") + '<p class="mut">The photo stays on this device.</p>';
    else {
      h += '<div class="row"><span>' + esc(p.name) + '</span><button type="button" data-pp="new">Use another photo</button></div>';
      if (p.gps) h += '<div class="verd strong"><b>The camera saved a position in this file:</b> ' + p.gps.lat.toFixed(5) + ", " + p.gps.lon.toFixed(5) + (mgrs(p.gps.lat, p.gps.lon) ? " (" + esc(mgrs(p.gps.lat, p.gps.lon)) + ")" : "") + '. It can be edited, so check it. <button type="button" data-pp="gps">Go there</button></div>';
      h += '<div class="row" role="group" aria-label="How the photo was taken"><button type="button" data-pp="above" aria-pressed="' + (S.view === "above") + '">Straight down</button><button type="button" data-pp="slant" aria-pressed="' + slant() + '">From the air, at a slant</button><button type="button" data-pp="ground" aria-pressed="' + (S.view === "ground") + '">From the ground</button></div>';
      if (onGround()) h += '<div class="row" role="group" aria-label="How to match it"><button type="button" data-pp="auto" aria-pressed="' + (S.mode === "auto") + '">Hills on the skyline</button><button type="button" data-pp="eye" aria-pressed="' + (S.mode === "eye") + '">Mark building corners</button><span class="mut">' + (S.mode === "eye" ? "You mark corners and poles, OSAP works out where the camera stood." : "") + "</span></div>";
      else h += '<div class="row" role="group" aria-label="How to match it"><button type="button" data-pp="auto" aria-pressed="' + (S.mode === "auto") + '">OSAP searches</button><button type="button" data-pp="eye" aria-pressed="' + (S.mode === "eye") + '">Match by eye</button><span class="mut">' + (S.mode === "eye" ? "For close-ups: you compare, OSAP measures." : slant() ? "For drone and aircraft photos of mostly flat ground." : "For photos covering about 300 m or more.") + "</span></div>";
      var pich = '<div class="pic"><img alt="' + esc(p.name) + '" src="' + esc(p.url) + '" draggable="false"></div>'; if (slant()) h += camHtml(pich);
      if (S.mode === "eye") h += eyeHtml(); else if (!slant()) h += pich;
      if (onGround() && S.mode !== "eye") h += "<p>OSAP cannot match a street or room by itself: satellite pictures show roofs, not walls. If you know the town or the street, press Mark building corners. If hills or mountains show behind the scene, Skyline match can search the map area for the spot.</p>" + (W.OSAP_SKYLINE ? '<div class="row"><button type="button" class="pri" data-pp="sky">Open Skyline match with this photo</button></div>' : "");
      else if (S.mode !== "eye") {
        h += '<div class="row"><span class="mut">Drag over labels, arrows or logos to leave them out.</span>' + (S.covers.length ? '<button type="button" data-pp="uncover">Remove the last cover</button>' : "") + "</div>";
        h += '<div class="row">' + (slant() ? '<label>Camera height above the ground <select data-pp="height"' + (S.busy ? " disabled" : "") + '><option value="0">Not sure</option>' + HEIGHTS.map(function (v) { return '<option value="' + v + '"' + (v === P.height ? " selected" : "") + ">about " + v + " m</option>"; }).join("") + "</select></label>" : '<label>Ground across the photo <select data-pp="width"' + (S.busy ? " disabled" : "") + '><option value="0">Not sure</option>' + WIDTHS.map(function (v) { return '<option value="' + v + '"' + (v === P.width ? " selected" : "") + ">about " + v + " m</option>"; }).join("") + "</select></label>") +
          (S.area ? "" : '<label>Box <select data-pp="box"' + (S.busy ? " disabled" : "") + ">" + BOXES.map(function (v) { return '<option value="' + v + '"' + (v === P.box ? " selected" : "") + ">" + v + " × " + v + " km</option>"; }).join("") + "</select></label>") + "</div>" + whereHtml();
        h += '<div class="row">' + (S.busy ? '<button type="button" data-pp="stop">' + (S.halt ? "Stop now, no answer" : "Stop") + "</button>" + (S.halt ? '<span class="mut">Finishing this piece, then you get the best so far.</span>' : "") + '<span class="mut" data-pp-stage role="status">' + esc(S.stage) + "</span>" : '<button type="button" class="pri" data-pp="run">Find this place</button>') + "</div>" + (S.busy ? '<div class="bar" role="progressbar" aria-label="Search progress"><i></i></div>' : "");
        if (r) {
          h += '<div class="verd ' + r.grade + '" role="status">' + verdict(r) + "</div>";
          if (r.fails.length) h += '<p class="err">Not finished: ' + esc(r.fails.join("; ")) + "</p>";
          var q = r.shown[S.sel];
          if (q) {
            if (r.shown.length > 1) h += '<div class="row" role="group" aria-label="Proposals">' + r.shown.map(function (x, i) { return '<button type="button" data-pp="sel:' + i + '" aria-pressed="' + (i === S.sel) + '">Proposal ' + (i + 1) + " (" + x.agree + "/" + x.of + ")</button>"; }).join("") + "</div>";
            h += '<div class="pair"></div><p class="mut">Left: the photo. Right: satellite, ' + (q.eye ? "as this camera would see it" : "turned to match") + '. Numbers mark pieces that agree. Imagery © Esri and its suppliers.</p>';
            h += "<p><b>" + q.lat.toFixed(5) + ", " + q.lon.toFixed(5) + "</b>" + (mgrs(q.lat, q.lon) ? " · " + esc(mgrs(q.lat, q.lon)) : "") + (q.eye ? " (middle of the ground in the photo)<br>The camera was near <b>" + q.eye.lat.toFixed(5) + ", " + q.eye.lon.toFixed(5) + "</b>, about " + Math.round(q.height) + " m up, looking " + ("00" + Math.round(q.rot) % 360).slice(-3) + "°. That spot is worked out from the tilt, so it is rougher." : "<br>The photo covers about " + q.width + " m of ground. Its top edge points " + ("00" + Math.round(q.rot) % 360).slice(-3) + "°.") + "</p>";
            h += '<div class="row"><button type="button" data-pp="point">Save as a point</button><button type="button" data-pp="copy">Copy the record</button>' + (S.note ? '<span role="status">' + esc(S.note) + "</span>" : "") + "</div><p>This shows where the photo was taken. It does not show when, who took it, or what happened there.</p>";
          } else h += (r.leads.length ? '<p>These fit least badly. They are <b>not matches</b>, only spots to compare yourself:</p>' : "") + '<div class="row">' + r.leads.map(function (x, i) { return '<button type="button" data-pp="lead:' + i + '">Compare spot ' + (i + 1) + " (" + x.agree + "/" + x.of + ")</button>"; }).join("") + '<button type="button" class="pri" data-pp="eye">Match it by eye</button><button type="button" data-pp="copy">Copy the record</button></div>';
        }
        h += '<div class="note">Works best looking straight down, on built-up ground, when the photo covers 600 m or more; about half are found at 300 m, and close-ups usually give no match: use Match by eye for those. For a slanted photo choose From the air, at a slant. Hills, forest, water, sand and rows of identical houses usually give no match. The photo stays on this device; the map host sees only which area was searched.</div>';
      }
    }
    if (S.err) h += '<p class="err" role="alert">' + esc(S.err) + "</p>";
    el.firstElementChild.innerHTML = h; el.classList.toggle("wide", !!p && S.mode === "eye");
    /* the same picture element stays through every repaint: a new one has no size until it loads, and a drag under way would lose it */
    var pic = el.querySelector(".pic"), im = pic && pic.querySelector("img"); if (im) { if (shot && shot.src === im.src) pic.replaceChild(shot, im); else shot = im; }
    if (pic) S.covers.forEach(function (b) { var n = D.createElement("i"); cover(n, b); pic.appendChild(n); });
    pair(el.querySelector(".pair")); if (slant()) camDraw(); eyeDraw(); paintProg(); tiny(); drawBox();
  }
  function paintProg() { if (!el) return; var i = el.querySelector(".bar i"), s = el.querySelector("[data-pp-stage]"); if (i) i.style.width = Math.round(S.prog * 100) + "%"; if (s && s.textContent !== S.stage) s.textContent = S.stage; }

  /* Photo and video check: a button under a photo or a frame */
  D.addEventListener("click", function (e) {
    if (!(e.target.closest && e.target.closest("[data-phc-pp]"))) return;
    var f = W.OSAP_PHOTOCHECK && W.OSAP_PHOTOCHECK._state && W.OSAP_PHOTOCHECK._state.file; if (!f || !f.blob) return;
    W.OSAP_PHOTOCHECK.close(); open({ file: new File([f.blob], f.name || "photo", { type: f.type || f.blob.type || "image/jpeg" }) });
  });

  W.OSAP_PHOTOPLACE = { open: open, close: close, isOpen: isOpen, setFile: setFile, run: run, camera: function (o) { if (o) { ["tilt", "roll", "fov"].forEach(function (k) { if (o[k] != null) S.cam[k] = o[k]; }); if (o.height != null) P.height = o.height; camSet(); paint(); } return S.cam; }, set: function (o) { if (o.width != null) P.width = o.width; if (o.box) P.box = o.box; paint(); }, result: function () { return S.res ? S.res.record : null; },
    eye: { suggest: sgRead, suggestions: function () { return SG.got && { by: SG.got.by, at: SG.at, said: SG.out.map(function (o) { return o.said; }), places: SG.got.places }; }, at: eyeAt, mark: eyeMark, lookup: lookup, sites: sites, record: eyeRecord, state: function () { return { mode: S.mode, ready: !!E.M && !E.load, err: E.err, width: E.width, rot: E.rot, lat: E.Y == null ? null : eLat(), lon: E.X == null ? null : lonOf(E.X, 1), pairs: E.pairs.length, pend: !!E.pend, why: E.fit ? E.fit.why : "", found: CLUE.list ? CLUE.list.map(function (x) { return x.name; }) : [], msg: CLUE.msg }; } },
    state: function () { return { busy: S.busy, stage: S.stage, err: S.err, photo: !!S.photo, view: S.view, covers: S.covers.length, grade: S.res ? S.res.grade : "", secs: S.res ? S.res.secs : 0, onMap: lay.getLayers().length, area: S.area, drawing: S.drawing, pieces: S.res && S.res.area ? S.res.area.pieces : 0, per: S.per }; }, plan: function () { var p = plan(); return p && { km2: p.km2, n: p.n, big: p.big, secs: p.secs }; } };
})();
