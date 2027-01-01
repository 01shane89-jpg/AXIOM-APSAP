/* AXIOM OSAP · Find in a report (owner 2026-12-31: "a built in document viewer so we can search key words and see specific
   highlights on these source documents or any document for that matter. can we do this with all the reports?").
   A "Find in report" button on every report OSAP opens: the analyst types words, every place they stand is marked in the report
   itself, and Next and Previous walk through them. The document viewer (assets/osap-docview.js) uses the same words, counting
   rules, colors and search bar, so a count means the same in a report and in a source document.
   Rules, the same as the server's (tools/source_docs_lib.mjs countWords and wordRe, held together by tests/docview.test.mjs):
   any case; a word is found from its start ("subpoena" finds "subpoenas", "export" does not find "reexport"), except in scripts
   written without spaces; "quotes" keep a phrase together, and two to four words typed side by side are counted as a phrase too.
   It only marks what is on the screen: no report, record, count or fingerprint changes, nothing is sent and nothing is kept.
   Marks are drawn with the browser's highlight feature, which leaves the page's own text alone; without it, Next and Previous
   select the match instead. Marks and the bar stay out of prints and PDFs.
   API: window.OSAP_FIND { terms(q), scan(text, words), spots(hits), counts(hits, n), bar(opts), css(), close(), isOpen() } */
