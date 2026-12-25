// Stripe, OSAP's checkout for the personal plans (Mid, Full). Live since 2026-12-03; Paddle was removed 2026-12-04 (owner:
// "remove paddle from everything. we went with stripe").
// owner chose Managed Payments (2026-12-03): Stripe is then the merchant of record and handles sales tax and VAT
// (STRIPE_MANAGED=on, products need an eligible digital tax code such as txcd_10103000). Without it, STRIPE_TAX=on uses
// Stripe Tax and the LLC stays liable for the tax it collects.
// Netlify environment: STRIPE_SECRET_KEY (sk_test_… or sk_live_…), STRIPE_WEBHOOK_SECRET (whsec_…),
// STRIPE_PRICE_MID / STRIPE_PRICE_FULL ("monthly_id,yearly_id": the first opens checkout, the webhook knows them all).
// Team, Organisation and the paid pilot (tools/teams.mjs) are sold here too, from 2026-12-06 (owner: "i need the team plan
// payment set up to be finished"): their prices are written into each Checkout Session from tools/tiers.mjs quote(), so no
// Stripe price ids need setting up for them, and the subscription's metadata (osap_team, osap_plan, osap_seats) tells the
// webhook which team paid. STRIPE_TEAMS=off closes team checkout again without touching the personal plans.
// STRIPE_CHECKOUT=off stops every new purchase (personal and team) while paying customers carry on (stripeEnv selling).
// Web Crypto and fetch only, so tests run it in Node.

/** The user's new app_metadata: other roles kept, the plan role replaced. An event older than the last one applied is ignored. */
export function applyPlan(appMeta, plan) {
  const m = appMeta || {}, cur = m.osap_plan, last = cur && cur.at;
  if (last && plan.at && plan.at < last) return null;
  // A second subscription ending (one bought before plan changes replaced the plan, 2026-12-08) must not take away the plan the
  // account's own live subscription still pays for: an event for another subscription never lowers the plan.
  const rank = (t) => (t === "full" ? 2 : t === "mid" ? 1 : 0);
  if (cur && cur.subscription && plan.subscription && cur.subscription !== plan.subscription && LIVE.has(cur.status) && rank(plan.tier) < rank(cur.tier)) return null;
  const roles = [].concat(m.roles || []).filter((r) => r !== "mid" && r !== "full");
  if (plan.tier !== "free") roles.push(plan.tier);
  return { ...m, roles, osap_plan: { tier: plan.tier, subscription: plan.subscription, status: plan.status, at: plan.at } };
}

