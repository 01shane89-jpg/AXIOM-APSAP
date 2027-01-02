// The buyers line (tools/buyers.mjs) and its run inside the snapshot. Every account here is made up (example.org).
// Run from the repo root after `npm ci --prefix netlify`: node tests/buyers.test.mjs
import { buyersLine, provesItself, subMonthlyCents } from "../tools/buyers.mjs";
import { snapshot } from "../netlify/functions/ceo-snapshot.mjs";
import { dailyRow } from "../tools/ceo_metrics.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const now = Date.parse("2026-12-25T06:00:00Z"), sec = (ms) => Math.floor(ms / 1000), DAY = 86400e3;
const prices = { mid: ["pm_m", "pm_y"], full: ["pf_m", "pf_y"] };
const P = { pm_m: [500, "month"], pm_y: [5000, "year"], pf_m: [1000, "month"], pf_y: [10000, "year"], seat: [3900, "month"] };
const item = (id, quantity = 1) => ({ quantity, price: { id, currency: "usd", unit_amount: P[id][0], recurring: { interval: P[id][1], interval_count: 1 } } });
const sub = (n, price, meta = {}, x = {}) => ({ id: "sub_" + n, status: "active", livemode: true, created: sec(now - 5 * DAY), currency: "usd", customer: { id: "cus_" + n, email: n + "@example.org" },
  items: { data: [item(price)] }, metadata: { osap_uid: "uid-" + n, ...meta }, ...x });
const ch = (n, cents, x = {}) => ({ id: "ch_" + n, status: "succeeded", livemode: true, created: sec(now - 5 * DAY), currency: "usd", amount_captured: cents, amount_refunded: 0, customer: { id: "cus_" + n, email: n + "@example.org" }, metadata: {}, ...x });
const user = (n, tier, x = {}, email = n + "@example.org") => ({ id: "uid-" + n, email, confirmed_at: "x", app_metadata: { roles: tier ? [tier] : [], ...(tier ? { osap_plan: { tier, status: "active", subscription: "sub_" + n } } : {}), ...x } });
const line = (d, o = {}) => buyersLine(d, { prices, owners: "boss@example.org", ...o }, now);
const T1 = "team-" + "1".repeat(32), teamSub = (n, x = {}) => ({ ...sub(n, "pm_m", {}, x), items: { data: [item("seat", 3)] }, metadata: { osap_team: T1, osap_plan: "team", ...(x.metadata || {}) } });
const team = (by, subId, members = [by], x = {}) => ({ id: T1, plan: "team", status: "active", by: "uid-" + by, members: Object.fromEntries(members.map((m) => ["uid-" + m, {}])), billing: { subscription: subId }, ...x });

