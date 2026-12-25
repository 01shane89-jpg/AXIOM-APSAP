/* AXIOM OSAP: commissioned reports (owner 2026-12-17: "a checkout that allows the buyer to put in PIRs and submit for review and
   acceptance"). Settings > Commission a report, or a link with ?report=request (the company site's research page points here).
   - The buyer writes one claim, up to 5 questions (PIRs) with the decision each supports, area, period and deadline, ticks the
     limits and the report terms, and sends it. Nothing is charged then: Axiom reviews it first.
   - The buyer's requests show their status, the notes Axiom wrote to them, and once accepted the Stripe invoice to pay.
   - The owner's account also sees every request with its flags and decision record, and decides: ask for more, decline, accept
     (which sends the invoice), mark delivered, cancel.
   Held until the ethics reply: the server refuses buyers then (netlify/functions/osap-report-requests.mjs), and this window says
   so with the Send button off. A draft is kept on this device only. Only on the Netlify site, where accounts are. */
(function () {
  "use strict";
  var W = window, D = document, API = "api/osap-report-requests", K_DRAFT = "osap-report-draft";
  var BOX = null, CSS = false, UI = { data: null, msg: "", busy: false, loaded: false, edit: null };
  var STATUS = { submitted: "Waiting for review", needs_info: "Axiom asked for more", declined: "Declined", withdrawn: "Withdrawn", accepted: "Accepted, invoice being made",
    invoiced: "Accepted: pay the invoice to start", paid: "Paid: work under way", delivered: "Delivered", cancelled: "Cancelled" };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function lGet(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function lSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  function T() { return W.OSAP_TIER; }
  function signedIn() { var t = T(); return !!(t && t.on && t.on() && t.signedIn && t.signedIn()); }
  function owner() { var t = T(); return !!(t && t.owner && t.owner()); }
  function usd(c) { return "US$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 0 }); }

  function api(body) {
    var t = T(), tok = t && t.token ? t.token() : Promise.resolve(null);
    return tok.then(function (a) {
      var h = { "content-type": "application/json" }; if (a) h.authorization = "Bearer " + a;
      return fetch(API, body ? { method: "POST", headers: h, body: JSON.stringify(body), cache: "no-store" } : { headers: h, cache: "no-store" });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || "The reports service did not answer (" + r.status + ")."); return j; });
    }, function () { throw new Error("Could not reach the reports service. Check your connection, then try again."); });
  }
  function load() {
    return api().then(function (j) { UI.data = j; UI.loaded = true; render(); }, function (e) { UI.loaded = true; UI.data = UI.data || {}; say(e.message); });
  }

  /* ---------- the form ---------- */
  function field(name, label, val, o) {
    o = o || {};
    var inp = o.area ? '<textarea name="' + name + '" maxlength="' + o.max + '" rows="' + (o.rows || 3) + '"' + (o.req ? " required" : "") + ">" + esc(val) + "</textarea>"
      : '<input name="' + name + '" type="' + (o.type || "text") + '"' + (o.max ? ' maxlength="' + o.max + '"' : "") + ' value="' + esc(val) + '"' + (o.req ? " required" : "") + ">";
    return "<label>" + esc(label) + (o.hint ? ' <span class="rqhint">' + esc(o.hint) + "</span>" : "") + inp + "</label>";
  }
  function formHtml(d, held) {
    d = d || {}; var pirs = (d.pirs && d.pirs.length ? d.pirs : [{}]), h = '<form class="rqform">';
    h += field("org", "Organization", d.org, { max: 120, req: true }) + field("name", "Your name", d.name, { max: 80, req: true });
    h += field("claim", "The claim to trace", d.claim, { area: true, max: 1500, req: true, hint: "What was said, by whom, where you saw it" });
    h += field("links", "Links to where it appeared", (d.links || []).join("\n"), { area: true, max: 2600, rows: 2, hint: "One per line, up to 5" });
    h += '<fieldset class="rqpirs"><legend>Your questions (PIRs), up to 5</legend>';
    pirs.forEach(function (p, i) {
      h += '<div class="rqpir" data-i="' + i + '">' + field("q" + i, "Question " + (i + 1), p.q, { area: true, max: 400, rows: 2, req: i === 0 }) +
        field("d" + i, "The decision it supports", p.decision, { max: 300, hint: "e.g. whether to keep a travel advisory" }) + "</div>";
    });
    if (pirs.length < 5) h += '<button type="button" class="rqadd">Add a question</button>';
    h += "</fieldset>";
    h += field("area", "Area", d.area, { max: 120 }) + '<div class="rqrow">' + field("from", "Period from", d.from, { type: "date" }) + field("to", "to", d.to, { type: "date" }) + "</div>";
    h += field("deadline", "When you need it", d.deadline, { type: "date" }) + field("use", "How the report will be used", d.use, { area: true, max: 600, rows: 2 });
    h += '<label class="rqinline"><input type="checkbox" name="share" value="external"' + (d.share === "external" ? " checked" : "") + "><span>We may share the report outside our organization (with credit)</span></label>";
    h += '<div class="rqlimits"><b>What we take on.</b> One claim, on-record sources only, situational awareness only. We do not research private individuals, locate or track anyone, take political commissions, use leaked, hacked or login-only material, or rule a claim true or false. Fixed price ' +
      usd((UI.data && UI.data.prices && UI.data.prices.report) || 120000) + ". Nothing is charged when you send this: we review it first, and you pay an invoice only if we accept it.</div>";
    h += '<label class="rqinline"><input type="checkbox" name="ack" required><span>The request is inside these limits and I agree to the <a href="terms.html#reports" target="_blank" rel="noopener">report terms</a></span></label>';
    h += '<div class="trbtns"><button type="submit" class="refresh"' + (held ? " disabled" : "") + ">" + (UI.edit ? "Send the changes" : "Send for review") + "</button>" +
      (UI.edit ? '<button type="button" class="refresh rqcancel">Stop editing</button>' : "") + "</div>";
    if (held) h += '<p class="obs">Requests open after a review. You can write yours now; it stays on this device until sending opens.</p>';
    return h + "</form>";
  }
  function readForm(f) {
    var pirs = [];
    for (var i = 0; i < 5; i++) { var q = f["q" + i]; if (q && q.value.trim()) pirs.push({ q: q.value, decision: (f["d" + i] && f["d" + i].value) || "" }); }
    return { org: f.org.value, name: f.name.value, claim: f.claim.value, links: f.links.value.split(/\s*\n\s*/).filter(Boolean), pirs: pirs, area: f.area.value,
      from: f.from.value || null, to: f.to.value || null, deadline: f.deadline.value || null, use: f.use.value, share: f.share.checked ? "external" : "internal", kind: "report",
      ack: f.ack.checked, terms: UI.data && UI.data.terms };
  }

  /* ---------- the lists ---------- */
  function reqBody(r) {
    var q = r.request || {}, h = '<p class="rqclaim">' + esc(q.claim) + "</p><ol class=\"rqq\">";
    (q.pirs || []).forEach(function (p) { h += "<li>" + esc(p.q) + (p.decision ? ' <i>Supports: ' + esc(p.decision) + "</i>" : "") + "</li>"; });
    h += "</ol><p class=\"obs\">" + esc([q.area, q.from && q.to ? q.from + " to " + q.to : "", q.deadline ? "needed by " + q.deadline : ""].filter(Boolean).join(" · ")) + "</p>";
    return h;
  }
  function mineHtml(rows) {
    if (!rows || !rows.length) return "";
    var h = "<h3>Your requests</h3><ul class=\"rqlist\">";
    rows.forEach(function (r) {
      h += '<li class="rq-' + esc(r.status) + '"><div class="rqhead"><b>' + esc(STATUS[r.status] || r.status) + "</b><time>" + esc((r.created || "").slice(0, 10)) + "</time>" + (r.test ? "<i>test</i>" : "") + "</div>" + reqBody(r);
      (r.notes || []).forEach(function (n) { h += '<p class="rqnote">Axiom, ' + esc(n.at.slice(0, 10)) + ": " + esc(n.note) + "</p>"; });
      if (r.scope) h += '<p class="rqnote">Accepted scope: ' + esc(r.scope.text) + "</p>";
      if (r.invoice && r.invoice.url && r.status === "invoiced") h += '<p class="rqpayrow"><a class="refresh rqpay" href="' + esc(r.invoice.url) + '" target="_blank" rel="noopener">Pay invoice ' + esc(r.invoice.number || "") + " (" + usd(r.invoice.amount) + ")</a><span>Work starts when it is paid.</span></p>";
      if (r.status === "submitted" || r.status === "needs_info") h += '<div class="trbtns"><button type="button" class="refresh" data-edit="' + esc(r.id) + '">Change it</button><button type="button" class="refresh" data-withdraw="' + esc(r.id) + '">Withdraw</button></div>';
      h += "</li>";
    });
    return h + "</ul>";
  }
  function ownerHtml(rows) {
    if (!rows) return "";
    var h = "<h3>Every request (owner)</h3>" + (UI.data.invoicing ? "" : '<p class="obs">Invoices are off here: accepting is refused until OSAP_REPORTS=on, or with a Stripe test key.</p>');
    if (!rows.length) return h + '<p class="obs">No requests yet.</p>';
    h += '<ul class="rqlist">';
    rows.forEach(function (r) {
      h += '<li class="rq-' + esc(r.status) + '"><div class="rqhead"><b>' + esc(STATUS[r.status] || r.status) + "</b><span>" + esc(r.request.org) + " · " + esc(r.email) + "</span><time>" + esc((r.created || "").slice(0, 10)) + "</time>" + (r.test ? "<i>test</i>" : "") + "</div>";
      if (r.flags && r.flags.length) h += '<p class="rqflag">Check: ' + esc(r.flags.join("; ")) + "</p>";
      h += reqBody(r) + (r.request.use ? '<p class="obs">Use: ' + esc(r.request.use) + " · " + (r.request.share === "external" ? "may share outside" : "internal only") + "</p>" : "");
      h += '<details><summary>Decision record (' + r.decisions.length + ")</summary><ol class=\"rqdec\">";
      r.decisions.forEach(function (d) { h += "<li>" + esc(d.at.replace("T", " ").slice(0, 16)) + "Z " + esc(d.role) + ": " + esc(d.from || "new") + " → " + esc(d.to) + (d.reason ? " · " + esc(d.reason) : "") + " (v" + d.version + ")</li>"; });
      h += "</ol></details>";
      if (r.invoice && r.invoice.url) h += '<p class="obs">Invoice ' + esc(r.invoice.number || r.invoice.id) + ", " + esc(r.invoice.status) + ' · <a href="' + esc(r.invoice.url) + '" target="_blank" rel="noopener">open</a></p>';
      var acts = { submitted: ["needs_info", "declined", "accepted"], needs_info: ["declined"], accepted: ["invoice", "cancelled"], invoiced: ["cancelled"], paid: ["delivered"] }[r.status] || [];
      if (acts.length) {
        h += '<form class="rqdecide" data-id="' + esc(r.id) + '"><label>Note to the buyer (they see it)<textarea name="reason" maxlength="1000" rows="2"></textarea></label>';
        if (acts.indexOf("accepted") >= 0) h += '<label>Accepted scope<textarea name="scope" maxlength="1500" rows="2" placeholder="One claim, area, period, what the report will answer"></textarea></label>';
        h += '<div class="trbtns">' + acts.map(function (a) { return '<button type="submit" class="refresh" value="' + a + '"' + ((a === "accepted" || a === "invoice") && !UI.data.invoicing ? " disabled" : "") + '>' + { needs_info: "Ask for more", declined: "Decline", accepted: "Accept and send invoice", invoice: "Retry the invoice", cancelled: "Cancel (voids invoice)", delivered: "Mark delivered" }[a] + "</button>"; }).join("") + "</div></form>";
      }
      h += "</li>";
    });
    return h + "</ul>";
  }

  function render() {
    if (!BOX || BOX.hidden) return;
    var j = UI.data || {}, held = !j.open && !owner();
    var h = '<div class="cbox" role="dialog" aria-modal="true" aria-labelledby="rq-h"><div class="chead"><h2 id="rq-h">Commission a report</h2><button type="button" class="x" aria-label="Close">&times;</button></div>' +
      '<p class="trmsg" role="status"' + (UI.msg ? "" : " hidden") + ">" + esc(UI.msg) + "</p>";
    if (!UI.loaded) h += '<p class="obs">Loading…</p>';
    else if (!signedIn()) h += '<p class="obs">A Claim Trail Report traces one claim through the public record for your questions. Sign in to send a request; your account email gets the invoice and the report.</p><div class="trbtns"><button type="button" class="refresh rqsign">Sign in</button></div>';
    else {
      if (!j.open) h += '<p class="rqheld">' + (owner() ? "Held for the ethics review: buyers cannot send yet. Your own requests are marked test." : "Requests open after a review.") + "</p>";
      h += '<p class="obs">One claim, your questions, a fixed price. You send it, we review it within two business days, and you pay only once we accept the scope. Delivery in 3 business days after payment.</p>';
      h += formHtml(UI.edit ? (UI.edit.request) : lGet(K_DRAFT), held);
      h += mineHtml(j.mine);
      if (owner()) h += ownerHtml(j.all);
    }
    BOX.innerHTML = h + "</div>";
  }
  function say(t) { UI.msg = t; render(); var m = BOX && BOX.querySelector(".trmsg"); if (m && t) m.scrollIntoView({ block: "nearest" }); }
  function fail(e) { UI.busy = false; say(String(e && e.message || e)); }
  function open(msg) {
    css();
    if (!BOX) {
      BOX = D.createElement("div"); BOX.id = "rqdlg"; D.body.appendChild(BOX);
      BOX.addEventListener("click", onClick); BOX.addEventListener("submit", onSubmit);
      BOX.addEventListener("input", function (e) { var f = e.target.form; if (f && f.classList.contains("rqform") && !UI.edit) lSet(K_DRAFT, readForm(f)); });
      D.addEventListener("keydown", function (e) { if (e.key === "Escape" && BOX && !BOX.hidden) close(); });
    }
    BOX.hidden = false; UI.msg = msg || ""; UI.loaded = false; render(); load();
    var x = BOX.querySelector(".x"); if (x) x.focus();
  }
  function close() { if (BOX) { BOX.hidden = true; BOX.innerHTML = ""; } }
  function onSubmit(e) {
    e.preventDefault(); if (UI.busy) return;
    var f = e.target;
    if (f.classList.contains("rqform")) {
      var body = readForm(f);
      UI.busy = true; say("Sending…");
      api(UI.edit ? { revise: { id: UI.edit.id, request: body } } : { request: body }).then(function () {
        UI.busy = false; if (!UI.edit) lSet(K_DRAFT, null); UI.edit = null;
        UI.msg = "Sent. We review it within two business days and answer here and by email. Nothing has been charged."; load();
      }, fail);
      return;
    }
    if (f.classList.contains("rqdecide")) {
      var to = e.submitter && e.submitter.value, id = f.getAttribute("data-id");
      if (!to) return;
      var b = to === "invoice" ? { invoice: id } : { decide: { id: id, to: to, reason: f.reason.value, scope: f.scope ? f.scope.value : "" } };
      UI.busy = true; say("Saving…");
      api(b).then(function (j) { UI.busy = false; UI.msg = j.invoiceError ? "Recorded, but no invoice: " + j.invoiceError : "Recorded."; load(); }, fail);
    }
  }
  function onClick(e) {
    var t = e.target;
    if (t.closest(".x")) { close(); return; }
    if (t === BOX) { close(); return; }
    if (t.closest(".rqsign")) { close(); if (T()) T().open(); return; }
    if (t.closest(".rqadd")) { var f = BOX.querySelector(".rqform"), d = readForm(f); d.pirs.push({}); if (UI.edit) UI.edit.request = d; else lSet(K_DRAFT, d); render(); return; }
    if (t.closest(".rqcancel")) { UI.edit = null; render(); return; }
    var ed = t.getAttribute && t.getAttribute("data-edit");
    if (ed) { var r = (UI.data.mine || []).filter(function (x) { return x.id === ed; })[0]; if (r) { UI.edit = { id: r.id, request: r.request }; render(); BOX.querySelector(".rqform").scrollIntoView(); } return; }
    var wd = t.getAttribute && t.getAttribute("data-withdraw");
    if (wd && !UI.busy) { UI.busy = true; api({ withdraw: wd }).then(function () { UI.busy = false; UI.msg = "Withdrawn."; load(); }, fail); }
  }
  function css() {
    if (CSS) return; CSS = true;
    var s = D.createElement("style");
    s.textContent = "#rqdlg{position:fixed;inset:0;z-index:100001;overflow:auto;background:rgba(0,0,0,.45);padding:16px}#rqdlg[hidden]{display:none}" +
      "#rqdlg .cbox{max-width:680px;margin:0 auto;background:var(--surface);color:var(--ink);border-radius:8px;padding:14px 18px 18px;font-size:13px;line-height:1.45;box-shadow:0 6px 24px rgba(0,0,0,.3)}" +
      "#rqdlg .chead{display:flex;align-items:center;gap:8px}#rqdlg .chead h2{margin:0;font-size:18px;flex:1}" +
      "#rqdlg .chead .x{font-size:26px;min-width:44px;min-height:44px;background:none;border:none;color:var(--ink);cursor:pointer}" +
      "#rqdlg .obs{color:var(--muted)}#rqdlg h3{margin:18px 0 4px;font-size:15px}" +
      "#rqdlg .trmsg{background:var(--surface2);border-left:3px solid #1c7ed6;padding:6px 10px;margin:8px 0}" +
      "#rqdlg .rqheld{background:var(--surface2);border-left:3px solid #f59f00;padding:6px 10px;margin:8px 0;font-weight:600}" +
      "#rqdlg form{display:flex;flex-direction:column;gap:8px}#rqdlg label{display:flex;flex-direction:column;gap:3px;font-weight:600}" +
      "#rqdlg .rqhint{font-weight:400;color:var(--muted)}#rqdlg label.rqinline{flex-direction:row;align-items:flex-start;gap:8px;font-weight:400}" +
      "#rqdlg label.rqinline input{min-width:20px;min-height:20px;margin-top:1px}" +
      "#rqdlg input:not([type=checkbox]),#rqdlg textarea{font:inherit;font-size:16px;padding:7px 8px;box-sizing:border-box;width:100%;border:1px solid var(--line,rgba(127,127,127,.45));border-radius:5px;background:var(--surface);color:var(--ink)}" +
      "#rqdlg textarea{resize:vertical}#rqdlg .rqrow{display:flex;gap:8px}#rqdlg .rqrow label{flex:1}" +
      "#rqdlg fieldset{border:1px solid var(--line,rgba(127,127,127,.35));border-radius:6px;padding:6px 10px 10px;display:flex;flex-direction:column;gap:8px}#rqdlg legend{font-weight:600;padding:0 4px}" +
      "#rqdlg .rqpir{border-left:3px solid #1c7ed6;padding-left:8px;display:flex;flex-direction:column;gap:6px}" +
      "#rqdlg .rqlimits{background:var(--surface2);padding:8px 10px;border-radius:6px}" +
      "#rqdlg .trbtns{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 2px}#rqdlg .refresh{font-size:14px;padding:8px 14px;min-height:44px;border-radius:6px;cursor:pointer}" +
      "#rqdlg button[disabled]{opacity:.5;cursor:not-allowed}#rqdlg .rqadd{align-self:flex-start;min-height:40px;padding:6px 12px;border-radius:6px}" +
      "#rqdlg .rqpayrow{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px}#rqdlg a.rqpay{display:inline-flex;align-items:center;background:#1b5fa8;color:#fff;text-decoration:none;margin-right:8px}" +
      ".rqlist{list-style:none;margin:6px 0 0;padding:0}.rqlist>li{border-top:1px solid var(--line,rgba(127,127,127,.35));padding:10px 0}" +
      ".rqhead{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center}.rqhead time,.rqhead span{color:var(--muted);font-size:12px;overflow-wrap:anywhere}.rqhead i{font-size:11px;border:1px solid currentColor;border-radius:3px;padding:0 4px}" +
      ".rqclaim{margin:6px 0 2px;white-space:pre-wrap;overflow-wrap:anywhere}.rqq{margin:4px 0;padding-left:20px}.rqq i{color:var(--muted)}" +
      ".rqnote{background:var(--surface2);padding:6px 8px;border-radius:5px;margin:6px 0;white-space:pre-wrap}.rqflag{color:#c92a2a;font-weight:600;margin:4px 0}" +
      ".rqdec{font-size:12px;padding-left:20px;margin:4px 0}.rq-invoiced{border-left:3px solid #1b5fa8;padding-left:8px!important}";
    D.head.appendChild(s);
  }

  /* not inside a store app (assets/osap-tier.js store()): a report is paid by invoice, and nothing is sold in the app */
  W.OSAP_COMMISSION = { on: function () { var t = T(); return !!(t && t.on && t.on() && !(t.store && t.store())); }, open: open };
  function start() {
    var t = T(); if (!t || !t.ready) return;
    t.ready.then(function () {
      if (!t.on()) return;
      if (/[?&]report=request\b/.test(location.search)) open();
    });
  }
  if (D.readyState === "loading") D.addEventListener("DOMContentLoaded", start); else start();
})();