const enc = new TextEncoder();
const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
function same(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
/**
 * true when the delivery is Stripe's. Header Stripe-Signature "t=<unix seconds>,v1=<hex HMAC-SHA256 of `${t}.${raw body}`>"
 * (more than one v1 while a secret is being rolled), keyed with the endpoint's signing secret; t within `tolerance` seconds.
 */
export async function verifyStripeSignature(raw, header, secret, now = Date.now() / 1000, tolerance = 300) {
  if (!secret || !header) return false;
  let t = 0; const v1 = [];
  for (const p of String(header).split(",")) {
    const i = p.indexOf("="); if (i < 0) continue;
    const k = p.slice(0, i).trim(), v = p.slice(i + 1).trim();
    if (k === "t") t = Number(v); else if (k === "v1") v1.push(v.toLowerCase());
  }
  if (!t || !v1.length || Math.abs(now - t) > tolerance) return false;
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const want = hex(await crypto.subtle.sign("HMAC", key, enc.encode(t + "." + raw)));
  return v1.some((s) => same(want, s));
}

// a subscription in these states keeps its plan; any other (canceled, unpaid, incomplete_expired, paused) drops to Free
const LIVE = new Set(["active", "trialing", "past_due"]);
/**
 * What a Stripe event means for the user: { uid, tier, subscription, status, at } (the shape applyPlan takes) or null.
 * customer.subscription.created/updated/deleted carry the subscription; checkout puts the user's Identity id in its
 * metadata.osap_uid. prices = { mid: [price ids], full: [price ids] }.
 */
export function planFromStripeEvent(ev, prices) {
  if (!ev || !/^customer\.subscription\.(created|updated|deleted)$/.test(ev.type || "")) return null;
  const s = (ev.data && ev.data.object) || {}, uid = s.metadata && s.metadata.osap_uid;
  if (!uid || typeof uid !== "string") return null;
  const ids = ((s.items && s.items.data) || []).map((i) => i && i.price && i.price.id).filter(Boolean);
  const has = (t) => ids.some((id) => (prices[t] || []).includes(id));
  const paid = has("full") ? "full" : has("mid") ? "mid" : null;
  const status = ev.type === "customer.subscription.deleted" ? "canceled" : s.status || null;
  const at = ev.created ? new Date(ev.created * 1000).toISOString() : null;
  return { uid, tier: paid && LIVE.has(status) ? paid : "free", subscription: s.id || null, status, at };
}

/** Stripe's API takes form encoding; nested keys as a[b][0][c]. */
export function form(obj, pre = "", out = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v == null) continue;
    const key = pre ? pre + "[" + k + "]" : k;
    if (typeof v === "object") form(v, key, out);
    else out.push(encodeURIComponent(key) + "=" + encodeURIComponent(String(v)));
  }
  return out.join("&");
}

/** The Checkout Session for one personal plan: a subscription, the user's id on it, Stripe Tax when switched on. */
/** Plan links (2026-12-17): ?plan=full&src=<tag> on an OSAP address opens the plans, and the tag says which post, issue or
    page the link was in. Only a short lowercase word is kept (letters, digits, dashes): a campaign name, never a person. */
export function srcTag(s) {
  const t = String(s == null ? "" : s).trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{0,31}$/.test(t) ? t : null;
}

/** The price a new checkout opens (2026-12-17, owner approved "yearly price shown first"): STRIPE_PRICE_<TIER> lists the monthly
    price first and the yearly second (docs/STRIPE.md). "year" takes the second, anything else the first; null when the
    period asked for is not set up, so nothing is opened at a price the person did not pick. */
export function checkoutPrice(all, tier, period) {
  const list = (all && all[tier]) || [];
  return (period === "year" ? list[1] : list[0]) || null;
}

export function sessionBody({ price, uid, email, origin, tax, managed, tos, src }) {
  if (managed) tax = false; // Managed Payments works out the tax itself and refuses automatic_tax
  const tag = srcTag(src); // which plan link sent the buyer, kept on the subscription so sales can be counted by link
  const meta = tag ? { osap_uid: uid, osap_src: tag } : { osap_uid: uid };
  return {
    mode: "subscription",
    "line_items": [{ price, quantity: 1 }],
    "client_reference_id": uid,
    "customer_email": email || undefined,
    "subscription_data": { metadata: meta },
    metadata: meta,
    "automatic_tax": tax ? { enabled: "true" } : undefined,
    "managed_payments": managed ? { enabled: "true" } : undefined,
    "billing_address_collection": tax || managed ? "required" : undefined,
    "allow_promotion_codes": "true",
    "consent_collection": tos ? { terms_of_service: "required" } : undefined,
    "success_url": origin + "/?checkout=done#settings",
    "cancel_url": origin + "/?checkout=cancel#settings",
  };
}

