/* AXIOM OSAP: one way to export any report as a PDF (owner 2026-10-25: "Any report from OSAP needs to be able to be exported as
   a PDF. And perfectly formatted." and "Preserve the source hyperlinks in the reports").
   Every report's "Export PDF" button calls OSAP_PDF.print({ title, root, ... }). It uses the browser's own print engine, so the
   PDF keeps real text and live links, needs no key, account or server, and works offline:
   - every page gets a running header and footer in the page margins: the report title, when it was exported (Zulu and local
     time), "Includes AI-generated parts" when the report holds any part tagged AI generated, and "Page X of Y";
   - bare web addresses in the report become links first, so every source stays clickable in the PDF;
   - shared page rules keep table rows, figures and maps whole, repeat table headings on each page and keep headings with
     the text that follows; nothing sets the paper size, so A4 and US Letter both come from the print dialog's choice
     (tests/pdf_export_smoke.mjs renders every report on both and fails on anything wider than the page);
   - folded sections (<details>) print open;
   - the document title becomes the report's file name, which "Save as PDF" offers;
   - print() runs inside the tap itself (Safari on iPhone and iPad ignores one started later), and when no print dialog opens
     at all (an app opened from the iPhone Home Screen, a browser inside another app) a message says so and how to get the
     PDF, so the button never seems dead (tests/pdf_print_open_smoke.mjs);
   - it waits for the browser's afterprint before tidying up (a phone's print sheet returns at once; the print-only rules
     change nothing on screen, so they stay until the next export or until the page reloads).
   Browsers that do not print page-margin boxes (Firefox, Safari at the time of writing) get the same header once, at the top of
   the report, and their own page numbers. Nothing here changes a record or what a report says. */
