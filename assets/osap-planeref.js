/* AXIOM OSAP · Rainbow reference database (owner only). Rainbow finds matched to aircraft that were broadcasting their
   position at the moment of the pass, with the detector's measurements beside what each aircraft said about itself, kept by
   netlify/functions/osap-planeref.mjs (tools/planeref.mjs; every other account gets "Not found.") plus the calibration bench's
   sealed seed file (data/locked/planeref-seed.json, opened for the owner only). A locked asset (tools/locked.mjs "planeref"):
   nothing here shows for anyone else.
   - Browse: Satellite before/after > Planes in the air > "Reference database": every row with filters by class, sensor and
     type, the hit rate by size class from the recorded passes, and each row's measurements. A row can be set aside (with a
     reason, a decision record) when the match was wrong; nothing is deleted.
   - Look-alikes: each find's pop-up shows the classes of the nearest rows (assets/osap-planeref-lib.js likely()), as a
     proposal with the number of rows it rests on, never an identification.
   - "Check this pass" adds rows: OSAP_PLANEREF.add(rows, reason) and OSAP_PLANEREF.pass(summary).
   API: window.OSAP_PLANEREF { ready(), count(), rows(), likely(find), lookLine(find), add(rows, reason), pass(summary), open(), reload() } */
(function () {
  "use strict";
  var W = window, D = document, API = "/api/osap-planeref", SEED = "data/locked/planeref-seed.json";
  var ST = { ok: false, seed: [], seedPasses: [], added: [], aside: {}, passes: [], err: "", f: { cls: "", sensor: "", q: "" }, sel: "", busy: false, msg: "" };
  function LB() { return W.OSAP_PLANEREF_LIB; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function hex(n) { var u = new Uint8Array(n); W.crypto.getRandomValues(u); return Array.prototype.map.call(u, function (x) { return (x < 16 ? "0" : "") + x.toString(16); }).join(""); }
  function opId() { return "op-" + Date.now().toString(36) + "-" + hex(8); }
  function api(body, query) {
    var t = W.OSAP_TIER, tok = t && t.token ? t.token() : Promise.resolve(null);
    return tok.then(function (a) {
      if (!a) throw Object.assign(new Error("Sign in first."), { status: 401 });
      var h = { authorization: "Bearer " + a }; if (body) h["content-type"] = "application/json";
      return fetch(API + (query || ""), body ? { method: "POST", headers: h, body: JSON.stringify(body), cache: "no-store" } : { headers: h, cache: "no-store" });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw Object.assign(new Error(j.error || "The database did not answer (" + r.status + ")."), { status: r.status }); return j; });
    });
  }
  function all() {
    var a = ST.seed.concat(ST.added);
    return a.map(function (r) { return ST.aside[r.id] ? Object.assign({}, r, { aside: true }) : r; });
  }
  function load() {
    var seed = fetch(SEED, { cache: "no-store" }).then(function (r) { return r.ok ? r.text() : ""; }).then(function (t) {
      if (!t || t.charAt(0) !== "{") return;           // sealed or missing: this account cannot open it
      var j = JSON.parse(t); ST.seed = (j.rows || []).map(function (r) { r.by = "bench"; return r; }); ST.seedPasses = j.passes || [];
    }).catch(function () {});
    var live = api().then(function (j) { ST.added = j.rows || []; ST.aside = j.aside || {}; ST.passes = j.passes || []; ST.ok = true; }).catch(function (e) { ST.err = e.status === 404 ? "" : e.message; });
    return Promise.all([seed, live]).then(function () { if (ST.seed.length) ST.ok = true; paint(); });
  }
  function count() { return all().filter(function (r) { return !r.aside; }).length; }
  function likely(p) {
    var f = p && p.f; if (!f || !f.m || !LB()) return null;
    return LB().likely({ m: f.m, app: p.ro ? p.ro.app : null, bands: f.bands === 3 ? 3 : 4 }, all());
  }
  function lookLine(p) {
    if (!ST.ok) return "";
    var k = likely(p);
    if (!k) return '<p style="margin:6px 0;font-size:11.5px;color:var(--muted)">Look-alikes: search again with the calibrated rules to measure this find.</p>';
    if (!k.classes.length) return "";
    return '<p style="margin:6px 0;font-size:11.5px"><b>Look-alikes</b> (proposal, ' + esc(k.k) + " nearest of " + esc(k.n) + " matched finds): " +
      k.classes.slice(0, 3).map(function (c) { return esc(c.cls) + " " + Math.round(c.p * 100) + "%"; }).join(", ") +
      '<br><span style="color:var(--muted)">' + esc(k.note) + "</span></p>";
  }
  function add(rows, reason) {
    return api({ cmd: "add", op: opId(), rows: rows, reason: reason }).then(function (j) { return load().then(function () { return j; }); });
  }
  function pass(summary) { return api({ cmd: "pass", op: opId(), pass: summary }).then(function (j) { return load().then(function () { return j; }); }); }

  /* ---------- the window ---------- */
  function sizeOf(r) { var s = LB() ? LB().size(r.m) : null; return s == null ? "" : s.toFixed(2); }
  function hitRate() {
    var P = ST.seedPasses.concat(ST.passes), C = {};
    P.forEach(function (p) { (p.heard || []).forEach(function (h) { var c = LB().klass(h.type); if (c === "unknown" || c === "helicopter") return; var x = C[c] = C[c] || [0, 0]; x[0] += h.found ? 1 : 0; x[1]++; }); });
    var keys = LB().CLASSES.filter(function (c) { return C[c]; });
    if (!keys.length) return "";
    return '<table class="pr-t pr-hit"><caption>Hit rate on ' + P.length + " recorded passes (heard aircraft over clear ground or sea)</caption><thead><tr><th scope=\"col\">Class</th><th scope=\"col\">Found</th><th scope=\"col\">Heard</th><th scope=\"col\">Rate</th></tr></thead><tbody>" +
      keys.map(function (c) { var x = C[c]; return "<tr><td>" + esc(c) + "</td><td>" + x[0] + "</td><td>" + x[1] + "</td><td>" + Math.round(100 * x[0] / x[1]) + "%</td></tr>"; }).join("") + "</tbody></table>";
  }
  function rowsShown() {
    var q = ST.f.q.trim().toUpperCase();
    return all().filter(function (r) {
      var c = LB().klass(r.ac.type);
      return (!ST.f.cls || c === ST.f.cls) && (!ST.f.sensor || r.sensor === ST.f.sensor) && (!q || (r.ac.type + " " + (r.ac.call || "")).toUpperCase().indexOf(q) >= 0);
    }).sort(function (a, b) { return a.t < b.t ? 1 : -1; });
  }
  function detail(r) {
    var m = r.m, a = r.ac, k = LB().likely({ m: m, app: m.app, bands: m.bands }, all().filter(function (x) { return x.id !== r.id; }));
    var h = '<div class="pr-d"><h3>' + esc(a.type) + " · " + esc(LB().klass(a.type)) + (a.call ? " · " + esc(a.call) : "") + "</h3>" +
      "<p>" + esc(r.t.slice(0, 19).replace("T", " ")) + "Z · " + esc(r.sensor) + " · " + esc(r.item || "") + " · " + esc(r.lat) + ", " + esc(r.lon) + "</p>" +
      "<p><b>Broadcast:</b> " + esc(a.alt) + " ft, " + esc(a.gs) + " kt, track " + esc(a.trk) + "°, " + esc(a.op) + (a.mil ? ", military flag" : "") + " (hex " + esc(a.hex) + ")</p>" +
      "<p><b>Rainbow:</b> peaks " + esc((m.pv || []).join(" / ")) + " · summed " + esc((m.sum || []).join(" / ")) + " · image size " + esc((m.area || []).join(" / ")) + " px · background " + esc((m.bg || []).join(" / ")) +
      " · " + esc(m.bands) + " pictures · apparent " + esc(m.app) + " m/s · fit " + esc(m.rms) + " px</p>" +
      "<p><b>Match:</b> " + esc(r.fit.posErr) + " m from the broadcast's predicted place, apparent speed within " + esc(r.fit.vErr) + " m/s · added by " + esc(r.by === "bench" ? "the calibration bench" : "Check this pass") + "</p>";
    if (k.classes.length) h += "<p><b>Its own look-alikes</b> (leaving it out): " + k.classes.slice(0, 3).map(function (c) { return esc(c.cls) + " " + Math.round(c.p * 100) + "%"; }).join(", ") + "</p>";
    h += '<label class="pr-l">Reason <input type="text" data-pr-reason maxlength="300" placeholder="' + (r.aside ? "why it can be used again" : "why this match is wrong") + '"></label> ' +
      '<button type="button" class="btn" data-pr-act="' + (r.aside ? "restore" : "aside") + '" data-pr-id="' + esc(r.id) + '">' + (r.aside ? "Use it again" : "Set aside") + "</button>";
    if (r.aside) h += '<p class="mut">Set aside: ' + esc((ST.aside[r.id] || {}).reason || "") + "</p>";
    return h + "</div>";
  }
  function html() {
    var R = all(), shown = rowsShown(), classes = {}, sensors = {};
    R.forEach(function (r) { classes[LB().klass(r.ac.type)] = 1; sensors[r.sensor] = 1; });
    var h = '<div class="pr-head"><h2 id="pr-title">Rainbow reference database</h2><button type="button" class="btn" data-pr-close aria-label="Close">Close</button></div>' +
      '<p class="mut">Each row is an aircraft found in a Sentinel-2 pass while it was broadcasting its position, with the measurements beside what it said about itself. ' + R.length + " rows (" + ST.seed.length + " from the calibration bench, " + ST.added.length + " added in Check this pass), " +
      R.filter(function (r) { return r.aside; }).length + " set aside. Owner only.</p>";
    if (ST.err) h += '<p class="err" role="alert">' + esc(ST.err) + "</p>";
    if (ST.msg) h += '<p role="status">' + esc(ST.msg) + "</p>";
    h += hitRate();
    h += '<div class="pr-f"><label>Class <select data-pr-f="cls"><option value="">All</option>' + Object.keys(classes).sort().map(function (c) { return "<option" + (c === ST.f.cls ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("") + "</select></label>" +
      '<label>Sensor <select data-pr-f="sensor"><option value="">All</option>' + Object.keys(sensors).sort().map(function (c) { return "<option" + (c === ST.f.sensor ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("") + "</select></label>" +
      '<label>Type or call sign <input type="search" data-pr-f="q" value="' + esc(ST.f.q) + '"></label></div>';
    var sel = ST.sel && R.filter(function (r) { return r.id === ST.sel; })[0];
    if (sel) h += detail(sel);
    h += '<div class="pr-wrap"><table class="pr-t"><caption>' + shown.length + ' rows, newest first</caption><thead><tr><th scope="col">Time (Z)</th><th scope="col">Type</th><th scope="col">Class</th><th scope="col">Alt ft</th><th scope="col">Speed kt</th><th scope="col">Size reading</th><th scope="col">Apparent m/s</th><th scope="col">Pictures</th><th scope="col">Off by m</th></tr></thead><tbody>' +
      shown.slice(0, 500).map(function (r) {
        return '<tr data-pr-row="' + esc(r.id) + '" tabindex="0"' + (r.aside ? ' class="pr-aside"' : "") + "><td>" + esc(r.t.slice(0, 16).replace("T", " ")) + "</td><td>" + esc(r.ac.type) + "</td><td>" + esc(LB().klass(r.ac.type)) + "</td><td>" + esc(r.ac.alt) + "</td><td>" + esc(r.ac.gs) +
          "</td><td>" + sizeOf(r) + "</td><td>" + esc(r.m.app) + "</td><td>" + esc(r.m.bands) + "</td><td>" + esc(r.fit.posErr) + "</td></tr>";
      }).join("") + "</tbody></table></div>" + (shown.length > 500 ? '<p class="mut">First 500 shown: narrow the filters.</p>' : "");
    return h;
  }
  var dlg = null, back = null;
  function style() {
    var s = D.createElement("style"); s.id = "pr-css";
    s.textContent = ".pr-dlg{position:fixed;inset:4vh 4vw;z-index:9000;background:var(--surface,#fff);color:var(--ink,#111);border:1px solid var(--line,#ccc);border-radius:8px;padding:12px 14px;overflow:auto;font-size:13px;box-shadow:0 8px 30px rgba(0,0,0,.35)}" +
      ".pr-head{display:flex;justify-content:space-between;align-items:center;gap:8px}.pr-head h2{margin:0;font-size:16px}" +
      ".pr-f{display:flex;flex-wrap:wrap;gap:10px;margin:8px 0}.pr-f label{display:flex;gap:4px;align-items:center}" +
      ".pr-t{border-collapse:collapse;width:100%;margin:6px 0}.pr-t caption{text-align:left;font-weight:600;padding:4px 0}.pr-t th,.pr-t td{border-bottom:1px solid var(--line,#ddd);padding:3px 6px;text-align:left;white-space:nowrap!important}.pr-hit{width:auto;min-width:min(420px,100%)}" +
      ".pr-t tbody tr[data-pr-row]{cursor:pointer}.pr-t tbody tr[data-pr-row]:hover,.pr-t tbody tr[data-pr-row]:focus{background:rgba(127,127,127,.15)}.pr-aside{opacity:.5;text-decoration:line-through}" +
      ".pr-wrap{overflow-x:auto}.pr-d{border:1px solid var(--line,#ccc);border-radius:6px;padding:8px;margin:8px 0}.pr-d h3{margin:0 0 4px;font-size:14px}.pr-d p{margin:4px 0}.pr-l{display:inline-flex;gap:4px;align-items:center}" +
      ".pr-back{position:fixed;inset:0;z-index:8999;background:rgba(0,0,0,.35)}";
    D.head.appendChild(s);
  }
  function paint() { if (dlg) { var y = dlg.scrollTop; dlg.innerHTML = html(); dlg.scrollTop = y; } }
  function open() {
    if (!ST.ok || !LB()) return;
    if (!D.getElementById("pr-css")) style();
    if (!dlg) {
      back = D.createElement("div"); back.className = "pr-back"; back.setAttribute("data-pr-close", "");
      dlg = D.createElement("div"); dlg.className = "pr-dlg"; dlg.setAttribute("role", "dialog"); dlg.setAttribute("aria-modal", "true"); dlg.setAttribute("aria-labelledby", "pr-title");
      D.body.appendChild(back); D.body.appendChild(dlg);
    }
    paint(); var b = dlg.querySelector("[data-pr-close]"); if (b) b.focus();
  }
  function close() { if (dlg) { dlg.remove(); back.remove(); dlg = back = null; ST.sel = ""; ST.msg = ""; } }
  D.addEventListener("click", function (e) {
    if (!dlg) return; var t = e.target;
    if (t.closest("[data-pr-close]")) { close(); return; }
    var tr = t.closest("[data-pr-row]"); if (tr) { ST.sel = tr.getAttribute("data-pr-row"); ST.msg = ""; paint(); return; }
    var act = t.closest("[data-pr-act]");
    if (act && !ST.busy) {
      var inp = dlg.querySelector("[data-pr-reason]"), reason = inp ? inp.value.trim() : "";
      if (!reason) { ST.msg = "Say why first: it goes in the decision record."; paint(); return; }
      ST.busy = true;
      api({ cmd: act.getAttribute("data-pr-act"), op: opId(), id: act.getAttribute("data-pr-id"), reason: reason })
        .then(function () { ST.msg = act.getAttribute("data-pr-act") === "aside" ? "Set aside. The lookup no longer uses it." : "In use again."; return load(); })
        .catch(function (x) { ST.msg = x.message; paint(); }).then(function () { ST.busy = false; });
    }
  });
  D.addEventListener("input", function (e) { var k = dlg && e.target.getAttribute && e.target.getAttribute("data-pr-f"); if (!k) return; ST.f[k] = e.target.value; var p = e.target.selectionStart; paint(); var n = dlg.querySelector('[data-pr-f="' + k + '"]'); if (n) { n.focus(); if (n.setSelectionRange && p != null) try { n.setSelectionRange(p, p); } catch (x) {} } });
  D.addEventListener("keydown", function (e) { if (!dlg) return; if (e.key === "Escape") close(); else if (e.key === "Enter" && e.target.getAttribute && e.target.getAttribute("data-pr-row")) e.target.click(); });
  W.OSAP_PLANEREF = { ready: function () { return ST.ok; }, count: count, rows: all, likely: likely, lookLine: lookLine, add: add, pass: pass, open: open, reload: load };
  var started = false;
  function start(n) { if (started) return; if (!W.OSAP_TIER || !LB()) { if (n < 160) setTimeout(function () { start(n + 1); }, 250); return; } started = true; load(); }
  /* nothing on first paint: the seed and the API wait until the page has loaded and gone idle (or the window is opened) */
  function later() { (W.requestIdleCallback || setTimeout)(function () { start(0); }, { timeout: 4000 }); }
  if (D.readyState === "complete") later(); else W.addEventListener("load", later);
})();