/** Managed Payments needs this API version or later (docs.stripe.com/payments/managed-payments/set-up) */
export const MANAGED_API_VERSION = "2025-03-31.basil";
/** Which Stripe the server talks to: test keys charge nobody. Missing pieces return { ok: false }. */
export function stripeEnv(get) {
  const key = String(get("STRIPE_SECRET_KEY") || "").trim();
  const first = (k) => String(get(k) || "").split(",")[0].trim() || null;
  const prices = { mid: first("STRIPE_PRICE_MID"), full: first("STRIPE_PRICE_FULL") };
  if (!/^sk_(test|live)_/.test(key) || !(prices.mid || prices.full)) return { ok: false };
  const on = (k) => /^(1|true|yes|on)$/i.test(String(get(k) || ""));
  const teams = !/^(0|false|no|off)$/i.test(String(get("STRIPE_TEAMS") || "").trim());
  // STRIPE_CHECKOUT=off: no new purchase opens (Mid, Full, a move up, a team's checkout). Anyone who already pays keeps the plan,
  // and the webhook, the customer portal, cancelling, refunds and team seat changes all keep working. Unset: selling, as before.
  const selling = !/^(0|false|no|off)$/i.test(String(get("STRIPE_CHECKOUT") || "").trim());
  // STRIPE_TOS=on: Stripe's own "I agree to the Terms of Service" box on its checkout page, a second record of the agreement
  // (it needs the Terms URL set in the Stripe Dashboard, Settings > Public details, or Stripe refuses the checkout)
  const all = (k) => String(get(k) || "").split(",").map((x) => x.trim()).filter(Boolean);
  return { ok: true, key, test: /^sk_test_/.test(key), prices, all: { mid: all("STRIPE_PRICE_MID"), full: all("STRIPE_PRICE_FULL") }, tax: on("STRIPE_TAX"), managed: on("STRIPE_MANAGED"), teams, selling, tos: on("STRIPE_TOS") };
}

/* ---------- changing a personal plan (2026-12-08) ---------- */
// Before this, a Mid subscriber who chose Full got a second checkout and a second subscription, and Mid kept billing. Now the
// checkout function looks for the account's live personal subscription first. If there is one, an upgrade changes that
// subscription's price (Managed Payments lets the seller update subscriptions with the API, docs.stripe.com/payments/
// managed-payments/how-it-works "update subscriptions in the Dashboard or with the API"), charging the prorated difference at once,
// and only if that payment goes through (payment_behavior pending_if_incomplete). A downgrade or a monthly/yearly switch is not
// made here: it goes to the customer portal, which changes the same subscription. No path opens a second subscription.

/** Which personal plan a subscription pays for: { tier, item, slot } (slot 0 monthly, 1 yearly, as listed in STRIPE_PRICE_*), or null. */
export function planOfSub(sub, all) {
  const items = (sub && sub.items && sub.items.data) || [];
  for (const t of ["full", "mid"]) for (const it of items) {
    const id = it && it.price && it.price.id, slot = id ? (all[t] || []).indexOf(id) : -1;
    if (slot >= 0) return { tier: t, item: it.id || null, slot };
  }
  return null;
}
const RANK = { free: 0, mid: 1, full: 2 };
/** The account's live personal subscriptions (a team's never count): [{ id, status, tier, item, slot }], highest plan first. */
export function livePersonal(subs, all) {
  const seen = new Set(), out = [];
  for (const s of subs || []) {
    if (!s || !s.id || seen.has(s.id) || !LIVE.has(s.status) || (s.metadata && s.metadata.osap_team)) continue;
    const p = planOfSub(s, all);
    if (!p) continue;
    seen.add(s.id); out.push({ id: s.id, status: s.status, ...p });
  }
  return out.sort((a, b) => RANK[b.tier] - RANK[a.tier]);
}
/** Stripe Search query string for one account's subscriptions; null when the id is not a plain Identity id (never put into a query). */
export function searchQuery(uid) {
  return typeof uid === "string" && /^[A-Za-z0-9-]{8,64}$/.test(uid) ? "metadata['osap_uid']:'" + uid + "'" : null;
}
/**
 * What choosing `want` means for an account that already pays: live = livePersonal(...).
 *   { kind: "checkout" }                         no live personal subscription: open Stripe's checkout as before
 *   { kind: "upgrade", sub, from, price }        one live subscription on a lower plan: change its price
 *   { kind: "have" | "portal" | "support", from } nothing is charged: already on it, a downgrade (customer portal), or more than one
 *                                                live subscription (support sorts it out by hand)
 */
