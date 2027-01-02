/* AXIOM OSAP · Cyber attack trail (owner 2026-12-29: "let's aim it towards being able to pattern out cyber attacks and such by
   following the trail"). Data sets > Cyber and internet outages. Reads data/live/cyber/attacks.js (window.OSAP_CYBER, written by
   tools/refresh_cyber.mjs, rules cyber-v1 in tools/cyber_lib.mjs) and shows three things:
     1. The attacks on record, newest first, with a search and the traits several of them show.
     2. One attack: every document OSAP holds on it, oldest first, each one tap from its original and from Follow the trail; what
        each document shows (flaw, method, named attacker, supplier); what OSAP does not hold; and which other attacks share a trait.
     3. One trait: every attack that shows it, in time order, with the document that shows it.
   Doctrine: a record is a grouping by name and date, not proof that the documents describe one attack. An attacker's name is what a
   document says, never OSAP's statement of who did it. A shared trait is not proof of a link, so each one comes with how common it is
   among the attacks held, the document on each side, and what does not match. Nothing is stored or changed. No IP addresses,
   indicators, exploit links or lists of exposed systems are held or shown. Every value from the file is escaped.
   API: window.OSAP_CYBERQ { fill(el, cc, countryName), _t: pure helpers for tests/cyber.test.mjs } */
