/* AXIOM OSAP · Satellite before/after: two Sentinel-2 (or older Landsat) passes of any place in the world, side by side or with a swipe
   slider on the map, plus a quick switch for NASA's daily true-colour picture (MODIS / VIIRS) of a chosen day.
   - Where it lives: the Area menu ("Satellite before/after", uses the drawn shape or asks for one) and Map overlays, section
     "Satellite imagery" (opens the same window for the drawn area or, with none, the map view; and the NASA daily switch).
     The long-press ring's Satellite button opens it for a box round that spot (openPoint, 1 Jan 2027).
     The window is a split-view window (W.OSAP_SPLIT) so the map stays usable beside it. No toolbar button.
   - Passes: Element 84 Earth Search STAC (https://earth-search.aws.element84.com/v1, collection sentinel-2-l2a, keyless, CORS "*";
     checked from a GitHub runner on 2026-10-19; the app read real COGs there for Kyiv, Bangkok, Sydney, Reykjavik and a UTM zone edge). Items over the area are grouped into passes (one
     satellite, one UTC day); when a tile was processed twice the newer processing is kept. Cloud % is the item's eo:cloud_cover,
     which is for the whole 110 km tile, not the drawn area: a "clear" pass can still be cloudy over the area, and the reverse.
   - Pictures: each item's "visual" asset, the true-colour (TCI) Cloud Optimised GeoTIFF in the sentinel-cogs bucket on AWS Open
     Data (CORS "*", byte ranges). It is read in the browser with geotiff.js (assets/vendor/geotiff-3.0.5.js, MIT, loaded the first
     time a picture is drawn): only the window over the area and only the overview level that matches the screen are fetched,
     then each pixel is moved from the tile's UTM grid onto the web map. Nothing is stored or sent anywhere else.
     Bright ground (desert, salt flats, snow): the 8-bit true-colour picture clips at about 30 % reflectance, so when more than
     a fifth of the drawn pixels come back at 255 both passes are drawn again from the 16-bit B04 / B03 / B02 COGs on one fixed
     scale (0 to 50 % reflectance) and the window says so (Jebel Dukhan, Bahrain, 2026-11-16: 90 % of the TCI pixels were white).
   - Swipe on the map: the pictures fill a dashed box; with no drawn area the box is the map view and follows the map. A note on
     the map says when the pictures stop at the box, when zoomed in past 10 m pixels, and when the bright-ground scale is on.
     Licence: Copernicus Sentinel data, free and open; every picture carries "Contains modified Copernicus Sentinel data <year>".
   - NASA daily: GIBS WMTS (gibs.earthdata.nasa.gov, keyless, CORS "*", public domain), Corrected Reflectance true colour from
     VIIRS (NOAA-20, Suomi NPP, NOAA-21) or MODIS (Terra, Aqua), about 250 m, one picture per day stitched from that day's passes.
   - Every scene shows its scene id(s), the pass time in Zulu and local time, the cloud % and a link to its STAC item.
   - Choices (view mode, cloud filter, NASA layer and date) are kept in this browser only (localStorage "osap-sat"); they are
     settings, not work, so they are not in workspaces.
   - Planes in the air: a "Find planes in the After pass" button hands the pass to assets/osap-satplanes.js, which reads the
     four 10 m bands itself and lists what it finds under the button (#satpl).
   - Band views (4 Dec 2026): a "Bands" choice redraws both passes from the 16-bit L2A band COGs (same bucket, same licence):
     color infrared, short-wave infrared, urban false color, and the NDVI / NDWI / NBR indices on fixed color ramps with a legend.
     See VIEWS. Standard multispectral views at 10-20 m for situational awareness (checked against the locked-features rule).
   - Older pictures (1 Jan 2027): "How far back" sets the Before picture from any year since 1972, or finds the oldest clear one.
     Landsat, USGS, public domain: see "older pictures" in the pure helpers for the sources and their limits.
   - From a report: index.html's report panel has "See this place from space" (OSAP_SAT.openAt): an 8 km box round the report's
     point, passes picked round the report's day (pickAround) and the view its words suggest (suggestView, keyword rules, not AI).
   API: window.OSAP_SAT { open(), openAt(lat, lon, { when, title, text, view }), openPoint(lat, lon), view(id), suggest(text), close(), isOpen(), render(pass, bb, w, h, signal) (also used by assets/osap-newimg.js), state(), gibs(bool), setGibsDate(iso), setGibsLayer(id), pick(which, key),
        mode("side"|"swipe"), _t: pure helpers for tests, _io: { tif, utm, snap, dual, redraw } for assets/osap-satplanes.js }  */
