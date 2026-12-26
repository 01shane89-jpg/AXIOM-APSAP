// Delete my account (tools/account_delete.mjs, netlify/functions/osap-delete-account.mjs, tools/stripe.mjs retireForDeletion):
// only the signed-in account, only after typing DELETE and its own email, refused for the owner, a team seat or shared cases,
// the person's own plan canceled and the unused days refunded first, nothing deleted if that fails, a record with no email.
// Netlify Identity, Netlify Blobs and Stripe are stand-ins. Run from the repo root: node tests/account_delete.test.mjs
import { memoryStore } from "./codes_store.mjs";
import { blockers, checkConfirm, deleteAccount, recordKey, DeleteError } from "../tools/account_delete.mjs";
import { retireForDeletion } from "../tools/stripe.mjs";
import { run as teamRun, actorOf as teamActor } from "../tools/teams.mjs";
import { run as caseRun, actorOf as caseActor } from "../tools/cases.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function refused(p, status, m) {
  try { await p; ok(false, m + " (allowed)"); } catch (e) { ok(e.status === status, m + ": " + (e.status || "") + " " + e.message); }
}
const user = (id, email, extra = {}) => ({ id, email, confirmed_at: "2026-10-01T00:00:00Z", app_metadata: {}, ...extra });
const idStub = () => { const gone = []; return { gone, deleteUser: async (id) => { gone.push(id); } }; };
const good = (u) => ({ confirm: "DELETE", email: u.email });

/* ---------- the confirmation ---------- */
const A = user("u-a", "a@example.com");
ok((() => { try { checkConfirm(A, good(A)); return true; } catch (e) { return false; } })(), "DELETE and the account's own email: accepted");
ok((() => { try { checkConfirm(A, { confirm: "DELETE", email: " A@Example.com " }); return true; } catch (e) { return false; } })(), "email case and spaces do not matter");
for (const [b, m] of [[{}, "nothing typed"], [{ confirm: "delete", email: A.email }, "lower-case delete"], [{ confirm: "DELETE" }, "no email"],
  [{ confirm: "DELETE", email: "b@example.com" }, "someone else's email"], [null, "no body"]]) {
  ok((() => { try { checkConfirm(A, b); return false; } catch (e) { return e instanceof DeleteError && e.status === 400; } })(), "refused: " + m);
}

/* ---------- what stops a deletion ---------- */
ok(blockers({}).length === 0, "nothing depends on the account: no blockers");
ok(blockers({ owner: true }).length === 1, "the owner account is blocked");
ok(/Leave it first/.test(blockers({ team: { name: "Red", role: "member" } })[0]), "a team member is told to leave the team first");
ok(/make someone else admin/.test(blockers({ team: { name: "Red", role: "admin" } })[0]), "a team admin is told to hand over first");
ok(/2 shared cases/.test(blockers({ cases: [{ name: "X" }, { name: "Y" }] })[0]), "shared cases are counted and named");

/* ---------- deleteAccount ---------- */
{
  const ids = idStub(), store = memoryStore();
  const out = await deleteAccount({ identity: ids, store, team: null, cases: [], ownersCsv: "boss@example.com", retire: async () => null, now: Date.parse("2026-12-19T01:00:00Z") }, A, good(A));
  ok(out.deleted && out.canceled === null && ids.gone.join() === "u-a", "a free account is deleted, only that account");
  const rec = await store.get(await recordKey("u-a"));
  ok(rec && rec.at === "2026-12-19T01:00:00.000Z" && rec.by === "self" && !JSON.stringify(rec).includes("@"), "a deletion record is kept with no email in it");
  ok([...store.m.keys()].every((k) => !k.includes("u-a")), "the record's key is a hash, not the account id");
}
{
  const ids = idStub();
  await refused(deleteAccount({ identity: ids, store: memoryStore(), cases: [], ownersCsv: "boss@example.com", retire: async () => null }, user("u-o", "boss@example.com"), { confirm: "DELETE", email: "boss@example.com" }), 409, "the owner's account is refused");
  await refused(deleteAccount({ identity: ids, store: memoryStore(), team: { name: "Red", role: "member" }, cases: [], retire: async () => null }, A, good(A)), 409, "an account on a team is refused");
  await refused(deleteAccount({ identity: ids, store: memoryStore(), cases: [{ name: "X" }], retire: async () => null }, A, good(A)), 409, "an account in a shared case is refused");
  await refused(deleteAccount({ identity: ids, store: memoryStore(), cases: [], retire: async () => null }, A, { confirm: "DELETE", email: "b@example.com" }), 400, "another person's email is refused");
  await refused(deleteAccount({ identity: ids, store: memoryStore(), cases: [], retire: async () => null }, null, {}), 401, "nobody signed in is refused");
  ok(ids.gone.length === 0, "none of the refused requests deleted anything");
}
{
  const ids = idStub(), store = memoryStore();
  await refused(deleteAccount({ identity: ids, store, cases: [], retire: async () => { throw new Error("stripe down"); } }, A, good(A)), 502, "the plan cannot be canceled: refused");
  ok(ids.gone.length === 0 && store.m.size === 0, "and nothing was deleted or recorded, so the person keeps their account and is not billed without one");
}

