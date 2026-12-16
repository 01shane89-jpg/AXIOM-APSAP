/* AXIOM OSAP · Tip and cue for gone-dark aircraft and ships, pure rules (rules "tipcue-v1", Shane 16 Dec 2026: "When something
   goes dark, OSAP lists the next satellite and radar passes over its likely area and checks them automatically. That turns a gap
   into a confirmation chance."). No page code here: assets/osap-tipcue.js draws it in the owner's pop-ups, tools/refresh_tipcue.mjs
   runs the same rules every hour for every open flag, and tests/tipcue.test.mjs runs this file under node.

   LOCKED (tools/locked.mjs "tipcue", owner only, not grantable): it points sensors at a vessel's or aircraft's likely position while
   it is not broadcasting, which is more than awareness (Shane 1 Dec 2026 rule).

   What it does, in the order an analyst would do it by hand in OSAP:
   1. The dark window and the likely area. Aircraft (airdark): from "last heard" to "heard again" (or now while still quiet); the
      area is airdark-assess-v1's likely area (the solid corridor when heard again, the fan while quiet), else a circle of its
      speed x time quiet. Ships (dark-v2): from the last fix to the reappearance (or now); the area is darea-v1's reachable sea
      cells. The area is turned into sample points (up to MAX_PTS) so "how much of it a pass saw" is a share of points.
   2. Which passes the catalogs list over that area during the window (WIN_PAD_H either side), keyless and CORS-open:
        Sentinel-2 L2A  Element 84 Earth Search STAC        (10 m picture; aircraft and ships; cloud matters)
        Landsat 8/9 L2  Microsoft Planetary Computer STAC   (30 m picture; aircraft and ships; cloud matters)
        Sentinel-1 GRD  Alaska Satellite Facility search    (radar, through cloud and at night; SHIPS only: a radar scene does not
                                                             show an aircraft in flight reliably, so it is never offered for one)
      Tiles of one satellite within PASS_GAP_MIN minutes are one pass. A pass "saw" the share of sample points inside its tiles.
   3. During the dark window: every pass that saw any of the area, with its share and (pictures) the provider's cloud %. This is
      the automatic check: "usable" = saw at least USE_COVER of the area and (pictures) cloud at or under CLOUD_OK %. It is a check
      that a picture of the area exists at the right time, NOT a finding: the analyst opens it in Satellite before/after (Planes in
      the air, Check this pass, radar) and looks.
   4. Next expected passes, only while it is still dark: each satellite repeats its ground track (Sentinel-2 every 10 days,
      Sentinel-1 every 12, Landsat every 16), so the passes listed over the area's centre in the last DAYS_BACK days are folded into tracks (same satellite, and S1/Landsat path, a whole
      number of cycles apart within TOL_H h) and carried forward AHEAD_H hours. Expected, never promised: the operators' plans
      decide. Shown so a still-dark target can be looked for on the next pass.
   Catalog lag: Sentinel-2 and Sentinel-1 usually list a pass 2-4 hours after it; Landsat Level-2 up to 2 days. So "no pass during
   the window" is only said as "none listed yet" until LAG_H hours after the window closed.

   Never: an identification, a grade, or a reason it went dark. A pass that shows nothing does not clear it; a pass that shows a
   ship or aircraft does not say which one.

   API (window.OSAP_TIPCUE_LIB, or module.exports under node):
     target(kind, ev, nowMs) -> { key, kind, id, label, t0, t1, open, pts: [[lat, lon]], bbox: [w, s, e, n] } or null
     requests(tg, nowMs) -> { during: {s2, ls, s1?: {url, body?}}, hist: {...} | null (only while still dark) }   (no s1 for aircraft)
     passes(src, json) -> [{ src, sat, track, t, t_end, ids, cloud, rings }]
     cue(tg, { during: {src: json | null (failed)}, hist: {...} }, nowMs) -> the cue
     final(cue, nowMs) -> true once the window is closed and LAG_H hours have passed (the job stops asking) */
