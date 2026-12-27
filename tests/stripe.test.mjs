// The Stripe backup checkout (tools/stripe.mjs, netlify/functions/stripe-checkout.mjs and stripe-webhook.mjs).
// Run from the repo root: node tests/stripe.test.mjs. The signing secret is made here for the test.
import { srcTag, checkoutPrice, verifyStripeSignature, planFromStripeEvent, applyPlan, form, sessionBody, stripeEnv, teamFromStripeEvent, couponBody, teamSessionBody, seatsUpdateBody, planOfSub, livePersonal, planChange, upgradeBody, searchQuery, unusedRefund, paidIntentOf, retirePersonalPlan, seatReplacesPlan, otherPlansByEmail, retireOtherPlan } from "../tools/stripe.mjs";
import { testAccounts, isTestAccount, eventCounts, isTestEvent, checkoutRefusal } from "../tools/test_accounts.mjs";
import { quote } from "../tools/tiers.mjs";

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

/* ---------- the plan lands in Identity ---------- */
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

/* plan links (2026-12-17): the link's tag rides on the session and the subscription; anything but a short word is dropped */
ok(srcTag("CT02") === "ct02" && srcTag("li-2026-12-21") === "li-2026-12-21", "a plan link's tag is kept as a short lowercase word");
ok(srcTag("") === null && srcTag(null) === null && srcTag("a b") === null && srcTag("x@y.z") === null && srcTag("-x") === null && srcTag("a".repeat(33)) === null, "an empty, spaced, email-like, dash-first or long tag is dropped");
const tagged = form(sessionBody({ price: "p", uid: "u", origin: "https://x", src: "ct02" }));
ok(tagged.includes(encodeURIComponent("subscription_data[metadata][osap_src]") + "=ct02") && tagged.includes(encodeURIComponent("metadata[osap_src]") + "=ct02") && tagged.includes(encodeURIComponent("subscription_data[metadata][osap_uid]") + "=u"), "a plan link's tag rides on the session and the subscription, beside the user's id");
ok(!body.includes("osap_src") && !form(sessionBody({ price: "p", uid: "u", origin: "https://x", src: "<script>" })).includes("osap_src"), "no tag, or a bad one: nothing extra is sent to Stripe");

/* yearly first (2026-12-17): the second listed price is the yearly one; a yearly ask with none set up opens nothing */
const allP = { mid: ["pm_m"], full: ["pf_m", "pf_y"] };
ok(checkoutPrice(allP, "full", "year") === "pf_y" && checkoutPrice(allP, "full", "month") === "pf_m" && checkoutPrice(allP, "full") === "pf_m", "checkout price: yearly takes the second listed price, anything else the first");
ok(checkoutPrice(allP, "mid", "year") === null && checkoutPrice(allP, "team", "month") === null, "checkout price: yearly with no yearly price, or an unknown plan, opens nothing (never billed monthly instead)");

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
ok(envOf({ STRIPE_SECRET_KEY: "sk_live_x", STRIPE_PRICE_FULL: "p", STRIPE_MANAGED: "on" }).managed === true, "STRIPE_MANAGED=on switches Managed Payments on");

ok(envOf({ STRIPE_SECRET_KEY: "sk_live_x", STRIPE_PRICE_FULL: "p" }).tos === false && envOf({ STRIPE_SECRET_KEY: "sk_live_x", STRIPE_PRICE_FULL: "p", STRIPE_TOS: "on" }).tos === true, "STRIPE_TOS=on switches on Stripe's own Terms box");
ok(form(sessionBody({ price: "p", uid: "u", origin: "https://x", tos: true })).includes("consent_collection%5Bterms_of_service%5D=required") && !form(sessionBody({ price: "p", uid: "u", origin: "https://x" })).includes("consent_collection"), "the checkout asks for Stripe's Terms box only when switched on");
ok(envOf({ STRIPE_SECRET_KEY: "sk_live_x", STRIPE_PRICE_FULL: "p" }).teams === true && envOf({ STRIPE_SECRET_KEY: "sk_live_x", STRIPE_PRICE_FULL: "p", STRIPE_TEAMS: "off" }).teams === false, "team checkout is on with Stripe, and STRIPE_TEAMS=off closes it");

