/* AXIOM OSAP · Follow the trail, on every report (owner 2026-12-23: "A user needs to be able to easily follow the trail on any
   report in OSAP" and "All source documents should always be easy to find in OSAP"). One section, the same everywhere, answers
   three questions about one report:
     1. The report itself: who published it, when, and the original one tap away.
     2. Who else carried it: Go deeper (assets/osap-threads.js) and the claim ledger (assets/osap-ledger.js) when OSAP follows its
        story. When there is no trail the section says so and why: no story holds it, the source's own record, no country, the plan
        (claim ledgers are Full), or a file that could not be read. "Could not be read" is never shown as "no trail".
     3. The document behind it: what the analyst already read, and Follow it to the source (assets/osap-source-docs.js).
   A report opened in OSAP carries the section in place (index.html select()); a report listed with only a link to its outlet
   carries the button (btn), which opens the same section as a sheet. Reports > Source documents lists every document in one place.
   Doctrine: a trail is who reported what and when, never a verdict; a story is matched by the report's own link, not by likeness;
   nothing here changes a record. No locked feature is read or named. Every value is text.
   A report is { u: link, t: headline, s: outlet, d: date (ISO), c: country code, own: 1 for a source's own record, k: a readings key,
   l: links of the same story at other outlets, when the caller holds them }.
   OSAP files a story under one country, often the one it is about ("World leaders condemn Trump's strike on Cuba" under Cuba), so a
   report its page's country does not hold is looked for, by the same link, in the countries its headline names (owner 2027-01-01).
   Every report has a trail (owner 2027-01-01 "Fix that for all reports"): for one Go deeper does not hold, tools/trails_lib.mjs has worked out
   which story it is in, here or under another country, which smaller story, or that no other outlet's report was matched to it
   (data/live/trails/<cc>.js, and data/live/trails-past/<cc>.js for older reports), fetched only when a trail is opened. Failing all of
   that, the card's own other outlets, and always what OSAP holds of the report itself. Nothing here is ever called the first report.
   API: window.OSAP_FOLLOW { btn(rep, cls), fill(el, rep), open(rep), close(), isOpen(), library(), keyOf(rep), _t } */
