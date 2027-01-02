/* AXIOM OSAP: desktop layout, a left column with the analyst's own folder tree over the Data sets list (owner 13 Dec 2026, sketch
   "OSAP desktop layout": "the big change is the folder tree on the left. the user makes their own tree and adds the data layers
   and information/saved places as they see fit").
   On a desktop or tablet screen (768 px and wider, not a phone; folded to a strip under 1200 px until opened) the page grid gains a column on the left of the map:
     - Saved layers: the My places tree (assets/osap-places.js #plc, moved in whole with OSAP_PLACES.mount). Its folders hold the
       analyst's own map items as before, and now also map layer switches, data sets and saved reports (references only). A
       folder's box turns everything in it on or off together.
     - Map layers and Data sets were cards here from 13 to 17 Dec 2026; owner asked for them back on the toolbar ("let's revert
       back to those features staying on the toolbar", 17 Dec), so the data set list stays in the toolbar's Layers panel (CARDS).
     - Layers (owner 21 Dec 2026, "take after" Google Earth's Places over Layers): every map layer switch by section, with a box
       per section and a find box, under the tree. Projection only: the switches stay the toolbar's Overlays and Weather rows.
   Nothing is copied and nothing new is stored: the tree is still "osap-places" (a workspace store, assets/osap-ws.js KEYS, so it
   follows the workspace, sync and shared cases), the data sets are still the page's own choice. The map, its toolbar on the right
   edge and the Reports and Details panels keep their places. Phones and narrow windows keep the layout they had.
   The column can be folded to a slim strip (its own button) or turned off (View > Saved layers panel on the left); the choice is
   kept on this device (localStorage "osap-desk": "" open from 1200 px and folded under it, "open", "fold", "off").
   Owner-only layers: their switches exist on the page only for accounts the server sends them to (netlify/edge-functions/
   osap-locked.js), so they can only ever be listed in the tree for those accounts; their rows carry data-osap-locked so a QA
   screenshot leaves them out (assets/osap-tier.js LOCKED_HIDE).
   window.OSAP_DESK = { can(), on(), set(on), fold(v), shown(part), show(part) } */
