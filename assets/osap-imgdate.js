/* AXIOM OSAP: how current the base map's imagery is, in the readout strip along the bottom of the map (owner 13 Dec 2026: "on the
   bottom of each map i want the date the imagery is current"). "IMAGERY current to 05 Mar 2026 · Vantor".
   - Esri World Imagery (Satellite, Hybrid, and Sharpest aerial's base): the capture date of the picture under the map centre at this
     zoom, from Esri's own World Imagery metadata (the identify service of the same map). Low zooms show a mosaic without a date:
     the strip says the date is not published. The answer is kept per place and zoom, and asked again only after the map stops.
   - Daily satellite: the NASA VIIRS day the tiles are drawn for (yesterday, as index.html asks GIBS).
   - Sentinel-2 cloudless (Satellite or Offline map without Esri): 2016, one mosaic for the world.
   - Esri Clarity ("Satellite, second look"): its own metadata service, World_Imagery_Clarity_Metadata on
     metadata.maptiles.arcgis.com (fields SRC_DATE, NICE_DESC, MinMapLevel, MaxMapLevel; CORS "*"; read from a GitHub runner on
     2026-11-07: Bangkok zoom 17 = 29 Oct 2017, DigitalGlobe WorldView-3).
   - Anything the metadata cannot answer: "date not published", said plainly; never a guess.
   - Printed and PDF maps (DZSO sheet, evacuation package, site survey, area report, medical plan slide) carry the same date
     on the map itself: OSAP_IMGDATE.caption(tileUrl, lat, lon, zoom) gives the line, OSAP_IMGDATE.tag/fill write it into an
     SVG <text data-imgdate> before the print is made (owner 7 Nov 2026: "date of imagery at the bottom of every satellite map").
   - Maps that are not pictures (Gray, Streets, Topographic, Sea floor, the Esri vector maps): no imagery item at all.
   - The same line stands in the top left corner of the map itself (asked for by a daily geolocator, 29 Dec 2026: "clearly visible in a
     corner of the map"; owner: "Let's add all his suggestions"), so a screenshot carries it. For Esri pictures it is a link to
     Esri's own Wayback page at the same spot: every past version of the picture there, each with its capture date.
   The sold version's Esri imagery comes through its own ArcGIS Location Platform key, so its dates are asked of that same paid
   service with that key, never of the public one. If the key is not allowed to read them, the line says so and the link remains. */
