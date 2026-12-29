/* AXIOM OSAP: Map picture (owner 2026-12-14: "need to add a screen shot option at the bottom of the map near the grid and time zone").
   The camera button on the map's readout strip (assets/osap-atak.js, beside the grid and the clocks) loads this file on its
   first press and makes a picture of the map as it is on screen, with a caption band under it:
   - the grid (MGRS) of the map centre, the time in Zulu with the date and the local time at that grid with its zone letter
     (assets/osap-zonetime.js), the zoom, and the OSAP mark;
   - the map credits of every layer on the map (the map's own attribution line), because the tile and data licences ask for them
     on any copy of the map;
   - what could not go into the picture, by name: a tile server that does not allow its tiles to be copied into a picture (no
     CORS) leaves its tiles out instead of spoiling the whole picture, and the caption says which service that was.
   The picture is made on the device (html2canvas, assets/vendor, already used for PDFs and QA notes) and nothing is sent
   anywhere: a card shows it with Save picture (a download) and, where the device has one, Share (the share sheet, so an
   iPhone Home Screen app can save it to Photos or Files). It is a copy of the screen for the analyst, not a record.
   Owner-only (locked) layers: they are only ever on the map for an account allowed to see them (the server sends their data to
   no one else). For that account they stay in the picture, and the caption carries a red "Owner-only layers shown. Do not
   share or publish." line; "Leave out owner-only layers" on the card makes the picture again without them. Without that
   access every locked pane, panel, legend line and pop-up named by assets/osap-tier.js is left out regardless, so a picture
   never carries one.
   The street map is drawn on the device by MapLibre (WebGL, index.html VectorBase); its canvas is read in the frame it is
   drawn (the box keeps a handle in __osapGl) and goes into the picture as an image. The 3D view is a separate engine: the
   button asks to close it first.
   window.OSAP_MAPSHOT { take(), make(opts) -> Promise<{canvas, blob, info}> } */
