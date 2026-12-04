/* AXIOM OSAP · Radar and land-change alerts in Satellite before/after (4 Dec 2026, Shane "yes lets get those on osap", the NASA
   imaging layers his Earthdata account opened up). A section of the Satellite before/after window (assets/osap-sat.js, #satrad),
   so it works for a drawn area, the map view and a report's "See this place from space":
     * Sentinel-1 radar, C band, 30 m: NASA/JPL OPERA RTC-S1 (radiometric terrain corrected backscatter). Sees through cloud and
       smoke and works at night.
     * NISAR radar, L band, about 20 m: NASA-ISRO NISAR GCOV (geocoded covariance), from late 2025. The longer wave goes through
       leaves to branches and ground.
     * Land change alerts, 30 m: NASA/JPL OPERA DIST-ALERT-HLS, the automatic vegetation-disturbance alert made from every
       Landsat and Sentinel-2 pass (HLS). It flags that plant cover dropped, not why.
     * Water and floods, 30 m: NASA/JPL OPERA DSWx-S1 (from Sentinel-1 radar, through cloud) and DSWx-HLS (from Landsat and
       Sentinel-2, which also catches partly flooded ground but not under cloud). Added 4 Dec 2026, second PR of this work.
     * Night lights, about 500 m: NASA Black Marble (VIIRS NOAA-20 gap-filled, moonlight corrected) and the same night as seen
       (at-sensor radiance, cloud shows). Third PR: power-cut words in a report open it, and Power grid > Outage reports has a
       "Night lights" button per headline (the area the map shows, round the headline's day). Boxes widen to 60 km, up to 20 degrees.
     * Landsat + Sentinel-2, 30 m: NASA HLS (L30 and S30 on one scale and grid), true color, one row a day (the satellite with less
       cloud), clear days first. Fourth PR.
   - Dates: NASA CMR granule search over the box (keyless, CORS "*"), one row per UTC day, then kept only where the GIBS layer
     has that day (GIBS DescribeDomains; a CMR day GIBS has not drawn yet is left out, not shown blank).
   - Pictures: NASA GIBS WMTS tiles (keyless, CORS "*") for that day, stitched in this browser onto a canvas cut to the box, or
     laid on the map ("Show on map"). No Earthdata login is used here: the Earthdata token stays server-side (GitHub secret) and is
     never sent to the page. Nothing about the place or the report is sent anywhere but these NASA services.
   - Before/after: like the Sentinel-2 passes, After is the first day at or after the report day (else the newest), Before the last
     day ahead of it; for radar a Before on the same track as the After is preferred, because a different track looks from another
     angle and changes brightness when nothing on the ground changed.
   - A picture as NASA published it, not a finding and not AI. Licences: OPERA products are NASA/JPL, no restriction on use, made
     from Copernicus Sentinel data (credited); NISAR is NASA data, free and open; GIBS imagery services are public.
   - Awareness-grade (30 m / 20 m public imagery, the same as NASA Worldview shows anyone): checked against the locked-features
     rule (Shane 1 Dec 2026), not locked.
   API: window.OSAP_SATRADAR { into(el, { area, rep }), prefer(src, whenMs, title), src(id), pick(which, day), onMap(which|""), clear(), state(), _t: pure helpers } */
