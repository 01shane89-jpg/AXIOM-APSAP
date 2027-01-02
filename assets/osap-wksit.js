/* AXIOM OSAP: "Make sitrep" on a war tab (owner 2027-01-02: "Yes please let's close the gap", on making the war SITREPs entirely
   inside OSAP). The button on a conflict tab opens a SITREP draft in the report builder (assets/osap-rb.js, Full plan). The analyst:
     1. picks reports: the tab's own for the period, grouped by story, and all news filed under the conflict's countries when searching;
     2. opens each source, here or on its own site, and ticks it when it says what the line says;
     3. writes the line, its area heading, side and map position (lat/long or MGRS) and drags the map's callout boxes into place;
     4. writes the BLUF, observations and gaps, carries the timeline over from the last SITREP, and exports the PDF.
   The rules (what is offered, letters, the check) are in assets/osap-rb-core.js and tested in tests/rb_core.test.mjs.
   - Information only: no judgments, likelihood words or outlook; the check flags them.
   - Nothing is ticked as read for the analyst, and a source nobody opened does not print unless the export is overridden, and then says so.
   - Posts held only as a link are counted, not offered. Nothing from an owner-only feature is offered, whoever is signed in.
   - It reads the tab; it never changes a record. No AI. The draft stays on the device; a source's address goes to OSAP's own source
     reader, and a place name to the place index, only when the analyst asks. */
