// CEO analytics snapshots (tools/ceo_metrics.mjs, netlify/functions/ceo-snapshot.mjs, ceo-metrics.mjs).
// Run from the repo root after `npm ci --prefix netlify`: node tests/ceo_metrics.test.mjs. Stripe, Identity and Blobs are fakes.
import { tokenOk, monthlyCents, stripeSubsSummary, stripeMoneySummary, usersSummary, claudeSpendFromDaily, dailyRow, upsertHistory, HISTORY_MAX } from "../tools/ceo_metrics.mjs";
import { snapshot, save, instagram } from "../netlify/functions/ceo-snapshot.mjs";
import { pickIgToken, needsRefresh, readInsights } from "../tools/ceo_metrics.mjs";
import { answer } from "../netlify/functions/ceo-metrics.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const now = Date.parse("2026-12-04T06:00:00Z"), sec = (ms) => Math.floor(ms / 1000), DAY = 86400e3;
const TOKEN = "t".repeat(40);

/* ---------- the server token: deny by default ---------- */
ok(tokenOk("Bearer " + TOKEN, TOKEN), "the right token is accepted");
ok(!tokenOk("Bearer " + TOKEN + "x", TOKEN), "a longer token is refused");
ok(!tokenOk("Bearer wrong", TOKEN), "a wrong token is refused");
ok(!tokenOk(null, TOKEN), "no header is refused");
ok(!tokenOk("Bearer short", "short"), "a token under 32 characters lets nobody in");
ok(!tokenOk("Bearer ", ""), "an unset token lets nobody in");
ok(!tokenOk(TOKEN, TOKEN), "a token without Bearer is refused");

/* ---------- revenue from subscriptions ---------- */
const prices = { mid: ["pm_m", "pm_y"], full: ["pf_m", "pf_y"] };
const P = { pm_m: [500, "month"], pm_y: [5000, "year"], pf_m: [1000, "month"], pf_y: [10000, "year"], x_m: [700, "month"] };
const sub = (id, price, status, created = now - 60 * DAY, extra = {}) => ({ id, status, created: sec(created), currency: "usd",
  items: { data: [{ quantity: 1, price: { id: price, currency: "usd", unit_amount: P[price][0], recurring: { interval: P[price][1], interval_count: 1 } } }] }, ...extra });
ok(Math.abs(monthlyCents({ unit_amount: 10000, recurring: { interval: "year", interval_count: 1 } }) - 10000 / 12) < 1e-9, "a yearly price counts a twelfth a month");
ok(monthlyCents({ unit_amount: 500 }) === 0, "a one-off price adds no MRR");
const subs = [
  sub("s1", "pm_m", "active", now - 5 * DAY), sub("s2", "pf_y", "active"), sub("s3", "pf_m", "past_due"),
  sub("s4", "pm_m", "trialing", now - 2 * DAY), sub("s5", "pf_m", "canceled", now - 90 * DAY, { canceled_at: sec(now - 3 * DAY), ended_at: sec(now - 3 * DAY) }),
  sub("s6", "pm_m", "incomplete"),
];
let s = stripeSubsSummary(subs, prices, now);
ok(s.mrr_usd === Math.round(500 + 10000 / 12 + 1000) / 100, "MRR = Mid monthly + Full yearly / 12 + Full monthly (past due still owed): " + s.mrr_usd);
ok(s.paying === 3 && s.past_due === 1 && s.trialing === 1, "3 paying (1 past due), 1 trial");
ok(s.by_plan.mid.monthly === 1 && s.by_plan.full.yearly === 1 && s.by_plan.full.monthly === 1, "paying counted by plan and interval");
ok(s.new_30d === 2 && s.cancelled_30d === 1, "2 new and 1 cancelled in 30 days");
ok(/before discounts, tax and Stripe fees/.test(s.basis), "MRR says what it is");
s = stripeSubsSummary([{ ...sub("e1", "pm_m", "active"), currency: "eur", items: { data: [{ price: { id: "pm_m", currency: "eur", unit_amount: 500, recurring: { interval: "month" } } }] } }], prices, now);
ok(s.mrr_usd === 0 && s.other_currency === 1 && s.paying === 0, "a non-USD subscription is counted aside, not added to USD");
ok(stripeSubsSummary([sub("o", "x_m", "active")], prices, now).by_plan.other.monthly === 1, "a price that is not a plan's shows as other");

