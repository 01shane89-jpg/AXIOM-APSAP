/* AXIOM OSAP · Document viewer (owner 2026-12-31: "can we have a built in document viewer so we can search key words and see
   specific highlights on these source documents or any document for that matter").
   Shows a whole document inside OSAP: a PDF as its real pages, a web page, text file or Word file as its text. The analyst types
   words; every place they stand is marked on the page, listed with its page number, and one press away.
   Two ways in:
     1. A source document from Follow it to the source (assets/osap-source-docs.js), fetched by OSAP's server
        (netlify/functions/osap-source-docs.mjs ?whole=1), only from sites that let anyone reuse what they publish. "Use this
        passage" hands the passage and its page back to the step that records it.
     2. Any file on the analyst's own device: PDF, Word, text or a saved web page. It is read here and never sent anywhere.
   What the page says plainly: a document shows what it says and settles nothing; pages that are pictures of text can't be
   searched, and how many there are; an address it will not show whole, and what to do then.
   Untrusted content: a PDF's own scripts never run (pdf.js is used without its scripting part and its links are not followed);
   a page or Word file is taken apart with the browser's inert parser and only its text is shown, as text. Nothing is kept: closing
   the viewer drops the document. It changes no record, claim, count or saved reading.
   Reader: pdf.js 6.5.438 (assets/vendor/pdfjs-6.5.438, Mozilla, Apache 2.0), loaded when a PDF is opened.
   API: window.OSAP_DOCVIEW { open({ url, link (the page a person opens, where it is another address), title, q, page, near, use(passage, page) }), file(File, { q, use }), pick(), close(), isOpen(), _t } */