(function () {
  "use strict";
  var W = window, D = document, C = W.OSAP_RB_CORE, L = W.OSAP_DSSIT && W.OSAP_DSSIT.lib;
  if (!C || !L || /[?&](watchscan|wopen)=/.test(location.search)) return;
  var esc = L.esc, clip = L.clip, txt = L.txt, MW = 703, MH = 322, BW = 158, BH = 36, DAY = 864e5;
  var COL = ["#1d5a86", "#b3261e", "#7a5a00", "#5b3a8c", "#2f6b3a", "#8a4b12", "#3d4650", "#a0336b"], OTHER = "#5a6270";

  function pl(n, w) { return n.toLocaleString("en-US") + " " + w + (n === 1 ? "" : "s"); }
  function iso(ms) { return isFinite(ms) ? new Date(ms).toISOString().slice(0, 16) : ""; }
  function RB() { return W.OSAP_RB; }
  /* the source reader (assets/osap-source-docs.js) is fetched when it is first needed, by the same loader the claim ledger uses */
  function source() {
    return new Promise(function (ok, bad) {
      var no = function () { bad(new Error("The source reader could not be loaded. Open the source with its link.")); };
      if (W.OSAP_SOURCE) ok(W.OSAP_SOURCE); else if (!W.OSAP_LEDGERQ) no(); else W.OSAP_LEDGERQ.source(function (y) { if (y) ok(W.OSAP_SOURCE); else no(); });
    });
  }
  function script(src) { return new Promise(function (ok, bad) { var s = D.createElement("script"); s.src = src; s.async = true; s.onload = function () { s.remove(); ok(); }; s.onerror = function () { s.remove(); bad(new Error("could not load " + src)); }; D.head.appendChild(s); }); }
  function mgrs(la, lo) { try { return W.OSAP_GEO.mgrs(la, lo, 3) || ""; } catch (e) { return ""; } }
  function ccName(c) { var w = (W.ASAP_WORLD || []).filter(function (x) { return x.id === c; })[0]; return w ? w.name : ""; }
  function sideName(s) { return String(s || "").split(/[(,]/)[0].trim(); }
  var SHORT = { "united states": "US", "united kingdom": "UK" };
  function chip(s) { var n = sideName(s), m = /\(([A-Z][A-Za-z\/]{1,7})\)/.exec(s); return m ? m[1] : SHORT[n.toLowerCase()] || (n.length <= 14 ? n : n.split(/\s+/).slice(0, 2).join(" ")); }
  function color(ws, side) { var i = ws.sides.indexOf(side); return i < 0 ? OTHER : COL[i % COL.length]; }

  /* ---------- the picker's reports: read again each time a draft is opened, never kept in the draft ---------- */
  var P = { cf: "", key: "", state: "", err: "", data: null, pool: [], days: 0, want: 0, bad: 0, groups: [], counts: null, q: "", kind: "", side: "", src: "tab", sort: "out", shown: 25 }, seq = 0, nearSeq = 0;
  function readTab(ws) {
    var id = ws.cf, d = (W.OSAP_CF || {})[id];
    return (d ? Promise.resolve() : script("data/live/conflicts/" + id + ".js")).then(function () {
      d = (W.OSAP_CF || {})[id]; if (!d) throw new Error("the tab's file holds nothing");
      var T = W.OSAP_CONFLICT_TABS, all = T && T.items ? T.items(d) : d.items || [], old = (W.OSAP_CF_OLDER || {})[id];
      /* the tab opens with its newest reports only; the rest of the period is in its second file */
      if (d._older || !(d.older && d.older.items)) return { d: d, items: all };
      return (old ? Promise.resolve() : script("data/live/conflicts/" + id + ".older.js")).then(function () { old = (W.OSAP_CF_OLDER || {})[id]; return { d: d, items: all.concat((old && old.items) || []) }; },
        function () { return { d: d, items: all, part: true }; });
    });
  }
  function readNews(ws, me) {
    var ix = W.OSAP_NEWSIX;
    return (ix && ix.days ? Promise.resolve() : script("data/live/news-index.js")).then(function () {
      var days = ((W.OSAP_NEWSIX || {}).days || []).map(function (x) { return x.d; }).filter(function (d) { var t = Date.parse(d); return t + DAY > ws.from && t <= ws.to; });
      P.want = Math.max(1, Math.round((Date.parse(iso(ws.to).slice(0, 10)) - Date.parse(iso(ws.from).slice(0, 10))) / DAY) + 1); P.days = 0; P.bad = 0; P.pool = [];
      return days.reduce(function (p, d) { return p.then(function () {
        if (seq !== me) return;
        var h = (W.OSAP_NEWSIX_DAY || {})[d];
        return (h ? Promise.resolve() : script("data/live/news-index/" + d + ".js")).then(function () { P.pool = P.pool.concat((W.OSAP_NEWSIX_DAY || {})[d] || []); P.days++; pickStatus(); }, function () { P.bad++; });
      }); }, Promise.resolve());
    }, function () { P.want = P.want || 1; P.days = 0; });
  }
  function keyOf(ws) { return [ws.cf, ws.from, ws.to].join("|"); }
  function load(p) {
    var ws = p.ws, key = keyOf(ws); if (P.key === key && P.state !== "bad") return;
    var me = ++seq; P.key = key; P.cf = ws.cf; P.state = "busy"; P.err = ""; P.groups = []; P.pool = []; P.shown = 25;
    Promise.all([readTab(ws), readNews(ws, me)]).then(function (r) {
      if (seq !== me) return;
      var t = r[0], tab = C.wsCandidates({ from: ws.from, to: ws.to, items: t.items }), all = C.wsCandidates({ from: ws.from, to: ws.to, items: t.items, pool: P.pool, ccs: ws.ccs });
      P.data = t.d; P.part = !!t.part; P.counts = tab.counts; P.news = all.counts.pool; P.cut = all.counts.cut; P.tab = C.wsGroups(tab.rows); P.all = null; P.allRows = all.rows; P.state = "ok";
      var oldest = t.items.reduce(function (m, i) { var x = Date.parse(String(i.date).slice(0, 16) + "Z"); return isFinite(x) && x < m ? x : m; }, Infinity);
      ws.cover = { tab: tab.counts.tab, silent: tab.counts.silent, oldest: isFinite(oldest) ? oldest : null, asof: String(t.d.asof || ""), days: P.days, want: P.want, part: P.part };
      var auto = ws.stats.filter(function (s) { return s.auto; })[0]; if (auto) auto.b = ws.cover.tab.toLocaleString("en-US");
      RB().touch(p); pickDraw(p); page1(p);
    }, function (e) { if (seq !== me) return; P.state = "bad"; P.err = String(e && e.message || e).slice(0, 140); pickDraw(p); });
  }
  function rows() {
    /* already matched on the server, by its own rule */
    if (P.src === "near") return (P.near || []).slice().sort(function (a, b) { return (P.sort === "out" ? b.outlets - a.outlets : 0) || b.lead.pub - a.lead.pub; });
    var g = P.src === "all" ? (P.all = P.all || C.wsGroups(P.allRows || [])) : P.tab || [], q = P.q.toLowerCase().trim().split(/\s+/).filter(Boolean);
    return g.filter(function (x) {
      return x.all.some(function (r) { if (P.kind && r.kind !== P.kind) return false; if (P.side && r.side !== P.side) return false; var t = (r.t + " " + r.o + " " + r.src + " " + r.place).toLowerCase(); return q.every(function (w) { return t.indexOf(w) >= 0; }); });
    }).sort(function (a, b) { return (P.sort === "out" ? b.outlets - a.outlets : 0) || b.lead.pub - a.lead.pub; });
  }
  /* the newest articles worldwide (tools/newest_lib.mjs), asked for only when the analyst presses the button: only the words typed are sent */
  function nearFind(p) {
    var q = P.q.trim(), me = ++nearSeq; if (!q) { RB().toast("Type one or more words first."); return; }
    P.near = null; P.nearQ = q; P.nearErr = ""; P.nearBusy = true; pickDraw(p);
    source().then(function (S) { return S.newest(q); }).then(function (c) {
      if (me !== nearSeq) return; P.nearBusy = false; P.nearNote = c.partial || ""; P.nearTotal = c.total;
      var r = C.wsCandidates({ from: p.ws.from, to: Date.now() + DAY / 24, items: c.items.map(function (i) { return { title: i.title, date: new Date(i.at).toISOString().slice(0, 16), link: i.u, outlet: i.who, note: i.note }; }) }).rows;
      r.forEach(function (x, n) { x.id = "N" + n; x.seen = c.items.filter(function (i) { return i.u === x.url && !i.own; }).length > 0; }); P.near = C.wsGroups(r); pickDraw(p);
    }, function (e) { if (me !== nearSeq) return; P.nearBusy = false; P.nearErr = String(e && e.message || e).slice(0, 200); pickDraw(p); });
  }
  function nearHtml() {
    return '<p class="rbcm">News articles from around the world read by GDELT in the last 3 hours. All of your words must be in the headline, in the article’s own language. <button type="button" data-rba="ds-near"' + (P.nearBusy ? " disabled" : "") + ">Search the newest articles</button></p>" +
      (P.nearBusy ? '<p class="obs" role="status">Searching…</p>' : P.nearErr ? '<p class="cfbad" role="alert">Not searched: ' + esc(P.nearErr) + "</p>" : P.near ? '<p class="rbcm" role="status">' + pl(P.nearTotal, "article") + " for “" + esc(P.nearQ) + "”" + (P.nearTotal > 40 ? ", the newest 40 listed" : "") + ". " + esc(P.nearNote) + ".</p>" : "");
  }
  function used(ws) { var m = {}; ws.items.concat(ws.tl).forEach(function (i) { i.srcs.forEach(function (s) { if (s.url) m[s.url] = (m[s.url] ? m[s.url] + ", " : "") + i.id; }); }); return m; }
  function candHtml(r, u, ws) {
    return '<div class="wsc1"><a href="' + esc(C.safeUrl(r.url)) + '" target="_blank" rel="noopener noreferrer">' + esc(r.t) + "</a>" + (r.mt ? ' <span class="wst">machine translated</span>' : "") + (r.o ? '<div class="dsro" dir="auto">' + esc(clip(r.o, 200)) + "</div>" : "") +
      '<div class="rbcm">' + esc(r.src) + " · " + esc(C.dtg(r.pub)) + (r.seen ? " when GDELT read it" : "") + (r.st ? " · " + esc(r.st) : "") + (r.la != null ? " · " + esc(r.place || "has a position") : "") + (u[r.url] ? " · <b>in " + esc(u[r.url]) + "</b>" : "") + "</div></div>";
  }
  function pickHtml(p) {
    var ws = p.ws;
    if (P.state !== "ok" && P.state !== "bad" || P.key !== keyOf(ws)) return '<p class="obs" role="status" data-ws-st>Reading the tab and the news days…</p>';
    if (P.state === "bad") return '<p class="cfbad" role="alert">The reports could not be read: ' + esc(P.err) + '. <button type="button" class="mini" data-rba="ds-again">Try again</button></p>';
    var R = rows(), u = used(ws), kn = (W.OSAP_CONFLICT_TABS && W.OSAP_CONFLICT_TABS.kindName) || function (k) { return k; }, kinds = {}, sides = {};
    (P.tab || []).forEach(function (g) { g.all.forEach(function (r) { if (r.kind) kinds[r.kind] = (kinds[r.kind] || 0) + 1; if (r.side) sides[r.side] = 1; }); });
    var opt = function (v, t, cur) { return '<option value="' + esc(v) + '"' + (v === cur ? " selected" : "") + ">" + esc(t) + "</option>"; };
    return '<div class="wsf"><label>Search<input type="search" data-wsp="q" value="' + esc(P.q) + '" placeholder="Kharkiv, airport, talks"></label>' +
      '<label>Look in<select data-wsp="src">' + opt("tab", "This tab’s reports", P.src) + opt("all", "The tab and all news from its countries", P.src) + opt("near", "Newest articles worldwide", P.src) + "</select></label>" +
      '<label>Kind<select data-wsp="kind">' + opt("", "All kinds", P.kind) + Object.keys(kinds).sort(function (a, b) { return kinds[b] - kinds[a]; }).map(function (k) { return opt(k, kn(k) + " (" + kinds[k] + ")", P.kind); }).join("") + "</select></label>" +
      '<label>Order<select data-wsp="sort">' + opt("out", "Most outlets first", P.sort) + opt("new", "Newest first", P.sort) + "</select></label></div>" +
      (P.src === "near" ? nearHtml() : '<p class="rbcm">' + pl(R.length, "story").replace("storys", "stories") + " shown, from " + pl(P.counts.tab - P.counts.silent, "report") + " on the tab" + (P.src === "all" ? " and " + pl(P.news || 0, "more report") + " from the news days" + (P.cut ? ", without the oldest " + P.cut : "") : "") + ". " +
      (P.counts.silent ? pl(P.counts.silent, "post") + " held only as a link " + (P.counts.silent === 1 ? "is" : "are") + " not offered. " : "") + "How many outlets carry a story shows press attention, not importance.</p>") +
      (R.length ? '<ul class="wsl">' + R.slice(0, P.shown).map(function (g) {
        var r = g.lead, more = g.all.slice(1);
        return '<li data-c="' + r.id + '"><div class="wsn" title="Outlets carrying it">' + g.outlets + "</div><div>" + candHtml(r, u, ws) +
          (more.length ? "<details><summary>" + more.length + " more with similar headlines</summary>" + more.slice(0, 20).map(function (x) { return '<div class="wsm" data-c="' + x.id + '">' + candHtml(x, u, ws) + addBtns(ws) + "</div>"; }).join("") + (more.length > 20 ? '<p class="rbcm">The first 20 are listed. Search to narrow them.</p>' : "") + "</details>" : "") +
          addBtns(ws) + "</div></li>";
      }).join("") + "</ul>" + (R.length > P.shown ? '<button type="button" class="refresh" data-rba="ds-more">Show ' + Math.min(25, R.length - P.shown) + " more</button>" : "") : P.src === "near" ? "" : (W.OSAP_EMPTY ? W.OSAP_EMPTY.why({ what: "report matching these choices in this period", topic: "Reports for this sitrep", note: P.q && P.src === "tab" ? "To search more, set Look in to the tab and all news from its countries." : "", src: [{ name: "this tab’s reports", asof: P.data.asof, ok: !P.part }].concat(P.src === "all" ? [{ name: "news days", asof: P.data.asof, ok: !P.bad && P.days >= P.want }] : []) }) : ""));
  }
  function addBtns(ws) { return '<div class="rbrow"><button type="button" class="mini" data-rba="ds-add">Add to key events</button> <button type="button" class="mini" data-rba="ds-addtl">Add to timeline</button> ' + srcBtn(ws) + "</div>"; }
  /* an extra source for a line that is already in the draft */
  function srcBtn(ws) {
    var l = ws.items.concat(ws.tl); if (!l.length) return "";
    return '<select class="wsx" data-wsp="into" aria-label="Add as a source to"><option value="">Add as a source to…</option>' + l.map(function (i) { return '<option value="' + i.id + '">' + i.id + " " + esc(clip(i.t, 40)) + "</option>"; }).join("") + "</select>";
  }
  function pickDraw(p) { var b = D.querySelector("#brief .wspick"); if (b) b.innerHTML = pickHtml(p); coverDraw(p); }
  function pickStatus() { var s = D.querySelector("#brief [data-ws-st]"); if (s) s.textContent = "Reading the tab and the news days… " + P.days + " of " + P.want + " days"; }
  function find(id) { var out = null; [P.tab, P.all, P.near].forEach(function (G) { (P.src === "near" ? G === P.near : P.src === "all" ? G === P.all : G === P.tab) && (G || []).forEach(function (g) { g.all.forEach(function (r) { if (r.id === id) out = { r: r, g: g }; }); }); }); return out; }
  function coverTxt(ws) {
    var c = ws.cover; if (!c) return "";
    return "OSAP’s " + ws.name + " tab: " + pl(c.tab, "report") + " in the period" + (c.silent ? ", " + pl(c.silent, "of them a post") .replace("of them a posts", "of them posts") + " held only as a link" : "") + "; " +
      (c.oldest && c.oldest > ws.from + 6 * 36e5 ? "the tab reaches back only to " + C.dtg(c.oldest) + "; " : "") + (c.part ? "its older reports could not be read; " : "") + "news index, " + c.days + " of " + c.want + " days read.";
  }
  function coverDraw(p) { var e = D.querySelector("#brief [data-ws-cover]"); if (e) e.textContent = coverTxt(p.ws); }

  /* ---------- the map ---------- */
  function frame(ws, LT) {
    var b, gut = 0;
    if (ws.zoom !== "area" && LT.length) {
      var la = LT.map(function (x) { return x.la; }), lo = LT.map(function (x) { return x.lo; });
      b = [Math.min.apply(null, la), Math.min.apply(null, lo), Math.max.apply(null, la), Math.max.apply(null, lo)];
      var pad = ws.zoom === "wide" ? 3 : 1.2, gy = Math.max((b[2] - b[0]) * 0.1, (pad * 2 - (b[2] - b[0])) / 2), gx = Math.max((b[3] - b[1]) * 0.06, 0.3); b = [b[0] - gy, b[1] - gx, b[2] + gy, b[3] + gx]; gut = BW + 18;
    } else b = ws.bounds && ws.bounds.length === 2 ? [ws.bounds[0][0], ws.bounds[0][1], ws.bounds[1][0], ws.bounds[1][1]] : [-55, -170, 70, 180];
    var fw = MW - 2 * gut, w0 = Math.max(1e-6, L.wx(b[3], 0) - L.wx(b[1], 0)), h0 = Math.max(1e-6, L.wy(b[0], 0) - L.wy(b[2], 0));
    var z = Math.max(0.6, Math.min(11, Math.log(Math.min(fw / w0, (MH - 24) / h0)) / Math.LN2)), x0 = (L.wx(b[1], z) + L.wx(b[3], z)) / 2 - MW / 2, y0 = (L.wy(b[2], z) + L.wy(b[0], z)) / 2 - MH / 2;
    return { z: z, lat: (b[0] + b[2]) / 2, px: function (la2, lo2) { return [L.wx(lo2, z) - x0, L.wy(la2, z) - y0]; } };
  }
  function mapSvg(ws) {
    var LT = C.wsLetters(ws), F = frame(ws, LT), O = L.outlines(F, MW, MH), taken = [], out = 0;
    LT.forEach(function (l) { l.q = F.px(l.la, l.lo); });
    var IN = LT.filter(function (l) { var ok = l.q[0] >= 0 && l.q[0] <= MW && l.q[1] >= 0 && l.q[1] <= MH; if (!ok) out++; return ok; });
    /* rings that would sit on top of each other step aside, joined to their true place by a line */
    IN.forEach(function (l, i) { l.r = l.q.slice(); for (var t = 0; t < 40; t++) { var hit = IN.slice(0, i).some(function (o) { return Math.hypot(o.r[0] - l.r[0], o.r[1] - l.r[1]) < 17; }); if (!hit) break; var a = t * 0.9, d = 9 + t * 1.6; l.r = [Math.max(9, Math.min(MW - 9, l.q[0] + Math.cos(a) * d)), Math.max(9, Math.min(MH - 9, l.q[1] + Math.sin(a) * d))]; } });
    var sides = []; IN.forEach(function (l) { var s = l.item.side; if (sides.indexOf(s) < 0) sides.push(s); });
    var mpp = 156543.03392 * Math.cos(F.lat * Math.PI / 180) / Math.pow(2, F.z), km = L.niceKm(mpp * 90 / 1000), bw = km * 1000 / mpp, lh = 34 + sides.length * 14, lw = 150;
    var legend = '<g transform="translate(6,' + (MH - lh - 6) + ')" font-size="9.5" fill="#16181d"><rect width="' + lw + '" height="' + lh + '" fill="#fff" stroke="#16181d" stroke-width=".8"/>' + txt(8, 13, "Legend", ' font-weight="800"') +
      sides.map(function (s, i) { var y = 27 + i * 14; return '<circle cx="15" cy="' + (y - 3) + '" r="5" fill="#fff" stroke="' + color(ws, s) + '" stroke-width="2.4"/>' + txt(27, y, clip(s ? sideName(s) : "Other or not stated", 24)); }).join("") +
      '<path d="M9 ' + (lh - 7) + "v-4M9 " + (lh - 7) + "h" + bw.toFixed(1) + 'v-4" stroke="#16181d" stroke-width="1.6" fill="none"/>' + txt(bw + 14, lh - 6, km + " km") + "</g>";
    /* callout boxes: two lines each while they fit down the sides, one line when there are more; past that a place keeps its ring, its
       letter and its line in the positions list */
    var auto = IN.filter(function (l) { return l.item.bx == null; }).sort(function (a, b) { return a.r[0] - b.r[0]; }), lf = [], rt = [], bh = BH, capL, capR;
    function caps2(h) { bh = h; capL = Math.floor((MH - lh - 54 + 5) / (h + 5)); capR = Math.floor((MH - 12 + 5) / (h + 5)); return auto.length <= capL + capR; }
    if (!caps2(BH)) caps2(27);
    var nL = Math.min(capL, auto.length, Math.max(auto.length - capR, auto.filter(function (l) { return l.r[0] < MW / 2; }).length));
    lf = auto.slice(0, nL); rt = auto.slice(nL, nL + capR); auto.slice(nL + capR).forEach(function (l) { l.none = true; });
    function side(list, right) {
      list.sort(function (a, b) { return a.r[1] - b.r[1]; }); var y0 = right ? 6 : 42, y1 = right ? MH - 6 : MH - lh - 12, y = y0;
      list.forEach(function (l, i) { var rest = (list.length - i) * (bh + 5) - 5; y = Math.max(y, Math.min(l.r[1] - bh / 2, y1 - rest)); l.bx = right ? MW - BW - 6 : 6; l.by = y; y += bh + 5; });
    }
    side(lf, false); side(rt, true);
    IN.forEach(function (l) { if (l.item.bx != null) { l.bx = Math.max(2, Math.min(MW - BW - 2, l.item.bx)); l.by = Math.max(2, Math.min(MH - bh - 2, l.item.by)); } if (!l.none) taken.push([l.bx, l.by, l.bx + BW, l.by + bh]); taken.push([l.r[0] - 9, l.r[1] - 9, l.r[0] + 9, l.r[1] + 9]); });
    taken.push([4, MH - lh - 8, lw + 8, MH], [3, 7, 44, 48]);
    var lines = "", boxes = "", rings = "";
    IN.forEach(function (l) {
      var c = color(ws, l.item.side), ex = Math.max(l.bx, Math.min(l.bx + BW, l.r[0])), ey = Math.max(l.by, Math.min(l.by + bh, l.r[1]));
      if (!l.none) lines += '<path d="M' + l.r[0].toFixed(1) + " " + l.r[1].toFixed(1) + "L" + ex.toFixed(1) + " " + ey.toFixed(1) + '" stroke="#16181d" stroke-width=".8"/>';
      lines += (l.r[0] !== l.q[0] || l.r[1] !== l.q[1] ? '<path d="M' + l.r[0].toFixed(1) + " " + l.r[1].toFixed(1) + "L" + l.q[0].toFixed(1) + " " + l.q[1].toFixed(1) + '" stroke="' + c + '" stroke-width="1.2"/><circle cx="' + l.q[0].toFixed(1) + '" cy="' + l.q[1].toFixed(1) + '" r="1.8" fill="' + c + '"/>' : "");
      if (!l.none) boxes += '<g class="wscall" tabindex="0" role="button" aria-label="Callout ' + l.L + ", " + esc(l.item.place || "no place name") + ': drag, or use the arrow keys, to move it" data-k="' + l.item.id + '" transform="translate(' + l.bx.toFixed(1) + "," + l.by.toFixed(1) + ')"><rect width="' + BW + '" height="' + bh + '" fill="#fff" stroke="#16181d" stroke-width=".8"/><rect width="15" height="15" fill="' + c + '"/>' +
        txt(7.5, 11, l.L, ' text-anchor="middle" font-size="10" font-weight="800" fill="#fff"') + txt(19, 11, clip(l.item.place || "Place not named", 26), ' font-size="9.5" font-weight="700" fill="#16181d"') +
        L.wrap(l.item.box || l.item.t, 35, bh === BH ? 2 : 1).map(function (t, k) { return txt(4, 22 + k * 9.7, t, ' font-size="8" fill="#16181d"'); }).join("") + "</g>";
      rings += '<circle cx="' + l.r[0].toFixed(1) + '" cy="' + l.r[1].toFixed(1) + '" r="7.5" fill="#fff" stroke="' + c + '" stroke-width="2.6"/>' + txt(l.r[0], l.r[1] + 3.2, l.L, ' text-anchor="middle" font-size="9" font-weight="800" fill="#16181d"');
    });
    function free(b) { return b[0] >= 2 && b[2] <= MW - 2 && b[1] >= 2 && b[3] <= MH - 2 && !taken.some(function (t) { return b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]; }); }
    var labels = "", caps = (W.OSAP_CAPITALS || {}).caps || {};
    O.names.slice(0, 14).forEach(function (c) { var nm = c.n.toUpperCase(), w = nm.length * 6.4, at = [[0, 0], [0, 26], [0, -26], [0, 50], [-50, 0], [50, 0]]; for (var i = 0; i < at.length; i++) { var x = c.x + at[i][0], y = c.y + at[i][1], b = [x - w / 2, y - 8, x + w / 2, y + 2]; if (free(b)) { taken.push(b); labels += txt(x, y, nm, ' text-anchor="middle" font-size="8.5" letter-spacing="1" fill="#6b7480"'); break; } } });
    ws.ccs.slice(0, 12).forEach(function (cc) { var k = caps[cc]; if (!k) return; var q = F.px(k[1], k[2]), w = k[0].length * 5.2; if (!free([q[0] - 3, q[1] - 3, q[0] + 3, q[1] + 3])) return; [[6, 3], [-6 - w, 3]].some(function (o) { var b = [q[0] + o[0], q[1] - 6, q[0] + o[0] + w, q[1] + 5]; if (!free(b)) return false; taken.push(b); labels += '<rect x="' + (q[0] - 2).toFixed(1) + '" y="' + (q[1] - 2).toFixed(1) + '" width="4" height="4" fill="#16181d"/>' + txt(q[0] + o[0], q[1] + o[1], k[0], ' font-size="9" fill="#16181d" stroke="#fff" stroke-width="2.4" paint-order="stroke"'); return true; }); });
    return { out: out, n: IN.length, svg: '<svg class="dsmap wsmap" viewBox="0 0 ' + MW + " " + MH + '" role="group" aria-label="' + esc("Map of " + pl(IN.length, "place") + " in this sitrep") + '" font-family="system-ui,sans-serif"><rect width="100%" height="100%" fill="#cfdde8"/><path d="' + O.d + '" fill="#f6f4ee" fill-rule="evenodd"/><path d="' + O.l + '" fill="none" stroke="#8a96a0" stroke-width=".8" stroke-linejoin="round"/>' + labels + lines + boxes + rings +
      '<g transform="translate(18,22)"><circle r="13" cy="1" fill="#fff" fill-opacity=".9"/><path d="M0 -10L5 5L0 1.4L-5 5Z" fill="#16181d"/>' + txt(0, 12.5, "N", ' text-anchor="middle" font-size="8.5" font-weight="800" fill="#16181d"') + "</g>" + legend + '<rect x=".4" y=".4" width="' + (MW - 0.8) + '" height="' + (MH - 0.8) + '" fill="none" stroke="#16181d" stroke-width=".8"/></svg>' };
  }

  /* ---------- the page ---------- */
  /* the outlet's name without its language or region; that a government runs it stays */
  var STATE = { ukrinform: 1, tass: 1, "ria novosti": 1, xinhua: 1, irna: 1 };
  function outlet(n) { n = C.dsOutlet(n); var st = /\([^)]*\bstate\b[^)]*\)/i.test(n); n = clip(n.replace(/\s*\([^)]*\)\s*$/, ""), 30); return n + (st || STATE[n.toLowerCase()] ? " (state media)" : ""); }
  function refs(x) {
    var ok = x.srcs.filter(function (s) { return s.ok; }), l = ok.length ? ok : x.srcs;
    return l.map(function (s) { var u = C.safeUrl(s.url), d = s.pub ? new Date(s.pub).getUTCDate() + " " + L.mon(s.pub) + " " + L.hm(s.pub) + "Z" : "", t = esc(outlet(s.src) + (d ? " " + d : ""));
      return (u ? '<a class="dsref" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + t + "</a>" : '<span class="dsref">' + t + " (no link)</span>") + (s.ok ? "" : ' <span class="dstag y">source not opened</span>'); }).join(" · ");
  }
  function cited(text) { return esc(text).replace(/\[(K\d{1,4}(?:\s*[,;]\s*K\d{1,4})*)\]/g, function (m, g) { return '<span class="wsct">[' + g.split(/\s*[,;]\s*/).map(function (r) { return '<a class="dsref" href="#wsl-' + r + '">' + r + "</a>"; }).join(", ") + "]</span>"; }); }
  function bullets(t) { return String(t || "").split(/\n+/).map(function (x) { return x.replace(/^\s*[-•]\s*/, "").trim(); }).filter(Boolean); }
  function page(p, rel) {
    var ws = p.ws, M = mapSvg(ws), LT = C.wsLetters(ws), at = {}, obs = bullets(p.blocks.obs && p.blocks.obs.text), gaps = bullets(p.blocks.gaps.text), tl = C.wsTl(ws), S = C.wsSecs(ws);
    LT.forEach(function (l) { l.ids.forEach(function (i) { at[i] = l.L; }); });
    var ymd = function (d) { var t = Date.parse(d); return isFinite(t) ? C.dayTxt(t) : "No date"; };
    return '<article class="arp rbp dsp wsp"><div class="dsband"><b>AXIOM OSAP · Open-source situation report</b><span>Information only · Situational awareness</span><span>' + esc(p.no) + (rel ? " v" + rel.v : " draft") + "</span></div>" +
      "<h1>" + esc(p.title || "Untitled") + ' <span>· SITREP</span></h1><div class="dsdtg"><b>' + esc(C.dtg(p.asOf)) + "</b> · Period " + esc(C.dtg(ws.from)) + " to " + esc(C.dtg(ws.to)) + "</div>" +
      '<div class="dsbluf"><b>BLUF</b> ' + cited(p.blocks.bluf.text) + "</div>" +
      '<figure class="dsfig">' + M.svg + "<figcaption>" + (ws.cap ? cited(ws.cap) + " " : "") + "Letters match the events below; a ring is where the sources place the event, not a surveyed point." + (M.out ? " " + pl(M.out, "lettered place") + " outside this map." : "") + " Outlines: Natural Earth; no front line is drawn.</figcaption></figure>" +
      (ws.stats.length ? '<div class="dsstats">' + ws.stats.map(function (s) { return '<div class="dsst"><b>' + esc(s.b || "–") + "</b><span>" + cited(s.s) + "</span></div>"; }).join("") + "</div>" : "") +
      "<h2>Key events by area</h2>" + (ws.items.length ? '<div class="wsev">' + S.map(function (s) { return "<section><h3>" + esc(s.name || "Other events") + "</h3><ul>" + s.items.map(function (x) {
        return '<li id="wsl-' + x.id + '">' + (at[x.id] ? '<b class="dsl">' + at[x.id] + "</b> " : "") + (x.side ? '<span class="wsside" style="color:' + color(ws, x.side) + '">' + esc(chip(x.side)) + "</span> " : "") + esc(x.t) + ' <span class="dsn">' + x.id + "</span> " + refs(x) + "</li>"; }).join("") + "</ul></section>"; }).join("") + "</div>" : '<p class="dssub">Key events print here once added.</p>') +
      '<div class="ds2 wsog">' + (obs.length ? "<section><h2>Key observations</h2><ul>" + obs.map(function (o) { return "<li>" + cited(o) + "</li>"; }).join("") + "</ul></section>" : "") + '<section><h2>Gaps</h2><ul class="dsgap">' + (gaps.length ? gaps.map(function (g) { return "<li>" + cited(g) + "</li>"; }).join("") : "<li>The author stated no gaps.</li>") + "</ul></section></div>" +
      (LT.length ? '<h2>Positions on the map</h2><div class="wspos">' + LT.map(function (l) { return "<div><b class=\"dsl\">" + l.L + "</b> " + esc(l.item.place || "Place not named") + '<span class="dsn"> ' + l.la.toFixed(3) + ", " + l.lo.toFixed(3) + " · " + esc(mgrs(l.la, l.lo)) + "</span></div>"; }).join("") + "</div>" : "") +
      (tl.length ? "<h2>Timeline</h2><table class=\"wstl\"><tbody>" + tl.map(function (x, i) { return "<tr><td>" + (i && tl[i - 1].at === x.at ? "" : esc(ymd(x.at))) + "</td><td>" + (x.hm ? esc(x.hm.replace(":", "")) + "Z" : "") + "</td><td>" + esc(x.t) + " " + refs(x) + "</td></tr>"; }).join("") + "</tbody></table>" : "") +
      '<footer class="dsfoot"><b>Sources and method.</b> ' + esc(coverTxt(ws)) + " Every linked source was opened by the analyst unless it is marked. Figures from governments and militaries are their claims. Source times are when each outlet published, in Zulu. Positions are approximate." +
      (rel ? " SHA-256 of this version: " + esc(rel.digest || "not available in this browser") + "." + (rel.override ? " Exported with " + pl(rel.blocks, "check") + " not met; reason given: “" + esc(rel.override) + "”." : "") : "") + ' <a class="dsref" href="https://osap.axiom-intelligence-systems.com/">Built with OSAP</a>.</footer></article>';
  }

  /* ---------- the editor ---------- */
  function readingTxt(id, s) {
    var R = W.OSAP_SOURCE, l = R && R.readings ? R.readings("ws:" + s.url) : []; if (!l.length) return "";
    return '<div class="rbcm">Your reading here: ' + esc(R._t.says(l[l.length - 1])) + (l[l.length - 1].q ? ": “" + esc(clip(l[l.length - 1].q, 220)) + "”" : "") + "</div>";
  }
  function srcsHtml(x) {
    return '<ul class="wssrc">' + x.srcs.map(function (s, i) {
      var nm = "ds.ok." + x.id + "." + i;
      return '<li data-s="' + i + '"><div>' + (C.safeUrl(s.url) ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.src || "Source") + " ↗</a>" : esc(s.src || "Source") + " (no link)") + " · " + esc(s.pub ? C.dtg(s.pub) : "no date") + (s.st ? " · " + esc(s.st) : "") + (s.t0 !== x.t ? '<div class="rbcm">' + esc(clip(s.t0, 160)) + (s.mt ? " (machine translated)" : "") + "</div>" : "") + readingTxt(x.id, s) + "</div>" +
        '<label class="dsck"><input type="checkbox" data-rb="' + nm + '"' + (s.ok ? " checked" : "") + "> I opened it and it says this" + (s.ok ? " <small>" + esc(C.dtg(s.ok)) + "</small>" : "") + "</label>" +
        '<div class="rbrow">' + (C.safeUrl(s.url) ? '<button type="button" class="mini" data-rba="ds-read">Read passages here</button> ' : "") + '<button type="button" class="mini" data-rba="ds-delsrc">Remove source</button></div></li>';
    }).join("") + "</ul>" + (x.srcs.length < C.WS_LIM.srcs ? '<div class="wsadd"><input type="url" data-wsu placeholder="Paste another source’s address" aria-label="Another source’s address for ' + x.id + '"><input type="text" data-wso placeholder="Outlet" aria-label="Its outlet"><button type="button" class="mini" data-rba="ds-url">Add source</button></div>' : "");
  }
  function itemHtml(x, i, ws, L1) {
    var n = ws.items.length, ps = x.la == null ? "" : x.la + ", " + x.lo;
    return '<li class="wsi" data-k="' + x.id + '"><div class="wsih"><b>' + x.id + (L1[x.id] ? " · map " + L1[x.id] : "") + '</b><span class="rbrow"><button type="button" class="mini" data-rba="ds-up"' + (i ? "" : " disabled") + ' aria-label="Move ' + x.id + ' up">↑</button><button type="button" class="mini" data-rba="ds-down"' + (i < n - 1 ? "" : " disabled") + ' aria-label="Move ' + x.id + ' down">↓</button><button type="button" class="mini" data-rba="ds-totl">Copy to timeline</button><button type="button" class="mini" data-rba="ds-del">Remove</button></span></div>' +
      '<textarea data-rb="ds.t.' + x.id + '" rows="3" maxlength="900" aria-label="What happened, ' + x.id + '">' + esc(x.t) + "</textarea>" +
      '<div class="wsg"><label>Area heading<input data-rb="ds.sec.' + x.id + '" list="ws-secs" maxlength="80" value="' + esc(x.sec) + '" placeholder="Kharkiv and the north-east"></label><label>Country or party it concerns<select data-rb="ds.side.' + x.id + '"><option value="">Other or not stated</option>' + ws.sides.map(function (s) { return '<option value="' + esc(s) + '"' + (s === x.side ? " selected" : "") + ">" + esc(sideName(s)) + "</option>"; }).join("") + "</select></label></div>" +
      '<div class="wsg"><label>Position, lat/long or MGRS<input data-rb="ds.pos.' + x.id + '" maxlength="60" value="' + esc(ps) + '" placeholder="50.00, 36.23 or 37U CR 00 30"><small data-ws-pos="' + x.id + '">' + esc(x.la == null ? "No position yet" : mgrs(x.la, x.lo)) + "</small></label><label>Place name on the map<input data-rb=\"ds.place." + x.id + '" maxlength="60" value="' + esc(x.place) + '"><button type="button" class="mini" data-rba="ds-find">Find its position</button></label></div><div class="wsfound" data-ws-found="' + x.id + '"></div>' +
      '<div class="wsg"><label>Callout text, two short lines<input data-rb="ds.box.' + x.id + '" maxlength="90" value="' + esc(x.box || "") + '" placeholder="Blank: the start of the text above"></label><label class="dsck"><input type="checkbox" data-rb="ds.map.' + x.id + '"' + (x.map ? " checked" : "") + "> Show on the map</label></div>" + srcsHtml(x) + "</li>";
  }
  function tlHtml(x) {
    return '<li class="wsi" data-k="' + x.id + '"><div class="wsih"><b>' + x.id + (x.old ? " · from an earlier sitrep" : "") + '</b><button type="button" class="mini" data-rba="ds-del">Remove</button></div><div class="wsg"><label>Day it happened (UTC)<input type="date" data-rb="ds.at.' + x.id + '" value="' + esc(x.at) + '"></label><label>Time, if stated (UTC)<input type="time" data-rb="ds.hm.' + x.id + '" value="' + esc(x.hm) + '"></label></div>' +
      '<textarea data-rb="ds.t.' + x.id + '" rows="2" maxlength="500" aria-label="Timeline text, ' + x.id + '">' + esc(x.t) + "</textarea>" + (x.old ? "<details><summary>" + pl(x.srcs.length, "source") + "</summary>" + srcsHtml(x) + "</details>" : srcsHtml(x)) + "</li>";
  }
  function earlier(p) { return (RB().store().products || []).filter(function (o) { return o.id !== p.id && o.tpl === "weekly" && o.ws.cf === p.ws.cf && o.ws.tl.length && o.created < p.created; })[0] || null; }
  function editor(p) {
    var ws = p.ws, L1 = {}, old = earlier(p); C.wsLetters(ws).forEach(function (l) { l.ids.forEach(function (i) { L1[i] = l.L; }); });
    return '<section class="rbed dsed wsed" aria-label="War sitrep editor"><datalist id="ws-secs">' + C.wsSecs(ws).filter(function (s) { return s.name; }).map(function (s) { return '<option value="' + esc(s.name) + '">'; }).join("") + "</datalist>" +
      '<div class="rbhd"><label class="rbwide">Title<input data-rb="title" value="' + esc(p.title) + '" maxlength="140"></label>' +
      '<label>Period from (UTC)<input type="datetime-local" data-wsp="from" value="' + iso(ws.from) + '"></label><label>to (UTC)<input type="datetime-local" data-wsp="to" value="' + iso(ws.to) + '"></label>' +
      '<label>As of (UTC)<span class="rbrow"><input data-rb="asOf" type="datetime-local" value="' + iso(p.asOf) + '"><button type="button" class="mini" data-rba="now">Now</button></span></label></div>' +
      '<p class="rbcm" data-ws-cover>' + esc(coverTxt(ws)) + "</p>" +
      '<details class="wsd" data-d="pick"' + (OPEN.pick ? " open" : "") + "><summary>1. Pick reports</summary><div class=\"wspick\">" + pickHtml(p) + "</div></details>" +
      '<details class="wsd" data-d="items"' + (OPEN.items ? " open" : "") + "><summary>2. Key events: check, write and place them (" + ws.items.length + ')</summary><p class="rbhint">Open each source and tick it only if it says what your line says. Say who made each claim. Items with the same area heading print together.</p>' + (ws.items.length ? '<ol class="wsil">' + ws.items.map(function (x, i) { return itemHtml(x, i, ws, L1); }).join("") + "</ol>" : '<p class="obs">Add reports from step 1.</p>') + "</details>" +
      '<details class="wsd" data-d="text"' + (OPEN.text ? " open" : "") + '><summary>3. BLUF, figures, observations and gaps</summary><h3>BLUF</h3><textarea data-rb="b.bluf" rows="4" aria-label="BLUF" placeholder="What was reported in this period, and by whom. Cite items like [K1].">' + esc(p.blocks.bluf.text) + "</textarea>" +
      "<h3>Key figures, up to four</h3>" + ws.stats.map(function (s, i) { return '<div class="wsadd" data-n="' + i + '"><input data-rb="ds.nb.' + i + '" maxlength="14" value="' + esc(s.b) + '" aria-label="Figure ' + (i + 1) + '"><input data-rb="ds.ns.' + i + '" maxlength="180" value="' + esc(s.s) + '" placeholder="what it counts and who says so [K1]" aria-label="What figure ' + (i + 1) + ' counts"><button type="button" class="mini" data-rba="ds-delnum">Remove</button></div>'; }).join("") + (ws.stats.length < C.WS_LIM.stats ? '<button type="button" class="mini" data-rba="ds-num">Add a figure</button>' : "") +
      '<h3>Key observations, one a line</h3><textarea data-rb="b.obs" rows="3" aria-label="Key observations" placeholder="What the reports show side by side. No judgments.">' + esc(p.blocks.obs.text) + '</textarea><h3>Gaps, one a line</h3><textarea data-rb="b.gaps" rows="3" aria-label="Gaps">' + esc(p.blocks.gaps.text) + "</textarea></details>" +
      '<details class="wsd" data-d="tl"' + (OPEN.tl ? " open" : "") + "><summary>4. Timeline (" + ws.tl.length + ")</summary>" + (old ? '<button type="button" class="refresh" data-rba="ds-carry">Bring in the timeline from ' + esc(old.no) + " (" + old.ws.tl.length + ")</button>" : '<p class="rbhint">The next sitrep on this conflict can bring this timeline in.</p>') + (ws.tl.length ? '<ol class="wsil">' + C.wsTl(ws).map(tlHtml).join("") + "</ol>" : '<p class="obs">Add reports from step 1, or copy a key event here.</p>') + "</details>" +
      '<h3>5. The page</h3><div class="wsg"><label>Map shows<select data-rb="ds.zoom"><option value="items"' + (ws.zoom === "items" ? " selected" : "") + '>The lettered places, close up</option><option value="wide"' + (ws.zoom === "wide" ? " selected" : "") + '>The lettered places, with more around them</option><option value="area"' + (ws.zoom === "area" ? " selected" : "") + ">The whole conflict area</option></select></label><label>Map caption<input data-rb=\"ds.cap\" maxlength=\"300\" value=\"" + esc(ws.cap) + '"></label></div>' +
      '<p class="rbhint">Drag a callout box to move it, or select it and use the arrow keys. <button type="button" class="mini" data-rba="ds-tidy">Put all boxes back</button></p><p class="rbcm" data-ds-fit aria-live="polite"></p><div class="dsprev" tabindex="0" role="region" aria-label="Preview of the page"></div></section>';
  }
  var OPEN = { pick: true, items: true, text: true, tl: true }, KEEP = null, T0 = 0;
  function item(ws, id) { return ws.items.concat(ws.tl).filter(function (x) { return x.id === id; })[0] || null; }
  function input(k, t, p) {
    var ws = p.ws, m = k.split("."), x = item(ws, m[1]);
    if (k === "zoom") { ws.zoom = t.value; ws.items.forEach(function (i) { i.bx = i.by = null; }); return; }
    if (k === "cap") { ws.cap = t.value.slice(0, 300); return; }
    if (m[0] === "nb" || m[0] === "ns") { var s = ws.stats[+m[1]]; if (s) { s[m[0] === "nb" ? "b" : "s"] = t.value.slice(0, 180); s.auto = false; } return; }
    if (!x) return;
    if (m[0] === "t") { if (x.t !== t.value) x.t = t.value.slice(0, 900); }
    else if (m[0] === "ok") { var sr = x.srcs[+m[2]]; if (sr) sr.ok = t.checked ? Date.now() : null; }
    else if (m[0] === "map") x.map = t.checked;
    else if (m[0] === "pos") {
      var g = t.value.trim() ? W.OSAP_GEO.parse(t.value) : null, e = t.parentNode.querySelector("[data-ws-pos]"); x.bx = x.by = null;
      if (g) { x.la = +g.lat.toFixed(4); x.lo = +g.lon.toFixed(4); if (!x.map) { x.map = true; var cb = D.querySelector('#brief [data-rb="ds.map.' + x.id + '"]'); if (cb) cb.checked = true; } } else { x.la = x.lo = null; }
      if (e) e.textContent = g ? mgrs(x.la, x.lo) : t.value.trim() ? "Not a position OSAP can read yet" : "No position yet";
    }
    else if (/^(sec|side|place|box|at|hm)$/.test(m[0])) x[m[0]] = t.value.slice(0, 90);
  }
  function li(b) { var e = b.closest("[data-k]"); return e && e.getAttribute("data-k"); }
  function click(act, b, p) {
    var ws = p.ws, root = D.getElementById("brief"), x = item(ws, li(b)), c, i; KEEP = root.scrollTop;
    if (act === "again") { P.state = "bad"; load(p); pickDraw(p); return false; }
    if (act === "near") { nearFind(p); return false; }
    if (act === "more") { P.shown += 25; pickDraw(p); return false; }
    if (act === "add" || act === "addtl") {
      c = find(b.closest("[data-c]").getAttribute("data-c")); if (!c) return false;
      var n = C.wsAdd(ws, [c.r], act === "add" ? "" : "tl"); if (!n) { RB().toast("This list is full."); return false; }
      RB().toast(n.id + " added to " + (act === "add" ? "key events" : "the timeline") + ". Open its source, then write the line."); return true;
    }
    if (act === "num") { ws.stats.push({ b: "", s: "" }); return true; }
    if (act === "delnum") { ws.stats.splice(+b.closest("[data-n]").getAttribute("data-n"), 1); return true; }
    if (act === "tidy") { ws.items.forEach(function (o) { o.bx = o.by = null; }); return true; }
    if (act === "carry") { c = earlier(p); if (c) RB().toast(pl(C.wsCarry(ws, c.ws), "line") + " brought in from " + c.no + "."); return true; }
    if (!x) return false;
    if (act === "del") { if (b.getAttribute("data-sure") !== "1" && x.srcs.some(function (s) { return s.ok; })) { b.setAttribute("data-sure", "1"); b.textContent = "Checked already: tap again to remove"; return false; } ws.items = ws.items.filter(function (o) { return o !== x; }); ws.tl = ws.tl.filter(function (o) { return o !== x; }); return true; }
    if (act === "up" || act === "down") { i = ws.items.indexOf(x); ws.items.splice(i, 1); ws.items.splice(i + (act === "up" ? -1 : 1), 0, x); return true; }
    if (act === "totl") { ws.n++; ws.tl.push({ id: "T" + ws.n, t: x.t, at: x.srcs[0] && x.srcs[0].pub ? iso(x.srcs[0].pub).slice(0, 10) : "", hm: "", srcs: JSON.parse(JSON.stringify(x.srcs)) }); RB().toast("Copied to the timeline. Check the day it happened: it starts as the day the source was published."); return true; }
    if (act === "url") {
      var w = b.parentNode, u = C.safeUrl(w.querySelector("[data-wsu]").value.trim()); if (!u) { RB().toast("Paste a full address that starts with https://"); return false; }
      var h = ""; try { h = new URL(u).hostname.replace(/^www\./, ""); } catch (e) {}
      x.srcs.push(C.wsSrc({ t: "", src: w.querySelector("[data-wso]").value.trim() || h, url: u })); return true;
    }
    if (act === "find") { lookup(ws, x); return false; }
    if (act === "at") { x.la = +b.getAttribute("data-la"); x.lo = +b.getAttribute("data-lo"); x.map = true; x.bx = x.by = null; return true; }
    i = b.closest("[data-s]"); i = i ? +i.getAttribute("data-s") : -1; var s = x.srcs[i]; if (!s) return false;
    if (act === "delsrc") { x.srcs.splice(i, 1); return true; }
    if (act === "read") {
      var d = s.pub ? iso(s.pub).slice(0, 10) : iso(Date.now()).slice(0, 10), rows = [s.t0, x.t].filter(function (t, k, a) { return t && a.indexOf(t) === k; }).map(function (t) { return [0, 0, 0, 0, 0, t]; });
      source().then(function (S) { S.open({ key: "ws:" + s.url, title: s.t0 || x.t, rows: rows, u: s.url, d0: d, d: d }); }, function (e) { RB().toast(e.message); }); return false;
    }
    return false;
  }
  /* the map search's own place indexes (assets/osap-search.js). Only the place name is sent, never the line or its sources */
  function lookup(ws, x) {
    var box = D.querySelector('#brief [data-ws-found="' + x.id + '"]'), q = String(x.place || "").trim(); if (!box) return;
    if (q.length < 2) { box.innerHTML = '<p class="rbcm">Type the place name first.</p>'; return; }
    box.innerHTML = '<p class="rbcm" role="status">Looking…</p>';
    (W.OSAP_SEARCH ? Promise.resolve() : script("assets/osap-search.js")).then(function () { return W.OSAP_SEARCH.find(q); }).then(function (l) {
      var names = ws.ccs.map(function (c) { return String(ccName(c)).toLowerCase(); });
      l = l.map(function (r) { return { r: r, k: names.some(function (n) { return n && String(r.sub).toLowerCase().indexOf(n) >= 0; }) ? 0 : 1 }; }).sort(function (a, b) { return a.k - b.k; }).slice(0, 6);
      box.innerHTML = l.length ? '<p class="rbcm">Pick the one the source means. A town’s point is its center.</p>' + l.map(function (o) { var r = o.r; return '<button type="button" class="mini" data-rba="ds-at" data-la="' + (+r.lat).toFixed(4) + '" data-lo="' + (+r.lon).toFixed(4) + '">' + esc([r.name, r.sub].filter(Boolean).join(", ")) + "</button> "; }).join("") : '<p class="rbcm">The place index does not know that name. Try another spelling, or type the position.</p>';
    }).catch(function () { box.innerHTML = '<p class="rbcm">The place index could not be reached. Type the position instead.</p>'; });
  }
  function page1(p) {
    var el = D.getElementById("brief"), box = el && el.querySelector(".wsed .dsprev"), fit = el && el.querySelector("[data-ds-fit]"); if (!box) return;
    box.innerHTML = page(p, null); var f = box.firstChild.offsetHeight / L.PAGE_H, n = Math.max(1, Math.ceil(f));
    if (fit) fit.textContent = "About " + pl(n, "page") + " (" + f.toFixed(1) + ").";
    if (p.ws.pages !== n) { p.ws.pages = n; RB().refreshQc(); }
  }
  var LAST = "";
  function after(el, p) {
    if (LAST !== p.id) { LAST = p.id; KEEP = null; }
    wire(el); page1(p); load(p); if (P.state === "busy") pickDraw(p);
    if (KEEP != null) { el.scrollTop = KEEP; KEEP = null; }
  }
  function changed(el, p) { RB().refreshQc(); clearTimeout(T0); T0 = setTimeout(function () { page1(p); }, 300); }

  /* the picker's own fields, the period and the callout boxes */
  function cur() { var p = RB() && RB().isOpen() && RB().current(); return p && p.tpl === "weekly" ? p : null; }
  function wire(el) {
    if (el.__ws) return; el.__ws = 1; var qT = 0, drag = null;
    el.addEventListener("toggle", function (e) { var k = e.target.getAttribute && e.target.getAttribute("data-d"); if (k && cur()) OPEN[k] = e.target.open; }, true);
    el.addEventListener("input", function (e) { if (e.target.getAttribute("data-wsp") !== "q") return; clearTimeout(qT); qT = setTimeout(function () {
      var p = cur(); if (!p) return; P.q = e.target.value; P.shown = 25; pickDraw(p); var q = el.querySelector('[data-wsp="q"]'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }, 350); });
    el.addEventListener("change", function (e) {
      var k = e.target.getAttribute("data-wsp"), p = cur(), v = e.target.value; if (!k || !p || k === "q") return;
      if (k === "from" || k === "to") {
        var ms = Date.parse(v + "Z"); if (!isFinite(ms)) return; var f = k === "from" ? ms : p.ws.from, t = k === "to" ? ms : p.ws.to;
        if (t - f > C.WS_LIM.days * DAY) { RB().toast("The period can be " + C.WS_LIM.days + " days at most."); e.target.value = iso(p.ws[k]); return; }
        p.ws[k] = ms; RB().touch(p); RB().refreshQc(); if (t > f) { load(p); pickDraw(p); } page1(p); return;
      }
      if (k === "into") {
        var c = find(e.target.closest("[data-c]").getAttribute("data-c")), x = item(p.ws, v); if (!c || !x) return;
        if (x.srcs.some(function (s) { return s.url && s.url === c.r.url; })) RB().toast("It is already a source of " + v + "."); else if (x.srcs.length >= C.WS_LIM.srcs) RB().toast(v + " has " + C.WS_LIM.srcs + " sources already."); else { x.srcs.push(C.wsSrc(c.r)); RB().touch(p); KEEP = el.scrollTop; RB().redraw(); RB().toast("Added as a source of " + v + "."); return; }
        e.target.value = ""; return;
      }
      P[k] = v; P.shown = 25; pickDraw(p);
    });
    function place(p, id, x, y) { var i = item(p.ws, id); if (!i) return; i.bx = Math.round(Math.max(2, Math.min(MW - BW - 2, x))); i.by = Math.round(Math.max(2, Math.min(MH - BH - 2, y))); RB().touch(p); var f = el.querySelector(".wsed .dsfig svg"), t = D.createElement("div"); t.innerHTML = mapSvg(p.ws).svg; f.replaceWith(t.firstChild); }
    function spot(g) { var m = /translate\(([-\d.]+),([-\d.]+)\)/.exec(g.getAttribute("transform")); return [+m[1], +m[2]]; }
    el.addEventListener("pointerdown", function (e) { var g = e.target.closest && e.target.closest(".wsed .wscall"); if (!g || !cur()) return; var r = g.ownerSVGElement.getBoundingClientRect(), s = spot(g); drag = { id: g.getAttribute("data-k"), k: MW / r.width, x: e.clientX, y: e.clientY, s: s }; e.preventDefault(); });
    D.addEventListener("pointermove", function (e) { var p = drag && cur(); if (!p) return; place(p, drag.id, drag.s[0] + (e.clientX - drag.x) * drag.k, drag.s[1] + (e.clientY - drag.y) * drag.k); });
    ["pointerup", "pointercancel"].forEach(function (n) { D.addEventListener(n, function () { drag = null; }); });
    el.addEventListener("keydown", function (e) {
      var g = e.target.closest && e.target.closest(".wsed .wscall"), d = { ArrowLeft: [-6, 0], ArrowRight: [6, 0], ArrowUp: [0, -6], ArrowDown: [0, 6] }[e.key], p = cur(); if (!g || !d || !p) return;
      e.preventDefault(); var s = spot(g), id = g.getAttribute("data-k"); place(p, id, s[0] + d[0], s[1] + d[1]); var n = el.querySelector('.wsed .wscall[data-k="' + id + '"]'); if (n) n.focus();
    });
    D.addEventListener("osap-source", function () { var p = cur(); if (p) { KEEP = el.scrollTop; RB().redraw(); } });
  }

  /* ---------- from the tab to a draft ---------- */
  function start(c, d) {
    var R = RB(); if (!R || !R.planOk()) return false;
    var now = Date.now(), to = Math.floor(now / 6e4) * 6e4, from = to - 7 * DAY;
    return R.addDraft("weekly", { title: (d.name || c.name) + ", week to " + C.dayTxt(to), aoi: d.name || c.name }, function (p, all) {
      /* the next sitrep starts where the last one on this conflict stopped, when that is within the limit */
      var last = all.filter(function (o) { return o.tpl === "weekly" && o.ws.cf === c.id && o.releases.length; })[0];
      if (last && last.ws.to < to && to - last.ws.to <= C.WS_LIM.days * DAY) from = last.ws.to;
      p.asOf = to; p.ws = C.newWs({ cf: c.id, name: d.short || d.name || c.name, ccs: d.countries || [], sides: d.parties || [], bounds: d.bounds || null, from: from, to: to }, now);
      p.blocks.obs = C.block("");
      p.ws.stats = [{ b: "–", s: "reports on OSAP’s " + p.ws.name + " tab in this period, each outlet’s or account’s own, unverified", auto: true }];
      OPEN = { pick: true, items: true, text: true, tl: true };
    });
  }
  (W.OSAP_CF_HOOKS = W.OSAP_CF_HOOKS || []).push({ render: function (c, d, rail) {
    if (!d || d.auto) return; var reps = rail.querySelector("#cf-reps h3"); if (!reps || rail.querySelector("[data-wssit]")) return;
    var b = D.createElement("button"); b.type = "button"; b.className = "refresh"; b.setAttribute("data-wssit", "1"); b.textContent = "Make sitrep"; b.title = "Pick reports, check their sources, place them on a map and export a PDF";
    b.addEventListener("click", function () { start(c, d); }); var w = D.createElement("p"); w.appendChild(b); reps.parentNode.insertBefore(w, reps.nextSibling);
  }, clear: function () {} });

  var css = D.createElement("style");
  css.textContent = ".wsed .wsd{border-top:1px solid var(--line,#c9d3dd);padding:4px 0}.wsed .wsd>summary{min-height:40px;padding:10px 0;box-sizing:border-box;font-weight:700;cursor:pointer}.wsf,.wsg{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px;margin:4px 0}.wsed label{font-size:12.5px;min-width:0}.wsf input,.wsf select,.wsg input:not([type=checkbox]),.wsg select{display:block;width:100%;box-sizing:border-box;min-height:36px}" +
    ".wsl,.wsil,.wssrc{list-style:none;margin:4px 0;padding:0}.wsl>li{display:grid;grid-template-columns:34px minmax(0,1fr);gap:8px;padding:8px 0;border-top:1px solid var(--line,#c9d3dd)}.wsn{font-size:16px;font-weight:700;text-align:center}.wsc1{overflow-wrap:anywhere;font-size:13.5px}.wsc1 a{color:inherit}.wsm{margin:6px 0 6px 10px}.wst{font-size:11px;border:1px solid var(--line,#c9d3dd);border-radius:3px;padding:0 4px}.wsl details summary{font-size:12.5px;min-height:30px;padding:5px 0;box-sizing:border-box;cursor:pointer}.wspick{max-height:70vh;overflow:auto;overscroll-behavior:contain;border:1px solid var(--line,#c9d3dd);border-radius:6px;padding:6px 10px}.wsx{max-width:190px;min-height:30px;font-size:12.5px}" +
    ".wsi{border:1px solid var(--line,#c9d3dd);border-radius:6px;padding:8px 10px;margin:8px 0}.wsih{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:4px}.wssrc li{border-top:1px dashed var(--line,#c9d3dd);padding:6px 0;font-size:13px;overflow-wrap:anywhere}.wsed .dsck input[type=checkbox]{width:20px;height:20px}.wsadd{display:flex;gap:6px;flex-wrap:wrap;margin:4px 0}.wsadd input{flex:1 1 90px;min-width:0;min-height:36px}.wsadd input[data-rb^='ds.ns'],.wsadd input[type=url]{flex:4 1 200px}" +
    ".wsed button:not(.refresh){min-height:30px;padding:3px 9px;font:inherit;font-size:13px;border:1px solid var(--line,#c9d3dd);border-radius:5px;background:var(--surface);color:inherit;cursor:pointer}.wsed button:disabled{opacity:.45;cursor:default}@media (max-width:760px){.wsed button:not(.refresh){min-height:40px;padding:6px 11px}}" +
    ".wsed .wscall{cursor:move;touch-action:none}.wsed .wscall:focus{outline:2px solid #1d5a86}" +
    ".dsp.wsp{font-size:9.6px;line-height:1.28}.dsp.wsp ul{padding-left:12px}.dsp.wsp li{margin-bottom:2.5px}.dsp.wsp a.dsref{font-size:8.3px}.dsp .wsev{columns:2;column-gap:16px}.dsp .wsev h3{font-size:10.5px;margin:0 0 2px;color:#16181d;break-after:avoid}.dsp .wsev section{margin:0 0 5px}.dsp .wsside{font-weight:800;font-size:8.5px}.dsp .wsct{white-space:nowrap}.dsp .wsog{grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}.dsp .wspos{columns:3;column-gap:12px;font-size:9px}.dsp .wspos div{break-inside:avoid;margin:0 0 2px}.dsp .wspos .dsn{display:block;margin-top:1.5px}" +
    ".dsp .wspos{break-inside:avoid;page-break-inside:avoid}.dsp .wstl{width:100%;table-layout:fixed;border-collapse:collapse}.rbp.dsp .wstl td{font-size:9.6px!important;white-space:normal;vertical-align:top;padding:2px 6px 2px 0;border-top:.6px solid #dde3e8;text-align:left;overflow-wrap:anywhere}.rbp.dsp .wstl td:first-child{white-space:nowrap;width:70px;font-weight:700}.rbp.dsp .wstl td:nth-child(2){white-space:nowrap;width:34px;color:#5a6270}.dsp .wstl tr{break-inside:avoid;page-break-inside:avoid}.dsp h2{break-after:avoid;page-break-after:avoid}";
  D.head.appendChild(css);
  W.OSAP_WKSIT = { start: start, editor: editor, page: page, input: input, click: click, after: after, changed: changed, _mapSvg: mapSvg, _pick: P };
})();
