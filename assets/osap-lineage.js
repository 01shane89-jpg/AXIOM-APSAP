/* AXIOM OSAP · Who reported it, who repeated it (analyst feedback, 29 Dec 2026: show which reports are sources and which
   repeat them). Draws what tools/lineage_lib.mjs (rules lineage-v1) found in a story's headlines, the same way
   in Go deeper (assets/osap-threads.js), the claim ledger (assets/osap-ledger.js) and Follow the trail (assets/osap-followtrail.js):
   which reports give another outlet as their source, which run another report's wording, and where those repeats lead.
   Never says a report is original: a headline with no sign of repeating can still rest on an agency or one official, and the text
   says so. A machine word match, not AI and not an analyst, and never a rating. Every value is text; only http(s) links are kept.
   A story is a thread or a ledger: { rows, lin: { rules, o, k: [give a source, share wording], a: [[row, "n"|"c"|"u", outlet, its row,
   its link, flags]] } }; a story built before lineage-v1 has no lin and shows nothing.
   API: window.OSAP_LINEAGE { mark(story, kind, row), section(story, kind, wrap), line(story, kind), one(story, kind, link) }, kind "thread"|"ledger" */
(function () {
  "use strict";
  /* where a row keeps its outlet, link and headline */
  var AT = { thread: [0, 5, 6], ledger: [0, 4, 5] }, HEAD = "Who reported it, who repeated it", MAX = 8;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function plain(s) { return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim(); }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function link(u, text) { u = safeUrl(u); return u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + text + "</a>" : text; }
  function named() { var S = typeof window !== "undefined" && window.OSAP_SRCS; return !!(S && S.list()); }
  function pl(n, one, many) { return n + " " + (n === 1 ? one : many); }
  function lin(t) { var L = t && t.lin; return L && Array.isArray(L.a) && Array.isArray(t.rows) ? L : null; }
  function has(a, f) { return String(a[5] || "").indexOf(f) >= 0; }
  /* one report's link to the other outlet: its row in the story, else the link kept for it */
  function other(t, kind, a) { var r = t.rows[a[3]]; return r ? r[AT[kind][1]] : a[4]; }
  function find(t, i) { var L = lin(t); if (!L) return null; for (var j = 0; j < L.a.length; j++) if (L.a[j][0] === i) return L.a[j]; return null; }

  /** what one report's headline shows, in one line, or "" */
  function say(t, kind, a) {
    var who = "<b>" + esc(plain(a[2])) + "</b>", u = other(t, kind, a);
    if (a[1] === "n") return "Gives " + who + " as its source" + (safeUrl(u) ? " (" + link(u, "a report by that outlet in this story") + ")" : "");
    if (a[1] === "c") return "Same wording as " + link(u, who) + (has(a, "g") ? ", a news agency" : has(a, "q") ? " (OSAP cannot tell which came first)" : ", which OSAP holds from earlier") + (has(a, "t") ? ", compared in machine translation" : "");
    return a[1] === "u" ? "Credits sources or reports it does not name" : "";
  }
  function mark(t, kind, i) { var a = find(t, i); return a ? say(t, kind, a) : ""; }

  /* the outlets repeated, most repeated first: [{ who, n: [rows giving it as source], c: [rows with its wording], u }] */
  function groups(t, kind) {
    var by = {}, out = [], A = AT[kind];
    lin(t).a.forEach(function (a) {
      if (a[1] !== "n" && a[1] !== "c") return;
      var k = plain(a[2]).toLowerCase(), g = by[k];
      if (!g) { g = by[k] = { who: plain(a[2]), n: [], c: [], u: "", seen: {} }; out.push(g); }
      if (!g.u) g.u = safeUrl(other(t, kind, a));
      var r = t.rows[a[0]], o = r && plain(r[A[0]]).toLowerCase(); if (!r || g.seen[o]) return;
      g.seen[o] = 1; g[a[1]].push(r);
    });
    return out.sort(function (x, y) { return y.n.length + y.c.length - x.n.length - x.c.length || (x.who < y.who ? -1 : 1); });
  }
  /* outlets none of whose reports carry a mark */
  function unmarked(t, kind) {
    var A = AT[kind], bad = {}, seen = {};
    lin(t).a.forEach(function (a) { var r = t.rows[a[0]]; if (r) bad[plain(r[A[0]]).toLowerCase()] = 1; });
    return t.rows.filter(function (r) { var o = plain(r[A[0]]).toLowerCase(); if (bad[o] || seen[o]) return false; seen[o] = 1; return true; });
  }
  function list(rows, kind) {
    var A = AT[kind], one = function (r) { return link(r[A[1]], esc(plain(r[A[0]]))); };
    if (rows.length <= MAX) return rows.map(one).join(", ");
    return rows.slice(0, MAX).map(one).join(", ") + ' <details class="linmore"><summary>' + (named() ? "Show the others" : "and " + (rows.length - MAX) + " more") + "</summary>" + rows.slice(MAX).map(one).join(", ") + "</details>";
  }
  /** the story in one plain sentence, or "" for a story built before these rules */
  function line(t) {
    var L = lin(t); if (!L) return "";
    var o = +L.o || 0, n = +(L.k || [])[0] || 0, c = +(L.k || [])[1] || 0;
    if (!n && !c) return "No outlet's first headline gives another outlet as its source or runs another report's wording.";
    if (named()) return [n ? "Some outlets give another outlet as their source" : "", c ? (n ? "some" : "Some outlets") + " run the same wording as another report" : ""].filter(Boolean).join(" and ") + ".";
    return "Of " + pl(o, "outlet", "outlets") + ", " + [n ? n + (n === 1 ? " gives another outlet as its source" : " give another outlet as their source") : "", c ? c + (c === 1 ? " runs" : " run") + " the same wording as another report" : ""].filter(Boolean).join(" and ") + ".";
  }
  var NOTE = "Read from headlines by fixed rules, not AI and not an analyst. No sign of repeating is not the same as original: the article can still rest on a news agency, a press release or one official. Same wording can also mean that both outlets ran one agency's text. Open a report to see what it cites. Not a rating of any outlet.";
  /** the whole section. wrap(title, count or null, note, html) draws it in the caller's own style */
  function section(t, kind, wrap) {
    if (!lin(t)) return "";
    var G = groups(t, kind), U = unmarked(t, kind), h = "<p><b>" + esc(line(t)) + "</b></p>";
    if (G.length) h += "<p>Where they lead:</p><ul class=\"lin\">" + G.map(function (g) {
      return "<li><b>" + esc(g.who) + "</b>" + (g.u ? " (" + link(g.u, g.n.length ? "a report by that outlet" : "its report") + ")" : ": OSAP holds no report of its own in this story") +
        (g.n.length ? '<span class="linr">Given as the source by ' + list(g.n, kind) + "</span>" : "") + (g.c.length ? '<span class="linr">Same wording in ' + list(g.c, kind) + "</span>" : "") + "</li>"; }).join("") + "</ul>";
    if (U.length) h += "<p>Outlets whose headline shows no sign of repeating: " + list(U, kind) + "</p>";
    return css() + wrap(HEAD, null, NOTE, h);
  }
  /** for one report, by its link: what its headline shows, or that it shows nothing; "" when the story does not list the report */
  function one(t, kind, u) {
    if (!lin(t) || !u) return "";
    for (var i = 0; i < t.rows.length; i++) if (t.rows[i][AT[kind][1]] === u) {
      var m = mark(t, kind, i), again = 0;
      lin(t).a.forEach(function (a) { if (a[1] !== "u" && a[3] === i) again++; });
      return (m ? m + "." : "No sign in this headline that it repeats another outlet. The article can still rest on an agency or one official: open it to see what it cites.") +
        (again ? " " + (named() ? "Other reports" : pl(again, "other report", "other reports")) + " in this story " + (again === 1 && !named() ? "points" : "point") + " to this outlet's report or share" + (again === 1 && !named() ? "s" : "") + " its wording." : "");
    }
    return "";
  }
  function css() {
    if (typeof document !== "undefined" && !document.getElementById("lin-css")) { var s = document.createElement("style"); s.id = "lin-css";
      s.textContent = "ul.lin{margin:4px 0 6px;padding:0 0 0 18px}ul.lin>li{margin:5px 0;overflow-wrap:anywhere}.linr{display:block}.linmore{display:inline}.linmore>summary{display:inline-block;cursor:pointer;min-height:28px;color:var(--accent,#1f5f99)}.linmore[open]>summary{display:none}"; document.head.appendChild(s); }
    return "";
  }
  var Q = { mark: mark, section: section, line: line, one: one, _t: { groups: groups, unmarked: unmarked, NOTE: NOTE, HEAD: HEAD } };
  if (typeof module === "object" && module.exports) module.exports = Q;
  if (typeof window !== "undefined") window.OSAP_LINEAGE = Q;
})();
