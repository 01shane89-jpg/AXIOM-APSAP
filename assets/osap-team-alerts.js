/* AXIOM OSAP · Team alert areas (owner 2026-12-06, "Add your recommended ration": team-only value for the Team plan).
   Fills the "Team alert areas" block of the team screen (assets/osap-tier.js leaves an empty div.tmalerts there):
   - every member sees the team's watch areas (country, area, categories, words), who added each, and whether alerts are going
     out (only while the team's seats are open);
   - "Alert me" sends that area's new matching reports to this device: OSAP's own notifications and/or the ntfy channel, the same
     channel Push to phone uses (assets/osap-push.js OSAP_PUSH.channel). A team area does not use the personal push limit;
   - "Add to my Watch" puts a copy in this device's Watch list (named "Team: ..."), so its matches show on the map and in Watch
     like any other watch; the team's copy on the server stays the one the team's alerts follow;
   - an admin shares one of their own saved watches with the team, or removes a team area.
   - Team claim watch (2026-12-07): claims pinned from a claim ledger ("Follow this claim with my team", assets/osap-ledger.js
     calls pin()). Every member sees them; "Alert me" tells this device when the record around the claim changes (new official
     line, dispute, changed figure, quiet spell; tools/claim_watch_lib.mjs). The member who pinned one, or an admin, unpins it.
   Who may do what is decided by OSAP's server for every request (netlify/functions/osap-team-watches.mjs, tools/team_watches.mjs);
   these buttons only send the analyst's request. Nothing here is logged. */
