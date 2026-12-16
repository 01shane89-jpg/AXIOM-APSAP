/* AXIOM OSAP · Answer key of known switch-offs (owner only; rules answerkey-v1, tools/answerkey_lib.mjs, Shane 16 Dec 2026).
   A hand-kept list of SOURCE CLAIMS (sanctions releases, advisories, court filings, investigations) that a named ship or aircraft
   turned off or spoofed its AIS / ADS-B, and an hourly tally (tools/refresh_answerkey.mjs) of how often the vessels and aircraft
   the sweeps flagged, per proposed grade, are on that list. It labels and counts: it never sets or changes a grade, and a claim
   is not a fact.
   - Panel: under Aircraft gone quiet, after the Dark fleet register, a closed section "Answer key and grade check": the tally per
     grade (rate shown only once a grade has enough events on the key), the events seen on the key, and the key's entries with
     their quoted sentence and a link to the source.
   - Pop-ups: OSAP_ANSWERKEY.line(kind, { imo, mmsi, hex }) gives one line for an aircraft or ship on the key (used by the
     gone-quiet pop-ups and the Dark fleet register), or "".
   The file is a locked asset (tools/locked.mjs "answerkey"): everyone else gets a 404 and nothing here runs. Its data,
   /locked/live-answerkey/answerkey.json, is served to the owner only by netlify/edge-functions/osap-locked.js.
   API: window.OSAP_ANSWERKEY { data(), load(), line(kind, ids), paint() } */
