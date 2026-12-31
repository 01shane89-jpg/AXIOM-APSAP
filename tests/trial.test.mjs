// The 14-day free trial of Full (tools/trial.mjs, docs/FREE_TRIAL.md): who can start one, what it opens, when it ends, the one reminder
// and the count. Run from the repo root after `npm ci --prefix netlify`: node tests/trial.test.mjs. Accounts and mail are stand-ins.
import fs from "node:fs";
import { checkoutPaused, pauseStep, trialActive, trialOn, trialSummary, trialView, reminderDue, newTrial } from "../tools/trial.mjs";
import { isOwner, planOf, planWithoutTrial, userRow } from "../tools/owner.mjs";
import { tierOfRoles, PRICES } from "../tools/tiers.mjs";
import { applyPlan } from "../tools/stripe.mjs";
import { ownAccount } from "../tools/buyers.mjs";
import { planSource } from "../tools/support.mjs";
import { TERMS_VERSION } from "../tools/terms.mjs";
import { trialMail } from "../tools/mail.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const DAY = 864e5, NOW = Date.now(), iso = (t) => new Date(t).toISOString();
const began = (days) => ({ at: iso(NOW - days * DAY), until: iso(NOW - days * DAY + 14 * DAY) });
const U = (id, m = {}, x = {}) => ({ id, email: id + "@example.org", confirmed_at: "2026-12-01T00:00:00Z", app_metadata: { roles: [], osap_terms: { version: TERMS_VERSION, at: "2026-12-01T00:00:00Z" }, ...m }, ...x });
const plan = (u) => planOf(u, "boss@example.org", tierOfRoles), base = (u) => planWithoutTrial(u, "boss@example.org", tierOfRoles);

/* ---------- the plan ---------- */
ok(newTrial(0).until === iso(14 * DAY), "a trial is 14 days to the second");
ok(plan(U("a", { osap_trial: began(0) })) === "full" && plan(U("a", { osap_trial: began(13.99) })) === "full", "Full from the first minute to the last of day 14");
ok(plan(U("a", { osap_trial: began(14.001) })) === "free", "then Free, with nothing run and nothing written");
ok(plan(U("a", { osap_trial: began(3), roles: ["mid"] })) === "full" && plan(U("a", { osap_trial: began(15), roles: ["mid"] })) === "full" && plan(U("a", { osap_trial: began(15) })) === "free", "an old Mid keeps Full after the trial; with nothing bought it is back to Free");
ok(base(U("a", { osap_trial: began(3) })) === "free" && base(U("a", { osap_trial: began(3), roles: ["mid"] })) === "full", "the plan without the trial is what was paid for");
ok(!isOwner(U("a", { osap_trial: began(1) }), "boss@example.org"), "a trial never makes an owner, which is all the locked features ask");
for (const bad of [true, "full", {}, { at: iso(NOW) }, { until: iso(NOW + DAY) }, { at: "x", until: "y" }, { at: 1, until: NOW + DAY }]) ok(!trialActive({ osap_trial: bad }), "a broken record opens nothing: " + JSON.stringify(bad));
const paid = applyPlan(U("a", { osap_trial: began(3) }).app_metadata, { tier: "full", subscription: "sub_1", status: "active", at: iso(NOW) });
ok(paid.osap_trial && paid.roles.includes("full"), "buying keeps the trial's record, so there is never a second one");
ok(planSource(U("a", { osap_trial: began(3) }), "") === "free trial", "Support sees where the plan comes from");
ok(userRow(U("a", { osap_trial: began(3) }), tierOfRoles, "").trial && !userRow(U("a", { osap_trial: began(3), roles: ["full"] }), tierOfRoles, "").trial, "the Users list marks a trial, and not someone who has bought Full");