/* ---------- retireForDeletion: the person's own plan only ---------- */
{
  const calls = [];
  const sub = (over = {}) => ({ id: "sub_1", status: "active", metadata: { osap_uid: "u-p" }, items: { data: [{ price: { id: "price_full_m" }, current_period_start: 1765000000, current_period_end: 1765000000 + 30 * 86400 }] },
    latest_invoice: { amount_paid: 3000, currency: "usd", payments: { data: [{ status: "paid", payment: { payment_intent: "pi_1" } }] } }, ...over });
  const env = { ok: true, key: "sk_test_x", all: { mid: [], full: ["price_full_m"] } };
  const fetchFor = (s) => async (url, init = {}) => { calls.push((init.method || "GET") + " " + new URL(url).pathname); return new Response(JSON.stringify(init.method === "DELETE" ? { id: "sub_1", status: "canceled" } : init.method === "POST" ? { id: "re_1" } : s), { status: 200 }); };
  const P = user("u-p", "p@example.com", { app_metadata: { osap_plan: { tier: "full", status: "active", subscription: "sub_1" } } });
  const r = await retireForDeletion(env, P, fetchFor(sub()), (1765000000 + 15 * 86400) * 1000);
  ok(r && r.tier === "full" && r.refunded > 0 && r.refunded < 3000, "a live Full plan is canceled and the unused half refunded (" + (r && r.refunded) + " cents)");
  ok(calls.some((c) => c.startsWith("DELETE /v1/subscriptions/sub_1")) && calls.some((c) => c === "POST /v1/refunds"), "Stripe was asked to cancel and refund");
  calls.length = 0;
  ok(await retireForDeletion(env, P, fetchFor(sub({ metadata: { osap_uid: "someone-else" } }))) === null && !calls.some((c) => c.startsWith("DELETE")), "a subscription carrying another account's id is never touched");
  ok(await retireForDeletion(env, P, fetchFor(sub({ metadata: { osap_uid: "u-p", osap_team: "t1" } }))) === null, "a team's subscription is never touched");
  ok(await retireForDeletion(env, A, fetchFor(sub())) === null, "no plan on the account: nothing to cancel");
  ok(await retireForDeletion({ ok: false }, P, fetchFor(sub())) === null, "Stripe not set up: nothing to cancel");
}

