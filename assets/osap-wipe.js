/* AXIOM OSAP: panic wipe (Shane 2026-10-20, for users who must stay digitally secure: "Do all of it").
   One confirmed hold erases everything OSAP keeps in this browser, then leaves the page blank:
   - localStorage and sessionStorage (saved points, drawn areas, routes, watches, workspaces, settings, the sync code, the
     sign-in token, the passkey unlock);
   - every IndexedDB database of this site (photos, sync state, the unlocked owner key, team workspace, the import undo copy,
     the on-device AI model);
   - every Cache Storage cache (the app's offline copy, saved data files, map tiles, offline maps) and the service worker;
   - this site's cookies (nf_jwt, the data gate's sign-in);
   - then asks OSAP's server (netlify/functions/osap-wipe.mjs) for a Clear-Site-Data answer, so the browser itself clears
     anything the steps above could not reach. Best effort: the wipe does not wait long for it and works with no signal.
   Opened from Settings > Erase this device, or by opening OSAP with #panic on the end of the address (a bookmark or a
   home-screen link), which shows the same confirm screen at once, above the sign-in screen too. Nothing is erased without
   holding "Hold to erase" until it fills (assets/osap-hold.js; Shane 2026-12-18): a link or a stray tap can never wipe a device.
   Not reachable from a web page: the browser's own history, files already downloaded or shared, the passkey in the phone's
   keychain, the account on OSAP's server, and the encrypted copies on the sync relays (unreadable without the sync code,
   which this erases). The confirm screen says so.
   Loaded early (index.html, right after osap-lock.js) so that it works before the rest of the page and when signed out.
   window.OSAP_WIPE {open, close, run} (run(opts) erases without asking; tests use it with {stay:true}). */
