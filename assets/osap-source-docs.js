/* AXIOM OSAP · Follow it to the source (owner 2026-12-23: "we need to change OSAPs rules to be able to follow the actual claim
   trail" and "make sure that this ability goes into the OSAP software so a human can use it"). A trail made of headlines stops at
   what outlets said a document says. Here an analyst goes on to the document, by hand, in three steps:
     1. Find it: search company filings, U.S. rules and notices, the U.S. Congress and the UK Parliament, or paste any address.
     2. Read it: OSAP opens the document and shows only the passages that hold the analyst's words, with the page in a PDF. For a
        company it can also count the same words in its other reports, to see when it started saying it.
     3. Record it: the analyst marks what the document says next to the headline, with the passage and a note.
   Opened from a claim ledger (assets/osap-ledger.js) and Go deeper (assets/osap-threads.js).
   Doctrine, said on the page: a document is a record of what it says, and does not settle the claim by itself; "official" says
   whose site it is, not that it is right; the reading is the analyst's own and OSAP rates nothing; no AI takes part. A document
   that could not be opened is never shown as one that does not mention the claim. A reading stays on this device until the
   analyst saves the trail (My work or a team case), marked as theirs; nothing in the ledger, its counts or its fingerprint changes.
   Server: netlify/functions/osap-source-docs.mjs (rules srcdoc-v1), which checks sign-in and the plan. Every value is text.
   API: window.OSAP_SOURCE { open({ key, title, rows, seeds, d0, d }), close(), isOpen(), readings(key), adopt(from, to), html(key), lines(key), _t }
   Event: "osap-source" on document after a reading is saved or removed. */