(function () {
  "use strict";

  /* ---------- pure helpers (also used by tests/sat.test.mjs) ---------- */
  var STAC = "https://earth-search.aws.element84.com/v1";
  var DAY = 864e5;
  function bboxOf(poly) {
    var w = 180, s = 90, e = -180, n = -90;
    (poly || []).forEach(function (p) { var la = +p[0], lo = +p[1]; if (!isFinite(la) || !isFinite(lo)) return; if (lo < w) w = lo; if (lo > e) e = lo; if (la < s) s = la; if (la > n) n = la; });
    return w <= e && s <= n ? [w, s, e, n] : null;
  }
  function isoDay(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function searchUrl(bb, fromMs, toMs, limit) {
    var r = function (v) { return Math.round(v * 1e5) / 1e5; };
    return STAC + "/search?collections=sentinel-2-l2a&bbox=" + [r(bb[0]), r(bb[1]), r(bb[2]), r(bb[3])].join(",") +
      "&datetime=" + new Date(fromMs).toISOString().slice(0, 19) + "Z/" + new Date(toMs).toISOString().slice(0, 19) + "Z" +
      "&limit=" + (limit || 100) + "&sortby=-properties.datetime";
  }
  function safeUrl(u) { return /^https:\/\//i.test(String(u || "")) ? String(u) : ""; }
  /* the 16-bit red, green and blue 10 m bands of an item (B04, B03, B02), for bright ground where the 8-bit true-colour picture
     is clipped white: the item's own asset links, else the files next to TCI.tif (the sentinel-cogs layout). Null when unsure. */
  function bandsOf(f, href) {
    var a = f.assets || {}, out = ["red", "green", "blue"].map(function (k, i) {
      var u = safeUrl(a[k] && a[k].href); if (u && /\.tif{1,2}$/i.test(u.split("?")[0])) return u;
      return /\/TCI\.tif$/i.test(href) ? href.replace(/TCI\.tif$/i, ["B04", "B03", "B02"][i] + ".tif") : "";
    });
    return out.every(Boolean) ? out : null;
  }
  /* every band an item lists that the band views use, by band name: the item's own asset links (Earth Search keys), else the file
     next to TCI.tif (the sentinel-cogs layout: B02.tif … B12.tif, B8A.tif). Bands not found are left out. */
  var BANDK = { B02: "blue", B03: "green", B04: "red", B08: "nir", B8A: "nir08", B11: "swir16", B12: "swir22" };
  function bandUrls(f, href) {
    var a = (f && f.assets) || {}, out = {};
    Object.keys(BANDK).forEach(function (b) {
      var u = safeUrl(a[BANDK[b]] && a[BANDK[b]].href);
      if (u && /\.tif{1,2}$/i.test(u.split("?")[0])) out[b] = u;
      else if (/\/TCI\.tif$/i.test(href || "")) out[b] = href.replace(/TCI\.tif$/i, b + ".tif");
    });
    return out;
  }
  /* BAND VIEWS (owner 4 Dec 2026, "the additional satellite bands"): standard Sentinel-2 band combinations and indices, drawn in this
     browser from the 16-bit L2A bands on one fixed scale per view, so two dates compare. Every view is a picture of the bands as
     measured, not a finding: a color is a reflectance, not a label. Composites: [R, G, B] bands with the reflectance that is drawn
     full bright. Indices: (a - b) / (a + b) of two bands, drawn on a color ramp (stops [value, [r, g, b]]; two stops at one value
     make a hard step). 20 m bands (B8A, B11, B12) are read on their own 20 m grid. */
  var VIEWS = [
    { id: "natural", name: "Natural color", good: "What the eye would see from above (the standard true-color picture)." },
    { id: "cir", name: "Color infrared", bands: ["B08", "B04", "B03"], max: [0.5, 0.3, 0.3],
      good: "Healthy plants show bright red; towns, bare ground and burnt land show blue-grey to brown; water is dark. Good for crops, forest and flood edges." },
    { id: "swir", name: "Short-wave infrared", bands: ["B12", "B8A", "B04"], max: [0.5, 0.5, 0.3],
      good: "Sees through thin smoke and haze. Fresh burn scars show dark red-brown, active fires glow orange, plants green and water black." },
    { id: "urban", name: "Urban false color", bands: ["B12", "B11", "B04"], max: [0.5, 0.5, 0.3],
      good: "Built-up areas and bare ground show purple, grey and tan, plants green and water black. Shows how far towns, camps and mines spread." },
    { id: "ndvi", name: "Vegetation index (NDVI)", idx: ["B08", "B04"], lo: "Water, cloud", hi: "Dense plants",
      ramp: [[-0.4, [62, 92, 140]], [0, [140, 155, 178]], [0, [140, 81, 10]], [0.15, [216, 179, 101]], [0.3, [246, 232, 195]], [0.5, [127, 188, 65]], [0.9, [27, 120, 55]]],
      good: "How green the plants are: brown is bare or dead ground, then yellow, then green for dense plants. Water, cloud and snow fall below 0 and show blue-grey. Compare two dates to see crop failure, drought or cleared forest." },
    { id: "ndwi", name: "Water index (NDWI)", idx: ["B03", "B08"], lo: "Land", hi: "Open water",
      ramp: [[-0.6, [235, 226, 205]], [0, [190, 178, 150]], [0, [158, 202, 225]], [0.5, [8, 81, 156]]],
      good: "Open water in blue (above 0), land in tan. Compare two dates to see floods, dam releases and shrinking lakes." },
    { id: "nbr", name: "Burn ratio (NBR)", idx: ["B08", "B12"], lo: "Burnt, bare or built-up", hi: "Healthy plants",
      ramp: [[-0.5, [45, 0, 0]], [-0.1, [178, 24, 43]], [0.1, [244, 165, 130]], [0.3, [217, 240, 211]], [0.8, [27, 120, 55]]],
      good: "Healthy plants green; burnt ground dark red to black, but towns, bare soil and water are low too, so one date alone does not show a fire. Compare before and after: land that turned from green to dark red between the two dates is what burnt." }
  ];
  function viewOf(id) { return VIEWS.filter(function (v) { return v.id === id; })[0] || VIEWS[0]; }
  function viewBands(v) { return v.bands || v.idx || []; }
  /* the bands of a view for one item, in the view's order; null when any is missing */
  function viewUrls(v, it) {
    var b = viewBands(v), m = (it && it.b) || {}, u = b.map(function (k) { return m[k] || ""; });
    return b.length && u.every(Boolean) ? u : null;
  }
  function rampAt(ramp, x) {
    if (!(x > ramp[0][0])) return ramp[0][1].slice();
    for (var i = 1; i < ramp.length; i++) {
      var a = ramp[i - 1], b = ramp[i]; if (x > b[0]) continue;
      var f = b[0] > a[0] ? (x - a[0]) / (b[0] - a[0]) : 1;
      return [0, 1, 2].map(function (k) { return Math.round(a[1][k] + (b[1][k] - a[1][k]) * f); });
    }
    return ramp[ramp.length - 1][1].slice();
  }
  /* one pixel of a band view from its raw 16-bit values (in the view's band order) -> [r, g, b], or null for no data */
  function viewPixel(v, vals, off) {
    for (var i = 0; i < vals.length; i++) if (!vals[i]) return null;
    var rf = vals.map(function (x) { return (x - (off || 0)) / 10000; });
    if (v.bands) return rf.map(function (r, k) { var q = r / v.max[k]; return q <= 0 ? 1 : q >= 1 ? 255 : Math.max(1, Math.round(q * 255)); });
    var s = rf[0] + rf[1]; if (!(Math.abs(s) > 1e-6)) return null;
    var c = rampAt(v.ramp, (rf[0] - rf[1]) / s); return [Math.max(1, c[0]), c[1], c[2]];
  }
  /* which view fits a report, from its words (the button on a report opens that view; the user can switch). Plain keyword rules,
     not AI: fire and strike words -> short-wave infrared, flood words -> water index, crop and forest words -> vegetation index,
     building and mining words -> urban false color; anything else -> natural color. */
  var SUGGEST = [
    ["swir", /\b(wild ?fires?|forest fires?|bush ?fires?|brush ?fires?|blaze|burn(ed|t|ing)?|burn scars?|fires?|flames|arson|hot ?spots?|explosions?|blasts?|air ?strikes?|strikes?|shelling|refinery|depot|oil|fuel|smoke|volcan\w*|eruption|lava)\b/i],
    ["ndwi", /\b(flood\w*|inundat\w*|dams?|reservoirs?|levees?|storm surge|typhoon|cyclone|hurricane|monsoon|tsunami|overflow\w*|waterlogged|lake|river (burst|rise)\w*)\b/i],
    ["ndvi", /\b(drought|crops?|harvest\w*|deforest\w*|logging|locusts?|famine|farm\w*|rice|plantations?|forest loss|wheat|vegetation)\b/i],
    ["urban", /\b(mining|mines?|quarr\w*|construction|reclamation|camps?|sprawl|settlements?|airstrips?|runways?|new base)\b/i]
  ];
  function suggestView(text) {
    var t = String(text || ""); for (var i = 0; i < SUGGEST.length; i++) if (SUGGEST[i][1].test(t)) return SUGGEST[i][0];
    return "natural";
  }
  /* a report's place and date: After = the first pass at or after the report day (clear if one is within 30 days), Before = the
     last clear pass before it (else the nearest older pass). Passes newest first, as groupPasses gives them. */
  function pickAround(passes, whenMs, maxCloud) {
    if (!passes || !passes.length || !isFinite(whenMs)) return pickDefault(passes, maxCloud, 30);
    var mc = maxCloud == null ? 20 : maxCloud, day0 = Date.parse(isoDay(whenMs) + "T00:00:00Z");
    var clear = function (p) { return p.cloud != null && p.cloud <= mc; };
    var later = passes.filter(function (p) { return p.t >= day0; }).sort(function (a, b) { return a.t - b.t; });
    var after = later.filter(function (p) { return clear(p) && p.t - day0 <= 30 * DAY; })[0] || later[0] || null;
    var older = passes.filter(function (p) { return p.t < day0; });
    var before = older.filter(clear)[0] || older[0] || null;
    if (!after && before) { after = before; before = older.filter(function (p) { return p.t < after.t - 0.5 * DAY && clear(p); })[0] || older.filter(function (p) { return p.t < after.t - 0.5 * DAY; })[0] || null; }
    return { after: after, before: before };
  }
  /* L2A reflectance = (DN - offset) / 10000. Processing baseline 04.00 and later (from 2022-01-25) adds 1000 to every value,
     unless Earth Search says it has already taken it off. */
  function boaOffset(p, t) {
    if (p["earthsearch:boa_offset_applied"] === true) return 0;
    var b = parseFloat(p["s2:processing_baseline"]);
    return (isFinite(b) ? b >= 4 : t >= Date.parse("2022-01-25T00:00:00Z")) ? 1000 : 0;
  }
  /* one 16-bit band value -> 0..255: reflectance 0 to 50 % drawn straight (the same scale for every pass, so two dates compare) */
  function stretch(v, off) { if (!v) return 0; var r = (v - off) / 5000; return r <= 0 ? 1 : r >= 1 ? 255 : Math.max(1, Math.round(r * 255)); }
  /* STAC features -> passes, newest first: { key, t (ms), date, sat, cloud (mean %), items: [{ id, tile, href, stac, t, cloud }] } */
  function groupPasses(features) {
    var P = {};
    (features || []).forEach(function (f) {
      if (!f || !f.properties || !f.assets) return;
      var p = f.properties, t = Date.parse(p.datetime), href = safeUrl(f.assets.visual && f.assets.visual.href);
      if (!isFinite(t) || !href || !/\.tif{1,2}$/i.test(href.split("?")[0])) return;
      var id = String(f.id || ""), sat = String(p.platform || (id.match(/^S2[A-D]/i) || ["S2"])[0]).replace(/^sentinel-/i, "S").toUpperCase();
      var tile = String(p["grid:code"] || "").replace(/^MGRS-/, "") || (id.match(/_(\d{1,2}[A-Z]{3})_/) || [, ""])[1];
      var key = sat + "_" + isoDay(t), g = P[key] || (P[key] = { key: key, t: t, date: isoDay(t), sat: sat, items: [] });
      var self = ((f.links || []).filter(function (l) { return l && l.rel === "self"; })[0] || {}).href;
      var it = { id: id, tile: tile, href: href, stac: safeUrl(self) || STAC + "/collections/sentinel-2-l2a/items/" + encodeURIComponent(id), t: t,
        cloud: isFinite(+p["eo:cloud_cover"]) ? +p["eo:cloud_cover"] : null, run: +((id.match(/_(\d+)_L2A$/) || [, 0])[1]),
        bands: bandsOf(f, href), b: bandUrls(f, href), off: boaOffset(p, t) };
      /* the same tile processed twice (…_0_L2A, …_1_L2A): keep the newer processing */
      var dup = g.items.filter(function (x) { return x.tile && x.tile === it.tile; })[0];
      if (dup) { if (it.run > dup.run) g.items[g.items.indexOf(dup)] = it; }
      else g.items.push(it);
      if (t < g.t) g.t = t;
    });
    return Object.keys(P).map(function (k) {
      var g = P[k], cs = g.items.map(function (x) { return x.cloud; }).filter(function (c) { return c != null; });
      g.cloud = cs.length ? cs.reduce(function (a, b) { return a + b; }, 0) / cs.length : null;
      g.items.sort(function (a, b) { return (a.cloud == null ? 101 : a.cloud) - (b.cloud == null ? 101 : b.cloud); });
      return g;
    }).sort(function (a, b) { return b.t - a.t; });
  }
  /* default pair: "after" = the newest pass at or under maxCloud (else the newest), "before" = the pass at or under maxCloud
     nearest to gapDays before it (else the least cloudy within 12 days of that, else the nearest older pass) */
  function pickDefault(passes, maxCloud, gapDays) {
    if (!passes || !passes.length) return { after: null, before: null };
    var mc = maxCloud == null ? 20 : maxCloud, gap = (gapDays == null ? 30 : gapDays) * DAY;
    var clear = function (p) { return p.cloud != null && p.cloud <= mc; };
    var after = passes.filter(clear)[0] || passes[0];
    var older = passes.filter(function (p) { return p.t < after.t - 0.5 * DAY; });
    var near = function (L) { return L.slice().sort(function (a, b) { return Math.abs(a.t - (after.t - gap)) - Math.abs(b.t - (after.t - gap)); })[0] || null; };
    /* none clear: the least cloudy within 12 days of the target, else the nearest */
    var win = older.filter(function (p) { return Math.abs(p.t - (after.t - gap)) <= 12 * DAY; }).sort(function (a, b) { return (a.cloud == null ? 101 : a.cloud) - (b.cloud == null ? 101 : b.cloud); })[0];
    return { after: after, before: near(older.filter(clear)) || win || near(older) };
  }
  /* WGS84 -> UTM (Krüger series, error well under a metre inside a zone and a few metres at its edge) */
  function utm(lat, lon, zone, south) {
    var a = 6378137, f = 1 / 298.257223563, k0 = 0.9996, n = f / (2 - f), n2 = n * n, n3 = n2 * n;
    var A = a / (1 + n) * (1 + n2 / 4 + n2 * n2 / 64), al = [n / 2 - 2 * n2 / 3 + 5 * n3 / 16, 13 * n2 / 48 - 3 * n3 / 5, 61 * n3 / 240];
    var phi = lat * Math.PI / 180, dl = (lon - (zone * 6 - 183)) * Math.PI / 180, c = 2 * Math.sqrt(n) / (1 + n), sp = Math.sin(phi);
    var t = Math.sinh(atanh(sp) - c * atanh(c * sp)), xi = Math.atan2(t, Math.cos(dl)), eta = atanh(Math.sin(dl) / Math.sqrt(1 + t * t));
    var E = eta, N = xi;
    for (var j = 1; j <= 3; j++) { E += al[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); N += al[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); }
    return [500000 + k0 * A * E, (south ? 10000000 : 0) + k0 * A * N];
  }
  function atanh(x) { return 0.5 * Math.log((1 + x) / (1 - x)); }
  /* EPSG 326zz (north) / 327zz (south) -> { zone, south } */
  function utmOf(epsg) { epsg = +epsg; if (epsg > 32600 && epsg <= 32660) return { zone: epsg - 32600, south: false }; if (epsg > 32700 && epsg <= 32760) return { zone: epsg - 32700, south: true }; return null; }
  function mercY(lat) { var s = Math.sin(Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180); return 0.5 * Math.log((1 + s) / (1 - s)); }
  function latOfY(y) { return (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI; }
  /* a bbox [w,s,e,n] drawn W x H px on the web map: the lat/lon of each node of a grid every `step` px (for interpolation) */
  function gridLL(bb, Wd, Ht, step) {
    var y0 = mercY(bb[3]), y1 = mercY(bb[1]), nx = Math.ceil(Wd / step) + 1, ny = Math.ceil(Ht / step) + 1, out = [];
    for (var j = 0; j < ny; j++) { var py = Math.min(Ht, j * step), lat = latOfY(y0 + (y1 - y0) * py / Ht);
      for (var i = 0; i < nx; i++) { var px = Math.min(Wd, i * step); out.push([lat, bb[0] + (bb[2] - bb[0]) * px / Wd]); } }
    return { nx: nx, ny: ny, step: step, ll: out };
  }
  /* a box [w,s,e,n] in tile metres widened to the tile's pixel edges (origin = the tile's corner, pixel = res) */
  function snap(r, tb, res) {
    return [tb[0] + Math.floor((r[0] - tb[0]) / res + 1e-9) * res, tb[1] + Math.floor((r[1] - tb[1]) / res + 1e-9) * res,
      tb[0] + Math.ceil((r[2] - tb[0]) / res - 1e-9) * res, tb[1] + Math.ceil((r[3] - tb[1]) / res - 1e-9) * res];
  }
  function cloudTxt(c) { return c == null ? "cloud ?" : (c < 1 ? "<1" : Math.round(c)) + "% cloud"; }
  function sizeKm(bb) {
    var mid = (bb[1] + bb[3]) / 2, kx = 111.32 * Math.cos(mid * Math.PI / 180);
    return [(bb[2] - bb[0]) * kx, (bb[3] - bb[1]) * 110.57];
  }
  /* ---------- older pictures: Landsat, 1972 to now (owner 1 Jan 2027, "go back as far as we can") ----------
     USGS Landsat Collection 2 (public domain). Scenes come from the USGS STAC server, pictures from the USGS dynamic tiler
     (landsatlook.usgs.gov, no key; checked 2027-01-01). Two sets:
     - Landsat 1 to 5 MSS, 25 Jul 1972 to the early 1990s, about 60 m, Level-1 (landsat-c2l1): green, red and near infrared only, so
       there is no natural color; drawn as color infrared and stretched to the contrast of the box. "L1GS" scenes were placed from
       the satellite's position only and can sit hundreds of metres off: they are marked and picked last.
     - Landsat 4 to 9, Aug 1982 on, 30 m, Level-2 surface reflectance (landsat-c2l2-sr), drawn on the same fixed scales as the
       Sentinel-2 views. Landsat 7 pictures after 31 May 2003 have empty stripes (its scan-line corrector failed): marked, picked last. */
  var LSTAC = "https://landsatlook.usgs.gov/stac-server", LTILE = "https://landsatlook.usgs.gov/dynamic-tiler/scenes/";
  var LFIRST = Date.parse("1972-07-25T00:00:00Z"), LSR0 = 1982, LMSS1 = 1995, S2Y0 = 2015;
  var LBAND = { B02: "blue", B03: "green", B04: "red", B08: "nir08", B8A: "nir08", B11: "swir16", B12: "swir22" };
  function lsUrl(mss, bb, fromMs, toMs, limit) {
    var r = function (v) { return Math.round(v * 1e5) / 1e5; };
    return LSTAC + "/search?collections=" + (mss ? "landsat-c2l1" : "landsat-c2l2-sr") + "&bbox=" + bb.map(r).join(",") +
      "&datetime=" + new Date(fromMs).toISOString().slice(0, 19) + "Z/" + new Date(toMs).toISOString().slice(0, 19) + "Z" +
      "&limit=" + (limit || 250) + "&sortby=%2Bproperties.datetime";
  }
  function inRing(x, y, g) { var c = false; for (var i = 0, j = g.length - 1; i < g.length; j = i++) if ((g[i][1] > y) !== (g[j][1] > y) && x < (g[j][0] - g[i][0]) * (y - g[i][1]) / (g[j][1] - g[i][1]) + g[i][0]) c = !c; return c; }
  /* STAC features -> passes like groupPasses gives (one satellite, one UTC day), newest first, with ls: { mss, res, rough, striped,
     cover (share of the box inside the scenes, 0..1) }. Night scenes and passes over less than half of the box are left out. */
  function lsPasses(features, mss, bb) {
    var P = {};
    (features || []).forEach(function (f) {
      if (!f || !f.properties) return;
      var p = f.properties, t = Date.parse(p.datetime), id = String(f.id || ""), n = +((/^LANDSAT_(\d)$/.exec(String(p.platform || "")) || [])[1]);
      if (!isFinite(t) || !n || !(mss ? /^LM0[1-5]_L1/ : /^L[TEC]0[4-9]_L2S[PR]_\w+_SR$/).test(id) || !/^\w+$/.test(id)) return;
      if (isFinite(p["view:sun_elevation"]) && p["view:sun_elevation"] < 5) return;
      var ring = f.geometry && f.geometry.type === "Polygon" && f.geometry.coordinates && f.geometry.coordinates[0];
      var key = "LS" + n + (mss ? "M" : "") + "_" + isoDay(t), g = P[key] || (P[key] = { key: key, t: t, date: isoDay(t), sat: "Landsat " + n, items: [] });
      var c = p["eo:cloud_cover"]; c = c != null && isFinite(+c) && +c >= 0 ? +c : null;
      g.items.push({ id: id, tile: String(p["landsat:wrs_path"] || "") + String(p["landsat:wrs_row"] || ""), stac: LSTAC + "/collections/" + (mss ? "landsat-c2l1" : "landsat-c2l2-sr") + "/items/" + encodeURIComponent(id),
        t: t, cloud: c, ring: ring || null, rough: /_L1GS_/.test(id) });
      if (t < g.t) g.t = t;
    });
    return Object.keys(P).map(function (k) {
      var g = P[k], hit = 0, N = 7;
      for (var i = 0; i < N; i++) for (var j = 0; j < N; j++) { var x = bb[0] + (bb[2] - bb[0]) * (i + 0.5) / N, y = bb[1] + (bb[3] - bb[1]) * (j + 0.5) / N; if (g.items.some(function (it) { return it.ring && inRing(x, y, it.ring); })) hit++; }
      var cs = g.items.map(function (x) { return x.cloud; }).filter(function (c) { return c != null; });
      g.cloud = cs.length ? cs.reduce(function (a, b) { return a + b; }, 0) / cs.length : null;
      g.items.sort(function (a, b) { return (a.rough - b.rough) || (a.cloud == null ? 101 : a.cloud) - (b.cloud == null ? 101 : b.cloud); });
      g.ls = { mss: !!mss, res: mss ? 60 : 30, rough: g.items.some(function (x) { return x.rough; }), striped: g.sat === "Landsat 7" && g.t > Date.parse("2003-05-31T00:00:00Z"), cover: hit / (N * N) };
      return g;
    }).filter(function (g) { return g.ls.cover >= 0.5; }).sort(function (a, b) { return b.t - a.t; });
  }
  /* how poor a pass is as a picture, 0 = clear, whole, in place */
  function flaws(p, mc) {
    return (p.cloud == null || p.cloud > mc ? 4 : 0) + (p.ls && p.ls.rough ? 2 : 0) + (p.ls && p.ls.striped ? 2 : 0) + (p.ls && p.ls.cover < 0.97 ? 1 : 0);
  }
  /* the picture to show for a year: the fewest flaws, then the sharpest, then the nearest to the After picture's time of year (so
     crops, snow and water levels compare); only passes before `beforeMs` */
  function pickYear(passes, year, afterMs, maxCloud) {
    var mc = maxCloud == null ? 20 : maxCloud, doy = function (ms) { var d = new Date(ms); return (ms - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY; }, d0 = doy(afterMs);
    var off = function (p) { var d = Math.abs(doy(p.t) - d0); return Math.min(d, 365 - d); }, res = function (p) { return p.ls ? p.ls.res : 10; };
    return (passes || []).filter(function (p) { return new Date(p.t).getUTCFullYear() === year && p.t < afterMs - 0.5 * DAY; })
      .sort(function (a, b) { return flaws(a, mc) - flaws(b, mc) || res(a) - res(b) || off(a) - off(b); })[0] || null;
  }
  /* the oldest picture worth showing: clear, in place and whole; else the oldest with the fewest flaws */
  function pickOldest(passes, maxCloud) {
    var mc = maxCloud == null ? 20 : maxCloud;
    return (passes || []).slice().sort(function (a, b) { return flaws(a, mc) - flaws(b, mc) || a.t - b.t; })[0] || null;
  }
  /* the tiler's bands and scale for a view: [query, max reflectance per band or null (raw numbers, stretched here)] */
  function lsBands(v, mss) {
    if (mss) return { q: "bands=nir08,red,green", max: null };
    var b = v.bands || v.idx || ["B04", "B03", "B02"], mx = v.bands ? v.max : v.idx ? [0.6, 0.6] : [0.3, 0.3, 0.3];
    b = b.slice(); mx = mx.slice(); while (b.length < 3) { b.push(b[b.length - 1]); mx.push(mx[mx.length - 1]); }
    /* Collection 2 Level-2: reflectance = number x 0.0000275 - 0.2 */
    return { q: "bands=" + b.map(function (k) { return LBAND[k]; }).join(",") + mx.map(function (m) { return "&rescale=" + Math.round(0.2 / 0.0000275) + "," + Math.round((m + 0.2) / 0.0000275); }).join(""), max: mx };
  }
  /* 2nd and 98th percentile of one channel of RGBA pixels (drawn pixels only) */
  function span98(px, ch) {
    var h = new Uint32Array(256), n = 0, i; for (i = 0; i < px.length; i += 4) if (px[i + 3] > 127) { h[px[i + ch]]++; n++; }
    var lo = 0, hi = 255, acc = 0, a = false; for (i = 0; i < 256; i++) { acc += h[i]; if (!a && acc >= n * 0.02) { lo = i; a = true; } if (acc >= n * 0.98) { hi = i; break; } }
    return [lo, Math.max(lo + 8, hi)];
  }
  /* each channel stretched to its own 2nd to 98th percentile, for a pair where one picture has no fixed scale (MSS) */
  function ownScale(px) {
    var s = [0, 1, 2].map(function (c) { return span98(px, c); });
    for (var i = 0; i < px.length; i += 4) if (px[i + 3]) for (var c = 0; c < 3; c++) px[i + c] = Math.max(0, Math.min(255, (px[i + c] - s[c][0]) * 255 / (s[c][1] - s[c][0])));
  }
  /* the view with twice the range, so bright desert is not cut off before ownScale() */
  function wide(v) { return v.bands ? Object.assign({}, v, { max: v.max.map(function (m) { return Math.min(1, m * 2); }) }) : v; }
  /* web-map tiles (512 px) over a box drawn Wd wide: the zoom and each tile's place on the canvas */
  function lsTiles(bb, Wd, Ht) {
    var z = Math.max(7, Math.min(12, Math.ceil(Math.log(Wd * 360 / 512 / (bb[2] - bb[0])) / Math.LN2 - 0.25))), n = Math.pow(2, z);
    var X = function (lo) { return (lo + 180) / 360 * n; }, Y = function (la) { return (1 - mercY(la) / Math.PI) / 2 * n; };
    var x0 = X(bb[0]), x1 = X(bb[2]), y0 = Y(bb[3]), y1 = Y(bb[1]), sx = Wd / (x1 - x0), sy = Ht / (y1 - y0), out = [];
    for (var y = Math.max(0, Math.floor(y0)); y < Math.min(n, y1); y++) for (var x = Math.floor(x0); x < x1; x++) out.push({ z: z, x: ((x % n) + n) % n, y: y, px: (x - x0) * sx, py: (y - y0) * sy, w: sx, h: sy });
    return out;
  }
  function resOf(p) { return p && p.ls ? p.ls.res : 10; }
  var T = { lsUrl: lsUrl, lsPasses: lsPasses, pickYear: pickYear, pickOldest: pickOldest, lsBands: lsBands, span98: span98, lsTiles: lsTiles, flaws: flaws, snap: snap, bandsOf: bandsOf, bandUrls: bandUrls, VIEWS: VIEWS, viewOf: viewOf, viewUrls: viewUrls, viewPixel: viewPixel, rampAt: rampAt, suggestView: suggestView, pickAround: pickAround, boaOffset: boaOffset, stretch: stretch, bboxOf: bboxOf, searchUrl: searchUrl, groupPasses: groupPasses, pickDefault: pickDefault, utm: utm, utmOf: utmOf, mercY: mercY, latOfY: latOfY, gridLL: gridLL, cloudTxt: cloudTxt, sizeKm: sizeKm, isoDay: isoDay };
  if (typeof module === "object" && module.exports) module.exports = T;
  if (typeof window === "undefined") return;

  /* ---------- browser ---------- */
  var W = window, D = document;
  if (/[?&]watchscan=1(&|$)/.test(location.search)) return;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function Tm() { return W.OSAP_TIME || { dualT: function (ms) { return new Date(ms).toISOString().slice(0, 16).replace("T", " ") + "Z"; } }; }
  function dual(ms) { return Tm().dualT(ms, { date: true }); }
  function toast(m) { if (W.OSAP_ATAK && W.OSAP_ATAK.toast) W.OSAP_ATAK.toast(m); }
  var KEY = "osap-sat", CLIP = 0.2, LIB = "assets/vendor/geotiff-3.0.5.js", MAX_DEG = 2.5, MAX_TILES = 9;
  var GIBS = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/";
  /* [GIBS id, label, last full day]: a satellite that stopped for good keeps its past days; a later day shows its last one */
  var GLAYERS = [["VIIRS_NOAA20_CorrectedReflectance_TrueColor", "VIIRS NOAA-20"], ["VIIRS_SNPP_CorrectedReflectance_TrueColor", "VIIRS Suomi NPP (to 1 Nov 2026)", "2026-11-01"],
    ["VIIRS_NOAA21_CorrectedReflectance_TrueColor", "VIIRS NOAA-21"], ["MODIS_Terra_CorrectedReflectance_TrueColor", "MODIS Terra (to 30 Nov 2026)", "2026-11-30"], ["MODIS_Aqua_CorrectedReflectance_TrueColor", "MODIS Aqua"]];
  var CLOUDS = [[10, "10% or less"], [20, "20% or less"], [50, "50% or less"], [100, "Any cloud"]];
  var P = { mode: "side", maxc: 100, gl: GLAYERS[0][0], gd: "", gon: false, view: "natural" };
  try { var v0 = JSON.parse(localStorage.getItem(KEY) || "null"); if (v0) { if (v0.mode === "swipe" || v0.mode === "side") P.mode = v0.mode; if ([10, 20, 50, 100].indexOf(v0.maxc) >= 0) P.maxc = v0.maxc;
    if (GLAYERS.some(function (g) { return g[0] === v0.gl; })) P.gl = v0.gl; if (/^\d{4}-\d{2}-\d{2}$/.test(v0.gd || "")) P.gd = v0.gd; P.gon = v0.gon === true;
    /* a saved stopped satellite with no day chosen meant "yesterday": go back to one that still flies */
    if (!P.gd && GLAYERS.some(function (g) { return g[0] === P.gl && g[2]; })) P.gl = GLAYERS[0][0]; if (viewOf(v0.view).id === v0.view) P.view = v0.view; } } catch (e) {}
  function save() { try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (e) {} }

  var map = W.__asapMap, Lf = W.L;
  if (!map || !Lf) return;
  map.createPane("satpane"); map.getPane("satpane").style.zIndex = 260; map.getPane("satpane").style.pointerEvents = "none";
  map.createPane("gibspane"); map.getPane("gibspane").style.zIndex = 255; map.getPane("gibspane").style.pointerEvents = "none";

  /* ---------- geotiff.js, loaded once on first use ---------- */
  var libP = null;
  function lib() {
    if (W.GeoTIFF) return Promise.resolve(W.GeoTIFF);
    if (libP) return libP;
    libP = new Promise(function (res, rej) {
      var s = D.createElement("script"); s.src = LIB; s.async = true;
      s.onload = function () { if (W.GeoTIFF) res(W.GeoTIFF); else { libP = null; rej(new Error("GeoTIFF reader did not load")); } };
      s.onerror = function () { libP = null; rej(new Error("GeoTIFF reader could not be fetched (offline?)")); };
      D.head.appendChild(s);
    });
    return libP;
  }
  var TIFS = {}, TORDER = [];
  function tif(url) {
    if (TIFS[url]) return TIFS[url];
    TORDER.push(url); if (TORDER.length > 24) delete TIFS[TORDER.shift()];
    var p = TIFS[url] = lib().then(function (G) { return G.fromUrl(url, { allowFullFile: false }); }).then(function (t) {
      return t.getImage(0).then(function (im) {
        var gk = im.getGeoKeys ? im.getGeoKeys() : im.geoKeys, u = utmOf(gk && gk.ProjectedCSTypeGeoKey);
        if (!u) throw new Error("not a UTM picture (" + (gk && gk.ProjectedCSTypeGeoKey) + ")");
        return { t: t, bb: im.getBoundingBox(), u: u, res: im.getResolution()[0] };
      });
    });
    p.catch(function () { if (TIFS[url] === p) delete TIFS[url]; });
    return p;
  }
  /* one pass drawn onto a Wd x Ht canvas covering bb ([w,s,e,n], web-map projection). Resolves { canvas, filled (0..1), clip (0..1,
     the share of drawn pixels clipped white in the 8-bit picture), bands (true when drawn from the 16-bit bands) }.
     opts.bands: draw from the red, green and blue bands with one fixed stretch (bright ground, see stretch())
     opts.view: a band view id (VIEWS); anything but "natural" draws that view from its 16-bit bands (bands: true in the result) */
  function render(pass, bb, Wd, Ht, signal, opts) {
    if (pass.ls) return lsRender(pass, bb, Wd, Ht, signal, opts);
    var cv = D.createElement("canvas"); cv.width = Wd; cv.height = Ht;
    var g = cv.getContext("2d"), img = g.createImageData(Wd, Ht), px = img.data, grid = gridLL(bb, Wd, Ht, 16), filled = 0, clip = 0, errs = [];
    var own = !!(opts && opts.own), vw = own ? wide(viewOf(opts.view)) : viewOf(opts && opts.view), band = !!vw.bands || !!vw.idx;
    var bright = !band && !!(opts && opts.bands);
    var items = pass.items.slice(0, MAX_TILES);
    return items.reduce(function (chain, it) {
      return chain.then(function () {
        if (signal && signal.aborted) throw new Error("aborted");
        /* every pixel already drawn from a clearer tile of the pass: the rest are not fetched */
        if (filled >= Wd * Ht) return;
        if (bright && !it.bands) { errs.push(it.id + ": no 16-bit bands listed"); return; }
        var vu = band ? viewUrls(vw, it) : null;
        if (band && !vu) { errs.push(it.id + ": the " + viewBands(vw).join(", ") + " bands are not all listed"); return; }
        return Promise.all((band ? vu : bright ? it.bands : [it.href]).map(tif)).then(function (os) {
          /* the coarsest band sets the grid (a 20 m band read on a 10 m grid would slide by half a pixel) */
          var o = os.reduce(function (m, x) { return x.res > m.res ? x : m; }, os[0]);
          /* the tile's grid at each node, and the part of the tile the canvas covers */
          var E = new Float64Array(grid.ll.length), N = new Float64Array(grid.ll.length), ub = [Infinity, Infinity, -Infinity, -Infinity];
          grid.ll.forEach(function (q, k) { var m = utm(q[0], q[1], o.u.zone, o.u.south); E[k] = m[0]; N[k] = m[1]; if (m[0] < ub[0]) ub[0] = m[0]; if (m[1] < ub[1]) ub[1] = m[1]; if (m[0] > ub[2]) ub[2] = m[0]; if (m[1] > ub[3]) ub[3] = m[1]; });
          var r = [Math.max(ub[0], o.bb[0]), Math.max(ub[1], o.bb[1]), Math.min(ub[2], o.bb[2]), Math.min(ub[3], o.bb[3])];
          /* on the tile's own pixel edges: geotiff.js widens a bbox to whole pixels before it resamples, which would slide the
             picture by up to a pixel (10 m) */
          r = snap(r, o.bb, o.res);
          if (r[2] - r[0] < o.res || r[3] - r[1] < o.res) return;
          /* ground size of one canvas pixel: read no finer than that (and never finer than 10 m) */
          var gm = Math.max(o.res, (ub[2] - ub[0]) / Wd, (ub[3] - ub[1]) / Ht);
          var rw = Math.max(1, Math.min(2400, Math.round((r[2] - r[0]) / gm))), rh = Math.max(1, Math.min(2400, Math.round((r[3] - r[1]) / gm)));
          return Promise.all(os.map(function (b) { return b.t.readRasters({ bbox: r, width: rw, height: rh, interleave: true, signal: signal }); })).then(function (rs) {
            var ras = rs[0];
            if (bright) { ras = new Uint8Array(rw * rh * 3); for (var q = 0, off = it.off || 0; q < rw * rh; q++) { ras[q * 3] = stretch(rs[0][q], off); ras[q * 3 + 1] = stretch(rs[1][q], off); ras[q * 3 + 2] = stretch(rs[2][q], off); } }
            if (band) { ras = new Uint8Array(rw * rh * 3); var nb = rs.length, vv = new Array(nb);
              for (var q2 = 0; q2 < rw * rh; q2++) { for (var bi = 0; bi < nb; bi++) vv[bi] = rs[bi][q2]; var c3 = viewPixel(vw, vv, it.off || 0); if (c3) { ras[q2 * 3] = c3[0]; ras[q2 * 3 + 1] = c3[1]; ras[q2 * 3 + 2] = c3[2]; } } }
            var sx = rw / (r[2] - r[0]), sy = rh / (r[3] - r[1]), st = grid.step, nx = grid.nx;
            for (var y = 0; y < Ht; y++) {
              var gj = Math.min(grid.ny - 2, Math.floor(y / st)), fy = (y - gj * st) / Math.max(1e-9, Math.min(st, Ht - gj * st));
              for (var x = 0; x < Wd; x++) {
                var o4 = (y * Wd + x) * 4; if (px[o4 + 3]) continue;
                var gi = Math.min(nx - 2, Math.floor(x / st)), fx = (x - gi * st) / Math.max(1e-9, Math.min(st, Wd - gi * st));
                var k = gj * nx + gi, w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
                var e = E[k] * w00 + E[k + 1] * w10 + E[k + nx] * w01 + E[k + nx + 1] * w11, n = N[k] * w00 + N[k + 1] * w10 + N[k + nx] * w01 + N[k + nx + 1] * w11;
                var c = Math.floor((e - r[0]) * sx), rr = Math.floor((r[3] - n) * sy);
                if (c < 0 || rr < 0 || c >= rw || rr >= rh) continue;
                var s = (rr * rw + c) * 3, R = ras[s], G2 = ras[s + 1], B = ras[s + 2];
                if (!R && !G2 && !B) continue;
                px[o4] = R; px[o4 + 1] = G2; px[o4 + 2] = B; px[o4 + 3] = 255; filled++;
                if (!bright && !band && (R === 255 || G2 === 255 || B === 255)) clip++;
              }
            }
          });
        }).catch(function (e) { if (signal && signal.aborted) throw e; errs.push(it.id + ": " + (e && e.message || e)); });
      });
    }, Promise.resolve()).then(function () {
      if (own && band) ownScale(px);
      g.putImageData(img, 0, 0);
      if (!filled && errs.length) throw new Error(errs.join("; "));
      return { canvas: cv, filled: filled / (Wd * Ht), clip: filled ? clip / filled : 0, bands: bright || band, view: vw.id, errs: errs };
    });
  }

  /* ---------- state ---------- */
  var S = { area: null, src: "", rep: null, bright: false, passes: [], from: 0, busy: "", err: "", before: null, after: null, more: true, run: 0, ac: null, pics: {}, picErr: {}, year: 0, orun: 0, obusy: false, omsg: "" };
  function areaPoly() { var a = W.TSAP && W.TSAP.areaApi && W.TSAP.areaApi.area(); return a && a.length >= 3 ? a : null; }
  function viewBox() { var b = map.getBounds(); return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]; }
  function chooseArea() {
    var a = areaPoly();
    if (a) { S.area = bboxOf(a); S.src = "Drawn area"; } else { S.area = viewBox(); S.src = "Map view"; }
  }
  function tooBig(bb) { return bb[2] - bb[0] > MAX_DEG || bb[3] - bb[1] > MAX_DEG; }
  function find(key) { return S.passes.filter(function (p) { return p.key === key; })[0] || null; }
  function load(older, toMs) {
    var bb = S.area; if (!bb || tooBig(bb)) return;
    var run = ++S.run, to = older ? S.from : (toMs || Date.now()), from = to - 90 * DAY;
    S.busy = "Looking for Sentinel-2 passes…"; S.err = ""; draw();
    var feats = [], pages = 0;
    function page(url) {
      return fetch(url).then(function (r) { if (!r.ok) throw new Error("Earth Search answered " + r.status); return r.json(); }).then(function (j) {
        if (run !== S.run) return;
        feats = feats.concat(j.features || []);
        var nx = (j.links || []).filter(function (l) { return l && l.rel === "next" && (!l.method || l.method === "GET"); })[0];
        if (nx && safeUrl(nx.href).indexOf(STAC + "/") === 0 && ++pages < 5) return page(nx.href);
      });
    }
    page(searchUrl(bb, from, to, 100)).then(function () {
      if (run !== S.run) return;
      var got = groupPasses(feats), have = {};
      S.passes.forEach(function (p) { have[p.key] = 1; });
      S.passes = S.passes.concat(got.filter(function (p) { return !have[p.key]; })).sort(function (a, b) { return b.t - a.t; });
      S.from = from; S.busy = ""; S.more = true;
      if (!S.after || !S.before) { var d = S.rep ? pickAround(S.passes, S.rep.when, P.maxc < 100 ? P.maxc : 20) : pickDefault(S.passes, P.maxc < 100 ? P.maxc : 20, 30); if (!S.after) S.after = d.after && d.after.key; if (!S.before) S.before = d.before && d.before.key; }
      draw(); paint();
    }).catch(function (e) { if (run !== S.run) return; S.busy = ""; S.err = "Could not list passes: " + (e && e.message || e) + ". Check the connection and try again."; draw(); });
  }

  /* ---------- older pictures ---------- */
  /* the USGS list answers only its own site's pages, so it is read through OSAP's relay (/px, signed-in pages); the pictures are not */
  function lsGet(u) {
    var q = W.OSAP_PROTECT && W.OSAP_PROTECT.on() ? u : location.origin + "/px?u=" + encodeURIComponent(u);
    return fetch(q).then(function (r) { if (!r.ok) throw new Error(r.status === 401 ? "sign in to OSAP first" : "the USGS list answered " + r.status); return r.json(); }).then(function (j) { return (j && j.features) || []; });
  }
  function s2Get(bb, from, to) { return fetch(searchUrl(bb, from, to, 250)).then(function (r) { if (!r.ok) throw new Error("Earth Search answered " + r.status); return r.json(); }).then(function (j) { return groupPasses(j.features); }); }
  function addPasses(L) { var have = {}; S.passes.forEach(function (p) { have[p.key] = 1; }); S.passes = S.passes.concat(L.filter(function (p) { return !have[p.key]; })).sort(function (a, b) { return b.t - a.t; }); }
  function mcOld() { return P.maxc < 100 ? P.maxc : 20; }
  function old(fn) {
    var run = ++S.orun; S.obusy = true; S.omsg = ""; draw();
    return fn(function () { return run !== S.orun || !isOpen(); }).catch(function (e) { if (run === S.orun) S.omsg = "Could not look further back: " + (e && e.message || e) + "."; })
      .then(function () { if (run !== S.orun) return; S.obusy = false; draw(); paint(); });
  }
  function setBefore(p) { S.before = p.key; S.picErr = {}; if (!find(S.after)) S.after = (S.passes.filter(function (x) { return x.t > p.t; })[0] || {}).key || null; }
  function afterMs() { var a = find(S.after); return a ? a.t : Date.now(); }
  /* one year of pictures: Sentinel-2 from 2015, Landsat 30 m from 1982, the 60 m scanners before the mid 1990s */
  function loadYear(y) {
    var bb = S.area; if (!bb || tooBig(bb) || !(y >= 1972)) return Promise.resolve();
    S.year = y;
    return old(function (gone) {
      var a = Date.UTC(y, 0, 1), b = Math.min(Date.now(), Date.UTC(y + 1, 0, 1) - 1000), bad = [];
      var miss = function (e) { bad.push(e && e.message || String(e)); return []; }, jobs = [];
      if (y >= S2Y0) jobs.push(s2Get(bb, a, b).catch(miss));
      if (y >= LSR0) jobs.push(lsGet(lsUrl(false, bb, a, b)).then(function (f) { return lsPasses(f, false, bb); }).catch(miss));
      if (y <= LMSS1) jobs.push(lsGet(lsUrl(true, bb, a, b)).then(function (f) { return lsPasses(f, true, bb); }).catch(miss));
      return Promise.all(jobs).then(function (L) {
        if (gone()) return;
        if (bad.length === jobs.length) throw new Error(bad[0]);
        L.forEach(addPasses);
        var p = pickYear(S.passes, y, afterMs(), mcOld());
        if (p) { setBefore(p); if (flaws(p, mcOld()) >= 4) S.omsg = "No clear picture in " + y + ": this is the best there is. Try a year either side."; }
        else S.omsg = "No satellite picture of this spot in " + y + ", so the pictures below are unchanged. Try a year either side.";
        if (bad.length) S.omsg += " One source did not answer (" + bad[0] + "), so there may be more.";
      });
    });
  }
  /* the oldest clear picture of the spot, looking forward from July 1972 a few years at a time */
  function loadOldest() {
    var bb = S.area; if (!bb || tooBig(bb)) return Promise.resolve();
    return old(function (gone) {
      var best = null, steps = [[true, 1972, 1977], [true, 1977, 1982], [true, 1982, 1988], [false, 1982, 1990], [false, 1990, 1996], [false, 1996, 2003], [false, 2003, 2014]], all = [];
      return steps.reduce(function (ch, s) {
        return ch.then(function () {
          if (gone() || (best && flaws(best, mcOld()) === 0)) return;
          return lsGet(lsUrl(s[0], bb, Math.max(LFIRST, Date.UTC(s[1], 0, 1)), Date.UTC(s[2], 0, 1) - 1000)).then(function (f) { all = all.concat(lsPasses(f, s[0], bb)); best = pickOldest(all, mcOld()); });
        });
      }, Promise.resolve()).then(function () {
        if (gone()) return;
        if (!best) { S.omsg = "No picture older than Sentinel-2 was found for this spot."; return; }
        /* the list keeps that year's passes, not every one looked at */
        var y = new Date(best.t).getUTCFullYear(); addPasses(all.filter(function (p) { return new Date(p.t).getUTCFullYear() === y; })); S.year = y; setBefore(best);
        var first = all.slice().sort(function (a, b) { return a.t - b.t; })[0];
        S.omsg = first.key === best.key ? "This is the oldest Landsat picture that covers this box." : "The oldest clear picture. The first of all, " + first.date + ", is " + (first.cloud == null || first.cloud > mcOld() ? "cloudy" : first.ls.rough ? "only roughly in place" : "partly outside the box") + ".";
      });
    });
  }
  function yearsHtml() {
    var now = new Date().getUTCFullYear(), o = '<option value="">Recent</option>';
    for (var y = now; y >= 1972; y--) o += '<option value="' + y + '"' + (S.year === y ? " selected" : "") + ">" + y + "</option>";
    return '<div class="row old"><b>How far back</b> <label class="mut">Before picture from <select data-sat="year"' + (S.obusy ? " disabled" : "") + ">" + o + '</select></label> <button type="button" data-sat="oldest"' + (S.obusy ? " disabled" : "") + ">Oldest clear picture</button></div>" +
      '<p class="mut" style="font-size:12px;margin:0 0 4px" role="status">' + (S.obusy ? "Looking through the archive…" : S.omsg ? esc(S.omsg) : "Pictures go back to July 1972: about 60 m per pixel in the 1970s, 30 m from the 1980s, 10 m from 2015. Not every place has every year.") + "</p>";
  }
  /* a picture from the 1970s scanners has no blue band: both dates are then drawn in color infrared, so they compare */
  function mssPair() { return [find(S.before), find(S.after)].some(function (p) { return p && p.ls && p.ls.mss; }); }
  function effView() { return mssPair() ? "cir" : P.view; }
  /* one Landsat pass onto a canvas, the same answer as render() */
  function lsRender(pass, bb, Wd, Ht, signal, opts) {
    var own = !!(opts && opts.own), vw = own ? wide(viewOf(opts.view)) : viewOf(opts && opts.view), mss = pass.ls.mss, B = lsBands(vw, mss), T0 = lsTiles(bb, Wd, Ht), errs = [];
    var cv = D.createElement("canvas"); cv.width = Wd; cv.height = Ht; var g = cv.getContext("2d", { willReadFrequently: true });
    function one(it, t, again) {
      return fetch(LTILE + it.id + "/tiles/" + t.z + "/" + t.x + "/" + t.y + "@2x.png?" + B.q, signal ? { signal: signal } : {}).then(function (r) {
        if (r.status === 404) return null;   /* outside the scene */
        if (!r.ok) throw new Error("the USGS picture service answered " + r.status);
        return r.blob().then(function (b) { return createImageBitmap(b); });
      }).catch(function (e) { if (signal && signal.aborted) throw e; if (!again) return one(it, t, true); errs.push(e && e.message || String(e)); return null; });
    }
    /* clearest scene first; the rest only fill what it leaves empty */
    return pass.items.slice(0, 4).reduce(function (ch, it) {
      return ch.then(function () { return Promise.all(T0.map(function (t) { return one(it, t); })); }).then(function (im) {
        g.globalCompositeOperation = "destination-over";
        im.forEach(function (b, k) { if (b) { var t = T0[k], x = Math.round(t.px), y = Math.round(t.py); g.drawImage(b, x, y, Math.round(t.px + t.w) - x, Math.round(t.py + t.h) - y); if (b.close) b.close(); } });
      });
    }, Promise.resolve()).then(function () {
      var img = g.getImageData(0, 0, Wd, Ht), px = img.data, n = 0, i;
      if (mss || (own && vw.bands)) ownScale(px);
      else if (vw.idx) {
        for (i = 0; i < px.length; i += 4) if (px[i + 3]) { var q = viewPixel(vw, [Math.max(1, px[i] / 255 * B.max[0] * 10000), Math.max(1, px[i + 1] / 255 * B.max[1] * 10000)], 0); if (q) { px[i] = q[0]; px[i + 1] = q[1]; px[i + 2] = q[2]; } }
      }
      for (i = 3; i < px.length; i += 4) { if (px[i] < 128) px[i] = 0; else { px[i] = 255; n++; } }
      g.putImageData(img, 0, 0);
      if (!n && errs.length) throw new Error(errs[0]);
      return { canvas: cv, filled: n / (Wd * Ht), clip: 0, bands: true, view: vw.id, errs: errs };
    });
  }

  /* ---------- the window ---------- */
  var el = null;
  var CSS = "#satba select{max-width:100%}#satba{position:fixed;inset:0;z-index:100000;overflow:auto;background:rgba(0,0,0,.45);padding:16px}" +
    "#satba .cbox{max-width:900px;margin:0 auto;background:var(--surface,#fff);color:var(--ink,#111);border-radius:8px;padding:10px 16px 16px;font-size:13px;line-height:1.45;box-shadow:0 6px 24px rgba(0,0,0,.3)}" +
    "#satba .chead{display:flex;align-items:center;gap:8px;position:sticky;top:-16px;background:var(--surface,#fff);padding:6px 0;z-index:1}#satba .chead h2{margin:0;font-size:16px;flex:1}" +
    "#satba button,#satba select,#satba input{font:inherit;font-size:13px;min-height:40px;border:1px solid var(--line,#bbb);background:var(--surface,#fff);color:inherit;border-radius:6px;padding:4px 10px}" +
    "#satba button{cursor:pointer}#satba button[aria-pressed=true]{background:var(--accent-soft,#e3f2f4);border-color:var(--accent,#0b7285);font-weight:600}" +
    "#satba .row{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;margin:6px 0}#satba .mut{color:var(--muted,#555)}#satba .err{color:#b71c1c}" +
    "#satba .seg{display:inline-flex}#satba .seg button{border-radius:0;margin-left:-1px}#satba .seg button:first-child{border-radius:6px 0 0 6px}#satba .seg button:last-child{border-radius:0 6px 6px 0}" +
    "#satba .pics{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;margin:8px 0}" +
    "#satba figure{margin:0;border:1px solid var(--line,#ddd);border-radius:6px;overflow:hidden;background:var(--surface2,#f4f4f4)}" +
    "#satba figure .ph{position:relative;background:#222;display:flex;align-items:center;justify-content:center;color:#ddd;font-size:12px}#satba figure canvas{display:block;width:100%;height:auto}" +
    "#satba figcaption{padding:6px 8px;font-size:12px}#satba figcaption b{font-size:13px}#satba .sid{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11.5px;word-break:break-all}" +
    "#satba table{width:100%;border-collapse:collapse;font-size:12.5px}#satba th,#satba td{text-align:left;padding:3px 4px;border-bottom:1px solid var(--line,#e3e3e3);vertical-align:middle}" +
    "#satba td button{min-height:40px;min-width:64px;font-size:12px;padding:2px 8px}#satba .cl{display:inline-block;min-width:3.4em}#satba .lst{max-height:300px;overflow:auto;border:1px solid var(--line,#e3e3e3);border-radius:6px}" +
    /* the planes list (assets/osap-satplanes.js) keeps to the panel width whatever the fonts: fixed columns, text wraps */
    "#satpl table{table-layout:fixed}#satpl th,#satpl td{overflow-wrap:anywhere}#satpl th:first-child{width:1.8em}#satpl th:last-child{width:4.6em}#satpl td button{min-width:0;width:100%;padding:2px 4px}" +
    "#satba .attr{font-size:11.5px;color:var(--muted,#555);border-top:1px solid var(--line,#ddd);margin-top:10px;padding-top:6px}" +
    "#satba .tag{font-size:10.5px;border:1px solid var(--line,#bbb);border-radius:3px;padding:0 4px;color:var(--muted,#555);font-weight:400}" +
    "@media (max-width:700px){#satba{padding:6px}#satba button,#satba select,#satba input{font-size:16px}}" +
    ".satswipe{position:absolute;top:0;bottom:0;width:0;z-index:650;pointer-events:none}.satswipe i{position:absolute;top:0;bottom:0;left:-2px;width:4px;background:#fff;box-shadow:0 0 3px rgba(0,0,0,.6)}" +
    ".satswipe b{position:absolute;top:50%;left:-22px;width:44px;height:44px;margin-top:-22px;border-radius:50%;background:#fff;border:2px solid #0b7285;box-shadow:0 1px 4px rgba(0,0,0,.4);pointer-events:auto;cursor:ew-resize;touch-action:none;display:flex;align-items:center;justify-content:center;font:700 14px/1 system-ui,sans-serif;color:#0b7285}" +
    ".satswipe span{position:absolute;top:8px;white-space:nowrap;font:600 11.5px/1.2 system-ui,sans-serif;background:rgba(0,0,0,.65);color:#fff;padding:3px 6px;border-radius:4px}.satswipe .l{right:8px}.satswipe .r{left:8px}" +
    ".satswipe .n{top:34px;left:0;transform:translateX(-50%);white-space:normal;width:max-content;max-width:min(320px,58vw);text-align:center;font-weight:500}";
  function ensure() {
    if (el) return el;
    if (!D.getElementById("satba-css")) { var st = D.createElement("style"); st.id = "satba-css"; st.textContent = CSS; D.head.appendChild(st); }
    el = D.createElement("div"); el.id = "satba"; el.hidden = true; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Satellite before/after");
    el.innerHTML = '<div class="cbox"></div>';
    D.body.appendChild(el);
    el.addEventListener("click", onClick); el.addEventListener("change", onChange);
    el.addEventListener("click", function (e) { if (e.target === el) close(); });
    if (W.OSAP_SPLIT) W.OSAP_SPLIT.add(el, ".chead");
    D.addEventListener("osap:split", function () { if (!el.hidden) { setTimeout(function () { follow(); draw(); paint(); }, 0); } });
    return el;
  }
  function isOpen() { return !!(el && !el.hidden); }
  function open(rep, pt) {
    ensure();
    S.rep = rep && isFinite(rep.lat) && isFinite(rep.lon) ? rep : null;
    if (S.rep) { S.area = repBox(S.rep.lat, S.rep.lon); S.src = "Report place"; } else if (pt) { S.area = repBox(pt[0], pt[1]); S.src = "Picked point"; } else chooseArea();
    S.passes = []; S.before = S.after = null; S.pics = {}; S.picErr = {}; S.err = ""; S.from = Date.now(); S.bright = false; S.orun++; S.obusy = false; S.omsg = ""; S.year = 0;
    el.hidden = false; draw(); el.scrollTop = el.firstElementChild.scrollTop = 0; /* a new place starts at the pictures, not where the last one was scrolled to */
    if (tooBig(S.area)) { S.err = (S.src === "Map view" ? "The map view" : "The drawn area") + " is too large for Sentinel-2 pictures here (up to about " + Math.round(MAX_DEG * 100) + " km across). " + (S.src === "Map view" ? "Zoom in or draw a smaller area." : "Draw a smaller area."); draw(); return true; }
    /* a report: passes from 60 days before to 30 days after its day (or now, when sooner) */
    load(false, S.rep && isFinite(S.rep.when) ? Math.min(Date.now(), S.rep.when + 30 * DAY) : 0);
    return true;
  }
  /* a box about 8 km across round a report's point */
  function repBox(lat, lon) { var dy = 0.036, dx = dy / Math.max(0.2, Math.cos(lat * Math.PI / 180)); return [lon - dx, lat - dy, lon + dx, lat + dy]; }
  /* from a report (index.html, report panel "See this place from space"): the place, the report's day and the band view that fits
     its words. Only the point, day and title are passed; nothing about the report is sent anywhere. */
  function openAt(lat, lon, o) {
    lat = +lat; lon = +lon; o = o || {}; if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180) return false;
    var v = viewOf(o.view || suggestView(o.text)).id; P.view = v; save();
    var w = o.when != null ? (typeof o.when === "number" ? o.when : Date.parse(o.when)) : NaN;
    open({ lat: lat, lon: lon, when: isFinite(w) && w <= Date.now() + DAY ? w : NaN, title: String(o.title || "").slice(0, 160), text: String(o.text || "").slice(0, 600), view: v, auto: !o.view });
    if (S.area) map.fitBounds([[S.area[1], S.area[0]], [S.area[3], S.area[2]]], { padding: [20, 20] });
    return true;
  }
  /* from the map's long-press ring (assets/osap-atak.js): a box about 8 km across round the spot, the newest clear pass and the one
     about 30 days before it, in the band view last used. A drawn area stays as it is. */
  function openPoint(lat, lon) {
    lat = +lat; lon = +lon; if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180) return false;
    open(null, [lat, lon]);
    map.fitBounds([[S.area[1], S.area[0]], [S.area[3], S.area[2]]], { padding: [20, 20] });
    return true;
  }
  function setView(id) { var v = viewOf(id); if (v.id !== id) return; P.view = v.id; save(); S.picErr = {}; draw(); paint(); }
  function close() { if (!el) return; S.run++; S.orun++; S.obusy = false; if (S.ac) S.ac.abort(); el.hidden = true; swipeOff(); if (W.OSAP_SATRADAR) W.OSAP_SATRADAR.clear(); }
  function scLine(p, which) {
    if (!p) return "<i>none picked</i>";
    return "<b>" + which + "</b> " + esc(dual(p.t)) + " · " + esc(p.sat) + " · " + esc(cloudTxt(p.cloud)) + " <span class=\"mut\">(whole " + (p.ls ? "scene" : "tile") + ")</span> · about " + resOf(p) + " m per pixel" +
      (p.ls && p.ls.rough ? " · <b>position only rough</b> (can be off by hundreds of meters)" : "") + (p.ls && p.ls.striped ? " · empty stripes (the satellite's scanner failed in 2003)" : "") + (p.ls && p.ls.cover < 0.97 ? " · does not cover the whole box" : "") + "<br>" +
      p.items.slice(0, MAX_TILES).map(function (it) { return '<a class="sid" href="' + esc(it.stac) + '" target="_blank" rel="noopener noreferrer" title="STAC item: ' + esc(it.id) + '">' + esc(it.id) + "</a>"; }).join(" ") +
      (p.items.length > MAX_TILES ? ' <span class="mut">(' + (p.items.length - MAX_TILES) + " more tiles not drawn)</span>" : "");
  }
  function years() {
    var y = {}; [find(S.before), find(S.after)].forEach(function (p) { if (p && !p.ls) y[new Date(p.t).getUTCFullYear()] = 1; });
    var k = Object.keys(y); return k.length ? k.join(", ") : String(new Date().getUTCFullYear());
  }
  function hasLs() { return [find(S.before), find(S.after)].some(function (p) { return p && p.ls; }); }
  function credit() {
    var b = find(S.before), a = find(S.after), s2 = (b && !b.ls) || (a && !a.ls) || (!a && !b);
    return (s2 ? "Contains modified Copernicus Sentinel data " + esc(years()) : "") + (hasLs() ? (s2 ? ". " : "") + "Landsat imagery courtesy of the U.S. Geological Survey" : "");
  }
  function attrHtml() {
    return (hasLs() ? 'Landsat imagery courtesy of the <a href="https://www.usgs.gov/landsat-missions" target="_blank" rel="noopener noreferrer">U.S. Geological Survey</a> (Collection 2, public domain), list and pictures from <a href="https://landsatlook.usgs.gov/" target="_blank" rel="noopener noreferrer">LandsatLook</a>. ' : "") + "Contains modified Copernicus Sentinel data " + esc(years()) + '. Passes from <a href="https://earth-search.aws.element84.com/v1" target="_blank" rel="noopener noreferrer">Element 84 Earth Search</a> (STAC), pictures from the Sentinel-2 L2A ' + (P.view === "natural" ? "true-color" : "band") + ' COGs on <a href="https://registry.opendata.aws/sentinel-2-l2a-cogs/" target="_blank" rel="noopener noreferrer">AWS Open Data</a>, read in this browser.' +
      (P.gon ? ' Daily picture: NASA <a href="https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api" target="_blank" rel="noopener noreferrer">GIBS</a> / LANCE, public domain.' : "");
  }
  /* index views: the color ramp with its two ends named and the values under it */
  function legendHtml(v) {
    if (!v.ramp) return "";
    var lo = v.ramp[0][0], hi = v.ramp[v.ramp.length - 1][0], pc = function (x) { return ((x - lo) / (hi - lo) * 100).toFixed(1) + "%"; };
    var g = v.ramp.map(function (r) { return "rgb(" + r[1].join(",") + ") " + pc(r[0]); }).join(",");
    return '<div class="leg" role="img" aria-label="' + esc(v.name + ": " + v.lo + " at " + lo + " to " + v.hi + " at " + hi) + '" style="margin:2px 0 6px;max-width:420px">' +
      '<div style="height:10px;border-radius:3px;border:1px solid var(--line,#bbb);background:linear-gradient(to right,' + g + ')"></div>' +
      '<div style="display:flex;justify-content:space-between;font-size:11.5px" class="mut"><span>' + esc(v.lo) + " (" + lo + ")</span><span>" + esc(v.hi) + " (" + hi + ")</span></div></div>";
  }
  function draw() {
    if (!el || el.hidden) return;
    var c = el.firstElementChild, bb = S.area, km = bb ? sizeKm(bb) : [0, 0];
    var h = '<div class="chead"><h2 id="satba-h">Satellite before/after <span class="tag" title="Satellite pictures as taken, not interpreted. Not AI.">Sentinel-2 and Landsat</span></h2>' +
      (W.OSAP_SPLIT ? W.OSAP_SPLIT.btn() : "") + '<button type="button" class="x" data-sat="close" aria-label="Close Satellite before/after">Close</button></div>';
    h += '<div class="row"><span class="sz"><b>' + esc(S.src) + "</b> " + (bb ? esc(km[0].toFixed(km[0] < 10 ? 1 : 0) + " × " + km[1].toFixed(km[1] < 10 ? 1 : 0) + " km") : "") + "</span>" +
      '<button type="button" data-sat="area" title="Use the drawn area if there is one, otherwise what the map shows now">' + (areaPoly() ? "Use drawn area" : "Use map view") + "</button>" +
      '<button type="button" data-sat="zoom">Zoom to area</button></div>';
    h += '<div class="row"><span class="mut">Show</span><span class="seg" role="group" aria-label="How to show the two pictures">' +
      '<button type="button" data-sat-mode="side" aria-pressed="' + (P.mode === "side") + '">Side by side</button><button type="button" data-sat-mode="swipe" aria-pressed="' + (P.mode === "swipe") + '">Swipe on map</button></span></div>';
    if (bb && !tooBig(bb)) h += yearsHtml();
    var vw = viewOf(P.view);
    h += '<div class="row"><label class="mut" for="satba-view">Bands</label><select id="satba-view" data-sat="view">' + VIEWS.map(function (v) { return '<option value="' + v.id + '"' + (v.id === vw.id ? " selected" : "") + ">" + esc(v.name) + "</option>"; }).join("") + "</select>" +
      (vw.bands || vw.idx ? '<span class="tag" title="Drawn in this browser from the Sentinel-2 bands ' + esc(viewBands(vw).join(", ")) + ' on one fixed scale, so the two dates compare. Not AI.">' + esc(viewBands(vw).join(" · ")) + "</span>" : "") + "</div>" +
      (mssPair() ? "" : '<p class="mut vgood" style="font-size:12px;margin:0 0 4px">' + esc(vw.good) + (vw.bands || vw.idx ? " Measured light, not labels: check against natural color." : "") + "</p>") + (mssPair() ? '<p class="mut mssn" style="font-size:12px;margin:0 0 4px"><b>Shown in color infrared:</b> satellites of the 1970s carried no blue band, so both dates are drawn with plants in red, towns and bare ground blue-grey, water dark. Each picture is stretched to its own contrast, so compare shapes, not shades.</p>' : legendHtml(vw));
    if (S.rep) h += '<p class="rep" style="font-size:12px;margin:4px 0;padding:6px 8px;border-left:3px solid var(--accent,#0b7285);background:var(--surface2,#f4f4f4)"><b>From a report</b>' + (S.rep.title ? ": " + esc(S.rep.title) : "") +
      "<br>" + (isFinite(S.rep.when) ? "Report day " + esc(isoDay(S.rep.when)) + ": After is the first clear pass from that day, Before the last clear pass ahead of it. " : "No usable report date, so the newest passes are picked. ") +
      (S.rep.auto && S.rep.view !== "natural" ? esc(viewOf(S.rep.view).name) + " picked from the report's words. " : "") +
      "8 km box round the report's point, which may be approximate." +
      (W.OSAP_SATRADAR ? ' <button type="button" data-sat="radar" style="margin-top:4px">Radar and change alerts (see through cloud)</button>' : "") + "</p>";
    if (S.err) h += '<p class="err" role="alert">' + esc(S.err) + "</p>";
    if (S.busy) h += '<p class="mut" role="status">' + esc(S.busy) + "</p>";
    var b = find(S.before), a = find(S.after);
    if (S.bright && vw.id === "natural") h += '<p class="mut" style="font-size:12px">Bright ground: the standard Sentinel-2 true-color picture is clipped white here, so both passes are drawn from the 16-bit red, green and blue bands on one fixed scale (0 to 50% reflectance). Colors compare between the two dates; they are not the usual true-color look.</p>';
    if (P.mode === "side") {
      h += '<div class="pics">' + [["before", "Before", b], ["after", "After", a]].map(function (x) {
        var e = S.picErr[x[0]];
        return '<figure data-pic="' + x[0] + '"><div class="ph" style="aspect-ratio:' + aspect() + '">' + (x[2] ? (e ? '<span class="err" style="padding:8px">' + esc(e) + "</span>" : "<span>Loading picture…</span>") : "<span>Pick a pass below</span>") + "</div>" +
          "<figcaption>" + scLine(x[2], x[1]) + "</figcaption></figure>";
      }).join("") + "</div>";
    } else {
      h += '<p class="mut">Drag the round handle on the map: before on the left, after on the right. The pictures fill the dashed box only; outside it is the base map. ' +
        (S.src === "Map view" ? "The box follows the map as you pan and zoom." : S.src === "Drawn area" ? "The box is the drawn area." : S.src === "Picked point" ? "The box is about 8 km across, round the point you picked." : "The box is about 8 km across, round the report's point.") + " Zoomed in close, the pictures show as squares: each says how many meters one pixel is.</p>" +
        '<p style="font-size:12px">' + scLine(b, "Before") + "</p><p style=\"font-size:12px\">" + scLine(a, "After") + "</p>" + (S.picErr.swipe ? '<p class="err">' + esc(S.picErr.swipe) + "</p>" : "");
    }
    /* planes in the air in the after pass (assets/osap-satplanes.js fills #satpl) */
    if (W.OSAP_SATPLANES) h += '<div class="row" data-osap-locked style="border-top:1px solid var(--line,#ddd);padding-top:8px;margin-top:8px"><b>Planes in the air</b>' +
      (a && a.ls ? '<span class="mut">Needs a Sentinel-2 picture as the After pass.</span>' : a ? '<button type="button" data-sat="planes" title="Look for aircraft in flight in the After pass: Sentinel-2 takes its color bands a split second apart, so a moving plane shows up as a little rainbow">Find planes in the After pass</button>' : '<span class="mut">Pick an After pass first.</span>') +
      '</div><div id="satpl"></div>';
    /* radar and land-change alerts for the same box and report day (assets/osap-satradar.js fills #satrad) */
    if (W.OSAP_SATRADAR && bb && !tooBig(bb)) h += '<div id="satrad"></div>';
    /* the passes */
    var L = S.passes.filter(function (p) { return P.maxc >= 100 || (p.cloud != null && p.cloud <= P.maxc) || p.key === S.before || p.key === S.after; });
    h += '<div class="row"><b>Passes over the area</b><label class="mut">Cloud <select data-sat="maxc" aria-label="Show passes with cloud">' + CLOUDS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === P.maxc ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select></label>" +
      '<span class="mut">' + (S.passes.length + (S.passes.some(function (p) { return p.t < S.from; }) ? " listed" : " since " + esc(S.from ? isoDay(S.from) : ""))) + "</span></div>";
    if (L.length) h += '<div class="lst"><table><thead><tr><th>Pass (Zulu / local)</th><th>Cloud</th><th>Tiles</th><th></th></tr></thead><tbody>' + L.map(function (p) {
      return "<tr><td>" + esc(dual(p.t)) + ' <span class="mut">' + esc(p.sat) + (p.ls ? ", " + p.ls.res + " m" : "") + '</span></td><td><span class="cl">' + esc(p.cloud == null ? "?" : Math.round(p.cloud) + "%") + "</span></td><td>" + p.items.length + "</td>" +
        '<td style="white-space:nowrap"><button type="button" data-pick="before" data-key="' + esc(p.key) + '" aria-pressed="' + (p.key === S.before) + '">Before</button> <button type="button" data-pick="after" data-key="' + esc(p.key) + '" aria-pressed="' + (p.key === S.after) + '">After</button></td></tr>';
    }).join("") + "</tbody></table></div>";
    else if (!S.busy && !S.err) h += '<p class="mut">No passes' + (P.maxc < 100 ? " at this cloud level" : "") + " in this period.</p>";
    if (!S.busy && S.area && !tooBig(S.area)) h += '<div class="row"><button type="button" data-sat="older">Look 90 days further back</button></div>';
    /* NASA daily */
    h += '<div class="row" style="border-top:1px solid var(--line,#ddd);padding-top:8px;margin-top:10px"><label><input type="checkbox" data-satg="on"' + (P.gon ? " checked" : "") + ' style="min-height:0"> <b>NASA daily true color</b> on the map</label>' +
      '<input type="date" data-satg="date" aria-label="Day of the NASA picture" value="' + esc(gDate()) + '" max="' + isoDay(Date.now()) + '" min="2012-01-19">' +
      '<select data-satg="layer" aria-label="NASA sensor">' + GLAYERS.map(function (g) { return '<option value="' + g[0] + '"' + (g[0] === P.gl ? " selected" : "") + ">" + esc(g[1]) + "</option>"; }).join("") + "</select>" +
      (a ? '<button type="button" data-sat="gafter">Day of the after pass</button>' : "") + "</div>" +
      '<p class="mut" style="font-size:12px;margin:2px 0">About 250 m, one picture per day stitched from that day\'s passes (good for big smoke, floods, burn scars and cloud; not for buildings).</p>';
    h += '<div class="attr">' + attrHtml() + "</div>";
    c.innerHTML = h;
    if (W.OSAP_SATPLANES) W.OSAP_SATPLANES.into(c.querySelector("#satpl"));
    if (W.OSAP_SATRADAR) W.OSAP_SATRADAR.into(c.querySelector("#satrad"), { area: bb && !tooBig(bb) ? bb : null, rep: S.rep });
  }
  function aspect() {
    var bb = S.area; if (!bb) return "1/1";
    var w = (bb[2] - bb[0]) * Math.PI / 180, hh = mercY(bb[3]) - mercY(bb[1]); if (!(w > 0 && hh > 0)) return "1/1";
    var r = Math.max(0.4, Math.min(2.5, w / hh)); return r.toFixed(3) + "/1";
  }
  /* the pictures: side by side in the window, or the swipe on the map */
  var paintT = null;
  function paint() {
    clearTimeout(paintT); paintT = setTimeout(paintNow, 30);
  }
  /* the 8-bit pictures came back mostly clipped white (bright desert, snow, salt flats): draw both passes again from the bands */
  function canBand(p) { return !!(p && p.items.length && p.items.every(function (it) { return it.bands; })); }
  function brighten(rs) {
    if (S.bright || !rs.some(function (r) { return r && !r.bands && r.clip > CLIP; })) return false;
    if (!canBand(find(S.before)) && !canBand(find(S.after))) return false;
    S.bright = true; draw(); paint(); return true;
  }
  function paintNow() {
    if (!isOpen() || !S.area || tooBig(S.area)) { swipeOff(); return; }
    if (S.ac) S.ac.abort();
    var ac = S.ac = typeof AbortController === "function" ? new AbortController() : null, sig = ac ? ac.signal : null;
    var b = find(S.before), a = find(S.after);
    if (P.mode === "side") {
      swipeOff();
      [["before", b], ["after", a]].forEach(function (x) {
        var fig = el.querySelector('[data-pic="' + x[0] + '"] .ph'); if (!fig || !x[1]) return;
        var pw = Math.max(200, Math.min(900, Math.round((fig.clientWidth || 400) * Math.min(2, W.devicePixelRatio || 1))));
        var ar = aspect().split("/")[0], ph = Math.max(80, Math.min(1400, Math.round(pw / ar)));
        render(x[1], S.area, pw, ph, sig, { bands: S.bright, view: effView(), own: mssPair() }).then(function (r) {
          if (sig && sig.aborted) return;
          if (brighten([r])) return;
          var f2 = el.querySelector('[data-pic="' + x[0] + '"] .ph'); if (!f2) return;
          f2.innerHTML = ""; r.canvas.setAttribute("role", "img"); r.canvas.setAttribute("aria-label", (x[1].ls ? x[1].sat : "Sentinel-2") + " " + viewOf(r.view).name.toLowerCase() + ", " + x[0] + ", " + isoDay(x[1].t));
          f2.appendChild(r.canvas);
          if (r.filled < 0.02) { var s = D.createElement("span"); s.className = "err"; s.style.cssText = "position:absolute;padding:8px"; s.textContent = "This pass does not cover the area (outside the swath)."; f2.appendChild(s); }
        }).catch(function (e) {
          if (sig && sig.aborted) return;
          S.picErr[x[0]] = "Could not draw the picture: " + (e && e.message || e); var f2 = el.querySelector('[data-pic="' + x[0] + '"] .ph'); if (f2) { f2.innerHTML = ""; var s = D.createElement("span"); s.className = "err"; s.style.padding = "8px"; s.textContent = S.picErr[x[0]]; f2.appendChild(s); }
        });
      });
    } else swipeDraw(b, a, sig);
  }

  /* ---------- swipe on the map ---------- */
  var SW = { lb: null, la: null, bar: null, box: null, x: 0.5, urls: [] };
  function swipeOff() {
    if (SW.lb) map.removeLayer(SW.lb); if (SW.la) map.removeLayer(SW.la); SW.lb = SW.la = null;
    if (SW.box) { map.removeLayer(SW.box); SW.box = null; }
    SW.urls.forEach(function (u) { try { URL.revokeObjectURL(u); } catch (e) {} }); SW.urls = [];
    if (SW.bar) { SW.bar.remove(); SW.bar = null; }
  }
  function blobUrl(cv) {
    return new Promise(function (res) {
      if (cv.toBlob) cv.toBlob(function (b) { res(b ? URL.createObjectURL(b) : cv.toDataURL()); }, "image/png");
      else res(cv.toDataURL());
    });
  }
  function swipeDraw(b, a, sig) {
    if (!b && !a) { swipeOff(); return; }
    /* the area cut to what the map shows (with a margin), at screen resolution */
    var v = map.getBounds().pad(0.1), bb = [Math.max(S.area[0], v.getWest()), Math.max(S.area[1], v.getSouth()), Math.min(S.area[2], v.getEast()), Math.min(S.area[3], v.getNorth())];
    if (bb[2] <= bb[0] || bb[3] <= bb[1]) { swipeOff(); return; }
    var z = map.getZoom(), p0 = map.project([bb[3], bb[0]], z), p1 = map.project([bb[1], bb[2]], z), dpr = Math.min(2, W.devicePixelRatio || 1);
    var Wd = Math.max(16, Math.min(2048, Math.round((p1.x - p0.x) * dpr))), Ht = Math.max(16, Math.min(2048, Math.round((p1.y - p0.y) * dpr)));
    var bounds = Lf.latLngBounds([bb[1], bb[0]], [bb[3], bb[2]]), att = credit();
    S.picErr.swipe = "";
    var o = { bands: S.bright, view: effView(), own: mssPair() };
    Promise.all([b ? render(b, bb, Wd, Ht, sig, o) : null, a ? render(a, bb, Wd, Ht, sig, o) : null]).then(function (r) {
      if (sig && sig.aborted) return;
      if (brighten(r)) return;
      return Promise.all([r[0] ? blobUrl(r[0].canvas) : null, r[1] ? blobUrl(r[1].canvas) : null]).then(function (u) {
        if (sig && sig.aborted) return;
        var old = SW.urls; SW.urls = [u[0], u[1]].filter(function (x) { return x && /^blob:/.test(x); });
        if (SW.lb) map.removeLayer(SW.lb); if (SW.la) map.removeLayer(SW.la);
        SW.lb = u[0] ? Lf.imageOverlay(u[0], bounds, { boxskip: true, pane: "satpane", className: "satimg satb", attribution: att }).addTo(map) : null;
        SW.la = u[1] ? Lf.imageOverlay(u[1], bounds, { boxskip: true, pane: "satpane", className: "satimg sata", attribution: att }).addTo(map) : null;
        old.forEach(function (x) { try { URL.revokeObjectURL(x); } catch (e) {} });
        /* the dashed box: where the Sentinel-2 pictures are (outside it both sides are the same base map) */
        var ab = Lf.latLngBounds([S.area[1], S.area[0]], [S.area[3], S.area[2]]);
        if (SW.box) SW.box.setBounds(ab); else SW.box = Lf.rectangle(ab, { boxskip: true, interactive: false, fill: false, color: "#fff", weight: 2, opacity: 0.9, dashArray: "6 5", className: "satbox" }).addTo(map);
        bar(); center(); clip();
      });
    }).catch(function (e) { if (sig && sig.aborted) return; S.picErr.swipe = "Could not draw the pictures: " + (e && e.message || e); draw(); });
  }
  function bar() {
    if (SW.bar) { label(); return; }
    var c = map.getContainer(), d = D.createElement("div"); d.className = "satswipe noprint";
    d.innerHTML = '<i></i><span class="l"></span><span class="r"></span><span class="n" hidden></span><b role="slider" tabindex="0" aria-label="Swipe between before and after" aria-valuemin="0" aria-valuemax="100">⇔</b>';
    c.appendChild(d); SW.bar = d; label();
    var k = d.querySelector("b"), drag = false;
    function at(ev) { var r = c.getBoundingClientRect(), x = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left; SW.x = Math.max(0, Math.min(1, x / r.width)); clip(); }
    k.addEventListener("pointerdown", function (e) { drag = true; try { k.setPointerCapture(e.pointerId); } catch (x) {} e.preventDefault(); e.stopPropagation(); if (map.dragging) map.dragging.disable(); });
    k.addEventListener("pointermove", function (e) { if (drag) at(e); });
    var up = function () { if (!drag) return; drag = false; if (map.dragging) map.dragging.enable(); };
    k.addEventListener("pointerup", up); k.addEventListener("pointercancel", up);
    k.addEventListener("keydown", function (e) { var dx = e.key === "ArrowLeft" ? -0.05 : e.key === "ArrowRight" ? 0.05 : 0; if (!dx) return; e.preventDefault(); SW.x = Math.max(0, Math.min(1, SW.x + dx)); clip(); });
    ["mousedown", "touchstart", "dblclick", "click", "wheel"].forEach(function (t) { k.addEventListener(t, function (e) { e.stopPropagation(); }, { passive: true }); });
  }
  function label() {
    if (!SW.bar) return; var b = find(S.before), a = find(S.after);
    SW.bar.querySelector(".l").textContent = b ? "Before " + isoDay(b.t) : "";
    SW.bar.querySelector(".r").textContent = a ? "After " + isoDay(a.t) : "";
    note();
  }
  /* under the dates: what the squares are, and that the pictures stop at the dashed box */
  function note() {
    if (!SW.bar || !S.area) return;
    var n = SW.bar.querySelector(".n"), z = map.getZoom(), lat = (S.area[1] + S.area[3]) / 2;
    var px10 = 10 / (156543.03392 * Math.cos(lat * Math.PI / 180) / Math.pow(2, z)), v = map.getBounds();
    var part = S.area[0] > v.getWest() || S.area[1] > v.getSouth() || S.area[2] < v.getEast() || S.area[3] < v.getNorth();
    var t = [];
    if (part) t.push((hasLs() ? "Satellite pictures" : "Sentinel-2") + " inside the dashed box only");
    var vw = viewOf(effView()), m20 = viewBands(vw).some(function (k) { return /^B(8A|11|12)$/.test(k); });
    if (vw.id !== "natural") t.push(vw.name);
    if (hasLs()) { var nb = find(S.before), na = find(S.after); t.push("one pixel: " + (nb ? "before about " + resOf(nb) + " m" : "") + (nb && na ? ", " : "") + (na ? "after about " + resOf(na) + " m" : "")); }
    else if (px10 * (m20 ? 2 : 1) >= 6) t.push("each square is one " + (m20 ? 20 : 10) + " m Sentinel-2 pixel");
    if (S.bright && vw.id === "natural") t.push("bright-ground scale");
    n.textContent = t.length ? t.join(" · ").replace(/^./, function (x) { return x.toUpperCase(); }) : "";
    n.hidden = !t.length;
  }
  /* keep the handle over the pictures: a cut outside the box would hide one date completely (on a phone, clear of the tool bar) */
  function center() {
    if (!SW.bar || !S.area) return;
    var cw = map.getContainer().clientWidth, x0 = Math.max(0, map.latLngToContainerPoint([S.area[3], S.area[0]]).x), x1 = Math.min(cw - (cw < 700 ? 80 : 0), map.latLngToContainerPoint([S.area[1], S.area[2]]).x), x = SW.x * cw;
    if (x1 - x0 > 40 && (x < x0 + 16 || x > x1 - 16)) SW.x = ((x0 + x1) / 2) / cw;
  }
  /* the after picture shows right of the handle only; the before picture is under it */
  function clip() {
    if (!SW.bar) return;
    var c = map.getContainer(), cw = c.clientWidth, x = Math.round(SW.x * cw);
    SW.bar.style.left = x + "px"; SW.bar.querySelector("b").setAttribute("aria-valuenow", Math.round(SW.x * 100));
    /* the note sits mid-map (clear of the phone tool bar), not on the handle */
    SW.bar.querySelector(".n").style.left = Math.round((cw - (cw < 700 ? 80 : 0)) / 2 - x) + "px";
    var im = SW.la && SW.la.getElement();
    if (im) { var r = im.getBoundingClientRect(), cr = c.getBoundingClientRect(), cut = Math.max(0, x - (r.left - cr.left)), sc = r.width / (im.offsetWidth || r.width || 1);
      im.style.clipPath = "inset(0 0 0 " + Math.max(0, cut / (sc || 1)) + "px)"; }
  }
  var mvT = null;
  map.on("move zoom", function () { if (SW.bar) clip(); });
  /* the map view as the area follows the map in the swipe (the passes stay; the pictures are redrawn for the new view) */
  function follow() {
    if (S.src !== "Map view" || P.mode !== "swipe") return;
    var v = viewBox(); if (tooBig(v)) return;
    S.area = v; var km = sizeKm(v), sz = el && el.querySelector(".sz");
    if (sz) sz.innerHTML = "<b>Map view</b> " + esc(km[0].toFixed(km[0] < 10 ? 1 : 0) + " × " + km[1].toFixed(km[1] < 10 ? 1 : 0) + " km");
  }
  map.on("moveend", function () { if (!isOpen() || P.mode !== "swipe") return; clearTimeout(mvT); mvT = setTimeout(function () { follow(); paintNow(); }, 450); });
  map.on("zoomend", function () { if (SW.bar) setTimeout(function () { clip(); note(); }, 0); });
  W.addEventListener("resize", function () { if (SW.bar) clip(); });

  /* ---------- NASA GIBS daily true colour ---------- */
  var gl = null;
  function gEnd() { return (GLAYERS.filter(function (g) { return g[0] === P.gl; })[0] || [])[2] || ""; }
  function gDate() { var d = P.gd || isoDay(Date.now() - DAY), e = gEnd(); return e && d > e ? e : d; }
  function gibsUrl() { return GIBS + P.gl + "/default/" + gDate() + "/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg"; }
  function gibsDraw() {
    if (gl) { map.removeLayer(gl); gl = null; }
    if (P.gon) gl = Lf.tileLayer(gibsUrl(), { pane: "gibspane", maxNativeZoom: 9, maxZoom: 20, className: "osap-gibs", crossOrigin: "anonymous",
      attribution: 'Daily true color ' + esc(gDate()) + ': NASA <a href="https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api" target="_blank" rel="noopener noreferrer">GIBS</a> (' + esc((GLAYERS.filter(function (g) { return g[0] === P.gl; })[0] || [, ""])[1]) + ")" }).addTo(map);
    gsync(); if (isOpen()) { var a = el.querySelector(".attr"); if (a) a.innerHTML = attrHtml(); }
  }
  function gibs(on) { P.gon = !!on; save(); gibsDraw(); }
  function setGibsDate(d) { if (!/^\d{4}-\d{2}-\d{2}$/.test(d || "")) return; P.gd = d; save(); gibsDraw(); }
  function setGibsLayer(id) { if (!GLAYERS.some(function (g) { return g[0] === id; })) return; P.gl = id; save(); gibsDraw(); }
  function gsync() {
    D.querySelectorAll("[data-satg=on]").forEach(function (i) { if (i.checked !== P.gon) i.checked = P.gon; });
    D.querySelectorAll("[data-satg=date]").forEach(function (i) { if (i.value !== gDate()) i.value = gDate(); });
    D.querySelectorAll("[data-satg=layer]").forEach(function (i) { if (i.value !== P.gl) i.value = P.gl; });
  }

  /* ---------- events ---------- */
  function onClick(e) {
    var t = e.target.closest && e.target.closest("[data-sat],[data-sat-mode],[data-pick]"); if (!t || !el.contains(t)) return;
    var k = t.getAttribute("data-sat");
    if (k === "close") return close();
    if (k === "area") { open(); return; }
    if (k === "zoom") { if (S.area) map.fitBounds([[S.area[1], S.area[0]], [S.area[3], S.area[2]]], { padding: [20, 20] }); return; }
    if (k === "older") { load(true); return; }
    if (k === "oldest") { loadOldest(); return; }
    if (k === "radar") { var rd = el.querySelector("#satrad"); if (rd) { rd.scrollIntoView({ block: "start", behavior: "smooth" }); var f = rd.querySelector("select"); if (f) f.focus({ preventScroll: true }); } return; }
    if (k === "planes") { var pa = find(S.after); if (pa && !pa.ls && W.OSAP_SATPLANES) W.OSAP_SATPLANES.run(pa, S.area, S.src); return; }
    if (k === "gafter") { var a = find(S.after); if (a) { P.gon = true; setGibsDate(isoDay(a.t)); } return; }
    var m = t.getAttribute("data-sat-mode"); if (m) { mode(m); return; }
    var pk = t.getAttribute("data-pick"); if (pk) pick(pk, t.getAttribute("data-key"));
  }
  function onChange(e) {
    var t = e.target, k = t.getAttribute("data-sat");
    if (k === "maxc") { P.maxc = +t.value || 100; save(); draw(); paint(); return; }
    if (k === "year") {
      if (+t.value) { loadYear(+t.value); return; }
      S.orun++; S.year = 0; S.omsg = ""; S.picErr = {}; var d = pickDefault(S.passes.filter(function (p) { return !p.ls && p.t >= S.from; }), mcOld(), 30); if (d.after) { S.after = d.after.key; S.before = d.before && d.before.key; } draw(); paint(); return;
    }
    if (k === "view") { setView(t.value); return; }
    gChange(e);
  }
  function gChange(e) {
    var t = e.target, g = t.getAttribute && t.getAttribute("data-satg"); if (!g) return;
    if (g === "on") gibs(t.checked); else if (g === "date") setGibsDate(t.value); else if (g === "layer") setGibsLayer(t.value);
  }
  function pick(which, key) {
    if ((which !== "before" && which !== "after") || !find(key)) return;
    S[which] = key; S.picErr = {};
    var b = find(S.before), a = find(S.after);
    if (b && a && b.t > a.t) { var x = S.before; S.before = S.after; S.after = x; }
    draw(); paint();
  }
  function mode(m) { if (m !== "side" && m !== "swipe") return; P.mode = m; save(); follow(); draw(); paint(); }

  /* ---------- Map overlays > Satellite imagery ---------- */
  function build() {
    var ex = D.getElementById("ml-extra"); if (!ex) return false;
    if (D.getElementById("ml-sat")) return true;
    var d = D.createElement("div"); d.id = "ml-sat";
    d.innerHTML = '<div class="mlh">Satellite imagery</div>' +
      '<div class="mlrow" style="cursor:default"><span><b>Satellite before/after</b><i>Two satellite pictures (Sentinel-2, 10 m; older ones from Landsat, back to 1972) of the drawn area (or the map view) side by side or with a swipe on the map, in natural color or band views: color infrared, short-wave infrared (fire, burn scars, through smoke), urban false color, vegetation, water and burn indices. Pick the dates from the passes with their cloud %. Copernicus Sentinel data via Element 84 Earth Search.</i>' +
      '<button type="button" data-sat-open="1" style="margin-top:4px;min-height:40px;font:inherit;font-size:13px;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:inherit;padding:4px 10px;cursor:pointer">Open Satellite before/after</button></span></div>' +
      '<label class="mlrow"><input type="checkbox" data-satg="on"' + (P.gon ? " checked" : "") + '><span><b>NASA daily true color</b><i>Whole-world picture for one day from VIIRS or MODIS, about 250 m (NASA GIBS, public domain). Good for big smoke, floods, burn scars and cloud.</i></span></label>' +
      '<label class="mlop">Day <input type="date" data-satg="date" value="' + esc(gDate()) + '" max="' + isoDay(Date.now()) + '" min="2012-01-19" aria-label="Day of the NASA picture"></label>' +
      '<label class="mlop">Sensor <select data-satg="layer" aria-label="NASA sensor">' + GLAYERS.map(function (g) { return '<option value="' + g[0] + '"' + (g[0] === P.gl ? " selected" : "") + ">" + esc(g[1]) + "</option>"; }).join("") + "</select></label>";
    ex.parentNode.insertBefore(d, ex);
    d.addEventListener("change", gChange);
    d.querySelector("[data-sat-open]").addEventListener("click", function () { open(); });
    return true;
  }
  if (!build()) { var tries = 0, bt = setInterval(function () { if (build() || ++tries > 40) clearInterval(bt); }, 250); }
  if (P.gon) gibsDraw();
  D.addEventListener("keydown", function (e) { if (e.key === "Escape" && isOpen() && !(W.OSAP_SPLIT && W.OSAP_SPLIT.on())) close(); });

  /* in the Area menu (assets/osap-atak.js asks for a shape first when none is drawn) */
  (W.OSAP_AREA_TOOLS = W.OSAP_AREA_TOOLS || []).push({ id: "satba", label: "Satellite before/after", run: function () { open(); } });
  W.OSAP_SAT = { open: function () { return open(); }, openAt: openAt, openPoint: openPoint, view: setView, suggest: suggestView, close: close, isOpen: isOpen, render: render, gibs: gibs, setGibsDate: setGibsDate, setGibsLayer: setGibsLayer, pick: pick, mode: mode, year: loadYear, oldest: loadOldest,
    state: function () { return { area: S.area, src: S.src, passes: S.passes.length, before: S.before, after: S.after, mode: P.mode, view: P.view, rep: S.rep, gibs: P.gon, gdate: gDate(), glayer: P.gl, err: S.err, busy: S.busy, bright: S.bright, year: S.year, obusy: S.obusy, omsg: S.omsg, shown: effView(),
      swipe: SW.bar ? { x: SW.x, box: !!SW.box, note: SW.bar.querySelector(".n").hidden ? "" : SW.bar.querySelector(".n").textContent } : null }; }, _t: T,
    /* the band reader, for assets/osap-satplanes.js */
    _io: { tif: tif, utm: utm, snap: snap, dual: dual, redraw: function () { draw(); } } };
})();