/* ---------- payment test accounts (tools/test_accounts.mjs) ---------- */
{
  const get = (k) => ({ OSAP_TEST_ACCOUNTS: " QA@Example.com, kel+qa@example.com ,not-an-email" })[k];
  ok(testAccounts(get).size === 2 && isTestAccount({ email: "qa@example.com" }, get) && isTestAccount("KEL+qa@example.com", get) && !isTestAccount({ email: "buyer@example.com" }, get) && !isTestAccount({}, get), "test accounts: listed emails only, any letter case");
  ok(testAccounts(() => undefined).size === 0 && !isTestAccount("qa@example.com", () => undefined), "no list set: no account is a test account");
  const sb = (meta, livemode) => ({ type: "customer.subscription.created", livemode, data: { object: { metadata: meta } } });
  ok(eventCounts(sb({ osap_uid: "u" }, true)) && eventCounts(sb({ osap_uid: "u" })) && !eventCounts(sb({ osap_uid: "u" }, false)) && eventCounts(sb({ osap_uid: "u", osap_test: "1" }, false)),
    "a live event counts; a sandbox event counts only when a test account made it");
  ok(isTestEvent(sb({}, false)) && isTestEvent(sb({ osap_test: "1" }, true)) && !isTestEvent(sb({}, true)), "a test payment: sandbox, or marked osap_test");
  ok(/test account/.test(checkoutRefusal(true, { ok: true, test: false })) && checkoutRefusal(true, { ok: true, test: true }) === null && checkoutRefusal(false, { ok: true, test: false }) === null, "a test account cannot pay with a live key, only on the test copy");
  const tb = new URLSearchParams(form(sessionBody({ price: "p", uid: "u", origin: "https://x", test: true }))), nb = new URLSearchParams(form(sessionBody({ price: "p", uid: "u", origin: "https://x" })));
  ok(tb.get("metadata[osap_test]") === "1" && tb.get("subscription_data[metadata][osap_test]") === "1" && !nb.has("metadata[osap_test]") && !nb.has("subscription_data[metadata][osap_test]"), "a test account's checkout is marked osap_test on the session and the subscription, nobody else's");
  const tq = { seats: 3, lines: [{ key: "team_month", qty: 3, unit: 3900 }] }, pq = { seats: 25, lines: [{ key: "pilot", qty: 1, unit: 250000 }] };
  ok(new URLSearchParams(form(teamSessionBody({ team: "team-x", plan: "team", interval: "month", q: tq, origin: "https://x", test: true }))).get("subscription_data[metadata][osap_test]") === "1" &&
    new URLSearchParams(form(teamSessionBody({ team: "team-x", plan: "pilot", interval: "once", q: pq, origin: "https://x", test: true }))).get("payment_intent_data[metadata][osap_test]") === "1" &&
    !new URLSearchParams(form(teamSessionBody({ team: "team-x", plan: "team", interval: "month", q: tq, origin: "https://x" }))).has("metadata[osap_test]"), "a test team's checkout is marked osap_test (the pilot on its payment)");
  const tev = (meta, livemode) => ({ id: "evt_t", type: "customer.subscription.created", livemode, created: 1, data: { object: { id: "sub_t", status: "active", metadata: { osap_team: "team-" + "a".repeat(32), osap_plan: "team", osap_seats: "3", osap_launch: "1", ...meta }, items: { data: [] } } } });
  ok(teamFromStripeEvent(tev({}, false)).test === true && teamFromStripeEvent(tev({ osap_test: "1" }, true)).test === true && teamFromStripeEvent(tev({}, true)).test === false, "a team event says when it is a test, so it never takes a launch place");
}

/* ---------- Team, Organisation and pilot ---------- */
const TID = "team-" + "a".repeat(32);
const sub = (type, status, meta, items, created = now) => ({ id: "evt_t", type, created, data: { object: { id: "sub_t", status, metadata: meta, items: { data: items } } } });
let te = teamFromStripeEvent(sub("customer.subscription.created", "active", { osap_team: TID, osap_plan: "team", osap_interval: "year", osap_seats: "5", osap_launch: "1" }, [{ quantity: 5, current_period_end: now + 86400 }]));
ok(te && te.kind === "subscription" && te.team === TID && te.seats === 5 && te.interval === "year" && te.launch && te.periodEnds === new Date((now + 86400) * 1000).toISOString(), "a team subscription event: team, seats, interval, launch offer, period end from the item");
te = teamFromStripeEvent(sub("customer.subscription.updated", "active", { osap_team: TID, osap_plan: "org", osap_interval: "year", osap_seats: "30" }, [{ quantity: 1 }, { quantity: 5 }]));
ok(te.plan === "org" && te.seats === 30, "an Organisation's seats come from the subscription's seat count");
te = teamFromStripeEvent(sub("customer.subscription.updated", "active", { osap_team: TID, osap_plan: "team", osap_interval: "month", osap_seats: "3", osap_launch: "0" }, [{ quantity: 3 }]));
ok(te && !te.launch && te.launchBack, "metadata osap_launch \"0\" hands the launch place back; \"1\" or none does not");
ok(!teamFromStripeEvent(sub("customer.subscription.updated", "active", { osap_team: TID, osap_plan: "team", osap_seats: "3", osap_launch: "1" }, [])).launchBack, "the launch offer in use is not handed back");
ok(teamFromStripeEvent(sub("customer.subscription.deleted", "active", { osap_team: TID, osap_plan: "team", osap_seats: "3" }, [])).status === "canceled", "a deleted team subscription is canceled");
ok(teamFromStripeEvent(sub("customer.subscription.created", "active", { osap_uid: "user-1" }, [])) === null, "a personal plan's event is no team's");
ok(teamFromStripeEvent(sub("customer.subscription.created", "active", { osap_team: "team-x" }, [])) === null, "a malformed team id is ignored");
const pilotEv = (status) => ({ id: "evt_p", type: "checkout.session.completed", created: now, data: { object: { id: "cs_p", mode: "payment", payment_status: status, payment_intent: "pi_1", metadata: { osap_team: TID, osap_plan: "pilot" } } } });
te = teamFromStripeEvent(pilotEv("paid"));
ok(te && te.kind === "pilot" && te.transaction === "pi_1", "a paid pilot's checkout starts the pilot");
ok(teamFromStripeEvent(pilotEv("unpaid")) === null, "an unpaid pilot checkout starts nothing");

