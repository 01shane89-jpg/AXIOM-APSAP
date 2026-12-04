// The CEO analytics snapshot (tools/ceo_metrics.mjs): once an hour, read Stripe, Netlify Identity, the Ask quota store and the
// daily summary's Claude spend, and keep the result in the private Blobs store "ceo-metrics" (latest + one row a UTC day).
// Read-only everywhere: Stripe is only listed (GET), Identity only listed, nothing is written but this store.
// A source that fails or is not set up is recorded as { connected: false, why } so the dashboard says so instead of zero.
import { getStore } from "@netlify/blobs";
import { admin } from "@netlify/identity";
import { tierOfRoles } from "../../tools/tiers.mjs";
import { isOwner, planOf, earlyAccess } from "../../tools/owner.mjs";
import { stripeEnv, MANAGED_API_VERSION } from "../../tools/stripe.mjs";
import { priceIds, stripeSubsSummary, stripeMoneySummary, usersSummary, claudeSpendFromDaily, dailyRow, upsertHistory } from "../../tools/ceo_metrics.mjs";

const DAILY_JS = "https://01shane89-jpg.github.io/AXIOM-APSAP/data/live/daily.js";
const MAX_PAGES = 20; // 2,000 rows a list at most, inside the function's time limit

async function stripeList(key, path, params, fetchImpl) {
  const rows = []; let after = null;
  for (let p = 0; p < MAX_PAGES; p++) {
    const q = new URLSearchParams({ limit: "100", ...params }); if (after) q.set("starting_after", after);
    const r = await fetchImpl("https://api.stripe.com/v1/" + path + "?" + q, { headers: { authorization: "Bearer " + key, "stripe-version": MANAGED_API_VERSION } });
    if (!r.ok) throw new Error("Stripe " + path + " answered " + r.status);
    const j = await r.json(); rows.push(...(j.data || []));
    if (!j.has_more || !j.data || !j.data.length) return { rows, complete: true };
    after = j.data[j.data.length - 1].id;
  }
  return { rows, complete: false };
}

/** Builds one snapshot. Every dependency is passed in, so tests run it with fakes. */
export async function snapshot({ get, fetchImpl = fetch, listUsers, askStore, now = Date.now() }) {
  const at = new Date(now).toISOString(), today = at.slice(0, 10), snap = { at };
  const env = stripeEnv(get);
  if (!env.ok) snap.stripe = { connected: false, why: "STRIPE_SECRET_KEY or the price ids are not set on this site" };
  else try {
    const subs = await stripeList(env.key, "subscriptions", { status: "all" }, fetchImpl);
    const since = Math.floor((now - 35 * 86400e3) / 1000);
    const txns = await stripeList(env.key, "balance_transactions", { "created[gte]": String(since) }, fetchImpl);
    snap.stripe = { connected: true, mode: env.test ? "test" : "live", subs: stripeSubsSummary(subs.rows, priceIds(get), now),
      money: stripeMoneySummary(txns.rows, now), complete: subs.complete && txns.complete };
  } catch (e) { snap.stripe = { connected: false, why: String(e.message || e).slice(0, 160) }; }
  try {
    const owners = get("OSAP_OWNERS"), early = earlyAccess(get), users = [];
    for (let page = 1; page <= 50; page++) { const b = await listUsers({ page, perPage: 100 }); users.push(...b); if (b.length < 100) break; }
    snap.users = { connected: true, early_access: early, ...usersSummary(users, { isOwner: (u) => isOwner(u, owners), planOf: (u) => planOf(u, owners, tierOfRoles, early) }, now) };
  } catch (e) { snap.users = { connected: false, why: String(e.message || e).slice(0, 160) }; }
  try {
    const n = (await askStore.get("count/" + today, { type: "json" })) || { n: 0 };
    snap.ask = { connected: true, today: Number(n.n) || 0, basis: "Questions answered by Ask about this country today (UTC)." };
  } catch (e) { snap.ask = { connected: false, why: String(e.message || e).slice(0, 160) }; }
  try {
    const r = await fetchImpl(DAILY_JS); const c = r.ok ? claudeSpendFromDaily(await r.text(), today) : null;
    snap.claude = c ? { connected: true, ...c } : { connected: false, why: r.ok ? "today's daily summary has not run yet" : "daily.js answered " + r.status };
  } catch (e) { snap.claude = { connected: false, why: String(e.message || e).slice(0, 160) }; }
  return snap;
}

/** Saves a snapshot: latest, and the day's row in the history (a later run the same day replaces it). */
export async function save(store, snap) {
  const hist = (await store.get("history", { type: "json" })) || [];
  await store.setJSON("latest", snap);
  await store.setJSON("history", upsertHistory(hist, dailyRow(snap)));
}

export default async () => {
  const store = getStore({ name: "ceo-metrics", consistency: "strong" });
  const snap = await snapshot({ get: (k) => Netlify.env.get(k), listUsers: (o) => admin.listUsers(o),
    askStore: getStore({ name: "osap-ask", consistency: "strong" }) });
  await save(store, snap);
  return new Response("ok");
};

export const config = { schedule: "17 * * * *" };
