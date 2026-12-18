// Commissioned reports ("Claim Trail Report", research for hire): the buyer's request with its intelligence requirements, the
// owner's review, and payment only after acceptance (Shane 2026-12-17: "For the commissioned reports- we need a checkout that
// allows the buyer to put in PIRs and submit for review and acceptance").
//
// The flow:
//   buyer   submit   -> submitted          one claim, up to 5 PIRs (each with the decision it supports), area, period, deadline,
//                                           and a tick that the request is inside the hard limits and the report terms
//   owner   needs_info / decline / accept  every change is a decision record: actor, reason, from, to, version, time
//   buyer   revise (needs_info -> submitted), withdraw (before acceptance)
//   owner   accept   -> accepted -> invoiced  a Stripe invoice (standard Invoicing, not Managed Payments: a professional service is
//                                           not eligible, docs/STRIPE.md) is created, finalized and sent; the buyer pays on
//                                           Stripe's hosted invoice page
//   stripe  invoice.paid -> paid            the webhook (netlify/functions/stripe-webhook.mjs), once per invoice
//   owner   deliver  -> delivered;  cancel (accepted/invoiced -> cancelled, the open invoice is voided)
//
// Nothing here writes an assessment, a finding or evidence: a request is the buyer's question, the owner's acceptance is a
// commercial decision. Paid outside work is held for the ethics reply: the function refuses buyers until OSAP_REPORTS=on, and
// refuses a live-key invoice while held (tools/report_requests.mjs holdOf). Request text is never logged.

export const REPORT_TERMS_VERSION = "2026-12-17";
export const PRICES = { report: 120000, update: 35000 }; // US cents, fixed (terms approved 2026-12-15)
export const TAX_CODE = "txcd_20030000"; // general services: Axiom is the seller (docs/STRIPE.md)
export const LIMITS = { org: 120, name: 80, claim: 1500, links: 5, link: 500, pirs: 5, q: 400, decision: 300, area: 120, use: 600, note: 1000, scope: 1500 };
export const OPEN = new Set(["submitted", "needs_info"]);
export const MAX_OPEN_PER_BUYER = 3;

const err = (status, m) => Object.assign(new Error(m), { status });
const str = (v, max, label, need = false) => {
  const s = String(v == null ? "" : v).replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  if (need && !s) throw err(400, label + " is needed.");
  if (s.length > max) throw err(400, label + " is too long (" + max + " characters at most).");
  return s;
};
const day = (v, label) => {
  if (v == null || v === "") return null;
  const s = String(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(Date.parse(s + "T00:00:00Z"))) throw err(400, label + " must be a date (YYYY-MM-DD).");
  return s;
};

/** Words that hint the request is about a private person or wants contact details: shown to the owner, never decided by code. */
export function flagsOf(r) {
  const all = [r.claim, r.use, ...(r.pirs || []).flatMap((p) => [p.q, p.decision])].join("\n");
  const f = [];
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(all)) f.push("email address in the text");
  if (/(\+?\d[\d ()-]{8,}\d)/.test(all)) f.push("phone-like number in the text");
  if (/\b(home address|where (?:he|she|they) lives?|locate (?:him|her|them)|track (?:him|her|them)|whereabouts)\b/i.test(all)) f.push("asks where a person is");
  if (/\b(election|candidate|campaign|party|vote)\b/i.test(all)) f.push("political wording: check it is not a political commission");
  return f;
}