(function () {
  "use strict";
  var W = window, D = document;
  var cur = null;   /* the export in progress: { done } */

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  /* text for a CSS content string */
  function cssStr(s) { return '"' + String(s == null ? "" : s).replace(/[\r\n\t]+/g, " ").replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"'; }
  function clip(s, n) { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; }
  function stamp(ms) {
    var T = W.OSAP_TIME;
    return T && T.dualT ? T.dualT(ms, { date: true }) : new Date(ms).toISOString().slice(0, 16).replace("T", " ") + "Z";
  }
  /* Chromium 131 and later (Chrome, Edge, Opera, Samsung Internet, the desktop app) print @page margin boxes */
  function marginBoxes(win) {
    var ua = (win.navigator && win.navigator.userAgent) || "";
    if (/Firefox\//.test(ua)) return false;
    var m = /(?:Chrome|Chromium|CriOS)\/(\d+)/.exec(ua);
    return !!m && +m[1] >= 131 && !/CriOS/.test(ua);
  }
  /* file name: letters, digits, spaces and a few marks; the export time in Zulu at the end */
  function fileName(title, ms) {
    var d = new Date(ms), p = function (n) { return ("0" + n).slice(-2); };
    var z = d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate()) + " " + p(d.getUTCHours()) + p(d.getUTCMinutes()) + "Z";
    return clip("OSAP " + String(title || "report").replace(/[\\/:*?"<>|#%{}~&]+/g, " "), 110) + " " + z;
  }

  /* shared print rules: only while an export is on (html.pdfx), only on paper */
  var CSS = "@media print{" +
    "html.pdfx{-webkit-print-color-adjust:exact;print-color-adjust:exact}" +
    "html.pdfx body{background:#fff!important}" +
    "html.pdfx .pdfx-root thead{display:table-header-group}html.pdfx .pdfx-root tfoot{display:table-footer-group}" +
    "html.pdfx .pdfx-root tr,html.pdfx .pdfx-root figure,html.pdfx .pdfx-root img,html.pdfx .pdfx-root canvas,html.pdfx .pdfx-root .pdfx-keep{break-inside:avoid;page-break-inside:avoid}" +
    "html.pdfx .pdfx-root svg{break-inside:avoid}" +
    "html.pdfx .pdfx-root :is(h1,h2,h3,h4,h5){break-after:avoid;page-break-after:avoid}" +
    /* a caption or heading stays with the map, figure or table under it; a table's first row may split, so its heading row and
       caption never sit alone at the foot of a page */
    "html.pdfx .pdfx-root :is(h1,h2,h3,h4,h5,h6,p,figcaption):has(+ :is(figure,table,svg,img,canvas,.tlrfig,.arpfig,.arpmap,.pdfx-keep)){break-after:avoid;page-break-after:avoid}" +
    "html.pdfx .pdfx-root :is(.tlrfig,.arpfig){break-inside:avoid}" +
    "html.pdfx .pdfx-root tbody>tr:first-child{break-inside:auto}" +
    "html.pdfx .pdfx-root :is(p,li,dd){orphans:2;widows:2}" +
    "html.pdfx .pdfx-root :is(img,canvas,video){max-width:100%!important}" +
    "html.pdfx .pdfx-root table{max-width:100%}" +
    "html.pdfx .pdfx-root :is(a,code){overflow-wrap:anywhere}" +
    "html.pdfx .pdfx-root .pdfx-hide,html.pdfx .pdfx-root [data-pdf-hide]{display:none!important}" +
    "html.pdfx .pdfx-root a.pdfx-a{color:inherit;text-decoration:none}" +
    ".pdfx-head{display:none}" +
    "html.pdfx-sheet body>*:not(#pdfx-sheet){display:none!important}" +
    "html.pdfx-sheet,html.pdfx-sheet body{height:auto!important;overflow:visible!important;position:static!important}" +
    "#pdfx-sheet{display:block!important;color:#111;background:#fff;font:10.5pt/1.4 system-ui,-apple-system,'Segoe UI',sans-serif}" +
    "#pdfx-sheet h1{font-size:17pt;margin:0 0 4px}#pdfx-sheet h2{font-size:13pt;margin:10px 0 4px}#pdfx-sheet h4{font-size:11pt;margin:8px 0 3px}" +
    "#pdfx-sheet a{color:#12324a}#pdfx-sheet .obs{color:#444}" +
    "html.pdfx.pdfx-nomb .pdfx-root .pdfx-head{display:block;font:8.5px/1.35 system-ui,sans-serif;color:#55616b;border-bottom:1px solid #c9d0d6;padding:0 0 3px;margin:0 0 6px}" +
    "}#pdfx-sheet{display:none}";
  function sheet(doc) {
    if (doc.getElementById("osap-pdf-css")) return;
    var s = doc.createElement("style"); s.id = "osap-pdf-css"; s.textContent = CSS; (doc.head || doc.documentElement).appendChild(s);
  }

  /* bare http(s) addresses in the report's text become links, so they stay clickable in the PDF */
  var URL_RE = /https?:\/\/[^\s<>"'`]+/g;
  function linkify(root) {
    if (!root || !root.ownerDocument) return 0;
    var doc = root.ownerDocument, n = 0, list = [];
    var tw = doc.createTreeWalker(root, 4 /* text */, { acceptNode: function (t) {
      if (!t.nodeValue || t.nodeValue.indexOf("http") < 0) return 2;
      for (var e = t.parentNode; e && e !== root.parentNode; e = e.parentNode) if (/^(A|SCRIPT|STYLE|TEXTAREA|OPTION|SELECT|BUTTON|TITLE)$/.test(e.nodeName)) return 2;
      return 1;
    } });
    while (tw.nextNode()) list.push(tw.currentNode);
    list.forEach(function (t) {
      var s = t.nodeValue, frag = doc.createDocumentFragment(), last = 0, m;
      URL_RE.lastIndex = 0;
      while ((m = URL_RE.exec(s))) {
        var u = m[0].replace(/[).,;:!?\]]+$/, ""); if (u.length < 12) continue;
        if (m.index > last) frag.appendChild(doc.createTextNode(s.slice(last, m.index)));
        var a = doc.createElement("a"); a.href = u; a.className = "pdfx-a"; a.rel = "noopener noreferrer"; a.target = "_blank"; a.textContent = u;
        frag.appendChild(a); last = m.index + u.length; n++;
      }
      if (!last) return;
      if (last < s.length) frag.appendChild(doc.createTextNode(s.slice(last)));
      t.parentNode.replaceChild(frag, t);
    });
    return n;
  }
  /* a part tagged AI generated (the .aitag chip also marks "Automatic" text, which is not AI) */
  function hasAi(root) {
    if (!root) return false;
    if (root.querySelector("[data-ai-generated]")) return true;
    return Array.prototype.some.call(root.querySelectorAll(".aitag"), function (t) { return /\bAI\b/.test(t.textContent); });
  }

  /* the @page rule: margins and the running header and footer */
  function pageCss(o, when, ai) {
    var f = "font:7.5px/1.2 system-ui,-apple-system,'Segoe UI',sans-serif;color:#55616b;";
    var m = o.margin || "14mm 12mm";
    var top = "Exported " + when + (ai ? " · Includes AI-generated parts, marked" : "");
    var foot = o.footer || "AXIOM OSAP · open-source situational awareness; sources are linked in the report";
    return "@media print{@page{" + (o.landscape ? "size:landscape;" : "") + "margin:" + m + ";" +
      "@top-left{content:" + cssStr(clip(o.title, 90)) + ";" + f + "font-weight:600;color:#12324a;vertical-align:bottom;padding-bottom:2mm}" +
      "@top-right{content:" + cssStr(top) + ";" + f + "text-align:right;vertical-align:bottom;padding-bottom:2mm}" +
      "@bottom-left{content:" + cssStr(clip(foot, 140)) + ";" + f + "vertical-align:top;padding-top:2mm}" +
      "@bottom-right{content:'Page ' counter(page) ' of ' counter(pages);" + f + "text-align:right;vertical-align:top;padding-top:2mm}}}";
  }

  function rootOf(o, doc) {
    var r = o.root;
    if (typeof r === "string") r = doc.querySelector(r);
    if (!r && doc.documentElement.classList.contains("briefing")) r = doc.getElementById("brief");
    return r || doc.body;
  }

  /* ---------- when the device opens no print dialog ----------
     Some places give a web page no print dialog at all, and print() then does nothing: an app opened from the iPhone or iPad
     Home Screen, and the browsers inside other apps (Instagram, Gmail, LinkedIn). The page then says so and how to get the
     PDF, instead of leaving a button that seems dead. */
  var NOT_OPENED_MS = 1500;
  function ios(win) { var n = win.navigator || {}, ua = n.userAgent || ""; return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (n.maxTouchPoints || 0) > 1); }
  function homeScreen(win) {
    var n = win.navigator || {};
    try { return n.standalone === true || !!(win.matchMedia && (win.matchMedia("(display-mode: standalone)").matches || win.matchMedia("(display-mode: fullscreen)").matches)); } catch (e) { return false; }
  }
  function advice(win) {
    if (ios(win) && homeScreen(win)) return "The iPhone and iPad do not open a print sheet for apps on the Home Screen. Open OSAP in Safari " +
      "(osap.axiom-intelligence-systems.com), open the same report and press Export PDF there. In the print sheet, tap the share button and pick Save to Files, or pinch out on the preview to get the PDF.";
    if (ios(win)) return "In Safari: tap the share button at the bottom of the screen, pick Print, then tap the share button in the print sheet and pick Save to Files. " +
      "If you opened OSAP from a link inside another app, open it in Safari first.";
    if (homeScreen(win)) return "This installed app did not open a print dialog. Open OSAP in your browser and press Export PDF there, or use the browser menu: Print, then Save as PDF.";
    return "Your browser did not open a print dialog. Try once more, or use the browser menu (Ctrl+P on Windows, Cmd+P on a Mac) and pick Save as PDF. " +
      "If you opened OSAP from a link inside another app, open it in your browser first.";
  }
  function notOpened(win, o) {
    var doc = win.document, box = doc.getElementById("pdfx-noprint");
    if (!box) {
      box = doc.createElement("div"); box.id = "pdfx-noprint"; box.setAttribute("role", "alertdialog"); box.setAttribute("aria-live", "assertive");
      box.className = "noprint";
      box.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:max(16px,env(safe-area-inset-bottom));z-index:2147483000;width:min(520px,calc(100vw - 32px));" +
        "box-sizing:border-box;background:#fff;color:#111;border:1px solid #c9d0d6;border-left:4px solid #b45309;border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.25);" +
        "padding:12px 14px;font:14px/1.45 system-ui,-apple-system,'Segoe UI',sans-serif";
      (doc.body || doc.documentElement).appendChild(box);
      box.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest("[data-pdfx]"); if (!b) return;
        var k = b.getAttribute("data-pdfx");
        if (k === "open") return;   /* the link opens the PDF itself */
        if (k === "share") {
          /* the share sheet opens from this tap (Safari needs it inside one) */
          var f = box.__file; if (!f) return;
          W.__pdfShared = (W.__pdfShared || 0) + 1;
          win.navigator.share({ files: [f], title: (box.__info && box.__info.title) || "OSAP report" }).catch(function () {});
          return;
        }
        if (k === "make") { if (box.__o) makeCard(win, box.__o); return; }
        if (box.__stop) box.__stop();
        box.hidden = true;
        if (k === "again" && box.__o) print(box.__o);
      });
    }
    box.__o = o;
    box.innerHTML = "<b>No print dialog opened.</b><p style=\"margin:6px 0 10px\">" + esc(advice(win)) + " Or let OSAP make the PDF right here.</p>" +
      '<button type="button" class="refresh primary" data-pdfx="make" style="min-height:40px;margin-right:6px">Make the PDF here</button>' +
      '<button type="button" class="refresh" data-pdfx="again" style="min-height:40px;margin-right:6px">Try again</button>' +
      '<button type="button" class="refresh" data-pdfx="close" style="min-height:40px">Close</button>';
    box.hidden = false;
    W.__pdfNoSheet = (W.__pdfNoSheet || 0) + 1;
  }


  /* ---------- the PDF made on the device itself ----------
     An app opened from the iPhone or iPad Home Screen gets no print sheet at all (print() does nothing), so Export PDF there
     sent people to Safari (owner 2026-12-06: "clicking export does nothing"). The report is now drawn page by page on the
     device (html2canvas, loaded only when needed) into a real PDF file: A4, the same running header and footer, page breaks
     that keep table rows, figures, maps and headings whole, and every source link still a link you can tap in the PDF. The
     file then goes to the share sheet (Save to Files, Mail, AirDrop, Print), or opens on its own. It is a picture of each page,
     so its text cannot be selected; the print engine stays the first choice wherever a print dialog opens. */
  var H2C = "assets/vendor/html2canvas-1.4.1.min.js";
  var A4 = { w: 595.28, h: 841.89, l: 28, r: 28, t: 44, b: 38 }, CW = 760;
  var KEEP = "header,tr,li,p,figure,img,canvas,svg,h1,h2,h3,h4,h5,h6,pre,blockquote,dt,dd,summary,.pdfx-keep,.tlrfig,.arpfig,.arpmap,.mru,.radv";
  function loadH2c() {
    if (W.html2canvas) return Promise.resolve(W.html2canvas);
    return new Promise(function (res, rej) {
      var sc = D.createElement("script"); sc.src = new URL(H2C, D.baseURI).href;
      sc.onload = function () { W.html2canvas ? res(W.html2canvas) : rej(new Error("The PDF maker did not load.")); };
      sc.onerror = function () { rej(new Error("The PDF maker could not be loaded. Check the connection and try again.")); };
      (D.head || D.documentElement).appendChild(sc);
    });
  }
  /* text for the PDF's own header and footer (Helvetica, WinAnsi): Latin-1 as is, a few marks swapped, the rest "?" */
  function pdfTxt(sv) {
    sv = String(sv == null ? "" : sv).replace(/[–—−]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, "...").replace(/[→]/g, "->").replace(/\s+/g, " ");
    var o = "";
    for (var i = 0; i < sv.length; i++) { var c = sv.charCodeAt(i); o += c >= 32 && c < 127 || c >= 160 && c <= 255 ? sv[i] : "?"; }
    return o.replace(/[\\()]/g, function (c) { return "\\" + c; });
  }
  function pdfUri(u) { try { u = new URL(u, D.baseURI).href; } catch (e) { return ""; } return /^https?:/.test(u) ? encodeURI(decodeURI(u)).replace(/[\\()]/g, function (c) { return "\\" + c; }) : ""; }
  /* a small PDF writer: one JPEG per page, the header and footer as text, links as URI annotations */
  function pdfFile(pages, o) {
    var parts = [], len = 0, offs = [], n = 0;
    function bytes(x) { if (typeof x === "string") { var b = new Uint8Array(x.length); for (var i = 0; i < x.length; i++) b[i] = x.charCodeAt(i) & 255; x = b; } parts.push(x); len += x.length; }
    function obj(id, body, stream) {
      offs[id] = len; bytes(id + " 0 obj\n" + body);
      if (stream) { bytes("\nstream\n"); bytes(stream); bytes("\nendstream"); }
      bytes("\nendobj\n");
    }
    var ids = [], next = 5;
    pages.forEach(function (pg) { var a = { page: next++, cont: next++, img: next++, links: [] }; pg.links.forEach(function () { a.links.push(next++); }); ids.push(a); });
    n = next - 1;
    bytes("%PDF-1.4\n%âãÏÓ\n");
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, "<< /Type /Pages /Count " + pages.length + " /Kids [" + ids.map(function (a) { return a.page + " 0 R"; }).join(" ") + "] >>");
    obj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    obj(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    pages.forEach(function (pg, i) {
      var a = ids[i], f = function (v) { return (Math.round(v * 100) / 100).toString(); };
      var pn = "Page " + (i + 1) + " of " + pages.length;
      var cs = "q " + f(pg.dw) + " 0 0 " + f(pg.dh) + " " + f(A4.l) + " " + f(A4.h - A4.t - pg.dh) + " cm /Im0 Do Q\n" +
        "0.33 0.38 0.42 rg BT /F2 7.5 Tf " + f(A4.l) + " " + f(A4.h - 22) + " Td (" + pdfTxt(clip(o.title, 110)) + ") Tj ET\n" +
        "BT /F1 7 Tf " + f(A4.l) + " " + f(A4.h - 32) + " Td (" + pdfTxt(o.top) + ") Tj ET\n" +
        "BT /F1 7 Tf " + f(A4.l) + " 20 Td (" + pdfTxt(clip(o.foot, 120)) + ") Tj ET\n" +
        "BT /F1 7 Tf " + f(A4.w - A4.r - pn.length * 3.6) + " 20 Td (" + pn + ") Tj ET\n";
      obj(a.page, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + f(A4.w) + " " + f(A4.h) + "] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Im0 " + a.img + " 0 R >> >> /Contents " + a.cont + " 0 R" +
        (a.links.length ? " /Annots [" + a.links.map(function (id) { return id + " 0 R"; }).join(" ") + "]" : "") + " >>");
      obj(a.cont, "<< /Length " + cs.length + " >>", cs);
      obj(a.img, "<< /Type /XObject /Subtype /Image /Width " + pg.pw + " /Height " + pg.ph + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + pg.jpg.length + " >>", pg.jpg);
      pg.links.forEach(function (k, j) {
        obj(a.links[j], "<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [" + [k[0], k[1], k[2], k[3]].map(f).join(" ") + "] /A << /S /URI /URI (" + k[4] + ") >> >>");
      });
    });
    var x = len, t = "xref\n0 " + (n + 1) + "\n0000000000 65535 f \n";
    for (var i = 1; i <= n; i++) t += ("000000000" + offs[i]).slice(-10) + " 00000 n \n";
    bytes(t + "trailer\n<< /Size " + (n + 1) + " /Root 1 0 R >>\nstartxref\n" + x + "\n%%EOF\n");
    return new Blob(parts, { type: "application/pdf" });
  }
  /* where pages break, in CSS pixels of the copy: the lowest line above the page's foot that cuts through no table row,
     figure, map, paragraph or heading, and does not leave a heading alone at the foot */
  function breaks(box, PH, top0) {
    var H = Math.ceil(box.getBoundingClientRect().bottom - top0), iv = [], heads = [];
    Array.prototype.forEach.call(box.querySelectorAll(KEEP), function (e) {
      var r = e.getBoundingClientRect(); if (!r.height) return;
      var a = r.top - top0, b = r.bottom - top0;
      if (b - a < PH * 0.9) iv.push([a, b]);
      if (/^(H[1-6]|HEADER)$/.test(e.nodeName)) heads.push(b);
    });
    var cuts = [], st = 0;
    while (st < H - 1) {
      var lim = st + PH; if (lim >= H) { cuts.push([st, H]); break; }
      var cand = [lim]; iv.forEach(function (q) { if (q[0] > st + PH * 0.35 && q[0] <= lim) cand.push(q[0]); if (q[1] > st + PH * 0.35 && q[1] <= lim) cand.push(q[1]); });
      cand.sort(function (a, b) { return b - a; });
      var y = lim;
      for (var i = 0; i < cand.length; i++) {
        var c = cand[i];
        if (iv.some(function (q) { return q[0] < c - 1 && q[1] > c + 1; })) continue;
        if (heads.some(function (h) { return Math.abs(h - c) < 14; })) continue;
        y = c; break;
      }
      y = Math.max(Math.floor(y), st + 40);
      cuts.push([st, y]); st = y;
    }
    return cuts;
  }
  function toJpeg(cv) {
    return new Promise(function (res, rej) {
      if (cv.toBlob) cv.toBlob(function (b) { b ? b.arrayBuffer().then(function (ab) { res(new Uint8Array(ab)); }, rej) : rej(new Error("The page picture could not be made.")); }, "image/jpeg", 0.86);
      else { var u = cv.toDataURL("image/jpeg", 0.86), bin = atob(u.split(",")[1]), a = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); res(a); }
    });
  }
  /* make(o, ui): the report as a PDF Blob; ui.step(done, total) reports progress, ui.stop() true cancels */
  function make(o, ui) {
    ui = ui || {};
    var win = o.win || W, doc = win.document, root = rootOf(o, doc), now = Date.now();
    var title = o.title || (root.querySelector("h1,h2") || {}).textContent || doc.title || "Report";
    linkify(root);
    var ai = o.ai != null ? !!o.ai : hasAi(root), when = stamp(now);
    var s = (A4.w - A4.l - A4.r) / CW, PH = Math.floor((A4.h - A4.t - A4.b) / s), SC = 2;
    /* a copy of the report laid out at paper width beside the original (so the report's own styles still apply), out of sight
       under the progress card; buttons and on-screen-only parts left out, folded sections open */
    var wrap = doc.createElement("div"), inner = root.cloneNode(true);
    wrap.setAttribute("aria-hidden", "true"); wrap.className = "pdfx-make";
    wrap.style.cssText = "position:fixed;left:0;top:0;width:" + CW + "px;overflow:hidden;background:#fff;color:#111;z-index:-1;pointer-events:none;contain:layout paint;-webkit-text-size-adjust:100%;text-size-adjust:100%";
    inner.style.cssText += ";position:relative;top:0;width:" + CW + "px;max-width:none;margin:0;box-sizing:border-box;padding:0;background:#fff";
    inner.classList.add("pdfx-root");
    Array.prototype.forEach.call(inner.querySelectorAll(".noprint,[data-pdf-hide],.pdfx-hide,.pdfx-head,#pdfx-noprint,button,.bbar"), function (x) { x.parentNode && x.parentNode.removeChild(x); });
    Array.prototype.forEach.call(inner.querySelectorAll("details"), function (d) { d.open = true; });
    /* canvases do not copy their pictures */
    var cs0 = root.querySelectorAll("canvas"), cs1 = inner.querySelectorAll("canvas");
    wrap.appendChild(inner); (root.parentNode || doc.body).insertBefore(wrap, root.nextSibling);
    Array.prototype.forEach.call(cs1, function (c, i) { var a = cs0[i]; if (!a) return; try { c.width = a.width; c.height = a.height; c.getContext("2d").drawImage(a, 0, 0); } catch (e) {} });
    function clean() { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }
    var cuts = [], info = { title: title, file: (o.file || fileName(title, now)) + ".pdf", ai: ai, when: when };
    return loadH2c().then(function (h2c) {
      /* the page breaks and link boxes are measured in html2canvas's own copy of the page (onclone), so they match the
         pictures exactly (a phone's text autosizing can lay out the on-screen copy a little differently) */
      var pages = [], links = null, i = 0;
      /* measured from the top of the frame (the report's first margin stays inside it) */
      function measure(cw, cin) {
        var t0 = cw.getBoundingClientRect();
        /* a copy with no size (a page style hid it) must never become a blank PDF that looks finished (owner 2026-12-30) */
        if (cin.getBoundingClientRect().height < 20) return;
        cuts = breaks(cin, PH, t0.top);
        links = Array.prototype.map.call(cin.querySelectorAll("a[href]"), function (a) {
          var u = pdfUri(a.getAttribute("href")); if (!u) return null;
          return { u: u, r: Array.prototype.map.call(a.getClientRects(), function (q) { return [q.left - t0.left, q.top - t0.top, q.width, q.height]; }) };
        }).filter(Boolean);
      }
      function one() {
        if (ui.stop && ui.stop()) throw new Error("cancelled");
        if (links && i >= cuts.length) return pages;
        if (ui.step && links) ui.step(i, cuts.length);
        var c = null;
        return h2c(wrap, { scale: SC, backgroundColor: "#ffffff", useCORS: true, logging: false, windowWidth: Math.max(CW, win.innerWidth || CW), scrollX: 0, scrollY: 0,
          ignoreElements: function (e) { return e.id === "pdfx-noprint" || (e.nodeName === "CANVAS" && !wrap.contains(e)) || (e.classList && e.classList.contains("maplibregl-map")); },
          onclone: function (cdoc) {
            var cw = cdoc.querySelector(".pdfx-make"), cin = cw && cw.firstElementChild; if (!cin) return;
            if (!links) measure(cw, cin);
            if (!links) return;
            c = cuts[i] || [0, 1];
            cw.style.height = (c[1] - c[0]) + "px"; cin.style.top = -c[0] + "px";
          } })
          .then(function (cv) {
            if (!c) throw new Error("The page could not be laid out.");
            return toJpeg(cv).then(function (jpg) {
              var lk = [], h = c[1] - c[0];
              links.forEach(function (L) { L.r.forEach(function (q) {
                if (q[1] + q[3] <= c[0] || q[1] >= c[1] || q[2] < 1) return;
                var y0 = Math.max(q[1], c[0]) - c[0], y1 = Math.min(q[1] + q[3], c[1]) - c[0];
                lk.push([A4.l + q[0] * s, A4.h - A4.t - y1 * s, A4.l + (q[0] + q[2]) * s, A4.h - A4.t - y0 * s, L.u]);
              }); });
              pages.push({ jpg: jpg, pw: cv.width, ph: cv.height, dw: CW * s, dh: h * s, links: lk });
              cv.width = cv.height = 0; i++;
              return one();
            });
          });
      }
      return one();
    }).then(function (pages) {
      clean();
      info.pages = pages.length; info.cuts = cuts;
      info.links = pages.reduce(function (n, p) { return n + p.links.length; }, 0);
      info.blob = pdfFile(pages, { title: title, top: "Exported " + when + (ai ? " - Includes AI-generated parts, marked" : ""), foot: o.footer || "AXIOM OSAP - open-source situational awareness; sources are linked in the report" });
      return info;
    }, function (e) { clean(); throw e; });
  }

  /* the card that makes the PDF on the device and hands it over (share sheet, or open it) */
  function makeCard(win, o) {
    var doc = win.document, box = doc.getElementById("pdfx-noprint");
    if (!box) { notOpened(win, o); box = doc.getElementById("pdfx-noprint"); }
    box.__o = o; box.hidden = false;
    var stop = false, url = "";
    box.__stop = function () { stop = true; };
    function set(h) { box.innerHTML = h; }
    set("<b>Making the PDF on this device…</b><p class=\"pdfx-st\" style=\"margin:6px 0 10px\">Laying out the pages.</p>" +
      '<button type="button" class="refresh" data-pdfx="close" style="min-height:40px">Cancel</button>');
    W.__pdfMade = null;
    return make(o, { stop: function () { return stop || box.hidden; }, step: function (i, n) { var st = box.querySelector(".pdfx-st"); if (st) st.textContent = "Page " + (i + 1) + " of " + n + "."; } }).then(function (info) {
      var file = null; try { file = new File([info.blob], info.file, { type: "application/pdf" }); } catch (e) {}
      var nav = win.navigator, share = !!(file && nav.share && nav.canShare && (function () { try { return nav.canShare({ files: [file] }); } catch (e) { return false; } })());
      url = URL.createObjectURL(info.blob);
      set("<b>Your PDF is ready.</b><p style=\"margin:6px 0 10px\">" + esc(info.pages + (info.pages === 1 ? " page" : " pages") + ", A4, source links kept. ") +
        (share ? "Share it to save it to Files, mail it or print it." : "Open it, then save or share it from there.") + "</p>" +
        (share ? '<button type="button" class="refresh primary" data-pdfx="share" style="min-height:40px;margin-right:6px">Share or save PDF</button>' : "") +
        '<a class="refresh' + (share ? "" : " primary") + '" data-pdfx="open" href="' + url + '" download="' + esc(info.file) + '" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;min-height:40px;margin-right:6px;padding:0 12px;text-decoration:none">Open PDF</a>' +
        '<button type="button" class="refresh" data-pdfx="close" style="min-height:40px">Close</button>');
      box.__file = file; box.__info = info;
      W.__pdfMade = { pages: info.pages, cuts: info.cuts, links: info.links, size: info.blob.size, file: info.file, share: share, blob: info.blob };
      return info;
    }, function (e) {
      if (/cancelled/.test(e && e.message) || box.hidden) { box.hidden = true; return null; }
      set("<b>The PDF could not be made.</b><p style=\"margin:6px 0 10px\">" + esc((e && e.message) || "Something went wrong.") + "</p>" +
        '<button type="button" class="refresh primary" data-pdfx="make" style="min-height:40px;margin-right:6px">Try again</button>' +
        '<button type="button" class="refresh" data-pdfx="close" style="min-height:40px">Close</button>');
      W.__pdfMade = { error: String(e && e.message || e) };
      return null;
    });
  }

  /* o: { title, root (element or selector), file, ai (true/false; found from .aitag when left out), footer, landscape, margin,
         bare (no header or footer: a slide deck that sets its own page), win (another window, e.g. a package page) }
     returns a promise that settles once the print dialog is done with (afterprint) */
  function run(o) {
    if (cur) cur.done();
    var win = o.win || W, doc = win.document, html = doc.documentElement, now = Date.now();
    /* an iPhone or iPad Home Screen app has no print sheet: make the PDF on the device straight away */
    if (typeof W.__pdfHold !== "function" && ios(win) && homeScreen(win)) return makeCard(win, o);
    var root = rootOf(o, doc), title = o.title || (root.querySelector("h1,h2") || {}).textContent || doc.title || "Report";
    sheet(doc);
    var links = linkify(root), ai = o.ai != null ? !!o.ai : hasAi(root), when = stamp(now);
    var page = null, head = null, nomb = !o.bare && !marginBoxes(win);
    if (!o.bare) {
      page = doc.createElement("style"); page.id = "osap-pdf-page"; page.textContent = pageCss({ title: clip(title, 90), footer: o.footer, landscape: o.landscape, margin: o.margin }, when, ai);
      (doc.head || html).appendChild(page);
      if (nomb && root !== doc.body) {
        head = doc.createElement("div"); head.className = "pdfx-head";
        head.innerHTML = "<b>" + esc(clip(title, 120)) + "</b> · Exported " + esc(when) + (ai ? " · Includes AI-generated parts, marked" : "") + " · " + esc(o.footer || "AXIOM OSAP");
        root.insertBefore(head, root.firstChild);
      }
    }
    /* folded sections print open (a closed <details> prints only its summary line), and close again afterwards */
    var shut = Array.prototype.filter.call(root.querySelectorAll("details:not([open])"), function (d) { return !d.closest("[data-pdf-hide],.noprint"); });
    shut.forEach(function (d) { d.open = true; });
    root.classList.add("pdfx-root"); html.classList.add("pdfx"); if (nomb) html.classList.add("pdfx-nomb");
    var t0 = doc.title; doc.title = o.file || fileName(title, now);
    var info = { title: title, file: doc.title, ai: ai, links: links, when: when, bare: !!o.bare, landscape: !!o.landscape, root: root, marginBoxes: !nomb };
    var me = {}, finished = false, resolve;
    var p = new Promise(function (r) { resolve = r; });
    me.done = function () {
      if (finished) return; finished = true;
      win.removeEventListener("afterprint", me.done);
      if (page && page.parentNode) page.parentNode.removeChild(page);
      if (head && head.parentNode) head.parentNode.removeChild(head);
      shut.forEach(function (d) { d.open = false; });
      root.classList.remove("pdfx-root"); html.classList.remove("pdfx", "pdfx-nomb");
      if (doc.title === info.file) doc.title = t0;
      if (cur === me) cur = null;
      resolve(info);
    };
    cur = me;
    /* a held export (tests) renders PDFs itself, and each of those sends afterprint */
    if (typeof W.__pdfHold === "function") {
      /* tests hold the export open here to render it (tests/pdf_export_smoke.mjs) */
      setTimeout(function () { Promise.resolve(W.__pdfHold(info)).then(me.done, me.done); }, 60);
      return p;
    }
    win.addEventListener("afterprint", me.done);
    /* print() runs inside the tap itself, never after a timer: Safari on iPhone and iPad drops a print() that is not part of
       the tap, so the button looked dead (owner 2026-11-21: "Export to pdf in the weather brief is not responding"). The
       print rules above are plain style changes, which the browser applies when it lays the page out for printing. */
    var opened = false, onBefore = function () { opened = true; };
    win.addEventListener("beforeprint", onBefore); win.addEventListener("afterprint", onBefore);
    var t = Date.now();
    try { win.focus(); win.print(); } catch (e) { win.removeEventListener("beforeprint", onBefore); me.done(); notOpened(win, o); return p; }
    if (Date.now() - t >= 400) opened = true;   /* print() held the page while its dialog was open: it opened */
    /* print() returned straight away (a phone's print sheet): put the page title back after a pause; afterprint, the next
       export or a reload clears the rest */
    if (Date.now() - t < 400) setTimeout(function () { if (!finished && doc.title === info.file) doc.title = t0; }, 4000);
    /* a print dialog that never opened (an iPhone Home Screen app, an in-app browser) says so instead of doing nothing */
    setTimeout(function () {
      win.removeEventListener("beforeprint", onBefore); win.removeEventListener("afterprint", onBefore);
      if (opened || finished) return;   /* a dialog opened, or a newer export took over */
      /* a stand-in print() (another test's) is not a device without a print dialog; tests/pdf_print_open_smoke.mjs opts in */
      if (!W.__pdfCheckDialog && !/\[native code\]/.test(String(win.print))) return;
      if (cur === me) me.done();
      notOpened(win, o);
    }, NOT_OPENED_MS);
    return p;
  }
  function print(o) {
    o = o || {};
    try { return run(o); }
    catch (e) {
      /* never block an export: a page this cannot prepare still prints as it is */
      var win = o.win || W;
      try { win.focus(); win.print(); } catch (x) {}
      return Promise.resolve({ fallback: true });
    }
  }

  /* a panel on screen (an area or tab summary) printed on its own: a copy without its buttons and form fields, with the panel's
     own heading as the first line */
  function panel(el, o) {
    o = o || {};
    var s = D.getElementById("pdfx-sheet"); if (!s) { s = D.createElement("div"); s.id = "pdfx-sheet"; D.body.appendChild(s); }
    var c = el.cloneNode(true);
    Array.prototype.forEach.call(c.querySelectorAll("button,input,select,textarea,[data-pdf-hide],.noprint"), function (x) { x.parentNode.removeChild(x); });
    Array.prototype.forEach.call(c.querySelectorAll("[id]"), function (x) { x.removeAttribute("id"); });
    s.innerHTML = "<h1>" + esc(o.title || "Report") + "</h1>"; s.appendChild(c);
    D.documentElement.classList.add("pdfx-sheet");
    return print({ title: o.title, root: s, ai: o.ai }).then(function (r) { D.documentElement.classList.remove("pdfx-sheet"); s.innerHTML = ""; return r; });
  }

  W.OSAP_PDF = { print: print, panel: panel, make: make, linkify: linkify, fileName: fileName, _pageCss: pageCss, _marginBoxes: marginBoxes };
})();
