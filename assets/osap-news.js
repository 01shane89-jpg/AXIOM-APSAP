/* AXIOM OSAP: news search over the one news pool, shown first on the Today screen.
   Self-contained block loaded after the main page script. The pool is every national outlet's headlines for every country
   (tools/news_feeds.json, kept 30 days) plus the searches of each data set in tools/topics.json; the refresh job writes it as
   a small manifest (data/live/news-index.js) and one file per day (data/live/news-index/<day>.js), built by tools/news_index.mjs.
   Nothing is loaded until the search box is used or a data set is picked; then the days load newest first and matches
   show as each day arrives. Read-only: it never changes a record.
   - Words (owner 2026-12-28, "have a search automatically apply Boolean"): plain words are written out as a Boolean search
     (assets/osap-boolq.js auto(): names, places and subject words required, close variants joined by OR, words such as "call"
     only for ranking) and the line under the count shows it, with Edit to put it in the box. AND, OR, NOT and brackets typed by the
     reader are followed exactly. "quoted phrases" stay together and -word leaves headlines with that word out. A word matches at the
     start of a word in the headline (English or original); accents and case do not matter.
   - Where: this country (headlines filed under it: its own outlets, or a search result that names it) or every country.
   - Still reading (owner 2026-12-27, "0 headlines filed under Taiwan" after 1 of the 3 days): a day file is several MB, so on a
     slow connection the first days take a while. Until they are all read, every count says "so far" and nothing is called absent.
   - Close matches (same search, "Trump call Taiwan china": the day's Trump, China and Taiwan stories did not say "call"): with
     three or more words and fewer than THIN headlines filed here, headlines with all but one of the words are listed under
     their own heading, each naming the word it lacks, and never counted as matches. Those
     lacking the word most of them lack come first: that word is what hid the story. The open country's own name counts as present in a headline filed under it.
   - The open country first (2026-12-28): the page already loads that country's own newest headlines after it opens
     (data/history/<cc>.js, window.ASAP_HIST; 800 to 4,000 of them, 0.1 to 0.5 MB on the wire, against 3 to 6 MB for one day of
     every country). They are searched at once, so the country answers before the day files arrive; the same headline in a day
     file then replaces its copy, with its other countries and data sets. The line above the results says how far back they go.
   - Data sets: saved keyword filters from tools/topics.json; pick one to see its latest headlines, or combine with words.
   - Little or nothing here (owner 2026-12-03, a user searched a topic outside their countries and saw nothing): when fewer
     than THIN headlines are filed under this country, the same words are searched in every other country at once and shown
     under "Nothing filed under <country>… here is what OSAP holds from other countries", each with its countries named, and
     the countries found are listed with one-tap "Add" to My countries (assets/osap-mycountries.js). When nothing matches
     anywhere in the days searched, it says so with the number of days and offers older days, a watch on the words for this
     country (OSAP_WATCH.openWords, saved only when the analyst presses Save) and the web link. Never a bare empty list.
   - Nothing in today's news (owner 2027-01-02): when no country holds a match in the days searched, the same box offers the Archive
     (assets/osap-archive.js, reports back to April 2013) for the same words. A plan without it is told so and sees what Full
     adds; nothing is asked of the archive for it, so no count or headline is shown. The server checks the plan on every search.
   - Sort and filter (owner 2026-12-04, "Need a way to filter the data. Ie relevance, date, type etc"): a Sort menu (newest,
     most relevant, oldest) and a Filter sheet (when, source type, state media, machine translation, country, data set).
     Identical headlines (same words, or the same link filed twice) are folded into one line that names the other outlets;
     the sheet can turn that off. Counts beside each choice are what that choice would show with the other filters kept.
     Relevance is a ranking of the source headlines only (words in the English headline, the whole phrase, data set words,
     the outlet's own feed over a search result, how many outlets carry it, how new it is), never a judgment that it is true.
     The sort is remembered on this device; filters last for the session.
   - Subscription sites (owner 2026-12-22, a search gave only a Washington Post link he could not read): a headline whose link is on
     a site that asks most readers for a subscription is marked "May need a subscription", and under it are listed up to ALTS other
     outlets whose headline looks like the same story (assets/osap-readable.js: headline words only, within 48 hours), English
     headlines first, with a web search for the same story. A folded repeat leads with a copy on an open site when there is one.
   - More: a link to the same words in Bing News, for reporting the pool does not hold. It leaves the app.
   Only news that matters to an analyst or a security team is in the pool (tools/relevance.json).
   Every line is a source's headline with its outlet, time and link, not a verified report. */