/* ---------- the function, with real team and case records ---------- */
{
  const fn = await import("../netlify/functions/osap-delete-account.mjs");
  const S = { teams: memoryStore(), cases: memoryStore(), deletions: memoryStore() }, ids = idStub();
  let me = null;
  fn.useStores(() => S); fn.useIdentity(() => ids); fn.useEnv((k) => (k === "OSAP_OWNERS" ? "boss@example.com" : "")); fn.useWho(async () => me);
  globalThis.Netlify = { env: { get: () => "" } };
  const post = (b, method = "POST") => fn.default(new Request("https://osap.test/api/osap-delete-account", { method, body: method === "POST" ? JSON.stringify(b) : undefined, headers: { "content-type": "application/json" } }));
  me = null; ok((await post({})).status === 401, "function: not signed in is 401");
  me = A; ok((await post({}, "GET")).status === 405, "function: GET is refused");
  ok((await post({ confirm: "DELETE", email: "x@example.com" })).status === 400, "function: wrong email is 400");
  // B leads a case with C; then neither can delete until they leave
  const B = user("u-b", "b@example.com");
  await caseRun(S.cases, caseActor(B), { cmd: "create", op: "op-case-000001", name: "Harbor" }, { plan: "full" });
  me = B; let r = await post(good(B)); let j = await r.json();
  ok(r.status === 409 && /shared case/.test(j.error) && Array.isArray(j.blockers), "function: an account in a shared case gets 409 with the reason");
  // D creates a team; refused while on it
  const D = user("u-d", "d@example.com", { app_metadata: { osap_terms: { version: 1 } } });
  try { await teamRun(S.teams, teamActor(D), { cmd: "create", op: "op-team-000001", name: "Blue", plan: "team", interval: "year", seats: 3 }); } catch (e) { console.log("note: team create", e.message); }
  me = D; r = await post(good(D)); j = await r.json();
  ok(r.status === 409 && /team/.test(j.error), "function: an account on a team gets 409 with the reason");
  me = A; r = await post(good(A)); j = await r.json();
  ok(r.status === 200 && j.deleted === true && ids.gone.join() === "u-a", "function: a free account with nothing depending on it is deleted");
  ok(S.deletions.m.size === 1, "function: one deletion record");
}

/* ---------- resetting a payment test account (netlify/functions/osap-test-reset.mjs, tools/test_accounts.mjs) ---------- */
{
  const fn = await import("../netlify/functions/osap-test-reset.mjs");
  const S = { teams: memoryStore(), cases: memoryStore(), deletions: memoryStore() }, ids = idStub(), calls = [];
  let me = null, envv = {};
  fn.useStores(() => S); fn.useIdentity(() => ({ ...ids, getUser: async (id) => ({ id, appMetadata: {} }), updateUser: async () => {} }));
  fn.useEnv((k) => envv[k]); fn.useWho(async () => me);
  fn.useFetch(async (u, o = {}) => {
    calls.push({ url: String(u), method: o.method || "GET" });
    if (String(u).includes("/subscriptions/search")) return Response.json({ data: [
      { id: "sub_mine", status: "active", livemode: false, metadata: { osap_uid: "u-qa-0001", osap_test: "1" } },
      { id: "sub_gone", status: "canceled", livemode: false, metadata: { osap_uid: "u-qa-0001" } }] });
    return Response.json({ id: "sub_x", status: "canceled" });
  });
  const post = (b) => fn.default(new Request("https://osap.test/api/osap-test-reset", { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }));
  const Q = user("u-qa-0001", "qa@example.com"), N = user("u-n", "n@example.com");
  me = Q; envv = { STRIPE_SECRET_KEY: "sk_live_x", STRIPE_PRICE_FULL: "p", OSAP_TEST_ACCOUNTS: "qa@example.com" };
  ok((await post({ confirm: "RESET" })).status === 403 && !calls.length && !ids.gone.length, "reset: refused with a live key, before Stripe or the account is touched");
  envv = { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PRICE_FULL: "p", OSAP_TEST_ACCOUNTS: "qa@example.com" };
  me = N; ok((await post({ confirm: "RESET" })).status === 403 && !ids.gone.length, "reset: refused for an account that is not a payment test account");
  me = Q; ok((await post({})).status === 400 && !ids.gone.length, "reset: refused without the confirmation");
  const r = await post({ confirm: "RESET" }), j = await r.json();
  ok(r.status === 200 && j.reset === true && j.canceled === 1 && ids.gone.includes("u-qa-0001") && calls.some((c) => c.method === "DELETE" && c.url.endsWith("/subscriptions/sub_mine")) && !calls.some((c) => c.url.endsWith("/subscriptions/sub_gone")),
    "reset: the account's live test subscription is canceled and the account is deleted, so the next run starts at sign-up " + JSON.stringify(j));
}

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
