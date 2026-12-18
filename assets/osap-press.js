/* AXIOM OSAP: every button shows it was pressed, and work that waits on the network shows a bar (owner 2026-10-23: "make sure
   we have button feed back of some sort").
   - Pressed: buttons, tabs, map controls and menu rows take a tint of their own text colour while held (so it shows on
     every theme and never moves the layout). Phones only paint a held state when the page listens for touches, hence the empty listener.
   - Working: when a press starts a download that is still going after a moment, a thin bar runs along the top of the screen until
     every download it started has finished, or 20 s, whichever is sooner. Downloads nobody asked for (background refreshes, the
     hidden watch checks) never show it.
   - window.OSAP_BUSY(true/false): a feature's own long task can show the same bar. */
(function () {
  "use strict";
  var W = window, D = document, R = D.documentElement;
  if (W.OSAP_BUSY) return;
  var st = D.createElement("style");
  st.textContent =
    "button:not(:disabled):active,[role=button]:active,[role=tab]:active,[role=menuitem]:active,summary:active,.leaflet-bar a:active,.leaflet-control a:active" +
    /* tinted with the button's own text colour: darker on light themes, lighter on dark ones */
    "{box-shadow:inset 0 0 0 999px rgba(127,127,127,.25)!important;box-shadow:inset 0 0 0 999px color-mix(in srgb,currentColor 20%,transparent)!important;transition:none!important}" +
    "html.osap-busy::after{content:\"\";position:fixed;left:0;top:0;height:3px;width:40%;background:var(--accent,#1D5A86);z-index:2147483000;pointer-events:none;animation:osap-busy .9s linear infinite}" +
    "@keyframes osap-busy{from{transform:translateX(-100%)}to{transform:translateX(250%)}}" +
    "@media (prefers-reduced-motion:reduce){html.osap-busy::after{animation:none;width:100%;opacity:.6}}";
  (D.head || R).appendChild(st);
  D.addEventListener("touchstart", function () {}, { passive: true });

  /* the hidden watch-check copies are never seen */
  if (/[?&]watchscan=1(&|$)/.test(location.search)) { W.OSAP_BUSY = function () {}; return; }
  var own = 0, net = 0, show = 0, cap = 0, pressAt = -1e9;
  function draw() {
    var on = own > 0 || net > 0;
    clearTimeout(show);
    if (!on) { clearTimeout(cap); R.classList.remove("osap-busy"); return; }
    if (R.classList.contains("osap-busy")) return;
    /* quick answers never flash the bar */
    show = setTimeout(function () {
      R.classList.add("osap-busy");
      clearTimeout(cap); cap = setTimeout(function () { own = net = 0; draw(); }, 20000);
    }, 250);
  }
  W.OSAP_BUSY = function (on) { own = Math.max(0, own + (on ? 1 : -1)); draw(); };
  function pressed(e) {
    if (e.type === "keydown" && e.key !== "Enter" && e.key !== " ") return;
    var t = e.target; if (!t || !t.closest || !t.closest("button,[role=button],[role=tab],[role=menuitem],a,summary,select,input,label")) return;
    pressAt = Date.now();
  }
  D.addEventListener("click", pressed, true);
  D.addEventListener("keydown", pressed, true);
  D.addEventListener("change", pressed, true);
  var f0 = W.fetch;
  if (f0) W.fetch = function () {
    var p = f0.apply(this, arguments);
    if (Date.now() - pressAt > 1000) return p;
    net++; draw();
    var end = function () { net = Math.max(0, net - 1); draw(); };
    p.then(end, end);
    return p;
  };
})();

/* Button to progress (owner 2026-12-18, "Yes" to button to progress): a long job started by a button (an export, a report
   build) shows its progress in that button, not behind a spinner. OSAP_PROGRESS(button) returns {step, done, fail, reset}:
   the button is disabled, its label says the current stage, its fill shows how far the job has got, and done() shows "Done"
   briefly before the button turns back. The fill only moves when the caller says how far the job is, so it never runs ahead
   of the work; a stage of unknown length keeps the fill where it is. Each new stage is read out through one polite live
   region. OSAP_PROGRESS.flash(button, label) shows the finished state on a button drawn fresh after the job (panels that
   redraw). Used by the report builder's Export (assets/osap-rb.js) and the intelligence brief (assets/osap-intelbrief.js). */
(function () {
  "use strict";
  var W = window, D = document;
  if (W.OSAP_PROGRESS) return;
  var live = null;
  function say(t) {
    if (!D.body) return;
    if (!live) { live = D.createElement("div"); live.className = "prg-live"; live.setAttribute("role", "status"); live.setAttribute("aria-live", "polite"); D.body.appendChild(live); }
    live.textContent = ""; setTimeout(function () { if (live) live.textContent = t; }, 30);
  }
  function progress(b) {
    var orig = b.innerHTML, dis = b.disabled, w = b.offsetWidth, gone = false, T = 0, label = "";
    b.classList.add("prg-prog"); b.disabled = true; b.setAttribute("aria-busy", "true");
    if (w) b.style.minWidth = w + "px";
    function restore() {
      clearTimeout(T); gone = true;
      if (!b.isConnected) return;
      b.classList.remove("prg-prog", "prg-done"); b.removeAttribute("aria-busy"); b.style.removeProperty("--prog"); b.style.minWidth = "";
      b.innerHTML = orig; b.disabled = dis;
    }
    var c = {
      /* frac: 0..1, or null to keep the fill where it is (a stage of unknown length); label: what it is doing now */
      step: function (frac, text) {
        if (gone) return c;
        if (frac != null && isFinite(frac)) b.style.setProperty("--prog", String(Math.max(0, Math.min(1, frac))));
        if (text && text !== label) { label = text; b.textContent = text; say(text); }
        return c;
      },
      done: function (text, ms) {
        if (gone) return c;
        b.style.setProperty("--prog", "1"); b.classList.add("prg-done"); b.removeAttribute("aria-busy");
        b.textContent = text || "Done"; say(text || "Done");
        T = setTimeout(restore, ms || 1400);
        return c;
      },
      fail: function () { restore(); return c; },
      reset: function () { restore(); return c; }
    };
    return c;
  }
  function flash(b, text, ms) { if (b) progress(b).done(text, ms); }

  var css = D.createElement("style");
  css.textContent =
    "@property --prog{syntax:'<number>';inherits:false;initial-value:0}" +
    "button.prg-prog{--prg-fill:rgba(0,0,0,.2);transition:--prog .35s ease;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:progress!important;opacity:1!important;" +
    "background-image:linear-gradient(90deg,var(--prg-fill) 0,var(--prg-fill) calc(var(--prog,0) * 100%),transparent calc(var(--prog,0) * 100%))!important;background-repeat:no-repeat!important}" +
    "button.prg-prog.prg-done{cursor:default!important}" +
    ":root[data-map=dark] button.prg-prog,:root[data-map=grey] button.prg-prog{--prg-fill:rgba(255,255,255,.22)}" +
    "@media (prefers-reduced-motion:reduce){button.prg-prog{transition:none}}" +
    ".prg-live{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}";
  (D.head || D.documentElement).appendChild(css);
  progress.flash = flash;
  W.OSAP_PROGRESS = progress;
})();
