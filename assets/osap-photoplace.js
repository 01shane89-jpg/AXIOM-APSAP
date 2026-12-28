/* AXIOM OSAP · Find the place in a photo (rules "photoplace-v1", matcher in assets/osap-photoplace-lib.js, docs/PHOTO_PLACE.md).
   - Where: Point menu > "Find the place in a photo", Search (Find anything), and a button under a photo in Photo and video check.
   - Drop a photo in (or browse, or paste). OSAP first reads the position the camera saved, if the file still has one. Then:
     from above: it searches satellite imagery inside a box round the middle of the map for the place whose lines fit the photo;
     from the ground: it hands the photo to Skyline match (assets/osap-skyline.js), which needs visible hills.
   - The photo never leaves the device: it is read, shrunk and compared here, in workers. Only satellite tiles for the box are asked for,
     so the map host sees which area is searched, as it does when the map is moved there.
   - The answer is "strong match", "possible match" or "no match in this box", from an independent check of 24 pieces of the photo. It is
     a proposal: it says where the picture was taken, not when, by whom, or what happened there. Nothing is saved until the
     analyst presses "Save as a point".
   - Off inside an active war zone (tools/warzones.json through OSAP_RADARSITE.warZoneAt), like the other placing tools.
   - OWNER-ONLY (tools/locked.mjs "photoplace", docs/LOCKED_FEATURES.md): this file, the matcher and the worker go to the owner only.
   API: window.OSAP_PHOTOPLACE { open(o), close(), isOpen(), setFile(file), run(), state(), result() } */
