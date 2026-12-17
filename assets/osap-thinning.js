/* AXIOM OSAP · Traffic thinning: watched areas where far fewer aircraft or ships are heard than usual for this hour (Map overlays >
   MASINT > "Traffic thinning"). Rules "thinning-v1" in tools/thinning_lib.mjs (Shane 16 Dec 2026, idea 5 of 7).
   - Data: thinning.json on the live-air branch (tools/refresh_air.mjs, the gone-quiet hot spots) and on the live-ais branch
     (tools/refresh_darkships.mjs, the chokepoints), both sealed for the owner and read through /locked/live-air/thinning.json
     and /locked/live-ais/thinning.json.
   - Each area: aircraft or ships heard this hour against the usual for this hour (same hour of the week once 3 weeks exist, else
     the same hour of the day over the last 14 days), and its state: usual, thinning, network dip (every area fell together, so a
     receiver network dropped, not this area), learning, too little traffic to judge, or not looked at this sweep.
   - Thinning is a POINTER: each spell lists the possible reasons, not ranked. "Show" moves the map to the area.
   - Pop-ups: OSAP_THINNING.lineFor(kind, boxId) gives one line for a gone-quiet pop-up when its area is thinning or was in the
     last 24 h, or "".
   - An analyst can do the same by hand: count the aircraft or ships in the area on the map now and at the same hour on earlier
     days (the history slider), with the same sources on.
   - The planted case (stand-in areas) must fire in every job run; when it did not, the spells are not shown and the row says so.
   - Off until switched on (localStorage "osap-thinning"); nothing is fetched until then, except for a pop-up line.
   - OWNER-ONLY (tools/locked.mjs "thinning", not grantable): this file and its data are sent to the owner only.
   API: window.OSAP_THINNING { on(), set(bool), data(), load(), lineFor(kind, id) } */
