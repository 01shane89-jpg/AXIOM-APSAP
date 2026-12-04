// Stripe, OSAP's checkout for the personal plans (Mid, Full). Live since 2026-12-03; Paddle was removed 2026-12-04 (Shane:
// "remove paddle from everything. we went with stripe").
// Shane chose Managed Payments (2026-12-03): Stripe is then the merchant of record and handles sales tax and VAT
// (STRIPE_MANAGED=on, products need an eligible digital tax code such as txcd_10103000). Without it, STRIPE_TAX=on uses
// Stripe Tax and the LLC stays liable for the tax it collects.
// Netlify environment: STRIPE_SECRET_KEY (sk_test_… or sk_live_…), STRIPE_WEBHOOK_SECRET (whsec_…),
// STRIPE_PRICE_MID / STRIPE_PRICE_FULL ("monthly_id,yearly_id": the first opens checkout, the webhook knows them all).
// Web Crypto and fetch only, so tests run it in Node. Team, Organisation and pilot checkout is not open yet.

/** The user's new app_metadata: other roles kept, the plan role replaced. An event older than the last one applied is ignored. */
export function applyPlan(appMeta, plan) {
  const m = appMeta || {}, last = m.osap_plan && m.osap_plan.at;
  if (last && plan.at && plan.at < last) return null;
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
export function sessionBody({ price, uid, email, origin, tax, managed }) {
  if (managed) tax = false; // Managed Payments works out the tax itself and refuses automatic_tax
  return {
    mode: "subscription",
    "line_items": [{ price, quantity: 1 }],
    "client_reference_id": uid,
    "customer_email": email || undefined,
    "subscription_data": { metadata: { osap_uid: uid } },
    metadata: { osap_uid: uid },
    "automatic_tax": tax ? { enabled: "true" } : undefined,
    "managed_payments": managed ? { enabled: "true" } : undefined,
    "billing_address_collection": tax || managed ? "required" : undefined,
    "allow_promotion_codes": "true",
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
  return { ok: true, key, test: /^sk_test_/.test(key), prices, tax: on("STRIPE_TAX"), managed: on("STRIPE_MANAGED") };
}
