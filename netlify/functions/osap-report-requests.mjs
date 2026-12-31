// Commissioned reports: the buyer's request with its PIRs, the owner's review and acceptance, then a Stripe invoice
// (tools/report_requests.mjs has the rules and the flow).
//   GET                                       signed in: the account's own requests, the hold state and the terms version.
//                                             The owner: also "all", every request with flags and decision records.
//   POST {request:{...}}                      signed in, email confirmed: a new request (refused while held, except the owner's
//                                             own test request)
//   POST {revise:{id, request}}               the buyer: changes a request that waits for review or for more information
//   POST {withdraw:id}                        the buyer: withdraws a request before it is accepted
//   POST {decide:{id, to, reason, scope}}     owner: needs_info | declined | accepted | delivered | cancelled. Accepting makes,
//                                             finalizes and sends the Stripe invoice (only when invoicing is open, see holdOf)
//   POST {invoice:id}                         owner: retries the invoice of an accepted request whose Stripe call failed
// Records are in the Netlify Blobs store "osap-report-requests". The request text is never logged, only ids and states.
import { getStore } from "@netlify/blobs";
import { isOwner } from "../../tools/owner.mjs";
import { ownerStep } from "../../tools/stepup.mjs";
import { stripeEnv, stripeCall } from "../../tools/stripe.mjs";
import { submit, revise, withdraw, decide, issueInvoice, voidInvoice, getRec, listAll, buyerView, ownerView, holdOf, actorOf, REPORT_TERMS_VERSION, PRICES } from "../../tools/report_requests.mjs";

const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
let storeFor = () => getStore({ name: "osap-report-requests", consistency: "strong" });
let fetchFor = () => fetch;
/** tests only: stand-ins for Netlify Blobs and Stripe */
export function useStore(f) { storeFor = f; }
export function useFetch(f) { fetchFor = f; }

async function who(req) {
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return null;
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  return r && r.ok ? await r.json().catch(() => null) : null;
}
const env = (k) => Netlify.env.get(k);
/** Stripe for reports: the standard account API (no Managed Payments version header): Axiom is the seller of a service. */
function stripeFor() {
  const s = stripeEnv(env);
  if (!s.ok) return null;
  const std = { ...s, managed: false };
  return (method, path, body, headers) => stripeCall(std, method, path, body, fetchFor(), headers || {});
}

async function invoiceOrNote(store, id, hold) {
  const call = stripeFor();
  if (!call || !hold.invoicing) return { rec: (await getRec(store, id)).rec, invoiceError: hold.invoicing ? "Stripe is not set up on this site, so no invoice was made. Retry once it is." : "Invoices open after the ethics review (OSAP_REPORTS=on), or with a Stripe test key." };
  try { return { rec: await issueInvoice(store, id, call, { daysDue: Number(env("OSAP_REPORTS_DAYS_DUE")) || 7 }) }; }
  catch (e) { console.log("osap report invoice failed", id, e.status || "", (e.message || "").slice(0, 80)); return { rec: (await getRec(store, id)).rec, invoiceError: e.message || "Stripe did not answer." }; }
}

export default async (req) => {
  const u = await ownerStep(req, await who(req)), store = storeFor();
  const owner = !!u && isOwner(u, env("OSAP_OWNERS"));
  const me = u ? { ...actorOf(u), role: owner ? "owner" : "buyer" } : null;
  const s = stripeEnv(env), hold = holdOf(env, s.ok ? s.key : "");
  try {
    if (req.method === "GET") {
      const out = { open: hold.open, terms: REPORT_TERMS_VERSION, prices: PRICES };
      if (!me) return json(out);
      const all = await listAll(store);
      out.mine = all.filter((r) => r.uid === me.id).map(buyerView);
      if (owner) { out.all = all.map(ownerView); out.invoicing = hold.invoicing && !!s.ok; out.stripeTest = !!s.test; }
      return json(out);
    }
    if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
    if (!me) return json({ error: "Sign in first." }, 401);
    const raw = await req.text();
    if (raw.length > 16384) return json({ error: "too large" }, 413);
    let b;
    try { b = JSON.parse(raw) || {}; } catch (e) { return json({ error: "bad json" }, 400); }

    if (b.request) {
      if (!hold.open && !owner) return json({ error: "Commissioned reports open after a review. Nothing was sent; your words are kept on this device." }, 503);
      const rec = await submit(store, me, b.request, { test: !hold.open });
      console.log("osap report request", rec.id, rec.status, rec.test ? "test" : "");
      return json({ row: buyerView(rec) });
    }
    if (b.revise) {
      const rec = await revise(store, me, String(b.revise.id || ""), b.revise.request);
      console.log("osap report request", rec.id, "revised");
      return json({ row: buyerView(rec) });
    }
    if (b.withdraw != null) {
      const rec = await withdraw(store, me, String(b.withdraw));
      console.log("osap report request", rec.id, rec.status);
      return json({ row: buyerView(rec) });
    }
    if (!owner) return json({ error: "owner only" }, 403);
    if (b.decide) {
      const d = b.decide;
      if (d.to === "accepted" && !hold.invoicing) return json({ error: "Accepting makes an invoice, and invoices open after the ethics review. Nothing changed." }, 503);
      if (d.to === "cancelled") {
        const { rec } = await getRec(store, String(d.id || ""));
        const call = stripeFor();
        if (rec.invoice && rec.invoice.status !== "void") {
          if (!call) return json({ error: "Stripe is not set up here, so the open invoice cannot be voided. Nothing changed." }, 503);
          await voidInvoice(rec, call);
        }
      }
      let rec = await decide(store, me, { id: String(d.id || ""), to: d.to, reason: d.reason, scope: d.scope }, { weekCap: Number(env("OSAP_REPORTS_WEEK")) || 1 });
      console.log("osap report decision", rec.id, rec.status);
      let invoiceError = null;
      if (rec.status === "accepted") ({ rec, invoiceError } = await invoiceOrNote(store, rec.id, hold));
      return json({ row: ownerView(rec), invoiceError });
    }
    if (b.invoice != null) {
      const { rec, invoiceError } = await invoiceOrNote(store, String(b.invoice), hold);
      return json({ row: ownerView(rec), invoiceError });
    }
    return json({ error: "nothing to do" }, 400);
  } catch (e) {
    return json({ error: String((e && e.message) || e) }, e && e.status >= 400 && e.status < 600 ? e.status : 400);
  }
};

export const config = { path: "/api/osap-report-requests" };
