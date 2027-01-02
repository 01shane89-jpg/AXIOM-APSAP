/* AXIOM OSAP · Follow it to the source (owner 2026-12-23: "we need to change OSAPs rules to be able to follow the actual claim
   trail" and "make sure that this ability goes into the OSAP software so a human can use it"). A trail made of headlines stops at
   what outlets said a document says. Here an analyst goes on to the document, by hand, in three steps:
     1. Find it: search company filings, U.S. rules and notices, the U.S. Congress and its committees' own
        sites, House meeting papers, hearing transcripts, U.S. Justice Department releases, the White House, the president's
        remarks and orders, the U.S. Code, Treasury and sanctions notices, the Geological Survey and the UK Parliament; search one site the analyst names (a
        company, a ministry, a senator); or paste any address.
     2. Read it: OSAP opens the document and shows only the passages that hold the analyst's words, with the page in a PDF. For a
        company it can also count the same words in its other reports, to see when it started saying it.
     3. Record it: the analyst marks what the document says next to the headline, with the passage and a note.
   Opened from a claim ledger (assets/osap-ledger.js) and Go deeper (assets/osap-threads.js), or from Source documents with the
   analyst's own question and no story at all (owner 2026-12-28: a deep dive starts from a question, and its searches have to be
   repeatable inside OSAP). Readings for a question are kept under "q:" and its words, and say "your question", not "the headline".
   Doctrine, said on the page: a document is a record of what it says, and does not settle the claim by itself; "official" says
   whose site it is, not that it is right; the reading is the analyst's own and OSAP rates nothing; no AI takes part. A document
   that could not be opened is never shown as one that does not mention the claim. A reading stays on this device until the
   analyst saves the trail (My work or a team case), marked as theirs; nothing in the ledger, its counts or its fingerprint changes.
   "Open the whole document" and "See it on the page" show the document itself with the words marked (assets/osap-docview.js, owner
   2026-12-31), from sites that let anyone reuse what they publish; any other document can be saved and opened from this device.
   Server: netlify/functions/osap-source-docs.mjs (rules srcdoc-v1), which checks sign-in and the plan. Every value is text.
   library() is every source document in one place (owner 2026-12-23: "All source documents should always be easy to find in OSAP"):
   the documents read on this device, for any report, and the official documents OSAP proposes beside the open country's stories.
   API: window.OSAP_SOURCE { open({ key, rep, title, rows, seeds, d0, d }), question(text), library(), close(), isOpen(), readings(key), all(),
   adopt(from, to), list(key), html(key), lines(key), _t }; rep is the report a reading belongs to (assets/osap-followtrail.js)
   Event: "osap-source" on document after a reading is saved or removed. */