export function planChange(live, want, all) {
  if (!live.length) return { kind: "checkout" };
  if (live.length > 1) return { kind: "support", from: live[0].tier };
  const s = live[0];
  if (s.tier === want) return { kind: "have", from: s.tier };
  if (RANK[want] < RANK[s.tier]) return { kind: "portal", from: s.tier };
  const list = all[want] || [], price = list[s.slot] || list[0];
  return price ? { kind: "upgrade", sub: s.id, item: s.item, from: s.tier, price } : { kind: "support", from: s.tier };
}
/** The subscription update for an upgrade: the same item, the new price, the difference charged now and kept only if it is paid. */
export function upgradeBody(item, price) {
  return { items: [{ id: item, price }], proration_behavior: "always_invoice", payment_behavior: "pending_if_incomplete" };
}

/* ---------- Team, Organisation and paid pilot ---------- */
// Software as a service for a business (teams buy for their company): the business-use code, also eligible for Managed
// Payments. The personal plans keep txcd_10103000 (personal use). Stripe: the business/personal split changes US sales tax.
export const TEAM_TAX_CODE = "txcd_10103001";
export const LINE_NAMES = {
  team_month: "OSAP Team seat, monthly", team_year: "OSAP Team seat, yearly",
  org_base: "OSAP Organization, 25 seats, yearly", org_seat: "OSAP Organization extra seat, yearly",
  pilot: "OSAP paid pilot, 60 days, up to 25 seats",
};
/** The one-use coupon for a team's discount (tools/tiers.mjs quote().discount): the launch offer's percentage (12 months on a
    monthly Team, the first charge otherwise) or a fixed amount (the pilot credit, with or without the launch offer). */
export function couponBody(q, team) {
  const d = q && q.discount;
  if (!d) return null;
  const what = d.parts.map((p) => (p.kind === "launch" ? "launch offer" : "pilot credit")).join(" + ");
  const base = { name: ("OSAP " + what).slice(0, 40), max_redemptions: 1, metadata: { osap_team: team } };
  if (d.percent) return { ...base, percent_off: d.percent, duration: d.recurIntervals > 1 ? "repeating" : "once", duration_in_months: d.recurIntervals > 1 ? d.recurIntervals : undefined };
  return { ...base, amount_off: d.cents, currency: "usd", duration: "once" };
}
/** The Checkout Session for a team: every line of the quote at its own price, the team on the subscription (or, for the pilot,
    on the one-off payment), and the coupon when there is a discount. */
export function teamSessionBody({ team, plan, interval, q, email, origin, tax, managed, tos, coupon, launch, credit }) {
  if (managed) tax = false;
  const once = plan === "pilot";
  const meta = { osap_team: team, osap_plan: plan, osap_interval: interval, osap_seats: String(q.seats), osap_launch: launch ? "1" : undefined, osap_credit: credit ? "1" : undefined };
  return {
    mode: once ? "payment" : "subscription",
    "line_items": q.lines.map((l) => ({ quantity: l.qty, price_data: { currency: "usd", unit_amount: l.unit,
      product_data: { name: LINE_NAMES[l.key] || "OSAP", tax_code: TEAM_TAX_CODE, metadata: { osap_line: l.key } },
      recurring: once ? undefined : { interval: interval === "month" ? "month" : "year" } } })),
    "client_reference_id": team,
    "customer_email": email || undefined,
    "subscription_data": once ? undefined : { metadata: meta },
    "payment_intent_data": once ? { metadata: meta } : undefined,
    metadata: meta,
    discounts: coupon ? [{ coupon }] : undefined,
    "automatic_tax": tax ? { enabled: "true" } : undefined,
    "managed_payments": managed ? { enabled: "true" } : undefined,
    "billing_address_collection": tax || managed ? "required" : undefined,
    "consent_collection": tos ? { terms_of_service: "required" } : undefined,
    "success_url": origin + "/?checkout=team#settings",
    "cancel_url": origin + "/?checkout=cancel#settings",
  };
}
/** A seat change on a paid Team or Organisation: the subscription update (prorated, invoiced now). sub: the subscription as
    Stripe returns it; q: the new quote. Each line's existing item keeps its price and gets the new quantity; an Organisation's
    first seat over 25 is a new item at the seat price, on products[key] (made first by the caller) or else the base item's product. */
