/* AXIOM OSAP: push a watch to a phone.
   Self-contained block loaded after the main page script. It adds "Push to phone" to every saved watch in the Watch dialog.
   The in-app Watch only checks while OSAP is open; a push watch is checked by OSAP's own refresh job on GitHub after every
   refresh (about every 15 minutes), with the same rules (tools/push_watches.mjs asks the page through window.OSAP_WATCH), and new
   matches are sent through ntfy.sh, a free push service that needs no account or key:
   1. the viewer installs the ntfy app (or opens the ntfy web app) and subscribes to this device's OSAP channel, a random name
      made here and kept in this browser;
   2. "Send to OSAP" keeps the watch on OSAP's server (netlify/functions/osap-push.mjs), in the signed-in account's own list,
      where only that account and the refresh job (signed by GitHub itself) can read it. Every Mid and Full account has its
      own push watches, up to its plan's limit (tools/tiers.mjs PUSH; 2026-10-23, personal real-time alerts). Until 2026-10-21
      the watch went into a public GitHub issue and data/push/watches.json, readable by anyone (owner 2026-10-20).
   A push is a notice about a report, never a finding. "Send a test alert" posts one line to the channel from this browser.
   Morning brief (2026-10-24, tools/push_brief.mjs): once a day, from 0600 on this phone's clock (the time zone sent with the
   watch), the channel also gets one brief for the countries its push watches are on. "In my morning brief" leaves a watch out.
   Flash alerts (2026-10-24, tools/flash_lib.mjs): a serious event carried by an official source or by two or more different
   sources is sent first, marked FLASH, at ntfy's top priority; "Flash alerts only" makes a watch send nothing else.
   OSAP's own notifications (2026-11-08): "Allow notifications" subscribes this device with standard Web Push (OSAP's public
   key from /api/osap-webpush); the subscription goes with the watch, and the push check sends through OSAP's server, so no
   other app is needed. ntfy stays as an option (and is used alone where a browser cannot take notifications). The flash loop
   (tools/flash_loop.mjs) checks watches within about a minute of new data, no longer every 15 minutes. */
