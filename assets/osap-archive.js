/* AXIOM OSAP: Archive, the long-term news archive as its own section (owner 2026-12-13: "Should we make this historical search
   its own section in OSAP? Include Boolean logic and everything", then "index first, then the section"; layout approved from the
   UI deck v5, slides 35 desktop and 44 phone).
   One screen over the map, like Today: a Boolean search over every sealed day (1 Apr 2013 on: what OSAP collected, and GDELT's
   article links) answered by the word index (netlify/functions/osap-news-archive.mjs ?v=2, tools/news_wix_lib.mjs).
   - Search: the query box (AND, OR, NOT, -word, ( ), "phrase", word*, cc:, outlet:) with keys that type the operators, and
     searches saved on this device.
   - Filters: dates, countries and outlets (added to the query as cc: and outlet: terms), the two collections, hide state media,
     hide machine translated.
   - Results: how many reports match and when (a bar per month; drag across it to pick a time), the earliest report OSAP holds,
     then the reports day by day, earliest or newest first, 50 at a time, with the original link and the Wayback Machine copy;
     the loaded reports go out as CSV.
   - One report: who carried the same headline and when (the trail), where its record is kept (collection, sealed time, release,
     the day file's SHA-256 and the record's own), and the same search over the six weeks after.
   Reads only; nothing here changes a record. The server checks sign-in and plan (Full) on every call. "Earliest report OSAP holds",
   never "first report": the archive holds what OSAP collected and GDELT listed, not proof of when a story first appeared.
   Phones: the filters and a report open as sheets from the bottom. */
