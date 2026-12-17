/* AXIOM OSAP · Exercise warnings as cues (Map overlays > MASINT > "Exercise warnings as cues"). Rules "exercue-v1" in
   tools/exercues_lib.mjs (Shane 16 Dec 2026, idea 6 of 7).
   - Data: exercues.json on the live-exercues branch (tools/refresh_exercues.mjs, hourly), sealed for the owner and read through
     /locked/live-exercues/exercues.json. Its inputs: OSAP's public warnings file (NAVAREA / HYDROPAC / HYDROLANT through NGA and
     the other coordinators, FAA TFRs) and the aircraft and ships flagged as gone quiet.
   - Watch cues: military warnings (exercise, firing, missile, military operations) active now or in the next 48 h, each with
     the watched areas it touches or "not watched", its own text, and Show to move the map to it.
   - Event cues: flagged aircraft and ships whose last position was in or within 20 nm of a military warning active then, each
     with the Dark fleet button (assets/osap-darkfleet.js popButton). Context, not an explanation and not a finding.
   - Pop-ups: OSAP_EXERCUES.lineFor(kind, ev) gives one line for a gone-quiet pop-up that has an event cue, or "".
   - An analyst can do the same by hand: switch on Airspace and sea warnings, read the military ones, and check where each
     gone-quiet flag's last position sits against them at its time.
   - The planted case must fire in every job run; when it did not, the event cues are not shown and the row says so.
   - Off until switched on (localStorage "osap-exercues"); nothing is fetched until then, except for a pop-up line.
   - OWNER-ONLY (tools/locked.mjs "exercues", not grantable): this file and its data are sent to the owner only.
   API: window.OSAP_EXERCUES { on(), set(bool), data(), load(), lineFor(kind, ev) } */