export function seatsUpdateBody(sub, q, products = {}) {
  const items = (sub.items && sub.items.data) || [];
  const keyOf = (it) => (it.metadata && it.metadata.osap_line) || (it.price && it.price.metadata && it.price.metadata.osap_line) || lineOf(it, q);
  const out = [];
  for (const l of q.lines) {
    const it = items.find((i) => keyOf(i) === l.key);
    if (it) out.push({ id: it.id, quantity: l.qty });
    else out.push({ quantity: l.qty, metadata: { osap_line: l.key }, price_data: { currency: "usd", unit_amount: l.unit, product: products[l.key] || (items[0] && items[0].price && items[0].price.product) || undefined, recurring: { interval: q.interval === "month" ? "month" : "year" } } });
  }
  // an Organisation going back to 25 seats: the extra-seat item is dropped
  for (const it of items) if (!q.lines.some((l) => l.key === keyOf(it))) out.push({ id: it.id, deleted: "true" });
  return { items: out, proration_behavior: "always_invoice", metadata: { osap_seats: String(q.seats) } };
}
// an item made by an older checkout carries no osap_line: tell the lines apart by the amount each seat costs
function lineOf(it, q) {
  const amt = it.price && it.price.unit_amount;
  const l = q.lines.find((x) => x.unit === amt);
  return l ? l.key : null;
}
/**
 * What a Stripe event means for a team (tools/teams.mjs applyBilling), or null:
 *   pilot         checkout.session.completed for a paid pilot (mode payment, paid): { team, transaction }
 *   subscription  customer.subscription.*: { team, subscription, status, plan, interval, seats, periodEnds, launch, launchBack, credit }
 *                 launchBack: the owner set the subscription's metadata osap_launch to "0" in Stripe after taking the launch
 *                 discount off, which gives the team's launch-offer spot back (tools/teams.mjs applyBilling)
 * Only events that carry metadata.osap_team count, so a personal plan's events never touch a team.
 */
export function teamFromStripeEvent(ev) {
  const o = (ev && ev.data && ev.data.object) || {}, m = o.metadata || {}, type = String((ev && ev.type) || "");
  if (typeof m.osap_team !== "string" || !/^team-[0-9a-f]{32}$/.test(m.osap_team)) return null;
  const base = { event: ev.id || null, at: ev.created ? new Date(ev.created * 1000).toISOString() : null, team: m.osap_team };
  if (type === "checkout.session.completed") {
    if (o.mode !== "payment" || m.osap_plan !== "pilot" || o.payment_status !== "paid") return null;
    return { ...base, kind: "pilot", transaction: (typeof o.payment_intent === "string" ? o.payment_intent : null) || o.id || null };
  }
  if (!/^customer\.subscription\.(created|updated|deleted)$/.test(type)) return null;
  const plan = m.osap_plan === "org" ? "org" : m.osap_plan === "team" ? "team" : null;
  if (!plan) return null;
  const items = (o.items && o.items.data) || [];
  const qty = items.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
  const seats = Number(m.osap_seats) || (plan === "team" ? qty : null) || null;
  // API 2025-03-31.basil moved the billing period onto each item
  const endS = Math.max(0, ...items.map((i) => Number(i.current_period_end) || 0), Number(o.current_period_end) || 0);
  const status = type === "customer.subscription.deleted" ? "canceled" : o.status || null;
  return { ...base, kind: "subscription", subscription: o.id || null, status, plan, interval: m.osap_interval === "month" ? "month" : "year", seats,
    periodEnds: endS ? new Date(endS * 1000).toISOString() : null, launch: m.osap_launch === "1", launchBack: m.osap_launch === "0", credit: m.osap_credit === "1" };
}
/* ---------- a team seat replaces a personal plan (owner 2026-12-08: "lets get it cancelled automatically ... this way the
   users have less to do") ---------- */
