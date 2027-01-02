/* AXIOM OSAP updates itself (owner 2026-12-28: "the app needs to self update"; "it is not updating with the breaking news
   algorithm on other users devices"). Two things go out of date while OSAP stays open, and both used to need a close and reopen:
   1. The release. The browser was asked for a new one only when OSAP opened or came back on screen, and a page in use took it
      only when it was next put away, so a window left on screen kept an old release for as long as it stayed there.
      Now it is asked for every 10 minutes too, and the page moves to it by itself at the first moment nothing can be lost.
   2. The news. Its files are read once, as the page loads. Every 5 minutes this asks for the small breaking-stories file; when
      that is newer, and the country's own news file is newer too, Today gets the newest files and starts again.
   Never while something would be lost or interrupted: a dialog or report open, words typed, a drawing or a pick on the map,
   navigation, a download or export, sound or video (clear() below). Today waits for 2 minutes without a touch and stays on screen
   while it starts again (OSAP_BOOT.still, index.html). The map waits for 30, or for a minute out of sight (a phone stops OSAP there, so
   it happens on a computer), and opens where it was with the same map layers on. Coming back to OSAP is never itself a reason to start
   again on the map, and the wait counts from the return (owner 2026-12-31: "It opens-then goes back to loading"). Until then Today's Refresh button
   says what is waiting. Work that cannot be put back by itself (a tool's result, a filter, a layer kept to a folder's area; held()
   below) makes it wait for a tap on that button or on Update beside the map's data badge, for up to 8 hours without a touch.
   index.html's last script finds out that a new release has taken over and sends "osap-release". Changes another device
   made (assets/osap-sync.js) come in the same way, OSAP_UPDATE.waiting(). tests/self_update_smoke.mjs, tests/open_once_smoke.mjs */