/* ---------- what the page is told ---------- */
const on = { on: true, early: false }, view = (u, o = on) => trialView(u, u ? base(u) : "free", o);
ok(view(null).state === "signup" && view(U("a")).state === "offer", "signed out and Free: the trial is offered");
ok(view(U("a", { osap_trial: began(9.9) })).ending === false && view(U("a", { osap_trial: began(10.01) })).ending === true, "the reminder shows from the start of day 11");
ok(view(U("a", { osap_trial: began(20) })).state === "over", "over: said so, never offered again");
ok(view(U("a", { roles: ["mid"] })) === null && view(U("a", { roles: ["full"] })) === null && view(U("a", { osap_beta: { id: "x", until: null } })) === null, "Mid, Full and beta testers are offered nothing");
ok(view(U("a", { osap_trial: began(2), osap_beta: { id: "x", until: null } })) === null, "a tester code during a trial takes over: no end date is shown that does not apply");
ok(view(U("a", { osap_trial: began(2), roles: ["mid"] })) === null && view(U("a", { osap_trial: began(2), roles: ["full"] })) === null, "Full bought during the trial (or an old Mid): no trial notice left to show");
ok(!trialOn((k) => (k === "OSAP_TRIAL" ? "off" : "")) && trialOn(() => ""), "OSAP_TRIAL=off switches it off");
ok(view(null, { on: false }) === null && view(U("a"), { on: false }) === null && view(U("a", { osap_trial: began(2) }), { on: false }).state === "on", "switched off: no offer, and a running trial carries on");

/* ---------- starting one (netlify/functions/osap-account.mjs) ---------- */
const users = {}, env = { OSAP_EARLY_ACCESS: "off", OSAP_OWNERS: "boss@example.org" };
globalThis.Netlify = { env: { get: (k) => env[k] } };
const asAdmin = (u) => u && ({ id: u.id, email: u.email, confirmedAt: u.confirmed_at, appMetadata: structuredClone(u.app_metadata) });
let writes = 0;
const identity = { getUser: async (id) => { if (!users[id]) throw new Error("gone"); return asAdmin(users[id]); }, updateUser: async (id, b) => { writes++; users[id].app_metadata = structuredClone(b.app_metadata); }, listUsers: async ({ page }) => (page === 1 ? Object.values(users).map(asAdmin) : []) };
globalThis.fetch = async (url, init) => { const t = String((init && init.headers && init.headers.authorization) || "").slice(7); return users[t] ? Response.json(stale[t] || users[t]) : new Response("{}", { status: 401 }); };
const stale = {};
const account = await import("../netlify/functions/osap-account.mjs");
account.useIdentity(() => identity); account.useEnv((k) => env[k]);
const post = async (id, body = { trial: "start" }, ctx) => { const r = await account.default(new Request("https://osap.test/api/osap-account", { method: "POST", headers: { "content-type": "application/json", ...(id ? { authorization: "Bearer " + id } : {}) }, body: JSON.stringify(body) }), ctx); return { status: r.status, j: await r.json().catch(() => ({})) }; };
const no = async (id, status, words, what) => { const w = writes, r = await post(id); ok(r.status === status && words.test(r.j.error || "") && writes === w, "refused, nothing written: " + what + " " + JSON.stringify(r)); };

users.free = U("free", { osap_seen: iso(NOW) });
let r = await post("free", { trial: "start", until: "2099-01-01T00:00:00Z", tier: "full" });
ok(r.status === 200 && r.j.ok && Math.abs(Date.parse(r.j.until) - Date.now() - 14 * DAY) < 5e3, "a Free account starts its trial; the dates are the server's, whatever the page sends " + JSON.stringify(r));
ok(users.free.app_metadata.osap_terms && users.free.app_metadata.osap_seen && plan(users.free) === "full", "the rest of the account is kept, and it has Full");
await no("free", 409, /already had/, "a second start");
users.free.app_metadata.osap_trial = began(30); await no("free", 409, /already had/, "a start after the trial has ended");
users.sly = U("sly", { osap_trial: began(30) }); stale.sly = U("sly"); await no("sly", 409, /already had/, "a sign-in answer that has not heard of the trial yet: the fresh record decides");
await no(null, 401, /Sign in/, "signed out");
await no("nobody", 401, /Sign in/, "a forged token");
users.raw = U("raw", {}, { confirmed_at: null }); await no("raw", 403, /Confirm your email/, "an email not confirmed");
users.noterms = U("noterms", { osap_terms: null }); await no("noterms", 403, /Terms/, "the Terms not agreed");
users.mid = U("mid", { roles: ["mid"] }); await no("mid", 409, /Free plan/, "an account that pays for Mid");
users.beta = U("beta", { osap_beta: { id: "x", until: null } }); await no("beta", 409, /Free plan/, "a beta tester");
users.boss = U("boss"); await no("boss", 409, /Free plan/, "the owner");
users.off = U("off"); env.OSAP_TRIAL = "off"; await no("off", 409, /not open/, "OSAP_TRIAL=off"); delete env.OSAP_TRIAL;
env.OSAP_EARLY_ACCESS = ""; await no("off", 409, /not open/, "early access"); env.OSAP_EARLY_ACCESS = "off";
ok((await post("off", { trial: "extend" })).status === 400 && !users.off.app_metadata.osap_trial, "any other trial request is refused");
ok((await post("off", { trial: "start" }, { geo: { country: { code: "CU" } } })).status !== 200 && !users.off.app_metadata.osap_trial, "a place under U.S. embargo gets no trial");
const get = async (id) => (await account.default(new Request("https://osap.test/api/osap-account", { headers: id ? { authorization: "Bearer " + id } : {} }))).json();
users.now = U("now", { osap_seen: iso(NOW), osap_trial: began(1) });
let a = await get("now"); ok(a.tier === "full" && a.owner === false && a.trial.state === "on" && a.trial.paid === null, "the account answer: Full, not owner, on a trial");
users.now.app_metadata.osap_trial = began(14.01); a = await get("now"); ok(a.tier === "free" && a.trial.state === "over", "the same account a moment after the end: Free");
ok((await get(null)).trial.state === "signup" && (await get(null)).rules.trialDays === 0, "signed out: the offer, and no trial inside checkout");

