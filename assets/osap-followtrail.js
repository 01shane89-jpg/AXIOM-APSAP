/* AXIOM OSAP · Follow the trail, on every report (owner 2026-12-23: "A user needs to be able to easily follow the trail on any
   report in OSAP" and "All source documents should always be easy to find in OSAP"). One section, the same everywhere, answers
   three questions about one report:
     1. The report itself: who published it, when, and the original one tap away.
     2. Who else carried it: Go deeper (assets/osap-threads.js) and the claim ledger (assets/osap-ledger.js) when OSAP follows its
        story. When there is no trail the section says so and why: no story holds it, the source's own record, no country, the plan,
        or a file that could not be read. "Could not be read" is never shown as "no trail".
     3. The document behind it: what the analyst already read, and Follow it to the source (assets/osap-source-docs.js).
   A report opened in OSAP carries the section in place (index.html select()); a report listed with only a link to its outlet
   carries the button (btn), which opens the same section as a sheet. Reports > Source documents lists every document in one place.
   Doctrine: a trail is who reported what and when, never a verdict; a story is matched by the report's own link, not by likeness;
   nothing here changes a record. No locked feature is read or named. Every value is text.
   A report is { u: link, t: headline, s: outlet, d: date (ISO), c: country code, own: 1 for a source's own record, k: a readings key,
   l: links of the same story at other outlets, when the caller holds them }.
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
  /** what can be said about who else carried the report. x: { cc, u, own, d, thread, ledger, locked, held (the country's story file was read), now } */
  function state(x) {
    if (x.thread || x.ledger) return "story";
    if (!x.u) return "nolink";
    if (x.own) return "own";
    if (!x.cc || x.cc === "ww") return "nocc";
    if (x.locked) return "plan";
    if (!x.held) return "unread";
    var t = Date.parse(String(x.d || "").slice(0, 10) + "T00:00Z");
    return isFinite(t) && x.now - t > 4 * 864e5 ? "old" : "none";
  }
  var SAY = {
    nolink: "No trail: this source published no web link, so OSAP cannot match the report to anyone else's.",
    own: "No chain of outlets: this is the source's own record, not a news story passed from one outlet to another.",
    nocc: "OSAP follows stories country by country, and this report is not filed under one country here. Open it on its country's page to see who else carried it.",
    unread: "OSAP could not read this country's story file just now, so it cannot say who else carried this report. That does not mean nobody did.",
    old: "No trail kept: Go deeper covers the last 72 hours, and no claim ledger followed this report.",
    none: "No trail yet: this report is not part of a story OSAP follows. OSAP follows the most-carried stories in each country, so another outlet may still have it.",
    plan: "Who else carried this report, who denied it and what changed is part of the Mid plan. The Free plan opens one full trail a day."
  };
  var T = { keyOf: keyOf, ledgerOf: ledgerOf, state: state, SAY: SAY };
  if (typeof module === "object" && module.exports) module.exports = T;
  if (typeof window === "undefined") return;

  var W = window, D = document, box = null, back = null, live = [], high = false;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function pageCc() { return (W.TSAP && W.TSAP.country) || ""; }
  function midLocked() { var P = W.OSAP_TIER; return !!(P && P.on && P.on() && P.allows && !P.allows("mid")); }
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
    x.key = x.ledger ? x.ledger.id : x.thread ? "th:" + x.thread.id : keyOf(r);
    if (W.OSAP_SOURCE) { var own = "rp:" + (u || plain(r.t)).slice(0, 400); W.OSAP_SOURCE.adopt(own, x.key); if (x.thread) W.OSAP_SOURCE.adopt("th:" + x.thread.id, x.key); }
  }
  function draw(x) {
    if (!x.el.isConnected) return;
    var r = x.rep, u = safeUrl(r.u), t = x.thread, l = x.ledger, lock = midLocked() && !t && !l, h = "";
    var st = x.busy ? "" : state({ cc: x.cc, u: u, own: r.own, d: r.d, thread: t, ledger: l, locked: lock, held: x.held, now: Date.now() });
    var mid = '<span class="flwmid">Mid</span>';
    if (x.sheet) h += "<h5>1. The report</h5><p><b>" + esc(plain(r.t)) + '</b></p><p class="flwm">' + esc([plain(r.s), when(r.d)].filter(Boolean).join(" · ")) + "</p>" +
      (u ? '<a class="flwa flwp" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">Open the original <span aria-hidden="true">&nbsp;↗</span></a>' : "<p>This source published no web link.</p>");
    else h += "<h4>Follow the trail</h4>";
    h += "<h5>" + (x.sheet ? "2. " : "") + "Who else carried it</h5>";
    if (x.busy) h += '<p role="status">Looking for its story…</p>';
    else if (st === "story") {
      var n = +((t || l).n) || 0, Q = W.OSAP_LINEAGE;
      /* what this report's own headline shows: another outlet given as its source, or another report's wording */
      var rp = Q ? (t && Q.one(t, "thread", u)) || (l && Q.one(l, "ledger", u)) || "" : "";
      h += "<p>Part of a story " + (n > 1 ? (typeof window !== "undefined" && window.OSAP_SRCS && window.OSAP_SRCS.list() ? "several outlets carried" : n + " outlets carried") : "OSAP follows") + ": <b>" + esc(plain((t || l).t)) + "</b></p>" + (rp ? "<p>" + rp + "</p>" : "") +
        (t ? '<button type="button" class="flwp" data-pkgdeepgo="' + esc(t.id) + '">Go deeper: the trail and connections</button>' : "") +
        (l ? '<button type="button"' + (t ? "" : ' class="flwp"') + ' data-flwledger="' + esc(l.id) + '">Claim ledger: up to 30 days</button>' : "") +
        (t && W.OSAP_TRAILMAP ? '<button type="button" data-flwmap="' + esc(t.id) + '">Play it on the map</button>' : "");
    } else h += '<p data-flwno="' + st + '">' + esc(SAY[st]) + "</p>" + (st === "plan" ? '<button type="button" data-flwplan>See plans</button>' : st === "unread" ? '<button type="button" data-flwagain>Try again</button>' : "");
    var S = W.OSAP_SOURCE, rd = S ? S.readings(x.key) : [];
    h += "<h5>" + (x.sheet ? "3. " : "") + "The document behind it</h5>" + (rd.length ? S.list(x.key) : "<p>" + (x.srcfail ? "Your saved documents could not be loaded just now." : "You have not read a source document for this report yet.") + "</p>") +
      '<button type="button" class="flwp" data-flwsrc>Follow it to the source' + (midLocked() ? mid : "") + '</button><button type="button" data-flwlib>All source documents</button>';
    x.el.innerHTML = h; x.el.hidden = false;
  }
  function load(x) {
    var Q = W.OSAP_THREADSQ, L = W.OSAP_LEDGERQ, left = 1, r = x.rep;
    function one() { if (--left) return; x.busy = false; x.held = !!(Q && Q.get(x.cc)); find(x); draw(x); }
    x.busy = true; x.held = false;
    if (x.cc && x.cc !== "ww") { if (Q) { left++; Q.load(x.cc, one); } if (L) { left++; L.load(x.cc, one); } if (Q && Q.loadDay && midLocked()) { left++; Q.loadDay(one); } }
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
    if (has("data-pkgdeepgo")) { var tid = get("data-pkgdeepgo"); close(); W.OSAP_THREADSQ.open(cc, tid); lift("thv"); }
    else if (has("data-flwledger")) { var lid = get("data-flwledger"); close(); W.OSAP_LEDGERQ.open(cc, lid); lift("ldv"); }
    else if (has("data-flwmap")) { var mid = get("data-flwmap"); close(); if (W.OSAP_TODAY && W.OSAP_TODAY.hide) W.OSAP_TODAY.hide(); W.OSAP_TRAILMAP.open(cc, mid); }
    else if (has("data-flwplan")) plans();
    else if (has("data-flwagain")) load(x);
    else if (has("data-flwlib")) library();
    else if (has("data-flwsrc")) {
      if (midLocked() && !x.thread && !x.ledger) return plans();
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
