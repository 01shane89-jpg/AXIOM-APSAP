/* AXIOM OSAP: street pictures on the map (asked for by a daily geolocator, 29 Dec 2026: Street View, Panoramas and Mapillary; owner the
   same day: "Let's add all his suggestions", and "Yes" to a free Mapillary key). Map overlays > Map display > Street pictures.
   Zoomed in to street level, each dot is one street-level picture, with a short line the way the camera faced; tap it for the picture,
   the day it was taken, the direction and who made it. Sources, one interface (assets/osap-preview.js PROVIDERS): KartaView and
   Panoramax with no key, and Mapillary once the site has its token. Google Street View and Yandex Panoramas may not be shown on
   another map, so they stay links.
   KartaView answers for a circle of at most 500 m, so the view is asked in fixed squares of about 700 m, each kept for this visit;
   Panoramax is asked for the same squares. Both give a limited number a square; when one reaches it, the note says it holds more.
   Mapillary holds thousands of pictures a block, so its own coverage squares (zoom 14, about 2 km) are read instead: every picture's
   place, day and direction. Where dots would sit on each other the newest is drawn and the note says so; the picture itself is asked
   for when its dot is tapped. Only the squares' positions, and the tapped picture's id, are sent. No picture is stored.
   A 360° picture opens in a view that turns (assets/osap-pano.js), with the part on screen drawn as a wedge on the map.
   A picture shows how a place looked that day, not now. window.OSAP_STREETPICS {start, stop, state}. */
