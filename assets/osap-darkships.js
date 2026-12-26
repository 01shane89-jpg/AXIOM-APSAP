/* AXIOM OSAP · Ships gone quiet near chokepoints (Map overlays > Ships > "Ships gone quiet near chokepoints (AIS gaps)").
   - Data: darkships.json on the repository's live-ais branch, written every five minutes by tools/refresh_darkships.mjs
     (.github/workflows/refresh-darkships.yml), read from raw.githubusercontent.com (served for up to five minutes).
   - Rules "dark-v1" candidates (tools/darkships_lib.mjs, now "dark-v2"): at the chokepoint boxes (tools/darkships_lib.mjs BOXES), a ship that was transmitting regularly (3+ reports over
     30+ minutes), under way (3 kn or more, not at anchor or moored), stops being heard for 3 to 48 hours while receivers still
     hear other ships where it was and along its dead-reckoned track. Also, for 72 hours: quiet ships heard again ("reappeared",
     with the gap and the distance), and two reports from one MMSI a ship could not sail between (over 60 kn, "position jump").
   - What it is not: proof of anything. AIS can be switched off lawfully (in war-risk areas ships are told to consider it), a
     set can fail, a receiver can drop it. A jump can be spoofing, two ships sharing an MMSI or a bad fix. No satellite AIS:
     where no receiver hears anyone (shown grey) there is no data, not no ships. Sailing and pleasure craft are never shown.
   - dark-v2 (15 Dec 2026): a candidate is listed only when no ordinary reason fits (identity messages still arriving, heard
     elsewhere, doubtful positions, a learned port or anchorage, a course off known water); those are counted, not drawn. A quiet
     ship carries a switch-off grade (dkgrade-v1, a PROPOSAL with its reasons, never final) and the area it could be in while dark
     (darea-v1, shaded cells); a reappearance carries both in its pop-up.
   - Routes ("track-v1"): tapping a quiet ship, a jump or a reappearance draws the positions it was heard at in that chokepoint
     over the 6 h before (blue) and, for a reappearance or jump, for 6 h after (green): real reports joined by straight lines,
     not a measured route, and never drawn for the gap itself, only a dashed join. It stays while the item sits in the Details
     panel; "Hide route", another map item or switching off clears it.
   - Sanctions: a ship whose IMO (or, weaker, MMSI) is on the US Treasury OFAC SDN list gets a dark ring and a line saying so;
     a listed number, never a finding about the voyage.
   - Sources (tools/ais_sources.mjs, OSAP's own data path, 13 Dec 2026): Fintraffic Digitraffic (CC BY 4.0), AISHub (members'
     terms, commercial use with credit) once OSAP's receiver earns a key, Open Waters AIS in the free version only (personal use).
     Each box says which sources heard it; a chokepoint no usable source covers says so (hatched grey), never a 0. OFAC: public domain.
   - Planted case (16 Dec 2026): every run replays recorded traffic with one ship's reports removed; the status line says when
     the rule last proved able to fire, or in red that it did not.
   - Choice kept in this browser only (localStorage "osap-dark"). Nothing is fetched until switched on.
   API: window.OSAP_DARK { on(), set(bool), data(), layer(), route(), load() } */
