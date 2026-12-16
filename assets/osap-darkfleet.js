/* AXIOM OSAP · Dark fleet register (owner only). The owner's own list of aircraft and ships to watch after they went dark,
   kept by netlify/functions/osap-darkfleet.mjs (tools/darkfleet.mjs): every other account gets "Not found." there, and this
   script is a locked asset (tools/locked.mjs "darkfleet"), so nothing here shows for anyone else.
   - Add: an "Add to Dark fleet" button on a gone-quiet pop-up (aircraft now; ships call OSAP_DARKFLEET.popButton(e, "sea")),
     with a reason. The flag is copied into the entry as it was shown, with the sweep's PROPOSED grade and where it came from.
   - Watch: when a watched aircraft is flagged again, the register shows it at the top ("Watched aircraft gone quiet again")
     with an Attach button. Nothing is attached, graded or closed without the owner's press and reason.
   - Your grade: per event, High / Moderate / Low / Not dark with a reason, kept apart from the proposal.
   - Other detectors (identity tricks, tip and cue, ...) pass their own flag and source: popButton(e, kind, { src }), with e
     shaped like a gone-quiet flag (hex or mmsi, last_t, lat, lon, cs/name/type/desc); the server checks and bounds it the same way.
   API: window.OSAP_DARKFLEET { ready(), entries(), popButton(e, kind, opts), reload(), paint() } */