(function () {
  "use strict";
  var LIB = "assets/vendor/pdfjs-6.5.438/", API = "api/source-docs", MAX_FILE = 80 * 1024 * 1024, MAX_TEXT = 4e6, LIST = 300, SPAN = 320;
  /* ---------- pure parts (tests/docview.test.mjs) ---------- */
  /* joined letters some PDFs store under the wrong character, put back as the server does (tools/source_docs_lib.mjs unjoin), one
     piece of the page at a time, keeping where each letter came from: map[i] is the place in the original of letter i */
  var LIGA = { "\u019f": "ti", "\u01a9": "tt", "\u014c": "ft" };
  function unjoin(s, before) {
    if (!/[\ufb00-\ufb06\u019f\u01a9\u014c]/.test(s)) return { t: s, map: null };
    var out = "", map = [];
    for (var i = 0; i < s.length; i++) {
      var c = s[i], p = i ? s[i - 1] : before || "", r = c;
      if (/[\ufb00-\ufb06]/.test(c)) r = c.normalize("NFKC");
      else if (LIGA[c] && (/\p{Ll}/u.test(p) || (c !== "\u014c" && /\p{Ll}/u.test(s[i + 1] || "")))) r = LIGA[c];
      for (var k = 0; k < r.length; k++) map.push(i);
      out += r;
    }
    map.push(s.length); return { t: out, map: map };
  }
  /** a PDF page's pieces -> its text, built exactly as the server's reader builds it, and where each piece starts */
  function pageText(items) {
    var t = "", segs = [], n = 0;
    items.forEach(function (it) {
      if (it.str == null) return; var u = unjoin(it.str, t.slice(-1)); segs.push({ a: t.length, b: t.length + u.t.length, i: n++, map: u.map }); t += u.t + (it.hasEOL ? "\n" : "");
    });
    return { text: t, segs: segs };
  }
  /** the pieces of a page a match covers: [{ i, from, to }], places in the piece's own text */
  function pieces(segs, h) {
    return segs.filter(function (s) { return s.b > h.a && s.a < h.b; }).map(function (s) {
      var x = Math.max(0, h.a - s.a), y = Math.min(s.b, h.b) - s.a, m = s.map; return { i: s.i, from: m ? m[x] : x, to: m ? Math.max(m[y - 1] + 1, m[y]) : y };
    });
  }
  /** the passage round a match, cut at a sentence or a line where one is near, as the server cuts it */
  function passage(text, h) {
    var s = Math.max(0, h.a - SPAN), e = Math.min(text.length, h.b + SPAN), m, cut = false;
    if (s > 0) { m = /(?:[.!?]["\u201d\u2019)]?\s+|\n)(?=\S)/.exec(text.slice(s, Math.min(h.a, s + SPAN / 2))); if (m) s += m.index + m[0].length; else { cut = true; while (s < h.a && /\S/.test(text[s])) s++; } }
    if (e < text.length) { var from = Math.max(h.b, e - SPAN / 2), tail = text.slice(from, e), k = Math.max(tail.lastIndexOf(". "), tail.lastIndexOf(".\n"), tail.lastIndexOf("\n\n")); if (k >= 0) e = from + k + 1; else while (e > h.b && /\S/.test(text[e - 1])) e--; }
    var t = text.slice(s, e).replace(/\s+/g, " ").trim(); return (cut ? "\u2026 " : "") + t + (e < text.length && !/[.!?]["\u201d\u2019)]?$/.test(t) ? " \u2026" : "");
  }
  /** where a passage the server returned stands in a text, or -1 */
  function findPassage(text, p) {
    var w = String(p || "").replace(/^\s*\u2026\s*|\s*\u2026\s*$/g, "").trim().split(/\s+/).slice(0, 12); if (!w[0]) return -1;
    var m = new RegExp(w.map(function (x) { return x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }).join("\\s+")).exec(text); return m ? m.index : -1;
  }
  /** "3, 5 to 9 and 12" */
  function pagesSaid(l) {
    var out = []; for (var i = 0; i < l.length; i++) { var j = i; while (l[j + 1] === l[j] + 1) j++; out.push(j > i + 1 ? l[i] + " to " + l[j] : j > i ? l[i] + ", " + l[j] : "" + l[i]); i = j; }
    if (out.length > 8) return out.slice(0, 8).join(", ") + " and more"; return out.length > 1 ? out.slice(0, -1).join(", ") + " and " + out[out.length - 1] : out[0] || "";
  }
  /** what a file is, by its first bytes and its name: "pdf" | "docx" | "html" | "text" | "" */
  function kindOf(name, u8) {
    var head = String.fromCharCode.apply(null, u8.subarray(0, 1024)), ext = (/\.([a-z0-9]{1,5})$/i.exec(name || "") || [])[1]; ext = (ext || "").toLowerCase();
    if (head.indexOf("%PDF-") >= 0) return "pdf"; if (/^PK\u0003\u0004/.test(head)) return ext === "docx" || ext === "docm" ? "docx" : "";
    if (/^(html?|xhtml)$/.test(ext) || /^\s*<(!doctype html|html)/i.test(head)) return "html";
    if (/^(txt|md|csv|tsv|log|json|xml|srt|vtt|rtf)$/.test(ext) && ext !== "rtf") return "text"; return !ext && !/\u0000/.test(head) ? "text" : "";
  }
  var T = { unjoin: unjoin, pageText: pageText, pieces: pieces, passage: passage, findPassage: findPassage, pagesSaid: pagesSaid, kindOf: kindOf };
  if (typeof module === "object" && module.exports) module.exports = T;
  if (typeof window === "undefined") return;

  var W = window, D = document, V = null, back = null;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } }
  function num(n) { return Number(n).toLocaleString("en-US"); }
  function F() { return W.OSAP_FIND; }
  function loadFind() { return F() ? Promise.resolve() : new Promise(function (ok, no) { var s = D.createElement("script"); s.src = "assets/osap-find.js"; s.onload = function () { s.remove(); ok(); }; s.onerror = function () { s.remove(); no(new Error("The document viewer did not load. Try again.")); }; D.head.appendChild(s); }); }

  var CSS = "#dcv{position:fixed;inset:0;z-index:100600;display:flex;flex-direction:column;box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);background:var(--surface,#fff);color:var(--ink,#111);font:13.5px/1.45 system-ui,-apple-system,'Segoe UI',sans-serif}#dcv.dcvtop{z-index:100013}#dcv *{box-sizing:border-box}" +
    "#dcv .dvtop{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:8px 12px}#dcv .dvact{flex:0 0 auto;display:flex;gap:6px}#dcv .dvname{flex:1 1 auto;min-width:0}#dcv h2{margin:0;font-size:15.5px;line-height:1.25;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow-wrap:anywhere}#dcv .dvsub{display:block;font-size:12px;color:var(--muted,#555);overflow-wrap:anywhere}" +
    "#dcv button.dvb,#dcv a.dvb{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;min-height:38px;min-width:38px;padding:4px 12px;font:inherit;font-size:13px;font-weight:600;text-decoration:none;color:var(--ink,#111);background:var(--surface,#fff);border:1px solid var(--line,#8a96a3);border-radius:6px;cursor:pointer}#dcv button.dvb[disabled]{opacity:.5;cursor:default}#dcv button.dvp{border-color:var(--accent,#1D5A86);background:var(--accent-soft,#D6E3EE)}#dcv button.dvb.dvx{font-size:22px;line-height:1;padding:0}" +
    "#dcv .dvfind{flex:0 0 auto;padding:0 12px 8px;border-bottom:1px solid var(--line,#ccc)}#dcv .dvrow{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:8px}#dcv .dvpg{display:inline-flex;align-items:center;gap:6px;font-variant-numeric:tabular-nums}#dcv .dvpg input{width:58px;height:38px;padding:4px;text-align:center;font:inherit;font-size:16px;color:var(--ink,#111);background:var(--surface,#fff);border:1px solid var(--line,#8a96a3);border-radius:6px}#dcv .dvsp{flex:1 1 auto}#dcv .dvpg{white-space:nowrap}" +
    "#dcv .dvmain{flex:1 1 auto;min-height:0;display:flex}#dcv .dvview{flex:1 1 auto;min-width:0;overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;background:#6b7681;padding:12px;outline:none}#dcv .dvside{flex:0 0 310px;overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;border-right:1px solid var(--line,#ccc);background:var(--surface,#fff)}#dcv .dvside[hidden]{display:none}" +
    "#dcv .dvside h3{position:sticky;top:0;z-index:1;margin:0;padding:10px 12px 6px;font-size:13px;background:var(--surface,#fff)}#dcv .dvside ol{list-style:none;margin:0;padding:0}#dcv .dvhit{display:block;width:100%;padding:8px 12px;text-align:left;font:inherit;font-size:12.5px;line-height:1.4;color:var(--ink,#111);background:none;border:0;border-top:1px solid var(--line-soft,var(--line,#ddd));cursor:pointer;overflow-wrap:anywhere}#dcv .dvhit b{display:block;font-size:11.5px;color:var(--muted,#555)}#dcv .dvhit[aria-current=true]{background:var(--accent-soft,#D6E3EE);box-shadow:inset 4px 0 0 #b91c1c}#dcv .dvside p{margin:6px 12px;font-size:12.5px;color:var(--muted,#555)}" +
    "#dcv .dvpage{position:relative;margin:0 auto 12px;background:#fff;box-shadow:0 1px 6px rgba(0,0,0,.45);overflow:hidden;content-visibility:visible}#dcv .dvpage>canvas{display:block;width:100%;height:100%}#dcv .dvpage>.dvwait{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#666;font-size:13px}" +
    "#dcv .dvmarks{position:absolute;inset:0;pointer-events:none;mix-blend-mode:multiply}#dcv .dvmarks i{position:absolute;border-radius:2px}#dcv .dvnow{position:absolute;inset:0;pointer-events:none}#dcv .dvnow i{position:absolute;outline:2.5px solid #b91c1c;outline-offset:1px;border-radius:2px}" +
    "#dcv .textLayer{position:absolute;inset:0;overflow:clip;line-height:1;text-align:initial;transform-origin:0 0;-webkit-text-size-adjust:none;text-size-adjust:none;forced-color-adjust:none;--min-font-size:1;--text-scale-factor:calc(var(--total-scale-factor)*var(--min-font-size));--min-font-size-inv:calc(1/var(--min-font-size))}#dcv .textLayer :is(span,br){color:transparent;position:absolute;white-space:pre;cursor:text;transform-origin:0% 0%}#dcv .textLayer>:not(.markedContent),#dcv .textLayer .markedContent span:not(.markedContent){--font-height:0;font-size:calc(var(--text-scale-factor)*var(--font-height));--scale-x:1;--rotate:0deg;transform:rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv))}#dcv .textLayer .markedContent{display:contents}#dcv .textLayer[data-main-rotation=\"90\"]{transform:rotate(90deg) translateY(-100%)}#dcv .textLayer[data-main-rotation=\"180\"]{transform:rotate(180deg) translate(-100%,-100%)}#dcv .textLayer[data-main-rotation=\"270\"]{transform:rotate(270deg) translateX(-100%)}#dcv .textLayer ::selection{background:rgba(0,90,200,.3)}" +
    "#dcv .dvtext{max-width:820px;margin:0 auto;padding:22px 26px;background:#fff;color:#111;font:16px/1.6 Georgia,'Times New Roman',serif;box-shadow:0 1px 6px rgba(0,0,0,.45)}#dcv .dvtext div{white-space:pre-wrap;overflow-wrap:anywhere}#dcv .dvtext mark,#dcv .dvside mark{color:#111;padding:0 1px;border-radius:2px}#dcv .dvtext mark.now{outline:2.5px solid #b91c1c;outline-offset:1px}" +
    "#dcv .dvnote{margin:0 auto 12px;max-width:820px;padding:8px 12px;background:#fff7ed;color:#111;border-left:4px solid #b45309;border-radius:4px;font-size:13px}#dcv .dvsay{max-width:640px;margin:40px auto;padding:20px 22px;background:var(--surface,#fff);color:var(--ink,#111);border-radius:8px;overflow-wrap:anywhere}#dcv .dvsay p{margin:0 0 10px}#dcv .dvsay p:last-child{margin:0}#dcv .dvsay .dvb{margin:4px 6px 0 0}#dcv progress{width:100%;height:10px}" +
    "#dcv .dvfoot{flex:0 0 auto;padding:5px 12px calc(5px + env(safe-area-inset-bottom,0px));border-top:1px solid var(--line,#ccc);font-size:11.5px;color:var(--muted,#555);overflow-wrap:anywhere}#dcv .dvfoot code{font-size:11px}#dcv .dvfoot summary{cursor:pointer;padding:3px 0}" +
    "@media (max-width:760px){#dcv .dvtop{padding:6px 8px}#dcv .dvfind{padding:0 8px 8px}#dcv .dvview{padding:8px}#dcv .dvside{position:absolute;z-index:4;left:0;right:0;bottom:0;top:0;border:0}#dcv .dvmain{position:relative}#dcv .dvtext{padding:14px 16px;font-size:16.5px}#dcv .dvtop a.dvb{padding:4px 9px}#dcv .dvwide{display:none}#dcv .dvrow{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none}#dcv .dvrow .dvb{padding:4px 10px;min-width:36px}#dcv .dvpg input{width:46px}#dcv .dvsay2:not(:empty){position:absolute;z-index:5;left:50%;transform:translateX(-50%);bottom:70px;padding:8px 14px;border-radius:8px;background:#111;color:#fff}#dcv .dvsub{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1;overflow:hidden}}@media (min-width:761px){#dcv button.dvb[data-dv=hits]{display:none}}" +
    "@media print{#dcv{display:none!important}}";
  function css() { if (!D.getElementById("dcv-css")) { var s = D.createElement("style"); s.id = "dcv-css"; s.textContent = CSS; D.head.appendChild(s); } }

  /* ---------- opening ---------- */
  function start(o) {
    close(); css(); back = D.activeElement;
    var el = D.createElement("div"); el.id = "dcv"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Document viewer"); el.setAttribute("data-noi18n", "");
    if (D.getElementById("srcv") || D.getElementById("srclib")) el.className = "dcvtop";
    el.innerHTML = '<div class="dvtop"><div class="dvname"><h2></h2><span class="dvsub"></span></div><span class="dvact"></span><button type="button" class="dvb dvx" data-dv="close" aria-label="Close the document">\u00d7</button></div><div class="dvfind"></div><div class="dvmain"><div class="dvside" hidden></div><div class="dvview" tabindex="0"></div></div><div class="dvfoot" hidden></div>';
    D.body.appendChild(el);
    var v = V = { o: o, el: el, view: el.querySelector(".dvview"), side: el.querySelector(".dvside"), pages: [], hits: [], spots: [], counts: [], at: 0, zoom: 1, type: "", abort: W.AbortController ? new AbortController() : null, read: 0, scans: [] };
    head(o.title || "Document", o.sub || ""); el.addEventListener("click", onClick); W.addEventListener("keydown", onKey, true); W.addEventListener("resize", onSize);
    el.querySelector(".dvx").focus(); return v;
  }
  function head(t, sub) { V.el.querySelector("h2").textContent = t; V.el.querySelector(".dvsub").textContent = sub; }
  function say(h) { V.view.innerHTML = '<div class="dvsay">' + h + "</div>"; }
  function wait(t, got, all) { var p = V.view.querySelector("progress"); if (p && V.waiting === t) { if (all) { p.max = all; p.value = got; } return; } V.waiting = t; say('<p role="status">' + esc(t) + "</p><progress></progress>"); if (all) wait(t, got, all); }
  function failed(v, msg) {
    if (V !== v) return; V.failed = true; v.el.querySelector(".dvfind").innerHTML = ""; var u = safeUrl(v.o.link || v.o.url);
    say("<p><b>" + esc(msg) + "</b></p>" + (v.o.file ? "" : "<p>This does not tell you what the document says.</p>") + (u ? '<a class="dvb" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">Open it on its site</a>' : "") + '<button type="button" class="dvb" data-dv="pick">Open a file from this device</button>' +
      (v.need && W.OSAP_TIER && W.OSAP_TIER.open ? '<button type="button" class="dvb dvp" data-dv="plan">' + (v.need === "signin" ? "Sign in" : "See plans") + "</button>" : ""));
  }
  function bytesOf(r, v) {
    var all = +(r.headers.get("x-doc-bytes") || r.headers.get("content-length") || 0); if (!r.body || !r.body.getReader) return r.arrayBuffer().then(function (b) { return new Uint8Array(b); });
    var rd = r.body.getReader(), l = [], n = 0;
    return (function pump() { return rd.read().then(function (x) { if (V !== v) { rd.cancel(); throw new Error("closed"); } if (x.done) { if (all && n !== all) throw new Error("The document did not finish loading. Try again."); var o = new Uint8Array(n), q = 0; l.forEach(function (c) { o.set(c, q); q += c.length; }); return o; } l.push(x.value); n += x.value.length; wait("Loading the document\u2026", n, all); return pump(); }); })();
  }
  /** a document by its address, through OSAP's server */
  function open(o) {
    var v = start({ url: o.url, link: o.link, title: o.title || hostOf(o.url), sub: o.title && o.title !== hostOf(o.url) ? hostOf(o.url) : "", q: o.q, page: o.page, near: o.near, use: o.use }); wait("Opening the document. A long one can take half a minute.");
    var t = W.OSAP_TIER, bad = function (m, need) { var e = new Error(m); e.need = need; return e; };
    return loadFind().then(function () { return t && t.token ? t.token() : null; }).then(function (a) {
      return fetch(API + "?" + new URLSearchParams({ open: o.url, whole: "1" }), { headers: a ? { authorization: "Bearer " + a } : {}, cache: "no-store", signal: v.abort ? v.abort.signal : undefined }).catch(function () { throw bad(navigator.onLine === false ? "Offline: this needs a connection." : "OSAP could not be reached. Try again."); });
    }).then(function (r) {
      if (V !== v) return; if (r.status === 200 && /application\/pdf/.test(r.headers.get("content-type") || "")) { v.sha = r.headers.get("x-doc-sha256") || ""; v.url = r.headers.get("x-doc-url") || o.url; v.when = r.headers.get("x-doc-read") || ""; return bytesOf(r, v).then(function (b) { return pdf(v, b); }); }
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (V !== v) return; if (r.status !== 200 || !j.rules) throw bad(r.status === 404 || r.status === 405 || r.status === 200 ? "Source documents are opened on the OSAP site." : j.error || "OSAP could not do that just now. Try again.", r.status === 402 ? j.need : r.status === 401 ? "signin" : "");
        if (!j.ok) throw bad(j.why); v.sha = j.sha256; v.url = j.url; v.when = j.read_at; if (j.title && !o.title) head(j.title, hostOf(j.url));
        text(v, j.text, "The words of the page as OSAP read them, without its layout, pictures or menus." + (j.cut ? " It is very long: only the first " + num(j.text.length) + " of " + num(j.cut) + " characters are here." : ""));
      });
    }).catch(function (e) { v.need = e.need; failed(v, e.message || "The document could not be opened."); });
  }
  /* ---------- a file on this device: read here, never sent ---------- */
  function decode(u8) {
    var bom = u8[0] === 0xff && u8[1] === 0xfe ? "utf-16le" : u8[0] === 0xfe && u8[1] === 0xff ? "utf-16be" : ""; if (bom) return new TextDecoder(bom).decode(u8);
    try { return new TextDecoder("utf-8", { fatal: true }).decode(u8); } catch (e) { return new TextDecoder("windows-1252").decode(u8); }
  }
  /* the browser's own parser, on a page that is never shown: its scripts do not run and nothing in it loads */
  function htmlText(s) {
    var d = new DOMParser().parseFromString(s, "text/html"), out = []; Array.prototype.forEach.call(d.querySelectorAll("script,style,noscript,template,iframe,object,svg,head"), function (x) { x.remove(); });
    var B = /^(P|DIV|LI|TR|H[1-6]|UL|OL|TABLE|SECTION|ARTICLE|HEADER|FOOTER|BLOCKQUOTE|PRE|DT|DD|FIGURE|FIGCAPTION|MAIN|NAV|ASIDE|FORM|HR)$/;
    (function walk(n, pre) { for (var c = n.firstChild; c; c = c.nextSibling) { if (c.nodeType === 3) out.push(pre ? c.data : c.data.replace(/\s+/g, " ")); else if (c.nodeType === 1) { if (c.tagName === "BR") { out.push("\n"); continue; } var b = B.test(c.tagName); if (b) out.push("\n"); walk(c, pre || c.tagName === "PRE"); if (/^T[DH]$/.test(c.tagName)) out.push("\t"); if (b) out.push("\n"); } } })(d.body || d, false);
    return { title: "", text: out.join("").replace(/[ \t]*\n[ \t]*/g, "\n").replace(/\n{3,}/g, "\n\n").trim() };
  }
  function docx(u8) {
    var Z = W.OSAP_WS; if (!Z || !Z.unzip || !Z.readEntry) return Promise.reject(new Error("Word files can't be opened here."));
    var ents = Z.unzip(u8), pick = function (n) { return ents.filter(function (e) { return e.name === n; })[0]; }, main = pick("word/document.xml"); if (!main) return Promise.reject(new Error("This is not a Word document OSAP can read."));
    var one = function (e) { return e ? Z.readEntry(u8, e, 60e6).then(function (b) {
      var x = new DOMParser().parseFromString(new TextDecoder().decode(b), "application/xml"), out = []; if (x.getElementsByTagName("parsererror").length) throw new Error("This Word document is damaged.");
      (function walk(n) { for (var c = n.firstElementChild; c; c = c.nextElementSibling) { var k = c.localName; if (k === "t") out.push(c.textContent); else if (k === "tab") out.push("\t"); else if (k === "br" || k === "cr") out.push("\n"); else if (k === "del" || k === "instrText" || k === "Fallback" || k === "pPr" || k === "rPr") continue; else { walk(c); if (k === "p") out.push("\n"); else if (k === "tc") out.push("\t"); else if (k === "tbl") out.push("\n"); } } })(x.documentElement);
      return out.join("").replace(/\n\t/g, "\t").replace(/\n{3,}/g, "\n\n").trim();
    }) : Promise.resolve(""); };
    return one(main).then(function (a) { return Promise.all([one(pick("word/footnotes.xml")), one(pick("word/endnotes.xml"))]).then(function (n) { n = n.filter(Boolean).join("\n"); return a + (n ? "\n\nNotes\n" + n : ""); }); });
  }
  function file(f, o) {
    o = o || {}; var v = start({ file: true, title: f.name, sub: "From this device. OSAP does not send it anywhere.", q: o.q, use: o.use }); wait("Opening the file\u2026");
    return loadFind().then(function () { if (f.size > MAX_FILE) throw new Error("This file is " + Math.round(f.size / 1048576) + " MB. OSAP opens files up to " + MAX_FILE / 1048576 + " MB."); return f.arrayBuffer(); }).then(function (b) {
      if (V !== v) return; var u8 = new Uint8Array(b), k = kindOf(f.name, u8); if (!u8.length) throw new Error("This file is empty.");
      if (!k) throw new Error("OSAP opens PDF, Word (.docx), text and saved web page files. This is another kind of file.");
      return digest(u8).then(function (h) { v.sha = h; if (V !== v) return; if (k === "pdf") return pdf(v, u8);
        if (k === "docx") return docx(u8).then(function (t) { text(v, t, "The words of the Word file, with its notes. Its layout, pictures, headers, comments and deleted text are left out."); });
        text(v, k === "html" ? htmlText(decode(u8)).text : decode(u8), k === "html" ? "The words of the saved page, without its layout or pictures." : ""); });
    }).catch(function (e) { failed(v, e.message || "The file could not be opened."); });
  }
  function digest(u8) { return W.crypto && W.crypto.subtle ? W.crypto.subtle.digest("SHA-256", u8).then(function (h) { return Array.prototype.map.call(new Uint8Array(h), function (b) { return (b + 256).toString(16).slice(1); }).join(""); }) : Promise.resolve(""); }
  function pick(o) {
    var i = D.createElement("input"); i.type = "file"; i.id = "dcv-file"; i.accept = ".pdf,.docx,.txt,.md,.csv,.tsv,.html,.htm,.json,.xml,.srt,.vtt,application/pdf,text/*"; i.style.display = "none";
    i.addEventListener("change", function () { var f = i.files && i.files[0]; i.remove(); if (f) file(f, o); }); i.addEventListener("cancel", function () { i.remove(); }); var old = D.getElementById("dcv-file"); if (old) old.remove(); D.body.appendChild(i); i.click();
  }

  /* ---------- the tools round a document that opened ---------- */
  function tools(v) {
    var many = v.type === "pdf", f = v.el.querySelector(".dvfind"); f.innerHTML = "";
    v.bar = F().bar({ label: "Find words in this document", q: v.o.q || "", type: function () { v.moved = false; search(v, true); }, off: function () { search(v, false); }, move: function (d) { if (!v.spots.length) return; v.at = (v.at + d + v.spots.length) % v.spots.length; v.moved = true; goSpot(v); } });
    f.appendChild(v.bar.el); var r = D.createElement("div"); r.className = "dvrow";
    r.innerHTML = '<button type="button" class="dvb" data-dv="hits" aria-expanded="false">List</button>' + (v.o.use ? '<button type="button" class="dvb dvp" data-dv="use" disabled>Use<span class="dvwide">&nbsp;this</span>&nbsp;passage</button>' : "") + '<button type="button" class="dvb" data-dv="copy" disabled>Copy<span class="dvwide">&nbsp;passage</span></button><span class="dvsay2" role="status"></span><span class="dvsp"></span>' +
      (many ? '<span class="dvpg"><label for="dcv-pg" class="dvwide">Page</label><input type="text" id="dcv-pg" aria-label="Page" inputmode="numeric" value="1"><span>of ' + num(v.pages.length) + "</span></span>" : "");
    f.appendChild(r); v.side.hidden = W.innerWidth <= 760; var u = safeUrl(v.o.link || v.url || v.o.url);
    v.el.querySelector(".dvact").innerHTML = '<button type="button" class="dvb" data-dv="out" aria-label="Smaller">\u2212</button><button type="button" class="dvb" data-dv="in" aria-label="Larger">+</button>' + (u ? '<a class="dvb" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer" aria-label="Open the original on its site"><span class="dvwide">Original&nbsp;</span>\u2197</a>' : "");
    foot(v);
  }
  function foot(v) {
    var e = v.el.querySelector(".dvfoot"); e.hidden = false;
    e.innerHTML = "<details><summary>A document shows what it says. It does not settle a claim<span class=\"dvwide\"> by itself</span>.</summary>" + (v.sha ? "Fingerprint of the file (SHA-256): <code>" + esc(v.sha) + "</code>. " : "") + (v.when ? "Read " + esc(v.when.slice(0, 16).replace("T", " ")) + "Z. " : "") +
      (v.type === "pdf" ? "Page numbers count the PDF's own pages; a number printed on the page can differ. A word split over two lines with a hyphen is not found: search for its first half. " : "") + (v.o.file ? "The file stays on this device and is dropped when you close it." : "OSAP shows it on your request and keeps no copy.") + "</details>";
  }
  function search(v, fresh) {
    var words = v.bar.words(), on = v.bar.on(), keep = v.spots[v.at];
    v.hits = []; v.counts = words.map(function () { return 0; });
    v.pages.forEach(function (p, i) { if (p.text == null || !words.length) return; F().scan(p.text, words).forEach(function (h) { v.counts[h.w]++; h.p = i; v.hits.push(h); }); });
    var by = {}; v.hits.forEach(function (h) { if (on[h.w]) (by[h.p] = by[h.p] || []).push(h); }); v.spots = []; v.byPage = {};
    Object.keys(by).forEach(function (p) { by[p] = v.byPage[p] = F().spots(by[p]); }); Object.keys(by).map(Number).sort(function (a, b) { return a - b; }).forEach(function (p) { v.spots = v.spots.concat(by[p]); });
    v.at = 0; if (!fresh && keep) for (var i = 0; i < v.spots.length; i++) if (v.spots[i].p > keep.p || (v.spots[i].p === keep.p && v.spots[i].a >= keep.a)) { v.at = i; break; }
    if (fresh) { var pg = v.o.page ? v.o.page - 1 : current(v), from = v.o.near && v.pages[pg] && v.pages[pg].text != null ? Math.max(0, findPassage(v.pages[pg].text, v.o.near)) : 0; for (i = 0; i < v.spots.length; i++) if (v.spots[i].p > pg || (v.spots[i].p === pg && v.spots[i].a >= from)) { v.at = i; break; } }
    show(v); listDraw(v); marksAll(v); if (fresh && v.spots.length) goSpot(v);
  }
  function show(v) {
    if (V !== v || !v.bar) return; var words = v.bar.words(), n = v.pages.length, busy = v.type === "pdf" && v.read < n, note = "";
    if (words.length && busy) note = "Reading page " + num(v.read) + " of " + num(n) + ". More matches may appear.";
    else if (words.length && !v.counts.some(Boolean)) note = v.scans.length === n ? "This PDF is a scan: its pages are pictures, so OSAP can't search their words. You can still read it here." : "None of these words is in the text OSAP could read" + (v.scans.length ? ", and " + v.scans.length + " of its " + n + " pages can't be searched" : "") + ". Try the words the document itself would use.";
    else if (/\s/.test(words[0]) && !v.counts[0] && v.counts.slice(1).every(Boolean) && words.length > 1 && v.bar.input.value.indexOf('"') < 0) note = "These words are here, but never side by side.";
    v.bar.show({ counts: v.counts, at: v.at, n: v.spots.length, busy: busy, note: note });
    Array.prototype.forEach.call(v.el.querySelectorAll('[data-dv=use],[data-dv=copy]'), function (b) { b.disabled = !v.spots.length; });
  }
  function listDraw(v) {
    var words = v.bar.words(), n = v.spots.length, h = "<h3>" + (n ? num(n) + (n === 1 ? " match" : " matches") : "Matches") + "</h3>"; v.el.querySelector('[data-dv="hits"]').textContent = n ? "List (" + num(n) + ")" : "List";
    if (!words.length) h += "<p>Type words above. Every place they stand is listed here with its page.</p>";
    else h += "<ol>" + v.spots.slice(0, LIST).map(function (s, i) {
      var t = v.pages[s.p].text, a = Math.max(0, s.a - 60), b = Math.min(t.length, s.b + 90); while (a > 0 && a < s.a && /\S/.test(t[a - 1])) a++; while (b < t.length && b > s.b && /\S/.test(t[b])) b--;
      return '<li><button type="button" class="dvhit" data-dvhit="' + i + '"' + (i === v.at ? ' aria-current="true"' : "") + ">" + (v.type === "pdf" ? "<b>Page " + (s.p + 1) + "</b>" : "") + esc((a ? "\u2026 " : "") + t.slice(a, s.a)) + '<mark style="background:' + F().COLORS[s.w % 6] + '">' + esc(t.slice(s.a, s.b)) + "</mark>" + esc(t.slice(s.b, b) + (b < t.length ? " \u2026" : "")) + "</button></li>";
    }).join("") + "</ol>" + (n > LIST ? "<p>The first " + LIST + " of " + num(n) + ". Next and Previous reach all of them.</p>" : "");
    v.side.innerHTML = h;
  }
  function goSpot(v) {
    var s = v.spots[v.at]; if (!s) return; show(v);
    Array.prototype.forEach.call(v.side.querySelectorAll("[aria-current]"), function (x) { x.removeAttribute("aria-current"); });
    var b = v.side.querySelector('[data-dvhit="' + v.at + '"]'); if (b) { b.setAttribute("aria-current", "true"); if (!v.side.hidden) { var r = b.getBoundingClientRect(), q = v.side.getBoundingClientRect(); if (r.top < q.top + 40 || r.bottom > q.bottom) v.side.scrollTop += r.top - q.top - q.height / 3; } }
    if (v.type === "pdf") { var p = v.pages[s.p]; now(v); if (p.ready) centre(v, p.el.querySelector(".dvnow i") || p.el); else { v.jump = true; toPage(v, s.p); } }
    else { textNow(v); centre(v, v.view.querySelector("mark.now")); }
  }
  function centre(v, el) { if (!el) return; var r = el.getBoundingClientRect(), q = v.view.getBoundingClientRect(); if (r.top < q.top + 30 || r.bottom > q.bottom - 30) v.view.scrollTop += r.top - q.top - q.height * 0.35; if (r.left < q.left || r.right > q.right) v.view.scrollLeft += r.left - q.left - q.width * 0.3; }
  function use(v, copy) {
    var s = v.spots[v.at]; if (!s) return; var t = passage(v.pages[s.p].text, s), pg = v.type === "pdf" ? s.p + 1 : 0, say2 = v.el.querySelector(".dvsay2");
    if (!copy) { var f = v.o.use, src = { file: !!v.o.file }; close(); f(t, pg, src); return; }
    var line = "\u201c" + t + "\u201d " + (v.o.title || "") + (pg ? ", PDF page " + pg : "") + (safeUrl(v.o.link || v.url || v.o.url) ? ". " + (v.o.link || v.url || v.o.url) : ""), done = function (k) { say2.textContent = k ? "Copied with its page" + (v.o.file ? "." : " and link.") : "Copying is blocked here."; setTimeout(function () { say2.textContent = ""; }, 3500); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(line).then(function () { done(true); }, function () { done(false); }); else done(false);
  }

  /* ---------- text documents ---------- */
  function text(v, t, note) {
    if (V !== v) return; t = String(t || "").replace(/\r\n?/g, "\n"); if (!/[\p{L}\p{N}]/u.test(t)) throw new Error("There is no text in this document.");
    if (t.length > MAX_TEXT) { note += " It is very long: only the first " + num(MAX_TEXT) + " of " + num(t.length) + " characters are here."; t = t.slice(0, MAX_TEXT); }
    v.type = "text"; v.pages = [{ text: t }]; v.read = 1; v.blocks = [];
    /* long text goes in as blocks, cut at line ends, and the browser lays out those on screen */
    for (var a = 0; a < t.length;) { var b = a + 12000; if (b >= t.length) b = t.length; else { var k = t.indexOf("\n", b); b = k < 0 || k > b + 20000 ? b : k + 1; } v.blocks.push([a, b]); a = b; }
    v.view.innerHTML = (note.trim() ? '<p class="dvnote">' + esc(note.trim()) + "</p>" : "") + '<article class="dvtext"></article>'; v.art = v.view.querySelector(".dvtext");
    v.blocks.forEach(function (x) { var d = D.createElement("div"); d.textContent = t.slice(x[0], x[1]); v.art.appendChild(d); });
    tools(v); zoomText(v); v.bar.run(); if (!v.o.q) v.bar.input.focus({ preventScroll: true });
  }
  function textMarks(v) {
    var t = v.pages[0].text, l = v.spots, k = 0; v.marked = v.marked || {};
    v.blocks.forEach(function (x, bi) {
      while (k < l.length && l[k].b <= x[0]) k++; var h = "", at = x[0], j = k, any = false;
      for (; j < l.length && l[j].a < x[1]; j++) { var a = Math.max(l[j].a, x[0]), b = Math.min(l[j].b, x[1]); h += esc(t.slice(at, a)) + '<mark data-m="' + j + '" style="background:' + F().COLORS[l[j].w % 6] + '">' + esc(t.slice(a, b)) + "</mark>"; at = b; any = true; }
      if (any) v.art.children[bi].innerHTML = h + esc(t.slice(at, x[1])); else if (v.marked[bi]) v.art.children[bi].textContent = t.slice(x[0], x[1]); v.marked[bi] = any;
    });
    textNow(v);
  }
  function textNow(v) { Array.prototype.forEach.call(v.art.querySelectorAll("mark.now"), function (m) { m.classList.remove("now"); }); Array.prototype.forEach.call(v.art.querySelectorAll('mark[data-m="' + v.at + '"]'), function (m) { m.classList.add("now"); }); }
  function zoomText(v) { v.art.style.fontSize = Math.round(16 * v.zoom * 10) / 10 + "px"; v.art.style.maxWidth = Math.round(820 * Math.max(1, v.zoom)) + "px"; }

  /* ---------- PDFs ---------- */
  var libP = null;
  function pdfjs() {
    if (!libP) { var at = function (p) { return new URL(LIB + p, D.baseURI).href; }; libP = import(at("pdf.min.mjs")).then(function (m) { m.GlobalWorkerOptions.workerSrc = at("pdf.worker.min.mjs"); return m; }); libP.catch(function () { libP = null; }); }
    return libP;
  }
  function pdf(v, u8) {
    wait("Reading the PDF\u2026"); var P = navigator.onLine === false ? "This browser could not load the PDF reader: it needs a connection the first time." : "This browser could not load the PDF reader. Update it, or open the document on its site.";
    var dig = v.sha && v.o.file ? Promise.resolve(v.sha) : digest(u8);
    return dig.then(function (h) { if (h && v.sha && h !== v.sha) throw new Error("The document arrived damaged. Try again."); v.sha = h || v.sha; return pdfjs().catch(function () { throw new Error(P); }); }).then(function (lib) {
      if (V !== v) return; var at = new URL(LIB, D.baseURI).href;
      v.task = lib.getDocument({ data: u8, cMapUrl: at + "cmaps/", cMapPacked: true, standardFontDataUrl: at + "standard_fonts/", wasmUrl: at + "wasm/", iccUrl: at + "iccs/", enableXfa: false, verbosity: 0 }); v.lib = lib;
      return v.task.promise.catch(function (e) { throw new Error(e && e.name === "PasswordException" ? "This PDF is locked with a password, so OSAP can't open it." : "This PDF could not be read. It may be damaged."); }).then(function (doc) {
        if (V !== v) return; v.doc = doc; v.type = "pdf";
        return doc.getPage(1).then(function (p1) {
          if (V !== v) return; var b = p1.getViewport({ scale: 1 }); v.view.innerHTML = "";
          for (var i = 0; i < doc.numPages; i++) { var el = D.createElement("div"); el.className = "dvpage"; el.setAttribute("data-p", i + 1); el.setAttribute("aria-label", "Page " + (i + 1)); v.pages.push({ el: el, w: b.width, h: b.height, text: null, segs: [] }); v.view.appendChild(el); }
          tools(v); size(v); watch(v); v.bar.run(); if (!v.o.q) v.bar.input.focus({ preventScroll: true });
          if (v.o.page > 1) toPage(v, v.o.page - 1);
          return readAll(v);
        });
      });
    });
  }
  function fit(v) { return Math.max(200, v.view.clientWidth - (W.innerWidth <= 760 ? 16 : 24)); }
  function scaleOf(v, p) { var w = fit(v); return Math.min(w / p.w, W.innerWidth <= 760 ? 9 : 1.6) * v.zoom; }
  function size(v) { v.pages.forEach(function (p) { var s = scaleOf(v, p); p.s = s; p.el.style.width = Math.floor(p.w * s) + "px"; p.el.style.height = Math.floor(p.h * s) + "px"; }); }
  /* every page's text, in order; matches appear as pages are read, and nothing waits for the last one */
  function readAll(v) {
    var i = 0, n = v.pages.length, last = 0;
    return (function next() {
      if (V !== v) return; if (i >= n) { fin(); return; }
      var k = i++, p = v.pages[k];
      return v.doc.getPage(k + 1).then(function (pg) {
        var b = pg.getViewport({ scale: 1 }); if (Math.abs(b.width - p.w) > 0.5 || Math.abs(b.height - p.h) > 0.5) { p.w = b.width; p.h = b.height; resized(v, p); }
        return pg.getTextContent();
      }).then(function (c) { p.content = c; var r = pageText(c.items); p.text = r.text; p.segs = r.segs; if (!/\p{L}{3}/u.test(r.text)) v.scans.push(k + 1); }, function () { p.text = ""; p.bad = true; v.scans.push(k + 1); }).then(function () {
        v.read = k + 1; if (V !== v) return; if (Date.now() - last > 500 || k === 0) { last = Date.now(); more(v); if (k % 10 === 9) return new Promise(function (ok) { setTimeout(ok, 0); }).then(next); } return next();
      });
    })();
    function fin() { more(v); if (v.scans.length) { var e = D.createElement("p"); e.className = "dvnote"; e.setAttribute("role", "status"); e.textContent = v.scans.length === n ? "This PDF is a scan: its pages are pictures, so OSAP can't search their words. You can still read it here." : (v.scans.length === 1 ? "Page " : "Pages ") + pagesSaid(v.scans) + " of " + n + " hold no text OSAP can search: pictures, scans or blank. Words on them are not counted, so look at them yourself."; var h = v.view.scrollTop; v.view.insertBefore(e, v.view.firstChild); if (h > 20) v.view.scrollTop = h + e.offsetHeight + 12; } }
  }
  /* a page of another size than the first: what is on screen must not jump */
  function resized(v, p) { var top = v.view.scrollTop, above = p.el.offsetTop + p.el.offsetHeight < top + v.view.offsetTop, h = p.el.offsetHeight; p.s = scaleOf(v, p); p.el.style.width = Math.floor(p.w * p.s) + "px"; p.el.style.height = Math.floor(p.h * p.s) + "px"; if (above) v.view.scrollTop = top + p.el.offsetHeight - h; }
  function more(v) {
    if (!v.bar.words().length) { show(v); return; } var had = v.spots.length;
    if (v.moved || (had && !v.o.page)) search(v, false); else { var want = v.o.page ? v.o.page - 1 : -1; search(v, false); if (want < 0 ? v.spots.length : v.read > want) { if (v.o.page || !had) search(v, true); v.o.page = 0; v.o.near = ""; v.moved = true; } }
  }
  function watch(v) {
    v.near = new IntersectionObserver(function (l) { l.forEach(function (e) { var p = v.pages[+e.target.getAttribute("data-p") - 1]; p.near = e.isIntersecting; if (p.near) draw(v, p); else drop(p); }); }, { root: v.view, rootMargin: "120% 0px" });
    v.pages.forEach(function (p) { v.near.observe(p.el); }); v.view.addEventListener("scroll", function () { if (v.tick) return; v.tick = setTimeout(function () { v.tick = 0; var i = D.getElementById("dcv-pg"); if (V === v && i && D.activeElement !== i) i.value = current(v) + 1; }, 100); });
  }
  function current(v) { if (v.type !== "pdf") return 0; var q = v.view.getBoundingClientRect(), y = q.top + q.height * 0.35, lo = 0, hi = v.pages.length - 1; while (lo < hi) { var m = (lo + hi) >> 1; if (v.pages[m].el.getBoundingClientRect().bottom < y) lo = m + 1; else hi = m; } return lo; }
  function toPage(v, i) { i = Math.max(0, Math.min(v.pages.length - 1, i)); var e = v.pages[i].el; v.view.scrollTop += e.getBoundingClientRect().top - v.view.getBoundingClientRect().top - 8; }
  function drop(p) { if (p.job) { p.job.cancel(); p.job = null; } p.ready = false; p.gen = (p.gen || 0) + 1; p.divs = null; var c = p.el.querySelector("canvas"); if (c) c.width = c.height = 0; p.el.textContent = ""; }
  function draw(v, p) {
    if (p.ready || p.job || p.busy) return; var gen = p.gen = (p.gen || 0) + 1, i = +p.el.getAttribute("data-p"); p.busy = true; p.el.innerHTML = '<div class="dvwait">Page ' + i + "\u2026</div>";
    var ok = function () { return V === v && p.gen === gen; };
    v.doc.getPage(i).then(function (pg) {
      if (!ok()) return; var vp = pg.getViewport({ scale: p.s }), dpr = Math.min(W.devicePixelRatio || 1, 3), most = 12e6; dpr = Math.min(dpr, Math.sqrt(most / (vp.width * vp.height)));
      var c = D.createElement("canvas"); c.width = Math.max(1, Math.floor(vp.width * dpr)); c.height = Math.max(1, Math.floor(vp.height * dpr)); c.setAttribute("aria-hidden", "true");
      p.job = pg.render({ canvas: c, viewport: vp, transform: [c.width / vp.width, 0, 0, c.height / vp.height, 0, 0], background: "#fff" });
      return p.job.promise.then(function () {
        p.job = null; if (!ok()) return; var tl = D.createElement("div"); tl.className = "textLayer"; tl.style.setProperty("--total-scale-factor", String(p.s));
        return (p.content ? Promise.resolve(p.content) : pg.getTextContent()).then(function (tc) {
          if (!ok()) return; p.el.textContent = ""; p.el.appendChild(c); var m = D.createElement("div"), nw = D.createElement("div"); m.className = "dvmarks"; nw.className = "dvnow"; p.el.appendChild(m); p.el.appendChild(tl); p.el.appendChild(nw);
          var L = new v.lib.TextLayer({ textContentSource: tc, container: tl, viewport: vp }); return L.render().then(function () { if (!ok()) return; tl.style.right = tl.style.bottom = "auto"; tl.style.width = vp.rawDims.pageWidth * p.s + "px"; tl.style.height = vp.rawDims.pageHeight * p.s + "px"; p.divs = L.textDivs; p.ready = true; marks(v, p); if (v.jump && v.spots[v.at] && v.pages[v.spots[v.at].p] === p) { v.jump = false; centre(v, p.el.querySelector(".dvnow i")); } });
        });
      });
    }).catch(function (e) { p.job = null; if (ok() && !(e && e.name === "RenderingCancelledException")) { p.el.innerHTML = '<div class="dvwait">Page ' + i + " could not be drawn.</div>"; } }).then(function () { p.busy = false; if (V === v && p.near && !p.ready && p.gen !== gen) draw(v, p); });
  }
  /* where a match is on the drawn page, from the page's own letters */
  function boxes(p, s) {
    var o = p.el.getBoundingClientRect(), out = [];
    pieces(p.segs, s).forEach(function (x) { var n = p.divs[x.i] && p.divs[x.i].firstChild; if (!n || n.nodeType !== 3) return; var r = D.createRange(); r.setStart(n, Math.min(x.from, n.length)); r.setEnd(n, Math.min(x.to, n.length)); Array.prototype.forEach.call(r.getClientRects(), function (q) { if (q.width > 0.5) out.push([q.left - o.left, q.top - o.top, q.width, q.height]); }); });
    return out;
  }
  function boxHtml(b, c) { return '<i style="left:' + b[0].toFixed(1) + "px;top:" + b[1].toFixed(1) + "px;width:" + b[2].toFixed(1) + "px;height:" + b[3].toFixed(1) + "px" + (c ? ";background:" + c : "") + '"></i>'; }
  function marks(v, p) {
    if (!p.ready) return; var i = +p.el.getAttribute("data-p") - 1, l = (v.byPage && v.byPage[i]) || [];
    p.el.querySelector(".dvmarks").innerHTML = l.map(function (s) { return boxes(p, s).map(function (b) { return boxHtml(b, F().COLORS[s.w % 6]); }).join(""); }).join(""); nowOn(v, p, i);
  }
  function nowOn(v, p, i) { if (!p.ready) return; var s = v.spots[v.at]; p.el.querySelector(".dvnow").innerHTML = s && s.p === i ? boxes(p, s).map(function (b) { return boxHtml(b); }).join("") : ""; }
  function now(v) { v.pages.forEach(function (p, i) { nowOn(v, p, i); }); }
  function marksAll(v) { if (v.type === "pdf") v.pages.forEach(function (p) { marks(v, p); }); else textMarks(v); }

  /* ---------- controls ---------- */
  function zoom(v, d) {
    var z = Math.max(0.5, Math.min(4, Math.round(v.zoom * (d > 0 ? 1.25 : 0.8) * 100) / 100)); if (Math.abs(z - 1) < 0.06) z = 1; if (z === v.zoom) return; v.zoom = z;
    if (v.type === "text") { zoomText(v); centre(v, v.view.querySelector("mark.now")); return; }
    /* the match on screen stays on screen */
    var s = v.spots[v.at], e = s && v.pages[s.p].el.querySelector(".dvnow i"), r = e && e.getBoundingClientRect(), q = v.view.getBoundingClientRect(); relay(v); if (r && r.bottom > q.top && r.top < q.bottom) v.jump = true;
  }
  function relay(v) { var i = current(v), e = v.pages[i].el.getBoundingClientRect(), f = (v.view.getBoundingClientRect().top - e.top) / e.height; v.pages.forEach(drop); size(v); toPage(v, i); v.view.scrollTop += f * v.pages[i].el.offsetHeight + 8; v.pages.forEach(function (p) { if (p.near) draw(v, p); }); }
  var sizing = 0; function onSize() { clearTimeout(sizing); sizing = setTimeout(function () { var v = V; if (!v || v.failed) return; if (v.type === "pdf" && v.pages.length && Math.abs(scaleOf(v, v.pages[0]) - v.pages[0].s) > 0.005) relay(v); }, 200); }
  function list(v, on) { v.side.hidden = !on; var b = v.el.querySelector('[data-dv="hits"]'); if (b) b.setAttribute("aria-expanded", String(on)); }
  function onClick(e) {
    var v = V, b = e.target.closest && e.target.closest("button"); if (!v || !b) return; var k = b.getAttribute("data-dv");
    if (b.hasAttribute("data-dvhit")) { v.at = +b.getAttribute("data-dvhit"); v.moved = true; if (W.innerWidth <= 760) list(v, false); goSpot(v); }
    else if (k === "close") close(); else if (k === "in") zoom(v, 1); else if (k === "out") zoom(v, -1); else if (k === "use") use(v); else if (k === "copy") use(v, true);
    else if (k === "hits") list(v, v.side.hidden); else if (k === "pick") pick({ q: v.o.q, use: v.o.use }); else if (k === "plan") { var n = v.need; close(); W.OSAP_TIER.open(n === "signin" ? "in" : "plans"); }
  }
  function onKey(e) {
    var v = V; if (!v) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); if (W.innerWidth <= 760 && !v.side.hidden) list(v, false); else close(); }
    else if ((e.ctrlKey || e.metaKey) && !e.altKey && /^f$/i.test(e.key) && v.bar) { e.preventDefault(); e.stopImmediatePropagation(); v.bar.input.focus(); v.bar.input.select(); }
    else if (e.key === "Enter" && e.target && e.target.id === "dcv-pg") { e.preventDefault(); e.stopImmediatePropagation(); var n = parseInt(e.target.value, 10); if (n) { toPage(v, n - 1); e.target.value = Math.max(1, Math.min(v.pages.length, n)); } }
    else if (e.key === "Tab") { var l = Array.prototype.filter.call(v.el.querySelectorAll("button,a[href],input,summary,[tabindex='0']"), function (x) { return !x.disabled && x.getClientRects().length; }), a = l[0], z = l[l.length - 1]; if (e.shiftKey && D.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && D.activeElement === z) { e.preventDefault(); a.focus(); } }
  }
  function close() {
    var v = V; if (!v) return; V = null; if (v.abort) v.abort.abort(); if (v.near) v.near.disconnect(); v.pages.forEach(function (p) { if (p.job) p.job.cancel(); }); if (v.task) v.task.destroy().catch(function () {}); v.el.remove();
    W.removeEventListener("keydown", onKey, true); W.removeEventListener("resize", onSize); if (back && back.focus && D.contains(back)) try { back.focus({ preventScroll: true }); } catch (e) {}
  }
  W.OSAP_DOCVIEW = { open: open, file: file, pick: pick, close: close, isOpen: function () { return !!V; }, _t: T };
})();