(function () {
  "use strict";
  var W = window, D = document, root = D.documentElement, K = "osap-desk", MIN_W = 768, WIDE = 1200;
  if (W.OSAP_DESK) return;
  function pref() { try { return localStorage.getItem(K) || ""; } catch (e) { return ""; } }
  function setPref(v) { try { if (v) localStorage.setItem(K, v); else localStorage.removeItem(K); } catch (e) {} }
  function shell() { return D.querySelector(".shell"); }
  function map() { return W.__asapMap || null; }
  /* a screen 768 px and wider that is not a phone (owner 21 Dec 2026: an iPad gets the desktop layout, touch or not), and the
     page has what the column holds. Under 1200 px the column starts folded to its strip so the map keeps its room, until the
     analyst opens it ("open" is kept, as "fold" is) */
  function folded() { var p = pref(); return p === "fold" || (p !== "open" && W.innerWidth < WIDE); }
  function can() { return !root.classList.contains("phone") && W.innerWidth >= MIN_W && !!shell() && !!W.OSAP_PLACES && !!W.OSAP_PLACES.mount; }

  var CSS =
    /* the grid's columns are set by assets/osap-panels.js (--pn-cols, which gives #deskl var(--deskw)); first on the left */
    "html.desk .shell{--deskw:310px}html.desk.deskfold .shell{--deskw:34px}" +
    "@media (max-width:1439px){html.desk .shell{--deskw:290px}}" +
    "#deskl{display:none}html.desk #deskl{order:-3;display:flex;flex-direction:column;gap:10px;padding:10px;box-sizing:border-box;min-height:0;min-width:0;overflow:hidden;background:var(--paper);color:var(--ink)}" +
    "html.mapfull #deskl{display:none!important}html.deskfold #deskl{padding:0;gap:0;background:var(--surface);border-right:1px solid var(--line)}" +
    /* two cards, as in the design: Saved data layers (with its Layer info) over Data sets */
    "#deskl .dksec{display:flex;flex-direction:column;min-height:0;background:var(--surface);border:1px solid var(--line);border-radius:10px;overflow:hidden}#deskl .dktree{flex:3 1 0}#deskl .dktree:has(#plc.plnone){flex:0 0 auto}#deskl .dkly{flex:5 1 0}#deskl .dkds{flex:4 1 0}" +
    /* Map layers: the page's own layer switches, by section, on and off right here (the same switches as Map overlays and Weather) */
    "#deskl .dklyq{position:sticky;top:0;z-index:1;width:100%;box-sizing:border-box;min-height:34px;margin:0 0 6px;padding:4px 8px;font:inherit;font-size:13.5px;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:inherit}" +
    "#deskl .dkstk{margin:0 0 8px;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--paper)}#deskl .dkstkh{margin:0 0 4px;font-size:12px;font-weight:700;color:var(--muted)}" +
    "#deskl .dkstkr{display:grid;grid-template-columns:1fr auto auto;align-items:center;gap:2px 4px;padding:4px 0;border-top:1px solid var(--line)}#deskl .dkstkr:first-of-type{border-top:0}" +
    "#deskl .dkstkn{font-size:13px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#deskl .dkstkr button{width:28px;height:26px;padding:0;border:1px solid var(--line);border-radius:5px;background:var(--surface);color:var(--ink);font-size:10px;cursor:pointer}#deskl .dkstkr button:disabled{opacity:.35;cursor:default}" +
    "#deskl .dkstkr input{grid-column:1/3;width:100%;margin:0}#deskl .dkstkr output{font-size:12px;color:var(--muted);text-align:right}" +
    "#deskl .dklyg{border-top:1px solid var(--line)}#deskl .dklyg:first-child{border-top:0}" +
    "#deskl .dklyhw{display:flex;align-items:center;gap:6px}#deskl .dklyhw .dklyh{flex:1;min-width:0}#deskl .dklygb{width:17px;height:17px;margin:0;flex:none}#deskl .dklyr{padding-left:23px}" +
    "#deskl .dklyh{display:flex;align-items:center;gap:6px;width:100%;min-height:34px;padding:2px 2px;border:0;background:none;color:var(--ink);font:inherit;font-size:13.5px;font-weight:700;text-align:left;cursor:pointer}" +
    "#deskl .dklyh .dka{width:14px;color:var(--muted);font-size:11px}#deskl .dklyh .dkc{margin-left:auto;font-weight:400;font-size:12px;color:var(--muted)}#deskl .dklyh .dkc.on{color:var(--accent);font-weight:700}" +
    "#deskl .dklyr{display:flex;align-items:center;gap:8px;min-height:32px;padding:0 2px 0 20px;cursor:pointer;font-size:13.5px}#deskl .dklyr input{width:17px;height:17px;margin:0;flex:none}#deskl .dklyr.off{opacity:.55;cursor:default}" +
    "#deskl .dkall{display:block;margin:8px 0 0;padding:2px 0;border:0;background:none;font:inherit;font-size:12.5px;font-weight:600;color:var(--accent);text-decoration:underline;text-underline-offset:2px;cursor:pointer}" +
    "#deskl .dklyr .dkt{font-size:10.5px;color:var(--muted);border:1px solid var(--line);border-radius:3px;padding:0 4px;margin-left:auto;white-space:nowrap}" +
    "#deskl .dkhd{display:flex;align-items:center;gap:6px;padding:8px 10px 4px 6px;flex:none}#deskl .dkhd h2{margin:0;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:16px;font-weight:700;letter-spacing:0;text-transform:none;color:var(--ink)}" +
    /* each card folds to its heading (owner 13 Dec: "make 3 and 4 collapsable and the data tree collapsable too") */
    "#deskl .dkcol{flex:none;width:24px;height:28px;padding:0;border:0;background:none;color:var(--muted);font:inherit;font-size:13px;cursor:pointer;border-radius:5px}#deskl .dkcol:hover{color:var(--ink);background:var(--surface2)}" +
    "#deskl .dkhd h2{cursor:pointer}#deskl .dksec.dkshut{flex:0 0 auto}#deskl .dksec.dkshut>.dkbody{display:none}#deskl .dksec.dkshut>.dkhd{padding-bottom:10px}" +
    "#deskl .dkhd .dkn{font-size:12.5px;color:var(--muted)}" +
    "#deskl .dkadd{font:inherit;font-size:13px;font-weight:700;min-height:32px;padding:4px 14px;border-radius:16px;border:0;background:var(--accent-soft);color:var(--accent);cursor:pointer}#deskl .dkadd:hover{filter:brightness(.96)}" +
    "#deskl .dkfold{font:inherit;font-size:16px;line-height:1;width:30px;height:30px;flex:none;border:1px solid transparent;border-radius:6px;background:none;color:var(--muted);cursor:pointer}#deskl .dkfold:hover{color:var(--ink);border-color:var(--line)}" +
    "#deskl .dkbody{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;padding:0 12px 12px 14px;font-size:13.5px}" +
    /* the tree inside the column: the find box first, quiet secondary buttons, a row's controls show when it is pointed at */
    "#deskl #plc>.cbox>p.obs:first-child{display:none}" +
    "#deskl #plc .plbar:not(.plio){position:sticky;top:0;z-index:1;background:var(--surface);padding:2px 0 6px;margin:0 0 4px;gap:4px 12px}" +
    "#deskl #plc .plbar [data-pl=newf][data-fid='']{display:none}#deskl #plc .plbar #plc-q{order:-1;flex:1 1 100%;min-height:36px;font-size:13.5px;border-radius:6px}" +
    "#deskl #plc .plbar:not(.plio) button{border:0;background:none;padding:2px 0;min-height:26px;color:var(--accent);font-weight:600;text-decoration:underline;text-underline-offset:2px}" +
    /* a row's buttons (shown when it is pointed at) go to a second line rather than squeezing the name to a letter a line */
    "#deskl #plc .plr{flex-wrap:wrap}#deskl #plc .plr>.pln{min-width:96px}" +
    "#deskl #plc ul ul{margin-left:14px;border-left:0;padding-left:6px}#deskl #plc .plr{padding:3px 4px;border-radius:6px;gap:6px;min-height:34px;border:1.5px solid transparent}" +
    "#deskl #plc .plf>.plr{min-height:38px}#deskl #plc .plf>.plr .pln{font-size:14.5px}#deskl #plc .plf>.plr .pln .obs{float:right;font-size:12.5px;font-weight:400}" +
    "#deskl #plc .plf>.plr .plfold{color:var(--muted);font-size:12px;width:20px;padding:0}" +
    "#deskl #plc .plfsw{display:inline-block;width:20px;height:14px;margin-top:3px;border-radius:2px 3px 3px 3px;flex:none;position:relative}#deskl #plc .plfsw::before{content:'';position:absolute;left:0;top:-3px;width:9px;height:4px;border-radius:2px 2px 0 0;background:inherit}" +
    "#deskl #plc .plf.plopen>.plr{background:var(--accent-soft)}" +
    "#deskl #plc .plr .plk{display:none}#deskl #plc .plr .plk.plalso{display:inline}" +
    /* with a mouse, an item's buttons and menu show when it is pointed at or has focus; a touch screen keeps them showing.
       A folder's options never do: they are behind its three dots, which are always there */
    "@media (hover:hover){#deskl #plc .plr>button,#deskl #plc .plr>select{display:none}#deskl #plc .plr:hover>button,#deskl #plc .plr:hover>select,#deskl #plc .plr:focus-within>button,#deskl #plc .plr:focus-within>select{display:inline-flex}}" +
    /* All on / All off stays in view on the main folders; on the ones inside, it is in the three-dot menu */
    "#deskl #plc .pltree>ul>.plf>.plr>button.plsubs{display:inline-flex}#deskl #plc .pltree .plf .plf>.plr>button.plsubs{display:none}" +
    "#deskl #plc .plr>button.plfold{display:inline-flex;align-items:center;justify-content:center}#deskl #plc .pli>.plr.dim>.pln{opacity:.85}" +
    "#deskl #plc .plr>select{max-width:64px}#deskl #plc .plr>button{padding:1px 6px;font-size:11.5px;min-height:26px}" +
    /* a folder is one line, its dots always at the right end; a long name wraps beside them */
    "#deskl #plc .plf>.plr{flex-wrap:nowrap;gap:5px}#deskl #plc .plf>.plr>.pln{min-width:56px}#deskl #plc .plf>.plr>button.plsubs{flex:none;padding:1px 5px;white-space:nowrap}" +
    "#deskl #plc .plf>.plr>button.pldots{display:inline-flex;width:26px;min-height:28px;padding:0;font-size:19px}" +
    "#deskl #plc .plempty{padding:4px 0 4px 26px}#deskl #plc .plempty button{border:0;background:none;padding:0;min-height:0;color:var(--accent);text-decoration:underline;font-size:12px}" +
    "#deskl #plc .plio{margin-top:14px;padding-top:8px;gap:4px 8px}#deskl #plc .plio button,#deskl #plc .plio .plimp{min-height:26px;padding:1px 8px;font-size:11.5px}" +
    "#deskl #ml-ds{border-bottom:0;padding-bottom:0}#deskl #ml-ds .dsbar{margin-top:0}#deskl #ml-ds .dscount{display:none}#deskl #ml-ds .dsbar button{min-height:30px;font-size:12.5px}" +
    "#deskl .dkstrip{display:none}html.deskfold #deskl>:not(.dkstrip){display:none!important}" +
    "html.deskfold #deskl .dkstrip{display:flex;flex-direction:column;align-items:center;gap:8px;width:100%;height:100%;padding:10px 0;border:0;background:none;color:var(--muted);font:inherit;font-size:12px;font-weight:600;cursor:pointer}" +
    "html.deskfold #deskl .dkstrip:hover{color:var(--ink)}html.deskfold #deskl .dkstrip span{writing-mode:vertical-rl;letter-spacing:.04em}" +
    /* the fold handle on the map's left edge (the design's fold handles) */
    "#deskh{display:none}html.desk #deskh{display:flex;position:absolute;left:0;top:50%;z-index:1001;width:14px;height:48px;margin-top:-24px;align-items:center;justify-content:center;padding:0;border:1px solid var(--line);border-left:0;border-radius:0 7px 7px 0;background:var(--surface);color:var(--muted);font:inherit;font-size:12px;line-height:1;cursor:pointer;box-shadow:1px 1px 4px rgba(0,0,0,.18)}" +
    "html.desk #deskh:hover{color:var(--ink);width:18px}html.mapfull #deskh{display:none!important}" +
    /* My places is Full (tools/tiers.mjs TOOLS.mine): on another plan the card keeps its heading and says so, nothing else */
    "#deskl .dklk{display:none;margin:0;padding:0 12px 12px 14px;font-size:13px;color:var(--muted)}#deskl .dklk button{border:0;background:none;padding:0;font:inherit;font-weight:600;color:var(--accent);text-decoration:underline;cursor:pointer}" +
    "#deskl .dktree.dklock .dklk{display:block}#deskl .dktree.dklock #desk-tree,#deskl .dktree.dklock [data-dk=newf]{display:none}#deskl .dktree.dklock{flex:0 0 auto}" +
    "#deskl .dkflash{animation:dkflash 1.2s ease-out 1}@keyframes dkflash{0%{box-shadow:inset 0 0 0 3px var(--accent)}100%{box-shadow:inset 0 0 0 3px transparent}}" +
    /* owner 13 Dec 2026: "a clean UI. no extra words or buttons that don't do anything" */
    "#deskl #plc.plnone [data-pl=all1],#deskl #plc.plnone [data-pl=all0],#deskl #plc.plnone [data-pl=labels],#deskl #plc.plnone #plc-q,#deskl #plc.plnone .plio{display:none}" +
    "#deskl #desk-ds .dsclear:disabled{display:none}" +
    /* the satellite pictures are listed with the map layers in this layout; their ticks and opacity in the data set list are hidden here */
    "#deskl #desk-ds .dsx,#deskl #desk-ds .dsxop{display:none}" +
    "#deskl .dkop{display:flex;align-items:center;gap:8px;margin:2px 0 4px 26px;font-size:12.5px}#deskl .dkop input{flex:1;min-width:0}" +
    ".plflash{animation:dkflash 1.5s ease-out 1}" +
    "@media (prefers-reduced-motion:reduce){#deskl .dkflash,.plflash{animation:none}}";
  var col = null, active = false, autoRv = false;
  function build() {
    if (col) return col;
    if (!D.getElementById("deskl-css")) { var st = D.createElement("style"); st.id = "deskl-css"; st.textContent = CSS; D.head.appendChild(st); }
    col = D.createElement("aside"); col.id = "deskl"; col.setAttribute("aria-label", "Saved data layers");
    col.innerHTML =
      '<section class="dksec dktree" aria-labelledby="deskl-h"><div class="dkhd"><button type="button" class="dkcol" data-dkcard="tree" aria-expanded="true" aria-controls="desk-tree" aria-label="Fold Saved data layers">▾</button><h2 id="deskl-h">Saved data layers</h2><button type="button" class="dkadd" data-dk="newf" title="Make a folder for layers, data sets, reports and places">+ Folder</button>' +
        '</div><div class="dkbody" id="desk-tree"></div><p class="dklk">My places is part of the Full plan. <button type="button" data-dk="plans">See plans</button></p></section>' +
      /* Layers (owner 21 Dec 2026, the Google Earth left panel: "Places" over "Layers"): every map layer switch the page has, by
         section, with a box per section; the same switches as Overlays and Weather on the toolbar (a projection: nothing copied) */
      '<section class="dksec dkly" aria-labelledby="deskl-lyh"><div class="dkhd"><button type="button" class="dkcol" data-dkcard="ly" aria-expanded="true" aria-controls="desk-ly" aria-label="Fold Layers">▾</button><h2 id="deskl-lyh">Layers</h2><span class="dkn" id="deskl-lyn"></span></div>' +
        '<div class="dkbody" id="desk-ly"><input type="search" class="dklyq" placeholder="Find a layer" aria-label="Find a map layer" autocomplete="off"><div class="mlbox"></div><div class="dklylist"></div></div></section>' +
      '<button type="button" class="dkstrip" data-dk="unfold" aria-label="Open the Saved layers panel" title="Open Saved data layers"><b aria-hidden="true">›</b><span>Saved layers</span></button>';
    if (W.OSAP_LOADBOX) W.OSAP_LOADBOX.row(col.querySelector(".mlbox"));   /* load only in a box (assets/osap-loadbox.js) */
    /* the flood picture ticks and their opacity slider in the data set list are switched by the Layers panel's own listener
       (index.html), which no longer hears them once the list is in this column: hand them to the same functions */
    col.addEventListener("change", function (e) {
      var t = e.target, X = W.OSAP_DISASTERX;
      if (t && t.getAttribute && t.getAttribute("data-fx") && X && X.set && t.closest("#desk-ds")) X.set(t.getAttribute("data-fx"), t.checked);
    });
    col.addEventListener("input", function (e) {
      var t = e.target, X = W.OSAP_DISASTERX;
      if (t && t.hasAttribute && t.hasAttribute("data-dkfxop") && X && X.setOpacity) { X.setOpacity(parseFloat(t.value)); var o2 = t.parentNode.querySelector("output"); if (o2) o2.textContent = Math.round(t.value * 100) + "%"; return; }
      if (t && t.id === "ml-op" && X && X.setOpacity) { X.setOpacity(parseFloat(t.value)); var o = col.querySelector("#ml-opv"); if (o) o.textContent = Math.round(t.value * 100) + "%"; }
    });
    col.addEventListener("change", function (e) {
      var t = e.target, k = t && t.getAttribute && t.getAttribute("data-dkly");
      if (k != null && W.OSAP_PLACES && W.OSAP_PLACES.setLayer) { W.OSAP_PLACES.setLayer(k, t.checked); lySoon(); return; }
      var gk = t && t.getAttribute && t.getAttribute("data-dklygall");
      if (gk != null) lyGroup(gk, t.checked);
    });
    col.addEventListener("input", function (e) {
      var k = e.target.getAttribute && e.target.getAttribute("data-dkstkop"); if (k == null || !W.OSAP_STACK) return;
      var v = W.OSAP_STACK.opacity(k, e.target.value / 100), o = e.target.parentNode.querySelector("output"); if (o) o.textContent = Math.round(v * 100) + "%";
    });
    col.addEventListener("input", function (e) { if (e.target.classList && e.target.classList.contains("dklyq")) { lyq = e.target.value.trim().toLowerCase().slice(0, 60); lyPaint(); } });
    col.addEventListener("click", function (e) {
      var cb = e.target.closest && (e.target.closest("[data-dkcard]") || (e.target.closest(".dkhd h2") && e.target.closest(".dkhd").querySelector("[data-dkcard]")));
      if (cb) { cardSet(cb.getAttribute("data-dkcard"), cb.getAttribute("aria-expanded") === "true"); return; }
      var sm = e.target.closest && e.target.closest("[data-dkstkup],[data-dkstkdn]");
      if (sm && W.OSAP_STACK) { var up = sm.hasAttribute("data-dkstkup"), sk = sm.getAttribute(up ? "data-dkstkup" : "data-dkstkdn"); W.OSAP_STACK.move(sk, up); lyPaint(); var nb = col.querySelector('[data-dkstk="' + sk + '"] [data-dkstk' + (up ? "up" : "dn") + "]"); if (nb && !nb.disabled) nb.focus({ preventScroll: true }); return; }
      var g = e.target.closest && e.target.closest("[data-dklyg]");
      if (g) { var o = lyOpen(), k2 = g.getAttribute("data-dklyg"); o[k2] = g.getAttribute("aria-expanded") === "true" ? 0 : 1; try { localStorage.setItem(LYK, JSON.stringify(o)); } catch (e2) {} lyPaint(); return; }
      var b = e.target.closest && e.target.closest("[data-dk]"); if (!b) return;
      var k = b.getAttribute("data-dk");
      if (k === "overlays") { var ov = D.querySelector('#atk-tools [data-atk="overlays"]'); if (ov) ov.click(); return; }
      if (k === "plans") { if (W.OSAP_TIER && W.OSAP_TIER.tool) W.OSAP_TIER.tool("mine"); return; }
      if (k === "newf") { if (W.OSAP_PLACES && W.OSAP_PLACES.newFolder) W.OSAP_PLACES.newFolder(""); return; }
      if (k === "fold") fold(true); else if (k === "unfold") { fold(false); var f = col.querySelector("[data-dkcard]"); if (f) f.focus({ preventScroll: true }); }
    });
    return col;
  }
  /* the fold handle on the map's left edge, and the data set count in the card's heading */
  var hnd = null;
  function handle() {
    var m = map(); if (!m || !m.getContainer) return;
    if (!hnd) {
      hnd = D.createElement("button"); hnd.type = "button"; hnd.id = "deskh";
      hnd.addEventListener("click", function (e) { e.stopPropagation(); fold(!root.classList.contains("deskfold")); });
      ["mousedown", "pointerdown", "dblclick", "touchstart", "wheel"].forEach(function (ev) { hnd.addEventListener(ev, function (e) { e.stopPropagation(); }); });
    }
    if (active && hnd.parentNode !== m.getContainer()) m.getContainer().appendChild(hnd);
    var f = root.classList.contains("deskfold");
    hnd.textContent = f ? "›" : "‹"; hnd.setAttribute("aria-label", f ? "Open the left panel" : "Fold the left panel away"); hnd.title = hnd.getAttribute("aria-label");
  }
  function dsCount() {
    var n = D.getElementById("deskl-dsn"), c = D.querySelector("#ml-ds .dscount"); if (!n) return;
    /* the list's own count includes the satellite pictures, which this layout lists with the map layers */
    var X = W.OSAP_DISASTERX, fx = X && X.list ? X.list().filter(function (x) { return x.on; }).length : 0;
    var b = c && c.querySelector("b"), k = b ? Math.max(0, (parseInt(b.textContent, 10) || 0) - fx) : 0;
    n.textContent = k ? k + " on the map" : "Nothing on the map";
  }
  /* ---------- the cards fold to their headings, remembered on this device ---------- */
  var CK = "osap-desk-cards";
  function cards() { try { var o = JSON.parse(localStorage.getItem(CK) || "{}"); return o && typeof o === "object" ? o : {}; } catch (e) { return {}; } }
  function cardPaint() {
    if (!col) return; var o = cards();
    Array.prototype.forEach.call(col.querySelectorAll("[data-dkcard]"), function (b) {
      var k = b.getAttribute("data-dkcard"), shut = !!o[k], sec = b.closest(".dksec");
      sec.classList.toggle("dkshut", shut); b.setAttribute("aria-expanded", String(!shut)); b.textContent = shut ? "▸" : "▾";
      b.setAttribute("aria-label", (shut ? "Open " : "Fold ") + sec.querySelector("h2").textContent);
    });
  }
  function cardSet(k, shut) { var o = cards(); if (shut) o[k] = 1; else delete o[k]; try { localStorage.setItem(CK, JSON.stringify(o)); } catch (e) {} cardPaint(); }
  /* ---------- Map layers card ---------- */
  var LYK = "osap-desk-ly", lyq = "", lyT = 0;
  function lyOpen() { try { var o = JSON.parse(localStorage.getItem(LYK) || "{}"); return o && typeof o === "object" ? o : {}; } catch (e) { return {}; } }
  function escH(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function lyPaint() {
    var box = col && col.querySelector(".dklylist"); if (!box || !active || !W.OSAP_PLACES || !W.OSAP_PLACES.layers) return;
    var L = W.OSAP_PLACES.layers(), groups = [], by = {}, op = lyOpen(), on = 0;
    /* owner-only layers stay in Map overlays (their own MASINT section), never in this list (the design: "Don't put locked layers here") */
    L = L.filter(function (x) { return !x.locked; });
    L.forEach(function (x) { if (!by[x.section]) { by[x.section] = []; groups.push(x.section); } by[x.section].push(x); if (x.on) on++; });
    var n = D.getElementById("deskl-lyn"); if (n) n.textContent = on ? on + " on" : "None on";
    var html = stackHtml(L) + groups.map(function (g) {
      var rows = by[g].filter(function (x) { return !lyq || (x.name + " " + g).toLowerCase().indexOf(lyq) >= 0; }); if (!rows.length) return "";
      var c = by[g].filter(function (x) { return x.on; }).length, open = !!lyq || op[g] === 1 || (op[g] !== 0 && c > 0);
      var lk = by[g].every(function (x) { return x.locked; });
      /* the section's box: ticked when every layer it can turn on is on, a dash when some are (set after the paint) */
      var can = by[g].filter(function (x) { return !x.off; }), cOn = can.filter(function (x) { return x.on; }).length;
      return '<div class="dklyg"' + (lk ? " data-osap-locked" : "") + '><div class="dklyhw"><input type="checkbox" class="dklygb" data-dklygall="' + escH(g) + '" aria-label="' + escH(g) + ': all on or off"' +
        (can.length && cOn === can.length ? " checked" : "") + (cOn && cOn < can.length ? " data-mixed" : "") + (can.length ? "" : " disabled") + ">" +
        '<button type="button" class="dklyh" data-dklyg="' + escH(g) + '" aria-expanded="' + open + '"><span class="dka" aria-hidden="true">' + (open ? "▾" : "▸") + "</span>" + escH(g) + '<span class="dkc' + (c ? " on" : "") + '">' + (c ? c + " on" : by[g].length) + "</span></button></div>" +
        (open ? rows.map(function (x) {
          return '<label class="dklyr' + (x.off ? " off" : "") + '"' + (x.locked ? " data-osap-locked" : "") + (x.off ? ' title="Not in your plan"' : "") + '><input type="checkbox" data-dkly="' + escH(x.key) + '"' + (x.on ? " checked" : "") + (x.off ? " disabled" : "") + "><span>" + escH(x.name) + "</span>" + (x.off ? '<span class="dkt">plan</span>' : "") + "</label>";
        }).join("") + (g === "Satellite imagery" ? fxOp(rows) : "") : "") + "</div>";
    }).join("");
    box.innerHTML = html || '<p class="obs">' + (lyq ? "No map layer by that name." : "The map layers are still loading.") + "</p>";
    Array.prototype.forEach.call(box.querySelectorAll("[data-mixed]"), function (b) { b.indeterminate = true; });
  }
  /* the picture layers on the map, top first, each with its fade and its place in the stack (assets/osap-stack.js; owner 21 Dec
     2026: "stack multiple layers and adjust the opacity"). Shapes, lines and pins always sit above the pictures. */
  function stackHtml(L) {
    var S = W.OSAP_STACK; if (!S || lyq) return "";
    var by = {}; L.forEach(function (x) { by[x.key] = x; });
    var top = S.on().filter(function (k) { return by[k] && !by[k].locked; }); if (!top.length) return "";
    return '<div class="dkstk" role="group" aria-label="Pictures on the map, top first"><p class="dkstkh">On the map, top first</p>' + top.map(function (k, i) {
      var v = Math.round(S.opacity(k) * 100), nm = escH(by[k].name);
      return '<div class="dkstkr" data-dkstk="' + escH(k) + '"><span class="dkstkn">' + nm + "</span>" +
        '<button type="button" data-dkstkup="' + escH(k) + '"' + (i === 0 ? " disabled" : "") + ' aria-label="Move ' + nm + ' up" title="Move up">▲</button>' +
        '<button type="button" data-dkstkdn="' + escH(k) + '"' + (i === top.length - 1 ? " disabled" : "") + ' aria-label="Move ' + nm + ' down" title="Move down">▼</button>' +
        '<input type="range" min="10" max="100" step="5" value="' + v + '" data-dkstkop="' + escH(k) + '" aria-label="' + nm + ' opacity"><output>' + v + "%</output></div>";
    }).join("") + "</div>";
  }
  /* a section's box: every layer in it that the plan opens, on or off together (one at a time, through the switch itself) */
  function lyGroup(g, on) {
    if (!W.OSAP_PLACES || !W.OSAP_PLACES.layers || !W.OSAP_PLACES.setLayer) return;
    W.OSAP_PLACES.layers().filter(function (x) { return x.section === g && !x.locked && !x.off && x.on !== on; })
      .forEach(function (x) { W.OSAP_PLACES.setLayer(x.key, on); });
    lySoon();
  }
  /* one opacity slider for the satellite flood and fire pictures, while one of them is on (the data set list's own is hidden here) */
  function fxOp(rows) {
    var X = W.OSAP_DISASTERX; if (!X || !X.opacity || !rows.some(function (x) { return x.on && /^ly:fx-/.test(x.key); })) return "";
    var v = X.opacity(); return '<label class="dkop">Picture opacity <input type="range" min="0.1" max="1" step="0.05" value="' + v + '" data-dkfxop><output>' + Math.round(v * 100) + "%</output></label>";
  }
  function lySoon() { clearTimeout(lyT); lyT = setTimeout(function () { lyPaint(); dsCount(); }, 120); }
  /* the tree card on a plan without My places (it follows the plan as it loads and changes: assets/osap-tier.js "osap-plan") */
  function lockPaint() { var t = col && col.querySelector(".dktree"); if (t) t.classList.toggle("dklock", !!(W.OSAP_TIER && W.OSAP_TIER.tool && !W.OSAP_TIER.tool("mine", true))); }
  W.addEventListener("osap-plan", function () { if (active) lockPaint(); });
  function relayout() { lockPaint(); handle(); dsCount(); lyPaint(); cardPaint(); if (W.OSAP_PANELS && W.OSAP_PANELS.apply) W.OSAP_PANELS.apply(); var m = map(); if (m && m.invalidateSize) { m.invalidateSize(); setTimeout(function () { m.invalidateSize(); }, 250); } }
  /* the data set list: index.html builds #ml-ds into the Layers panel once and only puts it back there when it has no home */
  /* owner 17 Dec 2026: "let's revert back to those features staying on the toolbar": Map layers and Data sets are no longer
     cards in this column; the data set list stays in the toolbar's Layers panel and the toolbar buttons open their own panels */
  var CARDS = false;
  function mountDs() {
    if (!CARDS) return;
    var ds = D.getElementById("ml-ds"), host = D.getElementById("desk-ds"); if (!host) return;
    if (!ds && W.OSAP_DATASETS && W.OSAP_DATASETS.refresh) { W.OSAP_DATASETS.refresh(); ds = D.getElementById("ml-ds"); }
    if (ds && ds.parentNode !== host) host.appendChild(ds);
    if (!ds) setTimeout(function () { if (active) mountDs(); }, 500);
  }
  function unmountDs() {
    var ds = D.getElementById("ml-ds"), pan = D.getElementById("ml-panel");
    if (!ds || !pan || !col || !col.contains(ds)) return;
    var at = pan.querySelector(":scope > .mlbase") || pan.firstChild;
    var lk = D.getElementById("ml-locked");
    if (lk && lk.parentNode === pan) lk.after(ds); else pan.insertBefore(ds, at);
  }
  function enter() {
    var sh = shell(); build();
    if (col.parentNode !== sh) sh.insertBefore(col, sh.firstChild);
    active = true; root.classList.add("desk"); root.classList.toggle("deskfold", folded());
    W.OSAP_PLACES.mount(D.getElementById("desk-tree"));
    mountDs();
    /* the map is the middle of this layout (the sketch: folders, map, details): on a screen under 1800 px the Reports list starts
       folded to its strip, as index.html already does for Details under 1280 px. Not stored, and never when the analyst set it. */
    rvAuto();
    /* My work, if open, gives the tree up to the column */
    if (W.OSAP_WORK && W.OSAP_WORK.docked && W.OSAP_WORK.docked() && W.OSAP_WORK.dock) W.OSAP_WORK.dock();
    relayout(); fire();
  }
  function leave() {
    if (!active) return;
    active = false; root.classList.remove("desk", "deskfold");
    unmountDs();
    rvAuto();
    if (W.OSAP_PLACES && W.OSAP_PLACES.unmount) W.OSAP_PLACES.unmount();
    if (col && col.parentNode) col.parentNode.removeChild(col);
    if (W.OSAP_WORK && W.OSAP_WORK.docked && W.OSAP_WORK.docked() && W.OSAP_WORK.dock) W.OSAP_WORK.dock();
    relayout(); fire();
  }
  /* the Reports list folded to its strip by this layout, only in Map and list (a folded list in List view would show nothing),
     only under 1800 px, and only while the analyst has not folded or opened it by hand (index.html stores that choice) */
  function rvAuto() {
    var sh = shell(); if (!sh || !W.OSAP_COL) return;
    var mine = null; try { mine = localStorage.getItem("asap-col-rv"); } catch (e) {}
    if (mine != null) { autoRv = false; return; }
    var want = active && !rvKeep && sh.classList.contains("rv-split") && W.innerWidth < 1800;
    if (want && !sh.classList.contains("rv-col")) { autoRv = true; W.OSAP_COL("rv", true, true); }
    else if (!want && autoRv) { autoRv = false; if (sh.classList.contains("rv-col")) W.OSAP_COL("rv", false, true); }
  }
  /* a report, pop-up or area summary opening in the Reports list's package (#rv-pkg) needs the list open: while it is folded only
     by this layout (not by the analyst), open it in place of Details, and stop folding it for this visit */
  var rvKeep = false;
  (function () {
    var pk = D.getElementById("rv-pkg"); if (!pk) return;
    new MutationObserver(function () {
      var sh = shell(); if (!active || !autoRv || pk.hidden || !sh || !sh.classList.contains("rv-col") || !W.OSAP_COL) return;
      autoRv = false; rvKeep = true;
      /* the report takes the right-hand side: Details folds to its strip (unless the analyst set it), so the map keeps its width */
      var rl = null; try { rl = localStorage.getItem("asap-col-rail"); } catch (e) {}
      if (rl == null && !sh.classList.contains("rail-col")) W.OSAP_COL("rail", true, true);
      W.OSAP_COL("rv", false, true);
    }).observe(pk, { attributes: true, attributeFilter: ["hidden"], childList: true });
  })();
  function fire() { try { D.dispatchEvent(new CustomEvent("osap:desk", { detail: { on: active, fold: root.classList.contains("deskfold") } })); } catch (e) {} }
  function check() { var want = can() && pref() !== "off"; if (want && !active) enter(); else if (!want && active) leave(); else if (active && root.classList.contains("deskfold") !== folded()) { root.classList.toggle("deskfold", folded()); relayout(); fire(); } }
  function fold(v) {
    if (!active) return;
    setPref(v ? "fold" : "open"); root.classList.toggle("deskfold", !!v); relayout(); fire();
  }
  function show(part) {
    if (!can()) return false;
    if (pref() === "off") setPref("");
    check(); if (!active) return false;
    if (root.classList.contains("deskfold")) fold(false);
    var sec = col.querySelector(part === "ds" ? ".dkds" : part === "ly" ? ".dkly" : ".dktree");
    if (sec) {
      if (sec.classList.contains("dkshut")) cardSet(part === "ds" ? "ds" : part === "ly" ? "ly" : "tree", false);
      sec.classList.remove("dkflash"); void sec.offsetWidth; sec.classList.add("dkflash");
      var t = sec.querySelector(part === "ds" ? "#ml-ds input,#ml-ds button" : part === "ly" ? ".dklyq" : "#plc button,#plc input");
      if (t) t.focus({ preventScroll: true });
    }
    return true;
  }
  /* the toolbar's Data sets button and the "Choose data sets" note: only while the list was in the column (off since 17 Dec) */
  D.addEventListener("click", function (e) {
    if (!CARDS || !active || !e.target.closest) return;
    var b = e.target.closest('#atk-tools [data-atk="datasets"], [data-dspick]');
    if (!b) return;
    e.preventDefault(); e.stopImmediatePropagation();
    show("ds");
  }, true);
  var rq = 0;
  W.addEventListener("resize", function () { clearTimeout(rq); rq = setTimeout(function () { check(); rvAuto(); }, 150); });
  (function () { var sh = shell(); if (sh) new MutationObserver(function () { setTimeout(rvAuto, 0); }).observe(sh, { attributes: true, attributeFilter: ["class"] }); })();
  /* html.phone is set and cleared by index.html as the window changes */
  new MutationObserver(function () { clearTimeout(rq); rq = setTimeout(check, 50); }).observe(root, { attributes: true, attributeFilter: ["class"] });

  if (W.OSAP_DATASETS && W.OSAP_DATASETS.onChange) W.OSAP_DATASETS.onChange(function () { setTimeout(dsCount, 0); });
  /* a picture layer joined or left the map, or moved in the stack (assets/osap-stack.js) */
  (function stk(n) { if (W.OSAP_STACK) { W.OSAP_STACK.onChange(function () { if (active) lySoon(); }); return; } if (n < 100) setTimeout(function () { stk(n + 1); }, 200); })(0);
  D.addEventListener("change", function (e) {
    if (!active || !e.target || !e.target.closest) return;
    if (e.target.closest("#ml-ds")) { setTimeout(dsCount, 50); setTimeout(dsCount, 400); }
    if (e.target.type === "checkbox" && !e.target.closest("#deskl") && e.target.closest("#ml-panel,#ml-extra,#ml-wx")) lySoon();
  });
  /* layer modules add their rows as they load (and the owner-only ones only for accounts the server sends them to) */
  (function watchRows(n) {
    var pan = D.getElementById("ml-panel");
    if (!pan) { if (n < 120) setTimeout(function () { watchRows(n + 1); }, 500); return; }
    new MutationObserver(function () { if (active) lySoon(); }).observe(pan, { childList: true, subtree: true });
  })(0);
  W.OSAP_DESK = {
    can: can,
    on: function () { return active; },
    set: function (on) { setPref(on ? "" : "off"); check(); },
    fold: fold,
    shown: function (part) { return active && !root.classList.contains("deskfold") && (part === "ly" || part === "tree" || !part); },
    show: show
  };
  (function wait(n) {
    if (shell() && W.OSAP_PLACES && D.getElementById("ml-panel")) { check(); return; }
    if (n < 200) setTimeout(function () { wait(n + 1); }, 100);
  })(0);
})();
