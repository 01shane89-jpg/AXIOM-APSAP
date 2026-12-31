/* AXIOM OSAP: anonymous feature use counts (owner 2026-12-08: which features people actually use). Rules: tools/usage.mjs.
   Counts in memory how often a toolbar tool, a Plans / View / Area item or a data set is opened or used, and now and then sends
   the totals { c: { "tool.route": [opens, uses], ... } } to OSAP's server (netlify/functions/osap-usage.mjs). Signed in only,
   Netlify site only. Nothing is stored on the device, no id of any kind is sent, and no third-party analytics is used: the
   server keeps only the plan the account is on, and adds batches into daily totals by plan.
   Locked features are never named here; the server folds anything that names one into one "locked tools" bucket.
   Other modules can count a use with window.OSAP_USE("use.ask").
   Stories opened, trails opened and presses on locked data sets (owner 2026-12-29) are three plain totals, "use.story",
   "use.trail" and "use.lockset": which story, trail or data set it was never enters the count. */
(function () {
  "use strict";
  var W = window, D = document, API = "api/osap-usage", EVERY = 120e3, MAX = 60;
  if (!/^https?:$/.test(location.protocol) || /\.github\.io$/.test(location.hostname)) { W.OSAP_USE = function () {}; return; }
  var pend = {}, n = 0, timer = 0, off = false;
  function add(key, use) {
    if (off || typeof key !== "string" || !/^[a-z]+\.[a-z0-9][a-z0-9_-]{0,31}$/.test(key)) return;
    if (!pend[key]) { if (n >= MAX) return; pend[key] = [0, 0]; n++; }
    pend[key][use ? 1 : 0]++;
    if (!timer) timer = setTimeout(flush, EVERY);
  }
  function flush(leaving) {
    clearTimeout(timer); timer = 0;
    if (!n) return;
    var body = JSON.stringify({ c: pend }); pend = {}; n = 0;
    var t = W.OSAP_TIER, tok = t && t.token ? t.token() : null;
    Promise.resolve(tok).then(function (a) {
      if (!a || (t.owner && t.owner())) return; /* signed out, or the owner (never counted): nothing is sent */
      return fetch(API, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + a }, body: body, keepalive: !!leaving, cache: "no-store", credentials: "omit" })
        .then(function (r) { if (r.status === 404 || r.status === 405) off = true; }); /* no endpoint here: stop counting */
    }).catch(function () { /* a lost batch is only a few counts */ });
  }
  /* going from one view of a trail to another (Go deeper, Claim ledger, Follow the trail, the map player) is the same trail.
     Read on the window, so it is known before any module's own click handler opens the next view */
  var inTrail = false;
  W.addEventListener("click", function (e) { inTrail = !!(e.target && e.target.closest && e.target.closest("#thv,#ldv,#flwv,#trm")); }, true);
  W.OSAP_USE = function (key) { if (key === "use.trail" && inTrail) return; add(key, true); };
  /* toolbar tools, and the items of the drop-downs they open (assets/osap-atak.js): capture, so the drop-down still knows what it is for */
  D.addEventListener("click", function (e) {
    var el = e.target && e.target.closest ? e.target : null; if (!el) return;
    /* a Top story that opens at its outlet; one with a report of its own counts when the report opens (index.html) */
    if (el.closest("a.tdsth")) { add("use.story", true); return; }
    var b = el.closest("#atk-tools [data-atk]");
    if (b) { var k = b.getAttribute("data-atk"); if (k && k !== "fold") add("tool." + k, false); return; }
    var p = el.closest("#atk-pop [data-pk]"), pop = D.getElementById("atk-pop");
    if (p && pop) {
      var f = pop._for, pk = String(p.getAttribute("data-pk") || "");
      if (f === "basemap") { if (pk.charAt(0) !== "_") add("use.basemap", true); }
      else if (f === "plans" || f === "view" || f === "area") add(f + "." + pk, true);
    }
  }, true);
  /* a data set shown on the map (the data-view on the page root); the one the page opens with is not counted */
  var view = D.documentElement.getAttribute("data-view"), started = false;
  setTimeout(function () { started = true; view = D.documentElement.getAttribute("data-view"); }, 4000);
  new MutationObserver(function () {
    var v = D.documentElement.getAttribute("data-view");
    if (v && v !== view) { view = v; if (started) add("set." + String(v).toLowerCase(), false); }
  }).observe(D.documentElement, { attributes: true, attributeFilter: ["data-view"] });
  D.addEventListener("visibilitychange", function () { if (D.visibilityState === "hidden") flush(true); });
  W.addEventListener("pagehide", function () { flush(true); });
})();
