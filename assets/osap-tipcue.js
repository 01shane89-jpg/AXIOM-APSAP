/* AXIOM OSAP · Tip and cue in the owner's gone-quiet pop-ups (rules "tipcue-v1" in assets/osap-tipcue-lib.js, owner 16 Dec 2026).
   LOCKED (tools/locked.mjs "tipcue"): owner only, not grantable; this file and the lib are 404 for everyone else.
   - Where: a "Satellite passes while dark" section in the pop-up of an aircraft gone quiet (assets/osap-airdark.js), of a ship
     gone quiet or back after a gap (assets/osap-darkships.js), and under each event of a Dark fleet entry (assets/osap-darkfleet.js).
   - What it shows: the hourly job's result for that flag (locked/live-tipcue/tipcue.json, tools/refresh_tipcue.mjs), when it has
     one: the passes that saw the likely area while it was dark (share of the area seen, cloud, usable or not), the newest clear
     pass before it, and while it is still dark the next expected passes. "Check now" runs the same rules here, in this browser,
     against the same public catalogs (only the area's box and the dates are sent), so the analyst can repeat the check by hand.
   - Each pass opens in Satellite before/after at the area's middle on that day, where Planes in the air, Check this pass and the
     radar section are. Nothing here looks at a picture: a usable pass is a picture to look at, not a finding.
   - The job's planted case (a made-up aircraft and ship dark while real passes went over) must fire every run; when it did not,
     the job's result is not shown and the section says so ("Check now" still works).
   API: window.OSAP_TIPCUE { html(ev, kind), fromSnapshot(kind, id, snap), load(force), _t } */
