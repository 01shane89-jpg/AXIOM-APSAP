// Opens a Stripe Checkout page for the personal plan (Full), OSAP's only checkout (assets/osap-tier.js buy()). An account
// that already pays is never sent to a second checkout (2026-12-08): an old Mid plan moving to Full changes the plan it has (asked
// first, the difference charged now; tools/stripe.mjs planChange). Mid itself is no longer sold (2026-12-30): a page kept on a
// device from before may still ask for it, and is refused, never sold another plan in its place.
// The signed-in user's Identity id rides on the subscription, so
// the webhook (netlify/functions/stripe-webhook.mjs) knows whose plan to switch on. Card details never reach OSAP.
import { stripeEnv, sessionBody, checkoutPrice, form, MANAGED_API_VERSION, livePersonal, planChange, searchQuery, upgradeBody } from "../../tools/stripe.mjs";
import { termsAccepted } from "../../tools/terms.mjs";
import { embargoed, embargoResponse } from "../../tools/embargo.mjs";

export default async (req, context) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  // places under U.S. embargo (tools/embargo.mjs): no checkout opened
  const banned = embargoed(context && context.geo);
  if (banned) return embargoResponse(banned, "json");
  const env = stripeEnv((k) => Netlify.env.get(k));
  if (!env.ok) return Response.json({ error: "Payments are not switched on yet. Nobody was charged." }, { status: 503 });
  // STRIPE_CHECKOUT=off (tools/stripe.mjs stripeEnv): no new plan and no move up, refused before Stripe is called
  if (!env.selling) return Response.json({ error: PAUSED, paused: true }, { status: 503 });
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return Response.json({ error: "Sign in first." }, { status: 401 });
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  const u = r && r.ok ? await r.json().catch(() => null) : null;
  if (!u || !u.id) return Response.json({ error: "Sign in first." }, { status: 401 });
  // paying needs the Terms agreed (tools/terms.mjs), recorded by the server, not said by the page
  if (!termsAccepted(u)) return Response.json({ error: "Agree to the Terms first: reload OSAP and tick the box. Nothing was charged." }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const t = String(b.tier || "");
  if (t === "mid") return Response.json({ error: "The Mid plan is no longer sold, so nothing was opened and nobody was charged. Reload OSAP to see the plans." }, { status: 410 });
  if (t !== "full" || !env.prices[t]) return Response.json({ error: "That plan cannot be bought here." }, { status: 400 });
  const headers = { authorization: "Bearer " + env.key, "content-type": "application/x-www-form-urlencoded", ...(env.managed ? { "stripe-version": MANAGED_API_VERSION } : {}) };

  // An account that already pays never gets a second subscription (2026-12-08): find its live personal subscription first.
  const subs = await liveSubs(u, headers);
  if (!subs) return Response.json({ error: "Your current plan could not be checked, so nothing was opened and nobody was charged. Try again in a minute." }, { status: 502 });
  const ch = planChange(livePersonal(subs, env.all), t, env.all);
  const NAME = { mid: "Mid", full: "Full" };
  if (ch.kind === "have") return Response.json({ error: "You already have the " + NAME[t] + " plan." }, { status: 409 });
  if (ch.kind === "portal") return Response.json({ error: "You are on " + NAME[ch.from] + ". To move to " + NAME[t] + ", use Manage or cancel plan below, or email support@axiom-intelligence-systems.com. Either way the plan you already have changes, so you are never billed twice.", portal: true }, { status: 409 });
  if (ch.kind === "support") {
    console.log("stripe checkout: more than one live personal subscription", u.id);
    return Response.json({ error: "Your account has more than one plan subscription. Nothing was charged now. Email support@axiom-intelligence-systems.com and we will put it right." }, { status: 409 });
  }
  if (ch.kind === "upgrade") {
    // the page asks first: the difference is charged to the card already on the plan, with no checkout page
    if (b.confirm !== true) return Response.json({ confirm: { from: ch.from, to: t } }, { headers: { "cache-control": "no-store" } });
    const up = await fetch("https://api.stripe.com/v1/subscriptions/" + encodeURIComponent(ch.sub), {
      method: "POST", headers: { ...headers, "idempotency-key": "osap-switch-" + ch.sub + "-" + ch.price + "-" + Math.floor(Date.now() / 600000) },
      body: form(upgradeBody(ch.item, ch.price)),
    }).catch(() => null);
    const uj = up ? await up.json().catch(() => ({})) : {};
    if (!up || !up.ok) {
      console.log("stripe plan change refused", up ? up.status : "no reply", (uj.error && uj.error.code) || "");
      return Response.json({ error: "The plan could not be changed. Nobody was charged, and you are still on " + NAME[ch.from] + ". Try again in a minute." }, { status: 502 });
    }
    // pending_if_incomplete: the change waits on the payment for the difference and is dropped if that payment fails
    if (uj.pending_update) return Response.json({ error: "The payment for the difference did not go through, so you are still on " + NAME[ch.from] + ". Check the card on your plan under Manage or cancel plan, then try again." }, { status: 402 });
    console.log("osap plan change (stripe)", u.id, ch.from, "->", t);
    return Response.json({ changed: true, tier: t }, { headers: { "cache-control": "no-store" } });
  }

  // monthly unless the person chose yearly; a yearly ask with no yearly price set up is refused, never billed monthly instead
  const price = checkoutPrice(env.all, t, b.period === "year" ? "year" : "month");
  if (!price) return Response.json({ error: "Yearly billing for " + NAME[t] + " is not open yet. Nobody was charged; choose monthly instead." }, { status: 400 });
  const origin = new URL(req.url).origin;
  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers,
    body: form(sessionBody({ price, uid: u.id, email: u.email, origin, tax: env.tax, managed: env.managed, tos: env.tos, src: b.src })),
  }).catch(() => null);
  const j = res ? await res.json().catch(() => ({})) : {};
  if (!res || !res.ok || !j.url) {
    console.log("stripe checkout refused", res ? res.status : "no reply", (j.error && j.error.code) || "");
    return Response.json({ error: "Checkout could not be opened. Nobody was charged; try again in a minute." }, { status: 502 });
  }
  return Response.json({ url: j.url, test: env.test }, { headers: { "cache-control": "no-store" } });
};

