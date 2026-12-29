// CEO analytics snapshots (owner 2026-12-04: "in the CEO tab i want data analytics for everything, usage, operating costs,
// revenue ... and i want it auto updated"). A scheduled function (netlify/functions/ceo-snapshot.mjs) reads Stripe, Netlify
// Identity, the Ask quota store and the daily summary's Claude spend once an hour and keeps one row a UTC day in a private
// Netlify Blobs store; /api/ceo-metrics (netlify/functions/ceo-metrics.mjs) hands those rows only to a caller holding the
// server token CEO_METRICS_TOKEN (the company site's owner-only /team page). Nothing here is shown on OSAP itself and no
// figure is made up: a source that is not connected is reported as { connected: false, why } and never as zero.
// Pure functions only, so tests run them in Node without Stripe or Netlify.

const DAY = 86400e3;
export const HISTORY_MAX = 730; // two years of daily rows
export const TOKEN_MIN = 32;

/** constant-time string compare */
function same(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
/** The caller holds the server token. Fails closed: an unset or short token (under TOKEN_MIN characters) lets nobody in. */
export function tokenOk(authHeader, token) {
  const t = String(token || "").trim();
  if (t.length < TOKEN_MIN) return false;
  const m = /^Bearer\s+(\S+)$/.exec(String(authHeader || ""));
  return !!m && same(m[1], t);
}

/** All price ids of one plan, from "monthly_id,yearly_id[,older ids]" (the same variables checkout and the webhook read). */
export function priceIds(get) {
  const ids = (k) => String(get(k) || "").split(",").map((s) => s.trim()).filter(Boolean);
  return { mid: ids("STRIPE_PRICE_MID"), full: ids("STRIPE_PRICE_FULL") };
}

const PAYING = new Set(["active", "past_due"]); // a trial pays nothing yet; past_due still counts as owed until Stripe gives up
/** A price's amount a month in cents: yearly / 12, weekly * 52 / 12, daily * 365 / 12. */
export function monthlyCents(price, qty = 1) {
  if (!price || !price.recurring) return 0;
  const amt = Number(price.unit_amount) || 0, n = Number(price.recurring.interval_count) || 1;
  const per = { month: 1, year: 1 / 12, week: 52 / 12, day: 365 / 12 }[price.recurring.interval];
  return per ? (amt * qty * per) / n : 0;
}

/**
 * Subscriptions (Stripe list, status=all) to the revenue picture. MRR is list price a month for paying subscriptions,
 * before discounts, tax and Stripe's fees (`basis` says so). Counts by plan and billing interval, trials, new and
 * cancelled in the last 30 days. Only USD is added up; another currency is counted in `other_currency` and left out.
 */
export function stripeSubsSummary(subs, prices, now = Date.now()) {
  const planOf = (id) => ((prices.full || []).includes(id) ? "full" : (prices.mid || []).includes(id) ? "mid" : "other");
  const out = {
    mrr_usd: 0, paying: 0, trialing: 0, past_due: 0,
    by_plan: { mid: { monthly: 0, yearly: 0 }, full: { monthly: 0, yearly: 0 }, other: { monthly: 0, yearly: 0 } },
    new_30d: 0, cancelled_30d: 0, other_currency: 0,
    basis: "List price a month for active and past-due subscriptions, before discounts, tax and Stripe fees.",
  };
  let cents = 0;
  for (const s of subs || []) {
    const item = (s.items && s.items.data && s.items.data[0]) || {}, price = item.price || {};
    const created = (Number(s.created) || 0) * 1000, ended = (Number(s.ended_at || s.canceled_at) || 0) * 1000;
    if (created && now - created <= 30 * DAY) out.new_30d++;
    if (ended && now - ended <= 30 * DAY && /canceled|incomplete_expired|unpaid/.test(s.status || "")) out.cancelled_30d++;
    if (s.status === "trialing") { out.trialing++; continue; }
    if (!PAYING.has(s.status)) continue;
    if (String(price.currency || s.currency || "usd").toLowerCase() !== "usd") { out.other_currency++; continue; }
    out.paying++; if (s.status === "past_due") out.past_due++;
    const yearly = price.recurring && price.recurring.interval === "year";
    out.by_plan[planOf(price.id)][yearly ? "yearly" : "monthly"]++;
    cents += monthlyCents(price, Number(item.quantity) || 1);
  }
  out.mrr_usd = Math.round(cents) / 100;
  return out;
}

const OWN_MONEY = /^(payout|topup)/; // also payout_cancel, payout_failure, topup_reversal

/**
 * Balance transactions (what actually moved: charges, refunds, Stripe's fees) to money per UTC day and 30-day totals.
 * gross = charges and payments; refunds are negative; net = after Stripe's fees. USD only.
 * Moving our own money between Stripe and the bank (payouts, top-ups) is neither income nor a cost, so it is left out.
 */
export function stripeMoneySummary(txns, now = Date.now()) {
  const days = {}, t30 = { gross_usd: 0, refunds_usd: 0, fees_usd: 0, net_usd: 0, charges: 0, refunds: 0 };
  const since = now - 30 * DAY;
  for (const t of txns || []) {
    if (String(t.currency || "usd").toLowerCase() !== "usd" || OWN_MONEY.test(t.type || "")) continue;
    const at = (Number(t.created) || 0) * 1000; if (!at) continue;
    const d = new Date(at).toISOString().slice(0, 10), row = (days[d] ||= { gross_usd: 0, refunds_usd: 0, fees_usd: 0, net_usd: 0 });
    const amt = (Number(t.amount) || 0) / 100, fee = (Number(t.fee) || 0) / 100, net = (Number(t.net) || 0) / 100;
    const refund = /refund/.test(t.type || "");
    const charge = /^(charge|payment)$/.test(t.type || "");
    if (refund) row.refunds_usd += amt; else if (charge) row.gross_usd += amt;
    row.fees_usd += fee; row.net_usd += net;
    if (at >= since) {
      if (refund) { t30.refunds_usd += amt; t30.refunds++; } else if (charge) { t30.gross_usd += amt; t30.charges++; }
      t30.fees_usd += fee; t30.net_usd += net;
    }
  }
  const r2 = (x) => Math.round(x * 100) / 100;
  for (const k of Object.keys(t30)) if (/_usd$/.test(k)) t30[k] = r2(t30[k]);
  for (const v of Object.values(days)) for (const k of Object.keys(v)) v[k] = r2(v[k]);
  return { last_30d: t30, by_day: days };
}

/**
 * Identity accounts to usage: totals, plan mix, new sign-ups and active accounts (last seen in the app, or last sign-in).
 * The owner's own accounts are left out of every count and reported as `owner_accounts`. `planOf(u)` gives the plan.
 * No email or id leaves this function: counts only.
 */
export function usersSummary(users, { isOwner, planOf }, now = Date.now()) {
  const out = { total: 0, confirmed: 0, owner_accounts: 0, by_plan: { free: 0, mid: 0, full: 0 }, new_7d: 0, new_30d: 0,
    active_1d: 0, active_7d: 0, active_30d: 0, active_30d_by_plan: { free: 0, mid: 0, full: 0 } };
  for (const u of users || []) {
    if (isOwner(u)) { out.owner_accounts++; continue; }
    out.total++;
    if (u.confirmedAt || u.confirmed_at) out.confirmed++;
    const plan = planOf(u); out.by_plan[plan] = (out.by_plan[plan] || 0) + 1;
    const joined = Date.parse(u.createdAt || u.created_at || 0) || 0;
    if (joined && now - joined <= 7 * DAY) out.new_7d++;
    if (joined && now - joined <= 30 * DAY) out.new_30d++;
    const m = u.appMetadata || u.app_metadata || {};
    const seen = Math.max(Date.parse(m.osap_seen || 0) || 0, Date.parse(u.lastSignInAt || u.last_sign_in_at || 0) || 0);
    if (!seen) continue;
    if (now - seen <= DAY) out.active_1d++;
    if (now - seen <= 7 * DAY) out.active_7d++;
    if (now - seen <= 30 * DAY) { out.active_30d++; out.active_30d_by_plan[plan] = (out.active_30d_by_plan[plan] || 0) + 1; }
  }
  return out;
}

/** The day's Claude spend as OSAP counts it (data/live/daily.js: index.ai.claude), or null when the file is not today's. */
export function claudeSpendFromDaily(js, today) {
  const s = String(js || ""), i = s.indexOf("=");
  if (i < 0) return null;
  let j; try { j = JSON.parse(s.slice(i + 1).trim().replace(/;\s*$/, "")); } catch { return null; }
  const c = j && j.ai && j.ai.claude;
  if (!c || j.date !== today || typeof c.spent_today_usd !== "number") return null;
  return { date: j.date, spent_usd: c.spent_today_usd, cap_usd: c.cap_usd ?? null,
    basis: "Counted by OSAP from tokens used at list price (tools/ai_gateway.mjs), not Anthropic's invoice." };
}

/**
 * One daily row from a snapshot: the numbers a trend chart needs. Upserted by date, so a day's later snapshots replace its
 * earlier one and a repeated run changes nothing (idempotent). Keeps the newest HISTORY_MAX days, oldest first.
 */
export function dailyRow(snap) {
  const s = snap.stripe && snap.stripe.connected ? snap.stripe : null, u = snap.users && snap.users.connected ? snap.users : null;
  const b = snap.buyers && snap.buyers.connected ? snap.buyers : null; // counts only: the history never holds an account
  const t = snap.trials && snap.trials.connected ? snap.trials : null;
  return {
    d: snap.at.slice(0, 10),
    trials: t ? t.started : null, trials_running: t ? t.running : null, trials_bought: t ? t.bought : null,
    mrr_usd: s ? s.subs.mrr_usd : null, paying: s ? s.subs.paying : null, trialing: s ? s.subs.trialing : null,
    mid: s ? s.subs.by_plan.mid.monthly + s.subs.by_plan.mid.yearly : null,
    full: s ? s.subs.by_plan.full.monthly + s.subs.by_plan.full.yearly : null,
    buyers: b ? b.buyers : null, buyers_monthly_usd: b ? b.monthly_usd : null, buyers_tagged: b ? b.tagged : null, buyers_disagree: b ? b.disagreements.length : null,
    users: u ? u.total : null, active_1d: u ? u.active_1d : null, active_7d: u ? u.active_7d : null,
    ask: snap.ask && snap.ask.connected ? snap.ask.today : null,
    claude_usd: snap.claude && snap.claude.connected ? snap.claude.spent_usd : null,
    ig_followers: snap.instagram && snap.instagram.connected ? snap.instagram.followers : null,
    ig_reach: snap.instagram && snap.instagram.connected ? snap.instagram.day.reach ?? null : null,
  };
}
export function upsertHistory(hist, row, max = HISTORY_MAX) {
  const rows = (Array.isArray(hist) ? hist : []).filter((r) => r && r.d && r.d !== row.d);
  rows.push(row); rows.sort((a, b) => a.d.localeCompare(b.d));
  return rows.slice(-max);
}

/** Meta's insights answer as { metric: number } (total_value for account totals, last value for per-post); refused = null. */
export function readInsights(j) {
  const out = {};
  for (const m of (j && j.data) || []) {
    const v = m.total_value ? m.total_value.value : m.values && m.values.length ? m.values[m.values.length - 1].value : null;
    out[m.name] = typeof v === "number" ? v : null;
  }
  return out;
}
export const IG_ACCOUNT_METRICS = ["reach", "views", "accounts_engaged", "total_interactions", "profile_links_taps"];
export const IG_MEDIA_METRICS = ["reach", "views", "likes", "comments", "saved", "shares", "total_interactions"];
export const IG_REFRESH_DAYS = 7; // Meta's long-lived token lasts 60 days; refresh well before (needs to be 24 h old)
/** Which Instagram token to use: the newer of the stored (refreshed) one and the env one. Env wins when it changed. */
export function pickIgToken(envToken, stored) {
  const env = String(envToken || "").trim();
  if (stored && stored.token && stored.from_env === env) return { token: stored.token, refreshed_at: stored.refreshed_at, from_env: env };
  return env ? { token: env, refreshed_at: null, from_env: env } : null;
}
export function needsRefresh(t, now = Date.now()) {
  if (!t) return false;
  const at = Date.parse(t.refreshed_at || 0) || 0;
  return !at || now - at > IG_REFRESH_DAYS * DAY;
}
/** Strips anything token-shaped from an error message before it is stored. */
export const redactIg = (s) => String(s || "").replace(/access_token=[^&\s"]+/g, "access_token=***").replace(/IG[A-Za-z0-9_-]{20,}/g, "***").slice(0, 160);
