// Commissioned reports (tools/report_requests.mjs, netlify/functions/osap-report-requests.mjs, the invoice.paid branch of
// netlify/functions/stripe-webhook.mjs): request checks, buyer isolation, the ethics hold, owner-only decisions with decision
// records, the weekly cap, one invoice however often accept is pressed, paid once however often Stripe delivers.
// Netlify Identity, Netlify Blobs and Stripe are stand-ins. Run from the repo root: node tests/report_requests.test.mjs
import { memoryStore } from "./codes_store.mjs";
import { cleanRequest, flagsOf, submit, decide, REPORT_TERMS_VERSION, PRICES, invoiceBodies, holdOf, reportFromStripeEvent } from "../tools/report_requests.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function refused(p, status, m) {
  try { await p; ok(false, m + " (allowed)"); } catch (e) { ok(e.status === status, m + ": " + (e.status || "") + " " + e.message); }
}
const good = (o = {}) => ({ org: "Example Risk Ltd", name: "Pat Analyst", claim: "Reports say about 50 tankers hit mines in the Strait of Hormuz.",
  links: ["https://example.org/story"], pirs: [{ q: "What does the on-record maritime reporting show for 20 Nov to 10 Dec?", decision: "Whether to keep the client's transit advisory" }],
  area: "Strait of Hormuz", from: "2026-11-20", to: "2026-12-10", deadline: "2026-12-30", use: "Internal travel risk advisory", share: "internal", ack: true, terms: REPORT_TERMS_VERSION, ...o });

/* ---------- the request ---------- */
const c = cleanRequest(good());
ok(c.pirs.length === 1 && c.kind === "report" && c.share === "internal", "a good request is kept");
await refused(Promise.resolve().then(() => cleanRequest(good({ ack: false }))), 400, "no tick on the limits and terms is refused");
await refused(Promise.resolve().then(() => cleanRequest(good({ terms: "2020-01-01" }))), 409, "an old terms version is refused");
await refused(Promise.resolve().then(() => cleanRequest(good({ pirs: [] }))), 400, "no PIR is refused");
await refused(Promise.resolve().then(() => cleanRequest(good({ pirs: Array(6).fill({ q: "x" }) }))), 400, "more than 5 PIRs is refused");
await refused(Promise.resolve().then(() => cleanRequest(good({ claim: "x".repeat(1501) }))), 400, "an over-long claim is refused");
await refused(Promise.resolve().then(() => cleanRequest(good({ links: ["javascript:alert(1)"] }))), 400, "a non-web link is refused");
await refused(Promise.resolve().then(() => cleanRequest(good({ from: "2026-12-10", to: "2026-11-01" }))), 400, "a period that ends before it starts is refused");
ok(cleanRequest(good({ claim: "a\u0000b" })).claim === "ab", "control characters are stripped");
ok(flagsOf(cleanRequest(good({ pirs: [{ q: "Find his home address, call +1 555 123 4567" }] }))).length >= 2, "a private-person request is flagged for the owner");
ok(flagsOf(c).length === 0, "a plain request has no flags");

