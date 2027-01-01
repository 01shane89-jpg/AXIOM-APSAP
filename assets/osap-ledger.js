/* AXIOM OSAP · Claim ledger (owner 2026-11-23, "close the gaps": Story coverage, Go deeper, Share this trail and Play on the map all
   stop at 72 hours, so a disputed figure or allegation drops out just as the denials, corrections and revised tolls arrive).
   One disputed story followed for up to 30 days, from data/live/ledger/<cc>.js (window.OSAP_LEDGER, tools/claim_ledger.mjs with
   tools/ledger_lib.mjs, rules ledger-v1), in time order:
     the first report OSAP holds, day by day, who else carried it (each outlet's first headline), the official line (officials' own
     words: claims), headlines that deny or dispute it (Share this trail's fixed word match), figures that differ and how they
     moved, and the strike reports on a conflict tab it carries, with their sensor picture and Check it from space.
   Opened from Go deeper ("Claim ledger", next to Share this trail and Play on the map) and from Story coverage on Today ("Claim
   ledgers", which also lists the stories that have left the 72-hour window).
   Doctrine, said on the page: every line is a source's claim and a government's figure is its claim; OSAP never rates a claim
   true or false; which headlines join is machine word matching, not AI and not an analyst; no AI wrote any of it. Nothing is
   approved or sent. "Save this trail with a note" (2026-12-06, Team plan) is the one thing kept, and only when pressed: one item
   in the workspace open now (My work, or a team case its members share), the analyst's note marked as theirs above the trail
   marked as sources' claims (trailText), saved unreviewed like any My work note.
   Same story in other languages (tools/ledger_xlang.mjs, rules xmatch-v1, off until the VOYAGE_API_KEY secret exists): AI
   proposals from data/live/ledger-x/<cc>.js (window.OSAP_LEDGER_X), headlines in any language an embedding model placed close in
   meaning to the story's reports where the word rule did not join them. Shown in their own section, tagged "AI proposal", never
   counted in the ledger; "Not the same" only hides one on this device (localStorage osap-ldx-hide).
   Follow this claim with my team (2026-12-07, Team plan, assets/osap-team-alerts.js OSAP_TEAM_ALERTS.pin): pins this ledger
   for the whole team on OSAP's server; members who switch its alerts on are told when the record around it changes (a new
   official line, a first dispute, a changed figure, the story going quiet or coming back; tools/claim_watch_lib.mjs). Shown
   only when signed in; the server decides who is on a team. A link ?ldopen=<cc>:<ledger id> (the alert's tap) opens a ledger.
   API: window.OSAP_LEDGERQ { source(done(ok)), papers(cc), paperRows(cc, ledger), load(cc, done), get(cc), forThread(cc, threadId), list(cc), open(cc, id), close(), isOpen(), _t } */
