// The Stripe backup checkout (tools/stripe.mjs, netlify/functions/stripe-checkout.mjs and stripe-webhook.mjs).
// Run from the repo root: node tests/stripe.test.mjs. The signing secret is made here for the test.
import { verifyStripeSignature, planFromStripeEvent, applyPlan, form, sessionBody, stripeEnv } from "../tools/stripe.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const enc = new TextEncoder();
async function sign(secret, t, raw) {
  const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(t + "." + raw))), (x) => x.toString(16).padStart(2, "0")).join("");
}

/* ---------- the signature ---------- */
const secret = "whsec_test_" + Math.random().toString(36).slice(2), now = 1_800_000_000, raw = '{"id":"evt_1"}';
const v1 = await sign(secret, now, raw);
ok(await verifyStripeSignature(raw, `t=${now},v1=${v1}`, secret, now), "a delivery signed with the secret is accepted");
ok(await verifyStripeSignature(raw, `t=${now},v1=deadbeef,v1=${v1}`, secret, now), "any of several v1 signatures (a secret being rolled) is accepted");
ok(!(await verifyStripeSignature(raw + " ", `t=${now},v1=${v1}`, secret, now)), "a changed body is refused");
ok(!(await verifyStripeSignature(raw, `t=${now},v1=${v1}`, "whsec_other", now)), "another secret is refused");
ok(!(await verifyStripeSignature(raw, `t=${now},v1=${v1}`, secret, now + 301)), "an old delivery (over five minutes) is refused");
ok(!(await verifyStripeSignature(raw, `t=${now}`, secret, now)), "a header without v1 is refused");
ok(!(await verifyStripeSignature(raw, `t=${now},v1=${v1}`, "", now)), "no secret set refuses everything");

/* ---------- what an event means for the plan ---------- */
const prices = { mid: ["price_mid_m", "price_mid_y"], full: ["price_full_m", "price_full_y"] };
const ev = (type, status, price, uid = "user-1", created = now) => ({ id: "evt", type, created, data: { object: { id: "sub_1", status, metadata: uid ? { osap_uid: uid } : {}, items: { data: [{ price: { id: price } }] } } } });
let p = planFromStripeEvent(ev("customer.subscription.created", "active", "price_full_y"), prices);
ok(p && p.uid === "user-1" && p.tier === "full" && p.subscription === "sub_1" && p.at === new Date(now * 1000).toISOString(), "an active yearly Full subscription gives Full");
ok(planFromStripeEvent(ev("customer.subscription.updated", "trialing", "price_mid_m"), prices).tier === "mid", "a Mid trial gives Mid");
ok(planFromStripeEvent(ev("customer.subscription.updated", "past_due", "price_mid_m"), prices).tier === "mid", "a late card keeps the plan for now");
ok(planFromStripeEvent(ev("customer.subscription.updated", "unpaid", "price_mid_m"), prices).tier === "free", "an unpaid subscription drops to Free");
p = planFromStripeEvent(ev("customer.subscription.deleted", "active", "price_full_m"), prices);
ok(p.tier === "free" && p.status === "canceled", "a deleted subscription drops to Free");
ok(planFromStripeEvent(ev("customer.subscription.created", "active", "price_someone_else"), prices).tier === "free", "a price that is not ours gives no plan");
ok(planFromStripeEvent(ev("customer.subscription.created", "active", "price_full_m", null), prices) === null, "a subscription without our user id is ignored");
ok(planFromStripeEvent({ type: "invoice.paid", data: { object: {} } }, prices) === null, "other events are ignored");

/* ---------- the plan lands in Identity the same way as Paddle's ---------- */
const meta = applyPlan({ roles: ["mid", "owner"] }, planFromStripeEvent(ev("customer.subscription.created", "active", "price_full_m"), prices));
ok(meta.roles.includes("full") && !meta.roles.includes("mid") && meta.roles.includes("owner"), "Full replaces Mid and other roles stay");
ok(applyPlan(meta, planFromStripeEvent(ev("customer.subscription.updated", "unpaid", "price_full_m", "user-1", now - 60), prices)) === null, "an event older than the last one applied is ignored");

/* ---------- the checkout request ---------- */
const body = form(sessionBody({ price: "price_full_m", uid: "user-1", email: "a@b.c", origin: "https://osap.example", tax: true }));
ok(body.includes("mode=subscription") && body.includes(encodeURIComponent("line_items[0][price]") + "=price_full_m"), "the session is a subscription for the chosen price");
ok(body.includes(encodeURIComponent("subscription_data[metadata][osap_uid]") + "=user-1"), "the user's id rides on the subscription");
ok(body.includes(encodeURIComponent("automatic_tax[enabled]") + "=true"), "Stripe Tax is on when switched on");
ok(!form(sessionBody({ price: "p", uid: "u", origin: "https://x", tax: false })).includes("automatic_tax"), "and off when not");
ok(body.includes("success_url=" + encodeURIComponent("https://osap.example/?checkout=done#settings")), "checkout comes back to the site");

const mp = form(sessionBody({ price: "p", uid: "u", origin: "https://x", tax: true, managed: true }));
ok(mp.includes(encodeURIComponent("managed_payments[enabled]") + "=true") && !mp.includes("automatic_tax"), "Managed Payments on: Stripe is the seller and automatic_tax is left out");
ok(mp.includes("billing_address_collection=required"), "Managed Payments asks for the billing address it needs for tax");

/* ---------- which keys switch it on ---------- */
const envOf = (o) => stripeEnv((k) => o[k]);
ok(!envOf({}).ok, "nothing set: no Stripe");
ok(!envOf({ STRIPE_SECRET_KEY: "sk_test_x" }).ok, "a key without prices: no Stripe");
ok(!envOf({ STRIPE_SECRET_KEY: "pk_live_x", STRIPE_PRICE_MID: "p" }).ok, "a publishable key is not a secret key");
let e = envOf({ STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PRICE_MID: "price_a, price_b", STRIPE_TAX: "on" });
ok(e.ok && e.test && e.prices.mid === "price_a" && e.prices.full === null && e.tax, "test key, the first Mid price opens checkout, tax on");
ok(envOf({ STRIPE_SECRET_KEY: "sk_live_x", STRIPE_PRICE_FULL: "p" }).test === false, "a live key is not a test");
e = envOf({ STRIPE_SECRET_KEY: "rk_live_x", STRIPE_PRICE_MID: "p" });
ok(e.ok && e.test === false, "a restricted live key (rk_live_, Full access except sensitive operations) works");
ok(envOf({ STRIPE_SECRET_KEY: "rk_test_x", STRIPE_PRICE_MID: "p" }).test === true, "a restricted test key is a test");
ok(envOf({ STRIPE_SECRET_KEY: "sk_live_x", STRIPE_PRICE_FULL: "p", STRIPE_MANAGED: "on" }).managed === true, "STRIPE_MANAGED=on switches Managed Payments on");

if (fails) { console.error(fails + " failed"); process.exit(1); }
console.log("all passed");
