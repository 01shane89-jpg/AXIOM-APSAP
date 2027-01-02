/* AXIOM OSAP: plans and sign-in for the paywall (owner 2026-10-17: "put this behind a pay wall", "a free portion and then a
   mid portion and the full version"; since 2026-12-30 two plans, Free and Full). The rules are tools/tiers.mjs, served by netlify/functions/osap-account.mjs.
   Only on the Netlify site: there "api/osap-account" answers and this file shows locks on what the user's plan does not
   include, and Settings > Plan and sign-in. On GitHub Pages (or offline) that address does not answer and this file adds nothing.
   The locks here are only signs: the edge gate (netlify/edge-functions/osap-data.js) is what refuses the data.
   Sign-in is Netlify Identity (email and password, its own confirmation and reset emails). Its token is kept in this
   device's storage and in the nf_jwt cookie the gate reads. Payment is Stripe's checkout; card details never reach OSAP.
   Every plan needs an account (owner 2026-10-18: "Create a login/user account requirement"): signed out, the Netlify site
   shows a sign-in screen that cannot be closed, and the gate refuses every data file. The owner's account also gets
   Settings > Users, the list of accounts with when each last used OSAP (netlify/functions/osap-users.mjs). */
(function () {
  "use strict";
  var W = window, D = document;
  var ID = "/.netlify/identity", K_AUTH = "osap-auth", K_RELOAD = "osap-tier-reload", K_NEWPW = "osap-newpw";
  var CFG = null, BOX = null, UI = { msg: "", busy: false, mode: "plans", recover: false };
  var STARTED_OUT = false; /* the page opened signed out, so nothing loaded: a sign-in from here reloads */
  var TIERS = ["free", "full"];
  /* the old Mid plan counts as Full (tools/tiers.mjs LEGACY): in links already published, and in rules kept on this device */
  var canon = function (t) { return t === "mid" ? "full" : t; };
  /* The GitHub Pages copy has no gate, so it moves people to the Netlify site, where they must sign in (also at the top of
     index.html; this one catches a page an old service worker still serves). Empty turns the move off. When
     assets/osap-carry.js is carrying saved work across (or keeps the page on the old address to unlock it), it makes the move. */
  var MOVE_TO = "https://axiom-osap.netlify.app/";
  if (MOVE_TO && /\.github\.io$/.test(location.hostname) && !(W.OSAP_CARRY && W.OSAP_CARRY.handled)) { location.replace(MOVE_TO + (location.search ? location.search + "&" : "?") + "from=pages" + location.hash); return; }
  /* ?from=pages: moved here from the old address, often by a home-screen icon made there, which iPhone opens in a browser
     view with its own storage. Taken off the address now; the sign-in screen says to add OSAP to the home screen again. */
  var MOVED = /[?&]from=pages(&|$)/.test(location.search);
  if (MOVED) try { var q0 = new URLSearchParams(location.search); q0.delete("from"); history.replaceState(null, "", location.pathname + (String(q0) ? "?" + q0 : "") + location.hash); } catch (e) { /* keep the address */ }
  /* the token in a link from Identity's emails (#confirmation_token=… or #recovery_token=…), taken now, before the page's own
     scripts rewrite the address to the view they open (osap-start.js, the tab router), which would lose it */
  var EMAIL_LINK = /(?:^|[#&])(confirmation|recovery)_token=([^&]+)/.exec(location.hash || "");
  if (EMAIL_LINK) try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* keep the address */ }
  /* Plan links (2026-12-17, owner: "double down on all media platforms and methods to get paid"): ?plan=full|team (and the old ?plan=mid, which opens Full), with an
     optional &src=<tag> naming the post, issue or page the link was in. The ask is kept on this device for 3 days, through
     making an account, the confirmation email (often opened in a new tab) and the Terms, and then the plans open with that
     plan's button ready. Nothing is bought on its own: the person still presses the button and finishes Stripe's checkout.
     The tag goes with that checkout (netlify/functions/stripe-checkout.mjs, tools/stripe.mjs srcTag) so sales can be
     counted by link. A tag is a short lowercase word, never a person.
     Signed out, the sign-in screen says what the link was for: the plan, its price (tools/tiers.mjs), what it opens, and one
     finished sample trail anyone can read without an account (askedPlan below; owner 2026-12-22, CEO brief). */
  /* Store apps (Google Play, 2026-12-20; owner 2026-12-19 "yes to both": the store apps are sign-in only and plans are sold
     on the website, never in the app). The Android app opens /index.html?osap_app=play (android/twa-manifest.json startUrl),
     and Chrome gives the app's first page the referrer android-app://com.axiomintelligencesystems.osap. The mark is kept for
     this tab only (sessionStorage): the Android app shares Chrome's storage with the browser, so a site-wide mark would hide
     buying in the browser too. In the app there are no buy, checkout, billing or invoice buttons and no links to them; the
     plans say what each one includes and which one this account has. This only shapes the page; the server is unchanged. */
  var K_STORE = "osap-store-app", STORE_Q = /[?&]osap_app=play(?:&|$)/.test(location.search);
  var STORE = (function () {
    try {
      if (STORE_Q || /^android-app:\/\/com\.axiomintelligencesystems\.osap(?:\/|$)/.test(D.referrer || "")) sessionStorage.setItem(K_STORE, "play");
      return sessionStorage.getItem(K_STORE) === "play";
    } catch (e) { return STORE_Q; }
  })();
  if (STORE_Q) try { var qs0 = new URLSearchParams(location.search); qs0.delete("osap_app"); history.replaceState(null, "", location.pathname + (String(qs0) ? "?" + qs0 : "") + location.hash); } catch (e) { /* keep the address */ }
  var STORE_NOTE = "Plans can't be bought in this app.";
  var K_PLINK = "osap-plan-link", PLINK_DAYS = 3;
  var PLINK = STORE ? null : /[?&]plan=(mid|full|team)(?:&|$)/.exec(location.search);
  if (PLINK) try {
    var qp = new URLSearchParams(location.search), tag = String(qp.get("src") || "").trim().toLowerCase();
    localStorage.setItem(K_PLINK, JSON.stringify({ t: canon(PLINK[1]), was: PLINK[1] === "mid" ? "mid" : undefined, src: /^[a-z0-9][a-z0-9-]{0,31}$/.test(tag) ? tag : null, at: Date.now() }));
    qp.delete("plan"); qp.delete("src");
    history.replaceState(null, "", location.pathname + (String(qp) ? "?" + qp : "") + location.hash);
  } catch (e) { /* private mode: the link still opens OSAP, without the plan ready */ }
  /* Preview pass (tools/preview_pass.mjs, owner 2026-12-09: "For previews make it so I don't need to sign in"): a deploy
     preview is its own address, so the owner's sign-in on the live site is carried to it rather than typed again there. */
  var LIVE = "https://osap.axiom-intelligence-systems.com", K_PREQ = "osap-preview-req", K_PTRY = "osap-preview-try";
  var PREVIEW = /^deploy-preview-([1-9][0-9]{0,5})--axiom-osap\.netlify\.app$/.exec(location.hostname), PASS_WHY = null;
  function safeBack(b) { b = String(b == null ? "/" : b); return b.length < 2000 && /^\/(?![\/\\])[^#\s\\]*$/.test(b) ? b : "/"; }
  if (PREVIEW && /(?:^|[#&])osap-pass=/.test(location.hash || "")) {
    /* back from the live site: its token (or why not) after the #, taken off the address before anything else reads it */
    var hp = new URLSearchParams(location.hash.slice(1)), ptok = hp.get("osap-pass") || "", pexp = Number(hp.get("osap-exp")) || 0;
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* keep the address */ }
    if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(ptok) && pexp > 60) {
      var pa = keep({ access_token: ptok, expires_in: Math.min(pexp, 3600) });
      if (pa) { pa.pass = 1; lSet(K_AUTH, pa); }
      /* the owner's second step (tools/stepup.mjs), good for an hour and on this preview's address only */
      var pst = hp.get("osap-step") || "";
      if (/^v1\.\d{13}\.[A-Za-z0-9_-]{43}$/.test(pst)) D.cookie = "__Host-osap_step=" + pst + "; path=/; secure; samesite=strict; max-age=3600";
      location.reload(); return; /* start again signed in, so every data file is asked for with the token */
    }
    PASS_WHY = hp.get("osap-why") || "error";
  }
  /* on the live site: a preview asking for the sign-in (?osap-preview=<PR>&osap-back=<path>), kept for this tab so it
     survives signing in here first, and taken off the address */
  if (!PREVIEW && location.origin === LIVE && /[?&]osap-preview=/.test(location.search)) {
    try {
      var q2 = new URLSearchParams(location.search), pn = Number(q2.get("osap-preview"));
      if (Number.isInteger(pn) && pn > 0 && pn < 1e6) sSet(K_PREQ, JSON.stringify({ pr: pn, back: safeBack(q2.get("osap-back")) }));
      q2.delete("osap-preview"); q2.delete("osap-back");
      history.replaceState(null, "", location.pathname + (String(q2) ? "?" + q2 : "") + location.hash);
    } catch (e) { /* no request kept */ }
  }
  /* empty stand-ins for the paid files the page loads with plain script tags at start (index.html), so that on a plan without
     them the page opens with those parts empty instead of stopping. The real file, when the plan has it, replaces them. */
  if (!W.BORDER) W.BORDER = { border: [], bands: { "20": [], "50": [] }, tambons: [], assets: [] };
  if (!W.CONFLICT) W.CONFLICT = { events: [], crossings: [], sites: [], casualties: [] };
  if (!W.POWER) W.POWER = [];
  /* signed out, even the free files are refused: the default view's flood map stays empty behind the sign-in screen */
  if (!W.EXPOSURE) W.EXPOSURE = { features: [], totals: { gauge: { n: 0, house: 0, pop: 0 }, sat: { n: 0, house: 0, pop: 0 }, all: { n: 0, house: 0, pop: 0 } } };
  if (!W.LIVE) W.LIVE = { stations: [], over: [], rain: [], warnings: [], exposure: { byStation: {}, totals: { places: 0, care: 0, school: 0, util: 0 }, points: [] }, prov: {} };
  if (!W.PROVINCES) W.PROVINCES = { type: "FeatureCollection", features: [] };
  var MOVED_MSG = "OSAP has a new address: " + location.host + ". If you opened OSAP from a home-screen icon, remove that icon and add OSAP again from this page (Share, then Add to Home Screen), so it opens here and keeps you signed in.";
  var rank = function (t) { return Math.max(0, TIERS.indexOf(canon(t))); };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function lGet(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function lSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode: signed out */ } }
  function sGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function sSet(k, v) { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { /* not kept */ } }

  /* ---------- Netlify Identity (its REST API, the one @netlify/identity uses) ---------- */
  function cookie(tok, secs) {
    var tail = "; path=/; secure; samesite=lax";
    D.cookie = tok ? "nf_jwt=" + encodeURIComponent(tok) + "; max-age=" + Math.max(0, Math.floor(secs)) + tail : "nf_jwt=; max-age=0" + tail;
  }
  function keep(t) {
    if (!t || !t.access_token) return null;
    var a = { access_token: t.access_token, refresh_token: t.refresh_token, until: Date.now() + (t.expires_in || 3600) * 1000 };
    lSet(K_AUTH, a); cookie(a.access_token, (a.until - Date.now()) / 1000);
    return a;
  }
  function forget() { lSet(K_AUTH, null); cookie(null); if (W.OSAP_DATA) W.OSAP_DATA.save(null); }
  /* Identity's own wording, put plainly; the error keeps the HTTP status (0: not reached) */
  function plain(j, st) {
    var m = String(j.error_description || j.msg || j.error || "");
    if (st === 429) return "Too many tries. Wait a few minutes, then try again.";
    if (/not confirmed/i.test(m)) return "Confirm your email first: open the link in the email we sent you, then sign in.";
    if (/already (been )?registered|already exists/i.test(m)) return "That email already has an account. Sign in, or use Forgot password to set a new password.";
    if (/no user found|password invalid|invalid (login|credentials)/i.test(m)) return "That email and password do not match. Check them, or use Forgot password to set a new password.";
    if (/password/i.test(m) && /short|least|length/i.test(m)) return "Use a password of at least 8 characters.";
    return m || ("Sign-in service error " + st);
  }
  function idFetch(path, opt) {
    return fetch(ID + path, opt).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error(plain(j, r.status)); e.status = r.status; throw e; }
        return j;
      });
    }, function () { var e = new Error("Could not reach the sign-in service. Check your connection, then try again."); e.status = 0; throw e; });
  }
  function form(o) { return Object.keys(o).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(o[k]); }).join("&"); }
  function tokenGrant(o) { return idFetch("/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form(o) }).then(keep); }
  function jsonPost(path, o, tok) {
    var h = { "content-type": "application/json" }; if (tok) h.authorization = "Bearer " + tok;
    return idFetch(path, { method: path === "/user" ? "PUT" : "POST", headers: h, body: JSON.stringify(o) });
  }
  /* a token with less than five minutes left is renewed first. A refresh token works once, so one renewal runs at a time,
     and when it fails another tab may already have renewed it. Only Identity refusing it signs out: offline, or a server
     error, keeps the account for the next try. */
  var renewing = null;
  function session() {
    var a = lGet(K_AUTH);
    if (!a) return Promise.resolve(null);
    if (a.until - Date.now() > 300000) { cookie(a.access_token, (a.until - Date.now()) / 1000); return Promise.resolve(a); }
    if (!a.refresh_token) { forget(); if (a.pass) passHop(); return Promise.resolve(null); }
    if (renewing) return renewing;
    renewing = tokenGrant({ grant_type: "refresh_token", refresh_token: a.refresh_token }).catch(function (err) {
      var b = lGet(K_AUTH);
      if (b && b.refresh_token !== a.refresh_token && b.until - Date.now() > 60000) { cookie(b.access_token, (b.until - Date.now()) / 1000); return b; }
      if (err && (err.status === 400 || err.status === 401)) { forget(); return null; }
      return a.until > Date.now() ? a : null;
    }).then(function (r) { renewing = null; return r; });
    return renewing;
  }

  /* RENEW_FIRST: this page is only the loading cover (index.html, first head script), shown because the sign-in ran out while
     OSAP was closed. Renew it, then load the page again, which starts the app once, signed in. Refused: session() has signed out,
     so the next page is the sign-in screen. Not reached: the next page starts with this device's saved copies, as before. */
  if (W.OSAP_RENEW_FIRST) {
    var again = function () { location.reload(); };
    session().then(again, again); return;
  }

  /* ---------- the sync code kept with the account, locked with the password ---------- */
  /* owner 2026-12-21 (iPad): signing in on a new device should bring his saved work, and he picked "Sync code locked to your
     password". A device with Sync my devices on (assets/osap-sync.js, localStorage "osap-sync") keeps a copy of its sync code in
     the account's user_metadata (osap_sync), sealed with AES-256-GCM under a key made from the password (PBKDF2-SHA-256), so the
     account service holds only scrambled bytes it cannot open. Signing in with the password on a device without sync opens it,
     turns sync on and marks the tab (sessionStorage "osap-sync-join"), so the start after the sign-in waits behind the loading
     cover for the first sync. A wrong or changed password simply opens nothing; nothing here ever stops a sign-in. */
  var K_SYNC = "osap-sync", K_JOIN = "osap-sync-join", WRAP_ITER = 310000, WRAP_AD = "osap-sync-wrap/v1";
  var SUBTLE = W.crypto && W.crypto.subtle, TE = W.TextEncoder ? new TextEncoder() : null;
  function b64(u) { var s = ""; for (var i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); }
  function unb64(s) { var b = atob(String(s || "")), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function wrapKey(pw, salt, iter) {
    return SUBTLE.importKey("raw", TE.encode(pw), "PBKDF2", false, ["deriveKey"]).then(function (k) {
      return SUBTLE.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt, iterations: iter }, k, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    });
  }
  function wrapCode(code, pw) {
    var salt = W.crypto.getRandomValues(new Uint8Array(16)), iv = W.crypto.getRandomValues(new Uint8Array(12));
    return wrapKey(pw, salt, WRAP_ITER).then(function (k) { return SUBTLE.encrypt({ name: "AES-GCM", iv: iv, additionalData: TE.encode(WRAP_AD) }, k, TE.encode(code)); })
      .then(function (c) { return { v: 1, i: WRAP_ITER, s: b64(salt), iv: b64(iv), c: b64(new Uint8Array(c)) }; });
  }
  /* the code, or null when this password does not open it */
  function unwrapCode(w, pw) {
    if (!w || w.v !== 1 || !(w.i >= 100000 && w.i <= 5000000)) return Promise.resolve(null);
    return Promise.resolve().then(function () {
      return wrapKey(pw, unb64(w.s), w.i).then(function (k) { return SUBTLE.decrypt({ name: "AES-GCM", iv: unb64(w.iv), additionalData: TE.encode(WRAP_AD) }, k, unb64(w.c)); });
    }).then(function (b) { var s = new TextDecoder().decode(b); return /^[0-9A-Z]{20}$/.test(s) ? s : null; }, function () { return null; });
  }
  function syncCode() { var c = lGet(K_SYNC); return c && typeof c.code === "string" && /^[0-9A-Z]{20}$/.test(c.code) ? c.code : null; }
  /* after a password sign-in, a new account or a new password: keep this device's code on the account, or take the account's */
  function syncLink(pw, a) {
    if (!SUBTLE || !TE || !pw || !a || !a.access_token) return Promise.resolve(false);
    return idFetch("/user", { headers: { authorization: "Bearer " + a.access_token }, cache: "no-store" }).then(function (u) {
      var w = u && u.user_metadata && u.user_metadata.osap_sync, mine = syncCode();
      if (mine) return unwrapCode(w, pw).then(function (had) {
        if (had === mine) return true;
        return wrapCode(mine, pw).then(function (nw) { return jsonPost("/user", { data: { osap_sync: nw } }, a.access_token); }).then(function () { return true; });
      });
      if (!w) return false;
      return unwrapCode(w, pw).then(function (code) {
        if (!code) return false;
        var dev = Array.prototype.map.call(W.crypto.getRandomValues(new Uint8Array(8)), function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
        lSet(K_SYNC, { v: 1, code: code, dev: dev, since: Date.now(), made: false });
        sSet(K_JOIN, "1");
        return true;
      });
    }).catch(function () { return false; });
  }
  /* from the Sync my devices panel on a device that is already signed in: the password is checked with the account service first */
  function syncSave(pw) {
    if (!SUBTLE || !TE) return Promise.reject(new Error("This browser cannot lock the code."));
    if (!CFG || !CFG.signedIn) return Promise.reject(new Error("Sign in to OSAP first."));
    if (!syncCode()) return Promise.reject(new Error("Sync is not on for this device."));
    return tokenGrant({ grant_type: "password", username: CFG.email || "", password: pw }).catch(function (err) {
      if (err && (err.status === 400 || err.status === 401)) throw new Error("That is not your OSAP password.");
      throw err;
    }).then(function (a) { return syncLink(pw, a); }).then(function (done) { if (!done) throw new Error("The code could not be saved to your account. Try again."); return true; });
  }
  function syncForget() {
    return session().then(function (a) {
      if (!a) throw new Error("Sign in to OSAP first.");
      return jsonPost("/user", { data: { osap_sync: null } }, a.access_token);
    }).then(function () { return true; });
  }

  /* ---------- preview pass (tools/preview_pass.mjs) ---------- */
  /* on a preview: go to the live site for its sign-in, at most once in two minutes in this tab, so a refusal never loops */
  function passHop() {
    if (!PREVIEW || PASS_WHY) return false;
    var t = Number(sGet(K_PTRY) || 0);
    if (Date.now() - t < 120000) return false;
    sSet(K_PTRY, String(Date.now()));
    if (W.OSAP_BOOT) W.OSAP_BOOT.show();
    location.replace(LIVE + "/?osap-preview=" + PREVIEW[1] + "&osap-back=" + encodeURIComponent(safeBack(location.pathname + location.search)));
    return true;
  }
  var PASS_SAY = {
    owner: "Previews open without a sign-in only for the owner's account. Sign in here to use this preview.",
    pr: "This preview is not from a pull request on the OSAP repository, so your sign-in was not passed to it. Sign in here only if you trust it.",
    check: "Could not check this preview with GitHub just now, so your sign-in was not passed to it. Reload in a minute, or sign in here.",
    signin: "The live site was not signed in. Sign in here, or sign in on the live site first.",
    error: "Your sign-in from the live site did not arrive. Sign in here, or reload to try again.",
  };
  /* on the live site, signed in, with a preview asking: hand this account's token to that preview once the server agrees */
  function passGive(req) {
    var origin = "https://deploy-preview-" + req.pr + "--axiom-osap.netlify.app", back = safeBack(req.back);
    var go = function (frag) { location.replace(origin + back + "#" + frag); };
    if (W.OSAP_BOOT) W.OSAP_BOOT.show();
    return session().then(function (a) {
      if (!a) throw { why: "signin" };
      /* a fresh token, so the preview has close to an hour before it comes round again */
      return a.refresh_token && a.until - Date.now() < 1800000 ? tokenGrant({ grant_type: "refresh_token", refresh_token: a.refresh_token }) : a;
    }).then(function (a) {
      return fetch("api/osap-preview-pass", { method: "POST", cache: "no-store", headers: { authorization: "Bearer " + a.access_token, "content-type": "application/json" }, body: JSON.stringify({ pr: req.pr }) })
        .then(function (r) { return r.json().catch(function () { return {}; }); })
        .then(function (j) {
          if (!j || j.ok !== true) throw { why: (j && j.why) || "check" };
          go("osap-pass=" + encodeURIComponent(a.access_token) + "&osap-exp=" + Math.floor((a.until - Date.now()) / 1000) + (j.step ? "&osap-step=" + encodeURIComponent(j.step) : ""));
        });
    }).catch(function (e) { go("osap-pass=&osap-why=" + encodeURIComponent((e && e.why) || "check")); });
  }
  /* called once the plan is known: true when it has taken over the start (a hop away, or a note on the sign-in screen) */
  function passStart() {
    if (PREVIEW) {
      if (!isWall()) return false;
      if (PASS_WHY) { open("signin", PASS_SAY[PASS_WHY] || PASS_SAY.error); return true; }
      return passHop();
    }
    var req = null; try { req = JSON.parse(sGet(K_PREQ) || "null"); } catch (e) { req = null; }
    if (!req || !req.pr) return false;
    if (!CFG.signedIn) { open("signin", "Sign in here once, and preview " + req.pr + " opens signed in as you."); return true; }
    sSet(K_PREQ, null);
    passGive(req);
    return true;
  }

  /* ---------- the plan ---------- */
  /* a sign-in has just happened (a password, a new account, an email link; never a token renewal): the next plan check tells
     the server, which keeps the time for the owner's Users list (tools/owner.mjs signInPatch). Kept for this tab, so it
     survives the reload that follows a sign-in. */
  var K_SIGNIN = "osap-signin-mark";
  function markSignIn() { sSet(K_SIGNIN, "1"); }
  function account(a) {
    var h = {}, mark = !!(a && sGet(K_SIGNIN));
    if (a) h.authorization = "Bearer " + a.access_token;
    if (mark) h["x-osap-signin"] = "1";
    return fetch("api/osap-account", { cache: "no-store", headers: h })
      .then(function (r) { if (!r.ok) throw r.status >= 500 ? { down: true } : 0; return r.json(); }).then(function (j) { if (!j || !j.gate) throw 0; if (mark && j.signedIn) sSet(K_SIGNIN, null); return j; });
  }
  function tier() { return (CFG && CFG.tier) || "free"; }
  /* the 14-day free trial of Full (tools/trial.mjs): tier() is what this account can use now, payTier() is the plan it has without
     the trial. Everything about buying, switching or managing a plan goes by payTier(), or nobody on a trial could buy one. */
  function trialOf(c) { var t = c && c.signedIn && c.trial; return t && t.state === "on" ? t : null; }
  function payOf(c) { var t = trialOf(c); return t ? t.paid || "free" : (c && c.tier) || "free"; }
  function payTier() { return payOf(CFG); }
  function day(t) { try { return new Date(t).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }); } catch (e) { return String(t).slice(0, 10); } }
  function needTool(k) { return (CFG && CFG.rules.tools[k]) || "free"; }
  function needSet(id) {
    if (!CFG || !id) return "free";
    var s = CFG.rules.sets; return s[id] || (id.indexOf("cf-") === 0 ? s["cf-"] : null) || CFG.rules.setsDefault;
  }
  function locked(need) { return CFG && rank(tier()) < rank(need); }
  function name(t) { return (CFG && CFG.rules.names[t]) || t; }

  /* locks on the toolbar and the data sets list: drawn again whenever those are rebuilt */
  var drawQ = 0, drawSig = "";
  function draw() {
    drawQ = 0;
    if (!CFG) return;
    D.documentElement.setAttribute("data-osap-tier", tier());
    /* the account chip on Today (assets/osap-today.js) and the Settings panel show the name and plan: tell them it may have changed */
    var sig = (CFG.signedIn ? CFG.email || "" : "") + "|" + tier() + "|" + (CFG.seat ? "team" : "") + "|" + (CFG.trial ? CFG.trial.state + payTier() + !!CFG.trial.ending + !!CFG.trial.held : "");
    if (sig !== drawSig) { drawSig = sig; try { W.dispatchEvent(new Event("osap-plan")); } catch (e) {} }
    joinFlow();
    Array.prototype.forEach.call(D.querySelectorAll("#atk-tools [data-atk],#atk-tools [data-o3d]"), function (b) {
      var need = needTool(b.hasAttribute("data-o3d") ? "3d" : b.getAttribute("data-atk"));
      if (locked(need)) b.setAttribute("data-tier-need", need); else b.removeAttribute("data-tier-need");
    });
    Array.prototype.forEach.call(D.querySelectorAll(".dsrow"), function (row) {
      var el = row.querySelector("[data-ds],[data-dsopen]"), id = el && (el.getAttribute("data-ds") || el.getAttribute("data-dsopen"));
      var need = id ? needSet(id) : "free";
      var nm = row.querySelector(".dsname");
      if (locked(need)) { row.setAttribute("data-tier-need", need); if (nm) nm.setAttribute("data-tier-label", name(need)); }
      else { row.removeAttribute("data-tier-need"); if (nm) nm.removeAttribute("data-tier-label"); }
    });
  }
  function drawSoon() { if (!drawQ) drawQ = (W.requestAnimationFrame || setTimeout)(draw); }

  /* a click on something locked opens the plans instead of the tool */
  function guard(e) {
    if (!CFG) return;
    var t = e.target, el = t.closest && t.closest("[data-tier-need]");
    if (!el) return;
    e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    /* one anonymous total, never which data set (tools/usage.mjs) */
    if (W.OSAP_USE && el.closest("#ml-ds .dsrow")) W.OSAP_USE("use.lockset");
    var need = el.getAttribute("data-tier-need");
    open("plans", "That needs the " + name(need) + " plan.", need, "unlocks that tool");
  }

  /* ---------- Stripe checkout ---------- */
  /* the webhook sets the plan a few seconds after payment: ask until it shows, then reload so every list loads the paid data */
  function paid(msg) {
    say(msg || "Payment done. Switching on your plan…");
    var n = 0;
    (function poll() {
      session().then(account).then(function (j) {
        if (rank(payOf(j)) > rank(payTier())) { CFG = j; if (W.OSAP_DATA) W.OSAP_DATA.save(j); say("Your " + name(payOf(j)) + " plan is on. Reloading…"); setTimeout(function () { location.reload(); }, 800); }
        else if (++n < 20) setTimeout(poll, 3000);
        else say("Payment done, but the plan has not switched on yet. Reload in a minute; if it still has not, reply to your payment receipt.");
      }, function () { if (++n < 20) setTimeout(poll, 3000); });
    })();
  }
  function buy(t, period) {
    if (STORE) { say(STORE_NOTE); return; }
    if (!CFG.signedIn) { UI.after = t; UI.mode = "signin"; say("Sign in or create an account first, so the plan is yours on every device."); return; }
    if (!payOn(t)) { say(SOON); return; }
    UI.busy = true; UI.period = period === "year" ? "year" : null; say(payTier() === "free" ? "Opening checkout…" : "Checking your plan…");
    stripeBuy(t);
  }
  /* yearly first (2026-12-17, owner approved): a new buyer picks yearly or monthly on the plan card; yearly is shown first.
     Only where the server has a yearly price (osap-account stripe.yearly); a plan change keeps the period it has. */
  function yearOn(t) { return !!(CFG.stripe && CFG.stripe.yearly && CFG.stripe.yearly[t]); }

  /* Before Stripe is set up (no secret key or price on the server) nobody can be charged: the plans still show their prices,
     but each buy button says it opens soon, and the page says so plainly instead of offering a trial it cannot start. */
  var SOON = "Paid plans open soon. No payment can be taken yet, so nobody is charged. Everything on the Free plan works now.";
  var ASK = "support@axiom-intelligence-systems.com";
  function payOn(t) { return !!(CFG.stripe && CFG.stripe.prices && CFG.stripe.prices[t]); }
  /* the way to pay (netlify/functions/stripe-checkout.mjs): Stripe's own checkout page opens, and coming back with
     ?checkout=done waits for the webhook to switch the plan on */
  /* An account that already pays is never sent to a second checkout (2026-12-08): the server answers "confirm" for an old Mid plan moving to Full,
     and the plan it has changes once the person agrees (yes = true); a move down points to Manage or cancel plan. */
  function stripeBuy(t, yes) {
    if (STORE) { UI.busy = false; say(STORE_NOTE); return; }
    UI.sw = null;
    session().then(function (a) {
      if (!a) throw new Error("Sign in again, then choose the plan.");
      return fetch("api/stripe-checkout", { method: "POST", headers: { authorization: "Bearer " + a.access_token, "content-type": "application/json" }, body: JSON.stringify(yes ? { tier: t, confirm: true, src: UI.src || undefined } : { tier: t, period: UI.period || undefined, src: UI.src || undefined }), cache: "no-store" });
    }).then(function (r) { return r.json().then(function (j) { if (!r.ok || !(j.url || j.confirm || j.changed)) throw new Error(j.error || "Checkout could not be opened."); return j; }); })
      .then(function (j) {
        if (j.url) { location.assign(j.url); return; }
        UI.busy = false;
        if (j.confirm) { UI.sw = { from: j.confirm.from, to: j.confirm.to }; say(""); return; }
        paid("Plan changed to " + name(j.tier) + ". Switching it on…");
      }, function (err) { UI.busy = false; say(String(err && err.message || err)); });
  }
  function switchHtml() {
    var f = name(UI.sw.from), to = name(UI.sw.to);
    return '<div class="trsoon trsw" role="note"><p><b>Switch from ' + esc(f) + " to " + esc(to) + "?</b> Your " + esc(f) + " plan becomes " + esc(to) +
      " now. The card on your plan is charged the difference for the rest of this billing period, then the " + esc(to) +
      " price at each renewal. You keep one plan and one bill.</p>" +
      '<div class="trbtns"><button type="button" class="refresh primary" data-tr="swyes">Switch to ' + esc(to) + '</button><button type="button" class="refresh" data-tr="swno">Keep ' + esc(f) + "</button></div></div>";
  }
  function soonHtml(what) {
    return '<p class="trsoon" role="note"><b>' + esc(what) + " open soon.</b> No payment can be taken yet, so nobody is charged. " +
      'To hear when they open, email <a href="mailto:' + ASK + '?subject=' + encodeURIComponent("OSAP paid plans") + '">' + ASK + "</a>.</p>";
  }

  /* ---------- Settings > Plan and sign-in ---------- */
  var WHAT = {
    free: "The map for every country, search, weather, warnings, floods, earthquakes and storms, headline news with source links, the full reporting trail behind the most-carried stories, key dates, and Protected mode.",
    full: "Everything in Free, plus the claim ledger with its \"how many voices\" count, the reporting data sets (conflict, border, insurgency, crime, health, infrastructure, transport, social media), the map overlays, history, Route, Area, Point, Watch and 3D, the news archive back to April 2013, Med plan, Evac and Comms planning, the landing zone finder, terrain analysis, push alerts to your phone, My work, the Report builder (SITREP) and OSIR, AI area summaries and reports, daily and event summaries, claims and captures, and the crisis-response reference data (embassies, airports, seaports, hospitals and crossings).",
  };
  function render() {
    if (!BOX || BOX.hidden) return;
    /* me: the plan paid for or given; on a free trial that is still Free, so every buy button works */
    var dis = UI.busy ? " disabled" : "", me = payTier(), tr = CFG.trial, onTrial = trialOf(CFG);
    var wall = isWall(), terms = UI.mode === "terms" && needTerms(), stay = wall || UI.recover || terms;
    var title = terms ? "Terms of Service" : UI.mode === "newpw" ? (UI.recover ? "Choose a new password" : "Change password") : wall ? (UI.mode === "signup" ? "Create your OSAP account" : "Sign in to OSAP") : UI.mode === "users" ? "Users" : UI.mode === "support" ? "Support" : UI.mode === "qa" ? "QA note" : UI.mode === "team" ? "Team and organization" : UI.mode === "teaminvite" ? "You are invited to a team" : UI.mode === "teamtour" ? "Your team" : UI.mode === "teamoffer" ? "Another OSAP plan of yours" : UI.mode === "delete" ? "Delete my account" : "Plan and sign-in";
    /* the sign-in screen is the first thing people see: the logo and name above the form, as on the loading screen */
    var h = '<div class="cbox">' + (wall ? '<div class="trbrand"><img src="assets/logo-cover.webp" alt=""><span>AXIOM OSAP</span></div>' : "") +
      /* a shared story comes first: it is what the link promised, and the heading belongs to the form under it */
      (wall && (UI.mode === "signin" || UI.mode === "signup") ? '<div id="tr-shared"></div>' : "") + '<div class="chead"><h2 id="tr-h">' + title + "</h2>" + (stay ? "" : '<button type="button" class="x" aria-label="Close">&times;</button>') + "</div>" +
      '<p class="trmsg" role="status"' + (UI.msg ? "" : " hidden") + ">" + esc(UI.msg) + "</p>";
    /* the first screen a new visitor sees: what OSAP is, then what an account costs (early access: Full free, tools/owner.mjs) */
    if (wall && (UI.mode === "signin" || UI.mode === "signup")) h += (askedPlan() || '<p class="trpitch">See beyond the headlines. Every report in OSAP links back to its source, on one map of every country.</p>') +
      (CFG.early ? '<p class="trsoon" role="note"><b>Early access: Full is free for every account until paid plans open.</b> No card needed.</p>' : "") +
      (tr && tr.state === "signup" && !STORE ? '<p class="trsoon" role="note"><b>New accounts can try Full free for ' + tr.days + " days.</b> No card needed.</p>" : "") +
      (UI.mode === "signin" ? "<p>Sign in, or create a free account with your email.</p>" : "");
    if (terms) {
      h += "<p>Signed in as <b>" + esc(CFG.email || "") + "</b>. Before you go on, please read our " + legalLinks(" and ") + ". You agree to them once, and again only when they change.</p>" +
        '<form data-tr-form="terms">' + '<label class="trcheck trterms"><input type="checkbox" name="agree" required><span>I have read and agree to the ' + legalLinks(" and ") + "</span></label>" +
        '<div class="trbtns"><button type="submit" class="refresh primary"' + dis + '>Agree and continue</button><button type="button" class="refresh" data-tr="signout"' + dis + ">Sign out</button></div></form>";
    } else if (UI.mode === "users") {
      h += usersHtml();
    } else if (UI.mode === "support") {
      h += supportHtml();
    } else if (UI.mode === "qa") {
      h += qaHtml();
    } else if (UI.mode === "team") {
      h += teamHtml();
    } else if (UI.mode === "teaminvite") {
      h += inviteHtml();
    } else if (UI.mode === "teamtour") {
      h += tourHtml();
    } else if (UI.mode === "teamoffer") {
      h += offerHtml();
    } else if (UI.mode === "delete") {
      h += deleteHtml();
    } else if (UI.mode === "signin" || UI.mode === "signup") {
      var up = UI.mode === "signup";
      h += '<form data-tr-form="' + UI.mode + '"><label>Email<input type="email" name="email" autocomplete="username" autocapitalize="none" spellcheck="false" required value="' + esc(UI.email || "") + '"></label>' +
        '<label>Password' + (up ? " (at least 8 characters)" : "") + '<input type="password" name="password" minlength="8" autocomplete="' + (up ? "new-password" : "current-password") + '" required></label>' +
        (up ? '<label class="trcheck trterms"><input type="checkbox" name="agree" required><span>I have read and agree to the ' + legalLinks(" and ") + "</span></label>" : "") +
        '<div class="trbtns"><button type="submit" class="refresh primary"' + dis + ">" + (up ? "Create account" : "Sign in") + "</button>" +
        '<button type="button" class="refresh" data-tr="' + (up ? "signin" : "signup") + '"' + dis + ">" + (up ? "I have an account" : "Create an account") + "</button>" +
        (up ? "" : '<button type="button" class="refresh" data-tr="forgot"' + dis + ">Forgot password</button>") + (wall ? "" : '<button type="button" class="refresh" data-tr="plans">Back</button>') + "</div></form>";
    } else if (UI.mode === "newpw") {
      /* the hidden email lets a password manager save the new password under the right account */
      h += '<form data-tr-form="newpw"><input type="email" name="username" autocomplete="username" value="' + esc(CFG.email || "") + '" hidden readonly>' +
        (UI.recover ? "<p>Signed in as <b>" + esc(CFG.email || "") + "</b> from the reset link. Choose the password you will sign in with from now on.</p>"
          : '<label>Current password<input type="password" name="current" autocomplete="current-password" required></label>') +
        '<label>New password (at least 8 characters)<input type="password" name="password" minlength="8" autocomplete="new-password" required></label>' +
        '<div class="trbtns"><button type="submit" class="refresh primary"' + dis + ">Save password</button>" +
        (UI.recover ? "" : '<button type="button" class="refresh" data-tr="plans">Back</button>') + "</div></form>";
    } else {
      h += CFG.signedIn ? '<p>Signed in as <b>' + esc(CFG.email || "") + "</b>. Your plan: <b>" + esc(CFG.seat ? "Team" : name(tier())) + "</b>" +
          (CFG.seat ? " (Full on a team seat" + (CFG.owner ? ", and you are the owner" : "") + ", paid through " + esc(String(CFG.seat.until).slice(0, 10)) + ")"
            : CFG.owner ? " (owner)" : CFG.early ? " (early access)" : CFG.beta && CFG.beta.tester ? " (beta tester)" : CFG.beta ? " (beta tester code" + (CFG.beta.until ? ", until " + esc(String(CFG.beta.until).slice(0, 10)) : "") + ")" : onTrial ? (onTrial.held ? " (free trial, runs on for now)" : " (free trial, ends " + esc(day(onTrial.until)) + ")") : "") + ".</p>"
        : '<p class="obs">You are using the Free plan. Sign in to use a plan you have paid for.</p>';
      if (CFG.signedIn && CFG.beta && CFG.beta.tester) h += '<p class="trtester">' + testerLine() + "</p>";
      if (CFG.signedIn && CFG.testerOver && !CFG.qa) h += '<p class="trtester">Your beta tester code ended on ' + fmt(CFG.testerOver) + ". A code ends after 7 days without a QA note. Ask for a new one to carry on testing.</p>";
      /* early access (tools/owner.mjs earlyAccess): every account has Full until paid plans open */
      if (CFG.signedIn && CFG.early && !CFG.owner) h += '<p class="trsoon" role="note"><b>Early access: Full is free for every account until paid plans open.</b> When they open, you can keep Full by choosing a plan, or carry on with Free.</p>';
      h += trialHtml(dis);
      if (UI.sw && CFG.signedIn) h += switchHtml();
      var soon = TIERS.some(function (t) { return rank(t) > rank(me) && !payOn(t); });
      if (STORE) h += '<p class="obs trstore">' + STORE_NOTE + "</p>" + '<div class="trplans">' + TIERS.map(function (t) {
        var cur = t === me;
        return '<div class="trplan' + (cur ? " cur" : "") + '"><h3>' + esc(name(t)) + curTag(t, cur) + "</h3><p>" + esc(WHAT[t]) + "</p></div>";
      }).join("") + "</div>";
      else {
      if (soon) h += soonHtml("Paid plans");
      var need = UI.need && rank(UI.need) > rank(me) ? UI.need : null;
      h += '<div class="trplans' + (need ? " hasneed" : "") + '">' + TIERS.map(function (t) {
        var cur = t === me, up = rank(t) > rank(me), nd = t === need ? " need" : "", ndTag = nd ? " <i>" + esc(UI.needWhy || "the plan you need") + "</i>" : "";
        if (up && !payOn(t)) return '<div class="trplan' + nd + '"><h3>' + esc(name(t)) + ndTag + "</h3>" + (CFG.rules.prices && CFG.rules.prices[t] ? '<p class="trprice">' + esc(CFG.rules.prices[t]) + "</p>" : "") + "<p>" + esc(WHAT[t]) + "</p>" +
          '<button type="button" class="refresh" disabled>Opens soon</button></div>';
        return '<div class="trplan' + (cur ? " cur" : "") + nd + '"><h3>' + esc(name(t)) + curTag(t, cur) + ndTag + "</h3>" + (CFG.rules.prices && CFG.rules.prices[t] ? '<p class="trprice">' + esc(CFG.rules.prices[t]) + "</p>" : "") + "<p>" + esc(WHAT[t]) + "</p>" +
          (up && me === "free" && yearOn(t) ? '<div class="trbtns trpay"><button type="button" class="refresh primary" data-tr-buy="' + t + '" data-tr-period="year" aria-label="Choose ' + esc(name(t)) + ', paid yearly"' + dis + ">Yearly</button>" +
            '<button type="button" class="refresh" data-tr-buy="' + t + '" aria-label="Choose ' + esc(name(t)) + ', paid monthly"' + dis + ">Monthly</button></div>" :
          up ? '<button type="button" class="refresh primary" data-tr-buy="' + t + '"' + dis + ">" + (me === "free" ? "Choose " : "Switch to ") + esc(name(t)) + "</button>" : "") + "</div>";
      }).join("") + "</div>";
      /* the auto-renewal terms beside the buy buttons, before any payment details are asked for (ROSCA; California's
         automatic renewal law): what renews, how often, at what price, and how to cancel online (terms.html section 6) */
      if (TIERS.some(function (t) { return rank(t) > rank(me) && payOn(t); })) h += '<p class="obs trrenew">Full <b>renews automatically</b> every month or year, at the price shown at checkout plus any tax, until you cancel. ' +
        "Cancel online at any time under Manage or cancel plan and keep your plan to the end of the period you paid for. Full refund within 14 days of any charge. By choosing a plan you agree to the " +
        '<a href="terms.html" target="_blank" rel="noopener noreferrer">Terms of Service</a> and <a href="refunds.html" target="_blank" rel="noopener noreferrer">Refund Policy</a>.</p>';
      }
      h += '<div class="trbtns">' + (CFG.signedIn ? '<button type="button" class="refresh" data-tr="newpw"' + dis + ">Change password</button>" +
          '<button type="button" class="refresh" data-tr="signout"' + dis + ">Sign out</button>" +
          (CFG.step ? '<button type="button" class="refresh" data-tr="passkeys"' + dis + ">Owner passkeys</button>" : "") +
          (CFG.owner || CFG.step ? "" : '<button type="button" class="refresh" data-tr="delete"' + dis + ">Delete my account</button>")
        : '<button type="button" class="refresh primary" data-tr="signin">Sign in</button><button type="button" class="refresh" data-tr="signup">Create an account</button>') + "</div>";
      if (CFG.signedIn && me !== "free" && !CFG.owner && !CFG.beta && !CFG.early && !CFG.seat && !STORE) h += '<p class="obs">To change your card, see invoices or cancel your plan: <a href="https://billing.stripe.com/p/login/28E3cx5XPbBF5PF36V7Re00" target="_blank" rel="noopener noreferrer">Manage or cancel plan</a>. Sign in there with the email you paid with.</p>';
      if (!STORE) h += teamPlansHtml();
      /* a beta tester code from the owner (tools/codes.mjs) */
      if (CFG.signedIn && me !== "full") h += '<form data-tr-form="code" class="trcode"><label>Beta tester code<input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="BETA-XXXX-XXXX-XXXX" required></label>' +
        '<div class="trbtns"><button type="submit" class="refresh"' + dis + ">Use code</button></div></form>";
    }
    /* shown reviews under the sign-in form (assets/osap-reviews.js) */
    if (wall) h += '<div id="tr-reviews"></div>';
    /* Google Play Misleading Claims policy (rejection 23 Dec 2026): an easy-to-see line that OSAP is not a government app */
    h += '<p class="trlegal trgov">AXIOM OSAP is an independent app from Axiom Intelligence Systems LLC. It is not a government app and does not represent any government entity. Government information in OSAP links to its official source. <a href="sources.html" target="_blank" rel="noopener noreferrer">See every government source</a>.</p>';
    h += '<p class="trlegal"><a href="terms.html" target="_blank" rel="noopener noreferrer">Terms</a> · <a href="privacy.html" target="_blank" rel="noopener noreferrer">Privacy</a> · <a href="refunds.html" target="_blank" rel="noopener noreferrer">Refunds</a></p>';
    BOX.className = wall ? "trwall" : UI.mode === "qa" ? "trqaform" : "";
    BOX.innerHTML = h + "</div>";
    if (wall && W.OSAP_SHARED) W.OSAP_SHARED.wall(BOX.querySelector("#tr-shared")); /* the story a shared link names */
    if (wall && W.OSAP_REVIEWS) W.OSAP_REVIEWS.wall(BOX.querySelector("#tr-reviews"));
    var f = BOX.querySelector("input:not([hidden])"); if (f && UI.mode !== "plans") { if (f.value && UI.mode !== "newpw") f = BOX.querySelector('input[type="password"]') || f; f.focus({ preventScroll: !!BOX.querySelector(".shcard") }); /* a shared story above the form stays in view */ }
  }
  function curTag(t, cur) {
    var w = trialOf(CFG) ? (t === "full" ? "on your free trial now" : cur ? (t === "free" ? "after the trial" : "your plan after the trial") : "") : cur ? (CFG.seat ? "your plan, through your team" : "your plan") : "";
    return w ? " <i>" + w + "</i>" : "";
  }
  /* the free trial at the top of the plans: the offer, the days left, or that it is over. Inside the Google Play app nothing is
     offered or sold, so only the end date shows. */
  var TRIAL_SHUT = "Paid plans are not open right now. If that is still so when your 14 days end, your trial runs on until they open, and then for seven more days.";
  function trialHtml(dis) {
    var t = CFG.signedIn && CFG.trial, sell = !STORE && payOn("full"), P = (CFG.rules && CFG.rules.prices) || {};
    if (!t) return "";
    if (t.state === "offer") return STORE ? "" : '<div class="trtrial"><h3>Try Full free for ' + t.days + " days</h3>" +
      "<p>You need no card. After " + t.days + " days your account goes back to Free by itself, and nothing is charged.</p>" + (t.paused ? "<p>" + TRIAL_SHUT + "</p>" : "") +
      '<div class="trbtns"><button type="button" class="refresh primary" data-tr="trial"' + dis + ">Start my " + t.days + " days</button></div>" +
      '<p class="obs">One trial for each account. The ' + t.days + " days begin when you press the button.</p></div>";
    if (t.state === "on" && t.held) return '<div class="trtrial"><h3>Your free trial of Full runs on for now</h3><p>Your ' + t.days + " days are over, but paid plans are not open right now, so you keep Full. You are not charged.</p>" +
      "<p>When paid plans open again, your trial runs for seven more days. We show you the end date here and on Today" + (t.paid ? ", and then your plan is " + esc(name(t.paid)) : "") + ".</p></div>";
    if (t.state === "on") return '<div class="trtrial"><h3>Your free trial ' + (t.ending ? "ends soon: " : "of Full ends on ") + esc(day(t.until)) + "</h3>" +
      (t.paid ? "<p>You have paid for " + esc(name(t.paid)) + ". You keep Full until the trial ends, then your plan is " + esc(name(t.paid)) + ".</p>"
        : "<p>You are not charged. When it ends, your account goes back to Free by itself.</p>" +
          (t.paused ? "<p>" + TRIAL_SHUT + "</p>" : "") + (t.ranOn ? "<p>Paid plans are open again, so your trial has its last seven days.</p>" : "") +
          (sell && P.full ? "<p>To keep Full, choose it below: <b>" + esc(P.full) + "</b>.</p>" : "")) + "</div>";
    if (t.state === "over") return '<p class="obs trtrialover">Your free trial of Full ended on ' + esc(day(t.ended)) + ". Nothing was charged." + (sell ? " To have Full again, choose it below." : "") + "</p>";
    return "";
  }
  /* on the sign-in screen, for someone who came by a plan link: what they came for, before the form asks who they are. The
     price is the one the server gives (CFG.rules, tools/tiers.mjs), so it can never differ from the plans sheet. */
  var SAMPLE = "https://axiom-intelligence-systems.com/claim-trail/issue-01.html";
  var ASKED = {
    full: "Everything in Free, plus the claim ledger with its \"how many voices\" count, the reporting data sets, the map tools, the news archive back to April 2013, the planning tools, written summaries and reports, and push alerts to your phone.",
    team: "Full for every seat, plus team alert areas, an activity log, and an admin who decides who is in.",
  };
  function askedPlan() {
    var r = planLink(), R = CFG.rules || {}; if (!r) return "";
    var T = R.business && R.business.team;
    var price = r.t === "team" ? (T ? "US$" + T.seat.year + " a seat a year or US$" + T.seat.month + " a seat a month, " + T.minSeats + " seats or more" : "") : (R.prices && R.prices[r.t]) || "";
    if (!price) return "";
    return '<div class="trasked"><h3>OSAP ' + esc(r.t === "team" ? "Team" : name(r.t)) + '</h3><p class="trprice">' + esc(price) + "</p>" + (r.was === "mid" ? "<p>Your link was for the Mid plan, which is no longer sold. The trail behind a story and key dates are now free. Full has everything else Mid had, at the price shown here.</p>" : "") + "<p>" + esc(ASKED[r.t]) + "</p>" +
      '<p><a href="' + SAMPLE + '" target="_blank" rel="noopener noreferrer">Read a finished trail first</a> (no account needed)</p></div>' +
      '<p class="obs">After you sign in, this plan is ready to choose. Nothing is charged until you finish checkout.</p>';
  }
  /* the sign-in screen: the gate is on and nobody is signed in, so nothing on the page can load */
  function isWall() { return !!CFG && !CFG.signedIn; }
  /* a plan link kept on this device (above): once signed in and agreed to the Terms, the plans open with that plan ready,
     once. A link to a plan the account already has, or a lower one, is simply forgotten. */
  function planLink() {
    if (STORE) return null;
    var r = lGet(K_PLINK); if (r && r.t === "mid") { r.was = "mid"; r.t = "full"; }
    if (!r || !ASKED[r.t] || !(Date.now() - Number(r.at) < PLINK_DAYS * 86400000)) { if (r) lSet(K_PLINK, null); return null; }
    return r;
  }
  function showPlanLink() {
    if (!CFG || !CFG.signedIn || needTerms() || UI.recover) return false;
    var r = planLink(); if (!r) return false;
    lSet(K_PLINK, null);
    if (r.t === "team") { if (CFG.seat) return false; open("plans"); UI.mode = "team"; TM.data = null; TM.cases = null; render(); loadTeam(); return true; }
    if (rank(r.t) <= rank(payTier())) return false;
    UI.src = r.src || null;
    open("plans", (r.was === "mid" ? "Your link was for the Mid plan, which is no longer sold. The trail behind a story and key dates are now free. Full has everything else Mid had. The price and button are" : "You followed a link to the " + name(r.t) + " plan. Its button is") + " below. Nothing is charged until you finish Stripe's checkout.", r.t, "the plan in your link");
    return true;
  }
  /* signed in but not yet agreed to this version of the Terms (tools/terms.mjs): OSAP waits on the Terms screen until then */
  function needTerms() { return !!CFG && CFG.signedIn && !!CFG.terms && !CFG.terms.accepted; }
  function legalLinks(and) {
    var a = function (href, t) { return '<a href="' + href + '" target="_blank" rel="noopener noreferrer">' + t + "</a>"; };
    return a("terms.html", "Terms of Service") + ", " + a("privacy.html", "Privacy Policy") + and + a("refunds.html", "Refund Policy");
  }
  function fmt(t) { return t ? esc(String(t).replace("T", " ").replace(/:\d\d(\.\d+)?Z$/, "Z")) : "never"; }
  /* last sign-in: empty means OSAP has no record (it keeps one only from 2026-12-13, tools/owner.mjs lastSignInOf) */
  function fmtSignIn(t) { return t ? fmt(t) : "not recorded"; }
  /* Sort by any column (owner 2026-12-08: "sort these according to the columns data as i see fit"): a header is a button,
     the first click sorts one way, the next the other; empty values ("never", "not yet", no note) always go last. The choice
     is kept on this device. */
  var SORT_KEY = "osap.users.sort", PLAN_RANK = { full: 4, team: 3, free: 1 };
  var COLS = {
    users: [["email", "Email"], ["plan", "Plan"], ["lastSeen", "Last used"], ["lastSignIn", "Last sign-in"], ["joined", "Joined"], ["confirmed", "Confirmed"], ["terms", "Terms agreed"]],
    codes: [["forEmail", "For"], ["note", "Note"], ["tester", "Kind"], ["last4", "Code ends in"], ["made", "Made"], ["until", "Ends"], ["usedBy", "Used by"], ["lastNote", "Last QA note"], ["runsOut", "Runs out"], ["state", "State"]]
  };
  var CODE_STATE = { "in use": 6, "not checked": 5, "not used yet": 4, expired: 3, ended: 2, off: 1 };
  function sortVal(t, k, r) {
    if (t === "users") {
      if (k === "email") return String(r.email || "").toLowerCase() || null;
      if (k === "plan") return (r.owner ? 10 : 0) + (PLAN_RANK[r.team ? "team" : r.tier] || 0);
      if (k === "confirmed") return r.confirmed ? 1 : 0;
      return r[k] || null; /* ISO times sort as text */
    }
    if (k === "forEmail" || k === "note" || k === "usedBy" || k === "last4") return String(r[k] || "").toLowerCase() || null;
    if (k === "until") return r.until || "9999"; /* no end sorts as the latest end */
    if (k === "tester") return r.tester ? 1 : 0;
    if (k === "state") return CODE_STATE[r.state] || 0;
    return r[k] || null;
  }
  function sortState(t) {
    if (!UI.sort) { var kept = lGet(SORT_KEY); UI.sort = kept && typeof kept === "object" ? kept : {}; }
    return UI.sort[t] || null;
  }
  function sorted(t, rows) {
    var st = sortState(t); if (!st) return rows;
    var d = st.d === "asc" ? 1 : -1;
    return rows.map(function (r, i) { return { r: r, i: i, v: sortVal(t, st.k, r) }; }).sort(function (a, b) {
      if (a.v == null && b.v == null) return a.i - b.i;
      if (a.v == null) return 1; if (b.v == null) return -1;
      return (a.v < b.v ? -d : a.v > b.v ? d : 0) || a.i - b.i;
    }).map(function (x) { return x.r; });
  }
  function headRow(t, extra) {
    var st = sortState(t);
    return "<thead><tr>" + COLS[t].map(function (c) {
      var on = st && st.k === c[0], dir = on ? (st.d === "asc" ? "ascending" : "descending") : "none";
      return '<th aria-sort="' + dir + '"><button type="button" class="trsort" data-tr-sort="' + t + ":" + c[0] + '" title="Sort by ' + c[1] + '">' + c[1] +
        '<span aria-hidden="true">' + (on ? (st.d === "asc" ? " \u25b2" : " \u25bc") : "") + "</span></button></th>";
    }).join("") + (extra || "") + "</tr></thead>";
  }
  function setSort(spec) {
    var p = String(spec).split(":"), t = p[0], k = p[1];
    if (!COLS[t] || !COLS[t].some(function (c) { return c[0] === k; })) return;
    var st = sortState(t);
    /* text columns start A to Z; dates, plans and states start newest or highest first */
    var first = (k === "email" || k === "forEmail" || k === "note" || k === "usedBy" || k === "last4") ? "asc" : "desc";
    UI.sort[t] = { k: k, d: st && st.k === k ? (st.d === "asc" ? "desc" : "asc") : first };
    lSet(SORT_KEY, UI.sort);
    render();
  }
  /* how the 14-day free trials are going (tools/trial.mjs trialSummary): counts, with our own accounts left out */
  function trialsHtml(t) {
    if (!t) return "";
    if (!t.started) return '<p class="trtrials"><b>Free trials:</b> none started yet.</p>';
    return '<p class="trtrials"><b>Free trials:</b> ' + t.started + " started, " + t.running + " running" + (t.held ? " (" + t.held + " kept on while checkout is paused)" : "") + ", " + t.ended + " ended. <b>" + t.bought + " bought a plan</b>, " + t.paying_now + " paying now. " +
      (t.review_due ? "<b>" + t.review_at + " have started: time to review the trial.</b>" : "Review after the first " + t.review_at + ".") + "</p>";
  }
  function usersHtml() {
    var u = UI.users;
    if (!u) return '<p class="obs">Loading the list of accounts…</p>';
    var st = sortState("users");
    return "<p>" + u.count + (u.count === 1 ? " account" : " accounts") + (st ? "" : ", most recently active first") + ". Choose a column heading to sort by it. Times are Zulu. Last used is updated at most once an hour.</p>" + trialsHtml(u.trials) +
      '<div class="trusers"><table>' + headRow("users") + "<tbody>" +
      sorted("users", u.users).map(function (r) {
        return "<tr><td>" + esc(r.email) + (r.owner ? " <i>owner</i>" : "") + "</td><td>" + esc(r.team ? "Team" : r.trial ? (r.trialHeld ? "Full (trial, kept on)" : "Full (trial to " + String(r.trial).slice(0, 10) + ")") : name(r.tier)) + "</td><td>" + fmt(r.lastSeen) + "</td><td>" + fmtSignIn(r.lastSignIn) +
          "</td><td>" + fmt(r.joined) + "</td><td>" + (r.confirmed ? "yes" : "no") + "</td><td>" + (r.terms ? fmt(r.terms) : "not yet") + "</td></tr>";
      }).join("") + "</tbody></table></div>" +
      '<div class="trbtns"><button type="button" class="refresh" data-tr="users">Refresh</button></div>' + codesHtml();
  }
  /* the account a new code is for: only existing accounts from the Users list, never a typed email (owner 2026-10-27) */
  function forHtml() {
    var us = ((UI.users && UI.users.users) || []).filter(function (r) { return r.email && !r.owner; })
      .sort(function (a, b) { return String(a.email).localeCompare(String(b.email)); });
    if (!us.length) return '<form data-tr-form="mkcode"><p class="obs">No accounts to make a code for yet. Ask your tester to create an account, then press Refresh.</p>';
    return '<form data-tr-form="mkcode"><label>Email it is for<select name="for" required><option value="">Pick an account</option>' +
      us.map(function (r) { return '<option value="' + esc(r.email) + '">' + esc(r.email) + (r.confirmed ? "" : " (not confirmed yet)") + "</option>"; }).join("") + "</select></label>";
  }
  /* beta tester codes: made here, shown once, each works for one account; turning one off takes Full away again */
  function codesHtml() {
    var c = UI.codes, h = "<h3>Beta tester codes</h3><p>A code works only for the account you pick, so the person creates an account first, then types the code in Settings &gt; Plan and sign-in.</p>" +
      "<p><b>Beta tester</b>: Full and the QA button. It ends by itself after 7 days in a row without a QA note, which includes anyone who stops opening OSAP. <b>Full only</b>: no QA button, and it stays on until its end date or until you turn it off.</p>" +
      "<p>An account already on Full has no box to type a code in. If it is on an older code, turn that one off first.</p>" +
      forHtml() + '<label>Kind of code<select name="kind"><option value="tester">Beta tester (Full and the QA button)</option><option value="full"' + (UI.codeKind === "full" ? " selected" : "") + ">Full only</option></select></label>" + '<label>Note (optional, only you see this)<input name="note" maxlength="80" autocomplete="off"></label>' +
      '<label>Ends (leave empty for no end)<input type="date" name="until"></label><div class="trbtns"><button type="submit" class="refresh primary"' + (UI.busy ? " disabled" : "") + ">Make a code</button></div></form>";
    if (UI.newCode) h += '<div class="trnewcode"><p>New code, shown only now. Copy it and send it to your tester:</p><p><code>' + esc(UI.newCode) + '</code> <button type="button" class="refresh" data-tr="copy">Copy</button></p></div>';
    if (!c) return h + '<p class="obs">Loading the codes…</p>';
    if (!c.codes.length) return h + '<p class="obs">No codes yet.</p>';
    return h + '<div class="trusers"><table>' + headRow("codes", "<th></th>") + "<tbody>" +
      sorted("codes", c.codes).map(function (r) {
        return "<tr><td>" + esc(r.forEmail || "any account") + "</td><td>" + esc(r.note || "") + "</td><td>" + (r.tester ? "Beta tester" : "Full only") + "</td><td>…" + esc(r.last4) + "</td><td>" + fmt(r.made) + "</td><td>" + (r.until ? esc(String(r.until).slice(0, 10)) : "no end") + "</td><td>" + esc(r.usedBy || "") +
          "</td><td>" + (r.tester && r.usedBy ? (r.lastNote ? esc(String(r.lastNote).slice(0, 10)) : r.runsOut ? "none yet" : "") : "") + "</td><td>" + (r.runsOut ? fmt(r.runsOut) : "") +
          "</td><td>" + esc(r.state) + "</td><td>" + (r.state === "off" ? "" : '<button type="button" class="refresh" data-tr-off="' + esc(r.id) + '">Turn off</button>') + "</td></tr>";
      }).join("") + "</tbody></table></div>";
  }
  /* ---------- Support (owner and support staff; tools/support.mjs decides, netlify/functions/osap-admin.mjs acts) ---------- */
  function adminApi(body) {
    return session().then(function (a) {
      if (!a) throw new Error("Sign in again first.");
      return fetch("api/osap-admin", { method: "POST", headers: { authorization: "Bearer " + a.access_token, "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || "Support did not answer (" + r.status + ")."); return j; });
    });
  }
  function opId() {
    var b = new Uint8Array(12); (W.crypto || {}).getRandomValues ? W.crypto.getRandomValues(b) : b.forEach(function (_, i) { b[i] = Math.random() * 256; });
    return "op-" + Array.prototype.map.call(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
  }
  var STAFF = { owner: "Owner", support: "Support" };
  var SUPCMD = { lookup: "Look up", confirm: "Confirm email", reset: "Password reset email", comp: "Give free plan", uncomp: "End free plan", staff: "Support access" };

  /* ---------- QA note (staff testers; tools/qa_notes.mjs decides who, netlify/functions/osap-qa.mjs saves) ----------
     owner 2026-12-06: testers leave a note on any feature as they check it. The note keeps where the tester was (the screen,
     the country and tab, the page path without its query or hash, the app version, the device size) and goes only to OSAP's
     server, never to GitHub. The button shows only when the account answer says qa; the server checks every call again. */
  function qaApi(body) {
    return session().then(function (a) {
      if (!a) throw new Error("Sign in again first.");
      return fetch("api/osap-qa", { method: "POST", headers: { authorization: "Bearer " + a.access_token, "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || "The QA log did not answer (" + r.status + ")."); return j; });
    });
  }
  function txt(el) { return el ? String(el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60) : ""; }
  function seen(el) { return !!(el && el.offsetParent !== null && !el.closest("#tierdlg")); }
  /* where the tester is, read from the page before the note form covers it */
  function qaContext() {
    /* the open window's own title (Med plan, Route, Settings…), else Today when it is up, else the map */
    var hs = Array.prototype.filter.call(D.querySelectorAll('[role="dialog"]:not(#tierdlg) h2'), seen);
    var today = W.OSAP_TODAY && W.OSAP_TODAY.isOpen && W.OSAP_TODAY.isOpen();
    var cc = D.querySelector('#country-seg [aria-current="true"]');
    var tab = D.querySelector('#view-seg button[aria-selected="true"]');
    var top = hs.length ? hs[hs.length - 1] : null;
    /* an open report covers all of that; only the country report is named, since others can be owner-only */
    var rep = D.documentElement.classList.contains("briefing") ? (D.querySelector("#brief #report") ? "Country report" : "Report page") : "";
    /* an owner-only tool's own window is not named in the note (the QA log is read by the team) */
    var ctx = { screen: rep && !top ? rep : top ? (top.closest(LOCKED_HIDE) ? "Owner-only tool" : txt(top)) : today ? "Today" : "Map", view: [txt(cc), txt(tab)].filter(Boolean).join(" > "),
      path: location.pathname, device: (/iPhone|iPad|Android|Windows|Mac/.exec(navigator.userAgent || "") || ["other"])[0] + " " + W.innerWidth + "x" + W.innerHeight, version: "" };
    if (!ctx.view) ctx.view = String(D.title || "").slice(0, 60);
    return ctx;
  }
  /* a beta tester's code (tools/codes.mjs): it ends 7 days after the last QA note, so the tester is told the day, and the
     button counts down through the last two days */
  function testerLine() {
    var b = CFG.beta;
    if (b.until && Date.parse(b.until) <= Date.parse(b.runsOut)) return "Your beta tester code ends on " + fmt(b.runsOut) + ".";
    return (b.lastNote ? "Your last QA note was " + fmt(b.lastNote) + "." : "You have not sent a QA note yet.") + " Send one by <b>" + fmt(b.runsOut) + "</b> to keep your beta tester access. Each note gives you another 7 days.";
  }
  function fabText() {
    var b = CFG && CFG.beta, d = b && b.tester ? Math.ceil((Date.parse(b.runsOut) - Date.now()) / 864e5) : 99;
    return d >= 1 && d <= 2 ? "QA " + d + "d" : "QA";
  }
  function qaVersion() {
    return (W.caches && caches.keys ? caches.keys() : Promise.resolve([])).then(function (ks) {
      var k = ks.filter(function (x) { return /^asap-shell-/.test(x); }).sort().pop(); return k ? k.slice(11) : "";
    }, function () { return ""; });
  }
  function qaOpen() {
    if (!CFG || !CFG.qa) return;
    if (UI.qaBusy) return;
    var Q = UI.qa = { ctx: qaContext(), op: opId(), feats: UI.qaFeats || null, shooting: true };
    qaVersion().then(function (v) { Q.ctx.version = v; });
    var fab = D.getElementById("osap-qa-fab"); UI.qaBusy = true; if (fab) fab.textContent = "…";
    /* the picture is taken before the form covers the screen */
    qaCapture().then(function (r) {
      UI.qaBusy = false; if (fab) fab.textContent = fabText();
      Q.shooting = false; if (r) { Q.shot = r.url; Q.lockedOut = r.lockedOut; }
      open("qa");
    });
    if (!Q.feats) qaApi({ cmd: "features" }).then(function (j) { UI.qaFeats = Q.feats = (j.features || []).filter(function (f) { return !f.retired; }); /* retired: left the app, kept on the list for old ticks */ render(); }, function () { Q.feats = []; render(); });
  }
  function qaHtml() {
    var Q = UI.qa || {}, c = Q.ctx || {}, dis = UI.busy ? " disabled" : "";
    var opts = '<option value="">Not sure / not on the list</option>', area = null;
    (Q.feats || []).forEach(function (f) {
      if (f.area !== area) { opts += (area ? "</optgroup>" : "") + '<optgroup label="' + esc(f.area) + '">'; area = f.area; }
      opts += '<option value="' + esc(f.id) + '"' + (Q.feature === f.id ? " selected" : "") + ">" + esc(f.name) + " (" + esc(name(f.tier)) + ")</option>";
    });
    if (area) opts += "</optgroup>";
    var h = '<p class="obs">Goes to the private QA log on the team site. Customers never see this.</p>' + (CFG.beta && CFG.beta.tester ? '<p class="trtester">' + testerLine() + "</p>" : "") +
      '<p class="trqa">Where: <b>' + esc(c.screen || "Map") + "</b>" + (c.view ? " &middot; " + esc(c.view) : "") + " &middot; " + esc(c.device || "") + "</p>" +
      '<form data-tr-form="qanote"><label>Feature' + (Q.feats ? "" : " (loading the list…)") + '<select name="feature">' + opts + "</select></label>" +
      '<label>Kind<select name="kind">' + [["bug", "Bug: something is wrong"], ["ux", "Hard to use or unclear"], ["question", "Question"], ["works", "Checked: works"]].map(function (k) {
        return '<option value="' + k[0] + '"' + (Q.kind === k[0] ? " selected" : "") + ">" + k[1] + "</option>"; }).join("") + "</select></label>" +
      '<label>What you found<textarea name="text" rows="5" maxlength="1000" required placeholder="What you did, what you expected, what happened">' + esc(Q.text || "") + '</textarea></label>' +
      qaShotHtml(Q) +
      /* a failed send says so next to the button and keeps what was typed (owner 2026-12-17: the tester must know whether it went) */
      (Q.err ? '<p class="trqaerr" role="alert"><b>Not sent.</b> ' + esc(Q.err) + " Your note is still here: tap Send note to try again.</p>" : "") +
      '<div class="trbtns"><button type="submit" class="refresh primary"' + dis + ">" + (Q.sending ? "Sending…" : "Send note") + "</button></div></form>";
    if (D.getElementById("osap-qa-fab")) h += '<p class="trqa">The QA button can be dragged to any side of the screen. <button type="button" class="refresh" data-tr="qahide">Hide it until I reopen the app</button></p>';
    return h;
  }
  function qaSend(f) {
    var Q = UI.qa || (UI.qa = {}), c = Q.ctx || {};
    Q.feature = f.feature.value; Q.kind = f.kind.value;
    var body = { cmd: "add", op: Q.op, feature: f.feature.value, kind: f.kind.value, text: f.text.value, screen: c.screen, view: c.view, path: c.path, version: c.version, device: c.device };
    if (Q.shot && !(f.noshot && f.noshot.checked)) { body.shot = Q.shot; body.shotLockedOut = !!Q.lockedOut; }
    Q.text = f.text.value; Q.noshot = !!(f.noshot && f.noshot.checked); Q.err = ""; Q.sending = true; UI.busy = true; UI.msg = ""; render();
    qaApi(body).then(function () {
      /* sent: the form closes and a confirmation shows over the app (owner 2026-12-17: "the QA submission needs to give a
         confirmation that the note was submitted"; the popup closes after a note is sent). Tap QA again for the next note. */
      UI.busy = false; UI.qa = null; close();
      qaToast("QA note sent to the team's QA log");
      /* a beta tester has another 7 days now */
      if (CFG.beta && CFG.beta.tester) refreshPlan().then(function () { var b = D.getElementById("osap-qa-fab"); if (b) b.textContent = fabText(); }, function () {});
    }, function (err) {
      UI.busy = false; Q.sending = false; Q.err = String(err && err.message || err || "The QA log did not answer."); render(); /* Q.op is kept, so a retry cannot save it twice */
      var e = BOX && BOX.querySelector(".trqaerr"); if (e && e.scrollIntoView) e.scrollIntoView({ block: "center" });
    });
  }
  /* the confirmation after a note is sent: a short line over the app, read out by screen readers, gone after 5 s or on tap */
  function qaToast(t) {
    var old = D.getElementById("osap-qa-toast"); if (old) old.remove();
    var el = D.createElement("div"); el.id = "osap-qa-toast"; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite");
    el.textContent = "\u2713 " + t; el.addEventListener("click", function () { el.remove(); });
    D.body.appendChild(el); setTimeout(function () { if (el.parentNode) el.remove(); }, 5000);
  }
  /* The screenshot is automatic (owner 2026-12-06: "I want the screen shot be automatic. User doesn't need to do anything"):
     when QA is tapped, the visible app is drawn into a picture with html2canvas (assets/vendor, already used for PDFs, no
     permission prompt) before the note form opens, then shrunk to a JPEG of about 1 MB at most. Map tiles from servers that
     do not allow it come out blank; a 3D (WebGL) map may too. On an account that can show owner-only locked layers (the
     owner, or a device where a locked script has loaded) the map stays in the picture (owner 2026-12-06: "Mine don't include
     the map?") but every locked layer, panel, legend line and pop-up is left out of the copy html2canvas draws (LOCKED_HIDE),
     so a locked layer never reaches the QA log; the page itself is not touched. Each locked script draws only into its own
     map panes (tests/qa_notes.test.mjs checks every locked file against LOCKED_PANES). The form shows the picture and has
     "Leave out the screenshot". */
  var H2C = "assets/vendor/html2canvas-1.4.1.min.js";
  var LOCKED_GLOBALS = ["OSAP_RFI", "OSAP_RADARCOV", "OSAP_GNSS", "OSAP_DARK", "OSAP_AIRDARK", "OSAP_SATPLANES", "OSAP_QUIET", "OSAP_RADARHUB", "OSAP_SEIS", "OSAP_RFIHIST", "OSAP_ANSWERKEY", "OSAP_MSSCORE", "OSAP_TRACKDAY", "OSAP_IDTRICKS", "OSAP_THINNING", "OSAP_EXERCUES", "OSAP_PRESENCE"];
  function lockedHere() { return !!(CFG && CFG.owner) || LOCKED_GLOBALS.some(function (g) { return !!W[g]; }); }
  /* the map panes the locked scripts draw into (tools/locked.mjs assets; orbpane = the orbit finder in assets/osap-drones.js;
     rvlockpane = the ring index.html draws round an owner-only item opened in the Report panel) */
  var LOCKED_PANES = ["rfipane", "rclines", "rcpane", "rspane", "rsmark", "gnsspane", "darkpane", "darkareapane", "airdarkpane", "airdarkareapane", "airdarklikelypane", "satplpane", "quietpane", "ugfpane", "seispane", "trackdaypane", "idtpane", "jamlocpane", "orbpane", "rvlockpane", "pplacepane"];
  /* their panels, legend lines and on-map bars; pop-ups and tooltips are left out too (a locked one would name what it shows) */
  var LOCKED_HIDE = LOCKED_PANES.map(function (p) { return ".leaflet-" + p + "-pane"; }).concat([".leaflet-popup-pane", "#popdock", ".leaflet-tooltip-pane",
    "#ml-rfi", "#ml-gnss", "#ml-dark", "#ml-airdark", "#ml-darkfleet", "#ml-quiet", "#ml-ugf", "#ml-seis", "#ml-answerkey", "#ml-msscore", "#ml-trackday", "#ml-idtricks", "#ml-thinning", "#ml-exercues", "#ml-jamloc", "#ml-locked", "#ml-elint", "[data-rhb]", "[data-elb]", ".rhctl", ".elctl", "#rfihist", "#radarcov", "#rc-onmap", "#td-quiet", "#satpl", "#pplace", "[data-phc-pp]",
    '[data-lg="rfi"]', '[data-lg="radarcov"]', '[data-lg="radarsite"]', '[data-lg="darkships"]', '[data-lg="airdark"]', '[data-lg="quiet"]', '[data-lg="ugf"]', '[data-lg="seis"]', '[data-lg="trackday"]', '[data-lg="idtricks"]', '[data-lg="jamloc"]',
    ".osap-locked-orbit", "[data-osap-locked]", ".maplibregl-map"]).join(",");
  function lockedPane(n) { return LOCKED_PANES.indexOf(String(n || "")) >= 0; }
  function loadH2c() {
    if (W.html2canvas) return Promise.resolve(W.html2canvas);
    return new Promise(function (res, rej) {
      var sc = D.createElement("script"); sc.src = new URL(H2C, D.baseURI).href;
      sc.onload = function () { W.html2canvas ? res(W.html2canvas) : rej(new Error("no html2canvas")); };
      sc.onerror = function () { rej(new Error("html2canvas did not load")); };
      (D.head || D.documentElement).appendChild(sc);
    });
  }
  /* html2canvas 1.4.1 cannot read the color(srgb …) values that the page's color-mix() colors compute to, and gives up on
     the whole picture: in its own copy of the page those colors are written out again as plain rgba() */
  var FIXPROPS = ["color", "background-color", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color",
    "outline-color", "text-decoration-color", "box-shadow", "background-image", "fill", "stroke", "caret-color", "column-rule-color"];
  function srgb(v) {
    return String(v).replace(/color\(srgb\s+([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)(?:\s*\/\s*([-\d.e]+%?))?\)/g, function (_, r, g, b, a) {
      var c = function (x) { return Math.max(0, Math.min(255, Math.round(parseFloat(x) * 255))); };
      var al = a == null ? 1 : /%$/.test(a) ? parseFloat(a) / 100 : parseFloat(a);
      return "rgba(" + c(r) + ", " + c(g) + ", " + c(b) + ", " + (isFinite(al) ? al : 1) + ")";
    });
  }
  function fixColors(cdoc) {
    var win = cdoc.defaultView, all = cdoc.querySelectorAll("*");
    for (var i = 0; i < all.length; i++) {
      var el = all[i], cs = win.getComputedStyle(el);
      for (var j = 0; j < FIXPROPS.length; j++) {
        var v = cs.getPropertyValue(FIXPROPS[j]);
        if (v && v.indexOf("color(") >= 0) el.style.setProperty(FIXPROPS[j], /color\(srgb/.test(v) ? srgb(v) : "transparent", "important");
      }
    }
  }
  function qaCapture() {
    var locked = lockedHere(), k = Math.min(1, 1280 / Math.max(1, W.innerWidth));
    var shot = loadH2c().then(function (h2c) {
      return h2c(D.body, { useCORS: true, logging: false, backgroundColor: "#ffffff", scale: k, imageTimeout: 3000, onclone: fixColors,
        x: W.scrollX || 0, y: W.scrollY || 0, width: W.innerWidth, height: W.innerHeight, windowWidth: W.innerWidth, windowHeight: W.innerHeight,
        ignoreElements: function (e) {
          if (e.id === "osap-qa-fab" || e.id === "tierdlg") return true;
          return locked && e.nodeType === 1 && !!e.matches && e.matches(LOCKED_HIDE);
        } });
    }).then(function (c) {
      var q = 0.72, out = c.toDataURL("image/jpeg", q);
      while (out.length > 1350000 && q > 0.3) { q -= 0.12; out = c.toDataURL("image/jpeg", q); }
      return out.length > 1350000 ? null : { url: out, lockedOut: locked };
    });
    /* never hold the tester up: after 6 s the note opens without a picture */
    return Promise.race([shot, new Promise(function (r) { setTimeout(function () { r(null); }, 6000); })]).catch(function () { return null; });
  }
  function qaShotHtml(Q) {
    if (Q.shooting) return '<p class="trqa">Taking the screenshot…</p>';
    if (!Q.shot) return '<p class="trqa">No screenshot this time (the screen could not be drawn).</p>';
    return '<figure class="trshot"><img src="' + Q.shot + '" alt="Screenshot of the app when QA was tapped"><figcaption>Screenshot of the app when you tapped QA' +
      (Q.lockedOut ? ". Owner-only layers and panels are left out of it." : ".") + "</figcaption></figure>" +
      '<label class="trcheck"><input type="checkbox" name="noshot"' + (Q.noshot ? " checked" : "") + '> Leave out the screenshot</label>';
  }
  /* a small floating button for testers, so a note is one tap from any screen. It can be dragged out of the way (owner
     2026-12-06: "i need to be able to move the QA bubble around. so it doesnt get in my way"): mouse or touch, it snaps to the
     nearest side, stays inside the phone's safe areas and is remembered on this device. A tap opens the note; a drag does not.
     The note form can hide it until the app is opened again (Settings > QA note still works). */
  var K_FAB = "osap.qa.fab", K_FABHIDE = "osap.qa.fab.hidden";
  function safeInsets() {
    var p = D.createElement("div");
    p.style.cssText = "position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
    D.body.appendChild(p); var cs = W.getComputedStyle(p);
    var r = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
    p.remove(); return r;
  }
  /* place the button on one side at a height kept as a share of the screen, inside the safe areas */
  function fabPlace(b, pos) {
    var ins = safeInsets(), m = 8, h = b.offsetHeight || 44, w = b.offsetWidth || 44;
    var top = Math.max(ins.t + m, Math.min(W.innerHeight - ins.b - m - h, pos.y * W.innerHeight));
    b.style.top = Math.round(top) + "px"; b.style.bottom = "auto";
    if (pos.side === "right") { b.style.left = Math.round(W.innerWidth - ins.r - m - w) + "px"; } else { b.style.left = Math.round(ins.l + m) + "px"; }
    b.setAttribute("data-side", pos.side === "right" ? "right" : "left");
  }
  function fabDrag(b) {
    var st = null, moved = false;
    b.addEventListener("pointerdown", function (e) {
      if (e.button != null && e.button !== 0) return;
      var r = b.getBoundingClientRect(); st = { x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, id: e.pointerId }; moved = false;
    });
    /* moves and the release are followed on the whole window: a quick drag leaves the button before it can capture the pointer */
    W.addEventListener("pointermove", function (e) {
      if (!st || e.pointerId !== st.id) return;
      if (!moved && Math.abs(e.clientX - st.x) + Math.abs(e.clientY - st.y) < 8) return;
      if (!moved) { moved = true; b.classList.add("dragging"); try { b.setPointerCapture(e.pointerId); } catch (x) {} }
      e.preventDefault();
      b.style.left = Math.round(Math.max(0, Math.min(W.innerWidth - b.offsetWidth, e.clientX - st.dx))) + "px";
      b.style.top = Math.round(Math.max(0, Math.min(W.innerHeight - b.offsetHeight, e.clientY - st.dy))) + "px"; b.style.bottom = "auto";
    });
    function end(e) {
      if (!st || (e && e.pointerId !== st.id)) return;
      st = null; b.classList.remove("dragging");
      if (!moved) return;
      var r = b.getBoundingClientRect(), pos = { side: r.left + r.width / 2 > W.innerWidth / 2 ? "right" : "left", y: r.top / Math.max(1, W.innerHeight) };
      lSet(K_FAB, pos); fabPlace(b, pos);
      b.__dragged = Date.now();   /* the click that follows a drag does not open the note */
    }
    W.addEventListener("pointerup", end); W.addEventListener("pointercancel", end);
  }
  function qaButton() {
    if (!CFG || !CFG.qa || D.getElementById("osap-qa-fab") || sGet(K_FABHIDE) === "1") return;
    var b = D.createElement("button"); b.type = "button"; b.id = "osap-qa-fab"; b.textContent = fabText(); b.title = "QA note: tell the team what you found here. Drag to move it.";
    b.setAttribute("aria-label", "QA note");
    b.addEventListener("click", function (e) { if (b.__dragged && Date.now() - b.__dragged < 600) { e.preventDefault(); return; } qaOpen(); });
    D.body.appendChild(b);
    var pos = lGet(K_FAB); if (pos && typeof pos.y === "number" && isFinite(pos.y)) fabPlace(b, pos);
    fabDrag(b);
    W.addEventListener("resize", function () { var p = lGet(K_FAB); if (p && typeof p.y === "number" && b.isConnected) fabPlace(b, p); });
  }
  function qaHideFab() { sSet(K_FABHIDE, "1"); var b = D.getElementById("osap-qa-fab"); if (b) b.remove(); }
  function supportHtml() {
    var S = UI.sup || (UI.sup = {}), dis = UI.busy ? " disabled" : "", own = CFG.staff === "owner";
    var h = "<p>Look up one account by its exact email. Every lookup and action goes in the audit log" + (own ? "" : ", with your name") + ". You see only what you need to help: no cases, workspaces, places or Ask history.</p>" +
      '<form data-tr-form="suplook"><label>Email<input type="email" name="email" autocomplete="off" autocapitalize="none" spellcheck="false" required value="' + esc(S.email || "") + '"></label>' +
      '<div class="trbtns"><button type="submit" class="refresh primary"' + dis + '>Look up</button><button type="button" class="refresh" data-tr="suplog"' + dis + ">" + (own ? "Audit log" : "My audit log") + "</button></div></form>";
    if (S.notFound) h += '<p class="obs">No account has that email.</p>';
    var a = S.acct;
    if (a) {
      var row = function (k, v) { return "<tr><th>" + k + "</th><td>" + v + "</td></tr>"; };
      var sub = a.subscription ? esc(name(a.subscription.tier || "free")) + ", " + esc(String(a.subscription.status || "unknown").replace(/_/g, " ")) + " (changed " + fmt(a.subscription.changed) + ")" : "none";
      var staffT = !!a.staff && !(own && a.staff === "support"), canAct = a.staff !== "owner" && !(staffT && !own);
      var comp = a.comp ? esc(name(a.comp.tier)) + (a.comp.until ? " until " + fmt(a.comp.until) : ", no end") + " (by " + esc(a.comp.byRole || "?") + ")" : "none";
      /* first, the question a support mail is usually about; a free plan does not answer it (a reviewer's account was given one, stayed
         unconfirmed and could not get in for four days, Dec 2026) */
      h += '<p class="trsup ' + (a.confirmed ? "ok" : "no") + '" role="status">' + (a.confirmed ? "<b>This account can sign in.</b> Its email is confirmed. If they still can\u2019t get in, send a password reset email."
        : "<b>This account can\u2019t sign in yet.</b> Its email isn\u2019t confirmed." + (canAct ? " Use \u201cConfirm email\u201d below. A free plan doesn\u2019t change this." : "")) + "</p>";
      h += '<div class="trusers trsupt"><table><tbody>' + row("Email", esc(a.email) + (a.staff ? " <i>" + esc(STAFF[a.staff] || a.staff) + "</i>" : "")) +
        row("Plan", esc(name(a.plan)) + " <span class=\"obs\">from: " + esc(String(a.planFrom || "").replace(/\bcomp (mid|full)\b/, "free plan given")) + "</span>") + row("Paid subscription", sub) + row("Free plan given", comp) +
        row("Email confirmed", a.confirmed ? "yes, " + fmt(a.confirmedAt) : "<b>no</b>" + (a.confirmationSent ? " (confirmation sent " + fmt(a.confirmationSent) + ")" : "")) +
        row("Signs in with", esc(a.signIn)) + row("Last sign-in", fmtSignIn(a.lastSignIn)) + row("Last used", fmt(a.lastSeen)) +
        row("Reset email last sent", fmt(a.recoverySent)) + row("Joined", fmt(a.joined)) + "</tbody></table></div>";
      if (a.staff === "owner") h += '<p class="obs">This is the owner\'s account. Nothing can be changed here.</p>';
      else if (staffT && !own) h += '<p class="obs">This is a staff account. Ask the owner for changes.</p>';
      else {
        h += '<form data-tr-form="supact"><label>Why (goes in the audit log)<input name="reason" maxlength="300" autocomplete="off" required placeholder="e.g. user emailed support: no confirmation email"></label>' +
          '<div class="trbtns">' + (a.confirmed ? "" : '<button type="submit" class="refresh primary" data-sup="confirm"' + dis + ">Confirm email</button>") +
          '<button type="submit" class="refresh" data-sup="reset"' + dis + ">Send password reset email</button>" +
          (a.comp && (own || a.comp.byRole !== "owner") ? '<button type="submit" class="refresh" data-sup="uncomp"' + dis + ">End free plan</button>" : "") +
          (own ? '<button type="submit" class="refresh" data-sup="staff"' + dis + ">" + (a.staff === "support" ? "Take support access" : "Give support access") + "</button>" : "") + "</div>" +
          '<fieldset class="trcomp"><legend>Give a free plan</legend><label>Plan<select name="tier"><option value="full">Full</option></select></label>' +
          '<label>Days (' + (own ? "1 to 731" : "1 to 30") + ')<input type="number" name="days" min="1" max="' + (own ? 731 : 30) + '" value="7"></label>' +
          (own ? '<label class="tpchk"><input type="checkbox" name="noend"> No end date</label>' : "") +
          '<div class="trbtns"><button type="submit" class="refresh" data-sup="comp"' + dis + ">Give free plan</button></div></fieldset></form>";
      }
    }
    if (S.log) {
      /* each action has a "started" record and a "done" record: show one line, unless it never got to "done" */
      var doneOps = {}; S.log.forEach(function (r) { if (r.op && r.result === "done") doneOps[r.op] = 1; });
      var shown = S.log.filter(function (r) { return !(r.result === "started" && r.op && doneOps[r.op]); });
      h += "<h3>" + (own ? "Audit log" : "My audit log") + "</h3>";
      if (!shown.length) h += '<p class="obs">Nothing yet.</p>';
      else h += '<div class="trusers"><table><thead><tr><th>When (Z)</th><th>Who</th><th>What</th><th>Account</th><th>Why</th><th>Result</th></tr></thead><tbody>' +
        shown.map(function (r) {
          return "<tr><td>" + fmt(r.at) + "</td><td>" + esc((r.actor && r.actor.email) || "") + " <i>" + esc((r.actor && r.actor.role) || "") + "</i></td><td>" + esc(SUPCMD[r.cmd] || r.cmd) + (r.detail ? " (" + esc(r.detail) + ")" : "") +
            "</td><td>" + esc((r.target && r.target.email) || "") + "</td><td>" + esc(r.reason || "") + "</td><td>" + esc(r.result || "") + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    }
    return h;
  }
  function supLookup(email) {
    var S = UI.sup || (UI.sup = {}); S.email = email; S.notFound = false; UI.busy = true; say("Looking up…");
    adminApi({ cmd: "lookup", email: email }).then(function (j) { UI.busy = false; S.acct = j.account; S.notFound = !j.account; say(""); }).catch(fail);
  }
  function supAction(f, cmd) {
    var S = UI.sup || {}, a = S.acct; if (!a) return;
    var body = { cmd: cmd, uid: a.uid, reason: f.reason.value, op: opId() };
    if (cmd === "comp") { body.tier = f.tier.value; body.days = f.noend && f.noend.checked ? null : Number(f.days.value); }
    if (cmd === "staff") body.on = a.staff !== "support";
    var ask = { confirm: "Confirm the email " + a.email + "? They can then sign in.", reset: "Send a password reset email to " + a.email + "?", uncomp: "End the free plan on " + a.email + "?",
      staff: (body.on ? "Give support access to " : "Take support access from ") + a.email + "?",
      comp: "Give " + a.email + " " + name(body.tier || "full") + " free" + (body.days == null ? " with no end date" : " for " + body.days + " days") + "?" + (a.confirmed ? "" : " This won\u2019t let them sign in: their email still isn\u2019t confirmed.") }[cmd];
    if (ask && !W.confirm(ask)) return;
    UI.busy = true; say("Working…");
    adminApi(body).then(function (j) {
      UI.busy = false; S.acct = j.account; if (S.log) loadSupLog(true);
      say({ confirm: "Email confirmed. They can sign in now.", reset: "Reset email sent. Tell them to open it on the device they use OSAP on.", comp: "Free plan given." + (j.account && !j.account.confirmed ? " They still can\u2019t sign in: their email isn\u2019t confirmed." : ""), uncomp: "Free plan ended.", staff: body.on ? "Support access given." : "Support access taken away." }[cmd] || "Done.");
    }).catch(fail);
  }
  /* quiet: refresh an open log after an action without replacing the action's message */
  function loadSupLog(quiet) {
    var S = UI.sup || (UI.sup = {});
    if (!quiet) { UI.busy = true; say("Loading the audit log…"); }
    adminApi({ cmd: "log" }).then(function (j) { S.log = j.records || []; if (quiet) render(); else { UI.busy = false; say(""); } }, quiet ? function () {} : fail);
  }
  function codesApi(body) {
    return session().then(function (a) {
      if (!a) throw new Error("Sign in again first.");
      return fetch("api/osap-codes", body ? { method: "POST", headers: { authorization: "Bearer " + a.access_token, "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" }
        : { headers: { authorization: "Bearer " + a.access_token }, cache: "no-store" });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || "The codes service did not answer (" + r.status + ")."); return j; });
    });
  }
  function loadCodes() {
    UI.codes = null; render();
    codesApi().then(function (j) { UI.codes = j; render(); }, function (err) { UI.codes = { codes: [] }; say(String(err && err.message || err)); });
  }
  /* ---------- Team, Organisation and paid pilot (netlify/functions/osap-teams.mjs, tools/teams.mjs) ----------
     Each seat holder gets Full. The server works out every price, seat and discount and opens Stripe's checkout page; this page
     only shows the team and sends what the admin asks for. Without Stripe set up the server reports payments: null and the page
     says payment opens soon. */
  var TM = { data: null, cases: null, quoteFor: null };
  function teamsApi(body) {
    return session().then(function (a) {
      if (!a) throw new Error("Sign in first.");
      return fetch("api/osap-teams", body ? { method: "POST", headers: { authorization: "Bearer " + a.access_token, "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" }
        : { headers: { authorization: "Bearer " + a.access_token }, cache: "no-store" });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || "The team service did not answer (" + r.status + ")."); return j; });
    });
  }
  function opId() { var b = new Uint8Array(12); (W.crypto || W.msCrypto).getRandomValues(b); return "tm-" + Array.prototype.map.call(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }
  function teamCmd(body, busyMsg, doneMsg) {
    body.op = opId(); UI.busy = true; say(busyMsg);
    return teamsApi(body).then(function (j) {
      UI.busy = false;
      var bad = (j.cases || []).filter(function (c) { return !c.ok; });
      /* an invite: whether OSAP emailed them the steps (netlify/functions/osap-teams.mjs, tools/mail.mjs) */
      if (body.cmd === "invite") doneMsg += j.emailed === "sent" ? " We emailed them how to join." : j.emailed === "recent" ? " They were emailed how to join in the last few hours." :
        j.emailed ? " No email went out: ask them to sign in to OSAP with this address, and OSAP will ask them to join." : "";
      UI.msg = doneMsg + (bad.length ? " " + bad.length + " team case change" + (bad.length === 1 ? "" : "s") + " did not go through (" + bad.map(function (c) { return c.error; }).join("; ") + ")." : "");
      /* joining a paid team, or leaving one, changes this account's plan: a new token, then start again with it */
      if ((body.cmd === "accept" && j.team && j.team.seat) || (body.cmd === "leave" && !CFG.owner)) {
        var a = lGet(K_AUTH);
        return (a && a.refresh_token ? tokenGrant({ grant_type: "refresh_token", refresh_token: a.refresh_token }).catch(function () {}) : Promise.resolve())
          .then(function () { return refreshPlan().catch(function () {}); }).then(function () { UI.busy = true; say(UI.msg + " Reloading…"); setTimeout(function () { location.reload(); }, 800); });
      }
      return loadTeam(true);
    }).catch(fail);
  }
  function loadTeam(keepMsg) {
    if (!keepMsg) UI.msg = "";
    return teamsApi().then(function (j) {
      TM.data = j;
      if (j.seatChanged) refreshPlan().catch(function () {});
      /* an admin links cases they lead: the list comes from Team cases (api/osap-cases) */
      if (j.team && j.team.role === "admin" && !TM.cases) return session().then(function (a) {
        return fetch("api/osap-cases", { headers: { authorization: "Bearer " + a.access_token }, cache: "no-store" }).then(function (r) { return r.ok ? r.json() : { cases: [] }; });
      }).then(function (c) { TM.cases = (c.cases || []).filter(function (x) { return x.role === "lead"; }); }, function () { TM.cases = []; });
    }).then(function () { render(); }, function (err) { TM.data = TM.data || { team: null, invites: [] }; say(String(err && err.message || err)); });
  }
  function usd(c) { return "US$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0 }); }
  /* the same sums as tools/tiers.mjs quote(), for the price shown while choosing; the server's own sums are what is charged */
  function tmQuote(plan, interval, seats, launch) {
    var B = CFG.rules.business || {}, P = B[plan], L = CFG.rules.launch || {};
    if (!P) return null;
    var n = plan === "pilot" ? P.seats : Math.floor(Number(seats));
    if (plan !== "pilot" && !(n >= P.minSeats && n <= P.maxSeats)) return null;
    var sub = plan === "team" ? n * P.seat[interval] * 100 : plan === "org" ? (P.base + Math.max(0, n - P.included) * P.extraSeat) * 100 : P.price * 100;
    var off = launch && (L.plans || []).indexOf(plan) >= 0 ? Math.round(sub * L.percent / 100) : 0;
    return { seats: n, subtotal: sub, off: off, total: sub - off };
  }
  function tmPriceLine(plan, interval, seats, launch) {
    var q = tmQuote(plan, interval, seats, launch), P = (CFG.rules.business || {})[plan];
    if (!q) return P ? P.name + " has " + P.minSeats + " to " + P.maxSeats + " seats." : "";
    var per = plan === "team" ? (interval === "month" ? " a month" : " a year") : plan === "org" ? " a year" : " once, for " + P.days + " days";
    return q.seats + " seats: " + usd(q.total) + per + (q.off ? " (" + usd(q.subtotal) + " less the launch offer" + (interval === "month" ? ", for the first 12 months" : " for the first year") + ")" : "") + ".";
  }
  var TMWHAT = {
    team: "Full for every seat, plus what only a team gets: alert areas an admin keeps for the whole team, each sent to the phone of every member who turns them on; a team activity log with CSV download; and an admin who adds and removes seats (someone removed also leaves the team's linked cases). 3 seats or more, monthly or yearly.",
    org: "Everything in Team for 25 seats, more seats as you need them, yearly with one invoice for the organization.",
    pilot: "60 days of Full for up to 25 seats. The US$2,500 comes off your first Organization year if you move to Organization within {days} days of the pilot's end.",
  };
  function teamPlansHtml() {
    var B = CFG.rules.business;
    if (!B) return "";
    return "<h3>Teams and organizations</h3><p>Team US$" + B.team.seat.month + " a seat a month or US$" + B.team.seat.year + " a seat a year (" + B.team.minSeats + " seats or more). Organization US$" +
      B.org.base.toLocaleString("en-US") + " a year for " + B.org.included + " seats, US$" + B.org.extraSeat + " a year for each seat more. Paid pilot US$" + B.pilot.price.toLocaleString("en-US") + " for " + B.pilot.days + " days.</p>" +
      "<p>What a team seat adds to Full: team alert areas that reach every member who turns them on, a team activity log, and an admin who decides who is in. Someone removed from the team loses the seat, its cases and its alerts.</p>" +
      '<div class="trbtns"><button type="button" class="refresh" data-tr="team"' + (UI.busy ? " disabled" : "") + ">" + (CFG.signedIn ? "Team plans and my team" : "Team plans") + "</button></div>";
  }
  function teamHtml() {
    var d = TM.data, dis = UI.busy ? " disabled" : "";
    if (!CFG.signedIn) return "<p>Sign in first: a team belongs to the account that sets it up.</p>" + '<div class="trbtns"><button type="button" class="refresh primary" data-tr="signin">Sign in</button><button type="button" class="refresh" data-tr="plans">Back</button></div>';
    if (!d) return '<p class="obs">Loading your team…</p>';
    var h = "";
    var off = !d.payments;
    if (off) h += soonHtml("Team and organization plans");
    if (d.payments && d.payments.test) h += '<p class="trtest">Test payments: checkout uses the Stripe sandbox. No real card is charged.</p>';
    (d.invites || []).forEach(function (v) {
      h += '<div class="trnewcode"><p>You are invited to the team <b>' + esc(v.name) + "</b>. Joining gives you a seat with Full while the team has paid.</p>" +
        '<div class="trbtns"><button type="button" class="refresh primary" data-tm="accept" data-team="' + esc(v.id) + '"' + dis + '>Join</button><button type="button" class="refresh" data-tm="decline" data-team="' + esc(v.id) + '"' + dis + ">Decline</button></div></div>";
    });
    var t = d.team;
    if (!t) {
      var p = TM.form || { plan: "team", interval: "year", seats: 3, launch: false };
      var B = CFG.rules.business, L = CFG.rules.launch || {};
      h += "<p>Set up a team and pay for its seats. You become its admin and take the first seat.</p>" +
        '<form data-tr-form="tmnew"><label>Team name<input name="name" maxlength="60" required autocomplete="organization"></label>' +
        '<label>Plan<select name="plan">' + ["team", "org", "pilot"].map(function (k) { return '<option value="' + k + '"' + (p.plan === k ? " selected" : "") + ">" + esc(B[k].name) + "</option>"; }).join("") + "</select></label>" +
        '<p class="obs">' + esc(String(TMWHAT[p.plan]).replace("{days}", (B.pilot && B.pilot.creditDays) || 30)) + "</p>" +
        (p.plan === "team" ? '<label>Paid<select name="interval"><option value="year"' + (p.interval === "year" ? " selected" : "") + '>Yearly</option><option value="month"' + (p.interval === "month" ? " selected" : "") + ">Monthly</option></select></label>" : "") +
        (p.plan === "pilot" ? "" : '<label>Seats<input type="number" name="seats" min="' + B[p.plan].minSeats + '" max="' + B[p.plan].maxSeats + '" value="' + esc(p.seats) + '" required></label>') +
        ((L.plans || []).indexOf(p.plan) >= 0 && d.launchLeft > 0 ? '<label class="trcheck"><input type="checkbox" name="launch"' + (p.launch ? " checked" : "") + "> Launch offer: " + L.percent + "% off the first year for one of the first " + L.customers + " customers (" + d.launchLeft + " left), in return for a short testimonial we may quote.</label>" : "") +
        '<p class="trprice" data-tm-price>' + esc(tmPriceLine(p.plan, p.plan === "team" ? p.interval : p.plan === "org" ? "year" : "once", p.seats, p.launch && d.launchLeft > 0)) + "</p>" +
        '<div class="trbtns"><button type="submit" class="refresh primary"' + (off ? " disabled" : dis) + ">" + (off ? "Opens soon" : "Set up the team") + "</button><button type=\"button\" class=\"refresh\" data-tr=\"plans\">Back</button></div></form>" +
        '<p class="obs">Prices are in US dollars, before any sales tax.</p>';
      return h;
    }
    var admin = t.role === "admin", B2 = CFG.rules.business[t.plan] || { name: t.plan };
    var state = { unpaid: "not paid yet", active: "paid", past_due: "payment late, seats open for now", ended: "ended" }[t.status] || t.status;
    h += "<p><b>" + esc(t.name) + "</b>: " + esc(B2.name) + (t.interval && t.interval !== "once" ? ", " + (t.interval === "month" ? "monthly" : "yearly") : "") + ", " + t.used + " of " + t.seats + " seats used, " + esc(state) +
      (t.until && t.status !== "unpaid" ? ", seats open until " + esc(String(t.until).slice(0, 10)) : "") + ". You are " + (admin ? "an admin" : "a member") + (t.seat ? " and have Full through this team" : "") + ".</p>";
    if (t.pilot) h += '<p class="obs">Pilot ends ' + esc(String(t.pilot.ends).slice(0, 10)) + "." + (t.pilot.credit ? " Its US$" + CFG.rules.business.pilot.credit.toLocaleString("en-US") + " comes off your first Organization year" + (isFinite(Date.parse(t.pilot.ends)) ? " if it starts by " + esc(new Date(Date.parse(t.pilot.ends) + ((CFG.rules.business.pilot.creditDays || 30) * 864e5)).toISOString().slice(0, 10)) : "") + "." : "") + "</p>";
    if (admin) {
      if (t.quote && (t.status === "unpaid" || t.status === "ended" || (t.plan === "org" && t.pilot && t.pilot.credit))) {
        h += '<p class="trprice">To pay: ' + usd(t.quote.total) + (t.quote.discount ? " (" + usd(t.quote.subtotal) + " less " + usd(t.quote.discount.cents) + (t.quote.discount.recurIntervals > 1 ? " each month for 12 months" : "") + ")" : "") + "</p>" +
          '<div class="trbtns">' + (off ? '<button type="button" class="refresh primary" disabled>Payment opens soon</button>' : '<button type="button" class="refresh primary" data-tm="pay"' + dis + ">Pay for the team</button>") + "</div>";
      }
      if (!off && (t.status === "active" || t.status === "past_due") && t.plan !== "pilot") h += '<form data-tr-form="tmseats"><label>Seats (Stripe charges or credits the difference now)<input type="number" name="seats" min="' + Math.max(t.used, (CFG.rules.business[t.plan] || {}).minSeats || 1) + '" max="500" value="' + t.seats + '" required></label><div class="trbtns"><button type="submit" class="refresh"' + dis + ">Change seats</button></div></form>";
      if (t.plan === "pilot" && t.pilot) h += '<form data-tr-form="tmorg"><label>Move to Organization: seats<input type="number" name="seats" min="25" max="500" value="' + Math.max(25, t.used) + '" required></label><div class="trbtns"><button type="submit" class="refresh"' + dis + ">Choose Organization</button></div></form>";
      var linked = (t.cases || []).map(function (id) { var c = (TM.cases || []).filter(function (x) { return x.id === id; })[0]; return { id: id, name: c ? c.name : "a case you no longer lead" }; });
      h += '<h3>Invite</h3><form data-tr-form="tminvite"><label>Email<input type="email" name="email" required autocapitalize="none" spellcheck="false"></label>' +
        (linked.length ? "<p>Also invite them into these team cases:</p>" + linked.map(function (c) { return '<label class="trcheck"><input type="checkbox" name="case" value="' + esc(c.id) + '" checked> ' + esc(c.name) + "</label>"; }).join("") +
          '<label>Case role<select name="crole"><option value="analyst">Analyst</option><option value="viewer">Viewer</option></select></label>' : "") +
        '<div class="trbtns"><button type="submit" class="refresh primary"' + dis + ">Invite</button></div></form>";
      h += '<h3>People</h3><div class="trusers"><table><thead><tr><th>Email</th><th>Call sign</th><th>Role</th><th></th></tr></thead><tbody>' +
        t.members.map(function (m) {
          return "<tr><td>" + esc(m.email || "") + (m.me ? " <i>you</i>" : "") + "</td><td>" + esc(m.call) + "</td><td>" + (m.admin ? "admin" : "member") + "</td><td>" + (m.me ? "" :
            '<button type="button" class="refresh" data-tm="' + (m.admin ? "unadmin" : "admin") + '" data-member="' + esc(m.uid) + '"' + dis + ">" + (m.admin ? "Not admin" : "Make admin") + "</button> " +
            '<button type="button" class="refresh" data-tm="remove" data-member="' + esc(m.uid) + '"' + dis + ">Remove</button>") + "</td></tr>";
        }).join("") + (t.invites || []).map(function (v) {
          return "<tr><td>" + esc(v.email) + "</td><td></td><td><i>invited</i></td><td><button type=\"button\" class=\"refresh\" data-tm=\"uninvite\" data-email=\"" + esc(v.email) + '"' + dis + ">Cancel</button></td></tr>";
        }).join("") + "</tbody></table></div>";
      h += "<h3>Team cases</h3><p>Link cases you lead. New seats can be invited into them, and anyone removed from the team is removed from them.</p>" +
        (linked.length ? "<ul>" + linked.map(function (c) { return "<li>" + esc(c.name) + ' <button type="button" class="refresh" data-tm="unlink" data-case="' + esc(c.id) + '"' + dis + ">Unlink</button></li>"; }).join("") + "</ul>" : "") ;
      var free = (TM.cases || []).filter(function (c) { return (t.cases || []).indexOf(c.id) < 0; });
      h += free.length ? '<form data-tr-form="tmlink"><label>Case<select name="case">' + free.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.name) + "</option>"; }).join("") + '</select></label><div class="trbtns"><button type="submit" class="refresh"' + dis + ">Link case</button></div></form>"
        : '<p class="obs">' + (TM.cases ? "No other case you lead to link. Make one in Team cases." : "Loading your cases…") + "</p>";
    } else {
      h += "<p>People: " + t.members.map(function (m) { return esc(m.call || "member") + (m.admin ? " (admin)" : ""); }).join(", ") + ".</p>";
    }
    /* team alert areas: filled by assets/osap-team-alerts.js from netlify/functions/osap-team-watches.mjs */
    h += '<div class="tmalerts" data-team="' + esc(t.id) + '"></div>';
    /* the team's activity log, admins only: filled by assets/osap-team-activity.js from netlify/functions/osap-team-activity.mjs */
    if (admin) h += '<div class="tmactivity" data-team="' + esc(t.id) + '"></div>';
    h += '<div class="trbtns"><button type="button" class="refresh" data-tm="leave"' + dis + '>Leave the team</button><button type="button" class="refresh" data-tr="plans">Back</button></div>';
    if (admin && t.status !== "unpaid") h += '<p class="obs">Receipts, card changes and canceling: <a href="https://billing.stripe.com/p/login/28E3cx5XPbBF5PF36V7Re00" target="_blank" rel="noopener noreferrer">Manage the team billing</a>, signed in with the email that paid.</p>';
    return h;
  }
  /* the checkout the server built: Stripe's own page opens; coming back with ?checkout=team waits for the webhook */
  function teamPay(id) {
    if (STORE) { say(STORE_NOTE); return; }
    UI.busy = true; say("Opening checkout…");
    teamsApi({ cmd: "checkout", team: id }).then(function (j) {
      if (!j.url) throw new Error("Checkout could not be opened. Nothing was charged.");
      location.assign(j.url);
    }).catch(fail);
  }
  function teamPaid() {
    say("Payment done. Opening the team's seats…");
    var n = 0;
    (function poll() {
      teamsApi().then(function (j) {
        TM.data = j;
        if (j.team && j.team.seat) {
          var a = lGet(K_AUTH);
          (a && a.refresh_token ? tokenGrant({ grant_type: "refresh_token", refresh_token: a.refresh_token }).catch(function () {}) : Promise.resolve())
            .then(function () { return refreshPlan().catch(function () {}); }).then(function () { say("The team is paid and your seat has Full. Reloading…"); setTimeout(function () { location.reload(); }, 800); });
        } else if (++n < 20) { render(); setTimeout(poll, 3000); }
        else { render(); say("Payment done, but the team has not switched on yet. Reload in a minute; if it still has not, reply to your payment receipt."); }
      }, function () { if (++n < 20) setTimeout(poll, 3000); });
    })();
  }
  function loadUsers(msg) {
    UI.users = null; if (msg) UI.msg = msg; render();
    session().then(function (a) {
      if (!a) throw new Error("Sign in again to see the list.");
      return fetch("api/osap-users", { headers: { authorization: "Bearer " + a.access_token }, cache: "no-store" });
    }).then(function (r) {
      if (r.status === 403) throw new Error("Only the owner's account can see the list of accounts.");
      if (!r.ok) throw new Error("The list did not load (" + r.status + ").");
      return r.json();
    }).then(function (j) { UI.users = j; render(); loadCodes(); }, function (err) { UI.users = { count: 0, users: [] }; say(String(err && err.message || err)); });
  }
  function say(t) { UI.msg = t; render(); }
  /* a one-time note from the server (netlify/functions/osap-account.mjs notice): a team seat replaced a personal plan,
     which was canceled with the unused part refunded. Shown once per notice on this device; Stripe's receipt is the record. */
  function noticeText(n) {
    var paid = n.refunded > 0 ? " The unused part, " + money(n.refunded, n.currency) + ", is being refunded to your card." : "";
    return "You joined a team, so your seat now gives you the Team plan. Your own " + name(n.tier) + " plan has been canceled and will not bill again." + paid + " A receipt comes by email.";
  }
  function money(cents, cur) {
    try { return new Intl.NumberFormat(undefined, { style: "currency", currency: String(cur || "usd").toUpperCase() }).format(cents / 100); }
    catch (e) { return (cents / 100).toFixed(2) + " " + String(cur || "").toUpperCase(); }
  }
  /* ---------- the team join flow (owner 2026-12-08: "if they are invited to a team, the next time they sign into their account
     they need to get a popup asking them to accept the invite. after that there needs to be a team tutorial"; "a seamless
     experience with no questions from them") ----------
     1. An invite waiting for this account's email opens by itself after sign-in: Join team, or Not now (asked again at the
        next start). Joining needs nothing else: the server checks the invite, gives the seat, and cancels and refunds a
        personal plan (tools/stripe.mjs seatReplacesPlan).
     2. Once the seat is on, a four-card team tour: the new plan (and the personal plan that was replaced, with its refund),
        team alert areas, team cases, and who runs the team. Once per team on this device; closing it counts as done.
     3. A replaced-plan note with no tour to carry it (the tour already seen) shows on its own, once. */
  var JF = { busy: false, invite: null, tour: null, step: 0, notice: null, offer: null };
  var TOUR_DONE = "osap-teamtour", NOTICE_SEEN = "osap-notice-seen";
  function freshNotice() {
    var n = CFG && CFG.notice;
    return n && n.kind === "seat_replaced_plan" && n.at && lGet(NOTICE_SEEN) !== n.at ? n : null;
  }
  function joinFlow() {
    /* automated browsers (navigator.webdriver) get neither by themselves, as with the tips and tour (assets/osap-tips.js), so the
       other headless checks open as before; tests/teams_smoke.mjs sets window.OSAP_JOIN_TEST first */
    if (navigator.webdriver && !W.OSAP_JOIN_TEST) return;
    if (JF.busy || !CFG || !CFG.signedIn || isWall() || needTerms() || UI.recover || (BOX && !BOX.hidden)) return;
    var done = lGet(TOUR_DONE) || {};
    if (CFG.seat && !done[CFG.seat.team]) { JF.busy = true; teamsApi().then(startTour, function () { JF.busy = false; }); return; }
    var n = freshNotice();
    if (n) { lSet(NOTICE_SEEN, n.at); setTimeout(function () { open("plans", noticeText(n)); }, 0); return; }
    /* a paid plan billed to this email on another of their OSAP logins (tools/stripe.mjs otherPlansByEmail): asked once */
    var o = CFG.offer;
    if (CFG.seat && o && o.kind === "other_plans" && o.at && lGet("osap-offer-seen") !== o.at) { JF.offer = o; open("teamoffer"); return; }
    if (!CFG.seat && sGet("osap-invite-check") !== "1") {
      sSet("osap-invite-check", "1"); JF.busy = true;
      teamsApi().then(function (j) {
        JF.busy = false;
        var v = j && !j.team && (j.invites || [])[0];
        if (!v || (BOX && !BOX.hidden)) return;
        JF.invite = v; open("teaminvite");
      }, function () { JF.busy = false; /* the team service did not answer: the invite is still under Team plans and my team */ });
    }
  }
  function startTour(j) {
    JF.busy = false;
    var t = j && j.team;
    if (!t || (BOX && !BOX.hidden)) return;
    JF.tour = t; JF.step = 0; JF.notice = freshNotice();
    if (JF.notice) lSet(NOTICE_SEEN, JF.notice.at);
    open("teamtour");
  }
  function endTour() {
    var done = lGet(TOUR_DONE) || {};
    if (JF.tour) { done[JF.tour.id] = new Date().toISOString(); lSet(TOUR_DONE, done); }
    JF.tour = null;
  }
  function inviteHtml() {
    var v = JF.invite || {}, dis = UI.busy ? " disabled" : "", mine = payTier(), own = !CFG.owner && mine === "full";
    return "<p>Your team has added you to <b>" + esc(v.name) + "</b> on the OSAP Team plan. It gives you everything in Full, paid by your team. There is nothing for you to pay.</p>" +
      (own ? "<p>If you pay for your own " + esc(name(mine)) + " plan, we cancel it as soon as you join and refund the unused part to your card. You do not need to do anything; a receipt comes by email.</p>" : "") +
      '<div class="trbtns"><button type="button" class="refresh primary" data-tm="accept" data-team="' + esc(v.id) + '"' + dis + ">Join team</button>" +
      '<button type="button" class="refresh" data-tr="notnow"' + dis + ">Not now</button></div>" +
      '<p class="obs">Not now keeps the invite: we ask again the next time you open OSAP, and it stays under Settings, Plan and sign-in, Team plans and my team.</p>';
  }
  /* Delete my account (netlify/functions/osap-delete-account.mjs, tools/account_delete.mjs; app stores 2026-12-19). The
     server checks everything again; the person types DELETE and their own email so a stray tap cannot do it. */
  function deleteHtml() {
    var dis = UI.busy ? " disabled" : "";
    return "<p>This deletes the OSAP account <b>" + esc(CFG.email || "") + "</b>: your sign-in, plan and settings. It cannot be undone.</p>" +
      "<p>If you pay for a plan, it is canceled now and the unused part refunded to your card. Invoices are kept as tax law requires. " +
      "If you are on a team or in shared cases, leave them first. What OSAP keeps on this device is erased too.</p>" +
      '<form data-tr-form="delete"><label>Your email<input type="email" name="email" autocomplete="off" autocapitalize="none" spellcheck="false" required></label>' +
      '<label>Type DELETE<input name="confirm" autocomplete="off" autocapitalize="characters" spellcheck="false" required></label>' +
      '<div class="trbtns"><button type="submit" class="refresh primary"' + dis + ">Delete my account</button>" +
      '<button type="button" class="refresh" data-tr="plans"' + dis + ">Back</button></div></form>";
  }
  function deleteAccount(f) {
    var body = { email: f.email.value.trim(), confirm: f.confirm.value.trim() };
    if (body.confirm !== "DELETE") { say("Type DELETE in capitals to confirm."); return; }
    UI.busy = true; say("Deleting your account…");
    session().then(function (s) {
      if (!s) throw Object.assign(new Error("Sign in again first."), { status: 401 });
      return fetch("api/osap-delete-account", { method: "POST", headers: { authorization: "Bearer " + s.access_token, "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { r: r, j: j }; }); }).then(function (x) {
      UI.busy = false;
      if (!x.r.ok || !x.j.deleted) { say((x.j && x.j.error) || "That did not go through. Try again."); return; }
      var c = x.j.canceled;
      say("Your account is deleted." + (c ? " Your " + name(c.tier) + " plan is canceled" + (c.refunded > 0 ? " and " + money(c.refunded, c.currency) + " is being refunded" : "") + "." : "") + " Erasing this device…");
      var bye = function () { forget(); sSet(K_NEWPW, null); UI.recover = false; return null; };
      bye(); /* the account is gone: its token goes at once, so Cancel on the erase screen cannot leave it here */
      setTimeout(function () { if (W.OSAP_WIPE && W.OSAP_WIPE.signOut) W.OSAP_WIPE.signOut(null); else location.reload(); }, 1500);
    }, function (err) { UI.busy = false; say(err && err.status === 401 ? "Sign in again first, then delete." : "That did not go through. Check your connection and try again."); });
  }
  function offerHtml() {
    var o = JF.offer || {}, tiers = (o.tiers || []).map(function (t) { return name(t); }), dis = UI.busy ? " disabled" : "";
    var what = tiers.length > 1 ? "plans (" + esc(tiers.join(" and ")) + ")" : esc((tiers[0] || "paid") + " plan");
    return "<p>We found an OSAP " + what + " billed to <b>" + esc(CFG.email || "this email") + "</b> on a different OSAP login of yours. Your team seat already covers everything it gives you.</p>" +
      "<p>Cancel it now? We refund the unused part to the card it was paid with, and Stripe emails the receipt. If you keep it, it goes on billing as before.</p>" +
      '<div class="trbtns"><button type="button" class="refresh primary" data-tr="offercancel"' + dis + ">Cancel it and refund</button>" +
      '<button type="button" class="refresh" data-tr="offerkeep"' + dis + ">Keep it</button></div>" +
      '<p class="obs">We ask this once. You can also cancel it later from that login, under Manage or cancel plan.</p>';
  }
  function answerOffer(a) {
    if (JF.offer) lSet("osap-offer-seen", JF.offer.at);
    UI.busy = true; say(a === "cancel" ? "Canceling…" : "Saving…");
    return session().then(function (s) {
      return fetch("api/osap-account", { method: "POST", headers: { authorization: "Bearer " + s.access_token, "content-type": "application/json" }, body: JSON.stringify({ offer: a }), cache: "no-store" });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { r: r, j: j }; }); }).then(function (x) {
      UI.busy = false; JF.offer = null; if (CFG) CFG.offer = null;
      var d = (x.j.done || []), paid = d.reduce(function (s, p) { return s + (p.refunded || 0); }, 0);
      if (a === "keep") { close(); return; }
      if (!x.r.ok || x.j.failed) { say("Not everything could be canceled just now. We will sort it out: write to support@axiom-intelligence-systems.com if it bills again."); return; }
      say(d.length ? "Canceled. " + (paid > 0 ? money(paid, d[0].currency) + " is being refunded to your card. " : "") + "A receipt comes by email." : "That plan had already ended. Nothing more to do.");
    }, function () { UI.busy = false; say("That did not go through. Check your connection and try again."); if (JF.offer) lSet("osap-offer-seen", null); });
  }
  function tourCards() {
    var t = JF.tour || {}, admin = t.role === "admin", n = JF.notice;
    var admins = (t.members || []).filter(function (m) { return m.admin && !m.me; }).map(function (m) { return m.call || ""; }).filter(Boolean);
    var plan = "<p>Your seat gives you the <b>Team plan</b>: everything in Full, paid by your team. Nothing locked, nothing for you to pay.</p>" +
      (n ? '<p class="trsoon">' + esc("Your own " + name(n.tier) + " plan has been canceled and will not bill again." + (n.refunded > 0 ? " The unused part, " + money(n.refunded, n.currency) + ", is being refunded to your card." : "") + " A receipt comes by email.") + "</p>" : "");
    return [
      { h: "Welcome to " + (t.name || "your team"), b: plan },
      { h: "Team alert areas", b: "<p>Your team shares areas to watch. When something new is reported in one, OSAP alerts you, for the areas you switch on. They do not count against your own alert limit.</p><p>Find them in Settings, Plan and sign-in, Team plans and my team, under <b>Team alert areas</b>.</p>" },
      { h: "Team cases", b: "<p>Cases your team works on together, with the same evidence, notes and findings, are in <b>My work</b>. When an admin adds you to one, it waits there for you to open.</p>" },
      admin
        ? { h: "You run this team", b: "<p>As an admin you invite and remove people, choose the seats and pay for them. <b>Team activity</b> on the team page shows every change and who made it.</p>" }
        : { h: "Who runs the team", b: "<p>" + (admins.length ? "Your team admin" + (admins.length > 1 ? "s are " : " is ") + "<b>" + esc(admins.join(", ")) + "</b>." : "Your team's admin added you to this team.") + " They add and remove people and pay for the seats. Questions about the team go to them.</p>" +
            "<p>Questions about OSAP itself go to <a href=\"mailto:support@axiom-intelligence-systems.com\">support@axiom-intelligence-systems.com</a>. You can leave the team at any time from the team page; you would then go back to the Free plan.</p>" }
    ];
  }
  function tourHtml() {
    var cards = tourCards(), i = Math.max(0, Math.min(JF.step, cards.length - 1)), c = cards[i], last = i === cards.length - 1;
    return '<p class="trstep">' + (i + 1) + " of " + cards.length + "</p><h3>" + esc(c.h) + "</h3>" + c.b +
      '<div class="trbtns"><button type="button" class="refresh primary" data-tr="' + (last ? "tourdone" : "tournext") + '">' + (last ? "Start using OSAP" : "Next") + "</button>" +
      (i ? '<button type="button" class="refresh" data-tr="tourback">Back</button>' : "") + "</div>";
  }
  /* need/why: the plan the person came for (a locked tool, a plan link). Its card is marked, and on a phone it comes first,
     so its buttons are in view without scrolling past the plan they already have (nightly review 2026-12-19). */
  function open(mode, msg, need, why) {
    if (!CFG) return;
    if (!BOX) {
      BOX = D.createElement("div"); BOX.id = "tierdlg"; BOX.hidden = true; BOX.setAttribute("role", "dialog"); BOX.setAttribute("aria-modal", "true"); BOX.setAttribute("aria-labelledby", "tr-h");
      BOX.addEventListener("click", onClick); BOX.addEventListener("submit", onSubmit); BOX.addEventListener("change", onTeamInput); BOX.addEventListener("input", onTeamInput); D.body.appendChild(BOX);
    }
    UI.mode = mode || "plans"; UI.msg = msg || ""; UI.need = need || null; UI.needWhy = why || "";
    if (UI.recover) UI.mode = "newpw";
    else if (isWall() && UI.mode !== "signup") UI.mode = "signin";
    else if (needTerms()) UI.mode = "terms";
    BOX.hidden = false; render();
    if (UI.mode === "users") loadUsers();
  }
  function close() { if (BOX && !isWall() && !UI.recover && !needTerms()) { if (UI.mode === "teamtour") endTour(); BOX.hidden = true; BOX.innerHTML = ""; } }
  function refreshPlan() {
    /* the plan's data rules are kept for the next start (assets/osap-datagate.js), which then skips what the plan cannot open */
    return session().then(account).then(function (j) { CFG = j; if (W.OSAP_DATA) W.OSAP_DATA.save(j); draw(); return j; });
  }
  /* the start right after signing in on the sign-in screen: the loading cover reads "Please wait while your data loads" and
     stays up until the page's files are in, so the map does not fill in piece by piece (owner 2026-12-21; index.html, the
     cover's script, reads and clears this mark) */
  function firstOpen() { sSet("osap-first-open", "1"); }
  function signedIn(msg) {
    var was = isWall() || STARTED_OUT;
    return refreshPlan().then(function () {
      /* coming from the sign-in screen nothing has loaded yet: start again signed in */
      if (was && CFG.signedIn) { UI.busy = true; say(msg + " Opening OSAP…"); firstOpen(); setTimeout(function () { location.reload(); }, 600); return; }
      var t = UI.after; UI.after = null; UI.mode = "plans"; UI.busy = false;
      if (t && rank(t) > rank(payTier())) { say(msg); buy(t); return; }
      /* a plan already paid for: reload so the page loads that plan's data */
      if (tier() !== "free") { say(msg + " Reloading with your " + name(tier()) + " plan…"); setTimeout(function () { location.reload(); }, 800); }
      else say(msg);
    });
  }
  function fail(err) { UI.busy = false; say(String(err && err.message || err)); }
  /* the reset link's sign-in has run out before a new password was saved: back to the sign-in screen for a new link */
  function lapsed() {
    UI.recover = false; UI.busy = false; sSet(K_NEWPW, null); forget();
    return refreshPlan().catch(function () {}).then(function () { open("signin", "That reset link has run out. Type your email, then choose Forgot password for a new one."); });
  }
  /* start the free trial: the server checks the account and sets the dates; then a new sign-in token, so the gate (which keeps a
     token's plan for a minute) sees Full on the reload */
  function startTrial() {
    UI.busy = true; say("Starting your free trial…");
    session().then(function (a) {
      if (!a) throw new Error("Sign in again, then start the trial.");
      return fetch("api/osap-account", { method: "POST", headers: { authorization: "Bearer " + a.access_token, "content-type": "application/json" }, body: JSON.stringify({ trial: "start" }), cache: "no-store" });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j.ok) throw new Error(j.error || "The trial could not be started. Try again in a minute."); }); })
      .then(function () { var a = lGet(K_AUTH); return a && a.refresh_token ? tokenGrant({ grant_type: "refresh_token", refresh_token: a.refresh_token }).catch(function () {}) : null; })
      .then(function () { return refreshPlan().catch(function () {}); })
      .then(function () { say("Your free trial is on: Full until " + day((trialOf(CFG) || {}).until || Date.now() + 14 * 864e5) + ". Reloading…"); setTimeout(function () { location.reload(); }, 1200); }).catch(fail);
  }
  /* Today's one-line card (assets/osap-today.js): the offer, or that the trial ends soon with the yearly price first. null when there is
     nothing to say or it was closed; closing one never hides the other. Not in the Google Play app. */
  var K_TRIALX = "osap-trial-closed";
  function trialNote() {
    var t = CFG && CFG.signedIn && !STORE && !needTerms() && CFG.trial;
    if (!t || (t.state === "on" && (!t.ending || t.paid)) || (t.state !== "on" && t.state !== "offer")) return null;
    if (lGet(K_TRIALX) === trialKey(t)) return null;
    if (t.state === "offer") return { title: "Try Full free for " + t.days + " days", text: "No card needed. Your account goes back to Free by itself.", button: "See the trial" };
    var P = (CFG.rules && CFG.rules.prices) || {};
    return { title: "Your free trial of Full ends on " + day(t.until), text: "Nothing is charged." + (payOn("full") && P.full ? " To keep Full: " + P.full + "." : ""), button: payOn("full") ? "See the plans" : "Details" };
  }
  function trialNoteClose() { if (CFG && CFG.trial) lSet(K_TRIALX, trialKey(CFG.trial)); }
  function trialKey(t) { return (CFG.uid || "") + t.state + (t.ranOn ? "7" : ""); } // the notice after a pause shows even if the day 11 one was closed
  function onSubmit(e) {
    e.preventDefault();
    var f = e.target, k = f.getAttribute("data-tr-form");
    if (/^tm/.test(k)) { teamSubmit(f, k); return; }
    if (k === "qanote") { if (!UI.busy) qaSend(f); return; }
    if (k === "delete") { if (!UI.busy) deleteAccount(f); return; }
    if (k === "suplook") { if (!UI.busy) supLookup(f.email.value.trim()); return; }
    if (k === "supact") { var sb = e.submitter || D.activeElement; if (!UI.busy && sb && sb.getAttribute("data-sup")) supAction(f, sb.getAttribute("data-sup")); return; }
    var em = f.email ? f.email.value.trim() : "", pw = f.password ? f.password.value : "";
    if (em) UI.email = em;
    if (k === "code") {
      UI.busy = true; say("Checking the code…");
      /* a new token after the code, so the gate (which keeps a token's plan for a minute) sees Full on the reload */
      var tester = false;
      codesApi({ use: f.code.value }).then(function (j) {
        tester = !!j.tester;
        var a = lGet(K_AUTH);
        return (a && a.refresh_token ? tokenGrant({ grant_type: "refresh_token", refresh_token: a.refresh_token }).catch(function () {}) : null);
      }).then(function () { return refreshPlan().catch(function () {}); /* Full's data rules kept for the reload */ })
        .then(function () { say("Code accepted: Full is on" + (tester ? ", with the QA button" : "") + ". Reloading…"); setTimeout(function () { location.reload(); }, 800); }).catch(fail);
      return;
    }
    if (k === "terms") {
      if (!f.agree || !f.agree.checked) { say("Tick the box to agree, or sign out."); return; }
      UI.busy = true; say("Saving…");
      session().then(function (a) {
        if (!a) throw new Error("Sign in again, then agree to the Terms.");
        return fetch("api/osap-account", { method: "POST", headers: { authorization: "Bearer " + a.access_token, "content-type": "application/json" }, body: JSON.stringify({ accept: CFG.terms.version }), cache: "no-store" });
      }).then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.ok) throw new Error(j.error || "Your agreement could not be saved."); }); })
        .then(function () { return refreshPlan(); })
        .then(function () { UI.busy = false; if (needTerms()) { say("Your agreement could not be saved. Try again."); return; } UI.mode = "plans"; UI.msg = ""; if (!showPlanLink()) close(); }).catch(fail);
      return;
    }
    if (k === "mkcode") {
      UI.busy = true; UI.newCode = null; say("Making a code…");
      UI.codeKind = f.kind.value;
      codesApi({ make: { for: f.for ? f.for.value : "", note: f.note.value, until: f.until.value, tester: f.kind.value === "tester" } }).then(function (j) { UI.busy = false; UI.newCode = j.code; UI.msg = ""; loadCodes(); }).catch(fail);
      return;
    }
    UI.busy = true; say(k === "signup" ? "Creating your account…" : k === "newpw" ? "Saving your password…" : "Signing in…");
    if (k === "signin") tokenGrant({ grant_type: "password", username: em, password: pw }).then(function (a) { markSignIn(); return syncLink(pw, a).then(function () { return signedIn("Signed in."); }); }).catch(fail);
    else if (k === "signup") jsonPost("/signup", { email: em, password: pw, data: { osap_terms: { version: CFG.terms && CFG.terms.version, at: new Date().toISOString() } } }).then(function (u) {
      UI.busy = false; UI.mode = isWall() ? "signin" : "plans";
      if (u && u.access_token) { var a0 = keep(u); markSignIn(); return syncLink(pw, a0).then(function () { return signedIn("Account made."); }); }
      say("Account made. Open the confirmation email we sent to " + em + ", then sign in here.");
    }).catch(fail);
    else if (k === "newpw") {
      /* changing it (not from a reset link) asks for the current one first, so an unlocked device cannot be taken over */
      var check = f.current ? tokenGrant({ grant_type: "password", username: CFG.email || "", password: f.current.value }).catch(function (err) {
        if (err && (err.status === 400 || err.status === 401)) throw new Error("Your current password is not right. If you have forgotten it, sign out and use Forgot password.");
        throw err;
      }) : session();
      check.then(function (a) {
        if (!a) return lapsed().then(function () { return false; });
        /* a device that syncs locks its code again with the new password */
        return jsonPost("/user", { password: pw }, a.access_token).then(function () { return syncCode() ? syncLink(pw, a) : null; }).then(function () { return true; });
      }).then(function (ok) {
        if (!ok) return;
        var rec = UI.recover; UI.recover = false; sSet(K_NEWPW, null);
        if (rec) return signedIn("Password saved. Use it to sign in from now on.");
        /* a change while signed in: the page already has this plan's data */
        UI.busy = false; UI.mode = "plans"; say("Password changed. Use the new one to sign in from now on.");
      }).catch(fail);
    }
  }
  function teamForm(f) {
    var p = { name: f.name ? f.name.value : "", plan: f.plan.value, interval: f.interval ? f.interval.value : "year", seats: f.seats ? f.seats.value : 0, launch: !!(f.launch && f.launch.checked) };
    if (p.plan === "org") p.interval = "year";
    if (p.plan === "pilot") p.interval = "once";
    return p;
  }
  /* choosing a plan redraws the form (seats and how it is paid differ); typing seats updates only the price line */
  function onTeamInput(e) {
    var f = e.target.form;
    if (!f || f.getAttribute("data-tr-form") !== "tmnew") return;
    var p = teamForm(f), was = TM.form || {};
    if (p.plan !== was.plan) { var B = CFG.rules.business[p.plan]; if (p.plan !== "pilot" && !(p.seats >= B.minSeats)) p.seats = B.minSeats; TM.form = p; render(); var n = BOX.querySelector('input[name="name"]'); if (n) n.value = p.name; return; }
    TM.form = p;
    var el = BOX.querySelector("[data-tm-price]"); if (el) el.textContent = tmPriceLine(p.plan, p.interval, p.seats, p.launch && TM.data && TM.data.launchLeft > 0);
  }
  function teamSubmit(f, k) {
    var t = TM.data && TM.data.team;
    if (k === "tmnew") {
      var p = teamForm(f); TM.form = p;
      teamCmd({ cmd: "create", name: p.name, plan: p.plan, interval: p.interval, seats: Number(p.seats), launch: p.launch }, "Setting up the team…", "Team set up. Pay for it to open the seats.");
      return;
    }
    if (!t) return;
    if (k === "tminvite") {
      var cs = Array.prototype.filter.call(f.querySelectorAll('input[name="case"]'), function (x) { return x.checked; }).map(function (x) { return { "case": x.value, role: f.crole ? f.crole.value : "analyst" }; });
      teamCmd({ cmd: "invite", team: t.id, email: f.email.value.trim(), cases: cs }, "Inviting…", "Invited. They join from Settings > Plan and sign-in > Team plans, signed in with that email.");
    } else if (k === "tmlink") teamCmd({ cmd: "link", team: t.id, "case": f["case"].value }, "Linking the case…", "Case linked.");
    else if (k === "tmseats") {
      UI.busy = true; say("Changing seats with Stripe…");
      teamsApi({ cmd: "seats", team: t.id, seats: Number(f.seats.value) }).then(function () {
        UI.busy = false; UI.msg = "Stripe is changing your seats. They show here once Stripe confirms, usually within a minute.";
        setTimeout(function () { loadTeam(true); }, 5000); render();
      }).catch(fail);
    }
    else if (k === "tmorg") teamCmd({ cmd: "plan", team: t.id, plan: "org", seats: Number(f.seats.value) }, "Choosing Organization…", "Organization chosen. Pay for it below; the pilot's credit is taken off.");
  }
  function teamClick(b) {
    var k = b.getAttribute("data-tm"), t = TM.data && TM.data.team, id = b.getAttribute("data-team") || (t && t.id);
    if (k === "pay") { teamPay(id); return; }
    if (k === "accept") { teamCmd({ cmd: "accept", team: id }, "Joining…", "You joined the team."); return; }
    if (k === "decline") { teamCmd({ cmd: "decline", team: id }, "Declining…", "Invite declined."); return; }
    if (k === "remove") { if (!W.confirm("Remove this person from the team? They lose the seat and are removed from the team's cases.")) return; teamCmd({ cmd: "remove", team: id, member: b.getAttribute("data-member") }, "Removing…", "Removed. Their seat stays paid to the end of this period and is free for someone new. To pay for fewer seats, change the seats below."); return; }
    if (k === "admin" || k === "unadmin") { teamCmd({ cmd: "admin", team: id, member: b.getAttribute("data-member"), on: k === "admin" }, "Saving…", "Saved."); return; }
    if (k === "uninvite") { teamCmd({ cmd: "uninvite", team: id, email: b.getAttribute("data-email") }, "Canceling the invite…", "Invite canceled."); return; }
    if (k === "unlink") { teamCmd({ cmd: "unlink", team: id, "case": b.getAttribute("data-case") }, "Unlinking…", "Case unlinked."); return; }
    if (k === "leave") { if (!W.confirm("Leave the team? You lose the seat and the team's cases and alert areas, and go back to the Free plan. Your own saved work stays, and you can buy Full again at any time.")) return; teamCmd({ cmd: "leave", team: id }, "Leaving…", "You left the team."); }
  }
  function onClick(e) {
    var t = e.target;
    if (t === BOX || (t.closest && t.closest(".x"))) { close(); return; }
    var b = t.closest && t.closest("[data-tr],[data-tr-buy],[data-tr-off],[data-tr-sort],[data-tm]"); if (!b || UI.busy) return;
    if (b.hasAttribute("data-tr-sort")) { setSort(b.getAttribute("data-tr-sort")); return; }
    if (b.hasAttribute("data-tm")) { teamClick(b); return; }
    if (b.hasAttribute("data-tr-off")) {
      if (!W.confirm("Turn this code off? If someone used it, their account goes back to its own plan.")) return;
      UI.busy = true; say("Turning the code off…");
      /* the Users table above shows plans too: reload both, or the account that used the code still reads Full until Refresh */
      codesApi({ off: b.getAttribute("data-tr-off") }).then(function () { UI.busy = false; UI.newCode = null; loadUsers("Code turned off."); }).catch(fail);
      return;
    }
    if (b.hasAttribute("data-tr-buy")) { buy(b.getAttribute("data-tr-buy"), b.getAttribute("data-tr-period")); return; }
    var k = b.getAttribute("data-tr");
    if (k === "swyes" && UI.sw) { var to = UI.sw.to; UI.busy = true; say("Changing your plan…"); stripeBuy(to, true); return; }
    if (k === "trial") { startTrial(); return; }
    if (k === "swno") { UI.sw = null; say(""); return; }
    if (k === "notnow") { JF.invite = null; close(); return; }
    if (k === "tournext" || k === "tourback") { JF.step += k === "tournext" ? 1 : -1; render(); return; }
    if (k === "tourdone") { close(); setTimeout(joinFlow, 300); return; }
    if (k === "delete") { UI.mode = "delete"; say(""); return; }
    if (k === "offercancel" || k === "offerkeep") { answerOffer(k === "offercancel" ? "cancel" : "keep"); return; }
    if (k === "signin" || k === "signup" || k === "plans" || k === "newpw") {
      var typed = BOX.querySelector('input[name="email"]'); if (typed && typed.value) UI.email = typed.value.trim();
      UI.mode = k; say(""); return;
    }
    if (k === "passkeys") { close(); stepUp().then(function (s) { s.open(); }, function (x) { open("plans", x.message); }); return; }
    if (k === "users") { UI.msg = ""; UI.newCode = null; loadUsers(); return; }
    if (k === "suplog") { loadSupLog(false); return; }
    if (k === "team") { UI.mode = "team"; UI.msg = ""; TM.data = null; TM.cases = null; render(); if (CFG.signedIn) loadTeam(); return; }
    if (k === "copy") {
      var done = function () { say("Code copied."); };
      try { navigator.clipboard.writeText(UI.newCode).then(done, function () { say("Copy did not work: select the code and copy it."); }); } catch (e2) { say("Copy did not work: select the code and copy it."); }
      return;
    }
    if (k === "qahide") { qaHideFab(); render(); return; }
    if (k === "forgot") {
      var em = (BOX.querySelector('input[name="email"]') || {}).value;
      if (!em || !/\S@\S/.test(em)) { say("Type your email first, then choose Forgot password."); return; }
      UI.email = em.trim(); UI.busy = true; say("Sending a reset link…");
      /* the same answer whether or not the email has an account, so the screen does not tell who uses OSAP */
      var sent = function () { UI.busy = false; say("If " + UI.email + " has an account, a reset link is on its way. Open it on this device; it signs you in and asks for a new password."); };
      jsonPost("/recover", { email: UI.email }).then(sent, function (err) { if (err && (err.status === 404 || err.status === 422)) sent(); else fail(err); });
      return;
    }
    if (k === "signout") {
      var bye = function () {
        if (CFG.step && W.OSAP_STEPUP) W.OSAP_STEPUP.end(); /* this browser owes the passkey again */
        var a = lGet(K_AUTH); forget(); sSet(K_NEWPW, null); UI.recover = false;
        return a ? fetch(ID + "/logout", { method: "POST", headers: { authorization: "Bearer " + a.access_token } }).catch(function () {}) : null;
      };
      /* owner 2026-12-16: save first, then signing out erases this device (assets/osap-wipe.js signOut) */
      if (W.OSAP_WIPE && W.OSAP_WIPE.signOut) { W.OSAP_WIPE.signOut(bye); return; }
      UI.busy = true; bye(); say("Signed out. Reloading…"); setTimeout(function () { location.reload(); }, 600);
    }
  }
  /* links in Identity's emails come back with a token in the address: confirm the account, or set a new password */
  /* the page started for one account and an email link then signed in another (owner 2026-12-23: a new Free account opened
     its confirmation link in a browser where a staff account was signed in, and kept that account's QA button). The page is
     started again for the new account, so nothing set up for the first one (QA button, owner tools, locked layers) stays. */
  var K_SWITCHED = "osap-email-switched";
  function fromEmail() {
    var sw = sGet(K_SWITCHED); sSet(K_SWITCHED, null);
    var m = EMAIL_LINK; EMAIL_LINK = null;
    if (!m) {
      if (sw === "signup" && CFG && CFG.signedIn) { open("plans", "Email confirmed. You are signed in."); return Promise.resolve(true); }
      return Promise.resolve(false);
    }
    var rec = m[1] === "recovery", was = CFG && CFG.signedIn ? String(CFG.email || "") : "";
    return jsonPost("/verify", { token: decodeURIComponent(m[2]), type: rec ? "recovery" : "signup" }).then(function (t) {
      if (!keep(t)) throw new Error("no token");
      markSignIn();
      if (!rec && isWall()) { firstOpen(); location.reload(); return true; }
      /* a reset link signs in for one purpose: the new password. Kept for this tab, so a reload asks again. */
      if (rec) { UI.recover = true; sSet(K_NEWPW, "1"); }
      return refreshPlan().catch(function () {}).then(function () {
        if (was && !(CFG && CFG.signedIn && String(CFG.email || "") === was)) {
          sSet(K_SWITCHED, rec ? "recovery" : "signup"); UI.busy = true; firstOpen();
          if (W.OSAP_BOOT) W.OSAP_BOOT.show(); location.reload(); return true;
        }
        if (rec) open("newpw"); else open("plans", "Email confirmed. You are signed in."); return true;
      });
    }, function (err) {
      var why = err && err.status === 0 ? err.message : rec ? "That reset link has expired or was already used. Type your email, then choose Forgot password for a new one."
        : "That confirmation link has expired or was already used. If you confirmed already, sign in.";
      return refreshPlan().catch(function () {}).then(function () { open("plans", why); return true; });
    });
  }

  function css() {
    var lock = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath fill='%23fff' d='M4 7V5a4 4 0 0 1 8 0v2h1v8H3V7zm2 0h4V5a2 2 0 0 0-4 0z'/%3E%3C/svg%3E\")";
    var s = D.createElement("style");
    s.textContent = "#atk-tools [data-tier-need]{position:relative;opacity:.62}" +
      "#atk-tools [data-tier-need]::after{content:'';position:absolute;right:3px;top:3px;width:13px;height:13px;border-radius:50%;background:#e8590c " + lock + " center/9px no-repeat}" +
      ".dsrow[data-tier-need]{opacity:.62}.dsrow[data-tier-need] .dsname::after{content:attr(data-tier-label);margin-left:6px;font-size:10px;font-weight:700;color:#fff;background:#e8590c;border-radius:3px;padding:0 4px}" +
      "#tierdlg{position:fixed;inset:0;z-index:100002;overflow:auto;background:rgba(0,0,0,.45);padding:16px}" +
      "#tierdlg .cbox{max-width:560px;margin:0 auto;background:var(--surface);color:var(--ink);border-radius:8px;padding:14px 18px 18px;font-size:13px;line-height:1.45;box-shadow:0 6px 24px rgba(0,0,0,.3)}" +
      "#tierdlg .chead{display:flex;align-items:center;gap:8px}#tierdlg .chead h2{margin:0;font-size:18px;flex:1}" +
      "#tierdlg .chead .x{font-size:26px;min-width:44px;min-height:44px;background:none;border:none;color:var(--ink);cursor:pointer}#tierdlg .obs{color:var(--muted)}" +
      "#tierdlg .trsupt td{white-space:normal;overflow-wrap:anywhere}#tierdlg .trsup{margin:10px 0;padding:8px 10px;border:1px solid var(--line);border-left:4px solid #2e7d32;border-radius:6px}#tierdlg .trsup.no{border-left-color:#c62828}" +
      "#tierdlg .trbtns{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 2px}#tierdlg .trbtns>*{min-height:40px}" +
      "#tierdlg .trmsg{background:var(--surface2);border-left:3px solid #1c7ed6;padding:6px 10px;margin:8px 0}" +
      "#tierdlg .trplans{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:10px 0}" +
      "#tierdlg .trplan{border:1px solid var(--line,rgba(127,127,127,.35));border-radius:6px;padding:8px 10px;display:flex;flex-direction:column;gap:6px}" +
      "#tierdlg .trplan.cur{border-color:#1c7ed6}#tierdlg .trplans.hasneed .trplan.cur{border-color:var(--line,rgba(127,127,127,.35))}#tierdlg .trplan.need{border:2px solid #1c7ed6;padding:7px 9px}" +
      "@media (max-width:520px){#tierdlg .trplans{grid-template-columns:1fr}#tierdlg .trplan.need{order:-1}#tierdlg .trplan.cur{order:1}}" +
      "#tierdlg .trplan h3{margin:0;font-size:15px}#tierdlg .trplan h3 i{font-size:11px;font-weight:400;color:var(--muted)}" +
      "#tierdlg .trplan .trpay{margin:0}#tierdlg .trplan .trpay button.refresh{flex:1 1 0;padding:8px 6px}#tierdlg .trplan p{margin:0;flex:1}#tierdlg .trplan p.trprice{flex:0;font-weight:700}#tierdlg .trplan button{min-height:40px}" +
      "#tierdlg form{display:flex;flex-direction:column;gap:8px;margin-top:8px}#tierdlg label{display:flex;flex-direction:column;gap:3px;font-weight:600}" +
      /* 16px: iPhone zooms the page into any smaller box it focuses */
      "#tierdlg input{font:inherit;font-size:16px;padding:8px;min-height:44px;box-sizing:border-box;width:100%}" +
      "#tierdlg .trbtns button.refresh,#tierdlg .trplan button.refresh{font-size:14px;padding:8px 14px;min-height:44px;border-radius:6px}" +
      /* the sign-in screen: the theme's own page colour, the form in the middle of the screen */
      "#tierdlg[hidden]{display:none}#tierdlg.trwall{background:var(--paper,#f4f6f8);display:flex;padding:16px max(16px,env(safe-area-inset-right)) 16px max(16px,env(safe-area-inset-left))}" +
      "#tierdlg.trwall .cbox{margin:auto;width:100%;max-width:420px;box-shadow:0 2px 12px rgba(0,0,0,.12);border:1px solid var(--line,rgba(127,127,127,.35))}" +
      "#tierdlg .trbrand{display:flex;flex-direction:column;align-items:center;gap:6px;margin:4px 0 12px;font-weight:700;letter-spacing:.08em;font-size:14px}" +
      "#tierdlg .trbrand img{width:72px;height:72px;border-radius:50%}" +
      "#tierdlg.trwall .trbtns button.primary[type=submit]{flex:1 1 100%}" +
      /* on the sign-in screen the other way in (new account / have one) is a full-width second button, Forgot password a quiet link */
      "#tierdlg.trwall .trbtns button[data-tr=signup],#tierdlg.trwall .trbtns button[data-tr=signin]{flex:1 1 100%}" +
      "#tierdlg.trwall .trbtns button[data-tr=forgot]{flex:1 1 100%;background:none;border:none;box-shadow:none;color:var(--accent,#1c5d99);text-decoration:underline;text-underline-offset:2px;cursor:pointer}" +
      /* Delete my account: the one red button, as the erase screen's is */
      "#tierdlg form[data-tr-form=delete] button.primary[type=submit]{background:#c92a2a;border-color:#c92a2a;color:#fff}" +
      "#tierdlg .trasked{border:1px solid var(--line,rgba(127,127,127,.35));border-left:4px solid var(--accent,#1c5d99);border-radius:6px;padding:8px 12px;margin:6px 0 8px}#tierdlg .trasked h3{margin:0;font-size:17px}#tierdlg .trasked p{margin:4px 0;line-height:1.4}#tierdlg .trasked p:last-child{margin:0}#tierdlg .trasked a{display:inline-block;padding:10px 0;font-weight:600}" +
      "#tierdlg .trpitch{font-size:15px;font-weight:600;line-height:1.4;margin:6px 0 8px}" +
      /* daily summaries are on Full: on a plan without them the Today page leaves out the box rather than saying none was built */
      "html[data-osap-tier=free] .tddaily{display:none!important}" +
      "#tierdlg th[aria-sort]{padding:0}#tierdlg .trsort{font:inherit;font-weight:inherit;text-transform:inherit;letter-spacing:inherit;color:inherit;background:none;border:0;padding:4px 6px;min-height:32px;width:100%;text-align:left;cursor:pointer;white-space:nowrap}#tierdlg .trsort:hover,#tierdlg .trsort:focus-visible{text-decoration:underline}#tierdlg th[aria-sort=ascending],#tierdlg th[aria-sort=descending]{background:var(--chip,rgba(28,126,214,.12))}" +
      "#tierdlg .trusers{overflow:auto;max-height:60vh}#tierdlg .cbox:has(.trusers){max-width:900px}" +
      "#tierdlg table{border-collapse:collapse;width:100%;font-size:12px}#tierdlg th,#tierdlg td{text-align:left;padding:4px 6px;border-bottom:1px solid var(--line,rgba(127,127,127,.35));white-space:nowrap}" +
      "#tierdlg td i{font-size:11px;color:var(--muted)}#tierdlg h3{margin:16px 0 4px;font-size:15px}#tierdlg td .refresh{min-height:32px;font-size:12px}" +
      "#tierdlg .trstep{margin:0;font-size:12px;opacity:.75}#tierdlg .trstep+h3{margin-top:4px}" + "#tierdlg .trnewcode{border:1px solid #1c7ed6;border-radius:6px;padding:4px 10px;margin:8px 0}#tierdlg .trnewcode code{font-size:16px;font-weight:700;user-select:all}" +
      "#tierdlg select{font:inherit;font-size:16px;padding:8px;min-height:44px}#tierdlg label.trcheck{flex-direction:row;align-items:flex-start;gap:8px;font-weight:400}#tierdlg label.trcheck input{width:auto;min-height:0;margin-top:3px}" +
      "#tierdlg .trsoon{border-left:4px solid #1c7ed6;background:var(--chip,rgba(28,126,214,.1));border-radius:4px;padding:6px 10px;margin:8px 0}#tierdlg .trsoon a{word-break:break-all}" +
      "#tierdlg .trtest{background:#fff3bf;color:#5c3c00;border-radius:4px;padding:4px 8px;font-weight:600}#tierdlg p.trprice{font-weight:700}#tierdlg .cbox:has([data-tr-form=tminvite]){max-width:760px}" +
      /* the QA button stays in front of every window a tester may want to report on: Today, an open report, Follow the trail and
         the other pop-up windows (up to 100600). Each used to cover it in turn (owner 2026-12-10, 2026-12-30, 2027-01-01). Only the
         start, lock, sign-out and wipe screens (300000 and up) stay above it. It steps aside while this dialog is open, and the
         note form opens in front of the window it is about. */
      "#osap-qa-fab{position:fixed;left:10px;bottom:84px;z-index:270000;min-width:44px;min-height:44px;border-radius:22px;border:2px solid #fff;background:#5f3dc4;color:#fff;font:700 14px/1 system-ui,sans-serif;box-shadow:0 2px 6px rgba(0,0,0,.35);cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none}#osap-qa-fab.dragging{cursor:grabbing;opacity:.85}" +
      /* on Today it starts at the bottom right: on the left it sat on the buttons under each headline (owner 2027-01-01). Help's
         open panel takes that corner, so it goes left then. A place the tester dragged it to always wins (fabPlace). */
      "html.td-on:not(:has(#helpchat.open)) #osap-qa-fab{left:auto;right:16px;bottom:max(92px,calc(env(safe-area-inset-bottom,0px) + 84px))}" +
      "body:has(>#tierdlg:not([hidden])) #osap-qa-fab{visibility:hidden}#tierdlg.trqaform{z-index:280000}@media print{#osap-qa-fab,#osap-qa-toast{display:none!important}}" +
      "#tierdlg .trshot{margin:8px 0}#tierdlg .trshot img{display:block;max-width:100%;max-height:240px;border:1px solid var(--line,#ccc);border-radius:4px}#tierdlg .trshot figcaption{font-size:12px;color:var(--muted)}" +
      "#tierdlg .trqaerr{background:#fff5f5;color:#a51111;border-left:3px solid #e03131;padding:6px 10px;margin:8px 0}" +
      "#osap-qa-toast{position:fixed;left:50%;bottom:calc(24px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:290000;width:max-content;max-width:min(420px,calc(100vw - 32px));box-sizing:border-box;background:#2b8a3e;color:#fff;font:600 15px/1.35 system-ui,sans-serif;padding:12px 16px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.35)}" +
      "#tierdlg textarea{font:inherit;font-size:16px;padding:8px;width:100%;box-sizing:border-box}#tierdlg .trqa{font-size:13px;color:var(--muted)}" +
      "#tierdlg .trtrial{border:1px solid var(--line,rgba(127,127,127,.35));border-left:4px solid #2b8a3e;border-radius:6px;padding:10px 14px;margin:10px 0}#tierdlg .trtrial h3{margin:0;font-size:17px}#tierdlg .trtrial p{margin:4px 0 0}" +
      "#tierdlg .trtester{border-left:3px solid #5f3dc4;padding-left:8px}#tierdlg form.trcode{margin-top:12px}#tierdlg .trlegal{margin:12px 0 0;font-size:12px;color:var(--muted)}";
    D.head.appendChild(s);
  }

  /* the owner's second step (assets/osap-stepup.js): CFG.step is only ever set for the owner's own account, so nobody else asks
     for that file */
  function stepUp() {
    if (W.OSAP_STEPUP) return Promise.resolve(W.OSAP_STEPUP);
    return new Promise(function (res, rej) {
      var sc = D.createElement("script"); sc.src = new URL("assets/osap-stepup.js", D.baseURI).href;
      sc.onload = function () {
        W.OSAP_STEPUP.start({ on: CFG.step.on, held: CFG.step.held, token: function () { return session().then(function (a) { return a ? a.access_token : null; }); } });
        res(W.OSAP_STEPUP);
      };
      sc.onerror = function () { rej(new Error("The passkey screen did not load. Check your connection, then try again.")); };
      (D.head || D.documentElement).appendChild(sc);
    });
  }

  /* settled once the plan is known, or once it is clear this is not the Netlify site (OSAP_TIER.ready) */
  var readyDone, READY = new Promise(function (r) { readyDone = r; });
  function start() {
    refreshPlan().then(function () {
      readyDone();
      if (W.OSAP_DATA && W.OSAP_DATA.site) W.OSAP_DATA.site(true);
      STARTED_OUT = !CFG.signedIn;
      css(); draw(); qaButton();
      if (CFG.step && CFG.step.on) stepUp().catch(function () { /* owner tools stay locked; Plan and sign-in > Owner passkeys tries again */ });
      D.addEventListener("click", guard, true);
      D.addEventListener("change", function (e) { var r = e.target.closest && e.target.closest(".dsrow[data-tier-need]"); if (r && e.target.type === "checkbox") e.target.checked = false; }, true);
      new MutationObserver(drawSoon).observe(D.body, { childList: true, subtree: true });
      /* renewed before it runs out (session() renews in its last five minutes), and as soon as the app is opened again: a
         phone stops the timers while OSAP is in the background, and a feed asked for with a run-out sign-in is refused */
      setInterval(function () { session(); }, 4 * 60000);
      D.addEventListener("visibilitychange", function () { if (!D.hidden) session(); });
      fromEmail().then(function (done) {
        if (done) return;
        /* back from Stripe's checkout page (stripeBuy, teamPay): wait for the webhook to switch the plan or the team on */
        var back = /[?&]checkout=(done|team|cancel)(&|$)/.exec(location.search);
        if (back) {
          try { var q1 = new URLSearchParams(location.search); q1.delete("checkout"); history.replaceState(null, "", location.pathname + (String(q1) ? "?" + q1 : "") + location.hash); } catch (e) { /* keep the address */ }
          if (back[1] === "done" && CFG.signedIn) { open("plans"); paid(); }
          else if (back[1] === "team" && CFG.signedIn) { open("plans"); UI.mode = "team"; TM.data = null; render(); teamPaid(); }
          else open("plans", "Checkout closed. Nobody was charged.");
          return;
        }
        /* a reset link opened in this tab, and the page reloaded before the new password was saved */
        if (sGet(K_NEWPW) && CFG.signedIn) { UI.recover = true; open("newpw"); return; }
        sSet(K_NEWPW, null);
        if (passStart()) return;
        if (needTerms()) { open("terms"); return; }
        /* ?plans=team, the company website's Team and Organization buttons: open straight on Team plans, where a team is set up
           and paid for. The address keeps it until the account is signed in, so a sign-in that reloads the page comes back here. */
        if (/[?&]plans=team(&|$)/.test(location.search) && !isWall()) {
          if (CFG.signedIn) try { var q3 = new URLSearchParams(location.search); q3.delete("plans"); history.replaceState(null, "", location.pathname + (String(q3) ? "?" + q3 : "") + location.hash); } catch (e) { /* keep the address */ }
          open("plans"); UI.mode = "team"; TM.data = null; TM.cases = null; render(); if (CFG.signedIn) loadTeam();
          return;
        }
        if (isWall()) open("signin", MOVED ? MOVED_MSG : "");
        else if (showPlanLink()) { /* the plans are open with the linked plan ready */ }
        else if (MOVED) open("plans", MOVED_MSG);
      });
      /* a token that had run out was renewed after the page had asked for its data (the gate refused those files, 401, and
         the saved copies were shown), or the plan kept on this device was lower than the one read now (so files it includes
         were skipped): load once more. Files this plan cannot open do not count. */
      try {
        var gate = W.OSAP_DATA, opens = function (u) { return !gate || gate.ok(u); };
        if (sessionStorage.getItem(K_RELOAD) !== "1" && ((gate && gate.late && gate.late() && CFG.signedIn) || (gate && gate.skipped().some(opens)) || (tier() !== "free" && W.performance && performance.getEntriesByType &&
          performance.getEntriesByType("resource").some(function (r) { return /\/data\//.test(r.name) && r.responseStatus === 402 && opens(r.name); })))) {
          /* behind the loading cover (still held for a run-out sign-in), so nothing on the page is tapped and then lost */
          /* the refused files hold the countries, so this start may have fallen back to Thailand and rewritten the address */
          if (gate && gate.late && gate.late() && typeof W.OSAP_START_HASH === "string") history.replaceState(null, "", location.pathname + location.search + W.OSAP_START_HASH);
          sessionStorage.setItem(K_RELOAD, "1"); if (W.OSAP_BOOT) W.OSAP_BOOT.show(); location.reload(); return;
        } else sessionStorage.removeItem(K_RELOAD);
      } catch (e) { /* no reload */ }
      if (W.OSAP_DATA && W.OSAP_DATA.release) W.OSAP_DATA.release();
    }, function (err) {
      /* the host answers with a server error: this is still the Netlify site, so nothing is remembered to the contrary. Signed in,
         the app goes on with this device's saved copies (sw.js broke). Signed out, it stays shut and says why: taking the error for
         "no paywall here" would open the copies an earlier account left on this device. tests/sw_host_error_smoke.mjs */
      if (err && err.down) {
        readyDone();
        if (W.OSAP_DATA && W.OSAP_DATA.dark && W.OSAP_DATA.dark()) { if (W.OSAP_SIGNIN_FAIL) W.OSAP_SIGNIN_FAIL("OSAP's server is having trouble.", "You can sign in once it is back. Try again in a few minutes."); return; }
        if (W.OSAP_DATA && W.OSAP_DATA.release) W.OSAP_DATA.release();
        return;
      }
      readyDone(); /* not the Netlify site: no paywall here */
      /* a start that held back its data because the address looked like the Netlify site: remember it is not, and start again */
      if (W.OSAP_DATA && W.OSAP_DATA.site) { W.OSAP_DATA.site(false); if (W.OSAP_DATA.dark && W.OSAP_DATA.dark()) { location.reload(); return; } }
      if (W.OSAP_DATA && W.OSAP_DATA.release) W.OSAP_DATA.release();
    });
  }

  W.OSAP_TIER = {
    on: function () { return !!CFG; },
    /* "play" inside the Google Play app, else "": no buying in the app (above) */
    store: function () { return STORE ? "play" : ""; },
    tier: tier,
    owner: function () { return !!(CFG && CFG.owner); },
    /* may this account see the Easter egg hunt before its opening day (the owner and the testers; the server checks again) */
    hunt: function () { return !!(CFG && CFG.hunt); },
    signedIn: function () { return !!(CFG && CFG.signedIn); },
    /* the account's access token, renewed when near its end, or null signed out (assets/osap-reviews.js) */
    token: function () { return session().then(function (a) { return a ? a.access_token : null; }); },
    /* Sync my devices (assets/osap-sync.js): keep this device's sync code on the account, locked with the password, or remove it */
    syncSave: syncSave,
    syncForget: syncForget,
    ready: READY,
    open: function () { open("plans"); },
    users: function () { if (CFG && CFG.owner) open("users"); },
    /* staff: "owner", "support" or null (netlify/functions/osap-account.mjs); only shows the Support button, the server checks every call */
    staff: function () { return (CFG && CFG.staff) || null; },
    support: function () { if (CFG && CFG.staff) open("support"); },
    /* qa: "owner", "support", "qa" or null (netlify/functions/osap-account.mjs); only shows the QA note button, the server checks every note */
    qa: function () { return (CFG && CFG.qa) || null; },
    qaNote: qaOpen,
    trialNote: trialNote,
    trialNoteClose: trialNoteClose,
    lockedPane: lockedPane,
    /* what is owner-only on the page (LOCKED_HIDE): Turn on all layers (assets/osap-mlfold.js) never switches anything inside it */
    lockedSel: function () { return LOCKED_HIDE; },
    /* the screen-picture helpers the map picture shares with the QA screenshot (assets/osap-mapshot.js): html2canvas, the color
       fix, what a picture must leave out of owner-only layers, and whether this account can show any */
    shot: { load: loadH2c, fixColors: fixColors, lockedHide: LOCKED_HIDE, lockedHere: lockedHere },
    allows: function (need) { return !locked(need); },
    /* who is signed in and on which plan, for the account chip (owner 2026-12-06: "a user name displayed at the top that says the
       user name and the tier they are using. they click on this and they can recieve the option to upgrade"). The name is the
       part of the email before the @ (accounts have no other name); top is true on the highest plan, so there is nothing to upgrade to
       (also inside the Google Play app, where nothing is sold: no Upgrade sign).
       null off the Netlify site (no paywall) or before the plan is known. */
    account: function () {
      if (!CFG) return null;
      var t = tier(), em = CFG.signedIn ? String(CFG.email || "") : "";
      /* a seat on a paid team reads Team, not the Full plan the seat gives (owner 2026-12-07: "if its team it needs to say team";
         CFG.seat comes from netlify/functions/osap-account.mjs, as on Plan and sign-in) */
      return { signedIn: !!CFG.signedIn, email: em, user: em.split("@")[0] || (CFG.signedIn ? "Account" : ""), tier: t, tierName: CFG.seat ? "Team" : trialOf(CFG) ? "Full trial" : name(t), top: !!CFG.seat || STORE || rank(payTier()) >= TIERS.length - 1 };
    },
    /* the plan a feature inside a tool needs (tools/tiers.mjs FEATURES), or null when the rules do not name it */
    /* the OSAP course's lessons and the plan each needs (tools/course.mjs courseForPage, via api/osap-account), or null off the
       Netlify site or before the plan is known; the guide's Course section draws them, the gate (osap-course.js) checks each video */
    course: function () { return (CFG && CFG.rules && CFG.rules.course) || null; },
    need: function (f) { return (CFG && CFG.rules && CFG.rules.features && CFG.rules.features[f]) || null; },
    /* the plan a toolbar tool ("tool", its data-atk) or a data set ("set", its id) needs when this plan lacks it, else "" (osap-findall.js) */
    needs: function (kind, id) { var n = kind === "set" ? needSet(id) : needTool(id); return locked(n) ? n : ""; },
    /* One lock for every door (audit 21 Dec 2026: the locks sat on the toolbar buttons only, so the long-press ring, Reports, the
       Route panel and the DZSO and Dive sheets opened paid tools without the plan). A door calls this with the tool's
       toolbar id (tools/tiers.mjs TOOLS) before it opens the tool: true when this plan has it (and off the Netlify site, where there
       is no paywall), else false and the plans sheet opens naming the plan (quiet: no sheet). A sign only, like every lock here. */
    /* a planning tool the menus leave out for everyone but the owner (tools/tiers.mjs MENU_HIDDEN); false where there is no paywall */
    menuHidden: function (k) { return !!(CFG && !CFG.owner && (CFG.rules.menuHidden || []).indexOf(k) >= 0); },
    tool: function (k, quiet) { var n = needTool(k); if (!locked(n)) return true; if (!quiet) open("plans", "That needs the " + name(n) + " plan."); return false; },
    /* the same door for a feature (tools/tiers.mjs FEATURES), such as "archive": what is its name in the message. The plans open with the plan it needs marked */
    feature: function (f, what, quiet) { var n = CFG && CFG.rules.features && CFG.rules.features[f]; if (!n || !locked(n)) return true; if (!quiet) open("plans", what + " needs the " + name(n) + " plan.", n, "includes it"); return false; },
  };
  if (D.readyState === "loading") D.addEventListener("DOMContentLoaded", start); else start();
})();
