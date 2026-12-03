/* AXIOM OSAP: news search over the one news pool, shown first on the Today screen.
   Self-contained block loaded after the main page script. The pool is every national outlet's headlines for every country
   (tools/news_feeds.json, kept 30 days) plus the searches of each data set in tools/topics.json; the refresh job writes it as
   a small manifest (data/live/news-index.js) and one file per day (data/live/news-index/<day>.js), built by tools/news_index.mjs.
   Nothing is loaded until the search box is used or a data set is picked; then the days load newest first and matches
   show as each day arrives. Read-only: it never changes a record.
   - Words: every word must appear, at the start of a word, in the headline (English or original); "quoted phrases" stay
     together and -word leaves headlines with that word out. Accents and case do not matter.
   - Where: this country (headlines filed under it: its own outlets, or a search result that names it) or every country.
   - Data sets: saved keyword filters from tools/topics.json; pick one to see its latest headlines, or combine with words.
   - Little or nothing here (Shane 2026-12-03, a user searched a topic outside their countries and saw nothing): when fewer
     than THIN headlines are filed under this country, the same words are searched in every other country at once and shown
     under "Nothing filed under <country>… here is what OSAP holds from other countries", each with its countries named, and
     the countries found are listed with one-tap "Add" to My countries (assets/osap-mycountries.js). When nothing matches
     anywhere in the days searched, it says so with the number of days and offers older days, a watch on the words for this
     country (OSAP_WATCH.openWords, saved only when the analyst presses Save) and the web link. Never a bare empty list.
   - More: a link to the same words in Bing News, for reporting the pool does not hold. It leaves the app.
   Only news that matters to an analyst or a security team is in the pool (tools/relevance.json).
   Every line is a source's headline with its outlet, time and link, not a verified report. */