(function () {
  "use strict";
  var W = window, D = document, API = "api/osap-team-watches", MINE = "asap-watches";
  var S = { team: null, data: null, busy: false, msg: "", err: "", about: "", at: 0 };
  /* each area or claim is its own row; its buttons are full touch size (44 px) and the whole-team Remove / Unpin sits apart, on the
     right in a warning color, so it is not the button next to "Add to my Watch" (UI review 8 Dec 2026). A message about one row
     (alerts on, added to Watch) shows in that row, where the tap was. */
  function css() {
    if (D.getElementById("tmacss")) return;
    var st = D.createElement("style"); st.id = "tmacss";
    st.textContent = "#tierdlg .tmalist{list-style:none;margin:6px 0 8px;padding:0}#tierdlg .tmalist>li{border:1px solid var(--line,#c5ced8);border-radius:6px;padding:8px 12px;margin:0 0 8px;overflow-wrap:anywhere}" +
      "#tierdlg .tmarow{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:6px}#tierdlg .tmarow .refresh{min-height:44px;font-size:14px;padding:8px 14px;border-radius:6px}" +
      "#tierdlg .tmarow label.trcheck{min-height:44px;align-items:center;margin:0}#tierdlg .tmarow label.trcheck input{margin-top:0}#tierdlg .tmarow .tmadel{margin-left:auto;color:#b42318}" +
      "#tierdlg .tmalist .tmamsg{margin:6px 0 0}#tierdlg .tmaproof:empty{display:none}#tierdlg .tmabad{color:#b42318}:root[data-theme=dark] #tierdlg .tmabad{color:#fda29b}@media (prefers-color-scheme:dark){:root:not([data-theme=light]) #tierdlg .tmabad{color:#fda29b}}:root[data-theme=dark] #tierdlg .tmarow .tmadel{color:#fda29b}@media (prefers-color-scheme:dark){:root:not([data-theme=light]) #tierdlg .tmarow .tmadel{color:#fda29b}}";
    D.head.appendChild(st);
  }
  /* the status line: in the row it is about when that row is on screen, else under the block's heading */
  function rowMsg(id) { return S.about && S.about === id ? (S.msg ? '<p class="obs tmamsg" role="status">' + esc(S.msg) + "</p>" : "") + (S.err ? '<p class="obs tmamsg" role="alert">' + esc(S.err) + "</p>" : "") : ""; }
  function onScreen(d) { return !!S.about && !!d && ((d.watches || []).some(function (x) { return x.id === S.about; }) || (d.claims || []).some(function (x) { return x.id === S.about; })); }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  /* an empty list says it has looked at nothing, in the wording every screen uses (assets/osap-empty.js) */
  function why(t) { return W.OSAP_EMPTY ? W.OSAP_EMPTY.why({ cant: t }) : '<p class="obs">' + esc(t) + "</p>"; }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function opId() { var b = new Uint8Array(12); W.crypto.getRandomValues(b); return "tw-" + Array.prototype.map.call(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }
  function cName(cc) { return W.OSAP_WATCH && W.OSAP_WATCH.countryName ? W.OSAP_WATCH.countryName(cc) : String(cc || "").toUpperCase(); }
  function token() { return W.OSAP_TIER && W.OSAP_TIER.token ? W.OSAP_TIER.token() : Promise.resolve(null); }
  function api(body, qs) {
    return token().then(function (t) {
      if (!t) throw new Error("Sign in again to see the team's alert areas.");
      return fetch(API + (qs || ""), body ? { method: "POST", headers: { authorization: "Bearer " + t, "content-type": "application/json" }, body: JSON.stringify(body) } : { headers: { authorization: "Bearer " + t }, cache: "no-store" });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || "The team's alert areas did not load (" + r.status + ")."); return j; }); });
  }
  function myWatches() { var l = W.OSAP_WATCH && W.OSAP_WATCH.list ? W.OSAP_WATCH.list() : lsGet(MINE, []); return (l || []).filter(function (w) { return w && w.cc && !w.teamArea && !(w.also && w.also.length); /* a team area covers one country */ }); }
  function localId(x) { return "wt" + String(x.id).slice(2); }
  function hasLocal(x) { return (lsGet(MINE, []) || []).some(function (w) { return w && w.id === localId(x); }); }
  function what(x) {
    var a = x.area ? "a drawn area" : "the whole country", c = x.layers && x.layers.length ? x.layers.length + " categor" + (x.layers.length === 1 ? "y" : "ies") : "any category";
    var k = (x.kw || []).length ? "words: " + x.kw.join(", ") : x.q ? "Boolean words" : "";
    return cName(x.cc) + ", " + a + ", " + c + (k ? ", " + k : "") + (x.minSev > 1 ? ", serious reports only" : "") + (x.flash ? ", flash alerts only" : "");
  }

  function html() {
    var d = S.data, dis = S.busy ? " disabled" : "";
    var h = "<h3>Team alert areas</h3><p>Watch areas the whole team shares. Each person picks which ones alert their own phone; a team area does not use anyone's personal push limit, and anyone removed from the team stops getting its alerts at once.</p>";
    if (!onScreen(d)) {
      if (S.msg) h += '<p class="obs" role="status">' + esc(S.msg) + "</p>";
      if (S.err) h += '<p class="obs" role="alert">' + esc(S.err) + "</p>";
    }
    if (!d) return h + (S.err ? "" : '<p class="obs">Loading the team\'s alert areas…</p>');
    if (!d.open) h += '<p class="obs">Alerts go out while the team\'s seats are paid. The areas are kept until then.</p>';
    var mine = d.mine || [];
    if (!d.watches.length) h += why("No team alert area is set up yet, so nothing is being looked for." + (d.role === "admin" ? " Share one of your saved watches below." : " An admin can add them."));
    else h += "<ul class=\"tmalist\">" + d.watches.map(function (x) {
      var on = mine.indexOf(x.id) >= 0;
      return "<li><b>" + esc(x.name) + "</b> <span class=\"obs\">" + esc(what(x)) + (x.by ? ". Added by " + esc(x.by) : "") + (d.role === "admin" && x.on != null ? ". Alerts on for " + x.on + (x.on === 1 ? " person" : " people") : "") + ".</span>" +
        '<div class="tmarow"><label class="trcheck"><input type="checkbox" data-ta="alert" data-id="' + esc(x.id) + '"' + (on ? " checked" : "") + dis + "> Alert me</label>" +
        '<button type="button" class="refresh" data-ta="local" data-id="' + esc(x.id) + '"' + dis + ">" + (hasLocal(x) ? "Update in my Watch" : "Add to my Watch") + "</button>" +
        (d.role === "admin" ? '<button type="button" class="refresh tmadel" data-ta="remove" data-id="' + esc(x.id) + '"' + dis + ' title="Removes it for the whole team">Remove for the team</button>' : "") + "</div>" + rowMsg(x.id) + "</li>";
    }).join("") + "</ul>";
    if (d.role === "admin") {
      /* a watch already shared (same name and country) is not offered again */
      var own = myWatches().filter(function (w) { return !d.watches.some(function (x) { return x.cc === w.cc && x.name === String(w.name || w.cc.toUpperCase()).trim().slice(0, 60); }); });
      h += own.length && d.watches.length < d.max
        ? '<div class="tmashare"><label>Share one of my watches<select data-ta="pick">' + own.map(function (w) { return '<option value="' + esc(w.id) + '">' + esc(w.name || cName(w.cc)) + " (" + esc(cName(w.cc)) + ")</option>"; }).join("") + "</select></label>" +
          '<div class="trbtns"><button type="button" class="refresh" data-ta="share"' + dis + ">Share with the team</button></div></div>"
        : '<p class="obs">' + (d.watches.length >= d.max ? "The team has " + d.max + " areas, the most it keeps." : myWatches().length ? "All your saved watches are shared. Make another in Watch on the map to share it." : "Make a watch first (Watch on the map), then share it here.") + "</p>";
    }
    return h + claimsHtml(d, mine, dis);
  }
  /* when the claim watch last proved it can still fire (tools/claim_proof.mjs, run daily by .github/workflows/proof-claim.yml):
     a made-up story is replayed through the real ledger builder and push job. A failed self-test is said in red, because then a
     quiet claim proves nothing. undefined = not asked yet, null = none. */
  var PROOF;
  function day(iso) { var d = new Date(iso); return isNaN(d) ? "" : d.getUTCDate() + " " + "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[d.getUTCMonth()] + " " + d.getUTCFullYear(); }
  function proofLine() {
    var p = PROOF;
    if (!p || p.schema !== "osap-claim-proof/1" || !day(p.at)) return "";
    if (p.ok) return "Claim alerts last proved on " + esc(day(p.at)) + ": a test story's new official line, dispute, changed figure and quiet spell each raise one alert, and an unrelated report raises none.";
    return '<b class="tmabad">Claim alert self-test failed on ' + esc(day(p.at)) + ":</b> changes around a test story no longer raise the right alerts, so a quiet claim proves nothing." +
      (p.last_ok && day(p.last_ok) ? " Last proved on " + esc(day(p.last_ok)) + "." : "");
  }
  function loadProof() {
    PROOF = null;
    fetch("data/live/claim-proof.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (o) {
      PROOF = o && typeof o === "object" ? o : null;
      Array.prototype.forEach.call(D.querySelectorAll("#tierdlg .tmaproof"), function (el) { el.innerHTML = proofLine(); });
    }).catch(function () {});
  }
  /* pinned claims: sources' claims the team follows, never findings */
  function claimsHtml(d, mine, dis) {
    var cl = d.claims || [];
    var h = "<h3>Team claim watch</h3><p>Claims your team follows from a claim ledger. Switch on alerts to hear when a new official line, a dispute, a changed figure or a quiet spell shows up. Every alert is the sources' claims, never a verdict.</p>";
    h += '<p class="obs tmaproof" role="status">' + proofLine() + "</p>";
    if (!cl.length) return h + why('No claim is followed yet, so nothing is being looked for. Open a claim ledger (Follow the trail > Claim ledger, or Today > Story coverage > Claim ledgers) and press "Follow this claim with my team".');
    return h + '<ul class="tmalist">' + cl.map(function (x) {
      var on = mine.indexOf(x.id) >= 0;
      return "<li><b>" + esc(x.title) + "</b> <span class=\"obs\">" + esc(cName(x.cc)) + (x.by ? ". Pinned by " + esc(x.by) : "") + (d.role === "admin" && x.on != null ? ". Alerts on for " + x.on + (x.on === 1 ? " person" : " people") : "") + ".</span>" +
        '<div class="tmarow"><label class="trcheck"><input type="checkbox" data-ta="alert" data-id="' + esc(x.id) + '"' + (on ? " checked" : "") + dis + "> Alert me</label>" +
        '<button type="button" class="refresh" data-ta="ldopen" data-id="' + esc(x.id) + '"' + dis + ">Open ledger</button>" +
        (d.role === "admin" || x.mine ? '<button type="button" class="refresh tmadel" data-ta="unpin" data-id="' + esc(x.id) + '"' + dis + ' title="Stops following it for the whole team">Unpin for the team</button>' : "") + "</div>" + rowMsg(x.id) + "</li>";
    }).join("") + "</ul>" + (cl.length >= (d.maxClaims || 25) ? '<p class="obs">The team follows ' + cl.length + " claims, the most it keeps.</p>" : "");
  }
  /* the claim ledger's button: which team is this account on (OSAP's server says), then pin there */
  function teamNow() {
    return token().then(function (t) {
      if (!t) throw new Error("Sign in to follow a claim with your team.");
      return fetch("api/osap-teams", { headers: { authorization: "Bearer " + t }, cache: "no-store" });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || "The team service did not answer (" + r.status + ")."); return j.team && j.team.id; }); });
  }
  function pin(cc, ledger, title) {
    return teamNow().then(function (team) {
      if (!team) throw new Error("Following a claim with your team comes with a Team seat (Settings > Plan and sign-in > Team plans).");
      return api({ cmd: "pin", op: opId(), team: team, claim: { cc: cc, ledger: ledger, title: String(title || "").slice(0, 160) } }).then(function (j) {
        if (S.team === team && j.view) { S.data = j.view; S.at = Date.now(); paint(); }
        return "Your team now follows this claim. Switch on its alerts in Settings > Plan and sign-in > Team and organization, under Team claim watch.";
      });
    });
  }
  function paint() { css(); Array.prototype.forEach.call(D.querySelectorAll("#tierdlg .tmalerts"), function (el) { el.setAttribute("data-filled", "1"); el.innerHTML = html(); }); }
  function load(team) {
    S.team = team; S.err = "";
    if (PROOF === undefined) loadProof();
    return api(null, "?team=" + encodeURIComponent(team)).then(function (j) { S.data = j; S.at = Date.now(); }, function (e) { S.err = e.message; }).then(paint);
  }
  function cmd(body, busy, done, about) {
    body.op = opId(); body.team = S.team; S.busy = true; S.msg = busy; S.err = ""; S.about = about || ""; paint();
    return api(body).then(function (j) { S.data = j.view || S.data; S.msg = done; }, function (e) { S.msg = ""; S.err = e.message; })
      .then(function () { S.busy = false; paint(); });
  }
  function channel() {
    if (W.OSAP_PUSH && W.OSAP_PUSH.channel) return W.OSAP_PUSH.channel();
    return Promise.reject(new Error("Alerts need the Push to phone part of OSAP, which did not load. Reload and try again."));
  }
  function toLocal(x) {
    var list = lsGet(MINE, []) || [], id = localId(x), i = -1;
    list.forEach(function (w, j) { if (w && w.id === id) i = j; });
    var w = { id: id, name: ("Team: " + x.name).slice(0, 60), cc: x.cc, area: x.area || null, layers: (x.layers || []).slice(), kw: (x.kw || []).slice(), q: x.q || undefined,
      minSev: x.minSev || 1, conf: x.conf || undefined, on: true, created: Date.now(), teamArea: x.id };
    if (i >= 0) { var o = list[i]; w.base = o.base; w.baseN = o.baseN; w.checked = o.checked; w.created = o.created || w.created; list[i] = w; } else list.push(w);
    return lsSet(MINE, list);
  }

  D.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".tmalerts [data-ta]");
    if (!b || S.busy || !S.data || b.tagName === "INPUT" || b.tagName === "SELECT") return;
    var k = b.getAttribute("data-ta"), id = b.getAttribute("data-id"), x = (S.data.watches || []).filter(function (y) { return y.id === id; })[0];
    var c = (S.data.claims || []).filter(function (y) { return y.id === id; })[0];
    if (k === "ldopen" && c && W.OSAP_LEDGERQ) {
      /* the plan dialog closes first (its own close button), so the ledger is not opened underneath it */
      var x0 = D.querySelector("#tierdlg .x"); if (x0) x0.click();
      W.OSAP_LEDGERQ.open(c.cc, c.ledger); return;
    }
    if (k === "unpin" && c) { if (!W.confirm("Stop following \"" + c.title + "\" for the whole team? Everyone's alerts for it stop.")) return; cmd({ cmd: "unpin", id: id }, "Unpinning…", "The team no longer follows that claim.", id); return; }
    if (k === "local" && x) { S.err = ""; S.about = id; S.msg = toLocal(x) ? "In your Watch on this device as \"Team: " + x.name + "\"." : "This device's storage is full; the watch was not added."; paint(); return; }
    if (k === "remove" && x) { if (!W.confirm("Remove \"" + x.name + "\" for the whole team? Everyone's alerts for it stop.")) return; cmd({ cmd: "remove", id: id }, "Removing…", "Removed for the whole team.", id); return; }
    if (k === "share") {
      var sel = D.querySelector('.tmalerts [data-ta="pick"]'), w = sel ? myWatches().filter(function (y) { return y.id === sel.value; })[0] : null;
      if (!w) return;
      cmd({ cmd: "add", watch: { name: w.name, cc: w.cc, area: w.area || null, layers: w.layers || [], kw: w.kw || [], q: w.q || undefined, minSev: w.minSev || 1, conf: w.conf || undefined } },
        "Sharing with the team…", "Shared. Each person can now switch on its alerts.", "");
    }
  });
  D.addEventListener("change", function (e) {
    var c = e.target;
    if (!c || !c.matches || !c.matches('.tmalerts input[data-ta="alert"]') || S.busy || !S.data) return;
    var id = c.getAttribute("data-id"), on = (S.data.mine || []).filter(function (x) { return x !== id; });
    if (c.checked) on.push(id);
    S.err = "";
    if (!on.length) { cmd({ cmd: "alerts", on: [] }, "Switching off…", "Team alerts are off for you.", id); return; }
    S.busy = true; S.about = id; S.msg = "Setting up alerts on this device…"; paint();
    channel().then(function (ch) {
      S.busy = false;
      var claim = /^tc/.test(id);
      return cmd({ cmd: "alerts", on: on, channel: ch }, "Saving…", c.checked ? (claim ? "Changes around this claim will alert this device" : "This area's new reports will alert this device") + (ch.wp ? "." : " through ntfy (channel " + ch.topic + ").") : claim ? "Alerts off for that claim." : "Alerts off for that area.", id);
    }, function (er) { S.busy = false; S.msg = ""; S.err = er.message; paint(); });
  });
  /* the team screen is redrawn often: fill each new empty block from what is already loaded, and load again when it is old.
     Only the plan dialog (#tierdlg, assets/osap-tier.js) is watched, never the whole page, so the map and drives pay nothing. */
  function fill() {
    var el = D.querySelector("#tierdlg .tmalerts:not([data-filled])");
    if (!el) return;
    var team = el.getAttribute("data-team");
    if (team !== S.team) { S.data = null; S.msg = ""; }
    paint();
    if (team !== S.team || Date.now() - S.at > 60000) load(team);
  }
  var dlgSeen = null;
  function watchDlg() {
    var d = D.getElementById("tierdlg");
    if (!d || d === dlgSeen) return;
    dlgSeen = d;
    new MutationObserver(fill).observe(d, { childList: true, subtree: true });
    fill();
  }
  function startWatch() { watchDlg(); if (!dlgSeen) new MutationObserver(function (m, o) { watchDlg(); if (dlgSeen) o.disconnect(); }).observe(D.body, { childList: true }); }
  if (D.body) startWatch(); else D.addEventListener("DOMContentLoaded", startWatch);
  W.OSAP_TEAM_ALERTS = { reload: function () { if (S.team) load(S.team); }, pin: pin, _s: S };
})();
