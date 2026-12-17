/* The original one tap away (Shane's 11 Dec 2026 brief rule: wrong actor is the worst translation error, so the original of every
   machine-translated headline is one tap away on every screen). OSAP_ORIG.html(orig, lang, en) gives a small "Original" toggle
   holding the original words, or "" when there is no original or it is the same as the English. Every screen that shows a
   translated headline puts it right after the headline (tests/mt_original_tap.test.mjs checks the screens; the report card and the
   news search show the original their own way). The original is data: it is escaped and never read as markup. */
(function (W) {
  "use strict";
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var css = false;
  function style() {
    if (css || !W.document || !W.document.head) return; css = true;
    var s = W.document.createElement("style");
    s.textContent = ".oorig{display:inline-block;margin:2px 0 0;font-size:12px;color:var(--muted,#667)}.oorig>summary{cursor:pointer;min-height:24px;line-height:24px;padding:0 2px;list-style:none;text-decoration:underline dotted}" +
      ".oorig>summary::-webkit-details-marker{display:none}.oorig[open]{display:block}.oorig-t{display:block;overflow-wrap:anywhere;color:var(--ink,#222)}";
    W.document.head.appendChild(s);
  }
  function html(orig, lang, en) {
    orig = String(orig || "").trim();
    if (!orig || orig === String(en || "").trim()) return "";
    style();
    return '<details class="oorig" data-orig="1"><summary>Original</summary><span class="oorig-t" lang="' + esc(String(lang || "").slice(0, 12)) + '" dir="auto">' + esc(orig) + "</span></details>";
  }
  /* the original of a stored item ({ title, title_en, lang, mt }): its title when the English shown is a translation */
  function ofItem(i) { return i && i.title && i.title_en && i.title_en !== i.title && !/^en\b/i.test(i.lang || "") ? html(i.title, i.lang, i.title_en) : ""; }
  W.OSAP_ORIG = { html: html, ofItem: ofItem };
})(window);