(function () {
  "use strict";
  var API = "api/source-docs", KEY = "osap-srcread", MAX_PER = 40;
  var SAYS = { same: "Says what the headline says", more: "Says more than the headline", diff: "Says something different", none: "Does not mention it", shut: "Could not be opened" };
  var ORDER = ["same", "more", "diff", "none", "shut"];

  /* ---------- pure helpers (tests/source_docs.test.mjs) ---------- */
  function plain(s) { return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim(); }
  /* Words to start from: names in the headlines (written with a capital wherever they appear), those the ledger was built on
     first. A country or a job title alone finds everything, so those are offered last. */
  var WEAK = /^(the|a|an|and|or|of|in|on|at|to|for|by|with|from|as|is|are|was|were|be|has|have|had|not|no|new|says?|said|after|before|over|amid|about|into|his|her|its|their|it|he|she|they|who|what|why|how|when|will|would|could|may|can|more|than|live|watch|update|breaking|us|u\.s|uk|un|eu|usa|united|states|china|chinese|russia|russian|iran|iranian|israel|israeli|ukraine|ukrainian|america|american|europe|european|president|minister|secretary|house|senate|congress|court|government|ministry|police|army|military|ceo|january|february|march|april|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i;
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
  function shift(d, days) { var t = Date.parse(String(d || "").slice(0, 10) + "T00:00Z"); return isFinite(t) ? new Date(t + days * 864e5).toISOString().slice(0, 10) : ""; }
  /* one reading as lines of plain text, for the saved trail */
  function line(r) {
    return "- " + (SAYS[r.v] || "") + ": " + plain(r.t).slice(0, 160) + (r.d ? " (" + r.d + ")" : "") + (r.pg ? ", PDF page " + r.pg : "") + ". " + r.u +
      (r.q ? ' "' + plain(r.q).slice(0, 420) + '"' + (r.typed ? " (passage typed or edited by the analyst)" : "") : "") + (r.n ? " Analyst: " + plain(r.n).slice(0, 300) : "") +
      (r.h ? " [read " + String(r.at || "").slice(0, 10) + ", SHA-256 " + r.h.slice(0, 16) + "]" : "");
  }
  var T = { suggest: suggest, shift: shift, line: line, plain: plain, SAYS: SAYS };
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
  function adopt(from, to) { var a = readings(from); if (!a.length || from === to) return; store(to, readings(to).concat(a).slice(0, MAX_PER)) && store(from, []); }
  function readingHtml(r, i) {
    return '<li class="srcr"><span class="srcv srcv-' + r.v + '">' + esc(SAYS[r.v]) + '</span> <a href="' + esc(safeUrl(r.u)) + '" target="_blank" rel="noopener noreferrer">' + esc(r.t || hostOf(r.u)) + "</a>" +
      '<span class="srcm">' + esc([r.d, hostOf(r.u), r.pg ? "PDF page " + r.pg : ""].filter(Boolean).join(" · ")) + "</span>" +
      (r.q ? "<blockquote>" + esc(r.q) + "</blockquote>" + (r.typed ? '<span class="srcm">Passage typed or edited by you, not as OSAP read it.</span>' : "") : "") +
      (r.n ? "<p><b>Your note:</b> " + esc(r.n) + "</p>" : "") + '<span class="srcm">Next to the headline: ' + esc(r.c || "") + "</span>" +
      (i == null ? "" : '<button type="button" class="srcb" data-srcdel="' + i + '">Remove</button>') + "</li>";
  }
  /* inside a claim ledger: the readings, and the way in */
  function html(k) {
    css(); var l = readings(k);
    return '<div class="srcin">' + (l.length ? '<ul class="srcl">' + l.map(function (r) { return readingHtml(r); }).join("") + "</ul>" : "<p>No source document read yet. The trail so far is what outlets said.</p>") +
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
  function find() { keep(); if (!S.q.trim()) { S.err.find = "Type a name or a few words first."; draw(); return; } S.res = null; go("find", new URLSearchParams({ q: S.q, from: S.from, to: S.to }).toString(), function (j) { S.res = j; }); }
  function read(u, meta) {
    keep(); u = String(u || "").trim(); if (!safeUrl(u)) { S.err.read = "Paste a full web address that starts with https."; draw(); return; }
    if (!S.w.trim()) S.w = S.q;
    if (!S.w.trim()) { S.err.read = "Type the words to look for first."; draw(); return; }
    var same = S.doc && S.doc.asked === u; S.doc = { asked: u, meta: meta || (same ? S.doc.meta : {}) }; if (!same) S.rec = blank(); S.co = null; S.saved = "";
    go("read", new URLSearchParams({ open: u, q: S.w }).toString(), function (j) { S.doc.j = j; if (!j.ok) S.rec.v = "shut"; else if (S.rec.v === "shut") S.rec.v = ""; });
    S.jump = ".srcdoc";
  }
  function company(cik) { keep(); go("co", new URLSearchParams({ company: cik, q: S.w || S.q }).toString(), function (j) { S.co = j; }); }

  /* ---------- the view ---------- */
  var CSS = ".srcin{font-size:13.5px}.srcl{list-style:none;margin:0 0 8px;padding:0}.srcr{padding:8px 0;border-top:1px solid var(--line-soft,var(--line,#ddd));overflow-wrap:anywhere}.srcr a{font-weight:600;color:inherit}.srcr p{margin:4px 0}" +
    ".srcm{display:block;font-size:12px;color:var(--muted,#555);overflow-wrap:anywhere}.srcin blockquote,#srcv blockquote{margin:6px 0;padding:6px 10px;border-left:3px solid var(--accent,#1D5A86);background:var(--surface2,#f4f4f4);font-size:13px;line-height:1.45}" +
    ".srcv{display:inline-block;margin-right:4px;padding:1px 8px;border:1px solid var(--line,#ccc);border-radius:10px;font-size:12px;font-weight:700}.srcv-diff{border-color:#dc2626}.srcv-more{border-color:#d97706}.srcv-same{border-color:#15803d}" +
    ".srcb{display:inline-flex;align-items:center;min-height:36px;margin:6px 6px 0 0;padding:4px 12px;font:inherit;font-size:13px;font-weight:600;border:1px solid var(--line,#ccc);border-radius:6px;background:var(--surface,#fff);color:var(--ink,#111);cursor:pointer}.srcb[disabled]{opacity:.55;cursor:default}" +
    ".srcp{border-color:var(--accent,#1D5A86);background:var(--accent-soft,#D6E3EE);font-weight:700}" +
    "#srcv{position:fixed;inset:0;z-index:6003;display:flex;justify-content:center;background:rgba(0,0,0,.45)}#srcv .srcbox{display:flex;flex-direction:column;width:min(100%,920px);height:100%;max-height:var(--app-h,100%);background:var(--surface,#fff);color:var(--ink,#111);box-shadow:0 0 30px rgba(0,0,0,.35)}" +
    "#srcv .srctop{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid var(--line,#ccc)}#srcv h2{flex:1 1 auto;margin:0;font-size:17px}#srcv .srcx{min-width:40px;min-height:40px;font-size:22px;line-height:1;background:none;border:1px solid var(--line,#ccc);border-radius:6px;color:var(--ink,#111);cursor:pointer}" +
    "#srcv .srcbody{flex:1 1 auto;overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:12px 14px 32px;font-size:13.5px;line-height:1.45}#srcv section{margin:0 0 20px}#srcv h3{margin:0 0 4px;font-size:15px}#srcv h4{margin:12px 0 2px;font-size:13.5px}#srcv p{margin:4px 0}" +
    "#srcv .srcwarn{margin:0 0 14px;padding:6px 10px;border-left:3px solid #b45309;background:var(--surface2,#f4f4f4);font-size:12.5px}" +
    "#srcv label{display:block;margin:8px 0 2px;font-size:12.5px;font-weight:600}#srcv input[type=text],#srcv input[type=url],#srcv input[type=date],#srcv select,#srcv textarea{display:block;width:100%;box-sizing:border-box;min-height:38px;padding:6px 8px;font:inherit;font-size:16px;border:1px solid var(--line,#ccc);border-radius:6px;background:var(--surface,#fff);color:var(--ink,#111)}" +
    "#srcv .srcrow{display:grid;grid-template-columns:1fr 1fr;gap:10px}#srcv .srcchip{min-height:32px;margin:4px 4px 0 0;padding:2px 10px;font:inherit;font-size:12.5px;border:1px solid var(--line,#ccc);border-radius:14px;background:var(--surface,#fff);color:var(--ink,#111);cursor:pointer}" +
    "#srcv .srcerr{color:var(--ink,#111);font-weight:600;border-left:3px solid #dc2626;padding-left:8px}#srcv .srcdoc{padding:10px 12px;border:1px solid var(--line,#ccc);border-radius:8px}#srcv mark{background:#fde68a;color:#111;padding:0 1px}#srcv fieldset{margin:8px 0 0;padding:0;border:0}#srcv legend{font-size:12.5px;font-weight:600;padding:0}#srcv .srcopt{display:flex;align-items:center;gap:8px;min-height:34px;margin:0;font-size:13.5px;font-weight:400}#srcv code{overflow-wrap:anywhere}" +
    "#srcv table{width:100%;border-collapse:collapse;font-size:12.5px}#srcv th,#srcv td{padding:5px 6px;border-top:1px solid var(--line-soft,var(--line,#ddd));text-align:left;white-space:normal}#srcv summary{padding:10px 0;cursor:pointer}#srcv .srctw{overflow-x:auto}";
  function css() { if (!D.getElementById("srcv-css")) { var s = D.createElement("style"); s.id = "srcv-css"; s.textContent = CSS; D.head.appendChild(s); } }
  function blank() { return { v: "", q: "", raw: "", pg: "", n: "" }; }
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
    return (S.res.collections || []).map(function (c, ci) {
      var n = c.items.length;
      return "<h4>" + esc(c.name) + "</h4>" + (c.state !== "ok" ? '<p class="srcerr">Not searched: ' + esc(c.why) + "</p>" : n ? '<p class="srcm">' + (c.total > n ? "The first " + n + " of about " + c.total : plural(n, "document")) + '</p><ul class="srcl">' + c.items.map(function (it, i) { return itemHtml(it, ci + ":" + i); }).join("") + "</ul>"
        : '<p class="srcm">Nothing found with these words and dates. ' + esc(c.covers) + ".</p>");
    }).join("");
  }
  /* other places, opened in the analyst's own browser: OSAP does not search these */
  function elsewhere() {
    var q = encodeURIComponent(S.q.trim()), L = [["U.S. court records (CourtListener)", "https://www.courtlistener.com/?q=" + q], ["House committee documents", "https://docs.house.gov/"], ["United Nations documents", "https://digitallibrary.un.org/search?p=" + q], ["European Union law and documents", "https://eur-lex.europa.eu/search.html?scope=EURLEX&type=quick&text=" + q]];
    return '<details><summary>Places OSAP does not search</summary><p class="srcm">These open in your browser, so the site sees your connection. Copy the document\'s address and paste it below.</p><ul>' + L.map(function (x) { return '<li><a href="' + esc(x[1]) + '" target="_blank" rel="noopener noreferrer">' + esc(x[0]) + "</a></li>"; }).join("") + "</ul></details>";
  }
  function docHtml() {
    var d = S.doc, h = "<h3>2. Read it</h3>";
    if (!d) return h + '<p class="srcm">Pick a document above, or paste its address.</p>' + pasteHtml() + errHtml("read");
    if (S.run.read) return h + '<div class="srcdoc"><p role="status">Opening the document and looking for your words. A long PDF can take half a minute.</p></div>';
    var j = d.j, m = d.meta || {}, out = "";
    if (!j) return h + pasteHtml() + errHtml("read");
    if (!j.ok) out = "<p><b>" + esc(m.title || hostOf(d.asked)) + '</b></p><p class="srcerr">' + esc(j.why) + '</p><p>This does not tell you what the document says. <a href="' + esc(safeUrl(d.asked)) + '" target="_blank" rel="noopener noreferrer">Open it yourself</a>, then copy the passage into step 3.</p>';
    else {
      out = '<p><b><a href="' + esc(safeUrl(m.u || j.url)) + '" target="_blank" rel="noopener noreferrer">' + esc(m.title || j.title || hostOf(j.url)) + "</a></b></p>" +
        '<p class="srcm">' + esc([hostOf(j.url), j.host === "official" ? "a government, parliament or international body's site" : "not a government site", j.n_pages ? plural(j.n_pages, "PDF page") : ""].filter(Boolean).join(" · ")) + "</p>" +
        "<p>" + (j.words || []).map(function (w) { var n = (j.counts || {})[w] || 0; return "<b>" + esc(w) + "</b>: " + (n ? plural(n, "time") : "not found"); }).join(" · ") + "</p>";
      if (!j.total) out += "<p>None of these words is in the text OSAP could read. Try the words the document itself would use before you record that it does not mention the claim.</p>";
      out += '<label for="src-w">Look for other words in this document (put "quotes" around a phrase)</label><input type="text" id="src-w" maxlength="120" value="' + esc(S.w) + '"><button type="button" class="srcb" data-srcagain>Look again</button>' +
        (m.cik ? '<button type="button" class="srcb" data-srcco="' + esc(m.cik) + '"' + (S.run.co ? " disabled" : "") + ">" + (S.run.co ? "Reading its other reports…" : "Same words in this company's other reports") + "</button>" : "") + errHtml("co") + coHtml();
      if (j.total) out += "<h4>" + (j.passages.length < j.total ? "The first " + j.passages.length + " of " + plural(j.total, "passage") : plural(j.total, "passage")) + "</h4>" +
        j.passages.map(function (p, i) { return "<blockquote>" + hl(p.text, j.words) + '<span class="srcm">' + (j.type === "pdf" ? "PDF page " + p.page + " (a number printed on the page can differ)" : "") + '</span><button type="button" class="srcb" data-srcuse="' + i + '">Use this passage</button></blockquote>'; }).join("");
      out += '<p class="srcm">Read ' + esc(String(j.read_at || "").slice(0, 16).replace("T", " ")) + "Z. Fingerprint of the file (SHA-256): <code>" + esc(j.sha256) + "</code>. Text taken from a PDF can lose letters or pick up line numbers: check a quote against the page before you publish it.</p>";
    }
    return h + '<div class="srcdoc">' + out + "</div>" + pasteHtml() + errHtml("read");
  }
  function coHtml() {
    var c = S.co; if (!c) return ""; if (!c.ok) return '<p class="srcerr">' + esc(c.why) + "</p>";
    var w = c.words || [];
    return "<h4>" + esc(c.who) + ': the same words in its newest reports</h4><div class="srctw"><table><thead><tr><th>Report</th><th>Filed</th>' + w.map(function (x) { return "<th>" + esc(x) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      (c.rows || []).map(function (r) { return '<tr><td><a href="' + esc(safeUrl(r.u)) + '" target="_blank" rel="noopener noreferrer">' + esc(r.form) + "</a></td><td>" + esc(r.date) + "</td>" + (r.ok ? w.map(function (x) { return "<td>" + (r.counts[x] || 0) + "</td>"; }).join("") : '<td colspan="' + w.length + '">Not read: ' + esc(r.why) + "</td>") + "</tr>"; }).join("") +
      '</tbody></table></div><p class="srcm">Main documents of its annual and quarterly reports, without exhibits. A zero means these words are absent, not that the company said nothing on the subject.</p>';
  }
  function pasteHtml() { return '<label for="src-u">Address of a document you already found (web page, text or PDF)</label><input type="url" id="src-u" inputmode="url" autocomplete="off" placeholder="https://" value="' + esc(S.u) + '"><button type="button" class="srcb" data-srcpaste>Read this address</button>'; }
  function recHtml() {
    var h = "<h3>3. Record what it says</h3>", r = S.rec, d = S.doc, l = readings(S.o.key);
    if (d && d.j && !S.run.read) {
      h += '<label for="src-c">The headline you are checking</label><select id="src-c">' + S.heads.map(function (x, i) { return '<option value="' + i + '"' + (i === S.c ? " selected" : "") + ">" + esc(x) + "</option>"; }).join("") + "</select>" +
        "<fieldset><legend>Next to that headline, the document</legend>" + ORDER.map(function (v) { return '<label class="srcopt"><input type="radio" name="src-v" value="' + v + '"' + (r.v === v ? " checked" : "") + "> " + esc(SAYS[v]) + "</label>"; }).join("") + "</fieldset>" +
        '<label for="src-q">Passage</label><textarea id="src-q" rows="4" maxlength="1500">' + esc(r.q) + "</textarea>" +
        '<label for="src-pg">PDF page, if it has one</label><input type="text" id="src-pg" maxlength="12" value="' + esc(r.pg) + '"><label for="src-n">Your note</label><textarea id="src-n" rows="2" maxlength="600">' + esc(r.n) + "</textarea>" +
        '<button type="button" class="srcb srcp" data-srcsave>Save this reading</button>' + errHtml("rec");
    } else h += '<p class="srcm">Open a document first.</p>';
    if (S.saved) h += '<p role="status"><b>' + esc(S.saved) + "</b></p>";
    if (l.length) h += "<h4>Your readings for this story</h4>" + '<ul class="srcl">' + l.map(readingHtml).join("") + "</ul>" + '<p class="srcm">Kept on this device. In a claim ledger, Save this trail with a note puts them in My work or your team case.</p>';
    return "<section>" + h + "</section>";
  }
  /* what is typed survives a redraw */
  function keep() {
    if (!box || !S) return; var v = function (id) { var e = D.getElementById(id); return e ? e.value : null; }, x;
    if ((x = v("src-s")) != null) S.q = x; if ((x = v("src-from")) != null) S.from = x; if ((x = v("src-to")) != null) S.to = x; if ((x = v("src-u")) != null) S.u = x; if ((x = v("src-w")) != null) S.w = x;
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
      '<button type="button" class="srcb srcp" data-srcfind' + (S.run.find ? " disabled" : "") + ">Search official documents</button>" + errHtml("find") + resHtml() + elsewhere() + "</section>" +
      "<section>" + docHtml() + "</section>" + recHtml();
    b.scrollTop = top;
    if (S.jump) { var e = box.querySelector(S.jump); if (e) { S.jump = ""; e.scrollIntoView({ block: "start" }); } }
    if (f && D.getElementById(f)) D.getElementById(f).focus({ preventScroll: true });
  }
  function save() {
    keep(); var r = S.rec, d = S.doc, j = d && d.j; if (!j) return; S.err.rec = "";
    var why = !r.v ? "Choose what the document says next to the headline." : (r.v === "same" || r.v === "more" || r.v === "diff") && !r.q.trim() ? "Add the passage that shows it." :
      r.v === "none" && !j.ok ? "OSAP could not open this document, so choose Could not be opened, or paste the passage you read yourself." : "";
    var l = readings(S.o.key); if (!why && l.length >= MAX_PER) why = "This story already has " + MAX_PER + " readings. Remove one first.";
    if (why) { S.err.rec = why; draw(); return; }
    var m = d.meta || {}, q = r.q.trim();
    l.push({ v: r.v, u: safeUrl(m.u || (j.ok && j.url) || d.asked), t: plain(m.title || j.title || hostOf(d.asked)).slice(0, 300), d: String(m.date || "").slice(0, 10), c: plain(S.heads[S.c]).slice(0, 300), q: q.slice(0, 1500), typed: q && plain(q) !== plain(r.raw) ? 1 : 0,
      pg: plain(r.pg).slice(0, 12), n: r.n.trim().slice(0, 600), w: (j.words || []).slice(0, 6), h: j.ok ? String(j.sha256 || "") : "", at: (j.ok && j.read_at) || new Date().toISOString() });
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
    else if (has("data-srcadd")) { el = D.getElementById("src-s"); var w = get("data-srcadd"); if ((" " + el.value.toLowerCase() + " ").indexOf(" " + w.toLowerCase() + " ") < 0) el.value = (el.value.trim() + " " + w).trim(); keep(); el.focus(); }
    else if (has("data-srcread")) { var p = get("data-srcread").split(":"), it = S.res.collections[+p[0]].items[+p[1]]; keep(); S.w = S.q; el = D.getElementById("src-w"); if (el) el.value = S.w; read(it.read || it.u, it); }
    else if (has("data-srcpaste")) { keep(); read(S.u, {}); }
    else if (has("data-srcagain")) read(S.doc.asked, S.doc.meta);
    else if (has("data-srcco")) company(get("data-srcco"));
    else if (has("data-srcuse")) { var x = S.doc.j.passages[+get("data-srcuse")]; keep(); S.err.rec = ""; S.rec.q = S.rec.raw = x.text; S.rec.pg = S.doc.j.type === "pdf" ? String(x.page) : ""; D.getElementById("src-q").value = S.rec.q; D.getElementById("src-pg").value = S.rec.pg; S.jump = "#src-c"; draw(); }
    else if (has("data-srcsave")) save();
    else if (has("data-srcdel")) { var l = readings(S.o.key); l.splice(+get("data-srcdel"), 1); S.saved = store(S.o.key, l) ? "Reading removed." : ""; draw(); }
    else if (has("data-srcplan")) { var n = S.need; close(); W.OSAP_TIER.open(n === "signin" ? "in" : "plans"); }
  }
  function onKey(e) {
    if (!box) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); }
    else if (e.key === "Enter" && e.target && e.target.tagName === "INPUT") { var id = e.target.id; if (id === "src-s") { e.preventDefault(); find(); } else if (id === "src-u") { e.preventDefault(); keep(); read(S.u, {}); } else if (id === "src-w") { e.preventDefault(); read(S.doc.asked, S.doc.meta); } }
  }
  function open(o) {
    if (box) close(); css(); back = D.activeElement;
    var sug = suggest(o.rows, o.seeds), names = sug.filter(function (x) { return x.name; }), heads = [], seen = {};
    [o.title].concat((o.rows || []).map(function (r) { return r[5]; })).forEach(function (h) { h = plain(h); if (h && !seen[h] && heads.length < 40) { seen[h] = 1; heads.push(h); } });
    /* a filing or a transcript often comes before the reports about it, and a rule or a hearing record after them */
    S = { o: o, sug: sug, heads: heads, c: 0, q: (names.length ? names.slice(0, 2) : sug.slice(0, 2)).map(function (x) { return x.w; }).join(" "), from: shift(o.d0, -90), to: [shift(o.d, 30), new Date().toISOString().slice(0, 10)].sort()[0], u: "", w: "", res: null, doc: null, co: null, rec: blank(), run: {}, err: {}, need: "", saved: "", jump: "" };
    box = D.createElement("div"); box.id = "srcv"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "Follow it to the source");
    box.innerHTML = '<div class="srcbox"><div class="srctop"><h2>Follow it to the source</h2><button type="button" class="srcx" data-srcclose aria-label="Close">×</button></div><div class="srcbody"></div></div>';
    box.addEventListener("click", onClick); D.body.appendChild(box); W.addEventListener("keydown", onKey, true);
    draw(); box.querySelector(".srcx").focus();
  }
  function close() { if (!box) return; box.remove(); box = null; S = null; W.removeEventListener("keydown", onKey, true); if (back && back.focus && D.contains(back)) try { back.focus(); } catch (e) {} }
  W.OSAP_SOURCE = { open: open, close: close, isOpen: function () { return !!box; }, readings: readings, adopt: adopt, html: html, lines: lines, _t: T };
})();
