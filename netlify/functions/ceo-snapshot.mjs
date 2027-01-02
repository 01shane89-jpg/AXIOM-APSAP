// The CEO analytics snapshot (tools/ceo_metrics.mjs): once an hour, read Stripe, Netlify Identity, the Ask quota store and the
// daily summary's Claude spend, and keep the result in the private Blobs store "ceo-metrics" (latest + one row a UTC day).
// Read-only everywhere: Stripe is only listed (GET), Identity only listed, nothing is written but this store.
// A source that fails or is not set up is recorded as { connected: false, why } so the dashboard says so instead of zero.
import { getStore } from "@netlify/blobs";
import { admin } from "@netlify/identity";
import { tierOfRoles } from "../../tools/tiers.mjs";
import { isOwner, planOf, earlyAccess } from "../../tools/owner.mjs";
import { stripeEnv, MANAGED_API_VERSION } from "../../tools/stripe.mjs";
import { priceIds, stripeSubsSummary, stripeMoneySummary, usersSummary, claudeSpendFromDaily, dailyRow, upsertHistory,
  readInsights, IG_ACCOUNT_METRICS, IG_MEDIA_METRICS, pickIgToken, needsRefresh, redactIg } from "../../tools/ceo_metrics.mjs";
import { buyersLine, ownAccount, provesItself } from "../../tools/buyers.mjs";
import { trialSummary } from "../../tools/trial.mjs";
import { rollUp, NAMES as USAGE_NAMES, BASIS as USAGE_BASIS, STORE as USAGE_STORE } from "../../tools/usage.mjs";
import { PAGES } from "../../tools/repo_home.mjs";

const DAILY_JS = PAGES + "/data/live/daily.js";
const MAX_PAGES = 20; // 2,000 rows a list at most, inside the function's time limit

async function stripeList(key, path, params, fetchImpl) {
  const rows = []; let after = null;
  for (let p = 0; p < MAX_PAGES; p++) {
    const q = new URLSearchParams({ limit: "100" });
    for (const [k, v] of Object.entries(params)) for (const x of [].concat(v)) q.append(k, x);
    if (after) q.set("starting_after", after);
    const r = await fetchImpl("https://api.stripe.com/v1/" + path + "?" + q, { headers: { authorization: "Bearer " + key, "stripe-version": MANAGED_API_VERSION } });
    if (!r.ok) throw new Error("Stripe " + path + " answered " + r.status);
    const j = await r.json(); rows.push(...(j.data || []));
    if (!j.has_more || !j.data || !j.data.length) return { rows, complete: true };
    after = j.data[j.data.length - 1].id;
  }
  return { rows, complete: false };
}

const IG = "https://graph.instagram.com", FB = "https://graph.facebook.com/v23.0";
const IG_MEDIA_N = 12;
async function igGet(fetchImpl, path, params, token, base = IG) {
  const u = new URL(base + path);
  for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, v);
  u.searchParams.set("access_token", token);
  const r = await fetchImpl(String(u));
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(redactIg((j.error && j.error.message) || "Instagram answered " + r.status).split(token).join("***"));
  return j;
}
/**
 * Axiom's Instagram numbers (Instagram API with Instagram Login, token IG_TOKEN from the Meta app's dashboard): followers,
 * the last day's account reach/views/engagement, and the latest posts with Meta's own per-post numbers. Read-only.
 * The 60-day token is refreshed every IG_REFRESH_DAYS and the new one kept in the private Blobs store `secrets` (never
 * returned by any endpoint, never logged). Metrics Meta refuses are null, never guessed.
 */