/* ---------- who counts ---------- */
let r = line({ subs: [sub("a", "pf_y", { osap_src: "ct02" })], charges: [ch("a", 10000)], users: [user("a", "full")] });
ok(r.buyers === 1 && r.monthly_usd === 8.33 && r.tagged === 1 && r.by_source.ct02 === 1 && r.agree, "one outside buyer: counted, a month's worth, source link, both sides agree");
ok(r.rows[0].plan === "full" && r.rows[0].customer === "cus_a" && !JSON.stringify(r).includes("@"), "a buyer's row holds a customer id and never an email");
r = line({ subs: [sub("a", "pf_m", { osap_test: "1" })], charges: [ch("a", 1000)], users: [user("a", "full")] });
ok(r.buyers === 0 && r.left_out.test === 1, "marked osap_test: left out");
r = line({ subs: [sub("a", "pf_m")], charges: [ch("a", 1000)], users: [user("a", "full")] }, { tests: " A@Example.org ,x@example.org" });
ok(r.buyers === 0 && r.left_out.test === 1, "on the private test list: left out, whatever the capitals");
r = line({ subs: [sub("a", "pf_m", {}, { livemode: false })], charges: [ch("a", 1000)], users: [user("a", "full")] });
ok(r.buyers === 0 && r.left_out.test === 1, "a sandbox payment never counts");
r = line({ subs: [sub("a", "pf_m")], charges: [ch("a", 1000, { amount_refunded: 1000 })], users: [user("a", "full")] });
ok(r.buyers === 0 && r.left_out.refunded === 1, "refunded in full: left out");
r = line({ subs: [sub("a", "pf_m")], charges: [ch("a", 1000, { amount_refunded: 400 })], users: [user("a", "full")] });
ok(r.buyers === 1 && r.rows[0].kept_usd === 6, "refunded in part: counted, with what we kept");
r = line({ subs: [sub("a", "pf_m")], charges: [ch("a", 1000)], disputes: [{ charge: "ch_a", status: "needs_response" }], users: [user("a", "full")] });
ok(r.buyers === 0, "a payment in dispute is not kept money");
r = line({ subs: [sub("a", "pf_m")], charges: [ch("a", 1000)], disputes: [{ charge: "ch_a", status: "won" }], users: [user("a", "full")] });
ok(r.buyers === 1, "a dispute we won is kept money");
r = line({ subs: [sub("a", "pf_m", {}, { latest_invoice: { amount_paid: 0 } })], users: [user("a", "full")] });
ok(r.buyers === 0 && r.left_out.free === 1 && r.agree, "a free month by promotion code: not a buyer");
r = line({ subs: [sub("a", "pf_m", {}, { latest_invoice: { amount_paid: 1000 } })], users: [user("a", "full")] });
ok(r.buyers === 0 && r.left_out.free === 0 && r.disagreements[0].kind === "payment_not_found", "a paid invoice with no payment is reported, never filed as free");
r = line({ subs: [sub("a", "pf_m", {}, { status: "canceled" })], charges: [ch("a", 1000)], users: [user("a", null)] });
ok(r.buyers === 1 && r.paying_now === 0 && r.monthly_usd === 0 && r.agree, "canceled but not refunded: they did buy, and pay nothing now");
r = line({ users: [user("a", null, { osap_beta: { id: "x" } }), user("b", null, { osap_comp: { tier: "full" } }), { id: "h", email: "h@example.org", app_metadata: { roles: ["full"] } }] });
ok(r.buyers === 0 && r.agree, "free codes, comps and hand-given Full: not buyers, not disagreements");
r = line({ charges: [ch("a", 1000, { status: "failed" })] });
ok(r.buyers === 0 && Object.values(r.left_out).every((n) => n === 0), "a failed payment is nobody");
r = line({ charges: [ch("a", 120000)] });
ok(r.buyers === 1 && r.rows[0].plan === "one-time", "a one-time payment such as a report counts");
r = line({ charges: [ch("a", 1000, { customer: null })] });
ok(r.buyers === 0 && r.disagreements[0].kind === "unknown_payer", "money from nobody we can name is reported, not counted");
r = line({ subs: [sub("a", "pf_m")], charges: [ch("a", 1500, { currency: "jpy", balance_transaction: { amount: 990, currency: "usd" } })], users: [user("a", "full")] });
ok(r.buyers === 1 && r.rows[0].kept_usd === 9.9, "paid in another currency: what reached us in US dollars");

/* ---------- the company's own accounts ---------- */
for (const [what, u, o] of [["the owner", user("a", "full", {}, "boss@example.org")], ["a company address", user("a", "full", {}, "x@axiom-intelligence-systems.com")],
  ["a staff role", { ...user("a", "full"), app_metadata: { roles: ["full", "qa"], osap_plan: { tier: "full", status: "active", subscription: "sub_a" } } }], ["the private staff list", user("a", "full"), { company: "a@example.org" }]]) {
  r = line({ subs: [sub("a", "pf_m")], charges: [ch("a", 1000)], users: [u] }, o);
  ok(r.buyers === 0 && r.left_out.company === 1, what + " is not a buyer");
}
r = line({ subs: [sub("a", "pf_m")], charges: [ch("a", 1000)], users: [user("a", "full", {}, "x@axiom-intelligence-systems.com.example.org")] });
ok(r.buyers === 1, "an address that only looks like ours is outside");

/* ---------- the December 2026 shape: a team the owner pays for, and a staff Mid bought under a private email ---------- */
const seat = { osap_seat: { team: T1, until: new Date(now + 20 * DAY).toISOString() } };
r = line({ subs: [sub("k", "pm_m"), teamSub("o")], charges: [ch("k", 500), ch("o", 11700)], teams: [team("o", "sub_o", ["o", "k"])],
  users: [user("o", null, seat, "boss@example.org"), user("k", "mid", seat, "k@axiom-intelligence-systems.com")] });
