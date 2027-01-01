/* AXIOM OSAP: a shorter Map overlays panel (owner 2026-11-01, thread "Make hidden features easier to find": the panel had 19
   sections and more than 100 controls, about eight screens of scrolling, so Ships was a long way down).
   On the toolbar's Overlays panel (#atk-om[data-mode=overlays], the page's #ml-panel moved into it by assets/osap-atak.js):
   - a bar at the top: a "Find a layer" box that narrows the panel to the sections and rows whose words match, and one chip per
     section (with how many of its switches are on) that scrolls straight to it;
   - every section heading, and Your marks under them, folds its section shut or opens it again (click, Enter or Space). Every
     section starts folded (owner 2027-01-01: "their natural position should be collapsed"); one that was opened stays open for
     this session only (sessionStorage "osap-mlfold-open", which outlives the page reload a country change makes). A section
     opens by itself while the find box matches inside it. Folding never switches a layer on or off.
   Nothing here moves or rebuilds a layer row: the rows stay where their own modules put them (mlArrange in index.html keeps the
   order), so every layer's own switch, listener and test keeps working. Classic controls (no toolbar) are left as they were. */
(function () {
  "use strict";
  var W = window, D = document, K = "osap-mlfold-open", SKIP = { "ml-ds": 1, "ml-extra": 1, "ml-wx": 1 };
  /* what was opened this session: a section's key is 1 (opened) or 0 (folded again after Open all); "*" is Open all. Kept in memory
     too, for a browser that refuses storage */
  var OPEN = {};
  try { OPEN = JSON.parse(sessionStorage.getItem(K) || "{}") || {}; } catch (e) {}
  try { localStorage.removeItem("osap-mlfold"); } catch (e) {}   /* the folds once remembered on the device */
  function save(o) { OPEN = o; try { sessionStorage.setItem(K, JSON.stringify(o)); } catch (e) {} }
  function isOpen(k) { return !!(k in OPEN ? OPEN[k] : OPEN["*"]); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function words(el) { return (el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase(); }
  function headText(h) {
    /* the heading's own words, without a button or count inside it */
    var t = ""; Array.prototype.forEach.call(h.childNodes, function (n) { if (n.nodeType === 3 || (n.nodeType === 1 && !n.matches("button,input,select"))) t += n.textContent; });
    return t.replace(/\s+/g, " ").trim();
  }
  function panel() { return D.querySelector("#atk-om[data-mode=overlays]:not([hidden]) #ml-panel"); }
  /* the sections: a direct child of the panel that starts with its own heading */
  function sections(pan) {
    return Array.prototype.filter.call(pan.children, function (c) {
      if (c.tagName !== "DIV" || SKIP[c.id] || !c.firstElementChild || !c.firstElementChild.classList.contains("mlh")) return false;
      /* a section the toolbar hides (the Base map rows, classic Grid rows) is left alone; one the find box hid still counts */
      return c.classList.contains("mlfx-none") || getComputedStyle(c).display !== "none";
    });
  }
  /* Your marks (assets/osap-atak.js) sits below the layer panel in the same sheet: it folds like the rest but is no layer section,
     so it gets no chip and the find box leaves it alone */
  function marks() { var m = D.querySelector("#atk-om #atk-marks"); return m ? m.parentNode : null; }
  function keyOf(sec) { return sec.querySelector(":scope > #atk-marks") ? "marks" : sec.id || ("h:" + headText(sec.firstElementChild)); }
  /* the layers that are on, for a section's chip and heading. Switches that only set how a layer looks (OPTS) and Map display
     options are on by default, so counting them said "Ships 10" with no ship layer on. A hidden row is a stand-in for a switch
     shown elsewhere (Infrastructure's second Power plants), so it is not counted twice */
  function onCount(sec) {
    return Array.prototype.filter.call(sec.querySelectorAll("input[type=checkbox]"), function (i) {
      return i.checked && !i.disabled && !i.closest("[hidden]") && !i.closest(OPTS) && (!i.closest("#ml-disp,#atk-back") || !!i.closest("[data-mlin]"));
    }).length;
  }
  function dress(sec, open) {
    var h = sec.firstElementChild;
    if (!sec.classList.contains("mlsec")) { sec.classList.add("mlsec"); h.setAttribute("role", "button"); h.tabIndex = 0; }
    sec.classList.toggle("mlshut", !open);
    h.setAttribute("aria-expanded", String(open));
  }
  function paint() {
    var pan = panel(); if (!pan) return;
    {
      var S = sections(pan), mk = marks(), q = nav && nav.querySelector("input") ? nav.querySelector("input").value.trim().toLowerCase() : "";
      S.forEach(function (sec, i) {
        var h = sec.firstElementChild, n = onCount(sec);
        sec.setAttribute("data-mlsec", String(i));
        dress(sec, isOpen(keyOf(sec)) || !!q);
        if (n) h.setAttribute("data-on", n + " on"); else h.removeAttribute("data-on");
      });
      if (mk) dress(mk, isOpen("marks"));
      chips(S);
      filter(S, q);
      allBtn();
    }
  }
  /* ---------- the bar: find box and section chips ---------- */
  var nav = null;
  function ensureNav(pan) {
    var S = sections(pan); if (!S.length) return;
    if (!nav) {
      nav = D.createElement("div"); nav.className = "mlnav";
      nav.innerHTML = '<input type="search" class="mlfind" placeholder="Find a layer (ships, power, borders…)" aria-label="Find a layer in Map overlays">' +
        '<div class="mlchips" role="list" aria-label="Go to a section"></div>' +
        '<button type="button" class="mlfoldall" data-mlall="shut">Fold all</button><button type="button" class="mlfoldall" data-mlall="open">Open all</button>' +
        '<button type="button" class="mlfoldall mllayers" data-mllayers="on">Turn on all layers</button>' +
        '<button type="button" class="mlfoldall mllayers" data-mloff="1" hidden>Turn off all layers</button><span class="mlallnote" role="status" aria-live="polite"></span><div class="mlbox"></div>';
      if (W.OSAP_LOADBOX) W.OSAP_LOADBOX.row(nav.querySelector(".mlbox"));   /* load only in a box (assets/osap-loadbox.js) */
      nav.addEventListener("input", function () { paint(); });
      nav.addEventListener("search", function () { paint(); });
      /* Esc in the find box clears it (and does not close the panel); a second Esc closes as usual */
      nav.addEventListener("keydown", function (e) { if (e.key === "Escape" && e.target.classList.contains("mlfind") && e.target.value) { e.preventDefault(); e.stopPropagation(); e.target.value = ""; paint(); } });
      nav.addEventListener("click", function (e) {
        var c = e.target.closest("[data-mlgo]"), a = e.target.closest("[data-mlall]"), p = panel(); if (!p) return;
        var ly = e.target.closest("[data-mllayers]"); if (ly) { allLayers(p, ly.getAttribute("data-mllayers") === "on"); return; }
        if (e.target.closest("[data-mloff]")) { offAll(p); return; }
        if (c) {
          var sec = p.querySelector('.mlsec[data-mlsec="' + c.getAttribute("data-mlgo") + '"]'); if (!sec) return;
          if (sec.classList.contains("mlshut")) toggle(sec, false);
          sec.scrollIntoView({ block: "start" });
        }
        else if (a) {
          save(a.getAttribute("data-mlall") === "shut" ? {} : { "*": 1 }); paint();
        }
      });
    }
    /* just before the Base map rows: mlArrange (index.html) keeps the sections in order after those rows, so the bar is never
       between them and the two never move each other back and forth */
    var at = pan.querySelector(":scope > .mlbase") || S[0];
    if (nav.parentNode !== pan || nav.nextElementSibling !== at) pan.insertBefore(nav, at);
  }
  function chips(S) {
    if (!nav) return;
    var box = nav.querySelector(".mlchips");
    var html = S.map(function (sec, i) {
      var n = onCount(sec);
      return '<button type="button" role="listitem" data-mlgo="' + i + '"' + (n ? ' class="on"' : "") + ">" + esc(headText(sec.firstElementChild).replace(/\s+On$/, "")) + (n ? " <b>" + n + "</b>" : "") + "</button>";
    }).join("");
    if (box.innerHTML !== html) box.innerHTML = html;
  }
  /* the find box: a section whose heading matches shows whole; otherwise only its rows that match, and it hides when none do */
  function filter(S, q) {
    S.forEach(function (sec) {
      var rows = sec.querySelectorAll(".mlrow,.mlopen");
      if (!q) { sec.classList.remove("mlfx-none"); Array.prototype.forEach.call(rows, function (r) { r.classList.remove("mlfx-hide"); }); return; }
      var headHit = headText(sec.firstElementChild).toLowerCase().indexOf(q) >= 0, any = headHit;
      Array.prototype.forEach.call(rows, function (r) {
        var hit = headHit || words(r).indexOf(q) >= 0;
        r.classList.toggle("mlfx-hide", !hit); if (hit) any = true;
      });
      if (!any && words(sec).indexOf(q) >= 0) any = true;   /* a match outside the rows (a sub-heading, a note): show the section */
      sec.classList.toggle("mlfx-none", !any);
    });
    if (nav) nav.classList.toggle("mlfx-empty", !!q && S.every(function (s) { return s.classList.contains("mlfx-none"); }));
  }
  function toggle(sec, shut) {
    if (shut === undefined) shut = !sec.classList.contains("mlshut");
    var o = Object.assign({}, OPEN); o[keyOf(sec)] = shut ? 0 : 1;
    save(o); paint();
  }
  /* open the section with this id: for a button elsewhere that leads to it (ELINT and MASINT, assets/osap-radarhub.js) */
  function show(id) { var sec = D.getElementById(id); if (sec) toggle(sec, false); }
  /* a heading folds or opens its section (not when the click lands on a button or switch inside the heading) */
  D.addEventListener("click", function (e) {
    var h = e.target.closest && e.target.closest("#atk-om .mlsec > :first-child"); if (!h || e.target.closest("button,input,select,a,label")) return;
    toggle(h.parentNode);
  });
  D.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var h = e.target.closest && e.target.closest("#atk-om .mlsec > :first-child"); if (!h || e.target !== h) return;
    e.preventDefault(); toggle(h.parentNode);
  });
  D.addEventListener("change", function (e) { if (e.target && e.target.closest && e.target.closest("#atk-om #ml-panel")) setTimeout(paint, 0); });

  /* ---------- Turn on all layers (owner, 12 Dec 2026: "an option to turn on all layers") ----------
     Ticks, one at a time, every layer switch in Map overlays that is off, so each layer loads as it always does (its own switch
     and listener), a few a second, and the map stays usable meanwhile. With words in the find box, only the rows it shows.
     Left alone: owner-only layers (the locked radar, GPS interference, dark ship and aircraft, quiet, UGF and satellite planes
     rows: never switched on by this, even for the owner; for anyone else they are not on the page at all, as the server sends
     them only to the owner), anything the plan does not include (data-tier-need), Data sets (their own Show all), Weather
     (below), Map display options, hidden or disabled switches. The button then turns off again exactly the ones it turned on, nothing else. */
  var LOCKED_ROWS = "#ml-rfi,#ml-gnss,#ml-dark,#ml-airdark,#ml-quiet,#ml-ugf,#ml-seis,#ml-answerkey,#ml-msscore,#ml-trackday,#ml-idtricks,#ml-thinning,#ml-exercues,#ml-jamloc,#radarcov,#rc-onmap,#satpl,#td-quiet,[data-osap-locked],.osap-locked-orbit,[data-tier-need]";
  /* Weather (#ml-extra) is left out too: its rain, cloud, temperature and air quality layers each cover the whole map in color, so
     all of them at once hid the map, and with every other layer on they stalled a test browser (12 Dec 2026). The Weather
     button turns them on. */
  var NOT_LAYERS = { "ml-ds": 1, "ml-disp": 1, "atk-back": 1, "ml-extra": 1 };
  var ALL = { busy: false, on: [], t: 0 };
  function lockedSel() {
    var t = W.OSAP_TIER && W.OSAP_TIER.lockedSel && W.OSAP_TIER.lockedSel();
    return LOCKED_ROWS + (t ? "," + t : "");
  }
  function rowName(i) { var l = i.closest("label") || i.parentElement; return l ? (l.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80) : ""; }
  /* a switch this button may turn on: in a Map overlays section, shown (a folded section counts as shown), not locked */
  function eligible(pan, i, q, off) {
    if (i.type !== "checkbox" || i.disabled || i.closest("[hidden]")) return false;
    var sec = null, el;
    for (el = i; el && el !== pan; el = el.parentElement) if (el.parentElement === pan) sec = el;
    if (!sec || sec.classList.contains("mlnav") || (NOT_LAYERS[sec.id] && !i.closest("[data-mlin]") && !(off && sec.id === "ml-extra"))) return false;
    try { if (i.closest(lockedSel())) return false; } catch (e) { if (i.closest(LOCKED_ROWS)) return false; }
    if (q && sec.classList.contains("mlfx-none")) return false;
    for (el = i.parentElement; el && el !== sec; el = el.parentElement) {
      if (el.classList.contains("mlfx-hide")) return false;
      if (el.parentElement !== sec && getComputedStyle(el).display === "none") return false;
    }
    return true;
  }
  function allNote(t) { var n = nav && nav.querySelector(".mlallnote"); if (n && n.textContent !== (t || "")) n.textContent = t || ""; }
  function allBtn() {
    var b = nav && nav.querySelector("[data-mllayers]"); if (!b) return;
    var q = nav.querySelector("input") && nav.querySelector("input").value.trim();
    /* set only what changed: the panel's MutationObserver redraws on any text change, and rewriting the same label every
       redraw kept it redrawing in a loop */
    var off = ALL.on.length && !ALL.busy, mode = off ? "off" : "on";
    var txt = off ? "Turn those " + ALL.on.length + " off again" : ALL.busy ? (ALL.offing ? "Turning off…" : "Turning on…") : q ? "Turn on all shown" : "Turn on all layers";
    if (b.disabled !== ALL.busy) b.disabled = ALL.busy;
    if (b.getAttribute("data-mllayers") !== mode) b.setAttribute("data-mllayers", mode);
    if (b.textContent !== txt) b.textContent = txt;
    /* Turn off all layers (a QA note, 6 Dec 2026: "There is no obvious way to turn off the layers I am using"): shown while any
       layer switch is on, whoever turned it on */
    var o = nav.querySelector("[data-mloff]"), p = panel(), n = !ALL.busy && p ? onList(p).length : 0;
    var ot = n ? (q ? "Turn off all shown (" + n + ")" : "Turn off all layers (" + n + ")") : "Turn off all layers";
    if (o) { if (o.hidden !== !n) o.hidden = !n; if (o.textContent !== ot) o.textContent = ot; }
  }
  /* the layer switches that are on and that Turn off all layers may turn off: the same rows Turn on all layers works on, plus
     Weather (turning a weather layer off is cheap). Owner-only rows, Data sets and Map display options are left alone */
  function onList(pan) {
    var q = nav && nav.querySelector("input") ? nav.querySelector("input").value.trim().toLowerCase() : "";
    return Array.prototype.filter.call(pan.querySelectorAll("input[type=checkbox]:checked"), function (i) { return !i.closest(OPTS) && eligible(pan, i, q, true); });
  }
  /* switches that set how a layer looks rather than show one (which ship kinds, trails, a layer's key, the heat map when zoomed
     out): on by default, and turning them off would leave the next layer turned on looking empty or different */
  var OPTS = ".trsub,.trkinds,.mlkey,.rfictl,#ml-heat,[data-trf=ground],[data-wg=ended]";   /* as LY_OPT in assets/osap-places.js */
  /* one at a time, at the same 160 ms pace as below, so the map stays usable while each layer clears */
  function offRun(todo, again) {
    var off = 0;
    ALL.busy = true; ALL.offing = true; ALL.on = []; allBtn();
    (function step() {
      var i = todo.shift();
      if (!i) { ALL.busy = false; ALL.offing = false; allNote(off ? off + (off === 1 ? " layer" : " layers") + " turned off" + (again ? " again." : ".") : ""); allBtn(); paint(); return; }
      if (i.isConnected && i.checked && !i.disabled) { i.click(); off++; }
      allNote("Turning off " + rowName(i).replace(/^(.{40}).+$/, "$1…") + " (" + todo.length + " to go)");
      ALL.t = setTimeout(step, 160);
    })();
  }
  function offAll(pan) { if (!ALL.busy) offRun(onList(pan)); }
  function allLayers(pan, on) {
    if (ALL.busy) return;
    var q = nav && nav.querySelector("input") ? nav.querySelector("input").value.trim().toLowerCase() : "";
    if (!on) {
      /* one layer at a time, like turning them on: 56 layers switched off in one go held the page for as long as they all
         took to clear (a test browser on main, 15 Dec 2026, never came back), and the map could not be used meanwhile.
         At the same pace as turning on (160 ms): at 40 ms a test browser still stalled twice, both times just after the flight
         restrictions and sea warnings were redrawn (16 Dec 2026); the 160 ms pace on the way on has never stalled */
      offRun(ALL.on.slice().reverse(), true);
      return;
    }
    ALL.busy = true; ALL.on = []; allBtn();
    var tried = {}, steps = 0, skipped = 0;
    try { skipped = Array.prototype.filter.call(pan.querySelectorAll("input[type=checkbox]"), function (i) { return !i.checked && !i.closest("#ml-ds,#ml-disp") && i.closest(lockedSel()); }).length; } catch (e) {}
    (function next() {
      var p = panel() || pan, list = p.querySelectorAll("input[type=checkbox]"), pick = null;
      for (var k = 0; k < list.length && !pick; k++) {
        var i = list[k], key = (i.id || "") + "|" + rowName(i);
        if (!i.checked && !tried[key] && eligible(p, i, q)) { pick = i; tried[key] = 1; }
      }
      if (!pick || ++steps > 200) {
        ALL.busy = false; allBtn(); paint();
        allNote(ALL.on.length ? ALL.on.length + " layers turned on." + (skipped ? " Owner-only layers were left as they were." : "") : "Every layer here is already on.");
        return;
      }
      pick.click();
      if (pick.checked) ALL.on.push(pick);
      allNote("Turning on " + rowName(pick).replace(/^(.{40}).+$/, "$1…") + " (" + ALL.on.length + " so far)");
      ALL.t = setTimeout(next, 160);
    })();
  }
  W.OSAP_ALLLAYERS = { eligible: function (i) { var p = panel(); return !!p && eligible(p, i, ""); }, state: function () { return { busy: ALL.busy, on: ALL.on.map(rowName) }; },
    onNow: function () { var p = panel(); return p ? onList(p).map(rowName) : []; } };

  /* ---------- when the Overlays panel is open ---------- */
  var mo = null, q0 = 0;
  function soon() { if (q0) return; q0 = setTimeout(function () { q0 = 0; var p = panel(); if (p) { ensureNav(p); paint(); } }, 30); }
  (function wait(n) {
    var om = D.getElementById("atk-om");
    if (!om) { if (n < 120) setTimeout(function () { wait(n + 1); }, 250); return; }
    /* as the sheet opens, fold before it is drawn, so the sections are never seen open first */
    mo = new MutationObserver(function (recs) {
      var p = recs.some(function (r) { return r.target === om && r.type === "attributes"; }) && panel();
      if (p) { ensureNav(p); paint(); }
      soon();
    });
    mo.observe(om, { attributes: true, attributeFilter: ["hidden", "data-mode"], childList: true, subtree: true });
    soon();
  })(0);

  var css = D.createElement("style");
  css.textContent =
    /* scrolls away with the list: with every section's chip it is taller than a phone's sheet, so held at the top it would hide the layers */
    ".mlnav{display:none}#atk-om[data-mode=overlays] .mlnav{display:flex;flex-wrap:wrap;gap:4px;background:var(--surface,#fff);padding:6px 0 8px;margin:0 0 4px;border-bottom:1px solid var(--line,#dde3e8)}" +
    ".mlnav .mlfind{flex:1 1 100%;box-sizing:border-box;font:inherit;font-size:14px;padding:7px 9px;border:1px solid var(--line,#c9d1d8);border-radius:6px;background:var(--paper,#fff);color:var(--ink,#222)}.mlnav .mlfind::placeholder{color:var(--muted,#6b7780);opacity:1}" +
    ".mlnav .mlchips{display:flex;flex-wrap:wrap;gap:4px;flex:1 1 100%}" +
    ".mlnav .mlchips button,.mlnav .mlfoldall{font:500 12px/1.2 system-ui,-apple-system,sans-serif;padding:4px 8px;border:1px solid var(--line,#c9d1d8);border-radius:12px;background:var(--surface2,transparent);color:var(--ink,#222);cursor:pointer}" +
    ".mlnav .mlchips button.on{border-color:var(--accent,#0b7285);color:var(--accent,#0b7285)}.mlnav .mlchips b{display:inline-block;min-width:14px;margin-left:2px;padding:0 4px;border-radius:7px;background:#0b7285;color:#fff;font-size:10.5px}" +
    ".mlnav .mlfoldall{border-radius:6px;font-size:11.5px}" +
    ".mlnav .mllayers{border-color:var(--accent,#0b7285);color:var(--accent,#0b7285);font-weight:600}.mlnav .mllayers:disabled{opacity:.6;cursor:progress}.mlnav .mlallnote{flex:1 1 100%;font-size:12px;color:var(--muted,#6b7780)}.mlnav .mlallnote:empty{display:none}.mlnav.mlfx-empty::after{content:'No layer matches';flex:1 1 100%;font-size:13px;color:var(--muted,#6b7780)}" +
    "#atk-om .mlsec>:first-child{cursor:pointer;user-select:none;position:relative;padding-left:16px}" +
    "#atk-om .mlsec>:first-child::before{content:'';position:absolute;left:2px;top:50%;width:6px;height:6px;margin-top:-5px;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(45deg);transition:transform .12s}" +
    "#atk-om .mlsec.mlshut>:first-child::before{transform:rotate(-45deg);margin-top:-3px}" +
    "#atk-om .mlsec>:first-child[data-on]::after{content:attr(data-on);margin-left:8px;padding:0 6px;border-radius:8px;background:#0b7285;color:#fff;font-size:10px;letter-spacing:0;text-transform:none}" +
    "#atk-om .mlsec>:first-child:focus-visible{outline:2px solid #4dabf7;outline-offset:2px}" +
    "#atk-om .mlsec.mlshut>:not(:first-child){display:none!important}" +
    "#atk-om .mlsec.mlfx-none{display:none!important}#atk-om .mlsec .mlfx-hide{display:none!important}";
  D.head.appendChild(css);
  W.OSAP_MLFOLD = { paint: paint, show: show, sections: function () { var p = panel(); return p ? sections(p).map(function (s) { return { key: keyOf(s), name: headText(s.firstElementChild), shut: s.classList.contains("mlshut"), on: onCount(s) }; }) : []; } };
})();