(function () {
  "use strict";
  if (/[?&](watchscan|wopen)=/.test(location.search)) return;
  var API = "api/news-archive", SAVE_KEY = "osap-arc-saved", STATE_KEY = "osap-arc-state";
  var GDELT = { name: "The GDELT Project", url: "https://www.gdeltproject.org/" };
  var box = null, open = false, about = null;
  var F = { q: "", from: "", to: "", ccs: [], outlets: [], osap: true, gdelt: true, hideG: false, hideM: false, order: "oldest" };
  var R = { key: "", busy: false, err: "", need: "", total: 0, exact: true, months: {}, rows: [], next: null, held: 0, notIdx: [], failed: [], earliest: null, sel: null };
  var D = { trail: null, after: null, trailKey: "", afterKey: "" };
  var LH = {};   // original link -> { busy } or the server's answer { link: ok|gone|unknown, why }: old pages rot, so a dead one is marked
  var sheet = "";   /* phones: "", "filters" or "report" */

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  /* ---------- Add to folder (owner 14 Dec 2026: "when i find a report in the archive, can i add it to my folder tree?") ----------
     A report filed in one of the analyst's folders (assets/osap-places.js, key "ar:<first 32 hex of its SHA-256>"). The folder tree
     keeps only the reference; the record as the archive answered it (headline, outlet, time, links, sealed day, release, day file
     and record SHA-256) is kept here, in this browser only, so the tree can show and reopen it. A copy of the sealed record's
     fields, never the evidence itself: the sealed day file named by release and day_sha256 stays the thing to check. */
  var FILED_KEY = "osap-arc-filed", FILED_MAX = 2000;
  var FILED_FIELDS = ["title", "outlet", "date", "day", "link", "wayback", "collection", "source", "flags", "release", "day_sha256", "sha256", "archived_at", "coverage", "via", "cc"];
  function arcId(x) { return x && /^[0-9a-f]{64}$/.test(x.sha256 || "") ? x.sha256.slice(0, 32) : ""; }
  function filed() { try { var v = JSON.parse(lsGet(FILED_KEY) || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } }
  function places() { var P = window.OSAP_PLACES; return P && P.addRef && P.state ? P : null; }
  function fileTo(x, fid) {
    var P = places(), id = arcId(x); if (!P || !id || !fid) return false;
    if (fid === "+") { fid = P.newFolder ? P.newFolder("") : ""; if (!fid) return false; }
    var all = filed(), rec = {};
    FILED_FIELDS.forEach(function (k) { if (x[k] != null) rec[k] = x[k]; });
    rec.filed_at = new Date().toISOString();
    all[id] = rec;
    /* keep what is still filed somewhere, newest first, up to FILED_MAX */
    var keep = {};
    Object.keys(all).filter(function (k) { return k === id || (P.foldersOf && P.foldersOf("ar:" + k).length); })
      .sort(function (a, b) { return String(all[b].filed_at || "").localeCompare(String(all[a].filed_at || "")); }).slice(0, FILED_MAX)
      .forEach(function (k) { keep[k] = all[k]; });
    lsSet(FILED_KEY, JSON.stringify(keep));
    return P.addRef("ar:" + id, fid);
  }
  function foldPick(x) {
    var P = places(), id = arcId(x); if (!P || !id) return "";
    var F_ = P.state().folders || [], by = {}, inF = P.foldersOf ? P.foldersOf("ar:" + id) : [];
    F_.forEach(function (f) { by[f.id] = f; });
    var depth = function (f) { var n = 0; while (f && f.parent && by[f.parent] && n < 20) { f = by[f.parent]; n++; } return n; };
    var order = [], walk = function (pid) { F_.filter(function (f) { return (f.parent || "") === pid; }).forEach(function (f) { order.push(f); walk(f.id); }); };
    walk("");
    var cur = inF.map(function (f) { return by[f] ? by[f].name : ""; }).filter(Boolean);
    return '<select class="arcfold" data-arc-fold aria-label="Add to folder"><option value="">' + esc(cur.length ? "In " + cur.join(", ") : "Add to folder") + "</option>" +
      order.map(function (f) { return '<option value="' + esc(f.id) + '"' + (inF.indexOf(f.id) >= 0 ? " disabled" : "") + ">" + "\u00a0\u00a0".repeat(depth(f)) + esc(f.name) + "</option>"; }).join("") +
      '<option value="+">New folder</option></select>';
  }
  /* the folder tree's Open: the filed report in the Archive's report panel */
  function openFiled(id) {
    var x = filed()[id]; if (!x) return false;
    show(); R.sel = x; if (matchMedia("(max-width:767px)").matches) sheet = "report"; draw(); trailSoon(); return true;
  }
  function ssGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }
  function fmtN(n) { return Number(n || 0).toLocaleString("en-US"); }
  function short(n) { return n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + " M" : n >= 1e4 ? Math.round(n / 1e3) + " K" : fmtN(n); }
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function monthName(k) { return MON[+k.slice(5, 7) - 1] + " " + k.slice(0, 4); }
  function dayLong(d) { return +d.slice(8, 10) + " " + MON[+d.slice(5, 7) - 1].toUpperCase() + " " + d.slice(0, 4); }
  function dayShort(d) { return +d.slice(8, 10) + " " + MON[+d.slice(5, 7) - 1] + " " + d.slice(0, 4); }
  function zt(date) { var m = /T(\d\d):(\d\d)/.exec(date || ""); return m ? m[1] + m[2] + "Z" : ""; }
  function addDays(d, n) { var t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
  var regionName = (function () { try { var dn = new Intl.DisplayNames(["en"], { type: "region" }); return function (c) { try { return dn.of(c.toUpperCase()); } catch (e) { return c.toUpperCase(); } }; } catch (e) { return function (c) { return c.toUpperCase(); }; } })();
  var COUNTRIES = null;
  function countries() {
    if (COUNTRIES) return COUNTRIES;
    var out = [], A = "abcdefghijklmnopqrstuvwxyz";
    for (var i = 0; i < 26; i++) for (var j = 0; j < 26; j++) { var c = A[i] + A[j], n = regionName(c); if (n && n.toUpperCase() !== c.toUpperCase() && !/Unknown/i.test(n)) out.push([c, n]); }
    out.sort(function (a, b) { return a[1] < b[1] ? -1 : 1; });
    return (COUNTRIES = out);
  }

  /* ---------- the query sent: the box, plus the countries and outlets picked as filters ---------- */
  function fullQuery() {
    var q = F.q.trim(), parts = [];
    if (q) parts.push(F.ccs.length || F.outlets.length ? "(" + q + ")" : q);
    if (F.ccs.length) parts.push(F.ccs.length === 1 ? "cc:" + F.ccs[0] : "(" + F.ccs.map(function (c) { return "cc:" + c; }).join(" OR ") + ")");
    if (F.outlets.length) parts.push(F.outlets.length === 1 ? "outlet:" + F.outlets[0] : "(" + F.outlets.map(function (o) { return "outlet:" + o; }).join(" OR ") + ")");
    return parts.join(" ");
  }
  function params(extra) {
    var p = ["v=2", "q=" + encodeURIComponent(fullQuery())];
    if (F.from) p.push("from=" + F.from);
    if (F.to) p.push("to=" + F.to);
    if (F.osap !== F.gdelt) p.push("col=" + (F.osap ? "osap" : "gdelt"));
    var hide = (F.hideG ? "g" : "") + (F.hideM ? (F.hideG ? "," : "") + "m" : "");
    if (hide) p.push("hide=" + hide);
    for (var k in extra) if (extra[k] != null && extra[k] !== "") p.push(k + "=" + encodeURIComponent(extra[k]));
    return p.join("&");
  }
  function call(qs) {
    var t = window.OSAP_TIER, tok = t && t.token ? t.token() : Promise.resolve(null);
    return tok.then(function (a) { return fetch(API + "?" + qs, { headers: a ? { authorization: "Bearer " + a } : {}, cache: "no-store" }); })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._s = r.status; return j; }); });
  }
  function errOf(j) {
    if (j._s === 401) return { need: "signin", err: "Sign in with a Full plan to search the archive." };
    if (j._s === 402) return { need: "plan", err: "Searching the archive needs the Full plan." };
    if (j._s === 404) return { err: "The archive is searched on the OSAP site." };
    if (j._s === 503) return { err: "The archive's word index is still being built. Try again within the hour." };
    if (j._s !== 200) return { err: j.error || "The archive could not be searched just now." };
    return null;
  }
  function netErr() { return navigator.onLine === false ? "Offline: the archive needs a connection." : "The archive could not be searched just now."; }

  /* ---------- searching ---------- */
  function search() {
    if (!fullQuery()) { R = blank(); R.err = "Type a word to search for."; draw(); return; }
    if (!F.osap && !F.gdelt) { R = blank(); R.err = "Pick at least one collection."; draw(); return; }
    saveState();
    var key = params({}) + "&order=" + F.order;
    R = blank(); R.key = key; R.busy = true; D = { trail: null, after: null, trailKey: "", afterKey: "" }; draw();
    var first = call(params({ order: F.order }));
    var early = F.order === "oldest" ? first : call(params({ order: "oldest" }));
    first.then(function (j) {
      if (R.key !== key) return;
      R.busy = false;
      var e = errOf(j); if (e) { R.err = e.err; R.need = e.need || ""; draw(); return; }
      take(j);
      if (R.rows.length) R.sel = R.rows[0];
      draw(); trailSoon();
    }).catch(function () { if (R.key !== key) return; R.busy = false; R.err = netErr(); draw(); });
    early.then(function (j) { if (R.key !== key || j._s !== 200) return; R.earliest = (j.results || [])[0] || null; if (R.earliest) health(R.earliest.link); draw(); }).catch(function () {});
  }
  function blank() { return { key: "", busy: false, err: "", need: "", total: 0, exact: true, months: {}, rows: [], next: null, held: 0, notIdx: [], failed: [], earliest: null, sel: null }; }
  function take(j) {
    R.total = j.total || 0; R.exact = j.exact !== false; R.months = j.months || {}; R.held = j.held_back || 0;
    R.notIdx = j.not_indexed || []; R.failed = j.failed || [];
    R.rows = R.rows.concat(j.results || []); R.next = j.next == null ? null : j.next;
  }
  function more() {
    if (R.busy || R.next == null) return;
    var key = R.key; R.busy = true; draw();
    call(params({ order: F.order, cursor: R.next })).then(function (j) {
      if (R.key !== key) return; R.busy = false;
      var e = errOf(j); if (e) { R.err = e.err; draw(); return; }
      var tot = R.total, mo = R.months; take(j); R.total = tot; R.months = mo; draw();
    }).catch(function () { if (R.key !== key) return; R.busy = false; R.err = netErr(); draw(); });
  }
  /* the trail: the same headline, as a phrase, from three days before to a month after; and the same search over six weeks after */
  function titleWords(t) { return String(t || "").replace(/["()*:]/g, " ").split(/\s+/).filter(function (w) { return /[\p{L}\p{N}]{2,}/u.test(w); }).slice(0, 10); }
  var trT = 0;
  function trailSoon() { clearTimeout(trT); trT = setTimeout(trail, 120); }
  function health(u) {
    if (!/^https?:\/\//.test(u || "") || LH[u]) return;
    LH[u] = { busy: true };
    call("check=" + encodeURIComponent(u)).then(function (j) { LH[u] = j._s === 200 && j.link ? { link: j.link, why: j.why || "" } : { link: "unknown" }; if (j._s !== 200 && j._s !== 401 && j._s !== 402) delete LH[u]; draw(); })
      .catch(function () { delete LH[u]; });
  }
  function gone(x) { var h = x && LH[x.link]; return !!(h && h.link === "gone"); }
  function trail() {
    var x = R.sel; if (!x) return;
    health(x.link);
    var ws = titleWords(x.title), tk = x.sha256;
    if (D.trailKey !== tk && ws.length >= 2) {
      D.trailKey = tk; D.trail = { busy: true, rows: [] };
      var qs = "v=2&q=" + encodeURIComponent('"' + ws.join(" ") + '"') + "&from=" + addDays(x.day, -3) + "&to=" + addDays(x.day, 30) + "&order=oldest";
      call(qs).then(function (j) { if (D.trailKey !== tk) return; D.trail = { busy: false, rows: j._s === 200 ? (j.results || []) : [], err: j._s === 200 ? "" : "The trail could not be read." }; draw(); })
        .catch(function () { if (D.trailKey !== tk) return; D.trail = { busy: false, rows: [], err: netErr() }; draw(); });
    } else if (ws.length < 2) { D.trailKey = tk; D.trail = { busy: false, rows: [x] }; }
    if (D.afterKey !== tk) {
      D.afterKey = tk; D.after = { busy: true, rows: [] };
      var save = { from: F.from, to: F.to }; F.from = addDays(x.day, 1); F.to = addDays(x.day, 42);
      var qa = params({ order: "oldest" }); F.from = save.from; F.to = save.to;
      call(qa).then(function (j) { if (D.afterKey !== tk) return; D.after = { busy: false, rows: j._s === 200 ? (j.results || []).slice(0, 5) : [], total: j.total || 0 }; draw(); })
        .catch(function () { if (D.afterKey !== tk) return; D.after = { busy: false, rows: [] }; draw(); });
    }
    draw();
  }

  /* ---------- drawing ---------- */
  function words() {
    var out = [];
    String(fullQuery()).replace(/"([^"]*)"/g, function (m, p) { out.push(p); return " "; }).split(/[\s()]+/).forEach(function (t) {
      if (!t || /^(AND|OR|NOT)$/.test(t) || t[0] === "-" || /^(cc|country|outlet|source):/i.test(t)) return;
      out.push(t.replace(/^title:/i, ""));
    });
    return out.filter(function (w) { return w.replace(/\*$/, "").length >= 2; });
  }
  function mark(text) {
    var ws = words(); if (!ws.length) return esc(text);
    var re;
    try { re = new RegExp("(" + ws.map(function (w) { var star = /\*$/.test(w); w = w.replace(/\*$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); return "\\b" + w + (star ? "[\\p{L}\\p{N}]*" : "\\b"); }).join("|") + ")", "giu"); } catch (e) { return esc(text); }
    var out = "", last = 0, s = String(text || ""), m;
    while ((m = re.exec(s))) { if (!m[0]) { re.lastIndex++; continue; } out += esc(s.slice(last, m.index)) + "<mark>" + esc(m[0]) + "</mark>"; last = m.index + m[0].length; }
    return out + esc(s.slice(last));
  }
  function colTag(x) { return x.collection === "gdelt" ? '<a class="arctag" href="' + GDELT.url + '" target="_blank" rel="noopener noreferrer" title="Article link from GDELT\'s event lists: ' + GDELT.name + '">GDELT</a>' : '<span class="arctag" title="Collected by OSAP">OSAP</span>'; }
  function flagTags(x) {
    var f = x.flags || "", h = "";
    if (/u/.test(f)) h += '<span class="arctag arcq" title="GDELT lists links, not headlines: this one is read from the link">Headline from the link</span>';
    if (/g/.test(f)) h += '<span class="arctag arcq">State media</span>';
    if (/m/.test(f)) h += '<span class="arctag arcq">Machine translated</span>';
    return h;
  }
  /* the original link, or, once the check finds the page gone, a muted "Original gone" (still openable) */
  function orig(x, label, cls) {
    if (!gone(x)) return link(x.link, label, cls);
    return /^https?:\/\//.test(x.link || "") ? '<a class="' + (cls || "arcln") + ' arcdead" href="' + esc(x.link) + '" target="_blank" rel="noopener noreferrer" title="' + esc(LH[x.link].why || "The original page is gone.") + '">Original gone ↗</a>' : "";
  }
  /* a second archive for when the Wayback Machine will not connect: archive.today's list of its captures of the link */
  function atoday(x) { return /^https?:\/\//.test(x && x.link || "") ? "https://archive.ph/" + x.link : ""; }
  function link(href, label, cls) { return /^https?:\/\//.test(href || "") ? '<a class="' + (cls || "arcln") + '" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + esc(label) + " ↗</a>" : ""; }

  function headHtml() {
    var a = about, sub = a && a.first ? "1 " + MON[+a.first.slice(5, 7) - 1] + " " + a.first.slice(0, 4) + " to " + dayShort(a.last) + " · " + short(a.n) + " reports" : "";
    return '<div class="arctop"><img class="arcmark" src="assets/logo-cover.webp" alt="AXIOM OSAP" width="44" height="44"><div class="arcbrand"><b>Archive</b>' +
      (sub ? '<span class="arcsub"><span class="arcdot"></span>' + esc(sub) + "</span>" : "") + "</div>" +
      '<nav class="arcnav" aria-label="Sections"><button type="button" data-arc-go="today">Today</button><button type="button" data-arc-go="map">Map</button><button type="button" aria-current="page" class="on">Archive</button></nav></div>';
  }
  var KEYS = [["AND", " AND "], ["OR", " OR "], ["NOT", " NOT "], ["( )", "()"], ['" "', '""'], ["word*", "*"], ["outlet:", " outlet:"], ["cc:", " cc:"]];
  function searchHtml() {
    var sv = saved();
    return '<section class="arccard arcsearch" aria-label="Search"><div class="arch"><h2>Search</h2>' + (F.q ? '<button type="button" class="arcbtn arcsm" data-arc="clear">Clear</button>' : "") + "</div>" +
      '<textarea id="arc-q" rows="3" spellcheck="false" autocomplete="off" aria-label="Search the archive" placeholder="narathiwat AND (gunman OR &quot;shot dead&quot;) NOT exercise">' + esc(F.q) + "</textarea>" +
      '<div class="arckeys" role="group" aria-label="Insert an operator">' + KEYS.map(function (k, i) { return '<button type="button" data-arc-key="' + i + '">' + esc(k[0]) + "</button>"; }).join("") + "</div>" +
      '<div class="arcgo"><button type="button" class="arcbtn arcpri" data-arc="search">Search</button>' + (F.q.trim() ? '<button type="button" class="arcbtn" data-arc="save">Save</button>' : "") + "</div>" +
      (sv.length ? '<div class="arcsaved"><h3>Saved searches</h3>' + sv.map(function (s, i) {
        return '<div class="arcsv"><button type="button" class="arcsvq" data-arc-load="' + i + '">' + esc(s.q) + '</button><span class="arcsvd">' + esc(dayShort(s.at).replace(/ \d{4}$/, "")) + '</span><button type="button" class="arcx" data-arc-del="' + i + '" aria-label="Remove saved search">×</button></div>';
      }).join("") + "</div>" : "") + "</section>";
  }
  function chips(list, kind) {
    return list.map(function (v) { return '<span class="arcchip">' + esc(kind === "cc" ? regionName(v) : v) + '<button type="button" class="arcx" data-arc-rm="' + kind + ":" + esc(v) + '" aria-label="Remove ' + esc(v) + '">×</button></span>'; }).join("");
  }
  function filtersHtml() {
    var c = (about && about.collections) || {};
    var n = (F.from || F.to ? 1 : 0) + F.ccs.length + F.outlets.length + (F.osap !== F.gdelt ? 1 : 0) + (F.hideG ? 1 : 0) + (F.hideM ? 1 : 0);
    return '<section class="arccard arcfilt" aria-label="Filters"><div class="arch"><h2>Filters</h2>' + (n ? '<button type="button" class="arcbtn arcsm" data-arc="fclear">Clear</button>' : "") +
      '<button type="button" class="arcx arcshut" data-arc="sheetclose" aria-label="Close filters">×</button></div>' +
      '<h3>Dates</h3><div class="arcdates"><input type="date" id="arc-from" aria-label="From" value="' + esc(F.from) + '" min="2013-04-01"><input type="date" id="arc-to" aria-label="To" value="' + esc(F.to) + '" min="2013-04-01"></div>' +
      '<h3>Countries</h3><div class="arcchips">' + chips(F.ccs, "cc") + '<input id="arc-cc" list="arc-ccl" placeholder="+ Add" aria-label="Add a country" autocomplete="off"><datalist id="arc-ccl">' +
      countries().map(function (x) { return '<option value="' + esc(x[1]) + '">'; }).join("") + "</datalist></div>" +
      '<h3>Outlets</h3><div class="arcchips">' + chips(F.outlets, "o") + '<input id="arc-out" placeholder="+ Add" aria-label="Add an outlet or web address" autocomplete="off"></div>' +
      '<h3>Collections</h3><label class="arccol"><input type="checkbox" data-arc-col="osap"' + (F.osap ? " checked" : "") + '> Collected by OSAP<span>' + (c.osap ? short(c.osap.n) : "") + "</span></label>" +
      '<label class="arccol"><input type="checkbox" data-arc-col="gdelt"' + (F.gdelt ? " checked" : "") + '> GDELT link lists<span>' + (c.gdelt ? short(c.gdelt.n) : "") + "</span></label>" +
      '<h3>Sources</h3><label class="arcsw"><span>Hide state media</span><input type="checkbox" role="switch" data-arc-hide="g"' + (F.hideG ? " checked" : "") + "></label>" +
      '<label class="arcsw"><span>Hide machine translated</span><input type="checkbox" role="switch" data-arc-hide="m"' + (F.hideM ? " checked" : "") + "></label>" +
      '<button type="button" class="arcbtn arcpri arcshow" data-arc="apply">' + (R.total && !R.busy ? "Show " + fmtN(R.total) + (R.total === 1 ? " report" : " reports") : "Search") + "</button></section>";
  }
  /* a bar per month from the archive's first month to its last; drag across to pick a time */
  var M0 = "2013-04";
  function monthsAll() {
    var last = (about && about.last ? about.last : new Date().toISOString()).slice(0, 7), out = [], y = +M0.slice(0, 4), m = +M0.slice(5, 7);
    while (true) { var k = y + "-" + (m < 10 ? "0" : "") + m; out.push(k); if (k >= last || out.length > 400) break; m++; if (m > 12) { m = 1; y++; } }
    return out;
  }
  function chartHtml() {
    var ms = monthsAll(), max = 1, W = ms.length;
    ms.forEach(function (k) { if ((R.months[k] || 0) > max) max = R.months[k]; });
    var sel = function (k) { return (!F.from || k >= F.from.slice(0, 7)) && (!F.to || k <= F.to.slice(0, 7)); }, any = F.from || F.to;
    var bars = ms.map(function (k, i) {
      var v = R.months[k] || 0, h = v ? Math.max(2, Math.round(Math.sqrt(v / max) * 60)) : 0;
      return h ? '<rect x="' + i + '" y="' + (62 - h) + '" width=".8" height="' + h + '" class="' + (any && sel(k) ? "on" : "") + '"><title>' + monthName(k) + ": " + fmtN(v) + "</title></rect>" : "";
    }).join("");
    return '<svg class="arcbars" viewBox="0 0 ' + W + ' 78" preserveAspectRatio="none" role="img" aria-label="Matches per month, ' + monthName(ms[0]) + " to " + monthName(ms[W - 1]) + '. Drag across to pick a time." data-n="' + W + '">' +
      '<rect x="0" y="0" width="' + W + '" height="62" class="arcbg"/>' + bars + '<rect class="arcbrush" x="0" y="0" width="0" height="62"/></svg>' +
      '<div class="arcyears" aria-hidden="true">' + ms.map(function (k, i) { return k.slice(5) === "01" || i === 0 ? '<span' + (+k.slice(0, 4) % 3 ? ' class="arcy2"' : "") + ' style="left:' + (100 * i / W).toFixed(2) + '%">' + k.slice(0, 4) + "</span>" : ""; }).join("") + "</div>" + (any ? '<p class="arcrange">' + esc(rangeText()) + ' <button type="button" class="arcbtn arcsm" data-arc="dclear">All dates</button></p>' : "");
  }
  function rangeText() { return (F.from ? dayShort(F.from) : "Apr 2013") + " to " + (F.to ? dayShort(F.to) : "now") + " selected"; }
  function summaryHtml() {
    var ks = Object.keys(R.months).filter(function (k) { return R.months[k]; }).sort(), span = ks.length ? " · " + monthName(ks[0]) + " to " + monthName(ks[ks.length - 1]) : "";
    var h = '<section class="arccard arcsum" aria-label="When"><div class="arch arcsumh"><p aria-live="polite"><b>' + (R.exact ? "" : "Up to ") + fmtN(R.total) + (R.total === 1 ? " report" : " reports") + "</b>" + esc(span) + "</p>" +
      '<div class="arcseg" role="group" aria-label="Order"><button type="button" data-arc-order="oldest" aria-pressed="' + (F.order === "oldest") + '">Earliest first</button><button type="button" data-arc-order="newest" aria-pressed="' + (F.order === "newest") + '">Newest first</button></div>' +
      (R.rows.length ? '<button type="button" class="arcbtn arcsm" data-arc="csv">Export CSV</button>' : "") + "</div>" + chartHtml();
    if (!R.exact) h += '<p class="arcnote">A phrase is counted as all its words; each report is checked for the exact phrase as it loads.</p>';
    if (R.held) h += '<p class="arcnote">' + fmtN(R.held) + " reports from sources that don't allow commercial use are not shown.</p>";
    R.notIdx.forEach(function (x) { h += '<p class="arcnote">' + (x.collection === "gdelt" ? "GDELT" : "OSAP") + " days " + esc(dayShort(x.from)) + " to " + esc(dayShort(x.to)) + " are not in the word index yet (" + fmtN(x.days) + " days). They are added within the hour.</p>"; });
    if (R.failed.length) h += '<p class="arcnote arcbad">' + R.failed.length + (R.failed.length === 1 ? " part" : " parts") + " of the index could not be read just now, so the counts are short.</p>";
    return h + "</section>";
  }
  function earliestHtml() {
    var x = R.earliest; if (!x) return "";
    return '<section class="arccard arcfirst" aria-label="Earliest report OSAP holds"><h3>Earliest report OSAP holds</h3>' +
      '<button type="button" class="arcft" data-arc-early>' + mark(x.title) + "</button>" +
      '<p class="arcmeta">' + esc(dayShort(x.day)) + " " + esc(zt(x.date)) + " · " + esc(x.outlet || "") + " " + colTag(x) + flagTags(x) +
      '<span class="arclinks">' + orig(x, "Original") + link(x.wayback, "Wayback") + link(atoday(x), "archive.today") + "</span></p></section>";
  }
  function resultsHtml() {
    var h = '<section class="arccard arcres" aria-label="Reports">', lastDay = "", n = {};
    R.rows.forEach(function (x) { n[x.day] = (n[x.day] || 0) + 1; });
    R.rows.forEach(function (x, i) {
      if (x.day !== lastDay) { lastDay = x.day; h += '<h3 class="arcday">' + esc(dayLong(x.day)) + " · " + n[x.day] + (n[x.day] === 1 ? " REPORT" : " REPORTS") + "</h3>"; }
      h += '<article class="arcrow' + (R.sel && x.sha256 === R.sel.sha256 ? " sel" : "") + '"><button type="button" class="arcpick" data-arc-sel="' + i + '"><span class="arct">' + esc(zt(x.date)) + '</span><span class="arco">' + esc(x.outlet || "") + '</span><span class="arch3">' + mark(x.title) + "</span></button>" +
        '<span class="arcrt">' + colTag(x) + orig(x, "Original", "arcln arcorig") + link(x.wayback, "Wayback") + link(atoday(x), "archive.today") + "</span></article>";
    });
    if (R.next != null) h += '<p class="arcmore"><button type="button" class="arcbtn" data-arc="more"' + (R.busy ? " disabled" : "") + ">" + (R.busy ? "Loading…" : "Load more (" + fmtN(Math.max(0, R.total - R.next)) + ")") + "</button></p>";
    return h + "</section>";
  }
  function trailHtml(x) {
    var t = D.trail, h = '<section class="arccard arctrail" aria-label="Trail"><div class="arch"><h2>Trail</h2><button type="button" class="arcx arcshut" data-arc="sheetclose" aria-label="Close">×</button></div><p class="arctt">' + esc(x.title) + "</p>" +
      '<p class="arcmeta">' + esc(dayShort(x.day)) + " " + esc(zt(x.date)) + " · " + esc(x.outlet || "") + " " + colTag(x) + flagTags(x) + "</p>";
    if (!t || t.busy) return h + '<p class="arcnote">Looking for who carried it…</p></section>';
    var rows = t.rows.length ? t.rows : [x], seen = {}, list = [];
    rows.forEach(function (r) { var k = (r.outlet || "") + "|" + r.date; if (!seen[k]) { seen[k] = 1; list.push(r); } });
    var t0 = Date.parse(list[0].date + "Z"), outlets = {};
    list.forEach(function (r) { outlets[r.outlet] = 1; });
    h += "<h3>Who carried it</h3><ol class=\"arcwho\">" + list.slice(0, 12).map(function (r, i) {
      var d = (Date.parse(r.date + "Z") - t0) / 6e4, when = i === 0 ? dayShort(r.day).replace(/ \d{4}$/, "") + " " + zt(r.date) : "+" + (d >= 1440 ? Math.floor(d / 1440) + " d " : "") + (d % 1440 >= 60 ? Math.floor((d % 1440) / 60) + " h " : "") + Math.round(d % 60) + " m";
      return '<li><span class="arct">' + esc(when) + '</span><span class="arcdot2' + (i === 0 ? " first" : "") + '"></span><b>' + esc(r.outlet || "") + "</b>" + (i === 0 ? ' <span class="arcsoft">earliest OSAP holds</span>' : "") + "</li>";
    }).join("") + "</ol>";
    h += '<p class="arcsoft">' + Object.keys(outlets).length + (Object.keys(outlets).length === 1 ? " outlet" : " outlets") + " with the same headline within a month" + (t.err ? " · " + esc(t.err) : "") + "</p>";
    return h + "</section>";
  }
  function provHtml(x) {
    var cov = x.coverage && x.coverage.missing ? (x.coverage.files - x.coverage.missing) + " of " + x.coverage.files + " source files" : "complete";
    var at = /^(\d{4}-\d\d-\d\d)T(\d\d):(\d\d)/.exec(x.archived_at || ""), sealed = at ? dayShort(at[1]) + " " + at[2] + at[3] + "Z" : "";
    var row = function (k, v, code) { return "<dt>" + k + "</dt><dd" + (code ? ' class="arcode"' : "") + ">" + v + "</dd>"; };
    return '<section class="arccard arcprov" aria-label="Provenance"><h2>Provenance</h2><dl>' +
      row("Collection", x.collection === "gdelt" ? 'GDELT link list (<a href="' + GDELT.url + '" target="_blank" rel="noopener noreferrer">' + GDELT.name + "</a>)" : "Collected by OSAP") +
      row("Sealed", esc(sealed)) +
      row("Release", esc(x.release || ""), true) + row("Day file", esc(cov) + " · locked") +
      row("Day SHA-256", '<span title="' + esc(x.day_sha256) + '">' + esc(String(x.day_sha256 || "").slice(0, 24)) + "…</span>", true) +
      row("Record SHA-256", '<span title="' + esc(x.sha256) + '">' + esc(String(x.sha256 || "").slice(0, 24)) + "…</span>", true) + "</dl></section>";
  }
  function afterHtml() {
    var a = D.after;
    if (!a) return "";
    var h = '<section class="arccard arcafter" aria-label="Same search, six weeks after"><h2>Same search, six weeks after</h2>';
    if (a.busy) return h + '<p class="arcnote">Searching…</p></section>';
    if (!a.rows.length) return h + '<p class="arcnote">Nothing in the six weeks after.</p></section>';
    return h + a.rows.map(function (r) { return '<p class="arcaf"><span class="arct">' + esc(dayShort(r.day).replace(/ \d{4}$/, "")) + "</span> " + link(r.link, r.title, "arcafl") + ' <span class="arcsoft">' + esc(r.outlet || "") + "</span></p>"; }).join("") +
      (a.total > a.rows.length ? '<p class="arcsoft">' + fmtN(a.total) + " in all</p>" : "") + "</section>";
  }
  function sideHtml() {
    var x = R.sel; if (!x) return "";
    return trailHtml(x) + provHtml(x) + afterHtml() +
      '<section class="arccard arcacts" aria-label="Open">' + foldPick(x) + (gone(x) ? link(x.wayback, "Wayback", "arcbtn arcpri") + link(atoday(x), "archive.today", "arcbtn") + orig(x, "", "arcbtn") : link(x.wayback, "Wayback", "arcbtn") + link(atoday(x), "archive.today", "arcbtn") + link(x.link, "Open original", "arcbtn arcpri")) + "</section>";
  }
  function gateHtml() {
    var h = '<section class="arccard arcgate"><p>' + esc(R.err) + "</p>";
    if (R.need === "signin" || R.need === "plan") h += '<button type="button" class="arcbtn arcpri" data-arc="plans">' + (R.need === "signin" ? "Sign in" : "See plans") + "</button>";
    return h + "</section>";
  }
  function introHtml() {
    return '<section class="arccard arcintro"><p>Every report OSAP has sealed since 1 April 2013, with GDELT\'s article links: headline, outlet, date and link. Words side by side must all be there; use OR, NOT, brackets, "a phrase", word* and cc:th.</p></section>';
  }
  function mainHtml() {
    if (R.busy && !R.rows.length) return '<section class="arccard"><p class="arcnote" aria-live="polite">Searching ' + (about ? short(about.n) + " reports" : "the archive") + "…</p></section>";
    if (R.err && !R.rows.length) return gateHtml();
    if (!R.key) return introHtml();
    var h = summaryHtml();
    if (!R.rows.length) return h + '<section class="arccard"><p>' + (R.total && !R.exact && R.next == null ? "None of the " + fmtN(R.total) + (R.total === 1 ? " report" : " reports") + " with all these words has the exact phrase." : "No reports match.") + " Try fewer words, OR between them, or a wider time.</p></section>";
    return h + earliestHtml() + resultsHtml() + (R.err ? gateHtml() : "") +
      '<p class="arcfoot">Earliest report OSAP holds, from what OSAP collected and GDELT\'s article lists: not proof of when a story first appeared. GDELT links: <a href="' + GDELT.url + '" target="_blank" rel="noopener noreferrer">' + GDELT.name + "</a>. Each record names its sealed day file and SHA-256.</p>";
  }
  function filterChipsHtml() {
    var n = (F.from || F.to ? 1 : 0) + F.ccs.length + F.outlets.length + (F.osap !== F.gdelt ? 1 : 0) + (F.hideG ? 1 : 0) + (F.hideM ? 1 : 0);
    var h = '<div class="arcfrow"><button type="button" class="arcfbtn' + (n ? " on" : "") + '" data-arc="sheetfilters">Filters' + (n ? " " + n : "") + "</button>";
    if (F.from || F.to) h += '<span class="arcfc">' + esc((F.from || "2013").slice(0, 4) + " to " + (F.to || "now").slice(0, 4)) + "</span>";
    F.ccs.forEach(function (c) { h += '<span class="arcfc">' + esc(regionName(c)) + "</span>"; });
    return h + "</div>";
  }
  var drawing = false;
  function draw() {
    if (!box || !open) return;
    /* replacing the screen blurs a box with an edited value, whose change event would draw again inside this draw */
    if (drawing) return;
    drawing = true;
    try { drawNow(); } finally { drawing = false; }
  }
  function drawNow() {
    var ta = document.getElementById("arc-q"), focus = document.activeElement && document.activeElement.id, cur = ta ? [ta.selectionStart, ta.selectionEnd] : null;
    var scr = box.querySelector(".arcmid"), y = scr ? scr.scrollTop : 0, y2 = box.scrollTop;
    box.className = sheet ? "sheet-" + sheet : "";
    box.innerHTML = '<div class="arcwrap">' + headHtml() + '<div class="arcgrid' + (R.sel ? " has-side" : "") + '"><div class="arcleft">' + searchHtml() + filterChipsHtml() + filtersHtml() + "</div>" +
      '<div class="arcmid">' + mainHtml() + '</div><div class="arcside">' + sideHtml() + "</div></div></div>" + (sheet ? '<div class="arcveil" data-arc="sheetclose"></div>' : "");
    var s2 = box.querySelector(".arcmid"); if (s2) s2.scrollTop = y; box.scrollTop = y2;
    if (focus) { var el = document.getElementById(focus); if (el) { try { el.focus({ preventScroll: true }); if (cur && el.setSelectionRange) el.setSelectionRange(cur[0], cur[1]); } catch (e) {} } }
  }

  /* ---------- saved searches (this device only) ---------- */
  function saved() { try { var v = JSON.parse(lsGet(SAVE_KEY) || "[]"); return Array.isArray(v) ? v.slice(0, 20) : []; } catch (e) { return []; } }
  function saveSearch() {
    var q = F.q.trim(); if (!q) return;
    var s = saved().filter(function (x) { return x.q !== q; });
    s.unshift({ q: q, f: { from: F.from, to: F.to, ccs: F.ccs, outlets: F.outlets, osap: F.osap, gdelt: F.gdelt, hideG: F.hideG, hideM: F.hideM }, at: new Date().toISOString().slice(0, 10) });
    lsSet(SAVE_KEY, JSON.stringify(s.slice(0, 20))); draw();
  }
  function saveState() { ssSet(STATE_KEY, JSON.stringify(F)); }
  function loadState() { try { var v = JSON.parse(ssGet(STATE_KEY) || "null"); if (v && typeof v.q === "string") F = Object.assign(F, v); } catch (e) {} }

  function csv() {
    var cols = ["date", "title", "outlet", "link", "wayback", "collection", "day", "day_sha256", "sha256", "release", "flags"];
    var q = function (v) { v = String(v == null ? "" : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var text = cols.join(",") + "\n" + R.rows.map(function (x) { return cols.map(function (c) { return q(x[c]); }).join(","); }).join("\n") + "\n";
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    a.download = "osap-archive-" + new Date().toISOString().slice(0, 10) + ".csv"; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  /* ---------- the bar chart brush ---------- */
  var drag = null;
  function monthAt(svg, clientX) { var r = svg.getBoundingClientRect(), n = +svg.getAttribute("data-n"), i = Math.max(0, Math.min(n - 1, Math.floor((clientX - r.left) / r.width * n))); return { i: i, k: monthsAll()[i] }; }
  function brushTo(svg, a, b) { var lo = Math.min(a, b), hi = Math.max(a, b), br = svg.querySelector(".arcbrush"); if (br) { br.setAttribute("x", lo); br.setAttribute("width", hi - lo + 1); } }
  function lastDayOf(k) { var y = +k.slice(0, 4), m = +k.slice(5, 7); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); }

  /* ---------- events ---------- */
  function insertKey(i) {
    var ta = document.getElementById("arc-q"); if (!ta) return;
    var k = KEYS[i][1], s = ta.selectionStart || ta.value.length, e = ta.selectionEnd || s, v = ta.value, mid = v.slice(s, e), ins, caret;
    if (k === "()" || k === '""') { ins = k[0] + mid + k[1]; caret = s + 1 + mid.length + (mid ? 1 : 0); }
    else if (k === "*") { ins = mid + "*"; caret = s + ins.length; }
    else { ins = (s && /\s$/.test(v.slice(0, s)) ? k.replace(/^ /, "") : k) + mid; caret = s + ins.length; }
    ta.value = v.slice(0, s) + ins + v.slice(e); F.q = ta.value;
    ta.focus(); ta.setSelectionRange(caret, caret);
  }
  function addCountry(v) {
    v = String(v || "").trim(); if (!v) return;
    var hit = countries().filter(function (x) { return x[1].toLowerCase() === v.toLowerCase() || x[0] === v.toLowerCase(); })[0];
    if (hit && F.ccs.indexOf(hit[0]) < 0) F.ccs.push(hit[0]);
    draw();
  }
  function addOutlet(v) { v = String(v || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").replace(/\s+/g, "_"); if (v && F.outlets.indexOf(v) < 0) F.outlets.push(v.slice(0, 60)); draw(); }
  function bind() {
    box.addEventListener("click", function (e) {
      var t = e.target.closest ? e.target : null; if (!t) return;
      var b;
      if ((b = t.closest("[data-arc-go]"))) { var g = b.getAttribute("data-arc-go"); hide(); if (g === "today" && window.OSAP_TODAY) window.OSAP_TODAY.show(); return; }
      if ((b = t.closest("[data-arc-key]"))) { insertKey(+b.getAttribute("data-arc-key")); return; }
      if ((b = t.closest("[data-arc-sel]"))) { R.sel = R.rows[+b.getAttribute("data-arc-sel")] || null; if (matchMedia("(max-width:767px)").matches) sheet = "report"; draw(); trailSoon(); return; }
      if ((b = t.closest("[data-arc-early]"))) {
        R.sel = R.earliest; if (matchMedia("(max-width:767px)").matches) sheet = "report"; draw(); trailSoon(); return;
      }
      if ((b = t.closest("[data-arc-order]"))) { var o = b.getAttribute("data-arc-order"); if (o !== F.order) { F.order = o; search(); } return; }
      if ((b = t.closest("[data-arc-load]"))) { var s = saved()[+b.getAttribute("data-arc-load")]; if (s) { F = Object.assign(F, s.f || {}, { q: s.q }); search(); } return; }
      if ((b = t.closest("[data-arc-del]"))) { var sv = saved(); sv.splice(+b.getAttribute("data-arc-del"), 1); lsSet(SAVE_KEY, JSON.stringify(sv)); draw(); return; }
      if ((b = t.closest("[data-arc-rm]"))) { var p = b.getAttribute("data-arc-rm").split(":"), list = p[0] === "cc" ? F.ccs : F.outlets, at = list.indexOf(p.slice(1).join(":")); if (at >= 0) list.splice(at, 1); draw(); return; }
      if ((b = t.closest("[data-arc]"))) {
        var a = b.getAttribute("data-arc");
        if (a === "search" || a === "apply") { sheet = ""; search(); }
        else if (a === "clear") { F.q = ""; R = blank(); saveState(); draw(); var ta = document.getElementById("arc-q"); if (ta) ta.focus(); }
        else if (a === "save") saveSearch();
        else if (a === "more") more();
        else if (a === "csv") csv();
        else if (a === "plans") { if (window.OSAP_TIER) window.OSAP_TIER.open(); }
        else if (a === "fclear") { F.from = F.to = ""; F.ccs = []; F.outlets = []; F.osap = F.gdelt = true; F.hideG = F.hideM = false; draw(); }
        else if (a === "dclear") { F.from = F.to = ""; search(); }
        else if (a === "sheetfilters") { sheet = "filters"; draw(); }
        else if (a === "sheetclose") { sheet = ""; draw(); }
      }
    });
    box.addEventListener("input", function (e) { if (e.target.id === "arc-q") F.q = e.target.value; });
    box.addEventListener("keydown", function (e) {
      if (e.target.id === "arc-q" && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); F.q = e.target.value; search(); }
      if (e.target.id === "arc-cc" && e.key === "Enter") { e.preventDefault(); var v = e.target.value; e.target.value = ""; addCountry(v); }
      if (e.target.id === "arc-out" && e.key === "Enter") { e.preventDefault(); var w = e.target.value; e.target.value = ""; addOutlet(w); }
    });
    box.addEventListener("change", function (e) {
      var t = e.target;
      if (t.id === "arc-from") F.from = /^\d{4}-\d\d-\d\d$/.test(t.value) ? t.value : "";
      else if (t.id === "arc-to") F.to = /^\d{4}-\d\d-\d\d$/.test(t.value) ? t.value : "";
      else if (t.id === "arc-cc") addCountry(t.value);
      else if (t.id === "arc-out") addOutlet(t.value);
      else if (t.hasAttribute("data-arc-col")) { F[t.getAttribute("data-arc-col")] = t.checked; }
      else if (t.hasAttribute("data-arc-fold")) { var fv = t.value; t.value = ""; if (fv && R.sel) fileTo(R.sel, fv); draw(); return; }
      else if (t.hasAttribute("data-arc-hide")) { if (t.getAttribute("data-arc-hide") === "g") F.hideG = t.checked; else F.hideM = t.checked; }
    });
    box.addEventListener("pointerdown", function (e) {
      var svg = e.target.closest && e.target.closest(".arcbars"); if (!svg) return;
      var m = monthAt(svg, e.clientX); drag = { svg: svg, a: m.i, b: m.i }; brushTo(svg, m.i, m.i);
      try { svg.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
    });
    box.addEventListener("pointermove", function (e) { if (!drag) return; drag.b = monthAt(drag.svg, e.clientX).i; brushTo(drag.svg, drag.a, drag.b); });
    box.addEventListener("pointerup", function () {
      if (!drag) return;
      var ms = monthsAll(), lo = Math.min(drag.a, drag.b), hi = Math.max(drag.a, drag.b); drag = null;
      F.from = ms[lo] + "-01"; F.to = lastDayOf(ms[hi]);
      if (F.from <= "2013-04-01") F.from = "";
      search();
    });
    document.addEventListener("keydown", function (e) {
      if (!open || e.key !== "Escape" || e.defaultPrevented) return;
      if (sheet) { sheet = ""; draw(); return; }
      if (document.querySelector("#tierdlg:not([hidden]),.tier-dlg:not([hidden])")) return;
      hide();
    });
  }

  var CSS = "#archive{position:fixed;inset:0;z-index:5001;overflow:auto;background:var(--paper,var(--surface));color:var(--ink);-webkit-overflow-scrolling:touch;outline:none}" +
    "html.arc-on body{overflow:hidden}#archive mark{background:#FDEBA8;color:#1B1B1F;border-radius:2px;padding:0 1px}" +
    ".arcwrap{max-width:2200px;margin:0 auto;padding:0 clamp(10px,1.4vw,22px) calc(20px + env(safe-area-inset-bottom));font-size:14px;line-height:1.45}" +
    ".arctop{display:flex;align-items:center;gap:12px;flex-wrap:wrap;position:sticky;top:0;z-index:3;background:#16202B;color:#F1F4F7;margin:0 calc(-1 * clamp(10px,1.4vw,22px)) 14px;padding:max(8px,env(safe-area-inset-top)) clamp(10px,1.4vw,22px) 8px}" +
    ".arcmark{width:44px;height:44px;border-radius:50%;flex:none}.arcbrand{display:flex;flex-direction:column;flex:1;min-width:160px}.arcbrand b{font-size:24px;line-height:1.1}" +
    ".arcsub{font-size:12px;color:#C9D3DD;display:inline-flex;align-items:center;gap:6px}.arcdot{width:8px;height:8px;border-radius:50%;background:#3FBF8A;flex:none}" +
    ".arcnav{display:flex;gap:8px}.arcnav button{font:inherit;font-weight:600;min-height:40px;padding:4px 16px;border-radius:6px;border:1px solid #3A4A5A;background:#1F2C39;color:#F1F4F7;cursor:pointer}.arcnav button.on{background:#7FB8E6;border-color:#7FB8E6;color:#0E1A26}" +
    ".arcgrid{display:grid;grid-template-columns:minmax(280px,340px) minmax(0,1fr);gap:16px;align-items:start}.arcgrid.has-side{grid-template-columns:minmax(280px,340px) minmax(0,1fr) minmax(300px,380px)}" +
    ".arcleft,.arcmid,.arcside{display:flex;flex-direction:column;gap:14px;min-width:0}.arcside:empty{display:none}" +
    "@media (min-width:768px){.arcleft,.arcside{position:sticky;top:76px;max-height:calc(100vh - 90px);overflow:auto}}" +
    ".arccard{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:14px 16px;min-width:0}" +
    ".arccard h2{font-size:18px;margin:0;flex:1}.arccard h3{font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--accent);margin:14px 0 6px}.arch{display:flex;align-items:center;gap:8px;margin-bottom:8px}" +
    ".arcbtn{font:inherit;font-weight:600;cursor:pointer;border:1px solid var(--accent);background:var(--surface);color:var(--accent);border-radius:6px;min-height:40px;padding:6px 14px;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box}" +
    ".arcbtn.arcpri{background:var(--accent);color:var(--on-accent,#fff)}.arcbtn.arcsm{min-height:32px;padding:3px 10px;font-size:13px}.arcbtn[disabled]{opacity:.6;cursor:default}" +
    "#arc-q{width:100%;box-sizing:border-box;font:15px/1.6 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;border:1.5px solid var(--accent);border-radius:8px;padding:8px 10px;background:var(--surface);color:var(--ink);resize:vertical;min-height:76px}" +
    ".arckeys{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}.arckeys button{flex:none;white-space:nowrap;font:600 13px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;min-height:34px;min-width:44px;padding:2px 10px;border-radius:17px;border:1px solid var(--line);background:var(--accent-soft,#D6E3EE);color:var(--accent);cursor:pointer}" +
    ".arcgo{display:flex;gap:8px}.arcgo .arcpri{flex:1}" +
    ".arcsaved h3{margin-top:16px}.arcsv{display:flex;align-items:center;gap:8px;border-top:1px solid var(--line-soft,var(--line))}.arcsv:first-of-type{border-top:0}" +
    ".arcsvq{flex:1;min-width:0;text-align:left;background:none;border:0;font:inherit;color:var(--ink);padding:8px 0;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.arcsvq:hover{text-decoration:underline}.arcsvd{font-size:12px;color:var(--muted)}" +
    ".arcx{background:none;border:0;color:var(--muted);font-size:18px;line-height:1;min-width:32px;min-height:32px;cursor:pointer}" +
    ".arcdates{display:grid;grid-template-columns:1fr 1fr;gap:8px}.arcdates input,.arcchips input{font:inherit;min-height:40px;border:1px solid var(--line);border-radius:6px;padding:4px 8px;background:var(--surface);color:var(--ink);box-sizing:border-box;min-width:0}" +
    ".arcchips{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.arcchips input{width:9em;border-style:dashed}" +
    ".arcchip{display:inline-flex;align-items:center;gap:2px;border:1px solid var(--line);border-radius:16px;padding:0 2px 0 10px;min-height:32px;background:var(--surface2,var(--surface))}.arcchip .arcx{font-size:15px;min-width:28px;min-height:28px}" +
    ".arccol,.arcsw{display:flex;align-items:center;gap:10px;min-height:38px;cursor:pointer}.arccol span{margin-left:auto;color:var(--muted);font-variant-numeric:tabular-nums}.arccol input{width:18px;height:18px;accent-color:var(--accent)}" +
    ".arcsw span{flex:1}.arcsw input{appearance:none;-webkit-appearance:none;width:40px;height:22px;border-radius:11px;background:var(--line);position:relative;cursor:pointer;margin:0;flex:none}" +
    ".arcsw input::after{content:'';position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#fff;transition:left .15s}.arcsw input:checked{background:var(--accent)}.arcsw input:checked::after{left:21px}" +
    ".arcshow{width:100%;margin-top:14px}.arcshut,.arcfrow{display:none}" +
    ".arcsumh{flex-wrap:wrap}.arcsumh p{flex:1;margin:0;font-size:16px;min-width:200px}.arcsumh b{font-size:17px}" +
    ".arcseg{display:inline-flex;gap:6px}.arcseg button{font:inherit;font-size:13px;font-weight:600;min-height:32px;padding:3px 12px;border-radius:16px;border:1px solid var(--line);background:var(--surface);color:var(--ink);cursor:pointer}.arcseg button[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:var(--on-accent,#fff)}" +
    ".arcbars{display:block;width:100%;height:90px;margin-top:8px;cursor:crosshair;touch-action:none}.arcbars rect{fill:#8FB3D1}.arcbars rect.on{fill:var(--accent)}.arcbars .arcbg{fill:transparent}.arcbars .arcbrush{fill:var(--accent);opacity:.15}" +
    ".arcyears{position:relative;height:16px;font-size:11.5px;color:var(--muted);font-variant-numeric:tabular-nums}.arcyears span{position:absolute;top:0;transform:translateX(-2px)}" +
    ".arcrange{margin:6px 0 0;font-size:13px;color:var(--accent);font-weight:600;display:flex;align-items:center;gap:8px}" +
    ".arcnote{font-size:13px;color:var(--muted);margin:8px 0 0}.arcnote.arcbad{color:var(--bad)}" +
    ".arcfirst{border-color:var(--accent);background:color-mix(in srgb,var(--accent-soft,#D6E3EE) 45%,var(--surface))}.arcfirst h3{margin-top:0}" +
    ".arcft{background:none;border:0;padding:0;text-align:left;font:inherit;font-size:18px;font-weight:700;color:var(--ink);cursor:pointer}.arcft:hover{text-decoration:underline}" +
    ".arcmeta{margin:6px 0 0;font-size:13px;color:var(--muted);display:flex;flex-wrap:wrap;gap:6px;align-items:center}.arclinks{margin-left:auto;display:inline-flex;gap:12px}" +
    ".arctag{display:inline-block;font-size:11px;font-weight:600;border:1px solid var(--line);border-radius:9px;padding:0 7px;line-height:18px;color:var(--accent);text-decoration:none;background:var(--surface)}.arctag.arcq{color:var(--muted)}" +
    ".arcln{color:var(--accent);font-weight:600;text-decoration:none;white-space:nowrap}.arcln:hover{text-decoration:underline}" +
    ".arcln.arcdead{color:var(--muted);font-weight:500}.arcbtn.arcdead{border-color:var(--line,#3a4150);color:var(--muted)}" +
    ".arcday{font-size:12px!important;color:var(--muted)!important;margin:14px 0 4px!important}.arcday:first-child{margin-top:0!important}" +
    ".arcrow{display:flex;align-items:center;gap:10px;border-top:1px solid var(--line-soft,var(--line));padding:4px 6px;border-left:3px solid transparent}.arcrow.sel{background:color-mix(in srgb,var(--accent-soft,#D6E3EE) 50%,transparent);border-left-color:var(--accent)}" +
    ".arcrow .arcpick{all:unset;flex:1;min-width:0;display:grid;grid-template-columns:62px minmax(110px,180px) minmax(0,1fr);gap:12px;align-items:baseline;padding:8px 0;cursor:pointer}" +
    ".arcrow .arcpick:focus-visible{outline:2px solid var(--accent);outline-offset:2px}" +
    ".arct{font:13px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--muted);white-space:nowrap}.arco{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink)}.arch3{overflow-wrap:anywhere}" +
    ".arcrt{display:inline-flex;gap:10px;align-items:center;flex:none}.arcmore{text-align:center;margin:12px 0 0}" +
    ".arcfoot{font-size:12px;color:var(--muted);margin:0}" +
    ".arctt{font-weight:700;font-size:16px;margin:0}.arcwho{list-style:none;margin:0;padding:0}.arcwho li{display:flex;align-items:center;gap:8px;min-height:30px;flex-wrap:wrap}.arcwho .arct{min-width:88px}" +
    ".arcdot2{width:10px;height:10px;border-radius:50%;background:var(--accent);flex:none}.arcdot2.first{background:#C2792B}.arcsoft{font-size:12.5px;color:var(--muted)}" +
    ".arcprov dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 14px;margin:6px 0 0;font-size:13px}.arcprov dt{color:var(--muted)}.arcprov dd{margin:0;overflow-wrap:anywhere}.arcode{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px}" +
    ".arcaf{margin:6px 0;font-size:13.5px}.arcafl{color:var(--ink);text-decoration:none}.arcafl:hover{text-decoration:underline}" +
    ".arcacts{display:grid;grid-template-columns:repeat(auto-fit,minmax(112px,1fr));gap:8px}.arcfold{grid-column:1/-1;min-height:40px;font:inherit;font-size:14px;padding:4px 8px;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:inherit;max-width:100%}.arcacts .arcbtn{padding:6px 8px;white-space:nowrap}" +
    ".arcgate p{margin:0 0 10px}.arcintro p{margin:0;color:var(--muted)}" +
    /* tablets and phones: one column; the filters and a report open as sheets from the bottom */
    "@media (max-width:767px){.arcgrid,.arcgrid.has-side{grid-template-columns:minmax(0,1fr)}.arcnav button:nth-child(1),.arcnav button:nth-child(3){display:none}" +
    ".arcbrand b{font-size:21px}.arcsub{display:none}.arcmark{width:36px;height:36px}" +
    ".arcfrow{display:flex;gap:6px;overflow-x:auto;padding-bottom:2px}.arcfbtn,.arcfc{font:inherit;font-size:13px;font-weight:600;white-space:nowrap;min-height:34px;padding:3px 12px;border-radius:17px;border:1px solid var(--line);background:var(--surface);color:var(--ink);display:inline-flex;align-items:center}.arcfbtn{cursor:pointer}.arcfbtn.on{background:var(--accent);border-color:var(--accent);color:var(--on-accent,#fff)}" +
    ".arcy2{display:none}.arcsearch .arch{display:none}.arcsearch{padding:10px 12px}.arckeys{flex-wrap:nowrap;overflow-x:auto;margin:8px 0}" +
    ".arcfilt,.arcside{display:none}" +
    "#archive.sheet-filters .arcfilt,#archive.sheet-report .arcside{display:flex;flex-direction:column;position:fixed;left:0;right:0;bottom:0;max-height:86vh;overflow:auto;z-index:6;border-radius:16px 16px 0 0;box-shadow:0 -6px 24px rgba(0,0,0,.25);padding-bottom:calc(16px + env(safe-area-inset-bottom))}" +
    "#archive.sheet-report .arcside{background:var(--surface);padding:6px 4px;gap:0}#archive.sheet-report .arcside .arccard{border:0;border-radius:0}" +
    ".arcveil{position:fixed;inset:0;background:rgba(10,16,22,.45);z-index:5}.arcshut{display:inline-block}" +
    ".arcrow{flex-direction:column;align-items:stretch;gap:2px}.arcrow .arcpick{grid-template-columns:auto minmax(0,1fr);grid-template-areas:'h h' 't o';row-gap:4px}.arcrow .arch3{grid-area:h}.arcrow .arct{grid-area:t}.arcrow .arco{grid-area:o;color:var(--muted);font-size:13px}" +
    ".arcrt{justify-content:flex-end;padding-bottom:6px}.arcrt .arctag,.arcrt .arcorig{display:none}.arclinks{margin-left:0}}";

  /* dates { from, to } (YYYY-MM-DD or ""): a search handed over by another screen brings its own dates */
  function show(q, dates) {
    if (!box) return;
    if (dates) { var day = function (v) { return /^\d{4}-\d\d-\d\d$/.test(v || "") ? v : ""; }; F.from = day(dates.from); F.to = day(dates.to); }
    if (typeof q === "string" && q.trim()) F.q = q.trim();
    if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide();
    open = true; box.hidden = false; document.documentElement.classList.add("arc-on");
    draw();
    if (!about) fetch(API, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (j && j.first) { about = j; draw(); } }).catch(function () {});
    if (typeof q === "string" && q.trim()) search();
    else { var ta = document.getElementById("arc-q"); if (ta && !matchMedia("(max-width:767px)").matches) try { ta.focus({ preventScroll: true }); } catch (e) {} }
  }
  function hide() {
    open = false; sheet = ""; if (box) box.hidden = true; document.documentElement.classList.remove("arc-on");
    if (location.hash === "#archive") try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
    if (window.__asapMap && window.__asapMap.invalidateSize) setTimeout(function () { window.__asapMap.invalidateSize(); }, 50);
  }
  function start() {
    var st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    box = document.createElement("div"); box.id = "archive"; box.hidden = true; box.tabIndex = -1;
    box.setAttribute("role", "region"); box.setAttribute("aria-label", "Archive");
    document.body.appendChild(box);
    loadState(); bind();
    window.OSAP_ARCHIVE = { show: show, hide: hide, isOpen: function () { return open; },
      /* the folder tree (assets/osap-places.js "ar:" items): what is filed here, and Open */
      filed: filed, openFiled: openFiled };
    var map = window.__asapMap;
    if (map && window.L) {
      var Ctl = L.Control.extend({ options: { position: "topright" }, onAdd: function () {
        var d = L.DomUtil.create("div", "leaflet-control tdctl arcctl");
        d.innerHTML = '<button type="button" title="Search every report since April 2013">Archive</button>';
        L.DomEvent.disableClickPropagation(d);
        d.addEventListener("click", function () { show(); });
        return d; } });
      new Ctl().addTo(map);
    }
    if (location.hash === "#archive" || /[?&]archive=1\b/.test(location.search)) show();
  }
  (function wait(n) { if (window.TSAP && window.TSAP.records) start(); else if (n < 200) setTimeout(function () { wait(n + 1); }, 50); else start(); })(0);
})();