(function () {
  "use strict";
  var W = window, D = document, L = W.L, map = W.__asapMap, ZMIN = 16, MAXCELL = 24, STEP = 0.0063;
  var COL = { kartaview: "#1c7ed6", panoramax: "#e8590c", mapillary: "#05a65b" }, FACE = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var on = false, grp = null, rend = null, cells = {}, order = [], run = 0, T = 0, kept = [], say = function () {}, pics = [], bad = [], more = [], sq14 = [], P = null, wait = null, GAP = 22;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function providers() {
    if (P) return Promise.resolve(P);
    if (!wait) wait = new Promise(function (ok, no) {
      function got() { if (!W.OSAP_PREVIEW) { wait = null; no(new Error("did not load")); return; } var A = W.OSAP_PREVIEW.PROVIDERS; P = W.OSAP_PREVIEW.STREET.map(function (k) { return A[k]; }); ok(P); }
      if (W.OSAP_PREVIEW) { got(); return; }
      var s = D.createElement("script"); s.src = "assets/osap-preview.js"; s.onload = got; s.onerror = function () { s.remove(); wait = null; no(new Error("did not load")); }; D.head.appendChild(s);
    });
    return wait;
  }
  /* the fixed squares over the view: rows STEP degrees high, as wide on the ground as they are high */
  function squares(b) {
    var out = [], r0 = Math.floor(b.getSouth() / STEP), r1 = Math.floor(b.getNorth() / STEP);
    for (var r = r0; r <= r1; r++) {
      var la = (r + 0.5) * STEP, w = STEP / Math.max(0.05, Math.cos(la * Math.PI / 180));
      for (var c = Math.floor(b.getWest() / w); c <= Math.floor(b.getEast() / w); c++) out.push({ k: r + "," + c, la: la, lo: (c + 0.5) * w });
    }
    return out;
  }
  function ask(p, q) {
    var k = p.id + "|" + q.k, c = cells[k]; if (c) return c;
    c = cells[k] = p.find(q.la, q.lo, 500, p.id === "panoramax" ? 300 : 150); order.push(k);
    c.catch(function () { if (cells[k] === c) delete cells[k]; });
    while (order.length > 300) delete cells[order.shift()];
    return c;
  }
  /* Mapillary's zoom 14 squares over the view, the last 6 kept; k: how many times round the world the view is */
  function squares14(b) {
    var a = map.project(b.getNorthWest(), 14).divideBy(256).floor(), z = map.project(b.getSouthEast(), 14).divideBy(256).floor(), out = [];
    for (var y = Math.max(0, a.y); y <= Math.min(16383, z.y); y++) for (var x = a.x; x <= z.x; x++) out.push({ x: x, y: y, wx: ((x % 16384) + 16384) % 16384 });
    return out;
  }
  function ask14(p, q) {
    var k = q.wx + "," + q.y, i, c = null;
    for (i = 0; i < kept.length; i++) if (kept[i].k === k) { c = kept.splice(i, 1)[0]; break; }
    if (!c) { c = { k: k, t: p.tile(q.wx, q.y) }; c.t.catch(function () { kept = kept.filter(function (o) { return o !== c; }); }); }
    kept.push(c); while (kept.length > 6) kept.shift();
    return c.t;
  }
  function soon() { clearTimeout(T); T = setTimeout(load, 500); }
  function load() {
    if (!on) return;
    var my = ++run, b = map.dataBounds();
    if (map.getZoom() < ZMIN) { pics = []; bad = []; more = []; sq14 = []; draw(); say("Zoom in to street level to see street pictures" + (map.getMaxZoom() < ZMIN ? ": pick Satellite or Hybrid in Base map, which zoom that close." : ".")); return; }
    var qs = squares(b); if (qs.length > MAXCELL) { pics = []; bad = []; more = []; sq14 = []; draw(); say("Zoom in a little more to see street pictures."); return; }
    say("Looking for street pictures…");
    providers().then(function (ps) {
      var jobs = [], all = {}, miss = {}, big = {}, got = [], i = 0, n = 0;
      ps.forEach(function (p) { if (p.tile) squares14(b).forEach(function (q) { jobs.push([p, q, 1]); }); });
      qs.forEach(function (q) { ps.forEach(function (p) { if (!p.tile) jobs.push([p, q]); }); });
      function next() {
        if (my !== run || i >= jobs.length) return Promise.resolve();
        var j = jobs[i++];
        return (j[2] ? ask14(j[0], j[1]).then(function (t) { got.push({ q: j[1], t: t }); }) : ask(j[0], j[1]).then(function (cs) { if (cs.more) big[j[0].name] = 1; cs.forEach(function (c) { all[c.prov + c.id] = c; }); })).then(null, function () { miss[j[0].name] = 1; }).then(function () {
          if (my !== run) return; n++;
          if (n === jobs.length || n % 6 === 0) { pics = Object.keys(all).map(function (k) { return all[k]; }); bad = Object.keys(miss); more = Object.keys(big); sq14 = got.slice(); draw(); if (n === jobs.length) tell(ps); }
          return next();
        });
      }
      for (var t = 0; t < 4; t++) next();
    }, function () { if (my === run) say("Street pictures could not start. Check the connection, then switch them off and on."); });
  }
  function idOf(hi, lo) { return hi && W.BigInt ? String(W.BigInt(hi) * W.BigInt(4294967296) + W.BigInt(lo)) : String(hi * 4294967296 + lo); }
  /* Mapillary's pictures in view: how many there are, and the newest in each spot of GAP pixels */
  function seen14() {
    var z = map.getZoom(), pb = map.getPixelBounds(), n = 0, spot = {}, out = [];
    sq14.forEach(function (s) {
      var t = s.t, k = 256 * Math.pow(2, z - 14), f = k / t.ext, ox = s.q.x * k, oy = s.q.y * k;
      for (var i = 0; i < t.n; i++) {
        var x = ox + t.x[i] * f, y = oy + t.y[i] * f; if (x < pb.min.x || x > pb.max.x || y < pb.min.y || y > pb.max.y) continue;
        /* a square carries a margin of its neighbors: those pictures are counted once, in their own square */
        if (t.x[i] < 0 || t.y[i] < 0 || t.x[i] >= t.ext || t.y[i] >= t.ext) continue;
        n++; var g = Math.floor(x / GAP) + "," + Math.floor(y / GAP), o = spot[g]; if (!o || t.t[i] > o.t.t[o.i]) spot[g] = { t: t, i: i, x: x, y: y };
      }
    });
    Object.keys(spot).forEach(function (g) {
      var o = spot[g], t = o.t, i = o.i, ll = map.unproject([o.x, o.y], z), id = idOf(t.hi[i], t.lo[i]);
      out.push({ ll: ll, c: { prov: "mapillary", id: id, lat: ll.lat, lon: L.Util.wrapNum(ll.lng, [-180, 180], true), date: t.t[i] > 0 ? t.t[i] : null, hd: t.hd[i] >= 0 ? t.hd[i] : null, pano: !!t.pano[i], img: "", page: "https://www.mapillary.com/app/?pKey=" + id + "&focus=photo", ask: 1 } });
    });
    return { n: n, list: out };
  }
  function seen() { var b = map.dataBounds(), cx = b.getCenter().lng; return pics.map(function (c) { return { c: c, ll: L.latLng(c.lat, c.lon + 360 * Math.round((cx - c.lon) / 360)) }; }).filter(function (x) { return b.contains(x.ll); }); }
  function tell(ps) {
    var ml = seen14(), n = seen().length + ml.n, names = ps.map(function (p) { return p.name; }), good = names.filter(function (x) { return bad.indexOf(x) < 0; });
    say((n ? n + (n === 1 ? " street picture" : " street pictures") + " in view." + (ml.n > ml.list.length ? " Where Mapillary has several in one spot, the dot is the newest; zoom in for the rest." : "") + (more.length ? " " + more.join(" and ") + (more.length > 1 ? " hold" : " holds") + " more here than can be listed at once, so a street without a dot may still have some." : "") : good.length ? good.join(" and ") + (good.length > 1 ? " hold" : " holds") + " no street picture in this view." : "") +
      (bad.length ? " " + bad.join(" and ") + " did not answer, so pictures may be missing; move the map to try again." : ""));
  }
  function draw() {
    if (!grp) return;
    /* the dot whose box is open stays, or opening it (which can move the map) would close it again */
    var open = null; grp.eachLayer(function (l) { if (on && l.pid && l.isPopupOpen()) open = l; else grp.removeLayer(l); }); if (!on) return;
    var z = map.getZoom();
    seen().concat(seen14().list).forEach(function (x) {
      var c = x.c, col = COL[c.prov] || "#555", id = c.prov + c.id, m; if (open && open.pid === id) return;
      if (c.hd != null && !c.pano && z >= 17) {
        var a = map.project(x.ll, z), h = c.hd * Math.PI / 180;
        L.polyline([x.ll, map.unproject([a.x + 15 * Math.sin(h), a.y - 15 * Math.cos(h)], z)], { renderer: rend, pane: "streetpane", color: col, weight: 3, interactive: false }).addTo(grp);
      }
      m = L.circleMarker(x.ll, { renderer: rend, pane: "streetpane", radius: z >= 18 ? 6 : 4.5, color: "#fff", weight: c.pano ? 2.5 : 1, fillColor: col, fillOpacity: 1, bubblingMouseEvents: false }); m.pid = id; m.addTo(grp);
      if (c.ask) m.on("click", function () { fetchPic(m, c); }); else m.bindPopup(function () { return pop(c); }, { maxWidth: 320 });
    });
    key();
  }
  /* a Mapillary dot: its picture is asked for now, and the box opens with it, or with what is known and why there is no picture */
  var want = 0;
  function fetchPic(m, c) {
    var my = ++want, p = P.filter(function (x) { return x.id === c.prov; })[0];
    function show(x) { if (my !== want || !on) return; if (!grp.hasLayer(m)) { var id = m.pid; m = null; grp.eachLayer(function (l) { if (l.pid === id) m = l; }); if (!m) return; }   /* drawn again meanwhile */ if (x.img) m.off("click"); m.unbindPopup(); m.bindPopup(function () { return pop(x); }, { maxWidth: 320 }); m.openPopup(); }
    p.one(c.id).then(function (x) { if (!isFinite(x.lat) || !isFinite(x.lon)) { x.lat = c.lat; x.lon = c.lon; } show(x); }, function () { show(c); });
  }
  /* ---------- looking round in a 360° picture (assets/osap-pano.js, loaded when first asked for) ---------- */
  var round = {}, cone = null, pload = 0, pwant = 0;
  function noCone() { if (cone) { map.removeLayer(cone); cone = null; } }
  /* the part of the street on screen, as a wedge on the map */
  function aim(c, hd, fov) {
    if (!on || hd == null) { noCone(); return; }
    var z = map.getZoom(), ll = L.latLng(c.lat, c.lon + 360 * Math.round((map.getCenter().lng - c.lon) / 360)), a = map.project(ll, z), pts = [ll], i, h;
    for (i = -4; i <= 4; i++) { h = (hd + i * fov / 8) * Math.PI / 180; pts.push(map.unproject([a.x + 70 * Math.sin(h), a.y - 70 * Math.cos(h)], z)); }
    if (cone) cone.setLatLngs(pts); else cone = L.polygon(pts, { renderer: rend, pane: "streetpane", color: "#ffd43b", weight: 2, fillColor: "#ffd43b", fillOpacity: 0.35, interactive: false }).addTo(map);
  }
  function lookRound(c, btn) {
    var my = ++pwant;
    function go() {
      if (my !== pwant || !on) return;
      var p = P.filter(function (x) { return x.id === c.prov; })[0], d = c.date ? new Date(c.date) : null, last = null, redo = function () { if (last) aim(c, last[0], last[1]); };
      /* KartaView's smaller size is a piece cut out of the picture, so only its full one can be turned */
      var urls = (c.prov === "kartaview" ? [c.full] : [c.prov === "panoramax" ? c.img : c.full, c.prov === "panoramax" ? c.full : c.orig]).filter(function (u, i, a) { return u && a.indexOf(u) === i; });
      if (W.ASAP_PHONE && W.ASAP_PHONE.close) { try { W.ASAP_PHONE.close(); } catch (e) {} }
      map.closePopup(); map.on("zoomend", redo);
      W.OSAP_PANO.open({ urls: urls, hd: c.hd, rot: c.rot, host: map.getContainer(), flat: c.full || c.img, page: c.page, pageName: p.name,
        title: "360° picture" + (d ? ", " + d.getUTCDate() + " " + MON[d.getUTCMonth()] + " " + d.getUTCFullYear() : ""), credit: p.attribution(c) + (c.hd == null ? "" : ". The direction comes from the camera and can be wrong"),
        turned: function (hd, fov) { last = [hd, fov]; aim(c, hd, fov); }, closed: function () { map.off("zoomend", redo); noCone(); } });
      /* the spot stays in view above the panel */
      var q = map.latLngToContainerPoint([c.lat, c.lon]), h = map.getSize().y, want = h * 0.26; if (q.y > h * 0.42 || q.y < 40) map.panBy([0, q.y - want], { animate: false });
    }
    if (W.OSAP_PANO) { go(); return; }
    if (btn) { btn.disabled = true; } if (pload) return;
    pload = 1; var s = D.createElement("script"); s.src = "assets/osap-pano.js";
    s.onload = function () { pload = 0; if (btn) btn.disabled = false; go(); };
    s.onerror = function () { pload = 0; s.remove(); if (btn) { btn.disabled = false; btn.querySelector("span").textContent = "Did not load. Tap to try again"; } };
    D.head.appendChild(s);
  }
  D.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-stp360]"), c = b && round[b.getAttribute("data-stp360")]; if (c) { e.preventDefault(); lookRound(c, b); } });
  /* the small picture is asked for the way the turning view asks (crossorigin), or the browser's kept copy could not be drawn there */
  function pop(c) {
    if (c.pano && c.img) round[c.prov + c.id] = c;
    var p = P.filter(function (x) { return x.id === c.prov; })[0], d = c.date ? new Date(c.date) : null, age = d ? Math.floor((Date.now() - c.date) / 864e5) : 0;
    var ago = !d ? "" : age < 60 ? age + (age === 1 ? " day ago" : " days ago") : age < 730 ? Math.round(age / 30.44) + " months ago" : Math.floor(age / 365.25) + " years ago";
    var g = W.OSAP_ATAK && W.OSAP_ATAK.fmt ? W.OSAP_ATAK.fmt(c.lat, c.lon) : c.lat.toFixed(5) + ", " + c.lon.toFixed(5);
    return '<div class="pop osap-stp"><div class="tier">Street picture · ' + esc(p.name) + "</div>" +
      (!c.img ? '<p class="obs">' + esc(p.name) + " did not send this picture. Tap the dot to try again, or open it on " + esc(p.name) + ".</p>" : c.pano ? '<button type="button" class="stp360" data-stp360="' + esc(c.prov + c.id) + '"><img crossorigin="anonymous" src="' + esc(c.img) + '" alt="" referrerpolicy="no-referrer"><span>Look around (360°)</span></button>' : '<a href="' + esc(c.full || c.img) + '" target="_blank" rel="noopener noreferrer" title="Open the full picture in a new tab"><img src="' + esc(c.img) + '" alt="Street picture' + (d ? " taken " + d.getUTCDate() + " " + MON[d.getUTCMonth()] + " " + d.getUTCFullYear() : "") + '" referrerpolicy="no-referrer"></a>') +
      "<dl><dt>Taken</dt><dd>" + (d ? "<b>" + d.getUTCDate() + " " + MON[d.getUTCMonth()] + " " + d.getUTCFullYear() + "</b> (" + ago + ")" : "date not given") + "</dd>" +
      "<dt>Facing</dt><dd>" + (c.pano ? "all round (360° picture)" : c.hd == null ? "not given" : FACE[Math.round(c.hd / 45) % 8] + " (" + Math.round(c.hd) % 360 + "°)") + "</dd><dt>Position</dt><dd>" + esc(g) + "</dd></dl>" +
      '<p class="obs">How it looked that day, not now. The date, place and direction come from the camera and can be wrong. ' + p.attribution(c).replace(/[&<>]/g, function (x) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;" }[x]; }) +
      (c.page ? ' · <a href="' + esc(c.page) + '" target="_blank" rel="noopener noreferrer">Open on ' + esc(p.name) + "</a>" : "") + (c.pano && c.img ? ' · <a href="' + esc(c.full || c.img) + '" target="_blank" rel="noopener noreferrer">Flat picture</a>' : "") + "</p></div>";
  }
  function key() {
    if (!W.OSAP_LEGEND) return;
    W.OSAP_LEGEND.set("streetpics", !on || !P ? "" : "<h3>Street pictures</h3>" + P.map(function (p) { return '<p class="mlkey" style="margin:2px 0"><span style="background:' + COL[p.id] + ';border-radius:50%"></span>' + esc(p.name) + "</p>"; }).join("") +
      '<p class="mlkey" style="margin:2px 0">The short line shows which way the camera faced; a thick white ring is a 360° picture you can turn.</p>', null);
  }
  var css = D.createElement("style"); css.textContent = ".osap-stp img{display:block;width:100%;min-height:120px;max-height:260px;object-fit:contain;background:#111;border-radius:4px;margin:4px 0}" +
    ".osap-stp .stp360{position:relative;display:block;width:100%;padding:0;margin:4px 0;border:0;border-radius:4px;overflow:hidden;background:#111;cursor:pointer}.osap-stp .stp360 img{margin:0;max-height:200px;object-fit:cover}.osap-stp .stp360 span{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);padding:9px 14px;border-radius:6px;background:rgba(16,24,32,.88);color:#fff;font:600 14px/1.2 'IBM Plex Sans',system-ui,sans-serif;white-space:nowrap}" +
    ".osap-stp .stp360:hover span{background:#0b7285}.osap-stp .stp360:focus-visible{outline:3px solid #1c7ed6;outline-offset:2px}"; D.head.appendChild(css);
  W.OSAP_STREETPICS = {
    /* tell: called with each line about what is on the map, for the switch's own note */
    start: function (tellFn) {
      if (tellFn) say = tellFn; if (on) return; on = true;
      if (!map.getPane("streetpane")) { map.createPane("streetpane"); map.getPane("streetpane").style.zIndex = 588; }
      rend = rend || L.canvas({ pane: "streetpane", padding: 0.1, tolerance: 5 }); grp = grp || L.layerGroup(); grp.addTo(map);
      map.on("moveend", soon); load();
    },
    stop: function () { if (!on) return; on = false; run++; pwant++; round = {}; if (W.OSAP_PANO) W.OSAP_PANO.close(); noCone(); clearTimeout(T); map.off("moveend", soon); grp.clearLayers(); map.removeLayer(grp); map.removeLayer(rend); pics = []; bad = []; more = []; sq14 = []; kept = []; want++; say(""); key(); },
    state: function () { return { on: on, n: pics.length, seen: on ? seen().length + seen14().n : 0, dots: on ? seen().length + seen14().list.length : 0, bad: bad.slice(), more: more.slice(), from: P ? P.map(function (p) { return p.id; }) : [] }; }
  };
})();
