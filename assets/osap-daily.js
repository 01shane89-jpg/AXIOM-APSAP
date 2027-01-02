/* AXIOM OSAP: daily country summary.
   Self-contained block loaded before assets/osap-today.js, which mounts it at the top of Today (window.OSAP_DAILYQ.mount).
   Shows the summary the refresh job builds once a day for the open country (data/live/daily/<cc>.js, written by
   tools/refresh_daily.mjs): top lines (a BLUF when an AI draft exists), key events of the last 24 hours with every source link,
   and what to watch. Aimed at analysts and security teams: news filtered to security, conflict, crime, unrest,
   disasters, infrastructure, health threats and politics.
   - Nothing here is an assessment. Events are the outlets' own headlines; government and state-media lines are marked as claims.
   - "Automatic" summaries are built by rules with no AI. An AI draft carries the small "AI generated" tag (full wording in its
     tooltip) and every sentence cites numbered sources; each number links to the original.
   - Print gives a one-page summary with every source link and the summary's SHA-256 fingerprint.
   - The file is fetched only when Today is shown for the country; the last 7 days are kept and can be picked.
   - World ("ww") has one too (tools/daily_lib.mjs buildWorld): the most reported stories of every country, each event naming
     the country it is filed under, and the busiest conflict tabs under What to watch.
   - One tap (Reports > Daily brief, PDF; window.OSAP_DAILYQ.brief()): the latest summary of the open country goes straight to
     Export PDF, without opening Today. A key event whose source has a report digest (data/live/digest.js, an AI draft written on the
     Actions runner from the article, which is never stored) carries that digest's one-line "what", tagged AI generated. */
