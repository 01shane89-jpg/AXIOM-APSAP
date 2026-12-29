/* AXIOM OSAP: "Named in this report" (owner 2026-12-21: "when we are on the full page report I also want all the entities named in
   the report listed and the analyst can then see all the reports that name that entity"; "this is a full only feature").
   On a full-page report: every entity OSAP's list holds that the report's words name, grouped by kind, each with how many reports of
   the last 30 days name it. Names the list does not hold but whose own words say what they are ("Ministry of ...", "MV ...") are
   suggestions until the analyst confirms them. A name with no such word may be a private person: it is counted, never listed.
   Tapping an entity shows every report naming it, newest first, the days on a timeline and the countries on a map, and on request
   the Archive's reports back to 2013.
   - Which names are in a report is worked out on this device (assets/osap-entity-lib.js), so no server learns which report is read.
   - The list (data/entities/catalogue.json) is the one record of an entity. The panel, the counts, the timeline and the map are read
     from the hourly index (data/live/entities, tools/refresh_entities.mjs), which can be rebuilt from the news at any time.
   - Confirm, Not an entity and Same as are the analyst's decisions, kept on their own account with a decision record
     (netlify/functions/osap-entities.mjs). OSAP never merges two names itself.
   Full plan: the files and the decisions are refused by the server below it (tools/tiers.mjs); this page only says so. */