// When someone's seat on a paid Team, Organisation or pilot starts, their own Mid or Full is no longer needed: the seat gives
// Full. OSAP cancels that personal subscription at once and refunds the unused part of what they last paid, in proportion
// to the days left in the period (the days they already used are kept). Stripe (Link, under Managed Payments) emails its own
// cancel and refund receipt; OSAP leaves a one-time notice on the account (app_metadata.osap_notice) for the page to show.

/** The refund for the unused part of a period, in the smallest currency unit: paid x (end - now) / (end - start), rounded down. */
export function unusedRefund(paid, start, end, nowS) {
  const len = Number(end) - Number(start), left = Number(end) - Number(nowS);
  if (!(paid > 0) || !(len > 0) || !(left > 0)) return 0;
  return Math.floor(paid * Math.min(1, left / len));
}
/** The paid PaymentIntent of an invoice (API 2025-03-31.basil moved it into invoice.payments), or null. */
export function paidIntentOf(inv) {
  if (!inv || typeof inv !== "object") return null;
  const pays = (inv.payments && inv.payments.data) || [];
  for (const p of pays) {
    const pi = p && p.payment && p.payment.payment_intent;
    if (p && p.status === "paid" && pi) return typeof pi === "string" ? pi : pi.id || null;
  }
  return typeof inv.payment_intent === "string" ? inv.payment_intent : null;
}
/**
 * Cancel a person's own Mid or Full because a team seat now covers them, refunding the unused days. u: the Identity user
 * (app_metadata.osap_plan names the subscription). Returns null when there is nothing to do, else
 * { subscription, tier, refunded, currency }. Only a live subscription carrying this user's id, on one of our personal
 * prices, and not a team's, is ever touched. Idempotency keys make a repeat (two seat writes, a retry) do nothing twice.
 */
export async function retirePersonalPlan(env, u, fetchFn = fetch, now = Date.now()) {
  const uid = u && u.id, m = (u && (u.app_metadata || u.appMetadata)) || {}, p = m.osap_plan;
  if (!env || !env.ok || !uid || !p || typeof p.subscription !== "string" || !SUB_ID.test(p.subscription)) return null;
  if (!LIVE.has(p.status) || (p.tier !== "mid" && p.tier !== "full")) return null;
  const sub = await stripeCall(env, "GET", "/subscriptions/" + p.subscription + "?expand[]=latest_invoice.payments", null, fetchFn);
  const mine = sub && sub.metadata && sub.metadata.osap_uid === uid && !sub.metadata.osap_team;
  const plan = planOfSub(sub, env.all || {});
  if (!mine || !plan || !LIVE.has(sub.status)) return null;
  return cancelAndRefund(env, sub, plan, uid, "team_seat", fetchFn, now);
}
const SUB_ID = /^sub_[A-Za-z0-9]+$/;
/**
 * Cancel a person's own Mid or Full because they deleted their OSAP account (tools/account_delete.mjs), refunding the unused
 * days so nobody pays for time they can no longer use. Same checks as retirePersonalPlan: only a live subscription carrying this
 * user's id, on one of our personal prices, and not a team's. Returns null when there is nothing to cancel.
 */
