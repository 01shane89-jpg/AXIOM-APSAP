/* AXIOM OSAP · Possible radar emitters (Map overlays > Infrastructure > "Possible radar emitters (C band Sentinel-1 + L band NISAR)"), worldwide.
   - Data: rfi.json on the repository's live-rfi branch, written every 3 hours by tools/refresh_rfi.mjs
     (.github/workflows/refresh-rfi.yml), read from raw.githubusercontent.com.
   - Method, rules "rfi-v1" (tools/rfi_lib.mjs): Sentinel-1 regularly stops transmitting and only listens; ESA's processor
     flags each listen-only packet that holds radio-frequency interference (the RFI annotation in every Level-1 product).
     OSAP places each packet on the ground (along track from its time, across track as the sub-swath the beam pointed at) and
     counts, per 0.1° cell over 90 days, how many passes looked and how many were flagged. A possible emitter needs flags from
     at least 3 passes on 3 different days and at least 35% of the passes that looked. A single flag is never shown.
   - Position: where strips from several orbits cross, a few cells; from one look direction only, the whole strip across the
     sub-swath (up to about 90 km), drawn as the dashed outline. The streak's place in the image does not give the distance.
   - Triangulated position (fix-v1, tools/rfi_lib.mjs fixSites), where at least 3 passes give one: each pass's burst report says
     which burst (about 19 km along track) heard the transmitter best, a line across the track; the marker sits where the lines
     from rising and falling passes and other orbits cross, with a 95 % error ellipse from re-drawing the passes at random.
     Checked 1 Dec 2026 on the two in-slice OPERA radars: 3 km (La Dole) and 6 km (Weissfluhgipfel) from the fix, against 23 and
     17 km for the strip crossing. The lines show on the map while a marker's pop-up is open.
     fix-v2 (4 Dec 2026): the lines of passes up to a year old vote too (kept in the job's state), so more sites are placed.
   - What it is not: an identification or a military radar. Sentinel-1 listens only near 5.405 GHz (about 5.38 to 5.43 GHz,
     its IW bandwidth). Checked 1 Dec 2026 (tools/rfi_check_known.mjs) against the 169 active C-band weather radars in the
     EUMETNET OPERA list: the two inside that slice (5.430, 5.433 GHz) had a site 17 and 23 km away; the radars at 5.6 GHz were found
     barely more often than chance (161 at 5.55 GHz and above: 14 within 30 km, about 10 by chance). So most weather radars do not show. Nothing here names a system or an operator.
   - Choice kept in this browser only (localStorage "osap-rfi"). Nothing is fetched until switched on.
   - Each pop-up has "Radar coverage from here" (assets/osap-radarcov.js): the terrain-masked coverage and blind spots of a radar
     at the marker, computed, with the position caveat.
   - "Check the area" in each pop-up (on demand, nothing fetched before a tap): radar structures mapped in OpenStreetMap within
     the ellipse or r (Overpass: radar towers, radomes, objects named radar), drawn on the map and listed with their distance;
     "Aerial photos here" (the Satellite base map, Esri World Imagery, 30 to 60 cm in most places) to look for domes, arrays,
     cleared pads; and Sentinel-2 (10 m) pictures from before the first flag and from the last 30 days, to see whether something
     was built or cleared. All possible matches, never an identification: most radars run outside 5.4 GHz, and many structures
     are not mapped. At 10 m a radar vehicle is a pixel or two; only the aerial photos can show one.
   - Confidence (conf-v1, tools/rfi_lib.mjs confidence()): each marker is graded High, Moderate or Low on whether a transmitter
     is really there again and again, with its reasons: both satellites (Sentinel-1C, Sentinel-1D) heard it on their own, how
     many look directions, how many flagged passes, whether the passes' crossing lines agree. Placement is told apart:
     triangulated, narrowed by crossing orbits, or one strip only. "Show" can hide the low ones. A grade is never an identification.
   - L band (nisar-v1, tools/refresh_nisar.py): blue squares are possible emitters around 1.2 to 1.3 GHz from NISAR's own interference
     reports (locked/live-nisar/nisar.json), a band Sentinel-1 cannot hear. Placed to about 10 km; a dotted circle from zoom 6.
   API: window.OSAP_RFI { on(), set(bool), data(), lband(), layer(), load() } */
