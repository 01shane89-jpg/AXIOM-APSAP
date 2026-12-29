// The buyers line (owner 2026-12-25, CEO brief part 9): one count, checked every night, of people outside the company who have
// paid real money that we have kept, what they pay a month and which link brought each one in. Tests, refunds and free codes are
// left out. It also compares Stripe with OSAP's own accounts and teams, person by person, and names every account where they differ.
// netlify/functions/ceo-snapshot.mjs runs it hourly (the day's last run is that night's row); it goes only into the private store
// "ceo-metrics" and out through /api/ceo-metrics (server token). The result can hold an account's email (disagreements only), so
// never log it, and never put a real account in this file or its tests: this repository is public.
//
// Who is left out:
//   test     metadata osap_test "1" on the subscription or payment, or an email in OSAP_TEST_ACCOUNTS (comma-separated)
//   company  the owner, a company address, an OSAP staff role, an email in OSAP_COMPANY_ACCOUNTS, or anyone holding a seat on a
//            team that the company itself pays for
//   refunded, free   nothing kept: everything refunded or disputed, or nothing was ever charged (a code, a 100% promotion)
// One person with two logins or two Stripe customers counts once when an email, account or customer ties them together.
// Pure functions only, so tests run them in Node without Stripe or Netlify.
import { isOwner, seatActive } from "./owner.mjs";
import { planOfSub, srcTag } from "./stripe.mjs";
import { monthlyCents } from "./ceo_metrics.mjs";

const LIVE = new Set(["active", "trialing", "past_due"]);
const COMPANY = /@axiom-intell?igence-systems\.com$/; // the Workspace domain is spelled both ways
const STAFF = ["owner", "support", "qa"];
const SETTLE_MS = 15 * 60e3; // a subscription this new may still be waiting for its webhook
export const BASIS = "People outside the company whose money we have kept, after refunds and disputes. Tests, company accounts and free codes are left out. Monthly amounts are list price less any running discount, before tax and Stripe fees.";

const low = (s) => String(s || "").trim().toLowerCase();
export const emailList = (csv) => new Set(String(csv || "").split(",").map(low).filter(Boolean));
const metaOf = (u) => (u && (u.appMetadata || u.app_metadata)) || {};
const idOf = (x) => (x && typeof x === "object" ? x.id : x) || null;
const r2 = (cents) => Math.round(cents) / 100;

/** One of our own accounts, or a test one: the owner, a company address or staff role, and the two lists. Never a customer. */
export function ownAccount(u, { owners, company, tests }) {
  const e = low(u && u.email);
  return isOwner(u, owners) || COMPANY.test(e) || emailList(company).has(e) || emailList(tests).has(e) || [].concat(metaOf(u).roles || []).some((r) => STAFF.includes(r));
}

/** What a subscription costs a month in cents: every line, less discounts still running. null when it is not in US dollars. */
export function subMonthlyCents(sub, now = Date.now()) {
  const items = (sub.items && sub.items.data) || [];
  if (items.some((i) => low((i.price && i.price.currency) || sub.currency || "usd") !== "usd")) return null;
  let c = items.reduce((s, i) => s + monthlyCents(i.price, i.quantity == null ? 1 : Number(i.quantity)), 0);
  const first = items[0] && items[0].price;
  for (const d of sub.discounts || []) {
    const k = d && typeof d === "object" && d.coupon;
    if (!k || k.duration === "once" || (d.end && d.end * 1000 <= now)) continue; // "once" is one invoice, not the running price
    if (k.percent_off) c *= 1 - k.percent_off / 100;
    else if (k.amount_off && first) c -= monthlyCents({ ...first, unit_amount: k.amount_off });
  }
  return Math.max(0, c);
}