(function () {
  "use strict";
  var API = "/api/osap-push";
  var NTFY = "https://ntfy.sh", WP_API = "/api/osap-webpush", NT_KEY = "osap-push-ntfy";
  var T_KEY = "asap-push-topic", NB_KEY = "osap-push-nobrief", F_KEY = "osap-push-flash", MAX_PTS = 150;
  var LIST = null, LIST_AT = 0, LIST_ERR = "", LIM = null;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function dlg() { return document.getElementById("watchdlg"); }
  function watches() { return window.OSAP_WATCH ? window.OSAP_WATCH.list() : []; }
  function byId(id) { return watches().filter(function (w) { return w.id === id; })[0] || null; }
  function cName(cc) { return window.OSAP_WATCH && window.OSAP_WATCH.countryName ? window.OSAP_WATCH.countryName(cc) : String(cc || "").toUpperCase(); }

  /* this device's channel: "osap-" and 24 random letters and digits, made once */
  function topic() {
    var t = lsGet(T_KEY, "");
    if (/^osap-[a-z0-9]{16,40}$/.test(t)) return t;
    var a = "abcdefghijklmnopqrstuvwxyz0123456789", b = new Uint8Array(24), s = "osap-";
    (window.crypto || window.msCrypto).getRandomValues(b);
    for (var i = 0; i < b.length; i++) s += a[b[i] % 36];
    lsSet(T_KEY, s);
    return s;
  }
  /* the signed-in account's token (assets/osap-tier.js), or null */
  function token() { return window.OSAP_TIER && window.OSAP_TIER.token ? window.OSAP_TIER.token().catch(function () { return null; }) : Promise.resolve(null); }
  /* one call to OSAP's push list: GET, POST a watch, or DELETE one; answers the list */
  function call(method, body, id, q) {
    return token().then(function (tok) {
      if (!tok) { var e = new Error("Sign in to use push alerts."); e.code = 401; throw e; }
      return fetch(API + (id ? "?id=" + encodeURIComponent(id) : q ? "?" + q : ""), { method: method, cache: "no-store", credentials: "same-origin",
        headers: Object.assign({ authorization: "Bearer " + tok }, body ? { "content-type": "application/json" } : {}), body: body ? JSON.stringify(body) : undefined });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (o) {
        if (r.ok) return o;
        if (o && o.max != null) LIM = { plan: o.plan, max: o.max };
        var e = new Error(r.status === 402 ? "Push alerts come with the Full plan (Settings > Plan)." : r.status === 401 ? "Sign in to use push alerts." : (o && o.error) || "OSAP's server answered " + r.status + ".");
        e.code = r.status; throw e;
      });
    });
  }
  function took(o) { LIST = (o && o.watches) || []; LIST_AT = Date.now(); LIST_ERR = ""; if (o && o.max != null) LIM = { plan: o.plan, max: o.max }; }
  /* "2 of 5 push watches used on your Mid plan", once the server has said the plan */
  function used() {
    if (!LIM) return "";
    if (!LIM.max) return "Push alerts come with the Full plan (Settings > Plan).";
    var n = (LIST || []).length, nm = { mid: "Mid", full: "Full" }[LIM.plan] || LIM.plan;
    return n + " of " + LIM.max + " push watch" + (LIM.max === 1 ? "" : "es") + " used on your " + nm + " plan.";
  }
  /* the push list on OSAP's server, re-read at most once a minute */
  function loadList(cb) {
    if (LIST && Date.now() - LIST_AT < 60000) return cb();
    call("GET").then(took, function (e) { LIST = LIST || []; LIST_ERR = e.message || "Could not read the push list just now."; }).then(cb);
  }
  function onServer(id) { return (LIST || []).filter(function (w) { return w.id === id; })[0] || null; }
  function status(w) {
    var s = onServer(w.id);
    return s ? (s.topic !== topic() ? "other" : stale(s) ? "stale" : "on") : "off";
  }
  /* a watch sent from this device whose sign-up for notifications is no longer this device's own: turned off, changed or withdrawn */
  function stale(s) { return !!(s && s.wp && (s.gone || WEB_READ && (!WEB || WEB.endpoint !== s.wp.endpoint))); }
  var LABEL = { on: "Push: on", stale: "Push: stopped, fix", other: "Push: on (other device)", off: "Push to phone" };

  /* OSAP's own notifications (2026-11-08, owner: fewer other apps): this device's Web Push subscription, made with OSAP's
     public key (netlify/functions/osap-webpush.mjs). On iPhone and iPad it needs OSAP added to the Home Screen first. */
  var WEB = null;   /* this device's subscription as JSON, once made */
  var WEB_READ = false;   /* the browser has answered whether there is one: not answering is never shown as "stopped" */
  function webCan() { return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window; }
  function iosBrowser() { return /iP(hone|ad|od)/.test(navigator.userAgent) && !(window.navigator.standalone || (window.matchMedia && matchMedia("(display-mode: standalone)").matches)); }
  function webState() { return !webCan() ? (iosBrowser() ? "ios" : "none") : Notification.permission === "denied" ? "denied" : WEB ? "on" : "off"; }
  function u8(s) { var b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), o = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; }
  /* Protected mode (assets/osap-protect.js) promises that push is off on this device (owner 2026-12-23). The page's policy only
     stops this page's own requests: a subscription made earlier kept its line to the browser maker's service open, and OSAP's
     server kept sending. So with it on nothing can be set up here, and once per turning-on this device's subscription is
     cancelled and its watches (those sending to this device's channel, never another device's) are taken off the server's push
     list. The watches themselves stay in this browser. A step that fails (offline, signed out) is tried again at the next open.
     Team alerts sent to the ntfy app are the member's own choice on the team screen and are not touched here. */
  var OFF_KEY = "osap-push-protected", STOPPING = false;
  function prot() { return !!(window.OSAP_PROTECT && window.OSAP_PROTECT.on()); }
  function dropSub() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return Promise.resolve();
    return navigator.serviceWorker.getRegistration().then(function (reg) { return reg ? reg.pushManager.getSubscription() : null; })
      .then(function (sub) { return sub ? sub.unsubscribe() : true; }).then(function (ok) { if (ok === false) throw new Error("still subscribed"); });
  }
  function stopHere() {
    if (!prot()) { if (lsGet(OFF_KEY, 0)) { try { localStorage.removeItem(OFF_KEY); } catch (e) {} } return Promise.resolve(false); }
    if (STOPPING || lsGet(OFF_KEY, 0)) return Promise.resolve(false);
    STOPPING = true;
    var t = lsGet(T_KEY, "");   /* read, never made here: with saved work locked the name is not in reach, so try at a later open */
    return dropSub().then(function () { WEB = null; if (!t) return false;
      return call("GET").then(function (o) {
        took(o);
        return LIST.filter(function (w) { return w.topic === t; }).reduce(function (p, w) { return p.then(function () { return call("DELETE", null, w.id).then(took); }); }, Promise.resolve());
      }).then(function () { lsSet(OFF_KEY, 1); return true; });
    }).catch(function () { return false; }).then(function (r) { STOPPING = false; return r; });
  }

  /* the existing subscription, or (ask: true, from a tap) permission and a new one; resolves to the subscription JSON or null */
  function webSub(ask) {
    if (prot()) return Promise.resolve(null);
    if (!webCan()) { WEB_READ = true; return Promise.resolve(null); }
    var perm = ask && Notification.permission === "default" ? Notification.requestPermission() : Promise.resolve(Notification.permission);
    return Promise.resolve(perm).then(function (p) {
      if (p !== "granted") return null;
      /* a service worker that never gets ready must not hold the panel: give up after 5 s */
      return Promise.race([navigator.serviceWorker.ready, new Promise(function (_, no) { setTimeout(function () { no(new Error("no service worker")); }, 5000); })]).then(function (reg) {
        return reg.pushManager.getSubscription().then(function (sub) {
          if (sub || !ask) return sub;
          return fetch(WP_API, { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (o) {
            return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(o.key) });
          });
        });
      });
    }).then(function (sub) { var j = sub ? JSON.parse(JSON.stringify(sub)) : null; WEB = j && j.endpoint && j.keys ? { endpoint: j.endpoint, keys: { p256dh: j.keys.p256dh, auth: j.keys.auth } } : null; WEB_READ = true; return WEB; })
      .catch(function () { return null; });
  }
  /* a sign-up the push service has withdrawn cannot be used again: drop it and make a new one (no question: already allowed) */
  function renew() {
    return navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); })
      .then(function (s) { return s && s.unsubscribe ? s.unsubscribe() : null; }).catch(function () {}).then(function () { WEB = null; return webSub(true); });
  }
  /* put this device's present sign-up on its own watches on the server, everything else as kept there; resolves to how many */
  function resend() {
    var mine = (LIST || []).filter(function (s) { return s.topic === topic() && stale(s); }), n = 0;
    return mine.reduce(function (p, s) {
      return p.then(function () { return call("POST", Object.assign({}, s, { wp: WEB })).then(function (o) { took(o); n++; }); });
    }, Promise.resolve()).then(function () { return n; });
  }
  /* When OSAP opens on a device that gets push alerts: is its sign-up still the one OSAP sends to? A changed or withdrawn one is
     renewed at once; when the device no longer allows notifications, the reader is told, because the alerts have stopped. Asked
     only where push was set up, by a signed-in reader, not in Protected mode, and at most every HEAL_H hours. */
  var H_KEY = "osap-push-ok", HEAL_H = 6;
  function heal() {
    if (!lsGet(T_KEY, "") || !webCan() && !iosBrowser() || prot()) return Promise.resolve("skip");
    if (Date.now() - (+lsGet(H_KEY, 0) || 0) < HEAL_H * 36e5) return Promise.resolve("skip");
    return webSub(false).then(function () { return call("GET"); }).then(function (o) {
      took(o);
      var bad = LIST.filter(function (s) { return s.topic === topic() && stale(s); });
      if (!bad.length) { lsSet(H_KEY, Date.now()); return "ok"; }
      if (!webCan() || Notification.permission !== "granted") { notice(bad); return "told"; }
      return (bad.some(function (s) { return s.gone; }) ? renew() : webSub(true)).then(function () {
        if (!WEB) { notice(bad); return "told"; }
        return resend().then(function () { lsSet(H_KEY, Date.now()); return "renewed"; });
      });
    }).catch(function () { return "skip"; });   /* signed out or offline: the next opening asks again */
  }
  function notice(bad) {
    var el = document.getElementById("pushnote");
    if (!el) { el = document.createElement("div"); el.id = "pushnote"; el.setAttribute("role", "status"); document.body.appendChild(el); }
    var here = bad.filter(function (s) { return byId(s.id); })[0];
    el.innerHTML = "<b>Alerts to this device have stopped.</b> " + (webCan() && Notification.permission === "denied"
      ? "Notifications for OSAP are turned off in this device's settings. Turn them on there, then open OSAP again."
      : "OSAP can no longer show notifications here.") +
      (here ? ' <button type="button" class="refresh primary" data-pn-fix>Fix alerts</button>' : "") + ' <button type="button" class="refresh" data-pn-x>Not now</button>';
    el.onclick = function (e) {
      var t = e.target.closest && e.target.closest("button"); if (!t) return;
      el.remove(); lsSet(H_KEY, Date.now());
      if (t.hasAttribute("data-pn-fix")) { window.OSAP_WATCH.open(); window.OSAP_PUSH.open(here.id); }
    };
  }
  /* before a watch is deleted here: stop its copy on the server, or it would go on alerting with nothing left to stop it from */
  function drop(id) {
    if (!lsGet(T_KEY, "")) return Promise.resolve();   /* push was never set up here */
    return token().then(function (tok) {
      if (!onServer(id) && (!tok || LIST && LIST_AT && !LIST_ERR)) return;
      return call("DELETE", null, id).then(took);
    });
  }
  function ntfyToo() { return !WEB || !!lsGet(NT_KEY, false); }
  /* whether a watch is in the morning brief (on unless turned off here) */
  function inBrief(id) { return !lsGet(NB_KEY, {})[id]; }
  function setBrief(id, on) { var o = lsGet(NB_KEY, {}); if (on) delete o[id]; else o[id] = 1; lsSet(NB_KEY, o); }
  /* "Flash alerts only", per watch: this browser's choice, else the pushed copy's */
  function flashOf(id) { var f = lsGet(F_KEY, {}) || {}; if (Object.prototype.hasOwnProperty.call(f, id)) return !!f[id]; var s = onServer(id); return !!(s && s.flash); }
  function setFlash(id, on) { var f = lsGet(F_KEY, {}) || {}; f[id] = !!on; lsSet(F_KEY, f); }
  /* when the flash rule last proved it can still fire (tools/flash_proof.mjs, run daily by .github/workflows/proof-flash.yml):
     two outlets' recorded reports of a bombing are replayed through today's page and rule, and word-trap headlines must stay
     quiet. A failed self-test is said in red, because then a quiet day proves nothing. undefined = not asked yet, null = none. */
  var PROOF;
  function day(iso) { var d = new Date(iso); return isNaN(d) ? "" : d.getUTCDate() + " " + "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[d.getUTCMonth()] + " " + d.getUTCFullYear(); }
  function proofLine() {
    var p = PROOF;
    if (!p || p.schema !== "osap-flash-proof/1") return "";
    if (p.ok) return "Last proved able to fire on " + esc(day(p.at)) + ": two outlets' recorded reports of a bombing, replayed through today's rule, still raise a FLASH.";
    return '<b style="color:#c62828">Flash self-test failed on ' + esc(day(p.at)) + ":</b> recorded reports of a bombing no longer raise a FLASH, so a quiet channel proves nothing." +
      (p.last_ok ? " Last proved able to fire on " + esc(day(p.last_ok)) + "." : "");
  }
  /* the same for the area check (tools/area_proof.mjs, run daily by .github/workflows/proof-area.yml): a new report inside a
     watched area must be caught, one outside it and one older than 7 days left out. Shown on watches with an area only. */
  var AREAPROOF;
  function areaProofLine() {
    var p = AREAPROOF;
    if (!p || p.schema !== "osap-area-proof/1") return "";
    if (p.ok) return "Area check last proved on " + esc(day(p.at)) + ": a test report placed inside a watched area is caught, and one outside it is left out.";
    return '<b style="color:#c62828">Area self-test failed on ' + esc(day(p.at)) + ":</b> the area check no longer catches a test report placed inside a watched area, or lets one outside it through, so a quiet area proves nothing." +
      (p.last_ok ? " Last proved on " + esc(day(p.last_ok)) + "." : "");
  }
  function loadProof() {
    PROOF = null; AREAPROOF = null;
    fetch("data/live/flash-proof.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (o) {
      PROOF = o && typeof o === "object" ? o : null;
      var s = document.getElementById("push-flashproof"); if (s) s.innerHTML = proofLine();
    }).catch(function () {});
    fetch("data/live/area-proof.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (o) {
      AREAPROOF = o && typeof o === "object" ? o : null;
      var s = document.getElementById("push-areaproof"); if (s) s.innerHTML = areaProofLine();
    }).catch(function () {});
  }
  function myTz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined; } catch (e) { return undefined; } }
  /* the watch as the push job takes it (tools/push_lib.mjs keeps only these fields) */
  function payload(w) {
    var a = w.area;
    if (a && a.length > MAX_PTS) { var step = a.length / MAX_PTS, o = []; for (var i = 0; i < MAX_PTS; i++) o.push(a[Math.floor(i * step)]); a = o; }
    return { v: 1, id: w.id, name: w.name, cc: w.cc, also: w.also && w.also.length ? w.also : undefined, area: a ? a.map(function (p) { return [Math.round(p[0] * 1e4) / 1e4, Math.round(p[1] * 1e4) / 1e4]; }) : null,
      layers: w.layers || [], kw: w.kw || [], q: w.q || undefined, minSev: w.minSev || 1, conf: w.conf || undefined, topic: topic(),
      tz: myTz(), brief: inBrief(w.id) ? undefined : false, flash: flashOf(w.id) || undefined, wp: WEB || undefined, ntfy: WEB && !ntfyToo() ? false : undefined };
  }
  function subLinks(t) {
    return '<a href="' + NTFY + "/" + esc(t) + '" target="_blank" rel="noopener noreferrer">Open ' + esc(t) + " in ntfy</a>";
  }

  /* a watch that matches none of this map's reports from the last week says so before it is sent: it may never push anything */
  function zeroLine(w) {
    var c = null; try { c = window.OSAP_WATCH.count && window.OSAP_WATCH.count(w); } catch (e) {}
    return c && c.all && !c.n ? '<p class="wqerr" data-push-zero>' + esc(c.text) + "</p>" : "";
  }
  /* the Push to phone panel, drawn inside the Watch dialog */
  function panel(id, note) {
    var w = byId(id), el = dlg(); if (!w || !el) return;
    if (prot()) {
      el.innerHTML = '<div class="cbox pushbox" data-id="' + esc(id) + '"><div class="chead"><button type="button" class="refresh" data-push-back>Back</button><h2 id="watch-h">Push to phone</h2>' +
        '<button type="button" class="x" aria-label="Close" data-push-close>&times;</button></div><p><b>Protected mode is on, so push alerts are off on this device.</b></p>' +
        "<p>Push alerts travel through your browser maker's or ntfy's service, which would see this device. This watch still checks while OSAP is open. To use push, turn Protected mode off in Settings, then send the watch to OSAP again.</p></div>";
      var x0 = el.querySelector("[data-push-close]"); if (x0) x0.focus();
      return;
    }
    var st = status(w), t = topic(), where = (w.aoi && w.aoi.label ? w.aoi.label + " in " : w.area ? "a drawn area in " : "all of ") + [w.cc].concat(w.also || []).map(cName).join(", ");
    var what = [where, w.layers && w.layers.length ? w.layers.join(", ") : "any category", ["", "any severity", "medium or high", "high only"][w.minSev || 1]]
      .concat(w.q ? ["words: " + w.q] : w.kw && w.kw.length ? ["words: " + w.kw.join(", ")] : []).join(" · ");
    el.innerHTML = '<div class="cbox pushbox" data-id="' + esc(id) + '"><div class="chead"><button type="button" class="refresh" data-push-back>Back</button><h2 id="watch-h">Push to phone</h2>' +
      '<button type="button" class="x" aria-label="Close" data-push-close>&times;</button></div>' +
      "<p><b>" + esc(w.name) + '</b><br><span class="obs">' + esc(what) + "</span></p>" +
      '<div class="wnotif"><b>Status:</b> ' + esc({ on: "On. New matches are sent to this device within about a minute of new data arriving.",
        stale: "Stopped on this device. Its sign-up for notifications was turned off or changed, so alerts no longer arrive. " + (WEB ? "Press Send the watch again." : "Allow notifications in step 1, then send the watch again."),
        other: "On, but sending to another device's channel. Send it again from here to move it to this one.",
        off: "Off. This watch only checks while OSAP is open." }[st]) + (LIST_ERR ? ' <span class="obs">(' + esc(LIST_ERR) + ")</span>" : "") +
        (used() ? '<br><span class="obs" data-push-used>' + esc(used()) + "</span>" : "") + "</div>" +
      (note ? '<p class="note">' + esc(note) + "</p>" : "") +
      "<h3>1. Allow OSAP's notifications on this device</h3>" +
      ({ on: '<p><b>On.</b> Alerts come straight from OSAP to this device, even with OSAP closed. <button type="button" class="refresh" data-push-test>Send a test alert</button> <span class="obs" id="push-test-out">' + (onServer(id) ? "Sent by OSAP's server, the way a real alert travels." : "Works once the watch is sent in step 2.") + "</span></p>",
        off: '<p><button type="button" class="refresh primary" data-push-web>Allow notifications</button> <span class="obs" id="push-web-out">No other app and no account: your phone shows alerts from OSAP itself.</span></p>',
        denied: "<p>Notifications for OSAP are blocked in this browser's settings. Allow them for this site, then come back here. Or use the ntfy app below.</p>",
        ios: "<p>On iPhone and iPad, OSAP can notify you once it is on your Home Screen: in Safari tap <b>Share</b>, then <b>Add to Home Screen</b>, open OSAP from that icon, sign in and come back here.</p>",
        none: "<p>This browser cannot take notifications from websites. Use the ntfy app below instead.</p>" })[webState()] +
      '<details class="wlimits"' + (webState() === "on" || webState() === "off" ? "" : " open") + "><summary>" + (WEB ? "Also send to the ntfy app (optional)" : "Or use the free ntfy app") + "</summary>" +
      (WEB ? "<p><label><input type=\"checkbox\" data-push-ntfy" + (lsGet(NT_KEY, false) ? " checked" : "") + "> Also send this device's alerts to ntfy</label></p>" : "") +
      '<p>No account and no key. <a href="https://play.google.com/store/apps/details?id=io.heckel.ntfy" target="_blank" rel="noopener noreferrer">Android</a> · ' +
      '<a href="https://apps.apple.com/app/ntfy/id1625396347" target="_blank" rel="noopener noreferrer">iPhone and iPad</a> · <a href="' + NTFY + '/app" target="_blank" rel="noopener noreferrer">Web app</a> ' +
      '<span class="obs">(the web app alerts while its tab is open)</span></p>' +
      '<p>In ntfy tap <b>+</b> and enter <code class="pushtopic">' + esc(t) + '</code> <button type="button" class="refresh" data-push-copy>Copy</button><br>' + subLinks(t) +
      (WEB ? "" : ' · <button type="button" class="refresh" data-push-test>Send a test alert</button> <span class="obs" id="push-test-out"></span>') + "</p></details>" +
      "<h3>2. Send this watch to OSAP</h3>" + zeroLine(w) +
      '<p><label><input type="checkbox" data-push-brief' + (inBrief(id) ? " checked" : "") + "> In my morning brief</label> " +
      '<span class="obs">Once a day, from 0600 your time, one alert sums up the countries your push watches are on: what matched in the last 24 hours' +
      (LIM && LIM.plan === "full" ? ", with the top line of OSAP's daily summary" : "") + ".</span></p>" +
      "<p>Keeps the watch on OSAP's server. OSAP then checks it within about a minute of new data arriving " +
      "and sends new matching reports from the last 48 hours: one alert per event, up to 3 per check, then a count." +
      (w.area ? '<span class="obs" id="push-areaproof" role="status" style="display:block;margin-top:4px">' + areaProofLine() + "</span>" : "") + "</p>" +
      '<p class="pushflash"><label><input type="checkbox" id="push-flash" data-push-flash' + (flashOf(id) ? " checked" : "") + "> <b>Flash alerts only</b></label><br>" +
      '<span class="obs">Flash alerts are reported events that pass the OSAP word check for attacks, deaths, explosions, curfews, evacuations and the like, carried by an official source or by two or more different sources, where the earliest report OSAP holds is no more than 6 hours old. A follow-up to an older event is not a flash. The word check does not judge how serious an event is. ' +
      "They come first, marked FLASH, at ntfy's loudest setting, whether or not this is ticked. Ticked, the watch sends nothing else. A reported event first sent on one source gets one update when more sources report it.</span>" +
      '<span class="obs" id="push-flashproof" role="status" style="display:block;margin-top:4px">' + proofLine() + "</span></p>" +
      '<p><button type="button" class="refresh primary" data-push-send>' + (st !== "off" ? "Send the watch again" : "Send to OSAP") + "</button>" +
      (st !== "off" ? ' <button type="button" class="refresh" data-push-stop>Stop push alerts</button>' : "") + ' <span class="obs" id="push-send-out" role="status"></span></p>' +
      '<details class="wlimits"><summary>Who can see it, and the limits</summary><ul>' +
        "<li>The watch is kept on OSAP's server in your account's own list, readable only by your account and OSAP's own refresh job. It is not in OSAP's public project files, and no other account can see it.</li>" +
        "<li>OSAP's own notifications are encrypted for this device and pass through your browser maker's push service (Google, Apple, Mozilla or Microsoft), which cannot read them. " +
        "If you also use ntfy, ntfy.sh carries those alerts, so it sees them, and anyone who knows the channel name can read them: keep the name to yourself, and keep private details out of a watch. Turning Protected mode on stops push on this device and takes its watches off this list.</li>" +
        "<li>Push watches come with the Full plan (up to 25).</li>" +
        "<li>The morning brief is sent once a day on the first check after 0600 in the time zone of the device that sent the watch, and is skipped if OSAP cannot check by 1100.</li>" +
        "<li>The first check only notes what is already there; only later arrivals are sent. Editing the watch here does not change the pushed copy: send it again.</li>" +
        "<li>Alerts are as new as the last refresh plus the sources' own delay. A push is a notice about a report, never a finding: reported, not verified.</li>" +
        "<li>Email or text messages would need an account or a stored address, so they are not offered.</li></ul></details></div>";
    var x = el.querySelector("[data-push-close]"); if (x) x.focus();
    if (PROOF === undefined) loadProof();
  }

  /* My alerts, top: whether alerts reach this device with OSAP closed, a test alert, or the button that turns them on */
  function phoneBox(note) {
    var el = dlg(), b = el && el.querySelector("#w-phone"); if (!b) return;
    var here = /iPhone|Android.*Mobile/.test(navigator.userAgent) ? "phone" : /iPad|Android/.test(navigator.userAgent) ? "tablet" : "computer";
    var n = (LIST || []).filter(function (s) { return s.topic === topic() && !stale(s) && byId(s.id); }).length, st = prot() ? "prot" : webState();
    var h = { prot: "<b>Alerts to this " + here + ": off.</b> Protected mode is on, and alerts would pass through an outside notification service that sees this device. To use them, turn Protected mode off in Settings, press Turn on alerts here, then send each alert again with Push to phone.",
      on: n ? "<b>Alerts to this " + here + ": on.</b> " + n + " of your alerts " + (n === 1 ? "is" : "are") + ' sent here, even with OSAP closed.<br><button type="button" class="refresh" data-push-test>Send a test alert</button>'
        : "<b>Alerts to this " + here + ": nothing is sent yet.</b> " + (LIST_ERR ? esc(LIST_ERR) : LIM && !LIM.max ? esc(used()) : (window.OSAP_WATCH.list() || []).length ? "Press Push to phone on one of your alerts below." : "Set an alert first."),
      off: "<b>Alerts to this " + here + ': off.</b> They come only while OSAP is open.<br><button type="button" class="refresh primary" data-push-web>Turn on alerts</button>',
      denied: "<b>Alerts to this " + here + ": blocked.</b> Allow notifications for OSAP in this device's settings, then open OSAP again.",
      ios: "<b>Alerts to this " + here + ": not yet.</b> In Safari tap Share, then Add to Home Screen, and open OSAP from that icon.",
      none: "<b>Alerts to this " + here + ": not available.</b> This browser cannot take notifications from websites." }[st] + ' <span class="obs" id="push-test-out" role="status">' + esc(note || "") + "</span>";
    if (b.getAttribute("data-h") !== h) { b.innerHTML = h; b.setAttribute("data-h", h); }
  }
  /* the answer to a press: on the watch's own panel, or in My alerts' box when no watch is open */
  function say(id, msg) { if (id) panel(id, msg); else { decorate(); phoneBox(msg); } }

  function decorate() {
    var el = dlg(); if (!el || el.hidden || !window.OSAP_WATCH) return;
    phoneBox();
    Array.prototype.forEach.call(el.querySelectorAll(".wrow"), function (row) {
      var del = row.querySelector("[data-w-del]"), box = row.querySelector(".wbtns");
      if (!del || !box) return;
      var id = del.getAttribute("data-w-del"), w = byId(id); if (!w) return;
      /* drawn at once, then again with the server's answer: an existing button takes the new state */
      var had = box.querySelector("[data-push-open]"), b = had || document.createElement("button"), st = status(w);
      b.type = "button"; b.className = "refresh" + (st === "on" ? " on" : ""); b.setAttribute("data-push-open", id); b.textContent = LABEL[st];
      if (!had) box.insertBefore(b, box.firstChild);
    });
  }
  function hook() {
    var el = dlg();
    if (!el) { setTimeout(hook, 1000); return; }
    new MutationObserver(function () { if (el.querySelector("#w-phone") && !el.querySelector(".pushbox")) { decorate(); webSub(false).then(function () { phoneBox(); loadList(decorate); }); } }).observe(el, { childList: true });
    el.addEventListener("click", function (e) {
      var t = e.target.closest && e.target.closest("[data-push-web],[data-push-ntfy],[data-push-flash],[data-push-brief],[data-push-open],[data-push-back],[data-push-close],[data-push-copy],[data-push-test],[data-push-send],[data-push-stop]");
      if (!t) return;
      var box = el.querySelector(".pushbox"), id = box ? box.getAttribute("data-id") : null;
      if (t.hasAttribute("data-push-flash")) {
        setFlash(id, t.checked);
        var fw = byId(id), fo = el.querySelector("#push-send-out");
        if (fw && onServer(id)) {   /* already pushed: send the change at once */
          if (fo) fo.textContent = "Saving…";
          call("POST", payload(fw)).then(function (o) { took(o); if (fo) fo.textContent = t.checked ? "Saved: flash alerts only." : "Saved: every matching report."; },
            function (er) { LIST_AT = 0; if (fo) fo.textContent = er.message; });
        } else if (fo) fo.textContent = "Saved here. It applies when you send the watch to OSAP.";
        return;
      }
      if (t.hasAttribute("data-push-brief")) {
        setBrief(id, t.checked);
        var bw = byId(id), bo = el.querySelector("#push-send-out");
        if (bw && onServer(id)) {   /* already pushed: send the change at once */
          if (bo) bo.textContent = "Saving…";
          call("POST", payload(bw)).then(function (o) { took(o); if (bo) bo.textContent = t.checked ? "In your morning brief." : "Left out of your morning brief."; },
            function (er) { LIST_AT = 0; if (bo) bo.textContent = er.message; });
        }
        return;
      }
      if (t.hasAttribute("data-push-open")) { id = t.getAttribute("data-push-open"); webSub(false).then(function () { loadList(function () { panel(id); }); }); return; }
      if (t.hasAttribute("data-push-web")) {
        var wo = el.querySelector("#push-web-out"); if (wo) wo.textContent = "Asking…";
        webSub(true).then(function (sub) {
          var ww = byId(id);
          if (!sub) { say(id, Notification.permission === "denied" ? "Notifications were not allowed." : "This device could not sign up for notifications just now."); return; }
          if (ww && onServer(id)) return call("POST", payload(ww)).then(function (o) { took(o); say(id, "Notifications on. This watch now sends to this device."); }, function (er) { say(id, er.message); });
          if (id) { panel(id, "Notifications on. Now send the watch to OSAP."); return; }
          return resend().then(function () { say(null, "Notifications are allowed on this device."); });
        });
        return;
      }
      if (t.hasAttribute("data-push-ntfy")) {
        lsSet(NT_KEY, !!t.checked);
        var nw = byId(id), no = el.querySelector("#push-send-out");
        if (nw && onServer(id)) { if (no) no.textContent = "Saving…"; call("POST", payload(nw)).then(function (o) { took(o); if (no) no.textContent = "Saved."; }, function (er) { LIST_AT = 0; if (no) no.textContent = er.message; }); }
        return;
      }
      if (t.hasAttribute("data-push-back")) { window.OSAP_WATCH.open(); return; }
      if (t.hasAttribute("data-push-close")) { el.hidden = true; el.innerHTML = ""; return; }
      if (t.hasAttribute("data-push-copy")) { var tp = topic(); if (navigator.clipboard) navigator.clipboard.writeText(tp).then(function () { t.textContent = "Copied"; }, function () {}); return; }
      if (t.hasAttribute("data-push-test") && WEB) {
        var wout = el.querySelector("#push-test-out");
        if (wout) wout.textContent = "Sending…";
        call("POST", { endpoint: WEB.endpoint }, null, "test=1").then(function (o) {
          if (o.ok) { if (wout) wout.textContent = "Sent. It should appear within a few seconds. If it does not, check this device's notification settings and any Focus or Do Not Disturb mode."; return; }
          if (!o.gone) { if (wout) wout.textContent = "The notification service did not take it just now. Try again in a minute."; return; }
          return renew().then(function () {
            if (!WEB) { say(id, "This device's sign-up for alerts had expired and could not be renewed. Allow notifications again."); return; }
            (LIST || []).forEach(function (s) { if (s.topic === topic()) s.gone = true; });
            return resend().then(function () { say(id, "This device's sign-up for alerts had expired. OSAP renewed it. Send the test again in a few seconds."); });
          });
        }).catch(function (er) { if (wout) wout.textContent = er.message; });
        return;
      }
      if (t.hasAttribute("data-push-test")) {
        var out = el.querySelector("#push-test-out"); if (out) out.textContent = "Sending…";
        fetch(NTFY + "/", { method: "POST", body: JSON.stringify({ topic: topic(), title: "OSAP test alert", message: "Push alerts from OSAP reach this device.", tags: ["osap"] }) })
          .then(function (r) { if (out) out.textContent = r.ok ? "Sent. It should appear in ntfy within a few seconds." : "ntfy answered " + r.status + "."; })
          .catch(function () { if (out) out.textContent = "Could not reach ntfy.sh from here."; });
        return;
      }
      if (t.hasAttribute("data-push-send") || t.hasAttribute("data-push-stop")) {
        var stop = t.hasAttribute("data-push-stop"), w = byId(id), so = el.querySelector("#push-send-out");
        if (!w) return;
        if (so) so.textContent = stop ? "Stopping…" : "Sending…";
        Array.prototype.forEach.call(el.querySelectorAll("[data-push-send],[data-push-stop]"), function (b) { b.disabled = true; });
        (stop ? call("DELETE", null, id) : call("POST", payload(w))).then(function (o) {
          took(o); panel(id, stop ? "Push alerts stopped for this watch." : "Sent. OSAP checks it within about a minute; the first check only notes what is already there.");
        }, function (e) { LIST_AT = 0; panel(id, e.message); });
      }
    });
    var st = document.createElement("style");
    st.textContent = "#watchdlg .pushbox h3{margin-top:16px}#watchdlg .pushbox code.pushtopic{font-size:14px;padding:2px 6px;border:1px solid var(--line);border-radius:4px;user-select:all;word-break:break-all}" +
      "#pushnote{position:fixed;left:50%;transform:translateX(-50%);bottom:16px;z-index:99999;box-sizing:border-box;width:min(560px,calc(100vw - 32px));padding:12px 14px;border:1px solid var(--line);border-left:4px solid #c62828;border-radius:4px;background:var(--surface);color:var(--ink);font-size:14px;line-height:1.45}#pushnote button{margin:8px 6px 0 0;min-height:36px}" +
      "#watchdlg .pushbox a.refresh{display:inline-block;text-decoration:none;font-size:12px;padding:7px 12px;border:1px solid var(--line);border-radius:3px;background:var(--surface);color:var(--ink);min-height:20px}" +
      "#watchdlg .pushbox a.refresh.primary{background:var(--accent);color:var(--on-accent,#fff);border-color:var(--accent);font-weight:600;font-size:13px;padding:8px 16px}#watchdlg .wbtns button.on{border-color:var(--accent);color:var(--accent)}";
    document.head.appendChild(st);
  }
  /* the Watch dialog's "Then set up alerts to this phone" (2026-11-13): straight on to this panel for the watch just saved */
  window.OSAP_PUSH = { drop: drop, heal: heal, open: function (id) { if (!byId(id)) return; webSub(false).then(function () { loadList(function () { panel(id); }); }); },
    /* this device's alert channel for team alert areas (assets/osap-team-alerts.js): OSAP's own notifications when the browser
       allows them (asked here, from the person's own tap), and the ntfy channel, which is used alone where they are not */
    channel: function () { if (prot()) return Promise.reject(new Error("Protected mode is on, so alerts cannot be set up on this device. Turn it off in Settings first.")); return webSub(true).then(function (wp) { return { topic: topic(), wp: wp || undefined, ntfy: wp && !ntfyToo() ? false : undefined, tz: myTz() }; }); },
    /* tests: Protected mode's stop, run now */
    stopHere: stopHere };
  if (!/[?&]watchscan=1(&|$)/.test(location.search)) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", hook); else hook();
    window.addEventListener("osap-plan", function () { stopHere(); }); setTimeout(stopHere, 8000); setTimeout(heal, 8000); }
})();
