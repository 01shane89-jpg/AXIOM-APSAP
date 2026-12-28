/* AXIOM OSAP: Settings > Staying hidden online (owner 2026-10-20, for users who must stay digitally secure: "Do all of it").
   Plain guidance on hiding who and where you are while using OSAP, and one check: where OSAP's own server sees this device
   connecting from (netlify/edge-functions/osap-seen-from.js, the address and place every website already sees). If that is
   where the person really is, their connection is not hidden. No outside "what is my IP" service is asked, and the answer
   is shown only here, never kept.
   The tips name what OSAP itself offers (Protected mode, Erase this device, location off) and what only the device can do
   (a VPN or Tor Browser, a separate browser, a screen lock). They make no promise: a VPN provider sees what the network did.
   "How OSAP protects your identity" (owner 2026-12-23), the same window with a second view, opened from Settings > Location and
   privacy: what is protected from the start, what Protected mode adds (with its state and a Turn on button), what OSAP keeps
   about an account, and what it cannot hide. People may rely on it for their safety, so every line must match the code and
   privacy.html: change all three together, and never add a promise here that they do not carry.
   window.OSAP_SAFETY {open, identity, close, check} */
(function () {
  "use strict";
  var W = window, D = document;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  var CSS = "#safedlg{position:fixed;inset:0;z-index:100000;background:rgba(10,14,20,.6);display:flex;align-items:center;justify-content:center;padding:16px}" +
    "#safedlg[hidden]{display:none}#safedlg .sp{background:#fff;color:#15202b;max-width:560px;width:100%;max-height:calc(100vh - 32px);overflow:auto;border-radius:10px;padding:16px 18px;box-shadow:0 10px 40px rgba(0,0,0,.35);font:14px/1.45 'IBM Plex Sans',system-ui,sans-serif;box-sizing:border-box}" +
    "#safedlg ul{margin:0 0 8px;padding-left:20px}#safedlg a{color:#1a5fb4}#safedlg button.pri{background:#1f6feb;border-color:#1f6feb;color:#fff}" +
    "#safedlg h2{margin:0 0 6px;font-size:18px}#safedlg h3{margin:14px 0 4px;font-size:14px}#safedlg p,#safedlg ol{margin:0 0 8px}#safedlg ol{padding-left:20px}#safedlg li{margin:0 0 4px}" +
    "#safedlg .sn{color:#5b6673;font-size:12.5px}#safedlg .sbox{border:1px solid #d5dbe3;border-radius:8px;padding:10px;margin:6px 0 4px}#safedlg .sbad{color:#c92a2a;font-weight:600}#safedlg .sok{color:#1f8a4c;font-weight:600}" +
    "#safedlg button{font:inherit;font-weight:600;border-radius:6px;padding:8px 14px;border:1px solid #c3ccd6;background:#f3f5f8;color:#15202b;cursor:pointer;min-height:40px}" +
    "#safedlg .sb{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:10px}" +
    "@media (prefers-color-scheme:dark){#safedlg .sp{background:#1b2027;color:#e6ebf1}#safedlg .sn{color:#9aa6b3}#safedlg .sbox{border-color:#333c47}#safedlg button{background:#262d36;border-color:#3a4450;color:#e6ebf1}#safedlg a{color:#8ab4f8}#safedlg button.pri{background:#1f6feb;border-color:#1f6feb;color:#fff}#safedlg .sbad{color:#ff8787}#safedlg .sok{color:#69db7c}}";
  var st = D.createElement("style"); st.textContent = CSS; D.head.appendChild(st);

  var box = null, view = "tips", R = { busy: false, got: null, err: "" };
  function protectOn() { return !!(W.OSAP_PROTECT && W.OSAP_PROTECT.on()); }
  function locOn() { return !!(W.OSAP_LOC && W.OSAP_LOC.on && W.OSAP_LOC.on()); }
  function checkHtml() {
    if (R.busy) return "<p>Asking OSAP's server…</p>";
    if (R.err) return '<p class="sn">' + esc(R.err) + "</p>";
    if (!R.got) return '<p class="sn">Shows the address and place that OSAP\'s server, and so every website and service this device talks to, sees for this connection.</p>';
    var g = R.got, where = [g.city, g.region, g.countryName || g.country].filter(Boolean).join(", ");
    return "<p>OSAP's server sees this device connecting from <b>" + esc(where || "an unknown place") + "</b>" + (g.ip ? ", address <b>" + esc(g.ip) + "</b>" : "") + ".</p>" +
      '<p class="sbad">If that is where you really are, your connection is not hidden.</p>' +
      '<p class="sok">If it shows another country (your VPN\'s or a Tor exit), your address and place are hidden from the sites you visit.</p>';
  }
  function identityHtml() {
    var on = protectOn();
    return '<h2 id="safe-h" tabindex="-1" style="outline:none">How OSAP protects your identity</h2>' +
      "<p>OSAP asks for little, keeps your work on your device, and can stand between you and the services it uses. It cannot make you anonymous. This is what it does and does not do.</p>" +
      "<h3>From the start</h3><ul>" +
      "<li><b>An email is all you give.</b> An account is an email and a password. OSAP does not ask for your name, phone number or employer to open one.</li>" +
      "<li><b>Your work stays on your device.</b> Saved points, photos, areas, routes, notes and plans are not sent to OSAP unless you turn on a feature that shares them, such as team cases, team alert areas, push alerts or sync. If you sync, signing in with your password on a new device can turn sync on there and bring your synced work.</li>" +
      "<li><b>No ads and no trackers.</b> OSAP counts how often each feature is used, without recording who used it.</li>" +
      "<li><b>Your exact position is not sent to OSAP.</b> Use my location works out your country on this device. The map then opens where you are, so the map services see that area unless Protected mode is on.</li>" +
      "<li><b>News pictures come through OSAP's server</b>, so an outlet does not see you until you open its story.</li>" +
      "<li><b>A warning before higher-risk sites.</b> OSAP stops you before a link to a site in China, Russia, Iran, North Korea, Belarus or Syria that it recognizes, and offers an archived copy instead.</li></ul>" +
      '<h3>What Protected mode adds</h3><div class="sbox"><p>On this device, Protected mode is <b class="' + (on ? 'sok">on' : 'sbad">off') + "</b>." +
      (on ? " You can turn it off in Settings.</p>" : " Until you turn it on, the map, weather, search and routing services see this device's internet address and the area or words you ask for.</p>" +
        '<div class="sb"><button type="button" class="pri" data-safe="protect">Turn on Protected mode</button></div><p class="sn" style="margin-top:8px">OSAP reloads. Traffic cameras, sync and the AI download stop working while it is on. Push alerts to this device stop, and you set them up again if you turn it off.</p>') + "</div>" +
      "<p>With it on, OSAP's server fetches those for you. The services see OSAP, not your address. Set it on each device you use.</p>" +
      "<h3>What OSAP keeps about you</h3><ul>" +
      "<li><b>Your account:</b> email, a scrambled form of your password, your plan, when you agreed to the terms, and when you signed up, last signed in and last used OSAP. If you sync your devices, it can also hold your sync code, locked with your password. OSAP's owner, operations manager and support staff can see account details, never your password or the work saved on your device.</li>" +
      "<li><b>Visit logs:</b> the company that hosts OSAP logs the internet address, time and page or file requested for each visit, for a short time.</li>" +
      "<li><b>Payment:</b> if you buy a plan, Stripe collects your payment details. OSAP gets your subscription status, never your card number.</li>" +
      "<li><b>Questions to the AI:</b> what you ask in Help or about a country can go to Anthropic, the AI company that writes the answer, without your email. OSAP does not save the question.</li>" +
      "<li><b>Anything you send in:</b> team records, push alerts, reviews, report requests and messages to support are kept so those features work.</li></ul>" +
      "<h3>What OSAP cannot hide</h3><ul>" +
      "<li><b>Your address from OSAP itself.</b> Protected mode hides you from the map and search services, not from OSAP or its host. A VPN or Tor Browser does that.</li>" +
      "<li><b>That you use OSAP.</b> Your internet provider, workplace network or VPN provider can see that this device connects to it.</li>" +
      "<li><b>You, on sites you open.</b> A source link takes you to that site, and it sees your address, even with Protected mode on.</li>" +
      "<li><b>Push alerts.</b> They travel through your browser maker's or ntfy's service. Turning Protected mode on stops the ones sent to this device. Team alerts sent to the ntfy app go on until you switch them off on the team screen, and the ntfy app itself is outside OSAP.</li>" +
      "<li><b>Older Windows, Mac or Linux programs.</b> The desktop program looks for updates on GitHub. From version 0.1.3 it does not while Protected mode is on, so turn the mode off now and then to get updates. Older versions still do.</li>" +
      "<li><b>Legal requests.</b> If the law requires it, OSAP may have to hand over what it holds.</li></ul>" +
      '<p>Full detail: <a href="privacy.html" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.</p>' +
      '<div class="sb"><button type="button" data-safe="tips">Steps to stay hidden</button><button type="button" data-safe="close">Close</button></div>';
  }
  function render() {
    if (!box) return;
    if (view === "identity") { box.querySelector(".sp").innerHTML = identityHtml(); return; }
    box.querySelector(".sp").innerHTML = '<h2 id="safe-h">Staying hidden online</h2>' +
      '<p>The network sees that this device uses OSAP, every site you open sees your address, and with Protected mode off so do the map and search services. These steps reduce that.</p>' +
      '<h3>Check your connection</h3><div class="sbox" role="status">' + checkHtml() + '</div><div class="sb" style="margin-top:4px"><button type="button" data-safe="check">' + (R.got ? "Check again" : "Check now") + "</button></div>" +
      "<h3>On this device</h3><ol>" +
      "<li><b>Use a VPN or Tor Browser</b> before opening OSAP, every time. A trusted VPN hides your address from OSAP and from the services it uses; Tor Browser hides it from the VPN as well. Turn the VPN's kill switch on so nothing goes out if it drops. Check above that it worked.</li>" +
      "<li><b>Protected mode</b> (Settings): " + (protectOn() ? '<span class="sok">on</span>. ' : '<span class="sbad">off</span>. ') + "With it on, map, weather and search services never see this device, only OSAP's server does.</li>" +
      "<li><b>Use my location</b>: " + (locOn() ? '<span class="sbad">on</span>. Turn it off when you do not need it.' : '<span class="sok">off</span>.') + " Your exact position stays on this device, but the map then opens where you are, and the map services see that area unless Protected mode is on.</li>" +
      "<li><b>Erase this device</b> (Settings) wipes everything OSAP keeps here in one tap. Bookmark OSAP with <b>#panic</b> on the end of the address to reach it fast.</li>" +
      "<li><b>Use a browser kept for OSAP</b> (or a separate profile), not the one signed in to your own email or social accounts, and lock the device with a PIN and a short screen-lock time.</li>" +
      "<li><b>Do not use Sync my devices or Push to phone</b> where being linked to OSAP is a risk: both talk to outside services (Protected mode turns them off).</li>" +
      "<li><b>Sign in with an email that does not name you.</b> OSAP's server keeps your account email and when you last used OSAP.</li></ol>" +
      '<p class="sn">No setting makes anyone invisible: a VPN provider sees what its network carried, and a phone\'s carrier sees where the phone is. Use these steps alongside your organization\'s own rules.</p>' +
      '<div class="sb"><button type="button" data-safe="identity">How OSAP protects your identity</button><button type="button" data-safe="close">Close</button></div>';
  }
  function check() {
    R.busy = true; R.err = ""; render();
    return fetch("/api/osap-seen-from", { cache: "no-store", credentials: "same-origin" }).then(function (r) {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    }).then(function (j) { R.got = j; }, function () {
      R.got = null; R.err = "OSAP's server did not answer (offline, or this copy of OSAP is not on its own site). Try again with a connection.";
    }).then(function () { R.busy = false; render(); return R.got; });
  }
  function build() {
    if (box) return box;
    box = D.createElement("div"); box.id = "safedlg"; box.hidden = true;
    box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-labelledby", "safe-h");
    box.innerHTML = '<div class="sp"></div>';
    D.body.appendChild(box);
    box.addEventListener("click", function (e) {
      if (e.target === box) return close();
      var b = e.target.closest && e.target.closest("[data-safe]"); if (!b) return;
      var k = b.getAttribute("data-safe");
      if (k === "close") close();
      else if (k === "protect") { if (W.OSAP_PROTECT) W.OSAP_PROTECT.set(true); }
      else if (k === "tips") open();
      else if (k === "identity") identity();
      else if (!R.busy) check();
    });
    D.addEventListener("keydown", function (e) { if (e.key === "Escape" && box && !box.hidden) close(); });
    return box;
  }
  function show(v, focus) {
    build(); view = v; R.got = null; R.err = ""; render(); box.hidden = false;
    var sp = box.querySelector(".sp"), c = box.querySelector(focus); sp.scrollTop = 0;
    if (c) c.focus({ preventScroll: true });
  }
  function open() { show("tips", '[data-safe="check"]'); }
  /* the text is long: focus its heading, so a screen reader starts at the top and the window does not open at its foot */
  function identity() { show("identity", "#safe-h"); }
  function close() { if (box) box.hidden = true; }
  /* ---------- one-time Protected mode suggestion (owner 2026-12-16: keep Protected mode opt-in, but make it easy to find).
     Shown once per device to a signed-in person with Protected mode off: a small card at the bottom, never in the way of the
     map. Turn on = the same switch as Settings (it reloads the page); Not now and Learn more both count as asked. Nothing is
     sent anywhere: the answer is only kept here (localStorage "osap-protect-offer"). Never on scan or headless pages. ---------- */
  var OFFER = "osap-protect-offer", offerEl = null, offerTries = 0;
  function dialogOpen() {
    var els = D.querySelectorAll('[aria-modal="true"], [role="dialog"], dialog[open], #whyask');
    for (var i = 0; i < els.length; i++) if (els[i].id !== "protoffer" && !els[i].hidden && els[i].getClientRects().length) return true;
    return false;
  }
  function offerAsked() { try { return !!localStorage.getItem(OFFER); } catch (e) { return true; } }
  function offerSet(v) { try { localStorage.setItem(OFFER, v + " " + new Date().toISOString().slice(0, 10)); } catch (e) {} }
  function offerHide() { if (offerEl) { offerEl.remove(); offerEl = null; } }
  function offerMaybe() {
    if (offerEl || offerAsked() || protectOn() || !W.OSAP_PROTECT || !W.OSAP_TIER || !W.OSAP_TIER.signedIn || !W.OSAP_TIER.signedIn()) return;
    if (/[?&](watchscan|wopen)=/.test(location.search) || navigator.webdriver) return;
    /* never on top of another window (the welcome choices, sign-in, Settings): try again a little later instead */
    if (dialogOpen()) { if (offerTries++ < 20) setTimeout(offerMaybe, 15000); return; }
    var st2 = D.createElement("style");
    st2.textContent = "#protoffer{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:99990;max-width:440px;width:calc(100% - 24px);" +
      "background:#fff;color:#15202b;border:1px solid #d5dbe3;border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.25);padding:12px 14px;font:14px/1.45 'IBM Plex Sans',system-ui,sans-serif}" +
      "#protoffer p{margin:0 0 8px}#protoffer .sb{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}" +
      "#protoffer button{font:inherit;font-weight:600;border-radius:6px;padding:8px 12px;border:1px solid #c3ccd6;background:#f3f5f8;color:#15202b;cursor:pointer;min-height:40px}" +
      "#protoffer button.pri{background:#1f6feb;border-color:#1f6feb;color:#fff}";
    D.head.appendChild(st2);
    offerEl = D.createElement("div"); offerEl.id = "protoffer"; offerEl.setAttribute("role", "region"); offerEl.setAttribute("aria-label", "Protected mode");
    offerEl.innerHTML = "<p><b>Keep map services from seeing you?</b> Right now the map, imagery and place search services see this device's address and the area you look at. " +
      "Protected mode has OSAP fetch them for you instead. Cameras, sync and push alerts stop on this device while it is on. You can change it any time in Settings.</p>" +
      '<div class="sb"><button type="button" data-po="more">Learn more</button><button type="button" data-po="no">Not now</button><button type="button" class="pri" data-po="on">Turn on</button></div>';
    offerEl.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-po]"); if (!b) return;
      var k = b.getAttribute("data-po");
      if (k === "on") { offerSet("on"); offerHide(); W.OSAP_PROTECT.set(true); }
      else if (k === "no") { offerSet("no"); offerHide(); }
      else { offerSet("more"); offerHide(); open(); }
    });
    D.body.appendChild(offerEl);
    /* a window that opens after the card (the welcome choices, sign-in) takes the screen: the card steps aside and comes back later */
    var watch = setInterval(function () {
      if (!offerEl) { clearInterval(watch); return; }
      if (dialogOpen()) { clearInterval(watch); offerHide(); if (offerTries++ < 20) setTimeout(offerMaybe, 15000); }
    }, 1000);
  }
  W.addEventListener("osap-plan", function () { setTimeout(offerMaybe, 1500); });
  setTimeout(offerMaybe, 6000);

  W.OSAP_SAFETY = { open: open, identity: identity, close: close, check: check, offer: offerMaybe };
})();