(function () {
  "use strict";
  if (/[?&](watchscan|wopen)=/.test(location.search)) return;
  var PAGE = 30, FIRST_DAYS = 3, MORE_DAYS = 7, THIN = 3, NEAR = 10;
  var S = { q: "", where: "here", topic: "", shown: PAGE, loaded: 0, want: FIRST_DAYS, busy: false, err: "", man: null, days: [], rows: [], el: null, cc: "", name: "" };
  /* The index's days, newest first, that a search reads. A day after tomorrow (UTC) is left out: only a feed with a bad date
     can fill it (on 2026-11-18 three such days, 11 Dec, 3 Dec and 19 Nov, held 12 headlines, and the 3 days a search reads
     first were those, so every search found nothing). Tomorrow (a feed's local time read as UTC) is read but not counted as one
     of the days searched, so the first search always covers today and the full days before it, also when the index is a few
     hours behind and today holds only a handful of headlines. */
  function ymd(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function pickDays(man) {
    var now = Date.now(), tom = ymd(now + 864e5);
    return (man.days || []).filter(function (x) { return x && /^\d{4}-\d{2}-\d{2}$/.test(x.d) && x.d <= tom; })
      .sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : 0; })
      .map(function (x) { return { d: x.d, n: x.n, ahead: x.d > ymd(now) }; });
  }
  function counted(k) { var c = 0; for (var i = 0; i < k && i < S.days.length; i++) if (!S.days[i].ahead) c++; return c; }
  /* how many of S.days to read so that S.want counted days are read */
  function upto(want) { var c = 0, i = 0; for (; i < S.days.length && c < want; i++) if (!S.days[i].ahead) c++; return i; }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  /* stored headlines can carry entity codes (&#8216;) from double-escaped feeds: decode them to text before escaping */
  var TA = document.createElement("textarea");
  function txt(s) { s = String(s == null ? "" : s); for (var k = 0; k < 2 && /&(#x?[0-9a-f]+|[a-z]+);/i.test(s); k++) { TA.innerHTML = s; s = TA.value; } return s.replace(/<\/?[a-z][^>]*>/gi, " "); }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function fold(s) { s = String(s || ""); try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {} return s.toLowerCase(); }
  function reEsc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  var NOSPACE = /[\u0E00-\u0EFF\u1000-\u109F\u1780-\u17FF\u3040-\u30FF\u3400-\u9FFF]/, LB = true;
  try { new RegExp("(?<!a)b", "u"); } catch (e) { LB = false; }
  function termRe(t) {
    t = fold(t).trim(); if (!t) return null;
    if (NOSPACE.test(t) || !LB) return new RegExp(reEsc(t), "u");
    return new RegExp("(?<![\\p{L}\\p{N}])" + reEsc(t), "u");
  }
  /* the search as it is run: { ok, err, auto, q (the Boolean), test(row), req, rank, not }, or null when no word is typed.
     US, UK and the like are matched as capitals and whole words ("us" is also a word, and starts "used"). */
  var CAPS = /^(US|UK|UN|EU|UAE)$/, CQ = { k: null, v: null };
  function leaf(t) {
    if (!CAPS.test(t)) { var re = termRe(t); return function (x) { return !!re && re.test(x.f); }; }
    var rc = new RegExp("(^|[^\\p{L}\\p{N}])" + t + "($|[^\\p{L}\\p{N}])", "u");
    return function (x) { return rc.test(x.r[2]) || rc.test(x.r[3] || ""); };
  }
  function run(n) {
    if (n.term != null) return leaf(n.term);
    var k = n.k.map(run);
    if (n.op === "not") return function (x) { return !k[0](x); };
    if (n.op === "and") return function (x) { for (var i = 0; i < k.length; i++) if (!k[i](x)) return false; return true; };
    return function (x) { for (var i = 0; i < k.length; i++) if (k[i](x)) return true; return false; };
  }
  function anyOf(g) { var k = g.alts.map(leaf); return { t: g.t, alts: g.alts, has: function (x) { for (var i = 0; i < k.length; i++) if (k[i](x)) return true; return false; } }; }
  function query() {
    if (CQ.k === S.q) return CQ.v;
    var B = window.OSAP_BOOLQ, a = B.auto(S.q, { names: (window.ASAP_WORLD || []).map(function (w) { return w && w.name; }) }), v = null;
    if (a.q) {
      var c = B.compile(a.q);
      v = { ok: c.ok, err: c.err || "", auto: a.auto, q: c.ok ? c.q.replace(/ AND NOT /g, " NOT ") : a.q, test: c.ok ? run(c.tree) : function () { return false; },
        /* typed Boolean: its words count for ranking one by one */
        req: (a.auto ? a.req : c.terms.map(function (t) { return { t: t, alts: [t] }; })).map(anyOf), rank: a.rank.map(anyOf), not: a.not.map(function (t) { return leaf(t); }), notT: a.not,
        plain: a.auto ? a.req.map(function (g) { return /\s/.test(g.t) ? '"' + g.t + '"' : g.t; }).concat(a.not.map(function (t) { return "-" + (/\s/.test(t) ? '"' + t + '"' : t); })).join(" ") : S.q.trim() };
      if (!v.req.length) v.ok = false, v.err = v.err || "it needs a word to look for";
    }
    CQ.k = S.q; CQ.v = v; return v;
  }
  function ago(ms) {
    if (!isFinite(ms)) return "";
    var m = Math.round((Date.now() - ms) / 6e4);
    if (m < -5) return "";   /* an outlet's feed dated ahead of now: show its own time only */
    return m < 2 ? "just now" : m < 60 ? m + " min ago" : m < 48 * 60 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " days ago";
  }
  function when(d) {
    var T = window.OSAP_TIME, ms = Date.parse(d + (/Z$/.test(d) ? "" : "Z"));
    var abs = T && T.dualT ? T.dualT(ms, { date: true }) : String(d).replace("T", " ") + "Z";
    return { ms: ms, txt: (ago(ms) ? ago(ms) + " · " : "") + abs };
  }
  var NAMES = null;
  function cName(id) {
    if (!NAMES) {
      NAMES = {};
      (window.ASAP_WORLD || []).forEach(function (w) { if (w && w.id) NAMES[w.id] = w.name; });
      Array.prototype.forEach.call(document.querySelectorAll("#country-seg button[data-cc]"), function (b) {
        var c = b.cloneNode(true), n = c.querySelector(".n"); if (n) n.remove(); NAMES[b.getAttribute("data-cc")] = c.textContent.trim(); });
    }
    return NAMES[id] || id.toUpperCase();
  }
  function here(ccs) { return ccs.indexOf(S.cc) >= 0; }
  /* World (ww) has no headlines filed under it: a search there always covers every country, with no "Only World" toggle.
     S.where keeps the analyst's choice for when a real country is picked again. */
  function W() { return S.cc === "ww" ? "all" : S.where; }

  /* ---------- loading: manifest, then days newest first ---------- */
  function bust() { return "?t=" + Math.floor(Date.now() / 6e5); }
  function script(src, ok, bad) {
    var s = document.createElement("script"); s.src = src; s.async = true;
    s.onload = function () { s.remove(); ok(); }; s.onerror = function () { s.remove(); bad(); };
    document.head.appendChild(s);
  }
  /* the open country's own headlines, from the page's memory: read once, whenever they arrive (they load after the page) */
  var OWN = { cc: "", by: {}, from: "", tries: 0, t: 0 };
  function seed() {
    if (!S.cc || S.cc === "ww" || OWN.cc === S.cc) return;
    var LK = window.OSAP_LOCK, h = (window.ASAP_HIST || {})[S.cc]; if (LK && LK.hidden(S.cc)) return;
    if (!h) { if (!OWN.t && OWN.tries++ < 60) OWN.t = setTimeout(function () { OWN.t = 0; seed(); if (OWN.cc === S.cc) draw(); }, 1000); return; }
    OWN.cc = S.cc;
    var have = {}, top = ymd(Date.now() + 864e5) + "T99"; S.rows.forEach(function (x) { have[x.r[5]] = 1; });
    (h.news || []).forEach(function (i) {
      if (!i || !i.link || !i.date || i.date > top || have[i.link] || !(i.title || i.title_en)) return;
      have[i.link] = 1;
      /* the row tools/news_index.mjs writes for it; its data sets come with the day file */
      var en = i.title_en || i.title, orig = i.title && i.title !== en ? i.title : "";
      var r = [S.cc, i.date, en, orig, i.outlet || "", i.link, "", (i.via === "search" ? "s" : "") + (i.nc ? "n" : "") + (i.state ? "g" : "") + (i.mt && i.mt !== "untranslated" ? "m" : ""), "", ""];
      var x = { r: r, ccs: [S.cc], f: fold(en + " \n " + orig + " \n " + r[4]), tp: [] };
      OWN.by[i.link] = x; S.rows.push(x);
      if (!OWN.from || i.date < OWN.from) OWN.from = i.date;
    });
  }
  /* "19 Dec" when the country's own headlines go back further than the days read, else "" */
  function ownSince() {
    var last = S.loaded ? S.days[S.loaded - 1].d : "9";
    return OWN.cc === S.cc && OWN.from && OWN.from.slice(0, 10) < last ? +OWN.from.slice(8, 10) + " " + "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[+OWN.from.slice(5, 7) - 1] : "";
  }
  function ensure() {
    seed();
    if (S.busy) return;
    if (!S.man) {
      S.busy = true; S.err = ""; draw();
      script("data/live/news-index.js" + bust(), function () {
        S.busy = false; S.man = window.OSAP_NEWSIX || null;
        if (!S.man || !S.man.days) { S.err = "The news search index has not been built yet. It is made by the next refresh."; draw(); return; }
        S.days = pickDays(S.man);
        drawChips(); ensure();
      }, function () { S.busy = false; S.err = navigator.onLine === false ? "Offline: the news search needs a connection the first time." : "The news search index could not be read just now."; draw(); });
      return;
    }
    if (S.loaded >= upto(S.want)) { draw(); return; }
    var day = S.days[S.loaded].d;
    S.busy = true; draw();
    var have = function (ok) { if (window.OSAP_NEWSIX_DAY && window.OSAP_NEWSIX_DAY[day]) ok(); else script("data/live/news-index/" + encodeURIComponent(day) + ".js" + bust(), ok, bad); };
    var bad = function () { S.loaded++; S.busy = false; S.err = "One day of the index (" + day + ") could not be read; the others are searched."; ensure(); };
    have(function () {
      var rows = ((window.OSAP_NEWSIX_DAY || {})[day]) || [];
      if (window.OSAP_NEWSIX_DAY) delete window.OSAP_NEWSIX_DAY[day];
      /* reports only about hidden areas are left out while they are locked (assets/osap-lock.js) */
      var LK = window.OSAP_LOCK, hid = function (c) { return !!(LK && LK.hidden(c)); };
      rows.forEach(function (r) {
        var cs = String(r[0] || "").split(",").filter(Boolean), ok = cs.filter(function (c) { return !hid(c); });
        if (cs.length && !ok.length) return;
        var x = { r: r, ccs: ok, f: fold(r[2] + " \n " + r[3] + " \n " + r[4]), tp: String(r[8] || "").split(",") }, o = OWN.by[r[5]];
        if (o) { o.r = r; o.ccs = ok; o.f = x.f; o.tp = x.tp; o.k = o.ms = null; delete OWN.by[r[5]]; } else S.rows.push(x);
      });
      S.loaded++; S.busy = false; draw(); ensure();
    });
  }

  /* ---------- search ---------- */
  /* where: "here" (filed under this country), "else" (not filed under it: every other country) or "all"; default the reader's */
  function results(where) {
    var Y = query();
    if (!Y && !S.topic) return null;
    var out = [], wh = where || W();
    for (var i = 0; i < S.rows.length; i++) {
      var x = S.rows[i];
      if (wh === "here" && !here(x.ccs)) continue;
      if (wh === "else" && here(x.ccs)) continue;
      if (S.topic && x.tp.indexOf(S.topic) < 0) continue;
      if (!Y || Y.test(x)) out.push(x);
    }
    out.sort(function (a, b) { return a.r[1] < b.r[1] ? 1 : a.r[1] > b.r[1] ? -1 : 0; });
    return out;
  }
  /* days asked for that are not read yet: no count is final and nothing may be called absent */
  function reading() { return S.busy || !!(S.man && S.loaded < upto(S.want)); }
  /* plain words only: headlines with every required word but one, those lacking the most often missing word first, then newest; kept until the words, place or days read change */
  var N = { key: "", list: [] };
  function near() {
    var Y = query(); if (!Y || !Y.auto || !Y.ok || Y.req.length < 3) return [];
    var pos = Y.req;
    var key = [S.q, W(), S.cc, S.topic, S.loaded, S.rows.length].join("\u0001"); if (N.key === key) return N.list;
    var own = fold(S.name).trim(), lack = pos.map(function () { return 0; }), seen = {}, out = [];
    pos.forEach(function (t) { t.own = S.cc !== "ww" && fold(t.t).trim() === own; });
    S.rows.forEach(function (x) {
      var miss = -1, n = 0, lit = 0;
      for (var i = 0; i < pos.length; i++) {
        if (pos[i].has(x)) lit++; else if (!(pos[i].own && here(x.ccs))) { miss = i; n++; }
      }
      /* lit < pos.length: a headline with every word is a match, already listed above */
      if (n > 1 || lit === pos.length || (S.topic && x.tp.indexOf(S.topic) < 0)) return;
      if (Y.not.some(function (t) { return t(x); })) return;
      var k = hkey(x); if (miss >= 0 && !seen[k]) { seen[k] = 1; lack[miss]++; }   /* a repeat is not counted twice */
      out.push({ x: x, miss: miss });
    });
    /* the word most of them lack is the one that hid the story ("call" on 2026-12-27), so those lead */
    /* a headline filed here that only leaves the country's name out ranks with those from abroad that do, newest first */
    var me = -1; pos.forEach(function (t, i) { if (t.own) me = i; });
    var w = function (o) { return o.miss < 0 || o.miss === me ? Infinity : lack[o.miss]; };
    out.sort(function (a, b) { return w(b) === w(a) ? (a.x.r[1] < b.x.r[1] ? 1 : a.x.r[1] > b.x.r[1] ? -1 : 0) : w(b) > w(a) ? 1 : -1; });
    N.key = key;
    N.list = out.map(function (o) { return { r: o.x.r, ccs: o.x.ccs, f: o.x.f, tp: o.x.tp, miss: o.miss < 0 ? S.name : pos[o.miss].t }; });
    return N.list;
  }
  /* the search names the open country, and other countries' outlets hold matching headlines newer than any filed here: a story
     breaking abroad about this country (2026-12-27: the Taiwan matches were a week old, the day's warnings were filed under
     Korea, Greece and Jordan). Those lead, up to NEAR of them. */
  function namesHere(Y) {
    var g = S.name && window.OSAP_BOOLQ.auto(S.name, { names: [S.name] }).req[0], want = {};
    if (!g) return false;
    g.alts.forEach(function (a) { want[fold(a).trim()] = 1; });
    return Y.req.some(function (t) { return t.alts.some(function (a) { return want[fold(a).trim()]; }); });
  }
  function newer(here0) {
    var Y = query(); if (W() !== "here" || S.cc === "ww" || !Y || !Y.ok || !namesHere(Y)) return [];
    var top = here0.reduce(function (m, x) { return Math.max(m, dms(x) || 0); }, 0);
    return folded(results("else").filter(function (x) { return dms(x) > top && passes(x); }));
  }
  /* ---------- sort and filters: the analyst's view of the results only, never a change to a record ---------- */
  var SORTS = [["new", "Newest first"], ["rel", "Most relevant"], ["old", "Oldest first"]];
  var F = { sort: "new", when: "", src: {}, state: "", mt: "", cc: {}, tp: {}, fold: true, open: false };
  try { var sv = localStorage.getItem("osap-nq-sort"); if (/^(new|rel|old)$/.test(sv || "")) { F.sort = sv; F.set = true; } } catch (e) {}
  function nOn(o) { var c = 0; for (var k in o) if (o[k]) c++; return c; }
  function nFilt() { return (F.when ? 1 : 0) + (nOn(F.src) ? 1 : 0) + (F.state ? 1 : 0) + (F.mt ? 1 : 0) + (nOn(F.cc) ? 1 : 0) + (nOn(F.tp) ? 1 : 0); }
  function clearF() { F.when = ""; F.src = {}; F.state = ""; F.mt = ""; F.cc = {}; F.tp = {}; }
  function dms(x) { if (x.ms == null) { var d = String(x.r[1] || ""); x.ms = Date.parse(d + (/Z$|[+-]\d\d:?\d\d$/.test(d) ? "" : "Z")); } return x.ms; }
  var KEYRE; try { KEYRE = new RegExp("[^\\p{L}\\p{N}]+", "gu"); } catch (e) { KEYRE = /[\s.,:;!?"'()\[\]{}|\/\\_\-\u2010-\u2015\u2018-\u201f]+/g; }
  function hkey(x) {
    if (x.k == null) { var k = fold(txt(x.r[2])).replace(KEYRE, " ").trim(); x.k = k.length >= 12 ? k : "l:" + (x.r[5] || k) + "|" + (x.r[4] || ""); }
    return x.k;
  }
  /* identical headlines (the same words, or the same link filed twice) become one line; the newest copy is kept, the outlets of
     the others are named on it, and its countries and data sets are the union of all copies. The list arrives newest first and
     already filtered, so a hidden copy (say, the state-media one) never hides another outlet's copy of the same words. */
  function folded(list) {
    if (!F.fold) return list;
    var by = {}, links = {}, out = [];
    list.forEach(function (x) {
      var l = x.r[5] || "", k = hkey(x), g = by[k] || (l && links[l]);
      if (g) {
        g.n++;
        /* a copy on an open site leads over one on a subscription site */
        if (gated(g.r[5]) && !gated(l)) { g.r = x.r; g.ms = dms(x); g.outs = [x.r[4]].concat(g.outs.filter(function (o) { return o !== x.r[4]; })); }
        else if (x.r[4] && g.outs.indexOf(x.r[4]) < 0) g.outs.push(x.r[4]);
        x.ccs.forEach(function (c) { if (g.ccs.indexOf(c) < 0) g.ccs.push(c); });
        x.tp.forEach(function (t) { if (t && g.tp.indexOf(t) < 0) g.tp.push(t); });
        if (l) links[l] = g; by[k] = g; return;
      }
      g = { r: x.r, ccs: x.ccs.slice(), f: x.f, tp: x.tp.slice(), n: 1, outs: [x.r[4]], ms: dms(x), k: k, miss: x.miss };
      by[k] = g; if (l) links[l] = g; out.push(g);
    });
    return out;
  }
  function RD() { return window.OSAP_READABLE; }
  function gated(u) { return !!(RD() && RD().gated(u)); }
  function isSearch(x) { return String(x.r[7] || "").indexOf("s") >= 0; }
  function passes(x, skip) {
    var fl = String(x.r[7] || "");
    if (skip !== "when" && F.when) { var a = Date.now() - dms(x); if (!isFinite(a) || a > +F.when * 864e5) return false; }
    if (skip !== "src" && nOn(F.src) && !F.src[isSearch(x) ? "search" : "feed"]) return false;
    if (skip !== "state" && F.state) { var g = fl.indexOf("g") >= 0; if (F.state === "only" ? !g : g) return false; }
    if (skip !== "mt" && F.mt) { var m = fl.indexOf("m") >= 0; if (F.mt === "only" ? !m : m) return false; }
    if (skip !== "cc" && nOn(F.cc) && !x.ccs.some(function (c) { return F.cc[c]; })) return false;
    if (skip !== "tp" && nOn(F.tp) && !x.tp.some(function (t) { return F.tp[t]; })) return false;
    return true;
  }
  /* relevance: a ranking of source headlines, not of their truth */
  function relScore(x, Y, phrase, tws) {
    var t = fold(txt(x.r[2])), s = 0, hit = 0;
    if (Y) Y.req.forEach(function (g) { if (g.has(x)) s += 3; }), Y.rank.forEach(function (g) { if (g.has(x)) s += 2; });
    if (phrase && t.indexOf(phrase) >= 0) s += 3;
    for (var j = 0; j < tws.length && hit < 3; j++) if (tws[j].test(t)) hit++;
    s += hit;
    if (!isSearch(x)) s += 1;
    if (!gated(x.r[5])) s += 1;   /* a page anyone can open, before one behind a subscription */
    if (x.outs && x.outs.length > 1) s += Math.min(2, (x.outs.length - 1) * 0.5);
    var age = (Date.now() - dms(x)) / 864e5;
    s -= isFinite(age) ? Math.max(0, Math.min(age, 30)) * 0.4 : 12;
    return s;
  }
  /* words that only rank need the best first, so that is the order then until the reader picks one */
  function sorted() { var Y = F.set ? null : query(); return Y && Y.rank.length ? "rel" : F.sort; }
  function ordered(list) {
    if (F.sort === "old") return list.slice().sort(function (a, b) { return a.r[1] < b.r[1] ? -1 : a.r[1] > b.r[1] ? 1 : 0; });
    if (sorted() !== "rel") return list;
    var Y = query(), t = topicOf(), tws = t && t.words ? t.words.slice(0, 40).map(termRe).filter(Boolean) : [];
    var ph = fold(S.q.replace(/-"[^"]*"|(^|\s)-\S+/g, " ").replace(/"/g, " ")).trim().replace(/\s+/g, " ");
    if (ph.indexOf(" ") < 0) ph = "";
    var sc = list.map(function (x, i) { return { x: x, s: relScore(x, Y, ph, tws), i: i }; });
    sc.sort(function (a, b) { return b.s - a.s || a.i - b.i; });
    return sc.map(function (o) { return o.x; });
  }
  /* ---------- the same story at outlets anyone can open, for the subscription-site rows on screen ----------
     Worked out after the list is drawn and in short slices, so typing and scrolling never wait for it; the rows then fill in. */
  var ALTS = 3, SLICE = 12, Q = { key: "", m: null, pos: 0, t: 0 };
  function altsFor(list) {
    var t = list.filter(function (x) { return gated(x.r[5]); }), key = t.map(function (x) { return x.r[5]; }).sort().join(" ");
    if (key !== Q.key) {
      Q.key = key; Q.pos = 0;
      Q.m = t.length ? RD().matcher(t.map(function (x) { return { id: x.r[5], title: txt(x.r[2]), link: x.r[5], ms: dms(x) }; })) : null;
    }
    if (Q.m && !S.busy && Q.pos < S.rows.length && !Q.t) Q.t = setTimeout(altStep, 30);
  }
  function altStep() {
    Q.t = 0; if (!Q.m || S.busy) return;   /* the draw after the next day of the index arrives starts it again */
    var end = Date.now() + SLICE;
    do { for (var i = 0; i < 200 && Q.pos < S.rows.length; i++, Q.pos++) { var x = S.rows[Q.pos]; Q.m.scan(x, txt(x.r[2]), x.r[5], dms(x)); } }
    while (Q.pos < S.rows.length && Date.now() < end);
    if (Q.pos < S.rows.length) Q.t = setTimeout(altStep, 0); else draw();
  }
  function altHtml(x) {
    if (!Q.m) return "";
    var web = '<a class="nqaltw" href="https://www.bing.com/news/search?q=' + encodeURIComponent(txt(x.r[2]).trim().slice(0, 160)) +
      '" target="_blank" rel="noopener noreferrer">Look for this story on the web ↗</a>';
    if (Q.pos < S.rows.length) return '<div class="nqalt"><p class="nqaltl">Looking for other outlets on this story…</p>' + web + "</div>";
    var tr = function (h) { return String(h.row.r[7] || "").indexOf("m") >= 0; }, f = Q.m.found(x.r[5]);
    f = f.filter(function (h) { return !tr(h); }).concat(f.filter(tr));   /* English pages first, each group best match first */
    if (!f.length) return '<div class="nqalt"><p class="nqaltl">No matching headline from another outlet in the days searched.</p>' + web + "</div>";
    return '<div class="nqalt"><p class="nqaltl" title="Matched by headline words within 48 hours; not checked by a person">Looks like the same story at other outlets' +
      (f.length > ALTS ? " (" + ALTS + " of " + f.length + ")" : "") + ":</p>" + f.slice(0, ALTS).map(function (h) {
      var r = h.row.r;
      return '<a class="nqalta" href="' + esc(safeUrl(r[5])) + '" target="_blank" rel="noopener noreferrer"><b>' + esc(r[4]) + "</b> " + esc(txt(r[2])) +
        (tr(h) ? ' <span class="nqalso">(translated headline)</span>' : "") + (String(r[7] || "").indexOf("g") >= 0 ? ' <span class="nqalso">(state media)</span>' : "") + "</a>";
    }).join("") + web + "</div>";
  }
  /* the search OSAP wrote for plain words, or that typed Boolean is followed as it stands. Edit puts it in the box, which is where it is changed. */
  function boolLine() {
    var Y = query(); if (!Y || !Y.ok) return "";
    if (!Y.auto) return '<p class="nqbool">Your Boolean search is followed exactly.</p>';
    if (Y.q === S.q.trim() && !Y.rank.length) return "";
    return '<p class="nqbool">Searched as <b class="nqbq">' + esc(Y.q) + '</b> <button type="button" class="nqedit" data-nq="edit">Edit</button>' +
      (Y.rank.length ? '<span class="nqrk">' + Y.rank.map(function (g) { return "“" + esc(g.t) + "”"; }).join(", ") + " only moves a headline up; it leaves none out.</span>" : "") + "</p>";
  }
  /* the same search for the Archive, which matches whole words where this box matches the start of a word, and takes 12 words at
     most (tools/news_wix_lib.mjs). The box's word tables hold stems ("Ukrain" for Ukraine, "Thai" for Thailand), so those are
     written out, or the Archive would find nothing for them (a word* would, but takes too long over every year). Too many words:
     the ones typed, without their variants. Typed Boolean goes as it is. */
  var ARC_MAX = 12;
  function arcQuery() {
    var Y = query(); if (!Y || !Y.ok) return S.q.trim();
    if (!Y.auto) return Y.q;
    var qt = function (t) { return /[^\p{L}\p{N}.'’-]/u.test(t) || /^(AND|OR|NOT)$/i.test(t) ? '"' + t + '"' : t; };
    var n = Y.notT.length, not = Y.notT.map(function (t) { return " NOT " + qt(t); }).join("");
    var groups = Y.req.map(function (g) {
      var seen = {}, out = [];
      [].concat.apply([g.t], g.alts.map(window.OSAP_BOOLQ.whole)).forEach(function (w) { var k = w.toLowerCase(); if (!seen[k]) { seen[k] = 1; out.push(qt(w)); } });
      n += out.length; return out;
    });
    if (n > ARC_MAX) groups = Y.req.map(function (g) { return [qt(g.t)]; });
    return groups.map(function (a) { return a.length > 1 ? "(" + a.join(" OR ") + ")" : a[0]; }).join(" AND ") + not;
  }
  /* may this plan search the Archive? A sign only: the server decides. True where there is no paywall. */
  function arcMay() { var T = window.OSAP_TIER; return !(T && T.feature) || T.feature("archive", "", true); }
  /* the offer under "Nothing on this", when no headline anywhere matches the words */
  function arcOffer() {
    var may = arcMay();
    return '<p class="nqarcp">For older news, the Archive goes back to April 2013.' + (may ? "" : " It comes with the Full plan. OSAP has not searched it for these words.") + "</p>" +
      '<p><button type="button" class="tdmap" data-nq="arcopen">' + (may ? "Search the Archive" : "See what Full adds") + "</button></p>";
  }
  function webUrl() {
    var q = (query() || {}).plain || S.q.trim();
    if (!q && S.topic && S.man) { var t = S.man.topics.filter(function (x) { return x.id === S.topic; })[0]; if (t) q = (t.words || []).slice(0, 3).map(function (w) { return '"' + w + '"'; }).join(" OR "); }
    if (W() === "here" && S.name) q = q + ' "' + S.name + '"';
    return "https://www.bing.com/news/search?q=" + encodeURIComponent(q.trim());
  }

  function topicOf() { return S.topic && S.man ? S.man.topics.filter(function (x) { return x.id === S.topic; })[0] || null : null; }
  /* the search as watch words (assets/osap-boolq.js syntax): the Boolean as it is
     run, and a data set is any one of its words. */
  function watchWords() {
    var Y = query(), t = topicOf(), parts = Y && Y.ok ? [Y.q] : [];
    if (t && Y && Y.ok && / OR /.test(Y.q)) parts[0] = "(" + Y.q + ")";
    if (t && t.words && t.words.length) parts.unshift("(" + t.words.slice(0, 12).map(function (w) { return '"' + String(w).replace(/"/g, "") + '"'; }).join(" OR ") + ")");
    return parts.join(" AND ");
  }
  function watchName() { var t = topicOf(); return [t ? t.name : "", S.q.trim()].filter(Boolean).join(" ").slice(0, 40); }
  function canWatch() { return S.cc && S.cc !== "ww" && window.OSAP_WATCH && window.OSAP_WATCH.openWords && window.OSAP_WATCH.country === S.cc; }
  function row(x, all) {
    var r = x.r, url = safeUrl(r[5]), w = when(r[1]), fl = r[7] || "", sub = gated(r[5]);
    /* the countries it is filed under: all of them when searching every country, else only the others it names */
    var where = (all ? x.ccs : x.ccs.filter(function (c) { return c !== S.cc; })).slice(0, 3).map(cName);
    return '<article class="nqrow"><a class="nqh" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(txt(r[2])) + "</a>" +
      (r[3] ? '<span class="nqorig" lang="">' + esc(txt(r[3])) + "</span>" : "") +
      /* every country: its countries are tags (the first thing to read when the list mixes countries), not in the outlet line */
      '<span class="nqsub">' + esc(r[4]) + also(x) + (where.length && !all ? " · " + esc(where.join(", ")) : "") + " · " + esc(w.txt) + "</span>" +
      '<span class="nqtags">' + (all ? where.map(function (c) { return '<span class="tdtag nqcctag">' + esc(c) + "</span>"; }).join("") : "") +
      (x.miss ? '<span class="tdtag nqmiss">Without “' + esc(x.miss) + "”</span>" : "") +
      '<span class="tdtag unv">' + (fl.indexOf("s") >= 0 ? "News search result" : "Unverified report") + "</span>" +
      (fl.indexOf("g") >= 0 ? '<span class="tdtag claim">State media</span>' : "") + (fl.indexOf("m") >= 0 ? '<span class="tdtag mt">Machine translated</span>' : "") +
      (sub ? '<span class="tdtag nqsubt" title="This site asks most readers for a subscription; some let a few articles through">May need a subscription</span>' : "") + "</span>" +
      (sub ? altHtml(x) : "") + (window.OSAP_FOLLOW ? window.OSAP_FOLLOW.btn({ u: r[5], t: txt(r[2]), s: r[4], d: r[1], c: x.ccs.indexOf(S.cc) >= 0 ? S.cc : x.ccs[0] }) : "") + "</article>";
  }
  /* a folded line names the other outlets that carry the same headline (or says how often one outlet filed it) */
  function also(x) {
    if (!x.n || x.n < 2) return "";
    var o = (x.outs || []).slice(1).filter(Boolean);
    if (!o.length) return ' <span class="nqalso">(filed ' + x.n + " times)</span>";
    return ' <span class="nqalso" title="' + esc("Same headline also from " + o.join(", ")) + '">· also ' + esc(o.slice(0, 2).join(", ")) + (o.length > 2 ? " +" + (o.length - 2) : "") + "</span>";
  }
  /* the other countries the headlines are filed under, most headlines first, each with Add to My countries */
  function ccList(list) {
    var n = {}, M = window.OSAP_MYCC;
    list.forEach(function (x) { x.ccs.forEach(function (c) { if (c && c !== S.cc && c !== "ww") n[c] = (n[c] || 0) + 1; }); });
    var ids = Object.keys(n).sort(function (a, b) { return n[b] - n[a] || cName(a).localeCompare(cName(b)); }).slice(0, 8);
    if (!ids.length) return "";
    var full = M && M.pins && M.pins().length >= 5;
    return '<div class="nqccs" role="list" aria-label="Countries with this reporting">' + ids.map(function (c) {
      var nm = cName(c), b = "";
      if (M && M.isPinned) b = M.isPinned(c) ? '<button type="button" class="nqccb" data-nqgo="' + esc(c) + '" aria-label="Open ' + esc(nm) + '">Open</button>' :
        full ? '<button type="button" class="nqccb" disabled title="My countries holds 5. Remove one under My countries to add ' + esc(nm) + '.">5 of 5 pinned</button>' :
        '<button type="button" class="nqccb add" data-nqpin="' + esc(c) + '" aria-label="Add ' + esc(nm) + ' to My countries">+ Add</button>';
      return '<span class="nqcc" role="listitem"><span class="nqccn">' + esc(nm) + ' <span class="nqccc">' + n[c] + "</span></span>" + b + "</span>";
    }).join("") + "</div>";
  }

  /* ---------- drawing ---------- */
  function drawChips() {
    var c = S.el && S.el.querySelector(".nqchips"); if (!c) return;
    /* a country's own data sets (countries in tools/topics.json) show only on that country, and in every-country search */
    var T = ((S.man && S.man.topics) || []).filter(function (t) { return !t.countries || W() === "all" || t.countries.indexOf(S.cc) >= 0 || S.topic === t.id; });
    c.innerHTML = T.length ? '<span class="nqlbl">Data sets</span>' + T.map(function (t) {
      return '<button type="button" data-nqt="' + esc(t.id) + '" aria-pressed="' + (S.topic === t.id) + '" title="' + esc((t.words || []).join(", ")) + '">' + esc(t.name) + "</button>"; }).join("") : "";
  }
  function optB(g, v, label, n, on) {
    return '<button type="button" data-nqf="' + g + '" data-v="' + esc(v) + '" data-fk="f:' + g + ":" + esc(v) + '" aria-pressed="' + !!on + '"' +
      (!on && n === 0 ? " disabled" : "") + ">" + esc(label) + (n == null ? "" : ' <span class="nqn">' + n.toLocaleString() + "</span>") + "</button>";
  }
  function grp(title, inner) { return inner ? '<div class="nqg" role="group" aria-label="' + esc(title) + '"><p class="nqgt">' + esc(title) + '</p><div class="nqopts">' + inner + "</div></div>" : ""; }
  /* the Sort menu and the Filter sheet over every headline found (here and, in the fallback, elsewhere) */
  function drawBar(all, shown) {
    var w = S.el && S.el.querySelector(".nqbarw"); if (!w) return;
    if (!all || !all.length) { w.innerHTML = ""; return; }
    var nf = nFilt();
    /* what a choice would show with the other filters kept, counted as lines (repeats folded) */
    var cnt = function (skip, test) { return folded(all.filter(function (x) { return test(x) && passes(x, skip); })).length; };
    var h = '<div class="nqbar"><label class="nqsortl"><span>Sort</span><select id="nq-sort" data-fk="sort">' +
      SORTS.map(function (o) { return '<option value="' + o[0] + '"' + (sorted() === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select></label>" +
      '<button type="button" class="nqfbtn" data-nq="sheet" data-fk="sheet" aria-expanded="' + F.open + '" aria-controls="nq-sheet">Filter' +
      (nf ? ' <span class="nqbadge" aria-label="' + nf + (nf === 1 ? " filter" : " filters") + ' on">' + nf + "</span>" : "") + "</button>" +
      (nf ? '<button type="button" class="tdlink nqclr" data-nq="clearf" data-fk="clearf">Clear filters</button>' : "") + "</div>";
    if (F.open) {
      var now = Date.now();
      var whenO = [["", "Any time"], ["1", "24 h"], ["3", "3 days"], ["7", "7 days"]].map(function (o) {
        return optB("when", o[0], o[1], o[0] ? cnt("when", function (x) { var a = now - dms(x); return isFinite(a) && a <= +o[0] * 864e5; }) : null, F.when === o[0]); }).join("");
      var srcO = optB("src", "feed", "Outlet feeds", cnt("src", function (x) { return !isSearch(x); }), F.src.feed) +
        optB("src", "search", "Search results", cnt("src", isSearch), F.src.search);
      var fl = function (c) { return function (x) { return String(x.r[7] || "").indexOf(c) >= 0; }; }, nfl = function (c) { var f = fl(c); return function (x) { return !f(x); }; };
      var stO = optB("state", "", "Include", null, !F.state) + optB("state", "only", "Only", cnt("state", fl("g")), F.state === "only") +
        optB("state", "hide", "Hide", cnt("state", nfl("g")), F.state === "hide");
      var mtO = optB("mt", "", "Any", null, !F.mt) + optB("mt", "only", "Translated", cnt("mt", fl("m")), F.mt === "only") +
        optB("mt", "hide", "Original", cnt("mt", nfl("m")), F.mt === "hide");
      var cc = {}, tp = {};
      folded(all.filter(function (x) { return passes(x, "cc"); })).forEach(function (x) { x.ccs.forEach(function (c) { if (c && c !== "ww") cc[c] = (cc[c] || 0) + 1; }); });
      folded(all.filter(function (x) { return passes(x, "tp"); })).forEach(function (x) { x.tp.forEach(function (t) { if (t) tp[t] = (tp[t] || 0) + 1; }); });
      Object.keys(F.cc).forEach(function (c) { if (F.cc[c] && !cc[c]) cc[c] = 0; });
      Object.keys(F.tp).forEach(function (t) { if (F.tp[t] && !tp[t]) tp[t] = 0; });
      var ccO = Object.keys(cc).sort(function (a, b) { return (F.cc[b] ? 1 : 0) - (F.cc[a] ? 1 : 0) || cc[b] - cc[a] || cName(a).localeCompare(cName(b)); }).slice(0, 14)
        .map(function (c) { return optB("cc", c, cName(c), cc[c], F.cc[c]); }).join("");
      var TN = {}; ((S.man && S.man.topics) || []).forEach(function (t) { TN[t.id] = t.name; });
      var tpO = Object.keys(tp).filter(function (t) { return TN[t]; }).sort(function (a, b) { return tp[b] - tp[a] || TN[a].localeCompare(TN[b]); }).slice(0, 14)
        .map(function (t) { return optB("tp", t, TN[t], tp[t], F.tp[t]); }).join("");
      h += '<div id="nq-sheet" class="nqsheet" role="region" aria-label="Filter headlines">' +
        grp("When", whenO) + grp("Source type", srcO) + grp("State media", stO) + grp("Machine translation", mtO) +
        grp("Country", ccO) + grp("Data set", tpO) +
        grp("Repeats", '<button type="button" data-nq="fold" data-fk="fold" aria-pressed="' + F.fold + '">Fold identical headlines</button>') +
        '<div class="nqsfoot">' + (nf ? '<button type="button" class="tdlink" data-nq="clearf" data-fk="clearf2">Clear all</button>' : "") +
        '<button type="button" class="tdmap" data-nq="sheet" data-fk="done">Show ' + shown.toLocaleString() + " " + (shown === 1 ? "headline" : "headlines") + "</button></div></div>";
    }
    w.innerHTML = h;
  }
  /* redrawing keeps the keyboard where it was (the list redraws as each day of the index arrives) */
  function keepFocus(fn) {
    var a = document.activeElement, fk = a && S.el && S.el.contains(a) && a.getAttribute("data-fk");
    fn();
    if (!fk) return;
    var sel = '[data-fk="' + (window.CSS && CSS.escape ? CSS.escape(fk) : fk.replace(/["\\]/g, "")) + '"]', b = S.el.querySelector(sel);
    if (b && b !== document.activeElement) try { b.focus({ preventScroll: true }); } catch (e) {}
  }
  /* ---------- the archive: reports older than the index ---------- */
  var A = { q: null, order: "newest", rows: [], next: null, busy: false, err: "", need: "", days: 0, about: null, held: 0 };
  /* the words and the country they were searched in: a new search shows the archive button again */
  function arcKey() { return S.q.trim() + "\u0001" + (W() === "here" && S.cc !== "ww" ? S.cc : ""); }
  function arcStart(order) { A = { q: arcKey(), order: order, rows: [], next: null, busy: false, err: "", need: "", days: 0, about: null, held: 0 }; arcNext(true); }
  function arcNext(first) {
    if (A.busy || (!first && !A.next)) return;
    var key = A.q, t = window.OSAP_TIER, tok = t && t.token ? t.token() : Promise.resolve(null);
    var qs = "q=" + encodeURIComponent((query() || {}).plain || "") + "&order=" + A.order + (W() === "here" && S.cc !== "ww" ? "&cc=" + encodeURIComponent(S.cc) : "") +
      (A.next ? "&cursor=" + encodeURIComponent(A.next) : "");
    A.busy = true; draw();
    tok.then(function (a) { return fetch("api/news-archive?" + qs, { headers: a ? { authorization: "Bearer " + a } : {}, cache: "no-store" }); })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._s = r.status; return j; }); })
      .then(function (j) {
        if (A.q !== key) return;   /* the words changed meanwhile */
        A.busy = false;
        if (j._s === 401 || j._s === 402) { A.need = j.need || "full"; A.err = j._s === 401 ? "Sign in with a Full plan to search the archive." : "Searching the archive needs the Full plan."; A.next = null; draw(); return; }
        if (j._s !== 200) { A.err = j.error || (j._s === 404 ? "The archive is searched on the OSAP site." : "The archive could not be searched just now."); A.next = null; draw(); return; }
        A.err = (j.failed && j.failed.length) ? j.failed.length + (j.failed.length === 1 ? " day" : " days") + " of the archive could not be read and were skipped." : "";
        A.rows = A.rows.concat(j.results || []); A.next = j.next || null; A.days += (j.searched || []).length; A.about = j.archive || A.about; A.held += j.held_back || 0;
        draw();
      }).catch(function () { if (A.q !== key) return; A.busy = false; A.next = null; A.err = navigator.onLine === false ? "Offline: the archive needs a connection." : "The archive could not be searched just now."; draw(); });
  }
  function arcRow(x) {
    var url = safeUrl(x.link), fl = x.flags || "", where = (x.cc || []).filter(function (c) { return c !== S.cc; }).slice(0, 3).map(cName);
    return '<article class="nqrow"><a class="nqh" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(txt(x.title)) + "</a>" +
      (x.orig ? '<span class="nqorig" lang="">' + esc(txt(x.orig)) + "</span>" : "") +
      '<span class="nqsub">' + esc(x.outlet) + (where.length ? " · " + esc(where.join(", ")) : "") + " · " + esc(String(x.date || "").replace("T", " ")) + " UTC</span>" +
      '<span class="nqtags"><span class="tdtag unv">Archived report</span>' +
      /* a GDELT row (collection "gdelt"): GDELT named with a link, as its terms ask, and a headline read from the link's words */
      (x.via && safeUrl(x.via.url) ? '<a class="tdtag" href="' + esc(safeUrl(x.via.url)) + '" target="_blank" rel="noopener noreferrer">Link list: ' + esc(x.via.name) + "</a>" : "") +
      (fl.indexOf("u") >= 0 ? '<span class="tdtag" title="The source list gives no headline; these are the words in the link">Headline from the link</span>' : "") +
      (safeUrl(x.wayback) ? '<a class="tdtag" href="' + esc(safeUrl(x.wayback)) + '" target="_blank" rel="noopener noreferrer" title="The Wayback Machine copy nearest this date, if one was saved">Archived copy</a>' : "") +
      (fl.indexOf("g") >= 0 ? '<span class="tdtag claim">State media</span>' : "") +
      (fl.indexOf("m") >= 0 ? '<span class="tdtag mt">Machine translated</span>' : "") +
      '<span class="tdtag" title="SHA-256 of this archived record (rules newsarc-v1), sealed ' + esc(x.archived_at || "") + '">#' + esc(String(x.sha256 || "").slice(0, 10)) + "</span></span>" + (window.OSAP_FOLLOW ? window.OSAP_FOLLOW.btn({ u: x.link, t: txt(x.title), s: x.outlet, d: x.date, c: (x.cc || []).indexOf(S.cc) >= 0 ? S.cc : (x.cc || [])[0] }) : "") + "</article>";
  }
  function arcHtml() {
    var ab = A.about, span = ab && ab.first ? " (" + ab.first + " to " + ab.last + ")" : "", n = A.rows.length;
    var h = '<section class="nqwide nqarc" aria-label="Older reports in the archive"><p class="nqwh"><b>Older reports in the archive' + esc(span) + ".</b> " +
      (A.order === "oldest" ? "Earliest report OSAP holds first. " : "Newest first. ") +
      (A.days ? n.toLocaleString() + (n === 1 ? " match" : " matches") + " in " + A.days + (A.days === 1 ? " day" : " days") + " searched" + (A.busy ? " (searching…)" : A.next ? "." : ", every day searched.") : (A.busy ? "Searching…" : "")) +
      (A.held ? " " + A.held + " from sources the paid version cannot show were left out." : "") + "</p>";
    if (A.err) h += '<p class="nqnote">' + esc(A.err) + (A.need && window.OSAP_TIER && window.OSAP_TIER.open ? ' <button type="button" class="tdlink" data-nq="plans">See plans</button>' : "") + "</p>";
    if (A.days && !n && !A.next && !A.busy && !A.err) h += '<p class="nqnote">Nothing on this in the archive either.</p>';
    h += "</section>";
    A.rows.slice(0, 300).forEach(function (x) { h += arcRow(x); });
    var b = [];
    if (A.next && !A.busy) b.push('<button type="button" class="tdlink" data-nq="arcmore">' + (A.order === "oldest" ? "Search more days" : "Search further back") + "</button>");
    if (A.days || n) b.push('<button type="button" class="tdlink" data-nq="arcold">' + (A.order === "oldest" ? "Show newest first" : "Show the earliest report OSAP holds first") + "</button>");
    if (b.length) h += '<div class="tdlinks">' + b.join("") + "</div>";
    return h;
  }
  function draw() { keepFocus(draw0); drawClear(); }
  /* "Clear the search" (owner 2027-01-01: a long list of headlines reads as a different page). Beside the box while a search or a
     data set is on, and at the top of the screen once the box has scrolled away (the foot is Go to map's), with what was searched. */
  function searching() { return !!(S.q.trim() || S.topic); }
  function drawClear() {
    if (!S.el) return;
    var b = S.el.querySelector(".nqform .nqcs"), f = S.el.querySelector(".nqfloat"); if (!b || !f) return;
    var on = searching(), t = topicOf();
    b.hidden = !on; f.hidden = !on || !S.away;
    f.querySelector(".nqfw").textContent = on ? "Results: " + [S.q.trim(), t ? t.name : ""].filter(Boolean).join(", ") : "";
  }
  /* back to Today as it opens: no words, no data set, no filters, scrolled to the top. The sort choice stays. */
  function clearAll() {
    clearTimeout(deb);
    var i = S.el.querySelector("#nq-q"), pg = S.el.closest("#today");
    S.q = ""; S.topic = ""; S.where = "here"; S.shown = PAGE; S.away = false; clearF(); F.open = false;
    A = { q: null, order: "newest", rows: [], next: null, busy: false, err: "", need: "", days: 0, about: null, held: 0 };
    i.value = ""; i.dispatchEvent(new Event("input", { bubbles: true }));   /* the "Go to" row (osap-findall.js) follows the box */
    clearTimeout(deb); drawChips(); draw();
    if (pg) pg.scrollTop = 0;
    /* on a touch screen the box is not focused: the keyboard would cover the page just returned to */
    var to = window.matchMedia && matchMedia("(pointer:coarse)").matches ? pg : i;
    if (to) try { to.focus({ preventScroll: true }); } catch (e) {}
    var st = S.el.querySelector(".nqlive"); if (st) st.textContent = "Search cleared. Back to Today.";
  }
  function draw0() {
    if (!S.el) return;
    var box = S.el.querySelector(".nqres"); if (!box) return;
    if (Q.t) { clearTimeout(Q.t); Q.t = 0; }
    var R0 = results(), h = "", total = S.man ? counted(S.days.length) : 0, done = S.man ? counted(S.loaded) : 0;
    if (R0 === null) {
      drawBar(null, 0);
      box.innerHTML = S.err ? '<p class="nqnote">' + esc(S.err) + "</p>" : "";
      return;
    }
    var bad = query(); bad = bad && !bad.ok ? bad : null;
    if (bad) {
      drawBar(null, 0);
      box.innerHTML = '<p class="nqnote nqbad" role="status">OSAP cannot run this Boolean search yet: ' + esc(bad.err) + ".</p>";
      return;
    }
    /* fold repeats, then the analyst's filters and sort; the fallback and "nothing found" still go by what the pool holds */
    var Rd = folded(R0), E0 = W() === "here" && Rd.length < THIN ? results("else") : null, wide0 = E0 ? folded(E0) : null;
    var ok = function (x) { return passes(x); };
    var R = ordered(folded(R0.filter(ok))), wide = E0 ? ordered(folded(E0.filter(ok))) : null;
    var nf = nFilt(), reps = R0.length - Rd.length + (E0 ? E0.length - wide0.length : 0);
    var rd = reading(), soFar = rd ? " so far" : "", dn = done + (done === 1 ? " day" : " days");
    var fresh = E0 || !S.man || sorted() === "old" ? [] : ordered(newer(R0)), Fs = fresh.slice(0, NEAR);
    var C = (Rd.length < THIN || fresh.length) && S.man ? folded(near().filter(ok)) : [];
    drawBar(R0.concat(E0 || [], fresh), R.length + (wide ? wide.length : 0) + Fs.length);
    var own = S.topic ? "" : ownSince();   /* data sets are known only from the day files */
    var status = S.busy && !S.man ? "Opening the news index…" :
      (S.man ? "Searched " + done + " of " + total + " days" + (S.busy ? " (reading the next day…)" : "") + " · " + S.rows.length.toLocaleString() + " headlines" + (own ? " · " + S.name + " back to " + own : "") : "");
    /* little or nothing filed under this country: the same search in every other country, shown below it */
    var none = !Rd.length && !(wide0 && wide0.length), allDone = S.man && done >= total && !rd;
    var gone = !none && !R.length && !(wide && wide.length);
    h += '<div class="nqstat"><span><b>' + R.length.toLocaleString() + "</b> " + (nf ? "of " + Rd.length.toLocaleString() + " " : "") + (R.length === 1 && !nf ? "headline" : "headlines") +
      (W() === "here" ? " filed under " + esc(S.name) : " from every country") + soFar + "</span><span class=\"nqobs\">" + esc(status) +
      (reps > 0 ? " · " + reps.toLocaleString() + (reps === 1 ? " repeat" : " repeats") + " folded" : "") + "</span></div>";
    h += boolLine();
    if (gone) h += '<div class="nqnone" role="status"><p><b>No headlines match these filters.</b> ' + (Rd.length + (wide0 ? wide0.length : 0)).toLocaleString() +
      ' found before filtering.</p><p><button type="button" class="tdmap" data-nq="clearf">Clear filters</button></p></div>';
    if (S.err) h += '<p class="nqnote">' + esc(S.err) + "</p>";
    if (S.man && S.man.relevance && S.man.relevance.left_out) h += '<p class="nqnote">Only security, politics, crime, disaster, health and economic news is searched: ' +
      S.man.relevance.left_out.toLocaleString() + " sport, celebrity and lifestyle headlines of the last " + total + " days are left out (they stay in Local news).</p>";
    var left = S.shown;
    var Cs = R.length + (wide ? wide.length : 0) <= left ? C.slice(0, NEAR) : [];   /* close matches come after every real one */
    altsFor(Fs.concat(R.slice(0, left), (wide || []).slice(0, Math.max(0, left - R.length)), Cs));
    if (Fs.length) {
      h += '<section class="nqwide nqnew" aria-label="Newer from other countries"><p class="nqwh"><b>Newer from other countries' + soFar + ": " + fresh.length.toLocaleString() + (fresh.length === 1 ? " headline" : " headlines") +
        "</b> on this" + (R0.length ? ", later than the newest filed under " + esc(S.name) : "") + "." + (fresh.length > Fs.length ? " " + Fs.length + " are shown; search every country for the rest." : "") + "</p></section>";
      Fs.forEach(function (x) { h += row(x, true); });
      if (R.length) h += '<p class="nqwh nqhere"><b>Filed under ' + esc(S.name) + "</b></p>";
    }
    R.slice(0, left).forEach(function (x) { h += row(x, W() === "all"); });
    left -= Math.min(left, R.length);
    if (wide && wide.length) {
      h += '<section class="nqwide" aria-label="From other countries"><p class="nqwh"><b>' + (rd ? "Still searching " + esc(S.name) + "." : Rd.length ? "Only " + Rd.length + " filed under " + esc(S.name) + "." :
        "Nothing filed under " + esc(S.name) + (own ? " since " + own + "." : " in the last " + dn + " searched.")) + "</b> Here is what OSAP holds from other countries" + soFar + ": " +
        wide.length.toLocaleString() + " " + (wide.length === 1 ? "headline" : "headlines") + (nf ? " with these filters" : "") + ".</p>" + ccList(wide) + "</section>";
      wide.slice(0, left).forEach(function (x) { h += row(x, true); });
    }
    var shownAll = R.length + (wide ? wide.length : 0);
    var offer = none && S.man && !rd && !!query() && !S.topic && !!window.OSAP_ARCHIVE;
    if (none && S.man && S.loaded && rd) {
      h += '<div class="nqnone" role="status"><p><b>Still searching.</b> ' + dn + " read so far, " + (counted(upto(S.want)) - done) + " more to read before OSAP can say what it holds.</p></div>";
    } else if (none && S.man && !rd) {
      h += '<div class="nqnone" role="status"><p><b>' + (C.length ? "No headline has all these words in the last " + dn + " searched" : allDone ? "No reporting on this in the last " + total + " days" : "Nothing on this in the last " + dn + " searched") +
        "</b> of the headlines OSAP holds, in " + (S.cc === "ww" ? "any country" : esc(S.name) + " or any other country") + "." +
        (allDone ? "" : " Older days may have it.") + "</p>" + (offer ? arcOffer() : "") +
        (canWatch() ? '<p><button type="button" class="' + (offer ? "tdlink" : "tdmap") + '" data-nq="watch">Watch for this in ' + esc(S.name) + '</button></p><p class="nqnote">Tells you when new reports in ' + esc(S.name) + " match. You check the words before saving.</p>" : "") + "</div>";
    }
    if (Cs.length) {
      h += '<section class="nqwide nqnear" aria-label="Close matches"><p class="nqwh"><b>Close matches' + soFar + ": " + C.length.toLocaleString() + (C.length === 1 ? " headline" : " headlines") +
        "</b> with all but one of your words. Each says which word it lacks, and none is counted above." + (query().req.some(function (t) { return fold(t.t).trim() === fold(S.name).trim(); }) ? " A headline filed under " + esc(S.name) + " need not name it." : "") + (C.length > Cs.length ? " The closest " + Cs.length + " are shown; use fewer words to see the rest." : "") + "</p></section>";
      Cs.forEach(function (x) { h += row(x, true); });
    }
    /* the long-term archive (netlify/functions/osap-news-archive.mjs, rules newsarc-v1): reports older than the index's days,
       Full plan (owner 2026-12-13); offered once every day of the index has been searched for these words */
    var Y = query(), arcOn = allDone && !!Y && Y.ok && !S.topic, arc1 = arcOn && Y.auto;   /* the older archive search takes plain words only */
    if (arc1 && A.q === arcKey()) h += arcHtml();
    var more = [];
    if (shownAll > S.shown) more.push('<button type="button" class="tdlink" data-nq="more">Show ' + Math.min(PAGE, shownAll - S.shown) + " more</button>");
    if (S.man && done < total && !rd) more.push('<button type="button" class="tdlink" data-nq="older">Search older days (' + (total - done) + " more)</button>");
    /* nothing here or anywhere: every country was already searched, so no toggle */
    if (S.cc !== "ww" && !(none && W() === "here")) more.push(W() === "here" ? '<button type="button" class="tdlink" data-nq="all">Search every country</button>' : '<button type="button" class="tdlink" data-nq="here">Only ' + esc(S.name) + "</button>");
    if (!none && Rd.length < THIN && canWatch()) more.push('<button type="button" class="tdlink" data-nq="watch">Watch for this in ' + esc(S.name) + "</button>");
    if (arc1 && A.q !== arcKey()) more.push('<button type="button" class="tdlink" data-nq="arc">Search older reports in the archive</button>');
    /* the Archive section (assets/osap-archive.js): the same words over every year, with Boolean search */
    if (arcOn && window.OSAP_ARCHIVE && !offer) more.push('<button type="button" class="tdlink" data-nq="arcopen">Search every year in the Archive</button>');
    more.push('<a class="tdlink nqweb" href="' + esc(webUrl()) + '" target="_blank" rel="noopener noreferrer">' + (Rd.length < 5 ? "Find more on the web ↗" : "More on the web ↗") + "</a>");
    h += '<div class="tdlinks">' + more.join("") + "</div>";
    box.innerHTML = h;
  }
  var deb = 0;
  function mount(el, cc, name) {
    if (!el) return;
    S.cc = cc; S.name = name || cc.toUpperCase();
    if (S.el === el) return;
    S.el = el;
    el.innerHTML = '<form class="nqform" role="search"><label class="tdvh" for="nq-q">Search news</label>' +
      '<input id="nq-q" type="search" autocomplete="off" enterkeyhint="search" maxlength="600" placeholder="Search the news" title="Plain words are written out as a Boolean search. You can also type AND, OR, NOT, brackets, &quot;a phrase&quot; and -word" value="' + esc(S.q) + '">' +
      '<button type="button" class="nqcs" data-nq="clearall" hidden>Clear the search</button>' +
      '<button type="submit" class="tdmap">Search</button></form>' +
      '<div class="nqfloat" hidden><div><span class="nqfw"></span><button type="button" class="nqcs" data-nq="clearall">Clear the search</button></div></div>' +
      '<div class="nqchips"></div><div class="nqbarw"></div><div class="nqres" aria-live="polite"></div><p class="nqlive tdvh" role="status"></p>';
    if (window.IntersectionObserver) new IntersectionObserver(function (es) {
      var x = es[es.length - 1]; S.away = !x.isIntersecting && x.boundingClientRect.height > 0 && x.boundingClientRect.top < 0; drawClear();
    }).observe(el.querySelector(".nqform"));
    drawChips();
    if (!S.man) { var c = el.querySelector(".nqchips"); c.innerHTML = '<button type="button" class="nqload" data-nq="load">Show data sets (earthquakes, storms, floods…)</button>'; }
    el.addEventListener("submit", function (e) { e.preventDefault(); clearTimeout(deb); S.q = el.querySelector("#nq-q").value; S.shown = PAGE; ensure(); draw(); });
    el.addEventListener("change", function (e) {
      if (e.target.id !== "nq-sort") return;
      F.sort = e.target.value; F.set = true; S.shown = PAGE; try { localStorage.setItem("osap-nq-sort", F.sort); } catch (x) {}
      draw();
    });
    el.addEventListener("input", function (e) {
      if (e.target.id !== "nq-q") return;
      clearTimeout(deb); deb = setTimeout(function () { S.q = e.target.value; S.shown = PAGE; if (S.q.trim()) ensure(); draw(); }, 250);
    });
    el.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-nqt],[data-nq],[data-nqpin],[data-nqgo],[data-nqf]"); if (!b) return;
      var fg = b.getAttribute("data-nqf");
      if (fg) {
        var v = b.getAttribute("data-v") || "";
        if (fg === "src" || fg === "cc" || fg === "tp") F[fg][v] = !F[fg][v]; else F[fg] = F[fg] === v ? "" : v;
        S.shown = PAGE; draw(); return;
      }
      var t = b.getAttribute("data-nqt"), a = b.getAttribute("data-nq");
      if (t != null) { S.topic = S.topic === t ? "" : t; S.shown = PAGE; drawChips(); ensure(); draw(); return; }
      if (a === "edit") { var bx = S.el.querySelector("#nq-q"); S.q = query().q; bx.value = S.q; S.shown = PAGE; draw(); bx.focus(); return; }
      if (a === "load") { ensure(); return; }
      if (a === "clearall") { clearAll(); return; }
      if (a === "sheet") { F.open = !F.open; draw(); if (!F.open) { var fb = S.el.querySelector(".nqfbtn"); if (fb) try { fb.focus(); } catch (x) {} } return; }
      if (a === "clearf") { clearF(); S.shown = PAGE; draw(); var fb2 = S.el.querySelector(".nqfbtn"); if (fb2 && b.closest(".nqres")) try { fb2.focus({ preventScroll: true }); } catch (x) {} return; }
      if (a === "fold") { F.fold = !F.fold; S.shown = PAGE; draw(); return; }
      if (a === "more") { S.shown += PAGE; draw(); return; }
      if (a === "arc") { arcStart("newest"); return; }
      if (a === "arcopen") {
        var TR = window.OSAP_TIER;
        if (TR && TR.feature && !TR.feature("archive", "The Archive")) return;   /* the plans, with Full marked */
        if (window.OSAP_ARCHIVE) window.OSAP_ARCHIVE.show(arcQuery());
        return;
      }
      if (a === "arcold") { arcStart(A.order === "oldest" ? "newest" : "oldest"); return; }
      if (a === "arcmore") { arcNext(); return; }
      if (a === "plans" && window.OSAP_TIER && window.OSAP_TIER.open) { window.OSAP_TIER.open(); return; }
      if (a === "older") { S.want = Math.min(S.want + MORE_DAYS, counted(S.days.length)); ensure(); return; }
      if (a === "all" || a === "here") { S.where = a; S.shown = PAGE; drawChips(); draw(); return; }
      /* the watch window opens over the map (as Search opens tools), so Today steps aside first; its words stay in the box */
      if (a === "watch" && canWatch()) { var T = window.OSAP_TODAY; if (T && T.isOpen && T.isOpen()) T.hide(); window.OSAP_WATCH.openWords(watchWords(), watchName()); return; }
      var pin = b.getAttribute("data-nqpin"), go = b.getAttribute("data-nqgo"), M = window.OSAP_MYCC;
      if (pin && M && M.togglePin) {
        var nm = cName(pin), done = !M.isPinned(pin) && M.togglePin(pin);
        draw(); var st = S.el.querySelector(".nqlive"); if (st) st.textContent = done ? nm + " added to My countries." : "My countries holds 5 already.";
        var nb = S.el.querySelector('[data-nqgo="' + pin + '"]'); if (nb) try { nb.focus(); } catch (e) {}
        return;
      }
      if (go && M && M.go) M.go(go);
    });
    draw();
  }
  var CSS = ".tdq{margin-bottom:12px}" +
    ".nqwide{margin:10px 0 2px;padding:10px 12px;border:1px solid var(--line);border-left:3px solid var(--accent,var(--ink));border-radius:8px;background:var(--surface)}" +
    ".nqwh{margin:0;font-size:13.5px;line-height:1.45}.nqccs{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}" +
    ".nqcc{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);border-radius:22px;padding:2px 2px 2px 12px;font-size:13px;min-height:44px}" +
    ".nqccc{color:var(--muted);font-size:12px}.nqccb{font:inherit;font-size:12.5px;min-height:40px;min-width:56px;padding:3px 12px;border-radius:20px;cursor:pointer;border:1px solid var(--line);background:transparent;color:var(--ink)}" +
    ".nqccb.add{color:var(--accent,var(--ink));border-color:var(--accent,var(--ink));font-weight:600}.nqccb.add:hover{background:var(--accent-soft,transparent)}.nqccb:disabled{cursor:not-allowed;color:var(--muted)}" +
    ".nqnone{margin:10px 0 2px;padding:10px 12px;border:1px dashed var(--line);border-radius:8px;font-size:13.5px}.nqnone p{margin:0 0 6px}.nqnone p:last-child{margin:0}" +
    ".nqbool{column-span:all;margin:4px 0 6px;font-size:13px;line-height:1.5;color:var(--muted);overflow-wrap:anywhere}.nqbq{color:var(--ink);font-weight:600}.nqrk{display:block;font-size:12px}" +
    ".nqedit{font:inherit;font-weight:600;min-height:40px;min-width:48px;padding:2px 10px;margin-left:2px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);cursor:pointer}" +
    ".nqhere{margin:14px 0 4px;column-span:all}" +
    ".nqcctag{font-weight:600}.nqwide,.nqnone{column-span:all}.nqform{display:flex;gap:6px;flex-wrap:wrap}" +
    "#nq-q{flex:1 1 260px;min-width:0;font:inherit;font-size:16px;min-height:44px;padding:6px 12px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink)}" +
    ".nqcs{font:inherit;font-size:14px;font-weight:600;white-space:nowrap;min-height:44px;padding:6px 14px;border:1px solid var(--accent,var(--ink));border-radius:8px;background:var(--surface);color:var(--accent,var(--ink));cursor:pointer}.nqcs:hover{background:var(--accent-soft,var(--surface))}.nqcs[hidden],.nqfloat[hidden]{display:none}" +
    /* no height of its own, so the list never moves when it comes and goes */
    ".nqfloat{position:sticky;top:0;height:0;z-index:2}.nqfloat>div{position:absolute;left:50%;top:calc(8px + env(safe-area-inset-top,0px));transform:translateX(-50%);display:flex;align-items:center;gap:10px;box-sizing:border-box;max-width:min(100%,560px);padding:6px 6px 6px 14px;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--ink);box-shadow:0 4px 16px rgba(0,0,0,.25)}" +
    ".nqfw{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13.5px}.nqfloat .nqcs{flex:none}" +
    ".nqchips{display:flex;gap:6px;flex-wrap:nowrap;overflow-x:auto;padding:8px 0 2px;scrollbar-width:thin;align-items:center}.nqlbl{font-size:12px;color:var(--muted);white-space:nowrap}" +
    ".nqchips button{font:inherit;font-size:12.5px;white-space:nowrap;cursor:pointer;border:1px solid var(--line);background:var(--surface);color:var(--ink);border-radius:16px;min-height:32px;padding:3px 11px}" +
    ".nqchips button[aria-pressed=true]{background:var(--ink);color:var(--surface);border-color:var(--ink)}.nqchips .nqload{border-style:dashed;color:var(--muted)}" +
    ".nqstat{display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between;font-size:13px;margin:8px 0 2px}.nqobs,.nqnote,.nqsub,.nqorig{font-size:12px;color:var(--muted)}" +
    ".nqres{columns:2 420px;column-gap:18px}.nqstat,.nqres .tdlinks,.nqnote{column-span:all}" +
    ".nqrow{break-inside:avoid;display:flex;flex-direction:column;gap:2px;padding:7px 0;border-top:1px solid var(--line-soft,var(--line))}" +
    ".nqh{font-weight:600;font-size:14.5px;color:var(--ink);text-decoration:none;overflow-wrap:anywhere}.nqh:hover{text-decoration:underline}.nqorig{overflow-wrap:anywhere}" +
    ".nqtags{display:flex;flex-wrap:wrap;gap:4px}.nqweb{text-decoration:none;display:inline-flex;align-items:center}" +
    ".nqbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0 0}.nqsortl{display:inline-flex;align-items:center;gap:6px;font-size:13px;color:var(--muted)}" +
    "#nq-sort{font:inherit;font-size:14px;min-height:40px;padding:4px 8px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink)}" +
    ".nqfbtn{font:inherit;font-size:14px;min-height:40px;padding:4px 14px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);cursor:pointer;display:inline-flex;align-items:center;gap:6px}" +
    ".nqfbtn[aria-expanded=true]{border-color:var(--ink)}.nqbadge{display:inline-block;min-width:20px;line-height:20px;border-radius:10px;background:var(--ink);color:var(--surface);font-size:12px;font-weight:700;text-align:center;padding:0 5px}" +
    ".nqclr{min-height:40px}.nqsheet{margin:8px 0 2px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--surface)}" +
    ".nqg{margin:0 0 10px}.nqgt{margin:0 0 5px;font-size:12px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.04em}" +
    ".nqopts{display:flex;flex-wrap:wrap;gap:6px}.nqsheet .nqopts button{font:inherit;font-size:13px;min-height:40px;padding:3px 12px;border:1px solid var(--line);border-radius:20px;background:transparent;color:var(--ink);cursor:pointer}" +
    ".nqsheet .nqopts button[aria-pressed=true]{background:var(--ink);color:var(--surface);border-color:var(--ink)}.nqsheet .nqopts button:disabled{opacity:.45;cursor:not-allowed}" +
    ".nqn{font-size:11.5px;opacity:.75;margin-left:2px}.nqsfoot{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;border-top:1px solid var(--line-soft,var(--line));padding-top:10px;position:sticky;bottom:0;z-index:2;background:var(--surface);margin:0 -12px -10px;padding:10px 12px calc(10px + env(safe-area-inset-bottom,0px));border-radius:0 0 10px 10px}" +
    ".nqsfoot .tdmap{min-height:44px}.nqalso{color:var(--muted)}" +
    ".nqsubt{font-weight:600}.nqalt{margin:4px 0 2px;padding:2px 0 2px 10px;border-left:3px solid var(--line);font-size:13.5px;line-height:1.4}.nqaltl{margin:0;font-size:12.5px;color:var(--muted)}" +
    ".nqalta,.nqaltw{display:block;padding:5px 0;color:var(--ink);text-decoration:none;overflow-wrap:anywhere}.nqalta:hover,.nqaltw:hover{text-decoration:underline}.nqaltw{color:var(--accent,var(--ink))}" +
    "@media (pointer:coarse){.nqalta,.nqaltw{padding:10px 0;min-height:40px;box-sizing:border-box}}";
  var st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
  window.OSAP_NEWSQ = { mount: mount };
})();
