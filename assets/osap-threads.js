/* AXIOM OSAP: Go deeper, a story in layers (owner 2026-11-14: "I want the news feed to be able to go multiple layers deep on a
   topic ... so someone can make connections ... I want the average person to be able to easily see beyond the headlines").
   Self-contained block loaded before assets/osap-coverage.js, which lists the threads on Today > Story coverage and opens one here
   (window.OSAP_THREADSQ). Reads data/live/threads/<cc>.js (window.OSAP_THREADS, written by tools/news_stories.mjs with
   tools/threads_lib.mjs), fetched only when Story coverage is shown, after the story list.
   One event, in layers, each a plain question:
     What happened / Why it happened / What officials say / Who is affected / What happens next
       -> the stories inside it (headlines in nearly the same words, with how many outlets carried each)
         -> every outlet's own headline, link, owner and base
   plus How it developed (the first report of each story, in time order, Zulu and local) and Connections: the names the thread
   mentions, each with the other headlines (any country) that name them. A connection to a story OSAP has threaded opens that
   story here, one layer deeper, with a trail back. The reader can mark a connection Linked or Not linked: a note kept on this
   device only (localStorage "osap-thread-links", each with what, when and who), never sent anywhere and never shown as fact.
   Check it (owner 2026-11-14: "Can we add a fact check to news reports?"): what a reader needs to check the story for themselves,
   never OSAP's own true or false: who carried it (only state media? one country?), the figures reports give differently
   (thread.fig, tools/factcheck_lib.mjs figures), officials' lines as claims, and published fact-checks by fact-checking outlets
   whose words overlap the story (thread.fc, from tools/refresh_factchecks.mjs), each the fact-checker's own finding, "may relate".
   Everything is word matching by machine, not AI and not an analyst, and the page says so. Officials' lines are their claims.
   Read-only: it never changes a record. */