(function () {
  "use strict";
  var W = window, D = document;
  if (W.OSAP_UPDATE || /[?&]watchscan=/.test(location.search)) return;
  var T = { tick: 15e3, release: 10 * 60e3, news: 5 * 60e3, first: 30e3, idle: 2 * 60e3, mapIdle: 30 * 60e3, unseen: 60e3, gap: 10 * 60e3, held: 8 * 3600e3, lag: 25 * 60e3 };
  Object.keys(W.OSAP_UPDATE_MS || {}).forEach(function (k) { T[k] = W.OSAP_UPDATE_MS[k]; });   /* shorter waits, for the tests */
  var KEEP = "osap-upd-place", TRIED = "osap-upd-tried";
  var release = !!W.OSAP_RELEASED, news = "", lastIn = Date.now(), hidAt = 0, backAt = 0, other = false, busyTill = 0, worked = false;
  var relAt = Date.now(), newsAt = Date.now() - T.news + T.first, typed = [];
  function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { return null; } }
  function stamp(s) { var t = Date.parse(String(s || "").replace(" ", "T").replace(/^(.{16})Z$/, "$1:00Z")); return isFinite(t) ? t : 0; }
  function today() { return !!(W.OSAP_TODAY && W.OSAP_TODAY.isOpen()); }

  /* ---------- would starting again lose or interrupt anything? ---------- */
  function seen(e) { return e.getClientRects().length > 0; }
  function any(sel, f) { return Array.prototype.some.call(D.querySelectorAll(sel), f || seen); }
  function clear() {
    var R = D.documentElement.classList, a = D.activeElement, m = D.getElementById("map");
    if (R.contains("nav-on") || R.contains("osap-busy") || (W.OSAP_OFFLINE && W.OSAP_OFFLINE.busy && W.OSAP_OFFLINE.busy())) return false;
    if (a && (a.isContentEditable || (a.tagName === "TEXTAREA" && a.value))) return false;
    if (any("[role=dialog],dialog[open],#thv,#ldv,#td-page,#wk,#pt-ed,#pt-snap,#dw-card,#meas-card,[aria-busy=true],.prg-prog")) return false;
    if (!today() && any(".leaflet-popup")) return false;
    typed = typed.filter(function (e) { return e.isConnected && (e.isContentEditable ? e.textContent : e.value); });
    if (typed.some(function (e) { return e.tagName === "TEXTAREA" || e.isContentEditable || seen(e); })) return false;
    if (any("audio,video", function (v) { return !v.paused && !v.ended && !v.muted; })) return false;
    return !(m && !today() && (/(^|[\s-])(drawing|editing|picking|wxpicking|measuring)(\s|$)/.test(m.className) || getComputedStyle(m).cursor === "crosshair"));
  }

  /* ---------- work on the map that starting again would lose without a trace ----------
     Map layers are put back (restore), data sets, My places and Layout are remembered by the page, and moving the map is kept.
     Anything else pressed or changed on the map side counts as work: only what is listed here does not. */
  var SAFE = "#today,#td-page,#plc,#deskl,#ml-ds,.leaflet-control-zoom,.mlh,.ohw,.osap-upd,header .brand," +
    ["today", "search", "datasets", "weather", "overlays", "layout", "full", "fold"].map(function (k) { return '[data-atk="' + k + '"]'; }).join();
  function work(e) {
    var t = e.target; if (worked || !e.isTrusted || today() || !t || !t.closest) return;
    if (e.type === "change") { if (!(t.type === "checkbox" && t.closest("label.mlrow,#plc,#deskl,#ml-ds")) && !t.closest("#today")) worked = true; return; }
    var b = t.closest("button,[role=button],a,summary"); if (b && !b.closest(SAFE)) worked = true;
  }
  D.addEventListener("click", work, true); D.addEventListener("change", work, true);
  function layersOn() { var P = W.OSAP_PLACES; try { return P && P.layers ? P.layers().filter(function (x) { return x.on; }).map(function (x) { return x.key; }) : []; } catch (e) { return []; } }
  /* a layer on from a My places folder: lit = the folder switches it on again itself after a load (assets/osap-places.js);
     scope = it shows only inside the folder's area, which switching it on from here would drop */
  function folders() { var P = W.OSAP_PLACES, s = {}; try { s = JSON.parse(localStorage.getItem(P.KEY) || "{}") || {}; } catch (e) { /* none */ } return { lit: s.lit || {}, scope: s.scope || {} }; }
  function held() {
    if (Date.now() - lastIn >= T.held) return false;
    if (worked) return true;
    var f = folders(); return layersOn().some(function (k) { return f.scope[k] && !f.lit[k]; });
  }

  /* ---------- starting again, in the same place ---------- */
  function keep() {
    var p = { at: Date.now(), hash: location.hash, ly: layersOn() }, t = D.getElementById("today"), m = W.__asapMap;
    if (today()) p.y = t ? t.scrollTop : 0;
    else if (m) try { var c = m.getCenter(); p.v = [c.lat, c.lng, m.getZoom()]; } catch (e) { /* no view yet */ }
    ss(KEEP, JSON.stringify(p));
  }
  function restore() {
    var p = null; try { p = JSON.parse(ss(KEEP) || "null"); } catch (e) { /* unreadable */ }
    ss(KEEP, null);
    if (!p || Date.now() - p.at > 120e3 || p.hash !== location.hash) return;
    layersBack(p.ly || [], 0);
    var t0 = lastIn, n = 0;
    (function go() {
      if (lastIn !== t0 || n++ > 40) return;   /* touched already: leave it to them */
      var t = D.getElementById("today");
      if (p.y > 0 && today() && t.scrollHeight - t.clientHeight >= p.y) { t.scrollTop = p.y; return; }
      if (p.v && !today() && W.__asapMap && D.readyState === "complete" && n > 4) { W.__asapMap.setView([p.v[0], p.v[1]], p.v[2], { animate: false }); return; }
      if (p.y || p.v) setTimeout(go, 250);
    })();
  }
  /* the layers that were on, each switched on once, as soon as its switch is on the page (some parts load late) */
  function layersBack(want, n) {
    if (!want.length || n > 40) return;
    var P = W.OSAP_PLACES, left = want;
    if (P && P.layers && P.setLayer && D.readyState === "complete") {
      var f = folders(), now = {}; P.layers().forEach(function (x) { now[x.key] = x; });
      left = want.filter(function (k) {
        if (f.lit[k] || f.scope[k]) return false;
        var x = now[k]; if (!x || x.off) return true;
        if (!x.on) try { P.setLayer(k, true); } catch (e) { /* the others still come back */ }
        return false;
      });
    }
    if (left.length) setTimeout(function () { layersBack(left, n + 1); }, 750);
  }
  function start(asked) {
    busyTill = Date.now() + 20e3;
    if (today() && D.visibilityState !== "hidden" && W.OSAP_REFRESH) {
      /* the newest files first, then the reload; asked again just before it, so a touch meanwhile stops it */
      var t0 = lastIn;
      W.OSAP_REFRESH(function () { var ok = asked || lastIn === t0 && today() && D.visibilityState !== "hidden" && clear(); if (!ok) busyTill = 0; return ok; });
      return;
    }
    keep();
    if (W.OSAP_BOOT && !W.OSAP_BOOT.still() && D.visibilityState !== "hidden") W.OSAP_BOOT.show();
    location.reload();
  }
  function apply() {
    var now = Date.now(), quiet = now - Math.max(lastIn, backAt), due = release || other, hidden = D.visibilityState === "hidden";
    if (!(due || news) || now < busyTill || navigator.onLine === false) return;
    var go = false;
    if (today()) go = hidden ? due : quiet >= T.idle && (due || now - (+ss("osap-refreshed") || 0) >= T.gap);
    else go = due && (hidden ? hidAt && now - hidAt >= T.unseen : quiet >= T.mapIdle);
    if (go && clear() && !held()) start();
    button();
  }

  /* Update, beside the map's data badge: there only while a release waits for a tap */
  var btn = null;
  function button() {
    var on = release && !today() && held();
    if (!btn) {
      if (!on) return;
      var b = D.getElementById("osap-health"); if (!b || !b.parentNode) return;
      btn = D.createElement("button"); btn.type = "button"; btn.className = "osap-upd"; btn.textContent = "Update";
      btn.title = "A new version of OSAP is ready. Map layers come back; close or save anything else first.";
      btn.style.cssText = "align-self:center;flex:none;font:inherit;font-size:12.5px;font-weight:700;min-height:28px;padding:3px 12px;border:0;border-radius:14px;background:#0b57d0;color:#fff;cursor:pointer";
      btn.addEventListener("click", function () { btn.disabled = true; btn.textContent = "Updating\u2026"; start(true); });
      b.parentNode.insertBefore(btn, b.nextSibling);
    }
    if (btn.hidden === on) btn.hidden = !on;
  }

  /* ---------- a new release ---------- */
  function askRelease() {
    relAt = Date.now();
    var sw = navigator.serviceWorker; if (!sw || !sw.getRegistration) return;
    sw.getRegistration().then(function (r) { if (r) { handOver(r); return r.update(); } }).catch(function () { /* asked again next time */ });
  }
  /* the browser can leave an installed release waiting until a page here loads another page: a tiny hidden frame does that
     (index.html does the same for one found as the page opens; tests/start_reload_smoke.mjs) */
  function handOver(r) {
    var w = r.waiting; if (!w || w.state !== "installed" || !D.body) return;
    var f = D.createElement("iframe"); f.setAttribute("aria-hidden", "true"); f.tabIndex = -1; f.title = "update check";
    f.style.cssText = "position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0;visibility:hidden";
    f.src = "assets/update-check.html?handover=1"; f.onload = function () { setTimeout(function () { f.remove(); }, 1000); };
    D.body.appendChild(f);
  }
  W.addEventListener("osap-release", function () { release = true; tell(); apply(); });

  /* ---------- newer news ---------- */
  function newsFile() {
    var s = D.querySelectorAll('script[src^="data/live/news/"]');
    for (var i = 0; i < s.length; i++) { var u = s[i].getAttribute("src").split("?")[0]; if (/^data\/live\/news\/[a-z]+\.js$/.test(u)) return u; }
    return "";
  }
  function asofOf(u) {
    return fetch(u + "?fresh=" + Date.now(), { cache: "no-store", credentials: "same-origin" })
      .then(function (r) { return r.ok && r.headers.get("x-osap-saved-copy") !== "1" ? r.text() : ""; })
      .then(function (t) { return (/"asof":\s*"([^"]+)"/.exec(t.slice(0, 400)) || [])[1] || ""; });
  }
  function askNews() {
    newsAt = Date.now();
    var u = newsFile(), have = W.ASAP_NEWS && W.ASAP_NEWS.asof, allowed = function (x) { return !W.OSAP_DATA || !W.OSAP_DATA.ok || W.OSAP_DATA.ok(x); };
    if (!u || !have || !today() || news || !allowed(u) || !allowed("data/live/breaking.js")) return Promise.resolve();
    return asofOf("data/live/breaking.js").then(function (s) {
      var shown = stamp(W.OSAP_BREAKING && W.OSAP_BREAKING.asof);
      if (!s || ss(TRIED) === have + "|" + s || !(shown ? stamp(s) > shown : false) && stamp(s) - stamp(have) <= T.lag) return;
      return asofOf(u).then(function (n) {
        if (!(stamp(n) > stamp(have))) return;   /* this country's file is not out yet: asked again at the next check */
        ss(TRIED, have + "|" + s); news = n; tell(); apply();   /* once for each pair, so a copy that will not load cannot loop */
      });
    }).catch(function () { /* no signal: asked again next time */ });
  }

  /* ---------- when ---------- */
  function tell() { if (today() && W.OSAP_TODAY.refresh) W.OSAP_TODAY.refresh(); }
  function tick() {
    var now = Date.now();
    if (D.visibilityState !== "hidden" && navigator.onLine !== false) {
      if (now - relAt >= T.release) askRelease();
      if (now - newsAt >= T.news) askNews();
    }
    apply();
  }
  ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "touchmove"].forEach(function (k) { W.addEventListener(k, function () { lastIn = Date.now(); }, { capture: true, passive: true }); });
  D.addEventListener("input", function (e) {
    var t = e.target; if (t && e.isTrusted && (t.isContentEditable || t.tagName === "TEXTAREA" || (t.tagName === "INPUT" && !/^(checkbox|radio|range|button)$/.test(t.type))) && typed.indexOf(t) < 0) typed.push(t);
  }, true);
  D.addEventListener("visibilitychange", function () {
    if (D.visibilityState === "hidden") { hidAt = Date.now(); apply(); return; }
    var gone = hidAt ? Date.now() - hidAt : 0; hidAt = 0; backAt = Date.now();
    if (gone >= 60e3) askNews();   /* index.html asks for a release on every return */
    apply();
  });
  W.addEventListener("online", function () { askRelease(); askNews(); });
  setInterval(tick, T.tick);
  restore();
  W.OSAP_UPDATE = {
    /* what Today's Refresh button says (assets/osap-today.js) */
    label: function () { return release ? "Update ready" : other ? "Show synced changes" : news ? "Show newer stories" : ""; },
    waiting: function () { other = true; tell(); },   /* another device's changes are saved here and show at the next start */
    keep: keep,   /* Refresh, whoever asked for it, starts again the same way (index.html, rvRefresh) */
    state: function () { return { release: release, news: news, clear: clear(), held: held() }; }
  };
})();