(function () {
  "use strict";

  /* ---------- pure helpers (also used by tests/satradar.test.mjs) ---------- */
  var DAY = 864e5;
  var GIBS = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/";
  var CMR = "https://cmr.earthdata.nasa.gov/search/granules.json";
  var SRC = [
    { id: "s1", name: "Sentinel-1 radar (C band, 30 m)", tagTxt: "Radar", short: "OPERA_L2_RTC-S1_V1", layer: "OPERA_L2_Radiometric_Terrain_Corrected_SAR_Sentinel-1",
      tms: "GoogleMapsCompatible_Level12", nz: 12, res: "30 m", radar: true, lic: "opera",
      good: "Radar sees through cloud and smoke and works at night. Bright means a rough or upright surface facing the satellite (buildings, ships, vehicles, rocks, trees); dark means a smooth surface such as calm water, runways and roads. Colors are NASA's false-color mix of the two radar polarizations.",
      link: "https://www.jpl.nasa.gov/go/opera/products/rtc-product/" },
    { id: "nisar", name: "NISAR radar (L band, about 20 m)", tagTxt: "Radar", short: "NISAR_L2_GCOV_V1", layer: "NISAR_L2_Geocoded_Polarimetric_Covariance",
      tms: "GoogleMapsCompatible_Level13", nz: 13, res: "about 20 m", radar: true, lic: "nisar",
      good: "Longer-wave radar from the new NASA-ISRO NISAR satellite (data from late 2025). It goes through leaves to the branches and ground, so it shows forest loss, flooding under trees and ground change that shorter radar misses. Coverage is still filling in.",
      link: "https://www.earthdata.nasa.gov/data/platforms/space-based-platforms/nisar" },
    { id: "dist", name: "Land change alerts (OPERA DIST-ALERT, 30 m)", tagTxt: "Change alert", short: "OPERA_L3_DIST-ALERT-HLS_V1", layer: "OPERA_L3_DIST-ALERT-HLS_Color_Index",
      tms: "GoogleMapsCompatible_Level12", nz: 12, res: "30 m", radar: false, lic: "opera",
      good: "NASA's automatic alert where plant cover dropped against its usual state for the time of year, from every Landsat and Sentinel-2 pass. It flags change, not its cause: fire, logging, clearing, flooding, landslides, building work and harvest all show. Cloud hides change until a clear pass confirms it.",
      link: "https://www.jpl.nasa.gov/go/opera/products/dist-product/",
      /* GIBS colormap OPERA_Vegetation_Disturbance_Status (v1.3), in plain words; "loss" = share of plant cover lost */
      legend: [[[18, 18, 18], "No change"], [[0, 85, 85], "First seen, under half lost"], [[137, 127, 78], "Seen again, under half lost"], [[222, 224, 67], "Confirmed, under half lost"],
        [[0, 136, 136], "First seen, half or more lost"], [[228, 135, 39], "Seen again, half or more lost"], [[224, 27, 7], "Confirmed, half or more lost"],
        [[119, 119, 119], "Confirmed and over, under half"], [[221, 221, 221], "Confirmed and over, half or more"]] },
    { id: "dswx-s1", name: "Water and floods from radar (OPERA DSWx-S1, 30 m)", tagTxt: "Water", short: "OPERA_L3_DSWX-S1_V1", layer: "OPERA_L3_Dynamic_Surface_Water_Extent-Sentinel-1",
      tms: "GoogleMapsCompatible_Level12", nz: 12, res: "30 m", radar: false, lic: "opera",
      good: "NASA's water map made from Sentinel-1 radar, so it works through cloud and at night, which is when floods happen. It marks open water and water standing under plants. High ground where water is unlikely, and slopes the radar cannot see, are greyed out. Compare Before with After to see where water spread.",
      link: "https://www.jpl.nasa.gov/go/opera/products/dswx-product/",
      /* GIBS colormap OPERA_Dynamic_Surface_Water_Extent_S1 (v1.3) */
      legend: [[[255, 255, 255], "Not water"], [[0, 0, 255], "Open water"], [[0, 255, 0], "Water under plants"], [[200, 200, 200], "High ground, not mapped"], [[128, 128, 128], "Radar shadow, not mapped"]] },
    { id: "dswx-hls", name: "Water from optical (OPERA DSWx-HLS, 30 m)", tagTxt: "Water", short: "OPERA_L3_DSWX-HLS_V1", layer: "OPERA_L3_Dynamic_Surface_Water_Extent-HLS",
      tms: "GoogleMapsCompatible_Level12", nz: 12, res: "30 m", radar: false, lic: "opera",
      good: "NASA's water map from every Landsat and Sentinel-2 pass. It also catches shallow and partly flooded ground, but cloud hides it (shown grey), so after heavy rain the radar water map above is usually the one to use.",
      link: "https://www.jpl.nasa.gov/go/opera/products/dswx-product/",
      /* GIBS colormap OPERA_Dynamic_Surface_Water_Extent (v1.3) */
      legend: [[[255, 255, 255], "Not water"], [[0, 0, 255], "Open water"], [[180, 213, 244], "Partly water"], [[0, 255, 255], "Snow or ice"], [[175, 175, 175], "Cloud"]] },
    /* night lights: one picture a night, no granule list (the days come from the GIBS time domain alone); about 500 m pixels, so
       the box is widened to at least 60 km and may be up to 20 degrees (a whole country's grid) */
    { id: "nl", name: "Night lights (NASA Black Marble, about 500 m)", tagTxt: "Night lights", layer: "VIIRS_NOAA20_GapFilled_BRDF_Corrected_DayNightBand_Radiance",
      tms: "GoogleMapsCompatible_Level8", nz: 8, res: "about 500 m", radar: false, daily: true, minKm: 60, maxDeg: 20, lic: "nasa",
      good: "Lights seen from space each night (VIIRS on NOAA-20, NASA Black Marble processing with moonlight taken out). Lights that go dark after a report point to a power cut or people leaving; new lights to new activity. Where cloud blocked a night, NASA repeats the last clear night, so an outage under cloud will not show here: check Night lights as seen.",
      link: "https://blackmarble.gsfc.nasa.gov/" },
    { id: "nl-raw", name: "Night lights as seen (VIIRS, about 500 m)", tagTxt: "Night lights", layer: "VIIRS_NOAA20_DayNightBand_At_Sensor_Radiance",
      tms: "GoogleMapsCompatible_Level8", nz: 8, res: "about 500 m", radar: false, daily: true, minKm: 60, maxDeg: 20, lic: "nasa",
      good: "The night exactly as VIIRS on NOAA-20 saw it, nothing filled in: cloud shows as grey or hides the lights, and moonlight brightens the ground. Use it to check whether a dark area was really dark or only under cloud.",
      link: "https://www.earthdata.nasa.gov/data/instruments/viirs" },
    /* HLS: Landsat 8/9 and Sentinel-2 put on one scale and one 30 m grid by NASA, so a Landsat Before and a Sentinel-2 After compare
       directly and clear days come every two or three days. One row a day: the satellite with less cloud that day. */
    { id: "hls", name: "Landsat + Sentinel-2 (NASA HLS, 30 m)", tagTxt: "Optical", short: ["HLSL30", "HLSS30"], layer: "HLS_L30_Nadir_BRDF_Adjusted_Reflectance",
      kinds: { L: "HLS_L30_Nadir_BRDF_Adjusted_Reflectance", S: "HLS_S30_Nadir_BRDF_Adjusted_Reflectance" },
      tms: "GoogleMapsCompatible_Level12", nz: 12, res: "30 m", radar: false, cloudy: true, lic: "hls",
      good: "True color from Landsat 8 and 9 and Sentinel-2, corrected by NASA to one scale and one 30 m grid, so a Landsat day and a Sentinel-2 day compare directly. Two satellite families mean a clear day every two or three days, more than Sentinel-2 alone. Cloud % is for the whole tile; clear days (30% or less) are picked first.",
      link: "https://www.earthdata.nasa.gov/data/projects/hls" }
  ];
  var MAXDEG = 2.5;
  function maxDeg(s) { return (s && s.maxDeg) || MAXDEG; }
  function tooBigFor(src, bb) { var s = srcOf(src), m = maxDeg(s); return !bb || bb[2] - bb[0] > m || bb[3] - bb[1] > m; }
  /* the box a source is drawn for: widened round its middle to the source's smallest useful size (night lights at 500 m) */
  function boxFor(src, bb) {
    var s = srcOf(src); if (!bb || !s || !s.minKm) return bb;
    var cy = (bb[1] + bb[3]) / 2, cx = (bb[0] + bb[2]) / 2, hy = s.minKm / 2 / 110.57, hx = s.minKm / 2 / (111.32 * Math.max(0.2, Math.cos(cy * Math.PI / 180)));
    return [Math.min(bb[0], cx - hx), Math.max(-85, Math.min(bb[1], cy - hy)), Math.max(bb[2], cx + hx), Math.min(85, Math.max(bb[3], cy + hy))];
  }
  /* a daily layer's rows: every day of the period GIBS has, newest first */
  function dailyRows(ranges, fromMs, toMs) {
    var out = [], d0 = isoDay(fromMs);
    for (var t = Date.parse(isoDay(toMs) + "T12:00:00Z"); isoDay(t) >= d0 && out.length < 400; t -= DAY) {
      var day = isoDay(t); if (ranges && ranges.length && inDomain(day, ranges)) out.push({ day: day, t: t, tracks: [], n: 1, ids: [] });
    }
    return out;
  }
  function srcOf(id) { return SRC.filter(function (s) { return s.id === id; })[0] || null; }
  function isoDay(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function r5(v) { return Math.round(v * 1e5) / 1e5; }
  function isoT(ms) { return new Date(ms).toISOString().slice(0, 19) + "Z"; }
  function cmrUrl(src, bb, fromMs, toMs) {
    var s = srcOf(src); if (!s || !bb || !s.short) return "";
    return CMR + "?" + [].concat(s.short).map(function (n) { return "short_name=" + n; }).join("&") + "&bounding_box=" + [r5(bb[0]), r5(bb[1]), r5(bb[2]), r5(bb[3])].join(",") +
      "&temporal=" + isoT(fromMs) + "," + isoT(toMs) + "&sort_key=-start_date&page_size=200";
  }
  /* the GIBS layer of a source, or of one satellite kind of it (HLS: "L" Landsat, "S" Sentinel-2) */
  function layerOf(s, k) { return (s && s.kinds && s.kinds[k]) || (s && s.layer) || ""; }
  function ddUrl(src, fromMs, toMs, k) {
    var s = srcOf(src); if (!s) return "";
    return GIBS + "1.0.0/" + layerOf(s, k) + "/default/" + s.tms + "/all/" + isoDay(fromMs) + "--" + isoDay(toMs) + ".xml";
  }
  function tileUrl(src, day, z, y, x, k) { var s = srcOf(src); return s ? GIBS + layerOf(s, k) + "/default/" + day + "/" + s.tms + "/" + z + "/" + y + "/" + x + ".png" : ""; }
  function tileTpl(src, day, k) { var s = srcOf(src); return s ? GIBS + layerOf(s, k) + "/default/" + day + "/" + s.tms + "/{z}/{y}/{x}.png" : ""; }
  /* HLS granule name -> "L" (Landsat, HLS.L30.…) or "S" (Sentinel-2, HLS.S30.…) */
  function kindOf(title) { var m = /^HLS\.([LS])30\./.exec(String(title || "")); return m ? m[1] : ""; }
  /* the viewing geometry of a granule, from its name: Sentinel-1 RTC "T062-132018-IW2" -> "T062" (relative orbit); NISAR GCOV
     "_037_004_D_082_" -> "004D" (track and direction; the first number is the cycle). Same key = same look angle. */
  function trackOf(src, title) {
    var t = String(title || ""), m;
    if (src === "s1") { m = /_T(\d{3})-\d+-IW\d/.exec(t); return m ? "T" + m[1] : ""; }
    if (src === "nisar") { m = /_GCOV_\d{3}_(\d{3})_([AD])_\d{3}_/.exec(t); return m ? m[1] + m[2] : ""; }
    return "";
  }
  /* CMR granules -> one row per UTC day, newest first: { day, t, tracks[], n, ids[], cloud, k }. HLS: per day the satellite with the
     least cloud (k "L" or "S"), and its cloud % (CMR cloud_cover, for the whole tile). */
  function daysOf(src, entries) {
    var R = {}, hk = !!(srcOf(src) || {}).kinds;
    (entries || []).forEach(function (e) {
      var t = Date.parse(e && e.time_start); if (!isFinite(t)) return;
      var kd = hk ? kindOf(e.title) : ""; if (hk && !kd) return;
      var c = e.cloud_cover != null && e.cloud_cover !== "" && isFinite(+e.cloud_cover) ? +e.cloud_cover : null;
      var day = isoDay(t), r = R[day] || (R[day] = { day: day, t: t, tracks: [], n: 0, ids: [], cloud: c, k: kd }), k = trackOf(src, e.title);
      if (hk && c != null && (r.cloud == null || c < r.cloud)) { r.cloud = c; r.k = kd; }
      r.n++; if (t > r.t) r.t = t; if (k && r.tracks.indexOf(k) < 0) r.tracks.push(k);
      if (r.ids.length < 4 && e.title) r.ids.push(String(e.title).slice(0, 120));
    });
    return Object.keys(R).map(function (k) { return R[k]; }).sort(function (a, b) { return a.day < b.day ? 1 : a.day > b.day ? -1 : 0; });
  }
  /* GIBS DescribeDomains -> [[firstDay, lastDay], ...]; null when the answer has no time domain */
  function parseDomain(xml) {
    var m = /<Domain>([^<]*)<\/Domain>/.exec(String(xml || "")); if (!m) return null;
    var out = [];
    m[1].split(",").forEach(function (part) {
      var d = part.match(/\d{4}-\d{2}-\d{2}/g) || []; if (!d.length) return;
      out.push([d[0], d[1] || d[0]]);
    });
    return out;
  }
  function inDomain(day, ranges) { if (!ranges) return true; return ranges.some(function (r) { return day >= r[0] && day <= r[1]; }); }
  function shares(a, b) { return !!(a && b && a.tracks.some(function (k) { return b.tracks.indexOf(k) >= 0; })); }
  /* After = the first day at or after the report day (within 30 days), else the newest; Before = the newest day ahead of it (and
     ahead of the report day), on the same track as After when one exists. Rows newest first. */
  /* optical (clear set): clear days (cloud 30% or less) first, the nearest cloudy day only when no clear one is in reach */
  function pickPair(rows, whenMs, radar, clear) {
    rows = rows || []; if (!rows.length) return { before: null, after: null };
    var day0 = isFinite(whenMs) ? isoDay(whenMs) : "", lim = isFinite(whenMs) ? isoDay(whenMs + 30 * DAY) : "";
    var ok = function (r) { return !clear || (r.cloud != null && r.cloud <= 30); };
    var after = null;
    if (day0) { var later = rows.filter(function (r) { return r.day >= day0 && r.day <= lim; }); after = later.filter(ok).slice(-1)[0] || later.slice(-1)[0] || null; }
    if (!after) after = rows.filter(ok)[0] || rows[0];
    var older = rows.filter(function (r) { return r.day < after.day && (!day0 || after.day < day0 || r.day < day0); });
    var before = (radar ? older.filter(function (r) { return shares(r, after); })[0] : null) || older.filter(ok)[0] || older[0] || null;
    return { before: before, after: after };
  }
  /* which source fits a report, from its words (plain keyword rules, not AI): plant-cover loss words -> change alerts; anything
     else -> Sentinel-1 radar (cloud-proof, the widest coverage); flood words -> the radar water map (DSWx-S1) first; power-cut words -> night lights (before flood words: a storm report that names a blackout is about the lights) */
  var DISTW = /\b(wild ?fires?|forest fires?|bush ?fires?|brush ?fires?|burn(ed|t)? (area|scars?)|deforest\w*|logging|clear(ed|ing) (land|forest)|land ?slides?|mudslides?|mining|quarr\w*|bulldoz\w*|plantations?|land grab\w*)\b/i;
  var WATERW = /\b(flood\w*|inundat\w*|flash ?floods?|storm surge|dam (burst|break|breach|collapse)\w*|levees? (breach|broke)\w*|waterlogged|overflow\w*|submerged|under water)\b/i;
  var POWERW = /\b(black-?outs?|power (cuts?|outages?|failures?|restored)|load[- ]?shedding|electricity (cuts?|outages?)|(grid|power) (failure|collapse|outage)s?|without (power|electricity)|power stations? (hit|struck|attacked)|substations? (hit|struck|attacked))\b/i;
  function suggestSrc(text) { var t = String(text || ""); return POWERW.test(t) ? "nl" : WATERW.test(t) ? "dswx-s1" : DISTW.test(t) ? "dist" : "s1"; }
  /* tiles for a box at a zoom that makes it about `target` pixels wide (up to the layer's own zoom, at most 36 tiles) */
  function mx(lon, z) { return (lon + 180) / 360 * 256 * Math.pow(2, z); }
  function my(lat, z) { var s = Math.sin(Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * Math.pow(2, z); }
  function plan(bb, nz, target) {
    if (!bb) return null; target = target || 640;
    var dw = Math.max(1e-6, bb[2] - bb[0]), z = Math.round(Math.log(target * 360 / (256 * dw)) / Math.LN2);
    z = Math.max(2, Math.min(nz || 12, z));
    for (;;) {
      var x0 = mx(bb[0], z), x1 = mx(bb[2], z), y0 = my(bb[3], z), y1 = my(bb[1], z);
      var tx0 = Math.floor(x0 / 256), tx1 = Math.floor((x1 - 1e-9) / 256), ty0 = Math.floor(y0 / 256), ty1 = Math.floor((y1 - 1e-9) / 256);
      if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) <= 36 || z <= 2) {
        var n = Math.pow(2, z), tiles = [];
        for (var ty = Math.max(0, ty0); ty <= Math.min(n - 1, ty1); ty++) for (var tx = tx0; tx <= tx1; tx++) tiles.push({ x: ((tx % n) + n) % n, y: ty, dx: Math.round(tx * 256 - x0), dy: Math.round(ty * 256 - y0) });
        return { z: z, w: Math.max(1, Math.round(x1 - x0)), h: Math.max(1, Math.round(y1 - y0)), tiles: tiles };
      }
      z--;
    }
  }
  var T = { SRC: SRC, srcOf: srcOf, kindOf: kindOf, layerOf: layerOf, boxFor: boxFor, tooBigFor: tooBigFor, dailyRows: dailyRows, cmrUrl: cmrUrl, ddUrl: ddUrl, tileUrl: tileUrl, trackOf: trackOf, daysOf: daysOf, parseDomain: parseDomain, inDomain: inDomain, pickPair: pickPair, suggestSrc: suggestSrc, plan: plan, isoDay: isoDay };
  if (typeof module === "object" && module.exports) module.exports = T;
  if (typeof window === "undefined") return;

  /* ---------- browser ---------- */
  var W = window, D = document;
  if (/[?&]watchscan=1(&|$)/.test(location.search)) return;
  var map = W.__asapMap, Lf = W.L;
  if (!map || !Lf) return;
  map.createPane("satrpane"); map.getPane("satrpane").style.zIndex = 257; map.getPane("satrpane").style.pointerEvents = "none";
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var KEY = "osap-satradar", P = { src: "s1" };
  try { var v0 = JSON.parse(localStorage.getItem(KEY) || "null"); if (v0 && srcOf(v0.src)) P.src = v0.src; } catch (e) {}
  function save() { try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (e) {} }

  var host = null, S = { k: "", area: null, rep: null, src: P.src, D: {}, run: 0, lay: null, onMap: "" };
  function cur() { return S.D[S.src] || (S.D[S.src] = { rows: [], busy: "", err: "", before: "", after: "", pics: {}, perr: {}, dom: null, loaded: false }); }
  function row(d, day) { return d.rows.filter(function (r) { return r.day === day; })[0] || null; }
  function span() {
    var w = S.rep && isFinite(S.rep.when) ? S.rep.when : NaN, now = Date.now();
    return isFinite(w) ? [w - 60 * DAY, Math.min(now, w + 30 * DAY)] : [now - 90 * DAY, now];
  }
  function load() {
    var src = S.src, d = cur(), run = S.run, s = srcOf(src), sp = span();
    if (!S.area) return;
    d.loaded = true; d.err = "";
    if (tooBigFor(src, S.area)) { d.rows = []; d.big = true; draw(); return; }
    d.big = false; d.busy = "Asking NASA for " + s.name.replace(/ \(.*$/, "") + " days over the area…"; draw();
    if (s.daily) {
      fetch(ddUrl(src, sp[0] - DAY, sp[1])).then(function (r) { if (!r.ok) throw new Error("NASA GIBS answered " + r.status); return r.text(); }).then(function (x) {
        if (run !== S.run) return;
        var dom = parseDomain(x); if (!dom) throw new Error("NASA GIBS gave no dates");
        d.rows = dailyRows(dom, sp[0], sp[1]); d.hidden = 0;
        var pk = pickPair(d.rows, S.rep ? S.rep.when : NaN, false);
        d.after = pk.after ? pk.after.day : ""; d.before = pk.before ? pk.before.day : ""; d.busy = "";
        draw(); paint(); jump();
      }).catch(function (e) { if (run !== S.run) return; d.busy = ""; d.err = "Could not list nights: " + (e && e.message || e) + ". The Sentinel-2 pictures above still work."; draw(); });
      return;
    }
    var cm = fetch(cmrUrl(src, S.area, sp[0], sp[1])).then(function (r) { if (!r.ok) throw new Error("NASA CMR answered " + r.status); return r.json(); });
    var ks = s.kinds ? Object.keys(s.kinds) : [""];
    var dd = Promise.all(ks.map(function (k) { return fetch(ddUrl(src, sp[0] - DAY, sp[1] + DAY, k)).then(function (r) { return r.ok ? r.text() : ""; }).catch(function () { return ""; }); }));
    Promise.all([cm, dd]).then(function (a) {
      if (run !== S.run) return;
      var all = daysOf(src, ((a[0] && a[0].feed) || {}).entry), doms = {};
      ks.forEach(function (k, i) { doms[k] = parseDomain(a[1][i]); });
      var inD = function (r) { return inDomain(r.day, doms[s.kinds ? r.k : ""]); };
      d.hidden = all.filter(function (r) { return !inD(r); }).length;
      d.rows = all.filter(inD);
      var pk = pickPair(d.rows, S.rep ? S.rep.when : NaN, s.radar, s.cloudy);
      d.after = pk.after ? pk.after.day : ""; d.before = pk.before ? pk.before.day : ""; d.busy = "";
      draw(); paint();
    }).catch(function (e) { if (run !== S.run) return; d.busy = ""; d.err = "Could not list days: " + (e && e.message || e) + ". The Sentinel-2 pictures above still work."; draw(); });
  }
  /* one day's tiles stitched onto a canvas cut to the box */
  function picture(src, day, kd) {
    var s = srcOf(src), pl = plan(boxFor(src, S.area), s.nz, 640);
    if (!pl) return Promise.reject(new Error("no area"));
    /* past the layer's own zoom the tiles are drawn larger, pixel for pixel (no smoothing), so a small box is not a postage stamp */
    var k = 1; while (k < 8 && pl.w * k * 2 <= 520 && pl.h * k * 2 <= 900) k *= 2;
    var cv = D.createElement("canvas"); cv.width = pl.w * k; cv.height = pl.h * k;
    var g = cv.getContext("2d"); g.imageSmoothingEnabled = false; g.fillStyle = "#202020"; g.fillRect(0, 0, cv.width, cv.height);
    var bad = 0;
    return Promise.all(pl.tiles.map(function (t) {
      return new Promise(function (res) {
        var im = new Image(); im.crossOrigin = "anonymous"; im.decoding = "async";
        im.onload = function () { try { g.drawImage(im, t.dx * k, t.dy * k, 256 * k, 256 * k); } catch (e) { bad++; } res(); };
        im.onerror = function () { bad++; res(); };
        im.src = tileUrl(src, day, pl.z, t.y, t.x, kd);
      });
    })).then(function () {
      if (bad === pl.tiles.length) throw new Error("NASA GIBS had no picture for " + day + " here");
      cv.setAttribute("role", "img"); cv.setAttribute("aria-label", s.name + ", " + day);
      return { cv: cv, z: pl.z, k: k, bad: bad, n: pl.tiles.length };
    });
  }
  function paint() {
    var d = cur(), src = S.src, k = S.k;
    ["before", "after"].forEach(function (w) {
      var day = d[w]; if (!day) return;
      var id = src + ":" + day;
      if (d.pics[id] || d.perr[id]) { attach(); return; }
      d.pics[id] = picture(src, day, (row(d, day) || {}).k).then(function (p) { if (S.k === k) { d.pics[id] = p; attach(); } return p; })
        .catch(function (e) { if (S.k !== k) return; delete d.pics[id]; d.perr[id] = e && e.message || String(e); draw(); });
    });
  }
  /* the canvases survive the window being redrawn: they are moved into the new figures */
  function attach() {
    if (!host || !host.isConnected) return;
    var d = cur();
    ["before", "after"].forEach(function (w) {
      var f = host.querySelector('[data-satrpic="' + w + '"] .ph'), p = d.pics[S.src + ":" + d[w]];
      if (!f || !p || !p.cv) return;
      if (f.firstChild !== p.cv) { f.innerHTML = ""; f.appendChild(p.cv); }
    });
  }
  function legend(s) {
    if (!s.legend) return "";
    return '<div class="satrleg" role="list" aria-label="' + esc(s.tagTxt) + ' colors" style="display:flex;flex-wrap:wrap;gap:2px 10px;font-size:11.5px;margin:2px 0 6px">' + s.legend.map(function (l) {
      return '<span role="listitem" style="display:inline-flex;align-items:center;gap:4px"><i style="display:inline-block;width:12px;height:12px;border-radius:2px;border:1px solid var(--line,#999);background:rgb(' + l[0].join(",") + ')"></i>' + esc(l[1]) + "</span>";
    }).join("") + "</div>";
  }
  function capLine(s, r, which) {
    if (!r) return "<i>none picked</i>";
    return "<b>" + which + "</b> " + esc(r.day) + ' <span class="mut">(UTC day)</span>' + (s.kinds ? " · " + (r.k === "L" ? "Landsat" : "Sentinel-2") + " · " + esc(r.cloud == null ? "cloud ?" : Math.round(r.cloud) + "% cloud") + ' <span class="mut">(whole tile)</span>' : "") + (s.radar && r.tracks.length ? ' · <span title="Orbit track: the same track means the same look angle">track ' + esc(r.tracks.join(", ")) + "</span>" : "") +
      ' · <a href="https://worldview.earthdata.nasa.gov/?l=' + esc(layerOf(s, r.k)) + "&t=" + esc(r.day) + '" target="_blank" rel="noopener noreferrer">NASA Worldview</a>';
  }
  function html() {
    if (!S.area) return "";
    var s = srcOf(S.src), d = cur(), b = row(d, d.before), a = row(d, d.after);
    var h = '<div class="row" style="border-top:1px solid var(--line,#ddd);padding-top:8px;margin-top:10px"><b>More from NASA</b>' +
      '<span class="tag" title="NASA pictures as published, not interpreted. Not AI.">NASA</span>' +
      '<label class="mut" for="satr-src">Source</label><select id="satr-src" data-satr="src">' + SRC.map(function (x) { return '<option value="' + x.id + '"' + (x.id === s.id ? " selected" : "") + ">" + esc(x.name) + "</option>"; }).join("") + "</select></div>" +
      '<p class="mut" style="font-size:12px;margin:0 0 4px">' + esc(s.good) + "</p>" + legend(s);
    if (S.rep && S.rep.viaPref) h += '<p class="rep" style="font-size:12px;margin:4px 0;padding:6px 8px;border-left:3px solid var(--accent,#0b7285);background:var(--surface2,#f4f4f4)"><b>From an outage report</b>' + (S.rep.title ? ": " + esc(S.rep.title) : "") + "<br>" + (isFinite(S.rep.when) ? "Report day " + esc(isoDay(S.rep.when)) + ": After is that night, Before the night ahead of it. " : "") + "The headline names no exact place, so this is the area the map shows: pan or draw an area to look elsewhere.</p>";
    else if (S.rep && S.rep.autoSrc && S.rep.srcPicked === s.id && s.id !== "s1") h += '<p class="mut" style="font-size:12px;margin:0 0 4px">' + esc(s.name.replace(/ \(.*$/, "")) + " picked from the report's words.</p>";
    if (d.err) h += '<p class="err" role="alert">' + esc(d.err) + "</p>";
    if (d.busy) h += '<p class="mut" role="status">' + esc(d.busy) + "</p>";
    if (d.big) h += '<p class="mut">' + (S.src.indexOf("nl") === 0 ? "The area is too large even for night lights (up to about 20 degrees across). Zoom in or draw a smaller area." : "The area is too large for " + esc(s.res) + " pictures (up to about " + Math.round(MAXDEG * 100) + " km across). Pick Night lights, or zoom in or draw a smaller area.") + "</p>";
    if (s.minKm && !d.big) h += '<p class="mut" style="font-size:12px;margin:0 0 4px">Pictures cover at least ' + s.minKm + " km round the place, because each pixel is about 500 m.</p>";
    if (!d.busy && !d.err && d.loaded && !d.big) {
      if (!d.rows.length) h += '<p class="mut">No ' + esc(s.name.replace(/ \(.*$/, "")) + (s.daily ? " nights" : " days") + " over this area in this period" + (s.id === "nisar" ? " (NISAR coverage is still filling in)" : "") + ".</p>";
      else {
        var shared = s.radar && b && a && shares(b, a);
        h += '<div class="pics">' + [["before", "Before", b], ["after", "After", a]].map(function (x) {
          var e = x[2] && d.perr[s.id + ":" + x[2].day];
          return '<figure data-satrpic="' + x[0] + '"><div class="ph" style="min-height:120px">' + (x[2] ? (e ? '<span class="err" style="padding:8px">' + esc(e) + "</span>" : "<span>Loading picture…</span>") : "<span>Pick a day below</span>") + "</div>" +
            "<figcaption>" + capLine(s, x[2], x[1]) + "</figcaption></figure>";
        }).join("") + "</div>";
        if (s.radar && b && a) h += '<p class="mut" style="font-size:12px;margin:0 0 4px">' + (shared ? "Both days are on the same orbit track, so a change in brightness is a change on the ground or in the water." : "These two days are on different orbit tracks: the satellite looked from another angle, so brightness can differ when nothing changed. Pick a day with the same track to compare.") + "</p>";
        h += '<div class="row"><span class="mut">On the map</span><span class="seg" role="group" aria-label="Lay a picture on the map">' +
          [["before", "Before"], ["after", "After"], ["", "Off"]].map(function (x) { return '<button type="button" data-satr-map="' + x[0] + '" aria-pressed="' + (S.onMap === x[0]) + '"' + (x[0] && !d[x[0]] ? " disabled" : "") + ">" + x[1] + "</button>"; }).join("") + "</span></div>";
        h += '<div class="lst"><table><thead><tr><th>' + (s.daily ? "Night (UTC day)" : "Day (UTC)") + "</th>" + (s.radar ? '<th title="The same track means the same look angle">Orbit track</th>' : s.daily ? "" : s.kinds ? "<th>Satellite · cloud</th>" : "<th>Passes</th>") + "<th></th></tr></thead><tbody>" + d.rows.slice(0, 60).map(function (r) {
          return "<tr><td>" + esc(r.day) + "</td>" + (s.daily ? "" : "<td>" + esc(s.radar ? r.tracks.join(", ") || "?" : s.kinds ? (r.k === "L" ? "Landsat" : "Sentinel-2") + " · " + (r.cloud == null ? "?" : Math.round(r.cloud) + "%") : String(r.n)) + "</td>") +
            '<td style="white-space:nowrap"><button type="button" data-satr-pick="before" data-day="' + esc(r.day) + '" aria-pressed="' + (r.day === d.before) + '">Before</button> <button type="button" data-satr-pick="after" data-day="' + esc(r.day) + '" aria-pressed="' + (r.day === d.after) + '">After</button></td></tr>';
        }).join("") + "</tbody></table></div>";
        if (d.hidden) h += '<p class="mut" style="font-size:12px;margin:2px 0">' + d.hidden + " newer day" + (d.hidden > 1 ? "s are" : " is") + " listed by NASA but not drawn yet, so " + (d.hidden > 1 ? "they are" : "it is") + " left out.</p>";
      }
    }
    var y = new Date().getUTCFullYear();
    h += '<p class="mut" style="font-size:11.5px;margin:4px 0 0">' + s.res + " pixels. " + (s.daily ? "" : 'Days from NASA <a href="https://cmr.earthdata.nasa.gov/search" target="_blank" rel="noopener noreferrer">CMR</a>, ') + (s.daily ? "Pictures" : "pictures") + ' from NASA <a href="https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api" target="_blank" rel="noopener noreferrer">GIBS</a>. ' +
      (s.lic === "hls" ? 'NASA <a href="' + s.link + '" target="_blank" rel="noopener noreferrer">HLS</a>, free and open: Landsat data (USGS/NASA) and modified Copernicus Sentinel data ' + y + "." :
       s.lic === "nasa" ? 'NASA <a href="' + s.link + '" target="_blank" rel="noopener noreferrer">' + (s.id === "nl" ? "Black Marble" : "VIIRS") + "</a> (NOAA-20), public domain. Nights listed from the GIBS dates." :
       s.lic === "opera" ? 'NASA/JPL <a href="' + s.link + '" target="_blank" rel="noopener noreferrer">OPERA</a>, no restriction on use; contains modified Copernicus Sentinel data ' + y + (s.id === "dist" || s.id === "dswx-hls" ? " and Landsat data (USGS/NASA)" : "") + "." :
        'NASA-ISRO <a href="' + s.link + '" target="_blank" rel="noopener noreferrer">NISAR</a> L-band data from NASA, free and open.') + "</p>";
    return h;
  }
  /* opened from an outage headline: the section, not the Sentinel-2 part, is what was asked for; once its nights are listed */
  function jump() {
    if (!S.jump || !host || !host.isConnected || cur().busy || !cur().loaded) return;
    S.jump = false;
    /* the window is redrawn when its Sentinel-2 list answers, so the section is looked up again each time */
    [80, 700].forEach(function (ms) { setTimeout(function () { if (host && host.isConnected && host.scrollIntoView) host.scrollIntoView({ block: "start" }); }, ms); });
  }
  function draw() { if (host && host.isConnected) { host.innerHTML = html(); attach(); } }
  function mapLayer() {
    if (S.lay) { map.removeLayer(S.lay); S.lay = null; }
    var d = cur(), s = srcOf(S.src), day = S.onMap && d[S.onMap];
    if (!day) { S.onMap = ""; return; }
    S.lay = Lf.tileLayer(tileTpl(S.src, day, (row(d, day) || {}).k), { pane: "satrpane", maxNativeZoom: s.nz, maxZoom: 20, opacity: 0.9, crossOrigin: "anonymous", className: "osap-satr",
      attribution: esc(s.name.replace(/ \(.*$/, "")) + " " + esc(day) + ': NASA <a href="https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api" target="_blank" rel="noopener noreferrer">GIBS</a>' + (s.lic === "opera" ? ", OPERA (Copernicus Sentinel data)" : s.lic === "nasa" ? ", VIIRS NOAA-20" : s.lic === "hls" ? ", HLS (Landsat USGS/NASA, Copernicus Sentinel data)" : ", NISAR") }).addTo(map);
  }
  function into(el, ctx) {
    host = el; ctx = ctx || {};
    var area = ctx.area || null, rep = ctx.rep || null;
    var k = area ? area.map(r5).join(",") + "|" + (rep ? rep.lat + "," + rep.lon + "," + rep.when : "") : "";
    if (k !== S.k) {
      S.run++; S.k = k; S.area = area; S.rep = rep; S.D = {}; S.onMap = ""; mapLayer();
      if (!rep && PEND && Date.now() - PEND.at < 15000) { rep = S.rep = { when: PEND.when, title: PEND.title, text: PEND.text, viaPref: true }; S.src = PEND.src; rep.srcPicked = S.src; rep.autoSrc = true; }
      else if (rep && rep.text != null) { S.src = suggestSrc(rep.text); rep.autoSrc = true; rep.srcPicked = S.src; } else S.src = P.src;
      S.jump = !!(rep && rep.viaPref); PEND = null;
      if (area && tooBigFor(S.src, area) && !tooBigFor("nl", area)) S.src = "nl";
    }
    if (!el) return;
    if (S.area && !cur().loaded) load();
    draw(); paint();
    jump();
  }
  /* from elsewhere in the app (Power grid > Outage reports): the next window opened shows this source round this day */
  var PEND = null;
  function prefer(src, when, title) { if (!srcOf(src)) return; PEND = { src: src, when: isFinite(when) ? when : NaN, title: String(title || "").slice(0, 160), text: String(title || ""), at: Date.now() }; }
  function setSrc(id) { if (!srcOf(id) || id === S.src) return; S.src = id; P.src = id; save(); if (S.onMap) { S.onMap = ""; mapLayer(); } if (!cur().loaded) load(); draw(); paint(); }
  function pick(which, day) {
    var d = cur(); if ((which !== "before" && which !== "after") || !row(d, day)) return;
    d[which] = day; if (d.before && d.after && d.before > d.after) { var x = d.before; d.before = d.after; d.after = x; }
    if (S.onMap) mapLayer(); draw(); paint();
  }
  function onMap(which) { S.onMap = which === "before" || which === "after" ? which : ""; mapLayer(); draw(); }
  function clear() { S.run++; S.onMap = ""; mapLayer(); S.k = ""; S.area = null; S.D = {}; host = null; }
  D.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-satr-pick],[data-satr-map]"); if (!t || !host || !host.contains(t)) return;
    if (t.hasAttribute("data-satr-pick")) pick(t.getAttribute("data-satr-pick"), t.getAttribute("data-day")); else onMap(t.getAttribute("data-satr-map"));
  });
  D.addEventListener("change", function (e) { var t = e.target; if (t && t.getAttribute && t.getAttribute("data-satr") === "src" && host && host.contains(t)) setSrc(t.value); });
  W.OSAP_SATRADAR = { into: into, prefer: prefer, src: setSrc, pick: pick, onMap: onMap, clear: clear, _t: T,
    state: function () { var d = cur(); return { src: S.src, area: S.area, rows: d.rows.map(function (r) { return r.day; }), before: d.before, after: d.after, busy: d.busy, err: d.err, hidden: d.hidden || 0, onMap: S.onMap,
      pics: Object.keys(d.pics).filter(function (k) { return d.pics[k] && d.pics[k].cv; }), perr: Object.assign({}, d.perr) }; } };
})();