(function () {
  "use strict";
  var D = document, W = window, CC = "", NAME = "", el = null, sel = 0, state = 0, kevOpen = null;
  /* An old summary is never shown as current (owner 2026-12-10: Today on his phone showed the US summary "24 hours to 27 Nov"
     on 10 Dec while the site's copy was a day old). A latest day older than STALE_H is asked for once more straight from the
     network (?fresh=1: the service worker waits for it and keeps it), and while it is still old Today says so, how old, and why. */
  var STALE_H = 30, fresh = 0; /* fresh: 0 not asked, 1 asking, 2 got an answer, 3 the network copy could not be loaded */
  var FROM = { conflict: "Conflict tab", flashpoint: "Flashpoint", warning: "Official warning", advisory: "Government advisory", brief: "Country brief", ai: "AI generated" };
  /* AI lines sometimes repeat their citations in the sentence, "(1,2,3)" or "(The Nation Thailand, 2026-11-16T11:28)", next to the
     numbered source links the page already shows. The same rule as tools/daily_lib.mjs stripInlineCites: only a parenthesis made
     wholly of source numbers or of "outlet, ISO time" pairs, closing a clause, is dropped; other bracketed words stay. */
  function ct(t) {
    return String(t == null ? "" : t).replace(/\s*\(\s*\d{1,3}(?:\s*[,;]\s*\d{1,3})*\s*\)(?=\s*[.;,:]|\s*$)/g, "")
      .replace(/\s*\((?:[^();]{1,80}?,\s*\d{4}-\d\d-\d\dT\d\d:\d\dZ?\s*;?\s*)+\)(?=\s*[.;,:]|\s*$)/g, "")
      .replace(/\s+([.,;:])/g, "$1").replace(/\s{2,}/g, " ").trim();
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function when(s, date) {
    var T = W.OSAP_TIME; if (!T) return String(s || "");
    var ms = T.parseT(String(s || "").replace(/Z$/, ""));
    return isFinite(ms) ? T.dualT(ms, { date: date !== false }) : String(s || "");
  }
  /* An AI line may not call a report confirmed or verified on its own authority: many outlets repeating a report is not confirmation.
     The same rule as tools/daily_lib.mjs dropOverclaims, for summaries built before that check: such a line stays only when a headline
     it cites uses the word itself; an AI summary left with no top line shows its rules top lines. */
  var CONFIRM = /\b(?:confirm(?:s|ed|ing|ation)?|verif(?:y|ies|ied|ying|ication)|proven|proves|undoubtedly|definitively|beyond doubt)\b/i;
  function noOverclaim(d) {
    if (!d || d.method !== "ai" || d._oc) return d;
    var keep = function (p) {
      if (!p || !CONFIRM.test(String(p.text || ""))) return true;
      return (p.refs || []).some(function (n) { var r = (d.refs || []).filter(function (x) { return x && x.n === n; })[0]; return !!r && (CONFIRM.test(String(r.title || "")) || CONFIRM.test(String(r.orig || ""))); });
    };
    d._oc = 1; d.bluf = (d.bluf || []).filter(keep); d.ai_watch = (d.ai_watch || []).filter(keep);
    if (!d.bluf.length) { d.bluf = d.rules_bluf || []; d.method = "rules"; }
    return d;
  }
  function stampMs(s) { var t = Date.parse(String(s || "").replace(/^(\d{4}-\d\d-\d\dT\d\d:\d\d)Z$/, "$1:00Z")); return isFinite(t) ? t : null; }
  /* hours since the end of the newest day's window, or null when it is not old (or there is nothing to judge) */
  function staleH() {
    var x = W.OSAP_DAILY && W.OSAP_DAILY[CC], d0 = x && x.days && x.days[0], t = d0 && d0.window && stampMs(d0.window.to);
    if (!t) return null;
    var h = (Date.now() - t) / 36e5;
    return h > STALE_H ? h : null;
  }
  function ageText(h) { var d = Math.floor(h / 24); return d >= 2 ? d + " days" : Math.round(h) + " hours"; }
  function staleHtml(h) {
    var why = fresh === 1 ? "Checking for a newer one…" :
      fresh === 3 ? "A newer one could not be loaded on this device: no connection, or the sign-in ran out. Showing the copy saved on this device." :
      /* the network copy loaded but is as old: the site's copy is old too, or (no signal) the service worker gave the saved one */
      "No newer summary for " + esc(NAME) + " has reached this device.";
    return '<p class="dlstale" role="status"><b>Out of date:</b> the latest summary here ended ' + ageText(h) + " ago. " + why +
      (fresh === 1 ? "" : ' <button type="button" class="refresh" data-dlfresh>Try again</button>') + "</p>";
  }
  /* the network copy, past any saved one: replaces OSAP_DAILY[CC] when it loads */
  function loadFresh() {
    if (fresh === 1 || !CC) return;
    fresh = 1; render();
    var cc = CC, s = D.createElement("script");
    s.src = "data/live/daily/" + encodeURIComponent(cc) + ".js?fresh=1&t=" + Date.now();
    s.onload = function () { if (cc === CC) { fresh = 2; render(); } };
    s.onerror = function () { if (cc === CC) { fresh = 3; render(); } };
    D.head.appendChild(s);
  }
  function day() { var d = W.OSAP_DAILY && W.OSAP_DAILY[CC]; return noOverclaim(d && d.days && d.days[sel] || null); }
  /* the first report digest (assets/osap-digest.js's file) among an event's sources; only read once that file is loaded */
  var DG_FILE = "data/live/digest.js", dgState = 0, dgWait = [];
  function dgLoad(cb) {
    if (W.OSAP_DIGEST || dgState === 2) return cb && cb();
    if (cb) dgWait.push(cb); if (dgState) return; dgState = 1;
    var s = D.createElement("script"); s.src = DG_FILE + "?t=" + Math.floor(Date.now() / 6e5);
    s.onload = s.onerror = function () { dgState = 2; var l = dgWait; dgWait = []; l.forEach(function (f) { try { f(); } catch (e) {} }); render(); };
    D.head.appendChild(s);
  }
  /* an event gathers reports from different hours, so the digest of one of them can hold an older toll: "one dead" printed under a
     headline saying five (Indonesia, found 2027-01-01). When the headline counts deaths and the digest speaks of deaths without that
     count, the digest is left out and the next source's digest is tried. The headline stays as the outlet wrote it. */
  var UNIT = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" "), TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
  function figs(t) {
    return String(t || "").toLowerCase().replace(/(\d),(?=\d{3}\b)/g, "$1")
      .replace(new RegExp("\\b(" + TENS.join("|") + ")(?:[- ](" + UNIT.slice(0, 9).join("|") + "))?\\b", "g"), function (m, a, b) { return String((TENS.indexOf(a) + 2) * 10 + (b ? UNIT.indexOf(b) + 1 : 0)); })
      .replace(new RegExp("\\b(" + UNIT.join("|") + ")\\b", "g"), function (m, a) { return String(UNIT.indexOf(a) + 1); });
  }
  function tolls(t) {
    var s = figs(t), out = [], m, no = "(?![\\d.,]*\\d|[- ]?(?:years?|months?|weeks?|days?|hours?|minutes?|km|percent|january|february|march|april|may|june|july|august|september|october|november|december)\\b|%)";
    var R = [new RegExp("\\b(\\d+)" + no + "(?:\\s+(?!and\\b|injured\\b|wounded\\b|hurt\\b|missing\\b)[a-z'-]+){0,4}\\s+(?:dead|die[sd]?|killed|deaths|fatalit(?:y|ies)|perish(?:ed)?|martyred|los[et] their li(?:fe|ves))\\b", "g"),
      new RegExp("\\bclaim(?:s|ed|ing)?\\s+(?:at least |more than |over |nearly |about )?(\\d+)\\s+li(?:fe|ves)\\b", "g"),
      /* a count that moved: "Victims of Flood in Parigi Moutong Rise to 5", "Death toll from storms, floods in Paraguay rises to 28".
         "Victims" can also be the hurt, the cheated or the moved, so a headline that says so gives no count of deaths. */
      new RegExp("(?<!\\b(?:injur(?:y|ed)|wounded|casualty|road|scams?|fraud|fireworks) )\\b(?:toll|dead|deaths|fatalities|martyrs|victims)\\b(?:(?!\\b(?:injur\\w*|wounded|hurt|sick|cases|scams?|fraud|evacu\\w*|displaced|relief|rates?)\\b)[^.;|]){0,100}?\\s(?:rise[sn]?|rose|rising|climb(?:s|ed|ing)?|grow[sn]?|grew|increase[sd]?|jump(?:s|ed)?|surge[sd]?|up|reach(?:es|ed)?|hits?|pass(?:es|ed)|exceed(?:s|ed)?|tops?|stands)\\s+(?:to |at |past )?(?:at least |more than |over |nearly |about )?(\\d+)" + no, "g"),
      new RegExp("\\b(?:kill(?:s|ed|ing)?|claim(?:s|ed)|death toll(?:\\s+[a-z]+){0,4})\\s+(?:at least |more than |over |nearly |about |up to |to )?(\\d+)" + no, "g")];
    R.forEach(function (r) { while ((m = r.exec(s))) if (!/^(19|20)\d\d$/.test(m[1])) out.push(+m[1]); });
    return out;
  }
  function tollClash(head, text) {
    var h = tolls(head); if (!h.length || !/\b(dead|die[sd]?|dying|deaths?|fatal\w*|kill\w*)\b/i.test(text)) return false;
    var n = (figs(text).match(/\d+/g) || []).map(Number);
    return !h.some(function (x) { return n.indexOf(x) >= 0; });
  }
  function digestOf(e, d) {
    var G = W.OSAP_DIGEST && W.OSAP_DIGEST.items; if (!G) return null;
    for (var i = 0; i < (e.refs || []).length; i++) { var r = d.refs[e.refs[i] - 1], g = r && G[r.url]; if (g && g.what && !tollClash(e.text, g.what)) return { g: g, n: e.refs[i], label: W.OSAP_DIGEST.label }; }
    return null;
  }
  function dgTitle(x) { return (x.label || "Draft, AI-generated, not analyst-approved") + ". Digest of source [" + x.n + "] by " + (x.g.model || "an open model") + "; the article itself is not stored."; }

  /* own class, not .tdday: osap-today.js styles .tdday as a centred weather-day tile, which squeezed the whole summary into a narrow
     centred column on a wide screen (owner 2026-10-05) */
  var CSS = ".dlstale{margin:8px 0;padding:8px 10px;border:1px solid #b45309;border-left-width:4px;border-radius:4px;background:rgba(180,83,9,.12);font-size:14px;line-height:1.4}.dlstale b{color:inherit}.dlstale .refresh{margin-left:4px}.tddaily.dlold .dlbluf{opacity:.7}" +
    ".tddaily{grid-column:1/-1;text-align:left}.tddaily .dlhead{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:baseline}.tddaily h2{margin:0}" +
    ".dlsub{font-size:12px;color:var(--muted)}.dlbluf{margin:8px 0 4px;padding:8px 10px;border-left:3px solid var(--accent,#1f5f99);background:var(--surface2,rgba(127,127,127,.07));border-radius:4px}" +
    ".dlbluf p{margin:0 0 4px;font-size:14.5px;line-height:1.45}.dlbluf p:last-child{margin:0}.dllbl{font:700 11px/1.4 inherit;letter-spacing:.05em;text-transform:uppercase;color:var(--muted);margin:0 0 3px}.dlkev summary{cursor:pointer;min-height:28px}.dlkev[open] summary{margin-bottom:4px}" +
    ".dlcols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;margin-top:8px}@media (max-width:760px){.dlcols{grid-template-columns:1fr}}" +
      /* Key events folded: its column shrinks to the heading, so What to watch fills the width instead of leaving half blank */
      "@media (min-width:761px){.dlcols:has(>div>details.dlkev:not([open])){grid-template-columns:max-content minmax(0,1fr)}}" +
    ".dlev,.dlw{list-style:none;margin:0;padding:0}.dlev li,.dlw li{padding:6px 0;border-top:1px solid var(--line-soft,var(--line));font-size:13.5px;line-height:1.4;overflow-wrap:anywhere}" +
    ".dlev li:first-child,.dlw li:first-child{border-top:0}.dlev b{font-weight:600}.dldg{display:block;font-size:12.5px;margin-top:2px}.dlmeta{display:block;font-size:12px;color:var(--muted)}" +
    ".dlref{font-size:11px;font-weight:600;text-decoration:none;margin-left:2px;vertical-align:1px}.dlref:hover{text-decoration:underline}" +
    /* on a touch screen the [1] [2] source links were 14 x 15 px tap targets (UI review 22 Nov 2026): padding makes each at least
       24 x 24 px (WCAG 2.2 target size) without changing the line height; the gap between neighbours grows a little */
    "@media (pointer:coarse){a.dlref{display:inline-block;min-width:24px;min-height:24px;padding:4px 1px;margin:-4px 0;box-sizing:border-box;text-align:center;line-height:16px;vertical-align:baseline}}" +
    ".dlwbtn{all:unset;box-sizing:border-box;display:block;width:100%;cursor:pointer;border-radius:4px;padding:2px 22px 2px 2px;margin:-2px;position:relative}.dlwbtn:hover{background:var(--surface2,rgba(127,127,127,.09))}" +
    ".dlwbtn:focus-visible{outline:2px solid var(--accent,#1f5f99);outline-offset:1px}.dlwarr{position:absolute;right:4px;top:2px;color:var(--accent,#1f5f99);font-weight:700}" +
    ".dlwrep{list-style:none;margin:6px 0 2px;padding:0 0 0 10px;border-left:2px solid var(--line)}.dlwrep li{padding:4px 0;font-size:13px}.dlwrep a{font-weight:600}" +
    ".dlsrcb{all:unset;box-sizing:border-box;cursor:pointer;display:inline-block;margin:2px 0 0;padding:3px 2px;font-size:12.5px;font-weight:600;color:var(--accent,#1f5f99);border-radius:4px}.dlsrcb:hover{text-decoration:underline}" +
    ".dlsrcb:focus-visible{outline:2px solid var(--accent,#1f5f99);outline-offset:1px}@media (pointer:coarse){.dlsrcb{padding:10px 8px 10px 2px;min-height:40px}}" +
    ".dlg{font:600 10.5px/1.5 inherit;color:var(--muted);background:none;border:1px solid var(--line);border-radius:999px;padding:0 7px;margin-left:6px;cursor:pointer;vertical-align:1px}" +
    ".dlg.fl{color:var(--ink);border-color:var(--l2,#C2792B);border-width:1.5px}.dlg:focus-visible{outline:2px solid var(--accent,#1f5f99);outline-offset:1px}" +
    "@media (pointer:coarse){.dlg{min-height:24px;padding:2px 9px}}" +
    ".dlgm{display:block;font-size:12px;color:var(--ink);margin-top:3px;padding-left:6px;border-left:2px solid var(--l2,#C2792B)}.dlgt{display:block;font-size:12px;color:var(--muted);margin-top:2px}" +
    ".dlgf{font-size:11.5px!important;color:var(--muted);margin:6px 0 0!important}" +
    ".dlfrom{font:600 10.5px/1.5 inherit;color:var(--muted);border:1px solid currentColor;border-radius:9px;padding:0 6px;margin-right:5px;white-space:nowrap}" +
    ".dlfoot{margin-top:8px;font-size:12px;color:var(--muted);display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center}.dlfoot select{font:inherit;font-size:12px}" +
    ".dlfoot button{min-height:30px;padding:2px 12px;font-weight:600}.dlauto{display:inline-block;font:500 10.5px/1.5 inherit;color:var(--muted);border:1px solid var(--line);border-radius:999px;padding:0 7px;cursor:help}" +
    "#dl-print{display:none}@media print{html.dlprinting body>*:not(#dl-print){display:none!important}html.dlprinting #dl-print{display:block!important;font:10.5pt/1.4 system-ui,sans-serif;color:#000;background:#fff}" +
    "html.dlprinting #dl-print h1{font-size:16pt;margin:0 0 2px}html.dlprinting #dl-print h2{font-size:12pt;margin:12px 0 4px}html.dlprinting #dl-print li{margin:0 0 5px;break-inside:avoid}" +
    "html.dlprinting #dl-print .pm{font-size:8.5pt;color:#333;word-break:break-all}html.dlprinting #dl-print .bl{border-left:3px solid #000;padding-left:8px}html.dlprinting #dl-print .dg{font-size:9.5pt;margin-top:2px}}";

  function refs(rs, d) {
    return (rs || []).map(function (n) {
      var r = d.refs[n - 1], u = r && safeUrl(r.url); if (!r) return "";
      return u ? '<a class="dlref" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer" title="' + esc(r.outlet + ": " + r.title) + '">[' + n + "]</a>" : '<span class="dlref">[' + n + "]</span>";
    }).join("");
  }
  /* The source check of an AI line (tools/ground.mjs, owner 2026-11-24): every AI sentence was read claim by claim against the
     sources it cites. A traced line gets a small "Traced" button that opens which source holds each checked name and number; a
     flagged line says, in the open, what is not in its sources, so the reader sees exactly what the AI added. Lines that gave a
     number, casualty or date none of their sources gives were removed before the page got them. */
  var GK = { name: "Not in its sources", outlet: "Credits an outlet it doesn't cite", judge: "Claude source check, partly supported" };
  function gChip(p, d, key) {
    var g = p && p.g; if (!g || !g.v) return "";
    var tr = (g.t || []).map(function (x) { return esc(x[0]) + " " + (x[1] || []).map(function (n) { return "[" + n + "]"; }).join(""); }).join(" · ");
    var open = !!openG[key];
    var btn = '<button type="button" class="dlg' + (g.s === "flagged" ? " fl" : "") + '" data-dlg="' + esc(key) + '" aria-expanded="' + open + '" title="Checked claim by claim against the sources this line cites">' +
      (g.s === "flagged" ? "Partly traced" : g.r ? "Traced, 2nd draft" : "Traced") + "</button>";
    var miss = (g.m || []).reduce(function (a, x) { var k = GK[x[0]] ? x[0] : "name"; (a[k] = a[k] || []).push(x[1]); return a; }, {});
    var fl = Object.keys(miss).map(function (k) { return '<span class="dlgm">' + GK[k] + ": " + esc(miss[k].join(", ")) + "</span>"; }).join("");
    /* a line the check dropped and the model wrote once more, fresh, from the same sources (tools/ground_retry.mjs): it passed
       every check, and the page says it is a second draft */
    var re = g.r ? "Second draft: the first failed the source check, so it was written again from the same sources" + (g.r.model ? " (" + esc(g.r.model) + ")" : "") + " and passed. " : "";
    return btn + fl + (open ? '<span class="dlgt">' + re + (tr ? "In its sources: " + tr : "Nothing in this line names a number or a name to check.") + "</span>" : "");
  }
  function gFoot(d) {
    var g = d.ground; if (d.method !== "ai" || !g || !g.checked) return "";
    return '<p class="dlgf">Source check: ' + g.checked + " AI line" + (g.checked === 1 ? "" : "s") + " read claim by claim against the sources they cite. " + g.traced + " traced" +
      (g.flagged ? ", " + g.flagged + " partly traced (what is missing is shown)" : "") + (g.rewritten ? ", " + g.rewritten + " written again from their sources after failing it" : "") +
      (g.dropped ? ", " + g.dropped + " removed for a number, casualty or date their sources don't give" : "") + ".</p>";
  }
  /* a rules-built day can still carry AI drafts (a source's digest, AI What to watch lines), each tagged where it stands; the summary
     must not then call the whole page free of AI */
  function aiParts(d) { return !!(d.ai_watch || []).length || (d.events || []).some(function (e) { return !!digestOf(e, d); }); }
  function tag(d) {
    if (d.method === "ai") return '<span class="aitag" tabindex="0" title="' + esc(d.label || "Draft, AI-generated, not analyst-approved") + '">AI generated</span>';
    return '<span class="dlauto" tabindex="0" title="Built by rules from the sources listed' + (aiParts(d) ? "" : ", with no AI") + ": the most reported, security-first headlines of the day, as the outlets wrote them." + (aiParts(d) ? " The parts tagged AI generated are AI drafts, not analyst-approved." : "") + ' Not an assessment.">Automatic</span>';
  }
  /* every What to watch line opens what it rests on (owner 2026-10-03: "click on any of these and it will take me to those
     reports"): a conflict line opens its conflict tab, the travel advisory opens the State Department page, a country brief
     line opens the country brief, and a flashpoint, warning or AI line unfolds the reports behind it, each linking to the original.
     A flashpoint built before its line carried its reports finds them in the watch list file (data/live/aiwatch.js) by name. */
  var openW = {}, openG = {}, AIW_FILE = "data/live/aiwatch.js", aiwState = 0;
  /* a country brief's watch point is an AI draft from its as_of day: shown only while that is within 30 days of the summary's
     window (the same rule as tools/daily_lib.mjs briefFresh), so summaries built before that rule never show a stale draft */
  function briefOk(w, d) {
    if (w.from !== "brief") return true;
    var t = Date.parse(String(w.asof || "").slice(0, 10) + "T00:00:00Z"), e = Date.parse((d.window && d.window.to) || "") || Date.now();
    return isFinite(t) && e - t <= 30 * 864e5 && t - e <= 864e5;
  }
  function watchAll(d) { return (d.ai_watch || []).map(function (w) { return { from: "ai", text: w.text, refs: w.refs, g: w.g }; }).concat((d.watch || []).filter(function (w) { return briefOk(w, d); })); }
  function aiwItem(w) {
    var A = W.OSAP_AIWATCH, a = A && A.areas && A.areas[CC], t = w.fp || "";
    var it = a && (a.items || []).filter(function (x) { return x && x.title && (t ? x.title === t : String(w.text).indexOf(x.title) === 0); })[0];
    return it ? { a: a, it: it } : null;
  }
  function aiwLoad() {
    if (W.OSAP_AIWATCH || aiwState) return; aiwState = 1;
    var s = D.createElement("script"); s.src = AIW_FILE + "?t=" + Math.floor(Date.now() / 6e5);
    s.onload = s.onerror = function () { aiwState = 2; render(); };
    D.head.appendChild(s);
  }
  /* what a line does when tapped: "tab", "url", "brief", "list" or "" (nothing behind it) */
  function watchGo(w) {
    if (w.from === "conflict" && w.tab) return "tab";
    if (w.from === "advisory") return "url";
    if (w.from === "brief") return D.getElementById("brief-btn") ? "brief" : "";
    if ((w.refs || []).length || w.from === "flashpoint") return "list";
    return "";
  }
  var ADV_URL = "https://travel.state.gov/content/travel/en/traveladvisories/traveladvisories.html";
  var GO_HINT = { tab: "Open the conflict tab and its reports", url: "Open the source", brief: "Open the country brief", list: "Show the reports" };
  /* a key event as one report: its first source, matched to a story by any of its sources' links */
  function eventFollow(e, d) {
    var L = (e.refs || []).map(function (n) { return d.refs[n - 1]; }).filter(Boolean), r = L[0]; if (!r || !W.OSAP_FOLLOW) return "";
    return W.OSAP_FOLLOW.btn({ u: r.url, t: r.title || e.text, s: r.outlet, d: e.when, c: d.cc, l: L.map(function (x) { return x.url; }) });
  }
  function repRow(r) {
    var u = safeUrl(r.url), meta = esc(r.outlet || r.source || "") + (r.date || r.ts ? " · " + esc(when(r.date || r.ts, true)) : "");
    return "<li>" + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(r.title) + "</a>" : esc(r.title)) + '<span class="dlmeta">' + meta +
      (/g/.test(r.flags || "") ? " · official or state media, a claim" : "") + (/m/.test(r.flags || "") ? " · machine translated" : "") + "</span>" + (r.orig && window.OSAP_ORIG ? window.OSAP_ORIG.html(r.orig, "", r.title) : "") + (window.OSAP_FOLLOW ? window.OSAP_FOLLOW.btn({ u: r.url, t: r.title, s: r.outlet || r.source, d: r.date || r.ts, c: r.cc }) : "") + "</li>";
  }
  /* a country brief or conflict tab line carries its own sources (tools/daily_lib.mjs briefSrc, tabSrc): the line opens the brief or
     the tab, and this second button unfolds the reports behind it. Summaries built before 23 Dec 2026 have none and show no button. */
  function srcOf(w) { return (w.src || []).filter(function (r) { return r && safeUrl(r.url); }); }
  function srcBtn(w, i) {
    var n = srcOf(w).length, o = !!openW[i]; if (!n) return "";
    return '<button type="button" class="dlsrcb" data-dlsrc="' + i + '" aria-expanded="' + o + '">' + (w.from === "conflict" ? n + " recent report" + (n === 1 ? "" : "s") : n + " source" + (n === 1 ? "" : "s")) +
      ' <span aria-hidden="true">' + (o ? "▾" : "▸") + "</span></button>" + (o ? '<ul class="dlwrep">' + srcOf(w).map(repRow).join("") + "</ul>" : "");
  }
  function watchReports(w, d) {
    var L = (w.refs || []).map(function (n) { return d.refs[n - 1]; }).filter(Boolean), note = "";
    if (!L.length && w.from === "flashpoint") {
      var m = aiwItem(w);
      if (m) { L = (m.it.reports || []).map(function (n) { return m.a.refs[n - 1]; }).filter(Boolean).sort(function (x, y) { return String(y.ts || "").localeCompare(String(x.ts || "")); });
        note = m.a.note || ""; }
      else if (!W.OSAP_AIWATCH && aiwState < 2) { aiwLoad(); return '<p class="dlsub">Loading the reports…</p>'; }
    }
    if (!L.length) return '<p class="dlsub">No report OSAP holds is linked to this line.</p>';
    return '<ul class="dlwrep">' + L.map(repRow).join("") + "</ul>" + (note ? '<p class="dlsub">' + esc(note) + "</p>" : "");
  }
  function watchList(d) {
    return watchAll(d).map(function (w, i) {
      var f = FROM[w.from] || "", extra = w.from === "brief" && w.asof ? " (" + w.asof + ", AI draft)" : "", go = watchGo(w), open = go === "list" && openW[i];
      var lab = w.from === "ai" ? '<span class="aitag" tabindex="0" title="' + esc(d.label || "Draft, AI-generated, not analyst-approved") + '">AI generated</span> '
        : f ? '<span class="dlfrom">' + esc(f + extra) + "</span>" : "";
      var wt = w.from === "ai" ? ct(w.text) : w.text;
      var gc = w.from === "ai" ? gChip(w, d, "w" + i) : "";
      if (!go) return "<li>" + lab + esc(wt) + refs(w.refs, d) + gc + srcBtn(w, i) + "</li>";
      return '<li class="dlwgo' + (open ? " open" : "") + '"><button type="button" class="dlwbtn" data-dlw="' + i + '" title="' + GO_HINT[go] + '"' + (go === "list" ? ' aria-expanded="' + !!open + '"' : "") + ">" +
        lab.replace(' tabindex="0"', "") + esc(wt) + '<span class="dlwarr" aria-hidden="true">' + (go === "list" ? (open ? "▾" : "▸") : go === "url" ? "↗" : "›") + "</span></button>" +
        (go === "list" ? "" : refs(w.refs, d)) + gc + (open ? watchReports(w, d) : "") + (go === "list" ? "" : srcBtn(w, i)) + "</li>";
    }).join("");
  }
  function watchTap(i) {
    var d = day(), w = d && watchAll(d)[i]; if (!w) return;
    var go = watchGo(w);
    /* Today covers the page: it steps aside first so the tab or the brief shows (as Today's own Brief button does) */
    var leave = function () { var TD = W.OSAP_TODAY; if (TD && TD.isOpen && TD.isOpen()) TD.hide(); };
    if (go === "tab") {
      leave();
      var CT = W.OSAP_CONFLICT_TABS, b = D.querySelector('#view-seg [data-view="cf-' + w.tab + '"]');
      /* a World line names the conflict's first country (World has no conflict tabs of its own) */
      if (b) b.click(); else if (CT && CT.open) CT.open(w.tab, w.cc || CC);
    } else if (go === "url") {
      /* a summary built while its 30 numbered sources were full has the advisory line with no ref (fixed in tools/daily_lib.mjs
         27 Nov 2026): it still opens the State Department's advisories page, which is what the line rests on */
      var r = (w.refs || []).length && d.refs[w.refs[0] - 1], u = (r && safeUrl(r.url)) || ADV_URL; W.open(u, "_blank", "noopener,noreferrer");
    } else if (go === "brief") {
      leave(); var bb = D.getElementById("brief-btn"); if (bb) bb.click();
    } else if (go === "list") {
      openW[i] = !openW[i]; render();
      var nb = el && el.querySelector('[data-dlw="' + i + '"]'); if (nb) nb.focus();
    }
  }
  function dgHtml(e, d) {
    var x = digestOf(e, d); if (!x) return "";
    return '<span class="dldg"><span class="aitag" tabindex="0" title="' + esc(dgTitle(x)) + '">AI generated</span> ' + esc(x.g.what) + (x.g.where ? " (" + esc(x.g.where) + ")" : "") + "</span>";
  }
  function render() {
    if (!el) return;
    var all = W.OSAP_DAILY && W.OSAP_DAILY[CC], d = day();
    if (!d) { el.hidden = state !== 2 ? true : false; if (state === 2) el.innerHTML = '<div class="dlhead"><h2>Daily summary</h2></div>' + (W.OSAP_EMPTY ? W.OSAP_EMPTY.why({ file: "data/live/daily/" + CC + ".js", topic: "Daily summaries", cant: "No daily summary could be read for " + NAME + ". One is built each day after 0000Z." }) : ""); return; }
    el.hidden = false;
    var b = d.basis || {}, ai = d.method === "ai";
    var old = staleH();
    var h = '<div class="dlhead"><h2>Daily summary</h2>' + tag(d) + '<span class="dlsub">' + esc(d.window.hours) + " hours to " + esc(when(d.window.to)) + "</span></div>";
    if (old) h += staleHtml(old);
    el.classList.toggle("dlold", !!old && sel === 0);
    if ((d.bluf || []).length) h += '<div class="dlbluf"><p class="dllbl">' + (ai ? "BLUF" : "Top lines") + "</p>" + d.bluf.map(function (s, i) { return "<p>" + esc(ct(s.text)) + refs(s.refs, d) + (ai ? gChip(s, d, "b" + i) : "") + "</p>"; }).join("") + (ai ? gFoot(d) : "") + "</div>";
    /* key events open beside What to watch on a wide screen; on a phone they fold away, as Top stories just below already lists
       the same headlines. Print keeps them in full. An open or fold by the user holds across redraws. */
    var nev = (d.events || []).length;
    if (kevOpen == null) kevOpen = !!(W.matchMedia && W.matchMedia("(min-width:761px)").matches);
    h += '<div class="dlcols"><div>' + (nev ? '<details class="dlkev"' + (kevOpen ? " open" : "") + '><summary class="dllbl">Key events (' + nev + ")</summary>" : '<p class="dllbl">Key events</p>') + (nev ? '<ul class="dlev">' + d.events.map(function (e) {
      return "<li><b>" + esc(e.text) + "</b>" + refs(e.refs, d) + '<span class="dlmeta">' + (e.where ? esc(e.where) + " · " : "") + (e.n > 1 && !(window.OSAP_SRCS && window.OSAP_SRCS.list()) ? e.n + " outlets: " : "") + esc(e.outlets.join(", ")) + " · " + esc(when(e.when, false)) +
        (e.claim ? " · state media or official, a claim" : e.some_state ? " · includes state media" : "") + (e.mt ? " · machine translated" : "") + (e.conflict ? " · " + esc(e.conflict) : "") + "</span>" + dgHtml(e, d) + eventFollow(e, d) + "</li>";
    }).join("") + "</ul></details>" : '<p class="dlsub">No analyst-relevant reports in the window.</p>') + "</div>";
    h += '<div><p class="dllbl">What to watch</p><ul class="dlw">' + (watchList(d) || '<li class="dlsub">Nothing flagged.</li>') + "</ul></div></div>";
    h += '<div class="dlfoot"><span>From ' + (b.reports || 0) + " report" + (b.reports === 1 ? "" : "s") + " by " + (b.outlets || 0) + " outlet" + (b.outlets === 1 ? "" : "s") +
      "; sport, celebrity and lifestyle left out. Reports are the sources' claims, not verified." + ((d.gaps || []).length ? " " + esc(d.gaps.join(" ")) : "") + "</span>" +
      (all.days.length > 1 ? '<label>Day <select data-dlday aria-label="Summary day">' + all.days.map(function (x, i) { return '<option value="' + i + '"' + (i === sel ? " selected" : "") + ">" + esc(x.date) + (i === 0 ? " (latest)" : "") + "</option>"; }).join("") + "</select></label>" : "") +
      '<button type="button" class="refresh" data-dlprint>Export PDF</button></div>';
    el.innerHTML = h;
  }
  /* the styles of this file, print rules included, once. Printing needs them too: Reports > Daily brief (PDF) can run in a visit
     where Today never opened, and without them the PDF held the map screen instead of the brief (found 2026-12-23) */
  function style() {
    if (D.getElementById("dl-css")) return;
    var st = D.createElement("style"); st.id = "dl-css"; st.textContent = CSS; D.head.appendChild(st);
  }
  function printIt() {
    var d = day(); if (!d) return;
    style();
    var p = D.getElementById("dl-print"); if (!p) { p = D.createElement("div"); p.id = "dl-print"; D.body.appendChild(p); }
    var ai = d.method === "ai", b = d.basis || {};
    var cite = function (rs) { return (rs || []).length ? " [" + rs.join("][") + "]" : ""; };
    var gp = function (x) { var m = (x && x.g && x.g.m) || []; return m.length ? ' <span class="pm">(' + esc(m.map(function (y) { return (y[0] === "outlet" ? "credits an outlet it doesn't cite: " : y[0] === "judge" ? "Claude source check, partly supported: " : "not in its sources: ") + y[1]; }).join("; ")) + ")</span>" : ""; };
    p.innerHTML = "<h1>" + esc(d.name) + ": daily brief</h1>" +
      '<p class="pm">AXIOM OSAP · ' + esc(d.window.hours) + " hours to " + esc(when(d.window.to)) + " · built " + esc(when(d.made)) + " · printed " + esc(W.OSAP_TIME ? W.OSAP_TIME.dualT(Date.now(), { date: true }) : new Date().toISOString()) +
      " · " + (ai ? esc(d.label || "Draft, AI-generated, not analyst-approved") + " (" + esc(d.model || "") + ")" : aiParts(d) ? "Headlines picked by rules; the parts marked AI generated are AI drafts, not analyst-approved" : "Automatic: built by rules, no AI") + "</p>" +
      ((d.bluf || []).length ? "<h2>" + (ai ? "BLUF" : "Top lines") + '</h2><div class="bl">' + d.bluf.map(function (s) { return "<p>" + esc(ct(s.text)) + cite(s.refs) + gp(s) + "</p>"; }).join("") + (ai ? gFoot(d) : "") + "</div>" : "") +
      "<h2>Key events</h2><ol>" + (d.events || []).map(function (e) { return "<li><b>" + esc(e.text) + "</b>" + cite(e.refs) + '<div class="pm">' + (e.where ? esc(e.where) + " · " : "") + esc(e.outlets.join(", ")) + " · " + esc(when(e.when)) + (e.claim ? " · state media or official, a claim" : e.some_state ? " · includes state media" : "") + (e.mt ? " · machine translated" : "") + "</div>" +
        (function (x) { return x ? '<div class="dg">(AI generated digest of [' + x.n + "], draft, not analyst-approved) " + esc(x.g.what) + (x.g.where ? " (" + esc(x.g.where) + ")" : "") + "</div>" : ""; })(digestOf(e, d)) + "</li>"; }).join("") + "</ol>" +
      "<h2>What to watch</h2><ul>" + (d.ai_watch || []).map(function (w) { return "<li>(AI generated) " + esc(ct(w.text)) + cite(w.refs) + gp(w) + "</li>"; }).join("") +
      (d.watch || []).filter(function (w) { return briefOk(w, d); }).map(function (w) { return "<li>" + esc((FROM[w.from] ? FROM[w.from] + (w.from === "brief" && w.asof ? " of " + w.asof + ", AI draft" : "") + ": " : "") + w.text) + cite(w.refs) +
        srcOf(w).map(function (r) { return '<div class="pm">' + (w.from === "conflict" ? "Recent report: " : "Source: ") + esc(r.outlet) + (r.date ? ", " + esc(when(r.date)) : "") + ": " + esc(r.title) + (/g/.test(r.flags || "") ? " (official or state media: a claim)" : "") + (/m/.test(r.flags || "") ? " (machine translated)" : "") + " · " + esc(r.url) + "</div>"; }).join("") + "</li>"; }).join("") + "</ul>" +
      "<h2>Sources</h2><ol>" + d.refs.map(function (r) { return '<li class="pm">' + esc(r.outlet) + ", " + esc(when(r.date)) + ": " + esc(r.title) + (/g/.test(r.flags || "") ? " (official or state media: a claim)" : "") + (/m/.test(r.flags || "") ? " (machine translated)" : "") + " · " + esc(r.url) + "</li>"; }).join("") + "</ol>" +
      '<p class="pm">From ' + (b.reports || 0) + " reports by " + (b.outlets || 0) + " outlets. Situational awareness only: reports are the sources' claims and are not verified; statements by any government, including figures, are its claims. " +
      ((d.gaps || []).length ? "Gaps: " + esc(d.gaps.join(" ")) + " " : "") + "SHA-256 " + esc(d.fp || "") + "</p>";
    D.documentElement.classList.add("dlprinting");
    W.OSAP_PDF.print({ title: d.name + ": daily brief", root: p, ai: ai || aiParts(d) }).then(function () { D.documentElement.classList.remove("dlprinting"); });
  }
  function load(cb) {
    if (state === 2) return cb && cb();
    if (cb) waiting.push(cb);
    if (state) return; state = 1;
    var s = D.createElement("script");
    s.src = "data/live/daily/" + encodeURIComponent(CC) + ".js?t=" + Math.floor(Date.now() / 6e5);
    s.onload = s.onerror = function () { state = 2; render(); var l = waiting; waiting = []; l.forEach(function (f) { try { f(); } catch (e) {} }); if (!fresh && staleH()) loadFresh(); };
    D.head.appendChild(s);
    dgLoad();
  }
  var waiting = [];
  /* one tap: the latest summary of the open country straight to Export PDF (Reports > Daily brief). The digests are waited for at
     most 3 seconds. Answers false when there is no summary to export (Today then shows why). */
  function brief(cb) {
    var cc = CC || (W.TSAP && W.TSAP.country) || "";
    if (!cc) return cb && cb(false);
    if (!CC) { CC = cc; NAME = cc; }
    sel = 0;
    load(function () {
      if (!day()) { if (cb) cb(false); return; }
      var done = false, go = function () { if (done) return; done = true; printIt(); if (cb) cb(true); };
      dgLoad(go); setTimeout(go, 3000);
    });
  }
  function mount(box, cc, name) {
    if (CC && CC !== cc) { state = 0; sel = 0; fresh = 0; }
    el = box; CC = cc; NAME = name || cc; el.classList.add("tddaily"); el.hidden = true;
    style();
    el.addEventListener("click", function (e) {
      var t = e.target.closest && e.target.closest("[data-dlprint]"); if (t) { e.preventDefault(); printIt(); return; }
      if (e.target.closest && e.target.closest("[data-dlfresh]")) { e.preventDefault(); fresh = 0; loadFresh(); return; }
      var gb = e.target.closest && e.target.closest("[data-dlg]"); if (gb) { e.preventDefault(); var k = gb.getAttribute("data-dlg"); openG[k] = !openG[k]; render(); var nb = el.querySelector('[data-dlg="' + k + '"]'); if (nb) nb.focus(); return; }
      var sb = e.target.closest && e.target.closest("[data-dlsrc]");
      if (sb) { e.preventDefault(); var si = +sb.getAttribute("data-dlsrc"); openW[si] = !openW[si]; render(); var sn = el && el.querySelector('[data-dlsrc="' + si + '"]'); if (sn) sn.focus(); return; }
      var g = e.target.closest && e.target.closest("[data-dlw]"); if (g && !(e.target.closest("a, .aitag") && e.target !== g)) { e.preventDefault(); watchTap(+g.getAttribute("data-dlw")); }
    });
    el.addEventListener("toggle", function (e) { if (e.target.classList && e.target.classList.contains("dlkev")) kevOpen = e.target.open; }, true);
    el.addEventListener("change", function (e) { if (e.target.hasAttribute("data-dlday")) { sel = +e.target.value || 0; openW = {}; openG = {}; render(); } });
    load(); if (state === 2) render();
  }
  W.OSAP_DAILYQ = { mount: mount, print: printIt, brief: brief, _tollClash: tollClash, has: function () { var x = W.OSAP_DAILY && W.OSAP_DAILY[CC || (W.TSAP && W.TSAP.country)]; return state !== 2 || !!(x && x.days && x.days.length); } };
})();