export async function retireForDeletion(env, u, fetchFn = fetch, now = Date.now()) {
  const uid = u && u.id, m = (u && (u.app_metadata || u.appMetadata)) || {}, p = m.osap_plan;
  if (!env || !env.ok || !uid || !p || typeof p.subscription !== "string" || !SUB_ID.test(p.subscription)) return null;
  if (!LIVE.has(p.status) || (p.tier !== "mid" && p.tier !== "full")) return null;
  const sub = await stripeCall(env, "GET", "/subscriptions/" + p.subscription + "?expand[]=latest_invoice.payments", null, fetchFn);
  const mine = sub && sub.metadata && sub.metadata.osap_uid === uid && !sub.metadata.osap_team;
  const plan = planOfSub(sub, env.all || {});
  if (!mine || !plan || !LIVE.has(sub.status)) return null;
  return cancelAndRefund(env, sub, plan, uid, "account_deleted", fetchFn, now);
}
/** Cancel a live personal subscription at once and refund the unused part of its last paid invoice (keyed, so a repeat does
    nothing twice). sub: as read with expand[]=latest_invoice.payments. Returns { subscription, tier, refunded, currency }. */
async function cancelAndRefund(env, sub, plan, uid, reason, fetchFn, now) {
  const item = ((sub.items && sub.items.data) || [])[0] || {};
  const start = item.current_period_start || sub.current_period_start, end = item.current_period_end || sub.current_period_end;
  const inv = sub.latest_invoice && typeof sub.latest_invoice === "object" ? sub.latest_invoice : null;
  const paid = inv ? Number(inv.amount_paid) || 0 : 0, pi = paidIntentOf(inv);
  const refund = pi ? unusedRefund(paid, start, end, Math.floor(now / 1000)) : 0;
  const idem = (k) => ({ "idempotency-key": k });
  await stripeCall(env, "DELETE", "/subscriptions/" + sub.id, null, fetchFn, idem("osap-retire-" + sub.id));
  let refunded = 0;
  if (refund > 0) {
    await stripeCall(env, "POST", "/refunds", { payment_intent: pi, amount: refund, reason: "requested_by_customer",
      metadata: { osap_uid: uid, osap_reason: reason, osap_subscription: sub.id } }, fetchFn, idem("osap-retire-refund-" + sub.id));
    refunded = refund;
  }
  return { subscription: sub.id, tier: plan.tier, refunded, currency: (inv && inv.currency) || "usd" };
}

/* ---------- a paid plan on another OSAP login (owner 2026-12-09, morning brief: "when someone joins a team and a paid plan
   exists under a different email they've used before, ask them once whether to cancel it") ----------
   A person can hold two OSAP logins: the one that joins the team, and an older one that still pays for Mid or Full. OSAP
   finds those by the confirmed email of the account that joined: Stripe customers with that billing email whose live
   personal subscription belongs to another account. It never cancels one by itself: it asks once (app_metadata.osap_offer),
   and acts only on the person's yes, checking again that the subscription is billed to their own confirmed email. */
const EMAIL = /^[^@\s'"\\]+@[^@\s'"\\]+\.[^@\s'"\\]+$/;
/** Live Mid or Full subscriptions billed to this email on OSAP accounts other than uid: [{ subscription, tier }] (3 at most). */
export async function otherPlansByEmail(env, email, uid, fetchFn = fetch) {
  const e = String(email || "").trim().toLowerCase();
  if (!env || !env.ok || !uid || !EMAIL.test(e)) return [];
  const cs = await stripeCall(env, "GET", "/customers/search?query=" + encodeURIComponent("email:'" + e + "'") + "&limit=5", null, fetchFn);
  const out = [];
  for (const c of (cs && cs.data) || []) {
    if (!c || !c.id || String(c.email || "").toLowerCase() !== e) continue;
    const subs = await stripeCall(env, "GET", "/subscriptions?customer=" + encodeURIComponent(c.id) + "&status=all&limit=20", null, fetchFn);
    for (const sub of (subs && subs.data) || []) {
      const m = sub.metadata || {}, plan = planOfSub(sub, env.all || {});
      if (plan && LIVE.has(sub.status) && m.osap_uid && m.osap_uid !== uid && !m.osap_team && !out.some((x) => x.subscription === sub.id)) out.push({ subscription: sub.id, tier: plan.tier });
    }
  }
  return out.slice(0, 3);
}
/** On the person's yes: cancel and refund one subscription from their offer, after checking it again: live, personal, on
    another account, and billed to this account's own confirmed email. Returns the result, or null when it no longer applies. */
