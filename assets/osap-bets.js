/* AXIOM OSAP · Betting-market watch (owner 2026-12-31: "we can compare major bets or bet clusters to what is happening in
   geopolitics"). Data sets > Betting markets. Reads data/live/bets/flags.js (window.OSAP_BETS, written by tools/refresh_bets.mjs,
   rules bets-v1 in tools/bets_lib.mjs) and shows:
     1. The markets with marked bets, newest first, and how often each kind of mark came true on past markets.
     2. One market: the price, the marked bets and the reports OSAP held, on one time line; the reports before the first bet and after
        it; the accounts; the ordinary explanations; and what OSAP cannot see.
   Doctrine: a marked bet is a reason to look, never a finding that information leaked or that anyone broke a rule. An account is an
   address: no profile name is held or shown, and OSAP never says who is behind one. OSAP places no bets and gives no betting advice.
   Every value from the file is escaped.
   API: window.OSAP_BETSQ { fill(el, cc, countryName), _t: pure helpers for tests/bets.test.mjs } */
(function () {
  "use strict";
  var KIND = { "new": "Large bet from a new account", cluster: "Burst of new accounts", major: "Very large bet" }, HOUR = 3600, DAY = 86400;
  /* ---------- pure helpers ---------- */
  function band(f) { return f.k === "new" ? (f.usd >= 10000 ? "big" : "mid") : f.k; }
  /** marks -> one entry a market and outcome, newest first: { id, f: [marks], t0, t1 } */
  function group(flags) {
    var by = {}, out = [];
    flags.forEach(function (f) { var k = f.c + "|" + f.o; if (!by[k]) { by[k] = { id: k, f: [], t0: f.t0, t1: f.t1 }; out.push(by[k]); } by[k].f.push(f); by[k].t0 = Math.min(by[k].t0, f.t0); by[k].t1 = Math.max(by[k].t1, f.t1); });
    out.forEach(function (g) { g.f.sort(function (a, b) { return a.t0 - b.t0; }); });
    return out.sort(function (a, b) { return b.t1 - a.t1; });
  }
  /** what the reports held before the first bet mean for reading it: heavy | some | none | unknown */
  function lead(f) { return !f.news ? "unknown" : f.news.nb48 >= 10 ? "heavy" : f.news.nb48 ? "some" : "none"; }
  function beat(r) { return r.won - r.px > r.pm; }
  var T = { group: group, lead: lead, band: band, beat: beat };
  if (typeof module === "object" && module.exports) module.exports = T;
  if (typeof window === "undefined" || !window.document) return;

  /* ---------- page ---------- */
  var W = window, D = document, FILE = "data/live/bets/flags.js", st = null, waiting = null, MON = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function two(n) { return (n < 10 ? "0" : "") + n; }
  function when(t) { var d = new Date(t * 1000); return d.getUTCDate() + " " + MON[d.getUTCMonth()] + ", " + two(d.getUTCHours()) + two(d.getUTCMinutes()) + "Z"; }
  function many(n, w) { return n.toLocaleString("en-US") + " " + w + (n === 1 ? "" : "s"); }
  function usd(n) { return "$" + Math.round(n).toLocaleString("en-US"); }
  function pct(p) { return p == null ? "?" : p > 0 && p < 0.01 ? "under 1%" : Math.round(p * 100) + "%"; }
  function ext(u, t) { return /^https:\/\//i.test(String(u || "")) ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(t) + ' <span aria-hidden="true">↗</span></a>' : esc(t); }
  function addr(w) { return String(w).slice(0, 6) + "…" + String(w).slice(-4); }
  function late(h) { return h < 1 ? "under an hour" : h < 48 ? many(Math.round(h), "hour") : many(Math.round(h / 24), "day"); }
  function none(what, note) {
    var E = W.OSAP_EMPTY, a = st.O && st.O.asof;
    return (E ? E.why({ what: what, topic: "Betting markets", file: FILE, src: [{ name: "Polymarket's public trades", asof: a }], maxMin: 420 }) : '<p class="note">This part of the page has not finished loading. Reload the page.</p>') + (note ? '<p class="note">' + note + "</p>" : "");
  }
  function state(f) { return f.st === "won" ? "Came true" : f.st === "lost" ? "Did not come true" : "Open, now " + pct(f.now); }
  function said(f) {
    return f.k === "cluster" ? many(f.n, "new account") + " put " + usd(f.usd) + " on it between " + when(f.t0) + " and " + when(f.t1)
      : (f.k === "new" ? "One account, first used " + late(f.acc[0].age * 24) + " before, put " : "One older account put ") + usd(f.usd) + " on it, " + when(f.t0);
  }
  function list() {
    return group(st.O.flags).filter(function (g) { return (!st.only || g.f[0].cc.indexOf(st.cc) >= 0) && (!st.kind || g.f.some(function (f) { return f.k === st.kind; })); });
  }
  function row(g) {
    var f = g.f.filter(function (x) { return band(x) === "big"; })[0] || g.f[g.f.length - 1], n = g.f.length;
    return '<button type="button" class="tlrow" data-bt="' + esc(g.id) + '"><span class="tln">' + esc(f.q) + '</span><span class="tlm"><span class="tls"><b class="btk">' + esc(KIND[f.k]) + "</b> " + esc("Bet: " + f.o + " at about " + pct(f.px) + ". " + said(f) + "." + (n > 1 ? " " + many(n - 1, "other mark") + "." : "") + " " + state(f) + ".") + "</span></span></button>";
  }
  function listHtml() {
    var L = list(), show = L.slice(0, st.n);
    if (!L.length) return none("marked bet" + (st.only ? " on a market naming " + st.name : "") + (st.kind ? " of this kind" : "") + " in the last " + st.O.days + " days", "Most countries have few betting markets, so this does not mean nothing is happening.");
    return '<p class="obs" role="status">' + many(L.length, "market") + " with marked bets, newest first</p><div class=\"tllist\">" + show.map(row).join("") + "</div>" + (L.length > show.length ? '<button type="button" class="btb" data-btmore>Show ' + Math.min(20, L.length - show.length) + " more</button>" : "");
  }
  function recordHtml() {
    var R = st.O.record || {}, tl = st.O.tally || {}, N = { big: "New account, $10,000 or more", mid: "New account, $5,000 to $10,000", cluster: "Burst of new accounts", major: "Older account, $50,000 or more" };
    return '<table class="reg btt"><tr><th>Kind of mark</th><th>Odds said</th><th>Came true</th><th>Beat the odds?</th></tr>' + ["big", "mid", "cluster", "major"].map(function (k) {
      var r = R[k]; return r ? "<tr><td>" + esc(N[k]) + '<br><span class="obs">' + many(r.n, "past mark") + "</span></td><td>" + pct(r.px) + "</td><td>" + pct(r.won) + "</td><td>" + (beat(r) ? "<b>Yes</b>, but half were wrong" : "Not shown") + "</td></tr>" : ""; }).join("") + "</table>" +
      '<p class="note">Measured on 1,120 past markets about strikes, wars, ceasefires and leaders, using only what could be seen at the time. A few large events weigh heavily in it.</p>' +
      (Object.keys(tl).length ? '<p class="note">Marks on this page whose market has ended: ' + esc(Object.keys(tl).map(function (k) { return N[k] + ": " + tl[k].won + " of " + tl[k].n + " came true"; }).join("; ")) + ".</p>" : "");
  }
  function home() {
    var O = st.O;
    return '<p class="obs">Updated ' + esc(O.asof) + " · " + many(O.markets, "world-events market") + " and " + many(O.trades, "trade") + " of $100 or more read, last " + O.read + " days</p>" +
      '<p class="note"><b>A marked bet is a reason to look, not proof of a leak.</b> People also bet on the news, on a guess, or to offset another bet.</p>' +
      '<details class="btd"' + (st.rec ? " open" : "") + '><summary>How often marks like these came true</summary>' + recordHtml() + "</details>" +
      '<div class="bts" role="group" aria-label="Kind of mark">' + [["", "All"], ["new", KIND["new"]], ["cluster", KIND.cluster], ["major", KIND.major]].map(function (k) { return '<button type="button" class="btc' + (st.kind === k[0] ? " on" : "") + '" aria-pressed="' + (st.kind === k[0]) + '" data-btkind="' + k[0] + '">' + esc(k[1]) + "</button>"; }).join("") + "</div>" +
      (st.cc && st.cc !== "ww" ? '<label class="bto"><input type="checkbox" id="bt-only"' + (st.only ? " checked" : "") + "> Only markets that name " + esc(st.name) + "</label>" : "") +
      '<div id="bt-list">' + listHtml() + "</div>" +
      '<details class="btd"><summary>Where this comes from</summary><p class="note">Public trades from ' + ext("https://polymarket.com", "Polymarket") + ", read every 2 hours. Reports are the headlines OSAP already holds. OSAP is not connected with Polymarket, places no bets and gives no betting advice." + (O.unread ? " On the last run " + many(O.unread, "group") + " of markets could not be read." : "") + "</p></details>";
  }
  /* price line, marked bets and reports on one clock */
  function chart(g) {
    var f = g.f.slice().sort(function (a, b) { return (b.ser || []).length - (a.ser || []).length; })[0], S = f.ser || []; if (S.length < 3) return '<p class="note">The price history of this market could not be read.</p>';
    var X0 = S[0][0], X1 = S[S.length - 1][0], w = 380, h = 230, l = 40, r = 10, top = 12, bot = 58, hi = Math.min(1, Math.max.apply(null, S.map(function (p) { return p[1]; }).concat([].concat.apply([], g.f.map(function (m) { return m.acc.map(function (a) { return a.px; }); })))) * 1.15), step = hi > 0.6 ? 0.25 : hi > 0.25 ? 0.1 : hi > 0.1 ? 0.05 : 0.02;
    function x(t) { return l + (Math.max(X0, Math.min(X1, t)) - X0) / (X1 - X0 || 1) * (w - l - r); } function y(p) { return top + (1 - Math.min(p, hi) / hi) * (h - top - bot); }
    var s = '<svg viewBox="0 0 ' + w + " " + h + '" role="img" aria-label="Price of ' + esc(f.o) + " from " + pct(S[0][1]) + " to " + pct(S[S.length - 1][1]) + ', with the marked bets and the reports OSAP held">';
    for (var p = 0; p <= hi + 1e-9; p += step) s += '<line class="btg" x1="' + l + '" x2="' + (w - r) + '" y1="' + y(p).toFixed(1) + '" y2="' + y(p).toFixed(1) + '"/><text x="' + (l - 6) + '" y="' + (y(p) + 4).toFixed(1) + '" text-anchor="end">' + Math.round(p * 100) + "%</text>";
    for (var d = Math.ceil(X0 / DAY) * DAY, k = Math.ceil((X1 - X0) / DAY / 5); d <= X1; d += DAY * k) { var q = new Date(d * 1000); s += '<line class="btg" x1="' + x(d).toFixed(1) + '" x2="' + x(d).toFixed(1) + '" y1="' + top + '" y2="' + (h - 22) + '"/><text x="' + x(d).toFixed(1) + '" y="' + (h - 7) + '" text-anchor="middle">' + q.getUTCDate() + " " + MON[q.getUTCMonth()] + "</text>"; }
    s += '<path class="btl" d="' + S.map(function (p, i) { return (i ? "L" : "M") + x(p[0]).toFixed(1) + " " + y(p[1]).toFixed(1); }).join("") + '"/>';
    var seen = {}; g.f.forEach(function (m) { if (m.news) m.news.before.concat(m.news.after).forEach(function (n) { if (seen[n.u] || n.t < X0 || n.t > X1) return; seen[n.u] = 1; s += '<line class="btn" x1="' + x(n.t).toFixed(1) + '" x2="' + x(n.t).toFixed(1) + '" y1="' + (h - 50) + '" y2="' + (h - 34) + '"><title>' + esc(when(n.t) + ": " + n.h) + "</title></line>"; }); });
    var dot = {}; g.f.forEach(function (m) { m.acc.forEach(function (a) { if (dot[a.w]) return; dot[a.w] = 1; s += '<circle class="btp" cx="' + x(a.t).toFixed(1) + '" cy="' + y(a.px).toFixed(1) + '" r="' + Math.max(4, Math.min(13, Math.sqrt(a.usd) / 12)).toFixed(1) + '"><title>' + esc(when(a.t) + ": " + usd(a.usd) + " at " + pct(a.px)) + "</title></circle>"; }); });
    return '<div class="btw">' + s + '</svg></div><p class="obs btlg"><span><i class="k1"></i> Chance the market gave "' + esc(f.o) + '"</span><span><i class="k2"></i> Marked bets, larger dot = more money</span><span><i class="k3"></i> Reports listed below</span> Times in Zulu.</p>';
  }
  function reports(L, own) { return '<ol class="btr">' + L.map(function (n) { return '<li><span class="obs">' + esc(when(n.t) + " · " + n.s) + "</span><b>" + ext(n.u, n.h) + "</b></li>"; }).join("") + "</ol>"; }
  function one(g) {
    var f0 = g.f[0], N = g.f.filter(function (f) { return f.news; })[0], how = lead(f0), mv = f0.move || {}, sold = 0, acc = {}, A;
    g.f.forEach(function (f) { f.acc.forEach(function (a) { if (!acc[a.w] || acc[a.w].usd < a.usd) acc[a.w] = a; }); }); A = Object.keys(acc).map(function (k) { return acc[k]; }).sort(function (a, b) { return a.t - b.t; }); A.forEach(function (a) { if (a.sold >= 50) sold++; });
    var h = '<button type="button" class="btb" data-btback>← All markets</button><h3 class="btq">' + esc(f0.q) + '</h3><p class="obs">Bet: <b>' + esc(f0.o) + "</b> · " + esc(state(f0)) + (f0.end ? ", " + esc(when(f0.end)) : "") + " · " + ext("https://polymarket.com/event/" + encodeURIComponent(f0.slug || ""), "Open the market and its rules") + "</p>";
    h += "<h4>What was marked</h4><ul class=\"btm\">" + g.f.map(function (f) {
      var r = (st.O.record || {})[band(f)];
      return "<li><b>" + esc(KIND[f.k]) + ".</b> " + esc(said(f)) + ", at about " + pct(f.px) + ". It pays " + usd(f.pay) + " if it comes true." + (f.k === "cluster" ? " Before that, " + (f.pace ? "about " + f.pace : "no") + " new accounts every two days." : "") +
        (r ? '<span class="note">Past marks of this kind: the odds said ' + pct(r.px) + ", and " + pct(r.won) + " came true. " + (beat(r) ? "That is better than the odds, and about half were still wrong." : "That is no clear improvement on the odds, so on its own this says little.") + "</span>" : "") + "</li>"; }).join("") + "</ul>";
    h += "<h4>Bets and reports on one clock</h4>" + chart(g);
    if (mv.d1 != null && mv.at != null) h += '<p class="note">The market gave this ' + pct(mv.d1) + " a day before the first marked bet, and " + pct(mv.at) + " when it was placed" + (mv.a1 != null ? ", then " + pct(mv.a1) + " a day after the last one" : "") + "." + (mv.at - mv.d1 >= 0.05 ? " <b>The price was already rising before the bet.</b>" : "") + "</p>";
    h += "<h4>Was it already in the news?</h4>";
    if (!N) h += '<p class="note">' + (st.O.news ? "OSAP's rules could not tell which place or kind of event this market is about, so no reports are matched. Search the News for it." : "The headlines were not read on the last run.") + "</p>";
    else {
      h += "<p>" + (how === "heavy" ? "<b>Yes, heavily.</b> OSAP held " + many(N.news.nb48, "matching report") + " from the 48 hours before the first marked bet. Following the news explains this bet as well as a leak would."
        : how === "some" ? "<b>To some extent.</b> OSAP held " + many(N.news.nb48, "matching report") + " from the 48 hours before the first marked bet. Read them before you treat it as unusual."
        : "<b>Not that OSAP holds.</b> It has 0 matching reports from the 48 hours before the first marked bet. That makes it worth checking. It does not show the information was secret: OSAP does not read every outlet, or social media here.") + "</p>";
      h += "<h5>Before the first bet, closest first</h5>" + (N.news.before.length ? reports(N.news.before) + (N.news.nb > N.news.before.length ? '<p class="note">' + many(N.news.nb, "matching report") + " in the 3 days before.</p>" : "") : none("matching report in the 3 days before the first marked bet"));
      h += "<h5>After the first bet</h5>" + (N.news.after.length ? reports(N.news.after) + (N.news.na > N.news.after.length ? '<p class="note">' + many(N.news.na, "matching report") + " up to 3 days after the last bet.</p>" : "") : none("matching report yet"));
      h += '<p class="note">Matched by place and kind of event in the headline, by fixed rules. Some will be about something else.</p>';
    }
    h += "<h4>Other explanations to rule out</h4><ul class=\"btm\"><li>The person followed public news or social media.</li><li>A guess: most new accounts that bet on unlikely events lose.</li><li>It offsets a bet somewhere else that OSAP cannot see.</li><li>One person using several accounts, which makes a crowd look bigger than it is.</li></ul>";
    h += "<h4>The accounts</h4>" + (sold ? '<p class="note">' + many(sold, "account") + " sold at least half since. Somebody certain of the outcome would have less reason to.</p>" : "") + '<div class="btx2"><table class="reg btt"><tr><th>Account</th><th>Account age</th><th>Amount</th><th>Odds</th><th>First bet here</th><th>Sold since</th></tr>' + A.slice(0, st.acc).map(function (a) {
      return "<tr><td>" + (/^0x[0-9a-f]{40}$/i.test(a.w) ? ext("https://polymarket.com/profile/" + a.w, addr(a.w)) : esc(addr(a.w))) + "</td><td>" + esc(a.age == null ? "not known" : late(a.age * 24)) + "</td><td>" + usd(a.usd) + "</td><td>" + pct(a.px) + "</td><td>" + esc(when(a.t)) + "</td><td>" + (a.sold ? a.sold + "%" : "no") + "</td></tr>"; }).join("") + "</table></div>" + (A.length > st.acc ? '<button type="button" class="btb" data-btacc>Show all ' + A.length + "</button>" : "") +
      '<p class="note">An account is an address, not a person. OSAP does not know who is behind one and does not try to find out. Account age counts from its first bet on Polymarket: an older person can open a new account.</p>';
    return h;
  }
  var CSS = "#bets h3.btq{font-size:17px;margin:8px 0 2px}#bets h4{margin:16px 0 4px;font-size:13.5px}#bets h5{margin:10px 0 3px;font-size:12.5px}#bets p{margin:4px 0}#bets .btk{font-weight:700}#bets .tls{white-space:normal}" +
    "#bets .btd{margin:8px 0;border:1px solid var(--line);border-radius:8px;padding:6px 10px 10px}#bets .btd summary{cursor:pointer;font-weight:700;font-size:13px;min-height:28px;display:list-item;padding-top:4px}" +
    "#bets .bts{display:flex;flex-wrap:wrap;gap:5px;margin:8px 0}#bets .btc{min-height:32px;padding:3px 10px;border:1px solid var(--line);border-radius:16px;background:var(--surface);color:inherit;font:inherit;font-size:12.5px;cursor:pointer}#bets .btc.on{background:var(--ink,#1d1d1b);color:var(--surface,#fff);border-color:transparent}" +
    "#bets .bto{display:flex;gap:7px;align-items:center;font-size:12.5px;margin:7px 0;min-height:28px}#bets .btb{min-height:34px;padding:4px 11px;margin:4px 0;border:1px solid var(--line);border-radius:7px;background:var(--surface);color:inherit;font:inherit;font-size:13px;cursor:pointer}" +
    "#bets .btt{width:100%;font-size:12.5px}#bets .btt td,#bets .btt th{vertical-align:top;text-align:left;padding:4px 8px 4px 0;white-space:normal}#bets .btt th{letter-spacing:0}#bets .btx2{overflow-x:auto}#bets .btx2 .btt{min-width:480px}" +
    "#bets .btm{margin:0;padding-left:18px;font-size:13px;line-height:1.45}#bets .btm li{margin:0 0 7px}#bets .btm .note{display:block;margin-top:2px}" +
    "#bets .btr{list-style:none;margin:0;padding:0}#bets .btr li{border-left:2px solid var(--line);padding:1px 0 8px 10px;display:flex;flex-direction:column;gap:1px;font-size:13px;line-height:1.4;overflow-wrap:anywhere}#bets .btr b{font-weight:600}" +
    "#bets .btw svg{width:100%;height:auto;display:block}#bets .btw text{font-size:12px;fill:currentColor;opacity:.75}#bets .btg{stroke:var(--line);stroke-width:1}#bets .btl{fill:none;stroke:#2f6fb5;stroke-width:2;stroke-linejoin:round}#bets .btp{fill:#d9480f;fill-opacity:.75;stroke:var(--surface,#fff);stroke-width:1.5}#bets .btn{stroke:#7a7a7a;stroke-width:2.5}" +
    "#bets .btlg{display:flex;flex-wrap:wrap;gap:3px 14px}#bets .btlg i{display:inline-block;vertical-align:middle;margin-right:4px}#bets .k1{width:16px;height:2px;background:#2f6fb5}#bets .k2{width:10px;height:10px;border-radius:50%;background:#d9480f}#bets .k3{width:3px;height:12px;background:#7a7a7a}";
  function css() { if (D.getElementById("bets-css")) return; var s = D.createElement("style"); s.id = "bets-css"; s.textContent = CSS; D.head.appendChild(s); }
  function draw(top) {
    var e = st && D.getElementById("bets"); if (!e) return;
    var g = st.at ? group(st.O.flags).filter(function (x) { return x.id === st.at; })[0] : null;
    e.querySelector(".btx").innerHTML = g ? one(g) : home();
    if (top) { e.scrollIntoView({ block: "start" }); var b = e.querySelector("[data-btback]") || e.querySelector("[data-bt]"); if (b) b.focus({ preventScroll: true }); }
  }
  function onClick(e) {
    var b = e.target.closest && e.target.closest("button"); if (!b || !st) return;
    if (b.hasAttribute("data-bt")) { var r = D.querySelector("#bets .btd"); st.rec = !!(r && r.open); st.at = b.getAttribute("data-bt"); st.acc = 12; draw(true); }
    else if (b.hasAttribute("data-btback")) { st.at = ""; draw(true); }
    else if (b.hasAttribute("data-btkind")) { st.kind = b.getAttribute("data-btkind"); st.n = 20; draw(); }
    else if (b.hasAttribute("data-btmore")) { st.n += 20; D.getElementById("bt-list").innerHTML = listHtml(); }
    else if (b.hasAttribute("data-btacc")) { st.acc = 999; draw(); }
    else if (b.hasAttribute("data-btagain")) fill(D.getElementById("bets"), st.cc, st.name);
  }
  function onChange(e) { if (st && e.target.id === "bt-only") { st.only = e.target.checked; st.n = 20; D.getElementById("bt-list").innerHTML = listHtml(); } }
  function load(cb) {
    if (W.OSAP_BETS) return cb(true);
    if (waiting) return waiting.push(cb);
    waiting = [cb];
    var s = D.createElement("script"), done = function (ok) { var L = waiting; waiting = null; L.forEach(function (f) { f(ok); }); };
    s.src = FILE + "?t=" + Math.floor(Date.now() / 6e5); s.async = true;
    s.onload = function () { done(!!(W.OSAP_BETS && W.OSAP_BETS.flags)); }; s.onerror = function () { s.remove(); done(false); };
    D.head.appendChild(s);
  }
  function fill(el, cc, name) {
    if (!el) return; css();
    /* the page redraws this panel when other data arrives: the reader stays on the market they had open, in the same country */
    st = st && st.O && st.cc === cc ? st : { cc: cc, name: name, only: false, kind: "", n: 20, acc: 12, at: "", rec: true, O: null };
    el.innerHTML = '<div class="sec"><h2>Betting markets: unusual bets on world events</h2><div class="btx"><p class="obs" role="status">Loading the marked bets…</p></div></div>';
    el.onclick = onClick; el.onchange = onChange;
    load(function (ok) {
      if (!el.isConnected || !st) return;
      if (!ok) { el.querySelector(".btx").innerHTML = none("marked bet") + '<button type="button" class="btb" data-btagain>Try again</button>'; return; }
      st.O = W.OSAP_BETS; draw();
    });
  }
  W.OSAP_BETSQ = { fill: fill, _t: T };
})();