/** A buyer's request, checked and trimmed. Throws { status: 400 } with a plain reason. */
export function cleanRequest(b) {
  b = b || {};
  if (b.ack !== true) throw err(400, "Tick that the request is inside the limits and you agree to the report terms.");
  if (String(b.terms || "") !== REPORT_TERMS_VERSION) throw err(409, "The report terms have changed. Reload, read them and tick again.");
  const pirs = [].concat(b.pirs || []).slice(0, LIMITS.pirs + 1);
  if (!pirs.length) throw err(400, "Add at least one question (PIR).");
  if (pirs.length > LIMITS.pirs) throw err(400, "Up to " + LIMITS.pirs + " questions in one request.");
  const links = [].concat(b.links || []).map((l) => str(l, LIMITS.link, "A link")).filter(Boolean);
  if (links.length > LIMITS.links) throw err(400, "Up to " + LIMITS.links + " links.");
  for (const l of links) if (!/^https?:\/\/[^\s<>"]+$/i.test(l)) throw err(400, "Links must start with http:// or https://.");
  const r = {
    org: str(b.org, LIMITS.org, "Organization", true),
    name: str(b.name, LIMITS.name, "Your name", true),
    claim: str(b.claim, LIMITS.claim, "The claim", true),
    links,
    pirs: pirs.map((p, i) => ({ q: str(p && p.q, LIMITS.q, "Question " + (i + 1), true), decision: str(p && p.decision, LIMITS.decision, "The decision question " + (i + 1) + " supports") })),
    area: str(b.area, LIMITS.area, "Area"),
    from: day(b.from, "Period start"),
    to: day(b.to, "Period end"),
    deadline: day(b.deadline, "Deadline"),
    use: str(b.use, LIMITS.use, "How the report will be used"),
    share: b.share === "external" ? "external" : "internal",
    kind: b.kind === "update" ? "update" : "report",
    ack: true, terms: REPORT_TERMS_VERSION,
  };
  if (r.from && r.to && r.from > r.to) throw err(400, "The period ends before it starts.");
  return r;
}

/* ---------- records ---------- */
const rid = () => "rr_" + Array.from(crypto.getRandomValues(new Uint8Array(9)), (x) => x.toString(16).padStart(2, "0")).join("");
const key = (id) => "req/" + id;
export const actorOf = (u) => ({ id: u && u.id, email: u && u.email ? String(u.email).toLowerCase() : null, confirmed: !!(u && (u.confirmed_at || u.confirmedAt)) });

function decision(rec, actor, to, reason, now, extra = {}) {
  return { at: new Date(now).toISOString(), actor: actor.role === "stripe" ? "stripe" : actor.id, role: actor.role, from: rec.status || null, to, reason: reason || "", version: (rec.version || 0) + 1, ...extra };
}
function move(rec, actor, to, reason, now, extra) {
  const d = decision(rec, actor, to, reason, now, extra);
  return { ...rec, status: to, version: d.version, updated: d.at, decisions: [...(rec.decisions || []), d] };
}

export async function getRec(store, id) {
  if (!/^rr_[0-9a-f]{18}$/.test(String(id || ""))) throw err(404, "No such request.");
  const g = await store.getWithMetadata(key(id), { type: "json" });
  if (!g || !g.data) throw err(404, "No such request.");
  return { rec: g.data, etag: g.etag };
}
async function put(store, rec, etag) {
  const r = await store.setJSON(key(rec.id), rec, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
  if (r && r.modified === false) throw err(409, "The request changed while you were working on it. Reload and try again.");
  return rec;
}
export async function listAll(store) {
  const { blobs } = await store.list({ prefix: "req/" });
  const out = [];
  for (const b of blobs) { const v = await store.get(b.key, { type: "json" }); if (v) out.push(v); }
  return out.sort((a, b) => (b.created || "").localeCompare(a.created || ""));
}

/** What the buyer sees of their own request: everything they wrote, the status, the owner's notes to them, the invoice link. */
export function buyerView(rec) {
  return { id: rec.id, created: rec.created, updated: rec.updated, status: rec.status, request: rec.request, test: !!rec.test,
    notes: (rec.decisions || []).filter((d) => d.role === "owner" && d.reason).map((d) => ({ at: d.at, to: d.to, note: d.reason })),
    scope: rec.scope || null, invoice: rec.invoice ? { url: rec.invoice.url, number: rec.invoice.number, amount: rec.invoice.amount, status: rec.invoice.status } : null };
}
/** The owner's row: the buyer's account email, flags, and the full decision record. */
export function ownerView(rec) {
  return { ...buyerView(rec), email: rec.email, uid: rec.uid, flags: rec.flags || [], decisions: rec.decisions || [], invoice: rec.invoice || null };
}

/* ---------- buyer commands ---------- */
export async function submit(store, me, body, { now = Date.now(), test = false } = {}) {
  if (!me || !me.id) throw err(401, "Sign in first.");
  if (!me.confirmed) throw err(403, "Confirm your email address first: the invoice and the report go to it.");
  const request = cleanRequest(body);
  const mine = (await listAll(store)).filter((r) => r.uid === me.id && OPEN.has(r.status));
  if (mine.length >= MAX_OPEN_PER_BUYER) throw err(429, "You have " + mine.length + " requests waiting for review. Withdraw one or wait for an answer.");
  const base = { id: rid(), uid: me.id, email: me.email, created: new Date(now).toISOString(), status: null, version: 0, test: !!test, request, flags: flagsOf(request), decisions: [] };
  const rec = move(base, { id: me.id, role: "buyer" }, "submitted", "", now);
  return put(store, rec, null);
}
export async function revise(store, me, id, body, { now = Date.now() } = {}) {
  const { rec, etag } = await getRec(store, id);
  if (!me || rec.uid !== me.id) throw err(404, "No such request.");
  if (!OPEN.has(rec.status)) throw err(409, "This request is " + rec.status + " and can no longer be changed.");
  const request = cleanRequest(body);
  const next = move({ ...rec, request, flags: flagsOf(request) }, { id: me.id, role: "buyer" }, "submitted", "revised by the buyer", now);
  return put(store, next, etag);
}
export async function withdraw(store, me, id, { now = Date.now() } = {}) {
  const { rec, etag } = await getRec(store, id);
  if (!me || rec.uid !== me.id) throw err(404, "No such request.");
  if (!OPEN.has(rec.status)) throw err(409, "This request is " + rec.status + "; ask us to cancel it instead.");
  return put(store, move(rec, { id: me.id, role: "buyer" }, "withdrawn", "withdrawn by the buyer", now), etag);
}

/* ---------- owner commands ---------- */
const OWNER_MOVES = { needs_info: ["submitted"], declined: ["submitted", "needs_info"], accepted: ["submitted"], delivered: ["paid"], cancelled: ["accepted", "invoiced"] };
/** The week cap (Shane 2026-12-15: one report a week at first): acceptances in the last 7 days. */
export function acceptedThisWeek(all, now) {
  return all.filter((r) => (r.decisions || []).some((d) => d.to === "accepted" && now - Date.parse(d.at) < 7 * 864e5)).length;
}

/**
 * The owner's decision on a request. to = needs_info | declined | accepted | delivered | cancelled. A reason is needed for
 * every decision but delivered. Accepting needs a scope line and is refused past the weekly cap. The invoice is made by
 * issueInvoice afterwards (the function calls it), so an acceptance is recorded once even if Stripe is slow.
 */
export async function decide(store, me, { id, to, reason, scope }, { now = Date.now(), weekCap = 1 } = {}) {
  if (!me || me.role !== "owner") throw err(403, "owner only");
  if (!OWNER_MOVES[to]) throw err(400, "Unknown decision.");
  const { rec, etag } = await getRec(store, id);
  if (!OWNER_MOVES[to].includes(rec.status)) throw err(409, "A " + rec.status + " request cannot be marked " + to + ".");
  const why = str(reason, LIMITS.note, "The reason", to !== "delivered");
  let next = { ...rec };
  if (to === "accepted") {
    const s = str(scope, LIMITS.scope, "The accepted scope", true);
    if (acceptedThisWeek(await listAll(store), now) >= weekCap) throw err(429, "Already " + weekCap + " report(s) accepted in the last 7 days (the weekly cap). Ask the buyer for a later start.");
    next.scope = { text: s, kind: rec.request.kind, amount: PRICES[rec.request.kind], currency: "usd" };
  }
  if (to === "cancelled" && next.invoice) next.invoice = { ...next.invoice, status: "void" }; // the function voids it first
  next = move(next, { id: me.id, role: "owner" }, to, why, now);
  return put(store, next, etag);
}

/* ---------- Stripe ---------- */
/** The bodies Stripe is sent for an accepted request (pure, so tests can read them). */
export function invoiceBodies(rec, customer, daysDue = 7) {
  const amt = rec.scope.amount, line = rec.scope.kind === "update" ? "Claim Trail Report update" : "Claim Trail Report";
  const meta = { axiom_report: rec.id, axiom_line: rec.scope.kind === "update" ? "report_update" : "report" };
  return {
    customer: { email: rec.email, name: rec.request.org, description: "Commissioned report buyer", metadata: { axiom_buyer: rec.uid } },
    invoice: { customer, collection_method: "send_invoice", days_until_due: daysDue, auto_advance: "false", pending_invoice_items_behavior: "exclude",
      description: line + " " + rec.id + ". Work starts when this invoice is paid; delivery in 3 business days after that.",
      metadata: meta, payment_settings: { payment_method_types: ["card", "us_bank_account"] } },
    item: (invoice) => ({ customer, invoice, amount: amt, currency: "usd", tax_code: TAX_CODE, description: line + " (fixed price, one claim)", metadata: meta }),
  };
}

/**
 * Makes, finalizes and sends the Stripe invoice for an accepted request, then records it (accepted -> invoiced). Every Stripe
 * call carries an idempotency key from the request id, so a second press or a retry reuses the same customer, invoice and line.
 * call = (method, path, body, headers) -> Stripe's JSON (tools/stripe.mjs stripeCall bound to the standard, non-managed account).
 */
export async function issueInvoice(store, id, call, { now = Date.now(), daysDue = 7 } = {}) {
  const { rec, etag } = await getRec(store, id);
  if (rec.status === "invoiced" && rec.invoice) return rec; // already done: same result
  if (rec.status !== "accepted") throw err(409, "Only an accepted request is invoiced.");
  const idem = (s) => ({ "idempotency-key": "axiom-" + rec.id + "-" + s });
  const b = invoiceBodies(rec, null, daysDue);
  const found = await call("GET", "/customers?limit=1&email=" + encodeURIComponent(rec.email), null, {});
  const cust = (found && found.data && found.data[0]) || await call("POST", "/customers", b.customer, idem("customer"));
  const bodies = invoiceBodies(rec, cust.id, daysDue);
  const inv = await call("POST", "/invoices", bodies.invoice, idem("invoice"));
  await call("POST", "/invoiceitems", bodies.item(inv.id), idem("item"));
  const fin = await call("POST", "/invoices/" + inv.id + "/finalize", { auto_advance: "false" }, idem("finalize"));
  const sent = await call("POST", "/invoices/" + inv.id + "/send", null, idem("send"));
  const last = sent && sent.id ? sent : fin;
  const invoice = { id: inv.id, customer: cust.id, number: last.number || null, url: last.hosted_invoice_url || null, amount: last.amount_due != null ? last.amount_due : rec.scope.amount, status: last.status || "open" };
  return put(store, move({ ...rec, invoice }, { id: "stripe-call", role: "system" }, "invoiced", "invoice " + (invoice.number || inv.id) + " sent", now), etag);
}

/** Cancelling an invoiced request voids its open invoice first (nothing paid can be cancelled here: refunds are by hand). */
export async function voidInvoice(rec, call) {
  if (!rec.invoice || rec.invoice.status === "void") return null;
  return call("POST", "/invoices/" + rec.invoice.id + "/void", null, { "idempotency-key": "axiom-" + rec.id + "-void" });
}

/** The report request an invoice.paid event is for: { id, invoice, at } or null. */
export function reportFromStripeEvent(ev) {
  if (!ev || ev.type !== "invoice.paid") return null;
  const inv = (ev.data && ev.data.object) || {}, id = inv.metadata && inv.metadata.axiom_report;
  if (!id || !/^rr_[0-9a-f]{18}$/.test(id)) return null;
  return { id, invoice: inv.id, amount: inv.amount_paid, at: ev.created ? new Date(ev.created * 1000).toISOString() : null, event: ev.id || null };
}
/** Applies a paid invoice once: a repeat delivery, or an invoice that is not this request's, changes nothing. */
export async function markPaid(store, p, { now = Date.now() } = {}) {
  let got;
  try { got = await getRec(store, p.id); } catch (e) { return null; }
  const { rec, etag } = got;
  if (!rec.invoice || rec.invoice.id !== p.invoice) return null;
  if (rec.status !== "invoiced") return null; // paid already (a second delivery), or cancelled
  const next = move({ ...rec, invoice: { ...rec.invoice, status: "paid" } }, { role: "stripe" }, "paid", "paid " + (p.amount != null ? "US$" + (p.amount / 100).toFixed(2) : ""), p.at ? Date.parse(p.at) : now, { event: p.event });
  try { return await put(store, next, etag); } catch (e) { return null; }
}

/**
 * The ethics hold (Shane 2026-12-14: paid outside work waits on the written ethics reply). OSAP_REPORTS=on opens requests to
 * buyers. While held, only the owner can send a request (marked test) and invoices are made only with a Stripe test key.
 */
export function holdOf(get, stripeKey) {
  const open = /^(1|true|yes|on)$/i.test(String(get("OSAP_REPORTS") || "").trim());
  return { open, invoicing: open || /^sk_test_/.test(String(stripeKey || "")) };
}
