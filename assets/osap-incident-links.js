/* AXIOM OSAP · Claims and incident records (window.OSAP_INCLINKS). Shown inside a claim ledger (assets/osap-ledger.js, section
   "Incident records it may describe") and on the Iran war tab (assets/osap-cf-iran.js, "Shipping incident records").
   Reads three files, fetched only when one of those opens:
     data/live/incidents/maritime.js  window.OSAP_INCIDENTS   the incident registry (tools/incident_registry.mjs): each source's own account
     data/live/incidents/links.js     window.OSAP_CLAIM_LINKS the analyst's decisions in force (tools/claim_links.mjs)
     assets/osap-incident-match.js    window.OSAP_INCIDENT_MATCH the fixed proposal rules (imatch-v1)
   A proposal is the rules' suggestion and is labelled so. Only the analyst links: "Same incident" or "Not the same" opens a
   prefilled GitHub issue ("OSAP claim link decision: ..."), which the owner gives a reason and submits; the job records it
   (tools/claim_link_lib.mjs) and the link shows here within minutes. Nothing on this page links, merges or approves anything by
   itself, and no AI takes part. A link never makes the claim true, never settles how it happened (a mine or a projectile), and
   never names a ship that neither source names. No AIS ship track is ever shown or joined here.
   API: { load(done), ready(), html(cc, ledger, open), forIncidents(cc, ledgers), incidentsHtml(conflict countries, opts), _t } */