(function () {
  "use strict";
  var W = window, D = document;
  var ID_URL = "https://services.arcgisonline.com/arcgis/rest/services/World_Imagery/MapServer/identify";
  var CL_URL = "https://metadata.maptiles.arcgis.com/arcgis/rest/services/World_Imagery_Clarity_Metadata/MapServer/identify";
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var cache = {}, T = 0, seq = 0, el = null, last = "", chip = null;
  /* the paid imagery service's own identify address, from the address its tiles come from; "" without a key */
  function paidUrl() { var u = W.OSAP_ESRI ? W.OSAP_ESRI("World_Imagery") : ""; return /\/tile\/\{z\}/.test(u) && /token=/.test(u) ? u.replace(/\/tile\/\{z\}\/\{y\}\/\{x\}/, "/identify") : ""; }
  function wayback() { var m = map(), c = m.getCenter(); return "https://livingatlas.arcgis.com/wayback/#mapCenter=" + L.Util.wrapNum(c.lng, [-180, 180], true).toFixed(5) + "%2C" + c.lat.toFixed(5) + "%2C" + Math.min(19, Math.round(m.getZoom())) + "&mode=explore"; }
  function map() { return W.__asapMap; }
  function fmt(y, m, d) { return (d < 10 ? "0" : "") + d + " " + MON[m - 1] + " " + y; }
  /* what the base map is, as far as its date goes */
  function kind() {
    var B = W.OSAP_BASEMAP; if (!B || !B.get) return null;
    var id = B.shown ? B.shown() : B.get(), it = (B.list() || []).filter(function (x) { return x.id === id; })[0]; if (!it) return null;
    var note = it.note || "";
    if (id === "daily") return { k: "daily" };
    if (/Sentinel-2 cloudless/i.test(note) && (id === "sat" || id === "offline")) return { k: "s2" };
    if (id === "offline") return { k: "s2" };
    if (id === "clarity") return W.OSAP_SOLD ? { k: "none", src: "Esri Clarity" } : { k: "clarity" };
    /* Sharpest aerial lays government photos over the same Esri picture; the strip gives the Esri picture's date */
    if (id === "sat" || id === "hybrid" || id === "aerial") return W.OSAP_SOLD && !paidUrl() ? { k: "none", src: "Esri" } : { k: "esri" };
    return null;
  }
  function bar() {
    var b = D.getElementById("atk-bar"); if (!b) return null;
    if (!el || !b.contains(el)) {
      el = D.createElement("span"); el.className = "atk-img"; el.hidden = true;
      el.innerHTML = '<b class="atk-k">Imagery</b> <span class="atk-iv"></span><i class="atk-is"></i>';
      var tm = b.querySelector(".atk-tm"); if (tm) tm.after(el); else b.appendChild(el);
    }
    return el;
  }
  /* the line in the map's corner; hist: Esri has older pictures of this place to look at */
  function corner(text, src, title, hist) {
    var m = map(); if (!m) return;
    if (!chip) {
      chip = D.createElement("a"); chip.className = "osap-imgchip"; chip.target = "_blank"; chip.rel = "noopener noreferrer"; m.getContainer().appendChild(chip);
      L.DomEvent.disableClickPropagation(chip);
      chip.addEventListener("click", function () { if (chip.hasAttribute("href")) chip.href = wayback(); });
    }
    chip.textContent = "Imagery " + text + (src ? " · " + src : "");
    if (hist) chip.href = wayback(); else chip.removeAttribute("href");
    chip.title = (title || "") + (hist ? " Press for older pictures of this place, with their dates, on Esri's Wayback page (opens in a new tab)." : ""); chip.hidden = false;
  }
  function show(text, src, title, hist) {
    corner(text, src, title, hist);
    var e = bar(); if (!e) return;
    var key = text + "|" + src;
    if (key !== last) { e.querySelector(".atk-iv").textContent = text; e.querySelector(".atk-is").textContent = src ? " · " + src : ""; last = key; }
    e.title = title || ""; e.hidden = false;
  }
  function hide() { var e = bar(); if (e) { e.hidden = true; last = ""; } if (chip) chip.hidden = true; }
  function esriDate(a) {
    var v = a && (a["DATE (YYYYMMDD)"] || a.SRC_DATE);
    if (v && /^\d{8}$/.test(String(v))) { v = String(v); return fmt(+v.slice(0, 4), +v.slice(4, 6), +v.slice(6, 8)); }
    var m = a && /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(a.SRC_DATE2 || ""));
    return m ? fmt(+m[3], +m[1], +m[2]) : "";
  }
  /* the picture Esri draws at this zoom is the result whose map levels include it */
  function pick(res, z) {
    z = Math.min(19, Math.round(z));
    var hit = (res || []).filter(function (r) { var a = r.attributes || {}; return +a.MinMapLevel <= z && z <= +a.MaxMapLevel; });
    return hit.sort(function (a, b) { return (+b.attributes.DrawOrder || 0) - (+a.attributes.DrawOrder || 0); })[0] || null;
  }
  /* one capture-date answer for a point and zoom: Promise of { date, src, res } (date "" when none is published) */
  function lookup(clar, lat, lon, z) {
    /* close in, pictures from different days meet street by street: about 200 m apart there, 2 km farther out */
    var g = z >= 14 ? 500 : 50; lat = Math.round(lat * g) / g; lon = Math.round((((lon + 180) % 360 + 360) % 360 - 180) * g) / g;
    var key = (clar ? "c" : "e") + lat + "," + lon + "," + Math.min(19, Math.round(z));
    if (cache[key]) return cache[key];
    var d = 0.01;
    var paid = !clar && W.OSAP_SOLD ? paidUrl() : "", u = (clar ? CL_URL : paid || ID_URL) + (paid ? "&" : "?") + "f=json&geometryType=esriGeometryPoint&sr=4326&layers=" + (clar ? "visible" : "all") + "&tolerance=0&returnGeometry=false&geometry=" + lon + "," + lat +
      "&mapExtent=" + (lon - d) + "," + (lat - d) + "," + (lon + d) + "," + (lat + d) + "&imageDisplay=256,256,96";
    var ctl = W.AbortController ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    var pr = cache[key] = fetch(u, { signal: ctl ? ctl.signal : undefined, credentials: "omit", referrerPolicy: paid ? "strict-origin-when-cross-origin" : "no-referrer" })   /* the paid key only answers our own site */
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) {
        clearTimeout(to); if (!j || j.error) { var x = new Error("no answer"); x.refused = !!(j && j.error && [400, 403, 498, 499].indexOf(+j.error.code) >= 0); throw x; }
        var p = pick(j.results, z), a = p ? p.attributes : null;
        return { date: esriDate(a), src: a ? String(a.SOURCE || a.NICE_DESC || a.SOURCE_INFO || "Esri").slice(0, 40) : "Esri", res: a && (a["RESOLUTION (M)"] || a.SRC_RES) };
      }, function (e) { clearTimeout(to); throw e; });
    pr.catch(function () { delete cache[key]; });
    return pr;
  }
  function askEsri(clar) {
    var m = map(); if (!m) return;
    var c = m.getCenter(), my = ++seq;
    lookup(clar, c.lat, L.Util.wrapNum(c.lng, [-180, 180], true), m.getZoom()).then(function (o) { if (my === seq) paintEsri(o, clar); },
      function (e) { if (my === seq) show("date not available", clar ? "Esri Clarity" : "Esri", e && e.refused ? "Esri did not give OSAP the date of this picture." : "Esri's imagery dates could not be reached just now.", true); });
  }
  function paintEsri(o, clar) {
    if (o.date) show("current to " + o.date, o.src, "Capture date of the picture at the map centre, from Esri World Imagery" + (clar ? " (Clarity)" : "") + "'s metadata" + (o.res ? " (" + o.res + " m per pixel)" : "") + ". Pictures nearby can be older or newer.", true);
    else show("date not published", o.src, "At this zoom Esri shows a mosaic with no single capture date. Zoom in for the date of the picture.", true);
  }
  function paint(wait) {
    if (!bar()) return;
    var k = kind();
    if (!k) { hide(); return; }
    if (k.k === "daily") { var y = new Date(Date.now() - 864e5); show("current to " + fmt(y.getUTCFullYear(), y.getUTCMonth() + 1, y.getUTCDate()), "NASA VIIRS", "NASA VIIRS (NOAA-20) true color for this UTC day, worldwide."); return; }
    if (k.k === "s2") { show("from 2016", "Sentinel-2 cloudless", "One cloud-free mosaic of 2016 Sentinel-2 pictures for the whole world."); return; }
    if (k.k === "none") { show("date not published", k.src, "This imagery does not publish its capture dates."); return; }
    clearTimeout(T); T = setTimeout(function () { askEsri(k.k === "clarity"); }, wait === 0 ? 0 : 700);
  }
  var css = D.createElement("style");
  css.textContent = "#map .osap-imgchip{position:absolute;z-index:800;top:10px;left:50px;max-width:calc(100% - 150px);box-sizing:border-box;padding:4px 8px;border-radius:4px;background:rgba(16,24,32,.82);color:#fff;font:600 12.5px/1.35 'IBM Plex Sans',system-ui,sans-serif;text-decoration:none}@media(max-width:600px){#map .osap-imgchip{font-size:12px;padding:4px 7px;max-width:calc(100% - 118px)}}#map .osap-imgchip[hidden]{display:none}#map .osap-imgchip[href]:hover,#map .osap-imgchip[href]:focus-visible{text-decoration:underline}" +
    "#atk-bar .atk-img{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 8px;border-left:1px solid rgba(255,255,255,.18)}#atk-bar .atk-img[hidden]{display:none}" +
    "#atk-bar .atk-img .atk-iv{font-weight:600}#atk-bar .atk-img .atk-is{font-style:normal;color:#b8c4cc}@media (max-width:600px){#atk-bar .atk-img .atk-is{display:none}}";
  D.head.appendChild(css);
  (function wait(n) {
    var m = map();
    if (!m || !D.getElementById("atk-bar") || !W.OSAP_BASEMAP) { if (n < 300) setTimeout(function () { wait(n + 1); }, 200); return; }
    m.on("moveend zoomend", paint);
    /* a new base map adds its tile layer */
    m.on("layeradd", function (e) { if (e.layer && e.layer instanceof L.TileLayer) { clearTimeout(T); setTimeout(paint, 50); } });
    /* a base map that is not tiles (Streets, Gray) was picked, or the previous map is being looked at with the space bar */
    D.addEventListener("osap:base", function () { clearTimeout(T); seq++; paint(0); });
    paint();
  })(0);
  /* ---------- printed maps ---------- */
  /* which date source a tile address has */
  function kindOf(u) {
    u = String(u || "");
    if (/clarity\.maptiles\.arcgis\.com/i.test(u)) return "clarity";
    if (/World_Imagery/i.test(u)) return /ibasemaps-api|token=/i.test(u) || W.OSAP_SOLD ? "sold" : "esri";
    if (/gibs\.earthdata\.nasa\.gov/i.test(u)) return "gibs";
    if (/s2cloudless/i.test(u)) return "s2";
    return "";
  }
  /* one line for a printed map whose tiles come from address u, drawn at zoom z around lat, lon; "" when u is not imagery */
  function caption(u, lat, lon, z) {
    var k = kindOf(u);
    if (!k) return Promise.resolve("");
    if (k === "s2") { var y = /s2cloudless-((?:19|20)\d\d)_/i.exec(u); y = y ? y[1] : "2016";
      return Promise.resolve("Imagery from " + y + " (Sentinel-2 cloudless mosaic; no date per place)"); }
    if (k === "gibs") { var m = /(\d{4})-(\d{2})-(\d{2})/.exec(u);
      return Promise.resolve(m ? "Imagery current to " + fmt(+m[1], +m[2], +m[3]) + " (NASA VIIRS)" : "Imagery date not published (NASA VIIRS)"); }
    if (k === "sold" && !paidUrl()) return Promise.resolve("Imagery date not published (Esri)");
    return lookup(k === "clarity", lat, lon, z).then(function (o) {
      return o.date ? "Imagery current to " + o.date + " at the map centre (" + o.src + (k === "clarity" ? ", Esri Clarity" : ", Esri World Imagery") + ")"
        : "Imagery date not published at this scale (" + o.src + ")";
    }, function () { return "Imagery date not available (Esri did not answer)"; });
  }
  function tag(u, lat, lon, z) { return JSON.stringify({ u: u, la: lat, lo: lon, z: z }).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;"); }
  /* write the line into every [data-imgdate] element under root; never waits more than 10 s */
  function fill(root) {
    if (!root || !root.querySelectorAll) return Promise.resolve();
    var els = Array.prototype.slice.call(root.querySelectorAll("[data-imgdate]"));
    var all = Promise.all(els.map(function (e) {
      var o; try { o = JSON.parse(e.getAttribute("data-imgdate")); } catch (x) { return null; }
      return caption(o.u, o.la, o.lo, o.z).then(function (t) { e.textContent = t; e.removeAttribute("data-imgdate"); });
    }));
    return Promise.race([all, new Promise(function (ok) { setTimeout(ok, 10000); })]).then(function () {
      els.forEach(function (e) { if (e.hasAttribute("data-imgdate")) { e.textContent = "Imagery date not available (no answer in time)"; e.removeAttribute("data-imgdate"); } });
    });
  }
  /* the SVG line itself, for a printed map Wd wide whose bottom is at y */
  function svgLine(u, lat, lon, z, x, y, o) {
    if (!kindOf(u)) return "";
    o = o || {};
    return '<text x="' + x + '" y="' + y + '" text-anchor="end" font-size="' + (o.fs || 9) + '" font-weight="700" font-family="system-ui,sans-serif" fill="' + (o.fill || "#fff") + '" stroke="' + (o.stroke || "#000") +
      '" stroke-width="2" paint-order="stroke" data-imgdate="' + tag(u, lat, lon, z) + '">Imagery date: reading…</text>';
  }
  W.OSAP_IMGDATE = { paint: paint, caption: caption, fill: fill, tag: tag, svgLine: svgLine, kindOf: kindOf, _pick: pick, _date: esriDate };
})();