(function () {
  "use strict";
  var W = window, D = document, API = "/api/osap-darkfleet";
  var ST = { ok: false, entries: [], err: "", open: "", busy: false };
  var GR = ["High", "Moderate", "Low", "Not dark"];
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function zt(s) { var ms = s * 1000; return W.OSAP_TIME && W.OSAP_TIME.dualT ? W.OSAP_TIME.dualT(ms, { date: true }) : new Date(ms).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function hex(n) { var u = new Uint8Array(n); W.crypto.getRandomValues(u); return Array.prototype.map.call(u, function (x) { return (x < 16 ? "0" : "") + x.toString(16); }).join(""); }
  function opId() { return "op-" + Date.now().toString(36) + "-" + hex(8); }
  function api(body, query) {
    var t = W.OSAP_TIER, tok = t && t.token ? t.token() : Promise.resolve(null);
    return tok.then(function (a) {
      if (!a) throw Object.assign(new Error("Sign in first."), { status: 401 });
      var h = { authorization: "Bearer " + a }; if (body) h["content-type"] = "application/json";
      return fetch(API + (query || ""), body ? { method: "POST", headers: h, body: JSON.stringify(body), cache: "no-store" } : { headers: h, cache: "no-store" });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw Object.assign(new Error(j.error || "The register did not answer (" + r.status + ")."), { status: r.status }); return j; });
    });
  }
  function cmd(c, body) { return api(Object.assign({ cmd: c, op: opId() }, body || {})).then(function (j) { if (j.entry) upsert(j.entry); paint(); return j; }); }
  function upsert(e) { var i = ST.entries.findIndex(function (x) { return x.key === e.key; }); if (i >= 0) ST.entries[i] = e; else ST.entries.unshift(e); }
  function airData() { return W.OSAP_AIRDARK && W.OSAP_AIRDARK.data ? W.OSAP_AIRDARK.data() : null; }
  var OTHER = {}; // flags handed in by other detectors' pop-ups, by "kind|id|last_t"
  function srcOf(kind) { var d = kind === "air" ? airData() : null; return kind === "air" ? { file: "live-air/dark.json", rules: d ? d.rules + " / " + (d.events && d.events[0] && d.events[0].assess ? d.events[0].assess.v : "no assessment") : "", built: d ? d.built : "" } : { file: "live-ais/darkships.json", rules: "", built: "" }; }
  function evFor(kind, id, lastT) {
    var o = OTHER[kind + "|" + id + "|" + lastT]; if (o) return o.ev;
    var d = kind === "air" ? airData() : null; if (!d) return null;
    return (d.events || []).filter(function (e) { return e.hex === id && e.last_t === lastT; })[0] || null;
  }
  function find(kind, id) { return ST.entries.filter(function (x) { return x.kind === kind && x.id === id; })[0] || null; }
  function grade(ev) { return ev.judged ? "your grade " + ev.judged.grade : ev.proposed && ev.proposed.grade ? "proposed " + ev.proposed.grade : "no grade"; }

  /* ---------- watched aircraft flagged again ---------- */
  function hits() {
    var d = airData(); if (!d) return [];
    return (d.events || []).map(function (ev) {
      var en = find("air", ev.hex); if (!en || en.status !== "watching") return null;
      return { en: en, ev: ev, attached: en.events.some(function (x) { return x.last_t === ev.last_t; }) };
    }).filter(Boolean);
  }

  /* ---------- the panel (under Aircraft gone quiet) ---------- */
  function form(act, data, label, extra) {
    return '<span class="dfform" data-dfform="' + esc(act) + '" data-dfdata="' + esc(data) + '">' + (extra || "") +
      '<input type="text" maxlength="500" placeholder="Why (goes in the decision record)" aria-label="Reason" data-dfreason>' +
      '<button type="button" data-dfdo>' + esc(label) + "</button></span>";
  }
  function entryHtml(e) {
    var head = (e.label ? esc(e.label) + " · " : "") + (e.kind === "air" ? "aircraft " + esc(e.id.toUpperCase()) : "ship MMSI " + esc(e.id) + (e.imo ? ", IMO " + esc(e.imo) : "")) + (e.last_cs && e.last_cs !== e.label ? " · " + esc(e.last_cs) : "");
    var body = "";
    if (ST.open === e.key) {
      body = '<div class="dfbody">' + (e.note ? '<p class="mlkey">' + esc(e.note) + "</p>" : "") +
        (W.OSAP_ANSWERKEY && W.OSAP_ANSWERKEY.line ? W.OSAP_ANSWERKEY.line(e.kind, e.kind === "air" ? { hex: e.id } : { mmsi: e.id, imo: e.imo }) : "") +
        (e.events.length ? e.events.slice().reverse().map(function (ev) {
          var p = ev.proposed;
          return '<div class="dfev"><b>Quiet from ' + esc(zt(ev.last_t)) + "</b>" + (ev.back ? ", heard again after " + esc(ev.back.gap_min) + " min, " + esc(ev.back.nm) + " nm on" : "") +
            ". " + esc(grade(ev)) + (ev.judged && p && p.grade ? " (proposed " + esc(p.grade) + ")" : "") + (ev.judged ? ': "' + esc(ev.judged.reason) + '"' : "") +
            (p && p.area && p.area.kind === "corridor" ? ". Area: within " + esc(p.area.likely_half_nm) + " nm of the straight line (9 in 10), " + esc(p.area.half_width_nm) + " nm (99 in 100)" : p && p.area && p.area.kind === "fan" ? ". Area: fan to " + esc(p.area.radius_nm) + " nm" : "") +
            '. <span class="mlkey">From ' + esc(ev.source && ev.source.file) + ", recorded " + esc(ev.source && ev.source.recorded ? ev.source.recorded.slice(0, 16).replace("T", " ") + "Z" : "") + "</span><br>" +
            (W.OSAP_TIPCUE && W.OSAP_TIPCUE.html ? W.OSAP_TIPCUE.html(W.OSAP_TIPCUE.fromSnapshot(e.kind, e.id, ev), e.kind) : "") +
            form("judge", e.key + "|" + ev.key, "Save my grade", '<select aria-label="Your grade" data-dfgrade>' + GR.map(function (g) { return "<option" + (ev.judged && ev.judged.grade === g ? " selected" : "") + ">" + g + "</option>"; }).join("") + "</select>") + "</div>";
        }).join("") : '<p class="mlkey">No events attached.</p>') +
        form(e.status === "watching" ? "close" : "reopen", e.key, e.status === "watching" ? "Stop watching" : "Watch again") + "</div>";
    }
    return '<div class="dfent"><button type="button" class="dfrow" data-dfopen="' + esc(e.key) + '" aria-expanded="' + (ST.open === e.key) + '"><b>' + head + "</b> · " + esc(e.status) + " · " + esc(e.events.length) + " event" + (e.events.length === 1 ? "" : "s") +
      (e.events.length ? " · " + esc(grade(e.events[e.events.length - 1])) : "") + "</button>" + body + "</div>";
  }
  function paint() {
    var box = D.getElementById("ml-darkfleet");
    if (!box) { var air = D.getElementById("ml-airdark"); if (!air || !ST.ok) return; box = D.createElement("div"); box.id = "ml-darkfleet"; air.appendChild(box); }
    var h = hits(), newHits = h.filter(function (x) { return !x.attached; }), watching = ST.entries.filter(function (e) { return e.status === "watching"; }).length;
    box.innerHTML = '<p class="dfh"><b>Dark fleet</b> <span class="dfyours">YOURS ONLY</span> ' + esc(watching) + " watching, " + esc(ST.entries.length - watching) + " closed</p>" +
      (newHits.length ? '<div class="dfalert" role="status"><b>Watched aircraft gone quiet again:</b> ' + newHits.map(function (x) {
        return esc(x.ev.cs || x.ev.hex.toUpperCase()) + " from " + esc(zt(x.ev.last_t)) + " (" + esc(x.ev.assess ? "proposed " + x.ev.assess.grade : "not assessed") + ") " + form("attach", x.en.key + "|" + x.ev.hex + "|" + x.ev.last_t, "Attach");
      }).join("<br>") + "</div>" : "") +
      (ST.err ? '<p class="mlkey" role="alert">' + esc(ST.err) + "</p>" : "") +
      (ST.entries.length ? ST.entries.map(entryHtml).join("") : '<p class="mlkey">Empty. Add an aircraft from its gone-quiet pop-up.</p>') +
      '<p class="mlkey">Entries, grades and closing happen only when you press and say why; each makes a decision record. Grades from the sweeps stay "proposed".</p>';
  }
  function popButton(e, kind, opts) {
    kind = kind || "air"; if (!ST.ok || !e) return "";
    var id = kind === "air" ? e.hex : e.mmsi, en = find(kind, id);
    if (opts && opts.src && id && isFinite(e.last_t)) { OTHER[kind + "|" + id + "|" + e.last_t] = { ev: e, src: opts.src }; var ks = Object.keys(OTHER); if (ks.length > 400) delete OTHER[ks[0]]; }
    if (en && en.events.some(function (x) { return x.last_t === e.last_t; })) return '<p class="dfpop">In your Dark fleet (' + esc(en.status) + ").</p>";
    return '<p class="dfpop">' + (en ? form("attach", en.key + "|" + id + "|" + e.last_t, "Attach to its Dark fleet entry") : form("add", kind + "|" + id + "|" + e.last_t, "Add to Dark fleet")) + "</p>";
  }
  function onClick(ev) {
    var o = ev.target.closest && ev.target.closest("[data-dfopen]");
    if (o) { ST.open = ST.open === o.getAttribute("data-dfopen") ? "" : o.getAttribute("data-dfopen"); paint(); return; }
    var b = ev.target.closest && ev.target.closest("[data-dfdo]"); if (!b || ST.busy) return;
    var f = b.closest("[data-dfform]"), act = f.getAttribute("data-dfform"), data = f.getAttribute("data-dfdata").split("|"), why = (f.querySelector("[data-dfreason]") || {}).value || "";
    if (!why.trim()) { var r = f.querySelector("[data-dfreason]"); if (r) { r.setAttribute("aria-invalid", "true"); r.focus(); } return; }
    var p;
    if (act === "add" || act === "attach") {
      var kind = act === "add" ? data[0] : data[0].split(":")[0], id = data[1], ev0 = evFor(kind, id, Number(data[2]));
      if (!ev0) { ST.err = "That flag is no longer in the latest file."; paint(); return; }
      var oth = OTHER[kind + "|" + id + "|" + data[2]], src = oth ? oth.src : srcOf(kind);
      p = act === "add" ? cmd("add", { kind: kind, id: id, reason: why, event: ev0, source: src, label: ev0.cs || ev0.name || "" }) : cmd("attach", { key: data[0], reason: why, event: ev0, source: src });
    } else if (act === "judge") p = cmd("judge", { key: data[0], event_key: data[1], grade: f.querySelector("[data-dfgrade]").value, reason: why });
    else p = cmd(act, { key: data[0], reason: why });
    ST.busy = true; b.disabled = true;
    p.then(function () { ST.err = ""; var pp = f.closest(".dfpop"); if (pp) pp.textContent = act === "add" ? "Added to your Dark fleet." : "Attached."; }, function (e) { ST.err = e.message; })
      .then(function () { ST.busy = false; b.disabled = false; paint(); });
  }
  function load() {
    return api().then(function (j) { ST.ok = true; ST.entries = j.entries || []; ST.err = ""; }, function (e) { if (e.status === 404 || e.status === 401) { ST.ok = false; return; } ST.err = e.message; })
      .then(function () { var css = D.getElementById("df-css"); if (ST.ok && !css) style(); paint(); });
  }
  function style() {
    var c = D.createElement("style"); c.id = "df-css";
    c.textContent = "#ml-darkfleet{border-top:1px solid var(--line,#ddd);margin-top:6px;padding-top:4px}#ml-darkfleet .dfh{margin:4px 0}" +
      ".dfyours{font-size:10px;font-weight:700;border:1px solid #b26a00;color:var(--ink,inherit);border-radius:4px;padding:0 4px}" +
      "#ml-darkfleet .dfrow{display:block;width:100%;font:inherit;font-size:12px;text-align:left;padding:6px 8px;min-height:36px;border:1px solid var(--line,#ddd);border-radius:6px;background:var(--surface,#fff);color:var(--ink,inherit);cursor:pointer;margin:2px 0}" +
      "#ml-darkfleet .dfbody{margin:2px 0 6px 10px;font-size:12px}#ml-darkfleet .dfev{margin:4px 0;padding:4px 0;border-bottom:1px dashed var(--line,#ddd)}" +
      ".dfalert{border:2px solid #c2185b;border-radius:6px;padding:6px 8px;margin:4px 0;font-size:12px}" +
      ".dfform{display:inline-flex;flex-wrap:wrap;gap:4px;align-items:center;margin:3px 0}.dfform input{font:inherit;font-size:12px;min-width:180px;padding:4px 6px;border:1px solid var(--line,#bbb);border-radius:4px;background:var(--surface,#fff);color:var(--ink,inherit)}" +
      ".dfform input[aria-invalid=true]{border-color:#b3261e}.dfform button,.dfform select{font:inherit;font-size:12px;min-height:32px;padding:4px 8px;border:1px solid var(--line,#bbb);border-radius:4px;background:var(--surface,#fff);color:var(--ink,inherit);cursor:pointer}" +
      "@media (pointer:coarse){#ml-darkfleet .dfrow,.dfform button,.dfform select{min-height:44px}}";
    D.head.appendChild(c);
  }
  D.addEventListener("click", onClick);
  // the gone-quiet file reloads every five minutes: repaint so a watched aircraft flagged again shows at once
  setInterval(function () { if (ST.ok && !D.hidden) paint(); }, 60e3);
  function start(n) { if (!W.OSAP_TIER || !D.getElementById("ml-airdark")) { if (n < 160) setTimeout(function () { start(n + 1); }, 250); return; } load(); }
  W.OSAP_DARKFLEET = { ready: function () { return ST.ok; }, entries: function () { return ST.entries.slice(); }, popButton: popButton, reload: load, paint: function () { if (ST.ok) paint(); } };
  start(0);
})();
