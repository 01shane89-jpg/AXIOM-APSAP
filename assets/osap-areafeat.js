/* AXIOM OSAP · the Area card: the Details panel (on a phone, the drag-up list sheet) follows the Area tool.
   owner, 18 Dec 2026, on a phone after drawing NAI 1: "The drag up info panel is reading social media data but that was a few
   tools ago. The drag up panel should always be the latest tool I was using."
   - Pressing Area in the toolbar, or drawing, editing or loading a shape, puts this card in the panel through the panel's hook
     (assets/osap-railfeat.js): the shape's size and the same choices as the Area menu (Summarize area, the area tools, Save,
     Edit shape, Delete). With no shape it offers the four ways to draw one. Back, or opening a data set, returns the data set.
   - It reads the drawn area through window.TSAP.areaApi and runs every choice through the toolbar's own Area menu code
     (window.OSAP_ATAK.areaPick), so nothing here draws, saves or deletes on its own. Awareness tool, not locked. */
(function () {
  "use strict";
  var W = window, D = document, RF = null, ID = "area";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  function api() { return W.TSAP && W.TSAP.areaApi; }
  function shape() { var A = api(); return A && A.area ? A.area() : null; }
  function sizeOf(P) {
    var A = api(); if (!A || !A.size || !P) return "";
    try { var st = A.style ? A.style() : {}, z = A.size(P, st.kind || ""); return z ? z.long || z.short || "" : ""; } catch (e) { return ""; }
  }
  function btn(k, t, note) { return '<p style="margin:6px 0"><button type="button" class="mlbtn2" data-af="' + esc(k) + '">' + esc(t) + "</button>" + (note ? '<span class="mlkey" style="display:block;margin-top:2px">' + esc(note) + "</span>" : "") + "</p>"; }
  function render(el) {
    var P = shape(), h = "";
    if (!P) {
      h = '<p class="mlkey" style="margin:4px 0 8px">No area drawn yet. Draw one to filter the map and the list to it, summarize it or save it as an NAI or TAI.</p>' +
        '<div class="rfdraw" style="display:flex;flex-wrap:wrap;gap:6px">' + [["lasso", "Lasso"], ["poly", "Polygon"], ["circle", "Circle"], ["rect", "Square"]].map(function (x) {
          return '<button type="button" class="mlbtn2" data-af="' + x[0] + '">' + x[1] + "</button>"; }).join("") + "</div>";
      el.innerHTML = h; return;
    }
    var z = sizeOf(P);
    h += '<p style="margin:4px 0 8px"><b>Drawn area</b>' + (z ? " \u00b7 " + esc(z) : "") + '<span class="mlkey" style="display:block;margin-top:2px">The map and the list show only what is inside it.</span></p>';
    h += btn("sum", "Summarize area", "A short summary of everything inside it, with its sources");
    /* point tools (Dive plan, Site survey, Drop zone: point: true) need no shape and live in Plans and the long-press ring, so
       the Area card lists only what acts on the drawn area (feature audit 21 Dec 2026: the Area menu repeated them) */
    var tools = (W.OSAP_AREA_TOOLS || []).filter(function (x) { return x && x.id && x.id !== "med" && !x.point && x.label; });
    if (tools.length) h += "<h3>Area tools</h3>" + tools.map(function (x) { return '<button type="button" class="rfitem" data-af="' + esc(x.id) + '">' + esc(x.label) + "</button>"; }).join("");
    h += "<h3>Shape</h3>" + '<div style="display:flex;flex-wrap:wrap;gap:6px">' +
      '<button type="button" class="mlbtn2" data-af="save">Save (shape, NAI or TAI)</button>' +
      '<button type="button" class="mlbtn2" data-af="edit">Edit shape</button>' +
      '<button type="button" class="mlbtn2" data-af="clear">Delete shape</button></div>';
    el.innerHTML = h;
  }
  function reg() {
    if (RF) return true;
    if (!W.OSAP_RAILFEAT) return false;
    RF = W.OSAP_RAILFEAT;
    /* the title is what the phone sheet's bar shows: "Area · 5,608 km²" with a shape, "Area" without */
    RF.register(ID, { title: function () {
      var P = shape(), A = api(), z = null;
      try { z = P && A && A.size ? A.size(P, (A.style ? A.style() : {}).kind || "") : null; } catch (e) {}
      var a = z && z.short ? z.short.split(" \u00b7 ").pop().replace(/^area /, "") : "";
      return "Area" + (a ? " \u00b7 " + a : "");
    }, render: render });
    return true;
  }
  function show() { if (reg()) RF.show(ID); }
  /* the toolbar's Area button: the latest tool is the Area tool (its menu still opens as before) */
  D.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest('#atk-tools [data-atk="area"]');
    if (b) setTimeout(show, 0);
  }, true);
  /* a shape drawn, edited, loaded from a saved NAI/TAI or deleted (index.html areaSet) */
  /* a shape put back from the last visit while the page loads is not a tool in use: only a change after the analyst has touched
     the page brings the card up */
  var touched = false;
  ["pointerdown", "keydown"].forEach(function (t) { D.addEventListener(t, function () { touched = true; }, { capture: true, passive: true }); });
  D.addEventListener("osap:area", function (e) {
    if (!reg()) return;
    if (e.detail && e.detail.on && touched) RF.show(ID); else RF.refresh(ID);
  });
  /* the card's own buttons run the Area menu's choices; drawing or editing on a phone drops the sheet to its bar so the map shows */
  D.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest("#rail-feat[data-feat=area] [data-af]"); if (!b) return;
    var k = b.getAttribute("data-af"), A = W.OSAP_ATAK;
    if (/^(lasso|poly|circle|rect|edit)$/.test(k) && W.ASAP_PHONE && W.ASAP_PHONE.on && W.ASAP_PHONE.on()) W.ASAP_PHONE.setSheet("bar");
    if (A && A.areaPick) A.areaPick(k);
    setTimeout(function () { if (RF) RF.refresh(ID); }, 60);
  });
  /* the panel's hook may load after this file */
  if (!reg()) D.addEventListener("DOMContentLoaded", reg);
  W.OSAP_AREAFEAT = { show: show };
})();