(function () {
  "use strict";
  var W = window, D = document;
  var URL_ = "locked/live-ais/darkships.json", LSK = "osap-dark", EVERY = 5 * 60e3, STALE = 45 * 60e3;
  var COL = { quiet: "#ef6c00", jump: "#c62828", reappeared: "#6a1b9a", box: "#00838f", none: "#9e9e9e", before: "#1565c0", after: "#2e7d32", sanc: "#212121" };
  var st = { on: false }, DATA = null, ERR = "", map = null, grp = null, sel = null, SEL = "", CROWD = 0, timer = null, busy = false;
  try { var v = JSON.parse(localStorage.getItem(LSK) || "null"); if (v) st.on = v.on === true; } catch (e) {}
  function save() { try { localStorage.setItem(LSK, JSON.stringify(st)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function zt(ms) { return W.OSAP_TIME && W.OSAP_TIME.dualT ? W.OSAP_TIME.dualT(ms, { date: true }) : new Date(ms).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function ago(ms) { var m = Math.max(0, Math.round((Date.now() - ms) / 60e3)); return m < 1 ? "under a minute ago" : m < 60 ? m + " min ago" : m < 2880 ? Math.floor(m / 60) + " h" + (m % 60 ? " " + m % 60 + " min" : "") + " ago" : Math.round(m / 1440) + " days ago"; }
  function num(x) { return typeof x === "number" && isFinite(x); }
  function ll(la, lo) { var g = ""; try { g = W.MGRS_OF ? W.MGRS_OF(la, lo) : ""; } catch (e) {} return esc((+la).toFixed(4) + ", " + (+lo).toFixed(4)) + (g ? " · MGRS " + esc(g) : ""); }
  var DN = null; try { DN = W.Intl && Intl.DisplayNames ? new Intl.DisplayNames(["en"], { type: "region" }) : null; } catch (e) { DN = null; }
  function flagName(f) { if (!f || !/^[A-Z]{2}$/.test(f)) return ""; try { return (DN && DN.of(f)) || f; } catch (e) { return f; } }
  function typeName(t) {
    t = +t || 0; var g = Math.floor(t / 10);
    var T = { 30: "Fishing", 31: "Towing", 32: "Towing", 33: "Dredging", 35: "Military operations", 50: "Pilot vessel", 51: "Search and rescue", 52: "Tug", 55: "Law enforcement" };
    return T[t] || (g === 6 ? "Passenger" : g === 7 ? "Cargo" : g === 8 ? "Tanker" : g === 4 ? "High-speed craft" : "Type not stated");
  }
  function boxName(id) { var b = DATA && (DATA.boxes || []).filter(function (x) { return x.id === id; })[0]; return b ? b.name : id; }
  // Open Waters' vessel page only when Open Waters was asked (free version); the other sources have no public vessel page
  function usedOw() { return !!(DATA && (DATA.srcs || []).some(function (r) { return r.id === "openwaters" && r.ok; })) || !!(DATA && !DATA.srcs && DATA.src && DATA.src.id === "openwaters"); }
  function vesselLink(m) { return usedOw() ? '<a href="https://openwaters.io/ais/vessels/' + esc(encodeURIComponent(m)) + '" target="_blank" rel="noopener noreferrer">Open Waters AIS vessel page</a> · ' : ""; }
  function sha256(s) {
    if (!(W.crypto && crypto.subtle && W.TextEncoder)) return Promise.resolve("");
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)).then(function (b) { return Array.prototype.map.call(new Uint8Array(b), function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); });
  }
  var CAVEAT = "AIS alone cannot tell these apart, and none of them is proof of wrongdoing.";
  var REASONS = "Possible reasons, not ranked: AIS switched off (lawful in some cases; in war-risk areas ships are told to consider it), the set failed, a receiver dropped it, or it entered a port or anchorage out of range.";
  function credit() {
    // every source that answered keeps its own credit (Fintraffic CC BY 4.0: credit, licence link, note of changes; AISHub:
    // "Data: AISHub contributors" with a link; Open Waters: its line plus each answer's attribution field)
    var out = [], seen = {};
    var link = function (u, t) { return '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(t) + "</a>"; };
    if (DATA && Array.isArray(DATA.srcs)) {
      DATA.srcs.forEach(function (r) {
        if (!r || !r.ok) return;
        if (r.id === "digitraffic") out.push("Source: " + link("https://www.digitraffic.fi/en/marine-traffic/", "Fintraffic / digitraffic.fi") + ", license " + link("https://creativecommons.org/licenses/by/4.0/", "CC 4.0 BY") + " (OSAP derived the quiet-ship flags from it)");
        else if (r.id === "aishub") out.push("Data: " + link("https://www.aishub.net", "AISHub contributors"));
        else if (r.id === "openwaters") out.push("Vessel positions: " + link("https://openwaters.io/ais/", "Open Waters AIS (openwaters.io/ais/)"));
        else if (r.credit) out.push(esc(r.credit));
      });
    } else if (DATA && DATA.src) out.push("Vessel positions: " + link("https://openwaters.io/ais/", "Open Waters AIS (openwaters.io/ais/)")); // files written before 13 Dec 2026
    var at = DATA && DATA.src && DATA.src.attribution, cr = [];
    if (usedOw()) for (var k in at || {}) {
      if (k === "digitraffic" || k === "aishub") continue;
      var c = String(at[k] || "").replace(/^Open Waters AIS \(https?:\/\/openwaters\.io\/ais\/?\)\.?\s*/, "").trim();
      if (c && !seen[c]) { seen[c] = 1; cr.push(esc(c)); }
    }
    return (out.length ? out.join(". ") : "No ship source answered") + (cr.length ? ". Open Waters sources: " + cr.join("; ") : "") + ". Rules " + esc((DATA && DATA.rules) || "dark-v1") + ".";
  }
  function pts(a) { return (Array.isArray(a) ? a : []).filter(function (p) { return Array.isArray(p) && num(p[0]) && num(p[1]) && Date.parse(p[2]); }); }
  function span(a) { if (a.length < 2) return ""; var h = (Date.parse(a[a.length - 1][2]) - Date.parse(a[0][2])) / 36e5; return h < 1 ? Math.round(h * 60) + " min" : (Math.round(h * 10) / 10) + " h"; }
  function routeLine(x) {
    var b = pts(x.before), a = pts(x.after), out = [];
    if (b.length) out.push(b.length + " report" + (b.length === 1 ? "" : "s") + " before" + (b.length > 1 ? " over " + span(b) : "") + ' (<b style="color:' + COL.before + '">blue</b>)');
    if (x.k && a.length) out.push(a.length + " after" + (a.length > 1 ? " over " + span(a) : "") + ' (<b style="color:' + COL.after + '">green</b>' + (x.k === "reappeared" ? ", kept for 6 h after it was heard again" : "") + ")");
    if (!out.length) return "";
    return "<br>Route heard in this area: " + out.join(", ") + ". Drawn on the map now: positions it reported, joined by straight lines, not a measured route" + (x.k ? "; the gap itself is only a dashed join" : "") + '. <button type="button" class="dkhide" data-dkhide="1">Hide route</button>';
  }
  // answer key of known switch-offs (assets/osap-answerkey.js, owner only): a source claim about this ship, if any
  function akLine(x) { var A = W.OSAP_ANSWERKEY; return A && A.line ? A.line("sea", { imo: x.imo, mmsi: x.mmsi }) : ""; }
  // multi-sensor agreement (assets/osap-msscore.js, owner only): what the other sensors say about this silence
  function msLine(x) { var M = W.OSAP_MSSCORE; return M && M.lineFor ? M.lineFor("sea", x) : ""; }
  // traffic thinning (assets/osap-thinning.js, owner only): its chokepoint is thinning or was in the last 24 h
  function thLine(x) { var T = W.OSAP_THINNING; return T && T.lineFor ? T.lineFor("sea", x.box) : ""; }
  // exercise warnings as cues (assets/osap-exercues.js, owner only): a military warning active where it went quiet
  function exLine(x) { var X = W.OSAP_EXERCUES; return X && X.lineFor ? X.lineFor("sea", x) : ""; }
  function sancLine(x) {
    var m = x.sanc; if (!m) return "";
    var who = "&quot;" + esc(m.name) + "&quot;" + (m.prog ? " (" + esc(m.prog) + ")" : "") + ", OFAC id " + esc(m.uid);
    return '<p class="obs dksanc" style="margin:4px 0;padding:4px 6px;border-left:3px solid ' + COL.sanc + '"><b>Sanctions list match.</b> ' +
      (m.by === "imo" ? "IMO " + esc(x.imo) + " is on the US Treasury OFAC SDN list as " + who + "." :
        "MMSI " + esc(x.mmsi) + " is on the US Treasury OFAC SDN list for " + who + (m.listed_imo ? ", listed IMO " + esc(m.listed_imo) + (x.imo && x.imo !== m.listed_imo ? " (this ship reports IMO " + esc(x.imo) + ")" : "") : "") +
        ". MMSIs can be reassigned or faked: check the IMO before relying on it.") +
      " A listed number, not a finding about this voyage or why it went quiet. " +
      '<a href="https://sanctionssearch.ofac.treas.gov/" target="_blank" rel="noopener noreferrer">OFAC sanctions search</a> (public domain).</p>';
  }
  // dark-v2: switch-off grade (a proposal for the owner, never final) and the area it could have been in while dark
  function gradeLine(x) {
    var g = x.grade, a = x.area, out = "";
    if (g && g.level) out += "<b>Switch-off grade, proposal: " + esc(g.level) + "</b> (" + esc(g.pts) + " point" + (g.pts === 1 ? "" : "s") + ", " + esc(g.v) + ")" +
      (Array.isArray(g.reasons) && g.reasons.length ? "<br>" + g.reasons.map(function (r) { return "· " + esc(r); }).join("<br>") : "") + "<br><i>" + esc(g.note || "") + "</i>";
    if (a && a.v) out += (out ? "<br>" : "") + "<b>Area while dark</b> (" + esc(a.v) + ", shaded): " + esc(a.n) + " sea cells (0.25°) within " + esc(a.r_km) + " km at up to " + esc(a.vmax_kn) + " kn" +
      (x.k === "reappeared" ? " on a path to where it was heard again" : "") + (a.unheard != null ? "; " + esc(Math.round(a.unheard * 100)) + "% of where it could reach is unheard or never heard" : "") +
      (a.more ? " (" + esc(a.more) + " more cells not drawn)" : "") + (a.note ? ". " + esc(a.note) : "") + ". Sea map " + esc(a.sea) + ".";
    return out ? '<p class="obs" style="margin:4px 0;padding:4px 6px;border-left:3px solid ' + COL.quiet + '">' + out + "</p>" : "";
  }
  function fpLine(parts) { return '<span class="dkfp" data-fp="' + esc(parts.join("␟")) + '">computing…</span>'; }
  function head(x) { return esc(x.name || "MMSI " + x.mmsi) + " · " + esc(typeName(x.type)); }
  function idLine(x) { return "MMSI " + esc(x.mmsi) + (x.imo ? " · IMO " + esc(x.imo) : "") + (x.flag ? " · flag " + esc(flagName(x.flag)) + " (from the MMSI)" : ""); }

  // tip and cue (owner only, assets/osap-tipcue.js): satellite passes over the area it could be in while dark
  function tcLine(x) { return W.OSAP_TIPCUE && W.OSAP_TIPCUE.html ? W.OSAP_TIPCUE.html(x, "sea") : ""; }
  function quietPop(q) {
    var t = Date.parse(q.last), end = q.dr && q.dr.length ? q.dr[q.dr.length - 1] : null;
    return '<div class="pop dkpop"><b style="color:' + COL.quiet + '">Gone quiet: ' + head(q) + "</b>" +
      '<p class="obs" style="margin:4px 0">' + idLine(q) + "<br>" +
      "Last heard " + esc(zt(t)) + " (" + esc(ago(t)) + ") at " + ll(q.la, q.lo) + "<br>" +
      "Then " + esc(q.sog) + " kn, course " + esc(Math.round(q.cog)) + "°, after " + esc(q.fixes) + " reports in this area<br>" +
      "<b>Silent " + esc(q.gap_h) + " h</b> in " + esc(boxName(q.box)) + "<br>" +
      (end ? "At that course and speed it would now be near " + ll(end[0], end[1]) + " (dead reckoning, a guess, dashed line)<br>" : "") +
      "Receivers are still hearing other ships where it was and along that line. No identity message from it since, and not heard anywhere else." + routeLine(q) + "</p>" + gradeLine(q) + sancLine(q) + akLine(q) + msLine(q) + thLine(q) + exLine(q) + tcLine(q) +
      '<p class="obs" style="margin:4px 0;font-size:11px">' + esc(REASONS) + " " + esc(CAVEAT) + "</p>" +
      '<p class="obs" style="margin:4px 0;font-size:11px">' + vesselLink(q.mmsi) + credit() +
      " Record fingerprint " + fpLine([q.mmsi, q.la, q.lo, q.sog, q.cog, q.last, q.src, q.box, "quiet"]) + "</p></div>";
  }
  function eventPop(e) {
    var a = Date.parse(e.from[2]), b = Date.parse(e.to[2]), j = e.k === "jump";
    return '<div class="pop dkpop"><b style="color:' + COL[e.k] + '">' + (j ? "Position jump: " : "Reappeared: ") + head(e) + "</b>" +
      '<p class="obs" style="margin:4px 0">' + idLine(e) + "<br>" +
      (j ? "Reported at " : "Last heard ") + ll(e.from[0], e.from[1]) + " at " + esc(zt(a)) + "<br>" +
      (j ? "then at " : "heard again at ") + ll(e.to[0], e.to[1]) + " at " + esc(zt(b)) + " (" + esc(ago(b)) + ")<br>" +
      "<b>" + esc(e.km) + " km in " + (e.gap_h < 1 ? esc(Math.round(e.gap_h * 60)) + " min" : esc(e.gap_h) + " h") + "</b>" + (j ? ", " + esc(e.kn) + " kn: no ship sails that fast" : " (" + esc(e.kn) + " kn average)") +
      " · " + esc(boxName(e.box)) + (e.off_dr_km != null ? "<br>Heard again " + esc(e.off_dr_km) + " km from where its last course and speed put it" : "") + routeLine(e) + "</p>" + (j ? "" : gradeLine(e)) + sancLine(e) + akLine(e) + (j ? "" : msLine(e) + thLine(e) + exLine(e) + tcLine(e)) +
      '<p class="obs" style="margin:4px 0;font-size:11px">' + (j ?
        "Two reports from one MMSI a ship could not sail between. Possible reasons, not ranked: false positions (spoofing), two ships sharing one MMSI, or a bad position fix. " :
        "It was flagged quiet and has been heard again; the straight line is not its route. ") + esc(CAVEAT) + "</p>" +
      '<p class="obs" style="margin:4px 0;font-size:11px">' + vesselLink(e.mmsi) + credit() +
      " Record fingerprint " + fpLine([e.k, e.mmsi, e.from.join(","), e.to.join(","), e.box]) + "</p></div>";
  }
  function srcName(id) { var r = DATA && (DATA.srcs || []).filter(function (x) { return x.id === id; })[0]; return r ? r.name : id; }
  function boxPop(b) {
    var cov = b.ok && b.steady > 0;
    return '<div class="pop dkpop"><b>' + esc(b.name) + "</b>" +
      '<p class="obs" style="margin:4px 0">' + (b.nosrc ? "<b>Not watched: no ship source OSAP may use covers this chokepoint yet.</b> No data, not no ships." :
        !b.ok ? "Not read in the last sweep (" + esc(b.error || "failed") + ")." :
        cov ? esc(b.fixes) + " ships listed in the last sweep; " + esc(b.steady) + " cells (0.25°) with steady receiver coverage; " + esc(b.quiet) + " gone quiet now." :
        "<b>No receiver coverage here now.</b> No satellite AIS, and no receiver is hearing ships in this area, so a ship going quiet cannot be seen: no data, not no ships.") +
        (b.ok && Array.isArray(b.srcs) && b.srcs.length ? "<br>Heard by: " + esc(b.srcs.map(srcName).join(", ")) + (b.partial ? " (also asked, failed: " + esc(b.partial) + ")" : "") + "." : "") + "</p>" +
      '<p class="obs" style="margin:4px 0;font-size:11px">' + credit() + "</p></div>";
  }
  // the pop-up may have been copied into the Details panel by now: fill every copy still waiting
  function fillFp() {
    Array.prototype.forEach.call(D.querySelectorAll(".dkfp[data-fp]"), function (s) {
      var v = s.getAttribute("data-fp"); s.removeAttribute("data-fp");
      sha256(v).then(function (h) { s.textContent = h ? "SHA-256 " + h : "not available in this browser"; s.style.wordBreak = "break-all"; });
    });
  }
  // the route of the ship whose pop-up is open (blue before, green after, dashed join over the gap); cleared on close
  function showRoute(x) {
    if (!sel) return;
    sel.clearLayers();
    if (!x || !st.on) return;
    // in a crowded view only the open ship has its line and its own area drawn
    if (CROWD && x.k) lineOf(x, sel); else if (CROWD) { trackOf(x, sel); cellsOf(x).forEach(function (r) { sel.addLayer(L.rectangle(r, { pane: "darkpane", stroke: false, fillColor: COL.quiet, fillOpacity: 0.22, interactive: false })); }); }
    var b = pts(x.before), a = x.k ? pts(x.after) : [];
    function dots(list, col, label) {
      list.forEach(function (p) {
        var m = L.circleMarker([p[0], p[1]], { pane: "darkpane", radius: 3, color: col, weight: 1, fillColor: col, fillOpacity: 0.9, interactive: true });
        m.dark = "route-pt"; m.bindTooltip(label + " · " + esc(zt(Date.parse(p[2]))), { direction: "top" }); sel.addLayer(m);
      });
    }
    if (b.length > 1) { var lb = L.polyline(b.map(function (p) { return [p[0], p[1]]; }), { pane: "darkpane", color: COL.before, weight: 3, opacity: 0.9, interactive: false }); lb.dark = "route-before"; sel.addLayer(lb); }
    if (a.length > 1) { var la = L.polyline(a.map(function (p) { return [p[0], p[1]]; }), { pane: "darkpane", color: COL.after, weight: 3, opacity: 0.9, interactive: false }); la.dark = "route-after"; sel.addLayer(la); }
    if (b.length && a.length) { var g = L.polyline([[b[b.length - 1][0], b[b.length - 1][1]], [a[0][0], a[0][1]]], { pane: "darkpane", color: COL.none, weight: 2, dashArray: "3 6", opacity: 0.9, interactive: false }); g.dark = "route-gap"; sel.addLayer(g); }
    dots(b, COL.before, "Heard before"); dots(a, COL.after, "Heard after");
    if (!map.hasLayer(sel)) sel.addTo(map);
  }
  // a dark ring with a white halo, readable on light and satellite maps
  function sancRing(la, lo) {
    [["#fff", 13, 4], [COL.sanc, 12, 2]].forEach(function (r) { var c = L.circleMarker([la, lo], { pane: "darkpane", radius: r[1], color: r[0], weight: r[2], fill: false, interactive: false }); c.dark = "sanc-ring"; grp.addLayer(c); });
  }
  function add(l, html, x) {
    if (html) l.bindPopup(function () { return html(); }, { maxWidth: 330 });
    grp.addLayer(l);
    if (x) l.dkRoute = x;
    return l;
  }
  function cellsOf(q) { return (q.area && Array.isArray(q.area.cells) ? q.area.cells : []).map(function (c) { return [[c[0] - 0.125, c[1] - 0.125], [c[0] + 0.125, c[1] + 0.125]]; }); }
  function into(g, l, html, x) { l.bindPopup(function () { return html(); }, { maxWidth: 330 }); l.dkRoute = x; g.addLayer(l); }
  function lineOf(e, g) {
    var line = L.polyline([[e.from[0], e.from[1]], [e.to[0], e.to[1]]], { pane: "darkpane", color: COL[e.k], weight: 2, opacity: 0.85, dashArray: e.k === "jump" ? null : "2 6" });
    line.dark = e.k; into(g, line, function () { return eventPop(e); }, e);
  }
  function trackOf(q, g) {
    if (!(Array.isArray(q.dr) && q.dr.length)) return;
    var tr = L.polyline([[q.la, q.lo]].concat(q.dr), { pane: "darkpane", color: COL.quiet, weight: 2, opacity: 0.8, dashArray: "4 6" });
    tr.dark = "quiet-track"; into(g, tr, function () { return quietPop(q); }, q);
  }
  function endOf(e, i) {
    var p = i ? e.to : e.from, m = L.circleMarker([p[0], p[1]], { pane: "darkpane", radius: i ? 5 : 4, color: COL[e.k], weight: 2, fillColor: i ? COL[e.k] : "#fff", fillOpacity: 0.9 });
    m.dark = e.k + "-end"; m.mmsi = e.mmsi; m.bindTooltip((e.k === "jump" ? "Position jump · " : "Reappeared · ") + esc(e.name || "MMSI " + e.mmsi) + (e.sanc ? " · OFAC list match" : ""), { direction: "top" });
    add(m, function () { return eventPop(e); }, e);
    if (i && e.sanc) sancRing(p[0], p[1]);
  }
  function markOf(q) {
    if (q.sanc) sancRing(q.la, q.lo);
    var m = L.circleMarker([q.la, q.lo], { pane: "darkpane", radius: 7, color: COL.quiet, weight: 3, fillColor: "#fff", fillOpacity: 0.6 });
    m.dark = "quiet"; m.mmsi = q.mmsi; m.bindTooltip("Gone quiet " + esc(q.gap_h) + " h · " + esc(q.name || "MMSI " + q.mmsi) + (q.sanc ? " · OFAC list match" : ""), { direction: "top" });
    add(m, function () { return quietPop(q); }, q);
  }
  function idOf(x) { return (x.k || "quiet") + ":" + x.mmsi; }
  // after a move or zoom: regroup, unless that would pull an open pop-up off the map (then when it closes)
  function moved() {
    if (!st.on || !DATA || !grp) return;
    var p = map._popup; if (p && p.isOpen && p.isOpen() && p._source && (grp.hasLayer(p._source) || sel.hasLayer(p._source))) return;
    draw(true); key();
  }
  function draw(keep) {
    if (!grp) return;
    grp.clearLayers(); if (sel && !keep) sel.clearLayers();
    if (!st.on || !DATA) return;
    (DATA.boxes || []).forEach(function (b) {
      if (!Array.isArray(b.bbox) || b.bbox.length !== 4) return;
      var cov = b.ok && b.steady > 0;
      var r = L.rectangle([[b.bbox[0], b.bbox[1]], [b.bbox[2], b.bbox[3]]], { pane: "darkpane", color: cov ? COL.box : COL.none, weight: 1.2, dashArray: b.nosrc ? "1 6" : "5 5", fill: true, fillOpacity: cov ? 0 : b.nosrc ? 0.16 : 0.08, fillColor: COL.none, opacity: 0.8 });
      r.dark = b.nosrc ? "box-nosrc" : "box"; r.bindTooltip(esc(b.name) + (b.nosrc ? " · not watched: no source yet" : cov ? "" : " · no receiver coverage now"), { sticky: true });
      add(r, function () { return boxPop(b); });
    });
    var evs = (DATA.events || []).filter(function (e) { return e && Array.isArray(e.from) && Array.isArray(e.to) && COL[e.k]; });
    var qs = (DATA.quiet || []).filter(function (q) { return num(q.la) && num(q.lo); }), C = W.OSAP_CROWD;
    // where each quiet ship could be: solid cells in a see-through pane, so any number of overlapping areas stay one pale tint
    qs.forEach(function (q) { cellsOf(q).forEach(function (c) {
      var r = L.rectangle(c, { pane: "darkareapane", stroke: false, fillColor: COL.quiet, fillOpacity: 1, interactive: false });
      r.dark = "quiet-area"; r.mmsi = q.mmsi; grp.addLayer(r);
    }); });
    // a crowded view groups neighbors under a count and keeps lines for the ship that is open
    var all = evs.map(function (e) { return { la: e.to[0], lo: e.to[1], x: e }; }).concat(qs.map(function (q) { return { la: q.la, lo: q.lo, x: q }; }));
    var n = C.inView(all).length; CROWD = n > C.LIMIT ? n : 0;
    function each(x) { if (x.k) endOf(x, 1); else markOf(x); }
    if (!CROWD) {
      evs.forEach(function (e) { lineOf(e, grp); endOf(e, 0); endOf(e, 1); });
      qs.forEach(function (q) { trackOf(q, grp); markOf(q); });
      return;
    }
    C.groups(all.filter(function (a) { return idOf(a.x) !== SEL; })).forEach(function (g) {
      if (g.length === 1) { each(g[0].x); return; }
      var c = { quiet: 0, jump: 0, reappeared: 0 }, sn = 0; g.forEach(function (a) { c[a.x.k || "quiet"]++; if (a.x.sanc) sn++; });
      var ks = Object.keys(c).filter(function (k) { return c[k]; });
      var m = C.marker(g, "darkpane", sn ? COL.sanc : ks.length === 1 ? COL[ks[0]] : "#64748b", g.length + " here: " + c.quiet + " gone quiet, " + c.jump + " position jumps, " + c.reappeared + " reappeared" + (sn ? "; " + sn + " on the OFAC list" : "") + ". Select to zoom in.");
      m.dark = "group"; m.n = g.length; grp.addLayer(m);
    });
    all.forEach(function (a) { if (idOf(a.x) === SEL) each(a.x); });
  }
  function status() {
    if (!st.on) return "Off. Switch on to load.";
    if (ERR && !DATA) return "Could not load the file (" + esc(ERR) + ").";
    if (!DATA) return "Loading…";
    // off in the sold version (tools/refresh_darkships.mjs): nothing is watched, so a 0 would read as "no ship went quiet"
    if (DATA.off) return "<b>Off" + (DATA.off.why === "sold" ? " in the paid version" : "") + ".</b> " + esc(DATA.off.note || "The ship source is not used.") + " No chokepoint is being watched, so an empty list here does not mean no ship went quiet.";
    var b = Date.parse(DATA.built), old = Date.now() - b > STALE, k = DATA.counts || {}, boxes = DATA.boxes || [];
    var none = boxes.filter(function (x) { return x.ok && !(x.steady > 0); }).map(function (x) { return x.name; });
    var nosrc = boxes.filter(function (x) { return x.nosrc; }), bad = boxes.filter(function (x) { return !x.ok && !x.nosrc; }).length;
    return (old ? '<b style="color:#c62828">Stale: the sweep has not run since.</b> ' : "") + "Swept " + esc(zt(b)) + " (" + esc(ago(b)) + "). " +
      "<b>" + (k.quiet || 0) + "</b> gone quiet now" + (k.explained ? " (" + k.explained + " more fell silent where an ordinary reason fits: still sending identity messages, heard elsewhere, doubtful positions, a port or anchorage, or a course off known water)" : "") + "; in the last 72 h " + (k.jump || 0) + " position jump" + (k.jump === 1 ? "" : "s") + " and " + (k.reappeared || 0) + " reappeared. " +
      (boxes.length - none.length - bad - nosrc.length) + " of " + boxes.length + " chokepoints with receiver coverage" + (none.length ? "; none now at " + esc(none.join(", ")) : "") + "." +
      (bad ? " " + bad + " not read in the last sweep." : "") +
      (nosrc.length ? " <b>Not watched: " + nosrc.length + " of " + boxes.length + "</b> (" + esc(nosrc.map(function (x) { return x.name; }).join(", ")) + "), no ship source OSAP may use covers them yet." : "") + sancStatus() + proofStatus() + (ERR ? " Last update failed (" + esc(ERR) + "); showing the previous one." : "");
  }
  // planted case (tools/darkships_planted.mjs): recorded Gulf of Finland traffic with one ship's reports removed must be flagged
  function proofStatus() {
    var p = DATA && DATA.proof; if (!p) return "";
    var day = function (x) { return x ? esc(zt(Date.parse(x))) : "never"; };
    return p.ok ? " Last proved able to fire on " + day(p.last_ok) + " (planted case: recorded traffic with one ship's reports removed was flagged)." :
      ' <b style="color:#c62828">Planted case NOT flagged at ' + day(p.at) + ": the rule may not be able to fire, so an empty list proves nothing.</b> Last proved able to fire on " + day(p.last_ok) + ".";
  }
  function sancStatus() {
    var s = DATA && DATA.sanc; if (!s) return "";
    var n = (DATA.counts && DATA.counts.sanc) || 0;
    return " Sanctions check: " + (s.built ? "US OFAC SDN list of " + esc(s.n) + " vessels from " + esc(zt(Date.parse(s.built))) : "OFAC list not read yet") +
      (s.error ? " (latest refresh failed: " + esc(s.error) + ")" : "") + "; " + (n ? "<b>" + n + " match" + (n === 1 ? "" : "es") + "</b>" : "no matches") + " among the ships shown.";
  }
  function list() {
    if (!st.on || !DATA) return "";
    if (DATA.off) return '<p class="mlkey">Not watched while off.</p>';
    // sanctions matches first, then the longest gaps and newest events
    var qs = (DATA.quiet || []).slice().sort(function (a, b) { return (b.sanc ? 1 : 0) - (a.sanc ? 1 : 0); }).slice(0, 8);
    var es = (DATA.events || []).slice().sort(function (a, b) { return (b.sanc ? 1 : 0) - (a.sanc ? 1 : 0); }).slice(0, 8);
    var rows = qs.map(function (q) { return ["quiet", q.la, q.lo, "Quiet " + q.gap_h + " h", q, q.box]; })
      .concat(es.map(function (e) { return [e.k, e.to[0], e.to[1], e.k === "jump" ? "Jump " + e.km + " km" : "Back after " + e.gap_h + " h", e, e.box]; }));
    if (!rows.length) return '<p class="mlkey">Nothing flagged now.</p>';
    return '<div class="dklist">' + rows.map(function (r) {
      return '<button type="button" data-dkgo="' + esc(r[1] + "," + r[2]) + '" data-dkk="' + esc(r[0]) + '" data-dkm="' + esc(r[4].mmsi) + '"><span class="dksw" style="border-color:' + COL[r[0]] + '"></span><b>' + esc(r[3]) + "</b> " + esc(r[4].name || "MMSI " + r[4].mmsi) + " · " + esc(boxName(r[5])) + (r[4].sanc ? ' · <b class="dksl">OFAC list match</b>' : "") + "</button>";
    }).join("") + "</div>";
  }
  function panel() {
    var s = D.getElementById("dk-st"), l = D.getElementById("dk-list");
    if (s) s.innerHTML = status();
    if (l) l.innerHTML = list();
    key();
  }
  function key() {
    if (W.OSAP_LEGEND) W.OSAP_LEGEND.set("darkships", st.on ? "<h3>Ships gone quiet (AIS gaps)</h3>" +
      [[COL.quiet, "Gone quiet (last report; dashed: where it would be)"], [COL.jump, "Position jump"], [COL.reappeared, "Reappeared after going quiet"],
        [COL.before, "Route heard before (when a ship is open)"], [COL.after, "Route heard after it reappeared"], [COL.sanc, "Ring: IMO or MMSI on the OFAC sanctions list"], [COL.none, "Chokepoint without receiver coverage (dotted: no source yet)"]]
        .map(function (r) { return '<p class="mlkey" style="margin:2px 0"><span style="background:' + r[0] + '"></span>' + esc(r[1]) + "</p>"; }).join("") +
      '<p class="mlkey" style="margin:2px 0">Orange tint: where the quiet ships could be, one shade however many overlap.</p>' +
      (CROWD ? '<p class="mlkey dkcrowd" style="margin:2px 0"><b>Crowded view: ' + CROWD + " flags.</b> Neighbors are grouped under a count (dark ring: one is on the OFAC list); lines show only for the ship you open. Zoom in to separate them.</p>" : "") : "");
  }
  function load(force) {
    if (busy || !st.on) return; busy = true;
    fetch(URL_, { cache: force ? "no-store" : "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 404 ? "not published yet" : "HTTP " + r.status); return r.json();
    }).then(function (j) {
      if (!j || j.schema !== "osap-darkships/1" || !Array.isArray(j.boxes)) throw new Error("unexpected file");
      DATA = j; ERR = "";
    }).catch(function (e) { ERR = String((e && e.message) || e); }).then(function () { busy = false; draw(); panel(); });
  }
  function run() {
    if (st.on) {
      if (!map.hasLayer(grp)) grp.addTo(map);
      load();
      if (!timer) timer = setInterval(function () { if (!D.hidden) load(); }, EVERY);
    } else {
      if (map.hasLayer(grp)) map.removeLayer(grp);
      if (sel && map.hasLayer(sel)) map.removeLayer(sel);
      SEL = ""; CROWD = 0;
      if (timer) { clearInterval(timer); timer = null; }
    }
    draw(); panel();
  }
  function mount() {
    var sea = D.getElementById("ml-sea");
    if (!sea) return false;
    if (D.getElementById("ml-dark")) return true;
    var d = D.createElement("div"); d.id = "ml-dark";
    d.style.cssText = "border-top:1px solid var(--line,#ddd);margin-top:6px;padding-top:4px";
    d.innerHTML = '<label class="mlrow"><input type="checkbox" data-dark="on"' + (st.on ? " checked" : "") + '><span><b>Ships gone quiet near chokepoints (AIS gaps)</b><i>Ships that stopped broadcasting where receivers still hear others, and positions no ship could sail between, at the main straits and canals. Checked every five minutes</i></span></label>' +
      '<p class="mlkey" id="dk-st"></p><div id="dk-list"></div>' +
      '<p class="mlkey">Flagged when a ship that was reporting regularly, under way, falls silent for 3 hours or more while receivers still hear other ships where it was and along its course. A gap or a jump is not proof of anything: AIS can be switched off lawfully, a set can fail, positions can be false. No satellite AIS: grey chokepoints have no receivers, so no data, not no ships. Sailing and pleasure craft are never shown. Tap a flagged ship to see the route it was heard on before the gap and, once heard again, after it.</p>' +
      '<p class="mlkey">Sources: Fintraffic / digitraffic.fi (CC 4.0 BY) and AISHub contributors where OSAP has access; Open Waters AIS in the free version only. Each pop-up names the sources that answered. Sanctions check: US Treasury OFAC SDN list (public domain), by IMO number.</p>';
    sea.appendChild(d);
    d.addEventListener("change", function (e) { var t = e.target; if (t.dataset && t.dataset.dark === "on") { st.on = t.checked; save(); run(); } });
    d.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-dkgo]"); if (!b || !map) return;
      var p = b.getAttribute("data-dkgo").split(",").map(Number); if (!(p.length === 2 && isFinite(p[0]) && isFinite(p[1]))) return;
      map.setView(p, Math.max(map.getZoom(), 9));
      // open that ship's pop-up, which draws its route
      var k = b.getAttribute("data-dkk"), mm = b.getAttribute("data-dkm"); SEL = k + ":" + mm; draw(); // out of its group, so its pop-up can open
      var want = k === "quiet" ? "quiet" : k + "-end";
      var hit = grp && grp.getLayers().filter(function (l) { return l.dark === want && l.mmsi === mm; });
      if (hit && hit.length) hit[hit.length - 1].openPopup();
    });
    panel();
    return true;
  }
  function start(n) {
    map = W.__asapMap;
    if (!map || !W.L || !mount()) { if (n < 160) setTimeout(function () { start(n + 1); }, 250); return; }
    var css = D.createElement("style");
    css.textContent = "#ml-dark .dklist{display:flex;flex-direction:column;gap:2px;margin:2px 0 4px 22px}" +
      "#ml-dark .dklist button{font:inherit;font-size:12px;text-align:left;padding:6px 8px;min-height:36px;border:1px solid var(--line,#ddd);border-radius:6px;background:var(--surface,#fff);color:var(--ink,inherit);cursor:pointer}" +
      ".dkhide{font:inherit;font-size:11px;padding:4px 8px;margin-top:4px;min-height:32px;border:1px solid var(--line,#ccc);border-radius:6px;background:var(--surface,#fff);color:var(--ink,inherit);cursor:pointer}" +
      "@media (pointer:coarse){.dkhide{min-height:44px}}" +
      "#ml-dark .dksl{color:" + COL.sanc + ";text-decoration:underline}" +
      "#ml-dark .dksw{display:inline-block;width:9px;height:9px;border:2px solid;border-radius:50%;margin-right:5px;vertical-align:-1px}" +
      "@media (pointer:coarse){#ml-dark .dklist button{min-height:44px}}";
    D.head.appendChild(css);
    if (!map.getPane("darkpane")) { map.createPane("darkpane"); map.getPane("darkpane").style.zIndex = 665; }
    W.OSAP_CROWD.tint("darkareapane", 662, 0.16);
    grp = L.layerGroup(); sel = L.layerGroup();
    map.on("moveend popupclose", function () { setTimeout(moved, 0); });
    // a pop-up is usually moved into the Details panel at once (index.html popPkg), so the route stays drawn after it closes:
    // it is replaced when another flagged ship is opened, cleared by "Hide route", by any other map item, or by switching off
    map.on("popupopen", function (e) {
      setTimeout(fillFp, 0);
      var src = e.popup && e.popup._source;
      if (src && src.dkRoute) { SEL = idOf(src.dkRoute); showRoute(src.dkRoute); } else { SEL = ""; if (sel) sel.clearLayers(); }
    });
    D.addEventListener("click", function (e) { if (e.target && e.target.closest && e.target.closest("[data-dkhide]") && sel) { e.preventDefault(); sel.clearLayers(); } });
    D.addEventListener("visibilitychange", function () { if (!D.hidden && st.on) load(); });
    if (st.on) run(); else panel();
  }
  W.OSAP_DARK = {
    on: function () { return st.on; },
    set: function (b) { st.on = !!b; save(); var c = D.querySelector('#ml-dark [data-dark="on"]'); if (c) c.checked = st.on; if (map) run(); },
    data: function () { return DATA; },
    layer: function () { return grp; },
    route: function () { return sel; },
    load: function () { load(true); },
  };
  start(0);
})();
