/* AXIOM OSAP · Team activity log (Shane 2026-12-06, Team plan). Fills the "Team activity" block of an admin's team screen
   (assets/osap-tier.js leaves an empty div.tmactivity there): one history of what was decided in the team, its alert areas
   and the cases it links, newest first, with who did it (call sign), in which role, why, and the record's versions, and a CSV
   download for a spreadsheet or an audit. Read only. Loaded when the admin asks for it, not with every redraw.
   OSAP's server decides who may read it (netlify/functions/osap-team-activity.mjs, tools/team_activity.mjs): admins only. */
(function () {
  "use strict";
  var W = window, D = document, API = "api/osap-team-activity", SHOW = 25;
  var S = { team: null, data: null, busy: false, err: "", all: false };
  var SRC = { team: "Team", alerts: "Alert areas", "case": "Case" };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function token() { return W.OSAP_TIER && W.OSAP_TIER.token ? W.OSAP_TIER.token() : Promise.resolve(null); }
  function get(csv) {
    return token().then(function (t) {
      if (!t) throw new Error("Sign in again to see the team's activity.");
      return fetch(API + "?team=" + encodeURIComponent(S.team) + (csv ? "&csv=1" : ""), { headers: { authorization: "Bearer " + t }, cache: "no-store" });
    }).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { throw new Error(j.error || "The team's activity did not load (" + r.status + ")."); });
      return csv ? r.blob() : r.json();
    });
  }
  function when(iso) { var ms = Date.parse(iso || ""); return !isFinite(ms) ? "" : W.OSAP_TIME && W.OSAP_TIME.dualT ? W.OSAP_TIME.dualT(ms, { date: true }) : new Date(ms).toISOString().slice(0, 16).replace("T", " ") + "Z"; }

  function html() {
    var dis = S.busy ? " disabled" : "";
    var h = "<h3>Team activity</h3><p>Every decision in the team, its alert areas and its linked cases: who, in which role, why, and when. Only admins see it.</p>";
    if (S.err) h += '<p class="obs" role="alert">' + esc(S.err) + "</p>";
    if (!S.data) return h + '<div class="trbtns"><button type="button" class="refresh" data-tact="load"' + dis + ">" + (S.busy ? "Loading…" : "Show team activity") + "</button></div>";
    var L = S.data.lines || [], show = S.all ? L : L.slice(0, SHOW);
    /* one line each, so a phone reads it without scrolling sideways: when, where, then "Lead (admin) added the alert area Base perimeter. Why: ..." */
    h += L.length ? '<ul class="tmalist tmact">' + show.map(function (l) {
      var tgt = l.target && l.target.label ? " " + l.target.label : "";
      return '<li><span class="obs">' + esc(when(l.at)) + " · " + esc(l.source === "alerts" ? l.where : (SRC[l.source] || l.source) + ": " + l.where) + "</span><br><b>" + esc(l.who) + "</b>" + (l.role ? " (" + esc(l.role) + ")" : "") + " " +
        esc((l.said || l.action) + tgt) + "." + (l.reason ? " <i>Why:</i> " + esc(l.reason) : "") + "</li>";
    }).join("") + "</ul>" : '<p class="obs">Nothing recorded yet.</p>';
    if (S.data.unreadable) h += '<p class="obs">' + S.data.unreadable + " linked case" + (S.data.unreadable === 1 ? " is" : "s are") + " left out because you are no longer in " + (S.data.unreadable === 1 ? "it" : "them") + ".</p>";
    h += '<div class="trbtns">' + (L.length > SHOW ? '<button type="button" class="refresh" data-tact="all"' + dis + ">" + (S.all ? "Show fewer" : "Show all " + L.length) + "</button>" : "") +
      (L.length ? '<button type="button" class="refresh" data-tact="csv"' + dis + ">Download CSV</button>" : "") + '<button type="button" class="refresh" data-tact="load"' + dis + ">Refresh</button></div>";
    return h;
  }
  function paint() { Array.prototype.forEach.call(D.querySelectorAll("#tierdlg .tmactivity"), function (el) { el.setAttribute("data-filled", "1"); el.innerHTML = html(); }); }
  function load() {
    S.busy = true; S.err = ""; paint();
    get(false).then(function (j) { S.data = j; }, function (e) { S.err = e.message; }).then(function () { S.busy = false; paint(); });
  }
  function csv() {
    S.busy = true; S.err = ""; paint();
    get(true).then(function (b) {
      var a = D.createElement("a"), u = URL.createObjectURL(b);
      a.href = u; a.download = "team-activity-" + new Date().toISOString().slice(0, 10) + ".csv"; D.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 10000);
    }, function (e) { S.err = e.message; }).then(function () { S.busy = false; paint(); });
  }
  D.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("#tierdlg .tmactivity [data-tact]");
    if (!b || S.busy) return;
    var k = b.getAttribute("data-tact");
    if (k === "load") load(); else if (k === "csv") csv(); else if (k === "all") { S.all = !S.all; paint(); }
  });
  /* only the plan dialog is watched (as assets/osap-team-alerts.js), so the rest of the app pays nothing */
  function fill() {
    var el = D.querySelector("#tierdlg .tmactivity:not([data-filled])");
    if (!el) return;
    var team = el.getAttribute("data-team");
    if (team !== S.team) { S.team = team; S.data = null; S.err = ""; S.all = false; }
    paint();
  }
  var seen = null;
  function watchDlg() { var d = D.getElementById("tierdlg"); if (!d || d === seen) return; seen = d; new MutationObserver(fill).observe(d, { childList: true, subtree: true }); fill(); }
  function start() { watchDlg(); if (!seen) new MutationObserver(function (m, o) { watchDlg(); if (seen) o.disconnect(); }).observe(D.body, { childList: true }); }
  if (D.body) start(); else D.addEventListener("DOMContentLoaded", start);
  W.OSAP_TEAM_ACTIVITY = { _s: S };
})();
