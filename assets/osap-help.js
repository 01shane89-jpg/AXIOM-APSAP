/* AXIOM OSAP: the help chat (owner 2026-12-13: "add it. place the chatbox on the bottom right in the desk top view").
   - Answers how to find and use parts of OSAP, from the user guide only (netlify/functions/osap-help.mjs, tools/help_lib.mjs).
     It never answers about news or reporting, and locked features never come up.
   - Its buttons only open a guide section, ring a toolbar button, walk a feature (assets/osap-tips.js) or open the plans sheet.
     Nothing here presses a tool, changes a setting or reads or writes saved work. The only thing it keeps is whether the panel
     is minimized, on this device.
   - Desktop: a panel at the bottom right. If the layout gives it a slot (an element with id "osap-help-slot", under the info
     box), it fills that instead. Minimized, it is a round "?" in the top row of the screen in view (owner 2027-01-01: the floating
     Help button covered text). Phone: a round "?" in the list sheet's bar (owner
     2026-12-17: the floating ? sat on top of the Timeline and Reports cards), so it rides with the sheet and never covers it;
     with no sheet bar on screen (full-screen map) it floats beside the toolbar's foot. Either way it opens a sheet.
   - Off the Netlify site (no /api), or offline, it still offers the User guide.
   window.OSAP_HELP { open(), close(), minimize(), isOpen(), ask(q) } */