/** Money kept from one charge: { any, cents }. any: something is left in the charge's own currency; cents: in US cents, or null. */
function keptOf(ch, lost) {
  if (ch.status !== "succeeded" || lost.has(ch.id)) return { any: false, cents: 0 };
  const got = Number(ch.amount_captured ?? ch.amount) || 0, left = got - (Number(ch.amount_refunded) || 0);
  if (left <= 0) return { any: false, cents: 0 };
  if (low(ch.currency) === "usd") return { any: true, cents: left };
  const bt = ch.balance_transaction;
  return { any: true, cents: bt && typeof bt === "object" && low(bt.currency) === "usd" ? (Number(bt.amount) || 0) * left / got : null };
}

/**
 * The line. subs, charges, disputes: Stripe lists (customer and discounts expanded); users: Identity accounts; teams: the records
 * in "osap-teams". opts: { owners, tests, company } (the three comma-separated variables) and { prices } (stripeEnv().all).
 */
export function buyersLine({ subs = [], charges = [], disputes = [], users = [], teams = [] }, opts, now = Date.now()) {
  const tests = emailList(opts.tests), staffMail = emailList(opts.company);
  const byUid = new Map(users.map((u) => [u.id, u])), byTeam = new Map(teams.map((t) => [t.id, t]));

  // tie everything that belongs to one person together: customer, account, email, team
  const up = new Map();
  const find = (k) => { if (!up.has(k)) up.set(k, k); while (up.get(k) !== k) k = up.get(k); return k; };
  const tie = (keys) => { const ks = keys.filter(Boolean); ks.forEach((k) => up.set(find(k), find(ks[0]))); return ks[0] || null; };
  const accountKeys = (uid) => (uid ? ["u:" + uid, byUid.has(uid) && low(byUid.get(uid).email) && "e:" + low(byUid.get(uid).email)] : []);
  const mail = (o) => { const c = o.customer; return low((c && typeof c === "object" && c.email) || o.receipt_email || (o.billing_details && o.billing_details.email)); };
  const keysOf = (o) => { const m = o.metadata || {}, e = mail(o), c = idOf(o.customer);
    return [c && "c:" + c, ...accountKeys(m.osap_uid), m.osap_team && "t:" + m.osap_team, e && "e:" + e]; };
  users.forEach((u) => tie(accountKeys(u.id)));
  const S = subs.map((s) => ({ s, key: tie(keysOf(s)) || "s:" + s.id }));
  const C = charges.map((c) => ({ c, key: tie(keysOf(c)) }));

  // who is ours
  const insider = new Set(), test = new Set();
  const ownMail = (e) => COMPANY.test(e) || staffMail.has(e);
  for (const u of users) if (isOwner(u, opts.owners) || ownMail(low(u.email)) || [].concat(metaOf(u).roles || []).some((r) => STAFF.includes(r))) insider.add(find("u:" + u.id));
  for (const k of [...up.keys()]) if (k.startsWith("e:")) { const e = k.slice(2); if (ownMail(e)) insider.add(find(k)); if (tests.has(e)) test.add(find(k)); }
  for (const { s, key } of S) if ((s.metadata || {}).osap_test === "1" || s.livemode === false) test.add(find(key));
  for (const { c, key } of C) if (key && ((c.metadata || {}).osap_test === "1" || c.livemode === false)) test.add(find(key));
  for (const t of teams) if (t.by && insider.has(find("u:" + t.by))) for (const k of ["t:" + t.id, ...Object.keys(t.members || {}).map((id) => "u:" + id)]) insider.add(find(k));
  const standing = (key) => (test.has(find(key)) ? "test" : insider.has(find(key)) ? "company" : "outside");

  // money, person by person
  const lost = new Set(disputes.filter((d) => d.status !== "won" && !/^warning_/.test(d.status || "")).map((d) => idOf(d.charge)));
  const people = new Map();
  const person = (key) => { const k = find(key); if (!people.has(k)) people.set(k, { key: k, subs: [], paid: false, kept: false, cents: 0, first: null, customer: null }); return people.get(k); };
  const disagreements = [];
  const nameOf = (key, uid) => { const u = uid && byUid.get(uid); if (u && u.email) return low(u.email);
    const r = find(key), e = [...up.keys()].find((k) => k.startsWith("e:") && find(k) === r); return e ? e.slice(2) : key.slice(2); };
  const differ = (kind, key, stripe, osap, uid) => disagreements.push({ kind, account: nameOf(key, uid), who: standing(key), stripe, osap });
  for (const { s, key } of S) { const p = person(key); p.subs.push(s); p.customer ||= idOf(s.customer); }
  for (const { c, key } of C) {
    const k = keptOf(c, lost);
    if (!key) { if (k.any) differ("unknown_payer", "h:" + c.id, "a payment we kept", "nobody it can be tied to"); continue; }
    const p = person(key); p.customer ||= idOf(c.customer);
    if (c.status === "succeeded") p.paid = true;
    if (!k.any) continue;
    p.kept = true; p.cents = k.cents == null || p.cents == null ? null : p.cents + k.cents;
    const at = Number(c.created) || 0; if (!p.first || at < p.first) p.first = at;
    p.plan ||= (c.metadata || {}).osap_plan || null;
    const tag = srcTag((c.metadata || {}).osap_src); // a paid pilot has no subscription: its link is on the payment
    if (tag && (!p.paidSrc || at < p.paidSrc.at)) p.paidSrc = { tag, at };
  }
  const left_out = { test: 0, company: 0, refunded: 0, free: 0 }, rows = [];
  for (const p of people.values()) {
    const live = p.subs.filter((s) => LIVE.has(s.status)), who = standing(p.key);
    if (!p.paid && !live.length) continue; // an abandoned or failed checkout is nobody's payment
    if (who !== "outside") { left_out[who]++; continue; }
    const inv = p.paid ? null : live.find((s) => s.latest_invoice && Number(s.latest_invoice.amount_paid) > 0);
    // Stripe says an invoice was paid but shows no charge for it: say so, never file a possible buyer under free
    if (inv) { differ("payment_not_found", p.key, "a paid invoice with no payment behind it", "not counted until checked", (inv.metadata || {}).osap_uid); continue; }
    if (!p.kept) { left_out[p.paid ? "refunded" : "free"]++; continue; }
    const costs = live.filter((s) => s.status !== "trialing").map((s) => subMonthlyCents(s, now)), src = [...p.subs].sort((a, b) => a.created - b.created).map((s) => srcTag((s.metadata || {}).osap_src)).find(Boolean) || (p.paidSrc && p.paidSrc.tag) || null;
    const s0 = live[0] || p.subs[0], own = s0 && planOfSub(s0, opts.prices || {});
    rows.push({ customer: p.customer, plan: (own && own.tier) || (s0 && (s0.metadata || {}).osap_plan) || p.plan || "one-time", paying_now: costs.length > 0,
      monthly_usd: costs.includes(null) ? null : r2(costs.reduce((a, b) => a + b, 0)), kept_usd: p.cents == null ? null : r2(p.cents), src, since: new Date(p.first * 1000).toISOString().slice(0, 10) });
  }
  rows.sort((a, b) => a.since.localeCompare(b.since));

  // Stripe against our own accounts
  const settled = (s) => now - (Number(s.created) || 0) * 1000 > SETTLE_MS;
  const NAME = { mid: "Mid", full: "Full" }, liveSubs = S.filter(({ s }) => LIVE.has(s.status)), mine = new Map();
  for (const { s, key } of liveSubs) {
    const m = s.metadata || {};
    if (m.osap_team) {
      const t = byTeam.get(m.osap_team);
      if (settled(s) && !(t && (t.status === "active" || t.status === "past_due") && t.billing && t.billing.subscription === s.id))
        differ("team_stripe_only", key, "a live team subscription", t ? "the team is not marked paid by it" : "no such team");
    } else if (m.osap_uid) mine.set(m.osap_uid, [...(mine.get(m.osap_uid) || []), s]);
    else differ("unlinked", key, "a live subscription", "no OSAP account on it");
  }
  for (const [uid, list] of mine) {
    const u = byUid.get(uid), m = metaOf(u), p = m.osap_plan || {}, key = "u:" + uid;
    if (!list.every(settled)) continue;
    const want = planOfSub(list[0], opts.prices || {}), says = "a live " + ((want && NAME[want.tier]) || "unknown") + " subscription";
    if (list.length > 1) differ("two_subscriptions", key, list.length + " live subscriptions", "one plan", uid);
    else if (!u) differ("no_account", key, says, "the account is gone", uid);
    else if (!LIVE.has(p.status) || p.subscription !== list[0].id || !want || p.tier !== want.tier || ![].concat(m.roles || []).includes(want.tier)) differ("stripe_only", key, says, "that paid plan is not on the account", uid);
    else if (seatActive(m, now)) differ("plan_and_seat", key, says, "shown as Team: a team seat covers this account already", uid);
  }
  let paidAccounts = 0, paidTeams = 0;
  for (const u of users) {
    const p = metaOf(u).osap_plan;
    if (!p || !p.subscription || !LIVE.has(p.status) || !NAME[p.tier]) continue;
    paidAccounts++;
    if (!mine.has(u.id)) differ("osap_only", "u:" + u.id, "no live subscription", "a paid " + NAME[p.tier] + " plan", u.id);
  }
  for (const t of teams) {
    if (t.status !== "active" && t.status !== "past_due") continue;
    const b = t.billing || {}, pilot = t.plan === "pilot" && t.pilot;
    if (pilot && Date.parse(t.pilot.ends) <= now) continue;
    paidTeams++;
    const there = pilot ? charges.some((c) => c.status === "succeeded" && [idOf(c.payment_intent), c.id].includes(t.pilot.transaction)) : liveSubs.some(({ s }) => s.id === b.subscription);
    if (!there) differ("team_osap_only", "u:" + t.by, pilot ? "no payment for the pilot" : "no live subscription", "a team marked paid", t.by);
  }

  const by_source = {}; for (const r of rows) by_source[r.src || "none"] = (by_source[r.src || "none"] || 0) + 1;
  return { buyers: rows.length, paying_now: rows.filter((r) => r.paying_now).length, monthly_usd: r2(rows.reduce((a, r) => a + Math.round((r.monthly_usd || 0) * 100), 0)),
    tagged: rows.filter((r) => r.src).length, by_source, rows, left_out,
    stripe_live: liveSubs.length, osap_live: paidAccounts + paidTeams, agree: !disagreements.length, disagreements, basis: BASIS };
}

