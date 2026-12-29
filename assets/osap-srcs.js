/* Count of sources, or the list of outlets (owner 29 Dec 2026; docs/SOURCE_COUNT_CHECK.md).
   Every night a check asks whether reports OSAP counts as one event really are about one event. While it finds too many that are not,
   the site answers "outlets" and every screen names the outlets where it gave a count of them. window.OSAP_SRCS is the one switch:
     list()                    true while the outlets are named and no count is given
     names(outlets, more)      "Reuters, BBC and Punch", or the first six "and others"; more: the list handed over is not all of them
     say(outlets, text, more)  text (the count) as usual, or the names while the switch is on. Plain text: the caller escapes it
     nums(html)                html as usual, or nothing while the switch is on, for a split that is only counts
   The last answer is kept on the device, so a page that cannot reach the site shows what it last knew. "osap-srcs" fires on a change. */
(function () {
  "use strict";
  var W = window, KEY = "osap-srcs", URL_ = "/api/osap-source-count", MAX = 6, show = "count";
  try { if (localStorage.getItem(KEY) === "outlets") show = "outlets"; } catch (e) {}
  function plain(n) { return String(n == null ? "" : n).replace(/\s*\(via [^)]*\)\s*$/i, "").replace(/\s+on MSN$/i, "").trim(); }
  function names(a, more) {
    var seen = {}, out = [];
    (a || []).forEach(function (x) { var n = plain(x), k = n.toLowerCase(); if (n && !seen[k]) { seen[k] = 1; out.push(n); } });
    if (!out.length) return "several outlets";
    if (out.length > MAX || more) return out.slice(0, MAX).join(", ") + " and others";
    return out.length === 1 ? out[0] : out.slice(0, -1).join(", ") + " and " + out[out.length - 1];
  }
  function list() { return show === "outlets"; }
  function set(v) {
    if ((v !== "count" && v !== "outlets") || v === show) return;
    show = v; try { localStorage.setItem(KEY, v); } catch (e) {}
    try { W.dispatchEvent(new Event("osap-srcs")); } catch (e) {}
  }
  W.OSAP_SRCS = { list: list, names: names, say: function (a, text, more) { return list() ? names(a, more) : text; }, nums: function (h) { return list() ? "" : h; }, set: set };
  /* only the site itself answers this; a copy of the page elsewhere keeps the count */
  if (/(^|\.)axiom-intelligence-systems\.com$|\.netlify\.app$/.test(location.hostname) && W.fetch)
    W.fetch(URL_).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (j) set(j.show); }).catch(function () {});
})();