/* ---------- money that moved ---------- */
const tx = (type, amount, fee, daysAgo) => ({ type, amount, fee, net: amount - fee, currency: "usd", created: sec(now - daysAgo * DAY) });
const m = stripeMoneySummary([tx("charge", 1000, 59, 1), tx("charge", 500, 45, 40), tx("refund", -500, 0, 2), tx("payment", 5000, 175, 10), { ...tx("charge", 999, 0, 1), currency: "gbp" }], now);
ok(m.last_30d.gross_usd === 60 && m.last_30d.refunds_usd === -5 && m.last_30d.charges === 2 && m.last_30d.refunds === 1, "30-day gross and refunds (older and non-USD left out)");
ok(m.last_30d.fees_usd === 2.34 && m.last_30d.net_usd === 52.66, "fees and net after fees and refunds");
ok(m.by_day["2026-12-03"].gross_usd === 10 && m.by_day["2026-12-02"].refunds_usd === -5, "money grouped by UTC day");
const paid = stripeMoneySummary([tx("charge", 1000, 59, 5), tx("payout", -941, 0, 2), tx("payout", -300, 0, 1), tx("payout_failure", 300, 0, 1), tx("topup", 700, 0, 1), tx("stripe_fee", -20, 0, 1)], now);
ok(paid.last_30d.net_usd === 9.21 && paid.last_30d.gross_usd === 10, "money sent to or from our own bank does not change what was collected; a separate Stripe fee still does");
ok(Object.values(paid.by_day).reduce((a, d) => a + d.net_usd, 0).toFixed(2) === "9.21", "the days leave it out too");

/* ---------- usage from Identity ---------- */
const u = (email, roles, joinedAgo, seenAgo, extra = {}) => ({ email, createdAt: new Date(now - joinedAgo * DAY).toISOString(), confirmedAt: "x",
  appMetadata: { roles, ...(seenAgo != null ? { osap_seen: new Date(now - seenAgo * DAY).toISOString() } : {}) }, ...extra });
const people = [u("boss@x", ["owner"], 100, 0), u("a@x", [], 3, 0.5), u("b@x", ["mid"], 20, 5), u("c@x", ["full"], 60, 20), u("d@x", [], 200, null, { confirmedAt: null })];
const us = usersSummary(people, { isOwner: (x) => (x.appMetadata.roles || []).includes("owner"), planOf: (x) => (x.appMetadata.roles || []).find((r) => r === "mid" || r === "full") || "free" }, now);
ok(us.total === 4 && us.owner_accounts === 1 && us.confirmed === 3, "the owner is left out of the counts");
ok(us.by_plan.free === 2 && us.by_plan.mid === 1 && us.by_plan.full === 1, "accounts by plan");
ok(us.new_7d === 1 && us.new_30d === 2, "new sign-ups in 7 and 30 days");
ok(us.active_1d === 1 && us.active_7d === 2 && us.active_30d === 3 && us.active_30d_by_plan.full === 1, "active in 1, 7, 30 days (by plan)");
ok(!JSON.stringify(us).includes("@"), "no email leaves the summary");

/* ---------- Claude spend from the daily summary ---------- */
const djs = 'window.OSAP_DAILY_INDEX={"date":"2026-12-04","ai":{"claude":{"cap_usd":1,"spent_today_usd":0.1078}}};';
ok(claudeSpendFromDaily(djs, "2026-12-04").spent_usd === 0.1078, "today's Claude spend is read");
ok(claudeSpendFromDaily(djs, "2026-12-05") === null, "yesterday's file is not today's spend");
ok(claudeSpendFromDaily("garbage", "2026-12-04") === null, "an unreadable file gives nothing, not zero");

/* ---------- history: one row a day, idempotent ---------- */
let h = upsertHistory([], { d: "2026-12-03", mrr_usd: 1 });
h = upsertHistory(h, { d: "2026-12-04", mrr_usd: 2 }); h = upsertHistory(h, { d: "2026-12-04", mrr_usd: 3 });
ok(h.length === 2 && h[1].mrr_usd === 3, "a later snapshot the same day replaces that day's row");
ok(JSON.stringify(upsertHistory(h, { d: "2026-12-04", mrr_usd: 3 })) === JSON.stringify(h), "the same snapshot twice gives the same history");
let long = []; for (let i = 0; i < HISTORY_MAX + 5; i++) long = upsertHistory(long, { d: new Date(now - i * DAY).toISOString().slice(0, 10) });
ok(long.length === HISTORY_MAX && long[0].d < long[long.length - 1].d, "history is capped and oldest first");