/* ---------- the reminder (netlify/functions/osap-trial-remind.mjs) ---------- */
const { remind, config } = await import("../netlify/functions/osap-trial-remind.mjs");
ok(/^\d+ \* \* \* \*$/.test(config.schedule), "it runs every hour");
for (const k in users) delete users[k];
Object.assign(users, { due: U("due", { osap_trial: began(10.1) }), early: U("early", { osap_trial: began(9.9) }), over: U("over", { osap_trial: began(14.1) }), bought: U("bought", { osap_trial: began(12), roles: ["mid"] }),
  tester: U("tester", { osap_trial: began(12), osap_beta: { id: "x", until: null } }), told: U("told", { osap_trial: { ...began(12), reminded: iso(NOW - DAY) } }), free: U("free"), raw: U("raw", { osap_trial: began(12) }, { confirmed_at: null }) });
ok(Object.values(users).filter((u) => reminderDue(u, base(u))).map((u) => u.id).join() === "due", "due: only a running trial on day 11 or later that would go back to Free, once");
const mail = { OSAP_MAIL_USER: "owner@example.org", OSAP_MAIL_PASS: "x", OSAP_MAIL_FROM: "support@example.org" }, sell = { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PRICE_MID: "m,my", STRIPE_PRICE_FULL: "f,fy" };
const E = (o) => (k) => ({ OSAP_EARLY_ACCESS: "off", ...o })[k], sent = [], good = () => ({ sendMail: async (x) => { sent.push(x); } }), bad = () => ({ sendMail: async () => { throw new Error("smtp down"); } });
r = await remind({ get: E({}), identity, transport: good }); ok(r.off && !sent.length && !users.due.app_metadata.osap_trial.reminded, "no mailbox set up: nothing sent, nothing marked");
r = await remind({ get: E({ ...mail, ...sell }), identity, transport: bad }); ok(r.failed === 1 && !users.due.app_metadata.osap_trial.reminded, "the email fails: it is left to try again");
r = await remind({ get: E({ ...mail, ...sell }), identity, transport: good }); ok(r.sent === 1 && sent.length === 1 && sent[0].to === "due@example.org", "sent once, to that account");
ok(sent[0].from === "Axiom Support <support@example.org>" && sent[0].replyTo === "support@example.org", "from support@, not from the account that signs in");
r = await remind({ get: E({ ...mail, ...sell }), identity, transport: good }); ok(r.due === 0 && sent.length === 1, "the next hour: not again");
users.due.app_metadata.osap_trial = began(11); for (let i = 0; i < 6; i++) await remind({ get: E({ ...mail, ...sell }), identity, transport: bad });
ok(users.due.app_metadata.osap_trial.tries === 3, "an address that keeps failing is tried three times, then left alone");
ok(users.due.app_metadata.osap_terms && plan(users.due) === "full", "the reminder leaves the rest of the account as it was");
const t = sent[0].text;
ok(/nothing is charged/.test(t) && /goes back to the Free plan by itself/.test(t) && /only reminder/.test(t), "the words: nothing charged, back to Free, the only reminder");
ok(t.includes(PRICES.full) && t.indexOf("a year") < t.indexOf("a month") && !/\bMid\b/.test(t), "the yearly price comes first, and Mid is not offered");
const shut = trialMail(null, iso(NOW + 3 * DAY), PRICES, false).text;
ok(!/US\$|choose a plan/.test(shut) && /not on sale/.test(shut), "checkout paused: no price and no plan to choose");
users.due.app_metadata.osap_trial = began(11); sent.length = 0; await remind({ get: E(mail), identity, transport: good }); ok(/not on sale/.test(sent[0].text), "and the job uses those words when Stripe is off");