/* ---------- buyer isolation and owner authority ---------- */
const S = memoryStore();
const A = { id: "u-a", email: "a@test.org", confirmed: true, role: "buyer" }, B = { id: "u-b", email: "b@test.org", confirmed: true, role: "buyer" };
const O = { id: "u-o", email: "o@test.org", confirmed: true, role: "owner" };
await refused(submit(S, { ...A, confirmed: false }, good()), 403, "an unconfirmed email cannot send a request");
const r1 = await submit(S, A, good());
ok(r1.status === "submitted" && r1.decisions.length === 1 && r1.decisions[0].role === "buyer", "a request starts submitted with a decision record");
await refused(decide(S, B, { id: r1.id, to: "accepted", reason: "x", scope: "x" }), 403, "a buyer cannot accept a request (DENY)");
await refused(decide(S, A, { id: r1.id, to: "accepted", reason: "x", scope: "x" }), 403, "the buyer cannot accept their own request (DENY)");
await refused(decide(S, O, { id: r1.id, to: "accepted", reason: "fits", scope: "" }), 400, "acceptance needs a scope");
await refused(decide(S, O, { id: r1.id, to: "delivered", reason: "" }), 409, "a request cannot jump to delivered");
const n1 = await decide(S, O, { id: r1.id, to: "needs_info", reason: "Which client decision does PIR 1 support?" });
ok(n1.status === "needs_info" && n1.decisions.at(-1).actor === "u-o" && n1.decisions.at(-1).from === "submitted" && n1.version === 2, "the owner's question is a decision record with actor, from and version");
await Promise.all([submit(S, A, good()), submit(S, A, good())]);
await refused(submit(S, A, good()), 429, "a fourth open request from one buyer is refused");

/* ---------- the week cap ---------- */
const all = await S.list({ prefix: "req/" });
const ids = (await Promise.all(all.blobs.map((b) => S.get(b.key)))).filter((r) => r.status === "submitted").map((r) => r.id);
await decide(S, O, { id: ids[0], to: "accepted", reason: "inside the limits", scope: "One claim, Hormuz, 20 Nov to 10 Dec" });
await refused(decide(S, O, { id: ids[1], to: "accepted", reason: "ok", scope: "x" }), 429, "a second acceptance in 7 days is refused (one report a week)");
ok((await decide(S, O, { id: ids[1], to: "accepted", reason: "ok", scope: "x" }, { weekCap: 2 })).status === "accepted", "a raised cap allows it");

/* ---------- invoice bodies ---------- */
const acc = await S.get("req/" + ids[0]);
const ib = invoiceBodies(acc, "cus_1");
ok(ib.invoice.collection_method === "send_invoice" && ib.invoice.metadata.axiom_report === acc.id && ib.item("in_1").amount === PRICES.report && ib.item("in_1").tax_code === "txcd_20030000", "the invoice is a sent invoice for US$1,200 under the services tax code");
ok(!JSON.stringify(ib).includes(acc.request.claim) && !JSON.stringify(ib).includes(acc.request.pirs[0].q), "the PIR and claim text never go to Stripe");

/* ---------- hold ---------- */
ok(!holdOf(() => "", "sk_live_x").open && !holdOf(() => "", "sk_live_x").invoicing, "held: no buyers, no live invoices");
ok(holdOf(() => "", "sk_test_x").invoicing, "held: a Stripe test key may invoice");
ok(holdOf((k) => (k === "OSAP_REPORTS" ? "on" : ""), "sk_live_x").open, "OSAP_REPORTS=on opens it");
ok(reportFromStripeEvent({ type: "invoice.paid", data: { object: { id: "in_1", metadata: { axiom_report: "evil" } } } }) === null, "a malformed report id in an event is ignored");

