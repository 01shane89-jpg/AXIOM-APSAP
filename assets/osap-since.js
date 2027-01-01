/* AXIOM OSAP · Since when? (a view of Story coverage), rules since-v1 (tools/since_lib.mjs, built by tools/since.mjs into data/live/since.js,
   window.OSAP_SINCE). "The first in 65 years", "the worst since 2006": the outlets that make the same claim stand together, with
   the year each one points back to as a bar, and the claims where outlets point to clearly different years come first. Each
   headline opens at its outlet, and "Look for one in between" opens the Archive on the years the claim says were empty, so the
   reader can test it by hand. Every line is the outlet's claim; OSAP never says which year is right.
   API: window.OSAP_SINCEQ { mount(el, cc, name) in Story coverage; load(cb), forStory(links) for the trail's Check it }. */
(function () {
  "use strict";
  var W = window, D = document, FILE = "data/live/since.js", el = null, CC = "", NAME = "", state = 0, shown = 4, opened = {};
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function when(d) { var T = W.OSAP_TIME, t = Date.parse(String(d || "").slice(0, 16) + "Z"); return isFinite(t) && T && T.dualT ? T.dualT(t, { date: true }) : String(d || "").slice(0, 16).replace("T", " ") + "Z"; }
  function plural(n, w) { return n + " " + w + (n === 1 ? "" : "s"); }
  var CSS = ".tdsince .snhead{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}.tdsince h2{margin:0}.tdsince .snsub,.tdsince .snfoot{font-size:12px;color:var(--muted)}" +
    ".tdsince h3{font-size:13px;margin:14px 0 2px}.tdsince ul{list-style:none;margin:0;padding:0}.tdsince li.snrow{border-top:1px solid var(--line-soft,var(--line));padding:9px 0}" +
    ".tdsince .snt{font-size:14px;line-height:1.4;font-weight:600;overflow-wrap:anywhere}.tdsince .sno{font-size:12px;color:var(--muted)}" +
    ".tdsince .snbars{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:4px 8px;align-items:center;margin:7px 0 4px;font-size:12.5px;font-variant-numeric:tabular-nums}" +
    ".tdsince .sny{font-weight:600;white-space:nowrap}.tdsince .sntrk{display:block;height:8px;position:relative;border-radius:4px;background:var(--line-soft,var(--line))}.tdsince .snbar{position:absolute;right:0;top:0;bottom:0;border-radius:4px;background:var(--accent,#0b6e5b)}" +
    ".tdsince .snbar.alt{background:#c2410c}.tdsince .snn{color:var(--muted);white-space:nowrap}.tdsince .snax{grid-column:2;display:flex;justify-content:space-between;font-size:11px;color:var(--muted)}" +
    ".tdsince .snw{font-size:12.5px;line-height:1.45;margin:4px 0}.tdsince details summary{cursor:pointer;font-size:12.5px;color:var(--accent,#0b6e5b);min-height:32px;display:flex;align-items:center}" +
    ".tdsince .snl h4{font-size:12px;margin:6px 0 2px;color:var(--muted);font-weight:600}.tdsince .snl li{font-size:12.5px;line-height:1.4;margin:0 0 7px;overflow-wrap:anywhere}.tdsince .snl a{color:inherit}.tdsince .snor{display:block;font-size:11.5px;color:var(--muted)}" +
    ".tdsince button.sngo,.tdsince button.snmore{font:inherit;font-size:12.5px;min-height:32px;padding:4px 12px;border-radius:6px;border:1px solid var(--line);background:var(--surface,transparent);color:inherit;cursor:pointer}.tdsince button.snmore{font-weight:600;margin-top:6px}";
  function locked() { var T = W.OSAP_TIER; return !!(T && T.on && T.on() && T.allows && !T.allows("full")); }
  /* the year a side points back to: exact when an outlet names it, "about" when it is worked out from "in 24 years" */
  function yr(s) { return s.lo === s.hi ? "since " + s.lo : s.hi - s.lo <= 4 ? "since about " + Math.round((s.lo + s.hi) / 2) : "since " + s.lo + " to " + s.hi; }
  function bars(c, now) {
    var min = Math.min.apply(null, c.s.map(function (s) { return s.lo; })), span = Math.max(1, now - min);
    return '<div class="snbars">' + c.s.map(function (s, i) {
      var w = Math.max(2, Math.round(((now - (s.lo + s.hi) / 2) / span) * 100));
      return '<span class="sny">' + esc(yr(s)) + '</span><span class="sntrk" aria-hidden="true"><span class="snbar' + (i ? " alt" : "") + '" style="width:' + w + '%"></span></span><span class="snn">' + esc((window.OSAP_SRCS && window.OSAP_SRCS.list()) ? window.OSAP_SRCS.names(s.r.map(function (r) { return r[0]; }), s.n > s.r.length) : plural(s.n, "outlet")) + "</span>";
    }).join("") + '<span class="snax" aria-hidden="true"><span>' + esc(min) + "</span><span>" + esc(now) + "</span></span></div>";
  }
  function reports(c) {
    return '<div class="snl">' + c.s.map(function (s) {
      return (c.s.length > 1 ? "<h4>" + esc(yr(s)) + "</h4>" : "") + "<ul>" + s.r.map(function (r) {
        var u = safeUrl(r[3]), t = esc(r[2]);
        return "<li>" + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + t + "</a>" : t) + ' <span class="sno">' + esc(r[0]) + " · " + esc(when(r[1])) + (r[5] ? " · machine translated" : "") + "</span>" +
          (r[5] ? '<span class="snor" lang="">' + esc(r[5]) + "</span>" : "") + (W.OSAP_FOLLOW ? " " + W.OSAP_FOLLOW.btn({ u: u, t: r[2], s: r[0], d: r[1] }) : "") + "</li>";
      }).join("") + "</ul>" + (s.n > s.r.length && !(window.OSAP_SRCS && window.OSAP_SRCS.list()) ? '<p class="snfoot">The first ' + s.r.length + " of " + esc(plural(s.n, "outlet")) + ".</p>" : "");
    }).join("") + "</div>";
  }
  /* the years a claim says were empty, as far as the Archive (April 2013 on) reaches: { q, from, to, part } or null */
  function gap(c) {
    var lo = Math.min.apply(null, c.s.map(function (s) { return s.hi; })) + 1, d = new Date(Date.parse(String(c.d0).slice(0, 10) + "T00:00:00Z") - 7 * 864e5);
    var q = (c.q || []).filter(function (w) { return /^[a-z]{3,}$/.test(w) && w !== "usa"; }).slice(0, 3).map(function (w) { return w + "*"; }).join(" ");
    var from = Math.max(lo, 2013), to = isNaN(d) ? "" : d.toISOString().slice(0, 10);
    if (!q || !to || from + "-04-01" > to) return null;
    return { q: q, from: from === 2013 ? "" : from + "-01-01", to: to, part: lo < 2013 };
  }
  function row(c, i, now) {
    var a = c.s[0], h = '<li class="snrow" data-snid="' + esc(c.id) + '"><div class="snt">' + esc(a.r[0][2]) + '</div><div class="sno">' + esc(a.r[0][0]) + (a.r[0][5] ? " · machine translated" : "") + " · " + esc(when(a.r[0][1])) + "</div>" + bars(c, now);
    if (c.differ) {
      var o = c.s.map(function (s) { return s.only && s.only.length ? "“" + s.only.join("”, “") + "” (" + yr(s) + ")" : ""; }).filter(Boolean);
      h += '<p class="snw">The outlets point to different years. They may be counting different things, one may be repeating an older line, or one may be wrong.' + (o.length ? " Words only one side uses: " + esc(o.join("; ")) + "." : "") + "</p>";
    }
    var g = W.OSAP_ARCHIVE ? gap(c) : null;
    h += '<details data-snopen="' + esc(c.id) + '"' + (opened[c.id] ? " open" : "") + "><summary>Read the headlines</summary>" + reports(c) + "</details>";
    if (g) h += '<button type="button" class="sngo" data-sngap="' + i + '" title="Opens the Archive (Full plan) on the years this claim says were empty">Look for one in between</button>' + (c.differ && g.part ? ' <span class="sno">from April 2013, where the Archive starts</span>' : "");
    return h + "</li>";
  }
  function order(S) {
    var L = S.claims || [], mine = function (c) { return (c.cc || []).indexOf(CC) >= 0; };
    return { differ: L.filter(function (c) { return c.differ; }), mine: L.filter(function (c) { return !c.differ && mine(c); }), rest: L.filter(function (c) { return !c.differ && !mine(c); }) };
  }
  function empty(o) { return W.OSAP_EMPTY ? W.OSAP_EMPTY.why(o) : ""; }
  function render() {
    if (!el) return;
    var S = W.OSAP_SINCE, h = '<div class="snhead"><h2>Since when?</h2><span class="snsub">“First in 65 years”, “worst since 2006”: who says it, and the year they point back to</span></div>';
    if (!S || !Array.isArray(S.claims)) {
      if (state < 2) h += '<p class="snfoot">Loading…</p>';
      else if (locked()) h += '<p class="snfoot">Since when? is part of the Full plan.</p>' + (W.OSAP_TIER && W.OSAP_TIER.open ? '<button type="button" class="snmore" data-snplans>See plans</button>' : "");
      else h += empty({ file: FILE, topic: "Since when?", src: [{ name: "The list of claims", ok: false }] });
      el.innerHTML = h; el.hidden = false; return;
    }
    var O = order(S), all = S.claims, now = +String(S.asof).slice(0, 4), src = [{ name: "OSAP's news index", asof: S.asof, ok: !S.unread }];
    var list = function (l) { return "<ul>" + l.map(function (c) { return row(c, all.indexOf(c), now); }).join("") + "</ul>"; };
    h += '<h3>Outlets differ on the year (' + O.differ.length + ")</h3>";
    h += O.differ.length ? list(O.differ) : empty({ what: "claim where outlets point to clearly different years in the last " + S.days + " days", topic: "Since when?", file: FILE, src: src });
    if (O.mine.length) h += "<h3>In the news filed under " + esc(NAME) + ", same year (" + O.mine.length + ")</h3>" + list(O.mine.slice(0, 4));
    var rest = O.mine.slice(4).concat(O.rest);
    if (rest.length) h += "<h3>More claims, same year (" + rest.length + ")</h3>" + list(rest.slice(0, shown)) +
      (rest.length > shown ? '<button type="button" class="snmore" data-snmore>Show ' + Math.min(10, rest.length - shown) + " more of " + rest.length + "</button>" : "");
    h += '<p class="snfoot">Claims are the outlets\' own, read from headlines by fixed word rules, no AI, in the last ' + esc(S.days) + " days, when two or more outlets make them. Outlets agreeing on a year is not a check of it: they may all have it from one source. “In 24 years” is counted back from the report, give or take the rounding in the words. “Look for one in between” searches the Archive, which starts in April 2013, so it cannot test the years before that. OSAP does not say which year is right, and can miss a claim or join two events that share words. Rules " +
      esc(S.rules) + ", built " + esc(when(S.asof)) + ".</p>";
    el.innerHTML = h; el.hidden = false;
  }
  var waits = [];
  function done() { state = 2; render(); waits.splice(0).forEach(function (f) { f(); }); }
  function load(cb) {
    if (cb) { if (state === 2) return cb(); waits.push(cb); }
    if (state) return; state = 1;
    if (W.OSAP_SINCE && W.OSAP_SINCE.claims) { done(); return; }
    var s = D.createElement("script"); s.src = FILE + "?t=" + Math.floor(Date.now() / 6e5); s.async = true;
    s.onload = s.onerror = function () { s.remove(); done(); }; D.head.appendChild(s);
  }
  function click(e) {
    var t = e.target.closest && e.target.closest("[data-sngap],[data-snmore],[data-snplans]"); if (!t) return;
    if (t.hasAttribute("data-snmore")) { shown += 10; render(); }
    else if (t.hasAttribute("data-snplans")) W.OSAP_TIER.open();
    else { var g = gap(W.OSAP_SINCE.claims[+t.getAttribute("data-sngap")]); if (g) W.OSAP_ARCHIVE.show(g.q, { from: g.from, to: g.to }); }
  }
  function css() { if (!D.getElementById("since-css")) { var st = D.createElement("style"); st.id = "since-css"; st.textContent = CSS; D.head.appendChild(st); } }
  function mount(box, cc, nm) {
    if (!box) return;
    el = box; CC = cc || ""; NAME = nm || CC; shown = 4; el.classList.add("tdsince");
    css();
    if (!el.__since) {
      el.__since = 1; el.addEventListener("click", click);
      el.addEventListener("toggle", function (e) { var k = e.target.getAttribute && e.target.getAttribute("data-snopen"); if (k) opened[k] = e.target.open; }, true);
    }
    render(); load();
  }
  /* the trail's Check it (assets/osap-threads.js): the claims this story's own headlines make, with the years outlets give */
  function forStory(links) {
    var S = W.OSAP_SINCE, L = (S && S.claims || []).filter(function (c) { return c.s.some(function (s) { return s.r.some(function (r) { return r[3] && links.indexOf(r[3]) >= 0; }); }); });
    if (!L.length) return "";
    css();
    return '<section class="thck tdsince"><h3>Since when?</h3>' + L.slice(0, 3).map(function (c) {
      return '<p class="snt">' + esc(c.s[0].r[0][2]) + "</p>" + bars(c, +String(S.asof).slice(0, 4)) + reports(c); }).join("") +
      '<p class="snfoot">The outlets\' own claims, read from headlines. OSAP does not say which year is right.</p></section>';
  }
  W.OSAP_SINCEQ = { mount: mount, load: function (cb) { if (!locked()) load(cb); }, forStory: forStory, _t: { gap: gap, yr: yr, order: order } };
})();
