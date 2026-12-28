/* The owner's second step on the page (docs/OWNER_PASSKEY.md; the rule is tools/stepup.mjs, the server side
   netlify/functions/osap-passkey.mjs). assets/osap-tier.js loads this file only when the server says the signed-in account is
   the owner's and passkeys are set up; for everyone else it is never asked for. It decides nothing: the server refuses every
   owner-only thing until it has checked the passkey itself.
     OSAP_STEPUP.start({ token, held, on })   the bar at the bottom while the step is owed on this device
     OSAP_STEPUP.open()                       the list of passkeys (Plan and sign-in > Owner passkeys) */
(function () {
  "use strict";
  var W = window, D = document, API = null, BAR = null, BOX = null, S = { busy: false, msg: "", keys: null, count: 0, passed: false, on: false, ready: true };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function un(s) { var b = atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function en(buf) { var u = new Uint8Array(buf), s = ""; for (var i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
  function can() { return !!(W.PublicKeyCredential && navigator.credentials && W.isSecureContext); }
  function call(body) {
    return API.token().then(function (t) {
      if (!t) throw new Error("Sign in to OSAP first.");
      return fetch("api/osap-passkey", { method: "POST", cache: "no-store", headers: { authorization: "Bearer " + t, "content-type": "application/json" }, body: JSON.stringify(body) });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || "The server did not answer (" + r.status + ")."); e.why = j.why; throw e; } return j; });
    });
  }
  /* the browser's own words for a closed or timed-out prompt mean little to a person */
  function say(e) {
    if (e && e.name === "NotAllowedError") return "The passkey prompt was closed or timed out. Try again.";
    if (e && e.name === "InvalidStateError") return "This device already has a passkey for OSAP.";
    if (e && e.name === "SecurityError") return "Passkeys work on the live OSAP address only.";
    return (e && e.message) || "That did not work. Try again.";
  }
  function creds(l) { return (l || []).map(function (c) { return { type: "public-key", id: un(c.id), transports: c.transports && c.transports.length ? c.transports : undefined }; }); }
  function step() {
    return call({ cmd: "begin" }).then(function (j) {
      var o = j.options;
      return navigator.credentials.get({ publicKey: { challenge: un(o.challenge), rpId: o.rpId, timeout: o.timeout, userVerification: o.userVerification, allowCredentials: creds(o.allowCredentials) } });
    }).then(function (c) {
      return call({ cmd: "finish", response: { id: c.id, rawId: en(c.rawId), type: c.type, clientExtensionResults: {}, response: {
        clientDataJSON: en(c.response.clientDataJSON), authenticatorData: en(c.response.authenticatorData), signature: en(c.response.signature),
        userHandle: c.response.userHandle ? en(c.response.userHandle) : undefined } } });
    });
  }
  function add(name, code) {
    return call({ cmd: "add-begin", recovery: code || undefined }).then(function (j) {
      var o = j.options;
      return navigator.credentials.create({ publicKey: { challenge: un(o.challenge), rp: o.rp, user: { id: un(o.user.id), name: o.user.name, displayName: o.user.displayName || o.user.name },
        pubKeyCredParams: o.pubKeyCredParams, timeout: o.timeout, attestation: o.attestation, authenticatorSelection: o.authenticatorSelection, excludeCredentials: creds(o.excludeCredentials) } });
    }).then(function (c) {
      return call({ cmd: "add-finish", name: name, response: { id: c.id, rawId: en(c.rawId), type: c.type, clientExtensionResults: {}, response: {
        clientDataJSON: en(c.response.clientDataJSON), attestationObject: en(c.response.attestationObject), transports: c.response.getTransports ? c.response.getTransports() : [] } } });
    });
  }
  function reload() { if (W.OSAP_BOOT) W.OSAP_BOOT.show(); location.reload(); }

  function css() {
    if (D.getElementById("osap-stepup-css")) return;
    var s = D.createElement("style"); s.id = "osap-stepup-css";
    s.textContent = "#osap-stepbar{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:5100;box-sizing:border-box;width:max-content;max-width:calc(100vw - 24px);display:flex;flex-wrap:wrap;align-items:center;gap:8px;background:var(--surface,#fff);color:var(--ink,#1a1a1a);border:1px solid var(--line,#bbb);border-radius:8px;padding:10px 12px;font:14px/1.35 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.3)}" +
      "#osap-stepbar p{margin:0;flex:1 1 220px}#osap-stepbar button,#osap-stepbox button{min-height:44px;font-size:14px;padding:8px 14px;border-radius:6px}" +
      "#osap-stepbox{position:fixed;inset:0;z-index:100003;overflow:auto;background:rgba(0,0,0,.45);padding:16px;font:14px/1.45 system-ui,sans-serif}#osap-stepbox>div{max-width:480px;margin:0 auto;background:var(--surface,#fff);color:var(--ink,#1a1a1a);border-radius:8px;padding:14px 18px 18px}" +
      "#osap-stepbox h2{margin:0 0 8px;font-size:18px}#osap-stepbox label{display:block;margin:10px 0;font-weight:600}#osap-stepbox input{display:block;width:100%;box-sizing:border-box;font:inherit;font-size:16px;min-height:44px;padding:8px;margin-top:3px;font-weight:400}" +
      "#osap-stepbox ul{list-style:none;margin:8px 0;padding:0}#osap-stepbox li{display:flex;align-items:center;gap:8px;border-top:1px solid var(--line,#ccc);padding:6px 0}#osap-stepbox li span{flex:1}#osap-stepbox small{color:var(--muted,#666);display:block}" +
      "#osap-stepbox .m{background:var(--surface2,#eef3f8);border-left:3px solid #1c7ed6;padding:6px 10px;margin:8px 0}#osap-stepbox .b{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}";
    D.head.appendChild(s);
  }
  function bar(msg) {
    css();
    if (!BAR) { BAR = D.createElement("div"); BAR.id = "osap-stepbar"; BAR.setAttribute("role", "region"); BAR.setAttribute("aria-label", "Owner passkey"); D.body.appendChild(BAR); BAR.addEventListener("click", onBar); }
    BAR.innerHTML = '<p aria-live="polite">' + esc(msg || "Owner tools are locked on this device until you use your passkey.") + '</p><button type="button" class="refresh primary" data-s="go"' + (S.busy ? " disabled" : "") + '>Use passkey</button>' +
      '<button type="button" class="refresh" data-s="other"' + (S.busy ? " disabled" : "") + '>Other ways</button><button type="button" class="refresh" data-s="hide">Not now</button>';
  }
  function onBar(e) {
    var b = e.target.closest && e.target.closest("[data-s]"), k = b && b.getAttribute("data-s"); if (!k) return;
    if (k === "hide") { BAR.remove(); BAR = null; return; }
    if (k === "other") { open(); return; }
    if (!can()) { bar("This browser cannot use passkeys. Open OSAP in Chrome, Edge, Safari or Firefox."); return; }
    S.busy = true; bar("Waiting for your passkey…");
    step().then(reload, function (x) { S.busy = false; if (x && x.why === "none") { open(); return; } bar(say(x)); });
  }
  function draw() {
    if (!BOX) return;
    var dis = S.busy ? " disabled" : "", h = '<div role="dialog" aria-modal="true" aria-labelledby="osap-step-t"><h2 id="osap-step-t">Owner passkeys</h2>';
    h += "<p>" + (S.on ? "Your password alone does not open the owner tools. Each device asks for a passkey once a week." : "The passkey step is off. Add a passkey on at least two devices before it is turned on.") + "</p>";
    if (S.msg) h += '<p class="m" role="status">' + esc(S.msg) + "</p>";
    if (S.keys) h += "<ul>" + S.keys.map(function (k) { return "<li><span>" + esc(k.name) + "<small>Added " + esc(String(k.added).slice(0, 10)) + (k.used ? ", last used " + esc(String(k.used).slice(0, 10)) : "") + '</small></span><button type="button" class="refresh" data-s="rm" data-id="' + esc(k.id) + '" aria-label="Remove ' + esc(k.name) + '"' + dis + ">Remove</button></li>"; }).join("") + "</ul>";
    else if (S.count) h += "<p>" + S.count + (S.count === 1 ? " passkey is" : " passkeys are") + ' saved. Use one to see and change the list.</p><div class="b"><button type="button" class="refresh primary" data-s="use"' + dis + ">Use passkey</button></div>";
    h += '<form data-s-form="add"><label>Name for this device<input name="name" maxlength="40" autocomplete="off" placeholder="Laptop, phone, security key" required></label>' +
      (S.passed ? "" : '<label>Recovery code<input name="code" type="password" autocomplete="off" required></label>') +
      '<div class="b"><button type="submit" class="refresh' + (S.count && !S.passed ? "" : " primary") + '"' + dis + '>Add a passkey here</button><button type="button" class="refresh" data-s="close">Close</button></div></form></div>';
    BOX.innerHTML = h;
  }
  function open() {
    css();
    if (!BOX) { BOX = D.createElement("div"); BOX.id = "osap-stepbox"; D.body.appendChild(BOX); BOX.addEventListener("click", onBox); BOX.addEventListener("submit", onAdd);
      BOX.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.stopPropagation(); shut(); } }); }
    S.busy = true; S.msg = "Loading…"; draw();
    call({ cmd: "state" }).then(function (j) { S.on = j.on; S.count = j.count; S.keys = j.keys || null; S.passed = j.passed; S.msg = can() ? "" : "This browser cannot use passkeys."; }, function (x) { S.msg = say(x); })
      .then(function () { S.busy = false; draw(); var f = BOX && BOX.querySelector("button:not([disabled]),input"); if (f) f.focus(); });
  }
  function shut() { if (BOX) { BOX.remove(); BOX = null; } if (S.changed) reload(); }
  function run(p, done) { S.busy = true; S.msg = "Waiting for your device…"; draw(); p.then(function (j) { S.busy = false; done(j); draw(); }, function (x) { S.busy = false; S.msg = say(x); draw(); }); }
  function onBox(e) {
    var b = e.target.closest && e.target.closest("[data-s]"), k = b && b.getAttribute("data-s");
    if (e.target === BOX || k === "close") { shut(); return; }
    if (k === "use") run(step(), function () { S.changed = true; open(); });
    if (k === "rm" && W.confirm("Remove this passkey? That device will not open the owner tools again until you add one there.")) run(call({ cmd: "remove", id: b.getAttribute("data-id") }), function (j) { S.keys = j.keys; S.count = j.count; S.msg = "Removed."; });
  }
  function onAdd(e) {
    var f = e.target; if (!f.hasAttribute("data-s-form")) return;
    e.preventDefault();
    if (!can()) { S.msg = "This browser cannot use passkeys."; draw(); return; }
    run(add(f.name.value, f.code && f.code.value), function (j) { S.keys = j.keys; S.count = j.count; S.passed = true; S.changed = true; S.msg = j.count < 2 ? "Saved. Add one on a second device too, so a lost device never locks you out." : "Saved."; });
  }

  W.OSAP_STEPUP = {
    start: function (o) { API = o; S.on = !!o.on; if (o.held) bar(); },
    open: open,
    end: function () { return API ? call({ cmd: "end" }).catch(function () {}) : Promise.resolve(); },
  };
})();