export async function instagram({ get, fetchImpl, secrets, now }) {
  // Two kinds of token: "Instagram API with Instagram Login" (graph.instagram.com, /me, 60 days, refreshed here), or
  // "with Facebook Login" (graph.facebook.com, IG_USER_ID = the Instagram business account id, a Page token that does not expire)
  const fbId = String(get("IG_USER_ID") || "").trim(), base = fbId ? FB : IG;
  const t = fbId ? (String(get("IG_TOKEN") || "").trim() ? { token: String(get("IG_TOKEN")).trim(), refreshed_at: new Date(now).toISOString() } : null)
    : pickIgToken(get("IG_TOKEN"), secrets ? await secrets.get("ig-token", { type: "json" }).catch(() => null) : null);
  if (!t) return { connected: false, why: "IG_TOKEN is not set (Meta app \"Axiom stats\")" };
  let token = t.token, refreshed = null;
  if (!fbId && secrets && needsRefresh(t, now)) {
    try {
      const r = await igGet(fetchImpl, "/refresh_access_token", { grant_type: "ig_refresh_token" }, token);
      if (r.access_token) { token = r.access_token; refreshed = new Date(now + (Number(r.expires_in) || 0) * 1000).toISOString();
        await secrets.setJSON("ig-token", { token, refreshed_at: new Date(now).toISOString(), from_env: t.from_env }); }
    } catch (e) { /* a token under 24 h old can't be refreshed yet: keep using it */ }
  }
  try {
    const me = await igGet(fetchImpl, "/" + (fbId || "me"), { fields: (fbId ? "id" : "user_id") + ",username,followers_count,follows_count,media_count" }, token, base);
    const id = fbId || me.user_id || me.id, until = Math.floor(now / 1000), since = until - 86400;
    let day = {}, dayWhy = null;
    try { day = readInsights(await igGet(fetchImpl, `/${id}/insights`, { metric: IG_ACCOUNT_METRICS.join(","), period: "day", metric_type: "total_value", since: String(since), until: String(until) }, token, base)); }
    catch (e) { dayWhy = String(e.message); }
    const list = await igGet(fetchImpl, `/${id}/media`, { fields: "id,media_type,media_product_type,timestamp,permalink,caption,like_count,comments_count", limit: String(IG_MEDIA_N) }, token, base);
    const media = await Promise.all((list.data || []).slice(0, IG_MEDIA_N).map(async (m) => {
      let ins = {};
      // a metric Meta doesn't offer for this kind of post fails the whole call: then ask for the ones every post has
      try { ins = readInsights(await igGet(fetchImpl, `/${m.id}/insights`, { metric: IG_MEDIA_METRICS.join(",") }, token, base)); }
      catch (e) { try { ins = readInsights(await igGet(fetchImpl, `/${m.id}/insights`, { metric: "reach,saved" }, token, base)); } catch (e2) { ins = {}; } }
      return { date: String(m.timestamp || "").slice(0, 10), type: m.media_product_type === "REELS" ? "Reel" : String(m.media_type || "").toLowerCase(),
        permalink: /^https:\/\/(www\.)?instagram\.com\//.test(m.permalink || "") ? m.permalink : null, caption: String(m.caption || "").split("\n")[0].slice(0, 90),
        likes: m.like_count ?? ins.likes ?? null, comments: m.comments_count ?? ins.comments ?? null, reach: ins.reach ?? null, views: ins.views ?? null,
        saved: ins.saved ?? null, shares: ins.shares ?? null };
    }));
    return { connected: true, username: me.username || null, followers: me.followers_count ?? null, follows: me.follows_count ?? null, posts: me.media_count ?? null,
      day, day_why: dayWhy, media, token_refreshed_until: refreshed, basis: "Meta's own numbers from the Instagram API, unchanged." };
  } catch (e) { return { connected: false, why: String(e.message).split(token).join("***") }; }
}

/** Every team record in the "osap-teams" store. A record that cannot be read fails the whole read: a missing team would be a
    false disagreement. */
export async function allTeams(store) {
  const { blobs } = await store.list({ prefix: "t/" });
  return Promise.all(blobs.map(async (b) => { const t = await store.get(b.key, { type: "json" }); if (!t) throw new Error("a team record could not be read"); return t; }));
}