(function () {
  "use strict";
  var W = window, D = document, URL_ = "locked/live-answerkey/answerkey.json", EVERY = 30 * 60e3, STALE = 3 * 3600e3;
  var DATA = null, ERR = "", busy = false, open = false;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { return /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//i.test(String(u || "")) ? String(u) : ""; }
  function zt(s) { var d = new Date(typeof s === "number" ? s * 1000 : s); return isFinite(d) ? d.toISOString().slice(0, 16).replace("T", " ") + "Z" : ""; }
  function ago(ms) { var m = Math.round((Date.now() - ms) / 60000); return m < 60 ? m + " min ago" : Math.round(m / 60) + " h ago"; }
  function ok(d) { return !!(d && d.proof && d.proof.ok); }

  function load() {
    if (busy) return; busy = true;
    fetch(URL_, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 404 ? "not published yet" : "HTTP " + r.status); return r.json();
    }).then(function (j) {
      if (!j || j.schema !== "osap-answerkey-out/1" || !Array.isArray(j.entries)) throw new Error("unexpected file");
      DATA = j; ERR = "";
    }).catch(function (e) { ERR = String((e && e.message) || e); }).then(function () { busy = false; paint(); });
  }
  function byId() { var m = {}; ((DATA && DATA.entries) || []).forEach(function (e) { m[e.id] = e; }); return m; }
  function find(kind, ids) {
    if (!DATA || !ids) return [];
    var imo = String(ids.imo || ""), mmsi = String(ids.mmsi || ""), hex = String(ids.hex || "").toLowerCase();
    return DATA.entries.filter(function (e) {
      if (e.kind !== kind) return false;
      if (kind === "air") return !!hex && e.hex === hex;
      return (imo && e.imo === imo) || (!imo && mmsi && e.mmsi === mmsi) || (imo && !e.imo && mmsi && e.mmsi === mmsi);
    });
  }
  function claimText(e) { return ((DATA && DATA.claims) || {})[e.claim] || e.claim; }
  function src(e) {
    var s = e.source || {}, u = safeUrl(s.url);
    return esc(s.publisher) + ", " + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title) + "</a>" : esc(s.title)) + " (" + esc(s.date) + ")";
  }
  /* one line for a pop-up: the vessel or aircraft is on the key, with who says what */
  function line(kind, ids) {
    var hits = find(kind, ids); if (!hits.length) return "";
    return '<p class="obs akline" style="margin:4px 0"><b>On the answer key</b> (a source claim, not a fact): ' + hits.slice(0, 3).map(function (e) {
      return esc(e.source && e.source.publisher) + " says it " + esc(claimText(e)) + (e.where ? " (" + esc(e.where) + ")" : "") + ", " + esc(e.source && e.source.date);
    }).join("; ") + ".</p>";
  }

  function table(kind) {
    var c = DATA.calibration, t = c && c.table && c.table[kind]; if (!t) return "";
    var rows = ["High", "Moderate", "Low", "explained", "none"].filter(function (g) { return t[g] && (t[g].n || ["High", "Moderate", "Low"].indexOf(g) >= 0); });
    var order = c.order && c.order[kind], ord = order === "in_order" ? "High, Moderate, Low land on the key in that order: the grades hold up so far."
      : order === "out_of_order" ? "<b>The grades are out of order</b>: a lower grade lands on the key as often as a higher one, so the grade is not yet telling you much."
      : "Too few events on the key to judge the grades yet (each needs " + esc(c.min_on_key) + ").";
    return "<table class=\"aktab\"><caption>" + (kind === "air" ? "Aircraft" : "Ships") + "</caption><thead><tr><th scope=\"col\">Proposed grade</th><th scope=\"col\">Flagged</th><th scope=\"col\">On the key</th><th scope=\"col\">Share</th></tr></thead><tbody>" +
      rows.map(function (g) {
        var r = t[g]; return "<tr><th scope=\"row\">" + esc(g === "none" ? "not graded" : g) + "</th><td>" + esc(r.n) + "</td><td>" + esc(r.on_key) + "</td><td>" + (r.rate != null ? esc(Math.round(r.rate * 1000) / 10) + "%" : "too few") + "</td></tr>";
      }).join("") + "</tbody></table><p class=\"mlkey\">" + ord + "</p>";
  }
  function body() {
    if (!DATA) return '<p class="mlkey">' + (ERR ? "Could not load (" + esc(ERR) + ")." : "Loading…") + "</p>";
    var b = Date.parse(DATA.built), ids = byId(), h = "";
    h += '<p class="mlkey">' + (Date.now() - b > STALE ? '<b style="color:#c62828">Stale.</b> ' : "") + "Rebuilt " + esc(ago(b)) + ". " + esc(DATA.entries.length) + " entries on the key, " + esc(DATA.seen) + " flagged events counted so far. " +
      (DATA.inputs && (DATA.inputs.air !== "ok" || DATA.inputs.sea !== "ok") ? "<b>Input missing:</b> aircraft " + esc(DATA.inputs.air) + ", ships " + esc(DATA.inputs.sea) + ". " : "") +
      (DATA.inputs && DATA.inputs.key !== "ok" ? "<b>" + esc(DATA.inputs.key) + ".</b> " : "") + "</p>";
    if (!ok(DATA)) return h + '<p class="mlkey"><b>The planted case did not fire in the last run, so the tally is not shown</b> (the matching may be broken).</p>';
    h += table("air") + table("sea");
    var m = (DATA.matches || []).slice(0, 20);
    h += "<h4 class=\"akh\">Flagged and on the key (30 days)</h4>" + (m.length ? "<ul class=\"aklist\">" + m.map(function (x) {
      return "<li><b>" + esc(x.kind === "air" ? (x.cs || x.id.toUpperCase()) : (x.name || "MMSI " + x.id)) + "</b> · " + esc(zt(x.t)) + " · " + esc(x.grade ? "proposed " + x.grade : "not graded") + " · " +
        (x.on || []).map(function (o) { var e = ids[o.id]; return e ? esc(e.name) + " (" + esc(o.by.toUpperCase()) + (o.in_window === true ? ", inside the claimed dates" : o.in_window === false ? ", outside the claimed dates" : "") + ")" : ""; }).join(", ") + "</li>";
    }).join("") + "</ul>" : '<p class="mlkey">None yet. OSAP watches few of the waters and skies where the listed vessels sail, so matches will be rare.</p>');
    h += "<h4 class=\"akh\">The key: " + esc(DATA.entries.length) + " source claims</h4><ul class=\"aklist\">" + DATA.entries.map(function (e) {
      return "<li><b>" + esc(e.name) + "</b> " + (e.kind === "air" ? "(aircraft " + esc(String(e.hex).toUpperCase()) + ")" : "(" + (e.imo ? "IMO " + esc(e.imo) : "MMSI " + esc(e.mmsi)) + ")") + ": " + esc(claimText(e)) +
        (e.where ? ", " + esc(e.where) : "") + (e.from || e.to ? ", " + esc(e.from || "…") + " to " + esc(e.to || "…") : "") + '<br><q>' + esc(e.quote) + "</q><br>" + src(e) + "</li>";
    }).join("") + "</ul>";
    return h + '<p class="mlkey">' + esc(DATA.note) + " Rules " + esc(DATA.rules) + ".</p>";
  }
  function paint() {
    var box = D.getElementById("ml-answerkey");
    if (!box) {
      var air = D.getElementById("ml-airdark"); if (!air) return;
      box = D.createElement("details"); box.id = "ml-answerkey";
      box.innerHTML = '<summary><b>Answer key and grade check</b> <span class="mlkey">yours only</span></summary><div id="ak-body"></div>';
      box.addEventListener("toggle", function () { open = box.open; if (open) { if (!DATA) load(); paint(); } });
      air.appendChild(box);
    }
    var b = D.getElementById("ak-body"); if (b && open) b.innerHTML = body();
  }
  function style() {
    var c = D.createElement("style");
    c.textContent = "#ml-answerkey{border-top:1px solid var(--line,#ddd);margin-top:6px;padding-top:4px;font-size:12px}#ml-answerkey summary{cursor:pointer;min-height:32px;display:flex;align-items:center;gap:6px}" +
      "@media (pointer:coarse){#ml-answerkey summary{min-height:44px}}" +
      "#ml-answerkey .aktab{border-collapse:collapse;margin:6px 0 2px;width:100%;font-size:12px}#ml-answerkey .aktab caption{text-align:left;font-weight:600;padding:2px 0}" +
      "#ml-answerkey .aktab th,#ml-answerkey .aktab td{border-bottom:1px solid var(--line,#ddd);padding:3px 4px;text-align:right}#ml-answerkey .aktab th[scope=row],#ml-answerkey .aktab thead th:first-child{text-align:left}" +
      "#ml-answerkey .akh{margin:8px 0 2px;font-size:12px}#ml-answerkey .aklist{margin:2px 0;padding-left:18px}#ml-answerkey .aklist li{margin:4px 0;overflow-wrap:anywhere}#ml-answerkey q{font-style:italic}";
    D.head.appendChild(c);
  }
  function start(n) {
    if (!D.getElementById("ml-airdark")) { if (n < 160) setTimeout(function () { start(n + 1); }, 250); return; }
    style(); paint(); load();
    setInterval(function () { if (!D.hidden) load(); }, EVERY);
  }
  W.OSAP_ANSWERKEY = { data: function () { return DATA; }, load: load, line: line, paint: paint };
  start(0);
})();
