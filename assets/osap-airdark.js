/* AXIOM OSAP · Aircraft gone quiet mid-flight near hot spots (Map overlays > Live aircraft > "Aircraft gone quiet mid-flight").
   - Data: dark.json on the repository's live-air branch, written by every live air traffic sweep (tools/refresh_air.mjs, about
     every five minutes) from what the sweep already collects; read from raw.githubusercontent.com (served for up to five minutes).
   - Rules "airdark-v3" (tools/airdark_lib.mjs; v2 15 Dec 2026 fixed the coverage test that kept v1 from ever flagging; v3 16 Dec 2026 replaced "25 nm from any airfield" with a possibly-landing test so stops at cruise over land can be flagged): in 10 fixed hot-spot boxes, an aircraft that was broadcasting its own ADS-B
     position regularly (3+ positions over 10+ min), airborne at 8,000 ft or more and 150 kt or more, not possibly landing
     (not descending with an airport within reach, not below 15,000 ft within 12 nm of a large or medium airport), that two or more sweeps asked about and did not hear for 10 minutes or more, while receivers there were hearing
     other aircraft at its last position and where it would be at its last course and speed. Heard again: "reappeared", with
     the gap and the distance. Kept 24 hours. After a flag the sweep asks a source about that one aircraft: "still transmitting,
     no position" (or "GPS lost") means it lost its position, it did not go silent; "no receiver hears it" means silent there.
     Receiver gaps: 1-degree cells in the boxes where the last sweep heard too few other aircraft to test (grey on the map); a
     flag whose dead-reckoned position now lies in one says so ("now in a receiver gap").
   - What it is not: proof of anything. Transponders are switched off or set to stop broadcasting lawfully (routine for many
     military and state flights), they fail, aircraft drop below receivers' line of sight or land at unlisted strips, volunteer
     receivers drop out. Registrations are not shown; call sign and type are as broadcast. The picture is of the type only, for
     the same reason (OSAP_CRAFTPIC in assets/osap-traffic.js; the request names the type and nothing else).
   - Export for a deep dive (owner deep dives, owner 15 Dec 2026): the latest file plus dark-history.json, seven days of flags
     and one line per sweep, both through the locked path, saved as one JSON by this browser.
   - Licence: adsb.fi (its own terms, NC) and adsb.lol (ODbL 1.0), as for All air traffic.
   - Choice kept in this browser only (localStorage "osap-airdark"). Nothing is fetched until switched on.
   API: window.OSAP_AIRDARK { on(), set(bool), data(), layer(), load() } */