/** Tonight's buyers line (tools/buyers.mjs). Anything unread means no count at all, never a zero. */
async function buyers({ env, get, fetchImpl, users, teamStore, now }) {
  if (!env.ok) return { connected: false, why: "Stripe is not set up on this site" };
  if (env.test) return { connected: false, why: "this site holds a Stripe test key" };
  if (!users) return { connected: false, why: "the accounts could not be read" };
  if (!teamStore) return { connected: false, why: "the teams could not be read" };
  if (!provesItself(now)) return { connected: false, why: "the planted test buyer was not counted correctly" };
  const [subs, charges, disputes, teams] = await Promise.all([
    stripeList(env.key, "subscriptions", { status: "all", "expand[]": ["data.customer", "data.discounts", "data.latest_invoice"] }, fetchImpl),
    stripeList(env.key, "charges", { "expand[]": ["data.customer", "data.balance_transaction"] }, fetchImpl),
    stripeList(env.key, "disputes", {}, fetchImpl), allTeams(teamStore)]);
  if (!subs.complete || !charges.complete || !disputes.complete) return { connected: false, why: "Stripe holds more rows than one run reads" };
  return { connected: true, ...buyersLine({ subs: subs.rows, charges: charges.rows, disputes: disputes.rows, users, teams },
    { owners: get("OSAP_OWNERS"), tests: get("OSAP_TEST_ACCOUNTS"), company: get("OSAP_COMPANY_ACCOUNTS"), prices: env.all }, now) };
}

/** Builds one snapshot. Every dependency is passed in, so tests run it with fakes. */
export async function snapshot({ get, fetchImpl = fetch, listUsers, askStore, secrets = null, usageStore = null, teamStore = null, now = Date.now() }) {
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
  let accounts = null;
  try {
    const owners = get("OSAP_OWNERS"), early = earlyAccess(get), users = [];
    for (let page = 1; page <= 50; page++) { const b = await listUsers({ page, perPage: 100 }); users.push(...b); if (b.length < 100) break; }
    accounts = users;
    snap.users = { connected: true, early_access: early, ...usersSummary(users, { isOwner: (u) => isOwner(u, owners), planOf: (u) => planOf(u, owners, tierOfRoles, early) }, now) };
  } catch (e) { snap.users = { connected: false, why: String(e.message || e).slice(0, 160) }; }
  // the 14-day free trials: how many began, ended and turned into a paid plan (counts only)
  snap.trials = accounts ? { connected: true, ...trialSummary(accounts, { leaveOut: (u) => ownAccount(u, { owners: get("OSAP_OWNERS"), company: get("OSAP_COMPANY_ACCOUNTS"), tests: get("OSAP_TEST_ACCOUNTS") }) }, now) }
    : { connected: false, why: "the accounts could not be read" };
  try { snap.buyers = await buyers({ env, get, fetchImpl, users: accounts, teamStore, now }); }
  catch (e) { snap.buyers = { connected: false, why: String(e.message || e).slice(0, 160) }; }
  try {
    const n = (await askStore.get("count/" + today, { type: "json" })) || { n: 0 };
    snap.ask = { connected: true, today: Number(n.n) || 0, basis: "Questions answered by Ask about this country today (UTC)." };
  } catch (e) { snap.ask = { connected: false, why: String(e.message || e).slice(0, 160) }; }
  try {
    const r = await fetchImpl(DAILY_JS); const c = r.ok ? claudeSpendFromDaily(await r.text(), today) : null;
    snap.claude = c ? { connected: true, ...c } : { connected: false, why: r.ok ? "today's daily summary has not run yet" : "daily.js answered " + r.status };
  } catch (e) { snap.claude = { connected: false, why: String(e.message || e).slice(0, 160) }; }
  try { snap.instagram = await instagram({ get, fetchImpl, secrets, now }); }
  catch (e) { snap.instagram = { connected: false, why: redactIg(e.message) }; }
  // feature use counts (tools/usage.mjs): anonymous totals by day and plan; also closes finished days in the store
  if (!usageStore) snap.usage = { connected: false, why: "feature counts are not set up" };
  else try { snap.usage = { connected: true, ...(await rollUp(usageStore, now)), names: USAGE_NAMES, basis: USAGE_BASIS }; }
  catch (e) { snap.usage = { connected: false, why: String(e.message || e).slice(0, 160) }; }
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
    askStore: getStore({ name: "osap-ask", consistency: "strong" }), secrets: getStore({ name: "ceo-secrets", consistency: "strong" }),
    usageStore: getStore({ name: USAGE_STORE, consistency: "strong" }), teamStore: getStore({ name: "osap-teams", consistency: "strong" }) });
  await save(store, snap);
  return new Response("ok");
};

export const config = { schedule: "17 * * * *" };