/* ---------- a checkout pause (owner 2026-12-31): a trial that would end during one runs on, then has seven days' notice ---------- */
{
  const H = 36e5, off = { ...sell, STRIPE_CHECKOUT: "off" }, near = (h) => ({ at: iso(NOW + h * H - 14 * DAY), until: iso(NOW + h * H) });
  ok(checkoutPaused((k) => (k === "STRIPE_CHECKOUT" ? "off" : "")) && !checkoutPaused(() => undefined) && !checkoutPaused(() => "on"), "paused only when the switch says so");
  const fill = () => { for (const k in users) delete users[k]; Object.assign(users, { ends: U("ends", { osap_trial: near(1), osap_seen: iso(NOW) }), just: U("just", { osap_trial: near(-1) }), old: U("old", { osap_trial: near(-3) }), later: U("later", { osap_trial: near(5 * 24) }), mid: U("mid", { osap_trial: near(1), roles: ["mid"] }), bought: U("bought", { osap_trial: near(1), roles: ["full"] }), none: U("none") }); sent.length = 0; };
  const T = (id) => users[id].app_metadata.osap_trial, left = (id, now = NOW) => (Date.parse(T(id).until) - now) / DAY, run = (o, now = NOW, transport = good) => remind({ get: E(o), identity, transport, now });
  fill(); const same = JSON.stringify(users);
  r = await run(sell); ok(!r.held && !r.released && JSON.stringify(users) === same, "not paused: no trial's end is moved, whatever its date");
  r = await run(off);
  ok(r.held === 2 && T("ends").held && T("just").held && !T("mid").held && plan(users.just) === "full", "paused, with no mailbox set up: trials at their end are kept on " + JSON.stringify(r));
  ok(!T("old").held && !T("later").held && !T("bought").held && !T("none"), "not kept on: one that ended before the pause, one with days left, someone who bought Full, someone who pays the old Mid price (they have Full), someone with no trial");
  ok(T("ends").was === near(1).until && T("ends").at === near(1).at && users.ends.app_metadata.osap_terms && users.ends.app_metadata.osap_seen, "its first end date is kept, and the rest of the account");
  const w = writes; await run({ ...off, ...mail }); ok(writes === w && !sent.length, "the next hour: nothing to write");
  await run({ ...off, ...mail }, NOW + 4 * 24 * H); ok(!sent.length, "no reminder goes out during a pause, for any trial");
  for (let d = 1; d <= 40; d++) await run(off, NOW + d * DAY);
  ok(left("ends", NOW + 40 * DAY) > 5.9 && left("ends", NOW + 40 * DAY) <= 7, "forty days of pause: still on, its safety stop never more than a week ahead " + left("ends", NOW + 40 * DAY));
  const V = (id, now, paused) => trialView(users[id], base(users[id]), { on: true, early: false, paused, now });
  let v = V("ends", NOW + 40 * DAY, true); ok(v.state === "on" && v.held && !v.ending, "the page is told it runs on, not a date that will not hold");
  v = V("old", NOW, true); ok(v.state === "over", "a trial that ended before the pause stays over");
  users.ends.app_metadata.osap_trial = { ...T("ends"), until: iso(NOW + 2 * DAY) }; await run({ STRIPE_CHECKOUT: "on" }); ok(T("ends").held && left("ends") > 6.9, "the switch is on but Stripe cannot sell: still kept on");
  ok(trialSummary([users.ends]).held === 1 && trialSummary([users.ends]).running === 1, "the count says how many are kept on");
  let row1 = userRow(users.ends, tierOfRoles, ""); ok(row1.trial && row1.trialHeld, "and the Users list marks it");
  // checkout opens again
  r = await run({ ...sell, ...mail }, NOW);
  ok(r.released === 3 && !T("ends").held && T("ends").released && left("ends") === 7, "checkout open: seven days from now, to the second " + JSON.stringify(r));
  const to = sent.map((x) => x.to).sort().join(); ok(to === "ends@example.org,just@example.org,later@example.org", "the notice goes out in the same run, to those who would go back to Free: " + to);
  ok(/open again/.test(sent[0].text) && /ran on/.test(sent[0].text) && sent[0].text.includes(PRICES.full) && !/only reminder/.test(sent[0].text), "its words: why it is still on, the end date and the price");
  v = V("ends", NOW, false); ok(v.ending && v.ranOn && !v.held, "Today shows the notice at once");
  await run({ ...sell, ...mail }, NOW + H); ok(sent.length === 3 && left("ends") === 7, "the next hour: no second notice, and the end does not move");
  ok(!trialActive(users.ends.app_metadata, NOW + 7 * DAY + 1) && trialActive(users.ends.app_metadata, NOW + 7 * DAY - 1), "then it ends by itself");
  // told on day 11, then the pause: the notice still comes; paused again before the seven days are up: kept on again
  fill(); T("ends").reminded = iso(NOW - 3 * DAY); await run({ ...off, ...mail }); r = await run({ ...sell, ...mail }); ok(sent.some((x) => x.to === "ends@example.org"), "someone reminded on day 11 before the pause still gets the notice");
  await run(off, NOW + 7 * DAY - H); ok(T("ends").held && T("ends").was === near(1).until, "a second pause keeps it on again");
  fill(); await run(off); r = await run({ ...sell, ...mail }, NOW, bad); ok(r.released === 2 && r.failed === 2 && left("ends") === 7, "the email fails: the seven days stand");
  // trials the pause does not reach
  fill(); await run(off); await run(sell); ok(T("later").until === near(5 * 24).until && !T("later").released, "a trial that ends after checkout is open again keeps its 14 days");
  ok(V("later", NOW, true).paused && !V("later", NOW, true).ending && V("later", NOW, true).until === near(5 * 24).until, "during the pause its page says what happens if plans are still closed");
  ok(trialView(U("x"), "free", { on: true, early: false, paused: true }).paused && !trialView(U("x"), "free", on).paused, "and so does the offer");
  for (const m of [{}, { osap_trial: true }, { osap_trial: { held: iso(NOW) } }]) ok(pauseStep(m, "free", { paused: true, selling: false }) === null, "no trial or a broken record: the pause gives nothing " + JSON.stringify(m));
  env.STRIPE_CHECKOUT = "off"; users.p = U("p", { osap_seen: iso(NOW), osap_trial: near(48) }); ok((await get("p")).trial.paused, "the account answer carries the pause"); delete env.STRIPE_CHECKOUT;
}

