/* Countries that belong together in one alert (owner 2026-12-28: "divide the globe up into reporting regions or an automatic rule
   that has already incorporated an analysis of what that countries region should be"). The list itself, with a reason and a source
   for every tie, is data/basemap/regions.js (made from tools/regions.txt); this file only reads it. Loaded when it is needed.
   OSAP_REGIONS.of(cc) -> { region, members, ties: [{ cc, kind, why, url }], borders, bordersOn, checked }
   A tie says news there can affect security here. It takes no side on who owns what. */
(function (root) {
  "use strict";
  var KIND = { war: "Fighting or armed groups", dispute: "Disputed claims", treaty: "Allies, rivals and influence", sea: "Shared sea routes" }, ORDER = ["war", "dispute", "treaty", "sea"];
  /* the most countries one alert covers, its own included: each one is a page the check has to open */
  var MAX = 20;
  function list(s) { return s ? s.split(" ") : []; }
  function of(cc, L) {
    L = L || root.OSAP_REGION_LIST;
    if (!L) return null;
    var region = "", members = [], got = {}, ties = [];
    Object.keys(L.regions).forEach(function (r) { if (L.regions[r].indexOf(cc) >= 0) { region = r; members = L.regions[r].filter(function (x) { return x !== cc; }); } });
    L.ties.slice().sort(function (a, b) { return ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]); }).forEach(function (t) {
      if (list(t[1]).indexOf(cc) < 0) return;
      list(t[2]).forEach(function (x) { if (x !== cc && !got[x]) { got[x] = 1; ties.push({ cc: x, kind: t[0], why: t[3], url: t[4] }); } });
    });
    var near = list(L.borders[cc]).filter(function (x) { return !got[x]; });
    /* a country with few stated ties takes its land neighbors too; one with several only offers them (China has 14) */
    return { region: region, members: members, ties: ties, borders: near, bordersOn: ties.length < 3, checked: L.checked };
  }
  var wait = null;
  function script(src) { return new Promise(function (ok, no) { var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = no; document.body.appendChild(s); }); }
  function ready() {
    if (root.OSAP_REGION_LIST) return Promise.resolve();
    return wait || (wait = script("data/basemap/regions.js").catch(function (e) { wait = null; throw e; }));
  }
  var api = { of: of, ready: ready, KIND: KIND, MAX: MAX };
  if (typeof module === "object" && module.exports) module.exports = api; else root.OSAP_REGIONS = api;
})(typeof window === "object" ? window : globalThis);
