/* AXIOM OSAP · Multi-sensor agreement (owner only; rules msscore-v1, tools/msscore_lib.mjs, owner 16 Dec 2026).
   For each aircraft and ship the sweeps flagged as gone quiet: one line per other sensor OSAP runs (GPS-interference cells,
   identity tricks, tip-and-cue satellite passes, Sentinel-1 radar ships, the answer key), each saying agree, against, clear,
   an image to read, or did not look, and the counts. It lays the sensors out; it never grades anything or changes a grade.
   - Panel: under Aircraft gone quiet, a closed section "Sensors that agree": the events with at least one sensor agreeing or
     against first, each opening to its lines, with the Dark fleet button (assets/osap-darkfleet.js popButton) on each.
   - Pop-ups: OSAP_MSSCORE.lineFor(kind, ev) gives the counts and lines for one gone-quiet pop-up (aircraft: ev.hex, ev.last_t;
     ships: ev.mmsi and ev.last, or ev.from for a ship heard again), or "".
   An analyst can do the same by hand: open the flag's pop-up, then GPS interference, Identity tricks, Tip and cue, Radar ships
   and the Answer key for the same aircraft or ship and time, and write down what each says. This section only saves the clicks.
   The file is a locked asset (tools/locked.mjs "msscore"): everyone else gets a 404 and nothing here runs. Its data,
   /locked/live-msscore/msscore.json, is served to the owner only by netlify/edge-functions/osap-locked.js.
   API: window.OSAP_MSSCORE { data(), load(), lineFor(kind, ev), paint() } */