(function () {
  "use strict";
  if (/[?&](watchscan|wopen)=/.test(location.search)) return;
  var PAGE = 30, FIRST_DAYS = 3, MORE_DAYS = 7, THIN = 3;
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
  /* "a b" -> [{re, not}]; quoted phrases kept together; -word excludes */
  function parse(q) {
    var out = [], m, rx = /(-?)"([^"]+)"|(-?)(\S+)/g;
    while ((m = rx.exec(q))) {
      var not = !!(m[1] || m[3]), t = m[2] || m[4]; if (!t || t === "-") continue;
      var re = termRe(t); if (re) out.push({ re: re, not: not });
    }
    return out;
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
  function ensure() {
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
        S.rows.push({ r: r, ccs: ok, f: fold(r[2] + " \n " + r[3] + " \n " + r[4]), tp: String(r[8] || "").split(",") });
      });
      S.loaded++; S.busy = false; draw(); ensure();
    });
  }

  /* ---------- search ---------- */
  /* where: "here" (filed under this country), "else" (not filed under it: every other country) or "all"; default the reader's */
  function results(where) {
    var terms = parse(S.q), pos = terms.filter(function (t) { return !t.not; });
    if (!pos.length && !S.topic) return null;
    var out = [], wh = where || W();
    for (var i = 0; i < S.rows.length; i++) {
      var x = S.rows[i];
      if (wh === "here" && !here(x.ccs)) continue;
      if (wh === "else" && here(x.ccs)) continue;
      if (S.topic && x.tp.indexOf(S.topic) < 0) continue;
      var ok = true;
      for (var k = 0; k < terms.length && ok; k++) ok = terms[k].re.test(x.f) !== terms[k].not;
      if (ok) out.push(x);
    }
    out.sort(function (a, b) { return a.r[1] < b.r[1] ? 1 : a.r[1] > b.r[1] ? -1 : 0; });
    return out;
  }
  function webUrl() {
    var q = S.q.trim();
    if (!q && S.topic && S.man) { var t = S.man.topics.filter(function (x) { return x.id === S.topic; })[0]; if (t) q = (t.words || []).slice(0, 3).map(function (w) { return '"' + w + '"'; }).join(" OR "); }
    if (W() === "here" && S.name) q = q + ' "' + S.name + '"';
    return "https://www.bing.com/news/search?q=" + encodeURIComponent(q.trim());
  }

  function topicOf() { return S.topic && S.man ? S.man.topics.filter(function (x) { return x.id === S.topic; })[0] || null : null; }
  /* the search as watch words (assets/osap-boolq.js syntax): words side by side are all needed (AND), "phrases" stay, -word is
     NOT, a data set is any one of its words. A plain comma list in the watch means any one, so several words get AND. */
  function watchWords() {
    var parts = [], m, rx = /(-?)"([^"]+)"|(-?)(\S+)/g, t = topicOf();
    while ((m = rx.exec(S.q))) {
      var not = !!(m[1] || m[3]), w = String(m[2] || m[4] || "").replace(/["()]/g, " ").trim();
      if (!w || w === "-") continue;
      parts.push((not ? "NOT " : "") + (/\s|,/.test(w) || /^(AND|OR|NOT)$/i.test(w) ? '"' + w + '"' : w));
    }
    if (t && t.words && t.words.length) parts.unshift("(" + t.words.slice(0, 12).map(function (w) { return '"' + String(w).replace(/"/g, "") + '"'; }).join(" OR ") + ")");
    if (parts.length === 1 && !/^NOT /.test(parts[0])) return parts[0];
    return parts.join(" AND ").replace(/ AND NOT /g, " NOT ");
  }
  function watchName() { var t = topicOf(); return [t ? t.name : "", S.q.trim()].filter(Boolean).join(" ").slice(0, 40); }
  function canWatch() { return S.cc && S.cc !== "ww" && window.OSAP_WATCH && window.OSAP_WATCH.openWords && window.OSAP_WATCH.country === S.cc; }
  function row(x, all) {
    var r = x.r, url = safeUrl(r[5]), w = when(r[1]), fl = r[7] || "";
    /* the countries it is filed under: all of them when searching every country, else only the others it names */
    var where = (all ? x.ccs : x.ccs.filter(function (c) { return c !== S.cc; })).slice(0, 3).map(cName);
    return '<article class="nqrow"><a class="nqh" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(txt(r[2])) + "</a>" +
      (r[3] ? '<span class="nqorig" lang="">' + esc(txt(r[3])) + "</span>" : "") +
      /* every country: its countries are tags (the first thing to read when the list mixes countries), not in the outlet line */
      '<span class="nqsub">' + esc(r[4]) + (where.length && !all ? " · " + esc(where.join(", ")) : "") + " · " + esc(w.txt) + "</span>" +
      '<span class="nqtags">' + (all ? where.map(function (c) { return '<span class="tdtag nqcctag">' + esc(c) + "</span>"; }).join("") : "") +
      '<span class="tdtag unv">' + (fl.indexOf("s") >= 0 ? "News search result" : "Unverified report") + "</span>" +
      (fl.indexOf("g") >= 0 ? '<span class="tdtag claim">State media</span>' : "") + (fl.indexOf("m") >= 0 ? '<span class="tdtag mt">Machine translated</span>' : "") + "</span></article>";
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
  function draw() {
    if (!S.el) return;
    var box = S.el.querySelector(".nqres"); if (!box) return;
    var R = results(), h = "", total = S.man ? counted(S.days.length) : 0, done = S.man ? counted(S.loaded) : 0;
    if (R === null) {
      box.innerHTML = S.err ? '<p class="nqnote">' + esc(S.err) + "</p>" : "";
      return;
    }
    var status = S.busy && !S.man ? "Opening the news index…" :
      (S.man ? "Searched " + done + " of " + total + " days" + (S.busy ? " (reading the next day…)" : "") + " · " + S.rows.length.toLocaleString() + " headlines" : "");
    /* little or nothing filed under this country: the same search in every other country, shown below it */
    var wide = W() === "here" && R.length < THIN ? results("else") : null;
    var none = !R.length && !(wide && wide.length), allDone = S.man && done >= total && !S.busy;
    h += '<div class="nqstat"><span><b>' + R.length.toLocaleString() + "</b> " + (R.length === 1 ? "headline" : "headlines") +
      (W() === "here" ? " filed under " + esc(S.name) : " from every country") + "</span><span class=\"nqobs\">" + esc(status) + "</span></div>";
    if (S.err) h += '<p class="nqnote">' + esc(S.err) + "</p>";
    if (S.man && S.man.relevance && S.man.relevance.left_out) h += '<p class="nqnote">Only security, politics, crime, disaster, health and economic news is searched: ' +
      S.man.relevance.left_out.toLocaleString() + " sport, celebrity and lifestyle headlines of the last " + total + " days are left out (they stay in Local news).</p>";
    var left = S.shown;
    R.slice(0, left).forEach(function (x) { h += row(x, W() === "all"); });
    left -= Math.min(left, R.length);
    if (wide && wide.length) {
      var dd = done + (done === 1 ? " day" : " days");
      h += '<section class="nqwide" aria-label="From other countries"><p class="nqwh"><b>' + (R.length ? "Only " + R.length + " filed under " + esc(S.name) + "." :
        "Nothing filed under " + esc(S.name) + " in the last " + dd + " searched.") + "</b> Here is what OSAP holds from other countries: " +
        wide.length.toLocaleString() + " " + (wide.length === 1 ? "headline" : "headlines") + ".</p>" + ccList(wide) + "</section>";
      wide.slice(0, left).forEach(function (x) { h += row(x, true); });
    }
    var shownAll = R.length + (wide ? wide.length : 0);
    if (none && S.man && !(S.busy && !S.loaded)) {
      h += '<div class="nqnone" role="status"><p><b>' + (allDone ? "No reporting on this in the last " + total + " days" : "Nothing on this in the last " + done + (done === 1 ? " day" : " days") + " searched") +
        "</b> of the headlines OSAP holds, in " + (S.cc === "ww" ? "any country" : esc(S.name) + " or any other country") + "." +
        (allDone ? "" : " Older days may have it.") + "</p>" +
        (canWatch() ? '<p><button type="button" class="tdmap" data-nq="watch">Watch for this in ' + esc(S.name) + '</button></p><p class="nqnote">Tells you when new reports in ' + esc(S.name) + " match. You check the words before saving.</p>" : "") + "</div>";
    }
    var more = [];
    if (shownAll > S.shown) more.push('<button type="button" class="tdlink" data-nq="more">Show ' + Math.min(PAGE, shownAll - S.shown) + " more</button>");
    if (S.man && done < total && !S.busy) more.push('<button type="button" class="tdlink" data-nq="older">Search older days (' + (total - done) + " more)</button>");
    /* nothing here or anywhere: every country was already searched, so no toggle */
    if (S.cc !== "ww" && !(none && W() === "here")) more.push(W() === "here" ? '<button type="button" class="tdlink" data-nq="all">Search every country</button>' : '<button type="button" class="tdlink" data-nq="here">Only ' + esc(S.name) + "</button>");
    if (!none && R.length < THIN && canWatch()) more.push('<button type="button" class="tdlink" data-nq="watch">Watch for this in ' + esc(S.name) + "</button>");
    more.push('<a class="tdlink nqweb" href="' + esc(webUrl()) + '" target="_blank" rel="noopener noreferrer">' + (R.length < 5 ? "Find more on the web ↗" : "More on the web ↗") + "</a>");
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
      '<input id="nq-q" type="search" autocomplete="off" enterkeyhint="search" maxlength="200" placeholder="Search the news" title="Any words; &quot;a phrase&quot; stays together; -word leaves it out" value="' + esc(S.q) + '">' +
      '<button type="submit" class="tdmap">Search</button></form><div class="nqchips"></div><div class="nqres" aria-live="polite"></div><p class="nqlive tdvh" role="status"></p>';
    drawChips();
    if (!S.man) { var c = el.querySelector(".nqchips"); c.innerHTML = '<button type="button" class="nqload" data-nq="load">Show data sets (earthquakes, storms, floods…)</button>'; }
    el.addEventListener("submit", function (e) { e.preventDefault(); clearTimeout(deb); S.q = el.querySelector("#nq-q").value; S.shown = PAGE; ensure(); draw(); });
    el.addEventListener("input", function (e) {
      if (e.target.id !== "nq-q") return;
      clearTimeout(deb); deb = setTimeout(function () { S.q = e.target.value; S.shown = PAGE; if (S.q.trim()) ensure(); draw(); }, 250);
    });
    el.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-nqt],[data-nq],[data-nqpin],[data-nqgo]"); if (!b) return;
      var t = b.getAttribute("data-nqt"), a = b.getAttribute("data-nq");
      if (t != null) { S.topic = S.topic === t ? "" : t; S.shown = PAGE; drawChips(); ensure(); draw(); return; }
      if (a === "load") { ensure(); return; }
      if (a === "more") { S.shown += PAGE; draw(); return; }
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
    ".nqcctag{font-weight:600}.nqwide,.nqnone{column-span:all}.nqform{display:flex;gap:6px;flex-wrap:wrap}" +
    "#nq-q{flex:1 1 260px;min-width:0;font:inherit;font-size:16px;min-height:44px;padding:6px 12px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink)}" +
    ".nqchips{display:flex;gap:6px;flex-wrap:nowrap;overflow-x:auto;padding:8px 0 2px;scrollbar-width:thin;align-items:center}.nqlbl{font-size:12px;color:var(--muted);white-space:nowrap}" +
    ".nqchips button{font:inherit;font-size:12.5px;white-space:nowrap;cursor:pointer;border:1px solid var(--line);background:var(--surface);color:var(--ink);border-radius:16px;min-height:32px;padding:3px 11px}" +
    ".nqchips button[aria-pressed=true]{background:var(--ink);color:var(--surface);border-color:var(--ink)}.nqchips .nqload{border-style:dashed;color:var(--muted)}" +
    ".nqstat{display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between;font-size:13px;margin:8px 0 2px}.nqobs,.nqnote,.nqsub,.nqorig{font-size:12px;color:var(--muted)}" +
    ".nqres{columns:2 420px;column-gap:18px}.nqstat,.nqres .tdlinks,.nqnote{column-span:all}" +
    ".nqrow{break-inside:avoid;display:flex;flex-direction:column;gap:2px;padding:7px 0;border-top:1px solid var(--line-soft,var(--line))}" +
    ".nqh{font-weight:600;font-size:14.5px;color:var(--ink);text-decoration:none;overflow-wrap:anywhere}.nqh:hover{text-decoration:underline}.nqorig{overflow-wrap:anywhere}" +
    ".nqtags{display:flex;flex-wrap:wrap;gap:4px}.nqweb{text-decoration:none;display:inline-flex;align-items:center}";
  var st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
  /* open a data set's headlines from elsewhere on Today (assets/osap-asiasec.js): where "all" searches every country */
  function pick(topic, where) {
    if (!S.el) return;
    S.topic = String(topic || ""); if (where === "all" || where === "here") S.where = where; S.shown = PAGE;
    drawChips(); ensure(); draw();
  }
  window.OSAP_NEWSQ = { mount: mount, pick: pick };
})();