(function () {
  "use strict";
  var W = window, D = document;
  var TRIGGER = /(^#|[#&/])panic(&|$)/;
  /* IndexedDB names the app opens, for browsers without indexedDB.databases() (Firefox before 126) */
  var DBS = ["osap-points", "osap-sync", "osap-lock", "osap-team", "osap-move", "webllm/model", "webllm/config", "webllm/wasm"];

  function settle(p, ms) { return Promise.race([Promise.resolve(p).then(null, function () {}), new Promise(function (r) { setTimeout(r, ms); })]); }
  function delDb(n) { return new Promise(function (ok) { try { var r = W.indexedDB.deleteDatabase(n); r.onsuccess = r.onerror = r.onblocked = function () { ok(); }; } catch (e) { ok(); } }); }

  function wipeStores() {
    try { localStorage.clear(); } catch (e) { /* private mode: nothing kept */ }
    try { sessionStorage.clear(); } catch (e) { /* as above */ }
    String(D.cookie || "").split(";").forEach(function (c) {
      var n = c.split("=")[0].trim(); if (!n) return;
      D.cookie = n + "=; max-age=0; path=/"; D.cookie = n + "=; max-age=0; path=/; secure; samesite=lax";
    });
  }
  /* keepCaseKey (sign-out only): the team-case device key survives, see signOut below */
  function wipeDbs(keepCaseKey) {
    if (!W.indexedDB) return Promise.resolve();
    var listed = !!W.indexedDB.databases;
    var list = listed ? W.indexedDB.databases().then(function (a) { return a.map(function (d) { return d.name; }); }, function () { listed = false; return []; }) : Promise.resolve([]);
    return list.then(function (names) {
      var trim = keepCaseKey && listed && names.indexOf("osap-cases") >= 0;
      DBS.forEach(function (n) { if (names.indexOf(n) < 0) names.push(n); });
      return Promise.all(names.filter(function (n) { return n && !(trim && n === "osap-cases"); }).map(delDb).concat(trim ? [trimCases()] : []));
    });
  }
  /* the "osap-cases" database keeps only its "dev" record (this device's key pair; the private key cannot be exported) and
     loses every case copy ("st/<case>"). A key alone opens nothing: the wrapped case keys come from OSAP's server, and only to a
     signed-in member of the case. Without it, a case whose only key holder was this device could never be read again. */
  function trimCases() {
    return new Promise(function (ok) {
      try {
        var r = W.indexedDB.open("osap-cases");
        r.onerror = r.onblocked = function () { ok(); };
        r.onsuccess = function () {
          var d = r.result;
          if (!d.objectStoreNames.contains("kv")) { d.close(); delDb("osap-cases").then(ok); return; }
          var t = d.transaction("kv", "readwrite"), s = t.objectStore("kv"), c = s.openCursor();
          c.onsuccess = function () { var x = c.result; if (!x) return; if (x.key !== "dev") x.delete(); x.continue(); };
          t.oncomplete = t.onerror = t.onabort = function () { d.close(); ok(); };
        };
      } catch (e) { ok(); }
    });
  }
  function wipeCaches() {
    var a = W.caches ? W.caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return W.caches.delete(k); })); }) : null;
    var b = navigator.serviceWorker && navigator.serviceWorker.getRegistrations ? navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); }) : null;
    return Promise.all([a, b].map(function (p) { return settle(p, 4000); }));
  }
  /* the server's Clear-Site-Data answer; the header the function requires cannot be sent by another site's form or link */
  function askServer() {
    if (!/^https:$/.test(location.protocol) || !W.fetch) return Promise.resolve();
    return settle(fetch("/api/osap-wipe", { method: "POST", headers: { "x-osap-wipe": "1" }, cache: "no-store", credentials: "same-origin" }), 2500);
  }

  /* erase everything; opts.stay keeps the page (tests), otherwise it is replaced by a blank one with no way Back into OSAP's view */
  /* the app's own scripts keep writing (what's new, the layout, a page-hide save): from the wipe on, this page writes nothing */
  function freeze() {
    var no = function () {};
    try { W.Storage.prototype.setItem = no; } catch (e) { /* old browser: the second pass below still clears */ }
    try { if (W.CacheStorage) W.CacheStorage.prototype.open = function () { return Promise.reject(new Error("erased")); }; } catch (e) { /* as above */ }
  }
  function run(opts) {
    opts = opts || {};
    freeze(); wipeStores();
    return Promise.all([settle(wipeDbs(), 5000), wipeCaches()]).then(askServer).then(function () {
      /* a service worker still installing when it was unregistered can finish filling its cache: clear again */
      return settle(new Promise(function (r) { setTimeout(r, 300); }).then(wipeCaches), 4500);
    }).then(function () {
      wipeStores(); /* anything written before the freeze took hold */
      if (!opts.stay) location.replace("about:blank");
      return true;
    });
  }

  /* ---------- the confirm screen ---------- */
  var box = null, busy = false;
  var CSS = "#wipedlg{position:fixed;inset:0;z-index:2147483000;background:rgba(10,14,20,.72);display:flex;align-items:center;justify-content:center;padding:16px;font:15px/1.45 'IBM Plex Sans',system-ui,sans-serif}" +
    "#wipedlg[hidden]{display:none}#wipedlg .wp{background:#fff;color:#15202b;max-width:440px;width:100%;border-radius:10px;padding:18px 18px 14px;box-shadow:0 10px 40px rgba(0,0,0,.4)}" +
    "#wipedlg h2{margin:0 0 8px;font-size:18px}#wipedlg p,#wipedlg ul{margin:0 0 10px}#wipedlg ul{padding-left:18px}#wipedlg .wn{color:#5b6673;font-size:13px}" +
    "#wipedlg .wb{display:flex;gap:8px;justify-content:flex-end;margin-top:12px}#wipedlg button{font:inherit;font-weight:600;border-radius:6px;padding:10px 16px;border:1px solid #c3ccd6;background:#f3f5f8;color:#15202b;cursor:pointer}" +
    "#wipedlg button.wgo{background:#c92a2a;border-color:#c92a2a;color:#fff}#wipedlg button:disabled{opacity:.6;cursor:default}" +
    ".tpwipe{color:#c92a2a!important}@media (prefers-color-scheme:dark){.tpwipe{color:#ff8787!important}#wipedlg .wp{background:#1b2027;color:#e6ebf1}#wipedlg .wn{color:#9aa6b3}#wipedlg button{background:#262d36;border-color:#3a4450;color:#e6ebf1}}";
  function build() {
    if (box) return box;
    box = D.createElement("div"); box.id = "wipedlg"; box.hidden = true;
    box.setAttribute("role", "alertdialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-labelledby", "wipe-h");
    box.innerHTML = '<div class="wp"><h2 id="wipe-h">Erase this device</h2>' +
      "<p>Erases everything OSAP keeps in this browser, at once, and cannot be undone:</p>" +
      "<ul><li>saved points, photos, drawn areas, routes, watches and workspaces</li><li>offline maps, saved data and the app's offline copy</li>" +
      "<li>your sign-in, sync code and Face ID unlock</li></ul>" +
      '<p class="wn">Not reachable from here: the browser\'s history, files you downloaded or shared, and your account on OSAP\'s server. ' +
      "Synced copies stay encrypted on the relays and cannot be read without the sync code this erases.</p>" +
      '<p class="wn" id="wipe-msg" role="status"></p>' +
      '<div class="wb"><button type="button" data-wipe="no">Cancel</button><button type="button" class="wgo" data-wipe="go" data-hold data-hold-ask="Erase everything OSAP keeps in this browser now? This cannot be undone.">Hold to erase</button></div></div>';
    D.body.appendChild(box);
    box.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-wipe]"); if (!b || busy) return;
      if (b.getAttribute("data-wipe") === "no") return close();
      busy = true;
      Array.prototype.forEach.call(box.querySelectorAll("button"), function (x) { x.disabled = true; });
      box.querySelector("#wipe-msg").textContent = "Erasing…";
      run();
    });
    box.addEventListener("keydown", function (e) { if (e.key === "Escape" && !busy) close(); });
    return box;
  }
  function open() {
    if (!D.body) { D.addEventListener("DOMContentLoaded", open, { once: true }); return; }
    build().hidden = false;
    box.querySelector('[data-wipe="go"]').focus();
  }
  function close() {
    if (box) box.hidden = true;
    if (TRIGGER.test(location.hash)) try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* keep the address */ }
  }
  var st = D.createElement("style"); st.textContent = CSS; D.head.appendChild(st);
  function fromHash() { if (TRIGGER.test(location.hash)) open(); }
  W.addEventListener("hashchange", fromHash);
  fromHash();

  /* ---------- sign out: save first, then this device is erased (Shane 2026-12-16: "make a user have to click save before they
     sign out and if they dont the data that is unsaved get wiped") ----------
     Signing out (assets/osap-tier.js, Sign out) opens this screen instead of signing out at once. It says what this device holds
     and offers one way to keep it: a backup file locked with a passphrase (assets/osap-move.js, the same file Move to another
     device makes and opens). "Sign out and erase" then signs out and erases this device, whether or not a copy was saved.
     - Erased: every localStorage and sessionStorage key, every IndexedDB database, every cache (map tiles, saved data files,
       offline maps, the app's offline copy), the service worker and the cookies, as Erase this device does.
     - Kept, on purpose: the team-case device key (trimCases above). Team cases themselves are kept on OSAP's server, sealed,
       and open again at the next sign-in. The server's Clear-Site-Data answer is not asked for, because it would take that key.
     - Paired with Sync my devices: this device sends its latest changes first (up to 8 s), so the other devices have them.
     - Not here: a sign-in that runs out or is refused signs out without this screen (nobody pressed Sign out). Saving to the
       account itself is not offered: OSAP keeps no one's own saved work on its server.
     signOut(logout) takes the tier's own sign-out (forget the token, tell Identity), run before the erase. */
  var so = null, soBusy = false, soSaved = "", soMade = null, soLogout = null;
  function soEsc(x) { return String(x == null ? "" : x).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function inventory() {
    var M = W.OSAP_MOVE, keys = {};
    if (!M || !M.names) return { has: false, text: "" };
    M.names().forEach(function (k) { try { keys[k] = localStorage.getItem(k); } catch (e) { /* unreadable: left out */ } });
    var t = M.describe(M.count(keys), 0);
    return { has: t !== "settings only", text: t };
  }
  function syncOn() { try { return !!(W.OSAP_SYNC && W.OSAP_SYNC.status().on); } catch (e) { return false; } }
  function casesHere() { try { var c = JSON.parse(localStorage.getItem("osap-cases") || "null"); return !!(c && c.bind && Object.keys(c.bind).length); } catch (e) { return false; } }
  function vaultLocked() { try { return !!(W.OSAP_VAULT && W.OSAP_VAULT.state() === "locked"); } catch (e) { return false; } }
  function soRender() {
    var inv = inventory(), m = soMade, locked = vaultLocked();
    var save = !inv.has ? "<p>Nothing of yours is saved on this device, only settings and copies of maps and data.</p>"
      : locked ? "<p>Your saved work on this device is locked. To keep a copy, close this, unlock it and sign out again.</p>"
      : "<p>This device has <b>" + soEsc(inv.text) + "</b>.</p>" +
        (soSaved ? '<p class="sook" role="status">Saved: ' + soEsc(soSaved) + ". Open it on any device with Move to another device and your passphrase.</p>"
          : m ? '<div class="sob"><a class="sobtn sopri" data-so="dl" href="' + soEsc(m.url) + '" download="' + soEsc(m.name) + '">Save file</a>' +
              (m.share ? '<button type="button" data-so="share">Share or AirDrop</button>' : "") + "</div>"
          : '<p class="wn">Save a copy to keep it: a file locked with a passphrase you choose. OSAP never sees the passphrase and cannot open the file for you.</p>' +
            '<label class="sof">Passphrase<input type="password" data-so-p1 autocomplete="new-password" placeholder="at least 8 characters"></label>' +
            '<label class="sof">Type it again<input type="password" data-so-p2 autocomplete="new-password"></label>' +
            '<div class="sob"><button type="button" class="sopri" data-so="make">Save a copy</button></div>');
    so.querySelector(".wp").innerHTML = '<h2 id="so-h">Sign out</h2>' + save +
      "<p>Signing out erases everything OSAP keeps on this device: " + (inv.has && !soSaved && !locked ? "<b>anything you have not saved is gone</b>, and so are " : "") +
      "map tiles, offline maps and copies of data files.</p>" +
      (syncOn() ? '<p class="wn">Sync my devices is on: this device sends its latest changes to your other devices first. You need your sync code to pair this device again.</p>' : "") +
      (casesHere() ? '<p class="wn">Team cases stay on your account and open again when you sign in.</p>' : "") +
      '<p class="wn" id="so-msg" role="status"></p>' +
      '<div class="wb"><button type="button" data-so="no">Cancel</button><button type="button" class="wgo" data-so="go" data-hold data-hold-ask="Sign out and erase this device? Anything you have not saved is gone.">Hold to sign out and erase</button></div>';
  }
  function soSay(t) { var e = so && so.querySelector("#so-msg"); if (e) e.textContent = t; }
  function soMark() { soSaved = soMade ? soMade.name : "backup file"; setTimeout(soRender, 50); }
  function soBuild() {
    if (so) return so;
    so = D.createElement("div"); so.id = "sodlg"; so.hidden = true;
    so.setAttribute("role", "dialog"); so.setAttribute("aria-modal", "true"); so.setAttribute("aria-labelledby", "so-h");
    so.innerHTML = '<div class="wp"></div>';
    D.body.appendChild(so);
    so.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-so]"); if (!b || soBusy) return;
      var k = b.getAttribute("data-so");
      if (k === "no") return soClose();
      if (k === "dl") return soMark(); /* the link itself downloads the file */
      if (k === "share" && soMade) { navigator.share({ files: [soMade.file], title: soMade.name }).then(soMark, function () {}); return; }
      if (k === "make") {
        var p1 = so.querySelector("[data-so-p1]").value, p2 = so.querySelector("[data-so-p2]").value;
        if (p1.length < 8) return soSay("Use at least 8 characters.");
        if (p1 !== p2) return soSay("The two passphrases are not the same.");
        soBusy = true; b.disabled = true; soSay("Making the file…");
        W.OSAP_MOVE.make(p1, function (t) { soSay(t); }).then(function (r) {
          var f = null; try { f = new File([r.blob], r.name, { type: "application/octet-stream" }); } catch (e2) { /* old browser: download only */ }
          soMade = { name: r.name, url: URL.createObjectURL(r.blob), file: f, share: !!(f && navigator.canShare && navigator.canShare({ files: [f] })) };
          soBusy = false; soRender(); soSay("Ready. Press Save file to keep it.");
        }, function (er) { soBusy = false; b.disabled = false; soSay("The file could not be made: " + String(er && er.message || er).slice(0, 160)); });
        return;
      }
      if (k === "go") {
        soBusy = true;
        Array.prototype.forEach.call(so.querySelectorAll("button,input"), function (x) { x.disabled = true; });
        soSay(syncOn() ? "Sending your latest changes to your other devices…" : "Signing out and erasing…");
        var first = syncOn() ? settle(W.OSAP_SYNC.now(), 8000) : Promise.resolve();
        first.then(function () { soSay("Signing out and erasing…"); return settle(soLogout ? soLogout() : null, 2500); })
          .then(function () { freeze(); wipeStores(); return Promise.all([settle(wipeDbs(true), 5000), wipeCaches()]); })
          .then(function () { return settle(new Promise(function (r) { setTimeout(r, 300); }).then(wipeCaches), 4500); })
          .then(function () { wipeStores(); if (!soOpts.stay) location.replace(location.pathname); });
      }
    });
    so.addEventListener("keydown", function (e) { if (e.key === "Escape" && !soBusy) soClose(); });
    return so;
  }
  var soOpts = {};
  function signOut(logout, opts) {
    soLogout = logout || null; soOpts = opts || {}; soSaved = ""; soBusy = false;
    if (soMade && soMade.url) URL.revokeObjectURL(soMade.url); soMade = null;
    soBuild(); soRender(); so.hidden = false;
    var f = so.querySelector("[data-so-p1]") || so.querySelector('[data-so="go"]'); if (f) f.focus();
  }
  function soClose() { if (so) so.hidden = true; if (soMade && soMade.url) URL.revokeObjectURL(soMade.url); soMade = null; }
  var st3 = D.createElement("style");
  st3.textContent = "#sodlg{position:fixed;inset:0;z-index:2147482000;background:rgba(10,14,20,.72);display:flex;align-items:center;justify-content:center;padding:16px;font:15px/1.45 'IBM Plex Sans',system-ui,sans-serif;overflow:auto}" +
    "#sodlg[hidden]{display:none}#sodlg .wp{background:#fff;color:#15202b;max-width:460px;width:100%;border-radius:10px;padding:18px 18px 14px;box-shadow:0 10px 40px rgba(0,0,0,.4)}" +
    "#sodlg h2{margin:0 0 8px;font-size:18px}#sodlg p{margin:0 0 10px}#sodlg .wn{color:#5b6673;font-size:13px}#sodlg .sook{background:#ebfbee;border-left:3px solid #2f9e44;padding:6px 10px}" +
    "#sodlg .sof{display:block;margin:0 0 8px;font-size:13px;font-weight:600}#sodlg .sof input{display:block;width:100%;box-sizing:border-box;margin-top:3px;font:inherit;font-weight:400;padding:9px 10px;border:1px solid #c3ccd6;border-radius:6px;background:#fff;color:#15202b}" +
    "#sodlg .sob,#sodlg .wb{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin:4px 0 10px}#sodlg .wb{margin:12px 0 0}" +
    "#sodlg button,#sodlg .sobtn{font:inherit;font-weight:600;border-radius:6px;padding:10px 16px;border:1px solid #c3ccd6;background:#f3f5f8;color:#15202b;cursor:pointer;min-height:44px;box-sizing:border-box;text-decoration:none;display:inline-flex;align-items:center}" +
    "#sodlg .sopri{background:#1f6feb;border-color:#1f6feb;color:#fff}#sodlg button.wgo{background:#c92a2a;border-color:#c92a2a;color:#fff}#sodlg button:disabled{opacity:.6;cursor:default}" +
    "@media (prefers-color-scheme:dark){#sodlg .wp{background:#1b2027;color:#e6ebf1}#sodlg .wn{color:#9aa6b3}#sodlg button,#sodlg .sobtn{background:#262d36;border-color:#3a4450;color:#e6ebf1}" +
    "#sodlg .sof input{background:#11161c;border-color:#3a4450;color:#e6ebf1}#sodlg .sook{background:#16301e}#sodlg .sopri{background:#1f6feb;border-color:#1f6feb;color:#fff}#sodlg button.wgo{background:#c92a2a;border-color:#c92a2a;color:#fff}}";
  D.head.appendChild(st3);

  W.OSAP_WIPE = { open: open, close: close, run: run, signOut: signOut };
})();