(function () {
  "use strict";
  var W = window, D = document, L = W.OSAP_ENTITY_LIB; if (!L) return;
  var CAT = "data/entities/catalogue.json", IX = "data/live/entities/", API = "api/osap-entities", PAGE = 25;
  var KNAME = {}, KONE = { person: "Person in public office", armed: "Armed force or group", org: "Organization", place: "Place", ship: "Ship", aircraft: "Aircraft or weapon" };
  L.KINDS.forEach(function (k) { KNAME[k[0]] = k[1]; });
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function num(n) { return Number(n || 0).toLocaleString("en-US"); }
  function reports(n) { return num(n) + (n === 1 ? " report" : " reports"); }
  function land(c) { function is(x) { return x.id === c; } return (W.OSAP_COUNTRIES || []).filter(is)[0] || (W.ASAP_WORLD || []).filter(is)[0]; }
  function cName(c) { var w = land(c); return w ? w.name : String(c || "").toUpperCase(); }
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function day(t) { var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(t || "")); return m ? +m[3] + " " + MON[m[2] - 1] + " " + m[1] : String(t || ""); }
  function utc(t) { var h = String(t || "").slice(11, 16); return day(t) + (h ? " " + h + " UTC" : ""); }
  function op() { var a = new Uint8Array(12); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }

  /* ---------- plan and data ---------- */
  function T() { return W.OSAP_TIER; }
  function allowed() { var t = T(); return !t || !t.on || !t.on() || t.allows("full"); }
  function token() { var t = T(); return t && t.token ? t.token() : Promise.resolve(null); }
  /* the sign-in is renewed first when it is near its end, then the file is asked for with it */
  function getJson(u) {
    return token().then(function () { return fetch(u, { cache: "no-cache" }); }).then(function (r) {
      if (!r.ok) { var e = new Error("status " + r.status); e.status = r.status; throw e; }
      return r.json();
    });
  }
  var catP = null, M = null, C = null, IDX = null, ixAt = 0, shards = {}, DEC = {}, decOn = false;
  function keyOf(x) { return x.id || "own:" + x.kind + ":" + String(x.name).toLowerCase(); }
  /* the list, with the names this account confirmed added to it, so they are found in every report opened later */
  function compile() {
    var own = Object.keys(DEC).map(function (k) { return DEC[k]; }).filter(function (d) { return d.key.indexOf("own:") === 0 && (d.status === "confirmed" || d.status === "merged"); });
    M = L.compile({ entities: C.entities.concat(own.map(function (d) { return { id: d.key, name: d.name, kind: d.kind, group: "Confirmed by you", cc: [], aliases: [], own: true }; })) });
  }
  function setDec(j) { DEC = {}; (j.items || []).forEach(function (d) { if (d.status !== "none") DEC[d.key] = d; }); decOn = true; if (C) compile(); }
  function api(body) {
    return token().then(function (a) {
      var h = a ? { authorization: "Bearer " + a } : {}; if (body) h["content-type"] = "application/json";
      return fetch(API + (body === "log" ? "?log=1" : ""), body && body !== "log" ? { method: "POST", headers: h, body: JSON.stringify(body), cache: "no-store" } : { headers: h, cache: "no-store" });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || "That could not be saved. Try again."); e.status = r.status; e.said = !!j.error; throw e; } return j; }); });
  }
  function load() {
    if (!catP) catP = Promise.all([getJson(CAT), api().catch(function () { return null; })]).then(function (r) { C = r[0]; if (r[1] && r[1].items) setDec(r[1]); else compile(); }).catch(function (e) { catP = null; throw e; });
    return catP;
  }
  /* how many reports name each entity; read again after half an hour. A missing index leaves the names without counts, and says so */
  function index() {
    if (IDX && Date.now() - ixAt < 18e5) return Promise.resolve(IDX);
    return getJson(IX + "_index.json").then(function (j) { IDX = j; ixAt = Date.now(); shards = {}; return j; });
  }
  function shard(id) { var k = L.shard(id); if (!shards[k]) shards[k] = getJson(IX + k + ".json").catch(function (e) { delete shards[k]; throw e; }); return shards[k]; }

  /* ---------- one entity, whatever name it was found by ---------- */
  function canon(k) { var d = DEC[k]; return d && d.status === "merged" ? d.into : k; }
  function members(k) { return [k].concat(Object.keys(DEC).filter(function (x) { return DEC[x].status === "merged" && DEC[x].into === k; })); }
  function info(k) {
    var e = M.byId.get(k), d = DEC[k], m;
    if (e) return e;
    if (d) return { id: k, name: d.name, kind: d.kind, aliases: [], cc: [], own: true };
    var into = Object.keys(DEC).map(function (x) { return DEC[x]; }).filter(function (x) { return x.into === k; })[0];
    m = /^own:([a-z]+):(.*)$/.exec(k); return { id: k, name: into ? into.into_name : m ? m[2] : k, kind: m ? m[1] : "org", aliases: [], cc: [], own: true };
  }
  function count(k) { if (!IDX) return null; var n = 0, any = false; members(k).forEach(function (x) { if (M.byId.get(x) && !M.byId.get(x).own) { any = true; n += IDX.n[x] || 0; } }); return any ? n : null; }

  /* ---------- the panel on the report ---------- */
  var cur = null;
  function textOf(r) { return [r.title, r.detail, r.orig, r.th].filter(Boolean).join(" \n "); }
  function read(r, cc) {
    var text = textOf(r), ccs = [cc].concat(String(r.cc || "").split(",")).filter(Boolean), hits = M.find(text, ccs), sug = L.suggest([r.title, r.detail].filter(Boolean).join(" \n "), M.find([r.title, r.detail].filter(Boolean).join(" \n "), ccs)), by = {}, list = [];
    hits.forEach(function (h) { var k = canon(h.id); if (!by[k]) { by[k] = { key: k, e: info(k), as: [] }; list.push(by[k]); } if (by[k].as.indexOf(h.as) < 0) by[k].as.push(h.as); });
    var names = sug.names.filter(function (s) { return !DEC[keyOf(s)]; }).map(function (s) { return { key: keyOf(s), e: { id: keyOf(s), name: s.name, kind: s.kind, aliases: [], cc: [], own: true }, why: s.why, as: [s.name], sug: true }; });
    var no = sug.names.filter(function (s) { return (DEC[keyOf(s)] || {}).status === "rejected"; });
    return { list: list, names: names, no: no, left: sug.left };
  }
  function chip(x) {
    var n = x.sug ? null : count(x.key), t = x.sug ? "Suggested: " + x.why + ". Not on OSAP's list; confirm it or say it is not an entity." : (n == null ? "" : reports(n) + " in the last 30 days name it in the headline. ") + "In this report as: " + x.as.join(", ");
    return '<button type="button" class="entc' + (x.sug ? " entsug" : "") + '" data-ent="' + esc(x.key) + '" title="' + esc(t) + '"><span class="entn">' + esc(x.e.name) + "</span>" +
      (x.sug ? '<span class="entt">suggested</span>' : n == null ? (x.e.own ? '<span class="entt">confirmed by you</span>' : "") : '<span class="entx">' + reports(n) + "</span>") + "</button>";
  }
  function panel() {
    if (!cur || !cur.el.isConnected) return;
    var x = cur.found, all = x.list.concat(x.names), h = '<h4 class="pkgh">Named in this report' + (all.length ? " (" + all.length + ")" : "") + "</h4>";
    if (!all.length) h += '<p class="obs">OSAP\'s list of public entities finds no name in this report\'s words.</p>';
    else h += '<p class="obs entlead">Tap a name for every report that names it. Matched by name only: being named is not a finding about anyone.' + (IDX ? "" : cur.ixErr ? " The count of other reports could not be read just now." : "") + "</p>";
    L.KINDS.forEach(function (k) {
      var g = all.filter(function (a) { return a.e.kind === k[0]; }); if (!g.length) return;
      g.sort(function (a, b) { return (a.sug ? 1 : 0) - (b.sug ? 1 : 0) || (count(b.key) || 0) - (count(a.key) || 0); });
      h += '<div class="entg"><h5>' + esc(k[1]) + '</h5><div class="entcs">' + g.map(chip).join("") + "</div></div>";
    });
    if (x.left) h += '<p class="obs">' + (x.left === 1 ? "1 other name is" : x.left + " other names are") + " in the text but not listed, because OSAP cannot tell what " + (x.left === 1 ? "it is and it" : "they are and they") + " may be private people.</p>";
    if (x.no.length) h += '<p class="obs">You marked as not an entity: ' + x.no.map(function (s) { return esc(s.name) + ' <button type="button" class="entl" data-entback="' + esc(keyOf(s)) + '">Take back</button>'; }).join(", ") + "</p>";
    if (!decOn && all.length) h += '<p class="obs">Your saved decisions about names could not be read, so this shows OSAP\'s own list.</p>';
    cur.el.innerHTML = h; cur.el.hidden = false;
  }
  function fill(el, r, cc) {
    cur = { el: el, r: r, cc: cc, found: null }; el.hidden = false;
    var me = cur;
    if (!allowed()) {
      el.innerHTML = '<h4 class="pkgh">Named in this report <span class="entplan">Full</span></h4><p class="obs">People in public office, groups, organizations and places named here, and every report that names each one. This is on the Full plan. <button type="button" class="entl" data-entplans>See plans</button></p>';
      return;
    }
    el.innerHTML = '<h4 class="pkgh">Named in this report</h4><p class="obs" role="status">Reading the names…</p>';
    load().then(function () {
      if (cur !== me || !el.isConnected) return;
      me.found = read(r, cc); panel();
      index().catch(function () { me.ixErr = true; }).then(function () { if (cur === me) panel(); });
    }).catch(function (e) {
      if (cur !== me || !el.isConnected) return;
      el.innerHTML = '<h4 class="pkgh">Named in this report</h4><p class="obs">' + (e.status === 401 ? "Sign in with a Full plan to see the names in this report." : e.status === 402 ? "This is on the Full plan." :
        "The list of entities could not be read just now. " + '<button type="button" class="entl" data-entretry>Try again</button>') + "</p>";
    });
  }

  /* ---------- one entity: every report naming it ---------- */
  var view = null, V = null, backTo = null;
  function build() {
    view = D.createElement("div"); view.id = "ent-view"; view.hidden = true;
    view.setAttribute("role", "dialog"); view.setAttribute("aria-modal", "true"); view.setAttribute("aria-label", "Reports naming this entity");
    D.body.appendChild(view); view.addEventListener("click", click); view.addEventListener("submit", submit); view.addEventListener("input", input);
  }
  function close() { if (!view || view.hidden) return; view.hidden = true; view.innerHTML = ""; V = null; D.documentElement.classList.remove("ent-on"); if (backTo && backTo.isConnected) try { backTo.focus(); } catch (e) {} }
  function open(key) {
    if (!view) build();
    var item = cur && cur.found && cur.found.names.filter(function (x) { return x.key === key; })[0];
    if (view.hidden) backTo = D.activeElement;
    V = { key: key, sug: item || null, e: item ? item.e : info(key), rows: null, n: 0, days: {}, ccs: {}, cut: false, shown: PAGE, err: "", arc: null, same: false, pick: null, q: "", say: "", log: null };
    view.hidden = false; view.scrollTop = 0; D.documentElement.classList.add("ent-on"); draw();
    var b = view.querySelector("[data-entclose]"); if (b) b.focus();
    gather();
  }
  /* the reports of every name merged into this one, each report once */
  function gather() {
    var me = V, ids = members(V.key).filter(function (k) { var e = M.byId.get(k); return e && !e.own; });
    if (!ids.length) { V.rows = []; V.none = true; draw(); archive(false); return; }
    Promise.all([index()].concat(ids.map(shard))).then(function (got) {
      if (V !== me) return;
      var seen = {}, rows = [], sum = 0, dup = 0, days = {}, ccs = {};
      ids.forEach(function (id, i) {
        var p = (got[i + 1].entities || {})[id]; if (!p) return;
        sum += p.n; if (p.n > p.rows.length) V.cut = true;
        Object.keys(p.days).forEach(function (d) { days[d] = (days[d] || 0) + p.days[d]; });
        Object.keys(p.ccs).forEach(function (c) { ccs[c] = (ccs[c] || 0) + p.ccs[c]; });
        p.rows.forEach(function (r) { if (seen[r[4]]) { dup++; days[r[1].slice(0, 10)]--; r[0].split(",").forEach(function (c) { if (c) ccs[c]--; }); return; } seen[r[4]] = 1; rows.push(r); });
      });
      rows.sort(function (a, b) { return a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0; });
      V.rows = rows; V.n = sum - dup; V.upto = V.cut && ids.length > 1; V.days = days; V.ccs = ccs; V.first = IDX.first; V.last = IDX.last; V.built = IDX.built; draw();
    }).catch(function (e) { if (V !== me) return; V.rows = []; V.err = e.status === 404 ? "The index of reports is not built here yet." : "The reports could not be read just now."; draw(); });
  }
  /* every year OSAP's Archive holds, by the entity's own name in quotes (api/news-archive?v=2, Full plan too) */
  function archive(more) {
    var me = V, A = V.arc || (V.arc = { rows: [], next: null, total: 0, err: "" }); if (A.busy) return;
    A.busy = true; A.err = ""; draw();
    token().then(function (a) { return fetch("api/news-archive?v=2&order=newest&q=" + encodeURIComponent('"' + V.e.name.replace(/"/g, " ") + '"') + (more && A.next != null ? "&cursor=" + encodeURIComponent(A.next) : ""), { headers: a ? { authorization: "Bearer " + a } : {}, cache: "no-store" }); })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (r.status !== 200) throw new Error(r.status === 404 ? "The Archive is searched on the OSAP site." : j.error || "The Archive could not be searched just now."); return j; }); })
      .then(function (j) { if (V !== me) return; A.busy = false; A.done = true; A.total = j.total || 0; A.exact = j.exact !== false; A.rows = A.rows.concat(j.results || []); A.next = j.next == null ? null : j.next; draw(); })
      .catch(function (e) { if (V !== me) return; A.busy = false; A.done = true; A.err = e.message || "The Archive could not be searched just now."; draw(); });
  }
  function miller(lat) { var r = Math.max(-89, Math.min(89, lat)) * Math.PI / 180; return 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * r)); }
  function mapHtml() {
    var top = Object.keys(V.ccs).filter(function (c) { return V.ccs[c] > 0; }).sort(function (a, b) { return V.ccs[b] - V.ccs[a]; }), max = top.length ? V.ccs[top[0]] : 0, K = 2000 / (2 * Math.PI), YN = miller(83);
    if (!top.length) return "";
    var dots = top.map(function (c) {
      var w = land(c), p = w && center(w); if (!p) return "";
      return '<circle cx="' + ((p[1] + 180) / 360 * 2000).toFixed(0) + '" cy="' + ((YN - miller(p[0])) * K).toFixed(0) + '" r="' + (9 + 38 * Math.sqrt(V.ccs[c] / max)).toFixed(0) + '"><title>' + esc(cName(c)) + ": " + reports(V.ccs[c]) + "</title></circle>";
    }).join("");
    return '<section class="entb"><h3>Where it is reported</h3><svg class="entmap" viewBox="0 0 2000 980" role="img" aria-label="' + esc("Countries whose news names it most: " + top.slice(0, 5).map(function (c) { return cName(c) + " " + V.ccs[c]; }).join(", ")) + '"><image href="assets/world-watermark.svg" width="2000" height="980"/>' + dots + "</svg>" +
      '<p class="enttop">' + top.slice(0, 6).map(function (c) { return "<span>" + esc(cName(c)) + " <b>" + num(V.ccs[c]) + "</b></span>"; }).join("") + (top.length > 6 ? "<span>and " + (top.length - 6) + " more</span>" : "") + "</p>" +
      '<p class="obs">Circles show the country each report is filed under, not where the entity is.</p></section>';
  }
  /* the middle of the box round these countries falls far from most of their people (Alaska, overseas islands) */
  var MID = { us: [39, -98], ru: [58, 60], fr: [46.5, 2.5], nl: [52.2, 5.3], no: [61, 9], es: [40, -4], pt: [39.5, -8], cl: [-33, -71], ec: [-1.5, -78.5], nz: [-41, 173], ki: [1.4, 173], fj: [-17.8, 178] };
  function center(w) { if (MID[w.id]) return MID[w.id]; if (isFinite(w.lat) && isFinite(w.lon)) return [+w.lat, +w.lon]; var b = w.bounds; return b && b[0] && b[1] ? [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2] : null; }
  function barsHtml() {
    if (!V.last) return "";
    var end = Date.parse(V.last + "T00:00:00Z"), beg = Date.parse(V.first + "T00:00:00Z"), days = [], max = 1, d;
    for (d = beg; d <= end; d += 864e5) { var k = new Date(d).toISOString().slice(0, 10), n = Math.max(0, V.days[k] || 0); days.push([k, n]); if (n > max) max = n; }
    var w = 600 / days.length, peak = days.reduce(function (a, b) { return b[1] > a[1] ? b : a; });
    return '<section class="entb"><h3>When it is reported</h3><svg class="entbars" viewBox="0 0 600 120" preserveAspectRatio="none" role="img" aria-label="' + esc("Reports a day from " + day(V.first) + " to " + day(V.last) + "; most on " + day(peak[0]) + ", " + peak[1]) + '">' +
      days.map(function (x, i) { var h = x[1] ? Math.max(2, 116 * x[1] / max) : 0; return '<rect x="' + (i * w + 1).toFixed(1) + '" y="' + (120 - h).toFixed(1) + '" width="' + Math.max(1, w - 2).toFixed(1) + '" height="' + h.toFixed(1) + '"><title>' + day(x[0]) + ": " + reports(x[1]) + "</title></rect>"; }).join("") +
      '</svg><div class="entax"><span>' + esc(day(V.first)) + "</span><span>" + esc(day(V.last)) + '</span></div><p class="obs">Most in a day: ' + reports(peak[1]) + " on " + esc(day(peak[0])) + " (UTC). The last day is not over.</p></section>";
  }
  function held(link) { return ((W.TSAP && W.TSAP.records) || []).filter(function (r) { return r.url === link; })[0]; }
  function row(title, link, outlet, ccs, date, flags, extra) {
    var u = safeUrl(link), here = cur && cur.r && cur.r.url === link, rec = !here && held(link);
    return '<li class="entr"><a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(title) + ' <span aria-hidden="true">↗</span></a><span class="ents">' + esc(outlet) + (ccs.length ? " · " + esc(ccs.slice(0, 3).map(cName).join(", ")) : "") + " · " + esc(utc(date)) + "</span>" +
      '<span class="entf">' + (here ? '<span class="entt">the report you are reading</span>' : "") + (flags.indexOf("g") >= 0 ? '<span class="entt">State media</span>' : "") + (flags.indexOf("m") >= 0 ? '<span class="entt">Machine translated</span>' : "") + (extra || "") +
      (rec ? '<button type="button" class="entl" data-entrec="' + esc(rec.id) + '">Open in OSAP</button>' : "") + (here ? "" : (window.OSAP_FOLLOW ? window.OSAP_FOLLOW.btn({ u: link, t: title, s: outlet, d: date, c: ccs[0] }) : "")) + "</span></li>";
  }
  function draw() {
    if (!V || !view) return;
    var e = V.e, d = DEC[V.key], mem = members(V.key).slice(1), al = (e.aliases || []).filter(function (n) { return /^[\u0000-\u024f\u1e00-\u1eff\s]+$/.test(n); }), other = (e.aliases || []).length - al.length, A = V.arc;
    var h = '<div class="entpg"><div class="entbar"><button type="button" class="tdpgback" data-entclose>‹ Back to the report</button></div>' +
      '<div class="enthd"><p class="entk">' + esc(KONE[e.kind] || "Entity") + (e.group && e.group !== KONE[e.kind] && !e.own ? " · " + esc(e.group) : "") + (V.sug ? ' <span class="entt">suggested</span>' : e.own ? ' <span class="entt">confirmed by you</span>' : "") + "</p><h1>" + esc(e.name) + "</h1>" +
      (e.office ? '<p class="ento">' + esc(e.office) + "</p>" : "") +
      (al.length || other ? '<details class="entalso"><summary>Other names OSAP matches (' + (e.aliases || []).length + ")</summary><p>" + esc(al.concat((e.aliases || []).filter(function (n) { return al.indexOf(n) < 0; })).join(" · ")) + "</p></details>" : "") +
      (safeUrl(e.src) ? '<p class="obs">On OSAP\'s list from <a href="' + esc(e.src) + '" target="_blank" rel="noopener noreferrer">' + (/wikidata/.test(e.src) ? "Wikidata" : "this source") + "</a>, read " + esc(day(e.read)) + ".</p>" : "") + "</div>";
    if (V.sug) h += '<section class="entb entdec"><p>OSAP suggests this name because of ' + esc(V.sug.why) + '. It is not on OSAP\'s list. Is it an entity?</p><div class="entbtns"><button type="button" class="entgo" data-entcmd="confirm">Yes, confirm it</button><button type="button" class="entno" data-entcmd="reject">Not an entity</button><button type="button" class="entno" data-entsame>Same as another name</button></div></section>';
    if (V.say) h += '<p class="entsay" role="status">' + esc(V.say) + "</p>";
    if (mem.length) h += '<section class="entb"><h3>Merged by you</h3><ul class="entm">' + mem.map(function (k) { return "<li>" + esc(DEC[k].name) + ' <button type="button" class="entl" data-entback="' + esc(k) + '">Take back</button></li>'; }).join("") + "</ul></section>";
    if (V.same) h += sameHtml();
    if (V.rows == null) h += '<p class="obs" role="status">Reading the reports…</p>';
    else if (V.err) h += '<p class="obs">' + esc(V.err) + ' <button type="button" class="entl" data-entagain>Try again</button></p>';
    else if (!V.none) {
      h += '<p class="entsum"><b>' + (V.upto ? "Up to " : "") + reports(V.n) + "</b> " + (V.n === 1 ? "names" : "name") + " it in the headline, " + esc(day(V.first)) + " to " + esc(day(V.last)) + ". Being named is not a finding about it.</p>";
      if (V.n) h += '<div class="entcols">' + barsHtml() + mapHtml() + "</div>";
      h += "<h3>Reports naming it, newest first</h3>" + (V.rows.length ? '<ol class="entrs">' + V.rows.slice(0, V.shown).map(function (r) { return row(r[2], r[4], r[3], r[0].split(",").filter(Boolean), r[1], r[5] || ""); }).join("") + "</ol>" : '<p class="obs">No headline of the last 30 days names it. This report names it in its text.</p>') +
        (V.rows.length > V.shown ? '<button type="button" class="entmore" data-entmore>Show more (' + Math.min(V.shown, V.rows.length) + " of " + num(V.rows.length) + ")</button>" : V.cut ? '<p class="obs">These are the newest ' + num(V.rows.length) + ". The Archive below holds the older ones.</p>" : "") +
        (V.built ? '<p class="obs">Index built ' + esc(utc(V.built)) + ", again every hour.</p>" : "");
    }
    h += '<section class="entarc"><h3>Every year in the Archive</h3>';
    if (!A) h += '<p class="obs">Reports since April 2013 whose headline has the words "' + esc(e.name) + '".</p><button type="button" class="entmore" data-entarc>Search every year</button>';
    else {
      if (A.err) h += '<p class="obs">' + esc(A.err) + "</p>";
      else if (A.done) h += '<p class="entsum"><b>' + (A.exact ? "" : "About ") + reports(A.total) + "</b> since April 2013 with the words \"" + esc(e.name) + "\". The last day or two may not be in the Archive yet.</p>";
      if (A.rows.length) h += '<ol class="entrs">' + A.rows.map(function (x) { return row(x.title, x.link, x.outlet, x.cc || [], x.date, x.flags || "", (x.via && safeUrl(x.via.url) ? '<a class="entt" href="' + esc(x.via.url) + '" target="_blank" rel="noopener noreferrer">Link list: ' + esc(x.via.name) + "</a>" : "") + (safeUrl(x.wayback) ? '<a class="entt" href="' + esc(x.wayback) + '" target="_blank" rel="noopener noreferrer">Archived copy</a>' : "")); }).join("") + "</ol>";
      if (A.busy) h += '<p class="obs" role="status">Searching the Archive…</p>'; else if (A.next != null) h += '<button type="button" class="entmore" data-entarc="more">Show more</button>';
    }
    h += "</section>";
    if (!V.sug) h += '<section class="entb entyou"><h3>Your decisions</h3><p class="obs">These change only what your account sees. Each is kept with its reason and time.</p><div class="entbtns">' + (V.same ? "" : '<button type="button" class="entno" data-entsame>Same as another name</button>') +
      (d && d.status !== "none" ? '<button type="button" class="entno" data-entback="' + esc(V.key) + '">Take back: ' + esc(d.status === "confirmed" ? "confirmed" : d.status) + "</button>" : "") + '<button type="button" class="entno" data-entlog>Show my decision record</button></div>' + logHtml() + "</section>";
    /* drawing again keeps the reader's place: the same button or field has the focus afterwards */
    var f = view.contains(D.activeElement) ? D.activeElement : null, at = f && Array.prototype.filter.call(f.attributes, function (x) { return /^data-ent/.test(x.name) || x.name === "name"; })[0];
    view.innerHTML = h + "</div>";
    if (f) { var g = at && Array.prototype.filter.call(view.querySelectorAll("[" + at.name + "]"), function (x) { return x.getAttribute(at.name) === at.value; })[0] || view.querySelector("[data-entclose]"); try { g.focus({ preventScroll: true }); if (g.setSelectionRange && g.value) g.setSelectionRange(g.value.length, g.value.length); } catch (err) {} }
  }
  function logHtml() {
    if (!V.log) return "";
    if (V.log.err) return '<p class="obs">' + esc(V.log.err) + "</p>";
    if (!V.log.rows) return '<p class="obs" role="status">Reading…</p>';
    if (!V.log.rows.length) return '<p class="obs">You have made no decisions about names yet.</p>';
    var W2 = { confirm: "Confirmed", reject: "Marked as not an entity", merge: "Merged", revert: "Took back the decision on" };
    return '<ul class="entm">' + V.log.rows.map(function (r) { return "<li>" + esc(W2[r.action] || r.action) + " <b>" + esc(r.name) + "</b>" + (r.into ? " into " + esc(info(r.into).name) : "") + (r.reason ? ": " + esc(r.reason) : "") + ' <span class="ents">' + esc(utc(r.at)) + "</span></li>"; }).join("") + "</ul>";
  }
  function matches() {
    var q = L.fold(V.q).toLowerCase().trim(), out = []; if (q.length < 2) return out;
    M.byId.forEach(function (e) {
      if (e.id === V.key || canon(e.id) !== e.id) return;
      var a = [e.name].concat(e.aliases || []).map(function (n) { return L.fold(n).toLowerCase(); }), s = a[0].indexOf(q) === 0 ? 0 : a[0].indexOf(q) > 0 ? 1 : a.some(function (n) { return n.indexOf(q) === 0; }) ? 2 : 9;
      if (s < 9) out.push([s, -(count(e.id) || 0), e]);
    });
    out.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    return out.slice(0, 6).map(function (x) { return x[2]; });
  }
  function pickHtml() { return matches().map(function (e) { return '<button type="button" class="entc" data-entpick="' + esc(e.id) + '"><span class="entn">' + esc(e.name) + '</span><span class="entx">' + esc(KONE[e.kind] || "") + "</span></button>"; }).join("") || (V.q.trim().length > 1 ? '<span class="obs">Nothing on the list has that name.</span>' : ""); }
  function sameHtml() {
    return '<form class="entb entsame" data-entform><h3>Same as another name</h3><p class="obs">Reports naming "' + esc(V.e.name) + '" will be shown with the name you pick. OSAP never does this itself, and you can take it back.</p>' +
      (V.pick ? '<p>"' + esc(V.e.name) + '" is the same as <b>' + esc(V.pick.name) + '</b> <button type="button" class="entl" data-entunpick>Change</button></p><label>Why are they the same?<textarea name="reason" maxlength="500" rows="2" required>' + esc(V.why || "") + '</textarea></label><div class="entbtns"><button type="submit" class="entgo">Merge them</button><button type="button" class="entno" data-entcancel>Cancel</button></div>'
        : '<label>Find the name<input type="search" name="q" autocomplete="off" maxlength="80" value="' + esc(V.q) + '"></label><div class="entcs" data-entpicks>' + pickHtml() + '</div><div class="entbtns"><button type="button" class="entno" data-entcancel>Cancel</button></div>') + "</form>";
  }
  function redo() { if (cur && cur.r && C) { cur.found = read(cur.r, cur.cc); panel(); } }
  /* one decision: saved on the server first, then shown. A failure changes nothing here and says so. */
  function decide(body, done) {
    var me = V, b = view ? view.querySelectorAll(".entbtns button,[data-entback]") : []; Array.prototype.forEach.call(b, function (x) { x.disabled = true; });
    body.op = op();
    return api(body).then(function (j) { setDec(j); redo(); if (done) done(); }, function (e) {
      var m = e.said ? e.message : e.status === 404 ? "Decisions are saved on the OSAP site." : "That could not be saved. Nothing changed. Try again.";
      if (V && V === me) { V.say = m; draw(); } else if (cur && cur.el.isConnected) { var p = D.createElement("p"); p.className = "obs"; p.setAttribute("role", "status"); p.textContent = m; cur.el.appendChild(p); }
    });
  }
  function ref(e) { return e.own ? { kind: e.kind, name: e.name } : { id: e.id, name: e.name, kind: e.kind }; }
  function submit(ev) {
    ev.preventDefault(); if (!V || !V.pick) return;
    var why = ev.target.elements.reason.value.trim(), into = V.pick; if (!why) return;
    decide({ cmd: "merge", target: ref(V.e), into: ref(into), reason: why }, function () { var n = V.e.name; open(into.id); V.say = '"' + n + '" is now shown with ' + into.name + "."; draw(); });
  }
  function input(ev) { if (V && ev.target.name === "reason") V.why = ev.target.value; if (!V || ev.target.name !== "q") return; V.q = ev.target.value; var b = view.querySelector("[data-entpicks]"); if (b) b.innerHTML = pickHtml(); }
  function click(ev) {
    var b = ev.target.closest && ev.target.closest("button"); if (!b || !V) return;
    var a = function (n) { return b.hasAttribute(n); }, k;
    if (a("data-entclose")) close();
    else if (a("data-entmore")) { V.shown += PAGE; draw(); }
    else if (a("data-entagain")) { V.err = ""; V.rows = null; draw(); gather(); }
    else if (a("data-entarc")) archive(b.getAttribute("data-entarc") === "more");
    else if (a("data-entsame")) { V.same = true; V.pick = null; V.say = ""; draw(); var i = view.querySelector(".entsame input"); if (i) i.focus(); }
    else if (a("data-entcancel")) { V.same = false; V.pick = null; draw(); }
    else if (a("data-entunpick")) { V.pick = null; draw(); }
    else if (a("data-entpick")) { V.pick = M.byId.get(b.getAttribute("data-entpick")); draw(); var t = view.querySelector(".entsame textarea"); if (t) t.focus(); }
    else if (a("data-entrec")) { k = b.getAttribute("data-entrec"); close(); var pg = D.getElementById("td-page"); if (pg) { pg.setAttribute("data-rec", k); pg.removeAttribute("data-recu"); var tp = pg.querySelector(".tdpgtop"); if (tp) { tp.innerHTML = ""; tp.hidden = true; } pg.scrollTop = 0; } W.TSAP.select(k, undefined, "td-rp"); }
    else if (a("data-entcmd")) { var cmd = b.getAttribute("data-entcmd"), key = V.key; decide({ cmd: cmd, target: ref(V.e) }, function () { if (cmd === "reject") close(); else { open(key); V.say = "Confirmed. OSAP will list it in every report that names it, on your account."; draw(); } }); }
    else if (a("data-entback")) { k = b.getAttribute("data-entback"); var e = info(k), key2 = V.key; decide({ cmd: "revert", target: ref(e) }, function () { if (k === key2) close(); else { open(key2); V.say = "Taken back."; draw(); } }); }
    else if (a("data-entlog")) { var me = V; V.log = {}; draw(); api("log").then(function (j) { if (V === me) { V.log = { rows: j.log || [] }; draw(); } }, function () { if (V === me) { V.log = { err: "Your decision record could not be read just now." }; draw(); } }); }
  }
  D.addEventListener("click", function (ev) {
    var t = ev.target, b = t.closest && t.closest("[data-named] button"); if (!b || !cur) return;
    if (b.hasAttribute("data-ent")) open(b.getAttribute("data-ent"));
    else if (b.hasAttribute("data-entplans")) { if (T() && T().open) T().open(); }
    else if (b.hasAttribute("data-entretry")) fill(cur.el, cur.r, cur.cc);
    else if (b.hasAttribute("data-entback")) decide({ cmd: "revert", target: ref(info(b.getAttribute("data-entback"))) });
  });
  /* Escape closes this view first, before the report page under it (assets/osap-today.js) */
  W.addEventListener("keydown", function (e) {
    if (!view || view.hidden) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); if (V.same) { V.same = false; draw(); } else close(); return; }
    if (e.key === "Tab") { var f = view.querySelectorAll("button:not([disabled]),a[href],input,textarea,summary"), a = f[0], z = f[f.length - 1]; if (!f.length) return;
      if (!view.contains(D.activeElement)) { e.preventDefault(); a.focus(); } else if (e.shiftKey && D.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && D.activeElement === z) { e.preventDefault(); a.focus(); } }
  }, true);
  /* a plan bought or signed into while a report is open */
  W.addEventListener("osap-plan", function () { catP = null; IDX = null; shards = {}; DEC = {}; decOn = false; if (cur && cur.el.isConnected) fill(cur.el, cur.r, cur.cc); });

  var CSS = ".entp{margin:16px 0;padding:12px 14px;border:1px solid var(--line);border-radius:10px;background:var(--surface)}.entp .pkgh{margin-top:0}.entg h5{margin:10px 0 6px;font-size:12px;font-weight:600;color:var(--muted)}" +
    ".entcs{display:flex;flex-wrap:wrap;gap:6px}.entc{display:inline-flex;align-items:baseline;gap:6px;max-width:100%;min-height:40px;padding:6px 12px;font:inherit;font-size:14px;text-align:left;border:1px solid var(--line);border-radius:8px;background:var(--surface2);color:var(--ink);cursor:pointer;align-items:center}" +
    ".entc:hover{border-color:var(--accent)}.entn{font-weight:600;overflow-wrap:anywhere}.entx{font-size:12px;color:var(--muted);white-space:nowrap}.entsug{border-style:dashed;background:transparent}" +
    ".entt{display:inline-block;padding:1px 6px;border:1px solid var(--line);border-radius:4px;font-size:11.5px;font-weight:400;color:var(--muted);text-decoration:none;white-space:nowrap}.entplan{display:inline-block;padding:0 6px;border-radius:4px;background:var(--accent);color:var(--on-accent);font-size:11px}" +
    ".entl{font:inherit;color:var(--accent);background:none;border:0;padding:6px 2px;cursor:pointer;text-decoration:underline}" +
    "html.ent-on body{overflow:hidden}#ent-view{position:fixed;inset:0;z-index:5650;overflow:auto;background:var(--surface);color:var(--ink);font-size:14px;line-height:1.45;-webkit-overflow-scrolling:touch}#ent-view[hidden]{display:none}" +
    ".entpg{max-width:860px;margin:0 auto;padding:max(0px,env(safe-area-inset-top)) 16px calc(40px + env(safe-area-inset-bottom))}.entbar{position:sticky;top:0;z-index:2;padding:10px 0;background:var(--surface);border-bottom:1px solid var(--line)}" +
    ".entbar .tdpgback{min-height:40px;padding:6px 14px;font:inherit;font-size:14px;font-weight:600;border:1px solid var(--accent);border-radius:20px;background:var(--surface);color:var(--accent);cursor:pointer}" +
    "#ent-view h1{font-size:28px;line-height:1.2;margin:2px 0 4px;overflow-wrap:anywhere}#ent-view h3{font-size:15px;margin:18px 0 8px}#ent-view .entb h3{margin-top:0}.entk{margin:16px 0 0;font-size:13px;color:var(--muted)}.ento{margin:0 0 4px;font-size:15px}.entalso{font-size:13px;color:var(--muted)}.entalso summary{min-height:32px;cursor:pointer}.entalso p{margin:0 0 8px;overflow-wrap:anywhere}" +
    ".entb{margin:14px 0;padding:12px 14px;border:1px solid var(--line);border-radius:10px;background:var(--surface)}.entcols{display:grid;grid-template-columns:1fr 1fr;gap:14px;align-items:start}.entcols .entb{margin:8px 0;min-width:0}.entsum{font-size:15px;margin:16px 0 4px}" +
    ".entbars{display:block;width:100%;height:130px;border-bottom:1px solid var(--line)}.entbars rect{fill:var(--accent)}.entax{display:flex;justify-content:space-between;font-size:12px;color:var(--muted)}.entmap{display:block;width:100%;height:auto;border-radius:6px;background:var(--surface2)}.entmap image{opacity:.45}.entmap circle{fill:var(--warn);fill-opacity:.6;stroke:var(--ink);stroke-width:4}" +
    ".enttop{display:flex;flex-wrap:wrap;gap:2px 12px;margin:8px 0 2px;font-size:13px}.entrs{list-style:none;margin:0;padding:0}.entr{display:flex;flex-direction:column;gap:3px;padding:10px 0;border-top:1px solid var(--line-soft)}.entr>a{font-size:15px;font-weight:600;color:var(--ink);text-decoration:none;overflow-wrap:anywhere}.entr>a:hover{text-decoration:underline}" +
    ".ents{font-size:12.5px;color:var(--muted)}.entf{display:flex;flex-wrap:wrap;align-items:center;gap:6px}.entmore,.entgo,.entno{min-height:42px;padding:8px 16px;font:inherit;font-weight:600;border-radius:8px;border:1px solid var(--accent);background:var(--surface);color:var(--accent);cursor:pointer}.entgo{background:var(--accent);color:var(--on-accent)}.entno{border-color:var(--line);color:var(--ink)}.entbtns button:disabled{opacity:.55}" +
    ".entbtns{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.entdec p,.entsame p{margin:0}.entsame label{display:block;margin:10px 0;font-weight:600}.entsame input,.entsame textarea{display:block;box-sizing:border-box;width:100%;margin-top:4px;padding:8px 12px;min-height:44px;font:inherit;font-size:16px;font-weight:400;border:1px solid var(--line);border-radius:8px;background:var(--surface2);color:var(--ink)}" +
    ".entsay{padding:10px 14px;border-radius:8px;background:var(--accent-soft)}.entm{margin:0;padding-left:18px}.entm li{margin:4px 0}.entarc{margin-top:26px;border-top:1px solid var(--line)}@media (max-width:680px){.entcols{grid-template-columns:1fr;gap:0}#ent-view h1{font-size:23px}.entpg{padding-left:12px;padding-right:12px}}";
  var st = D.createElement("style"); st.textContent = CSS; D.head.appendChild(st);
  W.OSAP_ENTITIES = { fill: fill, open: open, close: close, isOpen: function () { return !!view && !view.hidden; } };
})();
