/* AXIOM OSAP: hold to confirm, for actions that cannot be undone (Shane 2026-12-18, "Yes" to hold to confirm; the playful
   transitions on that list were left out on purpose: OSAP should feel calm and fast).
   - Any <button data-hold> (or data-hold="1500" for another time in ms, 300 to 5000) only acts after it is pressed and held
     until it fills (1 s by default). Let go early and the fill drains back and nothing happens. A plain tap or click does
     nothing but say "Hold the button until it fills".
   - It works with the button's own click handlers as they are: when the hold completes, the button gets one click that is let
     through; every other click on it is stopped here (capture on window), before any other handler sees it.
   - Mouse, pen and touch hold the same way; on a keyboard, hold Enter or Space. A click with no pointer and no key behind it
     (a screen reader's activate, or a script's button.click()) falls back to the browser's own confirm box with the button's
     data-hold-ask text, so nobody is locked out and nothing is erased without a yes.
   - ask(message, {go, detail}) is the hold version of confirm(): a small dialog with Cancel and a hold button; it returns a
     Promise of true (held) or false (Cancel, Escape, a tap outside).
   Used for: Erase this device and Sign out and erase (assets/osap-wipe.js), deleting a workspace (assets/osap-ws.js),
   forgetting the device's lock key (assets/osap-lock.js), removing a case member (assets/osap-cases.js) and deleting a review
   (assets/osap-reviews.js). If this file is missing (an old offline copy), a data-hold button is an ordinary button and the
   callers fall back to confirm(), as before.
   window.OSAP_HOLD {ask, MS} */
