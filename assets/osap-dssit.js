/* AXIOM OSAP: "Make sitrep" on a data set tab (owner 2026-12-23: "I want to have an option for data sets like this to create a
   sitrep based on the information in the details pane and on the map").
   The button beside Summarize (assets/osap-viewrep.js) reads every day of news in the page's period, takes the tab's reports and
   the map's view, and opens a one-page draft in the report builder (assets/osap-rb.js, Full plan). The analyst unticks what does
   not belong, corrects wording and exports the PDF. This file holds that draft's editor, its map and its page; the rules (what
   is copied, the counts, the check) are in assets/osap-rb-core.js and tested in tests/rb_core.test.mjs.
   - Information only: no judgments, likelihood words or outlook; the check flags them.
   - Researched records and headlines are listed and counted apart, and the age of the newest record is printed.
   - A machine-translated line prints its original under it until the analyst says the English was checked.
   - Nothing from an owner-only feature is copied, whoever is signed in (ownerOnly in the core).
   - It reads the tab; it never changes a record. No AI, nothing leaves the device. */
(function () {
  "use strict";
  var W = window, D = document, C = W.OSAP_RB_CORE;
  if (!C || /[?&](watchscan|wopen)=/.test(location.search)) return;
  var PAGE_H = 940;   /* what fits on one Letter page inside the PDF's margins (assets/osap-pdf.js), at 96 px an inch */

  function A() { return W.TSAP && W.TSAP.areaApi; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function clip(s, n) { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s; }
  function pl(n, w) { return n + " " + w + (n === 1 ? "" : "s"); }
  function mon(ms) { return C.dayTxt(ms).split(" ")[1]; }
  function hm(ms) { return new Date(ms).toISOString().slice(11, 16).replace(":", ""); }

  /* ---------- from the tab to a draft ---------- */
  function mapBox() {
    try { var b = W.__asapMap.getBounds(); return [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()]; } catch (e) { return null; }
  }
  function fingerprints(ds, recs) {
    var a = A(), byU = {};
    recs.forEach(function (r) { byU[r.title + "|" + (r.url || "")] = r; });
    return Promise.all(ds.items.map(function (it) {
      var r = byU[it.t0 + "|" + it.url], p;
      try { p = r && a.fingerprint ? Promise.resolve(a.fingerprint(r)) : W.OSAP_RB.sha(C.canon({ title: it.t0, url: it.url, source: it.src, published: it.pub })); } catch (e) { p = Promise.resolve(""); }
      return p.then(function (h) { it.fp = /^[0-9a-f]{16,64}$/.test(h || "") ? h : ""; }, function () {});
    }));
  }
  var busy = false;
  function start(btn) {
    var a = A(), V = W.OSAP_VIEWREP, RB = W.OSAP_RB; if (!a || !V || !RB || busy) return Promise.resolve(false);
    if (!RB.planOk()) return Promise.resolve(false);
    var view = a.view(), box = mapBox(), label = btn ? btn.textContent : "";
    busy = true; if (btn) { btn.disabled = true; btn.textContent = "Reading reports…"; }
    function done() { busy = false; if (btn) { btn.disabled = false; btn.textContent = label; } }
    return V.readPeriod(function (n, m) { if (btn && m) btn.textContent = "Reading day " + Math.min(n + 1, m) + " of " + m + "…"; }).then(function (cv) {
      if (!cv) { RB.toast("The tab changed while reading. Tap Make sitrep again."); return false; }
      var recs = (a.viewRecords() || []).filter(function (r) { return r && !r.sof && r.title && a.inPeriod(r); });
      var all = a.viewRecords() || [], past = (a.records() || []).filter(function (r) { return r && r.layer === view && !a.inPeriod(r) && Date.parse(r.issued || r.ts) < Date.now(); });
      var ds = C.makeDs({ past: past, markers: all.some(function (r) { return r && r.sof; }), view: view, name: a.viewName(view), cc: a.cc, ccName: a.ccName(), period: a.periodLabel(), box: box, cover: cv, recs: recs, pool: cv.rows }, Date.now());
      ds.q = String((V._state && V._state.q) || "").slice(0, 100);
      if (!ds.items.length) { RB.toast("No reports on this tab in the period shown, so there is nothing to put in a sitrep. Try a longer period."); return false; }
      return fingerprints(ds, recs).then(function () { return RB.addDataset(ds, { title: a.viewName(view) + ", " + a.ccName() }); });
    }).then(function (r) { done(); return r; }, function (e) { done(); RB.toast("The sitrep could not be made: " + clip(e && e.message || e, 120)); return false; });
  }

  /* ---------- the map: outlines OSAP already holds, drawn light, with only this page's marks ---------- */
  var MW = 703, MH = 262, GUT = 176;
  function wx(lon, z) { return (lon + 180) / 360 * 256 * Math.pow(2, z); }
  function wy(lat, z) { var s = Math.sin(Math.max(-85, Math.min(85, lat)) * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * Math.pow(2, z); }
  function inBox(x, b) { return !b || (x.la >= b[0] && x.la <= b[2] && (x.lo >= b[1] && x.lo <= b[3] || x.lo + 360 <= b[3] || x.lo - 360 >= b[1])); }
  function marks(ds) {
    var on = ds.items.filter(function (x) { return x.on > 0 && x.la != null; }), inn = on.filter(function (x) { return inBox(x, ds.box); });
    return { all: on.length, use: inn, out: on.length - inn.length };
  }
  function frame(ds, use) {
    var b = ds.box, fw = MW, fh = MH;
    if (ds.frame !== "view" && use.length) {
      var la = use.map(function (x) { return x.la; }), lo = use.map(function (x) { return x.lo; });
      b = [Math.min.apply(null, la), Math.min.apply(null, lo), Math.max.apply(null, la), Math.max.apply(null, lo)];
      var gy = Math.max((b[2] - b[0]) * 0.09, (4.5 - (b[2] - b[0])) / 2), gx = Math.max((b[3] - b[1]) * 0.09, 0.3);   /* never closer than about 500 km top to bottom: the borders are drawn for that */
      b = [b[0] - gy, b[1] - gx, b[2] + gy, b[3] + gx]; fw = MW - 2 * GUT;
    }
    if (!b) b = [-55, -170, 70, 180];
    var w0 = Math.max(1e-6, wx(b[3], 0) - wx(b[1], 0)), h0 = Math.max(1e-6, wy(b[0], 0) - wy(b[2], 0));
    var z = Math.max(0.6, Math.min(11, Math.log(Math.min(fw / w0, fh / h0)) / Math.LN2));
    var cx = (wx(b[1], z) + wx(b[3], z)) / 2, cy = (wy(b[2], z) + wy(b[0], z)) / 2, x0 = cx - MW / 2, y0 = cy - MH / 2;
    return { z: z, x0: x0, y0: y0, lat: (b[0] + b[2]) / 2, px: function (la2, lo2) { return [wx(lo2, z) - x0, wy(la2, z) - y0]; } };
  }
  /* Natural Earth's default files draw Crimea as part of Russia. It is internationally recognized as Ukraine's, so the line between the
     two at Perekop is not drawn: an edge of that piece that also runs along Ukraine's outline is left out of both */
  function inCrimea(r) { return inside(34.1, 45.2, r); }
  function isthmus(feats) {
    var cr = null, ua = [];
    feats.forEach(function (f) { var g = f.geometry, n = f.properties && f.properties.n; if (!g || (n !== "Russia" && n !== "Ukraine")) return;
      (g.type === "Polygon" ? [g.coordinates] : g.coordinates).forEach(function (p) { if (n === "Russia" && inCrimea(p[0])) cr = p[0]; if (n === "Ukraine") ua.push(p[0]); }); });
    if (!cr || ua.some(inCrimea)) return null;
    function near(c, rings) { return rings.some(function (r) { return r.some(function (q) { return Math.abs(q[0] - c[0]) < 0.13 && Math.abs(q[1] - c[1]) < 0.13; }); }); }
    return { skip: function (ring, a, b) {
      if (ring !== cr && ua.indexOf(ring) < 0) return false;
      if (a[1] < 45.7 || b[1] < 45.7 || a[1] > 46.3 || b[1] > 46.3 || Math.min(a[0], b[0]) < 33.4 || Math.max(a[0], b[0]) > 35.1) return false;
      var other = ring === cr ? ua : [cr]; return near(a, other) && near(b, other);
    } };
  }
  /* d: the land, filled; l: the lines drawn over it; w and h: the picture's size when it is not this file's own map */
  function outlines(F, w, h) {
    var MW0 = w || MW, MH0 = h || MH;
    var feats = [].concat(((W.COUNTRY_BASE || {}).features) || [], ((W.WORLD_BASE || {}).features) || []), d = "", l = "", names = []; var ist = isthmus(feats);
    feats.forEach(function (f) {
      var g = f.geometry; if (!g) return;
      var polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [], big = null;
      polys.forEach(function (p) { p.forEach(function (ring, ri) {
        var x1 = 1e9, x2 = -1e9, y1 = 1e9, y2 = -1e9, sx = 0, sy = 0, sn = 0;
        var pts = ring.map(function (c) { var q = F.px(c[1], c[0]); if (q[0] < x1) x1 = q[0]; if (q[0] > x2) x2 = q[0]; if (q[1] < y1) y1 = q[1]; if (q[1] > y2) y2 = q[1]; return q; });
        if (x2 < -20 || x1 > MW0 + 20 || y2 < -20 || y1 > MH0 + 20) return;
        d += "M" + pts.map(function (q) { return q[0].toFixed(1) + " " + q[1].toFixed(1); }).join("L") + "Z";
        var pen = false; for (var k = 1; k < ring.length; k++) { if (ist && ist.skip(ring, ring[k - 1], ring[k])) { pen = false; continue; } if (!pen) l += "M" + pts[k - 1][0].toFixed(1) + " " + pts[k - 1][1].toFixed(1); l += "L" + pts[k][0].toFixed(1) + " " + pts[k][1].toFixed(1); pen = true; }
        if (ri === 0) {   /* where the country's name goes: the middle of the part on this map */
          var a = Math.max(x1, 0), b = Math.min(x2, MW0), c = Math.max(y1, 0), e = Math.min(y2, MH0), best = 0;
          for (var i = 1; i < 12; i++) for (var j = 1; j < 9; j++) { var px = a + (b - a) * i / 12, py = c + (e - c) * j / 9; if (inside(px, py, pts)) { sx += px; sy += py; sn++; } }
          best = (b - a) * (e - c) * sn / 88;
          if (sn && best > 2600 && (!big || best > big.a)) { var mx = sx / sn, my = sy / sn; if (inside(mx, my, pts)) big = { a: best, x: mx, y: my }; }
        }
      }); });
      if (big && f.properties && f.properties.n) names.push({ n: f.properties.n, x: big.x, y: big.y, a: big.a });
    });
    return { d: d, l: l, names: names.sort(function (p, q) { return q.a - p.a; }) };
  }
  function inside(x, y, P) {
    var c = false; for (var i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
    return c;
  }
  function txt(x, y, s, o) { return '<text x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '"' + (o || "") + ">" + esc(s) + "</text>"; }
  function niceKm(km) { var n = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000], b = 1; n.forEach(function (x) { if (x <= km) b = x; }); return b; }
  function mapSvg(ds) {
    var M = marks(ds), F = frame(ds, M.use), O = outlines(F), taken = [], s = "", recs = M.use.filter(function (x) { return x.id[0] === "R"; });
    function free(b) { return b[0] >= 2 && b[2] <= MW - 2 && b[1] >= 2 && b[3] <= MH - 2 && !taken.some(function (t) { return b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]; }); }
    /* researched records: circles, joined where they would overlap, each with how many it stands for */
    var G = [];
    recs.forEach(function (x) {
      var q = F.px(x.la, x.lo), hit = null; if (q[0] < 0 || q[0] > MW || q[1] < 0 || q[1] > MH) return;
      G.forEach(function (g) { if (!hit && Math.hypot(g.x - q[0], g.y - q[1]) < 17) hit = g; });
      if (hit) { hit.x = (hit.x * hit.m.length + q[0]) / (hit.m.length + 1); hit.y = (hit.y * hit.m.length + q[1]) / (hit.m.length + 1); hit.m.push(x); } else G.push({ x: q[0], y: q[1], m: [x] });
    });
    G.forEach(function (g) { g.r = Math.min(17, 6 + 2 * Math.sqrt(g.m.length)); taken.push([g.x - g.r, g.y - g.r, g.x + g.r, g.y + g.r]); });
    var circles = G.map(function (g) { return '<circle cx="' + g.x.toFixed(1) + '" cy="' + g.y.toFixed(1) + '" r="' + g.r.toFixed(1) + '" fill="#f2d34b" stroke="#16181d" stroke-width="1.1"/>' + txt(g.x, g.y + 3.4, g.m.length, ' text-anchor="middle" font-size="9.5" font-weight="700" fill="#16181d"'); }).join("");
    /* headlines: lettered squares, the first few with a box saying what the headline is */
    var LT = C.dsLetters(ds).filter(function (l) { if (!inBox(l, ds.box)) return false; l.q = F.px(l.la, l.lo); return l.q[0] >= 0 && l.q[0] <= MW && l.q[1] >= 0 && l.q[1] <= MH; });
    /* a square on top of a circle moves to the circle's edge, so both can be read */
    LT.forEach(function (l) { G.forEach(function (g) { if (Math.hypot(g.x - l.q[0], g.y - l.q[1]) < g.r + 4) l.q = [Math.max(8, g.x - g.r - 3), Math.max(8, g.y - g.r - 3)]; }); });
    LT.forEach(function (l) { taken.push([l.q[0] - 7, l.q[1] - 7, l.q[0] + 7, l.q[1] + 7]); });
    var lg = [];
    if (G.length) lg.push(function (y) { return '<circle cx="15" cy="' + (y - 3) + '" r="6" fill="#f2d34b" stroke="#16181d"/>' + txt(27, y, (ds.auto ? "Records" : "Researched records") + " (how many)"); });
    if (LT.length) lg.push(function (y) { return '<rect x="9" y="' + (y - 9) + '" width="12" height="12" fill="#1d5a86"/>' + txt(15, y + 0.6, "A", ' text-anchor="middle" font-size="8.5" font-weight="700" fill="#fff"') + txt(27, y, "Place a headline names"); });
    var mpp = 156543.03392 * Math.cos(F.lat * Math.PI / 180) / Math.pow(2, F.z), km = niceKm(mpp * 90 / 1000), bw = km * 1000 / mpp;
    var lh = 34 + lg.length * 15, lw = 190;
    var legend = '<g transform="translate(6,' + (MH - lh - 6) + ')" font-size="9.5" fill="#16181d"><rect width="' + lw + '" height="' + lh + '" fill="#fff" stroke="#16181d" stroke-width=".8"/>' + txt(8, 13, "Legend", ' font-weight="800"') +
      lg.map(function (f, i) { return f(28 + i * 15); }).join("") + '<path d="M9 ' + (lh - 7) + "v-4M9 " + (lh - 7) + "h" + bw.toFixed(1) + 'v-4" stroke="#16181d" stroke-width="1.6" fill="none"/>' + txt(bw + 14, lh - 6, km + " km") + "</g>";
    taken.push([4, MH - lh - 8, lw + 8, MH]);
    var north = '<g transform="translate(18,22)"><circle r="13" cy="1" fill="#fff" fill-opacity=".9"/><path d="M0 -10L5 5L0 1.4L-5 5Z" fill="#16181d"/>' + txt(0, 12.5, "N", ' text-anchor="middle" font-size="8.5" font-weight="800" fill="#16181d"') + "</g>";
    taken.push([3, 7, 33, 38]);
    /* callout boxes: down the right side and the top of the left, nearest side first, in map order so lines do not cross */
    var bwid = 160, bh = 35, R = [], Lf = [], maxL = Math.max(0, Math.floor((MH - lh - 54) / (bh + 6)));
    LT.slice(0, 10).forEach(function (l) { if ((l.q[0] < MW / 2 && Lf.length < maxL) || R.length >= 6) { if (Lf.length < maxL) Lf.push(l); } else R.push(l); });
    var boxes = "";
    function side(list, right) {
      list.sort(function (a, b) { return a.q[1] - b.q[1]; });
      var y0 = right ? 8 : 42, y1 = right ? MH - 8 : MH - lh - 12, y = y0;
      list.forEach(function (l, i) {
        var rest = (list.length - i) * (bh + 6) - 6; y = Math.max(y, Math.min(l.q[1] - bh / 2, y1 - rest)); l.bx = right ? MW - bwid - 6 : 6; l.by = y; y += bh + 6;
        taken.push([l.bx, l.by, l.bx + bwid, l.by + bh]);
        var ex = right ? l.bx : l.bx + bwid, cy = l.by + 9;
        boxes += '<path d="M' + l.q[0].toFixed(1) + " " + l.q[1].toFixed(1) + "L" + ex + " " + cy.toFixed(1) + '" stroke="#16181d" stroke-width=".8" fill="none"/>' +
          '<g class="dscall" data-l="' + l.L + '" transform="translate(' + l.bx + "," + l.by.toFixed(1) + ')"><rect width="' + bwid + '" height="' + bh + '" fill="#fff" stroke="#16181d" stroke-width=".8"/><rect width="15" height="15" fill="#16181d"/>' +
          txt(7.5, 11, l.L, ' text-anchor="middle" font-size="10" font-weight="800" fill="#fff"') + txt(19, 11, clip(l.place || "Place named", 25), ' font-size="9.5" font-weight="700" fill="#16181d"') +
          wrap(l.line.head.t, 34, 2).map(function (t, k) { return txt(4, 21.5 + k * 9.5, t, ' font-size="8" fill="#16181d"'); }).join("") + "</g>";
      });
    }
    side(R, true); side(Lf, false);
    var squares = LT.map(function (l) { return '<rect x="' + (l.q[0] - 6).toFixed(1) + '" y="' + (l.q[1] - 6).toFixed(1) + '" width="12" height="12" fill="#1d5a86" stroke="#fff"/>' + txt(l.q[0], l.q[1] + 3.3, l.L, ' text-anchor="middle" font-size="8.5" font-weight="700" fill="#fff"'); }).join("");
    /* place names beside the larger circles, country names where there is room */
    var labels = "";
    G.slice().sort(function (a, b) { return b.m.length - a.m.length; }).slice(0, 8).forEach(function (g) {
      var n = {}; g.m.forEach(function (x) { var p = String(x.place || "").split(/[,(;/]/)[0].trim(); if (p) n[p] = (n[p] || 0) + 1; });
      var nm = clip(Object.keys(n).sort(function (a, b) { return n[b] - n[a]; })[0] || "", 24); if (!nm) return;
      var w = nm.length * 5.1, at = [[g.x + g.r + 3, g.y + 3], [g.x - g.r - 3 - w, g.y + 3], [g.x - w / 2, g.y + g.r + 10], [g.x - w / 2, g.y - g.r - 4]];
      for (var i = 0; i < 4; i++) { var b = [at[i][0], at[i][1] - 8, at[i][0] + w, at[i][1] + 2]; if (free(b)) { taken.push(b); labels += txt(at[i][0], at[i][1], nm, ' font-size="9.5" font-weight="600" fill="#16181d" stroke="#fff" stroke-width="2.6" paint-order="stroke"'); break; } }
    });
    O.names.slice(0, 14).forEach(function (c) { var nm = c.n.toUpperCase(), w = nm.length * 6.2, b = [c.x - w / 2, c.y - 8, c.x + w / 2, c.y + 2]; if (free(b)) { taken.push(b); labels += txt(c.x, c.y, nm, ' text-anchor="middle" font-size="8.5" letter-spacing="1" fill="#6b7480"'); } });
    s = '<svg class="dsmap" viewBox="0 0 ' + MW + " " + MH + '" role="img" aria-label="' + esc("Map of the reports on this page: " + pl(recs.length, C.dsWord(ds)) + ", " + pl(LT.length, "place") + " named in headlines") + '" font-family="system-ui,sans-serif">' +
      '<rect width="100%" height="100%" fill="#cfdde8"/><path d="' + O.d + '" fill="#f6f4ee" fill-rule="evenodd"/><path d="' + O.l + '" fill="none" stroke="#8a96a0" stroke-width=".8" stroke-linejoin="round"/>' +
      circles + labels + boxes + squares + north + legend + '<rect x=".4" y=".4" width="' + (MW - 0.8) + '" height="' + (MH - 0.8) + '" fill="none" stroke="#16181d" stroke-width=".8"/></svg>';
    return { svg: s, out: M.out };
  }
  function wrap(s, n, lines) {
    var w = String(s || "").replace(/\s+/g, " ").trim().split(" "), out = [], cur = "";
    for (var i = 0; i < w.length; i++) {
      if (cur && (cur + " " + w[i]).length > n) { out.push(cur); cur = w[i]; if (out.length === lines) { out[lines - 1] = clip(out[lines - 1] + " " + w[i], n) ; if (!/…$/.test(out[lines - 1])) out[lines - 1] += "…"; return out; } }
      else cur = cur ? cur + " " + w[i] : w[i];
    }
    out.push(clip(cur, n)); return out;
  }

  /* ---------- the page ---------- */
  function refHtml(it, asOf) {
    var o = C.dsOutlet(it.src), t = "";
    if (it.pub) { t = Math.abs(asOf - it.pub) < 26 * 864e5 && !it.day ? new Date(it.pub).getUTCDate() + " " + mon(it.pub) + " " + hm(it.pub) + "Z" : C.dayTxt(it.pub).replace(" " + new Date(asOf).getUTCFullYear(), ""); }
    var x = esc(clip(o, 34) + (t ? " " + t : "")), u = C.safeUrl(it.url);
    return (u ? '<a class="dsref" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + x + "</a>" : '<span class="dsref">' + x + " (no link)</span>") + (it.st ? ' <span class="dstag">' + esc(it.st) + "</span>" : "");
  }
  function lineHtml(l, letter, asOf) {
    var h = l.head, changed = h.t !== h.t0, tag = "", orig = "";
    if (changed) tag = ' <span class="dstag y">' + (h.mt ? "English corrected" : "Wording edited") + "</span>";
    else if (h.mt && !h.ok) { tag = ' <span class="dstag y">Machine translated, not checked</span>'; orig = h.o ? '<span class="dso" dir="auto">' + esc(clip(h.o, 150)) + "</span>" : ""; }
    /* the same story in several outlets: every ticked one is linked, up to six; the rest are counted */
    var refs = l.all.slice(0, 6).map(function (x) { return refHtml(x, asOf); }).join(" · ") + (l.all.length > 6 ? " and " + (l.all.length - 6) + " more" : "");
    return '<li id="dsl-' + h.id + '">' + (letter ? '<b class="dsl">' + letter + "</b> " : "") + '<span class="dsn">' + l.all.map(function (x) { return x.id; }).slice(0, 3).join(", ") + (l.all.length > 3 ? "…" : "") + "</span> " + esc(h.t) + tag + orig + " " + refs + "</li>";
  }
  function cited(p, text) {
    var where = {}; C.dsLines(p.ds).news.concat(C.dsLines(p.ds).rec).forEach(function (l) { l.all.forEach(function (x) { where[x.id] = l.head.id; }); });
    return esc(text).replace(/\[([RH]\d{1,3}(?:\s*[,;]\s*[RH]\d{1,3})*)\]/g, function (m, g) { return "[" + g.split(/\s*[,;]\s*/).map(function (r) { return where[r] ? '<a class="dsref" href="#dsl-' + where[r] + '">' + r + "</a>" : r; }).join(", ") + "]"; });
  }
  function ago(h) { return h == null ? "None" : h < 1 ? "Under 1 h" : h < 48 ? h + " h" : Math.floor(h / 24) + " days"; }
  function stat(b, s) { return '<div class="dsst"><b>' + esc(b) + "</b><span>" + esc(s) + "</span></div>"; }
  function coverTxt(ds) {
    var c = ds.cover, d = function (s) { return C.dayTxt(Date.parse(s)); };
    var t = !c.want ? "No news index could be read, so only headlines already sorted into this data set are here" : "News read: " + c.read + " of " + c.want + " days, " + (c.from === c.to ? d(c.from) : d(c.from) + " to " + d(c.to));
    return t + (c.older ? "; OSAP keeps no older news days" : "") + (ds.q ? "; only headlines matching “" + ds.q + "”" : "");
  }
  function page(p, rel) {
    var ds = p.ds, c = C.dsCounts(ds, p.asOf), L = C.dsLines(ds), M = mapSvg(ds), let4 = {}, T = W.OSAP_TIME, dual = "";
    C.dsLetters(ds).forEach(function (l) { l.ids.forEach(function (i) { let4[i] = l.L; }); });
    /* Zulu, then the time where the reports are from; never the reader's own zone */
    try { dual = T.dualT(p.asOf, { date: true }).split(" / ")[1] || ""; } catch (e) {}
    var gaps = p.blocks.gaps.text.split(/\n+/).filter(function (x) { return x.trim(); });
    var trimmed = ds.found.heads + ds.found.recs - ds.items.length;
    return '<article class="arp rbp dsp"><div class="dsband"><b>AXIOM OSAP · Open-source situation report</b><span>Information only · Situational awareness</span><span>' + esc(p.no) + (rel ? " v" + rel.v : " draft") + "</span></div>" +
      "<h1>" + esc(p.title || "Untitled") + ' <span>· Data set SITREP</span></h1><div class="dsdtg"><b>' + esc(C.dtg(p.asOf)) + "</b>" + (dual ? " · " + esc(dual) + " local" : "") + " · Period: " + esc(ds.period) + '</div><div class="dssub">' + esc(coverTxt(ds)) + ". Built only from OSAP’s " + esc(ds.name) + " tab for " + esc(ds.ccName) + " and its map.</div>" +
      '<div class="dsbluf"><b>BLUF</b> ' + cited(p, p.blocks.bluf.text) + "</div>" +
      '<figure class="dsfig">' + M.svg + "<figcaption>" + cited(p, ds.cap) + (M.out ? " " + pl(M.out, "item") + " with a position " + (M.out === 1 ? "is" : "are") + " outside this map." : "") + " Borders: Natural Earth.</figcaption></figure>" +
      '<h2>What this is built from</h2><div class="dsstats">' +
      stat(c.heads + " of " + c.headsAll, "headlines used, of those found on this tab in the period") + stat(ago(c.headH), "age of the newest headline used" + (c.newHead ? " (" + C.dayTxt(c.newHead) + ")" : "")) +
      (!c.recsAll ? "" : stat(c.recs + " of " + c.recsAll, C.dsWord(ds) + "s used" + (c.past ? ", " + c.past + " dated before the period" : !c.recs && ds.found.past ? "; the rest are dated before the period" : "")) + stat(c.recDays == null ? "None" : c.recDays + (c.recDays === 1 ? " day" : " days"), "age of the newest " + C.dsWord(ds) + (c.newRec ? " (" + C.dayTxt(c.newRec) + ")" : "") + (ds.collected ? ", list last updated " + C.dayTxt(ds.collected) : ""))) + "</div>" +
      (trimmed > 0 ? '<p class="dssub">' + trimmed + " older items were found but not offered for this page.</p>" : "") +
      (ds.markers ? '<p class="dssub">The markers this tab draws on the map come from live lists, not reports, and are not copied here.</p>' : "") +
      '<div class="' + (c.recs ? "ds2" : "ds1") + '">' + (!c.recs ? "" : '<section><h2>' + (ds.auto ? "From this tab’s records" : "From the researched records") + '</h2>' + (L.rec.length ? "<ul>" + L.rec.map(function (l) { return lineHtml(l, "", p.asOf); }).join("") + "</ul>" + (c.recs > L.rec.length ? '<p class="dssub">' + (c.recs - L.rec.length) + " more are counted, and shown on the map where they have a position. Each one and its source is on the tab.</p>" : "") : '<p class="dssub">' + (c.recsAll ? "None printed." : "This tab holds no records for this period.") + "</p>") + "</section>") +
      '<section><h2>Gaps</h2><ul class="dsgap">' + (gaps.length ? gaps.map(function (g) { return "<li>" + cited(p, g.replace(/^[-•]\s*/, "")) + "</li>"; }).join("") : "<li>None stated.</li>") + "</ul></section></div>" +
      "<h2>Headlines, as each outlet reports</h2>" + (L.news.length ? '<ul class="dscols">' + L.news.map(function (l) { return lineHtml(l, let4[l.head.id], p.asOf); }).join("") + "</ul>" : '<p class="dssub">None printed.</p>') +
      '<footer class="dsfoot">Every reference links to its source; times are when the outlet published, in Zulu. Headlines are what outlets say, not verified, and how many there are shows press attention, not activity. Numbers belong to items for good, so some are missing where an item was left out.' +
      (rel ? " SHA-256 of this version: " + esc(rel.digest || "not available in this browser") + "." + (rel.override ? " Exported with " + pl(rel.blocks, "check") + " not met; reason given: “" + esc(rel.override) + "”." : "") : "") +
      ' <a class="dsref" href="https://osap.axiom-intelligence-systems.com/">Built with OSAP</a>.</footer></article>';
  }

  /* ---------- the editor ---------- */
  function row(it, ds) {
    var rec = it.id[0] === "R", nm = "ds.on." + it.id, u = C.safeUrl(it.url), when = it.pub ? (it.day ? C.dayTxt(it.pub) : C.dtg(it.pub)) : "no date";
    var pick = rec ? '<select data-rb="' + nm + '" aria-label="Where ' + it.id + ' goes"><option value="2"' + (it.on === 2 ? " selected" : "") + '>Line and map</option><option value="1"' + (it.on === 1 ? " selected" : "") + '>Map and count only</option><option value="0"' + (!it.on ? " selected" : "") + ">Leave out</option></select>"
      : '<input type="checkbox" data-rb="' + nm + '"' + (it.on ? " checked" : "") + ' aria-label="Put ' + it.id + ' in the sitrep">';
    return '<li class="dsrow' + (it.on === 2 ? "" : " off") + (it.g ? " same" : "") + (rec ? " rec" : "") + '" data-i="' + it.id + '">' + pick + '<div><div class="dsrt"><b>[' + it.id + "]</b> " + (it.on === 2 ? '<textarea data-rb="ds.t.' + it.id + '" rows="2" maxlength="300" aria-label="Wording of ' + it.id + '">' + esc(it.t) + "</textarea>" : "<span>" + esc(it.t) + "</span>") + "</div>" +
      (it.o ? '<div class="dsro" dir="auto">' + esc(it.o) + "</div>" : "") +
      '<div class="rbcm">' + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(it.src || "Source") + " ↗</a>" : esc(it.src || "Source") + " (no link)") + " · " + esc(when) + (it.st ? " · " + esc(it.st) : "") + (it.la != null ? " · has a position" + (it.place ? ": " + esc(it.place) : "") : "") +
      (it.past ? " · before this period" : "") + (it.g ? " · same story as " + it.g + ' <button type="button" class="mini" data-rba="ds-split">List on its own</button>' : "") + "</div>" +
      (it.mt && it.on === 2 ? '<label class="dsck"><input type="checkbox" data-rb="ds.ok.' + it.id + '"' + (it.ok ? " checked" : "") + "> I checked this English against the original</label>" : "") + "</div></li>";
  }
  function editor(p) {
    var ds = p.ds, R = ds.items.filter(function (x) { return x.id[0] === "R"; }), H = ds.items.filter(function (x) { return x.id[0] === "H"; }), c = C.dsCounts(ds, p.asOf);
    /* a story's other headlines sit under it, so one look settles all of them */
    var HS = []; H.forEach(function (h) { if (h.g) return; HS.push(h); H.forEach(function (x) { if (x.g === h.id) HS.push(x); }); });
    var F = HS.slice(0, SHOWN), auto = function (on) { return on ? ' <small>Automatic wording: it follows your ticks until you type here</small>' : ""; };
    return '<section class="rbed dsed" aria-label="Data set sitrep editor">' +
      '<div class="rbhd"><label class="rbwide">Title<input data-rb="title" value="' + esc(p.title) + '" maxlength="140"></label>' +
      '<label>As of (UTC)<span class="rbrow"><input data-rb="asOf" type="datetime-local" value="' + esc(new Date(p.asOf).toISOString().slice(0, 16)) + '"><button type="button" class="mini" data-rba="now">Now</button></span></label>' +
      '<label>Map shows<select data-rb="ds.frame"><option value="items"' + (ds.frame !== "view" ? " selected" : "") + '>The ticked reports, close up</option><option value="view"' + (ds.frame === "view" ? " selected" : "") + ">The whole view that was on screen</option></select></label></div>" +
      '<p class="rbcm">' + esc(ds.name) + " · " + esc(ds.ccName) + " · " + esc(ds.period) + ". " + esc(coverTxt(ds)) + ".</p>" +
      "<h3>BLUF" + auto(p.blocks.bluf.auto) + '</h3><textarea data-rb="b.bluf" rows="4" aria-label="BLUF">' + esc(p.blocks.bluf.text) + "</textarea>" +
      "<h3>Gaps, one a line" + auto(p.blocks.gaps.auto) + '</h3><textarea data-rb="b.gaps" rows="4" aria-label="Gaps">' + esc(p.blocks.gaps.text) + "</textarea>" +
      "<h3>Map caption" + auto(ds.capAuto) + '</h3><textarea data-rb="ds.cap" rows="2" maxlength="600" aria-label="Map caption">' + esc(ds.cap) + "</textarea>" +
      '<h3>Headlines: <span data-ds-n="h">' + c.heads + "</span> of " + H.length + ' in</h3><p class="rbhint">Untick what does not belong: headlines are sorted to this tab by words, so some are off topic. The stories that use the tab’s own words start ticked, then the newest, as many as fit one page. Correct the wording where the translation is wrong.</p>' +
      '<div class="rbrow"><button type="button" class="mini" data-rba="ds-noheads">Untick all headlines</button></div>' +
      (H.length ? '<ul class="dslist">' + F.map(function (x) { return row(x, ds); }).join("") + "</ul>" + (HS.length > F.length ? '<button type="button" class="refresh" data-rba="ds-more">Show ' + (HS.length - F.length) + " more headlines</button>" : "") : '<p class="obs">No headlines on this tab in this period.</p>') +
      '<h3>' + (ds.auto ? "Records" : "Researched records") + ': <span data-ds-n="r">' + c.recs + "</span> of " + R.length + ' in</h3><p class="rbhint">' + (ds.auto ? "" : "Collected by research, not by the automatic sort, so they are often older. ") + 'All count and show on the map; the newest few are also printed as lines.</p>' +
      (R.some(function (x) { return x.past && !x.on; }) ? '<div class="rbrow"><button type="button" class="mini" data-rba="ds-past">Add the ' + R.filter(function (x) { return x.past && !x.on; }).length + " dated before this period</button> <span class=\"rbcm\">The last headlines are unticked if that is needed to stay on one page.</span></div>" : "") +
      (R.length ? '<ul class="dslist">' + R.map(function (x) { return row(x, ds); }).join("") + "</ul>" : '<p class="obs">This tab holds no records for this period.</p>') +
      '<h3>The page</h3><p class="rbcm" data-ds-fit aria-live="polite"></p><div class="dsprev" tabindex="0" role="region" aria-label="Preview of the page"></div></section>';
  }
  var SHOWN = 40;
  function item(p, id) { return p.ds.items.filter(function (x) { return x.id === id; })[0]; }
  /* the draft wording follows the ticks until the analyst types in the box */
  function reauto(el, p) {
    var au = C.dsAutoText(p.ds, p.asOf), ds = p.ds;
    ["bluf", "gaps"].forEach(function (k) { var b = p.blocks[k]; if (!b.auto) return; b.text = au[k]; var t = el && el.querySelector('[data-rb="b.' + k + '"]'); if (t && t !== D.activeElement) t.value = au[k]; });
    if (ds.capAuto) { ds.cap = au.cap; var c = el && el.querySelector('[data-rb="ds.cap"]'); if (c && c !== D.activeElement) c.value = au.cap; }
  }
  /* one typed or ticked control; k is the part after "ds." */
  function input(k, t, p) {
    var m = /^(on|t|ok)\.([RH]\d+)$/.exec(k), it = m && item(p, m[2]), ds = p.ds;
    if (k === "cap") { ds.cap = t.value.slice(0, 600); ds.capAuto = false; }
    else if (k === "frame") ds.frame = t.value === "view" ? "view" : "items";
    else if (it && m[1] === "t") it.t = t.value.replace(/\s*\n\s*/g, " ").slice(0, 300);
    else if (it && m[1] === "ok") it.ok = !!t.checked;
    else if (it && m[1] === "on") {
      it.on = t.type === "checkbox" ? (t.checked ? 2 : 0) : Math.max(0, Math.min(2, +t.value || 0));
      var li = t.closest(".dsrow"), nm = t.getAttribute("data-rb");
      if (li) { var d = D.createElement("ul"); d.innerHTML = row(it, ds); li.replaceWith(d.firstChild); var again = D.querySelector('#brief [data-rb="' + nm + '"]'); if (again) again.focus(); }
    }
  }
  function click(act, b, p) {
    var li = b.closest(".dsrow"), it = li && item(p, li.getAttribute("data-i"));
    if (act === "split" && it) { it.g = ""; reauto(null, p); return true; }
    if (act === "noheads") { p.ds.items.forEach(function (x) { if (x.id[0] === "H") x.on = 0; }); reauto(null, p); return true; }
    if (act === "past") {
      var n = C.dsLines(p.ds).rec.length;
      p.ds.items.forEach(function (x) { if (x.past && !x.on) x.on = n++ < 5 ? 2 : 1; }); p.ds.fit = true; reauto(null, p); return true;
    }
    if (act === "more") { SHOWN += 60; return true; }
    return false;
  }
  var T0 = 0;
  function draw(el, p) {
    var box = el && el.querySelector(".dsprev"), fit = el && el.querySelector("[data-ds-fit]"); if (!box) return;
    box.innerHTML = page(p, null);
    var h = box.firstChild.offsetHeight, n = Math.max(1, Math.ceil(h / PAGE_H));
    if (fit) fit.textContent = n === 1 ? "Fits on one page (" + Math.round(100 * h / PAGE_H) + "% full)." : "Runs to " + n + " pages: leave some lines out to keep it to one.";
    var c = C.dsCounts(p.ds, p.asOf), a = el.querySelector('[data-ds-n="h"]'), r = el.querySelector('[data-ds-n="r"]'); if (a) a.textContent = c.heads; if (r) r.textContent = c.recs;
    if (p.ds.pages !== n) { p.ds.pages = n; W.OSAP_RB.refreshQc(); }
  }
  /* a new draft starts at one page: the last stories to be ticked are left out until it fits. Again when older records are added in one go (the button says so); otherwise the ticks are the analyst's */
  function after(el, p) {
    reauto(el, p);
    var ds = p.ds, o = ds.order || [];
    if (ds.fit) {
      ds.fit = false;
      var box = el.querySelector(".dsprev"), n = o.length;
      while (box && n > 1) { box.innerHTML = page(p, null); if (box.firstChild.offsetHeight <= PAGE_H) break; n--; ds.items.forEach(function (x) { if (x.id === o[n] || x.g === o[n]) x.on = 0; }); reauto(null, p); }
      W.OSAP_RB.redraw(); return;
    }
    draw(el, p);
  }
  function changed(el, p) { reauto(el, p); W.OSAP_RB.refreshQc(); clearTimeout(T0); T0 = setTimeout(function () { if (el.querySelector(".dsprev")) draw(el, p); }, 350); }

  var css = D.createElement("style");
  css.textContent =
    ".dslist{list-style:none;margin:4px 0;padding:0}.dsrow{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px;padding:7px 0;border-top:1px solid var(--line,#c9d3dd)}.dsrow.same{margin-left:22px}.dsrow.off .dsrt span{color:var(--muted,#5b6f84)}" +
    ".rbed .dsrow>input[type=checkbox]{width:22px;height:22px;margin:4px 2px}.rbed .dsrow>select{width:132px;align-self:start}.dsrt{display:flex;gap:6px;align-items:flex-start;font-size:13.5px}.dsrt span,.dsrt textarea{flex:1;overflow-wrap:anywhere}" +
    ".dsro{font-size:12.5px;margin:3px 0;overflow-wrap:anywhere}.dsck{display:inline-flex;gap:6px;align-items:center;font-size:12.5px;min-height:28px}.dsed h3 small{font-weight:400;font-size:11.5px;color:var(--muted,#5b6f84)}" +
    "@media (max-width:640px){.dsrow.rec{grid-template-columns:minmax(0,1fr)}.dsrow.same{margin-left:12px}.rbed .dsrow>select{width:100%}}" +
    ".dsprev{overflow-x:auto;border:1px solid var(--line,#c9d3dd);background:#fff;padding:14px}" +
    ".dsp{box-sizing:border-box;width:703px;margin:0 auto;background:#fff;color:#16181d;font:10px/1.32 system-ui,-apple-system,'Segoe UI',sans-serif;text-align:left}.dsp *{box-sizing:border-box}" +
    ".dsp .dsband{display:flex;justify-content:space-between;gap:10px;border-bottom:1.2px solid #16181d;padding-bottom:4px;font-size:8.5px;letter-spacing:.07em;text-transform:uppercase;color:#5a6270}.dsp .dsband b{color:#16181d}" +
    ".rbp.dsp h1{font-size:20px;line-height:1.15;margin:6px 0 2px;color:#16181d}.rbp.dsp h1 span{font-weight:400;color:#5a6270}.dsp .dsdtg{font-size:10.5px;color:#26323c}.dsp .dsdtg b{font-size:13.5px;color:#16181d}.dsp .dssub{font-size:9px;color:#5a6270;margin:2px 0}" +
    ".dsp .dsbluf{background:#eff1f4;border-left:4px solid #1d5a86;padding:6px 9px;margin:6px 0;font-size:11px;overflow-wrap:anywhere}.dsp .dsbluf b{color:#1d5a86;letter-spacing:.06em;margin-right:4px}" +
    ".rbp.dsp .dsfig{margin:0 0 5px}.dsp .dsmap{display:block;width:100%;height:auto}.rbp.dsp .dsfig figcaption{font-size:9px;line-height:1.3;color:#5a6270;margin-top:3px}" +
    ".rbp.dsp h2{font-size:9.5px;letter-spacing:.09em;text-transform:uppercase;border-bottom:1px solid #16181d;padding-bottom:2px;margin:6px 0 4px;color:#16181d}" +
    ".dsp .dsstats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.dsp .dsst b{display:block;font-size:15px;line-height:1.15}.dsp .dsst span{font-size:8.8px;color:#5a6270;display:block}" +
    ".dsp .ds2{display:grid;grid-template-columns:1.5fr 1fr;gap:16px}.dsp .ds1 ul{columns:2;column-gap:16px}.dsp ul{margin:0;padding:0 0 0 11px}.dsp li{margin:0 0 3px;overflow-wrap:anywhere;break-inside:avoid;page-break-inside:avoid}.dsp .dsgap li::marker{color:#b3261e}" +
    ".dsp .dscols{columns:2;column-gap:16px}.dsp .dsl{display:inline-block;background:#16181d;color:#fff;border-radius:2px;padding:0 3px;font-size:8.5px;line-height:1.35}.dsp .dsn{color:#5a6270;font-size:8.5px}.dsp .dso{display:block;color:#3d4650}" +
    ".dsp a.dsref,.dsp .dsref{color:#1d5a86;font-size:8.8px;text-decoration:none;border-bottom:.6px dotted #1d5a86}.dsp .dstag{border:.7px solid #9aa4ae;border-radius:2px;padding:0 3px;font-size:8px;color:#3d4650;white-space:nowrap}.dsp .dstag.y{background:#fff4d6;border-color:#b98900;color:#5c4400}" +
    ".dsp .dsfoot{border-top:1px solid #16181d;margin-top:7px;padding-top:4px;font-size:8.3px;color:#5a6270;overflow-wrap:anywhere}" +
    "@media print{.dsp{width:100%;max-width:703px}.dsp *{-webkit-print-color-adjust:exact;print-color-adjust:exact}}";
  D.head.appendChild(css);

  W.OSAP_DSSIT = { start: start, editor: editor, page: page, input: input, click: click, after: after, changed: changed, _mapSvg: mapSvg,
    lib: { wx: wx, wy: wy, outlines: outlines, txt: txt, wrap: wrap, niceKm: niceKm, esc: esc, clip: clip, hm: hm, mon: mon, PAGE_H: PAGE_H } };
})();