(function () {
  "use strict";
  var ROLE = { f: "First report OSAP holds", r: "First from this outlet", d: "Denies or disputes (word match)", o: "Official's line (a claim)", n: "Gives a figure", s: "Strike report on a conflict tab" };

  /* ---------- pure helpers (tests/ledger.test.mjs) ---------- */
  function rowsWith(l, c) { var out = []; (l && l.rows || []).forEach(function (r, i) { if (String(r[7] || "").indexOf(c) >= 0) out.push(i); }); return out; }
  /* a figure's path: [{v, i}] in time order with the changes marked, and its low and high */
  function figPath(f) {
    var l = (f && f[2] || []).map(function (x) { return { v: +x[0], i: x[1] }; }).filter(function (x) { return isFinite(x.v); });
    var lo = Infinity, hi = -Infinity, prev = null;
    l.forEach(function (x) { if (x.v < lo) lo = x.v; if (x.v > hi) hi = x.v; x.changed = prev !== null && x.v !== prev; prev = x.v; });
    return { steps: l, lo: l.length ? lo : null, hi: l.length ? hi : null };
  }
  /* strike reports grouped by conflict, one pin per place (within about 25 km), earliest report at each place */
  function sensorGroups(l) {
    var out = [], ix = {};
    (l && l.sensor || []).forEach(function (s) {
      if (!Array.isArray(s) || !/^[0-9a-f]{64}$/.test(s[1] || "")) return;
      var g = ix[s[0]]; if (!g) { g = ix[s[0]] = { cid: String(s[0]), fps: [], pins: [] }; out.push(g); }
      if (g.fps.indexOf(s[1]) < 0) g.fps.push(s[1]);
      if (!isFinite(s[2]) || !isFinite(s[3])) return;
      var same = g.pins.filter(function (p) { return Math.abs(p.la - s[2]) < 0.25 && Math.abs(p.lo - s[3]) < 0.25; })[0];
      if (!same) g.pins.push({ la: +s[2], lo: +s[3], t: s[4], n: 1 });
      else { same.n++; if (String(s[4] || "") < String(same.t || "~")) same.t = s[4]; }
    });
    return out;
  }
  /* the AI proposals kept for a ledger: well-formed rows only, never one already in the ledger, at most 5 */
  function xRows(f, l) {
    var x = f && f.x && l && f.x[l.id], have = {};
    (l && l.rows || []).forEach(function (r) { have[r[4]] = 1; });
    return (Array.isArray(x) ? x : []).filter(function (r) { return Array.isArray(r) && r.length >= 10 && /^https?:\/\//i.test(String(r[4] || "")) && !have[r[4]] && isFinite(+r[8]); }).slice(0, 5);
  }
  /* the trail as one saved item for My work or a team case (owner 2026-12-06, Team plan: "a shared claim trail with team notes"):
     the analyst's note first, marked as theirs, then the sources' claims, marked as claims, cut to fit the item (max chars). */
  var NOTE_MAX = 1000, ITEM_MAX = 4000;
  function plainTxt(s) { return String(s == null ? "" : s).replace(/<\/?[a-z][^>]*>/gi, " ").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").replace(/[ \t]+/g, " ").trim(); }
  function trailText(l, note, max) {
    max = max || ITEM_MAX;
    var rows = (l && l.rows) || [], out = [], one = function (r) { return "- " + plainTxt(r[5]).slice(0, 200) + " (" + plainTxt(r[0]).slice(0, 60) + (r[1] === "state" ? ", state media: a claim" : "") + ", " + String(r[3] || "").slice(0, 16).replace("T", " ") + "Z)" + (/^https?:\/\//i.test(String(r[4] || "")) ? " " + String(r[4]).slice(0, 300) : ""); };
    var n = plainTxt(note).slice(0, NOTE_MAX);
    out.push("ANALYST NOTE (the analyst's own words, not a finding)");
    out.push(n || "(none)");
    /* the source documents the analyst read by hand (assets/osap-source-docs.js): their reading, never the ledger's */
    var sr = W && W.OSAP_SOURCE && l ? W.OSAP_SOURCE.lines(l.id) : [];
    if (sr.length) { out.push("SOURCE DOCUMENTS READ (the analyst's own reading; a document shows what it says and does not settle the claim)"); out.push.apply(out, sr.slice(0, 4)); if (sr.length > 4) out.push("- and " + (sr.length - 4) + " more on the analyst's device"); }
    out.push("");
    out.push("CLAIM TRAIL (sources' claims as reported, not verified; OSAP does not rate claims true or false)");
    out.push(plainTxt(l && l.t).slice(0, 300) + (l && /^https?:\/\//i.test(String(l.u || "")) ? " " + String(l.u).slice(0, 300) : ""));
    out.push("Followed " + ((l && l.dn) || 0) + " days, " + said(ledNames(l), ((l && l.n) || 0) + " outlets, " + ((l && l.r) || 0) + " reports", true) + ". Ledger " + plainTxt(l && l.id).slice(0, 40) + ", fingerprint " + plainTxt(l && l.fp).slice(0, 64) + ".");
    var first = rowsWith(l, "f"), rep = rowsWith(l, "r").filter(function (i) { return first.indexOf(i) < 0; }), off = rowsWith(l, "o"), dis = rowsWith(l, "d");
    if (first.length) { out.push("Earliest report OSAP holds:"); out.push(one(rows[first[0]])); }
    if (off.length) { out.push("The official line (their claims):"); off.slice(0, 5).forEach(function (i) { out.push(one(rows[i])); }); }
    if (dis.length) { out.push("Deny or dispute (word match):"); dis.slice(0, 5).forEach(function (i) { out.push(one(rows[i])); }); }
    var figs = ((l && l.figs) || []).map(function (fg) { var p = figPath(fg); return p.steps.length ? "- " + plainTxt(fg[1]).slice(0, 60) + ": " + p.lo + (p.hi !== p.lo ? " to " + p.hi : "") + " across " + p.steps.length + " reports" : ""; }).filter(Boolean);
    if (figs.length) { out.push("Figures that differ:"); out.push.apply(out, figs); figMoveText(l).forEach(function (x) { out.push("- How first numbers move (OSAP's own record, not a forecast): " + plainTxt(x).slice(0, 400)); }); }
    if (rep.length) { out.push("Who else carried it:"); rep.slice(0, 8).forEach(function (i) { out.push(one(rows[i])); }); if (rep.length > 8) out.push(named() ? "- and others" : "- and " + (rep.length - 8) + " more outlets"); }
    var pp = paperRows(cur && cur.cc, l); if (pp.length) { out.push("Possible source documents (machine proposals, may relate):"); pp.forEach(function (x) { out.push("- " + x.title + " (" + x.kind + ", " + x.date.replace("T", " ") + "Z) " + x.u); }); }
    var vt = voicesText(l && l.v); if (vt && vt.head && !named()) { out.push("How many voices (" + vt.head + (vt.why ? " " + vt.why : "") + (vt.state ? " " + vt.state : "") + " An upper bound, not a rating.)"); }
    var t = out.join("\n");
    return t.length > max ? t.slice(0, max - 2) + " \u2026" : t;
  }
  /* How many voices, really (tools/voices_lib.mjs, rules voices-v2): l.v = { n, o, st, cr, cp, sh, ss, un, g: [[kind, label, names, count]] }.
     An upper bound read from headlines and owner records; never a rating of the story or of any outlet. */
  var VKIND = { copy: "Same wording as ", credit: "Headline credits ", owner: "Same owner: ", state: "State media of one government: " };
  function stateName(cc) { try { return new Intl.DisplayNames(["en"], { type: "region" }).of(String(cc).toUpperCase()); } catch (e) { return plainTxt(cc); } }
  /* the count of sources, or the outlets by name while the count is withheld (assets/osap-srcs.js) */
  function said(a, text, more) { var S = typeof window !== "undefined" && window.OSAP_SRCS; return S ? S.say(a, text, more) : text; }
  function named() { var S = typeof window !== "undefined" && window.OSAP_SRCS; return !!(S && S.list()); }
  function ledNames(l) { return ((l && l.rows) || []).map(function (r) { return r[0]; }); }
  function voicesText(v) {
    if (!v || !(v.o > 0)) return null;
    var pl = function (n, one, many) { return n + " " + (n === 1 ? one : many); };
    var head = v.n < v.o ? "At most " + pl(v.n, "separate voice", "separate voices") + " behind " + pl(v.o, "outlet", "outlets") + "."
      : "No fold found: each of the " + pl(v.o, "outlet", "outlets") + " has its own wording and owner, and none credits another in its headline.";
    var why = [v.cp ? pl(v.cp, "outlet ran", "outlets ran") + " the same wording as an earlier one" : "", v.cr ? pl(v.cr, "headline credits", "headlines credit") + " a news agency or another outlet" : "",
      v.sh ? pl(v.sh, "outlet shares", "outlets share") + " an owner or web address with an earlier one" : "", v.ss ? pl(v.ss, "outlet is", "outlets are") + " state media of the same government as an earlier one" : "", v.un ? pl(v.un, "headline credits", "headlines credit") + " unnamed reports" : ""].filter(Boolean);
    var groups = (v.g || []).map(function (g) { var more = (g[3] || 0) - (g[2] || []).length; return (VKIND[g[0]] || "") + (g[0] === "state" ? stateName(g[1]) : plainTxt(g[1])) + ": " + (g[2] || []).map(plainTxt).join(", ") + (more > 0 ? (named() ? " and others" : " and " + more + " more") : ""); });
    return { head: head, why: why.length ? why.join("; ") + "." : "", state: v.st ? pl(v.st, "of these voices is", "of these voices are") + " state media: a government's claim." : "", groups: groups,
      note: "An upper bound from headlines and owner records (rules " + plainTxt(v.rules || "") + "): outlets in their own words may still rest on one source, so the real number can be lower. One voice can be right and many can repeat a mistake. Not a rating of the story or of any outlet." };
  }
  /* How first numbers move (tools/figmove_lib.mjs, rules figmove-v1): data/live/figmove.js (window.OSAP_FIGMOVE) carries one plain
     sentence per kind of figure with enough stories behind it; for each kind this ledger's figures differ in, that sentence. */
  function figMoveText(l, fm) {
    if (fm === undefined) fm = W ? W.OSAP_FIGMOVE : null; var s = fm && fm.s, seen = {}, out = [];
    if (!s || typeof s !== "object") return out;
    ((l && l.figs) || []).forEach(function (fg) { var k = fg && fg[0]; if (k && !seen[k] && typeof s[k] === "string" && s[k]) { seen[k] = 1; out.push(s[k]); } });
    return out;
  }
  /* The paper behind the headline (tools/papers_lib.mjs, rules paper-v1): data/live/papers/<cc>.js (window.OSAP_PAPERS[cc]) holds,
     per ledger, machine proposals of official records, statements and research OSAP reads that may be the document its reports
     describe: [feed, kind, title, link, date, days from the first report, [shared words], [rare words], headlines name the kind].
     Only http(s) links are kept; every value is text. */
  function paperRows(cc, l, P) {
    if (P === undefined) P = W && W.OSAP_PAPERS ? W.OSAP_PAPERS[cc] : null;
    var p = P && P.p && l && P.p[l.id];
    return (Array.isArray(p) ? p : []).filter(function (x) { return Array.isArray(x) && /^https?:\/\//i.test(String(x[3] || "")) && x[2]; }).slice(0, 3).map(function (x) {
      var d = +x[5] || 0, words = (Array.isArray(x[6]) ? x[6] : []).slice(0, 6).map(plainTxt);
      return { kind: plainTxt(x[1]).slice(0, 60), title: plainTxt(x[2]).slice(0, 300), u: String(x[3]).slice(0, 500), date: String(x[4] || "").slice(0, 16),
        why: "Shares the words " + words.join(", ") + "; dated " + (d === 0 ? "the day of" : Math.abs(d) + (Math.abs(d) === 1 ? " day " : " days ") + (d < 0 ? "before" : "after")) + " the first report OSAP holds" + (x[8] ? "; the headlines name this kind of document" : "") + "." };
    });
  }
  var T = { paperRows: paperRows, figMoveText: figMoveText, rowsWith: rowsWith, figPath: figPath, sensorGroups: sensorGroups, xRows: xRows, trailText: trailText, voicesText: voicesText, NOTE_MAX: NOTE_MAX, ITEM_MAX: ITEM_MAX };
  if (typeof module === "object" && module.exports) module.exports = T;
  if (typeof window === "undefined") return;

  var W = window, D = document, KIND = { state: "State media", public: "Public broadcaster", other: "Private or independent" };
  var files = {}, waiting = {}, xfiles = {}, box = null, cur = null, sensP = null, allOpen = false, back = null;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var TA = D.createElement("textarea");
  function txt(s) { s = String(s == null ? "" : s); for (var k = 0; k < 2 && /&(#x?[0-9a-f]+|[a-z]+);/i.test(s); k++) { TA.innerHTML = s; s = TA.value; } return s.replace(/<\/?[a-z][^>]*>/gi, " "); }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function ms(d) { return Date.parse(String(d || "").slice(0, 16) + "Z"); }
  function when(d) { var X = W.OSAP_TIME, t = ms(d); return isFinite(t) && X && X.dualT ? X.dualT(t, { date: true }) : String(d || "").replace("T", " ") + "Z"; }
  function day(d) { var t = Date.parse(d + "T00:00Z"); return isFinite(t) ? new Date(t).toUTCString().slice(0, 11) : d; }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many || one + "s"); }
  function cName(id) { var Q = W.OSAP_THREADSQ; if (!id) return ""; var w = (W.ASAP_WORLD || []).filter(function (x) { return x && x.id === id; })[0]; return w ? w.name : String(id).toUpperCase(); }

  /* ---------- the files: one per country, fetched when Story coverage or Go deeper is opened (ten-minute cache key) ---------- */
  function get(cc) { var f = files[cc]; return f && f !== 1 && f !== 2 ? f : null; }
  function load(cc, done) {
    if (!/^[a-z]{2,3}$/.test(cc || "")) { if (done) done(null); return; }
    if (get(cc) || files[cc] === 2) { if (done) done(get(cc)); return; }
    (waiting[cc] = waiting[cc] || []).push(done || function () {});
    if (files[cc] === 1) return;
    files[cc] = 1;
    var s = D.createElement("script"); s.async = true;
    s.src = "data/live/ledger/" + encodeURIComponent(cc) + ".js?t=" + Math.floor(Date.now() / 6e5);
    s.onload = s.onerror = function () {
      s.remove();
      var f = W.OSAP_LEDGER; W.OSAP_LEDGER = undefined;
      files[cc] = f && f.cc === cc && Array.isArray(f.ledgers) ? f : 2;
      var l = waiting[cc] || []; waiting[cc] = [];
      l.forEach(function (fn) { try { fn(get(cc)); } catch (e) {} });
    };
    D.head.appendChild(s);
  }
  /* the AI proposals beside the ledgers: their own file, absent while the feature is off */
  function getX(cc) { var f = xfiles[cc]; return f && f !== 1 && f !== 2 ? f : null; }
  function loadX(cc, done) {
    if (!/^[a-z]{2,3}$/.test(cc || "") || xfiles[cc] === 1) return;
    if (xfiles[cc]) { if (done) done(); return; }
    xfiles[cc] = 1;
    var s = D.createElement("script"); s.async = true;
    s.src = "data/live/ledger-x/" + encodeURIComponent(cc) + ".js?t=" + Math.floor(Date.now() / 6e5);
    s.onload = s.onerror = function () {
      s.remove();
      var f = W.OSAP_LEDGER_X; W.OSAP_LEDGER_X = undefined;
      xfiles[cc] = f && f.cc === cc && f.x && typeof f.x === "object" ? f : 2;
      if (done) done();
    };
    D.head.appendChild(s);
  }
  var HIDE = "osap-ldx-hide";
  function hidden() { try { var o = JSON.parse(localStorage.getItem(HIDE) || "{}"); return o && typeof o === "object" ? o : {}; } catch (e) { return {}; } }
  function hide(k) { var o = hidden(); o[k] = Date.now(); var ks = Object.keys(o).sort(function (a, b) { return o[b] - o[a]; }).slice(0, 500), n = {}; ks.forEach(function (x) { n[x] = o[x]; }); try { localStorage.setItem(HIDE, JSON.stringify(n)); } catch (e) {} }
  function list(cc) { var f = get(cc); return f ? f.ledgers : []; }
  function find(cc, id) { return list(cc).filter(function (l) { return l.id === id; })[0] || null; }
  /* the ledger a story belongs to: the one that names it, else the one that holds most of its reports (a story changes its mark as it grows) */
  function forThread(cc, tid) {
    var all = list(cc), hit = all.filter(function (l) { return tid && l.thread === tid; })[0], t = !hit && all.length && W.OSAP_THREADSQ && W.OSAP_THREADSQ.find(cc, tid); if (hit || !t) return hit || null;
    var U = {}, best = null, top = Math.max(3, t.rows.length / 2); t.rows.forEach(function (r) { U[r[5]] = 1; });
    all.forEach(function (l) { var n = l.rows.filter(function (r) { return U[r[4]]; }).length; if (n >= top) { best = l; top = n + .5; } });
    return best;
  }

  /* ---------- the view ---------- */
  var CSS = "#ldv{position:fixed;inset:0;z-index:6001;display:flex;justify-content:center;background:rgba(0,0,0,.45)}" +
    "#ldv .ldp{position:relative;display:flex;flex-direction:column;width:min(100%,920px);height:100%;max-height:var(--app-h,100%);background:var(--surface,#fff);color:var(--ink,#111);box-shadow:0 0 30px rgba(0,0,0,.35)}" +
    "#ldv .ldtop{flex:0 0 auto;padding:0 14px 10px;border-bottom:1px solid var(--line,#ccc)}" +
    "#ldv .ldbar{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:10px 14px 0;background:var(--surface,#fff)}#ldv .ldkick{flex:1 1 auto;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--muted,#555)}" +
    "#ldv .ldx{flex:0 0 auto;min-width:40px;min-height:40px;font-size:22px;line-height:1;background:none;border:1px solid var(--line,#ccc);border-radius:6px;color:var(--ink,#111);cursor:pointer}" +
    "#ldv h2{margin:2px 0 4px;font-size:17px;line-height:1.3;overflow-wrap:anywhere}#ldv h2 a{color:inherit}" +
    "#ldv .ldm{font-size:12.5px;color:var(--muted,#555);margin:2px 0}" +
    "#ldv .ldwarn{margin:6px 0 0;padding:6px 10px;border-left:3px solid #b45309;background:var(--surface2,#f4f4f4);font-size:12.5px;line-height:1.4}" +
    "#ldv .ldbtn{display:inline-flex;align-items:center;min-height:36px;margin:8px 6px 0 0;padding:4px 14px;font:inherit;font-size:13px;font-weight:700;border:1px solid var(--accent,#1D5A86);border-radius:6px;background:var(--accent-soft,#D6E3EE);color:var(--ink,#111);cursor:pointer}" +
    "#ldv .ldbody{flex:1 1 auto;overflow:auto;-webkit-overflow-scrolling:touch;padding:12px 14px 28px;font-size:13.5px;line-height:1.45}" +
    "#ldv section{margin:0 0 18px}#ldv h3{margin:0 0 4px;font-size:14.5px;display:flex;align-items:baseline;gap:8px}#ldv h3 .ldn{margin-left:auto;font-size:12px;font-weight:600;color:var(--muted,#555)}" +
    "#ldv .ldo{font-size:12.5px;color:var(--muted,#555);margin:0 0 6px}" +
    "#ldv ul.ldl{list-style:none;margin:0;padding:0}#ldv ul.ldl>li{position:relative;padding:8px 0 8px 18px;border-top:1px solid var(--line-soft,var(--line,#ddd))}" +
    "#ldv ul.ldl>li::before{content:'';position:absolute;left:3px;top:14px;width:8px;height:8px;border-radius:50%;background:var(--ldc,#5aa9e6)}" +
    "#ldv .ldt{display:block;font-weight:600;overflow-wrap:anywhere;color:inherit}#ldv .lds{display:block;font-size:12px;color:var(--muted,#555);overflow-wrap:anywhere}" +
    "#ldv .ldai{--ldc:#64748b}#ldv .ldai .ldt{font-weight:500}#ldv .ldf{--ldc:#d97706}#ldv .ldd{--ldc:#dc2626}#ldv .ldof{--ldc:#7c3aed}#ldv .ldfg{--ldc:#a16207}" +
    "#ldv table.lddays{width:100%;border-collapse:collapse;font-size:12.5px}#ldv .lddays th,#ldv .lddays td{padding:5px 6px;border-top:1px solid var(--line-soft,var(--line,#ddd));text-align:right;white-space:nowrap}" +
    "#ldv .lddays th:first-child,#ldv .lddays td:first-child{text-align:left}#ldv .lddays thead th{border-top:0;color:var(--muted,#555);font-weight:600;white-space:normal;vertical-align:bottom;line-height:1.2}" +
    "#ldv .ldbarc{width:38%}#ldv .ldbarc span{display:block;height:8px;border-radius:2px;background:var(--accent,#1D5A86);min-width:2px}" +
    "#ldv .ldvh{margin:0 0 6px;font-size:13.5px}#ldv .ldvg{margin:0 0 6px;padding-left:18px;font-size:13px}#ldv .ldvg li{margin:2px 0;overflow-wrap:anywhere}" +
    "#ldv .ldpap li{display:grid;gap:2px}#ldv .ldpap .ldo{font-size:12.5px}" +
    "#ldv .ldfig{padding:8px 0;border-top:1px solid var(--line-soft,var(--line,#ddd))}#ldv .ldfig b{font-size:13.5px}" +
    "#ldv .ldfm{margin-top:8px;padding:8px 10px;border-radius:6px;background:var(--accent-soft,rgba(0,0,0,.04));font-size:13.5px}#ldv .ldfm p{margin:0 0 4px}#ldv .ldfm p:last-child{margin:0}" +
    "#ldv .ldstep{display:inline-block;margin:4px 6px 0 0;padding:2px 8px;border:1px solid var(--line,#ccc);border-radius:12px;font-size:12px}#ldv .ldstep.ch{border-color:#a16207;font-weight:700}" +
    "#ldv .ldmore{display:inline-flex;align-items:center;min-height:36px;margin:6px 0 0;padding:3px 12px;font:inherit;font-size:12.5px;font-weight:600;border:1px solid var(--line,#ccc);border-radius:6px;background:var(--surface,#fff);color:var(--ink,#111);cursor:pointer}" +
    "#ldv .ldfoot{margin-top:18px;padding-top:10px;border-top:1px solid var(--line,#ccc);font-size:12px;color:var(--muted,#555)}#ldv .ldfoot code{overflow-wrap:anywhere}" +
    "#ldv .ldsave{margin:10px 0 0}#ldv .ldsave summary{cursor:pointer;font-weight:600;font-size:13px;min-height:32px;display:flex;align-items:center}#ldv .ldsave textarea{display:block;width:100%;box-sizing:border-box;margin:4px 0;font:inherit;font-size:13px;padding:6px 8px;border:1px solid var(--line,#ccc);border-radius:6px;background:var(--surface,#fff);color:var(--ink,#111)}" +
    "#ldv .ldpick li{padding-left:0}#ldv .ldpick li::before{display:none}" +
    "@media (max-width:560px){#ldv .ldbarc{width:22%}#ldv .lddays .ldhide{display:none}#ldv .lddays th,#ldv .lddays td{padding:5px 4px}}" +
    /* phones and short windows: the story's facts and the claims note scroll away with the ledger; only the Claim ledger bar and
       its close button stay put (a fixed header took 281 px, a third to two fifths of a phone screen) */
    "@media (max-width:560px),(max-height:700px){#ldv .ldp{overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}" +
    "#ldv .ldbody{flex:0 0 auto;overflow:visible}#ldv .ldbar{position:sticky;top:0;z-index:2;padding-bottom:6px;border-bottom:1px solid transparent}" +
    "#ldv .ldp.ldscr .ldbar{border-bottom-color:var(--line,#ccc)}}";

  var shown = null; /* the ledger on screen, whose rows rowHtml draws */
  function rowHtml(r, cls) {
    /* [outlet, kind, outlet's country, date, link, headline, machine translated, roles] */
    var u = safeUrl(r[4]), roles = String(r[7] || "").split("").filter(function (c) { return ROLE[c] && c !== "r"; }).map(function (c) { return ROLE[c]; });
    var mk = W.OSAP_LINEAGE && shown ? W.OSAP_LINEAGE.mark(shown, "ledger", shown.rows.indexOf(r)) : "";
    return '<li class="' + (cls || "") + '">' + (u ? '<a class="ldt" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(txt(r[5])) + "</a>" : '<span class="ldt">' + esc(txt(r[5])) + "</span>") +
      '<span class="lds">' + esc(r[0]) + " · " + esc(KIND[r[1]] || "Outlet") + (r[1] === "state" ? " (a claim)" : "") + (r[2] ? " · " + esc(cName(r[2])) : "") + " · " + esc(when(r[3])) +
      (r[6] ? " · machine translated" : "") + "</span>" + (roles.length ? '<span class="lds">' + esc(roles.join(" · ")) + "</span>" : "") + (mk ? '<span class="lds">' + mk + "</span>" : "") + "</li>";
  }
  function section(title, n, note, inner) {
    return "<section><h3>" + esc(title) + (n != null ? '<span class="ldn">' + esc(n) + "</span>" : "") + "</h3>" + (note ? '<p class="ldo">' + note + "</p>" : "") + inner + "</section>";
  }
  function capped(ix, l, cls, key, max) {
    var open = allOpen === key, show = open ? ix : ix.slice(0, max);
    return '<ul class="ldl">' + show.map(function (i) { return rowHtml(l.rows[i], cls); }).join("") + "</ul>" +
      (ix.length > max ? '<button type="button" class="ldmore" data-ldall="' + esc(open ? "" : key) + '">' + (open ? "Show fewer" : "Show all " + ix.length) + "</button>" : "");
  }
  function sensorHtml(l) {
    var G = sensorGroups(l), X = W.OSAP_SPACE, C = W.OSAP_CONFLICT_TABS;
    if (!G.length) return section("Sensor and satellite checks", null, "", '<p>None of these reports is a strike report on a conflict tab, so no sensor reading is paired with this story. Nothing listed does not mean nothing happened.</p>');
    var h = "";
    if (!W.OSAP_CF_SENSORS) h += '<p class="ldo">' + (sensP ? "Loading the sensor readings…" : "") + "</p>";
    G.slice(0, 3).forEach(function (g) {
      var name = (C && C.name && C.name(g.cid)) || g.cid, bx = C && C.sensorBox && W.OSAP_CF_SENSORS ? C.sensorBox(g.cid, g.fps) : "";
      h += '<p><b>' + plural(g.fps.length, "strike report") + " in the " + esc(name) + " tab</b></p>";
      h += bx || (W.OSAP_CF_SENSORS ? "<p>No open sensor reading is paired with " + (g.fps.length === 1 ? "this report" : "these reports") + " now. Readings are kept for 72 hours; nothing listed does not mean nothing happened.</p>" : "");
      if (X) g.pins.slice(0, 2).forEach(function (p, k) { h += X.html({ la: p.la, lo: p.lo, t: p.t, first: p.n > 1, what: g.pins.length > 1 ? "place " + (k + 1) : "" }, false); });
      if (C && C.open) h += '<button type="button" class="ldmore" data-ldcf="' + esc(g.cid) + '">Open the ' + esc(name) + " tab</button>";
    });
    return section("Sensor and satellite checks", plural(l.sensor.length, "strike report"),
      "Reports in this story that are strike reports on a conflict tab. Each sensor reading may relate; none confirms a report. A pass is when a satellite flies over, not a picture of the event.", h);
  }
  function ledgerHtml(cc, l, f) {
    shown = l;
    var first = rowsWith(l, "f"), rep = rowsWith(l, "r").filter(function (i) { return first.indexOf(i) < 0; }), off = rowsWith(l, "o"), dis = rowsWith(l, "d");
    var mx = Math.max.apply(null, (l.days || []).map(function (d) { return d[1]; }).concat([1]));
    var H = "";
    /* The four checks an analyst writes down first (onboarding day 3: first report, how many voices, the official line, deny or
       dispute) sit together at the top in that order, the official line keeping its instrument check beside it; on 28 Dec 2026 a new analyst could not find the last two of them under the
       day table and the source documents. */
    H += section("First report OSAP holds", null, "OSAP's headline index reaches back " + esc(f.days || 30) + " days and covers only the outlets it reads, so an earlier report can exist.",
      first.length ? '<ul class="ldl">' + rowHtml(l.rows[first[0]], "ldf") + "</ul>" : "<p>Not in the rows kept.</p>");
    H += voicesHtml(l);
    H += section("The official line", plural(l.no, "headline"), "Headlines reporting what officials, agencies and governments say, matched by their words. <b>These are their claims, not established fact</b>, and a government's figure is its claim.",
      off.length ? capped(off, l, "ldof", "off", 6) : "<p>No headline in this story reports an official's statement in words OSAP matches.</p>");
    /* Gap meter (assets/osap-gap.js, rules gap-v1): an official line that names something an instrument measures, beside the reading */
    if (W.OSAP_GAP) H += W.OSAP_GAP.html(cc, l);
    H += section("Deny or dispute", plural(l.nd, "headline"), "Headlines with words like deny, reject, false or no evidence. This is a word match, not a judgment: read each one in full to see who disputes what.",
      dis.length ? capped(dis, l, "ldd", "dis", 6) : "<p>No headline in this story denies or disputes it in words OSAP matches. That does not mean nobody did.</p>");
    /* which outlets show in their own headline that they repeat another (assets/osap-lineage.js, rules lineage-v1) */
    if (W.OSAP_LINEAGE) H += W.OSAP_LINEAGE.section(l, "ledger", section);
    H += section("Who else carried it", named() ? null : plural(rep.length, "outlet"), "Each outlet's first headline on it, in time order.", rep.length ? capped(rep, l, "", "rep", 8) : "<p>No other outlet in the rows kept.</p>");
    H += section("Day by day", plural(l.dn, "day"), "Every report that joined, by UTC day." + (named() ? "" : " New outlets are those carrying it for the first time."),
      '<table class="lddays"><thead><tr><th>Day</th><th>Reports</th><th class="ldbarc"></th>' + (named() ? "" : "<th>New outlets</th>") + '<th>Deny or dispute</th><th class="ldhide">Officials</th></tr></thead><tbody>' +
      (l.days || []).map(function (d) { return "<tr><td>" + esc(day(d[0])) + "</td><td>" + d[1] + '</td><td class="ldbarc"><span style="width:' + Math.round(d[1] / mx * 100) + '%"></span></td>' + (named() ? "" : "<td>" + d[2] + "</td>") + "<td>" + d[3] + '</td><td class="ldhide">' + d[4] + "</td></tr>"; }).join("") + "</tbody></table>");
    H += papersHtml(cc, l);
    /* Follow it to the source (assets/osap-source-docs.js): the documents the analyst opened by hand, and what each one says */
    if (W.OSAP_SOURCE) { var sn = W.OSAP_SOURCE.readings(l.id).length; H += section("The source itself", sn ? plural(sn, "reading") : null, "Headlines say what an outlet says a document says. Search official documents or paste an address, read the passage, and record what it says next to the headline. Your own reading, kept beside the trail and never counted in it.", W.OSAP_SOURCE.html(l.id)); }
    var figs = (l.figs || []).map(function (fg) {
      var p = figPath(fg); if (!p.steps.length) return "";
      return '<div class="ldfig"><b>' + esc(fg[1]) + ": " + p.lo + (p.hi !== p.lo ? " to " + p.hi : "") + "</b> across " + plural(p.steps.length, "report") + '<div>' +
        p.steps.map(function (x) { var r = l.rows[x.i] || []; return '<span class="ldstep' + (x.changed ? " ch" : "") + '" title="' + esc((r[0] || "") + ", " + when(r[3])) + '">' + x.v + " · " + esc(r[0] || "") + " · " + esc(String(r[3] || "").slice(5, 10)) + "</span>"; }).join("") + "</div></div>";
    }).join("");
    var fm = figs ? figMoveText(l) : [];
    H += section("Figures that differ", null, "Numbers read from the headlines by fixed rules, in time order; a bold step is a change. A rising toll can be new information, a correction or another event wrongly joined: open the reports.",
      (figs || "<p>The reports give no figure, or all give the same one.</p>") +
      (fm.length ? '<div class="ldfm"><p><b>How first numbers move</b> (OSAP\'s own record, not a forecast for this story)</p>' + fm.map(function (x) { return "<p>" + esc(x) + "</p>"; }).join("") + "</div>" : ""));
    H += xHtml(cc, l);
    H += sensorHtml(l);
    /* Incident records it may describe (assets/osap-incident-links.js): machine proposals between this ledger's shipping claims and
       the incident registry, and the analyst's links; loaded only for a ledger with a shipping word in its headlines */
    if (W.OSAP_INCLINKS) H += W.OSAP_INCLINKS.html(cc, l, allOpen);
    H += '<section><details class="ldallr"' + (allOpen === "all" ? " open" : "") + '><summary><b>All reports kept</b> (' + l.rows.length + (l.r > l.rows.length ? " of " + l.r : "") + ")</summary>" +
      '<ul class="ldl">' + l.rows.map(function (r) { return rowHtml(r, /d/.test(r[7]) ? "ldd" : /o/.test(r[7]) ? "ldof" : /f/.test(r[7]) ? "ldf" : ""); }).join("") + "</ul></details></section>";
    H += '<div class="ldfoot"><p>' + esc(f.method || "") + "</p><p>Rules " + esc(f.rules || "") + ". No AI wrote any of this. Record fingerprint (SHA-256 of every report link in this ledger): <code>" + esc(l.fp || "") + "</code></p>" +
      "<p>Built " + esc(when(String(f.asof || "").replace(" ", "T"))) + ". Followed since " + esc(when(String(l.born || "").replace(" ", "T"))) + ".</p></div>";
    return H;
  }
  function papersHtml(cc, l) {
    if (!W.OSAP_PAPERS || !W.OSAP_PAPERS[cc]) return "";
    var pr = paperRows(cc, l);
    return section("Possible source documents", pr.length ? plural(pr.length, "proposal") : null,
      "Official records, statements and research OSAP reads, dated close to these reports and sharing their distinctive words. A <b>machine proposal</b> by fixed word rules (paper-v1), not AI and not an analyst: a document may relate; that does not show the story rests on it, and a story can rest on a document OSAP does not read.",
      pr.length ? '<ul class="ldl ldpap">' + pr.map(function (x) { return '<li><a href="' + esc(x.u) + '" target="_blank" rel="noopener noreferrer">' + esc(x.title) + '</a><span class="lds">' + esc(x.kind) + " · " + esc(when(x.date)) + "</span><span class=\"ldo\">" + esc(x.why) + "</span></li>"; }).join("") + "</ul>"
        : "<p>None of the official records or research OSAP reads matches this story. That does not mean no document exists: OSAP reads only some publishers.</p>");
  }
  function voicesHtml(l) {
    var vt = voicesText(l && l.v);
    if (!vt) return section("How many voices, really", null, "", "<p>Not counted for this story yet. Many outlets copy each other, so the separate voices can be fewer than the outlets.</p>");
    return section("How many voices, really", l.v.n < l.v.o && !named() ? "at most " + l.v.n + " of " + l.v.o : null,
      "Outlets fold together when a headline credits another outlet, runs an earlier outlet's wording, or shares its owner. What is left is the most separate voices there can be, not a count of confirmations.",
      (named() ? "" : '<p class="ldvh"><b>' + esc(vt.head) + "</b>" + (vt.why ? " " + esc(vt.why) : "") + (vt.state ? " " + esc(vt.state) : "") + "</p>") +
      (vt.groups.length ? '<ul class="ldvg">' + vt.groups.map(function (g) { return "<li>" + esc(g) + "</li>"; }).join("") + "</ul>" : "") +
      '<p class="ldo">' + esc(vt.note) + "</p>");
  }
  function xHtml(cc, l) {
    var xf = getX(cc), X = xRows(xf, l); if (!X.length) return "";
    var hid = hidden(), showHid = allOpen === "xhid", vis = X.filter(function (r) { return showHid || !hid[l.id + " " + r[4]]; }), nh = X.length - X.filter(function (r) { return !hid[l.id + " " + r[4]]; }).length;
    var tag = '<span class="aitag" tabindex="0" title="AI proposal: an embedding model placed these headlines close in meaning to this story. Not checked by a person and not part of this ledger.">AI proposal</span>';
    var rows = vis.map(function (r) {
      /* [outlet, kind, outlet's country, date, link, headline shown, original, machine translated, c, m] */
      var u = safeUrl(r[4]), k = l.id + " " + r[4];
      return '<li class="ldai">' + (u ? '<a class="ldt" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(txt(r[5])) + "</a>" : '<span class="ldt">' + esc(txt(r[5])) + "</span>") +
        (r[6] ? '<span class="lds">Original: ' + esc(txt(r[6])) + "</span>" : "") +
        '<span class="lds">' + esc(r[0]) + " · " + esc(KIND[r[1]] || "Outlet") + (r[1] === "state" ? " (a claim)" : "") + (r[2] ? " · " + esc(cName(r[2])) : "") + " · " + esc(when(r[3])) + (r[7] ? " · machine translated" : "") + "</span>" +
        '<span class="lds">Close in meaning ' + (+r[8]).toFixed(2) + (xf.cut && xf.cut.cut != null ? " (cut-off " + (+xf.cut.cut).toFixed(2) + ")" : "") + "</span>" +
        (hid[k] ? "" : '<button type="button" class="ldmore" data-ldxhide="' + esc(k) + '">Not the same</button>') + "</li>";
    }).join("");
    return section("Possibly the same story, found by meaning", plural(X.length, "proposal"),
      tag + " Headlines the word rule did not join, in any language, that an embedding model placed close in meaning to this story's reports. <b>Not part of this ledger</b>: not counted in its reports, days, figures or denials. Open each one; close in meaning can still be another event.",
      (rows ? '<ul class="ldl">' + rows + "</ul>" : "<p>All proposals hidden on this device.</p>") +
      (nh ? '<button type="button" class="ldmore" data-ldall="' + (showHid ? "" : "xhid") + '">' + (showHid ? "Hide the ones marked not the same" : "Show " + plural(nh, "hidden proposal")) + "</button>" : "") +
      '<p class="ldo">Model ' + esc(xf.model || "") + ", rules " + esc(xf.rules || "") + ", built " + esc(when(String(xf.asof || "").replace(" ", "T"))) + ". " + esc(xf.method || "") + " \"Not the same\" only hides a proposal on this device.</p>");
  }
  function pickHtml(cc) {
    var L = list(cc);
    if (!L.length) return "<p>No disputed story is being followed for " + esc(cName(cc)) + " yet.</p>";
    return '<p class="ldo">Stories whose reports give different figures, or that a headline denies or disputes, followed for up to ' + esc((get(cc) || {}).days || 30) + " days.</p>" +
      '<ul class="ldl ldpick">' + L.map(function (l) {
        return '<li><span class="ldt">' + esc(txt(l.t)) + '</span><span class="lds">' + plural(l.dn, "day") + " · " + esc(said(ledNames(l), plural(l.n, "outlet") + (l.v && l.v.n < l.v.o ? " (at most " + plural(l.v.n, "voice") + ")" : "") + ", " + plural(l.r, "report"), true)) + " · " + plural(l.nd, "denial or dispute", "denials or disputes") +
          " · " + plural(l.no, "official line") + (l.figs && l.figs.length ? " · figures differ" : "") + (l.sensor && l.sensor.length ? " · strike report" : "") + (xRows(getX(cc), l).length ? " · " + plural(xRows(getX(cc), l).length, "AI proposal") + " by meaning" : "") + '</span><span class="lds">' +
          (l.thread ? "Still in Story coverage" : "Left Story coverage") + " · latest " + esc(when(l.d)) + '</span><button type="button" class="ldmore" data-ldopen="' + esc(l.id) + '">Open ledger</button></li>';
      }).join("") + "</ul>";
  }
  function render() {
    if (!box || !cur) return;
    var f = get(cur.cc), l = cur.id ? find(cur.cc, cur.id) : null, p = box.querySelector(".ldp"), top, body;
    if (!f) { top = "<h2>Claim ledger</h2>"; body = '<p>' + (files[cur.cc] === 1 ? "Loading…" : "The claim ledger for " + esc(cName(cur.cc)) + " has not been built yet, or its file could not be read.") + "</p>"; }
    else if (!l) { top = "<h2>Claim ledgers · " + esc(cName(cur.cc)) + "</h2>" + '<p class="ldwarn">Claims as reported, not verified. OSAP does not rate claims true or false.</p>'; body = pickHtml(cur.cc); }
    else {
      var k = l.k || {}, u = safeUrl(l.u);
      top = "<h2>" + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(txt(l.t)) + "</a>" : esc(txt(l.t))) + "</h2>" +
        '<p class="ldm"><b>Followed ' + plural(l.dn, "day") + "</b> · " + esc(said(ledNames(l), plural(l.n, "outlet") + ", " + plural(l.r, "report"), true)) + " in " + plural(l.countries || 0, "country", "countries") + " · " + esc(cName(cur.cc)) + "</p>" +
        '<p class="ldm">' + (named() ? [] : [k.state ? k.state + " state media" : "", k.public ? k.public + " public" : "", k.other ? k.other + " private or independent" : ""]).filter(Boolean).join(", ").replace(/.$/, "$& · ") + esc(when(l.d0)) + " to " + esc(when(l.d)) + "</p>" +
        '<p class="ldwarn">Claims as reported, not verified. OSAP does not rate claims true or false. Officials\' lines and government figures are their claims.</p>' +
        (l.thread && W.OSAP_THREADSQ ? '<button type="button" class="ldbtn" data-ldgo="' + esc(l.thread) + '">Back to the whole trail</button>' : '<p class="ldm">This story has left the 72-hour Story coverage window. OSAP keeps following it here.</p>') +
        (W.OSAP_SOURCE ? '<button type="button" class="ldbtn" data-srcopen>Follow it to the source</button>' : "") + (cur.list ? '<button type="button" class="ldbtn" data-ldlist>All ledgers</button>' : "") + saveHtml() + pinHtml();
      body = ledgerHtml(cur.cc, l, f);
    }
    p.innerHTML = '<div class="ldbar"><div class="ldkick">Follow the trail · claim ledger</div><button type="button" class="ldx" data-ldclose aria-label="Close">×</button></div><div class="ldtop">' + top + "</div>" +
      '<div class="ldbody">' + body + "</div>";
  }
  /* Save the trail with a note: into the workspace open now. In a team case (assets/osap-cases.js) everyone in the case sees it,
     stamped with the saver's call sign; otherwise it stays in My work on this device. Nothing is approved or shared by itself. */
  var saved = "";
  function where() {
    var c = W.OSAP_CASES && W.OSAP_CASES.activeCase ? W.OSAP_CASES.activeCase() : null;
    return c ? { kase: c, can: c.role !== "viewer" } : { kase: null, can: true };
  }
  function saveHtml() {
    if (!W.OSAP_WORK || !W.OSAP_WORK.addNote) return "";
    var w = where();
    var to = w.kase ? "the team case <b>" + esc(w.kase.name) + "</b>: everyone in it sees the trail and your note, marked with your call sign" : "My work on this device. To share it with your team, open a team case in My work first";
    return '<details class="ldsave"' + (saved ? " open" : "") + '><summary>Save this trail with a note</summary>' +
      (w.can ? '<label class="ldo" for="ld-note">Your note (your own words; the trail below it stays the sources\' claims)</label><textarea id="ld-note" maxlength="' + T.NOTE_MAX + '" rows="3"></textarea>' +
        '<p class="ldo">Saves to ' + to + ".</p>" + '<button type="button" class="ldmore" data-ldsave>Save the trail</button>'
        : '<p class="ldo">You are a viewer in the team case <b>' + esc(w.kase.name) + "</b>, so you cannot add to it. Ask a lead to make you an analyst.</p>") +
      (saved ? '<p class="ldo" role="status">' + esc(saved) + "</p>" : "") + "</details>";
  }
  /* Follow this claim with my team: a request to OSAP's server, which checks the team and seat; nothing else is kept here */
  var pinMsg = "";
  function pinHtml() {
    if (!W.OSAP_TEAM_ALERTS || !W.OSAP_TEAM_ALERTS.pin || !(W.OSAP_TIER && W.OSAP_TIER.signedIn && W.OSAP_TIER.signedIn())) return "";
    return '<div class="ldpin"><button type="button" class="ldmore" data-ldpin>Follow this claim with my team</button>' +
      '<p class="ldo">Team plan: everyone on your team sees it, and each person can switch on alerts when a new official line, a dispute, a changed figure or a quiet spell shows up. Alerts are sources\' claims, never a verdict.</p>' +
      (pinMsg ? '<p class="ldo" role="status">' + esc(pinMsg) + "</p>" : "") + "</div>";
  }
  function pinClaim() {
    var l = cur && find(cur.cc, cur.id); if (!l || !W.OSAP_TEAM_ALERTS) return;
    var id = l.id;
    pinMsg = "Pinning for your team…"; render();
    W.OSAP_TEAM_ALERTS.pin(cur.cc, id, txt(l.t)).then(function (m) { pinMsg = m; }, function (e) { pinMsg = String(e && e.message || e); })
      .then(function () { if (box && cur && cur.id === id) render(); });
  }
  function saveTrail() {
    var l = cur && find(cur.cc, cur.id), w = where(); if (!l || !w.can || !W.OSAP_WORK) return;
    var ta = box.querySelector("#ld-note"), note = ta ? ta.value : "";
    var ok = W.OSAP_WORK.addNote({ title: ("Claim trail: " + txt(l.t)).slice(0, 500), layer: "ledger", status: "Claim trail: sources' claims, not verified", source: "OSAP claim ledger " + l.id, note: trailText(l, note) });
    saved = !ok ? "Not saved: this device's storage is full." : w.kase ? "Saved to the team case " + w.kase.name + ". It reaches the others at the next sync." : "Saved to My work on this device.";
    if (ok && w.kase && W.OSAP_CASES.syncNow) try { W.OSAP_CASES.syncNow(w.kase.id); } catch (e) {}
    render();
  }
  var papP = {};
  function loadPapers(cc) {
    if (!papP[cc]) papP[cc] = new Promise(function (ok) { var s = D.createElement("script"); s.src = "data/live/papers/" + encodeURIComponent(cc) + ".js?m=" + Math.floor(Date.now() / 6e5); s.async = true; s.onload = s.onerror = function () { s.remove(); ok(); }; D.head.appendChild(s); });
    return papP[cc];
  }
  var fmP = null;
  function loadFigMove() {
    if (!fmP) fmP = new Promise(function (ok) { var s = D.createElement("script"); s.src = "data/live/figmove.js?m=" + Math.floor(Date.now() / 6e5); s.async = true; s.onload = s.onerror = function () { s.remove(); ok(); }; D.head.appendChild(s); });
    return fmP;
  }
  function loadSensors() {
    if (sensP) return sensP;
    sensP = new Promise(function (ok) { var s = D.createElement("script"); s.src = "data/live/conflicts/sensors.js?m=" + Math.floor(Date.now() / 6e5); s.async = true; s.onload = s.onerror = function () { s.remove(); ok(); }; D.head.appendChild(s); });
    return sensP;
  }
  function show(cc, id, fromList) {
    cur = { cc: cc, id: id || "", list: !!fromList || !id }; allOpen = false; saved = ""; pinMsg = "";
    render();
    var b = box.querySelector(".ldbody"), pp = box.querySelector(".ldp"); if (b) b.scrollTop = 0; if (pp) { pp.scrollTop = 0; pp.classList.remove("ldscr"); }
    var l = id && find(cc, id); if (l && l.sensor && l.sensor.length && !W.OSAP_CF_SENSORS) loadSensors().then(function () { if (box && cur && cur.id === l.id) render(); });
    if (l && !(W.OSAP_PAPERS && W.OSAP_PAPERS[cc])) loadPapers(cc).then(function () { if (box && cur && cur.id === l.id && W.OSAP_PAPERS && W.OSAP_PAPERS[cc]) render(); });
    if (l) loadSource(function (ok) { if (!ok) return; W.OSAP_SOURCE.adopt("th:" + l.thread, l.id); if (box && cur && cur.id === l.id) render(); });
    if (l && l.figs && l.figs.length && !W.OSAP_FIGMOVE) loadFigMove().then(function () { if (box && cur && cur.id === l.id) render(); });
    if (l && (l.rows || []).some(function (r) { return INCW.test(String(r[5] || "")); })) loadIncLinks(function () { if (box && cur && cur.id === l.id) render(); });
  }
  /* the claims-to-incident-records section's script (assets/osap-incident-links.js), fetched once, then its own files */
  var INCW = /\b(ships?|tankers?|supertankers?|vessels?|carriers?|freighters?|boats?|mines?|naval|maritime|strait|hormuz|shipping|cargo|lpg|lng|dhows?)\b/i, incP = null;
  function loadIncLinks(done) {
    if (!incP) incP = new Promise(function (ok) {
      if (W.OSAP_INCLINKS) return ok();
      var s = D.createElement("script"); s.src = "assets/osap-incident-links.js"; s.async = true; s.onload = s.onerror = function () { s.remove(); ok(); }; D.head.appendChild(s);
    });
    incP.then(function () { if (W.OSAP_INCLINKS) W.OSAP_INCLINKS.load(done); });
  }
  D.addEventListener("osap-inclinks", function () { if (box && cur) render(); });
  /* Follow it to the source (assets/osap-source-docs.js), fetched when a ledger opens or Go deeper asks for it */
  var srcP = null;
  function loadSource(done) {
    if (!srcP) srcP = new Promise(function (ok) {
      if (W.OSAP_SOURCE) return ok();
      var s = D.createElement("script"); s.src = "assets/osap-source-docs.js"; s.async = true; s.onload = s.onerror = function () { s.remove(); if (!W.OSAP_SOURCE) srcP = null; ok(); }; D.head.appendChild(s);
    });
    srcP.then(function () { done(!!W.OSAP_SOURCE); });
  }
  function openSource(cc, l) { W.OSAP_SOURCE.open({ key: l.id, rep: { c: cc, u: l.u, t: txt(l.t), d: l.d0 }, title: txt(l.t), rows: (l.rows || []).map(function (r) { return [0, 0, 0, 0, 0, txt(r[5])]; }), seeds: l.w, d0: l.d0, d: l.d }); }
  D.addEventListener("osap-source", function () { if (box && cur && cur.id) render(); });
  function onClick(e) {
    var b = e.target.closest && e.target.closest("button");
    if (!b) { if (e.target === box) close(); return; }
    if (b.hasAttribute("data-ldclose")) close();
    else if (b.hasAttribute("data-ldopen")) show(cur.cc, b.getAttribute("data-ldopen"), true);
    else if (b.hasAttribute("data-ldlist")) show(cur.cc, "", true);
    else if (b.hasAttribute("data-ldxhide")) { hide(b.getAttribute("data-ldxhide")); render(); }
    else if (b.hasAttribute("data-ldsave")) saveTrail();
    else if (b.hasAttribute("data-ldpin")) pinClaim();
    else if (b.hasAttribute("data-srcopen") && W.OSAP_SOURCE) { var sl = cur && find(cur.cc, cur.id); if (sl) openSource(cur.cc, sl); }
    else if (b.hasAttribute("data-ldall")) { allOpen = b.getAttribute("data-ldall") || false; render(); }
    else if (b.hasAttribute("data-ldgo") && W.OSAP_THREADSQ) { var cc = cur.cc, tid = b.getAttribute("data-ldgo"); close(); W.OSAP_THREADSQ.open(cc, tid); }
    else if (b.hasAttribute("data-ldcf") && W.OSAP_CONFLICT_TABS) {
      var cid = b.getAttribute("data-ldcf"), ix = W.OSAP_CONFLICTS && W.OSAP_CONFLICTS.conflicts || [], c = ix.filter(function (x) { return x.id === cid; })[0];
      var cs = (c && c.countries) || [], c0 = cs.indexOf(cur.cc) >= 0 ? cur.cc : cs[0] || cur.cc;
      close(); if (W.OSAP_TODAY && W.OSAP_TODAY.hide) W.OSAP_TODAY.hide();
      W.OSAP_CONFLICT_TABS.open(cid, c0);
    }
  }
  function onKey(e) { if (e.key === "Escape" && box) { e.preventDefault(); e.stopPropagation(); close(); } }
  function open(cc, id) {
    if (W.OSAP_USE) W.OSAP_USE("use.trail");
    if (!D.getElementById("ldv-css")) { var st = D.createElement("style"); st.id = "ldv-css"; st.textContent = CSS; D.head.appendChild(st); }
    if (W.OSAP_THREADSQ && W.OSAP_THREADSQ.isOpen()) W.OSAP_THREADSQ.close();
    back = D.activeElement;
    if (!box) {
      box = D.createElement("div"); box.id = "ldv"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "Claim ledger");
      box.innerHTML = '<div class="ldp"></div>'; box.addEventListener("click", onClick);
      var lp = box.querySelector(".ldp"); lp.addEventListener("scroll", function () { lp.classList.toggle("ldscr", lp.scrollTop > 4); }, { passive: true });
      D.body.appendChild(box); D.addEventListener("keydown", onKey, true);
    }
    show(cc, id, !id);
    load(cc, function () { if (box && cur && cur.cc === cc) show(cc, id, !id); });
    loadX(cc, function () { if (box && cur && cur.cc === cc) render(); });
    var x = box.querySelector(".ldx"); if (x) x.focus();
  }
  function close() {
    if (!box) return;
    box.remove(); box = null; cur = null; D.removeEventListener("keydown", onKey, true);
    if (back && back.focus && D.contains(back)) try { back.focus(); } catch (e) {}
  }
  /* the button in Go deeper, next to Share this trail and Play on the map */
  D.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-thledger]"); if (!b) return;
    var m = String(b.getAttribute("data-thledger")).split(":"); if (m.length === 2) open(m[0], m[1]);
  });
  /* the same step from Go deeper, for a story with or without a ledger; its readings move to the ledger if one opens later */
  D.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-thsource]"); if (!b || !W.OSAP_THREADSQ) return;
    /* the trail is on every plan, searching the documents behind it is Full: the plans, not a search the server refuses */
    var P = W.OSAP_TIER; if (P && P.on && P.on() && P.allows && !P.allows("full")) { W.OSAP_THREADSQ.close(); P.open(); return; }
    var m = String(b.getAttribute("data-thsource")).split(":"), t = m.length === 2 && W.OSAP_THREADSQ.find(m[0], m[1]); if (!t) return;
    var l = forThread(m[0], m[1]);
    loadSource(function (ok) {
      if (!ok) return;
      if (l) { W.OSAP_SOURCE.adopt("th:" + t.id, l.id); return openSource(m[0], l); }
      W.OSAP_SOURCE.open({ key: "th:" + t.id, rep: { c: m[0], u: t.u, t: txt(t.t), d: t.d0 }, title: txt(t.t), rows: (t.rows || []).map(function (r) { return [0, 0, 0, 0, 0, txt(r[6])]; }), seeds: t.w, d0: t.d0, d: t.d });
    });
  });
  /* a team claim alert's link: ?ldopen=<cc>:<ledger id> opens that ledger once the page is up; used once, then dropped */
  function openFromLink() {
    var q; try { q = new URLSearchParams(W.location.search); } catch (e) { return; }
    var m = /^([a-z]{2,3}):(ldg-[0-9a-f]{12})$/.exec(q.get("ldopen") || ""); if (!m) return;
    var tries = 0;
    (function wait() {
      if (!W.TSAP || !D.body) { if (++tries < 80) setTimeout(wait, 250); return; }
      if (W.OSAP_TODAY && W.OSAP_TODAY.hide) try { W.OSAP_TODAY.hide(); } catch (e) {}
      open(m[1], m[2]);
      try { q.delete("ldopen"); history.replaceState(null, "", W.location.pathname + (String(q) ? "?" + q : "") + W.location.hash); } catch (e) {}
    })();
  }
  if (D.readyState === "loading") D.addEventListener("DOMContentLoaded", openFromLink); else openFromLink();
  W.OSAP_LEDGERQ = { source: loadSource, papers: loadPapers, paperRows: paperRows, load: load, get: get, getX: getX, list: list, find: find, forThread: forThread, open: open, close: close, isOpen: function () { return !!box; },
    state: function () { return cur ? { cc: cur.cc, id: cur.id } : null; }, _t: T };
})();
