/* AXIOM OSAP · move and resize a map item's detail box (owner, 28 Dec 2026: "in a item detail box like this i want to be able
   to drag it around and resize it as needed. when i drag it around it will still have a line attached to the object").
   - Every Leaflet pop-up on the map gets a drag strip along its top and resize edges and corners. Its title drags it too, with
     a mouse. This works for a box beside its item and for one in the panel along the bottom of the map (#popdock).
   - Once moved or resized the box holds its place on the screen while the map pans and zooms underneath, and a line runs from
     the box to the item. The line follows the item wherever the map takes it, and hides while the box covers the item.
   - Several at once (owner, 1 Jan 2027: "I want to be able to open multiple info pannels at once"): a box the user moved
     or resized is kept. It stays, with its own line, while other items' boxes open and close, until its ×. A box left
     where it opened still gives way to the next one and to a tap on the map. Opening an item again that already has a
     kept box puts the fresh box in the old one's place. A kept box outlives a redraw of its layer, and goes when the
     layer is switched off. A new box that would lie under a kept one is set down in a free spot.
   - While an item's box is open its hover label stays away (owner, same day: "the white box next to the actual object on the map
     needs to close when the larger box opens"). Name labels that are always on the map stay.
   - The live pop-up itself is moved, not a copy, so its buttons keep working. The next box opens in its usual place and size.
   - Keyboard: the strip takes focus; arrow keys move the box, Shift with the arrow keys resizes it.
   - Not for the long-press "add a point" question (xa-ask). The Reports panel and the 3D view have their own boxes.
   The box and its line carry data-osap-locked, as the pop-up pane is always left out of the owner's QA screenshots.
   API: window.OSAP_POPMOVE { active() the box in front, kept() how many are kept, closeAll() } */
