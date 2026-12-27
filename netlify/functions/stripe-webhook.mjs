// Stripe tells the site about subscriptions here (Stripe > Developers > Webhooks, endpoint https://<site>/api/stripe-webhook,
// events customer.subscription.created/updated/deleted, checkout.session.completed and invoice.paid). A verified personal-plan event sets the
// plan role in Netlify Identity that the edge gate (netlify/edge-functions/osap-data.js) reads; a team's event (metadata
// osap_team) updates the team (tools/teams.mjs applyBilling) and every member's seat.
import { admin } from "@netlify/identity";
import { getStore } from "@netlify/blobs";
import { verifyStripeSignature, planFromStripeEvent, teamFromStripeEvent, applyPlan, seatReplacesPlan, stripeEnv } from "../../tools/stripe.mjs";
import { applyBilling, writeSeats } from "../../tools/teams.mjs";
import { reportFromStripeEvent, markPaid } from "../../tools/report_requests.mjs";
import { eventCounts } from "../../tools/test_accounts.mjs";

let identity = () => admin, teamStore = () => getStore({ name: "osap-teams", consistency: "strong" });
let reportStore = () => getStore({ name: "osap-report-requests", consistency: "strong" });
/** tests only: stand-ins for the Identity admin API and Netlify Blobs */
export function useIdentity(f) { identity = f; }
export function useStore(f) { teamStore = f; }
export function useReportStore(f) { reportStore = f; }
const ids = (k) => String(Netlify.env.get(k) || "").split(",").map((s) => s.trim()).filter(Boolean);

export default async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  const raw = await req.text();
  if (raw.length > 1 << 20) return new Response("too large", { status: 413 });
  if (!(await verifyStripeSignature(raw, req.headers.get("stripe-signature"), Netlify.env.get("STRIPE_WEBHOOK_SECRET")))) {
    return new Response("bad signature", { status: 401 });
  }
  let ev;
  try { ev = JSON.parse(raw); } catch (e) { return new Response("bad json", { status: 400 }); }
  // a commissioned report's invoice (tools/report_requests.mjs): invoiced -> paid, once
  const rp = reportFromStripeEvent(ev);
  if (rp) {
    const rec = await markPaid(reportStore(), rp);
    console.log("osap report (stripe)", rp.id, rec ? "paid" : "no change", ev.id || "");
    return new Response("ok", { status: 200 });
  }
  // a sandbox payment changes an account or a team only when a payment test account made it (tools/test_accounts.mjs):
  // Identity and the team store are shared with the live site, so anyone else's sandbox payment must not turn a plan on
  if (!eventCounts(ev)) { console.log("osap stripe sandbox event ignored", ev.type || "", ev.id || ""); return new Response("ignored", { status: 200 }); }
  const te = teamFromStripeEvent(ev);
  if (te) {
    const res = await applyBilling(teamStore(), te);
    const n = res ? await writeSeats(identity(), res.seats, seatReplacesPlan(identity(), stripeEnv((k) => Netlify.env.get(k)))) : 0;
    console.log("osap team billing (stripe)", te.kind, te.team.slice(5, 13), te.status || "", res ? "applied, seats " + n : "no change", ev.id || "");
    return new Response("ok", { status: 200 });
  }
  const plan = planFromStripeEvent(ev, { mid: ids("STRIPE_PRICE_MID"), full: ids("STRIPE_PRICE_FULL") });
  if (!plan) return new Response("ignored", { status: 200 });
  let user;
  try { user = await identity().getUser(plan.uid); } catch (e) { return new Response("unknown user", { status: 200 }); }
  const meta = applyPlan(user.appMetadata, plan);
  if (!meta) return new Response("older event", { status: 200 });
  await identity().updateUser(plan.uid, { app_metadata: meta });
  // only ids and the plan are logged, never the event body (it carries the buyer's details)
  console.log("osap plan (stripe)", plan.uid, plan.tier, plan.status, ev.id || "");
  return new Response("ok", { status: 200 });
};

export const config = { path: "/api/stripe-webhook" };