/* ---------- the count ---------- */
const at = iso(NOW - DAY), sub = (tier, status, when = at) => ({ osap_plan: { tier, status, subscription: "sub_x", at: when }, roles: tier === "free" ? [] : [tier] });
const crowd = [U("1", { osap_trial: began(3) }), U("2", { osap_trial: began(20) }), U("3", { osap_trial: began(20), ...sub("full", "active") }), U("4", { osap_trial: began(20), ...sub("free", "canceled") }),
  U("5", { osap_trial: began(20), ...sub("free", "canceled", iso(NOW - 60 * DAY)) }), U("6", { osap_trial: began(20), ...sub("free", "incomplete_expired") }), U("7"), U("boss", { osap_trial: began(3) }),
  U("8", { osap_trial: began(3), roles: ["support"] }), U("9", { osap_trial: began(3) }), U("10", { osap_trial: began(3), osap_seat: { team: "t", until: iso(NOW + DAY) } })];
const leaveOut = (u) => ownAccount(u, { owners: "boss@example.org", company: "9@example.org", tests: "" });
let s = trialSummary(crowd, { leaveOut });
ok(s.started === 7 && s.running === 2 && s.ended === 5, "started, running and ended " + JSON.stringify(s));
ok(s.bought === 2 && s.paying_now === 1, "bought: a subscription after the trial began, one since canceled; not an older one, an unfinished one or a team seat");
ok(s.left_out === 3 && !s.review_due, "the owner, staff and company accounts are left out");
ok(trialSummary(Array.from({ length: 20 }, (_, i) => U("c" + i, { osap_trial: began(1) }))).review_due, "after 20 the review is due");
ok(!/@example|sub_x/.test(JSON.stringify(s)), "counts only, no account in it");

/* ---------- the words people agree to ---------- */
const terms = fs.readFileSync("terms.html", "utf8");
ok(/runs on until they open again, then for seven more days/.test(terms), "the Terms say what a pause does to a trial");
ok(/try Full free for 14 days, once/.test(terms) && !/have no free trial/.test(terms) && /Free trial: when your trial/.test(fs.readFileSync("privacy.html", "utf8")), "the Terms and the Privacy Policy say what the trial is");
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