const qt = quote("team", "month", 4, { launch: true });
ok(couponBody(qt, TID).percent_off === 30 && couponBody(qt, TID).duration === "repeating" && couponBody(qt, TID).duration_in_months === 12, "monthly Team launch offer: 30% for 12 months");
ok(couponBody(quote("team", "year", 3, { launch: true }), TID).duration === "once", "yearly launch offer: off the first charge");
const qc = quote("org", "year", 30, { credit: true });
ok(couponBody(qc, TID).amount_off === 250000 && couponBody(qc, TID).currency === "usd", "the pilot credit is US$2,500 off the first Organisation year");
ok(couponBody(quote("team", "year", 3), TID) === null, "no discount, no coupon");
const ps = new URLSearchParams(form(teamSessionBody({ team: TID, plan: "pilot", interval: "once", q: quote("pilot", "once"), origin: "https://x", managed: true })));
ok(ps.get("mode") === "payment" && ps.get("line_items[0][price_data][unit_amount]") === "250000" && !ps.has("line_items[0][price_data][recurring][interval]") && ps.get("payment_intent_data[metadata][osap_team]") === TID, "the pilot is a one-off US$2,500 payment with the team on it");
const os = new URLSearchParams(form(teamSessionBody({ team: TID, plan: "org", interval: "year", q: qc, origin: "https://x", managed: true, coupon: "c1" })));
ok(os.get("line_items[0][price_data][unit_amount]") === "1200000" && os.get("line_items[1][quantity]") === "5" && os.get("line_items[1][price_data][unit_amount]") === "40000" && os.get("success_url") === "https://x/?checkout=team#settings", "Organisation, 30 seats: the base and 5 extra seats, back to the team page");
const oSub = { items: { data: [{ id: "si_b", quantity: 1, price: { unit_amount: 1200000, product: "prod_b" } }] } };
let ub = new URLSearchParams(form(seatsUpdateBody(oSub, quote("org", "year", 27), { org_seat: "prod_s" })));
ok(ub.get("items[0][id]") === "si_b" && ub.get("items[1][quantity]") === "2" && ub.get("items[1][price_data][product]") === "prod_s" && ub.get("items[1][price_data][unit_amount]") === "40000", "Organisation from 25 to 27 seats: a new seat item for 2");
ub = new URLSearchParams(form(seatsUpdateBody({ items: { data: [...oSub.items.data, { id: "si_s", quantity: 2, price: { unit_amount: 40000 } }] } }, quote("org", "year", 25))));
ok(ub.get("items[1][id]") === "si_s" && ub.get("items[1][deleted]") === "true", "back to 25 seats: the seat item is dropped");