(function () {
  "use strict";
  var W = window, D = document, map = W.__asapMap;
  if (!map || W.OSAP_MAPSHOT) return;
  var mapEl = map.getContainer();
  var busy = false, card = null, last = null;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function shot() { return (W.OSAP_TIER && W.OSAP_TIER.shot) || null; }
  function toast(t) {
    var n = D.getElementById("atk-toast"); if (!n) { n = D.createElement("div"); n.id = "atk-toast"; n.setAttribute("role", "status"); mapEl.appendChild(n); }
    n.textContent = t; n.classList.add("show"); clearTimeout(n.__mst); n.__mst = setTimeout(function () { n.classList.remove("show"); }, Math.max(2200, t.length * 60));
  }

  /* ---------- what the picture says ---------- */
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function dayStr(d) { return pad(d.getUTCDate()) + " " + MON[d.getUTCMonth()] + " " + d.getUTCFullYear(); }
  function centre() { var c = map.getCenter(); return { lat: c.lat, lon: W.L.Util.wrapNum(c.lng, [-180, 180], true) }; }
  function gridOf(p) {
    var g = W.OSAP_GEO;
    if (g && g.mgrs) { var m = g.mgrs(p.lat, p.lon, 5); if (m) return m; }
    return (g && g.fmtLL ? g.fmtLL(p.lat, p.lon, 5) : p.lat.toFixed(5) + ", " + p.lon.toFixed(5));
  }
  /* "15 Dec 2026 15:04Z" and "16 Dec 2026 00:04I local (UTC+9)" at the map centre */
  function times(p, ms) {
    var z = new Date(ms), out = { zulu: dayStr(z) + " " + pad(z.getUTCHours()) + ":" + pad(z.getUTCMinutes()) + "Z", local: "" };
    var T = W.OSAP_ZTIME;
    if (T && T.at) {
      var a = T.at(p.lat, p.lon, ms);
      if (a && isFinite(a.off) && a.utc !== "UTC") {
        var l = new Date(ms + a.off * 6e4);
        out.local = dayStr(l) + " " + pad(l.getUTCHours()) + ":" + pad(l.getUTCMinutes()) + (a.letter || "") + " local (" + a.utc + ")";
      }
    }
    return out;
  }
  /* the credits of every layer on the map: the map's attribution list (Leaflet keeps each layer's line with a count), as text,
     without the Credits link */
  function credits() {
    var ac = map.attributionControl, A = ac && ac._attributions, out = [];
    if (A) Object.keys(A).forEach(function (h) {
      if (!A[h]) return;
      var d = D.createElement("div"); d.innerHTML = h;
      [].forEach.call(d.querySelectorAll("#attr-credits"), function (e) { e.remove(); });
      var t = d.textContent.replace(/\s+/g, " ").replace(/[\s·|,]+$/, "").replace(/^[\s·|,]+/, "").trim();
      if (t && out.indexOf(t) < 0) out.push(t);
    });
    return out.join(" · ");
  }
  function hostName(u) { try { return new URL(u, location.href).host; } catch (e) { return ""; } }
  function originOf(u) { try { return new URL(u, location.href).origin; } catch (e) { return ""; } }
  /* a canvas tile that holds a picture from a site that does not allow copying would spoil the whole picture: it is left out */
  function canvasClean(cv) { try { cv.getContext("2d").getImageData(0, 0, 1, 1); return true; } catch (e) { return false; } }

  /* ---------- map tiles ---------- */
  /* Map tiles are drawn into the picture here, one by one at the place and size they have on screen, with their layer's
     opacity and filter (html2canvas misplaces Leaflet's moved and scaled tile boxes). A tile from another site can be copied
     into a picture only when its server allows it (CORS): it is loaded again in that mode (from the browser's cache when it
     can), and a site that refuses is named in the caption while its tiles stay out, so the rest of the picture still comes. */
  function loadCors(src) {
    return new Promise(function (res) {
      var im = new Image(), done = false, fin = function (v) { if (!done) { done = true; res(v); } };
      if (!/^(data|blob):/.test(src) && originOf(src) !== location.origin) im.crossOrigin = "anonymous";
      im.onload = function () { fin(im); }; im.onerror = function () { fin(null); };
      setTimeout(function () { fin(null); }, 8000);
      im.src = src;
    });
  }
  function zOf(e) { var z = parseInt(getComputedStyle(e).zIndex, 10); return isFinite(z) ? z : 0; }
  /* the tiles on screen, bottom first: by their pane's stacking, then their layer's, then page order. A tile is a picture
     (<img>), a box holding pictures cut to it (index.html DeepTiles: a zoomed-in part of a coarser tile), or a canvas */
  function tilesNow(skip) {
    var mr = mapEl.getBoundingClientRect(), out = [], n = 0;
    [].forEach.call(mapEl.querySelectorAll(".leaflet-tile"), function (tl) {
      n++;
      if (skip(tl) || tl.closest(".osap-vbase")) return;
      var r = tl.getBoundingClientRect();
      if (r.width < 1 || r.right <= mr.left || r.left >= mr.right || r.bottom <= mr.top || r.top >= mr.bottom) return;
      var op = 1, filter = "", e = tl, hidden = false;
      while (e && e !== mapEl) {
        var cs = getComputedStyle(e);
        if (cs.display === "none" || cs.visibility === "hidden") { hidden = true; break; }
        op *= parseFloat(cs.opacity); if (!(op >= 0)) op = 1;
        if (!filter && cs.filter && cs.filter !== "none") filter = cs.filter;
        e = e.parentElement;
      }
      if (hidden || op <= 0.01) return;
      var pane = tl.closest(".leaflet-pane:not(.leaflet-map-pane)"), layer = tl.closest(".leaflet-layer");
      var base = { op: op, filter: filter, pz: pane ? zOf(pane) : 0, lz: layer ? zOf(layer) : 0, i: n,
        clip: { x: r.left - mr.left, y: r.top - mr.top, w: r.width, h: r.height } };
      var parts = tl.tagName === "IMG" || tl.tagName === "CANVAS" ? [tl] : [].slice.call(tl.querySelectorAll("img,canvas"));
      parts.forEach(function (el) {
        if (el.tagName === "IMG" && (!el.complete || !el.naturalWidth)) return;
        var q = el.getBoundingClientRect(); if (q.width < 1) return;
        out.push(Object.assign({ el: el, src: el.tagName === "IMG" ? (el.currentSrc || el.src) : "", x: q.left - mr.left, y: q.top - mr.top, w: q.width, h: q.height }, base));
      });
    });
    out.sort(function (a, b) { return a.pz - b.pz || a.lz - b.lz || a.i - b.i; });
    return out;
  }
  /* draws the tiles into cx at scale k; resolves to the names of the sites whose tiles could not be copied */
  function drawTiles(cx, list, k) {
    return Promise.all(list.map(function (t) { return t.pre ? Promise.resolve(t.el) : t.src ? loadCors(t.src) : Promise.resolve(canvasClean(t.el) ? t.el : null); })).then(function (ims) {
      var blocked = [];
      list.forEach(function (t, i) {
        var im = ims[i];
        if (!im) { var h = t.src ? hostName(t.src) : "a drawn layer"; if (h && blocked.indexOf(h) < 0) blocked.push(h); return; }
        cx.save(); cx.globalAlpha = t.op; if (t.filter && "filter" in cx) cx.filter = t.filter;
        cx.beginPath(); cx.rect(t.clip.x * k, t.clip.y * k, t.clip.w * k, t.clip.h * k); cx.clip();
        try { cx.drawImage(im, t.x * k, t.y * k, t.w * k, t.h * k); } catch (e) { /* a canvas tile drawn from a site that does not allow copying */ }
        cx.restore();
      });
      return blocked;
    });
  }

  /* ---------- drawn layers (lines, areas, circles) ---------- */
  /* Leaflet draws them into one <svg> or <canvas> per pane that reaches well past the map on every side; html2canvas cuts such a
     box short, so each is drawn here: the SVG with its styles written onto it (they come from the page's style sheets), as a
     picture, and a canvas as it is. Both then stack with the tiles by their pane. */
  var SVG_PROPS = ["fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-dasharray", "stroke-dashoffset", "stroke-linecap", "stroke-linejoin", "opacity", "display", "visibility", "mix-blend-mode"];
  function svgImage(svg, r) {
    var cl = svg.cloneNode(true), src = svg.querySelectorAll("*"), dst = cl.querySelectorAll("*");
    for (var i = 0; i < src.length; i++) {
      var cs = getComputedStyle(src[i]), st = "";
      for (var j = 0; j < SVG_PROPS.length; j++) st += SVG_PROPS[j] + ":" + cs.getPropertyValue(SVG_PROPS[j]) + ";";
      dst[i].setAttribute("style", st);
    }
    cl.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    cl.setAttribute("width", r.width); cl.setAttribute("height", r.height);
    cl.removeAttribute("style"); cl.removeAttribute("class");
    var url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(cl));
    return loadCors(url);
  }
  function drawnNow(skip) {
    var mr = mapEl.getBoundingClientRect(), mp = mapEl.querySelector(".leaflet-map-pane"), out = [];
    if (!mp) return Promise.resolve(out);
    var els = [].slice.call(mp.querySelectorAll(".leaflet-pane > svg, .leaflet-pane > canvas"));
    return Promise.all(els.map(function (el, n) {
      if (skip(el) || !el.getClientRects().length) return null;
      var r = el.getBoundingClientRect(); if (r.width < 1 || !el.childElementCount && el.tagName === "svg") return null;
      var op = 1, e = el, hidden = false;
      while (e && e !== mapEl) { var cs = getComputedStyle(e); if (cs.display === "none" || cs.visibility === "hidden") { hidden = true; break; } op *= parseFloat(cs.opacity); if (!(op >= 0)) op = 1; e = e.parentElement; }
      if (hidden || op <= 0.01) return null;
      var pane = el.parentElement;
      var it = { src: "", x: r.left - mr.left, y: r.top - mr.top, w: r.width, h: r.height, op: op, filter: "", pz: zOf(pane), lz: 0, i: 1e6 + n,
        clip: { x: 0, y: 0, w: mr.width, h: mr.height } };
      if (el.tagName === "CANVAS") { it.el = el; return Promise.resolve(it); }
      return svgImage(el, r).then(function (im) { if (!im) return null; it.el = im; it.pre = true; return it; });
    })).then(function (a) { return a.filter(Boolean); });
  }

  /* ---------- the WebGL street map ---------- */
  /* MapLibre clears its canvas after each frame; it is read inside the frame it draws (its "render" event). Its box reaches past
     the map on every side (index.html VectorBase PAD): only the part under the map is kept, at the picture's scale */
  function glSnap(box, k) {
    var gl = box.__osapGl;
    if (!gl || !gl.getCanvas || box.style.visibility === "hidden") return Promise.resolve(null);
    return new Promise(function (res) {
      var done = false, fin = function (v) { if (!done) { done = true; res(v); } };
      var grab = function () {
        try {
          var cv = gl.getCanvas(), br = box.getBoundingClientRect(), mr = mapEl.getBoundingClientRect();
          var fx = cv.width / Math.max(1, br.width), fy = cv.height / Math.max(1, br.height);
          var out = D.createElement("canvas"); out.width = Math.round(mr.width * k); out.height = Math.round(mr.height * k);
          var o = out.getContext("2d"), cs = getComputedStyle(box);
          o.globalAlpha = parseFloat(cs.opacity) || 1; if (cs.filter && cs.filter !== "none" && "filter" in o) o.filter = cs.filter;
          o.drawImage(cv, (mr.left - br.left) * fx, (mr.top - br.top) * fy, mr.width * fx, mr.height * fy, 0, 0, out.width, out.height);
          fin(out);
        } catch (e) { fin(null); }
      };
      gl.once("render", grab);
      try { gl.triggerRepaint(); } catch (e) { fin(null); }
      setTimeout(function () { fin(null); }, 3000);
    });
  }

  /* ---------- locked layers ---------- */
  /* an owner-only layer drawn on the map now: something in one of its panes (or marked owner-only) under the map's own pane */
  function lockedVisible(sel) {
    var mp = mapEl.querySelector(".leaflet-map-pane");
    if (!sel || !mp) return false;
    return [].some.call(mp.querySelectorAll(sel), function (e) {
      /* the street map's engine box carries MapLibre's class, which the QA list names for the 3D view: not a locked layer */
      return !e.classList.contains("maplibregl-map") && (e.childElementCount > 0 || (e.textContent || "").trim()) && e.getClientRects().length > 0;
    });
  }

  /* ---------- the picture ---------- */
  /* the picture is the map itself: of what sits on top of it only the crosshair (when on) stays; buttons, bars, notes and cards
     are left out */
  function uiOnTop(e) { return e.parentNode === mapEl && !e.classList.contains("leaflet-map-pane") && e.id !== "osap-xhair"; }
  /* The picture, bottom up: the map's background, the street map (WebGL), the tiles under the overlay pane, everything else on
     the map (lines, shapes, markers, labels, pop-ups: html2canvas, with the tiles and the controls left out), then the tiles of
     panes stacked above the overlays (labels over imagery). */
  var OVERLAY_Z = 400;
  function make(opts) {
    opts = opts || {};
    var S = shot();
    if (!S) return Promise.reject(new Error("The picture tools did not load."));
    var ms = Date.now(), p = centre(), allowed = !!S.lockedHere(), sel = S.lockedHide;
    var hideLocked = !allowed || !!opts.noLocked;
    var showsLocked = allowed && !hideLocked && lockedVisible(sel);
    var k = Math.min(2, Math.max(1, W.devicePixelRatio || 1));
    var mr = mapEl.getBoundingClientRect(), Wd = Math.round(mr.width * k), Ht = Math.round(mr.height * k);
    var isLocked = function (e) { return hideLocked && !!sel && !!e.closest && !!e.closest(sel) && !e.closest(".osap-vbase"); };
    var tiles = tilesNow(isLocked);
    var boxes = [].slice.call(mapEl.querySelectorAll(".osap-vbase")).filter(function (b) { return b.getClientRects().length > 0; });
    return Promise.all([S.load(), Promise.all(boxes.map(function (b) { return glSnap(b, k); })), drawnNow(isLocked)]).then(function (r) {
      var h2c = r[0], gls = r[1];
      tiles = tiles.concat(r[2]).sort(function (a, b) { return a.pz - b.pz || a.lz - b.lz || a.i - b.i; });
      var glMissing = boxes.some(function (b, i) { return b.__osapGl && b.style.visibility !== "hidden" && !gls[i]; });
      var over = h2c(mapEl, {
        useCORS: true, allowTaint: false, logging: false, scale: k, imageTimeout: 8000, backgroundColor: null,
        /* the map's own background is drawn first, under the tiles: the copy html2canvas draws has none */
        onclone: function (cdoc) {
          S.fixColors(cdoc);
          var cm = (mapEl.id && cdoc.getElementById(mapEl.id)) || cdoc.querySelector(".leaflet-container");
          if (cm) cm.style.setProperty("background", "transparent", "important");
        },
        ignoreElements: function (e) {
          if (e.nodeType !== 1 || !e.matches) return false;
          if (uiOnTop(e) || e.id === "msh") return true;
          if (e.classList.contains("leaflet-tile") || e.classList.contains("como")) return true;      /* como: a callout box's options button */
          /* the drawn layers' boxes, drawn above */
          if ((e.tagName === "svg" || e.tagName === "CANVAS") && e.parentElement && e.parentElement.classList.contains("leaflet-pane")) return true;
          if (e.classList.contains("osap-vbase")) return true;
          return hideLocked && !!sel && e.matches(sel);
        }
      });
      var mc = D.createElement("canvas"); mc.width = Wd; mc.height = Ht;
      var cx = mc.getContext("2d");
      cx.fillStyle = getComputedStyle(mapEl).backgroundColor || "#dddddd"; cx.fillRect(0, 0, Wd, Ht);
      gls.forEach(function (g) { if (g) cx.drawImage(g, 0, 0); });
      var lo = tiles.filter(function (t) { return t.pz <= OVERLAY_Z; }), hi = tiles.filter(function (t) { return t.pz > OVERLAY_Z; });
      return drawTiles(cx, lo, k).then(function (b1) {
        return over.then(function (oc) { cx.drawImage(oc, 0, 0, Wd, Ht); }, function () { return null; }).then(function () {
          return drawTiles(cx, hi, k).then(function (b2) { return b1.concat(b2.filter(function (h) { return b1.indexOf(h) < 0; })); });
        });
      }).then(function (blocked) {
        var info = { grid: gridOf(p), lat: p.lat, lon: p.lon, zoom: Math.round(map.getZoom() * 10) / 10, at: ms, credits: credits(),
          blocked: blocked, glMissing: glMissing, locked: showsLocked, canLeaveOut: allowed && lockedVisible(sel), noLocked: !!opts.noLocked, tiles: tiles.length };
        info.left = info.canLeaveOut && info.noLocked;
        var t = times(p, ms); info.zulu = t.zulu; info.local = t.local;
        return logo().then(function (lg) { var c = caption(mc, info, k, lg); return toBlob(c).then(function (bl) { info.file = fileName(info); info.w = c.width; info.h = c.height; return { canvas: c, blob: bl, info: info }; }); });
      });
    });
  }
  var logoP = null;
  function logo() {
    if (!logoP) logoP = new Promise(function (res) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = function () { res(null); }; im.src = new URL("assets/logo-mark.png", D.baseURI).href; });
    return logoP;
  }
  /* words that fit on a line of width w; the last line ends in "…" when the text runs over max lines */
  function wrap(cx, text, w, max) {
    var words = String(text || "").split(" "), lines = [], cur = "";
    for (var i = 0; i < words.length; i++) {
      var t = cur ? cur + " " + words[i] : words[i];
      if (cx.measureText(t).width <= w || !cur) cur = t; else { lines.push(cur); cur = words[i]; }
    }
    if (cur) lines.push(cur);
    if (lines.length > max) { lines = lines.slice(0, max); var l = lines[max - 1]; while (l && cx.measureText(l + "…").width > w) l = l.slice(0, -1); lines[max - 1] = l + "…"; }
    return lines;
  }
  /* the caption band under the map: the mark at the left; the grid, Zulu and local time and zoom on the first line (the times
     drop under the grid on a narrow map); then the notes (owner-only layers, what was left out) and the map credits. Laid out
     first, then drawn, so nothing is cut off at the foot */
  function caption(mc, info, f, lg) {
    var Wd = mc.width, padX = Math.round(12 * f), mono = "'IBM Plex Mono',ui-monospace,Menlo,Consolas,monospace", sans = "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";
    var fGrid = "700 " + Math.round(14 * f) + "px " + mono, fTime = Math.round(13 * f) + "px " + mono, fCred = Math.round(10.5 * f) + "px " + sans;
    var fNote = function (b) { return (b ? "700 " : "") + Math.round(11 * f) + "px " + sans; };
    var pr = D.createElement("canvas").getContext("2d");
    var textX = padX + Math.round(46 * f), textW = Wd - textX - padX;
    var tail = (info.local ? "  ·  " + info.local : "") + "  ·  z" + info.zoom;
    pr.font = fGrid; var gw = pr.measureText(info.grid).width + Math.round(14 * f);
    pr.font = fTime; var tw = pr.measureText(info.zulu + tail).width;
    /* 1: all on one line; 2: the times under the grid; 3: Zulu under the grid, local time under Zulu (a phone) */
    var rows = gw + tw <= textW ? 1 : tw <= textW ? 2 : 3, timesUnder = rows > 1;
    if (rows === 3) tail = info.local ? info.local + "  ·  z" + info.zoom : "z" + info.zoom;
    var notes = [];
    if (info.locked) notes.push({ t: "Owner-only layers shown. Do not share or publish.", c: "#ff6b6b", b: true });
    if (info.left) notes.push({ t: "Owner-only layers left out.", c: "#ffd43b" });
    if (info.blocked.length) notes.push({ t: "Left out: map tiles from " + info.blocked.join(", ") + " (that server does not let its tiles be copied into a picture).", c: "#ffd43b" });
    if (info.glMissing) notes.push({ t: "Left out: the street map (it could not be read on this device).", c: "#ffd43b" });
    var noteLines = [];
    notes.forEach(function (n) { pr.font = fNote(n.b); wrap(pr, n.t, textW, 2).forEach(function (l) { noteLines.push({ t: l, c: n.c, b: n.b }); }); });
    pr.font = fCred; var cred = wrap(pr, "Map data: " + (info.credits || "OpenStreetMap contributors"), textW, 12); /* in full: several licences need the credit on the picture, so the band grows instead */
    info.credShown = cred.join(" ");
    var l1 = Math.round(19 * f), l2 = Math.round(15 * f), l3 = Math.round(14 * f), top = Math.round(10 * f);
    var body = l1 * rows + Math.round(4 * f) + noteLines.length * l2 + cred.length * l3;
    var band = Math.max(top + body + Math.round(8 * f), Math.round(60 * f));
    var c = D.createElement("canvas"); c.width = Wd; c.height = mc.height + band;
    var cx = c.getContext("2d");
    cx.drawImage(mc, 0, 0);
    cx.fillStyle = "#14181c"; cx.fillRect(0, mc.height, Wd, band);
    cx.fillStyle = "#8fd3e0"; cx.fillRect(0, mc.height, Wd, Math.max(1, Math.round(2 * f)));
    cx.textBaseline = "top";
    var y = mc.height + top, ls = Math.round(30 * f);
    if (lg) { try { cx.save(); cx.beginPath(); cx.arc(padX + ls / 2, y + ls / 2, ls / 2, 0, 2 * Math.PI); cx.clip(); cx.drawImage(lg, padX, y, ls, ls); cx.restore(); } catch (e) {} }
    cx.fillStyle = "#e9eef2"; cx.font = "700 " + Math.round(9 * f) + "px " + sans;
    cx.fillText("OSAP", padX + Math.round((ls - cx.measureText("OSAP").width) / 2), y + ls + Math.round(2 * f));
    cx.font = fGrid; cx.fillStyle = "#ffffff"; cx.fillText(info.grid, textX, y);
    var x = timesUnder ? textX : textX + gw, ty = (timesUnder ? y + l1 : y) + Math.round(1 * f);
    cx.font = fTime; cx.fillStyle = "#ffd43b"; cx.fillText(info.zulu, x, ty); x += cx.measureText(info.zulu).width;
    cx.fillStyle = "#c9d3db"; if (rows === 3) cx.fillText(tail, textX, ty + l1); else cx.fillText(tail, x, ty);
    y += l1 * rows + Math.round(4 * f);
    noteLines.forEach(function (n) { cx.font = fNote(n.b); cx.fillStyle = n.c; cx.fillText(n.t, textX, y); y += l2; });
    cx.font = fCred; cx.fillStyle = "#9aa7b1";
    cred.forEach(function (l) { cx.fillText(l, textX, y); y += l3; });
    return c;
  }
  function toBlob(c) {
    return new Promise(function (res) {
      if (!c.toBlob) { res(null); return; }
      c.toBlob(function (b) {
        /* a big satellite view as PNG can pass 10 MB: a JPEG of the same picture instead */
        if (b && b.size > 9e6) c.toBlob(function (j) { res(j || b); }, "image/jpeg", 0.9); else res(b);
      }, "image/png");
    });
  }
  function fileName(info) {
    var d = new Date(info.at), z = d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()) + " " + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + "Z";
    return ("OSAP map " + info.grid.replace(/[\\/:*?"<>|#%{}~&,]+/g, " ") + " " + z).replace(/\s+/g, " ").trim();
  }

  /* ---------- the card ---------- */
  function close() { if (card) { var u = card.__url; card.remove(); card = null; if (u) setTimeout(function () { URL.revokeObjectURL(u); }, 30000); } D.removeEventListener("keydown", onKey, true); }
  function onKey(e) { if (e.key === "Escape" && card) { e.stopPropagation(); close(); var b = D.querySelector('#atk-bar [data-sb="shot"]'); if (b) b.focus(); } }
  function cardShell(html) {
    if (!card) {
      card = D.createElement("div"); card.id = "msh"; card.setAttribute("role", "dialog"); card.setAttribute("aria-label", "Map picture");
      W.L.DomEvent.disableClickPropagation(card); W.L.DomEvent.disableScrollPropagation(card);
      mapEl.appendChild(card);
      card.addEventListener("click", onClick);
      D.addEventListener("keydown", onKey, true);
    }
    card.innerHTML = '<div class="msh-hd"><b>Map picture</b><button type="button" class="msh-x" data-msh="close" aria-label="Close" title="Close">×</button></div>' + html;
  }
  function shareOk(file) {
    var n = navigator;
    try { return !!(file && n.share && n.canShare && n.canShare({ files: [file] })); } catch (e) { return false; }
  }
  function show(res) {
    var info = res.info, file = null, ext = res.blob && res.blob.type === "image/jpeg" ? ".jpg" : ".png";
    try { file = res.blob ? new File([res.blob], info.file + ext, { type: res.blob.type }) : null; } catch (e) { file = null; }
    var url = res.blob ? URL.createObjectURL(res.blob) : res.canvas.toDataURL("image/png");
    var share = shareOk(file);
    var notes = [];
    if (info.locked) notes.push('<p class="msh-warn">Owner-only layers are in this picture. Do not share or publish it.</p>');
    if (info.blocked.length) notes.push('<p class="msh-note">Map tiles from ' + esc(info.blocked.join(", ")) + " are left out: that server does not let its tiles be copied into a picture. Pick another base map to include it.</p>");
    if (info.glMissing) notes.push('<p class="msh-note">The street map could not be read on this device, so it is left out.</p>');
    cardShell('<img class="msh-img" src="' + url + '" alt="Picture of the map at ' + esc(info.grid) + ", " + esc(info.zulu) + '">' +
      '<p class="msh-cap">' + esc(info.grid) + " · " + esc(info.zulu) + "</p>" + notes.join("") +
      (info.canLeaveOut ? '<label class="msh-chk"><input type="checkbox" data-msh="noloc"' + (info.noLocked ? " checked" : "") + "> Leave out owner-only layers</label>" : "") +
      '<div class="msh-btns">' +
      (share ? '<button type="button" class="msh-b pri" data-msh="share">Share or save</button>' : "") +
      '<a class="msh-b' + (share ? "" : " pri") + '" data-msh="save" href="' + url + '" download="' + esc(info.file + ext) + '">Save picture</a>' +
      "</div>");
    card.__url = res.blob ? url : null; card.__file = file; card.__info = info;
    W.__mapshot = { tiles: info.tiles, grid: info.grid, zulu: info.zulu, local: info.local, credits: info.credits, credShown: info.credShown, blocked: info.blocked, locked: info.locked, left: info.left,
      w: info.w, h: info.h, file: info.file + ext, type: res.blob ? res.blob.type : "", size: res.blob ? res.blob.size : 0, share: share, url: url };
    var f = card.querySelector(".msh-b.pri"); if (f) f.focus();
  }
  function onClick(e) {
    var b = e.target.closest("[data-msh]"); if (!b) return;
    var k = b.getAttribute("data-msh");
    if (k === "close") close();
    else if (k === "share") {
      var file = card && card.__file;
      /* the share sheet opens from this tap (Safari needs it inside one) */
      if (file) navigator.share({ files: [file], title: "OSAP map " + ((card.__info && card.__info.grid) || "") }).catch(function () {});
    } else if (k === "noloc") take({ noLocked: b.checked });
    else if (k === "retry") take(last);
  }
  function take(opts) {
    opts = opts || {};
    if (busy) return;
    if (W.OSAP_3D && W.OSAP_3D.isOpen && W.OSAP_3D.isOpen()) { toast("Close the 3D view first: the picture is of the flat map."); return; }
    busy = true; last = opts;
    cardShell('<p class="msh-wait" role="status">Making the picture…</p>');
    var t = setTimeout(function () { if (busy && card) card.querySelector(".msh-wait") && (card.querySelector(".msh-wait").textContent = "Still making the picture (waiting for map tiles)…"); }, 4000);
    make(opts).then(function (r) { clearTimeout(t); busy = false; show(r); }, function (err) {
      clearTimeout(t); busy = false;
      cardShell('<p class="msh-note" role="alert">The picture could not be made: ' + esc((err && err.message) || "unknown error") + " Try again, or use your device's own screenshot.</p>" +
        '<div class="msh-btns"><button type="button" class="msh-b pri" data-msh="retry">Try again</button></div>');
    });
  }

  var css = D.createElement("style"); css.id = "osap-mapshot-css";
  css.textContent =
    "#msh{position:absolute;right:8px;bottom:38px;z-index:1003;width:min(360px,calc(100% - 16px));max-height:calc(100% - 50px);overflow:auto;box-sizing:border-box;padding:8px 10px 10px;background:#14181c;color:#e9eef2;border-radius:10px;box-shadow:0 6px 20px rgba(0,0,0,.45);font:13px/1.35 system-ui,-apple-system,'Segoe UI',sans-serif}" +
    "#msh .msh-hd{display:flex;align-items:center;justify-content:space-between;margin:0 0 6px}#msh .msh-hd b{font-size:13px}" +
    "#msh .msh-x{border:0;background:none;color:#e9eef2;font:22px/1 system-ui,sans-serif;width:44px;height:44px;margin:-6px -8px -6px 0;border-radius:6px;cursor:pointer}#msh .msh-x:hover{background:rgba(255,255,255,.1)}" +
    /* the preview never pushes Save off the card: a tall (phone) picture is shown smaller, whole */
    "#msh .msh-img{display:block;width:100%;height:auto;max-height:min(42vh,340px);object-fit:contain;border-radius:6px;border:1px solid rgba(255,255,255,.15);background:#222}" +
    /* on a phone the card sits at the top of the map, clear of the help button and the list sheet at the foot of the screen */
    "@media (max-width:600px){#msh{top:8px;bottom:auto;left:8px;right:8px;width:auto}}html.phone #msh{top:8px;bottom:auto;left:8px;right:8px;width:auto}" +
    "#msh .msh-cap{margin:6px 0 0;font:12px/1.3 'IBM Plex Mono',ui-monospace,monospace;color:#c9d3db}" +
    "#msh .msh-warn{margin:6px 0 0;color:#ff8787;font-weight:700}#msh .msh-note{margin:6px 0 0;color:#ffd43b}#msh .msh-wait{margin:8px 0}" +
    "#msh .msh-chk{display:flex;align-items:center;gap:6px;margin:8px 0 0;min-height:32px;cursor:pointer}" +
    "#msh .msh-btns{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 0}" +
    "#msh .msh-b{display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:0 14px;border-radius:7px;border:1px solid rgba(255,255,255,.25);background:transparent;color:#e9eef2;font:600 13px system-ui,sans-serif;text-decoration:none;cursor:pointer}" +
    "#msh .msh-b.pri{background:#1a73e8;border-color:#1a73e8;color:#fff}#msh .msh-b:focus-visible,#msh .msh-x:focus-visible{outline:2px solid #8fd3e0;outline-offset:2px}";
  (D.head || D.documentElement).appendChild(css);

  W.OSAP_MAPSHOT = { take: take, make: make, close: close };
})();
