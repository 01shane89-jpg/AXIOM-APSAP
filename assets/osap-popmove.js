/* AXIOM OSAP · move and resize a map item's detail box (owner, 28 Dec 2026: "in a item detail box like this i want to be able
   to drag it around and resize it as needed. when i drag it around it will still have a line attached to the object").
   - Every Leaflet pop-up on the map gets a drag strip along its top and resize edges and corners. Its title drags it too, with
     a mouse. This works for a box beside its item and for one in the panel along the bottom of the map (#popdock).
   - Once moved or resized the box holds its place on the screen while the map pans and zooms underneath, and a line runs from
     the box to the item. The line follows the item wherever the map takes it, and hides while the box covers the item.
   - The live pop-up itself is moved, not a copy, so its buttons keep working. It closes as before (×, a tap on the map, another
     item), and the next box opens in its usual place at its usual size.
   - Keyboard: the strip takes focus; arrow keys move the box, Shift with the arrow keys resizes it.
   - Not for the long-press "add a point" question (xa-ask). The Reports panel and the 3D view have their own boxes.
   The box and its line carry data-osap-locked, as the pop-up pane is always left out of the owner's QA screenshots.
   API: window.OSAP_POPMOVE { active() } */
(function () {
  "use strict";
  var W = window, D = document, map = W.__asapMap, L = W.L;
  if (!map || !L) return;
  var mc = map.getContainer(), MINW = 215, MINH = 60, NS = "http://www.w3.org/2000/svg";
  var S = null;      /* the moved box: { pp, el, body, x, y, w, h (null = as tall as its text, up to the usual cap), mark } */
  var g = null;      /* the drag or resize under way */

  var box = D.createElement("div"); box.id = "popfree"; box.hidden = true; box.setAttribute("data-osap-locked", "");
  var svg = D.createElementNS(NS, "svg"); svg.id = "popline"; svg.setAttribute("data-osap-locked", ""); svg.setAttribute("aria-hidden", "true");
  svg.style.display = "none";
  svg.innerHTML = '<line class="c"/><line class="l"/>';
  L.DomEvent.disableClickPropagation(box); L.DomEvent.disableScrollPropagation(box);
  mc.appendChild(svg); mc.appendChild(box);

  function clamp(v, a, b) { return Math.max(a, Math.min(Math.max(a, b), v)); }
  function rel(r) { var m = mc.getBoundingClientRect(); return { l: r.left - m.left, t: r.top - m.top, r: r.right - m.left, b: r.bottom - m.top }; }
  /* moveBefore keeps a playing camera or video running; elsewhere a plain move */
  function put(parent, el) {
    if (parent.moveBefore && el.isConnected) { try { parent.moveBefore(el, null); return; } catch (e) { /* plain move below */ } }
    parent.appendChild(el);
  }

  /* place and size the box, kept whole inside the map */
  function place() {
    if (!S) return;
    var mw = mc.clientWidth, mh = mc.clientHeight, padW = S.el.offsetWidth - S.body.offsetWidth, padH = S.el.offsetHeight - S.body.offsetHeight;
    box.style.setProperty("--pfw", clamp(S.w, Math.min(MINW, mw - padW), mw - padW) + "px");
    box.toggleAttribute("data-sized", S.h != null);
    if (S.h != null) box.style.setProperty("--pfh", clamp(S.h, MINH, mh - padH) + "px");
    S.x = clamp(S.x, 0, mw - S.el.offsetWidth); S.y = clamp(S.y, 0, mh - S.el.offsetHeight);
    box.style.left = S.x + "px"; box.style.top = S.y + "px";
    line();
  }
  /* the line, from the nearest edge of the box to the item. The item's place is read off a zero-size marker, so it is right in
     the middle of a zoom animation too */
  function line() {
    if (!S) return;
    var ll = S.pp.getLatLng(), mel = S.mark && S.mark.getElement();
    if (!ll || !mel) { svg.style.display = "none"; return; }
    if (!S.mark.getLatLng().equals(ll)) S.mark.setLatLng(ll);
    var p = rel(mel.getBoundingClientRect()), b = rel(S.el.getBoundingClientRect());
    var ax = clamp(p.l, b.l, b.r), ay = clamp(p.t, b.t, b.b), dx = p.l - ax, dy = p.t - ay, d = Math.sqrt(dx * dx + dy * dy);
    var stop = S.icon ? 12 : 0;      /* stops short of a symbol, so it is not drawn across it */
    if (d < stop + 6) { svg.style.display = "none"; return; }
    var k = (d - stop) / d;
    Array.prototype.forEach.call(svg.children, function (n) {
      n.setAttribute("x1", ax); n.setAttribute("y1", ay); n.setAttribute("x2", ax + dx * k); n.setAttribute("y2", ay + dy * k);
    });
    svg.style.display = "";
  }
  var raf = 0;
  function follow() { raf = 0; line(); if (S && map._animatingZoom) raf = requestAnimationFrame(follow); }
  map.on("move zoom viewreset moveend zoomend", line);
  map.on("zoomanim", function () { if (S && !raf) raf = requestAnimationFrame(follow); });
  map.on("resize", place);

  /* take the box from beside its item, or out of the bottom panel. keepSize: as wide and tall as it is now (a resize) */
  function free(pp, keepSize, px) {
    if (S && S.pp === pp) return;
    if (S) drop();
    var el = pp.getElement(), body = pp._contentNode, r = rel(el.querySelector(".leaflet-popup-content-wrapper").getBoundingClientRect());
    var docked = !!pp.__dock, w = body.offsetWidth, h = body.offsetHeight, top = body.scrollTop, x = r.l;
    if (docked && !keepSize && w > 440) {      /* the bottom panel's box runs the width of the map: back to a box, under the pointer */
      w = 440; var nw = w + el.offsetWidth - body.offsetWidth;
      if (px != null && px > x + nw - 40) x = px - nw / 2;
    }
    if (W.OSAP_POPDOCK && W.OSAP_POPDOCK.leave) W.OSAP_POPDOCK.leave(pp);
    pp.__free = true;
    var src = pp._source;
    S = { pp: pp, el: el, body: body, x: x, y: r.t, w: w, h: keepSize ? h : null, icon: !!(src && (src instanceof L.Marker || src instanceof L.CircleMarker)),
      mark: pp.getLatLng() ? L.marker(pp.getLatLng(), { pane: "popupPane", interactive: false, keyboard: false, icon: L.divIcon({ className: "popanchor", iconSize: [0, 0], iconAnchor: [0, 0] }) }).addTo(map) : null };
    box.hidden = false; put(box, el);
    place(); body.scrollTop = top;
  }
  function drop() {
    if (!S) return;
    var s = S; S = null; end();
    s.pp.__free = false;
    if (s.mark) map.removeLayer(s.mark);
    if (s.el.parentNode === box) box.removeChild(s.el);
    box.hidden = true; svg.style.display = "none"; box.removeAttribute("data-sized");
  }

  var DIRS = ["n", "e", "s", "w", "ne", "nw", "sw", "se"];
  function dress(pp) {
    var el = pp.getElement && pp.getElement(), wrap = el && el.querySelector(".leaflet-popup-content-wrapper");
    if (!wrap || el.classList.contains("xa-ask") || wrap.querySelector(":scope > .pmgrip")) return;
    /* after the content, so the content stays the first thing in the box */
    var grip = D.createElement("div");
    grip.className = "pmgrip"; grip.tabIndex = 0; grip.setAttribute("role", "button");
    grip.setAttribute("aria-label", "Move this box: drag, or use the arrow keys. Shift and the arrow keys resize it."); grip.title = "Drag to move";
    wrap.appendChild(grip);
    DIRS.forEach(function (d) { var z = D.createElement("div"); z.className = "pmrz pmrz-" + d; z.setAttribute("data-d", d); z.setAttribute("aria-hidden", "true"); wrap.appendChild(z); });
    el.addEventListener("pointerdown", function (e) {
      var t = e.target;
      if (g || !e.isPrimary || (e.pointerType === "mouse" && e.button !== 0) || !t.closest) return;
      var rz = t.closest(".pmrz"), hold = t.closest(".pmgrip") || (e.pointerType === "mouse" && !t.closest("a,button,input,select,textarea,label") && t.closest(".pophead"));
      if (!rz && !hold) return;
      g = { pp: pp, el: el, id: e.pointerId, x: e.clientX, y: e.clientY, d: rz ? rz.getAttribute("data-d") : "", go: false };
      try { el.setPointerCapture(e.pointerId); } catch (x) { /* the window listeners below still follow it */ }
    });
    /* no text selection while dragging by the title */
    el.addEventListener("mousedown", function (e) { if (g) e.preventDefault(); });
    grip.addEventListener("keydown", function (e) {
      var k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!k || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault(); e.stopPropagation();
      free(pp, e.shiftKey);
      if (e.shiftKey) { S.w = S.body.offsetWidth + k[0] * 20; S.h = S.body.offsetHeight + k[1] * 20; } else { S.x += k[0] * 20; S.y += k[1] * 20; }
      place(); grip.focus({ preventScroll: true });
    });
  }

  function begin(e) {
    free(g.pp, !!g.d, g.x - mc.getBoundingClientRect().left);
    try { g.el.setPointerCapture(e.pointerId); } catch (x) { /* as above */ }
    g.go = true; g.o = { x: S.x, y: S.y, w: S.body.offsetWidth, h: S.body.offsetHeight, bw: S.el.offsetWidth, bh: S.el.offsetHeight };
    D.documentElement.classList.add("pm-on");
  }
  function move(e) {
    if (!g || e.pointerId !== g.id) return;
    var dx = e.clientX - g.x, dy = e.clientY - g.y, o, d = g.d;
    if (!g.go) { if (Math.abs(dx) + Math.abs(dy) < 4) return; begin(e); }
    o = g.o;
    if (!d) { S.x = o.x + dx; S.y = o.y + dy; place(); return; }
    /* each edge stops at the map's edge and at the smallest size; the opposite edge stays where it is */
    var padW = o.bw - o.w, padH = o.bh - o.h, mw = mc.clientWidth, mh = mc.clientHeight;
    if (d.indexOf("e") >= 0) S.w = clamp(o.w + dx, MINW, mw - o.x - padW);
    if (d.indexOf("w") >= 0) { S.w = clamp(o.w - dx, MINW, o.x + o.w); S.x = o.x + o.w - S.w; }
    S.h = d.indexOf("s") >= 0 ? clamp(o.h + dy, MINH, mh - o.y - padH) : d.indexOf("n") >= 0 ? clamp(o.h - dy, MINH, o.y + o.h) : o.h;
    if (d.indexOf("n") >= 0) S.y = o.y + o.h - S.h;
    place();
  }
  function end(e) {
    if (!g || (e && e.pointerId !== g.id)) return;
    g = null; D.documentElement.classList.remove("pm-on");
  }
  W.addEventListener("pointermove", move, true);
  W.addEventListener("pointerup", end, true); W.addEventListener("pointercancel", end, true);

  /* a moved box is placed by the user: Leaflet neither pans the map to fit it nor needs to place it, only the line follows */
  var adjust = L.Popup.prototype._adjustPan, update = L.Popup.prototype._updatePosition;
  L.Popup.prototype._adjustPan = function () { if (this.__free) return; return adjust.apply(this, arguments); };
  L.Popup.prototype._updatePosition = function () { var r = update.apply(this, arguments); if (this.__free) place(); return r; };
  map.on("popupopen", function (e) { dress(e.popup); });
  map.on("popupclose", function (e) { if (S && S.pp === e.popup) drop(); else if (g && g.pp === e.popup) end(); });

  var css = D.createElement("style");
  css.textContent =
    "#popfree{position:absolute;z-index:1002;left:0;top:0;pointer-events:auto}#popfree[hidden]{display:none}" +
    "#popfree .leaflet-popup{position:relative!important;left:auto!important;bottom:auto!important;transform:none!important;margin:0!important;opacity:1!important;text-align:left}" +
    "#popfree .leaflet-popup-tip-container{display:none}" +
    "#popfree .leaflet-popup-content-wrapper{box-shadow:0 4px 18px rgba(0,0,0,.4)}" +
    "#popfree .leaflet-popup-content{width:var(--pfw)!important;max-width:none!important}" +
    "#popfree[data-sized] .leaflet-popup-content{height:var(--pfh)!important;max-height:none!important}" +
    "#popline{position:absolute;left:0;top:0;width:100%;height:100%;z-index:750;pointer-events:none;overflow:hidden}" +
    "#popline line{stroke-linecap:round}#popline .c{stroke:#fff;stroke-opacity:.9;stroke-width:5}#popline .l{stroke:var(--accent,#1D5A86);stroke-width:2.5}" +
    ".popanchor{width:0;height:0;background:none;border:0;pointer-events:none}" +
    ".leaflet-popup-content-wrapper{position:relative}" +
    /* the strip lies over the box's own top margin, so a box is no taller for it */
    ".pmgrip{position:absolute;z-index:3;top:0;left:0;right:26px;height:11px;cursor:move;touch-action:none;-webkit-user-select:none;user-select:none}" +
    ".pmgrip::before{content:'';position:absolute;left:calc(50% + 13px);top:4px;width:32px;height:3px;margin-left:-16px;border-radius:2px;background:var(--muted);opacity:.55}" +
    ".pmgrip:hover::before,.pm-on .pmgrip::before{opacity:1}.pmgrip:focus-visible{outline:2px solid var(--accent);outline-offset:-1px;border-radius:3px}" +
    ".pmrz{position:absolute;z-index:4;touch-action:none}.pmrz-n,.pmrz-s{left:10px;right:10px;height:7px;cursor:ns-resize}.pmrz-e,.pmrz-w{top:10px;bottom:10px;width:7px;cursor:ew-resize}" +
    ".pmrz-n{top:-5px}.pmrz-s{bottom:-4px}.pmrz-e{right:-4px}.pmrz-w{left:-4px}" +
    ".pmrz-ne,.pmrz-nw,.pmrz-sw{width:12px;height:12px}.pmrz-ne{top:-6px;right:-6px;cursor:nesw-resize}.pmrz-nw{top:-6px;left:-6px;cursor:nwse-resize}.pmrz-sw{bottom:-5px;left:-5px;cursor:nesw-resize}" +
    ".pmrz-se{right:0;bottom:0;width:15px;height:15px;cursor:nwse-resize}" +
    ".pmrz-se::before{content:'';position:absolute;right:3px;bottom:3px;width:8px;height:8px;background:linear-gradient(135deg,transparent 45%,var(--muted) 45% 57%,transparent 57% 72%,var(--muted) 72% 84%,transparent 84%)}" +
    "@media (hover:hover) and (pointer:fine){.leaflet-popup-content .pophead{cursor:move}}" +
    /* fingers: a taller strip and a bigger corner; the thin edges are left to a mouse */
    "@media (pointer:coarse){.pmgrip{height:24px;right:38px}.pmgrip::before{top:8px;height:4px;width:40px;margin-left:-20px}.leaflet-popup:not(.xa-ask) .leaflet-popup-content{margin-top:24px}" +
    ".pmrz:not(.pmrz-se){display:none}.pmrz-se{width:28px;height:28px}}" +
    ".pm-on,.pm-on *{-webkit-user-select:none!important;user-select:none!important}.pm-on iframe{pointer-events:none}";
  D.head.appendChild(css);

  W.OSAP_POPMOVE = { active: function () { return S ? S.pp : null; } };
})();