ok(r.buyers === 0 && r.monthly_usd === 0 && r.left_out.company === 2 && r.stripe_live === 2, "Stripe shows two paying, $122 a month: the buyers line says zero");
ok(!r.agree && r.disagreements.length === 1 && r.disagreements[0].kind === "plan_and_seat" && r.disagreements[0].account === "k@axiom-intelligence-systems.com" && r.disagreements[0].who === "company", "and names the account that pays for Mid while a seat covers it");
r = line({ subs: [sub("c", "pf_m"), teamSub("o")], charges: [ch("c", 1000), ch("o", 11700)], teams: [team("o", "sub_o", ["o", "c"])], users: [user("o", null, {}, "boss@example.org"), user("c", "full")] });
ok(r.buyers === 0 && r.left_out.company === 2, "someone on the company's own team is not an outside buyer");

/* ---------- outside teams ---------- */
r = line({ subs: [teamSub("a")], charges: [ch("a", 11700)], teams: [team("a", "sub_a", ["a", "b"])], users: [user("a", null), user("b", null)] });
ok(r.buyers === 1 && r.monthly_usd === 117 && r.rows[0].plan === "team" && r.by_source.none === 1 && r.agree, "a paying team is one buyer at three seats");
r = line({ subs: [teamSub("a", { discounts: [{ coupon: { percent_off: 30, duration: "repeating" }, end: sec(now + 300 * DAY) }] })], charges: [ch("a", 8190)], teams: [team("a", "sub_a")], users: [user("a", null)] });
ok(r.monthly_usd === 81.9, "a running launch discount comes off the monthly amount");
ok(subMonthlyCents(teamSub("a", { discounts: [{ coupon: { percent_off: 30 }, end: sec(now - DAY) }] }), now) === 11700, "a discount that ended does not");
const pilot = { plan: "pilot", billing: { transaction: "pi_a" }, pilot: { transaction: "pi_a", ends: new Date(now + 30 * DAY).toISOString() } }, pay = ch("a", 250000, { customer: null, receipt_email: "a@example.org", payment_intent: "pi_a", metadata: { osap_team: T1, osap_plan: "pilot" } });
r = line({ charges: [pay], teams: [team("a", null, ["a"], pilot)], users: [user("a", null)] });
ok(r.buyers === 1 && r.rows[0].plan === "pilot" && r.agree, "a paid pilot (one payment, no subscription) is a buyer");
ok(r.rows[0].src === null && r.by_source.none === 1, "a pilot with no tag shows no source");
r = line({ charges: [{ ...pay, metadata: { ...pay.metadata, osap_src: "ct05" } }], teams: [team("a", null, ["a"], pilot)], users: [user("a", null)] });
ok(r.buyers === 1 && r.tagged === 1 && r.by_source.ct05 === 1, "a pilot's link is read from its payment");
r = line({ subs: [teamSub("a", { metadata: { osap_src: "li-team" } })], charges: [ch("a", 11700)], teams: [team("a", "sub_a", ["a", "b"])], users: [user("a", null), user("b", null)] });
ok(r.tagged === 1 && r.by_source["li-team"] === 1 && r.rows[0].plan === "team" && r.monthly_usd === 117 && r.agree, "a team that came by a link: one tagged buyer, with its source");
r = line({ charges: [{ ...pay, metadata: { ...pay.metadata, osap_test: "1" } }], teams: [team("a", null, ["a"], pilot)], users: [user("a", null)] });
ok(r.buyers === 0 && r.left_out.test === 1, "a test pilot, marked on its payment, is left out");

/* ---------- one person, once ---------- */
r = line({ subs: [sub("a", "pm_m", {}, { status: "canceled" }), sub("a2", "pf_m", { osap_uid: "uid-a" })], charges: [ch("a", 500), ch("a2", 1000)], users: [{ ...user("a", "full"), app_metadata: { roles: ["full"], osap_plan: { tier: "full", status: "active", subscription: "sub_a2" } } }] });
ok(r.buyers === 1 && r.rows[0].kept_usd === 15 && r.agree, "one account with two Stripe customers is one buyer");