/* ---------- changing a plan never opens a second subscription (2026-12-08) ---------- */
const all = { mid: ["price_mid_m", "price_mid_y"], full: ["price_full_m", "price_full_y"] };
const psub = (id, status, price, meta = { osap_uid: "user-1" }) => ({ id, status, metadata: meta, items: { data: [{ id: "si_" + id, price: { id: price } }] } });
ok(JSON.stringify(planOfSub(psub("s", "active", "price_mid_y"), all)) === JSON.stringify({ tier: "mid", item: "si_s", slot: 1 }), "a yearly Mid subscription: Mid, its item, the yearly slot");
let live = livePersonal([psub("a", "active", "price_mid_m"), psub("a", "active", "price_mid_m"), psub("b", "canceled", "price_full_m"), psub("c", "active", "price_x"), psub("d", "active", "price_full_m", { osap_team: "team-" + "a".repeat(32) })], all);
ok(live.length === 1 && live[0].id === "a", "live personal subscriptions: duplicates, canceled ones, other prices and team subscriptions left out");
ok(planChange([], "full", all).kind === "checkout", "no live subscription: checkout as before");
let ch = planChange(livePersonal([psub("a", "active", "price_mid_m")], all), "full", all);
ok(ch.kind === "upgrade" && ch.sub === "a" && ch.item === "si_a" && ch.price === "price_full_m" && ch.from === "mid", "monthly Mid to Full: the same subscription moves to the monthly Full price");
ch = planChange(livePersonal([psub("a", "past_due", "price_mid_y")], all), "full", all);
ok(ch.kind === "upgrade" && ch.price === "price_full_y", "yearly Mid to Full keeps yearly billing");
ok(planChange(livePersonal([psub("a", "active", "price_full_m")], all), "mid", all).kind === "portal", "Full to Mid: no checkout, the customer portal changes the plan they have");
ok(planChange(livePersonal([psub("a", "trialing", "price_full_y")], all), "full", all).kind === "have", "Full choosing Full: already has it");
ok(planChange(livePersonal([psub("a", "active", "price_mid_m"), psub("b", "active", "price_full_m")], all), "full", all).kind === "support", "two live subscriptions already: nothing charged, support sorts it out");
ok(planChange(livePersonal([psub("a", "active", "price_mid_y")], { mid: all.mid, full: [] }), "full", all).kind === "upgrade" && planChange(livePersonal([psub("a", "active", "price_mid_y")], all), "full", { mid: all.mid, full: ["price_full_m"] }).price === "price_full_m", "no yearly Full price set: the first Full price is used");
const ubody = new URLSearchParams(form(upgradeBody("si_a", "price_full_m")));
ok(ubody.get("items[0][id]") === "si_a" && ubody.get("items[0][price]") === "price_full_m" && ubody.get("proration_behavior") === "always_invoice" && ubody.get("payment_behavior") === "pending_if_incomplete", "the upgrade: same item, new price, difference invoiced now, kept only if paid");
ok(searchQuery("1dd8c8ea-64b4-413f-b95d-46e6cabff055") === "metadata['osap_uid']:'1dd8c8ea-64b4-413f-b95d-46e6cabff055'" && searchQuery("x' OR status:'active") === null, "only a plain account id goes into a Stripe search query");
ok(envOf({ STRIPE_SECRET_KEY: "sk_live_x", STRIPE_PRICE_MID: "a, b", STRIPE_PRICE_FULL: "c" }).all.mid[1] === "b", "the environment lists every price, monthly and yearly");

/* ---------- the webhook: a second subscription ending does not take the plan away ---------- */
let m2 = applyPlan({ roles: [] }, planFromStripeEvent(ev("customer.subscription.created", "active", "price_full_m"), prices));
const other = { id: "evt", type: "customer.subscription.deleted", created: now + 10, data: { object: { id: "sub_2", status: "canceled", metadata: { osap_uid: "user-1" }, items: { data: [{ price: { id: "price_mid_m" } }] } } } };
ok(applyPlan(m2, planFromStripeEvent(other, prices)) === null, "Full on sub_1, then a second subscription sub_2 is canceled: Full stays");
const own = { ...ev("customer.subscription.deleted", "canceled", "price_full_m"), created: now + 20 };
ok(applyPlan(m2, planFromStripeEvent(own, prices)).roles.includes("full") === false, "the recorded subscription itself canceled: back to Free");
const upg = { ...ev("customer.subscription.updated", "active", "price_full_m"), created: now + 30 };
const midMeta = applyPlan({ roles: [] }, planFromStripeEvent(ev("customer.subscription.created", "active", "price_mid_m"), prices));
ok(applyPlan(midMeta, planFromStripeEvent(upg, prices)).roles.includes("full"), "Mid changed to Full on the same subscription: Full");

