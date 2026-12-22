/* AXIOM OSAP: readable sources for a story behind a subscription (owner 2026-12-22: a search for the Red Cross headquarters sale
   gave one Washington Post link he could not read, while other outlets carried the story). Used by news search on Today
   (assets/osap-news.js), Top stories (assets/osap-today.js) and Story coverage (assets/osap-coverage.js). Three parts, all read-only and all worked out on this device from headlines already loaded:
   - gated(url): true when the link is on a site known to ask most readers for a subscription. It goes by the link's site, not the
     outlet's name, so a Washington Post story republished on MSN is not marked. Many of these sites let a few articles through,
     so the app says "may need a subscription", never "locked". A site missing from the list is simply not marked.
   - matcher(): finds headlines on other sites that look like the same story: published within HOURS of it, sharing at least NEED
     telling words, and enough of the wording once common words count for little. It compares headline words only, so a story told
     in other words is missed and a near neighbor can slip in: the app says "looks like the same story", and an analyst decides.
   - openRow(): for a story OSAP has already grouped, the closest headline on a site not marked.
   Nothing here gets round a subscription: it only points to other outlets' own open pages. */
(function (root) {
  "use strict";
  var GATED = ("washingtonpost.com nytimes.com wsj.com barrons.com ft.com bloomberg.com economist.com theatlantic.com newyorker.com wired.com " +
    "foreignaffairs.com foreignpolicy.com bostonglobe.com latimes.com chicagotribune.com inquirer.com startribune.com dallasnews.com " +
    "houstonchronicle.com sfchronicle.com seattletimes.com ajc.com baltimoresun.com thebaltimorebanner.com stltoday.com " +
    "thetimes.com thetimes.co.uk telegraph.co.uk theaustralian.com.au smh.com.au theage.com.au watoday.com.au brisbanetimes.com.au afr.com theglobeandmail.com " +
    "haaretz.com scmp.com asia.nikkei.com nikkei.com caixinglobal.com theinformation.com puck.news statnews.com " +
    "lemonde.fr lefigaro.fr mediapart.fr liberation.fr lesechos.fr spiegel.de faz.net zeit.de sueddeutsche.de handelsblatt.com nzz.ch letemps.ch").split(" ");
  var SET = {}; GATED.forEach(function (d) { SET[d] = 1; });
  function host(u) { var m = /^https?:\/\/([^\/?#:]+)/i.exec(String(u || "")); return m ? m[1].toLowerCase().replace(/^www\./, "") : ""; }
  function gated(u) {
    var p = host(u).split(".");
    for (; p.length > 1; p.shift()) if (SET[p.join(".")]) return true;
    return false;
  }

  /* words that say nothing about which story it is */
  var STOP = {}; ("the and for with from that this into over after before about amid than then they them their there have has had was were will would " +
    "could should been being are not but its his her him she you your our who what when where why how says said say saying new more most " +
    "year years day days week today report reports reported media news watch video live update updates latest breaking exclusive " +
    "first one two three out off all can may just also now under against between while during via per").split(" ").forEach(function (w) { STOP[w] = 1; });
  var SPLIT; try { SPLIT = new RegExp("[^\\p{L}\\p{N}]+", "u"); } catch (e) { SPLIT = /[\s.,:;!?"'()\[\]{}|\/\\_\-\u2010-\u2015\u2018-\u201f]+/; }
  /* sells, selling, sell -> sell: just enough for headline English */
  function stem(w) {
    if (w.length > 5 && /ing$/.test(w)) w = w.slice(0, -3); else if (w.length > 4 && /ed$/.test(w)) w = w.slice(0, -2);
    else if (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) w = w.slice(0, -1);
    return w;
  }
  function words(title) {
    var out = [], seen = {}, a = String(title || "").toLowerCase().replace(/[\u2019']s\b/g, "").split(SPLIT);
    for (var i = 0; i < a.length; i++) {
      if (a[i].length < 3 || STOP[a[i]]) continue;
      var w = stem(a[i]); if (!seen["$" + w]) { seen["$" + w] = 1; out.push(w); }
    }
    return out;
  }

  /* SHARE was set on the index of 19-22 Dec 2026: at 0.43 a college sports bill began to match a chip export bill ("Congress ...,
     sending it to Trump"); at 0.44 no such pair was left among the 95 U.S. subscription headlines read by eye */
  var HOURS = 48, NEED = 4, SHARE = 0.44;
  /* targets: [{ id, title, link, ms }]. scan(row, title, link, ms) once per loaded headline, then found(id) -> rows, best first. */
  function matcher(targets) {
    var T = {}, byWord = Object.create(null), df = Object.create(null), n = 0;
    targets.forEach(function (t) {
      var ws = words(t.title); if (ws.length < NEED || !isFinite(t.ms)) return;
      T[t.id] = { t: t, w: ws, host: host(t.link), hits: [] };
      ws.forEach(function (w) { (byWord[w] = byWord[w] || []).push(t.id); df[w] = 0; });
    });
    function scan(row, title, link, ms) {
      var ws = words(title), c = null; n++;
      for (var i = 0; i < ws.length; i++) {
        var l = byWord[ws[i]]; if (!l) continue;
        df[ws[i]]++; c = c || {};
        for (var k = 0; k < l.length; k++) (c[l[k]] = c[l[k]] || []).push(ws[i]);
      }
      if (!c) return;
      for (var id in c) {
        var x = T[id]; if (c[id].length < NEED || !(Math.abs(ms - x.t.ms) <= HOURS * 36e5)) continue;
        if (gated(link) || host(link) === x.host) continue;
        x.hits.push({ row: row, w: c[id], n: ws.length, link: link, ms: ms });
      }
    }
    function found(id) {
      var x = T[id]; if (!x) return [];
      /* a word in few headlines says more about the story than one in many */
      var wt = function (w) { return Math.log((n + 1) / ((df[w] || 0) + 1)); }, all = 0, seen = {};
      x.w.forEach(function (w) { all += wt(w); });
      return x.hits.map(function (h) { var s = 0; h.w.forEach(function (w) { s += wt(w); }); return { row: h.row, link: h.link, ms: h.ms, s: all ? s / all : 0 }; })
        .filter(function (h) { return h.s >= SHARE; })
        .sort(function (a, b) { return b.s - a.s || b.ms - a.ms; })
        .filter(function (h) { var k = host(h.link); if (seen[k]) return false; seen[k] = 1; return true; });   /* one line per site */
    }
    return { scan: scan, found: found, size: function () { return Object.keys(T).length; } };
  }
  /* One story already grouped by OSAP (Story coverage, Go deeper): its rows are [outlet, kind, home, country, date, link, headline,
     machine translated]. For a lead link that is gated, the row on another site whose headline is closest to the lead's: English
     before machine translated, then other outlets before state media, then most shared words. A row sharing fewer than PAIR telling
     words is not offered: a group can hold a neighboring report. */
  var PAIR = 3;
  function openRow(rows, link, title) {
    if (!gated(link)) return null;
    var w = {}, best = null; words(title).forEach(function (x) { w["$" + x] = 1; });
    (rows || []).forEach(function (r) {
      if (!r || !/^https?:\/\//i.test(String(r[5] || "")) || gated(r[5]) || host(r[5]) === host(link)) return;
      var n = words(r[6]).filter(function (x) { return w["$" + x]; }).length; if (n < PAIR) return;
      var s = (r[7] ? 0 : 1000) + (r[1] === "state" ? 0 : 100) + n;
      if (!best || s > best.s) best = { s: s, r: r };
    });
    return best && best.r;
  }
  root.OSAP_READABLE = { gated: gated, openRow: openRow, matcher: matcher, words: words, host: host, HOURS: HOURS };
})(typeof window !== "undefined" ? window : globalThis);