/* ---------- the snapshot, with fakes ---------- */
const env = { STRIPE_SECRET_KEY: "sk_live_x", STRIPE_PRICE_MID: "pm_m,pm_y", STRIPE_PRICE_FULL: "pf_m,pf_y", OSAP_EARLY_ACCESS: "off", OSAP_OWNERS: "boss@x" };
const calls = [];
const fakeFetch = async (url, opt = {}) => {
  calls.push({ url: String(url), method: opt.method || "GET" });
  if (String(url).includes("/v1/subscriptions")) return Response.json({ data: subs, has_more: false });
  if (String(url).includes("/v1/balance_transactions")) return Response.json({ data: [tx("charge", 1000, 59, 1)], has_more: false });
  if (String(url).endsWith("daily.js")) return new Response(djs);
  return new Response("", { status: 404 });
};
const mem = () => { const m = new Map(); return { get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), setJSON: async (k, v) => { m.set(k, JSON.stringify(v)); }, m }; };
const ask = mem(); await ask.setJSON("count/2026-12-04", { n: 7 });
const listUsers = async ({ page }) => (page === 1 ? people : []);
let snap = await snapshot({ get: (k) => env[k], fetchImpl: fakeFetch, listUsers, askStore: ask, now });
ok(snap.stripe.connected && snap.stripe.mode === "live" && snap.stripe.subs.paying === 3 && snap.stripe.money.last_30d.gross_usd === 10, "Stripe read into the snapshot");
ok(calls.every((c) => c.method === "GET") && calls.some((c) => /subscriptions\?.*status=all/.test(c.url)), "Stripe is only read (GET), never written");
ok(snap.users.connected && snap.users.total === 4 && snap.users.owner_accounts === 1, "Identity read, owner left out");
ok(snap.ask.today === 7 && snap.claude.spent_usd === 0.1078, "Ask count and Claude spend read");
ok(snap.buyers.connected === false && dailyRow(snap).buyers === null, "teams not read: no buyers count, not zero");
const noKey = await snapshot({ get: () => "", fetchImpl: fakeFetch, listUsers, askStore: ask, now });
ok(noKey.stripe.connected === false && /not set/.test(noKey.stripe.why), "no Stripe key: says not connected, not zero");
const down = await snapshot({ get: (k) => env[k], fetchImpl: async () => new Response("", { status: 500 }), listUsers: async () => { throw new Error("identity down"); }, askStore: ask, now });
ok(!down.stripe.connected && /500/.test(down.stripe.why) && !down.users.connected && !down.claude.connected, "a source that fails is reported as failed; the snapshot still completes");
ok(dailyRow(down).mrr_usd === null && dailyRow(down).users === null, "a failed source writes null in the history, never 0");

const store = mem();
await save(store, snap); await save(store, snap);
ok((await store.get("history")).length === 1 && (await store.get("latest")).at === snap.at, "saving the same snapshot twice keeps one day's row");

/* ---------- the endpoint ---------- */
const R = (auth, method = "GET") => new Request("https://x/api/ceo-metrics", { method, headers: auth ? { authorization: auth } : {} });
let r = await answer(R("Bearer " + TOKEN), { token: "", store });
ok(r.status === 503, "no token set on the site: 503 for everyone");
r = await answer(R(null), { token: TOKEN, store }); ok(r.status === 401, "no token sent: 401");
r = await answer(R("Bearer " + "x".repeat(40)), { token: TOKEN, store }); ok(r.status === 401, "wrong token: 401");
r = await answer(R("Bearer " + TOKEN, "POST"), { token: TOKEN, store }); ok(r.status === 405, "only GET");
r = await answer(R("Bearer " + TOKEN), { token: TOKEN, store });
const j = await r.json();
ok(r.status === 200 && j.latest.stripe.subs.paying === 3 && j.history.length === 1 && /no-store/.test(r.headers.get("cache-control")), "the right token gets latest + history, not cached");