(function () {
  "use strict";
  var W = window, D = document, map = W.__asapMap, L = W.L;
  if (!map || !L) return;
  var mc = map.getContainer(), MINW = 215, MINH = 60, NS = "http://www.w3.org/2000/svg";
  /* the boxes off their items, the one in front last: { pp, el, body, hold (its own holder in #popfree), ln (its line), x, y, w,
     h (null = as tall as its text, up to the usual cap), mark, keep (moved by the user, so it stays), src, groups } */
  var ALL = [], top = 0;
  var g = null;      /* the drag or resize under way */

  var box = D.createElement("div"); box.id = "popfree"; box.setAttribute("data-osap-locked", "");
  var svg = D.createElementNS(NS, "svg"); svg.id = "popline"; svg.setAttribute("data-osap-locked", ""); svg.setAttribute("aria-hidden", "true");
  L.DomEvent.disableClickPropagation(box); L.DomEvent.disableScrollPropagation(box);
  mc.appendChild(svg); mc.appendChild(box);

  function clamp(v, a, b) { return Math.max(a, Math.min(Math.max(a, b), v)); }
  function rel(r) { var m = mc.getBoundingClientRect(); return { l: r.left - m.left, t: r.top - m.top, r: r.right - m.left, b: r.bottom - m.top }; }
  /* moveBefore keeps a playing camera or video running; elsewhere a plain move */
  function put(parent, el) {
    if (parent.moveBefore && el.isConnected) { try { parent.moveBefore(el, null); return; } catch (e) { /* plain move below */ } }
    parent.appendChild(el);
  }

  function of(pp) { for (var i = 0; i < ALL.length; i++) if (ALL[i].pp === pp) return ALL[i]; return null; }
  function front(S) { if (ALL[ALL.length - 1] !== S) { ALL.splice(ALL.indexOf(S), 1); ALL.push(S); } S.hold.style.zIndex = ++top; }

  /* place and size a box, kept whole inside the map */
  function place(S) {
    var mw = mc.clientWidth, mh = mc.clientHeight, padW = S.el.offsetWidth - S.body.offsetWidth, padH = S.el.offsetHeight - S.body.offsetHeight, h = S.hold;
    h.style.setProperty("--pfw", clamp(S.w, Math.min(MINW, mw - padW), mw - padW) + "px");
    h.toggleAttribute("data-sized", S.h != null);
    if (S.h != null) h.style.setProperty("--pfh", clamp(S.h, MINH, mh - padH) + "px");
    S.x = clamp(S.x, 0, mw - S.el.offsetWidth); S.y = clamp(S.y, 0, mh - S.el.offsetHeight);
    h.style.left = S.x + "px"; h.style.top = S.y + "px";
    line(S);
  }
  /* the line, from the nearest edge of the box to the item. The item's place is read off a zero-size marker, so it is right in
     the middle of a zoom animation too */
  function line(S) {
    var ll = S.pp.getLatLng(), mel = S.mark && S.mark.getElement();
    if (!ll || !mel) { S.ln.style.display = "none"; return; }
    if (!S.mark.getLatLng().equals(ll)) S.mark.setLatLng(ll);
    var p = rel(mel.getBoundingClientRect()), b = rel(S.el.getBoundingClientRect());
    var ax = clamp(p.l, b.l, b.r), ay = clamp(p.t, b.t, b.b), dx = p.l - ax, dy = p.t - ay, d = Math.sqrt(dx * dx + dy * dy);
    var stop = S.icon ? 12 : 0;      /* stops short of a symbol, so it is not drawn across it */
    if (d < stop + 6) { S.ln.style.display = "none"; return; }
    var k = (d - stop) / d;
    Array.prototype.forEach.call(S.ln.children, function (n) {
      n.setAttribute("x1", ax); n.setAttribute("y1", ay); n.setAttribute("x2", ax + dx * k); n.setAttribute("y2", ay + dy * k);
    });
    S.ln.style.display = "";
  }
  function lines() { ALL.forEach(line); }
  var raf = 0;
  function follow() { raf = 0; lines(); if (ALL.length && map._animatingZoom) raf = requestAnimationFrame(follow); }
  map.on("move zoom viewreset moveend zoomend", lines);
  map.on("zoomanim", function () { if (ALL.length && !raf) raf = requestAnimationFrame(follow); });
  map.on("resize", function () { ALL.forEach(place); });

  /* take the box from beside its item, or out of the bottom panel. keepSize: as wide and tall as it is now (a resize) */
  function free(pp, keepSize, px) {
    var S = of(pp); if (S) return S;
    var el = pp.getElement(), body = pp._contentNode, r = rel(el.querySelector(".leaflet-popup-content-wrapper").getBoundingClientRect());
    var docked = !!pp.__dock, w = body.offsetWidth, h = body.offsetHeight, scr = body.scrollTop, x = r.l;
    if (docked && !keepSize && w > 440) {      /* the bottom panel's box runs the width of the map: back to a box, under the pointer */
      w = 440; var nw = w + el.offsetWidth - body.offsetWidth;
      if (px != null && px > x + nw - 40) x = px - nw / 2;
    }
    if (W.OSAP_POPDOCK && W.OSAP_POPDOCK.leave) W.OSAP_POPDOCK.leave(pp);
    pp.__free = true;
    var src = pp._source, hold = D.createElement("div"), ln = D.createElementNS(NS, "g");
    hold.className = "popfree1"; ln.innerHTML = '<line class="c"/><line class="l"/>'; ln.style.display = "none";
    S = { pp: pp, el: el, body: body, hold: hold, ln: ln, keep: false, x: x, y: r.t, w: w, h: keepSize ? h : null, icon: !!(src && (src instanceof L.Marker || src instanceof L.CircleMarker)),
      mark: pp.getLatLng() ? L.marker(pp.getLatLng(), { pane: "popupPane", interactive: false, keyboard: false, icon: L.divIcon({ className: "popanchor", iconSize: [0, 0], iconAnchor: [0, 0] }) }).addTo(map) : null };
    /* a press anywhere in a box brings it to the front. A button in it may call map.closePopup(), which means the pop-up Leaflet
       opened last: while the click runs, that is this one */
    hold.addEventListener("pointerdown", function () { front(S); }, true);
    hold.addEventListener("click", function () {
      if (!S.keep) return;
      var was = map._popup; map._popup = pp;
      setTimeout(function () { if (map._popup === pp) map._popup = was && was !== pp && was.isOpen() ? was : null; }, 0);
    }, true);
    hold.addEventListener("keydown", function (e) { if (e.key === "Escape" && S.keep) { e.stopPropagation(); pp.close(); } });
    svg.appendChild(ln); box.appendChild(hold); ALL.push(S); front(S); put(hold, el);
    place(S); body.scrollTop = scr;
    return S;
  }
  /* the user moved it: from now on only its × closes it. Leaflet closes its one current pop-up when another opens, on a tap on
     the map and when the item's marker goes (a layer redraws on every map move), so the box is taken out of all three */
  function keep(S) {
    if (S.keep) return;
    var pp = S.pp, src = pp._source;
    S.keep = true; S.ac = pp.options.autoClose; S.src = src; S.groups = [];
    pp.options.autoClose = false; map.off("preclick", pp.close, pp);
    if (map._popup === pp) map._popup = null;
    if (!src) return;
    map.eachLayer(function (l) { if (l !== src && l.hasLayer && l.hasLayer(src)) S.groups.push(l); });
    if (src._popup === pp) src.off("remove", src.closePopup);
    else if (src._eventParents && typeof pp._content !== "object") {      /* one pop-up shared by a group's items: the group gets a new one */
      Object.keys(src._eventParents).forEach(function (k) {
        var o = src._eventParents[k]; if (o._popup !== pp) return;
        var n = L.popup(L.extend({}, pp.options, { autoClose: S.ac }), o); n._content = pp._content; o._popup = n;
      });
    }
  }
  function drop(pp) {
    var S = of(pp); if (!S) return;
    ALL.splice(ALL.indexOf(S), 1); if (g && g.pp === pp) end();
    pp.__free = false; clearTimeout(S.t);
    if (S.keep) { pp.options.autoClose = S.ac; if (S.src && S.src._popup === pp) S.src.on("remove", S.src.closePopup); }
    if (S.mark) map.removeLayer(S.mark);
    if (S.el.parentNode === S.hold) S.hold.removeChild(S.el);
    S.hold.remove(); S.ln.remove();
  }
  function closeAll() { ALL.slice().forEach(function (S) { if (S.keep) S.pp.close(); }); }

  /* a kept box whose item left the map. Its layer redrew (still on, or the same item is back), or the map moved and drew a
     different set: the box stays. Otherwise the layer was switched off or the item is gone: the box goes too */
  var movedAt = 0;
  map.on("movestart zoomstart moveend zoomend", function () { movedAt = Date.now(); });
  function same(a, b) { return !!a && !!b && Math.abs(a.lat - b.lat) < 1e-5 && Math.abs(a.lng - b.lng) < 1e-5; }
  map.on("layerremove", function (e) {
    ALL.forEach(function (S) {
      if (!S.keep || (e.layer !== S.src && S.groups.indexOf(e.layer) < 0)) return;
      var byMove = Date.now() - movedAt < 1500;
      clearTimeout(S.t);
      S.t = setTimeout(function () {
        if (!of(S.pp) || byMove || map.hasLayer(S.src)) return;
        var on = S.groups.some(function (l) { return map.hasLayer(l); });
        if (!on) map.eachLayer(function (l) { if (!on && l !== S.mark && l.getLatLng && l.getPopup && l.getPopup() && same(l.getLatLng(), S.pp.getLatLng())) { on = true; map.eachLayer(function (q) { if (q.hasLayer && q.hasLayer(l)) S.groups.push(q); }); S.src = l; } });
        if (!on) S.pp.close();
      }, 1200);
    });
  });

  /* a box just opened while others are kept */
  function title(el) { var h = el.querySelector(".pophead") || el.querySelector("h3,h4,b,strong") || el.querySelector(".leaflet-popup-content"); return h ? h.textContent.trim() : ""; }
  function settle(pp) {
    if (!pp.isOpen() || of(pp) || !ALL.length) return;
    if (map._panAnim && map._panAnim._inProgress) { map.once("moveend", function () { settle(pp); }); return; }
    var el = pp.getElement(), old = null, S; if (!el || el.style.visibility === "hidden" || el.classList.contains("xa-ask")) return;
    ALL.forEach(function (k) { if (k.keep && same(k.pp.getLatLng(), pp.getLatLng()) && title(k.el) === title(el)) old = k; });
    if (old) {      /* the same item again */
      S = free(pp); S.x = old.x; S.y = old.y; S.w = old.w; S.h = old.h; old.pp.close(); keep(S); place(S); return;
    }
    var r = rel(el.querySelector(".leaflet-popup-content-wrapper").getBoundingClientRect());
    var rs = ALL.map(function (k) { return rel(k.el.getBoundingClientRect()); });
    function over(x, y, w, h) { return rs.reduce(function (n, b) { return n + Math.max(0, Math.min(x + w, b.r) - Math.max(x, b.l)) * Math.max(0, Math.min(y + h, b.b) - Math.max(y, b.t)); }, 0); }
    if (!over(r.l, r.t, r.r - r.l, r.b - r.t)) return;
    S = free(pp);
    /* the nearest spot clear of the other boxes and of the item itself; on a full map, where it is, in front */
    var w = S.el.offsetWidth, h = S.el.offsetHeight, mw = mc.clientWidth, mh = mc.clientHeight, p = pp.getLatLng() ? map.latLngToContainerPoint(pp.getLatLng()) : null, best = null, x, y, d;
    for (x = 8; x + w <= mw - 8; x += 24) for (y = 8; y + h <= mh - 8; y += 24) {
      if (over(x - 6, y - 6, w + 12, h + 12) || (p && p.x > x - 14 && p.x < x + w + 14 && p.y > y - 14 && p.y < y + h + 14)) continue;
      d = Math.pow(x - r.l, 2) + Math.pow(y - r.t, 2); if (!best || d < best.d) best = { x: x, y: y, d: d };
    }
    if (best) { S.x = best.x; S.y = best.y; }
    place(S);
  }

  /* an item's hover label stays away while its box is open. A tap opens the label as well on a touch screen or a touch laptop, and
     for a circle drawn on the map's canvas nothing takes it away again, so it is closed with the box, not shown again */
  var OPEN = [];
  function tipOf(l) { var t = l && l.getTooltip && l.getTooltip(); return t && !t.options.permanent ? t : null; }
  function hush(t, on) { var el = t && t.getElement && t.getElement(); if (el) el.classList.toggle("pm-hush", on); }
  function boxed(l) { return OPEN.some(function (p) { return p._source === l || (l instanceof L.Marker || l instanceof L.CircleMarker) && p._source && p._source.getLatLng && same(l.getLatLng(), p.getLatLng()) && same(l.getLatLng(), p._source.getLatLng()); }); }
  function tips() { map.eachLayer(function (t) { if (!(t instanceof L.Tooltip) || t.options.permanent || !t._source) return;
    if (boxed(t._source)) hush(t, true); else if (t.getElement() && t.getElement().classList.contains("pm-hush")) { hush(t, false); t.close(); } }); }
  map.on("tooltipopen", function (e) { if (!e.tooltip.options.permanent) hush(e.tooltip, !!e.tooltip._source && boxed(e.tooltip._source)); });

  var DIRS = ["n", "e", "s", "w", "ne", "nw", "sw", "se"];
  function dress(pp) {
    var el = pp.getElement && pp.getElement(), wrap = el && el.querySelector(".leaflet-popup-content-wrapper");
    if (!wrap || el.classList.contains("xa-ask") || wrap.querySelector(":scope > .pmgrip")) return;
    /* after the content, so the content stays the first thing in the box */
    var grip = D.createElement("div");
    grip.className = "pmgrip"; grip.tabIndex = 0; grip.setAttribute("role", "button");
    grip.setAttribute("aria-label", "Move this box: drag, or use the arrow keys. Shift and the arrow keys resize it."); grip.title = "Drag to move. A box you move stays open until you close it.";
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
      var S = free(pp, e.shiftKey); keep(S); front(S);
      if (e.shiftKey) { S.w = S.body.offsetWidth + k[0] * 20; S.h = S.body.offsetHeight + k[1] * 20; } else { S.x += k[0] * 20; S.y += k[1] * 20; }
      place(S); grip.focus({ preventScroll: true });
    });
  }

  function begin(e) {
    var S = g.S = free(g.pp, !!g.d, g.x - mc.getBoundingClientRect().left);
    keep(S); front(S);
    try { g.el.setPointerCapture(e.pointerId); } catch (x) { /* as above */ }
    g.go = true; g.o = { x: S.x, y: S.y, w: S.body.offsetWidth, h: S.body.offsetHeight, bw: S.el.offsetWidth, bh: S.el.offsetHeight };
    D.documentElement.classList.add("pm-on");
  }
  function move(e) {
    if (!g || e.pointerId !== g.id) return;
    var dx = e.clientX - g.x, dy = e.clientY - g.y, o, d = g.d;
    if (!g.go) { if (Math.abs(dx) + Math.abs(dy) < 4) return; begin(e); }
    o = g.o; var S = g.S;
    if (!d) { S.x = o.x + dx; S.y = o.y + dy; place(S); return; }
    /* each edge stops at the map's edge and at the smallest size; the opposite edge stays where it is */
    var padW = o.bw - o.w, padH = o.bh - o.h, mw = mc.clientWidth, mh = mc.clientHeight;
    if (d.indexOf("e") >= 0) S.w = clamp(o.w + dx, MINW, mw - o.x - padW);
    if (d.indexOf("w") >= 0) { S.w = clamp(o.w - dx, MINW, o.x + o.w); S.x = o.x + o.w - S.w; }
    S.h = d.indexOf("s") >= 0 ? clamp(o.h + dy, MINH, mh - o.y - padH) : d.indexOf("n") >= 0 ? clamp(o.h - dy, MINH, o.y + o.h) : o.h;
    if (d.indexOf("n") >= 0) S.y = o.y + o.h - S.h;
    place(S);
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
  L.Popup.prototype._updatePosition = function () { var r = update.apply(this, arguments); var S = this.__free && of(this); if (S) place(S); return r; };
  /* opening a kept box again (its item was tapped or picked in a list) brings it to the front and leaves the newest box current */
  var openOn = L.Popup.prototype.openOn;
  L.Popup.prototype.openOn = function (m) {
    var S = of(this); if (!S || !S.keep) return openOn.apply(this, arguments);
    var was = map._popup; if (!map.hasLayer(this)) return openOn.apply(this, arguments);
    L.DivOverlay.prototype.openOn.call(this, m || map); map._popup = was === this ? null : was; front(S); return this;
  };
  map.on("popupopen", function (e) {
    var pp = e.popup; dress(pp); if (OPEN.indexOf(pp) < 0) OPEN.push(pp);
    hush(tipOf(pp._source), true); tips();
    if (ALL.length) setTimeout(function () { settle(pp); }, 20);
  });
  map.on("popupclose", function (e) { var i = OPEN.indexOf(e.popup); if (i >= 0) OPEN.splice(i, 1); tips(); if (of(e.popup)) drop(e.popup); else if (g && g.pp === e.popup) end(); });

  var css = D.createElement("style");
  css.textContent =
    "#popfree{position:absolute;z-index:1002;left:0;top:0;width:0;height:0}.popfree1{position:absolute;pointer-events:auto}.leaflet-tooltip.pm-hush{display:none!important}" +
    "#popfree .leaflet-popup{position:relative!important;left:auto!important;bottom:auto!important;transform:none!important;margin:0!important;opacity:1!important;text-align:left}" +
    "#popfree .leaflet-popup-tip-container{display:none}" +
    "#popfree .leaflet-popup-content-wrapper{box-shadow:0 4px 18px rgba(0,0,0,.4)}" +
    "#popfree .leaflet-popup-content{width:var(--pfw)!important;max-width:none!important}" +
    ".popfree1[data-sized] .leaflet-popup-content{height:var(--pfh)!important;max-height:none!important}" +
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

  W.OSAP_POPMOVE = { active: function () { return ALL.length ? ALL[ALL.length - 1].pp : null; }, kept: function () { return ALL.filter(function (S) { return S.keep; }).length; }, closeAll: closeAll };
})();