(function () {
  "use strict";
  var W = window, D = document, URL_ = "locked/live-msscore/msscore.json", EVERY = 30 * 60e3, STALE = 3 * 3600e3, SHOW = 30;
  var DATA = null, ERR = "", busy = false, open = false, OPENKEY = "";
  var WORD = { agree: "agrees", against: "against", clear: "clear", to_read: "image to read", no_look: "did not look" };
  var COL = { agree: "#2e7d32", against: "#c62828", clear: "#555", to_read: "#1565c0", no_look: "#888" };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function zt(s) { var d = new Date(typeof s === "number" ? s * 1000 : s); return isFinite(d) ? d.toISOString().slice(0, 16).replace("T", " ") + "Z" : ""; }
  function ago(ms) { var m = Math.round((Date.now() - ms) / 60000); return m < 60 ? m + " min ago" : Math.round(m / 60) + " h ago"; }
  function ok(d) { return !!(d && d.proof && d.proof.ok); }
  function sec(iso) { var t = Date.parse(iso); return isFinite(t) ? Math.round(t / 1000) : NaN; }

  function load() {
    if (busy) return; busy = true;
    fetch(URL_, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 404 ? "not published yet" : "HTTP " + r.status); return r.json();
    }).then(function (j) {
      if (!j || j.schema !== "osap-msscore/1" || !Array.isArray(j.events)) throw new Error("unexpected file");
      DATA = j; ERR = "";
    }).catch(function (e) { ERR = String((e && e.message) || e); }).then(function () { busy = false; paint(); });
  }
  function name(s) { return (DATA && DATA.names && DATA.names[s]) || s; }
  function counts(e) {
    return esc(e.agree) + " of " + esc(e.looked) + " sensors that looked agree, " + esc(e.against) + " against" + (e.to_read ? ", " + esc(e.to_read) + " image" + (e.to_read === 1 ? "" : "s") + " to read" : "");
  }
  function linesHtml(e) {
    return '<ul class="mslines">' + (e.lines || []).map(function (l) {
      return '<li><span class="msv" style="color:' + (COL[l.v] || "#555") + '">' + esc(WORD[l.v] || l.v) + "</span> <b>" + esc(name(l.s)) + "</b>" + (l.s === "rx" ? " (the base, not counted)" : "") + (l.why ? ": " + esc(l.why) : "") + "</li>";
    }).join("") + "</ul>";
  }
  function find(key) { return DATA && ok(DATA) ? DATA.events.filter(function (x) { return x.key === key; })[0] || null : null; }
  /* the lines for one gone-quiet pop-up */
  function lineFor(kind, ev) {
    if (!ev) return "";
    var key = kind === "air" ? "air:" + ev.hex + "@" + ev.last_t : "sea:" + ev.mmsi + "@" + (ev.k === "reappeared" && Array.isArray(ev.from) ? sec(ev.from[2]) : sec(ev.last));
    var e = find(key); if (!e) return "";
    return '<div class="obs msline" style="margin:4px 0"><b>Other sensors</b>: ' + counts(e) + ". Laid out, not a probability." + linesHtml(e) + "</div>";
  }
  function fleetBtn(e) {
    var F = W.OSAP_DARKFLEET; if (!F || !F.popButton) return "";
    var ev = e.kind === "air" ? { hex: e.id, last_t: e.t, cs: e.label, lat: e.la, lon: e.lo } : { mmsi: e.id, last_t: e.t, name: e.label, imo: e.imo, la: e.la, lo: e.lo };
    return F.popButton(ev, e.kind, { src: { file: "live-msscore/msscore.json", rules: DATA.rules, built: DATA.built } });
  }
  function row(e) {
    var on = OPENKEY === e.key;
    return '<li class="msrow"><button type="button" class="msbtn" data-mskey="' + esc(e.key) + '" aria-expanded="' + on + '"><b>' + esc(e.label) + "</b> " +
      esc(e.kind === "air" ? "aircraft" : "ship") + " · quiet from " + esc(zt(e.t)) + (e.t1 ? " to " + esc(zt(e.t1)) : "") + " · " +
      '<span class="msc">' + esc(e.agree) + " agree, " + esc(e.against) + " against, of " + esc(e.looked) + "</span></button>" +
      (on ? '<div class="msbody">' + linesHtml(e) + fleetBtn(e) + "</div>" : "") + "</li>";
  }
  function body() {
    if (!DATA) return '<p class="mlkey">' + (ERR ? "Could not load (" + esc(ERR) + ")." : "Loading…") + "</p>";
    var b = Date.parse(DATA.built), miss = Object.keys(DATA.inputs || {}).filter(function (k) { return !DATA.inputs[k].ok; });
    var h = '<p class="mlkey">' + (Date.now() - b > STALE ? '<b style="color:#c62828">Stale.</b> ' : "") + "Rebuilt " + esc(ago(b)) + ". " + esc(DATA.counts.events) + " flagged events; " +
      esc(DATA.counts.agree_1) + " with at least one other sensor agreeing, " + esc(DATA.counts.agree_2) + " with two or more, " + esc(DATA.counts.against) + " with a sensor against." +
      (miss.length ? " <b>Input missing:</b> " + esc(miss.join(", ")) + " (those sensors show did not look)." : "") + "</p>";
    if (!ok(DATA)) return h + '<p class="mlkey"><b>The planted case did not fire in the last run, so no events are shown</b> (the sensor matching may be broken).</p>';
    var ev = DATA.events.filter(function (e) { return e.agree || e.against || e.to_read; }), rest = DATA.events.length - ev.length;
    h += ev.length ? '<ul class="mslist" id="ms-list">' + ev.slice(0, SHOW).map(row).join("") + "</ul>" : '<p class="mlkey">No flagged event has another sensor agreeing or against right now.</p>';
    if (ev.length > SHOW) h += '<p class="mlkey">' + esc(ev.length - SHOW) + " more not shown.</p>";
    if (rest > 0) h += '<p class="mlkey">' + esc(rest) + " more flagged events where every other sensor was clear or did not look.</p>";
    return h + '<p class="mlkey">' + esc(DATA.note) + " Rules " + esc(DATA.rules) + ".</p>";
  }
  function paint() {
    var box = D.getElementById("ml-msscore");
    if (!box) {
      var air = D.getElementById("ml-airdark"); if (!air) return;
      box = D.createElement("details"); box.id = "ml-msscore";
      box.innerHTML = '<summary><b>Sensors that agree</b> <span class="mlkey">yours only</span></summary><div id="ms-body"></div>';
      box.addEventListener("toggle", function () { open = box.open; if (open) { if (!DATA) load(); paint(); } });
      box.addEventListener("click", function (ev) {
        var b = ev.target.closest && ev.target.closest("[data-mskey]"); if (!b) return;
        var k = b.getAttribute("data-mskey"); OPENKEY = OPENKEY === k ? "" : k; paint();
      });
      air.appendChild(box);
    }
    var b = D.getElementById("ms-body"); if (b && open) b.innerHTML = body();
  }
  function style() {
    var c = D.createElement("style");
    c.textContent = "#ml-msscore{border-top:1px solid var(--line,#ddd);margin-top:6px;padding-top:4px;font-size:12px}#ml-msscore summary{cursor:pointer;min-height:32px;display:flex;align-items:center;gap:6px}" +
      "@media (pointer:coarse){#ml-msscore summary,#ml-msscore .msbtn{min-height:44px}}" +
      "#ml-msscore .mslist{margin:4px 0;padding-left:0;list-style:none}#ml-msscore .msrow{margin:2px 0;border-bottom:1px solid var(--line,#eee)}" +
      "#ml-msscore .msbtn{all:unset;box-sizing:border-box;display:block;width:100%;cursor:pointer;padding:4px 2px;min-height:32px;overflow-wrap:anywhere}#ml-msscore .msbtn:focus-visible{outline:2px solid var(--accent,#1565c0)}" +
      "#ml-msscore .msc{white-space:nowrap}.mslines{margin:2px 0 4px;padding-left:16px;font-size:12px}.mslines li{margin:2px 0;overflow-wrap:anywhere}.msv{font-weight:600}";
    D.head.appendChild(c);
  }
  function start(n) {
    if (!D.getElementById("ml-airdark")) { if (n < 160) setTimeout(function () { start(n + 1); }, 250); return; }
    style(); paint(); load();
    setInterval(function () { if (!D.hidden) load(); }, EVERY);
  }
  W.OSAP_MSSCORE = { data: function () { return DATA; }, load: load, lineFor: lineFor, paint: paint };
  start(0);
})();