export async function retireOtherPlan(env, u, subId, fetchFn = fetch, now = Date.now()) {
  const uid = u && u.id, email = String((u && u.email) || "").trim().toLowerCase();
  const confirmed = u && (u.confirmed_at || u.confirmedAt);
  if (!env || !env.ok || !uid || !confirmed || !EMAIL.test(email) || typeof subId !== "string" || !SUB_ID.test(subId)) return null;
  const sub = await stripeCall(env, "GET", "/subscriptions/" + subId + "?expand[]=latest_invoice.payments&expand[]=customer", null, fetchFn);
  const m = (sub && sub.metadata) || {}, plan = planOfSub(sub, env.all || {});
  const billedTo = String((sub && sub.customer && typeof sub.customer === "object" && sub.customer.email) || "").toLowerCase();
  if (!plan || !LIVE.has(sub.status) || !m.osap_uid || m.osap_uid === uid || m.osap_team || billedTo !== email) return null;
  return cancelAndRefund(env, sub, plan, m.osap_uid, "team_seat_other_login", fetchFn, now);
}
/** writeSeats' onSeat for a new seat: cancel and refund the person's own plan, then leave a one-time notice on the account. */
export function seatReplacesPlan(admin, env, fetchFn = fetch) {
  return async (u, seat) => {
    if (!env || !env.ok) return;
    try {
      const r = await retirePersonalPlan(env, u, fetchFn);
      if (r) console.log("osap seat replaced personal plan", u.id, r.tier, r.subscription, "refunded", r.refunded);
      // a plan billed to the same email on another OSAP login: asked once, never canceled without the person's yes
      const confirmed = u.confirmed_at || u.confirmedAt;
      const others = confirmed ? await otherPlansByEmail(env, u.email, u.id, fetchFn).catch(() => []) : [];
      if (!r && !others.length) return;
      const fresh = await admin.getUser(u.id), m = (fresh && (fresh.appMetadata || fresh.app_metadata)) || {}, at = new Date().toISOString();
      await admin.updateUser(u.id, { app_metadata: { ...m,
        ...(r ? { osap_notice: { kind: "seat_replaced_plan", tier: r.tier, refunded: r.refunded, currency: r.currency, team: seat.team, at } } : {}),
        ...(others.length ? { osap_offer: { kind: "other_plans", plans: others, team: seat.team, at } } : {}) } });
      if (others.length) console.log("osap seat: paid plan on another login, asking", u.id, others.length);
    } catch (e) {
      console.log("osap seat: personal plan NOT canceled, check by hand", u.id, e.message || "");
    }
  };
}
/** One Stripe API call (form-encoded); throws with Stripe's own error code (never the key) when it refuses. */
export async function stripeCall(env, method, path, body, fetchFn = fetch, extra = {}) {
  const r = await fetchFn("https://api.stripe.com/v1" + path, { method,
    headers: { authorization: "Bearer " + env.key, "content-type": "application/x-www-form-urlencoded", ...(env.managed ? { "stripe-version": MANAGED_API_VERSION } : {}), ...extra },
    body: body ? form(body) : undefined }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!r || !r.ok) {
    const e = new Error("Stripe refused (" + ((j.error && (j.error.code || j.error.type)) || (r ? r.status : "no reply")) + "). Nothing was charged.");
    e.status = 502; e.detail = j.error && j.error.message; throw e;
  }
  return j;
}