(function () {
  "use strict";
  var W = window, D = document;
  var PROOF_URL = "locked/live-air/dark-proof.json", PROOF = null;
  var URL_ = "locked/live-air/dark.json", LSK = "osap-airdark", EVERY = 5 * 60e3, STALE = 45 * 60e3;
  var COL = { quiet: "#ef6c00", back: "#6a1b9a", box: "#00838f", trail: "#1565c0", gap: "#757575", area: "#c2185b" };
  // assessment (tools/airdark_assess.mjs): each test is another explanation, ruled out or not
  var TESTS = [["cov", "A receiver gap"], ["still", "Still transmitting, only its position lost (GPS)"], ["shared", "Something that hit several aircraft at once"],
    ["hot", "A spot where aircraft often go quiet"], ["gnss", "GPS interference measured there"], ["phase", "Landing"], ["back", "Did not keep flying (landed, or not the same aircraft)"]];
  var STW = { pass: "ruled out", fail: "fits", unknown: "not known yet" };
  var st = { on: false }, DATA = null, ERR = "", map = null, grp = null, one = null, SEL = "", CROWD = 0, timer = null, busy = false;
  try { var v = JSON.parse(localStorage.getItem(LSK) || "null"); if (v) st.on = v.on === true; } catch (e) {}
  function save() { try { localStorage.setItem(LSK, JSON.stringify(st)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function zt(ms) { return W.OSAP_TIME && W.OSAP_TIME.dualT ? W.OSAP_TIME.dualT(ms, { date: true }) : new Date(ms).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function ago(ms) { var m = Math.max(0, Math.round((Date.now() - ms) / 60e3)); return m < 1 ? "under a minute ago" : m < 60 ? m + " min ago" : Math.floor(m / 60) + " h" + (m % 60 ? " " + m % 60 + " min" : "") + " ago"; }
  function num(x) { return typeof x === "number" && isFinite(x); }
  function ll(la, lo) { var g = ""; try { g = W.MGRS_OF ? W.MGRS_OF(la, lo) : ""; } catch (e) {} return esc((+la).toFixed(3) + ", " + (+lo).toFixed(3)) + (g ? " · MGRS " + esc(g) : ""); }
  function boxName(id) { var b = DATA && (DATA.boxes || []).filter(function (x) { return x.id === id; })[0]; return b ? b.name : id; }
  function trackLink(e) {
    var s = DATA && (DATA.sources || [])[e.src]; if (!s || !s.track || !/^[0-9a-f]{6}$/.test(e.hex)) return "";
    return '<a href="' + esc(String(s.track).replace("{hex}", e.hex)) + '" target="_blank" rel="noopener noreferrer">Track on ' + esc(s.name) + "</a>";
  }
  function name(e) { return (e.cs ? esc(e.cs) : "ICAO " + esc(String(e.hex).toUpperCase())) + (e.type ? " · " + esc(e.desc || e.type) : "") + (e.mil ? " · military (aggregator list)" : ""); }
  function credit() {
    return "Source: positions broadcast by the aircraft (ADS-B), passed on by volunteer receivers: " + (DATA && DATA.sources || []).map(function (s) {
      return '<a href="' + esc(s.site) + '" target="_blank" rel="noopener noreferrer">' + esc(s.name) + "</a> (" + esc(s.licence) + (s.nc ? ", NC" : "") + ")"; }).join(", ") + ". Airfields: OurAirports (public domain).";
  }
  function chkLine(e) {
    var c = e.chk, c0 = e.chk0; if (!c) return "";
    var src = DATA && (DATA.sources || [])[c.src], by = src ? " (" + esc(src.name) + ")" : "", when = esc(zt(c.t * 1000).replace(/^\d+ \w+ \d+ /, ""));
    var txt = c.state === "silent" ? "<b>No receiver hears it</b> at " + when + by + ": silent there, or beyond the receivers." :
      c.state === "gps_lost" ? "<b>Still transmitting, no position</b> at " + when + by + ": the receivers mark its GPS lost at " + esc(zt(c.gps_lost_t * 1000).replace(/^\d+ \w+ \d+ /, "")) + ". It lost its position; it did not go silent." :
      c.state === "no_position" ? "<b>Still transmitting, no position</b> at " + when + by + (num(c.alt) ? ", " + esc(c.alt.toLocaleString("en-US")) + " ft" : "") + (num(c.nac_p) ? ", position accuracy NACp " + esc(c.nac_p) : "") + ". It lost its position; it did not go silent." :
      c.state === "ground" ? "<b>Reports being on the ground</b> at " + when + by + "." :
      c.state === "position" ? "<b>Heard with a position again</b> at " + when + by + "." : "";
    if (c0 && c0 !== c && c.state !== c0.state) txt += " Earlier, at " + esc(zt(c0.t * 1000).replace(/^\d+ \w+ \d+ /, "")) + ": still transmitting without a position.";
    return txt ? '<p class="obs adgap" style="margin:4px 0"><span class="adk">Checked</span> ' + txt + "</p>" : "";
  }
  function asLine(e) {
    var a = e.assess; if (!a || !a.tests) return "";
    var rows = TESTS.map(function (k) {
      var t = a.tests[k[0]]; if (!Array.isArray(t)) return "";
      var w = k[0] === "back" ? (t[0] === "pass" ? "ruled out" : t[0] === "fail" ? "fits" : "not known yet") : STW[t[0]] || t[0];
      return "<li><b>" + esc(k[1]) + ":</b> " + esc(w) + " <span style=\"color:var(--muted,#56626f)\">(" + esc(t[1]) + ")</span></li>";
    }).join("");
    var ar = a.area, al = !ar ? "" : ar.kind === "corridor" ? "Area while quiet (pink): within " + esc(ar.likely_half_nm) + " nm either side of the straight line (solid; it held the real path about 9 times in 10 when tested on 10,241 gaps cut out of real flights), and within " + esc(ar.half_width_nm) + " nm (dashed; held it 99 times in 100)." :
      "Likely area while quiet (pink): within " + esc(ar.radius_nm) + " nm of its last position, " + esc(ar.deg) + "° either side of its last track, at " + esc(ar.k) + " times its speed. It grows until it is heard again.";
    return '<div class="adas"><p style="margin:4px 0"><span class="adk">Proposed grade</span> <b>' + esc(a.grade) + "</b> that it stopped transmitting, after " + esc(a.quiet_min) + " min quiet. A proposal only: it becomes final only by your decision, and it never proves why.</p>" +
      '<ul style="margin:2px 0 4px 16px;padding:0;font-size:12px">' + rows + "</ul>" +
      (a.extras && a.extras.length ? '<p style="margin:2px 0;font-size:12px"><span class="adk">Also</span> ' + esc(a.extras.join("; ")) + ".</p>" : "") +
      (al ? '<p style="margin:2px 0;font-size:12px">' + al + "</p>" : "") + "</div>";
  }
  function pop(e) {
    var last = e.last_t * 1000, b = e.back, quietMin = Math.round(((b ? b.t : Date.now() / 1000) - e.last_t) / 60);
    // Title in the text colour with a ring that matches the map marker: the marker colours read at under 3:1 as text
    // (orange on light, purple on dark). The gap comes first, then where it was last heard, then the guess.
    return '<div class="pop adpop"><b class="adh"><span class="adsw" style="border-color:' + (b ? COL.back : COL.quiet) + '"></span>' + (b ? "Reappeared after going quiet: " : "Gone quiet mid-flight: ") + name(e) + "</b>" + (W.OSAP_CRAFTPIC ? W.OSAP_CRAFTPIC.slot({ type: e.type }) : "") +
      '<p class="obs adgap">' + (b ? "<b>Heard again after " + esc(b.gap_min) + " min</b>, " + esc(b.nm) + " nm away (" + esc(ago(b.t * 1000)) + ")" :
        "<b>Not heard for " + esc(quietMin) + " min</b> by " + esc(e.misses) + " sweeps that asked the receivers there") + "</p>" +
      '<p class="obs" style="margin:4px 0"><span class="adk">Last heard</span> ' + esc(zt(last)) + " (" + esc(ago(last)) + ") at " + ll(e.lat, e.lon) + "<br>" +
      '<span class="adk">Then</span> ' + esc(num(e.alt) ? e.alt.toLocaleString("en-US") : e.alt) + " ft, " + esc(e.gs) + " kt, track " + esc(Math.round(e.trk)) + "°" + (e.sqk ? ", squawk " + esc(e.sqk) : "") + ", " + esc(e.field_nm) + " nm from the nearest airfield<br>" +
      (b ? '<span class="adk">Heard again at</span> ' + ll(b.lat, b.lon) + "<br>" :
        (Array.isArray(e.dr) ? '<span class="adk">Guess</span> at its last course and speed it would be near ' + ll(e.dr[0], e.dr[1]) + " (dead reckoning, a guess, dashed line)<br>" : "")) +
      '<span class="adk">Area</span> ' + esc(boxName(e.box)) + ". Receivers were hearing other aircraft at its last position and along that line." +
      (!b && e.dr_heard === false ? " <b>At the last sweep they were not hearing other aircraft where it would be now</b> (grey: a receiver gap), so not hearing it there says little." : "") +
      (Array.isArray(e.dep) && e.dep[0] ? '<br><span class="adk">Left from</span> near ' + esc(e.dep[1] || e.dep[0]) + " (" + esc(e.dep[0]) + ")" : "") + "</p>" + chkLine(e) + asLine(e) + (W.OSAP_ANSWERKEY && W.OSAP_ANSWERKEY.line ? W.OSAP_ANSWERKEY.line("air", { hex: e.hex }) : "") + (W.OSAP_MSSCORE && W.OSAP_MSSCORE.lineFor ? W.OSAP_MSSCORE.lineFor("air", e) : "") + (W.OSAP_THINNING && W.OSAP_THINNING.lineFor ? W.OSAP_THINNING.lineFor("air", e.box) : "") + (W.OSAP_EXERCUES && W.OSAP_EXERCUES.lineFor ? W.OSAP_EXERCUES.lineFor("air", e) : "") + (W.OSAP_TIPCUE && W.OSAP_TIPCUE.html ? W.OSAP_TIPCUE.html(e, "air") : "") + (W.OSAP_JAMLOC && W.OSAP_JAMLOC.lineFor ? W.OSAP_JAMLOC.lineFor("air", e) : "") + (W.OSAP_TIPCUE && W.OSAP_TIPCUE.html ? W.OSAP_TIPCUE.html(e, "air") : "") + (W.OSAP_JAMLOC && W.OSAP_JAMLOC.lineFor ? W.OSAP_JAMLOC.lineFor("air", e) : "") + (W.OSAP_DARKFLEET && W.OSAP_DARKFLEET.popButton ? W.OSAP_DARKFLEET.popButton(e, "air") : "") +
      '<p class="obs" style="margin:4px 0;font-size:11px">Possible reasons, not ranked: ' + esc((DATA && DATA.reasons || []).join("; ")) + ". None of them is proof of anything.</p>" +
      '<p class="obs" style="margin:4px 0;font-size:11px">' + trackLink(e) + (trackLink(e) ? " · " : "") + credit() + " Rules " + esc(DATA && DATA.rules) + ".</p></div>";
  }
  function draw() {
    if (!grp) return;
    grp.clearLayers();
    if (!st.on || !DATA) return;
    (DATA.boxes || []).forEach(function (b) {
      if (!Array.isArray(b.bbox) || b.bbox.length !== 4) return;
      var r = L.rectangle([[b.bbox[1], b.bbox[0]], [b.bbox[3], b.bbox[2]]], { pane: "airdarkpane", color: COL.box, weight: 1.2, dashArray: "5 5", fill: false, opacity: 0.7, interactive: false });
      r.ad = "box"; grp.addLayer(r);
    });
    // receiver gaps at the last sweep (cells where the rule could not test anything): grey, under everything else
    (DATA.cells || []).forEach(function (c) {
      if (!Array.isArray(c) || c[3] !== 0 || !num(c[0]) || !num(c[1])) return;
      var g = L.rectangle([[c[0], c[1]], [c[0] + 1, c[1] + 1]], { pane: "airdarkpane", stroke: false, fillColor: COL.gap, fillOpacity: 0.16, interactive: false });
      g.ad = "gap-cell"; grp.addLayer(g);
    });
    // where each could be while quiet: solid shapes in a see-through pane, so any number of overlapping areas stay one pale tint
    var evs = (DATA.events || []).filter(function (e) { return e && num(e.lat) && num(e.lon); }), C = W.OSAP_CROWD;
    evs.forEach(function (e) {
      var a = areas(e), l;
      if (a.poly) { l = L.polygon(a.poly, { pane: "airdarkareapane", stroke: false, fillColor: COL.area, fillOpacity: 1, interactive: false }); l.ad = "area-fill"; grp.addLayer(l); }
      if (a.likely) { l = L.polygon(a.likely, { pane: "airdarklikelypane", stroke: false, fillColor: COL.area, fillOpacity: 1, interactive: false }); l.ad = "area-likely-fill"; grp.addLayer(l); }
    });
    // a crowded view groups neighbours under a count and keeps lines and outlines for the aircraft that is open
    var pts = evs.map(function (e) { return { la: e.lat, lo: e.lon, e: e }; }), seen = C.inView(pts);
    CROWD = seen.length > C.LIMIT ? seen.length : 0;
    if (!CROWD) { evs.forEach(function (e) { detail(e, grp); mark(e); }); return; }
    C.groups(pts.filter(function (x) { return x.e.hex !== SEL; })).forEach(function (g) {
      if (g.length === 1) { mark(g[0].e); return; }
      var back = g.filter(function (x) { return x.e.back; }).length, q = g.length - back;
      var m = C.marker(g, "airdarkpane", !back ? COL.quiet : !q ? COL.back : "#475569", g.length + " aircraft here: " + q + " gone quiet, " + back + " heard again. Select to zoom in.");
      m.ad = "group"; m.n = g.length; grp.addLayer(m);
    });
    evs.forEach(function (e) { if (e.hex === SEL) mark(e); });
  }
  function ring(p) { p = (Array.isArray(p) ? p : []).filter(function (q) { return Array.isArray(q) && num(q[0]) && num(q[1]); }); return p.length > 2 ? p : null; }
  function areas(e) { var a = (e.assess && e.assess.area) || {}; return { poly: ring(a.poly), likely: ring(a.likely_poly) }; }
  // one aircraft's area outlines, its flight before and the dashed line to where it would be (or was heard again)
  function detail(e, g) {
    var b = e.back, col = b ? COL.back : COL.quiet, a = areas(e);
    function put(l, k) { l.ad = k; g.addLayer(l); }
    if (a.poly) put(L.polygon(a.poly, { pane: "airdarkpane", color: COL.area, weight: 1.5, dashArray: "3 5", fill: false, interactive: false }), "area");
    if (a.likely) put(L.polygon(a.likely, { pane: "airdarkpane", color: COL.area, weight: 1.5, fill: false, interactive: false }), "area-likely");
    var tr = (Array.isArray(e.trail) ? e.trail : []).filter(function (p) { return Array.isArray(p) && num(p[1]) && num(p[2]); }).map(function (p) { return [p[1], p[2]]; });
    if (tr.length > 1) put(L.polyline(tr, { pane: "airdarkpane", color: COL.trail, weight: 2, opacity: 0.8, interactive: false }), "trail");
    var to = b ? [b.lat, b.lon] : Array.isArray(e.dr) ? e.dr : null;
    if (to && num(to[0]) && num(to[1])) put(L.polyline([[e.lat, e.lon], to], { pane: "airdarkpane", color: col, weight: 2, opacity: 0.85, dashArray: "4 6", interactive: false }), b ? "gap" : "dr");
  }
  function mark(e) {
    var b = e.back, m = L.circleMarker([e.lat, e.lon], { pane: "airdarkpane", radius: 7, color: b ? COL.back : COL.quiet, weight: 3, fillColor: "#fff", fillOpacity: 0.7 });
    m.ad = b ? "back" : "quiet"; m.hex = e.hex; m.ev = e;
    m.bindTooltip((b ? "Reappeared · " : "Gone quiet · ") + esc(e.cs || String(e.hex).toUpperCase()), { direction: "top" });
    m.bindPopup(function () { return pop(e); }, { maxWidth: 330 }); grp.addLayer(m);
  }
  // after a move or zoom: regroup, unless that would pull an open pop-up off the map (then when it closes)
  function moved() {
    if (!st.on || !DATA || !grp) return;
    var p = map._popup; if (p && p.isOpen && p.isOpen() && p._source && grp.hasLayer(p._source)) return;
    draw(); key();
  }
  function status() {
    if (!st.on) return "Off. Switch on to load.";
    if (ERR && !DATA) return "Could not load the file (" + esc(ERR) + ").";
    if (!DATA) return "Loading…";
    var b = Date.parse(DATA.built), old = Date.now() - b > STALE, ev = DATA.events || [];
    var q = ev.filter(function (e) { return !e.back; }).length;
    return (old ? '<b style="color:var(--bad,#b3261e)">Stale: the sweep has not run since.</b> ' : "") + "Swept " + esc(zt(b)) + " (" + esc(ago(b)) + "). In the last 24 h: <b>" + q + "</b> gone quiet, " + (ev.length - q) + " heard again. " +
      esc(DATA.watching || 0) + " being watched now." + (ERR ? " Last update failed (" + esc(ERR) + "); showing the previous one." : "");
  }
  // planted case (tools/airdark_proof.mjs): a recorded flight that really stopped broadcasting, replayed through the live rule
  // by every sweep run; dark-proof.json says when the rule last flagged it. Nothing shown until that file has been published.
  function proofLine() {
    if (!PROOF || PROOF.schema !== "osap-airdark-proof/1") return "";
    var last = Date.parse(PROOF.last_ok), ran = Date.parse(PROOF.ran);
    var when = isFinite(last) ? "<b>Last proved able to fire on " + esc(zt(last)) + "</b>" : "<b>Not yet proved able to fire.</b>";
    var n = Array.isArray(PROOF.cases) ? PROOF.cases.length : 1;
    var why = n > 1 ? " " + n + " recorded flights that stopped broadcasting in covered airspace (" + esc(PROOF.cases.map(function (c) { return c.box; }).join(", ")) + ") are replayed through today's rule each run; if the rule does not flag every one, the job goes red." :
      " A recorded flight that stopped broadcasting in covered airspace is replayed through today's rule each run; if the rule does not flag it, the job goes red.";
    if (PROOF.ok) return when + "." + why;
    return '<b style="color:var(--bad,#b3261e)">The planted case did not fire at ' + esc(isFinite(ran) ? zt(ran) : "the last run") + ": " + esc(PROOF.why || "no flag") +
      ". A quiet map may mean a broken rule, not a quiet sky.</b> " + when + "." + why;
  }
  function list() {
    if (!st.on || !DATA) return "";
    var ev = (DATA.events || []).slice(0, 10);
    if (!ev.length) return '<p class="mlkey">Nothing flagged in the last 24 h.</p>';
    return '<div class="adlist">' + ev.map(function (e) {
      return '<button type="button" data-adgo="' + esc(e.lat + "," + e.lon) + '" data-adhex="' + esc(e.hex) + '"><span class="adsw" style="border-color:' + (e.back ? COL.back : COL.quiet) + '"></span><b>' +
        (e.back ? "Back after " + esc(e.back.gap_min) + " min" : "Quiet since " + esc(zt(e.last_t * 1000).replace(/^\d+ \w+ \d+ /, ""))) + "</b> " + esc(e.cs || String(e.hex).toUpperCase()) + (e.type ? " · " + esc(e.type) : "") + " · " + esc(boxName(e.box)) + (!e.back && e.chk && (e.chk.state === "no_position" || e.chk.state === "gps_lost") ? " · still transmitting, no position" : !e.back && e.chk && e.chk.state === "silent" ? " · no receiver hears it" : "") + (!e.back && e.dr_heard === false ? " · now in a receiver gap" : "") + (e.assess ? " · proposed " + esc(e.assess.grade) : "") + "</button>";
    }).join("") + "</div>";
  }
  function panel() {
    var s = D.getElementById("ad-st"), l = D.getElementById("ad-list");
    if (s) s.innerHTML = status();
    if (l) l.innerHTML = list();
    var pr = D.getElementById("ad-proof");
    if (pr) pr.innerHTML = proofLine();
    if (W.OSAP_DARKFLEET && W.OSAP_DARKFLEET.paint) W.OSAP_DARKFLEET.paint(); // the Dark fleet register (owner only) sits under this list
    key();
  }
  function key() {
    if (W.OSAP_LEGEND) W.OSAP_LEGEND.set("airdark", st.on ? "<h3>Aircraft gone quiet mid-flight</h3>" +
      [[COL.quiet, "Gone quiet (last report; dashed: where it would be)"], [COL.back, "Heard again (dashed: the gap)"], [COL.trail, "Its flight before"], [COL.box, "Hot-spot box (dashed)"], [COL.gap, "Receiver gap at the last sweep (grey: too few other aircraft heard to test)"], [COL.area, "Area while quiet (pink tint, one shade however many overlap; outlines: solid most likely, dashed the furthest it could reach)"]]
        .map(function (r) { return '<p class="mlkey" style="margin:2px 0"><span style="background:' + r[0] + '"></span>' + esc(r[1]) + "</p>"; }).join("") +
      (CROWD ? '<p class="mlkey adcrowd" style="margin:2px 0"><b>Crowded view: ' + CROWD + " aircraft.</b> Neighbors are grouped under a count; lines and outlines show only for the aircraft you open. Zoom in to separate them.</p>" : "") : "");
  }
  function load(force) {
    if (busy || !st.on) return; busy = true;
    fetch(URL_, { cache: force ? "no-store" : "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 404 ? "not published yet" : "HTTP " + r.status); return r.json();
    }).then(function (j) {
      if (!j || j.schema !== "osap-airdark/1" || !Array.isArray(j.events)) throw new Error("unexpected file");
      DATA = j; ERR = "";
    }).catch(function (e) { ERR = String((e && e.message) || e); }).then(function () { busy = false; draw(); panel(); });
    fetch(PROOF_URL, { cache: force ? "no-store" : "no-cache" }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && j.schema === "osap-airdark-proof/1") { PROOF = j; panel(); } }).catch(function () {});
  }
  function run() {
    if (st.on) {
      if (!map.hasLayer(grp)) grp.addTo(map);
      if (!map.hasLayer(one)) one.addTo(map);
      load();
      if (!timer) timer = setInterval(function () { if (!D.hidden) load(); }, EVERY);
    } else {
      if (map.hasLayer(grp)) map.removeLayer(grp);
      one.clearLayers(); SEL = ""; CROWD = 0;
      if (timer) { clearInterval(timer); timer = null; }
    }
    draw(); panel();
  }
  /* One JSON for an owner deep dive: the latest file plus seven days of flags and sweep lines (dark-history.json). Both come
     through the locked path, which opens them on the server only for an account allowed this feature; nothing is stored
     anywhere else, the file is made in this browser and saved by it. */
  function exportFile(btn) {
    var s = D.getElementById("ad-exst"); btn.disabled = true; if (s) s.textContent = "Preparing…";
    var get = function (u) { return fetch(u, { cache: "no-store", credentials: "same-origin" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }); };
    Promise.all([get(URL_), get(URL_.replace(/dark\.json$/, "dark-history.json"))]).then(function (a) {
      var now = new Date(), name = "osap-airdark-export-" + now.toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-") + "Z.json";
      var out = { schema: "osap-airdark-export/1", exported: now.toISOString(), note: "Owner-only (locked). Aircraft gone quiet: the latest file and seven days of flags and sweep lines. Reported positions, not verified; going quiet is not proof of anything. Registrations are not included.", latest: a[0], history: a[1] };
      var url = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: "application/json" })), l = D.createElement("a");
      l.href = url; l.download = name; D.body.appendChild(l); l.click(); l.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      if (s) s.textContent = "Saved " + name + " (" + Object.keys(a[1].events || {}).length + " flags, " + (a[1].sweeps || []).length + " sweeps).";
    }).catch(function (e) { var m = String((e && e.message) || e); if (s) s.textContent = /404/.test(m) ? "The export is for the owner account only." : "Could not export (" + m + ")."; }).then(function () { btn.disabled = false; });
  }
  function mount() {
    var air = D.getElementById("ml-air");
    if (!air) return false;
    if (D.getElementById("ml-airdark")) return true;
    var d = D.createElement("div"); d.id = "ml-airdark";
    d.style.cssText = "border-top:1px solid var(--line,#ddd);margin-top:6px;padding-top:4px";
    d.innerHTML = '<label class="mlrow"><input type="checkbox" data-airdark="on"' + (st.on ? " checked" : "") + '><span><b>Aircraft gone quiet mid-flight</b><i>Aircraft that stopped broadcasting their position in flight at 10 hot spots while receivers there still heard others. Checked every five minutes.</i></span></label>' +
      '<p class="mlkey" id="ad-st"></p><div id="ad-list"></div><p class="mlkey" id="ad-proof"></p>' +
      '<p class="mlkey"><button type="button" class="btn" data-adexport="1" style="min-height:44px">Export for a deep dive</button> <span id="ad-exst" role="status"></span></p>' +
      '<p class="mlkey">Flagged when an aircraft that was broadcasting regularly, at 8,000 ft or more and 150 kt or more, and not possibly landing (descending with an airport within reach, or below 15,000 ft within 12 nm of a large or medium airport), is not heard for 10 minutes by two or more sweeps that asked the receivers where it was and where it would be. Going quiet is not proof of anything: many military and state aircraft fly with position broadcasts off as a matter of routine, transponders fail, receivers drop out. Registrations are not shown.</p>';
    air.appendChild(d);
    d.addEventListener("change", function (e) { var t = e.target; if (t.dataset && t.dataset.airdark === "on") { st.on = t.checked; save(); run(); } });
    d.addEventListener("click", function (e) {
      var x = e.target.closest && e.target.closest("[data-adexport]"); if (x) { exportFile(x); return; }
      var b = e.target.closest && e.target.closest("[data-adgo]"); if (!b || !map) return;
      var p = b.getAttribute("data-adgo").split(",").map(Number); if (!(p.length === 2 && isFinite(p[0]) && isFinite(p[1]))) return;
      map.setView(p, Math.max(map.getZoom(), 7));
      SEL = b.getAttribute("data-adhex"); draw(); // out of its group, so its pop-up can open
      var hx = SEL, hit = grp && grp.getLayers().filter(function (l) { return (l.ad === "quiet" || l.ad === "back") && l.hex === hx; });
      if (hit && hit.length) hit[0].openPopup();
    });
    panel();
    return true;
  }
  function start(n) {
    map = W.__asapMap;
    if (!map || !W.L || !mount()) { if (n < 160) setTimeout(function () { start(n + 1); }, 250); return; }
    var css = D.createElement("style");
    css.textContent = "#ml-airdark .adlist{display:flex;flex-direction:column;gap:2px;margin:2px 0 4px 22px}" +
      "#ml-airdark .adlist button{font:inherit;font-size:12px;text-align:left;padding:6px 8px;min-height:36px;border:1px solid var(--line,#ddd);border-radius:6px;background:var(--surface,#fff);color:var(--ink,inherit);cursor:pointer}" +
      "#ml-airdark .adlist button:hover{border-color:var(--accent,#1d5a86)}#ml-airdark .adlist button:focus-visible{outline:2px solid var(--accent,#1d5a86);outline-offset:1px}" +
      "#ml-airdark .adsw,.adpop .adsw{display:inline-block;width:9px;height:9px;border:2px solid;border-radius:50%;margin-right:5px;vertical-align:-1px;background:#fff}" +
      ".adpop .adh{color:var(--ink,inherit)}.adpop .adgap{margin:4px 0;font-size:14px}.adpop .adk{color:var(--muted,#56626f);font-weight:600}" +
      "@media (pointer:coarse){#ml-airdark .adlist button{min-height:44px}}";
    D.head.appendChild(css);
    if (!map.getPane("airdarkpane")) { map.createPane("airdarkpane"); map.getPane("airdarkpane").style.zIndex = 666; }
    W.OSAP_CROWD.tint("airdarkareapane", 663, 0.07); W.OSAP_CROWD.tint("airdarklikelypane", 664, 0.1);
    grp = L.layerGroup(); one = L.layerGroup();
    // the opened aircraft keeps its lines and outlines until another map item is opened (pop-ups move into the Details panel)
    map.on("popupopen", function (e) { var x = e.popup && e.popup._source; one.clearLayers(); SEL = ""; if (st.on && x && x.ev && x.hex && grp.hasLayer(x)) { SEL = x.hex; detail(x.ev, one); } });
    map.on("moveend popupclose", function () { setTimeout(moved, 0); });
    D.addEventListener("visibilitychange", function () { if (!D.hidden && st.on) load(); });
    if (st.on) run(); else panel();
  }
  W.OSAP_AIRDARK = {
    on: function () { return st.on; },
    set: function (b) { st.on = !!b; save(); var c = D.querySelector('#ml-airdark [data-airdark="on"]'); if (c) c.checked = st.on; if (map) run(); },
    data: function () { return DATA; },
    layer: function () { return grp; },
    load: function () { load(true); },
  };
  start(0);
})();
