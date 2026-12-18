/* AXIOM OSAP · the Details panel follows the feature in use (Shane, 14 Dec 2026: "on the right pannel- it should be displaying
   the details of whatever feature i am currently using. ie i am looking al the radar feature so the right info pannel should be
   displaying the radar details").
   - The right-hand Details panel (.rail) normally shows the open data set (Master timeline, a conflict tab, ...). A feature that
     registers here can take it over while it is in use: its card (#rail-feat) shows at the top of the panel and the data set's
     own sections are hidden (left in place, not rebuilt), with a "Back to <data set>" button.
   - The card goes away when the feature says so (hide), when its Back button is pressed, or when another data set is opened.
   - Phone too (Shane, 18 Dec 2026: "The drag up panel should always be the latest tool I was using"): on a phone the Details
     panel is the drag-up list sheet under the map, so the card takes the sheet and its bar names the tool (index.html label());
     the sheet keeps the height the analyst left it at, so the map is not covered by a tool being used on it.
   - This file holds no data and names no feature. A feature's own module registers and fills its card, so an owner-only
     feature's card exists only where the server sent that module (osap-locked.js); such a card is marked data-osap-locked,
     which keeps it out of QA screenshots and the public guide.
   API: window.OSAP_RAILFEAT { register(id, { title, locked, render(el), hidden() }), show(id), hide(id), refresh(id), active() } */
(function () {
  "use strict";
  var W = window, D = document, DEFS = {}, ACTIVE = null, sec = null;
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  function rail() { return D.querySelector(".rail"); }
  function viewName() { var h = D.getElementById("hdr-title"); return h ? h.textContent.replace(/\s+/g, " ").trim() : ""; }
  function box() {
    var r = rail(); if (!r) return null;
    if (sec && sec.parentNode === r) return sec;
    sec = D.createElement("section"); sec.id = "rail-feat"; sec.hidden = true; sec.setAttribute("aria-live", "polite");
    sec.innerHTML = '<div class="rfhead"><h2 class="rft"></h2><button type="button" class="rfback"></button></div><div class="rfbody"></div>';
    var p = r.querySelector(":scope > .pcol") || D.getElementById("rail-handle");
    r.insertBefore(sec, p && p.parentNode === r ? p.nextSibling : r.firstChild);
    sec.querySelector(".rfback").addEventListener("click", function () { hide(); });
    return sec;
  }
  function paint(keepScroll) {
    var b = box(), d = ACTIVE && DEFS[ACTIVE]; if (!b || !d) return;
    var r = rail(), top = r ? r.scrollTop : 0;
    b.querySelector(".rft").textContent = (typeof d.title === "function" ? d.title() : d.title) || "";
    var v = viewName(); b.querySelector(".rfback").textContent = v ? "Back to " + v : "Back";
    try { d.render(b.querySelector(".rfbody")); } catch (e) { b.querySelector(".rfbody").innerHTML = '<p class="obs">Could not show the details (' + esc(e && e.message) + ").</p>"; }
    if (r) r.scrollTop = keepScroll ? top : 0;
  }
  function register(id, def) { if (id && def && typeof def.render === "function") DEFS[id] = def; }
  function show(id) {
    var d = DEFS[id], r = rail(), b = box();
    if (!d || !r || !b) return false;
    var was = ACTIVE; ACTIVE = id;
    b.toggleAttribute("data-osap-locked", !!d.locked); b.setAttribute("data-feat", id);
    b.hidden = false; r.classList.add("feat-on");
    paint(was === id);
    return true;
  }
  function hide(id) {
    if (!ACTIVE || (id && id !== ACTIVE)) return false;
    var d = DEFS[ACTIVE], r = rail(), b = box();
    ACTIVE = null;
    if (b) { b.hidden = true; b.removeAttribute("data-osap-locked"); b.removeAttribute("data-feat"); b.querySelector(".rfbody").innerHTML = ""; }
    if (r) { r.classList.remove("feat-on"); r.scrollTop = 0; }
    if (d && typeof d.hidden === "function") { try { d.hidden(); } catch (e) {} }
    return true;
  }
  function refresh(id) { if (ACTIVE && (!id || id === ACTIVE)) { paint(true); return true; } return false; }
  /* another data set opened: its sections come back */
  new MutationObserver(function () { if (ACTIVE) hide(); }).observe(D.documentElement, { attributes: true, attributeFilter: ["data-view"] });
  var css = D.createElement("style");
  css.textContent = ".rail.feat-on>*:not(#rail-feat):not(.pcol):not(#rail-handle){display:none!important}" +
    "#rail-feat[hidden]{display:none}#rail-feat{padding:4px 0 12px}" +
    "#rail-feat .rfhead{display:flex;align-items:center;gap:8px;justify-content:space-between;margin:6px 0 8px}" +
    "#rail-feat .rft{font-size:15px;margin:0}" +
    "#rail-feat .rfback{font:inherit;font-size:12px;border:1px solid var(--line,#ccc);border-radius:4px;background:transparent;color:inherit;padding:3px 8px;cursor:pointer;white-space:nowrap}" +
    "#rail-feat h3{font-size:11.5px;letter-spacing:.08em;text-transform:uppercase;margin:14px 0 4px;color:var(--muted,#666)}" +
    "#rail-feat .rfrow{display:flex;align-items:center;gap:8px;justify-content:space-between;padding:4px 0;border-top:1px solid var(--line,#ddd)}" +
    "#rail-feat .rfrow:first-of-type{border-top:0}" +
    "#rail-feat .rfsw{font:inherit;font-size:12px;min-width:44px;border:1px solid var(--line,#ccc);border-radius:10px;background:transparent;color:inherit;padding:1px 8px;cursor:pointer}" +
    "#rail-feat .rfsw[aria-pressed=true]{background:var(--accent,#1565c0);border-color:var(--accent,#1565c0);color:#fff}" +
    "#rail-feat .rfitem{display:block;width:100%;text-align:left;font:inherit;font-size:12.5px;background:transparent;color:inherit;border:0;border-top:1px solid var(--line,#ddd);padding:5px 2px;cursor:pointer}" +
    "#rail-feat .rfitem:hover{background:var(--surface2,rgba(127,127,127,.12))}#rail-feat .rfitem b{font-weight:600}";
  D.head.appendChild(css);
  W.OSAP_RAILFEAT = { register: register, show: show, hide: hide, refresh: refresh, active: function () { return ACTIVE; } };
})();