/* ---------- the function and the webhook, end to end ---------- */
const env = { OSAP_OWNERS: "o@test.org", STRIPE_SECRET_KEY: "sk_live_k", STRIPE_PRICE_FULL: "price_f", STRIPE_WEBHOOK_SECRET: "whsec_rr" };
globalThis.Netlify = { env: { get: (k) => env[k] } };
const users = { "tok-a": { id: "f-a", email: "fa@test.org" }, "tok-b": { id: "f-b", email: "fb@test.org" }, "tok-o": { id: "f-o", email: "o@test.org" } };
const stripeLog = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o = {}) => {
  const url = String(u);
  if (url.endsWith("/.netlify/identity/user")) {
    const who = users[String((o.headers || {}).authorization || "").replace(/^Bearer /, "")];
    return who ? Response.json({ ...who, confirmed_at: "2026-10-01T00:00:00Z", app_metadata: {} }) : new Response("{}", { status: 401 });
  }
  return realFetch(u, o);
};
// Stripe stand-in: idempotency keys return the first answer again, like Stripe does
const idem = new Map(); let invN = 0;
const fakeStripe = async (u, o = {}) => {
  const url = String(u), k = o.headers && o.headers["idempotency-key"];
  stripeLog.push({ url, method: o.method, key: k, managed: !!(o.headers && o.headers["stripe-version"]), body: o.body || "" });
  if (k && idem.has(k)) return Response.json(idem.get(k));
  let res;
  if (/\/customers\?/.test(url)) res = { data: [] };
  else if (/\/customers$/.test(url)) res = { id: "cus_rr" };
  else if (/\/invoices$/.test(url)) res = { id: "in_rr" + ++invN, status: "draft" };
  else if (/\/invoiceitems$/.test(url)) res = { id: "ii_1" };
  else if (/\/finalize$/.test(url)) res = { id: url.split("/").at(-2), status: "open", number: "AX-0001", hosted_invoice_url: "https://invoice.stripe.com/i/x", amount_due: 120000 };
  else if (/\/send$/.test(url)) res = { id: url.split("/").at(-2), status: "open", number: "AX-0001", hosted_invoice_url: "https://invoice.stripe.com/i/x", amount_due: 120000 };
  else if (/\/void$/.test(url)) res = { id: url.split("/").at(-2), status: "void" };
  else res = {};
  if (k) idem.set(k, res);
  return Response.json(res);
};
const fn = await import("../netlify/functions/osap-report-requests.mjs");
const FS = memoryStore();
fn.useStore(() => FS); fn.useFetch(() => fakeStripe);
const call = async (tok, body) => {
  const r = await fn.default(new Request("https://osap.test/api/osap-report-requests", body ? { method: "POST", headers: { authorization: "Bearer " + tok, "content-type": "application/json" }, body: JSON.stringify(body) } : { headers: tok ? { authorization: "Bearer " + tok } : {} }));
  return { status: r.status, j: await r.json() };
};
ok((await call(null)).j.open === false && (await call(null)).j.mine === undefined, "signed out: only the hold state, no requests");
ok((await call(null, { request: good() })).status === 401, "signed out: a request is refused");
const held = await call("tok-a", { request: good() });
ok(held.status === 503 && (await FS.list({ prefix: "req/" })).blobs.length === 0, "held: a buyer's request is refused and nothing is stored");
const ownTest = await call("tok-o", { request: good() });
ok(ownTest.status === 200 && ownTest.j.row.test === true, "held: the owner can send a test request");
const accHeld = await call("tok-o", { decide: { id: ownTest.j.row.id, to: "accepted", reason: "test", scope: "test" } });
ok(accHeld.status === 503 && (await FS.get("req/" + ownTest.j.row.id)).status === "submitted" && stripeLog.length === 0, "held with a live key: accepting is refused, nothing changes, Stripe is not called");

env.OSAP_REPORTS = "on";
const ra = await call("tok-a", { request: good() });
ok(ra.status === 200 && ra.j.row.status === "submitted" && !ra.j.row.test, "open: a buyer sends a request");
const id = ra.j.row.id;
ok((await call("tok-b")).j.mine.length === 0, "another buyer does not see it (case isolation)");
ok((await call("tok-b", { withdraw: id })).status === 404, "another buyer cannot withdraw it (DENY, and not told it exists)");
ok((await call("tok-b", { revise: { id, request: good({ claim: "changed" }) } })).status === 404, "another buyer cannot change it (DENY)");
ok((await call("tok-a", { decide: { id, to: "accepted", reason: "x", scope: "x" } })).status === 403, "the buyer cannot accept through the function (DENY)");
ok((await call("tok-a")).j.all === undefined && (await call("tok-o")).j.all.length === 2, "only the owner sees every request");
// the owner accepts twice at once: one acceptance, one invoice
const [x1, x2] = await Promise.all([
  call("tok-o", { decide: { id, to: "accepted", reason: "inside the limits", scope: "One claim, as asked" } }),
  call("tok-o", { decide: { id, to: "accepted", reason: "inside the limits", scope: "One claim, as asked" } })]);