(function () {
  "use strict";
  if (typeof window === "undefined" || /[?&](watchscan|wopen)=/.test(location.search)) return;
  var W = window, D = document, Lf = W.L, map = W.__asapMap, LB = W.OSAP_PHOTOPLACE_LIB;
  if (!Lf || !map || !LB || W.OSAP_PHOTOPLACE) return;
  var RAD = Math.PI / 180, MAXPX = 900, MAXFILE = 60e6, WIDTHS = [100, 150, 200, 300, 400, 600, 1000], BOXES = [1, 2, 4], MAXTILES = 420, NCOLOR = "#0b7285";
  var P = { width: 0, box: 2 }, KEY = "osap-photoplace";
  try { var v0 = JSON.parse(localStorage.getItem(KEY) || "null"); if (v0) { if (v0.width === 0 || WIDTHS.indexOf(v0.width) >= 0) P.width = v0.width; if (BOXES.indexOf(v0.box) >= 0) P.box = v0.box; } } catch (e) {}
  var S = { photo: null, view: "above", covers: [], busy: false, prog: 0, stage: "", err: "", res: null, sel: 0, run: 0, note: "" }, el = null, lay = Lf.layerGroup(), PANE = "pplacepane", boxLay = Lf.layerGroup();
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
        S.stage = ""; if (Math.min(cv.width, cv.height) < 120) S.err = "This picture is very small. A match needs at least about 200 pixels across.";
        paint(); return true;
      });
    }).catch(function (e) { if (run !== S.run) return false; S.stage = ""; S.err = "Could not read the photo: " + (e && e.message || e); paint(); return false; });
  }
  function wipe() { if (S.photo && S.photo.url) try { URL.revokeObjectURL(S.photo.url); } catch (e) {} S.photo = null; S.covers = []; S.res = null; S.sel = 0; S.err = ""; S.note = ""; lay.clearLayers(); }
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
  function zoneMsg(c, km) {
    var R = W.OSAP_RADARSITE; if (!R || !R.warZoneAt) return "The war zone list is not loaded, so this tool stays off. Reload OSAP and try again.";
    var dLa = km / 2 / 111.195, dLo = dLa / Math.cos(c.lat * RAD);
    return [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].some(function (q) { return R.warZoneAt(c.lat + q[0] * dLa, c.lng + q[1] * dLo); }) ? "This box is inside an active war zone. OSAP does not place photos there: tools, not targets." : "";
  }
  function setP(stage, p) { S.stage = stage; S.prog = p; paintProg(); }
  /* one width guess: tiles, coarse search, fine search, grade */
  function pass(c, width, run, sig, from, to) {
    var km = P.box, mpp1 = width / LB.WORK, mpp2 = mpp1 / 2, ph = grey(S.photo.cv), hole = holeOf(), n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)), at = function (f) { return from + (to - from) * f; }, lab = "Photo about " + width + " m across: ";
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
        return job("fine", deal(top, n).map(function (t) { return { map: B, photo: ph, hole: hole, mpp: M.mpp / k2, width: width, cands: t }; }), function (f) { setP(lab + "checking the best places…", at(0.75 + f * 0.25)); });
      }).then(function (fi) {
        var r = LB.rank(fi, 20); r.width = width; r.M = M; r.sharp = +(M.mpp).toFixed(2);
        r.list = r.list.slice(0, 3).map(function (q) { return place(q, k2, M, width); }); return r;
      });
    });
  }
  function place(q, k2, M, width) {
    var X = M.x0 + (q.x + 0.5) / k2, Y = M.y0 + (q.y + 0.5) / k2, w = width * q.scale, a = w / 2 / M.mpp, b = a * S.photo.h / S.photo.w, cs = Math.cos(q.rot * RAD), sn = Math.sin(q.rot * RAD);
    var ring = [[-a, -b], [a, -b], [a, b], [-a, b]].map(function (p) { return [latOf(Y + p[0] * sn + p[1] * cs, M.n), lonOf(X + p[0] * cs - p[1] * sn, M.n)]; });
    return { lat: +latOf(Y, M.n).toFixed(6), lon: +lonOf(X, M.n).toFixed(6), rot: q.rot, width: Math.round(w), agree: q.agree, of: q.of, odds: q.odds, fit: q.s, pieces: q.pieces, ring: ring, px: X - M.x0, py: Y - M.y0 };
  }
  function run() {
    if (!S.photo || S.busy) return Promise.resolve(null);
    var c = map.getCenter(), bad = zoneMsg(c, P.box); S.res = null; S.err = ""; S.note = ""; lay.clearLayers();
    if (bad) { S.err = bad; paint(); return Promise.resolve(null); }
    var id = ++S.run, ac = typeof AbortController === "function" ? new AbortController() : null, t0 = Date.now();
    var list = P.width ? [P.width] : [600, 300, 150].filter(function (w) { return P.box * 1000 / (w / LB.WORK) <= LB.MAXN && P.box * 1000 >= w * 1.6; }), best = null, i = 0, fails = [];
    S.ac = ac; S.busy = true; S.prog = 0; S.stage = "Starting…"; paint();
    function next() {
      if (id !== S.run) throw new Error("stopped");
      if (i >= list.length || (best && best.grade === "strong")) return best;
      var w = list[i], f = i / list.length; i++;
      return pass(c, w, id, ac && ac.signal, f, i / list.length).then(function (r) { if (!best || (r.list[0] && r.list[0].odds > (best.list[0] ? best.list[0].odds : 0))) best = r; }, function (e) { if (id !== S.run || (e && e.name === "AbortError")) throw e; fails.push(w + " m: " + (e && e.message || e)); }).then(next);
    }
    return Promise.resolve().then(next).then(function (r) {
      if (id !== S.run) return null;
      if (!r) throw new Error(fails.join("; ") || "no answer");
      S.busy = false; S.stage = "";
      r.tried = list.slice(0, i); r.fails = fails; r.box = P.box; r.centre = [+c.lat.toFixed(5), +c.lng.toFixed(5)]; r.secs = Math.round((Date.now() - t0) / 1000);
      if (r.grade === "none") r.shown = []; else r.shown = r.grade === "strong" ? r.list.slice(0, 1) : r.list.filter(function (q) { return q.odds >= LB.GRADE.possible; });
      r.record = { rules: LB.RULES, made: new Date().toISOString(), photo: { name: S.photo.name, sha256: S.photo.sha, position_in_file: S.photo.gps ? { lat: S.photo.gps.lat, lon: S.photo.gps.lon } : null }, inputs: { box_km: r.box, centre: r.centre, width_m: P.width || "not given", widths_tried: r.tried, parts_covered: S.covers.length },
        imagery: "Esri World Imagery, zoom " + r.M.z + " (" + r.sharp + " m a pixel); its date is in Image date", answer: r.grade === "strong" ? "strong match" : r.grade === "possible" ? "possible match" : "no match in this box",
        proposals: r.shown.map(function (q) { return { lat: q.lat, lon: q.lon, mgrs: mgrs(q.lat, q.lon), top_of_photo_points_deg: Math.round(q.rot * 10) / 10, ground_width_m: q.width, pieces_agree: q.agree + " of " + q.of, by_luck_1_in: Math.round(Math.pow(10, Math.min(12, q.odds))) }; }), not_finished: fails, status: "proposal, not verified" };
      S.res = r; S.sel = 0; paint(); drawMap(true); return r.record;
    }).catch(function (e) { if (id !== S.run) return null; S.busy = false; S.stage = ""; S.err = "Could not finish: " + (e && e.message || e); paint(); return null; });
  }
  function stop() { S.run++; if (S.ac) try { S.ac.abort(); } catch (e) {} killPool(); S.busy = false; S.stage = ""; }

  /* ---------- on the map ---------- */
  function drawBox() {
    boxLay.clearLayers(); if (!isOpen() || !S.photo || S.view !== "above" || S.busy || S.res) return;
    if (!map.hasLayer(boxLay)) boxLay.addTo(map);
    var c = map.getCenter(), a = P.box / 2 / 111.195, b = a / Math.cos(c.lat * RAD);
    Lf.rectangle([[c.lat - a, c.lng - b], [c.lat + a, c.lng + b]], { color: NCOLOR, weight: 2, dashArray: "6 5", fill: false, interactive: false, pane: PANE }).addTo(boxLay);
  }
  function drawMap(go) {
    lay.clearLayers(); boxLay.clearLayers(); var r = S.res; if (!r || !r.shown.length) return; if (!map.hasLayer(lay)) lay.addTo(map);
    r.shown.forEach(function (q, i) {
      var on = i === S.sel, col = on ? "#d9480f" : "#5c7cfa";
      Lf.polygon(q.ring, { color: col, weight: on ? 3 : 2, fillOpacity: 0.05, interactive: false, pane: PANE }).addTo(lay);
      Lf.circleMarker([q.lat, q.lon], { radius: 6, color: "#fff", weight: 2, fillColor: col, fillOpacity: 1, pane: PANE }).bindTooltip("Proposal " + (i + 1) + ": where the photo was taken, not verified").on("click", function () { S.sel = i; paint(); drawMap(); }).addTo(lay);
    });
    var s = r.shown[S.sel]; if (go && s) { var z = Math.max(map.getZoom(), s.width > 400 ? 16 : s.width > 200 ? 17 : 18); if (W.OSAP_SPLIT && W.OSAP_SPLIT.focus && W.OSAP_SPLIT.on()) W.OSAP_SPLIT.focus(s.lat, s.lon, z); else map.setView([s.lat, s.lon], z); }
  }
  /* the photo and the satellite picture turned the same way, side by side, with the pieces that agree numbered on both */
  function pair(host) {
    var r = S.res, q = r && r.shown[S.sel]; if (!q || !host) return;
    var w = 480, h = Math.round(w * S.photo.h / S.photo.w), cv = D.createElement("canvas"); cv.width = w * 2 + 12; cv.height = h; cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "The photo beside the satellite picture of the proposed place, with the pieces that agree numbered on both");
    var g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, h); g.drawImage(S.photo.cv, 0, 0, w, h);
    g.save(); g.beginPath(); g.rect(w + 12, 0, w, h); g.clip(); g.translate(w + 12 + w / 2, h / 2); g.rotate(-q.rot * RAD); var k = w / (q.width / r.M.mpp); g.scale(k, k); g.drawImage(r.M.cv, -q.px, -q.py); g.restore();
    var no = 0; q.pieces.forEach(function (p) {
      if (!p || !p.ok) return; no++; var x = (p.i % 6 + 0.5) / 6 * w, y = ((p.i / 6 | 0) + 0.5) / 4 * h;
      [x, x + w + 12].forEach(function (X) { g.beginPath(); g.arc(X, y, 11, 0, 7); g.fillStyle = "#ffd400"; g.fill(); g.lineWidth = 1.5; g.strokeStyle = "#111"; g.stroke(); g.fillStyle = "#111"; g.font = "bold 12px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(no), X, y + 0.5); });
    });
    host.innerHTML = ""; host.appendChild(cv);
  }

  /* ---------- the window ---------- */
  var CSS = "#pplace{position:fixed;inset:0;z-index:100000;overflow:auto;background:rgba(0,0,0,.45);padding:16px}#pplace[hidden]{display:none}" +
    "#pplace .cbox{max-width:820px;margin:0 auto;background:var(--surface,#fff);color:var(--ink,#111);border-radius:8px;padding:10px 16px 72px;font-size:13px;line-height:1.45;box-shadow:0 6px 24px rgba(0,0,0,.3)}" +
    "#pplace .chead{display:flex;align-items:center;gap:8px;position:sticky;top:-16px;background:var(--surface,#fff);padding:6px 0;z-index:1}#pplace .chead h2{margin:0;font-size:16px;flex:1}" +
    "#pplace button,#pplace select{font:inherit;font-size:13px;min-height:40px;border:1px solid var(--line,#bbb);background:var(--surface,#fff);color:inherit;border-radius:6px;padding:4px 10px}#pplace button{cursor:pointer}" +
    "#pplace button.pri{background:#0b7285;border-color:#0b7285;color:#fff;font-weight:700}#pplace button[aria-pressed=true]{background:var(--accent-soft,#e3f2f4);border-color:var(--accent,#0b7285);font-weight:600}" +
    "#pplace .row{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;margin:8px 0}#pplace .mut{color:var(--muted,#555)}#pplace .err{color:#b71c1c}" +
    "#pplace .drop{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;min-height:150px;border:2px dashed var(--line,#999);border-radius:8px;padding:16px;text-align:center;cursor:pointer;margin:8px 0}#pplace .drop b{font-size:15px}#pplace .drop.over,#pplace .drop:focus-within{border-color:#0b7285;background:var(--accent-soft,#e3f2f4)}" +
    "#pplace .drop input{position:absolute;width:1px;height:1px;opacity:0}#pplace .pic{position:relative;display:inline-block;max-width:100%;touch-action:none;cursor:crosshair;user-select:none}#pplace .pic img{display:block;max-width:100%;max-height:38vh;-webkit-user-drag:none}" +
    "#pplace .pic i{position:absolute;background:rgba(20,20,20,.72);border:1px solid #ffd400;pointer-events:none}#pplace .bar{height:8px;background:var(--line,#ddd);border-radius:4px;overflow:hidden}#pplace .bar i{display:block;height:100%;background:#0b7285;width:0}" +
    "#pplace .verd{border-left:4px solid #5f6b73;padding:6px 10px;background:var(--surface2,#f4f7f8);margin:10px 0}#pplace .verd.strong{border-color:#2b8a3e}#pplace .verd.possible{border-color:#e67700}#pplace .pair canvas{width:100%;height:auto;display:block;border-radius:4px}" +
    "#pplace .note{font-size:11.5px;color:var(--muted,#555);border-top:1px solid var(--line,#ddd);margin-top:10px;padding-top:6px}#pplace .tag{font-size:10.5px;font-weight:400;border:1px solid var(--line,#bbb);border-radius:3px;padding:0 4px;white-space:nowrap}" +
    "@media (max-width:700px){#pplace{padding:6px}#pplace button,#pplace select{font-size:16px}}";
  function ensure() {
    if (el) return el;
    var st = D.createElement("style"); st.id = "pplace-css"; st.textContent = CSS; D.head.appendChild(st);
    el = D.createElement("div"); el.id = "pplace"; el.hidden = true; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Find the place in a photo"); el.innerHTML = '<div class="cbox"></div>'; D.body.appendChild(el);
    el.addEventListener("click", function (e) {
      if (e.target === el) return close();
      var b = e.target.closest && e.target.closest("[data-pp]"); if (!b || b.tagName !== "BUTTON") return; var k = b.getAttribute("data-pp"), m;
      if (k === "close") close(); else if (k === "new") { stop(); wipe(); paint(); } else if (k === "above" || k === "ground") { stop(); S.view = k; paint(); }
      else if (k === "run") run(); else if (k === "stop") { stop(); paint(); } else if (k === "uncover") { S.covers.pop(); S.res = null; lay.clearLayers(); paint(); }
      else if (k === "gps") { map.setView([S.photo.gps.lat, S.photo.gps.lon], Math.max(map.getZoom(), 16)); drawBox(); }
      else if (k === "sky") { var ph = S.photo; W.OSAP_SKYLINE.open({ url: ph.url, name: ph.name, sha: ph.sha }); el.hidden = true; boxLay.clearLayers(); }
      else if (k === "copy") { try { navigator.clipboard.writeText(JSON.stringify(S.res.record, null, 2)).then(function () { b.textContent = "Copied"; }, function () { b.textContent = "Copy was blocked"; }); } catch (x) { b.textContent = "Copy was blocked"; } }
      else if (k === "point") { var q = S.res.shown[S.sel]; try { W.OSAP_ATAK.pts.add(Lf.latLng(q.lat, q.lon), "Photo place (" + (S.res.grade === "strong" ? "strong" : "possible") + " match, not verified)"); S.note = "Saved as a point on this device."; } catch (x) { S.note = "The point could not be saved."; } paint(); }
      else if ((m = /^sel:(\d)$/.exec(k))) { S.sel = +m[1]; paint(); drawMap(true); }
    });
    el.addEventListener("change", function (e) {
      var k = e.target.getAttribute("data-pp"), v = +e.target.value;
      if (k === "file") { if (e.target.files && e.target.files[0]) setFile(e.target.files[0]); return; }
      if (k === "width" && (v === 0 || WIDTHS.indexOf(v) >= 0)) P.width = v; else if (k === "box" && BOXES.indexOf(v) >= 0) P.box = v; else return;
      save(); S.res = null; S.err = ""; lay.clearLayers(); paint();
    });
    /* drop anywhere on the window; without this the browser would open the picture in place of OSAP */
    ["dragenter", "dragover", "dragleave", "drop"].forEach(function (t) { el.addEventListener(t, function (e) {
      e.preventDefault(); var d = el.querySelector(".drop"); if (d) d.classList.toggle("over", t === "dragenter" || t === "dragover");
      if (t === "drop") { var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) setFile(f); else { S.err = "Drop the picture file itself. A picture dragged from a web page may arrive as a link only: save it first."; paint(); } }
    }); });
    D.addEventListener("paste", function (e) { if (!isOpen()) return; var f = e.clipboardData && Array.prototype.filter.call(e.clipboardData.files || [], function (x) { return /^image\//.test(x.type); })[0]; if (f) { e.preventDefault(); setFile(f); } });
    D.addEventListener("keydown", function (e) { if (e.key === "Escape" && isOpen()) close(); });
    /* drag on the photo to cover a label, an arrow or a logo */
    var dr = null; function pos(e, i) { var r = i.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))]; }
    el.addEventListener("pointerdown", function (e) { var p = e.target.closest && e.target.closest(".pic"); if (!p || S.busy) return; e.preventDefault(); var i = p.querySelector("img"); dr = { i: i, p: p, a: pos(e, i), n: D.createElement("i") }; p.appendChild(dr.n); });
    D.addEventListener("pointermove", function (e) { if (!dr) return; var b = pos(e, dr.i); dr.b = [Math.min(dr.a[0], b[0]), Math.min(dr.a[1], b[1]), Math.max(dr.a[0], b[0]), Math.max(dr.a[1], b[1])]; cover(dr.n, dr.b); });
    D.addEventListener("pointerup", function () { if (!dr) return; var b = dr.b; dr = null; if (b && b[2] - b[0] > 0.015 && b[3] - b[1] > 0.015 && S.covers.length < 40) { S.covers.push(b); S.res = null; lay.clearLayers(); } paint(); });
    map.on("move", function () { if (isOpen()) drawBox(); });
    if (W.OSAP_SPLIT) W.OSAP_SPLIT.add(el, ".chead");
    return el;
  }
  function cover(n, b) { n.style.left = b[0] * 100 + "%"; n.style.top = b[1] * 100 + "%"; n.style.width = (b[2] - b[0]) * 100 + "%"; n.style.height = (b[3] - b[1]) * 100 + "%"; }
  function open(o) { ensure(); el.hidden = false; paint(); if (o && o.file) setFile(o.file); return true; }
  function close() { if (!el) return; stop(); el.hidden = true; lay.clearLayers(); boxLay.clearLayers(); }
  function isOpen() { return !!(el && !el.hidden); }

  function verdict(r) {
    var q = r.shown[0];
    if (r.grade === "strong") return "<b>Strong match.</b> " + q.agree + " of " + q.of + " pieces of the photo land in the right place on their own, and no other place in the box comes close.";
    if (r.grade === "possible") return "<b>Possible match.</b> " + q.agree + " of " + q.of + " pieces agree, which is not enough to be sure. Compare the two pictures by eye before you use it.";
    return "<b>No match in this box.</b> OSAP found nowhere here that fits the photo well enough to show you. The place may be outside the box, the ground width may be off, the photo may be slanted, or the site may have changed.";
  }
  function paint() {
    if (!el) return; var p = S.photo, r = S.res;
    var h = '<div class="chead"><h2>Find the place in a photo <span class="tag" title="Never a confirmation">Proposals</span></h2>' + (W.OSAP_SPLIT ? W.OSAP_SPLIT.btn() : "") + '<button type="button" data-pp="close" aria-label="Close Find the place in a photo">Close</button></div>';
    if (!p) h += '<label class="drop"><b>Drop a photo here</b><span class="mut">or click to choose one, or paste it</span><input type="file" accept="image/*" data-pp="file" aria-label="Choose a photo"></label>' + (S.stage ? '<p class="mut" role="status">' + esc(S.stage) + "</p>" : "") + '<p class="mut">The photo stays on this device.</p>';
    else {
      h += '<div class="row"><span>' + esc(p.name) + '</span><button type="button" data-pp="new">Use another photo</button></div>';
      if (p.gps) h += '<div class="verd strong"><b>The camera saved a position in this file:</b> ' + p.gps.lat.toFixed(5) + ", " + p.gps.lon.toFixed(5) + (mgrs(p.gps.lat, p.gps.lon) ? " (" + esc(mgrs(p.gps.lat, p.gps.lon)) + ")" : "") + '. It can be edited, so check it. <button type="button" data-pp="gps">Go there</button></div>';
      h += '<div class="row" role="group" aria-label="How the photo was taken"><button type="button" data-pp="above" aria-pressed="' + (S.view === "above") + '">Taken from above</button><button type="button" data-pp="ground" aria-pressed="' + (S.view === "ground") + '">Taken from the ground</button></div>';
      h += '<div class="pic"><img alt="' + esc(p.name) + '" src="' + esc(p.url) + '" draggable="false"></div>';
      if (S.view === "ground") h += "<p>OSAP cannot match a street or room by itself: satellite pictures show roofs, not walls. If hills or mountains show behind the scene, Skyline match can search the map area for the spot.</p>" + (W.OSAP_SKYLINE ? '<div class="row"><button type="button" class="pri" data-pp="sky">Open Skyline match with this photo</button></div>' : "");
      else {
        h += '<div class="row"><span class="mut">Drag over labels, arrows or logos to leave them out.</span>' + (S.covers.length ? '<button type="button" data-pp="uncover">Remove the last cover</button>' : "") + "</div>";
        h += '<div class="row"><label>Ground across the photo <select data-pp="width"' + (S.busy ? " disabled" : "") + '><option value="0">Not sure</option>' + WIDTHS.map(function (v) { return '<option value="' + v + '"' + (v === P.width ? " selected" : "") + ">about " + v + " m</option>"; }).join("") + "</select></label>" +
          '<label>Search <select data-pp="box"' + (S.busy ? " disabled" : "") + ">" + BOXES.map(function (v) { return '<option value="' + v + '"' + (v === P.box ? " selected" : "") + ">" + v + " × " + v + " km</option>"; }).join("") + "</select></label></div>";
        h += '<div class="row">' + (S.busy ? '<button type="button" data-pp="stop">Stop</button><span class="mut" data-pp-stage role="status">' + esc(S.stage) + "</span>" : '<button type="button" class="pri" data-pp="run">Find this place</button><span class="mut">Searches the dashed box in the middle of the map.</span>') + "</div>" + (S.busy ? '<div class="bar" role="progressbar" aria-label="Search progress"><i></i></div>' : "");
        if (r) {
          h += '<div class="verd ' + r.grade + '" role="status">' + verdict(r) + "</div>";
          if (r.fails.length) h += '<p class="err">Not finished: ' + esc(r.fails.join("; ")) + "</p>";
          var q = r.shown[S.sel];
          if (q) {
            if (r.shown.length > 1) h += '<div class="row" role="group" aria-label="Proposals">' + r.shown.map(function (x, i) { return '<button type="button" data-pp="sel:' + i + '" aria-pressed="' + (i === S.sel) + '">Proposal ' + (i + 1) + " (" + x.agree + "/" + x.of + ")</button>"; }).join("") + "</div>";
            h += '<div class="pair"></div><p class="mut">Left: the photo. Right: satellite, turned to match. Numbers mark pieces that agree. Imagery © Esri and its suppliers.</p>';
            h += "<p><b>" + q.lat.toFixed(5) + ", " + q.lon.toFixed(5) + "</b>" + (mgrs(q.lat, q.lon) ? " · " + esc(mgrs(q.lat, q.lon)) : "") + "<br>The photo covers about " + q.width + " m of ground. Its top edge points " + ("00" + Math.round(q.rot) % 360).slice(-3) + "°.</p>";
            h += '<div class="row"><button type="button" data-pp="point">Save as a point</button><button type="button" data-pp="copy">Copy the record</button>' + (S.note ? '<span role="status">' + esc(S.note) + "</span>" : "") + "</div><p>This shows where the photo was taken. It does not show when, who took it, or what happened there.</p>";
          } else h += '<div class="row"><button type="button" data-pp="copy">Copy the record</button></div>';
        }
        h += '<div class="note">Works best looking straight down, on built-up ground, when the photo covers 600 m or more; about half are found at 300 m, and close-ups usually give no match. Slanted views, forest, water, sand and rows of identical houses usually give no match. The photo stays on this device; the map host sees only which area was searched.</div>';
      }
    }
    if (S.err) h += '<p class="err" role="alert">' + esc(S.err) + "</p>";
    el.firstElementChild.innerHTML = h;
    var pic = el.querySelector(".pic"); if (pic) S.covers.forEach(function (b) { var n = D.createElement("i"); cover(n, b); pic.appendChild(n); });
    pair(el.querySelector(".pair")); paintProg(); drawBox();
  }
  function paintProg() { if (!el) return; var i = el.querySelector(".bar i"), s = el.querySelector("[data-pp-stage]"); if (i) i.style.width = Math.round(S.prog * 100) + "%"; if (s && s.textContent !== S.stage) s.textContent = S.stage; }

  /* Photo and video check: a button under a photo or a frame */
  D.addEventListener("click", function (e) {
    if (!(e.target.closest && e.target.closest("[data-phc-pp]"))) return;
    var f = W.OSAP_PHOTOCHECK && W.OSAP_PHOTOCHECK._state && W.OSAP_PHOTOCHECK._state.file; if (!f || !f.blob) return;
    W.OSAP_PHOTOCHECK.close(); open({ file: new File([f.blob], f.name || "photo", { type: f.type || f.blob.type || "image/jpeg" }) });
  });

  W.OSAP_PHOTOPLACE = { open: open, close: close, isOpen: isOpen, setFile: setFile, run: run, set: function (o) { if (o.width != null) P.width = o.width; if (o.box) P.box = o.box; paint(); }, result: function () { return S.res ? S.res.record : null; },
    state: function () { return { busy: S.busy, stage: S.stage, err: S.err, photo: !!S.photo, view: S.view, covers: S.covers.length, grade: S.res ? S.res.grade : "", secs: S.res ? S.res.secs : 0, onMap: lay.getLayers().length }; } };
})();