/** Planted cases with known answers, run before every real count (standing rule: a check proves it can fire). true when it does. */
export function provesItself(now = Date.now()) {
  const at = Math.floor(now / 1000) - 86400, price = { id: "p_full", currency: "usd", unit_amount: 1000, recurring: { interval: "month", interval_count: 1 } };
  const S = (n, meta = {}) => ({ id: "sub_" + n, status: "active", created: at, currency: "usd", customer: { id: "cus_" + n, email: n + "@example.org" }, items: { data: [{ quantity: 1, price }] }, metadata: { osap_uid: n, ...meta } });
  const C = (n, back = 0) => ({ id: "ch_" + n, status: "succeeded", created: at, currency: "usd", amount_captured: 1000, amount_refunded: back, customer: "cus_" + n });
  const U = (n, email = n + "@example.org") => ({ id: n, email, app_metadata: { roles: ["full"], osap_plan: { tier: "full", status: "active", subscription: "sub_" + n } } });
  const r = buyersLine({ subs: [S("real", { osap_src: "planted" }), S("test", { osap_test: "1" }), S("staff"), S("back")], charges: [C("real"), C("test"), C("staff"), C("back", 1000)],
    users: [U("real"), U("test"), U("staff", "staff@axiom-intelligence-systems.com"), U("back"), U("ghost")] }, { prices: { full: ["p_full"] } }, now);
  return r.buyers === 1 && r.monthly_usd === 10 && r.tagged === 1 && r.left_out.test === 1 && r.left_out.company === 1 && r.left_out.refunded === 1 && r.disagreements.length === 1 && r.disagreements[0].account === "ghost@example.org";
}
