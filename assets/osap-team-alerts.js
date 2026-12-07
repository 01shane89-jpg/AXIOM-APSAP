/* AXIOM OSAP · Team alert areas (Shane 2026-12-06, "Add your recommended ration": team-only value for the Team plan).
   Fills the "Team alert areas" block of the team screen (assets/osap-tier.js leaves an empty div.tmalerts there):
   - every member sees the team's watch areas (country, area, categories, words), who added each, and whether alerts are going
     out (only while the team's seats are open);
   - "Alert me" sends that area's new matching reports to this device: OSAP's own notifications and/or the ntfy channel, the same
     channel Push to phone uses (assets/osap-push.js OSAP_PUSH.channel). A team area does not use the personal push limit;
   - "Add to my Watch" puts a copy in this device's Watch list (named "Team: ..."), so its matches show on the map and in Watch
     like any other watch; the team's copy on the server stays the one the team's alerts follow;
   - an admin shares one of their own saved watches with the team, or removes a team area.
   Who may do what is decided by OSAP's server for every request (netlify/functions/osap-team-watches.mjs, tools/team_watches.mjs);
   these buttons only send the analyst's request. Nothing here is logged. */
(function () {
  "use strict";
  var W = window, D = document, API = "api/osap-team-watches", MINE = "asap-watches";
  var S = { team: null, data: null, busy: false, msg: "", err: "", at: 0 };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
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
  function myWatches() { var l = W.OSAP_WATCH && W.OSAP_WATCH.list ? W.OSAP_WATCH.list() : lsGet(MINE, []); return (l || []).filter(function (w) { return w && w.cc && !w.teamArea; }); }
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
    if (S.msg) h += '<p class="obs" role="status">' + esc(S.msg) + "</p>";
    if (S.err) h += '<p class="obs" role="alert">' + esc(S.err) + "</p>";
    if (!d) return h + (S.err ? "" : '<p class="obs">Loading the team\'s alert areas…</p>');
    if (!d.open) h += '<p class="obs">Alerts go out while the team\'s seats are paid. The areas are kept until then.</p>';
    var mine = d.mine || [];
    if (!d.watches.length) h += '<p class="obs">No team alert areas yet.' + (d.role === "admin" ? " Share one of your saved watches below." : " An admin can add them.") + "</p>";
    else h += "<ul class=\"tmalist\">" + d.watches.map(function (x) {
      var on = mine.indexOf(x.id) >= 0;
      return "<li><b>" + esc(x.name) + "</b> <span class=\"obs\">" + esc(what(x)) + (x.by ? ". Added by " + esc(x.by) : "") + (d.role === "admin" && x.on != null ? ". Alerts on for " + x.on + (x.on === 1 ? " person" : " people") : "") + ".</span><br>" +
        '<label class="trcheck"><input type="checkbox" data-ta="alert" data-id="' + esc(x.id) + '"' + (on ? " checked" : "") + dis + "> Alert me</label> " +
        '<button type="button" class="refresh" data-ta="local" data-id="' + esc(x.id) + '"' + dis + ">" + (hasLocal(x) ? "Update in my Watch" : "Add to my Watch") + "</button>" +
        (d.role === "admin" ? ' <button type="button" class="refresh" data-ta="remove" data-id="' + esc(x.id) + '"' + dis + ">Remove</button>" : "") + "</li>";
    }).join("") + "</ul>";
    if (d.role === "admin") {
      /* a watch already shared (same name and country) is not offered again */
      var own = myWatches().filter(function (w) { return !d.watches.some(function (x) { return x.cc === w.cc && x.name === String(w.name || w.cc.toUpperCase()).trim().slice(0, 60); }); });
      h += own.length && d.watches.length < d.max
        ? '<div class="tmashare"><label>Share one of my watches<select data-ta="pick">' + own.map(function (w) { return '<option value="' + esc(w.id) + '">' + esc(w.name || cName(w.cc)) + " (" + esc(cName(w.cc)) + ")</option>"; }).join("") + "</select></label>" +
          '<div class="trbtns"><button type="button" class="refresh" data-ta="share"' + dis + ">Share with the team</button></div></div>"
        : '<p class="obs">' + (d.watches.length >= d.max ? "The team has " + d.max + " areas, the most it keeps." : myWatches().length ? "All your saved watches are shared. Make another in Watch on the map to share it." : "Make a watch first (Watch on the map), then share it here.") + "</p>";
    }
    return h;
  }
  function paint() { Array.prototype.forEach.call(D.querySelectorAll("#tierdlg .tmalerts"), function (el) { el.setAttribute("data-filled", "1"); el.innerHTML = html(); }); }
  function load(team) {
    S.team = team; S.err = "";
    return api(null, "?team=" + encodeURIComponent(team)).then(function (j) { S.data = j; S.at = Date.now(); }, function (e) { S.err = e.message; }).then(paint);
  }
  function cmd(body, busy, done) {
    body.op = opId(); body.team = S.team; S.busy = true; S.msg = busy; paint();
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
    if (k === "local" && x) { S.err = ""; S.msg = toLocal(x) ? "In your Watch on this device as \"Team: " + x.name + "\"." : "This device's storage is full; the watch was not added."; paint(); return; }
    if (k === "remove" && x) { if (!W.confirm("Remove \"" + x.name + "\" for the whole team? Everyone's alerts for it stop.")) return; cmd({ cmd: "remove", id: id }, "Removing…", "Removed for the whole team."); return; }
    if (k === "share") {
      var sel = D.querySelector('.tmalerts [data-ta="pick"]'), w = sel ? myWatches().filter(function (y) { return y.id === sel.value; })[0] : null;
      if (!w) return;
      cmd({ cmd: "add", watch: { name: w.name, cc: w.cc, area: w.area || null, layers: w.layers || [], kw: w.kw || [], q: w.q || undefined, minSev: w.minSev || 1, conf: w.conf || undefined } },
        "Sharing with the team…", "Shared. Each person can now switch on its alerts.");
    }
  });
  D.addEventListener("change", function (e) {
    var c = e.target;
    if (!c || !c.matches || !c.matches('.tmalerts input[data-ta="alert"]') || S.busy || !S.data) return;
    var id = c.getAttribute("data-id"), on = (S.data.mine || []).filter(function (x) { return x !== id; });
    if (c.checked) on.push(id);
    S.err = "";
    if (!on.length) { cmd({ cmd: "alerts", on: [] }, "Switching off…", "Team alerts are off for you."); return; }
    S.busy = true; S.msg = "Setting up alerts on this device…"; paint();
    channel().then(function (ch) {
      S.busy = false;
      return cmd({ cmd: "alerts", on: on, channel: ch }, "Saving…", c.checked ? "This area's new reports will alert this device" + (ch.wp ? "." : " through ntfy (channel " + ch.topic + ").") : "Alerts off for that area.");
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
  W.OSAP_TEAM_ALERTS = { reload: function () { if (S.team) load(S.team); }, _s: S };
})();