const okOne = [x1, x2].filter((x) => x.status === 200);
const rec = await FS.get("req/" + id);
ok(okOne.length === 1 && rec.status === "invoiced" && rec.invoice.url === "https://invoice.stripe.com/i/x", "two presses of accept: one acceptance, the invoice is sent and recorded");
ok(stripeLog.filter((s) => /\/invoices$/.test(s.url)).length === 1 && !stripeLog.some((s) => s.managed), "one invoice made, on the standard API (no Managed Payments version)");
ok(stripeLog.every((s) => !s.body.includes("mines in the Strait") && !s.body.includes("transit advisory")), "no request text was sent to Stripe");
const again = await call("tok-o", { invoice: id });
ok(again.status === 200 && stripeLog.filter((s) => /\/invoices$/.test(s.url)).length === 1, "retrying the invoice of an invoiced request makes no second invoice");
const seen = (await call("tok-a")).j.mine[0];
ok(seen.status === "invoiced" && seen.invoice.url && !("email" in seen) && !("decisions" in seen), "the buyer sees the status and the pay link, not the owner's record");

// Stripe says paid, twice
const wh = await import("../netlify/functions/stripe-webhook.mjs");
wh.useReportStore(() => FS);
async function deliver(evObj) {
  const raw = JSON.stringify(evObj), t = Math.floor(Date.now() / 1000);
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.STRIPE_WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const v1 = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(t + "." + raw))), (x) => x.toString(16).padStart(2, "0")).join("");
  return (await wh.default(new Request("https://osap.test/api/stripe-webhook", { method: "POST", headers: { "stripe-signature": "t=" + t + ",v1=" + v1 }, body: raw }))).status;
}
const paidEv = { id: "evt_p1", type: "invoice.paid", created: Math.floor(Date.now() / 1000), data: { object: { id: rec.invoice.id, amount_paid: 120000, metadata: { axiom_report: id } } } };
ok(await deliver({ ...paidEv, data: { object: { ...paidEv.data.object, id: "in_other" } } }) === 200 && (await FS.get("req/" + id)).status === "invoiced", "a paid event for another invoice changes nothing");
ok(await deliver(paidEv) === 200 && await deliver(paidEv) === 200, "the paid event is taken twice");
const paid = await FS.get("req/" + id);
ok(paid.status === "paid" && paid.decisions.filter((d) => d.to === "paid").length === 1 && paid.decisions.at(-1).actor === "stripe", "paid exactly once, recorded as Stripe's");
ok((await call("tok-o", { decide: { id, to: "cancelled", reason: "x" } })).status === 409, "a paid request cannot be cancelled here (refunds by hand)");
const dl = await call("tok-o", { decide: { id, to: "delivered", reason: "" } });
ok(dl.status === 200 && dl.j.row.status === "delivered", "the owner marks it delivered");

// cancelling an invoiced request voids its invoice
const rb = await call("tok-b", { request: good({ claim: "Second claim" }) });
const acc2 = await call("tok-o", { decide: { id: rb.j.row.id, to: "accepted", reason: "ok", scope: "x" } });
ok(acc2.status === 429, "the weekly cap holds through the function");
env.OSAP_REPORTS_WEEK = "2";
await call("tok-o", { decide: { id: rb.j.row.id, to: "accepted", reason: "ok", scope: "x" } });
const cx = await call("tok-o", { decide: { id: rb.j.row.id, to: "cancelled", reason: "buyer asked" } });
ok(cx.status === 200 && cx.j.row.status === "cancelled" && cx.j.row.invoice.status === "void" && stripeLog.some((s) => /\/void$/.test(s.url)), "cancelling voids the open invoice");

globalThis.fetch = realFetch;
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