(function () {
  "use strict";
  var W = window, D = document, URL_ = W.OSAP_TIPCUE_URL || "locked/live-tipcue/tipcue.json", EVERY = 10 * 6e4;
  var ST = { data: null, at: 0, busy: false, evs: {}, live: {} };
  function lib() { return W.OSAP_TIPCUE_LIB; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function zt(ms) { var T = W.OSAP_TIME; return T && T.dualT ? T.dualT(ms, { date: true }) : new Date(ms).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function inH(ms, now) { var h = (ms - now) / 36e5; return h < 1 ? "within the hour" : h < 36 ? "in " + Math.round(h) + " h" : "in " + Math.round(h / 24) + " days"; }
  function pct(x) { return Math.round(x * 100) + "%"; }

  function load(force) {
    if (!force && (ST.busy || Date.now() - ST.at < EVERY)) return;
    ST.busy = true;
    fetch(URL_, { cache: force ? "no-store" : "no-cache", credentials: "same-origin" }).then(function (r) { return r.ok ? r.json() : null; }, function () { return null; })
      .then(function (j) { ST.busy = false; ST.at = Date.now(); if (j && j.schema === "osap-tipcue/1") ST.data = j; refresh(); });
  }
  function jobCue(key) {
    var d = ST.data; if (!d || !d.proof || !d.proof.ok) return null;
    for (var i = 0; i < (d.cues || []).length; i++) if (d.cues[i].key === key) return d.cues[i];
    return null;
  }
  /* a Dark fleet event snapshot (tools/darkfleet.mjs snapshot) -> an event the rules read */
  function fromSnapshot(kind, id, s) {
    if (!s) return null;
    if (kind === "air") return { k: "quiet", hex: id, cs: s.cs, lat: s.lat, lon: s.lon, gs: s.gs, last_t: s.last_t, back: s.back || null, assess: s.proposed && s.proposed.area ? { area: s.proposed.area } : null };
    return s.back ? { k: "reappeared", mmsi: id, name: s.name, sog: s.gs, from: [s.lat, s.lon, new Date(s.last_t * 1000).toISOString()], to: [s.back.lat, s.back.lon, new Date(s.back.t * 1000).toISOString()] }
      : { mmsi: id, name: s.name, la: s.lat, lo: s.lon, sog: s.gs, last: new Date(s.last_t * 1000).toISOString() };
  }

  /* ---------- drawing ---------- */
  var CSS = ".tcx summary{cursor:pointer;font-size:12.5px;font-weight:600}.tcx .tcl{list-style:none;margin:2px 0 6px;padding:0}.tcx .tcl li{padding:4px 0;border-top:1px solid var(--line-soft,var(--line,#ccd));font-size:12px;line-height:1.45}" +
    ".tcx .tcm{color:var(--muted,#56626f);font-size:11.5px;margin:3px 0}.tcx .tco{font-weight:700;color:#15803d}.tcx .tcn{font-weight:700;color:#a16207}" +
    ".tcx button{font:inherit;font-size:12px;font-weight:600;min-height:32px;padding:2px 9px;margin:3px 4px 3px 0;border:1px solid var(--accent,#1D5A86);border-radius:6px;background:var(--surface,#fff);color:var(--ink,#111);cursor:pointer}" +
    "@media (pointer:coarse){.tcx button{min-height:44px}}" +
    ":root[data-theme=dark] .tcx .tco{color:#86efac}:root[data-theme=dark] .tcx .tcn{color:#fcd34d}" +
    "@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .tcx .tco{color:#86efac}:root:not([data-theme=light]) .tcx .tcn{color:#fcd34d}}";
  function css() { if (D.getElementById("tc-css")) return; var s = D.createElement("style"); s.id = "tc-css"; s.textContent = CSS; D.head.appendChild(s); }
  var STATE = { usable: "A usable pass saw the area while it was dark", seen_not_usable: "Passes saw the area while it was dark, none usable (too little of the area, or cloud)",
    none_yet: "No pass listed over the area while it was dark yet (Sentinel lists a pass 2 to 4 hours after it, Landsat up to 2 days)", none: "No pass saw the area while it was dark",
    unread: "The catalogs could not be read" };
  function draw(c, how) {
    var L = lib(), now = Date.now(), h = [];
    h.push('<p class="tcm">' + esc(how) + "</p>");
    h.push('<p style="margin:3px 0;font-size:12.5px"><b>' + esc(STATE[c.state] || c.state) + "</b>. Dark from " + esc(zt(c.t0)) + (c.t1 ? " to " + esc(zt(c.t1)) : ", still dark") +
      "; area: " + esc(c.area) + " (" + esc(c.n_pts) + " points).</p>");
    if (c.during.length) h.push('<ul class="tcl">' + c.during.map(function (p) {
      return "<li><b>" + esc(p.sat) + "</b>" + (p.track ? " " + esc(p.track) : "") + " · " + esc(zt(p.t)) + "<br>Saw " + esc(pct(p.cover)) + " of the area" +
        (p.src === "s1" ? ", radar (cloud does not matter)" : p.cloud == null ? ", cloud not known" : ", scene cloud " + esc(p.cloud) + "%") +
        " · " + (p.usable ? '<span class="tco">usable</span>' : '<span class="tcn">not usable</span>') + (p.carried ? ' <span class="tcm">(from an earlier check)</span>' : "") +
        '<br><button type="button" data-tcopen="' + esc(c.centre[0] + "," + c.centre[1] + "," + p.t) + '">Open in Satellite before/after</button></li>';
    }).join("") + "</ul>");
    if (c.before) h.push('<p class="tcm">Before it went dark: ' + esc(c.before.sat) + " " + esc(zt(c.before.t)) + (c.before.cloud != null ? ", cloud " + esc(c.before.cloud) + "%" : ", radar") +
      ' <button type="button" data-tcopen="' + esc(c.centre[0] + "," + c.centre[1] + "," + c.before.t) + '">Open</button></p>');
    if (c.open) h.push(c.next.length ? '<p style="margin:3px 0;font-size:12.5px"><b>Next expected over the area while dark</b></p><ul class="tcl">' + c.next.slice(0, 6).map(function (p) {
      return "<li>" + esc(zt(p.t)) + " · " + esc(inH(p.t, now)) + "<br>" + esc(p.sat) + (p.track ? " " + esc(p.track) : "") + (p.src === "s1" ? " (radar)" : " (picture)") +
        ' <span class="tcm">seen ' + esc(p.seen) + (p.seen === 1 ? " time" : " times") + " on this " + esc(p.cycle_d) + "-day track</span></li>";
    }).join("") + "</ul>" : '<p class="tcm">No pass expected over the area in the next ' + esc(L ? L.AHEAD_H : 96) + " hours from the tracks listed there.</p>");
    var miss = Object.keys(c.ok || {}).filter(function (k) { return c.ok[k] === false; }).map(function (k) { return L ? L.NAME[k] : k; });
    h.push('<p class="tcm">Usable = saw ' + esc(L ? pct(L.USE_COVER) : "20%") + " or more of the area and, for a picture, " + esc(L ? L.CLOUD_OK : 40) + "% scene cloud or less (the provider's figure for the whole tile). " +
      "A pass is a picture to look at, not a finding: it does not say what it shows or which " + (c.kind === "air" ? "aircraft" : "ship") + " is in it. " +
      (c.kind === "air" ? "Radar (Sentinel-1) is not offered for aircraft. " : "") + "Expected passes come from each satellite's repeat track; the operators' plans decide. " +
      (miss.length ? "Not read just now: " + esc(miss.join(", ")) + ". " : "") + "Sources: Element 84 Earth Search, Microsoft Planetary Computer" + (c.kind === "sea" ? ", Alaska Satellite Facility" : "") +
      ". Contains modified Copernicus Sentinel data; Landsat courtesy of the U.S. Geological Survey. Rules " + esc(c.v) + ".</p>");
    return h.join("");
  }
  function body(key) {
    var ev = ST.evs[key], live = ST.live[key], c = jobCue(key), d = ST.data, h = [];
    if (live && live.busy) h.push('<p class="tcm">Checking the catalogs now…</p>');
    else if (live && live.cue) h.push(draw(live.cue, "Checked now in this browser."));
    else if (live && live.err) h.push('<p class="tcm" role="alert">' + esc(live.err) + "</p>");
    if (!(live && live.cue) && c) h.push(draw(c, "Checked by the hourly job at " + zt(c.at) + "."));
    else if (!(live && live.cue)) h.push('<p class="tcm">' + (d && d.proof && !d.proof.ok ? "The hourly job's planted case did not fire last run, so its result is not shown; check now instead." :
      d ? "The hourly job has not checked this one yet." : "The hourly job's file could not be read.") + "</p>");
    if (d && d.proof && d.proof.ok) h.push('<p class="tcm">Last proved able to fire on ' + esc(zt(Date.parse(d.proof.at))) + " (planted aircraft and ship, recorded passes).</p>");
    h.push('<button type="button" data-tccheck="' + esc(key) + '"' + (ev && lib() ? "" : " disabled") + ">Check now</button>");
    return h.join("");
  }
  function refresh() {
    var ds = D.querySelectorAll ? D.querySelectorAll("details.tcx[open]") : [];
    for (var i = 0; i < ds.length; i++) { var b = ds[i].querySelector(".tcbody"); if (b) b.innerHTML = body(ds[i].getAttribute("data-tck")); }
  }
  function html(ev, kind) {
    var L = lib(); if (!L) return "";
    var tg = L.target(kind, ev, Date.now()); if (!tg) return "";
    ST.evs[tg.key] = { ev: ev, kind: kind };
    css(); load(false);
    return '<details class="tcx" data-tck="' + esc(tg.key) + '"><summary title="Which Sentinel-2, Landsat' + (kind === "sea" ? " and Sentinel-1 radar" : "") +
      ' passes saw its likely area while it was dark, and when the next ones are expected (tip and cue, owner only)">Satellite passes while dark</summary><div class="tcbody"></div></details>';
  }
  function getJSON(r) {
    return fetch(r.url, r.body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(r.body), signal: AbortSignal.timeout ? AbortSignal.timeout(30000) : undefined } : { signal: AbortSignal.timeout ? AbortSignal.timeout(30000) : undefined })
      .then(function (x) { if (!x.ok) throw new Error("HTTP " + x.status); return x.json(); });
  }
  /* the same check as the job, here: only the area's box and the dates leave this browser, to the public catalogs */
  function check(key) {
    var L = lib(), e = ST.evs[key]; if (!L || !e) return;
    var now = Date.now(), tg = L.target(e.kind, e.ev, now); if (!tg) return;
    var rq = L.requests(tg, now), ans = { during: {}, hist: rq.hist ? {} : null }, jobs = [];
    ["during", "hist"].forEach(function (part) {
      Object.keys(rq[part] || {}).forEach(function (src) { jobs.push(getJSON(rq[part][src]).then(function (j) { ans[part][src] = j; }, function () { ans[part][src] = null; })); });
    });
    ST.live[key] = { busy: true }; refresh();
    Promise.all(jobs).then(function () { ST.live[key] = { cue: L.cue(tg, ans, Date.now()) }; refresh(); }, function () { ST.live[key] = { err: "The check could not run just now." }; refresh(); });
  }
  function openPass(v) {
    var p = String(v).split(","), la = +p[0], lo = +p[1], t = +p[2];
    if (W.OSAP_SAT && W.OSAP_SAT.openAt) W.OSAP_SAT.openAt(la, lo, { when: t, title: "Tip and cue: pass while dark" });
  }
  if (D && D.addEventListener) {
    D.addEventListener("toggle", function (e) { var d = e.target; if (d && d.classList && d.classList.contains("tcx") && d.open) { var b = d.querySelector(".tcbody"); if (b) b.innerHTML = body(d.getAttribute("data-tck")); load(false); } }, true);
    D.addEventListener("click", function (e) {
      var b = e.target && e.target.closest && e.target.closest("[data-tccheck],[data-tcopen]"); if (!b || !b.closest("details.tcx")) return;
      e.stopPropagation();
      if (b.hasAttribute("data-tccheck")) check(b.getAttribute("data-tccheck")); else openPass(b.getAttribute("data-tcopen"));
    }, true);
  }
  W.OSAP_TIPCUE = { html: html, fromSnapshot: fromSnapshot, load: load, _t: { draw: draw, body: body, state: function () { return ST; } } };
})();