/* ---------- Instagram ---------- */
const IGT = "IGAA" + "x".repeat(40), igCalls = [];
const igFetch = (mode = "ok") => async (url) => {
  const u = new URL(String(url)); igCalls.push(u);
  if (mode === "down") return Response.json({ error: { message: "Invalid OAuth access token " + u.searchParams.get("access_token") } }, { status: 400 });
  if (u.pathname.endsWith("/refresh_access_token")) return Response.json({ access_token: "IGAA" + "y".repeat(40), expires_in: 5184000 });
  if (/\/(me|1784)$/.test(u.pathname)) return Response.json({ id: "1784", user_id: "1784", username: "axiom", followers_count: 31, follows_count: 5, media_count: 40 });
  if (/1784\/insights$/.test(u.pathname)) return Response.json({ data: [{ name: "reach", total_value: { value: 120 } }, { name: "views", total_value: { value: 300 } }] });
  if (/1784\/media$/.test(u.pathname)) return Response.json({ data: [{ id: "m1", media_type: "VIDEO", media_product_type: "REELS", timestamp: "2026-12-03T10:00:00+0000", permalink: "https://www.instagram.com/reel/abc/", caption: "First line\nmore", like_count: 4, comments_count: 1 }, { id: "m2", media_type: "IMAGE", timestamp: "2026-12-01T10:00:00+0000", permalink: "javascript:alert(1)" }] });
  if (/m1\/insights$/.test(u.pathname)) return Response.json({ data: [{ name: "reach", values: [{ value: 90 }] }, { name: "views", values: [{ value: 150 }] }] });
  if (/m2\/insights$/.test(u.pathname)) return u.searchParams.get("metric").includes("views") ? Response.json({ error: { message: "metric not supported" } }, { status: 400 }) : Response.json({ data: [{ name: "reach", values: [{ value: 7 }] }] });
  return new Response("", { status: 404 });
};
ok(readInsights({ data: [{ name: "a", total_value: { value: 3 } }, { name: "b", values: [{ value: 1 }, { value: 2 }] }, { name: "c", values: [] }] }).b === 2, "insights: total value or the last value; none = null");
ok(pickIgToken("", null) === null, "no Instagram token: nothing to use");
ok(pickIgToken("A", { token: "B", from_env: "A", refreshed_at: "x" }).token === "B", "a refreshed token is used while the env token is the same");
ok(pickIgToken("C", { token: "B", from_env: "A" }).token === "C", "a new env token replaces the refreshed one");
ok(needsRefresh({ refreshed_at: null }, now) && !needsRefresh({ refreshed_at: new Date(now - DAY).toISOString() }, now) && needsRefresh({ refreshed_at: new Date(now - 8 * DAY).toISOString() }, now), "refresh when never refreshed or over 7 days old");
let ig = await instagram({ get: () => "", fetchImpl: igFetch(), secrets: mem(), now });
ok(!ig.connected && /IG_TOKEN is not set/.test(ig.why), "no token: Instagram not connected");
const igSec = mem(); igCalls.length = 0;
ig = await instagram({ get: (k) => ({ IG_TOKEN: IGT }[k]), fetchImpl: igFetch(), secrets: igSec, now });
ok(ig.connected && ig.followers === 31 && ig.day.reach === 120 && ig.media.length === 2, "Instagram Login token: followers, day reach and posts read");
ok(ig.media[0].type === "Reel" && ig.media[0].reach === 90 && ig.media[0].caption === "First line", "a post's own numbers and first caption line");
ok(ig.media[1].permalink === null && ig.media[1].reach === 7 && ig.media[1].views === null, "an unsafe link is dropped; a refused metric falls back and stays null");
ok((await igSec.get("ig-token")).token.startsWith("IGAAy") && igCalls.some((u) => u.pathname === "/refresh_access_token"), "the 60-day token is refreshed and kept in the private store");
ok(!igCalls.some((u) => u.searchParams.get("access_token") === IGT && u.pathname !== "/refresh_access_token"), "after a refresh the new token is used");
igCalls.length = 0;
ig = await instagram({ get: (k) => ({ IG_TOKEN: IGT, IG_USER_ID: "1784" }[k]), fetchImpl: igFetch(), secrets: mem(), now });
ok(ig.connected && igCalls.every((u) => u.origin === "https://graph.facebook.com") && !igCalls.some((u) => /refresh/.test(u.pathname)), "Facebook Login token: graph.facebook.com with the account id, no refresh");
ig = await instagram({ get: (k) => ({ IG_TOKEN: IGT, IG_USER_ID: "1784" }[k]), fetchImpl: igFetch("down"), secrets: mem(), now });
ok(!ig.connected && !ig.why.includes(IGT) && !/IGAA/.test(ig.why), "an error is reported without the token in it");
const snapIg = await snapshot({ get: (k) => ({ ...env, IG_TOKEN: IGT, IG_USER_ID: "1784" }[k]), fetchImpl: async (u, o) => (String(u).includes("graph.") ? igFetch()(u) : fakeFetch(u, o)), listUsers, askStore: ask, secrets: mem(), now });
ok(dailyRow(snapIg).ig_followers === 31 && dailyRow(snapIg).ig_reach === 120 && !JSON.stringify(snapIg).includes(IGT), "Instagram lands in the snapshot and history; the token never does");

if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
