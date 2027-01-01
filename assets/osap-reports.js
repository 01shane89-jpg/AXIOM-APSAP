/* AXIOM OSAP: the Reports menu lists every report OSAP makes (owner 2026-10-01: "Under the reports tab I want all types of
   reports that OSAP makes").
   The Reports button in the header (a map tool on a phone, assets/osap-tidy.js) opens this list. Each report still lives where it
   did before; this file only finds it and opens it the same way its own button does. A report that needs something first (a
   drawn area, an open event, a conflict tab, a route) is listed greyed with what to do; where one tap gets there (Draw area,
   Route), the entry does that.
   31 Dec 2026 (owner: fewer features): the menu shows 12 reports, not 29. Reports that differ only in length or format sit
   together as versions of one report (MENU below), each still one tap. LIST keeps every version under its own id and name, so
   the search, the tips and other modules' links find them as before.
   Nothing here builds a report, changes a record or decides what a report says. */
(function () {
  "use strict";
  var W = window, D = document;
  function q(s) { return D.querySelector(s); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  /* the first matching element that is on screen */
  function shown(sel) {
    var l = D.querySelectorAll(sel);
    for (var i = 0; i < l.length; i++) if (l[i].getClientRects().length && !l[i].closest("[hidden]")) return l[i];
    return null;
  }
  function press(el) { if (typeof el === "string") el = q(el); if (el) { el.click(); return true; } return false; }
  function areaOn() { var A = W.TSAP && W.TSAP.areaApi; return !!(A && A.area && A.area() && A.area().length >= 3); }
  function view() { return D.documentElement.getAttribute("data-view") || ""; }
  function drawArea() { if (!press('#atk-tools [data-atk="area"]')) press('[data-area="open"]'); }
  function openRoute() { if (view() !== "route" && !press('#atk-tools [data-atk="route"]')) press('#view-seg button[data-view="route"]'); }

  /* each report: [id, group, name, what it is, ready() -> true or what to do first, open(), optional step that gets there] */
  var LIST = [
    ["brief", "Country", "Country brief", "One page to print or save as PDF",
      function () { return !!q("#brief-btn") || "Not available for this view"; }, function () { press("#brief-btn"); }],
    ["report", "Country", "Country report", "PMESII summary and threat assessment (AI draft)",
      function () { return !!q("#report-btn") || "Not available for this view"; }, function () { press("#report-btn"); }],
    ["intelbrief", "Country", "Intelligence brief (PowerPoint)", "Briefing deck to download: choose the dates, topic and region; bottom line, trend, map, key events, slides for your judgments, every source with its SHA-256",
      function () { return !!(W.OSAP_INTELBRIEF && W.OSAP_TLREPORT && W.OSAP_TLREPORT.data) || "Still loading"; }, function () { W.OSAP_INTELBRIEF.open(); }],
    ["osir", "Country", "OSIR (Open Source Intelligence Report)", "Printable report in OSIR format: subject, date generated, countries, OSINT disclaimer, summary, main content, end of report, attachments, contributors and sources with SHA-256",
      function () { return !!(W.OSAP_OSIR && W.OSAP_TLREPORT && W.OSAP_TLREPORT.data) || "Still loading"; }, function () { W.OSAP_OSIR.open(); }],
    ["daily", "Country", "Daily summary", "Key events of the last 24 hours with every source, in Today",
      function () { return !!(W.OSAP_TODAY && W.OSAP_DAILYQ) || "Not available for this view"; },
      function () { W.OSAP_TODAY.show(); setTimeout(function () { var d = D.getElementById("td-daily"); if (d && d.scrollIntoView) d.scrollIntoView({ block: "start" }); }, 120); }],
    /* one tap: the daily summary straight to PDF, without opening Today; with no summary built yet, Today shows why */
    ["dailybrief", "Country", "Daily brief (PDF)", "One tap: today's summary of the open country (or World) as a PDF, AI-drafted top lines where the day has them, key events and every source link",
      function () { return !!(W.OSAP_DAILYQ && W.OSAP_DAILYQ.brief) || "Not available for this view"; },
      function () { W.OSAP_DAILYQ.brief(function (ok) { if (!ok && W.OSAP_TODAY) { W.OSAP_TODAY.show(); setTimeout(function () { var d = D.getElementById("td-daily"); if (d && d.scrollIntoView) d.scrollIntoView({ block: "start" }); }, 120); } }); }],
    ["wxeasy", "Country", "Weather, easy read", "Pictures by day, a plain-language summary and Good / Marginal / No-go for flying, driving and boats; one page",
      function () { return !!(W.OSAP_WX && W.OSAP_WX.easy) || "Weather is still loading"; }, function () { W.OSAP_WX.easy(); }],
    ["wxbrief", "Country", "Weather brief", "One page: observed now, impacts, forecast, upper winds, light and warnings for the country, the drawn area or a chosen spot",
      function () { return !!(W.OSAP_WX && W.OSAP_WX.brief) || "Weather is still loading"; }, function () { W.OSAP_WX.brief(); }],
    ["wxchart", "Country", "5-day weather chart", "Military-style chart: night and day halves, winds, crosswind, DA/PA, light, illumination and mission impacts",
      function () { return !!(W.OSAP_WX && W.OSAP_WX.chart) || "Weather is still loading"; }, function () { W.OSAP_WX.chart(); }],
    ["wxreport", "Country", "Detailed weather report", "Hour by hour, 16 days, model agreement, sea, air and light",
      function () { return !!(W.OSAP_WX && W.OSAP_WX.report) || "Weather is still loading"; }, function () { W.OSAP_WX.report(); }],
    ["illum", "Country", "Night illumination", "Sunset, twilight (BMNT/EENT), moonrise and set, moon phase and percent lit, night by night, with a chart",
      function () { return !!(W.OSAP_ILLUM && W.OSAP_ILLUM.open) || "Still loading"; }, function () { W.OSAP_ILLUM.open(); }],
    /* the whole country's medical picture (assets/osap-medcountry.js): every country, from OSAP's researched list and stored map data */
    ["medcountry", "Country", "Country medical overview", "The country's medical picture on one report: health system, hospital levels, referral hospitals with capabilities, blood, evacuation airfields and ports, chambers, gaps, every source with its SHA-256",
      function () { return !!W.OSAP_MEDCOUNTRY || "Not available"; }, function () { W.OSAP_MEDCOUNTRY.open(); }],

    /* every document behind the reports: those read on this device, and those OSAP proposes beside the country's stories (assets/osap-source-docs.js library) */
    ["sources", "Country", "Source documents", "Every document behind the reports in one place: those you read, with the passage and your note, official documents OSAP found beside this country's stories, and any file of your own, searched and marked",
      function () { return !!W.OSAP_FOLLOW || "Not available"; }, function () { W.OSAP_FOLLOW.library(); }],

    ["timeline", "On screen now", "Timeline report", "Chronology, key events, map and sources for the period and topic shown",
      function () { return !!(W.OSAP_TLREPORT && W.OSAP_TLREPORT.eligible()) || "Needs at least 3 dated reports in the period; widen the period"; },
      function () { W.OSAP_TLREPORT.open(); }],
    ["topic", "On screen now", "Summary of this tab", "Short summary of the open tab's reports, with sources",
      function () { return !!shown('[data-vr="sum"],[data-vrcf]') || "Open a data set or conflict tab first"; },
      function () { press(shown('[data-vr="sum"],[data-vrcf]')); }],
    ["cflist", "On screen now", "Report list (print)", "Every report on the open conflict tab, such as the Deep South IED list",
      function () { return !!shown("[data-cfprint]") || "Open a conflict tab such as Deep South"; }, function () { press(shown("[data-cfprint]")); }],
    ["event", "On screen now", "Event report", "One event's reports in order, with map and sources",
      function () { return !!shown("[data-ev-tlr]") || "Open an event on the map first"; }, function () { press(shown("[data-ev-tlr]")); }],
    ["share", "On screen now", "Report to share (PDF)", "The open story or event with its map and links, for Signal and the like",
      function () { return !!shown(".pkghead .osh") || "Open a report or an event first"; }, function () { press(shown(".pkghead .osh")); }],

    ["areasum", "Drawn area", "Area summary", "Everything inside the drawn area, summarized with sources",
      function () { return (areaOn() && !!q('[data-area="sum"]')) || "Draw an area first"; }, function () { press('[data-area="sum"]'); }, drawArea],
    ["areareport", "Drawn area", "Area report with maps", "Printable report on the drawn area: overview map, incidents, other reports and map objects, each with a map, sources and fingerprints",
      function () { return (areaOn() && !!W.OSAP_AREAREPORT) || "Draw an area first"; }, function () { W.OSAP_AREAREPORT.open(); }, drawArea],
    ["areabrief", "Drawn area", "Area brief (PDF)", "One tap: the last 24 hours inside the drawn box, circle or lasso as a PDF, with maps, every source link and fingerprints",
      function () { return (areaOn() && !!(W.OSAP_AREAREPORT && W.OSAP_AREAREPORT.brief)) || "Draw an area first"; }, function () { W.OSAP_AREAREPORT.brief(); }, drawArea],
    /* no drawn area needed: the plan opens on the drawn area when there is one, else on the map centre (Pick on map moves it) */
    ["medplan", "Point on the map", "Medical plan", "Draft MEDEVAC plan from a point of injury: hospitals by capability, routes, contacts, golden hour, evacuation",
      function () { return !!W.OSAP_MEDPLAN || "Not available"; }, function () { W.OSAP_MEDPLAN.open(areaOn() ? undefined : { centre: true }); }],
    /* one hospital on its own (no plan built): the hospitals round the map centre to pick from */
    ["hospital", "Point on the map", "Hospital assessment", "One hospital on its own: trauma level as sourced, capabilities with source and grade, helipad, contacts, gaps, data age and fingerprint",
      function () { return !!(W.OSAP_MEDPLAN && W.OSAP_MEDPLAN.hospital) || "Not available"; }, function () { W.OSAP_MEDPLAN.hospital({ pick: true }); }],
    ["seatransit", "Point on the map", "Sea transit medevac assessment", "A voyage corridor: distances to documented hospitals, ports and airfields, remote stretches, rescue centers, onboard triggers, a readiness sheet to print",
      function () { return !!W.OSAP_SEATRANSIT || "Not available"; }, function () { W.OSAP_SEATRANSIT.open(); }],

    ["route", "Route", "Route plan (print)", "Legs, timings, light, weather and hazards along a planned route",
      function () { return !!shown('[data-rt="print"]') || "Plan a route first"; }, function () { press(shown('[data-rt="print"]')); }, openRoute],
    ["routesearch", "Route", "Route search brief", "Reports and news along the route, summarized with sources",
      function () { return !!shown('[data-rt="search"]') || "Plan a route first"; }, function () { press(shown('[data-rt="search"]')); }, openRoute],

    /* the report builder (assets/osap-rb.js): snips and sources in a sandbox, a SITREP template, a QC check before export */
    ["rbuild", "Products", "Report builder (SITREP)", "Build a finished SITREP from map snips and sources: BLUF, key judgments with likelihood and confidence, maps with north arrow, scale, key and grid, every item cited with its SHA-256; a QC check runs before the PDF",
      function () { return !!W.OSAP_RB || "Still loading"; }, function () { W.OSAP_RB.open(); }],
    ["rbsnip", "Drawn area", "Snip to report", "The drawn box as a print-quality map with north arrow, scale, key, grid and every item's source, into the report sandbox",
      function () { return (areaOn() && !!W.OSAP_RB) || "Draw an area first"; }, function () { W.OSAP_RB.snipArea().then(function (c) { if (c) W.OSAP_RB.open(); }); }, drawArea],
    ["sitrep", "My work", "Situation report", "The open tab or all reports in the period, to print or save as PDF",
      function () { return !!(W.OSAP_WORK && W.OSAP_WORK.open) || "Not available for this view"; }, function () { W.OSAP_WORK.open("export"); }]
  ];
  /* the reports that are paid tools, by their id in tools/tiers.mjs TOOLS. Each tool also asks the plan itself; asked here first so
     a plan without it sees the plans, not "Draw an area first", and the list says which plan each one needs */
  var NEED = { osir: "osir", rbuild: "rbuild", rbsnip: "rbuild", sitrep: "mine", medplan: "medplan", seatransit: "sea" };
  function lockOf(id) { var T = W.OSAP_TIER; return NEED[id] && T && T.needs ? T.needs("tool", NEED[id]) : ""; }
  /* left out of the menus for everyone but the owner (tools/tiers.mjs MENU_HIDDEN) */
  function shownList() { var T = W.OSAP_TIER; return LIST.filter(function (r) { return !(NEED[r[0]] && T && T.menuHidden && T.menuHidden(NEED[r[0]])); }); }
  function find(id) { return LIST.filter(function (r) { return r[0] === id; })[0]; }
  function ready(r) { try { return r[4](); } catch (e) { return "Not available right now"; } }

  /* the menu: [group, name, what it is, [version id, label] ...]; one version = the whole row is the button */
  var MENU = [
    ["Country", "Country brief", "The open country, to print or save as PDF", ["brief", "One page"], ["report", "Full report (AI draft)"]],
    ["Country", "Daily brief", "Key events of the last 24 hours, with every source", ["daily", "Read in Today"], ["dailybrief", "PDF"]],
    ["Country", "Weather", "The country, the drawn area or a chosen spot", ["wxeasy", "Easy read"], ["wxbrief", "One page"], ["wxchart", "5-day chart"], ["wxreport", "Hour by hour"], ["illum", "Night light"]],
    ["Country", "Medical", "Plan from a point, one hospital, or the whole country", ["medplan", "Medical plan"], ["hospital", "One hospital"], ["medcountry", "Country overview"], ["seatransit", "Sea transit"]],
    ["On the map", "Timeline", "What happened, in order, with map and sources", ["timeline", "Period shown"], ["event", "Open event"], ["topic", "Tab summary"], ["cflist", "Print the list"]],
    ["On the map", "Area", "Everything inside the area you draw", ["areasum", "Summary"], ["areareport", "With maps"], ["areabrief", "Last 24 hours (PDF)"], ["rbsnip", "Map snip"]],
    ["On the map", "Route", "Along the route you plan", ["route", "Route plan"], ["routesearch", "Reports along it"]],
    ["On the map", "Report to share (PDF)", "", ["share", ""]],
    ["Products", "OSIR (Open Source Intelligence Report)", "The formal report format, with sources and SHA-256", ["osir", ""]],
    ["Products", "PowerPoint brief", "Briefing deck: bottom line, trend, map, key events and every source", ["intelbrief", ""]],
    ["Products", "Report builder", "Make a SITREP: step by step with a QC check, or the reports in the period on one page", ["rbuild", "Build a SITREP"], ["sitrep", "Quick situation report"]],
    ["Products", "Source documents", "Every document behind the reports, and any file of your own", ["sources", ""]]
  ];
  function planTag(lk) { return lk ? ' <i class="tpplan">' + esc(lk.charAt(0).toUpperCase() + lk.slice(1)) + "</i>" : ""; }
  /* the menu body: entries in groups; data-tp="@rep:<id>" is run by run() (the menu's own click handler hands it over). A version
     that needs something first is greyed and says what in its tip; tapping it takes the step, or says what to do */
  function menuHtml() {
    var groups = [], by = {}, can = {};
    shownList().forEach(function (r) { can[r[0]] = r; });
    MENU.forEach(function (m) {
      var vs = m.slice(3).filter(function (v) { return can[v[0]]; }); if (!vs.length) return;
      if (!by[m[0]]) { by[m[0]] = []; groups.push(m[0]); }
      by[m[0]].push({ name: m[1], what: m[2], vs: vs });
    });
    return groups.map(function (g) {
      return '<div class="tprg" role="group" aria-label="' + esc(g) + '"><div class="tplbl">' + esc(g) + "</div>" + by[g].map(function (e) {
        var st = e.vs.map(function (v) { var r = can[v[0]], lk = lockOf(v[0]), ok = lk ? true : ready(r); return { id: v[0], label: v[1], r: r, lk: lk, hint: ok === true ? "" : ok }; });
        if (st.length === 1) {
          var o = st[0];
          return '<button type="button" role="menuitem"' + (o.hint ? ' class="tpoff"' : "") + ' data-tp="@rep:' + o.id + '" title="' + esc(o.r[3]) + '"><b>' + esc(e.name) + planTag(o.lk) + "</b><span>" + esc(o.hint || e.what || o.r[3]) + "</span></button>";
        }
        /* nothing in the row can open yet: its line says what to do first */
        var off = st.every(function (x) { return x.hint; });
        return '<div class="tprow" role="group" aria-label="' + esc(e.name) + '"><b>' + esc(e.name) + "</b><span>" + esc(off ? st[0].hint : e.what) + '</span><div class="tpvs">' + st.map(function (x) {
          return '<button type="button" role="menuitem"' + (x.hint ? ' class="tpvoff"' : "") + ' data-tp="@rep:' + x.id + '" title="' + esc(x.r[2] + ". " + (x.hint || x.r[3])) + '" aria-label="' + esc(e.name + ": " + x.label + (x.hint ? ". " + x.hint : "")) + '">' + esc(x.label) + planTag(x.lk) + "</button>";
        }).join("") + "</div></div>";
      }).join("") + "</div>";
    }).join("");
  }
  function run(id) {
    var r = find(id); if (!r) return false;
    if (lockOf(id)) { W.OSAP_TIER.tool(NEED[id]); return false; }
    var ok = ready(r);
    if (ok === true) { r[5](); return true; }
    if (r[6]) r[6]();
    else if (W.OSAP_ATAK && W.OSAP_ATAK.toast) W.OSAP_ATAK.toast(r[2] + ": " + String(ok).charAt(0).toLowerCase() + String(ok).slice(1) + ".");
    return false;
  }
  W.OSAP_REPORTS = { menuHtml: menuHtml, menu: function () { return MENU.map(function (m) { return { name: m[1], ids: m.slice(3).map(function (v) { return v[0]; }) }; }); }, run: run, list: function () { return shownList().map(function (r) { var ok = ready(r); return { id: r[0], group: r[1], name: r[2], ready: ok === true, hint: ok === true ? "" : ok }; }); } };
})();