(function () {
  "use strict";
  var W = window, D = document, REPO = "https://github.com/01shane89-jpg/AXIOM-APSAP", TITLE = "OSAP claim link decision:", SENTK = "osap-cil-sent";
  var state = 0, cbs = [], SHIPWORD = /\b(ships?|tankers?|supertankers?|vessels?|carriers?|freighters?|boats?|mines?|naval|maritime|strait|hormuz|shipping|cargo|lpg|lng|dhows?)\b/i;
  var WORD = { link_incident: "Same incident", reject_incident_link: "Not the same", unlink_incident: "Take back" };
  var CSS = ".cil-c{margin:.35rem 0 .7rem;padding:.4rem .55rem;border-left:3px solid var(--line,#c9d2dc);background:var(--surface2,rgba(127,127,127,.06));border-radius:4px}" +
    ".cil-c .cil-h{font-weight:600}.cil-p{margin:.3rem 0 0;font-size:.92em}.cil-p button{margin:.2rem .35rem 0 0}.cil-tag{display:inline-block;font-size:.78em;padding:0 .4em;border-radius:3px;margin-right:.35em;" +
    "background:#E8EEF5;color:#1D3E5E}.cil-tag.ok{background:#E3F1E8;color:#1F6B3A}.cil-tag.no{background:#F3E6E4;color:#7A2B21}.cil-tag.ml{background:#FFF3DA;color:#6B4A00}.cil-s{display:block;color:var(--muted,#5b6773);font-size:.9em}" +
    ".cil-b{font:inherit;font-size:.9em;padding:.15rem .6rem;border:1px solid var(--line,#c9d2dc);border-radius:4px;background:var(--surface,#fff);color:inherit;cursor:pointer}" +
    ".cil-rec summary{cursor:pointer}.cil-rec p{margin:.25rem 0;font-size:.9em}.cil-inc{list-style:none;padding:0;margin:0}.cil-inc>li{padding:.45rem 0;border-bottom:1px solid var(--line,#e2e6ea)}";

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function when(t) { var X = W.OSAP_TIME, s = String(t || ""), ms = Date.parse(s.slice(0, 16).replace(" ", "T") + (s.length <= 10 ? "T00:00Z" : "Z")); return isFinite(ms) && X && X.dualT ? X.dualT(ms, { date: true }) : s.replace("T", " ") + (s.length > 10 ? "Z" : ""); }
  function hrs(h) { var a = Math.abs(h); return (a < 1 ? "under an hour" : Math.round(a) + " h") + (h >= 0 ? " after the record's time" : " before the record's time"); }
  function css() { if (!D.getElementById("cil-css")) { var s = D.createElement("style"); s.id = "cil-css"; s.textContent = CSS; D.head.appendChild(s); } }
  function script(src) { return new Promise(function (ok) { var s = D.createElement("script"); s.src = src; s.async = true; s.onload = s.onerror = function () { s.remove(); ok(); }; D.head.appendChild(s); }); }

  /* ---------- files ---------- */
  function ready() { return state === 2 && !!(W.OSAP_INCIDENT_MATCH && W.OSAP_INCIDENTS); }
  function load(done) {
    if (state === 2) { if (done) done(); return; }
    if (done) cbs.push(done);
    if (state === 1) return;
    state = 1;
    var m = Math.floor(Date.now() / 6e5);
    Promise.all([W.OSAP_INCIDENT_MATCH ? null : script("assets/osap-incident-match.js"), script("data/live/incidents/maritime.js?m=" + m), script("data/live/incidents/links.js?m=" + m)])
      .then(function () { state = 2; var l = cbs; cbs = []; l.forEach(function (f) { try { f(); } catch (e) {} }); });
  }
  function reloadLinks() { return script("data/live/incidents/links.js?m=" + Date.now()).then(function () { D.dispatchEvent(new CustomEvent("osap-inclinks")); }); }
  function incidents() { var R = W.OSAP_INCIDENTS; return R && Array.isArray(R.incidents) ? R.incidents : []; }
  function incById(id) { return incidents().filter(function (r) { return r.id === id; })[0] || null; }
  function decided(link) { var L = W.OSAP_CLAIM_LINKS; return (L && L.by && L.by[link]) || []; }
  function sent() { try { var o = JSON.parse(localStorage.getItem(SENTK) || "{}"); return o && typeof o === "object" ? o : {}; } catch (e) { return {}; } }

  /* ---------- pure: one ledger's claims with their proposals and decisions (tests/incident_links_smoke.mjs) ---------- */
  /* Returns [{ i, row, links: [{ inc, d }], props: [proposal] }] for the rows with a link or a proposal, rows in ledger order. */
  function claimsOf(l) {
    var M = W.OSAP_INCIDENT_MATCH, I = incidents(), out = [];
    if (!M || !l) return out;
    (l.rows || []).forEach(function (row, i) {
      var link = row[4], ds = decided(link), done = {}, links = [];
      ds.forEach(function (d) { done[d.inc] = d; if (d.s === "same_incident") { var r = incById(d.inc); links.push({ inc: r, id: d.inc, d: d }); } });
      var props = M.propose(row, I).filter(function (p) { return !done[p.inc.id]; });
      if (links.length || props.length) out.push({ i: i, row: row, links: links, props: props });
    });
    return out;
  }
  /* For the Iran tab: incident id -> { linked: [{ cc, ledger, row }], proposed: [{ cc, ledger, row, p }] } over the given ledgers. */
  function forIncidents(cc, ledgers) {
    var by = {};
    (ledgers || []).forEach(function (l) {
      claimsOf(l).forEach(function (c) {
        c.links.forEach(function (x) { var o = by[x.id] || (by[x.id] = { linked: [], proposed: [] }); o.linked.push({ cc: cc, ledger: l.id, row: c.row }); });
        c.props.forEach(function (p) { var o = by[p.inc.id] || (by[p.inc.id] = { linked: [], proposed: [] }); o.proposed.push({ cc: cc, ledger: l.id, row: c.row, p: p }); });
      });
    });
    return by;
  }

  /* ---------- html ---------- */
  function incLine(r) {
    if (!r) return "an incident record no longer on file";
    var t = r.at_basis === "incident" ? when(r.at) + (r.listed && r.listed !== r.at ? " (filed " + when(r.listed) + ")" : "") : when(r.at) + (r.late ? " (as listed; filed late)" : "");
    return "<b>" + esc(r.ref || r.id) + "</b> · " + esc(t) + " · " + esc(r.where || "position given") + " · " + esc(r.class || "incident") + (r.vessel && r.vessel.type ? ", " + esc(r.vessel.type) : "") +
      (r.vessel && r.vessel.name ? ", " + esc(r.vessel.name) + " (named by the source)" : "");
  }
  function recHtml(r) {
    if (!r) return "";
    return '<details class="cil-rec"><summary>The record, as ' + esc(r.source || r.src) + " gives it</summary><p>" + esc(r.text) + "</p><p class=\"cil-s\">Position " + (+r.lat).toFixed(3) + ", " + (+r.lon).toFixed(3) +
      " as the source gives it. " + esc(r.vessel && r.vessel.name ? "Ship named by the source." : "The source names no ship.") + " " + (safeUrl(r.link) ? '<a href="' + esc(r.link) + '" target="_blank" rel="noopener noreferrer">Source</a>. ' : "") +
      esc(r.lic || "") + (r.nc ? " (non-commercial)" : "") + ' <span title="SHA-256 of the record as OSAP holds it">Record ' + esc(String(r.fp || "").slice(0, 12)) + "…</span></p></details>";
  }
  /* only the owner links: everyone else reads the proposals and the links made, with no controls */
  function mine() { return !!(W.OSAP_TIER && W.OSAP_TIER.owner && W.OSAP_TIER.owner()); }
  function propHtml(cc, l, c, p) {
    var k = cc + ":" + l.id + ":" + c.row[4] + ":" + p.inc.id, isSent = sent()[k];
    var why = [hrs(p.hours), p.unlocated ? "the claim names no place" : "place: " + esc(p.place) + ", " + p.km + " km from the record's position",
      p.type === "agree" ? "ship type agrees" : p.type === "one side" ? "only one side names a ship type" : "neither names a ship type"].join(" · ");
    return '<div class="cil-p"><span class="cil-tag ml">Machine proposal</span>' + incLine(p.inc) + '<span class="cil-s">' + why + (p.hints.length ? "<br>" + esc(p.hints.join(" · ")) : "") + "</span>" +
      recHtml(p.inc) + (!mine() ? "" : isSent ? '<span class="cil-tag">Decision sent</span>' :
        '<button type="button" class="ldbtn" data-cil="link_incident" data-cc="' + esc(cc) + '" data-ldg="' + esc(l.id) + '" data-row="' + c.i + '" data-inc="' + esc(p.inc.id) + '" title="This claim and this record are about one incident. Opens a GitHub issue to add your reason and submit">Same incident</button>' +
        '<button type="button" class="ldbtn" data-cil="reject_incident_link" data-cc="' + esc(cc) + '" data-ldg="' + esc(l.id) + '" data-row="' + c.i + '" data-inc="' + esc(p.inc.id) + '" title="Not the same incident. Opens a GitHub issue; the proposal is not shown again">Not the same</button>') + "</div>";
  }
  function claimHtml(cc, l, c) {
    var r = c.row, u = safeUrl(r[4]);
    return '<div class="cil-c"><span class="cil-h">' + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(r[5]) + "</a>" : esc(r[5])) + "</span>" +
      '<span class="cil-s">' + esc(r[0]) + (r[1] === "state" ? " (state media: a claim)" : "") + " · " + esc(when(r[3])) + (r[6] ? " · machine translated" : "") + "</span>" +
      c.links.map(function (x) {
        return '<div class="cil-p"><span class="cil-tag ok">Linked by the analyst</span>' + incLine(x.inc) + (x.d.r ? '<span class="cil-s">Reason: ' + esc(x.d.r) + "</span>" : "") + recHtml(x.inc) +
          (mine() ? '<button type="button" class="ldbtn" data-cil="unlink_incident" data-cc="' + esc(cc) + '" data-ldg="' + esc(l.id) + '" data-row="' + c.i + '" data-inc="' + esc(x.id) + '" title="Take this link back. Opens a GitHub issue to add your reason and submit">Take back</button>' : "") + "</div>";
      }).join("") + c.props.map(function (p) { return propHtml(cc, l, c, p); }).join("") + "</div>";
  }
  /* the ledger's section; "" when no claim in it is about shipping or nothing is proposed or linked */
  function html(cc, l, open) {
    if (!ready() || !l || !(l.rows || []).some(function (r) { return SHIPWORD.test(String(r[5] || "")); })) return "";
    css();
    var C = claimsOf(l), nl = C.reduce(function (n, c) { return n + c.links.length; }, 0), np = C.reduce(function (n, c) { return n + c.props.length; }, 0);
    var R = W.OSAP_INCIDENTS, show = open === "inc" ? C : C.slice(0, 6);
    var note = "Records from the shipping-incident lists OSAP reads (" + esc((R.sources || []).map(function (s) { return s.name; }).join(", ")) + "), as each source gives them. " +
      "A <b>machine proposal</b> pairs a claim with a record close in time whose place and ship type do not rule it out (fixed rules " + esc(W.OSAP_INCIDENT_MATCH.RULES) + ", not AI and not an analyst). " +
      "Only the analyst links them. <b>A link says both are about one incident. It does not make the claim true</b>, and how it happened stays as each side says. No ship is named that neither source names.";
    var inner = C.length ? C.map(function (c) { return claimHtml(cc, l, c); }).join("") + (C.length > show.length ? '<button type="button" class="ldbtn" data-ldall="inc">Show all ' + C.length + " claims</button>" : "")
      : "<p>No incident record is close enough in time and place to any claim kept in this ledger. That does not mean no incident happened: the lists cover only what was reported to them.</p>";
    inner += '<p class="ldo">' + esc((R.sources || []).filter(function (s) { return s.src === "ukmto"; }).map(function (s) { return s.lic; })[0] || "") + ". Registry built " + esc(when(String(R.asof || "").replace(" ", "T"))) + ".</p>";
    return "<section><h3>Incident records it may describe" + '<span class="ldn">' + esc(nl + " linked, " + np + " proposed") + "</span></h3>" + '<p class="ldo">' + note + "</p>" + inner + "</section>";
  }

  /* The Iran tab's list: records in these countries' waters, newest first, with the claims linked to each and the number proposed.
     opts: { days (30), inP (period filter), byInc (forIncidents result), cc (ledger country for the open button), max (25) } */
  function none(o) { o.topic = "Incident records"; o.file = "data/live/incidents/maritime.js"; o.maxMin = 720; return W.OSAP_EMPTY ? W.OSAP_EMPTY.why(o) : ""; }
  function incidentsHtml(ccs, opts) {
    /* the file was asked for and did not come: say so, not "Loading" for ever */
    if (!ready()) return state === 2 ? none({ src: [{ name: "The incident records", ok: false }] }) : "<p>Loading incident records…</p>";
    css();
    opts = opts || {};
    var by = opts.byInc || {}, cut = Date.now() - (opts.days || 30) * 864e5, R = W.OSAP_INCIDENTS;
    var list = incidents().filter(function (r) { return (r.ccs || []).some(function (c) { return ccs.indexOf(c) >= 0; }) && Date.parse(String(r.at).slice(0, 16) + (r.at.length <= 10 ? "T00:00Z" : "Z")) >= cut && (!opts.inP || opts.inP(r.at)); });
    var shown = list.slice(0, opts.max || 25);
    var h = '<ul class="cil-inc">' + shown.map(function (r) {
      var b = by[r.id] || { linked: [], proposed: [] };
      return "<li>" + incLine(r) + recHtml(r) + (b.linked.length ? '<div class="cil-p"><span class="cil-tag ok">Claims linked by the analyst</span>' +
        b.linked.map(function (x) { return '<span class="cil-s">' + esc(x.row[5]) + " · " + esc(x.row[0]) + " · " + esc(when(x.row[3])) + "</span>"; }).join("") + "</div>" : "") +
        (b.proposed.length ? '<div class="cil-p"><span class="cil-tag ml">' + b.proposed.length + " claim" + (b.proposed.length > 1 ? "s" : "") + " proposed</span> " +
          '<button type="button" class="ldbtn cil-b" data-cilopen="' + esc(b.proposed[0].cc + ":" + b.proposed[0].ledger) + '">' + (mine() ? "Review" : "See it") + ' in the claim ledger</button></div>' : "") + "</li>";
    }).join("") + "</ul>";
    /* each reporting list says whether its last read worked, so one that failed is named */
    if (!list.length) h = none({ what: "incident record in these waters in the last " + (opts.days || 30) + " days", src: (R.lists || []).length ? R.lists.map(function (l) { return { name: l.source, ok: l.ok, asof: R.lists_asof || R.asof }; }) : [{ name: "The incident records", asof: R.asof }] });
    else { var miss = (R.lists || []).filter(function (l) { return l.ok === false; }).map(function (l) { return l.source; }); if (miss.length) h += '<p class="cfi-note"><small>Not read on the last try, so newer records may be missing: ' + esc(miss.join(", ")) + ".</small></p>"; }
    return h + '<p class="cfi-note"><small>' + list.length + " record" + (list.length === 1 ? "" : "s") + (list.length > shown.length ? ", newest " + shown.length + " shown" : "") +
      ". Each is the source's own account, not verified by OSAP. Claims are linked only by the analyst, in the claim ledger. " + esc((R.sources || []).filter(function (s) { return s.src === "ukmto"; }).map(function (s) { return s.lic; })[0] || "") + ".</small></p>";
  }

  /* ---------- decisions: a prefilled issue the owner submits (tools/claim_link_lib.mjs) ---------- */
  function decide(act, cc, ledgerId, rowIx, incId) {
    var Q = W.OSAP_LEDGERQ, l = Q && Q.find(cc, ledgerId), row = l && l.rows[rowIx], r = incById(incId);
    if (!row || !r) return;
    /* the headline is a source's text: no backticks or line breaks, so it can never open a second decision block or a Reason line */
    var head = String(row[5] || "").replace(/[`\r\n\u2028\u2029]+/g, " ").slice(0, 300);
    row = row.slice(); row[5] = head;
    var block = { osap_decision: 1, action: act, cc: cc, ledger: ledgerId, claim: row[4], incident: { id: r.id, fp: r.fp } };
    var what = (act === "link_incident" ? "The claim “" + row[5] + "” (" + row[0] + ", " + row[3] + "Z) and " + r.ref + " are about one incident. The claim stays a claim: how it happened and who did it stay as each source gives them."
      : act === "reject_incident_link" ? "The claim “" + row[5] + "” is not about the incident in " + r.ref + "."
      : "Take back the earlier decision about the claim “" + row[5] + "” and " + r.ref + ".") +
      "\n\n" + r.ref + ": " + r.at + (r.at_basis === "incident" ? " (incident time the record gives)" : " (as listed)") + ", " + (r.where || "") + ", " + (r.class || "") + (r.vessel && r.vessel.type ? ", " + r.vessel.type : "") + ".";
    var body = "Reason: \n\nWrite why on the Reason line above" + (act === "link_incident" ? " (a link needs one)" : "") + ", then press Submit. OSAP records this decision within a few minutes, then answers and closes this issue. " +
      "Only issues opened by the app's owner count; anyone else's are ignored.\n\nWhat this decides: " + what + "\n\n```json\n" + JSON.stringify(block, null, 1) + "\n```\n";
    W.open(REPO + "/issues/new?title=" + encodeURIComponent((TITLE + " " + WORD[act] + " " + r.ref + ": " + row[5]).slice(0, 120)) + "&body=" + encodeURIComponent(body), "_blank", "noopener,noreferrer");
    try { var s0 = sent(), now = Date.now(); Object.keys(s0).forEach(function (q) { if (now - s0[q] > 864e5) delete s0[q]; }); s0[cc + ":" + ledgerId + ":" + row[4] + ":" + r.id] = now; localStorage.setItem(SENTK, JSON.stringify(s0)); } catch (x) {}
    D.dispatchEvent(new CustomEvent("osap-inclinks"));
    setTimeout(reloadLinks, 120000);
  }
  D.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-cil],[data-cilopen]"); if (!b) return;
    if (b.hasAttribute("data-cilopen")) { var m = String(b.getAttribute("data-cilopen")).split(":"); if (W.OSAP_LEDGERQ && m.length === 2) W.OSAP_LEDGERQ.open(m[0], m[1]); return; }
    decide(b.getAttribute("data-cil"), b.getAttribute("data-cc"), b.getAttribute("data-ldg"), +b.getAttribute("data-row"), b.getAttribute("data-inc"));
  });
  W.OSAP_INCLINKS = { load: load, ready: ready, html: html, forIncidents: forIncidents, incidentsHtml: incidentsHtml, SHIPWORD: SHIPWORD, _t: { claimsOf: claimsOf, decide: decide } };
})();