/* ---------- the checkout function, against a Stripe stand-in ---------- */
{
  const envv = { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PRICE_MID: "price_mid_m,price_mid_y", STRIPE_PRICE_FULL: "price_full_m,price_full_y", STRIPE_MANAGED: "on" };
  globalThis.Netlify = { env: { get: (k) => envv[k] } };
  const CO = (await import("../netlify/functions/stripe-checkout.mjs")).default;
  const { TERMS_VERSION } = await import("../tools/terms.mjs");
  const T = { osap_terms: { version: TERMS_VERSION, at: "2026-12-07T00:00:00.000Z" } }; // the Terms box ticked (tools/terms.mjs)
  let stripeSubs = [], calls = [], user = { id: "1dd8c8ea-64b4-413f-b95d-46e6cabff055", email: "a@b.c", app_metadata: { ...T } }, searchOk = true, payFails = false;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), mth = init.method || "GET";
    calls.push(mth + " " + u.replace("https://api.stripe.com/v1", ""));
    if (u.endsWith("/.netlify/identity/user")) return Response.json(user);
    if (u.includes("/v1/subscriptions/search")) return searchOk ? Response.json({ data: stripeSubs }) : Response.json({ error: { code: "feature_not_enabled" } }, { status: 400 });
    const m = /\/v1\/subscriptions\/([^/?]+)$/.exec(u);
    if (m && mth === "GET") { const s = stripeSubs.find((x) => x.id === m[1]); return s ? Response.json(s) : Response.json({ error: {} }, { status: 404 }); }
    if (m && mth === "POST") {
      const f = new URLSearchParams(init.body), s = stripeSubs.find((x) => x.id === m[1]);
      if (payFails) return Response.json({ ...s, pending_update: { subscription_items: [] } });
      s.items.data[0].price.id = f.get("items[0][price]"); return Response.json(s);
    }
    if (u.endsWith("/v1/checkout/sessions")) return Response.json({ id: "cs_1", url: "https://checkout.stripe.test/cs_1" });
    return new Response("{}", { status: 404 });
  };
  const call = async (body) => { const r = await CO(new Request("https://osap.test/api/stripe-checkout", { method: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify(body) })); return { status: r.status, j: await r.json() }; };
  let r = await call({ tier: "mid" });
  ok(r.status === 200 && r.j.url && calls.includes("POST /checkout/sessions"), "function: a Free account gets Stripe's checkout");
  stripeSubs = [psub("sub_m", "active", "price_mid_m", { osap_uid: user.id })]; user.app_metadata = { ...T, ...{ osap_plan: { subscription: "sub_m", status: "active", tier: "mid" } } }; calls = [];
  r = await call({ tier: "full" });
  ok(r.status === 200 && r.j.confirm && r.j.confirm.from === "mid" && r.j.confirm.to === "full" && !calls.some((c) => c.startsWith("POST")), "function: Mid choosing Full is asked to confirm, nothing changed, no checkout");
  r = await call({ tier: "full", confirm: true });
  ok(r.status === 200 && r.j.changed && r.j.tier === "full" && stripeSubs.length === 1 && stripeSubs[0].items.data[0].price.id === "price_full_m" && !calls.includes("POST /checkout/sessions"), "function: confirmed, the one subscription moves to Full; no second subscription");
  r = await call({ tier: "full" });
  ok(r.status === 409 && /already have the Full/.test(r.j.error), "function: choosing Full again: already have it");
  r = await call({ tier: "mid" });
  ok(r.status === 409 && r.j.portal && !calls.includes("POST /checkout/sessions"), "function: Full choosing Mid goes to the customer portal, no checkout");
  // the webhook has not recorded the plan yet (bought a moment ago): Stripe Search still finds it
  stripeSubs = [psub("sub_m2", "active", "price_mid_y", { osap_uid: user.id })]; user.app_metadata = { ...T, ...{} }; calls = [];
  r = await call({ tier: "full" });
  ok(r.status === 200 && r.j.confirm && !calls.includes("POST /checkout/sessions"), "function: a subscription found only by search still blocks a second checkout");
  payFails = true;
  r = await call({ tier: "full", confirm: true });
  ok(r.status === 402 && /still on Mid/.test(r.j.error), "function: the payment for the difference fails: still Mid, said plainly");
  payFails = false;
  stripeSubs.push(psub("sub_f2", "active", "price_full_m", { osap_uid: user.id }));
  r = await call({ tier: "full" });
  ok(r.status === 409 && /more than one/.test(r.j.error), "function: an account already double-billed is sent to support, nothing charged");
  // Search refused on the account: the recorded subscription still guards, and a Free account can still buy
  searchOk = false; stripeSubs = [psub("sub_m", "active", "price_mid_m", { osap_uid: user.id })]; user.app_metadata = { ...T, ...{ osap_plan: { subscription: "sub_m", status: "active", tier: "mid" } } };
  r = await call({ tier: "full" });
  ok(r.status === 200 && r.j.confirm, "function: Search refused, the recorded subscription still stops a second checkout");
  user.app_metadata = { ...T, ...{} }; stripeSubs = []; calls = [];
  r = await call({ tier: "mid" });
  ok(r.status === 200 && r.j.url, "function: Search refused, a Free account can still buy");
}