(function () {
  "use strict";
  if (/[?&](watchscan|wopen)=/.test(location.search)) return;
  var W = window, D = document;
  var URLS = W.OSAP_THINNING_URLS || { air: "locked/live-air/thinning.json", sea: "locked/live-ais/thinning.json" }, LSK = "osap-thinning", EVERY = 10 * 60e3, STALE = 3 * 36e5;
  var st = { on: false }, DATA = { air: null, sea: null }, ERR = { air: "", sea: "" }, busy = 0, map = null, timer = null;
  try { var v = JSON.parse(localStorage.getItem(LSK) || "null"); if (v) st.on = v.on === true; } catch (e) {}
  function save() { try { localStorage.setItem(LSK, JSON.stringify(st)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function zt(s) { var m = s * 1000; return !isFinite(m) ? "" : W.OSAP_TIME && W.OSAP_TIME.dualT ? W.OSAP_TIME.dualT(m, { date: true }) : new Date(m).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function ago(m) { var x = Math.max(0, Math.round((Date.now() - m) / 60e3)); return x < 60 ? x + " min ago" : x < 2880 ? Math.floor(x / 60) + " h ago" : Math.round(x / 1440) + " days ago"; }
  var STATE = { usual: "usual", thinning: "THINNING", network_dip: "network dip (every area fell)", learning: "learning", too_little_traffic: "too little traffic to judge",
    settling: "settling (first sweeps of the hour)", not_looked: "not looked at this sweep", no_network_check: "no other area to compare" };
  var CAVEAT = "Counts of what broadcasts and what OSAP's sources hear, not of all traffic. Thinning is a pointer to look, not a finding.";
  function proofOk(d) { return !!(d && d.proof && d.proof.ok); }
  function load(force) {
    if (busy) return;
    ["air", "sea"].forEach(function (k) {
      busy++;
      fetch(URLS[k], { cache: force ? "no-store" : "no-cache" }).then(function (r) {
        if (!r.ok) throw new Error(r.status === 404 ? "not published yet" : "HTTP " + r.status); return r.json();
      }).then(function (j) {
        if (!j || j.schema !== "osap-thinning/1" || !Array.isArray(j.areas)) throw new Error("unexpected file");
        DATA[k] = j; ERR[k] = "";
      }).catch(function (e) { ERR[k] = String((e && e.message) || e); }).then(function () { busy--; if (!busy) panel(); });
    });
  }
  function spells() {
    var out = [];
    ["air", "sea"].forEach(function (k) { var d = DATA[k]; if (d && proofOk(d)) (d.events || []).forEach(function (e) { out.push(e); }); });
    return out.sort(function (a, b) { return (a.end ? 1 : 0) - (b.end ? 1 : 0) || b.t - a.t; });
  }
  function areaRow(r, i) {
    var cls = r.state === "thinning" ? ' style="color:#b91c1c;font-weight:600"' : "";
    return "<tr><th scope=\"row\">" + esc(r.name) + " <i>" + esc(r.kind === "air" ? "aircraft" : "ships") + "</i></th><td>" + (r.hour_mean == null ? "–" : esc(r.hour_mean)) + "</td><td>" + (r.usual == null ? "–" : esc(r.usual)) +
      "</td><td" + cls + ">" + esc(STATE[r.state] || r.state) + "</td><td>" + (r.bbox ? '<button type="button" class="thgo" data-thgo="' + esc(r.kind + ":" + i) + '">Show</button>' : "") + "</td></tr>";
  }
  function panel() {
    var box = D.getElementById("th-st"), lst = D.getElementById("th-list"); if (!box || !lst) return;
    if (!st.on) { box.textContent = ""; lst.innerHTML = ""; return; }
    var h = [], any = false;
    ["air", "sea"].forEach(function (k) {
      var d = DATA[k], nm = k === "air" ? "Aircraft" : "Ships";
      if (!d) { h.push(nm + ": " + (ERR[k] ? "could not load (" + ERR[k] + ")" : "loading…")); return; }
      any = true; var b = Date.parse(d.built);
      h.push(nm + ": " + (Date.now() - b > STALE ? "STALE, " : "") + "updated " + ago(b) + ", " + d.counts.looked + " of " + d.counts.areas + " areas looked, " + d.counts.thinning + " thinning, " + d.counts.learning + " learning" +
        (proofOk(d) ? "" : "; the planted case did not fire in the last run, so no spells are shown"));
    });
    box.textContent = h.join(". ") + ".";
    if (!any) { lst.innerHTML = ""; return; }
    var sp = spells(), html = "";
    html += sp.length ? '<ul class="thsp">' + sp.slice(0, 20).map(function (e) {
      return "<li><b>" + esc(e.name) + "</b> (" + esc(e.kind === "air" ? "aircraft" : "ships") + "): " + (e.end ? "thinned from " + esc(zt(e.t)) + " to " + esc(zt(e.end)) : "thinning since " + esc(zt(e.t))) +
        ", down to " + esc(e.low) + " heard against a usual " + esc(e.usual) + " (" + esc(Math.round(e.ratio * 100)) + "%), other areas at " + esc(Math.round((e.net || 0) * 100)) + "% of their usual. Basis: " + esc(e.basis) + "</li>";
    }).join("") + "</ul>" : '<p class="mlkey">No area thinning in the last 7 days.</p>';
    ["air", "sea"].forEach(function (k) {
      var d = DATA[k]; if (!d) return;
      html += '<table class="thtab"><caption>' + (k === "air" ? "Aircraft, gone-quiet hot spots" : "Ships, chokepoints") + '</caption><thead><tr><th scope="col">Area</th><th scope="col">This hour</th><th scope="col">Usual</th><th scope="col">State</th><th scope="col"><span class="sr">Map</span></th></tr></thead><tbody>' +
        d.areas.map(areaRow).join("") + "</tbody></table>";
    });
    var reasons = (DATA.air || DATA.sea || {}).reasons || [];
    html += '<p class="mlkey">Possible reasons for thinning, not ranked: ' + esc(reasons.join("; ")) + ". Rules " + esc((DATA.air || DATA.sea).rules) + ".</p>";
    lst.innerHTML = html;
  }
  function go(key) {
    var p = String(key).split(":"), d = DATA[p[0]], r = d && d.areas[+p[1]]; if (!r || !r.bbox || !map) return;
    map.fitBounds([[r.bbox[0], r.bbox[1]], [r.bbox[2], r.bbox[3]]]);
  }
  /* one line for a gone-quiet pop-up: its area is thinning, or was in the last 24 h */
  function lineFor(kind, id) {
    var d = DATA[kind]; if (!d && !busy) { load(false); return ""; }
    if (!d || !proofOk(d)) return "";
    var now = Date.now() / 1000, e = (d.events || []).filter(function (x) { return x.id === id && (!x.end || now - x.end < 86400); })[0];
    if (!e) return "";
    return '<p class="obs thline" style="margin:4px 0"><b>Traffic in this area</b> ' + (e.end ? "thinned from " + esc(zt(e.t)) + " to " + esc(zt(e.end)) : "has been thinning since " + esc(zt(e.t))) +
      " (" + esc(Math.round(e.ratio * 100)) + "% of usual; other areas normal). A pointer, not a finding.</p>";
  }
  function run() {
    if (st.on) { load(false); if (!timer) timer = setInterval(function () { if (!D.hidden) load(false); }, EVERY); }
    else if (timer) { clearInterval(timer); timer = null; }
    panel();
  }
  function setOn(b) { st.on = !!b; save(); var c = D.querySelector("#ml-thinning [data-thon]"); if (c) c.checked = st.on; run(); }
  function mount() {
    var home = D.getElementById("ml-infra") || D.getElementById("ml-extra");
    if (!home) return false;
    if (D.getElementById("ml-thinning")) return true;
    var d = D.createElement("div"); d.id = "ml-thinning";
    d.innerHTML = '<label class="mlrow"><input type="checkbox" data-thon="1"' + (st.on ? " checked" : "") + '><span><b>Traffic thinning</b><i>Watched areas where far fewer aircraft or ships are heard than usual for this hour, while the other areas stay normal. Every sweep</i></span></label>' +
      '<p class="mlkey" id="th-st"></p><div id="th-list"></div><p class="mlkey">' + esc(CAVEAT) + "</p>";
    home.hidden = false; home.appendChild(d);
    d.addEventListener("change", function (e) { var t = e.target; if (t.dataset && t.dataset.thon) setOn(t.checked); });
    d.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-thgo]"); if (b) go(b.getAttribute("data-thgo")); });
    panel();
    return true;
  }
  function start(n) {
    map = W.__asapMap;
    if (!map || !mount()) { if (n < 160) setTimeout(function () { start(n + 1); }, 250); return; }
    var css = D.createElement("style");
    css.textContent = "#th-list{margin:2px 0 4px 22px;font-size:12px}#th-list .thsp{margin:2px 0;padding-left:16px}#th-list .thsp li{margin:3px 0;overflow-wrap:anywhere}" +
      "#th-list .thtab{border-collapse:collapse;width:100%;margin:6px 0 2px}#th-list .thtab caption{text-align:left;font-weight:600;padding:2px 0}" +
      "#th-list .thtab th,#th-list .thtab td{border-bottom:1px solid var(--line,#ddd);padding:3px 4px;text-align:right;vertical-align:top}#th-list .thtab th[scope=row],#th-list .thtab thead th:first-child{text-align:left;font-weight:400}" +
      "#th-list .thtab th i{display:block;font-style:normal;font-size:11px;color:var(--muted,#56626f)}#th-list .thgo{font:inherit;font-size:12px;min-height:32px;padding:2px 8px;cursor:pointer}" +
      "#th-list .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}@media (pointer:coarse){#th-list .thgo{min-height:44px}}";
    D.head.appendChild(css);
    D.addEventListener("visibilitychange", function () { if (!D.hidden && st.on) load(false); });
    run();
  }
  W.OSAP_THINNING = { on: function () { return st.on; }, set: setOn, data: function () { return DATA; }, load: function () { load(true); }, lineFor: lineFor };
  start(0);
})();