/* ---------- Stripe against our accounts ---------- */
const kinds = (d) => line(d).disagreements.map((x) => x.kind + " " + x.account).join();
const paid = { subs: [sub("a", "pf_m")], charges: [ch("a", 1000)] };
ok(kinds({ ...paid, users: [user("a", null)] }) === "stripe_only a@example.org", "paying, but the account has no plan: named");
ok(kinds({ ...paid, users: [user("a", "mid")] }) === "stripe_only a@example.org", "paying for Full, shown as Mid: named");
ok(kinds({ ...paid, users: [] }) === "no_account a@example.org", "paying, but the account is gone: named");
ok(kinds({ users: [user("a", "full")] }) === "osap_only a@example.org", "a paid plan with no live subscription: named");
ok(kinds({ subs: [sub("a", "pf_m"), { ...sub("a", "pm_m"), id: "sub_b" }], charges: [ch("a", 1000)], users: [user("a", "full")] }) === "two_subscriptions a@example.org", "billed twice: named");
ok(kinds({ subs: [sub("a", "pf_m", { osap_uid: undefined })], charges: [ch("a", 1000)] }) === "unlinked a@example.org", "a subscription tied to no account: named");
ok(kinds({ subs: [teamSub("a")], charges: [ch("a", 11700)], users: [user("a", null)] }) === "team_stripe_only a@example.org", "a team subscription with no team: named");
ok(kinds({ teams: [team("a", "sub_a")], users: [user("a", null)] }) === "team_osap_only a@example.org", "a team marked paid that Stripe does not bill: named");
ok(kinds({ subs: [sub("a", "pf_m", {}, { created: sec(now - 60e3) })], charges: [ch("a", 1000)], users: [user("a", null)] }) === "", "bought a minute ago: the webhook gets time to arrive");
ok(provesItself(now), "the planted cases give the known answer");

/* ---------- inside the snapshot ---------- */
const env = { STRIPE_SECRET_KEY: "sk_live_x", STRIPE_PRICE_MID: "pm_m,pm_y", STRIPE_PRICE_FULL: "pf_m,pf_y", OSAP_EARLY_ACCESS: "off", OSAP_OWNERS: "boss@example.org", OSAP_TEST_ACCOUNTS: "t@example.org" };
const calls = [], lists = { subscriptions: [sub("a", "pf_m"), sub("t", "pf_m")], charges: [ch("a", 1000), ch("t", 1000)], disputes: [], balance_transactions: [] };
const fetchImpl = (bad) => async (url, o = {}) => { const u = new URL(url), k = u.pathname.split("/").pop(); calls.push([o.method || "GET", u]);
  return k === bad ? new Response("", { status: 500 }) : lists[k] ? Response.json({ data: lists[k], has_more: false }) : new Response("", { status: 404 }); };
const teamStore = (teams, broken) => ({ list: async () => ({ blobs: teams.map((t) => ({ key: "t/" + t.id })) }), get: async (k) => (broken ? null : teams.find((t) => "t/" + t.id === k)) });
const run = (x = {}) => snapshot({ get: (k) => ({ ...env, ...x.env })[k], fetchImpl: fetchImpl(x.bad), listUsers: x.listUsers || (async () => [user("a", "full"), user("t", "full"), user("g", "mid")]), askStore: { get: async () => null }, teamStore: teamStore(x.teams || [], x.broken), now });
let snap = await run(), row = dailyRow(snap);
ok(snap.buyers.connected && snap.buyers.buyers === 1 && snap.buyers.left_out.test === 1 && snap.buyers.disagreements[0].account === "g@example.org", "the snapshot carries the line and the named disagreement");
ok(row.buyers === 1 && row.buyers_monthly_usd === 10 && row.buyers_disagree === 1 && !JSON.stringify(row).includes("@"), "the nightly row keeps counts and never an account");
ok(calls.every(([m]) => m === "GET") && calls.some(([, u]) => u.searchParams.getAll("expand[]").length === 3), "Stripe is only read, with the customer, discounts and invoice expanded");
for (const [what, x] of [["Stripe payments unread", { bad: "charges" }], ["disputes unread", { bad: "disputes" }], ["accounts unread", { listUsers: async () => { throw new Error("down"); } }],
  ["a team record unread", { teams: [team("a", "sub_a")], broken: true }], ["a test key", { env: { STRIPE_SECRET_KEY: "sk_test_x" } }]]) {
  snap = await run(x);
  ok(snap.buyers.connected === false && snap.buyers.why && dailyRow(snap).buyers === null, what + ": no count and a reason, never zero");
}

console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