(function () {
  "use strict";
  var API = "api/source-docs", KEY = "osap-srcread", MAX_PER = 40;
  var SAYS = { same: "Says what the headline says", more: "Says more than the headline", diff: "Says something different", none: "Does not mention it", shut: "Could not be opened" };
  /* the same readings beside the analyst's own question or claim, where there is no headline to compare with */
  var ASKS = { same: "Says the same", more: "Says more than that" };
  var ORDER = ["same", "more", "diff", "none", "shut"];

  /* ---------- pure helpers (tests/source_docs.test.mjs) ---------- */
  function plain(s) { return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim(); }
  /* Words to start from: names in the headlines (written with a capital wherever they appear), those the ledger was built on
     first. A country or a job title alone finds everything, so those are offered last. */
  var WEAK = /^(does|do|did|is|which|whose|should|want|wants|that|this|there|if|the|a|an|and|or|of|in|on|at|to|for|by|with|from|as|is|are|was|were|be|has|have|had|not|no|new|says?|said|after|before|over|amid|about|into|his|her|its|their|it|he|she|they|who|what|why|how|when|will|would|could|may|can|more|than|live|watch|update|breaking|us|u\.s|uk|un|eu|usa|united|states|china|chinese|russia|russian|iran|iranian|israel|israeli|ukraine|ukrainian|america|american|europe|european|president|minister|secretary|house|senate|congress|court|government|ministry|police|army|military|ceo|january|february|march|april|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i;
  function suggest(rows, seeds) {
    var m = {};
    (rows || []).forEach(function (r) {
      var seen = {};
      (String(r && r[5] || "").replace(/[\u2019']s\b/g, "").match(/[\p{L}\p{N}][\p{L}\p{N}.\-]*[\p{L}\p{N}]/gu) || []).forEach(function (w) {
        var k = w.toLowerCase(); if (seen[k] || WEAK.test(k)) return; seen[k] = 1;
        var e = m[k] = m[k] || { n: 0, cap: 0, f: {} }; e.n++; if (/^\p{Lu}/u.test(w)) e.cap++; e.f[w] = (e.f[w] || 0) + 1;
      });
    });
    var need = Math.min(2, (rows || []).length);
    return Object.keys(m).filter(function (k) { return m[k].n >= need; }).map(function (k) {
      var e = m[k], seed = (seeds || []).some(function (s) { return s.length > 2 && k.indexOf(s) === 0; }), name = e.cap === e.n;
      return { w: Object.keys(e.f).sort(function (a, b) { return e.f[b] - e.f[a] || (a < b ? -1 : 1); })[0], s: (seed ? 2 : 0) + (name ? 3 : 0), n: e.n, name: name };
    }).sort(function (a, b) { return b.s - a.s || b.n - a.n || (a.w < b.w ? -1 : 1); }).slice(0, 10);
  }
  function says(r) { return (r.ask && ASKS[r.v]) || SAYS[r.v] || ""; }
  /** where the readings for a question are kept: the same question typed again finds them */
  function askKey(t) { return "q:" + plain(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 200); }
  function shift(d, days) { var t = Date.parse(String(d || "").slice(0, 10) + "T00:00Z"); return isFinite(t) ? new Date(t + days * 864e5).toISOString().slice(0, 10) : ""; }
  /* one reading as lines of plain text, for the saved trail */
  function line(r) {
    return "- " + says(r) + ": " + plain(r.t).slice(0, 160) + (r.d ? " (" + r.d + ")" : "") + (r.pg ? ", PDF page " + r.pg : "") + ". " + r.u +
      (r.q ? ' "' + plain(r.q).slice(0, 420) + '"' + (r.typed ? " (passage typed or edited by the analyst)" : "") : "") + (r.n ? " Analyst: " + plain(r.n).slice(0, 300) : "") +
      (r.h ? " [read " + String(r.at || "").slice(0, 10) + ", SHA-256 " + r.h.slice(0, 16) + "]" : "");
  }
  var T = { suggest: suggest, shift: shift, line: line, plain: plain, SAYS: SAYS, says: says, askKey: askKey };
  if (typeof module === "object" && module.exports) module.exports = T;
  if (typeof window === "undefined") return;

  var W = window, D = document, box = null, back = null, S = null, seq = 0;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many || one + "s"); }

  /* ---------- the analyst's readings, on this device ---------- */
  function all() { try { var o = JSON.parse(localStorage.getItem(KEY) || "{}"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } }
  function readings(k) { var l = all()[k]; return Array.isArray(l) ? l.filter(function (r) { return r && SAYS[r.v] && safeUrl(r.u); }) : []; }
  function store(k, l) { var o = all(); if (l.length) o[k] = l; else delete o[k]; try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { return false; } D.dispatchEvent(new CustomEvent("osap-source")); return true; }
  /* readings made in Go deeper follow the story into its ledger */
  function adopt(from, to) { var a = readings(from), b = readings(to), n = MAX_PER - b.length; if (!a.length || from === to || n <= 0) return; store(to, b.concat(a.slice(0, n))) && store(from, a.slice(n)); }
  function readingHtml(r, i) {
    return '<li class="srcr"><span class="srcvd srcv-' + r.v + '">' + esc(says(r)) + '</span> <a href="' + esc(safeUrl(r.u)) + '" target="_blank" rel="noopener noreferrer">' + esc(r.t || hostOf(r.u)) + "</a>" +
      '<span class="srcm">' + esc([r.d, hostOf(r.u), r.pg ? "PDF page " + r.pg : ""].filter(Boolean).join(" · ")) + "</span>" +
      (r.q ? "<blockquote>" + esc(r.q) + "</blockquote>" + (r.typed ? '<span class="srcm">Passage typed or edited by you, not as OSAP read it.</span>' : "") : "") +
      (r.n ? "<p><b>Your note:</b> " + esc(r.n) + "</p>" : "") + '<span class="srcm">Next to ' + (r.ask ? "your question" : "the headline") + ': ' + esc(r.c || "") + "</span>" +
      (i == null ? "" : '<button type="button" class="srcb" data-srcdel="' + i + '">Remove</button>') + "</li>";
  }
  function list(k) { css(); return '<ul class="srcl srcin">' + readings(k).map(function (r) { return readingHtml(r); }).join("") + "</ul>"; }
  /* inside a claim ledger: the readings, and the way in */
  function html(k) {
    css(); var l = readings(k);
    return '<div class="srcin">' + (l.length ? list(k) : "<p>No source document read yet. The trail so far is what outlets said.</p>") +
      '<button type="button" class="srcb srcp" data-srcopen>Follow it to the source</button></div>';
  }
  function lines(k) { return readings(k).map(line); }

  /* ---------- the server ---------- */
  function ask(qs) {
    var t = W.OSAP_TIER;
    return (t && t.token ? t.token() : Promise.resolve(null)).then(function (a) { return fetch(API + "?" + qs, { headers: a ? { authorization: "Bearer " + a } : {}, cache: "no-store" }); })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (r.status !== 200 || !j.rules) { var e = new Error(r.status === 404 || r.status === 405 || r.status === 200 ? "Source documents are searched on the OSAP site." : j.error || "OSAP could not do that just now. Try again."); e.need = j.need; e.status = r.status; throw e; } return j; }); },
        function () { throw new Error(navigator.onLine === false ? "Offline: this needs a connection." : "OSAP could not be reached. Try again."); });
  }
  /* what: "find" | "read" | "co". An answer that arrives after a newer request of its kind, or after closing, is dropped. */
  function go(what, qs, done) {
    var me = ++seq; S.run[what] = me; S.err[what] = ""; S.need = ""; draw();
    ask(qs).then(function (j) { if (!box || !S || S.run[what] !== me) return; S.run[what] = 0; done(j); draw(); },
      function (e) { if (!box || !S || S.run[what] !== me) return; S.run[what] = 0; S.err[what] = e.message; S.need = e.status === 402 ? e.need : e.status === 401 ? "signin" : ""; draw(); });
  }
  function find(news) { keep(); if (!S.q.trim()) { S.err.find = "Type a name or a few words first."; draw(); return; } S.res = null; go("find", new URLSearchParams(news ? { q: S.q, col: "newest" } : { q: S.q, from: S.from, to: S.to }).toString(), function (j) { S.res = j; }); }
  function site() {
    keep(); if (!S.q.trim()) { S.err.site = "Type a name or a few words first."; draw(); return; }
    if (!S.at.trim()) { S.err.site = "Type the site's address, such as example.com."; draw(); return; }
    S.one = null; go("site", new URLSearchParams({ site: S.at.trim(), q: S.q, from: S.from, to: S.to }).toString(), function (j) { S.one = (j.collections || [])[0] || null; });
  }
  function read(u, meta) {
    keep(); u = String(u || "").trim(); if (!safeUrl(u)) { S.err.read = "Paste a full web address that starts with https."; draw(); return; }
    if (!S.w.trim()) S.w = S.q;
    if (!S.w.trim()) { S.err.read = "Type the words to look for first."; draw(); return; }
    var same = S.doc && S.doc.asked === u; S.doc = { asked: u, meta: meta || (same ? S.doc.meta : {}) }; if (!same) S.rec = blank(); S.co = null; S.saved = "";
    go("read", new URLSearchParams({ open: u, q: S.w }).toString(), function (j) { S.doc.j = j; if (!j.ok) S.rec.v = "shut"; else if (S.rec.v === "shut") S.rec.v = ""; });
    S.jump = ".srcdoc";
  }
  function company(cik) { keep(); go("co", new URLSearchParams({ company: cik, q: S.w || S.q }).toString(), function (j) { S.co = j; }); }

  /* the document viewer, fetched the first time it is asked for */
  var dvP = null;
  function viewer(done) {
    if (W.OSAP_DOCVIEW) { done(W.OSAP_DOCVIEW); return; }
    if (!dvP) dvP = new Promise(function (ok) { if (W.OSAP_DOCVIEW) return ok(); var s = D.createElement("script"); s.src = "assets/osap-docview.js"; s.async = true; s.onload = s.onerror = function () { s.remove(); if (!W.OSAP_DOCVIEW) dvP = null; ok(); }; D.head.appendChild(s); });
    dvP.then(function () { if (W.OSAP_DOCVIEW) done(W.OSAP_DOCVIEW); else if (box && S) { S.err.read = "The document viewer did not load. Try again."; draw(); } else if (lib) lib.querySelector(".srcwarn").textContent = "The document viewer did not load. Close this and try again."; });
  }
  function viewing() { return !!(W.OSAP_DOCVIEW && W.OSAP_DOCVIEW.isOpen()); }
  /* the passage under the marks in the viewer goes to step 3; one from a file on this device is the analyst's to vouch for, so it counts as typed */
  function taken(d, S0) { return function (t, pg, src) { if (!box || S !== S0 || S.doc !== d) return; keep(); S.err.rec = ""; S.rec.q = t; S.rec.raw = src.file ? "" : t; S.rec.pg = pg ? String(pg) : ""; D.getElementById("src-q").value = t; D.getElementById("src-pg").value = S.rec.pg; S.jump = "#src-c"; draw(); }; }
  function whole(i) {
    keep(); var d = S.doc, j = d.j, m = d.meta || {}, p = i == null ? null : j.passages[i], S0 = S;
    viewer(function (V) { if (S === S0) V.open({ url: d.asked, link: m.u || "", title: m.title || j.title || hostOf(d.asked), q: S.w || S.q, page: p && j.type === "pdf" ? p.page : p ? 1 : 0, near: p ? p.text : "", use: taken(d, S0) }); });
  }
  function own() { keep(); var S0 = S, d = S.doc, q = S.w || S.q; viewer(function (V) { if (S === S0) V.pick({ q: q, use: d && d.j ? taken(d, S0) : null }); }); }

  /* ---------- the view ---------- */
  var CSS = ".srcin{font-size:13.5px}.srcl{list-style:none;margin:0 0 8px;padding:0}.srcr{padding:8px 0;border-top:1px solid var(--line-soft,var(--line,#ddd));overflow-wrap:anywhere}.srcr a{font-weight:600;color:inherit;text-decoration:underline}.srclist{margin-top:16px}.srcr p{margin:4px 0}" +
    ".srcm{display:block;font-size:12px;color:var(--muted,#555);overflow-wrap:anywhere}.srcin blockquote,.srcv blockquote{margin:6px 0;padding:6px 10px;border-left:3px solid var(--accent,#1D5A86);background:var(--surface2,#f4f4f4);font-size:13px;line-height:1.45}" +
    ".srcvd{display:inline-block;margin-right:4px;padding:1px 8px;border:1px solid var(--line,#ccc);border-radius:10px;font-size:12px;font-weight:700}.srcv-diff{border-color:#dc2626}.srcv-more{border-color:#d97706}.srcv-same{border-color:#15803d}" +
    ".srcb{display:inline-flex;align-items:center;min-height:36px;margin:6px 6px 0 0;padding:4px 12px;font:inherit;font-size:13px;font-weight:600;border:1px solid var(--line,#ccc);border-radius:6px;background:var(--surface,#fff);color:var(--ink,#111);cursor:pointer}.srcb[disabled]{opacity:.55;cursor:default}" +
    ".srcp{border-color:var(--accent,#1D5A86);background:var(--accent-soft,#D6E3EE);font-weight:700}" +
    ".srcv{position:fixed;inset:0;z-index:100012;display:flex;justify-content:center;background:rgba(0,0,0,.45)}.srcv .srcbox{display:flex;flex-direction:column;width:min(100%,920px);height:100%;max-height:var(--app-h,100%);background:var(--surface,#fff);color:var(--ink,#111);box-shadow:0 0 30px rgba(0,0,0,.35)}" +
    ".srcv .srctop{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid var(--line,#ccc)}.srcv h2{flex:1 1 auto;margin:0;font-size:17px}.srcv .srcx{min-width:40px;min-height:40px;font-size:22px;line-height:1;background:none;border:1px solid var(--line,#ccc);border-radius:6px;color:var(--ink,#111);cursor:pointer}" +
    ".srcv .srcbody{flex:1 1 auto;overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:12px 14px 32px;font-size:13.5px;line-height:1.45}.srcv section{margin:0 0 20px}.srcv h3{margin:0 0 4px;font-size:15px}.srcv h4{margin:12px 0 2px;font-size:13.5px}.srcv p{margin:4px 0}" +
    ".srcnl summary{min-height:36px;padding:8px 0;box-sizing:border-box;font-weight:600;cursor:pointer}.srcv .srcwarn{margin:0 0 14px;padding:6px 10px;border-left:3px solid #b45309;background:var(--surface2,#f4f4f4);font-size:12.5px}" +
    ".srcv label{display:block;margin:8px 0 2px;font-size:12.5px;font-weight:600}.srcv input[type=text],.srcv input[type=url],.srcv input[type=date],.srcv select,.srcv textarea{display:block;width:100%;box-sizing:border-box;min-height:38px;padding:6px 8px;font:inherit;font-size:16px;border:1px solid var(--line,#ccc);border-radius:6px;background:var(--surface,#fff);color:var(--ink,#111)}" +
    ".srcv .srcrow{display:grid;grid-template-columns:1fr 1fr;gap:10px}.srcv .srcchip{min-height:32px;margin:4px 4px 0 0;padding:2px 10px;font:inherit;font-size:12.5px;border:1px solid var(--line,#ccc);border-radius:14px;background:var(--surface,#fff);color:var(--ink,#111);cursor:pointer}" +
    ".srcv .srcerr{color:var(--ink,#111);font-weight:600;border-left:3px solid #dc2626;padding-left:8px}.srcv .srcdoc{padding:10px 12px;border:1px solid var(--line,#ccc);border-radius:8px}.srcv mark{background:#fde68a;color:#111;padding:0 1px}.srcv fieldset{margin:8px 0 0;padding:0;border:0}.srcv legend{font-size:12.5px;font-weight:600;padding:0}.srcv .srcopt{display:flex;align-items:center;gap:8px;min-height:34px;margin:0;font-size:13.5px;font-weight:400}.srcv code{overflow-wrap:anywhere}" +
    ".srcv table{width:100%;border-collapse:collapse;font-size:12.5px}.srcv th,.srcv td{padding:5px 6px;border-top:1px solid var(--line-soft,var(--line,#ddd));text-align:left;white-space:normal}.srcv summary{padding:10px 0;cursor:pointer}.srcv .srctw{overflow-x:auto}";
  function css() { if (!D.getElementById("srcv-css")) { var s = D.createElement("style"); s.id = "srcv-css"; s.textContent = CSS; D.head.appendChild(s); } }
  function blank() { return { v: "", q: "", raw: "", pg: "", n: "" }; }
  function name(w) { return /\s/.test(w) ? "\u201c" + w + "\u201d" : w; } // a phrase is shown in quotes, so it can't be taken for its words
  function apart(w) { return w.filter(function (x) { return !/\s/.test(x); }).length > 1 ? "Each word is counted on its own, so two words can both be here and never stand together. Only a phrase in quotes is counted as a phrase." : ""; }
  function hl(text, words) {
    var h = esc(text); if (!words || !words.length) return h;
    var alt = words.map(function (w) { return esc(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"); }).join("|");
    /* only text outside an entity such as &amp; is marked */
    return h.replace(new RegExp("&(?:#?\\w+);|(" + alt + ")", "gi"), function (m, w) { return w ? "<mark>" + w + "</mark>" : m; });
  }
  function errHtml(k) {
    if (!S.err[k]) return "";
    return '<p class="srcerr" role="alert">' + esc(S.err[k]) + "</p>" + (S.need && W.OSAP_TIER && W.OSAP_TIER.open ? '<button type="button" class="srcb srcp" data-srcplan>' + (S.need === "signin" ? "Sign in" : "See plans") + "</button>" : "");
  }
  function itemHtml(it, k) {
    return '<li class="srcr"><a href="' + esc(safeUrl(it.u)) + '" target="_blank" rel="noopener noreferrer">' + esc(it.title) + '</a><span class="srcm">' + esc([it.kind, it.date, it.kind === "Company filing" ? "" : it.who].filter(Boolean).join(" · ")) + "</span>" +
      (it.note ? '<span class="srcm">' + esc(it.note) + "</span>" : "") + '<button type="button" class="srcb" data-srcread="' + k + '">Read it here</button></li>';
  }
  function resHtml() {
    if (S.run.find) return '<p role="status">Searching the collections…</p>';
    if (!S.res) return "";
    return (S.res.collections || []).map(colHtml).join("");
  }
  /* ci: the collection's place in the results, or "site" */
  function colHtml(c, ci) {
    var n = c.items.length;
    return "<h4>" + esc(c.name) + "</h4>" + (c.partial ? '<p class="srcm">' + esc(c.partial) + "</p>" : "") + (c.state !== "ok" ? '<p class="srcerr">Not searched: ' + esc(c.why) + "</p>" : n ? '<p class="srcm">' + (c.total > n ? "The first " + n + " of about " + c.total : plural(n, "document")) + '</p><ul class="srcl">' + c.items.map(function (it, i) { return itemHtml(it, ci + ":" + i); }).join("") + "</ul>"
      : '<p class="srcm">Nothing found with these words and dates. ' + esc(c.covers) + ".</p>");
  }
  /* one site, by the words and dates typed above */
  function siteHtml() {
    return '<label for="src-at">Or search one site with the same words: a company, a ministry, a member of Congress, an outlet</label><input type="text" id="src-at" maxlength="300" inputmode="url" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="example.com" value="' + esc(S.at) + '">' +
      '<button type="button" class="srcb" data-srcsite' + (S.run.site ? " disabled" : "") + ">Search this site</button>" + errHtml("site") + (S.run.site ? '<p role="status">Searching the site…</p>' : S.one ? colHtml(S.one, "site") : "");
  }
  /* other places, opened in the analyst's own browser: OSAP does not search these */
  function elsewhere() {
    var q = encodeURIComponent(S.q.trim()), L = [["U.S. court records (CourtListener)", "https://www.courtlistener.com/?q=" + q], ["U.S. Supreme Court opinions", "https://www.supremecourt.gov/search.aspx?Search=" + q], ["Minerals Yearbook by country (U.S. Geological Survey)", "https://www.usgs.gov/centers/national-minerals-information-center/international-minerals-statistics-and-information"], ["House committee documents", "https://docs.house.gov/"], ["United Nations documents", "https://digitallibrary.un.org/search?p=" + q], ["European Union law and documents", "https://eur-lex.europa.eu/search.html?scope=EURLEX&type=quick&text=" + q], ["The open web (DuckDuckGo)", "https://duckduckgo.com/?q=" + q]];
    return '<details><summary>Places OSAP does not search</summary><p class="srcm">These open in your browser, so the site sees your connection. Copy the document\'s address and paste it below.</p><ul>' + L.map(function (x) { return '<li><a href="' + esc(x[1]) + '" target="_blank" rel="noopener noreferrer">' + esc(x[0]) + "</a></li>"; }).join("") + "</ul></details>";
  }
  function docHtml() {
    var d = S.doc, h = "<h3>2. Read it</h3>";
    if (!d) return h + '<p class="srcm">Pick a document above, or paste its address.</p>' + pasteHtml() + errHtml("read");
    if (S.run.read) return h + '<div class="srcdoc"><p role="status">Opening the document and looking for your words. A long PDF can take half a minute.</p></div>';
    var j = d.j, m = d.meta || {}, out = "";
    if (!j) return h + pasteHtml() + errHtml("read");
    if (!j.ok) out = "<p><b>" + esc(m.title || hostOf(d.asked)) + '</b></p><p class="srcerr">' + esc(j.why) + '</p><p>This does not tell you what the document says. <a href="' + esc(safeUrl(d.asked)) + '" target="_blank" rel="noopener noreferrer">Open it yourself</a>, then copy the passage into step 3.</p>' + (j.whole ? '<button type="button" class="srcb srcp" data-srcwhole>Look at the scanned pages here</button>' : '<p>Or save the file from its site and open it here, to search it and take the passage from it.</p><button type="button" class="srcb" data-srcown>Open a saved file</button>');
    else {
      out = '<p><b><a href="' + esc(safeUrl(m.u || j.url)) + '" target="_blank" rel="noopener noreferrer">' + esc(m.title || j.title || hostOf(j.url)) + "</a></b></p>" +
        '<p class="srcm">' + esc([hostOf(j.url), j.host === "official" ? "a government, parliament or international body's site" : "not a government site", j.n_pages ? plural(j.n_pages, "PDF page") : ""].filter(Boolean).join(" · ")) + "</p>" +
        "<p>" + (j.words || []).map(function (w) { var n = (j.counts || {})[w] || 0; return "<b>" + esc(name(w)) + "</b>: " + (n ? plural(n, "time") : "not found"); }).join(" · ") + "</p>" + (apart(j.words || []) ? '<p class="srcm">' + apart(j.words) + "</p>" : "") +
        (j.whole ? '<button type="button" class="srcb srcp" data-srcwhole>Open the whole document</button>' : '<p class="srcm">OSAP shows a whole document only from sites that let anyone reuse what they publish. To see this one with your words marked, save the file from its site and open it here.</p><button type="button" class="srcb" data-srcown>Open a saved file</button>');
      if (!j.total) out += "<p>None of these words is in the text OSAP could read. Try the words the document itself would use before you record that it does not mention the claim.</p>";
      out += '<label for="src-w">Look for other words in this document (put "quotes" around a phrase)</label><input type="text" id="src-w" maxlength="120" value="' + esc(S.w) + '"><button type="button" class="srcb" data-srcagain>Look again</button>' +
        (m.cik ? '<button type="button" class="srcb" data-srcco="' + esc(m.cik) + '"' + (S.run.co ? " disabled" : "") + ">" + (S.run.co ? "Reading its other reports…" : "Same words in this company's other reports") + "</button>" : "") + errHtml("co") + coHtml();
      if (j.total) out += "<h4>" + (j.passages.length < j.total ? "The first " + j.passages.length + " of " + plural(j.total, "passage") : plural(j.total, "passage")) + "</h4>" +
        j.passages.map(function (p, i) { return "<blockquote>" + hl(p.text, j.words) + '<span class="srcm">' + (j.type === "pdf" ? "PDF page " + p.page + " (a number printed on the page can differ)" : "") + '</span><button type="button" class="srcb" data-srcuse="' + i + '">Use this passage</button>' + (j.whole ? '<button type="button" class="srcb" data-srcsee="' + i + '">See it ' + (j.type === "pdf" ? "on the page" : "in the document") + "</button>" : "") + '</blockquote>'; }).join("");
      if ((j.links || []).length) out += "<h4>Documents this page links to</h4>" + '<ul class="srcl">' + j.links.map(function (x, i) { return '<li class="srcr"><a href="' + esc(safeUrl(x.u)) + '" target="_blank" rel="noopener noreferrer">' + esc(x.t) + '</a><button type="button" class="srcb" data-srclink="' + i + '">Read it here</button></li>'; }).join("") + "</ul>";
      out += '<p class="srcm">Read ' + esc(String(j.read_at || "").slice(0, 16).replace("T", " ")) + "Z. Fingerprint of the file (SHA-256): <code>" + esc(j.sha256) + "</code>. Text taken from a PDF can lose letters or pick up line numbers: check a quote against the page before you publish it.</p>";
    }
    return h + '<div class="srcdoc">' + out + "</div>" + pasteHtml() + errHtml("read");
  }
  function coHtml() {
    var c = S.co; if (!c) return ""; if (!c.ok) return '<p class="srcerr">' + esc(c.why) + "</p>";
    var w = c.words || [];
    return "<h4>" + esc(c.who) + ': the same words in its newest reports</h4><div class="srctw"><table><thead><tr><th>Report</th><th>Filed</th>' + w.map(function (x) { return "<th>" + esc(name(x)) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      (c.rows || []).map(function (r) { return '<tr><td><a href="' + esc(safeUrl(r.u)) + '" target="_blank" rel="noopener noreferrer">' + esc(r.form) + "</a></td><td>" + esc(r.date) + "</td>" + (r.ok ? w.map(function (x) { return "<td>" + (r.counts[x] || 0) + "</td>"; }).join("") : '<td colspan="' + w.length + '">Not read: ' + esc(r.why) + "</td>") + "</tr>"; }).join("") +
      '</tbody></table></div><p class="srcm">Main documents of its annual and quarterly reports, without exhibits. A zero means these words are absent, not that the company said nothing on the subject. ' + apart(w) + "</p>";
  }
  function pasteHtml() { return '<label for="src-u">Address of a document you already found (web page, text or PDF)</label><input type="url" id="src-u" inputmode="url" autocomplete="off" placeholder="https://" value="' + esc(S.u) + '"><button type="button" class="srcb" data-srcpaste>Read this address</button>'; }
  function recHtml() {
    var h = "<h3>3. Record what it says</h3>", r = S.rec, d = S.doc, l = readings(S.o.key);
    if (d && d.j && !S.run.read) {
      h += '<label for="src-c">' + (S.o.ask ? "The question or claim you are checking" : "The headline you are checking") + '</label><select id="src-c">' + S.heads.map(function (x, i) { return '<option value="' + i + '"' + (i === S.c ? " selected" : "") + ">" + esc(x) + "</option>"; }).join("") + "</select>" +
        "<fieldset><legend>Next to " + (S.o.ask ? "it" : "that headline") + ", the document</legend>" + ORDER.map(function (v) { return '<label class="srcopt"><input type="radio" name="src-v" value="' + v + '"' + (r.v === v ? " checked" : "") + "> " + esc(says({ v: v, ask: S.o.ask })) + "</label>"; }).join("") + "</fieldset>" +
        '<label for="src-q">Passage</label><textarea id="src-q" rows="4" maxlength="1500">' + esc(r.q) + "</textarea>" +
        '<label for="src-pg">PDF page, if it has one</label><input type="text" id="src-pg" maxlength="12" value="' + esc(r.pg) + '"><label for="src-n">Your note</label><textarea id="src-n" rows="2" maxlength="600">' + esc(r.n) + "</textarea>" +
        '<button type="button" class="srcb srcp" data-srcsave>Save this reading</button>' + errHtml("rec");
    } else h += '<p class="srcm">Open a document first.</p>';
    if (S.saved) h += '<p role="status"><b>' + esc(S.saved) + "</b></p>";
    if (l.length) h += "<h4>Your readings for this " + (S.o.ask ? "question" : "story") + "</h4>" + '<ul class="srcl">' + l.map(readingHtml).join("") + "</ul>" + '<p class="srcm">Kept on this device. ' + (S.o.ask ? "Find them again under Reports, Source documents." : "In a claim ledger, Save this trail with a note puts them in My work or your team case.") + '</p>';
    return "<section>" + h + "</section>";
  }
  /* what is typed survives a redraw */
  function keep() {
    if (!box || !S) return; var v = function (id) { var e = D.getElementById(id); return e ? e.value : null; }, x;
    if ((x = v("src-s")) != null) S.q = x; if ((x = v("src-from")) != null) S.from = x; if ((x = v("src-to")) != null) S.to = x; if ((x = v("src-at")) != null) S.at = x; if ((x = v("src-u")) != null) S.u = x; if ((x = v("src-w")) != null) S.w = x;
    if ((x = v("src-c")) != null) S.c = +x || 0; if ((x = v("src-q")) != null) S.rec.q = x; if ((x = v("src-pg")) != null) S.rec.pg = x; if ((x = v("src-n")) != null) S.rec.n = x;
    if (v("src-c") != null) { x = box.querySelector("input[name=src-v]:checked"); S.rec.v = x ? x.value : ""; }
  }
  function draw() {
    if (!box || !S) return; keep();
    var b = box.querySelector(".srcbody"), top = b.scrollTop, f = D.activeElement && box.contains(D.activeElement) ? D.activeElement.id : "";
    b.innerHTML = '<p class="srcwarn">A document shows what it says. It does not settle the claim by itself: a company, a ministry or a witness can be wrong or leave something out. OSAP rates nothing here and no AI takes part.</p>' +
      '<section><h3>1. Find the document</h3><p class="srcm">' + esc(S.o.title) + '</p><label for="src-s">A name or a few words the document would use. All of them must be in it.</label><input type="text" id="src-s" maxlength="120" value="' + esc(S.q) + '">' +
      S.sug.map(function (x) { return '<button type="button" class="srcchip" data-srcadd="' + esc(x.w) + '">+ ' + esc(x.w) + "</button>"; }).join("") +
      '<div class="srcrow"><div><label for="src-from">Dated from</label><input type="date" id="src-from" value="' + esc(S.from) + '"></div><div><label for="src-to">to</label><input type="date" id="src-to" value="' + esc(S.to) + '"></div></div>' +
      '<button type="button" class="srcb srcp" data-srcfind' + (S.run.find ? " disabled" : "") + '>Search official documents</button> <button type="button" class="srcb" data-srcnews title="Headlines of news articles read in the last 3 hours, in each article’s own language"' + (S.run.find ? " disabled" : "") + ">Search the newest news articles</button>" + errHtml("find") + resHtml() + siteHtml() + elsewhere() + "</section>" +
      "<section>" + docHtml() + "</section>" + recHtml();
    b.scrollTop = top;
    if (S.jump) { var e = box.querySelector(S.jump); if (e) { S.jump = ""; e.scrollIntoView({ block: "start" }); } }
    if (f && D.getElementById(f)) D.getElementById(f).focus({ preventScroll: true });
  }
  function save() {
    keep(); var r = S.rec, d = S.doc, j = d && d.j; if (!j) return; S.err.rec = "";
    var why = !r.v ? "Choose what the document says next to the " + (S.o.ask ? "question." : "headline.") : (r.v === "same" || r.v === "more" || r.v === "diff") && !r.q.trim() ? "Add the passage that shows it." :
      r.v === "none" && !j.ok ? "OSAP could not open this document, so choose Could not be opened, or paste the passage you read yourself." : "";
    var l = readings(S.o.key); if (!why && l.length >= MAX_PER) why = "This story already has " + MAX_PER + " readings. Remove one first.";
    if (why) { S.err.rec = why; draw(); return; }
    var m = d.meta || {}, q = r.q.trim();
    l.push({ v: r.v, u: safeUrl(m.u || (j.ok && j.url) || d.asked), t: plain(m.title || j.title || hostOf(d.asked)).slice(0, 300), d: String(m.date || "").slice(0, 10), c: plain(S.heads[S.c]).slice(0, 300), q: q.slice(0, 1500), typed: q && plain(q) !== plain(r.raw) ? 1 : 0,
      pg: plain(r.pg).slice(0, 12), n: r.n.trim().slice(0, 600), w: (j.words || []).slice(0, 8), h: j.ok ? String(j.sha256 || "") : "", at: (j.ok && j.read_at) || new Date().toISOString(), rep: S.o.rep || null });
    if (S.o.ask) l[l.length - 1].ask = 1;
    if (!store(S.o.key, l)) { S.err.rec = "Not saved: this device's storage is full."; draw(); return; }
    /* cleared in the page too, or keep() would read the old text back */
    S.rec = blank(); S.saved = "Reading saved."; ["src-q", "src-pg", "src-n"].forEach(function (id) { var e = D.getElementById(id); if (e) e.value = ""; }); var c = box.querySelector("input[name=src-v]:checked"); if (c) c.checked = false;
    draw();
  }
  function onClick(e) {
    var b = e.target.closest && e.target.closest("button"); if (!b) { if (e.target === box) close(); return; }
    var has = function (a) { return b.hasAttribute(a); }, get = function (a) { return b.getAttribute(a); }, el;
    if (has("data-srcclose")) close();
    else if (has("data-srcfind")) find();
    else if (has("data-srcnews")) find(true);
    else if (has("data-srcsite")) site();
    else if (has("data-srcadd")) { el = D.getElementById("src-s"); var w = get("data-srcadd"); if ((" " + el.value.toLowerCase() + " ").indexOf(" " + w.toLowerCase() + " ") < 0) el.value = (el.value.trim() + " " + w).trim(); keep(); el.focus(); }
    else if (has("data-srcread")) { var p = get("data-srcread").split(":"), it = (p[0] === "site" ? S.one : S.res.collections[+p[0]]).items[+p[1]]; keep(); S.w = S.q; el = D.getElementById("src-w"); if (el) el.value = S.w; read(it.read || it.u, it); }
    else if (has("data-srclink")) { var lk = S.doc.j.links[+get("data-srclink")]; read(lk.u, { u: lk.u, title: lk.t }); }
    else if (has("data-srcwhole")) whole(null);
    else if (has("data-srcsee")) whole(+get("data-srcsee"));
    else if (has("data-srcown")) own();
    else if (has("data-srcpaste")) { keep(); read(S.u, {}); }
    else if (has("data-srcagain")) read(S.doc.asked, S.doc.meta);
    else if (has("data-srcco")) company(get("data-srcco"));
    else if (has("data-srcuse")) { var x = S.doc.j.passages[+get("data-srcuse")]; keep(); S.err.rec = ""; S.rec.q = S.rec.raw = x.text; S.rec.pg = S.doc.j.type === "pdf" ? String(x.page) : ""; D.getElementById("src-q").value = S.rec.q; D.getElementById("src-pg").value = S.rec.pg; S.jump = "#src-c"; draw(); }
    else if (has("data-srcsave")) save();
    else if (has("data-srcdel")) { var l = readings(S.o.key); l.splice(+get("data-srcdel"), 1); S.saved = store(S.o.key, l) ? "Reading removed." : ""; draw(); }
    else if (has("data-srcplan")) { var n = S.need; close(); W.OSAP_TIER.open(n === "signin" ? "in" : "plans"); }
  }
  /* ---------- every source document in one place ---------- */
  var lib = null, libQ = "", libBack = null;
  /** every reading on this device, newest first: [{ k: the story's key, r: the reading }] */
  function every() {
    var out = []; Object.keys(all()).forEach(function (k) { readings(k).forEach(function (r) { out.push({ k: k, r: r }); }); });
    return out.sort(function (a, b) { return String(b.r.at || "").localeCompare(String(a.r.at || "")); });
  }
  function libCc() { return (W.TSAP && W.TSAP.country) || ""; }
  function libName(cc) { try { return W.TSAP.areaApi.countryName(cc); } catch (e) { return String(cc || "").toUpperCase(); } }
  /* the documents OSAP proposes beside the open country's claim ledgers, each once, with the stories it sits beside */
  function proposed(cc) {
    var Q = W.OSAP_LEDGERQ, m = {}, out = []; if (!Q || !Q.paperRows) return out;
    Q.list(cc).forEach(function (l) { Q.paperRows(cc, l).forEach(function (p) { if (!m[p.u]) out.push(m[p.u] = { p: p, by: [] }); m[p.u].by.push(l); }); });
    return out.sort(function (a, b) { return a.p.date < b.p.date ? 1 : -1; });
  }
  /* Newsletters on Substack, as links only (owner 2026-12-31). Substack's terms (6 Oct 2026) do not allow automatic collection, so
     OSAP reads none of these and keeps none of their posts: each opens in the analyst's own browser.
     To change the list, edit it here: name, writer, address, what it covers. */
  var LETTERS = [
    ["ChinaTalk", "Jordan Schneider", "https://www.chinatalk.media/", "Technology, China, U.S. policy and war"],
    ["Comment is Freed", "Lawrence and Sam Freedman", "https://samf.substack.com/", "War, foreign affairs and British politics"],
    ["The Counteroffensive", "Tim Mak", "https://www.counteroffensive.news/", "Reporting from Kyiv on the war in Ukraine"],
    ["The Developer", "Donny Evans", "https://iamdonnyevans.substack.com/", "U.S. politics and live blogs of breaking news"],
    ["Digital Digging", "Henk van Ess", "https://www.digitaldigging.org/", "Online research methods"],
    ["Futura Doctrina", "Mick Ryan", "https://mickryan.substack.com/", "Military strategy, Ukraine and the Pacific"],
    ["The OSINT Newsletter", "", "https://osintnewsletter.com/", "Open-source research news, tools and methods"],
    ["Pekingnology", "Zichen Wang", "https://www.pekingnology.com/", "Chinese policy and opinion, in English"],
    ["Phillips's Newsletter", "Phillips P. O'Brien", "https://phillipspobrien.substack.com/", "The war in Ukraine and strategy"],
    ["Sinocism", "Bill Bishop", "https://sinocism.com/", "Chinese politics and policy"],
    ["SpyTalk", "Jeff Stein", "https://www.spytalk.co/", "Intelligence agencies and national security"]
  ];
  function lettersHtml(hit, typed) {
    var L = LETTERS.filter(function (x) { return hit(["Substack newsletter", x[0], x[1], x[3], hostOf(x[2])]); });
    return '<section class="srcnl"><h3>Newsletters on Substack</h3><p class="srcm">Links only. OSAP does not collect these newsletters, and listing one does not vouch for it. Many repeat other outlets, so follow a claim to where it was first reported.</p>' +
      (!L.length ? "<p>None of them matches these words.</p>" : "<details" + (typed ? " open" : "") + "><summary>" + plural(L.length, "newsletter") + '</summary><ul class="srcl">' + L.map(function (x) {
        return '<li class="srcr"><a href="' + esc(safeUrl(x[2])) + '" target="_blank" rel="noopener noreferrer">' + esc(x[0]) + '</a><span class="srcm">' + esc([x[1], x[3], hostOf(x[2])].filter(Boolean).join(" · ")) + "</span></li>"; }).join("") + "</ul></details>") + "</section>";
  }
  function noPlan() { var P = W.OSAP_TIER; return !!(P && P.on && P.on() && P.allows && !P.allows("full")); }
  /* the sites the server shows whole (tools/source_docs_lib.mjs showsWhole, which decides); this only saves a press that would be refused */
  function wholeHost(u) { var h = hostOf(u).toLowerCase(); return /(^|\.)(gov|mil|gov\.uk|parliament\.uk|europa\.eu)$/.test(h); }
  function libDraw() {
    if (!lib) return;
    var cc = libCc(), locked = noPlan(), mine = every(), q = libQ.trim().toLowerCase().split(/\s+/).filter(Boolean);
    var hit = function (parts) { var t = parts.join(" ").toLowerCase(); return q.every(function (w) { return t.indexOf(w) >= 0; }); };
    var a = mine.filter(function (x) { var r = x.r, p = r.rep || {}; return hit([r.t, r.u, r.d, r.c, r.q, r.n, says(r), p.t, p.s, p.c ? libName(p.c) : ""]); });
    var h = "<section><h3>Documents you read</h3>" + (!mine.length ? "<p>None yet. Open any report, press <b>Follow the trail</b>, then <b>Follow it to the source</b>, or start from your own question above. Each document you record is listed here with a link to it.</p>" :
      '<p class="srcm">' + (q.length ? a.length + " of " : "") + plural(mine.length, "document reading") + ", newest first. Kept on this device.</p>" + (a.length ? '<ul class="srcl">' + a.map(function (x) {
        return readingHtml(x.r).replace(/<\/li>$/, "") + '<button type="button" class="srcb" data-libgo="' + mine.indexOf(x) + '">' + (x.r.ask ? "Open this question" : "Open its trail") + '</button></li>'; }).join("") + "</ul>" : "<p>None of them matches these words.</p>")) + "</section>";
    h += "<section><h3>Official documents OSAP found" + (cc && cc !== "ww" ? ": " + esc(libName(cc)) : "") + "</h3>";
    if (!cc || cc === "ww") h += "<p>These are listed country by country. Open a country to see its documents.</p>";
    else if (locked) h += "<p>Part of the Full plan, with the claim ledgers they sit beside.</p>" + '<button type="button" class="srcb" data-libplan>See plans</button>';
    else if (lib.osapBusy) h += '<p role="status">Loading…</p>';
    else {
      var all2 = proposed(cc), b = all2.filter(function (x) { return hit([x.p.title, x.p.kind, x.p.u, x.p.date].concat(x.by.map(function (l) { return plain(l.t); }))); });
      h += '<p class="srcm">Official records, statements and research dated close to a story OSAP follows here and sharing its words. A machine proposal by fixed rules: a document may relate, and that does not show the story rests on it.</p>' +
        (!(W.OSAP_PAPERS && W.OSAP_PAPERS[cc]) ? "<p>OSAP holds no list of proposed documents for this country right now. That does not mean no document exists.</p>" : !all2.length ? "<p>None of the official records OSAP reads matches a story here right now. That does not mean no document exists.</p>" : !b.length ? "<p>None of them matches these words.</p>" :
          '<ul class="srcl">' + b.map(function (x) {
            return '<li class="srcr"><a href="' + esc(safeUrl(x.p.u)) + '" target="_blank" rel="noopener noreferrer">' + esc(x.p.title) + '</a><span class="srcm">' + esc([x.p.kind, x.p.date.slice(0, 10), hostOf(x.p.u)].filter(Boolean).join(" · ")) + '</span>' + (wholeHost(x.p.u) ? '<button type="button" class="srcb" data-libsee="' + esc(x.p.u) + '">Open it here</button>' : "") +
              x.by.map(function (l) { return '<span class="srcm">Beside: ' + esc(plain(l.t)) + '</span><button type="button" class="srcb" data-liblg="' + esc(l.id) + '">Open the claim ledger</button>'; }).join("") + "</li>"; }).join("") + "</ul>");
    }
    lib.querySelector(".srclist").innerHTML = h + "</section>" + lettersHtml(hit, q.length);
  }
  function library() {
    libClose(); css(); libBack = D.activeElement; libQ = "";
    lib = D.createElement("div"); lib.id = "srclib"; lib.className = "srcv"; lib.setAttribute("role", "dialog"); lib.setAttribute("aria-modal", "true"); lib.setAttribute("aria-label", "Source documents");
    lib.innerHTML = '<div class="srcbox"><div class="srctop"><h2>Source documents</h2><button type="button" class="srcx" aria-label="Close">×</button></div><div class="srcbody"><p class="srcwarn">A document shows what it says. It does not settle a claim by itself.</p>' +
      '<section><h3>Start from your own question</h3><p class="srcm">Search official documents, or one site, without a report to start from. Part of the Full plan.</p><label for="srclib-ask">The question or claim you are checking</label><input type="text" id="srclib-ask" maxlength="200" autocomplete="off"><button type="button" class="srcb srcp" data-libask>Find documents</button></section>' +
      '<section><h3>Open a document you already have</h3><p class="srcm">A PDF, Word, text or saved web page file. Search it for any words and see each one marked on the page. It is read on this device and never sent. Part of the Full plan.</p><button type="button" class="srcb srcp" data-libown>Open a file</button></section>' +
      '<label for="srclib-q">Find a document: its title, a passage, your note, the headline or the site</label><input type="text" id="srclib-q" maxlength="120" autocomplete="off"><div class="srclist"></div></div></div>';
    lib.addEventListener("click", libClick); lib.querySelector("#srclib-q").addEventListener("input", function (e) { libQ = e.target.value; libDraw(); });
    D.body.appendChild(lib); W.addEventListener("keydown", libKey, true);
    var cc = libCc(), Q = W.OSAP_LEDGERQ, me = lib;
    if (cc && cc !== "ww" && Q && Q.papers) { lib.osapBusy = true; Q.load(cc, function () { Q.papers(cc).then(function () { me.osapBusy = false; if (lib === me) libDraw(); }); }); }
    libDraw(); viewer(function () {}); lib.querySelector(".srcx").focus();
  }
  function libClose() { if (!lib) return; lib.remove(); lib = null; W.removeEventListener("keydown", libKey, true); if (libBack && libBack.focus && D.contains(libBack)) try { libBack.focus(); } catch (e) {} }
  function libKey(e) { if (viewing()) return; if (lib && !box && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); libClose(); } else if (lib && !box && e.key === "Enter" && e.target && e.target.id === "srclib-ask") { e.preventDefault(); libAsk(); } }
  function libAsk() { var i = D.getElementById("srclib-ask"), t = plain(i.value); if (!t) { i.focus(); return; } libClose(); question(t); }
  function libClick(e) {
    var b = e.target.closest && e.target.closest("button"); if (!b) { if (e.target === lib) libClose(); return; }
    if (b.classList.contains("srcx")) libClose();
    else if (b.hasAttribute("data-libplan")) { libClose(); W.OSAP_TIER.open("plans"); }
    else if (b.hasAttribute("data-libask")) libAsk();
    else if (b.hasAttribute("data-libown")) { if (noPlan()) { libClose(); W.OSAP_TIER.open("plans"); } else viewer(function (V) { V.pick({ q: libQ }); }); }
    else if (b.hasAttribute("data-libsee")) { var lu = b.getAttribute("data-libsee"), li = b.closest("li"), lt = li && li.querySelector("a"); viewer(function (V) { V.open({ url: lu, title: lt ? lt.textContent : "", q: libQ }); }); }
    else if (b.hasAttribute("data-liblg")) { var id = b.getAttribute("data-liblg"); libClose(); W.OSAP_LEDGERQ.open(libCc(), id); }
    else if (b.hasAttribute("data-libgo")) {
      var x = every()[+b.getAttribute("data-libgo")]; if (x && x.r.ask) { libClose(); question(x.r.c); return; } if (!x || !W.OSAP_FOLLOW) return;
      var p = x.r.rep || {}; libClose(); W.OSAP_FOLLOW.open({ k: x.k, u: p.u, t: p.t || x.r.c, s: p.s, d: p.d, c: p.c, own: p.own });
    }
  }
  D.addEventListener("osap-source", libDraw);
  function onKey(e) {
    if (!box || viewing()) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); }
    else if (e.key === "Enter" && e.target && e.target.tagName === "INPUT") { var id = e.target.id; if (id === "src-s") { e.preventDefault(); find(); } else if (id === "src-at") { e.preventDefault(); site(); } else if (id === "src-u") { e.preventDefault(); keep(); read(S.u, {}); } else if (id === "src-w") { e.preventDefault(); read(S.doc.asked, S.doc.meta); } }
  }
  /* the analyst's own question: no story, no dates and no headline but the question itself */
  function question(t) { t = plain(t).slice(0, 200); if (t) open({ key: askKey(t), ask: 1, title: t, rows: [[0, 0, 0, 0, 0, t]] }); }
  function open(o) {
    if (box) close(); css(); back = D.activeElement;
    var sug = suggest(o.rows, o.seeds), names = sug.filter(function (x) { return x.name; }), heads = [], seen = {};
    [o.title].concat((o.rows || []).map(function (r) { return r[5]; })).forEach(function (h) { h = plain(h); if (h && !seen[h] && heads.length < 40) { seen[h] = 1; heads.push(h); } });
    /* a filing or a transcript often comes before the reports about it, and a rule or a hearing record after them */
    S = { o: o, sug: sug, heads: heads, c: 0, q: (names.length ? names.slice(0, 2) : sug.slice(0, 2)).map(function (x) { return x.w; }).join(" "), from: shift(o.d0, -90), to: [shift(o.d, 30), new Date().toISOString().slice(0, 10)].sort()[0], u: safeUrl(o.u), at: "", w: "", res: null, one: null, doc: null, co: null, rec: blank(), run: {}, err: {}, need: "", saved: "", jump: "" };
    box = D.createElement("div"); box.id = "srcv"; box.className = "srcv"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "Follow it to the source");
    box.innerHTML = '<div class="srcbox"><div class="srctop"><h2>Follow it to the source</h2><button type="button" class="srcx" data-srcclose aria-label="Close">×</button></div><div class="srcbody"></div></div>';
    box.addEventListener("click", onClick); D.body.appendChild(box); W.addEventListener("keydown", onKey, true);
    draw(); viewer(function () {}); box.querySelector(".srcx").focus();
  }
  function close() { if (!box) return; box.remove(); box = null; S = null; W.removeEventListener("keydown", onKey, true); if (back && back.focus && D.contains(back)) try { back.focus(); } catch (e) {} }
  /* the newest articles worldwide for a few words, for a page that lists them itself (assets/osap-wksit.js): that one collection, or an error that says why */
  function newest(q) { return ask(new URLSearchParams({ q: String(q || "").slice(0, 120), col: "newest" }).toString()).then(function (j) { var c = (j.collections || [])[0]; if (!c || c.state !== "ok") throw new Error((c && c.why) || "The newest articles could not be read."); return c; }); }
  W.OSAP_SOURCE = { newest: newest, library: library, all: every, list: list, open: open, question: question, close: close, isOpen: function () { return !!box; }, readings: readings, adopt: adopt, html: html, lines: lines, _t: T };
})();