(function () {
  "use strict";
  var D = document, W = window;
  var KIND = { state: "State media", public: "Public broadcaster", other: "Private or independent" };
  var PART = {
    what: ["What happened", "The first reports and the event itself."],
    why: ["Why it happened", "The cause, as each source tells it. Sources can disagree, and an early cause can turn out wrong."],
    said: ["What officials say", "Statements by officials, agencies and leaders. These are their claims, not established fact."],
    impact: ["Who is affected", "People, places, services and money the reports say were hit."],
    next: ["What happens next", "Follow-ups: lifted or resumed, investigations, hearings, calls for change, what to do."]
  };
  var ORDER = ["what", "why", "said", "impact", "next"];
  var KEY = "osap-thread-links";
  var files = {}, waiting = {}, box = null, trail = [], tab = "parts", nameSel = "";

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var TA = D.createElement("textarea");
  function txt(s) { s = String(s == null ? "" : s); for (var k = 0; k < 2 && /&(#x?[0-9a-f]+|[a-z]+);/i.test(s); k++) { TA.innerHTML = s; s = TA.value; } return s.replace(/<\/?[a-z][^>]*>/gi, " "); }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function ms(d) { return Date.parse(String(d || "").slice(0, 16) + "Z"); }
  function when(d) { var T = W.OSAP_TIME, t = ms(d); return isFinite(t) && T && T.dualT ? T.dualT(t, { date: true }) : String(d || "").replace("T", " ") + "Z"; }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many || one + "s"); }
  /* the count of sources, or the outlets by name while the count is withheld (assets/osap-srcs.js) */
  function srcSay(a, text, more) { var S = typeof window !== "undefined" && window.OSAP_SRCS; return S ? S.say(a, text, more) : text; }
  function named() { var S = typeof window !== "undefined" && window.OSAP_SRCS; return !!(S && S.list()); }
  var NAMES = null;
  function cName(id) {
    if (!id) return "";
    if (!NAMES) {
      NAMES = {};
      (W.ASAP_WORLD || []).forEach(function (w) { if (w && w.id) NAMES[w.id] = w.name; });
      Array.prototype.forEach.call(D.querySelectorAll("#country-seg button[data-cc]"), function (b) {
        var c = b.cloneNode(true), n = c.querySelector(".n"); if (n) n.remove(); NAMES[b.getAttribute("data-cc")] = c.textContent.trim(); });
    }
    return NAMES[id] || id.toUpperCase();
  }

  /* ---------- the files: one per country, fetched once a session (ten-minute cache key, like the story list) ---------- */
  function get(cc) { var f = files[cc]; return f && f !== 1 && f !== 2 ? f : null; }
  function load(cc, done) {
    if (!/^[a-z]{2,3}$/.test(cc)) { if (done) done(null); return; }
    if (get(cc) || files[cc] === 2) { if (done) done(get(cc)); return; }
    (waiting[cc] = waiting[cc] || []).push(done || function () {});
    if (files[cc] === 1) return;
    files[cc] = 1;
    var prev = W.OSAP_THREADS, s = D.createElement("script");
    W.OSAP_THREADS = null;
    s.src = "data/live/threads/" + encodeURIComponent(cc) + ".js?t=" + Math.floor(Date.now() / 6e5);
    s.async = true;
    s.onload = s.onerror = function () {
      s.remove();
      var v = W.OSAP_THREADS;
      files[cc] = v && v.cc === cc && Array.isArray(v.threads) ? v : 2;
      W.OSAP_THREADS = prev && prev !== v ? prev : v;
      var l = waiting[cc] || []; waiting[cc] = [];
      l.forEach(function (fn) { try { fn(get(cc)); } catch (e) { setTimeout(function () { throw e; }); } });
    };
    D.head.appendChild(s);
  }
  function find(cc, id) { var f = get(cc); if (!f) return null; for (var i = 0; i < f.threads.length; i++) if (f.threads[i].id === id) return f.threads[i]; return null; }
  /** the thread holding a story (by any of its links), for a story card that wants a Go deeper button */
  function ofLinks(cc, links) {
    var f = get(cc); if (!f) return null;
    var L = {}; (links || []).forEach(function (u) { L[u] = 1; });
    for (var i = 0; i < f.threads.length; i++) { var t = f.threads[i]; for (var j = 0; j < t.rows.length; j++) if (L[t.rows[j][5]]) return t; }
    return null;
  }

  /* ---------- link notes on this device ---------- */
  function notes() { try { var v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function noteOf(tk, name, link) { var l = notes(); for (var i = l.length - 1; i >= 0; i--) if (l[i].thread === tk && l[i].name === name && l[i].link === link) return l[i]; return null; }
  function setNote(tk, name, link, title, v) {
    var l = notes().filter(function (n) { return !(n.thread === tk && n.name === name && n.link === link); });
    // a decision record: what was decided, about which pair, when, and by whom (this device: OSAP has no accounts for it)
    if (v) l.push({ thread: tk, name: name, link: link, title: String(title || "").slice(0, 300), decision: v, at: new Date().toISOString(), by: "this device" });
    try { localStorage.setItem(KEY, JSON.stringify(l.slice(-500))); } catch (e) {}
  }

  /* ---------- the view ---------- */
  var CSS = "#thv{position:fixed;inset:0;z-index:6000;display:flex;justify-content:center;background:rgba(0,0,0,.45)}" +
    "#thv .thp{position:relative;display:flex;flex-direction:column;width:min(100%,920px);height:100%;max-height:var(--app-h,100%);background:var(--surface,#fff);color:var(--ink,#111);box-shadow:0 0 30px rgba(0,0,0,.35)}" +
    "#thv .thtop{flex:0 0 auto;padding:0 14px}#thv .thnav{flex:0 0 auto;padding:8px 14px;border-bottom:1px solid var(--line,#ccc)}" +
    "#thv .thbar{flex:0 0 auto;padding:10px 14px 0;display:flex;align-items:center;gap:8px}#thv .thtrail{flex:1 1 auto;min-width:0;font-size:12px;color:var(--muted,#555);overflow-wrap:anywhere}" +
    "#thv .thtrail button{font:inherit;color:var(--accent,#1f5f99);background:none;border:0;padding:2px 0;cursor:pointer;text-decoration:underline}" +
    "#thv .thx{flex:0 0 auto;min-width:40px;min-height:40px;font-size:22px;line-height:1;background:none;border:1px solid var(--line,#ccc);border-radius:6px;color:var(--ink,#111);cursor:pointer}" +
    "#thv h2{margin:4px 0 2px;font-size:17px;line-height:1.3;overflow-wrap:anywhere}#thv h2 a{color:inherit}" +
    "#thv .thm{font-size:12.5px;color:var(--muted,#555);margin:2px 0}" +
    "#thv .thshare{display:inline-flex;align-items:center;min-height:36px;margin:6px 0 0;padding:4px 14px;font:inherit;font-size:13px;font-weight:700;border:1px solid var(--accent,#1D5A86);border-radius:6px;background:var(--accent-soft,#D6E3EE);color:var(--ink,#111);cursor:pointer}#thv .thshare:disabled{opacity:.7;cursor:progress}" +
    "#thv .thtabs{display:flex;gap:2px;padding:2px;background:var(--surface2,#eee);border:1px solid var(--line,#ccc);border-radius:6px}" +
    "#thv .thtabs button{flex:1 1 0;min-width:0;min-height:36px;padding:4px 6px;font:inherit;font-size:13px;font-weight:600;border:1px solid transparent;border-radius:4px;background:transparent;color:var(--muted,#555);cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    "#thv .thtabs button[aria-selected=true]{background:var(--accent-soft,#D6E3EE);color:var(--ink,#111);border-color:var(--accent,#1D5A86)}" +
    "#thv .thbody{flex:1 1 auto;overflow:auto;-webkit-overflow-scrolling:touch;padding:10px 14px 24px;font-size:13.5px;line-height:1.45}" +
    // A small screen: the whole panel scrolls, and only the bar with Close and the tabs stay in reach. The headline, the summary lines
    // and the buttons used to stay as well, which left about half a phone's screen for the story itself.
    "@media (max-width:560px),(max-height:560px){#thv .thp{overflow:auto;-webkit-overflow-scrolling:touch;scroll-padding-top:110px}#thv .thbody{flex:0 0 auto;overflow:visible}" +
      "#thv .thbar,#thv .thnav{position:sticky;background:var(--surface,#fff)}#thv .thbar{top:0;z-index:3;padding-top:6px;padding-bottom:4px}#thv .thnav{top:var(--thbar,50px);z-index:2;padding-top:6px;padding-bottom:6px}" +
      "#thv .thp>.thbar,#thv .thp>.thnav{padding-left:12px;padding-right:12px}#thv .thp>.thtop{padding:0 12px}}" +
    // the Find bar goes in between: without a width of its own it would run off the side of a phone, arrows and Close with it
    "#thv .thp>.ofind{flex:0 0 auto;width:calc(100% - 16px)}" +
    "#thv details.thpart{border:1px solid var(--line,#ccc);border-radius:6px;margin:0 0 8px;background:var(--surface,#fff)}" +
    "#thv details.thpart>summary{cursor:pointer;list-style:none;padding:9px 12px;min-height:44px;box-sizing:border-box;display:flex;align-items:center;gap:8px;font-weight:700;font-size:14.5px}" +
    "#thv details.thpart>summary::-webkit-details-marker{display:none}#thv details.thpart>summary::before{content:'\\25B8';color:var(--muted,#555)}#thv details.thpart[open]>summary::before{content:'\\25BE'}" +
    "#thv .thn{margin-left:auto;font-weight:600;font-size:12px;color:var(--muted,#555);white-space:nowrap}" +
    "#thv .thwhy{margin:0 12px 6px;font-size:12.5px;color:var(--muted,#555)}" +
    "#thv ul.ths{list-style:none;margin:0;padding:0 12px 8px}#thv ul.ths>li{padding:7px 0;border-top:1px solid var(--line-soft,var(--line,#ddd));overflow-wrap:anywhere}" +
    "#thv .tht{font-weight:600;color:var(--ink,#111)}#thv a.tht{text-decoration:none}#thv a.tht:hover{text-decoration:underline}" +
    "#thv .tho{display:block;font-size:12px;color:var(--muted,#555)}" +
    "#thv details.threp summary{cursor:pointer;font-size:12px;min-height:28px;padding-top:4px;color:var(--accent,#1f5f99)}" +
    "#thv details.threp ul{list-style:none;margin:2px 0 0;padding:0 0 0 10px;border-left:2px solid var(--line,#ccc)}#thv details.threp li{padding:4px 0;font-size:12.5px}" +
    "#thv .thclaim{display:inline-block;font:700 10px/1.6 inherit;text-transform:uppercase;letter-spacing:.03em;border-radius:3px;padding:0 5px;margin-left:4px;color:#7c2d12;background:#fde7d6;border:1px solid #f3b58b;vertical-align:1px}" +
    "#thv ol.thdev{list-style:none;margin:0;padding:0 0 0 14px;border-left:3px solid var(--accent,#1f5f99)}" +
    "#thv ol.thdev li{position:relative;padding:4px 0 10px 8px;overflow-wrap:anywhere}#thv ol.thdev li::before{content:'';position:absolute;left:-21px;top:9px;width:11px;height:11px;border-radius:50%;background:var(--accent,#1f5f99);border:2px solid var(--surface,#fff)}" +
    "#thv .thwhen{display:block;font-size:12px;font-weight:600;color:var(--muted,#555)}#thv .thtag{display:inline-block;font-size:11px;padding:0 6px;border-radius:9px;border:1px solid var(--line,#ccc);margin-left:6px;color:var(--muted,#555)}" +
    "#thv .thnames{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 10px}" +
    "#thv .thnames button{min-height:34px;padding:3px 11px;font:inherit;font-size:13px;font-weight:600;border:1px solid var(--line,#ccc);border-radius:17px;background:var(--surface2,#eee);color:var(--ink,#111);cursor:pointer}" +
    "#thv .thnames button[aria-pressed=true]{background:var(--accent-soft,#D6E3EE);border-color:var(--accent,#1D5A86)}" +
    "#thv .thnames small{font-weight:400;color:var(--muted,#555);margin-left:4px}" +
    "#thv .thact{display:flex;flex-wrap:wrap;gap:6px;margin-top:5px}#thv .thact button{min-height:32px;padding:2px 10px;font:inherit;font-size:12.5px;border:1px solid var(--line,#ccc);border-radius:5px;background:var(--surface,#fff);color:var(--ink,#111);cursor:pointer}" +
    "#thv .thact button[aria-pressed=true]{background:var(--accent-soft,#D6E3EE);border-color:var(--accent,#1D5A86);font-weight:600}#thv .thact .thgo{font-weight:700;color:var(--accent,#1f5f99)}" +
    "#thv .thnote{font-size:12px;color:var(--muted,#555);margin:4px 0 10px;padding:8px 10px;border-radius:6px;background:var(--surface2,#f2f2f2)}" +
    "#thv .thfoot{margin-top:12px;font-size:12px;color:var(--muted,#555)}#thv code{font-size:11.5px;overflow-wrap:anywhere}" +
    "#thv .thck{border:1px solid var(--line,#ccc);border-radius:6px;margin:0 0 10px;padding:8px 12px}#thv .thck h3{margin:0 0 4px;font-size:14.5px}" +
    "#thv .thck ul{margin:4px 0 0;padding:0 0 0 18px}#thv .thck li{margin:3px 0;overflow-wrap:anywhere}#thv .thck ul.ths{padding:0;list-style:none}" +
    "#thv .thoff{display:block;font-size:12px;font-weight:600;color:#9a3412;margin-top:2px}#thv .thsig-warn{font-weight:600;color:#9a3412}#thv .thtabs .thsh{display:none}#thv .thfig{font-size:15px;font-weight:700;margin:2px 0}" +
    ":root[data-map=grey] #thv .thsig-warn,:root[data-map=grey] #thv .thoff,:root[data-map=dark] #thv .thsig-warn,:root[data-map=dark] #thv .thoff{color:#fdba74}" +
    "@media (max-width:560px){#thv .thtop{padding:8px 12px 6px}#thv .thbody{padding:8px 12px 24px}#thv h2{font-size:16px}#thv .thtabs button{font-size:12.5px;padding:4px 3px}#thv .thtabs .thl{display:none}#thv .thtabs .thsh{display:inline}}" +
    // a finger, not a mouse: every button, headline and fold in the trail is tall enough to hit, and an outlet's links do not sit on each other
    "@media (pointer:coarse){#thv .thx{min-width:44px}#thv .thx,#thv .thbar .ofico,#thv .thshare,#thv .thtabs button,#thv .thnames button,#thv .thact button{min-height:44px}#thv .thm .thgo,#thv .thck .thgo,#thv .thbody .flwb{min-height:44px!important}" +
      "#thv ul.ths>li>a.tht,#thv ol.thdev a.tht{display:block;padding:11px 0 5px}#thv details.threp>summary,#thv details.threp .ofx>summary{min-height:44px;box-sizing:border-box}#thv details.threp>summary{padding-top:13px}#thv details.threp .ofx>summary{padding-top:0}" +
      "#thv details.threp li>a{display:inline-block;padding:14px 0 12px}#thv .ofx dd a,#thv .ofx .ofn a{display:inline-block;padding:6px 0}}";

  /* A strand whose first headline shares fewer than two words with the story (its lead headline and its event words) was most
     likely joined to it by mistake, so the reader is told before trusting it as part of this story's trail (7 Dec 2026: the US
     Waltz story's timeline opened on "Trump's former advisor arrested"). The same word test as Go deeper's links to the same event
     elsewhere (tools/threads_lib.mjs) and the claim trail scorecard (tools/scorecard_claim_trail.mjs); a machine match, never a
     verdict, and the story's own headline always fits. */
  var STOPW = {}; "the a an and or of to in on at for from with by as is are was were be been has have had it its this that these those after over into amid says said say will would could can new more than about up out not no but who what when where how why his her their our your".split(" ").forEach(function (w) { STOPW[w] = 1; });
  function stem(w) {
    if (/^(die[sd]|dying)$/.test(w)) return "die";
    if (w.length > 6 && /ing$/.test(w)) return w.slice(0, -3);
    if (w.length > 5 && /ied$/.test(w)) return w.slice(0, -3) + "y";
    if (w.length > 5 && /ed$/.test(w)) return w.slice(0, -2);
    if (w.length > 4 && /[^s]s$/.test(w)) return w.slice(0, -1);
    return w;
  }
  function stemsOf(s) {
    var o = {}; String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/)
      .forEach(function (w) { if (w.length > 2 && !STOPW[w]) o[stem(w)] = 1; });
    return Object.keys(o);
  }
  function shared(A, B) { var n = 0; A.forEach(function (a) { if (B.some(function (b) { return a === b || (a.length >= 5 && b.length >= 5 && (a.indexOf(b) === 0 || b.indexOf(a) === 0)); })) n++; }); return n; }
  function fewWords(t, r) {
    if (!t || !r || (r[5] && r[5] === t.u)) return false;
    var S = stemsOf(txt(r[6])); if (S.length < 2) return false;
    return shared(S, stemsOf(txt(t.t))) < 2 && shared(S, (t.w || []).map(String)) < 2;
  }
  var OFFW = '<span class="thoff">May be a different story</span>';
  /* what that line means, once at the top of the list instead of on every row: on a big story it took two lines under most headlines */
  function offNote(t, ix) {
    var n = ix.filter(function (i) { return t.rows[i] && fewWords(t, t.rows[i]); }).length;
    return n ? ' <b>' + n + " of the " + plural(ix.length, "headline") + (n === 1 ? " shares" : " share") + " few words with this story's title</b> and " + (n === 1 ? "is" : "are") + " marked \u201cMay be a different story\u201d. A machine compared the words, so check before you use one." : "";
  }

  /* who owns and pays for the outlet (assets/osap-outletfacts.js, its Wikidata record), when that file is in */
  function about(link) { var Q = W.OSAP_OUTLETFACTSQ; return Q && Q.of(link) ? Q.html(link) : ""; }
  /* who gives another outlet as its source, who shares another's wording (assets/osap-lineage.js), when that file is in */
  function lin(fn, t, x) { var Q = W.OSAP_LINEAGE; return Q ? Q[fn](t, "thread", x) : ""; }
  function rowLine(r, lead, mk) {
    /* [outlet, kind, home, outlet's country, date, link, headline, machine translated, country inferred] */
    var u = safeUrl(r[5]), place = r[3] ? cName(r[3]) + (r[8] ? " (placed by where its stories are filed)" : "") : "country not known";
    return "<li>" + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer"><b>' + esc(r[0]) + "</b></a>" : "<b>" + esc(r[0]) + "</b>") +
      ' <span class="tho" style="display:inline">· ' + esc(KIND[r[1]] || "") + (r[1] === "state" ? " (a claim)" : "") + " · based in " + esc(place) + " · " + esc(when(r[4])) + "</span>" +
      (r[6] && r[6] !== lead ? '<span class="tho">' + esc(txt(r[6])) + (r[7] ? " (machine translated)" : "") + "</span>" : r[7] ? '<span class="tho">Same headline as above (machine translated)</span>' : "") + (mk ? '<span class="tho">' + mk + "</span>" : "") + about(r[5]) + "</li>";
  }
  function storyLine(t, s, key) {
    var ix = s[0], n = s[1], lead = t.rows[ix[0]], u = safeUrl(lead[5]), hl = txt(lead[6]);
    var state = ix.some(function (i) { return t.rows[i][1] === "state"; });
    return "<li>" + (u ? '<a class="tht" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(hl) + "</a>" : '<span class="tht">' + esc(hl) + "</span>") +
      (key === "said" ? '<span class="thclaim" title="What an official or agency says: their claim, not established fact">Claim</span>' : state ? '<span class="thclaim" title="At least one of these reports is by state media: that government\'s line">Incl. state media</span>' : "") +
      '<span class="tho">' + esc(n > 1 ? srcSay([lead[0]].concat(ix.map(function (i) { return t.rows[i][0]; })), lead[0] + " and " + plural(n - 1, "other outlet")) : lead[0]) + " · " + esc(when(lead[4])) + "</span>" +
      (fewWords(t, lead) ? OFFW : "") +
      '<details class="threp"><summary>' + (ix.length > 1 ? "All " + ix.length + " reports" : "Source") + "</summary><ul>" + ix.map(function (i) { return rowLine(t.rows[i], lead[6], lin("mark", t, i)); }).join("") + "</ul></details></li>";
  }
  function partsHtml(t) {
    var by = {}; (t.parts || []).forEach(function (p) { by[p[0]] = p[1]; });
    var first = true;
    return '<p class="thnote">The reports on this story, sorted into the questions they answer by the words in each headline. A machine sort, not an analyst: open a report to read it in full.' + offNote(t, [].concat.apply([], (t.parts || []).map(function (p) { return p[1].map(function (q) { return q[0][0]; }); }))) + "</p>" +
      ORDER.filter(function (k) { return by[k] && by[k].length; }).map(function (k) {
        var L = by[k], n = 0; L.forEach(function (s) { n += s[0].length; });
        var h = '<details class="thpart" data-part="' + k + '"' + (first ? " open" : "") + "><summary>" + esc(PART[k][0]) + '<span class="thn">' + plural(n, "report") + "</span></summary>" +
          '<p class="thwhy">' + esc(PART[k][1]) + '</p><ul class="ths">' + L.map(function (s) { return storyLine(t, s, k); }).join("") + "</ul></details>";
        first = false; return h;
      }).join("");
  }
  function devHtml(t) {
    var part = {}; (t.parts || []).forEach(function (p) { p[1].forEach(function (s) { s[0].forEach(function (i) { part[i] = p[0]; }); }); });
    return '<p class="thnote">How the story developed: the first report of each strand, oldest first, in Zulu and local time. Early reports are often wrong or incomplete.' + offNote(t, t.dev || []) + "</p>" +
      '<ol class="thdev">' + (t.dev || []).map(function (i) {
        var r = t.rows[i]; if (!r) return ""; var u = safeUrl(r[5]);
        return '<li><span class="thwhen">' + esc(when(r[4])) + (part[i] ? '<span class="thtag">' + esc(PART[part[i]][0]) + "</span>" : "") + "</span>" +
          (u ? '<a class="tht" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(txt(r[6])) + "</a>" : '<span class="tht">' + esc(txt(r[6])) + "</span>") +
          '<span class="tho">' + esc(r[0]) + " · " + esc(KIND[r[1]] || "") + (r[7] ? " · machine translated" : "") + "</span>" + (fewWords(t, r) ? OFFW : "") + "</li>";
      }).join("") + "</ol>";
  }
  function connHtml(t, cc) {
    var N = t.names || [];
    if (!N.length) return '<p class="thnote">No person, body, place or system in these headlines is named often enough elsewhere to follow.</p>';
    if (!nameSel || !N.some(function (n) { return n[0] === nameSel; })) nameSel = N[0][0];
    var cur = N.filter(function (n) { return n[0] === nameSel; })[0], tk = cc + ":" + t.id;
    var lines = (cur[3] || []).map(function (l) {
      /* [country, date, outlet, link, headline, its thread "cc:id" or "", shares this event's words 1/0] */
      var u = safeUrl(l[3]), note = noteOf(tk, cur[0], l[3]), v = note && note.decision;
      return '<li data-link="' + esc(l[3]) + '">' + (u ? '<a class="tht" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(txt(l[4])) + "</a>" : '<span class="tht">' + esc(txt(l[4])) + "</span>") +
        '<span class="tho">' + esc(l[2]) + " · " + esc(cName(l[0])) + " · " + esc(when(l[1])) + (l[6] ? " · looks like this same event, reported there" : " · another story") + "</span>" +
        '<div class="thact">' + (l[5] ? '<button type="button" class="thgo" data-thgo="' + esc(l[5]) + '">Follow that story\'s trail</button>' : "") +
        '<button type="button" data-thmark="linked" aria-pressed="' + (v === "linked") + '">Linked</button><button type="button" data-thmark="not" aria-pressed="' + (v === "not") + '">Not linked</button>' +
        (v ? '<span class="tho" style="display:inline;align-self:center">Your note, ' + esc(when(note.at)) + "</span>" : "") + "</div></li>";
    }).join("");
    return '<p class="thnote"><b>Names in this story</b> and the other headlines OSAP holds that name them, here and in other countries. Sharing a name is not a link: the same name can be a different person or body. Mark a pair <b>Linked</b> or <b>Not linked</b> to keep your own note on this device.</p>' +
      '<div class="thnames" role="group" aria-label="Names">' + N.map(function (n) {
        return '<button type="button" data-thname="' + esc(n[0]) + '" aria-pressed="' + (n[0] === nameSel) + '">' + esc(n[0]) + "<small>" + plural(n[2], "other headline") + "</small></button>"; }).join("") + "</div>" +
      (lines ? '<ul class="ths" style="padding:0">' + lines + "</ul>" : '<p class="tho">No other headline in the last ' + esc((get(cc) || {}).hours || 72) + " hours names " + esc(cur[0]) + ".</p>") +
      (cur[2] > (cur[3] || []).length ? '<p class="tho">Showing ' + (cur[3] || []).length + " of " + cur[2] + ". Other stories first, then this event as reported elsewhere.</p>" : "");
  }
  function allHtml(t) {
    return '<p class="thnote">Every report in this story, oldest first: each outlet\'s own headline and link, who owns it and where it is based.' + (t.r > t.rows.length ? " " + t.rows.length + " of " + t.r + " are listed: the first and the newest." : "") + "</p>" + lin("section", t, function (h, n, note, inner) { return '<section class="thck"><h3>' + esc(h) + "</h3>" + inner + '<p class="tho">' + note + "</p></section>"; }) + '<ul class="ths" style="padding:0">' +
      t.rows.map(function (r, i) { var mk = lin("mark", t, i), u = safeUrl(r[5]); return "<li>" + (u ? '<a class="tht" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(txt(r[6])) + "</a>" : esc(txt(r[6]))) +
        '<span class="tho">' + esc(r[0]) + " · " + esc(KIND[r[1]] || "") + (r[1] === "state" ? " (a claim)" : "") + " · based in " + esc(r[3] ? cName(r[3]) : "country not known") + " · " + esc(when(r[4])) + (r[7] ? " · machine translated" : "") + "</span>" + (mk ? '<span class="tho">' + mk + "</span>" : "") + about(r[5]) + "</li>"; }).join("") + "</ul>";
  }
  function checkHtml(t, cc) {
    var k = t.k || {}, o = t.o || {}, n = t.n || 0, H = "";
    var ctry = {}, mt = 0; t.rows.forEach(function (r) { if (r[3]) ctry[r[3]] = 1; if (r[7]) mt++; });
    var nc = Object.keys(ctry).length, sig = [];
    // who carried it: plain signals from the thread's own counts (OSAP's outlet list), never a verdict
    if (k.state && k.state >= n) sig.push(["warn", "Only state media carried this. It is that government's account until other outlets report it."]);
    else if (k.state) sig.push(["", (named() ? "State media and other outlets" : plural(k.state, "state media outlet") + " and " + plural(n - k.state, "other outlet")) + " carried this. State media give their government's line."]);
    if (nc === 1 && n >= 2) sig.push(["warn", "Every outlet that carried it is based in one country (" + esc(cName(Object.keys(ctry)[0])) + ")."]);
    else if (nc > 1) sig.push(["", "Outlets based in " + plural(nc, "country", "countries") + " carried it" + (o.dom && !named() ? ", " + o.dom + " of them in " + esc(cName(cc)) : "") + "."]);
    if (mt) sig.push(["", plural(mt, "headline") + " here " + (mt === 1 ? "is" : "are") + " machine translated: a word can be wrong."]);
    H += '<section class="thck"><h3>Who carried it</h3><p><b>' + esc(srcSay(t.rows.map(function (r) { return r[0]; }), plural(n, "outlet"), t.r > t.rows.length)) + "</b>" + (named() ? "" : ", " + plural(t.r, "report")) + ".</p><ul>" +
      sig.map(function (x) { return '<li class="thsig' + (x[0] ? " thsig-" + x[0] : "") + '">' + x[1] + "</li>"; }).join("") +
      '</ul><p class="tho">Many outlets repeat one news agency\'s report, so more outlets is not more evidence. See who owns each one under All reports.</p></section>';
    // figures the reports give differently
    var F = t.fig || [];
    if (F.length) {
      H += '<section class="thck"><h3>Figures differ between reports</h3><p class="tho">Early counts often change as an event goes on, and a report joined to this story by mistake can carry another event\'s numbers. Check the newest count from an official or on-scene source.</p>' +
        F.map(function (f) {
          var vals = f[2].map(function (x) { return x[0]; }), lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), last = f[2][f[2].length - 1];
          return '<p class="thfig">' + esc(f[1].charAt(0).toUpperCase() + f[1].slice(1)) + ": " + (lo === hi ? lo : lo.toLocaleString() + " to " + hi.toLocaleString()) + "</p>" +
            '<p class="tho">The newest report OSAP holds gives ' + last[0].toLocaleString() + " (" + esc(t.rows[last[1]][0]) + ", " + esc(when(t.rows[last[1]][4])) + ').</p><details class="threp"><summary>Each report\'s figure</summary><ul>' +
            f[2].map(function (x) { var r = t.rows[x[1]], u = safeUrl(r[5]); return "<li><b>" + x[0].toLocaleString() + "</b> · " + esc(r[0]) + " · " + esc(when(r[4])) + "<br>" +
              (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(txt(r[6])) + "</a>" : esc(txt(r[6]))) + "</li>"; }).join("") + "</ul></details>";
        }).join("") + "</section>";
    }
    // officials' lines
    var said = 0; (t.parts || []).forEach(function (p) { if (p[0] === "said") p[1].forEach(function (x) { said += x[0].length; }); });
    if (said) H += '<section class="thck"><h3>What officials say</h3><p>' + plural(said, "report") + (said === 1 ? " carries" : " carry") + " statements by officials or agencies. They are claims: an official account can be wrong, partial or self-serving. " +
      '<button type="button" class="thgo" data-thtab="parts" style="font:inherit;background:none;border:0;padding:0;color:var(--accent,#1f5f99);text-decoration:underline;cursor:pointer">Read them under The story</button>.</p></section>';
    // published fact-checks
    var C = t.fc || [];
    H += '<section class="thck"><h3>Published fact-checks that may relate</h3>' + (C.length
      ? '<p class="tho">Checks by fact-checking outlets that share this story\'s words or names. Matched by machine, not by an analyst: a check can be about a different claim. Each finding is the fact-checker\'s own; read it in full.</p><ul class="ths">' +
        C.map(function (c) {
          /* [fact-checker, its site, date, its headline, link, its summary, its headline in English if machine translated, names shared]
             (files before 2026-11-14 12Z carry the names at 6) */
          var u = safeUrl(c[4]), h = safeUrl(c[1]), en = typeof c[6] === "string" ? c[6] : "", sh = Array.isArray(c[7]) ? c[7] : Array.isArray(c[6]) ? c[6] : [];
          var hl = en || c[3];
          return "<li>" + (u ? '<a class="tht" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(txt(hl)) + "</a>" : '<span class="tht">' + esc(txt(hl)) + "</span>") +
            (en ? '<span class="tho">Machine translated from: ' + esc(txt(c[3])) + "</span>" : "") +
            '<span class="tho">Fact-checked by ' + (h ? '<a href="' + esc(h) + '" target="_blank" rel="noopener noreferrer">' + esc(c[0]) + "</a>" : esc(c[0])) + " · " + esc(when(c[2])) +
            (sh.length ? " · shares " + esc(sh.join(", ")) : "") + "</span>" + (c[5] && !en && !/\{\{|\}\}/.test(c[5]) ? '<span class="tho">' + esc(txt(c[5])) + "</span>" : "") + "</li>";
        }).join("") + "</ul>"
      : "<p>No published fact-check OSAP reads shares this story's words. Most stories are never fact-checked: that says nothing about whether it is true.</p>") + "</section>";
    // "first in so many years" claims in this story's own headlines (assets/osap-since.js, Full plan)
    if (W.OSAP_SINCEQ) H += W.OSAP_SINCEQ.forStory(t.rows.map(function (r) { return r[5]; }));
    H += '<section class="thck"><h3>Check it yourself</h3><ul><li>Open the earliest report under Timeline: is the first source named, and was it there?</li>' +
      "<li>Look for the official or on-scene source the reports quote, and read it yourself.</li><li>Compare outlets from different owners and countries under All reports.</li>" +
      "<li>A photo or video can be old or from somewhere else: search for where it first appeared.</li></ul></section>";
    return '<p class="thnote">What you need to judge this story yourself. OSAP does not rate a story true or false: these are signals and other people\'s published checks, matched by machine.</p>' + H;
  }
  function render() {
    if (!box) return;
    var top = trail[trail.length - 1], t = top && find(top.cc, top.id), f = top && get(top.cc);
    if (t) { last = t; lastAt = { cc: top.cc, id: top.id }; }
    var p = box.querySelector(".thp"), body = "";
    if (!t) {
      body = '<p class="thnote">' + (top && files[top.cc] === 1 ? "Loading…" : "This story is no longer in the last 72 hours of news, or its file could not be read.") + "</p>";
    } else if (tab === "parts") body = partsHtml(t);
    else if (tab === "dev") body = devHtml(t);
    else if (tab === "conn") body = connHtml(t, top.cc);
    else if (tab === "check") body = checkHtml(t, top.cc);
    else body = allHtml(t);
    var crumbs = trail.map(function (x, i) {
      var tt = find(x.cc, x.id), lab = (tt ? txt(tt.t) : "Story").slice(0, 48) + (tt && txt(tt.t).length > 48 ? "…" : "");
      return i === trail.length - 1 ? "<span>" + esc(lab) + "</span>" : '<button type="button" data-thback="' + i + '">' + esc(lab) + "</button>";
    });
    var k = t ? t.k || {} : {}, o = t ? t.o || {} : {};
    var onX = D.activeElement && D.activeElement.classList.contains("thx") && box.contains(D.activeElement); // a file arriving redraws the view: the focus stays
    p.innerHTML = '<div class="thbar"><div class="thtrail">' + (trail.length > 1 ? crumbs.join(" › ") : "Follow the trail") + "</div>" +
      '<button type="button" class="thx" data-thclose aria-label="Close">×</button></div><div class="thtop">' +
      (t ? "<h2>" + (safeUrl(t.u) ? '<a href="' + esc(t.u) + '" target="_blank" rel="noopener noreferrer">' + esc(txt(t.t)) + "</a>" : esc(txt(t.t))) + "</h2>" +
        '<p class="thm"><b>' + esc(srcSay(t.rows.map(function (r) { return r[0]; }), plural(t.n, "outlet"), t.r > t.rows.length)) + "</b>" + (named() ? "" : ", " + plural(t.r, "report")) + " · " + esc(cName(top.cc)) + " · " + esc(when(t.d0)) + " to " + esc(when(t.d)) + "</p>" +
        (named() ? "" : '<p class="thm">' + [k.state ? k.state + " state media" : "", k.public ? k.public + " public" : "", k.other ? k.other + " private or independent" : ""].filter(Boolean).join(", ") +
          " · " + [o.dom ? o.dom + " based in " + esc(cName(top.cc)) : "", o.out ? o.out + " elsewhere" : ""].filter(Boolean).join(", ") + "</p>") +
        // who repeated whom, in one line; the list is at the top of All reports (assets/osap-lineage.js)
        (t.lin && ((t.lin.k || [])[0] || (t.lin.k || [])[1]) && W.OSAP_LINEAGE && tab !== "all" ? '<p class="thm">' + esc(lin("line", t)) + ' <button type="button" class="thgo" data-thtab="all" style="font:inherit;background:none;border:0;padding:0;min-height:28px;color:var(--accent,#1f5f99);text-decoration:underline;cursor:pointer">See who repeats whom</button></p>' : "") +
        // Share this trail (assets/osap-trail.js): the first report, who else carried it, denials and sources as one vertical picture
        (W.OSAP_TRAIL ? '<button type="button" class="thshare" data-thshare title="A phone-sized picture of this story\'s reporting trail: the earliest report OSAP holds, who else carried it, headlines that deny or dispute it, and the sources. Claims, never a verdict.">Share this trail</button>' : "") +
        // Play on the map (assets/osap-trailmap.js): the same trail played over time, outlets lighting up where they are based
        (W.OSAP_TRAILMAP ? ' <button type="button" class="thshare" data-thmap="' + esc(top.cc + ":" + top.id) + '" title="Play this story\'s reporting trail on the map: each outlet lights up when it published, where it is based. Claims, never a verdict.">Play on the map</button>' : "") +
        // Claim ledger (assets/osap-ledger.js): a disputed story followed past these 72 hours, for up to 30 days
        (W.OSAP_LEDGERQ && W.OSAP_LEDGERQ.forThread(top.cc, top.id) ? ' <button type="button" class="thshare" data-thledger="' + esc(top.cc + ":" + W.OSAP_LEDGERQ.forThread(top.cc, top.id).id) + '" title="This story followed for up to 30 days: the earliest report OSAP holds, who else carried it, the official line, denials, figures that changed, and sensor checks. Claims, never a verdict.">Claim ledger</button>' : "") +
        // Follow it to the source (assets/osap-source-docs.js, opened by assets/osap-ledger.js): from headlines on to the document itself
        (W.OSAP_LEDGERQ ? ' <button type="button" class="thshare" data-thsource="' + esc(top.cc + ":" + top.id) + '" title="Search official documents, read the passage and record what it says next to the headline.">Follow it to the source</button>' : "") +
        // no ledger: why not, once the country's ledgers are read (owner 1 Jan 2027: "there is no claim ledger anymore"; tools/ledger_lib.mjs qualifies)
        (W.OSAP_LEDGERQ && W.OSAP_LEDGERQ.get(top.cc) && !W.OSAP_LEDGERQ.forThread(top.cc, top.id) ? '<p class="thm" data-thnoledger>This story has no claim ledger. OSAP keeps one when three or more outlets carry a story and their headlines give different figures, or deny or dispute something.</p>' : ""): "") +
      '</div><div class="thnav">' + (t ? '<div class="thtabs" role="tablist">' + [["parts", "The story", "Story"], ["dev", "Timeline", "Timeline"], ["check", "Check it", "Check it"], ["conn", "Connections", "Links"], ["all", "All reports", "Reports"]].map(function (b) {
          return '<button type="button" role="tab" data-thtab="' + b[0] + '" aria-selected="' + (tab === b[0]) + '" aria-label="' + esc(b[1]) + '"><span class="thl">' + esc(b[1]) + '</span><span class="thsh">' + esc(b[2]) + "</span></button>"; }).join("") + "</div>" : "") +
      '</div><div class="thbody">' + body +
      (t ? '<div class="thfoot"><p>' + esc(f && f.method || "") + "</p><p>Record fingerprint (SHA-256 of every report link in this story): <code>" + esc(t.fp || "") + "</code></p>" +
        "<p>Built " + esc(when(String(f && f.asof || "").replace(" ", "T"))) + " from the last " + esc(f && f.hours || 72) + " hours of headlines.</p></div>" : "") + "</div>";
    fitBar();
    if (onX) box.querySelector(".thx").focus();
  }
  // Where the tabs stop on a small screen: just under the bar, which is taller when its trail of stories wraps.
  function fitBar() { var b = box && box.querySelector(".thbar"); if (b) b.parentNode.style.setProperty("--thbar", b.offsetHeight + "px"); }
  // A new tab starts at its beginning. On a small screen the panel itself scrolls: go back only as far as the start of the tab.
  function toStart() {
    var p = box.querySelector(".thp"), b = box.querySelector(".thbody"), up = b.offsetTop - box.querySelector(".thbar").offsetHeight - box.querySelector(".thnav").offsetHeight;
    b.scrollTop = 0; if (p.scrollTop > up) p.scrollTop = up;
  }
  function toTop() { box.querySelector(".thp").scrollTop = 0; }
  function onClick(e) {
    var b = e.target.closest && e.target.closest("button");
    if (!b) { if (e.target === box) close(); return; }
    var top = trail[trail.length - 1];
    if (b.hasAttribute("data-thclose")) close();
    else if (b.hasAttribute("data-thtab")) { tab = b.getAttribute("data-thtab"); render(); toStart(); }
    else if (b.hasAttribute("data-thshare") && W.OSAP_TRAIL && top) W.OSAP_TRAIL.share(top.cc, top.id, b);
    else if (b.hasAttribute("data-thname")) { nameSel = b.getAttribute("data-thname"); render(); }
    else if (b.hasAttribute("data-thback")) { trail = trail.slice(0, +b.getAttribute("data-thback") + 1); tab = "parts"; nameSel = ""; render(); toTop(); }
    else if (b.hasAttribute("data-thgo")) {
      var m = String(b.getAttribute("data-thgo")).split(":");
      if (m.length === 2) { trail.push({ cc: m[0], id: m[1] }); tab = "parts"; nameSel = ""; render(); toTop(); load(m[0], function () { render(); }); }
    } else if (b.hasAttribute("data-thmark") && top) {
      var li = b.closest("li"), link = li && li.getAttribute("data-link"), v = b.getAttribute("data-thmark");
      var cur = noteOf(top.cc + ":" + top.id, nameSel, link), title = li && li.querySelector(".tht") ? li.querySelector(".tht").textContent : "";
      setNote(top.cc + ":" + top.id, nameSel, link, title, cur && cur.decision === v ? "" : v);
      render();
    }
  }
  function onKey(e) { if (e.key === "Escape" && box) { e.preventDefault(); close(); } }
  var back = null, last = null, lastAt = null;   /* the story on screen, or the one just closed, and where it is (the Easter egg hunt's echo reads it) */
  function open(cc, id) {
    if (!D.getElementById("thv-css")) { var st = D.createElement("style"); st.id = "thv-css"; st.textContent = CSS; D.head.appendChild(st); }
    back = D.activeElement;
    if (!box) {
      box = D.createElement("div"); box.id = "thv"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "Follow the trail");
      box.innerHTML = '<div class="thp"></div>';
      box.addEventListener("click", onClick);
      D.body.appendChild(box); D.addEventListener("keydown", onKey); W.addEventListener("resize", fitBar);
    }
    trail = [{ cc: cc, id: id }]; tab = "parts"; nameSel = "";
    if (W.OSAP_USE) W.OSAP_USE("use.trail");
    render(); load(cc, function () { render(); });
    if (W.OSAP_LEDGERQ) W.OSAP_LEDGERQ.load(cc, function () { if (box) render(); });
    if (W.OSAP_OUTLETFACTSQ) W.OSAP_OUTLETFACTSQ.load(function () { if (box) render(); });
    if (W.OSAP_SINCEQ) W.OSAP_SINCEQ.load(function () { if (box) render(); });
    var x = box.querySelector(".thx"); if (x) x.focus();
  }
  function close() {
    if (!box) return;
    box.remove(); box = null; D.removeEventListener("keydown", onKey); W.removeEventListener("resize", fitBar); trail = [];
    if (back && back.focus) try { back.focus(); } catch (e) {}
  }
  W.OSAP_THREADSQ = { load: load, get: get, find: find, ofLinks: ofLinks, open: open, close: close, isOpen: function () { return !!box; }, last: function () { return last; }, lastAt: function () { return lastAt; }, PART: PART, notes: notes, _t: { fewWords: fewWords, stemsOf: stemsOf } };
})();