(function () {
  "use strict";
  var W = window, D = document;
  if (/[?&]watchscan=1(&|$)/.test(location.search) || W.OSAP_HELP) return;
  var API = "api/osap-help", KEY = "osap-help-min", MAXQ = 300;
  var root = null, log = null, input = null, sendBtn = null, busy = false, inSlot = false, lastFocus = null, barq = null, topq = null;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function phone() { return D.documentElement.classList.contains("phone") || (W.matchMedia && W.matchMedia("(max-width: 767px)").matches); }
  function minimized() { try { return localStorage.getItem(KEY) === "1"; } catch (e) { return false; } }
  function setMin(v) { try { localStorage.setItem(KEY, v ? "1" : "0"); } catch (e) {} }

  /* ---------- the panel ---------- */
  function build() {
    style();
    root = D.createElement("section"); root.id = "helpchat"; root.setAttribute("aria-label", "Help");
    root.innerHTML =
      '<button type="button" class="hc-fab" aria-label="Open help" aria-expanded="false" aria-controls="hc-panel"><span class="hc-q" aria-hidden="true">?</span><span class="hc-fabt">Help</span></button>' +
      '<div class="hc-panel" id="hc-panel" role="dialog" aria-labelledby="hc-h">' +
        '<div class="hc-head"><h2 id="hc-h">Help</h2>' +
          '<button type="button" class="hc-min" aria-label="Minimize help" title="Minimize">&minus;</button></div>' +
        '<div class="hc-log" role="log" aria-live="polite" aria-relevant="additions">' +
          '<div class="hc-a hc-intro"><p>Ask how to find or use anything in OSAP.</p>' +
          '<div class="hc-sugg">' + ["How do I save a place?", "How do I get offline maps?", "Where are the weather warnings?"].map(function (s) {
            return '<button type="button" class="hc-s">' + esc(s) + "</button>"; }).join("") + "</div></div>" +
        "</div>" +
        '<form class="hc-form" autocomplete="off"><label class="hc-vh" for="hc-in">Your question</label>' +
          '<input id="hc-in" class="hc-in" type="text" maxlength="' + MAXQ + '" placeholder="Ask a question" enterkeyhint="send">' +
          '<button type="submit" class="hc-send">Ask</button></form>' +
      "</div>";
    log = root.querySelector(".hc-log"); input = root.querySelector(".hc-in"); sendBtn = root.querySelector(".hc-send");
    root.querySelector(".hc-fab").addEventListener("click", function () { open(); });
    root.querySelector(".hc-min").addEventListener("click", function () { minimize(); });
    root.querySelector(".hc-form").addEventListener("submit", function (e) { e.preventDefault(); ask(input.value); });
    root.addEventListener("click", function (e) {
      var s = e.target.closest && e.target.closest(".hc-s"); if (s) { ask(s.textContent); return; }
      var b = e.target.closest && e.target.closest("[data-hk]"); if (b) act(b.getAttribute("data-hk"), b.getAttribute("data-hid"));
    });
    root.addEventListener("keydown", function (e) { if (e.key === "Escape" && root.classList.contains("open")) { e.stopPropagation(); minimize(); } });
    place();
    var mq = W.matchMedia && W.matchMedia("(max-width: 767px)");
    if (mq && mq.addEventListener) mq.addEventListener("change", place);
    W.addEventListener("resize", dock);
    var tb = D.getElementById("atk-tools");
    if (tb && W.ResizeObserver) new ResizeObserver(dock).observe(tb);
    /* the layout may add its slot after this script runs (the desktop column is built later): move in when it appears;
       the phone sheet's bar is built later too */
    if (W.MutationObserver) {
      new MutationObserver(function () {
        if (!inSlot && D.getElementById("osap-help-slot")) place();
        else if (root.classList.contains("onphone")) { if (!(barq && barq.isConnected) && D.getElementById("rail-handle")) dock(); }
        else if (!inSlot) { var h = deskHost(); if (h && !(topq && topq.parentNode === h)) dock(); }
      }).observe(D.body, { childList: true, subtree: true });
      /* html.mapfull hides the sheet bar; html.phone may be set after this runs */
      new MutationObserver(dock).observe(D.documentElement, { attributes: true, attributeFilter: ["class"] });
    }
  }
  function place() {
    var slot = !phone() && D.getElementById("osap-help-slot");
    inSlot = !!slot;
    (slot || D.body).appendChild(root);
    root.classList.toggle("inslot", inSlot);
    root.classList.toggle("onphone", phone());
    /* in the layout's slot it starts open (it has its own room); floating over the map or on a phone it starts as the button */
    show(inSlot ? !minimized() : root.classList.contains("open") && !phone());
    dock();
  }
  /* phone: the ? sits in the list sheet's bar, left of its arrow, so it moves with the sheet and never lies over the list.
     With no bar on screen it floats just left of the toolbar's foot, covering neither the toolbar nor the Legend. */
  function barButton() {
    if (barq) return barq;
    barq = D.createElement("button"); barq.type = "button"; barq.id = "hc-barq";
    barq.setAttribute("aria-label", "Open help"); barq.setAttribute("aria-controls", "hc-panel"); barq.setAttribute("aria-expanded", "false");
    barq.innerHTML = '<span aria-hidden="true">?</span>';
    /* the bar drags the sheet from pointerdown and captures the pointer: keep the press on this button */
    barq.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    barq.addEventListener("click", function (e) { e.stopPropagation(); open(); });
    return barq;
  }
  /* computer: the ? sits in the row of buttons at the top of whatever is on screen (owner 2027-01-01: "the help buton is covering
     text"), so it never lies over the map credits, a list, a story or a report. It is one button that moves: a report's own bar,
     Today's top row, the readout strip when the map is full screen, else the page header beside Settings. This runs on every
     page change, so it reads classes only and never measures. */
  function deskHost() {
    var c = D.documentElement.classList;
    return c.contains("briefing") ? D.querySelector("#brief .bbar") : c.contains("td-on") ? D.querySelector("#today .tdtop") :
      c.contains("mapfull") ? D.getElementById("atk-bar") : D.querySelector("header");
  }
  function topButton() {
    if (topq) return topq;
    topq = D.createElement("button"); topq.type = "button"; topq.id = "hc-topq"; topq.className = "noprint"; topq.title = "Help: how to find or use anything in OSAP";
    topq.setAttribute("aria-label", "Open help"); topq.setAttribute("aria-controls", "hc-panel"); topq.setAttribute("aria-expanded", String(root.classList.contains("open")));
    topq.innerHTML = '<span aria-hidden="true">?</span>';
    topq.addEventListener("click", function () { if (root.classList.contains("open")) minimize(); else open(); });
    return topq;
  }
  function dockTop(h) {
    if (!h) { if (topq && topq.parentNode) topq.parentNode.removeChild(topq); return; }
    if (topq && topq.parentNode === h) return;
    var a = D.getElementById("tidy-acct"), g = D.getElementById("tidy-set");
    a = a && a.parentNode === h ? a : g && g.parentNode === h ? g : null;
    h.insertBefore(topButton(), a ? a.nextSibling : null);
  }
  function dock() {
    if (!root) return;
    var ph = root.classList.contains("onphone"), top = !ph && !inSlot ? deskHost() : null;
    dockTop(top); root.classList.toggle("intop", !!top);
    var h = ph && D.getElementById("rail-handle");
    var inBar = !!h && getComputedStyle(h).display !== "none";
    if (inBar) { var b = barButton(), chev = h.querySelector(".chev"); if (b.parentNode !== h) h.insertBefore(b, chev || null); }
    else if (barq && barq.parentNode) barq.parentNode.removeChild(barq);
    root.classList.toggle("inbar", inBar);
    if (!ph || inBar) { root.style.right = ""; root.style.bottom = ""; return; }
    var t = D.getElementById("atk-tools"), r = t && t.getBoundingClientRect();
    if (!r || !r.width) { root.style.right = ""; root.style.bottom = ""; return; }
    root.style.right = Math.max(8, Math.round(W.innerWidth - r.left + 8)) + "px";
    root.style.bottom = Math.max(8, Math.round(W.innerHeight - r.bottom)) + "px";
  }
  function show(on) {
    root.classList.toggle("open", !!on);
    root.querySelector(".hc-fab").setAttribute("aria-expanded", on ? "true" : "false");
    if (barq) barq.setAttribute("aria-expanded", on ? "true" : "false");
    if (topq) topq.setAttribute("aria-expanded", on ? "true" : "false");
    D.documentElement.classList.toggle("help-open", !!on);
  }
  function open() {
    if (!root) build();
    lastFocus = D.activeElement;
    show(true); setMin(false);
    try { input.focus({ preventScroll: true }); } catch (e) {}
  }
  function minimize() {
    if (!root) return;
    show(false); setMin(true);
    var f = topq && topq.isConnected ? topq : barq && barq.isConnected ? barq : root.querySelector(".hc-fab");
    try { (lastFocus && lastFocus.focus && D.body.contains(lastFocus) ? lastFocus : f).focus({ preventScroll: true }); } catch (e) {}
  }

  /* ---------- asking ---------- */
  function add(html, cls) {
    var d = D.createElement("div"); d.className = cls; d.innerHTML = html; log.appendChild(d);
    log.scrollTop = log.scrollHeight; return d;
  }
  function token() { var T = W.OSAP_TIER; return T && T.token && T.signedIn && T.signedIn() ? T.token().catch(function () { return null; }) : Promise.resolve(null); }
  function ask(q) {
    q = String(q || "").replace(/\s+/g, " ").trim().slice(0, MAXQ);
    if (busy || q.length < 3) { if (q.length && q.length < 3) input.focus(); return; }
    if (!root.classList.contains("open")) open();
    busy = true; sendBtn.disabled = true; input.value = "";
    var intro = log.querySelector(".hc-sugg"); if (intro) intro.remove();
    add("<p>" + esc(q) + "</p>", "hc-u");
    var wait = add('<p class="hc-wait" aria-label="Looking">Looking<span class="hc-dots" aria-hidden="true"></span></p>', "hc-a hc-pending");
    log.setAttribute("aria-busy", "true");
    var done = function (html) { log.removeAttribute("aria-busy"); wait.classList.remove("hc-pending"); wait.innerHTML = html; log.scrollTop = log.scrollHeight; busy = false; sendBtn.disabled = false; };
    if (W.navigator && navigator.onLine === false) { done(offline()); return; }
    token().then(function (tok) {
      var h = { "content-type": "application/json" }; if (tok) h.authorization = "Bearer " + tok;
      return fetch(API, { method: "POST", headers: h, body: JSON.stringify({ q: q }), cache: "no-store" });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (o) { o._status = r.status; return o; });
    }).then(function (o) {
      if (o._status === 404 || o._status === 405) return done(offline(true));
      if (o.error) return done("<p>" + esc(o.error) + "</p>" + buttons([{ k: "guide", id: "", label: "Open the User guide" }]));
      done(answer(o));
    }).catch(function () { done(offline()); });
  }
  function answer(o) {
    var h = '<p class="hc-by"><b>OSAP help</b> <span>' + esc(o.mode === "ai" ? "AI generated" : "From the user guide") + "</span></p>";
    if (!(o.mode === "guide" && o.extracts && o.extracts.length)) h += "<p>" + esc(o.text || "") + "</p>";
    if (o.extracts && o.extracts.length) h += o.extracts.map(function (x) { return '<div class="hc-x"><b>' + esc(x.title) + "</b><p>" + esc(x.text) + "</p></div>"; }).join("");
    var bs = (o.buttons || []).filter(function (b) { return b && works(b); });
    if (!o.answered && !bs.length) bs = [{ k: "guide", id: "", label: "Open the User guide" }];
    return h + buttons(bs);
  }
  /* a button is shown only when it can do its job on this screen (no button that does nothing) */
  function works(b) {
    var Tp = W.OSAP_TIPS;
    if (b.k === "guide") return !!W.OSAP_GUIDE;
    if (b.k === "plans") return !!(W.OSAP_TIER && W.OSAP_TIER.open && W.OSAP_TIER.on && W.OSAP_TIER.on());
    if (b.k === "walk") return !!(Tp && Tp.hasWalk && Tp.hasWalk(b.id));
    if (b.k === "tool") return !!(Tp && Tp.spot) && (b.id === "Settings" ? !!D.getElementById("tidy-set") :
      [].some.call(D.querySelectorAll("#atk-tools button[aria-label]"), function (x) { return x.getAttribute("aria-label") === b.id; }));
    return false;
  }
  function buttons(list) {
    if (!list.length) return "";
    return '<div class="hc-btns">' + list.map(function (b) {
      return '<button type="button" class="hc-b" data-hk="' + esc(b.k) + '" data-hid="' + esc(b.id || "") + '">' + esc(b.label) + "</button>";
    }).join("") + "</div>";
  }
  function offline(noApi) {
    return "<p>" + (noApi ? "Help answers aren't available on this copy of OSAP." : "Help needs a connection. The User guide works offline.") + "</p>" +
      buttons([{ k: "guide", id: "", label: "Open the User guide" }]);
  }

  /* ---------- the buttons: open and point, never press or change ---------- */
  function act(k, id) {
    var Tp = W.OSAP_TIPS;
    if (phone()) minimize();
    if (k === "guide") { if (W.OSAP_GUIDE) W.OSAP_GUIDE.open(id || undefined); return; }
    if (k === "plans") { if (W.OSAP_TIER && W.OSAP_TIER.open) W.OSAP_TIER.open(); return; }
    if (k === "walk") { if (Tp && Tp.hasWalk && Tp.hasWalk(id)) Tp.walk(id); return; }
    if (k === "tool" && Tp && Tp.spot) {
      var step = id === "Settings" ? { sel: "#tidy-set", t: "The gear opens <b>Settings</b>." } : { tool: id, t: "This is <b>" + esc(id) + "</b>. Tap it when you're ready." };
      Tp.spot([step]);
    }
  }

  function style() {
    if (D.getElementById("helpchat-css")) return;
    var s = D.createElement("style"); s.id = "helpchat-css";
    s.textContent =
      "#helpchat{--hc-w:min(380px,calc(100vw - 32px));font-size:14px;line-height:1.45;color:var(--ink,#1A2129)}" +
      "#helpchat:not(.inslot){position:fixed;z-index:5000;right:16px;bottom:max(36px,calc(env(safe-area-inset-bottom) + 28px))}" +
      "#helpchat.inslot{display:flex;flex-direction:column;height:100%;min-height:0}" +
      "#helpchat .hc-fab{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 16px 0 6px;border:1px solid var(--line,#C9D1DA);border-radius:999px;" +
      "background:var(--surface,#fff);color:var(--ink,#1A2129);font:inherit;font-weight:600;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.18)}" +
      "#helpchat .hc-q{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:50%;background:var(--accent,#1D5A86);color:var(--on-accent,#fff);font-size:18px;font-weight:700}" +
      "#helpchat.open .hc-fab{display:none}#helpchat:not(.open) .hc-panel{display:none}" +
      "#helpchat .hc-panel{display:flex;flex-direction:column;width:var(--hc-w);height:min(460px,calc(100vh - 180px));box-sizing:border-box;background:var(--surface,#fff);" +
      "border:1px solid var(--line,#C9D1DA);border-radius:12px;box-shadow:0 6px 24px rgba(0,0,0,.22);overflow:hidden}" +
      "#helpchat.inslot .hc-panel{width:auto;height:100%;box-shadow:none}" +
      "#helpchat .hc-head{display:flex;align-items:center;gap:8px;padding:6px 6px 6px 14px;border-bottom:1px solid var(--line,#C9D1DA)}" +
      "#helpchat .hc-head h2{margin:0;font-size:16px}" +
      "#helpchat .hc-min{margin-left:auto;min-width:44px;min-height:44px;border:0;background:none;color:inherit;font-size:22px;line-height:1;cursor:pointer;border-radius:8px}" +
      "#helpchat .hc-min:hover,#helpchat .hc-min:focus-visible{background:var(--surface2,#E7EBF0)}" +
      "#helpchat .hc-log{flex:1;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch;padding:10px 12px;display:flex;flex-direction:column;gap:8px}" +
      "#helpchat .hc-log p{margin:0}#helpchat .hc-log p+p{margin-top:6px}" +
      "#helpchat .hc-u{align-self:flex-end;max-width:85%;padding:8px 12px;border-radius:12px 12px 4px 12px;background:var(--surface2,#E7EBF0)}" +
      "#helpchat .hc-a{max-width:94%;padding:8px 12px;border-radius:12px 12px 12px 4px;background:var(--accent-soft,#E3EEF5)}" +
      "#helpchat .hc-intro{background:none;padding:2px 0;color:var(--muted,#56626F);max-width:100%}" +
      "#helpchat .hc-by{font-size:12px;margin-bottom:2px!important}#helpchat .hc-by b{color:var(--accent,#1D5A86)}#helpchat .hc-by span{color:var(--muted,#56626F)}" +
      "#helpchat .hc-wait{color:var(--muted,#56626F)}" +
      "#helpchat .hc-dots::after{content:'';animation:hcdots 1.2s steps(4,end) infinite}@keyframes hcdots{0%{content:''}25%{content:'.'}50%{content:'..'}75%{content:'...'}}" +
      "@media (prefers-reduced-motion:reduce){#helpchat .hc-dots::after{animation:none;content:'...'}}" +
      "#helpchat .hc-x{margin-top:6px;padding-left:8px;border-left:3px solid var(--accent,#1D5A86)}#helpchat .hc-x b{font-size:13px}#helpchat .hc-x p{font-size:13px}" +
      "#helpchat .hc-sugg,#helpchat .hc-btns{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}" +
      "#helpchat .hc-s,#helpchat .hc-b{min-height:36px;padding:0 12px;border:1px solid var(--accent,#1D5A86);border-radius:999px;background:var(--surface,#fff);" +
      "color:var(--accent,#1D5A86);font:inherit;font-size:13px;font-weight:600;cursor:pointer;text-align:left}" +
      "#helpchat .hc-s:hover,#helpchat .hc-b:hover{background:var(--accent-soft,#D6E3EE)}" +
      "#helpchat .hc-form{display:flex;gap:8px;padding:8px 10px 10px;border-top:1px solid var(--line,#C9D1DA)}" +
      "#helpchat .hc-in{flex:1;min-width:0;min-height:44px;padding:0 12px;border:1px solid var(--line,#C9D1DA);border-radius:8px;background:var(--surface,#fff);color:inherit;font:inherit;font-size:16px}" +
      "#helpchat .hc-send{min-width:64px;min-height:44px;border:0;border-radius:8px;background:var(--accent,#1D5A86);color:var(--on-accent,#fff);font:inherit;font-weight:600;cursor:pointer}" +
      "#helpchat .hc-send:disabled{opacity:.6;cursor:default}" +
      "#helpchat .hc-vh{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}" +
      "#helpchat button:focus-visible,#helpchat .hc-in:focus-visible{outline:3px solid var(--accent,#1D5A86);outline-offset:2px}" +
      "@media (pointer:coarse){#helpchat .hc-s,#helpchat .hc-b{min-height:44px}}" +
      /* phone: the round ? button above the list sheet's bar, and a sheet from the bottom */
      "#helpchat.onphone{right:72px;bottom:134px}" +
      "#helpchat.onphone .hc-fab{width:48px;height:48px;padding:0;justify-content:center}#helpchat.onphone .hc-fabt{display:none}" +
      "#helpchat.onphone.open{left:0;right:0!important;bottom:0!important;z-index:100002}" +
      /* in the sheet's bar: the floating button goes, the bar's own ? stands in (44 px to tap, 32 px to see) */
      "#helpchat.inbar:not(.open){display:none}" +
      "#hc-barq{flex:none;display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;margin:0 2px 0 6px;padding:0;border:0;background:none;cursor:pointer;border-radius:50%;touch-action:manipulation;-webkit-tap-highlight-color:transparent}#hc-barq:hover,#hc-barq:active{background:none}" +
      "#hc-barq span{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:50%;background:var(--accent,#1D5A86);color:var(--on-accent,#fff);font-size:18px;font-weight:700;line-height:1}" +
      "#hc-barq:focus-visible{outline:3px solid var(--accent,#1D5A86);outline-offset:2px}" +
      "html.guide-open #hc-barq{visibility:hidden}" +
      /* computer: the floating button goes, the ? in the top row (or the full-screen map's readout strip) stands in */
      "#helpchat.intop:not(.open){display:none}" +
      "#hc-topq{flex:none;display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;margin:0;padding:0;border:0;background:none;cursor:pointer;border-radius:50%}" +
      "#hc-topq span{flex:none;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;background:var(--accent,#1D5A86);color:var(--on-accent,#fff);font-size:17px;font-weight:700;line-height:1;font-family:inherit}" +
      "#hc-topq:hover span{filter:brightness(1.15)}#hc-topq:focus-visible{outline:3px solid var(--accent,#1D5A86);outline-offset:1px}" +
      "#atk-bar #hc-topq{width:28px;height:28px;padding:0;border:0}#atk-bar #hc-topq span{width:22px;height:22px;font-size:14px}" +
      "html.guide-open #hc-topq{visibility:hidden}" +
      "#helpchat.onphone .hc-panel{width:100%;height:min(78vh,620px);border-radius:14px 14px 0 0;padding-bottom:env(safe-area-inset-bottom)}" +
      "html.guide-open #helpchat:not(.inslot){display:none}" +
      "@media print{#helpchat{display:none!important}}";
    D.head.appendChild(s);
  }

  function start() { if (!root) build(); }
  if (D.readyState === "loading") D.addEventListener("DOMContentLoaded", start); else start();
  W.OSAP_HELP = { open: open, close: minimize, minimize: minimize, isOpen: function () { return !!root && root.classList.contains("open"); }, ask: function (q) { if (!root) build(); ask(q); } };
})();