/* ---------- a team seat replaces a personal plan ---------- */
{
  ok(unusedRefund(1000, 0, 100, 25) === 750, "refund: three quarters of the period left gives back three quarters");
  ok(unusedRefund(999, 0, 100, 1) === 989, "refund: rounded down, never more than paid");
  ok(unusedRefund(1000, 0, 100, 100) === 0 && unusedRefund(1000, 0, 100, 150) === 0, "refund: nothing once the period is over");
  ok(unusedRefund(0, 0, 100, 10) === 0 && unusedRefund(1000, 100, 100, 50) === 0, "refund: nothing paid or a bad period gives nothing");
  ok(unusedRefund(1000, 50, 100, 10) === 1000, "refund: a clock before the period start never refunds more than paid");
  ok(paidIntentOf({ payments: { data: [{ status: "open", payment: { payment_intent: "pi_x" } }, { status: "paid", payment: { payment_intent: "pi_ok" } }] } }) === "pi_ok", "intent: the paid payment of a basil invoice");
  ok(paidIntentOf({ payments: { data: [] }, payment_intent: "pi_old" }) === "pi_old", "intent: an older invoice shape still works");
  ok(paidIntentOf(null) === null && paidIntentOf({ payments: { data: [{ status: "open", payment: { payment_intent: "pi_x" } }] } }) === null, "intent: nothing paid gives none");

  const ENV = { ok: true, key: "sk_test_x", managed: true, all: { mid: ["price_mid_m", "price_mid_y"], full: ["price_full_m", "price_full_y"] } };
  const NOW = 1_800_000_000_000, S = NOW / 1000;
  const user = (plan) => ({ id: "user-1", app_metadata: { osap_plan: plan } });
  const PLAN = { tier: "mid", status: "active", subscription: "sub_mid1" };
  const subObj = (over = {}) => ({ id: "sub_mid1", status: "active", metadata: { osap_uid: "user-1" },
    items: { data: [{ price: { id: "price_mid_y" }, current_period_start: S - 25 * 86400, current_period_end: S + 75 * 86400 }] },
    latest_invoice: { amount_paid: 5000, currency: "usd", payments: { data: [{ status: "paid", payment: { payment_intent: "pi_mid1" } }] } }, ...over });
  const fake = (sub) => { const calls = []; const f = async (url, o) => { calls.push({ url, method: o.method, body: o.body || "", idem: o.headers["idempotency-key"] || null });
    if (o.method === "GET") return new Response(JSON.stringify(sub), { status: 200 });
    if (o.method === "DELETE") return new Response(JSON.stringify({ id: sub.id, status: "canceled" }), { status: 200 });
    return new Response(JSON.stringify({ id: "re_1", status: "succeeded" }), { status: 200 }); }; f.calls = calls; return f; };

  let f = fake(subObj()), r = await retirePersonalPlan(ENV, user(PLAN), f, NOW);
  ok(r && r.tier === "mid" && r.refunded === 3750 && r.currency === "usd" && r.subscription === "sub_mid1", "retire: a yearly Mid 25 days in is canceled and three quarters refunded");
  const del = f.calls.find((c) => c.method === "DELETE"), ref = f.calls.find((c) => c.url.endsWith("/refunds"));
  ok(del && del.url.endsWith("/subscriptions/sub_mid1") && del.idem === "osap-retire-sub_mid1", "retire: cancels that subscription at once, with an idempotency key");
  ok(ref && ref.idem === "osap-retire-refund-sub_mid1" && /payment_intent=pi_mid1/.test(ref.body) && /amount=3750/.test(ref.body) && /osap_reason%5D=team_seat|osap_reason\]=team_seat/.test(decodeURIComponent(ref.body).replace(/%5D/g, "]")), "retire: refunds the paid intent by the unused amount, keyed and tagged");

  f = fake(subObj({ metadata: { osap_uid: "someone-else" } }));
  ok((await retirePersonalPlan(ENV, user(PLAN), f, NOW)) === null && !f.calls.some((c) => c.method !== "GET"), "retire: a subscription of another account is never touched");
  f = fake(subObj({ metadata: { osap_uid: "user-1", osap_team: "team-" + "a".repeat(32) } }));
  ok((await retirePersonalPlan(ENV, user(PLAN), f, NOW)) === null && !f.calls.some((c) => c.method !== "GET"), "retire: a team's subscription is never touched");
  f = fake(subObj({ items: { data: [{ price: { id: "price_other" } }] } }));
  ok((await retirePersonalPlan(ENV, user(PLAN), f, NOW)) === null && f.calls.length === 1, "retire: a price that is not Mid or Full is left alone");
  f = fake(subObj({ status: "canceled" }));
  ok((await retirePersonalPlan(ENV, user(PLAN), f, NOW)) === null && f.calls.length === 1, "retire: an already canceled subscription is left alone");
  f = fake(subObj());
  ok((await retirePersonalPlan(ENV, user({ ...PLAN, status: "canceled" }), f, NOW)) === null && f.calls.length === 0, "retire: no live personal plan recorded means no Stripe call at all");
  ok((await retirePersonalPlan(ENV, user({ ...PLAN, subscription: "sub_x/../customers" }), f, NOW)) === null && f.calls.length === 0, "retire: a malformed subscription id is refused");
  ok((await retirePersonalPlan({ ok: false }, user(PLAN), f, NOW)) === null && f.calls.length === 0, "retire: no Stripe set up does nothing");
  f = fake(subObj({ latest_invoice: { amount_paid: 0, currency: "usd", payments: { data: [] } } }));
  r = await retirePersonalPlan(ENV, user(PLAN), f, NOW);
  ok(r && r.refunded === 0 && !f.calls.some((c) => c.url.endsWith("/refunds")), "retire: nothing paid (a trial) cancels with no refund");

  // the writeSeats hook: cancels, then leaves the one-time notice; a Stripe failure never throws
  const meta = { osap_plan: PLAN, osap_seat: { team: "team-" + "b".repeat(32), until: "2099-01-01T00:00:00.000Z" } };
  const admin = { saved: null, getUser: async () => ({ id: "user-1", appMetadata: meta }), updateUser: async (id, b) => { admin.saved = b; } };
  f = fake(subObj());
  await seatReplacesPlan(admin, ENV, f)(user(PLAN), meta.osap_seat);
  const n = admin.saved && admin.saved.app_metadata.osap_notice;
  ok(n && n.kind === "seat_replaced_plan" && n.tier === "mid" && n.refunded > 0 && n.team === meta.osap_seat.team && admin.saved.app_metadata.osap_seat === meta.osap_seat, "hook: leaves the notice and keeps the seat");
  admin.saved = null;
  const broken = async () => new Response('{"error":{"code":"resource_missing"}}', { status: 404 });
  await seatReplacesPlan(admin, ENV, broken)(user(PLAN), meta.osap_seat);
  ok(admin.saved === null, "hook: Stripe refusing leaves the account as it is and does not throw");
}