(function (root) {
  "use strict";
  var RULES = "tipcue-v1", DAY = 864e5, H = 36e5;
  var MAX_PTS = 120, GRID = 11, DAYS_BACK = 40, AHEAD_H = 96, TOL_H = 2, PASS_GAP_MIN = 15, USE_COVER = 0.2, CLOUD_OK = 40,
    LAG_H = 54, MAX_WIN_H = 72, FALLBACK_KT = 450, FALLBACK_KN = 15, MAX_R_NM = 250, WIN_PAD_H = 1, MAX_ITEMS = 500;
  var CYCLE = { s2: 10, s1: 12, ls: 16 };
  var NAME = { s2: "Sentinel-2", ls: "Landsat", s1: "Sentinel-1" };
  var ES = "https://earth-search.aws.element84.com/v1/search", PC = "https://planetarycomputer.microsoft.com/api/stac/v1/search",
    ASF = "https://api.daac.asf.alaska.edu/services/search/param";

  function num(x) { return typeof x === "number" && isFinite(x); }
  function iso(ms) { return new Date(ms).toISOString().slice(0, 19) + "Z"; }
  function r4(x) { return Math.round(x * 1e4) / 1e4; }
  function dest(la, lo, brg, nm) {
    var r = Math.PI / 180, d = nm / 3440.065, a = la * r, b = brg * r;
    var la2 = Math.asin(Math.sin(a) * Math.cos(d) + Math.cos(a) * Math.sin(d) * Math.cos(b));
    var lo2 = lo * r + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(a), Math.cos(d) - Math.sin(a) * Math.sin(la2));
    return [la2 / r, ((lo2 / r + 540) % 360) - 180];
  }
  function llOk(p) { return Array.isArray(p) && num(p[0]) && num(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180; }
  /* point [lat, lon] in a ring of [lon, lat] (GeoJSON order) */
  function inRing(la, lo, ring) {
    var c = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > la) !== (yj > la) && lo < ((xj - xi) * (la - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  /* point in a polygon of [lat, lon] */
  function inPolyLL(la, lo, poly) { return inRing(la, lo, poly.map(function (p) { return [p[1], p[0]]; })); }
  function bboxOf(pts) {
    var w = 180, s = 90, e = -180, n = -90;
    pts.forEach(function (p) { if (p[1] < w) w = p[1]; if (p[1] > e) e = p[1]; if (p[0] < s) s = p[0]; if (p[0] > n) n = p[0]; });
    return [r4(w), r4(s), r4(e), r4(n)];
  }
  /* a polygon's sample points: its corners plus a GRID x GRID lattice inside it, at most MAX_PTS, evenly thinned */
  function polyPts(poly) {
    var bb = bboxOf(poly), out = poly.slice();
    for (var i = 0; i < GRID; i++) for (var j = 0; j < GRID; j++) {
      var la = bb[1] + ((bb[3] - bb[1]) * (i + 0.5)) / GRID, lo = bb[0] + ((bb[2] - bb[0]) * (j + 0.5)) / GRID;
      if (inPolyLL(la, lo, poly)) out.push([la, lo]);
    }
    return thin(out);
  }
  function thin(a) {
    if (a.length <= MAX_PTS) return a.map(function (p) { return [r4(p[0]), r4(p[1])]; });
    var out = [], step = a.length / MAX_PTS;
    for (var k = 0; k < MAX_PTS; k++) { var p = a[Math.floor(k * step)]; out.push([r4(p[0]), r4(p[1])]); }
    return out;
  }
  function circle(la, lo, nm) { var p = []; for (var i = 0; i < 16; i++) p.push(dest(la, lo, i * 22.5, nm)); return p; }

  /* ---------- 1. the dark window and the likely area ---------- */
  function target(kind, ev, nowMs) {
    if (!ev || typeof ev !== "object") return null;
    var now = num(nowMs) ? nowMs : Date.now(), tg = { v: RULES, kind: kind };
    if (kind === "air") {
      if (!/^[0-9a-f]{6}$/.test(String(ev.hex || "")) || !num(ev.last_t) || !num(ev.lat) || !num(ev.lon)) return null;
      tg.id = ev.hex; tg.t0 = ev.last_t * 1000; tg.t1 = ev.back && num(ev.back.t) ? ev.back.t * 1000 : null;
      tg.label = String(ev.cs || ev.hex).trim().slice(0, 20);
      var a = ev.assess && ev.assess.area, poly = null;
      if (a && Array.isArray(a.likely_poly) && a.likely_poly.filter(llOk).length >= 3) { poly = a.likely_poly.filter(llOk); tg.area = "likely " + (a.kind || "area"); }
      else if (a && Array.isArray(a.poly) && a.poly.filter(llOk).length >= 3) { poly = a.poly.filter(llOk); tg.area = a.kind === "fan" ? "fan" : "outer " + (a.kind || "area"); }
      if (!poly) {
        var qh = Math.max(0.25, Math.min(MAX_WIN_H, ((tg.t1 || now) - tg.t0) / H));
        poly = circle(ev.lat, ev.lon, Math.min(MAX_R_NM, Math.max(10, (num(ev.gs) ? ev.gs : FALLBACK_KT) * qh)));
        tg.area = "circle";
      }
      tg.pts = polyPts(poly);
    } else if (kind === "sea") {
      var mmsi = String(ev.mmsi || ""), last = ev.k === "reappeared" && Array.isArray(ev.from) ? Date.parse(ev.from[2]) : Date.parse(ev.last);
      if (!/^[0-9]{9}$/.test(mmsi) || !isFinite(last)) return null;
      tg.id = mmsi; tg.t0 = last; tg.t1 = ev.k === "reappeared" && Array.isArray(ev.to) ? Date.parse(ev.to[2]) || null : null;
      tg.label = String(ev.name || mmsi).trim().slice(0, 30);
      var cells = ev.area && Array.isArray(ev.area.cells) ? ev.area.cells.filter(llOk) : [];
      var la0 = ev.k === "reappeared" ? ev.from[0] : ev.la, lo0 = ev.k === "reappeared" ? ev.from[1] : ev.lo;
      if (cells.length) { tg.pts = thin(cells); tg.area = "cells"; }
      else if (num(la0) && num(lo0)) {
        var qs = Math.max(0.5, Math.min(MAX_WIN_H, ((tg.t1 || now) - tg.t0) / H));
        tg.pts = polyPts(circle(la0, lo0, Math.min(MAX_R_NM, Math.max(5, (num(ev.sog) ? Math.max(ev.sog, 3) : FALLBACK_KN) * qs)))); tg.area = "circle";
      } else return null;
    } else return null;
    if (!tg.pts.length) return null;
    tg.open = !tg.t1;
    tg.key = kind + ":" + tg.id + "@" + Math.round(tg.t0 / 1000);
    // a cell is 0.25 degrees: pad the box by half a cell so a pass that only grazes the area is still asked for
    var bb = bboxOf(tg.pts), pad = kind === "sea" ? 0.125 : 0.02;
    tg.bbox = [r4(Math.max(-180, bb[0] - pad)), r4(Math.max(-90, bb[1] - pad)), r4(Math.min(180, bb[2] + pad)), r4(Math.min(90, bb[3] + pad))];
    return tg;
  }
  function winEnd(tg, now) { return Math.min(tg.t1 || now, tg.t0 + MAX_WIN_H * H); }

  /* ---------- 2. the catalogs ---------- */
  /* two asks a source: the whole area over the dark window only (with WIN_PAD_H either side), and, while it is still dark, a
     small box round the area's centre over the last DAYS_BACK days (the repeat tracks and the newest clear pass before it) */
  function ask(src, b, from, to) {
    if (src === "s2") return { url: ES + "?collections=sentinel-2-l2a&bbox=" + b.join(",") + "&datetime=" + iso(from) + "/" + iso(to) + "&limit=" + MAX_ITEMS };
    if (src === "ls") return { url: PC, body: { collections: ["landsat-c2-l2"], bbox: b, datetime: iso(from) + "/" + iso(to), limit: MAX_ITEMS, query: { platform: { in: ["landsat-8", "landsat-9"] } } } };
    return { url: ASF + "?platform=SENTINEL-1&processingLevel=GRD_HD,GRD_HS&bbox=" + b.join(",") + "&start=" + iso(from) + "&end=" + iso(to) + "&output=geojson&maxResults=" + MAX_ITEMS };
  }
  function srcsOf(tg) { return tg.kind === "sea" ? ["s2", "ls", "s1"] : ["s2", "ls"]; }
  function requests(tg, nowMs) {
    var now = num(nowMs) ? nowMs : Date.now(), end = Math.min(now, winEnd(tg, now) + WIN_PAD_H * H), c = centre(tg), d = 0.01;
    var hb = [r4(c[1] - d), r4(c[0] - d), r4(c[1] + d), r4(c[0] + d)], out = { during: {}, hist: tg.open ? {} : null };
    srcsOf(tg).forEach(function (src) {
      out.during[src] = ask(src, tg.bbox, tg.t0 - WIN_PAD_H * H, end);
      if (out.hist) out.hist[src] = ask(src, hb, now - DAYS_BACK * DAY, now);
    });
    return out;
  }
  function rings(g) {
    if (!g) return [];
    if (g.type === "Polygon") return [g.coordinates[0]];
    if (g.type === "MultiPolygon") return g.coordinates.map(function (p) { return p[0]; });
    return [];
  }
  function tiles(src, j) {
    var out = [];
    ((j && j.features) || []).forEach(function (f) {
      var p = (f && f.properties) || {}, t, sat, track = "", cloud = null, id = String((f && f.id) || p.sceneName || "").slice(0, 90);
      if (src === "s2") {
        var m = /^sentinel-2([a-d])$/.exec(String(p.platform || "").toLowerCase()); if (!m) return;
        t = Date.parse(p.datetime); sat = "Sentinel-2" + m[1].toUpperCase();
        cloud = num(+p["eo:cloud_cover"]) && p["eo:cloud_cover"] !== null ? +p["eo:cloud_cover"] : null;
      } else if (src === "ls") {
        var n = /^landsat-([89])$/.exec(String(p.platform || "").toLowerCase()); if (!n) return;
        t = Date.parse(p.datetime); sat = "Landsat " + n[1]; track = p["landsat:wrs_path"] ? "P" + String(p["landsat:wrs_path"]).replace(/^0+/, "") : "";
        cloud = num(+p["eo:cloud_cover"]) && p["eo:cloud_cover"] !== null ? +p["eo:cloud_cover"] : null;
      } else if (src === "s1") {
        var q = /^sentinel-1([a-d])$/.exec(String(p.platform || "").toLowerCase()); if (!q) return;
        t = Date.parse(p.startTime); sat = "Sentinel-1" + q[1].toUpperCase();
        track = num(+p.pathNumber) ? "T" + ("00" + p.pathNumber).slice(-3) + (p.flightDirection ? " " + String(p.flightDirection).toLowerCase() : "") : "";
        id = String(p.sceneName || id).slice(0, 90);
      } else return;
      var rr = rings(f.geometry).filter(function (r) { return Array.isArray(r) && r.length >= 4; });
      if (!isFinite(t) || !rr.length) return;
      out.push({ src: src, sat: sat, track: track, t: t, id: id, cloud: cloud, rings: rr });
    });
    return out.sort(function (a, b) { return a.t - b.t; });
  }
  /* tiles -> passes: one satellite, tiles within PASS_GAP_MIN of each other */
  function passes(src, j) {
    var out = [];
    tiles(src, j).forEach(function (x) {
      var p = null;
      for (var k = out.length - 1; k >= 0 && !p; k--) if (out[k].sat === x.sat && x.t - out[k].t_end <= PASS_GAP_MIN * 6e4) p = out[k];
      if (!p) { out.push({ src: src, sat: x.sat, track: x.track, t: x.t, t_end: x.t, ids: [x.id], cloud: x.cloud, clouds: x.cloud == null ? [] : [x.cloud], rings: x.rings.slice() }); return; }
      p.t_end = Math.max(p.t_end, x.t); if (p.ids.length < 40) p.ids.push(x.id); p.rings = p.rings.concat(x.rings);
      if (!p.track && x.track) p.track = x.track;
      if (x.cloud != null) p.clouds.push(x.cloud);
    });
    out.forEach(function (p) { if (p.clouds.length) p.cloud = Math.round(p.clouds.reduce(function (a, b) { return a + b; }, 0) / p.clouds.length); delete p.clouds; });
    return out;
  }
  /* the share of the area's sample points inside a pass's tiles, and the cloud of the tiles that saw them */
  function seen(pass, pts) {
    var hit = 0;
    pts.forEach(function (p) {
      for (var k = 0; k < pass.rings.length; k++) if (inRing(p[0], p[1], pass.rings[k])) { hit++; return; }
    });
    return pts.length ? Math.round((hit / pts.length) * 100) / 100 : 0;
  }

  /* ---------- 4. repeat tracks ---------- */
  function project(ps, src, now) {
    var C = CYCLE[src] * DAY, trs = [], out = [];
    ps.slice().sort(function (a, b) { return b.t - a.t; }).forEach(function (r) {
      var g = null;
      for (var k = 0; k < trs.length && !g; k++) {
        var o = trs[k]; if (o.sat !== r.sat || o.track !== r.track) continue;
        var n = Math.round((o.first - r.t) / C); if (n >= 1 && Math.abs(o.first - r.t - n * C) <= TOL_H * H) g = o;
      }
      if (g) { g.seen++; g.first = r.t; } else trs.push({ sat: r.sat, track: r.track, last: r.t, first: r.t, seen: 1, cover: r.cover });
    });
    trs.forEach(function (g) {
      if (now - g.last > 3 * C + TOL_H * H) return; // not seen for three cycles: may have changed plan or stopped
      for (var t = g.last + Math.max(1, Math.ceil((now - g.last) / C)) * C; t <= now + AHEAD_H * H; t += C)
        out.push({ src: src, sat: g.sat, track: g.track, t: t, seen: g.seen, cover: g.cover, cycle_d: CYCLE[src] });
    });
    return out;
  }

  /* ---------- 3. the cue ---------- */
  function usable(p) { return p.cover >= USE_COVER && (p.src === "s1" || (p.cloud != null && p.cloud <= CLOUD_OK)); }
  function cue(tg, answers, nowMs) {
    var now = num(nowMs) ? nowMs : Date.now(), end = winEnd(tg, now), A = answers || {}, D = A.during || {}, Hs = A.hist || {}, ok = {}, all = [], hist = [], next = [];
    var read = function (src, j, pts) { return passes(src, j).map(function (p) { p.cover = seen(p, pts); return p; }).filter(function (p) { return p.cover > 0; }); };
    srcsOf(tg).forEach(function (src) {
      var j = D[src]; ok[src] = j === undefined ? null : !!j;
      if (j) all = all.concat(read(src, j, tg.pts));
      if (tg.open && Hs[src]) { var h = read(src, Hs[src], [centre(tg)]); hist = hist.concat(h); next = next.concat(project(h, src, now)); }
    });
    var during = all.filter(function (p) { return p.t_end >= tg.t0 && p.t <= end; }).map(function (p) {
      return { src: p.src, sat: p.sat, track: p.track, t: p.t, cover: p.cover, cloud: p.src === "s1" ? null : p.cloud, ids: p.ids.slice(0, 12), usable: usable(p) };
    }).sort(function (a, b) { return a.t - b.t; });
    // the newest clear pass over the centre before the window: the "before" picture to compare with (asked only while dark)
    var before = hist.filter(function (p) { return p.t < tg.t0 && (p.src === "s1" || (p.cloud != null && p.cloud <= CLOUD_OK)); }).sort(function (a, b) { return b.t - a.t; })[0] || null;
    next = next.filter(function (p) { return p.t > now; }).sort(function (a, b) { return a.t - b.t; }).slice(0, 12);
    var anyOk = Object.keys(ok).some(function (k) { return ok[k]; }), fin = final(tg, now);
    var state = !anyOk ? "unread" : during.some(function (p) { return p.usable; }) ? "usable" : during.length ? "seen_not_usable" : fin ? "none" : "none_yet";
    return { v: RULES, key: tg.key, kind: tg.kind, id: tg.id, label: tg.label, t0: tg.t0, t1: tg.t1, end: end, open: tg.open, area: tg.area, bbox: tg.bbox,
      n_pts: tg.pts.length, centre: centre(tg), at: now, ok: ok, state: state, during: during,
      before: before ? { src: before.src, sat: before.sat, t: before.t, cloud: before.cloud } : null, next: tg.open ? next : [], final: fin };
  }
  function final(tg, nowMs) { return !!tg.t1 && nowMs - winEnd(tg, nowMs) >= LAG_H * H; }
  /* a point to open Satellite before/after on: the area's middle sample point */
  function centre(tg) {
    var s = 0, t = 0; tg.pts.forEach(function (p) { s += p[0]; t += p[1]; });
    var c = [s / tg.pts.length, t / tg.pts.length], best = tg.pts[0], bd = Infinity;
    tg.pts.forEach(function (p) { var d = (p[0] - c[0]) * (p[0] - c[0]) + (p[1] - c[1]) * (p[1] - c[1]); if (d < bd) { bd = d; best = p; } });
    return best;
  }

  var API = { RULES: RULES, NAME: NAME, CYCLE: CYCLE, USE_COVER: USE_COVER, CLOUD_OK: CLOUD_OK, LAG_H: LAG_H, AHEAD_H: AHEAD_H, DAYS_BACK: DAYS_BACK,
    target: target, requests: requests, passes: passes, cue: cue, final: final, centre: centre,
    _t: { inRing: inRing, polyPts: polyPts, seen: seen, project: project, tiles: tiles } };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.OSAP_TIPCUE_LIB = API;
})(typeof window !== "undefined" ? window : this);
