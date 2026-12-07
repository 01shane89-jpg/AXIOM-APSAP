// Opens a Stripe Checkout page for one personal plan (Mid or Full), OSAP's only checkout (assets/osap-tier.js buy()).
// The signed-in user's Identity id rides on the subscription, so
// the webhook (netlify/functions/stripe-webhook.mjs) knows whose plan to switch on. Card details never reach OSAP.
import { stripeEnv, sessionBody, form, MANAGED_API_VERSION } from "../../tools/stripe.mjs";
import { termsAccepted } from "../../tools/terms.mjs";

export default async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  const env = stripeEnv((k) => Netlify.env.get(k));
  if (!env.ok) return Response.json({ error: "Payments are not switched on yet. Nobody was charged." }, { status: 503 });
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return Response.json({ error: "Sign in first." }, { status: 401 });
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  const u = r && r.ok ? await r.json().catch(() => null) : null;
  if (!u || !u.id) return Response.json({ error: "Sign in first." }, { status: 401 });
  // paying needs the Terms agreed (tools/terms.mjs), recorded by the server, not said by the page
  if (!termsAccepted(u)) return Response.json({ error: "Agree to the Terms first: reload OSAP and tick the box. Nothing was charged." }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const t = String(b.tier || "");
  if (!["mid", "full"].includes(t) || !env.prices[t]) return Response.json({ error: "That plan cannot be bought here." }, { status: 400 });
  const origin = new URL(req.url).origin;
  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { authorization: "Bearer " + env.key, "content-type": "application/x-www-form-urlencoded", ...(env.managed ? { "stripe-version": MANAGED_API_VERSION } : {}) },
    body: form(sessionBody({ price: env.prices[t], uid: u.id, email: u.email, origin, tax: env.tax, managed: env.managed, tos: env.tos })),
  }).catch(() => null);
  const j = res ? await res.json().catch(() => ({})) : {};
  if (!res || !res.ok || !j.url) {
    console.log("stripe checkout refused", res ? res.status : "no reply", (j.error && j.error.code) || "");
    return Response.json({ error: "Checkout could not be opened. Nobody was charged; try again in a minute." }, { status: 502 });
  }
  return Response.json({ url: j.url, test: env.test }, { headers: { "cache-control": "no-store" } });
};

export const config = { path: "/api/stripe-checkout" };