/* ---------- a paid plan on another OSAP login: found by billing email, asked once, canceled only on a yes ---------- */
{
  const ENV = { ok: true, key: "sk_test_x", managed: true, all: { mid: ["price_mid_m", "price_mid_y"], full: ["price_full_m", "price_full_y"] } };
  const NOW = 1_800_000_000_000, S = NOW / 1000;
  const subOf = (id, uid, over = {}) => ({ id, status: "active", metadata: { osap_uid: uid }, customer: { id: "cus_old", email: "Me@Work.org" },
    items: { data: [{ price: { id: "price_mid_m" }, current_period_start: S - 10 * 86400, current_period_end: S + 20 * 86400 }] },
    latest_invoice: { amount_paid: 600, currency: "usd", payments: { data: [{ status: "paid", payment: { payment_intent: "pi_" + id } }] } }, ...over });
  const world = { customers: [{ id: "cus_old", email: "me@work.org" }, { id: "cus_x", email: "someone@else.org" }],
    subs: { cus_old: [subOf("sub_old", "old-login"), subOf("sub_mine", "new-login"), subOf("sub_team", "old-login", { metadata: { osap_uid: "old-login", osap_team: "team-" + "a".repeat(32) } }), subOf("sub_gone", "old-login", { status: "canceled" })], cus_x: [subOf("sub_x", "x", { customer: { id: "cus_x", email: "someone@else.org" } })] } };
  const calls = [];
  const fake = async (url, o) => {
    calls.push({ url, method: o.method, idem: o.headers["idempotency-key"] || null, body: o.body || "" });
    const u = new URL(url);
    if (u.pathname === "/v1/customers/search") { const q = u.searchParams.get("query"); return Response.json({ data: world.customers.filter((c) => q === "email:'" + c.email + "'") }); }
    if (u.pathname === "/v1/subscriptions" && o.method === "GET") return Response.json({ data: world.subs[u.searchParams.get("customer")] || [] });
    const sm = /^\/v1\/subscriptions\/(sub_\w+)$/.exec(u.pathname);
    if (sm && o.method === "GET") { const all = Object.values(world.subs).flat(); const x = all.find((y) => y.id === sm[1]); return x ? Response.json(x) : Response.json({ error: { code: "resource_missing" } }, { status: 404 }); }
    if (sm && o.method === "DELETE") return Response.json({ id: sm[1], status: "canceled" });
    if (u.pathname === "/v1/refunds") return Response.json({ id: "re_1" });
    return Response.json({ error: {} }, { status: 404 });
  };
  const found = await otherPlansByEmail(ENV, " ME@work.org ", "new-login", fake);
  ok(JSON.stringify(found) === JSON.stringify([{ subscription: "sub_old", tier: "mid" }]), "other login: finds the live Mid billed to this email on the old login, not this login's own, a team's or an ended one " + JSON.stringify(found));
  ok(!calls.some((c) => c.method !== "GET"), "other login: looking changes nothing");
  ok((await otherPlansByEmail(ENV, "x' OR email:'someone@else.org", "new-login", fake)).length === 0, "other login: an email that could change the search is refused");
  ok((await otherPlansByEmail(ENV, "nobody@none.org", "new-login", fake)).length === 0 && (await otherPlansByEmail({ ok: false }, "me@work.org", "new-login", fake)).length === 0, "other login: no customer, or no Stripe, finds nothing");
  const me = { id: "new-login", email: "me@work.org", confirmed_at: "2026-12-01T00:00:00Z" };
  calls.length = 0;
  let r = await retireOtherPlan(ENV, me, "sub_old", fake, NOW);
  ok(r && r.tier === "mid" && r.refunded === 400 && r.subscription === "sub_old", "on a yes: the old login's Mid is canceled and the unused two thirds refunded");
  ok(calls.some((c) => c.method === "DELETE" && c.idem === "osap-retire-sub_old") && calls.some((c) => c.url.endsWith("/refunds") && c.idem === "osap-retire-refund-sub_old" && /team_seat_other_login/.test(decodeURIComponent(c.body))), "on a yes: keyed cancel and refund, tagged as another login");
  calls.length = 0;
  ok((await retireOtherPlan(ENV, me, "sub_x", fake, NOW)) === null && !calls.some((c) => c.method !== "GET"), "never a subscription billed to someone else's email");
  ok((await retireOtherPlan(ENV, me, "sub_mine", fake, NOW)) === null, "never this login's own (the seat path handles it)");
  ok((await retireOtherPlan(ENV, me, "sub_team", fake, NOW)) === null && (await retireOtherPlan(ENV, me, "sub_gone", fake, NOW)) === null, "never a team's, never an ended one");
  ok((await retireOtherPlan(ENV, { ...me, confirmed_at: null }, "sub_old", fake, NOW)) === null && (await retireOtherPlan(ENV, me, "sub_x/../y", fake, NOW)) === null, "an unconfirmed email or a malformed id does nothing");
  ok(!calls.some((c) => c.method !== "GET"), "none of those changed anything");

  // the hook asks (writes the offer) and never cancels the other login by itself
  const meta = { osap_seat: { team: "team-" + "b".repeat(32), until: "2099-01-01T00:00:00.000Z" } };
  const admin = { saved: null, getUser: async () => ({ id: "new-login", appMetadata: meta }), updateUser: async (id, b) => { admin.saved = b; } };
  calls.length = 0;
  await seatReplacesPlan(admin, ENV, fake)({ ...me, appMetadata: meta }, meta.osap_seat);
  const off = admin.saved && admin.saved.app_metadata.osap_offer;
  ok(off && off.kind === "other_plans" && off.plans.length === 1 && off.plans[0].subscription === "sub_old" && !admin.saved.app_metadata.osap_notice, "seat starts: the other login's plan is put to the person as a question");
  ok(!calls.some((c) => c.method !== "GET"), "seat starts: nothing on the other login is canceled without a yes");

  // the account function: the answer
  globalThis.Netlify = { env: { get: () => "" } };
  const fnA = await import("../netlify/functions/osap-account.mjs");
  let store = { "new-login": { osap_offer: off } };
  fnA.useIdentity(() => ({ getUser: async (id) => ({ id, appMetadata: store[id] }), updateUser: async (id, b) => { store[id] = b.app_metadata; } }));
  fnA.useFetch(fake);
  fnA.useEnv((k) => ({ STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PRICE_MID: "price_mid_m", STRIPE_PRICE_MID_YEAR: "price_mid_y", STRIPE_PRICE_FULL: "price_full_m", STRIPE_PRICE_FULL_YEAR: "price_full_y", STRIPE_MANAGED: "on" })[k]);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, o = {}) => String(u).endsWith("/.netlify/identity/user")
    ? ((o.headers || {}).authorization === "Bearer tok-me" ? Response.json(me) : new Response("{}", { status: 401 })) : realFetch(u, o);
  const post = (tok, body) => fnA.default(new Request("https://osap.test/api/osap-account", { method: "POST", headers: { authorization: "Bearer " + tok, "content-type": "application/json" }, body: JSON.stringify(body) }));
  ok((await post("tok-nobody", { offer: "cancel" })).status === 401, "answer: signed out is refused");
  ok((await post("tok-me", { offer: "maybe" })).status === 400, "answer: only cancel or keep");
  calls.length = 0;
  let res = await post("tok-me", { offer: "keep" });
  ok(res.status === 200 && !store["new-login"].osap_offer && !calls.some((c) => c.method !== "GET"), "answer keep: nothing canceled, not asked again");
  store["new-login"] = { osap_offer: off, roles: ["x"] };
  res = await post("tok-me", { offer: "cancel" }); const j = await res.json();
  ok(res.status === 200 && j.done.length === 1 && j.done[0].refunded > 0 && !store["new-login"].osap_offer && store["new-login"].roles[0] === "x", "answer cancel: the old login's plan is canceled and refunded, the question cleared, the rest kept " + JSON.stringify(j));
  globalThis.fetch = realFetch;
}

if (fails) { console.error(fails + " failed"); process.exit(1); }
console.log("all passed");
