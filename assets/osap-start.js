/* AXIOM OSAP start-up. Runs in <head> before the page script reads the address.
   1. Loading cover: every load (app open, country change, refresh) shows the revolving OSAP logo over the page until the page
      or Today calls window.OSAP_BOOT.done(), so the map never flashes up first. OSAP_BOOT.show(cc, label, name) puts the cover
      back just before the page reloads for another country. The cover also goes by itself after 15 seconds. If the page ships
      its own #osap-boot, that one is used and this cover is not added.
   2. The start screen: every fresh open of the app lands on the Today home screen (owner 2026-12-19, "have Axiom open to the
      today page- but make sure the go to map button is very visible"; assets/osap-today.js), unless the person chose Map as the
      start screen (Today's footer, localStorage "osap-home"). From 2026-12-07 to 2026-12-19 it opened on the map with a small
      offer of Today; that offer is gone. Not on the tab that
      was open last time. A fresh open is a new tab or app launch (this tab's sessionStorage has no "osap-today" yet). A link
      that names a country keeps that country; a plain open uses the person's choice: the last country viewed on this device
      (localStorage "osap-last-cc") when it is one of My countries or none are pinned, else the first of My countries
      ("osap-mycc", assets/osap-mycountries.js); with nothing chosen it starts on World ("ww", the whole map,
      every country's most-covered stories and the global feeds; owner 2026-11-15, on every device since 2026-11-29). The tab part of the address is dropped. When the user chose "Map" as the start screen, Today does not open but the
      country is picked the same way and the tab is kept.
   Neither applies to alert links (?wopen=) or the hidden scan frames (?watchscan=). */