/** The account's subscriptions Stripe knows: the one its plan records, and any carrying its id (Stripe Search, which can lag
    about a minute, so the recorded one is read directly too). null when the recorded one could not be read: then nothing is opened. */
async function liveSubs(u, headers) {
  const out = [], get = { method: "GET", headers: { authorization: headers.authorization, ...(headers["stripe-version"] ? { "stripe-version": headers["stripe-version"] } : {}) } };
  const rec = u.app_metadata && u.app_metadata.osap_plan && u.app_metadata.osap_plan.subscription;
  if (typeof rec === "string" && /^sub_[A-Za-z0-9]+$/.test(rec)) {
    const r = await fetch("https://api.stripe.com/v1/subscriptions/" + rec, get).catch(() => null);
    if (!r || (!r.ok && r.status !== 404)) return null;
    if (r.ok) out.push(await r.json().catch(() => null));
  }
  const q = searchQuery(u.id);
  if (q) {
    const r = await fetch("https://api.stripe.com/v1/subscriptions/search?limit=20&query=" + encodeURIComponent(q), get).catch(() => null);
    const j = r && r.ok ? await r.json().catch(() => null) : null;
    // Search refused (not offered on every account): the recorded subscription above still guards; a sale is not blocked for it
    if (j && Array.isArray(j.data)) out.push(...j.data);
    else console.log("stripe subscription search refused", r ? r.status : "no reply");
  }
  return out.filter(Boolean);
}

export const PAUSED = "Paid plans are not open right now. Nobody was charged, and a plan you already have carries on as before.";
export const config = { path: "/api/stripe-checkout" };
