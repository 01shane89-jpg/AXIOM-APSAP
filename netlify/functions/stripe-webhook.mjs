// Stripe tells the site about personal-plan subscriptions here (Stripe > Developers > Webhooks, endpoint
// https://<site>/api/stripe-webhook, events customer.subscription.created/updated/deleted). The backup to the Paddle webhook
// (netlify/functions/paddle-webhook.mjs): a verified event sets the same plan role in Netlify Identity that the edge gate reads.
import { admin } from "@netlify/identity";
import { verifyStripeSignature, planFromStripeEvent, applyPlan } from "../../tools/stripe.mjs";

let identity = () => admin;
/** tests only: a stand-in for the Identity admin API */
export function useIdentity(f) { identity = f; }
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