(function () {
  /* 0. A shared route link carries its waypoints after "#" (".../#kh/route?rt=..."), the part of an address a browser never
        sends to any server, so the places in it stay between the people who share it. They are moved here to this tab's
        sessionStorage ("osap-rt-link"), where the Route tab picks them up (assets/osap-route.js), and the address is
        tidied back to "#kh/route" before anything reads it. Older links with "?rt=" still open. */
  (function () {
    var m = /^(#[^?&]*)[?&]rt=([^&]*)/.exec(location.hash || ""); if (!m) return;
    try { sessionStorage.setItem("osap-rt-link", m[2]); } catch (e) { window.OSAP_RT_LINK = m[2]; }
    try { history.replaceState(null, "", location.pathname + location.search + m[1]); } catch (e) {}
  })();
  /* links in reports come from outside sources: one that would run script ("javascript:" and the like) is never followed,
     whichever part of the app drew it, so a bad feed item cannot reach the points, notes and photos kept in this browser */
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (a && (/^(javascript|vbscript):$/i.test(a.protocol || "") || /^\s*(javascript|vbscript):/i.test(a.getAttribute("href") || ""))) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  if (/[?&](watchscan|wopen)=/.test(location.search)) return;
  function ls(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  /* Map chosen as the start screen keeps Today closed. Today's footer stores it as JSON ("\"map\""); a bare map (as many headless
     checks seed it) also keeps Today closed, but only the JSON choice keeps the link's tab below, as before 2026-12-19 */
  function homeMap() { var v = null; try { v = localStorage.getItem("osap-home"); } catch (e) {} return v === "map" || v === '"map"'; }
  cover();
  var was = null;
  try { was = sessionStorage.getItem("osap-today"); if (was == null) { sessionStorage.setItem("osap-today", homeMap() ? "0" : "1"); } } catch (e) { return; }
  /* opening on Today: the loading cover stays up until Today is drawn (assets/osap-today.js lets it go), so it fades straight
     into Today instead of showing the bare map for a moment and then Today popping over it (Shane 2026-11-05: "it flashes in
     and out for a sec") */
  try { if (sessionStorage.getItem("osap-today") === "1" && window.OSAP_BOOT && window.OSAP_BOOT.hold) window.OSAP_BOOT_TODAY = window.OSAP_BOOT.hold(); } catch (e) {}
  /* 3. "Use my location" (assets/osap-locate.js): when it is on, a fresh open with no country in the link starts on the
        person's own country (and US state), remembered as codes only in localStorage "osap-loc"; osap-locate.js then checks
        the live position once ("osap-loc-go") and moves the app if they have crossed a border since. */
  var loc = was == null ? ls("osap-loc") : null, h0 = (location.hash || "").replace("#", "").split("/");
  var mine = loc && loc.on && typeof loc.cc === "string" && /^[a-z]{2,3}$/.test(loc.cc) && !(h0.length > 1 && /^[a-z]{2,3}$/.test(h0[0])) ? loc.cc : "";
  if (mine) try { sessionStorage.setItem("osap-loc-go", "1"); } catch (e) {}
  /* the country a fresh open starts on. The page reads a country only from "cc/tab". A link that names a country wins; then
     "Use my location"; then the person's choice: the last country viewed when it is one of My countries, or when none are
     pinned; otherwise the first of My countries (owner 2026-11-23 "even with countries set their account still defaults to
     Thailand"; "osap-last-cc" is saved on every open, so an open that once fell back to Thailand used to keep them there).
     Nothing chosen is World, on every device, from both start screens (Today and Map), and for an old bare "#tab" link
     (owner 2026-11-29 "the opening OSAP on Thailand thing still not fixed": until then a device that had saved any setting
     but no country, and every Map start screen with no country, still opened on Thailand and then kept it as the last
     country; tests/home_country_smoke.mjs) */
  function startCc() {
    var CCRE = /^[a-z]{2,3}$/, last = ls("osap-last-cc"), my = ls("osap-mycc");
    if (h0.length > 1 && CCRE.test(h0[0])) return h0[0];
    /* a link to a country alone ("#jp"; no tab has a two-letter name) */
    if (h0.length === 1 && /^[a-z]{2}$/.test(h0[0])) return h0[0];
    last = typeof last === "string" && CCRE.test(last) ? last : "";
    var pins = my && Array.isArray(my.pins) ? my.pins.filter(function (c) { return typeof c === "string" && CCRE.test(c); }) : [];
    /* once per device (owner 2026-11-26 and 2026-11-29): a saved last country of Thailand with no My countries is what the old
       Thailand default saved (every open before 2026-11-15, and until 2026-11-29 any device with settings but no country), so
       it is not taken as a choice: it becomes World, once. Anyone who then picks Thailand keeps it from the next open on.
       Only where a last country is saved, so a new device stays free of OSAP keys for the first-run setup in
       assets/osap-mycountries.js. (The first such step, "osap-start-mig1", also marked devices that had just fallen back to
       Thailand, so it is replaced by this one.) */
    var MIG = "osap-start-mig2", mig = null; try { mig = localStorage.getItem(MIG); } catch (e) { mig = "1"; }
    if (mig == null && last) {
      try { localStorage.setItem(MIG, "1"); localStorage.removeItem("osap-start-mig1"); } catch (e) {}
      if (last === "th" && !pins.length) { last = "ww"; try { localStorage.setItem("osap-last-cc", JSON.stringify("ww")); } catch (e) {} }
    }
    return mine || (last && (!pins.length || pins.indexOf(last) >= 0) ? last : pins[0] || "") || "ww";
  }
  if (was == null) {
    var cc = startCc(), home = ls("osap-home") === "map";
    /* Today start screen: the tab part is dropped (Today covers it). "Map" start screen: keep the tab the link names */
    var tab = !home ? "timeline" : h0.length > 1 ? h0[1] || "timeline" : /^[a-z][a-z0-9-]{1,30}$/.test(h0[0] || "") ? h0[0] : "timeline";
    /* a link that names a country on the Map start screen is left exactly as it is (Thailand's is written the page's own
       way, "#tab", which parts of the page still read as Thailand) */
    if (!(home && h0.length > 1 && cc === h0[0] && cc !== "th")) try { history.replaceState(null, "", location.pathname + stq(mine) + "#" + (cc === "th" ? "" : cc + "/") + tab); } catch (e) {}
  }
  /* the same tab opened again at the plain address, with nothing after "#" (the sign-in and other reloads that land on
     "/", a bookmark or the logo link): the person's choice or World, as on a fresh open, not Thailand. Inside a session a
     bare "#tab" is Thailand: that is how the country list writes it, so it is left alone */
  else if (!/[^#]/.test(location.hash || "")) try { history.replaceState(null, "", location.pathname + location.search + "#" + (function (c) { return c === "th" ? "" : c + "/"; })(startCc()) + "timeline"); } catch (e) {}
  /* the country on screen is the last country viewed, whichever start screen is set: Today saves it when it opens, but the Map
     start screen never opens Today, so without this a country picked there was forgotten at the next open. Saved once the
     page has loaded, after the first-run check in assets/osap-mycountries.js has looked for earlier OSAP keys */
  window.addEventListener("load", function () {
    var h = (location.hash || "").replace("#", "").split("/"), c = h.length > 1 && /^[a-z]{2,3}$/.test(h[0]) ? h[0] : /^[a-z][a-z0-9-]{1,30}$/.test(h[0] || "") ? "th" : "";
    if (c) try { localStorage.setItem("osap-last-cc", JSON.stringify(c)); } catch (e) {}
  });
  /* 4. Today opens first: ask now for the country's daily summary and story list, which Today shows at the top
        (assets/osap-daily.js, assets/osap-coverage.js load the same addresses), so they are here when Today is drawn instead
        of being asked for only then (about half a second on a phone, tests/speed_budget.mjs) */
  /* 5. While Today covers the app on a fresh open, the page behind it (the header and the map, timeline and panels, about 8,000
        elements) is not drawn (content-visibility: hidden), so the phone draws Today first; its sizes are still worked out
        when asked, so the map opens where it would have. It is drawn again a moment after Today is on screen, so the map is
        ready by the time it is opened (assets/osap-today.js), or at once when Today closes; never later than the page load
        when Today did not open, or 20 seconds (tests/speed_budget.mjs). OSAP_WHEN_MAP(fn) holds map-only work (Thailand's flood
        layers, index.html) until then; it runs fn at once when the map is not held. */
  try {
    if (sessionStorage.getItem("osap-today") === "1") {
      var hd = document.documentElement, hst = document.createElement("style");
      hst.textContent = "html.td-boot #map{visibility:hidden}";
      hd.appendChild(hst); hd.classList.add("td-boot");
      var later = [];
      var unboot = function () {
        if (!hd.classList.contains("td-boot")) return;
        hd.classList.remove("td-boot");
        try { window.dispatchEvent(new Event("resize")); } catch (e) {}
        later.splice(0).forEach(function (fn) { try { fn(); } catch (e) { setTimeout(function () { throw e; }); } });
      };
      window.OSAP_WHEN_MAP = function (fn) { if (hd.classList.contains("td-boot")) later.push(fn); else fn(); };
      window.OSAP_UNBOOT = unboot;
      window.addEventListener("load", function () { if (!(window.OSAP_TODAY && window.OSAP_TODAY.isOpen())) unboot(); });
      setTimeout(unboot, 20000);
    }
  } catch (e) {}
  try {
    if (sessionStorage.getItem("osap-today") === "1") {
      var hn = (location.hash || "").replace("#", "").split("/"), tcc = hn.length > 1 && /^[a-z]{2,3}$/.test(hn[0]) ? hn[0] : "th", tq = "?t=" + Math.floor(Date.now() / 6e5);
      /* (World has no daily summary) */
      (tcc === "ww" ? ["data/live/stories/"] : ["data/live/daily/", "data/live/stories/"]).forEach(function (d) {
        /* only files the signed-in plan opens (assets/osap-datagate.js): the daily summary is Full, the story list Mid */
        var u = d + tcc + ".js" + tq; if (window.OSAP_DATA && !window.OSAP_DATA.ok(u)) return;
        var l = document.createElement("link"); l.rel = "preload"; l.as = "script"; l.href = u; document.head.appendChild(l);
      });
    }
  } catch (e) {}
  /* the address's query with the remembered US state, when the start country is the person's own */
  function stq(mine) {
    var q = new URLSearchParams(location.search);
    if (mine) { q.delete("st"); if (mine === "us" && loc.st && /^[A-Z]{2}$/.test(loc.st)) q.set("st", loc.st); }
    return String(q) ? "?" + q : "";
  }

  function cover() {
    if (document.getElementById("osap-boot") || window.OSAP_BOOT) return;
    var st = document.createElement("style");
    st.textContent = "#osap-boot{position:fixed;inset:0;z-index:300000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:#000;color:#9fb3c8;font:13px/1.4 system-ui,-apple-system,sans-serif;transition:opacity .25s}" +
      "#osap-boot.gone{opacity:0;pointer-events:none}" +
      /* the logo stands still (owner 2026-12-18: the spin hesitated and looked cheap) */
      "#osap-boot img{width:min(46vw,220px);height:auto}";
    document.documentElement.appendChild(st);
    var d = document.createElement("div"), t = null;
    d.id = "osap-boot"; d.setAttribute("role", "status"); d.setAttribute("aria-label", "Loading AXIOM OSAP");
    d.innerHTML = '<img src="assets/logo-cover.webp" alt="AXIOM OSAP"><span>Loading…</span>';
    function done() {
      clearTimeout(t); d.classList.add("gone");
      setTimeout(function () { if (d.classList.contains("gone") && d.parentNode) d.parentNode.removeChild(d); }, 260);
    }
    function show(cc, label, name) {
      d.lastChild.textContent = (label || "Loading") + (name ? " " + name : "") + "…";
      d.classList.remove("gone");
      if (!d.parentNode) (document.body || document.documentElement).appendChild(d);
      clearTimeout(t); t = setTimeout(done, 15000);
    }
    document.documentElement.appendChild(d);
    t = setTimeout(done, 15000);
    window.OSAP_BOOT = { done: done, show: show };
  }
})();