(function () {
  "use strict";
  var MAX_Q = 120;
  /* ---------- the words ---------- */
  function parse(q) {
    var s = String(q || "").replace(/[\u201c\u201d]/g, '"').replace(/[\u0000-\u001f]/g, " ").slice(0, MAX_Q), out = [], re = /"([^"]+)"|([^\s"]+)/g, m;
    while ((m = re.exec(s))) {
      var w = (m[1] || m[2]).replace(/[()[\]{}<>\\:*?^~|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60), lw = w.toLowerCase();
      if ((w.match(/[\p{L}\p{N}]/gu) || []).length >= 2 && !out.some(function (x) { return x.toLowerCase() === lw; })) out.push(w);
    }
    return out.slice(0, 6);
  }
  function terms(q) {
    var words = parse(q); if (!words.length) return [];
    var runs = String(q).replace(/[\u201c\u201d]/g, '"').slice(0, MAX_Q).split(/"[^"]*"|"/).map(function (r) { return parse(r).join(" "); }).filter(function (r) { var n = r.split(" ").length; return n > 1 && n < 5; });
    return runs.concat(words).filter(function (w, i, l) { return l.indexOf(w) === i; });
  }
  var UNSPACED = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u, LETTER = /[\p{L}\p{N}]$/u;
  /** every place each word stands: [{ a, b, w }] by place, w the word's number */
  function scan(text, words) {
    var out = [];
    words.forEach(function (w, wi) {
      var re = new RegExp(w.split(/\s+/).map(function (x) { return x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/['\u2019]/g, "['\u2019]"); }).join("\\s+"), "giu"), free = UNSPACED.test(w), m;
      while ((m = re.exec(text))) {
        /* the character before it, checked by hand: older Safari has no look-behind */
        if (!free && m.index && LETTER.test(text.slice(Math.max(0, m.index - 2), m.index))) { re.lastIndex = m.index + 1; continue; }
        out.push({ a: m.index, b: m.index + m[0].length, w: wi });
      }
    });
    return out.sort(function (x, y) { return x.a - y.a || y.b - x.b; });
  }
  /** the places to walk through: a word inside a phrase already counted at that place is not a second stop */
  function spots(hits) {
    var out = [], end = -1;
    hits.forEach(function (h) { if (h.b <= end) return; out.push(h); end = h.b; });
    return out;
  }
  function counts(hits, n) { var c = []; while (c.length < n) c.push(0); hits.forEach(function (h) { c[h.w]++; }); return c; }
  var T = { terms: terms, scan: scan, spots: spots, counts: counts };
  if (typeof module === "object" && module.exports) module.exports = T;
  if (typeof window === "undefined") return;

  var W = window, D = document, COLORS = ["#fde047", "#93c5fd", "#86efac", "#f9a8d4", "#fdba74", "#c4b5fd"], NOW = "#b91c1c", HL = !!(W.CSS && W.CSS.highlights && W.Highlight);
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function name(w) { return /\s/.test(w) ? "\u201c" + w + "\u201d" : w; }

  /* ---------- the search bar, shared with the document viewer ---------- */
  function css() {
    if (D.getElementById("ofind-css")) return; var s = D.createElement("style"); s.id = "ofind-css";
    s.textContent = ".ofind{box-sizing:border-box;display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 10px;font:13px/1.35 system-ui,-apple-system,'Segoe UI',sans-serif;background:var(--surface,#fff);color:var(--ink,#111);border:1px solid var(--line,#b8c2cc);border-radius:8px;text-align:left}" +
      ".ofind .ofr{flex:1 1 100%;min-width:0;display:flex;align-items:center;gap:6px}.ofind input{flex:1 1 70px;min-width:0;box-sizing:border-box;height:38px;margin:0;padding:4px 10px;font:inherit;font-size:16px;color:var(--ink,#111);background:var(--surface,#fff);border:1px solid var(--line,#8a96a3);border-radius:6px}.ofind input:focus{outline:2px solid var(--accent,#1D5A86);outline-offset:0}" +
      ".ofind .ofn{flex:0 0 auto;min-width:56px;text-align:center;white-space:nowrap;font-weight:600;font-variant-numeric:tabular-nums}.ofind button{font:inherit;color:var(--ink,#111);background:var(--surface,#fff);border:1px solid var(--line,#8a96a3);border-radius:6px;cursor:pointer}.ofind button[disabled]{opacity:.45;cursor:default}" +
      ".ofind .ofb{flex:0 0 auto;width:38px;height:38px;padding:0;display:inline-flex;align-items:center;justify-content:center}.ofind .ofw{flex:1 1 100%;display:flex;flex-wrap:wrap;gap:6px}.ofind .ofw:empty,.ofind .ofm:empty{display:none}.ofind .ofm{flex:1 1 100%;margin:0;font-size:12.5px}" +
      ".ofind .ofc{display:inline-flex;align-items:center;gap:6px;min-height:30px;padding:2px 10px;font-size:12.5px;border-radius:15px;overflow-wrap:anywhere;text-align:left}.ofind .ofc i{flex:0 0 auto;width:12px;height:12px;border-radius:3px;border:1px solid rgba(0,0,0,.35)}.ofind .ofc[aria-pressed=false]{opacity:.6;text-decoration:line-through}@media (max-width:760px){.ofind .ofw{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none}.ofind .ofc{flex:0 0 auto;max-width:70vw;white-space:nowrap;overflow:hidden}}.ofind .ofb[data-of=x]{font-size:21px;line-height:1}" +
      ".ofindb{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}.ofindb svg{flex:0 0 auto}" +
      ".ofind.oflt{position:sticky;z-index:6;margin:0 auto 10px;box-shadow:0 2px 10px rgba(0,0,0,.18)}#brief .ofind{max-width:800px;background:#fff;color:#111;border-color:#b8c2cc}#brief .ofind input,#brief .ofind button{background:#fff;color:#111;border-color:#8a96a3}" +
      "#brief .ofindf{position:fixed;z-index:6;left:12px;bottom:calc(14px + env(safe-area-inset-bottom,0px));display:none;align-items:center;gap:6px;min-height:44px;padding:8px 16px;font:600 13.5px/1.2 system-ui,-apple-system,'Segoe UI',sans-serif;color:#fff;background:#12324a;border:1px solid #fff;border-radius:22px;box-shadow:0 2px 10px rgba(0,0,0,.35);cursor:pointer}#brief .ofindf.on{display:inline-flex}#brief:has(.ofind) .ofindf{display:none}" +
      ".ofico{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;gap:4px;min-width:32px;min-height:28px;padding:2px 8px;font:inherit;font-size:12px;font-weight:600;color:var(--accent,#1d5a86);background:none;border:1px solid var(--line,#c5ced8);border-radius:14px;cursor:pointer}html.phone .ofico{min-width:40px;min-height:36px}.pkghead .ofico{margin-left:auto}.pkghead .ofico~.osh,.pkghead .ofico~.x,.pkghead .ofico~.pkgsee{margin-left:6px}.pkghead .pkgsee~.ofico,.pkghead .osh~.ofico,.pkghead .refresh~.ofico{margin-left:6px}" +
      (HL ? COLORS.map(function (c, i) { return "::highlight(osapf-" + i + "){background-color:" + c + ";color:#111}"; }).join("") + "::highlight(osapf-now){background-color:" + NOW + ";color:#fff}@media print{::highlight(osapf-now),::highlight(osapf-0),::highlight(osapf-1),::highlight(osapf-2),::highlight(osapf-3),::highlight(osapf-4),::highlight(osapf-5){background-color:transparent;color:inherit}}" : "") +
      "@media print{.ofind,.ofindb,.ofindf,.ofico{display:none!important}}";
    D.head.appendChild(s);
  }
  var LENS = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L21 21"/></svg>';
  function arrow(d) { return '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="' + (d < 0 ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6") + '"/></svg>'; }
  /**
   * The bar. o: { label, q, type(words) on new words, move(1|-1), off(on[]) when a word is switched off or on, close() (none: no × button) }.
   * Returns { el, input, words(), on(), show({ counts, at, n, note }) }.
   */
  function bar(o) {
    css(); var el = D.createElement("div"), words = [], on = [], timer = 0; el.className = "ofind noprint"; el.setAttribute("data-pdf-hide", ""); el.setAttribute("data-noi18n", ""); el.setAttribute("role", "search");
    el.innerHTML = '<div class="ofr"><input type="text" maxlength="' + MAX_Q + '" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="search" aria-label="' + esc(o.label) + '" placeholder="' + esc(o.label) + '"><span class="ofn" aria-live="polite"></span>' +
      '<button type="button" class="ofb" data-of="-1" aria-label="Previous match" title="Previous match (Shift+Enter)">' + arrow(-1) + '</button><button type="button" class="ofb" data-of="1" aria-label="Next match" title="Next match (Enter)">' + arrow(1) + "</button>" +
      (o.close ? '<button type="button" class="ofb" data-of="x" aria-label="Close find">\u00d7</button>' : "") + '</div><div class="ofw"></div><p class="ofm"></p>';
    var inp = el.querySelector("input"), num = el.querySelector(".ofn"), chips = el.querySelector(".ofw"), msg = el.querySelector(".ofm"), nav = el.querySelectorAll('[data-of="1"],[data-of="-1"]');
    function typed() { clearTimeout(timer); timer = 0; words = terms(inp.value); on = words.map(function () { return true; }); o.type(words); }
    inp.value = o.q || "";
    inp.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(typed, 220); });
    inp.addEventListener("keydown", function (e) { if (e.key !== "Enter" || e.isComposing) return; e.preventDefault(); e.stopPropagation(); if (timer) typed(); else o.move(e.shiftKey ? -1 : 1); });
    el.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button"); if (!b) return; e.stopPropagation(); var k = b.getAttribute("data-of");
      if (k === "x") o.close(); else if (k) { if (timer) typed(); else o.move(+k); }
      else { var i = +b.getAttribute("data-ofw"); on[i] = !on[i]; o.off(on); }
    });
    return {
      el: el, input: inp, words: function () { return words; }, on: function () { return on; }, run: typed,
      show: function (r) {
        num.textContent = !words.length ? "" : r.n ? (r.at + 1).toLocaleString("en-US") + " of " + r.n.toLocaleString("en-US") : r.busy ? "\u2026" : "0 found";
        Array.prototype.forEach.call(nav, function (b) { b.disabled = !r.n; });
        var f = chips.contains(D.activeElement) ? D.activeElement.getAttribute("data-ofw") : null;
        chips.innerHTML = words.map(function (w, i) { return '<button type="button" class="ofc" data-ofw="' + i + '" aria-pressed="' + on[i] + '" title="' + (on[i] ? "Stop marking" : "Mark") + " " + esc(name(w)) + '"><i style="background:' + COLORS[i % 6] + '"></i>' + esc(name(w)) + " <b>" + (r.counts[i] || 0).toLocaleString("en-US") + "</b></button>"; }).join("");
        if (f != null && chips.children[f]) chips.children[f].focus();
        msg.textContent = r.note || (inp.value.trim() && !words.length ? "Type at least 2 letters." : "");
      }
    };
  }

  /* ---------- reading what a report shows ---------- */
  var SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TEXTAREA|SELECT|INPUT|CANVAS|IFRAME|OBJECT|VIDEO|AUDIO)$/;
  /** the text on screen under root, with where each piece came from. A hard mark stands between blocks, so a phrase is never
   *  made of the end of one cell and the start of the next. Closed "details" are read too; hidden parts are not. */
  function read(root) {
    var out = [], segs = [], at = 0, brk = true;
    function gap() { if (!brk) { out.push("\u0001"); at++; brk = true; } }
    (function walk(el) {
      for (var n = el.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 3) { if (n.data) { segs.push({ n: n, a: at }); out.push(n.data); at += n.data.length; if (/\S/.test(n.data)) brk = false; } continue; }
        if (n.nodeType !== 1) continue;
        if (n.tagName === "BR") { out.push("\n"); at++; continue; }
        if (SKIP.test(n.tagName) || n.hidden || (n.classList && (n.classList.contains("noprint") || n.classList.contains("ofind") || n.classList.contains("bbar"))) || n.hasAttribute("data-pdf-hide")) continue;
        var cs = getComputedStyle(n); if (cs.display === "none" || cs.visibility === "hidden") continue;
        var inl = /^(inline|contents)$/.test(cs.display) && !(n.namespaceURI && /svg/.test(n.namespaceURI)); if (!inl) gap(); walk(n); if (!inl) gap();
      }
    })(root);
    return { text: out.join(""), segs: segs };
  }
  function place(segs, p, end) {
    var lo = 0, hi = segs.length - 1; while (lo < hi) { var m = (lo + hi + 1) >> 1; if (segs[m].a < p || (!end && segs[m].a === p)) lo = m; else hi = m - 1; }
    var s = segs[lo]; return s && [s.n, Math.max(0, Math.min(p - s.a, s.n.length))];
  }
  function rangeOf(segs, h) { var a = place(segs, h.a, false), b = place(segs, h.b, true), r = D.createRange(); if (!a || !b) return null; try { r.setStart(a[0], a[1]); r.setEnd(b[0], b[1]); } catch (e) { return null; } return r; }

  /* ---------- Find in report ---------- */
  /* where a report has its bar of buttons, and what is searched there. A panel redraws itself, so the search is kept by kind and
     put back; one search at a time, in the report on top. */
  var HOSTS = [
    { k: "brief", bar: "#brief .bbar", root: function () { return D.getElementById("brief"); }, wide: true },
    { k: "ledger", bar: "#ldv .ldbar", root: function (b) { return b.parentNode; } },
    { k: "thread", bar: "#thv .thbar", root: function () { return D.getElementById("thv"); } },
    { k: "reader", bar: "#ft-reader .fthead", root: function (b) { return b.parentNode; } },
    { k: "daily", bar: "#td-daily .dlhead", root: function (b) { return b.parentNode; } },
    { k: "panel", bar: ".pkghead", root: function (b) { return b.parentNode; }, not: ".oshbox,.aiwbox,#oshdlg" }
  ];
  var A = null;
  function seen(el) { return !!(el && el.isConnected && el.getClientRects().length); }
  function clear() { if (HL) { for (var i = 0; i < 6; i++) W.CSS.highlights.delete("osapf-" + i); W.CSS.highlights.delete("osapf-now"); } }
  function paint() {
    clear(); if (!A || !HL) return; var by = [[], [], [], [], [], []];
    A.spots.forEach(function (h, i) { if (i !== A.at && h.r) by[h.w % 6].push(h.r); });
    by.forEach(function (l, i) { if (l.length) { var x = new W.Highlight(); l.forEach(function (r) { x.add(r); }); W.CSS.highlights.set("osapf-" + i, x); } });
    var c = A.spots[A.at]; if (c && c.r) { var now = new W.Highlight(c.r); now.priority = 1; W.CSS.highlights.set("osapf-now", now); }
  }
  function look(keepAt) {
    var words = A.bar.words(), on = A.bar.on(), old = A.at, R = words.length ? read(A.root) : { text: "", segs: [] }, hits = scan(R.text, words);
    A.spots = spots(hits.filter(function (h) { return on[h.w]; })); A.spots.forEach(function (h) { h.r = rangeOf(R.segs, h); });
    A.counts = counts(hits, words.length); A.at = keepAt ? Math.max(0, Math.min(old, A.spots.length - 1)) : first(); show(); paint();
  }
  /* start from what is on the screen, not from the top */
  function first() { for (var i = 0; i < A.spots.length; i++) { var r = A.spots[i].r && A.spots[i].r.getBoundingClientRect(); if (r && (r.height || r.width) && r.bottom > 60) return i; } return 0; }
  function show() { A.bar.show({ counts: A.counts, at: A.at, n: A.spots.length, note: A.bar.words().length && !A.spots.length && !A.counts.some(Boolean) ? "These words are not in this report as it is shown now. A section that is switched off or filtered out is not searched." : "" }); }
  function go(keepFocus) {
    var h = A.spots[A.at]; if (!h || !h.r) return; var el = h.r.startContainer.parentElement, d = el;
    while ((d = d && d.parentElement && d.parentElement.closest("details"))) d.open = true;
    if (el.closest("details")) el.closest("details").open = true;
    paint(); el.scrollIntoView({ block: "center", inline: "nearest" });
    var r = h.r.getBoundingClientRect(), top = A.bar.el.getBoundingClientRect().bottom + 16, low = W.innerHeight - 40;
    if (r.height && (r.top < top || r.bottom > low)) { var s = el.parentElement; while (s && s !== D.documentElement && !(s.scrollHeight > s.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement; (s || D.scrollingElement).scrollTop += r.top - (top + low) / 2; }
    if (!HL) { var sel = W.getSelection(); sel.removeAllRanges(); sel.addRange(h.r.cloneRange()); if (keepFocus) A.bar.input.focus({ preventScroll: true }); }
  }
  function open(kind, b) {
    var q = A && A.kind === kind ? A.bar.input.value : ""; if (A) shut();
    var root = kind.root(b); if (!root) return;
    A = { kind: kind, root: root, at: 0, spots: [], counts: [], back: D.activeElement };
    A.bar = bar({ label: "Find words in this report", q: q, close: function () { var k = A && A.back; close(); if (k && k.isConnected) k.focus(); },
      type: function () { look(); go(true); }, off: function () { look(true); }, move: function (d) { if (!A.spots.length) return; A.at = (A.at + d + A.spots.length) % A.spots.length; show(); go(true); } });
    put(b); A.bar.show({ counts: [], n: 0 }); A.bar.input.focus({ preventScroll: true });
    A.watch = new MutationObserver(function (l) { if (!A || l.every(function (m) { return A.bar.el.contains(m.target); })) return; clearTimeout(A.soon); A.soon = setTimeout(function () { if (A && A.bar.el.isConnected && A.bar.words().length) look(true); }, 250); });
    A.watch.observe(root, { childList: true, subtree: true, characterData: true });
  }
  function put(b) {
    var e = A.bar.el; e.classList.add("oflt"); b.parentNode.insertBefore(e, b.nextSibling);
    e.style.top = getComputedStyle(b).position === "sticky" ? b.offsetHeight + "px" : "env(safe-area-inset-top,0px)";
  }
  function shut() { if (!A) return; clearTimeout(A.soon); if (A.watch) A.watch.disconnect(); if (A.bar.el.parentNode) A.bar.el.remove(); A = null; clear(); }
  function close() { shut(); }
  function hosts(kind) { return Array.prototype.filter.call(D.querySelectorAll(kind.bar), function (b) { return !kind.not || !b.closest(kind.not); }); }
  /* a long report's own buttons scroll away, and some open part-way down: then a Find button stays in the corner */
  var eye = W.IntersectionObserver ? new IntersectionObserver(function (l) { l.forEach(function (e) { if (e.target.osapF) e.target.osapF.classList.toggle("on", !e.isIntersecting && e.target.isConnected); }); }) : null;
  function follow(x) {
    if (!eye) return; var f = D.createElement("button"), r = D.getElementById("brief"); f.type = "button"; f.className = "ofindf noprint"; f.setAttribute("data-pdf-hide", ""); f.innerHTML = LENS + "Find"; f.setAttribute("aria-label", "Find words in this report"); f.addEventListener("click", function () { x.click(); });
    Array.prototype.forEach.call(r.querySelectorAll(".ofindf"), function (o) { o.remove(); }); r.appendChild(f); x.osapF = f; eye.observe(x);
  }
  function scanPage() {
    HOSTS.forEach(function (kind) {
      hosts(kind).forEach(function (b, i) {
        if (b.querySelector("[data-findin]") || (kind.k === "brief" && (i || !b.querySelector("button")))) return;
        css(); var x = D.createElement("button"); x.type = "button"; x.setAttribute("data-findin", kind.k);
        if (kind.wide) { x.className = "refresh ofindb"; x.innerHTML = LENS + "Find in report"; } else { x.className = "ofico"; x.title = "Find words in this report"; x.setAttribute("aria-label", "Find words in this report"); x.innerHTML = LENS + (kind.k === "panel" ? "" : "Find"); }
        x.addEventListener("click", function (e) { e.stopPropagation(); if (A && A.root.contains(x)) { A.bar.input.focus(); A.bar.input.select(); } else open(kind, b); });
        var before = kind.wide ? b.querySelector(":scope > .obs") : b.querySelector(":scope > .osh,:scope > .x,:scope > .ldx,:scope > .thx,:scope > .ftx,:scope > button[aria-label^=Close]");
        b.insertBefore(x, before && before.parentNode === b ? before : null);
        if (kind.wide) follow(x);
      });
    });
    if (!A) return;
    if (A.bar.el.isConnected) { if (!seen(A.root)) shut(); return; }
    /* the panel redrew itself: the same search goes back in, without moving the reader */
    var b = hosts(A.kind).filter(seen)[0]; if (!b) { shut(); return; }
    var had = A.focus; A.root = A.kind.root(b); put(b); A.watch.disconnect(); A.watch.observe(A.root, { childList: true, subtree: true, characterData: true }); look(true); if (had) A.bar.input.focus({ preventScroll: true });
  }
  D.addEventListener("focusin", function (e) { if (A) A.focus = e.target === A.bar.input; });
  /* Escape closes the search first, then the report's own Escape works */
  W.addEventListener("keydown", function (e) { if (A && e.key === "Escape" && A.bar.el.contains(D.activeElement)) { e.preventDefault(); e.stopImmediatePropagation(); var k = A.back; close(); if (k && k.isConnected) k.focus(); } }, true);
  var queued = 0;
  new MutationObserver(function () { if (queued) return; queued = setTimeout(function () { queued = 0; scanPage(); }, 120); }).observe(D.body, { childList: true, subtree: true });
  scanPage();
  W.OSAP_FIND = { terms: terms, scan: scan, spots: spots, counts: counts, bar: bar, css: css, name: name, COLORS: COLORS, NOW: NOW, LENS: LENS, close: close, isOpen: function () { return !!A; } };
})();
