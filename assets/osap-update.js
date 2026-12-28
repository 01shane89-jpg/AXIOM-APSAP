/* AXIOM OSAP updates itself (owner 2026-12-28: "the app needs to self update"; "it is not updating with the breaking news
   algorithm on other users devices"). Two things go out of date while OSAP stays open, and both used to need a close and reopen:
   1. The release. The browser was asked for a new one only when OSAP opened or came back on screen, and a page in use took it
      only when it was next put away, so a window left on screen kept an old release for as long as it stayed there.
      Now it is asked for every 10 minutes too, and the page moves to it by itself at the first moment nothing can be lost.
   2. The news. Its files are read once, as the page loads. Every 5 minutes this asks for the small breaking-stories file; when
      that is newer, and the country's own news file is newer too, Today gets the newest files and starts again.
   Never while something would be lost or interrupted: a dialog or report open, words typed, a drawing or a pick on the map,
   navigation, a download or export, sound or video (clear() below). Today waits for 2 minutes without a touch; the map for 30, or
   for a return after 5 minutes away, and then opens where it was. Until then Today's Refresh button says what is waiting.
   index.html's last script finds out that a new release has taken over and sends "osap-release"; it still reloads at once on a
   fresh, untouched open. tests/self_update_smoke.mjs */
(function () {
  "use strict";
  var W = window, D = document;
  if (W.OSAP_UPDATE || /[?&]watchscan=/.test(location.search)) return;
  var T = { tick: 15e3, release: 10 * 60e3, news: 5 * 60e3, first: 30e3, idle: 2 * 60e3, mapIdle: 30 * 60e3, away: 5 * 60e3, gap: 10 * 60e3, lag: 25 * 60e3 };
  Object.keys(W.OSAP_UPDATE_MS || {}).forEach(function (k) { T[k] = W.OSAP_UPDATE_MS[k]; });   /* shorter waits, for the tests */
  var KEEP = "osap-upd-place", TRIED = "osap-upd-tried";
  var release = !!W.OSAP_RELEASED, news = "", lastIn = Date.now(), hidAt = 0, back = false, busyTill = 0;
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
    typed = typed.filter(function (e) { return e.isConnected && (e.isContentEditable ? e.textContent : e.value); });
    if (typed.some(function (e) { return e.tagName === "TEXTAREA" || e.isContentEditable || seen(e); })) return false;
    if (any("audio,video", function (v) { return !v.paused && !v.ended && !v.muted; })) return false;
    return !(m && !today() && (/(^|[\s-])(drawing|editing|picking|wxpicking|measuring)(\s|$)/.test(m.className) || getComputedStyle(m).cursor === "crosshair"));
  }

  /* ---------- starting again, in the same place ---------- */
  function keep() {
    var p = { at: Date.now(), hash: location.hash }, t = D.getElementById("today"), m = W.__asapMap;
    if (today()) p.y = t ? t.scrollTop : 0;
    else if (m) try { var c = m.getCenter(); p.v = [c.lat, c.lng, m.getZoom()]; } catch (e) { /* no view yet */ }
    ss(KEEP, JSON.stringify(p));
  }
  function restore() {
    var p = null; try { p = JSON.parse(ss(KEEP) || "null"); } catch (e) { /* unreadable */ }
    ss(KEEP, null);
    if (!p || Date.now() - p.at > 120e3 || p.hash !== location.hash) return;
    var t0 = lastIn, n = 0;
    (function go() {
      if (lastIn !== t0 || n++ > 40) return;   /* touched already: leave it to them */
      var t = D.getElementById("today");
      if (p.y > 0 && today() && t.scrollHeight - t.clientHeight >= p.y) { t.scrollTop = p.y; return; }
      if (p.v && !today() && W.__asapMap && D.readyState === "complete" && n > 4) { W.__asapMap.setView([p.v[0], p.v[1]], p.v[2], { animate: false }); return; }
      if (p.y || p.v) setTimeout(go, 250);
    })();
  }
  function start() {
    busyTill = Date.now() + 20e3;
    if (today() && D.visibilityState !== "hidden" && W.OSAP_REFRESH) {
      /* the newest files first, then the reload; asked again just before it, so a touch meanwhile stops it */
      var t0 = lastIn;
      W.OSAP_REFRESH(function () { var ok = lastIn === t0 && today() && D.visibilityState !== "hidden" && clear(); if (ok) keep(); else busyTill = 0; return ok; });
      return;
    }
    keep();
    if (W.OSAP_BOOT && D.visibilityState !== "hidden") W.OSAP_BOOT.show();
    location.reload();
  }
  function apply() {
    var now = Date.now(), quiet = now - lastIn, hidden = D.visibilityState === "hidden";
    if (!(release || news) || now < busyTill || navigator.onLine === false) return;
    var go = false;
    if (today()) go = hidden ? release : quiet >= T.idle && (release || now - (+ss("osap-refreshed") || 0) >= T.gap);
    else go = release && !hidden && (back || quiet >= T.mapIdle);
    if (go && clear()) start();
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
  ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "touchmove"].forEach(function (k) { W.addEventListener(k, function () { lastIn = Date.now(); back = false; }, { capture: true, passive: true }); });
  D.addEventListener("input", function (e) {
    var t = e.target; if (t && e.isTrusted && (t.isContentEditable || t.tagName === "TEXTAREA" || (t.tagName === "INPUT" && !/^(checkbox|radio|range|button)$/.test(t.type))) && typed.indexOf(t) < 0) typed.push(t);
  }, true);
  D.addEventListener("visibilitychange", function () {
    if (D.visibilityState === "hidden") { hidAt = Date.now(); apply(); return; }
    var gone = hidAt ? Date.now() - hidAt : 0; hidAt = 0; back = gone >= T.away;
    if (gone >= 60e3) askNews();   /* index.html asks for a release on every return */
    apply();
  });
  W.addEventListener("online", function () { askRelease(); askNews(); });
  setInterval(tick, T.tick);
  restore();
  W.OSAP_UPDATE = {
    /* what Today's Refresh button says (assets/osap-today.js) */
    label: function () { return release ? "Update ready" : news ? "Show newer stories" : ""; },
    state: function () { return { release: release, news: news, clear: clear() }; }
  };
})();
