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
   Failing that, the other outlets on the caller's own card are listed: a card that names three outlets never says "No trail".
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
  function named(t, list, not) {
    var s = " " + plain(t) + " ", out = [];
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
  /** what can be said about who else carried the report. x: { cc, u, own, d, thread, ledger, others, locked, held (the country's story file was read), now } */
  function state(x) {
    if (x.thread || x.ledger) return "story";
    if (x.others && x.others.length) return "card";
    if (!x.u) return "nolink";
    if (x.own) return "own";
    if (!x.cc || x.cc === "ww") return "nocc";
    if (!x.held) return "unread";
    var t = Date.parse(String(x.d || "").slice(0, 10) + "T00:00Z");
    return isFinite(t) && x.now - t > 4 * 864e5 ? (x.locked ? "plan" : "old") : "none";
  }
  var SAY = {
    nolink: "No trail: this source published no web link, so OSAP cannot match the report to anyone else's.",
    own: "No chain of outlets: this is the source's own record, not a news story passed from one outlet to another.",
    nocc: "OSAP follows stories country by country, and this report is not filed under one country here. Open it on its country's page to see who else carried it.",
    unread: "OSAP could not read this country's story file just now, so it cannot say who else carried this report. That does not mean nobody did.",
    old: "No trail kept: OSAP groups reports from the last 72 hours, and no claim ledger followed this report.",
    none: "No trail yet: this report is not part of a story OSAP follows. OSAP follows the most-carried stories in each country, so another outlet may still have it.",
    plan: "No trail kept: OSAP groups reports from the last 72 hours. Claim ledgers, which follow a story for up to 30 days, are part of the Full plan."
  };
  var T = { keyOf: keyOf, ledgerOf: ledgerOf, state: state, SAY: SAY, named: named, others: others };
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
    ".flw{margin:10px 0;padding:10px 12px;border:1px solid var(--line,#ccc);border-radius:8px;font-size:13.5px;line-height:1.45;overflow-wrap:anywhere}.flw h4{margin:0 0 2px;font-size:14px}.flw h5{margin:10px 0 2px;font-size:13px}.flw p{margin:3px 0}.flw .flwm{font-size:12px;color:var(--muted,#555)}" +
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
    x.others = x.thread || x.ledger || !u ? [] : others(u, r.l, rowOf);
    x.key = x.ledger ? x.ledger.id : x.thread ? "th:" + x.thread.id : keyOf(r);
    if (W.OSAP_SOURCE) { var own = "rp:" + (u || plain(r.t)).slice(0, 400); W.OSAP_SOURCE.adopt(own, x.key); if (x.thread) W.OSAP_SOURCE.adopt("th:" + x.thread.id, x.key); }
  }
  /* the outlet and time of a report this page holds */
  function rowOf(u) {
    var R = (W.TSAP && W.TSAP.records) || [];
    for (var i = 0; i < R.length; i++) if (R[i].url === u) return [plain(R[i].src && R[i].src.name), String(R[i].ts || "")];
    return null;
  }
  function draw(x) {
    if (!x.el.isConnected) return;
    var r = x.rep, u = safeUrl(r.u), t = x.thread, l = x.ledger, lock = fullLocked(), h = "";
    var st = x.busy ? "" : state({ cc: x.cc, u: u, own: r.own, d: r.d, thread: t, ledger: l, others: x.others, locked: lock, held: x.held, now: Date.now() });
    var full = '<span class="flwmid">Full</span>';
    if (x.sheet) h += "<h5>1. The report</h5><p><b>" + esc(plain(r.t)) + '</b></p><p class="flwm">' + esc([plain(r.s), when(r.d)].filter(Boolean).join(" · ")) + "</p>" +
      (u ? '<a class="flwa flwp" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">Open the original <span aria-hidden="true">&nbsp;↗</span></a>' : "<p>This source published no web link.</p>");
    else h += "<h4>Follow the trail</h4>";
    h += "<h5>" + (x.sheet ? "2. " : "") + "Who else carried it</h5>";
    if (x.busy) h += '<p role="status">Looking for its story…</p>';
    else if (st === "story") {
      var n = +((t || l).n) || 0, Q = W.OSAP_LINEAGE;
      /* what this report's own headline shows: another outlet given as its source, or another report's wording */
      var rp = Q ? (t && Q.one(t, "thread", u)) || (l && Q.one(l, "ledger", u)) || "" : "";
      h += "<p>Part of a story " + (n > 1 ? (typeof window !== "undefined" && window.OSAP_SRCS && window.OSAP_SRCS.list() ? "several outlets carried" : n + " outlets carried") : "OSAP follows") + ": <b>" + esc(plain((t || l).t)) + "</b></p>" + (t && x.tcc !== x.cc ? '<p class="flwm" data-flwcc="' + esc(x.tcc) + '">OSAP files this story under ' + esc(cName(x.tcc)) + ".</p>" : "") + (rp ? "<p>" + rp + "</p>" : "") +
        (t ? '<button type="button" class="flwp" data-pkgdeepgo="' + esc(t.id) + '">See the whole trail</button>' : "") +
        (l && !t ? '<button type="button" class="flwp" data-flwledger="' + esc(l.id) + '">See its claim ledger, up to 30 days</button>' : "");
    } else if (st === "card") h += '<p data-flwcard>Other outlets on this story, earliest first as OSAP holds them:</p><ul>' + x.others.map(function (o) {
      return '<li><a href="' + esc(o.u) + '" target="_blank" rel="noopener noreferrer">' + esc(o.s) + "</a>" + (o.d ? ' <span class="flwm">' + esc(when(o.d)) + "</span>" : "") + "</li>"; }).join("") +
      '</ul><p class="flwm">Put together by shared words, place and time, by machine. Read each one: a match can be wrong, and another outlet may also have it.</p>';
    else h += '<p data-flwno="' + st + '">' + esc(SAY[st]) + "</p>" + (st === "plan" ? '<button type="button" data-flwplan>See plans</button>' : st === "unread" ? '<button type="button" data-flwagain>Try again</button>' : "");
    var S = W.OSAP_SOURCE, rd = S ? S.readings(x.key) : [];
    h += "<h5>" + (x.sheet ? "3. " : "") + "The document behind it</h5>" + (rd.length ? S.list(x.key) : "<p>" + (x.srcfail ? "Your saved documents could not be loaded just now." : "You have not read a source document for this report yet.") + "</p>") +
      '<button type="button" class="flwp" data-flwsrc>Follow it to the source' + (fullLocked() ? full : "") + '</button><button type="button" data-flwlib>All source documents</button>';
    x.el.innerHTML = h; x.el.hidden = false;
  }
  function load(x) {
    var Q = W.OSAP_THREADSQ, L = W.OSAP_LEDGERQ, left = 1, r = x.rep;
    function one() {
      if (--left) return; x.held = !!(Q && Q.get(x.cc)); find(x);
      /* not under the page's country: the countries the headline names, fetched only now */
      if (Q && !x.more && !x.thread && !x.ledger && !r.own && (safeUrl(r.u) || (r.l || []).length)) {
        x.more = named(r.t, W.OSAP_COUNTRIES, x.cc); left = x.more.length;
        if (left) { x.more.forEach(function (cc) { Q.load(cc, one); }); return; }
      }
      x.busy = false; draw(x);
    }
    x.busy = true; x.held = false; x.more = null;
    if (x.cc && x.cc !== "ww") { if (Q) { left++; Q.load(x.cc, one); } if (L) { left++; L.load(x.cc, one); } }
    if (L && L.source) { left++; L.source(function (ok) { x.srcfail = !ok; one(); }); }
    x.key = keyOf(r); draw(x); one();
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
      var r = x.rep, t = x.thread, l = x.ledger, m = { c: x.cc, u: safeUrl(r.u), t: plain(r.t), s: plain(r.s), d: String(r.d || "") }; if (r.own) m.own = 1;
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