(function () {
  "use strict";
  if (/[?&](watchscan|wopen)=/.test(location.search)) return;
  var W = window, D = document;
  var URL_ = "locked/live-rfi/rfi.json", URL_N = "locked/live-nisar/nisar.json", LBCOL = "#1565c0", LSK = "osap-rfi", EVERY = 30 * 60e3, STALE = 8 * 36e5;
  var COL = { recurring: "#7b1fa2", new: "#d84315", quiet: "#546e7a" };
  var NAME = { recurring: "Flagged again and again", new: "New: flagged lately, never in earlier looks", quiet: "Quiet lately: flagged before, not in recent looks" };
  var st = { on: false, show: "all", sea: true, lb: true, cov: false, band: "both" }, DATA = null, ERR = "", NDATA = null, NERR = "", map = null, grp = null, rend = null, timer = null, busy = false, AREA_Z = 6;
  /* the switch itself lasts only for this visit (Shane 2026-12-07: a fresh open landed on the map with the radar emitters already
     on): it is kept in this tab's sessionStorage ("osap-rfi-on") so a country change or reload keeps it, but a fresh open of the
     app starts with the layer off. Its settings (show, at sea, L band, coverage) are still remembered on the device. */
  var SSK = "osap-rfi-on", ssOn = null; try { ssOn = sessionStorage.getItem(SSK); } catch (e) {}
  try { var v = JSON.parse(localStorage.getItem(LSK) || "null"); if (v) { st.on = v.on === true && ssOn === "1"; st.show = /^(all|half|change|mod|high)$/.test(v.show || "") ? v.show : "all"; st.sea = v.sea !== false; st.band = /^(both|c|l)$/.test(v.band || "") ? v.band : v.lb === false ? "c" : "both"; st.lb = st.band !== "c"; st.cov = v.cov === true; } } catch (e) {}
  function save() { try { localStorage.setItem(LSK, JSON.stringify(st)); sessionStorage.setItem(SSK, st.on ? "1" : "0"); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function zt(ms) { return W.OSAP_TIME && W.OSAP_TIME.dualT ? W.OSAP_TIME.dualT(ms, { date: true }) : new Date(ms).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function day(iso) { return String(iso || "").slice(0, 10); }
  function ago(ms) { var m = Math.max(0, Math.round((Date.now() - ms) / 60e3)); return m < 1 ? "under a minute ago" : m < 60 ? m + " min ago" : m < 2880 ? Math.floor(m / 60) + " h ago" : Math.round(m / 1440) + " days ago"; }
  function grid(la, lo) { try { var g = W.OSAP_GEO && W.OSAP_GEO.mgrs(la, lo, 2); if (g) return g; } catch (e) {} return (+la).toFixed(2) + ", " + (+lo).toFixed(2); } /* 1 km digits: the position is good to kilometres, not metres */
  function sceneUrl(p, s) {
    var d = day(p.t);
    return "https://browser.dataspace.copernicus.eu/?zoom=9&lat=" + encodeURIComponent(s.la) + "&lng=" + encodeURIComponent(s.lo) +
      "&datasetId=S1_CDAS_IW_VVVH&fromTime=" + d + "T00%3A00%3A00.000Z&toTime=" + d + "T23%3A59%3A59.999Z";
  }
  function recUrl(p) { return "https://planetarycomputer.microsoft.com/api/stac/v1/collections/sentinel-1-grd/items/" + encodeURIComponent(String(p.id || "").replace(/[^\w]/g, "")); }
  var LIMIT = "Only transmitters near 5.4 GHz are heard: Sentinel-1 listens from about 5.38 to 5.43 GHz. Anything outside that slice does not show, including most weather radars, which use 5.6 GHz.";
  var CAVEAT0 = "A possible emitter, not an identification: nothing here says what the transmitter is or who runs it.";
  var CAVEAT1 = " No marker means not heard often enough, not no transmitter.";
  /* the answer-key scorecard (rfi.json acc, tools/rfi_refs.mjs), in words; the Dec 2026 hand check when the file has none */
  function caveat() {
    var a = DATA && DATA.acc, g = a && a.groups;
    if (!g || !g["in"] || !g.out) return CAVEAT0 + " Checked against 169 European weather radars (Dec 2026): only the two inside that slice were found, and triangulation placed them 3 and 6 km from their sites." + CAVEAT1;
    var n = 0; for (var k in g) n += g[k].n || 0;
    var ins = (g["in"].radars || []).map(function (r) { return r[0] + " " + (r[3] == null ? "none" : r[3] + " km"); }).join(", ");
    var x = g.out.chance > 0 ? Math.round((g.out.hit / g.out.chance) * 10) / 10 : null;
    return CAVEAT0 + " Checked against " + n + " working weather radars in the WMO list (" + (a.fetched || "") + "): Sentinel-1 can hear only " + g["in"].n + " of them, and " +
      g["in"].hit + " have a marker within " + a.km + " km (" + g["in"].chance + " by chance). Nearest marker: " + ins + "." +
      (x ? " Near the radars it cannot hear, markers turn up " + x + " times as often as chance, because many transmitters share the same airports and hills: being near something proves little." : "") + CAVEAT1;
  }
  var HEARD = { "in": "inside the band Sentinel-1 hears: a possible source", edge: "at the edge of the band: heard faintly if at all", out: "outside the band Sentinel-1 hears: unlikely to be this signal", unknown: "frequency not published" };
  function knownBlock(s) {
    var kr = s.kr || [], ka = s.ka;
    if (!kr.length && !ka) return "";
    var li = kr.map(function (r) {
      return "<li>Weather radar <b>" + esc(r[0]) + "</b> (" + esc(r[1]) + ") · " + esc(r[2]) + " km" + (r[3] ? " · " + esc((r[3] / 1000).toFixed(3)) + " GHz" : "") + ": " + esc(HEARD[r[4]] || HEARD.unknown) + "</li>";
    });
    if (ka) li.push("<li>" + (ka[4] ? "Military airfield" : ka[3] === "L" ? "Large airport" : "Airfield") + " <b>" + esc(ka[0]) + "</b>" + (ka[1] ? " (" + esc(ka[1]) + ")" : "") + " · " + esc(ka[2]) + " km: " + (ka[4] ? "military airfields carry radars of their own; " : "") + "aircraft radars and beacons use the band Sentinel-1 hears (5350-5470 MHz is set aside for airborne radars), so aircraft on the ground or close in are a likely source. Ground weather radars at airports mostly sit outside it</li>");
    var R = DATA && DATA.refs;
    return '<p class="obs" style="margin:6px 0 2px"><b>Known nearby</b>, context only, not an identification:</p><ul class="rfil">' + li.join("") + "</ul>" +
      '<p class="obs" style="margin:2px 0;font-size:11px">' + (kr.length ? "Radars: " + esc((R && R.name) || "WMO Radar Database") + ", " + esc((R && R.credit) || "World Meteorological Organization (WMO)") + ", " + esc((R && R.lic) || "CC BY-SA 4.0") + ". " : "") +
      (ka ? "Airfields: OurAirports." : "") + "</p>";
  }
  function credit() {
    return 'Source: <a href="https://sentinels.copernicus.eu/web/sentinel/technical-guides/sentinel-1-sar" target="_blank" rel="noopener noreferrer">Sentinel-1</a> RFI annotation (ESA), via Microsoft Planetary Computer. Contains modified Copernicus Sentinel data ' +
      esc(new Date(DATA && DATA.built ? Date.parse(DATA.built) : Date.now()).getUTCFullYear()) + ". Rules " + esc((DATA && DATA.rules) || "rfi-v1") + (DATA && DATA.fix ? ", " + esc(DATA.fix) : "") + ".";
  }
  /* conf-v1: the grade and its reasons, in plain words (tools/rfi_lib.mjs confidence()) */
  var GRADE = { high: "High", moderate: "Moderate", low: "Low" }, GCOL = { high: "#2e7d32", moderate: "#ef6c00", low: "#757575" };
  var LOCW = { placed: "triangulated by crossing passes", narrowed: "narrowed where crossing orbits agree", strip: "one flagged strip only, so it could be anywhere along it" };
  function satName(c) { return "Sentinel-" + String(c || "").slice(1).toUpperCase(); }
  function why(s, w) {
    var sats = s.sats || [], heard = sats.filter(function (a) { return a[1] > 0; }), deaf = sats.filter(function (a) { return a[1] === 0; })[0];
    switch (w[1]) {
      case "sats": return "Both satellites heard it on their own: " + heard.map(function (a) { return satName(a[0]) + " on " + a[1] + " of " + a[2] + " passes"; }).join(", ");
      case "onesat": return deaf ? satName(deaf[0]) + " listened here " + deaf[2] + " times and never heard it" : "Only one satellite heard it";
      case "geo3": return "Heard from " + s.geo + " different orbits and look directions";
      case "geo2": return "Heard from 2 different orbits";
      case "strip": return "Heard from one orbit only";
      case "fixed": return "The crossing lines of " + (s.fix && s.fix.n ? s.fix.n + " passes" : "its passes") + " agree on one spot";
      case "many": return "Flagged on " + s.hits + " passes";
    }
    return "";
  }
  function confBlock(s) {
    var c = s.cf;
    if (!c || !GRADE[c.g]) return "";
    var li = (c.why || []).map(function (w) { var t = why(s, w); return t ? '<li><span aria-hidden="true">' + (w[0] > 0 ? "+" : "−") + "</span> " + esc(t) + "</li>" : ""; }).join("");
    return '<p class="obs" style="margin:6px 0 2px"><b>Confidence a transmitter is really here: <span style="color:' + GCOL[c.g] + '">' + GRADE[c.g] + "</span></b>. Placement: " + esc(LOCW[c.loc] || LOCW.strip) + ".</p>" +
      (li ? '<ul class="rfil rficf">' + li + "</ul>" : "") +
      '<p class="obs" style="margin:2px 0;font-size:11px">The grade says how often it repeats and how independent the looks are, never what it is or who runs it.</p>';
  }
  function pos(s) { return s.fix && isFinite(s.fix.la) && isFinite(s.fix.lo) ? s.fix : s; }
  function where(s) {
    var f = s.fix;
    if (f && isFinite(f.a)) return "Triangulated where " + f.n + " passes from " + f.g + (f.g === 1 ? " look direction" : " look directions") + " cross (the lines on the map): " +
      (f.a - f.b < 3 ? "within about " + f.a + " km" : "within about " + f.a + " km along the long axis of the ellipse and " + f.b + " km across it") + " (95 %)" +
      (f.g === 1 ? ". From one look direction only, so the ellipse is long" : "");
    return (s.geo > 1 ? "Where flagged strips from " + s.geo + " different orbits cross: within about " + s.r + " km" :
      "Seen from one orbit only, so it lies somewhere along the flagged strip, up to about " + s.r + " km from the marker") +
      ". Not triangulated, so there is no point to show: it can be anywhere in the dashed outline, and the dashed ring is only a handle to tap";
  }
  /* fd-v1 (tools/rfi_lib.mjs fixSite diag): why a site has or lacks a fix, in plain words, from the job's own numbers */
  function fdBlock(s) {
    var d0 = s.fd; if (!d0 || !d0.why) return "";
    var num = function (v) { v = Math.round(+v); return isFinite(v) ? v : 0; }, per = {};
    Object.keys(d0.per || {}).forEach(function (g) { per[String(g).replace(/[^A-Za-z0-9]/g, "")] = num(d0.per[g]); });
    var d = { why: String(d0.why), n: num(d0.n), a: num(d0.a), off: num(d0.off), spread: num(d0.spread), ang: d0.ang === null || d0.ang === undefined ? null : num(d0.ang) };
    var fa = s.fix ? num(s.fix.a) : 0, fb = s.fix ? num(s.fix.b) : 0, nl = Object.keys(per).length, plk = Object.keys(per).map(function (g) { return per[g]; }).sort(function (a, b) { return b - a; }).join(", ");
    var ctx = (d.ang !== null && d.ang !== undefined && nl > 1 && d.ang < 40 ? " The looks cross at only about " + d.ang + "° at the shallowest, so the lines pin it along one direction far better than the other." : "") +
      (d.spread > 12 ? " One look's lines sit up to " + d.spread + " km apart from pass to pass." : "");
    var t;
    if (d.why === "ok") t = "<b>How this fix was made</b>: " + d.n + " pass lines from " + nl + (nl === 1 ? " look" : " looks") + " (" + plk + " per look). The best crossing was worked out again 24 times from passes drawn at random; the 95% ellipse came to " + (s.fix ? fa + " by " + fb : d.a) + " km (a fix must stay under 40 km)." + ctx;
    else if (d.why === "few") t = "<b>Why no fix</b>: " + (d.n ? "only " + d.n + (d.n === 1 ? " pass" : " passes") + " reported where along the track the interference came in; a fix needs 5 from at least 2 looks." : "no pass here reported where along the track the interference came in (only some passes carry those reports), so there are no lines to cross.");
    else if (d.why === "onelook") t = "<b>Why no fix</b>: all " + d.n + " pass lines come from one look (the same orbit and direction), so nothing crosses them. A pass from another orbit would.";
    else if (d.why === "wide") t = "<b>Why no fix</b>: " + d.n + " pass lines from " + nl + " looks (" + plk + " per look), but they do not meet tightly enough: worked out again from the passes, the best spot wanders over about " + d.a + " km, and a fix must stay under 40." + ctx;
    else if (d.why === "off") t = "<b>Why no fix</b>: the " + d.n + " pass lines meet about " + d.off + " km from the marker, outside the flagged area, so they are more likely another transmitter's." + ctx;
    else return "";
    return '<p class="obs" style="margin:4px 0;font-size:12px">' + t + "</p>";
  }
  /* the area check: how far to look (the ellipse's long axis, else r), 10 to 40 km */
  function scanR(s) { return Math.max(10, Math.min(40, s.fix ? s.fix.a : s.r || 30)); }
  function s2Url(s, from, to) {
    var P = pos(s);
    return "https://browser.dataspace.copernicus.eu/?zoom=13&lat=" + encodeURIComponent(P.la) + "&lng=" + encodeURIComponent(P.lo) +
      "&datasetId=S2_L2A_CDAS&fromTime=" + from + "T00%3A00%3A00.000Z&toTime=" + to + "T23%3A59%3A59.999Z";
  }
  function dayOff(iso, d) { return new Date(Date.parse(iso) + d * 864e5).toISOString().slice(0, 10); }
  function scanBlock(s) {
    var R = scanR(s), first = s.first || s.last, last = s.last || s.first;
    return '<div class="rfiscan"><p class="obs" style="margin:6px 0 2px"><b>Check the area</b> within about ' + esc(R) + " km:</p>" +
      '<p style="margin:2px 0"><button type="button" class="rfibtn" data-rfiscan="' + esc(s.id) + '">Mapped radar structures</button> ' +
      '<button type="button" class="rfibtn" data-rfisat="' + esc(s.id) + '">Aerial photos here</button></p>' +
      '<p class="obs" style="margin:2px 0;font-size:12px">Sentinel-2 (10 m): <a href="' + esc(s2Url(s, dayOff(first, -90), dayOff(first, -1))) + '" target="_blank" rel="noopener noreferrer">before the first flag</a> · ' +
      '<a href="' + esc(s2Url(s, dayOff(last, -30), day(last))) + '" target="_blank" rel="noopener noreferrer">last 30 days</a>, to see whether something was built or cleared. At 10 m a radar vehicle is a pixel or two.</p>' +
      '<div class="rfiscanout" aria-live="polite"></div></div>';
  }
  /* act-v1: the site's last 90 days, one bar a day (tall = flagged, short = a pass listened and heard nothing, hatched = Sentinel-1
     data missing that day), and what the pattern says, in plain words. Nothing in it says why a transmitter switched on or off. */
  function fmtDay(iso) { var d = new Date(Date.parse(String(iso).slice(0, 10) + "T00:00:00Z")); return isFinite(d) ? d.getUTCDate() + " " + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()] : ""; }
  function actBlock(s) {
    var a = String(s.act || "");
    if (!/^[.ox-]{10,120}$/.test(a)) return "";
    var col = s.back ? "#2e7d32" : COL[s.st], n = a.length, bars = "";
    for (var i = 0; i < n; i++) {
      var c = a.charAt(i), x = (i * 100) / n, w = 100 / n;
      if (c === "x") bars += '<rect x="' + x.toFixed(2) + '" y="0" width="' + (w * 0.8).toFixed(2) + '" height="16" fill="' + col + '"/>';
      else if (c === "o") bars += '<rect x="' + x.toFixed(2) + '" y="10" width="' + (w * 0.8).toFixed(2) + '" height="6" fill="#78909c"/>';
      else if (c === "-") bars += '<rect x="' + x.toFixed(2) + '" y="0" width="' + w.toFixed(2) + '" height="16" fill="url(#rfihatch)"/>';
    }
    var on = (a.match(/x/g) || []).length, lis = on + (a.match(/o/g) || []).length, gaps = (a.match(/-/g) || []).length;
    var end = s.wz && s.wz.asOf ? s.wz.asOf + "T23:59:59Z" : DATA && DATA.built ? DATA.built : new Date().toISOString(), from = new Date(Date.parse(end) - (n - 1) * 864e5).toISOString();
    var b = s.back, r = lis ? on / lis : 0;
    var said = b ? "<b>Active again</b> since " + esc(fmtDay(b.t)) + ", after " + esc(b.gap) + " days in which " + esc(b.quiet) + " passes listened and heard nothing. A transmitter switched back on, or one Sentinel-1 missed for a while." :
      s.st === "new" ? "Heard only lately: nothing on the passes before." :
      s.st === "quiet" ? "Not heard lately: switched off, moved, or pointing away." :
      r >= 0.8 ? "On at nearly every pass that listened: a steady transmitter." :
      r >= 0.5 ? "On at most passes that listened, with some quiet ones." : "On and off: heard on some passes, not others.";
    return '<p class="obs" style="margin:6px 0 2px"><b>Activity</b>, last ' + n + " days (one bar a day):</p>" +
      '<svg class="rfiact" viewBox="0 0 100 16" preserveAspectRatio="none" role="img" aria-label="' + esc("Flagged on " + on + " of " + lis + " days a pass listened in the last " + n + " days" + (b ? ", active again since " + fmtDay(b.t) : "")) + '">' +
      '<defs><pattern id="rfihatch" width="2" height="2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="1" height="2" fill="#bdbdbd"/></pattern></defs>' +
      '<rect x="0" y="15.6" width="100" height="0.4" fill="#cfd8dc"/>' + bars + "</svg>" +
      '<p class="obs rfiaxis"><span>' + esc(fmtDay(from)) + "</span><span>" + esc(fmtDay(end)) + "</span></p>" +
      '<p class="obs" style="margin:2px 0;font-size:12px">' + said + " Tall bar: flagged. Short: listened, heard nothing. Blank: no pass." + (gaps ? " Hatched: Sentinel-1 data missing that day." : "") + "</p>";
  }
  /* sea-v1: single passes that heard something over open water (tools/rfi_sea.mjs), the last SEA_D days */
  var SEA_D = 7, SEACOL = "#00838f";
  function seaShown() { if (!st.sea || st.band === "l" || !DATA || !Array.isArray(DATA.sea)) return []; var from = Date.parse(DATA.built) - SEA_D * 864e5; return DATA.sea.filter(function (e) { return Date.parse(e.t) >= from && isFinite(e.la) && isFinite(e.lo) && Array.isArray(e.q) && e.q.length === 4; }); }
  function kmq(a, b) { var kx = 111.32 * Math.cos((a[1] * Math.PI) / 180); return Math.round(Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * 110.57)); }
  function aisLine(a) {
    if (!a) return "Not checked against ship positions: only passes from the last 36 hours are.";
    if (a.err) return "Ship positions could not be checked (" + a.err + ").";
    if (a.cov === "thin") return "Too few ships report AIS positions around here (" + (a.near || 0) + " in reach) to say whether one was in the strip. AIS receivers are sparse in much of this region.";
    var gov = (a.mil ? a.mil + " military" : "") + (a.mil && a.le ? ", " : "") + (a.le ? a.le + " law enforcement" : "");
    if (!a.fixAt) return "None of the " + a.checked + " ships that could have been there had a position near the time of the pass, so AIS cannot say either way.";
    if (a.n) return "AIS: " + a.n + " of the " + a.fixAt + " ships with a position at the time " + (a.n === 1 ? "was" : "were") + " inside the strip" + (gov ? " (" + gov + ")" : "") + ". Merchant ship radars work at 3 and 9 GHz, which Sentinel-1 does not hear, so a cargo ship or tanker is an unlikely source." +
      (a.partial ? " " + (a.cand - a.checked) + " more could have been there and were not checked." : "");
    return "AIS: no ship position put a ship inside the strip at the time (" + a.fixAt + " of the " + a.checked + " ships that could have been there had a position then, none in it" +
      (a.partial ? "; " + (a.cand - a.checked) + " more were not checked" : "") + "). If a ship carried the transmitter, its AIS was off or not heard there; an aircraft or a platform is also possible.";
  }
  function seaPop(e) {
    var q = e.q, p = { id: e.id, t: e.t };
    return '<div class="pop rfipop"><b>Radar heard at sea</b> <span class="rfitag">one pass, C band, about 5.4 GHz</span>' +
      '<p class="obs" style="margin:4px 0">Sentinel-1 (' + esc(e.sat) + " " + (e.dir === "D" ? "descending" : "ascending") + ", orbit " + esc(e.rel) + ", " + esc(e.sw) + ") flagged a transmitter in its band at <b>" + esc(zt(Date.parse(e.t))) +
      "</b>, over open water at least 25 km from land. It was somewhere in the strip (dashed, about " + esc(kmq(q[1], q[2])) + " km along the pass and " + esc(kmq(q[0], q[1])) + " km across it). One pass only, so it may have been moving.</p>" +
      '<p class="obs" style="margin:4px 0">' + esc(aisLine(e.ais)) + "</p>" +
      '<p class="obs" style="margin:4px 0">Grid <b>' + esc(grid(e.la, e.lo)) + '</b> · <a href="' + esc(sceneUrl(p, e)) + '" target="_blank" rel="noopener noreferrer">Scene</a> · <a href="' + esc(recUrl(p)) + '" target="_blank" rel="noopener noreferrer">Record</a></p>' +
      '<p class="obs" style="margin:4px 0;font-size:11px">' + esc(LIMIT) + " " + esc(CAVEAT0) + "</p>" +
      '<p class="obs" style="margin:4px 0;font-size:11px">' + credit() + (e.ais && e.ais.cov ? " " + esc((DATA.aisSrc && DATA.aisSrc.credit) || "Vessel positions: Open Waters AIS (openwaters.io/ais/)") + "." : "") + "</p></div>";
  }
  function drawSea() {
    seaShown().forEach(function (e) {
      if (map.getZoom() >= AREA_Z) {
        var a = L.polygon(e.q.map(function (x) { return [x[1], x[0]]; }), { pane: "rfipane", renderer: rend, color: SEACOL, weight: 1.5, dashArray: "3 5", fillColor: SEACOL, fillOpacity: 0.05, interactive: false });
        a.rfi = "seastrip"; grp.addLayer(a);
      }
      var sz = map.getZoom() < 5 ? 9 : 12;
      var m = L.marker([e.la, e.lo], { pane: "rfipane", icon: L.divIcon({ className: "rfisea", html: '<span style="width:' + sz + "px;height:" + sz + 'px"></span>', iconSize: [sz + 4, sz + 4] }), keyboard: true, title: "Radar heard at sea" });
      m.rfi = "sea"; m.bindPopup(function () { return seaPop(e); }, { maxWidth: 380 });
      m.bindTooltip("Heard at sea · one pass · " + esc(zt(Date.parse(e.t))) + (e.ais && e.ais.cov === "ok" && e.ais.fixAt && !e.ais.n ? " · no AIS ship in the strip" : ""), { direction: "top" });
      grp.addLayer(m);
    });
  }
  /* wz-v1 (tools/rfi_warzone.mjs, Shane 7 Dec 2026 "tools, not targets"): inside an active war zone the job sends only the
     picture of 30 days ago, as a coarse ring; the pop-up says so and offers none of the pinpointing tools */
  function wzNote(s, data) {
    if (!s.wz) return "";
    var z = ((data && data.warzone && data.warzone.zones) || []).filter(function (x) { return x.id === s.wz.z; })[0];
    return '<p class="obs rfiwz" style="margin:6px 0;padding:6px 8px;border-left:3px solid #6d4c41;background:rgba(109,76,65,.08)"><b>Inside an active war zone' + (z ? " (" + esc(z.name) + ")" : "") + ".</b> " +
      "Shown as it was on " + esc(day(s.wz.asOf)) + ", " + esc(s.wz.delay || 30) + " days late, as a ring of " + esc(s.r) + " km round a grid point: no fix, pass lines, terrain search or photo links here. " +
      "OSAP builds tools for understanding an area, not target lists.</p>";
  }
  /* hist-v1: the site's every pass by date, weekday and orbit (assets/osap-rfihist.js, owner and radar grants only) */
  function histBtn(s) { return W.OSAP_RFIHIST ? '<p style="margin:6px 0"><button type="button" class="rfirc" data-rfihist="' + esc(s.id) + '">History and patterns</button> <span style="font-size:11px">every pass here by date, weekday and orbit, on and off spells, and activity nearby</span></p>' : ""; }
  function wzPop(s) {
    return '<div class="pop rfipop"><b>Possible emitter</b> <span class="rfitag">C band, about 5.4 GHz</span>' +
      '<p class="obs" style="margin:4px 0"><b style="color:' + COL[s.st] + '">' + esc(NAME[s.st]) + "</b><br>" +
      "Flagged on <b>" + esc(s.hits) + " of " + esc(s.looks) + "</b> Sentinel-1 passes that listened here, on " + esc(s.days) + " days, " + esc(day(s.first)) + " to " + esc(day(s.last)) + ".</p>" +
      wzNote(s, DATA) + confBlock(s) + actBlock(s) + histBtn(s) +
      '<p class="obs" style="margin:4px 0">Grid <b>' + esc(grid(s.la, s.lo)) + "</b> (the grid point, not the emitter): somewhere within about " + esc(s.r) + " km.</p>" +
      knownBlock(s) +
      '<p class="obs" style="margin:4px 0;font-size:11px">' + esc(LIMIT) + " " + esc(caveat()) + "</p>" +
      '<p class="obs" style="margin:4px 0;font-size:11px">' + credit() + "</p></div>";
  }
  function pop(s) {
    if (s.wz) return wzPop(s);
    var rows = (s.passes || []).map(function (p) {
      return "<li><b>" + esc(zt(Date.parse(p.t))) + "</b> · " + esc(p.sat) + " " + (p.dir === "D" ? "descending" : "ascending") + ", orbit " + esc(p.rel) + ", " + esc(p.sw) +
        ' · <a href="' + esc(sceneUrl(p, s)) + '" target="_blank" rel="noopener noreferrer">Scene</a> · <a href="' + esc(recUrl(p)) + '" target="_blank" rel="noopener noreferrer">Record</a></li>';
    }).join("");
    return '<div class="pop rfipop"><b>Possible emitter</b> <span class="rfitag">C band, about 5.4 GHz</span>' +
      '<p class="obs" style="margin:4px 0"><b style="color:' + (s.back ? "#2e7d32" : COL[s.st]) + '">' + esc(s.back ? "Active again: flagged lately after a quiet spell" : NAME[s.st]) + "</b><br>" +
      "Flagged on <b>" + esc(s.hits) + " of " + esc(s.looks) + "</b> Sentinel-1 passes that listened here, on " + esc(s.days) + " days, " + esc(day(s.first)) + " to " + esc(day(s.last)) + ".<br>" +
      "Last 30 days: " + esc(s.recent[0]) + " of " + esc(s.recent[1]) + " passes. Before that: " + esc(s.base[0]) + " of " + esc(s.base[1]) + ".</p>" +
      confBlock(s) +
      actBlock(s) +
      histBtn(s) +
      '<p class="obs" style="margin:4px 0">Grid <b>' + esc(grid(pos(s).la, pos(s).lo)) + "</b>. " + esc(where(s)) + ".</p>" +
      fdBlock(s) +
      (W.OSAP_RADARCOV ? '<p style="margin:6px 0"><button type="button" class="rfirc" data-radarcov="' + esc([pos(s).la, pos(s).lo, s.fix ? Math.max(5, s.fix.a) : s.r].join(",")) + '">Radar coverage from here</button> <span style="font-size:11px">what a radar at the marker could see, and its blind spots (computed)</span></p>' : "") +
      (W.OSAP_RADARSITE ? '<p style="margin:6px 0"><button type="button" class="rfirc" data-radarsite="' + esc((s.fix && isFinite(s.fix.a) ? [s.fix.la, s.fix.lo, s.fix.a, s.fix.b, s.fix.az || 0] : [s.la, s.lo, s.r || 30]).join(",")) + '">Narrow the search (terrain)</button> <span style="font-size:11px">the likeliest ground for the radar inside its position error, from where radars get built, and five spots to check first</span></p>' : "") +
      plBlock(s) +
      knownBlock(s) +
      scanBlock(s) +
      (rows ? '<p class="obs" style="margin:6px 0 2px"><b>Flagged passes</b>, newest first' + (s.hits > (s.passes || []).length ? " (latest " + (s.passes || []).length + " of " + esc(s.hits) + ")" : "") + ':</p><ul class="rfil">' + rows + "</ul>" : "") +
      '<p class="obs" style="margin:4px 0;font-size:11px">' + esc(LIMIT) + " " + esc(caveat()) + "</p>" +
      '<p class="obs" style="margin:4px 0;font-size:11px">' + credit() + "</p></div>";
  }
  /* the Show choice: all sites, those flagged on half the passes that listened or more, or only the changes: new, active again, quiet lately */
  function shown(s) {
    var g = s.cf && s.cf.g;
    return st.show === "half" ? s.looks > 0 && s.hits / s.looks >= 0.5 : st.show === "change" ? s.st !== "recurring" || !!s.back :
      st.show === "mod" ? g === "high" || g === "moderate" : st.show === "high" ? g === "high" : true;
  }
  /* cov-v1 (DATA.cov): where no Sentinel-1 pass of the window looked, shaded grey, and lighter where under `few` passes did, so
     an empty sea or island reads as never looked at, not as no radar (Shane 6 Dec: the South China Sea islands) */
  var covLayer = null, covG = null, covN = null, covLb = null;
  function covAt(c, la, lo) {
    var iy = Math.floor((la + 90) / c.res), jx = Math.floor((((lo + 180) % 360) + 360) % 360 / c.res);
    if (iy < 0 || iy >= c.h) return "0";
    return c.g.charAt(iy * c.w + jx);
  }
  function covOk(c, v) { return c && c.v === (v || "cov-v1") && typeof c.g === "string" && c.w > 0 && c.h > 0 && c.g.length === c.w * c.h && c.res > 0; }
  /* lcov-v1 (NDATA.cov, tools/refresh_nisar.py): where NISAR took fewer than `few` frames, a blue hatch, so a blank there reads as
     too few L-band looks to judge (Shane 7 Dec, Okinawa) */
  function lcov() { return st.lb && NDATA && covOk(NDATA.cov, "lcov-v1") ? NDATA.cov : null; }
  function covDraw() {
    if (!map || !L.GridLayer) return;
    var c = DATA && covOk(DATA.cov) ? DATA.cov : null, n = lcov(), on = st.on && st.cov && (c || n);
    if (!on) { if (covLayer && map.hasLayer(covLayer)) map.removeLayer(covLayer); return; }
    if (!covLayer || covG !== (c && c.g) || covN !== (n && n.g) || covLb !== st.lb) {
      if (covLayer && map.hasLayer(covLayer)) map.removeLayer(covLayer);
      covG = c && c.g; covN = n && n.g; covLb = st.lb;
      var CL = L.GridLayer.extend({ createTile: function (xy) {
        var t = D.createElement("canvas"), S = this.getTileSize(); t.width = S.x; t.height = S.y;
        var cx = t.getContext("2d"), z = xy.z, step = 4;
        for (var py = 0; py < S.y; py += step) for (var px = 0; px < S.x; px += step) {
          var ll = map.unproject(L.point(xy.x * S.x + px + step / 2, xy.y * S.y + py + step / 2), z), v = c ? covAt(c, ll.lat, ll.lng) : "";
          if (v === "0") { cx.fillStyle = ((px + py) / step) % 4 < 2 ? "rgba(60,60,60,.42)" : "rgba(60,60,60,.30)"; cx.fillRect(px, py, step, step); }
          else if (v === "1") { cx.fillStyle = "rgba(90,90,90,.18)"; cx.fillRect(px, py, step, step); }
          if (n && ((px - py) / step) % 6 === 0) {
            var w = covAt(n, ll.lat, ll.lng);
            if (w === "0" || w === "1") { cx.fillStyle = w === "0" ? "rgba(21,101,192,.55)" : "rgba(21,101,192,.32)"; cx.fillRect(px, py, step, step); }
          }
        }
        return t;
      } });
      covLayer = new CL({ pane: "rfipane", opacity: 1, zIndex: 1, attribution: "" });
      covLayer.rfi = "cov";
    }
    if (!map.hasLayer(covLayer)) covLayer.addTo(map);
  }
  function draw() {
    covDraw();
    if (!grp) return;
    grp.clearLayers();
    if (!st.on || !DATA) return;
    /* bands-v1 (Shane 12 Dec "all bands ... everything"): the band picker; L only hides the C-band (Sentinel-1) sites */
    (st.band === "l" ? [] : DATA.sites || []).forEach(function (s) {
      if (!isFinite(s.la) || !isFinite(s.lo) || !COL[s.st] || !shown(s)) return;
      var col = COL[s.st], sm = map.getZoom() < 5 ? 0.6 : 1; /* smaller dots zoomed out, so dense areas stay readable */
      /* outlines only from zoom 6: thousands of strips drawn worldwide hide the map */
      var P = pos(s);
      if (s.fix && isFinite(s.fix.a) && map.getZoom() >= AREA_Z) {
        var e = L.polygon(ellipse(s.fix), { pane: "rfipane", renderer: rend, color: col, weight: 1.5, fillColor: col, fillOpacity: 0.08, interactive: false });
        e.rfi = "ellipse"; grp.addLayer(e);
      } else if (s.wz && map.getZoom() >= AREA_Z) {
        var zr = L.circle([s.la, s.lo], { pane: "rfipane", renderer: rend, radius: (s.r || 30) * 1000, color: col, weight: 1.5, dashArray: "2 6", fillColor: col, fillOpacity: 0.05, interactive: false });
        zr.rfi = "wzring"; grp.addLayer(zr);
      } else if (!s.fix && Array.isArray(s.area) && s.area.length >= 3 && map.getZoom() >= AREA_Z) {
        var a = L.polygon(s.area.map(function (q) { return [q[1], q[0]]; }), { pane: "rfipane", renderer: rend, color: col, weight: 2.5, dashArray: "6 4", fillColor: col, fillOpacity: s.st === "quiet" ? 0.05 : 0.13, interactive: false });
        a.rfi = "area"; grp.addLayer(a);
      }
      /* status is told by shape as well as colour: new = larger with a dark ring, quiet = hollow ring, recurring = filled dot */
      var m = L.circleMarker([P.la, P.lo], s.st === "quiet" ? { pane: "rfipane", renderer: rend, radius: 7 * sm, color: col, weight: 3 * sm, fillColor: "#fff", fillOpacity: 0.7 } :
        s.st === "new" ? { pane: "rfipane", renderer: rend, radius: 9 * sm, color: "#263238", weight: 3 * sm, fillColor: col, fillOpacity: 0.95 } :
        s.back ? { pane: "rfipane", renderer: rend, radius: 9 * sm, color: "#2e7d32", weight: 3 * sm, fillColor: col, fillOpacity: 0.95 } : { pane: "rfipane", renderer: rend, radius: 7 * sm, color: "#fff", weight: 2 * sm, fillColor: col, fillOpacity: 0.95 });
      if (s.cf && s.cf.g === "low" && s.st !== "quiet") m.setStyle({ fillOpacity: 0.45 }); /* low confidence: paler, same shape */
      /* unfixed-v1 (Shane 7 Dec "the purple dot is misleading"): zoomed in, a site that was not triangulated has no point to show,
         so its marker turns into a hollow dashed ring (a handle to tap, same colour and status ring) and the dashed outline carries
         the weight. Only a triangulated site keeps a solid dot, inside its solid ellipse. Zoomed out the dot stays: at that scale
         it marks a region, and outlines are not drawn */
      if (!s.fix && map.getZoom() >= AREA_Z) { m.setStyle({ fillOpacity: 0, dashArray: "3 3", radius: 9 * sm, weight: 2.5 * sm, color: s.st === "new" ? "#263238" : s.back ? "#2e7d32" : col }); m.unfixed = true; }
      m.rfi = "site:" + (s.back ? "back" : s.st); m.site = s.id;
      m.bindPopup(function () { return pop(s); }, { maxWidth: 380 });
      m.on("popupopen", function () { showLines(s.fix ? s : null); });
      if (s.fix) m.on("popupclose", function () { setTimeout(keepLines, 80); });
      m.bindTooltip((s.back ? "Active again · " : s.st === "new" ? "New · " : s.st === "quiet" ? "Quiet lately · " : "") + "Possible emitter · " + esc(s.hits) + " of " + esc(s.looks) + " passes" + (s.cf && GRADE[s.cf.g] ? " · " + GRADE[s.cf.g].toLowerCase() + " confidence" : "") + " · last " + esc(day(s.last)) + (s.wz ? " · war zone, as of " + esc(day(s.wz.asOf)) : ""), { direction: "top" });
      grp.addLayer(m);
    });
    drawSea();
    drawLband();
  }
  /* nisar-v1 (tools/refresh_nisar.py): possible L-band emitters from NISAR's own interference reports, a separate square marker */
  function lbShown() { return st.lb && NDATA && Array.isArray(NDATA.sites) ? NDATA.sites.filter(function (s) { return isFinite(s.la) && isFinite(s.lo); }) : []; }
  function ghz(m) { return (m || []).length ? (m || []).map(function (x) { return (x / 1000).toFixed(2); }).join(" and ") + " GHz" : "1.2 to 1.3 GHz"; }
  /* bcn-v1 (tools/refresh_nisar.py beacons()): the nearest DME/TACAN aviation beacon (OurAirports, public domain), a likely source */
  function bnNote(s, D) {
    var b = s.bn; if (!Array.isArray(b) || b.length < 3) return "";
    var bc = (D && D.beacons) || {};
    return '<p class="obs" style="margin:4px 0"><b>Aviation beacon nearby</b>: ' + esc(b[1]) + " " + esc(b[0]) + ", " + esc(b[2]) + " km" + (b[3] ? " (replies on " + esc(b[3]) + " MHz)" : "") +
      ". These beacons transmit just below NISAR's band and are a likely source" + (bc.near ? ": " + esc(bc.near) + " L-band sites sit within " + esc(bc.km) + " km of one, against " + esc(bc.chance) + " by chance" : "") + ".</p>";
  }
  /* lb-tools-v1 (Shane 7 Dec "why can't I investigate an L band fix?"): an L-band site has no fix, since NISAR reports where in
     each pass the interference came in, not lines that cross, so its circle is the search area. The same area tools as a
     C-band site work on that circle; none of them inside a war zone (s.wz), where the ring is coarse and late on purpose. */
  function lbTools(s) {
    if (s.wz) return "";
    return '<p class="obs" style="margin:4px 0;font-size:12px"><b>Why no fix</b>: NISAR does not give pass lines that cross, only the cells of each pass where the interference stood out, so this site is the middle of those cells and its circle (about ' + esc(s.r) + " km) is the area to search.</p>" +
      (W.OSAP_RADARCOV ? '<p style="margin:6px 0"><button type="button" class="rfirc" data-radarcov="' + esc([s.la, s.lo, s.r].join(",")) + '">Radar coverage from here</button> <span style="font-size:11px">what a radar at the marker could see, and its blind spots (computed)</span></p>' : "") +
      (W.OSAP_RADARSITE ? '<p style="margin:6px 0"><button type="button" class="rfirc" data-radarsite="' + esc([s.la, s.lo, s.r || 30].join(",")) + '">Narrow the search (terrain)</button> <span style="font-size:11px">the likeliest ground for a radar inside the circle, from where radars get built, and five spots to check first</span></p>' : "") +
      scanBlock(s);
  }
  /* lgr-v2 (tools/refresh_nisar.py GRADE): a site heard on 5 or more days (grade.days) is "stronger"; on held-out days those were found again
     about 3 times as often as chance, while 2- and 3-day sites were near chance. Weaker squares are drawn pale. */
  function lbGrade(s) {
    if (s.g !== 0 && s.g !== 1) return "";
    var gd = (NDATA.grade && NDATA.grade.days) || 5, g = (NDATA.refound || {}).g || {};
    return s.g ? '<p class="obs" style="margin:4px 0"><b>Stronger</b>: heard on ' + esc(s.days) + " days (" + esc(gd) + " or more)." +
        (g.n ? " Checked: stronger sites from odd days were found again on even days " + esc(Math.round((100 * g.hit) / g.n)) + "% of the time, against " + esc(Math.round((100 * g.chance) / g.n)) + "% by chance." : "") + "</p>"
      : '<p class="obs" style="margin:4px 0"><b>Weaker</b>: heard on only ' + esc(s.days) + " days. Sites heard on fewer than " + esc(gd) + " days are found again on other days about as often as chance, so treat this one as unconfirmed until it repeats.</p>";
  }
  function lbPop(s) {
    var rf = NDATA.refound || {};
    return '<div class="pop rfipop"><b>Possible L-band emitter</b> <span class="rfitag">L band, about ' + esc(ghz(s.mhz)) + "</span>" + lbGrade(s) +
      '<p class="obs" style="margin:4px 0">NISAR heard interference standing out here on <b>' + esc(s.hits) + " of " + esc(s.looks) + "</b> passes that looked, on " + esc(s.days) + " days, " +
      esc(s.first) + " to " + esc(s.last) + ". Strongest: " + esc(s.isr) + " times the signal.</p>" +
      '<p class="obs" style="margin:4px 0">Grid <b>' + esc(grid(s.la, s.lo)) + "</b>. Placed to about " + esc(s.r) + " km: NISAR reports where in each pass the interference came in, not a bearing.</p>" + wzNote(s, NDATA) + lbTools(s) + bnNote(s, NDATA) +
      '<p class="obs" style="margin:4px 0;font-size:11px">Only transmitters in NISAR\'s band (about 1.22 to 1.30 GHz: long-range air surveillance radars and others) are heard; a different band from the Sentinel-1 markers. ' +
      (rf.n ? "Checked: sites from odd days were found again on even days " + esc(Math.round((100 * rf.hit) / rf.n)) + "% of the time, against " + esc(Math.round((100 * rf.chance) / rf.n)) + "% by chance. " : "") +
      esc(CAVEAT0) + "</p>" +
      '<p class="obs" style="margin:4px 0;font-size:11px">' + esc((NDATA.src && NDATA.src.credit) || "Contains NISAR data (NASA/ISRO)") + ".</p></div>";
  }
  function drawLband() {
    var sm = map.getZoom() < 5 ? 9 : 12;
    lbShown().forEach(function (s) {
      if (map.getZoom() >= AREA_Z) {
        var c = L.circle([s.la, s.lo], { pane: "rfipane", renderer: rend, radius: s.r * 1000, color: LBCOL, weight: 1.5, dashArray: "2 6", fillColor: LBCOL, fillOpacity: 0.05, interactive: false });
        c.rfi = "lbarea"; grp.addLayer(c);
      }
      var m = L.marker([s.la, s.lo], { pane: "rfipane", icon: L.divIcon({ className: "rfilb" + (s.g === 0 ? " rfilbw" : ""), html: '<span style="width:' + sm + "px;height:" + sm + 'px"></span>', iconSize: [sm + 4, sm + 4] }), keyboard: true, title: "Possible L-band emitter" });
      m.rfi = "lband"; m.site = s.id;
      m.bindPopup(function () { return lbPop(s); }, { maxWidth: 380 });
      m.bindTooltip("Possible L-band emitter (NISAR) · " + esc(s.hits) + " of " + esc(s.looks) + " passes" + (s.g === 1 ? " · stronger" : s.g === 0 ? " · weaker" : ""), { direction: "top" });
      grp.addLayer(m);
    });
  }
  /* the Terrain under the radar layer switch is on when both of its Terrain layers are */
  function terrainOn() { var TL = W.OSAP_TERRAIN_LAYERS; return !!(TL && TL.on && TL.on("tint") && TL.on("contour")); }
  /* the 95 % ellipse as a polygon: a, b in km, az = long axis from north */
  function ellipse(f) {
    var out = [], kx = 111.32 * Math.cos((f.la * Math.PI) / 180), t = (f.az * Math.PI) / 180;
    for (var i = 0; i < 36; i++) {
      var w = (i / 36) * 2 * Math.PI, u = f.a * Math.cos(w), v = f.b * Math.sin(w);
      out.push([f.la + (u * Math.cos(t) - v * Math.sin(t)) / 110.57, f.lo + (u * Math.sin(t) + v * Math.cos(t)) / kx]);
    }
    return out;
  }
  /* the crossing lines of the site whose pop-up is open (one per look direction, across its sub-swath) */
  var lineGrp = null, watching = false;
  /* the pop-up is moved into the Report panel and closed on the map (index.html popPkg): the lines stay while that panel shows
     this site, and go when it is closed or shows something else */
  function keepLines() {
    var box = D.getElementById("rv-pkg");
    if (!(box && !box.hidden && box.querySelector(".rfipop"))) showLines(null);
    if (box && !watching && W.MutationObserver) { watching = true; new MutationObserver(function () { setTimeout(keepLines, 0); }).observe(box, { attributes: true, attributeFilter: ["hidden"], childList: true }); }
  }
  function showLines(s) {
    if (!map) return;
    if (!lineGrp) lineGrp = L.layerGroup();
    lineGrp.clearLayers();
    if (!s || !s.fix || !Array.isArray(s.fix.lines)) { if (map.hasLayer(lineGrp)) map.removeLayer(lineGrp); return; }
    s.fix.lines.forEach(function (q) {
      if (!Array.isArray(q) || q.length !== 4 || !q.every(isFinite)) return;
      var l = L.polyline([[q[1], q[0]], [q[3], q[2]]], { pane: "rfipane", color: "#0b7285", weight: 2, opacity: 0.85, dashArray: "6 4", interactive: false });
      l.rfi = "line"; lineGrp.addLayer(l);
    });
    if (!map.hasLayer(lineGrp)) lineGrp.addTo(map);
  }
  /* ---------- pass by pass (Shane 6 Dec: "switch on the lines as the satellite is passing so I can see the actual overlap/
     triangulation"): every pass whose line runs near the site (site.pl, oldest first, placed or not), one colour per look (satellite direction and
     orbit), stepped or played in time order. The newest pass shown is drawn bold; the ones before it stay, thinner, so the
     crossing builds up as the passes come in. Controls in the map legend ("rfipl"). ---------- */
  var PLC = ["#0b7285", "#d9480f", "#5f3dc4", "#2b8a3e", "#c2255c", "#e67700", "#1864ab", "#5c940d"];
  var PL = { s: null, k: 0, grp: null, timer: null };
  function plBlock(s) {
    var n = Array.isArray(s.pl) ? s.pl.length : 0;
    if (!n) return "";
    return '<p style="margin:6px 0"><button type="button" class="rfirc" data-rfipl="' + esc(s.id) + '">Show the pass lines (' + esc(n) + ")</button> " +
      '<span style="font-size:11px">each pass\'s line on the map, one colour per look, stepped in time order, to see where they cross</span></p>';
  }
  function plLooks(s) { var g = []; s.pl.forEach(function (q) { if (g.indexOf(q[6]) < 0) g.push(q[6]); }); return g; }
  function plLook(code) { return (/^D/.test(code) ? "descending" : "ascending") + ", orbit " + String(code).slice(1); }
  function plStop() { if (PL.timer) { clearInterval(PL.timer); PL.timer = null; } }
  /* pl-v2 (Shane 7 Dec "crisp lines that actually show the convergence"): thin lines, each with a faint band of its own error
     (about +-6 km along the track, FIX_SA in tools/rfi_lib.mjs), cut to a circle round the site instead of running across the
     map. Where lines from different looks overlap most is shaded (the best-agreement zone), and the controls say how well they
     agree, or that they do not. Nothing is drawn that the lines do not show: no zone when no two looks overlap */
  var PL_SA = 6, PL_STEP = 1;
  function plFrame(s) {
    var P = pos(s), kx = 111.32 * Math.cos((P.la * Math.PI) / 180), ky = 110.57;
    return { la: P.la, lo: P.lo, kx: kx, ky: ky, R: Math.max(25, Math.min(60, (s.fix ? s.fix.a : s.r || 30) * 1.5)),
      xy: function (la, lo) { return [(((lo - P.lo + 540) % 360) - 180) * kx, (la - P.la) * ky]; },
      ll: function (x, y) { return [P.la + y / ky, P.lo + x / kx]; } };
  }
  function plSegs(s, k) {
    var F = plFrame(s), looks = plLooks(s), out = [];
    for (var i = 0; i < k; i++) {
      var q = s.pl[i]; if (!q || q.length < 8 || !q.slice(0, 4).every(isFinite)) continue;
      var a = F.xy(q[1], q[0]), b = F.xy(q[3], q[2]), dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy; if (!(L2 > 0)) continue;
      /* cut to the circle: |a + t(b-a)| <= R */
      var B = a[0] * dx + a[1] * dy, C = a[0] * a[0] + a[1] * a[1] - F.R * F.R, disc = B * B - L2 * C, t0 = null, t1 = null;
      if (disc > 0) { var sq = Math.sqrt(disc); t0 = Math.max(0, (-B - sq) / L2); t1 = Math.min(1, (-B + sq) / L2); if (t1 <= t0) t0 = t1 = null; }
      var Ln = Math.sqrt(L2);
      out.push({ i: i, q: q, g: q[6], gi: looks.indexOf(q[6]), a: a, b: b, u: [dx / Ln, dy / Ln], L: Ln, t0: t0, t1: t1 });
    }
    return { F: F, segs: out, looks: looks };
  }
  /* the best-agreement zone: on a 1 km grid inside the circle, which looks have a line within PL_SA km (and alongside the line,
     not past its end); the zone is the cells reached by the most looks (at least 2), and among them by most lines */
  function plAgree(G) {
    var F = G.F, R = F.R, best = 0, bestN = 0, cells = [];
    for (var y = -R; y <= R; y += PL_STEP) for (var x = -R; x <= R; x += PL_STEP) {
      if (x * x + y * y > R * R) continue;
      var lk = {}, nl = 0, nk = 0;
      for (var j = 0; j < G.segs.length; j++) {
        var o = G.segs[j], rx = x - o.a[0], ry = y - o.a[1], t = rx * o.u[0] + ry * o.u[1];
        if (t < 0 || t > o.L) continue;
        if (Math.abs(rx * o.u[1] - ry * o.u[0]) > PL_SA) continue;
        nl++; if (!lk[o.g]) { lk[o.g] = 1; nk++; }
      }
      if (nk < 2) continue;
      cells.push([x, y, nk, nl]);
      if (nk > best || (nk === best && nl > bestN)) { best = nk; bestN = nl; }
    }
    var zone = cells.filter(function (c) { return c[2] === best && c[3] >= Math.max(2, Math.ceil(0.8 * bestN)); });
    /* the angle the looks cross at (the smallest between two looks' mean line directions) */
    var dir = {}; G.segs.forEach(function (o) { var d = Math.atan2(o.u[1], o.u[0]); d = ((d % Math.PI) + Math.PI) % Math.PI; (dir[o.g] = dir[o.g] || []).push(d); });
    var mean = Object.keys(dir).map(function (g) { var c = 0, sn = 0; dir[g].forEach(function (d) { c += Math.cos(2 * d); sn += Math.sin(2 * d); }); return Math.atan2(sn, c) / 2; });
    var ang = null;
    for (var a1 = 0; a1 < mean.length; a1++) for (var a2 = a1 + 1; a2 < mean.length; a2++) { var df = Math.abs(mean[a1] - mean[a2]) % Math.PI; df = Math.min(df, Math.PI - df) * 180 / Math.PI; if (ang === null || df < ang) ang = df; }
    /* how far apart one look's lines sit (pass-to-pass scatter, across the lines), the widest look */
    var spread = 0;
    Object.keys(dir).forEach(function (g) {
      var os = G.segs.filter(function (o) { return o.g === g; }); if (os.length < 2) return;
      var n0 = [-os[0].u[1], os[0].u[0]], v = os.map(function (o) { var mx = (o.a[0] + o.b[0]) / 2, my = (o.a[1] + o.b[1]) / 2; return mx * n0[0] + my * n0[1]; });
      spread = Math.max(spread, Math.max.apply(null, v) - Math.min.apply(null, v));
    });
    var zx = zone.map(function (c) { return c[0]; }), zy = zone.map(function (c) { return c[1]; });
    return { looks: best, of: G.looks.length, lines: bestN, shown: G.segs.length, cells: zone, km2: zone.length * PL_STEP * PL_STEP,
      w: zone.length ? Math.max.apply(null, zx) - Math.min.apply(null, zx) + PL_STEP : 0, h: zone.length ? Math.max.apply(null, zy) - Math.min.apply(null, zy) + PL_STEP : 0,
      ang: ang === null ? null : Math.round(ang), spread: Math.round(spread), R: Math.round(R), outside: G.segs.filter(function (o) { return o.t0 === null; }).length };
  }
  function plHull(pts) {
    pts = pts.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    if (pts.length < 3) return pts;
    var cr = function (o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }, lo = [], up = [];
    pts.forEach(function (p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); });
    pts.slice().reverse().forEach(function (p) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); });
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  function plDraw() {
    if (!map || !PL.grp) return;
    PL.grp.clearLayers();
    var s = PL.s; if (!s) return;
    var G = plSegs(s, PL.k), F = G.F, pl = s.pl, h = PL_STEP / 2;
    PL.agree = plAgree(G);
    var ring = L.circle([F.la, F.lo], { pane: "rfipane", radius: F.R * 1000, color: "#495057", weight: 1, dashArray: "2 4", fill: false, interactive: false });
    ring.rfi = "plring"; PL.grp.addLayer(ring);
    if (PL.agree.cells.length) {
      var pts = []; PL.agree.cells.forEach(function (c) { pts.push([c[0] - h, c[1] - h], [c[0] + h, c[1] - h], [c[0] + h, c[1] + h], [c[0] - h, c[1] + h]); });
      var z = L.polygon(plHull(pts).map(function (p) { return F.ll(p[0], p[1]); }), { pane: "rfipane", color: "#111", weight: 1.5, dashArray: "5 3", fillColor: "#ffd43b", fillOpacity: 0.45, interactive: false });
      z.rfi = "plzone"; PL.grp.addLayer(z);
    }
    G.segs.forEach(function (o) {
      if (o.t0 === null) return;
      var c = PLC[o.gi % PLC.length], now = o.i === PL.k - 1, n = [-o.u[1] * PL_SA, o.u[0] * PL_SA];
      var p0 = [o.a[0] + (o.b[0] - o.a[0]) * o.t0, o.a[1] + (o.b[1] - o.a[1]) * o.t0], p1 = [o.a[0] + (o.b[0] - o.a[0]) * o.t1, o.a[1] + (o.b[1] - o.a[1]) * o.t1];
      var band = L.polygon([F.ll(p0[0] + n[0], p0[1] + n[1]), F.ll(p1[0] + n[0], p1[1] + n[1]), F.ll(p1[0] - n[0], p1[1] - n[1]), F.ll(p0[0] - n[0], p0[1] - n[1])], { pane: "rfipane", stroke: false, fillColor: c, fillOpacity: now ? 0.16 : 0.06, interactive: false });
      band.rfi = "plband"; PL.grp.addLayer(band);
      var l = L.polyline([F.ll(p0[0], p0[1]), F.ll(p1[0], p1[1])], { pane: "rfipane", color: c, weight: now ? 3 : 1.5, opacity: now ? 1 : 0.9, lineCap: "butt", interactive: true });
      l.rfi = "pl"; l.bindTooltip("Pass " + (o.i + 1) + " of " + pl.length + " · " + esc(zt(Date.parse(o.q[4]))) + " · " + esc(o.q[5]) + " " + esc(plLook(o.g)), { sticky: true });
      PL.grp.addLayer(l);
    });
    if (s.fix && isFinite(s.fix.la)) {
      var m = L.circleMarker([s.fix.la, s.fix.lo], { pane: "rfipane", radius: 5, color: "#111", weight: 2, fillColor: "#fff", fillOpacity: 1, interactive: false });
      m.rfi = "pl"; PL.grp.addLayer(m);
    }
    if (!map.hasLayer(PL.grp)) PL.grp.addTo(map);
    plLegend();
  }
  function plAgreeText(s) {
    var A = PL.agree; if (!A) return "";
    var t = A.looks >= 2 ? "<b>Best agreement</b> (yellow): lines from " + A.looks + " of " + A.of + " looks overlap over about " + A.km2 + " km² (" + A.w + " by " + A.h + " km), " + A.lines + " of the " + A.shown + " lines shown pass through it. " :
      A.of < 2 ? "<b>No crossing</b>: every line shown comes from one look, so nothing crosses them. " : "<b>No agreement</b>: lines from different looks do not overlap within " + A.R + " km of the marker. ";
    if (A.ang !== null && A.ang < 40) t += "The looks cross at only about " + A.ang + "°, so they pin the position along one direction far better than the other. ";
    if (A.spread > 2 * PL_SA) t += "Lines of the same look sit up to " + A.spread + " km apart from pass to pass. ";
    if (A.outside) t += A.outside + (A.outside === 1 ? " line passes" : " lines pass") + " outside the dotted circle and " + (A.outside === 1 ? "is" : "are") + " not drawn. ";
    return '<p style="font-size:11.5px;margin:3px 0">' + t + "</p>";
  }
  /* the controls sit on the map itself (the legend starts folded), top centre, until Hide */
  var plBar = null;
  function plLegend() {
    var s = PL.s;
    if (!s) { if (plBar) { plBar.remove(); plBar = null; } return; }
    if (!plBar) {
      plBar = D.createElement("div"); plBar.className = "rfiplbar";
      plBar.style.cssText = "position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:1000;background:#fff;color:#222;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,.35);padding:6px 10px;width:min(360px,calc(100% - 24px));font:12.5px/1.4 system-ui,sans-serif;box-sizing:border-box";
      map.getContainer().appendChild(plBar);
      if (L.DomEvent) { L.DomEvent.disableClickPropagation(plBar); L.DomEvent.disableScrollPropagation(plBar); }
    }
    var pl = s.pl, q = pl[PL.k - 1] || pl[0], looks = plLooks(s);
    plBar.innerHTML = ('<div class="rfipl"><b>Pass lines · possible emitter</b>' +
      '<p style="margin:2px 0">Pass <b>' + esc(PL.k) + " of " + esc(pl.length) + "</b>: " + esc(zt(Date.parse(q[4]))) + " · " + esc(q[5]) + " " + esc(plLook(q[6])) + "</p>" +
      '<input type="range" data-rfipl-k min="1" max="' + esc(pl.length) + '" value="' + esc(PL.k) + '" aria-label="Show the passes up to this one" style="width:100%">' +
      '<p style="margin:2px 0"><button type="button" data-rfipl-do="prev" aria-label="Previous pass">◀</button> <button type="button" data-rfipl-do="play">' + (PL.timer ? "Pause" : "Play") + '</button> <button type="button" data-rfipl-do="next" aria-label="Next pass">▶</button> <button type="button" data-rfipl-do="all">All</button> <button type="button" data-rfipl-do="hide">Hide</button></p>' +
      looks.map(function (g, i) { return '<p class="mlkey" style="margin:1px 0"><span style="background:' + PLC[i % PLC.length] + '"></span>' + esc(plLook(g)) + " (" + esc(pl.filter(function (x) { return x[6] === g; }).length) + ")</p>"; }).join("") +
      plAgreeText(s) +
      '<p style="font-size:11px;margin:2px 0">Each line is where along that pass the interference was strongest, across the strip the antenna was looking at; its faint band is its error, about ' + PL_SA + ' km either side. Lines from different looks crossing near one spot place the transmitter' + (s.fix ? ": the white dot is the worked-out position. " : ". Not placed yet: its lines " + (looks.length < 2 ? "come from one look only, so nothing crosses them" : "do not agree on one spot well enough") + ". ") +
      ((s.fix ? s.fix.n : s.hits) > pl.length ? "The newest " + esc(pl.length) + " passes. " : "") + "A line is a measurement, not a bearing to a known radar.</p></div>").replace(/<button /g, '<button style="font:inherit;min-height:30px;min-width:34px;border:1px solid #0b7285;background:#fff;color:#0b7285;border-radius:5px;padding:1px 8px;cursor:pointer" ').replace(/class="mlkey"/g, 'class="mlkey" ');
  }
  function plShow(s) {
    plStop();
    if (!s || !Array.isArray(s.pl) || !s.pl.length) { PL.s = null; if (PL.grp && map) { PL.grp.clearLayers(); if (map.hasLayer(PL.grp)) map.removeLayer(PL.grp); } plLegend(); return; }
    if (!PL.grp) PL.grp = L.layerGroup();
    PL.s = s; PL.k = s.pl.length; plDraw();
  }
  function plStep(d) { if (!PL.s) return; var n = PL.s.pl.length; PL.k = Math.max(1, Math.min(n, PL.k + d)); plDraw(); }
  function plPlay() {
    if (!PL.s) return;
    if (PL.timer) { plStop(); plLegend(); return; }
    if (PL.k >= PL.s.pl.length) PL.k = 0;
    PL.timer = setInterval(function () { if (!PL.s || PL.k >= PL.s.pl.length) { plStop(); plLegend(); return; } plStep(1); }, 900);
    plStep(1);
  }
  D.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-rfipl],[data-rfipl-do]"); if (!b) return;
    if (b.hasAttribute("data-rfipl")) {
      var s = siteById(b.getAttribute("data-rfipl")); if (!s || !map) return;
      var ph = W.ASAP_PHONE && W.ASAP_PHONE.on && W.ASAP_PHONE.on();
      if (ph) { W.ASAP_PHONE.close(); W.ASAP_PHONE.setSheet("bar"); }
      map.closePopup(); plShow(s);
      var bb = PL.grp && PL.grp.getLayers().length ? L.featureGroup(PL.grp.getLayers()).getBounds() : null;
      if (bb && bb.isValid()) setTimeout(function () { map.invalidateSize(); map.fitBounds(bb.pad(0.15), { animate: false, maxZoom: 11 }); }, ph ? 80 : 0);
      plStep(0); PL.k = 1; plDraw();
      return;
    }
    var d = b.getAttribute("data-rfipl-do");
    if (d === "prev") { plStop(); plStep(-1); } else if (d === "next") { plStop(); plStep(1); } else if (d === "play") plPlay();
    else if (d === "all") { plStop(); if (PL.s) { PL.k = PL.s.pl.length; plDraw(); } } else if (d === "hide") plShow(null);
  });
  D.addEventListener("input", function (e) {
    var t = e.target; if (!t || !t.hasAttribute || !t.hasAttribute("data-rfipl-k") || !PL.s) return;
    plStop(); PL.k = Math.max(1, Math.min(PL.s.pl.length, +t.value || 1)); plDraw();
  });

  /* ---------- the area check: OpenStreetMap radar structures (Overpass), on a tap only ---------- */
  /* overpass-api.de and maps.mail.ru are asked together first (whichever answers first wins): on 3 Dec 2026 the two mirrors
     answered 200 with an HTML "runtime error" page, and a radius query took up to about 30 s on the others, past the old 25 s
     cut-off. Then the mirrors, one at a time. An answer counts only when it is JSON with an elements list. */
  var OVERPASS = ["https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
  var OP_FIRST = 2, OP_WAIT = 45000;
  var scanGrp = null, scanCache = {};
  function siteById(id) { return ((DATA && DATA.sites) || []).concat((NDATA && NDATA.sites) || []).filter(function (x) { return x.id === id; })[0] || null; }
  function opAsk(u, q) {
    var ac = W.AbortController ? new AbortController() : null, t = setTimeout(function () { if (ac) ac.abort(); }, OP_WAIT);
    return fetch(u, { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: ac ? ac.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error(r.status === 429 || r.status === 504 ? "busy" : "HTTP " + r.status); return r.text(); })
      .then(function (txt) {
        clearTimeout(t);
        var j; try { j = JSON.parse(txt); } catch (e) { throw new Error("not working"); }
        if (!j || !Array.isArray(j.elements) || (!j.elements.length && /error|timed out/i.test(String(j.remark || "")))) throw new Error("not working");
        return j;
      }, function (e) { clearTimeout(t); throw e && e.name === "AbortError" ? new Error("too slow") : e; });
  }
  function opAny(ps) { /* the first to answer, or every reason when all fail (Promise.any is missing on older phones) */
    return new Promise(function (ok, no) {
      var left = ps.length, why = [];
      ps.forEach(function (p, i) { p.then(ok, function (e) { why[i] = (e && e.message) || "failed"; if (--left === 0) no(why); }); });
    });
  }
  function overpass(q) {
    var why = [];
    function next(i) {
      if (i >= OVERPASS.length) return Promise.reject(new Error("no OpenStreetMap server answered: " + why.join(", ")));
      return opAsk(OVERPASS[i], q).catch(function (e) { why.push((e && e.message) || "failed"); return next(i + 1); });
    }
    return opAny(OVERPASS.slice(0, OP_FIRST).map(function (u) { return opAsk(u, q); }))
      .catch(function (w) { why = why.concat(w); return next(OP_FIRST); });
  }
  function kmTo(a, b, c, d) { var r = Math.PI / 180, x = Math.sin(((c - a) * r) / 2), y = Math.sin(((d - b) * r) / 2); return 12742 * Math.asin(Math.sqrt(x * x + Math.cos(a * r) * Math.cos(c * r) * y * y)); }
  function what(t) {
    t = t || {};
    return t["tower:type"] === "radar" ? "Radar tower" : t.man_made === "radome" || t.building === "radome" || t["tower:construction"] === "dome" ? "Radome" :
      t.man_made === "radar" ? "Radar" : /radar/i.test(t.name || "") ? "Named radar" : "Radar structure";
  }
  function scan(s, out) {
    var P = pos(s), R = scanR(s);
    out.innerHTML = '<p class="obs" style="margin:4px 0">Looking in OpenStreetMap…</p>';
    var a = "(around:" + Math.round(R * 1000) + "," + (+P.la).toFixed(4) + "," + (+P.lo).toFixed(4) + ")";
    var q = '[out:json][timeout:40];(nwr["tower:type"="radar"]' + a + ';nwr["man_made"="radar"]' + a + ';nwr["man_made"="radome"]' + a + ';nwr["building"="radome"]' + a +
      ';nwr["tower:construction"="dome"]' + a + ';nwr["name"~"[Rr]adar"]' + a + ";);out center tags 80;";
    var p = scanCache[s.id] ? Promise.resolve(scanCache[s.id]) : overpass(q).then(function (j) { scanCache[s.id] = j; return j; });
    p.then(function (j) {
      var seen = {}, items = ((j && j.elements) || []).map(function (e) {
        var la = e.lat != null ? e.lat : e.center && e.center.lat, lo = e.lon != null ? e.lon : e.center && e.center.lon;
        if (!isFinite(la) || !isFinite(lo)) return null;
        var k = Math.round(la * 200) + ":" + Math.round(lo * 200); if (seen[k]) return null; seen[k] = 1; /* one per ~500 m: a dome and its tower */
        return { la: la, lo: lo, d: kmTo(P.la, P.lo, la, lo), w: what(e.tags), n: String((e.tags && e.tags.name) || "").slice(0, 80), u: "https://www.openstreetmap.org/" + e.type + "/" + e.id };
      }).filter(Boolean).sort(function (x, y) { return x.d - y.d; }).slice(0, 12);
      showScan(items);
      out.innerHTML = (items.length ? '<p class="obs" style="margin:4px 0"><b>' + items.length + "</b> mapped within " + esc(R) + " km, nearest first (orange squares on the map):</p><ul class=\"rfil\">" +
        items.map(function (x) { return "<li>" + esc(x.w) + (x.n ? " · " + esc(x.n) : "") + " · " + esc(Math.round(x.d)) + " km · grid " + esc(grid(x.la, x.lo)) + ' · <a href="' + esc(x.u) + '" target="_blank" rel="noopener noreferrer">OpenStreetMap</a></li>'; }).join("") + "</ul>" :
        '<p class="obs" style="margin:4px 0">No radar structure is mapped within ' + esc(R) + " km. Many are not mapped: look at the aerial photos.</p>") +
        '<p class="obs" style="margin:2px 0;font-size:11px">Possible matches only, never an identification: a mapped radar may not be this transmitter (most radars use other bands). Map data © OpenStreetMap contributors (ODbL).</p>';
    }).catch(function (e) { out.innerHTML = '<p class="obs" style="margin:4px 0">Could not reach OpenStreetMap (' + esc(e.message) + "). Try again later.</p>"; });
  }
  var areaRing = null;
  function showArea(P, R) { /* the dashed ring the area check looks inside, so the aerial view shows where to look */
    if (areaRing) map.removeLayer(areaRing);
    areaRing = L.circle([P.la, P.lo], { pane: "rfipane", radius: R * 1000, color: "#ff9800", weight: 2, dashArray: "6 6", fill: false, interactive: false }).addTo(map);
  }
  function showScan(items) {
    if (!map) return;
    if (!scanGrp) scanGrp = L.layerGroup();
    scanGrp.clearLayers();
    (items || []).forEach(function (x) {
      var m = L.marker([x.la, x.lo], { pane: "rfipane", icon: L.divIcon({ className: "rfisq", iconSize: [12, 12] }), keyboard: false });
      m.rfi = "scan"; m.bindTooltip(esc(x.w) + (x.n ? " · " + esc(x.n) : "") + " (OpenStreetMap)", { direction: "top" }); scanGrp.addLayer(m);
    });
    if (items && items.length && !map.hasLayer(scanGrp)) scanGrp.addTo(map);
    if (!items || !items.length) { if (map.hasLayer(scanGrp)) map.removeLayer(scanGrp); }
  }
  D.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-rfiscan],[data-rfisat]"); if (!b) return;
    var s = siteById(b.getAttribute("data-rfiscan") || b.getAttribute("data-rfisat")); if (!s || !map) return;
    if (b.hasAttribute("data-rfisat")) {
      /* on a phone the report sheet covers the map: close it first (as See on map does), or the switch happens unseen */
      var P = pos(s), R = scanR(s), ph = W.ASAP_PHONE && W.ASAP_PHONE.on && W.ASAP_PHONE.on();
      if (ph) { W.ASAP_PHONE.close(); W.ASAP_PHONE.setSheet("bar"); }
      map.closePopup();
      if (W.OSAP_BASEMAP) W.OSAP_BASEMAP.set("sat");
      setTimeout(function () {
        map.invalidateSize();
        showArea(P, R);
        /* close enough for the imagery to show buildings, with the search ring in view where it is small */
        map.setView([P.la, P.lo], Math.max(map.getZoom(), R <= 8 ? 13 : 12), { animate: false });
      }, ph ? 80 : 0);
      return;
    }
    var box = b.closest(".rfipop"), out = box && box.querySelector(".rfiscanout");
    if (out) scan(s, out);
  });
  /* proof-v1 (tools/rfi_proof.mjs): each rebuild replays a known weather radar's frozen passes through the live rules */
  function proofText(p) {
    if (!p || (p.st !== "fired" && p.st !== "FAILED")) return "";
    var d = p.last ? esc(day(p.last)) : "never";
    return p.st === "fired" ? " Last proved able to fire on " + d + ": a known weather radar's saved passes still raise a marker." :
      ' <b style="color:#c62828">Self-test failed:</b> a known weather radar\'s saved passes no longer raise a marker (last proved ' + d + "), so real emitters may be missing.";
  }
  function status() {
    if (!st.on) return "Off. Switch on to load.";
    if (ERR && !DATA) return "Could not load the file (" + esc(ERR) + ").";
    if (!DATA) return "Loading…";
    var b = Date.parse(DATA.built), old = Date.now() - b > STALE, k = DATA.counts || {}, w = DATA.window || {};
    var fill = w.complete ? "" : " Still filling the 90 days: passes back to " + esc(day(w.oldest)) + " so far.";
    return (old ? '<b style="color:#c62828">Stale: not rebuilt since.</b> ' : "") + "Rebuilt " + esc(zt(b)) + " (" + esc(ago(b)) + ") from " +
      esc((k.scenes || 0).toLocaleString("en-US")) + " passes, " + esc(day(w.oldest)) + " to " + esc(day(w.newest)) + ". " +
      "<b>" + esc(k.sites || 0) + "</b> possible emitters" + (k.new ? ", " + esc(k.new) + " new" : "") + (k.back ? ", " + esc(k.back) + " active again" : "") + (k.quiet ? ", " + esc(k.quiet) + " quiet lately" : "") + "." +
      (w.holes && w.holes.length ? " Sentinel-1 data still missing on " + esc(w.holes.length) + (w.holes.length === 1 ? " day" : " days") + " (being read again)." : "") +
      (k.fixed ? " " + esc(k.fixed) + " triangulated from crossing passes." : "") +
      (k.conf ? " Confidence: " + esc(k.conf.high || 0) + " high, " + esc(k.conf.moderate || 0) + " moderate, " + esc(k.conf.low || 0) + " low." : "") +
      proofText(DATA.proof) +
      (st.sea && Array.isArray(DATA.sea) ? " " + esc(seaShown().length) + " heard at sea in the last " + SEA_D + " days (single passes)." : "") + fill +
      (st.lb && NDATA ? " L band (NISAR): <b>" + esc(lbShown().length) + "</b> possible " + (lbShown().length === 1 ? "emitter" : "emitters") + " from " + esc((NDATA.frames || 0).toLocaleString("en-US")) + " passes" + (NDATA.window && !NDATA.window.complete ? ", still filling " + esc(NDATA.window.days) + " days" : "") + "." : st.lb && NERR ? " L band (NISAR): " + esc(NERR) + "." : "") +
      (st.show !== "all" ? " Showing " + esc((DATA.sites || []).filter(shown).length) + " of them." : "") +
      (ERR ? " Last update failed (" + esc(ERR) + "); showing the previous one." : "");
  }
  function panel() {
    var s = D.getElementById("rfi-st");
    if (s) s.innerHTML = status();
    if (W.OSAP_LEGEND) W.OSAP_LEGEND.set("rfi", st.on ? "<h3>Possible radar emitters</h3>" +
      ["recurring", "new", "quiet"].map(function (k) {
        var sh = k === "quiet" ? "background:#fff;border:3px solid " + COL[k] + ";border-radius:50%;box-sizing:border-box" : k === "new" ? "background:" + COL[k] + ";border:3px solid #263238;border-radius:50%;box-sizing:border-box" : "background:" + COL[k] + ";border-radius:50%";
        return '<p class="mlkey" style="margin:2px 0"><span style="' + sh + '"></span>' + esc(NAME[k]) + "</p>";
      }).join("") +
      '<p class="mlkey" style="margin:2px 0"><span style="background:' + COL.recurring + ';border:3px solid #2e7d32;border-radius:50%;box-sizing:border-box"></span>Active again: flagged lately after a quiet spell</p>' +
      (st.cov && DATA && covOk(DATA.cov) ? '<p class="mlkey" style="margin:2px 0"><span style="background:rgba(60,60,60,.42)"></span>Not looked at: no Sentinel-1 pass in 90 days, so nothing there can show</p>' : "") +
      (st.cov && lcov() ? '<p class="mlkey" style="margin:2px 0"><span style="background:repeating-linear-gradient(45deg,rgba(21,101,192,.55) 0 2px,transparent 2px 6px)"></span>L band: fewer than ' + esc(lcov().few) + " NISAR passes so far, too few to judge; a blank there is not a quiet area</p>" : "") +
      (st.sea ? '<p class="mlkey" style="margin:2px 0"><span class="rfisea" style="display:inline-block;width:16px;height:16px;position:relative;vertical-align:middle;margin-right:6px"><span style="width:10px;height:10px"></span></span>Heard at sea: one pass over open water, last ' + SEA_D + " days</p>" : "") +
      (st.lb ? '<p class="mlkey" style="margin:2px 0"><span class="rfilb" style="display:inline-block;width:16px;height:16px;position:relative;vertical-align:middle;margin-right:6px"><span style="width:11px;height:11px"></span></span>Possible L-band emitter (NISAR, about 1.2 to 1.3 GHz); pale: heard on fewer than 4 days, unconfirmed</p>' : "") +
      '<p class="mlkey" style="margin:2px 0">Paler dot: low confidence (tap for why). Zoom in for where it can be: a solid dot in a solid ellipse where passes crossed (tap the dot for their lines). Where they did not, there is no point: a dashed outline shows where it can be, with a hollow dashed ring to tap. About 5.38 to 5.43 GHz only.</p>' : "");
  }
  function load(force) {
    if (busy || !st.on) return; busy = true;
    fetch(URL_, { cache: force ? "no-store" : "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 404 ? "not published yet" : "HTTP " + r.status); return r.json();
    }).then(function (j) {
      if (!j || j.schema !== "osap-rfi/1" || !Array.isArray(j.sites)) throw new Error("unexpected file");
      DATA = j; ERR = "";
    }).catch(function (e) { ERR = String((e && e.message) || e); }).then(function () {
      if (!st.lb) return;
      return fetch(URL_N, { cache: force ? "no-store" : "no-cache" }).then(function (r) {
        if (!r.ok) throw new Error(r.status === 404 ? "not published yet" : "HTTP " + r.status); return r.json();
      }).then(function (j) {
        if (!j || j.schema !== "osap-nisar/1" || !Array.isArray(j.sites)) throw new Error("unexpected file");
        NDATA = j; NERR = "";
      }).catch(function (e) { NERR = String((e && e.message) || e); });
    }).then(function () { busy = false; draw(); panel(); });
  }
  function run() {
    if (st.on) {
      if (!map.hasLayer(grp)) grp.addTo(map);
      load();
      if (!timer) timer = setInterval(function () { if (!D.hidden) load(); }, EVERY);
    } else {
      if (map.hasLayer(grp)) map.removeLayer(grp);
      showScan(null); showLines(null); plShow(null); covDraw(); if (areaRing) { map.removeLayer(areaRing); areaRing = null; }
      if (timer) { clearInterval(timer); timer = null; }
    }
    draw(); panel();
  }
  function mount() {
    var home = D.getElementById("ml-infra") || D.getElementById("ml-extra");
    if (!home) return false;
    if (D.getElementById("ml-rfi")) return true;
    var d = D.createElement("div"); d.id = "ml-rfi";
    d.style.cssText = "border-top:1px solid var(--line,#ddd);margin-top:6px;padding-top:4px";
    d.innerHTML = '<label class="mlrow"><input type="checkbox" data-rfi="on"' + (st.on ? " checked" : "") + '><span><b>Possible radar emitters (C band Sentinel-1 + L band NISAR)</b><i>Places where radar satellites keep hearing a ground transmitter in their own band, pass after pass: Sentinel-1 at about 5.4 GHz (C band, last 90 days, purple dots) and NISAR at about 1.2 to 1.3 GHz (L band, last 48 days, blue squares). Rebuilt every few hours from free Copernicus and NASA data</i></span></label>' +
      '<div class="rfictl"><label>Bands <select id="rfi-band" aria-label="Which radar bands to show"><option value="both">C band and L band</option><option value="c">C band only (Sentinel-1, about 5.4 GHz)</option><option value="l">L band only (NISAR, about 1.2 to 1.3 GHz)</option></select></label></div>' +
      '<div class="rfictl"><label>Show <select id="rfi-show" aria-label="Which possible emitters to show"><option value="all">All possible emitters</option><option value="mod">Moderate or high confidence</option><option value="high">High confidence only</option><option value="half">Flagged on half the passes or more</option><option value="change">Only changes: new, active again, quiet lately</option></select></label></div>' +
      '<label class="mlrow rfictl" style="margin-left:22px"><input type="checkbox" data-rfi="cov"' + (st.cov ? " checked" : "") + '><span>Shade where Sentinel-1 never looked<i>Grey: no Sentinel-1 pass in the last 90 days, so no radar there could be heard (open ocean, many islands). Lighter: fewer than 3 passes. Blue hatch: too few NISAR L-band passes to judge</i></span></label>' +
      '<label class="mlrow rfictl" style="margin-left:22px"><input type="checkbox" data-rfi="sea"' + (st.sea ? " checked" : "") + '><span>Also show radar heard at sea<i>Single passes over open water, last ' + SEA_D + ' days, with a check against ship positions (AIS)</i></span></label>' +
      (W.OSAP_TERRAIN_LAYERS ? '<label class="mlrow rfictl" style="margin-left:22px"><input type="checkbox" data-rfi="terrain"' + (terrainOn() ? " checked" : "") + '><span>Terrain under the radar layer<i>Elevation colors and contour lines (the Terrain layers), so high ground, valleys and likely radar spots read at a glance. Blind spots: Radar coverage from here</i></span></label>' : "") +
      '<p class="mlkey" id="rfi-st"></p>' +
      '<p class="mlkey">A single flag is common and never shown: a marker needs flags on at least 3 passes on 3 days, and on at least 35% of the passes that listened.</p>' +
      '<p class="mlkey">' + esc(LIMIT) + " A possible emitter, not an identification.</p>";
    home.hidden = false;
    home.appendChild(d);
    d.querySelector("#rfi-show").value = st.show; d.querySelector("#rfi-band").value = st.band;
    d.addEventListener("change", function (e) {
      var t = e.target;
      if (t.dataset && t.dataset.rfi === "on") { st.on = t.checked; save(); run(); }
      else if (t.id === "rfi-show") { st.show = t.value; save(); draw(); panel(); }
      else if (t.dataset && t.dataset.rfi === "sea") { st.sea = t.checked; save(); draw(); panel(); }
      else if (t.dataset && t.dataset.rfi === "cov") { st.cov = t.checked; save(); draw(); panel(); }
      else if (t.dataset && t.dataset.rfi === "terrain") { var TL = W.OSAP_TERRAIN_LAYERS; if (TL) { TL.set("tint", t.checked); TL.set("contour", t.checked); } }
      else if (t.id === "rfi-band") { st.band = t.value; st.lb = st.band !== "c"; save(); if (st.lb && !NDATA) load(true); draw(); panel(); }
    });
    panel();
    return true;
  }
  function start(n) {
    map = W.__asapMap;
    if (!map || !W.L || !mount()) { if (n < 160) setTimeout(function () { start(n + 1); }, 250); return; }
    var css = D.createElement("style");
    css.textContent = "#ml-rfi .rfictl{margin:2px 0 4px 22px}#ml-rfi select{font:inherit;font-size:16px;min-height:40px;max-width:100%;padding:4px 6px;border:1px solid var(--line,#ccc);border-radius:6px;background:var(--surface,#fff);color:var(--ink,inherit);margin-left:6px}" +
      "@media (min-width:700px) and (pointer:fine){#ml-rfi select{font-size:13px;min-height:30px}}.rfipop .rfitag{font-size:11px;opacity:.8;white-space:nowrap}.rfipop .rfiact{display:block;width:100%;height:22px;margin:2px 0 0}.rfipop .rfiaxis{display:flex;justify-content:space-between;margin:0;font-size:11px;opacity:.75}.rfipop .rfil{margin:2px 0 6px;padding-left:18px;font-size:12px}.rfipop .rfil li{margin:2px 0;overflow-wrap:anywhere}.rfipop .rficf{list-style:none;padding-left:4px}.rfipop .rficf li>span{display:inline-block;width:12px;font-weight:700}.rfipop .rfirc{font:inherit;font-size:12.5px;min-height:32px;padding:3px 10px;border:1px solid #0b7285;border-radius:5px;background:#0b7285;color:#fff;cursor:pointer}" +
      ".rfisea{background:none;border:0}.rfisea span{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) rotate(45deg);background:#00838f;border:2px solid #fff;box-shadow:0 0 0 1px #004d55;box-sizing:border-box}" +
      ".rfipop .rfibtn{font:inherit;font-size:12.5px;min-height:32px;padding:3px 10px;margin:2px 4px 2px 0;border:1px solid #0b7285;border-radius:5px;background:var(--surface,#fff);color:#0b7285;cursor:pointer}" +
      ".rfilb{background:none;border:0}.rfilbw span{opacity:.5}.rfilb span{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#1565c0;border:2px solid #fff;box-shadow:0 0 0 1px #0d47a1;box-sizing:border-box}" +
      ".rfisq{background:#ef6c00;border:2px solid #fff;box-shadow:0 0 0 1px #5d4037;box-sizing:border-box}";
    D.head.appendChild(css);
    if (!map.getPane("rfipane")) { map.createPane("rfipane"); map.getPane("rfipane").style.zIndex = 654; }
    grp = L.layerGroup();
    /* one canvas for the few thousand markers worldwide (SVG nodes would slow the map) */
    rend = L.canvas({ pane: "rfipane", padding: 0.3 });
    function zb() { var z = map.getZoom(); return z < 5 ? 0 : z < AREA_Z ? 1 : 2; }
    var wasZ = zb();
    map.on("zoomend", function () { var z = zb(); if (z !== wasZ) { wasZ = z; if (st.on) draw(); } });
    D.addEventListener("visibilitychange", function () { if (!D.hidden && st.on) load(); });
    if (st.on) run(); else panel();
  }
  W.OSAP_RFI = {
    on: function () { return st.on; },
    set: function (b) { st.on = !!b; save(); var c = D.querySelector('#ml-rfi [data-rfi="on"]'); if (c) c.checked = st.on; if (map) run(); },
    data: function () { return DATA; },
    passLines: function (id) { if (id === null) { plShow(null); return null; } if (id) plShow(siteById(id)); return PL.s ? { id: PL.s.id, k: PL.k, n: PL.s.pl.length, drawn: PL.grp ? PL.grp.getLayers().filter(function (l) { return l.rfi === "pl" && l.getLatLngs; }).length : 0, playing: !!PL.timer, agree: PL.agree ? { looks: PL.agree.looks, of: PL.agree.of, km2: PL.agree.km2, ang: PL.agree.ang, spread: PL.agree.spread, outside: PL.agree.outside } : null } : null; },
    lband: function () { return NDATA; },
    warZone: function () { return (DATA && DATA.warzone) || null; },
    layer: function () { return grp; },
    load: function () { load(true); },
    /* for the Details panel (assets/osap-radarhub.js): the status line, the sites drawn now inside a map box, and a site opened by id */
    summary: function () { return status(); },
    list: function (bb) {
      if (!st.on) return [];
      var out = [], inB = function (la, lo) { return !bb || bb.contains([la, lo]); };
      if (DATA && st.band !== "l") (DATA.sites || []).forEach(function (s) {
        if (!isFinite(s.la) || !isFinite(s.lo) || !COL[s.st] || !shown(s)) return;
        var P = pos(s); if (!inB(P.la, P.lo)) return;
        out.push({ id: s.id, band: "C", la: P.la, lo: P.lo, g: (s.cf && s.cf.g) || "", st: s.back ? "back" : s.st, hits: s.hits, looks: s.looks, last: s.last, fix: !!s.fix,
          label: (s.back ? "Active again" : s.st === "new" ? "New" : s.st === "quiet" ? "Quiet lately" : "Recurring") + (s.cf && GRADE[s.cf.g] ? ", " + GRADE[s.cf.g].toLowerCase() + " confidence" : "") + (s.fix ? ", triangulated" : "") });
      });
      lbShown().forEach(function (s) {
        if (!inB(s.la, s.lo)) return;
        out.push({ id: s.id, band: "L", la: s.la, lo: s.lo, g: s.g === 1 ? "stronger" : s.g === 0 ? "weaker" : "", st: "", hits: s.hits, looks: s.looks, last: s.last, fix: false,
          label: "L band, about " + ghz(s.mhz) + (s.g === 1 ? ", stronger" : s.g === 0 ? ", weaker" : "") });
      });
      return out;
    },
    openSite: function (id) {
      var s = siteById(id); if (!s || !map || !grp) return false;
      var P = pos(s);
      map.setView([P.la, P.lo], Math.max(map.getZoom(), AREA_Z));
      /* the markers are drawn again when the zoom band changes, so the pop-up is opened on the marker drawn after the move */
      setTimeout(function () { grp.eachLayer(function (l) { if (l.site === id && l.openPopup && l.getPopup && l.getPopup()) l.openPopup(); }); }, 350);
      return true;
    },
  };
  start(0);
})();