(function () {
  "use strict";
  var LEDGER = /^ldg-[0-9a-f]{12}$/;
  function plain(s) { return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim(); }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  /* where a report's readings are kept until a story or a ledger holds it */
  function keyOf(rep) { return rep.k || "rp:" + (safeUrl(rep.u) || plain(rep.t)).slice(0, 400); }
  /** the ledger one of whose reports is this link */
  function ledgerOf(list, u) {
    if (!u) return null;
    for (var i = 0; i < (list || []).length; i++) if ((list[i].rows || []).some(function (r) { return r[4] === u; })) return list[i];
    return null;
  }
  /** the countries a headline names, at most three, without `not`. list: [{ id, name }]. Only says where to look: a story still has to hold the report's link */
  var ALSO = [["US", "us"], ["U.S.", "us"], ["USA", "us"], ["UK", "gb"], ["Britain", "gb"], ["UAE", "ae"]];
  /* people, a shoe brand and a US state that carry a country's name ("Jim Jordan"): tools/geo_cc.mjs has the same list */
  var NOT_COUNTRY = [
  "\\b(?:Jim|Michael|Air|Rep\\.?|Congressman|Barbara|Vernon|Eddie|DeAndre|Montell|Neil|Chairman) Jordan\\b",
  "\\bJordan (?:Bardella|Peterson|Spieth|Henderson|Pickford|Love|Poole|Davis|James|Binnington|Peele|Ayew|Clarkson|Chiles|Mailata|Brand)\\b",
  "\\bChad (?:Smith|Bianco|Wolf|Daybell|Lowe|Michael Murray|Kroeger)\\b",
  "\\bSouth Georgia\\b",
  "\\b(?:Atlanta|Savannah|Augusta|Macon), Georgia\\b",
  "\\bGeorgia (?:[Ww]ildfires?|[Mm]idterms?|Senate|House|Democrats?|Republicans?|GOP|[Gg]overnor|[Cc]ounty|Bulldogs|Tech|[Rr]unoff|[Ss]enators?|[Cc]ongress(?:man|woman))\\b"], NOT_RX = new RegExp(NOT_COUNTRY.join("|"), "g");
  function named(t, list, not) {
    var s = " " + plain(t).replace(NOT_RX, " ") + " ", out = [];
    (list || []).map(function (c) { return [c.name, c.id]; }).concat(ALSO).filter(function (c) { return c[0]; }).sort(function (a, b) { return b[0].length - a[0].length; }).forEach(function (c) {
      for (var i = s.indexOf(c[0]); i > 0; i = s.indexOf(c[0], i + 1)) if (!/[\p{L}\p{N}]/u.test(s.charAt(i - 1)) && !/[\p{L}\p{N}]/u.test(s.charAt(i + c[0].length))) {
        s = s.slice(0, i) + new Array(c[0].length + 1).join("_") + s.slice(i + c[0].length);   /* "South Sudan" is not also Sudan */
        if (c[1] !== not && c[1] !== "ww" && out.indexOf(c[1]) < 0) out.push(c[1]);
      }
    });
    return out.slice(0, 3);
  }
  function host(u) { var m = /^https?:\/\/(?:www\.)?([^/:?#]+)/i.exec(String(u || "")); return m ? m[1].toLowerCase() : ""; }
  /** the other outlets' reports among a card's links, one an outlet, earliest first. rowOf(link) -> [outlet, time] or null */
  function others(u, links, rowOf) {
    var me = rowOf(u), seen = {}, out = []; seen[host(u)] = 1; if (me && me[0]) seen[me[0].toLowerCase()] = 1;
    (links || []).forEach(function (l) {
      var h = host(l), w = h && rowOf(l), n = (w && plain(w[0])) || h; if (!h || seen[w && w[0] ? n.toLowerCase() : h]) return;
      seen[h] = seen[n.toLowerCase()] = 1; out.push({ u: l, s: n, d: (w && w[1]) || "" });
    });
    return out.sort(function (a, b) { return a.d && b.d ? (a.d < b.d ? -1 : a.d > b.d ? 1 : 0) : a.d ? -1 : b.d ? 1 : 0; });
  }
  /** the mark of a link in the trails files: the same sum as keyOf in tools/trails_lib.mjs (tests/trails.test.mjs compares them) */
  function mark(u) {
    var a = 0xdeadbeef, b = 0x41c6ce57, m = Math.imul, i, c;
    for (i = 0; i < u.length; i++) { c = u.charCodeAt(i); a = m(a ^ c, 2654435761); b = m(b ^ c, 1597334677); }
    a = m(a ^ (a >>> 16), 2246822507) ^ m(b ^ (b >>> 13), 3266489909);
    b = m(b ^ (b >>> 16), 2246822507) ^ m(a ^ (a >>> 13), 3266489909);
    return ("0000000" + (4294967296 * (511 & b) + (a >>> 0)).toString(36)).slice(-8);
  }
  /** where a trails file puts a report: { cc, id, b: [outlets, headline, link, reports] } a followed story; { g } a smaller one; { one, cite }
   *  no other outlet matched; null not in the file. us: the report's link first, then its card's */
  function place(f, us) {
    var i, k, v, own = us[0] ? mark(us[0]) : "";
    for (i = 0; i < us.length; i++) {
      v = (f.at || {})[k = mark(us[i])];
      if (typeof v === "string" && f.big && f.big[v]) return { cc: v.split(":")[0], id: v.split(":")[1], b: f.big[v] };
      if (typeof v === "number" && f.g && f.g[v]) return { g: f.g[v] };
    }
    for (i = 0; own && i < (f.one || "").length; i += 8) if (f.one.substr(i, 8) === own) return { one: 1, n: +f.n || 0, past: f.hours > 72, cite: (f.cite || {})[own] };
    return null;
  }
  /** what can be said about who else carried the report. x: { cc, u, own, thread, ledger, place, others, read (a trails file was read) } */
  function state(x) {
    var p = x.place || {};
    if (x.thread || x.ledger || p.b) return "story";
    if (p.g) return "small";
    if (x.others && x.others.length) return "card";
    if (!x.u) return "nolink";
    if (x.own) return "own";
    if (p.one) return "one";
    if (!x.read) return "unread";
    return !x.cc || x.cc === "ww" ? "nocc" : "out";
  }
  var SAY = {
    nolink: "The source published no web link, so OSAP cannot match this report to anyone else's.",
    own: "The trail starts and ends here: this is the source's own record, not a news story passed from one outlet to another.",
    nocc: "OSAP compares reports country by country, and this one is not filed under one country here. Open it on its country's page to see who else carried it.",
    unread: "OSAP could not read its comparison of reports just now, so it cannot say who else carried this one. That does not mean nobody did.",
    out: "OSAP has not compared this report with the other headlines it holds: it can be newer than the last comparison, or not a news headline. Others may have it."
  };
  /** one outlet only: what it was compared with. p: place()'s answer, name: the country's */
  function alone(p, name) {
    return "No other outlet's report was matched to this one. OSAP compared it with " + (p.past || !p.n ? "the headlines it holds about " + name + " from the days around it" : "the " + p.n.toLocaleString("en-US") + " headlines it holds about " + name + " from the last 72 hours") +
      ", by their words and by machine. Another outlet may still have it in other words.";
  }
  /** the report's own trail, one step a line: who published it, when, and what its headline gives as its source. Only what OSAP holds */
  function steps(r, st, p, time) {
    var out = [(plain(r.s) || "The source") + (time ? ", " + time : "") + (st === "one" ? ": the only report of this OSAP holds" : st === "own" ? ": its own record" : ": the report OSAP holds")];
    if (st === "one") out.push(p.cite ? "Its headline gives " + plain(p.cite) + " as its source" : p.cite === "" ? "Its headline credits sources it does not name" : "Its headline gives no other outlet as its source: open it to see what it cites");
    return out;
  }
  var T = { keyOf: keyOf, ledgerOf: ledgerOf, state: state, SAY: SAY, named: named, NOT_COUNTRY: NOT_COUNTRY, others: others, mark: mark, place: place, alone: alone, steps: steps };
  if (typeof module === "object" && module.exports) module.exports = T;
  if (typeof window === "undefined") return;

  var W = window, D = document, box = null, back = null, live = [], high = false;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function pageCc() { return (W.TSAP && W.TSAP.country) || ""; }
  function fullLocked() { var P = W.OSAP_TIER; return !!(P && P.on && P.on() && P.allows && !P.allows("full")); }
  function cName(cc) { try { return W.TSAP.areaApi.countryName(cc); } catch (e) { return String(cc || "").toUpperCase(); } }
  function when(d) { var t = String(d || ""), Z = W.OSAP_TIME; if (!/^\d{4}-\d\d-\d\d/.test(t)) return t; return t.length > 10 && Z && Z.asofT ? Z.asofT(t.slice(0, 16).replace("T", " ") + "Z") : t.slice(0, 10); }
  function rows(L, i) { return (L || []).map(function (r) { return [0, 0, 0, 0, 0, plain(r[i])]; }); }

  var CSS = ".flwb{display:inline-flex;align-items:center;min-height:28px;margin:2px 6px 2px 0;padding:1px 9px;font:inherit;font-size:12px;font-weight:600;border:1px solid var(--line,#ccc);border-radius:6px;background:var(--surface,#fff);color:var(--ink,#111);cursor:pointer}" +
    "@media (pointer:coarse){.flwb{min-height:36px}}@media print{.flwb,.flw{display:none!important}}" +
    ".flw{margin:10px 0;padding:10px 12px;border:1px solid var(--line,#ccc);border-radius:8px;font-size:13.5px;line-height:1.45;overflow-wrap:anywhere}.flw h4{margin:0 0 2px;font-size:14px}.flw h5{margin:10px 0 2px;font-size:13px}.flw p{margin:3px 0}.flw ol,.flw ul{margin:4px 0;padding-left:22px}.flw li{margin:4px 0}.flw summary{cursor:pointer;min-height:32px;display:flex;align-items:center}.flw .flwm{font-size:12px;color:var(--muted,#555)}" +
    ".flw button,.flw a.flwa{display:inline-flex;align-items:center;min-height:36px;margin:6px 6px 0 0;padding:4px 12px;font:inherit;font-size:13px;font-weight:600;border:1px solid var(--line,#ccc);border-radius:6px;background:var(--surface,#fff);color:var(--ink,#111);cursor:pointer;text-decoration:none}" +
    "@media (pointer:coarse){.flw button,.flw a.flwa{min-height:44px}}.flw .flwp,.flw a.flwp{border-color:var(--accent,#1D5A86);background:var(--accent-soft,#D6E3EE)}.flwmid{margin-left:6px;padding:0 6px;border:1px solid var(--line,#ccc);border-radius:8px;font-size:11px}" +
    "#flwv{position:fixed;inset:0;z-index:100010;display:flex;justify-content:center;align-items:flex-start;background:rgba(0,0,0,.45)}#flwv .flwbox{display:flex;flex-direction:column;width:min(100%,640px);max-height:var(--app-h,100%);margin:min(8vh,60px) 0 0;background:var(--surface,#fff);color:var(--ink,#111);border-radius:8px;box-shadow:0 0 30px rgba(0,0,0,.35)}" +
    "#flwv .flwtop{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid var(--line,#ccc)}#flwv h2{flex:1 1 auto;margin:0;font-size:17px}#flwv .flwx{min-width:40px;min-height:40px;font-size:22px;line-height:1;background:none;border:1px solid var(--line,#ccc);border-radius:6px;color:var(--ink,#111);cursor:pointer}" +
    "#flwv .flwbody{overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:4px 14px 20px}#flwv .flw{border:0;padding:0}@media (max-width:640px){#flwv .flwbox{height:100%;margin:0;border-radius:0}}";
  function css() { if (!D.getElementById("flw-css")) { var s = D.createElement("style"); s.id = "flw-css"; s.textContent = CSS; D.head.appendChild(s); } }

  /** the button for a report that is only listed: opens the section as a sheet */
  function btn(rep, cls) {
    css();
    var o = { u: safeUrl(rep.u).slice(0, 2000), t: plain(rep.t).slice(0, 300), s: plain(rep.s).slice(0, 120), d: plain(rep.d).slice(0, 25), c: /^[a-z]{2,3}$/.test(rep.c || "") ? rep.c : pageCc() }; if (rep.own) o.own = 1; if (rep.l) o.l = rep.l.map(safeUrl).filter(Boolean).slice(0, 12);
    return '<button type="button" class="' + esc(cls || "flwb") + '" data-pdf-hide data-follow="' + esc(JSON.stringify(o)) + '" title="The original, who else carried it, and the document behind it">Follow the trail</button>';
  }

  /* ---------- one filled section ---------- */
  function find(x) {
    var Q = W.OSAP_THREADSQ, L = W.OSAP_LEDGERQ, r = x.rep, u = safeUrl(r.u), us = [u].concat(r.l || []).filter(Boolean);
    x.thread = Q && x.cc ? (/^th:/.test(r.k || "") && Q.find(x.cc, r.k.slice(3))) || (us.length && Q.ofLinks(x.cc, us)) || null : null;
    x.ledger = L && x.cc ? (LEDGER.test(r.k || "") && L.find(x.cc, r.k)) || (x.thread && L.forThread(x.cc, x.thread.id)) || ledgerOf(L.list(x.cc), u) : null;
    x.tcc = x.cc;
    if (Q && !x.thread && !x.ledger && us.length) (x.more || []).forEach(function (cc) { var t = Q.ofLinks(cc, us); if (t && (!x.thread || t.n > x.thread.n)) { x.thread = t; x.tcc = cc; } });
    /* a followed story the trails files name: its thread, for the whole trail */
    var p = x.place; if (Q && p && p.b && !x.thread && !x.ledger) { x.tcc = p.cc; x.thread = Q.find(p.cc, p.id) || (safeUrl(p.b[2]) && Q.ofLinks(p.cc, [p.b[2]])) || null; }
    x.others = x.thread || x.ledger || (p && (p.b || p.g)) || !u ? [] : others(u, r.l, rowOf);
    x.key = x.ledger ? x.ledger.id : x.thread ? "th:" + x.thread.id : keyOf(r);
    if (W.OSAP_SOURCE) { var own = "rp:" + (u || plain(r.t)).slice(0, 400); W.OSAP_SOURCE.adopt(own, x.key); if (x.thread) W.OSAP_SOURCE.adopt("th:" + x.thread.id, x.key); }
  }
  /* the outlet and time of a report this page holds */
  function rowOf(u) {
    var R = (W.TSAP && W.TSAP.records) || [];
    for (var i = 0; i < R.length; i++) if (R[i].url === u) return [plain(R[i].src && R[i].src.name), String(R[i].ts || "")];
    return null;
  }
  /* a smaller story, whole: who carried it, earliest first. g: one story of a trails file, in Go deeper's row format */
  function small(g, u, hide) {
    var Q = W.OSAP_LINEAGE, rp = Q ? Q.one(g, "thread", u) : "", li = g.rows.map(function (r, i) {
      return "<li>" + (safeUrl(r[5]) ? '<a href="' + esc(r[5]) + '" target="_blank" rel="noopener noreferrer">' + esc(plain(r[0])) + "</a>" : esc(plain(r[0]))) + ' <span class="flwm">' + esc(when(r[4])) + (i ? "" : " · earliest report OSAP holds") + (r[5] === u ? " · this report" : "") + "</span><br>" + esc(plain(r[6])) + "</li>"; });
    return '<p data-flwsmall>' + (hide ? "Several outlets" : g.n + " outlets") + " carried this story, earliest first as OSAP holds them:</p>" + (rp ? "<p>" + rp + "</p>" : "") + "<ol>" + li.slice(0, 6).join("") + "</ol>" +
      (li.length > 6 ? "<details><summary>" + (hide ? "Show the rest" : "Show " + (li.length - 6) + " more") + '</summary><ol start="7">' + li.slice(6).join("") + "</ol></details>" : "") +
      '<p class="flwm">' + (g.r > g.rows.length ? "The earliest and the newest are listed. " : "") + "Matched by the words in their headlines, by machine. Read each one: a match can be wrong, and another outlet may also have it.</p>";
  }
  function draw(x) {
    if (!x.el.isConnected) return;
    var r = x.rep, u = safeUrl(r.u), t = x.thread, l = x.ledger, lock = fullLocked(), h = "";
    var st = x.busy ? "" : state({ cc: x.cc, u: u, own: r.own, thread: t, ledger: l, place: x.place, others: x.others, read: x.read }), pl = x.place || {}, hide = !!(W.OSAP_SRCS && W.OSAP_SRCS.list());
    var full = '<span class="flwmid">Full</span>';
    if (x.sheet) h += "<h5>1. The report</h5><p><b>" + esc(plain(r.t)) + '</b></p><p class="flwm">' + esc([plain(r.s), when(r.d)].filter(Boolean).join(" · ")) + "</p>" +
      (u ? '<a class="flwa flwp" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">Open the original <span aria-hidden="true">&nbsp;↗</span></a>' : "<p>This source published no web link.</p>");
    else h += "<h4>Follow the trail</h4>";
    h += "<h5>" + (x.sheet ? "2. " : "") + "Who else carried it</h5>";
    if (x.busy) h += '<p role="status">Looking for its story…</p>';
    else if (st === "story") {
      var b = t || l || { n: pl.b[0], t: pl.b[1] }, n = +b.n || 0, Q = W.OSAP_LINEAGE;
      /* what this report's own headline shows: another outlet given as its source, or another report's wording */
      var rp = Q ? (t && Q.one(t, "thread", u)) || (l && Q.one(l, "ledger", u)) || "" : "";
      h += "<p>Part of a story " + (n > 1 ? (hide ? "several outlets carried" : n + " outlets carried") : "OSAP follows") + ": <b>" + esc(plain(b.t)) + "</b></p>" + (!l && x.tcc !== x.cc ? '<p class="flwm" data-flwcc="' + esc(x.tcc) + '">OSAP files this story under ' + esc(cName(x.tcc)) + ".</p>" : "") + (rp ? "<p>" + rp + "</p>" : "") +
        (t ? '<button type="button" class="flwp" data-pkgdeepgo="' + esc(t.id) + '">See the whole trail</button>' : "") +
        (l && !t ? '<button type="button" class="flwp" data-flwledger="' + esc(l.id) + '">See its claim ledger, up to 30 days</button>' : "");
    } else if (st === "small") h += small(pl.g, u, hide);
    else if (st === "card") h += '<p data-flwcard>Other outlets on this story, earliest first as OSAP holds them:</p><ul>' + x.others.map(function (o) {
      return '<li><a href="' + esc(o.u) + '" target="_blank" rel="noopener noreferrer">' + esc(o.s) + "</a>" + (o.d ? ' <span class="flwm">' + esc(when(o.d)) + "</span>" : "") + "</li>"; }).join("") +
      '</ul><p class="flwm">Put together by shared words, place and time, by machine. Read each one: a match can be wrong, and another outlet may also have it.</p>';
    else {
      h += '<ol data-flwsteps>' + steps(r, st, pl, when(r.d)).map(function (w) { return "<li>" + esc(w) + "</li>"; }).join("") + '</ol><p class="flwm" data-flwno="' + st + '">' + esc(st === "one" ? alone(pl, cName(x.cc === "ww" ? "" : x.cc) || "this country") : SAY[st]) + "</p>" +
        (st === "unread" ? '<button type="button" data-flwagain>Try again</button>' : "");
      /* claim ledgers reach past the days compared here */
      if (lock && (st === "one" || st === "out") && Date.now() - Date.parse(String(r.d || "").slice(0, 10) + "T00:00Z") > 4 * 864e5) h += '<p class="flwm">Claim ledgers, which follow a disputed story for up to 30 days, are part of the Full plan.</p><button type="button" data-flwplan>See plans</button>';
    }
    var S = W.OSAP_SOURCE, rd = S ? S.readings(x.key) : [];
    h += "<h5>" + (x.sheet ? "3. " : "") + "The document behind it</h5>" + (rd.length ? S.list(x.key) : "<p>" + (x.srcfail ? "Your saved documents could not be loaded just now." : "You have not read a source document for this report yet.") + "</p>") +
      '<button type="button" class="flwp" data-flwsrc>Follow it to the source' + (fullLocked() ? full : "") + '</button><button type="button" data-flwlib>All source documents</button>';
    x.el.innerHTML = h; x.el.hidden = false;
  }
  /* the trails files, one a country, kept for the session (ten-minute cache key, like the story files) */
  var TF = {}, TW = {};
  function trailFile(dir, cc, done) {
    var k = dir + "/" + cc; if (TF[k]) { done(TF[k] === 2 ? null : TF[k]); return; }
    (TW[k] = TW[k] || []).push(done); if (TW[k].length > 1) return;
    var s = D.createElement("script"); s.async = true; s.src = "data/live/" + dir + "/" + encodeURIComponent(cc) + ".js?t=" + Math.floor(Date.now() / 6e5);
    s.onload = s.onerror = function (e) {
      s.remove(); var f = e.type === "load" ? W.OSAP_TRAILS : null, l = TW[k]; W.OSAP_TRAILS = undefined; TW[k] = null;
      f = f && f.cc === cc && f.at ? f : null; if (f) TF[k] = f;   /* one that could not be read is asked for again next time */
      l.forEach(function (fn) { fn(f); });
    };
    D.head.appendChild(s);
  }
  function load(x) {
    var Q = W.OSAP_THREADSQ, L = W.OSAP_LEDGERQ, left = 1, r = x.rep, u = safeUrl(r.u), us = [u].concat(r.l || []);
    function got() { return x.thread || x.ledger; }
    function end() { find(x); x.busy = false; draw(x); }
    function first() {
      if (--left) return; find(x);
      if (got() || r.own || !us.some(Boolean)) { end(); return; }
      /* Go deeper's file for this country does not hold it: where the trails files put it, the likelier one first */
      var near = named(r.t, W.OSAP_COUNTRIES, x.cc), ccs = x.cc && x.cc !== "ww" ? [x.cc] : ["ww"].concat(near), files = [], t = Date.parse(String(r.d || "").slice(0, 10) + "T00:00Z");
      ccs.forEach(function (cc) { var two = [["trails", cc], ["trails-past", cc]]; if (cc === "ww") two.pop(); files = files.concat(Date.now() - t > 3 * 864e5 ? two.reverse() : two); });
      (function next() {
        var f = files.shift();
        if (!f || (x.place && !x.place.one)) { then(near); return; }
        trailFile(f[0], f[1], function (v) { if (v) { x.read = true; var p = place(v, us); if (p && (!x.place || !p.one)) x.place = p; } next(); });
      })();
    }
    function then(near) {
      if (Q && x.place && x.place.b) { Q.load(x.place.cc, end); return; }
      /* no trails file answers: the countries the headline names */
      if (!Q || x.place || !near.length) { end(); return; }
      x.more = near; var n = near.length; near.forEach(function (cc) { Q.load(cc, function () { if (!--n) end(); }); });
    }
    x.busy = true; x.more = null; x.place = null; x.read = false;
    if (x.cc && x.cc !== "ww") { if (Q) { left++; Q.load(x.cc, first); } if (L) { left++; L.load(x.cc, first); } }
    if (L && L.source) { left++; L.source(function (ok) { x.srcfail = !ok; first(); }); }
    x.key = keyOf(r); draw(x); first();
  }
  function fill(el, rep, sheet) {
    css(); live = live.filter(function (y) { return y.el.isConnected && y.el !== el; });
    var cc = /^[a-z]{2,3}$/.test(rep.c || "") ? rep.c : pageCc(), x = { el: el, rep: rep, cc: cc, sheet: !!sheet };
    live.push(x); el.classList.add("flw"); el.onclick = function (e) { click(e, x); };
    load(x);
  }
  /* a view this sheet opened from can sit above Go deeper and the ledger (a printed report covers the page): they come up over it */
  function lift(id) { var e = high && D.getElementById(id); if (e) e.style.zIndex = 100006; }
  function click(e, x) {
    var b = e.target.closest && e.target.closest("button"); if (!b) return;
    var has = function (a) { return b.hasAttribute(a); }, get = function (a) { return b.getAttribute(a); }, cc = x.cc;
    if (has("data-pkgdeepgo")) { var tid = get("data-pkgdeepgo"); close(); W.OSAP_THREADSQ.open(x.tcc || cc, tid); lift("thv"); }
    else if (has("data-flwledger")) { var lid = get("data-flwledger"); close(); W.OSAP_LEDGERQ.open(cc, lid); lift("ldv"); }
    else if (has("data-flwplan")) plans();
    else if (has("data-flwagain")) load(x);
    else if (has("data-flwlib")) library();
    else if (has("data-flwsrc")) {
      if (fullLocked()) return plans();
      source(x);
    }
  }
  function plans() { close(); if (W.OSAP_TIER && W.OSAP_TIER.open) W.OSAP_TIER.open(); }
  function source(x) {
    W.OSAP_LEDGERQ.source(function (ok) {
      if (!ok) { x.srcfail = true; draw(x); return; }
      var r = x.rep, t = x.thread || (x.place && x.place.g), l = x.ledger, m = { c: x.cc, u: safeUrl(r.u), t: plain(r.t), s: plain(r.s), d: String(r.d || "") }; if (r.own) m.own = 1;
      W.OSAP_SOURCE.open({ key: x.key, rep: m, title: plain(r.t), rows: l ? rows(l.rows, 5) : t ? rows(t.rows, 6) : rows([[r.t]], 0), seeds: (l || t || {}).w, d0: (l || t || {}).d0 || r.d, d: (l || t || {}).d || r.d });
    });
  }
  /* every source document in one place (assets/osap-source-docs.js library) */
  function library() {
    if (!W.OSAP_LEDGERQ || !W.OSAP_LEDGERQ.source) return;
    W.OSAP_LEDGERQ.source(function (ok) { if (ok) { close(); W.OSAP_SOURCE.library(); } else alert("Source documents could not be loaded. Check your connection and try again."); });
  }

  /* ---------- the sheet ---------- */
  function onKey(e) {
    if (!box || e.key !== "Escape" || (W.OSAP_SOURCE && W.OSAP_SOURCE.isOpen())) return;
    e.preventDefault(); e.stopImmediatePropagation(); close();
  }
  function open(rep) {
    if (W.OSAP_USE) W.OSAP_USE("use.trail");
    close(); css(); back = D.activeElement; high = false;
    for (var p = back; p && p !== D.body; p = p.parentElement) { var g = getComputedStyle(p); if (g.position === "fixed" && +g.zIndex > 6000) high = true; }
    box = D.createElement("div"); box.id = "flwv"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "Follow the trail");
    box.innerHTML = '<div class="flwbox"><div class="flwtop"><h2>Follow the trail</h2><button type="button" class="flwx" aria-label="Close">×</button></div><div class="flwbody"><div></div></div></div>';
    box.addEventListener("click", function (e) { if (e.target === box || (e.target.closest && e.target.closest(".flwx"))) close(); });
    D.body.appendChild(box); W.addEventListener("keydown", onKey, true);
    fill(box.querySelector(".flwbody > div"), rep, true); box.querySelector(".flwx").focus();
  }
  function close() { if (!box) return; box.remove(); box = null; W.removeEventListener("keydown", onKey, true); if (back && back.focus && D.contains(back)) try { back.focus({ preventScroll: true }); } catch (e) {} }
  /* capture: a list row under the button must not also open */
  D.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-follow]"); if (!b) return;
    e.preventDefault(); e.stopPropagation(); var rep; try { rep = JSON.parse(b.getAttribute("data-follow")); } catch (x) { return; }
    b.focus({ preventScroll: true }); open(rep);
  }, true);
  /* a reading saved or removed shows at once wherever the section is open */
  D.addEventListener("osap-source", function () { live.forEach(function (x) { if (!x.busy) draw(x); }); });
  W.OSAP_FOLLOW = { btn: btn, fill: fill, open: open, close: close, isOpen: function () { return !!box; }, library: library, keyOf: keyOf, _t: T };
})();