(function () {
  "use strict";
  var KIND = { company: "Company's own notice", register: "Public register or filing", official: "Official advisory", research: "Security researchers", press: "Press report" };
  var TYPE = { flaw: "Flaw used", supplier: "Through this supplier", attacker: "Attacker named", method: "Method", sector: "Kind of victim" };
  var ORDER = ["flaw", "supplier", "attacker", "method", "sector"], WEIGHT = { flaw: 3, supplier: 3, attacker: 3, method: 1, sector: 0.5 }, DAY = 864e5;

  /* ---------- pure helpers ---------- */
  function idOf(t) { return t[0] + ":" + t[1]; }
  /** every trait -> { id, type, label, cases: [index] }, most shared first */
  function index(O) {
    var by = {};
    O.cases.forEach(function (c, i) { c.tr.forEach(function (t) { var id = idOf(t); (by[id] = by[id] || { id: id, type: t[0], label: t[2], cases: [] }).cases.push(i); }); });
    return by;
  }
  function traitOf(c, id) { return c.tr.filter(function (t) { return idOf(t) === id; })[0] || null; }
  function same(a, b) { return a === b || (a.length > 3 && b.indexOf(a + " ") === 0) || (b.length > 3 && a.indexOf(b + " ") === 0); }
  /** the attacks that share something with attack a -> [{ i, score, shared: [{ type, label, id, n, a, b }], link?, differ: [type], days }], closest first.
   *  One common thing alone (both are hospitals, both are ransomware) is not listed: it would tie almost everything to everything.
   *  One method alone is listed only when it is rare among the attacks held and the two are within 30 days, and says so. */
  function related(O, by, a) {
    var A = O.cases[a], N = O.cases.length, out = [];
    O.cases.forEach(function (B, i) {
      if (i === a) return;
      var shared = [], score = 0;
      A.tr.forEach(function (t) {
        var u = traitOf(B, idOf(t)); if (!u) return;
        var n = by[idOf(t)].cases.length; shared.push({ type: t[0], label: t[2], id: idOf(t), n: n, a: t[3][0][0], b: u[3][0][0] });
        score += WEIGHT[t[0]] * Math.log(N / n + 1);
      });
      /* one attack's supplier is the other attack's victim */
      var link = null;
      A.tr.forEach(function (t) { if (t[0] === "supplier" && same(t[1], B.key)) link = { who: B.name, by: t[3][0][0], up: 1 }; });
      B.tr.forEach(function (t) { if (t[0] === "supplier" && same(t[1], A.key)) link = { who: A.name, by: t[3][0][0], up: 0 }; });
      if (link) score += 12;
      var strong = link || shared.some(function (s) { return WEIGHT[s.type] === 3; });
      var days = Math.round(Math.abs(Date.parse(A.first) - Date.parse(B.first)) / DAY), ms = shared.filter(function (s) { return s.type === "method" && s.id !== "method:flaw"; });
      /* one method alone counts only when few attacks held show it and the two are close in time */
      if (!strong && (!ms.length || (shared.length < 2 && (ms[0].n > N * 0.05 || days > 30)))) return;
      var differ = ["flaw", "attacker", "sector"].filter(function (ty) {
        var x = A.tr.filter(function (t) { return t[0] === ty; }), y = B.tr.filter(function (t) { return t[0] === ty; });
        return x.length && y.length && !x.some(function (t) { return traitOf(B, idOf(t)); });
      });
      out.push({ i: i, score: score, strong: !!strong, shared: shared.sort(function (x, y) { return WEIGHT[y.type] - WEIGHT[x.type] || x.n - y.n; }), link: link, differ: differ,
        days: days });
    });
    return out.sort(function (x, y) { return y.score - x.score || x.days - y.days; });
  }
  /** the kinds of document OSAP does not hold for an attack */
  function missing(O, c) {
    var have = {}; c.docs.forEach(function (i) { have[O.docs[i].k] = 1; });
    return ["company", "register", "official", "research"].filter(function (k) { return !have[k]; });
  }
  function find(O, q, cc) {
    var w = String(q || "").toLowerCase().trim();
    return O.cases.map(function (c, i) { return i; }).filter(function (i) {
      var c = O.cases[i]; if (cc && (c.cc || []).indexOf(cc) < 0) return false;
      return !w || (c.name + " " + c.key + " " + c.tr.map(function (t) { return t[2]; }).join(" ") + " " + c.docs.map(function (d) { return O.docs[d].t; }).join(" ")).toLowerCase().indexOf(w) >= 0;
    });
  }
  var T = { index: index, related: related, missing: missing, find: find };
  if (typeof module === "object" && module.exports) module.exports = T;
  if (typeof window === "undefined" || !window.document) return;

  /* ---------- page ---------- */
  var W = window, D = document, FILE = "data/live/cyber/attacks.js", st = null, waiting = null;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safe(u) { return /^https:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function day(d) { var t = new Date(String(d).slice(0, 10) + "T00:00:00Z"); return isNaN(t) ? String(d || "") : t.getUTCDate() + " " + "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[t.getUTCMonth()] + " " + t.getUTCFullYear(); }
  function span(c) { return c.first === c.last ? day(c.first) : day(c.first) + " to " + day(c.last); }
  function many(n, w) { return n + " " + w + (n === 1 ? "" : "s"); }
  function ext(u, t) { return safe(u) ? '<a href="' + esc(safe(u)) + '" target="_blank" rel="noopener noreferrer">' + esc(t) + ' <span aria-hidden="true">↗</span></a>' : esc(t); }
  function srcLink(i) { var d = st.O.docs[i]; return ext(d.u, d.s + ", " + day(d.d)); }
  /* which kind of empty: OSAP looked in the attack records, read at their own time (assets/osap-empty.js) */
  function none(what, note) {
    var E = W.OSAP_EMPTY, a = st.O && st.O.asof;
    return (E ? E.why({ what: what, topic: "Cyber attacks", file: FILE, src: [{ name: "the attack records", asof: a }], maxMin: 960 }) : "<p class=\"note\">This part of the page has not finished loading. Reload the page.</p>") + (note ? '<p class="note">' + note + "</p>" : "");
  }
  function follow(i) { var d = st.O.docs[i], F = W.OSAP_FOLLOW; if (!F) return ""; var r = { u: safe(d.u), t: d.t, s: d.s, d: d.d }; if (d.k !== "press" && d.k !== "research") r.own = 1; return F.btn(r); }
  function where(t) { return t[1] === "b" ? " (in its text)" : t[1] === "f" ? " (in the register's own field)" : ""; }

  function traitChip(t, on) { return '<button type="button" class="cyc' + (on ? " on" : "") + '" data-cytrait="' + esc(t.id) + '"' + (on ? ' aria-pressed="true"' : "") + ">" + esc(t.label) + " <b>" + (t.cases.length || many((st.loose[t.id] || []).length, "document")) + "</b></button>"; }
  function row(i, extra) {
    var c = st.O.cases[i], tr = c.tr.filter(function (t) { return t[0] !== "sector"; }).slice(0, 4).map(function (t) { return t[2]; });
    return '<button type="button" class="tlrow" data-cycase="' + esc(c.id) + '"><span class="tln">' + esc(c.name) + '</span><span class="tlm"><span class="tls">' + esc(span(c) + " · " + many(c.docs.length, "document") + (tr.length ? " · " + tr.join(", ") : "")) + "</span></span>" + (extra || "") + "</button>";
  }
  function listHtml() {
    var O = st.O, cc = st.only ? st.cc : "", L = find(O, st.q, cc), show = L.slice(0, st.n);
    var h = '<p class="obs" role="status">' + many(L.length, "attack") + (st.q ? ' matching "' + esc(st.q) + '"' : "") + (cc ? " naming " + esc(st.name) : "") + ", newest first</p>";
    if (!L.length) return h + none("attack on record that matches" + (cc ? " and names " + st.name : ""), (cc ? "Most headlines do not name a country, so clear that box to see the rest. " : "") + "OSAP holds only what the sources below published in the last " + O.days + " days: this does not mean no attack happened.");
    return h + '<div class="tllist">' + show.map(function (i) { return row(i); }).join("") + "</div>" + (L.length > show.length ? '<button type="button" class="cyb" data-cymore>Show ' + Math.min(25, L.length - show.length) + " more</button>" : "");
  }
  function home() {
    var O = st.O, by = st.by, cov = O.cov || [], off = cov.filter(function (c) { return !c[2]; });
    var groups = ORDER.map(function (ty) {
      var L = Object.keys(by).map(function (k) { return by[k]; }).filter(function (t) { return t.type === ty && (t.cases.length > 1 || (st.loose[t.id] || []).length > 1 || (t.cases.length && ty !== "method" && ty !== "sector" && !/^flaw:in:/.test(t.id))); })
        .sort(function (a, b) { return b.cases.length - a.cases.length || (a.label < b.label ? -1 : 1); }).slice(0, 14);
      return L.length ? "<h3>" + esc(TYPE[ty]) + '</h3><div class="cycs">' + L.map(function (t) { return traitChip(t); }).join("") + "</div>" : "";
    }).join("");
    return '<p class="obs">Updated ' + esc(O.asof) + " · " + many(O.cases.length, "attack") + " from " + many(O.docs.length, "document") + ", last " + O.days + " days, worldwide</p>" +
      '<p class="note">Each record puts together the documents that name the same victim close together in time. Grouped by fixed rules, not checked by a person: open the documents before you rely on one.</p>' +
      '<details class="cyd" open><summary>Patterns: pick something attacks have in common</summary>' + groups + "</details>" +
      '<label class="cyl" for="cy-q">Search attacks</label><input type="search" id="cy-q" class="mini" placeholder="Victim, flaw, attacker or word" value="' + esc(st.q) + '">' +
      (st.cc && st.cc !== "ww" ? '<label class="cyo"><input type="checkbox" id="cy-only"' + (st.only ? " checked" : "") + "> Only attacks whose headlines name " + esc(st.name) + "</label>" : "") +
      '<div id="cy-list">' + listHtml() + "</div>" +
      '<details class="cyd"><summary>Where this comes from</summary><p class="note">' + ["press", "register", "official", "research", "company"].map(function (k) {
        var L = cov.filter(function (c) { return c[0] === k; }); return L.length ? "<b>" + esc(KIND[k]) + ":</b> " + esc(L.map(function (c) { return c[1]; }).join(", ")) + "." : ""; }).filter(Boolean).join("<br>") + "</p>" +
      (off.length ? '<p class="note">Not read on the last run: ' + esc(off.map(function (c) { return c[1]; }).join(", ")) + ".</p>" : "") +
      '<p class="note">Breach list: Have I Been Pwned, CC BY 4.0. Attacker groups: MITRE ATT&amp;CK. ' + esc(O.notice || "") + " Exploited flaws: CISA, CC0. OSAP keeps an outlet's headline and link, never its text.</p></details>";
  }
  function back() { var v = st.past[st.past.length - 1]; return '<button type="button" class="cyb" data-cyback>← ' + (v && v[0] !== "home" ? "Back" : "All attacks") + "</button>"; }
  function factHtml(id) {
    var f = (st.O.facts || {})[id]; if (!f) return "";
    return f.m ? '<p class="note"><b>MITRE ATT&amp;CK on this group:</b> ' + esc(f.t) + " " + ext(f.u, "MITRE's page") + "</p>"
      : '<p class="note"><b>CISA lists this flaw as exploited</b> since ' + esc(day(f.d)) + (f.r ? ", with known use in ransomware attacks" : "") + ". " + ext(f.u, f.t) + "</p>";
  }
  function caseHtml(i) {
    var O = st.O, c = O.cases[i], docs = c.docs.slice().sort(function (a, b) { return O.docs[a].d < O.docs[b].d ? -1 : O.docs[a].d > O.docs[b].d ? 1 : a - b; });
    var rel = related(O, st.by, i), miss = missing(O, c);
    var h = back() + "<h3 class=\"cyt\">" + esc(c.name) + '</h3><p class="obs">' + esc(span(c)) + (c.from ? " · a register or notice dates the attack itself to " + esc(day(c.from)) : "") + "</p>" +
      '<p class="note">' + (c.more ? "<b>This record may hold more than one attack:</b> a headline speaks of another one, or the dates given are far apart. " : "") + (docs.length > 1 ? "These documents name the same victim, each within " + O.gap + " days of the last. That does not prove they describe one attack." : "OSAP holds one document on this. Nothing here confirms it.") + "</p>";
    h += "<h4>The trail, oldest first</h4><ol class=\"cydocs\">" + docs.map(function (d, k) {
      var x = O.docs[d];
      return '<li><span class="cyk cyk-' + esc(x.k) + '">' + esc(KIND[x.k] || x.k) + "</span><b>" + ext(x.u, x.t) + '</b><span class="obs">' + esc(day(x.d) + " · " + x.s + (k ? "" : " · earliest document OSAP holds") + (x.n ? " · " + x.n : "")) + "</span>" + follow(d) + "</li>"; }).join("") + "</ol>";
    h += "<h4>What the documents show</h4>" + (c.tr.length ? '<ul class="cytr">' + ORDER.map(function (ty) {
      return c.tr.filter(function (t) { return t[0] === ty; }).map(function (t) {
        var id = idOf(t), n = st.by[id].cases.length;
        return "<li><span class=\"obs\">" + esc(TYPE[ty]) + "</span> <button type=\"button\" class=\"cyc\" data-cytrait=\"" + esc(id) + "\">" + esc(t[2]) + " <b>" + n + "</b></button>" + (ty === "attacker" ? ' <span class="note">A name given in the document. OSAP does not say who did it.</span>' : "") +
          '<span class="note">Read from: ' + t[3].slice(0, 3).map(function (s) { return srcLink(s[0]) + where(s); }).join("; ") + (t[3].length > 3 ? "; and " + (t[3].length - 3) + " more above" : "") + "</span></li>"; }).join(""); }).join("") + "</ul>"
      : none("flaw, method, attacker or supplier named in the headlines and register entries held", "Open the documents to look for one."));
    h += "<h4>What OSAP does not hold</h4>" + (miss.length ? '<p class="note">Not held: ' + esc(miss.map(function (k) { return { company: "notice on a company status page OSAP reads", register: "breach register entry or filing", official: "official advisory naming the victim", research: "security researchers' post naming the victim" }[k]; }).join(", ")) +
      ". One may exist all the same. Follow it to the source, in the Follow the trail button above, opens any public address and keeps what you read.</p>" : '<p class="note">OSAP holds every kind of document for this one.</p>');
    h += "<h4>Other attacks that share something</h4>" + (rel.length ? '<p class="note">A shared trait is not proof of a link. The rarer the trait, the more it is worth checking.</p>' + rel.slice(0, st.rel).map(function (r) {
      var b = O.cases[r.i];
      return '<div class="cyrel"><button type="button" class="cyrn" data-cycase="' + esc(b.id) + '">' + esc(b.name) + '</button><span class="obs">' + esc(span(b)) + " · first documents " + (r.days ? many(r.days, "day") + " apart" : "on the same day") + "</span>" +
        (r.link ? "<p><b>" + esc(r.link.who) + "</b> is named as the supplier in " + srcLink(r.link.by) + "</p>" : "") +
        r.shared.map(function (s) { return "<p><b>" + esc(TYPE[s.type] + ": " + s.label) + '</b> <span class="obs">shown by ' + s.n + " of " + O.cases.length + " attacks held</span><br>Here: " + srcLink(s.a) + "<br>There: " + srcLink(s.b) + "</p>"; }).join("") +
        (!r.link && r.shared.length === 1 && !r.strong ? '<p class="note">One shared trait only: weak on its own.</p>' : "") + (r.differ.length ? '<p class="note">Does not match: ' + esc(r.differ.map(function (ty) { return TYPE[ty].toLowerCase(); }).join(", ")) + ".</p>" : "") + "</div>"; }).join("") +
        (rel.length > st.rel ? '<button type="button" class="cyb" data-cyrel>Show ' + Math.min(10, rel.length - st.rel) + " more of " + rel.length + "</button>" : "")
      : none("other attack held that shares a flaw, supplier or named attacker with this one, two weaker traits together, or one rare method close in time", "That can also mean the documents held do not say."));
    return h;
  }
  function traitHtml(id) {
    var O = st.O, t = st.by[id] || { id: id, type: id.split(":")[0], label: id, cases: [] }, L = t.cases.slice().sort(function (a, b) { return O.cases[a].first < O.cases[b].first ? -1 : 1; }), loose = (st.loose[id] || []).slice().sort(function (a, b) { return O.docs[a].d < O.docs[b].d ? -1 : 1; });
    if (!t.cases.length && loose.length) t.label = O.docs[loose[0]].x.filter(function (x) { return idOf(x) === id; })[0][2];
    var h = back() + '<h3 class="cyt">' + esc(TYPE[t.type] + ": " + t.label) + '</h3><p class="obs">' + many(L.length, "attack") + " of " + O.cases.length + " held" + (L.length ? ", " + esc(day(O.cases[L[0]].first)) + " to " + esc(day(L.map(function (i) { return O.cases[i].last; }).sort().pop())) : "") + "</p>" +
      '<p class="note">' + (t.type === "attacker" ? "These documents name this group. Naming it is the document's claim, not OSAP's finding, and a group can claim an attack it did not make. " : "") + "Sharing this is not proof that the attacks are linked.</p>" + factHtml(id);
    h += L.length ? weeks(L) + "<h4>Attacks, oldest first</h4><ol class=\"cydocs\">" + L.map(function (i) {
      var c = O.cases[i], x = traitOf(c, id);
      return '<li><button type="button" class="cyrn" data-cycase="' + esc(c.id) + '">' + esc(c.name) + '</button><span class="obs">' + esc(span(c)) + '</span><span class="note">Read from: ' + srcLink(x[3][0][0]) + where(x[3][0]) + "</span></li>"; }).join("") + "</ol>" : none("attack with a named victim that shows this");
    if (loose.length) h += "<h4>Documents about it that name no single victim</h4><ol class=\"cydocs\">" + loose.map(function (d) { var x = O.docs[d]; return '<li><span class="cyk cyk-' + esc(x.k) + '">' + esc(KIND[x.k]) + "</span><b>" + ext(x.u, x.t) + '</b><span class="obs">' + esc(day(x.d) + " · " + x.s) + "</span>" + follow(d) + "</li>"; }).join("") + "</ol>";
    return h;
  }
  /* how the attacks fall in time: one bar a week, first documents only */
  function weeks(L) {
    if (L.length < 3) return "";
    var t = L.map(function (i) { return Date.parse(st.O.cases[i].first); }), end = Date.parse(st.O.asof.slice(0, 10)), n = Math.min(26, Math.floor((end - Math.min.apply(null, t)) / (7 * DAY)) + 1), b = [];
    for (var k = 0; k < n; k++) b.push(0);
    t.forEach(function (x) { var w = n - 1 - Math.floor((end - x) / (7 * DAY)); if (w >= 0 && w < n) b[w]++; });
    var m = Math.max.apply(null, b), from = day(new Date(end - (n * 7 - 1) * DAY).toISOString());
    return '<div class="cyw" role="img" aria-label="Attacks a week from ' + esc(from) + ": " + b.join(", ") + '">' + b.map(function (v) { return '<i style="height:' + (v ? Math.max(8, Math.round(v / m * 44)) : 1) + 'px" title="' + v + '"></i>'; }).join("") + '</div><p class="obs">First documents a week, from ' + esc(from) + ". The newest weeks hold more press reports, so a rise at the right edge can be OSAP's own coverage.</p>";
  }
  var CSS = "#cyb h3{margin:10px 0 3px;font-size:13px}#cyb h3.cyt{font-size:17px;margin:8px 0 2px}#cyb h4{margin:14px 0 4px;font-size:13px}#cyb p{margin:4px 0}" +
    "#cyb .cycs{display:flex;flex-wrap:wrap;gap:5px}#cyb .cyc{min-height:30px;padding:3px 9px;border:1px solid var(--line);border-radius:15px;background:var(--surface);color:inherit;font:inherit;font-size:12.5px;cursor:pointer;text-align:left}#cyb .cyc:hover,#cyb .cyrn:hover{border-color:currentColor;text-decoration:underline}" +
    "#cyb .cyd{margin:8px 0;border:1px solid var(--line);border-radius:8px;padding:6px 10px 10px}#cyb .cyd summary{cursor:pointer;font-weight:700;font-size:13px;min-height:28px;display:list-item;padding-top:4px}" +
    "#cyb .cyl{display:block;font-size:12.5px;font-weight:700;margin:10px 0 3px}#cyb #cy-q{width:100%}#cyb .cyo{display:flex;gap:7px;align-items:center;font-size:12.5px;margin:7px 0;min-height:28px}" +
    "#cyb .cyb{min-height:34px;padding:4px 11px;margin:4px 0;border:1px solid var(--line);border-radius:7px;background:var(--surface);color:inherit;font:inherit;font-size:13px;cursor:pointer}" +
    "#cyb .cydocs{list-style:none;margin:0;padding:0}#cyb .cydocs li{border-left:2px solid var(--line);padding:2px 0 10px 10px;display:flex;flex-direction:column;align-items:flex-start;gap:2px;font-size:13px;line-height:1.4;overflow-wrap:anywhere}#cyb .cydocs b{font-weight:600}" +
    "#cyb .cyk{font-size:11px;font-weight:700;border:1px solid var(--line);border-radius:4px;padding:0 5px}#cyb .cyk-company,#cyb .cyk-register,#cyb .cyk-official{background:var(--ink,#1d1d1b);color:var(--surface,#fff);border-color:transparent}" +
    "#cyb .cytr{list-style:none;margin:0;padding:0}#cyb .cytr li{margin:0 0 9px;font-size:13px}#cyb .cytr .note{display:block;margin-top:2px}" +
    "#cyb .cyrel{border:1px solid var(--line);border-radius:8px;padding:8px 10px;margin:7px 0;font-size:12.5px;line-height:1.45;overflow-wrap:anywhere}#cyb .cyrel .obs{display:inline}#cyb .cyrn{display:block;border:0;background:none;color:inherit;font:inherit;font-weight:700;font-size:14px;padding:3px 0;min-height:28px;text-align:left;cursor:pointer;text-decoration:underline}" +
    "#cyb .cyw{display:flex;align-items:flex-end;gap:2px;height:46px;border-bottom:1px solid var(--line);margin:8px 0 2px}#cyb .cyw i{flex:1;background:var(--accent,#1565c0);display:block;min-width:2px}";
  function css() { if (D.getElementById("cyb-css")) return; var s = D.createElement("style"); s.id = "cyb-css"; s.textContent = CSS; D.head.appendChild(s); }
  function draw(top) {
    var e = st && D.getElementById("cyb"); if (!e) return;
    e.querySelector(".cyx").innerHTML = st.view[0] === "case" ? caseHtml(st.view[1]) : st.view[0] === "trait" ? traitHtml(st.view[1]) : home();
    if (top) { e.scrollIntoView({ block: "start" }); var b = e.querySelector("[data-cyback]"); if (b) b.focus({ preventScroll: true }); }
  }
  function go(v) { st.past.push(st.view); st.view = v; st.rel = 6; draw(true); }
  function onClick(e) {
    var b = e.target.closest && e.target.closest("button"); if (!b || !st) return;
    var c = b.getAttribute("data-cycase"), t = b.getAttribute("data-cytrait");
    if (c) { var i = st.O.cases.map(function (x) { return x.id; }).indexOf(c); if (i >= 0) go(["case", i]); }
    else if (t) go(["trait", t]);
    else if (b.hasAttribute("data-cyback")) { st.view = st.past.pop() || ["home"]; st.rel = 6; draw(true); }
    else if (b.hasAttribute("data-cymore")) { st.n += 25; D.getElementById("cy-list").innerHTML = listHtml(); }
    else if (b.hasAttribute("data-cyrel")) { st.rel += 10; draw(); }
    else if (b.hasAttribute("data-cyagain")) fill(D.getElementById("cyb"), st.cc, st.name);
  }
  function onInput(e) {
    if (!st) return;
    if (e.target.id === "cy-q") { st.q = e.target.value; st.n = 25; D.getElementById("cy-list").innerHTML = listHtml(); }
    if (e.target.id === "cy-only") { st.only = e.target.checked; st.n = 25; D.getElementById("cy-list").innerHTML = listHtml(); }
  }
  function load(cb) {
    if (W.OSAP_CYBER) return cb(true);
    if (waiting) return waiting.push(cb);
    waiting = [cb];
    var s = D.createElement("script"), done = function (ok) { var L = waiting; waiting = null; L.forEach(function (f) { f(ok); }); };
    s.src = FILE + "?t=" + Math.floor(Date.now() / 6e5); s.async = true;
    s.onload = function () { done(!!(W.OSAP_CYBER && W.OSAP_CYBER.cases)); }; s.onerror = function () { s.remove(); done(false); };
    D.head.appendChild(s);
  }
  function fill(el, cc, name) {
    if (!el) return; css();
    /* the page redraws this panel when other data arrives: the reader stays on the attack they had open, in the same country */
    var was = st && st.O && st.cc === cc ? st : null;
    st = was || { cc: cc, name: name, q: "", only: false, n: 25, rel: 6, view: ["home"], past: [], O: null };
    el.innerHTML = '<div class="sec"><h2>Cyber attacks: follow the trail</h2><div class="cyx"><p class="obs" role="status">Loading the attack records…</p></div></div>';
    el.onclick = onClick; el.oninput = onInput;
    load(function (ok) {
      if (!el.isConnected || !st) return;
      if (!ok) { el.querySelector(".cyx").innerHTML = none("cyber attack on record") + '<button type="button" class="cyb" data-cyagain>Try again</button>'; return; }
      st.O = W.OSAP_CYBER; st.by = index(st.O); st.loose = {};
      (st.O.loose || []).forEach(function (i) { st.O.docs[i].x.forEach(function (x) { if (x[0] === "flaw" || x[0] === "attacker") { var id = idOf(x); (st.loose[id] = st.loose[id] || []).push(i); if (!st.by[id]) st.by[id] = { id: id, type: x[0], label: x[2], cases: [] }; } }); });
      draw();
    });
  }
  W.OSAP_CYBERQ = { fill: fill, _t: T };
})();