(function () {
  "use strict";
  if (/[?&](watchscan|wopen)=/.test(location.search)) return;
  var W = window, D = document;
  var URL_ = W.OSAP_EXERCUES_URL || "locked/live-exercues/exercues.json", LSK = "osap-exercues", EVERY = 20 * 60e3, STALE = 3 * 36e5;
  var st = { on: false }, DATA = null, ERR = "", busy = false, map = null, timer = null;
  try { var v = JSON.parse(localStorage.getItem(LSK) || "null"); if (v) st.on = v.on === true; } catch (e) {}
  function save() { try { localStorage.setItem(LSK, JSON.stringify(st)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { return /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//i.test(String(u || "")) ? String(u) : ""; }
  function zt(m) { return !isFinite(m) ? "" : W.OSAP_TIME && W.OSAP_TIME.dualT ? W.OSAP_TIME.dualT(m, { date: true }) : new Date(m).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function ago(m) { var x = Math.max(0, Math.round((Date.now() - m) / 60e3)); return x < 60 ? x + " min ago" : x < 2880 ? Math.floor(x / 60) + " h ago" : Math.round(x / 1440) + " days ago"; }
  function sec(iso) { var t = Date.parse(iso); return isFinite(t) ? Math.round(t / 1000) : NaN; }
  function proofOk(d) { return !!(d && d.proof && d.proof.ok); }
  var CAVEAT = "A declared military activity near where an aircraft or ship went quiet is context, not an explanation and not a finding. Shapes are read from the warning text and can be wrong.";

  function load(force) {
    if (busy) return; busy = true;
    fetch(URL_, { cache: force ? "no-store" : "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 404 ? "not published yet" : "HTTP " + r.status); return r.json();
    }).then(function (j) {
      if (!j || j.schema !== "osap-exercues/1" || !Array.isArray(j.cues)) throw new Error("unexpected file");
      DATA = j; ERR = "";
    }).catch(function (e) { ERR = String((e && e.message) || e); }).then(function () { busy = false; panel(); });
  }
  function areas(c) {
    var a = (c.watched.air || []).map(function (x) { return x + " (aircraft)"; }).concat((c.watched.sea || []).map(function (x) { return x + " (ships)"; }));
    return a.length ? "touches watched " + a.join(", ") : "<b>not in any watched area</b>";
  }
  function cueRow(c, i) {
    var u = safeUrl(c.link);
    return '<li class="exrow"><b>' + esc(c.id) + "</b> " + esc(c.cat === "air" ? "airspace" : "sea") + " · " + esc(c.where) + "<br>" +
      (c.active_now ? "active now" : "starts " + esc(zt(Date.parse(c.starts)))) + (c.to ? ", until " + esc(zt(Date.parse(c.to))) : "") + " · " + areas(c) +
      ' <button type="button" class="exgo" data-exgo="' + i + '">Show</button>' +
      '<details class="extext"><summary>Warning text</summary><pre>' + esc(c.text) + "</pre>" + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">Source</a>' : "") + "</details></li>";
  }
  function fleetBtn(e) {
    var F = W.OSAP_DARKFLEET; if (!F || !F.popButton) return "";
    var ev = e.kind === "air" ? { hex: e.id, last_t: e.t, cs: e.label, lat: e.la, lon: e.lo } : { mmsi: e.id, last_t: e.t, name: e.label, imo: e.imo, la: e.la, lo: e.lo };
    return F.popButton(ev, e.kind, { src: { file: "live-exercues/exercues.json", rules: DATA.rules, built: DATA.built } });
  }
  function hitText(e) {
    return e.hits.map(function (h) { return (h.inside ? "inside " : h.nm + " nm from ") + esc(h.id) + " (" + esc(h.where) + ")"; }).join("; ");
  }
  function evRow(e) {
    return '<li class="exrow"><b>' + esc(e.label) + "</b> " + esc(e.kind === "air" ? "aircraft" : "ship") + " · quiet from " + esc(zt(e.t * 1000)) + "<br>Last position " + hitText(e) + ", active then." + fleetBtn(e) + "</li>";
  }
  function panel() {
    var box = D.getElementById("ex-st"), lst = D.getElementById("ex-list"); if (!box || !lst) return;
    if (!st.on) { box.textContent = ""; lst.innerHTML = ""; return; }
    if (!DATA) { box.textContent = ERR ? "Could not load (" + ERR + ")." : "Loading…"; lst.innerHTML = ""; return; }
    var b = Date.parse(DATA.built), c = DATA.counts;
    box.textContent = (Date.now() - b > STALE ? "STALE. " : "") + "Updated " + ago(b) + ". " + c.cues + " military warnings active now or in the next " + DATA.ahead_h + " h (" + c.not_watched + " outside the watched areas); " +
      (proofOk(DATA) ? c.events + " gone-quiet flags near one that was active then." : "the planted case did not fire in the last run, so no event cues are shown.") +
      (DATA.inputs && (!DATA.inputs.air.ok || !DATA.inputs.sea.ok) ? " Input missing: " + (!DATA.inputs.air.ok ? "aircraft " : "") + (!DATA.inputs.sea.ok ? "ships" : "") + "." : "");
    var h = "";
    if (proofOk(DATA) && DATA.events.length) h += '<h4 class="exh">Gone quiet near a military warning</h4><ul class="exlist">' + DATA.events.slice(0, 20).map(evRow).join("") + "</ul>";
    h += '<h4 class="exh">Watch cues</h4>' + (DATA.cues.length ? '<ul class="exlist">' + DATA.cues.slice(0, 40).map(cueRow).join("") + "</ul>" : '<p class="mlkey">No military warning active now or in the next ' + esc(DATA.ahead_h) + " h.</p>");
    lst.innerHTML = h + '<p class="mlkey">Rules ' + esc(DATA.rules) + ".</p>";
  }
  function go(i) { var c = DATA && DATA.cues[i]; if (!c || !c.bbox || !map) return; map.fitBounds([[c.bbox[0], c.bbox[1]], [c.bbox[2], c.bbox[3]]], { maxZoom: 9 }); }
  /* one line for a gone-quiet pop-up */
  function lineFor(kind, ev) {
    if (!DATA) { if (!busy) load(false); return ""; }
    if (!proofOk(DATA) || !ev) return "";
    var key = kind === "air" ? "air:" + ev.hex + "@" + ev.last_t : "sea:" + ev.mmsi + "@" + (ev.k === "reappeared" && Array.isArray(ev.from) ? sec(ev.from[2]) : sec(ev.last));
    var e = DATA.events.filter(function (x) { return x.key === key; })[0]; if (!e) return "";
    return '<p class="obs exline" style="margin:4px 0"><b>Military warning</b>: last position ' + hitText(e) + ", active then. Context, not an explanation.</p>";
  }
  function run() {
    if (st.on) { load(false); if (!timer) timer = setInterval(function () { if (!D.hidden) load(false); }, EVERY); }
    else if (timer) { clearInterval(timer); timer = null; }
    panel();
  }
  function setOn(b) { st.on = !!b; save(); var c = D.querySelector("#ml-exercues [data-exon]"); if (c) c.checked = st.on; run(); }
  function mount() {
    var home = D.getElementById("ml-infra") || D.getElementById("ml-extra");
    if (!home) return false;
    if (D.getElementById("ml-exercues")) return true;
    var d = D.createElement("div"); d.id = "ml-exercues";
    d.innerHTML = '<label class="mlrow"><input type="checkbox" data-exon="1"' + (st.on ? " checked" : "") + '><span><b>Exercise warnings as cues</b><i>Military exercise, firing and missile warnings active now or soon, which watched areas they touch, and gone-quiet aircraft and ships near one. Hourly</i></span></label>' +
      '<p class="mlkey" id="ex-st"></p><div id="ex-list"></div><p class="mlkey">' + esc(CAVEAT) + "</p>";
    home.hidden = false; home.appendChild(d);
    d.addEventListener("change", function (e) { var t = e.target; if (t.dataset && t.dataset.exon) setOn(t.checked); });
    d.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-exgo]"); if (b) go(+b.getAttribute("data-exgo")); });
    panel();
    return true;
  }
  function start(n) {
    map = W.__asapMap;
    if (!map || !mount()) { if (n < 160) setTimeout(function () { start(n + 1); }, 250); return; }
    var css = D.createElement("style");
    css.textContent = "#ex-list{margin:2px 0 4px 22px;font-size:12px}#ex-list .exh{margin:8px 0 2px;font-size:12px}#ex-list .exlist{margin:2px 0;padding-left:16px}#ex-list .exrow{margin:4px 0;overflow-wrap:anywhere}" +
      "#ex-list .exgo{font:inherit;font-size:12px;min-height:32px;padding:2px 8px;cursor:pointer;margin-left:4px}#ex-list .extext summary{cursor:pointer;min-height:28px}#ex-list pre{white-space:pre-wrap;font-size:11px;max-height:200px;overflow:auto;margin:2px 0}" +
      "@media (pointer:coarse){#ex-list .exgo,#ex-list .extext summary{min-height:44px}}";
    D.head.appendChild(css);
    D.addEventListener("visibilitychange", function () { if (!D.hidden && st.on) load(false); });
    run();
  }
  W.OSAP_EXERCUES = { on: function () { return st.on; }, set: setOn, data: function () { return DATA; }, load: function () { load(true); }, lineFor: lineFor };
  start(0);
})();