(function () {
  "use strict";
  var W = window, D = document, HOLD_MS = 1000, DRAIN = 3; /* the fill drains back three times faster than it fills */
  var now = function () { return W.performance && performance.now ? performance.now() : Date.now(); };
  var raf = W.requestAnimationFrame ? function (f) { return W.requestAnimationFrame(f); } : function (f) { return setTimeout(f, 16); };
  var cur = null; /* the hold in progress: {b, v (0..1), last, up (released), via ("ptr" or "key")} */

  function msOf(b) { var n = parseInt(b.getAttribute("data-hold"), 10); return n >= 300 && n <= 5000 ? n : HOLD_MS; }
  function setV(b, v) { b.style.setProperty("--hold", String(Math.round(v * 1000) / 1000)); }
  function holdBtn(t) { var b = t && t.closest ? t.closest("button[data-hold]") : null; return b && !b.disabled ? b : null; }

  /* one polite live region for the hint */
  var live = null;
  function say(t) {
    if (!D.body) return;
    if (!live) { live = D.createElement("div"); live.className = "hld-live"; live.setAttribute("role", "status"); live.setAttribute("aria-live", "polite"); D.body.appendChild(live); }
    live.textContent = ""; setTimeout(function () { if (live) live.textContent = t; }, 30);
  }
  /* a short hint under the button after a tap or an early release */
  var tip = null, tipT = 0;
  function hint(b) {
    var t = "Hold the button until it fills";
    say(t);
    if (!D.body || !b.isConnected) return;
    if (!tip) { tip = D.createElement("div"); tip.className = "hld-tip"; tip.setAttribute("aria-hidden", "true"); D.body.appendChild(tip); }
    var r = b.getBoundingClientRect();
    tip.textContent = t; tip.hidden = false;
    tip.style.left = Math.max(8, Math.min(W.innerWidth - 230, r.left + r.width / 2 - 110)) + "px";
    tip.style.top = (r.bottom + 6 + 32 > W.innerHeight ? r.top - 32 : r.bottom + 6) + "px";
    clearTimeout(tipT); tipT = setTimeout(function () { if (tip) tip.hidden = true; }, 1800);
  }

  function start(b, via) {
    if (cur && cur.b === b) { cur.up = false; cur.via = via; return; } /* pressed again while it drained: carry on from there */
    end();
    cur = { b: b, v: 0, last: now(), up: false, via: via };
    b.classList.add("hld-holding");
    if (tip) tip.hidden = true;
    raf(tick);
  }
  function tick() {
    var c = cur; if (!c) return;
    if (!c.b.isConnected || c.b.disabled) { end(); return; }
    var t = now(), dt = t - c.last, ms = msOf(c.b); c.last = t;
    c.v = c.up ? Math.max(0, c.v - dt / ms * DRAIN) : Math.min(1, c.v + dt / ms);
    setV(c.b, c.v);
    if (!c.up && c.v >= 1) { fire(c.b); return; }
    if (c.up && c.v <= 0) { end(); return; }
    raf(tick);
  }
  function release(b) {
    if (!cur || (b && cur.b !== b) || cur.up) return;
    cur.up = true;
    if (cur.v < 1) hint(cur.b);
  }
  function end() { if (!cur) return; var b = cur.b; cur = null; b.classList.remove("hld-holding"); setV(b, 0); }
  function fire(b) {
    cur = null; b.classList.remove("hld-holding"); b.classList.add("hld-held");
    setTimeout(function () { b.classList.remove("hld-held"); setV(b, 0); }, 600);
    pass(b);
  }
  function pass(b) { b.__hldOk = true; try { b.click(); } finally { b.__hldOk = false; } }

  /* capture on window: these run before any handler of the page, so a click that was not held never reaches them */
  W.addEventListener("pointerdown", function (e) {
    var b = holdBtn(e.target); if (!b || (e.pointerType === "mouse" && e.button !== 0)) return;
    start(b, "ptr");
  }, true);
  W.addEventListener("pointerup", function () { if (cur && cur.via === "ptr") release(); }, true);
  W.addEventListener("pointercancel", function () { if (cur && cur.via === "ptr") release(); }, true);
  W.addEventListener("pointerout", function (e) {
    if (cur && cur.via === "ptr" && !cur.up && e.target && cur.b.contains(e.target) && !(e.relatedTarget && cur.b.contains(e.relatedTarget))) release();
  }, true);
  W.addEventListener("contextmenu", function (e) { if (holdBtn(e.target)) e.preventDefault(); }, true); /* a long touch is the hold, not a menu */
  W.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var b = holdBtn(e.target); if (!b) return;
    e.preventDefault(); /* no click from the key itself */
    if (!e.repeat) start(b, "key");
  }, true);
  W.addEventListener("keyup", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var b = e.target && e.target.closest ? e.target.closest("button[data-hold]") : null; if (!b) return;
    e.preventDefault();
    if (cur && cur.b === b && cur.via === "key") release(b);
  }, true);
  W.addEventListener("focusout", function (e) { if (cur && cur.via === "key" && e.target === cur.b) release(); }, true);
  W.addEventListener("click", function (e) {
    var b = e.target && e.target.closest ? e.target.closest("button[data-hold]") : null;
    if (!b || b.__hldOk) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (b.disabled || e.detail !== 0 || cur) return; /* a pointer click: the hold decides, and release() already gave the hint */
    /* no pointer and no key behind it: a screen reader's activate or a script. Ask the browser's own way instead. */
    var q = b.getAttribute("data-hold-ask") || ("Confirm: " + (b.textContent || "").replace(/^\s*Hold to\s*/i, "").trim() + "?");
    if (W.confirm(q)) setTimeout(function () { pass(b); }, 0); /* after this click: a button ignores click() while its own click runs */
  }, true);

  /* ---------- ask(): the hold version of confirm() ---------- */
  var dlg = null, settle = null, back = null;
  function esc(x) { return String(x == null ? "" : x).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function ask(message, o) {
    o = o || {};
    if (!D.body) return Promise.resolve(W.confirm(message));
    if (settle) settle(false);
    if (!dlg) {
      dlg = D.createElement("div"); dlg.id = "hlddlg"; dlg.hidden = true;
      dlg.setAttribute("role", "alertdialog"); dlg.setAttribute("aria-modal", "true"); dlg.setAttribute("aria-labelledby", "hld-msg");
      D.body.appendChild(dlg);
      dlg.addEventListener("click", function (e) {
        if (e.target === dlg) return done(false);
        var k = e.target.closest && e.target.closest("[data-hld]"); if (!k) return;
        done(k.getAttribute("data-hld") === "go");
      });
      dlg.addEventListener("keydown", function (e) {
        if (e.key === "Escape") { e.stopPropagation(); done(false); return; }
        if (e.key === "Tab") { /* keep focus inside */
          var f = dlg.querySelectorAll("button"), a = f[0], z = f[f.length - 1];
          if (e.shiftKey && D.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && D.activeElement === z) { e.preventDefault(); a.focus(); }
        }
      });
    }
    var go = o.go || "Delete";
    dlg.innerHTML = '<div class="hld-card"><p id="hld-msg" class="hld-m">' + esc(message) + "</p>" +
      (o.detail ? '<p class="hld-d">' + esc(o.detail) + "</p>" : "") +
      '<p class="hld-d">This cannot be undone. Hold the red button until it fills.</p>' +
      '<div class="hld-b"><button type="button" data-hld="no">Cancel</button>' +
      '<button type="button" class="hld-go" data-hld="go" data-hold data-hold-ask="' + esc(message) + '">Hold to ' + esc(go.charAt(0).toLowerCase() + go.slice(1)) + "</button></div></div>";
    back = D.activeElement;
    dlg.hidden = false;
    dlg.querySelector('[data-hld="go"]').focus();
    return new Promise(function (ok) { settle = ok; });
  }
  function done(v) {
    if (!dlg || dlg.hidden) return;
    dlg.hidden = true;
    var s = settle; settle = null;
    if (back && back.isConnected && back.focus) try { back.focus(); } catch (e) { /* gone */ }
    back = null;
    if (s) s(!!v);
  }

  var css = D.createElement("style");
  css.textContent =
    "button[data-hold]{--hld-fill:rgba(0,0,0,.32);-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;touch-action:manipulation;" +
    "background-image:linear-gradient(90deg,var(--hld-fill) 0,var(--hld-fill) calc(var(--hold,0) * 100%),transparent calc(var(--hold,0) * 100%))!important;background-repeat:no-repeat!important}" +
    "button[data-hold].hld-held{--hld-fill:rgba(0,0,0,.42)}" +
    ".hld-live{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}" +
    ".hld-tip{position:fixed;z-index:2147483600;width:220px;box-sizing:border-box;text-align:center;font:600 12.5px/1.3 'IBM Plex Sans',system-ui,sans-serif;" +
    "background:#15202b;color:#fff;padding:6px 8px;border-radius:5px;box-shadow:0 3px 12px rgba(0,0,0,.3);pointer-events:none}.hld-tip[hidden]{display:none}" +
    "#hlddlg{position:fixed;inset:0;z-index:2147483500;background:rgba(10,14,20,.6);display:flex;align-items:center;justify-content:center;padding:16px;font:15px/1.45 'IBM Plex Sans',system-ui,sans-serif}" +
    "#hlddlg[hidden]{display:none}#hlddlg .hld-card{background:#fff;color:#15202b;max-width:420px;width:100%;border-radius:10px;padding:16px 18px 14px;box-shadow:0 10px 40px rgba(0,0,0,.4)}" +
    "#hlddlg .hld-m{margin:0 0 8px;font-weight:600;overflow-wrap:anywhere}#hlddlg .hld-d{margin:0 0 8px;color:#5b6673;font-size:13px}" +
    "#hlddlg .hld-b{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:12px}" +
    "#hlddlg button{font:inherit;font-weight:600;border-radius:6px;padding:10px 16px;min-height:44px;border:1px solid #c3ccd6;background:#f3f5f8;color:#15202b;cursor:pointer}" +
    "#hlddlg button.hld-go{background-color:#c92a2a;border-color:#c92a2a;color:#fff}" +
    "@media (prefers-color-scheme:dark){#hlddlg .hld-card{background:#1b2027;color:#e6ebf1}#hlddlg .hld-d{color:#9aa6b3}#hlddlg button{background-color:#262d36;border-color:#3a4450;color:#e6ebf1}#hlddlg button.hld-go{background-color:#c92a2a;border-color:#c92a2a;color:#fff}}";
  (D.head || D.documentElement).appendChild(css);

  W.OSAP_HOLD = { ask: ask, MS: HOLD_MS };
})();
